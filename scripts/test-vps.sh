#!/bin/sh
set -eu

# Execute a partir de um checkout do Anzol. Aceita uma branch, tag ou SHA local.
repo=$(git rev-parse --show-toplevel)
commit=$(git -C "$repo" rev-parse --verify "${1:-HEAD}^{commit}")
work=$(mktemp -d /tmp/anzolcheck.XXXXXXXX)
suffix=$(basename "$work" | tr '[:upper:]' '[:lower:]' | cut -d. -f2)
project="anzolcheck-$suffix"
pg="$project-pg"
redis="$project-redis"
runner="$project-app"

cleanup() {
  docker rm -f "$runner" "$redis" "$pg" >/dev/null 2>&1 || true
  docker network rm "$project" >/dev/null 2>&1 || true
  case "$work" in /tmp/anzolcheck.????????) rm -rf -- "$work" ;; esac
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

mkdir "$work/code"
git -C "$repo" archive "$commit" | tar -xf - -C "$work/code"
printf '\nValidando Anzol %s em contêineres de teste.\n' "$commit"

docker network create --driver bridge "$project" >/dev/null
docker run -d --name "$pg" --network "$project" --network-alias pg \
  --memory 512m --cpus 1 --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_DB=anzol_test -e POSTGRES_USER=anzol_test -e POSTGRES_PASSWORD=test-only-postgres \
  postgres:17 >/dev/null
docker run -d --name "$redis" --network "$project" --network-alias redis \
  --memory 192m --cpus 0.5 --tmpfs /data redis:7-alpine >/dev/null

for attempt in $(seq 1 30); do
  if docker exec "$pg" pg_isready -h 127.0.0.1 -U anzol_test -d anzol_test >/dev/null 2>&1 \
    && docker exec "$redis" redis-cli ping | grep -qx PONG; then
    break
  fi
  if [ "$attempt" = 30 ]; then
    printf '%s\n' "Postgres ou Redis de teste indisponível." >&2
    exit 1
  fi
  sleep 1
done

cat > "$work/test.env" <<'ENV'
DATABASE_URL=postgresql://anzol_test:test-only-postgres@pg:5432/anzol_test
REDIS_URL=redis://redis:6379
NEXTAUTH_URL=http://127.0.0.1:3000
NEXTAUTH_SECRET=local-anzol-fixture-test-only-secret
CRON_SECRET=local-anzol-fixture-cron-test-only
ENCRYPTION_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
RESEND_API_KEY=re_test
EMAIL_FROM=Anzol <login@example.com>
INSTAGRAM_APP_ID=test
INSTAGRAM_APP_SECRET=test
FACEBOOK_APP_SECRET=test
WEBHOOK_VERIFY_TOKEN=test
NEXT_TELEMETRY_DISABLED=1
ANZOL_PLATFORM_ADMIN_USER_IDS=crm-ci-platform-operator
ANZOL_MCP_WORKSPACE_ID=crm-ci-a
ANZOL_MCP_TOKEN=find-and-test-only-mcp-crm-token-inside-ci
ANZOL_MCP_CONTROL_TOKEN=operation-token-only-usable-in-the-crm-test
OPENREPLY_AGENT_CAN_ACTIVATE=1
ANZOL_MCP_URL=http://127.0.0.1:3000/api/mcp
ENV
docker run --rm -i --init --name "$runner" --network "$project" \
  --cpus 2 --memory 4g --shm-size 256m --pids-limit 384 \
  --env-file "$work/test.env" -v "$work/code:/app" -w /app \
  mcr.microsoft.com/playwright:v1.58.2-noble sh -se <<'RUNNER'
npm ci --no-audit --no-fund
npm run db:generate
npm run typecheck
npm run lint
npm test
npm run db:migrate
npm run build
npm install --prefix /tmp/anzol-browser --no-audit --no-fund --no-save playwright@1.58.2

npm run start -- --hostname 127.0.0.1 --port 3000 > /tmp/anzol-web.log 2>&1 &
web=$!
npm run worker > /tmp/anzol-worker.log 2>&1 &
worker=$!
finish() {
  status=$?
  if [ "$status" -ne 0 ]; then
    tail -80 /tmp/anzol-web.log /tmp/anzol-worker.log
  fi
  kill "$web" "$worker" 2>/dev/null || true
}
trap finish EXIT
node --input-type=module <<'JS'
import { setTimeout } from "node:timers/promises";

for (let attempt = 0; attempt < 40; attempt++) {
  const health = await fetch("http://127.0.0.1:3000/api/health", { signal: AbortSignal.timeout(2000) }).catch(() => null);
  if (health?.ok) break;
  if (attempt === 39) throw new Error("A aplicação de teste não ficou pronta.");
  await setTimeout(1000);
}
JS
npm exec -- tsx scripts/test-crm-postgres.ts
node scripts/check-crm-mcp.mjs > /tmp/anzol-mcp.json
node --input-type=module <<'JS'
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const report = JSON.parse(readFileSync("/tmp/anzol-mcp.json", "utf8"));
assert.deepEqual(report.publicacoes, [{ idPublicacao: "reel-do-piloto", leads: 1 }]);
assert.ok(report.retornos.some((item) => item.status === "TASK" && item.total === 1));
console.log("MCP por HTTP validado com o workspace de teste.");
JS
ANZOL_BROWSER_MODULE=/tmp/anzol-browser/node_modules/playwright/index.mjs node scripts/test-landing-browser.mjs
RUNNER
printf '\nAnzol %s aprovado na suíte isolada. Produção permanece inalterada.\n' "$commit"

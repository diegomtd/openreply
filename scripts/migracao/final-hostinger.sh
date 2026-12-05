#!/usr/bin/env bash
# Virada do OpenReply na Hostinger. Informe a conta e o host SSH da Contabo.
# Em sucesso, o worker e o cron da origem ficam parados até a virada.
set -euo pipefail
umask 077

destino=${1:-}
if [[ ! "$destino" =~ ^[[:alnum:]_][[:alnum:]_.-]*@[[:alnum:]][[:alnum:].-]*$ ]]; then
  echo "Uso: bash scripts/migracao/final-hostinger.sh usuario@host" >&2
  exit 2
fi

pg=$(docker ps -qf name=openreply_postgres)
rd=$(docker ps -qf name=openreply_redis)
if [[ -z "$pg" || -z "$rd" || "$pg" == *$'\n'* || "$rd" == *$'\n'* ]]; then
  echo "Esperava um contêiner de Postgres e um de Redis. Virada cancelada." >&2
  exit 1
fi

worker_replicas=$(docker service inspect -f '{{.Spec.Mode.Replicated.Replicas}}' openreply_worker)
cron_replicas=$(docker service inspect -f '{{.Spec.Mode.Replicated.Replicas}}' openreply_cron)
if [[ ! "$worker_replicas" =~ ^[0-9]+$ || ! "$cron_replicas" =~ ^[0-9]+$ ]]; then
  echo "Não foi possível identificar as réplicas da origem. Virada cancelada." >&2
  exit 1
fi

D=$(mktemp -d)
cd "$D"
restaurar_origem() {
  local rc=$?
  if (( rc != 0 )); then
    if docker service scale -d "openreply_worker=$worker_replicas" "openreply_cron=$cron_replicas" >/dev/null; then
      echo "Virada interrompida. Réplicas originais restauradas. Arquivos locais em $D." >&2
    else
      echo "Falhou ao restaurar réplicas. Confira worker=$worker_replicas e cron=$cron_replicas." >&2
    fi
  fi
  exit "$rc"
}
trap restaurar_origem EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
docker service scale -d openreply_worker=0 openreply_cron=0 >/dev/null
sleep 20

docker exec "$pg" sh -c 'pg_dumpall -U "${POSTGRES_USER:-postgres}"' | gzip > final.sql.gz
gzip -t final.sql.gz

config=$(docker inspect -f '{{json .Config.Cmd}} {{json .Args}}' "$rd")
pass=$(printf '%s\n' "$config" | sed -nE 's/.*requirepass[", ]+([^", ]+).*/\1/p')
if [[ $(docker exec -e REDISCLI_AUTH="$pass" "$rd" redis-cli SAVE) != "OK" ]]; then
  echo "O Redis não confirmou uma cópia nova da fila." >&2
  exit 1
fi
docker cp "$rd:/data/dump.rdb" final.rdb
[[ -s final.rdb ]]

scp -o StrictHostKeyChecking=yes final.sql.gz final.rdb "$destino:/root/"
echo "Dump e fila enviados. As réplicas da origem seguem pausadas. Arquivos locais em $D."

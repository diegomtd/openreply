#!/usr/bin/env bash
# Leva o Anzol para anzol.oceanoazul.tech sem derrubar automacao.conteudos.tech.
# Rode como root na VPS (Contabo), em três etapas:
#   bash dominio-anzol.sh rota      -> o Traefik passa a aceitar os dois domínios
#   (Cloudflare e Meta, no navegador: ver docs/auditoria-2026-12.md, seção 2.1)
#   bash dominio-anzol.sh trocar    -> backup do banco, NEXTAUTH_URL novo e deploy da main
#   bash dominio-anzol.sh conferir  -> testa os dois domínios
# Nada é apagado. A rota atual não é tocada: o domínio novo ganha um arquivo de rota
# próprio, com certificado separado. anzol.env e banco ganham cópia em /root/backups-anzol.
set -euo pipefail
umask 077

NOVO=anzol.oceanoazul.tech
ANTIGO=automacao.conteudos.tech
ROTA=/etc/easypanel/traefik/config/anzol.yaml
ROTA_NOVA=/etc/easypanel/traefik/config/anzol-novo.yaml
ENV=/opt/anzol/anzol.env
BACKUPS=/root/backups-anzol
INSTALADOR=/root/instalar-anzol.sh
INSTALADOR_URL=https://raw.githubusercontent.com/diegomtd/openreply/4fa5c30de605e635235424b65d4ba31715007081/scripts/migracao/instalar-anzol.sh
AGORA=$(date +%Y%m%d-%H%M%S)

ok() { printf '  ok  %s\n' "$1"; }
pare() { printf '\n  PAREI: %s\n' "$1"; exit 1; }

conferir_instalacao() {
  [ "$(id -u)" = 0 ] || pare "rode como root."
  docker inspect anzol-web >/dev/null 2>&1 \
    || pare "não achei o container anzol-web. Mande a saída de: docker ps --format '{{.Names}} | {{.Image}}'"
  [ -f "$ENV" ] || pare "não achei $ENV."
  [ -f "$ROTA" ] || pare "não achei $ROTA."
  ok "instalação encontrada (anzol-web, $ENV, $ROTA)"
}

rota() {
  conferir_instalacao
  if [ -f "$ROTA_NOVA" ]; then ok "a rota de $NOVO já existe ($ROTA_NOVA)"; return; fi
  python3 - "$ROTA" "$ROTA_NOVA" "$ANTIGO" "$NOVO" <<'PY'
import copy, json, os, sys
origem, destino, antigo, novo = sys.argv[1:]
try:
    dados = json.load(open(origem))
except ValueError:
    sys.exit("  PAREI: a rota atual não é JSON. Mande o conteúdo do arquivo para o Claude ajustar.")
novos = {}
for nome, r in dados.get("http", {}).get("routers", {}).items():
    regra = r.get("rule", "")
    if f"Host(`{antigo}`)" not in regra:
        continue
    r2 = copy.deepcopy(r)
    r2["rule"] = regra.replace(f"Host(`{antigo}`)", f"Host(`{novo}`)")
    if isinstance(r2.get("tls"), dict):
        r2["tls"].pop("domains", None)  # certificado próprio, separado do domínio antigo
    novos[nome + "-novo"] = r2
if not novos:
    sys.exit(f"  PAREI: não achei Host(`{antigo}`) em {origem}. Mande o conteúdo para o Claude.")
tmp = destino + ".tmp"
open(tmp, "w").write(json.dumps({"http": {"routers": novos}}, indent=2))
os.chmod(tmp, 0o644)
os.replace(tmp, destino)
print(f"  ok  rota(s) de {novo} criadas em {destino}: " + ", ".join(novos))
PY
  ok "a rota de $ANTIGO ($ROTA) não foi alterada"
  echo
  echo "Próximo: Cloudflare e Meta (seção 2.1 da auditoria). Depois: bash $0 trocar"
  echo "Para desfazer: rm $ROTA_NOVA"
}

trocar() {
  conferir_instalacao
  local codigo
  codigo=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "https://$NOVO/api/health" || true)
  [ "$codigo" = 200 ] || pare "https://$NOVO/api/health respondeu $codigo. Termine a rota e o Cloudflare antes (bash $0 conferir)."
  ok "o domínio novo já chega no app"

  mkdir -p "$BACKUPS"
  docker exec anzol-postgres pg_dump -U postgres -Fc openreply > "$BACKUPS/openreply-$AGORA.dump"
  [ -s "$BACKUPS/openreply-$AGORA.dump" ] || pare "o backup saiu vazio."
  ok "backup do banco: $BACKUPS/openreply-$AGORA.dump ($(du -h "$BACKUPS/openreply-$AGORA.dump" | cut -f1))"
  cp -p "$ENV" "$BACKUPS/anzol.env.antes-$AGORA"
  ok "cópia das variáveis: $BACKUPS/anzol.env.antes-$AGORA"

  python3 - "$ENV" "https://$NOVO" <<'PY'
import sys
caminho, url = sys.argv[1:]
novos = {"NEXTAUTH_URL": url, "ANZOL_MCP_ORIGIN": url}
linhas = [l for l in open(caminho).read().splitlines() if l.split("=", 1)[0] not in novos]
linhas += [f"{k}={v}" for k, v in novos.items()]
open(caminho, "w").write("\n".join(linhas) + "\n")
PY
  chmod 600 "$ENV"
  ok "NEXTAUTH_URL e ANZOL_MCP_ORIGIN = https://$NOVO"

  if [ ! -f "$INSTALADOR" ]; then
    curl -fsS "$INSTALADOR_URL" -o "$INSTALADOR"
    ok "instalador baixado em $INSTALADOR"
  fi
  echo "== Deploy da main (puxa o código novo, reconstrói e recria web, worker e cron)"
  bash "$INSTALADOR"
  echo
  conferir
}

conferir() {
  for host in "$NOVO" "$ANTIGO"; do
    for caminho in / /api/health /login; do
      printf '  %-28s %-12s HTTP %s\n' "$host" "$caminho" \
        "$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "https://$host$caminho" || echo erro)"
    done
  done
  if [ -f "$ENV" ]; then
    printf '  NEXTAUTH_URL atual: %s\n' "$(grep -m1 '^NEXTAUTH_URL=' "$ENV" | cut -d= -f2-)"
  fi
  if docker inspect anzol-web >/dev/null 2>&1; then
    printf '  versão no ar: %s\n' "$(git -C /opt/anzol/app log -1 --format='%h %s' 2>/dev/null || echo '?')"
  fi
}

case "${1:-}" in
  rota) rota ;;
  trocar) trocar ;;
  conferir) conferir ;;
  *) echo "Uso: bash $0 rota | trocar | conferir"; exit 1 ;;
esac

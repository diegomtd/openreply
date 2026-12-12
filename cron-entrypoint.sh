#!/bin/sh
set -eu
: "${CRON_SECRET:?Defina CRON_SECRET para autenticar o cron}"
cron_base=${NEXTAUTH_URL:?Defina NEXTAUTH_URL para configurar o cron}
cron_base=${cron_base%/}
case "$cron_base" in
  https://*|http://localhost:*|http://127.0.0.1:*|http://web:*) ;;
  *) echo "Origem inválida para o cron" >&2; exit 1 ;;
esac
cat > /etc/crontabs/root <<EOF
0 5 * * * curl -fsS -H "Authorization: Bearer ${CRON_SECRET}" ${cron_base}/api/cron/refresh-tokens
*/10 * * * * curl -fsS -H "Authorization: Bearer ${CRON_SECRET}" ${cron_base}/api/cron/attach-next-reel
0 7 * * * curl -fsS -H "Authorization: Bearer ${CRON_SECRET}" ${cron_base}/api/cron/snapshot-followers
30 3 * * * curl -fsS -H "Authorization: Bearer ${CRON_SECRET}" ${cron_base}/api/cron/prune
EOF
exec crond -f -l 8

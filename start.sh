#!/bin/sh
# First run: boot n8n once so it creates its encryption key, import everything, then start normally.
set -eu

marker=/home/node/.n8n/.workflows-imported

if [ ! -f "$marker" ]; then
    : "${AI_API_KEY:?}" "${SLACK_BOT_TOKEN:?}" "${HUBSPOT_TOKEN:?}"

    n8n start &
    pid=$!
    tries=0
    until wget -qO- http://127.0.0.1:5678/healthz/readiness >/dev/null 2>&1; do
        tries=$((tries + 1))
        kill -0 "$pid" 2>/dev/null && [ "$tries" -lt 90 ] || { echo "n8n did not become ready"; exit 1; }
        sleep 1
    done
    kill "$pid"
    wait "$pid" || true

    credentials=$(mktemp)
    trap 'rm -f "$credentials"' EXIT
    cat > "$credentials" <<JSON
[
  {"id": "aiModel000000000", "name": "AI model", "type": "openAiApi", "data": {"apiKey": "$AI_API_KEY", "url": "$AI_BASE_URL"}},
  {"id": "slackBot00000000", "name": "Slack", "type": "slackApi", "data": {"accessToken": "$SLACK_BOT_TOKEN"}},
  {"id": "hubspotKey000000", "name": "HubSpot", "type": "hubspotAppToken", "data": {"appToken": "$HUBSPOT_TOKEN"}},
  {"id": "outgoingMail0000", "name": "Outgoing mail", "type": "smtp", "data": {"host": "$SMTP_HOST", "port": $SMTP_PORT, "secure": false, "disableStartTls": true}}
]
JSON
    n8n import:credentials --input="$credentials"
    rm -f "$credentials"
    n8n import:workflow --separate --input=/setup/workflows

    for id in reportErrors0000 setUpTables00000 qualifyMessage00 leadIntake000000; do
        n8n publish:workflow --id="$id"
    done

    touch "$marker"
fi

exec n8n start

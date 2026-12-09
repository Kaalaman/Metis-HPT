#!/usr/bin/env bash
# Metis-HPT Hausplaner – Aktualisieren einer bestehenden Installation.
#
# Aufruf als root im Container:   bash /opt/metis-hpt/scripts/update.sh
#
# Ablauf: Datenbank sichern, git pull --ff-only, npm ci, Build, Dienst neu starten, Prüfung.
# Die Datenbank bringt der Server beim Start selbst auf den neuen Stand (Migrationen).
# Einstellungen kommen aus /etc/metis-hpt/metis-hpt.conf (von install.sh geschrieben);
# Umgebungsvariablen gehen vor.
#
# Stand: nicht in einem echten LXC gelaufen (siehe docs/INSTALL-LXC.md).

set -euo pipefail
set -E   # ERR-Falle auch in Funktionen

CONF_FILE="${CONF_FILE:-/etc/metis-hpt/metis-hpt.conf}"
if [ -r "$CONF_FILE" ]; then
  # shellcheck disable=SC1090
  . "$CONF_FILE"
fi

: "${BRANCH:=main}"
: "${APP_USER:=metis}"
: "${APP_DIR:=/opt/metis-hpt}"
: "${DATA_DIR:=/var/lib/metis-hpt}"
: "${PORT:=8585}"
: "${SERVICE:=metis-hpt}"
: "${NODE_MAJOR:=26}"
: "${KEY_FILE:=}"
: "${KNOWN_HOSTS:=}"

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"

STEP=0
step() { STEP=$((STEP + 1)); printf '\n[%s] %s\n' "$STEP" "$*"; }
info() { printf '    %s\n' "$*"; }
ok()   { printf '    OK: %s\n' "$*"; }
warn() { printf '    ACHTUNG: %s\n' "$*" >&2; }
die()  { printf '\nFEHLER: %s\n' "$*" >&2; exit 1; }

trap 'printf "\nFEHLER: Abbruch in Zeile %s (Schritt %s).\n" "$LINENO" "$STEP" >&2' ERR

APP_HOME=""
GIT_SSH=""

as_app() { runuser -u "$APP_USER" -- env HOME="$APP_HOME" PATH="$PATH" "$@"; }

git_app() {
  if [ -n "$GIT_SSH" ]; then
    as_app env GIT_SSH_COMMAND="$GIT_SSH" git "$@"
  else
    as_app git "$@"
  fi
}

in_app_dir() { as_app bash -c 'cd "$1" && shift && exec "$@"' _ "$APP_DIR" "$@"; }

lxc_ip() {
  local ip=""
  if command -v ip >/dev/null 2>&1; then
    ip="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") {print $(i + 1); exit}}' || true)"
  fi
  if [ -z "$ip" ]; then
    ip="$(hostname -I 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' | grep -v '^127\.' | head -n 1 || true)"
  fi
  printf '%s\n' "$ip"
}

wait_health() {
  local addr="$1" i
  for i in $(seq 1 20); do
    if curl -fsS --max-time 3 "http://${addr}:${PORT}/api/health" 2>/dev/null; then
      printf '\n'
      return 0
    fi
    sleep 1.5
  done
  return 1
}

main() {
  cd /

  step "Voraussetzungen prüfen"
  [ "$(id -u)" -eq 0 ] || die "Bitte als root ausführen."
  [ -d "$APP_DIR/.git" ] || die "$APP_DIR ist keine Installation. Zuerst scripts/install.sh ausführen."
  id "$APP_USER" >/dev/null 2>&1 || die "Benutzer $APP_USER fehlt. Zuerst scripts/install.sh ausführen."
  APP_HOME="$(getent passwd "$APP_USER" | cut -d: -f6)"
  node -e 'const major = Number(process.versions.node.split(".")[0]);
           if (major < Number(process.argv[1])) process.exit(1);
           require("node:sqlite");' "$NODE_MAJOR" >/dev/null 2>&1 \
    || die "Node.js $NODE_MAJOR oder neuer mit node:sqlite fehlt. scripts/install.sh richtet es ein."
  if [ -n "$KEY_FILE" ] && [ -f "$KEY_FILE" ]; then
    GIT_SSH="ssh -i $KEY_FILE -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$KNOWN_HOSTS"
  fi
  ok "Installation gefunden, Node.js $(node -v)"

  step "Datenbank sichern"
  if [ -f "$DATA_DIR/metis.sqlite" ]; then
    bash "$APP_DIR/scripts/backup.sh"
    ok "gesichert"
  else
    info "Noch keine Datenbank vorhanden, nichts zu sichern."
  fi

  step "Quelltext aktualisieren (git pull --ff-only, Zweig $BRANCH)"
  local before after
  before="$(git_app -C "$APP_DIR" rev-parse --short HEAD)"
  git_app -C "$APP_DIR" fetch --quiet origin
  git_app -C "$APP_DIR" checkout --quiet "$BRANCH"
  git_app -C "$APP_DIR" pull --ff-only --quiet origin "$BRANCH"
  after="$(git_app -C "$APP_DIR" rev-parse --short HEAD)"
  if [ "$before" = "$after" ]; then
    ok "schon aktuell ($after); Pakete und Oberfläche werden trotzdem neu gebaut"
  else
    ok "$before -> $after"
  fi

  step "Pakete der App und Oberfläche (npm ci, npm run build)"
  in_app_dir npm ci --no-audit --no-fund
  in_app_dir npm run build
  [ -f "$APP_DIR/web/dist/index.html" ] || die "Build ohne Ergebnis: web/dist/index.html fehlt."
  ok "Oberfläche gebaut"

  step "Dienst $SERVICE neu starten"
  systemctl restart "$SERVICE"
  ok "neu gestartet"

  step "Prüfung"
  local ip addr
  ip="$(lxc_ip)"
  if [ -n "$ip" ]; then
    addr="$ip"
  else
    addr="127.0.0.1"
    warn "Keine IP-Adresse des Containers ermittelbar. Prüfe ersatzweise über 127.0.0.1."
  fi
  if wait_health "$addr"; then
    ok "Server antwortet auf http://${addr}:${PORT}/api/health"
  else
    systemctl --no-pager --lines=20 status "$SERVICE" || true
    die "Server antwortet nicht auf http://${addr}:${PORT}/api/health. Protokoll: journalctl -u $SERVICE -n 50"
  fi

  printf '\nMetis-HPT ist aktualisiert.\n'
  if [ -n "$ip" ]; then
    printf '  Adresse im Heimnetz:  http://%s:%s\n' "$ip" "$PORT"
  else
    printf '  Adresse im Heimnetz:  http://<IP des Containers>:%s\n' "$PORT"
  fi
}

main "$@"
exit 0

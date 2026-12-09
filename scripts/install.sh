#!/usr/bin/env bash
# Metis-HPT Hausplaner – Installation in einem bestehenden Debian-LXC.
#
# Aufruf als root im Container:   bash install.sh
# Legt KEINEN Container an. Erneutes Ausführen aktualisiert die App
# (git pull --ff-only, npm ci, Build, Neustart) und lässt die Daten unberührt.
#
# Alle Einstellungen lassen sich als Umgebungsvariable vorgeben, z. B.:
#   PORT=8600 bash install.sh
#   REPO_URL=https://github.com/<Name>/<Repo>.git bash install.sh
#
# Quellen:
#   Node.js-Binärarchive und Prüfsummen:  https://nodejs.org/dist/latest-v26.x/
#   GitHub-Deploy-Keys:    https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys
#   GitHub-Fingerabdrücke: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints
#   Anleitung:             docs/INSTALL-LXC.md
#
# Stand: eine frühere Fassung lief in einem echten LXC durch, diese noch nicht (siehe docs/INSTALL-LXC.md, "Getestet / Nicht getestet").

set -euo pipefail
set -E   # ERR-Falle auch in Funktionen

CONF_FILE="${CONF_FILE:-/etc/metis-hpt/metis-hpt.conf}"

# Reihenfolge: Umgebungsvariable schlägt gespeicherte Einstellung schlägt Vorgabe.
if [ -r "$CONF_FILE" ]; then
  # shellcheck disable=SC1090
  . "$CONF_FILE"
fi

# ---- Einstellungen (Vorgaben) ------------------------------------------------
: "${REPO_URL:=git@github.com:Kaalaman/Metis-HPT.git}"   # SSH = Deploy-Key; https = ohne Schlüssel
: "${BRANCH:=main}"
: "${APP_USER:=metis}"
: "${APP_HOME:=/home/metis}"            # Heimatordner des Dienstbenutzers (SSH-Schlüssel, npm-Zwischenspeicher)
: "${APP_DIR:=/opt/metis-hpt}"          # Quelltext
: "${DATA_DIR:=/var/lib/metis-hpt}"     # Datenbank
: "${BACKUP_DIR:=/var/backups/metis-hpt}"
: "${BACKUP_KEEP:=14}"                  # so viele Sicherungen bleiben liegen
: "${HOST:=0.0.0.0}"
: "${PORT:=8585}"
: "${SERVICE:=metis-hpt}"
: "${NODE_MAJOR:=26}"
: "${NODE_DIR:=/opt/nodejs}"
: "${METIS_HARDEN:=0}"                  # 1 = zusätzliche systemd-Härtung (braucht Namespaces, ungetestet)
# Fingerabdruck des Ed25519-Hostschlüssels von github.com, wie GitHub ihn veröffentlicht (Quelle siehe oben).
: "${GITHUB_ED25519_FP:=SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU}"
# Für einen anderen SSH-Server als github.com: dessen Ed25519-Fingerabdruck hier vorgeben.
: "${SSH_HOST_FINGERPRINT:=}"
# ------------------------------------------------------------------------------

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"
export DEBIAN_FRONTEND=noninteractive

STEP=0
step() { STEP=$((STEP + 1)); printf '\n[%s] %s\n' "$STEP" "$*"; }
info() { printf '    %s\n' "$*"; }
ok()   { printf '    OK: %s\n' "$*"; }
warn() { printf '    ACHTUNG: %s\n' "$*" >&2; }
die()  { printf '\nFEHLER: %s\n' "$*" >&2; exit 1; }

trap 'printf "\nFEHLER: Abbruch in Zeile %s (Schritt %s).\n" "$LINENO" "$STEP" >&2' ERR

# Das Skript soll nie ohne Meldung enden.
on_signal() {
  printf '\nAbgebrochen durch Signal %s (Schritt %s).\n' "$1" "$STEP" >&2
  printf 'Zum Kopieren in der Konsole die Maus oder Strg+Umschalt+C verwenden, nicht Strg+C.\n' >&2
  printf 'Einfach "bash install.sh" erneut starten; ein schon erzeugter Schlüssel bleibt erhalten.\n' >&2
  trap - EXIT
  exit 130
}
trap 'on_signal INT' INT
trap 'on_signal TERM' TERM
trap 'on_signal HUP' HUP

on_exit() {
  local code=$?
  if [ "$code" -ne 0 ]; then
    printf '\nInstallation NICHT abgeschlossen (Exit-Code %s, Schritt %s).\n' "$code" "$STEP" >&2
    printf 'Ursache beheben und "bash install.sh" erneut starten; schon Erledigtes wird übersprungen.\n' >&2
    if [ -n "${LOG_FILE:-}" ]; then
      printf 'Protokoll: %s\n' "$LOG_FILE" >&2
    fi
  fi
}
trap on_exit EXIT

# Gesamte Ausgabe zusätzlich ins Protokoll; die Eingabe bleibt am Terminal.
: "${LOG_FILE:=/var/log/metis-hpt-install.log}"
if [ "$(id -u)" -eq 0 ] && command -v tee >/dev/null 2>&1 && : >>"$LOG_FILE" 2>/dev/null; then
  printf '\n==== %s ====\n' "$(date '+%Y-%m-%d %H:%M:%S')" >>"$LOG_FILE"
  exec > >(tee -a "$LOG_FILE") 2>&1
else
  LOG_FILE=""
fi

KEY_FILE=""
KNOWN_HOSTS=""
GIT_SSH=""

as_app() { runuser -u "$APP_USER" -- env HOME="$APP_HOME" PATH="$PATH" "$@"; }

git_app() {
  if [ -n "$GIT_SSH" ]; then
    # </dev/null: git und ssh dürfen nichts von der Tastatur lesen.
    as_app env GIT_SSH_COMMAND="$GIT_SSH" git "$@" </dev/null
  else
    as_app git "$@" </dev/null
  fi
}

in_app_dir() { as_app bash -c 'cd "$1" && shift && exec "$@"' _ "$APP_DIR" "$@"; }

is_ssh_url() {
  case "$1" in
    ssh://*) return 0 ;;
    http://* | https://* | file://* | /*) return 1 ;;
    *@*:*) return 0 ;;
    *) return 1 ;;
  esac
}

ssh_host_of() {
  local url="$1" rest
  case "$url" in
    ssh://*)
      rest="${url#ssh://}"
      rest="${rest#*@}"
      rest="${rest%%/*}"
      printf '%s\n' "${rest%%:*}"
      ;;
    *)
      rest="${url#*@}"
      printf '%s\n' "${rest%%:*}"
      ;;
  esac
}

node_ok() {
  command -v node >/dev/null 2>&1 || return 1
  node -e 'const major = Number(process.versions.node.split(".")[0]);
           if (major < Number(process.argv[1])) process.exit(1);
           require("node:sqlite");' "$NODE_MAJOR" >/dev/null 2>&1
}

install_node() {
  local arch narch base tmp file name
  arch="$(dpkg --print-architecture)"
  case "$arch" in
    amd64) narch="x64" ;;
    arm64) narch="arm64" ;;
    *) die "Architektur $arch wird von diesem Skript nicht unterstützt (nur amd64 und arm64)." ;;
  esac
  base="https://nodejs.org/dist/latest-v${NODE_MAJOR}.x"
  tmp="$(mktemp -d)"
  info "Lade Prüfsummen von $base"
  curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"
  file="$(grep -Eo "node-v[0-9.]+-linux-${narch}\.tar\.xz\$" "$tmp/SHASUMS256.txt" | head -n 1 || true)"
  [ -n "$file" ] || die "Kein Archiv für linux-$narch in der Prüfsummenliste gefunden."
  info "Lade $file"
  curl -fsSL "$base/$file" -o "$tmp/$file"
  info "Prüfe SHA-256"
  (cd "$tmp" && grep " ${file}\$" SHASUMS256.txt | sha256sum -c - >/dev/null) \
    || die "Prüfsumme von $file stimmt nicht. Nichts installiert."
  name="${file%.tar.xz}"
  mkdir -p "$NODE_DIR"
  rm -rf "${NODE_DIR:?}/$name"
  tar -xJf "$tmp/$file" -C "$NODE_DIR"
  ln -sfn "$NODE_DIR/$name" "$NODE_DIR/current"
  local b
  for b in node npm npx corepack; do
    if [ -e "$NODE_DIR/current/bin/$b" ]; then
      ln -sfn "$NODE_DIR/current/bin/$b" "/usr/local/bin/$b"
    fi
  done
  rm -rf "$tmp"
  hash -r
}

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

setup_ssh_access() {
  local host expected tmp fp
  host="$(ssh_host_of "$REPO_URL")"
  KEY_FILE="$APP_HOME/.ssh/metis_deploy_ed25519"
  KNOWN_HOSTS="$APP_HOME/.ssh/known_hosts"
  GIT_SSH="ssh -i $KEY_FILE -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=15 -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$KNOWN_HOSTS"

  install -d -o "$APP_USER" -g "$APP_USER" -m 700 "$APP_HOME/.ssh"

  if [ ! -f "$KEY_FILE" ]; then
    info "Erzeuge Deploy-Key (ed25519, ohne Passphrase) für Benutzer $APP_USER"
    as_app ssh-keygen -q -t ed25519 -N "" -C "metis-hpt-deploy@$(hostname)" -f "$KEY_FILE"
  else
    info "Deploy-Key vorhanden: $KEY_FILE"
  fi

  # Hostschlüssel nur aufnehmen, wenn sein Fingerabdruck zum erwarteten passt.
  if ! as_app ssh-keygen -F "$host" -f "$KNOWN_HOSTS" >/dev/null 2>&1; then
    if [ -n "$SSH_HOST_FINGERPRINT" ]; then
      expected="$SSH_HOST_FINGERPRINT"
    elif [ "$host" = "github.com" ]; then
      expected="$GITHUB_ED25519_FP"
    else
      die "Für den SSH-Server $host ist kein Fingerabdruck bekannt. Bitte SSH_HOST_FINGERPRINT=SHA256:... vorgeben."
    fi
    tmp="$(mktemp)"
    ssh-keyscan -t ed25519 "$host" >"$tmp" 2>/dev/null || true
    [ -s "$tmp" ] || { rm -f "$tmp"; die "Hostschlüssel von $host nicht abrufbar (Netz, Port 22?)."; }
    fp="$(ssh-keygen -lf "$tmp" | awk '{print $2}' | head -n 1)"
    info "Fingerabdruck von $host:  $fp"
    info "Erwartet:                 $expected"
    if [ "$fp" != "$expected" ]; then
      rm -f "$tmp"
      die "Fingerabdruck von $host passt nicht. Nichts gespeichert. Vergleich: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints"
    fi
    cat "$tmp" >>"$KNOWN_HOSTS"
    rm -f "$tmp"
    chown "$APP_USER:$APP_USER" "$KNOWN_HOSTS"
    chmod 644 "$KNOWN_HOSTS"
    ok "Hostschlüssel von $host geprüft und in known_hosts aufgenommen"
  else
    info "Hostschlüssel von $host steht schon in known_hosts"
  fi

  # Zugang prüfen; nur wenn er fehlt, den öffentlichen Schlüssel zeigen und warten.
  local try
  for try in 1 2 3 4 5; do
    local meldung=""
    if meldung="$(git_app ls-remote --heads "$REPO_URL" 2>&1)"; then
      ok "Zugriff auf das Repository funktioniert"
      return 0
    fi
    printf '\n'
    info "Das Repository ist mit diesem Schlüssel noch nicht lesbar."
    info "Meldung: $(printf '%s\n' "$meldung" | grep -v '^$' | tail -n 2 | tr '\n' ' ' || true)"
    info "Bitte diesen öffentlichen Schlüssel bei GitHub eintragen:"
    info "  GitHub -> Repository -> Settings -> Deploy keys -> Add deploy key"
    info "  \"Allow write access\" NICHT anhaken (nur lesen)."
    printf '\n'
    cat "$KEY_FILE.pub"
    printf '\n'
    if [ ! -t 0 ]; then
      die "Kein Terminal für die Rückfrage. Schlüssel eintragen und das Skript erneut starten."
    fi
    info "Der Schlüssel steht auch in der Datei: cat $KEY_FILE.pub"
    info "Kopieren mit der Maus oder Strg+Umschalt+C - NICHT Strg+C (das bricht das Skript ab)."
    read -r -p "    Eingetragen? Dann Enter drücken ... " _ || true
    printf '\n'
    info "Prüfe Zugriff auf das Repository ..."
  done
  die "Zugriff auf $REPO_URL klappt nicht. Prüfen: Schlüssel eingetragen? Repo-Adresse richtig?"
}

write_unit() {
  local unit="/etc/systemd/system/${SERVICE}.service" node_bin harden=""
  node_bin="$(command -v node)"
  if [ "$METIS_HARDEN" = "1" ]; then
    harden="ProtectSystem=strict
ReadWritePaths=$DATA_DIR
ProtectHome=true
PrivateTmp=true
PrivateDevices=true"
  fi
  cat >"$unit" <<EOF
[Unit]
Description=Metis-HPT Hausplaner
After=network.target

[Service]
Type=simple
User=$APP_USER
Group=$APP_USER
WorkingDirectory=$APP_DIR
Environment=HOST=$HOST
Environment=PORT=$PORT
Environment=DATA_DIR=$DATA_DIR
ExecStart=$node_bin server/src/index.ts
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
$harden

[Install]
WantedBy=multi-user.target
EOF
  chmod 644 "$unit"
  systemctl daemon-reload
}

write_conf() {
  install -d -m 755 "$(dirname "$CONF_FILE")"
  cat >"$CONF_FILE" <<EOF
# Einstellungen von Metis-HPT, geschrieben von scripts/install.sh.
# Wird von install.sh, update.sh und backup.sh gelesen. Keine Zugangsdaten hier eintragen.
: "\${REPO_URL:=$REPO_URL}"
: "\${BRANCH:=$BRANCH}"
: "\${APP_USER:=$APP_USER}"
: "\${APP_HOME:=$APP_HOME}"
: "\${APP_DIR:=$APP_DIR}"
: "\${DATA_DIR:=$DATA_DIR}"
: "\${BACKUP_DIR:=$BACKUP_DIR}"
: "\${BACKUP_KEEP:=$BACKUP_KEEP}"
: "\${HOST:=$HOST}"
: "\${PORT:=$PORT}"
: "\${SERVICE:=$SERVICE}"
: "\${NODE_MAJOR:=$NODE_MAJOR}"
: "\${NODE_DIR:=$NODE_DIR}"
: "\${METIS_HARDEN:=$METIS_HARDEN}"
: "\${KEY_FILE:=$KEY_FILE}"
: "\${KNOWN_HOSTS:=$KNOWN_HOSTS}"
EOF
  chmod 644 "$CONF_FILE"
}

main() {
  cd /

  # 1 ---------------------------------------------------------------------------
  step "Voraussetzungen prüfen"
  [ "$(id -u)" -eq 0 ] || die "Bitte als root ausführen."
  [ -f /etc/debian_version ] || die "Kein Debian gefunden (/etc/debian_version fehlt)."
  [ -d /run/systemd/system ] || die "systemd läuft nicht. Der Dienst lässt sich so nicht einrichten."
  case "$REPO_URL" in
    *://*:*@*) die "REPO_URL enthält Zugangsdaten. Bitte ohne Kennwort oder Token angeben." ;;
  esac
  getent hosts nodejs.org >/dev/null 2>&1 || die "Kein Netz oder keine Namensauflösung (nodejs.org nicht auffindbar)."
  ok "Debian $(cat /etc/debian_version), root, systemd, Namensauflösung"

  # 2 ---------------------------------------------------------------------------
  step "Pakete installieren (git, curl, ca-certificates, sqlite3, openssh-client, xz-utils)"
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends \
    git curl ca-certificates sqlite3 openssh-client xz-utils iproute2 >/dev/null
  ok "Pakete vorhanden"

  # 3 ---------------------------------------------------------------------------
  step "Node.js $NODE_MAJOR"
  if node_ok; then
    ok "passendes Node.js schon vorhanden: $(node -v) ($(command -v node))"
  else
    if command -v node >/dev/null 2>&1; then
      info "Vorhandenes Node.js $(node -v 2>/dev/null || echo '?') reicht nicht."
    fi
    install_node
    node_ok || die "Node.js $NODE_MAJOR ist installiert, aber die Prüfung schlägt fehl (Version oder node:sqlite)."
    ok "installiert: $(node -v) ($(command -v node)), node:sqlite lädt"
  fi
  command -v npm >/dev/null 2>&1 || die "npm fehlt. Node.js bitte vollständig installieren."

  # 4 ---------------------------------------------------------------------------
  step "Systembenutzer $APP_USER"
  if id "$APP_USER" >/dev/null 2>&1; then
    APP_HOME="$(getent passwd "$APP_USER" | cut -d: -f6)"
    ok "vorhanden, Heimatordner $APP_HOME"
  else
    useradd --system --user-group --create-home --home-dir "$APP_HOME" \
      --shell /usr/sbin/nologin "$APP_USER"
    ok "angelegt, Heimatordner $APP_HOME"
  fi
  install -d -o "$APP_USER" -g "$APP_USER" -m 750 "$APP_HOME"

  # 5 ---------------------------------------------------------------------------
  step "Quelltext nach $APP_DIR ($REPO_URL, Zweig $BRANCH)"
  if is_ssh_url "$REPO_URL"; then
    setup_ssh_access
  else
    info "Kein SSH-Zugang nötig (REPO_URL ist keine SSH-Adresse)."
  fi

  local updating=0
  if [ -d "$APP_DIR/.git" ]; then
    updating=1
    if [ "$(stat -c %U "$APP_DIR")" != "$APP_USER" ]; then
      info "Übergebe $APP_DIR an Benutzer $APP_USER"
      chown -R "$APP_USER:$APP_USER" "$APP_DIR"
    fi
    if [ -f "$DATA_DIR/metis.sqlite" ] && [ -f "$APP_DIR/scripts/backup.sh" ]; then
      info "Sichere die Datenbank vor dem Aktualisieren"
      bash "$APP_DIR/scripts/backup.sh"
    fi
    git_app -C "$APP_DIR" fetch --quiet origin
    git_app -C "$APP_DIR" checkout --quiet "$BRANCH"
    git_app -C "$APP_DIR" pull --ff-only --quiet origin "$BRANCH"
    ok "aktualisiert auf $(git_app -C "$APP_DIR" rev-parse --short HEAD)"
  else
    if [ -e "$APP_DIR" ] && [ -n "$(ls -A "$APP_DIR" 2>/dev/null)" ]; then
      die "$APP_DIR existiert, ist nicht leer und kein Git-Repository. Bitte prüfen."
    fi
    install -d -o "$APP_USER" -g "$APP_USER" -m 755 "$APP_DIR"
    git_app clone --quiet --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
    ok "geklont, Stand $(git_app -C "$APP_DIR" rev-parse --short HEAD)"
  fi

  # 6 ---------------------------------------------------------------------------
  step "Pakete der App und Oberfläche (npm ci, npm run build) als $APP_USER"
  in_app_dir npm ci --no-audit --no-fund
  in_app_dir npm run build
  [ -f "$APP_DIR/web/dist/index.html" ] || die "Build ohne Ergebnis: web/dist/index.html fehlt."
  ok "Oberfläche gebaut"

  # 7 ---------------------------------------------------------------------------
  step "Datenordner $DATA_DIR"
  install -d -o "$APP_USER" -g "$APP_USER" -m 750 "$DATA_DIR"
  install -d -o "$APP_USER" -g "$APP_USER" -m 750 "$BACKUP_DIR"
  if [ -f "$DATA_DIR/metis.sqlite" ]; then
    ok "vorhandene Datenbank bleibt unberührt"
  else
    ok "angelegt; die Datenbank entsteht beim ersten Start"
  fi

  # 8 ---------------------------------------------------------------------------
  step "Dienst $SERVICE (systemd)"
  write_conf
  write_unit
  systemctl enable --quiet "$SERVICE"
  systemctl restart "$SERVICE"
  ok "Dienst eingerichtet und gestartet (lauscht auf $HOST:$PORT)"

  # 9 ---------------------------------------------------------------------------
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

  printf '\n'
  if [ "$updating" -eq 1 ]; then
    printf 'Metis-HPT ist aktualisiert.\n'
  else
    printf 'Metis-HPT ist installiert.\n'
  fi
  if [ -n "$ip" ]; then
    printf '  Adresse im Heimnetz:  http://%s:%s\n' "$ip" "$PORT"
  else
    printf '  Adresse im Heimnetz:  http://<IP des Containers>:%s  (IP mit "ip -4 addr" nachsehen)\n' "$PORT"
  fi
  printf '  Protokoll:            journalctl -u %s -f\n' "$SERVICE"
  printf '  Aktualisieren:        bash %s/scripts/update.sh\n' "$APP_DIR"
  printf '  Sichern:              bash %s/scripts/backup.sh\n' "$APP_DIR"
  printf '  Kein Passwortschutz: nicht ins Internet freigeben, keine Portweiterleitung.\n'
}

main "$@"
exit 0

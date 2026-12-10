#!/usr/bin/env bash
# Metis-HPT Hausplaner – Sicherung der Datenbank und der Fotos.
#
# Aufruf als root im Container:   bash /opt/metis-hpt/scripts/backup.sh
# Der Dienst darf dabei laufen.
#
# Die Datenbank läuft im WAL-Modus: Neue Daten stehen zunächst in metis.sqlite-wal,
# nicht in metis.sqlite. Deshalb wird hier nie die Datei kopiert, sondern über
# sqlite3 ".backup" eine vollständige, in sich stimmige Kopie geschrieben.
#   https://www.sqlite.org/wal.html   https://www.sqlite.org/cli.html   https://www.sqlite.org/backup.html
#
# Einstellungen (Umgebungsvariable schlägt /etc/metis-hpt/metis-hpt.conf schlägt Vorgabe):
#   DATA_DIR     Ordner mit metis.sqlite            Vorgabe /var/lib/metis-hpt
#   BACKUP_DIR   Zielordner                         Vorgabe /var/backups/metis-hpt
#   BACKUP_KEEP  so viele Sicherungen bleiben       Vorgabe 14 (ältere werden gelöscht; 0 = nie löschen)
#
# Stand: nicht in einem echten LXC gelaufen (siehe docs/INSTALL-LXC.md).

set -euo pipefail

CONF_FILE="${CONF_FILE:-/etc/metis-hpt/metis-hpt.conf}"
if [ -r "$CONF_FILE" ]; then
  # shellcheck disable=SC1090
  . "$CONF_FILE"
fi

: "${APP_USER:=metis}"
: "${DATA_DIR:=/var/lib/metis-hpt}"
: "${BACKUP_DIR:=/var/backups/metis-hpt}"
: "${BACKUP_KEEP:=14}"

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"

die() { printf 'FEHLER: %s\n' "$*" >&2; exit 1; }

# Als root: Befehle als Dienstbenutzer ausführen, damit im Datenordner keine
# Dateien mit falschem Besitzer entstehen. Sonst: direkt.
as_owner() {
  if [ "$(id -u)" -eq 0 ]; then
    runuser -u "$APP_USER" -- "$@"
  else
    "$@"
  fi
}

main() {
  cd /
  local db="$DATA_DIR/metis.sqlite" stamp target tmp check

  command -v sqlite3 >/dev/null 2>&1 || die "sqlite3 fehlt. Installieren mit: apt install sqlite3"
  case "$BACKUP_KEEP" in
    '' | *[!0-9]*) die "BACKUP_KEEP muss eine ganze Zahl sein (ist: $BACKUP_KEEP)." ;;
  esac
  case "$BACKUP_DIR$DATA_DIR" in
    *"'"*) die "Pfade mit einfachem Anführungszeichen werden nicht unterstützt." ;;
  esac

  if [ ! -f "$db" ]; then
    printf 'Keine Datenbank unter %s – nichts zu sichern.\n' "$db"
    return 0
  fi

  if [ "$(id -u)" -eq 0 ]; then
    install -d -o "$APP_USER" -g "$APP_USER" -m 750 "$BACKUP_DIR"
  else
    mkdir -p "$BACKUP_DIR"
  fi

  stamp="$(date +%Y-%m-%d_%H%M%S)"
  target="$BACKUP_DIR/metis-$stamp.sqlite"
  tmp="$target.teil"

  as_owner sqlite3 "$db" ".timeout 10000" ".backup '$tmp'"
  [ -s "$tmp" ] || die "Sicherung ist leer: $tmp"

  check="$(as_owner sqlite3 "$tmp" "PRAGMA integrity_check;" | head -n 1)"
  if [ "$check" != "ok" ]; then
    rm -f "$tmp"
    die "Prüfung der Sicherung fehlgeschlagen (integrity_check: $check)."
  fi
  mv "$tmp" "$target"
  printf 'Sicherung geschrieben: %s (%s Bytes)\n' "$target" "$(stat -c %s "$target")"

  # Fotos (seit 0.27.0): Dateien unter $DATA_DIR/fotos ändern sich nie. Deshalb nur neue dazukopieren
  # (-n überschreibt nichts); was der Server als unbenutzt entfernt, bleibt in der Sicherung liegen.
  # Gilt für alle Sicherungen gemeinsam und wird von BACKUP_KEEP nicht aufgeräumt.
  if [ -d "$DATA_DIR/fotos" ]; then
    if [ "$(id -u)" -eq 0 ]; then
      install -d -o "$APP_USER" -g "$APP_USER" -m 750 "$BACKUP_DIR/fotos"
    else
      mkdir -p "$BACKUP_DIR/fotos"
    fi
    as_owner find "$DATA_DIR/fotos" -maxdepth 1 -type f ! -name '*.teil' -exec cp -p -n -t "$BACKUP_DIR/fotos" -- {} +
    printf 'Fotos gesichert nach %s (%s Dateien)\n' "$BACKUP_DIR/fotos" "$(find "$BACKUP_DIR/fotos" -maxdepth 1 -type f | wc -l)"
  fi

  if [ "$BACKUP_KEEP" -gt 0 ]; then
    # Dateinamen enthalten nur Datum und Uhrzeit, deshalb ist die Namensreihenfolge die Zeitreihenfolge.
    local old
    find "$BACKUP_DIR" -maxdepth 1 -type f -name 'metis-*.sqlite' | sort -r | tail -n "+$((BACKUP_KEEP + 1))" |
      while IFS= read -r old; do
        rm -f -- "$old"
        printf 'Alte Sicherung gelöscht: %s\n' "$old"
      done
  fi
}

main "$@"
exit 0

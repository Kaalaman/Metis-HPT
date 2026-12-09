# Betrieb im LXC-Container

Die App ist ein einzelner Node.js-Dienst. Er liefert die Oberfläche aus, spricht REST und WebSocket
und schreibt in genau eine SQLite-Datei. Gedacht ist der Betrieb nur im Heimnetz: Es gibt keine
Anmeldung mit Passwort, jeder wählt nur einen Namen. Den Dienst deshalb nicht ins Internet freigeben.

## Voraussetzungen

- Node.js 26 oder neuer (der Server läuft direkt als TypeScript, ein Build ist nur für die Oberfläche nötig)
- git

## Einrichten

```sh
git clone https://github.com/Kaalaman/Metis-HPT.git /opt/metis-hpt
cd /opt/metis-hpt
npm ci
npm run build        # baut die Oberfläche nach web/dist
```

## Einstellungen (Umgebungsvariablen)

| Variable   | Standard  | Bedeutung                                   |
| ---------- | --------- | ------------------------------------------- |
| `HOST`     | `0.0.0.0` | Adresse, auf der der Server lauscht         |
| `PORT`     | `8585`    | Port                                        |
| `DATA_DIR` | `./data`  | Ordner für die Datenbankdatei `metis.sqlite` |

## Als Dienst starten (systemd)

`/etc/systemd/system/metis-hpt.service`:

```ini
[Unit]
Description=Metis-HPT Hausplaner
After=network.target

[Service]
WorkingDirectory=/opt/metis-hpt
Environment=DATA_DIR=/var/lib/metis-hpt
Environment=PORT=8585
ExecStart=/usr/bin/node server/src/index.ts
Restart=on-failure
User=metis
Group=metis

[Install]
WantedBy=multi-user.target
```

```sh
useradd --system --home /var/lib/metis-hpt --create-home metis
systemctl daemon-reload
systemctl enable --now metis-hpt
```

Danach ist die App unter `http://<Adresse des Containers>:8585` erreichbar.
Der Pfad zu `node` kann je nach Installation abweichen (`which node`).

## Aktualisieren

```sh
cd /opt/metis-hpt
git pull
npm ci
npm run build
systemctl restart metis-hpt
```

Die Datenbank wird beim Start selbst auf den neuen Stand gebracht (Migrationen).

## Sicherung

Alles liegt in `DATA_DIR`. Die Datenbank läuft im WAL-Modus; neben `metis.sqlite` können deshalb
`metis.sqlite-wal` und `metis.sqlite-shm` liegen. Für eine sichere Kopie im laufenden Betrieb:

```sh
sqlite3 /var/lib/metis-hpt/metis.sqlite ".backup '/pfad/zur/sicherung/metis-$(date +%F).sqlite'"
```

Alternativ den Dienst stoppen und den ganzen Ordner kopieren. Zusätzlich lassen sich Projekte und
die Bibliothek in der App als JSON-Datei exportieren.

## Stammdaten der Bibliothek

Die Dateien in `server/seed/*.json` werden beim Start eingelesen. Jeder Eintrag wird nur einmal
angelegt; was Nutzer später ändern oder löschen, wird nicht überschrieben. Kommen mit einem Update
neue Einträge dazu, werden nur diese ergänzt. Das Format steht in `server/seed/LIESMICH.md`.

# Installation im LXC-Container

Die App ist ein einzelner Node.js-Dienst. Er liefert die Oberfläche aus, spricht REST und WebSocket
und schreibt in genau eine SQLite-Datei. Gedacht ist der Betrieb nur im Heimnetz: Es gibt keine
Anmeldung mit Passwort, jeder wählt nur einen Namen. Den Dienst deshalb nicht ins Internet freigeben.

**Annahme dieser Anleitung:** Proxmox VE, LXC-Container mit Debian 12 (bookworm) oder Debian 13
(trixie), unprivilegiert, nur im Heimnetz erreichbar, Architektur amd64. Alle Befehle im Container
laufen als `root`. Für andere Umgebungen gilt die Anleitung nur sinngemäß.

Stand der Prüfung: 9. Dezember 2026, Node.js v26.15.0, Repo-Stand `bd13a98`.

## Minimal-Anleitung

Für einen bestehenden Debian-LXC. Eine frühere Fassung des Skripts lief am 9. Dezember 2026 in einem echten LXC durch; die aktuelle noch nicht
(siehe „Getestet / Nicht getestet“).

1. Auf GitHub `scripts/install.sh` öffnen, „Raw“ anzeigen, alles kopieren.
2. Im LXC als root: `nano install.sh`, einfügen, Strg+O, Enter, Strg+X.
3. `bash install.sh`
4. Das Skript zeigt einen öffentlichen Schlüssel: bei GitHub im Repo unter Settings → Deploy keys →
   Add deploy key eintragen, „Allow write access“ nicht anhaken, dann im Container Enter drücken.
5. Am Ende die ausgegebene Adresse `http://<IP des LXC>:8585` im Browser öffnen.

Zum Kopieren des Schlüssels in der Konsole die Maus oder Strg+Umschalt+C verwenden, nicht Strg+C
(Strg+C bricht das Skript ab). Der Schlüssel steht auch in der Datei:
`cat /home/metis/.ssh/metis_deploy_ed25519.pub`. Bei einem Abbruch einfach `bash install.sh` erneut
starten: Erledigtes wird übersprungen, der Schlüssel bleibt erhalten. Die gesamte Ausgabe steht
zusätzlich in `/var/log/metis-hpt-install.log`.

Später aktualisieren: `bash /opt/metis-hpt/scripts/update.sh`  
Sichern: `bash /opt/metis-hpt/scripts/backup.sh`  
(Datenbank als `metis-<Zeit>.sqlite`, dazu neue Fotos aus `<DATA_DIR>/fotos` nach `<BACKUP_DIR>/fotos`.)

## Getestet / Nicht getestet

Diese Anleitung ist **nicht in einem LXC-Container durchgespielt worden.** Auf dem Prüfrechner
(Windows 11) gab es weder WSL noch Docker, also auch keinen Ersatztest unter Linux. Jeder Befehl
unten, der im Container oder auf dem Proxmox-Host läuft, ist deshalb ungetestet, auch wenn er aus
der verlinkten Dokumentation stammt.

### Getestet (unter Windows 11, Node.js v26.15.0)

| Was | Ergebnis |
| --- | --- |
| Server startet mit `PORT`, `HOST`, `DATA_DIR` aus der Umgebung, legt den Datenordner an | ja; `/api/health` antwortet `{"ok":true,"version":"0.0.1","schemaVersion":2}` |
| Stammdaten werden beim ersten Start eingelesen | ja; Protokoll meldet `materialien: 409`, `fehler: []` |
| `node:sqlite` ohne Flag verfügbar | ja; `require('node:sqlite')` läuft, eingebautes SQLite 3.54.1 |
| Groß-/Kleinschreibung aller relativen Importe gegen die echten Dateinamen (Prüfskript, `server/`, `shared/`, `web/src/`, `web/test/`) | Repo-Stand `HEAD` (aus `git archive`): 75 Dateien, 219 Importe, 0 Abweichungen. Arbeitsordner mit laufenden, noch nicht eingecheckten Änderungen: 89 Dateien, 282 Importe, 0 Abweichungen in der Schreibweise |
| Importe mit Dateiendung (Node verlangt sie, siehe [Node-Doku zu TypeScript](https://nodejs.org/api/typescript.html)) | in `server/` und `shared/` haben alle relativen Importe eine Endung |
| Zeilenenden | alle 75 eingecheckten Dateien liegen mit LF im Repo (`git ls-files --eol`); `.gitattributes` erzwingt LF, nur `*.bat` CRLF |
| Dateinamen, die sich nur in Groß-/Kleinschreibung unterscheiden | keine |
| Pfadbau im Server | nur `node:path` (`resolve`, `join`) und `import.meta.dirname`, keine festen Trenner, keine Laufwerksbuchstaben |
| Windows-eigene Aufrufe im Server | keine (`child_process`, `process.platform`, `.cmd`/`.exe` kommen in `server/`, `shared/`, `web/src/` nicht vor); `start.bat` wird unter Linux nicht gebraucht |
| `package-lock.json` enthält die Linux-Binärpakete der Build-Werkzeuge | ja (`@rolldown/binding-linux-x64-gnu`, `@typescript/typescript-linux-x64` und weitere); einziges Paket mit Installationsskript ist `fsevents` (nur macOS) |

### Durchgesehen, aber nicht ausgeführt

- **Signale:** `server/src/index.ts` behandelt `SIGINT` und `SIGTERM`, schließt Server und Datenbank
  und endet mit Code 0. Das passt zu systemd, das beim Stoppen `SIGTERM` schickt
  ([systemd.service](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html)).
  Unter Windows lässt sich `SIGTERM` nicht so auslösen; das saubere Beenden unter Linux ist ungetestet.
- **npm-Skripte:** `start`, `build`, `dev`, `typecheck` enthalten nichts Shell-Abhängiges. `test`
  übergibt die Suchmuster in doppelten Anführungszeichen an `node --test`; so empfiehlt es die
  [Node-Doku zum Testlauf](https://nodejs.org/api/test.html). Unter einer Linux-Shell nicht ausgeführt.

### Skripte in `scripts/` (nur unter Windows mit Git-Bash geprüft)

| Was | Ergebnis |
| --- | --- |
| Syntaxprüfung `bash -n` für `install.sh`, `update.sh`, `backup.sh` (Git-Bash, GNU bash 5.3.15) | alle drei ohne Meldung |
| Zeilenenden und Kodierung | LF, UTF-8 ohne BOM |
| Erkennen von SSH- und HTTPS-Adressen, Herauslesen des Servernamens | an vier Beispieladressen richtig |
| Auswahl des Node.js-Archivs aus der echten Liste `https://nodejs.org/dist/latest-v26.x/SHASUMS256.txt` | findet `node-v26.15.0-linux-x64.tar.xz` |
| Hostschlüssel von github.com per `ssh-keyscan`, Vergleich mit dem im Skript hinterlegten Fingerabdruck | stimmt überein (`SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU`) |
| Herauslesen der IP-Adresse aus einer Beispielausgabe von `ip -4 route get` und `hostname -I` | richtig |

Im echten Debian-LXC gelaufen (9. Dezember 2026, laut Rückmeldung des Betreibers; Debian-Version nicht bekannt):
`install.sh` in der Fassung des Commits `0739ce3` lief im zweiten Anlauf durch – Deploy-Key, Klonen,
`npm ci`, Build, systemd-Dienst; die Startseite ist unter der IP des Containers auf Port 8585 erreichbar.
Der erste Anlauf endete nach der Rückfrage zum Schlüssel ohne Meldung (Ursache nicht belegt); daraufhin
kamen Signal- und EXIT-Fallen sowie das Protokoll ins Skript. Diese neuere Fassung ist im LXC noch nicht
gelaufen, ebenso wenig `update.sh`, `backup.sh` und `METIS_HARDEN=1`.

Zusätzlich einzeln unter Linux geprüft (Ubuntu 24.04 als root, nicht Debian, nicht im LXC, nicht das Skript als Ganzes):

| Was | Ergebnis |
| --- | --- |
| Download von `node-v26.15.0-linux-x64.tar.xz` von `nodejs.org/dist/latest-v26.x` mit SHA-256-Prüfung | ja; `node:sqlite` lädt |
| `runuser -u <Benutzer mit nologin> -- env HOME=… bash -c 'cd … && exec …'` | funktioniert |
| `sleep 1.5` | funktioniert |

**Kein einziges der drei Skripte ist als Ganzes gelaufen**, weder im LXC noch sonst unter Linux.
`shellcheck` war nicht vorhanden. Ungetestet sind insbesondere: `apt`, das Entpacken von Node.js,
`useradd`, `runuser`, das Klonen mit Deploy-Key, `npm ci` und Build als Benutzer `metis`, die
systemd-Unit, der Health-Check, `sqlite3 .backup` und das Aufräumen alter Sicherungen.

### Nicht getestet

- Anlegen des Containers (`pct create`, Proxmox-Oberfläche), Vorlagen-Download
- Installation von Node.js 26 unter Debian, auf beiden beschriebenen Wegen
- `git clone` mit Deploy-Key oder Token
- `npm ci` und `npm run build` unter Linux
- Start des Servers unter Linux, Systembenutzer, Rechte am Datenordner
- die systemd-Unit, jede einzelne Härtungs-Zeile, Autostart, Neustart bei Fehler
- Update-Ablauf
- Sicherung mit `sqlite3 .backup` und Kopie des Fotoordners, Rücksicherung, `vzdump`
- Netzwerk- und Firewall-Einstellungen in Proxmox
- Betrieb hinter einem Reverse-Proxy

Wer die Anleitung zum ersten Mal durchspielt, sollte Abweichungen hier nachtragen.

## Schnellweg mit Skript

Für einen **schon angelegten** Debian-Container. `scripts/install.sh` erledigt die Abschnitte 2 bis 5
dieser Anleitung in einem Lauf; einen Container legt es nicht an. Das Skript ist ungetestet (siehe
oben). Wer lieber jeden Schritt selbst sieht, nimmt die Handschritte ab Abschnitt 1.

### Skript in den Container bringen

Das Repository ist privat. Ein direkter Download der Datei im Container (`curl` oder `wget` auf die
Raw-Adresse) geht deshalb ohne Anmeldung nicht. Stattdessen einer dieser Wege:

- **Einfügen:** Auf GitHub `scripts/install.sh` öffnen, den ganzen Inhalt kopieren. Im Container
  `nano install.sh`, einfügen, mit Strg+O und Enter speichern, mit Strg+X schließen.
- **Vom Proxmox-Host:** Datei auf den Host legen, dann `pct push 185 install.sh /root/install.sh`
  (185 = Nummer des Containers; [pct(1)](https://pve.proxmox.com/pve-docs/pct.1.html)).
- **Per `scp`**, falls im Container ein SSH-Server läuft: `scp install.sh root@<IP des Containers>:/root/`.

### Ausführen

Im Container als `root`:

```sh
bash install.sh
```

Was das Skript tut, mit einer Statuszeile je Schritt:

1. Prüft Debian, `root`, systemd und Namensauflösung.
2. Installiert `git`, `curl`, `ca-certificates`, `sqlite3`, `openssh-client`, `xz-utils`, `iproute2`.
3. Installiert Node.js 26 als offizielles Binär-Archiv von
   [nodejs.org](https://nodejs.org/dist/latest-v26.x/) nach `/opt/nodejs`, prüft die SHA-256-Summe
   und verlinkt `node`, `npm`, `npx` nach `/usr/local/bin`. Die Signatur der Prüfsummendatei wird
   nicht geprüft. Ist schon ein Node.js ab Version 26 mit `node:sqlite` da, bleibt es unverändert.
4. Legt den Systembenutzer `metis` an (Heimatordner `/home/metis`, keine Anmeldung).
5. Erzeugt für `metis` einen Deploy-Key (ed25519, ohne Passphrase), zeigt den öffentlichen Schlüssel
   an und wartet auf Enter. In der Zwischenzeit den Schlüssel bei GitHub eintragen: Repository →
   Settings → Deploy keys → Add deploy key, „Allow write access“ **nicht** anhaken
   ([GitHub-Doku](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys)).
   Danach prüft es den Zugriff und klont nach `/opt/metis-hpt`.
6. `npm ci` und `npm run build` als Benutzer `metis`.
7. Legt `/var/lib/metis-hpt` (Daten) und `/var/backups/metis-hpt` (Sicherungen) an.
8. Schreibt die systemd-Unit `metis-hpt.service`, schaltet den Autostart ein und startet den Dienst.
9. Ermittelt die IP-Adresse des Containers, ruft dort `/api/health` ab und nennt am Ende die
   Adresse `http://<IP des Containers>:8585`.

**Hostschlüssel von GitHub:** Das Skript holt den Schlüssel mit `ssh-keyscan` und nimmt ihn nur in
`known_hosts` auf, wenn sein Fingerabdruck dem entspricht, den GitHub veröffentlicht. Beide Werte
zeigt es an; zum Gegenlesen:
[GitHub-Doku, SSH-Fingerabdrücke](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints).
Passt er nicht, bricht das Skript ab.

**Zugangsdaten:** Das Skript speichert kein Token und kein Kennwort. Der private Teil des Deploy-Keys
liegt unter `/home/metis/.ssh/metis_deploy_ed25519` im Container; wer den Container übernimmt, kann
das Repository lesen.

### Einstellungen

Alles lässt sich als Umgebungsvariable vorgeben; die Vorgaben stehen am Anfang des Skripts.

| Variable | Vorgabe | Bedeutung |
| --- | --- | --- |
| `REPO_URL` | `git@github.com:Kaalaman/Metis-HPT.git` | SSH-Adresse = Deploy-Key. Eine `https://`-Adresse (z. B. öffentliches Repo) braucht keinen Schlüssel. |
| `BRANCH` | `main` | Zweig |
| `PORT` | `8585` | Port des Dienstes |
| `HOST` | `0.0.0.0` | Adresse, auf der der Dienst lauscht |
| `APP_DIR` | `/opt/metis-hpt` | Quelltext |
| `DATA_DIR` | `/var/lib/metis-hpt` | Datenbank |
| `BACKUP_DIR` | `/var/backups/metis-hpt` | Sicherungen |
| `BACKUP_KEEP` | `14` | so viele Sicherungen bleiben liegen |
| `APP_USER` | `metis` | Dienstbenutzer |
| `METIS_HARDEN` | `0` | `1` schreibt zusätzlich die Härtung der Stufe 2 aus Abschnitt 5 in die Unit (ungetestet) |

Beispiel: `PORT=8600 bash install.sh`. Die gewählten Werte merkt sich das Skript in
`/etc/metis-hpt/metis-hpt.conf`; `update.sh` und `backup.sh` lesen sie dort.

### Erneut ausführen, aktualisieren, sichern

- **`bash install.sh` ein zweites Mal** aktualisiert: Sicherung der Datenbank, `git pull --ff-only`,
  `npm ci`, Build, Neustart. Die Daten bleiben unberührt. Ist der Deploy-Key schon eingetragen oder
  `REPO_URL` eine `https://`-Adresse, läuft es ohne Rückfrage durch.
- **`bash /opt/metis-hpt/scripts/update.sh`** macht dasselbe ohne die Einrichtungsschritte und
  sichert vorher immer die Datenbank.
- **`bash /opt/metis-hpt/scripts/backup.sh`** schreibt über `sqlite3 .backup` eine geprüfte Kopie
  nach `/var/backups/metis-hpt/metis-JJJJ-MM-TT_HHMMSS.sqlite` und löscht alles bis auf die
  neuesten 14 Sicherungen (`BACKUP_KEEP`). Tägliche Sicherung: siehe Abschnitt 7.

### Unterschiede zu den Handschritten

- Der Quelltext in `/opt/metis-hpt` gehört beim Skript dem Benutzer `metis` (er klont und baut
  selbst), bei den Handschritten `root`. Nach einer Skript-Installation deshalb zum Aktualisieren
  `update.sh` nehmen, nicht `git pull` als `root`.
- Der Deploy-Key liegt bei `metis`, nicht bei `root`.
- Node.js kommt immer als Archiv von nodejs.org (Weg B in Abschnitt 2); der Pfad in der Unit ist
  dann `/usr/local/bin/node`.
- Die Unit enthält in der Vorgabe nur `NoNewPrivileges=true`, damit der Dienst auch ohne
  Namespaces sicher startet.
- Trifft das Skript auf eine Hand-Installation (`/opt/metis-hpt` gehört `root`), übergibt es den
  Ordner an `metis`.

## 1. Container anlegen

### Empfohlene Größe

| | Empfehlung | Begründung |
| --- | --- | --- |
| Kerne | 1 bis 2 | Richtwert, nicht gemessen. Ein Node-Prozess; der zweite Kern hilft nur beim Build. |
| Arbeitsspeicher | 1024 MB | Gemessen: laufender Server im Leerlauf rund 90 MB. Bedarf von `npm ci` und `npm run build` nicht gemessen, deshalb Reserve. Richtwert. |
| Swap | 512 MB | Voreinstellung von Proxmox. |
| Platte | 4 GB | Gemessen: App samt Paketen rund 100 MB. Größe des Debian-Grundsystems und von Node.js nicht gemessen. Richtwert. |

Messwerte, alle **unter Windows 11** aufgenommen (unter Linux weichen sie ab, vor allem `node_modules`,
weil dort andere Binärpakete landen):

| Gemessen | Wert |
| --- | --- |
| Repo-Stand ohne `.git` (aus `git archive HEAD`) | 1,2 MB, 89 Dateien |
| `.git` | 0,3 MB |
| `node_modules` nach `npm install` (mit Build-Werkzeugen) | 101 MB, 6466 Dateien; davon 61 MB Windows-Binärpakete (TypeScript 27 MB, Rolldown 24 MB, Lightning CSS 9 MB) |
| `web/dist` (Stand eines älteren Builds, Oberfläche noch im Aufbau) | 0,1 MB, 3 Dateien |
| Frische Datenbank nach Einlesen der 409 Stammdaten | 0,6 MB (618 496 Bytes nach Checkpoint) |
| Arbeitsspeicher des Servers im Leerlauf (WorkingSet) | 89 bis 90 MB, Spitze 92 MB |
| Node.js-Archiv für Linux x64 (`.tar.xz`, gepackt) | 35 MB laut [Dateiliste auf nodejs.org](https://nodejs.org/dist/latest-v26.x/) |

Die Voreinstellungen von Proxmox sind 512 MB Arbeitsspeicher und 512 MB Swap; ohne Angabe darf der
Container alle Kerne nutzen ([pct(1)](https://pve.proxmox.com/pve-docs/pct.1.html)). Die Datenbank
wächst mit den Projekten; wie stark, ist nicht gemessen.

### Vorlage holen und Container erzeugen

Auf dem Proxmox-Host ([Proxmox-Doku, Container](https://pve.proxmox.com/pve-docs/chapter-pct.html)):

```sh
pveam update
pveam available --section system | grep debian
pveam download local <Name der Debian-12- oder Debian-13-Vorlage aus der Liste>
```

Der genaue Name der Vorlage ändert sich mit jeder Debian-Version, deshalb aus der Liste abschreiben.

```sh
pct create 185 local:vztmpl/<Name der Vorlage> \
  --hostname metis-hpt \
  --unprivileged 1 \
  --features nesting=1 \
  --cores 2 --memory 1024 --swap 512 \
  --rootfs local-lvm:4 \
  --net0 name=eth0,bridge=vmbr0,ip=dhcp \
  --onboot 1 --start 1
pct enter 185
```

Anpassen: `185` (freie Container-Nummer), `local-lvm` (eigener Speicher), `vmbr0` (eigene Bridge).

- Unprivilegiert ist beim Anlegen die Voreinstellung ([pct(1)](https://pve.proxmox.com/pve-docs/pct.1.html)).
- `nesting=1`: Laut [Proxmox-Doku](https://pve.proxmox.com/pve-docs/chapter-pct.html) nutzt auch
  systemd diese Funktion, um Dienste abzuschotten. Das betrifft die Härtung in Abschnitt 5.
- `--onboot 1` startet den Container mit dem Host, `--start 1` gleich nach dem Anlegen.
- `--rootfs local-lvm:4` soll ein neues Volume mit 4 GiB anlegen. Die Schreibweise
  `SPEICHER:GRÖSSE_IN_GiB` beschreibt die Doku ausdrücklich nur für Mount-Points; für `rootfs`
  ist sie hier **nicht belegt** und ungetestet.
- Ohne `--password` hat `root` kein Kennwort; der Zugang läuft über `pct enter 185` vom Host.

In der Proxmox-Oberfläche geht dasselbe über „Create CT“ mit den gleichen Werten; „Unprivileged
container“ und „Nesting“ angehakt lassen.

### Grundpakete im Container

```sh
apt update
apt install -y ca-certificates curl git xz-utils sqlite3
```

`sqlite3` ist das Kommandozeilenprogramm für die Sicherung in Abschnitt 7
([Debian-Paket](https://packages.debian.org/search?keywords=sqlite3&searchon=names&exact=1&suite=all&section=all):
bookworm 3.40.1, trixie 3.46.1).

## 2. Node.js 26 installieren

Die App braucht Node.js 26 oder neuer (`engines` in `package.json`). Der Server läuft direkt als
TypeScript und nutzt das eingebaute `node:sqlite`.

**Das Debian-Paket `nodejs` reicht nicht.** Laut
[Debian-Paketsuche](https://packages.debian.org/search?keywords=nodejs&searchon=names&exact=1&suite=all&section=all)
(abgerufen am 9. Dezember 2026) liefert bookworm Node.js 18.20.4 und trixie 20.19.2. Beide können
TypeScript nicht ohne Flag ausführen (voreingestellt erst ab v22.18.0 und v23.6.0,
[Node-Doku](https://nodejs.org/api/typescript.html)) und haben `node:sqlite` nicht ohne Flag
(erst ab v22.13.0 und v23.4.0, [Node-Doku](https://nodejs.org/api/sqlite.html)).

Node.js 26 ist laut [nodejs.org](https://nodejs.org/en/about/previous-releases) eine LTS-Reihe
(„Lithium“), aktuell v26.15.0 ([Download-Seite](https://nodejs.org/en/download)).

### Weg A: Paketquelle von NodeSource (Updates über `apt`)

```sh
curl -fsSL https://deb.nodesource.com/setup_26.x -o nodesource_setup.sh
less nodesource_setup.sh        # vor dem Ausführen ansehen
bash nodesource_setup.sh
apt install -y nodejs
```

Das [Skript](https://deb.nodesource.com/setup_26.x) trägt die Paketquelle
`/etc/apt/sources.list.d/nodesource.sources` mit eigenem Schlüssel ein und bevorzugt sie für das
Paket `nodejs` (Pin-Priority 600). Es unterstützt nur amd64 und arm64 und prüft nur, ob ein
Debian-artiges System vorliegt, nicht welche Version. NodeSource ist ein Drittanbieter, nicht das
Node.js-Projekt. **Nicht belegt:** Die Übersicht im
[NodeSource-Repository](https://github.com/nodesource/distributions) nannte beim Abruf nur Debian
bis 12 und Node.js bis 24; ob NodeSource Node.js 26 auf Debian 13 offiziell unterstützt, ließ sich
nicht nachlesen.

### Weg B: Offizielles Binär-Archiv von nodejs.org (Updates von Hand)

```sh
V=v26.15.0
cd /tmp
curl -fsSLO https://nodejs.org/dist/$V/node-$V-linux-x64.tar.xz
curl -fsSLO https://nodejs.org/dist/$V/SHASUMS256.txt
grep " node-$V-linux-x64.tar.xz\$" SHASUMS256.txt | sha256sum -c -
tar -xJf node-$V-linux-x64.tar.xz -C /usr/local --strip-components=1
```

Die Dateinamen stehen in der [Dateiliste auf nodejs.org](https://nodejs.org/dist/latest-v26.x/);
dort die aktuelle Versionsnummer nachsehen. `sha256sum -c` muss `OK` melden. Bei diesem Weg liegt
`node` in `/usr/local/bin`, und ein Update heißt: neues Archiv genauso darüber entpacken.

### Prüfen

```sh
node -v                              # muss v26.x zeigen
command -v node                      # Pfad merken, er steht später in der systemd-Unit
node -e "require('node:sqlite')"     # darf nichts ausgeben und keinen Fehler melden
```

Zum Stand von `node:sqlite`: Die [Node-Doku für v26.15.0](https://nodejs.org/api/sqlite.html) führt
das Modul als „Stability: 1.2 - Release candidate“. Es ist seit v22.13.0 und v23.4.0 ohne
`--experimental-sqlite` nutzbar und seit v25.7.0 Release Candidate, also noch nicht als stabil
eingestuft.

## 3. Quelltext holen

Das Repository ist privat. Der Container braucht einen Zugang, der **nur lesen** darf und nur für
dieses eine Repository gilt. Keine Zugangsdaten in Skripte, in diese Datei oder in die Adresse des
Repositorys schreiben.

### Weg A: Deploy-Key (empfohlen)

Ein Deploy-Key ist ein SSH-Schlüssel für genau ein Repository und darf in der Voreinstellung nur
lesen ([GitHub-Doku](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys)).

```sh
ssh-keygen -t ed25519 -N "" -C "metis-lxc" -f /root/.ssh/metis_deploy
cat /root/.ssh/metis_deploy.pub
```

Den ausgegebenen öffentlichen Schlüssel auf GitHub im Repository unter Settings → Deploy keys →
Add deploy key eintragen; „Allow write access“ **nicht** anhaken. Dann:

```sh
git clone \
  -c core.sshCommand="ssh -i /root/.ssh/metis_deploy -o IdentitiesOnly=yes" \
  git@github.com:Kaalaman/Metis-HPT.git /opt/metis-hpt
```

`-c` schreibt die Einstellung in das neue Repository ([git-clone](https://git-scm.com/docs/git-clone)),
ein späteres `git pull` nutzt den Schlüssel also von selbst. Die Einstellung `core.sshCommand`
selbst ist hier **nicht belegt** und ungetestet. Beim ersten Verbinden fragt SSH nach dem
Fingerabdruck von GitHub. Laut GitHub-Doku haben Deploy-Keys kein Ablaufdatum und meist keine
Passphrase: Wer den Container übernimmt, kann das Repository lesen.

### Weg B: Fein abgestuftes Token über HTTPS

GitHub empfiehlt fein abgestufte Token statt der klassischen; sie lassen sich auf einzelne
Repositorys und einzelne Rechte begrenzen
([GitHub-Doku](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)).
Beim Anlegen „Only select repositories“ wählen, nur dieses Repository, nur Leserecht auf den Inhalt,
und ein Ablaufdatum setzen. Welches Recht genau zum Klonen nötig ist, nennt die verlinkte Seite
nicht; „Contents: Read-only“ ist hier **nicht belegt**.

```sh
git clone https://github.com/Kaalaman/Metis-HPT.git /opt/metis-hpt
```

Bei der Abfrage den GitHub-Benutzernamen und statt des Kennworts das Token eingeben. So bleibt das
Token nicht gespeichert und wird bei jedem `git pull` neu abgefragt.

## 4. Pakete, Oberfläche, Benutzer, Datenordner

```sh
cd /opt/metis-hpt
npm ci
npm run build        # baut die Oberfläche nach web/dist
```

`npm ci` installiert genau den Stand aus `package-lock.json`, ändert diese Datei nie und löscht ein
vorhandenes `node_modules` vorher ([npm-Doku](https://docs.npmjs.com/cli/v11/commands/npm-ci)).
Der Server selbst braucht keinen Build, er läuft direkt als TypeScript. Die Build-Werkzeuge
(Vite, TypeScript) stehen in den `devDependencies`; `npm ci` ohne weitere Angabe installiert sie mit.

Eigener Systembenutzer ohne Anmeldung und ein Datenordner außerhalb des Repositorys
([useradd(8)](https://manpages.debian.org/trixie/passwd/useradd.8.en.html)):

```sh
useradd --system --user-group --no-create-home \
  --home-dir /var/lib/metis-hpt --shell /usr/sbin/nologin metis
install -d -o metis -g metis -m 750 /var/lib/metis-hpt
```

Rechte:

- `/opt/metis-hpt` gehört `root`. Der Dienst liest dort nur; er kann seinen eigenen Code nicht ändern.
- `/var/lib/metis-hpt` gehört `metis`. Dort liegt `metis.sqlite` samt Begleitdateien. SQLite braucht
  Schreibrecht auf den **Ordner**, nicht nur auf die Datei, weil es `-wal` und `-shm` daneben anlegt
  ([SQLite, WAL](https://www.sqlite.org/wal.html)).
- Den Datenordner nicht auf ein Netzlaufwerk legen: WAL funktioniert laut
  [SQLite-Doku](https://www.sqlite.org/wal.html) nicht über Netzwerk-Dateisysteme.

Einstellungen des Servers (Umgebungsvariablen):

| Variable   | Standard  | Bedeutung                                    |
| ---------- | --------- | -------------------------------------------- |
| `HOST`     | `0.0.0.0` | Adresse, auf der der Server lauscht          |
| `PORT`     | `8585`    | Port                                         |
| `DATA_DIR` | `./data`  | Ordner für die Datenbankdatei `metis.sqlite` |

Probelauf von Hand, vor dem Einrichten des Dienstes:

```sh
runuser -u metis -- env DATA_DIR=/var/lib/metis-hpt PORT=8585 node /opt/metis-hpt/server/src/index.ts
```

In einem zweiten Fenster (`pct enter 185`):

```sh
curl -s http://127.0.0.1:8585/api/health
```

Erwartet wird `{"ok":true,"version":"…","schemaVersion":…}`. Mit Strg+C beenden.

## 5. Als Dienst einrichten (systemd)

`/etc/systemd/system/metis-hpt.service`:

```ini
[Unit]
Description=Metis-HPT Hausplaner
After=network.target

[Service]
Type=simple
User=metis
Group=metis
WorkingDirectory=/opt/metis-hpt
Environment=HOST=0.0.0.0
Environment=PORT=8585
Environment=DATA_DIR=/var/lib/metis-hpt
ExecStart=/usr/bin/node server/src/index.ts
Restart=on-failure
RestartSec=5

# Härtung, Stufe 1
NoNewPrivileges=true

# Härtung, Stufe 2 (braucht Mount-Namespaces, siehe unten)
ProtectSystem=strict
ReadWritePaths=/var/lib/metis-hpt
ProtectHome=true
PrivateTmp=true
PrivateDevices=true

[Install]
WantedBy=multi-user.target
```

`/usr/bin/node` durch die Ausgabe von `command -v node` ersetzen (bei Weg B: `/usr/local/bin/node`).

```sh
systemctl daemon-reload
systemctl enable --now metis-hpt
systemctl status metis-hpt
```

Danach ist die App unter `http://<Adresse des Containers>:8585` erreichbar.

Was die Zeilen tun (Quellen: [systemd.service](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html),
[systemd.exec](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html)):

- `Restart=on-failure` startet neu, wenn der Prozess mit einem Fehlercode endet oder durch ein
  Signal abgebrochen wird. Ein sauberes Ende (Code 0, `SIGTERM`) zählt nicht als Fehler.
  `RestartSec=5` wartet fünf Sekunden statt der voreingestellten 100 ms.
- `systemctl enable` sorgt für den Start beim Hochfahren des Containers; der Container selbst
  startet über `--onboot 1` mit dem Host.
- `NoNewPrivileges=true`: Der Prozess und seine Kinder können keine zusätzlichen Rechte erlangen.
- `ProtectSystem=strict`: Das ganze Dateisystem ist für den Dienst nur lesbar;
  `ReadWritePaths=` nimmt den Datenordner davon aus.
- `ProtectHome=true`: `/home`, `/root` und `/run/user` sind für den Dienst leer und unzugänglich.
- `PrivateTmp=true`: eigenes `/tmp` und `/var/tmp`. `PrivateDevices=true`: eigenes `/dev` nur mit
  Pseudogeräten.
- Nicht gesetzt ist `MemoryDenyWriteExecute=`: Laut systemd-Doku verträgt es sich nicht mit
  Programmen, die zur Laufzeit Code erzeugen.

**Härtung im unprivilegierten LXC: ungetestet.** Die Zeilen der Stufe 2 brauchen Namespaces.
Belegt ist nur zweierlei: Die Proxmox-Doku sagt, dass systemd zum Abschotten von Diensten die
Container-Funktion `nesting` nutzt, und die systemd-Doku sagt, dass viele dieser Schutzfunktionen
stillschweigend abgeschaltet werden, wo der Unterbau fehlt. Ob die Zeilen in diesem Container
wirken, wirkungslos bleiben oder den Start verhindern, ist nicht ausprobiert. Startet der Dienst
nicht und nennt `systemctl status` einen Fehler beim Einrichten der Umgebung, die fünf Zeilen der
Stufe 2 auskommentieren, `systemctl daemon-reload`, neu starten, und prüfen, ob `nesting` am
Container eingeschaltet ist.

### Bedienen

```sh
systemctl start metis-hpt
systemctl stop metis-hpt
systemctl restart metis-hpt
systemctl status metis-hpt

journalctl -u metis-hpt -n 50        # die letzten 50 Zeilen
journalctl -u metis-hpt -f           # mitlaufen lassen
journalctl -u metis-hpt -b           # seit dem letzten Start des Containers
```

Der Server schreibt sein Protokoll als JSON-Zeilen auf die Standardausgabe; systemd legt es im
Journal ab ([journalctl](https://www.freedesktop.org/software/systemd/man/latest/journalctl.html)).

## 6. Aktualisieren

```sh
cd /opt/metis-hpt
git pull
npm ci
npm run build
systemctl restart metis-hpt
journalctl -u metis-hpt -n 20
```

Vor einem Update die Datenbank sichern (Abschnitt 7).

- **Datenbank:** Der Server bringt sie beim Start selbst auf den neuen Stand (Migrationen in
  `server/src/db.ts`). Ein Zurück gibt es nicht: Ein älterer Server verweigert den Start an einer
  neueren Datenbank mit der Meldung „Datenbank hat Stand …, dieser Server kennt nur Stand …“.
- **Stammdaten der Bibliothek:** Die Dateien in `server/seed/*.json` werden bei jedem Start
  durchgesehen. Jeder Eintrag wird nur einmal angelegt; was Nutzer später ändern oder löschen, wird
  nicht überschrieben und kommt nicht wieder. Bringt ein Update neue Einträge mit, werden nur diese
  ergänzt. Das Format steht in `server/seed/LIESMICH.md`.
- **Neustart ist nötig:** Ob eine gebaute Oberfläche vorliegt, prüft der Server nur beim Start.

## 7. Datensicherung

Alles Veränderliche liegt in `DATA_DIR`, hier `/var/lib/metis-hpt`.

### WAL-Modus beachten

Die Datenbank läuft im WAL-Modus. Neben `metis.sqlite` liegen im Betrieb `metis.sqlite-wal` und
`metis.sqlite-shm`. Die WAL-Datei gehört zum Bestand der Datenbank: Wird die Datenbank ohne sie
kopiert, können bestätigte Änderungen fehlen oder die Kopie kann beschädigt sein
([SQLite, WAL](https://www.sqlite.org/wal.html)).

Bei der Messung für diese Anleitung war das deutlich zu sehen: Nach dem ersten Start war
`metis.sqlite` 4 KB groß, `metis.sqlite-wal` 632 KB. Alle 409 Stammdaten standen noch in der
WAL-Datei. **Nie nur `metis.sqlite` kopieren, solange der Dienst läuft.**

### Sicherung im laufenden Betrieb

```sh
install -d -o metis -g metis -m 750 /var/backups/metis-hpt
runuser -u metis -- sqlite3 /var/lib/metis-hpt/metis.sqlite \
  ".backup '/var/backups/metis-hpt/metis-$(date +%F).sqlite'"
```

`.backup` schreibt eine vollständige Kopie in eine einzelne Datei
([SQLite-Kommandozeile](https://www.sqlite.org/cli.html); zum Sichern einer Datenbank in Betrieb
siehe [SQLite, Online-Backup](https://www.sqlite.org/backup.html)). Der Befehl läuft als `metis`,
damit keine Dateien mit falschem Besitzer im Datenordner entstehen. Die Sicherung danach aus dem
Container heraus kopieren; eine Sicherung auf derselben Platte schützt nicht vor deren Ausfall.

Dasselbe mit Prüfung der Kopie, Datum und Uhrzeit im Dateinamen und Aufräumen alter Sicherungen
(Vorgabe: die neuesten 14 bleiben) macht `scripts/backup.sh`:

```sh
bash /opt/metis-hpt/scripts/backup.sh
BACKUP_KEEP=30 BACKUP_DIR=/mnt/sicherung bash /opt/metis-hpt/scripts/backup.sh
```

### Tägliche Sicherung mit systemd-Timer

`/etc/systemd/system/metis-hpt-backup.service`:

```ini
[Unit]
Description=Metis-HPT Datenbank sichern

[Service]
Type=oneshot
ExecStart=/bin/bash /opt/metis-hpt/scripts/backup.sh
```

`/etc/systemd/system/metis-hpt-backup.timer`:

```ini
[Unit]
Description=Metis-HPT Datenbank täglich sichern

[Timer]
OnCalendar=*-*-* 03:15:00
Persistent=true

[Install]
WantedBy=timers.target
```

```sh
systemctl daemon-reload
systemctl enable --now metis-hpt-backup.timer
systemctl list-timers metis-hpt-backup.timer
```

Wer lieber cron nutzt: eine Zeile `15 3 * * * root /bin/bash /opt/metis-hpt/scripts/backup.sh` in
`/etc/cron.d/metis-hpt-backup`. Beides ist ungetestet und nicht mit einer Quelle belegt.

### Sicherung bei gestopptem Dienst

```sh
systemctl stop metis-hpt
cp -a /var/lib/metis-hpt /var/backups/metis-hpt-$(date +%F)
systemctl start metis-hpt
```

Beim sauberen Beenden schließt der Server die Datenbank; laut
[SQLite-Doku](https://www.sqlite.org/wal.html) wird die WAL-Datei dabei in die Datenbank übertragen
und gelöscht. Trotzdem immer den ganzen Ordner kopieren.

### Rücksicherung

```sh
systemctl stop metis-hpt
mkdir /var/lib/metis-hpt/alt
mv /var/lib/metis-hpt/metis.sqlite* /var/lib/metis-hpt/alt/
cp /var/backups/metis-hpt/metis-JJJJ-MM-TT.sqlite /var/lib/metis-hpt/metis.sqlite
chown metis:metis /var/lib/metis-hpt/metis.sqlite
systemctl start metis-hpt
```

Die alten Dateien werden zusammen zur Seite gelegt, nicht einzeln gelöscht. Ungetestet.

### Proxmox-Backup des ganzen Containers

Auf dem Proxmox-Host ([Proxmox-Doku, vzdump](https://pve.proxmox.com/pve-docs/chapter-vzdump.html)):

```sh
vzdump 185 --mode snapshot --storage <Backup-Speicher>
```

| Modus | Was passiert laut Doku |
| --- | --- |
| `stop` | Container steht für die Dauer der Sicherung. |
| `suspend` | Kopie per rsync, dann kurzes Anhalten und zweiter rsync-Lauf. Kurze Unterbrechung, braucht zusätzlichen Platz. |
| `snapshot` | Voreinstellung. Container wird kurz angehalten, ein Snapshot des Speichers wird gesichert. Der Speicher muss Snapshots können. |

Einordnung (nicht aus der Doku): Im Modus `snapshot` landen Datenbank und WAL-Datei vom selben
Augenblick in der Sicherung, so als wäre in diesem Moment der Strom ausgefallen. Wer sichergehen
will, macht vorher zusätzlich die `.backup`-Kopie oder nimmt `--mode stop`. Rücksicherung mit
`pct restore`. Liegt der Datenordner auf einem Bind-Mount, sichert `vzdump` ihn **nicht** mit
([Proxmox-Doku](https://pve.proxmox.com/pve-docs/chapter-pct.html)).

### Export in der App

Zusätzlich lassen sich Projekte und die Bibliothek in der App als JSON-Datei exportieren. Das
ersetzt die Sicherung der Datenbank nicht, hilft aber beim Umzug einzelner Projekte.

## 8. Feste Adresse und Firewall

Die App soll immer unter derselben Adresse erreichbar sein. Zwei Wege:

- **DHCP-Reservierung im Router:** Der Container bleibt auf `ip=dhcp`, der Router vergibt an die
  MAC-Adresse der Container-Netzwerkkarte immer dieselbe Adresse. Wie das geht, hängt vom Router ab.
- **Feste Adresse in Proxmox** (Beispielwerte aus der [Proxmox-Doku](https://pve.proxmox.com/pve-docs/chapter-pct.html), anpassen):

  ```sh
  pct set 185 -net0 name=eth0,bridge=vmbr0,ip=192.168.15.147/24,gw=192.168.15.1
  ```

  Die Adresse muss außerhalb des Bereichs liegen, den der Router per DHCP vergibt.

Der Hostname des Containers ist `metis-hpt` (`--hostname`). Ob `http://metis-hpt:8585` im Heimnetz
funktioniert, hängt davon ab, ob der Router Namen aus DHCP auflöst; nicht belegt.

**Kein Passwortschutz.** Jeder, der den Port erreicht, kann alle Projekte lesen, ändern und löschen.

- Im Router **keine Portweiterleitung** auf 8585 einrichten, den Container nicht in eine DMZ stellen.
- Keinen Reverse-Proxy mit öffentlicher Adresse und keinen Tunnel-Dienst davorsetzen.
- Für den Zugriff von unterwegs ein VPN ins Heimnetz nutzen.
- Wer den Zugriff auch im Heimnetz einschränken will: Die Proxmox-Firewall ist in der
  Voreinstellung ganz abgeschaltet und muss auf Datacenter-Ebene, am Container und an dessen
  Netzwerkkarte eingeschaltet werden; die Regeln des Containers stehen in
  `/etc/pve/firewall/185.fw` ([Proxmox-Doku, Firewall](https://pve.proxmox.com/pve-docs/chapter-pve-firewall.html)).
  Vorsicht: Eine falsch eingeschaltete Firewall kann auch den Zugang zur Proxmox-Oberfläche sperren.
  Regeln hier bewusst nicht vorgegeben, weil ungetestet.

## 9. Fehlersuche

Erster Schritt immer:

```sh
systemctl status metis-hpt
journalctl -u metis-hpt -n 50
```

**Dienst startet nicht**

Von Hand als Dienstbenutzer starten, dann steht der Fehler direkt im Fenster:

```sh
systemctl stop metis-hpt
runuser -u metis -- env DATA_DIR=/var/lib/metis-hpt PORT=8585 node /opt/metis-hpt/server/src/index.ts
```

Läuft es von Hand, aber nicht als Dienst: Pfad in `ExecStart=` mit `command -v node` vergleichen,
dann die Härtung der Stufe 2 auskommentieren (Abschnitt 5).

**Port belegt**

Der Server beendet sich mit Code 1 (`server/src/index.ts`), und systemd versucht es alle fünf
Sekunden erneut. Im Protokoll ist der Fehlercode `EADDRINUSE` zu erwarten (nicht belegt). Nachsehen, wer den Port hält ([ss(8)](https://manpages.debian.org/trixie/iproute2/ss.8.en.html)):

```sh
ss -ltnp | grep 8585
```

Häufig läuft noch ein von Hand gestarteter Server. Sonst in der Unit einen anderen `PORT` setzen.

**Falsche Node-Version**

```sh
node -v
command -v node
apt policy nodejs
```

Zeigt `node -v` 18 oder 20, ist das Debian-Paket aktiv statt Node.js 26 (Abschnitt 2). Liegen zwei
Installationen vor (`/usr/bin/node` und `/usr/local/bin/node`), entscheidet in der Unit der Pfad in
`ExecStart=`, in der Shell die Reihenfolge im `PATH`. Auch `npm ci` und `npm run build` brauchen
Node.js 26.

**Rechte am Datenordner**

Fehler beim Öffnen oder Schreiben der Datenbank:

```sh
ls -la /var/lib/metis-hpt
chown -R metis:metis /var/lib/metis-hpt
```

Alle Dateien müssen `metis` gehören, auch `-wal` und `-shm`. Falsche Besitzer entstehen, wenn
jemand den Server oder `sqlite3` als `root` auf den Ordner losgelassen hat. Mit `ProtectSystem=strict`
muss der Ordner außerdem in `ReadWritePaths=` stehen und zu `DATA_DIR` passen.

**Oberfläche zeigt „noch nicht gebaut“**

Der Server findet `web/dist/index.html` nicht. `npm run build` in `/opt/metis-hpt` ausführen und
danach `systemctl restart metis-hpt`; ohne Neustart bleibt die Meldung stehen, weil der Server nur
beim Start nachsieht. Schlägt der Build fehl, Node-Version prüfen und `npm ci` wiederholen.

**WebSocket hinter einem Reverse-Proxy**

Gedacht ist der direkte Zugriff auf Port 8585. Steht im Heimnetz trotzdem ein Reverse-Proxy davor
und die Seite lädt, aber der Live-Abgleich verbindet sich nicht: Der Proxy reicht die Umstellung
auf WebSocket nicht durch. Die App nutzt dafür den Pfad `/ws`. Für nginx
([nginx-Doku](https://nginx.org/en/docs/http/websocket.html)):

```nginx
location /ws {
    proxy_pass http://<Adresse des Containers>:8585;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

Laut nginx-Doku schließt nginx eine Verbindung, über die 60 Sekunden nichts kommt
(`proxy_read_timeout`). Ob die App von sich aus oft genug sendet, ist nicht geprüft. Ungetestet.

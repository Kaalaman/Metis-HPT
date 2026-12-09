# Metis-HPT – Hausplaner

Web-App zum Planen eines Hauses: Grundriss, Installation, Räume, Verlegeplan, Material und 3D-Ansicht.
Der Server läuft im Heimnetz in einem LXC-Container.
Technik: Node.js + TypeScript, SQLite, Live-Abgleich über WebSocket.

Starten unter Windows: `start.bat` doppelklicken. Sonst: `npm install`, `npm start`, dann http://localhost:8585

Installation im LXC-Container (Proxmox, Debian): siehe [docs/INSTALL-LXC.md](docs/INSTALL-LXC.md). Schnellweg im bestehenden Debian-Container: `scripts/install.sh` (Aktualisieren mit `scripts/update.sh`, Sichern mit `scripts/backup.sh`).

Stand: Etappe 2 (Grundgerüst) begonnen.

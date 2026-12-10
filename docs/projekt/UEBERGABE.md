# METIS Hausplanungs-App – Übergabe (Stand 10.12.2026)

## Woran zuletzt gearbeitet wurde
- Zuletzt fertig: zweite Sammelliste komplett (v0.11.1). RN700-Ordner sauber = GitHub efb16e3, keine lokalen Änderungen, keine Server laufen.
- Begonnen und abgebrochen (ohne Commit): planer.html aus dem Repo entfernen.
- Im Repo zusätzlich: README, docs/offene-punkte.json (Prüfliste), docs/aenderungen.json (Changelog), docs/INSTALL-LXC.md.

## Zweck
Web-App zur Hausplanung: Startseite (Projekte, Speicherstände, Import/Export), Reiter Grundriss, Installation, Räume mit Aufbauten und Verlegeplan, Material, Bibliothek (projektübergreifend), einfaches 3D.

## Technik
- Repo (privat): https://github.com/Kaalaman/Metis-HPT , Branch main, Stand v0.11.1 (Commit efb16e3)
- Node.js 26 + TypeScript, Fastify, node:sqlite (Status „Release candidate“), Vite + Preact, planegcs
- Lokal (RN700): C:\Projekte_Claude\Metis, start.bat, http://localhost:8585
- LXC (Debian, Proxmox): http://192.168.20.33:8585, Installation /opt/metis-hpt
  - Update: erst `bash /opt/metis-hpt/scripts/backup.sh`, dann `bash /opt/metis-hpt/scripts/update.sh`
  - Anleitung: docs/INSTALL-LXC.md; Zugriff per Deploy-Key (nur lesen)
- Kein Passwortschutz, keine Portweiterleitung ins Internet
- 723/723 Tests bestanden (Stand v0.11.1)

## Erledigt
Etappen 1–9 (inkl. 3D-Umschalter), Materialbibliothek 409 Einträge (server/seed/materialien.json), 17 Verlegeregeln (server/seed/verlegeregeln.json), U-Wert je Aufbau (Überschlag, kein Nachweis), Verlegelogik aus planer.html übernommen und auf echte Konturen erweitert, Pfadleiste klickbar, Heizkreis Schnecke, Zubehör in Kosten, Aussparungen als Vieleck, Raum-Identität beim Wandteilen, Bibliothek live, Startseite mit Prüfliste (Links zu allem Ungeprüften) und Changelog, Vermerke „aus planer.html“ entfernt.

## Entscheidungen
- Keine Daten von ubakus (AGB §11 untersagen Vervielfältigung); baubook/WUFI/MASEA nur mit Genehmigung
- Eigene U-Wert-Rechnung; Tauwasser/Hitzeschutz bewusst nicht (keine belegten Normwerte)
- planer.html aus dem Repo entfernen (Martin, 10.12.) – NOCH NICHT AUSGEFÜHRT. Vorher Vergleichsergebnisse künstlicher Testformen als feste Testwerte ablegen; Tests mit echten Raummaßen entfallen; Git-Historie nicht umschreiben.
- Abgehakte Prüfpunkte gelten für alle Nutzer gemeinsam

## Offen bei Martin
- Werte ohne Herstellerbeleg bestätigen/ersetzen: Steico Floor Stoßfuge 3, Mindestlänge Platte 250, Leiste 500, erste Reihe, Reihenrichtung; STEICObase und GUTEX komplett
- Festlegungen zur Raum-Identität prüfen
- Prüfliste auf der Startseite abarbeiten (u. a. Materialkennwerte gegen Datenblätter, Verlegeregeln „unsicher“, Leistenbedarf widersprüchlich 1,3 Stk/m² vs. 2,45 m/m²)

## Nächste Arbeit (gesammelt, nicht begonnen)
1. planer.html entfernen (siehe oben)
2. Installation: Kabel/Rohre/Lüftung in Wänden und Decke verlegen
3. Grundriss und Installationen aus Bildern nachbauen → importierbares JSON (Martin sammelt Bilder)

## Bekannte Grenzen
Schnecke nur ohne einspringende Ecken; Kleber/Gebinde ohne Preis; Leitungen in 3D ohne Höhe; Verlegepläne nicht in 3D; Aussparungs-Abstände nur zum umschließenden Rechteck; nur 92 Materialien mit Preis.

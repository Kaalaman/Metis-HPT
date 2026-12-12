# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Metis-HPT ist ein Hausplaner (Grundriss, Installation, Räume mit Aufbauten und Verlegeplan, Material, Bibliothek, einfaches 3D). Code, Bezeichner, Kommentare, Commit-Nachrichten und Oberfläche sind durchgehend **deutsch** – so beibehalten.

## Befehle

Voraussetzung: Node.js ≥ 26. TypeScript läuft **ohne Build direkt in Node** (Type-Stripping) – Server und Tests werden nicht kompiliert.

- `npm start` – Server auf http://localhost:8585 (`PORT`, `HOST`, `DATA_DIR`; SQLite in `./data`)
- `npm run dev` – Vite-Dev-Server (Port 5173) für `web/`, leitet `/api` und `/ws` an 8585 weiter; Server daneben mit `npm start`
- `npm run build` – Oberfläche nach `web/dist`; der Server liefert sie aus (Neustart nötig)
- `npm run typecheck` – zwei Läufe: `tsconfig.json` (server + shared) und `web/tsconfig.json` (web + shared ohne Tests)
- `npm test` – alle Tests mit `node --test` (server, shared, `web/test`)
- Einzelner Test: `node --test shared/raum/poly.test.ts`; einzelner Fall: zusätzlich `--test-name-pattern="Teil des Namens"`
- Windows-Komplettstart: `start.bat` (installiert, baut, startet)

Folgen von Type-Stripping (`erasableSyntaxOnly`, `verbatimModuleSyntax`): Importe immer mit Endung `.ts`, Typen mit `import type`, keine `enum`/`namespace`/Parameter-Properties.

## Architektur

Drei Teile: `server/` (Fastify + `node:sqlite`), `web/` (Vite + Preact + `@preact/signals`) und `shared/` – gemeinsamer Code, der unverändert in Node und im Browser läuft. Alle Rechenkerne liegen in `shared/` und sind reine Funktionen ohne DOM.

**Datenmodell als Elemente.** Ein Speicherstand ist eine Menge von `ElementRecord`s (`shared/element.ts`): `{id, type, data, version, updatedBy}`. Der Server kennt nur die Hülle, `data` ist für ihn undurchsichtiges JSON; jedes Element ist eine eigene DB-Zeile, letzte Änderung gewinnt. Die Typen (`punkt`, `linie`, `bedingung`, `mass`, `oeffnung`, `objekt`, `raum`, `geschoss`, `raum_daten`, `flaeche` …) und ihre `data`-Formen stehen in `shared/sketch/model.ts` bzw. den jeweiligen Modulen. Abgeleitetes (Räume, Flächen, Mengen, Verlegepläne) wird nie gespeichert, sondern aus den Elementen berechnet. Einheiten im Modell sind fest: Längen in cm (Felder mit Endung `_cm`), Schichtdicken in mm, Winkel in Grad; Die Anzeige-Einheit aus den Einstellungen (Längen mm/cm/m, Schichtdicken mm/cm) wird nur an der Oberfläche umgerechnet: reine Umrechnung und Standardwerte in `web/src/werte.ts`, für Texte `laengeText`/`dickeText`/`laengeKurz` aus `web/src/ui/einheit.ts`, für Zahlenfelder die Eigenschaft `groesse` in `ui/feld.tsx` (Wert bleibt in Modelleinheit). Längen nie fest mit „cm“ formatieren.

**Live-Abgleich.** `shared/protocol.ts` definiert den WebSocket `/ws`: ein Kanal je Speicherstand (`ops`/`sel` vom Client, `init`/angewandte Ops/`peers` vom Server) und ein eigener Kanal `bibliothek` für die projektübergreifende Bibliothek (Materialien, Aufbauten, Verlegeregeln – gespeichert über REST, der Kanal meldet nur). Server: `server/src/sync/hub.ts`. Client: `web/src/sync.ts` (Signale, Neuverbindung) mit der reinen Logik in `web/src/sync-state.ts`; `web/src/verdrahtung.ts` verbindet Adresse, Zustand und Sync. REST-Verträge in `shared/api.ts`.

**Rechenkerne in `shared/`:** `sketch/` (Zeichnung, Wände, Raumerkennung, Fang, Bedingungen/Maße mit planegcs-Löser, Verlauf) → `raum/` (Boden-/Wand-/Deckenflächen, Aussparungen, Aussparungen aus Bauteilen des Ausbaus in `bauteil-schnitt.ts`, Aufmaß einer Fläche, Raum-Identität) → `verlegeplan/` (Plattenverlegung; das Verfahren „Reihen mit Versatz“ in `verlegeplan/system/`, Aufbau in dessen `index.ts` beschrieben) → `mengen/` (Mengen, Kosten, Zubehör, Export). Daneben `installation/` (Leitungen mit Höhe je Stützpunkt, Senkrechte zu Symbolen, Heizkreise; Verfahren und Grenzen im Kopf von `rechnen.ts`; Größe einer Leitung aus dem Leitungsmaß ihres Materials in `mass.ts`; Vorlauf/Rücklauf als Rohrpaar für Katalogarten mit `paar` über `leitungsRohre` in `rechnen.ts`), `bauphysik/` (U-Wert-Überschlag, kein Nachweis), `auslegung/` (Reiter „Technik“: Heizlast, Heizkreise, Lüftung, PV als Überschlag ohne Vorgabewerte; Eingaben als Elemente `ausl_projekt`/`ausl_raum`, Leitungen und Heizkreise aus `installation/`; Teilbereiche in `web/src/views/technik/logik.ts`, `BEREICHE`), `ausbau/` (Element `ausbau` für Einrichtung und Bauteile, Klassen/Arten in `katalog.ts`, 3D-Formen aus Teilen und Formvorlagen in `form.ts`; Oberfläche im Grundriss-Modus „Ausbau“ unter `web/src/views/grundriss/ausbau/`), `verlegeregeln.ts`, `pruefliste.ts`.

**Oberfläche.** `web/src/state.ts` hält den UI-Zustand als Signale, Route über den URL-Hash (`#/p/<projekt>/s/<stand>/<reiter>/…`). Jede Ansicht unter `web/src/views/<name>/` erfüllt `Ansicht` (`views/typ.ts`): drei Komponenten `Links`/`Mitte`/`Rechts` ohne Props, die aus Signalen lesen, dazu optional `kontext` für das Rechtsklick-Menü (Verteiler `web/src/shell/rechtsklick.ts`; einzelne Elemente steuern Einträge mit `kontextBeitrag` bzw. `Li kontext` bei, die Zeichenfläche öffnet ihr Menü über `onKontextmenue` selbst). Eingetragen wird eine Ansicht nur in `views/index.ts` (`ANSICHTEN`); Kennungen und Reiter-Reihenfolge stehen in `state.ts` (`AnsichtId`, `PROJEKT_REITER`). Übliche Aufteilung je Ansicht: `daten.ts` (Signale, Zugriff auf Sync), `logik.ts` und `drei.ts` (reine Funktionen, in `web/test/` mit `node:test` geprüft – dürfen daher weder DOM noch Preact importieren), `*.tsx` (Darstellung). `web/src/modell/` ist die Brücke Elemente → Räume/Flächen/Mengen (`raumdaten.ts` mit dokumentiertem festen Vertrag). `web/src/drei/` ist ein eigener kleiner WebGL-Renderer (Rückfall Canvas 2D), Ansicht und Auswahl; Klick auf Flächen über `onPunkt`, anklickbare Raumflächen zum Zeichnen/Setzen (Installation, Ausbau) in `drei/ziele.ts`.

**Server.** `server/src/app.ts` (`buildApp(options)`, in Tests mit eigenem `dataDir`/`seedDir`) baut Routen unter `server/src/routes/`, Datenzugriff unter `server/src/store/`. `server/src/db.ts`: Migrationen als Liste – bestehende Einträge **nie ändern**, neue nur hinten anhängen. Seed: `server/seed/*.json` wird beim Start eingelesen (Format in `server/seed/LIESMICH.md`); spätere Seed-Korrekturen ziehen nur Sätze nach, die nicht von Hand geändert wurden.

## Pflege bei jeder Änderung

- `package.json`-Version erhöhen (auch bei reinen Doku-Änderungen wie CLAUDE.md oder README: dann nur die Patch-Stelle, z. B. 0.18.0 → 0.18.1) und `docs/aenderungen.json` (Änderungsprotokoll, neueste Version oben) ergänzen – ein Test (`server/test/pruefliste.test.ts`) verlangt, dass die neueste Version dort gleich der in `package.json` ist.
- `docs/offene-punkte.json` (Prüfliste auf der Startseite) pflegen: ungeprüfte Annahmen, Werte ohne Herstellerbeleg usw. als Eintrag mit `seit_version` aufnehmen.
- README-Abschnitt „Stand“ bei neuen Funktionen nachziehen.
- Keine erfundenen Material-/Normwerte: unbelegte Werte als solche kennzeichnen und in die Prüfliste aufnehmen. Keine Daten von ubakus (AGB); baubook/WUFI/MASEA nur mit Genehmigung.

## Sonstiges

- `docs/entwurf.html` ist der klickbare Entwurf und maßgeblich für Aussehen und Plan.
- Maßgeblich für Stammdaten ist `server/seed/`. Offene Punkte und Entscheidungen, die noch zu bestätigen sind, stehen in `docs/offene-punkte.json`, nicht in eigenen Notizdateien.
- Die Verlegeplan-Vergleichstests prüfen gegen feste Werte in `shared/verlegeplan/system/testdaten/original.json` (aus dem früheren `planer.html`, das nicht mehr im Repo liegt).
- Keine Anmeldung (nur Namenswahl) – App nur im Heimnetz betreiben. Betrieb im LXC: `docs/INSTALL-LXC.md`, `scripts/{install,update,backup}.sh`.

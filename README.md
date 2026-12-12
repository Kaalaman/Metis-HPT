# Metis-HPT – Hausplaner

Web-App zum Planen eines Hauses: Grundriss, Installation, Räume, Verlegeplan, Technik (Auslegung als Überschlag) und Material.
Der Server läuft im Heimnetz in einem LXC-Container. Es gibt keine Anmeldung mit Passwort,
jeder wählt nur einen Namen – deshalb nicht ins Internet freigeben.

## Starten

Voraussetzung: Node.js 26 oder neuer.

- Windows: `start.bat` doppelklicken (installiert bei Bedarf die Pakete, baut die Oberfläche, startet den Server).
- Sonst: `npm ci`, `npm run build`, `npm start`, dann http://localhost:8585

Einstellungen über Umgebungsvariablen: `PORT` (Vorgabe 8585), `HOST` (Vorgabe 0.0.0.0), `DATA_DIR` (Ordner der SQLite-Datei).

Installation im LXC-Container (Proxmox, Debian): siehe [docs/INSTALL-LXC.md](docs/INSTALL-LXC.md).
Schnellweg im bestehenden Debian-Container: `scripts/install.sh` (Aktualisieren mit `scripts/update.sh`, Sichern mit `scripts/backup.sh`).

## Entwickeln

- `npm run dev` – Vite-Entwicklungsserver für die Oberfläche (leitet `/api` und `/ws` an Port 8585 weiter; Server daneben mit `npm start`)
- `npm run typecheck` – Typprüfung für Server/gemeinsamen Code und Oberfläche
- `npm test` – alle Tests (`node --test`)
- `npm run build` – Oberfläche nach `web/dist` bauen; der Server liefert sie nach einem Neustart aus

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `server/` | Fastify-Server: SQLite (`node:sqlite`), REST unter `/api`, Live-Abgleich über WebSocket `/ws`, Seed-Import der Materialbibliothek (`server/seed/`) |
| `shared/` | Gemeinsamer Code für Server und Browser: Datentypen, Protokoll, und die Rechenkerne |
| `shared/sketch/` | Zeichenkern: Skizze, Wände, Raumerkennung, Fang, Bedingungen und Maße, Löser (planegcs), Verlauf |
| `shared/raum/` | Raumflächen aus dem Grundriss: Boden, Wände, Decken, Deckenprofil, Rauminhalt |
| `shared/verlegeplan/` | Verlegeplan für Platten, Reststücke, Lattung, Schüttung |
| `shared/mengen/` | Mengen je Material, Kosten aus Materialpreisen, Export als CSV/JSON |
| `shared/installation/` | Elektro, Wasser, Fußbodenheizung, Lüftung: Katalog, Längen, Heizkreise, Auswertung |
| `shared/auslegung/` | Reiter „Technik“: Heizlast, Heizkreise (Durchfluss, Druckverlust, Abgleich), Lüftung, PV – Überschlag, kein Nachweis |
| `web/` | Oberfläche (Vite, TypeScript, Preact): Rahmen mit drei Spalten und die Ansichten unter `web/src/views/` |
| `docs/` | `entwurf.html` (klickbarer Entwurf, maßgeblich für Aussehen und Plan), `INSTALL-LXC.md` |
| `scripts/` | Installation, Aktualisierung und Sicherung im LXC |

Daten: Jedes Element eines Speicherstands liegt einzeln in der Datenbank; bei gleichzeitigen Änderungen
gewinnt die letzte. Die Materialbibliothek gilt gemeinsam für alle Projekte. Projekte lassen sich als
JSON exportieren und importieren.

## Stand

Etappen 2 bis 9 sind umgesetzt: Grundgerüst, Grundriss, Bibliothek, Räume, Verlegeplan, Material, Installation
und das einfache 3D (Umschalter 2D/3D in Grundriss, Räume und Installation; eigener kleiner Renderer in
`web/src/drei/`, nur Ansicht und Auswahl). Das volle 3D-Modell ist noch nicht begonnen; der Reiter
„3D-Modell“ ist ein Platzhalter.

Nach den ersten Tests ergänzt:

- 3D zeichnet mit WebGL und Tiefentest je Bildpunkt (ohne Zusatzpaket; Rückfall auf Canvas 2D mit Hinweis).
- Eine an der Wand eingetragene eigene Höhe gilt überall (Vorrang: Wandhöhe > Raumhöhe/Dachschräge > Geschosshöhe).
- Verlegeplan für Platten mit zwei Verfahren: „Reihen mit Versatz“ (Mindestversatz, Reststücke, Optimierung,
  Leisten; übernommen aus dem früheren eigenen Planer `planer.html` und für rechtwinklige Fälle per Vergleichstest gegen feste Werte des Originals geprüft (`shared/verlegeplan/system/testdaten/original.json`; die Datei selbst ist seit 0.11.2 nicht mehr im Repo); schräge Kanten und Teilhindernisse werden mit der echten Schnittfläche gerechnet,
  Kern in `shared/verlegeplan/system/`) und das bisherige „Einfache Raster“. Mit „Schmale Streifen vermeiden“
  wird die gesuchte Breite der ersten Reihe im Plan gemerkt, damit das Öffnen nicht jedes Mal neu sucht.
- Verlegeregeln als eigener Datensatz (`shared/verlegeregeln.ts`, Seed `server/seed/verlegeregeln.json`, falls
  vorhanden): Anzeige in der Bibliothek, Vorbelegung im Verlegeplan mit Herkunft je Wert, Zubehör in der
  Materialübersicht. Die wählbaren „eigenen Voreinstellungen“ im Verlegeplan sind eigene Einstellungen, keine
  Herstellerangaben; ein belegter Wert der Verlegeregel geht ihnen vor.
- Seed-Dateien ziehen bei späterer Korrektur Sätze nach, die nicht von Hand geändert wurden.
- Materialübersicht: Plattenschichten mit Verlegeplan zählen nach gekauften Platten.
- Räume hängen an einer dauerhaften Raum-Kennung (behalten ihre Daten beim Teilen von Wänden); Bibliothek gleicht sich live ab;
  Verlegeregeln sind in der Bibliothek bearbeitbar; Heizkreis-Muster Schnecke; Startseite mit To-do (gemeinsame Notizliste zum späteren Abarbeiten),
  Prüfliste (`docs/offene-punkte.json`) und Änderungsprotokoll (`docs/aenderungen.json`) – beide bei jedem Push mitpflegen.
- Einrichtung als eigener Datensatz der Bibliothek (`shared/einrichtung.ts`, Seed `server/seed/einrichtung.json`,
  Maße als Richtwerte gekennzeichnet) ist die Quelle aller einfügbaren Objekte: Einrichtung, Bauteile (Balken, Träger,
  Stützen, Rohre, Kanäle, Nischen) und Störkonturen (Ofen/Kamin, Schacht, Treppe), je mit Art, Höhenlage und 3D-Form aus
  Teilen (`shared/ausbau/form.ts`, Formvorlagen mit Parametern) samt 3D-Vorschau.
- Grundriss mit Umschalter „Rohbau | Ausbau“: Im Rohbau Wände, Öffnungen, Maße und Störkonturen; im Ausbau
  (`web/src/views/grundriss/ausbau/`, Element `ausbau` in `shared/ausbau/model.ts`) Einrichtung und Bauteile aus der
  Bibliothek setzen (Kopie mit `vorlageId`; Balken, Rohre, Kanäle mit zwei Klicks), verschieben, drehen. Einrichtung
  berührt nur die fertige Oberfläche und spart nie aus („Passt nicht“-Liste). Bauteile sparen Boden, Wände und
  Decken aus, wo sie die fertige Oberfläche erreichen (`shared/raum/bauteil-schnitt.ts`, abgeleitet, wirkt auf Netto,
  Verlegeplan und Mengen); ganz im Aufbau liegende stehen in „Räume“ mit den berührten Schichten.
  Installation und Räume zeigen den Ausbau als Unterlage bzw. in 3D.
  Setzen auch direkt in 3D (`ausbau/drei-setzen.ts`): Klick auf Boden, Wand oder Decke, Einrichtung mit der
  Rückseite an die Wand, Stützen Boden bis Decke, Balken mit Oberkante an der Decke, Rohre/Kanäle als Kette; die
  Zielflächen teilen sich Installation und Ausbau (`web/src/drei/ziele.ts`, Decken nur von unten anklickbar).
  Wandansicht: eine Raumwand von vorn mit den Elementen davor, darin und dahinter; Setzen in der Höhe (Nische,
  Oberschrank, Balken, Kanal) mit Fang an Boden und Decke (Umrechnung Wand ↔ Raum in `ausbau/wand.ts`).
- Räume: Aussparungen als beliebiges Vieleck (`shared/raum/aussparung.ts`, `skizze.ts`): zeichnen mit Fang und
  Längeneingabe, Ecken ziehen, einfügen und löschen, feste Maße.
- Räume: „Fläche bearbeiten“ – Umriss nachmessen (Ecken, Kantenlängen, Diagonalen) und Aussparungen in einem
  Modus, dazu Hilfslinien zum Messen und Fangen; die Fläche rechnet mit dem Aufmaß. Ein gemessener Boden ist der
  Umriss des Raums: Wände (geteilte Kanten als eigene Wandflächen), Decke und Rauminhalt folgen ihm; Wände ziehen
  umgekehrt Bodenecken und Eckhöhen der Nachbarwand mit. Der Grundriss bleibt. Ändert sich der Grundriss danach,
  meldet die Prüfliste das.
- Grundriss und Fläche bedienen sich gleich: dieselbe Zeichenfläche (Zoom, Verschieben, Raster), Werkzeuge mit
  denselben Tasten (Auswahl V, Hilfslinie H, Maß D; in der Fläche Aussparung A), Esc/Enter/Doppelklick/Rücktaste/Alt
  wie beim Wandzeichnen; Hilfslinien bleiben an der Ecke, an der sie eingerastet sind (gemeinsamer Punkt: Ziehen am Ende verschiebt die Ecke); feste Maße stehen als Maßlinien, die sich anklicken, ziehen und löschen lassen; Umschalt+Klick wählt mehrere Aussparungen und Hilfslinien zum gemeinsamen Verschieben oder Löschen. Außerhalb von „Fläche bearbeiten“ (Fläche und Verlegeplan) verschiebt Ziehen mit der
  linken Maustaste die Ansicht.
- Verlegerichtung frei: Winkel bei Raster und Lattung, Drehung zusätzlich zu längs/quer bei „Reihen mit Versatz“;
  „Parallel zu einer Linie verlegen“ übernimmt die Richtung einer angeklickten Kante (Umriss, Aussparung, Hilfslinie).
- Einstellungen „Einheiten und Standardwerte“: Raumhöhe für neue Geschosse, Wanddicken für Außen- und Innenwände
  (Wahl im Wandwerkzeug), Verschnitt-Vorgabe für Platten und übriges Material, Währungszeichen für Preise, Einheiten
  für Längen (mm/cm/m) und Schichtdicken (mm/cm). Gemerkt je Gerät (`web/src/werte.ts`); das Modell bleibt in cm bzw. mm,
  umgerechnet wird nur in der Oberfläche (Zahlenfelder mit `groesse`, Texte über `web/src/ui/einheit.ts`).
- Installation in Wand und Decke: Leitungen tragen eine Höhe je Stützpunkt (gerechnet als Strecke im Raum,
  senkrechte Stücke an derselben Stelle), Senkrechte zu Symbolen mit Montagehöhe am Leitungsende werden ergänzt,
  Fang auf die Wandmitte, Hinweis bei Abschnitten frei im Raum; 3D zeigt die Leitungen auf ihrer Höhe.
- Leitungen in echter Größe: Materialien der Verlegeart „Rohre, Kabel und Kanäle“ tragen ein Leitungsmaß (rund mit
  Außendurchmesser, flach/rechteckig mit Breite × Höhe, Dämmung ringsum; `shared/library.ts`). Ist es einer Leitung
  zugeordnet, zeigt die Installation ein Band in echter Breite und in 3D einen Rohr- bzw. Kanalkörper um die Achse
  (`shared/installation/mass.ts`, `strangStueck` in `web/src/drei/bau.ts`); Kanäle liegend oder stehend.
- Vorlauf und Rücklauf: Die Zuleitung der Fußbodenheizung besteht aus zwei Rohren parallel zur gezeichneten Linie
  (Achsabstand wählbar, Seiten tauschbar, Kennzeichen VL/RL, Hinweis „Rohre überlappen“), in 2D und 3D; Längen und
  Auswertung je Rohr mit seinem versetzten Weg (`leitungsRohre` in `shared/installation/rechnen.ts`,
  `versetzeLinienzug` in `geo.ts`). Die gezeichnete Heizkreis-Zuleitung lässt sich ebenso mit Abstand darstellen.
- Kontextmenü mit der rechten Maustaste auf der ganzen Oberfläche (`web/src/ui/kontextmenue.tsx`, Verteiler
  `web/src/shell/rechtsklick.ts`, Einträge als reine Logik je Ansicht in `kontext.ts`): im Grundriss Aktionen zum
  angeklickten Teil, Bedingungen und Maße, Tür/Fenster an der Klickstelle, Zeichenwerkzeuge und Verlauf, Kette beenden;
  in der Installation Duplizieren, Löschen, Stützpunkt entfernen, Ebenen; in Räumen „Fläche bearbeiten“ (Ecke
  löschen/einfügen, Maß löschen, Werkzeuge, Verlauf) und Verlegeplan (Startpunkt hier, Richtung); in Technik, Material
  und Bibliothek Wechsel, Sprünge in andere Reiter, Export, Duplizieren/Löschen; in den Spalten, der Kopfzeile und 3D
  (Rechtsklick ohne Ziehen) dazu Reiterwechsel und Spalten ein-/ausklappen. Auch mit Menütaste/Umschalt+F10; in
  Eingabefeldern, über markiertem Text und mit Umschalt bleibt das Menü des Browsers.
  Räume und Installation folgen.
- Fotos (`shared/fotos.ts`, Ablage in `<DATA_DIR>/fotos`, Routen in `server/src/routes/fotos.ts`): an einer Fläche in
  „Räume“ hinzufügen, mit vier Passpunkten ausrichten und perspektivisch entzerrt, maßstäblich und halbdurchsichtig in
  der Flächenansicht, in der Raumübersicht und auf der Fläche in den 3D-Ansichten von Raum und Geschoss zeigen (Bild
  als Textur im WebGL-Renderer, `Szene.bilder`); in der 3D-Ansicht der Installation zuschaltbar als Unterlage – zur Dokumentation, wo Leitungen liegen (Rechnung in `shared/entzerrung.ts`, ohne
  Objektivverzeichnung). Ein Foto liegt auf der fertigen Oberfläche oder auf einer Schicht des Aufbaus (`FotoData.ebene`;
  Schichten lassen sich in der Bibliothek als Installationsebene kennzeichnen), mehrere Fotos je Fläche werden von der
  hintersten Schicht zur Oberfläche übereinander gezeichnet, eine Ebene ist einzeln wählbar. Dazu Fotos an Material, Aufbau und Einrichtung in der Bibliothek. Bilder werden im Browser
  verkleinert, sind nicht im Export und werden nach einem Tag ohne Verwendung beim Serverstart entfernt.
- Leitungen in der 3D-Ansicht der Installation zeichnen: Leitungsart wählen, auf Wände und Böden klicken; jeder Punkt
  wird senkrecht in die Mitte der Installationsebene des Aufbaus der Fläche gelegt (Wand: vom Raum weg, Boden: nach
  unten, Höhe dann negativ). Doppelklick oder Enter legt die Leitung an. Ohne Aufbau oder ohne Installationsebene kommt
  eine Meldung; Decken noch nicht (Rechnung in `web/src/views/installation/drei-zeichnen.ts`).
- Reiter „Technik“ (`shared/auslegung/`, `web/src/views/technik/`) zwischen „Räume“ und „Material“, in Teilbereichen:
  Heizlast je Raum (Transmission je Fläche mit „grenzt an“ und U-Wert aus Aufbau oder Eingabe, dazu Lüftung),
  Heizung (Heizkreise aus der Installation: Wärmeabgabe, Leistung, Durchfluss, Druckverlust, Abgleich je Verteiler,
  Vergleich mit der Heizlast), Lüftung (Luftmengen je Raum aus den Ventilen, Bilanz, Geschwindigkeit und Druckverlust
  der Kanäle) und PV-Anlage (Modulraster je Dachfläche, kWp, Jahresertrag aus eingetragenem spezifischem Ertrag).
  Überschlag zur Planung, kein Nachweis nach einer Norm; keine Vorgabewerte – fehlende Angaben werden genannt;
  Ergebnisse vor Bestellung oder Ausführung fachlich prüfen lassen. Weitere Gewerke: Eintrag in `BEREICHE`
  (`views/technik/logik.ts`) und ein Rechenkern in `shared/auslegung/`.
- Bauphysik je Aufbau (`shared/bauphysik/`): U-Wert mit Rechenweg, auch für Gefache (oberer/unterer Grenzwert),
  sd, Masse, Wärmespeicherfähigkeit, Temperaturverlauf. Überschlägige Berechnung zur Planung, kein Nachweis;
  Wärmeübergangswiderstände aus Sekundärquelle und je Aufbau überschreibbar.

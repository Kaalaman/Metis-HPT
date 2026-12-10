# Bezüge auf planer.html im Repo Metis-HPT

Stand: vor der Bereinigung, erstellt auf dem RN700 (nur gelesen, nichts geändert). Durchsucht wurden alle 238 versionierten Dateien. „WAKA“ und „legacy“ kommen nur in planer.html selbst und im Testlader vor. Bibliothek, Materialübersicht, LIESMICH und INSTALL haben keinen Bezug.

## 1. Oberfläche

Alles in Räume → Verlegeplan „Reihen mit Versatz“ → rechte Spalte.

| Nr. | Stelle | Was dort steht | Beim Entfernen |
|---|---|---|---|
| 1.1 | web/src/views/raeume/system.tsx:153 | Auswahl „Voreinstellung“: „keine“, dann je Eintrag „<Name> – aus planer.html“ | Zusatz streichen |
| 1.2 | shared/verlegeplan/system/voreinstellungen.ts:61, 97, 133, 169 | Namen „STEICOfloor 40 mm“, „STEICOfloor 60 mm“, „STEICObase 40 mm (stumpf, ohne Leisten)“, „GUTEX Thermosafe-nf 40 mm“ | – |
| 1.3 | system.tsx:158-159 | „Voreinstellungen stammen aus dem früheren eigenen Planer (planer.html) – eigene Einstellungen, keine geprüften Herstellerangaben. Ohne Voreinstellung gelten die Werte der Verlegeregel; was dort fehlt, bleibt leer.“ | Text neu fassen |
| 1.4 | vorgaben.ts:28, 340, 346 (Anzeige über herkunftText in system.tsx:34) | Herkunftszeile „aus planer.html“ unter allen 27 Feldern bei gewählter Voreinstellung und auch ohne Voreinstellung unter 10 Feldern (Grundeinstellung, siehe 2.4) | Die 10 Grundwerte brauchen einen anderen Herkunftstext |
| 1.5 | vorgaben.ts:373 | „Voreinstellung „<Name>“ aus planer.html: eigene Einstellungen aus dem früheren Planer, keine geprüfte Herstellerangabe (dort vermerkt: <STEICO-Anleitung / STEICObase-Merkblatt / GUTEX-Datenblatt>).“ | Text neu fassen |
| 1.6 | vorgaben.ts:377 | „<Feld>: Voreinstellung <x> mm weicht von der Verlegeregel ab (<y> mm).“ Derzeit bei STEICOfloor: Randabstand 10 gegen 5, Leiste Abstand Ende zur Wand 10 gegen 5 | – |
| 1.7 | voreinstellungen.ts:56 (eingesetzt Z. 85, 121, 157, 193; ausgegeben in kern.ts:493-502, 557) | Klammer hinter Prüfhinweisen, z. B. „Randabstand außerhalb 5–12 mm (Voreinstellung aus planer.html, dort vermerkt: STEICO-Anleitung).“; bei GUTEX zusätzlich „, dort Annahme“ | Klammer streichen |
| 1.8 | system.tsx:400 | „Richtwert der Voreinstellung“ (Stückzahl Leisten) | Fällt die Voreinstellung weg, verschwindet die Zeile. Aus der Regel wird kein Richtwert gebildet, obwohl der Seed 1,3 Stück/m² führt |
| 1.9 | vorgaben.ts:426 | „<Feld>: <x> mm (aus planer.html) liegt außerhalb der Herstellerangabe …“ | Klammer streichen |
| 1.10 | vorgaben.ts:356 | „Plattenmaß fehlt – bitte Länge und Breite eingeben oder eine Voreinstellung wählen.“ | – |
| 1.11 | system.tsx:49 | Tooltip „Eigene Eingabe zurücknehmen: Der Wert folgt wieder der Voreinstellung bzw. der Verlegeregel.“ | – |
| 1.12 | web/dist (Build-Ausgabe, nicht versioniert) | enthält „planer.html“ | neu bauen |

Nicht sichtbar, aber vorhanden: kurz, dicke_mm, richtwertText der Voreinstellungen; HERKUNFT_PLANER (voreinstellungen.ts:15, ungenutzt); ORIGINALNAME.

## 2. Voreinstellungen und ihre Werte

Datei voreinstellungen.ts. Die Übereinstimmung mit SYS/defP in planer.html (Zeilen 126-130, 788-792) ist per Test bestätigt.

Belegstand: Von 17 Regelsätzen passt nur STEICOfloor (16 Belege). Für STEICObase und GUTEX Thermosafe-nf gibt es weder Regelsatz noch Material (vorhanden ist nur gutex-thermosafe-homogen, ein anderes Produkt). Das Material steico-floor hat 1200 × 380, das ist das Bruttomaß, nicht das Deckmaß.

### 2.1 steico40 / steico60

| Wert | 40 mm / 60 mm | Verlegeregel STEICOfloor | Einordnung |
|---|---|---|---|
| Plattenlänge | 1186 / 1183 | Deckmaß je Dicke, Beleg 3 und 4 | belegt, gleich |
| Plattenbreite | 366 / 363 | Beleg 3 und 4 | belegt, gleich |
| Kante | Nut-Feder | kante „N+F“; steht nur im Zitat von Beleg 3 | gleich, Beleg fehlt formal |
| mit Leisten | ja | folgt aus Zubehör „leiste“ | gleich, ohne Beleg |
| Leistenbreite | 50 | Querschnitt [50,35] / [50,55], Beleg 5 | belegt, gleich |
| Leistenlänge | 2000 | Beleg 5 | belegt, gleich |
| Randabstand | 10 | Regel 5, Beleg 2 („5 bis 12mm Dehnungsfuge“) | **Abweichung 10 gegen 5**; 10 liegt im zitierten Bereich |
| Leiste Wandabstand | 10 | Regel 5, Beleg 2 (dort als unsicher vermerkt, nicht eigens für Leisten genannt) | **Abweichung 10 gegen 5** |
| Leisten-Stoßfuge | 3 | nur Bereich 1–5, ohne Beleg | **Einzelwert nur aus planer.html** |
| Leisten-Mindestlänge | 500 | kein Feld | **nur planer.html** |
| Leistenversatz | 500 | Beleg 8 | belegt, gleich |
| Platten-Mindestlänge | 250 | nicht belegt | **nur planer.html** |
| Plattenversatz | 250 | Beleg 1 | belegt, gleich |
| Mindestbreite Randreihe | 0 | kein Feld | nur planer.html (0 = keine Prüfung) |
| erste Reihe | 183 / 181,5 (halbe Plattenbreite) | nur Hinweistext ohne Beleg-Feld | nur planer.html; wirkt wegen „Randreihen gleich“ ohnehin nicht |
| Reihenrichtung, Randreihen gleich | „y“, ja | kein Feld | nur planer.html |
| Richtwert Leisten | 1,3 Stück/m² | Beleg 6; abweichend Beleg 7 ca. 2,45 m/m² | belegt mit Widerspruch; wird aus der Regel derzeit nicht übernommen |
| Vermerk „STEICO-Anleitung“ | – | – | nur aus planer.html, ungeprüft |

Prüfgrenzen: Randabstand [5, 12] (nur als Zitat in Beleg 2, nicht als Feld geführt; ohne Voreinstellung keine Bereichsprüfung); Stoßfuge [1, 5] (ohne Beleg); Leisten-Wandabstand min 10 (Regel 5, Abweichung); Plattenversatz min 250 (Beleg 1); Leistenversatz min 500 (Beleg 8).

Hinweis: In den STEICO-Voreinstellungen steht 10, nicht 20. Der Wert 20 kommt bei gutex40 (Wandabstand der Leiste) und in den eingebetteten Raumdaten vor.

### 2.2 base40

Kein Regelsatz, kein Material: **alle Werte nur aus planer.html** (Vermerk dort „STEICObase-Merkblatt“, nicht nachgeprüft). Platte 1350 × 600, stumpf, ohne Leisten, Randabstand 10, Platten-Mindestlänge 250, Plattenversatz 250, erste Reihe 600, Reihenrichtung „y“, Randreihen gleich nein, Mindeststreifenbreite 200. Grenzen: Plattenversatz 250, sonst keine.

### 2.3 gutex40

Kein Regelsatz, kein passendes Material: **alle Werte nur aus planer.html** (Vermerk „GUTEX-Datenblatt“). Platte 1170 × 360, Nut-Feder, Leiste 54 × 2000, Randabstand 10, Leiste Wandabstand 20, Stoßfuge 2, Leisten-Mindestlänge 500, Leistenversatz 1000, Platten-Mindestlänge 250, Plattenversatz 250 (in planer.html selbst als Annahme gekennzeichnet), Mindestbreite Randreihe 120, erste Reihe 360, Mindeststreifenbreite 150. Grenzen: Stoßfuge [1, 3], Leisten-Wandabstand 20, Plattenversatz 250 (Annahme), Leistenversatz 1000, Richtwert 1,35 Leisten/m² („2,7 lfm Leiste/m²“).

### 2.4 Grundeinstellung

voreinstellungen.ts:214-239, aus defP.floor. Gilt immer, auch ohne Voreinstellung, und wird als „aus planer.html“ angezeigt. Kein anderer Beleg; es sind Arbeitsvorgaben ohne Herstellerbezug: Sägeschnitt 3 mm, Reste nutzen ja, optimieren ja, Leisten optimieren ja, Randreihen aus Resten ja, Längsrest nutzen ja, Verschnittzuschlag 0 %, schmale Streifen vermeiden nein, Mindeststreifenbreite 150 mm, Beginn gegenüber nein.

## 3. Rechenkern (intern)

Ordner shared/verlegeplan/system/. Jede Datei trägt im Kopf „Übernommen aus docs/referenz/planer.html, Block floor“ und an den Funktionen „Original: <Name>“.

| Datei | Übernommene Funktionen | Zeilen mit Bezug |
|---|---|---|
| baender.ts | area2, clean, offsetPoly, xsect, merge, sub, free, crit, band, areaOf; Toleranz 0,01 als „Toleranz des Originals“ | 4-6, 19, 22, 33, 47-48, 81, 95, 107, 125, 132, 144, 158 |
| reihen.ts | place, layRow, offCount, layRows, build | 5, 38, 60, 81, 118, 198 |
| optimierung.ts | optimize, memo | 6 |
| leisten.ts | sd, costS | 6, 14, 27 |
| stueckliste.ts | groupPlates, packButt, groupStrips, firstSeq, number | 3-4, 36, 83-84, 124, 142, 149 |
| kern.ts | compute → berechneSystem, plan → planeSystem, pooled → gemeinsamerBedarf; rund 40 „Original: …“ | 3-5, 17, 63, 65, 112, 121, 135-212, 215, 231, 246, 272, 337, 639, 693, 739 |
| parameter.ts | hinter jedem der 27 Felder der Originalname; Tabelle ORIGINALNAME; reihenrichtungAusDielen/dielenAusReihenrichtung | 112-141, 176-184 |
| index.ts, voreinstellungen.ts, vorgaben.ts, shared/verlegeplan/layout.ts:7, web/src/modell/raumdaten.ts:469 | Kommentare | – |

Übernommene Eigenheiten im Verhalten:

- Schräge Kanten als umschließendes Rechteck (kern.ts:18-19; Hinweis in findeVereinfachungen, kern.ts:638-683). Wird gerade neu umgesetzt.
- Teilweise belegende Hindernisse teilen die Reihe nicht, Ausklinkung nicht abgezogen (kern.ts:20-21). Wird gerade neu umgesetzt.
- Versatz nur gegen die vorige Reihe derselben Art; Platten- und Leistenstöße nicht abgestimmt (kern.ts:22-23).
- Zufallsgenerator: linearer Kongruenzgenerator, Startwert 987654321, Faktoren 1664525 / 1013904223, Iterationen min(12000, 1500·n), Merker 81 Einträge (optimierung.ts:53-58, 91). Exakt übernommen, damit die Vergleichstests bitgleich sind.
- Zählweisen: Die Zielgröße der Optimierung zählt beidseitig geschnittene Stücke je als eigene Platte, die Stückliste legt sie in Reste (kern.ts:335-337). Verschnitt bezieht sich auf Stückrechtecke.
- Hinweistexte im Wortlaut des Originals (kern.ts:4, 141, 493-502, 557), im Vergleichstest wörtlich verglichen.
- Feste Zahlen aus dem Original: Symmetrie nur ab 20 mm Randbreite (kern.ts:280), Schwellen 50/80 mm für die letzte Reihe (kern.ts:550-557), Suche in 2-mm-Schritten ab 60 mm (kern.ts:705).
- Gewollte Abweichung: Leisten-Lieferlänge wird nur mit Leisten verlangt (kern.ts:272).

Beim Entfernen: Kommentare lassen sich ohne Wirkung streichen. ORIGINALNAME nicht einfach löschen, denn PARAMETER_SCHLUESSEL (parameter.ts:174) wird aus seinen Schlüsseln gebildet und system.test.ts:53-58 prüft es.

## 4. Tests

| Datei | Inhalt | Abhängigkeit von planer.html |
|---|---|---|
| shared/verlegeplan/referenz/lade.test.ts (221 Zeilen) | Schneidet den Skriptblock „floor“ aus planer.html und führt ihn in node:vm aus; aus Block „app“ nur SYSK, sysParams, defP; aus Block „legacy“ die Räume mit Namen auf _Floor/_Base | zwingend |
| shared/verlegeplan/system/original.test.ts (51 Zeilen) | Helfer: Originalparameter → neue Parameter | zwingend |
| shared/verlegeplan/system/vergleich.test.ts (228 Zeilen) | Bitgleicher Vergleich von Kennzahlen, jedem Stück, Schnittlisten, Wortlaut der Hinweise. Fälle: 8 eingebettete Räume, 6 Formen × 17 Varianten, gemeinsamer Bedarf, Fehlerfälle. Die erwarteten Werte rechnet das Original zur Laufzeit | zwingend |
| shared/verlegeplan/system/system.test.ts | Lädt die Referenz auf Modulebene (Z. 3, 9, 13); Z. 53-59 „jeder hat Originalname“; Z. 61-85 Voreinstellungen stimmen mit SYS/defP überein; Z. 310-326, 329-343 prüfen die Herkunft „aus planer.html“ | Ohne die Datei lädt die ganze Testdatei nicht, auch die unabhängigen Handrechnungen |
| web/test/raeume-system.test.ts:104, 119-121 | Erwartet Herkunft „aus planer.html“ | nur Wortlaut |

Folge beim Entfernen der Datei: Alle Vergleichstests entfallen, der Kern hat dann nur noch die Handrechnungen. Alternative: erwartete Ergebnisse einmalig als feste Werte ablegen.

## 5. Dateien und Dokumentation

- **docs/referenz/planer.html** (1340 Zeilen, rund 170 kB). Blöcke: floor Z. 121-397 (übernommen), heat Z. 398-661 (Heizplatten WAKA Modular, nicht in die App übernommen), sketch Z. 662-775, legacy Z. 776, app Z. 777-1338.
- **Eingebettete Raumdaten:** Zeile 776, ein JSON-Block von rund 12 kB mit 2 Datensätzen und 12 Raumeinträgen. Datensatz 1 (Verlegeplaner): KindGroß, KindKlein, Vorraum, Wohnzimmer je als _Floor und _Base. Datensatz 2 (Heizplaner): dieselben 4 Raumnamen. Je Eintrag Eckpunkte in mm, gemessene Kantenlängen und Diagonalen, 0 bis 4 Hindernisse, damalige Planparameter, im Heizplan Heizkreis-Angaben und Lage des Verteilers. Kein Name, keine Adresse gefunden. Diese realen Raummaße sind Eingabe der Vergleichstests. Auch nach dem Löschen bleiben sie in der Git-Historie.
- **README.md:57-58** „übernommen aus docs/referenz/planer.html und per Vergleichstest gegen das Original geprüft“; **README.md:61** „Voreinstellungen „aus planer.html“ sind eigene Einstellungen, keine Herstellerangaben.“
- voreinstellungen.ts:10 verweist auf eine Datei voreinstellungen.test.ts, die es nicht gibt (der Test steht in system.test.ts:61).
- Gespeicherte Pläne speichern die Voreinstellung als ID (z. B. „steico40“). Eine unbekannte ID gilt laut Code als „keine Voreinstellung“: Ein solcher Plan würde ohne Meldung mit den Regelwerten rechnen. Ob solche Pläne existieren, ist ungeprüft.

## 6. Zusammenfassung

Anzahl Stellen:

- Oberfläche: 11 Textstellen in 4 Quelldateien, dazu die Build-Ausgabe.
- Voreinstellungen: 1 Datei mit 4 Systemen und der Grundeinstellung; je System 27 Parameter, 8 Prüfgrenzen, 5 Anzeigefelder.
- Rechenkern: 10 Dateien plus 2 Kommentare außerhalb; rund 100 Kommentarzeilen mit Bezug.
- Tests: 5 Dateien, davon 4 mit harter Abhängigkeit von der Datei.
- Dateien und Doku: planer.html selbst und 2 README-Stellen.

Werte ohne anderen Beleg als planer.html:

- STEICOfloor 40/60: Platten-Mindestlänge 250, Leisten-Mindestlänge 500, Stoßfuge als Einzelwert 3, Mindestbreite Randreihe 0, erste Reihe halbe Plattenbreite, Reihenrichtung, „Randreihen gleich“.
- STEICOfloor, abweichend von der Regel: Randabstand 10 und Wandabstand der Leiste 10 (Regel jeweils 5, Beleg 2; 10 liegt im zitierten Bereich 5 bis 12 mm).
- base40 und gutex40: vollständig ohne anderen Beleg.
- Grundeinstellung: alle 10 Werte (Sägeschnitt 3 mm usw.), Arbeitsvorgaben.

Belegt und gleich bei STEICOfloor: Deckmaß (Beleg 3/4), Leiste 50 × 2000 (Beleg 5), Plattenversatz 250 (Beleg 1), Leistenversatz 500 (Beleg 8), Richtwert 1,3 Stück/m² (Beleg 6, Widerspruch in Beleg 7).

Ungeprüft: der Inhalt der Herstellerdokumente hinter den Belegen; ob gespeicherte Pläne Voreinstellungen benutzen; der Vermerk in planer.html zum STEICObase-Merkblatt.

## 7. Optionen

- **A – nur Vermerke umbenennen** („Eigene Voreinstellung“); Werte, Voreinstellungen und Vergleichstests bleiben. Läuft bereits.
- **B – Voreinstellungen ganz entfernen:** STEICOfloor läuft über die Regel; leer bleiben Stoßfuge, Mindestlängen, Reihenrichtung, „Randreihen gleich“. Für STEICObase und GUTEX gibt es dann keine Vorbelegung, bis Regelsätze recherchiert sind.
- **C – belegte Werte in die Regel überführen** (Richtwert 1,3 Stück/m², Bereich 5–12 mm als Prüfgrenze aus dem Seed lesen), damit nichts Belegtes an der Voreinstellung hängt.
- **D – Referenzdatei:** behalten (Vergleichstests bleiben, Raumdaten bleiben im Repo) oder entfernen (Vergleichstests entfallen bzw. werden durch feste Werte ersetzt; die Datei bleibt in der Git-Historie). Zwischenweg: nur die eingebetteten Raumdaten durch künstliche Räume ersetzen.
- **E – Kommentare im Kern streichen:** rein kosmetisch.

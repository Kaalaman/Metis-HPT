# Stammdaten der Materialbibliothek

Die mitgelieferten Materialien stehen in einer Datei: `materialien.json`, eine Liste von Material-Objekten.

```
[ { Material }, { Material }, ... ]
```

Der Server liest beim Start alle Dateien `*.json` in diesem Ordner in alphabetischer Reihenfolge ein; weitere Dateien sind also möglich. Statt einer Liste darf eine Datei auch ein Objekt `{ "materialien": [ ... ], "aufbauten": [ ... ] }` sein (eines von beiden darf fehlen). Diese Datei hier wird nicht gelesen.

Ausnahme: `verlegeregeln.json` enthält keine Materialien, sondern Verlegeregeln (eigener Datensatz mit `material_ids`). Sie wird getrennt eingelesen; fehlt sie, passiert nichts. Für sie gilt dasselbe Verhalten beim Start wie für Materialien (siehe unten, Tabelle `verlegeregeln_seed_log`). Fehlt bei einem Regelsatz die `id`, wird sie aus Hersteller, Produkt und Anwendung gebildet; wer einen dieser Texte ändert, erzeugt deshalb einen neuen Satz, der alte bleibt bestehen.

## Felder eines Materials

Pflicht sind nur `id` und `name`. `kategorie` gehört dazu; ist sie leer, wird "Sonstiges" eingetragen. Alle anderen Felder dürfen fehlen oder `null` sein.

| Feld | Inhalt |
| --- | --- |
| `id` | Eindeutige, dauerhafte Kennung (Text). Nachträglich nicht mehr ändern. |
| `name` | Anzeigename. |
| `kategorie` | Gruppe in der Bibliothek. |
| `bereich` | Gruppe der Stammdaten: `massiv`, `daemmung`, `holz-platten`, `belaege-bahnen` oder `installation`. |
| `hersteller` | Text. |
| `rohdichte_kg_m3` | Rohdichte in kg/m³. |
| `rohdichte_min_kg_m3`, `rohdichte_max_kg_m3` | Rohdichte von/bis in kg/m³. |
| `lambda_w_mk` | Wärmeleitfähigkeit in W/(m·K). |
| `lambda_min_w_mk`, `lambda_max_w_mk` | Wärmeleitfähigkeit von/bis. |
| `lambda_nennwert_w_mk` | Nennwert der Wärmeleitfähigkeit. |
| `lambda_at_w_mk` | Wert für Österreich. |
| `lambda_trocken_w_mk` | Wert im trockenen Zustand. |
| `lambda_belueftet_w_mk` | Wert für die belüftete Anwendung. |
| `mu_min`, `mu_max` | Wasserdampf-Diffusionswiderstandszahl, untere und obere Grenze. `mu_min` darf nicht größer sein als `mu_max`. |
| `sd_m`, `sd_max_m` | sd-Wert in m bei Bahnen; `sd_max_m` nur bei feuchtevariablen Bahnen. |
| `dampfdicht` | `true`, `false` oder `null`. |
| `c_j_kgk` | Spezifische Wärmekapazität in J/(kg·K). |
| `r_m2k_w` | Wärmedurchlasswiderstand R in m²K/W. |
| `r_aufwaerts_m2k_w`, `r_abwaerts_m2k_w` | R bei Wärmestrom aufwärts bzw. abwärts. |
| `rsi_m2k_w`, `rse_m2k_w` | Übergangswiderstände innen und außen in m²K/W. |
| `dyn_steifigkeit_mn_m3` | Dynamische Steifigkeit in MN/m³. |
| `schuetthoehe_min_mm`, `schuetthoehe_max_mm` | Schütthöhe von/bis in mm. |
| `verlegeart` | Eines von `platten`, `bahn`, `masse`, `anstrich`, `profil`, `schuettung`, `lattung`, `stein`, `leitung` (Rohre, Kabel und Kanäle der Installation) oder `null`. |
| `format` | `{ "l_mm", "b_mm", "dicken_mm": [ ... ] }` oder `null`. `l_mm` und `b_mm` dürfen `null` sein, `dicken_mm` darf leer sein. |
| `ergiebigkeit` | `{ "wert", "einheit" }`, freiwillig zusätzlich `"min"` und `"max"`; oder `null`. |
| `preis` | `{ "wert", "einheit", "stand", "quelle_url" }` oder `null`. Nur Materialpreis, keine Lohnkosten. |
| `quellen` | Liste von `{ "felder": [ Feldnamen ], "url", "titel" }`. Sagt, welche Quelle welche Felder belegt. |
| `hinweis` | Freier Text; auch Unsicherheiten und Widersprüche der Quellen. |

Bedeutung von `format`:

- Platten, Bahnen: `l_mm` = Länge, `b_mm` = Breite, `dicken_mm` = lieferbare Dicken.
- Steine: `l_mm` = Länge, `b_mm` = Höhe, `dicken_mm` = Wanddicken.
- Latten und Profile: `l_mm` = Lieferlänge, `b_mm` = Breite, `dicken_mm` = `[Höhe]`.

Freiwillig und von Nutzern pflegbar: `verarbeitung` mit `verband` (`kreuz`, `halb`, `drittel`), `fuge_mm`, `achsabstand_mm`, `querschnitt_b_mm`, `querschnitt_h_mm`, `verdichtung_prozent`, `verschnitt_prozent`.

Nur bei Leitungen (`verlegeart` `leitung`): `leitungsmass` mit `querschnitt` (`rund`, `flach`, `rechteckig`), bei rund `d_aussen_mm`, sonst `b_mm` und `h_mm`, dazu wahlweise `daemmung_mm` (Dicke der Dämmung ringsum). Maße in mm, größer 0 oder `null`. Die Installation zeichnet eine Leitung mit diesem Material in echter Größe.

### Weitere Felder

Felder, die oben nicht stehen, werden unverändert mitgespeichert, angezeigt und wieder exportiert (beliebiges JSON). Nicht übernommen werden nur die Verwaltungsfelder `herkunft`, `geaendert`, `version`, `geaendertVon`, `geaendertAm`.

## Felder eines Aufbaus

`id` (Pflicht), `name` (Pflicht), `flaechenart` (`boden`, `wand` oder `decke`), `schichten` als Liste von `{ "materialId", "dicke_mm" }` (Dicke größer 0; Reihenfolge von außen bzw. unten nach innen bzw. oben), `hinweis`.

## Die null-Regel

Ein Wert, der nicht belegt ist, steht als `null` in der Datei (oder fehlt ganz). Er bleibt in der Bibliothek leer. Es wird nichts geschätzt, nichts aufgefüllt und nichts abgeleitet: Liegt zum Beispiel nur `rohdichte_min_kg_m3` und `rohdichte_max_kg_m3` vor, bleibt `rohdichte_kg_m3` leer, und Rechnungen lassen die Schicht bei diesem Wert aus und melden sie.

Zahlen müssen echte JSON-Zahlen sein (keine Texte wie `"12"`) und dürfen nicht negativ sein. Das gilt für alle Zahlenfelder der Tabelle. Ein Eintrag mit einem ungültigen Wert wird nicht eingelesen und gemeldet.

## Verhalten beim Start

- Ein Eintrag wird angelegt, wenn seine `id` noch nie eingelesen wurde und es sie in der Bibliothek nicht schon gibt. Der Server merkt sich die `id` und eine Prüfsumme des eingelesenen Standes (Tabelle `seed_log`; SHA-256 über den geprüften Eintrag, unabhängig von der Reihenfolge der Felder).
- Eine spätere Korrektur in der Datei wird nachgezogen: Ein schon eingelesener Eintrag wird beim nächsten Start aus der Datei aktualisiert, wenn er noch die Herkunft "seed" trägt und von niemandem geändert wurde UND die Prüfsumme des Dateistandes von der vermerkten abweicht. Die Version des Eintrags steigt dabei um 1; er bleibt ein ungeänderter Stammdaten-Eintrag. Felder, die in der Datei entfallen sind, entfallen auch im Eintrag.
- Was Nutzer an einem Stammdaten-Eintrag geändert haben (auch über den Bibliotheks-Import mit "alle"), wird nie überschrieben. Ein gelöschter Eintrag kommt nicht wieder. Wer die Fassung der Datei für einen geänderten Eintrag zurückhaben will, muss ihn von Hand angleichen.
- Einen Eintrag, den es beim ersten Einlesen schon gab (z. B. selbst angelegt oder importiert), fasst der Server nie an.
- Unveränderte Datei: Es wird nichts geschrieben, keine Version steigt.
- Datenbanken von vor dieser Regel (ohne Prüfsumme): Beim nächsten Start werden die ungeänderten Stammdaten-Einträge einmal mit der Datei abgeglichen und die Prüfsumme gesetzt. Geschrieben wird nur, wo sich der Inhalt wirklich unterscheidet.
- Neue Einträge (neue `id`) kommen beim nächsten Start dazu.
- Ein Eintrag, der aus der Datei entfernt wird, bleibt in der Bibliothek bestehen (er wird nicht gelöscht). Er steht beim Start im Protokoll unter `entfallen`.
- Kommt eine `id` mehrfach vor, gilt der erste Eintrag (Dateien in alphabetischer Reihenfolge).
- Ein kaputter Eintrag (z. B. ohne `id`, ohne `name`, mit ungültigem Wert) oder eine kaputte Datei bricht den Start nicht ab. Der Rest wird eingelesen, der Fehler steht mit Dateiname und Grund im Protokoll des Servers. Ein fehlerhafter neuer Eintrag wird nicht vermerkt und nach der Berichtigung beim nächsten Start nachgeholt; ein schon vorhandener Eintrag bleibt bis dahin, wie er ist.
- Eingelesene Einträge tragen die Herkunft "seed" und als Bearbeiter "Stammdaten". Sobald jemand einen solchen Eintrag ändert, gilt er als geändert.
- Im Protokoll des Servers steht beim Start, wie viele Einträge neu angelegt (`materialien`, `aufbauten`, bei Regeln `neu`), nachgezogen (`aktualisiert`) und übergangen (`uebersprungen`) wurden.

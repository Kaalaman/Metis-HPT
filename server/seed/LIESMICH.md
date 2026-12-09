# Stammdaten der Materialbibliothek

Die mitgelieferten Materialien stehen in einer Datei: `materialien.json`, eine Liste von Material-Objekten.

```
[ { Material }, { Material }, ... ]
```

Der Server liest beim Start alle Dateien `*.json` in diesem Ordner in alphabetischer Reihenfolge ein; weitere Dateien sind also möglich. Statt einer Liste darf eine Datei auch ein Objekt `{ "materialien": [ ... ], "aufbauten": [ ... ] }` sein (eines von beiden darf fehlen). Diese Datei hier wird nicht gelesen.

Ausnahme: `verlegeregeln.json` enthält keine Materialien, sondern Verlegeregeln (eigener Datensatz mit `material_ids`). Sie wird getrennt eingelesen; fehlt sie, passiert nichts. Wie bei den Materialien wird ein Regelsatz nur beim ersten Mal angelegt und danach nicht mehr aus der Datei überschrieben.

## Felder eines Materials

Pflicht sind nur `id` und `name`. `kategorie` gehört dazu; ist sie leer, wird "Sonstiges" eingetragen. Alle anderen Felder dürfen fehlen oder `null` sein.

| Feld | Inhalt |
| --- | --- |
| `id` | Eindeutige, dauerhafte Kennung (Text). Nachträglich nicht mehr ändern. |
| `name` | Anzeigename. |
| `kategorie` | Gruppe in der Bibliothek. |
| `bereich` | Gruppe der Stammdaten: `massiv`, `daemmung`, `holz-platten` oder `belaege-bahnen`. |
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
| `verlegeart` | Eines von `platten`, `bahn`, `masse`, `anstrich`, `profil`, `schuettung`, `lattung`, `stein` oder `null`. |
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

### Weitere Felder

Felder, die oben nicht stehen, werden unverändert mitgespeichert, angezeigt und wieder exportiert (beliebiges JSON). Nicht übernommen werden nur die Verwaltungsfelder `herkunft`, `geaendert`, `version`, `geaendertVon`, `geaendertAm`.

## Felder eines Aufbaus

`id` (Pflicht), `name` (Pflicht), `flaechenart` (`boden`, `wand` oder `decke`), `schichten` als Liste von `{ "materialId", "dicke_mm" }` (Dicke größer 0; Reihenfolge von außen bzw. unten nach innen bzw. oben), `hinweis`.

## Die null-Regel

Ein Wert, der nicht belegt ist, steht als `null` in der Datei (oder fehlt ganz). Er bleibt in der Bibliothek leer. Es wird nichts geschätzt, nichts aufgefüllt und nichts abgeleitet: Liegt zum Beispiel nur `rohdichte_min_kg_m3` und `rohdichte_max_kg_m3` vor, bleibt `rohdichte_kg_m3` leer, und Rechnungen lassen die Schicht bei diesem Wert aus und melden sie.

Zahlen müssen echte JSON-Zahlen sein (keine Texte wie `"12"`) und dürfen nicht negativ sein. Das gilt für alle Zahlenfelder der Tabelle. Ein Eintrag mit einem ungültigen Wert wird nicht eingelesen und gemeldet.

## Verhalten beim Start

- Ein Eintrag wird nur angelegt, wenn seine `id` noch nie eingelesen wurde und es sie in der Bibliothek nicht schon gibt. Danach merkt sich der Server die `id` (Tabelle `seed_log`).
- Folge: Was Nutzer an einem Stammdaten-Eintrag ändern, bleibt erhalten. Ein gelöschter Eintrag kommt nicht wieder. Eine spätere Änderung an einem schon eingelesenen Eintrag in der Datei wirkt sich auf eine bestehende Datenbank nicht aus.
- Neue Einträge (neue `id`) kommen beim nächsten Start dazu.
- Kommt eine `id` mehrfach vor, gilt der erste Eintrag (Dateien in alphabetischer Reihenfolge).
- Ein kaputter Eintrag (z. B. ohne `id`, ohne `name`, mit ungültigem Wert) oder eine kaputte Datei bricht den Start nicht ab. Der Rest wird eingelesen, der Fehler steht mit Dateiname und Grund im Protokoll des Servers. Ein fehlerhafter Eintrag wird nicht vermerkt und nach der Berichtigung beim nächsten Start nachgeholt.
- Eingelesene Einträge tragen die Herkunft "seed" und als Bearbeiter "Stammdaten". Sobald jemand einen solchen Eintrag ändert, gilt er als geändert.

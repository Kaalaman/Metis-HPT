# Stammdaten der Materialbibliothek

In diesem Ordner liegen die mitgelieferten Materialien (und bei Bedarf Aufbauten) als JSON-Dateien. Der Server liest beim Start alle Dateien `*.json` in alphabetischer Reihenfolge ein. Diese Datei hier wird nicht gelesen.

## Aufbau einer Datei

Entweder eine Liste von Materialien:

```
[ { Material }, { Material }, ... ]
```

oder ein Objekt mit Materialien und Aufbauten (eines von beiden darf fehlen):

```
{ "materialien": [ ... ], "aufbauten": [ ... ] }
```

## Felder eines Materials

| Feld | Inhalt |
| --- | --- |
| `id` | Pflicht. Eindeutige, dauerhafte Kennung (Text). Nachträglich nicht mehr ändern. |
| `name` | Pflicht. Anzeigename. |
| `kategorie` | Gruppe in der Bibliothek. Leer wird zu "Sonstiges". |
| `hersteller` | Text oder `null`. |
| `rohdichte_kg_m3` | Rohdichte in kg/m³. |
| `lambda_w_mk` | Wärmeleitfähigkeit in W/(m·K). |
| `mu_min`, `mu_max` | Wasserdampf-Diffusionswiderstandszahl, untere und obere Grenze. `mu_min` darf nicht größer sein als `mu_max`. |
| `sd_m`, `sd_max_m` | sd-Wert in m bei Bahnen; `sd_max_m` nur bei feuchtevariablen Bahnen. |
| `c_j_kgk` | Spezifische Wärmekapazität in J/(kg·K). |
| `verlegeart` | Eines von `platten`, `bahn`, `masse`, `anstrich`, `profil`, `schuettung`, `lattung`, `stein` oder `null`. |
| `format` | `{ "l_mm", "b_mm", "dicken_mm": [ ... ] }` oder `null`. |
| `ergiebigkeit` | `{ "wert", "einheit" }` oder `null`. |
| `preis` | `{ "wert", "einheit", "stand", "quelle_url" }` oder `null`. Nur Materialpreis, keine Lohnkosten. |
| `quellen` | Liste von `{ "felder": [ Feldnamen ], "url", "titel" }`. Sagt, welche Quelle welche Felder belegt. |
| `hinweis` | Freier Text oder `null`. |

Freiwillig: `verarbeitung` mit `verband` (`kreuz`, `halb`, `drittel`), `fuge_mm`, `achsabstand_mm`, `querschnitt_b_mm`, `querschnitt_h_mm`, `verdichtung_prozent`, `verschnitt_prozent`.

## Felder eines Aufbaus

`id` (Pflicht), `name` (Pflicht), `flaechenart` (`boden`, `wand` oder `decke`), `schichten` als Liste von `{ "materialId", "dicke_mm" }` (Dicke größer 0; Reihenfolge von außen bzw. unten nach innen bzw. oben), `hinweis`.

## Die null-Regel

Ein Wert, der nicht belegt ist, steht als `null` in der Datei (oder fehlt ganz). Er bleibt in der Bibliothek leer. Es wird nichts geschätzt und nichts aufgefüllt; Rechnungen lassen Schichten ohne Wert aus und melden sie.

Zahlen müssen echte JSON-Zahlen sein (keine Texte wie `"12"`) und dürfen nicht negativ sein. Felder, die hier nicht genannt sind, werden verworfen.

## Verhalten beim Start

- Ein Eintrag wird nur angelegt, wenn seine `id` noch nie eingelesen wurde und es sie in der Bibliothek nicht schon gibt. Danach merkt sich der Server die `id` (Tabelle `seed_log`).
- Folge: Was Nutzer an einem Stammdaten-Eintrag ändern, bleibt erhalten. Ein gelöschter Eintrag kommt nicht wieder. Eine spätere Änderung an einem schon eingelesenen Eintrag in diesen Dateien wirkt sich auf eine bestehende Datenbank nicht aus.
- Neue Einträge (neue `id`) in einer vorhandenen oder neuen Datei kommen beim nächsten Start dazu.
- Kommt eine `id` in mehreren Dateien vor, gilt der erste Eintrag in alphabetischer Reihenfolge der Dateien.
- Ein kaputter Eintrag (z. B. ohne `id`, ohne `name`, mit ungültigem Wert) oder eine kaputte Datei bricht den Start nicht ab. Der Rest wird eingelesen, der Fehler steht mit Dateiname und Grund im Protokoll des Servers. Ein fehlerhafter Eintrag wird nicht vermerkt und nach der Berichtigung beim nächsten Start nachgeholt.
- Eingelesene Einträge tragen die Herkunft "seed" und als Bearbeiter "Stammdaten". Sobald jemand einen solchen Eintrag ändert, gilt er als geändert.

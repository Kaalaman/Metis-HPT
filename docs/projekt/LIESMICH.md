# Projektunterlagen

Arbeitsdateien aus der Planung mit Claude, Stand 2026-12-10. Sie sind hier unverändert abgelegt und
werden von der App nicht gelesen (nicht Teil von Build, Typecheck oder Tests).

| Datei | Zweck |
|---|---|
| `UEBERGABE.md` | Übergabe: Stand, Technik, Entscheidungen, offene Punkte |
| `planer-bezuege.md` | Liste aller Bezüge auf planer.html im Repo |
| `verlegeplan-spec.md` | Beschreibung der Verlegelogik „Reihen mit Versatz“ |
| `planer-floor.js` | Auszug: Verlege-Code aus planer.html (nur zum Nachlesen, nicht ausführen) |
| `planer-params.js` | Auszug: Parameter und Voreinstellungen aus planer.html |
| `bibliothek/ubakus-pruefung.md` | Prüfung, ob Daten von ubakus verwendet werden dürfen |
| `bibliothek/materialien.json` | Materialien, zusammengeführter Rohstand der Recherche |
| `bibliothek/verlegeregeln.json` | Verlegeregeln, Rohstand der Recherche |
| `bibliothek/massiv.json` | Recherche Massivbaustoffe |
| `bibliothek/daemmung.json` | Recherche Dämmstoffe |
| `bibliothek/holz-platten.json` | Recherche Holz und Platten |
| `bibliothek/belaege-bahnen.json` | Recherche Beläge und Bahnen |

## Hinweise

1. Maßgeblich für die App sind `server/seed/*.json`. Die Dateien in `bibliothek/` sind der Rohstand
   der Recherche; `verlegeregeln.json` ist im Seed inzwischen ergänzt.
2. `planer-bezuege.md` zeigt den Stand vor der Bereinigung und ist durch Version 0.10.3 überholt.
3. `planer-floor.js` und `planer-params.js` sind Auszüge des Codes aus planer.html ohne die
   eingebetteten Raumdaten.

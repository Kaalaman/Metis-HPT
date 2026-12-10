import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Migrationen in fester Reihenfolge. Eintrag i hebt die Datenbank auf Stand i + 1.
 * Bestehende Einträge nie ändern, neue nur hinten anhängen.
 */
const MIGRATIONS: readonly string[] = [
  // 1: Verwaltungstabelle
  `CREATE TABLE meta (
     key   TEXT PRIMARY KEY,
     value TEXT NOT NULL
   )`,

  // 2: Datenmodell für Projekte, Speicherstände, Elemente, Bibliothek, Nutzer
  `CREATE TABLE users (
     name         TEXT PRIMARY KEY,
     created_at   TEXT NOT NULL,
     last_seen_at TEXT NOT NULL
   );

   CREATE TABLE projects (
     id          TEXT PRIMARY KEY,
     name        TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     created_at  TEXT NOT NULL,
     updated_at  TEXT NOT NULL,
     updated_by  TEXT NOT NULL
   );

   CREATE TABLE saves (
     id         TEXT PRIMARY KEY,
     project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
     name       TEXT NOT NULL,
     note       TEXT NOT NULL DEFAULT '',
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     updated_by TEXT NOT NULL
   );
   CREATE INDEX saves_project ON saves(project_id);

   -- Jedes Element eines Speicherstands ist eine eigene Zeile.
   CREATE TABLE elements (
     save_id    TEXT NOT NULL REFERENCES saves(id) ON DELETE CASCADE,
     id         TEXT NOT NULL,
     type       TEXT NOT NULL,
     data       TEXT NOT NULL,
     version    INTEGER NOT NULL,
     updated_by TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     PRIMARY KEY (save_id, id)
   ) WITHOUT ROWID;

   -- Bibliothek: gemeinsam für alle Projekte. data = Material bzw. Aufbau als JSON.
   CREATE TABLE materials (
     id         TEXT PRIMARY KEY,
     name       TEXT NOT NULL,
     kategorie  TEXT NOT NULL,
     data       TEXT NOT NULL,
     herkunft   TEXT NOT NULL CHECK (herkunft IN ('seed', 'nutzer')),
     geaendert  INTEGER NOT NULL DEFAULT 0,
     version    INTEGER NOT NULL,
     updated_by TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );

   CREATE TABLE assemblies (
     id          TEXT PRIMARY KEY,
     name        TEXT NOT NULL,
     flaechenart TEXT NOT NULL CHECK (flaechenart IN ('boden', 'wand', 'decke')),
     data        TEXT NOT NULL,
     herkunft    TEXT NOT NULL CHECK (herkunft IN ('seed', 'nutzer')),
     geaendert   INTEGER NOT NULL DEFAULT 0,
     version     INTEGER NOT NULL,
     updated_by  TEXT NOT NULL,
     updated_at  TEXT NOT NULL
   );

   -- Merkt sich jede Seed-Kennung, die schon einmal eingelesen wurde. So werden
   -- geänderte oder gelöschte Einträge bei einem späteren Start nicht überschrieben
   -- oder wiederhergestellt; neue Seed-Einträge kommen trotzdem dazu.
   CREATE TABLE seed_log (
     art         TEXT NOT NULL CHECK (art IN ('material', 'aufbau')),
     id          TEXT NOT NULL,
     datei       TEXT NOT NULL,
     imported_at TEXT NOT NULL,
     PRIMARY KEY (art, id)
   ) WITHOUT ROWID;`,

  // 3: Verlegeregeln (recherchierte Herstellerregeln), gemeinsam für alle Projekte.
  //    data = Verlegeregel als JSON (shared/verlegeregeln.ts), verlustfrei.
  `CREATE TABLE verlegeregeln (
     id         TEXT PRIMARY KEY,
     data       TEXT NOT NULL,
     herkunft   TEXT NOT NULL CHECK (herkunft IN ('seed', 'nutzer')),
     geaendert  INTEGER NOT NULL DEFAULT 0,
     version    INTEGER NOT NULL,
     updated_by TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );

   -- Wie seed_log, für die Kennungen aus server/seed/verlegeregeln.json.
   CREATE TABLE verlegeregeln_seed_log (
     id          TEXT PRIMARY KEY,
     datei       TEXT NOT NULL,
     imported_at TEXT NOT NULL
   ) WITHOUT ROWID;`,

  // 4: Seed-Dateien ziehen nach. pruefsumme = SHA-256 über das kanonische JSON des zuletzt
  //    eingelesenen Seed-Standes; NULL = noch keine (Altbestand vor Stand 4 oder ein Satz,
  //    den es beim ersten Einlesen schon gab). Der Abgleich des Altbestands geschieht beim
  //    nächsten Einlesen (seed.ts, store/verlegeregeln.ts), nicht hier.
  `ALTER TABLE seed_log ADD COLUMN pruefsumme TEXT;
   ALTER TABLE verlegeregeln_seed_log ADD COLUMN pruefsumme TEXT;`,

  // 5: Startseite. pruefstatus = Stand "geprüft" je Punkt der Prüfliste (Kennung aus
  //    docs/offene-punkte.json oder aus den Daten ermittelt, siehe shared/pruefliste.ts), für
  //    alle sichtbar. aenderungen_gesehen = zuletzt gelesene Version des Änderungsprotokolls
  //    je Nutzername. IF NOT EXISTS, weil ein Test der Bibliothek den Stand künstlich auf 3
  //    zurücksetzt, ohne spätere Tabellen zu entfernen.
  `CREATE TABLE IF NOT EXISTS pruefstatus (
     punkt_id   TEXT PRIMARY KEY,
     geprueft   INTEGER NOT NULL DEFAULT 0,
     notiz      TEXT NOT NULL DEFAULT '',
     merkmal    TEXT,
     updated_by TEXT NOT NULL,
     updated_at TEXT NOT NULL
   ) WITHOUT ROWID;

   CREATE TABLE IF NOT EXISTS aenderungen_gesehen (
     name       TEXT PRIMARY KEY,
     version    TEXT NOT NULL,
     updated_at TEXT NOT NULL
   ) WITHOUT ROWID;`,

  // 6: Einrichtung (Möbel und Einrichtungsgegenstände als Vorlagen für den Grundriss),
  //    gemeinsam für alle Projekte. data = Einrichtung als JSON (shared/einrichtung.ts).
  //    Seed-Log wie bei den Verlegeregeln. IF NOT EXISTS aus demselben Grund wie bei 5.
  `CREATE TABLE IF NOT EXISTS einrichtung (
     id         TEXT PRIMARY KEY,
     data       TEXT NOT NULL,
     herkunft   TEXT NOT NULL CHECK (herkunft IN ('seed', 'nutzer')),
     geaendert  INTEGER NOT NULL DEFAULT 0,
     version    INTEGER NOT NULL,
     updated_by TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );

   CREATE TABLE IF NOT EXISTS einrichtung_seed_log (
     id          TEXT PRIMARY KEY,
     datei       TEXT NOT NULL,
     imported_at TEXT NOT NULL,
     pruefsumme  TEXT
   ) WITHOUT ROWID;`,

  // 7: To-do der Startseite (kleine Notizen zum späteren Abarbeiten), gemeinsam für alle.
  `CREATE TABLE IF NOT EXISTS todo (
     id           TEXT PRIMARY KEY,
     text         TEXT NOT NULL,
     erledigt     INTEGER NOT NULL DEFAULT 0 CHECK (erledigt IN (0, 1)),
     created_by   TEXT NOT NULL,
     created_at   TEXT NOT NULL,
     erledigt_von TEXT,
     erledigt_am  TEXT
   );`,

  // 8: Fotos (shared/fotos.ts). Die Bilddateien liegen in <DATA_DIR>/fotos, hier nur die Angaben;
  //    eine Datei ändert sich nie. Verwendet werden Fotos von `foto`-Elementen (Speicherstand) und
  //    in bib_fotos (Datensätze der Bibliothek). Nicht mehr verwendete Dateien räumt der Server auf.
  `CREATE TABLE IF NOT EXISTS fotos (
     id             TEXT PRIMARY KEY,
     mime           TEXT NOT NULL,
     breite         INTEGER NOT NULL,
     hoehe          INTEGER NOT NULL,
     bytes          INTEGER NOT NULL,
     dateiname      TEXT NOT NULL DEFAULT '',
     aufgenommen_am TEXT,
     created_by     TEXT NOT NULL,
     created_at     TEXT NOT NULL
   );

   CREATE TABLE IF NOT EXISTS bib_fotos (
     foto_id    TEXT PRIMARY KEY REFERENCES fotos(id) ON DELETE CASCADE,
     art        TEXT NOT NULL,
     bib_id     TEXT NOT NULL,
     titel      TEXT NOT NULL DEFAULT '',
     created_by TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS bib_fotos_ziel ON bib_fotos(art, bib_id);`,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export interface Db {
  readonly sqlite: DatabaseSync;
  readonly path: string;
  schemaVersion(): number;
  /** Führt fn in einer Transaktion aus. Bei einem Fehler wird alles zurückgenommen. Nicht schachteln. */
  tx<T>(fn: () => T): T;
  close(): void;
}

/** Aktueller Zeitpunkt als ISO-Text, so wie er in der Datenbank steht. */
export function now(): string {
  return new Date().toISOString();
}

function readSchemaVersion(sqlite: DatabaseSync): number {
  const hasMeta = sqlite
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'")
    .get();
  if (!hasMeta) return 0;
  const row = sqlite.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get();
  return row ? Number(row["value"]) : 0;
}

function transaction<T>(sqlite: DatabaseSync, fn: () => T): T {
  sqlite.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    sqlite.exec("COMMIT");
    return result;
  } catch (error) {
    sqlite.exec("ROLLBACK");
    throw error;
  }
}

function migrate(sqlite: DatabaseSync): void {
  const current = readSchemaVersion(sqlite);
  if (current > SCHEMA_VERSION) {
    throw new Error(
      `Datenbank hat Stand ${current}, dieser Server kennt nur Stand ${SCHEMA_VERSION}.`,
    );
  }
  for (let version = current + 1; version <= SCHEMA_VERSION; version++) {
    transaction(sqlite, () => {
      sqlite.exec(MIGRATIONS[version - 1]!);
      sqlite
        .prepare(
          `INSERT INTO meta (key, value) VALUES ('schema_version', ?)
           ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        )
        .run(String(version));
    });
  }
}

export function openDb(dataDir: string = process.env["DATA_DIR"] ?? "./data"): Db {
  const dir = resolve(dataDir);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "metis.sqlite");

  const sqlite = new DatabaseSync(path);
  try {
    sqlite.exec("PRAGMA journal_mode = WAL");
    sqlite.exec("PRAGMA foreign_keys = ON");
    sqlite.exec("PRAGMA busy_timeout = 5000");
    migrate(sqlite);
  } catch (error) {
    sqlite.close();
    throw error;
  }

  return {
    sqlite,
    path,
    schemaVersion: () => readSchemaVersion(sqlite),
    tx: (fn) => transaction(sqlite, fn),
    close: () => sqlite.close(),
  };
}

import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Migrationen in fester Reihenfolge. Eintrag i hebt die Datenbank auf Stand i + 1.
 * Bestehende Einträge nie ändern, neue nur hinten anhängen.
 */
const MIGRATIONS: readonly string[] = [
  `CREATE TABLE meta (
     key   TEXT PRIMARY KEY,
     value TEXT NOT NULL
   )`,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export interface Db {
  readonly sqlite: DatabaseSync;
  readonly path: string;
  schemaVersion(): number;
  close(): void;
}

function readSchemaVersion(sqlite: DatabaseSync): number {
  const hasMeta = sqlite
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'")
    .get();
  if (!hasMeta) return 0;
  const row = sqlite.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get();
  return row ? Number(row["value"]) : 0;
}

function migrate(sqlite: DatabaseSync): void {
  const current = readSchemaVersion(sqlite);
  if (current > SCHEMA_VERSION) {
    throw new Error(
      `Datenbank hat Stand ${current}, dieser Server kennt nur Stand ${SCHEMA_VERSION}.`,
    );
  }
  for (let version = current + 1; version <= SCHEMA_VERSION; version++) {
    sqlite.exec("BEGIN");
    try {
      sqlite.exec(MIGRATIONS[version - 1]!);
      sqlite
        .prepare(
          `INSERT INTO meta (key, value) VALUES ('schema_version', ?)
           ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        )
        .run(String(version));
      sqlite.exec("COMMIT");
    } catch (error) {
      sqlite.exec("ROLLBACK");
      throw error;
    }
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
    migrate(sqlite);
  } catch (error) {
    sqlite.close();
    throw error;
  }

  return {
    sqlite,
    path,
    schemaVersion: () => readSchemaVersion(sqlite),
    close: () => sqlite.close(),
  };
}

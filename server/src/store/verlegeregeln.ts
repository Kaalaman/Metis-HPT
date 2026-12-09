import { existsSync, readFileSync, statSync } from "node:fs";
import { basename } from "node:path";
import { newId } from "../../../shared/id.ts";
import {
  leseVerlegeregel,
  leseVerlegeregeln,
  regelTitel,
  type Verlegeregel,
  type VerlegeregelRecord,
  type VerlegeregelVerwaltung,
} from "../../../shared/verlegeregeln.ts";
import { badRequest, conflict, notFound } from "../context.ts";
import { now, type Db } from "../db.ts";
import { materialExists } from "./library.ts";

/**
 * Verlegeregeln: Datenzugriff und Seed. Aufgebaut wie die Materialien (store/library.ts,
 * seed.ts): ein Regelsatz je Zeile, als JSON verlustfrei gespeichert.
 */

type Herkunft = VerlegeregelVerwaltung["herkunft"];

const SPALTEN = "id, data, herkunft, geaendert, version, updated_by, updated_at";
const SEED_USER = "Stammdaten";
/** Name der Seed-Datei im Ordner server/seed. */
export const VERLEGEREGELN_DATEI = "verlegeregeln.json";

function grund(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Prüft einen Regelsatz aus einer Anfrage; Fehler werden zu 400 mit verständlicher Meldung. */
export function parseVerlegeregel(input: unknown, opts?: { id?: string; neueId?: boolean }): Verlegeregel {
  try {
    if (opts?.neueId && typeof input === "object" && input !== null && !Array.isArray(input)) {
      const id = (input as Record<string, unknown>)["id"];
      if (id === undefined || id === null || id === "") return leseVerlegeregel(input, { id: newId() });
    }
    return leseVerlegeregel(input, opts?.id === undefined ? undefined : { id: opts.id });
  } catch (error) {
    throw badRequest(grund(error));
  }
}

function toRecord(row: Record<string, unknown>): VerlegeregelRecord {
  const regel = JSON.parse(row["data"] as string) as Verlegeregel;
  return {
    ...regel,
    id: row["id"] as string,
    herkunft: row["herkunft"] as Herkunft,
    geaendert: Number(row["geaendert"]) !== 0,
    version: Number(row["version"]),
    geaendertVon: row["updated_by"] as string,
    geaendertAm: row["updated_at"] as string,
  };
}

const vergleich = (a: string | null, b: string | null): number =>
  (a ?? "").localeCompare(b ?? "", "de", { sensitivity: "base" });

/** Alle Regelsätze, sortiert nach Hersteller, Produkt, Anwendung. */
export function listVerlegeregeln(db: Db): VerlegeregelRecord[] {
  return db.sqlite
    .prepare(`SELECT ${SPALTEN} FROM verlegeregeln`)
    .all()
    .map(toRecord)
    .sort(
      (a, b) =>
        vergleich(a.hersteller, b.hersteller) ||
        vergleich(a.produkt, b.produkt) ||
        vergleich(a.anwendung, b.anwendung) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
}

export function findVerlegeregel(db: Db, id: string): VerlegeregelRecord | undefined {
  const row = db.sqlite.prepare(`SELECT ${SPALTEN} FROM verlegeregeln WHERE id = ?`).get(id);
  return row ? toRecord(row) : undefined;
}

export function getVerlegeregel(db: Db, id: string): VerlegeregelRecord {
  const r = findVerlegeregel(db, id);
  if (!r) throw notFound("Den Regelsatz");
  return r;
}

export function verlegeregelExists(db: Db, id: string): boolean {
  return db.sqlite.prepare("SELECT 1 FROM verlegeregeln WHERE id = ?").get(id) !== undefined;
}

function insertInTx(db: Db, regel: Verlegeregel, herkunft: Herkunft, user: string, at: string = now()): void {
  db.sqlite
    .prepare(
      `INSERT INTO verlegeregeln (id, data, herkunft, geaendert, version, updated_by, updated_at)
       VALUES (?, ?, ?, 0, 1, ?, ?)`,
    )
    .run(regel.id, JSON.stringify(regel), herkunft, user, at);
}

/** Legt einen Regelsatz an. Fehlt die id, wird eine neue vergeben; gibt es sie schon: 409. */
export function createVerlegeregel(db: Db, input: unknown, user: string): VerlegeregelRecord {
  const regel = parseVerlegeregel(input, { neueId: true });
  return db.tx(() => {
    if (verlegeregelExists(db, regel.id)) {
      throw conflict(`Einen Regelsatz mit der Kennung "${regel.id}" gibt es schon.`);
    }
    insertInTx(db, regel, "nutzer", user);
    return getVerlegeregel(db, regel.id);
  });
}

/** Ersetzt einen Regelsatz vollständig. version +1; ein Seed-Eintrag gilt danach als geändert. */
export function updateVerlegeregel(db: Db, id: string, input: unknown, user: string): VerlegeregelRecord {
  const regel = parseVerlegeregel(input, { id });
  return db.tx(() => {
    if (!verlegeregelExists(db, regel.id)) throw notFound("Den Regelsatz");
    db.sqlite
      .prepare(
        `UPDATE verlegeregeln SET data = ?, version = version + 1,
           geaendert = CASE WHEN herkunft = 'seed' THEN 1 ELSE geaendert END,
           updated_by = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(JSON.stringify(regel), user, now(), regel.id);
    return getVerlegeregel(db, regel.id);
  });
}

/** Löscht einen Regelsatz. Ein gelöschter Seed-Satz kommt bei einem späteren Start nicht wieder. */
export function deleteVerlegeregel(db: Db, id: string): void {
  db.tx(() => {
    if (!verlegeregelExists(db, id)) throw notFound("Den Regelsatz");
    db.sqlite.prepare("DELETE FROM verlegeregeln WHERE id = ?").run(id);
  });
}

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------

export interface VerlegeregelnSeedResult {
  /** Neu angelegte Regelsätze. */
  neu: number;
  /** Sätze, die schon früher eingelesen wurden oder deren id es schon gibt. */
  uebersprungen: number;
  /** Kaputte Datei oder Einträge, jeweils mit Grund. */
  fehler: string[];
  /** Auffälligkeiten, die nichts verhindern: unbekannte Materialien, vergebene Nummern. */
  hinweise: string[];
}

/**
 * Liest die Verlegeregeln aus einer Seed-Datei (Liste von Regelsätzen).
 *
 * Gleiches Verhalten wie bei den Materialien (seed.ts): Ein Satz wird nur angelegt, wenn
 * seine Kennung noch nie eingelesen wurde (verlegeregeln_seed_log) und es sie in der Tabelle
 * nicht schon gibt. Danach wird die Kennung vermerkt. So werden Änderungen und Löschungen
 * der Nutzer nie überschrieben oder rückgängig gemacht; neue Sätze einer später gelieferten
 * oder erweiterten Datei kommen beim nächsten Start dazu. Schon eingelesene Sätze werden
 * NICHT aus der Datei aktualisiert (auch unveränderte nicht) – genau wie Materialien.
 *
 * Fehlt die Datei, passiert nichts. Kaputte Dateien oder Einträge brechen den Start nicht
 * ab, sie stehen in `fehler`. `material_ids`, die auf unbekannte Materialien zeigen, bleiben
 * erhalten und stehen in `hinweise`.
 */
export function importVerlegeregelnSeed(db: Db, datei: string): VerlegeregelnSeedResult {
  const result: VerlegeregelnSeedResult = { neu: 0, uebersprungen: 0, fehler: [], hinweise: [] };
  const name = basename(datei);

  let regeln: Verlegeregel[];
  try {
    if (!existsSync(datei) || !statSync(datei).isFile()) return result;
    const roh = readFileSync(datei, "utf8").replace(/^﻿/, "");
    const gelesen = leseVerlegeregeln(JSON.parse(roh) as unknown);
    regeln = gelesen.regeln;
    result.fehler.push(...gelesen.fehler.map((f) => `${name}: ${f}`));
    result.hinweise.push(...gelesen.hinweise.map((h) => `${name}: ${h}`));
  } catch (error) {
    result.fehler.push(`${name}: ${grund(error)}`);
    return result;
  }

  const imLog = db.sqlite.prepare("SELECT 1 FROM verlegeregeln_seed_log WHERE id = ?");
  const vermerken = db.sqlite.prepare(
    "INSERT INTO verlegeregeln_seed_log (id, datei, imported_at) VALUES (?, ?, ?)",
  );

  try {
    const teil = { neu: 0, uebersprungen: 0, hinweise: [] as string[] };
    db.tx(() => {
      for (const regel of regeln) {
        const unbekannt = regel.material_ids.filter((id) => !materialExists(db, id));
        if (unbekannt.length > 0) {
          teil.hinweise.push(
            `${name}: "${regelTitel(regel)}" [${regel.id}] nennt unbekannte Materialien: ${unbekannt.join(", ")}. Die Zuordnung bleibt erhalten.`,
          );
        }
        if (imLog.get(regel.id)) {
          teil.uebersprungen++;
          continue;
        }
        const at = now();
        if (verlegeregelExists(db, regel.id)) {
          // Gibt es schon (z. B. von Hand angelegt): nicht anfassen, aber vermerken.
          teil.uebersprungen++;
        } else {
          insertInTx(db, regel, "seed", SEED_USER, at);
          teil.neu++;
        }
        vermerken.run(regel.id, name, at);
      }
    });
    result.neu = teil.neu;
    result.uebersprungen = teil.uebersprungen;
    result.hinweise.push(...teil.hinweise);
  } catch (error) {
    result.fehler.push(`${name}: nicht eingelesen – ${grund(error)}`);
  }
  return result;
}

import { existsSync, readFileSync, statSync } from "node:fs";
import { basename } from "node:path";
import { newId } from "../../../shared/id.ts";
import {
  einrichtungKopie,
  einrichtungOhneVerwaltung,
  einrichtungReihenfolge,
  leseEinrichtung,
  leseEinrichtungen,
  type Einrichtung,
  type EinrichtungRecord,
} from "../../../shared/einrichtung.ts";
import type { Verwaltung } from "../../../shared/library.ts";
import { badRequest, conflict, notFound } from "../context.ts";
import { now, type Db } from "../db.ts";
import { seedSchritt } from "./seedstand.ts";

/**
 * Einrichtung (Möbel und Einrichtungsgegenstände): Datenzugriff und Seed. Aufgebaut wie die
 * Verlegeregeln (store/verlegeregeln.ts): ein Eintrag je Zeile, als JSON gespeichert, Seed
 * aus server/seed/einrichtung.json mit derselben Regel zum Nachziehen (store/seedstand.ts).
 */

type Herkunft = Verwaltung["herkunft"];

const SPALTEN = "id, data, herkunft, geaendert, version, updated_by, updated_at";
const SEED_USER = "Stammdaten";
/** Name der Seed-Datei im Ordner server/seed. */
export const EINRICHTUNG_DATEI = "einrichtung.json";

function grund(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Prüft einen Eintrag aus einer Anfrage; Fehler werden zu 400 mit verständlicher Meldung. */
export function parseEinrichtung(input: unknown, opts?: { id?: string; neueId?: boolean }): Einrichtung {
  try {
    if (opts?.neueId && typeof input === "object" && input !== null && !Array.isArray(input)) {
      const id = (input as Record<string, unknown>)["id"];
      if (id === undefined || id === null || id === "") return leseEinrichtung(input, { id: newId() });
    }
    return leseEinrichtung(input, opts?.id === undefined ? undefined : { id: opts.id });
  } catch (error) {
    throw badRequest(grund(error));
  }
}

function toRecord(row: Record<string, unknown>): EinrichtungRecord {
  // Ältere Sätze haben noch keine Art/Form/Höhenlage: mit Vorgaben auffüllen.
  const e = einrichtungOhneVerwaltung(JSON.parse(row["data"] as string) as Einrichtung);
  return {
    ...e,
    id: row["id"] as string,
    herkunft: row["herkunft"] as Herkunft,
    geaendert: Number(row["geaendert"]) !== 0,
    version: Number(row["version"]),
    geaendertVon: row["updated_by"] as string,
    geaendertAm: row["updated_at"] as string,
  };
}

/** Alle Einträge, sortiert nach Kategorie und Name. */
export function listEinrichtung(db: Db): EinrichtungRecord[] {
  return db.sqlite.prepare(`SELECT ${SPALTEN} FROM einrichtung`).all().map(toRecord).sort(einrichtungReihenfolge);
}

export function findEinrichtung(db: Db, id: string): EinrichtungRecord | undefined {
  const row = db.sqlite.prepare(`SELECT ${SPALTEN} FROM einrichtung WHERE id = ?`).get(id);
  return row ? toRecord(row) : undefined;
}

export function getEinrichtung(db: Db, id: string): EinrichtungRecord {
  const r = findEinrichtung(db, id);
  if (!r) throw notFound("Den Einrichtungsgegenstand");
  return r;
}

export function einrichtungExists(db: Db, id: string): boolean {
  return db.sqlite.prepare("SELECT 1 FROM einrichtung WHERE id = ?").get(id) !== undefined;
}

function insertInTx(db: Db, e: Einrichtung, herkunft: Herkunft, user: string, at: string = now()): void {
  db.sqlite
    .prepare(
      `INSERT INTO einrichtung (id, data, herkunft, geaendert, version, updated_by, updated_at)
       VALUES (?, ?, ?, 0, 1, ?, ?)`,
    )
    .run(e.id, JSON.stringify(e), herkunft, user, at);
}

function updateInTx(db: Db, e: Einrichtung, user: string, at: string = now()): void {
  db.sqlite
    .prepare(
      `UPDATE einrichtung SET data = ?, version = version + 1,
         geaendert = CASE WHEN herkunft = 'seed' THEN 1 ELSE geaendert END,
         updated_by = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(JSON.stringify(e), user, at, e.id);
}

/** Legt einen Eintrag an. Fehlt die id, wird eine neue vergeben; gibt es sie schon: 409. */
export function createEinrichtung(db: Db, input: unknown, user: string): EinrichtungRecord {
  const e = parseEinrichtung(input, { neueId: true });
  return db.tx(() => {
    if (einrichtungExists(db, e.id)) throw conflict(`Einen Einrichtungsgegenstand mit der Kennung "${e.id}" gibt es schon.`);
    insertInTx(db, e, "nutzer", user);
    return getEinrichtung(db, e.id);
  });
}

/** Ersetzt einen Eintrag vollständig. version +1; ein Seed-Eintrag gilt danach als geändert. */
export function updateEinrichtung(db: Db, id: string, input: unknown, user: string): EinrichtungRecord {
  const e = parseEinrichtung(input, { id });
  return db.tx(() => {
    if (!einrichtungExists(db, e.id)) throw notFound("Den Einrichtungsgegenstand");
    updateInTx(db, e, user);
    return getEinrichtung(db, e.id);
  });
}

/**
 * Löscht einen Eintrag. Gesetzte Möbel im Grundriss sind Kopien und bleiben. Ein gelöschter
 * Seed-Eintrag kommt bei einem späteren Start nicht wieder.
 */
export function deleteEinrichtung(db: Db, id: string): void {
  db.tx(() => {
    if (!einrichtungExists(db, id)) throw notFound("Den Einrichtungsgegenstand");
    db.sqlite.prepare("DELETE FROM einrichtung WHERE id = ?").run(id);
  });
}

/** Kopie als eigener Eintrag: neue Kennung, Name mit dem Zusatz " (Kopie)". */
export function duplicateEinrichtung(db: Db, id: string, user: string): EinrichtungRecord {
  return db.tx(() => {
    const kopie = parseEinrichtung({ ...einrichtungKopie(getEinrichtung(db, id)), id: newId() });
    insertInTx(db, kopie, "nutzer", user);
    return getEinrichtung(db, kopie.id);
  });
}

// ---------------------------------------------------------------------------
// Export und Import (Teil der Bibliotheksdatei, siehe store/library.ts)
// ---------------------------------------------------------------------------

/** Alle Einträge ohne Verwaltungsfelder, für die Bibliotheksdatei. */
export function exportEinrichtung(db: Db): Einrichtung[] {
  return listEinrichtung(db).map((e) => einrichtungOhneVerwaltung(e));
}

/**
 * Prüft die Liste "einrichtung" einer Bibliotheksdatei. Streng wie bei den Materialien:
 * Ein kaputter Eintrag oder eine doppelte Kennung lehnt die ganze Datei ab (400).
 */
export function parseEinrichtungImport(value: unknown): Einrichtung[] {
  if (!Array.isArray(value)) throw badRequest('Feld "einrichtung" muss eine Liste sein.');
  const gesehen = new Set<string>();
  return value.map((eintrag, i) => {
    let e: Einrichtung;
    try {
      e = leseEinrichtung(eintrag);
    } catch (error) {
      throw badRequest(`Einrichtung ${i + 1}: ${grund(error)}`);
    }
    if (gesehen.has(e.id)) throw badRequest(`Einrichtung ${i + 1} ("${e.name}"): Die Kennung "${e.id}" kommt in der Datei mehrfach vor.`);
    gesehen.add(e.id);
    return e;
  });
}

/**
 * Übernimmt geprüfte Einträge. Ohne eigene Transaktion – innerhalb von db.tx() aufrufen.
 *   neu  = nur Einträge mit unbekannter Kennung anlegen (als eigene Einträge)
 *   alle = zusätzlich vorhandene Einträge gleicher Kennung überschreiben
 */
export function importEinrichtungInTx(
  db: Db,
  eintraege: readonly Einrichtung[],
  modus: "neu" | "alle",
  user: string,
): { einrichtungNeu: number; einrichtungErsetzt: number; einrichtungUebersprungen: number } {
  const result = { einrichtungNeu: 0, einrichtungErsetzt: 0, einrichtungUebersprungen: 0 };
  const at = now();
  for (const e of eintraege) {
    if (!einrichtungExists(db, e.id)) {
      insertInTx(db, e, "nutzer", user, at);
      result.einrichtungNeu++;
    } else if (modus === "alle") {
      updateInTx(db, e, user, at);
      result.einrichtungErsetzt++;
    } else result.einrichtungUebersprungen++;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------

export interface EinrichtungSeedResult {
  neu: number;
  aktualisiert: number;
  uebersprungen: number;
  /** Früher eingelesene Einträge, die es noch gibt, die aber nicht mehr in der Datei stehen. */
  entfallen: string[];
  fehler: string[];
}

/**
 * Liest die Einrichtung aus einer Seed-Datei (Liste von Einträgen). Gleiches Verhalten wie
 * bei Materialien und Verlegeregeln (Regel in store/seedstand.ts): neue Kennungen anlegen,
 * ungeänderte Seed-Einträge bei geänderter Datei nachziehen, vom Nutzer geänderte und
 * gelöschte nie anfassen, entfallene nur nennen. Fehlt die Datei, passiert nichts; kaputte
 * Einträge brechen den Start nicht ab und stehen in `fehler`.
 */
export function importEinrichtungSeed(db: Db, datei: string): EinrichtungSeedResult {
  const result: EinrichtungSeedResult = { neu: 0, aktualisiert: 0, uebersprungen: 0, entfallen: [], fehler: [] };
  const name = basename(datei);

  let eintraege: Einrichtung[];
  let kaputte = 0;
  try {
    if (!existsSync(datei) || !statSync(datei).isFile()) return result;
    const roh = readFileSync(datei, "utf8").replace(/^﻿/, "");
    const gelesen = leseEinrichtungen(JSON.parse(roh) as unknown);
    eintraege = gelesen.eintraege;
    kaputte = gelesen.fehler.length;
    result.fehler.push(...gelesen.fehler.map((f) => `${name}: ${f}`));
  } catch (error) {
    result.fehler.push(`${name}: ${grund(error)}`);
    return result;
  }

  const imLog = db.sqlite.prepare("SELECT pruefsumme FROM einrichtung_seed_log WHERE id = ?");
  const zeile = db.sqlite.prepare("SELECT data, herkunft, geaendert FROM einrichtung WHERE id = ?");
  const vermerken = db.sqlite.prepare("INSERT INTO einrichtung_seed_log (id, datei, imported_at, pruefsumme) VALUES (?, ?, ?, ?)");
  const summeSetzen = db.sqlite.prepare("UPDATE einrichtung_seed_log SET pruefsumme = ?, datei = ?, imported_at = ? WHERE id = ?");
  const nachziehen = db.sqlite.prepare(
    `UPDATE einrichtung SET data = ?, version = version + 1, updated_by = ?, updated_at = ?
     WHERE id = ? AND herkunft = 'seed' AND geaendert = 0`,
  );

  try {
    const teil = { neu: 0, aktualisiert: 0, uebersprungen: 0, entfallen: [] as string[] };
    db.tx(() => {
      const gesehen = new Set<string>();
      for (const e of eintraege) {
        gesehen.add(e.id);
        const log = imLog.get(e.id);
        const row = zeile.get(e.id);
        const s = seedSchritt(
          {
            imLog: log !== undefined,
            vermerkt: (log?.["pruefsumme"] as string | null | undefined) ?? null,
            zeile: row ? { data: row["data"] as string, herkunft: row["herkunft"] as string, geaendert: Number(row["geaendert"]) !== 0 } : undefined,
          },
          () => e,
        );
        const at = now();
        if (s.schritt === "anlegen") {
          insertInTx(db, e, "seed", SEED_USER, at);
          vermerken.run(e.id, name, at, s.summe ?? null);
          teil.neu++;
        } else if (s.schritt === "vermerken") {
          vermerken.run(e.id, name, at, null);
          teil.uebersprungen++;
        } else if (s.schritt === "aktualisieren") {
          nachziehen.run(JSON.stringify(e), SEED_USER, at, e.id);
          summeSetzen.run(s.summe ?? null, name, at, e.id);
          teil.aktualisiert++;
        } else if (s.schritt === "pruefsumme") {
          summeSetzen.run(s.summe ?? null, name, at, e.id);
          teil.uebersprungen++;
        } else teil.uebersprungen++;
      }
      if (kaputte === 0) {
        for (const z of db.sqlite.prepare("SELECT id FROM einrichtung_seed_log ORDER BY id").all()) {
          const id = z["id"] as string;
          if (gesehen.has(id)) continue;
          const vorhanden = findEinrichtung(db, id);
          if (vorhanden) teil.entfallen.push(`"${vorhanden.name}" [${id}]`);
        }
      }
    });
    Object.assign(result, teil);
  } catch (error) {
    result.fehler.push(`${name}: nicht eingelesen – ${grund(error)}`);
  }
  return result;
}

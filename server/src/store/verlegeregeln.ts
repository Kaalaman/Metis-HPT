import { existsSync, readFileSync, statSync } from "node:fs";
import { basename } from "node:path";
import { newId } from "../../../shared/id.ts";
import {
  leseVerlegeregel,
  leseVerlegeregeln,
  regelTitel,
  verlegeregelKopie,
  verlegeregelOhneVerwaltung,
  type Verlegeregel,
  type VerlegeregelRecord,
  type VerlegeregelVerwaltung,
} from "../../../shared/verlegeregeln.ts";
import { badRequest, conflict, notFound } from "../context.ts";
import { now, type Db } from "../db.ts";
import { materialExists } from "./library.ts";
import { seedSchritt } from "./seedstand.ts";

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

/** Kopie als eigener Regelsatz: neue Kennung, Produkt mit dem Zusatz " (Kopie)". */
export function duplicateVerlegeregel(db: Db, id: string, user: string): VerlegeregelRecord {
  return db.tx(() => {
    const kopie = parseVerlegeregel({ ...verlegeregelKopie(getVerlegeregel(db, id)), id: newId() });
    insertInTx(db, kopie, "nutzer", user);
    return getVerlegeregel(db, kopie.id);
  });
}

// ---------------------------------------------------------------------------
// Export und Import (Teil der Bibliotheksdatei, siehe store/library.ts)
// ---------------------------------------------------------------------------

/** Alle Regelsätze ohne Verwaltungsfelder, für die Bibliotheksdatei. */
export function exportVerlegeregeln(db: Db): Verlegeregel[] {
  return listVerlegeregeln(db).map((r) => verlegeregelOhneVerwaltung(r));
}

/**
 * Prüft die Liste "verlegeregeln" einer Bibliotheksdatei. Streng wie bei den Materialien:
 * Ein kaputter Eintrag oder eine doppelte Kennung lehnt die ganze Datei ab (400).
 */
export function parseVerlegeregelnImport(value: unknown): Verlegeregel[] {
  if (!Array.isArray(value)) throw badRequest('Feld "verlegeregeln" muss eine Liste sein.');
  const gesehen = new Set<string>();
  return value.map((eintrag, i) => {
    let regel: Verlegeregel;
    try {
      regel = leseVerlegeregel(eintrag);
    } catch (error) {
      throw badRequest(`Verlegeregel ${i + 1}: ${grund(error)}`);
    }
    if (gesehen.has(regel.id)) {
      throw badRequest(`Verlegeregel ${i + 1} ("${regelTitel(regel)}"): Die Kennung "${regel.id}" kommt in der Datei mehrfach vor.`);
    }
    gesehen.add(regel.id);
    return regel;
  });
}

/**
 * Übernimmt geprüfte Regelsätze. Ohne eigene Transaktion – innerhalb von db.tx() aufrufen.
 *   neu  = nur Sätze mit unbekannter Kennung anlegen (als eigene Sätze)
 *   alle = zusätzlich vorhandene Sätze gleicher Kennung überschreiben; ein Seed-Satz gilt
 *          danach als geändert und wird vom Seed nicht mehr nachgezogen.
 */
export function importVerlegeregelnInTx(
  db: Db,
  regeln: readonly Verlegeregel[],
  modus: "neu" | "alle",
  user: string,
): { verlegeregelnNeu: number; verlegeregelnErsetzt: number; verlegeregelnUebersprungen: number } {
  const result = { verlegeregelnNeu: 0, verlegeregelnErsetzt: 0, verlegeregelnUebersprungen: 0 };
  const at = now();
  const ersetzen = db.sqlite.prepare(
    `UPDATE verlegeregeln SET data = ?, version = version + 1,
       geaendert = CASE WHEN herkunft = 'seed' THEN 1 ELSE geaendert END,
       updated_by = ?, updated_at = ?
     WHERE id = ?`,
  );
  for (const regel of regeln) {
    if (!verlegeregelExists(db, regel.id)) {
      insertInTx(db, regel, "nutzer", user, at);
      result.verlegeregelnNeu++;
    } else if (modus === "alle") {
      ersetzen.run(JSON.stringify(regel), user, at, regel.id);
      result.verlegeregelnErsetzt++;
    } else result.verlegeregelnUebersprungen++;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------

export interface VerlegeregelnSeedResult {
  /** Neu angelegte Regelsätze. */
  neu: number;
  /** Aus der geänderten Seed-Datei nachgezogene Regelsätze. */
  aktualisiert: number;
  /** Sätze, an denen nichts zu tun war oder die nicht angefasst werden dürfen. */
  uebersprungen: number;
  /**
   * Früher eingelesene Sätze, die es noch gibt, die aber nicht mehr in der Datei stehen.
   * Sie bleiben bestehen und werden hier nur genannt.
   */
  entfallen: string[];
  /** Kaputte Datei oder Einträge, jeweils mit Grund. */
  fehler: string[];
  /** Auffälligkeiten, die nichts verhindern: unbekannte Materialien, vergebene Nummern. */
  hinweise: string[];
}

/**
 * Liest die Verlegeregeln aus einer Seed-Datei (Liste von Regelsätzen).
 *
 * Gleiches Verhalten wie bei den Materialien (seed.ts, Regel in store/seedstand.ts):
 * - Noch nie eingelesen (nicht im verlegeregeln_seed_log) und nicht vorhanden: anlegen,
 *   Kennung und Prüfsumme des Dateistandes vermerken.
 * - Noch nie eingelesen, aber schon vorhanden (z. B. von Hand angelegt): nicht anfassen,
 *   nur die Kennung vermerken.
 * - Schon eingelesen: Der Satz wird aus der Datei nachgezogen, wenn er noch
 *   herkunft = 'seed' trägt und ungeändert ist (geaendert = 0) UND die Prüfsumme des
 *   Dateistandes (SHA-256 über das kanonische JSON des gelesenen Satzes) von der vermerkten
 *   abweicht. version +1 nur, wenn sich der gespeicherte Inhalt wirklich ändert; der Satz
 *   bleibt danach ein ungeänderter Seed-Satz.
 * - Altbestand ohne vermerkte Prüfsumme (Datenbank vor Stand 4): Ungeänderte Seed-Sätze
 *   werden einmal mit dem Dateistand abgeglichen, die Prüfsumme wird gesetzt.
 * - Vom Nutzer geänderte Sätze werden nie überschrieben, gelöschte nie wieder angelegt.
 * - Sätze, die aus der Datei verschwinden, bleiben bestehen und stehen in `entfallen`.
 *   Achtung: Fehlt in der Datei die `id`, wird sie aus Hersteller, Produkt und Anwendung
 *   gebildet – wer dort einen dieser Texte ändert, erzeugt einen neuen Satz.
 *
 * Fehlt die Datei, passiert nichts. Kaputte Dateien oder Einträge brechen den Start nicht
 * ab, sie stehen in `fehler`. `material_ids`, die auf unbekannte Materialien zeigen, bleiben
 * erhalten und stehen in `hinweise`.
 */
export function importVerlegeregelnSeed(db: Db, datei: string): VerlegeregelnSeedResult {
  const result: VerlegeregelnSeedResult = {
    neu: 0,
    aktualisiert: 0,
    uebersprungen: 0,
    entfallen: [],
    fehler: [],
    hinweise: [],
  };
  const name = basename(datei);

  let regeln: Verlegeregel[];
  /** Einträge der Datei, die nicht lesbar waren: Dann ist unklar, welche Sätze fehlen. */
  let kaputteEintraege = 0;
  try {
    if (!existsSync(datei) || !statSync(datei).isFile()) return result;
    const roh = readFileSync(datei, "utf8").replace(/^﻿/, "");
    const gelesen = leseVerlegeregeln(JSON.parse(roh) as unknown);
    regeln = gelesen.regeln;
    kaputteEintraege = gelesen.fehler.length;
    result.fehler.push(...gelesen.fehler.map((f) => `${name}: ${f}`));
    result.hinweise.push(...gelesen.hinweise.map((h) => `${name}: ${h}`));
  } catch (error) {
    result.fehler.push(`${name}: ${grund(error)}`);
    return result;
  }

  const imLog = db.sqlite.prepare("SELECT pruefsumme FROM verlegeregeln_seed_log WHERE id = ?");
  const zeile = db.sqlite.prepare("SELECT data, herkunft, geaendert FROM verlegeregeln WHERE id = ?");
  const vermerken = db.sqlite.prepare(
    "INSERT INTO verlegeregeln_seed_log (id, datei, imported_at, pruefsumme) VALUES (?, ?, ?, ?)",
  );
  const summeSetzen = db.sqlite.prepare(
    "UPDATE verlegeregeln_seed_log SET pruefsumme = ?, datei = ?, imported_at = ? WHERE id = ?",
  );
  // Nachziehen: version +1, der Satz bleibt ein ungeänderter Seed-Satz.
  const nachziehen = db.sqlite.prepare(
    `UPDATE verlegeregeln SET data = ?, version = version + 1, updated_by = ?, updated_at = ?
     WHERE id = ? AND herkunft = 'seed' AND geaendert = 0`,
  );

  try {
    const teil = { neu: 0, aktualisiert: 0, uebersprungen: 0, hinweise: [] as string[], entfallen: [] as string[] };
    db.tx(() => {
      const gesehen = new Set<string>();
      for (const regel of regeln) {
        gesehen.add(regel.id);
        const unbekannt = regel.material_ids.filter((id) => !materialExists(db, id));
        if (unbekannt.length > 0) {
          teil.hinweise.push(
            `${name}: "${regelTitel(regel)}" [${regel.id}] nennt unbekannte Materialien: ${unbekannt.join(", ")}. Die Zuordnung bleibt erhalten.`,
          );
        }
        const log = imLog.get(regel.id);
        const row = zeile.get(regel.id);
        const e = seedSchritt(
          {
            imLog: log !== undefined,
            vermerkt: (log?.["pruefsumme"] as string | null | undefined) ?? null,
            zeile: row
              ? {
                  data: row["data"] as string,
                  herkunft: row["herkunft"] as string,
                  geaendert: Number(row["geaendert"]) !== 0,
                }
              : undefined,
          },
          () => regel,
        );
        const at = now();
        if (e.schritt === "anlegen") {
          insertInTx(db, regel, "seed", SEED_USER, at);
          vermerken.run(regel.id, name, at, e.summe ?? null);
          teil.neu++;
        } else if (e.schritt === "vermerken") {
          vermerken.run(regel.id, name, at, null);
          teil.uebersprungen++;
        } else if (e.schritt === "aktualisieren") {
          nachziehen.run(JSON.stringify(regel), SEED_USER, at, regel.id);
          summeSetzen.run(e.summe ?? null, name, at, regel.id);
          teil.aktualisiert++;
        } else if (e.schritt === "pruefsumme") {
          summeSetzen.run(e.summe ?? null, name, at, regel.id);
          teil.uebersprungen++;
        } else teil.uebersprungen++;
      }

      // Früher eingelesen, noch vorhanden, aber nicht mehr in der Datei: bleibt, wird genannt.
      // Nur wenn jeder Eintrag der Datei lesbar war – sonst ist unklar, welcher Satz fehlt.
      if (kaputteEintraege === 0) {
        for (const z of db.sqlite.prepare("SELECT id FROM verlegeregeln_seed_log ORDER BY id").all()) {
          const id = z["id"] as string;
          if (gesehen.has(id)) continue;
          const vorhanden = findVerlegeregel(db, id);
          if (vorhanden) teil.entfallen.push(`"${regelTitel(vorhanden)}" [${id}]`);
        }
      }
    });
    result.neu = teil.neu;
    result.aktualisiert = teil.aktualisiert;
    result.uebersprungen = teil.uebersprungen;
    result.entfallen = teil.entfallen;
    result.hinweise.push(...teil.hinweise);
  } catch (error) {
    result.fehler.push(`${name}: nicht eingelesen – ${grund(error)}`);
  }
  return result;
}

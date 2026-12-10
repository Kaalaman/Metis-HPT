import { readFileSync } from "node:fs";
import {
  leseAenderungen,
  leseOffenePunkte,
  type AenderungsVersion,
  type OffenerPunkt,
  type PruefStatus,
  type PruefStatusEingabe,
} from "../../../shared/pruefliste.ts";
import { badRequest } from "../context.ts";
import { now, type Db } from "../db.ts";

/**
 * Prüfliste und Änderungsprotokoll der Startseite.
 *  - Die gepflegten Dateien liegen im Repo (`docs/offene-punkte.json`, `docs/aenderungen.json`)
 *    und werden bei jedem Abruf gelesen; fehlt eine, ist die Liste leer.
 *  - In der Datenbank steht nur, was Nutzer festhalten: der Stand "geprüft" je Punkt-Kennung
 *    (Tabelle `pruefstatus`, für alle sichtbar) und die zuletzt gesehene Version je Nutzername
 *    (Tabelle `aenderungen_gesehen`).
 */

export const OFFENE_PUNKTE_DATEI = "offene-punkte.json";
export const AENDERUNGEN_DATEI = "aenderungen.json";

export const PUNKT_ID_MAX = 400;
export const NOTIZ_MAX = 2000;
const MERKMAL_MAX = 4000;
const VERSION_MAX = 40;

type Row = Record<string, unknown>;

/** JSON-Datei lesen. Fehlt sie: `undefined` ohne Meldung. Kaputt: `undefined` mit Meldung. */
function liesJson(pfad: string, was: string): { json: unknown; fehler: string[] } {
  let roh: string;
  try {
    roh = readFileSync(pfad, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { json: undefined, fehler: [] };
    return { json: undefined, fehler: [`${was} konnte nicht gelesen werden.`] };
  }
  try {
    // Ein BOM am Dateianfang (Editor unter Windows) soll die Datei nicht unlesbar machen.
    return { json: JSON.parse(roh.replace(/^﻿/, "")), fehler: [] };
  } catch {
    return { json: undefined, fehler: [`${was} ist kein gültiges JSON.`] };
  }
}

export function ladeOffenePunkte(pfad: string): { punkte: OffenerPunkt[]; fehler: string[] } {
  const { json, fehler } = liesJson(pfad, "Die Liste der offenen Punkte");
  if (json === undefined) return { punkte: [], fehler };
  return leseOffenePunkte(json);
}

export function ladeAenderungen(pfad: string): { versionen: AenderungsVersion[]; fehler: string[] } {
  const { json, fehler } = liesJson(pfad, "Das Änderungsprotokoll");
  if (json === undefined) return { versionen: [], fehler };
  return leseAenderungen(json);
}

// ---------- Stand "geprüft" ----------

function toStatus(row: Row): PruefStatus {
  return {
    id: row["punkt_id"] as string,
    geprueft: row["geprueft"] === 1,
    notiz: row["notiz"] as string,
    merkmal: (row["merkmal"] as string | null) ?? null,
    von: row["updated_by"] as string,
    am: row["updated_at"] as string,
  };
}

export function listPruefstatus(db: Db): PruefStatus[] {
  return db.sqlite
    .prepare("SELECT punkt_id, geprueft, notiz, merkmal, updated_by, updated_at FROM pruefstatus ORDER BY punkt_id")
    .all()
    .map(toStatus);
}

/**
 * Stand eines Punkts setzen: abhaken, wieder öffnen, Notiz ändern. Die Kennung muss es nicht
 * in der Datei geben (Punkte aus den Daten kennt nur der Browser). Fehlt `notiz`, bleibt die
 * gespeicherte. Beim Abhaken wird das Merkmal vermerkt, beim Wieder-Öffnen gelöscht.
 */
export function setPruefstatus(db: Db, body: unknown, user: string): PruefStatus {
  const e = (body ?? {}) as Partial<PruefStatusEingabe>;
  if (typeof e.id !== "string" || e.id.trim() === "") throw badRequest('Feld "id" fehlt oder ist leer.');
  if (e.id.length > PUNKT_ID_MAX) throw badRequest('Feld "id" ist zu lang.');
  if (typeof e.geprueft !== "boolean") throw badRequest('Feld "geprueft" muss true oder false sein.');
  if (e.notiz !== undefined && typeof e.notiz !== "string") throw badRequest('Feld "notiz" muss Text sein.');
  if (e.merkmal !== undefined && e.merkmal !== null && typeof e.merkmal !== "string") throw badRequest('Feld "merkmal" muss Text sein.');
  const id = e.id.trim();
  const geprueft = e.geprueft;
  const merkmal = geprueft && typeof e.merkmal === "string" ? e.merkmal.slice(0, MERKMAL_MAX) : null;

  return db.tx(() => {
    const alt = db.sqlite.prepare("SELECT notiz FROM pruefstatus WHERE punkt_id = ?").get(id);
    const notiz = (e.notiz ?? (alt?.["notiz"] as string | undefined) ?? "").trim().slice(0, NOTIZ_MAX);
    db.sqlite
      .prepare(
        `INSERT INTO pruefstatus (punkt_id, geprueft, notiz, merkmal, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (punkt_id) DO UPDATE SET
           geprueft = excluded.geprueft, notiz = excluded.notiz, merkmal = excluded.merkmal,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      )
      .run(id, geprueft ? 1 : 0, notiz, merkmal, user, now());
    const row = db.sqlite
      .prepare("SELECT punkt_id, geprueft, notiz, merkmal, updated_by, updated_at FROM pruefstatus WHERE punkt_id = ?")
      .get(id);
    return toStatus(row!);
  });
}

// ---------- Zuletzt gesehene Version je Nutzer ----------

export function gesehenVon(db: Db, user: string): string | null {
  const row = db.sqlite.prepare("SELECT version FROM aenderungen_gesehen WHERE name = ?").get(user);
  return row ? (row["version"] as string) : null;
}

export function setGesehen(db: Db, user: string, body: unknown): string {
  const version = (body as { version?: unknown } | null | undefined)?.version;
  if (typeof version !== "string" || !/^\d+(\.\d+){0,3}$/.test(version.trim()) || version.length > VERSION_MAX) {
    throw badRequest('Feld "version" fehlt oder ist keine Versionsnummer.');
  }
  const v = version.trim();
  db.sqlite
    .prepare(
      `INSERT INTO aenderungen_gesehen (name, version, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (name) DO UPDATE SET version = excluded.version, updated_at = excluded.updated_at`,
    )
    .run(user, v, now());
  return v;
}

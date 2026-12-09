import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { now, type Db } from "./db.ts";
import {
  aufbauExists,
  insertAufbauInTx,
  insertMaterialInTx,
  materialExists,
  parseAufbau,
  parseMaterial,
} from "./store/library.ts";

export interface SeedResult {
  /** Neu angelegte Materialien. */
  materialien: number;
  /** Neu angelegte Aufbauten. */
  aufbauten: number;
  /** Einträge, die schon früher eingelesen wurden oder deren id es schon gibt. */
  uebersprungen: number;
  /** Kaputte Dateien und Einträge, jeweils mit Dateiname und Grund. */
  fehler: string[];
}

const SEED_USER = "Stammdaten";

type Art = "material" | "aufbau";

function grund(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isObj(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Zerlegt den Inhalt einer Seed-Datei in Materialien und Aufbauten. */
function inhalt(json: unknown): { materialien: unknown[]; aufbauten: unknown[] } {
  if (Array.isArray(json)) return { materialien: json, aufbauten: [] };
  if (isObj(json)) {
    const m = json["materialien"] ?? [];
    const a = json["aufbauten"] ?? [];
    if (!Array.isArray(m)) throw new Error('"materialien" muss eine Liste sein.');
    if (!Array.isArray(a)) throw new Error('"aufbauten" muss eine Liste sein.');
    if (json["materialien"] === undefined && json["aufbauten"] === undefined) {
      throw new Error('Objekt ohne "materialien" und ohne "aufbauten".');
    }
    return { materialien: m, aufbauten: a };
  }
  throw new Error('Erwartet wird eine Liste von Materialien oder ein Objekt mit "materialien" und "aufbauten".');
}

/**
 * Liest die Stammdaten der Bibliothek aus einem Ordner mit *.json.
 *
 * Ein Eintrag wird nur angelegt, wenn seine id noch nie eingelesen wurde (seed_log)
 * und es sie in der Tabelle nicht schon gibt. Danach wird die id vermerkt. So werden
 * Änderungen und Löschungen der Nutzer nie überschrieben oder rückgängig gemacht,
 * neue Seed-Einträge kommen bei einem späteren Start aber dazu.
 * Kaputte Dateien oder Einträge brechen den Start nicht ab, sie stehen in `fehler`.
 */
export function importSeed(db: Db, dir: string): SeedResult {
  const result: SeedResult = { materialien: 0, aufbauten: 0, uebersprungen: 0, fehler: [] };

  let dateien: string[];
  try {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return result;
    dateien = readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith(".json"))
      // Die Verlegeregeln sind ein eigener Datensatz (store/verlegeregeln.ts), keine Materialien.
      .filter((f) => f.toLowerCase() !== "verlegeregeln.json")
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  } catch (error) {
    result.fehler.push(`${dir}: Ordner nicht lesbar – ${grund(error)}`);
    return result;
  }

  const imLog = db.sqlite.prepare("SELECT 1 FROM seed_log WHERE art = ? AND id = ?");
  const vermerken = db.sqlite.prepare(
    "INSERT INTO seed_log (art, id, datei, imported_at) VALUES (?, ?, ?, ?)",
  );

  for (const datei of dateien) {
    let teile: { materialien: unknown[]; aufbauten: unknown[] };
    try {
      const roh = readFileSync(join(dir, datei), "utf8").replace(/^﻿/, "");
      teile = inhalt(JSON.parse(roh) as unknown);
    } catch (error) {
      result.fehler.push(`${datei}: ${grund(error)}`);
      continue;
    }

    // Zählung je Datei, damit bei einem Abbruch der Transaktion nichts Falsches gemeldet wird.
    const teil: SeedResult = { materialien: 0, aufbauten: 0, uebersprungen: 0, fehler: [] };

    const einlesen = (art: Art, eintraege: unknown[]): void => {
      const was = art === "material" ? "Material" : "Aufbau";
      eintraege.forEach((eintrag, i) => {
        const stelle = `${datei}: ${was} ${i + 1}`;
        if (!isObj(eintrag)) {
          teil.fehler.push(`${stelle}: kein Objekt, übersprungen.`);
          return;
        }
        const rohId = eintrag["id"];
        const name = typeof eintrag["name"] === "string" ? ` ("${eintrag["name"]}")` : "";
        if (typeof rohId !== "string" || rohId.trim() === "") {
          teil.fehler.push(`${stelle}${name}: ohne id, übersprungen.`);
          return;
        }
        const id = rohId.trim();
        if (imLog.get(art, id)) {
          teil.uebersprungen++;
          return;
        }
        const at = now();
        const vorhanden = art === "material" ? materialExists(db, id) : aufbauExists(db, id);
        if (vorhanden) {
          // Gibt es schon (z. B. über einen Import): nicht anfassen, aber vermerken.
          vermerken.run(art, id, datei, at);
          teil.uebersprungen++;
          return;
        }
        try {
          if (art === "material") {
            insertMaterialInTx(db, parseMaterial(eintrag), "seed", SEED_USER, at);
            teil.materialien++;
          } else {
            insertAufbauInTx(db, parseAufbau(eintrag), "seed", SEED_USER, at);
            teil.aufbauten++;
          }
          vermerken.run(art, id, datei, at);
        } catch (error) {
          // Nicht vermerkt: Ist die Datei später berichtigt, wird der Eintrag nachgeholt.
          teil.fehler.push(`${stelle}${name} [${id}]: ${grund(error)}`);
        }
      });
    };

    try {
      db.tx(() => {
        einlesen("material", teile.materialien);
        einlesen("aufbau", teile.aufbauten);
      });
      result.materialien += teil.materialien;
      result.aufbauten += teil.aufbauten;
      result.uebersprungen += teil.uebersprungen;
      result.fehler.push(...teil.fehler);
    } catch (error) {
      result.fehler.push(`${datei}: nicht eingelesen – ${grund(error)}`);
    }
  }

  return result;
}

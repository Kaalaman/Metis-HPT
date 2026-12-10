import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { now, type Db } from "./db.ts";
import {
  aufbauSeedZeile,
  insertAufbauInTx,
  insertMaterialInTx,
  materialSeedZeile,
  parseAufbau,
  parseMaterial,
  seedUpdateAufbauInTx,
  seedUpdateMaterialInTx,
} from "./store/library.ts";
import { seedSchritt } from "./store/seedstand.ts";

export interface SeedResult {
  /** Neu angelegte Materialien. */
  materialien: number;
  /** Neu angelegte Aufbauten. */
  aufbauten: number;
  /** Aus einer geänderten Seed-Datei nachgezogene Einträge (Materialien und Aufbauten). */
  aktualisiert: number;
  /** Einträge, an denen nichts zu tun war oder die nicht angefasst werden dürfen. */
  uebersprungen: number;
  /**
   * Früher eingelesene Einträge, die es in der Bibliothek noch gibt, die aber in keiner
   * Seed-Datei mehr stehen. Sie bleiben bestehen und werden hier nur genannt.
   */
  entfallen: string[];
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

function leer(): SeedResult {
  return { materialien: 0, aufbauten: 0, aktualisiert: 0, uebersprungen: 0, entfallen: [], fehler: [] };
}

/**
 * Liest die Stammdaten der Bibliothek aus einem Ordner mit *.json.
 *
 * Je Eintrag (Kennung = id) gilt:
 * - Noch nie eingelesen (nicht im seed_log) und nicht vorhanden: anlegen, Kennung und
 *   Prüfsumme des Dateistandes vermerken.
 * - Noch nie eingelesen, aber schon vorhanden (z. B. über einen Import): nicht anfassen,
 *   nur die Kennung vermerken.
 * - Schon eingelesen: Der Eintrag wird aus der Datei nachgezogen, wenn er noch
 *   herkunft = 'seed' trägt und ungeändert ist (geaendert = 0) UND die Prüfsumme des
 *   Dateistandes (SHA-256 über das kanonische JSON des geprüften Eintrags) von der im
 *   seed_log vermerkten abweicht. version +1 nur, wenn sich der gespeicherte Inhalt
 *   wirklich ändert; der Eintrag bleibt danach ein ungeänderter Seed-Eintrag.
 * - Altbestand ohne vermerkte Prüfsumme (Datenbank vor Stand 4): Ungeänderte Seed-Einträge
 *   werden einmal mit dem Dateistand abgeglichen (wie oben), die Prüfsumme wird gesetzt.
 * - Vom Nutzer geänderte Einträge werden nie überschrieben, gelöschte nie wieder angelegt.
 * - Einträge, die aus den Dateien verschwinden, bleiben bestehen und stehen in `entfallen`.
 *
 * Kommt eine id mehrfach vor, gilt der erste Eintrag. Kaputte Dateien oder Einträge
 * brechen den Start nicht ab, sie stehen in `fehler`; ein bestehender Eintrag bleibt dann,
 * wie er ist.
 */
export function importSeed(db: Db, dir: string): SeedResult {
  const result = leer();

  let dateien: string[];
  try {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return result;
    dateien = readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith(".json"))
      // Verlegeregeln und Einrichtung sind eigene Datensätze (store/verlegeregeln.ts,
      // store/einrichtung.ts), keine Materialien.
      .filter((f) => f.toLowerCase() !== "verlegeregeln.json" && f.toLowerCase() !== "einrichtung.json")
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  } catch (error) {
    result.fehler.push(`${dir}: Ordner nicht lesbar – ${grund(error)}`);
    return result;
  }

  const imLog = db.sqlite.prepare("SELECT pruefsumme FROM seed_log WHERE art = ? AND id = ?");
  const vermerken = db.sqlite.prepare(
    "INSERT INTO seed_log (art, id, datei, imported_at, pruefsumme) VALUES (?, ?, ?, ?, ?)",
  );
  const summeSetzen = db.sqlite.prepare(
    "UPDATE seed_log SET pruefsumme = ?, datei = ?, imported_at = ? WHERE art = ? AND id = ?",
  );

  /** Kennungen, die in diesem Lauf schon in einer Datei standen ("art id"). */
  const gesehen = new Set<string>();
  /** Dateien, die nicht lesbar waren: Ihre Einträge gelten nicht als entfallen. */
  const kaputt = new Set<string>();

  for (const datei of dateien) {
    let teile: { materialien: unknown[]; aufbauten: unknown[] };
    try {
      const roh = readFileSync(join(dir, datei), "utf8").replace(/^﻿/, "");
      teile = inhalt(JSON.parse(roh) as unknown);
    } catch (error) {
      kaputt.add(datei);
      result.fehler.push(`${datei}: ${grund(error)}`);
      continue;
    }

    // Zählung je Datei, damit bei einem Abbruch der Transaktion nichts Falsches gemeldet wird.
    const teil = leer();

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
        const schluessel = `${art} ${id}`;
        if (gesehen.has(schluessel)) {
          // Mehrfach vorhandene id: Der erste Eintrag gilt.
          teil.uebersprungen++;
          return;
        }
        gesehen.add(schluessel);

        const log = imLog.get(art, id);
        const at = now();
        try {
          if (art === "material") {
            const e = seedSchritt(
              {
                imLog: log !== undefined,
                vermerkt: (log?.["pruefsumme"] as string | null | undefined) ?? null,
                zeile: materialSeedZeile(db, id),
              },
              () => parseMaterial(eintrag),
            );
            if (e.schritt === "anlegen") {
              insertMaterialInTx(db, e.satz!, "seed", SEED_USER, at);
              teil.materialien++;
            } else if (e.schritt === "aktualisieren") {
              if (seedUpdateMaterialInTx(db, e.satz!, SEED_USER, at)) teil.aktualisiert++;
            } else teil.uebersprungen++;
            abschluss(e.schritt, e.summe);
          } else {
            const e = seedSchritt(
              {
                imLog: log !== undefined,
                vermerkt: (log?.["pruefsumme"] as string | null | undefined) ?? null,
                zeile: aufbauSeedZeile(db, id),
              },
              () => parseAufbau(eintrag),
            );
            if (e.schritt === "anlegen") {
              insertAufbauInTx(db, e.satz!, "seed", SEED_USER, at);
              teil.aufbauten++;
            } else if (e.schritt === "aktualisieren") {
              if (seedUpdateAufbauInTx(db, e.satz!, SEED_USER, at)) teil.aktualisiert++;
            } else teil.uebersprungen++;
            abschluss(e.schritt, e.summe);
          }
        } catch (error) {
          // Neuer Eintrag: nicht vermerkt, wird nach der Berichtigung nachgeholt.
          // Bestehender Eintrag: bleibt, wie er ist, bis die Datei berichtigt ist.
          teil.fehler.push(`${stelle}${name} [${id}]: ${grund(error)}`);
        }

        function abschluss(schritt: string, summe: string | undefined): void {
          if (schritt === "anlegen") vermerken.run(art, id, datei, at, summe ?? null);
          else if (schritt === "vermerken") vermerken.run(art, id, datei, at, null);
          else if (schritt === "aktualisieren" || schritt === "pruefsumme") {
            summeSetzen.run(summe ?? null, datei, at, art, id);
          }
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
      result.aktualisiert += teil.aktualisiert;
      result.uebersprungen += teil.uebersprungen;
      result.fehler.push(...teil.fehler);
    } catch (error) {
      result.fehler.push(`${datei}: nicht eingelesen – ${grund(error)}`);
    }
  }

  // Früher eingelesen, noch vorhanden, aber in keiner Datei mehr: bleibt bestehen, wird genannt.
  try {
    const zeilen = db.sqlite.prepare("SELECT art, id, datei FROM seed_log ORDER BY art DESC, id").all();
    for (const z of zeilen) {
      const art = z["art"] as Art;
      const id = z["id"] as string;
      const datei = z["datei"] as string;
      if (gesehen.has(`${art} ${id}`) || kaputt.has(datei)) continue;
      const vorhanden = art === "material" ? materialSeedZeile(db, id) : aufbauSeedZeile(db, id);
      if (!vorhanden) continue;
      result.entfallen.push(`${art === "material" ? "Material" : "Aufbau"} [${id}] (zuletzt in ${datei})`);
    }
  } catch (error) {
    result.fehler.push(`Seed-Log nicht lesbar – ${grund(error)}`);
  }

  return result;
}

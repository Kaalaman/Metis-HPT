import type { LibraryImportResult } from "../../../shared/api.ts";
import { newId } from "../../../shared/id.ts";
import {
  FLAECHENARTEN,
  LEITUNG_QUERSCHNITTE,
  MATERIAL_HAUPTFELDER,
  VERLEGEARTEN,
  WAERMESTROMRICHTUNGEN,
  ZUSATZFELDER,
  type Aufbau,
  type AufbauRecord,
  type Flaechenart,
  type Leitungsmass,
  type LibraryExport,
  type Material,
  type MaterialFormat,
  type MaterialQuelle,
  type MaterialRecord,
  type MaterialVerarbeitung,
  type Schicht,
  type SchichtZweitmaterial,
  type Verlegeart,
  type Verwaltung,
  type Waermestromrichtung,
} from "../../../shared/library.ts";
import type { Verlegeregel } from "../../../shared/verlegeregeln.ts";
import { badRequest, conflict, HttpError, notFound } from "../context.ts";
import { now, type Db } from "../db.ts";
// Gegenseitiger Import (verlegeregeln.ts nutzt materialExists von hier): unkritisch, weil beide
// Seiten die Funktionen erst beim Aufruf benutzen, nicht beim Laden des Moduls.
import { exportVerlegeregeln, importVerlegeregelnInTx, parseVerlegeregelnImport } from "./verlegeregeln.ts";
import { exportEinrichtung, importEinrichtungInTx, parseEinrichtungImport } from "./einrichtung.ts";
import type { Einrichtung } from "../../../shared/einrichtung.ts";

/**
 * Materialbibliothek: Datenzugriff und strenge Prüfung eingehender Daten.
 * Grundsatz: Was fehlt, bleibt null. Es wird nichts geschätzt und nichts aufgefüllt.
 */

export type Herkunft = Verwaltung["herkunft"];
export type ImportModus = "neu" | "alle";

type Obj = Record<string, unknown>;

const MAX_ID = 100;
const MAX_NAME = 200;
const MAX_TEXT = 4000;
const MAX_URL = 2000;
const VERBAENDE = ["kreuz", "halb", "drittel"] as const;

const HAUPTFELDER: ReadonlySet<string> = new Set(MATERIAL_HAUPTFELDER);
const BEKANNTE_ZUSATZFELDER: ReadonlySet<string> = new Set(ZUSATZFELDER.map((z) => z.feld));
/** Schlüssel, die nie als Zusatzfeld übernommen werden. */
const GESPERRTE_FELDER: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "herkunft",
  "geaendert",
  "version",
  "geaendertVon",
  "geaendertAm",
]);

// ---------------------------------------------------------------------------
// Prüfung und Normalisierung
// ---------------------------------------------------------------------------

function isObj(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fehlt(value: unknown): value is null | undefined {
  return value === undefined || value === null;
}

/** Zahl ≥ 0 oder null. Text wie "12" wird nicht umgedeutet, sondern abgelehnt. */
function zahl(value: unknown, feld: string): number | null {
  if (fehlt(value)) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw badRequest(`Feld "${feld}" muss eine Zahl oder leer sein.`);
  }
  if (value < 0) throw badRequest(`Feld "${feld}" darf nicht negativ sein.`);
  return value;
}

/** Text oder null; leerer Text wird null. */
function text(value: unknown, feld: string, max: number): string | null {
  if (fehlt(value)) return null;
  if (typeof value !== "string") throw badRequest(`Feld "${feld}" muss Text oder leer sein.`);
  const t = value.trim();
  if (t.length > max) throw badRequest(`Feld "${feld}" ist zu lang (höchstens ${max} Zeichen).`);
  return t === "" ? null : t;
}

function objekt(value: unknown, feld: string): Obj | null {
  if (fehlt(value)) return null;
  if (!isObj(value)) throw badRequest(`Feld "${feld}" muss ein Objekt oder leer sein.`);
  return value;
}

function kennung(value: unknown, feld: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw badRequest(`Feld "${feld}" fehlt oder ist leer.`);
  }
  const id = value.trim();
  if (id.length > MAX_ID) throw badRequest(`Feld "${feld}" ist zu lang (höchstens ${MAX_ID} Zeichen).`);
  return id;
}

function pflichtName(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw badRequest('Feld "name" fehlt oder ist leer.');
  }
  const name = value.trim();
  if (name.length > MAX_NAME) {
    throw badRequest(`Feld "name" ist zu lang (höchstens ${MAX_NAME} Zeichen).`);
  }
  return name;
}

function parseFormat(value: unknown): MaterialFormat | null {
  const o = objekt(value, "format");
  if (!o) return null;
  const roh = o["dicken_mm"];
  let dicken_mm: number[] = [];
  if (!fehlt(roh)) {
    if (!Array.isArray(roh)) throw badRequest('Feld "format.dicken_mm" muss eine Liste von Zahlen sein.');
    dicken_mm = roh.map((d, i) => {
      const z = zahl(d, `format.dicken_mm[${i}]`);
      if (z === null) throw badRequest(`Feld "format.dicken_mm[${i}]" muss eine Zahl sein.`);
      return z;
    });
  }
  return { l_mm: zahl(o["l_mm"], "format.l_mm"), b_mm: zahl(o["b_mm"], "format.b_mm"), dicken_mm };
}

function parseQuellen(value: unknown): MaterialQuelle[] {
  if (fehlt(value)) return [];
  if (!Array.isArray(value)) throw badRequest('Feld "quellen" muss eine Liste sein.');
  return value.map((q, i) => {
    const feld = `quellen[${i}]`;
    if (!isObj(q)) throw badRequest(`Feld "${feld}" muss ein Objekt sein.`);
    const roh = q["felder"];
    let felder: string[] = [];
    if (!fehlt(roh)) {
      if (!Array.isArray(roh) || roh.some((f) => typeof f !== "string")) {
        throw badRequest(`Feld "${feld}.felder" muss eine Liste von Feldnamen sein.`);
      }
      felder = (roh as string[]).map((f) => f.trim()).filter((f) => f !== "");
    }
    const url = text(q["url"], `${feld}.url`, MAX_URL) ?? "";
    const titel = text(q["titel"], `${feld}.titel`, MAX_NAME * 2) ?? "";
    if (url === "" && titel === "") {
      throw badRequest(`Feld "${feld}" braucht eine Adresse (url) oder einen Titel.`);
    }
    return { felder, url, titel };
  });
}

function parseVerarbeitung(value: unknown): MaterialVerarbeitung | null {
  const o = objekt(value, "verarbeitung");
  if (!o) return null;
  const v = o["verband"];
  let verband: MaterialVerarbeitung["verband"] = null;
  if (!fehlt(v)) {
    if (typeof v !== "string" || !(VERBAENDE as readonly string[]).includes(v)) {
      throw badRequest(`Feld "verarbeitung.verband" muss einer von ${VERBAENDE.join(", ")} oder leer sein.`);
    }
    verband = v as (typeof VERBAENDE)[number];
  }
  return {
    verband,
    fuge_mm: zahl(o["fuge_mm"], "verarbeitung.fuge_mm"),
    achsabstand_mm: zahl(o["achsabstand_mm"], "verarbeitung.achsabstand_mm"),
    querschnitt_b_mm: zahl(o["querschnitt_b_mm"], "verarbeitung.querschnitt_b_mm"),
    querschnitt_h_mm: zahl(o["querschnitt_h_mm"], "verarbeitung.querschnitt_h_mm"),
    verdichtung_prozent: zahl(o["verdichtung_prozent"], "verarbeitung.verdichtung_prozent"),
    verschnitt_prozent: zahl(o["verschnitt_prozent"], "verarbeitung.verschnitt_prozent"),
  };
}

/**
 * Leitungsmaß eines Rohrs, Kabels oder Kanals. Mit Querschnitt Pflicht; die Maße dürfen
 * fehlen (dann zeigt die Installation die Leitung ohne echte Größe), sind sie da, müssen
 * sie größer 0 sein. Maße, die zum Querschnitt nicht gehören, werden verworfen.
 */
function parseLeitungsmass(value: unknown): Leitungsmass | null {
  const o = objekt(value, "leitungsmass");
  if (!o) return null;
  const q = o["querschnitt"];
  if (typeof q !== "string" || !(LEITUNG_QUERSCHNITTE as readonly string[]).includes(q)) {
    throw badRequest(`Feld "leitungsmass.querschnitt" muss einer von ${LEITUNG_QUERSCHNITTE.join(", ")} sein.`);
  }
  const mass = (feld: string): number | null => {
    const z = zahl(o[feld], `leitungsmass.${feld}`);
    if (z === 0) throw badRequest(`Feld "leitungsmass.${feld}" muss größer 0 oder leer sein.`);
    return z;
  };
  const daemmung_mm = zahl(o["daemmung_mm"], "leitungsmass.daemmung_mm");
  if (q === "rund") return { querschnitt: "rund", d_aussen_mm: mass("d_aussen_mm"), daemmung_mm };
  return { querschnitt: q as Leitungsmass["querschnitt"], b_mm: mass("b_mm"), h_mm: mass("h_mm"), daemmung_mm };
}

export interface ParseOptions {
  /** Diese Kennung gilt statt der im Eingang (z. B. aus dem Pfad bei PUT). */
  id?: string;
  /** Fehlt die Kennung im Eingang, wird eine neue vergeben (Anlegen über die Oberfläche). */
  neueId?: boolean;
}

function parseId(o: Obj, opts: ParseOptions | undefined): string {
  if (opts?.id !== undefined) return kennung(opts.id, "id");
  if (opts?.neueId && (fehlt(o["id"]) || o["id"] === "")) return newId();
  return kennung(o["id"], "id");
}

/**
 * Prüft ein Material und bringt es in die feste Form von `Material`.
 * Fehlende Felder werden null (quellen = [], format.dicken_mm = []). Ungültige Werte
 * führen zu einem Fehler (400) mit Feldname.
 * Alles, was nicht zu den Hauptfeldern gehört, wird als Zusatzfeld verlustfrei
 * übernommen; die bekannten Zusatzfelder (ZUSATZFELDER) werden dabei geprüft.
 * Es wird nichts abgeleitet: Liegt z. B. nur rohdichte_min/max vor, bleibt
 * rohdichte_kg_m3 null.
 */
export function parseMaterial(input: unknown, opts?: ParseOptions): Material {
  if (!isObj(input)) throw badRequest("Material muss ein Objekt sein.");
  const id = parseId(input, opts);
  const name = pflichtName(input["name"]);
  const kategorie = text(input["kategorie"], "kategorie", MAX_NAME) ?? "Sonstiges";

  const mu_min = zahl(input["mu_min"], "mu_min");
  const mu_max = zahl(input["mu_max"], "mu_max");
  if (mu_min !== null && mu_max !== null && mu_min > mu_max) {
    throw badRequest('Feld "mu_min" darf nicht größer sein als "mu_max".');
  }

  let verlegeart: Verlegeart | null = null;
  const va = input["verlegeart"];
  if (!fehlt(va)) {
    if (typeof va !== "string" || !(VERLEGEARTEN as readonly string[]).includes(va)) {
      throw badRequest(`Feld "verlegeart" muss einer von ${VERLEGEARTEN.join(", ")} oder leer sein.`);
    }
    verlegeart = va as Verlegeart;
  }

  const erg = objekt(input["ergiebigkeit"], "ergiebigkeit");
  const preis = objekt(input["preis"], "preis");

  let ergiebigkeit: Material["ergiebigkeit"] = null;
  if (erg) {
    ergiebigkeit = {
      wert: zahl(erg["wert"], "ergiebigkeit.wert"),
      einheit: text(erg["einheit"], "ergiebigkeit.einheit", MAX_NAME),
    };
    // min/max nur, wenn die Datei sie mitbringt.
    if (erg["min"] !== undefined) ergiebigkeit.min = zahl(erg["min"], "ergiebigkeit.min");
    if (erg["max"] !== undefined) ergiebigkeit.max = zahl(erg["max"], "ergiebigkeit.max");
  }

  const material: Material = {
    id,
    name,
    kategorie,
    bereich: text(input["bereich"], "bereich", MAX_NAME),
    hersteller: text(input["hersteller"], "hersteller", MAX_NAME),
    rohdichte_kg_m3: zahl(input["rohdichte_kg_m3"], "rohdichte_kg_m3"),
    lambda_w_mk: zahl(input["lambda_w_mk"], "lambda_w_mk"),
    mu_min,
    mu_max,
    sd_m: zahl(input["sd_m"], "sd_m"),
    sd_max_m: zahl(input["sd_max_m"], "sd_max_m"),
    c_j_kgk: zahl(input["c_j_kgk"], "c_j_kgk"),
    verlegeart,
    format: parseFormat(input["format"]),
    ergiebigkeit,
    preis: preis
      ? {
          wert: zahl(preis["wert"], "preis.wert"),
          einheit: text(preis["einheit"], "preis.einheit", MAX_NAME),
          stand: text(preis["stand"], "preis.stand", MAX_NAME),
          quelle_url: text(preis["quelle_url"], "preis.quelle_url", MAX_URL),
        }
      : null,
    quellen: parseQuellen(input["quellen"]),
    hinweis: text(input["hinweis"], "hinweis", MAX_TEXT),
    verarbeitung: parseVerarbeitung(input["verarbeitung"]),
  };
  // Nur bei Leitungen vorhanden; andere Materialien behalten ihre bisherige Form.
  const leitungsmass = parseLeitungsmass(input["leitungsmass"]);
  if (leitungsmass) material.leitungsmass = leitungsmass;

  // Zusatzfelder: unverändert übernehmen, bekannte dabei prüfen.
  for (const [feld, wert] of Object.entries(input)) {
    if (HAUPTFELDER.has(feld) || GESPERRTE_FELDER.has(feld) || wert === undefined) continue;
    if (feld === "dampfdicht") {
      if (wert !== null && typeof wert !== "boolean") {
        throw badRequest('Feld "dampfdicht" muss ja/nein (true/false) oder leer sein.');
      }
      material[feld] = wert;
    } else if (BEKANNTE_ZUSATZFELDER.has(feld)) {
      if (isObj(wert)) {
        // Wert hängt von der Dicke ab, z. B. { "20": 40, "30": 30 } (Dicke in mm → Wert).
        const jeDicke: Record<string, number | null> = {};
        for (const [dicke, w] of Object.entries(wert)) {
          if (!/^\d+(\.\d+)?$/.test(dicke)) {
            throw badRequest(`Feld "${feld}": "${dicke}" ist keine Dicke in mm.`);
          }
          jeDicke[dicke] = zahl(w, `${feld}.${dicke}`);
        }
        material[feld] = jeDicke;
      } else {
        material[feld] = zahl(wert, feld);
      }
    } else {
      material[feld] = wert;
    }
  }
  return material;
}

/**
 * Prüft einen Aufbau. Schichten dürfen auf Materialien zeigen, die es (noch) nicht
 * gibt – das wird hier nicht abgelehnt.
 * Die Angaben zur Bauphysik (waermestrom, rsi_m2k_w, rse_m2k_w; je Schicht lambda_w_mk,
 * ohne_waermewiderstand, zweites) und das Kennzeichen installationsebene je Schicht sind optional: Fehlen sie oder sind sie leer (null),
 * stehen sie nicht im Ergebnis.
 */
export function parseAufbau(input: unknown, opts?: ParseOptions): Aufbau {
  if (!isObj(input)) throw badRequest("Aufbau muss ein Objekt sein.");
  const id = parseId(input, opts);
  const name = pflichtName(input["name"]);

  const fa = input["flaechenart"];
  if (typeof fa !== "string" || !(FLAECHENARTEN as readonly string[]).includes(fa)) {
    throw badRequest(`Feld "flaechenart" muss einer von ${FLAECHENARTEN.join(", ")} sein.`);
  }

  const roh = input["schichten"];
  if (!Array.isArray(roh)) throw badRequest('Feld "schichten" muss eine Liste sein.');
  const schichten: Schicht[] = roh.map((s, i) => {
    const feld = `schichten[${i}]`;
    if (!isObj(s)) throw badRequest(`Feld "${feld}" muss ein Objekt sein.`);
    const materialId = kennung(s["materialId"], `${feld}.materialId`);
    const d = s["dicke_mm"];
    if (typeof d !== "number" || !Number.isFinite(d) || d <= 0) {
      throw badRequest(`Feld "${feld}.dicke_mm" muss eine Zahl größer 0 sein.`);
    }
    const schicht: Schicht = { materialId, dicke_mm: d };
    // Angaben zur Bauphysik: nur übernehmen, wenn vorhanden – ein Satz ohne sie bleibt
    // Zeichen für Zeichen wie bisher (wichtig für die Prüfsummen der Seed-Dateien).
    const lambda = positiv(s["lambda_w_mk"], `${feld}.lambda_w_mk`);
    if (lambda !== null) schicht.lambda_w_mk = lambda;
    const ohne = s["ohne_waermewiderstand"];
    if (!fehlt(ohne)) {
      if (typeof ohne !== "boolean") {
        throw badRequest(`Feld "${feld}.ohne_waermewiderstand" muss ja/nein (true/false) oder leer sein.`);
      }
      if (ohne) schicht.ohne_waermewiderstand = true;
    }
    const zweites = parseZweites(s["zweites"], `${feld}.zweites`);
    if (zweites) schicht.zweites = zweites;
    const inst = s["installationsebene"];
    if (!fehlt(inst)) {
      if (typeof inst !== "boolean") {
        throw badRequest(`Feld "${feld}.installationsebene" muss ja/nein (true/false) oder leer sein.`);
      }
      if (inst) schicht.installationsebene = true;
    }
    return schicht;
  });

  const aufbau: Aufbau = {
    id,
    name,
    flaechenart: fa as Flaechenart,
    schichten,
    hinweis: text(input["hinweis"], "hinweis", MAX_TEXT),
  };
  const ws = input["waermestrom"];
  if (!fehlt(ws)) {
    if (typeof ws !== "string" || !(WAERMESTROMRICHTUNGEN as readonly string[]).includes(ws)) {
      throw badRequest(`Feld "waermestrom" muss einer von ${WAERMESTROMRICHTUNGEN.join(", ")} oder leer sein.`);
    }
    aufbau.waermestrom = ws as Waermestromrichtung;
  }
  const rsi = zahl(input["rsi_m2k_w"], "rsi_m2k_w");
  if (rsi !== null) aufbau.rsi_m2k_w = rsi;
  const rse = zahl(input["rse_m2k_w"], "rse_m2k_w");
  if (rse !== null) aufbau.rse_m2k_w = rse;
  return aufbau;
}

/** Zahl größer 0 oder null. */
function positiv(value: unknown, feld: string): number | null {
  const z = zahl(value, feld);
  if (z !== null && !(z > 0)) throw badRequest(`Feld "${feld}" muss größer 0 oder leer sein.`);
  return z;
}

/** Zweites Material einer inhomogenen Schicht; null, wenn keines angegeben ist. */
function parseZweites(value: unknown, feld: string): SchichtZweitmaterial | null {
  const o = objekt(value, feld);
  if (!o) return null;
  const zweites: SchichtZweitmaterial = { materialId: kennung(o["materialId"], `${feld}.materialId`) };
  const anteil = positiv(o["anteil_prozent"], `${feld}.anteil_prozent`);
  if (anteil !== null) {
    if (!(anteil < 100)) throw badRequest(`Feld "${feld}.anteil_prozent" muss kleiner als 100 sein.`);
    zweites.anteil_prozent = anteil;
  }
  const breite = positiv(o["breite_mm"], `${feld}.breite_mm`);
  if (breite !== null) zweites.breite_mm = breite;
  const achse = positiv(o["achsabstand_mm"], `${feld}.achsabstand_mm`);
  if (achse !== null) zweites.achsabstand_mm = achse;
  if (breite !== null && achse !== null && !(breite < achse)) {
    throw badRequest(`Feld "${feld}.breite_mm" muss kleiner sein als "${feld}.achsabstand_mm".`);
  }
  const lambda = positiv(o["lambda_w_mk"], `${feld}.lambda_w_mk`);
  if (lambda !== null) zweites.lambda_w_mk = lambda;
  return zweites;
}

// ---------------------------------------------------------------------------
// Zeilen ↔ Datensätze
// ---------------------------------------------------------------------------

const SPALTEN = "id, data, herkunft, geaendert, version, updated_by, updated_at";

function verwaltung(row: Record<string, unknown>): Verwaltung {
  return {
    herkunft: row["herkunft"] as Herkunft,
    geaendert: Number(row["geaendert"]) !== 0,
    version: Number(row["version"]),
    geaendertVon: row["updated_by"] as string,
    geaendertAm: row["updated_at"] as string,
  };
}

function toMaterialRecord(row: Record<string, unknown>): MaterialRecord {
  const m = JSON.parse(row["data"] as string) as Material;
  return { ...m, id: row["id"] as string, ...verwaltung(row) };
}

function toAufbauRecord(row: Record<string, unknown>): AufbauRecord {
  const a = JSON.parse(row["data"] as string) as Aufbau;
  return { ...a, id: row["id"] as string, ...verwaltung(row) };
}

function ohneVerwaltung(record: MaterialRecord): Material;
function ohneVerwaltung(record: AufbauRecord): Aufbau;
function ohneVerwaltung(record: MaterialRecord | AufbauRecord): Material | Aufbau {
  const { herkunft: _h, geaendert: _g, version: _v, geaendertVon: _von, geaendertAm: _am, ...rest } = record;
  return rest as Material | Aufbau;
}

// ---------------------------------------------------------------------------
// Materialien
// ---------------------------------------------------------------------------

export function listMaterials(db: Db): MaterialRecord[] {
  return db.sqlite
    .prepare(
      `SELECT ${SPALTEN} FROM materials ORDER BY kategorie COLLATE NOCASE, name COLLATE NOCASE, id`,
    )
    .all()
    .map(toMaterialRecord);
}

export function findMaterial(db: Db, id: string): MaterialRecord | undefined {
  const row = db.sqlite.prepare(`SELECT ${SPALTEN} FROM materials WHERE id = ?`).get(id);
  return row ? toMaterialRecord(row) : undefined;
}

/** Wie findMaterial, aber mit 404-Fehler, wenn es das Material nicht gibt. */
export function getMaterial(db: Db, id: string): MaterialRecord {
  const m = findMaterial(db, id);
  if (!m) throw notFound("Das Material");
  return m;
}

export function materialExists(db: Db, id: string): boolean {
  return db.sqlite.prepare("SELECT 1 FROM materials WHERE id = ?").get(id) !== undefined;
}

/** Legt eine Zeile an. Ohne eigene Transaktion und ohne Prüfung, ob es die id schon gibt. */
export function insertMaterialInTx(
  db: Db,
  material: Material,
  herkunft: Herkunft,
  user: string,
  at: string = now(),
): void {
  db.sqlite
    .prepare(
      `INSERT INTO materials (id, name, kategorie, data, herkunft, geaendert, version, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?)`,
    )
    .run(material.id, material.name, material.kategorie, JSON.stringify(material), herkunft, user, at);
}

function updateMaterialInTx(db: Db, material: Material, user: string, at: string): void {
  db.sqlite
    .prepare(
      `UPDATE materials SET name = ?, kategorie = ?, data = ?, version = version + 1,
         geaendert = CASE WHEN herkunft = 'seed' THEN 1 ELSE geaendert END,
         updated_by = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(material.name, material.kategorie, JSON.stringify(material), user, at, material.id);
}

/** Rohzustand einer Zeile für den Seed-Abgleich (seed.ts). */
export interface SeedZeile {
  data: string;
  herkunft: Herkunft;
  geaendert: boolean;
}

function seedZeile(db: Db, tabelle: "materials" | "assemblies", id: string): SeedZeile | undefined {
  const row = db.sqlite.prepare(`SELECT data, herkunft, geaendert FROM ${tabelle} WHERE id = ?`).get(id);
  if (!row) return undefined;
  return {
    data: row["data"] as string,
    herkunft: row["herkunft"] as Herkunft,
    geaendert: Number(row["geaendert"]) !== 0,
  };
}

export function materialSeedZeile(db: Db, id: string): SeedZeile | undefined {
  return seedZeile(db, "materials", id);
}

export function aufbauSeedZeile(db: Db, id: string): SeedZeile | undefined {
  return seedZeile(db, "assemblies", id);
}

/**
 * Zieht ein Material aus der Seed-Datei nach: version +1, der Satz bleibt ein ungeänderter
 * Seed-Eintrag. Wirkt nur auf Zeilen mit herkunft = 'seed' und geaendert = 0; liefert, ob
 * eine Zeile geschrieben wurde. Ohne eigene Transaktion.
 */
export function seedUpdateMaterialInTx(db: Db, material: Material, user: string, at: string): boolean {
  const r = db.sqlite
    .prepare(
      `UPDATE materials SET name = ?, kategorie = ?, data = ?, version = version + 1,
         updated_by = ?, updated_at = ?
       WHERE id = ? AND herkunft = 'seed' AND geaendert = 0`,
    )
    .run(material.name, material.kategorie, JSON.stringify(material), user, at, material.id);
  return Number(r.changes) > 0;
}

/** Wie seedUpdateMaterialInTx, für einen Aufbau. */
export function seedUpdateAufbauInTx(db: Db, aufbau: Aufbau, user: string, at: string): boolean {
  const r = db.sqlite
    .prepare(
      `UPDATE assemblies SET name = ?, flaechenart = ?, data = ?, version = version + 1,
         updated_by = ?, updated_at = ?
       WHERE id = ? AND herkunft = 'seed' AND geaendert = 0`,
    )
    .run(aufbau.name, aufbau.flaechenart, JSON.stringify(aufbau), user, at, aufbau.id);
  return Number(r.changes) > 0;
}

/** Legt ein Material an. Fehlt die id, wird eine neue vergeben; gibt es sie schon: 409. */
export function createMaterial(db: Db, input: unknown, user: string): MaterialRecord {
  const material = parseMaterial(input, { neueId: true });
  return db.tx(() => {
    if (materialExists(db, material.id)) {
      throw conflict(`Ein Material mit der Kennung "${material.id}" gibt es schon.`);
    }
    insertMaterialInTx(db, material, "nutzer", user);
    return getMaterial(db, material.id);
  });
}

/** Ersetzt ein Material vollständig. version +1; ein Seed-Eintrag gilt danach als geändert. */
export function updateMaterial(db: Db, id: string, input: unknown, user: string): MaterialRecord {
  const material = parseMaterial(input, { id });
  return db.tx(() => {
    if (!materialExists(db, material.id)) throw notFound("Das Material");
    updateMaterialInTx(db, material, user, now());
    return getMaterial(db, material.id);
  });
}

export function duplicateMaterial(db: Db, id: string, user: string): MaterialRecord {
  return db.tx(() => {
    const vorlage = ohneVerwaltung(getMaterial(db, id));
    const kopie: Material = { ...vorlage, id: newId(), name: kopieName(vorlage.name) };
    insertMaterialInTx(db, kopie, "nutzer", user);
    return getMaterial(db, kopie.id);
  });
}

/** Namen der Aufbauten, in denen das Material als Schicht vorkommt. */
export function aufbautenMitMaterial(db: Db, materialId: string): string[] {
  return listAufbauten(db)
    .filter((a) => a.schichten.some((s) => s.materialId === materialId))
    .map((a) => a.name);
}

/** Löscht ein Material. 409, solange es in einem Aufbau als Schicht vorkommt. */
export function deleteMaterial(db: Db, id: string): void {
  db.tx(() => {
    const material = getMaterial(db, id);
    const verwendet = aufbautenMitMaterial(db, id);
    if (verwendet.length > 0) {
      const liste = verwendet.map((n) => `"${n}"`).join(", ");
      throw conflict(
        verwendet.length === 1
          ? `Das Material "${material.name}" wird noch im Aufbau ${liste} verwendet und kann deshalb nicht gelöscht werden.`
          : `Das Material "${material.name}" wird noch in den Aufbauten ${liste} verwendet und kann deshalb nicht gelöscht werden.`,
      );
    }
    db.sqlite.prepare("DELETE FROM materials WHERE id = ?").run(id);
  });
}

function kopieName(name: string): string {
  return `${name} (Kopie)`.slice(0, MAX_NAME);
}

// ---------------------------------------------------------------------------
// Aufbauten
// ---------------------------------------------------------------------------

export function listAufbauten(db: Db): AufbauRecord[] {
  return db.sqlite
    .prepare(`SELECT ${SPALTEN} FROM assemblies ORDER BY flaechenart, name COLLATE NOCASE, id`)
    .all()
    .map(toAufbauRecord);
}

export function findAufbau(db: Db, id: string): AufbauRecord | undefined {
  const row = db.sqlite.prepare(`SELECT ${SPALTEN} FROM assemblies WHERE id = ?`).get(id);
  return row ? toAufbauRecord(row) : undefined;
}

export function getAufbau(db: Db, id: string): AufbauRecord {
  const a = findAufbau(db, id);
  if (!a) throw notFound("Den Aufbau");
  return a;
}

export function aufbauExists(db: Db, id: string): boolean {
  return db.sqlite.prepare("SELECT 1 FROM assemblies WHERE id = ?").get(id) !== undefined;
}

/** Legt eine Zeile an. Ohne eigene Transaktion und ohne Prüfung, ob es die id schon gibt. */
export function insertAufbauInTx(
  db: Db,
  aufbau: Aufbau,
  herkunft: Herkunft,
  user: string,
  at: string = now(),
): void {
  db.sqlite
    .prepare(
      `INSERT INTO assemblies (id, name, flaechenart, data, herkunft, geaendert, version, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?)`,
    )
    .run(aufbau.id, aufbau.name, aufbau.flaechenart, JSON.stringify(aufbau), herkunft, user, at);
}

function updateAufbauInTx(db: Db, aufbau: Aufbau, user: string, at: string): void {
  db.sqlite
    .prepare(
      `UPDATE assemblies SET name = ?, flaechenart = ?, data = ?, version = version + 1,
         geaendert = CASE WHEN herkunft = 'seed' THEN 1 ELSE geaendert END,
         updated_by = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(aufbau.name, aufbau.flaechenart, JSON.stringify(aufbau), user, at, aufbau.id);
}

export function createAufbau(db: Db, input: unknown, user: string): AufbauRecord {
  const aufbau = parseAufbau(input, { neueId: true });
  return db.tx(() => {
    if (aufbauExists(db, aufbau.id)) {
      throw conflict(`Einen Aufbau mit der Kennung "${aufbau.id}" gibt es schon.`);
    }
    insertAufbauInTx(db, aufbau, "nutzer", user);
    return getAufbau(db, aufbau.id);
  });
}

export function updateAufbau(db: Db, id: string, input: unknown, user: string): AufbauRecord {
  const aufbau = parseAufbau(input, { id });
  return db.tx(() => {
    if (!aufbauExists(db, aufbau.id)) throw notFound("Den Aufbau");
    updateAufbauInTx(db, aufbau, user, now());
    return getAufbau(db, aufbau.id);
  });
}

export function duplicateAufbau(db: Db, id: string, user: string): AufbauRecord {
  return db.tx(() => {
    const vorlage = ohneVerwaltung(getAufbau(db, id));
    const kopie: Aufbau = { ...vorlage, id: newId(), name: kopieName(vorlage.name) };
    insertAufbauInTx(db, kopie, "nutzer", user);
    return getAufbau(db, kopie.id);
  });
}

export function deleteAufbau(db: Db, id: string): void {
  db.tx(() => {
    if (!aufbauExists(db, id)) throw notFound("Den Aufbau");
    db.sqlite.prepare("DELETE FROM assemblies WHERE id = ?").run(id);
  });
}

// ---------------------------------------------------------------------------
// Export und Import
// ---------------------------------------------------------------------------

/** Ganze Bibliothek ohne Verwaltungsfelder, samt Verlegeregeln und Einrichtung. */
export function exportLibrary(db: Db): LibraryExport & { verlegeregeln: Verlegeregel[]; einrichtung: Einrichtung[] } {
  return {
    format: "metis-hpt",
    art: "bibliothek",
    version: 1,
    exportiertAm: now(),
    materialien: listMaterials(db).map((m) => ohneVerwaltung(m)),
    aufbauten: listAufbauten(db).map((a) => ohneVerwaltung(a)),
    verlegeregeln: exportVerlegeregeln(db),
    einrichtung: exportEinrichtung(db),
  };
}

export function parseImportModus(value: unknown): ImportModus {
  if (value === undefined || value === null || value === "") return "neu";
  if (value === "neu" || value === "alle") return value;
  throw badRequest('Der Modus muss "neu" oder "alle" sein.');
}

function liste(value: unknown, feld: string): unknown[] {
  if (fehlt(value)) return [];
  if (!Array.isArray(value)) throw badRequest(`Feld "${feld}" muss eine Liste sein.`);
  return value;
}

/** Prüft alle Einträge einer Liste; Fehler nennen Stelle und Name des Eintrags. */
function parseListe<T extends { id: string }>(
  roh: unknown[],
  was: string,
  parse: (input: unknown) => T,
): T[] {
  const gesehen = new Set<string>();
  return roh.map((eintrag, i) => {
    let wert: T;
    try {
      wert = parse(eintrag);
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      const name = isObj(eintrag) && typeof eintrag["name"] === "string" ? ` ("${eintrag["name"]}")` : "";
      throw badRequest(`${was} ${i + 1}${name}: ${error.message}`);
    }
    if (gesehen.has(wert.id)) {
      throw badRequest(`${was} ${i + 1}: Die Kennung "${wert.id}" kommt in der Datei mehrfach vor.`);
    }
    gesehen.add(wert.id);
    return wert;
  });
}

/**
 * Übernimmt Materialien und Aufbauten. Erst wird alles geprüft, dann geschrieben.
 * Ohne eigene Transaktion – innerhalb von db.tx() aufrufen (z. B. beim Projekt-Import).
 *   neu  = nur Einträge mit unbekannter id anlegen
 *   alle = zusätzlich vorhandene Einträge mit gleicher id überschreiben
 */
export function importEntriesInTx(
  db: Db,
  eingang: { materialien?: unknown; aufbauten?: unknown },
  modus: ImportModus,
  user: string,
): LibraryImportResult {
  const materialien = parseListe(liste(eingang.materialien, "materialien"), "Material", (m) =>
    parseMaterial(m),
  );
  const aufbauten = parseListe(liste(eingang.aufbauten, "aufbauten"), "Aufbau", (a) =>
    parseAufbau(a),
  );

  const result: LibraryImportResult = {
    materialienNeu: 0,
    materialienErsetzt: 0,
    materialienUebersprungen: 0,
    aufbautenNeu: 0,
    aufbautenErsetzt: 0,
    aufbautenUebersprungen: 0,
  };
  const at = now();
  for (const m of materialien) {
    if (!materialExists(db, m.id)) {
      insertMaterialInTx(db, m, "nutzer", user, at);
      result.materialienNeu++;
    } else if (modus === "alle") {
      updateMaterialInTx(db, m, user, at);
      result.materialienErsetzt++;
    } else result.materialienUebersprungen++;
  }
  for (const a of aufbauten) {
    if (!aufbauExists(db, a.id)) {
      insertAufbauInTx(db, a, "nutzer", user, at);
      result.aufbautenNeu++;
    } else if (modus === "alle") {
      updateAufbauInTx(db, a, user, at);
      result.aufbautenErsetzt++;
    } else result.aufbautenUebersprungen++;
  }
  return result;
}

/**
 * Liest eine Bibliotheksdatei (LibraryExport, mit oder ohne Liste "verlegeregeln") ein.
 * Alles oder nichts.
 */
export function importLibrary(
  db: Db,
  input: unknown,
  modus: ImportModus,
  user: string,
): LibraryImportResult {
  if (!isObj(input)) throw badRequest("Die Datei ist keine Bibliotheksdatei von Metis.");
  if (input["format"] !== "metis-hpt") {
    throw badRequest('Die Datei ist keine Metis-Datei (Feld "format" muss "metis-hpt" sein).');
  }
  if (input["art"] !== "bibliothek") {
    throw badRequest(
      input["art"] === "projekt"
        ? "Das ist eine Projektdatei, keine Bibliotheksdatei. Bitte über den Projekt-Import einlesen."
        : 'Die Datei ist keine Bibliotheksdatei (Feld "art" muss "bibliothek" sein).',
    );
  }
  if (input["version"] !== 1) {
    throw badRequest(
      `Die Datei hat die Version ${JSON.stringify(input["version"] ?? null)}; dieser Server liest nur Version 1.`,
    );
  }
  if (!Array.isArray(input["materialien"]) || !Array.isArray(input["aufbauten"])) {
    throw badRequest('In der Datei fehlen die Listen "materialien" und "aufbauten".');
  }
  const eingang = { materialien: input["materialien"], aufbauten: input["aufbauten"] };
  // Verlegeregeln sind freiwillig: Dateien älterer Fassungen haben die Liste nicht.
  const rohRegeln = input["verlegeregeln"];
  const regeln = fehlt(rohRegeln) ? null : parseVerlegeregelnImport(rohRegeln);
  // Ebenso die Einrichtung (Möbel); Dateien vor 0.24.0 haben die Liste nicht.
  const rohEinrichtung = input["einrichtung"];
  const einrichtung = fehlt(rohEinrichtung) ? null : parseEinrichtungImport(rohEinrichtung);
  return db.tx(() => {
    let result = importEntriesInTx(db, eingang, modus, user);
    if (regeln) result = { ...result, ...importVerlegeregelnInTx(db, regeln, modus, user) };
    if (einrichtung) result = { ...result, ...importEinrichtungInTx(db, einrichtung, modus, user) };
    return result;
  });
}

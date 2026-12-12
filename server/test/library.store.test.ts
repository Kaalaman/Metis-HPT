import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { Aufbau, LibraryExport, Material } from "../../shared/library.ts";
import { HttpError } from "../src/context.ts";
import { openDb, SCHEMA_VERSION, type Db } from "../src/db.ts";
import { importSeed } from "../src/seed.ts";
import {
  createAufbau,
  createMaterial,
  deleteAufbau,
  deleteMaterial,
  duplicateAufbau,
  duplicateMaterial,
  exportLibrary,
  findMaterial,
  getAufbau,
  getMaterial,
  importLibrary,
  listAufbauten,
  listMaterials,
  parseAufbau,
  parseImportModus,
  parseMaterial,
  updateAufbau,
  updateMaterial,
} from "../src/store/library.ts";

// Alle Zahlen in dieser Datei sind künstliche Testwerte ohne fachliche Bedeutung.

function setup(t: TestContext): { db: Db; dir: string; seedDir: string } {
  const dir = mkdtempSync(join(tmpdir(), "metis-lib-"));
  const db = openDb(join(dir, "data"));
  const seedDir = join(dir, "seed");
  mkdirSync(seedDir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { db, dir, seedDir };
}

function seedDatei(seedDir: string, name: string, inhalt: unknown): void {
  writeFileSync(join(seedDir, name), typeof inhalt === "string" ? inhalt : JSON.stringify(inhalt));
}

function fehler(status: number, teil?: RegExp): (error: unknown) => boolean {
  return (error) => {
    assert.ok(error instanceof HttpError, `HttpError erwartet, bekommen: ${String(error)}`);
    assert.equal(error.status, status);
    if (teil) assert.match(error.message, teil);
    return true;
  };
}

const LEER = {
  bereich: null,
  hersteller: null,
  rohdichte_kg_m3: null,
  lambda_w_mk: null,
  mu_min: null,
  mu_max: null,
  sd_m: null,
  sd_max_m: null,
  c_j_kgk: null,
  verlegeart: null,
  format: null,
  ergiebigkeit: null,
  preis: null,
  quellen: [],
  hinweis: null,
  verarbeitung: null,
} satisfies Omit<Material, "id" | "name" | "kategorie">;

function testMaterial(id: string, name: string): Material {
  return {
    ...LEER,
    id,
    name,
    kategorie: "Testkategorie",
    hersteller: "Testhersteller",
    rohdichte_kg_m3: 1,
    lambda_w_mk: 2,
    mu_min: 3,
    mu_max: 4,
    verlegeart: "platten",
    format: { l_mm: 10, b_mm: 20, dicken_mm: [1, 2] },
    quellen: [{ felder: ["lambda_w_mk"], url: "https://example.invalid/test", titel: "Testquelle" }],
  };
}

function ohneVerw(record: Record<string, unknown>): Record<string, unknown> {
  const { herkunft: _h, geaendert: _g, version: _v, geaendertVon: _von, geaendertAm: _am, ...rest } = record;
  return rest;
}

function testAufbau(id: string, name: string, materialIds: string[]): Aufbau {
  return {
    id,
    name,
    flaechenart: "wand",
    schichten: materialIds.map((materialId, i) => ({ materialId, dicke_mm: i + 1 })),
    hinweis: null,
  };
}

// ---------------------------------------------------------------------------
// parseMaterial / parseAufbau
// ---------------------------------------------------------------------------

test("parseMaterial: fehlende Werte bleiben null, nichts wird aufgefüllt", () => {
  const m = parseMaterial({ id: "t-a", name: "  Testmaterial A  " });
  assert.deepEqual(m, { ...LEER, id: "t-a", name: "Testmaterial A", kategorie: "Sonstiges" });
});

test("parseMaterial: null bleibt null, Teilobjekte werden vervollständigt, Verwaltungsfelder fallen weg", () => {
  const m = parseMaterial({
    id: "t-a",
    name: "Testmaterial A",
    kategorie: "",
    hersteller: null,
    rohdichte_kg_m3: null,
    lambda_w_mk: 0,
    mu_min: 1,
    mu_max: null,
    verlegeart: null,
    format: { l_mm: 5 },
    ergiebigkeit: { wert: null },
    preis: { wert: 1 },
    quellen: [{ url: "https://example.invalid/x" }],
    hinweis: "   ",
    herkunft: "seed",
    geaendert: true,
    version: 99,
    geaendertVon: "jemand",
    geaendertAm: "irgendwann",
  });
  assert.equal(m.kategorie, "Sonstiges");
  assert.equal(m.hersteller, null);
  assert.equal(m.rohdichte_kg_m3, null);
  assert.equal(m.lambda_w_mk, 0);
  assert.equal(m.mu_min, 1);
  assert.equal(m.mu_max, null);
  assert.deepEqual(m.format, { l_mm: 5, b_mm: null, dicken_mm: [] });
  assert.deepEqual(m.ergiebigkeit, { wert: null, einheit: null });
  assert.deepEqual(m.preis, { wert: 1, einheit: null, stand: null, quelle_url: null });
  assert.deepEqual(m.quellen, [{ felder: [], url: "https://example.invalid/x", titel: "" }]);
  assert.equal(m.hinweis, null);
  for (const feld of ["herkunft", "geaendert", "version", "geaendertVon", "geaendertAm"]) {
    assert.ok(!(feld in m), feld);
  }
});

/** Zusatzfelder mit künstlichen Werten: bekannte (geprüft) und frei erfundene (beliebiges JSON). */
const ZUSATZ = {
  bereich: "testbereich",
  rohdichte_min_kg_m3: 1,
  rohdichte_max_kg_m3: 2,
  lambda_min_w_mk: 0,
  lambda_nennwert_w_mk: null,
  dampfdicht: true,
  r_m2k_w: 3,
  schuetthoehe_max_mm: 4,
  test_freitext: "  bleibt genau so  ",
  test_liste: [1, "zwei", null, { tief: [true] }],
  test_objekt: { a: { b: null }, c: -5 },
  test_null: null,
};

test("parseMaterial: Zusatzfelder bleiben verlustfrei erhalten, nichts wird daraus abgeleitet", () => {
  const m = parseMaterial({
    id: "t-z",
    name: "Testmaterial Z",
    ...ZUSATZ,
    ergiebigkeit: { wert: null, einheit: "Testeinheit", min: 1, max: null },
  });
  assert.deepEqual(m, {
    ...LEER,
    id: "t-z",
    name: "Testmaterial Z",
    kategorie: "Sonstiges",
    ...ZUSATZ,
    ergiebigkeit: { wert: null, einheit: "Testeinheit", min: 1, max: null },
  });
  assert.equal(m.rohdichte_kg_m3, null, "aus von/bis wird kein Hauptwert geschätzt");
  assert.equal(m.lambda_w_mk, null);

  // min/max der Ergiebigkeit nur, wenn vorhanden.
  const ohne = parseMaterial({ id: "t-z", name: "Testmaterial Z", ergiebigkeit: { wert: 1 } });
  assert.deepEqual(ohne.ergiebigkeit, { wert: 1, einheit: null });

  // Gefährliche Schlüssel werden nicht übernommen.
  const boese = parseMaterial(
    JSON.parse('{"id":"t-z","name":"Testmaterial Z","__proto__":{"x":1},"constructor":1,"prototype":2}'),
  );
  assert.deepEqual(boese, { ...LEER, id: "t-z", name: "Testmaterial Z", kategorie: "Sonstiges" });
  assert.equal(Object.getPrototypeOf(boese), Object.prototype);
});

test("parseMaterial: ungültige bekannte Zusatzfelder werden mit Feldname abgelehnt", () => {
  const basis = { id: "t-z", name: "Testmaterial Z" };
  const faelle: [Record<string, unknown>, RegExp][] = [
    [{ rohdichte_min_kg_m3: -1 }, /rohdichte_min_kg_m3/],
    [{ lambda_max_w_mk: "2" }, /lambda_max_w_mk/],
    [{ rse_m2k_w: Number.NaN }, /rse_m2k_w/],
    [{ dyn_steifigkeit_mn_m3: [1] }, /dyn_steifigkeit_mn_m3/],
    [{ dampfdicht: "ja" }, /dampfdicht/],
    [{ dampfdicht: 1 }, /dampfdicht/],
    [{ bereich: 5 }, /bereich/],
    [{ ergiebigkeit: { min: -1 } }, /ergiebigkeit\.min/],
    [{ ergiebigkeit: { max: "viel" } }, /ergiebigkeit\.max/],
  ];
  for (const [zusatz, teil] of faelle) {
    assert.throws(() => parseMaterial({ ...basis, ...zusatz }), fehler(400, teil), JSON.stringify(zusatz));
  }
  assert.equal(parseMaterial({ ...basis, dampfdicht: null })["dampfdicht"], null);
  assert.equal(parseMaterial({ ...basis, dampfdicht: false })["dampfdicht"], false);
});

test("parseMaterial: Leitungsmaß nur mit gültigem Querschnitt, fremde Maße fallen weg, ohne Block bleibt die Form gleich", () => {
  const basis = { id: "t-l", name: "Testleitung L", verlegeart: "leitung" };
  const rund = parseMaterial({ ...basis, leitungsmass: { querschnitt: "rund", d_aussen_mm: 20, b_mm: 99, daemmung_mm: null } });
  assert.equal(rund.verlegeart, "leitung");
  assert.deepEqual(rund.leitungsmass, { querschnitt: "rund", d_aussen_mm: 20, daemmung_mm: null });
  const flach = parseMaterial({ ...basis, leitungsmass: { querschnitt: "flach", b_mm: 100, h_mm: 40, daemmung_mm: 5 } });
  assert.deepEqual(flach.leitungsmass, { querschnitt: "flach", b_mm: 100, h_mm: 40, daemmung_mm: 5 });
  assert.equal("leitungsmass" in parseMaterial({ ...basis, leitungsmass: null }), false);
  const faelle: [Record<string, unknown>, RegExp][] = [
    [{ leitungsmass: { querschnitt: "oval" } }, /leitungsmass\.querschnitt/],
    [{ leitungsmass: { d_aussen_mm: 20 } }, /leitungsmass\.querschnitt/],
    [{ leitungsmass: { querschnitt: "rund", d_aussen_mm: 0 } }, /leitungsmass\.d_aussen_mm/],
    [{ leitungsmass: { querschnitt: "rechteckig", b_mm: -1 } }, /leitungsmass\.b_mm/],
    [{ leitungsmass: { querschnitt: "rund", daemmung_mm: "9" } }, /leitungsmass\.daemmung_mm/],
    [{ leitungsmass: "rund" }, /leitungsmass/],
  ];
  for (const [zusatz, teil] of faelle) {
    assert.throws(() => parseMaterial({ ...basis, ...zusatz }), fehler(400, teil), JSON.stringify(zusatz));
  }
});

test("Zusatzfelder überleben speichern → lesen → ändern → duplizieren → Export → Import → Seed", (t) => {
  const { db, seedDir } = setup(t);
  const eingang = { ...testMaterial("t-z", "Testmaterial Z"), ...ZUSATZ };
  const erwartet = { ...eingang };

  const angelegt = createMaterial(db, eingang, "Anna");
  assert.deepEqual(ohneVerw(angelegt), erwartet);
  assert.deepEqual(ohneVerw(getMaterial(db, "t-z")), erwartet);

  const geaendert = updateMaterial(db, "t-z", { ...eingang, test_freitext: "neu", dampfdicht: false }, "Ben");
  assert.equal(geaendert["test_freitext"], "neu");
  assert.equal(geaendert["dampfdicht"], false);
  assert.deepEqual(geaendert["test_liste"], ZUSATZ.test_liste);
  updateMaterial(db, "t-z", eingang, "Ben");

  const kopie = duplicateMaterial(db, "t-z", "Anna");
  assert.deepEqual(ohneVerw(kopie), { ...erwartet, id: kopie.id, name: "Testmaterial Z (Kopie)" });
  deleteMaterial(db, kopie.id);

  const datei = JSON.parse(JSON.stringify(exportLibrary(db))) as LibraryExport;
  assert.deepEqual(datei.materialien, [erwartet]);

  const ziel = setup(t);
  importLibrary(ziel.db, datei, "neu", "Cem");
  assert.deepEqual(ohneVerw(getMaterial(ziel.db, "t-z")), erwartet);
  importLibrary(ziel.db, datei, "alle", "Cem");
  assert.deepEqual(exportLibrary(ziel.db).materialien, [erwartet]);
  assert.throws(
    () => importLibrary(ziel.db, { ...datei, materialien: [{ ...erwartet, r_m2k_w: "3" }] }, "alle", "Cem"),
    fehler(400, /r_m2k_w/),
  );

  seedDatei(seedDir, "materialien.json", [
    { ...eingang, id: "s-z" },
    { id: "s-kaputt", name: "Testmaterial kaputt", lambda_at_w_mk: -1 },
  ]);
  const seed = importSeed(db, seedDir);
  assert.equal(seed.materialien, 1);
  assert.equal(seed.fehler.length, 1);
  assert.match(seed.fehler[0]!, /lambda_at_w_mk/);
  assert.deepEqual(ohneVerw(getMaterial(db, "s-z")), { ...erwartet, id: "s-z" });
});

test("parseMaterial: ungültige Werte werden mit Feldname abgelehnt", () => {
  const basis = { id: "t-a", name: "Testmaterial A" };
  const faelle: [Record<string, unknown>, RegExp][] = [
    [{ rohdichte_kg_m3: -1 }, /rohdichte_kg_m3/],
    [{ lambda_w_mk: "2" }, /lambda_w_mk/],
    [{ c_j_kgk: Number.NaN }, /c_j_kgk/],
    [{ sd_m: Number.POSITIVE_INFINITY }, /sd_m/],
    [{ sd_max_m: true }, /sd_max_m/],
    [{ mu_min: 5, mu_max: 4 }, /mu_min/],
    [{ verlegeart: "geklebt" }, /verlegeart/],
    [{ name: "" }, /name/],
    [{ name: 7 }, /name/],
    [{ kategorie: 7 }, /kategorie/],
    [{ hersteller: 7 }, /hersteller/],
    [{ format: "gross" }, /format/],
    [{ format: { l_mm: -5 } }, /format\.l_mm/],
    [{ format: { dicken_mm: [1, "2"] } }, /format\.dicken_mm\[1\]/],
    [{ format: { dicken_mm: [null] } }, /format\.dicken_mm\[0\]/],
    [{ ergiebigkeit: { wert: "viel" } }, /ergiebigkeit\.wert/],
    [{ preis: { wert: -1 } }, /preis\.wert/],
    [{ preis: { stand: 2026 } }, /preis\.stand/],
    [{ quellen: "keine" }, /quellen/],
    [{ quellen: [{ felder: "lambda", url: "x" }] }, /quellen\[0\]\.felder/],
    [{ quellen: [{}] }, /quellen\[0\]/],
    [{ verarbeitung: { verband: "wild" } }, /verarbeitung\.verband/],
    [{ verarbeitung: { fuge_mm: -1 } }, /verarbeitung\.fuge_mm/],
  ];
  for (const [zusatz, teil] of faelle) {
    assert.throws(() => parseMaterial({ ...basis, ...zusatz }), fehler(400, teil), JSON.stringify(zusatz));
  }
  assert.throws(() => parseMaterial(null), fehler(400));
  assert.throws(() => parseMaterial([]), fehler(400));
  assert.throws(() => parseMaterial({ name: "Testmaterial A" }), fehler(400, /id/));
  // Ohne id nur, wenn ausdrücklich eine neue vergeben werden soll.
  const neu = parseMaterial({ name: "Testmaterial A" }, { neueId: true });
  assert.match(neu.id, /^[0-9a-z]{16}$/);
  assert.equal(parseMaterial({ id: "x", name: "Testmaterial A" }, { id: "y" }).id, "y");
});

test("parseAufbau: prüft Flächenart und Schichten, lässt unbekannte Materialien zu", () => {
  const a = parseAufbau({
    id: "auf-1",
    name: "Testaufbau",
    flaechenart: "boden",
    schichten: [{ materialId: "gibt-es-nicht", dicke_mm: 1.5, extra: 1 }],
    extra: true,
  });
  assert.deepEqual(a, {
    id: "auf-1",
    name: "Testaufbau",
    flaechenart: "boden",
    schichten: [{ materialId: "gibt-es-nicht", dicke_mm: 1.5 }],
    hinweis: null,
  });
  const basis = { id: "auf-1", name: "Testaufbau", flaechenart: "wand", schichten: [] };
  assert.deepEqual(parseAufbau(basis).schichten, []);
  assert.throws(() => parseAufbau({ ...basis, flaechenart: "dach" }), fehler(400, /flaechenart/));
  assert.throws(() => parseAufbau({ ...basis, name: " " }), fehler(400, /name/));
  assert.throws(() => parseAufbau({ ...basis, schichten: undefined }), fehler(400, /schichten/));
  assert.throws(
    () => parseAufbau({ ...basis, schichten: [{ materialId: "m", dicke_mm: 0 }] }),
    fehler(400, /schichten\[0\]\.dicke_mm/),
  );
  assert.throws(
    () => parseAufbau({ ...basis, schichten: [{ materialId: "m", dicke_mm: "3" }] }),
    fehler(400, /dicke_mm/),
  );
  assert.throws(
    () => parseAufbau({ ...basis, schichten: [{ materialId: 5, dicke_mm: 3 }] }),
    fehler(400, /schichten\[0\]\.materialId/),
  );
});

test("parseAufbau: Angaben zur Bauphysik sind optional und bleiben erhalten", () => {
  const basis = { id: "auf-1", name: "Testaufbau", flaechenart: "wand", hinweis: null };
  const voll = {
    ...basis,
    waermestrom: "aufwaerts",
    rsi_m2k_w: 0.5,
    rse_m2k_w: 0,
    schichten: [
      { materialId: "a", dicke_mm: 10, lambda_w_mk: 0.5 },
      { materialId: "b", dicke_mm: 1, ohne_waermewiderstand: true },
      { materialId: "c", dicke_mm: 100, zweites: { materialId: "d", breite_mm: 50, achsabstand_mm: 500, lambda_w_mk: 0.25 }, installationsebene: true },
      { materialId: "c", dicke_mm: 100, zweites: { materialId: "d", anteil_prozent: 12.5 } },
    ],
  };
  // Vollständig und unverändert zurück – auch nach einem zweiten Durchlauf (Export → Import).
  assert.deepEqual(parseAufbau(voll), voll);
  assert.deepEqual(parseAufbau(JSON.parse(JSON.stringify(parseAufbau(voll)))), voll);

  // Leere Angaben (null, false) stehen nicht im Ergebnis: ein Aufbau ohne Bauphysik-Angaben
  // bleibt Zeichen für Zeichen wie bisher (Prüfsummen der Seed-Dateien).
  const leer = parseAufbau({
    ...basis,
    waermestrom: null,
    rsi_m2k_w: null,
    rse_m2k_w: null,
    schichten: [{ materialId: "a", dicke_mm: 10, lambda_w_mk: null, ohne_waermewiderstand: false, zweites: null, installationsebene: false }],
  });
  assert.deepEqual(leer, { ...basis, schichten: [{ materialId: "a", dicke_mm: 10 }] });
  assert.equal(
    JSON.stringify(leer),
    JSON.stringify(parseAufbau({ ...basis, schichten: [{ materialId: "a", dicke_mm: 10 }] })),
  );

  const mit = (schicht: Record<string, unknown>, aufbau: Record<string, unknown> = {}) => ({
    ...basis,
    ...aufbau,
    schichten: [{ materialId: "a", dicke_mm: 10, ...schicht }],
  });
  assert.throws(() => parseAufbau(mit({}, { waermestrom: "schraeg" })), fehler(400, /waermestrom/));
  assert.throws(() => parseAufbau(mit({}, { rsi_m2k_w: -1 })), fehler(400, /rsi_m2k_w/));
  assert.throws(() => parseAufbau(mit({}, { rse_m2k_w: "0,04" })), fehler(400, /rse_m2k_w/));
  assert.throws(() => parseAufbau(mit({ lambda_w_mk: 0 })), fehler(400, /schichten\[0\]\.lambda_w_mk/));
  assert.throws(() => parseAufbau(mit({ ohne_waermewiderstand: "ja" })), fehler(400, /ohne_waermewiderstand/));
  assert.throws(() => parseAufbau(mit({ installationsebene: 1 })), fehler(400, /schichten\[0\]\.installationsebene/));
  assert.throws(() => parseAufbau(mit({ zweites: "d" })), fehler(400, /schichten\[0\]\.zweites/));
  assert.throws(() => parseAufbau(mit({ zweites: { anteil_prozent: 10 } })), fehler(400, /zweites\.materialId/));
  assert.throws(() => parseAufbau(mit({ zweites: { materialId: "d", anteil_prozent: 100 } })), fehler(400, /anteil_prozent/));
  assert.throws(() => parseAufbau(mit({ zweites: { materialId: "d", anteil_prozent: 0 } })), fehler(400, /anteil_prozent/));
  assert.throws(
    () => parseAufbau(mit({ zweites: { materialId: "d", breite_mm: 600, achsabstand_mm: 600 } })),
    fehler(400, /breite_mm/),
  );
  // Ein zweites Material ohne Anteil ist erlaubt (Eingabe in Arbeit); die Berechnung meldet es.
  assert.deepEqual(parseAufbau(mit({ zweites: { materialId: "d" } })).schichten[0], {
    materialId: "a",
    dicke_mm: 10,
    zweites: { materialId: "d" },
  });
});

test("Aufbau mit Bauphysik-Angaben: speichern, duplizieren, exportieren, importieren", (t) => {
  const { db } = setup(t);
  const aufbau = {
    id: "auf-bp",
    name: "Testaufbau Bauphysik",
    flaechenart: "decke",
    hinweis: null,
    waermestrom: "horizontal",
    rsi_m2k_w: 0.25,
    schichten: [
      { materialId: "a", dicke_mm: 10, lambda_w_mk: 0.5 },
      { materialId: "b", dicke_mm: 100, ohne_waermewiderstand: true, zweites: { materialId: "c", anteil_prozent: 10 } },
    ],
  };
  assert.deepEqual(ohneVerw({ ...createAufbau(db, aufbau, "Anna") }), aufbau);
  assert.deepEqual(ohneVerw({ ...getAufbau(db, "auf-bp") }), aufbau);
  const kopie = duplicateAufbau(db, "auf-bp", "Anna");
  assert.deepEqual(kopie.schichten, aufbau.schichten);
  assert.equal(kopie.waermestrom, "horizontal");
  assert.equal(kopie.rsi_m2k_w, 0.25);
  // Zurücksetzen: Angaben weglassen entfernt sie.
  const ohne = updateAufbau(db, "auf-bp", { ...aufbau, waermestrom: null, rsi_m2k_w: null }, "Anna");
  assert.equal("waermestrom" in ohne, false);
  assert.equal("rsi_m2k_w" in ohne, false);
  updateAufbau(db, "auf-bp", aufbau, "Anna");

  const datei = exportLibrary(db);
  assert.deepEqual(
    datei.aufbauten.find((a) => a.id === "auf-bp"),
    aufbau,
  );
  const ziel = setup(t);
  importLibrary(ziel.db, JSON.parse(JSON.stringify(datei)), "neu", "Cem");
  assert.deepEqual(ohneVerw({ ...getAufbau(ziel.db, "auf-bp") }), aufbau);
});

// ---------------------------------------------------------------------------
// Anlegen, Lesen, Ändern, Duplizieren, Löschen
// ---------------------------------------------------------------------------

test("Material: anlegen, lesen, ändern, auflisten", (t) => {
  const { db } = setup(t);

  const ohneId = createMaterial(db, { name: "Testmaterial B", kategorie: "Testkategorie" }, "Anna");
  assert.match(ohneId.id, /^[0-9a-z]{16}$/);
  assert.equal(ohneId.herkunft, "nutzer");
  assert.equal(ohneId.geaendert, false);
  assert.equal(ohneId.version, 1);
  assert.equal(ohneId.geaendertVon, "Anna");
  assert.match(ohneId.geaendertAm, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(ohneId.lambda_w_mk, null);

  const a = createMaterial(db, testMaterial("t-a", "Testmaterial A"), "Anna");
  assert.equal(a.id, "t-a");
  assert.throws(() => createMaterial(db, testMaterial("t-a", "Doppelt"), "Anna"), fehler(409));
  assert.throws(() => createMaterial(db, { id: "t-x", name: "X", lambda_w_mk: -1 }, "Anna"), fehler(400));
  assert.equal(findMaterial(db, "t-x"), undefined);

  const geaendert = updateMaterial(
    db,
    "t-a",
    { ...testMaterial("andere-id", "Testmaterial A2"), lambda_w_mk: null },
    "Ben",
  );
  assert.equal(geaendert.id, "t-a", "die Kennung aus dem Pfad gilt");
  assert.equal(geaendert.name, "Testmaterial A2");
  assert.equal(geaendert.lambda_w_mk, null);
  assert.equal(geaendert.version, 2);
  assert.equal(geaendert.geaendertVon, "Ben");
  assert.equal(geaendert.geaendert, false, "eigene Einträge tragen das Kennzeichen nicht");
  assert.deepEqual(getMaterial(db, "t-a"), geaendert);

  assert.throws(() => updateMaterial(db, "fehlt", testMaterial("fehlt", "X"), "Ben"), fehler(404));
  assert.throws(() => getMaterial(db, "fehlt"), fehler(404));

  assert.deepEqual(
    listMaterials(db).map((m) => m.name),
    ["Testmaterial A2", "Testmaterial B"],
  );
});

test("Material duplizieren: neue Kennung, Name mit (Kopie), Herkunft nutzer", (t) => {
  const { db, seedDir } = setup(t);
  seedDatei(seedDir, "a.json", [testMaterial("s-a", "Testmaterial A")]);
  importSeed(db, seedDir);

  const kopie = duplicateMaterial(db, "s-a", "Anna");
  assert.notEqual(kopie.id, "s-a");
  assert.equal(kopie.name, "Testmaterial A (Kopie)");
  assert.equal(kopie.herkunft, "nutzer");
  assert.equal(kopie.geaendert, false);
  assert.equal(kopie.version, 1);
  assert.equal(kopie.geaendertVon, "Anna");
  assert.equal(kopie.lambda_w_mk, 2);
  assert.deepEqual(kopie.format, { l_mm: 10, b_mm: 20, dicken_mm: [1, 2] });
  assert.equal(getMaterial(db, "s-a").herkunft, "seed");
  assert.throws(() => duplicateMaterial(db, "fehlt", "Anna"), fehler(404));
});

test("Material löschen ist gesperrt, solange ein Aufbau es verwendet", (t) => {
  const { db } = setup(t);
  createMaterial(db, testMaterial("t-a", "Testmaterial A"), "Anna");
  createMaterial(db, testMaterial("t-b", "Testmaterial B"), "Anna");
  createAufbau(db, testAufbau("auf-1", "Testaufbau Eins", ["t-a", "t-b"]), "Anna");
  createAufbau(db, testAufbau("auf-2", "Testaufbau Zwei", ["t-a"]), "Anna");

  assert.throws(
    () => deleteMaterial(db, "t-a"),
    (error: unknown) => {
      assert.ok(error instanceof HttpError);
      assert.equal(error.status, 409);
      assert.equal(error.code, "conflict");
      assert.match(error.message, /Testaufbau Eins/);
      assert.match(error.message, /Testaufbau Zwei/);
      return true;
    },
  );
  assert.ok(findMaterial(db, "t-a"));

  deleteAufbau(db, "auf-2");
  assert.throws(() => deleteMaterial(db, "t-a"), fehler(409, /Testaufbau Eins/));
  deleteAufbau(db, "auf-1");
  deleteMaterial(db, "t-a");
  assert.equal(findMaterial(db, "t-a"), undefined);
  assert.throws(() => deleteMaterial(db, "t-a"), fehler(404));
});

test("Aufbau: anlegen, ändern, duplizieren, löschen", (t) => {
  const { db } = setup(t);
  const a = createAufbau(db, testAufbau("auf-1", "Testaufbau", ["noch-nicht-da"]), "Anna");
  assert.equal(a.herkunft, "nutzer");
  assert.equal(a.version, 1);
  assert.deepEqual(a.schichten, [{ materialId: "noch-nicht-da", dicke_mm: 1 }]);
  assert.throws(() => createAufbau(db, testAufbau("auf-1", "Doppelt", []), "Anna"), fehler(409));

  const ohneId = createAufbau(db, { name: "Ohne Kennung", flaechenart: "decke", schichten: [] }, "Anna");
  assert.match(ohneId.id, /^[0-9a-z]{16}$/);

  const b = updateAufbau(db, "auf-1", { ...testAufbau("x", "Testaufbau neu", []), flaechenart: "boden" }, "Ben");
  assert.equal(b.id, "auf-1");
  assert.equal(b.version, 2);
  assert.equal(b.flaechenart, "boden");
  assert.equal(b.geaendertVon, "Ben");
  assert.throws(() => updateAufbau(db, "fehlt", testAufbau("fehlt", "X", []), "Ben"), fehler(404));

  const kopie = duplicateAufbau(db, "auf-1", "Cem");
  assert.notEqual(kopie.id, "auf-1");
  assert.equal(kopie.name, "Testaufbau neu (Kopie)");
  assert.equal(kopie.herkunft, "nutzer");
  assert.equal(kopie.version, 1);

  assert.equal(listAufbauten(db).length, 3);
  deleteAufbau(db, "auf-1");
  assert.throws(() => getAufbau(db, "auf-1"), fehler(404));
  assert.throws(() => deleteAufbau(db, "auf-1"), fehler(404));
});

// ---------------------------------------------------------------------------
// Export und Import
// ---------------------------------------------------------------------------

test("Export → Import in eine leere Bibliothek ergibt dieselben Stammdaten", (t) => {
  const quelle = setup(t);
  createMaterial(quelle.db, testMaterial("t-a", "Testmaterial A"), "Anna");
  createMaterial(quelle.db, { id: "t-b", name: "Testmaterial B" }, "Anna");
  createAufbau(quelle.db, testAufbau("auf-1", "Testaufbau", ["t-a", "t-b"]), "Anna");

  const datei = exportLibrary(quelle.db);
  assert.equal(datei.format, "metis-hpt");
  assert.equal(datei.art, "bibliothek");
  assert.equal(datei.version, 1);
  assert.equal(datei.materialien.length, 2);
  assert.ok(!("herkunft" in datei.materialien[0]!) && !("version" in datei.materialien[0]!));
  assert.ok(!("geaendertVon" in datei.aufbauten[0]!));

  const ziel = setup(t);
  // Über JSON, so wie die Datei wirklich ankommt.
  const ergebnis = importLibrary(ziel.db, JSON.parse(JSON.stringify(datei)), "neu", "Ben");
  assert.deepEqual(ergebnis, {
    materialienNeu: 2,
    materialienErsetzt: 0,
    materialienUebersprungen: 0,
    aufbautenNeu: 1,
    aufbautenErsetzt: 0,
    aufbautenUebersprungen: 0,
    // Der Export enthält seit den Verlegeregeln immer auch deren (hier leere) Liste.
    verlegeregelnNeu: 0,
    verlegeregelnErsetzt: 0,
    verlegeregelnUebersprungen: 0,
    // Ebenso die Liste der Einrichtung (Möbel), seit 0.24.0.
    einrichtungNeu: 0,
    einrichtungErsetzt: 0,
    einrichtungUebersprungen: 0,
  });
  const wieder = exportLibrary(ziel.db);
  assert.deepEqual(wieder.materialien, datei.materialien);
  assert.deepEqual(wieder.aufbauten, datei.aufbauten);
  assert.equal(getMaterial(ziel.db, "t-a").herkunft, "nutzer");
  assert.equal(getMaterial(ziel.db, "t-a").geaendertVon, "Ben");
});

test('Import "neu" lässt vorhandene Einträge stehen, "alle" überschreibt sie', (t) => {
  const { db, seedDir } = setup(t);
  seedDatei(seedDir, "a.json", [testMaterial("s-a", "Testmaterial A")]);
  importSeed(db, seedDir);
  createMaterial(db, testMaterial("t-b", "Testmaterial B"), "Anna");
  createAufbau(db, testAufbau("auf-1", "Testaufbau", ["s-a"]), "Anna");

  const datei: LibraryExport = {
    format: "metis-hpt",
    art: "bibliothek",
    version: 1,
    exportiertAm: "2000-01-01T00:00:00.000Z",
    materialien: [
      testMaterial("s-a", "Testmaterial A aus Datei"),
      testMaterial("t-b", "Testmaterial B aus Datei"),
      testMaterial("t-c", "Testmaterial C aus Datei"),
    ],
    aufbauten: [testAufbau("auf-1", "Testaufbau aus Datei", ["t-c"]), testAufbau("auf-2", "Neu", ["t-c"])],
  };

  const neu = importLibrary(db, datei, "neu", "Ben");
  assert.deepEqual(neu, {
    materialienNeu: 1,
    materialienErsetzt: 0,
    materialienUebersprungen: 2,
    aufbautenNeu: 1,
    aufbautenErsetzt: 0,
    aufbautenUebersprungen: 1,
  });
  assert.equal(getMaterial(db, "s-a").name, "Testmaterial A");
  assert.equal(getMaterial(db, "s-a").version, 1);
  assert.equal(getMaterial(db, "t-c").name, "Testmaterial C aus Datei");
  assert.equal(getAufbau(db, "auf-1").name, "Testaufbau");

  const alle = importLibrary(db, datei, "alle", "Cem");
  assert.deepEqual(alle, {
    materialienNeu: 0,
    materialienErsetzt: 3,
    materialienUebersprungen: 0,
    aufbautenNeu: 0,
    aufbautenErsetzt: 2,
    aufbautenUebersprungen: 0,
  });
  const sa = getMaterial(db, "s-a");
  assert.equal(sa.name, "Testmaterial A aus Datei");
  assert.equal(sa.herkunft, "seed");
  assert.equal(sa.geaendert, true, "überschriebener Seed-Eintrag gilt als geändert");
  assert.equal(sa.version, 2);
  assert.equal(sa.geaendertVon, "Cem");
  const tb = getMaterial(db, "t-b");
  assert.equal(tb.name, "Testmaterial B aus Datei");
  assert.equal(tb.herkunft, "nutzer");
  assert.equal(tb.geaendert, false);
  assert.equal(getAufbau(db, "auf-1").name, "Testaufbau aus Datei");
  assert.equal(getAufbau(db, "auf-1").version, 2);
});

test("Import prüft die Datei gründlich und schreibt bei einem Fehler gar nichts", (t) => {
  const { db } = setup(t);
  const gut: LibraryExport = {
    format: "metis-hpt",
    art: "bibliothek",
    version: 1,
    exportiertAm: "2000-01-01T00:00:00.000Z",
    materialien: [testMaterial("t-a", "Testmaterial A")],
    aufbauten: [],
  };
  assert.throws(() => importLibrary(db, null, "neu", "Anna"), fehler(400));
  assert.throws(() => importLibrary(db, [], "neu", "Anna"), fehler(400));
  assert.throws(() => importLibrary(db, { ...gut, format: "anders" }, "neu", "Anna"), fehler(400, /format/));
  assert.throws(() => importLibrary(db, { ...gut, art: "projekt" }, "neu", "Anna"), fehler(400, /Projektdatei/));
  assert.throws(() => importLibrary(db, { ...gut, version: 2 }, "neu", "Anna"), fehler(400, /Version/));
  assert.throws(() => importLibrary(db, { ...gut, aufbauten: undefined }, "neu", "Anna"), fehler(400));
  assert.throws(() => importLibrary(db, { ...gut, materialien: {} }, "neu", "Anna"), fehler(400));

  // Zweiter Eintrag kaputt: auch der erste wird nicht angelegt.
  const kaputt = {
    ...gut,
    materialien: [testMaterial("t-a", "Testmaterial A"), { id: "t-b", name: "Testmaterial B", lambda_w_mk: -1 }],
  };
  assert.throws(
    () => importLibrary(db, kaputt, "alle", "Anna"),
    fehler(400, /Material 2 \("Testmaterial B"\).*lambda_w_mk/),
  );
  const doppelt = { ...gut, materialien: [testMaterial("t-a", "Eins"), testMaterial("t-a", "Zwei")] };
  assert.throws(() => importLibrary(db, doppelt, "neu", "Anna"), fehler(400, /mehrfach/));
  const aufbauKaputt = { ...gut, aufbauten: [{ id: "auf-1", name: "Testaufbau", flaechenart: "dach", schichten: [] }] };
  assert.throws(() => importLibrary(db, aufbauKaputt, "neu", "Anna"), fehler(400, /Aufbau 1.*flaechenart/));
  assert.equal(listMaterials(db).length, 0);

  assert.equal(parseImportModus(undefined), "neu");
  assert.equal(parseImportModus("alle"), "alle");
  assert.throws(() => parseImportModus("ersetzen"), fehler(400));
});

// ---------------------------------------------------------------------------
// Stammdaten (Seed)
// ---------------------------------------------------------------------------

test("Seed: fehlender Ordner ergibt ein leeres Ergebnis", (t) => {
  const { db, dir } = setup(t);
  assert.deepEqual(importSeed(db, join(dir, "gibt-es-nicht")), {
    materialien: 0,
    aufbauten: 0,
    aktualisiert: 0,
    uebersprungen: 0,
    entfallen: [],
    fehler: [],
  });
});

test("Seed: erster Start legt an, zweiter Start ändert nichts", (t) => {
  const { db, seedDir } = setup(t);
  seedDatei(seedDir, "a.json", [testMaterial("s-a", "Testmaterial A"), { id: "s-b", name: "Testmaterial B" }]);
  seedDatei(seedDir, "b.json", {
    materialien: [testMaterial("s-c", "Testmaterial C")],
    aufbauten: [testAufbau("s-auf", "Testaufbau", ["s-a", "s-c"])],
  });
  writeFileSync(join(seedDir, "LIESMICH.md"), "wird nicht gelesen");

  const erster = importSeed(db, seedDir);
  assert.deepEqual(erster, { materialien: 3, aufbauten: 1, aktualisiert: 0, uebersprungen: 0, entfallen: [], fehler: [] });

  const a = getMaterial(db, "s-a");
  assert.equal(a.herkunft, "seed");
  assert.equal(a.geaendert, false);
  assert.equal(a.version, 1);
  assert.equal(a.geaendertVon, "Stammdaten");
  const b = getMaterial(db, "s-b");
  assert.equal(b.kategorie, "Sonstiges");
  assert.equal(b.lambda_w_mk, null, "fehlender Wert bleibt leer");
  assert.equal(b.rohdichte_kg_m3, null);
  assert.equal(getAufbau(db, "s-auf").herkunft, "seed");

  const vorher = JSON.stringify([listMaterials(db), listAufbauten(db)]);
  const zweiter = importSeed(db, seedDir);
  assert.deepEqual(zweiter, { materialien: 0, aufbauten: 0, aktualisiert: 0, uebersprungen: 4, entfallen: [], fehler: [] });
  assert.equal(JSON.stringify([listMaterials(db), listAufbauten(db)]), vorher);
});

test("Seed: geänderter Eintrag bleibt, gelöschter kommt nicht wieder, neuer wird ergänzt", (t) => {
  const { db, seedDir } = setup(t);
  seedDatei(seedDir, "a.json", [testMaterial("s-a", "Testmaterial A"), testMaterial("s-b", "Testmaterial B")]);
  importSeed(db, seedDir);

  const geaendert = updateMaterial(db, "s-a", { ...testMaterial("s-a", "Vom Nutzer umbenannt"), lambda_w_mk: 9 }, "Anna");
  assert.equal(geaendert.herkunft, "seed");
  assert.equal(geaendert.geaendert, true);
  assert.equal(geaendert.version, 2);
  deleteMaterial(db, "s-b");

  // Die Seed-Datei bekommt einen neuen Eintrag, dazu kommt eine neue Datei.
  seedDatei(seedDir, "a.json", [
    testMaterial("s-a", "Testmaterial A"),
    testMaterial("s-b", "Testmaterial B"),
    testMaterial("s-c", "Testmaterial C"),
  ]);
  seedDatei(seedDir, "z.json", [testMaterial("s-d", "Testmaterial D")]);

  const ergebnis = importSeed(db, seedDir);
  assert.deepEqual(ergebnis, { materialien: 2, aufbauten: 0, aktualisiert: 0, uebersprungen: 2, entfallen: [], fehler: [] });

  const a = getMaterial(db, "s-a");
  assert.equal(a.name, "Vom Nutzer umbenannt");
  assert.equal(a.lambda_w_mk, 9);
  assert.equal(a.geaendert, true);
  assert.equal(a.version, 2);
  assert.equal(findMaterial(db, "s-b"), undefined, "gelöschter Eintrag bleibt gelöscht");
  assert.equal(getMaterial(db, "s-c").herkunft, "seed");
  assert.equal(getMaterial(db, "s-d").herkunft, "seed");
});

test("Seed: ein Eintrag, den es schon gibt, wird nicht angefasst und nach dem Löschen nicht nachgeliefert", (t) => {
  const { db, seedDir } = setup(t);
  createMaterial(db, testMaterial("s-a", "Eigenes Material"), "Anna");
  seedDatei(seedDir, "a.json", [testMaterial("s-a", "Testmaterial A")]);

  assert.deepEqual(importSeed(db, seedDir), { materialien: 0, aufbauten: 0, aktualisiert: 0, uebersprungen: 1, entfallen: [], fehler: [] });
  assert.equal(getMaterial(db, "s-a").name, "Eigenes Material");
  assert.equal(getMaterial(db, "s-a").herkunft, "nutzer");

  deleteMaterial(db, "s-a");
  assert.deepEqual(importSeed(db, seedDir), { materialien: 0, aufbauten: 0, aktualisiert: 0, uebersprungen: 1, entfallen: [], fehler: [] });
  assert.equal(findMaterial(db, "s-a"), undefined);
});

test("Seed: kaputte Datei und kaputte Einträge werden gemeldet, der Rest wird eingelesen", (t) => {
  const { db, seedDir } = setup(t);
  seedDatei(seedDir, "a-kaputt.json", "{ das ist kein JSON");
  seedDatei(seedDir, "b-falsch.json", '"nur ein Text"');
  seedDatei(seedDir, "c.json", [
    testMaterial("s-a", "Testmaterial A"),
    { name: "Testmaterial ohne Kennung" },
    { id: "s-neg", name: "Testmaterial negativ", lambda_w_mk: -1 },
    42,
    testMaterial("s-b", "Testmaterial B"),
  ]);

  const ergebnis = importSeed(db, seedDir);
  assert.equal(ergebnis.materialien, 2);
  assert.equal(ergebnis.aufbauten, 0);
  assert.equal(ergebnis.uebersprungen, 0);
  assert.equal(ergebnis.fehler.length, 5);
  assert.match(ergebnis.fehler[0]!, /^a-kaputt\.json: /);
  assert.match(ergebnis.fehler[1]!, /^b-falsch\.json: /);
  assert.match(ergebnis.fehler[2]!, /^c\.json: Material 2 \("Testmaterial ohne Kennung"\): ohne id/);
  assert.match(ergebnis.fehler[3]!, /^c\.json: Material 3 .*lambda_w_mk/);
  assert.match(ergebnis.fehler[4]!, /^c\.json: Material 4: kein Objekt/);
  assert.deepEqual(
    listMaterials(db).map((m) => m.id),
    ["s-a", "s-b"],
  );

  // Ist der Eintrag berichtigt, wird er beim nächsten Start nachgeholt.
  seedDatei(seedDir, "c.json", [{ id: "s-neg", name: "Testmaterial negativ", lambda_w_mk: 1 }]);
  seedDatei(seedDir, "a-kaputt.json", []);
  seedDatei(seedDir, "b-falsch.json", []);
  // s-a und s-b stehen jetzt in keiner Datei mehr: Sie bleiben bestehen und werden genannt.
  assert.deepEqual(importSeed(db, seedDir), {
    materialien: 1,
    aufbauten: 0,
    aktualisiert: 0,
    uebersprungen: 0,
    entfallen: ["Material [s-a] (zuletzt in c.json)", "Material [s-b] (zuletzt in c.json)"],
    fehler: [],
  });
  assert.equal(getMaterial(db, "s-neg").lambda_w_mk, 1);
});

// ---------------------------------------------------------------------------
// Stammdaten (Seed): Nachziehen aus einer geänderten Datei
// ---------------------------------------------------------------------------

function pruefsummeImLog(db: Db, art: "material" | "aufbau", id: string): string | null | undefined {
  const row = db.sqlite.prepare("SELECT pruefsumme FROM seed_log WHERE art = ? AND id = ?").get(art, id);
  return row ? (row["pruefsumme"] as string | null) : undefined;
}

test("Seed: geänderte Datei zieht ungeänderte Einträge nach, Zusatzfelder bleiben verlustfrei", (t) => {
  const { db, seedDir } = setup(t);
  seedDatei(seedDir, "a.json", {
    materialien: [
      { ...testMaterial("s-a", "Testmaterial A"), test_zusatz: { tief: [1, null, { x: true }] } },
      testMaterial("s-b", "Testmaterial B"),
    ],
    aufbauten: [testAufbau("s-auf", "Testaufbau", ["s-a"])],
  });
  importSeed(db, seedDir);
  const summeVorher = pruefsummeImLog(db, "material", "s-a");
  assert.match(summeVorher ?? "", /^[0-9a-f]{64}$/);

  // Die Datei wird berichtigt: A bekommt einen anderen Wert und ein anderes Zusatzfeld, der Aufbau einen neuen Namen.
  seedDatei(seedDir, "a.json", {
    materialien: [
      { ...testMaterial("s-a", "Testmaterial A berichtigt"), lambda_w_mk: 7, test_zusatz: { tief: [2] }, test_neu: "x" },
      testMaterial("s-b", "Testmaterial B"),
    ],
    aufbauten: [testAufbau("s-auf", "Testaufbau berichtigt", ["s-a", "s-b"])],
  });
  const ergebnis = importSeed(db, seedDir);
  assert.deepEqual(ergebnis, { materialien: 0, aufbauten: 0, aktualisiert: 2, uebersprungen: 1, entfallen: [], fehler: [] });

  const a = getMaterial(db, "s-a");
  assert.equal(a.name, "Testmaterial A berichtigt");
  assert.equal(a.lambda_w_mk, 7);
  assert.deepEqual(a["test_zusatz"], { tief: [2] });
  assert.equal(a["test_neu"], "x");
  assert.equal(a.version, 2);
  assert.equal(a.herkunft, "seed");
  assert.equal(a.geaendert, false, "bleibt ein ungeänderter Seed-Eintrag");
  assert.equal(a.geaendertVon, "Stammdaten");
  assert.equal(getMaterial(db, "s-b").version, 1, "unveränderter Eintrag behält seine Version");
  const auf = getAufbau(db, "s-auf");
  assert.equal(auf.name, "Testaufbau berichtigt");
  assert.equal(auf.schichten.length, 2);
  assert.equal(auf.version, 2);
  assert.equal(auf.geaendert, false);
  assert.notEqual(pruefsummeImLog(db, "material", "s-a"), summeVorher);

  // Ein weiterer Start mit derselben Datei ändert nichts mehr.
  const vorher = JSON.stringify([listMaterials(db), listAufbauten(db)]);
  assert.deepEqual(importSeed(db, seedDir), {
    materialien: 0,
    aufbauten: 0,
    aktualisiert: 0,
    uebersprungen: 3,
    entfallen: [],
    fehler: [],
  });
  assert.equal(JSON.stringify([listMaterials(db), listAufbauten(db)]), vorher);

  // Eine zweite Berichtigung wird wieder nachgezogen.
  seedDatei(seedDir, "a.json", [{ ...testMaterial("s-a", "Testmaterial A"), lambda_w_mk: 8 }, testMaterial("s-b", "Testmaterial B")]);
  assert.equal(importSeed(db, seedDir).aktualisiert, 1);
  assert.equal(getMaterial(db, "s-a").lambda_w_mk, 8);
  assert.equal(getMaterial(db, "s-a").version, 3);
  assert.equal(getMaterial(db, "s-a")["test_neu"], undefined, "aus der Datei entferntes Zusatzfeld entfällt");
});

test("Seed: nur andere Reihenfolge der Felder in der Datei ist keine Änderung", (t) => {
  const { db, seedDir } = setup(t);
  seedDatei(seedDir, "a.json", [{ id: "s-a", name: "Testmaterial A", lambda_w_mk: 1, test_zusatz: { a: 1, b: 2 } }]);
  importSeed(db, seedDir);
  seedDatei(seedDir, "a.json", [{ test_zusatz: { b: 2, a: 1 }, lambda_w_mk: 1, name: "Testmaterial A", id: "s-a" }]);
  const ergebnis = importSeed(db, seedDir);
  assert.equal(ergebnis.aktualisiert, 0);
  assert.equal(ergebnis.uebersprungen, 1);
  assert.equal(getMaterial(db, "s-a").version, 1);
});

test("Seed: vom Nutzer geänderte Einträge werden nicht überschrieben, gelöschte kommen nicht zurück", (t) => {
  const { db, seedDir } = setup(t);
  seedDatei(seedDir, "a.json", {
    materialien: [
      testMaterial("s-a", "Testmaterial A"),
      testMaterial("s-b", "Testmaterial B"),
      testMaterial("s-c", "Testmaterial C"),
    ],
    aufbauten: [testAufbau("s-auf", "Testaufbau", ["s-a"]), testAufbau("s-auf2", "Testaufbau 2", ["s-a"])],
  });
  importSeed(db, seedDir);

  updateMaterial(db, "s-a", { ...testMaterial("s-a", "Vom Nutzer umbenannt"), lambda_w_mk: 9 }, "Anna");
  deleteMaterial(db, "s-b");
  // Über den Bibliotheks-Import überschrieben zählt ebenfalls als vom Nutzer geändert.
  const datei: LibraryExport = { ...exportLibrary(db), materialien: [testMaterial("s-c", "Vom Import ersetzt")], aufbauten: [] };
  importLibrary(db, datei, "alle", "Cem");
  updateAufbau(db, "s-auf", testAufbau("s-auf", "Aufbau vom Nutzer", ["s-a"]), "Anna");
  deleteAufbau(db, "s-auf2");

  // Die Datei ändert jeden dieser Einträge.
  seedDatei(seedDir, "a.json", {
    materialien: [
      { ...testMaterial("s-a", "Testmaterial A berichtigt"), lambda_w_mk: 7 },
      { ...testMaterial("s-b", "Testmaterial B berichtigt"), lambda_w_mk: 7 },
      { ...testMaterial("s-c", "Testmaterial C berichtigt"), lambda_w_mk: 7 },
    ],
    aufbauten: [
      testAufbau("s-auf", "Testaufbau berichtigt", ["s-a", "s-c"]),
      testAufbau("s-auf2", "Testaufbau 2 berichtigt", ["s-a", "s-c"]),
    ],
  });
  const vorher = JSON.stringify([listMaterials(db), listAufbauten(db)]);
  for (let lauf = 0; lauf < 2; lauf++) {
    assert.deepEqual(importSeed(db, seedDir), {
      materialien: 0,
      aufbauten: 0,
      aktualisiert: 0,
      uebersprungen: 5,
      entfallen: [],
      fehler: [],
    });
    assert.equal(JSON.stringify([listMaterials(db), listAufbauten(db)]), vorher);
  }
  assert.equal(getMaterial(db, "s-a").name, "Vom Nutzer umbenannt");
  assert.equal(getMaterial(db, "s-a").lambda_w_mk, 9);
  assert.equal(findMaterial(db, "s-b"), undefined);
  assert.equal(getMaterial(db, "s-c").name, "Vom Import ersetzt");
  assert.equal(getAufbau(db, "s-auf").name, "Aufbau vom Nutzer");
  assert.deepEqual(
    listAufbauten(db).map((a) => a.id),
    ["s-auf"],
  );
});

test("Seed: ein schon vorhandener eigener Eintrag wird auch von einer geänderten Datei nicht angefasst", (t) => {
  const { db, seedDir } = setup(t);
  createMaterial(db, testMaterial("s-a", "Eigenes Material"), "Anna");
  seedDatei(seedDir, "a.json", [testMaterial("s-a", "Testmaterial A")]);
  importSeed(db, seedDir);
  assert.equal(pruefsummeImLog(db, "material", "s-a"), null);
  seedDatei(seedDir, "a.json", [{ ...testMaterial("s-a", "Testmaterial A berichtigt"), lambda_w_mk: 7 }]);
  assert.equal(importSeed(db, seedDir).aktualisiert, 0);
  const a = getMaterial(db, "s-a");
  assert.equal(a.name, "Eigenes Material");
  assert.equal(a.herkunft, "nutzer");
  assert.equal(a.version, 1);
});

test("Seed: Altbestand ohne Prüfsumme wird einmal abgeglichen, ohne Datenverlust", (t) => {
  const { db, seedDir } = setup(t);
  seedDatei(seedDir, "a.json", {
    materialien: [
      testMaterial("s-gleich", "Testmaterial gleich"),
      testMaterial("s-alt", "Testmaterial alt"),
      testMaterial("s-nutzer", "Testmaterial Nutzer"),
      testMaterial("s-weg", "Testmaterial weg"),
    ],
    aufbauten: [testAufbau("s-auf", "Testaufbau", ["s-alt"])],
  });
  importSeed(db, seedDir);
  updateMaterial(db, "s-nutzer", { ...testMaterial("s-nutzer", "Vom Nutzer umbenannt"), lambda_w_mk: 9 }, "Anna");
  deleteMaterial(db, "s-weg");
  // So sieht eine Datenbank aus, die vor der Prüfsumme befüllt wurde.
  db.sqlite.exec("UPDATE seed_log SET pruefsumme = NULL");

  // Inzwischen wurde die Datei berichtigt (s-alt, s-nutzer, s-weg und der Aufbau).
  seedDatei(seedDir, "a.json", {
    materialien: [
      testMaterial("s-gleich", "Testmaterial gleich"),
      { ...testMaterial("s-alt", "Testmaterial alt berichtigt"), lambda_w_mk: 7 },
      { ...testMaterial("s-nutzer", "Testmaterial Nutzer berichtigt"), lambda_w_mk: 7 },
      { ...testMaterial("s-weg", "Testmaterial weg berichtigt"), lambda_w_mk: 7 },
    ],
    aufbauten: [testAufbau("s-auf", "Testaufbau berichtigt", ["s-alt"])],
  });
  const ergebnis = importSeed(db, seedDir);
  assert.deepEqual(ergebnis, { materialien: 0, aufbauten: 0, aktualisiert: 2, uebersprungen: 3, entfallen: [], fehler: [] });

  assert.equal(getMaterial(db, "s-gleich").version, 1, "gleicher Stand: keine Versionserhöhung");
  assert.match(pruefsummeImLog(db, "material", "s-gleich") ?? "", /^[0-9a-f]{64}$/, "Prüfsumme ist gesetzt");
  const alt = getMaterial(db, "s-alt");
  assert.equal(alt.name, "Testmaterial alt berichtigt");
  assert.equal(alt.version, 2);
  assert.equal(alt.geaendert, false);
  assert.match(pruefsummeImLog(db, "material", "s-alt") ?? "", /^[0-9a-f]{64}$/);
  const nutzer = getMaterial(db, "s-nutzer");
  assert.equal(nutzer.name, "Vom Nutzer umbenannt");
  assert.equal(nutzer.lambda_w_mk, 9);
  assert.equal(nutzer.version, 2);
  assert.equal(findMaterial(db, "s-weg"), undefined);
  assert.equal(getAufbau(db, "s-auf").name, "Testaufbau berichtigt");

  // Der Abgleich geschieht einmal: Der nächste Start ändert nichts.
  const vorher = JSON.stringify([listMaterials(db), listAufbauten(db)]);
  assert.equal(importSeed(db, seedDir).aktualisiert, 0);
  assert.equal(JSON.stringify([listMaterials(db), listAufbauten(db)]), vorher);
});

test("Seed: neuer Eintrag kommt dazu; aus der Datei entfernte bleiben bestehen und werden genannt", (t) => {
  const { db, seedDir } = setup(t);
  seedDatei(seedDir, "a.json", {
    materialien: [testMaterial("s-a", "Testmaterial A"), testMaterial("s-b", "Testmaterial B")],
    aufbauten: [testAufbau("s-auf", "Testaufbau", ["s-a"])],
  });
  importSeed(db, seedDir);
  deleteMaterial(db, "s-b");

  // s-a, s-b und der Aufbau stehen nicht mehr in der Datei, s-neu ist neu.
  seedDatei(seedDir, "a.json", [testMaterial("s-neu", "Testmaterial neu")]);
  const ergebnis = importSeed(db, seedDir);
  assert.equal(ergebnis.materialien, 1);
  assert.equal(ergebnis.aktualisiert, 0);
  assert.deepEqual(ergebnis.entfallen, ["Material [s-a] (zuletzt in a.json)", "Aufbau [s-auf] (zuletzt in a.json)"]);
  assert.deepEqual(ergebnis.fehler, []);
  assert.equal(getMaterial(db, "s-a").version, 1, "bleibt bestehen");
  assert.equal(getAufbau(db, "s-auf").version, 1);
  assert.equal(getMaterial(db, "s-neu").herkunft, "seed");

  // Ist die Datei kaputt, gilt nichts als entfallen.
  seedDatei(seedDir, "a.json", "{ kein JSON");
  const kaputt = importSeed(db, seedDir);
  assert.deepEqual(kaputt.entfallen, []);
  assert.equal(kaputt.fehler.length, 1);
});

test("Seed: mehrfache id pendelt nicht, der erste Eintrag gilt; kaputte Berichtigung lässt den Eintrag stehen", (t) => {
  const { db, seedDir } = setup(t);
  seedDatei(seedDir, "a.json", [testMaterial("s-a", "Testmaterial A")]);
  seedDatei(seedDir, "b.json", [testMaterial("s-a", "Testmaterial A doppelt")]);
  importSeed(db, seedDir);
  for (let lauf = 0; lauf < 2; lauf++) {
    const e = importSeed(db, seedDir);
    assert.equal(e.aktualisiert, 0);
    assert.equal(e.uebersprungen, 2);
  }
  assert.equal(getMaterial(db, "s-a").name, "Testmaterial A");
  assert.equal(getMaterial(db, "s-a").version, 1);

  seedDatei(seedDir, "b.json", []);
  seedDatei(seedDir, "a.json", [{ ...testMaterial("s-a", "Testmaterial A"), lambda_w_mk: -1 }]);
  const e = importSeed(db, seedDir);
  assert.equal(e.aktualisiert, 0);
  assert.equal(e.fehler.length, 1);
  assert.match(e.fehler[0]!, /lambda_w_mk/);
  assert.equal(getMaterial(db, "s-a").version, 1);
});

test("Schema: Stand 3 wird auf Stand 4 gehoben, bestehende Zeilen der Seed-Logs bleiben, Prüfsumme leer", (t) => {
  const { db, dir } = setup(t);
  db.sqlite.exec("INSERT INTO seed_log (art, id, datei, imported_at) VALUES ('material', 's-a', 'a.json', 'x')");
  // Zurück auf Stand 3: Spalten entfernen und den Stand zurücksetzen, dann neu öffnen.
  db.sqlite.exec("ALTER TABLE seed_log DROP COLUMN pruefsumme");
  db.sqlite.exec("ALTER TABLE verlegeregeln_seed_log DROP COLUMN pruefsumme");
  db.sqlite.exec("UPDATE meta SET value = '3' WHERE key = 'schema_version'");
  const neu = openDb(join(dir, "data"));
  try {
    assert.ok(SCHEMA_VERSION >= 4);
    assert.equal(neu.schemaVersion(), SCHEMA_VERSION);
    const row = neu.sqlite.prepare("SELECT id, pruefsumme FROM seed_log").get();
    assert.equal(row?.["id"], "s-a");
    assert.equal(row?.["pruefsumme"], null);
    assert.equal(neu.sqlite.prepare("SELECT pruefsumme FROM verlegeregeln_seed_log").get(), undefined);
  } finally {
    neu.close();
  }
});

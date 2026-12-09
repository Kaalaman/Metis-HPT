import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { Aufbau, LibraryExport, Material } from "../../shared/library.ts";
import { HttpError } from "../src/context.ts";
import { openDb, type Db } from "../src/db.ts";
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
    uebersprungen: 0,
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
  assert.deepEqual(erster, { materialien: 3, aufbauten: 1, uebersprungen: 0, fehler: [] });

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
  assert.deepEqual(zweiter, { materialien: 0, aufbauten: 0, uebersprungen: 4, fehler: [] });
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
  assert.deepEqual(ergebnis, { materialien: 2, aufbauten: 0, uebersprungen: 2, fehler: [] });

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

  assert.deepEqual(importSeed(db, seedDir), { materialien: 0, aufbauten: 0, uebersprungen: 1, fehler: [] });
  assert.equal(getMaterial(db, "s-a").name, "Eigenes Material");
  assert.equal(getMaterial(db, "s-a").herkunft, "nutzer");

  deleteMaterial(db, "s-a");
  assert.deepEqual(importSeed(db, seedDir), { materialien: 0, aufbauten: 0, uebersprungen: 1, fehler: [] });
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
  assert.deepEqual(importSeed(db, seedDir), { materialien: 1, aufbauten: 0, uebersprungen: 0, fehler: [] });
  assert.equal(getMaterial(db, "s-neg").lambda_w_mk, 1);
});

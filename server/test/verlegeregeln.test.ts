import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { ApiError } from "../../shared/api.ts";
import type { MaterialRecord } from "../../shared/library.ts";
import type { VerlegeregelRecord } from "../../shared/verlegeregeln.ts";
import { buildApp } from "../src/app.ts";
import { openDb, type Db } from "../src/db.ts";
import { importSeed } from "../src/seed.ts";
import { createMaterial } from "../src/store/library.ts";
import {
  createVerlegeregel,
  deleteVerlegeregel,
  getVerlegeregel,
  importVerlegeregelnSeed,
  listVerlegeregeln,
  updateVerlegeregel,
  VERLEGEREGELN_DATEI,
} from "../src/store/verlegeregeln.ts";

// KÜNSTLICHE TESTDATEN: Alle Hersteller, Produkte und Zahlen in dieser Datei sind erfunden
// und ohne fachliche Bedeutung. Die echte Datei server/seed/verlegeregeln.json kommt später.

const ID_A = "vr-testhersteller-testplatte-a-boden";
const ID_B = "vr-testhersteller-testplatte-b-wand";

function satzA(): Record<string, unknown> {
  return {
    material_ids: ["testmaterial-a", "testmaterial-gibt-es-nicht"],
    produkt: "Testplatte A",
    hersteller: "Testhersteller",
    anwendung: "boden",
    mindestversatz_mm: 11,
    mindestlaenge_reststueck_mm: null,
    randabstand_mm: 12,
    fugenbreite_mm: { min: 1, max: 2 },
    kreuzfugen_erlaubt: false,
    verband: "Testverband",
    kante: null,
    deckmass: { l_mm: 100, b_mm: 50 },
    aussenmass: { l_mm: 101, b_mm: 51 },
    deckmass_je_dicke_mm: { "10": { l_mm: 99, b_mm: 49 } },
    zubehoer: [
      {
        name: "Testschraube",
        art: "schraube",
        querschnitt_mm: [3, 4],
        laenge_mm: 30,
        achsabstand_mm: 13,
        abstand_wand_mm: null,
        verbrauch: { wert: 5, einheit: "Stück/m²" },
        hinweis: null,
        test_zusatz_am_zubehoer: [1, "x"],
      },
    ],
    hinweise: ["Testhinweis"],
    belege: [{ felder: ["mindestversatz_mm"], url: "https://example.invalid/test", titel: "Testbeleg", zitat: "Testzitat" }],
    unsicher: "Testunsicherheit",
    test_zusatzfeld: { tief: [1, null, { x: true }] },
  };
}

function satzB(): Record<string, unknown> {
  return { material_ids: [], produkt: "Testplatte B", hersteller: "Testhersteller", anwendung: "wand", unsicher: null };
}

function setup(t: TestContext): { db: Db; datei: string; seedDir: string } {
  const dir = mkdtempSync(join(tmpdir(), "metis-vr-"));
  const db = openDb(join(dir, "data"));
  const seedDir = join(dir, "seed");
  mkdirSync(seedDir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { db, datei: join(seedDir, VERLEGEREGELN_DATEI), seedDir };
}

const schreibe = (datei: string, inhalt: unknown): void => writeFileSync(datei, JSON.stringify(inhalt));

test("Seed: fehlende Datei ist kein Fehler und legt nichts an", (t) => {
  const { db, datei } = setup(t);
  assert.deepEqual(importVerlegeregelnSeed(db, datei), {
    neu: 0,
    aktualisiert: 0,
    uebersprungen: 0,
    entfallen: [],
    fehler: [],
    hinweise: [],
  });
  assert.deepEqual(listVerlegeregeln(db), []);
});

test("Seed: liest ein, behält Zusatzfelder und meldet unbekannte Materialien, ohne sie zu verwerfen", (t) => {
  const { db, datei } = setup(t);
  createMaterial(db, { id: "testmaterial-a", name: "Testmaterial A" }, "Test");
  schreibe(datei, [satzA(), satzB()]);

  const ergebnis = importVerlegeregelnSeed(db, datei);
  assert.equal(ergebnis.neu, 2);
  assert.equal(ergebnis.uebersprungen, 0);
  assert.deepEqual(ergebnis.fehler, []);
  assert.equal(ergebnis.hinweise.length, 1);
  assert.match(ergebnis.hinweise[0]!, /unbekannte Materialien: testmaterial-gibt-es-nicht/);
  assert.doesNotMatch(ergebnis.hinweise[0]!, /testmaterial-a,/);

  const a = getVerlegeregel(db, ID_A);
  assert.equal(a.herkunft, "seed");
  assert.equal(a.geaendert, false);
  assert.equal(a.version, 1);
  assert.equal(a.geaendertVon, "Stammdaten");
  assert.deepEqual(a.material_ids, ["testmaterial-a", "testmaterial-gibt-es-nicht"]);
  // Jedes Feld der Datei steht unverändert in der Datenbank – auch unbekannte und null.
  for (const [feld, wert] of Object.entries(satzA())) assert.deepEqual(a[feld], wert, feld);
  assert.equal(a.mindestlaenge_reststueck_mm, null, "leer bleibt leer, nicht 0");

  assert.deepEqual(
    listVerlegeregeln(db).map((r) => r.id),
    [ID_A, ID_B],
  );
});

test("Seed: erneutes Einlesen ändert nichts; Nutzeränderung und Löschung überstehen es; neue Sätze kommen dazu", (t) => {
  const { db, datei } = setup(t);
  schreibe(datei, [satzA(), satzB()]);
  importVerlegeregelnSeed(db, datei);

  const zweiter = importVerlegeregelnSeed(db, datei);
  assert.equal(zweiter.neu, 0);
  assert.equal(zweiter.uebersprungen, 2);
  assert.equal(getVerlegeregel(db, ID_A).version, 1);

  // Nutzer ändert A und löscht B.
  const geaendert = updateVerlegeregel(db, ID_A, { ...satzA(), randabstand_mm: 99 }, "Jörg Test");
  assert.equal(geaendert.geaendert, true);
  assert.equal(geaendert.herkunft, "seed");
  assert.equal(geaendert.version, 2);
  assert.equal(geaendert.id, ID_A, "die Kennung bleibt, auch wenn sie im Körper fehlt");
  deleteVerlegeregel(db, ID_B);

  // Die Datei ändert sich (A anders, B unverändert) und bekommt einen neuen Satz C.
  const satzC = { material_ids: [], produkt: "Testplatte C", hersteller: "Testhersteller", anwendung: "decke" };
  schreibe(datei, [{ ...satzA(), randabstand_mm: 55 }, satzB(), satzC]);
  const dritter = importVerlegeregelnSeed(db, datei);
  assert.equal(dritter.neu, 1);
  assert.equal(dritter.uebersprungen, 2);

  const a = getVerlegeregel(db, ID_A);
  assert.equal(a.randabstand_mm, 99, "Nutzeränderung bleibt");
  assert.equal(a.geaendertVon, "Jörg Test");
  assert.deepEqual(
    listVerlegeregeln(db).map((r) => r.id),
    [ID_A, "vr-testhersteller-testplatte-c-decke"],
    "gelöschter Satz kommt nicht wieder, neuer kommt dazu",
  );
});

test("Seed: kaputte Datei und kaputte Einträge brechen nichts ab", (t) => {
  const { db, datei } = setup(t);
  writeFileSync(datei, "{ kein json");
  let e = importVerlegeregelnSeed(db, datei);
  assert.equal(e.neu, 0);
  assert.equal(e.fehler.length, 1);
  assert.match(e.fehler[0]!, /^verlegeregeln\.json: /);

  schreibe(datei, { regeln: "falsch" });
  e = importVerlegeregelnSeed(db, datei);
  assert.match(e.fehler[0]!, /Liste von Regelsätzen/);

  schreibe(datei, [5, satzB(), { material_ids: 7, produkt: "Testplatte kaputt" }]);
  e = importVerlegeregelnSeed(db, datei);
  assert.equal(e.neu, 1);
  assert.equal(e.fehler.length, 2);
  assert.match(e.fehler[0]!, /Regelsatz 1/);
  assert.match(e.fehler[1]!, /Regelsatz 3.*material_ids/);

  // Ist der Eintrag später berichtigt, wird er nachgeholt.
  schreibe(datei, [satzB(), { material_ids: [], produkt: "Testplatte kaputt" }]);
  e = importVerlegeregelnSeed(db, datei);
  assert.equal(e.neu, 1);
  assert.deepEqual(e.fehler, []);
});

test("Der Material-Seed liest verlegeregeln.json nicht als Materialien", (t) => {
  const { db, datei, seedDir } = setup(t);
  schreibe(datei, [satzA()]);
  writeFileSync(join(seedDir, "testmaterialien.json"), JSON.stringify([{ id: "testmaterial-a", name: "Testmaterial A" }]));
  assert.deepEqual(importSeed(db, seedDir), { materialien: 1, aufbauten: 0, aktualisiert: 0, uebersprungen: 0, entfallen: [], fehler: [] });
});

// ---------------------------------------------------------------------------
// Seed: Nachziehen aus einer geänderten Datei
// ---------------------------------------------------------------------------

function pruefsummeImLog(db: Db, id: string): string | null | undefined {
  const row = db.sqlite.prepare("SELECT pruefsumme FROM verlegeregeln_seed_log WHERE id = ?").get(id);
  return row ? (row["pruefsumme"] as string | null) : undefined;
}

test("Seed: geänderte Datei zieht ungeänderte Sätze nach, Zusatzfelder bleiben verlustfrei", (t) => {
  const { db, datei } = setup(t);
  schreibe(datei, [satzA(), satzB()]);
  importVerlegeregelnSeed(db, datei);
  const summeVorher = pruefsummeImLog(db, ID_A);
  assert.match(summeVorher ?? "", /^[0-9a-f]{64}$/);

  const berichtigt = { ...satzA(), randabstand_mm: 55, test_zusatzfeld: { tief: [2] }, test_neu: ["x", null] };
  schreibe(datei, [berichtigt, satzB()]);
  const ergebnis = importVerlegeregelnSeed(db, datei);
  assert.equal(ergebnis.neu, 0);
  assert.equal(ergebnis.aktualisiert, 1);
  assert.equal(ergebnis.uebersprungen, 1);
  assert.deepEqual(ergebnis.entfallen, []);
  assert.deepEqual(ergebnis.fehler, []);

  const a = getVerlegeregel(db, ID_A);
  for (const [feld, wert] of Object.entries(berichtigt)) assert.deepEqual(a[feld], wert, feld);
  assert.equal(a.version, 2);
  assert.equal(a.herkunft, "seed");
  assert.equal(a.geaendert, false, "bleibt ein ungeänderter Seed-Satz");
  assert.equal(a.geaendertVon, "Stammdaten");
  assert.equal(getVerlegeregel(db, ID_B).version, 1, "unveränderter Satz behält seine Version");
  assert.notEqual(pruefsummeImLog(db, ID_A), summeVorher);

  // Unveränderte Datei: keine Änderung, keine Versionserhöhung.
  const vorher = JSON.stringify(listVerlegeregeln(db));
  const nochmal = importVerlegeregelnSeed(db, datei);
  assert.equal(nochmal.aktualisiert, 0);
  assert.equal(nochmal.uebersprungen, 2);
  assert.equal(JSON.stringify(listVerlegeregeln(db)), vorher);

  // Nur andere Reihenfolge der Felder ist keine Änderung.
  schreibe(datei, [Object.fromEntries(Object.entries(berichtigt).reverse()), satzB()]);
  assert.equal(importVerlegeregelnSeed(db, datei).aktualisiert, 0);
  assert.equal(JSON.stringify(listVerlegeregeln(db)), vorher);
});

test("Seed: vom Nutzer geänderte Sätze werden nicht überschrieben, gelöschte kommen nicht zurück", (t) => {
  const { db, datei } = setup(t);
  schreibe(datei, [satzA(), satzB()]);
  importVerlegeregelnSeed(db, datei);
  updateVerlegeregel(db, ID_A, { ...satzA(), randabstand_mm: 99 }, "Jörg Test");
  deleteVerlegeregel(db, ID_B);

  schreibe(datei, [
    { ...satzA(), randabstand_mm: 55 },
    { ...satzB(), verband: "Testverband berichtigt" },
  ]);
  const vorher = JSON.stringify(listVerlegeregeln(db));
  for (let lauf = 0; lauf < 2; lauf++) {
    const e = importVerlegeregelnSeed(db, datei);
    assert.equal(e.neu, 0);
    assert.equal(e.aktualisiert, 0);
    assert.equal(e.uebersprungen, 2);
    assert.equal(JSON.stringify(listVerlegeregeln(db)), vorher);
  }
  const a = getVerlegeregel(db, ID_A);
  assert.equal(a.randabstand_mm, 99);
  assert.equal(a.version, 2);
  assert.equal(a.geaendertVon, "Jörg Test");
  assert.deepEqual(
    listVerlegeregeln(db).map((r) => r.id),
    [ID_A],
  );
});

test("Seed: Altbestand ohne Prüfsumme wird einmal abgeglichen, ohne Datenverlust", (t) => {
  const { db, datei } = setup(t);
  const satzC = { material_ids: [], produkt: "Testplatte C", hersteller: "Testhersteller", anwendung: "decke" };
  const satzD = { material_ids: [], produkt: "Testplatte D", hersteller: "Testhersteller", anwendung: "dach" };
  const ID_C = "vr-testhersteller-testplatte-c-decke";
  const ID_D = "vr-testhersteller-testplatte-d-dach";
  schreibe(datei, [satzA(), satzB(), satzC, satzD]);
  importVerlegeregelnSeed(db, datei);
  updateVerlegeregel(db, ID_C, { ...satzC, verband: "Vom Nutzer" }, "Jörg Test");
  deleteVerlegeregel(db, ID_D);
  // So sieht eine Datenbank aus, die vor der Prüfsumme befüllt wurde.
  db.sqlite.exec("UPDATE verlegeregeln_seed_log SET pruefsumme = NULL");

  // Inzwischen wurde die Datei berichtigt: B, C und D anders, A gleich.
  schreibe(datei, [
    satzA(),
    { ...satzB(), verband: "Testverband berichtigt" },
    { ...satzC, verband: "Testverband berichtigt" },
    { ...satzD, verband: "Testverband berichtigt" },
  ]);
  const ergebnis = importVerlegeregelnSeed(db, datei);
  assert.equal(ergebnis.neu, 0);
  assert.equal(ergebnis.aktualisiert, 1);
  assert.equal(ergebnis.uebersprungen, 3);
  assert.deepEqual(ergebnis.fehler, []);

  assert.equal(getVerlegeregel(db, ID_A).version, 1, "gleicher Stand: keine Versionserhöhung");
  assert.match(pruefsummeImLog(db, ID_A) ?? "", /^[0-9a-f]{64}$/, "Prüfsumme ist gesetzt");
  for (const [feld, wert] of Object.entries(satzA())) assert.deepEqual(getVerlegeregel(db, ID_A)[feld], wert, feld);
  const b = getVerlegeregel(db, ID_B);
  assert.equal(b.verband, "Testverband berichtigt");
  assert.equal(b.version, 2);
  assert.equal(b.geaendert, false);
  const c = getVerlegeregel(db, ID_C);
  assert.equal(c.verband, "Vom Nutzer");
  assert.equal(c.version, 2);
  assert.equal(
    listVerlegeregeln(db).some((r) => r.id === ID_D),
    false,
    "gelöschter Satz kommt nicht wieder",
  );

  // Der Abgleich geschieht einmal: Der nächste Start ändert nichts.
  const vorher = JSON.stringify(listVerlegeregeln(db));
  assert.equal(importVerlegeregelnSeed(db, datei).aktualisiert, 0);
  assert.equal(JSON.stringify(listVerlegeregeln(db)), vorher);
});

test("Seed: neuer Satz kommt dazu; aus der Datei entfernte bleiben bestehen und werden genannt", (t) => {
  const { db, datei } = setup(t);
  schreibe(datei, [satzA(), satzB()]);
  importVerlegeregelnSeed(db, datei);

  const satzC = { material_ids: [], produkt: "Testplatte C", hersteller: "Testhersteller", anwendung: "decke" };
  schreibe(datei, [satzB(), satzC]);
  const ergebnis = importVerlegeregelnSeed(db, datei);
  assert.equal(ergebnis.neu, 1);
  assert.equal(ergebnis.aktualisiert, 0);
  assert.equal(ergebnis.uebersprungen, 1);
  assert.deepEqual(ergebnis.entfallen, [`"Testhersteller Testplatte A" [${ID_A}]`]);
  assert.equal(getVerlegeregel(db, ID_A).version, 1, "bleibt bestehen");
  assert.deepEqual(
    listVerlegeregeln(db).map((r) => r.id),
    [ID_A, ID_B, "vr-testhersteller-testplatte-c-decke"],
  );

  // Ein vom Nutzer gelöschter Satz, der auch in der Datei fehlt, wird nicht genannt.
  deleteVerlegeregel(db, ID_A);
  assert.deepEqual(importVerlegeregelnSeed(db, datei).entfallen, []);
});

test("Seed: ein schon vorhandener eigener Satz wird auch von einer geänderten Datei nicht angefasst", (t) => {
  const { db, datei } = setup(t);
  createVerlegeregel(db, { ...satzB(), id: ID_B, verband: "Eigener Verband" }, "Jörg Test");
  schreibe(datei, [satzB()]);
  importVerlegeregelnSeed(db, datei);
  assert.equal(pruefsummeImLog(db, ID_B), null);
  schreibe(datei, [{ ...satzB(), verband: "Testverband berichtigt" }]);
  assert.equal(importVerlegeregelnSeed(db, datei).aktualisiert, 0);
  const b = getVerlegeregel(db, ID_B);
  assert.equal(b.verband, "Eigener Verband");
  assert.equal(b.herkunft, "nutzer");
  assert.equal(b.version, 1);
});

test("HTTP: Seed beim Start, lesen, anlegen, ändern, löschen", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "metis-vrhttp-"));
  const seedDir = join(dir, "seed");
  mkdirSync(seedDir);
  writeFileSync(join(seedDir, "testmaterialien.json"), JSON.stringify([{ id: "testmaterial-a", name: "Testmaterial A" }]));
  schreibe(join(seedDir, VERLEGEREGELN_DATEI), [satzA(), satzB()]);
  const app = await buildApp({ dataDir: join(dir, "data"), seedDir, webDir: join(dir, "kein-web") });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const USER = { "x-metis-user": encodeURIComponent("Jörg Test") };

  const materialien = (await app.inject({ method: "GET", url: "/api/materials" })).json() as MaterialRecord[];
  assert.deepEqual(
    materialien.map((m) => m.id),
    ["testmaterial-a"],
    "die Regeldatei erzeugt keine Materialien",
  );

  const liste = await app.inject({ method: "GET", url: "/api/verlegeregeln" });
  assert.equal(liste.statusCode, 200);
  const regeln = liste.json() as VerlegeregelRecord[];
  assert.deepEqual(
    regeln.map((r) => r.id),
    [ID_A, ID_B],
  );
  assert.deepEqual(regeln[0]!["test_zusatzfeld"], { tief: [1, null, { x: true }] });
  assert.equal(regeln[0]!.herkunft, "seed");

  const geaendert = await app.inject({
    method: "PUT",
    url: `/api/verlegeregeln/${ID_A}`,
    headers: USER,
    payload: { ...regeln[0]!, verband: "Testverband 2" },
  });
  assert.equal(geaendert.statusCode, 200);
  const a = geaendert.json() as VerlegeregelRecord;
  assert.equal(a.verband, "Testverband 2");
  assert.equal(a.geaendert, true);
  assert.equal(a.version, 2);
  assert.equal(a.geaendertVon, "Jörg Test");
  assert.deepEqual(a["test_zusatzfeld"], { tief: [1, null, { x: true }] });

  const angelegt = await app.inject({
    method: "POST",
    url: "/api/verlegeregeln",
    headers: USER,
    payload: { produkt: "Eigene Testplatte", hersteller: "Testhersteller", anwendung: "dach", material_ids: ["testmaterial-a"] },
  });
  assert.equal(angelegt.statusCode, 201);
  const neu = angelegt.json() as VerlegeregelRecord;
  assert.match(neu.id, /^[0-9a-z]{16}$/);
  assert.equal(neu.herkunft, "nutzer");
  assert.deepEqual(neu.zubehoer, []);

  const doppelt = await app.inject({ method: "POST", url: "/api/verlegeregeln", payload: { id: ID_B, produkt: "x" } });
  assert.equal(doppelt.statusCode, 409);

  const ungueltig = await app.inject({ method: "POST", url: "/api/verlegeregeln", payload: { material_ids: { a: 1 } } });
  assert.equal(ungueltig.statusCode, 400);
  assert.match((ungueltig.json() as ApiError).error.message, /material_ids/);
  const keinObjekt = await app.inject({ method: "POST", url: "/api/verlegeregeln", payload: [1] });
  assert.equal(keinObjekt.statusCode, 400);

  assert.equal((await app.inject({ method: "PUT", url: "/api/verlegeregeln/fehlt", payload: {} })).statusCode, 404);
  assert.equal((await app.inject({ method: "DELETE", url: `/api/verlegeregeln/${neu.id}` })).statusCode, 204);
  assert.equal((await app.inject({ method: "DELETE", url: `/api/verlegeregeln/${neu.id}` })).statusCode, 404);
});

test("HTTP: ohne Regeldatei startet der Server und liefert eine leere Liste", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "metis-vrleer-"));
  const seedDir = join(dir, "seed");
  mkdirSync(seedDir);
  const app = await buildApp({ dataDir: join(dir, "data"), seedDir, webDir: join(dir, "kein-web") });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const liste = await app.inject({ method: "GET", url: "/api/verlegeregeln" });
  assert.equal(liste.statusCode, 200);
  assert.deepEqual(liste.json(), []);
});

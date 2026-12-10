import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { ApiError, LibraryExportMitVerlegeregeln, LibraryImportResult } from "../../shared/api.ts";
import type { VerlegeregelRecord } from "../../shared/verlegeregeln.ts";
import { buildApp } from "../src/app.ts";
import { openDb, type Db } from "../src/db.ts";
import { exportLibrary, importLibrary } from "../src/store/library.ts";
import {
  createVerlegeregel,
  deleteVerlegeregel,
  duplicateVerlegeregel,
  findVerlegeregel,
  getVerlegeregel,
  importVerlegeregelnSeed,
  listVerlegeregeln,
  updateVerlegeregel,
  VERLEGEREGELN_DATEI,
} from "../src/store/verlegeregeln.ts";

// KÜNSTLICHE TESTDATEN: Alle Hersteller, Produkte und Zahlen in dieser Datei sind erfunden
// und ohne fachliche Bedeutung.

const ID_SEED = "vr-testhersteller-testplatte-s-boden";

function seedSatz(): Record<string, unknown> {
  return {
    material_ids: ["testmaterial-a"],
    produkt: "Testplatte S",
    hersteller: "Testhersteller",
    anwendung: "boden",
    mindestversatz_mm: 11,
    deckmass_je_dicke_mm: { "10": { l_mm: 99, b_mm: 49 } },
    zubehoer: [
      { name: "Testleiste", art: "leiste", material_id: "testmaterial-leiste", stossfuge_mm: { min: 1, max: 2 }, test_zusatz: [1, "x"] },
      { name: "Testschraube", art: "schraube", achsabstand_mm: 13 },
    ],
    hinweise: ["Testhinweis"],
    belege: [{ felder: ["mindestversatz_mm", "zubehoer[1].achsabstand_mm"], url: "https://example.invalid/test", titel: "Testbeleg", zitat: "Testzitat" }],
    test_zusatzfeld: { tief: [1, null, { x: true }] },
  };
}

function setup(t: TestContext): { db: Db; datei: string } {
  const dir = mkdtempSync(join(tmpdir(), "metis-vrb-"));
  const db = openDb(join(dir, "data"));
  const seedDir = join(dir, "seed");
  mkdirSync(seedDir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { db, datei: join(seedDir, VERLEGEREGELN_DATEI) };
}

function datei(regeln: unknown, mehr: Record<string, unknown> = {}): Record<string, unknown> {
  return { format: "metis-hpt", art: "bibliothek", version: 1, exportiertAm: "2026-01-01T00:00:00.000Z", materialien: [], aufbauten: [], verlegeregeln: regeln, ...mehr };
}

test("Duplizieren: neue Kennung, Produkt mit Kopie, eigener Satz, nichts geht verloren", (t) => {
  const { db, datei: seed } = setup(t);
  writeFileSync(seed, JSON.stringify([seedSatz()]));
  importVerlegeregelnSeed(db, seed);

  const kopie = duplicateVerlegeregel(db, ID_SEED, "Testnutzer");
  assert.notEqual(kopie.id, ID_SEED);
  assert.match(kopie.id, /^[0-9a-z]{16}$/);
  assert.equal(kopie.produkt, "Testplatte S (Kopie)");
  assert.equal(kopie.hersteller, "Testhersteller");
  assert.equal(kopie.herkunft, "nutzer");
  assert.equal(kopie.geaendert, false);
  assert.equal(kopie.version, 1);
  assert.equal(kopie.geaendertVon, "Testnutzer");
  const vorlage = getVerlegeregel(db, ID_SEED);
  assert.deepEqual(kopie.zubehoer, vorlage.zubehoer);
  assert.deepEqual(kopie.belege, vorlage.belege);
  assert.deepEqual(kopie["test_zusatzfeld"], vorlage["test_zusatzfeld"]);
  assert.deepEqual(kopie.deckmass_je_dicke_mm, vorlage.deckmass_je_dicke_mm);
  // Die Vorlage bleibt ein ungeänderter Seed-Satz.
  assert.equal(vorlage.geaendert, false);
  assert.equal(vorlage.version, 1);
  assert.equal(listVerlegeregeln(db).length, 2);

  assert.throws(() => duplicateVerlegeregel(db, "fehlt", "Testnutzer"), /Regelsatz/);
});

test("Ändern von Hand: Zubehör, Belege und Zusatzfelder bleiben; der Seed überschreibt den Satz nicht mehr", (t) => {
  const { db, datei: seed } = setup(t);
  writeFileSync(seed, JSON.stringify([seedSatz()]));
  importVerlegeregelnSeed(db, seed);

  const alt = getVerlegeregel(db, ID_SEED);
  const neu = updateVerlegeregel(
    db,
    ID_SEED,
    {
      ...alt,
      randabstand_mm: 12,
      // Zubehör getauscht, Beleg mitgeführt (so schickt es die Oberfläche).
      zubehoer: [alt.zubehoer[1], alt.zubehoer[0]],
      belege: [{ ...alt.belege[0], felder: ["mindestversatz_mm", "zubehoer[0].achsabstand_mm"] }],
    },
    "Testnutzer",
  );
  assert.equal(neu.geaendert, true);
  assert.equal(neu.herkunft, "seed");
  assert.equal(neu.version, 2);
  assert.equal(neu.randabstand_mm, 12);
  assert.deepEqual(neu.zubehoer[1], alt.zubehoer[0], "Zusatzfelder am Zubehör bleiben erhalten");
  assert.deepEqual(neu.belege[0]!.felder, ["mindestversatz_mm", "zubehoer[0].achsabstand_mm"]);
  assert.deepEqual(neu["test_zusatzfeld"], { tief: [1, null, { x: true }] });

  // Die Seed-Datei ändert sich: Der von Hand geänderte Satz bleibt.
  writeFileSync(seed, JSON.stringify([{ ...seedSatz(), mindestversatz_mm: 99 }]));
  const r = importVerlegeregelnSeed(db, seed);
  assert.equal(r.aktualisiert, 0);
  assert.equal(getVerlegeregel(db, ID_SEED).mindestversatz_mm, 11);
  assert.equal(getVerlegeregel(db, ID_SEED).randabstand_mm, 12);

  // Gelöscht bleibt gelöscht.
  deleteVerlegeregel(db, ID_SEED);
  assert.equal(importVerlegeregelnSeed(db, seed).neu, 0);
  assert.equal(findVerlegeregel(db, ID_SEED), undefined);
});

test("Ungültiges wird beim Anlegen und Ändern abgelehnt", (t) => {
  const { db } = setup(t);
  const r = createVerlegeregel(db, { produkt: "Testplatte" }, "Testnutzer");
  assert.throws(() => updateVerlegeregel(db, r.id, { material_ids: { a: 1 } }, "Testnutzer"), /material_ids/);
  assert.throws(() => updateVerlegeregel(db, r.id, "kein Objekt", "Testnutzer"), /Objekt/);
  assert.equal(getVerlegeregel(db, r.id).version, 1);
});

test("Bibliotheks-Export enthält die Verlegeregeln ohne Verwaltungsfelder", (t) => {
  const { db, datei: seed } = setup(t);
  writeFileSync(seed, JSON.stringify([seedSatz()]));
  importVerlegeregelnSeed(db, seed);
  const eigene = createVerlegeregel(db, { produkt: "Eigene Testplatte", belege: [] }, "Testnutzer");

  const exp = exportLibrary(db);
  assert.deepEqual(exp.verlegeregeln.map((r) => r.id).sort(), [eigene.id, ID_SEED].sort());
  const s = exp.verlegeregeln.find((r) => r.id === ID_SEED)!;
  for (const k of ["herkunft", "geaendert", "version", "geaendertVon", "geaendertAm"]) assert.equal(k in s, false, k);
  assert.deepEqual(s, { ...seedSatz(), id: ID_SEED });
});

test("Bibliotheks-Import: Rundreise in eine leere Datenbank, Modus neu und alle wie bei Materialien", (t) => {
  const quelle = setup(t);
  writeFileSync(quelle.datei, JSON.stringify([seedSatz()]));
  importVerlegeregelnSeed(quelle.db, quelle.datei);
  const exp = JSON.parse(JSON.stringify(exportLibrary(quelle.db))) as LibraryExportMitVerlegeregeln;

  const ziel = setup(t);
  const erst = importLibrary(ziel.db, exp, "neu", "Testnutzer");
  assert.deepEqual(erst, {
    materialienNeu: 0,
    materialienErsetzt: 0,
    materialienUebersprungen: 0,
    aufbautenNeu: 0,
    aufbautenErsetzt: 0,
    aufbautenUebersprungen: 0,
    verlegeregelnNeu: 1,
    verlegeregelnErsetzt: 0,
    verlegeregelnUebersprungen: 0,
    // Ebenso die Liste der Einrichtung (Möbel), seit 0.24.0.
    einrichtungNeu: 0,
    einrichtungErsetzt: 0,
    einrichtungUebersprungen: 0,
  });
  const angelegt = getVerlegeregel(ziel.db, ID_SEED);
  assert.equal(angelegt.herkunft, "nutzer");
  assert.equal(angelegt.version, 1);
  assert.deepEqual(exportLibrary(ziel.db).verlegeregeln, exp.verlegeregeln, "nach der Rundreise unverändert");

  // Modus neu: vorhandene Kennung wird übersprungen.
  const geaendert = datei([{ ...exp.verlegeregeln![0]!, mindestversatz_mm: 22 }, { id: "vr-test-neu", produkt: "Testplatte N" }]);
  const neu = importLibrary(ziel.db, geaendert, "neu", "Testnutzer");
  assert.equal(neu.verlegeregelnNeu, 1);
  assert.equal(neu.verlegeregelnUebersprungen, 1);
  assert.equal(getVerlegeregel(ziel.db, ID_SEED).mindestversatz_mm, 11);

  // Modus alle: vorhandene Kennung wird ersetzt.
  const alle = importLibrary(ziel.db, geaendert, "alle", "Zweiter Testnutzer");
  assert.equal(alle.verlegeregelnNeu, 0);
  assert.equal(alle.verlegeregelnErsetzt, 2);
  const ersetzt = getVerlegeregel(ziel.db, ID_SEED);
  assert.equal(ersetzt.mindestversatz_mm, 22);
  assert.equal(ersetzt.version, 2);
  assert.equal(ersetzt.geaendertVon, "Zweiter Testnutzer");
});

test("Bibliotheks-Import mit Modus alle macht einen Seed-Satz zum geänderten; der Seed zieht ihn nicht mehr nach", (t) => {
  const { db, datei: seed } = setup(t);
  writeFileSync(seed, JSON.stringify([seedSatz()]));
  importVerlegeregelnSeed(db, seed);
  importLibrary(db, datei([{ ...seedSatz(), id: ID_SEED, mindestversatz_mm: 33 }]), "alle", "Testnutzer");
  const r = getVerlegeregel(db, ID_SEED);
  assert.equal(r.herkunft, "seed");
  assert.equal(r.geaendert, true);
  writeFileSync(seed, JSON.stringify([{ ...seedSatz(), mindestversatz_mm: 99 }]));
  importVerlegeregelnSeed(db, seed);
  assert.equal(getVerlegeregel(db, ID_SEED).mindestversatz_mm, 33);
});

test("Bibliotheks-Import: alte Datei ohne Verlegeregeln wird gelesen und lässt die Verlegeregeln unberührt", (t) => {
  const { db } = setup(t);
  const eigene = createVerlegeregel(db, { produkt: "Eigene Testplatte" }, "Testnutzer");
  const alt = { format: "metis-hpt", art: "bibliothek", version: 1, exportiertAm: "2026-01-01T00:00:00.000Z", materialien: [], aufbauten: [] };
  for (const modus of ["neu", "alle"] as const) {
    const r = importLibrary(db, alt, modus, "Testnutzer");
    assert.deepEqual(r, {
      materialienNeu: 0,
      materialienErsetzt: 0,
      materialienUebersprungen: 0,
      aufbautenNeu: 0,
      aufbautenErsetzt: 0,
      aufbautenUebersprungen: 0,
    });
  }
  assert.deepEqual(
    listVerlegeregeln(db).map((r) => [r.id, r.version]),
    [[eigene.id, 1]],
  );
});

test("Bibliotheks-Import: kaputte Verlegeregeln lehnen die ganze Datei ab (alles oder nichts)", (t) => {
  const { db } = setup(t);
  const material = { id: "testmaterial-import", name: "Testmaterial Import", kategorie: "Test" };
  const faelle: [unknown, RegExp][] = [
    ["keine Liste", /verlegeregeln.*Liste/],
    [[{ id: "vr-test-1", produkt: "Testplatte" }, 7], /Verlegeregel 2/],
    [[{ id: "vr-test-1", material_ids: { a: 1 } }], /Verlegeregel 1.*material_ids/],
    [[{ id: "vr-test-1", produkt: "Testplatte 1" }, { id: "vr-test-1", produkt: "Testplatte 2" }], /mehrfach/],
  ];
  for (const [regeln, meldung] of faelle) {
    assert.throws(() => importLibrary(db, datei(regeln, { materialien: [material] }), "alle", "Testnutzer"), meldung);
  }
  assert.equal(listVerlegeregeln(db).length, 0);
  assert.equal(exportLibrary(db).materialien.length, 0, "auch das Material der abgelehnten Datei ist nicht angelegt");

  // Ein kaputtes Material nimmt auch die Verlegeregeln nicht an.
  assert.throws(() => importLibrary(db, datei([{ id: "vr-test-1", produkt: "Testplatte" }], { materialien: [{ id: "x" }] }), "neu", "Testnutzer"));
  assert.equal(listVerlegeregeln(db).length, 0);
});

test("HTTP: duplizieren, Export und Import mit Verlegeregeln", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "metis-vrbhttp-"));
  const seedDir = join(dir, "seed");
  mkdirSync(seedDir);
  writeFileSync(join(seedDir, VERLEGEREGELN_DATEI), JSON.stringify([seedSatz()]));
  const app = await buildApp({ dataDir: join(dir, "data"), seedDir, webDir: join(dir, "kein-web") });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const USER = { "x-metis-user": encodeURIComponent("Jörg Test") };

  const dup = await app.inject({ method: "POST", url: `/api/verlegeregeln/${ID_SEED}/duplicate`, headers: USER });
  assert.equal(dup.statusCode, 201);
  const kopie = dup.json() as VerlegeregelRecord;
  assert.equal(kopie.produkt, "Testplatte S (Kopie)");
  assert.equal(kopie.herkunft, "nutzer");
  assert.equal(kopie.geaendertVon, "Jörg Test");
  assert.equal((await app.inject({ method: "POST", url: "/api/verlegeregeln/fehlt/duplicate" })).statusCode, 404);

  const exp = (await app.inject({ method: "GET", url: "/api/library/export" })).json() as LibraryExportMitVerlegeregeln;
  assert.equal(exp.verlegeregeln!.length, 2);

  assert.equal((await app.inject({ method: "DELETE", url: `/api/verlegeregeln/${kopie.id}` })).statusCode, 204);
  const imp = await app.inject({ method: "POST", url: "/api/library/import?modus=neu", headers: USER, payload: exp });
  assert.equal(imp.statusCode, 200);
  const ergebnis = imp.json() as LibraryImportResult;
  assert.equal(ergebnis.verlegeregelnNeu, 1);
  assert.equal(ergebnis.verlegeregelnUebersprungen, 1);

  const kaputt = await app.inject({ method: "POST", url: "/api/library/import", payload: { ...exp, verlegeregeln: [3] } });
  assert.equal(kaputt.statusCode, 400);
  assert.match((kaputt.json() as ApiError).error.message, /Verlegeregel 1/);
});

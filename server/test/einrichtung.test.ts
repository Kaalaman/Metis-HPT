import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { LibraryExportMitVerlegeregeln, LibraryImportResult } from "../../shared/api.ts";
import type { EinrichtungRecord } from "../../shared/einrichtung.ts";
import { buildApp } from "../src/app.ts";
import { openDb, type Db } from "../src/db.ts";
import {
  createEinrichtung,
  EINRICHTUNG_DATEI,
  findEinrichtung,
  importEinrichtungSeed,
  listEinrichtung,
  updateEinrichtung,
} from "../src/store/einrichtung.ts";

// KÜNSTLICHE TESTDATEN: Namen und Maße in dieser Datei sind ohne fachliche Bedeutung.

function setup(t: TestContext): { db: Db; datei: string } {
  const dir = mkdtempSync(join(tmpdir(), "metis-einr-"));
  const db = openDb(join(dir, "data"));
  const seedDir = join(dir, "seed");
  mkdirSync(seedDir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { db, datei: join(seedDir, EINRICHTUNG_DATEI) };
}

const satz = (id: string, name: string, breite_cm = 10) => ({ id, name, kategorie: "Test", breite_cm, tiefe_cm: 20, hoehe_cm: null, symbol: "bett", richtwert: true, hinweis: "Richtwert" });

test("Seed: anlegen, nachziehen, Nutzeränderung und Löschung bleiben", (t) => {
  const { db, datei } = setup(t);
  writeFileSync(datei, JSON.stringify([satz("a", "A"), satz("b", "B"), { id: "kaputt", name: "K" }]));
  const r1 = importEinrichtungSeed(db, datei);
  assert.equal(r1.neu, 2);
  assert.equal(r1.fehler.length, 1);
  assert.equal(findEinrichtung(db, "a")?.herkunft, "seed");

  // Nutzer ändert b; die Datei ändert a und b.
  updateEinrichtung(db, "b", { ...satz("b", "B von Hand"), breite_cm: 11 }, "Test");
  writeFileSync(datei, JSON.stringify([satz("a", "A neu", 12), satz("b", "B neu", 13)]));
  const r2 = importEinrichtungSeed(db, datei);
  assert.equal(r2.aktualisiert, 1);
  assert.equal(findEinrichtung(db, "a")?.name, "A neu");
  assert.equal(findEinrichtung(db, "a")?.version, 2);
  assert.equal(findEinrichtung(db, "a")?.geaendert, false);
  assert.equal(findEinrichtung(db, "b")?.name, "B von Hand");

  // Unveränderte Datei: nichts geschrieben.
  const r3 = importEinrichtungSeed(db, datei);
  assert.equal(r3.aktualisiert + r3.neu, 0);

  // Gelöscht kommt nicht wieder; entfallen wird genannt.
  db.sqlite.prepare("DELETE FROM einrichtung WHERE id = 'a'").run();
  writeFileSync(datei, JSON.stringify([satz("a", "A neu", 12)]));
  const r4 = importEinrichtungSeed(db, datei);
  assert.equal(findEinrichtung(db, "a"), undefined);
  assert.deepEqual(r4.entfallen, ['"B von Hand" [b]']);
});

test("Anlegen vergibt eine Kennung, doppelte Kennung ist ein Konflikt, ungültige Maße 400", (t) => {
  const { db } = setup(t);
  const e = createEinrichtung(db, { name: "Tisch", breite_cm: 100, tiefe_cm: 60 }, "Test");
  assert.ok(e.id.length > 0);
  assert.equal(e.herkunft, "nutzer");
  assert.throws(() => createEinrichtung(db, { id: e.id, name: "X", breite_cm: 1, tiefe_cm: 1 }, "Test"), /gibt es schon/);
  assert.throws(() => createEinrichtung(db, { name: "X", breite_cm: -1, tiefe_cm: 1 }, "Test"), /breite_cm/);
  assert.equal(listEinrichtung(db).length, 1);
});

test("HTTP: mitgelieferter Seed, Bearbeiten, Kopie, Löschen, Export und Import", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "metis-einr-http-"));
  // Echter Seed-Ordner: die mitgelieferte Einrichtung wird eingelesen.
  const app = await buildApp({ dataDir: join(dir, "data"), webDir: join(dir, "kein-web") });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const USER = { "x-metis-user": encodeURIComponent("Test") };

  const liste = (await app.inject({ method: "GET", url: "/api/einrichtung" })).json() as EinrichtungRecord[];
  assert.ok(liste.length >= 10);
  assert.ok(liste.every((e) => e.herkunft === "seed" && e.richtwert));
  const wc = liste.find((e) => e.symbol === "wc");
  assert.ok(wc);

  const put = await app.inject({ method: "PUT", url: `/api/einrichtung/${wc.id}`, headers: USER, payload: { ...wc, breite_cm: 40, richtwert: false } });
  assert.equal(put.statusCode, 200);
  const neu = put.json() as EinrichtungRecord;
  assert.equal(neu.breite_cm, 40);
  assert.equal(neu.geaendert, true);
  assert.equal(neu.version, 2);

  const dup = await app.inject({ method: "POST", url: `/api/einrichtung/${wc.id}/duplicate`, headers: USER });
  assert.equal(dup.statusCode, 201);
  const kopie = dup.json() as EinrichtungRecord;
  assert.match(kopie.name, /\(Kopie\)$/);

  const exp = (await app.inject({ method: "GET", url: "/api/library/export" })).json() as LibraryExportMitVerlegeregeln;
  assert.ok(exp.einrichtung?.some((e) => e.id === kopie.id));

  assert.equal((await app.inject({ method: "DELETE", url: `/api/einrichtung/${kopie.id}` })).statusCode, 204);
  assert.equal((await app.inject({ method: "DELETE", url: `/api/einrichtung/${kopie.id}` })).statusCode, 404);

  const imp = await app.inject({ method: "POST", url: "/api/library/import?modus=neu", headers: USER, payload: exp });
  assert.equal(imp.statusCode, 200);
  const ergebnis = imp.json() as LibraryImportResult;
  assert.equal(ergebnis.einrichtungNeu, 1);
  assert.equal(ergebnis.einrichtungUebersprungen, liste.length);

  const kaputt = await app.inject({ method: "POST", url: "/api/library/import", headers: USER, payload: { ...exp, einrichtung: [{ id: "x", name: "X" }] } });
  assert.equal(kaputt.statusCode, 400);
});

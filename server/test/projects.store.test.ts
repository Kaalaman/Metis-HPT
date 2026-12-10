import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { ProjectExport } from "../../shared/api.ts";
import { GESCHOSS, STANDARD_GESCHOSSE } from "../../shared/model.ts";
import { HttpError } from "../src/context.ts";
import { openDb, type Db } from "../src/db.ts";
import { applyOps, listElements } from "../src/store/elements.ts";
import {
  createProject,
  createSave,
  deleteProject,
  deleteSave,
  duplicateProject,
  duplicateSave,
  exportProject,
  exportSave,
  getProject,
  importProject,
  listProjects,
  listUsers,
  parseProjectExport,
  updateProject,
  updateSave,
  upsertUser,
} from "../src/store/projects.ts";

function testDb(t: TestContext): Db {
  const dir = mkdtempSync(join(tmpdir(), "metis-projects-"));
  const db = openDb(dir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return db;
}

function isHttpError(status: number, teil?: RegExp): (error: unknown) => boolean {
  return (error) => {
    assert.ok(error instanceof HttpError, `HttpError erwartet, war: ${String(error)}`);
    assert.equal(error.status, status);
    if (teil) assert.match(error.message, teil);
    return true;
  };
}

function count(db: Db, table: string): number {
  return db.sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get()!["n"] as number;
}

/** Künstliche Bibliothekseinträge direkt in die Tabellen schreiben (ohne store/library.ts). */
function insertMaterial(db: Db, id: string, name: string, herkunft = "seed"): void {
  const data = { id, name, kategorie: "Testkategorie", hersteller: null, quellen: [], hinweis: null };
  db.sqlite
    .prepare(
      `INSERT INTO materials (id, name, kategorie, data, herkunft, geaendert, version, updated_by, updated_at)
       VALUES (?, ?, 'Testkategorie', ?, ?, 0, 1, 'test', '2000-01-01T00:00:00.000Z')`,
    )
    .run(id, name, JSON.stringify(data), herkunft);
}

function insertAufbau(db: Db, id: string, name: string, materialIds: string[]): void {
  const data = {
    id,
    name,
    flaechenart: "wand",
    schichten: materialIds.map((materialId) => ({ materialId, dicke_mm: 10 })),
    hinweis: null,
  };
  db.sqlite
    .prepare(
      `INSERT INTO assemblies (id, name, flaechenart, data, herkunft, geaendert, version, updated_by, updated_at)
       VALUES (?, ?, 'wand', ?, 'seed', 0, 1, 'test', '2000-01-01T00:00:00.000Z')`,
    )
    .run(id, name, JSON.stringify(data));
}

function gueltigeDatei(): ProjectExport {
  return {
    format: "metis-hpt",
    art: "projekt",
    version: 1,
    exportiertAm: "2000-01-01T00:00:00.000Z",
    projekt: {
      name: "Testhaus",
      description: "",
      saves: [{ name: "Stand", note: "", elements: [{ id: "e1", type: "test", data: { a: 1 } }] }],
    },
    bibliothek: { materialien: [], aufbauten: [] },
  };
}

test("Projekt anlegen: Erster Stand mit Standard-Geschossen", (t) => {
  const db = testDb(t);
  const p = createProject(db, { name: "  Testhaus  ", description: " Beschreibung " }, "Anna");

  assert.equal(p.name, "Testhaus");
  assert.equal(p.description, "Beschreibung");
  assert.equal(p.updatedBy, "Anna");
  assert.equal(p.saves.length, 1);
  const save = p.saves[0]!;
  assert.equal(save.name, "Erster Stand");
  assert.equal(save.projectId, p.id);
  assert.equal(save.note, "");
  assert.equal(save.elementCount, STANDARD_GESCHOSSE.length);

  const elements = listElements(db, save.id);
  assert.equal(elements.length, STANDARD_GESCHOSSE.length);
  assert.ok(elements.every((e) => e.type === GESCHOSS && e.id.length > 0));
  assert.deepEqual(
    elements.map((e) => e.data),
    STANDARD_GESCHOSSE.map((g) => ({ ...g })),
  );
  assert.deepEqual(getProject(db, p.id), p);
});

test("Projekt anlegen: Raumhöhe aus den Einstellungen ersetzt die des Erdgeschosses", (t) => {
  const db = testDb(t);
  const p = createProject(db, { name: "Testhaus", geschosshoehe_cm: 265 }, "Anna");
  const elements = listElements(db, p.saves[0]!.id);
  assert.deepEqual(
    elements.map((e) => e.data),
    STANDARD_GESCHOSSE.map((g) => ({ ...g, hoehe_cm: 265 })),
  );
});

test("Projekt anlegen: leerer Name wird abgelehnt, zu langer gekürzt", (t) => {
  const db = testDb(t);
  assert.throws(() => createProject(db, { name: "   " }, "Anna"), isHttpError(400));
  assert.equal(count(db, "projects"), 0);
  const p = createProject(db, { name: "x".repeat(500) }, "Anna");
  assert.equal(p.name.length, 200);
  assert.equal(p.description, "");
});

test("Projekt umbenennen pflegt updated_at/updated_by und lässt fehlende Felder stehen", (t) => {
  const db = testDb(t);
  const p = createProject(db, { name: "Alt", description: "bleibt" }, "Anna");
  const q = updateProject(db, p.id, { name: " Neu " }, "Bernd");
  assert.equal(q.name, "Neu");
  assert.equal(q.description, "bleibt");
  assert.equal(q.updatedBy, "Bernd");
  assert.equal(q.createdAt, p.createdAt);
  assert.ok(q.updatedAt >= p.updatedAt);

  const r = updateProject(db, p.id, { description: "" }, "Anna");
  assert.equal(r.name, "Neu");
  assert.equal(r.description, "");

  assert.throws(() => updateProject(db, p.id, { name: " " }, "Anna"), isHttpError(400));
  assert.throws(() => updateProject(db, "gibtsnicht", { name: "x" }, "Anna"), isHttpError(404));
  assert.equal(getProject(db, p.id).name, "Neu");
});

test("Projekte: zuletzt geändertes zuerst", (t) => {
  const db = testDb(t);
  const a = createProject(db, { name: "A" }, "Anna");
  const b = createProject(db, { name: "B" }, "Anna");
  const c = createProject(db, { name: "C" }, "Anna");
  assert.deepEqual(listProjects(db).map((p) => p.name), ["C", "B", "A"]);

  // Feste Zeitpunkte, damit der Test nicht von der Uhr abhängt.
  const set = db.sqlite.prepare("UPDATE projects SET updated_at = ? WHERE id = ?");
  set.run("2001-01-01T00:00:00.000Z", a.id);
  set.run("2003-01-01T00:00:00.000Z", b.id);
  set.run("2002-01-01T00:00:00.000Z", c.id);
  assert.deepEqual(listProjects(db).map((p) => p.name), ["B", "C", "A"]);
});

test("Speicherstand anlegen (leer und als Kopie), umbenennen, Reihenfolge neuester zuerst", (t) => {
  const db = testDb(t);
  const p = createProject(db, { name: "Testhaus" }, "Anna");
  const erster = p.saves[0]!;

  const leer = createSave(db, p.id, { name: " Leer ", note: " Notiz " }, "Bernd");
  assert.equal(leer.name, "Leer");
  assert.equal(leer.note, "Notiz");
  assert.equal(leer.projectId, p.id);
  assert.equal(leer.elementCount, 0);
  assert.equal(leer.updatedBy, "Bernd");

  const kopie = createSave(db, p.id, { name: "Kopie", fromSaveId: erster.id }, "Bernd");
  assert.equal(kopie.elementCount, erster.elementCount);

  const jetzt = getProject(db, p.id);
  assert.deepEqual(jetzt.saves.map((s) => s.name), ["Kopie", "Leer", "Erster Stand"]);
  assert.equal(jetzt.updatedBy, "Bernd");

  const umbenannt = updateSave(db, leer.id, { name: "Variante", note: "" }, "Anna");
  assert.equal(umbenannt.name, "Variante");
  assert.equal(umbenannt.note, "");
  assert.equal(umbenannt.updatedBy, "Anna");
  assert.equal(getProject(db, p.id).updatedBy, "Anna");

  assert.throws(() => createSave(db, p.id, { name: "" }, "Anna"), isHttpError(400));
  assert.throws(() => createSave(db, "gibtsnicht", { name: "x" }, "Anna"), isHttpError(404));
  assert.throws(
    () => createSave(db, p.id, { name: "x", fromSaveId: "gibtsnicht" }, "Anna"),
    isHttpError(404),
  );
  assert.throws(() => updateSave(db, leer.id, { name: "  " }, "Anna"), isHttpError(400));
  assert.throws(() => updateSave(db, "gibtsnicht", { name: "x" }, "Anna"), isHttpError(404));

  const anderes = createProject(db, { name: "Anderes" }, "Anna");
  assert.throws(
    () => createSave(db, anderes.id, { name: "x", fromSaveId: erster.id }, "Anna"),
    isHttpError(400, /anderen Projekt/),
  );
  assert.equal(getProject(db, anderes.id).saves.length, 1);
});

test("Speicherstand duplizieren: Elemente kopiert, Kopie unabhängig vom Original", (t) => {
  const db = testDb(t);
  const p = createProject(db, { name: "Testhaus" }, "Anna");
  const original = p.saves[0]!;
  applyOps(db, original.id, [{ op: "put", id: "w1", type: "wand", data: { laenge: 100 } }], "Anna");
  applyOps(db, original.id, [{ op: "put", id: "w1", type: "wand", data: { laenge: 200 } }], "Anna");

  const kopie = duplicateSave(db, original.id, "Bernd");
  assert.equal(kopie.name, "Erster Stand (Kopie)");
  assert.equal(kopie.projectId, p.id);
  assert.notEqual(kopie.id, original.id);
  assert.equal(kopie.elementCount, original.elementCount + 1);

  const kopiert = listElements(db, kopie.id);
  assert.deepEqual(
    kopiert.map(({ id, type, data }) => ({ id, type, data })),
    listElements(db, original.id).map(({ id, type, data }) => ({ id, type, data })),
  );
  assert.ok(kopiert.every((e) => e.version === 1 && e.updatedBy === "Bernd"));

  // Änderungen an der Kopie lassen das Original in Ruhe und umgekehrt.
  applyOps(
    db,
    kopie.id,
    [
      { op: "put", id: "w1", type: "wand", data: { laenge: 999 } },
      { op: "put", id: "w2", type: "wand", data: {} },
    ],
    "Bernd",
  );
  applyOps(db, original.id, [{ op: "del", id: "w1" }], "Anna");
  const o = listElements(db, original.id);
  const k = listElements(db, kopie.id);
  assert.equal(o.find((e) => e.id === "w1"), undefined);
  assert.equal(o.find((e) => e.id === "w2"), undefined);
  assert.deepEqual(k.find((e) => e.id === "w1")?.data, { laenge: 999 });
  assert.ok(k.find((e) => e.id === "w2"));

  assert.throws(() => duplicateSave(db, "gibtsnicht", "Anna"), isHttpError(404));
});

test("Projekt duplizieren: alle Speicherstände mit Elementen, gleiche Reihenfolge", (t) => {
  const db = testDb(t);
  const p = createProject(db, { name: "Testhaus", description: "Text" }, "Anna");
  const zweiter = createSave(db, p.id, { name: "Zweiter", note: "n" }, "Anna");
  applyOps(db, zweiter.id, [{ op: "put", id: "w1", type: "wand", data: { a: 1 } }], "Anna");

  const kopie = duplicateProject(db, p.id, "Bernd");
  assert.notEqual(kopie.id, p.id);
  assert.equal(kopie.name, "Testhaus (Kopie)");
  assert.equal(kopie.description, "Text");
  assert.equal(kopie.updatedBy, "Bernd");
  assert.deepEqual(kopie.saves.map((s) => s.name), ["Zweiter", "Erster Stand"]);
  assert.deepEqual(kopie.saves.map((s) => s.note), ["n", ""]);
  assert.deepEqual(kopie.saves.map((s) => s.elementCount), [1, STANDARD_GESCHOSSE.length]);
  assert.ok(kopie.saves.every((s) => s.projectId === kopie.id));

  // unabhängig vom Original
  applyOps(db, kopie.saves[0]!.id, [{ op: "del", id: "w1" }], "Bernd");
  assert.equal(listElements(db, zweiter.id).length, 1);
  deleteProject(db, p.id);
  assert.equal(getProject(db, kopie.id).saves.length, 2);

  assert.throws(() => duplicateProject(db, "gibtsnicht", "Anna"), isHttpError(404));
});

test("Löschen: Kaskade auf Speicherstände und Elemente; letzter Stand darf weg", (t) => {
  const db = testDb(t);
  const p = createProject(db, { name: "Testhaus" }, "Anna");
  const bleibt = createProject(db, { name: "Bleibt" }, "Anna");
  const erster = p.saves[0]!;
  const zweiter = duplicateSave(db, erster.id, "Anna");
  const proStand = STANDARD_GESCHOSSE.length;
  assert.equal(count(db, "elements"), 3 * proStand);

  deleteSave(db, zweiter.id, "Bernd");
  assert.equal(count(db, "elements"), 2 * proStand);
  assert.throws(() => listElements(db, zweiter.id));
  assert.throws(() => deleteSave(db, zweiter.id, "Bernd"), isHttpError(404));
  assert.equal(getProject(db, p.id).updatedBy, "Bernd");

  // Der letzte Speicherstand darf gelöscht werden; das Projekt bleibt ohne Stand.
  deleteSave(db, erster.id, "Anna");
  assert.deepEqual(getProject(db, p.id).saves, []);

  const nochEiner = createSave(db, p.id, { name: "Neu" }, "Anna");
  applyOps(db, nochEiner.id, [{ op: "put", id: "w1", type: "wand", data: {} }], "Anna");
  assert.deepEqual(deleteProject(db, p.id), [nochEiner.id]);
  assert.throws(() => getProject(db, p.id), isHttpError(404));
  assert.throws(() => deleteProject(db, p.id), isHttpError(404));
  assert.equal(count(db, "saves"), 1);
  assert.equal(count(db, "elements"), proStand);
  assert.deepEqual(listProjects(db).map((x) => x.id), [bleibt.id]);
});

test("Nutzer: anlegen, zuletzt gesehen, Liste", (t) => {
  const db = testDb(t);
  const a = upsertUser(db, "  Anna   Beispiel ");
  assert.equal(a.name, "Anna Beispiel");
  assert.equal(a.createdAt, a.lastSeenAt);
  db.sqlite
    .prepare("UPDATE users SET created_at = ?, last_seen_at = ? WHERE name = ?")
    .run("2000-01-01T00:00:00.000Z", "2000-01-01T00:00:00.000Z", "Anna Beispiel");

  const wieder = upsertUser(db, "Anna Beispiel");
  assert.equal(wieder.createdAt, "2000-01-01T00:00:00.000Z");
  assert.ok(wieder.lastSeenAt > wieder.createdAt);

  upsertUser(db, "bernd");
  upsertUser(db, "Zoe");
  assert.deepEqual(listUsers(db).map((u) => u.name), ["Anna Beispiel", "bernd", "Zoe"]);
  assert.equal(upsertUser(db, "x".repeat(100)).name.length, 40);
  assert.throws(() => upsertUser(db, "   "), isHttpError(400));
});

test("Export → Import ergibt das gleiche Projekt als neues Projekt", (t) => {
  const db = testDb(t);
  const p = createProject(db, { name: "Testhaus", description: "Beschreibung" }, "Anna");
  const erster = p.saves[0]!;
  applyOps(
    db,
    erster.id,
    [
      { op: "put", id: "p1", type: "punkt", data: { x: 0, y: 12.5 } },
      { op: "put", id: "w1", type: "wand", data: { von: "p1", liste: [1, "zwei", null, { tief: true }] } },
    ],
    "Anna",
  );
  createSave(db, p.id, { name: "Variante", note: "mit Notiz", fromSaveId: erster.id }, "Anna");
  createSave(db, p.id, { name: "Leer" }, "Anna");

  const datei = exportProject(db, p.id);
  assert.equal(datei.format, "metis-hpt");
  assert.equal(datei.art, "projekt");
  assert.equal(datei.version, 1);
  assert.ok(!Number.isNaN(Date.parse(datei.exportiertAm)));
  assert.deepEqual(datei.projekt.saves.map((s) => s.name), ["Leer", "Variante", "Erster Stand"]);
  assert.deepEqual(datei.bibliothek, { materialien: [], aufbauten: [] });
  // Elemente ohne Verwaltungsfelder
  assert.deepEqual(Object.keys(datei.projekt.saves[2]!.elements[0]!).sort(), ["data", "id", "type"]);

  // Wie über das Netz: einmal durch JSON.
  const neu = importProject(db, JSON.parse(JSON.stringify(datei)) as unknown, "Bernd");
  assert.notEqual(neu.id, p.id);
  assert.equal(neu.name, "Testhaus");
  assert.equal(neu.description, "Beschreibung");
  assert.equal(neu.updatedBy, "Bernd");
  const alt = getProject(db, p.id);
  assert.deepEqual(
    neu.saves.map((s) => [s.name, s.note, s.elementCount]),
    alt.saves.map((s) => [s.name, s.note, s.elementCount]),
  );
  assert.ok(neu.saves.every((s) => s.projectId === neu.id && !alt.saves.some((a) => a.id === s.id)));

  const nochmal = exportProject(db, neu.id);
  assert.deepEqual(nochmal.projekt, datei.projekt);
  assert.deepEqual(nochmal.bibliothek, datei.bibliothek);
  assert.equal(listProjects(db).length, 2);
  // Das Original ist unverändert.
  assert.deepEqual(exportProject(db, p.id).projekt, datei.projekt);
});

test("Export eines einzelnen Speicherstands enthält nur diesen", (t) => {
  const db = testDb(t);
  const p = createProject(db, { name: "Testhaus" }, "Anna");
  const zweiter = createSave(db, p.id, { name: "Zweiter", note: "n" }, "Anna");
  applyOps(db, zweiter.id, [{ op: "put", id: "w1", type: "wand", data: { a: 1 } }], "Anna");

  const datei = exportSave(db, zweiter.id);
  assert.equal(datei.projekt.name, "Testhaus");
  assert.deepEqual(datei.projekt.saves, [
    { name: "Zweiter", note: "n", elements: [{ id: "w1", type: "wand", data: { a: 1 } }] },
  ]);
  assert.throws(() => exportSave(db, "gibtsnicht"), isHttpError(404));
  assert.throws(() => exportProject(db, "gibtsnicht"), isHttpError(404));

  const neu = importProject(db, datei, "Anna");
  assert.deepEqual(neu.saves.map((s) => s.name), ["Zweiter"]);
});

test("Export nimmt verwendete Aufbauten und Materialien mit, auch die der Schichten", (t) => {
  const db = testDb(t);
  insertMaterial(db, "mat-a", "Testmaterial A");
  insertMaterial(db, "mat-b", "Testmaterial B");
  insertMaterial(db, "mat-c", "Testmaterial C");
  insertMaterial(db, "mat-unbenutzt", "Testmaterial unbenutzt");
  insertAufbau(db, "auf-1", "Testaufbau 1", ["mat-a", "mat-b"]);
  insertAufbau(db, "auf-unbenutzt", "Testaufbau unbenutzt", ["mat-unbenutzt"]);

  const p = createProject(db, { name: "Testhaus" }, "Anna");
  const save = p.saves[0]!;
  applyOps(
    db,
    save.id,
    [
      { op: "put", id: "w1", type: "wand", data: { aufbauId: "auf-1" } },
      // tief verschachtelt, in Listen, und mit Verweisen ins Leere
      {
        op: "put",
        id: "r1",
        type: "raum",
        data: { flaechen: [{ boden: { belag: [{ materialId: "mat-c" }] } }, { aufbauId: "auf-weg" }] },
      },
      { op: "put", id: "o1", type: "objekt", data: { materialId: "mat-weg", aufbauId: 5, x: null } },
    ],
    "Anna",
  );

  const datei = exportProject(db, p.id);
  assert.deepEqual(datei.bibliothek.aufbauten.map((a) => a.id), ["auf-1"]);
  assert.deepEqual(datei.bibliothek.materialien.map((m) => m.id), ["mat-a", "mat-b", "mat-c"]);
  assert.equal(datei.bibliothek.materialien[0]!.name, "Testmaterial A");
  assert.deepEqual(datei.bibliothek.aufbauten[0]!.schichten, [
    { materialId: "mat-a", dicke_mm: 10 },
    { materialId: "mat-b", dicke_mm: 10 },
  ]);

  // Ein Speicherstand ohne Verweise nimmt nichts mit.
  const leer = createSave(db, p.id, { name: "Leer" }, "Anna");
  assert.deepEqual(exportSave(db, leer.id).bibliothek, { materialien: [], aufbauten: [] });
});

test("Import legt nur unbekannte Bibliothekseinträge an", (t) => {
  const quelle = testDb(t);
  insertMaterial(quelle, "mat-a", "Testmaterial A");
  insertMaterial(quelle, "mat-b", "Testmaterial B");
  insertAufbau(quelle, "auf-1", "Testaufbau 1", ["mat-a", "mat-b"]);
  insertAufbau(quelle, "auf-2", "Testaufbau 2", ["mat-a"]);
  const p = createProject(quelle, { name: "Testhaus" }, "Anna");
  applyOps(
    quelle,
    p.saves[0]!.id,
    [{ op: "put", id: "w1", type: "wand", data: { aufbauId: "auf-1", innen: { aufbauId: "auf-2" } } }],
    "Anna",
  );
  const datei = JSON.parse(JSON.stringify(exportProject(quelle, p.id))) as unknown;

  const ziel = testDb(t);
  // Gleiche Kennungen, aber dort schon vorhanden und anders benannt: bleiben unangetastet.
  insertMaterial(ziel, "mat-a", "Testmaterial A (hier geändert)");
  insertAufbau(ziel, "auf-2", "Testaufbau 2 (hier geändert)", []);

  importProject(ziel, datei, "Bernd");

  const materialien = ziel.sqlite
    .prepare("SELECT id, name, kategorie, data, herkunft, geaendert, version, updated_by FROM materials ORDER BY id")
    .all();
  assert.deepEqual(materialien.map((m) => m["id"]), ["mat-a", "mat-b"]);
  assert.equal(materialien[0]!["name"], "Testmaterial A (hier geändert)");
  assert.equal(materialien[0]!["herkunft"], "seed");
  const neuM = materialien[1]!;
  assert.equal(neuM["name"], "Testmaterial B");
  assert.equal(neuM["kategorie"], "Testkategorie");
  assert.equal(neuM["herkunft"], "nutzer");
  assert.equal(neuM["geaendert"], 0);
  assert.equal(neuM["version"], 1);
  assert.equal(neuM["updated_by"], "Bernd");
  assert.equal((JSON.parse(neuM["data"] as string) as { id: string }).id, "mat-b");

  const aufbauten = ziel.sqlite
    .prepare("SELECT id, name, flaechenart, data, herkunft, geaendert, version FROM assemblies ORDER BY id")
    .all();
  assert.deepEqual(aufbauten.map((a) => a["id"]), ["auf-1", "auf-2"]);
  assert.equal(aufbauten[1]!["name"], "Testaufbau 2 (hier geändert)");
  const neuA = aufbauten[0]!;
  assert.equal(neuA["name"], "Testaufbau 1");
  assert.equal(neuA["flaechenart"], "wand");
  assert.equal(neuA["herkunft"], "nutzer");
  assert.equal(neuA["geaendert"], 0);
  assert.equal(neuA["version"], 1);
  assert.equal((JSON.parse(neuA["data"] as string) as { schichten: unknown[] }).schichten.length, 2);

  // Zweiter Import derselben Datei: neues Projekt, aber keine doppelten Bibliothekseinträge.
  importProject(ziel, datei, "Bernd");
  assert.equal(count(ziel, "materials"), 2);
  assert.equal(count(ziel, "assemblies"), 2);
  assert.equal(count(ziel, "projects"), 2);
});

test("Import mit kaputter Datei wird mit verständlicher Meldung abgelehnt", (t) => {
  const db = testDb(t);
  const kaputt = (aendern: (d: Record<string, any>) => void): unknown => {
    const d = JSON.parse(JSON.stringify(gueltigeDatei())) as Record<string, any>;
    aendern(d);
    return d;
  };
  const faelle: [string, unknown, RegExp][] = [
    ["null", null, /keine Projektdatei/],
    ["Text", "hallo", /keine Projektdatei/],
    ["Liste", [], /keine Projektdatei/],
    ["leeres Objekt", {}, /Metis-HPT/],
    ["falsches Format", kaputt((d) => (d["format"] = "anderes")), /format/],
    ["Bibliotheksdatei", kaputt((d) => (d["art"] = "bibliothek")), /Bibliotheksdatei/],
    ["falsche Art", kaputt((d) => (d["art"] = "x")), /art/],
    ["neuere Version", kaputt((d) => (d["version"] = 2)), /Version 2/],
    ["Version als Text", kaputt((d) => (d["version"] = "1")), /Version/],
    ["projekt fehlt", kaputt((d) => delete d["projekt"]), /projekt/],
    ["Name fehlt", kaputt((d) => delete d["projekt"].name), /Projekt: Feld "name" fehlt/],
    ["Name leer", kaputt((d) => (d["projekt"].name = "  ")), /leer/],
    ["Name keine Text", kaputt((d) => (d["projekt"].name = 7)), /muss Text sein/],
    ["Beschreibung kein Text", kaputt((d) => (d["projekt"].description = {})), /description/],
    ["saves fehlt", kaputt((d) => delete d["projekt"].saves), /saves/],
    ["saves keine Liste", kaputt((d) => (d["projekt"].saves = {})), /saves/],
    ["save kein Objekt", kaputt((d) => (d["projekt"].saves[0] = 1)), /Speicherstand 1/],
    ["save ohne Name", kaputt((d) => delete d["projekt"].saves[0].name), /Speicherstand 1: Feld "name"/],
    ["note kein Text", kaputt((d) => (d["projekt"].saves[0].note = 1)), /note/],
    ["elements fehlt", kaputt((d) => delete d["projekt"].saves[0].elements), /elements/],
    ["Element kein Objekt", kaputt((d) => (d["projekt"].saves[0].elements[0] = "x")), /Element 1/],
    ["Element ohne id", kaputt((d) => delete d["projekt"].saves[0].elements[0].id), /Element 1: Feld "id"/],
    ["Element id Zahl", kaputt((d) => (d["projekt"].saves[0].elements[0].id = 1)), /muss Text sein/],
    ["Element ohne type", kaputt((d) => delete d["projekt"].saves[0].elements[0].type), /"type"/],
    [
      "Element doppelt",
      kaputt((d) => d["projekt"].saves[0].elements.push({ id: "e1", type: "test", data: {} })),
      /doppelt/,
    ],
    ["bibliothek kein Objekt", kaputt((d) => (d["bibliothek"] = [])), /bibliothek/],
    ["materialien fehlt", kaputt((d) => delete d["bibliothek"].materialien), /materialien/],
    ["Material ohne id", kaputt((d) => d["bibliothek"].materialien.push({ name: "Testmaterial", kategorie: "k" })), /Material 1: Feld "id"/],
    ["Material ohne Kategorie", kaputt((d) => d["bibliothek"].materialien.push({ id: "m", name: "Testmaterial" })), /kategorie/],
    ["aufbauten keine Liste", kaputt((d) => (d["bibliothek"].aufbauten = "x")), /aufbauten/],
    [
      "Aufbau falsche Flächenart",
      kaputt((d) => d["bibliothek"].aufbauten.push({ id: "a", name: "Testaufbau", flaechenart: "dach", schichten: [] })),
      /flaechenart/,
    ],
    [
      "Aufbau ohne Schichten",
      kaputt((d) => d["bibliothek"].aufbauten.push({ id: "a", name: "Testaufbau", flaechenart: "wand" })),
      /schichten/,
    ],
    [
      "Schicht ohne Dicke",
      kaputt((d) =>
        d["bibliothek"].aufbauten.push({ id: "a", name: "Testaufbau", flaechenart: "wand", schichten: [{ materialId: "m" }] }),
      ),
      /Schicht 1: Feld "dicke_mm"/,
    ],
  ];

  for (const [name, datei, meldung] of faelle) {
    assert.throws(() => importProject(db, datei, "Anna"), isHttpError(400, meldung), name);
  }
  // Nichts davon hat etwas hinterlassen.
  for (const table of ["projects", "saves", "elements", "materials", "assemblies"]) {
    assert.equal(count(db, table), 0, table);
  }

  // Die unveränderte Datei geht durch; fehlende freiwillige Felder auch.
  assert.equal(importProject(db, gueltigeDatei(), "Anna").name, "Testhaus");
  const knapp = kaputt((d) => {
    delete d["bibliothek"];
    delete d["projekt"].description;
    delete d["projekt"].saves[0].note;
    delete d["projekt"].saves[0].elements[0].data;
    delete d["exportiertAm"];
  });
  const sauber = parseProjectExport(knapp);
  assert.deepEqual(sauber.bibliothek, { materialien: [], aufbauten: [] });
  assert.deepEqual(sauber.projekt.saves[0], {
    name: "Stand",
    note: "",
    elements: [{ id: "e1", type: "test", data: null }],
  });
  const ohneStand = importProject(db, kaputt((d) => (d["projekt"].saves = [])), "Anna");
  assert.deepEqual(ohneStand.saves, []);
});

test("Import ist alles oder nichts: Fehler mittendrin hinterlässt keine Reste", (t) => {
  const db = testDb(t);
  const datei = gueltigeDatei();
  datei.bibliothek.materialien.push({ id: "mat-x", name: "Testmaterial X", kategorie: "k" } as never);
  // Besteht die Prüfung, scheitert aber beim Schreiben (JSON kennt keine BigInt).
  datei.projekt.saves[0]!.elements[0]!.data = { zahl: 1n };
  assert.throws(() => importProject(db, datei, "Anna"));
  for (const table of ["projects", "saves", "elements", "materials"]) {
    assert.equal(count(db, table), 0, table);
  }
});

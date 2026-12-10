import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import type { FastifyInstance } from "fastify";
import type { ApiError } from "../../shared/api.ts";
import {
  leseAenderungen,
  leseOffenePunkte,
  neuesteVersion,
  type AenderungenDto,
  type PrueflisteDto,
  type PruefStatus,
} from "../../shared/pruefliste.ts";
import { buildApp } from "../src/app.ts";
import { openDb, SCHEMA_VERSION } from "../src/db.ts";
import { AENDERUNGEN_DATEI, gesehenVon, listPruefstatus, OFFENE_PUNKTE_DATEI, setGesehen, setPruefstatus } from "../src/store/pruefliste.ts";

// KÜNSTLICHE TESTDATEN: Namen, Kennungen und Texte in den Temp-Dateien sind erfunden.

const DOCS = resolve(import.meta.dirname, "../../docs");

async function testApp(t: TestContext, dateien: Record<string, string> = {}): Promise<{ app: FastifyInstance; docsDir: string }> {
  const dir = mkdtempSync(join(tmpdir(), "metis-pruef-"));
  const docsDir = join(dir, "docs");
  mkdirSync(docsDir);
  for (const [name, inhalt] of Object.entries(dateien)) writeFileSync(join(docsDir, name), inhalt, "utf8");
  const app = await buildApp({ dataDir: join(dir, "data"), seedDir: false, docsDir });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { app, docsDir };
}

const als = (name: string) => ({ "x-metis-user": encodeURIComponent(name) });

const PUNKTE = JSON.stringify([
  { id: "test-a", titel: "Testpunkt A", art: "offen", bereich: "Test", beschreibung: "Text A", link: "#/bibliothek", seit_version: "0.1.0" },
  { id: "test-b", titel: "Testpunkt B", art: "pruefen", bereich: "Test", beschreibung: "Text B", link: "#/p/{projekt}/s/{stand}/raum", seit_version: "0.2.0" },
]);

test("Schema: Stand 5 legt die Tabellen der Startseite an", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "metis-pruef-db-"));
  const db = openDb(dir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.ok(SCHEMA_VERSION >= 5);
  assert.equal(db.schemaVersion(), SCHEMA_VERSION);
  const tabellen = db.sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('pruefstatus', 'aenderungen_gesehen') ORDER BY name")
    .all()
    .map((r) => r["name"]);
  assert.deepEqual(tabellen, ["aenderungen_gesehen", "pruefstatus"]);
});

test("Schema: eine Datenbank auf Stand 4 wird gehoben, vorhandene Daten bleiben", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "metis-pruef-mig-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const alt = openDb(dir);
  alt.sqlite.exec("INSERT INTO users (name, created_at, last_seen_at) VALUES ('Testperson', 'x', 'x')");
  // Zurück auf Stand 4: die Tabellen der Startseite entfernen und den Stand zurücksetzen.
  alt.sqlite.exec("DROP TABLE pruefstatus; DROP TABLE aenderungen_gesehen");
  alt.sqlite.exec("UPDATE meta SET value = '4' WHERE key = 'schema_version'");
  alt.close();

  const neu = openDb(dir);
  try {
    assert.equal(neu.schemaVersion(), SCHEMA_VERSION);
    assert.equal(neu.sqlite.prepare("SELECT name FROM users").get()?.["name"], "Testperson");
    assert.deepEqual(listPruefstatus(neu), []);
    assert.equal(gesehenVon(neu, "Testperson"), null);
  } finally {
    neu.close();
  }
});

test("Store: abhaken, Notiz behalten, wieder öffnen; Merkmal nur solange geprüft", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "metis-pruef-store-"));
  const db = openDb(dir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const a = setPruefstatus(db, { id: "auto:test:1", geprueft: true, notiz: "  Testnotiz  ", merkmal: "m1" }, "Testperson A");
  assert.deepEqual({ ...a, am: "" }, { id: "auto:test:1", geprueft: true, notiz: "Testnotiz", merkmal: "m1", von: "Testperson A", am: "" });
  assert.match(a.am, /^\d{4}-\d{2}-\d{2}T/);

  // Ohne "notiz" bleibt die gespeicherte Notiz; wer und wann wird neu gesetzt.
  const b = setPruefstatus(db, { id: "auto:test:1", geprueft: false }, "Testperson B");
  assert.equal(b.geprueft, false);
  assert.equal(b.notiz, "Testnotiz");
  assert.equal(b.merkmal, null);
  assert.equal(b.von, "Testperson B");

  const c = setPruefstatus(db, { id: "auto:test:1", geprueft: false, notiz: "" }, "Testperson B");
  assert.equal(c.notiz, "");
  assert.equal(listPruefstatus(db).length, 1);

  assert.throws(() => setPruefstatus(db, { geprueft: true }, "x"), /id/);
  assert.throws(() => setPruefstatus(db, { id: "a" }, "x"), /geprueft/);
  assert.throws(() => setPruefstatus(db, { id: "a", geprueft: true, notiz: 5 }, "x"), /notiz/);
  assert.throws(() => setPruefstatus(db, { id: "x".repeat(401), geprueft: true }, "x"), /zu lang/);
});

test("Store: zuletzt gesehene Version je Name", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "metis-pruef-gesehen-"));
  const db = openDb(dir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.equal(gesehenVon(db, "Testperson A"), null);
  assert.equal(setGesehen(db, "Testperson A", { version: "0.9.0" }), "0.9.0");
  assert.equal(setGesehen(db, "Testperson A", { version: "0.10.0" }), "0.10.0");
  assert.equal(gesehenVon(db, "Testperson A"), "0.10.0");
  assert.equal(gesehenVon(db, "Testperson B"), null);
  assert.throws(() => setGesehen(db, "Testperson A", { version: "neu" }), /version/);
  assert.throws(() => setGesehen(db, "Testperson A", {}), /version/);
});

test("GET /api/pruefliste: Dateien fehlen → leere Liste ohne Fehler", async (t) => {
  const { app } = await testApp(t);
  const res = await app.inject({ method: "GET", url: "/api/pruefliste" });
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json() as PrueflisteDto, { punkte: [], status: [], fehler: [] });

  const aend = await app.inject({ method: "GET", url: "/api/aenderungen" });
  assert.equal(aend.statusCode, 200, aend.body);
  const dto = aend.json() as AenderungenDto;
  assert.deepEqual(dto.versionen, []);
  assert.equal(dto.gesehen, null);
  assert.match(dto.version, /^\d+\.\d+\.\d+/);
});

test("Prüfliste über HTTP: abhaken ist für alle sichtbar und bleibt über die Kennung, auch wenn die Datei sich ändert", async (t) => {
  const { app, docsDir } = await testApp(t, { [OFFENE_PUNKTE_DATEI]: PUNKTE });

  const erste = (await app.inject({ method: "GET", url: "/api/pruefliste" })).json() as PrueflisteDto;
  assert.deepEqual(
    erste.punkte.map((p) => p.id),
    ["test-a", "test-b"],
  );
  assert.deepEqual(erste.status, []);

  const put = await app.inject({
    method: "PUT",
    url: "/api/pruefliste/status",
    headers: als("Änna Beispiel"),
    payload: { id: "test-b", geprueft: true, notiz: "Testnotiz" },
  });
  assert.equal(put.statusCode, 200, put.body);
  const status = put.json() as PruefStatus;
  assert.equal(status.von, "Änna Beispiel");
  assert.equal(status.geprueft, true);

  // Punkte aus den Daten kennt nur der Browser: Die Kennung muss nicht in der Datei stehen.
  const auto = await app.inject({ method: "PUT", url: "/api/pruefliste/status", headers: als("Testperson B"), payload: { id: "auto:regel-unsicher:vr-test", geprueft: true, merkmal: "Testtext" } });
  assert.equal(auto.statusCode, 200, auto.body);

  // Datei wird aktualisiert (ohne Neustart): Text geändert, ein Punkt neu, einer entfallen.
  writeFileSync(
    join(docsDir, OFFENE_PUNKTE_DATEI),
    JSON.stringify([
      { id: "test-b", titel: "Testpunkt B, neu formuliert", art: "offen", bereich: "Test", beschreibung: "", link: null, seit_version: "0.2.0" },
      { id: "test-c", titel: "Testpunkt C", art: "einschraenkung", bereich: "Test", beschreibung: "", link: "#/", seit_version: "0.3.0" },
    ]),
    "utf8",
  );
  const zweite = (await app.inject({ method: "GET", url: "/api/pruefliste", headers: als("Testperson B") })).json() as PrueflisteDto;
  assert.deepEqual(
    zweite.punkte.map((p) => p.titel),
    ["Testpunkt B, neu formuliert", "Testpunkt C"],
  );
  const b = zweite.status.find((s) => s.id === "test-b");
  assert.equal(b?.geprueft, true);
  assert.equal(b?.notiz, "Testnotiz");
  assert.equal(b?.von, "Änna Beispiel");
  assert.equal(zweite.status.find((s) => s.id === "auto:regel-unsicher:vr-test")?.merkmal, "Testtext");

  // Wieder öffnen.
  const auf = await app.inject({ method: "PUT", url: "/api/pruefliste/status", headers: als("Testperson B"), payload: { id: "test-b", geprueft: false } });
  assert.equal((auf.json() as PruefStatus).geprueft, false);
  assert.equal((auf.json() as PruefStatus).notiz, "Testnotiz");

  const falsch = await app.inject({ method: "PUT", url: "/api/pruefliste/status", payload: { id: "", geprueft: true } });
  assert.equal(falsch.statusCode, 400);
  assert.equal((falsch.json() as ApiError).error.code, "bad_request");
});

test("GET /api/pruefliste: kaputte Datei bricht nichts ab und wird gemeldet", async (t) => {
  const { app } = await testApp(t, { [OFFENE_PUNKTE_DATEI]: "{ kein json", [AENDERUNGEN_DATEI]: '{"keine":"Liste"}' });
  const dto = (await app.inject({ method: "GET", url: "/api/pruefliste" })).json() as PrueflisteDto;
  assert.deepEqual(dto.punkte, []);
  assert.equal(dto.fehler.length, 1);
  const aend = (await app.inject({ method: "GET", url: "/api/aenderungen" })).json() as AenderungenDto;
  assert.deepEqual(aend.versionen, []);
  assert.equal(aend.fehler.length, 1);
});

test("Änderungsprotokoll über HTTP: gesehen je Name, geräteübergreifend", async (t) => {
  const protokoll = JSON.stringify([
    { version: "0.1.0", datum: "2000-01-01", eintraege: [{ titel: "Testeintrag alt", beschreibung: "", art: "neu", link: null }] },
    { version: "0.2.0", datum: "2000-01-02", eintraege: [{ titel: "Testeintrag neu", beschreibung: "Text", art: "behoben", link: "#/bibliothek" }] },
  ]);
  const { app } = await testApp(t, { [AENDERUNGEN_DATEI]: "﻿" + protokoll });

  const vorher = (await app.inject({ method: "GET", url: "/api/aenderungen", headers: als("Testperson A") })).json() as AenderungenDto;
  assert.deepEqual(
    vorher.versionen.map((v) => v.version),
    ["0.2.0", "0.1.0"],
  );
  assert.equal(vorher.gesehen, null);
  assert.deepEqual(vorher.fehler, []);

  const put = await app.inject({ method: "PUT", url: "/api/aenderungen/gesehen", headers: als("Testperson A"), payload: { version: "0.2.0" } });
  assert.equal(put.statusCode, 200, put.body);
  assert.deepEqual(put.json(), { gesehen: "0.2.0" });

  const a = (await app.inject({ method: "GET", url: "/api/aenderungen", headers: als("Testperson A") })).json() as AenderungenDto;
  assert.equal(a.gesehen, "0.2.0");
  const b = (await app.inject({ method: "GET", url: "/api/aenderungen", headers: als("Testperson B") })).json() as AenderungenDto;
  assert.equal(b.gesehen, null);

  const falsch = await app.inject({ method: "PUT", url: "/api/aenderungen/gesehen", headers: als("Testperson A"), payload: { version: "irgendwas" } });
  assert.equal(falsch.statusCode, 400);
});

// ---------- Die echten Dateien im Repo ----------

const LINK = /^#\/(|bibliothek|einstellungen|p\/\{projekt\}\/s\/\{stand\}\/(grundriss|installation|raum|technik|material|modell|bibliothek))$/;

test("docs/offene-punkte.json: lesbar, Kennungen eindeutig, Links passen zu den Routen der App", () => {
  const roh = JSON.parse(readFileSync(join(DOCS, OFFENE_PUNKTE_DATEI), "utf8")) as unknown[];
  const { punkte, fehler } = leseOffenePunkte(roh);
  assert.deepEqual(fehler, []);
  assert.equal(punkte.length, roh.length);
  assert.ok(punkte.length > 0);
  assert.equal(new Set(punkte.map((p) => p.id)).size, punkte.length);
  for (const [i, p] of punkte.entries()) {
    const r = roh[i] as { link: unknown };
    assert.match(p.id, /^[a-z0-9-]+$/, p.id);
    assert.ok(p.beschreibung.length > 0, `${p.id}: Beschreibung fehlt`);
    assert.match(p.seit_version, /^\d+\.\d+\.\d+$/, p.id);
    // Was in der Datei als Link steht, muss auch als Link gelesen werden (null bleibt null).
    assert.equal(p.link, r.link, p.id);
    if (p.link !== null) assert.match(p.link, LINK, `${p.id}: ${p.link}`);
  }
});

test("docs/aenderungen.json: lesbar, neueste Version = package.json, absteigend bis 0.1.0", () => {
  const roh = JSON.parse(readFileSync(join(DOCS, AENDERUNGEN_DATEI), "utf8")) as unknown[];
  const { versionen, fehler } = leseAenderungen(roh);
  assert.deepEqual(fehler, []);
  const paket = JSON.parse(readFileSync(join(DOCS, "..", "package.json"), "utf8")) as { version: string };
  assert.equal(neuesteVersion(versionen), paket.version);
  const zahl = (v: string): number => v.split(".").reduce((s, x) => s * 1000 + Number(x), 0);
  const liste = versionen.map((v) => v.version);
  assert.equal(liste[liste.length - 1], "0.1.0");
  for (let i = 1; i < liste.length; i++) assert.ok(zahl(liste[i - 1]!) > zahl(liste[i]!), `${liste[i - 1]} vor ${liste[i]}`);
  for (const v of versionen) {
    assert.match(v.datum, /^\d{4}-\d{2}-\d{2}$/, v.version);
    assert.ok(v.eintraege.length > 0, v.version);
    for (const e of v.eintraege) {
      assert.ok(e.beschreibung.length > 0, `${v.version}: ${e.titel}`);
      if (e.link !== null) assert.match(e.link, LINK, `${v.version}: ${e.link}`);
    }
  }
});

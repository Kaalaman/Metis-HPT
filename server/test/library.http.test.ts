import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { FastifyInstance } from "fastify";
import type { ApiError, LibraryImportResult } from "../../shared/api.ts";
import type { AufbauRecord, LibraryExport, MaterialRecord } from "../../shared/library.ts";
import { buildApp } from "../src/app.ts";

// Alle Zahlen in dieser Datei sind künstliche Testwerte ohne fachliche Bedeutung.

async function setup(t: TestContext, seed?: unknown): Promise<FastifyInstance> {
  const dir = mkdtempSync(join(tmpdir(), "metis-libhttp-"));
  let seedDir: string | false = false;
  if (seed !== undefined) {
    seedDir = join(dir, "seed");
    mkdirSync(seedDir);
    writeFileSync(join(seedDir, "test.json"), JSON.stringify(seed));
  }
  const app = await buildApp({ dataDir: join(dir, "data"), seedDir, webDir: join(dir, "kein-web") });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return app;
}

const USER = { "x-metis-user": encodeURIComponent("Jörg Test") };

function material(id: string | undefined, name: string): Record<string, unknown> {
  return {
    ...(id === undefined ? {} : { id }),
    name,
    kategorie: "Testkategorie",
    lambda_w_mk: 2,
    mu_min: 3,
    mu_max: 4,
    verlegeart: "platten",
  };
}

test("Materialien über HTTP: anlegen, auflisten, ändern, duplizieren, löschen", async (t) => {
  const app = await setup(t);

  const leer = await app.inject({ method: "GET", url: "/api/materials" });
  assert.equal(leer.statusCode, 200);
  assert.deepEqual(leer.json(), []);

  const angelegt = await app.inject({
    method: "POST",
    url: "/api/materials",
    headers: USER,
    payload: material(undefined, "Testmaterial A"),
  });
  assert.equal(angelegt.statusCode, 201);
  const a = angelegt.json() as MaterialRecord;
  assert.match(a.id, /^[0-9a-z]{16}$/);
  assert.equal(a.name, "Testmaterial A");
  assert.equal(a.herkunft, "nutzer");
  assert.equal(a.version, 1);
  assert.equal(a.geaendertVon, "Jörg Test");
  assert.equal(a.rohdichte_kg_m3, null);
  assert.deepEqual(a.quellen, []);

  const mitId = await app.inject({ method: "POST", url: "/api/materials", payload: material("t-b", "Testmaterial B") });
  assert.equal(mitId.statusCode, 201);
  assert.equal((mitId.json() as MaterialRecord).id, "t-b");
  assert.equal((mitId.json() as MaterialRecord).geaendertVon, "unbekannt");

  const doppelt = await app.inject({ method: "POST", url: "/api/materials", payload: material("t-b", "Noch einmal") });
  assert.equal(doppelt.statusCode, 409);

  const ungueltig = await app.inject({
    method: "POST",
    url: "/api/materials",
    payload: { ...material("t-x", "Testmaterial X"), lambda_w_mk: -1 },
  });
  assert.equal(ungueltig.statusCode, 400);
  const err = ungueltig.json() as ApiError;
  assert.equal(err.error.code, "bad_request");
  assert.match(err.error.message, /lambda_w_mk/);

  const geaendert = await app.inject({
    method: "PUT",
    url: "/api/materials/t-b",
    headers: USER,
    payload: { ...material("t-b", "Testmaterial B2"), lambda_w_mk: null },
  });
  assert.equal(geaendert.statusCode, 200);
  const b = geaendert.json() as MaterialRecord;
  assert.equal(b.name, "Testmaterial B2");
  assert.equal(b.lambda_w_mk, null);
  assert.equal(b.version, 2);

  const fehlt = await app.inject({ method: "PUT", url: "/api/materials/fehlt", payload: material("fehlt", "X") });
  assert.equal(fehlt.statusCode, 404);
  assert.equal((fehlt.json() as ApiError).error.code, "not_found");

  const kopie = await app.inject({ method: "POST", url: "/api/materials/t-b/duplicate", headers: USER });
  assert.equal(kopie.statusCode, 201);
  const k = kopie.json() as MaterialRecord;
  assert.notEqual(k.id, "t-b");
  assert.equal(k.name, "Testmaterial B2 (Kopie)");
  assert.equal(k.herkunft, "nutzer");

  const liste = await app.inject({ method: "GET", url: "/api/materials" });
  assert.equal((liste.json() as MaterialRecord[]).length, 3);

  const geloescht = await app.inject({ method: "DELETE", url: `/api/materials/${k.id}` });
  assert.equal(geloescht.statusCode, 204);
  assert.equal(geloescht.body, "");
  const nochmal = await app.inject({ method: "DELETE", url: `/api/materials/${k.id}` });
  assert.equal(nochmal.statusCode, 404);
});

test("Aufbauten über HTTP und Löschsperre für verwendete Materialien", async (t) => {
  const app = await setup(t);
  await app.inject({ method: "POST", url: "/api/materials", payload: material("t-a", "Testmaterial A") });

  const angelegt = await app.inject({
    method: "POST",
    url: "/api/assemblies",
    headers: USER,
    payload: {
      id: "auf-1",
      name: "Testaufbau",
      flaechenart: "wand",
      schichten: [
        { materialId: "t-a", dicke_mm: 1 },
        { materialId: "gibt-es-noch-nicht", dicke_mm: 2 },
      ],
    },
  });
  assert.equal(angelegt.statusCode, 201);
  const auf = angelegt.json() as AufbauRecord;
  assert.equal(auf.schichten.length, 2);
  assert.equal(auf.hinweis, null);
  assert.equal(auf.geaendertVon, "Jörg Test");

  const ungueltig = await app.inject({
    method: "POST",
    url: "/api/assemblies",
    payload: { name: "Kaputt", flaechenart: "dach", schichten: [] },
  });
  assert.equal(ungueltig.statusCode, 400);

  const gesperrt = await app.inject({ method: "DELETE", url: "/api/materials/t-a" });
  assert.equal(gesperrt.statusCode, 409);
  const err = gesperrt.json() as ApiError;
  assert.equal(err.error.code, "conflict");
  assert.match(err.error.message, /Testaufbau/);

  const geaendert = await app.inject({
    method: "PUT",
    url: "/api/assemblies/auf-1",
    payload: { name: "Testaufbau ohne Schichten", flaechenart: "boden", schichten: [] },
  });
  assert.equal(geaendert.statusCode, 200);
  assert.equal((geaendert.json() as AufbauRecord).version, 2);
  assert.equal((geaendert.json() as AufbauRecord).flaechenart, "boden");

  const frei = await app.inject({ method: "DELETE", url: "/api/materials/t-a" });
  assert.equal(frei.statusCode, 204);

  const kopie = await app.inject({ method: "POST", url: "/api/assemblies/auf-1/duplicate" });
  assert.equal(kopie.statusCode, 201);
  assert.equal((kopie.json() as AufbauRecord).name, "Testaufbau ohne Schichten (Kopie)");

  const liste = await app.inject({ method: "GET", url: "/api/assemblies" });
  assert.equal((liste.json() as AufbauRecord[]).length, 2);

  assert.equal((await app.inject({ method: "DELETE", url: "/api/assemblies/auf-1" })).statusCode, 204);
  assert.equal((await app.inject({ method: "DELETE", url: "/api/assemblies/auf-1" })).statusCode, 404);
});

test("Stammdaten werden beim Start eingelesen und beim Ändern gekennzeichnet", async (t) => {
  const app = await setup(t, [material("s-a", "Testmaterial A"), { id: "s-b", name: "Testmaterial B" }]);

  const liste = (await app.inject({ method: "GET", url: "/api/materials" })).json() as MaterialRecord[];
  assert.equal(liste.length, 2);
  for (const m of liste) {
    assert.equal(m.herkunft, "seed");
    assert.equal(m.geaendert, false);
    assert.equal(m.geaendertVon, "Stammdaten");
  }

  const geaendert = await app.inject({
    method: "PUT",
    url: "/api/materials/s-a",
    headers: USER,
    payload: material("s-a", "Testmaterial A geändert"),
  });
  const a = geaendert.json() as MaterialRecord;
  assert.equal(a.herkunft, "seed");
  assert.equal(a.geaendert, true);
  assert.equal(a.version, 2);
});

test("Zusatzfelder gehen über HTTP nicht verloren, ungültige werden abgelehnt", async (t) => {
  const app = await setup(t);
  const zusatz = {
    bereich: "testbereich",
    rohdichte_min_kg_m3: 1,
    rohdichte_max_kg_m3: 2,
    dampfdicht: false,
    test_objekt: { a: [1, null, "x"] },
  };
  const angelegt = await app.inject({
    method: "POST",
    url: "/api/materials",
    payload: { ...material("t-z", "Testmaterial Z"), ...zusatz },
  });
  assert.equal(angelegt.statusCode, 201);
  const z = angelegt.json() as MaterialRecord;
  for (const [feld, wert] of Object.entries(zusatz)) assert.deepEqual(z[feld], wert, feld);
  assert.equal(z.rohdichte_kg_m3, null, "aus von/bis wird kein Hauptwert geschätzt");

  const datei = (await app.inject({ method: "GET", url: "/api/library/export" })).json() as LibraryExport;
  for (const [feld, wert] of Object.entries(zusatz)) assert.deepEqual(datei.materialien[0]![feld], wert, feld);

  const ungueltig = await app.inject({
    method: "PUT",
    url: "/api/materials/t-z",
    payload: { ...material("t-z", "Testmaterial Z"), lambda_max_w_mk: "viel" },
  });
  assert.equal(ungueltig.statusCode, 400);
  assert.match((ungueltig.json() as ApiError).error.message, /lambda_max_w_mk/);
});

test("Export als Download und Import in beiden Modi", async (t) => {
  const app = await setup(t);
  await app.inject({ method: "POST", url: "/api/materials", payload: material("t-a", "Testmaterial A") });
  await app.inject({
    method: "POST",
    url: "/api/assemblies",
    payload: { id: "auf-1", name: "Testaufbau", flaechenart: "decke", schichten: [{ materialId: "t-a", dicke_mm: 1 }] },
  });

  const exportiert = await app.inject({ method: "GET", url: "/api/library/export" });
  assert.equal(exportiert.statusCode, 200);
  assert.match(
    String(exportiert.headers["content-disposition"]),
    /^attachment; filename="metis-bibliothek-\d{4}-\d{2}-\d{2}\.json"$/,
  );
  assert.match(String(exportiert.headers["content-type"]), /application\/json/);
  const datei = exportiert.json() as LibraryExport;
  assert.equal(datei.format, "metis-hpt");
  assert.equal(datei.art, "bibliothek");
  assert.equal(datei.version, 1);
  assert.equal(datei.materialien.length, 1);
  assert.equal(datei.aufbauten.length, 1);
  assert.ok(!("herkunft" in datei.materialien[0]!));

  // In eine zweite, leere Bibliothek einlesen.
  const ziel = await setup(t);
  const ohneModus = await ziel.inject({ method: "POST", url: "/api/library/import", headers: USER, payload: datei });
  assert.equal(ohneModus.statusCode, 200);
  assert.deepEqual(ohneModus.json() as LibraryImportResult, {
    materialienNeu: 1,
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

  const geaendert: LibraryExport = {
    ...datei,
    materialien: datei.materialien.map((m) => ({ ...m, name: "Testmaterial A aus Datei" })),
  };
  const neu = await ziel.inject({ method: "POST", url: "/api/library/import?modus=neu", payload: geaendert });
  assert.equal((neu.json() as LibraryImportResult).materialienUebersprungen, 1);
  let stand = (await ziel.inject({ method: "GET", url: "/api/materials" })).json() as MaterialRecord[];
  assert.equal(stand[0]!.name, "Testmaterial A");

  const alle = await ziel.inject({ method: "POST", url: "/api/library/import?modus=alle", payload: geaendert });
  assert.deepEqual(alle.json() as LibraryImportResult, {
    materialienNeu: 0,
    materialienErsetzt: 1,
    materialienUebersprungen: 0,
    aufbautenNeu: 0,
    aufbautenErsetzt: 1,
    aufbautenUebersprungen: 0,
    verlegeregelnNeu: 0,
    verlegeregelnErsetzt: 0,
    verlegeregelnUebersprungen: 0,
    // Ebenso die Liste der Einrichtung (Möbel), seit 0.24.0.
    einrichtungNeu: 0,
    einrichtungErsetzt: 0,
    einrichtungUebersprungen: 0,
  });
  stand = (await ziel.inject({ method: "GET", url: "/api/materials" })).json() as MaterialRecord[];
  assert.equal(stand[0]!.name, "Testmaterial A aus Datei");
  assert.equal(stand[0]!.version, 2);

  const falscherModus = await ziel.inject({ method: "POST", url: "/api/library/import?modus=x", payload: datei });
  assert.equal(falscherModus.statusCode, 400);
  const falscheArt = await ziel.inject({
    method: "POST",
    url: "/api/library/import",
    payload: { ...datei, art: "projekt" },
  });
  assert.equal(falscheArt.statusCode, 400);
  const kaputt = await ziel.inject({
    method: "POST",
    url: "/api/library/import?modus=alle",
    payload: { ...datei, materialien: [{ id: "t-z", name: "Testmaterial Z", mu_min: 5, mu_max: 1 }] },
  });
  assert.equal(kaputt.statusCode, 400);
  assert.match((kaputt.json() as ApiError).error.message, /Material 1.*mu_min/);
  stand = (await ziel.inject({ method: "GET", url: "/api/materials" })).json() as MaterialRecord[];
  assert.equal(stand.length, 1, "bei einem Fehler wird nichts geschrieben");
});

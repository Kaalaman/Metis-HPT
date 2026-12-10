import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { FastifyInstance } from "fastify";
import type { ApiError, ProjectDto, ProjectExport, SaveDto, UserDto } from "../../shared/api.ts";
import { buildApp } from "../src/app.ts";

async function testApp(t: TestContext): Promise<FastifyInstance> {
  const dataDir = mkdtempSync(join(tmpdir(), "metis-http-"));
  const app = await buildApp({ dataDir, seedDir: false });
  t.after(async () => {
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  return app;
}

const alsAnna = { "x-metis-user": encodeURIComponent("Änna Beispiel") };

async function neuesProjekt(app: FastifyInstance, name = "Testhaus"): Promise<ProjectDto> {
  const res = await app.inject({ method: "POST", url: "/api/projects", headers: alsAnna, payload: { name } });
  assert.equal(res.statusCode, 200, res.body);
  return res.json() as ProjectDto;
}

function fehler(res: { statusCode: number; json: () => unknown }, status: number, code: string): string {
  assert.equal(res.statusCode, status);
  const body = res.json() as ApiError;
  assert.equal(body.error.code, code);
  assert.equal(typeof body.error.message, "string");
  assert.ok(body.error.message.length > 0);
  return body.error.message;
}

test("Projekte: anlegen, auflisten, umbenennen, löschen", async (t) => {
  const app = await testApp(t);

  const leer = await app.inject({ method: "GET", url: "/api/projects" });
  assert.equal(leer.statusCode, 200);
  assert.deepEqual(leer.json(), []);

  const p = await neuesProjekt(app, "  Testhaus ");
  assert.equal(p.name, "Testhaus");
  assert.equal(p.description, "");
  assert.equal(p.updatedBy, "Änna Beispiel");
  assert.deepEqual(Object.keys(p).sort(), [
    "createdAt",
    "description",
    "id",
    "name",
    "saves",
    "updatedAt",
    "updatedBy",
  ]);
  assert.equal(p.saves.length, 1);
  assert.equal(p.saves[0]!.name, "Erster Stand");
  assert.deepEqual(Object.keys(p.saves[0]!).sort(), [
    "createdAt",
    "elementCount",
    "id",
    "name",
    "note",
    "projectId",
    "updatedAt",
    "updatedBy",
  ]);

  // Ohne Kopf gilt "unbekannt".
  const patch = await app.inject({
    method: "PATCH",
    url: `/api/projects/${p.id}`,
    payload: { name: "Umbenannt", description: "Text" },
  });
  assert.equal(patch.statusCode, 200);
  const q = patch.json() as ProjectDto;
  assert.equal(q.name, "Umbenannt");
  assert.equal(q.description, "Text");
  assert.equal(q.updatedBy, "unbekannt");

  const liste = (await app.inject({ method: "GET", url: "/api/projects" })).json() as ProjectDto[];
  assert.deepEqual(liste, [q]);

  fehler(await app.inject({ method: "POST", url: "/api/projects", payload: { name: "  " } }), 400, "bad_request");
  fehler(await app.inject({ method: "POST", url: "/api/projects", payload: {} }), 400, "bad_request");
  fehler(await app.inject({ method: "POST", url: "/api/projects", payload: [1] }), 400, "bad_request");
  fehler(
    await app.inject({ method: "POST", url: "/api/projects", payload: { name: "x", description: 5 } }),
    400,
    "bad_request",
  );
  fehler(
    await app.inject({ method: "PATCH", url: `/api/projects/${p.id}`, payload: { name: "" } }),
    400,
    "bad_request",
  );
  fehler(
    await app.inject({ method: "PATCH", url: "/api/projects/gibtsnicht", payload: { name: "x" } }),
    404,
    "not_found",
  );

  const del = await app.inject({ method: "DELETE", url: `/api/projects/${p.id}` });
  assert.equal(del.statusCode, 204);
  assert.equal(del.body, "");
  fehler(await app.inject({ method: "DELETE", url: `/api/projects/${p.id}` }), 404, "not_found");
  assert.deepEqual((await app.inject({ method: "GET", url: "/api/projects" })).json(), []);
});

test("Projekt anlegen mit Raumhöhe aus den Einstellungen", async (t) => {
  const app = await testApp(t);
  // Zahl von 1 bis 2000, sonst 400.
  for (const geschosshoehe_cm of [0, 5000, "250"]) {
    fehler(await app.inject({ method: "POST", url: "/api/projects", payload: { name: "X", geschosshoehe_cm } }), 400, "bad_request");
  }
  const res = await app.inject({ method: "POST", url: "/api/projects", payload: { name: "Mit Höhe", geschosshoehe_cm: 270 } });
  assert.equal(res.statusCode, 200, res.body);
  const p = res.json() as ProjectDto;
  const exp = (await app.inject({ method: "GET", url: `/api/projects/${p.id}/export` })).json() as ProjectExport;
  const geschosse = exp.projekt.saves[0]!.elements.filter((e) => e.type === "geschoss");
  assert.deepEqual(geschosse.map((e) => (e.data as { hoehe_cm: number }).hoehe_cm), [270]);
});

test("Speicherstände: anlegen, kopieren, umbenennen, duplizieren, löschen", async (t) => {
  const app = await testApp(t);
  const p = await neuesProjekt(app);
  const erster = p.saves[0]!;

  const neu = await app.inject({
    method: "POST",
    url: `/api/projects/${p.id}/saves`,
    headers: alsAnna,
    payload: { name: "Variante", note: "Notiz" },
  });
  assert.equal(neu.statusCode, 200, neu.body);
  const variante = neu.json() as SaveDto;
  assert.equal(variante.name, "Variante");
  assert.equal(variante.note, "Notiz");
  assert.equal(variante.projectId, p.id);
  assert.equal(variante.elementCount, 0);

  const kopie = (
    await app.inject({
      method: "POST",
      url: `/api/projects/${p.id}/saves`,
      payload: { name: "Aus erstem", fromSaveId: erster.id },
    })
  ).json() as SaveDto;
  assert.equal(kopie.elementCount, erster.elementCount);
  assert.ok(kopie.elementCount > 0);

  const patch = await app.inject({
    method: "PATCH",
    url: `/api/saves/${variante.id}`,
    headers: alsAnna,
    payload: { name: "Variante 2" },
  });
  assert.equal(patch.statusCode, 200);
  const v2 = patch.json() as SaveDto;
  assert.equal(v2.name, "Variante 2");
  assert.equal(v2.note, "Notiz");
  assert.equal(v2.updatedBy, "Änna Beispiel");

  const dup = await app.inject({ method: "POST", url: `/api/saves/${erster.id}/duplicate`, headers: alsAnna });
  assert.equal(dup.statusCode, 200, dup.body);
  const doppelt = dup.json() as SaveDto;
  assert.equal(doppelt.name, "Erster Stand (Kopie)");
  assert.equal(doppelt.elementCount, erster.elementCount);

  let liste = (await app.inject({ method: "GET", url: "/api/projects" })).json() as ProjectDto[];
  assert.deepEqual(
    liste[0]!.saves.map((s) => s.name),
    ["Erster Stand (Kopie)", "Aus erstem", "Variante 2", "Erster Stand"],
  );

  fehler(
    await app.inject({ method: "POST", url: `/api/projects/${p.id}/saves`, payload: { note: "x" } }),
    400,
    "bad_request",
  );
  fehler(
    await app.inject({ method: "POST", url: "/api/projects/gibtsnicht/saves", payload: { name: "x" } }),
    404,
    "not_found",
  );
  fehler(
    await app.inject({
      method: "POST",
      url: `/api/projects/${p.id}/saves`,
      payload: { name: "x", fromSaveId: "gibtsnicht" },
    }),
    404,
    "not_found",
  );
  fehler(
    await app.inject({ method: "PATCH", url: "/api/saves/gibtsnicht", payload: { name: "x" } }),
    404,
    "not_found",
  );
  fehler(await app.inject({ method: "POST", url: "/api/saves/gibtsnicht/duplicate" }), 404, "not_found");

  // Alle löschen, auch den letzten; das Projekt bleibt ohne Stand.
  for (const s of liste[0]!.saves) {
    const del = await app.inject({ method: "DELETE", url: `/api/saves/${s.id}` });
    assert.equal(del.statusCode, 204);
  }
  fehler(await app.inject({ method: "DELETE", url: `/api/saves/${erster.id}` }), 404, "not_found");
  liste = (await app.inject({ method: "GET", url: "/api/projects" })).json() as ProjectDto[];
  assert.equal(liste.length, 1);
  assert.deepEqual(liste[0]!.saves, []);
});

test("Projekt duplizieren", async (t) => {
  const app = await testApp(t);
  const p = await neuesProjekt(app);
  const res = await app.inject({ method: "POST", url: `/api/projects/${p.id}/duplicate`, headers: alsAnna });
  assert.equal(res.statusCode, 200, res.body);
  const kopie = res.json() as ProjectDto;
  assert.notEqual(kopie.id, p.id);
  assert.equal(kopie.name, "Testhaus (Kopie)");
  assert.equal(kopie.saves.length, 1);
  assert.equal(kopie.saves[0]!.elementCount, p.saves[0]!.elementCount);
  assert.notEqual(kopie.saves[0]!.id, p.saves[0]!.id);

  const liste = (await app.inject({ method: "GET", url: "/api/projects" })).json() as ProjectDto[];
  assert.equal(liste.length, 2);
  fehler(await app.inject({ method: "POST", url: "/api/projects/gibtsnicht/duplicate" }), 404, "not_found");
});

test("Export als Download und Import als neues Projekt", async (t) => {
  const app = await testApp(t);
  const p = await neuesProjekt(app, 'Häuschen "Süd" / Entwurf #1');
  await app.inject({
    method: "POST",
    url: `/api/projects/${p.id}/saves`,
    payload: { name: "Zweiter Stand", fromSaveId: p.saves[0]!.id },
  });

  const exp = await app.inject({ method: "GET", url: `/api/projects/${p.id}/export` });
  assert.equal(exp.statusCode, 200, exp.body);
  assert.match(String(exp.headers["content-type"]), /^application\/json/);
  assert.equal(
    exp.headers["content-disposition"],
    'attachment; filename="Haeuschen_Sued_Entwurf_1.metis.json"',
  );
  const datei = exp.json() as ProjectExport;
  assert.equal(datei.format, "metis-hpt");
  assert.equal(datei.art, "projekt");
  assert.equal(datei.version, 1);
  assert.equal(datei.projekt.name, 'Häuschen "Süd" / Entwurf #1');
  assert.deepEqual(datei.projekt.saves.map((s) => s.name), ["Zweiter Stand", "Erster Stand"]);
  assert.deepEqual(datei.bibliothek, { materialien: [], aufbauten: [] });

  const liste = (await app.inject({ method: "GET", url: "/api/projects" })).json() as ProjectDto[];
  const zweiter = liste[0]!.saves[0]!;
  const expSave = await app.inject({ method: "GET", url: `/api/saves/${zweiter.id}/export` });
  assert.equal(expSave.statusCode, 200);
  assert.equal(
    expSave.headers["content-disposition"],
    'attachment; filename="Haeuschen_Sued_Entwurf_1_Zweiter_Stand.metis.json"',
  );
  const dateiSave = expSave.json() as ProjectExport;
  assert.deepEqual(dateiSave.projekt.saves.map((s) => s.name), ["Zweiter Stand"]);

  const imp = await app.inject({ method: "POST", url: "/api/projects/import", headers: alsAnna, payload: datei });
  assert.equal(imp.statusCode, 200, imp.body);
  const neu = imp.json() as ProjectDto;
  assert.notEqual(neu.id, p.id);
  assert.equal(neu.name, datei.projekt.name);
  assert.equal(neu.updatedBy, "Änna Beispiel");
  assert.deepEqual(neu.saves.map((s) => s.name), ["Zweiter Stand", "Erster Stand"]);
  assert.deepEqual(
    neu.saves.map((s) => s.elementCount),
    datei.projekt.saves.map((s) => s.elements.length),
  );

  const nochmal = (await app.inject({ method: "GET", url: `/api/projects/${neu.id}/export` })).json() as ProjectExport;
  assert.deepEqual(nochmal.projekt, datei.projekt);

  fehler(await app.inject({ method: "GET", url: "/api/projects/gibtsnicht/export" }), 404, "not_found");
  fehler(await app.inject({ method: "GET", url: "/api/saves/gibtsnicht/export" }), 404, "not_found");
});

test("Import lehnt kaputte Dateien mit 400 und deutscher Meldung ab", async (t) => {
  const app = await testApp(t);
  const post = (payload: unknown) =>
    app.inject({ method: "POST", url: "/api/projects/import", payload: payload as object });

  assert.match(fehler(await post({}), 400, "bad_request"), /Metis-HPT/);
  assert.match(
    fehler(await post({ format: "metis-hpt", art: "bibliothek", version: 1 }), 400, "bad_request"),
    /Bibliotheksdatei/,
  );
  assert.match(
    fehler(await post({ format: "metis-hpt", art: "projekt", version: 3 }), 400, "bad_request"),
    /Version/,
  );
  assert.match(
    fehler(
      await post({
        format: "metis-hpt",
        art: "projekt",
        version: 1,
        projekt: { name: "Testhaus", description: "", saves: [{ name: "Stand", note: "", elements: [{ id: 1, type: "x" }] }] },
        bibliothek: { materialien: [], aufbauten: [] },
      }),
      400,
      "bad_request",
    ),
    /Speicherstand 1, Element 1/,
  );
  // Kein gültiges JSON
  const kaputt = await app.inject({
    method: "POST",
    url: "/api/projects/import",
    headers: { "content-type": "application/json" },
    payload: "{ das ist kein json",
  });
  fehler(kaputt, 400, "bad_request");

  assert.deepEqual((await app.inject({ method: "GET", url: "/api/projects" })).json(), []);
});

test("Nutzer: anlegen, erneut melden, auflisten", async (t) => {
  const app = await testApp(t);
  assert.deepEqual((await app.inject({ method: "GET", url: "/api/users" })).json(), []);

  const a = await app.inject({ method: "POST", url: "/api/users", payload: { name: "  Anna  " } });
  assert.equal(a.statusCode, 200, a.body);
  const anna = a.json() as UserDto;
  assert.deepEqual(Object.keys(anna).sort(), ["createdAt", "lastSeenAt", "name"]);
  assert.equal(anna.name, "Anna");

  const wieder = (await app.inject({ method: "POST", url: "/api/users", payload: { name: "Anna" } })).json() as UserDto;
  assert.equal(wieder.createdAt, anna.createdAt);
  assert.ok(wieder.lastSeenAt >= anna.lastSeenAt);

  await app.inject({ method: "POST", url: "/api/users", payload: { name: "Bernd" } });
  const liste = (await app.inject({ method: "GET", url: "/api/users" })).json() as UserDto[];
  assert.deepEqual(liste.map((u) => u.name), ["Anna", "Bernd"]);

  fehler(await app.inject({ method: "POST", url: "/api/users", payload: { name: " " } }), 400, "bad_request");
  fehler(await app.inject({ method: "POST", url: "/api/users", payload: {} }), 400, "bad_request");
});

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { FastifyInstance } from "fastify";
import { sortiereTodos, TODO_TEXT_MAX, type TodoDto } from "../../shared/todo.ts";
import { buildApp } from "../src/app.ts";

// KÜNSTLICHE TESTDATEN: Namen und Texte sind erfunden.

async function testApp(t: TestContext): Promise<FastifyInstance> {
  const dir = mkdtempSync(join(tmpdir(), "metis-todo-"));
  const app = await buildApp({ dataDir: join(dir, "data"), seedDir: false, docsDir: join(dir, "docs") });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return app;
}

const als = (name: string) => ({ "x-metis-user": encodeURIComponent(name) });

test("To-do: notieren, ändern, abhaken, wieder öffnen, löschen", async (t) => {
  const app = await testApp(t);
  assert.deepEqual((await app.inject({ method: "GET", url: "/api/todo" })).json(), []);

  const a = (await app.inject({ method: "POST", url: "/api/todo", headers: als("Anna"), payload: { text: "  Sockelleiste   prüfen " } })).json() as TodoDto;
  assert.equal(a.text, "Sockelleiste prüfen");
  assert.equal(a.von, "Anna");
  assert.equal(a.erledigt, false);
  assert.equal(a.erledigt_von, null);

  const b = (await app.inject({ method: "POST", url: "/api/todo", headers: als("Ben"), payload: { text: "Fenstermaße" } })).json() as TodoDto;

  const zu = (await app.inject({ method: "PUT", url: `/api/todo/${a.id}`, headers: als("Ben"), payload: { erledigt: true } })).json() as TodoDto;
  assert.equal(zu.erledigt, true);
  assert.equal(zu.erledigt_von, "Ben");
  assert.ok(zu.erledigt_am);
  assert.equal(zu.von, "Anna");

  // Nur Text ändern lässt den Haken und wer ihn gesetzt hat.
  const text = (await app.inject({ method: "PUT", url: `/api/todo/${a.id}`, headers: als("Cara"), payload: { text: "Sockelleiste Bad prüfen" } })).json() as TodoDto;
  assert.equal(text.text, "Sockelleiste Bad prüfen");
  assert.equal(text.erledigt_von, "Ben");

  const liste = (await app.inject({ method: "GET", url: "/api/todo" })).json() as TodoDto[];
  assert.deepEqual(
    liste.map((x) => x.id),
    [b.id, a.id],
    "offene zuerst",
  );

  const auf = (await app.inject({ method: "PUT", url: `/api/todo/${a.id}`, payload: { erledigt: false } })).json() as TodoDto;
  assert.equal(auf.erledigt, false);
  assert.equal(auf.erledigt_von, null);
  assert.equal(auf.erledigt_am, null);

  assert.equal((await app.inject({ method: "DELETE", url: `/api/todo/${b.id}` })).statusCode, 204);
  assert.equal((await app.inject({ method: "DELETE", url: `/api/todo/${b.id}` })).statusCode, 404);
  assert.equal((await app.inject({ method: "PUT", url: `/api/todo/${b.id}`, payload: { erledigt: true } })).statusCode, 404);
});

test("To-do: ungültige Eingaben werden abgelehnt, lange Texte gekürzt", async (t) => {
  const app = await testApp(t);
  assert.equal((await app.inject({ method: "POST", url: "/api/todo", payload: { text: "   " } })).statusCode, 400);
  assert.equal((await app.inject({ method: "POST", url: "/api/todo", payload: {} })).statusCode, 400);
  const lang = (await app.inject({ method: "POST", url: "/api/todo", payload: { text: "x".repeat(TODO_TEXT_MAX + 50) } })).json() as TodoDto;
  assert.equal(lang.text.length, TODO_TEXT_MAX);
  assert.equal((await app.inject({ method: "PUT", url: `/api/todo/${lang.id}`, payload: { erledigt: "ja" } })).statusCode, 400);
  assert.equal((await app.inject({ method: "PUT", url: `/api/todo/${lang.id}`, payload: { text: "" } })).statusCode, 400);
});

test("To-do: erledigte gesammelt löschen", async (t) => {
  const app = await testApp(t);
  const ids: string[] = [];
  for (const text of ["eins", "zwei", "drei"]) ids.push(((await app.inject({ method: "POST", url: "/api/todo", payload: { text } })).json() as TodoDto).id);
  await app.inject({ method: "PUT", url: `/api/todo/${ids[0]}`, payload: { erledigt: true } });
  await app.inject({ method: "PUT", url: `/api/todo/${ids[2]}`, payload: { erledigt: true } });
  assert.deepEqual((await app.inject({ method: "DELETE", url: "/api/todo/erledigte" })).json(), { geloescht: 2 });
  assert.deepEqual(((await app.inject({ method: "GET", url: "/api/todo" })).json() as TodoDto[]).map((x) => x.text), ["zwei"]);
});

test("sortiereTodos: offene nach Anlage, erledigte zuletzt erledigt zuerst", () => {
  const t = (id: string, am: string, erledigt_am: string | null): TodoDto => ({ id, text: id, erledigt: erledigt_am !== null, von: "x", am, erledigt_von: erledigt_am ? "x" : null, erledigt_am });
  const s = sortiereTodos([t("c", "3", null), t("z1", "1", "5"), t("a", "1", null), t("z2", "2", "9"), t("b", "2", null)]);
  assert.deepEqual(
    s.map((x) => x.id),
    ["a", "b", "c", "z2", "z1"],
  );
});

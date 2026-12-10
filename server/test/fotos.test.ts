import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { FastifyInstance } from "fastify";
import type { BibFotoDto, FotoDto } from "../../shared/fotos.ts";
import { buildApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { raeumeFotosAuf } from "../src/store/fotos.ts";

// KÜNSTLICHE TESTDATEN: Bytes sind nur Bildköpfe, keine echten Fotos; Namen erfunden.

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 0xff, 0xd9]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([4, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);

async function testApp(t: TestContext): Promise<{ app: FastifyInstance; data: string }> {
  const dir = mkdtempSync(join(tmpdir(), "metis-fotos-"));
  const data = join(dir, "data");
  const app = await buildApp({ dataDir: data, seedDir: false, docsDir: join(dir, "docs") });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { app, data };
}

const als = (name: string) => ({ "x-metis-user": encodeURIComponent(name) });
const hochladen = (bild = JPEG, vorschau = WEBP) => ({ bild: bild.toString("base64"), vorschau: vorschau.toString("base64"), breite: 1600, hoehe: 1200, dateiname: "wand.jpg", aufgenommen_am: "2026-11-02T10:00:00Z" });

test("Fotos: hochladen, Angaben und Dateien abrufen", async (t) => {
  const { app, data } = await testApp(t);
  const r = await app.inject({ method: "POST", url: "/api/fotos", headers: als("Anna"), payload: hochladen() });
  assert.equal(r.statusCode, 201);
  const f = r.json() as FotoDto;
  assert.match(f.id, /^[a-z0-9]{16}$/);
  assert.equal(f.mime, "image/jpeg");
  assert.equal(f.bytes, JPEG.length);
  assert.equal(f.von, "Anna");
  assert.equal(f.aufgenommen_am, "2026-11-02T10:00:00.000Z");
  assert.deepEqual(readdirSync(join(data, "fotos")).sort(), [`${f.id}.jpg`, `${f.id}_v.webp`]);

  const bild = await app.inject({ method: "GET", url: `/api/fotos/${f.id}/bild` });
  assert.equal(bild.statusCode, 200);
  assert.equal(bild.headers["content-type"], "image/jpeg");
  assert.match(String(bild.headers["cache-control"]), /immutable/);
  assert.deepEqual(bild.rawPayload, JPEG);
  const v = await app.inject({ method: "GET", url: `/api/fotos/${f.id}/vorschau` });
  assert.equal(v.headers["content-type"], "image/webp");
  assert.deepEqual(v.rawPayload, WEBP);
  assert.equal((await app.inject({ method: "GET", url: `/api/fotos/${f.id}` })).json().dateiname, "wand.jpg");
});

test("Fotos: falsche Bildart, falsche Maße und fremde Kennungen werden abgelehnt", async (t) => {
  const { app } = await testApp(t);
  const svg = await app.inject({ method: "POST", url: "/api/fotos", payload: hochladen(Buffer.from("<svg></svg>")) });
  assert.equal(svg.statusCode, 400);
  const masse = await app.inject({ method: "POST", url: "/api/fotos", payload: { ...hochladen(), breite: 0 } });
  assert.equal(masse.statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/api/fotos/..%2F..%2Fmetis.sqlite/bild" })).statusCode, 404);
  assert.equal((await app.inject({ method: "GET", url: "/api/fotos/aaaaaaaaaaaaaaaa/bild" })).statusCode, 404);
});

test("Fotos der Bibliothek: anhängen, umbenennen, lösen; Aufräumen entfernt Unbenutztes", async (t) => {
  const { app, data } = await testApp(t);
  const mat = (await app.inject({ method: "POST", url: "/api/materials", headers: als("Ben"), payload: { name: "Testplatte", kategorie: "Platten" } })).json() as { id: string };
  assert.ok(mat.id);
  const f = (await app.inject({ method: "POST", url: "/api/fotos", payload: hochladen() })).json() as FotoDto;
  const unbenutzt = (await app.inject({ method: "POST", url: "/api/fotos", payload: hochladen() })).json() as FotoDto;

  const b = await app.inject({ method: "POST", url: "/api/bibliothek/fotos", headers: als("Ben"), payload: { fotoId: f.id, art: "material", bibId: mat.id, titel: "  Kante   " } });
  assert.equal(b.statusCode, 201);
  assert.equal((b.json() as BibFotoDto).titel, "Kante");
  const doppelt = await app.inject({ method: "POST", url: "/api/bibliothek/fotos", payload: { fotoId: f.id, art: "material", bibId: mat.id } });
  assert.equal(doppelt.statusCode, 400);
  const neu = (await app.inject({ method: "PATCH", url: `/api/bibliothek/fotos/${f.id}`, payload: { titel: "Stoß" } })).json() as BibFotoDto;
  assert.equal(neu.titel, "Stoß");
  assert.equal(neu.breite, 1600);
  assert.deepEqual(((await app.inject({ method: "GET", url: "/api/bibliothek/fotos" })).json() as BibFotoDto[]).map((x) => x.fotoId), [f.id]);

  // Aufräumen mit einer Uhr zwei Tage in der Zukunft: das unbenutzte geht, das verknüpfte bleibt.
  const ordner = join(data, "fotos");
  writeFileSync(join(ordner, "zzzzzzzzzzzzzzzz.jpg.teil"), "x");
  const alt = new Date(Date.now() - 3 * 24 * 3600 * 1000);
  for (const n of readdirSync(ordner)) utimesSync(join(ordner, n), alt, alt);
  const db = openDb(data);
  try {
    const erg = raeumeFotosAuf(db, ordner, 24 * 3600 * 1000, Date.now() + 2 * 24 * 3600 * 1000);
    assert.equal(erg.fotos, 1);
    assert.equal(erg.dateien, 3); // Bild und Vorschau des unbenutzten, abgebrochene Teildatei
    assert.equal(existsSync(join(ordner, `${unbenutzt.id}.jpg`)), false);
    assert.equal(existsSync(join(ordner, `${f.id}.jpg`)), true);
  } finally {
    db.close();
  }

  // Datensatz gelöscht → Verknüpfung fällt beim Aufräumen weg.
  assert.equal((await app.inject({ method: "DELETE", url: `/api/materials/${mat.id}` })).statusCode, 204);
  const db2 = openDb(data);
  try {
    const erg = raeumeFotosAuf(db2, ordner, 24 * 3600 * 1000, Date.now() + 2 * 24 * 3600 * 1000);
    assert.equal(erg.bibVerknuepfungen, 1);
    assert.equal(erg.fotos, 1);
  } finally {
    db2.close();
  }
  assert.equal((await app.inject({ method: "DELETE", url: `/api/bibliothek/fotos/${f.id}` })).statusCode, 404);
});

test("Fotos im Speicherstand: ein foto-Element hält seine Datei fest", async (t) => {
  const { app, data } = await testApp(t);
  const p = (await app.inject({ method: "POST", url: "/api/projects", payload: { name: "Testhaus" } })).json() as { saves: { id: string }[] };
  const saveId = p.saves[0]!.id;
  const f = (await app.inject({ method: "POST", url: "/api/fotos", payload: hochladen() })).json() as FotoDto;
  const db = openDb(data);
  try {
    db.sqlite
      .prepare("INSERT INTO elements (save_id, id, type, data, version, updated_by, updated_at) VALUES (?, ?, 'foto', ?, 1, 't', 't')")
      .run(saveId, "foto1", JSON.stringify({ datei: f.id, breite: 1600, hoehe: 1200, ziel: { art: "flaeche", geschossId: "g", raumKey: "r", flaecheKey: "w0" } }));
    const zukunft = Date.now() + 2 * 24 * 3600 * 1000;
    assert.equal(raeumeFotosAuf(db, join(data, "fotos"), 24 * 3600 * 1000, zukunft).fotos, 0);
    db.sqlite.prepare("DELETE FROM elements WHERE id = 'foto1'").run();
    assert.equal(raeumeFotosAuf(db, join(data, "fotos"), 24 * 3600 * 1000, zukunft).fotos, 1);
  } finally {
    db.close();
  }
});

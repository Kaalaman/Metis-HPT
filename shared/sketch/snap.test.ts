import { test } from "node:test";
import assert from "node:assert/strict";
import { fange, fangeRaster, fangeWinkel, fangKontext } from "./snap.ts";
import type { FangKontext } from "./snap.ts";
import { schlageBedingungenVor, nachbarLinien } from "./autoconstraints.ts";
import { applyOps, fromElements, wandKetteAnlegen } from "./sketch.ts";
import { vec } from "./geometry.ts";

const nah = (a: number, b: number, tol = 1e-6): void => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

const kontext: FangKontext = {
  punkte: [
    { id: "p1", x: 0, y: 0 },
    { id: "p2", x: 400, y: 0 },
    { id: "p3", x: 400, y: 300 },
  ],
  linien: [
    { id: "l1", a: vec(0, 0), b: vec(400, 0) },
    { id: "l2", a: vec(400, 0), b: vec(400, 300) },
  ],
};

test("Raster: Standard 10 cm, einstellbar", () => {
  assert.deepEqual(fangeRaster(vec(123.4, 87.6)), { x: 120, y: 90 });
  assert.deepEqual(fangeRaster(vec(123.4, 87.6), 25), { x: 125, y: 100 });
  const f = fange(vec(123.4, 187.6), kontext, { fluchten: false });
  assert.equal(f.art, "raster");
  assert.deepEqual(f.punkt, { x: 120, y: 190 });
});

test("Endpunkt hat Vorrang", () => {
  const f = fange(vec(403, -4), kontext);
  assert.equal(f.art, "endpunkt");
  assert.equal(f.punktId, "p2");
  assert.deepEqual(f.punkt, { x: 400, y: 0 });
});

test("Mittelpunkt einer Linie", () => {
  const f = fange(vec(203, 4), kontext);
  assert.equal(f.art, "mittelpunkt");
  assert.equal(f.linieId, "l1");
  assert.deepEqual(f.punkt, { x: 200, y: 0 });
});

test("Punkt auf Linie", () => {
  const f = fange(vec(87, 5), kontext, { fluchten: false });
  assert.equal(f.art, "linie");
  assert.equal(f.linieId, "l1");
  nah(f.punkt.x, 87);
  nah(f.punkt.y, 0);
  nah(f.t ?? -1, 87 / 400);
});

test("Fluchtlinien: senkrecht über p3 und waagrecht neben p3", () => {
  const f = fange(vec(403, 512), kontext);
  assert.equal(f.art, "flucht");
  // p2 und p3 haben dieselbe x-Lage; einer von beiden wird genannt.
  assert.ok(f.fluchtXPunktId === "p2" || f.fluchtXPunktId === "p3");
  nah(f.punkt.x, 400);
  nah(f.punkt.y, 510); // freie Achse rastet auf das Raster
  const g = fange(vec(163, 296), kontext);
  assert.equal(g.art, "flucht");
  assert.equal(g.fluchtYPunktId, "p3");
  nah(g.punkt.y, 300);
  nah(g.punkt.x, 160);
  assert.equal(g.hilfslinien.length, 1);
});

test("Flucht trifft Linie: Schnittpunkt auf der Linie", () => {
  const k: FangKontext = { punkte: [{ id: "q", x: 150, y: 200 }], linien: [{ id: "l1", a: vec(0, 0), b: vec(400, 0) }] };
  const f = fange(vec(153, 4), k, { mittelpunkte: false });
  assert.equal(f.art, "linie");
  assert.equal(f.fluchtXPunktId, "q");
  nah(f.punkt.x, 150);
  nah(f.punkt.y, 0);
});

test("Winkelfang 15° relativ zum Startpunkt, Länge auf Raster", () => {
  const leer: FangKontext = { punkte: [], linien: [], start: vec(100, 100) };
  // 31° und Länge ~233 → 30°, Länge 230
  const ziel = vec(100 + 233 * Math.cos((31 * Math.PI) / 180), 100 + 233 * Math.sin((31 * Math.PI) / 180));
  const f = fange(ziel, leer, { fluchten: false });
  assert.equal(f.art, "winkel");
  nah(f.winkel_grad ?? 0, 30);
  nah(f.punkt.x, 100 + 230 * Math.cos(Math.PI / 6), 1e-6);
  nah(f.punkt.y, 100 + 230 * Math.sin(Math.PI / 6), 1e-6);
  // Außerhalb der Toleranz kein Winkelfang.
  assert.equal(fangeWinkel(vec(100 + 200, 100 + 200 * Math.tan((23 * Math.PI) / 180)), vec(100, 100)), null);
  // Nach unten ist +90° (y zeigt nach unten).
  nah(fangeWinkel(vec(102, 300), vec(100, 100))?.winkel_grad ?? 0, 90);
});

test("Fang abschaltbar (Alt)", () => {
  const f = fange(vec(403.3, -4.2), kontext, { aktiv: false });
  assert.equal(f.art, "kein");
  assert.deepEqual(f.punkt, { x: 403.3, y: -4.2 });
});

test("Fangkontext aus der Skizze, mit Ausnahmen", () => {
  let n = 0;
  let s = fromElements([], "g");
  const k = wandKetteAnlegen(s, [vec(0, 0), vec(400, 0), vec(400, 300)], undefined, { neueId: () => `e${++n}` });
  s = applyOps(s, k.ops);
  assert.equal(fangKontext(s).punkte.length, 3);
  assert.equal(fangKontext(s).linien.length, 2);
  const ohne = fangKontext(s, vec(0, 0), new Set([k.punktIds[2]!]));
  assert.equal(ohne.punkte.length, 2);
  assert.equal(ohne.linien.length, 1);
});

test("automatische Bedingungen: waagrecht, senkrecht", () => {
  const basis = { geschossId: "g", linieId: "neu", aId: "a", bId: "b" };
  const w = schlageBedingungenVor({ ...basis, a: vec(0, 0), b: vec(300, 1) });
  assert.deepEqual(w, [{ geschossId: "g", art: "waagrecht", refs: ["neu"], auto: true }]);
  const s = schlageBedingungenVor({ ...basis, a: vec(0, 0), b: vec(-1, 300) });
  assert.equal(s[0]?.art, "senkrecht");
  assert.equal(schlageBedingungenVor({ ...basis, a: vec(0, 0), b: vec(300, 30) }).length, 0);
});

test("automatische Bedingungen: rechtwinklig und parallel zur Nachbarwand", () => {
  const basis = { geschossId: "g", linieId: "neu", aId: "a", bId: "b" };
  const schraeg = { id: "vor", a: vec(0, 0), b: vec(300, 100) };
  const r = schlageBedingungenVor({ ...basis, a: vec(300, 100), b: vec(200, 400), nachbarn: [schraeg] });
  assert.deepEqual(r, [{ geschossId: "g", art: "rechtwinklig", refs: ["neu", "vor"], auto: true }]);
  const p = schlageBedingungenVor({ ...basis, a: vec(0, 200), b: vec(600, 400), nachbarn: [schraeg] });
  assert.deepEqual(p.map((b) => b.art), ["parallel"]);
  // Waagrechte Linie neben senkrechter Nachbarin: nur waagrecht, kein zusätzliches rechtwinklig.
  const h = schlageBedingungenVor({ ...basis, a: vec(0, 0), b: vec(300, 0), nachbarn: [{ id: "v", a: vec(0, 0), b: vec(0, 300) }] });
  assert.deepEqual(h.map((b) => b.art), ["waagrecht"]);
});

test("automatische Bedingungen aus dem Fang: deckungsgleich, Punkt auf Linie, mittig", () => {
  const basis = { geschossId: "g", linieId: "neu", aId: "a", bId: "b", a: vec(0, 0), b: vec(300, 200) };
  const end = fange(vec(402, 1), kontext);
  const d = schlageBedingungenVor({ ...basis, fangB: end });
  assert.deepEqual(d, [{ geschossId: "g", art: "deckungsgleich", refs: ["b", "p2"], auto: true }]);
  // Die Linie benutzt den gefangenen Punkt selbst: nichts nötig.
  assert.equal(schlageBedingungenVor({ ...basis, bId: "p2", fangB: end }).length, 0);
  const lin = fange(vec(87, 5), kontext, { fluchten: false });
  assert.deepEqual(schlageBedingungenVor({ ...basis, fangA: lin })[0], { geschossId: "g", art: "punkt_auf_linie", refs: ["a", "l1"], auto: true });
  const mit = fange(vec(203, 4), kontext);
  assert.deepEqual(schlageBedingungenVor({ ...basis, fangB: mit })[0], { geschossId: "g", art: "mittig", refs: ["b", "l1"], auto: true });
});

test("Nachbarlinien aus der Skizze: vorherige Wand zuerst", () => {
  let n = 0;
  let s = fromElements([], "g");
  const k = wandKetteAnlegen(s, [vec(0, 0), vec(300, 100), vec(200, 400)], undefined, { neueId: () => `e${++n}` });
  s = applyOps(s, k.ops);
  const nb = nachbarLinien(s, { linieId: k.linieIds[1]!, aId: k.punktIds[1]!, bId: k.punktIds[2]! });
  assert.deepEqual(nb.map((x) => x.id), [k.linieIds[0]]);
  const e = s.linien.get(k.linieIds[1]!)!;
  const v = schlageBedingungenVor({ geschossId: "g", linieId: e.id, aId: e.data.a, bId: e.data.b, a: vec(300, 100), b: vec(200, 400), nachbarn: nb });
  assert.deepEqual(v.map((b) => b.art), ["rechtwinklig"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Punkt } from "./poly.ts";
import {
  bereinige,
  flaeche,
  flaecheSigniert,
  rahmen,
  schwerpunkt,
  teileAnGerade,
  teileInStreifen,
  ueberdeckteFlaeche,
  umfang,
} from "./poly.ts";

const P = (x: number, y: number): Punkt => ({ x, y });
const rechteck = (x: number, y: number, b: number, h: number): Punkt[] => [P(x, y), P(x + b, y), P(x + b, y + h), P(x, y + h)];
const nah = (ist: number, soll: number, tol = 1e-6): void => {
  assert.ok(Math.abs(ist - soll) <= tol, `erwartet ${soll}, erhalten ${ist}`);
};
const summe = (teile: Punkt[][]): number => teile.reduce((s, t) => s + flaeche(t), 0);

test("Fläche, Umfang, Rahmen, Schwerpunkt eines Rechtecks", () => {
  const r = rechteck(10, 20, 620, 520);
  // 620 * 520 = 322400 cm²; Umfang 2 * (620 + 520) = 2280
  nah(flaeche(r), 322400);
  assert.ok(flaecheSigniert(r) > 0, "am Bildschirm im Uhrzeigersinn = positiv");
  assert.ok(flaecheSigniert(r.slice().reverse()) < 0);
  nah(umfang(r), 2280);
  assert.deepEqual(rahmen(r), { minX: 10, minY: 20, maxX: 630, maxY: 540, breite: 620, hoehe: 520 });
  const s = schwerpunkt(r);
  nah(s.x, 320);
  nah(s.y, 280);
});

test("bereinige entfernt doppelte und geradlinige Punkte", () => {
  const p = [P(0, 0), P(50, 0), P(100, 0), P(100, 0), P(100, 100), P(0, 100), P(0, 0)];
  assert.deepEqual(bereinige(p), [P(0, 0), P(100, 0), P(100, 100), P(0, 100)]);
});

test("Rechteck an einer Geraden teilen", () => {
  const r = rechteck(0, 0, 400, 300);
  // Gerade y = 100: oben 400 * 100, unten 400 * 200
  const oben = teileAnGerade(r, P(0, 1), 100, -1);
  const unten = teileAnGerade(r, P(0, 1), 100, 1);
  assert.equal(oben.length, 1);
  assert.equal(unten.length, 1);
  nah(flaeche(oben[0]!), 40000);
  nah(flaeche(unten[0]!), 80000);
  // Gerade außerhalb: alles oder nichts
  assert.equal(teileAnGerade(r, P(0, 1), 500, 1).length, 0);
  nah(summe(teileAnGerade(r, P(0, 1), 500, -1)), 120000);
  // Gerade genau auf einer Kante: kein Stück ohne Fläche
  assert.equal(teileAnGerade(r, P(0, 1), 300, 1).length, 0);
  nah(summe(teileAnGerade(r, P(0, 1), 300, -1)), 120000);
});

test("L-Form: Schnitt genau durch die innere Ecke ergibt zwei saubere Rechtecke", () => {
  const l = [P(0, 0), P(400, 0), P(400, 200), P(200, 200), P(200, 400), P(0, 400)];
  const unten = teileAnGerade(l, P(0, 1), 200, 1);
  assert.equal(unten.length, 1);
  assert.equal(unten[0]!.length, 4, "keine Brücke ohne Fläche entlang der Schnittgeraden");
  nah(flaeche(unten[0]!), 200 * 200);
  assert.deepEqual(rahmen(unten[0]!), { minX: 0, minY: 200, maxX: 200, maxY: 400, breite: 200, hoehe: 200 });
  const oben = teileAnGerade(l, P(0, 1), 200, -1);
  assert.equal(oben.length, 1);
  assert.equal(oben[0]!.length, 4);
  nah(flaeche(oben[0]!), 400 * 200);
});

test("U-Form: die Schenkel werden getrennte Vielecke", () => {
  // U nach unten offen: Steg oben 600 x 200, zwei Schenkel je 200 x 200
  const u = [P(0, 0), P(600, 0), P(600, 400), P(400, 400), P(400, 200), P(200, 200), P(200, 400), P(0, 400)];
  nah(flaeche(u), 600 * 200 + 2 * 200 * 200);
  for (const poly of [u, u.slice().reverse()]) {
    const schenkel = teileAnGerade(poly, P(0, 1), 300, 1);
    assert.equal(schenkel.length, 2);
    for (const s of schenkel) {
      assert.equal(s.length, 4);
      nah(flaeche(s), 200 * 100);
    }
    const xs = schenkel.map((s) => rahmen(s).minX).sort((a, b) => a - b);
    assert.deepEqual(xs, [0, 400]);
    // Gegenseite bleibt ein Stück: 600 * 200 + 2 * 200 * 100 = 160000
    const rest = teileAnGerade(poly, P(0, 1), 300, -1);
    assert.equal(rest.length, 1);
    nah(flaeche(rest[0]!), 160000);
    assert.equal(rest[0]!.length, 8);
    // Schnitt genau auf Höhe der inneren Kante (y = 200)
    const ab200 = teileAnGerade(poly, P(0, 1), 200, 1);
    assert.equal(ab200.length, 2);
    nah(summe(ab200), 2 * 200 * 200);
    const bis200 = teileAnGerade(poly, P(0, 1), 200, -1);
    assert.equal(bis200.length, 1);
    assert.equal(bis200[0]!.length, 4);
    nah(flaeche(bis200[0]!), 600 * 200);
  }
});

test("Schräge Gerade und Streifen: Teilflächen ergänzen sich zur ganzen Fläche", () => {
  const f = [P(0, 0), P(500, 0), P(500, 300), P(350, 450), P(0, 450)];
  const n = P(Math.SQRT1_2, Math.SQRT1_2);
  const a = teileAnGerade(f, n, 300, 1);
  const b = teileAnGerade(f, n, 300, -1);
  nah(summe(a) + summe(b), flaeche(f), 1e-4);
  const streifen = [-Infinity, 100, 250, 400, Infinity];
  let s = 0;
  for (let i = 0; i + 1 < streifen.length; i++) s += summe(teileInStreifen(f, P(0, 1), streifen[i]!, streifen[i + 1]!));
  nah(s, flaeche(f), 1e-4);
});

test("überdeckte Fläche: Überlappung zählt einmal, Überstand gar nicht", () => {
  const basis = rechteck(0, 0, 400, 300);
  // Ein Loch 100 x 100 ganz innen
  nah(ueberdeckteFlaeche(basis, [rechteck(50, 50, 100, 100)]), 10000);
  // Zwei Löcher 100 x 100, Überlappung 50 x 100: 10000 + 10000 - 5000 = 15000
  nah(ueberdeckteFlaeche(basis, [rechteck(50, 50, 100, 100), rechteck(100, 50, 100, 100)]), 15000);
  // Loch ragt 50 über den rechten Rand: nur 50 x 100 zählen
  nah(ueberdeckteFlaeche(basis, [rechteck(350, 100, 100, 100)]), 5000);
  // Dreieck (0,0) (200,0) (0,200) geschnitten mit Rechteck 0..100 x 0..100: ganz enthalten = 10000
  nah(ueberdeckteFlaeche([P(0, 0), P(200, 0), P(0, 200)], [rechteck(0, 0, 100, 100)]), 10000);
  // dasselbe Rechteck bei 50..150: jenseits von x + y = 200 liegt das Dreieck
  // (150,50) (150,150) (50,150) = 100 * 100 / 2 = 5000 → es bleiben 10000 - 5000 = 5000
  nah(ueberdeckteFlaeche([P(0, 0), P(200, 0), P(0, 200)], [rechteck(50, 50, 100, 100)]), 5000);
  nah(ueberdeckteFlaeche(basis, []), 0);
});

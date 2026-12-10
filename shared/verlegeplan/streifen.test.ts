import assert from "node:assert/strict";
import { test } from "node:test";
import type { Pt } from "./poly.ts";
import { ausdehnungImBand, bandFlaeche, gemeinsameLaenge, kuerzeEntlangX, ordneRinge, querschnittSenkrecht, querschnittWaagrecht, rasteAufLinien, schneideHalbebene, schneideStreifen, type Teilflaeche } from "./streifen.ts";

// Alle Zahlen sind künstliche Testmaße (Einheit beliebig, hier mm).

const P = (a: number[][]): Pt[] => a.map((q) => ({ x: q[0]!, y: q[1]! }));
const R = (x: number, y: number, w: number, h: number): Pt[] => P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
const nah = (a: number, b: number, eps = 1e-6): void => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);
const teil = (aussen: Pt[], loecher: Pt[][] = []): Teilflaeche => ordneRinge([aussen, ...loecher])[0]!;

test("schneideHalbebene: Rechteck, beide Seiten", () => {
  // Rechteck 0…10 × 0…4, Schnitt bei x = 3: rechts bleibt 7 × 4 = 28, links 3 × 4 = 12.
  const r = schneideHalbebene([R(0, 0, 10, 4)], 3, 1, 1e-9)!;
  const rechts = ordneRinge(r);
  assert.equal(rechts.length, 1);
  nah(rechts[0]!.flaeche, 28);
  assert.deepEqual([rechts[0]!.x0, rechts[0]!.x1], [3, 10]);
  const links = ordneRinge(schneideHalbebene([R(0, 0, 10, 4)], 3, -1, 1e-9)!);
  nah(links[0]!.flaeche, 12);
  assert.deepEqual([links[0]!.x0, links[0]!.x1], [0, 3]);
  // Ganz innen / ganz außen.
  nah(ordneRinge(schneideHalbebene([R(0, 0, 10, 4)], -1, 1, 1e-9)!)[0]!.flaeche, 40);
  assert.equal(schneideHalbebene([R(0, 0, 10, 4)], 11, 1, 1e-9)!.length, 0);
});

test("schneideHalbebene: U-Form zerfällt in zwei getrennte Stücke, nicht in eines mit Naht", () => {
  // U (offen nach rechts): Außen 0…10 × 0…9, Einschnitt x 4…10, y 3…6.
  // Schnitt bei x = 6, behalten x ≥ 6: zwei Rechtecke 4 × 3 (unten y 0…3, oben y 6…9), je 12.
  const u = P([[0, 0], [10, 0], [10, 3], [4, 3], [4, 6], [10, 6], [10, 9], [0, 9]]);
  const t = ordneRinge(schneideHalbebene([u], 6, 1, 1e-9)!).sort((a, b) => a.y0 - b.y0);
  assert.equal(t.length, 2);
  nah(t[0]!.flaeche, 12);
  nah(t[1]!.flaeche, 12);
  assert.deepEqual([t[0]!.y0, t[0]!.y1, t[1]!.y0, t[1]!.y1], [0, 3, 6, 9]);
  // Links davon (x ≤ 6) bleibt ein zusammenhängendes Stück: 6 × 9 − 2 × 3 = 48.
  const l = ordneRinge(schneideHalbebene([u], 6, -1, 1e-9)!);
  assert.equal(l.length, 1);
  nah(l[0]!.flaeche, 48);
});

test("schneideHalbebene: Loch wird mitgeschnitten bzw. bleibt Loch", () => {
  // Außen 0…10 × 0…10 (100), Loch 4…6 × 4…6 (negativer Umlauf).
  const loch = R(4, 4, 2, 2).reverse();
  // Schnitt bei x = 5 durch das Loch: rechts 5 × 10 − 1 × 2 = 48, eine Kontur ohne Loch (Loch wird zur Bucht).
  const r = ordneRinge(schneideHalbebene([R(0, 0, 10, 10), loch], 5, 1, 1e-9)!);
  assert.equal(r.length, 1);
  assert.equal(r[0]!.loecher.length, 0);
  nah(r[0]!.flaeche, 48);
  // Schnitt bei x = 2 (links vom Loch): rechts 8 × 10 − 4 = 76, Loch bleibt.
  const s = ordneRinge(schneideHalbebene([R(0, 0, 10, 10), loch], 2, 1, 1e-9)!);
  assert.equal(s[0]!.loecher.length, 1);
  nah(s[0]!.flaeche, 76);
  // Schnitt genau an der Lochkante x = 4, behalten x ≤ 4: 4 × 10 = 40, kein Loch, kein Splitter.
  const k = ordneRinge(schneideHalbebene([R(0, 0, 10, 10), loch], 4, -1, 1e-9)!);
  assert.equal(k.length, 1);
  assert.equal(k[0]!.loecher.length, 0);
  nah(k[0]!.flaeche, 40);
});

test("schneideHalbebene: Kante auf der Schnittlinie (innerhalb der Toleranz) ergibt keinen Splitter", () => {
  // Stufe: Außen mit senkrechter Kante bei x = 5,004 (Toleranz 0,01) – Schnitt bei x = 5.
  const stufe = P([[0, 0], [10, 0], [10, 2], [5.004, 2], [5.004, 4], [0, 4]]);
  const rechts = ordneRinge(schneideHalbebene([stufe], 5, 1, 0.01)!, 1e-9);
  // Rechts bleibt nur der untere Teil 5 × 2 = 10 (kein 0,004 breiter Streifen oben).
  assert.equal(rechts.length, 1);
  nah(rechts[0]!.flaeche, 10, 1e-6);
  assert.equal(rechts[0]!.x0, 5);
  assert.deepEqual([rechts[0]!.y0, rechts[0]!.y1], [0, 2]);
  // Kontur, die die Linie nur von außen berührt (Ecke bzw. Kante auf der Linie): nichts bleibt.
  assert.equal(ordneRinge(schneideHalbebene([R(0, 0, 5, 4)], 5, 1, 0.01)!, 1e-9).length, 0);
  assert.equal(ordneRinge(schneideHalbebene([P([[0, 0], [5, 2], [0, 4]])], 5, 1, 0.01)!, 1e-9).length, 0);
});

test("schneideStreifen: schräges Stück, Dreieck, kein Schnitt nötig", () => {
  // Trapez: unten 0…10, oben 0…6, Höhe 4 (rechte Kante schräg von (10,0) nach (6,4)).
  const t = teil(P([[0, 0], [10, 0], [6, 4], [0, 4]]));
  nah(t.flaeche, 32);
  // Streifen 4…8: Fünfeck (4,0),(8,0),(8,2),(6,4),(4,4) = 4 × 4 − 2 × 2 / 2 = 14.
  const a = schneideStreifen(t, 4, 8, 1e-9)!;
  assert.equal(a.length, 1);
  nah(a[0]!.flaeche, 14);
  // Streifen 8…12: Dreieck (8,0),(10,0),(8,2) = 2; Ausdehnung nur 8…10 × 0…2.
  const b = schneideStreifen(t, 8, 12, 1e-9)!;
  nah(b[0]!.flaeche, 2);
  assert.deepEqual([b[0]!.x0, b[0]!.x1, b[0]!.y0, b[0]!.y1], [8, 10, 0, 2]);
  // Streifen umschließt alles: dasselbe Objekt zurück.
  assert.equal(schneideStreifen(t, -1, 11, 1e-9)![0], t);
  assert.equal(schneideStreifen(t, 20, 30, 1e-9)!.length, 0);
});

test("Querschnitte und gemeinsame Länge", () => {
  const u = teil(P([[0, 0], [10, 0], [10, 3], [4, 3], [4, 6], [10, 6], [10, 9], [0, 9]]));
  assert.deepEqual(querschnittSenkrecht(u, 2), [[0, 9]]);
  assert.deepEqual(querschnittSenkrecht(u, 7), [
    [0, 3],
    [6, 9],
  ]);
  assert.deepEqual(querschnittWaagrecht(u, 4), [[0, 4]]);
  // links durchgehend 0…9, rechts 0…3 und 6…9: gemeinsam 6.
  nah(gemeinsameLaenge(querschnittSenkrecht(u, 2), querschnittSenkrecht(u, 7)), 6);
});

test("bandFlaeche: Raum minus Hindernisse im Band – Bucht, Teilung, Loch, überlappende und überstehende Hindernisse", () => {
  const raum = R(0, 0, 100, 40);
  // Hindernis auf halber Bandhöhe (y 0…5 von Band 0…10): eine Fläche mit Bucht, 100 × 10 − 20 × 5 = 900.
  const bucht = bandFlaeche(raum, [R(30, 0, 20, 5)], 0, 10);
  assert.equal(bucht.length, 1);
  nah(bucht[0]!.flaeche, 900);
  // Hindernis über die volle Bandhöhe (ragt unten über den Raum hinaus): zwei Flächen 30 × 10 und 50 × 10.
  const geteilt = bandFlaeche(raum, [R(30, -5, 20, 15)], 0, 10);
  assert.equal(geteilt.length, 2);
  assert.deepEqual(geteilt.map((t) => [t.x0, t.x1]), [
    [0, 30],
    [50, 100],
  ]);
  // Hindernis mitten im Band: Loch.
  const loch = bandFlaeche(raum, [R(30, 3, 20, 4)], 0, 10);
  assert.equal(loch.length, 1);
  assert.equal(loch[0]!.loecher.length, 1);
  nah(loch[0]!.flaeche, 1000 - 80);
  // Zwei überlappende Hindernisse (30…50 und 40…60, y 0…10): zusammen 30 breit → 30 × 10 + 40 × 10.
  const ueber = bandFlaeche(raum, [R(30, 0, 20, 10), R(40, -1, 20, 12)], 0, 10);
  assert.equal(ueber.length, 2);
  nah(ueber.reduce((s, t) => s + t.flaeche, 0), 700);
  // Schräges Vieleck als Hindernis (Dreieck (20,0),(40,0),(20,10)): 1000 − 100 = 900, eine Fläche.
  const drei = bandFlaeche(raum, [P([[20, 0], [40, 0], [20, 10]])], 0, 10);
  nah(drei.reduce((s, t) => s + t.flaeche, 0), 900);
  // Nicht-konvexer Raum (L): Band 10…20 über der Stufe bei y = 15: 100 × 5 + 60 × 5 = 800.
  const L = P([[0, 0], [100, 0], [100, 15], [60, 15], [60, 40], [0, 40]]);
  const l = bandFlaeche(L, [], 10, 20);
  assert.equal(l.length, 1);
  nah(l[0]!.flaeche, 800);
});

test("rasteAufLinien, ausdehnungImBand, kuerzeEntlangX", () => {
  assert.deepEqual(rasteAufLinien(P([[1, 9.996], [2, 5]]), [0, 10], 0.01), P([[1, 10], [2, 5]]));
  // Hindernis 30…50 × 8…30 trifft Band 0…10 (auf 2 von 10), Band 30…40 nicht (nur Berührung).
  assert.deepEqual(ausdehnungImBand(R(30, 8, 20, 22), 0, 10, 0.01), [30, 50]);
  assert.equal(ausdehnungImBand(R(30, 8, 20, 22), 30, 40, 0.01), null);
  // Schräges Hindernis: Dreieck (20,0),(40,0),(20,20) im Band 10…20 reicht von x = 20 bis x = 30 (auf y = 10).
  assert.deepEqual(ausdehnungImBand(P([[20, 0], [40, 0], [20, 20]]), 10, 20, 0.01), [20, 30]);
  // Kürzen um 2 an beiden Enden: Trapez unten 0…10, oben 0…6 (Höhe 4) → unten 2…8, oben 2…4:
  // Fläche (6 + 2) / 2 × 4 = 16.
  const t = teil(P([[0, 0], [10, 0], [6, 4], [0, 4]]));
  const k = kuerzeEntlangX(t, 2);
  assert.equal(k.length, 1);
  nah(k[0]!.flaeche, 16, 1e-4);
  nah(k[0]!.x0, 2);
  nah(k[0]!.x1, 8);
});

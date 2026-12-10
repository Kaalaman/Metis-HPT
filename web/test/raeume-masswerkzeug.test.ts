import assert from "node:assert/strict";
import { test } from "node:test";
import { kanteZwischen, naechsterRand, stelleBei } from "../src/views/raeume/logik.ts";

// Nur künstliche Testwerte.
const P = (x: number, y: number) => ({ x, y });
const formen = [
  { id: "umriss", punkte: [P(0, 0), P(400, 0), P(400, 300), P(0, 300)] },
  { id: "a1", punkte: [P(100, 100), P(150, 100), P(150, 150), P(100, 150)] },
  { id: "hl:1", punkte: [P(200, 50), P(300, 50)] },
];

test("Maß-Werkzeug: Ecke vor Kante, sonst nächste Kante", () => {
  assert.deepEqual(stelleBei(formen, P(103, 98), 5), { art: "ecke", id: "a1", ecke: 0 });
  assert.deepEqual(stelleBei(formen, P(125, 152), 5), { art: "kante", id: "a1", kante: 2 });
  assert.deepEqual(stelleBei(formen, P(398, 150), 5), { art: "kante", id: "umriss", kante: 1 });
  // Hilfslinie: nur die eine Kante, keine Schlusskante zurück zum Anfang.
  assert.deepEqual(stelleBei(formen, P(250, 52), 5), { art: "kante", id: "hl:1", kante: 0 });
  assert.equal(stelleBei(formen, P(250, 200), 5), null);
});

test("Maß-Werkzeug: Nachbarecken sind eine Kante, sonst Diagonale", () => {
  assert.equal(kanteZwischen(4, 0, 1), 0);
  assert.equal(kanteZwischen(4, 1, 0), 0);
  assert.equal(kanteZwischen(4, 3, 0), 3);
  assert.equal(kanteZwischen(4, 0, 2), null);
});

test("Maß-Werkzeug: nächste Seite des Rahmens", () => {
  assert.equal(naechsterRand(P(2, 150), 400, 300), "links");
  assert.equal(naechsterRand(P(399, 10), 400, 300), "rechts");
  assert.equal(naechsterRand(P(200, 1), 400, 300), "oben");
  assert.equal(naechsterRand(P(200, 297), 400, 300), "unten");
});

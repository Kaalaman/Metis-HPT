import assert from "node:assert/strict";
import { test } from "node:test";
import { kantenWinkel, linienAus, naechsteLinie, systemDrehung } from "../src/views/raeume/logik.ts";

test("kantenWinkel: Richtung ohne Sinn, 0 ≤ w < 180", () => {
  assert.equal(kantenWinkel({ x: 0, y: 0 }, { x: 10, y: 0 }), 0);
  assert.equal(kantenWinkel({ x: 10, y: 0 }, { x: 0, y: 0 }), 0);
  assert.equal(kantenWinkel({ x: 0, y: 0 }, { x: 0, y: 5 }), 90);
  assert.equal(kantenWinkel({ x: 0, y: 5 }, { x: 0, y: 0 }), 90);
  assert.equal(kantenWinkel({ x: 0, y: 0 }, { x: 10, y: 10 }), 45);
  assert.equal(kantenWinkel({ x: 0, y: 0 }, { x: 10, y: -10 }), 135);
  assert.equal(kantenWinkel({ x: 0, y: 0 }, { x: -10, y: 0.0001 }), 0);
});

test("linienAus und naechsteLinie: Kanten der Ringe und Strecken, nächste im Radius", () => {
  const quadrat = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];
  const linien = linienAus([quadrat], [[{ x: 20, y: 20 }, { x: 80, y: 60 }]]);
  assert.equal(linien.length, 5);
  assert.equal(naechsteLinie(linien, { x: 50, y: 2 }, 5), 0);
  assert.equal(naechsteLinie(linien, { x: 98, y: 50 }, 5), 1);
  assert.equal(naechsteLinie(linien, { x: 50, y: 41 }, 5), 4);
  assert.equal(naechsteLinie(linien, { x: 50, y: 30 }, 5), null);
});

test("systemDrehung: Reihen x bei 0°, Reihen y bei 90°, Ergebnis in (-90, 90]", () => {
  assert.equal(systemDrehung(0, "x"), 0);
  assert.equal(systemDrehung(30, "x"), 30);
  assert.equal(systemDrehung(120, "x"), -60);
  assert.equal(systemDrehung(90, "y"), 0);
  assert.equal(systemDrehung(0, "y"), 90);
  assert.equal(systemDrehung(100, "y"), 10);
  assert.equal(systemDrehung(45, "y"), -45);
});

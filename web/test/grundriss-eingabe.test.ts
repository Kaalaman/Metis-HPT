import assert from "node:assert/strict";
import { test } from "node:test";
import { eingabeLeer, eingabeTaste, eingabeWerte, LEERE_EINGABE, zielAusEingabe, type MassEingabe } from "../src/views/grundriss/eingabe.ts";

function tippe(text: string[], start: MassEingabe = LEERE_EINGABE): MassEingabe {
  let e = start;
  for (const t of text) {
    const n = eingabeTaste(e, t);
    assert.ok(n, `Taste ${t} gehört zur Eingabe`);
    e = n;
  }
  return e;
}

const nah = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);

test("Ziffern und Komma füllen die Länge", () => {
  const e = tippe(["3", "5", "0", ",", "5"]);
  assert.equal(e.laenge, "350,5");
  assert.equal(e.feld, "laenge");
  assert.deepEqual(eingabeWerte(e), { laenge: 350.5, winkel: null });
});

test("Punkt gilt als Komma, ein zweites Komma wird übergangen", () => {
  const e = tippe(["1", ".", "5", ",", "2"]);
  assert.equal(e.laenge, "1,52");
  assert.equal(tippe([","]).laenge, "0,");
});

test("Tab wechselt zum Winkel und zurück; Minus nur am Anfang des Winkels", () => {
  let e = tippe(["2", "0", "0", "Tab", "-", "4", "5"]);
  assert.equal(e.feld, "winkel");
  assert.deepEqual(eingabeWerte(e), { laenge: 200, winkel: -45 });
  e = tippe(["-"], e);
  assert.equal(e.winkel, "-45");
  e = tippe(["Tab", "-"], e);
  assert.equal(e.feld, "laenge");
  assert.equal(e.laenge, "200");
});

test("Rücktaste löscht; bei leerer Eingabe gehört sie nicht mehr zur Eingabe", () => {
  let e = tippe(["1", "2", "Backspace"]);
  assert.equal(e.laenge, "1");
  e = tippe(["Backspace"], e);
  assert.ok(eingabeLeer(e));
  assert.equal(eingabeTaste(e, "Backspace"), null);
});

test("Andere Tasten gehören nicht zur Eingabe", () => {
  assert.equal(eingabeTaste(LEERE_EINGABE, "w"), null);
  assert.equal(eingabeTaste(LEERE_EINGABE, "Enter"), null);
  assert.equal(eingabeTaste(LEERE_EINGABE, "Escape"), null);
});

test("Länge 0 oder nur ein Minus gilt als nicht getippt", () => {
  assert.deepEqual(eingabeWerte({ feld: "laenge", laenge: "0", winkel: "-" }), { laenge: null, winkel: null });
});

test("Ohne Eingabe gilt der Cursor", () => {
  const cursor = { x: 130, y: 40 };
  assert.equal(zielAusEingabe({ x: 0, y: 0 }, cursor, LEERE_EINGABE), cursor);
});

test("Getippte Länge gilt exakt in Richtung des Cursors", () => {
  const z = zielAusEingabe({ x: 100, y: 100 }, { x: 400, y: 100 }, { feld: "laenge", laenge: "350", winkel: "" });
  assert.deepEqual(z, { x: 450, y: 100 });
  const schraeg = zielAusEingabe({ x: 0, y: 0 }, { x: 30, y: 40 }, { feld: "laenge", laenge: "100", winkel: "" });
  nah(schraeg.x, 60);
  nah(schraeg.y, 80);
});

test("Getippter Winkel: 90° zeigt nach unten (y nach unten), Länge kommt vom Cursor", () => {
  const z = zielAusEingabe({ x: 0, y: 0 }, { x: 20, y: 300 }, { feld: "winkel", laenge: "", winkel: "90" });
  assert.deepEqual(z, { x: 0, y: 300 });
});

test("Länge und Winkel getippt: der Cursor spielt keine Rolle mehr", () => {
  const e: MassEingabe = { feld: "winkel", laenge: "200", winkel: "-90" };
  const a = zielAusEingabe({ x: 50, y: 50 }, { x: 999, y: 999 }, e);
  const b = zielAusEingabe({ x: 50, y: 50 }, { x: -3, y: 7 }, e);
  assert.deepEqual(a, { x: 50, y: -150 });
  assert.deepEqual(a, b);
});

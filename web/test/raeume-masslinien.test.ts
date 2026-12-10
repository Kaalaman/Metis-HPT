import assert from "node:assert/strict";
import { test } from "node:test";
import { flaechenMassBild, massStreckeFlaeche, UMRISS, versatzDurch, wurzelBezug } from "../src/views/raeume/logik.ts";

const quadrat = [
  { x: 0, y: 0 },
  { x: 400, y: 0 },
  { x: 400, y: 300 },
  { x: 0, y: 300 },
];
const rahmen = { breite_cm: 400, hoehe_cm: 300 };

test("massStreckeFlaeche: Kante, Diagonale und Abstand zum Rand", () => {
  assert.deepEqual(massStreckeFlaeche(quadrat, { id: "m", art: "laenge", kante: 3, wert_cm: 300 }, rahmen), { a: { x: 0, y: 300 }, b: { x: 0, y: 0 } });
  assert.deepEqual(massStreckeFlaeche(quadrat, { id: "m", art: "diagonale", von: 0, bis: 2, wert_cm: 500 }, rahmen), { a: { x: 0, y: 0 }, b: { x: 400, y: 300 } });
  const p = [{ x: 50, y: 60 }, { x: 80, y: 60 }, { x: 80, y: 90 }];
  assert.deepEqual(massStreckeFlaeche(p, { id: "m", art: "abstand", ecke: 1, rand: "rechts", wert_cm: 320 }, rahmen)?.b, { x: 400, y: 60 });
  assert.deepEqual(massStreckeFlaeche(p, { id: "m", art: "abstand", ecke: 0, rand: "oben", wert_cm: 60 }, rahmen)?.b, { x: 50, y: 0 });
  assert.equal(massStreckeFlaeche(p, { id: "m", art: "laenge", kante: 7, wert_cm: 1 }, rahmen), null);
});

test("flaechenMassBild: Kantenmaß ohne Versatz liegt außerhalb der Form, gespeicherter Versatz gilt", () => {
  // Kante 0 oben (0,0)→(400,0): rechts davon ist +y = innen, also liegt die Maßlinie oben (y < 0).
  const oben = flaechenMassBild(quadrat, { id: "m", art: "laenge", kante: 0, wert_cm: 400 }, rahmen, 20)!;
  assert.equal(oben.la.y, -20);
  assert.equal(oben.lb.y, -20);
  assert.equal(oben.textWinkel, 0);
  // Kante 2 unten (400,300)→(0,300): Text steht nicht auf dem Kopf, Linie unterhalb.
  const unten = flaechenMassBild(quadrat, { id: "m", art: "laenge", kante: 2, wert_cm: 400 }, rahmen, 20)!;
  assert.equal(unten.la.y, 320);
  assert.equal(unten.textWinkel, 0);
  const eigen = flaechenMassBild(quadrat, { id: "m", art: "laenge", kante: 0, wert_cm: 400, versatz_cm: 35 }, rahmen, 20)!;
  assert.equal(eigen.la.y, 35);
  const diag = flaechenMassBild(quadrat, { id: "m", art: "diagonale", von: 0, bis: 2, wert_cm: 500 }, rahmen, 20)!;
  assert.deepEqual(diag.la, { x: 0, y: 0 });
});

test("versatzDurch: Abstand rechts von a→b positiv, gerundet auf 1 mm", () => {
  assert.equal(versatzDurch({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 30, y: 12.34 }), 12.3);
  assert.equal(versatzDurch({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 30, y: -7 }), -7);
  assert.equal(versatzDurch({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 3, y: 3 }), 0);
  // Ein Versatz aus dem Cursor legt die Maßlinie genau durch den Cursor.
  const v = versatzDurch(quadrat[0]!, quadrat[1]!, { x: 200, y: -42 });
  const b = flaechenMassBild(quadrat, { id: "m", art: "laenge", kante: 0, wert_cm: 400, versatz_cm: v }, rahmen, 20)!;
  assert.equal(b.la.y, -42);
});

test("wurzelBezug: folgt Hilfslinien bis zur Ecke oder zum freien Ende", () => {
  const linien = [
    { id: "1", a: { x: 0, y: 0 }, b: { x: 1, y: 1 }, anB: { form: UMRISS, ecke: 2 } },
    { id: "2", a: { x: 1, y: 1 }, b: { x: 5, y: 5 }, anA: { form: "hl:1", ecke: 1 } },
    { id: "3", a: { x: 5, y: 5 }, b: { x: 9, y: 9 }, anA: { form: "hl:2", ecke: 1 } },
  ];
  assert.deepEqual(wurzelBezug(linien, { form: "hl:1", ecke: 1 }), { form: UMRISS, ecke: 2 });
  assert.deepEqual(wurzelBezug(linien, { form: "hl:2", ecke: 0 }), { form: UMRISS, ecke: 2 });
  assert.deepEqual(wurzelBezug(linien, { form: "hl:2", ecke: 1 }), { form: "hl:2", ecke: 1 });
  assert.deepEqual(wurzelBezug(linien, { form: "aus", ecke: 0 }), { form: "aus", ecke: 0 });
  const kreis = [
    { id: "1", a: { x: 0, y: 0 }, b: { x: 1, y: 1 }, anA: { form: "hl:2", ecke: 0 } },
    { id: "2", a: { x: 0, y: 0 }, b: { x: 1, y: 1 }, anA: { form: "hl:1", ecke: 0 } },
  ];
  assert.ok(wurzelBezug(kreis, { form: "hl:1", ecke: 0 }));
});

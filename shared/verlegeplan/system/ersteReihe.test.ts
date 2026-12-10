/**
 * Gespeicherte Breite der ersten Reihe („Schmale Streifen vermeiden“): Mit passendem Schlüssel
 * entfällt die Suche, ein fremder Schlüssel wird nicht beachtet. Alle Maße sind künstliche
 * Testwerte (keine Herstellerwerte).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { P2 } from "./baender.ts";
import { ersteReiheSchluessel, planeSystem, type SystemErgebnis, type SystemOptionen, type SystemRaum } from "./kern.ts";
import type { SystemParameter } from "./parameter.ts";

const TEST: SystemParameter = {
  plattenlaenge_mm: 1000,
  plattenbreite_mm: 400,
  kante: "nut-feder",
  mitLeisten: false,
  leistenbreite_mm: 50,
  leistenlaenge_mm: 2000,
  reihenrichtung: "x",
  beginnGegenueber: false,
  randabstand_mm: 0,
  randreihenGleich: false,
  ersteReihe_mm: 400,
  randreiheMindestbreite_mm: 0,
  schmaleStreifenVermeiden: true,
  mindestStreifenbreite_mm: 150,
  plattenMindestlaenge_mm: 200,
  plattenVersatz_mm: 200,
  leistenWandabstand_mm: 10,
  leistenStossfuge_mm: 2,
  leistenMindestlaenge_mm: 300,
  leistenVersatz_mm: 300,
  saegeschnitt_mm: 3,
  resteNutzen: true,
  optimieren: false,
  leistenOptimieren: false,
  randreihenAusResten: true,
  laengsrestNutzen: true,
  verschnittzuschlag_prozent: 0,
};

const P = (a: number[][]): P2[] => a.map((q) => ({ x: q[0]!, y: q[1]! }));

function plane(raum: SystemRaum, p: SystemParameter, opt: SystemOptionen = {}): SystemErgebnis {
  const r = planeSystem(raum, p, null, opt);
  assert.equal(r.ok, true);
  if (!r.ok) throw new Error("unreachable");
  return r;
}

test("Schlüssel: kurz, gleich für gleiche Eingabe, verschieden für andere, mit Verfahrensstand", () => {
  const a = ersteReiheSchluessel("[[0,0],[100,0]]");
  assert.equal(a, ersteReiheSchluessel("[[0,0],[100,0]]"));
  assert.notEqual(a, ersteReiheSchluessel("[[0,0],[101,0]]"));
  assert.match(a, /^1:[0-9a-f]{1,14}$/);
});

test("Gesuchte Breite kommt mit Schlüssel zurück; mit diesem Schlüssel gespeichert ergibt sie denselben Plan", () => {
  // Raum 3000 × 1750: Ohne Suche bliebe mit erster Reihe 400 am Ende ein Streifen von 150 – die
  // Suche wählt eine Breite, bei der kein Streifen unter 150 mm liegt.
  const raum: SystemRaum = { punkte: P([[0, 0], [3000, 0], [3000, 1750], [0, 1750]]), hindernisse: [] };
  const a = plane(raum, TEST);
  assert.ok(a.autoErsteReihe_mm != null && a.autoErsteReiheSchluessel);
  const b = plane(raum, TEST, { ersteReihe: { schluessel: a.autoErsteReiheSchluessel!, breite_mm: a.autoErsteReihe_mm! } });
  assert.equal(b.autoErsteReihe_mm, a.autoErsteReihe_mm);
  assert.deepEqual(
    b.platten.map((x) => [x.u0, x.u1, x.v0, x.v1, x.nr]),
    a.platten.map((x) => [x.u0, x.u1, x.v0, x.v1, x.nr]),
  );
});

test("Passender Schlüssel: gespeicherte Breite gilt ohne Suche; fremder Schlüssel: wird übergangen", () => {
  // Eigene Geometrie, damit der Merker im Speicher aus den anderen Fällen nicht greift.
  const raum: SystemRaum = { punkte: P([[0, 0], [3100, 0], [3100, 1730], [0, 1730]]), hindernisse: [] };
  const schluessel = ersteReiheSchluessel(JSON.stringify([raum.punkte.map((q) => [Math.round(q.x), Math.round(q.y)]), [], TEST]));
  // 223 mm kann die Suche nicht wählen (sie probiert 150, 152, 154 … mm); mit passendem Schlüssel
  // gilt sie trotzdem – das zeigt, dass nicht gesucht wurde.
  const r = plane(raum, TEST, { ersteReihe: { schluessel, breite_mm: 223 } });
  assert.equal(r.autoErsteReihe_mm, 223);
  assert.equal(r.autoErsteReiheSchluessel, schluessel);
  const anderer: SystemRaum = { punkte: P([[0, 0], [3200, 0], [3200, 1730], [0, 1730]]), hindernisse: [] };
  const s = plane(anderer, TEST, { ersteReihe: { schluessel, breite_mm: 223 } });
  assert.notEqual(s.autoErsteReiheSchluessel, schluessel);
  assert.notEqual(s.autoErsteReihe_mm, 223);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { leitungsAussenmass, leitungsmassText, type Material } from "../library.ts";
import { leitungsQuerschnitt } from "./mass.ts";

// Nur künstliche Testwerte, keine Herstellermaße.

const mit = (leitungsmass: Material["leitungsmass"]): Pick<Material, "leitungsmass"> => ({ leitungsmass });

test("Leitungsmaß: rund mit Dämmung ringsum", () => {
  const a = leitungsAussenmass(mit({ querschnitt: "rund", d_aussen_mm: 20, daemmung_mm: 9 }))!;
  assert.deepEqual(a, { querschnitt: "rund", breite_mm: 38, hoehe_mm: 38, kern_breite_mm: 20, kern_hoehe_mm: 20, daemmung_mm: 9 });
  assert.equal(leitungsmassText(a), "Ø 20 mm + 9 mm Dämmung = Ø 38 mm");
});

test("Leitungsmaß: flach ohne Dämmung, Text ohne Zusatz", () => {
  const a = leitungsAussenmass(mit({ querschnitt: "flach", b_mm: 100, h_mm: 40 }))!;
  assert.equal(a.breite_mm, 100);
  assert.equal(a.hoehe_mm, 40);
  assert.equal(leitungsmassText(a), "100 × 40 mm");
});

test("Leitungsmaß: fehlende Maße ergeben kein Außenmaß, es wird nichts angenommen", () => {
  assert.equal(leitungsAussenmass(null), null);
  assert.equal(leitungsAussenmass(mit(null)), null);
  assert.equal(leitungsAussenmass(mit({ querschnitt: "rund", d_aussen_mm: null })), null);
  assert.equal(leitungsAussenmass(mit({ querschnitt: "rechteckig", b_mm: 100, h_mm: null })), null);
  // Breite und Höhe gehören nicht zu rund.
  assert.equal(leitungsAussenmass(mit({ querschnitt: "rund", b_mm: 100, h_mm: 40 })), null);
});

test("Querschnitt einer Leitung in cm: liegend und stehend", () => {
  const m = mit({ querschnitt: "rechteckig", b_mm: 200, h_mm: 50, daemmung_mm: 10 });
  const liegend = leitungsQuerschnitt(m)!;
  assert.deepEqual(liegend, { querschnitt: "rechteckig", breite_cm: 22, hoehe_cm: 7, kern_breite_cm: 20, kern_hoehe_cm: 5, daemmung_cm: 1 });
  const stehend = leitungsQuerschnitt(m, "stehend")!;
  assert.equal(stehend.breite_cm, 7);
  assert.equal(stehend.hoehe_cm, 22);
  assert.equal(stehend.kern_breite_cm, 5);
  // Rund kennt keine Lage.
  const rund = leitungsQuerschnitt(mit({ querschnitt: "rund", d_aussen_mm: 16 }), "stehend")!;
  assert.equal(rund.breite_cm, 1.6);
  assert.equal(rund.hoehe_cm, 1.6);
  assert.equal(leitungsQuerschnitt(undefined), null);
});

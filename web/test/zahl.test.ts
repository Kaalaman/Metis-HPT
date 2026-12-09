import assert from "node:assert/strict";
import { test } from "node:test";
import { anzahl, fmt, fmtDatum, fmtEingabe, parseZahl } from "../src/ui/zahl.ts";

test("parseZahl nimmt Komma und Punkt", () => {
  assert.equal(parseZahl("12,5"), 12.5);
  assert.equal(parseZahl("12.5"), 12.5);
  assert.equal(parseZahl(" 250 "), 250);
  assert.equal(parseZahl("-3,25"), -3.25);
  assert.equal(parseZahl(",5"), 0.5);
  assert.equal(parseZahl("1.234,5"), 1234.5);
  assert.equal(parseZahl("1,234.5"), 1234.5);
  assert.equal(parseZahl("1 000"), 1000);
});

test("parseZahl lehnt Ungültiges ab", () => {
  assert.equal(parseZahl(""), null);
  assert.equal(parseZahl("   "), null);
  assert.equal(parseZahl("abc"), null);
  assert.equal(parseZahl("12cm"), null);
  assert.equal(parseZahl("1,2,3"), null);
  assert.equal(parseZahl("-"), null);
});

test("fmt und fmtEingabe schreiben mit Komma", () => {
  assert.equal(fmt(1234.5), "1.234,50");
  assert.equal(fmt(3, 0), "3");
  assert.equal(fmtEingabe(12.5), "12,5");
  assert.equal(fmtEingabe(1234), "1234");
  assert.equal(fmtEingabe(0.12345), "0,123");
  assert.equal(fmtEingabe(null), "");
});

test("fmtDatum und anzahl", () => {
  const d = new Date(2026, 11, 8, 21, 40);
  assert.equal(fmtDatum(d.toISOString()), "08.12.2026, 21:40");
  assert.equal(fmtDatum("kein Datum"), "kein Datum");
  assert.equal(fmtDatum(null), "");
  assert.equal(anzahl(1, "Stand", "Stände"), "1 Stand");
  assert.equal(anzahl(0, "Stand", "Stände"), "0 Stände");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { setzeWerte } from "../src/state.ts";
import { dickenEinheit, dickeText, laengeKurz, laengenEinheit, laengeText, laengeZahl } from "../src/ui/einheit.ts";

test("Anzeige folgt der eingestellten Einheit, Genauigkeit bleibt gleich", () => {
  setzeWerte({ laengen: "cm", dicken: "mm" });
  assert.equal(laengeText(250, 1), "250,0 cm");
  assert.equal(laengeKurz(250, 1), "250");
  assert.equal(dickeText(22, 1), "22,0 mm");
  assert.equal(laengeText(null), "–");

  setzeWerte({ laengen: "m", dicken: "cm" });
  assert.equal(laengenEinheit(), "m");
  assert.equal(laengeText(250, 1), "2,500 m");
  assert.equal(laengeZahl(36.5, 1), "0,365");
  assert.equal(laengeKurz(36.5, 1), "0,365");
  assert.equal(dickenEinheit(), "cm");
  assert.equal(dickeText(22, 1), "2,20 cm");

  setzeWerte({ laengen: "mm" });
  assert.equal(laengeText(36.5, 1), "365 mm");
  assert.equal(laengeKurz(12.34, 1), "123");
  setzeWerte({ laengen: "cm", dicken: "mm" });
});

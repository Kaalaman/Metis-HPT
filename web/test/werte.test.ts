import { test } from "node:test";
import assert from "node:assert/strict";
import { neuesGeschoss, STANDARD_GESCHOSSE } from "../../shared/model.ts";
import { BISHERIGE_WANDDICKE_CM, normiereWerte, STANDARD_WERTE, verschnittVorgabe, waehrungsZeichen, wandDickeVorgabe } from "../src/werte.ts";

test("Standardwerte: Vorbelegung nur aus bisher fest verwendeten Werten", () => {
  assert.equal(STANDARD_WERTE.raumhoehe_cm, STANDARD_GESCHOSSE[0]!.hoehe_cm);
  assert.equal(STANDARD_WERTE.wand_aussen_cm, BISHERIGE_WANDDICKE_CM);
  assert.equal(STANDARD_WERTE.wand_innen_cm, BISHERIGE_WANDDICKE_CM);
  assert.equal(STANDARD_WERTE.verschnitt_platten_prozent, null);
  assert.equal(STANDARD_WERTE.verschnitt_uebrige_prozent, null);
  assert.equal(waehrungsZeichen(STANDARD_WERTE), "€");
});

test("Standardwerte lesen: Fehlendes und Ungültiges fällt auf die Vorbelegung zurück", () => {
  assert.deepEqual(normiereWerte(undefined), STANDARD_WERTE);
  assert.deepEqual(normiereWerte("Unsinn"), STANDARD_WERTE);
  const w = normiereWerte({
    raumhoehe_cm: 265,
    wand_aussen_cm: 36.5,
    wand_innen_cm: 11.5,
    verschnitt_platten_prozent: 8,
    verschnitt_uebrige_prozent: 0,
    waehrung: "CHF",
  });
  assert.deepEqual(w, { raumhoehe_cm: 265, wand_aussen_cm: 36.5, wand_innen_cm: 11.5, verschnitt_platten_prozent: 8, verschnitt_uebrige_prozent: 0, waehrung: "CHF" });
  const kaputt = normiereWerte({ raumhoehe_cm: -1, wand_aussen_cm: 0, wand_innen_cm: "12", verschnitt_platten_prozent: 500, verschnitt_uebrige_prozent: NaN, waehrung: "XYZ" });
  assert.deepEqual(kaputt, STANDARD_WERTE);
});

test("Wanddicke: eigene Eingabe im Werkzeug, sonst Vorgabe der Wandart", () => {
  const w = normiereWerte({ wand_aussen_cm: 36.5, wand_innen_cm: 11.5 });
  assert.equal(wandDickeVorgabe(w, "aussen", null), 36.5);
  assert.equal(wandDickeVorgabe(w, "innen", null), 11.5);
  assert.equal(wandDickeVorgabe(w, "innen", 24), 24);
});

test("Verschnitt-Vorgabe und Währungszeichen", () => {
  const w = normiereWerte({ verschnitt_platten_prozent: 8, waehrung: "GBP" });
  assert.deepEqual(verschnittVorgabe(w), { platten: 8, uebrige: null });
  assert.equal(waehrungsZeichen(w), "£");
});

test("Neues Geschoss: Raumhöhe aus der Vorgabe, erstes wird Erdgeschoss", () => {
  assert.deepEqual(neuesGeschoss(null, 0, 275), { ...STANDARD_GESCHOSSE[0]!, hoehe_cm: 275 });
  const og = neuesGeschoss({ name: "Erdgeschoss", kuerzel: "EG", reihenfolge: 0, hoehe_cm: 250 }, 1, 260);
  assert.deepEqual(og, { name: "Neues Geschoss", kuerzel: "G2", reihenfolge: 1, hoehe_cm: 260 });
});

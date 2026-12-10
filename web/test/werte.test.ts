import { test } from "node:test";
import assert from "node:assert/strict";
import { neuesGeschoss, STANDARD_GESCHOSSE } from "../../shared/model.ts";
import {
  ausAnzeige,
  BISHERIGE_WANDDICKE_CM,
  inAnzeige,
  nachkommaFuer,
  normiereWerte,
  STANDARD_WERTE,
  umrechnung,
  verschnittVorgabe,
  waehrungsZeichen,
  wandDickeVorgabe,
} from "../src/werte.ts";
import { eingabeWerte, zielAusEingabe } from "../src/views/grundriss/eingabe.ts";

test("Standardwerte: Vorbelegung nur aus bisher fest verwendeten Werten", () => {
  assert.equal(STANDARD_WERTE.raumhoehe_cm, STANDARD_GESCHOSSE[0]!.hoehe_cm);
  assert.equal(STANDARD_WERTE.wand_aussen_cm, BISHERIGE_WANDDICKE_CM);
  assert.equal(STANDARD_WERTE.wand_innen_cm, BISHERIGE_WANDDICKE_CM);
  assert.equal(STANDARD_WERTE.verschnitt_platten_prozent, null);
  assert.equal(STANDARD_WERTE.verschnitt_uebrige_prozent, null);
  assert.equal(waehrungsZeichen(STANDARD_WERTE), "€");
  assert.equal(STANDARD_WERTE.laengen, "cm");
  assert.equal(STANDARD_WERTE.dicken, "mm");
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
  assert.deepEqual(w, { laengen: "cm", dicken: "mm", raumhoehe_cm: 265, wand_aussen_cm: 36.5, wand_innen_cm: 11.5, verschnitt_platten_prozent: 8, verschnitt_uebrige_prozent: 0, waehrung: "CHF" });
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

test("Einheiten lesen: nur bekannte, sonst cm bzw. mm", () => {
  assert.equal(normiereWerte({ laengen: "m", dicken: "cm" }).laengen, "m");
  assert.equal(normiereWerte({ laengen: "m", dicken: "cm" }).dicken, "cm");
  assert.equal(normiereWerte({ laengen: "km", dicken: "m" }).laengen, "cm");
  assert.equal(normiereWerte({ laengen: "km", dicken: "m" }).dicken, "mm");
});

test("Umrechnung Längen: Modell in cm, Anzeige in mm, cm oder m", () => {
  const m = umrechnung(normiereWerte({ laengen: "m" }), "laenge");
  assert.deepEqual(m, { einheit: "m", faktor: 100, stellen: 2 });
  assert.equal(inAnzeige(365, m), 3.65);
  assert.equal(ausAnzeige(3.65, m), 365);
  assert.equal(ausAnzeige(0.1 * 3, m), 30); // ohne Gleitkommarest
  assert.equal(nachkommaFuer(1, m), 3);
  const mm = umrechnung(normiereWerte({ laengen: "mm" }), "laenge");
  assert.deepEqual(mm, { einheit: "mm", faktor: 0.1, stellen: -1 });
  assert.equal(inAnzeige(36.5, mm), 365);
  assert.equal(ausAnzeige(365, mm), 36.5);
  assert.equal(nachkommaFuer(1, mm), 0);
  assert.equal(nachkommaFuer(0, mm), 0);
  const cm = umrechnung(STANDARD_WERTE, "laenge");
  assert.deepEqual(cm, { einheit: "cm", faktor: 1, stellen: 0 });
  assert.equal(inAnzeige(12.25, cm), 12.25);
});

test("Umrechnung Schichtdicken: Modell in mm, Anzeige in mm oder cm", () => {
  const cm = umrechnung(normiereWerte({ dicken: "cm" }), "dicke");
  assert.deepEqual(cm, { einheit: "cm", faktor: 10, stellen: 1 });
  assert.equal(inAnzeige(22, cm), 2.2);
  assert.equal(ausAnzeige(2.2, cm), 22);
  assert.deepEqual(umrechnung(STANDARD_WERTE, "dicke"), { einheit: "mm", faktor: 1, stellen: 0 });
});

test("Beim Zeichnen getippte Länge in der eingestellten Einheit", () => {
  const e = { feld: "laenge" as const, laenge: "3,5", winkel: "" };
  assert.deepEqual(eingabeWerte(e, 100), { laenge: 350, winkel: null });
  assert.deepEqual(eingabeWerte({ ...e, laenge: "1250" }, 0.1), { laenge: 125, winkel: null });
  assert.deepEqual(zielAusEingabe({ x: 0, y: 0 }, { x: 999, y: 0 }, e, 100), { x: 350, y: 0 });
  // Ohne Angabe wie bisher: getippt = cm.
  assert.deepEqual(zielAusEingabe({ x: 0, y: 0 }, { x: 999, y: 0 }, e), { x: 3.5, y: 0 });
});

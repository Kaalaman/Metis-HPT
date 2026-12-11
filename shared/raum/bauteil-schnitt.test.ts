import assert from "node:assert/strict";
import { test } from "node:test";
import type { AusbauData } from "../ausbau/model.ts";
import { bauteilSchnitte, schichtenImBereich, schneideKonvex } from "./bauteil-schnitt.ts";
import { raumFlaechen } from "./flaechen.ts";
import type { Punkt } from "./poly.ts";
import { flaeche } from "./poly.ts";
import { hoeheAnPunkt, profilAusZweiHoehen } from "./profil.ts";

const P = (x: number, y: number): Punkt => ({ x, y });
const nah = (ist: number, soll: number, tol = 1e-6): void => {
  assert.ok(Math.abs(ist - soll) <= tol, `erwartet ${soll}, erhalten ${ist}`);
};
const RAUM = [P(0, 0), P(400, 0), P(400, 300), P(0, 300)];
const rf = raumFlaechen({ punkte: RAUM, geschosshoehe_cm: 250 });
const decke = () => 250;

function bauteil(teil: Partial<AusbauData>): { id: string; data: AusbauData } {
  return {
    id: teil.name ?? "b",
    data: {
      geschossId: "g",
      art: "balken",
      name: "b",
      x: 200,
      y: 150,
      winkel_grad: 0,
      breite_cm: 100,
      tiefe_cm: 20,
      hoehe_cm: 20,
      unterkante_cm: 0,
      hoehenbezug: "boden",
      form: null,
      ...teil,
    },
  };
}

test("Konvexer Schnitt: Rechteck mit Quadrat", () => {
  const s = schneideKonvex(RAUM, [P(350, 250), P(450, 250), P(450, 350), P(350, 350)]);
  nah(flaeche(s), 50 * 50);
});

test("Stütze auf dem Boden bis zur Decke spart Boden und Decke aus, Wände nicht", () => {
  const e = bauteilSchnitte(rf, decke, [bauteil({ name: "Stütze", art: "stuetze", breite_cm: 24, tiefe_cm: 24, hoehe_cm: 250 })]);
  const boden = e.schnitte.get("boden")!;
  assert.equal(boden.length, 1);
  nah(flaeche(boden[0]!.punkte), 24 * 24);
  assert.equal(boden[0]!.tiefe, null);
  const decken = rf.decken.map((d) => e.schnitte.get(d.key) ?? []).flat();
  assert.equal(decken.length, 1);
  nah(flaeche(decken[0]!.punkte), 24 * 24);
  for (const w of rf.waende) assert.equal(e.schnitte.get(w.key), undefined);
});

test("Runde Stütze spart einen Kreis aus", () => {
  const e = bauteilSchnitte(rf, decke, [bauteil({ name: "rund", art: "stuetze", breite_cm: 30, tiefe_cm: 30, hoehe_cm: 250, form: { vorlage: "zylinder_stehend" } })]);
  const a = flaeche(e.schnitte.get("boden")![0]!.punkte);
  // Vieleck mit 24 Ecken: etwas kleiner als π·15² ≈ 706,9 cm².
  assert.ok(a > 690 && a < 707, String(a));
});

test("Rohr über dem Boden berührt nichts", () => {
  const e = bauteilSchnitte(rf, decke, [bauteil({ art: "rohr", unterkante_cm: 10, hoehe_cm: 11 })]);
  assert.equal(e.schnitte.size, 0);
  assert.equal(e.imAufbau.size, 0);
});

test("Balken bündig unter der Decke spart die Decke aus; Balken durch die Wand auch die Wand", () => {
  // Balken quer durch den Raum, x von 0 bis 400 und je 10 cm in die Wände.
  const e = bauteilSchnitte(rf, decke, [bauteil({ name: "Balken", x: 200, y: 150, breite_cm: 420, tiefe_cm: 16, hoehe_cm: 24, unterkante_cm: 226 })]);
  const d = e.schnitte.get(rf.decken[0]!.key)!;
  nah(flaeche(d[0]!.punkte), 400 * 16);
  // Linke und rechte Wand (Kanten 3 und 1): 16 breit, 24 hoch, 10 cm tief in der Wand.
  for (const i of [1, 3]) {
    const w = rf.waende[i]!;
    const s = e.schnitte.get(w.key)!;
    assert.equal(s.length, 1, w.key);
    nah(flaeche(s[0]!.punkte), 16 * 24);
    nah(s[0]!.tiefe!.bis_cm, 10);
    // Oberkante an der Decke: y = bodenY - 250 = 0.
    nah(Math.min(...s[0]!.punkte.map((p) => p.y)), 0);
  }
  for (const i of [0, 2]) assert.equal(e.schnitte.get(rf.waende[i]!.key), undefined);
});

test("Rohr ganz in der Wand: Fläche bleibt ganz, steht im Aufbau", () => {
  // Wand oben (Kante 0, y = 0). Rohr bei y = -4, Durchmesser 5: d von -6,5 bis -1,5.
  const e = bauteilSchnitte(rf, decke, [bauteil({ name: "Rohr", art: "rohr", y: -4, breite_cm: 200, tiefe_cm: 5, hoehe_cm: 5, unterkante_cm: 30 })]);
  assert.equal(e.schnitte.get(rf.waende[0]!.key), undefined);
  const im = e.imAufbau.get(rf.waende[0]!.key)!;
  nah(im[0]!.tiefe.von_cm, 1.5);
  nah(im[0]!.tiefe.bis_cm, 6.5);
});

test("Nische in der Wand spart aus, Einrichtung nie", () => {
  const e = bauteilSchnitte(rf, decke, [
    bauteil({ name: "Nische", art: "nische", y: -5, breite_cm: 60, tiefe_cm: 10, hoehe_cm: 40, unterkante_cm: 100 }),
    bauteil({ name: "Schrank", art: "moebel", y: 10, breite_cm: 100, tiefe_cm: 60, hoehe_cm: 200 }),
  ]);
  const s = e.schnitte.get(rf.waende[0]!.key)!;
  assert.equal(s.length, 1);
  assert.equal(s[0]!.negativ, true);
  nah(flaeche(s[0]!.punkte), 60 * 40);
  const ys = s[0]!.punkte.map((p) => p.y);
  nah(Math.min(...ys), 250 - 140);
  nah(Math.max(...ys), 250 - 100);
  assert.equal(e.schnitte.get("boden"), undefined);
});

test("Dachschräge: Balken spart nur dort aus, wo er die Schräge erreicht", () => {
  // Schräge von 120 cm an der oberen Kante (y = 0) bis 300 cm bei y = 300.
  const profil = profilAusZweiHoehen({ a: P(0, 0), b: P(400, 0) }, 300, 120, 300);
  const r = raumFlaechen({ punkte: RAUM, geschosshoehe_cm: 300, daten: { deckenprofil: profil } });
  const h = (p: Punkt) => hoeheAnPunkt(profil, 300, p, RAUM);
  // Balken quer zur Schräge von y = 0 bis 300, Oberkante 210 (Schräge bei y = 150).
  const e = bauteilSchnitte(r, h, [bauteil({ x: 200, y: 150, winkel_grad: 90, breite_cm: 300, tiefe_cm: 20, hoehe_cm: 30, unterkante_cm: 180 })]);
  const alle = r.decken.flatMap((d) => e.schnitte.get(d.key) ?? []);
  assert.equal(alle.length, 1);
  // Erreicht die Schräge zwischen Höhe 180 und 210+0,5 → y von 100 bis 150,83; in der abgewickelten Fläche gestreckt.
  const imAufbau = r.decken.flatMap((d) => e.imAufbau.get(d.key) ?? []);
  assert.equal(imAufbau.length, 1);
  assert.ok(flaeche(alle[0]!.punkte) > 20 * 50);
});

test("Schichten im Tiefenbereich, vom Raum aus gezählt", () => {
  // Aufbau Mauerwerk 175 mm, Dämmung 60 mm, Putz 15 mm (Putz am Raum).
  assert.deepEqual(schichtenImBereich([175, 60, 15], { von_cm: 0, bis_cm: 1 }), { schichten: [2], dahinter: false });
  assert.deepEqual(schichtenImBereich([175, 60, 15], { von_cm: 1.5, bis_cm: 6.5 }), { schichten: [1], dahinter: false });
  assert.deepEqual(schichtenImBereich([175, 60, 15], { von_cm: 0, bis_cm: 30 }), { schichten: [2, 1, 0], dahinter: true });
});

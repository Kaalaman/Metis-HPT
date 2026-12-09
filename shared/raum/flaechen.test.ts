import assert from "node:assert/strict";
import { test } from "node:test";
import type { RaumEingang } from "./flaechen.ts";
import { flaecheZuPlan, planZuFlaeche, raumFlaechen } from "./flaechen.ts";
import type { Deckenprofil } from "./model.ts";
import type { Punkt } from "./poly.ts";
import { flaeche, rahmen } from "./poly.ts";
import { profilAusZweiHoehen } from "./profil.ts";

const P = (x: number, y: number): Punkt => ({ x, y });
const nah = (ist: number, soll: number, tol = 1e-6): void => {
  assert.ok(Math.abs(ist - soll) <= tol, `erwartet ${soll}, erhalten ${ist}`);
};
const rechteck = (b: number, t: number): Punkt[] => [P(0, 0), P(b, 0), P(b, t), P(0, t)];
const dreh = (p: Punkt, grad: number): Punkt => {
  const w = (grad * Math.PI) / 180;
  return { x: p.x * Math.cos(w) - p.y * Math.sin(w), y: p.x * Math.sin(w) + p.y * Math.cos(w) };
};
const bezugOben = (b: number): { a: Punkt; b: Punkt } => ({ a: P(0, 0), b: P(b, 0) });
const mitProfil = (punkte: Punkt[], deckenprofil: Deckenprofil): RaumEingang => ({
  punkte,
  geschosshoehe_cm: 250,
  daten: { deckenprofil },
});
/** Fünfeck: Rechteck 500 x 450, rechts unten eine Ecke 150 x 150 schräg abgeschnitten. */
const FUENFECK = [P(0, 0), P(500, 0), P(500, 300), P(350, 450), P(0, 450)];

test("Rechteckraum 620 x 520, Höhe 250", () => {
  const r = raumFlaechen({ punkte: rechteck(620, 520), geschosshoehe_cm: 250 });
  // Boden 6,20 * 5,20 = 32,24 m²; Umfang 2 * (620 + 520) = 2280 cm; Inhalt 32,24 * 2,50 = 80,6 m³
  nah(r.boden.flaeche_m2, 32.24);
  nah(r.boden.flaecheNetto_m2, 32.24);
  assert.equal(r.boden.key, "boden");
  assert.equal(r.boden.name, "Boden");
  assert.equal(r.boden.rechteckig, true);
  assert.equal(r.boden.breite_cm, 620);
  assert.equal(r.boden.hoehe_cm, 520);
  assert.deepEqual(r.boden.punkte, rechteck(620, 520));
  nah(r.kennwerte.bodenflaeche_m2, 32.24);
  nah(r.kennwerte.umfang_cm, 2280);
  nah(r.kennwerte.volumen_m3, 80.6);
  assert.deepEqual(r.kennwerte.eckhoehen_cm, [250, 250, 250, 250]);
  // Decke: eine Fläche, gleich dem Boden
  assert.equal(r.decken.length, 1);
  const d = r.decken[0]!;
  assert.equal(d.key, "decke:0");
  assert.equal(d.name, "Decke");
  nah(d.flaeche_m2, 32.24);
  assert.equal(d.neigung_grad, 0);
  assert.equal(d.tiefSeite, null);
  assert.equal(d.rechteckig, true);
  nah(d.hoeheMin_cm, 250);
  nah(d.hoeheMax_cm, 250);
  // Wände: 6,20 * 2,50 = 15,5 m² und 5,20 * 2,50 = 13,0 m²; zusammen 2 * 15,5 + 2 * 13 = 57 m²
  assert.equal(r.waende.length, 4);
  assert.deepEqual(
    r.waende.map((w) => [w.key, w.name, w.laenge_cm, w.hoehe_cm, w.rechteckig]),
    [
      ["wand:k0", "Wand 1", 620, 250, true],
      ["wand:k1", "Wand 2", 520, 250, true],
      ["wand:k2", "Wand 3", 620, 250, true],
      ["wand:k3", "Wand 4", 520, 250, true],
    ],
  );
  nah(r.waende[0]!.flaeche_m2, 15.5);
  nah(r.waende[1]!.flaeche_m2, 13);
  nah(r.kennwerte.wandflaeche_m2, 57);
  assert.deepEqual(r.waende[0]!.punkte, [P(0, 250), P(620, 250), P(620, 0), P(0, 0)]);
  assert.equal(r.alle.length, 6);
  assert.deepEqual(
    r.alle.map((f) => f.art),
    ["boden", "wand", "wand", "wand", "wand", "decke"],
  );
});

test("abweichende Raumhöhe bei waagrechter Decke", () => {
  const r = raumFlaechen({ punkte: rechteck(400, 300), geschosshoehe_cm: 250, daten: { deckenprofil: null, hoehe_cm: 230 } });
  // 4 * 3 * 2,3 = 27,6 m³
  nah(r.kennwerte.volumen_m3, 27.6);
  assert.equal(r.waende[0]!.hoehe_cm, 230);
});

test("eine Schräge: 120 auf 400 über 450 cm Tiefe, Raum 500 breit", () => {
  const r = raumFlaechen(mitProfil(rechteck(500, 450), profilAusZweiHoehen(bezugOben(500), 450, 120, 400)));
  assert.equal(r.decken.length, 1);
  const d = r.decken[0]!;
  // Neigung atan(280 / 450) = 31,8908°; schräge Länge √(450² + 280²) = √280900 = 530
  nah(d.neigung_grad, 31.8908, 1e-4);
  nah(d.schraegeLaenge_cm, 530);
  // Deckenfläche abgewickelt 5,00 * 5,30 = 26,5 m²
  nah(d.flaeche_m2, 26.5);
  assert.equal(d.key, "decke:0");
  assert.equal(d.rechteckig, true);
  assert.equal(d.breite_cm, 500);
  assert.equal(d.hoehe_cm, 530);
  assert.equal(d.querAchse, "y");
  assert.equal(d.tiefSeite, "oben");
  nah(d.hoeheMin_cm, 120);
  nah(d.hoeheMax_cm, 400);
  assert.deepEqual(r.kennwerte.eckhoehen_cm, [120, 120, 400, 400]);
  // Wände: Traufe 5,00 * 1,20 = 6 m²; hohe Wand 5,00 * 4,00 = 20 m²;
  // Seitenwände als Trapez 4,50 * (1,20 + 4,00) / 2 = 11,7 m²
  const [w0, w1, w2, w3] = r.waende;
  nah(w0!.flaeche_m2, 6);
  nah(w1!.flaeche_m2, 11.7);
  nah(w2!.flaeche_m2, 20);
  nah(w3!.flaeche_m2, 11.7);
  assert.equal(w1!.rechteckig, false);
  // Wand 2 von innen: links (Kantenanfang, an der Traufe) 120, rechts 400; Boden bei y = 400
  assert.equal(w1!.hoeheLinks_cm, 120);
  assert.equal(w1!.hoeheRechts_cm, 400);
  assert.equal(w1!.bodenY_cm, 400);
  assert.deepEqual(w1!.punkte, [P(0, 400), P(450, 400), P(450, 0), P(0, 280)]);
  // Wand 4 läuft zurück zur Traufe: links 400, rechts 120
  assert.deepEqual(w3!.punkte, [P(0, 400), P(450, 400), P(450, 280), P(0, 0)]);
  // Inhalt: Querschnitt 450 * (120 + 400) / 2 = 117000 cm², mal 500 = 58,5 m³
  nah(r.kennwerte.volumen_m3, 58.5);
  // Abbildung Grundriss → Decke: Punkt (100, 450) liegt abgewickelt bei (100, 530), und zurück
  const q = planZuFlaeche(d.abbildung, P(100, 450));
  nah(q.x, 100);
  nah(q.y, 530);
  const z = flaecheZuPlan(d.abbildung, q);
  nah(z.x, 100);
  nah(z.y, 450);
});

test("First in der Mitte: zwei Deckenflächen", () => {
  const profil: Deckenprofil = {
    bezug: bezugOben(500),
    punkte: [
      { abstand_cm: 0, hoehe_cm: 120 },
      { abstand_cm: 450, hoehe_cm: 400 },
      { abstand_cm: 900, hoehe_cm: 120 },
    ],
  };
  const r = raumFlaechen(mitProfil(rechteck(500, 900), profil));
  assert.deepEqual(
    r.decken.map((d) => [d.key, d.name, d.tiefSeite]),
    [
      ["decke:0", "Decke 1", "oben"],
      ["decke:1", "Decke 2", "unten"],
    ],
  );
  for (const d of r.decken) {
    // je Seite 5,00 * 5,30 = 26,5 m², Neigung 31,8908°
    nah(d.flaeche_m2, 26.5);
    nah(d.schraegeLaenge_cm, 530);
    nah(d.neigung_grad, 31.8908, 1e-4);
    nah(d.grundflaeche_m2, 22.5);
    assert.equal(d.rechteckig, true);
    nah(d.hoeheMin_cm, 120);
    nah(d.hoeheMax_cm, 400);
  }
  nah(r.kennwerte.deckenflaeche_m2, 53);
  // Giebelwand (Kante 1): Fünfeck mit Spitze 400 in der Mitte: 2 * 450 * (120 + 400) / 2 = 234000 cm² = 23,4 m²
  const g = r.waende[1]!;
  nah(g.flaeche_m2, 23.4);
  assert.deepEqual(g.oberkante, [
    { x_cm: 0, hoehe_cm: 120 },
    { x_cm: 450, hoehe_cm: 400 },
    { x_cm: 900, hoehe_cm: 120 },
  ]);
  assert.deepEqual(g.punkte, [P(0, 400), P(900, 400), P(900, 280), P(450, 0), P(0, 280)]);
  // Inhalt 234000 cm² * 500 = 117 m³
  nah(r.kennwerte.volumen_m3, 117);
  assert.equal(r.kennwerte.hoeheMax_cm, 400);
  assert.equal(r.kennwerte.hoeheMin_cm, 120);
});

test("waagrechtes Deckenstück oben: drei Deckenflächen", () => {
  const profil: Deckenprofil = {
    bezug: bezugOben(500),
    punkte: [
      { abstand_cm: 0, hoehe_cm: 120 },
      { abstand_cm: 300, hoehe_cm: 320 },
      { abstand_cm: 600, hoehe_cm: 320 },
      { abstand_cm: 900, hoehe_cm: 120 },
    ],
  };
  const r = raumFlaechen(mitProfil(rechteck(500, 900), profil));
  assert.deepEqual(
    r.decken.map((d) => d.key),
    ["decke:0", "decke:1", "decke:2"],
  );
  const [a, b, c] = r.decken;
  // Schrägen: Neigung atan(200 / 300) = 33,6901°, schräge Länge √(300² + 200²) = 360,5551,
  // Fläche 5,00 * 3,605551 = 18,027756 m²; Mitte waagrecht 5,00 * 3,00 = 15 m²
  nah(a!.neigung_grad, 33.6901, 1e-4);
  nah(a!.schraegeLaenge_cm, 360.5551, 1e-4);
  nah(a!.flaeche_m2, 18.027756, 1e-5);
  assert.equal(b!.neigung_grad, 0);
  nah(b!.flaeche_m2, 15);
  nah(b!.hoeheMin_cm, 320);
  assert.equal(b!.tiefSeite, null);
  nah(c!.flaeche_m2, 18.027756, 1e-5);
  assert.equal(c!.tiefSeite, "unten");
  // Giebelwand hat zwei Knicke oben
  assert.equal(r.waende[1]!.oberkante.length, 4);
  // Querschnitt 2 * 300 * (120 + 320) / 2 + 300 * 320 = 228000 cm², mal 500 = 114 m³
  nah(r.kennwerte.volumen_m3, 114);
});

test("Fünfeck mit schräger Wand unter einer Schräge", () => {
  const r = raumFlaechen(mitProfil(FUENFECK, profilAusZweiHoehen(bezugOben(500), 450, 120, 400)));
  // Höhe an jeder Ecke: y = 0 → 120; y = 300 → 120 + 280 * 300 / 450 = 306,6667; y = 450 → 400
  const e = r.kennwerte.eckhoehen_cm;
  nah(e[0]!, 120);
  nah(e[1]!, 120);
  nah(e[2]!, 306.666667, 1e-5);
  nah(e[3]!, 400);
  nah(e[4]!, 400);
  // Grundfläche 500 * 450 - 150 * 150 / 2 = 213750 cm² = 21,375 m²
  nah(r.boden.flaeche_m2, 21.375);
  assert.equal(r.boden.rechteckig, false);
  // Umfang 500 + 300 + 150 * √2 + 350 + 450 = 1812,132
  nah(r.kennwerte.umfang_cm, 1812.132034, 1e-5);
  // Decke: Grundfläche / cos = 213750 * 530 / 450 = 251750 cm² = 25,175 m²
  assert.equal(r.decken.length, 1);
  const d = r.decken[0]!;
  nah(d.flaeche_m2, 25.175);
  nah(d.flaeche_m2, d.grundflaeche_m2 * d.streckung);
  assert.equal(d.breite_cm, 500);
  assert.equal(d.hoehe_cm, 530);
  assert.equal(d.punkte.length, 5);
  // schräge Wand (Kante 2): Länge 150 * √2 = 212,132; Enden 306,6667 und 400;
  // Trapez 212,132 * (306,6667 + 400) / 2 = 74953,32 cm² = 7,495332 m²
  const w = r.waende[2]!;
  nah(w.laenge_cm, 212.132034, 1e-5);
  nah(w.hoeheA_cm, 306.666667, 1e-5);
  nah(w.hoeheB_cm, 400);
  nah(w.hoeheLinks_cm, 306.666667, 1e-5);
  assert.equal(w.punkte.length, 4);
  nah(w.flaeche_m2, 7.495332, 1e-5);
  // Inhalt: Rechteck 58 500 000 cm³ minus abgeschnittenes Dreieck (11250 cm², Schwerpunkt y = 400,
  // Höhe dort 120 + 280 * 400 / 450 = 368,889) = 4 150 000 → 54 350 000 cm³ = 54,35 m³
  nah(r.kennwerte.volumen_m3, 54.35);
});

test("schiefe Wand kreuzt die Knicklinie: Wandfläche bekommt oben einen Knick", () => {
  const profil: Deckenprofil = {
    bezug: bezugOben(500),
    punkte: [
      { abstand_cm: 0, hoehe_cm: 120 },
      { abstand_cm: 375, hoehe_cm: 420 },
      { abstand_cm: 750, hoehe_cm: 120 },
    ],
  };
  const r = raumFlaechen(mitProfil(FUENFECK, profil));
  // Steigung 300 / 375 = 0,8. Schräge Wand von (500,300) nach (350,450) kreuzt den First (y = 375) in der Mitte.
  // Höhen: y = 300 → 360; y = 375 → 420; y = 450 → 420 - 0,8 * 75 = 360
  const w = r.waende[2]!;
  assert.equal(w.oberkante.length, 3);
  nah(w.oberkante[0]!.hoehe_cm, 360);
  nah(w.oberkante[1]!.x_cm, 106.066017, 1e-5);
  nah(w.oberkante[1]!.hoehe_cm, 420);
  nah(w.oberkante[2]!.hoehe_cm, 360);
  assert.equal(w.punkte.length, 5);
  assert.equal(w.bodenY_cm, 420);
  // Fläche 212,132 * (360 + 420) / 2 = 82731,49 cm² = 8,273149 m²
  nah(w.flaeche_m2, 8.273149, 1e-5);
  // Decken: Grundflächen 500 * 375 - 75 * 75 / 2 = 184687,5 und (425 + 350) / 2 * 75 = 29062,5 (Summe 213750);
  // abgewickelt je mal √(1 + 0,8²) = 1,280625
  assert.equal(r.decken.length, 2);
  const k = Math.hypot(1, 0.8);
  nah(r.decken[0]!.grundflaeche_m2, 18.46875);
  nah(r.decken[1]!.grundflaeche_m2, 2.90625);
  nah(r.decken[0]!.flaeche_m2, 18.46875 * k);
  nah(r.decken[1]!.flaeche_m2, 2.90625 * k);
  nah(r.decken[0]!.neigung_grad, 38.659808, 1e-5);
  // Summe der abgewickelten Deckenflächen = Summe Grundfläche / cos je Abschnitt
  nah(r.kennwerte.deckenflaeche_m2, 21.375 * k);
  nah(r.decken[1]!.schraegeLaenge_cm, 75 * k);
  nah(r.decken[1]!.hoeheMin_cm, 360);
  nah(r.decken[1]!.hoeheMax_cm, 420);
  // Inhalt: vor dem First 187500 * 270 - 2812,5 * 400 = 49 500 000;
  // hinter dem First 26250 * 390 + 2812,5 * 400 = 11 362 500; zusammen 60,8625 m³
  nah(r.decken[0]!.volumen_m3, 49.5);
  nah(r.decken[1]!.volumen_m3, 11.3625);
  nah(r.kennwerte.volumen_m3, 60.8625);
});

test("gedrehter Raum mit schiefer Bezugslinie: gleiche Werte, Decke achsparallel abgewickelt", () => {
  for (const [grad, quer, b, h] of [
    [30, "y", 500, 530],
    [60, "x", 530, 500],
    [-20, "y", 500, 530],
  ] as const) {
    const punkte = rechteck(500, 450).map((p) => dreh(p, grad));
    const profil = profilAusZweiHoehen({ a: dreh(P(0, 0), grad), b: dreh(P(500, 0), grad) }, 450, 120, 400);
    const r = raumFlaechen(mitProfil(punkte, profil));
    const d = r.decken[0]!;
    assert.equal(r.decken.length, 1);
    assert.equal(d.querAchse, quer);
    nah(d.flaeche_m2, 26.5);
    nah(d.breite_cm, b, 1e-5);
    nah(d.hoehe_cm, h, 1e-5);
    assert.equal(d.rechteckig, true);
    nah(r.kennwerte.volumen_m3, 58.5);
    nah(r.waende[1]!.flaeche_m2, 11.7);
    nah(r.kennwerte.eckhoehen_cm[2]!, 400);
    // Abbildung trifft die Flächenpunkte
    d.grundriss.forEach((g, i) => {
      const q = planZuFlaeche(d.abbildung, g);
      nah(q.x, d.punkte[i]!.x, 1e-4);
      nah(q.y, d.punkte[i]!.y, 1e-4);
    });
  }
});

test("Fenster und Tür als Aussparung, Nutzer-Aussparung, Überlappung", () => {
  const eingang: RaumEingang = {
    punkte: rechteck(620, 520),
    geschosshoehe_cm: 250,
    kanten: [
      {
        wandId: "w1",
        wandName: "Außenwand Nord",
        oeffnungen: [
          { id: "t1", art: "tuer", abstand_cm: 100, breite_cm: 90, hoehe_cm: 200, bruestung_cm: 30 },
          { id: "f1", art: "fenster", name: "Fenster Küche", abstand_cm: 300, breite_cm: 120, hoehe_cm: 130, bruestung_cm: 90 },
        ],
      },
      { wandId: "w2", oeffnungen: [{ id: "t2", art: "tuer", abstand_cm: 480, breite_cm: 90, hoehe_cm: 300 }] },
    ],
  };
  const r = raumFlaechen(eingang);
  const w = r.waende[0]!;
  assert.equal(w.key, "wand:w1");
  assert.equal(w.name, "Außenwand Nord");
  assert.equal(w.wandId, "w1");
  assert.equal(w.aussparungen.length, 2);
  const [t, f] = w.aussparungen;
  // Tür: ab Boden (Brüstung zählt nicht), x 100…190, y 50…250 (Boden bei y = 250); 0,9 * 2,0 = 1,8 m²
  assert.equal(t!.id, "t1");
  assert.equal(t!.quelle, "oeffnung");
  assert.equal(t!.oeffnungArt, "tuer");
  assert.equal(t!.name, "Tür");
  assert.deepEqual(rahmen(t!.punkte), { minX: 100, minY: 50, maxX: 190, maxY: 250, breite: 90, hoehe: 200 });
  nah(t!.flaeche_m2, 1.8);
  // Fenster: x 300…420, Brüstung 90 → y 30…160; 1,2 * 1,3 = 1,56 m²
  assert.equal(f!.name, "Fenster Küche");
  assert.deepEqual(rahmen(f!.punkte), { minX: 300, minY: 30, maxX: 420, maxY: 160, breite: 120, hoehe: 130 });
  nah(f!.flaeche_m2, 1.56);
  // Wand 15,5 m² brutto, netto 15,5 - 1,8 - 1,56 = 12,14 m²
  nah(w.flaeche_m2, 15.5);
  nah(w.flaecheNetto_m2, 12.14);
  // Tür in Wand 2 (520 lang, 250 hoch) ragt über Wandende und Decke hinaus: bleibt 40 breit, 250 hoch = 1,0 m²
  const t2 = r.waende[1]!.aussparungen[0]!;
  assert.deepEqual(rahmen(t2.punkte), { minX: 480, minY: 0, maxX: 520, maxY: 250, breite: 40, hoehe: 250 });
  nah(r.waende[1]!.flaecheNetto_m2, 13 - 1);
  assert.equal(r.waende[2]!.key, "wand:k2");

  // Gespeicherte Daten: Aufbau und eine Nutzer-Aussparung 100 x 100 bei x 400…500, y 0…100.
  // Sie überlappt das Fenster auf 20 x 70 = 1400 cm².
  // Netto: 155000 - 18000 - 15600 - 10000 + 1400 = 112800 cm² = 11,28 m²
  const r2 = raumFlaechen({
    ...eingang,
    flaechen: [
      {
        flaecheKey: "wand:w1",
        aufbauId: "aufbau-test",
        aussparungen: [{ id: "a1", name: "Nische", punkte: [P(400, 0), P(500, 0), P(500, 100), P(400, 100)] }],
      },
      {
        flaecheKey: "boden",
        aufbauId: null,
        // Schacht 50 x 50 in der Ecke, ragt 10 cm über den Rand hinaus: es zählen 40 x 50 = 0,2 m²
        aussparungen: [{ id: "a2", name: "Schacht", punkte: [P(580, 0), P(630, 0), P(630, 50), P(580, 50)] }],
      },
    ],
  });
  const w2 = r2.waende[0]!;
  assert.equal(w2.aufbauId, "aufbau-test");
  assert.deepEqual(
    w2.aussparungen.map((a) => [a.id, a.quelle]),
    [
      ["t1", "oeffnung"],
      ["f1", "oeffnung"],
      ["a1", "nutzer"],
    ],
  );
  nah(w2.flaecheNetto_m2, 11.28);
  nah(r2.boden.flaecheNetto_m2, 32.24 - 0.2);
  nah(r2.kennwerte.wandflaecheNetto_m2, 57 - 4.22 - 1);
  assert.equal(r2.waende[1]!.aufbauId, null);
});

test("Raum gegen den Uhrzeigersinn: Wand bleibt Ansicht von innen", () => {
  // Gleicher Raum, Punkte andersherum. Kante 2 läuft von (620,0) nach (0,0) (Nordwand).
  const punkte = rechteck(620, 520).reverse();
  const r = raumFlaechen({
    punkte,
    geschosshoehe_cm: 250,
    kanten: [null, null, { wandId: "w1", oeffnungen: [{ id: "t1", art: "tuer", abstand_cm: 100, breite_cm: 90, hoehe_cm: 200 }] }],
  });
  const w = r.waende[2]!;
  assert.equal(w.xVonKantenEnde, true);
  // Tür liegt im Grundriss bei x 430…520. Von innen auf die Nordwand geblickt ist Westen (x = 0) links,
  // also steht die Tür auch in der Wandansicht bei x 430…520.
  assert.deepEqual(rahmen(w.aussparungen[0]!.punkte), { minX: 430, minY: 50, maxX: 520, maxY: 250, breite: 90, hoehe: 200 });
  nah(r.kennwerte.volumen_m3, 80.6);
  nah(r.boden.flaeche_m2, 32.24);
});

test("Fenster unter der Schräge wird an der Decke abgeschnitten", () => {
  // Seitenwand (Kante 1) im Raum mit einer Schräge: Höhe 120 + 280 * x / 450.
  // Fenster x 0…225, Brüstung 90, Höhe 110 (Oberkante 200). Die Decke erreicht 200 bei x = 80 * 450 / 280 = 128,571.
  // Fläche: 128,571 * (30 + 110) / 2 + (225 - 128,571) * 110 = 9000 + 10607,14 = 19607,14 cm²
  const r = raumFlaechen({
    ...mitProfil(rechteck(500, 450), profilAusZweiHoehen(bezugOben(500), 450, 120, 400)),
    kanten: [null, { oeffnungen: [{ id: "f1", art: "fenster", abstand_cm: 0, breite_cm: 225, hoehe_cm: 110, bruestung_cm: 90 }] }],
  });
  const w = r.waende[1]!;
  const a = w.aussparungen[0]!;
  assert.equal(a.punkte.length, 5);
  nah(a.flaeche_m2, 1.960714, 1e-5);
  nah(w.flaecheNetto_m2, 11.7 - 1.960714, 1e-5);
  // Bodenlinie bei y = 400: Brüstung bei y = 310, Fensteroberkante bei y = 200
  assert.deepEqual(rahmen(a.punkte), { minX: 0, minY: 200, maxX: 225, maxY: 310, breite: 225, hoehe: 110 });
});

test("dieselbe Wand an zwei Kanten: Schlüssel bleiben eindeutig", () => {
  const r = raumFlaechen({
    punkte: [P(0, 0), P(300, 0), P(620, 0), P(620, 520), P(0, 520)],
    geschosshoehe_cm: 250,
    kanten: [{ wandId: "w1" }, { wandId: "w1" }, { wandId: "w2" }],
  });
  assert.deepEqual(
    r.waende.map((w) => w.key),
    ["wand:w1", "wand:w1:1", "wand:w2", "wand:k3", "wand:k4"],
  );
});

test("L-Form unter First, First genau über der inneren Kante", () => {
  // L: oben 600 x 400, links unten 300 x 400. First bei y = 400.
  const l = [P(0, 0), P(600, 0), P(600, 400), P(300, 400), P(300, 800), P(0, 800)];
  const profil: Deckenprofil = {
    bezug: bezugOben(600),
    punkte: [
      { abstand_cm: 0, hoehe_cm: 120 },
      { abstand_cm: 400, hoehe_cm: 400 },
      { abstand_cm: 800, hoehe_cm: 120 },
    ],
  };
  const r = raumFlaechen(mitProfil(l, profil));
  // Grundfläche 240000 + 120000 = 360000 cm² = 36 m²
  nah(r.boden.flaeche_m2, 36);
  // schräge Länge √(400² + 280²) = √238400 = 488,2622
  // Decke 1: 6,00 * 4,882622 = 29,295733 m²; Decke 2: 3,00 * 4,882622 = 14,647866 m²
  assert.equal(r.decken.length, 2);
  const [a, b] = r.decken;
  nah(a!.schraegeLaenge_cm, 488.262225, 1e-5);
  nah(a!.flaeche_m2, 29.295733, 1e-5);
  nah(b!.flaeche_m2, 14.647866, 1e-5);
  assert.equal(a!.rechteckig, true);
  assert.equal(b!.rechteckig, true);
  assert.equal(a!.punkte.length, 4);
  assert.equal(b!.punkte.length, 4);
  nah(b!.breite_cm, 300);
  // Wände: 600 * 120 = 7,2; Trapez 400 * (120 + 400) / 2 = 10,4; unter dem First 300 * 400 = 12;
  // Trapez 10,4; 300 * 120 = 3,6; Giebel 800 lang mit Spitze 400: 2 * 10,4 = 20,8; Summe 64,4 m²
  const erwartet = [7.2, 10.4, 12, 10.4, 3.6, 20.8];
  r.waende.forEach((w, i) => nah(w.flaeche_m2, erwartet[i]!));
  nah(r.kennwerte.wandflaeche_m2, 64.4);
  assert.equal(r.waende[5]!.oberkante.length, 3);
  assert.equal(r.waende[2]!.rechteckig, true);
  // Inhalt: Querschnitt je Seite 400 * (120 + 400) / 2 = 104000 cm²; 104000 * 600 + 104000 * 300 = 93,6 m³
  nah(r.kennwerte.volumen_m3, 93.6);
});

test("L-Form, First quer durch beide Schenkel (Bezugslinie an der linken Wand)", () => {
  const l = [P(0, 0), P(600, 0), P(600, 400), P(300, 400), P(300, 800), P(0, 800)];
  const profil: Deckenprofil = {
    bezug: { a: P(0, 0), b: P(0, 800) },
    punkte: [
      { abstand_cm: 0, hoehe_cm: 120 },
      { abstand_cm: 150, hoehe_cm: 300 },
      { abstand_cm: 600, hoehe_cm: 120 },
    ],
  };
  const r = raumFlaechen(mitProfil(l, profil));
  assert.equal(r.decken.length, 2);
  const [a, b] = r.decken;
  // Abschnitt 0: x 0…150, Grundfläche 150 * 800 = 12 m², Steigung 180 / 150 = 1,2 → Faktor √2,44 = 1,562050
  nah(a!.grundflaeche_m2, 12);
  nah(a!.flaeche_m2, 12 * Math.sqrt(2.44));
  assert.equal(a!.querAchse, "x");
  assert.equal(a!.tiefSeite, "links");
  // Abschnitt 1: x 150…600 als L: 150 * 800 + 300 * 400 = 24 m², Steigung -0,4 → Faktor √1,16 = 1,077033
  nah(b!.grundflaeche_m2, 24);
  nah(b!.flaeche_m2, 24 * Math.sqrt(1.16));
  assert.equal(b!.punkte.length, 6);
  assert.equal(b!.tiefSeite, "rechts");
  assert.equal(b!.rechteckig, false);
  nah(flaeche(b!.punkte) / 10000, b!.flaeche_m2);
  // Eckhöhen: x = 0 → 120; x = 600 → 120; x = 300 → 300 - 0,4 * 150 = 240
  assert.deepEqual(r.kennwerte.eckhoehen_cm, [120, 120, 120, 240, 240, 120]);
  // Inhalt: 800 * 150 * (120 + 300) / 2 = 25,2 m³; 150 * (300 + 240) / 2 * 800 = 32,4 m³;
  // 300 * (240 + 120) / 2 * 400 = 21,6 m³; zusammen 79,2 m³
  nah(r.kennwerte.volumen_m3, 79.2);
  // Wand oben (Kante 0, 600 lang) kreuzt den First bei x = 150
  assert.deepEqual(r.waende[0]!.oberkante, [
    { x_cm: 0, hoehe_cm: 120 },
    { x_cm: 150, hoehe_cm: 300 },
    { x_cm: 600, hoehe_cm: 120 },
  ]);
});

test("U-Form: ein Profilabschnitt zerfällt in zwei Deckenflächen", () => {
  // U nach unten offen: Steg 600 x 200, zwei Schenkel 200 x 200. Schräge 120 → 300 über 300 cm, danach waagrecht 300.
  const u = [P(0, 0), P(600, 0), P(600, 400), P(400, 400), P(400, 200), P(200, 200), P(200, 400), P(0, 400)];
  const r = raumFlaechen(mitProfil(u, profilAusZweiHoehen(bezugOben(600), 300, 120, 300)));
  assert.deepEqual(
    r.decken.map((d) => [d.key, d.name]),
    [
      ["decke:0", "Decke 1"],
      ["decke:nach", "Decke 2"],
      ["decke:nach:1", "Decke 3"],
    ],
  );
  // Schräge: Grundfläche 600 * 200 + 2 * 200 * 100 = 16 m²; die Schenkelenden je 200 * 100 = 2 m², waagrecht
  nah(r.decken[0]!.grundflaeche_m2, 16);
  nah(r.decken[1]!.flaeche_m2, 2);
  nah(r.decken[2]!.flaeche_m2, 2);
  assert.equal(r.decken[1]!.grundriss.every((p) => p.x <= 200), true);
  assert.equal(r.decken[2]!.grundriss.every((p) => p.x >= 400), true);
  // Inhalt: Steg 120000 * 180 = 21,6 m³; Schenkel schräg 40000 * 270 = 10,8 m³; waagrecht 40000 * 300 = 12 m³; 44,4 m³
  nah(r.kennwerte.volumen_m3, 44.4);
});

test("weniger als drei Punkte: leeres Ergebnis ohne Absturz", () => {
  const r = raumFlaechen({ punkte: [P(0, 0), P(100, 0)], geschosshoehe_cm: 250 });
  assert.equal(r.waende.length, 0);
  assert.equal(r.decken.length, 0);
  assert.equal(r.kennwerte.volumen_m3, 0);
  assert.equal(r.boden.flaeche_m2, 0);
});

// ---------------------------------------------------------------- Eigene Wandhöhe
// Regel: eigene Wandhöhe > Raumhöhe/Dachschräge > Geschosshöhe (siehe Kopf von flaechen.ts).

test("Eigene Wandhöhe 120 an einer Wand: Rechteck 400 x 120, übrige Wände und Rauminhalt unverändert", () => {
  const r = raumFlaechen({ punkte: rechteck(400, 300), geschosshoehe_cm: 250, kanten: [{ eigeneHoehe_cm: 120 }] });
  const [w0, w1, w2, w3] = r.waende;
  // Wand 1: 4,00 * 1,20 = 4,8 m² (statt 4,00 * 2,50 = 10 m²)
  nah(w0!.flaeche_m2, 4.8);
  assert.equal(w0!.eigeneHoehe_cm, 120);
  assert.equal(w0!.hoehe_cm, 120);
  assert.equal(w0!.bodenY_cm, 120);
  assert.equal(w0!.hoeheA_cm, 120);
  assert.equal(w0!.hoeheB_cm, 120);
  assert.equal(w0!.rechteckig, true);
  assert.deepEqual(w0!.punkte, [P(0, 120), P(400, 120), P(400, 0), P(0, 0)]);
  assert.deepEqual(w0!.oberkante, [
    { x_cm: 0, hoehe_cm: 120 },
    { x_cm: 400, hoehe_cm: 120 },
  ]);
  // Die Decke an dieser Wand bleibt zum Vergleich stehen.
  assert.equal(w0!.deckenhoeheMin_cm, 250);
  assert.equal(w0!.deckenhoeheMax_cm, 250);
  // Übrige Wände: 3,00 * 2,50 = 7,5; 4,00 * 2,50 = 10; 7,5
  nah(w1!.flaeche_m2, 7.5);
  nah(w2!.flaeche_m2, 10);
  nah(w3!.flaeche_m2, 7.5);
  assert.equal(w1!.eigeneHoehe_cm, null);
  assert.equal(w2!.hoehe_cm, 250);
  // Summe 4,8 + 7,5 + 10 + 7,5 = 29,8 m² (ohne eigene Höhe 35)
  nah(r.kennwerte.wandflaeche_m2, 29.8);
  nah(r.kennwerte.wandflaecheNetto_m2, 29.8);
  // Decke, Boden, Rauminhalt folgen der Raumhöhe: 12 m², 12 m², 12 * 2,5 = 30 m³
  nah(r.kennwerte.volumen_m3, 30);
  nah(r.kennwerte.deckenflaeche_m2, 12);
  nah(r.boden.flaeche_m2, 12);
  assert.deepEqual(r.kennwerte.eckhoehen_cm, [250, 250, 250, 250]);
  assert.equal(r.kennwerte.hoeheMin_cm, 250);
  assert.equal(r.kennwerte.hoeheMax_cm, 250);
});

test("Eigene Wandhöhe: null, 0 und negative Werte zählen nicht, die Wand folgt der Decke", () => {
  for (const h of [null, 0, -5, Number.NaN]) {
    const r = raumFlaechen({ punkte: rechteck(400, 300), geschosshoehe_cm: 250, kanten: [{ eigeneHoehe_cm: h }] });
    nah(r.waende[0]!.flaeche_m2, 10);
    assert.equal(r.waende[0]!.eigeneHoehe_cm, null);
  }
});

test("Eigene Wandhöhe 120 mit Tür 200 hoch: Tür an der Wandoberkante abgeschnitten", () => {
  const r = raumFlaechen({
    punkte: rechteck(400, 300),
    geschosshoehe_cm: 250,
    kanten: [
      {
        eigeneHoehe_cm: 120,
        oeffnungen: [
          { id: "t1", art: "tuer", abstand_cm: 100, breite_cm: 90, hoehe_cm: 200 },
          // Fenster mit Brüstung 150 liegt ganz über der Wand: keine Aussparung.
          { id: "f1", art: "fenster", abstand_cm: 250, breite_cm: 100, hoehe_cm: 80, bruestung_cm: 150 },
        ],
      },
    ],
  });
  const w = r.waende[0]!;
  assert.equal(w.aussparungen.length, 1);
  assert.equal(w.aussparungen[0]!.id, "t1");
  // Tür von x = 100 bis 190, vom Boden (y = 120) bis zur Wandoberkante (y = 0): 0,90 * 1,20 = 1,08 m²
  const ra = rahmen(w.aussparungen[0]!.punkte);
  assert.deepEqual([ra.minX, ra.maxX, ra.minY, ra.maxY], [100, 190, 0, 120]);
  nah(w.aussparungen[0]!.flaeche_m2, 1.08);
  // Netto 4,8 - 1,08 = 3,72 m²; alle Wände netto 29,8 - 1,08 = 28,72 m²
  nah(w.flaeche_m2, 4.8);
  nah(w.flaecheNetto_m2, 3.72);
  nah(r.kennwerte.wandflaecheNetto_m2, 28.72);
});

test("Eigene Wandhöhe, Raum gegen den Uhrzeigersinn: Türlage zählt vom Kantenende", () => {
  // Kante 1 läuft (0,300) → (400,300); von innen gesehen ist links das Kantenende.
  const r = raumFlaechen({
    punkte: [P(0, 0), P(0, 300), P(400, 300), P(400, 0)],
    geschosshoehe_cm: 250,
    kanten: [null, { eigeneHoehe_cm: 120, oeffnungen: [{ id: "t1", art: "tuer", abstand_cm: 100, breite_cm: 90, hoehe_cm: 200 }] }],
  });
  const w = r.waende[1]!;
  assert.equal(w.xVonKantenEnde, true);
  nah(w.flaeche_m2, 4.8);
  // x = 400 - 100 - 90 = 210 … 300
  const ra = rahmen(w.aussparungen[0]!.punkte);
  assert.deepEqual([ra.minX, ra.maxX, ra.minY, ra.maxY], [210, 300, 0, 120]);
  nah(w.flaecheNetto_m2, 3.72);
});

test("Dachschräge 120 auf 400 und eigene Wandhöhe: Rechteck statt Trapez, auch höher als die Decke", () => {
  // Wie der Test oben: 500 x 450, Traufe (Kante 0) 120, gegenüber 400.
  const r = raumFlaechen({
    ...mitProfil(rechteck(500, 450), profilAusZweiHoehen(bezugOben(500), 450, 120, 400)),
    // Kante 0 (Traufe, Decke 120): eigene Höhe 300 – höher als die Decke, gilt trotzdem.
    // Kante 1 (Seitenwand, Decke 120 … 400): eigene Höhe 200.
    kanten: [{ eigeneHoehe_cm: 300 }, { eigeneHoehe_cm: 200 }],
  });
  const [w0, w1, w2, w3] = r.waende;
  // Traufwand 5,00 * 3,00 = 15 m² (ohne eigene Höhe 6 m²)
  nah(w0!.flaeche_m2, 15);
  assert.equal(w0!.deckenhoeheMin_cm, 120);
  assert.equal(w0!.deckenhoeheMax_cm, 120);
  // Seitenwand 4,50 * 2,00 = 9 m² als Rechteck (ohne eigene Höhe Trapez 11,7 m²)
  nah(w1!.flaeche_m2, 9);
  assert.equal(w1!.rechteckig, true);
  assert.deepEqual(w1!.punkte, [P(0, 200), P(450, 200), P(450, 0), P(0, 0)]);
  assert.equal(w1!.hoeheLinks_cm, 200);
  assert.equal(w1!.hoeheRechts_cm, 200);
  assert.equal(w1!.deckenhoeheMin_cm, 120);
  assert.equal(w1!.deckenhoeheMax_cm, 400);
  // Wände ohne eigene Höhe unverändert: 20 m² und Trapez 11,7 m²
  nah(w2!.flaeche_m2, 20);
  nah(w3!.flaeche_m2, 11.7);
  nah(r.kennwerte.wandflaeche_m2, 15 + 9 + 20 + 11.7);
  // Decke 26,5 m², Rauminhalt 58,5 m³, Eckhöhen: alles wie ohne eigene Wandhöhe
  nah(r.decken[0]!.flaeche_m2, 26.5);
  nah(r.kennwerte.volumen_m3, 58.5);
  assert.deepEqual(r.kennwerte.eckhoehen_cm, [120, 120, 400, 400]);
});

test("Ohne Raum- und Geschosshöhe: nur die Wand mit eigener Höhe hat eine Fläche", () => {
  const r = raumFlaechen({ punkte: rechteck(400, 300), geschosshoehe_cm: 0, kanten: [null, null, { eigeneHoehe_cm: 120 }] });
  // Kante 2: 4,00 * 1,20 = 4,8 m²; die anderen haben keine Höhe.
  nah(r.waende[2]!.flaeche_m2, 4.8);
  assert.equal(r.waende[2]!.eigeneHoehe_cm, 120);
  assert.deepEqual(r.waende[2]!.punkte, [P(0, 120), P(400, 120), P(400, 0), P(0, 0)]);
  for (const i of [0, 1, 3]) {
    nah(r.waende[i]!.flaeche_m2, 0);
    assert.equal(r.waende[i]!.eigeneHoehe_cm, null);
  }
  nah(r.kennwerte.wandflaeche_m2, 4.8);
  nah(r.kennwerte.volumen_m3, 0);
});

test("Dieselbe Wand an zwei Kanten eines Raums: eigene Höhe gilt an beiden", () => {
  const r = raumFlaechen({
    punkte: rechteck(400, 300),
    geschosshoehe_cm: 250,
    kanten: [{ wandId: "a", eigeneHoehe_cm: 120 }, null, { wandId: "a", eigeneHoehe_cm: 120 }],
  });
  assert.deepEqual(r.waende.map((w) => w.key), ["wand:a", "wand:k1", "wand:a:1", "wand:k3"]);
  nah(r.waende[0]!.flaeche_m2, 4.8);
  nah(r.waende[2]!.flaeche_m2, 4.8);
  // 4,8 + 7,5 + 4,8 + 7,5 = 24,6 m²
  nah(r.kennwerte.wandflaeche_m2, 24.6);
});

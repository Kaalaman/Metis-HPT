import assert from "node:assert/strict";
import { test } from "node:test";
import type { Material, Schicht } from "../library.ts";
import {
  anteilZweites,
  berechneBauteil,
  temperaturverlauf,
  UEBERGANGSWIDERSTAENDE,
  vorgabeWaermestrom,
  type BauphysikAufbau,
} from "./index.ts";

// Alle Zahlen in dieser Datei sind künstliche, runde Rechenwerte zum Nachrechnen von Hand.
// Es sind KEINE Materialkennwerte.

function testmaterial(id: string, werte: Record<string, unknown>): Material {
  return {
    id,
    name: `Testmaterial ${id}`,
    kategorie: "Testkategorie",
    hersteller: null,
    rohdichte_kg_m3: null,
    lambda_w_mk: null,
    mu_min: null,
    mu_max: null,
    sd_m: null,
    sd_max_m: null,
    c_j_kgk: null,
    verlegeart: null,
    format: null,
    ergiebigkeit: null,
    preis: null,
    quellen: [],
    hinweis: null,
    ...werte,
  };
}

const MATERIALIEN: Material[] = [
  testmaterial("A", { lambda_w_mk: 0.5, rohdichte_kg_m3: 1000, c_j_kgk: 1000, mu_min: 10, mu_max: 20 }),
  testmaterial("B", { lambda_w_mk: 0.04, rohdichte_kg_m3: 50, c_j_kgk: 2000, mu_min: 1, mu_max: 1 }),
  testmaterial("C", { lambda_w_mk: 2, rohdichte_kg_m3: 2000, c_j_kgk: 1000, mu_min: 100 }),
  testmaterial("H", { lambda_w_mk: 0.2, rohdichte_kg_m3: 500, c_j_kgk: 2000 }),
  testmaterial("Ohne", {}),
  testmaterial("Folie", { sd_m: 2, sd_max_m: 5 }),
  testmaterial("Bereich", { lambda_min_w_mk: 0.03, lambda_max_w_mk: 0.05, rohdichte_min_kg_m3: 10, rohdichte_max_kg_m3: 30 }),
  testmaterial("R", { r_m2k_w: 0.5 }),
  testmaterial("RRichtung", { r_m2k_w: 0.5, r_aufwaerts_m2k_w: 0.4, r_abwaerts_m2k_w: 0.6 }),
  testmaterial("RDicke", { r_m2k_w: { "10": 0.3 } }),
  testmaterial("RFormat", { r_m2k_w: 0.5, format: { l_mm: null, b_mm: null, dicken_mm: [20, 30] } }),
  testmaterial("L01", { lambda_w_mk: 0.1 }),
  testmaterial("L03", { lambda_w_mk: 0.3 }),
  testmaterial("L10", { lambda_w_mk: 10 }),
  testmaterial("L001", { lambda_w_mk: 0.01 }),
];
const von = (id: string): Material | undefined => MATERIALIEN.find((m) => m.id === id);

const DREI: Schicht[] = [
  { materialId: "A", dicke_mm: 100 },
  { materialId: "B", dicke_mm: 200 },
  { materialId: "C", dicke_mm: 200 },
];

function wand(schichten: Schicht[], mehr: Partial<BauphysikAufbau> = {}): BauphysikAufbau {
  return { flaechenart: "wand", schichten, ...mehr };
}

function nah(ist: number | null, soll: number, toleranz = 5e-5): void {
  assert.ok(ist != null, `Wert erwartet (${soll}), bekommen: null`);
  assert.ok(Math.abs(ist - soll) <= toleranz, `erwartet ${soll}, bekommen ${ist}`);
}

test("Konstanten: Übergangswiderstände und Vorbelegung der Richtung", () => {
  assert.deepEqual(UEBERGANGSWIDERSTAENDE, {
    aufwaerts: { rsi: 0.1, rse: 0.04 },
    horizontal: { rsi: 0.13, rse: 0.04 },
    abwaerts: { rsi: 0.17, rse: 0.04 },
  });
  assert.equal(vorgabeWaermestrom("wand"), "horizontal");
  assert.equal(vorgabeWaermestrom("decke"), "aufwaerts");
  assert.equal(vorgabeWaermestrom("boden"), "abwaerts");
});

test("homogene Wand mit drei Schichten: R_T und U auf vier Stellen", () => {
  // R1 = 0,100 / 0,5  = 0,2
  // R2 = 0,200 / 0,04 = 5,0
  // R3 = 0,200 / 2    = 0,1
  // R_T = 0,13 + 0,2 + 5,0 + 0,1 + 0,04 = 5,47
  // U = 1 / 5,47 = 0,18282 → 0,1828
  const e = berechneBauteil(wand(DREI), von);
  assert.equal(e.richtung, "horizontal");
  assert.equal(e.richtungVorgabe, true);
  assert.deepEqual(
    e.schichten.map((s) => Number(s.r!.toFixed(6))),
    [0.2, 5, 0.1],
  );
  assert.deepEqual(
    e.schichten.map((s) => s.haupt.quelle),
    ["material", "material", "material"],
  );
  nah(e.rT, 5.47);
  assert.equal(e.u!.toFixed(4), "0.1828");
  assert.equal(e.inhomogen, false);
  assert.equal(e.rTOben, null);
  assert.equal(e.dicke_mm, 500);
  assert.deepEqual(e.meldungen, []);
  // Rechenweg: Rsi, drei Schichten, Rse, R_T, U
  assert.deepEqual(
    e.schritte.map((s) => s.name),
    ["Rsi", "R1 (Testmaterial A)", "R2 (Testmaterial B)", "R3 (Testmaterial C)", "Rse", "R_T", "U"],
  );
  nah(e.schritte[5]!.wert, 5.47);
});

test("alle drei Wärmestromrichtungen und eigene Rsi/Rse", () => {
  // ΣR = 5,3 (wie oben)
  // aufwärts (Decke):  0,10 + 5,3 + 0,04 = 5,44 → U = 0,18382
  // abwärts (Boden):   0,17 + 5,3 + 0,04 = 5,51 → U = 0,18149
  // horizontal (Wand): 5,47
  const decke = berechneBauteil({ flaechenart: "decke", schichten: DREI }, von);
  assert.equal(decke.richtung, "aufwaerts");
  nah(decke.rT, 5.44);
  nah(decke.u, 0.18382, 5e-6);
  const boden = berechneBauteil({ flaechenart: "boden", schichten: DREI }, von);
  assert.equal(boden.richtung, "abwaerts");
  nah(boden.rT, 5.51);
  nah(boden.u, 0.18149, 5e-6);
  // Vorbelegung überschrieben: Wand mit Wärmestrom aufwärts
  const ueber = berechneBauteil(wand(DREI, { waermestrom: "aufwaerts" }), von);
  assert.equal(ueber.richtungVorgabe, false);
  nah(ueber.rT, 5.44);
  // Eigene Übergänge: 0,25 + 5,3 + 0 = 5,55 → U = 0,18018
  const eigen = berechneBauteil(wand(DREI, { rsi_m2k_w: 0.25, rse_m2k_w: 0 }), von);
  assert.equal(eigen.rsiEigen, true);
  assert.equal(eigen.rseEigen, true);
  nah(eigen.rT, 5.55);
  nah(eigen.u, 0.18018, 5e-6);
  // Nur Rsi eigen: 0,25 + 5,3 + 0,04 = 5,59
  const nurRsi = berechneBauteil(wand(DREI, { rsi_m2k_w: 0.25 }), von);
  assert.equal(nurRsi.rseEigen, false);
  nah(nurRsi.rT, 5.59);
});

test("Material mit eigenem R-Wert nutzt diesen, auch je Richtung und je Dicke", () => {
  // R_T = 0,13 + 0,2 (A) + 0,5 (eigener R) + 0,04 = 0,87 → U = 1,14943
  const e = berechneBauteil(wand([{ materialId: "A", dicke_mm: 100 }, { materialId: "R", dicke_mm: 10 }]), von);
  assert.equal(e.schichten[1]!.haupt.quelle, "eigener-r");
  assert.equal(e.schichten[1]!.haupt.lambda_w_mk, null);
  nah(e.rT, 0.87);
  nah(e.u, 1.14943, 5e-6);
  // Eigener R-Wert je Richtung: aufwärts 0,4 → 0,10 + 0,2 + 0,4 + 0,04 = 0,74; abwärts 0,6 → 0,17 + 0,2 + 0,6 + 0,04 = 1,01
  const s: Schicht[] = [{ materialId: "A", dicke_mm: 100 }, { materialId: "RRichtung", dicke_mm: 10 }];
  nah(berechneBauteil({ flaechenart: "decke", schichten: s }, von).rT, 0.74);
  nah(berechneBauteil({ flaechenart: "boden", schichten: s }, von).rT, 1.01);
  nah(berechneBauteil(wand(s), von).rT, 0.87);
  // R je Dicke: nur die genau passende Dicke gilt. 0,13 + 0,3 + 0,04 = 0,47
  nah(berechneBauteil(wand([{ materialId: "RDicke", dicke_mm: 10 }]), von).rT, 0.47);
  const falsch = berechneBauteil(wand([{ materialId: "RDicke", dicke_mm: 12 }]), von);
  assert.equal(falsch.u, null);
  assert.match(falsch.meldungen[0]!.text, /Schicht 1 „Testmaterial RDicke“.*nur für die Dicken 10 mm/);
  // Material führt mehrere Dicken: Ergebnis steht, aber mit Hinweis
  const format = berechneBauteil(wand([{ materialId: "RFormat", dicke_mm: 20 }]), von);
  nah(format.rT, 0.67);
  assert.equal(format.meldungen.length, 1);
  assert.equal(format.meldungen[0]!.art, "hinweis");
  assert.match(format.meldungen[0]!.text, /unabhängig von der eingetragenen Dicke/);
});

test("fehlendes λ: kein U-Wert, Meldung nennt die Schicht", () => {
  const e = berechneBauteil(wand([{ materialId: "A", dicke_mm: 100 }, { materialId: "Ohne", dicke_mm: 5 }]), von);
  assert.equal(e.u, null);
  assert.equal(e.rT, null);
  assert.deepEqual(e.abschnitte, []);
  assert.deepEqual(e.schritte, []);
  assert.equal(e.meldungen.length, 1);
  assert.equal(e.meldungen[0]!.art, "fehler");
  assert.equal(e.meldungen[0]!.schicht, 1);
  assert.match(e.meldungen[0]!.text, /^Schicht 2 „Testmaterial Ohne“: kein λ und kein eigener R-Wert hinterlegt – kein U-Wert\.$/);
  // Die übrigen Kennzahlen bleiben: Schicht 1 hat R, Schicht 2 nicht
  nah(e.schichten[0]!.r, 0.2);
  assert.equal(e.schichten[1]!.r, null);
  // Unbekanntes Material
  const u = berechneBauteil(wand([{ materialId: "gibt-es-nicht", dicke_mm: 5 }]), von);
  assert.equal(u.u, null);
  assert.match(u.meldungen[0]!.text, /Schicht 1 „gibt-es-nicht“: Material fehlt in der Bibliothek/);
  // Aufbau ohne Schichten
  const leer = berechneBauteil(wand([]), von);
  assert.equal(leer.u, null);
  assert.match(leer.meldungen[0]!.text, /keine Schichten/);
});

test("λ nur als Bereich: ohne Wahl kein Ergebnis, mit Wahl gerechnet", () => {
  const ohne = berechneBauteil(wand([{ materialId: "A", dicke_mm: 100 }, { materialId: "Bereich", dicke_mm: 200 }]), von);
  assert.equal(ohne.u, null);
  assert.match(ohne.meldungen[0]!.text, /Schicht 2 „Testmaterial Bereich“: λ liegt nur als Bereich vor \(0,03 – 0,05 W\/\(m·K\)\)/);
  assert.equal(ohne.schichten[1]!.haupt.lambdaMin, 0.03);
  assert.equal(ohne.schichten[1]!.haupt.lambdaMax, 0.05);
  // Rohdichte nur als Bereich: nicht gemittelt, die Schicht fehlt in der Masse
  assert.equal(ohne.schichten[1]!.masse_kg_m2, null);
  assert.equal(ohne.masse.fehlend, 1);
  // Gewählt 0,05: R2 = 0,200 / 0,05 = 4 → R_T = 0,13 + 0,2 + 4 + 0,04 = 4,37 → U = 0,22883
  const mit = berechneBauteil(wand([{ materialId: "A", dicke_mm: 100 }, { materialId: "Bereich", dicke_mm: 200, lambda_w_mk: 0.05 }]), von);
  assert.equal(mit.schichten[1]!.haupt.quelle, "gewaehlt");
  nah(mit.rT, 4.37);
  nah(mit.u, 0.22883, 5e-6);
  assert.deepEqual(mit.meldungen, []);
  // Außerhalb des Bereichs: gerechnet, aber mit Hinweis
  const aussen = berechneBauteil(wand([{ materialId: "Bereich", dicke_mm: 200, lambda_w_mk: 0.1 }]), von);
  nah(aussen.rT, 2.17);
  assert.match(aussen.meldungen[0]!.text, /außerhalb des Bereichs/);
  // Ein gewähltes λ ersetzt nie den Rechenwert des Materials
  const fest = berechneBauteil(wand([{ materialId: "A", dicke_mm: 100, lambda_w_mk: 5 }]), von);
  nah(fest.rT, 0.37);
  assert.equal(fest.meldungen[0]!.art, "hinweis");
  // … und hilft nicht, wenn das Material gar kein λ führt
  assert.equal(berechneBauteil(wand([{ materialId: "Ohne", dicke_mm: 100, lambda_w_mk: 5 }]), von).u, null);
});

test("„ohne Wärmewiderstand“ gilt nur, wenn ausdrücklich gesetzt", () => {
  const s = (ohne: boolean): Schicht[] => [
    { materialId: "A", dicke_mm: 100 },
    { materialId: "Folie", dicke_mm: 1, ...(ohne ? { ohne_waermewiderstand: true } : {}) },
  ];
  assert.equal(berechneBauteil(wand(s(false)), von).u, null);
  // R_T = 0,13 + 0,2 + 0 + 0,04 = 0,37 → U = 2,70270
  const e = berechneBauteil(wand(s(true)), von);
  assert.equal(e.schichten[1]!.haupt.quelle, "ohne");
  assert.equal(e.schichten[1]!.r, 0);
  nah(e.rT, 0.37);
  nah(e.u, 2.7027, 5e-5);
  // sd der Bahn bleibt: 1,0 … 2,0 (A: 10·0,1 … 20·0,1) + 2 … 5
  nah(e.sd.min, 3);
  nah(e.sd.max, 7);
});

test("Gefach: oberer und unterer Grenzwert von Hand", () => {
  // Schicht 1: A 100 mm → R = 0,2
  // Schicht 2: 200 mm, B (R_a = 0,2/0,04 = 5) mit Rippe H (R_b = 0,2/0,2 = 1), Rippe 60 mm im Achsabstand 600 mm → f_b = 0,1
  // Abschnitt 1 (B): R_T1 = 0,13 + 0,2 + 5 + 0,04 = 5,37, f = 0,9
  // Abschnitt 2 (H): R_T2 = 0,13 + 0,2 + 1 + 0,04 = 1,37, f = 0,1
  // 1/R'_T = 0,9/5,37 + 0,1/1,37 = 0,167598 + 0,072993 = 0,240590 → R'_T = 4,15644
  // 1/R_2  = 0,9/5 + 0,1/1 = 0,28 → R_2 = 3,571429
  // R''_T = 0,13 + 0,2 + 3,571429 + 0,04 = 3,941429
  // R_T = (4,15644 + 3,941429) / 2 = 4,04893 → U = 0,24698
  // Verhältnis = 4,15644 / 3,941429 = 1,05455
  const gefach: Schicht[] = [
    { materialId: "A", dicke_mm: 100 },
    { materialId: "B", dicke_mm: 200, zweites: { materialId: "H", breite_mm: 60, achsabstand_mm: 600 } },
  ];
  const e = berechneBauteil(wand(gefach), von);
  assert.equal(e.inhomogen, true);
  assert.equal(e.abschnitte.length, 2);
  nah(e.abschnitte[0]!.anteil, 0.9);
  nah(e.abschnitte[0]!.rT, 5.37);
  nah(e.abschnitte[1]!.anteil, 0.1);
  nah(e.abschnitte[1]!.rT, 1.37);
  assert.equal(e.abschnitte[0]!.name, "Schicht 2: Testmaterial B");
  assert.equal(e.abschnitte[1]!.name, "Schicht 2: Testmaterial H");
  nah(e.rTOben, 4.15644, 5e-5);
  nah(e.schichten[1]!.r, 3.571429, 5e-6);
  nah(e.rTUnten, 3.941429, 5e-6);
  nah(e.rT, 4.04893, 5e-5);
  nah(e.u, 0.24698, 5e-6);
  nah(e.verhaeltnis, 1.05455, 5e-5);
  assert.equal(e.schichten[1]!.zweites!.anteilAus, "breite");
  // Kein Hinweis zum Verhältnis; nur der Hinweis zu sd der inhomogenen Schicht
  assert.equal(e.meldungen.filter((m) => /Verhältnis/.test(m.text)).length, 0);
  assert.equal(e.meldungen.every((m) => m.art === "hinweis"), true);
  // Rechenweg nennt beide Grenzwerte
  const namen = e.schritte.map((s) => s.name);
  assert.ok(namen.includes("Oberer Grenzwert R′_T"));
  assert.ok(namen.includes("Unterer Grenzwert R″_T"));
  // Masse anteilig: A 1000·0,1 = 100; Gefach 0,9·50·0,2 + 0,1·500·0,2 = 9 + 10 = 19 → 119 kg/m²
  nah(e.masse.wert, 119);
  // Speicherfähigkeit anteilig: A 100; Gefach 0,9·(50·2000·0,2/1000 = 20) + 0,1·(500·2000·0,2/1000 = 200) = 18 + 20 = 38 → 138 kJ/(m²K)
  nah(e.speicher.wert, 138);
  // Dasselbe mit Prozent statt Breite/Achsabstand
  const prozent = berechneBauteil(
    wand([gefach[0]!, { materialId: "B", dicke_mm: 200, zweites: { materialId: "H", anteil_prozent: 10 } }]),
    von,
  );
  nah(prozent.u, 0.24698, 5e-6);
  assert.equal(prozent.schichten[1]!.zweites!.anteilAus, "prozent");
});

test("Gefach: fehlender Anteil oder fehlendes λ der Rippe → kein U-Wert", () => {
  const ohneAnteil = berechneBauteil(wand([{ materialId: "B", dicke_mm: 200, zweites: { materialId: "H" } }]), von);
  assert.equal(ohneAnteil.u, null);
  assert.match(ohneAnteil.meldungen[0]!.text, /Schicht 1 „Testmaterial B“: Für das zweite Material fehlt ein gültiger Flächenanteil/);
  const ohneLambda = berechneBauteil(wand([{ materialId: "B", dicke_mm: 200, zweites: { materialId: "Ohne", anteil_prozent: 10 } }]), von);
  assert.equal(ohneLambda.u, null);
  assert.match(ohneLambda.meldungen[0]!.text, /Schicht 1, zweites Material „Testmaterial Ohne“/);
  assert.equal(anteilZweites({ materialId: "H", breite_mm: 600, achsabstand_mm: 600 }), null);
  assert.equal(anteilZweites({ materialId: "H", anteil_prozent: 100 }), null);
  // Beide Angaben vorhanden: Breite/Achsabstand gilt
  assert.deepEqual(anteilZweites({ materialId: "H", anteil_prozent: 50, breite_mm: 50, achsabstand_mm: 500 }), { anteil: 0.1, aus: "breite" });
});

test("zwei inhomogene Schichten: alle Kombinationen, Anteile multipliziert", () => {
  // Rsi = Rse = 0 (eigene Werte), damit die Rechnung von Hand kurz bleibt.
  // Schicht X, 300 mm: L03 (R = 0,3/0,3 = 1) und L01 (R = 0,3/0,1 = 3), Anteil des zweiten 50 %
  // Schicht Y, 200 mm: H (R = 0,2/0,2 = 1) und B (R = 0,2/0,04 = 5), Anteil des zweiten 25 %
  // Abschnitte: (X1,Y1) f = 0,5·0,75 = 0,375, R = 2 | (X2,Y1) 0,375, R = 4 | (X1,Y2) 0,125, R = 6 | (X2,Y2) 0,125, R = 8
  // 1/R'_T = 0,375/2 + 0,375/4 + 0,125/6 + 0,125/8 = 0,1875 + 0,09375 + 0,020833 + 0,015625 = 0,317708 → R'_T = 3,14754
  // R_X = 1/(0,5/1 + 0,5/3) = 1,5;  R_Y = 1/(0,75/1 + 0,25/5) = 1,25 → R''_T = 2,75
  // R_T = (3,14754 + 2,75)/2 = 2,94877 → U = 0,33912; Verhältnis 1,14456
  const e = berechneBauteil(
    wand(
      [
        { materialId: "L03", dicke_mm: 300, zweites: { materialId: "L01", anteil_prozent: 50 } },
        { materialId: "H", dicke_mm: 200, zweites: { materialId: "B", anteil_prozent: 25 } },
      ],
      { rsi_m2k_w: 0, rse_m2k_w: 0 },
    ),
    von,
  );
  assert.deepEqual(
    e.abschnitte.map((a) => [Number(a.anteil.toFixed(6)), Number(a.rT.toFixed(6)), a.wahl.join("")]),
    [
      [0.375, 2, "00"],
      [0.375, 4, "10"],
      [0.125, 6, "01"],
      [0.125, 8, "11"],
    ],
  );
  nah(e.abschnitte.reduce((s, a) => s + a.anteil, 0), 1, 1e-12);
  nah(e.rTOben, 3.14754, 5e-5);
  nah(e.schichten[0]!.r, 1.5, 1e-9);
  nah(e.schichten[1]!.r, 1.25, 1e-9);
  nah(e.rTUnten, 2.75, 1e-9);
  nah(e.rT, 2.94877, 5e-5);
  nah(e.u, 0.33912, 5e-6);
  nah(e.verhaeltnis, 1.14456, 5e-5);
  // Die Annahme der Unabhängigkeit steht als Hinweis im Ergebnis
  assert.equal(e.meldungen.filter((m) => /voneinander unabhängig/.test(m.text)).length, 1);
});

test("Verhältnis R′_T / R″_T über 1,5 → Hinweis", () => {
  // Rsi = Rse = 0. Schicht 1: L01 100 mm → R = 1
  // Schicht 2, 100 mm: L10 (R = 0,1/10 = 0,01) und L001 (R = 0,1/0,01 = 10), je 50 %
  // Abschnitte: R = 1,01 und R = 11 → 1/R'_T = 0,5/1,01 + 0,5/11 = 0,495050 + 0,045455 = 0,540504 → R'_T = 1,85012
  // R_2 = 1/(0,5/0,01 + 0,5/10) = 1/50,05 = 0,01998 → R''_T = 1,01998
  // Verhältnis = 1,85012 / 1,01998 = 1,81388 > 1,5
  const e = berechneBauteil(
    wand(
      [
        { materialId: "L01", dicke_mm: 100 },
        { materialId: "L10", dicke_mm: 100, zweites: { materialId: "L001", anteil_prozent: 50 } },
      ],
      { rsi_m2k_w: 0, rse_m2k_w: 0 },
    ),
    von,
  );
  nah(e.rTOben, 1.85012, 5e-5);
  nah(e.rTUnten, 1.01998, 5e-5);
  nah(e.verhaeltnis, 1.81388, 5e-5);
  assert.ok(e.u != null);
  const hinweise = e.meldungen.filter((m) => /Verhältnis R′_T \/ R″_T beträgt 1,81/.test(m.text));
  assert.equal(hinweise.length, 1);
  assert.equal(hinweise[0]!.art, "hinweis");
});

test("sd-Summe, Masse und Speicherfähigkeit", () => {
  // sd: A 0,1·10 … 0,1·20 = 1 … 2;  B 0,2·1 = 0,2;  C 0,2·100 = 20 → 21,2 … 22,2 m
  // Masse: 1000·0,1 + 50·0,2 + 2000·0,2 = 100 + 10 + 400 = 510 kg/m²
  // Speicher: 1000·1000·0,1/1000 + 50·2000·0,2/1000 + 2000·1000·0,2/1000 = 100 + 20 + 400 = 520 kJ/(m²K)
  const e = berechneBauteil(wand(DREI), von);
  nah(e.sd.min, 21.2);
  nah(e.sd.max, 22.2);
  assert.equal(e.sd.fehlend, 0);
  nah(e.masse.wert, 510);
  nah(e.speicher.wert, 520);
  assert.deepEqual(
    e.schichten.map((s) => [s.mu_min, s.mu_max]),
    [
      [10, 20],
      [1, 1],
      [100, 100],
    ],
  );
  // Schichten ohne Wert zählen nicht mit und werden gezählt; ohne einen einzigen Wert bleibt die Summe leer
  const teil = berechneBauteil(wand([{ materialId: "A", dicke_mm: 100 }, { materialId: "Ohne", dicke_mm: 10 }]), von);
  nah(teil.masse.wert, 100);
  assert.equal(teil.masse.fehlend, 1);
  assert.equal(teil.sd.fehlend, 1);
  const nichts = berechneBauteil(wand([{ materialId: "Ohne", dicke_mm: 10 }]), von);
  assert.equal(nichts.masse.wert, null);
  assert.equal(nichts.speicher.wert, null);
  assert.equal(nichts.sd.min, null);
});

test("Temperaturverlauf: Summe der Abfälle = Δθ, Oberflächentemperatur innen von Hand", () => {
  // Wand, R_T = 5,47; θi = 20 °C, θe = −10 °C → Δθ = 30 K, q = 30 / 5,47 = 5,48446 W/m²
  // θsi = 20 − 0,13·5,48446 = 20 − 0,71298 = 19,28702 °C
  // θse = −10 + 0,04·5,48446 = −9,78062 °C
  const e = berechneBauteil(wand(DREI), von);
  const v = temperaturverlauf(e, 20, -10);
  assert.equal(v.length, 1);
  const t = v[0]!;
  nah(t.q_w_m2, 5.48446, 5e-6);
  nah(t.oberflaecheInnen_c, 19.28702, 5e-6);
  nah(t.oberflaecheAussen_c, -9.78062, 5e-6);
  nah(t.stufen.reduce((s, x) => s + x.abfall_k, 0), 30, 1e-9);
  // Wand: die letzte Schicht liegt innen → Reihenfolge von innen: Rsi, C, B, A, Rse
  assert.deepEqual(
    t.stufen.map((s) => s.name),
    ["Rsi", "Testmaterial C", "Testmaterial B", "Testmaterial A", "Rse"],
  );
  assert.deepEqual(
    t.stufen.map((s) => [s.von_mm, s.bis_mm]),
    [
      [0, 0],
      [0, 200],
      [200, 400],
      [400, 500],
      [500, 500],
    ],
  );
  nah(t.stufen[0]!.von_c, 20);
  nah(t.stufen[4]!.bis_c, -10, 1e-9);
  // Abfall in B: 5 · 5,48446 = 27,4223 K
  nah(t.stufen[2]!.abfall_k, 27.4223, 5e-5);
  // Decke: die erste Schicht liegt innen
  const decke = temperaturverlauf(berechneBauteil({ flaechenart: "decke", schichten: DREI }, von), 20, -10)[0]!;
  assert.deepEqual(
    decke.stufen.map((s) => s.name),
    ["Rsi", "Testmaterial A", "Testmaterial B", "Testmaterial C", "Rse"],
  );
  // Gefach: je Abschnitt ein eigener eindimensionaler Verlauf
  const gefach = temperaturverlauf(
    berechneBauteil(
      wand([
        { materialId: "A", dicke_mm: 100 },
        { materialId: "B", dicke_mm: 200, zweites: { materialId: "H", anteil_prozent: 10 } },
      ]),
      von,
    ),
    20,
    -10,
  );
  assert.equal(gefach.length, 2);
  for (const g of gefach) nah(g.stufen.reduce((s, x) => s + x.abfall_k, 0), 30, 1e-9);
  // Rippenabschnitt: q = 30 / 1,37 = 21,8978 → θsi = 20 − 0,13·21,8978 = 20 − 2,84672 = 17,15328 °C
  nah(gefach[1]!.oberflaecheInnen_c, 17.15328, 5e-6);
  assert.equal(gefach[1]!.stufen[1]!.name, "Testmaterial H");
  // Ohne Ergebnis kein Verlauf
  assert.deepEqual(temperaturverlauf(berechneBauteil(wand([{ materialId: "Ohne", dicke_mm: 1 }]), von), 20, -10), []);
  assert.deepEqual(temperaturverlauf(e, Number.NaN, -10), []);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Aufbau, Material } from "../library.ts";
import { BAUPHYSIK_HINWEIS, bauphysikCsvBlock, bauphysikJson, bauphysikZeilen, waermestromText, type AufbauVerwendung } from "./bauphysikexport.ts";

// Alle Kennwerte sind künstliche Testwerte ohne fachliche Bedeutung.

const nah = (a: number | null | undefined, b: number, eps = 1e-9): void => {
  assert.ok(a != null && Math.abs(a - b) <= eps, `${a} ≠ ${b}`);
};

function mat(id: string, name: string, mehr: Partial<Material>): Material {
  return {
    id,
    name,
    kategorie: "Test",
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
    ...mehr,
  };
}

const BIB: Material[] = [
  mat("t-a", "Testmaterial A", { lambda_w_mk: 0.5, rohdichte_kg_m3: 1000, c_j_kgk: 1000, mu_min: 5, mu_max: 10 }),
  mat("t-b", "Testmaterial B", { lambda_w_mk: 0.05, rohdichte_kg_m3: 100, c_j_kgk: 2000, mu_min: 1, mu_max: 1 }),
  mat("t-ohne", "Testmaterial ohne Lambda", {}),
];
const material = (id: string): Material | undefined => BIB.find((m) => m.id === id);

const WAND: Aufbau = {
  id: "ab-wand",
  name: "Testwand",
  flaechenart: "wand",
  schichten: [
    { materialId: "t-a", dicke_mm: 100 },
    { materialId: "t-b", dicke_mm: 100 },
  ],
  hinweis: null,
};
const BODEN: Aufbau = {
  id: "ab-boden",
  name: "Testboden; mit Semikolon",
  flaechenart: "boden",
  schichten: [
    { materialId: "t-a", dicke_mm: 50 },
    { materialId: "t-ohne", dicke_mm: 20 },
  ],
  hinweis: null,
};

const VERWENDUNG: AufbauVerwendung[] = [
  {
    aufbau: WAND,
    flaechen: [
      { raumName: "Raum A", name: "Wand 1", art: "wand", netto_m2: 10 },
      { raumName: "Raum B", name: "Wand 2", art: "wand", netto_m2: 5.5 },
    ],
  },
  { aufbau: BODEN, flaechen: [{ raumName: "Raum A", name: "Decke", art: "decke", netto_m2: 12 }] },
];

test("Bauphysik je Aufbau: Kennzahlen aus berechneBauteil, einmal je Aufbau mit Verwendung", () => {
  const z = bauphysikZeilen(VERWENDUNG, material);
  assert.equal(z.length, 2);
  const w = z[0]!;
  assert.equal(w.name, "Testwand");
  assert.deepEqual(w.verwendet, ["Raum A · Wand 1", "Raum B · Wand 2"]);
  nah(w.netto_m2, 15.5);
  assert.equal(w.dicke_mm, 200);
  // Wand: Wärmestrom horizontal (Vorbelegung), Rsi 0,13, Rse 0,04.
  assert.equal(w.waermestrom, "horizontal");
  assert.equal(w.waermestromVorgabe, true);
  assert.equal(waermestromText(w), "horizontal (Vorbelegung aus der Flächenart)");
  assert.equal(w.rsi_m2k_w, 0.13);
  assert.equal(w.rse_m2k_w, 0.04);
  // R_T = 0,13 + 0,1/0,5 + 0,1/0,05 + 0,04 = 0,13 + 0,2 + 2,0 + 0,04 = 2,37 m²K/W; U = 1/2,37 = 0,42194…
  nah(w.rT_m2k_w, 2.37);
  nah(w.u_w_m2k, 1 / 2.37);
  // sd: 5 × 0,1 + 1 × 0,1 = 0,6 m bis 10 × 0,1 + 1 × 0,1 = 1,1 m.
  nah(w.sd_min_m, 0.6);
  nah(w.sd_max_m, 1.1);
  // Masse: 1000 × 0,1 + 100 × 0,1 = 110 kg/m².
  nah(w.masse_kg_m2, 110);
  // Speicher: (1000 × 1000 × 0,1 + 100 × 2000 × 0,1) / 1000 = 100 + 20 = 120 kJ/(m²K).
  nah(w.speicher_kj_m2k, 120);
  assert.deepEqual(w.meldungen, []);

  // Boden mit einer Schicht ohne λ: kein U-Wert, Meldung nennt die Schicht; Summen ohne diese Schicht.
  const b = z[1]!;
  assert.equal(b.u_w_m2k, null);
  assert.equal(b.rT_m2k_w, null);
  assert.equal(b.waermestrom, "abwaerts");
  assert.equal(b.rsi_m2k_w, 0.17);
  const fehler = b.meldungen.filter((m) => m.art === "fehler");
  assert.equal(fehler.length, 1);
  assert.equal(fehler[0]!.text, "Schicht 2 „Testmaterial ohne Lambda“: kein λ und kein eigener R-Wert hinterlegt – kein U-Wert.");
  // Masse nur Schicht 1: 1000 × 0,05 = 50 kg/m²; eine Schicht fehlt.
  nah(b.masse_kg_m2, 50);
  assert.equal(b.masseOhneWert, 1);
  const texte = b.meldungen.map((m) => m.text);
  assert.ok(texte.includes("sd: 1 Schicht ohne Diffusionswert – nicht mitgerechnet."));
  assert.ok(texte.includes("Masse: 1 Schicht ohne Rohdichte – nicht mitgerechnet."));
  // Boden-Aufbau auf einer Decke: Hinweis, womit gerechnet wurde.
  assert.ok(texte.some((t) => t.startsWith("Der Aufbau ist als Boden angelegt, liegt aber auch auf Decke;")));
});

test("Eigene Übergangswiderstände und festgelegte Richtung werden ausgewiesen", () => {
  const z = bauphysikZeilen([{ aufbau: { ...WAND, waermestrom: "aufwaerts", rsi_m2k_w: 0.2 }, flaechen: [] }], material)[0]!;
  assert.equal(waermestromText(z), "aufwärts");
  assert.equal(z.rsi_m2k_w, 0.2);
  assert.equal(z.rsiEigen, true);
  // R_T = 0,2 + 0,2 + 2,0 + 0,04 = 2,44.
  nah(z.rT_m2k_w, 2.44);
  assert.deepEqual(z.meldungen, [{ art: "hinweis", text: "Rsi am Aufbau überschrieben (eigener Wert statt der Vorgabe)." }]);
  assert.deepEqual(z.verwendet, []);
});

test("CSV-Block und JSON: Titel, Pflichthinweis im Wortlaut, Kopf, je Aufbau eine Zeile", () => {
  assert.equal(BAUPHYSIK_HINWEIS, "Überschlägige Berechnung zur Planung, kein Nachweis; Kennwerte teils aus Sekundärquellen – vor Verwendung fachlich prüfen.");
  const zeilen = bauphysikZeilen(VERWENDUNG, material);
  const csv = bauphysikCsvBlock(zeilen).split("\r\n");
  assert.equal(csv[0], "Bauphysik je Aufbau (U-Wert und Kennzahlen)");
  // Der Hinweis enthält ein Semikolon → in Anführungszeichen.
  assert.equal(csv[1], `"${BAUPHYSIK_HINWEIS}"`);
  assert.equal(csv[2], "Aufbau;Flächenart;Verwendet auf;Fläche netto m²;Dicke mm;Wärmestrom;Rsi m²K/W;Rse m²K/W;R_T m²K/W;U W/(m²K);sd von m;sd bis m;Masse kg/m²;Wärmespeicherfähigkeit kJ/(m²K);Meldungen");
  // U = 1/2,37 = 0,4219… → 0,422.
  assert.equal(csv[3], "Testwand;Wand;Raum A · Wand 1, Raum B · Wand 2;15,50;200,0;horizontal (Vorbelegung aus der Flächenart);0,13;0,04;2,370;0,422;0,60;1,10;110,0;120,0;");
  assert.ok(csv[4]!.startsWith('"Testboden; mit Semikolon";Boden;Raum A · Decke;12,00;70,0;abwärts (Vorbelegung aus der Flächenart);0,17;0,04;;kein U-Wert;'), csv[4]);
  assert.ok(csv[4]!.includes("Fehler: Schicht 2 „Testmaterial ohne Lambda“: kein λ und kein eigener R-Wert hinterlegt – kein U-Wert."));
  assert.equal(csv[5], "");
  assert.equal(csv.length, 6);

  const j = bauphysikJson(zeilen);
  assert.equal(j.hinweis, BAUPHYSIK_HINWEIS);
  assert.equal(j.aufbauten.length, 2);
  assert.equal(j.aufbauten[1]!.u_w_m2k, null);
  assert.doesNotThrow(() => JSON.stringify(j));
});

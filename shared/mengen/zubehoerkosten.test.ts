import assert from "node:assert/strict";
import { test } from "node:test";
import type { Material } from "../library.ts";
import type { Verlegeregel } from "../verlegeregeln.ts";
import { materiallisteCsv, materiallisteJson } from "./export.ts";
import { berechneKosten } from "./kosten.ts";
import { berechneMengen } from "./mengen.ts";
import { berechneZubehoer, summiereZubehoer, zubehoerCsvBlock, type ZubehoerSchicht } from "./zubehoer.ts";
import { berechneZubehoerKosten, gesamtKosten, leseZubehoerMengen, zubehoerKostenHinweise } from "./zubehoerkosten.ts";

// Alle Angaben sind künstliche Testwerte ohne fachliche Bedeutung.

const nah = (a: number | null | undefined, b: number, eps = 1e-9): void => {
  assert.ok(a != null && Math.abs(a - b) <= eps, `${a} ≠ ${b}`);
};

function mat(id: string, name: string, preis: [number | null, string | null] | null, mehr: Partial<Material> = {}): Material {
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
    preis: preis ? { wert: preis[0], einheit: preis[1], stand: null, quelle_url: null } : null,
    quellen: [],
    hinweis: null,
    ...mehr,
  };
}

const BIB: Material[] = [
  mat("t-platte", "Testplatte", [10, "€/m²"], { verlegeart: "bahn" }),
  mat("t-kleber", "Testkleber Material", [4, "€/kg"]),
  mat("t-grund", "Testgrundierung Material", [20, "€/kg"]),
  mat("t-schraube", "Testschraube Material", [0.1, "€/Stück"]),
  mat("t-rand", "Testrandstreifen Material", [1.5, "€/m"]),
  mat("t-ohnepreis", "Testmaterial ohne Preis", null),
  mat("t-sack", "Testmaterial im Sack", [9, "€/Sack"]),
  mat("t-rolle", "Testmaterial je Rolle", [9, "€/Rolle"]),
  mat("t-duebel", "Testdübel Material", [0.5, "€/Stück"]),
];
const material = (id: string): Material | undefined => BIB.find((m) => m.id === id);

const REGEL: Verlegeregel = {
  id: "vr-test",
  material_ids: ["t-platte"],
  produkt: "Testplatte",
  hersteller: "Testhersteller",
  anwendung: "boden",
  zubehoer: [
    /* 0 */ { name: "Testkleber", art: "kleber", verbrauch: { wert: 0.3, einheit: "kg/m²" }, material_id: "t-kleber" },
    /* 1 */ { name: "Testgrundierung", art: "grundierung", verbrauch: { wert: 150, einheit: "g/m²" }, material_id: "t-grund" },
    /* 2 */ { name: "Testschraube", art: "schraube", verbrauch: { wert: 4, einheit: "Stück je Platte" }, material_id: "t-schraube" },
    /* 3 */ { name: "Testrandstreifen", art: "randstreifen", laenge_mm: 2000, material_id: "t-rand" },
    /* 4 */ { name: "Testöl", art: "oel", verbrauch: { wert: 0.1, einheit: "l/m²" }, material_id: "t-ohnepreis" },
    /* 5 */ { name: "Testspachtel", art: "spachtel", verbrauch: { wert: 2, einheit: "kg/m²" }, material_id: "t-sack" },
    /* 6 */ { name: "Testband", art: "band", verbrauch: { wert: 1, einheit: "m/m²" }, material_id: "t-rolle" },
    /* 7 */ { name: "Testklammer", art: "klammer", achsabstand_mm: 100, material_id: "t-schraube" },
    /* 8 */ { name: "Testdübel", art: "duebel", verbrauch: { wert: 2.5, einheit: "Stück/m²" }, material_id: "t-duebel" },
    /* 9 */ { name: "Testfolie", art: "folie", verbrauch: { wert: 1.1, einheit: "m²/m²" }, material_id: "t-platte" },
    /* 10 */ { name: "Testleim ohne Zuordnung", art: "leim", verbrauch: { wert: 0.2, einheit: "kg/m²" } },
    /* 11 */ { name: "Testkitt", art: "kitt", verbrauch: { wert: 0.5, einheit: "Kartusche/m²" }, material_id: "t-fehlt" },
  ],
  hinweise: [],
  belege: [],
};

/** Raum A: Netto 12 m², Umfang 14 m, Plan mit 25 Platten. */
const schicht = (teil: Partial<ZubehoerSchicht> = {}): ZubehoerSchicht => ({
  flaecheId: "g|r1|boden",
  raumName: "Raum A",
  flaechenName: "Boden",
  netto_m2: 12,
  umfang_m: 14,
  schichtIndex: 0,
  materialId: "t-platte",
  materialName: "Testplatte",
  regel: REGEL,
  plan: { verfahren: "raster", platten_stueck: 25, leisten: null },
  ...teil,
});
/** Raum B: Netto 7,5 m², Umfang 11 m, ohne Plan. */
const RAUM_B = { flaecheId: "g|r2|boden", raumName: "Raum B", netto_m2: 7.5, umfang_m: 11, plan: null };

test("leseZubehoerMengen: g → kg, ml → l, Stück aufgerundet, Unbekanntes bleibt stehen", () => {
  const r = leseZubehoerMengen([
    { wert: 1800, einheit: "g" },
    { wert: 250, einheit: "ml" },
    { wert: 48.75, einheit: "Stück" },
    { wert: 3, einheit: "Kartusche" },
  ]);
  // 1800 g × 0,001 = 1,8 kg; 250 ml × 0,001 = 0,25 l; ⌈48,75⌉ = 49 Stück.
  assert.deepEqual(
    r.mengen.map((m) => m.einheit),
    ["kg", "l", "stueck"],
  );
  nah(r.mengen[0]!.wert, 1.8);
  nah(r.mengen[1]!.wert, 0.25);
  assert.equal(r.mengen[2]!.wert, 49);
  assert.equal(r.mengen[0]!.umrechnung, "1800 g = 1,8 kg");
  assert.equal(r.mengen[2]!.umrechnung, "48,75 Stück, aufgerundet auf 49 Stück");
  assert.deepEqual(r.nichtLesbar, ["Kartusche"]);
});

test("Zubehör mit zugeordnetem Material: Menge in der Preiseinheit, Preis, Kosten – von Hand nachgerechnet", () => {
  const posten = berechneZubehoer([schicht()]);
  const zk = berechneZubehoerKosten(posten, material, new Set(["t-platte"]));
  // Elf Zubehöre haben eine Zuordnung; "Testleim ohne Zuordnung" bleibt außen vor.
  assert.equal(zk.zeilen.length, 11);
  const z = (name: string) => zk.zeilen.find((x) => x.zubehoerName === name)!;
  assert.equal(z("Testleim ohne Zuordnung"), undefined);

  // Kleber: 0,3 kg/m² × 12 m² = 3,6 kg; 3,6 kg × 4 €/kg = 14,40 €.
  const kleber = z("Testkleber");
  assert.equal(kleber.status, "ok");
  assert.equal(kleber.einheit, "kg");
  nah(kleber.menge, 3.6);
  nah(kleber.kosten, 14.4);
  assert.equal(kleber.name, "Testkleber Material");
  assert.equal(kleber.kennzeichnung, "Zubehör aus Verlegeregel Testhersteller Testplatte (Boden): Testkleber");
  assert.equal(kleber.auchAlsSchicht, false);

  // Grundierung: 150 g/m² × 12 m² = 1800 g = 1,8 kg; 1,8 kg × 20 €/kg = 36,00 €.
  const grund = z("Testgrundierung");
  nah(grund.menge, 1.8);
  nah(grund.kosten, 36);
  assert.ok(zubehoerKostenHinweise(grund).includes("1800 g = 1,8 kg"));

  // Schraube: 4 Stück je Platte × 25 Platten = 100 Stück; 100 × 0,10 € = 10,00 €.
  const schraube = z("Testschraube");
  assert.equal(schraube.einheit, "stueck");
  assert.equal(schraube.menge, 100);
  nah(schraube.kosten, 10);

  // Randstreifen: Umfang 14 m, ⌈14 / 2⌉ = 7 Stück; Preis je m → 14 m × 1,50 € = 21,00 €.
  const rand = z("Testrandstreifen");
  assert.equal(rand.einheit, "m");
  nah(rand.menge, 14);
  nah(rand.kosten, 21);
  assert.deepEqual(
    rand.mengen.map((m) => [m.einheit, m.wert]),
    [
      ["stueck", 7],
      ["m", 14],
    ],
  );

  // Dübel: 2,5 Stück/m² × 12 m² = 30 Stück; 30 × 0,50 € = 15,00 €.
  nah(z("Testdübel").kosten, 15);

  // Folie: 1,1 m²/m² × 12 m² = 13,2 m²; 13,2 × 10 €/m² = 132,00 €. Dasselbe Material ist auch Schicht.
  const folie = z("Testfolie");
  nah(folie.menge, 13.2);
  nah(folie.kosten, 132);
  assert.equal(folie.auchAlsSchicht, true);
  assert.ok(zubehoerKostenHinweise(folie).some((h) => h.includes("auch als Schicht")));

  // Ohne Preis: Menge steht da (0,1 l/m² × 12 m² = 1,2 l), keine Kosten.
  const oel = z("Testöl");
  assert.equal(oel.status, "kein-preis");
  assert.equal(oel.statusText, "kein Preis");
  assert.equal(oel.einheit, "l");
  nah(oel.menge, 1.2);
  assert.equal(oel.kosten, null);

  // Preis je Sack, Zubehör in kg (2 kg/m² × 12 m² = 24 kg): keine Umrechnung.
  const spachtel = z("Testspachtel");
  assert.equal(spachtel.status, "einheit-passt-nicht");
  assert.equal(spachtel.statusText, "Einheit passt nicht (€/Sack) – das Zubehör ist in kg gerechnet, keine Umrechnung");
  nah(spachtel.menge, 24);
  assert.equal(spachtel.kosten, null);

  // Preiseinheit nicht auswertbar.
  assert.equal(z("Testband").statusText, "Einheit passt nicht (€/Rolle)");

  // Nicht berechenbar (nur ein Abstand): Grund wird genannt, keine Menge, keine Kosten.
  const klammer = z("Testklammer");
  assert.equal(klammer.status, "menge-fehlt");
  assert.equal(klammer.statusText, "nicht gerechnet – kein Verbrauch angegeben – nur ein Abstand; die Länge der Befestigungslinien ist nicht bekannt");
  assert.equal(klammer.menge, null);

  // Zugeordnetes Material fehlt in der Bibliothek: kein Preis; Einheit "Kartusche" ist keine Mengeneinheit.
  const kitt = z("Testkitt");
  assert.equal(kitt.bekannt, false);
  assert.equal(kitt.name, "t-fehlt");
  assert.equal(kitt.status, "kein-preis");
  assert.deepEqual(kitt.nichtLesbar, ["Kartusche"]);
  assert.equal(kitt.menge, null);

  // Summe: 14,40 + 36,00 + 10,00 + 21,00 + 15,00 + 132,00 = 228,40 €.
  nah(zk.summe, 228.4);
  assert.equal(zk.mitKosten, 6);
  assert.equal(zk.ohneKosten, 5);
  assert.equal(zk.keinPreis, 2);
  assert.equal(zk.einheitPasstNicht, 2);
  assert.equal(zk.mengeFehlt, 1);
});

test("Mehrere Flächen: Stück erst in der Summe aufgerundet; teils gerechnet zählt nur der gerechnete Teil", () => {
  const zk = berechneZubehoerKosten(berechneZubehoer([schicht(), schicht(RAUM_B)]), material);
  const z = (name: string) => zk.zeilen.find((x) => x.zubehoerName === name)!;

  // Dübel: 2,5 × 12 + 2,5 × 7,5 = 30 + 18,75 = 48,75 → 49 Stück; 49 × 0,50 € = 24,50 €.
  const duebel = z("Testdübel");
  assert.equal(duebel.menge, 49);
  nah(duebel.kosten, 24.5);
  assert.equal(duebel.teils, false);
  assert.deepEqual(duebel.flaechen, ["Raum A · Boden", "Raum B · Boden"]);

  // Kleber: 0,3 × (12 + 7,5) = 5,85 kg; × 4 € = 23,40 €.
  nah(z("Testkleber").kosten, 23.4);

  // Schraube: nur Raum A hat einen Plan → 100 Stück = 10,00 €, als "teils" gekennzeichnet.
  const schraube = z("Testschraube");
  assert.equal(schraube.teils, true);
  assert.equal(schraube.menge, 100);
  nah(schraube.kosten, 10);
  assert.deepEqual(schraube.nichtBerechnet, [{ flaeche: "Raum B · Boden", grund: "Verbrauch je Platte: ohne Verlegeplan gibt es keine Plattenzahl" }]);
  assert.ok(zubehoerKostenHinweise(schraube).some((h) => h.startsWith("nur ein Teil der Flächen gerechnet")));
});

test("Keine Doppelzählung: Leisten des Verlegeplans sind genau eine Zubehör-Zeile, auch wenn ihr Material als Schicht vorkommt", () => {
  const regel: Verlegeregel = {
    id: "vr-leiste",
    material_ids: ["t-platte"],
    produkt: "Testplatte L",
    hersteller: "Testhersteller",
    anwendung: "boden",
    zubehoer: [{ name: "Testleiste", art: "leiste", laenge_mm: 2000, material_id: "t-rand" }],
    hinweise: [],
    belege: [],
  };
  const plan = { verfahren: "system" as const, platten_stueck: 25, leisten: { stueck: 12, laenge_m: 21.5, lieferlaenge_mm: 2000 } };
  // Eigene Position. 21,5 m verlegt × 1,50 €/m = 32,25 €.
  const posten = berechneZubehoer([schicht({ regel, plan })]);
  const neu = berechneZubehoerKosten(posten, material);
  assert.equal(neu.zeilen.length, 1);
  nah(neu.zeilen[0]!.kosten, 32.25);
  nah(neu.summe, 32.25);
  assert.equal(neu.zeilen[0]!.auchAlsSchicht, false);
  // Steht dasselbe Material auch als Schicht in der Materialliste: weiter EINE Zubehör-Zeile mit
  // denselben Kosten, nur gekennzeichnet – die Schicht-Zeile wird nicht dazugezählt.
  const mitSchicht = berechneZubehoerKosten(posten, material, new Set(["t-rand"]));
  assert.equal(mitSchicht.zeilen.length, 1);
  nah(mitSchicht.summe, 32.25);
  assert.equal(mitSchicht.zeilen[0]!.auchAlsSchicht, true);
  // Ohne Zuordnung nirgends.
  const ohne = berechneZubehoer([schicht({ regel: { ...regel, zubehoer: [{ name: "Testleiste", art: "leiste" }] }, plan })]);
  assert.deepEqual(berechneZubehoerKosten(ohne, material).zeilen, []);
});

test("Gesamtsumme und Export: Zubehör-Positionen als eigene, gekennzeichnete Zeilen; Summe enthält beide", () => {
  // Schicht: Testplatte (als Bahn geführt) 12 m² × 10 €/m² = 120,00 €.
  const mengen = berechneMengen([{ id: "f1", raumName: "Raum A", name: "Boden", art: "boden", netto_m2: 12, aufbau: [{ materialId: "t-platte", dicke_mm: 10 }] }], material);
  const k = berechneKosten(mengen, material);
  nah(k.summe, 120);
  const posten = berechneZubehoer([schicht()]);
  const zk = berechneZubehoerKosten(posten, material, new Set(k.zeilen.map((x) => x.materialId)));
  const g = gesamtKosten(k, zk);
  // 120,00 + 228,40 = 348,40 €.
  nah(g.summe, 348.4);
  nah(g.summeSchichten, 120);
  nah(g.summeZubehoer, 228.4);
  assert.equal(g.mitKosten, 7);
  assert.equal(g.ohneKosten, 5);
  assert.deepEqual(gesamtKosten(k), { summe: 120, summeSchichten: 120, summeZubehoer: 0, zeilen: 1, mitKosten: 1, ohneKosten: 0, keinPreis: 0, einheitPasstNicht: 0, mengeFehlt: 0 });

  const csv = materiallisteCsv(k, zk).split("\r\n");
  const kleber = csv.find((x) => x.startsWith("Testkleber Material;"))!;
  assert.ok(
    kleber.startsWith("Testkleber Material;Zubehör;Raum A · Boden;;;;;3,60;kg;Zubehör aus Verlegeregel Testhersteller Testplatte (Boden): Testkleber;4,00;€/kg;14,40;;"),
    kleber,
  );
  // Dasselbe Material als Schicht und als Zubehör: zwei getrennte Zeilen.
  assert.equal(csv.filter((x) => x.startsWith("Testplatte;")).length, 2);
  assert.ok(csv.find((x) => x.startsWith("Testplatte;Zubehör;"))!.includes("Zubehör aus Verlegeregel Testhersteller Testplatte (Boden): Testfolie"));
  assert.ok(csv.find((x) => x.startsWith("Testmaterial ohne Preis;"))!.includes(";1,20;l;"));
  assert.ok(csv.find((x) => x.startsWith("Testmaterial ohne Preis;"))!.includes(";kein Preis;"));
  assert.ok(csv.includes("Summe (nur Zeilen mit Kosten);;;;;;;;;;;;348,40;;"));
  assert.ok(csv.includes("davon Schichten der Aufbauten;;;;;;;;;;;;120,00;;"));
  assert.ok(csv.includes("davon Zubehör aus Verlegeregeln;;;;;;;;;;;;228,40;;"));
  assert.ok(csv.includes("Zeilen ohne Kosten;;;;;;;;;;;;5;;"));
  // Ohne Zubehör-Positionen bleibt die Liste wie bisher.
  assert.equal(materiallisteCsv(k, berechneZubehoerKosten([], material)), materiallisteCsv(k));
  assert.ok(!materiallisteCsv(k).includes("davon "));

  const j = materiallisteJson(k, "2000-01-01T00:00:00.000Z", zk);
  nah(j.summe_eur, 348.4);
  nah(j.summeSchichten_eur, 120);
  nah(j.summeZubehoer_eur, 228.4);
  assert.equal(j.zeilen.length, 1);
  assert.equal(j.zubehoerPositionen.length, 11);
  nah(j.zubehoerPositionen.find((x) => x.zubehoerName === "Testkleber")!.kosten_eur, 14.4);
  assert.deepEqual(materiallisteJson(k, "2000-01-01T00:00:00.000Z").zubehoerPositionen, []);
  assert.equal(materiallisteJson(k, "2000-01-01T00:00:00.000Z").summe_eur, 120);

  // Zubehör-Block: Spalte "Kosten" sagt, wo das Zubehör zählt.
  const block = zubehoerCsvBlock(summiereZubehoer(posten), new Set(zk.zeilen.map((x) => x.schluessel))).split("\r\n");
  assert.ok(block.find((x) => x.startsWith("Testkleber;"))!.endsWith(";als Zubehör-Zeile in der Materialliste"));
  assert.ok(block.find((x) => x.startsWith("Testleim ohne Zuordnung;"))!.endsWith(";nicht in den Kosten"));
});

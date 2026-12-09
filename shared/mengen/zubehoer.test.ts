import assert from "node:assert/strict";
import { test } from "node:test";
import type { Verlegeregel } from "../verlegeregeln.ts";
import {
  berechneZubehoer,
  leseVerbrauchEinheit,
  summiereZubehoer,
  zubehoerCsvBlock,
  zubehoerGruende,
  zubehoerMengeText,
  zubehoerZeilen,
  type ZubehoerSchicht,
} from "./zubehoer.ts";

// Alle Angaben sind künstliche Testwerte ohne fachliche Bedeutung (Hersteller "Testhersteller").

const nah = (a: number | null | undefined, b: number, eps = 1e-9): void => {
  assert.ok(a != null && Math.abs(a - b) <= eps, `${a} ≠ ${b}`);
};

const REGEL: Verlegeregel = {
  id: "vr-test",
  material_ids: ["t-platte"],
  produkt: "Testplatte",
  hersteller: "Testhersteller",
  anwendung: "boden",
  zubehoer: [
    /* 0 */ { name: "Testleiste", art: "leiste", querschnitt_mm: [50, 30], laenge_mm: 2000 },
    /* 1 */ { name: "Testkleber", art: "kleber", verbrauch: { wert: 0.3, einheit: "kg/m² (0,2–0,3)" } },
    /* 2 */ { name: "Testschraube", art: "schraube", achsabstand_mm: 150, verbrauch: { wert: 4, einheit: "Stück je Platte" } },
    /* 3 */ { name: "Testrandstreifen", art: "randstreifen", laenge_mm: 2000 },
    /* 4 */ { name: "Testfugenmasse", art: "dichtstoff", verbrauch: { wert: 20, einheit: "ml/m Fuge" } },
    /* 5 */ { name: "Testklammer", art: "klammer", achsabstand_mm: 100 },
    /* 6 */ { name: "Testgrundierung", art: "grundierung", verbrauch: { wert: 150, einheit: "g/m²" } },
    /* 7 */ { name: "Testband", art: "band", verbrauch: { wert: 1, einheit: "Rolle/Raum" } },
    /* 8 */ { name: "Testöl", art: "oel", verbrauch: { wert: null, einheit: "l/m²" } },
    /* 9 */ { name: "Testleim", art: "leim", verbrauch: { wert: 10, einheit: "ml/m Leiste" } },
  ],
  hinweise: [],
  belege: [
    { felder: ["deckmass"], url: "https://example.invalid/a", titel: "Testbeleg A" },
    { felder: ["zubehoer[1].verbrauch"], url: "https://example.invalid/b", titel: "Testbeleg B" },
  ],
  unsicher: "Testvermerk: Angaben nicht geprüft",
};

/** Fläche 4 × 3 m: Netto 12 m², Umfang 14 m. Plan: 25 Platten, 12 Leisten zu 2000 mm, 21,5 m verlegt. */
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
  plan: { verfahren: "system", platten_stueck: 25, leisten: { stueck: 12, laenge_m: 21.5, lieferlaenge_mm: 2000 } },
  ...teil,
});

test("Einheit des Verbrauchs: Bezug m², laufender Meter, Platte/Stück; Spannen und Unbekanntes", () => {
  assert.deepEqual(leseVerbrauchEinheit("g/m²"), { menge: "g", bezug: "m2", bezugZusatz: "", jeStueck: false, spanne: null });
  assert.deepEqual(leseVerbrauchEinheit("kg/m² (0,2–0,3)"), { menge: "kg", bezug: "m2", bezugZusatz: "", jeStueck: false, spanne: "0,2–0,3" });
  assert.deepEqual(leseVerbrauchEinheit("Stk./m2"), { menge: "Stück", bezug: "m2", bezugZusatz: "", jeStueck: false, spanne: null });
  assert.equal(leseVerbrauchEinheit("l/qm")?.bezug, "m2");
  assert.equal(leseVerbrauchEinheit("kg pro m² Fläche")?.bezug, "m2");
  assert.deepEqual(leseVerbrauchEinheit("ml/m"), { menge: "ml", bezug: "m", bezugZusatz: "", jeStueck: false, spanne: null });
  assert.deepEqual(leseVerbrauchEinheit("ml/lfd. m Fuge"), { menge: "ml", bezug: "m", bezugZusatz: "fuge", jeStueck: false, spanne: null });
  assert.equal(leseVerbrauchEinheit("Stück/lfm")?.bezug, "m");
  assert.deepEqual(leseVerbrauchEinheit("Stück je Platte"), { menge: "Stück", bezug: "platte", bezugZusatz: "", jeStueck: false, spanne: null });
  assert.deepEqual(leseVerbrauchEinheit("ml/Stück"), { menge: "ml", bezug: "platte", bezugZusatz: "", jeStueck: true, spanne: null });
  // Unbekannte Mengeneinheit wird übernommen, nur der Bezug muss erkannt sein.
  assert.equal(leseVerbrauchEinheit("Kartuschen/m²")?.menge, "Kartuschen");
  // Nicht auswertbar: kein Bezug, unbekannter Bezug, zweiter Bezug, Zahl im Bezug, kein Text.
  for (const t of ["kg", "Rolle/Raum", "kg/m²/mm", "kg/m³", "kg/mm", "1 Kartusche/10 m²", "kg/m² und mm", "", null, 5]) {
    assert.equal(leseVerbrauchEinheit(t), null, String(t));
  }
});

test("Zubehör einer Fläche mit Verlegeplan: Rechenwege von Hand nachgerechnet", () => {
  const p = berechneZubehoer([schicht()]);
  assert.equal(p.length, 10);
  const [leiste, kleber, schraube, rand, fuge, klammer, grund, band, oel, leim] = p;

  // Leiste: aus dem Plan – 12 Stück, 21,5 m.
  assert.deepEqual(leiste!.mengen, [
    { wert: 12, einheit: "Stück" },
    { wert: 21.5, einheit: "m" },
  ]);
  assert.equal(leiste!.rechenweg, "aus dem Verlegeplan: 12 Stück zu 2000 mm (Bestellmenge), verlegte Länge 21,5 m");
  assert.equal(leiste!.inMaterialliste, false);

  // Kleber: 0,3 kg/m² × 12 m² = 3,6 kg (oberer Wert der Spanne).
  assert.equal(kleber!.mengen.length, 1);
  nah(kleber!.mengen[0]!.wert, 3.6);
  assert.equal(kleber!.mengen[0]!.einheit, "kg");
  assert.equal(kleber!.rechenweg, "0,3 kg je m² (oberer Wert der Spanne 0,2–0,3) × 12 m² Nettofläche = 3,6 kg");
  // Beleg: nur der zweite nennt dieses Zubehör.
  assert.deepEqual(kleber!.belege, [{ nr: 2, titel: "Testbeleg B", url: "https://example.invalid/b" }]);
  assert.deepEqual(leiste!.belege, []);
  assert.equal(kleber!.unsicher, "Testvermerk: Angaben nicht geprüft");
  assert.equal(kleber!.regelTitel, "Testhersteller Testplatte (Boden)");

  // Schraube: 4 Stück je Platte × 25 Platten = 100 Stück.
  assert.deepEqual(schraube!.mengen, [{ wert: 100, einheit: "Stück" }]);
  assert.equal(schraube!.rechenweg, "4 Stück je Platte × 25 Platten laut Verlegeplan = 100 Stück");

  // Randstreifen: Umfang 14 m; ⌈14 / 2⌉ = 7 Stück.
  assert.deepEqual(rand!.mengen, [
    { wert: 7, einheit: "Stück" },
    { wert: 14, einheit: "m" },
  ]);
  assert.equal(rand!.rechenweg, "Umfang der Fläche 14 m (Außenumriss, Öffnungen nicht abgezogen); ⌈14 m / 2 m Länge⌉ = 7 Stück");

  // Je m Fuge: Fugenlänge ist nicht bekannt.
  assert.deepEqual(fuge!.mengen, []);
  assert.equal(fuge!.grund, "Verbrauch je m fuge: die Fugenlänge wird nicht ermittelt");
  // Nur Befestigungsabstand, kein Verbrauch.
  assert.equal(klammer!.grund, "kein Verbrauch angegeben – nur ein Abstand; die Länge der Befestigungslinien ist nicht bekannt");
  // Grundierung: 150 g/m² × 12 = 1800 g (Einheit wird nicht umgerechnet).
  assert.deepEqual(grund!.mengen, [{ wert: 1800, einheit: "g" }]);
  // Unbekannte Einheit, fehlender Wert.
  assert.equal(band!.grund, "Einheit „Rolle/Raum“ nicht auswertbar");
  assert.equal(oel!.grund, "Verbrauch ohne Wert");
  // Je m Leiste: 10 ml × 21,5 m = 215 ml.
  assert.deepEqual(leim!.mengen, [{ wert: 215, einheit: "ml" }]);
});

test("Ohne Verlegeplan: Leisten und Verbrauch je Platte werden nicht gerechnet; Raster rechnet keine Leisten", () => {
  const ohne = berechneZubehoer([schicht({ plan: null })]);
  assert.match(ohne[0]!.grund!, /^kein Verlegeplan für diese Schicht/);
  assert.equal(ohne[2]!.grund, "Verbrauch je Platte: ohne Verlegeplan gibt es keine Plattenzahl");
  assert.equal(ohne[9]!.grund, "Verbrauch je m Leiste: der Verlegeplan liefert keine Leistenlänge");
  // Fläche und Umfang brauchen keinen Plan.
  nah(ohne[1]!.mengen[0]!.wert, 3.6);
  assert.equal(ohne[3]!.mengen[0]!.wert, 7);

  const raster = berechneZubehoer([schicht({ plan: { verfahren: "raster", platten_stueck: 24, leisten: null } })]);
  assert.match(raster[0]!.grund!, /einfaches Raster/);
  assert.deepEqual(raster[2]!.mengen, [{ wert: 96, einheit: "Stück" }]); // 4 × 24

  const ohneLeisten = berechneZubehoer([schicht({ plan: { verfahren: "system", platten_stueck: 25, leisten: null } })]);
  assert.equal(ohneLeisten[0]!.grund, "der Verlegeplan dieser Schicht rechnet ohne Leisten");

  // Fehlende Bezugsgröße: nichts annehmen.
  const ohneUmfang = berechneZubehoer([schicht({ umfang_m: null })]);
  assert.equal(ohneUmfang[3]!.grund, "Umfang der Fläche fehlt");
  const ohneFlaeche = berechneZubehoer([schicht({ netto_m2: 0 })]);
  assert.equal(ohneFlaeche[1]!.grund, "Nettofläche der Schicht fehlt");
});

test("Randstreifen: laufende Meter über die Art, ohne Länge nur m; zweite Leiste; Zuordnung zu einem Material", () => {
  const regel: Verlegeregel = {
    id: "vr-test-2",
    material_ids: ["t-platte"],
    produkt: "Testplatte B",
    hersteller: "Testhersteller",
    anwendung: null,
    zubehoer: [
      { name: "Testrandstreifen ohne Länge", art: "Randstreifen" },
      { name: "Testrandband", art: "randstreifen", verbrauch: { wert: 1.05, einheit: "m/m" } },
      { name: "Testleiste 1", art: "leiste", material_id: "t-leiste" },
      { name: "Testleiste 2", art: "leiste" },
      { name: "Testnagel", art: "nagel", verbrauch: { wert: 8, einheit: "Stück/m" } },
      "Testzubehör als Text",
    ] as Verlegeregel["zubehoer"],
    hinweise: [],
    belege: [{ felder: ["zubehoer"], titel: "Testbeleg C" }],
  };
  const p = berechneZubehoer([schicht({ regel, leistenInMaterialliste: true })]);
  assert.equal(p.length, 5); // der reine Text ist kein Objekt und wird übergangen
  assert.deepEqual(p[0]!.mengen, [{ wert: 14, einheit: "m" }]);
  // 1,05 m je m Rand × 14 m = 14,7 m
  nah(p[1]!.mengen[0]!.wert, 14.7);
  assert.equal(p[1]!.rechenweg, "1,05 m je m Rand × 14 m Umfang der Fläche = 14,7 m");
  // Erste Leiste: aus dem Plan, dem Material zugeordnet → zählt in der Materialliste, hier nur gezeigt.
  assert.equal(p[2]!.zugeordnetesMaterialId, "t-leiste");
  assert.equal(p[2]!.inMaterialliste, true);
  assert.equal(p[3]!.grund, "der Verlegeplan rechnet nur die erste Leiste des Regelsatzes");
  assert.equal(p[3]!.inMaterialliste, false);
  // Stück je laufendem Meter ohne erkennbaren Bezug: nicht berechnet.
  assert.equal(p[4]!.grund, "Verbrauch je laufendem Meter („Stück/m“): nicht eindeutig, worauf sich die Länge bezieht");
  // Beleg für das ganze Zubehör gilt für jedes; Anwendung fehlt.
  assert.deepEqual(p[0]!.belege, [{ nr: 1, titel: "Testbeleg C", url: null }]);
  assert.equal(p[0]!.regelTitel, "Testhersteller Testplatte B (Anwendung nicht angegeben)");
  assert.equal(p[0]!.unsicher, null);
});

test("Summe je Zubehör über mehrere Flächen; teils berechnet; Texte und CSV", () => {
  // Raum A: 12 m², Umfang 14 m, Plan (25 Platten, 12 Leisten / 21,5 m).
  // Raum B: 7,5 m², Umfang 11 m, ohne Plan.
  const zeilen = summiereZubehoer(
    berechneZubehoer([schicht(), schicht({ flaecheId: "g|r2|boden", raumName: "Raum B", netto_m2: 7.5, umfang_m: 11, plan: null })]),
  );
  assert.equal(zeilen.length, 10);
  const z = (name: string) => zeilen.find((x) => x.name === name)!;

  // Kleber: 0,3 × 12 + 0,3 × 7,5 = 3,6 + 2,25 = 5,85 kg.
  const kleber = z("Testkleber");
  assert.equal(kleber.status, "berechnet");
  nah(kleber.mengen[0]!.wert, 5.85);
  assert.equal(zubehoerMengeText(kleber.mengen[0]!), "5,85 kg");
  assert.deepEqual(kleber.flaechen, ["Raum A · Boden", "Raum B · Boden"]);
  assert.deepEqual(kleber.materialien, ["Testplatte"]);
  assert.equal(kleber.herkunft, "Regelsatz Testhersteller Testplatte (Boden), Beleg 2: Testbeleg B");
  assert.equal(kleber.rechenwege.length, 2);

  // Randstreifen: 7 + ⌈11 / 2⌉ = 7 + 6 = 13 Stück; 14 + 11 = 25 m.
  assert.deepEqual(z("Testrandstreifen").mengen, [
    { wert: 13, einheit: "Stück" },
    { wert: 25, einheit: "m" },
  ]);
  assert.equal(z("Testrandstreifen").herkunft, "Regelsatz Testhersteller Testplatte (Boden), ohne Beleg");

  // Schraube: nur Raum A hat einen Plan → teils.
  const schraube = z("Testschraube");
  assert.equal(schraube.status, "teils");
  assert.deepEqual(schraube.mengen, [{ wert: 100, einheit: "Stück" }]);
  assert.deepEqual(zubehoerGruende(schraube), ["Raum B · Boden: Verbrauch je Platte: ohne Verlegeplan gibt es keine Plattenzahl"]);

  // Klammer: nirgends berechnet; gleiche Gründe werden zusammengefasst.
  const klammer = z("Testklammer");
  assert.equal(klammer.status, "nicht berechnet");
  assert.deepEqual(klammer.mengen, []);
  assert.deepEqual(zubehoerGruende(klammer), ["Raum A · Boden, Raum B · Boden: kein Verbrauch angegeben – nur ein Abstand; die Länge der Befestigungslinien ist nicht bekannt"]);

  // Stück werden erst in der Summe aufgerundet: 2,5 Stück/m² × (12 + 7,5) m² = 30 + 18,75 = 48,75 → 49 Stück.
  const stueck = zubehoerZeilen(
    [schicht(), schicht({ flaecheId: "g|r2|boden", raumName: "Raum B", netto_m2: 7.5 })].map((s) => ({
      ...s,
      regel: { ...REGEL, zubehoer: [{ name: "Testdübel", art: "duebel", verbrauch: { wert: 2.5, einheit: "Stück/m²" } }] },
    })),
  );
  nah(stueck[0]!.mengen[0]!.wert, 48.75);
  assert.equal(zubehoerMengeText(stueck[0]!.mengen[0]!), "49 Stück");

  // Verschiedene Regelsätze werden nicht vermischt.
  const zwei = zubehoerZeilen([schicht(), schicht({ flaecheId: "x", regel: { ...REGEL, id: "vr-anders" } })]);
  assert.equal(zwei.length, 20);

  // CSV: Titelzeile, Kopf, je Zubehör und Einheit eine Zeile; nicht Berechnetes mit leerer Menge und Grund.
  const csv = zubehoerCsvBlock(zeilen).split("\r\n");
  assert.equal(csv[0], "Zubehör aus Verlegeregeln (ohne Preise)");
  assert.equal(csv[1], "Zubehör;Art;Material;Flächen;Menge;Einheit;Status;Rechenweg;Herkunft;Unsicher;Kosten");
  const zeileKleber = csv.find((x) => x.startsWith("Testkleber;"))!;
  assert.ok(zeileKleber.startsWith("Testkleber;kleber;Testplatte;Raum A · Boden, Raum B · Boden;5,85;kg;berechnet;"), zeileKleber);
  assert.ok(zeileKleber.endsWith(";Testvermerk: Angaben nicht geprüft;nicht in den Kosten"));
  assert.equal(csv.filter((x) => x.startsWith("Testrandstreifen;")).length, 2); // Stück und m
  assert.ok(csv.find((x) => x.startsWith("Testklammer;"))!.includes(';;;"nicht berechnet – Raum A · Boden, Raum B · Boden: kein Verbrauch angegeben')) // Grund enthält ein Semikolon → in Anführungszeichen;
  assert.ok(csv.find((x) => x.startsWith("Testschraube;"))!.includes(";100;Stück;teils nicht berechnet – Raum B · Boden: "));
});

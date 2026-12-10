import { test } from "node:test";
import assert from "node:assert/strict";
import type { Material } from "../library.ts";
import {
  type MengenFlaeche,
  berechneKosten,
  berechneMengen,
  leseErgiebigkeitEinheit,
  lesePreisEinheit,
  materiallisteCsv,
  materiallisteJson,
  mengeIn,
} from "./index.ts";

// Nur künstliche Testwerte: "Testplatte 60×60", Preise 10 usw.

const nah = (a: number | undefined | null, b: number, tol = 1e-9): void =>
  assert.ok(a != null && Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

function mat(id: string, mehr: Partial<Material>): Material {
  return {
    id,
    name: id,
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
const preis = (wert: number | null, einheit: string | null) => ({ wert, einheit, stand: null, quelle_url: null });
const bib = (...ms: Material[]) => {
  const map = new Map(ms.map((m) => [m.id, m]));
  return (id: string): Material | undefined => map.get(id);
};

const PLATTE = mat("Testplatte 60×60", {
  verlegeart: "platten",
  format: { l_mm: 600, b_mm: 600, dicken_mm: [20] },
  verarbeitung: { verschnitt_prozent: 10 },
  preis: preis(10, "€/m²"),
});
const SCHUETT = mat("Testschüttung", { verlegeart: "schuettung", preis: preis(10, "€/m³") });

const boden = (id: string, raumName: string, netto_m2: number, mehr: Partial<MengenFlaeche> = {}): MengenFlaeche => ({
  id,
  raumName,
  name: "Boden",
  art: "boden",
  netto_m2,
  aufbau: [
    { materialId: SCHUETT.id, dicke_mm: 50 },
    { materialId: PLATTE.id, dicke_mm: 20 },
  ],
  ...mehr,
});

test("Mengen über zwei Räume: Platten überschlägig, teils und ganz aus Verlegeplan", () => {
  const m = bib(PLATTE, SCHUETT);
  // Raum A 7,2 m², Raum B 10 m² → netto 17,2 m²; 10 % Verschnitt → 18,92 m²; Volumen 17,2 · 0,02 = 0,344 m³.
  // Stück überschlägig: 18,92 / 0,36 = 52,56 → 53.
  const A = berechneMengen([boden("a", "Raum A", 7.2), boden("b", "Raum B", 10)], m);
  assert.equal(A.materialien.length, 2);
  nah(A.flaechen_m2, 17.2);
  const p = A.materialien.find((x) => x.materialId === PLATTE.id)!;
  nah(p.netto_m2, 17.2);
  nah(p.brutto_m2, 18.92);
  nah(p.volumen_m3, 0.344);
  assert.deepEqual(p.dicken_mm, [20]);
  assert.equal(p.verschnitt_prozent, 10);
  assert.equal(p.verschnittQuelle, "material");
  assert.equal(p.massgeblich, "stueck");
  const st = mengeIn(p, "stueck")!;
  assert.equal(st.wert, 53);
  assert.equal(st.herkunft, "ueberschlaegig");
  assert.match(st.hinweis!, /überschlägig/);
  assert.deepEqual(
    p.raeume.map((r) => [r.raumName, r.netto_m2]),
    [
      ["Raum A", 7.2],
      ["Raum B", 10],
    ],
  );
  // Verlegeplan nur für Raum A (20 Stück): Rest 10 m² · 1,1 / 0,36 = 30,56 → 31; zusammen 51.
  const B = berechneMengen(
    [boden("a", "Raum A", 7.2, { verlegeErgebnisse: { 1: { art: "platten", platten_stueck: 20 } } }), boden("b", "Raum B", 10)],
    m,
  );
  const stB = mengeIn(B.materialien.find((x) => x.materialId === PLATTE.id)!, "stueck")!;
  assert.equal(stB.wert, 51);
  assert.equal(stB.herkunft, "teils-verlegeplan");
  // Verlegeplan für beide (20 + 30): 50 Stück, ohne Zuschlag.
  const C = berechneMengen(
    [
      boden("a", "Raum A", 7.2, { verlegeErgebnisse: { 1: { art: "platten", platten_stueck: 20 } } }),
      boden("b", "Raum B", 10, { verlegeErgebnisse: { 1: { art: "platten", platten_stueck: 30 } } }),
    ],
    m,
  );
  const stC = mengeIn(C.materialien.find((x) => x.materialId === PLATTE.id)!, "stueck")!;
  assert.equal(stC.wert, 50);
  assert.equal(stC.herkunft, "verlegeplan");
  assert.equal(stC.mitVerschnitt, false);
  // Eingestellter Verschnitt 0 % hat Vorrang: brutto = netto, Stück 17,2 / 0,36 = 47,78 → 48.
  const D = berechneMengen([boden("a", "Raum A", 7.2), boden("b", "Raum B", 10)], m, { verschnitt_prozent: { [PLATTE.id]: 0 } });
  const pD = D.materialien.find((x) => x.materialId === PLATTE.id)!;
  assert.equal(pD.verschnittQuelle, "eingestellt");
  nah(pD.brutto_m2, 17.2);
  assert.equal(mengeIn(pD, "stueck")!.wert, 48);
});

test("Schüttung: m³, Verdichtung nur wenn hinterlegt; kein Verschnitt hinterlegt → 0 % mit Kennzeichen", () => {
  // 17,2 m² · 50 mm = 0,86 m³.
  const A = berechneMengen([boden("a", "Raum A", 7.2), boden("b", "Raum B", 10)], bib(PLATTE, SCHUETT));
  const s = A.materialien.find((x) => x.materialId === SCHUETT.id)!;
  assert.equal(s.massgeblich, "m3");
  assert.equal(s.verschnitt_prozent, 0);
  assert.equal(s.verschnittQuelle, "keine");
  assert.ok(s.hinweise.includes("kein Zuschlag hinterlegt"));
  nah(mengeIn(s, "m3")!.wert, 0.86);
  assert.match(mengeIn(s, "m3")!.hinweis!, /ohne Verdichtungszuschlag/);
  // Mit 20 % Verdichtung: 0,86 · 1,2 = 1,032 m³.
  const verd = { ...SCHUETT, verarbeitung: { verdichtung_prozent: 20 } };
  const B = berechneMengen([boden("a", "Raum A", 7.2), boden("b", "Raum B", 10)], bib(PLATTE, verd));
  nah(mengeIn(B.materialien.find((x) => x.materialId === SCHUETT.id)!, "m3")!.wert, 1.032);
});

test("Fehlende Werte: Menge wird nicht berechnet, Grund genannt", () => {
  const ohneFormat = mat("Testplatte ohne Format", { verlegeart: "platten" });
  const latteOhne = mat("Testlatte ohne Achsabstand", { verlegeart: "lattung" });
  const latte = mat("Testlatte", { verlegeart: "lattung", verarbeitung: { achsabstand_mm: 500 } });
  const stein = mat("Teststein", { verlegeart: "stein", format: { l_mm: 240, b_mm: 115, dicken_mm: [] }, verarbeitung: { fuge_mm: 10 } });
  const steinOhne = mat("Teststein ohne Fuge", { verlegeart: "stein", format: { l_mm: 240, b_mm: 115, dicken_mm: [] } });
  const f = (id: string): MengenFlaeche => ({ id, raumName: "Raum A", name: "Wand", art: "wand", netto_m2: 10, aufbau: [{ materialId: id, dicke_mm: 30 }] });
  const E = berechneMengen(
    [f(ohneFormat.id), f(latteOhne.id), f(latte.id), f(stein.id), f(steinOhne.id), f("gibt-es-nicht"), { ...f("x"), aufbau: null }],
    bib(ohneFormat, latteOhne, latte, stein, steinOhne),
  );
  const von = (id: string) => E.materialien.find((x) => x.materialId === id)!;
  // Platte ohne Format: keine Stückzahl, maßgeblich bleibt m².
  assert.equal(mengeIn(von(ohneFormat.id), "stueck"), null);
  assert.deepEqual(von(ohneFormat.id).nichtBerechnet.find((n) => n.einheit === "stueck"), { einheit: "stueck", grund: "Format fehlt" });
  assert.equal(von(ohneFormat.id).massgeblich, "m2");
  // Lattung: ohne Achsabstand keine Länge; mit 500 mm: 10 m² / 0,5 m = 20 m. Kein m³, kein kg.
  assert.equal(mengeIn(von(latteOhne.id), "m"), null);
  assert.equal(von(latteOhne.id).nichtBerechnet[0]!.grund, "Achsabstand fehlt");
  nah(mengeIn(von(latte.id), "m")!.wert, 20);
  assert.equal(mengeIn(von(latte.id), "m")!.herkunft, "ueberschlaegig");
  assert.equal(mengeIn(von(latte.id), "m3"), null);
  // Stein 240×115 mit Fuge 10: je Stein 0,250 · 0,125 = 0,03125 m² → 10 / 0,03125 = 320 Stück.
  assert.equal(mengeIn(von(stein.id), "stueck")!.wert, 320);
  assert.equal(mengeIn(von(steinOhne.id), "stueck"), null);
  assert.equal(von(steinOhne.id).nichtBerechnet.find((n) => n.einheit === "stueck")!.grund, "Fuge fehlt");
  nah(mengeIn(von(steinOhne.id), "m3")!.wert, 0.3);
  // Unbekanntes Material und Fläche ohne Aufbau.
  assert.equal(von("gibt-es-nicht").bekannt, false);
  assert.deepEqual(E.ohneAufbau, [{ id: "x", raumName: "Raum A", name: "Wand" }]);
  // Lattung aus Verlegeplan: 21 m und 6 Lieferlängen.
  const L = berechneMengen(
    [{ ...f(latteOhne.id), verlegeErgebnisse: { 0: { art: "lattung", laenge_m: 21, lieferlaengen_stueck: 6 } } }],
    bib(latteOhne),
  );
  nah(mengeIn(L.materialien[0]!, "m")!.wert, 21);
  assert.equal(mengeIn(L.materialien[0]!, "m")!.herkunft, "verlegeplan");
  assert.equal(mengeIn(L.materialien[0]!, "stueck")!.wert, 6);
});

test("Ergiebigkeit und Gewicht", () => {
  const masse = mat("Testmasse", { verlegeart: "masse", ergiebigkeit: { wert: 2, einheit: "kg/m²/mm" } });
  const farbe = mat("Testfarbe", { verlegeart: "anstrich", ergiebigkeit: { wert: 8, einheit: "m²/l" } });
  const dicht = mat("Testmasse mit Rohdichte", { verlegeart: "masse", rohdichte_kg_m3: 1000 });
  const bereich = mat("Testmasse mit Bereich", { verlegeart: "masse", rohdichte_min_kg_m3: 800, rohdichte_max_kg_m3: 1200 });
  const ergBereich = mat("Testfarbe mit Bereich", { verlegeart: "anstrich", ergiebigkeit: { wert: null, einheit: "m²/l", min: 6, max: 10 } });
  const f = (id: string, dicke_mm: number): MengenFlaeche => ({ id, raumName: "Raum A", name: "Wand", art: "wand", netto_m2: 10, aufbau: [{ materialId: id, dicke_mm }] });
  const E = berechneMengen([f(masse.id, 10), f(farbe.id, 1), f(dicht.id, 50), f(bereich.id, 50), f(ergBereich.id, 1)], bib(masse, farbe, dicht, bereich, ergBereich));
  const von = (id: string) => E.materialien.find((x) => x.materialId === id)!;
  // 2 kg/m²/mm · 10 m² · 10 mm = 200 kg; m³ = 0,1.
  nah(mengeIn(von(masse.id), "kg")!.wert, 200);
  assert.equal(mengeIn(von(masse.id), "kg")!.herkunft, "ergiebigkeit");
  assert.equal(von(masse.id).massgeblich, "kg");
  nah(mengeIn(von(masse.id), "m3")!.wert, 0.1);
  // 10 m² / 8 m²/l = 1,25 l.
  nah(mengeIn(von(farbe.id), "l")!.wert, 1.25);
  // Rohdichte 1000 · 10 m² · 0,05 m = 500 kg.
  nah(mengeIn(von(dicht.id), "kg")!.wert, 500);
  assert.equal(mengeIn(von(dicht.id), "kg")!.herkunft, "rohdichte");
  // Nur Bereich: KEIN Wert.
  assert.equal(mengeIn(von(bereich.id), "kg"), null);
  assert.match(von(bereich.id).nichtBerechnet.find((n) => n.einheit === "kg")!.grund, /Bereich, bitte Wert wählen/);
  assert.equal(mengeIn(von(ergBereich.id), "l"), null);
  assert.match(von(ergBereich.id).nichtBerechnet.find((n) => n.einheit === "l")!.grund, /Bereich, bitte Wert wählen/);
});

test("Einheiten tolerant lesen", () => {
  for (const [text, einheit] of [
    ["€/m²", "m2"],
    ["EUR/m2", "m2"],
    ["€/qm", "m2"],
    ["€/m³", "m3"],
    ["€/m", "m"],
    ["€/lfm", "m"],
    ["€/Stück", "stueck"],
    ["€/Stk", "stueck"],
    ["€/Stk.", "stueck"],
    ["€/kg", "kg"],
    ["€/l", "l"],
    ["€/Sack", "sack"],
    ["Euro je m²", "m2"],
    ["€ / m²", "m2"],
  ] as const) {
    assert.equal(lesePreisEinheit(text)?.einheit, einheit, text);
  }
  assert.deepEqual(lesePreisEinheit("€/t"), { einheit: "kg", faktor: 1000 });
  assert.equal(lesePreisEinheit("€/Rolle"), null);
  assert.equal(lesePreisEinheit(null), null);
  assert.deepEqual(leseErgiebigkeitEinheit("kg/m²"), { art: "je-m2", einheit: "kg", faktor: 1 });
  assert.deepEqual(leseErgiebigkeitEinheit("kg/m²/mm"), { art: "je-m2-mm", einheit: "kg", faktor: 1 });
  assert.deepEqual(leseErgiebigkeitEinheit("m²/l"), { art: "m2-je", einheit: "l", faktor: 1 });
  assert.equal(leseErgiebigkeitEinheit("Eimer/Raum"), null);
});

test("Kosten: passende, fehlende und unpassende Einheit; Bereich ohne Einzelwert; Summe und Zähler", () => {
  const ms = [
    PLATTE, // €/m² → 18,92 m² · 10 = 189,20
    SCHUETT, // €/m³ → 0,86 m³ · 10 = 8,60
    mat("T1 Stückpreis", { verlegeart: "platten", format: { l_mm: 600, b_mm: 600, dicken_mm: [] }, preis: preis(10, "€/Stk") }), // 10 m² / 0,36 = 27,8 → 28 Stück → 280
    mat("T2 ohne Preis", { verlegeart: "bahn" }),
    mat("T3 Preis ohne Wert", { verlegeart: "bahn", preis: preis(null, "€/m²") }),
    mat("T4 Rolle", { verlegeart: "bahn", preis: preis(10, "€/Rolle") }),
    mat("T5 Platte je Meter", { verlegeart: "platten", preis: preis(10, "€/m") }),
    mat("T6 Stückpreis ohne Format", { verlegeart: "platten", preis: preis(10, "€/Stück") }),
    mat("T7 kg mit Rohdichte", { verlegeart: "masse", rohdichte_kg_m3: 1000, preis: preis(10, "€/kg") }), // 10 m² · 0,05 m · 1000 = 500 kg → 5000
    mat("T8 kg nur Bereich", { verlegeart: "masse", rohdichte_min_kg_m3: 800, rohdichte_max_kg_m3: 1200, preis: preis(10, "€/kg") }),
    mat("T9 Tonnenpreis", { verlegeart: "masse", rohdichte_kg_m3: 1000, preis: preis(10, "€/t") }), // 500 kg = 0,5 t → 5
  ];
  const m = bib(...ms);
  const einzel = (id: string): MengenFlaeche => ({ id, raumName: "Raum B", name: "Boden", art: "boden", netto_m2: 10, aufbau: [{ materialId: id, dicke_mm: 50 }] });
  const mengen = berechneMengen([boden("a", "Raum A", 7.2), boden("b", "Raum B", 10), ...ms.slice(2).map((x) => einzel(x.id))], m);
  const k = berechneKosten(mengen, m);
  const z = (id: string) => k.zeilen.find((x) => x.materialId === id)!;
  nah(z(PLATTE.id).kosten, 189.2);
  assert.equal(z(PLATTE.id).einheit, "m2");
  nah(z(PLATTE.id).menge, 18.92);
  nah(z(SCHUETT.id).kosten, 8.6);
  nah(z("T1 Stückpreis").kosten, 280);
  assert.equal(z("T2 ohne Preis").status, "kein-preis");
  assert.equal(z("T2 ohne Preis").statusText, "kein Preis");
  assert.equal(z("T2 ohne Preis").kosten, null);
  assert.equal(z("T3 Preis ohne Wert").status, "kein-preis");
  assert.equal(z("T4 Rolle").status, "einheit-passt-nicht");
  assert.equal(z("T4 Rolle").statusText, "Einheit passt nicht (€/Rolle)");
  assert.equal(z("T5 Platte je Meter").statusText, "Einheit passt nicht (€/m)");
  assert.equal(z("T6 Stückpreis ohne Format").status, "menge-fehlt");
  assert.match(z("T6 Stückpreis ohne Format").statusText, /Format fehlt/);
  nah(z("T7 kg mit Rohdichte").kosten, 5000);
  assert.equal(z("T8 kg nur Bereich").status, "menge-fehlt");
  assert.equal(z("T8 kg nur Bereich").kosten, null);
  assert.match(z("T8 kg nur Bereich").statusText, /Bereich, bitte Wert wählen/);
  nah(z("T9 Tonnenpreis").kosten, 5);
  // Summe: 189,20 + 8,60 + 280 + 5000 + 5 = 5482,80; 5 Zeilen mit, 6 ohne Kosten (2 kein Preis, 2 Einheit, 2 Menge fehlt).
  nah(k.summe, 5482.8, 1e-6);
  assert.equal(k.mitKosten, 5);
  assert.equal(k.ohneKosten, 6);
  assert.equal(k.keinPreis, 2);
  assert.equal(k.einheitPasstNicht, 2);
  assert.equal(k.mengeFehlt, 2);
});

test("CSV-Format: BOM, Semikolon, Dezimalkomma, Anführungszeichen; JSON", () => {
  const frech = mat('Testplatte; "groß"', { verlegeart: "platten", format: { l_mm: 600, b_mm: 600, dicken_mm: [] }, preis: preis(10, "€/m²") });
  const m = bib(PLATTE, SCHUETT, frech);
  const mengen = berechneMengen(
    [boden("a", "Raum A", 7.2), boden("b", "Raum B", 10), { id: "c", raumName: "Raum B", name: "Wand", art: "wand", netto_m2: 1234.5, aufbau: [{ materialId: frech.id, dicke_mm: 10 }] }],
    m,
  );
  const k = berechneKosten(mengen, m);
  const csv = materiallisteCsv(k);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  const zeilen = csv.slice(1).split("\r\n");
  assert.equal(zeilen[0], "Material;Verlegeart;Räume;Netto m²;Verschnitt %;Brutto m²;Volumen m³;Bedarf;Einheit;Herkunft der Menge;Preis €;Preiseinheit;Kosten €;Status;Hinweise");
  // Kopf + 3 Materialien + Summe + Zähler + leeres Ende.
  assert.equal(zeilen.length, 7);
  assert.equal(zeilen[6], "");
  // Sortiert nach Name: Testplatte 60×60, Testplatte; "groß", Testschüttung.
  // Testplatte: Preis je m² → Bedarf in m²: 18,92; Kosten 189,20.
  // Angepasst: Plattenzeilen tragen in den Hinweisen jetzt das Kennzeichen "ohne Verlegeplan" (Kosten nach Netto-m² mit Zuschlag).
  assert.equal(
    zeilen[1],
    "Testplatte 60×60;Platten oder Dielen;Raum A 7,20 m², Raum B 10,00 m²;17,20;10,0;18,92;0,344;18,92;m²;aus Fläche;10,00;€/m²;189,20;;ohne Verlegeplan: Netto 17,20 m² + 10,0 % Verschnitt = 18,92 m² | kg: Rohdichte fehlt",
  );
  // Name mit Semikolon und Anführungszeichen wird in Anführungszeichen gesetzt, " verdoppelt; kein Tausenderpunkt: 1234,50.
  assert.ok(zeilen[2]!.startsWith('"Testplatte; ""groß""";Platten oder Dielen;Raum B 1234,50 m²;1234,50;0,0;'));
  // Schüttung: 0,86 m³ · 10 = 8,60.
  assert.ok(zeilen[3]!.includes(";0,860;m³;aus Fläche;10,00;€/m³;8,60;"));
  // Summe: 189,20 + 12345,00 + 8,60 = 12542,80.
  assert.equal(zeilen[4], "Summe (nur Zeilen mit Kosten);;;;;;;;;;;;12542,80;;");
  assert.equal(zeilen[5], "Zeilen ohne Kosten;;;;;;;;;;;;0;;");
  for (const z of zeilen.slice(0, 6)) assert.equal(z.replace(/"[^"]*(?:""[^"]*)*"/g, "").split(";").length, 15);

  const json = materiallisteJson(k, "2000-01-01T00:00:00.000Z");
  assert.equal(json.format, "metis-hpt");
  assert.equal(json.art, "materialliste");
  assert.equal(json.zeilen.length, 3);
  nah(json.summe_eur, 12542.8, 1e-6);
  assert.equal(JSON.parse(JSON.stringify(json)).zeilen[0].name, "Testplatte 60×60");
});

test("Platten mit Verlegeplan: Menge und Kosten nach gekauften Platten, Netto daneben", () => {
  // Von Hand: 25 Platten 1,5 × 0,5 m = 25 · 0,75 = 18,75 m²; 18,75 · 24,73 = 463,6875 → 463,69 €. Netto 11,58 m².
  const P = mat("Testplatte 150×50", { verlegeart: "platten", format: { l_mm: 1500, b_mm: 500, dicken_mm: [] }, verarbeitung: { verschnitt_prozent: 10 }, preis: preis(24.73, "€/m²") });
  const fl = (id: string, netto: number, stueck: number | null, platte_mm?: { l_mm: number; b_mm: number }): MengenFlaeche => ({
    id,
    raumName: "Raum " + id,
    name: "Boden",
    art: "boden",
    netto_m2: netto,
    aufbau: [{ materialId: P.id, dicke_mm: 40 }],
    ...(stueck != null ? { verlegeErgebnisse: { 0: { art: "platten" as const, platten_stueck: stueck, ...(platte_mm ? { platte_mm } : {}) } } } : {}),
  });
  const m = bib(P);
  const A = berechneMengen([fl("a", 11.58, 25)], m);
  const a = A.materialien[0]!;
  nah(a.netto_m2, 11.58);
  nah(a.brutto_m2, 12.738); // Netto + 10 % bleibt ausgewiesen, zählt aber nicht mehr
  const m2 = mengeIn(a, "m2")!;
  nah(m2.wert, 18.75);
  assert.equal(m2.herkunft, "verlegeplan");
  assert.equal(m2.mitVerschnitt, false);
  assert.equal(a.plattenKauf?.status, "plan");
  assert.equal(a.plattenKauf?.planStueck, 25);
  nah(a.plattenKauf?.planGekauft_m2, 18.75);
  assert.deepEqual(a.plattenKauf?.platten, [{ stueck: 25, l_mm: 1500, b_mm: 500, quelle: "format" }]);
  assert.equal(a.plattenKauf?.text, "nach Verlegeplan: 25 Platten × 1500 × 500 mm (Liefermaß: Format des Materials) = 18,75 m² gekauft; Netto 11,58 m²");
  // m³: 18,75 · 0,04 = 0,75
  nah(mengeIn(a, "m3")!.wert, 0.75);
  const kA = berechneKosten(A, m).zeilen[0]!;
  nah(kA.menge, 18.75);
  nah(kA.kosten, 463.6875);
  assert.equal(kA.kosten!.toFixed(2), "463,69".replace(",", "."));
  // Das Format des Materials (Liefermaß) geht dem Maß des Plans vor (Deckmaß 1480 × 480 bleibt unbenutzt).
  nah(mengeIn(berechneMengen([fl("a", 11.58, 25, { l_mm: 1480, b_mm: 480 })], m).materialien[0]!, "m2")!.wert, 18.75);

  // Preis je Stück: 25 · 12 = 300.
  const PS = { ...P, preis: preis(12, "€/Stück") };
  nah(berechneKosten(A, bib(PS)).zeilen[0]!.kosten, 300);
  // Preis je m³: 0,75 · 100 = 75. Preis je kg mit Rohdichte 200: 0,75 · 200 = 150 kg · 2 = 300.
  nah(berechneKosten(A, bib({ ...P, preis: preis(100, "€/m³") })).zeilen[0]!.kosten, 75);
  const PK = { ...P, rohdichte_kg_m3: 200, preis: preis(2, "€/kg") };
  nah(berechneKosten(berechneMengen([fl("a", 11.58, 25)], bib(PK)), bib(PK)).zeilen[0]!.kosten, 300);
  // Nicht auswertbare Preiseinheit: keine Kosten, Grund genannt.
  const kR = berechneKosten(A, bib({ ...P, preis: preis(5, "€/Palette") })).zeilen[0]!;
  assert.equal(kR.kosten, null);
  assert.equal(kR.statusText, "Einheit passt nicht (€/Palette)");

  // Gemischt: Fläche a mit Plan (25 Platten = 18,75 m²), Fläche b ohne Plan (Netto 4 m² + 10 % = 4,4 m²) → 23,15 m².
  // Kosten 23,15 · 24,73 = 572,4995. Stück: 25 + ⌈4,4 / 0,75⌉ = 25 + 6 = 31.
  const B = berechneMengen([fl("a", 11.58, 25), fl("b", 4, null)], m);
  const b = B.materialien[0]!;
  nah(b.netto_m2, 15.58);
  nah(mengeIn(b, "m2")!.wert, 23.15);
  assert.equal(mengeIn(b, "m2")!.herkunft, "teils-verlegeplan");
  assert.equal(mengeIn(b, "stueck")!.wert, 31);
  assert.equal(b.plattenKauf?.status, "teils");
  nah(b.plattenKauf?.planNetto_m2, 11.58);
  nah(b.plattenKauf?.ohnePlanNetto_m2, 4);
  assert.match(b.plattenKauf!.text, /18,75 m² gekauft; Netto 11,58 m²; dazu ohne Verlegeplan: Netto 4,00 m² \+ 10,0 % Verschnitt = 4,40 m²$/);
  nah(berechneKosten(B, m).zeilen[0]!.kosten, 572.4995);
  // Zwei Flächen mit Plan: 25 + 8 = 33 Platten = 24,75 m² · 24,73 = 612,0675.
  const C = berechneMengen([fl("a", 11.58, 25), fl("b", 4, 8)], m);
  nah(mengeIn(C.materialien[0]!, "m2")!.wert, 24.75);
  assert.equal(C.materialien[0]!.plattenKauf?.status, "plan");
  nah(berechneKosten(C, m).zeilen[0]!.kosten, 612.0675);

  // Ohne Plan: wie bisher Netto + Zuschlag (11,58 · 1,1 = 12,738 m² · 24,73 = 315,01074), sichtbar gekennzeichnet.
  const D = berechneMengen([fl("a", 11.58, null)], m);
  assert.equal(D.materialien[0]!.plattenKauf?.status, "ohne-plan");
  assert.match(D.materialien[0]!.plattenKauf!.text, /^ohne Verlegeplan: Netto 11,58 m² \+ 10,0 % Verschnitt = 12,74 m²$/);
  nah(berechneKosten(D, m).zeilen[0]!.kosten, 315.01074, 1e-6);

  // Material ohne Format: das Maß des Plans gilt (20 Platten 1,2 × 0,6 m = 14,4 m² · 10 = 144) und wird genannt.
  const O = mat("Testplatte ohne Format", { verlegeart: "platten", preis: preis(10, "€/m²") });
  const flO = (platte_mm?: { l_mm: number; b_mm: number }): MengenFlaeche => ({ ...fl("a", 11.58, 20, platte_mm), aufbau: [{ materialId: O.id, dicke_mm: 40 }] });
  const E = berechneMengen([flO({ l_mm: 1200, b_mm: 600 })], bib(O));
  nah(mengeIn(E.materialien[0]!, "m2")!.wert, 14.4);
  assert.match(E.materialien[0]!.plattenKauf!.text, /20 Platten × 1200 × 600 mm \(Maß des Verlegeplans, kein Format am Material\)/);
  nah(berechneKosten(E, bib(O)).zeilen[0]!.kosten, 144);
  // Weder Format noch Maß des Plans: nichts raten – keine m², keine Kosten, Grund genannt.
  const F = berechneMengen([flO()], bib(O));
  assert.equal(mengeIn(F.materialien[0]!, "m2"), null);
  assert.equal(F.materialien[0]!.plattenKauf?.planGekauft_m2, null);
  const kF = berechneKosten(F, bib(O)).zeilen[0]!;
  assert.equal(kF.kosten, null);
  assert.equal(kF.status, "menge-fehlt");
  assert.match(kF.statusText, /Plattenmaß fehlt/);
  // Andere Verlegearten tragen kein Kennzeichen.
  assert.equal(berechneMengen([boden("a", "Raum A", 7.2)], bib(PLATTE, SCHUETT)).materialien.find((x) => x.materialId === SCHUETT.id)!.plattenKauf, undefined);
});

test("Verschnitt-Vorgabe aus den Einstellungen: nur ohne eigenen Wert, getrennt nach Platten und übrigem Material", () => {
  const flaechen = [boden("a", "Raum A", 7.2), boden("b", "Raum B", 10)];
  const ohne = { ...PLATTE, verarbeitung: {} };
  const vorgabe = { platten: 5, uebrige: 3 };
  // Platte ohne eigenen Wert → Vorgabe für Platten; Schüttung → Vorgabe für übriges Material.
  const A = berechneMengen(flaechen, bib(ohne, SCHUETT), { verschnitt_vorgabe: vorgabe });
  const p = A.materialien.find((x) => x.materialId === PLATTE.id)!;
  const s = A.materialien.find((x) => x.materialId === SCHUETT.id)!;
  assert.equal(p.verschnitt_prozent, 5);
  assert.equal(p.verschnittQuelle, "vorgabe");
  nah(p.brutto_m2, 17.2 * 1.05);
  assert.equal(s.verschnitt_prozent, 3);
  assert.equal(s.verschnittQuelle, "vorgabe");
  assert.ok(!s.hinweise.includes("kein Zuschlag hinterlegt"));
  // Wert des Materials (10 %) geht vor; eingestellter Wert geht vor beiden.
  const B = berechneMengen(flaechen, bib(PLATTE, SCHUETT), { verschnitt_vorgabe: vorgabe, verschnitt_prozent: { [SCHUETT.id]: 0 } });
  assert.equal(B.materialien.find((x) => x.materialId === PLATTE.id)!.verschnittQuelle, "material");
  assert.equal(B.materialien.find((x) => x.materialId === PLATTE.id)!.verschnitt_prozent, 10);
  assert.equal(B.materialien.find((x) => x.materialId === SCHUETT.id)!.verschnittQuelle, "eingestellt");
  // Vorgabe leer (null) → wie bisher 0 % mit Kennzeichen.
  const C = berechneMengen(flaechen, bib(ohne, SCHUETT), { verschnitt_vorgabe: { platten: null, uebrige: 3 } });
  assert.equal(C.materialien.find((x) => x.materialId === PLATTE.id)!.verschnittQuelle, "keine");
  assert.equal(C.materialien.find((x) => x.materialId === PLATTE.id)!.verschnitt_prozent, 0);
});

test("Währung: Preiseinheit mit anderem Zeichen, Kopfzeile und JSON mit eingestellter Währung", () => {
  for (const text of ["CHF/m²", "chf / m2", "$/m²", "USD/m²", "£/m²", "GBP/m²", "Fr./m²"]) {
    assert.equal(lesePreisEinheit(text)?.einheit, "m2", text);
  }
  const m = bib(PLATTE, SCHUETT);
  const k = berechneKosten(berechneMengen([boden("a", "Raum A", 7.2)], m), m);
  const kopf = materiallisteCsv(k, undefined, "CHF").slice(1).split("\r\n")[0]!;
  assert.ok(kopf.includes(";Preis CHF;Preiseinheit;Kosten CHF;"), kopf);
  assert.ok(materiallisteCsv(k).includes(";Preis €;Preiseinheit;Kosten €;"));
  assert.equal(materiallisteJson(k, "2000-01-01T00:00:00.000Z", undefined, "$").waehrung, "$");
  assert.equal(materiallisteJson(k, "2000-01-01T00:00:00.000Z").waehrung, "€");
});

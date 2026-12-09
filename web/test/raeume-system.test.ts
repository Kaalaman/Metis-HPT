import assert from "node:assert/strict";
import { test } from "node:test";
import type { Aufbau, Material } from "../../shared/library.ts";
import { berechneMengen, mengeIn } from "../../shared/mengen/mengen.ts";
import { einstellungenMitFormat } from "../../shared/verlegeplan/model.ts";
import { zubehoerZeilen } from "../../shared/mengen/zubehoer.ts";
import { gewaehlteRegel, type Verlegeregel } from "../../shared/verlegeregeln.ts";
import { mengenFlaechen, rechneVerlegeplan, zubehoerSchichten, type FlaecheInfo, type RegelVon, type VerlegeplanGespeichert } from "../src/modell/raumdaten.ts";
import { neuerPlattenPlan } from "../src/views/raeume/logik.ts";

const nah = (a: number, b: number, eps = 1e-9): void => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);

/** Künstliche Werte – keine Herstellerangaben. */
function material(teil: Partial<Material> & { id: string; name: string }): Material {
  return {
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
    ...teil,
  };
}

const PLATTE = material({ id: "t-platte", name: "Testplatte", verlegeart: "platten", format: { l_mm: 1000, b_mm: 400, dicken_mm: [] } });
const LEISTE = material({ id: "t-leiste", name: "Testleiste", verlegeart: "lattung" });
const AUFBAU: Aufbau = { id: "t-a", name: "Testaufbau", flaechenart: "boden", schichten: [{ materialId: PLATTE.id, dicke_mm: 40 }], hinweis: null };

const regel = (leisteMaterial: string | null): Verlegeregel => ({
  id: "t-regel",
  material_ids: [PLATTE.id],
  produkt: "Testplatte",
  hersteller: "Testhersteller",
  anwendung: "boden",
  mindestversatz_mm: 200,
  mindestlaenge_reststueck_mm: 200,
  randabstand_mm: 10,
  kante: "Nut und Feder",
  deckmass: { l_mm: 1000, b_mm: 400 },
  zubehoer: [{ name: "Testleiste", art: "leiste", querschnitt_mm: [50, 30], laenge_mm: 2000, abstand_wand_mm: 10, ...(leisteMaterial ? { material_id: leisteMaterial } : {}) }],
  hinweise: [],
  belege: [{ felder: ["mindestversatz_mm", "deckmass", "zubehoer"], url: "https://example.invalid/t", titel: "Testbeleg" }],
});

const rechteck = (b: number, h: number) => [
  { x: 0, y: 0 },
  { x: b, y: 0 },
  { x: b, y: h },
  { x: 0, y: h },
];

const PLAN: VerlegeplanGespeichert = {
  art: "platten",
  materialId: PLATTE.id,
  formatQuelle: "vorschlag",
  einstellungen: einstellungenMitFormat(1000, 400),
  verfahren: "system",
  system: { voreinstellung: null, eigene: { optimieren: false, leistenOptimieren: false } },
};

function flaeche(plan: VerlegeplanGespeichert): FlaecheInfo {
  return {
    id: "g|r|boden",
    raumName: "Testraum",
    name: "Boden",
    art: "boden",
    netto_m2: 3.9864,
    aufbauId: AUFBAU.id,
    polygon: rechteck(302, 132),
    aussparungen: [],
    element: { id: "f1", data: { verlegeplaene: { "0": plan } } },
  } as unknown as FlaecheInfo;
}

test("neuer Plattenplan beginnt im Verfahren system, ohne Voreinstellung und ohne eigene Werte", () => {
  const neu = neuerPlattenPlan(PLATTE).plan;
  assert.equal(neu.art, "platten");
  if (neu.art !== "platten") return;
  assert.equal(neu.verfahren, "system");
  assert.deepEqual(neu.system, { voreinstellung: null, eigene: {} });
  // Die Raster-Einstellungen sind zum Umschalten mit angelegt.
  assert.equal(neu.einstellungen.l_mm, 1000);
});

test("rechneVerlegeplan (system): Werte aus der Verlegeregel, Herkunft und Stücklisten", () => {
  const f = flaeche(PLAN);
  const r = rechneVerlegeplan(f, PLAN, PLATTE, { regel: regel(null), dicke_mm: 40 });
  assert.equal(r.art, "system");
  if (r.art !== "system") return;
  assert.equal(r.grund, null);
  assert.equal(r.vorgaben.herkunft.plattenVersatz_mm, "Hersteller (Beleg)");
  assert.equal(r.vorgaben.herkunft.plattenMindestlaenge_mm, "Hersteller (ohne Beleg)");
  assert.equal(r.vorgaben.herkunft.optimieren, "eigene Eingabe");
  assert.equal(r.vorgaben.herkunft.saegeschnitt_mm, "aus planer.html");
  assert.equal(r.vorgaben.herkunft.leistenStossfuge_mm, "ohne Vorgabe");
  const e = r.verlegung.ergebnis!;
  // Belegbar 3000 × 1300 mm: 3 Plattenreihen je 400 mm, 2 Leistenreihen je 50 mm.
  assert.equal(e.reihenPlatten, 3);
  assert.equal(e.reihenLeisten, 2);
  assert.equal(r.verlegung.platten.length, e.platten.length);
  assert.ok(r.verlegung.leisten.length >= 4);
  assert.ok(e.plattenAnzahl >= 9);
  // Ohne Regel und ohne Voreinstellung: Format des Materials, keine Leisten.
  const ohne = rechneVerlegeplan(f, PLAN, PLATTE);
  assert.equal(ohne.art, "system");
  if (ohne.art !== "system") return;
  assert.equal(ohne.vorgaben.herkunft.plattenlaenge_mm, "Material (Format)");
  assert.equal(ohne.verlegung.leisten.length, 0);
  // Mit Voreinstellung aus planer.html: so gekennzeichnet.
  const vor = rechneVerlegeplan(f, { ...PLAN, system: { voreinstellung: "steico40", eigene: {} } }, PLATTE, { regel: regel(null) });
  assert.equal(vor.art === "system" ? vor.vorgaben.herkunft.plattenlaenge_mm : null, "aus planer.html");
  // Altes Verfahren bleibt: Plan ohne `verfahren` rechnet das einfache Raster.
  const { verfahren: _v, system: _s, ...alt } = PLAN as Extract<VerlegeplanGespeichert, { art: "platten" }>;
  assert.equal(rechneVerlegeplan(f, alt, PLATTE).art, "platten");
});

test("mengenFlaechen (system): Platten aus dem Plan; Leisten nur mit zugeordnetem Material", () => {
  const aufbauVon = (id: string) => (id === AUFBAU.id ? AUFBAU : undefined);
  const materialVon = (id: string) => [PLATTE, LEISTE].find((m) => m.id === id);
  const f = flaeche(PLAN);
  const erwartet = rechneVerlegeplan(f, PLAN, PLATTE, { regel: regel(null), dicke_mm: 40 });
  assert.equal(erwartet.art, "system");
  if (erwartet.art !== "system") return;
  const e = erwartet.verlegung.ergebnis!;

  // Ohne Zuordnung: nur die Platten, Aufbau unverändert.
  const ohne = mengenFlaechen([f], aufbauVon, materialVon, () => regel(null))[0]!;
  assert.deepEqual(ohne.aufbau, AUFBAU.schichten);
  // Angepasst: das Plattenmaß des Plans kommt mit (hier das Deckmaß der Regel, 1000 × 400).
  assert.deepEqual(ohne.verlegeErgebnisse, { 0: { art: "platten", platten_stueck: e.plattenBestellung, platte_mm: { l_mm: 1000, b_mm: 400 } } });

  // Mit Zuordnung: zusätzliche Schicht (Dicke 0) für die Leisten.
  const mit = mengenFlaechen([f], aufbauVon, materialVon, () => regel(LEISTE.id))[0]!;
  assert.deepEqual(mit.aufbau, [...AUFBAU.schichten, { materialId: LEISTE.id, dicke_mm: 0 }]);
  assert.deepEqual(mit.verlegeErgebnisse?.[1], { art: "lattung", laenge_m: e.leistenMeter, lieferlaengen_stueck: e.leistenBestellung });
  const m = berechneMengen([mit], materialVon);
  assert.equal(mengeIn(m.materialien.find((x) => x.materialId === PLATTE.id)!, "stueck")?.wert, e.plattenBestellung);
  const leiste = m.materialien.find((x) => x.materialId === LEISTE.id)!;
  assert.equal(mengeIn(leiste, "stueck")?.wert, e.leistenBestellung);
  assert.equal(mengeIn(leiste, "stueck")?.herkunft, "verlegeplan");
  assert.ok(Math.abs((mengeIn(leiste, "m")?.wert ?? 0) - e.leistenMeter) < 1e-9);

  // Ohne regelVon (alter Aufruf mit drei Argumenten) wird ohne Regel gerechnet – kein Fehler.
  const alt = mengenFlaechen([f], aufbauVon, materialVon)[0]!;
  assert.equal(alt.verlegeErgebnisse?.[0]?.art, "platten");
});

test("zubehoerSchichten: Eingang für die Zubehörrechnung; gewählter Regelsatz (regelId) gilt für Plan, Mengen und Zubehör", () => {
  const aufbauVon = (id: string) => (id === AUFBAU.id ? AUFBAU : undefined);
  const materialVon = (id: string) => [PLATTE, LEISTE].find((m) => m.id === id);
  // Zwei Regelsätze passen: A (Vorgabe, erster) mit Leiste und Kleber, B mit anderem Deckmaß und nur Grundierung.
  const A: Verlegeregel = { ...regel(LEISTE.id), id: "vr-a", zubehoer: [...regel(LEISTE.id).zubehoer, { name: "Testkleber", art: "kleber", verbrauch: { wert: 0.5, einheit: "kg/m²" } }] };
  const B: Verlegeregel = {
    ...regel(null),
    id: "vr-b",
    produkt: "Testplatte B",
    deckmass: { l_mm: 1000, b_mm: 600 },
    zubehoer: [{ name: "Testgrundierung", art: "grundierung", verbrauch: { wert: 100, einheit: "g/m²" } }],
  };
  const gesehen: (string | null | undefined)[] = [];
  const regelVon: RegelVon = (_m, _art, regelId) => {
    gesehen.push(regelId);
    return gewaehlteRegel([A, B], regelId);
  };

  // Ohne Wahl: Vorgabe = erster Satz.
  const f = flaeche(PLAN);
  const rA = rechneVerlegeplan(f, PLAN, PLATTE, { regel: A, dicke_mm: 40 });
  assert.equal(rA.art, "system");
  if (rA.art !== "system") return;
  const e = rA.verlegung.ergebnis!;
  const s = zubehoerSchichten([f], aufbauVon, materialVon, regelVon);
  assert.equal(s.length, 1);
  assert.equal(s[0]!.regel.id, "vr-a");
  assert.equal(gesehen.at(-1), null);
  nah(s[0]!.netto_m2, 3.9864);
  // Umfang 2 × (3,02 + 1,32) m = 8,68 m.
  nah(s[0]!.umfang_m!, 8.68);
  assert.deepEqual(s[0]!.plan, { verfahren: "system", platten_stueck: e.plattenAnzahl, leisten: { stueck: e.leistenBestellung, laenge_m: e.leistenMeter, lieferlaenge_mm: 2000 } });
  assert.equal(s[0]!.leistenInMaterialliste, true);
  const z = zubehoerZeilen(s);
  assert.deepEqual(z.map((x) => x.name), ["Testleiste", "Testkleber"]);
  assert.equal(z[0]!.inMaterialliste, true);
  assert.equal(z[0]!.mengen[0]!.wert, e.leistenBestellung);
  // Kleber: 0,5 kg/m² × 3,9864 m² = 1,9932 kg.
  nah(z[1]!.mengen[0]!.wert, 1.9932);

  // Regelsatz B im Plan gewählt: Plan, Mengen und Zubehör rechnen mit B.
  const planB = { ...PLAN, regelId: "vr-b" } as VerlegeplanGespeichert;
  const fB = flaeche(planB);
  const sB = zubehoerSchichten([fB], aufbauVon, materialVon, regelVon);
  assert.equal(gesehen.at(-1), "vr-b");
  assert.equal(sB[0]!.regel.id, "vr-b");
  assert.equal(sB[0]!.plan?.leisten, null);
  const zB = zubehoerZeilen(sB);
  assert.deepEqual(zB.map((x) => x.name), ["Testgrundierung"]);
  // 100 g/m² × 3,9864 m² = 398,64 g.
  nah(zB[0]!.mengen[0]!.wert, 398.64);
  // mengenFlaechen benutzt denselben Satz: Plattenmaß 1000 × 600 aus B, keine Leisten-Schicht.
  const mB = mengenFlaechen([fB], aufbauVon, materialVon, regelVon)[0]!;
  assert.deepEqual(mB.aufbau, AUFBAU.schichten);
  const vB = mB.verlegeErgebnisse?.[0];
  assert.deepEqual(vB?.art === "platten" ? vB.platte_mm : null, { l_mm: 1000, b_mm: 600 });
  // Kennung, die es nicht mehr gibt: zurück zur Vorgabe.
  assert.equal(zubehoerSchichten([flaeche({ ...PLAN, regelId: "vr-weg" } as VerlegeplanGespeichert)], aufbauVon, materialVon, regelVon)[0]!.regel.id, "vr-a");

  // Ohne gespeicherten Plan: kein Planergebnis, Leisten "nicht berechnet", Kleber über die Fläche.
  const ohnePlan = { ...f, element: null } as FlaecheInfo;
  const sO = zubehoerSchichten([ohnePlan], aufbauVon, materialVon, regelVon);
  assert.equal(sO[0]!.plan, null);
  const zO = zubehoerZeilen(sO);
  assert.equal(zO[0]!.status, "nicht berechnet");
  nah(zO[1]!.mengen[0]!.wert, 1.9932);
  // Kein Regelsatz oder keiner mit Zubehör: kein Eintrag. Fläche ohne Aufbau: kein Eintrag.
  assert.deepEqual(zubehoerSchichten([f], aufbauVon, materialVon, () => null), []);
  assert.deepEqual(zubehoerSchichten([f], aufbauVon, materialVon, () => ({ ...A, zubehoer: [] })), []);
  assert.deepEqual(zubehoerSchichten([{ ...f, aufbauId: null }], aufbauVon, materialVon, regelVon), []);
});

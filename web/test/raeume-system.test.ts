import assert from "node:assert/strict";
import { test } from "node:test";
import type { Aufbau, Material } from "../../shared/library.ts";
import { berechneMengen, mengeIn } from "../../shared/mengen/mengen.ts";
import { einstellungenMitFormat } from "../../shared/verlegeplan/model.ts";
import { berechneZubehoer, zubehoerZeilen } from "../../shared/mengen/zubehoer.ts";
import { berechneZubehoerKosten } from "../../shared/mengen/zubehoerkosten.ts";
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
  assert.equal(r.vorgaben.herkunft.saegeschnitt_mm, "Standard der App");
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
  // Mit eigener Voreinstellung: so gekennzeichnet; das belegte Deckmaß der Regel geht vor.
  const vor = rechneVerlegeplan(f, { ...PLAN, system: { voreinstellung: "steico40", eigene: {} } }, PLATTE, { regel: regel(null) });
  assert.equal(vor.art === "system" ? vor.vorgaben.herkunft.ersteReihe_mm : null, "Eigene Voreinstellung");
  assert.equal(vor.art === "system" ? vor.vorgaben.herkunft.plattenlaenge_mm : null, "Hersteller (Beleg)");
  assert.equal(vor.art === "system" ? vor.vorgaben.parameter.plattenlaenge_mm : null, 1000);
  assert.equal(vor.art === "system" ? vor.vorgaben.meldungen.length : null, 0);
  // Altes Verfahren bleibt: Plan ohne `verfahren` rechnet das einfache Raster.
  const { verfahren: _v, system: _s, ...alt } = PLAN as Extract<VerlegeplanGespeichert, { art: "platten" }>;
  assert.equal(rechneVerlegeplan(f, alt, PLATTE).art, "platten");
});

test("rechneVerlegeplan (system): gespeicherte Voreinstellung oder Verlegeregel gibt es nicht mehr → Meldung im Plan", () => {
  const f = flaeche(PLAN);
  // Unbekannte Voreinstellung: gerechnet wird ohne, die Meldung steht vor den Hinweisen der Rechnung.
  const planVor = { ...PLAN, system: { voreinstellung: "gibt-es-nicht", eigene: { optimieren: false, leistenOptimieren: false } } } as VerlegeplanGespeichert;
  const a = rechneVerlegeplan(f, planVor, PLATTE, { regel: regel(null), dicke_mm: 40 });
  assert.equal(a.art, "system");
  if (a.art !== "system") return;
  assert.deepEqual(a.vorgaben.meldungen.map((m) => m.art), ["voreinstellung"]);
  assert.match(a.hinweise[0] ?? "", /^Die gespeicherte Voreinstellung „gibt-es-nicht“ gibt es nicht mehr – es wird ohne Voreinstellung gerechnet/);
  const ohne = rechneVerlegeplan(f, PLAN, PLATTE, { regel: regel(null), dicke_mm: 40 });
  assert.deepEqual(a.vorgaben.parameter, ohne.art === "system" ? ohne.vorgaben.parameter : null);
  assert.ok(!ohne.hinweise.some((h) => /gibt es nicht mehr/.test(h)));

  // Gelöschter Regelsatz: regelVon fällt auf die Vorgabe zurück – der Plan meldet das.
  const planRegel = { ...PLAN, regelId: "vr-weg" } as VerlegeplanGespeichert;
  const b = rechneVerlegeplan(f, planRegel, PLATTE, { regel: regel(null), dicke_mm: 40 });
  assert.equal(b.art, "system");
  if (b.art !== "system") return;
  assert.deepEqual(b.vorgaben.meldungen.map((m) => m.art), ["regel"]);
  assert.match(b.hinweise[0] ?? "", /^Die gespeicherte Verlegeregel „vr-weg“ gibt es nicht mehr .*es wird mit der Verlegeregel „Testhersteller Testplatte“ gerechnet\. Bitte prüfen\.$/);
  // Keine Regel mehr da: ebenfalls gemeldet.
  const c = rechneVerlegeplan(f, planRegel, PLATTE, { regel: null, dicke_mm: 40 });
  assert.match(c.hinweise[0] ?? "", /es wird ohne Verlegeregel gerechnet/);
  // Passende Kennung: keine Meldung.
  const d = rechneVerlegeplan(f, { ...PLAN, regelId: "t-regel" } as VerlegeplanGespeichert, PLATTE, { regel: regel(null), dicke_mm: 40 });
  assert.equal(d.art === "system" ? d.vorgaben.meldungen.length : null, 0);
});

test("mengenFlaechen (system): Platten aus dem Plan; Leisten laufen über das Zubehör, nicht über eine Zusatzschicht", () => {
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

  // Mit Zuordnung: KEINE zusätzliche Schicht mehr – der Aufbau bleibt, das Leisten-Material steht nicht in den Schicht-Mengen.
  const mit = mengenFlaechen([f], aufbauVon, materialVon, () => regel(LEISTE.id))[0]!;
  assert.deepEqual(mit.aufbau, AUFBAU.schichten);
  assert.deepEqual(Object.keys(mit.verlegeErgebnisse ?? {}), ["0"]);
  const m = berechneMengen([mit], materialVon);
  assert.equal(mengeIn(m.materialien.find((x) => x.materialId === PLATTE.id)!, "stueck")?.wert, e.plattenBestellung);
  assert.equal(m.materialien.find((x) => x.materialId === LEISTE.id), undefined);

  // Die Leisten kommen über das Zubehör der Verlegeregel: Stück und Länge aus dem Plan – unabhängig von der
  // Verlegeart des Leisten-Materials (früher wurde ohne "Lattung/Profile" fälschlich die Nettofläche in m² gerechnet).
  for (const verlegeart of ["lattung", null, "platten"] as const) {
    const leisteMat = material({ id: LEISTE.id, name: "Testleiste", verlegeart, preis: { wert: 2, einheit: "Stück" } });
    const mv = (id: string) => [PLATTE, leisteMat].find((x) => x.id === id);
    const schichten = zubehoerSchichten([f], aufbauVon, mv, () => regel(LEISTE.id));
    assert.equal(schichten[0]!.leistenInMaterialliste, false);
    const posten = berechneZubehoer(schichten);
    assert.equal(posten.length, 1);
    assert.equal(posten[0]!.inMaterialliste, false);
    assert.deepEqual(posten[0]!.mengen, [
      { wert: e.leistenBestellung, einheit: "Stück" },
      { wert: e.leistenMeter, einheit: "m" },
    ]);
    const kosten = berechneZubehoerKosten(posten, mv, new Set(berechneMengen([mit], mv).materialien.map((x) => x.materialId)));
    // Genau EINE Zeile für die Leisten (keine Doppelzählung), in Stück, mit Kosten = Stück × Preis.
    assert.equal(kosten.zeilen.length, 1, String(verlegeart));
    const zeile = kosten.zeilen[0]!;
    assert.equal(zeile.materialId, LEISTE.id);
    assert.equal(zeile.status, "ok");
    assert.equal(zeile.einheit, "stueck");
    assert.equal(zeile.menge, e.leistenBestellung);
    assert.equal(zeile.kosten, e.leistenBestellung * 2);
    assert.equal(zeile.auchAlsSchicht, false);
    assert.ok(!zeile.mengen.some((x) => x.einheit === "m2"), "keine Fläche in m² für Leisten");
  }
  // Ohne Zuordnung: keine Kostenzeile, die Leisten stehen nur in der Stückliste des Plans.
  assert.equal(berechneZubehoerKosten(berechneZubehoer(zubehoerSchichten([f], aufbauVon, materialVon, () => regel(null))), materialVon).zeilen.length, 0);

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
  assert.equal(s[0]!.leistenInMaterialliste, false);
  const z = zubehoerZeilen(s);
  assert.deepEqual(z.map((x) => x.name), ["Testleiste", "Testkleber"]);
  assert.equal(z[0]!.inMaterialliste, false);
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

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Aufbau, Material } from "../../shared/library.ts";
import { berechneMengen, mengeIn } from "../../shared/mengen/index.ts";
import { einstellungenMitFormat } from "../../shared/verlegeplan/model.ts";
import {
  berechneRaeume,
  mengenFlaechen,
  rechneVerlegeplan,
  type FlaecheInfo,
  type VerlegeplanGespeichert,
} from "../src/modell/raumdaten.ts";

// Nur künstliche Testwerte.

const nah = (ist: number | null | undefined, soll: number, tol = 1e-6): void => {
  assert.ok(ist != null && Math.abs(ist - soll) <= tol, `erwartet ${soll}, erhalten ${ist}`);
};

type El = { id: string; type: string; data: unknown };
const G = "g1";

/** Rechteckraum b × t, im Uhrzeigersinn gezeichnet (oben, rechts, unten, links): Wände w1..w4. */
function rechteckraum(b: number, t: number, wand: { dicke_cm: number; bezug: "innen" | "achse" | "aussen" }, hoehe: number | null = 250): El[] {
  const ecken = [
    [0, 0],
    [b, 0],
    [b, t],
    [0, t],
  ] as const;
  const els: El[] = [{ id: G, type: "geschoss", data: { name: "Testgeschoss", kuerzel: "T", reihenfolge: 0, ...(hoehe == null ? {} : { hoehe_cm: hoehe }) } }];
  ecken.forEach(([x, y], i) => els.push({ id: `p${i + 1}`, type: "punkt", data: { geschossId: G, x, y } }));
  for (let i = 0; i < 4; i++) {
    els.push({
      id: `w${i + 1}`,
      type: "linie",
      // Im Uhrzeigersinn gezeichnet liegt der Raum rechts der Laufrichtung; der Wandkörper liegt außen: seite -1.
      data: { geschossId: G, a: `p${i + 1}`, b: `p${((i + 1) % 4) + 1}`, art: "wand", wand: { ...wand, hoehe_cm: null, seite: -1 } },
    });
  }
  return els;
}
const tuer = (wandId: string, abstand_cm: number, mehr: object = {}): El => ({
  id: "t1",
  type: "oeffnung",
  data: { geschossId: G, wandId, art: "tuer", abstand_cm, breite_cm: 90, hoehe_cm: 200, bruestung_cm: null, aufschlag: 0, ...mehr },
});
const RAUMKEY = "w1|w2|w3|w4";
const flaecheVon = (els: El[], key: string): FlaecheInfo => {
  const r = berechneRaeume(els);
  assert.equal(r.length, 1);
  const f = r[0]!.flaechen.find((x) => x.flaecheKey === key);
  assert.ok(f, `Fläche ${key} fehlt`);
  return f;
};
const rahmen = (p: { x: number; y: number }[]) => ({
  x0: Math.min(...p.map((q) => q.x)),
  x1: Math.max(...p.map((q) => q.x)),
  y0: Math.min(...p.map((q) => q.y)),
  y1: Math.max(...p.map((q) => q.y)),
});

test("Rechteckraum 400 x 300, Höhe 250: Kennwerte und Flächen", () => {
  const r = berechneRaeume(rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }));
  assert.equal(r.length, 1);
  const raum = r[0]!;
  assert.equal(raum.raumKey, RAUMKEY);
  assert.equal(raum.name, "Raum 1");
  assert.equal(raum.benannt, false);
  assert.equal(raum.geschossName, "Testgeschoss");
  // Boden 4 * 3 = 12 m²; Umfang 1400 cm; Inhalt 12 * 2,5 = 30 m³; Wände 2 * (4 + 3) * 2,5 = 35 m²
  nah(raum.flaeche_m2, 12);
  nah(raum.kennwerte.umfang_cm, 1400);
  nah(raum.volumen_m3, 30);
  nah(raum.kennwerte.wandflaeche_m2, 35);
  nah(raum.kennwerte.deckenflaeche_m2, 12);
  assert.deepEqual(raum.flaechen.map((f) => f.flaecheKey).sort(), ["boden", "decke:0", "wand:w1", "wand:w2", "wand:w3", "wand:w4"]);
  const boden = raum.flaechen.find((f) => f.flaecheKey === "boden")!;
  assert.equal(boden.id, `${G}|${RAUMKEY}|boden`);
  assert.equal(boden.art, "boden");
  assert.equal(boden.aufbauId, null);
  assert.equal(boden.element, null);
  nah(boden.brutto_m2, 12);
  nah(boden.netto_m2, 12);
  assert.deepEqual(raum.hinweise, []);
});

test("Tür in der rechten Wand: Wand-Netto und Lage auf der Kante", () => {
  const els = [...rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }), tuer("w2", 100)];
  const w = flaecheVon(els, "wand:w2");
  // Wand 3,00 * 2,50 = 7,5 m²; Tür 0,90 * 2,00 = 1,8 m²; netto 5,7 m²
  nah(w.brutto_m2, 7.5);
  nah(w.netto_m2, 5.7);
  assert.equal(w.aussparungen.length, 1);
  assert.equal(w.aussparungenInfo[0]!.quelle, "oeffnung");
  assert.equal(w.aussparungenInfo[0]!.id, "t1");
  // Wand w2 läuft (400,0) → (400,300), die Raumkante ebenso (Uhrzeigersinn): Tür bei x = 100 … 190.
  // Boden bei y = 250, Türoberkante 200 über dem Boden → y = 50.
  assert.deepEqual(rahmen(w.aussparungen[0]!), { x0: 100, x1: 190, y0: 50, y1: 250 });
  // Die anderen Wände bleiben ohne Abzug.
  nah(flaecheVon(els, "wand:w1").netto_m2, 10);
});

test("Wand gegen die Raumkante gezeichnet: Abstand zählt vom anderen Ende", () => {
  const els = rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }).map((e) =>
    // w2 umdrehen: läuft jetzt (400,300) → (400,0); der Wandkörper bleibt außen: seite 1.
    e.id === "w2" ? { ...e, data: { geschossId: G, a: "p3", b: "p2", art: "wand", wand: { dicke_cm: 20, bezug: "innen", hoehe_cm: null, seite: 1 } } } : e,
  );
  els.push(tuer("w2", 100));
  const w = flaecheVon(els, "wand:w2");
  // Tür liegt 100 … 190 ab (400,300), also 110 … 200 ab dem Kantenanfang (400,0).
  assert.deepEqual(rahmen(w.aussparungen[0]!), { x0: 110, x1: 200, y0: 50, y1: 250 });
  nah(w.netto_m2, 5.7);
});

test("Wandbezug Achse, Dicke 20: lichte Maße und Türlage auf der Innenkante", () => {
  const els = [...rechteckraum(400, 300, { dicke_cm: 20, bezug: "achse" }), tuer("w2", 100)];
  const raum = berechneRaeume(els)[0]!;
  // Licht (400 - 20) * (300 - 20) = 380 * 280 = 10,64 m²
  nah(raum.flaeche_m2, 10.64);
  const w = raum.flaechen.find((f) => f.flaecheKey === "wand:w2")!;
  // Innenkante 280 lang, 2,80 * 2,50 = 7,0 m²; netto 7,0 - 1,8 = 5,2 m²
  nah(w.brutto_m2, 7);
  nah(w.netto_m2, 5.2);
  // Tür auf der Achse bei y = 100 … 190; die Innenkante beginnt bei y = 10 → 90 … 180.
  assert.deepEqual(rahmen(w.aussparungen[0]!), { x0: 90, x1: 180, y0: 50, y1: 250 });
});

test("Fenster mit Brüstung; Öffnung ohne Höhe wird nicht abgezogen und gemeldet", () => {
  const basis = rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" });
  const fenster: El = {
    id: "f1",
    type: "oeffnung",
    data: { geschossId: G, wandId: "w1", art: "fenster", abstand_cm: 50, breite_cm: 120, hoehe_cm: 100, bruestung_cm: 90, aufschlag: 0 },
  };
  const w = flaecheVon([...basis, fenster], "wand:w1");
  // 4,00 * 2,50 = 10 m²; Fenster 1,2 * 1,0 = 1,2 m²; netto 8,8
  nah(w.netto_m2, 8.8);
  // Unterkante 90 über dem Boden → y = 160, Oberkante 190 → y = 60
  assert.deepEqual(rahmen(w.aussparungen[0]!), { x0: 50, x1: 170, y0: 60, y1: 160 });

  const ohne = berechneRaeume([...basis, tuer("w2", 100, { hoehe_cm: null })])[0]!;
  nah(ohne.flaechen.find((f) => f.flaecheKey === "wand:w2")!.netto_m2, 7.5);
  assert.equal(ohne.hinweise.length, 1);
  assert.match(ohne.hinweise[0]!, /ohne Höhe/);
});

test("Raumhöhe fehlt: keine Wandflächen, Rauminhalt null, Grund gemeldet", () => {
  const raum = berechneRaeume(rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }, null))[0]!;
  assert.equal(raum.volumen_m3, null);
  assert.equal(raum.kennwerte.wandflaeche_m2, null);
  assert.equal(raum.kennwerte.eckhoehen_cm, null);
  assert.deepEqual(raum.flaechen.map((f) => f.art).sort(), ["boden", "decke"]);
  nah(raum.flaeche_m2, 12);
  assert.ok(raum.hinweise.some((h) => /Raumhöhe fehlt/.test(h)));
});

test("raum, raum_daten und flaeche werden zugeordnet", () => {
  const els: El[] = [
    ...rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }),
    { id: "r1", type: "raum", data: { geschossId: G, name: "Testzimmer", wandIds: ["w1", "w2", "w3", "w4"] } },
    { id: "d1", type: "raum_daten", data: { geschossId: G, raumKey: RAUMKEY, deckenprofil: null, hoehe_cm: 200 } },
    {
      id: "fl1",
      type: "flaeche",
      data: {
        geschossId: G,
        raumKey: RAUMKEY,
        flaecheKey: "boden",
        aufbauId: "a1",
        aussparungen: [{ id: "x1", name: "Schacht", punkte: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }] }],
      },
    },
  ];
  const raum = berechneRaeume(els)[0]!;
  assert.equal(raum.name, "Testzimmer");
  assert.equal(raum.benannt, true);
  assert.equal(raum.raumElementId, "r1");
  assert.equal(raum.daten?.id, "d1");
  assert.equal(raum.hoehe_cm, 200);
  assert.equal(raum.geschosshoehe_cm, 250);
  // 12 m² * 2,0 m = 24 m³
  nah(raum.volumen_m3, 24);
  const boden = raum.flaechen.find((f) => f.flaecheKey === "boden")!;
  assert.equal(boden.aufbauId, "a1");
  assert.equal(boden.element?.id, "fl1");
  assert.equal(boden.raumName, "Testzimmer");
  // 12 - 1,0 * 0,5 = 11,5 m²
  nah(boden.netto_m2, 11.5);
  assert.equal(boden.aussparungenInfo[0]!.quelle, "nutzer");
});

test("Dachschräge 100 auf 250 über 300 cm Tiefe: Wände, Decke, Inhalt", () => {
  const els: El[] = [
    ...rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }),
    {
      id: "d1",
      type: "raum_daten",
      data: {
        geschossId: G,
        raumKey: RAUMKEY,
        hoehe_cm: null,
        deckenprofil: { bezug: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } }, punkte: [{ abstand_cm: 0, hoehe_cm: 100 }, { abstand_cm: 300, hoehe_cm: 250 }] },
      },
    },
  ];
  const raum = berechneRaeume(els)[0]!;
  // Querschnitt 300 * (100 + 250) / 2 = 52500 cm², mal 400 = 21 m³
  nah(raum.volumen_m3, 21);
  // Traufwand 4 * 1 = 4 m²; hohe Wand 4 * 2,5 = 10 m²; Giebel je 3 * (1 + 2,5) / 2 = 5,25 m²
  nah(raum.flaechen.find((f) => f.flaecheKey === "wand:w1")!.brutto_m2, 4);
  nah(raum.flaechen.find((f) => f.flaecheKey === "wand:w3")!.brutto_m2, 10);
  nah(raum.flaechen.find((f) => f.flaecheKey === "wand:w2")!.brutto_m2, 5.25);
  // Schräge Länge √(300² + 150²) = 335,4102 cm; Decke 4 * 3,354102 = 13,416408 m²
  const decke = raum.flaechen.find((f) => f.art === "decke")!;
  nah(decke.brutto_m2, 13.416408, 1e-4);
  assert.equal(raum.kennwerte.decken.length, 1);
  nah(raum.kennwerte.decken[0]!.neigung_grad, 26.565051, 1e-4);
});

// ---------------------------------------------------------------- Verlegepläne und Mengen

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
const PLATTE = mat("Testplatte", { verlegeart: "platten", format: { l_mm: 1000, b_mm: 500, dicken_mm: [] } });
const LATTE = mat("Testlatte", { verlegeart: "lattung", verarbeitung: { achsabstand_mm: 500 } });
const OHNE_FORMAT = mat("Testplatte ohne Format", { verlegeart: "platten" });
const AUFBAU: Aufbau = {
  id: "a1",
  name: "Testaufbau",
  flaechenart: "boden",
  hinweis: null,
  schichten: [
    { materialId: LATTE.id, dicke_mm: 30 },
    { materialId: PLATTE.id, dicke_mm: 20 },
  ],
};
const materialVon = (id: string): Material | undefined => [PLATTE, LATTE, OHNE_FORMAT].find((m) => m.id === id);
const aufbauVon = (id: string): Aufbau | undefined => (id === AUFBAU.id ? AUFBAU : undefined);

function mitPlaenen(verlegeplaene: Record<string, VerlegeplanGespeichert>): El[] {
  return [
    ...rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }),
    { id: "fl1", type: "flaeche", data: { geschossId: G, raumKey: RAUMKEY, flaecheKey: "boden", aufbauId: "a1", aussparungen: [], verlegeplaene } },
  ];
}
const PLAN_PLATTE: VerlegeplanGespeichert = { art: "platten", materialId: PLATTE.id, formatQuelle: "vorschlag", einstellungen: einstellungenMitFormat(1000, 500) };
const PLAN_LATTE: VerlegeplanGespeichert = {
  art: "lattung",
  materialId: LATTE.id,
  achsQuelle: "vorschlag",
  einstellungen: { achsabstand_mm: 500, winkel_grad: 0, start: { x: 0, y: 0 }, lieferlaenge_mm: 4000, stossen: false, saegeschnitt_mm: 0 },
};

test("rechneVerlegeplan: Platten 100 x 50 cm auf 400 x 300 cm", () => {
  const boden = flaecheVon(mitPlaenen({}), "boden");
  const r = rechneVerlegeplan(boden, PLAN_PLATTE, PLATTE);
  assert.equal(r.art, "platten");
  if (r.art !== "platten") return;
  // 4 Spalten * 6 Reihen = 24 ganze Platten, kein Zuschnitt, kein Verschnitt
  assert.equal(r.grund, null);
  assert.equal(r.layout.kennzahlen.ganze, 24);
  assert.equal(r.layout.kennzahlen.zuschnitte, 0);
  assert.equal(r.reste?.platten_stueck, 24);
  nah(r.reste?.verschnitt_m2, 0);
  // Eigenes Format 80 x 50 cm: 5 Spalten * 6 Reihen = 30 Platten, alle ganz
  const eigen = rechneVerlegeplan(boden, { ...PLAN_PLATTE, formatQuelle: "eigen", einstellungen: einstellungenMitFormat(800, 500) }, PLATTE);
  assert.equal(eigen.art === "platten" ? eigen.reste?.platten_stueck : null, 30);
});

test("rechneVerlegeplan: Vorschlag ohne Format im Material nimmt nichts an", () => {
  const boden = flaecheVon(mitPlaenen({}), "boden");
  const r = rechneVerlegeplan(boden, { ...PLAN_PLATTE, materialId: OHNE_FORMAT.id }, OHNE_FORMAT);
  assert.ok(r.grund && /Format fehlt/.test(r.grund));
  assert.equal(r.art === "platten" ? r.reste : 0, null);
});

test("rechneVerlegeplan: Lattung im Achsabstand 50 cm", () => {
  const boden = flaecheVon(mitPlaenen({}), "boden");
  const r = rechneVerlegeplan(boden, PLAN_LATTE, LATTE);
  assert.equal(r.art, "lattung");
  if (r.art !== "lattung") return;
  // Achsen bei y = 0, 50 … 300: 7 Latten je 4 m = 28 m; Lieferlänge 4 m → 7 Stück
  assert.equal(r.ergebnis.anzahl, 7);
  nah(r.ergebnis.gesamtlaenge_m, 28);
  assert.equal(r.ergebnis.bedarf?.stueck, 7);
});

test("mengenFlaechen: Verlegeergebnisse aus gespeicherten Plänen, Flächen ohne Aufbau", () => {
  const raeume = berechneRaeume(mitPlaenen({ "0": PLAN_LATTE, "1": PLAN_PLATTE }));
  const liste = mengenFlaechen(raeume[0]!.flaechen, aufbauVon, materialVon);
  assert.equal(liste.length, 6);
  const boden = liste.find((f) => f.id === `${G}|${RAUMKEY}|boden`)!;
  assert.equal(boden.raumName, "Raum 1");
  nah(boden.netto_m2, 12);
  assert.deepEqual(boden.aufbau, AUFBAU.schichten);
  assert.deepEqual(boden.verlegeErgebnisse, {
    0: { art: "lattung", laenge_m: 28, lieferlaengen_stueck: 7 },
    1: { art: "platten", platten_stueck: 24 },
  });
  assert.equal(liste.filter((f) => f.aufbau === null).length, 5);

  const m = berechneMengen(liste, materialVon);
  assert.equal(m.ohneAufbau.length, 5);
  const platte = m.materialien.find((x) => x.materialId === PLATTE.id)!;
  assert.equal(mengeIn(platte, "stueck")?.wert, 24);
  assert.equal(mengeIn(platte, "stueck")?.herkunft, "verlegeplan");
});

test("mengenFlaechen: Plan für ein anderes Material an dieser Stelle gilt nicht", () => {
  const raeume = berechneRaeume(mitPlaenen({ "0": PLAN_PLATTE }));
  const boden = mengenFlaechen(raeume[0]!.flaechen, aufbauVon, materialVon).find((f) => f.name === "Boden")!;
  assert.equal(boden.verlegeErgebnisse, undefined);
});

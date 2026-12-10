import assert from "node:assert/strict";
import { test } from "node:test";
import type { Aufbau, Material } from "../../shared/library.ts";
import { berechneMengen, mengeIn } from "../../shared/mengen/index.ts";
import { raumIdAusSchluessel } from "../../shared/sketch/rooms.ts";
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
/** Alter Raumbezug (Wandmenge): Die Testdaten unten benutzen ihn bewusst weiter – sie müssen ohne Verlust gefunden werden. */
const RAUMKEY = "w1|w2|w3|w4";
/** Raum-id eines Raums ohne Raum-Element: fest aus Geschoss und Wand-Schlüssel. */
const RAUMID = raumIdAusSchluessel(G, RAUMKEY);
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
  assert.equal(raum.raumKey, RAUMID);
  assert.equal(raum.schluessel, RAUMKEY);
  assert.equal(raum.raumElementId, null);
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
  assert.equal(boden.id, `${G}|${RAUMID}|boden`);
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
  const boden = liste.find((f) => f.id === `${G}|${RAUMID}|boden`)!;
  assert.equal(boden.raumName, "Raum 1");
  nah(boden.netto_m2, 12);
  assert.deepEqual(boden.aufbau, AUFBAU.schichten);
  assert.deepEqual(boden.verlegeErgebnisse, {
    0: { art: "lattung", laenge_m: 28, lieferlaengen_stueck: 7 },
    // Angepasst: Plattenpläne geben ihr Plattenmaß mit (Ersatz für Kosten nach gekauften Platten, wenn das Material kein Format hat).
    1: { art: "platten", platten_stueck: 24, platte_mm: { l_mm: 1000, b_mm: 500 } },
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

// ---------------------------------------------------------------- Eigene Wandhöhe
// Regel: eigene Wandhöhe > Raumhöhe/Dachschräge > Geschosshöhe (siehe Kopf von raumdaten.ts).

/** Trägt an einer Wand eine eigene Höhe ein (`WandData.hoehe_cm`). */
function mitWandhoehe(els: El[], wandId: string, hoehe_cm: number | null): El[] {
  return els.map((e) => {
    if (e.id !== wandId) return e;
    const d = e.data as { wand: object };
    return { ...e, data: { ...d, wand: { ...d.wand, hoehe_cm } } };
  });
}
const brutto = (els: El[], key: string): number => flaecheVon(els, key).brutto_m2;
const SCHRAEGE: El = {
  id: "d1",
  type: "raum_daten",
  data: {
    geschossId: G,
    raumKey: RAUMKEY,
    hoehe_cm: null,
    deckenprofil: { bezug: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } }, punkte: [{ abstand_cm: 0, hoehe_cm: 100 }, { abstand_cm: 300, hoehe_cm: 250 }] },
  },
};

test("Eigene Wandhöhe 120 an w1: 4,8 m² statt 10 m², Summe folgt, Rest unverändert", () => {
  const els = mitWandhoehe(rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }), "w1", 120);
  const raum = berechneRaeume(els)[0]!;
  const w1 = raum.flaechen.find((f) => f.flaecheKey === "wand:w1")!;
  // 4,00 * 1,20 = 4,8 m²
  nah(w1.brutto_m2, 4.8);
  nah(w1.netto_m2, 4.8);
  assert.deepEqual(rahmen(w1.polygon), { x0: 0, x1: 400, y0: 0, y1: 120 });
  assert.equal(w1.hoeheHerkunft, "wand");
  assert.equal(raum.kanten[0]!.eigeneHoehe_cm, 120);
  assert.equal(raum.kanten[1]!.eigeneHoehe_cm, null);
  // Übrige Wände: 7,5 / 10 / 7,5 m², Höhe aus dem Geschoss
  nah(brutto(els, "wand:w2"), 7.5);
  nah(brutto(els, "wand:w3"), 10);
  nah(brutto(els, "wand:w4"), 7.5);
  assert.equal(raum.flaechen.find((f) => f.flaecheKey === "wand:w2")!.hoeheHerkunft, "geschoss");
  assert.equal(raum.flaechen.find((f) => f.flaecheKey === "boden")!.hoeheHerkunft, undefined);
  // Summe 4,8 + 7,5 + 10 + 7,5 = 29,8 m²
  nah(raum.kennwerte.wandflaeche_m2, 29.8);
  nah(raum.kennwerte.wandflaecheNetto_m2, 29.8);
  // Rauminhalt und Decke folgen der Raumhöhe: 12 * 2,5 = 30 m³, 12 m²
  nah(raum.volumen_m3, 30);
  nah(raum.kennwerte.deckenflaeche_m2, 12);
  assert.deepEqual(raum.kennwerte.eckhoehen_cm, [250, 250, 250, 250]);
  // Niedriger als die Decke: kein Hinweis.
  assert.deepEqual(raum.hinweise, []);
});

test("Eigene Wandhöhe mit Tür 200 hoch: Tür an der Wandoberkante abgeschnitten", () => {
  const els = [...mitWandhoehe(rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }), "w1", 120), tuer("w1", 100)];
  const w = flaecheVon(els, "wand:w1");
  // w1 läuft (0,0) → (400,0) wie die Raumkante: Tür bei x = 100 … 190, vom Boden (y = 120) bis oben (y = 0).
  assert.deepEqual(rahmen(w.aussparungen[0]!), { x0: 100, x1: 190, y0: 0, y1: 120 });
  // 4,8 - 0,90 * 1,20 = 4,8 - 1,08 = 3,72 m²
  nah(w.brutto_m2, 4.8);
  nah(w.netto_m2, 3.72);
  nah(berechneRaeume(els)[0]!.kennwerte.wandflaecheNetto_m2, 28.72);
});

test("Eigene Wandhöhe höher als die Raumhöhe: gilt trotzdem, Hinweis am Raum", () => {
  const els = mitWandhoehe(rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }), "w1", 300);
  const raum = berechneRaeume(els)[0]!;
  // 4,00 * 3,00 = 12 m²; Summe 12 + 7,5 + 10 + 7,5 = 37 m²; Rauminhalt bleibt 30 m³
  nah(brutto(els, "wand:w1"), 12);
  nah(raum.kennwerte.wandflaeche_m2, 37);
  nah(raum.volumen_m3, 30);
  assert.equal(raum.hinweise.length, 1);
  assert.equal(raum.hinweise[0], "Wand 1 mit eigener Höhe 300 cm weicht von der Raumhöhe ab: höher als die Decke an dieser Wand (250 cm).");
});

test("Herkunft der Wandhöhe: Raumhöhe vor Geschosshöhe, eigene Wandhöhe vor beiden", () => {
  const els: El[] = [
    ...mitWandhoehe(rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }), "w1", 120),
    { id: "d1", type: "raum_daten", data: { geschossId: G, raumKey: RAUMKEY, deckenprofil: null, hoehe_cm: 200 } },
  ];
  // w1: 4,00 * 1,20 = 4,8; w2: 3,00 * 2,00 = 6,0 (Raumhöhe 200 statt Geschoss 250)
  const w1 = flaecheVon(els, "wand:w1");
  const w2 = flaecheVon(els, "wand:w2");
  nah(w1.brutto_m2, 4.8);
  nah(w2.brutto_m2, 6);
  assert.equal(w1.hoeheHerkunft, "wand");
  assert.equal(w2.hoeheHerkunft, "raum");
});

test("Dachschräge und eigene Wandhöhe: Giebelwand als Rechteck, Decke und Inhalt unverändert", () => {
  // Decke 100 an w1 (y = 0) bis 250 an w3 (y = 300). Giebel w2 mit eigener Höhe 150, hohe Wand w3 mit 120.
  const els = [...mitWandhoehe(mitWandhoehe(rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }), "w2", 150), "w3", 120), SCHRAEGE];
  const raum = berechneRaeume(els)[0]!;
  const w2 = raum.flaechen.find((f) => f.flaecheKey === "wand:w2")!;
  // Giebel 3,00 * 1,50 = 4,5 m² (ohne eigene Höhe Trapez 5,25 m²)
  nah(w2.brutto_m2, 4.5);
  assert.deepEqual(rahmen(w2.polygon), { x0: 0, x1: 300, y0: 0, y1: 150 });
  assert.equal(w2.polygon.length, 4);
  assert.equal(w2.hoeheHerkunft, "wand");
  // Hohe Wand 4,00 * 1,20 = 4,8 m² (statt 10); Traufe 4 m², anderer Giebel 5,25 m² aus der Dachschräge
  nah(brutto(els, "wand:w3"), 4.8);
  nah(brutto(els, "wand:w1"), 4);
  nah(brutto(els, "wand:w4"), 5.25);
  assert.equal(raum.flaechen.find((f) => f.flaecheKey === "wand:w4")!.hoeheHerkunft, "deckenprofil");
  // 4 + 4,5 + 4,8 + 5,25 = 18,55 m²
  nah(raum.kennwerte.wandflaeche_m2, 18.55);
  // Rauminhalt 21 m³ und Decke 13,416408 m² wie ohne eigene Wandhöhe
  nah(raum.volumen_m3, 21);
  nah(raum.flaechen.find((f) => f.art === "decke")!.brutto_m2, 13.416408, 1e-4);
  // w2 ist mit 150 an der Traufseite höher als die Decke (100 … 250): Hinweis. w3 (120 unter 250): keiner.
  assert.deepEqual(raum.hinweise, ["Wand 2 mit eigener Höhe 150 cm weicht von der Raumhöhe ab: höher als die Decke an dieser Wand (100 bis 250 cm)."]);
});

test("Ohne Raum- und Geschosshöhe: die Wand mit eigener Höhe hat ihre Fläche, Summen bleiben offen", () => {
  const els = mitWandhoehe(rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }, null), "w3", 120);
  const raum = berechneRaeume(els)[0]!;
  assert.deepEqual(raum.flaechen.map((f) => f.flaecheKey).sort(), ["boden", "decke:0", "wand:w3"]);
  const w3 = raum.flaechen.find((f) => f.flaecheKey === "wand:w3")!;
  nah(w3.brutto_m2, 4.8);
  assert.equal(w3.hoeheHerkunft, "wand");
  // Drei Wände ohne Höhe: keine Summe, kein Rauminhalt.
  assert.equal(raum.kennwerte.wandflaeche_m2, null);
  assert.equal(raum.volumen_m3, null);
  assert.equal(raum.kennwerte.eckhoehen_cm, null);
  assert.deepEqual(raum.hinweise, ["Raumhöhe fehlt: Rauminhalt und Wandflächen ohne eigene Wandhöhe werden nicht berechnet."]);

  // Alle vier Wände mit eigener Höhe 120: Summe 14,00 * 1,20 = 16,8 m²; Rauminhalt bleibt offen.
  let alle = rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" }, null);
  for (const id of ["w1", "w2", "w3", "w4"]) alle = mitWandhoehe(alle, id, 120);
  const r2 = berechneRaeume(alle)[0]!;
  assert.equal(r2.flaechen.filter((f) => f.art === "wand").length, 4);
  nah(r2.kennwerte.wandflaeche_m2, 16.8);
  assert.equal(r2.volumen_m3, null);
});

test("Wand zwischen zwei Räumen: eigene Höhe gilt in beiden", () => {
  // Zwei Räume 400 x 300 nebeneinander, Trennwand m von (400,0) nach (400,300) mit eigener Höhe 120.
  const P: [number, number][] = [[0, 0], [400, 0], [800, 0], [800, 300], [400, 300], [0, 300]];
  const els: El[] = [{ id: G, type: "geschoss", data: { name: "Testgeschoss", kuerzel: "T", reihenfolge: 0, hoehe_cm: 250 } }];
  P.forEach(([x, y], i) => els.push({ id: `p${i + 1}`, type: "punkt", data: { geschossId: G, x, y } }));
  const wand = (id: string, a: string, b: string, hoehe_cm: number | null): El => ({
    id,
    type: "linie",
    data: { geschossId: G, a, b, art: "wand", wand: { dicke_cm: 20, bezug: "innen", hoehe_cm, seite: -1 } },
  });
  els.push(wand("a", "p1", "p2", null), wand("b", "p2", "p3", null), wand("c", "p3", "p4", null), wand("d", "p4", "p5", null));
  els.push(wand("e", "p5", "p6", null), wand("f", "p6", "p1", null), wand("m", "p2", "p5", 120));
  const raeume = berechneRaeume(els);
  assert.equal(raeume.length, 2);
  for (const raum of raeume) {
    const m = raum.flaechen.find((f) => f.flaecheKey === "wand:m");
    assert.ok(m, `wand:m fehlt in ${raum.raumKey}`);
    // Höhe 120 in beiden Räumen; Fläche = Kantenlänge * 1,20
    assert.deepEqual([rahmen(m.polygon).y0, rahmen(m.polygon).y1], [0, 120]);
    nah(m.brutto_m2, (raum.kanten[m.detail.art === "wand" ? m.detail.kante : 0]!.laenge_cm * 120) / 1e4);
    assert.equal(m.hoeheHerkunft, "wand");
    // Die übrigen Wände dieses Raums sind 250 hoch.
    for (const f of raum.flaechen) if (f.art === "wand" && f !== m) assert.equal(rahmen(f.polygon).y1, 250);
  }
  // Auf der Seite, an der die Trennwand mit ihrer Bezugslinie liegt, ist die Kante 300 lang: 3,00 * 1,20 = 3,6 m².
  assert.ok(raeume.some((r) => Math.abs(r.flaechen.find((f) => f.flaecheKey === "wand:m")!.brutto_m2 - 3.6) < 1e-6));
});

test("Mengen und Verlegeplan an der Wand folgen der eigenen Wandhöhe", () => {
  const wandEl = (verlegeplaene: Record<string, VerlegeplanGespeichert>): El => ({
    id: "fl1",
    type: "flaeche",
    data: { geschossId: G, raumKey: RAUMKEY, flaecheKey: "wand:w1", aufbauId: "a1", aussparungen: [], verlegeplaene },
  });
  const basis = rechteckraum(400, 300, { dicke_cm: 20, bezug: "innen" });
  const menge = (els: El[]) => {
    const liste = mengenFlaechen(berechneRaeume(els)[0]!.flaechen, aufbauVon, materialVon);
    return liste.find((f) => f.id === `${G}|${RAUMID}|wand:w1`)!;
  };
  // Ohne eigene Höhe: 4,00 * 2,50 = 10 m²; Latten waagrecht im Abstand 50 bei y = 0 … 250: 6 Stück je 4 m = 24 m.
  const hoch = menge([...basis, wandEl({ "0": PLAN_LATTE })]);
  nah(hoch.netto_m2, 10);
  assert.deepEqual(hoch.verlegeErgebnisse, { 0: { art: "lattung", laenge_m: 24, lieferlaengen_stueck: 6 } });
  // Mit eigener Höhe 120: 4,8 m²; Latten bei y = 0, 50, 100: 3 Stück je 4 m = 12 m.
  const niedrig = menge([...mitWandhoehe(basis, "w1", 120), wandEl({ "0": PLAN_LATTE })]);
  nah(niedrig.netto_m2, 4.8);
  assert.deepEqual(niedrig.verlegeErgebnisse, { 0: { art: "lattung", laenge_m: 12, lieferlaengen_stueck: 3 } });
  // Mit Tür (abgeschnitten auf 120): 4,8 - 1,08 = 3,72 m²
  nah(menge([...mitWandhoehe(basis, "w1", 120), wandEl({}), tuer("w1", 100)]).netto_m2, 3.72);
  // Die Mengenliste rechnet mit dieser Fläche: Schicht 1 (Testplatte ohne Plan) über die Fläche.
  const m = berechneMengen(mengenFlaechen(berechneRaeume([...mitWandhoehe(basis, "w1", 120), wandEl({})])[0]!.flaechen, aufbauVon, materialVon), materialVon);
  const platte = m.materialien.find((x) => x.materialId === PLATTE.id)!;
  nah(mengeIn(platte, "m2")?.wert, 4.8);
});

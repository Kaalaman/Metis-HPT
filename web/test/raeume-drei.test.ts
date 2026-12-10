import assert from "node:assert/strict";
import { raumIdAusSchluessel } from "../../shared/sketch/rooms.ts";
import { test } from "node:test";
import { bildNetz } from "../src/drei/netz.ts";
import type { Flaeche3, V3 } from "../src/drei/typen.ts";
import { berechneRaeume, type RaumInfo } from "../src/modell/raumdaten.ts";
import { baueGeschossSzene, baueRaumSzene, fotoSzene } from "../src/views/raeume/drei.ts";

// Nur künstliche Testwerte. Alle Sollwerte von Hand gerechnet (siehe Kommentare).

const nah = (ist: number | null | undefined, soll: number, tol = 1e-6): void => {
  assert.ok(ist != null && Math.abs(ist - soll) <= tol, `erwartet ${soll}, erhalten ${ist}`);
};

type El = { id: string; type: string; data: unknown };
const G = "g1";
const RAUMKEY = "w1|w2|w3|w4";
const RAUMID = raumIdAusSchluessel(G, RAUMKEY);

/** Viereckraum, im Uhrzeigersinn gezeichnet: Wand w(i+1) läuft von Ecke i nach Ecke i+1. Wandbezug innen. */
function viereckraum(ecken: readonly (readonly [number, number])[], hoehe: number | null = 250): El[] {
  const els: El[] = [{ id: G, type: "geschoss", data: { name: "Testgeschoss", kuerzel: "T", reihenfolge: 0, ...(hoehe == null ? {} : { hoehe_cm: hoehe }) } }];
  ecken.forEach(([x, y], i) => els.push({ id: `p${i + 1}`, type: "punkt", data: { geschossId: G, x, y } }));
  for (let i = 0; i < 4; i++) {
    els.push({
      id: `w${i + 1}`,
      type: "linie",
      data: { geschossId: G, a: `p${i + 1}`, b: `p${((i + 1) % 4) + 1}`, art: "wand", wand: { dicke_cm: 20, bezug: "innen", hoehe_cm: null, seite: -1 } },
    });
  }
  return els;
}
const RECHTECK = [
  [0, 0],
  [400, 0],
  [400, 300],
  [0, 300],
] as const;

function raumAus(els: El[]): RaumInfo {
  const r = berechneRaeume(els);
  assert.equal(r.length, 1);
  return r[0]!;
}

/** Flächeninhalt eines ebenen Vielecks im Raum in m² (halber Betrag der Newell-Normalen), abzüglich nichts. */
function inhalt_m2(p: readonly V3[]): number {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    nx += (a.y - b.y) * (a.z + b.z);
    ny += (a.z - b.z) * (a.x + b.x);
    nz += (a.x - b.x) * (a.y + b.y);
  }
  return Math.hypot(nx, ny, nz) / 2 / 1e4;
}

/** Punkte als sortierte Texte, um Eckpunkte unabhängig von Startecke und Umlaufsinn zu vergleichen. */
const ecken = (p: readonly V3[]): string[] => p.map((q) => `${Math.round(q.x * 1e3) / 1e3}/${Math.round(q.y * 1e3) / 1e3}/${Math.round(q.z * 1e3) / 1e3}`).sort();
const soll = (p: readonly (readonly [number, number, number])[]): string[] => ecken(p.map(([x, y, z]) => ({ x, y, z })));
const von = (fl: readonly Flaeche3[], id: string): Flaeche3 => {
  const f = fl.filter((x) => x.id === id);
  assert.equal(f.length, 1, `Fläche ${id} genau einmal erwartet`);
  return f[0]!;
};

test("Rechteckraum 400 x 300 x 250: sechs Flächen an der richtigen Stelle", () => {
  const raum = raumAus(viereckraum(RECHTECK));
  const sz = baueRaumSzene(raum);
  assert.deepEqual(sz.flaechen.map((f) => f.id).sort(), ["boden", "decke:0", "wand:w1", "wand:w2", "wand:w3", "wand:w4"]);
  assert.equal(sz.linien.length, 0);
  // Boden bei z = 0, Decke bei z = 250.
  assert.deepEqual(ecken(von(sz.flaechen, "boden").punkte), soll([[0, 0, 0], [400, 0, 0], [400, 300, 0], [0, 300, 0]]));
  assert.deepEqual(ecken(von(sz.flaechen, "decke:0").punkte), soll([[0, 0, 250], [400, 0, 250], [400, 300, 250], [0, 300, 250]]));
  // Wand w1 steht auf der Kante (0,0) → (400,0), w2 auf (400,0) → (400,300), w3 auf (400,300) → (0,300), w4 auf (0,300) → (0,0).
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w1").punkte), soll([[0, 0, 0], [400, 0, 0], [400, 0, 250], [0, 0, 250]]));
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w2").punkte), soll([[400, 0, 0], [400, 300, 0], [400, 300, 250], [400, 0, 250]]));
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w3").punkte), soll([[400, 300, 0], [0, 300, 0], [0, 300, 250], [400, 300, 250]]));
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w4").punkte), soll([[0, 300, 0], [0, 0, 0], [0, 0, 250], [0, 300, 250]]));
  // Punkt i der 3D-Fläche gehört zu Punkt i der 2D-Fläche: links unten in der Wandansicht (x = 0, y = 250) ist der Kantenanfang am Boden.
  const w2 = raum.flaechen.find((f) => f.flaecheKey === "wand:w2")!;
  const i = w2.polygon.findIndex((p) => p.x === 0 && p.y === 250);
  assert.deepEqual(von(sz.flaechen, "wand:w2").punkte[i], { x: 400, y: 0, z: 0 });
  // Summe: Boden 12 + Decke 12 + Wände 2 * (4 + 3) * 2,5 = 35 → 59 m², gleich der Summe der Brutto-m².
  const summe = sz.flaechen.reduce((s, f) => s + inhalt_m2(f.punkte), 0);
  nah(summe, 59);
  nah(summe, raum.flaechen.reduce((s, f) => s + f.brutto_m2, 0));
  for (const f of raum.flaechen) nah(inhalt_m2(von(sz.flaechen, f.flaecheKey).punkte), f.brutto_m2);
});

test("Aussehen: Wände halb durchsichtig, gewählte Fläche hervorgehoben, Decke ausblendbar", () => {
  const raum = raumAus(viereckraum(RECHTECK));
  const sz = baueRaumSzene(raum, { gewaehlteFlaeche: "wand:w3", deckeAusblenden: true });
  // Decke fehlt als Fläche, ihr Umriss bleibt als stumme Linie (geschlossen: 4 Ecken + Anfang).
  assert.deepEqual(sz.flaechen.map((f) => f.id).sort(), ["boden", "wand:w1", "wand:w2", "wand:w3", "wand:w4"]);
  assert.equal(sz.linien.length, 1);
  assert.equal(sz.linien[0]!.stumm, true);
  assert.equal(sz.linien[0]!.punkte.length, 5);
  assert.ok(sz.linien[0]!.punkte.every((p) => p.z === 250));
  const w1 = von(sz.flaechen, "wand:w1");
  const w3 = von(sz.flaechen, "wand:w3");
  assert.equal(w1.deckkraft, 0.5);
  assert.equal(von(sz.flaechen, "boden").deckkraft, 1);
  assert.notEqual(w3.fuellung, w1.fuellung);
  assert.notEqual(w3.rand, w1.rand);
  assert.ok((w3.deckkraft ?? 1) > (w1.deckkraft ?? 1));
  // Eine gewählte Decke wird trotz "ausblenden" gezeigt.
  const sz2 = baueRaumSzene(raum, { gewaehlteFlaeche: "decke:0", deckeAusblenden: true });
  assert.equal(sz2.flaechen.filter((f) => f.id === "decke:0").length, 1);
  assert.equal(sz2.linien.length, 0);
});

test("Tür in der rechten Wand: Loch an der richtigen Stelle", () => {
  const els = viereckraum(RECHTECK);
  els.push({
    id: "t1",
    type: "oeffnung",
    data: { geschossId: G, wandId: "w2", art: "tuer", abstand_cm: 100, breite_cm: 90, hoehe_cm: 200, bruestung_cm: null, aufschlag: 0 },
  });
  const sz = baueRaumSzene(raumAus(els));
  const w2 = von(sz.flaechen, "wand:w2");
  // Wand w2 steht bei x = 400 und läuft von y = 0 nach y = 300. Tür 100 … 190 ab Wandanfang, vom Boden bis 200.
  assert.equal(w2.loecher?.length, 1);
  assert.deepEqual(ecken(w2.loecher![0]!), soll([[400, 100, 0], [400, 190, 0], [400, 190, 200], [400, 100, 200]]));
  // Loch 0,9 * 2,0 = 1,8 m²; die Wand selbst bleibt 3,0 * 2,5 = 7,5 m².
  nah(inhalt_m2(w2.loecher![0]!), 1.8);
  nah(inhalt_m2(w2.punkte), 7.5);
  for (const id of ["boden", "decke:0", "wand:w1", "wand:w3", "wand:w4"]) assert.equal(von(sz.flaechen, id).loecher, undefined);
});

test("Fenster mit Brüstung und eigene Aussparung im Boden", () => {
  const els = viereckraum(RECHTECK);
  els.push({
    id: "f1",
    type: "oeffnung",
    data: { geschossId: G, wandId: "w3", art: "fenster", abstand_cm: 50, breite_cm: 120, hoehe_cm: 100, bruestung_cm: 90, aufschlag: 0 },
  });
  els.push({
    id: "fl1",
    type: "flaeche",
    data: {
      geschossId: G,
      raumKey: RAUMKEY,
      flaecheKey: "boden",
      aufbauId: null,
      aussparungen: [{ id: "a1", name: "Testschacht", punkte: [{ x: 10, y: 20 }, { x: 60, y: 20 }, { x: 60, y: 50 }, { x: 10, y: 50 }] }],
    },
  });
  const sz = baueRaumSzene(raumAus(els));
  // Wand w3 läuft von (400,300) nach (0,300): 50 … 170 ab Wandanfang → x = 350 … 230; Höhe 90 … 190.
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w3").loecher![0]!), soll([[350, 300, 90], [230, 300, 90], [230, 300, 190], [350, 300, 190]]));
  // Boden: Flächenkoordinaten = Grundriss (Rahmen beginnt bei 0/0), z = 0.
  assert.deepEqual(ecken(von(sz.flaechen, "boden").loecher![0]!), soll([[10, 20, 0], [60, 20, 0], [60, 50, 0], [10, 50, 0]]));
});

test("Nicht rechtwinkliger Raum (Trapez): schräge Wand steht auf ihrer Kante", () => {
  // Ecken (0,0), (400,0), (300,300), (0,300); Höhe 250.
  const raum = raumAus(viereckraum([[0, 0], [400, 0], [300, 300], [0, 300]]));
  const sz = baueRaumSzene(raum);
  assert.equal(sz.flaechen.length, 6);
  assert.deepEqual(ecken(von(sz.flaechen, "boden").punkte), soll([[0, 0, 0], [400, 0, 0], [300, 300, 0], [0, 300, 0]]));
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w2").punkte), soll([[400, 0, 0], [300, 300, 0], [300, 300, 250], [400, 0, 250]]));
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w3").punkte), soll([[300, 300, 0], [0, 300, 0], [0, 300, 250], [300, 300, 250]]));
  // Boden (4 + 3) / 2 * 3 = 10,5 m²; schräge Wand: Länge Wurzel(100² + 300²) = 316,2278 cm → 3,162278 * 2,5 = 7,905694 m².
  nah(inhalt_m2(von(sz.flaechen, "boden").punkte), 10.5);
  nah(inhalt_m2(von(sz.flaechen, "decke:0").punkte), 10.5);
  nah(inhalt_m2(von(sz.flaechen, "wand:w2").punkte), 7.905694, 1e-5);
  // Wände 10 + 7,905694 + 7,5 + 7,5 = 32,905694; mit Boden und Decke 53,905694 m².
  const summe = sz.flaechen.reduce((s, f) => s + inhalt_m2(f.punkte), 0);
  nah(summe, 53.905694, 1e-5);
  nah(summe, raum.flaechen.reduce((s, f) => s + f.brutto_m2, 0), 1e-6);
});

test("Dachschräge über zwei Höhen: Decke geneigt, Giebelwände als Trapez", () => {
  // Bezugslinie = obere Wand (y = 0), dort 100 hoch; gegenüber (Abstand 300) 250 hoch.
  const els = viereckraum(RECHTECK);
  els.push({
    id: "rd1",
    type: "raum_daten",
    data: {
      geschossId: G,
      raumKey: RAUMKEY,
      deckenprofil: { bezug: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } }, punkte: [{ abstand_cm: 0, hoehe_cm: 100 }, { abstand_cm: 300, hoehe_cm: 250 }] },
    },
  });
  const raum = raumAus(els);
  const sz = baueRaumSzene(raum);
  const decken = sz.flaechen.filter((f) => f.id?.startsWith("decke:"));
  assert.equal(decken.length, 1);
  const decke = decken[0]!;
  assert.deepEqual(ecken(decke.punkte), soll([[0, 0, 100], [400, 0, 100], [400, 300, 250], [0, 300, 250]]));
  // Schräge Länge Wurzel(300² + 150²) = 335,4102 cm; Fläche 4,0 * 3,354102 = 13,416408 m².
  nah(inhalt_m2(decke.punkte), 13.416408, 1e-5);
  nah(inhalt_m2(decke.punkte), raum.flaechen.find((f) => f.art === "decke")!.brutto_m2, 1e-6);
  nah(inhalt_m2(decke.punkte), raum.kennwerte.deckenflaeche_m2, 1e-6);
  // Traufwand 100 hoch, gegenüber 250 hoch; Giebelwände als Trapez 100 → 250.
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w1").punkte), soll([[0, 0, 0], [400, 0, 0], [400, 0, 100], [0, 0, 100]]));
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w3").punkte), soll([[400, 300, 0], [0, 300, 0], [0, 300, 250], [400, 300, 250]]));
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w2").punkte), soll([[400, 0, 0], [400, 300, 0], [400, 300, 250], [400, 0, 100]]));
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w4").punkte), soll([[0, 300, 0], [0, 0, 0], [0, 0, 100], [0, 300, 250]]));
  // Giebel 3,0 * (1,0 + 2,5) / 2 = 5,25 m²; Wände 4 + 10 + 2 * 5,25 = 24,5 m².
  nah(inhalt_m2(von(sz.flaechen, "wand:w2").punkte), 5.25);
  const waende = sz.flaechen.filter((f) => f.id?.startsWith("wand:")).reduce((s, f) => s + inhalt_m2(f.punkte), 0);
  nah(waende, 24.5);
  nah(waende, raum.kennwerte.wandflaeche_m2 ?? NaN);
});

test("Dach mit First und waagrechtem Stück: drei Deckenebenen, Wandoberkante mit Knicken", () => {
  // Quer zur oberen Wand: 0 → 100 hoch, 100 → 250 hoch, 200 → 250 hoch (waagrecht), 300 → 100 hoch.
  const els = viereckraum(RECHTECK);
  els.push({
    id: "rd1",
    type: "raum_daten",
    data: {
      geschossId: G,
      raumKey: RAUMKEY,
      deckenprofil: {
        bezug: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } },
        punkte: [
          { abstand_cm: 0, hoehe_cm: 100 },
          { abstand_cm: 100, hoehe_cm: 250 },
          { abstand_cm: 200, hoehe_cm: 250 },
          { abstand_cm: 300, hoehe_cm: 100 },
        ],
      },
    },
  });
  const raum = raumAus(els);
  const sz = baueRaumSzene(raum);
  assert.deepEqual(sz.flaechen.filter((f) => f.id?.startsWith("decke:")).map((f) => f.id).sort(), ["decke:0", "decke:1", "decke:2"]);
  assert.deepEqual(ecken(von(sz.flaechen, "decke:0").punkte), soll([[0, 0, 100], [400, 0, 100], [400, 100, 250], [0, 100, 250]]));
  assert.deepEqual(ecken(von(sz.flaechen, "decke:1").punkte), soll([[0, 100, 250], [400, 100, 250], [400, 200, 250], [0, 200, 250]]));
  assert.deepEqual(ecken(von(sz.flaechen, "decke:2").punkte), soll([[0, 200, 250], [400, 200, 250], [400, 300, 100], [0, 300, 100]]));
  // Schrägen je 4,0 * Wurzel(1² + 1,5²) = 4,0 * 1,802776 = 7,211103 m²; waagrecht 4 m².
  nah(inhalt_m2(von(sz.flaechen, "decke:0").punkte), 7.211103, 1e-5);
  nah(inhalt_m2(von(sz.flaechen, "decke:1").punkte), 4);
  // Giebelwand w2 (x = 400): Oberkante 100 → 250 → 250 → 100.
  assert.deepEqual(
    ecken(von(sz.flaechen, "wand:w2").punkte),
    soll([[400, 0, 0], [400, 300, 0], [400, 300, 100], [400, 200, 250], [400, 100, 250], [400, 0, 100]]),
  );
  const summe = sz.flaechen.reduce((s, f) => s + inhalt_m2(f.punkte), 0);
  nah(summe, raum.flaechen.reduce((s, f) => s + f.brutto_m2, 0), 1e-6);
});

test("Raum ohne Höhe: nur der Boden", () => {
  const raum = raumAus(viereckraum(RECHTECK, null));
  assert.ok(raum.hinweise.some((h) => h.startsWith("Raumhöhe fehlt")));
  const sz = baueRaumSzene(raum);
  assert.deepEqual(sz.flaechen.map((f) => f.id), ["boden"]);
  assert.equal(sz.linien.length, 0);
  assert.ok(sz.flaechen[0]!.punkte.every((p) => p.z === 0));
  const sz2 = baueRaumSzene(raum, { deckeAusblenden: true });
  assert.equal(sz2.flaechen.length, 1);
  assert.equal(sz2.linien.length, 0);
  // Auch in der Geschossszene nur der Boden.
  assert.equal(baueGeschossSzene([raum]).flaechen.length, 1);
});

test("Geschossszene: alle Flächen tragen den Raumschlüssel, Körper oben offen", () => {
  const raum = raumAus(viereckraum(RECHTECK));
  const sz = baueGeschossSzene([raum]);
  // Boden und vier Wände, keine Decke.
  assert.equal(sz.flaechen.length, 5);
  assert.ok(sz.flaechen.every((f) => f.id === RAUMID));
  assert.equal(sz.flaechen.filter((f) => f.punkte.every((p) => p.z === 250)).length, 0);
  // Marke mit dem Namen in der Mitte des Bodens.
  assert.equal(sz.marken.length, 1);
  assert.equal(sz.marken[0]!.text, "Raum 1");
  assert.equal(sz.marken[0]!.id, RAUMID);
  nah(sz.marken[0]!.ort.x, 200);
  nah(sz.marken[0]!.ort.y, 150);
  nah(sz.marken[0]!.ort.z, 0);
  assert.deepEqual(baueGeschossSzene([]), { flaechen: [], linien: [], marken: [] });
});

// ---------------------------------------------------------------- Eigene Wandhöhe
// Die 3D-Wand entsteht aus der 2D-Wandfläche; die eigene Wandhöhe (WandData.hoehe_cm) muss dort ankommen.

/** Trägt an einer Wand eine eigene Höhe ein. */
function mitWandhoehe(els: El[], wandId: string, hoehe_cm: number): El[] {
  return els.map((e) => {
    if (e.id !== wandId) return e;
    const d = e.data as { wand: object };
    return { ...e, data: { ...d, wand: { ...d.wand, hoehe_cm } } };
  });
}

test("Eigene Wandhöhe 120 an w1: Wand endet bei z = 120, übrige bei 250, Decke bleibt bei 250", () => {
  const raum = raumAus(mitWandhoehe(viereckraum(RECHTECK), "w1", 120));
  const sz = baueRaumSzene(raum);
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w1").punkte), soll([[0, 0, 0], [400, 0, 0], [400, 0, 120], [0, 0, 120]]));
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w2").punkte), soll([[400, 0, 0], [400, 300, 0], [400, 300, 250], [400, 0, 250]]));
  assert.deepEqual(ecken(von(sz.flaechen, "decke:0").punkte), soll([[0, 0, 250], [400, 0, 250], [400, 300, 250], [0, 300, 250]]));
  // Wand w1 4,00 * 1,20 = 4,8 m²; Summe Boden 12 + Decke 12 + Wände 4,8 + 7,5 + 10 + 7,5 = 53,8 m².
  nah(inhalt_m2(von(sz.flaechen, "wand:w1").punkte), 4.8);
  const summe = sz.flaechen.reduce((s, f) => s + inhalt_m2(f.punkte), 0);
  nah(summe, 53.8);
  nah(summe, raum.flaechen.reduce((s, f) => s + f.brutto_m2, 0));
  // Auch in der Geschossszene: genau eine Wandfläche endet bei 120.
  const g = baueGeschossSzene([raum]);
  assert.equal(g.flaechen.filter((f) => Math.max(...f.punkte.map((p) => p.z)) === 120).length, 1);
  assert.equal(g.flaechen.filter((f) => Math.max(...f.punkte.map((p) => p.z)) === 250).length, 3);
});

test("Eigene Wandhöhe 120 mit Tür 200 hoch: Loch endet an der Wandoberkante", () => {
  const els = mitWandhoehe(viereckraum(RECHTECK), "w1", 120);
  els.push({
    id: "t1",
    type: "oeffnung",
    data: { geschossId: G, wandId: "w1", art: "tuer", abstand_cm: 100, breite_cm: 90, hoehe_cm: 200, bruestung_cm: null, aufschlag: 0 },
  });
  const w1 = von(baueRaumSzene(raumAus(els)).flaechen, "wand:w1");
  // Wand w1 läuft von (0,0) nach (400,0): Tür bei x = 100 … 190, vom Boden bis 120 (statt 200).
  assert.equal(w1.loecher?.length, 1);
  assert.deepEqual(ecken(w1.loecher![0]!), soll([[100, 0, 0], [190, 0, 0], [190, 0, 120], [100, 0, 120]]));
  nah(inhalt_m2(w1.loecher![0]!), 1.08);
});

test("Dachschräge und eigene Wandhöhe 150 am Giebel: Rechteck statt Trapez", () => {
  const els = mitWandhoehe(viereckraum(RECHTECK), "w2", 150);
  els.push({
    id: "rd1",
    type: "raum_daten",
    data: {
      geschossId: G,
      raumKey: RAUMKEY,
      deckenprofil: { bezug: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } }, punkte: [{ abstand_cm: 0, hoehe_cm: 100 }, { abstand_cm: 300, hoehe_cm: 250 }] },
    },
  });
  const sz = baueRaumSzene(raumAus(els));
  // Giebel w2 (x = 400) überall 150 hoch; der andere Giebel w4 bleibt Trapez 100 → 250; Decke bleibt geneigt.
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w2").punkte), soll([[400, 0, 0], [400, 300, 0], [400, 300, 150], [400, 0, 150]]));
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w4").punkte), soll([[0, 300, 0], [0, 0, 0], [0, 0, 100], [0, 300, 250]]));
  assert.deepEqual(ecken(von(sz.flaechen, "decke:0").punkte), soll([[0, 0, 100], [400, 0, 100], [400, 300, 250], [0, 300, 250]]));
  // 3,00 * 1,50 = 4,5 m²
  nah(inhalt_m2(von(sz.flaechen, "wand:w2").punkte), 4.5);
});

test("Raum ohne Höhe, eine Wand mit eigener Höhe: Boden und diese Wand", () => {
  const raum = raumAus(mitWandhoehe(viereckraum(RECHTECK, null), "w3", 120));
  const sz = baueRaumSzene(raum);
  assert.deepEqual(sz.flaechen.map((f) => f.id).sort(), ["boden", "wand:w3"]);
  // w3 läuft von (400,300) nach (0,300), 120 hoch.
  assert.deepEqual(ecken(von(sz.flaechen, "wand:w3").punkte), soll([[400, 300, 0], [0, 300, 0], [0, 300, 120], [400, 300, 120]]));
  // Keine Decke, auch nicht als Umriss.
  assert.equal(baueRaumSzene(raum, { deckeAusblenden: true }).linien.length, 0);
  assert.equal(baueGeschossSzene([raum]).flaechen.length, 2);
});

test("Fotos: entzerrtes Bild liegt auf seiner Wand, oben im Bild = oben an der Wand", () => {
  const r = raumAus(viereckraum(RECHTECK));
  assert.equal(baueRaumSzene(r).bilder, undefined, "ohne Fotos keine Bilder");
  const w1 = r.flaechen.find((f) => f.flaecheKey === "wand:w1")!;
  // Bild über die ganze Wand in Flächenkoordinaten (Breite 400, Höhe 250).
  const xs = w1.polygon.map((p) => p.x);
  const ys = w1.polygon.map((p) => p.y);
  const t = { url: "blob:test", x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), deckkraft: 0.6 };
  const sz = baueRaumSzene(r, { fotos: new Map([["wand:w1", [t]]]) });
  assert.equal(sz.bilder?.length, 1);
  const b = sz.bilder![0]!;
  assert.equal(b.url, "blob:test");
  assert.equal(b.deckkraft, 0.6);
  // Wand w1 liegt bei y = 0 von x = 0 bis 400, Höhe 250: Achse U waagrecht (400 cm), Achse V nach unten (−250 cm in z).
  nah(Math.hypot(b.achseU.x, b.achseU.y), 400);
  nah(b.achseU.z, 0);
  nah(b.ursprung.z, 250);
  nah(b.achseV.z, -250);
  nah(Math.hypot(b.achseV.x, b.achseV.y), 0);
  for (const p of [b.ursprung]) nah(p.y, 0);
  // Bildkoordinaten im Netz: Ecken oben haben t = 0, unten t = 1; s läuft von 0 bis 1.
  const nb = bildNetz(b)!;
  for (let i = 0; i < nb.orte.length / 3; i++) {
    const z = nb.orte[i * 3 + 2]!;
    const s = nb.uv[i * 2]!;
    const tt = nb.uv[i * 2 + 1]!;
    nah(tt, 1 - z / 250);
    assert.ok(s > -1e-9 && s < 1 + 1e-9);
  }
  // Ausgeblendete Decke bekommt kein Bild, die gewählte schon.
  const decke = new Map([["decke:0", [t]]]);
  assert.equal(baueRaumSzene(r, { fotos: decke, deckeAusblenden: true }).bilder, undefined);
  assert.equal(baueRaumSzene(r, { fotos: decke, deckeAusblenden: true, gewaehlteFlaeche: "decke:0" }).bilder?.length, 1);
});

test("Fotos in der Geschossansicht und als reine Fotoszene (Installation): Wände ja, Decke nein", () => {
  const r = raumAus(viereckraum(RECHTECK));
  const t = { url: "blob:w", x0: 0, y0: 0, x1: 100, y1: 100, deckkraft: 1 };
  const fotos = new Map([[r.raumKey, new Map([["wand:w1", [t]], ["decke:0", [t]]])]]);
  assert.equal(baueGeschossSzene([r]).bilder, undefined);
  assert.equal(baueGeschossSzene([r], fotos).bilder?.length, 1, "Geschoss ohne Decke");
  const nur = fotoSzene([r], fotos);
  assert.deepEqual(nur.flaechen, []);
  assert.equal(nur.bilder?.length, 1);
  assert.equal(fotoSzene([r], new Map()).bilder?.length, 0);
});

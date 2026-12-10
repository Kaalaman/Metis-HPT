import assert from "node:assert/strict";
import { test } from "node:test";
import { datenFuerTeilstueck, erbeWandflaechen } from "./erben.ts";
import type { WandStand } from "./erben.ts";
import type { FlaecheData } from "./model.ts";

// Nur künstliche Testwerte. Wand von (0,0) nach (400,0), 250 hoch: links = (0,0), rechts = (400,0).

const rechteckA = (x0: number, y0: number, b: number, h: number): { x: number; y: number }[] => [
  { x: x0, y: y0 },
  { x: x0 + b, y: y0 },
  { x: x0 + b, y: y0 + h },
  { x: x0, y: y0 + h },
];

const ALT: FlaecheData = {
  geschossId: "g1",
  raumKey: "r1",
  flaecheKey: "wand:w1",
  aufbauId: "a1",
  aussparungen: [
    { id: "links", name: "Nische links", punkte: rechteckA(20, 100, 60, 50) }, // x 20…80
    { id: "rechts", name: "Nische rechts", punkte: rechteckA(300, 100, 50, 50) }, // x 300…350
    { id: "mitte", name: "über der Teilung", punkte: rechteckA(180, 100, 60, 50) }, // x 180…240, Mitte 210
  ],
  verlegeplaene: {
    "0": { art: "platten", materialId: "m1", formatQuelle: "eigen", einstellungen: { l_mm: 600, b_mm: 300, start: { x: 250, y: 30 } } },
    "1": { art: "lattung", materialId: "m2", achsQuelle: "eigen", einstellungen: { achsabstand_mm: 500, start: { x: 0, y: 0 } } },
  },
};

const stand = (key: string, x0: number, x1: number, daten: FlaecheData | null = null, bodenY = 250): WandStand => ({
  flaecheKey: key,
  links: { x: x0, y: 0 },
  rechts: { x: x1, y: 0 },
  bodenY_cm: bodenY,
  daten,
});
const andere = [stand("wand:w2", 0, 0), stand("wand:w3", 0, 0)].map((s, i) => ({ ...s, links: { x: 400 * i, y: 0 }, rechts: { x: 400 * i, y: 300 } }));

test("Wand geteilt bei 200: beide Stücke erben Aufbau und Pläne, Aussparungen und Startpunkt nach Lage, beide markiert", () => {
  const vorher = [stand("wand:w1", 0, 400, ALT), ...andere];
  const nachher = [stand("wand:w1", 0, 200, ALT), stand("wand:neu", 200, 400), ...andere];
  const erbe = erbeWandflaechen({ vorher, nachher, alleNachher: nachher });
  assert.deepEqual(erbe.map((e) => `${e.vonFlaecheKey}>${e.flaecheKey}`), ["wand:w1>wand:w1", "wand:w1>wand:neu"]);
  const [a, b] = erbe.map((e) => e.daten) as [FlaecheData, FlaecheData];
  for (const d of [a, b]) {
    assert.equal(d.aufbauId, "a1");
    assert.equal(d.neuPruefen, true);
    assert.equal(d.raumKey, "r1");
    assert.deepEqual(Object.keys(d.verlegeplaene ?? {}), ["0", "1"]);
  }
  assert.equal(a.flaecheKey, "wand:w1");
  assert.equal(b.flaecheKey, "wand:neu");
  // Linkes Stück (0…200): Nische links bleibt, wo sie ist; die über der Teilung (Mitte 210) gehört nach rechts.
  assert.deepEqual(a.aussparungen.map((x) => x.id), ["links"]);
  assert.deepEqual(a.aussparungen[0]!.punkte, rechteckA(20, 100, 60, 50));
  // Rechtes Stück (200…400): um 200 nach links gerückt: 300 → 100; 180 → -20 (ungeteilt, ragt über den Rand).
  assert.deepEqual(b.aussparungen.map((x) => x.id), ["rechts", "mitte"]);
  assert.deepEqual(b.aussparungen[0]!.punkte, rechteckA(100, 100, 50, 50));
  assert.deepEqual(b.aussparungen[1]!.punkte, rechteckA(-20, 100, 60, 50));
  // Startpunkt des Plattenplans (x = 250) liegt im rechten Stück: dort 250 - 200 = 50; links auf die Vorgabe.
  const start = (d: FlaecheData, k: string): unknown => ((d.verlegeplaene![k] as { einstellungen: { start: unknown } }).einstellungen.start);
  assert.deepEqual(start(b, "0"), { x: 50, y: 30 });
  assert.deepEqual(start(a, "0"), { x: 0, y: 0 });
  // Startpunkt der Lattung (x = 0) liegt im linken Stück.
  assert.deepEqual(start(a, "1"), { x: 0, y: 0 });
  assert.deepEqual(start(b, "1"), { x: 0, y: 0 });
  // Übrige Einstellungen unverändert.
  assert.equal((a.verlegeplaene!["0"] as { einstellungen: { l_mm: number } }).einstellungen.l_mm, 600);
  assert.equal((b.verlegeplaene!["0"] as { materialId: string }).materialId, "m1");
  // Die alten Daten selbst bleiben unangetastet.
  assert.equal(ALT.neuPruefen, undefined);
  assert.equal(ALT.aussparungen.length, 3);
});

test("nichts zu tun: unveränderte Wand, und nach dem Erben ein zweiter Lauf", () => {
  const vorher = [stand("wand:w1", 0, 400, ALT), ...andere];
  assert.deepEqual(erbeWandflaechen({ vorher, nachher: vorher, alleNachher: vorher }), []);
  // Zweiter Lauf: Der gemerkte Stand ist jetzt der geteilte – nichts mehr.
  const geteilt = [stand("wand:w1", 0, 200, { ...ALT, neuPruefen: true }), stand("wand:neu", 200, 400, { ...ALT, flaecheKey: "wand:neu", neuPruefen: true }), ...andere];
  assert.deepEqual(erbeWandflaechen({ vorher: geteilt, nachher: geteilt, alleNachher: geteilt }), []);
});

test("Wand nur verkürzt (Maßänderung): nichts wird umgerechnet oder markiert", () => {
  const vorher = [stand("wand:w1", 0, 400, ALT), ...andere];
  const kurz = [stand("wand:w1", 0, 350, ALT), ...andere];
  assert.deepEqual(erbeWandflaechen({ vorher, nachher: kurz, alleNachher: kurz }), []);
  const vonLinks = [stand("wand:w1", 30, 400, ALT), ...andere];
  assert.deepEqual(erbeWandflaechen({ vorher, nachher: vonLinks, alleNachher: vonLinks }), []);
  // Verlängert oder verschoben: liegt nicht mehr auf der alten Kante.
  const lang = [stand("wand:w1", 0, 450, ALT), ...andere];
  assert.deepEqual(erbeWandflaechen({ vorher, nachher: lang, alleNachher: lang }), []);
});

test("Raum geteilt (neue Wand stößt bei 150 an): das Stück im Raum wird umgerechnet, das Stück im anderen Raum erbt nichts", () => {
  const vorher = [stand("wand:w1", 0, 400, ALT), ...andere];
  // Der Raum behält 150…400; 0…150 gehört jetzt zum neuen Nachbarraum (nur in alleNachher).
  const nachher = [stand("wand:w1", 150, 400, ALT), stand("wand:trenn", 0, 0)];
  const alle = [...nachher, stand("wand:w1", 0, 150)];
  const erbe = erbeWandflaechen({ vorher, nachher, alleNachher: alle });
  assert.equal(erbe.length, 1);
  const d = erbe[0]!.daten;
  assert.equal(d.flaecheKey, "wand:w1");
  assert.equal(d.neuPruefen, true);
  // 300 → 150, 180 → 30; die Nische links (20…80) liegt jetzt im anderen Raum und entfällt hier.
  assert.deepEqual(d.aussparungen.map((x) => x.id), ["rechts", "mitte"]);
  assert.deepEqual(d.aussparungen[0]!.punkte, rechteckA(150, 100, 50, 50));
  assert.deepEqual(d.aussparungen[1]!.punkte, rechteckA(30, 100, 60, 50));
});

test("nicht überschreiben: neues Stück hat schon Daten; altes Stück wurde schon von jemandem umgerechnet", () => {
  const vorher = [stand("wand:w1", 0, 400, ALT), ...andere];
  const eigene: FlaecheData = { geschossId: "g1", raumKey: "r1", flaecheKey: "wand:neu", aufbauId: "a9", aussparungen: [] };
  const schon: FlaecheData = { ...ALT, aussparungen: [], neuPruefen: true };
  const nachher = [stand("wand:w1", 0, 200, schon), stand("wand:neu", 200, 400, eigene), ...andere];
  assert.deepEqual(erbeWandflaechen({ vorher, nachher, alleNachher: nachher }), []);
});

test("Wand ohne gespeicherte Daten: nichts zu erben", () => {
  const vorher = [stand("wand:w1", 0, 400, null), ...andere];
  const nachher = [stand("wand:w1", 0, 200), stand("wand:neu", 200, 400), ...andere];
  assert.deepEqual(erbeWandflaechen({ vorher, nachher, alleNachher: nachher }), []);
});

test("drei Stücke und andere Wandhöhe: y wandert mit der Bodenlinie", () => {
  const vorher = [stand("wand:w1", 0, 400, ALT, 250), ...andere];
  const nachher = [stand("wand:w1", 0, 100, ALT, 250), stand("wand:n1", 100, 290, null, 200), stand("wand:n2", 290, 400, null, 250), ...andere];
  const erbe = erbeWandflaechen({ vorher, nachher, alleNachher: nachher });
  assert.deepEqual(erbe.map((e) => e.flaecheKey), ["wand:w1", "wand:n1", "wand:n2"]);
  // Mittleres Stück 100…290, Boden 50 höher im Bild (bodenY 200 statt 250): y - 50.
  const mitte = erbe[1]!.daten;
  assert.deepEqual(mitte.aussparungen.map((x) => x.id), ["mitte"]);
  assert.deepEqual(mitte.aussparungen[0]!.punkte, rechteckA(80, 50, 60, 50));
  assert.deepEqual((mitte.verlegeplaene!["0"] as { einstellungen: { start: unknown } }).einstellungen.start, { x: 150, y: -20 });
  assert.deepEqual(erbe[0]!.daten.aussparungen.map((x) => x.id), ["links"]);
  assert.deepEqual(erbe[2]!.daten.aussparungen.map((x) => x.id), ["rechts"]);
});

test("datenFuerTeilstueck: Daten ohne Pläne und mit unlesbaren Aussparungen", () => {
  const alt = { geschossId: "g1", raumKey: "r1", flaecheKey: "wand:w1", aufbauId: null, aussparungen: [{ id: "k", name: "kaputt", punkte: [] }] } as FlaecheData;
  const d = datenFuerTeilstueck(alt, { flaecheKey: "wand:x", x0: 0, x1: 100, dy: 0, letztes: true });
  assert.deepEqual(d, { geschossId: "g1", raumKey: "r1", flaecheKey: "wand:x", aufbauId: null, aussparungen: [], neuPruefen: true });
});

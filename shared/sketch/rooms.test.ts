import { test } from "node:test";
import assert from "node:assert/strict";
import { erkenneRaeume, erkenneRaeumeAusSegmenten, ordneRaeumeZu, seiteFuerInnenraum } from "./rooms.ts";
import type { WandSegment } from "./rooms.ts";
import { applyOps, fromElements, punktVerschieben, wandKetteAnlegen } from "./sketch.ts";
import { RAUM } from "./model.ts";
import type { RaumElement, WandData } from "./model.ts";
import { punktInPolygon, vec } from "./geometry.ts";
import type { Vec } from "./geometry.ts";

const nah = (a: number, b: number, tol = 1e-6): void => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);
const seg = (id: string, a: Vec, b: Vec, wand?: WandData): WandSegment => (wand ? { id, a, b, wand } : { id, a, b });

/** Geschlossener Zug aus Ecken; Wände heißen prefix1, prefix2, … */
function zug(prefix: string, ecken: Vec[], wand?: WandData): WandSegment[] {
  return ecken.map((p, i) => seg(`${prefix}${i + 1}`, p, ecken[(i + 1) % ecken.length]!, wand));
}

test("ein Rechteckraum 620 × 520", () => {
  const r = erkenneRaeumeAusSegmenten(zug("w", [vec(0, 0), vec(620, 0), vec(620, 520), vec(0, 520)]));
  assert.equal(r.length, 1);
  nah(r[0]!.flaeche_m2, 32.24);
  nah(r[0]!.umfang_cm, 2280);
  assert.deepEqual(r[0]!.wandIds, ["w1", "w2", "w3", "w4"]);
  assert.equal(r[0]!.schluessel, "w1|w2|w3|w4");
  assert.ok(punktInPolygon(r[0]!.labelPunkt, r[0]!.polygon));
});

test("Zeichenrichtung gegen den Uhrzeigersinn ergibt denselben Raum", () => {
  const r = erkenneRaeumeAusSegmenten(zug("w", [vec(0, 520), vec(620, 520), vec(620, 0), vec(0, 0)]));
  assert.equal(r.length, 1);
  nah(r[0]!.flaeche_m2, 32.24);
});

test("zwei Räume mit Trennwand (gemeinsame Punkte)", () => {
  const segs = [
    seg("oben1", vec(0, 0), vec(300, 0)),
    seg("oben2", vec(300, 0), vec(700, 0)),
    seg("rechts", vec(700, 0), vec(700, 400)),
    seg("unten2", vec(700, 400), vec(300, 400)),
    seg("unten1", vec(300, 400), vec(0, 400)),
    seg("links", vec(0, 400), vec(0, 0)),
    seg("trenn", vec(300, 0), vec(300, 400)),
  ];
  const r = erkenneRaeumeAusSegmenten(segs).sort((a, b) => a.flaeche_m2 - b.flaeche_m2);
  assert.equal(r.length, 2);
  nah(r[0]!.flaeche_m2, 12);
  nah(r[1]!.flaeche_m2, 16);
  assert.deepEqual(r[0]!.wandIds, ["links", "oben1", "trenn", "unten1"]);
  assert.deepEqual(r[1]!.wandIds, ["oben2", "rechts", "trenn", "unten2"]);
});

test("L-Form (nicht konvex)", () => {
  const l = [vec(0, 0), vec(600, 0), vec(600, 200), vec(200, 200), vec(200, 500), vec(0, 500)];
  const r = erkenneRaeumeAusSegmenten(zug("w", l));
  assert.equal(r.length, 1);
  nah(r[0]!.flaeche_m2, 18);
  nah(r[0]!.umfang_cm, 2200);
  assert.ok(punktInPolygon(r[0]!.labelPunkt, r[0]!.polygon));
});

test("schräge Wand: Trapez", () => {
  const r = erkenneRaeumeAusSegmenten(zug("w", [vec(0, 0), vec(400, 0), vec(300, 200), vec(0, 200)]));
  assert.equal(r.length, 1);
  nah(r[0]!.flaeche_m2, 7);
  nah(r[0]!.umfang_cm, 400 + Math.hypot(100, 200) + 300 + 200);
});

test("T-Stoß ohne gemeinsamen Punkt teilt den Raum", () => {
  const segs = [
    ...zug("w", [vec(0, 0), vec(700, 0), vec(700, 400), vec(0, 400)]),
    // Die Trennwand endet AUF den Linien von w1 und w3, ohne deren Punkte zu teilen.
    seg("trenn", vec(300, 0), vec(300, 400)),
  ];
  const r = erkenneRaeumeAusSegmenten(segs).sort((a, b) => a.flaeche_m2 - b.flaeche_m2);
  assert.equal(r.length, 2);
  nah(r[0]!.flaeche_m2, 12);
  nah(r[1]!.flaeche_m2, 16);
  // Beide Räume grenzen an die durchlaufenden Wände w1 und w3.
  assert.deepEqual(r[0]!.wandIds, ["trenn", "w1", "w3", "w4"]);
  assert.deepEqual(r[1]!.wandIds, ["trenn", "w1", "w2", "w3"]);
});

test("offener Wandzug und lose Enden ergeben keinen Raum", () => {
  const offen = [seg("a", vec(0, 0), vec(500, 0)), seg("b", vec(500, 0), vec(500, 400)), seg("c", vec(500, 400), vec(0, 400))];
  assert.equal(erkenneRaeumeAusSegmenten(offen).length, 0);
  // Ein Raum mit einer Wand, die frei in den Raum ragt, bleibt EIN Raum.
  const mitStummel = [...zug("w", [vec(0, 0), vec(500, 0), vec(500, 400), vec(0, 400)]), seg("stummel", vec(0, 200), vec(200, 200))];
  const r = erkenneRaeumeAusSegmenten(mitStummel);
  assert.equal(r.length, 1);
  nah(r[0]!.flaeche_m2, 20);
  assert.ok(!r[0]!.wandIds.includes("stummel"));
});

test("sich kreuzende Wände ohne gemeinsamen Punkt", () => {
  const segs = [...zug("w", [vec(0, 0), vec(400, 0), vec(400, 400), vec(0, 400)]), seg("h", vec(-50, 200), vec(450, 200)), seg("v", vec(200, -50), vec(200, 450))];
  const r = erkenneRaeumeAusSegmenten(segs);
  assert.equal(r.length, 4);
  for (const raum of r) nah(raum.flaeche_m2, 4);
});

test("Insel im Raum wird als Loch abgezogen", () => {
  const segs = [...zug("w", [vec(0, 0), vec(600, 0), vec(600, 600), vec(0, 600)]), ...zug("k", [vec(200, 200), vec(300, 200), vec(300, 300), vec(200, 300)])];
  const r = erkenneRaeumeAusSegmenten(segs).sort((a, b) => a.flaeche_m2 - b.flaeche_m2);
  assert.equal(r.length, 2);
  nah(r[0]!.flaeche_m2, 1);
  nah(r[1]!.flaeche_m2, 35);
  assert.equal(r[1]!.loecher.length, 1);
  const lp = r[1]!.labelPunkt;
  assert.ok(punktInPolygon(lp, r[1]!.polygon) && !punktInPolygon(lp, r[1]!.loecher[0]!));
});

test("lichte Fläche je Bezug und Seite", () => {
  const ecken = [vec(0, 0), vec(620, 0), vec(620, 520), vec(0, 520)];
  const aussenSeite = seiteFuerInnenraum(ecken);
  assert.equal(aussenSeite, -1);
  const wand = (bezug: WandData["bezug"], seite: 1 | -1): WandData => ({ dicke_cm: 20, hoehe_cm: null, bezug, seite });
  // Bezug innen, Körper außen: die Bezugslinie ist die lichte Kontur.
  nah(erkenneRaeumeAusSegmenten(zug("w", ecken, wand("innen", aussenSeite)))[0]!.flaeche_m2, 32.24);
  // Bezug Achse: ringsum 10 cm weniger.
  nah(erkenneRaeumeAusSegmenten(zug("w", ecken, wand("achse", aussenSeite)))[0]!.flaeche_m2, (600 * 500) / 10000);
  // Bezug außen: ringsum 20 cm weniger.
  const aussen = erkenneRaeumeAusSegmenten(zug("w", ecken, wand("aussen", aussenSeite)))[0]!;
  nah(aussen.flaeche_m2, (580 * 480) / 10000);
  nah(aussen.flaecheBezug_m2, 32.24);
  nah(aussen.umfang_cm, 2 * (580 + 480));
  // Bezug innen, aber Körper zeigt in den Raum: der Raum verliert die Wanddicke.
  nah(erkenneRaeumeAusSegmenten(zug("w", ecken, wand("innen", 1)))[0]!.flaeche_m2, (580 * 480) / 10000);
});

test("Trennwand mit Bezug innen: der Nachbarraum verliert die Wanddicke", () => {
  const aussen: WandData = { dicke_cm: 20, hoehe_cm: null, bezug: "innen", seite: -1 };
  const segs = [
    ...zug("w", [vec(0, 0), vec(700, 0), vec(700, 400), vec(0, 400)], aussen),
    // Von oben nach unten gezeichnet: Normale zeigt nach links (-x). seite -1 = Körper rechts (im rechten Raum).
    seg("trenn", vec(300, 0), vec(300, 400), { dicke_cm: 10, hoehe_cm: null, bezug: "innen", seite: -1 }),
  ];
  const r = erkenneRaeumeAusSegmenten(segs).sort((a, b) => a.flaeche_m2 - b.flaeche_m2);
  nah(r[0]!.flaeche_m2, 12); // linker Raum: Linie = seine Innenkante
  nah(r[1]!.flaeche_m2, (390 * 400) / 10000); // rechter Raum: 10 cm schmaler
});

test("Schlüssel überlebt das Verschieben von Punkten; Zuordnung gespeicherter Räume", () => {
  let n = 0;
  const neueId = (): string => `e${++n}`;
  let s = fromElements([], "g1");
  const k = wandKetteAnlegen(s, [vec(0, 0), vec(620, 0), vec(620, 520), vec(0, 520)], undefined, { schliessen: true, neueId });
  s = applyOps(s, k.ops);
  const vorher = erkenneRaeume(s);
  assert.equal(vorher.length, 1);
  const raumEl: RaumElement = { id: "r1", type: RAUM, data: { geschossId: "g1", name: "Wohnen", wandIds: vorher[0]!.wandIds, anker: vorher[0]!.labelPunkt } };
  s = applyOps(s, punktVerschieben(s, k.punktIds[2]!, 900, 700));
  const nachher = erkenneRaeume(s);
  assert.equal(nachher[0]!.schluessel, vorher[0]!.schluessel);
  assert.equal(ordneRaeumeZu(nachher, [raumEl]).get(nachher[0]!.schluessel)?.data.name, "Wohnen");
  // Wandmenge ändert sich (eine Wand ersetzt): Zuordnung über Überdeckung.
  const geaendert = { ...nachher[0]!, wandIds: [...nachher[0]!.wandIds.slice(0, 3), "neu"], schluessel: "anders" };
  assert.equal(ordneRaeumeZu([geaendert], [raumEl]).get("anders")?.id, "r1");
  // Ganz andere Wände: Zuordnung über den Ankerpunkt.
  const fremd = { ...nachher[0]!, wandIds: ["x", "y", "z"], schluessel: "x|y|z" };
  assert.equal(ordneRaeumeZu([fremd], [raumEl]).get("x|y|z")?.id, "r1");
});

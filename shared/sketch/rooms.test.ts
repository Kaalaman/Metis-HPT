import { test } from "node:test";
import assert from "node:assert/strict";
import { ankerFuer, erkenneRaeume, erkenneRaeumeAusSegmenten, festeId, ordneRaeume, ordneRaeumeZu, pflegeRaumElement, raumIdAusSchluessel, seiteFuerInnenraum } from "./rooms.ts";
import type { WandSegment } from "./rooms.ts";
import { applyOps, fromElements, linieAnlegen, linieTeilen, loeschen, punktVerschieben, wandKetteAnlegen } from "./sketch.ts";
import type { Sketch } from "./sketch.ts";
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

// ---------------------------------------------------------------- Raum-Identität

/** Rechteck 600 × 400 als Skizze; Wände e5 (oben), e6 (rechts), e7 (unten), e8 (links). */
function rechteckSkizze(): { s: Sketch; punktIds: string[]; linieIds: string[]; neueId: () => string } {
  let n = 0;
  const neueId = (): string => `e${++n}`;
  let s = fromElements([], "g1");
  const k = wandKetteAnlegen(s, [vec(0, 0), vec(600, 0), vec(600, 400), vec(0, 400)], undefined, { schliessen: true, neueId });
  s = applyOps(s, k.ops);
  return { s, punktIds: k.punktIds, linieIds: k.linieIds, neueId };
}

/** Raum-Element für den (einzigen) Raum der Skizze, wie es beim ersten Speichern entsteht. */
function elementFuer(s: Sketch, id: string, name = "Wohnen"): RaumElement {
  const r = erkenneRaeume(s)[0]!;
  return { id, type: RAUM, data: { geschossId: "g1", name, wandIds: [...r.wandIds], anker: ankerFuer(r) } };
}

test("feste ids: gleich bei gleichem Text, 16 Zeichen a–z/0–9, verschieden je Geschoss und Schlüssel", () => {
  const a = raumIdAusSchluessel("g1", "w1|w2|w3|w4");
  assert.equal(a, raumIdAusSchluessel("g1", "w1|w2|w3|w4"));
  assert.match(a, /^[0-9a-z]{16}$/);
  assert.notEqual(a, raumIdAusSchluessel("g2", "w1|w2|w3|w4"));
  assert.notEqual(a, raumIdAusSchluessel("g1", "w1|w2|w3|w5"));
  assert.notEqual(festeId("a"), festeId("b"));
});

test("Raum ohne Raum-Element: vorläufige id aus dem Schlüssel, nichts verwaist", () => {
  const { s } = rechteckSkizze();
  const erkannt = erkenneRaeume(s);
  const zu = ordneRaeume(erkannt, [], "g1");
  assert.equal(zu.raeume.length, 1);
  assert.equal(zu.raeume[0]!.element, null);
  assert.equal(zu.raeume[0]!.wie, null);
  assert.equal(zu.raeume[0]!.raumId, raumIdAusSchluessel("g1", erkannt[0]!.schluessel));
  assert.deepEqual(zu.verwaist, []);
});

test("Wand geteilt: derselbe Raum (Anker im Raum, große Überdeckung)", () => {
  const { s: s0, linieIds, neueId } = rechteckSkizze();
  const el = elementFuer(s0, "r1");
  const t = linieTeilen(s0, linieIds[0]!, 0.5, { neueId })!;
  const s = applyOps(s0, t.ops);
  const erkannt = erkenneRaeume(s);
  assert.equal(erkannt.length, 1);
  assert.equal(erkannt[0]!.wandIds.length, 5);
  assert.notEqual(erkannt[0]!.schluessel, erkenneRaeume(s0)[0]!.schluessel);
  const zu = ordneRaeume(erkannt, [el], "g1");
  assert.equal(zu.raeume[0]!.raumId, "r1");
  assert.equal(zu.raeume[0]!.wie, "anker");
  assert.deepEqual(zu.verwaist, []);
});

test("Ecke verschoben: gleiche Wandmenge, auch wenn der Anker nicht mehr im Raum liegt", () => {
  const { s: s0, punktIds } = rechteckSkizze();
  const el = elementFuer(s0, "r1");
  // Der Anker liegt bei etwa (300, 200). Raum auf einen schmalen Streifen oben zusammenschieben.
  let s = applyOps(s0, punktVerschieben(s0, punktIds[2]!, 600, 50));
  s = applyOps(s, punktVerschieben(s, punktIds[3]!, 0, 50));
  const erkannt = erkenneRaeume(s);
  const zu = ordneRaeume(erkannt, [el], "g1");
  assert.equal(zu.raeume[0]!.raumId, "r1");
  assert.equal(zu.raeume[0]!.wie, "waende");
  // Nachführen: neuer Anker im Raum, Wände unverändert.
  const neu = pflegeRaumElement(el, erkannt[0]!)!;
  assert.ok(punktInPolygon(neu.anker!, erkannt[0]!.polygon));
  assert.deepEqual(neu.wandIds, erkannt[0]!.wandIds);
  assert.equal(neu.name, "Wohnen");
  // Danach ist nichts mehr zu tun.
  assert.equal(pflegeRaumElement({ ...el, data: neu }, erkannt[0]!), null);
});

test("Wand ergänzt (Nische): derselbe Raum", () => {
  const { s: s0, linieIds, neueId } = rechteckSkizze();
  const el = elementFuer(s0, "r1");
  // Obere Wand zweimal teilen und das Mittelstück durch eine Nische nach oben ersetzen.
  const t1 = linieTeilen(s0, linieIds[0]!, 1 / 3, { neueId })!;
  let s = applyOps(s0, t1.ops);
  const t2 = linieTeilen(s, t1.neueLinieId, 0.5, { neueId })!;
  s = applyOps(s, t2.ops);
  s = applyOps(s, loeschen(s, [t1.neueLinieId]));
  const k = wandKetteAnlegen(s, [{ id: t1.punktId }, vec(200, -100), vec(400, -100), { id: t2.punktId }], undefined, { neueId });
  s = applyOps(s, k.ops);
  const erkannt = erkenneRaeume(s);
  assert.equal(erkannt.length, 1);
  nah(erkannt[0]!.flaecheBezug_m2, 24 + 2);
  const zu = ordneRaeume(erkannt, [el], "g1");
  assert.equal(zu.raeume[0]!.raumId, "r1");
  assert.deepEqual(zu.verwaist, []);
});

test("Raum durch neue Wand geteilt: der Teil mit dem Anker behält das Element, der andere ist neu", () => {
  const { s: s0, neueId } = rechteckSkizze();
  const el = elementFuer(s0, "r1");
  // Trennwand bei x = 200 (T-Stoß ohne gemeinsame Punkte): links 200 breit, rechts 400 breit (dort liegt der Anker).
  const l = linieAnlegen(s0, { a: vec(200, 0), b: vec(200, 400), art: "wand" }, { neueId });
  const s = applyOps(s0, l.ops);
  const erkannt = erkenneRaeume(s);
  assert.equal(erkannt.length, 2);
  const zu = ordneRaeume(erkannt, [el], "g1");
  const mit = zu.raeume.find((z) => z.element);
  const ohne = zu.raeume.find((z) => !z.element);
  assert.ok(mit && ohne);
  assert.equal(mit.raumId, "r1");
  nah(mit.raum.flaecheBezug_m2, 16);
  nah(ohne.raum.flaecheBezug_m2, 8);
  assert.equal(ohne.raumId, raumIdAusSchluessel("g1", ohne.raum.schluessel));
  assert.notEqual(ohne.raumId, "r1");
  assert.deepEqual(zu.verwaist, []);
});

test("zwei Räume verschmelzen: einer bleibt, der andere ist verwaist und kommt beim erneuten Trennen zurück", () => {
  const { s: s0, neueId } = rechteckSkizze();
  const l = linieAnlegen(s0, { a: vec(200, 0), b: vec(200, 400), art: "wand" }, { neueId });
  const getrennt = applyOps(s0, l.ops);
  const vorher = erkenneRaeume(getrennt);
  const links = vorher.find((r) => r.flaecheBezug_m2 < 10)!;
  const rechts = vorher.find((r) => r.flaecheBezug_m2 > 10)!;
  const elLinks: RaumElement = { id: "ra", type: RAUM, data: { geschossId: "g1", name: "Bad", wandIds: [...links.wandIds], anker: ankerFuer(links) } };
  const elRechts: RaumElement = { id: "rb", type: RAUM, data: { geschossId: "g1", name: "Wohnen", wandIds: [...rechts.wandIds], anker: ankerFuer(rechts) } };
  // Trennwand löschen: ein Raum.
  const eins = applyOps(getrennt, loeschen(getrennt, [l.linieId]));
  const erkannt = erkenneRaeume(eins);
  assert.equal(erkannt.length, 1);
  const zu = ordneRaeume(erkannt, [elLinks, elRechts], "g1");
  // Beide Anker liegen im Raum, beide Überdeckungen sind gleich: die kleinere id bleibt.
  assert.equal(zu.raeume[0]!.raumId, "ra");
  assert.deepEqual(zu.verwaist.map((e) => e.id), ["rb"]);
  // Nachgeführt (Wände des verschmolzenen Raums); das verwaiste Element bleibt, wie es ist.
  const gepflegt: RaumElement = { ...elLinks, data: pflegeRaumElement(elLinks, erkannt[0]!)! };
  // Wieder trennen: jedes Element bekommt seinen Teil zurück.
  const zu2 = ordneRaeume(vorher, [gepflegt, elRechts], "g1");
  assert.equal(zu2.raeume.find((z) => z.raum === links)!.raumId, "ra");
  assert.equal(zu2.raeume.find((z) => z.raum === rechts)!.raumId, "rb");
  assert.deepEqual(zu2.verwaist, []);
});

test("Raum verschwindet vorübergehend: Element verwaist, danach wieder derselbe Raum", () => {
  const { s: s0, linieIds, neueId } = rechteckSkizze();
  const el = elementFuer(s0, "r1");
  const offen = applyOps(s0, loeschen(s0, [linieIds[1]!]));
  const zuOffen = ordneRaeume(erkenneRaeume(offen), [el], "g1");
  assert.deepEqual(zuOffen.raeume, []);
  assert.deepEqual(zuOffen.verwaist.map((e) => e.id), ["r1"]);
  // Wand neu gezeichnet (neue id): Anker im Raum und 3 von 5 Wänden gemeinsam.
  const neu = linieAnlegen(offen, { a: vec(600, 0), b: vec(600, 400), art: "wand" }, { neueId });
  const zu = applyOps(offen, neu.ops);
  const erkannt = erkenneRaeume(zu);
  assert.equal(erkannt.length, 1);
  assert.equal(ordneRaeume(erkannt, [el], "g1").raeume[0]!.raumId, "r1");
});

test("Anker im Nachbarraum nach einer Verschiebung: die Wandmenge entscheidet, nicht der Anker", () => {
  // Zwei Räume nebeneinander; A hat ein Element, B keines. As Anker liegt (nach einer gedachten Verschiebung) in B.
  const segs = [...zug("a", [vec(0, 0), vec(300, 0), vec(300, 300), vec(0, 300)]), seg("b1", vec(300, 0), vec(700, 0)), seg("b2", vec(700, 0), vec(700, 300)), seg("b3", vec(700, 300), vec(300, 300))];
  const erkannt = erkenneRaeumeAusSegmenten(segs);
  const a = erkannt.find((r) => r.wandIds.includes("a1"))!;
  const b = erkannt.find((r) => r.wandIds.includes("b1"))!;
  const el: RaumElement = { id: "ra", type: RAUM, data: { geschossId: "g1", name: "A", wandIds: [...a.wandIds], anker: { x: 500, y: 150 } } };
  const zu = ordneRaeume(erkannt, [el], "g1");
  assert.equal(zu.raeume.find((z) => z.raum === a)!.raumId, "ra");
  assert.equal(zu.raeume.find((z) => z.raum === b)!.element, null);
  // Auch mit veralteter Wandmenge (eine Wand von A inzwischen geteilt) gewinnt die größere Überdeckung:
  // A: 4 von 5 Wänden = 0,8; B: Anker 0,5 + 1 von 7 Wänden.
  const alt: RaumElement = { ...el, data: { ...el.data, wandIds: ["a1", "a2", "a3", "a4", "a5"].filter((id) => id !== "a5") } };
  const aGeteilt = { ...a, wandIds: [...a.wandIds, "neu"].sort(), schluessel: [...a.wandIds, "neu"].sort().join("|") };
  const zu2 = ordneRaeume([aGeteilt, b], [alt], "g1");
  assert.equal(zu2.raeume[0]!.raumId, "ra");
  assert.equal(zu2.raeume[1]!.element, null);
});

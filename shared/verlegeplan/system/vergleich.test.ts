/**
 * Vergleichstests: neuer Rechenkern gegen das Original aus `docs/referenz/planer.html`
 * (geladen über ../referenz/lade.test.ts). Verglichen werden alle Kennzahlen, jedes Stück
 * (Lage, Länge, Art, Nummer), die Schnittlisten und der Wortlaut der Hinweise.
 *
 * Erwartung: bitgleich. Zufallsgenerator und Aufrufreihenfolge der Optimierung sind exakt
 * übernommen, deshalb gilt das auch mit eingeschalteter Optimierung.
 *
 * Bekannte, gewollte Abweichung (nicht Teil der verglichenen Fälle):
 *  - Ohne Leisten verlangt der neue Kern keine Leisten-Lieferlänge (Original: "Materialmaße
 *    unvollständig", wenn stripL fehlt, auch bei Systemen ohne Leisten).
 *
 * Mit METIS_VERGLEICH_TABELLE=1 wird je Fall eine Zeile Original | neu ausgegeben.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ladeReferenz, schlicht, type OrigErgebnis, type OrigHindernis, type OrigParameter, type OrigPunkt, type OrigRaum, type OrigSystem } from "../referenz/lade.test.ts";
import { gemeinsamerBedarf, planeSystem, type SystemErgebnis, type SystemRaum } from "./kern.ts";
import { ausOriginal } from "./original.test.ts";

const { Floor, defP, raeume } = ladeReferenz();

function raumNeu(r: OrigRaum): SystemRaum {
  const rect = (o: { x: number; y: number; w: number; h: number }): OrigPunkt[] => [
    { x: o.x, y: o.y },
    { x: o.x + o.w, y: o.y },
    { x: o.x + o.w, y: o.y + o.h },
    { x: o.x, y: o.y + o.h },
  ];
  return { punkte: r.pts, hindernisse: (r.obstacles ?? []).map((o: OrigHindernis) => (o.pts ? o.pts : rect(o as { x: number; y: number; w: number; h: number }))) };
}

/** Ergebnis des neuen Kerns in die Form des Originals bringen (nur die verglichenen Felder). */
function wieOriginal(n: SystemErgebnis): Record<string, unknown> {
  return {
    warn: n.hinweise,
    rip: n.laengsrest ? { hF: n.laengsrest.hF, hL: n.laengsrest.hL, fits: n.laengsrest.passt, used: n.laengsrest.genutzt, pooled: n.laengsrest.ausPool } : null,
    optInfo: n.optimierung ? { before: n.optimierung.vorher, after: n.optimierung.nachher, on: n.optimierung.an } : null,
    optS: n.leistenOptimierung ? { before: n.leistenOptimierung.vorher, after: n.leistenOptimierung.nachher } : null,
    narrow: { m: n.schmalster.m, what: n.schmalster.was },
    plateWaste: n.plattenVerschnittAnteil,
    firstRow: n.ersteReihe_mm,
    rowsP: n.reihenPlatten,
    rowsS: n.reihenLeisten,
    area: n.flaeche_m2,
    edge: n.umfang_m,
    lastRow: n.letzteReihe_mm,
    lastKind: n.letzteArt === "platte" ? "plate" : "strip",
    plateCount: n.plattenAnzahl,
    stripCount: n.leistenAnzahl,
    plateOrder: n.plattenBestellung,
    stripOrder: n.leistenBestellung,
    plateFull: n.plattenGanz,
    plateCutPieces: n.plattenZuschnitte,
    stripFull: n.leistenGanz,
    stripCutPieces: n.leistenZuschnitte,
    stripCutFrom: n.leistenAngeschnitten,
    stripMeters: n.leistenMeter,
    ruleStrips: n.leistenRichtwert,
    noStrips: n.ohneLeisten,
    butt: n.stumpf,
    plateCuts: n.plattenSchnittliste.map((x) => ({ k: x.nr, c: x.mass })),
    stripCuts: n.leistenSchnittliste.map((x) => ({ k: x.nr, c: x.mass })),
    plates: n.platten.map((x) => ({ u0: x.u0, u1: x.u1, v0: x.v0, v1: x.v1, len: x.len, h: x.h, part: x.teilbreite, type: x.type, seq: x.seq, nr: x.nr })),
    strips: n.leisten.map((x) => ({ u0: x.u0, u1: x.u1, v0: x.v0, v1: x.v1, len: x.len, h: x.h, full: x.full, seq: x.seq, nr: x.nr })),
    bands: n.baender.map((b) => ({ kind: b.art === "platte" ? "plate" : "strip", v0: b.v0, v1: b.v1, segs: b.abschnitte })),
    autoRow: n.autoErsteReihe_mm,
  };
}

function ausOrig(o: OrigErgebnis): Record<string, unknown> {
  const s = schlicht(o) as unknown as Record<string, unknown>;
  const aus: Record<string, unknown> = {};
  for (const k of Object.keys(wieOriginal0)) aus[k] = s[k];
  aus["bands"] = (s["bands"] as { kind: string; v0: number; v1: number; segs: unknown }[]).map((b) => ({ kind: b.kind, v0: b.v0, v1: b.v1, segs: b.segs }));
  aus["plates"] = (s["plates"] as Record<string, unknown>[]).map((x) => ({ u0: x["u0"], u1: x["u1"], v0: x["v0"], v1: x["v1"], len: x["len"], h: x["h"], part: x["part"], type: x["type"], seq: x["seq"], nr: x["nr"] }));
  aus["strips"] = (s["strips"] as Record<string, unknown>[]).map((x) => ({ u0: x["u0"], u1: x["u1"], v0: x["v0"], v1: x["v1"], len: x["len"], h: x["h"], full: x["full"], seq: x["seq"], nr: x["nr"] }));
  return aus;
}
/** Nur die Schlüsselliste der verglichenen Felder. */
const wieOriginal0: Record<string, true> = Object.fromEntries(
  [
    "warn", "rip", "optInfo", "optS", "narrow", "plateWaste", "firstRow", "rowsP", "rowsS", "area", "edge", "lastRow", "lastKind", "plateCount", "stripCount",
    "plateOrder", "stripOrder", "plateFull", "plateCutPieces", "stripFull", "stripCutPieces", "stripCutFrom", "stripMeters", "ruleStrips", "noStrips", "butt",
    "plateCuts", "stripCuts", "plates", "strips", "bands", "autoRow",
  ].map((k) => [k, true]),
);

const TABELLE = process.env["METIS_VERGLEICH_TABELLE"] === "1";
const zeilen: string[] = [];

function vergleiche(name: string, raum: OrigRaum): { o: OrigErgebnis; n: SystemErgebnis } {
  const sys = Floor.SYS[raum.params.system] ?? Floor.SYS["steico40"]!;
  const o = Floor.plan(raum);
  const { p, grenzen } = ausOriginal(raum.params, sys);
  const n = planeSystem(raumNeu(raum), p, grenzen);
  assert.equal(o.ok, true, `${name}: Original rechnet`);
  assert.equal(n.ok, true, `${name}: neuer Kern rechnet`);
  if (!n.ok) throw new Error("unreachable");
  const a = ausOrig(o);
  const b = JSON.parse(JSON.stringify(wieOriginal(n))) as Record<string, unknown>;
  for (const k of Object.keys(wieOriginal0)) assert.deepEqual(b[k], a[k], `${name}: ${k}`);
  if (TABELLE) {
    const f = (x: number): string => (Math.round(x * 1000) / 1000).toString();
    zeilen.push(
      `| ${name} | ${o.plateCount} / ${n.plattenAnzahl} | ${o.plateCutPieces} / ${n.plattenZuschnitte} | ${o.plateFull} / ${n.plattenGanz} | ${o.stripCount} / ${n.leistenAnzahl} | ${f(o.stripMeters)} / ${f(n.leistenMeter)} | ${f(o.plateWaste * 100)} / ${f(n.plattenVerschnittAnteil * 100)} | ${o.warn.length} / ${n.hinweise.length} | ${n.plattenReste.length} / ${n.leistenReste.length} |`,
    );
  }
  return { o, n };
}

const rechteck = (b: number, h: number): OrigPunkt[] => [
  { x: 0, y: 0 },
  { x: b, y: 0 },
  { x: b, y: h },
  { x: 0, y: h },
];
const FORMEN: Record<string, { pts: OrigPunkt[]; obstacles?: OrigHindernis[] }> = {
  Rechteck: { pts: rechteck(5000, 4000) },
  "Rechteck mit Hindernis": { pts: rechteck(5000, 4000), obstacles: [{ x: 2000, y: 1500, w: 600, h: 900 }] },
  "Rechteck mit Hindernis am Rand": { pts: rechteck(4200, 3100), obstacles: [{ x: -100, y: 1000, w: 500, h: 700 }] },
  "Schiefes Viereck": {
    pts: [
      { x: 0, y: 0 },
      { x: 4600, y: -250 },
      { x: 4900, y: 3700 },
      { x: -200, y: 3300 },
    ],
  },
  "L-Form": {
    pts: [
      { x: 0, y: 0 },
      { x: 6000, y: 0 },
      { x: 6000, y: 2500 },
      { x: 3200, y: 2500 },
      { x: 3200, y: 5200 },
      { x: 0, y: 5200 },
    ],
  },
  "Vieleck-Hindernis": {
    pts: rechteck(4800, 3600),
    obstacles: [
      {
        pts: [
          { x: 1800, y: 1200 },
          { x: 2600, y: 1400 },
          { x: 2300, y: 2200 },
        ],
      },
    ],
  },
};

type Aenderung = Partial<OrigParameter>;
const VARIANTEN: Record<string, { basis: "floor" | "base"; aenderung: Aenderung }> = {
  "Leisten, Vorgabe": { basis: "floor", aenderung: {} },
  "Leisten, Symmetrie aus": { basis: "floor", aenderung: { symm: false } },
  "Leisten, Reste aus": { basis: "floor", aenderung: { reuse: false } },
  "Leisten, Optimierung aus": { basis: "floor", aenderung: { opt: false, optStrip: false } },
  "Leisten, Randreihen getrennt": { basis: "floor", aenderung: { poolEdge: false } },
  "Leisten, ohne Längsrest": { basis: "floor", aenderung: { halves: false, symm: false, firstRow: 150 } },
  "Leisten, quer + gespiegelt": { basis: "floor", aenderung: { dielen: "y", flip: "1" } },
  "Leisten, Zuschlag 10 %, Schnitt 0": { basis: "floor", aenderung: { waste: 10, kerf: 0 } },
  "Leisten, Regeln verletzt": { basis: "floor", aenderung: { gap: 20, stripWall: 5, stripGap: 8, offPlate: 100, offStrip: 300, minEdgeRow: 200, symm: false, firstRow: 120 } },
  "Leisten, schmale Streifen vermeiden": { basis: "floor", aenderung: { avoidNarrow: true, narrowMin: 150 } },
  "Leisten, System steico60": { basis: "floor", aenderung: { system: "steico60", plateL: 1183, plateW: 363 } },
  "Leisten, System gutex40": {
    basis: "floor",
    aenderung: { system: "gutex40", plateL: 1170, plateW: 360, stripW: 54, stripWall: 20, stripGap: 2, offStrip: 1000, minEdgeRow: 120, firstRow: 360 },
  },
  "stumpf, Vorgabe": { basis: "base", aenderung: {} },
  "stumpf, Symmetrie an": { basis: "base", aenderung: { symm: true } },
  "stumpf, Reste aus": { basis: "base", aenderung: { reuse: false } },
  "stumpf, Optimierung aus": { basis: "base", aenderung: { opt: false } },
  "stumpf, quer, 1. Reihe 300": { basis: "base", aenderung: { dielen: "y", firstRow: 300 } },
};

test("Vergleich mit planer.html: eingebettete Räume (plan)", () => {
  assert.ok(raeume.length >= 8);
  for (const r of raeume) vergleiche(`Datensatz ${r.name}`, r);
});

for (const [form, geo] of Object.entries(FORMEN)) {
  test(`Vergleich mit planer.html: ${form}`, () => {
    for (const [variante, v] of Object.entries(VARIANTEN)) {
      const params = { ...defP[v.basis](), ...v.aenderung };
      vergleiche(`${form} · ${variante}`, { pts: geo.pts, obstacles: geo.obstacles ?? [], params });
    }
  });
}

test("Vergleich mit planer.html: flächenübergreifende Restnutzung (pooled)", () => {
  for (const art of ["_Floor", "_Base"]) {
    const liste = raeume.filter((r) => (r.name ?? "").endsWith(art));
    const orig = Floor.pooled(liste.map((r) => ({ r: Floor.plan(r), p: r.params })));
    const neu = gemeinsamerBedarf(
      liste.map((r) => {
        const { p, grenzen } = ausOriginal(r.params, Floor.SYS[r.params.system]!);
        const e = planeSystem(raumNeu(r), p, grenzen);
        assert.equal(e.ok, true);
        return e as SystemErgebnis;
      }),
    );
    assert.deepEqual({ plates: neu.platten, strips: neu.leisten }, schlicht(orig), art);
    if (TABELLE) zeilen.push(`| pooled ${art} | ${orig.plates} / ${neu.platten} | | | ${orig.strips} / ${neu.leisten} | | | | |`);
  }
});

test("Vergleich mit planer.html: Fehlerfälle", () => {
  const p = defP.floor();
  const sys = Floor.SYS["steico40"]!;
  const zuWenig: OrigRaum = { pts: [{ x: 0, y: 0 }, { x: 1000, y: 0 }], params: p };
  const o1 = Floor.plan(zuWenig);
  const n1 = planeSystem(raumNeu(zuWenig), ausOriginal(p, sys).p);
  assert.equal(o1.ok, false);
  assert.deepEqual(n1, { ok: false, grund: o1.warn[0] });
  const ohneMass: OrigRaum = { pts: rechteck(3000, 2000), params: { ...p, plateL: 0 } };
  const o2 = Floor.plan(ohneMass);
  const n2 = planeSystem(raumNeu(ohneMass), ausOriginal(ohneMass.params, sys).p);
  assert.deepEqual(n2, { ok: false, grund: o2.warn[0] });
});

test("Vergleichstabelle ausgeben", () => {
  if (!TABELLE) return;
  console.log("| Fall | Platten O/N | Zuschnitte O/N | ganze O/N | Leisten O/N | Leisten m O/N | Verschnitt % O/N | Hinweise O/N | Reste Platten/Leisten (nur neu) |");
  console.log("|---|---|---|---|---|---|---|---|---|");
  for (const z of zeilen) console.log(z);
});

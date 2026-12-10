import assert from "node:assert/strict";
import { test } from "node:test";
import { createSolver } from "../sketch/solver.ts";
import { eckeEinfuegen, eckeLoeschen, massIstwert, massName, mitMass } from "./aussparung.ts";
import { datenFuerTeilstueck } from "./erben.ts";
import { gueltigesAufmass, planZuFlaeche, raumFlaechen } from "./flaechen.ts";
import type { AufmassData, AussparungData, FlaecheData } from "./model.ts";
import type { Punkt } from "./poly.ts";
import { loeseAussparung, setzeMass } from "./skizze.ts";

// Nur künstliche Testwerte.

const P = (x: number, y: number): Punkt => ({ x, y });
const nah = (ist: number, soll: number, tol = 1e-6): void => {
  assert.ok(Math.abs(ist - soll) <= tol, `erwartet ${soll}, erhalten ${ist}`);
};
const rechteck = (b: number, t: number): Punkt[] => [P(0, 0), P(b, 0), P(b, t), P(0, t)];
const flaeche = (flaecheKey: string, aufmass: AufmassData | null, aussparungen: AussparungData[] = []): FlaecheData => ({
  geschossId: "g",
  raumKey: "r",
  flaecheKey,
  aufbauId: null,
  aussparungen,
  aufmass,
});

test("Aufmaß Boden: gemessenes Trapez ersetzt das Rechteck und zieht Wände, Decke und Rauminhalt mit", () => {
  const grund = rechteck(810, 700);
  // Rechte Wand unten 10 cm weiter: (810 + 820) / 2 · 700 = 570.500 cm² = 57,05 m².
  const aufmass: AufmassData = { punkte: [P(0, 0), P(810, 0), P(820, 700), P(0, 700)], grundlage: grund };
  const r = raumFlaechen({ punkte: grund, geschosshoehe_cm: 250, flaechen: [flaeche("boden", aufmass)] });
  nah(r.boden.flaeche_m2, 57.05);
  nah(r.boden.flaecheNetto_m2, 57.05);
  assert.equal(r.boden.rechteckig, false);
  assert.equal(r.boden.breite_cm, 820);
  assert.ok(r.boden.aufmass);
  nah(r.boden.aufmass.grundrissFlaeche_m2, 56.7);
  assert.equal(r.boden.aufmass.veraltet, false);
  assert.deepEqual(r.boden.aufmass.grundriss, grund);
  // Rauminhalt aus dem gemessenen Boden: 57,05 · 2,50 = 142,625 m³.
  assert.equal(r.bodenGemessen, true);
  nah(r.kennwerte.volumen_m3, 142.625);
  nah(r.kennwerte.bodenflaeche_m2, 57.05);
  // Decke folgt dem Boden (ohne eigenes Aufmaß).
  assert.equal(r.decken[0]!.aufmass, null);
  nah(r.decken[0]!.flaeche_m2, 57.05);
  // Wände: rechte Wand schräg √(10² + 700²), untere 820 cm, Umfang entsprechend.
  const laengen = r.waende.map((w) => w.laenge_cm).sort((a, b) => a - b);
  nah(laengen[0]!, 700, 0.01);
  nah(laengen[1]!, Math.hypot(10, 700), 0.01);
  nah(laengen[2]!, 810, 0.01);
  nah(laengen[3]!, 820, 0.01);
  nah(r.kennwerte.wandflaeche_m2, ((700 + Math.hypot(10, 700) + 810 + 820) * 250) / 1e4, 1e-3);
  // Ohne Aufmaß: alles aus dem Grundriss.
  const ohne = raumFlaechen({ punkte: grund, geschosshoehe_cm: 250 });
  assert.equal(ohne.bodenGemessen, false);
  nah(ohne.kennwerte.volumen_m3, 141.75);
});

test("Gemessener Boden mit eingefügter Ecke: Wand in zwei Flächen, Tür auf dem richtigen Stück", () => {
  const grund = rechteck(400, 300);
  // Raumkante 0 läuft (0,0) → (400,0); Tür ab 250 cm.
  const kanten = [{ wandId: "w0", oeffnungen: [{ id: "t", art: "tuer" as const, abstand_cm: 250, breite_cm: 80, hoehe_cm: 200 }] }, { wandId: "w1" }, { wandId: "w2" }, { wandId: "w3" }];
  // Ecke bei (200, -5) eingefügt (Wand knickt nach außen); versatz y = 5.
  const aufmass: AufmassData = {
    punkte: [P(0, 5), P(200, 0), P(400, 5), P(400, 305), P(0, 305)],
    grundlage: grund,
    versatz: { x: 0, y: 5 },
    kanten: [0, 0, 1, 2, 3],
  };
  const r = raumFlaechen({ punkte: grund, geschosshoehe_cm: 250, kanten, flaechen: [flaeche("boden", aufmass)] });
  assert.equal(r.bodenGemessen, true);
  assert.deepEqual(
    r.waende.map((w) => w.key),
    ["wand:w0", "wand:w0:1", "wand:w1", "wand:w2", "wand:w3"],
  );
  assert.deepEqual(
    r.waende.map((w) => w.grundrissKante),
    [0, 0, 1, 2, 3],
  );
  assert.deepEqual(
    r.waende.map((w) => w.name),
    ["Wand 1 · Teil 1", "Wand 1 · Teil 2", "Wand 2", "Wand 3", "Wand 4"],
  );
  // Erstes Stück ≈ 200,06 cm: Tür (250) liegt im zweiten Stück bei ≈ 49,94 cm.
  assert.equal(r.waende[0]!.aussparungen.length, 0);
  assert.equal(r.waende[1]!.aussparungen.filter((a) => a.id === "t").length, 1);
  // Umriss im Grundriss-Koordinatensystem: die eingefügte Ecke liegt 5 cm über der Kante.
  assert.deepEqual(r.umriss[1], P(200, -5));
  // Ohne oder mit unbrauchbarer Liste (Aufmaß aus 0.13): Zuordnung nach der Lage, gleiches Ergebnis.
  for (const k of [undefined, [0, 9, 1, 2, 3]]) {
    const r2 = raumFlaechen({ punkte: grund, geschosshoehe_cm: 250, kanten, flaechen: [flaeche("boden", { ...aufmass, kanten: k })] });
    assert.equal(r2.bodenGemessen, true);
    assert.deepEqual(
      r2.waende.map((w) => w.key),
      ["wand:w0", "wand:w0:1", "wand:w1", "wand:w2", "wand:w3"],
    );
  }
});

test("Aufmaß: Versatz verschiebt Öffnungen und Abbildung, geänderter Grundriss wird gemeldet", () => {
  const grund = rechteck(400, 300);
  // Linke obere Ecke 10 cm nach links gemessen: Fläche um 10 nach rechts verschoben (versatz.x = 10).
  const aufmass: AufmassData = { punkte: [P(0, 0), P(410, 0), P(410, 300), P(10, 300)], grundlage: grund, versatz: { x: 10, y: 0 } };
  const r = raumFlaechen({ punkte: grund, geschosshoehe_cm: 250, flaechen: [flaeche("boden", aufmass)] });
  assert.deepEqual(planZuFlaeche(r.boden.abbildung, P(0, 0)), P(10, 0));
  assert.deepEqual(r.boden.aufmass?.grundriss[0], P(10, 0));
  // (400 + 410) / 2 · 300 = 121.500 cm²
  nah(r.boden.flaeche_m2, 12.15);
  // Grundriss danach geändert: Aufmaß gilt weiter, Meldung „veraltet“.
  const r2 = raumFlaechen({ punkte: rechteck(420, 300), geschosshoehe_cm: 250, flaechen: [flaeche("boden", aufmass)] });
  nah(r2.boden.flaeche_m2, 12.15);
  assert.equal(r2.boden.aufmass?.veraltet, true);
});

test("Aufmaß Wand: Tür rückt mit dem Versatz, Boden der Ansicht ebenso", () => {
  const grund = rechteck(400, 300);
  const kanten = [{ wandId: "w0", oeffnungen: [{ id: "t", art: "tuer" as const, abstand_cm: 150, breite_cm: 100, hoehe_cm: 200 }] }];
  const ohne = raumFlaechen({ punkte: grund, geschosshoehe_cm: 250, kanten });
  const w0 = ohne.waende[0]!;
  const tuer0 = w0.aussparungen.find((a) => a.id === "t")!;
  const aufmass: AufmassData = { punkte: w0.punkte.map((p) => P(p.x + 5, p.y + 2)), grundlage: w0.punkte, versatz: { x: 5, y: 2 } };
  const mit = raumFlaechen({ punkte: grund, geschosshoehe_cm: 250, kanten, flaechen: [flaeche(w0.key, aufmass)] });
  const w = mit.waende[0]!;
  const tuer = w.aussparungen.find((a) => a.id === "t")!;
  assert.deepEqual(
    tuer.punkte,
    tuer0.punkte.map((p) => P(p.x + 5, p.y + 2)),
  );
  assert.equal(w.bodenY_cm, w0.bodenY_cm + 2);
  nah(w.flaecheNetto_m2, w0.flaecheNetto_m2);
});

test("Aufmaß: ungültige Formen gelten nicht; beim Teilen einer Wand entfällt das Aufmaß", () => {
  const grund = rechteck(400, 300);
  assert.equal(gueltigesAufmass({ punkte: [P(0, 0), P(1, 1)], grundlage: grund }), null);
  // Selbstüberschneidung (Schleife)
  assert.equal(gueltigesAufmass({ punkte: [P(0, 0), P(400, 300), P(400, 0), P(0, 300)], grundlage: grund }), null);
  const r = raumFlaechen({ punkte: grund, geschosshoehe_cm: 250, flaechen: [flaeche("boden", { punkte: [P(0, 0), P(1, 1)], grundlage: grund })] });
  assert.equal(r.boden.aufmass, null);
  nah(r.boden.flaeche_m2, 12);
  const teil = datenFuerTeilstueck(flaeche("wand:w0", { punkte: rechteck(400, 250), grundlage: rechteck(400, 250) }), { flaecheKey: "wand:w0", x0: 0, x1: 200, dy: 0, letztes: false });
  assert.equal("aufmass" in teil, false);
});

test("Diagonale: Istwert, Name, Ersetzen und Nachrücken beim Einfügen und Löschen von Ecken", () => {
  const a: AussparungData = { id: "u", name: "Umriss", punkte: rechteck(300, 400) };
  const d = { id: "d1", art: "diagonale" as const, von: 0, bis: 2, wert_cm: 500 };
  nah(massIstwert(a.punkte, d, { breite_cm: 300, hoehe_cm: 400 })!, 500); // 3-4-5
  assert.equal(massName(d), "Diagonale Ecke 1 – 3");
  const mit = mitMass(mitMass(a, d), { ...d, id: "d2", von: 2, bis: 0, wert_cm: 501 });
  assert.deepEqual(mit.masse, [{ ...d, id: "d2", von: 2, bis: 0, wert_cm: 501 }]);
  const ein = eckeEinfuegen(mitMass(a, d), 0, P(150, 0));
  assert.deepEqual(ein.masse, [{ ...d, von: 0, bis: 3 }]);
  assert.deepEqual(eckeLoeschen(mitMass(a, d), 2).masse, undefined);
});

test("Zeichenkern: Seiten und eine Diagonale legen ein schiefes Viereck fest", async () => {
  const solver = await createSolver();
  // Viereck 400 × 300 aus dem Grundriss; gemessen: Seiten 400 / 300 / 400 / 300, Diagonale 1–3 = 510 statt 500.
  let a: AussparungData = { id: "u", name: "Umriss", punkte: rechteck(400, 300) };
  const rahmen = { breite_cm: 400, hoehe_cm: 300 };
  for (const [kante, wert] of [
    [0, 400],
    [1, 300],
    [2, 400],
    [3, 300],
  ] as const) {
    const r = setzeMass(solver, a, rahmen, { id: `k${kante}`, art: "laenge", kante, wert_cm: wert });
    assert.ok(r.ok, r.meldung);
    a = r.aussparung;
  }
  const r = setzeMass(solver, a, rahmen, { id: "d", art: "diagonale", von: 0, bis: 2, wert_cm: 510 });
  assert.ok(r.ok, r.meldung);
  const p = r.aussparung.punkte;
  const l = (i: number, j: number): number => Math.hypot(p[j]!.x - p[i]!.x, p[j]!.y - p[i]!.y);
  nah(l(0, 2), 510, 1e-3);
  nah(l(0, 1), 400, 1e-3);
  nah(l(1, 2), 300, 1e-3);
  nah(l(2, 3), 400, 1e-3);
  nah(l(3, 0), 300, 1e-3);
  // Das Lösen hält die Maße weiter ein.
  const nochmal = loeseAussparung(solver, r.aussparung, rahmen);
  assert.ok(nochmal.ok);
});

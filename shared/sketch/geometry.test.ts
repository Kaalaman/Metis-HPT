import { test } from "node:test";
import assert from "node:assert/strict";
import {
  abstandZurGeradeMitVorzeichen,
  flaeche,
  flaecheMitVorzeichen,
  labelPunkt,
  normale,
  projektionAufStrecke,
  punktInPolygon,
  rechteckPolygon,
  richtungGrad,
  schnittGeraden,
  schnittStrecken,
  schwerpunkt,
  umfang,
  vec,
  versetzeLinie,
  versetzePolygonKanten,
  winkelZwischen,
} from "./geometry.ts";

const nah = (a: number, b: number, tol = 1e-6): void => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

test("Fläche und Umfang: Rechteck, Umlaufsinn", () => {
  const uhr = [vec(0, 0), vec(620, 0), vec(620, 520), vec(0, 520)];
  nah(flaecheMitVorzeichen(uhr), 620 * 520);
  nah(flaecheMitVorzeichen([...uhr].reverse()), -620 * 520);
  nah(flaeche([...uhr].reverse()), 620 * 520);
  nah(umfang(uhr), 2 * (620 + 520));
});

test("Fläche: Trapez mit schräger Seite und Dreieck", () => {
  nah(flaeche([vec(0, 0), vec(400, 0), vec(300, 200), vec(0, 200)]), ((400 + 300) / 2) * 200);
  nah(flaeche([vec(0, 0), vec(300, 0), vec(0, 400)]), 60000);
  nah(umfang([vec(0, 0), vec(300, 0), vec(0, 400)]), 1200);
});

test("Fläche, Schwerpunkt, Punkt-in-Polygon und Label: L-Form (nicht konvex)", () => {
  const l = [vec(0, 0), vec(600, 0), vec(600, 200), vec(200, 200), vec(200, 500), vec(0, 500)];
  nah(flaeche(l), 600 * 200 + 200 * 300);
  assert.equal(punktInPolygon(vec(100, 400), l), true);
  assert.equal(punktInPolygon(vec(400, 400), l), false);
  assert.equal(punktInPolygon(vec(-1, 10), l), false);
  const c = schwerpunkt(l);
  nah(c.x, (120000 * 300 + 60000 * 100) / 180000);
  nah(c.y, (120000 * 100 + 60000 * 350) / 180000);
  const p = labelPunkt(l);
  assert.equal(punktInPolygon(p, l), true);
});

test("Label-Punkt liegt auch bei U-Form innen (Schwerpunkt liegt dort außen)", () => {
  const hufeisen = [vec(0, 0), vec(100, 0), vec(100, 480), vec(500, 480), vec(500, 0), vec(600, 0), vec(600, 500), vec(0, 500)];
  assert.equal(punktInPolygon(schwerpunkt(hufeisen), hufeisen), false);
  const p = labelPunkt(hufeisen);
  assert.equal(punktInPolygon(p, hufeisen), true);
});

test("Projektion, Schnitt, Winkel (y nach unten)", () => {
  const pr = projektionAufStrecke(vec(50, 30), vec(0, 0), vec(100, 0));
  nah(pr.punkt.x, 50);
  nah(pr.abstand, 30);
  nah(pr.t, 0.5);
  nah(projektionAufStrecke(vec(150, 0), vec(0, 0), vec(100, 0)).t, 1);
  const s = schnittGeraden(vec(0, 0), vec(100, 100), vec(0, 100), vec(100, 0));
  assert.ok(s);
  nah(s.punkt.x, 50);
  nah(s.punkt.y, 50);
  assert.equal(schnittGeraden(vec(0, 0), vec(1, 0), vec(0, 5), vec(9, 5)), null);
  assert.equal(schnittStrecken(vec(0, 0), vec(10, 0), vec(20, -5), vec(20, 5)), null);
  // +90° zeigt nach unten; von "rechts" nach "unten" ist eine positive Drehung.
  nah(richtungGrad(vec(0, 1)), 90);
  nah(winkelZwischen(vec(1, 0), vec(0, 1)), 90);
  nah(winkelZwischen(vec(1, 0), vec(1, -1)), -45);
  // Normale liegt rechts der Laufrichtung: bei "nach rechts" also unten.
  nah(normale(vec(5, 0)).y, 1);
  nah(abstandZurGeradeMitVorzeichen(vec(10, 7), vec(0, 0), vec(100, 0)), 7);
});

test("Versatz von Linie und Polygonkanten", () => {
  const [a, b] = versetzeLinie(vec(0, 0), vec(100, 0), 20);
  nah(a.y, 20);
  nah(b.y, 20);
  const r = [vec(0, 0), vec(400, 0), vec(400, 300), vec(0, 300)];
  nah(flaeche(versetzePolygonKanten(r, [10, 10, 10, 10])), 380 * 280);
  // Gegenläufiger Umlauf: "nach innen" bleibt nach innen.
  nah(flaeche(versetzePolygonKanten([...r].reverse(), [10, 10, 10, 10])), 380 * 280);
  nah(flaeche(versetzePolygonKanten(r, [0, 20, 0, 0])), 380 * 300);
});

test("gedrehtes Rechteck", () => {
  const p = rechteckPolygon(vec(100, 100), 240, 95, 30);
  nah(flaeche(p), 240 * 95);
  nah(richtungGrad({ x: p[1]!.x - p[0]!.x, y: p[1]!.y - p[0]!.y }), 30);
});

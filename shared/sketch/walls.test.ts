import { test } from "node:test";
import assert from "node:assert/strict";
import { oeffnungGeometrie, wandKoerperAus, wandPolygonEinfach, wandVersaetze } from "./walls.ts";
import type { OeffnungData, WandData } from "./model.ts";
import { flaeche, vec } from "./geometry.ts";
import type { Vec } from "./geometry.ts";

const nah = (a: number, b: number, tol = 1e-6): void => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);
const hat = (poly: readonly Vec[], x: number, y: number): boolean => poly.some((p) => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6);
const wand = (bezug: WandData["bezug"], seite: 1 | -1, dicke = 20): WandData => ({ dicke_cm: dicke, hoehe_cm: null, bezug, seite });

test("Versätze je Bezug und Seite", () => {
  assert.deepEqual(wandVersaetze(wand("innen", 1)), { min: 0, max: 20, innen: 0, aussen: 20 });
  assert.deepEqual(wandVersaetze(wand("innen", -1)), { min: -20, max: 0, innen: 0, aussen: -20 });
  assert.deepEqual(wandVersaetze(wand("achse", 1)), { min: -10, max: 10, innen: -10, aussen: 10 });
  assert.deepEqual(wandVersaetze(wand("aussen", 1)), { min: -20, max: 0, innen: -20, aussen: 0 });
});

test("einfacher Wandkörper: Linie nach rechts, Seite 1 liegt unten (y nach unten)", () => {
  const p = wandPolygonEinfach(vec(0, 0), vec(300, 0), wand("innen", 1));
  nah(flaeche(p), 300 * 20);
  assert.ok(hat(p, 0, 0) && hat(p, 300, 0) && hat(p, 300, 20) && hat(p, 0, 20));
  const q = wandPolygonEinfach(vec(0, 0), vec(300, 0), wand("innen", -1));
  assert.ok(hat(q, 0, -20) && hat(q, 300, -20));
});

test("Gehrung an einer rechtwinkligen Ecke", () => {
  // Raum im Uhrzeigersinn, Körper außen (Seite -1): oben nach rechts, dann rechts nach unten.
  const k = wandKoerperAus([
    { id: "oben", a: vec(0, 0), b: vec(400, 0), wand: wand("innen", -1) },
    { id: "rechts", a: vec(400, 0), b: vec(400, 300), wand: wand("innen", -1) },
  ]);
  const oben = k.get("oben")!.polygon;
  const rechts = k.get("rechts")!.polygon;
  // Innenecke bleibt der gemeinsame Punkt, Außenecke liegt diagonal bei (420, -20).
  assert.ok(hat(oben, 400, 0) && hat(oben, 420, -20));
  assert.ok(hat(rechts, 400, 0) && hat(rechts, 420, -20));
  // Freie Enden bleiben gerade.
  assert.ok(hat(oben, 0, 0) && hat(oben, 0, -20));
  nah(flaeche(oben), 400 * 20 + 200);
  nah(flaeche(rechts), 300 * 20 + 200);
});

test("Gehrung bei schrägem Winkel: Außenkanten treffen sich auf der Winkelhalbierenden", () => {
  const k = wandKoerperAus([
    { id: "a", a: vec(0, 0), b: vec(400, 0), wand: wand("achse", 1) },
    { id: "b", a: vec(400, 0), b: vec(600, 200), wand: wand("achse", 1) },
  ]);
  const a = k.get("a")!.polygon;
  const b = k.get("b")!.polygon;
  // Beide Polygone teilen sich genau zwei Eckpunkte (die Gehrungslinie).
  const gemeinsam = a.filter((p) => hat(b, p.x, p.y));
  assert.equal(gemeinsam.length, 2);
  // Die Gehrungslinie geht bei Achsbezug und gleicher Dicke durch den gemeinsamen Punkt.
  nah((gemeinsam[0]!.x + gemeinsam[1]!.x) / 2, 400);
  nah((gemeinsam[0]!.y + gemeinsam[1]!.y) / 2, 0);
  // Gesamtfläche = Summe der Achslängen mal Dicke (Gehrung verschiebt nur die Teilung).
  nah(flaeche(a) + flaeche(b), (400 + Math.hypot(200, 200)) * 20, 1e-6);
});

test("fluchtende Wände bekommen gerade Enden", () => {
  const k = wandKoerperAus([
    { id: "a", a: vec(0, 0), b: vec(200, 0), wand: wand("achse", 1) },
    { id: "b", a: vec(200, 0), b: vec(500, 0), wand: wand("achse", 1) },
  ]);
  nah(flaeche(k.get("a")!.polygon), 200 * 20);
  nah(flaeche(k.get("b")!.polygon), 300 * 20);
});

test("T-Stoß mit gemeinsamem Punkt: drei Körper decken den Knoten lückenlos", () => {
  const k = wandKoerperAus([
    { id: "l", a: vec(0, 0), b: vec(300, 0), wand: wand("achse", 1) },
    { id: "r", a: vec(300, 0), b: vec(600, 0), wand: wand("achse", 1) },
    { id: "stiel", a: vec(300, 0), b: vec(300, 300), wand: wand("achse", 1) },
  ]);
  // Durchlaufende Wand 600 × 20, Stiel reicht ab deren Unterkante (y = 10) bis 300: zusammen ohne Überlappung.
  const summe = flaeche(k.get("l")!.polygon) + flaeche(k.get("r")!.polygon) + flaeche(k.get("stiel")!.polygon);
  nah(summe, 600 * 20 + 290 * 20);
  assert.ok(hat(k.get("stiel")!.polygon, 300, 0));
  assert.ok(hat(k.get("stiel")!.polygon, 290, 10) && hat(k.get("stiel")!.polygon, 310, 10));
});

test("T-Stoß ohne gemeinsamen Punkt: Stiel endet an der zugewandten Wandkante", () => {
  const k = wandKoerperAus([
    { id: "durch", a: vec(0, 0), b: vec(600, 0), wand: wand("achse", 1) },
    { id: "stiel", a: vec(300, 0), b: vec(300, 300), wand: wand("achse", 1, 10) },
  ]);
  const stiel = k.get("stiel")!.polygon;
  assert.ok(hat(stiel, 295, 10) && hat(stiel, 305, 10));
  nah(flaeche(stiel), 290 * 10);
  nah(flaeche(k.get("durch")!.polygon), 600 * 20);
});

test("Öffnung in der Wand: Lage, Ausschnitt, Aufschlag", () => {
  const o: OeffnungData = { geschossId: "g", wandId: "w", art: "tuer", abstand_cm: 45, breite_cm: 90, hoehe_cm: 200, bruestung_cm: null, aufschlag: 1 };
  const g = oeffnungGeometrie(vec(0, 0), vec(620, 0), wand("innen", -1), o);
  nah(g.start.x, 45);
  nah(g.ende.x, 135);
  nah(g.mitte.x, 90);
  nah(flaeche(g.polygon), 90 * 20);
  assert.equal(g.passt, true);
  // Aufschlag 1 = zur Seite der Normalen (unten); Scharnier auf der unteren Wandfläche (y = 0).
  assert.ok(g.aufschlag);
  nah(g.aufschlag.scharnier.y, 0);
  nah(g.aufschlag.offen.y, 90);
  nah(g.aufschlag.zu.x, 135);
  // Schräge Wand: Die Öffnung liegt entlang der Wandrichtung.
  const s = oeffnungGeometrie(vec(0, 0), vec(300, 400), wand("achse", 1), { ...o, aufschlag: 0 });
  nah(s.start.x, 27);
  nah(s.start.y, 36);
  assert.equal(s.aufschlag, null);
  // Zu breite Öffnung wird gemeldet und auf die Wand begrenzt.
  const zuBreit = oeffnungGeometrie(vec(0, 0), vec(60, 0), wand("achse", 1), o);
  assert.equal(zuBreit.passt, false);
  nah(zuBreit.abstand_cm, 0);
});

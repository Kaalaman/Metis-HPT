import assert from "node:assert/strict";
import { test } from "node:test";
import { ecken, type Vorlage } from "../../shared/ausbau/model.ts";
import { wandNachInnen, zielFlaechen } from "../src/drei/ziele.ts";
import { achseAusPunkten, achsPunkt, haengeAchsPunkt, setzeIn3D, winkelZurWand } from "../src/views/grundriss/ausbau/drei-setzen.ts";

// Nur künstliche Testwerte. Raum 0…400 × 0…300 (Bildschirm, y nach unten), Decke 250.
const raum = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }];
const vorlage = (o: Partial<Vorlage>): Vorlage => ({ id: "v", name: "T", art: "moebel", breite_cm: 100, tiefe_cm: 60, hoehe_cm: 80, hoehenbezug: "boden", unterkante_cm: 0, form: null, ...o });
const daten = (r: ReturnType<typeof setzeIn3D>) => {
  assert.ok(r.ok);
  return r.data;
};

test("Normale in den Raum und Drehung zur Wand", () => {
  assert.deepEqual(wandNachInnen({ x: 0, y: 0 }, { x: 400, y: 0 }, raum), { x: 0, y: 1 });
  assert.deepEqual(wandNachInnen({ x: 400, y: 0 }, { x: 0, y: 0 }, raum), { x: 0, y: 1 });
  assert.deepEqual(wandNachInnen({ x: 0, y: 0 }, { x: 0, y: 300 }, raum), { x: 1, y: 0 });
  assert.equal(winkelZurWand({ x: 0, y: 1 }), 0);
  assert.equal(winkelZurWand({ x: 1, y: 0 }), 270);
  assert.equal(winkelZurWand({ x: -1, y: 0 }), 90);
  assert.equal(winkelZurWand({ x: 0, y: -1 }), 180);
});

test("Einrichtung an der Wand: Rückseite an der Wand, ganz im Raum", () => {
  // linke Wand x = 0, Klick bei y 150 in 120 cm Höhe
  const d = daten(setzeIn3D(vorlage({}), "g", { x: 0, y: 150, z: 120 }, { art: "wand", innen: { x: 1, y: 0 } }, 250, 0, "Schrank 1"));
  assert.equal(d.x, 30);
  assert.equal(d.y, 150);
  assert.equal(d.winkel_grad, 270);
  assert.equal(d.unterkante_cm, 0); // Höhe aus der Vorlage, nicht aus dem Klick
  const e = ecken(d);
  // Rückseite (Ecken 0 und 1) liegt auf der Wand
  assert.ok(Math.abs(e[0]!.x) < 1e-9 && Math.abs(e[1]!.x) < 1e-9);
  assert.ok(e.every((p) => p.x >= -1e-9 && p.x <= 60 + 1e-9));
  // Oberschrank behält seine Unterkante aus der Vorlage
  const o = daten(setzeIn3D(vorlage({ unterkante_cm: 145, hoehe_cm: 70, tiefe_cm: 35 }), "g", { x: 200, y: 0, z: 30 }, { art: "wand", innen: { x: 0, y: 1 } }, 250, 0, "O"));
  assert.deepEqual([o.x, o.y, o.winkel_grad, o.unterkante_cm], [200, 17.5, 0, 145]);
});

test("Boden und Decke: Mitte am Punkt, gewählte Drehung; an der Decke hängt es", () => {
  const b = daten(setzeIn3D(vorlage({}), "g", { x: 120.04, y: 80, z: 0 }, { art: "boden" }, 250, 90, "T1"));
  assert.deepEqual([b.x, b.y, b.winkel_grad, b.unterkante_cm, b.hoehe_cm], [120, 80, 90, 0, 80]);
  const d = daten(setzeIn3D(vorlage({ hoehe_cm: 30 }), "g", { x: 100, y: 100, z: 240 }, { art: "decke" }, 240, 0, "L"));
  assert.deepEqual([d.unterkante_cm, d.hoehe_cm], [210, 30]);
});

test("Stütze reicht vom Boden bis zur Decke, auch bei Klick an die Wand", () => {
  const v = vorlage({ art: "stuetze", breite_cm: 24, tiefe_cm: 24, hoehe_cm: 250, hoehenbezug: "voll" });
  const s = daten(setzeIn3D(v, "g", { x: 400, y: 100, z: 50 }, { art: "wand", innen: { x: -1, y: 0 } }, 265, 0, "S"));
  assert.deepEqual([s.x, s.y, s.unterkante_cm, s.hoehe_cm], [388, 100, 0, 265]);
  const ohne = setzeIn3D(v, "g", { x: 100, y: 100, z: 0 }, { art: "boden" }, null, 0, "S");
  assert.equal(ohne.ok, false);
});

test("Nische: in die Wand hinein, Mitte auf Klickhöhe; nur an Wänden", () => {
  const v = vorlage({ art: "nische", breite_cm: 60, tiefe_cm: 15, hoehe_cm: 100, unterkante_cm: 100 });
  const n = daten(setzeIn3D(v, "g", { x: 200, y: 0, z: 140 }, { art: "wand", innen: { x: 0, y: 1 } }, 250, 0, "N"));
  assert.deepEqual([n.x, n.y, n.winkel_grad, n.unterkante_cm, n.hoehe_cm], [200, -7.5, 0, 90, 100]);
  assert.equal(setzeIn3D(v, "g", { x: 200, y: 50, z: 0 }, { art: "boden" }, 250, 0, "N").ok, false);
});

test("Achsenpunkte: Rohr liegt an der Fläche, Balken mit Oberkante an der Decke", () => {
  const rohr = vorlage({ art: "rohr", breite_cm: 200, tiefe_cm: 11, hoehe_cm: 11, unterkante_cm: 10 });
  assert.deepEqual(achsPunkt(rohr, { x: 50, y: 0, z: 40 }, { art: "wand", innen: { x: 0, y: 1 } }, 250), { x: 50, y: 5.5, z: 40 });
  assert.deepEqual(achsPunkt(rohr, { x: 50, y: 70, z: 0 }, { art: "boden" }, 250), { x: 50, y: 70, z: 5.5 });
  assert.deepEqual(achsPunkt(rohr, { x: 50, y: 70, z: 250 }, { art: "decke" }, 250), { x: 50, y: 70, z: 244.5 });

  // Rohr an der Wand entlang von x 50 nach 250, Klickhöhen 40 und 44 → waagrecht auf 42 (Mitte)
  const r = achseAusPunkten(rohr, "g", { x: 50, y: 5.5, z: 40 }, { x: 250, y: 5.5, z: 44 }, 250, "Rohr 1");
  assert.ok(r);
  assert.deepEqual([r.x, r.y, r.breite_cm, r.winkel_grad, r.unterkante_cm, r.hoehe_cm, r.hoehenbezug], [150, 5.5, 200, 0, 36.5, 11, "boden"]);
  // Senkrechtes Stück: kein Element
  assert.equal(achseAusPunkten(rohr, "g", { x: 50, y: 5.5, z: 40 }, { x: 50, y: 5.5, z: 140 }, 250, "Rohr 2"), null);

  const balken = vorlage({ art: "balken", breite_cm: 400, tiefe_cm: 12, hoehe_cm: 20, hoehenbezug: "decke" });
  const b = achseAusPunkten(balken, "g", achsPunkt(balken, { x: 0, y: 100, z: 120 }, { art: "wand", innen: { x: 1, y: 0 } }, 260), achsPunkt(balken, { x: 400, y: 100, z: 150 }, { art: "wand", innen: { x: -1, y: 0 } }, 260), 260, "B");
  assert.ok(b);
  assert.deepEqual([b.x, b.y, b.breite_cm, b.unterkante_cm, b.hoehe_cm], [200, 100, 388, 240, 20]);
});

test("Kette und Zielflächen mit Decken", () => {
  let k = haengeAchsPunkt([], { x: 0, y: 0, z: 10 });
  k = haengeAchsPunkt(k, { x: 0.2, y: 0, z: 10 });
  assert.equal(k.length, 1);
  const f = [{ x: 0, y: 0, z: 250 }, { x: 1, y: 0, z: 250 }, { x: 1, y: 1, z: 250 }];
  const ziele = [{ raumKey: "r", flaecheKey: "decke", art: "decke" as const, punkte: f, loecher: [] }];
  assert.equal(zielFlaechen(ziele, "x").length, 0);
  const mitDecke = zielFlaechen(ziele, "x", { decken: true });
  assert.equal(mitDecke.length, 1);
  assert.equal(mitDecke[0]!.nurVonUnten, true); // von oben durchlässig

});

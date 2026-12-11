import assert from "node:assert/strict";
import { test } from "node:test";
import { flaechenPunkt, wahlId, waehle } from "../src/drei/auswahl.ts";
import { ebene, quader, wandflaeche } from "../src/drei/bau.ts";
import { passeEin } from "../src/drei/kamera.ts";
import type { Kamera3 } from "../src/drei/kamera.ts";
import { baueNetz, bildNetz, strahlDreieck, strahlTreffer, verdeckt } from "../src/drei/netz.ts";
import { projiziere, sehstrahl, sichtVon } from "../src/drei/projektion.ts";
import { LEERE_SZENE } from "../src/drei/typen.ts";
import type { Szene, V3 } from "../src/drei/typen.ts";

// Nur künstliche Testwerte.

const G = { b: 900, h: 600 };
const F = "var(--surface)";
const szene = (teil: Partial<Szene>): Szene => ({ ...LEERE_SZENE, ...teil });
const RAUM = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }, { x: 0, y: 800 }];

test("Strahl gegen Dreieck: Treffer von beiden Seiten, daneben, parallel und hinter dem Ursprung", () => {
  const d = [0, 0, 0, 10, 0, 0, 0, 10, 0];
  assert.equal(strahlDreieck(2, 2, 5, 0, 0, -1, d, 0), 5);
  assert.equal(strahlDreieck(2, 2, -5, 0, 0, 1, d, 0), 5, "von der Rückseite");
  assert.equal(strahlDreieck(8, 8, 5, 0, 0, -1, d, 0), -1, "neben dem Dreieck");
  assert.equal(strahlDreieck(2, 2, 5, 1, 0, 0, d, 0), -1, "parallel zur Ebene");
  assert.equal(strahlDreieck(2, 2, 5, 0, 0, 1, d, 0), -1, "Dreieck liegt hinter dem Ursprung");
  // Nicht normierte Richtung: t zählt in Vielfachen der Richtung
  assert.equal(strahlDreieck(2, 2, 5, 0, 0, -2, d, 0), 2.5);
});

test("Netz: Flächen mit Löchern werden zerlegt, entartete entfallen, Umfang und Lot stimmen", () => {
  const wand = wandflaeche({ x: 0, y: 0 }, { x: 400, y: 0 }, 0, 250, 250, { id: "wand", fuellung: F, deckkraft: 0.5 }, [{ von_cm: 100, bis_cm: 190, z0: 0, z1: 200 }]);
  const netz = baueNetz(
    szene({
      flaechen: [{ fuellung: F, punkte: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }] }, wand, ebene(RAUM, 0, { id: "boden", fuellung: F, stumm: true })],
      linien: [{ id: "zug", punkte: [{ x: 0, y: 0, z: 0 }, { x: 300, y: 0, z: 0 }, { x: 300, y: 400, z: 0 }], farbe: "#000", gestrichelt: true }],
      marken: [{ id: "dose", ort: { x: 50, y: 60, z: 110 }, farbe: "#000", lot: true }, { ort: { x: NaN, y: 0, z: 0 }, farbe: "#000" }],
    }),
  );
  assert.equal(netz.flaechen.length, 2);
  const [w, b] = netz.flaechen as [(typeof netz.flaechen)[0], (typeof netz.flaechen)[0]];
  assert.equal(w.id, "wand");
  assert.equal(w.deckend, false);
  assert.equal(b.deckend, true);
  assert.equal(b.stumm, true);
  assert.equal(b.anzahl, 2);
  assert.equal(b.ab, w.anzahl);
  assert.equal(netz.orte.length, (w.anzahl + b.anzahl) * 9);
  // Umriss (4 Kanten) + Loch (4 Kanten)
  assert.equal(w.kanten.length, 8 * 6);
  assert.ok(Math.abs(Math.abs(w.ny) - 1) < 1e-9);
  // Linienzug in zwei Stücken mit fortlaufendem Weg, dazu das stumme Lot der Marke
  assert.deepEqual(netz.strecken.map((s) => [s.id, s.weg, s.lot, s.stumm]), [["zug", 0, false, false], ["zug", 300, false, false], ["dose", 0, true, true]]);
  assert.equal(netz.marken.length, 1);
  assert.deepEqual(netz.box, { min: { x: 0, y: 0, z: 0 }, max: { x: 1000, y: 800, z: 250 } });
  assert.equal(baueNetz(LEERE_SZENE).leer, true);
  assert.equal(baueNetz(LEERE_SZENE).box, null);
});

test("Sehstrahl: vorderste Fläche, durch das Fenster die Wand dahinter", () => {
  const vorn = wandflaeche({ x: 0, y: 400 }, { x: 600, y: 400 }, 0, 250, 250, { id: "vorn", fuellung: F }, [{ von_cm: 200, bis_cm: 400, z0: 80, z1: 200 }]);
  const hinten = wandflaeche({ x: -400, y: 0 }, { x: 1000, y: 0 }, -400, 900, 900, { id: "hinten", fuellung: F });
  const netz = baueNetz(szene({ flaechen: [hinten, vorn] }));
  const auge: V3 = { x: 300, y: 1500, z: 140 };
  const zu = (p: V3) => strahlTreffer(netz, auge, { x: p.x - auge.x, y: p.y - auge.y, z: p.z - auge.z });
  assert.equal(zu({ x: 300, y: 400, z: 140 })?.flaeche.id, "hinten", "Mitte des Fensters");
  assert.equal(zu({ x: 100, y: 400, z: 140 })?.flaeche.id, "vorn", "Wand neben dem Fenster");
  assert.equal(zu({ x: 300, y: 400, z: 40 })?.flaeche.id, "vorn", "Brüstung");
  assert.equal(zu({ x: 300, y: 400, z: 230 })?.flaeche.id, "vorn", "Sturz");
  // t = 1 liegt genau auf der vorderen Wand
  assert.ok(Math.abs(zu({ x: 100, y: 400, z: 140 })!.t - 1) < 1e-9);
  assert.equal(zu({ x: 300, y: 3000, z: 140 }), null, "von den Wänden weg");
  // Filter und Reichweite
  assert.equal(strahlTreffer(netz, auge, { x: -200, y: -1100, z: 0 }, (f) => f.id !== "vorn")?.flaeche.id, "hinten");
  assert.equal(strahlTreffer(netz, auge, { x: -200, y: -1100, z: 0 }, undefined, 0.5), null);
});

test("Verdeckung: nur deckende Flächen verdecken; ein Punkt auf einer Fläche ist nicht von ihr verdeckt", () => {
  const wand = (deckkraft?: number) => wandflaeche({ x: 0, y: 400 }, { x: 600, y: 400 }, 0, 250, 250, deckkraft === undefined ? { fuellung: F } : { fuellung: F, deckkraft });
  const boden = ebene(RAUM, 0, { fuellung: F });
  const auge: V3 = { x: 300, y: 1500, z: 400 };
  const netz = baueNetz(szene({ flaechen: [wand(), boden] }));
  assert.equal(verdeckt(netz, auge, { x: 300, y: 200, z: 0 }), true, "Bodenpunkt hinter der Wand");
  assert.equal(verdeckt(netz, auge, { x: 300, y: 600, z: 0 }), false, "Bodenpunkt vor der Wand (liegt auf dem Boden)");
  assert.equal(verdeckt(netz, auge, { x: 300, y: 400, z: 100 }), false, "Punkt auf der Wand");
  assert.equal(verdeckt(netz, auge, { x: 300, y: 395, z: 100 }), true, "Punkt 5 cm hinter der Wand");
  assert.equal(verdeckt(netz, auge, { x: 900, y: 200, z: 0 }), false, "neben der Wand vorbei");
  const glas = baueNetz(szene({ flaechen: [wand(0.5), boden] }));
  assert.equal(verdeckt(glas, auge, { x: 300, y: 200, z: 0 }), false, "durchscheinende Wand verdeckt nicht");
});

test("Auswahl: Klick durch das Fenster, stumm ist durchlässig, Fläche ohne id verdeckt", () => {
  const vorn = wandflaeche({ x: 0, y: 400 }, { x: 600, y: 400 }, 0, 250, 250, { id: "vorn", fuellung: F }, [{ von_cm: 200, bis_cm: 400, z0: 80, z1: 200 }]);
  const hinten = wandflaeche({ x: -400, y: 0 }, { x: 1000, y: 0 }, -400, 900, 900, { id: "hinten", fuellung: F });
  const k: Kamera3 = { ziel: { x: 300, y: 400, z: 125 }, azimut_grad: 90, hoehe_grad: 2, abstand_cm: 900 };
  const sicht = sichtVon(k, G);
  const klick = (s: Szene, p: V3) => {
    const b = projiziere(sicht, p)!;
    return wahlId(baueNetz(s), sicht, b.x, b.y);
  };
  const s = szene({ flaechen: [vorn, hinten] });
  assert.equal(klick(s, { x: 300, y: 400, z: 140 }), "hinten", "Mitte des Fensters");
  assert.equal(klick(s, { x: 100, y: 400, z: 140 }), "vorn", "Wand neben dem Fenster");
  assert.equal(klick(s, { x: 300, y: 400, z: 40 }), "vorn", "Brüstung");
  assert.equal(klick(s, { x: 300, y: 400, z: 230 }), "vorn", "Sturz");
  assert.equal(wahlId(baueNetz(s), sicht, 2, 2), "hinten");
  assert.equal(wahlId(baueNetz(szene({ flaechen: [vorn] })), sicht, 2, 2), null, "Klick ins Leere");
  assert.equal(waehle(baueNetz(szene({ flaechen: [vorn] })), sicht, 2, 2), null);
  // Reihenfolge in der Szene spielt keine Rolle
  assert.equal(klick(szene({ flaechen: [hinten, vorn] }), { x: 100, y: 400, z: 140 }), "vorn");
  const stumm = szene({ flaechen: [{ ...vorn, loecher: undefined, stumm: true }, hinten] });
  assert.equal(klick(stumm, { x: 100, y: 400, z: 140 }), "hinten");
  const ohneId = szene({ flaechen: [{ fuellung: F, punkte: vorn.punkte }, hinten] });
  assert.equal(klick(ohneId, { x: 100, y: 400, z: 140 }), null);
  const b = projiziere(sicht, { x: 100, y: 400, z: 140 })!;
  assert.deepEqual({ ...waehle(baueNetz(ohneId), sicht, b.x, b.y), tiefe: 0 }, { art: "flaeche", id: undefined, tiefe: 0 });
});

test("Auswahl: Schrank vor dem Boden aus jeder Richtung (Tiefe je Bildpunkt, nicht je Fläche)", () => {
  const s = szene({ flaechen: [...quader({ x: 800, y: 100 }, 100, 60, 0, 0, 200, { id: "schrank", fuellung: F }), ebene(RAUM, 0, { id: "boden", fuellung: F })] });
  const netz = baueNetz(s);
  for (const az of [20, 100, 160, 200, 250, 330]) {
    const sicht = sichtVon(passeEin(netz.box, G, az, 30), G);
    const oben = projiziere(sicht, { x: 800, y: 100, z: 200 })!;
    assert.equal(wahlId(netz, sicht, oben.x, oben.y), "schrank", `Deckel bei Azimut ${az}`);
    const frei = projiziere(sicht, { x: 300, y: 600, z: 0 })!;
    assert.equal(wahlId(netz, sicht, frei.x, frei.y), "boden", `Boden bei Azimut ${az}`);
  }
});

test("Auswahl: Fläche „nur von unten“ (Zielfläche an der Decke) ist von oben durchlässig", () => {
  const decke = { ...ebene(RAUM, 250, { id: "decke", fuellung: F }), nurVonUnten: true };
  const s = szene({ flaechen: [decke, ebene(RAUM, 0, { id: "boden", fuellung: F })] });
  const netz = baueNetz(s);
  const vonOben = sichtVon(passeEin(netz.box, G, 30, 30), G);
  const p = projiziere(vonOben, { x: 500, y: 400, z: 0 })!;
  assert.equal(wahlId(netz, vonOben, p.x, p.y), "boden");
  assert.equal(flaechenPunkt(netz, vonOben, p.x, p.y)?.id, "boden");
  // Auge unter der Decke (flache Kamera), Strahl nach oben: trifft die Decke.
  const k = passeEin(netz.box, G, 30, -30);
  const vonUnten = sichtVon(k, G);
  assert.ok(vonUnten.auge.z < 250);
  const q = projiziere(vonUnten, { x: 500, y: 400, z: 250 })!;
  assert.equal(flaechenPunkt(netz, vonUnten, q.x, q.y)?.id, "decke");
});

test("Auswahl: Linien und Marken mit Fangbereich vor der Fläche, verdeckte zählen nicht", () => {
  const s = szene({
    flaechen: [ebene(RAUM, 0, { id: "boden", fuellung: F })],
    linien: [
      { id: "rohr", punkte: [{ x: 100, y: 400, z: 0 }, { x: 900, y: 400, z: 0 }], farbe: "#00f", breite_px: 2 },
      { id: "unten", punkte: [{ x: 100, y: 600, z: -40 }, { x: 900, y: 600, z: -40 }], farbe: "#00f", breite_px: 2 },
    ],
    marken: [
      { id: "dose", ort: { x: 500, y: 200, z: 30 }, farbe: "#f00", radius_px: 6 },
      { id: "blass", ort: { x: 200, y: 200, z: 0 }, farbe: "#f00", stumm: true },
      { id: "keller", ort: { x: 700, y: 200, z: -50 }, farbe: "#f00" },
    ],
  });
  const netz = baueNetz(s);
  const k: Kamera3 = { ziel: { x: 500, y: 400, z: 0 }, azimut_grad: 90, hoehe_grad: 90, abstand_cm: 3000 };
  const sicht = sichtVon(k, G);
  const rohr = projiziere(sicht, { x: 450, y: 400, z: 0 })!;
  assert.equal(wahlId(netz, sicht, rohr.x, rohr.y), "rohr");
  assert.equal(waehle(netz, sicht, rohr.x, rohr.y)?.art, "linie");
  assert.equal(wahlId(netz, sicht, rohr.x, rohr.y + 4), "rohr");
  assert.equal(wahlId(netz, sicht, rohr.x, rohr.y + 9), "boden");
  const dose = projiziere(sicht, { x: 500, y: 200, z: 30 })!;
  assert.equal(wahlId(netz, sicht, dose.x + 8, dose.y), "dose");
  assert.equal(wahlId(netz, sicht, dose.x + 14, dose.y), "boden");
  const blass = projiziere(sicht, { x: 200, y: 200, z: 0 })!;
  assert.equal(wahlId(netz, sicht, blass.x, blass.y), "boden", "stumme Marke");
  // Unter dem deckenden Boden: weder Linie noch Marke sind zu fassen
  const unten = projiziere(sicht, { x: 450, y: 600, z: -40 })!;
  assert.equal(wahlId(netz, sicht, unten.x, unten.y), "boden");
  const keller = projiziere(sicht, { x: 700, y: 200, z: -50 })!;
  assert.equal(wahlId(netz, sicht, keller.x, keller.y), "boden");
});

test("Auswahl: Der Sehstrahl beginnt an der Nahebene; Flächen hinter der Kamera zählen nicht", () => {
  const k: Kamera3 = { ziel: { x: 0, y: 0, z: 100 }, azimut_grad: 90, hoehe_grad: 20, abstand_cm: 500 };
  const sicht = sichtVon(k, G);
  const hinter = wandflaeche({ x: -100, y: sicht.auge.y + 500 }, { x: 100, y: sicht.auge.y + 500 }, 0, 600, 600, { id: "hinter", fuellung: F });
  const netz = baueNetz(szene({ flaechen: [hinter] }));
  assert.equal(wahlId(netz, sicht, G.b / 2, G.h / 2), null);
  // Der Sehstrahl durch die Bildmitte zeigt auf das Ziel
  const { ursprung, richtung } = sehstrahl(sicht, { x: G.b / 2, y: G.h / 2 });
  const t = 500;
  assert.ok(Math.abs(ursprung.x + richtung.x * t) < 1e-6 && Math.abs(ursprung.y + richtung.y * t) < 1e-6 && Math.abs(ursprung.z + richtung.z * t - 100) < 1e-6);
});

test("Bild auf einer Fläche: Bildkoordinaten aus schiefen Achsen, Löcher ausgespart, entartete Achsen verworfen", () => {
  // Parallelogramm-Achsen in der Ebene z = 0: U = (200, 0), V = (50, 100). Punkt (125, 50) = O + 0,5·U + 0,5·V.
  const b = { url: "x", punkte: [{ x: 0, y: 0, z: 0 }, { x: 250, y: 0, z: 0 }, { x: 250, y: 100, z: 0 }, { x: 0, y: 100, z: 0 }], ursprung: { x: 0, y: 0, z: 0 }, achseU: { x: 200, y: 0, z: 0 }, achseV: { x: 50, y: 100, z: 0 } };
  const nb = bildNetz(b)!;
  for (let i = 0; i < nb.orte.length / 3; i++) {
    const x = nb.orte[i * 3]!;
    const y = nb.orte[i * 3 + 1]!;
    // Rückwärts: x = 200 s + 50 t, y = 100 t
    const t = y / 100;
    const s = (x - 50 * t) / 200;
    assert.ok(Math.abs(nb.uv[i * 2]! - s) < 1e-9 && Math.abs(nb.uv[i * 2 + 1]! - t) < 1e-9);
  }
  assert.equal(nb.deckkraft, 1);
  const mitLoch = bildNetz({ ...b, loecher: [[{ x: 100, y: 20, z: 0 }, { x: 150, y: 20, z: 0 }, { x: 150, y: 80, z: 0 }, { x: 100, y: 80, z: 0 }]] })!;
  let inhalt = 0;
  for (let i = 0; i < mitLoch.orte.length; i += 9) {
    const o = mitLoch.orte;
    inhalt += Math.abs((o[i + 3]! - o[i]!) * (o[i + 7]! - o[i + 1]!) - (o[i + 6]! - o[i]!) * (o[i + 4]! - o[i + 1]!)) / 2;
  }
  assert.ok(Math.abs(inhalt - (250 * 100 - 50 * 60)) < 1e-6, `Fläche ohne Loch: ${inhalt}`);
  assert.equal(bildNetz({ ...b, achseV: { x: 400, y: 0, z: 0 } }), null, "Achsen parallel");
  const sz = baueNetz(szene({ bilder: [b] }));
  assert.equal(sz.bilder.length, 1);
  assert.equal(sz.leer, true, "Bilder allein machen die Szene nicht voll (sie sind nur Belag)");
});

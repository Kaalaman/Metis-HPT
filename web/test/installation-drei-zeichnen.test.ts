import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ebeneImAufbau,
  ebenenMeldung,
  haengeAn,
  leitungAusKette,
  leseZielId,
  punktInEbene,
  zielFlaechen,
  zielId,
} from "../src/views/installation/drei-zeichnen.ts";

// Nur künstliche Testwerte. Wand von außen nach innen: Mauerwerk 175 mm, Installationsebene 40 mm, Platte 15 mm.
const wand = [{ dicke_mm: 175 }, { dicke_mm: 40, installationsebene: true }, { dicke_mm: 15 }];

test("Tiefe der Installationsebene von der Raumseite aus", () => {
  // 15 mm Platte + halbe Installationsebene 20 mm = 35 mm = 3,5 cm
  assert.deepEqual(ebeneImAufbau("wand", wand), { ok: true, index: 1, tiefe_cm: 3.5 });
  // Installationsebene ganz innen: nur die halbe Dicke
  assert.deepEqual(ebeneImAufbau("boden", [{ dicke_mm: 200 }, { dicke_mm: 60, installationsebene: true }]), { ok: true, index: 1, tiefe_cm: 3 });
  // Mehrere: die dem Raum nächste gilt
  const zwei = [{ dicke_mm: 100, installationsebene: true }, { dicke_mm: 50, installationsebene: true }, { dicke_mm: 10 }];
  assert.deepEqual(ebeneImAufbau("wand", zwei), { ok: true, index: 1, tiefe_cm: 3.5 });
});

test("Ohne Aufbau, ohne Installationsebene oder an der Decke: Grund statt Punkt", () => {
  assert.deepEqual(ebeneImAufbau("wand", null), { ok: false, grund: "kein-aufbau" });
  assert.deepEqual(ebeneImAufbau("wand", [{ dicke_mm: 175 }]), { ok: false, grund: "keine-ebene" });
  assert.deepEqual(ebeneImAufbau("decke", wand), { ok: false, grund: "decke" });
  assert.match(ebenenMeldung("kein-aufbau", "Küche – Wand 1", null), /kein Aufbau gewählt/);
  assert.match(ebenenMeldung("keine-ebene", "Küche – Wand 1", "Holzständer"), /„Holzständer“ hat keine Installationsebene/);
});

test("Punkt wird in die Wand hinein bzw. in den Boden hinunter geschoben", () => {
  // Raum 0…400 × 0…300 (Uhrzeigersinn), Wand oben: Kante von (0,0) nach (400,0); der Raum liegt bei y > 0.
  const raum = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }];
  const oben = { art: "wand" as const, a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, raum };
  assert.deepEqual(punktInEbene({ x: 120, y: 0, z: 110 }, oben, 3.5), { x: 120, y: -3.5, z: 110 });
  // Kante andersherum: gleiche Seite (vom Raum weg)
  assert.deepEqual(punktInEbene({ x: 120, y: 0, z: 110 }, { ...oben, a: oben.b, b: oben.a }, 3.5), { x: 120, y: -3.5, z: 110 });
  // Rechte Wand: nach +x
  assert.deepEqual(punktInEbene({ x: 400, y: 50, z: 30 }, { art: "wand", a: { x: 400, y: 0 }, b: { x: 400, y: 300 }, raum }, 2), { x: 402, y: 50, z: 30 });
  assert.deepEqual(punktInEbene({ x: 120.04, y: 80, z: 0 }, { art: "boden" }, 3), { x: 120, y: 80, z: -3 });
});

test("Kette, Leitungsdaten und Zielflächen", () => {
  let k = haengeAn([], { x: 0, y: 0, z: 100 });
  k = haengeAn(k, { x: 0, y: 0.2, z: 100 }); // fast derselbe Punkt (Doppelklick): zählt nicht
  assert.equal(k.length, 1);
  assert.equal(leitungAusKette(k), null);
  k = haengeAn(k, { x: 0, y: 0, z: 30 }); // senkrecht an derselben Stelle
  assert.deepEqual(leitungAusKette(k), { punkte: [{ x: 0, y: 0 }, { x: 0, y: 0 }], hoehen_cm: [100, 30] });

  assert.equal(zielId("r1", "wand:w|2"), "ziel|r1|wand:w|2");
  assert.deepEqual(leseZielId("ziel|r1|wand:w|2"), { raumKey: "r1", flaecheKey: "wand:w|2" });
  assert.equal(leseZielId("abc"), null);
  const flaeche = [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 1, y: 1, z: 0 }];
  const z = zielFlaechen(
    [
      { raumKey: "r", flaecheKey: "boden", art: "boden", punkte: flaeche, loecher: [] },
      { raumKey: "r", flaecheKey: "decke:0", art: "decke", punkte: flaeche, loecher: [] },
    ],
    "red",
  );
  assert.deepEqual(z.map((f) => f.id), ["ziel|r|boden"]);
});

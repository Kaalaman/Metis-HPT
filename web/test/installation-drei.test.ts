import assert from "node:assert/strict";
import { test } from "node:test";
import { artVon } from "../../shared/installation/katalog.ts";
import { INST_HEIZKREIS, INST_LEITUNG, INST_PUNKT, type Gewerk, type InstElement } from "../../shared/installation/model.ts";
import { baueInstallationSzene, HEIZKREIS_Z_CM, NEBEN_DECKKRAFT } from "../src/views/installation/drei.ts";
import { neueLeitung, neuerHeizkreis, neuerPunkt } from "../src/views/installation/logik.ts";

// Nur künstliche Testwerte.

const G = "geschoss-test";
const ALLE: Record<Gewerk, boolean> = { el: true, wa: true, fb: true, lu: true };

function punkt(id: string, kennung: string, x: number, y: number, hoehe: number | null): InstElement {
  return { id, type: INST_PUNKT, data: { ...neuerPunkt(G, artVon(kennung)!, { x, y }, "Testpunkt " + id), hoehe_cm: hoehe } };
}
function leitung(id: string, kennung: string, punkte: { x: number; y: number }[], senkrecht: number | null = null): InstElement {
  return { id, type: INST_LEITUNG, data: { ...neueLeitung(G, artVon(kennung)!, punkte, "Testleitung " + id)!, senkrecht_cm: senkrecht } };
}

test("Symbol mit Montagehöhe: Marke auf der Höhe, mit Lot, in Gewerkfarbe", () => {
  const s = baueInstallationSzene({ elemente: [punkt("a", "el_steckdose", 120, 80, 105)], sichtbar: ALLE });
  assert.equal(s.marken.length, 1);
  const m = s.marken[0]!;
  assert.equal(m.id, "a");
  assert.deepEqual(m.ort, { x: 120, y: 80, z: 105 });
  assert.equal(m.lot, true);
  assert.notEqual(m.hohl, true);
  assert.equal(m.farbe, "var(--g-el)");
  assert.equal(s.symboleMitHoehe, 1);
  assert.equal(s.symboleOhneHoehe, 0);
});

test("Symbol ohne Höhe: hohl auf z = 0, ohne Lot; Höhe 0 ist eine Angabe", () => {
  const s = baueInstallationSzene({ elemente: [punkt("a", "wa_wc", 50, 60, null), punkt("b", "wa_dusche", 10, 20, 0)], sichtbar: ALLE });
  const a = s.marken.find((m) => m.id === "a")!;
  assert.deepEqual(a.ort, { x: 50, y: 60, z: 0 });
  assert.equal(a.hohl, true);
  assert.notEqual(a.lot, true);
  assert.equal(a.farbe, "var(--g-wa)");
  const b = s.marken.find((m) => m.id === "b")!;
  assert.equal(b.ort.z, 0);
  assert.notEqual(b.hohl, true);
  assert.notEqual(b.lot, true);
  assert.equal(s.symboleOhneHoehe, 1);
  assert.equal(s.symboleMitHoehe, 1);
});

test("Ausgeblendetes Gewerk fehlt in der Szene", () => {
  const elemente = [
    punkt("a", "el_steckdose", 0, 0, 30),
    punkt("b", "wa_wc", 100, 0, null),
    leitung("c", "wa_kaltwasser", [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]),
  ];
  const s = baueInstallationSzene({ elemente, sichtbar: { ...ALLE, wa: false } });
  assert.deepEqual(
    s.marken.map((m) => m.id),
    ["a"],
  );
  assert.equal(s.linien.length, 0);
  assert.equal(s.leitungen, 0);
  const alle = baueInstallationSzene({ elemente, sichtbar: ALLE });
  assert.deepEqual(alle.marken.map((m) => m.id).sort(), ["a", "b"]);
  assert.equal(alle.linien.length, 1);
});

test("Leitung: Linienzug auf z = 0, gestrichelt laut Katalog, senkrechtes Stück am ersten Punkt", () => {
  const weg = [
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: 200, y: 100 },
  ];
  const s = baueInstallationSzene({ elemente: [leitung("l1", "el_leitung", weg), leitung("l2", "el_leerrohr", weg, 240)], sichtbar: ALLE });
  const l1 = s.linien.filter((l) => l.id === "l1");
  assert.equal(l1.length, 1);
  assert.deepEqual(
    l1[0]!.punkte,
    weg.map((p) => ({ ...p, z: 0 })),
  );
  assert.notEqual(l1[0]!.gestrichelt, true);
  assert.equal(l1[0]!.farbe, "var(--g-el)");
  const l2 = s.linien.filter((l) => l.id === "l2");
  assert.equal(l2.length, 2);
  assert.ok(l2.every((l) => l.gestrichelt === true));
  assert.deepEqual(l2[1]!.punkte, [
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 240 },
  ]);
  assert.equal(s.leitungen, 2);
  assert.equal(s.flaechen.length, 0);
});

test("Heizkreis: Rand, Rohrverlauf und Zuleitung knapp über dem Boden", () => {
  const flaeche = [
    { x: 0, y: 0 },
    { x: 300, y: 0 },
    { x: 300, y: 200 },
    { x: 0, y: 200 },
  ];
  const daten = { ...neuerHeizkreis(G, flaeche, "Testkreis", null)!, verlegeabstand_cm: 20, randabstand_cm: 10, anschluss: { x: -50, y: 0 } };
  const s = baueInstallationSzene({ elemente: [{ id: "h1", type: INST_HEIZKREIS, data: daten }], sichtbar: ALLE });
  assert.ok(s.linien.length >= 4, "Rand, Rohr, Vorlauf, Rücklauf");
  assert.ok(s.linien.every((l) => l.id === "h1" && l.farbe === "var(--g-fb)" && l.punkte.every((p) => p.z === HEIZKREIS_Z_CM)));
  // Rand: geschlossen und gestrichelt.
  const rand = s.linien[0]!;
  assert.equal(rand.gestrichelt, true);
  assert.equal(rand.punkte.length, 5);
  assert.deepEqual(rand.punkte[0], rand.punkte[4]);
  // Rohrverlauf bleibt im Randabstand.
  const rohr = s.linien[1]!;
  assert.ok(rohr.punkte.length > 4);
  assert.ok(rohr.punkte.every((p) => p.x >= 10 - 1e-6 && p.x <= 290 + 1e-6 && p.y >= 10 - 1e-6 && p.y <= 190 + 1e-6));
  // Anschluss als Marke.
  assert.deepEqual(s.marken.map((m) => [m.id, m.ort.x, m.ort.y, m.ort.z]), [["h1", -50, 0, HEIZKREIS_Z_CM]]);
  // Ohne Verlegeabstand: nur der Rand.
  const ohne = baueInstallationSzene({ elemente: [{ id: "h2", type: INST_HEIZKREIS, data: neuerHeizkreis(G, flaeche, "Testkreis 2", null)! }], sichtbar: ALLE });
  assert.equal(ohne.linien.length, 1);
});

test("Aktive Ebene: andere Gewerke blasser und nicht anklickbar; Auswahl trägt den Namen", () => {
  const elemente = [
    punkt("a", "el_steckdose", 0, 0, 30),
    punkt("b", "lu_zuluftventil", 100, 0, 240),
    leitung("c", "lu_kanal_zuluft", [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]),
  ];
  const s = baueInstallationSzene({ elemente, sichtbar: ALLE, aktiv: "el", auswahl: new Set(["a"]) });
  const a = s.marken.find((m) => m.id === "a")!;
  assert.notEqual(a.stumm, true);
  assert.equal(a.text, "Testpunkt a");
  const b = s.marken.find((m) => m.id === "b")!;
  assert.equal(b.stumm, true);
  assert.equal(b.text, undefined);
  const c = s.linien.find((l) => l.id === "c")!;
  assert.equal(c.stumm, true);
  assert.equal(c.deckkraft, NEBEN_DECKKRAFT);
});

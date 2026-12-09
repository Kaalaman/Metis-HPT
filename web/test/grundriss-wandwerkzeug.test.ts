import assert from "node:assert/strict";
import { test } from "node:test";
import type { ElementOp } from "../../shared/element.ts";
import { applyOps, erkenneRaeume, fange, fangKontext, fromElements, wandKoerper, type BedingungData, type Sketch } from "../../shared/sketch/index.ts";
import {
  ketteAktiv,
  kettenStart,
  ketteUmkehren,
  LEERE_KETTE,
  seiteAusKette,
  setzePunkt,
  vorschauSeite,
  type Kette,
  type KettenPunkt,
  type KettenVorgabe,
} from "../src/views/grundriss/wandwerkzeug.ts";

const VORGABE: KettenVorgabe = { art: "wand", wand: { dicke_cm: 20, hoehe_cm: null, bezug: "innen", seite: -1 }, autoBedingungen: true };

/** Kleiner Fahrer: klickt Punkte wie die Oberfläche (mit Fang) und wendet die Ops an. */
function zeichner(vorgabe: KettenVorgabe = VORGABE) {
  let n = 0;
  const neueId = () => "e" + ++n;
  let s: Sketch = fromElements([], "g1");
  let k: Kette = LEERE_KETTE;
  const schritte: ElementOp[][] = [];
  const klick = (x: number, y: number) => {
    const start = kettenStart(s, k);
    const fang = fange({ x, y }, fangKontext(s, start ?? undefined), { radius_cm: 8 });
    const ziel: KettenPunkt = { x: fang.punkt.x, y: fang.punkt.y, fang };
    const r = setzePunkt(s, k, ziel, vorgabe, { neueId });
    s = applyOps(s, r.ops);
    k = r.geschlossen ? LEERE_KETTE : r.kette;
    if (r.ops.length) schritte.push(r.ops);
    return r;
  };
  return {
    klick,
    get s() {
      return s;
    },
    get k() {
      return k;
    },
    set k(v: Kette) {
      k = v;
    },
    schritte,
  };
}

const bedingungen = (s: Sketch): string[] => [...s.bedingungen.values()].map((b) => `${b.data.art}:${b.data.refs.join(",")}`);

test("Erster Klick merkt nur den Anfang", () => {
  const z = zeichner();
  const r = z.klick(0, 0);
  assert.equal(r.ops.length, 0);
  assert.ok(ketteAktiv(z.k));
  assert.deepEqual(kettenStart(z.s, z.k), { x: 0, y: 0 });
  assert.equal(z.s.punkte.size, 0);
});

test("Zweiter Klick legt eine Wand mit zwei Punkten und der Bedingung waagrecht an", () => {
  const z = zeichner();
  z.klick(0, 0);
  const r = z.klick(400, 0);
  assert.equal(z.s.punkte.size, 2);
  assert.equal(z.s.linien.size, 1);
  assert.equal(r.autoIds.length, 1);
  const linie = z.s.linien.get(r.linieId!)!;
  assert.equal(linie.data.art, "wand");
  assert.deepEqual(linie.data.wand, { dicke_cm: 20, hoehe_cm: null, bezug: "innen", seite: -1 });
  assert.deepEqual(bedingungen(z.s), [`waagrecht:${r.linieId}`]);
  assert.deepEqual(z.k.punktIds, [linie.data.a, linie.data.b]);
});

test("Die Kette teilt sich ihre Punkte", () => {
  const z = zeichner();
  z.klick(0, 0);
  const a = z.klick(400, 0);
  const b = z.klick(400, 300);
  assert.equal(z.s.punkte.size, 3);
  assert.equal(z.s.linien.get(b.linieId!)!.data.a, z.s.linien.get(a.linieId!)!.data.b);
  assert.ok(bedingungen(z.s).includes(`senkrecht:${b.linieId}`));
});

test("Klick auf den Anfang schließt den Raum; er wird erkannt und der Körper liegt außen", () => {
  const z = zeichner();
  z.klick(0, 0);
  z.klick(400, 0);
  z.klick(400, 300);
  z.klick(0, 300);
  const r = z.klick(0, 0);
  assert.equal(r.geschlossen, true);
  assert.equal(z.s.punkte.size, 4, "kein fünfter Punkt");
  assert.equal(z.s.linien.size, 4);
  assert.equal(ketteAktiv(z.k), false);
  const raeume = erkenneRaeume(z.s);
  assert.equal(raeume.length, 1);
  // Bezug innen und Körper außen: die lichte Fläche ist die gezeichnete.
  assert.equal(raeume[0]!.flaeche_m2, 12);
  for (const g of wandKoerper(z.s).values()) {
    for (const p of g.polygon) assert.ok(p.x <= 1e-9 || p.x >= 400 - 1e-9 || p.y <= 1e-9 || p.y >= 300 - 1e-9, "kein Wandkörper im Raum");
  }
});

test("Gegen den Uhrzeigersinn gezeichnet: die Seite aller Wände wird beim Weiterzeichnen umgestellt", () => {
  const z = zeichner();
  z.klick(0, 0);
  const erste = z.klick(0, 300);
  assert.equal(z.s.linien.get(erste.linieId!)!.data.wand!.seite, -1, "Vorgabe, solange die Kette gerade ist");
  const zweite = z.klick(400, 300);
  assert.equal(z.s.linien.get(zweite.linieId!)!.data.wand!.seite, 1);
  assert.equal(z.s.linien.get(erste.linieId!)!.data.wand!.seite, 1, "frühere Wand im selben Schritt korrigiert");
  assert.ok(zweite.ops.some((op) => op.id === erste.linieId), "die Korrektur steckt in den Ops des Schritts");
  z.klick(400, 0);
  z.klick(0, 0);
  assert.equal(erkenneRaeume(z.s)[0]!.flaeche_m2, 12);
});

test("Doppelklick auf derselben Stelle und Klick auf den letzten Punkt setzen nichts", () => {
  const z = zeichner();
  z.klick(0, 0);
  z.klick(400, 0);
  const vorher = z.k;
  const r = z.klick(400, 0);
  assert.equal(r.ops.length, 0);
  assert.equal(r.kette, vorher);
  assert.equal(z.s.linien.size, 1);
});

test("Eine neue Kette an einem vorhandenen Endpunkt verwendet dessen Punkt", () => {
  const z = zeichner();
  z.klick(0, 0);
  z.klick(400, 0);
  z.k = LEERE_KETTE;
  z.klick(400, 0);
  const r = z.klick(400, 300);
  assert.equal(z.s.punkte.size, 3);
  assert.ok(!bedingungen(z.s).some((b) => b.startsWith("deckungsgleich")), "gleiche id, also keine Bedingung nötig");
  assert.equal(r.kette.punktIds.length, 2);
  assert.equal(r.geschlossen, false);
});

test("Die Kette endet auch auf der Ecke einer anderen Wand; zurück auf den eigenen Anfang nach einer Wand geht nicht", () => {
  const z = zeichner();
  z.klick(0, 0);
  z.klick(400, 0);
  assert.equal(z.klick(0, 0).ops.length, 0, "keine doppelte Linie");
  z.k = LEERE_KETTE;
  // Neue Kette vom Wandende über zwei Ecken zurück zum Anfang der ersten Wand.
  z.klick(400, 0);
  z.klick(400, 300);
  z.klick(0, 300);
  const r = z.klick(0, 0);
  assert.equal(r.geschlossen, true);
  assert.equal(z.s.punkte.size, 4);
  assert.equal(erkenneRaeume(z.s).length, 1);
  for (const l of z.s.linien.values()) assert.equal(l.data.wand!.seite, -1);
});

test("Trennwand von Wand zu Wand: beide Enden bekommen „Punkt auf Linie“", () => {
  const z = zeichner();
  z.klick(0, 0);
  z.klick(400, 0);
  z.klick(400, 300);
  z.klick(0, 300);
  z.klick(0, 0);
  // Nicht in der Wandmitte ansetzen: dort gewinnt der Fang auf den Mittelpunkt (Bedingung mittig).
  z.klick(150, 0);
  const r = z.klick(150, 300);
  const neu = r.ops.filter((op) => op.op === "put" && op.type === "bedingung").map((op) => (op as { data: BedingungData }).data.art);
  assert.deepEqual(neu.sort(), ["punkt_auf_linie", "punkt_auf_linie", "senkrecht"]);
  assert.equal(erkenneRaeume(z.s).length, 2);
});

test("Ohne automatische Bedingungen entstehen nur Punkte und Linien", () => {
  const z = zeichner({ ...VORGABE, autoBedingungen: false });
  z.klick(0, 0);
  const r = z.klick(400, 0);
  assert.equal(r.autoIds.length, 0);
  assert.equal(z.s.bedingungen.size, 0);
});

test("Hilfslinie: kein Wandkörper, keine Wand-Eigenschaften", () => {
  const z = zeichner({ ...VORGABE, art: "hilfslinie" });
  z.klick(0, 0);
  const r = z.klick(0, 250);
  const l = z.s.linien.get(r.linieId!)!;
  assert.equal(l.data.art, "hilfslinie");
  assert.equal(l.data.wand, undefined);
  assert.equal(wandKoerper(z.s).size, 0);
});

test("Seite aus der Kette: gerade Kette behält die Vorgabe, sonst zählt der Umlaufsinn", () => {
  assert.equal(seiteAusKette([{ x: 0, y: 0 }, { x: 100, y: 0 }], 1), 1);
  assert.equal(seiteAusKette([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }], 1), 1);
  // rechts, dann nach unten = im Uhrzeigersinn auf dem Bildschirm
  assert.equal(seiteAusKette([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], 1), -1);
  assert.equal(seiteAusKette([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: -100 }], -1), 1);
});

test("Leertaste: die gewählte Seite gilt für die ganze Kette und wird nicht mehr automatisch geändert", () => {
  const z = zeichner();
  z.klick(0, 0);
  const erste = z.klick(400, 0);
  const um = ketteUmkehren(z.s, z.k, 1);
  assert.equal(um.ops.length, 1);
  assert.equal(um.kette.handSeite, true);
  const s2 = applyOps(z.s, um.ops);
  assert.equal(s2.linien.get(erste.linieId!)!.data.wand!.seite, 1);
  // Im Uhrzeigersinn weiter: ohne Leertaste wäre die Seite -1.
  assert.equal(vorschauSeite(s2, um.kette, { x: 400, y: 300 }, 1), 1);
  assert.equal(vorschauSeite(z.s, z.k, { x: 400, y: 300 }, 1), -1);
  const r = setzePunkt(s2, um.kette, { x: 400, y: 300 }, { ...VORGABE, wand: { ...VORGABE.wand, seite: 1 } });
  const neu = applyOps(s2, r.ops);
  assert.equal(neu.linien.get(r.linieId!)!.data.wand!.seite, 1);
  assert.equal(neu.linien.get(erste.linieId!)!.data.wand!.seite, 1);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { profilAusZweiHoehen } from "../../shared/raum/profil.ts";
import { fromElements, objektPolygon } from "../../shared/sketch/sketch.ts";
import { wandKoerper } from "../../shared/sketch/walls.ts";
import type { Flaeche3, V3 } from "../src/drei/typen.ts";
import { berechneRaeume } from "../src/modell/raumdaten.ts";
import {
  ANGEDEUTETE_WANDHOEHE_CM,
  baueGrundrissSzene,
  BLASS_DECKKRAFT,
  GLAS_DECKKRAFT,
  OBJEKT_DARSTELLHOEHE_CM,
  wandOberkante,
  type GrundrissSzene,
  type GrundrissSzenenOptionen,
} from "../src/views/grundriss/drei.ts";

// Nur künstliche Testwerte.

type El = { id: string; type: string; data: unknown };
const G = "g1";
const RAUM = "raum:w1|w2|w3|w4";
const nah = (ist: number, soll: number, tol = 1e-6): void => assert.ok(Math.abs(ist - soll) <= tol, `erwartet ${soll}, erhalten ${ist}`);

/** Viereck im Uhrzeigersinn (Bildschirm), Wände w1..w4 mit Körper nach außen (seite -1), Bezug innen, 20 cm dick. */
function viereck(ecken: readonly (readonly [number, number])[], geschosshoehe: number | null = 250): El[] {
  const els: El[] = [{ id: G, type: "geschoss", data: { name: "Testgeschoss", kuerzel: "T", reihenfolge: 0, ...(geschosshoehe == null ? {} : { hoehe_cm: geschosshoehe }) } }];
  ecken.forEach(([x, y], i) => els.push({ id: `p${i + 1}`, type: "punkt", data: { geschossId: G, x, y } }));
  const n = ecken.length;
  for (let i = 0; i < n; i++) {
    els.push({
      id: `w${i + 1}`,
      type: "linie",
      data: { geschossId: G, a: `p${i + 1}`, b: `p${((i + 1) % n) + 1}`, art: "wand", wand: { dicke_cm: 20, bezug: "innen", hoehe_cm: null, seite: -1 } },
    });
  }
  return els;
}
const RECHTECK = [
  [0, 0],
  [400, 0],
  [400, 300],
  [0, 300],
] as const;

function szeneAus(els: El[], opt?: GrundrissSzenenOptionen): GrundrissSzene {
  const geschoss = els.find((e) => e.id === G)!.data as { hoehe_cm?: number };
  return baueGrundrissSzene(
    { skizze: fromElements(els, G), geschosshoehe_cm: geschoss.hoehe_cm ?? null, raumHoehen: berechneRaeume(els).filter((r) => r.geschossId === G) },
    opt,
  );
}
const von = (s: GrundrissSzene, id: string): Flaeche3[] => s.flaechen.filter((f) => f.id === id);
const punkte = (fs: readonly Flaeche3[]): V3[] => fs.flatMap((f) => f.punkte);
const bereich = (ps: readonly V3[], k: "x" | "y" | "z"): [number, number] => [Math.min(...ps.map((p) => p[k])), Math.max(...ps.map((p) => p[k]))];
const istBereich = (ps: readonly V3[], k: "x" | "y" | "z", lo: number, hi: number): void => {
  const [a, b] = bereich(ps, k);
  assert.ok(Math.abs(a - lo) < 1e-6 && Math.abs(b - hi) < 1e-6, `${k}: erwartet ${lo} … ${hi}, erhalten ${a} … ${b}`);
};
/** Höchster Punkt der Flächen an einer Stelle im Grundriss. */
const hoeheAn = (fs: readonly Flaeche3[], x: number, y: number): number => {
  const z = punkte(fs)
    .filter((p) => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6)
    .map((p) => p.z);
  assert.ok(z.length > 0, `kein Punkt bei ${x}/${y}`);
  return Math.max(...z);
};

test("Rechteckraum: Wandkörper mit ids, Höhe = Geschosshöhe, Boden und Raumname", () => {
  const els = viereck(RECHTECK);
  const s = szeneAus(els);
  assert.equal(s.hoeheFehlt, false);
  assert.deepEqual(s.oeffnungenOhneHoehe, []);
  for (const id of ["w1", "w2", "w3", "w4"]) {
    const fs = von(s, id);
    // zwei Seiten + Deckel, keine Stirnflächen (alle Enden hängen an einer Ecke)
    assert.equal(fs.length, 3, `Flächen der Wand ${id}`);
    istBereich(punkte(fs), "z", 0, 250);
    assert.ok(fs.every((f) => f.stumm !== true && f.deckkraft === undefined));
  }
  // w1 läuft oben von (0,0) nach (400,0); der Körper liegt außen (y −20 … 0) und ist auf Gehrung geschnitten.
  const w1 = punkte(von(s, "w1"));
  istBereich(w1, "x", -20, 420);
  istBereich(w1, "y", -20, 0);
  // Der Deckel hat genau den Grundriss aus wandKoerper.
  const koerper = wandKoerper(fromElements(els, G)).get("w1")!.polygon;
  const deckel = von(s, "w1").find((f) => f.punkte.every((p) => p.z === 250))!;
  assert.deepEqual(
    deckel.punkte.map((p) => [p.x, p.y]),
    koerper.map((p) => [p.x, p.y]),
  );
  // Boden: lichte Kontur auf z = 0, Kennung wie in der 2D-Auswahl.
  const boden = von(s, RAUM);
  assert.equal(boden.length, 1);
  istBereich(boden[0]!.punkte, "z", 0, 0);
  istBereich(boden[0]!.punkte, "x", 0, 400);
  istBereich(boden[0]!.punkte, "y", 0, 300);
  const name = s.marken.find((m) => m.id === RAUM);
  assert.equal(name?.text, "Raum 1");
});

test("Benannter Raum trägt die id des Raum-Elements", () => {
  const els = [...viereck(RECHTECK), { id: "r1", type: "raum", data: { geschossId: G, name: "Testraum", wandIds: ["w1", "w2", "w3", "w4"] } }];
  const s = szeneAus(els);
  assert.equal(von(s, "r1").length, 1);
  assert.equal(s.marken.find((m) => m.id === "r1")?.text, "Testraum");
});

test("Nicht rechtwinkliger Raum: jede Wand folgt ihrem Körper aus wandKoerper", () => {
  const els = viereck([
    [0, 0],
    [400, 0],
    [300, 300],
    [0, 300],
  ]);
  const s = szeneAus(els);
  const koerper = wandKoerper(fromElements(els, G));
  for (const id of ["w1", "w2", "w3", "w4"]) {
    const ecken = koerper.get(id)!.polygon;
    const fs = von(s, id);
    assert.equal(fs.length, 3);
    for (const p of punkte(fs)) {
      assert.ok(
        ecken.some((e) => Math.abs(e.x - p.x) < 1e-6 && Math.abs(e.y - p.y) < 1e-6),
        `Punkt ${p.x}/${p.y} der Wand ${id} ist keine Ecke des Körpers`,
      );
    }
    istBereich(punkte(fs), "z", 0, 250);
  }
  // Schräge Wand w2 von (400,0) nach (300,300): die Gehrung mit w1 liegt nicht rechtwinklig.
  const w2 = koerper.get("w2")!.polygon;
  assert.ok(w2.some((p) => Math.abs(p.y + 20) < 1e-6 && p.x > 420), "äußere Ecke der spitzen Gehrung");
});

test("Dachschräge: Oberkante an beiden Wandenden nachgerechnet", () => {
  // Deckenprofil quer zu w1 (y = 0): 100 cm an w1, 250 cm an der gegenüberliegenden Wand (Abstand 300).
  const profil = profilAusZweiHoehen({ a: { x: 0, y: 0 }, b: { x: 400, y: 0 } }, 300, 100, 250);
  const els = [...viereck(RECHTECK), { id: "rd", type: "raum_daten", data: { geschossId: G, raumKey: "w1|w2|w3|w4", deckenprofil: profil } }];
  const raeume = berechneRaeume(els);
  // w2 läuft von (400,0) nach (400,300): 100 am Anfang, 250 am Ende.
  const ok = wandOberkante("w2", { hoehe_cm: null }, { x: 400, y: 0 }, { x: 400, y: 300 }, raeume, 250);
  assert.equal(ok.fehlt, false);
  assert.deepEqual(ok.stationen, [
    { t: 0, z: 100 },
    { t: 300, z: 250 },
  ]);

  const s = szeneAus(els);
  assert.equal(s.hoeheFehlt, false);
  istBereich(punkte(von(s, "w1")), "z", 0, 100); // Traufwand
  istBereich(punkte(von(s, "w3")), "z", 0, 250); // hohe Wand
  const w2 = von(s, "w2");
  nah(hoeheAn(w2, 400, 0), 100);
  nah(hoeheAn(w2, 400, 300), 250);
  // Außenecken der Gehrung: Höhe am Wandende, damit die Ecke mit der Nachbarwand schließt.
  nah(hoeheAn(w2, 420, -20), 100);
  nah(hoeheAn(w2, 420, 320), 250);
  nah(hoeheAn(von(s, "w1"), 420, -20), 100);
  // w4 läuft zurück von (0,300) nach (0,0): 250 → 100.
  const w4 = von(s, "w4");
  nah(hoeheAn(w4, 0, 300), 250);
  nah(hoeheAn(w4, 0, 0), 100);
});

test("First in der Giebelwand: die Oberkante folgt dem Knick", () => {
  const profil = {
    bezug: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } },
    punkte: [
      { abstand_cm: 0, hoehe_cm: 100 },
      { abstand_cm: 150, hoehe_cm: 300 },
      { abstand_cm: 300, hoehe_cm: 100 },
    ],
  };
  const els = [...viereck(RECHTECK), { id: "rd", type: "raum_daten", data: { geschossId: G, raumKey: "w1|w2|w3|w4", deckenprofil: profil } }];
  const ok = wandOberkante("w2", { hoehe_cm: null }, { x: 400, y: 0 }, { x: 400, y: 300 }, berechneRaeume(els), 250);
  assert.deepEqual(ok.stationen, [
    { t: 0, z: 100 },
    { t: 150, z: 300 },
    { t: 300, z: 100 },
  ]);
  const w2 = von(szeneAus(els), "w2");
  nah(hoeheAn(w2, 400, 150), 300);
  nah(hoeheAn(w2, 420, 150), 300);
  nah(hoeheAn(w2, 400, 0), 100);
  nah(hoeheAn(w2, 400, 300), 100);
  // Deckel in zwei Stücken (je Dachseite eines) + zwei Seiten
  assert.equal(w2.length, 4);
});

test("Eigene Wandhöhe geht vor Raum- und Geschosshöhe", () => {
  const els = viereck(RECHTECK);
  const w1 = els.find((e) => e.id === "w1")!.data as { wand: { hoehe_cm: number | null } };
  w1.wand.hoehe_cm = 120;
  const s = szeneAus(els);
  istBereich(punkte(von(s, "w1")), "z", 0, 120);
  istBereich(punkte(von(s, "w2")), "z", 0, 250);
});

const fenster = (mehr: object = {}): El => ({
  id: "f1",
  type: "oeffnung",
  data: { geschossId: G, wandId: "w1", art: "fenster", abstand_cm: 100, breite_cm: 120, hoehe_cm: 120, bruestung_cm: 90, aufschlag: 0, ...mehr },
});
const tuer = (mehr: object = {}): El => ({
  id: "t1",
  type: "oeffnung",
  data: { geschossId: G, wandId: "w2", art: "tuer", abstand_cm: 100, breite_cm: 90, hoehe_cm: 200, bruestung_cm: null, aufschlag: 1, ...mehr },
});

test("Fenster: Laibung und Scheibe an der richtigen Stelle und Höhe", () => {
  const s = szeneAus([...viereck(RECHTECK), fenster()]);
  assert.deepEqual(s.oeffnungenOhneHoehe, []);
  const fs = von(s, "f1");
  // zwei Laibungen seitlich, Brüstung, Sturz, Scheibe
  assert.equal(fs.length, 5);
  const alle = punkte(fs);
  // w1 läuft von (0,0) nach (400,0): Fenster von x = 100 bis 220, durch die Wanddicke y −20 … 0, z 90 … 210.
  istBereich(alle, "x", 100, 220);
  istBereich(alle, "y", -20, 0);
  istBereich(alle, "z", 90, 210);
  const scheibe = fs.filter((f) => f.deckkraft === GLAS_DECKKRAFT);
  assert.equal(scheibe.length, 1);
  istBereich(scheibe[0]!.punkte, "y", -10, -10); // Wandmitte
  istBereich(scheibe[0]!.punkte, "x", 100, 220);
  istBereich(scheibe[0]!.punkte, "z", 90, 210);
  // Aussparung in beiden Wandseiten (innen y = 0, außen y = −20); der Deckel bleibt ganz.
  const seiten = von(s, "w1").filter((f) => f.loecher?.length);
  assert.equal(seiten.length, 2);
  for (const seite of seiten) {
    assert.equal(seite.loecher!.length, 1);
    const loch = seite.loecher![0]!;
    istBereich(loch, "x", 100, 220);
    istBereich(loch, "z", 90, 210);
  }
  assert.deepEqual(seiten.map((f) => Math.round(f.punkte[0]!.y)).sort((p, q) => p - q), [-20, 0]);
});

test("Tür: Aussparung ab Boden, Schwelle auf z = 0, ohne Scheibe", () => {
  const s = szeneAus([...viereck(RECHTECK), tuer()]);
  const fs = von(s, "t1");
  // zwei Laibungen seitlich, Schwelle (schließt den Boden in der Öffnung) und Sturz
  assert.equal(fs.length, 4);
  assert.equal(fs.filter((f) => f.punkte.every((p) => p.z === 0)).length, 1);
  assert.equal(fs.filter((f) => f.punkte.every((p) => p.z === 200)).length, 1);
  const alle = punkte(fs);
  // w2 läuft von (400,0) nach (400,300): Tür von y = 100 bis 190, durch die Wanddicke x 400 … 420, z 0 … 200.
  istBereich(alle, "y", 100, 190);
  istBereich(alle, "x", 400, 420);
  istBereich(alle, "z", 0, 200);
  assert.ok(fs.every((f) => f.deckkraft === undefined));
  assert.deepEqual(s.oeffnungenOhneHoehe, []);
  const seiten = von(s, "w2").filter((f) => f.loecher?.length);
  assert.equal(seiten.length, 2);
  for (const seite of seiten) {
    istBereich(seite.loecher![0]!, "y", 100, 190);
    istBereich(seite.loecher![0]!, "z", 0, 200);
  }
});

test("Öffnung ohne Höhe bzw. Fenster ohne Brüstung: markiert statt ausgespart", () => {
  const s = szeneAus([...viereck(RECHTECK), fenster({ bruestung_cm: null }), tuer({ hoehe_cm: null })]);
  assert.deepEqual([...s.oeffnungenOhneHoehe].sort(), ["f1", "t1"]);
  for (const id of ["f1", "t1"]) {
    const fs = von(s, id);
    assert.equal(fs.length, 2, "je Wandseite ein Streifen");
    assert.ok(fs.every((f) => f.deckkraft !== GLAS_DECKKRAFT));
    istBereich(punkte(fs), "z", 0, 250);
    const marke = s.marken.find((m) => m.id === id);
    assert.equal(marke?.hohl, true);
  }
  assert.match(s.marken.find((m) => m.id === "f1")!.text!, /Brüstung fehlt/);
  assert.match(s.marken.find((m) => m.id === "t1")!.text!, /Höhe fehlt/);
  // Die Streifen liegen knapp vor den Wandflächen von w1 (y = 0 innen, y = −20 außen).
  const y = punkte(von(s, "f1")).map((p) => p.y);
  assert.ok(Math.min(...y) < -20 && Math.min(...y) > -21);
  assert.ok(Math.max(...y) > 0 && Math.max(...y) < 1);
});

test("Fehlende Höhe: Wände nur angedeutet und gekennzeichnet", () => {
  const els = viereck(RECHTECK, null);
  const s = szeneAus(els);
  assert.equal(s.hoeheFehlt, true);
  for (const id of ["w1", "w2", "w3", "w4"]) istBereich(punkte(von(s, id)), "z", 0, ANGEDEUTETE_WANDHOEHE_CM);
  const ok = wandOberkante("w1", { hoehe_cm: null }, { x: 0, y: 0 }, { x: 400, y: 0 }, berechneRaeume(els), null);
  assert.equal(ok.fehlt, true);
  // Mit Raumhöhe am Raum (ohne Geschosshöhe) fehlt nichts mehr.
  const mitRaum = [...els, { id: "rd", type: "raum_daten", data: { geschossId: G, raumKey: "w1|w2|w3|w4", deckenprofil: null, hoehe_cm: 230 } }];
  const s2 = szeneAus(mitRaum);
  assert.equal(s2.hoeheFehlt, false);
  istBereich(punkte(von(s2, "w1")), "z", 0, 230);
});

test("Freistehende Wand: Stirnflächen an beiden Enden", () => {
  const els: El[] = [
    { id: G, type: "geschoss", data: { name: "Testgeschoss", kuerzel: "T", reihenfolge: 0, hoehe_cm: 250 } },
    { id: "p1", type: "punkt", data: { geschossId: G, x: 0, y: 0 } },
    { id: "p2", type: "punkt", data: { geschossId: G, x: 200, y: 0 } },
    { id: "w1", type: "linie", data: { geschossId: G, a: "p1", b: "p2", art: "wand", wand: { dicke_cm: 20, bezug: "achse", hoehe_cm: null, seite: 1 } } },
  ];
  const s = szeneAus(els);
  assert.equal(von(s, "w1").length, 5); // zwei Seiten, Deckel, zwei Stirnflächen
  istBereich(punkte(von(s, "w1")), "y", -10, 10);
});

test("Objekt mit Winkel: Quader auf dem gedrehten Umriss, Höhe je Art", () => {
  const objekt = (id: string, art: string, winkel: number): El => ({
    id,
    type: "objekt",
    data: { geschossId: G, art, name: "Testobjekt", x: 200, y: 150, breite_cm: 100, tiefe_cm: 60, winkel_grad: winkel },
  });
  const els = [...viereck(RECHTECK), objekt("o1", "moebel", 30), objekt("o2", "kamin", 90)];
  const skizze = fromElements(els, G);
  const s = szeneAus(els);
  const o1 = punkte(von(s, "o1"));
  assert.ok(o1.length > 0);
  istBereich(o1, "z", 0, OBJEKT_DARSTELLHOEHE_CM.moebel);
  const soll = objektPolygon(skizze, skizze.objekte.get("o1")!.data);
  for (const e of soll) assert.ok(o1.some((p) => Math.abs(p.x - e.x) < 1e-6 && Math.abs(p.y - e.y) < 1e-6), `Ecke ${e.x}/${e.y} fehlt`);
  for (const p of o1) assert.ok(soll.some((e) => Math.abs(p.x - e.x) < 1e-6 && Math.abs(p.y - e.y) < 1e-6), `Punkt ${p.x}/${p.y} liegt nicht auf dem Umriss`);
  // Um 90° gedreht: Breite 100 liegt in y, Tiefe 60 in x. Kamin reicht bis zur Raumhöhe.
  const o2 = punkte(von(s, "o2"));
  nah(bereich(o2, "x")[1] - bereich(o2, "x")[0], 60);
  nah(bereich(o2, "y")[1] - bereich(o2, "y")[0], 100);
  istBereich(o2, "z", 0, 250);
});

test("Möbel aus der Bibliothek: eigene Höhe geht vor der Darstellungshöhe", () => {
  const moebel = (id: string, hoehe: unknown): El => ({
    id,
    type: "objekt",
    data: { geschossId: G, art: "moebel", name: "Testmöbel", x: 200, y: 150, breite_cm: 90, tiefe_cm: 200, winkel_grad: 0, vorlageId: "x", symbol: "bett", hoehe_cm: hoehe },
  });
  const s = szeneAus([...viereck(RECHTECK), moebel("m1", 45), moebel("m2", null), moebel("m3", 0)]);
  istBereich(punkte(von(s, "m1")), "z", 0, 45);
  istBereich(punkte(von(s, "m2")), "z", 0, OBJEKT_DARSTELLHOEHE_CM.moebel);
  istBereich(punkte(von(s, "m3")), "z", 0, OBJEKT_DARSTELLHOEHE_CM.moebel);
});

test("blass, stumm und Versatz für Unterlage und andere Geschosse", () => {
  const els = [...viereck(RECHTECK), fenster()];
  const s = szeneAus(els, { blass: true, stumm: true, versatz_cm: 250 });
  assert.ok(s.flaechen.length > 0);
  assert.ok(s.flaechen.every((f) => f.stumm === true && f.deckkraft !== undefined && f.deckkraft <= BLASS_DECKKRAFT));
  assert.equal(s.marken.length, 0);
  istBereich(punkte(von(s, "w1")), "z", 250, 500);
});

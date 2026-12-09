import assert from "node:assert/strict";
import { test } from "node:test";
import { ebene, flaecheninhalt, prisma, quader, wandflaeche } from "../src/drei/bau.ts";
import type { P2, Stil } from "../src/drei/bau.ts";
import type { Flaeche3 } from "../src/drei/typen.ts";

const nah = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);
const STIL: Stil = { id: "t1", fuellung: "var(--surface)", deckkraft: 0.5 };

const umfang = (v: readonly P2[]) => v.reduce((s, p, i) => s + Math.hypot(v[(i + 1) % v.length]!.x - p.x, v[(i + 1) % v.length]!.y - p.y), 0);
const inhalt2 = (v: readonly P2[]) => Math.abs(v.reduce((s, p, i) => s + p.x * v[(i + 1) % v.length]!.y - v[(i + 1) % v.length]!.x * p.y, 0)) / 2;
const senkrecht = (f: Flaeche3) => new Set(f.punkte.map((p) => p.z)).size > 1;
const mantel = (fl: Flaeche3[]) => fl.filter(senkrecht).reduce((s, f) => s + flaecheninhalt(f), 0);

test("prisma: Rechteck ergibt vier Mantelflächen, Boden und Deckel; Stil wird übernommen", () => {
  const g = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }];
  const fl = prisma(g, 0, 250, STIL);
  assert.equal(fl.length, 6);
  assert.equal(fl.filter(senkrecht).length, 4);
  for (const f of fl) {
    assert.equal(f.id, "t1");
    assert.equal(f.fuellung, "var(--surface)");
    assert.equal(f.deckkraft, 0.5);
    assert.ok(!("stumm" in f));
  }
  nah(mantel(fl), umfang(g) * 250);
  nah(flaecheninhalt(fl[4]!), 400 * 300);
  assert.ok(fl[4]!.punkte.every((p) => p.z === 0));
  assert.ok(fl[5]!.punkte.every((p) => p.z === 250));
});

test("prisma: ohne Boden und Deckel, vertauschte Höhen, wiederholter Schlusspunkt", () => {
  const g = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }];
  assert.equal(prisma(g, 0, 50, STIL, { boden: false, deckel: false }).length, 4);
  assert.equal(prisma(g, 0, 50, STIL, { boden: false }).length, 5);
  const fl = prisma(g, 80, 20, STIL);
  assert.equal(fl.length, 6);
  nah(mantel(fl), 400 * 60);
  assert.deepEqual(prisma([{ x: 0, y: 0 }, { x: 1, y: 1 }], 0, 10, STIL), []);
});

test("prisma: nicht-konvexes Vieleck (L-Form), beide Umlaufrichtungen", () => {
  const l = [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 200 }, { x: 200, y: 200 }, { x: 200, y: 600 }, { x: 0, y: 600 }];
  for (const g of [l, [...l].reverse()]) {
    const fl = prisma(g, 0, 240, STIL);
    assert.equal(fl.length, 8);
    nah(mantel(fl), umfang(l) * 240);
    nah(flaecheninhalt(fl[6]!), inhalt2(l));
    nah(flaecheninhalt(fl[7]!), 500 * 200 + 200 * 400);
  }
});

test("prisma: nicht rechtwinkliges Vieleck (schiefes Fünfeck)", () => {
  const g = [{ x: 10, y: 0 }, { x: 330, y: 45 }, { x: 410, y: 280 }, { x: 150, y: 390 }, { x: -60, y: 170 }];
  const fl = prisma(g, 30, 290, STIL);
  assert.equal(fl.length, 7);
  nah(mantel(fl), umfang(g) * 260);
  nah(flaecheninhalt(fl[6]!), inhalt2(g));
  // Jede Mantelfläche steht senkrecht: je zwei Punkte unten und oben über derselben Kante
  for (const f of fl.slice(0, 5)) {
    assert.equal(f.punkte.length, 4);
    assert.deepEqual(f.punkte.map((p) => p.z), [30, 30, 290, 290]);
    assert.equal(f.punkte[0]!.x, f.punkte[3]!.x);
    assert.equal(f.punkte[1]!.y, f.punkte[2]!.y);
  }
});

test("prisma: Löcher erscheinen in Boden und Deckel und bekommen Innenseiten", () => {
  const g = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }, { x: 0, y: 400 }];
  const loch = [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 250 }, { x: 100, y: 250 }];
  const fl = prisma(g, 0, 100, STIL, { loecher: [loch] });
  assert.equal(fl.length, 4 + 4 + 2);
  nah(mantel(fl), (umfang(g) + umfang(loch)) * 100);
  const deckel = fl[fl.length - 1]!;
  assert.equal(deckel.loecher?.length, 1);
  nah(flaecheninhalt(deckel), 400 * 400 - 100 * 150);
});

test("quader: gedreht um 30°, Winkel im Uhrzeigersinn bei y nach unten", () => {
  const fl = quader({ x: 100, y: 200 }, 80, 40, 30, 10, 60, STIL);
  assert.equal(fl.length, 6);
  nah(mantel(fl), 2 * (80 + 40) * 50);
  const deckel = fl[5]!;
  nah(flaecheninhalt(deckel), 80 * 40);
  assert.ok(deckel.punkte.every((p) => p.z === 60));
  // Ecke (+Breite/2, +Tiefe/2) liegt bei 30° rechts unten vom Mittelpunkt
  const c = Math.cos(Math.PI / 6);
  const s = Math.sin(Math.PI / 6);
  const erwartet = { x: 100 + 40 * c - 20 * s, y: 200 + 40 * s + 20 * c };
  assert.ok(deckel.punkte.some((p) => Math.abs(p.x - erwartet.x) < 1e-9 && Math.abs(p.y - erwartet.y) < 1e-9));
  // Die Breite läuft entlang der gedrehten x-Achse: erste Kante hat Länge 80 und Richtung (cos, sin)
  const [a, b] = [deckel.punkte[0]!, deckel.punkte[1]!];
  nah((b.x - a.x) / 80, c, 1e-9);
  nah((b.y - a.y) / 80, s, 1e-9);
  // Schwerpunkt bleibt der Mittelpunkt
  nah(deckel.punkte.reduce((t, p) => t + p.x, 0) / 4, 100);
  nah(deckel.punkte.reduce((t, p) => t + p.y, 0) / 4, 200);
});

test("quader: 90° vertauscht Breite und Tiefe", () => {
  const deckel = quader({ x: 0, y: 0 }, 100, 20, 90, 0, 10, STIL)[5]!;
  const xs = deckel.punkte.map((p) => p.x);
  const ys = deckel.punkte.map((p) => p.y);
  nah(Math.max(...xs) - Math.min(...xs), 20);
  nah(Math.max(...ys) - Math.min(...ys), 100);
});

test("wandflaeche: ohne Öffnung, gerade und mit Schräge", () => {
  const a = { x: 0, y: 0 };
  const b = { x: 300, y: 400 }; // Länge 500
  const gerade = wandflaeche(a, b, 0, 250, 250, STIL);
  assert.equal(gerade.punkte.length, 4);
  nah(flaecheninhalt(gerade), 500 * 250);
  assert.equal(gerade.loecher, undefined);
  const schraeg = wandflaeche(a, b, 20, 120, 270, STIL);
  nah(flaecheninhalt(schraeg), (500 * (100 + 250)) / 2);
  assert.deepEqual(schraeg.punkte[3], { x: 0, y: 0, z: 120 });
  assert.deepEqual(schraeg.punkte[2], { x: 300, y: 400, z: 270 });
  // Kniestock 0 auf einer Seite: Dreieck
  const dreieck = wandflaeche(a, b, 0, 0, 200, STIL);
  assert.equal(dreieck.punkte.length, 3);
  nah(flaecheninhalt(dreieck), (500 * 200) / 2);
});

test("wandflaeche: Fenster und Tür als Löcher, Lage entlang der Strecke", () => {
  const f = wandflaeche({ x: 0, y: 0 }, { x: 300, y: 400 }, 0, 250, 250, STIL, [
    { von_cm: 100, bis_cm: 200, z0: 90, z1: 210 },
    { von_cm: 300, bis_cm: 390, z0: 0, z1: 200 },
  ]);
  assert.equal(f.loecher?.length, 2);
  nah(flaecheninhalt(f), 500 * 250 - 100 * 120 - 90 * 200);
  const fenster = f.loecher!.find((l) => l.every((p) => p.z >= 90))!;
  nah(Math.min(...fenster.map((p) => p.x)), 60);
  nah(Math.max(...fenster.map((p) => p.x)), 120);
  nah(Math.min(...fenster.map((p) => p.y)), 80);
  nah(Math.max(...fenster.map((p) => p.y)), 160);
});

test("wandflaeche: Öffnung ragt über Rand und Schräge hinaus und wird abgeschnitten", () => {
  // Wand 400 lang, Oberkante von 100 (bei a) auf 300 (bei b): z = 100 + s/2
  const a = { x: 0, y: 0 };
  const b = { x: 400, y: 0 };
  const wand = (400 * (100 + 300)) / 2;
  // Rechteck s 100…200, z 50…250: Schräge schneidet bei z = 150 (s=100) bis 200 (s=200)
  const f = wandflaeche(a, b, 0, 100, 300, STIL, [{ von_cm: 100, bis_cm: 200, z0: 50, z1: 250 }]);
  assert.equal(f.loecher?.length, 1);
  nah(flaecheninhalt(f), wand - (100 * (100 + 150)) / 2);
  for (const p of f.loecher![0]!) assert.ok(p.z <= 100 + p.x / 2 + 1e-9);
  // Ragt links, rechts und unten hinaus
  const g = wandflaeche(a, b, 0, 100, 300, STIL, [{ von_cm: -50, bis_cm: 40, z0: -30, z1: 60 }, { von_cm: 380, bis_cm: 460, z0: 10, z1: 110 }]);
  nah(flaecheninhalt(g), wand - 40 * 60 - 20 * 100);
  // Liegt ganz außerhalb: kein Loch
  assert.equal(wandflaeche(a, b, 0, 100, 300, STIL, [{ von_cm: 500, bis_cm: 600, z0: 0, z1: 50 }]).loecher, undefined);
  assert.equal(wandflaeche(a, b, 0, 100, 300, STIL, [{ von_cm: 0, bis_cm: 50, z0: 200, z1: 260 }]).loecher, undefined);
});

test("wandflaeche: überlappende Öffnungen werden zu einem Loch zusammengefasst", () => {
  const a = { x: 0, y: 0 };
  const b = { x: 0, y: 600 };
  // Zwei Rechtecke überlappen sich um 50 × 50 → L-förmige Vereinigung
  const f = wandflaeche(a, b, 0, 250, 250, STIL, [
    { von_cm: 100, bis_cm: 250, z0: 50, z1: 150 },
    { von_cm: 200, bis_cm: 300, z0: 100, z1: 220 },
  ]);
  assert.equal(f.loecher?.length, 1);
  assert.equal(f.loecher![0]!.length, 8);
  nah(flaecheninhalt(f), 600 * 250 - (150 * 100 + 100 * 120 - 50 * 50));
  // Eine Öffnung ganz in einer anderen ändert nichts
  const h = wandflaeche(a, b, 0, 250, 250, STIL, [
    { von_cm: 100, bis_cm: 300, z0: 50, z1: 200 },
    { von_cm: 150, bis_cm: 200, z0: 80, z1: 120 },
  ]);
  assert.equal(h.loecher?.length, 1);
  assert.equal(h.loecher![0]!.length, 4);
  nah(flaecheninhalt(h), 600 * 250 - 200 * 150);
  // Aneinanderstoßende Öffnungen gleicher Höhe verschmelzen zu einem Rechteck
  const k = wandflaeche(a, b, 0, 250, 250, STIL, [
    { von_cm: 100, bis_cm: 200, z0: 0, z1: 200 },
    { von_cm: 200, bis_cm: 280, z0: 0, z1: 200 },
  ]);
  assert.equal(k.loecher?.length, 1);
  assert.equal(k.loecher![0]!.length, 4);
});

test("ebene: mit Loch, Höhe und Flächeninhalt", () => {
  const v = [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 300 }, { x: 0, y: 300 }];
  const loch = [{ x: 50, y: 50 }, { x: 150, y: 50 }, { x: 100, y: 150 }];
  const f = ebene(v, 275, { fuellung: "#fff", stumm: true }, [loch]);
  assert.equal(f.stumm, true);
  assert.ok(f.punkte.every((p) => p.z === 275));
  assert.equal(f.loecher?.length, 1);
  assert.ok(f.loecher![0]!.every((p) => p.z === 275));
  nah(flaecheninhalt(f), 500 * 300 - (100 * 100) / 2);
  assert.equal(ebene(v, 0, { fuellung: "#fff" }).loecher, undefined);
});

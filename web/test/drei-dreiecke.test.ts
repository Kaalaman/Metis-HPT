import assert from "node:assert/strict";
import { test } from "node:test";
import { ebene, flaecheninhalt, wandflaeche } from "../src/drei/bau.ts";
import { trianguliere, trianguliere2 } from "../src/drei/dreiecke.ts";
import type { V3 } from "../src/drei/typen.ts";

// Nur künstliche Testwerte.

type P = { x: number; y: number };
const F = "var(--surface)";

function inhalt(ring: readonly P[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}
function imRing(p: P, ring: readonly P[]): boolean {
  let drin = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) drin = !drin;
  }
  return drin;
}
/** Prüft: Flächensumme = Umriss − Löcher, jedes Dreieck (Schwerpunkt und Punkte nahe den Ecken) liegt in der Fläche. */
function pruefe(aussen: readonly P[], loecher: readonly (readonly P[])[] = []): number {
  const d = trianguliere2([aussen, ...loecher]);
  assert.equal(d.length % 6, 0);
  let summe = 0;
  for (let i = 0; i < d.length; i += 6) {
    const a = { x: d[i]!, y: d[i + 1]! };
    const b = { x: d[i + 2]!, y: d[i + 3]! };
    const c = { x: d[i + 4]!, y: d[i + 5]! };
    const f = inhalt([a, b, c]);
    assert.ok(f > 0, "kein entartetes Dreieck");
    summe += f;
    const m = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
    // Schwerpunkt und je ein Punkt kurz vor jeder Ecke
    for (const p of [m, ...[a, b, c].map((e) => ({ x: e.x + (m.x - e.x) * 0.02, y: e.y + (m.y - e.y) * 0.02 }))]) {
      assert.ok(imRing(p, aussen), `Punkt ${p.x}/${p.y} liegt außerhalb des Umrisses`);
      for (const l of loecher) assert.ok(!imRing(p, l), `Punkt ${p.x}/${p.y} liegt in einem Loch`);
    }
  }
  const soll = inhalt(aussen) - loecher.reduce((s, l) => s + inhalt(l), 0);
  assert.ok(Math.abs(summe - soll) < 1e-6 * Math.max(1, soll), `Flächensumme ${summe}, erwartet ${soll}`);
  return d.length / 6;
}

test("Triangulierung: konvexe Vielecke", () => {
  assert.equal(pruefe([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 }]), 1);
  assert.equal(pruefe([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }]), 2);
  // Umlaufsinn egal
  assert.equal(pruefe([{ x: 0, y: 300 }, { x: 400, y: 300 }, { x: 400, y: 0 }, { x: 0, y: 0 }]), 2);
  // Sechseck, schief
  pruefe([{ x: 0, y: 0 }, { x: 30, y: -12 }, { x: 55, y: 4 }, { x: 60, y: 30 }, { x: 28, y: 47 }, { x: -6, y: 25 }]);
});

test("Triangulierung: L-Form, U-Form und spitze Einbuchtung", () => {
  pruefe([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 10 }, { x: 0, y: 10 }]);
  pruefe([{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 8 }, { x: 6, y: 8 }, { x: 6, y: 3 }, { x: 3, y: 3 }, { x: 3, y: 8 }, { x: 0, y: 8 }]);
  pruefe([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 52, y: 13 }, { x: 0, y: 80 }]);
  // Schräges L (kein Punkt teilt eine Höhe mit einem anderen)
  pruefe([{ x: 0, y: 0 }, { x: 97, y: 11 }, { x: 91, y: 52 }, { x: 43, y: 47 }, { x: 37, y: 99 }, { x: -9, y: 93 }]);
});

test("Triangulierung: Löcher – innen, mehrere, am Rand anliegend, Insel im Loch", () => {
  const aussen = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 250 }, { x: 0, y: 250 }];
  pruefe(aussen, [[{ x: 100, y: 90 }, { x: 220, y: 90 }, { x: 220, y: 210 }, { x: 100, y: 210 }]]);
  pruefe(aussen, [
    [{ x: 40, y: 90 }, { x: 120, y: 90 }, { x: 120, y: 210 }, { x: 40, y: 210 }],
    [{ x: 200, y: 30 }, { x: 330, y: 60 }, { x: 260, y: 150 }],
  ]);
  // Tür: das Loch liegt mit einer Kante auf dem unteren Rand
  pruefe(aussen, [[{ x: 100, y: 0 }, { x: 190, y: 0 }, { x: 190, y: 200 }, { x: 100, y: 200 }]]);
  // Öffnung bis in die Ecke: zwei Kanten auf dem Rand
  pruefe(aussen, [[{ x: 0, y: 0 }, { x: 90, y: 0 }, { x: 90, y: 250 }, { x: 0, y: 250 }]]);
  // Loch berührt den Rand nur in einem Punkt
  pruefe(aussen, [[{ x: 200, y: 0 }, { x: 260, y: 80 }, { x: 140, y: 80 }]]);
  // Insel im Loch (gerade/ungerade): die Insel ist wieder gefüllt
  const loch = [{ x: 50, y: 50 }, { x: 350, y: 50 }, { x: 350, y: 200 }, { x: 50, y: 200 }];
  const insel = [{ x: 150, y: 100 }, { x: 250, y: 100 }, { x: 250, y: 150 }, { x: 150, y: 150 }];
  const d = trianguliere2([aussen, loch, insel]);
  let summe = 0;
  for (let i = 0; i < d.length; i += 6) summe += inhalt([{ x: d[i]!, y: d[i + 1]! }, { x: d[i + 2]!, y: d[i + 3]! }, { x: d[i + 4]!, y: d[i + 5]! }]);
  assert.ok(Math.abs(summe - (inhalt(aussen) - inhalt(loch) + inhalt(insel))) < 1e-6);
});

test("Triangulierung: entartete Eingaben ergeben nichts", () => {
  assert.deepEqual(trianguliere2([[{ x: 0, y: 0 }, { x: 1, y: 0 }]]), []);
  assert.deepEqual(trianguliere2([[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }]]), []);
  assert.equal(trianguliere([{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }]).length, 0);
});

function inhalt3(d: Float64Array): number {
  let a = 0;
  for (let i = 0; i < d.length; i += 9) {
    const ux = d[i + 3]! - d[i]!;
    const uy = d[i + 4]! - d[i + 1]!;
    const uz = d[i + 5]! - d[i + 2]!;
    const vx = d[i + 6]! - d[i]!;
    const vy = d[i + 7]! - d[i + 1]!;
    const vz = d[i + 8]! - d[i + 2]!;
    a += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return a;
}

test("Triangulierung im Raum: Wand mit Tür und Fenster, schräge Wand mit Dachschräge, Boden mit Insel", () => {
  const flaechen = [
    wandflaeche({ x: 0, y: 0 }, { x: 400, y: 0 }, 0, 250, 250, { fuellung: F }, [
      { von_cm: 50, bis_cm: 140, z0: 0, z1: 200 },
      { von_cm: 200, bis_cm: 320, z0: 90, z1: 210 },
    ]),
    // schräg im Grundriss, Oberkante fällt, Fenster wird von der Schräge gekappt
    wandflaeche({ x: 30, y: 70 }, { x: 310, y: 290 }, 0, 260, 120, { fuellung: F }, [{ von_cm: 150, bis_cm: 300, z0: 80, z1: 220 }]),
    ebene([{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 200 }, { x: 250, y: 200 }, { x: 250, y: 400 }, { x: 0, y: 400 }], 0, { fuellung: F }, [
      [{ x: 60, y: 60 }, { x: 120, y: 60 }, { x: 120, y: 130 }, { x: 60, y: 130 }],
    ]),
  ];
  for (const f of flaechen) {
    const d = trianguliere(f.punkte, f.loecher);
    assert.ok(d.length > 0 && d.length % 9 === 0);
    const soll = flaecheninhalt(f);
    assert.ok(Math.abs(inhalt3(d) - soll) < 1e-6 * soll, `Inhalt ${inhalt3(d)}, erwartet ${soll}`);
    // Alle Ecken liegen in der Ebene der Fläche
    const [a, b, c] = f.punkte as [V3, V3, V3];
    const n = { x: (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y), y: (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z), z: (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) };
    const len = Math.hypot(n.x, n.y, n.z);
    for (let i = 0; i < d.length; i += 3) {
      const ab = ((d[i]! - a.x) * n.x + (d[i + 1]! - a.y) * n.y + (d[i + 2]! - a.z) * n.z) / len;
      assert.ok(Math.abs(ab) < 1e-6, `Ecke ${ab} cm neben der Ebene`);
    }
  }
  // Die Eckpunkte der Fläche kommen unverändert vor (wichtig für dichte Stöße mit Nachbarflächen).
  const wand = flaechen[0]!;
  const d = trianguliere(wand.punkte, wand.loecher);
  for (const p of wand.punkte) {
    let da = false;
    for (let i = 0; i < d.length; i += 3) if (d[i] === p.x && d[i + 1] === p.y && d[i + 2] === p.z) da = true;
    assert.ok(da, `Ecke ${p.x}/${p.y}/${p.z} fehlt`);
  }
});

test("Triangulierung: keine T-Stöße innerhalb einer Fläche", () => {
  // Jede Dreieckskante im Inneren muss genau so bei einem Nachbardreieck vorkommen.
  const aussen = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 250 }, { x: 0, y: 250 }];
  const loch = [{ x: 100, y: 90 }, { x: 220, y: 90 }, { x: 220, y: 210 }, { x: 100, y: 210 }];
  const d = trianguliere2([aussen, loch]);
  const kanten = new Map<string, number>();
  const k = (ax: number, ay: number, bx: number, by: number): string => (ax < bx || (ax === bx && ay < by) ? `${ax},${ay}>${bx},${by}` : `${bx},${by}>${ax},${ay}`);
  for (let i = 0; i < d.length; i += 6) {
    for (const [p, q] of [[0, 2], [2, 4], [4, 0]] as const) {
      const s = k(d[i + p]!, d[i + p + 1]!, d[i + q]!, d[i + q + 1]!);
      kanten.set(s, (kanten.get(s) ?? 0) + 1);
    }
  }
  const aufRand = (x: number, y: number, r: readonly P[]): boolean =>
    r.some((a, i) => {
      const b = r[(i + 1) % r.length]!;
      return Math.abs((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) < 1e-9 && x >= Math.min(a.x, b.x) && x <= Math.max(a.x, b.x) && y >= Math.min(a.y, b.y) && y <= Math.max(a.y, b.y);
    });
  for (const [s, n] of kanten) {
    if (n === 2) continue;
    const [a, b] = s.split(">").map((t) => t.split(",").map(Number)) as [[number, number], [number, number]];
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    assert.ok(n === 1 && (aufRand(mx, my, aussen) || aufRand(mx, my, loch)), `offene Kante im Inneren: ${s}`);
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ABSTAND_MIN_CM,
  achsen,
  alsKamera,
  augpunkt,
  box3Aus,
  drehe,
  HOEHE_MAX_GRAD,
  HOEHE_MIN_GRAD,
  passeEin,
  radFaktor,
  verschiebe,
  zoome,
} from "../src/drei/kamera.ts";
import type { Kamera3 } from "../src/drei/kamera.ts";
import { aufHoehe, helligkeit, inKamera, kappeNah, kappeStreckeNah, projiziere, rueckprojektion, sichtVon } from "../src/drei/projektion.ts";
import type { V3 } from "../src/drei/typen.ts";

const nah = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);
const G = { b: 900, h: 600 };
const K: Kamera3 = { ziel: { x: 300, y: 200, z: 100 }, azimut_grad: 120, hoehe_grad: 35, abstand_cm: 1500 };
const dist = (a: V3, b: V3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test("Projektion: das Ziel liegt in der Bildmitte, Tiefe = Abstand", () => {
  const s = sichtVon(K, G);
  const p = projiziere(s, K.ziel)!;
  nah(p.x, 450);
  nah(p.y, 300);
  nah(p.tiefe, 1500);
});

test("Projektion: Achsen stehen senkrecht aufeinander; von oben entspricht das Bild dem Grundriss", () => {
  const { rechts, oben, vor } = achsen(K);
  const punkt = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
  nah(punkt(rechts, oben), 0);
  nah(punkt(rechts, vor), 0);
  nah(punkt(oben, vor), 0);
  nah(punkt(rechts, rechts), 1);
  nah(punkt(oben, oben), 1);
  const s = sichtVon({ ziel: { x: 0, y: 0, z: 0 }, azimut_grad: 90, hoehe_grad: 90, abstand_cm: 1000 }, G);
  const mitte = projiziere(s, { x: 0, y: 0, z: 0 })!;
  const rechtsImPlan = projiziere(s, { x: 100, y: 0, z: 0 })!;
  const untenImPlan = projiziere(s, { x: 0, y: 100, z: 0 })!;
  assert.ok(rechtsImPlan.x > mitte.x + 1);
  nah(rechtsImPlan.y, mitte.y);
  assert.ok(untenImPlan.y > mitte.y + 1);
  nah(untenImPlan.x, mitte.x);
  // Von vorn (Azimut 90°) zeigt x nach rechts und z nach oben
  const v = sichtVon({ ziel: { x: 0, y: 0, z: 0 }, azimut_grad: 90, hoehe_grad: 10, abstand_cm: 1000 }, G);
  assert.ok(projiziere(v, { x: 100, y: 0, z: 0 })!.x > 450);
  assert.ok(projiziere(v, { x: 0, y: 0, z: 100 })!.y < 300);
});

test("Projektion und Rückprojektion heben sich auf", () => {
  const s = sichtVon(K, G);
  for (const w of [{ x: 0, y: 0, z: 0 }, { x: 512.5, y: -40, z: 260 }, { x: -300, y: 800, z: 12 }]) {
    const p = projiziere(s, w)!;
    const z = rueckprojektion(s, p, p.tiefe);
    nah(z.x, w.x);
    nah(z.y, w.y);
    nah(z.z, w.z);
  }
  // Sehstrahl auf den Boden: der getroffene Punkt bildet sich wieder auf den Bildpunkt ab
  const boden = aufHoehe(s, { x: 610, y: 420 }, 0)!;
  nah(boden.z, 0);
  const b = projiziere(s, boden)!;
  nah(b.x, 610);
  nah(b.y, 420);
  // Über dem Horizont trifft der Strahl den Boden nicht
  const flach = sichtVon({ ...K, hoehe_grad: 5 }, G);
  assert.equal(aufHoehe(flach, { x: 450, y: 10 }, 0), null);
});

test("Projektion: Punkte hinter der Kamera und vor der Nahebene entfallen", () => {
  const s = sichtVon(K, G);
  const auge = augpunkt(K);
  assert.equal(projiziere(s, auge), null);
  const { vor } = achsen(K);
  assert.equal(projiziere(s, { x: auge.x - vor.x * 50, y: auge.y - vor.y * 50, z: auge.z - vor.z * 50 }), null);
  assert.ok(projiziere(s, { x: auge.x + vor.x * 50, y: auge.y + vor.y * 50, z: auge.z + vor.z * 50 }));
});

test("Kamera: Drehen hält den Abstand zum Ziel und das Ziel in der Bildmitte", () => {
  let k = K;
  for (const [da, dh] of [[37, 11], [-170, -20], [400, 3], [5, 80]] as const) {
    k = drehe(k, da, dh);
    nah(dist(augpunkt(k), k.ziel), 1500, 1e-9);
    assert.deepEqual(k.ziel, K.ziel);
    const p = projiziere(sichtVon(k, G), k.ziel)!;
    nah(p.x, 450);
    nah(p.y, 300);
    assert.ok(k.azimut_grad >= 0 && k.azimut_grad < 360);
  }
  assert.equal(drehe(K, 0, 500).hoehe_grad, HOEHE_MAX_GRAD);
  assert.equal(drehe(K, 0, -500).hoehe_grad, HOEHE_MIN_GRAD);
  // Positiver Azimut dreht die Szene nach rechts: ein Punkt vor dem Ziel wandert nach rechts
  const { vor } = achsen(K);
  const vorn: V3 = { x: K.ziel.x - vor.x * 300, y: K.ziel.y - vor.y * 300, z: K.ziel.z };
  assert.ok(projiziere(sichtVon(drehe(K, 10, 0), G), vorn)!.x > projiziere(sichtVon(K, G), vorn)!.x);
});

test("Kamera: Zoom auf den Cursor hält den Punkt unter dem Zeiger", () => {
  const s = sichtVon(K, G);
  const bei = { x: 700, y: 130 };
  const punkt = rueckprojektion(s, bei, K.abstand_cm);
  for (const faktor of [1.3, 0.6, 4]) {
    const k = zoome(K, G, bei, faktor);
    nah(k.abstand_cm, 1500 / faktor);
    const p = projiziere(sichtVon(k, G), punkt)!;
    nah(p.x, bei.x);
    nah(p.y, bei.y);
    assert.equal(k.azimut_grad, K.azimut_grad);
    assert.equal(k.hoehe_grad, K.hoehe_grad);
  }
  // Zoom in der Bildmitte lässt das Ziel, wo es ist
  assert.deepEqual(zoome(K, G, { x: 450, y: 300 }, 2).ziel, K.ziel);
  assert.equal(zoome(K, G, bei, 1e9).abstand_cm, ABSTAND_MIN_CM);
  assert.ok(radFaktor(-100) > 1 && radFaktor(100) < 1);
  nah(radFaktor(-100) * radFaktor(100), 1);
});

test("Kamera: Verschieben bewegt das Ziel um genau die Pixel", () => {
  const k = verschiebe(K, G, 60, -25);
  const p = projiziere(sichtVon(k, G), K.ziel)!;
  nah(p.x, 450 + 60);
  nah(p.y, 300 - 25);
  nah(k.abstand_cm, K.abstand_cm);
});

test("Einpassen: alle Ecken liegen im Bild, die Szene füllt es und sitzt mittig", () => {
  const box = box3Aus([{ x: -200, y: 100, z: 0 }, { x: 900, y: 700, z: 280 }])!;
  for (const [az, h] of [[120, 35], [60, 35], [300, 20], [90, 90], [10, 2]] as const) {
    for (const g of [G, { b: 300, h: 700 }]) {
      const k = passeEin(box, g, az, h, 40);
      const s = sichtVon(k, g);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
        const p = projiziere(s, { x, y, z });
        assert.ok(p, "Ecke liegt vor der Kamera");
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
      assert.ok(minX >= 40 - 1e-6 && maxX <= g.b - 40 + 1e-6, `waagrecht im Bild (${az}/${h})`);
      assert.ok(minY >= 40 - 1e-6 && maxY <= g.h - 40 + 1e-6, `senkrecht im Bild (${az}/${h})`);
      // Mindestens eine Richtung reicht (fast) bis an den Rand
      const luft = Math.min(minX - 40, g.b - 40 - maxX, minY - 40, g.h - 40 - maxY);
      assert.ok(luft < 2, `füllt das Bild (${az}/${h}): ${luft}`);
      // Mittig: links und rechts bzw. oben und unten gleich viel Luft
      // (bei fast waagrechtem Blick mit starker Perspektive nur näherungsweise)
      nah(minX + maxX, g.b, h >= 20 ? 1.5 : 12);
      nah(minY + maxY, g.h, h >= 20 ? 1.5 : 12);
      assert.equal(k.azimut_grad, az);
    }
  }
});

test("Einpassen: leere Szene oder Fläche ohne Größe ergibt die Standardkamera mit den Winkeln", () => {
  const k = passeEin(null, G, 60, 35);
  assert.equal(k.azimut_grad, 60);
  assert.ok(k.abstand_cm > 0);
  const box = box3Aus([{ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }]);
  assert.ok(passeEin(box, { b: 0, h: 0 }).abstand_cm > 0);
  assert.equal(box3Aus([]), null);
  assert.equal(box3Aus([{ x: NaN, y: 0, z: 0 }]), null);
  // Ein einzelner Punkt: Mindestabstand, Punkt in der Mitte
  const punkt = passeEin(box3Aus([{ x: 5, y: 5, z: 5 }]), G);
  assert.equal(punkt.abstand_cm, ABSTAND_MIN_CM);
});

test("Kamera aus dem Speicher: nur vollständige, endliche Werte", () => {
  assert.deepEqual(alsKamera(JSON.parse(JSON.stringify(K))), K);
  assert.equal(alsKamera(null), null);
  assert.equal(alsKamera({ ...K, abstand_cm: "nah" }), null);
  assert.equal(alsKamera({ ...K, ziel: { x: 1, y: 2 } }), null);
  assert.equal(alsKamera({ ...K, hoehe_grad: 400 })!.hoehe_grad, HOEHE_MAX_GRAD);
});

test("Nahebene: Vieleck wird gekappt, bleibt eben und verliert nur den Teil davor", () => {
  // Rechteck in Kamerakoordinaten, das von z = −50 bis z = 150 reicht (x, y, z fortlaufend)
  const r = [-10, 0, -50, 10, 0, -50, 10, 0, 150, -10, 0, 150];
  const k = kappeNah(r, 5);
  assert.equal(k.length, 12);
  const zs = [k[2], k[5], k[8], k[11]];
  assert.deepEqual([...zs].sort((a, b) => a! - b!), [5, 5, 150, 150]);
  for (let i = 0; i < k.length; i += 3) assert.ok(Math.abs(k[i]!) === 10 && k[i + 1] === 0);
  // Dreieck mit einer Ecke davor wird zum Viereck
  const d = kappeNah([0, 0, -10, 20, 0, 30, -20, 0, 30], 10);
  assert.equal(d.length / 3, 4);
  for (let i = 2; i < d.length; i += 3) assert.ok(d[i]! >= 10);
  nah(d[0]!, 10);
  nah(d[d.length - 3]!, -10);
  // Nichts zu kappen: dasselbe Feld; alles davor: leer
  const ganz = [0, 0, 20, 1, 0, 20, 1, 1, 20];
  assert.equal(kappeNah(ganz, 5), ganz);
  assert.equal(kappeNah([0, 0, 1, 1, 0, 2, 1, 1, 3], 5).length, 0);
});

test("Nahebene: Strecke", () => {
  const a = { x: 0, y: 0, z: -10 };
  const b = { x: 40, y: 20, z: 30 };
  const [p, q] = kappeStreckeNah(a, b, 10)!;
  assert.deepEqual(p, { x: 20, y: 10, z: 10 });
  assert.equal(q, b);
  assert.deepEqual(kappeStreckeNah(b, a, 10)![1], { x: 20, y: 10, z: 10 });
  assert.equal(kappeStreckeNah(a, { x: 1, y: 1, z: 5 }, 10), null);
  assert.deepEqual(kappeStreckeNah(b, b, 10), [b, b]);
});

test("Licht: Vorder- und Rückseite gleich hell, Decke heller als abgewandte Wand", () => {
  const auge = { x: 0, y: 1000, z: 800 };
  const p = { x: 0, y: 0, z: 0 };
  nah(helligkeit({ x: 0, y: 0, z: 1 }, p, auge), helligkeit({ x: 0, y: 0, z: -1 }, p, auge));
  const boden = helligkeit({ x: 0, y: 0, z: 1 }, p, auge);
  const vorn = helligkeit({ x: 0, y: 1, z: 0 }, p, auge);
  const rechts = helligkeit({ x: 1, y: 0, z: 0 }, p, { x: 1000, y: 0, z: 0 });
  assert.ok(boden > vorn && vorn > rechts);
  assert.ok(rechts >= 0 && boden <= 1);
  assert.ok(inKamera(sichtVon(K, G), K.ziel).z > 0);
});

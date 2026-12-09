import assert from "node:assert/strict";
import { test } from "node:test";
import { fromElements, wandKetteAnlegen, applyOps } from "../../shared/sketch/index.ts";
import {
  boxAus,
  passeEin,
  radFaktor,
  rasterSchritt,
  skizzenBox,
  STANDARD_KAMERA,
  verschiebe,
  ZOOM_MAX,
  ZOOM_MIN,
  zoomeAuf,
  zuBildschirm,
  zuModell,
} from "../src/views/grundriss/kamera.ts";

const nah = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);

test("Bildschirm und Modell rechnen hin und zurück", () => {
  const k = { zoom: 0.8, tx: 120, ty: -40 };
  const m = { x: 350, y: 275.5 };
  const b = zuBildschirm(k, m);
  nah(b.x, 400);
  nah(b.y, 180.4);
  const z = zuModell(k, b);
  nah(z.x, m.x);
  nah(z.y, m.y);
});

test("Zoomen hält den Punkt unter dem Cursor fest", () => {
  const k = { zoom: 0.5, tx: 80, ty: 80 };
  const bei = { x: 333, y: 217 };
  const vorher = zuModell(k, bei);
  const n = zoomeAuf(k, bei, 1.7);
  nah(n.zoom, 0.85);
  const nachher = zuModell(n, bei);
  nah(nachher.x, vorher.x, 1e-9);
  nah(nachher.y, vorher.y, 1e-9);
});

test("Zoom bleibt in seinen Grenzen", () => {
  let k = STANDARD_KAMERA;
  for (let i = 0; i < 100; i++) k = zoomeAuf(k, { x: 10, y: 10 }, 2);
  assert.equal(k.zoom, ZOOM_MAX);
  for (let i = 0; i < 200; i++) k = zoomeAuf(k, { x: 10, y: 10 }, 0.5);
  assert.equal(k.zoom, ZOOM_MIN);
});

test("Mausrad: nach oben hinein, nach unten heraus, große Sprünge begrenzt", () => {
  assert.ok(radFaktor(-100) > 1);
  assert.ok(radFaktor(100) < 1);
  nah(radFaktor(-100) * radFaktor(100), 1, 1e-12);
  assert.equal(radFaktor(5000), radFaktor(240));
});

test("Verschieben ändert nur den Versatz", () => {
  assert.deepEqual(verschiebe({ zoom: 2, tx: 5, ty: 6 }, 10, -3), { zoom: 2, tx: 15, ty: 3 });
});

test("Einpassen zeigt die ganze Box mittig mit Rand", () => {
  const box = { minX: 0, minY: 0, maxX: 1000, maxY: 400 };
  const g = { b: 800, h: 600 };
  const k = passeEin(box, g, 50);
  nah(k.zoom, 0.7);
  const lo = zuBildschirm(k, { x: 0, y: 0 });
  const ru = zuBildschirm(k, { x: 1000, y: 400 });
  nah(lo.x, 50);
  nah(ru.x, 750);
  nah((lo.y + ru.y) / 2, 300);
});

test("Einpassen: leere Box oder Fläche ohne Größe gibt die Startansicht; kleine Skizzen werden nicht riesig", () => {
  assert.equal(passeEin(null, { b: 800, h: 600 }), STANDARD_KAMERA);
  assert.equal(passeEin({ minX: 0, minY: 0, maxX: 1, maxY: 1 }, { b: 0, h: 0 }), STANDARD_KAMERA);
  assert.equal(passeEin({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, { b: 800, h: 600 }).zoom, 2);
});

test("Rasterpunkte dünnen beim Herauszoomen aus (×5, ×10, ×50 …)", () => {
  assert.equal(rasterSchritt(1, 10), 10);
  assert.equal(rasterSchritt(0.5, 10), 50);
  assert.equal(rasterSchritt(0.1, 10), 100);
  assert.equal(rasterSchritt(0.02, 10), 500);
  assert.equal(rasterSchritt(4, 2.5), 2.5);
});

test("Box einer Skizze umfasst auch die Wandkörper", () => {
  assert.equal(boxAus([]), null);
  const leer = fromElements([], "g1");
  assert.equal(skizzenBox(leer), null);
  let n = 0;
  const kette = wandKetteAnlegen(leer, [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }], { dicke_cm: 20, seite: -1 }, { schliessen: true, neueId: () => "id" + ++n });
  const box = skizzenBox(applyOps(leer, kette.ops));
  assert.ok(box);
  // Im Uhrzeigersinn gezeichnet mit seite -1: der Körper liegt außen, also 20 cm um den Raum herum.
  nah(box.minX, -20, 1e-6);
  nah(box.minY, -20, 1e-6);
  nah(box.maxX, 420, 1e-6);
  nah(box.maxY, 320, 1e-6);
});

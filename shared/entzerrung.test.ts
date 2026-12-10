import assert from "node:assert/strict";
import { test } from "node:test";
import { bilde, entartet, entzerre, fotoAufloesung, homographie, rasterFuer, type Homographie, type P2 } from "./entzerrung.ts";
import { erkenneBildart, leseFotoData, verkleinerteMasse } from "./fotos.ts";

// KÜNSTLICHE TESTDATEN: Wand 400 × 250 cm, Foto 1600 × 1200 px, Passpunkte erfunden.

const nah = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const nahP = (a: P2 | null, b: P2, eps = 1e-6) => {
  assert.ok(a);
  nah(a.x, b.x, eps);
  nah(a.y, b.y, eps);
};

const wand: P2[] = [
  { x: 0, y: 0 },
  { x: 400, y: 0 },
  { x: 400, y: 250 },
  { x: 0, y: 250 },
];
// Schräg von links fotografiert: rechte Kante kürzer.
const foto: P2[] = [
  { x: 120, y: 80 },
  { x: 1450, y: 260 },
  { x: 1430, y: 980 },
  { x: 140, y: 1150 },
];

test("Homographie bildet die vier Passpunkte exakt ab", () => {
  const r = homographie(wand, foto);
  assert.ok(r.ok);
  for (let i = 0; i < 4; i++) nahP(bilde(r.h, wand[i]!), foto[i]!, 1e-6);
});

test("Homographie erhält Geraden und Doppelverhältnis: Mitte einer Kante liegt auf der Bildkante", () => {
  const r = homographie(wand, foto);
  assert.ok(r.ok);
  const m = bilde(r.h, { x: 200, y: 0 })!;
  // auf der Geraden foto[0]–foto[1]
  const kreuz = (foto[1]!.x - foto[0]!.x) * (m.y - foto[0]!.y) - (foto[1]!.y - foto[0]!.y) * (m.x - foto[0]!.x);
  nah(kreuz, 0, 1e-6);
  // perspektivisch verkürzt: die Mitte der Wand liegt im Foto rechts der Bildmitte der Kante
  assert.ok(m.x > (foto[0]!.x + foto[1]!.x) / 2);
});

test("Reine Verschiebung und Maßstab ergeben eine affine Abbildung", () => {
  const ziel = wand.map((p) => ({ x: 10 + p.x * 2, y: 5 + p.y * 2 }));
  const r = homographie(wand, ziel);
  assert.ok(r.ok);
  nah(r.h[6], 0);
  nah(r.h[7], 0);
  nahP(bilde(r.h, { x: 123, y: 45 }), { x: 256, y: 95 });
});

test("Drei Punkte auf einer Geraden und über Kreuz gesetzte Passpunkte werden abgelehnt", () => {
  assert.equal(entartet([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 0, y: 5 }]), true);
  const linie = homographie(wand, [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 200, y: 200 }, { x: 0, y: 300 }]);
  assert.equal(linie.ok, false);
  const kreuz = homographie(wand, [foto[0]!, foto[2]!, foto[1]!, foto[3]!]);
  assert.equal(kreuz.ok, false);
});

test("Entzerren: Schachbrett im Foto wird wieder zum Schachbrett auf der Fläche", () => {
  // Fläche 4 × 2 Felder à 100 cm; das "Foto" ist das Schachbrett, mit einer Homographie verzerrt.
  const flaeche = [
    { x: 0, y: 0 },
    { x: 400, y: 0 },
    { x: 400, y: 200 },
    { x: 0, y: 200 },
  ];
  const bild = [
    { x: 10, y: 20 },
    { x: 380, y: 60 },
    { x: 360, y: 230 },
    { x: 30, y: 290 },
  ];
  const r = homographie(flaeche, bild);
  assert.ok(r.ok);
  const zurueck = homographie(bild, flaeche);
  assert.ok(zurueck.ok);
  // Foto erzeugen: jedes Fotopixel auf die Fläche zurückrechnen und Feldfarbe setzen.
  const qb = 400;
  const qh = 320;
  const q = new Uint8ClampedArray(qb * qh * 4);
  for (let v = 0; v < qh; v++)
    for (let u = 0; u < qb; u++) {
      const p = bilde(zurueck.h, { x: u + 0.5, y: v + 0.5 });
      const o = (v * qb + u) * 4;
      if (!p || p.x < 0 || p.y < 0 || p.x >= 400 || p.y >= 200) continue;
      const weiss = (Math.floor(p.x / 100) + Math.floor(p.y / 100)) % 2 === 0;
      q[o] = q[o + 1] = q[o + 2] = weiss ? 255 : 0;
      q[o + 3] = 255;
    }
  const raster = rasterFuer({ x0: 0, y0: 0, x1: 400, y1: 200 }, 200);
  assert.equal(raster.breite, 200);
  assert.equal(raster.hoehe, 100);
  const out = entzerre({ breite: qb, hoehe: qh, daten: q }, r.h as Homographie, raster);
  // Feldmitten prüfen (je Feld 50 × 50 Ergebnispixel)
  for (let fy = 0; fy < 2; fy++)
    for (let fx = 0; fx < 4; fx++) {
      const o: number = ((fy * 50 + 25) * raster.breite + fx * 50 + 25) * 4;
      const weiss = (fx + fy) % 2 === 0;
      assert.equal(out[o + 3], 255);
      assert.ok(weiss ? out[o]! > 200 : out[o]! < 55, `Feld ${fx},${fy}: ${out[o]}`);
    }
});

test("Entzerren: Bereich außerhalb des Fotos bleibt durchsichtig", () => {
  const q = new Uint8ClampedArray(10 * 10 * 4).fill(255);
  const r = homographie(
    [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
    [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
  );
  assert.ok(r.ok);
  const out = entzerre({ breite: 10, hoehe: 10, daten: q }, r.h, rasterFuer({ x0: -10, y0: 0, x1: 10, y1: 10 }, 20));
  assert.equal(out[3], 0); // links außerhalb
  assert.equal(out[(5 * 20 + 15) * 4 + 3], 255); // innen
});

test("Raster richtet sich nach Grenze und Fotoauflösung", () => {
  assert.equal(rasterFuer({ x0: 0, y0: 0, x1: 400, y1: 250 }, 2000).pxProCm, 5);
  assert.equal(rasterFuer({ x0: 0, y0: 0, x1: 400, y1: 250 }, 2000, 3).pxProCm, 3);
  const aufl = fotoAufloesung(wand.map((p, i) => ({ flaeche: p, bild: { x: p.x * 3, y: p.y * 3 + (i > 9 ? 1 : 0) } })));
  nah(aufl, 3);
});

test("Bildart an den ersten Bytes, Maße verkleinern", () => {
  assert.equal(erkenneBildart(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(erkenneBildart(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
  assert.equal(erkenneBildart(new TextEncoder().encode("RIFF1234WEBPVP8 ")), "image/webp");
  assert.equal(erkenneBildart(new TextEncoder().encode("<svg>")), null);
  assert.deepEqual(verkleinerteMasse(4000, 3000, 2560), { breite: 2560, hoehe: 1920 });
  assert.deepEqual(verkleinerteMasse(800, 600, 2560), { breite: 800, hoehe: 600 });
});

test("foto-Element lesen: Vorgaben und Ablehnung", () => {
  const basis = { datei: "abcdefghij012345", breite: 100, hoehe: 80, ziel: { art: "flaeche", geschossId: "g", raumKey: "r", flaecheKey: "w0" } };
  const d = leseFotoData(basis);
  assert.ok(d);
  assert.equal(d.passpunkte, null);
  assert.equal(d.sichtbar, true);
  assert.equal(d.deckkraft, 0.75);
  assert.equal(leseFotoData({ ...basis, datei: "../etc/passwd" }), null);
  assert.equal(leseFotoData({ ...basis, ziel: { art: "raum" } }), null);
  assert.equal(leseFotoData({ ...basis, passpunkte: [{ bild: { x: 1, y: 1 }, flaeche: { x: 0, y: 0 } }] })?.passpunkte, null);
  assert.equal(leseFotoData({ ...basis, deckkraft: 5 })?.deckkraft, 1);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { FOTO } from "../../shared/fotos.ts";
import { bereichVon, flaechenPunkte, fotosDerFlaeche, gezeigteFotos, imFoto, neuesFoto, passpunkteFehler, passpunktMit, punktSchluessel, standardPasspunkte } from "../src/views/raeume/foto-logik.ts";

// Nur künstliche Testwerte: Wand 400 × 250 cm mit Tür, Foto 1600 × 1200 px.

const wand = [
  { x: 0, y: 0 },
  { x: 400, y: 0 },
  { x: 400, y: 250 },
  { x: 0, y: 250 },
];
const tuer = { name: "Tür 1", punkte: [{ x: 50, y: 40 }, { x: 140, y: 40 }, { x: 140, y: 250 }, { x: 50, y: 250 }] };
const bezug = { geschossId: "g", raumKey: "r", flaecheKey: "wand:w1" };
const datei = { id: "abcdefghij012345", breite: 1600, hoehe: 1200, dateiname: "Küche Wand Nord.JPG", aufgenommen_am: "2026-11-02T10:00:00.000Z" };

test("Neues Foto: Titel aus dem Dateinamen, noch nicht ausgerichtet", () => {
  const d = neuesFoto(bezug, datei);
  assert.equal(d.titel, "Küche Wand Nord");
  assert.equal(d.passpunkte, null);
  assert.equal(d.sichtbar, true);
  assert.equal(passpunkteFehler(d.passpunkte), "Noch nicht ausgerichtet.");
});

test("Fotos einer Fläche: nur passende, nach Aufnahmezeit", () => {
  const a = neuesFoto(bezug, { ...datei, aufgenommen_am: "2026-11-03T00:00:00.000Z" });
  const b = neuesFoto(bezug, datei);
  const fremd = neuesFoto({ ...bezug, flaecheKey: "boden" }, datei);
  const liste = fotosDerFlaeche(
    [
      { id: "f1", type: FOTO, data: a },
      { id: "f2", type: FOTO, data: b },
      { id: "f3", type: FOTO, data: fremd },
      { id: "x", type: "linie", data: {} },
      { id: "kaputt", type: FOTO, data: { datei: 1 } },
    ],
    bezug,
  );
  assert.deepEqual(
    liste.map((f) => f.id),
    ["f2", "f1"],
  );
});

test("Standard-Passpunkte: Ecken des Rechtecks und eingerücktes Viereck im Foto, gültig", () => {
  const pp = standardPasspunkte(wand, 1600, 1200);
  assert.deepEqual(
    pp.map((p) => p.flaeche),
    wand,
  );
  assert.deepEqual(pp[0]!.bild, { x: 240, y: 180 });
  assert.deepEqual(pp[2]!.bild, { x: 1360, y: 1020 });
  assert.equal(passpunkteFehler(pp), null);
  // über Kreuz gezogen → Fehlertext
  const kreuz = passpunktMit(passpunktMit(pp, 1, { bild: pp[2]!.bild }), 2, { bild: pp[1]!.bild });
  assert.match(passpunkteFehler(kreuz) ?? "", /Kreuz/);
});

test("Wählbare Punkte: Umriss- und Türecken mit Lage, Schlüssel zu einer Stelle", () => {
  const pts = flaechenPunkte({ polygon: wand, aussparungenInfo: [tuer] });
  assert.equal(pts.length, 8);
  assert.equal(pts[0]!.name, "Umriss: Ecke 1 (oben links)");
  assert.equal(pts[2]!.name, "Umriss: Ecke 3 (unten rechts)");
  assert.equal(pts[5]!.name, "Tür 1: oben rechts");
  assert.equal(punktSchluessel(pts, { x: 140, y: 40 }), "a0.1");
  assert.equal(punktSchluessel(pts, { x: 141, y: 40 }), null);
  assert.deepEqual(bereichVon(tuer.punkte), { x0: 50, y0: 40, x1: 140, y1: 250 });
});

test("Bildpunkt bleibt im Foto", () => {
  assert.deepEqual(imFoto({ x: -5, y: 1300.26 }, 1600, 1200), { x: 0, y: 1200 });
  assert.deepEqual(imFoto({ x: 10.3, y: 20.8 }, 1600, 1200), { x: 10.5, y: 21 });
});

test("Gezeigte Fotos: nur sichtbare und fertig ausgerichtete", () => {
  const offen = neuesFoto(bezug, datei);
  const fertig = { ...neuesFoto(bezug, datei), passpunkte: standardPasspunkte(wand, 1600, 1200) };
  const versteckt = { ...fertig, sichtbar: false };
  const els = [
    { id: "a", type: FOTO, data: offen },
    { id: "b", type: FOTO, data: fertig },
    { id: "c", type: FOTO, data: versteckt },
  ];
  assert.deepEqual(gezeigteFotos(els, bezug).map((x) => x.id), ["b"]);
});

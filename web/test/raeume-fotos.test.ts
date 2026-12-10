import assert from "node:assert/strict";
import { test } from "node:test";
import { FOTO, leseFotoData } from "../../shared/fotos.ts";
import { ebeneFuer, ebenenOptionen, ebeneVon, bereichVon, flaechenPunkte, fotosDerFlaeche, gezeigteFotos, imFoto, neuesFoto, passpunkteFehler, passpunktMit, punktSchluessel, standardPasspunkte } from "../src/views/raeume/foto-logik.ts";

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

// ---------- Ebenen im Aufbau (künstlicher Aufbau: Mauerwerk, Installationsebene, Putz)

const aufbauSchichten = [{ materialId: "mauer" }, { materialId: "inst", installationsebene: true }, { materialId: "putz" }];
const pp4 = standardPasspunkte(wand, 1600, 1200);

test("Ebene eines Fotos: Oberfläche, Schicht, verwaist", () => {
  const ohne = neuesFoto(bezug, datei);
  assert.deepEqual(ebeneVon(ohne, aufbauSchichten), { art: "oberflaeche" });
  assert.equal("ebene" in ohne, false);

  const aufInst = neuesFoto(bezug, datei, ebeneFuer(1, aufbauSchichten));
  assert.deepEqual(aufInst.ebene, { schicht: 1, materialId: "inst" });
  assert.deepEqual(ebeneVon(aufInst, aufbauSchichten), { art: "schicht", index: 1, installation: true });
  // Die Zuordnung übersteht Speichern und Lesen.
  assert.deepEqual(leseFotoData(JSON.parse(JSON.stringify(aufInst)))?.ebene, { schicht: 1, materialId: "inst" });

  // Aufbau geändert: anderes Material an der Stelle, Schicht entfallen oder gar kein Aufbau mehr.
  assert.deepEqual(ebeneVon(aufInst, [{ materialId: "mauer" }, { materialId: "daemmung" }]), { art: "verwaist", index: 1 });
  assert.deepEqual(ebeneVon(aufInst, [{ materialId: "mauer" }]), { art: "verwaist", index: 1 });
  assert.deepEqual(ebeneVon(aufInst, null), { art: "verwaist", index: 1 });
  assert.equal(ebeneFuer(5, aufbauSchichten), null);
  assert.equal(ebeneFuer(null, aufbauSchichten), null);
});

test("Auswahlliste der Ebenen nennt Material und Installationsebene", () => {
  const namen: Record<string, string> = { mauer: "Mauerwerk", inst: "Lattung" };
  assert.deepEqual(ebenenOptionen(aufbauSchichten, (id) => namen[id]), [
    ["", "Fertige Oberfläche"],
    ["0", "Schicht 1: Mauerwerk"],
    ["1", "Schicht 2: Lattung – Installationsebene"],
    ["2", "Schicht 3: Material fehlt"],
  ]);
  assert.deepEqual(ebenenOptionen(null, () => undefined), [["", "Fertige Oberfläche"]]);
});

test("Gezeigte Fotos: hintere Schicht zuerst, Oberfläche zuletzt; Auswahl einer Ebene", () => {
  const el = (id: string, schicht: number | null) => ({
    id,
    type: FOTO,
    data: { ...neuesFoto(bezug, datei, ebeneFuer(schicht, aufbauSchichten)), passpunkte: pp4 },
  });
  const els = [el("a-fertig", null), el("b-inst", 1), el("c-mauer", 0), el("d-fertig", null)];
  const ids = (opt: Parameters<typeof gezeigteFotos>[2]) => gezeigteFotos(els, bezug, opt).map((x) => x.id);

  assert.deepEqual(ids({ schichten: aufbauSchichten }), ["c-mauer", "b-inst", "a-fertig", "d-fertig"]);
  assert.deepEqual(ids({ schichten: aufbauSchichten, installationVorn: true }), ["c-mauer", "a-fertig", "d-fertig", "b-inst"]);
  assert.deepEqual(ids({ schichten: aufbauSchichten, nur: 1 }), ["b-inst"]);
  assert.deepEqual(ids({ schichten: aufbauSchichten, nur: "oberflaeche" }), ["a-fertig", "d-fertig"]);
  // Verwaiste Zuordnung (Aufbau hat die Schicht nicht mehr): nur bei „alle“ zu sehen.
  const kurz = [{ materialId: "mauer" }];
  assert.deepEqual(ids({ schichten: kurz }), ["b-inst", "c-mauer", "a-fertig", "d-fertig"]);
  assert.deepEqual(ids({ schichten: kurz, nur: 1 }), []);
  // Ohne Angaben wie bisher: alle sichtbaren, ausgerichteten Fotos.
  assert.equal(gezeigteFotos(els, bezug).length, 4);
});

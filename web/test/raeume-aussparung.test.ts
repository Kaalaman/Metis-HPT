import assert from "node:assert/strict";
import { test } from "node:test";
import type { Aufbau, Material } from "../../shared/library.ts";
import type { AussparungData } from "../../shared/raum/model.ts";
import { flaeche as vieleckFlaeche, ueberdeckteFlaeche } from "../../shared/raum/poly.ts";
import { einstellungenMitFormat } from "../../shared/verlegeplan/model.ts";
import { berechneRaeume, mengenFlaechen, rechneVerlegeplan, type FlaecheInfo, type VerlegeplanGespeichert } from "../src/modell/raumdaten.ts";
import { flaecheImRaum } from "../src/views/raeume/drei.ts";
import { LEERE_EINGABE } from "../src/views/grundriss/eingabe.ts";
import { rechteckAussparung } from "../src/views/raeume/logik.ts";
import { freierName, lochStuecke, neueAussparung, schliesseVieleck, setzeZeichenPunkt, zeichenZiel } from "../src/views/raeume/zeichenlogik.ts";

// Nur künstliche Testwerte. Raum 400 × 300 cm (Boden 12 m²), Wände w1..w4, 250 hoch.

type El = { id: string; type: string; data: unknown };
type Pkt = { x: number; y: number };
const G = "g1";
const P = (x: number, y: number): Pkt => ({ x, y });
const nah = (ist: number | null | undefined, soll: number, tol = 1e-6): void => {
  assert.ok(ist != null && Math.abs(ist - soll) <= tol, `erwartet ${soll}, erhalten ${ist}`);
};

function raum(aussparungen: unknown[], verlegeplaene: Record<string, VerlegeplanGespeichert> = {}): El[] {
  const ecken = [P(0, 0), P(400, 0), P(400, 300), P(0, 300)];
  const els: El[] = [{ id: G, type: "geschoss", data: { name: "Testgeschoss", kuerzel: "T", reihenfolge: 0, hoehe_cm: 250 } }];
  ecken.forEach((p, i) => els.push({ id: `p${i + 1}`, type: "punkt", data: { geschossId: G, ...p } }));
  for (let i = 0; i < 4; i++) {
    els.push({ id: `w${i + 1}`, type: "linie", data: { geschossId: G, a: `p${i + 1}`, b: `p${((i + 1) % 4) + 1}`, art: "wand", wand: { dicke_cm: 20, bezug: "innen", hoehe_cm: null, seite: -1 } } });
  }
  els.push({ id: "fl1", type: "flaeche", data: { geschossId: G, raumKey: "w1|w2|w3|w4", flaecheKey: "boden", aufbauId: "a1", aussparungen, verlegeplaene } });
  return els;
}
const bodenVon = (els: El[]): { r: ReturnType<typeof berechneRaeume>[number]; f: FlaecheInfo } => {
  const r = berechneRaeume(els)[0]!;
  return { r, f: r.flaechen.find((x) => x.flaecheKey === "boden")! };
};

function mat(id: string, mehr: Partial<Material>): Material {
  return { id, name: id, kategorie: "Test", hersteller: null, rohdichte_kg_m3: null, lambda_w_mk: null, mu_min: null, mu_max: null, sd_m: null, sd_max_m: null, c_j_kgk: null, verlegeart: null, format: null, ergiebigkeit: null, preis: null, quellen: [], hinweis: null, ...mehr };
}
const PLATTE = mat("Testplatte", { verlegeart: "platten", format: { l_mm: 1000, b_mm: 500, dicken_mm: [] } });
const LATTE = mat("Testlatte", { verlegeart: "lattung", verarbeitung: { achsabstand_mm: 500 } });
const AUFBAU: Aufbau = { id: "a1", name: "Testaufbau", flaechenart: "boden", hinweis: null, schichten: [{ materialId: PLATTE.id, dicke_mm: 20 }] };
const RASTER: VerlegeplanGespeichert = { art: "platten", materialId: PLATTE.id, formatQuelle: "vorschlag", einstellungen: einstellungenMitFormat(1000, 500) };
const SYSTEM: VerlegeplanGespeichert = { ...RASTER, verfahren: "system", system: { voreinstellung: null, eigene: { optimieren: false, leistenOptimieren: false } } };
const LATTUNG: VerlegeplanGespeichert = {
  art: "lattung",
  materialId: LATTE.id,
  achsQuelle: "vorschlag",
  einstellungen: { achsabstand_mm: 500, winkel_grad: 0, start: { x: 0, y: 0 }, lieferlaenge_mm: 4000, stossen: false, saegeschnitt_mm: 0 },
};

// Dreieck 200 × 150 / 2 = 15 000 cm² = 1,5 m²
const DREIECK: AussparungData = { id: "d", name: "Dreieck", punkte: [P(100, 110), P(300, 110), P(100, 260)] };

test("Dreieckige Aussparung: Nettofläche, Mengenfläche und alle drei Verlegerechnungen bekommen das Vieleck", () => {
  const { r, f } = bodenVon(raum([DREIECK]));
  nah(f.brutto_m2, 12);
  nah(f.netto_m2, 10.5);
  assert.deepEqual(f.aussparungen, [DREIECK.punkte]);
  assert.deepEqual(f.aussparungenInfo.map((a) => [a.id, a.quelle, a.punkte.length]), [["d", "nutzer", 3]]);
  nah(mengenFlaechen(r.flaechen, () => AUFBAU, () => PLATTE).find((x) => x.aufbau !== null)!.netto_m2, 10.5);

  // Einfaches Raster, Fuge 0, kein Randabstand: verlegt = Nettofläche.
  const raster = rechneVerlegeplan(f, RASTER, PLATTE);
  assert.equal(raster.art, "platten");
  if (raster.art !== "platten") return;
  assert.equal(raster.grund, null);
  nah(raster.layout.kennzahlen.flaeche_m2, 10.5, 1e-4);
  nah(raster.layout.kennzahlen.verlegt_m2, 10.5, 1e-4);
  // Schräg geschnittene Stücke: mindestens ein Zuschnitt ist kein Rechteck (mehr oder weniger als 4 Ecken oder mit Loch).
  assert.ok(raster.layout.stuecke.some((s) => !s.ganz && s.punkte.length !== 4));

  // Reihen mit Versatz: Das Vieleck kommt als Hindernis im Kern an (Fläche des Hindernisses 1,5 m²).
  const system = rechneVerlegeplan(f, SYSTEM, PLATTE);
  assert.equal(system.art, "system");
  if (system.art !== "system") return;
  assert.equal(system.grund, null);
  assert.equal(system.verlegung.belegbar.aussparungen.length, 1);
  nah(vieleckFlaeche(system.verlegung.belegbar.aussparungen[0]!) / 1e4, 1.5, 1e-3);

  // Lattung im Achsabstand 50 cm: 7 Achsen je 4 m = 28 m. Im Dreieck liegen die Achsen y = 150, 200, 250
  // mit 200 × (260 − y) / 150 = 146,67 + 80 + 13,33 = 240 cm → 28 − 2,4 = 25,6 m.
  const latten = rechneVerlegeplan(f, LATTUNG, LATTE);
  assert.equal(latten.art, "lattung");
  if (latten.art !== "lattung") return;
  nah(latten.ergebnis.gesamtlaenge_m, 25.6, 1e-4);
});

test("Überlappung und Überstand: einmal abgezogen und auf die Fläche beschnitten – Fläche, Raster, 3D", () => {
  // Rechteck x 100…300, y 100…200 (2 m²) und Dreieck (200,100) (400,100) (200,300) (2 m²) überlappen im
  // Quadrat x 200…300, y 100…200 (1 m²): Vereinigung 3 m².
  // Rechteck x 350…450, y 250…350 ragt über die Ecke hinaus: in der Fläche 50 × 50 = 0,25 m².
  // Netto 12 − 3 − 0,25 = 8,75 m².
  const liste: AussparungData[] = [
    { id: "r", name: "Rechteck", punkte: [P(100, 100), P(300, 100), P(300, 200), P(100, 200)] },
    { id: "d", name: "Dreieck", punkte: [P(200, 100), P(400, 100), P(200, 300)] },
    { id: "u", name: "Überstand", punkte: [P(350, 250), P(450, 250), P(450, 350), P(350, 350)] },
  ];
  const { r, f } = bodenVon(raum(liste));
  nah(f.netto_m2, 8.75);
  const raster = rechneVerlegeplan(f, RASTER, PLATTE);
  assert.equal(raster.art, "platten");
  if (raster.art !== "platten") return;
  nah(raster.layout.kennzahlen.flaeche_m2, 8.75, 1e-4);
  nah(raster.layout.kennzahlen.verlegt_m2, 8.75, 1e-4);

  // Darstellung: Löcher ohne Überlappung und ohne Überstand, zusammen 3,25 m².
  const stuecke = lochStuecke(f.polygon, f.aussparungen);
  nah(stuecke.reduce((s, p) => s + vieleckFlaeche(p), 0), 32500, 1e-3);
  for (let i = 0; i < stuecke.length; i++) {
    for (let j = i + 1; j < stuecke.length; j++) nah(ueberdeckteFlaeche(stuecke[i]!, [stuecke[j]!]), 0, 1e-3);
    for (const q of stuecke[i]!) assert.ok(q.x >= -1e-6 && q.x <= 400 + 1e-6 && q.y >= -1e-6 && q.y <= 300 + 1e-6);
  }
  const drei = flaecheImRaum(r, f)!;
  nah(drei.loecher.reduce((s, l) => s + vieleckFlaeche(l), 0), 32500, 1e-3);

  // Ohne Überlappung und Überstand bleiben die Vielecke, wie sie sind.
  const einzeln = [[P(10, 10), P(60, 10), P(10, 80)], [P(100, 100), P(200, 100), P(200, 150), P(100, 150)]];
  assert.deepEqual(lochStuecke(f.polygon, einzeln), einzeln);
});

test("Rechteck-Schnellweg und alte Rechteck-Daten gehen als Vieleck mit vier Ecken durch dieselbe Rechnung", () => {
  const { f: leer } = bodenVon(raum([]));
  const schnell = rechteckAussparung(leer, { name: "Kamin", links_cm: 50, lage_cm: 60, breite_cm: 40, hoehe_cm: 50 }, "a1")!;
  assert.deepEqual(schnell, { id: "a1", name: "Kamin", punkte: [P(50, 60), P(90, 60), P(90, 110), P(50, 110)] });
  // Gespeicherter Altbestand: genau diese Form, ohne Maße und Bedingungen.
  const alt = JSON.parse(JSON.stringify(schnell)) as unknown;
  const { f } = bodenVon(raum([alt]));
  nah(f.netto_m2, 12 - 0.2);
  assert.equal(f.aussparungenInfo[0]!.punkte.length, 4);
  // Neue Felder (Maße, Bedingungen) ändern die Rechnung nicht.
  const mit = { ...schnell, masse: [{ id: "m", art: "laenge", kante: 0, wert_cm: 40 }], bedingungen: [{ art: "waagrecht", kante: 0 }] };
  nah(bodenVon(raum([mit])).f.netto_m2, 12 - 0.2);
});

test("Zeichnen: Klick für Klick mit Fang, getippter Länge und Schluss auf dem ersten Punkt", () => {
  const umriss = [P(0, 0), P(400, 0), P(400, 300), P(0, 300)];
  const opt = { raster_cm: 10, radius_cm: 6, winkelSchritt_grad: 15 };
  const lage = (offen: Pkt[]) => ({ umriss, formen: [], offen });
  let offen: Pkt[] = [];
  const klick = (cursor: Pkt, eingabe = LEERE_EINGABE) => {
    const ziel = zeichenZiel(lage(offen), cursor, eingabe, opt);
    const s = setzeZeichenPunkt(offen, ziel);
    if (s.art === "weiter") offen = s.offen;
    return { ziel, s };
  };
  // 1. Klick frei: auf das Raster
  assert.deepEqual(klick(P(101, 99)).ziel.punkt, P(100, 100));
  // 2. fast waagrecht: fluchtet mit dem Startpunkt (y = 100), x auf das Raster
  let k = klick(P(203, 102));
  assert.deepEqual(k.ziel.punkt, P(200, 100));
  nah(k.ziel.laenge, 100);
  // 3. Länge 75 getippt, Cursor ungefähr nach unten: genau 75 senkrecht
  k = klick(P(205, 160), { feld: "laenge", laenge: "75", winkel: "" });
  assert.equal(k.ziel.getippt, true);
  assert.deepEqual(k.ziel.punkt, P(200, 175));
  nah(k.ziel.winkel, 90);
  // 4. fluchtet mit dem letzten Punkt (y = 175) und mit dem ersten (x = 100)
  k = klick(P(102, 176));
  assert.deepEqual(k.ziel.punkt, P(100, 175));
  assert.equal(k.ziel.schliesst, false);
  // derselbe Punkt noch einmal: nichts
  assert.equal(klick(P(100, 175)).s.art, "nichts");
  // 5. auf den ersten Punkt: schließt
  k = klick(P(101, 101));
  assert.equal(k.ziel.schliesst, true);
  assert.deepEqual(k.s, { art: "fertig", punkte: [P(100, 100), P(200, 100), P(200, 175), P(100, 175)] });

  // Fang an einer vorhandenen Aussparung und am Flächenrand
  const mitForm = { umriss, formen: [{ id: "a1", punkte: [P(50, 50), P(90, 50), P(90, 110)] }], offen: [] };
  let z = zeichenZiel(mitForm, P(92, 108), LEERE_EINGABE, opt);
  assert.equal(z.fang.punktId, "a1:e2");
  assert.deepEqual(z.punkt, P(90, 110));
  z = zeichenZiel(mitForm, P(398, 297), LEERE_EINGABE, opt);
  assert.equal(z.fang.punktId, "rand:e2");
  z = zeichenZiel(mitForm, P(133, 297), LEERE_EINGABE, opt);
  assert.equal(z.fang.art, "linie");
  assert.equal(z.punkt.y, 300);
  // Alt: Fang aus
  assert.deepEqual(zeichenZiel(mitForm, P(92.3, 108.4), LEERE_EINGABE, { ...opt, aktiv: false }).punkt, P(92.3, 108.4));

  // Neue Aussparung: Bedingungen wie beim Zeichnen von Wänden; ohne Automatik keine.
  const a = neueAussparung(offen, "", true, "neu1");
  assert.equal(a.name, "Aussparung");
  assert.deepEqual(a.bedingungen, [
    { art: "waagrecht", kante: 0 },
    { art: "senkrecht", kante: 1 },
    { art: "waagrecht", kante: 2 },
    { art: "senkrecht", kante: 3 },
  ]);
  assert.equal(neueAussparung(offen, "Kamin", false, "neu2").bedingungen, undefined);
  assert.equal(freierName([]), "Aussparung");
  assert.equal(freierName(["Aussparung", "Aussparung 2", "Kamin"]), "Aussparung 3");
});

test("Zeichnen: Schließen mit Enter prüft die Form (Selbstüberschneidung, zu wenig Ecken)", () => {
  assert.deepEqual(schliesseVieleck([P(0, 0), P(100, 0), P(100, 80)]), { art: "fertig", punkte: [P(0, 0), P(100, 0), P(100, 80)] });
  const schleife = schliesseVieleck([P(100, 100), P(200, 200), P(200, 100), P(100, 210)]);
  assert.equal(schleife.art, "nichts");
  assert.match(schleife.art === "nichts" ? (schleife.grund ?? "") : "", /selbst überschneiden/);
  const zuwenig = schliesseVieleck([P(0, 0), P(100, 0)]);
  assert.match(zuwenig.art === "nichts" ? (zuwenig.grund ?? "") : "", /drei Ecken/);
});

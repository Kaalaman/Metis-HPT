import { test } from "node:test";
import assert from "node:assert/strict";
import type { Material } from "../library.ts";
import {
  type Flaeche,
  type Pt,
  type VerlegeEinstellungen,
  berechneBahn,
  berechneLattung,
  berechneLayout,
  berechneReste,
  berechneResteAusLayout,
  berechneSchuettung,
  einstellungenMitFormat,
  flaecheNetto_cm2,
  lieferBedarf,
  ringFlaeche,
  schneide,
  versetzeRing,
  vorschlagAusMaterial,
} from "./index.ts";

// Nur künstliche Testwerte ("Testplatte 60×60" usw.).

const nah = (a: number, b: number, tol = 1e-6): void => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);
const P = (...xy: number[]): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i < xy.length; i += 2) out.push({ x: xy[i]!, y: xy[i + 1]! });
  return out;
};
const rechteck = (w: number, h: number, x = 0, y = 0): Pt[] => P(x, y, x + w, y, x + w, y + h, x, y + h);
const R300: Flaeche = { punkte: rechteck(300, 240), aussparungen: [] };
/** Testplatte 60×60 cm, alles andere neutral. */
const platte = (mehr: Partial<VerlegeEinstellungen> = {}): VerlegeEinstellungen => ({
  ...einstellungenMitFormat(600, 600),
  ...mehr,
});

function testMaterial(mehr: Partial<Material>): Material {
  return {
    id: "test",
    name: "Testmaterial",
    kategorie: "Test",
    hersteller: null,
    rohdichte_kg_m3: null,
    lambda_w_mk: null,
    mu_min: null,
    mu_max: null,
    sd_m: null,
    sd_max_m: null,
    c_j_kgk: null,
    verlegeart: "platten",
    format: null,
    ergiebigkeit: null,
    preis: null,
    quellen: [],
    hinweis: null,
    ...mehr,
  };
}

test("Vorschlag aus Material: Format vorhanden / Format fehlt", () => {
  const ok = vorschlagAusMaterial(
    testMaterial({ format: { l_mm: 600, b_mm: 300, dicken_mm: [10] }, verarbeitung: { fuge_mm: 3, verband: "halb" } }),
  );
  assert.equal(ok.status, "ok");
  if (ok.status === "ok") {
    assert.equal(ok.einstellungen.l_mm, 600);
    assert.equal(ok.einstellungen.b_mm, 300);
    assert.equal(ok.einstellungen.fuge_mm, 3);
    assert.equal(ok.einstellungen.verband, "halb");
    assert.deepEqual(ok.hinweise, []);
  }
  // Ohne Fuge/Verband: neutral vorbelegt und gemeldet.
  const neutral = vorschlagAusMaterial(testMaterial({ format: { l_mm: 600, b_mm: 600, dicken_mm: [] } }));
  assert.equal(neutral.status, "ok");
  if (neutral.status === "ok") {
    assert.equal(neutral.einstellungen.fuge_mm, 0);
    assert.equal(neutral.hinweise.length, 2);
  }
  // Kein Format oder nur eine Seite: kein Vorschlag.
  assert.equal(vorschlagAusMaterial(testMaterial({ format: null })).status, "format-fehlt");
  const halb = vorschlagAusMaterial(testMaterial({ format: { l_mm: 600, b_mm: null, dicken_mm: [] } }));
  assert.equal(halb.status, "format-fehlt");
  if (halb.status === "format-fehlt") assert.match(halb.grund, /Format fehlt/);
  // Layout ohne Format: Status statt Rechnung.
  assert.equal(berechneLayout(R300, platte({ l_mm: 0 })).status, "format-fehlt");
});

test("Rechteck 300×240, Testplatte 60×60 ohne Fuge: 20 ganze, 0 Zuschnitte", () => {
  // 300/60 = 5 Spalten, 240/60 = 4 Reihen → 20 ganze Platten, 7,2 m².
  const L = berechneLayout(R300, platte());
  assert.equal(L.status, "ok");
  assert.equal(L.kennzahlen.ganze, 20);
  assert.equal(L.kennzahlen.zuschnitte, 0);
  assert.equal(L.kennzahlen.platten, 20);
  nah(L.kennzahlen.verlegt_m2, 7.2);
  nah(L.kennzahlen.flaeche_m2, 7.2);
  nah(L.kennzahlen.fugenanteil_prozent, 0);
  assert.ok(L.stuecke.every((s) => s.ganz && s.punkte.length === 4 && s.laenge_mm === 600 && s.breite_mm === 600));
});

test("Mit Fuge 5 mm: 12 ganze, 8 Zuschnitte, Fugenanteil", () => {
  // Teilung 60,5 cm. Spalten beginnen bei 0 / 60,5 / 121 / 181,5 / 242 → 4 ganze + 1 Zuschnitt 58 cm.
  // Reihen beginnen bei 0 / 60,5 / 121 / 181,5 → 3 ganze + 1 Zuschnitt 58,5 cm.
  // Ganze: 4·3 = 12. Zuschnitte: 4 (letzte Reihe) + 3 (letzte Spalte) + 1 Ecke = 8.
  // Belegt: (4·60+58) · (3·60+58,5) = 298 · 238,5 = 71 073 cm². Fugen: (72 000 − 71 073)/72 000 = 1,2875 %.
  const L = berechneLayout(R300, platte({ fuge_mm: 5 }));
  assert.equal(L.kennzahlen.ganze, 12);
  assert.equal(L.kennzahlen.zuschnitte, 8);
  nah(L.kennzahlen.verlegt_m2, 7.1073);
  nah(L.kennzahlen.fugenanteil_prozent, 1.2875);
  const ecke = L.stuecke.find((s) => s.reihe === 3 && s.spalte === 4)!;
  nah(ecke.laenge_mm, 580);
  nah(ecke.breite_mm, 585);
});

test("Halbverband und Drittelverband", () => {
  // Halb: Reihen 0 und 2: 5 ganze. Reihen 1 und 3 um 30 versetzt: 30 | 4 ganze | 30.
  // → 5+4+5+4 = 18 ganze, 4 Zuschnitte je 300 × 600 mm.
  const H = berechneLayout(R300, platte({ verband: "halb" }));
  assert.equal(H.kennzahlen.ganze, 18);
  assert.equal(H.kennzahlen.zuschnitte, 4);
  assert.ok(H.stuecke.filter((s) => !s.ganz).every((s) => s.laenge_mm === 300 && s.breite_mm === 600));
  nah(H.kennzahlen.verlegt_m2, 7.2);
  // Drittel: Reihe 0: 5 ganze; Reihe 1 (Versatz 20): 20 | 4 ganze | 40; Reihe 2 (Versatz 40): 40 | 4 ganze | 20; Reihe 3 wie 0.
  // → 5+4+4+5 = 18 ganze, 4 Zuschnitte mit Längen 200, 400, 400, 200.
  const D = berechneLayout(R300, platte({ verband: "drittel" }));
  assert.equal(D.kennzahlen.ganze, 18);
  assert.deepEqual(
    D.stuecke.filter((s) => !s.ganz).map((s) => [s.reihe, s.laenge_mm]),
    [
      [1, 200],
      [1, 400],
      [2, 400],
      [2, 200],
    ],
  );
  // Frei mit 150 mm je Reihe: Reihe 1 Versatz 15 → 15 | 4 ganze | 45.
  const F = berechneLayout(R300, platte({ verband: "frei", reihenversatz_mm: 150 }));
  assert.deepEqual(
    F.stuecke.filter((s) => !s.ganz && s.reihe === 1).map((s) => s.laenge_mm),
    [150, 450],
  );
});

test("Gedreht 45°", () => {
  // a) Quadrat 100×100, Platte mit Seite 50·√2 cm, Start (50,0), 45°:
  //    Die Platte (0,0) ist die eingeschriebene Raute (50,0)-(100,50)-(50,100)-(0,50) → 1 ganze.
  //    Die vier Ecken sind rechtwinklige Dreiecke (Katheten 50) → 4 Zuschnitte je 1250 cm²,
  //    umschrieben 707,107 × 353,553 mm (Hypotenuse × Höhe). Summe 1 m².
  const s = 500 * Math.SQRT2;
  const L = berechneLayout(
    { punkte: rechteck(100, 100), aussparungen: [] },
    { ...einstellungenMitFormat(s, s), winkel_grad: 45, start: { x: 50, y: 0 } },
  );
  assert.equal(L.kennzahlen.ganze, 1);
  assert.equal(L.kennzahlen.zuschnitte, 4);
  nah(L.kennzahlen.verlegt_m2, 1);
  for (const z of L.stuecke.filter((x) => !x.ganz)) {
    assert.equal(z.punkte.length, 3);
    nah(z.flaeche_cm2, 1250, 1e-4);
    nah(Math.max(z.laenge_mm, z.breite_mm), s, 0.01);
    nah(Math.min(z.laenge_mm, z.breite_mm), s / 2, 0.01);
  }
  // b) Rechteck 300×240 mit Testplatte 60×60 unter 45°: Ohne Fuge ist die ganze Fläche belegt.
  const M = berechneLayout(R300, platte({ winkel_grad: 45 }));
  nah(M.kennzahlen.verlegt_m2, 7.2, 1e-6);
  nah(M.kennzahlen.fugenanteil_prozent, 0, 1e-4);
  // c) Fläche selbst um 45° gedreht (im Raster ein Quadrat 120×120): 4 ganze Platten.
  const k = 120 * Math.SQRT1_2;
  const G = berechneLayout({ punkte: P(0, 0, k, k, 0, 2 * k, -k, k), aussparungen: [] }, platte({ winkel_grad: 45 }));
  assert.equal(G.kennzahlen.ganze, 4);
  assert.equal(G.kennzahlen.zuschnitte, 0);
});

test("Trapez", () => {
  // (0,0)-(300,0)-(240,120)-(0,120): Fläche (300+240)/2·120 = 32 400 cm². Schräge: x = 300 − y/2.
  // Reihe 0: 4 ganze, Platte 240..300 ist Trapez (60 → 30 breit): 45·60 = 2700 cm², umschrieben 600×600.
  // Reihe 1: 4 ganze, Platte 240..300 ist Dreieck (30 → 0): 900 cm², umschrieben 300×600.
  const L = berechneLayout({ punkte: P(0, 0, 300, 0, 240, 120, 0, 120), aussparungen: [] }, platte());
  assert.equal(L.kennzahlen.ganze, 8);
  assert.equal(L.kennzahlen.zuschnitte, 2);
  nah(L.kennzahlen.verlegt_m2, 3.24);
  const [a, b] = L.stuecke.filter((s) => !s.ganz);
  nah(a!.flaeche_cm2, 2700);
  assert.deepEqual([a!.laenge_mm, a!.breite_mm, a!.punkte.length], [600, 600, 4]);
  nah(b!.flaeche_cm2, 900);
  assert.deepEqual([b!.laenge_mm, b!.breite_mm, b!.punkte.length], [300, 600, 3]);
});

test("L-Form (nicht konvex) und mehrteilige Platte", () => {
  // L: 300×120 unten + 120×120 links oben = 50 400 cm².
  const Lf: Flaeche = { punkte: P(0, 0, 300, 0, 300, 120, 120, 120, 120, 240, 0, 240), aussparungen: [] };
  // Raster passend: Reihen 0,1 je 5, Reihen 2,3 je 2 → 14 ganze.
  const A = berechneLayout(Lf, platte());
  assert.equal(A.kennzahlen.ganze, 14);
  assert.equal(A.kennzahlen.zuschnitte, 0);
  // Raster um 30/30 verschoben: Die Platte [90,150]×[90,150] liegt über der Innenecke (120,120)
  // → ein L-förmiges Stück mit 6 Ecken, 3600 − 900 = 2700 cm², umschrieben 600×600.
  const B = berechneLayout(Lf, platte({ versatz_x_mm: 300, versatz_y_mm: 300 }));
  nah(B.kennzahlen.verlegt_m2, 5.04);
  const eck = B.stuecke.find((s) => s.reihe === 1 && s.spalte === 1)!;
  assert.equal(eck.ganz, false);
  assert.equal(eck.punkte.length, 6);
  nah(eck.flaeche_cm2, 2700);
  assert.deepEqual([eck.laenge_mm, eck.breite_mm], [600, 600]);
  // U-Form 100×100 mit Einschnitt [30,70]×[40,100], Testplatte 100×60:
  // Reihe 0 [0..60]: ein Stück mit 8 Ecken, 6000 − 40·20 = 5200 cm².
  // Reihe 1 [60..120]: zwei getrennte Stücke je 30×40 cm.
  const U: Flaeche = { punkte: P(0, 0, 100, 0, 100, 100, 70, 100, 70, 40, 30, 40, 30, 100, 0, 100), aussparungen: [] };
  const C = berechneLayout(U, einstellungenMitFormat(1000, 600));
  assert.equal(C.kennzahlen.ganze, 0);
  assert.equal(C.kennzahlen.zuschnitte, 3);
  assert.equal(C.kennzahlen.platten, 2);
  const r0 = C.stuecke.filter((s) => s.reihe === 0);
  assert.equal(r0.length, 1);
  assert.equal(r0[0]!.punkte.length, 8);
  nah(r0[0]!.flaeche_cm2, 5200);
  const r1 = C.stuecke.filter((s) => s.reihe === 1);
  assert.deepEqual(
    r1.map((s) => [s.teil, s.laenge_mm, s.breite_mm]),
    [
      [0, 300, 400],
      [1, 300, 400],
    ],
  );
});

test("Aussparung in der Mitte", () => {
  // a) Aussparung genau eine Platte [120,180]×[60,120] → 19 ganze.
  const A = berechneLayout({ punkte: rechteck(300, 240), aussparungen: [rechteck(60, 60, 120, 60)] }, platte());
  assert.equal(A.kennzahlen.ganze, 19);
  assert.equal(A.kennzahlen.zuschnitte, 0);
  nah(A.kennzahlen.flaeche_m2, 7.2 - 0.36);
  // b) Aussparung 40×40 mitten in einer Platte → 19 ganze + 1 Zuschnitt mit Loch, 3600 − 1600 = 2000 cm².
  const B = berechneLayout({ punkte: rechteck(300, 240), aussparungen: [rechteck(40, 40, 130, 70)] }, platte());
  assert.equal(B.kennzahlen.ganze, 19);
  assert.equal(B.kennzahlen.zuschnitte, 1);
  const loch = B.stuecke.find((s) => !s.ganz)!;
  assert.equal(loch.loecher.length, 1);
  nah(loch.flaeche_cm2, 2000);
  assert.deepEqual([loch.laenge_mm, loch.breite_mm], [600, 600]);
  // c) Aussparung [90,150]×[90,150] über dem Kreuzungspunkt von vier Platten:
  //    16 ganze, 4 Zuschnitte je 3600 − 900 = 2700 cm².
  const C = berechneLayout({ punkte: rechteck(300, 240), aussparungen: [rechteck(60, 60, 90, 90)] }, platte());
  assert.equal(C.kennzahlen.ganze, 16);
  assert.equal(C.kennzahlen.zuschnitte, 4);
  for (const z of C.stuecke.filter((s) => !s.ganz)) nah(z.flaeche_cm2, 2700);
  nah(C.kennzahlen.verlegt_m2, 7.2 - 0.36);
  // d) Aussparung, die über den Rand hinausragt ([270,330]×[0,60]): eine Platte entfällt.
  const D = berechneLayout({ punkte: rechteck(300, 240), aussparungen: [rechteck(60, 60, 270, 0)] }, platte());
  nah(D.kennzahlen.flaeche_m2, 7.2 - 0.18);
  assert.equal(D.kennzahlen.ganze, 19);
  assert.equal(D.kennzahlen.zuschnitte, 1);
});

test("Randabstand", () => {
  // 10 mm rundum: belegbar [1,299]×[1,239] = 298·238 = 70 924 cm².
  // Start (0,0): Randspalten und Randreihen werden 59 cm → ganze nur 3 Spalten × 2 Reihen = 6, Zuschnitte 14.
  const A = berechneLayout(R300, platte({ randabstand_mm: 10 }));
  assert.equal(A.kennzahlen.ganze, 6);
  assert.equal(A.kennzahlen.zuschnitte, 14);
  nah(A.kennzahlen.belegbar_m2, 7.0924);
  nah(A.kennzahlen.verlegt_m2, 7.0924);
  nah(A.kennzahlen.flaeche_m2, 7.2);
  const ecke = A.stuecke.find((s) => s.reihe === 0 && s.spalte === 0)!;
  assert.deepEqual([ecke.laenge_mm, ecke.breite_mm], [590, 590]);
  // Start (1,1): Spalten 1..241 ganz, 241..299 = 58 cm; Reihen 1..181 ganz, 181..239 = 58 cm → 12 ganze, 8 Zuschnitte.
  const B = berechneLayout(R300, platte({ randabstand_mm: 10, start: { x: 1, y: 1 } }));
  assert.equal(B.kennzahlen.ganze, 12);
  assert.equal(B.kennzahlen.zuschnitte, 8);
  // Versetzen direkt: Rechteck 300×240 um 10 cm nach innen → 280×220.
  const v = versetzeRing(rechteck(300, 240), 10);
  assert.equal(v.exakt, true);
  nah(ringFlaeche(v.punkte), 280 * 220);
  // Abstand größer als die halbe Breite: nichts bleibt.
  assert.equal(versetzeRing(rechteck(300, 240), 130).leer, true);
  assert.equal(berechneLayout(R300, platte({ randabstand_mm: 1300 })).status, "flaeche-leer");
});

test("Startpunkt und Versatz verschieben das Raster", () => {
  // Start (30,0): je Reihe 30 | 4 ganze | 30 → 16 ganze, 8 Zuschnitte.
  const A = berechneLayout(R300, platte({ start: { x: 30, y: 0 } }));
  assert.equal(A.kennzahlen.ganze, 16);
  assert.equal(A.kennzahlen.zuschnitte, 8);
  // Dasselbe über versatz_x_mm = 300.
  const B = berechneLayout(R300, platte({ versatz_x_mm: 300 }));
  assert.equal(B.kennzahlen.ganze, 16);
  assert.equal(B.kennzahlen.zuschnitte, 8);
  // versatz_y_mm = 200: Reihen 20 | 60 | 60 | 60 | 40 → 3·5 = 15 ganze, 10 Zuschnitte.
  const C = berechneLayout(R300, platte({ versatz_y_mm: 200 }));
  assert.equal(C.kennzahlen.ganze, 15);
  assert.equal(C.kennzahlen.zuschnitte, 10);
  assert.deepEqual(
    [...new Set(C.stuecke.filter((s) => !s.ganz).map((s) => s.breite_mm))].sort((a, b) => a - b),
    [200, 400],
  );
});

test("Zu kleine Zuschnitte werden markiert", () => {
  // Start (55,0): Spalten 55 | 4 ganze | 5 → je Reihe ein Zuschnitt 550 mm und einer 50 mm.
  // minRest 100 mm: die vier 50-mm-Streifen sind zu klein, die 550er nicht.
  const L = berechneLayout(R300, platte({ start: { x: 55, y: 0 }, minRest_mm: 100 }));
  assert.equal(L.kennzahlen.ganze, 16);
  assert.equal(L.kennzahlen.zuschnitte, 8);
  assert.equal(L.kennzahlen.zuKlein, 4);
  assert.ok(L.stuecke.filter((s) => s.zuKlein).every((s) => s.laenge_mm === 50));
  assert.ok(L.stuecke.filter((s) => s.laenge_mm === 550).every((s) => !s.zuKlein));
});

test("Reste: Dielenreihen im wilden Verband, restNutzen an/aus", () => {
  // Raum 500×60 cm, Testdiele 2000×200 mm, wilder Verband, kein Sägeschnitt.
  // Reihe 0: 200 | 200 | 100 (Rest 100). Reihe 1 beginnt mit dem Rest: 100 | 200 | 200 (Rest 0).
  // Reihe 2: 200 | 200 | 100. → 6 ganze, 3 Zuschnitte je 1000×200 mm.
  const raum: Flaeche = { punkte: rechteck(500, 60), aussparungen: [] };
  const e: VerlegeEinstellungen = { ...einstellungenMitFormat(2000, 200), verband: "wild" };
  const L = berechneLayout(raum, e);
  assert.equal(L.kennzahlen.ganze, 6);
  assert.equal(L.kennzahlen.zuschnitte, 3);
  assert.deepEqual(
    L.stuecke.map((s) => [s.reihe, s.laenge_mm]),
    [
      [0, 2000],
      [0, 2000],
      [0, 1000],
      [1, 1000],
      [1, 2000],
      [1, 2000],
      [2, 2000],
      [2, 2000],
      [2, 1000],
    ],
  );
  // Mit Weiterverwendung: Zuschnitt 1 aus neuer Diele (Rest 1000), Zuschnitt 2 aus diesem Rest,
  // Zuschnitt 3 aus neuer Diele (Rest 1000 bleibt übrig). → 6 + 2 = 8 Dielen.
  // Eingekauft 8·0,4 = 3,2 m², verlegt 3,0 m² → Verschnitt 0,2 m² = 6,667 % der verlegten, 6,25 % der eingekauften Fläche.
  const an = berechneResteAusLayout(L.stuecke, e);
  assert.equal(an.platten_stueck, 8);
  assert.equal(an.angeschnitten, 2);
  assert.equal(an.ausRest, 1);
  nah(an.verschnitt_m2, 0.2);
  nah(an.verschnitt_prozent, 20 / 3);
  nah(an.verschnittAnteil_prozent, 6.25);
  assert.deepEqual(
    an.schnittliste.map((s) => [s.nr, s.reihe, s.quelle, s.platteNr, s.restNr]),
    [
      [1, 0, "platte", 1, null],
      [2, 1, "rest", 1, 1],
      [3, 2, "platte", 2, null],
    ],
  );
  assert.deepEqual(
    an.reste.map((r) => [r.platteNr, r.laenge_mm, r.breite_mm]),
    [[2, 1000, 200]],
  );
  nah(an.reste_m2, 0.2);
  // Ohne Weiterverwendung: jeder Zuschnitt eine Diele → 9 Dielen, Verschnitt 3,6 − 3,0 = 0,6 m² = 20 %.
  const aus = berechneResteAusLayout(L.stuecke, { ...e, restNutzen: false });
  assert.equal(aus.platten_stueck, 9);
  nah(aus.verschnitt_m2, 0.6);
  nah(aus.verschnitt_prozent, 20);
  assert.equal(aus.reste.length, 0);
});

test("Reste: Sägeschnitt und Drehen", () => {
  const z = (id: string, l: number, b: number) => ({
    id,
    reihe: 0,
    spalte: 0,
    teil: 0,
    ganz: false,
    laenge_mm: l,
    breite_mm: b,
    flaeche_cm2: (l * b) / 100,
  });
  const diele = { l_mm: 2000, b_mm: 200, restNutzen: true, drehbar: false };
  // Zwei Zuschnitte 1000×200 aus Testdiele 2000×200:
  // ohne Sägeschnitt passt der zweite in den Rest (1000) → 1 Diele;
  // mit 5 mm Sägeschnitt ist der Rest nur 995 → 2 Dielen, 2 Reste je 995×200.
  assert.equal(berechneReste([z("a", 1000, 200), z("b", 1000, 200)], { ...diele, saegeschnitt_mm: 0 }).platten_stueck, 1);
  const mitSchnitt = berechneReste([z("a", 1000, 200), z("b", 1000, 200)], { ...diele, saegeschnitt_mm: 5 });
  assert.equal(mitSchnitt.platten_stueck, 2);
  assert.deepEqual(
    mitSchnitt.reste.map((r) => [r.laenge_mm, r.breite_mm]),
    [
      [995, 200],
      [995, 200],
    ],
  );
  // Testplatte 600×600: Zuschnitt A 600×200 (größer, zuerst) → Rest 600×400.
  // Zuschnitt B 150×500 passt nur gedreht (500 ≤ 600, 150 ≤ 400).
  const platte60 = { l_mm: 600, b_mm: 600, saegeschnitt_mm: 0, restNutzen: true };
  const fest = berechneReste([z("B", 150, 500), z("A", 600, 200)], { ...platte60, drehbar: false });
  assert.equal(fest.platten_stueck, 2);
  const dreh = berechneReste([z("B", 150, 500), z("A", 600, 200)], { ...platte60, drehbar: true });
  assert.equal(dreh.platten_stueck, 1);
  assert.deepEqual(
    dreh.schnittliste.map((s) => [s.stueckId, s.quelle, s.gedreht]),
    [
      ["A", "platte", false],
      ["B", "rest", true],
    ],
  );
});

test("Lattung auf Rechteck und Trapez", () => {
  // Rechteck 300×240, Achsabstand 600 mm, Richtung 0°: Achsen bei y = 0, 60, 120, 180, 240 → 5 × 3,00 m = 15 m.
  const A = berechneLattung(R300, { achsabstand_mm: 600, winkel_grad: 0 });
  assert.equal(A.anzahl, 5);
  nah(A.gesamtlaenge_m, 15);
  assert.equal(A.bedarf, null);
  assert.ok(A.stuecke.every((s) => s.laenge_mm === 3000));
  // 90°: Achsen bei x = 0..300 → 6 × 2,40 m = 14,4 m.
  const B = berechneLattung(R300, { achsabstand_mm: 600, winkel_grad: 90 });
  assert.equal(B.anzahl, 6);
  nah(B.gesamtlaenge_m, 14.4);
  // Trapez: Achsen y = 0 / 60 / 120 → 300 + 270 + 240 cm = 8,1 m.
  const T = berechneLattung({ punkte: P(0, 0, 300, 0, 240, 120, 0, 120), aussparungen: [] }, { achsabstand_mm: 600, winkel_grad: 0 });
  assert.deepEqual(
    T.stuecke.map((s) => s.laenge_mm),
    [3000, 2700, 2400],
  );
  nah(T.gesamtlaenge_m, 8.1);
  // Aussparung [120,180]×[90,150]: Achse y = 120 wird geteilt (120 + 120 cm) → 6 Stücke, 15 − 0,6 = 14,4 m.
  const H = berechneLattung({ punkte: rechteck(300, 240), aussparungen: [rechteck(60, 60, 120, 90)] }, { achsabstand_mm: 600, winkel_grad: 0 });
  assert.equal(H.anzahl, 6);
  nah(H.gesamtlaenge_m, 14.4);
  // Lieferlänge 4 m ohne Stoßen: jedes 3-m-Stück braucht eine Stange → 5 Stück, Verschnitt 20 − 15 = 5 m.
  const L4 = berechneLattung(R300, { achsabstand_mm: 600, winkel_grad: 0, lieferlaenge_mm: 4000, stossen: false });
  assert.equal(L4.bedarf!.stueck, 5);
  nah(L4.bedarf!.verschnitt_m!, 5);
  // Lieferlänge 2 m ohne Stoßen: Stücke zu lang → keine Stückzahl.
  const L2 = berechneLattung(R300, { achsabstand_mm: 600, winkel_grad: 0, lieferlaenge_mm: 2000, stossen: false });
  assert.equal(L2.bedarf!.stueck, null);
  assert.equal(L2.bedarf!.zuLang_mm.length, 5);
  // Lieferlänge 2 m mit Stoßen: je Achse 1 ganze Stange + 1 m; fünf 1-m-Stücke aus 3 Stangen → 8 Stück, Verschnitt 1 m, 5 Stöße.
  const S2 = berechneLattung(R300, { achsabstand_mm: 600, winkel_grad: 0, lieferlaenge_mm: 2000, stossen: true });
  assert.equal(S2.bedarf!.stueck, 8);
  nah(S2.bedarf!.verschnitt_m!, 1);
  assert.equal(S2.bedarf!.stoesse, 5);
  // Ohne Achsabstand keine Rechnung.
  assert.equal(berechneLattung(R300, { achsabstand_mm: 0, winkel_grad: 0 }).status, "achsabstand-fehlt");
  // Sägeschnitt: drei Stücke 1000 aus Stangen 2000 mit 5 mm Schnitt → der Rest (995) reicht nicht → 3 Stangen.
  assert.equal(lieferBedarf([1000, 1000, 1000], 2000, false, 5).stueck, 3);
  assert.equal(lieferBedarf([1000, 1000, 1000], 2000, false, 0).stueck, 2);
});

test("Schüttung und Bahnen: Zuschläge nur wenn angegeben", () => {
  // 10 m² × 50 mm = 0,5 m³; mit 20 % Verdichtung 0,6 m³.
  const ohne = berechneSchuettung({ netto_m2: 10, dicke_mm: 50 });
  nah(ohne.volumen_m3, 0.5);
  nah(ohne.bedarf_m3, 0.5);
  assert.equal(ohne.verdichtung_prozent, null);
  const mit = berechneSchuettung({ netto_m2: 10, dicke_mm: 50, verdichtung_prozent: 20 });
  nah(mit.volumen_m3, 0.5);
  nah(mit.bedarf_m3, 0.6);
  assert.equal(mit.verdichtung_prozent, 20);
  // Bahn: 10 m², ohne Angabe 10 m²; mit 10 % → 11 m²; Breite 1000 / Überlappung 100 → 10·1000/900 = 11,111 m².
  nah(berechneBahn({ netto_m2: 10 }).bedarf_m2, 10);
  assert.equal(berechneBahn({ netto_m2: 10 }).ueberlappung_prozent, null);
  nah(berechneBahn({ netto_m2: 10, ueberlappung_prozent: 10 }).bedarf_m2, 11);
  nah(berechneBahn({ netto_m2: 10, bahnbreite_mm: 1000, ueberlappung_mm: 100 }).bedarf_m2, 100 / 9);
  // Nur eine der beiden Angaben: kein Zuschlag.
  nah(berechneBahn({ netto_m2: 10, bahnbreite_mm: 1000 }).bedarf_m2, 10);
});

test("Schneiden: deckungsgleiche Kanten, Nettofläche", () => {
  // Rechteck gegen sich selbst.
  const s = schneide({ punkte: rechteck(60, 60), aussparungen: [] }, rechteck(60, 60));
  assert.equal(s.length, 1);
  assert.equal(s[0]!.punkte.length, 4);
  nah(ringFlaeche(s[0]!.punkte), 3600);
  // Nur Berührung an einer Kante: leer.
  assert.equal(schneide({ punkte: rechteck(60, 60), aussparungen: [] }, rechteck(60, 60, 60, 0)).length, 0);
  // Umlaufsinn der Fläche ist egal.
  const rueck = schneide({ punkte: rechteck(60, 60).reverse(), aussparungen: [] }, rechteck(60, 60, 30, 30));
  nah(ringFlaeche(rueck[0]!.punkte), 900);
  // Zwei überlappende Aussparungen zählen nicht doppelt: 100×100 − ([10,50]×[10,50] ∪ [30,70]×[10,50]) = 10 000 − 2400.
  nah(flaecheNetto_cm2({ punkte: rechteck(100, 100), aussparungen: [rechteck(40, 40, 10, 10), rechteck(40, 40, 30, 10)] }), 7600);
});

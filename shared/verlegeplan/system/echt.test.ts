/**
 * Echte Geometrie der System-Verlegung: schräge Kanten, Hindernisse und Stufen auf einem Teil
 * der Reihenhöhe (gewollte Abweichung vom Original, siehe kern.ts). Jeder Fall ist von Hand
 * nachgerechnet; der Rechenweg steht im Kommentar. Alle Maße sind künstliche Testwerte.
 *
 * Gemeinsame Einstellungen: Platte 1000 × 400 mm (Nut und Feder), Sägeschnitt 3 mm,
 * Mindestlänge 200 mm, Mindestversatz 200 mm, Randabstand 0, erste Reihe 400 mm, ohne
 * Optimierung. Die Reihen liegen entlang x: Reihe 1 = y 0…400, Reihe 2 = y 400…800 …
 *
 * Wie eine Reihe gelegt wird (reihen.ts, wie im Original): Die erste Reihe beginnt mit einer
 * ganzen Platte am Anfang des längsten Abschnitts. Jede weitere probiert der Reihe nach als
 * Anfangsstück: das Reststück der Vorreihe (Plattenlänge − letztes Stück − Sägeschnitt, wenn
 * ≥ Mindestlänge), eine ganze Platte, eine halbe (500) … und nimmt das erste ohne Verstoß.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Flaeche } from "../poly.ts";
import type { P2 } from "./baender.ts";
import { bestimmeForm, paarLaenge } from "./form.ts";
import { berechneSystemVerlegung, systemStueckliste } from "./index.ts";
import { berechneSystem, planeSystem, type SystemErgebnis, type SystemPlatte, type SystemRaum } from "./kern.ts";
import type { SystemParameter } from "./parameter.ts";

const TEST: SystemParameter = {
  plattenlaenge_mm: 1000,
  plattenbreite_mm: 400,
  kante: "nut-feder",
  mitLeisten: false,
  leistenbreite_mm: 50,
  leistenlaenge_mm: 3000,
  reihenrichtung: "x",
  beginnGegenueber: false,
  randabstand_mm: 0,
  randreihenGleich: false,
  ersteReihe_mm: 400,
  randreiheMindestbreite_mm: 0,
  schmaleStreifenVermeiden: false,
  mindestStreifenbreite_mm: 0,
  plattenMindestlaenge_mm: 200,
  plattenVersatz_mm: 200,
  leistenWandabstand_mm: 10,
  leistenStossfuge_mm: 2,
  leistenMindestlaenge_mm: 300,
  leistenVersatz_mm: 300,
  saegeschnitt_mm: 3,
  resteNutzen: true,
  optimieren: false,
  leistenOptimieren: false,
  randreihenAusResten: true,
  laengsrestNutzen: true,
  verschnittzuschlag_prozent: 0,
};

const P = (a: number[][]): P2[] => a.map((q) => ({ x: q[0]!, y: q[1]! }));
const R = (x: number, y: number, w: number, h: number): P2[] => P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
const nah = (a: number, b: number, eps = 1e-6): void => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);

function rechne(raum: SystemRaum, p: Partial<SystemParameter> = {}): SystemErgebnis {
  const r = berechneSystem(raum, { ...TEST, ...p });
  assert.equal(r.ok, true);
  if (!r.ok) throw new Error("unreachable");
  return r;
}

/** Stücke einer Reihe als [u0, u1, Art, Fläche in mm²] (gerundet). */
const reihe = (r: SystemErgebnis, i: number): [number, number, string, number][] => r.platten.filter((x) => x.reihe === i).map((x) => [Math.round(x.u0), Math.round(x.u1), x.type, Math.round(x.flaeche_mm2)]);
const stueck = (r: SystemErgebnis, i: number, u0: number): SystemPlatte => r.platten.find((x) => x.reihe === i && Math.abs(x.u0 - u0) < 0.5)!;

test("Trapezraum: Schrägschnitt am Reihenende, Rest der ersten Reihe beginnt die zweite", () => {
  // Raum (0,0) (2500,0) (2900,800) (0,800): rechte Wand schräg, x = 2500 + y/2.
  // Reihe 1 (y 0…400): reicht unten bis 2500, oben bis 2700.
  //   Platten 0…1000, 1000…2000 ganz; drittes Stück 2000…2700 (Materialrechteck 700 × 400):
  //   Trapez mit Länge 500 an der Vorreihe (y = 0) und 700 an der Folgereihe (y = 400),
  //   Fläche (500 + 700) / 2 × 400 = 240 000 mm². Schnittkante: 200 mm Lauf auf 400 mm Breite,
  //   Winkel zur Längskante atan(400 / 200) = 63,43°.
  //   Rechteckiger Rest der Platte: 1000 − 700 − 3 = 297 mm (≥ Mindestlänge 200).
  // Reihe 2 (y 400…800): reicht unten bis 2700, oben bis 2900. Beginnt mit dem Rest 297:
  //   0…297, 297…1297, 1297…2297, 2297…2900. Stöße 297 / 1297 / 2297 gegen 1000 / 2000 der
  //   Vorreihe: kleinster Abstand 297 ≥ 200 → kein Verstoß.
  //   Letztes Stück: 403 an der Vorreihe, 603 an der Folgereihe, (403 + 603) / 2 × 400 = 201 200 mm².
  // Verlegt: Raumfläche (2500 + 2900) / 2 × 800 = 2 160 000 mm² = 2,16 m²
  //   (Probe: 400 000 + 400 000 + 240 000 + 118 800 + 400 000 + 400 000 + 201 200).
  // Platten: 4 ganze + eine für [700 schräg + 297] + eine für [603 schräg] = 6 → 2,4 m² gekauft.
  // Verschnitt 2,4 − 2,16 = 0,24 m² = 10 %. Übriger Rest: 1000 − 603 − 3 = 394 mm.
  // (Das Original rechnete 2700 × 400 + 2900 × 400 = 2,24 m² als verlegt.)
  const r = rechne({ punkte: P([[0, 0], [2500, 0], [2900, 800], [0, 800]]), hindernisse: [] });
  assert.equal(r.echteGeometrie, true);
  assert.deepEqual(reihe(r, 0), [
    [0, 1000, "full", 400000],
    [1000, 2000, "full", 400000],
    [2000, 2700, "end", 240000],
  ]);
  assert.deepEqual(reihe(r, 1), [
    [0, 297, "start", 118800],
    [297, 1297, "full", 400000],
    [1297, 2297, "full", 400000],
    [2297, 2900, "end", 201200],
  ]);
  const s = stueck(r, 0, 2000);
  assert.equal(s.form.art, "schraeg");
  nah(s.form.laengeVorreihe_mm, 500, 0.02);
  nah(s.form.laengeFolgereihe_mm, 700, 0.02);
  assert.equal(s.form.schnitte.length, 1);
  nah(s.form.schnitte[0]!.winkel_grad, 63.4349, 1e-3);
  assert.equal(s.form.schnitte[0]!.ende, "ende");
  assert.match(s.form.text, /^Schrägschnitt: Länge 500 mm an der Vorreihe, 700 mm an der Folgereihe; Winkel zur Längskante 63,4° \(Ende, 200 auf 400 mm\)$/);
  // Das schräge Stück und das Anfangsstück der zweiten Reihe kommen aus derselben Platte.
  assert.equal(s.nr, "3a");
  assert.equal(stueck(r, 1, 0).nr, "3b");
  assert.equal(r.plattenAnzahl, 6);
  assert.equal(r.plattenGanz, 4);
  assert.equal(r.plattenZuschnitte, 3);
  assert.equal(r.plattenSchraeg, 2);
  assert.equal(r.plattenAusgeklinkt, 0);
  nah(r.plattenVerlegt_m2, 2.16);
  nah(r.plattenGekauft_m2, 2.4);
  nah(r.plattenVerschnitt_m2, 0.24);
  nah(r.plattenVerschnitt_prozent, 10);
  nah(r.flaeche_m2, 2.16);
  assert.equal(r.plattenVersatzVerstoesse, 0);
  assert.equal(r.plattenZuKurz, 0);
  assert.deepEqual(r.plattenReste, [{ aus: "6", laenge_mm: 394, breite_mm: 400 }]);
  // Schnittliste: Maß des Materialrechtecks und die Form.
  assert.deepEqual(
    r.plattenSchnittliste.map((x) => [x.nr, x.mass, x.form.split(":")[0]]),
    [
      ["3a", "700 × 400", "Schrägschnitt"],
      ["3b", "297 × 400", "gerade"],
      ["6", "603 × 400", "Schrägschnitt"],
    ],
  );
  assert.deepEqual(r.hinweise, []);
});

test("Abgeschnittene Dreiecksecke: Fünfeck-Stück, schräger Abschnitt ohne Gegenstück ist Abfall", () => {
  // Rechteck 2000 × 800, Ecke oben rechts abgeschnitten: (2000,500) – (1700,800), also 300 × 300.
  // Reihe 1 (y 0…400): die Schräge beginnt erst bei y = 500 → Rechteckband, 0…1000, 1000…2000 ganz.
  // Reihe 2 (y 400…800): kein Rest (letztes Stück der Vorreihe ist ganz). Ganze Platte als Anfang
  //   → Stoß bei 1000 genau über dem Stoß der Vorreihe → Verstoß. Halbe Platte (500):
  //   0…500, 500…1500, 1500…2000; Stöße 500 / 1500, Abstand zu 1000 je 500 → in Ordnung.
  //   Letztes Stück (Materialrechteck 500 × 400): Fünfeck, Fläche 500 × 400 − 300 × 300 / 2 = 155 000 mm²;
  //   Länge 500 an der Vorreihe, 200 an der Folgereihe (1700 − 1500); Schnitt 45°.
  // Verlegt: 2000 × 800 − 45 000 = 1 555 000 mm².
  // Platten: Anfangsstück 500 und schräges Endstück 500 passen nicht in eine Platte
  //   (500 + 3 + 500 > 1000 – das Endstück ist an der Vorreihe volle 500 lang) → je eine Platte.
  //   Zusammen 2 + 1 + 1 + 1 = 5 Platten = 2,0 m²; Reste 497 und 497.
  const r = rechne({ punkte: P([[0, 0], [2000, 0], [2000, 500], [1700, 800], [0, 800]]), hindernisse: [] });
  assert.deepEqual(
    r.baender.map((b) => b.echt),
    [false, true],
  );
  assert.deepEqual(reihe(r, 0), [
    [0, 1000, "full", 400000],
    [1000, 2000, "full", 400000],
  ]);
  assert.deepEqual(reihe(r, 1), [
    [0, 500, "start", 200000],
    [500, 1500, "full", 400000],
    [1500, 2000, "end", 155000],
  ]);
  const s = stueck(r, 1, 1500);
  assert.equal(s.kontur.length, 5);
  nah(s.form.laengeVorreihe_mm, 500, 0.02);
  nah(s.form.laengeFolgereihe_mm, 200, 0.02);
  nah(s.form.schnitte[0]!.winkel_grad, 45, 1e-6);
  nah(s.form.schnitte[0]!.du_mm, 300);
  nah(s.form.schnitte[0]!.dv_mm, 300);
  assert.equal(r.plattenAnzahl, 5);
  nah(r.plattenVerlegt_m2, 1.555);
  nah(r.plattenGekauft_m2, 2.0);
  assert.deepEqual(
    r.plattenReste.map((x) => x.laenge_mm),
    [497, 497],
  );
  assert.equal(r.plattenVersatzVerstoesse, 0);
});

test("Hindernis halb in der Reihe: Ausklinkung im Stück, Reihe nicht geteilt, Fläche abgezogen", () => {
  // Raum 3000 × 800, Hindernis 300 × 200 an der unteren Wand: x 1200…1500, y 0…200 (halbe Reihenhöhe).
  // Reihe 1 (y 0…400): eine zusammenhängende Fläche 0…3000. 0…1000 ganz; 1000…2000 mit Ausklinkung
  //   300 × 200 an der Kante zur Vorreihe, 200 mm vom Stückanfang (1200 − 1000):
  //   Fläche 400 000 − 60 000 = 340 000 mm²; 2000…3000 ganz. Stöße 1000 und 2000.
  // Reihe 2 (y 400…800): Rechteckband; ganze Platte als Anfang → Stöße auf denen der Vorreihe;
  //   halbe Platte: 0…500, 500…1500, 1500…2500, 2500…3000.
  // Verlegt: 3000 × 800 − 300 × 200 = 2 340 000 mm².
  // Platten: Reihe 1 drei; Reihe 2 vier (500 | 1000 | 1000 | 500; 500 + 3 + 500 > 1000) → 7.
  // Ganz verlegt: 2 in Reihe 1 (das ausgeklinkte Stück ist ein Zuschnitt), 2 in Reihe 2.
  const r = rechne({ punkte: R(0, 0, 3000, 800), hindernisse: [R(1200, 0, 300, 200)] });
  assert.deepEqual(
    r.baender.map((b) => b.echt),
    [true, false],
  );
  assert.deepEqual(
    r.baender[0]!.abschnitte.map((q) => q.map(Math.round)),
    [[0, 3000]],
  );
  assert.deepEqual(reihe(r, 0), [
    [0, 1000, "full", 400000],
    [1000, 2000, "full", 340000],
    [2000, 3000, "full", 400000],
  ]);
  assert.deepEqual(
    reihe(r, 1).map((x) => [x[0], x[1]]),
    [
      [0, 500],
      [500, 1500],
      [1500, 2500],
      [2500, 3000],
    ],
  );
  const s = stueck(r, 0, 1000);
  assert.equal(s.form.art, "ausklinkung");
  assert.deepEqual(
    s.form.ausklinkungen.map((a) => [Math.round(a.u_mm), Math.round(a.v_mm), Math.round(a.laenge_mm), Math.round(a.breite_mm), a.innen, a.rechteckig]),
    [[200, 0, 300, 200, false, true]],
  );
  assert.equal(s.form.text, "Ausklinkung 300 × 200 mm an der Kante zur Vorreihe, 200 mm vom Stückanfang");
  assert.equal(s.kontur.length, 8);
  assert.equal(r.plattenAnzahl, 7);
  assert.equal(r.plattenGanz, 4);
  assert.equal(r.plattenZuschnitte, 3);
  assert.equal(r.plattenAusgeklinkt, 1);
  nah(r.plattenVerlegt_m2, 2.34);
  nah(r.plattenVerschnitt_m2, 7 * 0.4 - 2.34);
  assert.equal(r.plattenVersatzVerstoesse, 0);
  // Die Schnittliste führt das ausgeklinkte Stück mit seiner Form.
  assert.deepEqual(
    r.plattenSchnittliste.find((x) => x.nr === s.nr),
    { nr: s.nr, mass: "1000 × 400", form: s.form.text },
  );

  // Hindernis mitten in der Reihe (ringsum Material): Ausschnitt innen, kein Durchzeichnen.
  // x 1200…1500, y 100…300 → Stück 1000…2000 mit Loch, Fläche 340 000 mm².
  const innen = rechne({ punkte: R(0, 0, 3000, 800), hindernisse: [R(1200, 100, 300, 200)] });
  const li = stueck(innen, 0, 1000);
  assert.equal(li.loecher.length, 1);
  nah(li.flaeche_mm2, 340000);
  assert.equal(li.form.text, "Ausschnitt 300 × 200 mm innen, 200 mm vom Stückanfang, 100 mm von der Kante zur Vorreihe");

  // Rasterlinie genau auf der Hinderniskante (x 1000…1300): linkes Stück bleibt ein Rechteck,
  // das rechte bekommt die Ausklinkung in der Ecke; der Stoß bei 1000 besteht (auf 200 mm).
  const kante = rechne({ punkte: R(0, 0, 3000, 800), hindernisse: [R(1000, 0, 300, 200)] });
  assert.equal(stueck(kante, 0, 0).form.art, "gerade");
  assert.equal(stueck(kante, 0, 1000).form.text, "Ausklinkung 300 × 200 mm in der Ecke Kante zur Vorreihe / Stückanfang");
  nah(kante.plattenVerlegt_m2, 2.34);
});

test("Hindernis über die volle Reihenhöhe: teilt die Reihe (Rechenweg des Originals)", () => {
  // Raum 3000 × 800, Hindernis x 1200…1500, y 0…400 (ganze Reihe 1).
  // Reihe 1: zwei Abschnitte 0…1200 und 1500…3000; das Raster beginnt am längeren (1500):
  //   Rasterlinien … 500, 1500, 2500 → Stücke 0…500, 500…1200 | 1500…2500, 2500…3000.
  // Reihe 2: Rest des letzten Stücks 1000 − 500 − 3 = 497 als Anfang → Stöße 497 / 1497 / 2497,
  //   nur 3 mm neben 500 und 2500 → Verstoß; ganze Platte: Stöße 1000 / 2000, Abstand 500 → in Ordnung.
  // Verlegt: 3000 × 800 − 300 × 400 = 2 280 000 mm².
  // Platten: Reihe 1 Anfangsstück 500, Endstücke 700 und 500 (500 + 3 + 500 > 1000: keine Paarung), 1 ganze;
  //   Reihe 2 drei ganze → 7 Platten.
  const r = rechne({ punkte: R(0, 0, 3000, 800), hindernisse: [R(1200, 0, 300, 400)] });
  assert.equal(r.echteGeometrie, false);
  assert.deepEqual(r.baender[0]!.abschnitte, [
    [0, 1200],
    [1500, 3000],
  ]);
  assert.deepEqual(reihe(r, 0), [
    [0, 500, "start", 200000],
    [500, 1200, "end", 280000],
    [1500, 2500, "full", 400000],
    [2500, 3000, "end", 200000],
  ]);
  assert.deepEqual(
    reihe(r, 1).map((x) => [x[0], x[1], x[2]]),
    [
      [0, 1000, "full"],
      [1000, 2000, "full"],
      [2000, 3000, "full"],
    ],
  );
  assert.equal(r.plattenAnzahl, 7);
  nah(r.plattenVerlegt_m2, 2.28);
  assert.ok(r.platten.every((x) => x.form.art === "gerade"));
  // Mit erzwungener echter Geometrie dasselbe (zwei getrennte Flächen statt einer Ausklinkung).
  const e = berechneSystem({ punkte: R(0, 0, 3000, 800), hindernisse: [R(1200, 0, 300, 400)] }, TEST, null, { geometrieErzwingen: true });
  assert.ok(e.ok);
  if (e.ok) {
    assert.deepEqual(reihe(e, 0), reihe(r, 0));
    assert.equal(e.plattenAnzahl, 7);
  }
});

test("L-Raum: Stufe in der Reihe – Ausklinkung in der Ecke und ein Stück mit halber Breite", () => {
  // L: (0,0) (3000,0) (3000,600) (1800,600) (1800,1200) (0,1200). Reihen 0…400, 400…800, 800…1200.
  // Reihe 1: Rechteck 0…3000, drei ganze Platten, Stöße 1000 / 2000.
  // Reihe 2 (y 400…800): unten (bis y = 600) 0…3000, oben 0…1800. Ganze Platte als Anfang: Stöße
  //   1000 und 2000 (bei 2000 liegt auf y 400…600 beidseits Material) auf denen der Vorreihe → Verstoß.
  //   Halbe Platte: Rasterlinien 500 / 1500 / 2500:
  //     0…500 (500 × 400), 500…1500 ganz,
  //     1500…2500: L-förmig, 1000 × 200 + 300 × 200 = 260 000 mm², Ausklinkung 700 × 200 in der Ecke
  //                Folgereihe / Stückende (ganze Platte nötig),
  //     2500…3000: nur y 400…600 → Materialrechteck 500 × 200, 100 000 mm².
  // Reihe 3 (y 800…1200): 0…1800. Rest 497 als Anfang → Stöße 497 / 1497 neben 500 / 1500 → Verstoß;
  //   ganze Platte: 0…1000, 1000…1800; Stoß 1000, Abstand 500 → in Ordnung.
  // Verlegt: 3000 × 600 + 1800 × 600 = 2 880 000 mm².
  // Platten: 3 + 4 (Anfangsstück 500 und Endstück 500 × 200: 500 + 3 + 500 > 1000) + 2 = 9 → 3,6 m².
  const r = rechne({ punkte: P([[0, 0], [3000, 0], [3000, 600], [1800, 600], [1800, 1200], [0, 1200]]), hindernisse: [] });
  assert.deepEqual(
    r.baender.map((b) => b.echt),
    [false, true, false],
  );
  assert.deepEqual(reihe(r, 1), [
    [0, 500, "start", 200000],
    [500, 1500, "full", 400000],
    [1500, 2500, "full", 260000],
    [2500, 3000, "end", 100000],
  ]);
  assert.deepEqual(reihe(r, 2), [
    [0, 1000, "full", 400000],
    [1000, 1800, "end", 320000],
  ]);
  const l = stueck(r, 1, 1500);
  assert.equal(l.form.text, "Ausklinkung 700 × 200 mm in der Ecke Kante zur Folgereihe / Stückende");
  assert.equal(l.kontur.length, 6);
  const schmal = stueck(r, 1, 2500);
  assert.deepEqual([schmal.v0, schmal.v1, schmal.h], [400, 600, 200]);
  assert.equal(schmal.form.art, "gerade");
  assert.equal(r.plattenAnzahl, 9);
  assert.equal(r.plattenGanz, 5);
  nah(r.plattenVerlegt_m2, 2.88);
  nah(r.flaeche_m2, 2.88);
  nah(r.plattenVerschnitt_m2, 0.72);
  assert.equal(r.plattenVersatzVerstoesse, 0);
  assert.equal(r.plattenZuKurz, 0);
});

test("Stück zerfällt in zwei Teile: schräges Hindernis quer durch die Reihe – zwei Stücke aus einer Platte", () => {
  // Raum 3000 × 400 (eine Reihe). Hindernis: Parallelogramm (1200,0) (1400,0) (1800,400) (1600,400),
  // schräg durch die ganze Reihe, waagrecht gemessen 200 breit.
  // Freie Fläche: links bis x = 1200 + y, rechts ab x = 1400 + y – zwei getrennte Flächen
  //   (0…1600 und 1400…3000, sie überlappen entlang x).
  // Raster 0 / 1000 / 2000. Das Plattenfeld 1000…2000 zerfällt:
  //   links  1000…1600: Trapez, 200 an der Vorreihe, 600 an der Folgereihe, (200 + 600) / 2 × 400 = 160 000 mm²
  //   rechts 1400…2000: Trapez, 600 an der Vorreihe, 200 an der Folgereihe, 160 000 mm²
  // Vier Stücke: 0…1000, 1000…1600, 1400…2000, 2000…3000.
  // Verlegt: 3000 × 400 − 200 × 400 = 1 120 000 mm².
  // Gegenstück: Das linke Stück endet auf der Höhe y bei 200 + y, das rechte beginnt 600 − y vor
  //   seinem Ende – zusammen überall 800, mit Sägeschnitt 803 ≤ 1000: beide kommen aus EINER Platte
  //   (nach den Materialrechtecken wären es 600 + 3 + 600 > 1000, also zwei). → 3 Platten.
  const raum = { punkte: R(0, 0, 3000, 400), hindernisse: [P([[1200, 0], [1400, 0], [1800, 400], [1600, 400]])] };
  const r = rechne(raum);
  assert.deepEqual(
    r.baender[0]!.abschnitte.map((q) => q.map(Math.round)),
    [[0, 3000]],
  );
  assert.deepEqual(reihe(r, 0), [
    [0, 1000, "full", 400000],
    [1000, 1600, "end", 160000],
    [1400, 2000, "start", 160000],
    [2000, 3000, "full", 400000],
  ]);
  assert.equal(r.plattenAnzahl, 3);
  assert.deepEqual(
    r.platten.map((x) => x.nr),
    ["1", "2a", "2b", "3"],
  );
  nah(r.plattenVerlegt_m2, 1.12);
  nah(r.plattenVerschnitt_m2, 0.08);
  assert.equal(r.plattenSchraeg, 2);
  const [links, rechts] = [stueck(r, 0, 1000), stueck(r, 0, 1400)];
  nah(links.form.laengeVorreihe_mm, 200, 0.02);
  nah(links.form.laengeFolgereihe_mm, 600, 0.02);
  nah(rechts.form.laengeVorreihe_mm, 600, 0.02);
  nah(rechts.form.laengeFolgereihe_mm, 200, 0.02);
  assert.equal(rechts.form.schnitte[0]!.ende, "anfang");
  nah(rechts.form.schnitte[0]!.winkel_grad, 45, 1e-6);
  // Breiter Sägeschnitt (250 mm > 200 mm Hindernisbreite): die Teile passen nicht mehr in eine Platte.
  assert.equal(rechne(raum, { saegeschnitt_mm: 250 }).plattenAnzahl, 4);
  // Ohne Reststück-Nutzung zählt jedes Stück als eigene Platte.
  assert.equal(rechne(raum, { resteNutzen: false }).plattenAnzahl, 4);
});

test("paarLaenge: schräger Abschnitt zählt nur mit geometrisch passendem Gegenstück", () => {
  // Endstück e: Trapez 0…700 breit an der Vorreihe (v = 0), 0…400 an der Folgereihe (v = 400).
  const e = { kontur: P([[0, 0], [700, 0], [400, 400], [0, 400]]), u0: 0, u1: 700, v0: 0, v1: 400, bv0: 0 };
  // Passendes Gegenstück s1 (in einer anderen Reihe, Band ab v = 1000): 300 an der Vorreihe, 600 an der
  // Folgereihe, schräge Kante am Anfang. Auf der Höhe v: e reicht bis 700 − 0,75 v, s1 braucht
  // 300 + 0,75 v → überall zusammen 1000 (Materialrechtecke: 700 + 600 = 1300).
  const s1 = { kontur: P([[5300, 1000], [5600, 1000], [5600, 1400], [5000, 1400]]), u0: 5000, u1: 5600, v0: 1000, v1: 1400, bv0: 1000 };
  nah(paarLaenge(e, s1), 1000, 1e-3);
  // Gespiegelte Schräge s2 (600 an der Vorreihe, 300 an der Folgereihe): unten treffen die langen
  // Seiten aufeinander, 700 + 600 = 1300 – der schräge Abschnitt nützt nichts.
  const s2 = { kontur: P([[5000, 1000], [5600, 1000], [5600, 1400], [5300, 1400]]), u0: 5000, u1: 5600, v0: 1000, v1: 1400, bv0: 1000 };
  nah(paarLaenge(e, s2), 1300, 1e-3);
  // Rechteck als Gegenstück: Summe der Längen.
  const s3 = { kontur: R(5000, 1000, 250, 400), u0: 5000, u1: 5250, v0: 1000, v1: 1400, bv0: 1000 };
  nah(paarLaenge(e, s3), 950, 1e-3);
  // Stücke auf verschiedenen Hälften der Plattenbreite liegen nebeneinander: die längere Länge.
  const unten = { kontur: R(0, 0, 600, 200), u0: 0, u1: 600, v0: 0, v1: 200, bv0: 0 };
  const oben = { kontur: R(0, 200, 500, 200), u0: 0, u1: 500, v0: 200, v1: 400, bv0: 0 };
  nah(paarLaenge(unten, oben), 600);
});

test("bestimmeForm: gerade, Schrägschnitt, Ausklinkung, beides", () => {
  assert.equal(bestimmeForm(R(0, 0, 500, 300), [], 0, 500, 0, 300, 150000).art, "gerade");
  // Dreieck (Spitze einer schrägen Wand): 600 an der Vorreihe, 0 an der Folgereihe.
  const d = bestimmeForm(P([[0, 0], [600, 0], [0, 400]]), [], 0, 600, 0, 400, 120000);
  assert.equal(d.art, "schraeg");
  nah(d.laengeVorreihe_mm, 600, 0.05);
  nah(d.laengeFolgereihe_mm, 0, 0.05);
  nah(d.schnitte[0]!.winkel_grad, (Math.atan2(400, 600) * 180) / Math.PI, 1e-9);
  // Schräge Ecke (100 × 100) am Ende und rechteckige Ausklinkung (200 × 100) am Anfang: beides.
  const k = P([[0, 100], [200, 100], [200, 0], [1000, 0], [1000, 300], [900, 400], [0, 400]]);
  const b = bestimmeForm(k, [], 0, 1000, 0, 400, 400000 - 20000 - 5000);
  assert.equal(b.art, "schraeg+ausklinkung");
  assert.equal(b.kurz, "Schrägschnitt + Ausklinkung");
  assert.equal(b.schnitte.length, 1);
  assert.deepEqual(
    b.ausklinkungen.map((a) => [a.u_mm, a.v_mm, a.laenge_mm, a.breite_mm, a.lage]),
    [[0, 0, 200, 100, "in der Ecke Kante zur Vorreihe / Stückanfang"]],
  );
});

test("Leisten: enden schräg an der wirklichen Kante, mit Wandabstand; am Hindernis unterbrochen", () => {
  // Trapez (0,0) (2000,0) (2425,850) (0,850): rechte Wand x = 2000 + y/2.
  // Bänder: Platte 0…400, Leiste 400…450, Platte 450…850. Leisten-Wandabstand 10 mm (Randabstand 0)
  //   → an beiden Enden 10 mm kürzer, gemessen entlang der Leiste.
  // Leistenband: Wand bei x = 2200 (y = 400) bis 2225 (y = 450) → Leiste 10 … 2190 / 2215.
  //   Eine Leiste (Lieferlänge 3000): Materiallänge 2205, Länge 2180 an der Vorreihe, 2205 an der Folgereihe,
  //   Fläche (2180 + 2205) / 2 × 50 = 109 625 mm²; Schnittwinkel atan(50 / 25) = 63,43°.
  const s = rechne({ punkte: P([[0, 0], [2000, 0], [2425, 850], [0, 850]]), hindernisse: [] }, { mitLeisten: true });
  assert.equal(s.leisten.length, 1);
  const l = s.leisten[0]!;
  nah(l.u0, 10, 1e-6);
  nah(l.u1, 2215, 1e-6);
  nah(l.flaeche_mm2, 109625, 1e-3);
  assert.equal(l.full, false);
  assert.equal(l.form.art, "schraeg");
  nah(l.form.laengeVorreihe_mm, 2180, 0.02);
  nah(l.form.laengeFolgereihe_mm, 2205, 0.02);
  nah(l.form.schnitte[0]!.winkel_grad, 63.4349, 1e-3);
  nah(s.leistenMeter, 2.205);
  assert.equal(s.leistenAnzahl, 1);
  assert.equal(s.leistenSchraeg, 1);
  assert.deepEqual(
    s.leistenSchnittliste.map((x) => [x.nr, x.mass, x.form.split(":")[0]]),
    [["L1", "2205", "Schrägschnitt"]],
  );

  // Rechteck 3000 × 850, Hindernis x 1200…1500, y 380…430: ragt 20 mm in die erste Plattenreihe
  // (Ausklinkung 300 × 20 an der Kante zur Folgereihe) und 30 mm in das Leistenband 400…450.
  // Die Leiste wird nicht ausgeklinkt, sondern unterbrochen: 10…1190 und 1510…2990
  // (je 10 mm Abstand zu Wand und Hindernis) = 1180 + 1480 = 2660 mm, beide aus einer Leiste
  // (1180 + 3 + 1480 ≤ 3000).
  const h = rechne({ punkte: R(0, 0, 3000, 850), hindernisse: [R(1200, 380, 300, 50)] }, { mitLeisten: true });
  assert.deepEqual(
    h.leisten.map((x) => [Math.round(x.u0), Math.round(x.u1), x.form.art]),
    [
      [10, 1190, "gerade"],
      [1510, 2990, "gerade"],
    ],
  );
  nah(h.leistenMeter, 2.66);
  assert.equal(h.leistenAnzahl, 1);
  assert.equal(stueck(h, 0, 1000).form.text, "Ausklinkung 300 × 20 mm an der Kante zur Folgereihe, 200 mm vom Stückanfang");
  nah(h.plattenVerlegt_m2, (3000 * 800 - 300 * 20) / 1e6);
  // Die zweite Plattenreihe (450…850) ist vom Hindernis nicht berührt.
  assert.equal(h.baender[2]!.echt, false);
});

test("Mindestlänge und Versatz gelten für die wirklichen Stücke und Stöße", () => {
  // (a) Stoß nur, wo Material liegt. Raum 3000 × 800, Reihe 2 als Vorgabe für den Versatz.
  //     Hindernis x 900…1100, y 400…800: sperrt die zweite Reihe um die Rasterlinie 1000.
  //     Reihe 1: 0…1000, 1000…2000, 2000…3000 (Stöße 1000, 2000).
  //     Reihe 2: Abschnitte 0…900 und 1100…3000, Raster ab 1100 mit ganzer Platte: 1100…2100, 2100…3000;
  //     links 100…900 und 0…100 (Rasterlinie 100). Stöße 100 und 2100: Abstand zu 1000 / 2000 der
  //     Vorreihe 900 bzw. 100 → der Stoß 2100 verletzt den Versatz 200 → nächster Versuch halbe Platte:
  //     Raster ab 600: 600…900 | 1100…1600, 1600…2600, 2600…3000; links 0…600. Stöße 600, 1600, 2600:
  //     Abstände 400 → in Ordnung. Über die echte Geometrie gerechnet dasselbe.
  const raum = { punkte: R(0, 0, 3000, 800), hindernisse: [R(900, 400, 200, 400)] };
  for (const erzwingen of [false, true]) {
    const e = berechneSystem(raum, TEST, null, { geometrieErzwingen: erzwingen });
    assert.ok(e.ok);
    if (!e.ok) return;
    assert.deepEqual(
      reihe(e, 1).map((x) => [x[0], x[1]]),
      [
        [0, 600],
        [600, 900],
        [1100, 1600],
        [1600, 2600],
        [2600, 3000],
      ],
      String(erzwingen),
    );
    assert.equal(e.plattenVersatzVerstoesse, 0);
  }
  // (b) Mindestlänge am wirklichen Stück: Raum 3000 × 400 mit dem schrägen Hindernis von oben
  //     (zwei Flächen 0…1600 und 1400…3000), Mindestlänge 650. Das Original sähe einen Abschnitt
  //     0…3000 und drei ganze Platten – kein kurzes Stück. Wirklich endet aber jedes Rasterfeld an
  //     der Schräge: Mit Anfangsstück f (≤ 1000) ist das erste Stück der rechten Fläche
  //     1400…(f + 1000) höchstens 600 lang. Es gibt also immer ein zu kurzes Stück – es wird gemeldet.
  const k = rechne({ punkte: R(0, 0, 3000, 400), hindernisse: [P([[1200, 0], [1400, 0], [1800, 400], [1600, 400]])] }, { plattenMindestlaenge_mm: 650 });
  assert.ok(k.plattenZuKurz >= 1);
  assert.ok(k.platten.some((x) => x.zuKurz && x.len < 650));
  assert.ok(k.hinweise.some((x) => /Plattenstück\(e\) kürzer als 650 mm/.test(x)));
});

test("Toleranz: Kanten bis 0,01 mm neben einer Reihengrenze oder Rasterlinie ergeben keine Splitter", () => {
  // Hindernis endet 0,004 mm über der Reihengrenze 400: gilt als volle Reihenhöhe, Band 2 unberührt.
  const a = rechne({ punkte: R(0, 0, 3000, 800), hindernisse: [R(1200, 0, 300, 400.004)] });
  assert.equal(a.echteGeometrie, false);
  assert.equal(a.platten.filter((x) => x.reihe === 1).length, 3);
  // Schräger Raum, dessen Ecke 0,004 mm neben der Reihengrenze liegt; Hindernis mit Kante 0,004 mm
  // neben der Rasterlinie 1000: kein Stück unter 1 mm, Summe der Stückflächen = freie Fläche.
  // Raum (0,0) (2500,0) (2700,399.996) (2700,800) (0,800); Hindernis x 1000.004…1300, y 0…200.
  // Freie Fläche: 2700 × 800 − 200 × 399,996 / 2 − 299,996 × 200 = 2 060 001,2 mm².
  const b = rechne({ punkte: P([[0, 0], [2500, 0], [2700, 399.996], [2700, 800], [0, 800]]), hindernisse: [R(1000.004, 0, 299.996, 200)] });
  assert.ok(
    b.platten.every((x) => x.len > 1 && x.h > 1),
    JSON.stringify(b.platten.map((x) => [x.len, x.h])),
  );
  nah(b.plattenVerlegt_m2 * 1e6, 2700 * 800 - (200 * 399.996) / 2 - 299.996 * 200, 20);
  assert.equal(stueck(b, 0, 0).form.art, "gerade");
});

test("Echte Geometrie auf Rechteckbändern ergibt dasselbe wie der Rechenweg des Originals", () => {
  const raeume: SystemRaum[] = [
    { punkte: R(0, 0, 3020, 1320), hindernisse: [] },
    { punkte: R(0, 0, 5000, 4000), hindernisse: [] },
    { punkte: R(0, 0, 4700, 4100), hindernisse: [R(-200, 1900, 5100, 380)] },
    { punkte: R(0, 0, 5200, 3800), hindernisse: [R(2100, -200, 450, 4200)] },
  ];
  const varianten: Partial<SystemParameter>[] = [
    {},
    { mitLeisten: true, randabstand_mm: 10, leistenWandabstand_mm: 30, leistenlaenge_mm: 2000 },
    { kante: "stumpf", optimieren: true },
    { mitLeisten: true, optimieren: true, leistenOptimieren: true, randreihenGleich: true, randabstand_mm: 8, leistenlaenge_mm: 2000 },
    { reihenrichtung: "y", beginnGegenueber: true, ersteReihe_mm: 250 },
  ];
  // Auf 0,001 mm gerundet (−0 wird 0).
  const rund = (x: number): number => Math.round(x * 1e3) || 0;
  for (const raum of raeume)
    for (const v of varianten) {
      const a = berechneSystem(raum, { ...TEST, ...v });
      const b = berechneSystem(raum, { ...TEST, ...v }, null, { geometrieErzwingen: true });
      assert.ok(a.ok && b.ok);
      if (!a.ok || !b.ok) continue;
      assert.equal(b.echteGeometrie, true);
      const kurz = (r: SystemErgebnis): unknown => ({
        platten: r.platten.map((x) => [rund(x.u0), rund(x.u1), rund(x.v0), rund(x.v1), x.type, x.nr, x.form.art]),
        leisten: r.leisten.map((x) => [rund(x.u0), rund(x.u1), x.full, x.nr]),
        zahlen: [r.plattenAnzahl, r.leistenAnzahl, r.plattenGanz, r.plattenZuschnitte, r.plattenVersatzVerstoesse, r.plattenZuKurz, r.leistenVersatzVerstoesse, r.leistenZuKurz],
        hinweise: r.hinweise,
      });
      if (!a.echteGeometrie) assert.deepEqual(kurz(b), kurz(a), JSON.stringify(v));
      nah(b.plattenVerlegt_m2, a.plattenVerlegt_m2, 1e-9);
      nah(b.leistenMeter, a.leistenMeter, 1e-9);
    }
});

test("Stumpfe Platten: Materialrechteck mit verringerter Breite, Verschnitt aus den echten Flächen", () => {
  // L-Raum wie oben, stumpfe Platten: Das Stück 2500…3000 (nur y 400…600) braucht nur 500 × 200 mm
  // und wird wie alle Stücke als Rechteck in die Platten gepackt.
  const r = rechne({ punkte: P([[0, 0], [3000, 0], [3000, 600], [1800, 600], [1800, 1200], [0, 1200]]), hindernisse: [] }, { kante: "stumpf" });
  nah(r.plattenVerlegt_m2, 2.88);
  assert.ok(r.platten.some((x) => Math.round(x.len) === 500 && Math.round(x.h) === 200));
  // 2,88 m² in Platten zu 0,4 m²: mindestens 8, höchstens die 9 der Nut-und-Feder-Rechnung.
  assert.ok(r.plattenAnzahl >= 8 && r.plattenAnzahl <= 9, String(r.plattenAnzahl));
  nah(r.plattenVerschnitt_m2, r.plattenAnzahl * 0.4 - 2.88);
});

test("Mit Optimierung und beliebiger Lage: Stücke decken die freie Fläche; gleiche Eingabe, gleiches Ergebnis", () => {
  // Schiefes Viereck mit Vieleck-Hindernis (Dreieck) und Rechteck-Hindernis, das über den Rand ragt; Randabstand 10.
  const raum: SystemRaum = {
    punkte: P([[0, 0], [4600, -250], [4900, 3700], [-200, 3300]]),
    hindernisse: [P([[1800, 1200], [2600, 1400], [2300, 2200]]), R(-300, 1000, 600, 700)],
  };
  const gauss = (q: readonly P2[]): number => Math.abs(q.reduce((s, c, i) => s + c.x * q[(i + 1) % q.length]!.y - q[(i + 1) % q.length]!.x * c.y, 0)) / 2;
  for (const v of [{}, { reihenrichtung: "y" as const, beginnGegenueber: true }, { kante: "stumpf" as const }, { mitLeisten: true, leistenlaenge_mm: 2000 }]) {
    const p = { ...TEST, randabstand_mm: 10, optimieren: true, leistenOptimieren: true, ...v };
    const a = planeSystem(raum, p);
    const b = planeSystem(raum, p);
    assert.ok(a.ok && b.ok);
    if (!a.ok || !b.ok) continue;
    assert.deepEqual(
      a.platten.map((x) => [x.u0, x.u1, x.nr]),
      b.platten.map((x) => [x.u0, x.u1, x.nr]),
    );
    if (!p.mitLeisten) {
      // Ohne Leisten sind alle Bänder Plattenbänder: Die Stückflächen liegen zwischen
      // "Raum minus beide Hindernisse ganz" und "Raum minus Dreieck" (das Rand-Hindernis liegt nur
      // zum Teil im Raum), jeweils nach Randabstand (Gaußsche Flächenformel).
      const raumF = gauss(a.R);
      const summe = a.platten.reduce((s, x) => s + x.flaeche_mm2, 0);
      assert.ok(summe < raumF - gauss(a.O[0]!) + 1 && summe > raumF - gauss(a.O[0]!) - gauss(a.O[1]!) - 1, `${summe} / ${raumF}`);
    }
    assert.ok(a.platten.every((x) => x.flaeche_mm2 <= x.len * x.h + 1e-6 && x.flaeche_mm2 > 0));
    assert.ok(a.plattenVerlegt_m2 <= a.plattenGekauft_m2);
    assert.equal(a.hinweise.filter((h) => /nicht exakt schneiden/.test(h)).length, 0);
  }
});

test("berechneSystemVerlegung: Kontur, Form und Fläche je Stück in Flächenkoordinaten (cm)", () => {
  // Trapez in cm: (0,0) (250,0) (290,80) (0,80) – wie der Trapezraum oben.
  const f: Flaeche = { punkte: P([[0, 0], [250, 0], [290, 80], [0, 80]]), aussparungen: [] };
  const v = berechneSystemVerlegung(f, TEST);
  assert.equal(v.status, "ok");
  assert.equal(v.platten.length, 7);
  const s = v.platten.find((x) => x.nr === "3a")!;
  assert.equal(s.ganz, false);
  assert.equal(s.form.kurz, "Schrägschnitt");
  nah(s.flaeche_m2, 0.24);
  // Kontur in cm: (200,0) (250,0) (270,40) (200,40).
  assert.equal(s.teile.length, 1);
  assert.deepEqual(
    s.teile[0]!.punkte.map((q) => [Math.round(q.x), Math.round(q.y)]).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!),
    [
      [200, 0],
      [200, 40],
      [250, 0],
      [270, 40],
    ],
  );
  // Beschriftungspunkt liegt im Stück.
  assert.ok(s.mitte.x > 200 && s.mitte.x < 260 && s.mitte.y > 0 && s.mitte.y < 40);
  // Stückliste: gleiche Maße mit verschiedener Form stehen getrennt.
  const sl = systemStueckliste(v.platten);
  assert.equal(
    sl.reduce((t, z) => t + z.anzahl, 0),
    7,
  );
  const schraeg = sl.filter((z) => z.form === "Schrägschnitt");
  assert.equal(schraeg.length, 2);
  assert.match(schraeg[0]!.formText, /^Schrägschnitt: Länge /);
  assert.deepEqual(v.hinweise, []);
  // Reihen entlang y, Beginn gegenüber: Die Summe der Stückflächen ist wieder die Trapezfläche 2,16 m².
  const quer = berechneSystemVerlegung(f, { ...TEST, reihenrichtung: "y", beginnGegenueber: true });
  nah(
    quer.platten.reduce((t, x) => t + x.flaeche_m2, 0),
    2.16,
    1e-9,
  );
  for (const x of quer.platten) for (const q of x.teile[0]!.punkte) assert.ok(q.x >= -1e-6 && q.x <= 290 + 1e-6 && q.y >= -1e-6 && q.y <= 80 + 1e-6);
});

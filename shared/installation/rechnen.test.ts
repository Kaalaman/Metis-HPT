import { test } from "node:test";
import assert from "node:assert/strict";
import type { Punkt } from "./geo.ts";
import { abstandPunktStrecke, abstandZumRand, flaeche, laengeInVielecken, punktInVieleck, umfang } from "./geo.ts";
import type { InstHeizkreisData, RaumFlaeche } from "./model.ts";
import { heizkreisRechnen, heizkreisUeberschlagM, leitungLaenge, linienzugLaengeM, maeander, raumKeyVonPunkt, raumVonPunkt, schnecke } from "./rechnen.ts";

const nah = (ist: number, soll: number, tol = 1e-6): void => assert.ok(Math.abs(ist - soll) <= tol, `${ist} statt ${soll}`);

const RECHTECK: Punkt[] = [
  { x: 0, y: 0 },
  { x: 400, y: 0 },
  { x: 400, y: 300 },
  { x: 0, y: 300 },
];
const TRAPEZ: Punkt[] = [
  { x: 0, y: 0 },
  { x: 400, y: 0 },
  { x: 300, y: 300 },
  { x: 100, y: 300 },
];
const L_FORM: Punkt[] = [
  { x: 0, y: 0 },
  { x: 400, y: 0 },
  { x: 400, y: 200 },
  { x: 200, y: 200 },
  { x: 200, y: 400 },
  { x: 0, y: 400 },
];

function kreis(teil: Partial<InstHeizkreisData>): InstHeizkreisData {
  return {
    geschossId: "g1",
    gewerk: "fb",
    name: "Testkreis",
    flaeche: RECHTECK,
    verlegeabstand_cm: 15,
    randabstand_cm: 10,
    muster: "maeander",
    winkel_grad: 0,
    anschluss: null,
    zuleitung: [],
    eigenschaften: {},
    ...teil,
  };
}

test("Länge: gerade, abgewinkelt, schräg", () => {
  nah(linienzugLaengeM([{ x: 0, y: 0 }, { x: 300, y: 0 }]), 3); // 300 cm
  nah(linienzugLaengeM([{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 400 }]), 7); // 300 + 400 cm
  nah(linienzugLaengeM([{ x: 0, y: 0 }, { x: 300, y: 400 }]), 5); // 3-4-5-Dreieck
});

test("Länge: senkrechter Anteil und Zuschlag nur wenn gesetzt", () => {
  const punkte = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 400 }];
  const ohne = leitungLaenge({ punkte });
  nah(ohne.gesamt_m, 7);
  nah(ohne.zuschlag_m, 0);
  // 7 m im Plan + 2,5 m senkrecht = 9,5 m
  const senk = leitungLaenge({ punkte, senkrecht_cm: 250, zuschlag_prozent: null });
  nah(senk.waagrecht_m, 7);
  nah(senk.senkrecht_m, 2.5);
  nah(senk.gesamt_m, 9.5);
  // 10 % auf 9,5 m = 0,95 m → 10,45 m
  const zu = leitungLaenge({ punkte, senkrecht_cm: 250, zuschlag_prozent: 10 });
  nah(zu.zuschlag_m, 0.95);
  nah(zu.gesamt_m, 10.45);
});

test("Mäander im Rechteck 400×300, Abstand 15, Rand 10", () => {
  // Quer zu den Bahnen nutzbar: 300 − 2·10 = 280 cm → 280/15 = 18,67 → 18 Abstände = 19 Bahnen.
  // Rest 280 − 18·15 = 10 cm, je 5 cm oben und unten → Bahnen bei y = 15, 30, …, 285.
  // Jede Bahn von x = 10 bis 390 = 380 cm. 18 Wenden zu je 15 cm.
  // Länge = 19·380 + 18·15 = 7220 + 270 = 7490 cm = 74,90 m.
  const m = maeander(RECHTECK, 15, 10, 0);
  assert.equal(m.bahnen, 19);
  assert.equal(m.teile.length, 1);
  assert.equal(m.teile[0]!.length, 38);
  assert.deepEqual(m.teile[0]![0], { x: 10, y: 15 });
  assert.deepEqual(m.teile[0]![1], { x: 390, y: 15 });
  assert.deepEqual(m.teile[0]![2], { x: 390, y: 30 });
  assert.deepEqual(m.teile[0]![37], { x: 390, y: 285 });
  nah(m.laenge_cm, 7490, 1e-4);

  const e = heizkreisRechnen(kreis({}));
  assert.ok(e.ok);
  nah(e.rohr_m, 74.9, 1e-6);
  nah(e.flaeche_m2, 12); // 4 m · 3 m
  nah(e.ueberschlag_m, 80); // 12 m² / 0,15 m
  nah(e.zuleitung_m, 0);
  nah(e.gesamt_m, 74.9, 1e-6);
});

test("Mäander im Rechteck, um 90° gedreht", () => {
  // Bahnen laufen jetzt in y-Richtung: quer nutzbar 400 − 20 = 380 → 380/15 = 25,33 → 26 Bahnen
  // zu je 300 − 20 = 280 cm, 25 Wenden zu 15 cm: 26·280 + 25·15 = 7280 + 375 = 7655 cm.
  const m = maeander(RECHTECK, 15, 10, 90);
  assert.equal(m.bahnen, 26);
  assert.equal(m.teile.length, 1);
  nah(m.laenge_cm, 7655, 1e-4);
  for (const p of m.teile[0]!) assert.ok(punktInVieleck(p, RECHTECK));
});

test("Heizkreis: Zuleitung gezeichnet oder als Linie zum Anschluss", () => {
  // Gezeichnet 200 cm → Vorlauf 2 m + Rücklauf 2 m = 4 m; gesamt 74,9 + 4 = 78,9 m.
  const g = heizkreisRechnen(kreis({ zuleitung: [{ x: 10, y: 15 }, { x: 10, y: -185 }], anschluss: { x: 10, y: -185 } }));
  assert.ok(g.ok);
  nah(g.zuleitung_m, 4);
  nah(g.gesamt_m, 78.9, 1e-6);
  // Nur Anschluss bei (10, −85): Anfang des Verlaufs (10, 15) → 100 cm;
  // Ende (390, 285) → √(380² + 370²) = √281300 = 530,377 cm.
  const a = heizkreisRechnen(kreis({ anschluss: { x: 10, y: -85 } }));
  assert.ok(a.ok);
  nah(a.vorlauf_m, 1);
  nah(a.ruecklauf_m, Math.sqrt(281300) / 100, 1e-6);
  nah(a.gesamt_m, 74.9 + 1 + Math.sqrt(281300) / 100, 1e-6);
});

/**
 * Plausibilität für beliebige Vielecke. Begründung der Toleranz:
 * Die Bahnen überdecken die um den Randabstand r verkleinerte Fläche im Abstand a,
 * also Länge ≈ (A − U·r)/a. Dazu kommt höchstens eine zusätzliche Bahn (Zaunpfahl-
 * Effekt: n Abstände = n+1 Bahnen) und die Wenden, die zusammen höchstens einmal
 * die Ausdehnung quer zu den Bahnen ergeben, bei schrägen Rändern etwas mehr.
 * Untergrenze mit 5 % Luft, weil A − U·r die Ecken nur genähert erfasst.
 */
function pruefePlausibel(vieleck: Punkt[], a: number, r: number, winkel: number): void {
  const m = maeander(vieleck, a, r, winkel);
  assert.equal(m.teile.length, 1, "ein zusammenhängender Rohrverlauf");
  for (const p of m.teile[0]!) {
    assert.ok(punktInVieleck(p, vieleck), `Punkt ${p.x}/${p.y} liegt außerhalb`);
    assert.ok(abstandZumRand(p, vieleck) >= r - 1e-4, `Punkt ${p.x}/${p.y} zu nah am Rand`);
  }
  const xs = vieleck.map((p) => p.x);
  const ys = vieleck.map((p) => p.y);
  const breite = Math.max(...xs) - Math.min(...xs);
  const hoehe = Math.max(...ys) - Math.min(...ys);
  const kern = (flaeche(vieleck) - umfang(vieleck) * r) / a;
  assert.ok(m.laenge_cm >= 0.95 * kern, `Länge ${m.laenge_cm} unter ${0.95 * kern}`);
  assert.ok(m.laenge_cm <= kern + 1.5 * (breite + hoehe), `Länge ${m.laenge_cm} über ${kern + 1.5 * (breite + hoehe)}`);
  assert.ok(m.laenge_cm <= flaeche(vieleck) / a + breite + hoehe);
}

test("Mäander im Trapez (schräge Ränder)", () => {
  pruefePlausibel(TRAPEZ, 15, 10, 0);
  pruefePlausibel(TRAPEZ, 15, 10, 90);
  pruefePlausibel(TRAPEZ, 10, 5, 30);
});

test("Mäander in L-Form (einspringende Ecke)", () => {
  pruefePlausibel(L_FORM, 15, 10, 0);
  pruefePlausibel(L_FORM, 15, 10, 90);
  pruefePlausibel(L_FORM, 15, 10, 180);
  pruefePlausibel(L_FORM, 15, 10, 270);
  // Zusätzlich: keine Strecke des Verlaufs verlässt die Fläche (Wenden an der einspringenden Ecke).
  for (const w of [0, 90, 180, 270]) {
    const t = maeander(L_FORM, 15, 10, w).teile[0]!;
    for (let i = 1; i < t.length; i++) {
      const stueck = [t[i - 1]!, t[i]!];
      nah(laengeInVielecken(stueck, [L_FORM]), Math.hypot(stueck[1]!.x - stueck[0]!.x, stueck[1]!.y - stueck[0]!.y), 1e-6);
    }
  }
});

test("U-Form zerfällt quer zu den Bahnen in Teilstücke und meldet das", () => {
  const u: Punkt[] = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 200 },
    { x: 300, y: 200 },
    { x: 300, y: 0 },
    { x: 400, y: 0 },
    { x: 400, y: 300 },
    { x: 0, y: 300 },
  ];
  const e = heizkreisRechnen(kreis({ flaeche: u }));
  assert.ok(e.ok);
  assert.ok(e.teile.length > 1);
  assert.ok(e.verbindungen_m > 0);
  assert.ok(e.hinweise.some((h) => h.includes("Teilstücke")));
  // Mit Bahnen in y-Richtung geht es in einem Zug.
  assert.equal(maeander(u, 15, 10, 90).teile.length, 1);
});

test("Heizkreis: ohne Verlegeabstand kein Ergebnis", () => {
  const e = heizkreisRechnen(kreis({ verlegeabstand_cm: null }));
  assert.equal(e.ok, false);
  assert.ok(!e.ok && e.grund === "kein_verlegeabstand");
  assert.equal(heizkreisRechnen(kreis({ verlegeabstand_cm: 0 })).ok, false);
  assert.equal(heizkreisUeberschlagM(RECHTECK, null), null);
});

/* ---------- Schnecke ---------- */

const P = (x: number, y: number): Punkt => ({ x, y });
const rechteck = (b: number, h: number): Punkt[] => [P(0, 0), P(b, 0), P(b, h), P(0, h)];

test("Schnecke im Rechteck 100×80, Abstand 10, ohne Rand: Linienzug Punkt für Punkt", () => {
  // Ringe im Versatz m·10. Ring m ist nutzbar, solange oben und unten ≥ 10 auseinander liegen:
  // 80 − 2·m·10 ≥ 10 → m ≤ 3 → M = 4 Ringe (Formel: ⌊(40 + 5)/10⌋ = 4).
  // Vorlauf auf Ring 0 und 2, Rücklauf auf Ring 1 und 3. Startkante oben (längste Kante).
  // Umkehrgerade: Startkante im Versatz M·a → y = 40.
  //
  // Vorlauf: (0,0) → (100,0) → (100,80) → (0,80) → hoch bis y = 20 (2a unter der eigenen Startkante)
  //          → (80,20) → (80,60) → (20,60) → hoch bis zur Umkehrgeraden (20,40)
  //   Längen: 100 + 80 + 100 + 60 = 340;  80 + 40 + 60 + 20 = 200  → 540
  // Umkehr:  (20,40) → (30,40) = 10
  // Rücklauf (von innen nach außen, also rückwärts gelesen):
  //          (10,10) → (90,10) → (90,70) → (10,70) → hoch bis y = 30
  //          → (70,30) → (70,50) → (30,50) → hoch bis (30,40)
  //   Längen: 80 + 60 + 80 + 40 = 260;  60 + 20 + 40 + 10 = 130  → 390
  // Summe: 540 + 10 + 390 = 940 cm.
  const s = schnecke(rechteck(100, 80), 10, 0);
  assert.ok(s.ok);
  assert.equal(s.umlaeufe, 4);
  assert.deepEqual(s.linie, [
    P(0, 0), P(100, 0), P(100, 80), P(0, 80), P(0, 20), P(80, 20), P(80, 60), P(20, 60), P(20, 40),
    P(30, 40), P(30, 50), P(70, 50), P(70, 30), P(10, 30), P(10, 70), P(90, 70), P(90, 10), P(10, 10),
  ]);
  assert.equal(s.vorlaufPunkte, 9);
  nah(s.laenge_cm, 940, 1e-6);
  // Innerste Rohre (Ring 3): oben y = 30, unten y = 50 → 20 cm auseinander.
  nah(s.mitte_cm, 20, 1e-5);
});

test("Schnecke im Rechteck 400×300, Abstand 15, Rand 10: Länge nach Formel, Vergleich mit Überschlag", () => {
  // Innenmaß nach Randabstand: B = 380, H = 280. M = ⌊(140 + 7,5)/15⌋ = ⌊9,83⌋ = 9 Ringe.
  // Geschlossener Ring m hat den Umfang 2·(B + H) − 8·m·a.
  //   Summe m = 0…8: 9·2·660 − 8·15·(0+1+…+8) = 11880 − 120·36 = 11880 − 4320 = 7560
  // Jeder Umlauf weicht vom geschlossenen Ring ab:
  //   + 2a  am Anfang (ab Ring 2: beginnt 2a früher, am Ende des Umlaufs davor)   → 7 · 30 = +210
  //   − 2a  am Ende (Ringe 0…7; der innerste Ring 8 endet nur a vor dem Schließen) → −(8·30 + 15) = −255
  //   + a   gerade Umkehr                                                          → +15
  // Länge = 7560 + 210 − 255 + 15 = 7530 cm = 75,30 m.   (allgemein: Summe der Ringe − 2a)
  const s = schnecke(RECHTECK, 15, 10);
  assert.ok(s.ok);
  assert.equal(s.umlaeufe, 9);
  nah(s.laenge_cm, 7530, 1e-5);
  assert.deepEqual(s.linie[0], P(10, 10)); // Vorlauf beginnt an der Ecke von Ring 0
  assert.deepEqual(s.linie[s.linie.length - 1], P(25, 25)); // Rücklauf endet an der Ecke von Ring 1
  // Umkehr auf y = 10 + 9·15 = 145: Ring 8 (Vorlauf) links bei x = 130, Ring 7 (Rücklauf) bei x = 115.
  assert.deepEqual(s.linie[s.vorlaufPunkte - 1], P(130, 145));
  assert.deepEqual(s.linie[s.vorlaufPunkte], P(115, 145));
  // Innerster Ring 8: oben y = 130, unten y = 170 → 40 cm.
  nah(s.mitte_cm, 40, 1e-5);

  const e = heizkreisRechnen(kreis({ muster: "schnecke" }));
  assert.ok(e.ok);
  assert.equal(e.muster, "schnecke");
  assert.equal(e.bahnen, 9);
  assert.equal(e.teile.length, 1);
  nah(e.rohr_m, 75.3, 1e-6);
  nah(e.verbindungen_m, 0);
  nah(e.gesamt_m, 75.3, 1e-6);
  // Überschlag Fläche / Verlegeabstand = 12 m² / 0,15 m = 80 m. Die Schnecke liegt 5,9 % darunter:
  // der Randstreifen (10 cm statt a/2 = 7,5 cm) und der freie Streifen in der Mitte fehlen.
  nah(e.ueberschlag_m, 80);
  assert.ok(Math.abs(e.rohr_m - e.ueberschlag_m) / e.ueberschlag_m < 0.1);
  // Zum Vergleich: der Mäander derselben Fläche hat 74,90 m.
  assert.ok(Math.abs(e.rohr_m - 74.9) < 1);
  // Näherungen stehen sichtbar im Ergebnis.
  assert.ok(e.hinweise.some((h) => h.includes("Biegeradius")));
  assert.ok(e.hinweise.some((h) => h.includes("Umkehr")));
  assert.ok(e.hinweise.some((h) => h.includes("40 cm auseinander")));
});

test("Schnecke: Grenzfall, innerste Rohre genau im Verlegeabstand", () => {
  // 100×70, a = 10: Ring 3 hat oben y = 30 und unten y = 40 → genau 10 auseinander, zählt noch: M = 4.
  // Summe der Ringe: 4·2·170 − 8·10·(0+1+2+3) = 1360 − 480 = 880; Länge = 880 − 2·10 = 860 cm.
  const s = schnecke(rechteck(100, 70), 10, 0);
  assert.ok(s.ok);
  assert.equal(s.umlaeufe, 4);
  nah(s.laenge_cm, 860, 1e-5);
  nah(s.mitte_cm, 10, 1e-5);
  // Knapp darunter passt Ring 3 nicht mehr: M = 3, Länge = 3·2·169,9 − 8·10·3 − 20 = 759,4 cm.
  const k = schnecke(rechteck(100, 69.9), 10, 0);
  assert.ok(k.ok);
  assert.equal(k.umlaeufe, 3);
  nah(k.laenge_cm, 759.4, 1e-5);
});

test("Schnecke: Lage und Umlaufsinn der Fläche ändern die Länge nicht", () => {
  const gedreht = rechteck(100, 80).map((p) => {
    const w = Math.PI / 6;
    return P(50 + p.x * Math.cos(w) - p.y * Math.sin(w), 20 + p.x * Math.sin(w) + p.y * Math.cos(w));
  });
  const a = schnecke(gedreht, 10, 0);
  assert.ok(a.ok);
  nah(a.laenge_cm, 940, 1e-4);
  const b = schnecke([...rechteck(100, 80)].reverse(), 10, 0);
  assert.ok(b.ok);
  nah(b.laenge_cm, 940, 1e-6);
  // Zusätzlicher Punkt auf einer Kante ändert nichts.
  const c = schnecke([P(0, 0), P(50, 0), P(100, 0), P(100, 80), P(0, 80)], 10, 0);
  assert.ok(c.ok);
  nah(c.laenge_cm, 940, 1e-6);
});

test("Schnecke: Rohranfang an der Ecke beim Anschluss, Zuleitung wie beim Mäander", () => {
  // Anschluss (390, −90): nächste Ecke von Ring 0 ist (390, 10) → Vorlauf 100 cm.
  // Der Rücklauf endet an der entsprechenden Ecke von Ring 1: (375, 25)
  //   → √(15² + 115²) = √13450 = 115,974 cm.
  // Die Rohrlänge im Feld bleibt 75,30 m (Summe der Ringe − 2a gilt für jede Startkante).
  const e = heizkreisRechnen(kreis({ muster: "schnecke", anschluss: P(390, -90) }));
  assert.ok(e.ok);
  assert.deepEqual(e.teile[0]![0], P(390, 10));
  assert.deepEqual(e.teile[0]![e.teile[0]!.length - 1], P(375, 25));
  nah(e.rohr_m, 75.3, 1e-6);
  nah(e.vorlauf_m, 1);
  nah(e.ruecklauf_m, Math.sqrt(13450) / 100, 1e-6);
  nah(e.gesamt_m, 75.3 + 1 + Math.sqrt(13450) / 100, 1e-6);
  // Gezeichnete Zuleitung 200 cm → 2 m + 2 m.
  const g = heizkreisRechnen(kreis({ muster: "schnecke", zuleitung: [P(10, 10), P(10, -190)] }));
  assert.ok(g.ok);
  nah(g.gesamt_m, 79.3, 1e-6);
});

/** Kürzester Abstand zweier Strecken (0, wenn sie sich schneiden). */
function abstandStrecken(a: Punkt, b: Punkt, c: Punkt, d: Punkt): number {
  const seite = (p: Punkt, q: Punkt, r: Punkt): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  if (seite(a, b, c) * seite(a, b, d) < 0 && seite(c, d, a) * seite(c, d, b) < 0) return 0;
  return Math.min(abstandPunktStrecke(a, c, d), abstandPunktStrecke(b, c, d), abstandPunktStrecke(c, a, b), abstandPunktStrecke(d, a, b));
}

/**
 * Prüft eine Schnecke in einer beliebigen konvexen Fläche:
 * - alle Punkte in der Fläche, mindestens im Randabstand;
 * - keine zwei Rohrstücke näher als der Verlegeabstand. Ausgenommen sind Stücke, die im
 *   Linienzug höchstens zwei Plätze auseinander liegen (Ecken und die enge Umkehr in der
 *   Mitte, die ausdrücklich eine Näherung ist);
 * - Länge passt zur Überschlagsrechnung: Die Rohre überdecken die um den Randabstand r
 *   verkleinerte Fläche im Abstand a, also etwa (A − U·r)/a. Nach oben kommt höchstens
 *   ein halber Streifen am äußersten Ring dazu (U/2), nach unten fehlt der freie Streifen
 *   in der Mitte (Breite < 3a, Länge höchstens die größere Ausdehnung).
 */
function pruefeSchnecke(vieleck: Punkt[], a: number, r: number): number {
  const s = schnecke(vieleck, a, r);
  assert.ok(s.ok, "Schnecke gerechnet");
  const l = s.linie;
  for (const p of l) {
    assert.ok(punktInVieleck(p, vieleck), `Punkt ${p.x}/${p.y} liegt außerhalb`);
    assert.ok(abstandZumRand(p, vieleck) >= r - 1e-4, `Punkt ${p.x}/${p.y} zu nah am Rand`);
  }
  for (let i = 1; i < l.length; i++) {
    for (let j = i + 3; j < l.length; j++) {
      const d = abstandStrecken(l[i - 1]!, l[i]!, l[j - 1]!, l[j]!);
      assert.ok(d >= a - 1e-4, `Stücke ${i} und ${j} nur ${d} cm auseinander`);
    }
  }
  const xs = vieleck.map((p) => p.x);
  const ys = vieleck.map((p) => p.y);
  const gross = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const kern = (flaeche(vieleck) - umfang(vieleck) * r) / a;
  assert.ok(s.laenge_cm <= kern + umfang(vieleck) / 2, `Länge ${s.laenge_cm} über ${kern + umfang(vieleck) / 2}`);
  assert.ok(s.laenge_cm >= kern - 3 * gross, `Länge ${s.laenge_cm} unter ${kern - 3 * gross}`);
  return s.laenge_cm;
}

test("Schnecke in konvexen Flächen: Rechteck, Trapez, Dreieck, Fünfeck mit kurzer Kante", () => {
  nah(pruefeSchnecke(RECHTECK, 15, 10), 7530, 1e-5);
  pruefeSchnecke(rechteck(100, 80), 10, 0);
  pruefeSchnecke(TRAPEZ, 15, 10);
  pruefeSchnecke(TRAPEZ, 10, 5);
  pruefeSchnecke([P(0, 0), P(500, 0), P(0, 400)], 15, 10);
  // Abgeschrägte Ecke: die kurze Kante verschwindet in den inneren Ringen.
  pruefeSchnecke([P(0, 0), P(370, 0), P(400, 30), P(400, 300), P(0, 300)], 15, 10);
  // Mit Anschluss an jeder Ecke: gleiche Prüfungen über heizkreisRechnen.
  for (const ecke of TRAPEZ) {
    const e = heizkreisRechnen(kreis({ muster: "schnecke", flaeche: TRAPEZ, anschluss: ecke }));
    assert.ok(e.ok);
    for (const p of e.teile[0]!) assert.ok(abstandZumRand(p, TRAPEZ) >= 10 - 1e-4 && punktInVieleck(p, TRAPEZ));
  }
});

test("Schnecke: einspringende Ecke und zu kleine Fläche werden gemeldet, nicht gerechnet", () => {
  const l = heizkreisRechnen(kreis({ muster: "schnecke", flaeche: L_FORM }));
  assert.ok(!l.ok && l.grund === "schnecke_nicht_konvex");
  assert.ok(!l.ok && l.meldung.includes("einspringende Ecken"));
  nah(heizkreisUeberschlagM(L_FORM, 15)!, 80); // 12 m² / 0,15 m bleibt als Vergleichswert
  // 400×40, a = 15: ⌊(20 + 7,5)/15⌋ = 1 Ring → kein Vorlauf-/Rücklauf-Paar.
  const k = heizkreisRechnen(kreis({ muster: "schnecke", flaeche: rechteck(400, 40), randabstand_cm: 0 }));
  assert.ok(!k.ok && k.grund === "keine_bahn");
  // 400×45: ⌊(22,5 + 7,5)/15⌋ = 2 Ringe → gerechnet.
  assert.ok(heizkreisRechnen(kreis({ muster: "schnecke", flaeche: rechteck(400, 45), randabstand_cm: 0 })).ok);
  assert.equal(heizkreisRechnen(kreis({ muster: "schnecke", randabstand_cm: 200 })).ok, false);
  assert.equal(heizkreisRechnen(kreis({ muster: "schnecke", verlegeabstand_cm: null })).ok, false);
});

test("Heizkreis: fehlender Randabstand wird als 0 gerechnet und gemeldet; zu großer Rand ergibt keine Bahn", () => {
  // Ohne Rand: 300/15 = 20 Abstände → 21 Bahnen zu 400 cm, 20 Wenden zu 15 cm = 8700 cm.
  const e = heizkreisRechnen(kreis({ randabstand_cm: null }));
  assert.ok(e.ok);
  assert.equal(e.bahnen, 21);
  nah(e.rohr_m, 87, 1e-4);
  assert.ok(e.hinweise.some((h) => h.includes("Randabstand")));
  const zu = heizkreisRechnen(kreis({ randabstand_cm: 200 }));
  assert.ok(!zu.ok && zu.grund === "keine_bahn");
});

test("Zuordnung Punkt → Raum", () => {
  const raeume: RaumFlaeche[] = [
    { key: "r1", name: "Testraum 1", punkte: RECHTECK },
    { key: "r2", name: "Testraum 2", punkte: RECHTECK.map((p) => ({ x: p.x + 400, y: p.y })) },
    { key: "r3", name: "Testraum L", punkte: L_FORM.map((p) => ({ x: p.x, y: p.y + 1000 })), geschossId: "g2" },
  ];
  assert.equal(raumKeyVonPunkt({ x: 50, y: 50 }, raeume), "r1");
  assert.equal(raumVonPunkt({ x: 600, y: 299 }, raeume)?.name, "Testraum 2");
  assert.equal(raumKeyVonPunkt({ x: 0, y: 150 }, raeume), "r1"); // auf dem Rand
  assert.equal(raumKeyVonPunkt({ x: 900, y: 50 }, raeume), null);
  assert.equal(raumKeyVonPunkt({ x: 300, y: 1300 }, raeume), null); // im Ausschnitt der L-Form
  assert.equal(raumKeyVonPunkt({ x: 100, y: 1300 }, raeume, "g2"), "r3");
  assert.equal(raumKeyVonPunkt({ x: 100, y: 1300 }, raeume, "g1"), null); // anderes Geschoss
});

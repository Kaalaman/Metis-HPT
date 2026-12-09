import { test } from "node:test";
import assert from "node:assert/strict";
import type { Punkt } from "./geo.ts";
import { abstandZumRand, flaeche, laengeInVielecken, punktInVieleck, umfang } from "./geo.ts";
import type { InstHeizkreisData, RaumFlaeche } from "./model.ts";
import { heizkreisRechnen, heizkreisUeberschlagM, leitungLaenge, linienzugLaengeM, maeander, raumKeyVonPunkt, raumVonPunkt } from "./rechnen.ts";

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

test("Heizkreis: Schnecke wird als nicht unterstützt gemeldet", () => {
  const e = heizkreisRechnen(kreis({ muster: "schnecke" }));
  assert.ok(!e.ok && e.grund === "schnecke_nicht_unterstuetzt");
  nah(heizkreisUeberschlagM(RECHTECK, 15)!, 80);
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

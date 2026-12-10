import assert from "node:assert/strict";
import { test } from "node:test";
import { fange } from "../sketch/snap.ts";
import { createSolver } from "../sketch/solver.ts";
import {
  abweichendeMasse,
  aufTeilstueck,
  eckeEinfuegen,
  eckeLoeschen,
  formFehler,
  massIstwert,
  mitRichtung,
  pruefeAussparungen,
  rechteckPunkte,
} from "./aussparung.ts";
import { datenFuerTeilstueck } from "./erben.ts";
import { raumFlaechen } from "./flaechen.ts";
import type { AussparungData, FlaecheData } from "./model.ts";
import type { Punkt } from "./poly.ts";
import { flaeche, flaecheGeradeUngerade, istEinfach, punktImVieleck } from "./poly.ts";
import { bereinigeBedingungen, fangKontextFlaeche, loeseAussparung, setzeMass, skizzeAus, vorschlagBedingungen } from "./skizze.ts";

// Nur künstliche Testwerte. Raum 500 × 400 cm, 250 hoch: Boden 20 m², Bodenfläche = Grundriss.

const P = (x: number, y: number): Punkt => ({ x, y });
const RAUM = [P(0, 0), P(500, 0), P(500, 400), P(0, 400)];
const nah = (ist: number, soll: number, tol = 1e-6): void => assert.ok(Math.abs(ist - soll) <= tol, `${ist} statt ${soll}`);

function boden(aussparungen: AussparungData[]) {
  return raumFlaechen({ punkte: RAUM, geschosshoehe_cm: 250, flaechen: [{ flaecheKey: "boden", aufbauId: null, aussparungen }] }).boden;
}

const DREIECK = [P(100, 100), P(300, 100), P(100, 250)];
const TRAPEZ = [P(50, 50), P(250, 50), P(200, 150), P(100, 150)];
const L_FORM = [P(100, 100), P(300, 100), P(300, 200), P(200, 200), P(200, 300), P(100, 300)];
const SCHLEIFE = [P(100, 100), P(200, 200), P(200, 100), P(100, 200)];
const RAHMEN = { breite_cm: 500, hoehe_cm: 400 };

test("Nettofläche mit Dreieck, Trapez und L-Form (Handrechnung)", () => {
  // Dreieck: 200 × 150 / 2 = 15 000 cm² = 1,5 m²
  let b = boden([{ id: "d", name: "Dreieck", punkte: DREIECK }]);
  nah(b.aussparungen[0]!.flaeche_m2, 1.5);
  nah(b.flaecheNetto_m2, 18.5);
  // Trapez: (200 + 100) / 2 × 100 = 15 000 cm² = 1,5 m²
  b = boden([{ id: "t", name: "Trapez", punkte: TRAPEZ }]);
  nah(b.aussparungen[0]!.flaeche_m2, 1.5);
  nah(b.flaecheNetto_m2, 18.5);
  // L-Form: 200 × 100 + 100 × 100 = 30 000 cm² = 3 m²
  b = boden([{ id: "l", name: "L", punkte: L_FORM }]);
  nah(b.aussparungen[0]!.flaeche_m2, 3);
  nah(b.flaecheNetto_m2, 17);
  // Umlaufsinn ohne Bedeutung
  b = boden([{ id: "l", name: "L", punkte: [...L_FORM].reverse() }]);
  nah(b.flaecheNetto_m2, 17);
  assert.deepEqual(b.aussparungen[0]!.punkte.length, 6);
});

test("Zwei Aussparungen überlappen: die Überlappung zählt einmal", () => {
  // Rechteck x 100…300, y 100…200 = 20 000; Dreieck (200,100),(400,100),(200,300) = 200 × 200 / 2 = 20 000.
  // Gemeinsam: das Quadrat x 200…300, y 100…200 liegt ganz im Dreieck (x + y ≤ 500) = 10 000.
  // Vereinigung 30 000 cm² = 3 m² → netto 17 m².
  const liste: AussparungData[] = [
    { id: "r", name: "Rechteck", punkte: rechteckPunkte(100, 100, 200, 100) },
    { id: "d", name: "Dreieck", punkte: [P(200, 100), P(400, 100), P(200, 300)] },
  ];
  const b = boden(liste);
  nah(b.aussparungen[0]!.flaeche_m2, 2);
  nah(b.aussparungen[1]!.flaeche_m2, 2);
  nah(b.flaecheNetto_m2, 17);
  const pr = pruefeAussparungen(RAUM, liste);
  assert.deepEqual(pr.map((p) => p.ueberlappt), [["d"], ["r"]]);
  assert.match(pr[0]!.hinweise.join(" "), /überlappt Dreieck/);
});

test("Aussparung teils außerhalb: nur der Teil in der Fläche zählt; ganz außerhalb zählt nicht", () => {
  // Rechteck x 450…550, y 100…200: 10 000 cm², davon in der Fläche 50 × 100 = 5 000 cm² = 0,5 m².
  const liste: AussparungData[] = [
    { id: "a", name: "Schacht", punkte: rechteckPunkte(450, 100, 100, 100) },
    { id: "b", name: "Draußen", punkte: [P(600, 0), P(700, 0), P(650, 80)] },
  ];
  const b = boden(liste);
  nah(b.aussparungen[0]!.flaeche_m2, 1);
  nah(b.flaecheNetto_m2, 19.5);
  const pr = pruefeAussparungen(RAUM, liste);
  assert.equal(pr[0]!.lage, "teils");
  nah(pr[0]!.wirksam_cm2, 5000);
  assert.match(pr[0]!.hinweise[0]!, /ragt über die Fläche hinaus/);
  assert.equal(pr[1]!.lage, "aussen");
  assert.match(pr[1]!.hinweise[0]!, /ganz außerhalb/);
  assert.equal(pruefeAussparungen(RAUM, [{ id: "i", name: "Innen", punkte: DREIECK }])[0]!.lage, "innen");
  assert.deepEqual(pruefeAussparungen(RAUM, [{ id: "i", name: "Innen", punkte: DREIECK }])[0]!.hinweise, []);
});

test("Alte Rechteck-Daten (nur id, name, punkte) gelten unverändert", () => {
  const alt = JSON.parse('{"id":"a1","name":"Kamin","punkte":[{"x":50,"y":60},{"x":90,"y":60},{"x":90,"y":110},{"x":50,"y":110}]}') as AussparungData;
  const b = boden([alt]);
  // 40 × 50 = 2 000 cm² = 0,2 m²
  nah(b.aussparungen[0]!.flaeche_m2, 0.2);
  nah(b.flaecheNetto_m2, 19.8);
  assert.deepEqual(b.aussparungen[0]!.punkte, alt.punkte);
  assert.equal(formFehler(alt.punkte), null);
  assert.deepEqual(abweichendeMasse(alt, RAHMEN), []);
  // Ohne Maße und Bedingungen braucht das Bearbeiten keinen Löser.
  const r = loeseAussparung(null, alt, RAHMEN, { ziehen: [{ ecke: 2, x: 120, y: 130 }] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.aussparung.punkte[2], P(120, 130));
  // Ungültige Einträge entfallen, ohne die übrigen zu stören.
  const kaputt = [{ id: "x", name: "x", punkte: [P(0, 0), P(1, 1)] }, { id: "y", name: "y", punkte: null as unknown as Punkt[] }, alt];
  assert.deepEqual(boden(kaputt).aussparungen.map((a) => a.id), ["a1"]);
});

test("Einfaches Vieleck: Selbstüberschneidung wird erkannt und nach gerade-ungerade gerechnet", () => {
  assert.equal(istEinfach(DREIECK), true);
  assert.equal(istEinfach(L_FORM), true);
  assert.equal(istEinfach([...L_FORM].reverse()), true);
  assert.equal(istEinfach(SCHLEIFE), false);
  assert.equal(istEinfach([P(0, 0), P(100, 0)]), false);
  assert.equal(istEinfach([P(0, 0), P(100, 0), P(200, 0)]), false); // ohne Fläche
  assert.equal(istEinfach([P(0, 0), P(100, 0), P(100, 100), P(50, 0)]), false); // Ecke auf fremder Kante
  assert.equal(istEinfach([P(0, 0), P(100, 0), P(100, 0), P(0, 100)]), false); // doppelter Punkt
  assert.match(formFehler(SCHLEIFE) ?? "", /selbst überschneiden/);
  assert.match(formFehler([P(0, 0), P(1, 0)]) ?? "", /drei Ecken/);
  // Schleife: zwei Dreiecke, je Grundseite 100, Höhe 50 → 2 × 2 500 = 5 000 cm². Die Trapezformel ergäbe 0.
  nah(flaeche(SCHLEIFE), 0);
  nah(flaecheGeradeUngerade(SCHLEIFE), 5000);
  const b = boden([{ id: "s", name: "Schleife", punkte: SCHLEIFE }]);
  nah(b.aussparungen[0]!.flaeche_m2, 0.5);
  nah(b.flaecheNetto_m2, 19.5);
  const pr = pruefeAussparungen(RAUM, [{ id: "s", name: "Schleife", punkte: SCHLEIFE }])[0]!;
  assert.equal(pr.einfach, false);
  assert.match(pr.hinweise[0]!, /überschneidet sich selbst/);
  assert.equal(punktImVieleck(P(150, 120), L_FORM), true);
  assert.equal(punktImVieleck(P(250, 250), L_FORM), false);
  assert.equal(punktImVieleck(P(300, 150), L_FORM), true); // auf dem Rand
});

test("Maße: Istwerte, Abweichung, Ecke einfügen und löschen rückt die Verweise nach", () => {
  const a: AussparungData = {
    id: "a",
    name: "A",
    punkte: rechteckPunkte(100, 50, 200, 100), // Ecken (100,50) (300,50) (300,150) (100,150)
    masse: [
      { id: "m0", art: "laenge", kante: 0, wert_cm: 200 },
      { id: "m2", art: "laenge", kante: 2, wert_cm: 200 },
      { id: "ml", art: "abstand", ecke: 0, rand: "links", wert_cm: 100 },
      { id: "mu", art: "abstand", ecke: 3, rand: "unten", wert_cm: 250 },
      { id: "mr", art: "abstand", ecke: 1, rand: "rechts", wert_cm: 200 },
      { id: "mo", art: "abstand", ecke: 1, rand: "oben", wert_cm: 50 },
    ],
    bedingungen: [
      { art: "waagrecht", kante: 0 },
      { art: "senkrecht", kante: 1 },
      { art: "waagrecht", kante: 2 },
      { art: "parallel", kante: 3, zu: 1 },
    ],
  };
  // unten: 400 − 150 = 250; rechts: 500 − 300 = 200
  assert.deepEqual(a.masse!.map((m) => massIstwert(a.punkte, m, RAHMEN)), [200, 200, 100, 250, 200, 50]);
  assert.deepEqual(abweichendeMasse(a, RAHMEN), []);
  // Fläche wird schmaler (Breite 450): nur das Maß nach rechts stimmt nicht mehr (450 − 300 = 150).
  assert.deepEqual(abweichendeMasse(a, { breite_cm: 450, hoehe_cm: 400 }).map((m) => m.id), ["mr"]);

  // Ecke auf Kante 1 (rechts) einfügen: neue Ecke 2; Maß/Bedingung der Kante 1 entfallen, auch "parallel zu 1".
  const e = eckeEinfuegen(a, 1, P(300, 100));
  assert.equal(e.punkte.length, 5);
  assert.deepEqual(e.punkte[2], P(300, 100));
  assert.deepEqual(
    e.masse!.map((m) => (m.art === "laenge" ? `${m.id}:k${m.kante}` : m.art === "abstand" ? `${m.id}:e${m.ecke}` : `${m.id}:d${m.von}-${m.bis}`)),
    ["m0:k0", "m2:k3", "ml:e0", "mu:e4", "mr:e1", "mo:e1"],
  );
  assert.deepEqual(e.bedingungen, [{ art: "waagrecht", kante: 0 }, { art: "waagrecht", kante: 3 }]);
  assert.deepEqual(e.masse!.map((m) => massIstwert(e.punkte, m, RAHMEN)), [200, 200, 100, 250, 200, 50]);

  // Ecke 2 wieder löschen: Kanten 1 und 2 werden eine; alles dahinter rückt zurück.
  const l = eckeLoeschen(e, 2);
  assert.deepEqual(l.punkte, a.punkte);
  assert.deepEqual(
    l.masse!.map((m) => (m.art === "laenge" ? `${m.id}:k${m.kante}` : m.art === "abstand" ? `${m.id}:e${m.ecke}` : `${m.id}:d${m.von}-${m.bis}`)),
    ["m0:k0", "m2:k2", "ml:e0", "mu:e3", "mr:e1", "mo:e1"],
  );
  // Ecke 0 löschen: Kanten 3 und 0 fallen weg, Abstand von Ecke 0 auch.
  const l0 = eckeLoeschen(a, 0);
  assert.deepEqual(l0.punkte, [P(300, 50), P(300, 150), P(100, 150)]);
  assert.deepEqual(
    l0.masse!.map((m) => (m.art === "laenge" ? `${m.id}:k${m.kante}` : m.art === "abstand" ? `${m.id}:e${m.ecke}` : `${m.id}:d${m.von}-${m.bis}`)),
    ["m2:k1", "mu:e2", "mr:e0", "mo:e0"],
  );
  assert.deepEqual(l0.bedingungen, [{ art: "senkrecht", kante: 0 }, { art: "waagrecht", kante: 1 }]);
  // Ein Dreieck verliert keine Ecke.
  assert.equal(eckeLoeschen(l0, 1), l0);
  assert.equal(mitRichtung({ id: "x", name: "", punkte: DREIECK, bedingungen: [{ art: "waagrecht", kante: 0 }] }, 0, null).bedingungen, undefined);
});

test("Erben beim Teilen einer Wand: Vieleck über der Teilung geht ungeteilt zum Stück mit seinem Schwerpunkt", () => {
  // Wand 400 lang, geteilt bei 200. Dreieck (150,100) (260,100) (150,200): Rahmenmitte x = 205 (rechts),
  // Schwerpunkt x = (150 + 260 + 150) / 3 = 186,67 (links) → bleibt beim linken Stück.
  const dreieck: AussparungData = {
    id: "d",
    name: "Dreieck",
    punkte: [P(150, 100), P(260, 100), P(150, 200)],
    masse: [
      { id: "m", art: "laenge", kante: 0, wert_cm: 110 },
      { id: "l", art: "abstand", ecke: 0, rand: "links", wert_cm: 150 },
    ],
    bedingungen: [{ art: "waagrecht", kante: 0 }],
  };
  // Fünfeck ganz im rechten Stück, x 300…380.
  const fuenfeck: AussparungData = {
    id: "f",
    name: "Fünfeck",
    punkte: [P(300, 100), P(360, 100), P(380, 150), P(340, 200), P(300, 180)],
    masse: [
      { id: "fl", art: "abstand", ecke: 0, rand: "links", wert_cm: 300 },
      { id: "fr", art: "abstand", ecke: 2, rand: "rechts", wert_cm: 20 },
      { id: "fu", art: "abstand", ecke: 3, rand: "unten", wert_cm: 50 },
      { id: "fo", art: "abstand", ecke: 0, rand: "oben", wert_cm: 100 },
    ],
  };
  const alt: FlaecheData = { geschossId: "g", raumKey: "r", flaecheKey: "wand:w1", aufbauId: null, aussparungen: [dreieck, fuenfeck] };
  const links = datenFuerTeilstueck(alt, { flaecheKey: "wand:w1", x0: 0, x1: 200, dy: 0, letztes: false });
  const rechts = datenFuerTeilstueck(alt, { flaecheKey: "wand:neu", x0: 200, x1: 400, dy: 30, letztes: true });
  assert.deepEqual(links.aussparungen.map((a) => a.id), ["d"]);
  assert.deepEqual(links.aussparungen[0], dreieck); // ungeteilt und unverändert (x0 = 0, dy = 0)
  assert.deepEqual(rechts.aussparungen.map((a) => a.id), ["f"]);
  const f = rechts.aussparungen[0]!;
  // um 200 nach links und 30 nach unten (die neue Wand ist 30 höher, der Boden liegt tiefer)
  assert.deepEqual(f.punkte, [P(100, 130), P(160, 130), P(180, 180), P(140, 230), P(100, 210)]);
  // links 300 − 200 = 100; rechts: 200 − 180 = 20; unten bleibt 50; oben 100 + 30 = 130
  assert.deepEqual(f.masse!.map((m) => m.wert_cm), [100, 20, 50, 130]);
  // Stimmen die Maße zur neuen Fläche (200 breit, Boden bei 250 + 30 = 280)?
  assert.deepEqual(abweichendeMasse(f, { breite_cm: 200, hoehe_cm: 280 }), []);
  assert.deepEqual(aufTeilstueck(dreieck, 0, 200, 0), dreieck);
});

test("Zeichenkern: Bedingungen aus der gezeichneten Form wie bei Wänden", () => {
  assert.deepEqual(vorschlagBedingungen(rechteckPunkte(10, 10, 100, 50)), [
    { art: "waagrecht", kante: 0 },
    { art: "senkrecht", kante: 1 },
    { art: "waagrecht", kante: 2 },
    { art: "senkrecht", kante: 3 },
  ]);
  // Um 45° gedrehtes Quadrat: jede Kante rechtwinklig zur vorherigen, die erste ist frei.
  assert.deepEqual(vorschlagBedingungen([P(100, 0), P(200, 100), P(100, 200), P(0, 100)]), [
    { art: "rechtwinklig", kante: 1, zu: 0 },
    { art: "rechtwinklig", kante: 2, zu: 1 },
    { art: "rechtwinklig", kante: 3, zu: 2 },
  ]);
  // Dreieck: nur die waagrechte und die senkrechte Kante.
  assert.deepEqual(vorschlagBedingungen(DREIECK), [{ art: "waagrecht", kante: 0 }, { art: "senkrecht", kante: 2 }]);
  const s = skizzeAus({ punkte: DREIECK, bedingungen: vorschlagBedingungen(DREIECK), masse: [{ id: "m", art: "abstand", ecke: 0, rand: "links", wert_cm: 100 }] }, RAHMEN);
  assert.deepEqual([...s.punkte.keys()], ["P:0", "P:1", "P:2", "RP:links:a", "RP:links:b"]);
  assert.deepEqual([...s.linien.keys()], ["L:0", "L:1", "L:2", "R:links"]);
  assert.deepEqual([...s.masse.values()].map((m) => m.data.refs), [["P:0", "R:links"]]);
  assert.deepEqual([...s.bedingungen.values()].map((b) => b.data.art), ["waagrecht", "senkrecht", "fest"]);
});

test("Zeichenkern: Fang an Flächenrand, Ecken und vorhandenen Aussparungen, Winkel vom letzten Punkt", () => {
  const k = fangKontextFlaeche(RAUM, [{ id: "a1", punkte: rechteckPunkte(100, 100, 100, 100) }], [P(303, 207)]);
  // Ecke der Fläche
  let f = fange(P(497, 3), k, { radius_cm: 8 });
  assert.equal(f.art, "endpunkt");
  assert.equal(f.punktId, "rand:e1");
  assert.deepEqual(f.punkt, P(500, 0));
  // Ecke einer vorhandenen Aussparung
  f = fange(P(203, 198), k, { radius_cm: 8 });
  assert.equal(f.punktId, "a1:e2");
  // Kante der Fläche (unterer Rand, y = 400)
  f = fange(P(333, 396), k, { radius_cm: 8, mittelpunkte: false });
  assert.equal(f.art, "linie");
  assert.equal(f.linieId, "rand:k2");
  assert.equal(f.punkt.y, 400);
  // Frei im Raum: waagrecht vom letzten Punkt (303, 207), Länge auf das Raster
  f = fange(P(371, 209), k, { radius_cm: 8, fluchten: false });
  assert.equal(f.art, "winkel");
  assert.equal(f.winkel_grad, 0);
  assert.deepEqual(f.punkt, P(373, 207));
});

test("Zeichenkern: Kantenlänge und Abstand eintragen, Ecke ziehen – die Form bleibt parametrisch", async () => {
  const solver = await createSolver();
  let a: AussparungData = { id: "a", name: "Kamin", punkte: rechteckPunkte(100, 50, 200, 100) };
  a = bereinigeBedingungen(solver, { ...a, bedingungen: vorschlagBedingungen(a.punkte) }, RAHMEN);
  assert.equal(a.bedingungen!.length, 4);

  // Obere Kante auf 120 cm: Das Rechteck bleibt ein Rechteck, 120 × 100 = 12 000 cm².
  let r = setzeMass(solver, a, RAHMEN, { id: "m0", art: "laenge", kante: 0, wert_cm: 120 });
  assert.equal(r.ok, true, r.meldung);
  a = r.aussparung;
  nah(massIstwert(a.punkte, a.masse![0]!, RAHMEN)!, 120, 1e-3);
  nah(Math.hypot(a.punkte[2]!.x - a.punkte[3]!.x, a.punkte[2]!.y - a.punkte[3]!.y), 120, 1e-3);
  nah(flaeche(a.punkte), 12000, 0.5);

  // Abstand der Ecke 0 vom linken Rand 30, vom oberen Rand 40.
  r = setzeMass(solver, a, RAHMEN, { id: "ml", art: "abstand", ecke: 0, rand: "links", wert_cm: 30 });
  assert.equal(r.ok, true, r.meldung);
  r = setzeMass(solver, r.aussparung, RAHMEN, { id: "mo", art: "abstand", ecke: 0, rand: "oben", wert_cm: 40 });
  assert.equal(r.ok, true, r.meldung);
  a = r.aussparung;
  nah(a.punkte[0]!.x, 30, 1e-3);
  nah(a.punkte[0]!.y, 40, 1e-3);
  nah(a.punkte[1]!.x, 150, 1e-3);
  nah(a.punkte[1]!.y, 40, 1e-3);

  // Untere Kante ist damit schon bestimmt: als weiteres festes Maß abgelehnt, nichts verändert.
  const doppelt = setzeMass(solver, a, RAHMEN, { id: "m2", art: "laenge", kante: 2, wert_cm: 120 });
  assert.equal(doppelt.ok, false);
  assert.equal(doppelt.aussparung, a);
  assert.match(doppelt.meldung, /schon bestimmt/);
  // Widerspruch (untere Kante 150 bei oberer 120): abgelehnt.
  const wider = setzeMass(solver, a, RAHMEN, { id: "m2", art: "laenge", kante: 2, wert_cm: 150 });
  assert.equal(wider.ok, false);
  assert.equal(wider.aussparung, a);

  // Ecke 2 (rechts unten) nach unten ziehen: Breite 120 und die Lage der Ecke 0 bleiben, die Höhe folgt.
  const z = loeseAussparung(solver, a, RAHMEN, { ziehen: [{ ecke: 2, x: 190, y: 220 }] });
  assert.equal(z.ok, true, z.meldung);
  const p = z.aussparung.punkte;
  nah(p[0]!.x, 30, 1e-3);
  nah(p[0]!.y, 40, 1e-3);
  nah(p[1]!.x, 150, 1e-3);
  nah(p[2]!.x, 150, 1e-3);
  nah(p[2]!.y, 220, 1e-3);
  nah(p[3]!.x, 30, 1e-3);
  nah(p[3]!.y, 220, 1e-3);
  assert.deepEqual(abweichendeMasse(z.aussparung, RAHMEN, 1e-3), []);

  // Mit festen Maßen geht es nicht ohne Löser.
  assert.equal(loeseAussparung(null, a, RAHMEN, { ziehen: [{ ecke: 2, x: 190, y: 220 }] }).status, "ohne_loeser");
});

test("Zeichenkern: Ziehen, das die Form überschneiden ließe, wird abgelehnt", () => {
  const a: AussparungData = { id: "a", name: "A", punkte: rechteckPunkte(100, 100, 100, 100) };
  // Ecke 1 (200,100) nach (150, 250): Kante 0 kreuzt dann die untere Kante (y = 200) bei x = 133.
  const r = loeseAussparung(null, a, RAHMEN, { ziehen: [{ ecke: 1, x: 150, y: 250 }] });
  assert.equal(r.ok, false);
  assert.equal(r.status, "form");
  assert.equal(r.aussparung, a);
});

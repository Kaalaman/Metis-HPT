import assert from "node:assert/strict";
import { test } from "node:test";
import type { Deckenprofil } from "./model.ts";
import {
  abstandVonBezug,
  hoeheAnPunkt,
  hoeheBeiAbstand,
  neigungGrad,
  ordneProfilpunkte,
  profilAbschnitte,
  profilAusZweiHoehen,
  profilLage,
  pruefeDeckenprofil,
  schraegeLaenge,
} from "./profil.ts";

const nah = (ist: number, soll: number, tol = 1e-6): void => {
  assert.ok(Math.abs(ist - soll) <= tol, `erwartet ${soll}, erhalten ${ist}`);
};
const bezugOben = { a: { x: 0, y: 0 }, b: { x: 500, y: 0 } };
const raum = [
  { x: 0, y: 0 },
  { x: 500, y: 0 },
  { x: 500, y: 450 },
  { x: 0, y: 450 },
];

test("Profil aus zwei Höhen: 120 auf 400 über 450 cm", () => {
  const p = profilAusZweiHoehen(bezugOben, 450, 120, 400);
  assert.deepEqual(p.punkte, [
    { abstand_cm: 0, hoehe_cm: 120 },
    { abstand_cm: 450, hoehe_cm: 400 },
  ]);
  assert.deepEqual(pruefeDeckenprofil(p), []);
  // Höhe in der Mitte: 120 + 280 / 2 = 260
  nah(hoeheBeiAbstand(p.punkte, 225), 260);
  // außerhalb gilt die Höhe des nächstliegenden Endpunkts
  nah(hoeheBeiAbstand(p.punkte, -50), 120);
  nah(hoeheBeiAbstand(p.punkte, 900), 400);
  // Neigung atan(280 / 450) = 31,8908°; schräge Länge √(450² + 280²) = √280900 = 530
  nah(neigungGrad(450, 280), 31.8908, 1e-4);
  nah(schraegeLaenge(450, 280), 530);
});

test("Abschnitte: eine Schräge mit waagrechter Fortsetzung davor und dahinter", () => {
  const ab = profilAbschnitte(profilAusZweiHoehen(bezugOben, 450, 120, 400), 250);
  assert.deepEqual(
    ab.map((a) => a.key),
    ["vor", "0", "nach"],
  );
  const s = ab[1]!;
  nah(s.von_cm, 0);
  nah(s.bis_cm, 450);
  nah(s.neigung_grad, 31.8908, 1e-4);
  nah(s.schraegeLaenge_cm, 530);
  // Streckung 530 / 450
  nah(s.streckung, 530 / 450);
  assert.equal(ab[0]!.von_cm, -Infinity);
  nah(ab[0]!.hoeheBis_cm, 120);
  nah(ab[2]!.hoeheVon_cm, 400);
  assert.equal(ab[2]!.neigung_grad, 0);
});

test("Abschnitte: waagrechtes Stück oben, gleiche Steigungen werden zusammengefasst", () => {
  const p: Deckenprofil = {
    bezug: bezugOben,
    punkte: [
      { abstand_cm: 0, hoehe_cm: 120 },
      { abstand_cm: 150, hoehe_cm: 220 },
      { abstand_cm: 300, hoehe_cm: 320 },
      { abstand_cm: 600, hoehe_cm: 320 },
      { abstand_cm: 900, hoehe_cm: 120 },
    ],
  };
  const ab = profilAbschnitte(p, 250);
  // Punkte 0–1–2 liegen auf einer Geraden (Steigung 2/3) → ein Abschnitt "0" von 0 bis 300
  assert.deepEqual(
    ab.map((a) => [a.key, a.von_cm, a.bis_cm]),
    [
      ["vor", -Infinity, 0],
      ["0", 0, 300],
      ["2", 300, 600],
      ["3", 600, 900],
      ["nach", 900, Infinity],
    ],
  );
  // Neigung atan(200 / 300) = 33,6901°; schräge Länge √(300² + 200²) = 360,5551
  nah(ab[1]!.neigung_grad, 33.6901, 1e-4);
  nah(ab[1]!.schraegeLaenge_cm, 360.5551, 1e-4);
  assert.equal(ab[2]!.neigung_grad, 0);
  nah(ab[2]!.schraegeLaenge_cm, 300);
  nah(ab[3]!.steigung, -2 / 3);
});

test("waagrechte Decke: ein Abschnitt, auch bei unbrauchbarem Profil", () => {
  for (const p of [null, { bezug: bezugOben, punkte: [] }, { bezug: { a: { x: 1, y: 1 }, b: { x: 1, y: 1 } }, punkte: [] }]) {
    const ab = profilAbschnitte(p, 250);
    assert.equal(ab.length, 1);
    assert.equal(ab[0]!.key, "0");
    nah(ab[0]!.hoeheVon_cm, 250);
    nah(hoeheAnPunkt(p, 250, { x: 10, y: 10 }), 250);
  }
  // Profil mit überall gleicher Höhe ist ebenfalls ein einziger Abschnitt
  const flach = profilAbschnitte(profilAusZweiHoehen(bezugOben, 400, 230, 230), 250);
  assert.equal(flach.length, 1);
  assert.equal(flach[0]!.key, "0");
  nah(flach[0]!.hoeheVon_cm, 230);
});

test("Raumseite der Bezugslinie und Höhe am Punkt", () => {
  const p = profilAusZweiHoehen(bezugOben, 450, 120, 400);
  // Raum liegt unterhalb der Linie (y > 0): in Blickrichtung a → b rechts am Bildschirm → Seite 1
  const lage = profilLage(p, raum)!;
  assert.equal(lage.seite, 1);
  nah(abstandVonBezug(lage, { x: 123, y: 300 }), 300);
  // 120 + 280 * 300 / 450 = 306,6667
  nah(hoeheAnPunkt(p, 250, { x: 123, y: 300 }, raum), 306.666667, 1e-5);
  // Bezugslinie andersherum gezeichnet: Raum liegt links → Seite -1, Höhen bleiben gleich
  const q = profilAusZweiHoehen({ a: bezugOben.b, b: bezugOben.a }, 450, 120, 400);
  assert.equal(profilLage(q, raum)!.seite, -1);
  nah(hoeheAnPunkt(q, 250, { x: 123, y: 300 }, raum), 306.666667, 1e-5);
  // Seite fest vorgegeben, Punkt auf der anderen Seite: Höhe an der Bezugslinie
  nah(hoeheAnPunkt({ ...q, seite: 1 }, 250, { x: 123, y: 300 }, raum), 120);
  // Schiefe Bezugslinie (45°): Abstand des Punkts (0,100) von der Geraden y = x ist 100 / √2
  const schief = profilAusZweiHoehen({ a: { x: 0, y: 0 }, b: { x: 100, y: 100 } }, 200, 100, 300);
  nah(abstandVonBezug(profilLage(schief, [{ x: 0, y: 100 }])!, { x: 0, y: 100 }), 100 / Math.SQRT2);
  // Höhe dort: 100 + 200 * 70,7107 / 200 = 170,7107
  nah(hoeheAnPunkt(schief, 250, { x: 0, y: 100 }, [{ x: 0, y: 100 }]), 170.710678, 1e-5);
});

test("Prüfung und Ordnung der Profilpunkte", () => {
  const p: Deckenprofil = {
    bezug: { a: { x: 0, y: 0 }, b: { x: 0, y: 0 } },
    punkte: [
      { abstand_cm: 10, hoehe_cm: 120 },
      { abstand_cm: 10, hoehe_cm: 300 },
    ],
  };
  const f = pruefeDeckenprofil(p);
  assert.equal(f.length, 3, f.join(" | "));
  assert.deepEqual(
    ordneProfilpunkte([
      { abstand_cm: 450, hoehe_cm: 400 },
      { abstand_cm: 0, hoehe_cm: 120 },
      { abstand_cm: 450, hoehe_cm: 1 },
    ]),
    [
      { abstand_cm: 0, hoehe_cm: 120 },
      { abstand_cm: 450, hoehe_cm: 400 },
    ],
  );
});

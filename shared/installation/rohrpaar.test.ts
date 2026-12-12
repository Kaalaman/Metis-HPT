import { test } from "node:test";
import assert from "node:assert/strict";
import type { Punkt } from "./geo.ts";
import { linienzugLaenge, VERSATZ_GEHRUNG_MAX, versetzeLinienzug } from "./geo.ts";
import { auswerten } from "./auswertung.ts";
import { artVon } from "./katalog.ts";
import type { InstElement, InstLeitungData } from "./model.ts";
import { heizkreisRechnen, heizkreisZuleitungen, istPaarLeitung, leitungLaenge, leitungsRohre, pruefeRohrPaar, rohrPaar } from "./rechnen.ts";

// Nur künstliche Testwerte.

const nah = (ist: number, soll: number, tol = 1e-6): void => assert.ok(Math.abs(ist - soll) <= tol, `${ist} statt ${soll}`);
const nahP = (ist: Punkt | undefined, soll: Punkt): void => {
  assert.ok(ist);
  nah(ist.x, soll.x);
  nah(ist.y, soll.y);
};

const L_WEG: Punkt[] = [
  { x: 0, y: 0 },
  { x: 200, y: 0 },
  { x: 200, y: 100 },
];

const zuleitung = (teil: Partial<InstLeitungData> = {}): InstLeitungData => ({
  geschossId: "g1",
  gewerk: "fb",
  art: "fb_zuleitung",
  name: "Testzuleitung",
  punkte: L_WEG,
  eigenschaften: {},
  ...teil,
});

/* ---------- versetzeLinienzug ---------- */

test("versetzeLinienzug: Gerade parallel, positiver Abstand rechts der Zeichenrichtung (y nach unten)", () => {
  const v = versetzeLinienzug(
    [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
    5,
  );
  nahP(v[0], { x: 0, y: 5 });
  nahP(v[1], { x: 100, y: 5 });
  const w = versetzeLinienzug(
    [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
    -5,
  );
  nahP(w[0], { x: 0, y: -5 });
});

test("versetzeLinienzug: rechter Winkel mit Gehrung, gleiche Punktzahl", () => {
  const v = versetzeLinienzug(L_WEG, 5);
  assert.equal(v.length, 3);
  nahP(v[1], { x: 195, y: 5 });
  nahP(v[2], { x: 195, y: 100 });
  const w = versetzeLinienzug(L_WEG, -5);
  nahP(w[1], { x: 205, y: -5 });
  // Innen kürzer, außen länger, zusammen zweimal die Mitte.
  nah(linienzugLaenge(v), 290);
  nah(linienzugLaenge(w), 310);
});

test("versetzeLinienzug: senkrechtes Stück (Punkt doppelt) übernimmt die Richtung davor", () => {
  const weg: Punkt[] = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 0 },
    { x: 200, y: 0 },
  ];
  const v = versetzeLinienzug(weg, 4);
  assert.equal(v.length, 4);
  for (const p of v) nah(p.y, 4);
  nahP(v[1], v[2]!);
  // Beginnt die Leitung mit einem senkrechten Stück, gilt die Richtung des ersten Stücks mit Länge.
  const u = versetzeLinienzug(weg.slice(1), 4);
  nahP(u[0], { x: 100, y: 4 });
});

test("versetzeLinienzug: spitzer Winkel begrenzt, volle Umkehr senkrecht, ohne Länge unverändert", () => {
  const spitz: Punkt[] = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 0, y: 2 },
  ];
  const v = versetzeLinienzug(spitz, 5);
  const d = Math.hypot(v[1]!.x - 100, v[1]!.y);
  assert.ok(d <= VERSATZ_GEHRUNG_MAX * 5 + 1e-9, `Versatz ${d}`);
  const umkehr = versetzeLinienzug(
    [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 0, y: 0 },
    ],
    5,
  );
  nahP(umkehr[1], { x: 100, y: 5 });
  const punkt = versetzeLinienzug(
    [
      { x: 3, y: 3 },
      { x: 3, y: 3 },
    ],
    5,
  );
  nahP(punkt[0], { x: 3, y: 3 });
});

/* ---------- Rohrpaar ---------- */

test("Rohrpaar: nur FBH-Zuleitung; Vorlauf rechts, getauscht links; ohne Abstand beide auf der Linie", () => {
  assert.equal(artVon("fb_zuleitung")?.paar, true);
  assert.equal(istPaarLeitung({ art: "wa_kaltwasser" }), false);
  assert.equal(leitungsRohre({ art: "wa_kaltwasser", punkte: L_WEG }).length, 1);
  const p = rohrPaar(L_WEG, 10, false);
  nahP(p.vorlauf[0], { x: 0, y: 5 });
  nahP(p.ruecklauf[0], { x: 0, y: -5 });
  const t = rohrPaar(L_WEG, 10, true);
  nahP(t.vorlauf[0], { x: 0, y: -5 });
  const ohne = leitungsRohre(zuleitung());
  assert.deepEqual(
    ohne.map((r) => r.rolle),
    ["vorlauf", "ruecklauf"],
  );
  assert.deepEqual(ohne[0]!.punkte, L_WEG);
  assert.deepEqual(ohne[1]!.punkte, L_WEG);
});

test("Rohrpaar: Länge je Rohr mit eigenem Weg, Höhen und Zusatz je Rohr", () => {
  const d = zuleitung({ paar_abstand_cm: 10, hoehen_cm: [0, 0, 0], senkrecht_cm: 50 });
  const [vl, rl] = leitungsRohre(d);
  nah(leitungLaenge(d, [], vl!.punkte).waagrecht_m, 2.9);
  nah(leitungLaenge(d, [], rl!.punkte).waagrecht_m, 3.1);
  nah(leitungLaenge(d, [], vl!.punkte).gesamt_m, 3.4);
});

test("Rohrpaar-Prüfung: Abstand fehlt, Rohre überlappen, passt", () => {
  assert.deepEqual(pruefeRohrPaar(null, 2), { art: "abstand_fehlt" });
  assert.deepEqual(pruefeRohrPaar(0, null), { art: "abstand_fehlt" });
  assert.deepEqual(pruefeRohrPaar(1.5, 2), { art: "ueberlappt", abstand_cm: 1.5, breite_cm: 2 });
  assert.equal(pruefeRohrPaar(2, 2), null);
  // Ohne Leitungsmaß keine Breite – nur der fehlende Abstand wird gemeldet.
  assert.equal(pruefeRohrPaar(1, null), null);
});

test("Auswertung: FBH-Zuleitung als zwei Zeilen Vorlauf und Rücklauf, andere Leitungen unverändert", () => {
  const els: InstElement[] = [
    { id: "z", type: "inst_leitung", data: zuleitung({ paar_abstand_cm: 10, dimension: "16x2" }) },
    { id: "k", type: "inst_leitung", data: { ...zuleitung(), gewerk: "wa", art: "wa_kaltwasser", paar_abstand_cm: 10 } },
  ];
  const z = auswerten(els);
  const fb = z.filter((x) => x.gewerk === "fb");
  assert.deepEqual(
    fb.map((x) => x.bezeichnung),
    ["Zuleitung, 16x2, Rücklauf", "Zuleitung, 16x2, Vorlauf"],
  );
  nah(fb.find((x) => x.bezeichnung.endsWith("Vorlauf"))!.menge!, 2.9);
  nah(fb.find((x) => x.bezeichnung.endsWith("Rücklauf"))!.menge!, 3.1);
  const wa = z.filter((x) => x.gewerk === "wa");
  assert.equal(wa.length, 1);
  nah(wa[0]!.menge!, 3);
});

test("Heizkreis-Zuleitung: mit Abstand zwei Linien, Länge weiter zweimal der gezeichnete Weg", () => {
  const d = { zuleitung: L_WEG, anschluss: null, zuleitung_abstand_cm: 10, zuleitung_getauscht: false };
  const zl = heizkreisZuleitungen(d, []);
  assert.deepEqual(
    zl.map((r) => r.rolle),
    ["vorlauf", "ruecklauf"],
  );
  nahP(zl[0]!.punkte[1], { x: 195, y: 5 });
  assert.equal(heizkreisZuleitungen({ ...d, zuleitung_abstand_cm: null }, []).length, 1);
  const e = heizkreisRechnen({
    flaeche: [
      { x: 0, y: 200 },
      { x: 300, y: 200 },
      { x: 300, y: 400 },
      { x: 0, y: 400 },
    ],
    verlegeabstand_cm: 15,
    randabstand_cm: 10,
    muster: "maeander",
    winkel_grad: 0,
    anschluss: null,
    zuleitung: L_WEG,
    zuleitung_abstand_cm: 10,
  });
  assert.ok(e.ok);
  nah(e.zuleitung_m, 6);
  assert.ok(e.hinweise.some((h) => h.includes("zweimal der gezeichnete Weg")));
});

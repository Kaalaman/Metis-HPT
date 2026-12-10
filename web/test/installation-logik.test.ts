import assert from "node:assert/strict";
import { test } from "node:test";
import { artVon } from "../../shared/installation/katalog.ts";
import { INST_HEIZKREIS, INST_LEITUNG, INST_PUNKT, type InstElement } from "../../shared/installation/model.ts";
import {
  bereinigeLinienzug,
  duplikatDaten,
  elementName,
  entferneStuetzpunkt,
  fmtLaengeCm,
  fmtZahl,
  istInstElement,
  leseInstElement,
  modellZuSymbol,
  naechsterName,
  neueLeitung,
  neuerHeizkreis,
  neuerPunkt,
  normWinkel,
  pfadStufen,
  setzeStuetzpunkt,
  stuetzpunkte,
  SYMBOL_MAX_PX,
  SYMBOL_MIN_PX,
  symbolMassstab,
  symbolRadiusCm,
  symbolTransform,
  symbolZuModell,
  treffe,
  verschobeneDaten,
} from "../src/views/installation/logik.ts";

const G = "geschoss-test";
const steckdose = artVon("el_steckdose")!;
const leitungArt = artVon("el_leitung")!;
const nah = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ungleich ${b}`);

function punkt(id: string, x: number, y: number, gewerk: "el" | "wa" = "el"): InstElement {
  const art = gewerk === "el" ? steckdose : artVon("wa_entnahmestelle")!;
  return { id, type: INST_PUNKT, data: neuerPunkt(G, art, { x, y }, "Testpunkt " + id) };
}
function leitung(id: string, punkte: { x: number; y: number }[]): InstElement {
  return { id, type: INST_LEITUNG, data: neueLeitung(G, leitungArt, punkte, "Testleitung " + id)! };
}
function heizkreis(id: string, flaeche: { x: number; y: number }[]): InstElement {
  return { id, type: INST_HEIZKREIS, data: neuerHeizkreis(G, flaeche, "Testkreis " + id, null)! };
}
const quadrat = (x: number, y: number, s: number) => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];

test("Pfadleiste: Stufen und Ziele – die letzte Stufe und \"Installation\" sind nie anklickbar", () => {
  // Ohne Geschoss nur der Reiter.
  assert.deepEqual(pfadStufen({ geschoss: null, gewerk: "Testgewerk", auswahl: ["Testpunkt"] }), [{ text: "Installation", ziel: null }]);
  // Ohne Auswahl: Geschoss führt zur Übersicht, das Gewerk ist die aktuelle Stelle.
  assert.deepEqual(pfadStufen({ geschoss: "Testgeschoss", gewerk: "Testgewerk", auswahl: [] }), [
    { text: "Installation", ziel: null },
    { text: "Testgeschoss", ziel: "geschoss" },
    { text: "Testgewerk", ziel: null },
  ]);
  // Ein Element gewählt: sein Name ist die letzte Stufe, das Gewerk hebt die Auswahl auf.
  assert.deepEqual(pfadStufen({ geschoss: "Testgeschoss", gewerk: "Testgewerk", auswahl: ["Testpunkt 1"] }), [
    { text: "Installation", ziel: null },
    { text: "Testgeschoss", ziel: "geschoss" },
    { text: "Testgewerk", ziel: "gewerk" },
    { text: "Testpunkt 1", ziel: null },
  ]);
  // Mehrere gewählt: Anzahl statt Namen.
  const mehrere = pfadStufen({ geschoss: "Testgeschoss", gewerk: "Testgewerk", auswahl: ["a", "b", "c"] });
  assert.deepEqual(mehrere.at(-1), { text: "3 Elemente", ziel: null });
  assert.equal(mehrere[2]!.ziel, "gewerk");
});

test("Symbolmaßstab: Feld bleibt am Bildschirm zwischen Mindest- und Höchstgröße", () => {
  nah(symbolMassstab(1), 1); // 40 px: Grundgröße
  nah(40 * 0.1 * symbolMassstab(0.1), SYMBOL_MIN_PX); // weit herausgezoomt: nicht kleiner
  nah(40 * 5 * symbolMassstab(5), SYMBOL_MAX_PX); // weit hineingezoomt: nicht größer
  nah(symbolRadiusCm(1), 20);
  assert.equal(symbolMassstab(0), 1);
});

test("Symboltransformation: verschieben, drehen, skalieren – Text und Rechnung stimmen überein", () => {
  assert.equal(symbolTransform({ x: 100, y: 50, winkel_grad: 0 }, 1), "translate(100 50) scale(1)");
  assert.equal(symbolTransform({ x: 100, y: 50, winkel_grad: 90 }, 1), "translate(100 50) rotate(90) scale(1)");
  assert.equal(symbolTransform({ x: 0, y: 0, winkel_grad: -90 }, 1), "translate(0 0) rotate(270) scale(1)");
  // +90° dreht am Bildschirm im Uhrzeigersinn: Symbol-x zeigt danach nach unten.
  const p = symbolZuModell({ x: 10, y: 0 }, { x: 100, y: 50, winkel_grad: 90 }, 1);
  nah(p.x, 100);
  nah(p.y, 60);
  // Maßstab geht ein: bei Zoom 0,1 ist das Symbol 4-fach vergrößert (16 px statt 4 px).
  const q = symbolZuModell({ x: 10, y: 0 }, { x: 0, y: 0 }, 0.1);
  nah(q.x, 40);
  // Umkehrung
  const l = { x: 33, y: -7, winkel_grad: 37 };
  const hin = symbolZuModell({ x: 5, y: -8 }, l, 0.3);
  const zurueck = modellZuSymbol(hin, l, 0.3);
  nah(zurueck.x, 5);
  nah(zurueck.y, -8);
});

test("normWinkel", () => {
  assert.equal(normWinkel(-90), 270);
  assert.equal(normWinkel(360), 0);
  assert.equal(normWinkel(725), 5);
  assert.equal(normWinkel(Number.NaN), 0);
});

test("Neue Elemente: technische Felder starten leer", () => {
  const p = neuerPunkt(G, steckdose, { x: 10.00004, y: 20 }, "Testpunkt");
  assert.equal(p.x, 10);
  assert.equal(p.hoehe_cm, null);
  assert.equal(p.kreis, null);
  assert.equal(p.materialId, null);
  assert.deepEqual(Object.values(p.eigenschaften), [null, null]);
  const l = neueLeitung(
    G,
    leitungArt,
    [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
    "Testleitung",
  )!;
  assert.equal(l.punkte.length, 2);
  assert.equal(l.zuschlag_prozent, null);
  assert.equal(l.senkrecht_cm, null);
  assert.equal(l.dimension, null);
  assert.equal(
    neueLeitung(
      G,
      leitungArt,
      [
        { x: 0, y: 0 },
        { x: 0.1, y: 0 },
      ],
      "zu kurz",
    ),
    null,
  );
  const h = neuerHeizkreis(G, [...quadrat(0, 0, 300), { x: 0, y: 0 }], "Testkreis", "raum-a")!;
  assert.equal(h.flaeche.length, 4); // wiederholter Schlusspunkt entfällt
  assert.equal(h.verlegeabstand_cm, null);
  assert.equal(h.randabstand_cm, null);
  assert.equal(h.anschluss, null);
  assert.equal(h.raumKey, "raum-a");
  assert.equal(
    neuerHeizkreis(
      G,
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 20, y: 0 },
      ],
      "Strich",
      null,
    ),
    null,
  );
});

test("bereinigeLinienzug lässt doppelte Punkte weg", () => {
  assert.equal(
    bereinigeLinienzug([
      { x: 0, y: 0 },
      { x: 0.2, y: 0 },
      { x: 5, y: 0 },
      { x: 5, y: 0 },
    ]).length,
    2,
  );
});

test("naechsterName zählt je Basis und füllt Lücken", () => {
  assert.equal(naechsterName("Steckdose", []), "Steckdose 1");
  assert.equal(naechsterName("Steckdose", ["Steckdose 1", "Steckdose 3", "Schalter 2", "Steckdose Flur"]), "Steckdose 2");
});

test("Gültigkeit: fremde Daten fallen heraus, fehlende Felder werden aufgefüllt", () => {
  assert.equal(istInstElement({ id: "a", type: INST_PUNKT, data: null }), false);
  assert.equal(istInstElement({ id: "a", type: INST_PUNKT, data: { geschossId: G, gewerk: "xx", art: "el_steckdose", x: 0, y: 0 } }), false);
  assert.equal(istInstElement({ id: "a", type: INST_LEITUNG, data: { geschossId: G, gewerk: "el", art: "el_leitung", punkte: [{ x: 0, y: 0 }] } }), false);
  assert.equal(istInstElement({ id: "a", type: "wand", data: { geschossId: G, gewerk: "el" } }), false);
  const voll = punkt("a", 0, 0);
  assert.equal(leseInstElement(voll), voll); // dasselbe Objekt
  const karg = leseInstElement({ id: "h", type: INST_HEIZKREIS, data: { geschossId: G, gewerk: "fb", flaeche: quadrat(0, 0, 100) } })!;
  assert.equal(karg.type, INST_HEIZKREIS);
  if (karg.type === INST_HEIZKREIS) {
    assert.deepEqual(karg.data.zuleitung, []);
    assert.equal(karg.data.verlegeabstand_cm, null);
    assert.equal(karg.data.muster, "maeander");
    assert.equal(elementName(karg), "Heizkreis");
  }
});

test("Stützpunkte setzen, entfernen, Element verschieben", () => {
  const l = leitung("l", [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ]);
  assert.equal(stuetzpunkte(l).length, 3);
  const neu = setzeStuetzpunkt(l, "punkte", 1, { x: 120, y: 10 });
  assert.deepEqual((neu as { punkte: unknown[] }).punkte[1], { x: 120, y: 10 });
  assert.equal(setzeStuetzpunkt(l, "punkte", 7, { x: 0, y: 0 }), null);
  assert.equal(setzeStuetzpunkt(l, "flaeche", 0, { x: 0, y: 0 }), null);
  assert.equal((entferneStuetzpunkt(l, "punkte", 1) as { punkte: unknown[] }).punkte.length, 2);
  const kurz = leitung("k", [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
  ]);
  assert.equal(entferneStuetzpunkt(kurz, "punkte", 0), null); // Leitung braucht 2 Punkte

  const h = heizkreis("h", quadrat(0, 0, 200));
  const mitAnschluss = { ...h, data: setzeStuetzpunkt(h, "anschluss", 0, { x: 300, y: 50 }) } as InstElement;
  assert.deepEqual(stuetzpunkte(mitAnschluss).at(-1), { teil: "anschluss", index: 0, punkt: { x: 300, y: 50 } });
  const v = verschobeneDaten(mitAnschluss, 10, -5) as { flaeche: { x: number; y: number }[]; anschluss: { x: number; y: number } };
  assert.deepEqual(v.flaeche[0], { x: 10, y: -5 });
  assert.deepEqual(v.anschluss, { x: 310, y: 45 });
  assert.equal(entferneStuetzpunkt(mitAnschluss, "flaeche", 0)?.gewerk, "fb");
  const dreieck = heizkreis("d", [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 0, y: 100 },
  ]);
  assert.equal(entferneStuetzpunkt(dreieck, "flaeche", 0), null); // Fläche braucht 3 Ecken

  const p = punkt("p", 10, 10);
  const kopie = duplikatDaten(p, "Testpunkt Kopie", 20) as { x: number; y: number; name: string; eigenschaften: object };
  assert.deepEqual([kopie.x, kopie.y, kopie.name], [30, 30, "Testpunkt Kopie"]);
  assert.notEqual(kopie.eigenschaften, p.data.eigenschaften);
});

test("Treffertest: Rangfolge Griff > Symbol > Leitung > Heizkreisfläche", () => {
  const h = heizkreis("h", quadrat(0, 0, 400));
  const l = leitung("l", [
    { x: 0, y: 200 },
    { x: 400, y: 200 },
  ]);
  const p = punkt("p", 200, 200);
  const alle = [h, l, p];
  const opt = { tol_cm: 8, zoom: 1 };
  assert.deepEqual(treffe(alle, { x: 205, y: 203 }, opt), { id: "p", art: "punkt" }); // Symbol liegt auf der Leitung
  assert.deepEqual(treffe(alle, { x: 100, y: 205 }, opt), { id: "l", art: "leitung" });
  assert.deepEqual(treffe(alle, { x: 100, y: 100 }, opt), { id: "h", art: "heizkreis" });
  assert.equal(treffe(alle, { x: 600, y: 600 }, opt), null);
  // Griff nur bei ausgewähltem Element – dann vor dem Symbol.
  assert.deepEqual(treffe(alle, { x: 3, y: 202 }, opt), { id: "l", art: "leitung" });
  assert.deepEqual(treffe(alle, { x: 3, y: 202 }, { ...opt, auswahl: new Set(["l"]) }), { id: "l", art: "leitung", stuetz: { teil: "punkte", index: 0 } });
  const nahe = punkt("q", 0, 200);
  assert.equal(treffe([...alle, nahe], { x: 3, y: 202 }, opt)?.id, "q");
  assert.deepEqual(treffe([...alle, nahe], { x: 3, y: 202 }, { ...opt, auswahl: new Set(["l"]) })?.stuetz, { teil: "punkte", index: 0 });
});

test("Treffertest: nur aktive Ebene, nächstes Symbol, Symbolgröße folgt dem Zoom, kleinste Fläche", () => {
  const a = punkt("a", 0, 0);
  const b = punkt("b", 30, 0);
  const w = punkt("w", 10, 0, "wa");
  assert.equal(treffe([a, b, w], { x: 12, y: 0 }, { tol_cm: 5, zoom: 1 })?.id, "w");
  assert.equal(treffe([a, b, w], { x: 12, y: 0 }, { tol_cm: 5, zoom: 1, gewerk: "el" })?.id, "a");
  assert.equal(treffe([a, b, w], { x: 18, y: 0 }, { tol_cm: 5, zoom: 1, gewerk: "el" })?.id, "b");
  // Herausgezoomt ist das Symbol im Modell größer (16 px / 0,1 = 160 cm Feld, Radius 80 cm).
  assert.equal(treffe([a], { x: 70, y: 0 }, { tol_cm: 5, zoom: 1 }), null);
  assert.equal(treffe([a], { x: 70, y: 0 }, { tol_cm: 5, zoom: 0.1 })?.id, "a");
  const gross = heizkreis("gross", quadrat(0, 0, 500));
  const klein = heizkreis("klein", quadrat(100, 100, 100));
  assert.equal(treffe([gross, klein], { x: 150, y: 150 }, { tol_cm: 5, zoom: 1 })?.id, "klein");
  assert.equal(treffe([gross, klein], { x: 400, y: 400 }, { tol_cm: 5, zoom: 1 })?.id, "gross");
});

test("Anzeigeformate", () => {
  assert.equal(fmtLaengeCm(325), "3,25 m");
  assert.equal(fmtZahl(null), "–");
  assert.equal(fmtZahl(12.345, 1), "12,3");
});

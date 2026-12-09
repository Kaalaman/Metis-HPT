import assert from "node:assert/strict";
import { test } from "node:test";
import { ebene, quader, wandflaeche } from "../src/drei/bau.ts";
import { berechneBild, bereiteVor, rasterLinien, rasterWeite } from "../src/drei/bild.ts";
import type { BildTeil } from "../src/drei/bild.ts";
import { augpunkt, passeEin } from "../src/drei/kamera.ts";
import type { Kamera3 } from "../src/drei/kamera.ts";
import { projiziere, sichtVon } from "../src/drei/projektion.ts";
import { ordne, verdeckung } from "../src/drei/sortierung.ts";
import { abstandZurStrecke, imRing, inFlaeche, trefferId, vorderstes } from "../src/drei/treffer.ts";
import { LEERE_SZENE, vereine } from "../src/drei/typen.ts";
import type { Szene, V3 } from "../src/drei/typen.ts";

const G = { b: 900, h: 600 };
const F = "var(--surface)";
const szene = (teil: Partial<Szene>): Szene => ({ ...LEERE_SZENE, ...teil });
const bildVon = (s: Szene, k: Kamera3) => berechneBild(bereiteVor(s), sichtVon(k, G));
const stelle = (bild: readonly BildTeil[], id: string) => bild.map((t) => t.teil.id).lastIndexOf(id);
const erste = (bild: readonly BildTeil[], id: string) => bild.findIndex((t) => t.teil.id === id);
const RAUM = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }, { x: 0, y: 800 }];

test("Tiefenordnung: Schrank am fernen Ende steht vor dem Boden, obwohl dessen Schwerpunkt näher liegt", () => {
  const s = szene({ flaechen: [...quader({ x: 800, y: 100 }, 100, 60, 0, 0, 200, { id: "schrank", fuellung: F }), ebene(RAUM, 0, { id: "boden", fuellung: F })] });
  for (const az of [100, 160, 200, 250]) {
    const k = passeEin(bereiteVor(s).box, G, az, 30);
    const bild = bildVon(s, k);
    assert.equal(bild.length, 7);
    // Vor dem Boden darf nur die Unterseite des Schranks kommen (dieselbe Ebene, in der Szene früher)
    const b = stelle(bild, "boden");
    assert.ok(b <= 1, `Boden zuerst bei Azimut ${az}`);
    for (const t of bild.slice(0, b)) assert.equal(t.teil.ebene, bild[b]!.teil.ebene);
  }
  // Zum Vergleich: ohne Ebenenprüfung (nur nach Entfernung) lägen Seiten des Schranks unter dem Boden
  const k = passeEin(bereiteVor(s).box, G, 160, 30);
  const roh = berechneBild(bereiteVor(s), sichtVon(k, G), false).sort((a, b) => b.tiefe - a.tiefe);
  assert.ok(stelle(roh, "boden") > 1);
});

test("Tiefenordnung: von zwei parallelen Wänden wird die nähere zuletzt gezeichnet; von der anderen Seite umgekehrt", () => {
  const hinten = wandflaeche({ x: 0, y: 0 }, { x: 600, y: 0 }, 0, 250, 250, { id: "hinten", fuellung: F });
  const vorn = wandflaeche({ x: 0, y: 400 }, { x: 600, y: 400 }, 0, 250, 250, { id: "vorn", fuellung: F });
  const s = szene({ flaechen: [vorn, hinten] });
  const k: Kamera3 = { ziel: { x: 300, y: 200, z: 100 }, azimut_grad: 80, hoehe_grad: 15, abstand_cm: 1800 };
  assert.deepEqual(bildVon(s, k).map((t) => t.teil.id), ["hinten", "vorn"]);
  assert.deepEqual(bildVon(s, { ...k, azimut_grad: 260 }).map((t) => t.teil.id), ["vorn", "hinten"]);
});

test("Tiefenordnung: Decke, Boden und Wände eines Raums von außen oben", () => {
  const waende = RAUM.map((p, i) => wandflaeche(p, RAUM[(i + 1) % 4]!, 0, 250, 250, { id: "w" + i, fuellung: F }));
  const s = szene({ flaechen: [ebene(RAUM, 250, { id: "decke", fuellung: F }), ...waende, ebene(RAUM, 0, { id: "boden", fuellung: F })] });
  const k = passeEin(bereiteVor(s).box, G, 120, 35);
  const bild = bildVon(s, k);
  // w2 ist die vordere Wand (y = 800), w3 die linke (x = 0), w0 die hintere, w1 die rechte.
  // Die Kamera steht vorn links oben: Vordere und linke Wand verdecken Boden und hintere Wände,
  // die Decke verdeckt den Boden und die hinteren Wände.
  for (const vorn of ["w2", "w3"]) for (const hinten of ["boden", "w0", "w1"]) assert.ok(stelle(bild, hinten) < stelle(bild, vorn), `${hinten} vor ${vorn}`);
  for (const hinten of ["boden", "w0", "w1"]) assert.ok(stelle(bild, hinten) < stelle(bild, "decke"), `${hinten} vor decke`);
});

test("Tiefenordnung: Linie auf dem Boden liegt davor, Linie darunter dahinter; Marke über dem Boden davor", () => {
  const boden = ebene(RAUM, 0, { id: "boden", fuellung: F });
  const s = szene({
    flaechen: [boden],
    linien: [
      { id: "auf", punkte: [{ x: 100, y: 100, z: 0 }, { x: 900, y: 100, z: 0 }], farbe: "#000" },
      { id: "unter", punkte: [{ x: 100, y: 700, z: -40 }, { x: 900, y: 700, z: -40 }], farbe: "#000" },
    ],
    marken: [{ id: "marke", ort: { x: 900, y: 50, z: 30 }, farbe: "#000", lot: true }],
  });
  const k = passeEin(bereiteVor(s).box, G, 120, 35);
  const bild = bildVon(s, k);
  const b = stelle(bild, "boden");
  assert.ok(erste(bild, "auf") > b, "Linie auf dem Boden nach dem Boden");
  assert.ok(stelle(bild, "unter") < b, "Linie unter dem Boden vor dem Boden");
  assert.ok(erste(bild, "marke") > b, "Marke und Lot nach dem Boden");
  // Lange Linien werden gestückelt, das Lot ist eine eigene, stumme Strecke
  assert.ok(bild.filter((t) => t.teil.id === "auf").length > 1);
  const lot = bild.find((t) => t.teil.lot)!;
  assert.equal(lot.teil.stumm, true);
  assert.ok(bild.indexOf(lot) < bild.findIndex((t) => t.teil.art === "marke"), "Lot vor seiner Marke");
});

test("Tiefenordnung: Flächen in derselben Ebene folgen der Reihenfolge der Szene", () => {
  const gross = ebene(RAUM, 0, { id: "gross", fuellung: F });
  const klein = ebene([{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 300 }, { x: 100, y: 300 }], 0, { id: "klein", fuellung: F });
  const k: Kamera3 = { ziel: { x: 500, y: 400, z: 0 }, azimut_grad: 300, hoehe_grad: 40, abstand_cm: 2500 };
  assert.deepEqual(bildVon(szene({ flaechen: [gross, klein] }), k).map((t) => t.teil.id), ["gross", "klein"]);
  assert.deepEqual(bildVon(szene({ flaechen: [klein, gross] }), k).map((t) => t.teil.id), ["klein", "gross"]);
});

test("verdeckung: entscheidet über die Ebenenseite, unklar bei Durchdringung", () => {
  const v = bereiteVor(szene({
    flaechen: [
      ebene(RAUM, 0, { fuellung: F }),
      ebene(RAUM, 100, { fuellung: F }),
      wandflaeche({ x: 500, y: -100 }, { x: 500, y: 900 }, -50, 50, 50, { fuellung: F }), // durchstößt den Boden
      wandflaeche({ x: -100, y: 400 }, { x: 1100, y: 400 }, -50, 50, 50, { fuellung: F }), // kreuzt die andere Wand
    ],
  }));
  const [unten, oben, wand, quer] = v.teile as [typeof v.teile[0], typeof v.teile[0], typeof v.teile[0], typeof v.teile[0]];
  const vonOben: V3 = { x: 500, y: 2000, z: 1500 };
  const vonUnten: V3 = { x: 500, y: 2000, z: -1500 };
  assert.equal(verdeckung(unten, oben, vonOben), -1);
  assert.equal(verdeckung(oben, unten, vonOben), 1);
  assert.equal(verdeckung(unten, oben, vonUnten), 1);
  // Wand durchstößt den Boden, liegt aber ganz unter der oberen Ebene
  assert.equal(verdeckung(wand, oben, vonOben), -1);
  assert.equal(verdeckung(wand, quer, vonOben), 0);
  // Der Boden liegt ganz auf einer Seite keiner der Wände, die Wand schneidet seine Ebene: unklar
  assert.equal(verdeckung(wand, unten, vonOben), 0);
});

test("ordne: hält Bedingungen ein und übersteht einen Ring aus drei sich reihum verdeckenden Flächen", () => {
  const teil = (nr: number, tiefe: number) => ({ minX: 0, maxX: 10, minY: 0, maxY: 10, tiefe, teil: { welt: [0, 0, 0], flaeche: false, nx: 0, ny: 0, nz: 0, d: 0, ebene: -1, nr } });
  const liste = [teil(0, 5), teil(1, 9), teil(2, 1), teil(3, 7)];
  assert.deepEqual(ordne(liste, { x: 0, y: 0, z: 0 }, G).map((t) => t.teil.nr), [1, 3, 0, 2]);
  assert.deepEqual(ordne([], { x: 0, y: 0, z: 0 }, G), []);
  // Drei Latten, die sich wie ein Windrad überlappen: Jede Ordnung ist falsch, aber alle müssen erscheinen
  const latte = (a: V3, b: V3, c: V3, d: V3, id: string) => ({ id, fuellung: F, punkte: [a, b, c, d] });
  const s = szene({
    flaechen: [
      latte({ x: -100, y: -10, z: 0 }, { x: 100, y: -10, z: 40 }, { x: 100, y: 10, z: 40 }, { x: -100, y: 10, z: 0 }, "a"),
      latte({ x: 60, y: -100, z: 0 }, { x: 60, y: 100, z: 40 }, { x: 80, y: 100, z: 40 }, { x: 80, y: -100, z: 0 }, "b"),
      latte({ x: 100, y: 60, z: 0 }, { x: -100, y: 60, z: 40 }, { x: -100, y: 80, z: 40 }, { x: 100, y: 80, z: 0 }, "c"),
      latte({ x: -60, y: 100, z: 0 }, { x: -60, y: -100, z: 40 }, { x: -80, y: -100, z: 40 }, { x: -80, y: 100, z: 0 }, "d"),
    ],
  });
  const bild = bildVon(s, { ziel: { x: 0, y: 0, z: 20 }, azimut_grad: 90, hoehe_grad: 90, abstand_cm: 600 });
  assert.deepEqual(bild.map((t) => t.teil.id).sort(), ["a", "b", "c", "d"]);
});

test("ordne: bei überschrittener Prüfgrenze bleibt die Ordnung nach Entfernung", () => {
  const s = szene({ flaechen: [...quader({ x: 800, y: 100 }, 100, 60, 0, 0, 200, { id: "schrank", fuellung: F }), ebene(RAUM, 0, { id: "boden", fuellung: F })] });
  const v = bereiteVor(s);
  const sicht = sichtVon(passeEin(v.box, G, 160, 30), G);
  const roh = berechneBild(v, sicht, false);
  const ohne = ordne(roh, sicht.auge, G, 0);
  assert.deepEqual(ohne.map((t) => t.tiefe), [...roh].map((t) => t.tiefe).sort((a, b) => b - a));
});

test("Treffertest: Ring, Loch und Strecke", () => {
  const quadrat = [0, 0, 10, 0, 10, 10, 0, 10];
  const loch = [4, 4, 6, 4, 6, 6, 4, 6];
  assert.equal(imRing(5, 5, quadrat), true);
  assert.equal(imRing(11, 5, quadrat), false);
  assert.equal(inFlaeche(2, 2, quadrat, [loch]), true);
  assert.equal(inFlaeche(5, 5, quadrat, [loch]), false);
  assert.equal(inFlaeche(5, 5, quadrat), true);
  // Nicht-konvex (L): die Kerbe gehört nicht dazu
  const l = [0, 0, 10, 0, 10, 4, 4, 4, 4, 10, 0, 10];
  assert.equal(imRing(7, 7, l), false);
  assert.equal(imRing(2, 8, l), true);
  assert.equal(abstandZurStrecke(5, 3, 0, 0, 10, 0), 3);
  assert.equal(abstandZurStrecke(-4, 3, 0, 0, 10, 0), 5);
  assert.equal(abstandZurStrecke(3, 4, 0, 0, 0, 0), 5);
});

test("Treffertest: durch das Fenster trifft der Klick die Wand dahinter", () => {
  const vorn = wandflaeche({ x: 0, y: 400 }, { x: 600, y: 400 }, 0, 250, 250, { id: "vorn", fuellung: F }, [{ von_cm: 200, bis_cm: 400, z0: 80, z1: 200 }]);
  const hinten = wandflaeche({ x: -400, y: 0 }, { x: 1000, y: 0 }, -400, 900, 900, { id: "hinten", fuellung: F });
  const k: Kamera3 = { ziel: { x: 300, y: 400, z: 125 }, azimut_grad: 90, hoehe_grad: 2, abstand_cm: 900 };
  const sicht = sichtVon(k, G);
  const auf = (p: V3) => projiziere(sicht, p)!;
  const klick = (s: Szene, p: V3) => {
    const b = auf(p);
    return trefferId(berechneBild(bereiteVor(s), sicht), b.x, b.y);
  };
  const s = szene({ flaechen: [vorn, hinten] });
  assert.equal(klick(s, { x: 300, y: 400, z: 140 }), "hinten", "Mitte des Fensters");
  assert.equal(klick(s, { x: 100, y: 400, z: 140 }), "vorn", "Wand neben dem Fenster");
  assert.equal(klick(s, { x: 300, y: 400, z: 40 }), "vorn", "Brüstung");
  assert.equal(klick(s, { x: 300, y: 400, z: 230 }), "vorn", "Sturz");
  assert.equal(trefferId(berechneBild(bereiteVor(s), sicht), 2, 2), "hinten");
  assert.equal(trefferId(berechneBild(bereiteVor(szene({ flaechen: [vorn] })), sicht), 2, 2), null, "Klick ins Leere");
  // Stumme Fläche davor ist durchlässig, Fläche ohne id verdeckt
  const stumm = szene({ flaechen: [{ ...vorn, loecher: undefined, stumm: true }, hinten] });
  assert.equal(klick(stumm, { x: 100, y: 400, z: 140 }), "hinten");
  const ohneId = szene({ flaechen: [{ fuellung: F, punkte: vorn.punkte }, hinten] });
  assert.equal(klick(ohneId, { x: 100, y: 400, z: 140 }), null);
  const b = auf({ x: 100, y: 400, z: 140 });
  assert.equal(vorderstes(berechneBild(bereiteVor(ohneId), sicht), b.x, b.y)?.teil.art, "flaeche");
});

test("Treffertest: Linien und Marken mit Fangbereich, vor der Fläche", () => {
  const s = szene({
    flaechen: [ebene(RAUM, 0, { id: "boden", fuellung: F })],
    linien: [{ id: "rohr", punkte: [{ x: 100, y: 400, z: 0 }, { x: 900, y: 400, z: 0 }], farbe: "#00f", breite_px: 2 }],
    marken: [{ id: "dose", ort: { x: 500, y: 200, z: 30 }, farbe: "#f00", radius_px: 6 }, { id: "blass", ort: { x: 200, y: 200, z: 0 }, farbe: "#f00", stumm: true }],
  });
  const k: Kamera3 = { ziel: { x: 500, y: 400, z: 0 }, azimut_grad: 90, hoehe_grad: 90, abstand_cm: 3000 };
  const sicht = sichtVon(k, G);
  const bild = berechneBild(bereiteVor(s), sicht);
  const rohr = projiziere(sicht, { x: 450, y: 400, z: 0 })!;
  assert.equal(trefferId(bild, rohr.x, rohr.y), "rohr");
  assert.equal(trefferId(bild, rohr.x, rohr.y + 4), "rohr");
  assert.equal(trefferId(bild, rohr.x, rohr.y + 9), "boden");
  const dose = projiziere(sicht, { x: 500, y: 200, z: 30 })!;
  assert.equal(trefferId(bild, dose.x + 8, dose.y), "dose");
  assert.equal(trefferId(bild, dose.x + 14, dose.y), "boden");
  const blass = projiziere(sicht, { x: 200, y: 200, z: 0 })!;
  assert.equal(trefferId(bild, blass.x, blass.y), "boden");
});

test("Bild: Fläche, durch die die Kamera schaut, wird an der Nahebene gekappt; was dahinter liegt, entfällt", () => {
  const k: Kamera3 = { ziel: { x: 0, y: 0, z: 100 }, azimut_grad: 90, hoehe_grad: 20, abstand_cm: 500 };
  const auge = augpunkt(k);
  const sicht = sichtVon(k, G);
  // Boden reicht weit hinter die Kamera
  const boden = ebene([{ x: -300, y: -300 }, { x: 300, y: -300 }, { x: 300, y: auge.y + 2000 }, { x: -300, y: auge.y + 2000 }], 0, { id: "boden", fuellung: F });
  const hinter = wandflaeche({ x: -100, y: auge.y + 500 }, { x: 100, y: auge.y + 500 }, 0, 250, 250, { id: "hinter", fuellung: F });
  const bild = berechneBild(bereiteVor(szene({ flaechen: [boden, hinter] })), sicht);
  assert.deepEqual(bild.map((t) => t.teil.id), ["boden"]);
  const p = bild[0]!.pfad;
  assert.equal(p.length, 8);
  assert.ok(p.every(Number.isFinite));
  // Die gekappte Kante liegt unterhalb des Bildes (der Boden läuft unten aus dem Bild)
  assert.ok(bild[0]!.maxY > G.h);
  // Linie, die hinter die Kamera läuft, endet an der Nahebene
  const linie = szene({ linien: [{ id: "l", punkte: [{ x: 0, y: 0, z: 0 }, { x: 0, y: auge.y + 300, z: 0 }], farbe: "#000" }] });
  const lb = berechneBild(bereiteVor(linie), sicht);
  assert.ok(lb.length >= 1 && lb.every((t) => t.pfad.every(Number.isFinite)));
  assert.ok(lb.length < bereiteVor(linie).teile.length);
});

test("Vorbereiten: entartete Flächen entfallen, Umfang und Ebenennummern stimmen", () => {
  const v = bereiteVor(vereine(
    szene({ flaechen: [
      { fuellung: F, punkte: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }] },
      { fuellung: F, punkte: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }] },
      ebene(RAUM, 0, { fuellung: F }),
      ebene([...RAUM].reverse(), 0, { fuellung: F }),
      ebene(RAUM, 10, { fuellung: F }),
    ] }),
    szene({ marken: [{ ort: { x: -50, y: 0, z: 300 }, farbe: "#000" }, { ort: { x: NaN, y: 0, z: 0 }, farbe: "#000" }] }),
  ));
  assert.equal(v.teile.length, 4);
  assert.equal(v.teile[0]!.ebene, v.teile[1]!.ebene, "Umlaufsinn ändert die Ebene nicht");
  assert.notEqual(v.teile[0]!.ebene, v.teile[2]!.ebene);
  assert.deepEqual(v.box, { min: { x: -50, y: 0, z: 0 }, max: { x: 1000, y: 800, z: 300 } });
  assert.equal(bereiteVor(LEERE_SZENE).leer, true);
  assert.equal(bereiteVor(LEERE_SZENE).box, null);
});

test("Bodenraster: Meterraster um die Szene, gröber bei großen Szenen", () => {
  const v = bereiteVor(szene({ flaechen: [ebene(RAUM, 0, { fuellung: F })] }));
  const sicht = sichtVon(passeEin(v.box, G), G);
  assert.equal(rasterWeite(v.box!), 100);
  // x: −100 … 1100 (13 Linien), y: −100 … 900 (11 Linien)
  assert.equal(rasterLinien(v.box!, sicht).length, (13 + 11) * 4);
  assert.equal(rasterWeite({ min: { x: 0, y: 0, z: 0 }, max: { x: 10_000, y: 100, z: 0 } }), 500);
});

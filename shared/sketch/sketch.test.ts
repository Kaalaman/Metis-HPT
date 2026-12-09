import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyOps,
  bedingungAnlegen,
  fromElements,
  linieAnlegen,
  linieEnden,
  linieLaenge,
  linieTeilen,
  linienAnPunkt,
  loeschen,
  massAnlegen,
  objektBezugSetzen,
  objektDrehen,
  objektPolygon,
  objektSetzen,
  objektWinkelAbsolut,
  oeffnungSetzen,
  oeffnungVerschieben,
  punktVerschieben,
  toElements,
  waendeAnPunkt,
  wandKetteAnlegen,
  wandSeiteUmkehren,
} from "./sketch.ts";
import type { Sketch } from "./sketch.ts";
import { Verlauf } from "./history.ts";
import type { Zustand } from "./history.ts";
import { LINIE, PUNKT } from "./model.ts";
import { oeffnungenGeometrie } from "./walls.ts";
import { richtungGrad, sub, vec } from "./geometry.ts";
import type { ElementOp } from "../element.ts";

const nah = (a: number, b: number, tol = 1e-6): void => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

function zaehler(): () => string {
  let n = 0;
  return () => `e${++n}`;
}

/** Rechteck 620 × 520 im Uhrzeigersinn; Wände oben, rechts, unten, links. */
function rechteck(): { s: Sketch; p: string[]; w: string[]; neueId: () => string } {
  const neueId = zaehler();
  const leer = fromElements([], "g1");
  const k = wandKetteAnlegen(leer, [vec(0, 0), vec(620, 0), vec(620, 520), vec(0, 520)], { seite: -1 }, { schliessen: true, neueId });
  return { s: applyOps(leer, k.ops), p: k.punktIds, w: k.linieIds, neueId };
}

test("fromElements nimmt nur das eigene Geschoss und nur Skizzen-Typen", () => {
  const s = fromElements(
    [
      { id: "a", type: PUNKT, data: { geschossId: "g1", x: 1, y: 2 } },
      { id: "b", type: PUNKT, data: { geschossId: "g2", x: 1, y: 2 } },
      { id: "c", type: "geschoss", data: { name: "EG" } },
      { id: "l", type: LINIE, data: { geschossId: "g1", a: "a", b: "a", art: "hilfslinie" } },
    ],
    "g1",
  );
  assert.equal(s.punkte.size, 1);
  assert.equal(s.linien.size, 1);
  assert.equal(toElements(s).length, 2);
});

test("Wandkette: gemeinsame Punkte, Abfragen", () => {
  const { s, p, w } = rechteck();
  assert.equal(s.punkte.size, 4);
  assert.equal(s.linien.size, 4);
  assert.deepEqual(waendeAnPunkt(s, p[1]!).map((l) => l.id).sort(), [w[0], w[1]].sort());
  nah(linieLaenge(s, w[0]!) ?? 0, 620);
  assert.equal(s.linien.get(w[0]!)?.data.wand?.bezug, "innen");
  assert.equal(s.linien.get(w[0]!)?.data.wand?.seite, -1);
});

test("Änderungen sind rein: die Ausgangsskizze bleibt unverändert", () => {
  const { s, p } = rechteck();
  const ops = punktVerschieben(s, p[2]!, 700, 600);
  assert.deepEqual(linieEnden(s, [...s.linien.keys()][1]!)?.b, { x: 620, y: 520 });
  const s2 = applyOps(s, ops);
  assert.deepEqual(s2.punkte.get(p[2]!)?.data, { geschossId: "g1", x: 700, y: 600 });
  assert.equal(s.punkte.get(p[2]!)?.data.x, 620);
});

test("Linie mit neuen und vorhandenen Punkten; Seite umkehren", () => {
  const { s, p, neueId } = rechteck();
  const r = linieAnlegen(s, { a: { id: p[0]! }, b: vec(300, 260), art: "hilfslinie" }, { neueId });
  assert.equal(r.ops.length, 2);
  const s2 = applyOps(s, r.ops);
  assert.equal(linienAnPunkt(s2, p[0]!).length, 3);
  assert.equal(s2.linien.get(r.linieId)?.data.wand, undefined);
  const w0 = [...s.linien.keys()][0]!;
  const s3 = applyOps(s, wandSeiteUmkehren(s, w0));
  assert.equal(s3.linien.get(w0)?.data.wand?.seite, 1);
});

test("Linie teilen: Öffnungen, Bedingungen und Längenmaß wandern sinnvoll mit", () => {
  const { s: s0, p, w, neueId } = rechteck();
  let s = s0;
  const tuer = oeffnungSetzen(s, { wandId: w[0]!, art: "tuer", abstand_cm: 45, breite_cm: 90 }, { neueId })!;
  const fenster = oeffnungSetzen(s, { wandId: w[0]!, art: "fenster", abstand_cm: 400, breite_cm: 120 }, { neueId })!;
  const waag = bedingungAnlegen(s, { art: "waagrecht", refs: [w[0]!] }, { neueId });
  const mass = massAnlegen(s, { art: "laenge", refs: [w[0]!], wert: 620, treibend: true }, { neueId });
  s = applyOps(s, [...tuer.ops, ...fenster.ops, ...waag.ops, ...mass.ops]);
  const t = linieTeilen(s, w[0]!, vec(310, 15), { neueId })!;
  s = applyOps(s, t.ops);
  assert.equal(s.linien.size, 5);
  assert.deepEqual(linieEnden(s, w[0]!), { a: { x: 0, y: 0 }, b: { x: 310, y: 0 } });
  assert.deepEqual(linieEnden(s, t.neueLinieId), { a: { x: 310, y: 0 }, b: { x: 620, y: 0 } });
  assert.equal(s.oeffnungen.get(tuer.id)?.data.wandId, w[0]);
  assert.equal(s.oeffnungen.get(fenster.id)?.data.wandId, t.neueLinieId);
  nah(s.oeffnungen.get(fenster.id)?.data.abstand_cm ?? 0, 90);
  // waagrecht gilt jetzt für beide Hälften
  const waagrechte = [...s.bedingungen.values()].filter((b) => b.data.art === "waagrecht").map((b) => b.data.refs[0]);
  assert.deepEqual(waagrechte.sort(), [w[0], t.neueLinieId].sort());
  // Das Längenmaß misst weiter die ganze Strecke.
  assert.deepEqual(s.masse.get(mass.id)?.data.refs, [p[0], p[1]]);
  assert.equal(s.masse.get(mass.id)?.data.art, "abstand");
  assert.equal(linieTeilen(s, w[0]!, 0), undefined);
});

test("Löschen: Linie nimmt Bedingungen, Maße, Öffnungen und verwaiste Punkte mit", () => {
  const { s: s0, p, w, neueId } = rechteck();
  let s = s0;
  const stummel = linieAnlegen(s, { a: { id: p[0]! }, b: vec(-200, -100), art: "wand" }, { neueId });
  s = applyOps(s, stummel.ops);
  const tuer = oeffnungSetzen(s, { wandId: stummel.linieId, art: "tuer", abstand_cm: 10, breite_cm: 80 }, { neueId })!;
  const par = bedingungAnlegen(s, { art: "parallel", refs: [stummel.linieId, w[1]!] }, { neueId });
  const fest = bedingungAnlegen(s, { art: "fest", refs: [stummel.bId] }, { neueId });
  const mass = massAnlegen(s, { art: "laenge", refs: [stummel.linieId], wert: 200, treibend: true }, { neueId });
  const bleibt = bedingungAnlegen(s, { art: "waagrecht", refs: [w[0]!] }, { neueId });
  const moebel = objektSetzen(s, { art: "moebel", name: "Testmöbel", x: 100, y: 100, breite_cm: 240, tiefe_cm: 95, winkel_grad: 30, bezugWandId: stummel.linieId }, { neueId });
  s = applyOps(s, [...tuer.ops, ...par.ops, ...fest.ops, ...mass.ops, ...bleibt.ops, ...moebel.ops]);
  const absolutVorher = objektWinkelAbsolut(s, s.objekte.get(moebel.id)!.data);

  const ops = loeschen(s, [stummel.linieId]);
  const geloescht = ops.filter((o) => o.op === "del").map((o) => o.id).sort();
  assert.deepEqual(geloescht, [stummel.linieId, stummel.bId, tuer.id, par.id, fest.id, mass.id].sort());
  const s2 = applyOps(s, ops);
  assert.ok(s2.punkte.has(p[0]!), "gemeinsamer Punkt bleibt");
  assert.ok(s2.bedingungen.has(bleibt.id));
  // Das Möbel bleibt stehen und behält seine Lage, verliert aber den Bezug.
  const m = s2.objekte.get(moebel.id)!.data;
  assert.equal(m.bezugWandId, undefined);
  nah(m.winkel_grad, absolutVorher);
});

test("Punkt löschen entfernt die Linien daran", () => {
  const { s, p, w } = rechteck();
  const s2 = applyOps(s, loeschen(s, [p[0]!]));
  assert.equal(s2.linien.size, 2);
  assert.ok(!s2.linien.has(w[0]!) && !s2.linien.has(w[3]!));
  assert.equal(s2.punkte.size, 3);
});

test("Öffnung setzen und verschieben: bleibt auf der Wand", () => {
  const { s: s0, w, neueId } = rechteck();
  let s = s0;
  const t = oeffnungSetzen(s, { wandId: w[0]!, art: "tuer", bei: vec(90, 33), breite_cm: 90 }, { neueId })!;
  s = applyOps(s, t.ops);
  nah(s.oeffnungen.get(t.id)!.data.abstand_cm, 45);
  assert.equal(s.oeffnungen.get(t.id)!.data.aufschlag, 1);
  // Über das Wandende hinaus gezogen: bleibt an der Wand.
  s = applyOps(s, oeffnungVerschieben(s, t.id, { bei: vec(900, -50) }));
  nah(s.oeffnungen.get(t.id)!.data.abstand_cm, 530);
  s = applyOps(s, oeffnungVerschieben(s, t.id, { abstand_cm: -30 }));
  nah(s.oeffnungen.get(t.id)!.data.abstand_cm, 0);
  // Auf eine andere Wand ziehen.
  s = applyOps(s, oeffnungVerschieben(s, t.id, { wandId: w[1]!, bei: vec(640, 260) }));
  assert.equal(s.oeffnungen.get(t.id)!.data.wandId, w[1]);
  nah(s.oeffnungen.get(t.id)!.data.abstand_cm, 215);
  // Nicht auf Hilfslinien.
  const h = linieAnlegen(s, { a: vec(0, 0), b: vec(100, 100), art: "hilfslinie" }, { neueId });
  s = applyOps(s, h.ops);
  assert.equal(oeffnungSetzen(s, { wandId: h.linieId, art: "tuer", abstand_cm: 0, breite_cm: 50 }, { neueId }), undefined);
});

test("Tür bleibt 45 cm von der Ecke, wenn die Raumbreite sich ändert (Datenmodell abstand_cm)", () => {
  const { s: s0, p, w, neueId } = rechteck();
  let s = s0;
  const t = oeffnungSetzen(s, { wandId: w[0]!, art: "tuer", abstand_cm: 45, breite_cm: 90 }, { neueId })!;
  s = applyOps(s, t.ops);
  const vorher = oeffnungenGeometrie(s).get(t.id)!;
  // Raum von 620 auf 700 verbreitern: die beiden rechten Punkte wandern.
  s = applyOps(s, [...punktVerschieben(s, p[1]!, 700, 0), ...punktVerschieben(s, p[2]!, 700, 520)]);
  const nachher = oeffnungenGeometrie(s).get(t.id)!;
  nah(nachher.start.x, 45);
  nah(nachher.ende.x, 135);
  assert.deepEqual(nachher.start, vorher.start);
  // Wird der Wandanfang verschoben, wandert die Tür mit: weiter 45 cm von dieser Ecke.
  s = applyOps(s, [...punktVerschieben(s, p[0]!, -80, 0), ...punktVerschieben(s, p[3]!, -80, 520)]);
  nah(oeffnungenGeometrie(s).get(t.id)!.start.x, -35);
});

test("Objekt mit Winkel 30° relativ zu einer Wand dreht mit der Wand", () => {
  const { s: s0, p, w, neueId } = rechteck();
  let s = s0;
  const o = objektSetzen(s, { art: "moebel", name: "Testmöbel", x: 300, y: 250, breite_cm: 240, tiefe_cm: 95, winkel_grad: 30, bezugWandId: w[0]! }, { neueId });
  s = applyOps(s, o.ops);
  nah(objektWinkelAbsolut(s, s.objekte.get(o.id)!.data), 30);
  let poly = objektPolygon(s, s.objekte.get(o.id)!.data);
  nah(richtungGrad(sub(poly[1]!, poly[0]!)), 30);
  // Die Wand wird schräg (Ende 620 → nach unten auf y = 620·tan(10°)): das Möbel dreht um dieselben 10° mit.
  s = applyOps(s, punktVerschieben(s, p[1]!, 620, 620 * Math.tan((10 * Math.PI) / 180)));
  nah(objektWinkelAbsolut(s, s.objekte.get(o.id)!.data), 40);
  poly = objektPolygon(s, s.objekte.get(o.id)!.data);
  nah(richtungGrad(sub(poly[1]!, poly[0]!)), 40);
  // Auf 45° zur Wand ändern; Drehen in 15°-Schritten rastet.
  s = applyOps(s, objektDrehen(s, o.id, 45));
  nah(objektWinkelAbsolut(s, s.objekte.get(o.id)!.data), 55);
  s = applyOps(s, objektDrehen(s, o.id, 52, 15));
  assert.equal(s.objekte.get(o.id)!.data.winkel_grad, 45);
  // Bezug lösen: Lage bleibt, Winkel wird absolut.
  s = applyOps(s, objektBezugSetzen(s, o.id, undefined));
  nah(s.objekte.get(o.id)!.data.winkel_grad, 55);
  assert.equal(s.objekte.get(o.id)!.data.bezugWandId, undefined);
  // Bezug auf die rechte Wand (zeigt nach unten = 90°): gespeicherter Winkel 55 − 90.
  s = applyOps(s, punktVerschieben(s, p[1]!, 620, 0));
  s = applyOps(s, objektBezugSetzen(s, o.id, w[1]!));
  nah(s.objekte.get(o.id)!.data.winkel_grad, -35);
  nah(objektWinkelAbsolut(s, s.objekte.get(o.id)!.data), 55);
});

// ---------------------------------------------------------------- Verlauf

/** Kleiner Element-Speicher, wie ihn die Oberfläche führt. */
function speicher(s: Sketch): { zustand: Zustand; wende: (ops: ElementOp[]) => void; skizze: () => Sketch } {
  let akt = s;
  return {
    zustand: (id) => toElements(akt).find((e) => e.id === id),
    wende: (ops) => {
      akt = applyOps(akt, ops);
    },
    skizze: () => akt,
  };
}

test("Verlauf: undo und redo über mehrere Schritte", () => {
  const { s, p, w, neueId } = rechteck();
  const sp = speicher(s);
  const v = new Verlauf();
  assert.equal(v.kannUndo, false);
  sp.wende(v.ausfuehren(sp.zustand, punktVerschieben(sp.skizze(), p[2]!, 700, 600), "Punkt verschieben"));
  const tuer = oeffnungSetzen(sp.skizze(), { wandId: w[0]!, art: "tuer", abstand_cm: 45, breite_cm: 90 }, { neueId })!;
  sp.wende(v.ausfuehren(sp.zustand, tuer.ops, "Tür setzen"));
  sp.wende(v.ausfuehren(sp.zustand, loeschen(sp.skizze(), [w[0]!]), "Wand löschen"));
  assert.equal(sp.skizze().linien.size, 3);
  assert.equal(sp.skizze().oeffnungen.size, 0);
  assert.equal(v.undoName, "Wand löschen");

  sp.wende(v.undo(sp.zustand));
  assert.equal(sp.skizze().linien.size, 4);
  assert.equal(sp.skizze().oeffnungen.get(tuer.id)?.data.abstand_cm, 45);
  sp.wende(v.undo(sp.zustand));
  assert.equal(sp.skizze().oeffnungen.size, 0);
  sp.wende(v.undo(sp.zustand));
  assert.equal(sp.skizze().punkte.get(p[2]!)?.data.x, 620);
  assert.equal(v.kannUndo, false);
  assert.deepEqual(v.undo(sp.zustand), []);

  sp.wende(v.redo(sp.zustand));
  assert.equal(sp.skizze().punkte.get(p[2]!)?.data.x, 700);
  sp.wende(v.redo(sp.zustand));
  sp.wende(v.redo(sp.zustand));
  assert.equal(sp.skizze().linien.size, 3);
  assert.equal(v.kannRedo, false);
  // Eine neue Änderung verwirft den Wiederholen-Stapel.
  sp.wende(v.undo(sp.zustand));
  sp.wende(v.ausfuehren(sp.zustand, punktVerschieben(sp.skizze(), p[3]!, -10, 520)));
  assert.equal(v.kannRedo, false);
});

test("Verlauf mit mehreren Nutzern: fremd Gelöschtes wird übersprungen", () => {
  const { s, p, w, neueId } = rechteck();
  const sp = speicher(s);
  const ich = new Verlauf();
  // Ich verschiebe einen Punkt und setze eine Tür.
  sp.wende(ich.ausfuehren(sp.zustand, punktVerschieben(sp.skizze(), p[2]!, 700, 600)));
  const tuer = oeffnungSetzen(sp.skizze(), { wandId: w[1]!, art: "tuer", abstand_cm: 45, breite_cm: 90 }, { neueId })!;
  sp.wende(ich.ausfuehren(sp.zustand, tuer.ops));
  // Jemand anderes löscht inzwischen die Wand samt Tür und den Punkt p2 (nicht über meinen Verlauf).
  sp.wende(loeschen(sp.skizze(), [p[2]!]));
  assert.equal(sp.skizze().oeffnungen.size, 0);
  // Mein Undo der Tür: sie ist schon weg → nichts zu senden, kein Fehler.
  assert.deepEqual(ich.undo(sp.zustand), []);
  // Mein Undo der Verschiebung: der Punkt wurde gelöscht → wird nicht wiederbelebt.
  assert.deepEqual(ich.undo(sp.zustand), []);
  // Redo der Verschiebung: Punkt fehlt weiterhin → übersprungen.
  assert.deepEqual(ich.redo(sp.zustand), []);
});

test("Verlauf: Wiederherstellen ohne gültige Verweise wird ausgelassen", () => {
  const { s, p, w } = rechteck();
  const sp = speicher(s);
  const ich = new Verlauf();
  // Ich lösche nur die obere Wand (ihre Punkte bleiben, sie hängen an anderen Wänden).
  sp.wende(ich.ausfuehren(sp.zustand, loeschen(sp.skizze(), [w[0]!])));
  // Jemand anderes löscht den Punkt p0 (und damit die linke Wand).
  sp.wende(loeschen(sp.skizze(), [p[0]!]));
  // Undo würde eine Wand wiederherstellen, deren Anfangspunkt fehlt → ausgelassen.
  assert.deepEqual(ich.undo(sp.zustand), []);
});

import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createSolver, MAX_PUNKTE } from "./solver.ts";
import type { Solver } from "./solver.ts";
import {
  applyOps,
  bedingungAnlegen,
  fromElements,
  linieAnlegen,
  linieEnden,
  linieLaenge,
  massAendern,
  massAnlegen,
  objektPolygon,
  objektSetzen,
  objektWinkelAbsolut,
  oeffnungSetzen,
  punktAnlegen,
  punktLage,
  wandKetteAnlegen,
} from "./sketch.ts";
import type { Sketch } from "./sketch.ts";
import { benenne, massIstwert } from "./constraints.ts";
import { erkenneRaeume } from "./rooms.ts";
import { oeffnungenGeometrie } from "./walls.ts";
import { abstand, richtungGrad, sub, vec, winkelZwischen } from "./geometry.ts";
import type { ElementOp } from "../element.ts";

const nah = (a: number, b: number, tol = 1e-3): void => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

let solver: Solver;
before(async () => {
  solver = await createSolver();
});

interface Bau {
  s: Sketch;
  neueId: () => string;
  /** Ops anwenden und merken. */
  wende: (ops: ElementOp[]) => void;
}

function bau(): Bau {
  let n = 0;
  const b: Bau = {
    s: fromElements([], "g1"),
    neueId: () => `e${++n}`,
    wende: (ops) => {
      b.s = applyOps(b.s, ops);
    },
  };
  return b;
}

/** Schief gezeichnetes Viereck mit waagrecht/senkrecht und zwei treibenden Maßen (Breite oben, Höhe rechts). */
function schiefesViereck(breite = 620, hoehe = 520): Bau & { p: string[]; w: string[]; mBreite: string; mHoehe: string } {
  const b = bau();
  const k = wandKetteAnlegen(b.s, [vec(3, 7), vec(600, 30), vec(640, 500), vec(-20, 540)], { seite: -1 }, { schliessen: true, neueId: b.neueId });
  b.wende(k.ops);
  const arten = ["waagrecht", "senkrecht", "waagrecht", "senkrecht"] as const;
  k.linieIds.forEach((id, i) => b.wende(bedingungAnlegen(b.s, { art: arten[i]!, refs: [id], auto: true }, { neueId: b.neueId }).ops));
  const mB = massAnlegen(b.s, { art: "laenge", refs: [k.linieIds[0]!], wert: breite, treibend: true }, { neueId: b.neueId });
  const mH = massAnlegen(b.s, { art: "laenge", refs: [k.linieIds[1]!], wert: hoehe, treibend: true }, { neueId: b.neueId });
  b.wende([...mB.ops, ...mH.ops]);
  return Object.assign(b, { p: k.punktIds, w: k.linieIds, mBreite: mB.id, mHoehe: mH.id });
}

test("schiefes Viereck wird mit waagrecht/senkrecht und zwei Maßen zum Rechteck 620 × 520", () => {
  const v = schiefesViereck();
  const r = solver.loese(v.s);
  assert.equal(r.status, "unterbestimmt"); // nur die Lage ist noch frei
  assert.equal(r.freiheitsgrade, 2);
  assert.equal(r.angewendet, true);
  assert.equal(r.ops.length, 4);
  assert.ok(r.ops.every((o) => o.op === "put" && o.type === "punkt"));
  // loese() verändert die Skizze nicht.
  assert.equal(v.s.punkte.get(v.p[0]!)!.data.x, 3);
  v.wende(r.ops);
  nah(linieLaenge(v.s, v.w[0]!)!, 620);
  nah(linieLaenge(v.s, v.w[1]!)!, 520);
  nah(linieLaenge(v.s, v.w[2]!)!, 620);
  nah(linieLaenge(v.s, v.w[3]!)!, 520);
  const oben = linieEnden(v.s, v.w[0]!)!;
  nah(oben.a.y, oben.b.y);
  const raeume = erkenneRaeume(v.s);
  assert.equal(raeume.length, 1);
  nah(raeume[0]!.flaeche_m2, 32.24, 1e-4);
  // Die Skizze bleibt in der Nähe ihrer gezeichneten Lage.
  assert.ok(abstand(oben.a, vec(3, 7)) < 40, `Ecke gewandert nach ${oben.a.x}/${oben.a.y}`);
  // Ein zweiter Lauf ändert nichts mehr.
  assert.equal(solver.loese(v.s).ops.length, 0);
});

test("Maß ändern zieht nach; die Tür bleibt 45 cm von der Ecke", () => {
  const v = schiefesViereck();
  v.wende(solver.loese(v.s).ops);
  const tuer = oeffnungSetzen(v.s, { wandId: v.w[0]!, art: "tuer", abstand_cm: 45, breite_cm: 90 }, { neueId: v.neueId })!;
  v.wende(tuer.ops);

  const aenderung = massAendern(v.s, v.mBreite, { wert: 700 });
  const vorlaeufig = applyOps(v.s, aenderung);
  const r = solver.loese(vorlaeufig);
  assert.equal(r.angewendet, true);
  v.wende([...aenderung, ...r.ops]);
  nah(linieLaenge(v.s, v.w[0]!)!, 700);
  nah(linieLaenge(v.s, v.w[2]!)!, 700); // die gegenüberliegende Wand zieht nach
  nah(linieLaenge(v.s, v.w[1]!)!, 520);
  nah(erkenneRaeume(v.s)[0]!.flaeche_m2, 36.4, 1e-4);

  const ecke = punktLage(v.s, v.p[0]!)!;
  const g = oeffnungenGeometrie(v.s).get(tuer.id)!;
  nah(abstand(g.start, ecke), 45);
  nah(abstand(g.ende, ecke), 135);
  assert.equal(v.s.oeffnungen.get(tuer.id)!.data.abstand_cm, 45);
});

test("widersprüchliches Maß wird erkannt, benannt und nichts verändert", () => {
  const v = schiefesViereck();
  v.wende(solver.loese(v.s).ops);
  // Die untere Wand soll 700 lang sein, obwohl die obere mit 620 festliegt.
  const m3 = massAnlegen(v.s, { art: "laenge", refs: [v.w[2]!], wert: 700, treibend: true }, { neueId: v.neueId });
  const vorlaeufig = applyOps(v.s, m3.ops);
  const r = solver.loese(vorlaeufig);
  assert.equal(r.status, "widerspruechlich");
  assert.equal(r.angewendet, false);
  assert.deepEqual(r.ops, []);
  assert.ok(r.konflikt.includes(m3.id), "das neue Maß ist beteiligt");
  assert.ok(r.konflikt.includes(v.mBreite), "das vorhandene Maß ist beteiligt");
  assert.ok(!r.konflikt.includes(v.mHoehe), "das Höhenmaß ist nicht beteiligt");
  // Klartext
  assert.match(benenne(vorlaeufig, m3.id), /^Maß Länge 700 cm an Wand \(620 cm\)$/);
  // Mit Einheit aus den Einstellungen (hier Meter): Längen umgerechnet, Text sonst gleich.
  assert.equal(benenne(vorlaeufig, m3.id, (cm) => `${String(cm / 100).replace(".", ",")} m`), "Maß Länge 7 m an Wand (6,2 m)");
  assert.match(r.meldung, /Widerspruch zwischen: .*Maß Länge 700 cm/);
  assert.match(r.meldung, /Nichts wurde verändert/);
  // Die gemeldeten Punktlagen sind die alten.
  for (const [id, lage] of r.punkte) assert.deepEqual(lage, punktLage(vorlaeufig, id));
});

test("überzählige, aber verträgliche Bedingung: überbestimmt, wird benannt", () => {
  const v = schiefesViereck();
  v.wende(solver.loese(v.s).ops);
  const doppelt = bedingungAnlegen(v.s, { art: "rechtwinklig", refs: [v.w[0]!, v.w[1]!] }, { neueId: v.neueId });
  const r = solver.loese(applyOps(v.s, doppelt.ops));
  assert.equal(r.status, "ueberbestimmt");
  assert.equal(r.angewendet, true);
  assert.equal(r.redundant.length, 1);
  assert.match(r.meldung, /Überbestimmt/);
});

test("fest: vollständig bestimmt; Widerspruch gegen feste Punkte wird erkannt", () => {
  const v = schiefesViereck();
  v.wende(solver.loese(v.s).ops);
  v.wende(bedingungAnlegen(v.s, { art: "fest", refs: [v.p[0]!] }, { neueId: v.neueId }).ops);
  const r = solver.loese(v.s);
  assert.equal(r.status, "geloest");
  assert.equal(r.freiheitsgrade, 0);
  assert.equal(r.ops.length, 0);
  // Zweiter fester Punkt mit unpassendem Abstand
  const b = bau();
  const l = linieAnlegen(b.s, { a: vec(0, 0), b: vec(100, 0), art: "hilfslinie" }, { neueId: b.neueId });
  b.wende(l.ops);
  b.wende(bedingungAnlegen(b.s, { art: "fest", refs: [l.linieId] }, { neueId: b.neueId }).ops);
  const m = massAnlegen(b.s, { art: "laenge", refs: [l.linieId], wert: 620, treibend: true }, { neueId: b.neueId });
  b.wende(m.ops);
  const r2 = solver.loese(b.s);
  assert.equal(r2.angewendet, false);
  assert.equal(r2.status, "widerspruechlich");
  assert.ok(r2.konflikt.includes(m.id));
});

test("Ziehen: der gezogene Punkt folgt dem Cursor, der Rest folgt den Bedingungen", () => {
  // Rechteck nur mit waagrecht/senkrecht, ohne Maße: Ecke ziehen verändert Breite und Höhe.
  const b = bau();
  const k = wandKetteAnlegen(b.s, [vec(0, 0), vec(620, 0), vec(620, 520), vec(0, 520)], undefined, { schliessen: true, neueId: b.neueId });
  b.wende(k.ops);
  const arten = ["waagrecht", "senkrecht", "waagrecht", "senkrecht"] as const;
  k.linieIds.forEach((id, i) => b.wende(bedingungAnlegen(b.s, { art: arten[i]!, refs: [id] }, { neueId: b.neueId }).ops));
  const r = solver.loese(b.s, { ziehen: [{ punktId: k.punktIds[2]!, x: 700, y: 600 }] });
  assert.equal(r.angewendet, true);
  assert.deepEqual(r.punkte.get(k.punktIds[2]!), { x: 700, y: 600 });
  assert.deepEqual(r.punkte.get(k.punktIds[1]!), { x: 700, y: 0 });
  assert.deepEqual(r.punkte.get(k.punktIds[3]!), { x: 0, y: 600 });
  assert.deepEqual(r.punkte.get(k.punktIds[0]!), { x: 0, y: 0 });
  assert.equal(r.freiheitsgrade, 4);

  // Mit Maßen ist die Form starr: Ziehen verschiebt das ganze Rechteck.
  const v = schiefesViereck();
  v.wende(solver.loese(v.s).ops);
  const start = punktLage(v.s, v.p[2]!)!;
  const z = solver.loese(v.s, { ziehen: [{ punktId: v.p[2]!, x: start.x + 80, y: start.y + 50 }] });
  assert.equal(z.angewendet, true);
  v.wende(z.ops);
  nah(punktLage(v.s, v.p[2]!)!.x, start.x + 80);
  nah(punktLage(v.s, v.p[2]!)!.y, start.y + 50);
  nah(linieLaenge(v.s, v.w[0]!)!, 620);
  nah(linieLaenge(v.s, v.w[1]!)!, 520);

  // Ein fester Punkt lässt sich nicht wegziehen.
  v.wende(bedingungAnlegen(v.s, { art: "fest", refs: [v.p[0]!] }, { neueId: v.neueId }).ops);
  const f = solver.loese(v.s, { ziehen: [{ punktId: v.p[2]!, x: 0, y: 0 }] });
  assert.equal(f.angewendet, true);
  assert.equal(f.ops.length, 0);

  // Ohne jede Bedingung geht der Punkt direkt zum Cursor.
  const frei = bau();
  const pk = punktAnlegen(frei.s, 10, 10, { neueId: frei.neueId });
  frei.wende(pk.ops);
  const fr = solver.loese(frei.s, { ziehen: [{ punktId: pk.punktId, x: 55, y: 66 }] });
  assert.deepEqual(fr.punkte.get(pk.punktId), { x: 55, y: 66 });
  assert.equal(fr.freiheitsgrade, 2);
});

test("parallel", () => {
  const b = bau();
  const l1 = linieAnlegen(b.s, { a: vec(0, 0), b: vec(300, 100), art: "wand" }, { neueId: b.neueId });
  b.wende(l1.ops);
  const l2 = linieAnlegen(b.s, { a: vec(0, 200), b: vec(300, 260), art: "wand" }, { neueId: b.neueId });
  b.wende(l2.ops);
  b.wende(bedingungAnlegen(b.s, { art: "parallel", refs: [l1.linieId, l2.linieId] }, { neueId: b.neueId }).ops);
  const r = solver.loese(b.s);
  assert.equal(r.angewendet, true);
  b.wende(r.ops);
  const e1 = linieEnden(b.s, l1.linieId)!;
  const e2 = linieEnden(b.s, l2.linieId)!;
  const w = winkelZwischen(sub(e1.b, e1.a), sub(e2.b, e2.a));
  nah(w, 0, 1e-4);
});

test("rechtwinklig und gleich lang", () => {
  const b = bau();
  const k = wandKetteAnlegen(b.s, [vec(0, 0), vec(300, 40), vec(250, 250)], undefined, { neueId: b.neueId });
  b.wende(k.ops);
  b.wende(bedingungAnlegen(b.s, { art: "rechtwinklig", refs: [k.linieIds[0]!, k.linieIds[1]!] }, { neueId: b.neueId }).ops);
  b.wende(bedingungAnlegen(b.s, { art: "gleich_lang", refs: [k.linieIds[0]!, k.linieIds[1]!] }, { neueId: b.neueId }).ops);
  b.wende(massAnlegen(b.s, { art: "laenge", refs: [k.linieIds[0]!], wert: 280, treibend: true }, { neueId: b.neueId }).ops);
  const r = solver.loese(b.s);
  assert.equal(r.angewendet, true);
  b.wende(r.ops);
  nah(linieLaenge(b.s, k.linieIds[0]!)!, 280);
  nah(linieLaenge(b.s, k.linieIds[1]!)!, 280);
  const e1 = linieEnden(b.s, k.linieIds[0]!)!;
  const e2 = linieEnden(b.s, k.linieIds[1]!)!;
  nah(Math.abs(winkelZwischen(sub(e1.b, e1.a), sub(e2.b, e2.a))), 90, 1e-4);
});

test("Punkt auf Linie (T-Stoß) und deckungsgleich", () => {
  const b = bau();
  const durch = linieAnlegen(b.s, { a: vec(0, 0), b: vec(600, 0), art: "wand" }, { neueId: b.neueId });
  b.wende(durch.ops);
  const stiel = linieAnlegen(b.s, { a: vec(300, 12), b: vec(300, 300), art: "wand" }, { neueId: b.neueId });
  b.wende(stiel.ops);
  const lose = punktAnlegen(b.s, 310, 290, { neueId: b.neueId });
  b.wende(lose.ops);
  b.wende(bedingungAnlegen(b.s, { art: "fest", refs: [durch.linieId] }, { neueId: b.neueId }).ops);
  b.wende(bedingungAnlegen(b.s, { art: "punkt_auf_linie", refs: [stiel.aId, durch.linieId], auto: true }, { neueId: b.neueId }).ops);
  b.wende(bedingungAnlegen(b.s, { art: "deckungsgleich", refs: [lose.punktId, stiel.bId] }, { neueId: b.neueId }).ops);
  const r = solver.loese(b.s);
  assert.equal(r.angewendet, true);
  b.wende(r.ops);
  nah(punktLage(b.s, stiel.aId)!.y, 0);
  nah(abstand(punktLage(b.s, lose.punktId)!, punktLage(b.s, stiel.bId)!), 0);
  // Der T-Stoß ohne gemeinsamen Punkt teilt danach einen Raum (zusammen mit rooms.ts geprüft dort).
  assert.deepEqual(linieEnden(b.s, durch.linieId), { a: { x: 0, y: 0 }, b: { x: 600, y: 0 } });
});

test("mittig: Fenstermitte (Hilfspunkt) liegt in der Wandmitte", () => {
  const b = bau();
  const wand = linieAnlegen(b.s, { a: vec(0, 0), b: vec(400, 60), art: "wand" }, { neueId: b.neueId });
  b.wende(wand.ops);
  const p = punktAnlegen(b.s, 150, 80, { neueId: b.neueId });
  b.wende(p.ops);
  b.wende(bedingungAnlegen(b.s, { art: "fest", refs: [wand.linieId] }, { neueId: b.neueId }).ops);
  b.wende(bedingungAnlegen(b.s, { art: "mittig", refs: [p.punktId, wand.linieId] }, { neueId: b.neueId }).ops);
  const r = solver.loese(b.s);
  assert.equal(r.status, "geloest");
  b.wende(r.ops);
  nah(punktLage(b.s, p.punktId)!.x, 200);
  nah(punktLage(b.s, p.punktId)!.y, 30);
});

test("symmetrisch: zwei Punkte spiegelbildlich zu einer Hilfslinie", () => {
  const b = bau();
  const achse = linieAnlegen(b.s, { a: vec(300, 0), b: vec(300, 500), art: "hilfslinie" }, { neueId: b.neueId });
  b.wende(achse.ops);
  const links = punktAnlegen(b.s, 120, 200, { neueId: b.neueId });
  b.wende(links.ops);
  const rechts = punktAnlegen(b.s, 430, 260, { neueId: b.neueId });
  b.wende(rechts.ops);
  b.wende(bedingungAnlegen(b.s, { art: "fest", refs: [achse.linieId] }, { neueId: b.neueId }).ops);
  b.wende(bedingungAnlegen(b.s, { art: "fest", refs: [links.punktId] }, { neueId: b.neueId }).ops);
  b.wende(bedingungAnlegen(b.s, { art: "symmetrisch", refs: [links.punktId, rechts.punktId, achse.linieId] }, { neueId: b.neueId }).ops);
  const r = solver.loese(b.s);
  assert.equal(r.status, "geloest");
  b.wende(r.ops);
  nah(punktLage(b.s, rechts.punktId)!.x, 480);
  nah(punktLage(b.s, rechts.punktId)!.y, 200);
});

test("Maße: Abstand Punkt–Punkt, Punkt–Linie, Linie–Linie und Winkel", () => {
  const b = bau();
  const basis = linieAnlegen(b.s, { a: vec(0, 0), b: vec(500, 0), art: "wand" }, { neueId: b.neueId });
  b.wende(basis.ops);
  b.wende(bedingungAnlegen(b.s, { art: "fest", refs: [basis.linieId] }, { neueId: b.neueId }).ops);
  // Punkt–Linie: Punkt 45 cm unter der Wand
  const p = punktAnlegen(b.s, 200, 70, { neueId: b.neueId });
  b.wende(p.ops);
  const mPL = massAnlegen(b.s, { art: "abstand", refs: [p.punktId, basis.linieId], wert: 45, treibend: true }, { neueId: b.neueId });
  b.wende(mPL.ops);
  // Punkt–Punkt: 120 cm vom Wandanfang
  const mPP = massAnlegen(b.s, { art: "abstand", refs: [p.punktId, basis.aId], wert: 120, treibend: true }, { neueId: b.neueId });
  b.wende(mPP.ops);
  // Schräge Linie ab Wandanfang im Winkel 30° (im Uhrzeigersinn = nach unten), Länge 300
  const schraeg = linieAnlegen(b.s, { a: { id: basis.aId }, b: vec(280, 120), art: "hilfslinie" }, { neueId: b.neueId });
  b.wende(schraeg.ops);
  const mW = massAnlegen(b.s, { art: "winkel", refs: [basis.linieId, schraeg.linieId], wert: 30, treibend: true }, { neueId: b.neueId });
  const mL = massAnlegen(b.s, { art: "laenge", refs: [schraeg.linieId], wert: 300, treibend: true }, { neueId: b.neueId });
  b.wende([...mW.ops, ...mL.ops]);
  // Linie–Linie: zweite Wand parallel im Abstand 250
  const zweite = linieAnlegen(b.s, { a: vec(20, 230), b: vec(480, 260), art: "wand" }, { neueId: b.neueId });
  b.wende(zweite.ops);
  b.wende(bedingungAnlegen(b.s, { art: "parallel", refs: [zweite.linieId, basis.linieId] }, { neueId: b.neueId }).ops);
  const mLL = massAnlegen(b.s, { art: "abstand", refs: [zweite.linieId, basis.linieId], wert: 250, treibend: true }, { neueId: b.neueId });
  b.wende(mLL.ops);
  // Anzeigemaß geht nicht in den Löser
  const anzeige = massAnlegen(b.s, { art: "laenge", refs: [zweite.linieId], wert: 0, treibend: false }, { neueId: b.neueId });
  b.wende(anzeige.ops);

  const r = solver.loese(b.s);
  assert.equal(r.angewendet, true, r.meldung);
  b.wende(r.ops);
  nah(punktLage(b.s, p.punktId)!.y, 45);
  nah(abstand(punktLage(b.s, p.punktId)!, vec(0, 0)), 120);
  const e = linieEnden(b.s, schraeg.linieId)!;
  nah(richtungGrad(sub(e.b, e.a)), 30, 1e-4); // +30° zeigt nach rechts unten
  nah(e.b.x, 300 * Math.cos(Math.PI / 6));
  nah(e.b.y, 150);
  const z = linieEnden(b.s, zweite.linieId)!;
  nah(z.a.y, 250);
  nah(z.b.y, 250);
  for (const m of [mPL, mPP, mW, mL, mLL]) nah(massIstwert(b.s, b.s.masse.get(m.id)!.data)!, b.s.masse.get(m.id)!.data.wert, 1e-3);
  // Das Anzeigemaß liefert den aktuellen Wert, ohne zu treiben.
  nah(massIstwert(b.s, b.s.masse.get(anzeige.id)!.data)!, abstand(z.a, z.b));
});

test("Objekt 30° relativ zu einer Wand folgt, wenn der Löser die Wand dreht", () => {
  const b = bau();
  const basis = linieAnlegen(b.s, { a: vec(0, 0), b: vec(500, 0), art: "wand" }, { neueId: b.neueId });
  b.wende(basis.ops);
  const schraeg = linieAnlegen(b.s, { a: { id: basis.aId }, b: vec(400, 10), art: "wand" }, { neueId: b.neueId });
  b.wende(schraeg.ops);
  b.wende(bedingungAnlegen(b.s, { art: "fest", refs: [basis.linieId] }, { neueId: b.neueId }).ops);
  const o = objektSetzen(b.s, { art: "moebel", name: "Testmöbel", x: 200, y: 200, breite_cm: 240, tiefe_cm: 95, winkel_grad: 30, bezugWandId: schraeg.linieId }, { neueId: b.neueId });
  b.wende(o.ops);
  const m = massAnlegen(b.s, { art: "winkel", refs: [basis.linieId, schraeg.linieId], wert: 15, treibend: true }, { neueId: b.neueId });
  b.wende(m.ops);
  const r = solver.loese(b.s);
  assert.equal(r.angewendet, true, r.meldung);
  b.wende(r.ops);
  // Wand steht auf 15°, das Möbel damit auf 45° absolut – ohne dass am Objekt etwas gespeichert wurde.
  nah(objektWinkelAbsolut(b.s, b.s.objekte.get(o.id)!.data), 45, 1e-4);
  const poly = objektPolygon(b.s, b.s.objekte.get(o.id)!.data);
  nah(richtungGrad(sub(poly[1]!, poly[0]!)), 45, 1e-4);
  nah(abstand(poly[0]!, poly[1]!), 240);
  assert.equal(b.s.objekte.get(o.id)!.data.winkel_grad, 30);
});

test("ungültige Verweise werden übergangen und gemeldet", () => {
  const v = schiefesViereck();
  const kaputt = bedingungAnlegen(v.s, { art: "parallel", refs: [v.w[0]!, "gibtsnicht"] }, { neueId: v.neueId });
  const falsch = massAnlegen(v.s, { art: "winkel", refs: [v.p[0]!, v.p[1]!], wert: 10, treibend: true }, { neueId: v.neueId });
  v.wende([...kaputt.ops, ...falsch.ops]);
  const r = solver.loese(v.s);
  assert.equal(r.angewendet, true);
  assert.deepEqual([...r.ungueltig].sort(), [kaputt.id, falsch.id].sort());
});

test("Obergrenze: zu große Skizze wird als Status gemeldet, nicht als Absturz", () => {
  const b = bau();
  const ops: ElementOp[] = [];
  for (let i = 0; i <= MAX_PUNKTE; i++) ops.push(...punktAnlegen(b.s, i * 10, 0, { neueId: b.neueId }).ops);
  b.wende(ops);
  const ids = [...b.s.punkte.keys()];
  b.wende(bedingungAnlegen(b.s, { art: "waagrecht", refs: [ids[0]!, ids[1]!] }, { neueId: b.neueId }).ops);
  const r = solver.loese(b.s);
  assert.equal(r.status, "zu_gross");
  assert.equal(r.angewendet, false);
  assert.deepEqual(r.ops, []);
});

test("Rechenzeit: Grundriss mit 60 Punkten bleibt weit unter 100 ms", () => {
  // 3 × 20 Punkte als Raster, alle Kanten waagrecht/senkrecht, Maße an der ersten Zeile/Spalte
  const b = bau();
  const ops: ElementOp[] = [];
  const id = (i: number, j: number): string => `p${i}_${j}`;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 20; j++) ops.push({ op: "put", id: id(i, j), type: "punkt", data: { geschossId: "g1", x: j * 300 + ((i * 7) % 5), y: i * 300 + ((j * 3) % 4) } });
  b.wende(ops);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 20; j++) {
      if (j + 1 < 20) {
        const l = linieAnlegen(b.s, { a: { id: id(i, j) }, b: { id: id(i, j + 1) }, art: "wand" }, { neueId: b.neueId });
        b.wende(l.ops);
        b.wende(bedingungAnlegen(b.s, { art: "waagrecht", refs: [l.linieId] }, { neueId: b.neueId }).ops);
        if (i === 0) b.wende(massAnlegen(b.s, { art: "laenge", refs: [l.linieId], wert: 310, treibend: true }, { neueId: b.neueId }).ops);
      }
      if (i + 1 < 3) {
        const l = linieAnlegen(b.s, { a: { id: id(i, j) }, b: { id: id(i + 1, j) }, art: "wand" }, { neueId: b.neueId });
        b.wende(l.ops);
        b.wende(bedingungAnlegen(b.s, { art: "senkrecht", refs: [l.linieId] }, { neueId: b.neueId }).ops);
        if (j === 0) b.wende(massAnlegen(b.s, { art: "laenge", refs: [l.linieId], wert: 290, treibend: true }, { neueId: b.neueId }).ops);
      }
    }
  }
  const r = solver.loese(b.s);
  assert.equal(r.angewendet, true, r.meldung);
  assert.equal(r.freiheitsgrade, 2);
  assert.ok(r.dauer_ms < 100, `Dauer ${r.dauer_ms} ms`);
  b.wende(r.ops);
  assert.equal(erkenneRaeume(b.s).length, 38);
});

test("Ausfall des Lösers (Speichermangel) wird als Status gemeldet; danach ist er wieder bereit", async () => {
  // Eigener Löser mit aufgehobener Obergrenze, damit der Speichermangel wirklich eintritt.
  const ohneGrenze = await createSolver({ maxPunkte: 100000, maxBedingungen: 100000 });
  const b = bau();
  const ops: ElementOp[] = [];
  for (let i = 0; i < 700; i++) ops.push({ op: "put", id: `p${i}`, type: "punkt", data: { geschossId: "g1", x: i * 100 + 3, y: (i % 2) * 100 + 5 } });
  for (let i = 0; i < 699; i++) ops.push({ op: "put", id: `m${i}`, type: "mass", data: { geschossId: "g1", art: "abstand", refs: [`p${i}`, `p${i + 1}`], wert: 150, treibend: true } });
  b.wende(ops);
  const r = ohneGrenze.loese(b.s);
  assert.equal(r.status, "fehler");
  assert.equal(r.angewendet, false);
  assert.deepEqual(r.ops, []);
  await ohneGrenze.bereit();
  const klein = schiefesViereck();
  assert.equal(ohneGrenze.loese(klein.s).angewendet, true);
});

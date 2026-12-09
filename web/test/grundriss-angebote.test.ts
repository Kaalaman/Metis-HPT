import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOps, bedingungAnlegen, fromElements, massAnlegen, objektSetzen, wandKetteAnlegen, type Sketch } from "../../shared/sketch/index.ts";
import { bedingungsAngebote, massAngebote, teileAuswahl } from "../src/views/grundriss/angebote.ts";
import { massBild, massStrecke, standardVersatz, versatzAus } from "../src/views/grundriss/masslage.ts";

/** L-förmige Kette: p1 (0,0) → p2 (400,0) → p3 (400,300); Linien l1, l2. Dazu ein Möbel. */
function skizze(): { s: Sketch; p: string[]; l: string[]; objekt: string } {
  let n = 0;
  const neueId = () => "e" + ++n;
  let s = fromElements([], "g1");
  const kette = wandKetteAnlegen(s, [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }], { seite: -1 }, { neueId });
  s = applyOps(s, kette.ops);
  const o = objektSetzen(s, { art: "moebel", name: "Testmöbel", x: 100, y: 100, breite_cm: 50, tiefe_cm: 50, winkel_grad: 0 }, { neueId });
  s = applyOps(s, o.ops);
  return { s, p: kette.punktIds, l: kette.linieIds, objekt: o.id };
}

const arten = (a: { art: string }[]): string[] => a.map((x) => x.art);

test("Auswahl wird in Punkte und Linien geteilt", () => {
  const { s, p, l, objekt } = skizze();
  assert.deepEqual(teileAuswahl(s, [l[0]!, p[1]!, objekt, l[1]!]), { punkte: [p[1]], linien: [l[0], l[1]], andere: 1 });
});

test("Eine Linie: waagrecht, senkrecht, fest und das Längenmaß", () => {
  const { s, l } = skizze();
  assert.deepEqual(arten(bedingungsAngebote(s, [l[0]!])), ["waagrecht", "senkrecht", "fest"]);
  const m = massAngebote(s, [l[0]!]);
  assert.deepEqual(arten(m), ["laenge"]);
  assert.equal(m[0]!.wert, 400);
});

test("Zwei Linien: parallel, rechtwinklig, gleich lang; Maße Abstand und Winkel", () => {
  const { s, l } = skizze();
  const b = bedingungsAngebote(s, [l[0]!, l[1]!]);
  assert.deepEqual(arten(b), ["parallel", "rechtwinklig", "gleich_lang"]);
  assert.deepEqual(b[0]!.refs, [l[0], l[1]]);
  const m = massAngebote(s, [l[0]!, l[1]!]);
  assert.deepEqual(arten(m), ["abstand", "winkel"]);
  assert.equal(m[1]!.wert, 90, "von rechts nach unten: +90° im Uhrzeigersinn");
});

test("Ein Punkt: fest. Zwei Punkte: deckungsgleich, waagrecht, senkrecht und Abstand", () => {
  const { s, p } = skizze();
  assert.deepEqual(arten(bedingungsAngebote(s, [p[0]!])), ["fest"]);
  assert.deepEqual(massAngebote(s, [p[0]!]), []);
  assert.deepEqual(arten(bedingungsAngebote(s, [p[0]!, p[2]!])), ["deckungsgleich", "waagrecht", "senkrecht"]);
  assert.equal(massAngebote(s, [p[0]!, p[2]!])[0]!.wert, 500);
});

test("Punkt + Linie: Punkt auf Linie, mittig – unabhängig von der Reihenfolge der Auswahl", () => {
  const { s, p, l } = skizze();
  for (const ids of [[p[0]!, l[1]!], [l[1]!, p[0]!]]) {
    const b = bedingungsAngebote(s, ids);
    assert.deepEqual(arten(b), ["punkt_auf_linie", "mittig"]);
    assert.deepEqual(b[0]!.refs, [p[0], l[1]], "Punkt zuerst, wie der Kern es verlangt");
    assert.equal(massAngebote(s, ids)[0]!.wert, 400);
  }
});

test("Zwei Punkte + Linie: symmetrisch mit der Linie als Achse", () => {
  const { s, p, l } = skizze();
  const b = bedingungsAngebote(s, [l[1]!, p[0]!, p[1]!]);
  assert.deepEqual(arten(b), ["symmetrisch"]);
  assert.deepEqual(b[0]!.refs, [p[0], p[1], l[1]]);
});

test("Andere Kombinationen und fremde Teile in der Auswahl: kein Angebot", () => {
  const { s, p, l, objekt } = skizze();
  assert.deepEqual(bedingungsAngebote(s, [p[0]!, p[1]!, p[2]!]), []);
  assert.deepEqual(bedingungsAngebote(s, [l[0]!, objekt]), []);
  assert.deepEqual(massAngebote(s, [l[0]!, objekt]), []);
  assert.deepEqual(bedingungsAngebote(s, []), []);
});

test("Schon gesetzte Bedingungen werden erkannt, auch bei vertauschten Verweisen", () => {
  const { s, l } = skizze();
  const b = bedingungAnlegen(s, { art: "rechtwinklig", refs: [l[1]!, l[0]!] }, { neueId: () => "b1" });
  const s2 = applyOps(s, b.ops);
  const angebote = bedingungsAngebote(s2, [l[0]!, l[1]!]);
  assert.equal(angebote.find((a) => a.art === "rechtwinklig")!.vorhandenId, "b1");
  assert.equal(angebote.find((a) => a.art === "parallel")!.vorhandenId, undefined);
});

// ---------------------------------------------------------------- Lage der Maßlinie

test("Längenmaß an einer Wand: die Maßlinie liegt zur Raumseite, parallel zur Wand", () => {
  const { s, l } = skizze();
  const m = massAnlegen(s, { art: "laenge", refs: [l[0]!], wert: 400, treibend: true }, { neueId: () => "m1" });
  const s2 = applyOps(s, m.ops);
  const data = s2.masse.get("m1")!.data;
  // Wand von links nach rechts mit seite -1: Körper oben (y < 0), Raum unten.
  assert.equal(standardVersatz(s2, data), 30);
  const bild = massBild(s2, data);
  assert.ok(bild && bild.form === "strecke");
  assert.deepEqual(bild.la, { x: 0, y: 30 });
  assert.deepEqual(bild.lb, { x: 400, y: 30 });
  assert.deepEqual(bild.text, { x: 200, y: 30 });
  assert.equal(bild.textWinkel, 0);
});

test("Versatz aus der Cursorlage, mit Vorzeichen; gespeicherter Versatz gilt", () => {
  const { s, l } = skizze();
  const m = massAnlegen(s, { art: "laenge", refs: [l[0]!], wert: 400, treibend: true, versatz: -55 }, { neueId: () => "m1" });
  const s2 = applyOps(s, m.ops);
  const data = s2.masse.get("m1")!.data;
  assert.equal(versatzAus(s2, data, { x: 123, y: -70 }), -70);
  assert.equal(versatzAus(s2, data, { x: 123, y: 45 }), 45);
  const bild = massBild(s2, data);
  assert.ok(bild && bild.form === "strecke");
  assert.equal(bild.la.y, -55);
});

test("Abstand Punkt–Linie misst zum Fußpunkt; der Text einer senkrechten Strecke steht nicht auf dem Kopf", () => {
  const { s, p, l } = skizze();
  const m = massAnlegen(s, { art: "abstand", refs: [p[0]!, l[1]!], wert: 400, treibend: false }, { neueId: () => "m1" });
  const s2 = applyOps(s, m.ops);
  assert.deepEqual(massStrecke(s2, s2.masse.get("m1")!.data), { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } });
  const senkrecht = massAnlegen(s, { art: "laenge", refs: [l[1]!], wert: 300, treibend: true }, { neueId: () => "m2" });
  const bild = massBild(applyOps(s, senkrecht.ops), applyOps(s, senkrecht.ops).masse.get("m2")!.data);
  assert.ok(bild && bild.form === "strecke");
  assert.equal(bild.textWinkel, 90);
});

test("Winkelmaß: Bogen um den Schnittpunkt, von der ersten zur zweiten Linie", () => {
  const { s, l } = skizze();
  const m = massAnlegen(s, { art: "winkel", refs: [l[0]!, l[1]!], wert: 90, treibend: true }, { neueId: () => "m1" });
  const s2 = applyOps(s, m.ops);
  const bild = massBild(s2, s2.masse.get("m1")!.data);
  assert.ok(bild && bild.form === "bogen");
  assert.deepEqual(bild.mitte, { x: 400, y: 0 });
  assert.equal(bild.uhrzeiger, true);
  assert.ok(Math.abs(bild.von.x - 445) < 1e-9 && Math.abs(bild.von.y) < 1e-9);
  assert.ok(Math.abs(bild.bis.x - 400) < 1e-9 && Math.abs(bild.bis.y - 45) < 1e-9);
});

test("Maß mit fehlendem Verweis lässt sich nicht darstellen", () => {
  const { s } = skizze();
  assert.equal(massBild(s, { geschossId: "g1", art: "laenge", refs: ["gibtsnicht"], wert: 1, treibend: true }), null);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { ausAchse, ausAltMoebel, ausVorlage, ecken, leseAusbau, loeseHoehe, pruefeEinrichtung, type PruefRaum, type Vorlage } from "./model.ts";

const tisch: Vorlage = { id: "einr-tisch-4", name: "Esstisch", art: "moebel", breite_cm: 140, tiefe_cm: 90, hoehe_cm: 75, hoehenbezug: "boden", unterkante_cm: 0, form: { vorlage: "tisch" } };
const raum = (decke: number | null): PruefRaum => ({
  key: "r",
  name: "Wohnen",
  punkte: [
    { x: 0, y: 0 },
    { x: 400, y: 0 },
    { x: 400, y: 300 },
    { x: 0, y: 300 },
  ],
  decke: () => decke,
});

test("Höhenbezug: ab Boden, unter der Decke, Boden bis Decke", () => {
  assert.deepEqual(loeseHoehe("boden", 70, 145, 250), { unterkante_cm: 145, hoehe_cm: 70 });
  assert.deepEqual(loeseHoehe("decke", 20, 0, 250), { unterkante_cm: 230, hoehe_cm: 20 });
  assert.deepEqual(loeseHoehe("voll", 250, 0, 262), { unterkante_cm: 0, hoehe_cm: 262 });
  // Ohne Decke: eigene Höhe ab Boden.
  assert.deepEqual(loeseHoehe("decke", 20, 0, null), { unterkante_cm: 0, hoehe_cm: 20 });
});

test("Aus Vorlage: Werte kopiert, vorlageId gemerkt; Achse: Länge und Winkel aus zwei Punkten", () => {
  const d = ausVorlage(tisch, "g", { x: 200, y: 150 }, 0, 250, "Esstisch 1");
  assert.equal(d.breite_cm, 140);
  assert.equal(d.vorlageId, "einr-tisch-4");
  assert.deepEqual(d.form, { vorlage: "tisch" });
  const balken: Vorlage = { ...tisch, id: "bt", art: "balken", breite_cm: 400, tiefe_cm: 12, hoehe_cm: 20, hoehenbezug: "decke", form: { vorlage: "block" } };
  const b = ausAchse(balken, "g", { x: 0, y: 0 }, { x: 0, y: 300 }, 250, "Balken 1")!;
  assert.equal(b.breite_cm, 300);
  assert.equal(b.winkel_grad, 90);
  assert.deepEqual([b.x, b.y, b.unterkante_cm], [0, 150, 230]);
  assert.equal(ausAchse(balken, "g", { x: 0, y: 0 }, { x: 0.5, y: 0 }, 250, "x"), null);
});

test("Ecken folgen der Drehung (Rückseite oben bei 0°)", () => {
  const e = ecken({ x: 0, y: 0, winkel_grad: 90, breite_cm: 100, tiefe_cm: 50 });
  assert.deepEqual(
    e.map((p) => [Math.round(p.x), Math.round(p.y)]),
    [
      [25, -50],
      [25, 50],
      [-25, 50],
      [-25, -50],
    ],
  );
});

test("Einrichtung: passt im Raum; ragt in die Wand, über die Decke oder steht in keinem Raum", () => {
  const d = ausVorlage(tisch, "g", { x: 200, y: 150 }, 0, 250, "T");
  assert.deepEqual(pruefeEinrichtung(d, [raum(250)]), []);
  // Bündig an der Wand (Toleranz) passt.
  assert.deepEqual(pruefeEinrichtung({ ...d, x: 70 }, [raum(250)]), []);
  assert.deepEqual(
    pruefeEinrichtung({ ...d, x: 60 }, [raum(250)]).map((b) => b.art),
    ["ragt_hinaus"],
  );
  assert.deepEqual(
    pruefeEinrichtung({ ...d, hoehe_cm: 260 }, [raum(250)]).map((b) => b.art),
    ["ueber_decke"],
  );
  assert.deepEqual(pruefeEinrichtung({ ...d, hoehe_cm: 260 }, [raum(null)]), []);
  assert.deepEqual(
    pruefeEinrichtung({ ...d, x: 900 }, [raum(250)]).map((b) => b.art),
    ["kein_raum"],
  );
  // Bauteile werden nicht geprüft.
  assert.deepEqual(pruefeEinrichtung({ ...d, art: "balken", x: 900 }, [raum(250)]), []);
});

test("Lesen füllt Vorgaben und verwirft Unbrauchbares; alte Möbel werden übernommen", () => {
  const e = leseAusbau({ id: "a", type: "ausbau", data: { geschossId: "g", x: 1, y: 2, breite_cm: 10, tiefe_cm: 5, form: { vorlage: "gibtsnicht" } } })!;
  assert.equal(e.data.art, "moebel");
  assert.equal(e.data.form, null);
  assert.equal(e.data.hoehenbezug, "boden");
  assert.equal(leseAusbau({ id: "a", type: "ausbau", data: { geschossId: "g", x: 1, y: 2, breite_cm: 0, tiefe_cm: 5 } }), null);
  assert.equal(leseAusbau({ id: "a", type: "objekt", data: {} }), null);
  const alt = ausAltMoebel({ geschossId: "g", name: "Bett", x: 10, y: 20, breite_cm: 140, tiefe_cm: 200, winkel_grad: 90, symbol: "bett", hoehe_cm: null });
  assert.deepEqual([alt.art, alt.hoehe_cm, alt.winkel_grad], ["moebel", 75, 90]);
  assert.deepEqual(alt.form, { vorlage: "bett" });
});

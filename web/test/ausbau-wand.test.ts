import assert from "node:assert/strict";
import { test } from "node:test";
import type { AusbauData, AusbauElement, Vorlage } from "../../shared/ausbau/model.ts";
import { achseInWand, elementeInWand, fangeHoehe, setzeInWand, zuRaum, zuWand, type WandLage } from "../src/views/grundriss/ausbau/wand.ts";

// Nur künstliche Testwerte. Raum 0…400 × 0…300 (Bildschirm, y nach unten), Wand oben (y = 0),
// Raum liegt bei y > 0; Wandhöhe 250.
const oben: WandLage = { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, innen: { x: 0, y: 1 }, xVonKantenEnde: false, bodenY_cm: 250, versatz: { x: 0, y: 0 } };
const vorlage = (o: Partial<Vorlage>): Vorlage => ({ id: "v", name: "T", art: "moebel", breite_cm: 100, tiefe_cm: 60, hoehe_cm: 80, hoehenbezug: "boden", unterkante_cm: 0, form: null, ...o });
const el = (id: string, o: Partial<AusbauData>): AusbauElement => ({
  id,
  type: "ausbau",
  data: { geschossId: "g", art: "moebel", name: id, x: 0, y: 0, winkel_grad: 0, breite_cm: 100, tiefe_cm: 60, hoehe_cm: 80, unterkante_cm: 0, hoehenbezug: "boden", form: null, ...o },
});
const nah = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;

test("Wand ↔ Raum: hin und zurück, auch gespiegelt und mit Aufmaß-Versatz", () => {
  assert.deepEqual(zuWand(oben, { x: 120, y: 30, z: 100 }), { x: 120, y: 150, n: 30 });
  assert.deepEqual(zuRaum(oben, 120, 150, 30), { x: 120, y: 30, z: 100 });
  // Kante andersherum (Raum gegen den Uhrzeigersinn): x zählt vom Endpunkt
  const gespiegelt: WandLage = { ...oben, a: { x: 400, y: 0 }, b: { x: 0, y: 0 }, xVonKantenEnde: true, versatz: { x: 5, y: -2 } };
  const w = zuWand(gespiegelt, { x: 120, y: 30, z: 100 });
  assert.ok(nah(w.x, 125) && nah(w.y, 148) && nah(w.n, 30));
  const r = zuRaum(gespiegelt, w.x, w.y, w.n);
  assert.ok(nah(r.x, 120) && nah(r.y, 30) && nah(r.z, 100));
});

test("Elemente in der Ansicht: anstehend, davor, dahinter, daneben", () => {
  const liste = [
    el("schrank", { x: 100, y: 30 }), // Rückseite an der Wand
    el("tisch", { x: 250, y: 150 }), // n 120…180
    el("weit", { x: 250, y: 280 }), // n 250…310: zu weit vorn
    el("rohr", { art: "rohr", x: 200, y: -4, breite_cm: 200, tiefe_cm: 5, hoehe_cm: 5, unterkante_cm: 40 }), // in der Wand
    el("daneben", { x: 520, y: 30 }), // seitlich außerhalb
    el("nische", { art: "nische", x: 300, y: -7.5, breite_cm: 60, tiefe_cm: 15, hoehe_cm: 100, unterkante_cm: 90 }),
  ];
  const u = elementeInWand(oben, { x0: 0, x1: 400 }, liste, { vorne_cm: 200, hinten_cm: 50 });
  assert.deepEqual(
    u.map((x) => [x.id, x.bezug]),
    [
      ["rohr", "dahinter"],
      ["tisch", "davor"],
      ["schrank", "schneidet"],
      ["nische", "schneidet"],
    ],
  );
  const schrank = u.find((x) => x.id === "schrank")!;
  assert.deepEqual(schrank.punkte, [
    { x: 50, y: 170 },
    { x: 150, y: 170 },
    { x: 150, y: 250 },
    { x: 50, y: 250 },
  ]);
  assert.equal(schrank.einrichtung, true);
});

test("Fang an Boden und Decke", () => {
  assert.deepEqual(fangeHoehe(3, 80, 250, 5), { unterkante_cm: 0, anDecke: false });
  assert.deepEqual(fangeHoehe(232.5, 15, 250, 5), { unterkante_cm: 235, anDecke: true });
  assert.deepEqual(fangeHoehe(120, 15, 250, 5), { unterkante_cm: 120, anDecke: false });
  assert.deepEqual(fangeHoehe(232.5, 15, null, 5), { unterkante_cm: 232.5, anDecke: false });
});

test("Setzen in der Wand: Oberschrank auf Klickhöhe, Nische hinein, Stütze bis zur Decke", () => {
  const ober = vorlage({ breite_cm: 60, tiefe_cm: 35, hoehe_cm: 70, unterkante_cm: 145 });
  const o = setzeInWand(ober, "g", oben, 200, 250 - 180, 250, 5, "O");
  assert.ok(o.ok);
  assert.deepEqual([o.data.x, o.data.y, o.data.winkel_grad, o.data.unterkante_cm, o.data.hoehe_cm], [200, 17.5, 0, 145, 70]);
  // nahe am Boden: rückt auf den Boden
  const s = setzeInWand(vorlage({}), "g", oben, 100, 250 - 43, 250, 5, "S");
  assert.ok(s.ok);
  assert.equal(s.data.unterkante_cm, 0);

  const n = setzeInWand(vorlage({ art: "nische", breite_cm: 60, tiefe_cm: 15, hoehe_cm: 100 }), "g", oben, 300, 250 - 140, 250, 5, "N");
  assert.ok(n.ok);
  assert.deepEqual([n.data.x, n.data.y, n.data.unterkante_cm], [300, -7.5, 90]);

  const st = setzeInWand(vorlage({ art: "stuetze", breite_cm: 24, tiefe_cm: 24, hoehe_cm: 250, hoehenbezug: "voll" }), "g", oben, 50, 100, 262, 5, "St");
  assert.ok(st.ok);
  assert.deepEqual([st.data.x, st.data.y, st.data.unterkante_cm, st.data.hoehe_cm], [50, 12, 0, 262]);
});

test("Achse entlang der Wand: Balken rückt an die Decke, Rohr bleibt auf Klickhöhe", () => {
  const balken = vorlage({ art: "balken", breite_cm: 400, tiefe_cm: 12, hoehe_cm: 20, hoehenbezug: "decke" });
  const b = achseInWand(balken, "g", oben, { x: 50, y: 250 - 238 }, { x: 350, y: 250 - 242 }, 250, 5, "B");
  assert.ok(b);
  assert.deepEqual([b.x, b.y, b.breite_cm, b.unterkante_cm, b.hoehe_cm, b.hoehenbezug], [200, 6, 300, 230, 20, "decke"]);
  const rohr = vorlage({ art: "rohr", breite_cm: 200, tiefe_cm: 11, hoehe_cm: 11 });
  const r = achseInWand(rohr, "g", oben, { x: 0, y: 250 - 60 }, { x: 100, y: 250 - 60 }, 250, 5, "R");
  assert.ok(r);
  assert.deepEqual([r.x, r.y, r.unterkante_cm, r.hoehenbezug], [50, 5.5, 54.5, "boden"]);
  assert.equal(achseInWand(rohr, "g", oben, { x: 10, y: 50 }, { x: 10.5, y: 80 }, 250, 5, "R"), null);
});

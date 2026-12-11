import assert from "node:assert/strict";
import { test } from "node:test";
import { ausVorlage } from "../../shared/ausbau/model.ts";
import { baueAusbauSzene } from "../src/views/grundriss/ausbau/drei.ts";
import { teileFlaechen } from "../src/views/grundriss/ausbau/koerper.ts";
import { schritt, START, type Ereignis, type WzZustand } from "../src/views/grundriss/ausbau/werkzeug.ts";

const ab = (x: number, y: number, mehr: Partial<Extract<Ereignis, { art: "ab" }>> = {}): Ereignis => ({ art: "ab", roh: { x, y }, punkt: { x, y }, treffer: null, anker: null, umschalt: false, auswahl: [], ...mehr });

test("Setzen: Klick setzt die Vorlage, R dreht die Vorschau, Esc beendet", () => {
  let z: WzZustand = schritt(START, { art: "werkzeug", werkzeug: { art: "setzen", vorlageId: "v" } }).zustand;
  z = schritt(z, { art: "drehen" }).zustand;
  const r = schritt(z, ab(10, 20));
  assert.deepEqual(r.aktionen, [{ art: "setzen", vorlageId: "v", punkt: { x: 10, y: 20 }, winkel_grad: 90 }]);
  assert.equal(r.zustand.werkzeug.art, "setzen");
  assert.equal(schritt(z, { art: "esc" }).zustand.werkzeug.art, "auswahl");
});

test("Achse: zwei Klicks ergeben ein Achsen-Bauteil; Esc verwirft den Anfang", () => {
  let z = schritt(START, { art: "werkzeug", werkzeug: { art: "achse", vorlageId: "b" } }).zustand;
  z = schritt(z, ab(0, 0)).zustand;
  assert.deepEqual(z.anfang, { x: 0, y: 0 });
  assert.equal(schritt(z, { art: "esc" }).zustand.anfang, null);
  const r = schritt(z, ab(0, 300));
  assert.deepEqual(r.aktionen, [{ art: "achse", vorlageId: "b", a: { x: 0, y: 0 }, b: { x: 0, y: 300 } }]);
  assert.equal(r.zustand.anfang, null);
});

test("Auswahl: Klick wählt, Ziehen verschiebt, Entf löscht", () => {
  const r1 = schritt(START, ab(5, 5, { treffer: "a", anker: { x: 0, y: 0 } }));
  assert.deepEqual(r1.aktionen, [{ art: "auswahl", ids: ["a"] }]);
  let z = schritt(r1.zustand, { art: "bewegt", roh: { x: 25, y: 5 }, punkt: { x: 20, y: 0 }, schwelle_cm: 1 }).zustand;
  const r2 = schritt(z, { art: "auf" });
  assert.deepEqual(r2.aktionen, [{ art: "verschieben", ids: ["a"], dx: 20, dy: 0 }]);
  z = r2.zustand;
  assert.deepEqual(schritt(z, { art: "entf", auswahl: ["a"] }).aktionen, [{ art: "loeschen", ids: ["a"] }]);
  // Klick ins Leere hebt die Auswahl auf.
  assert.deepEqual(schritt(z, ab(99, 99, { auswahl: ["a"] })).aktionen, [{ art: "auswahl", ids: [] }]);
});

test("3D: Tisch aus Platte und vier Beinen, Einrichtung abschaltbar, Unterkante wirkt", () => {
  const tisch = ausVorlage({ id: "t", name: "Tisch", art: "moebel", breite_cm: 140, tiefe_cm: 90, hoehe_cm: 75, hoehenbezug: "boden", unterkante_cm: 0, form: { vorlage: "tisch" } }, "g", { x: 0, y: 0 }, 0, 250, "Tisch 1");
  const balken = ausVorlage({ id: "b", name: "Balken", art: "balken", breite_cm: 400, tiefe_cm: 12, hoehe_cm: 20, hoehenbezug: "decke", unterkante_cm: 0, form: { vorlage: "block" } }, "g", { x: 0, y: 0 }, 0, 250, "Balken 1");
  const el = [
    { id: "t1", type: "ausbau" as const, data: tisch },
    { id: "b1", type: "ausbau" as const, data: balken },
  ];
  const s = baueAusbauSzene(el);
  // 5 Quader à 6 Flächen + 1 Balken à 6 Flächen
  assert.equal(s.flaechen.filter((f) => f.id === "t1").length, 30);
  const zBalken = s.flaechen.filter((f) => f.id === "b1").flatMap((f) => f.punkte.map((p) => p.z));
  assert.deepEqual([Math.min(...zBalken), Math.max(...zBalken)], [230, 250]);
  assert.equal(baueAusbauSzene(el, { einrichtung: false }).flaechen.filter((f) => f.id === "t1").length, 0);
  assert.ok(baueAusbauSzene(el, { stumm: true }).flaechen.every((f) => f.stumm));
});

test("Körper: liegender Zylinder liegt in seiner Box, Drehung um 90° tauscht x und y", () => {
  const f = teileFlaechen([{ k: "zylinder_x", x0: -100, x1: 100, y0: -5, y1: 5, z0: 0, z1: 10 }], { x: 0, y: 0, winkel_grad: 90, z0: 10 }, { fuellung: "x" });
  const p = f.flatMap((x) => x.punkte);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  assert.deepEqual([r(Math.min(...p.map((q) => q.y))), r(Math.max(...p.map((q) => q.y)))], [-100, 100]);
  assert.deepEqual([r(Math.min(...p.map((q) => q.x))), r(Math.max(...p.map((q) => q.x)))], [-5, 5]);
  assert.deepEqual([r(Math.min(...p.map((q) => q.z))), r(Math.max(...p.map((q) => q.z)))], [10, 20]);
});

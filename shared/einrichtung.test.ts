import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  EINRICHTUNG_SYMBOLE,
  einrichtungKopie,
  filtereEinrichtung,
  gruppiereEinrichtung,
  leseEinrichtung,
  leseEinrichtungen,
  symbolPfad,
} from "./einrichtung.ts";

test("leseEinrichtung: Pflichtfelder, Vorgaben und Fehler", () => {
  const e = leseEinrichtung({ id: "a", name: " Bett ", breite_cm: 90, tiefe_cm: 200, unbekannt: 1, version: 3 });
  assert.deepEqual(e, {
    id: "a",
    name: "Bett",
    kategorie: "Sonstiges",
    breite_cm: 90,
    tiefe_cm: 200,
    hoehe_cm: null,
    symbol: "rechteck",
    richtwert: false,
    hinweis: null,
    art: "moebel",
    form: null,
    hoehenbezug: "boden",
    unterkante_cm: 0,
  });
  assert.throws(() => leseEinrichtung({ id: "a", name: "x", breite_cm: 1, tiefe_cm: 1, art: "rakete" }), /Art/);
  assert.throws(() => leseEinrichtung({ id: "a", name: "x", breite_cm: 1, tiefe_cm: 1, form: { vorlage: "rakete" } }), /vorlage/);
  assert.throws(() => leseEinrichtung({ id: "a", name: "x", breite_cm: 1, tiefe_cm: 1, hoehenbezug: "oben" }), /hoehenbezug/);
  assert.throws(() => leseEinrichtung({ id: "a", name: "", breite_cm: 1, tiefe_cm: 1 }), /name/);
  assert.throws(() => leseEinrichtung({ id: "a", name: "x", breite_cm: 0, tiefe_cm: 1 }), /breite_cm/);
  assert.throws(() => leseEinrichtung({ id: "a", name: "x", breite_cm: "90", tiefe_cm: 1 }), /Zahl/);
  assert.throws(() => leseEinrichtung({ id: "a", name: "x", breite_cm: 1, tiefe_cm: 1, symbol: "rakete" }), /Symbol/);
  assert.throws(() => leseEinrichtung({ name: "x", breite_cm: 1, tiefe_cm: 1 }), /id/);
  assert.equal(leseEinrichtung({ name: "x", breite_cm: 1, tiefe_cm: 1 }, { id: "neu" }).id, "neu");
});

test("leseEinrichtungen: kaputte und doppelte Einträge werden gemeldet, der Rest gelesen", () => {
  const r = leseEinrichtungen([
    { id: "a", name: "A", breite_cm: 1, tiefe_cm: 1 },
    { id: "b", name: "B" },
    { id: "a", name: "A2", breite_cm: 2, tiefe_cm: 2 },
  ]);
  assert.deepEqual(r.eintraege.map((e) => e.name), ["A"]);
  assert.equal(r.fehler.length, 2);
});

test("Seed-Datei ist gültig, vollständig als Richtwert gekennzeichnet und deckt die Symbole ab", () => {
  const roh = JSON.parse(readFileSync(new URL("../server/seed/einrichtung.json", import.meta.url), "utf8")) as unknown;
  const r = leseEinrichtungen(roh);
  assert.deepEqual(r.fehler, []);
  assert.ok(r.eintraege.length >= 10);
  for (const e of r.eintraege) {
    assert.equal(e.richtwert, true, `${e.name} ist nicht als Richtwert gekennzeichnet`);
    assert.ok(e.hinweis && /Richtwert/.test(e.hinweis), `${e.name}: Hinweis nennt den Richtwert nicht`);
  }
  const genutzt = new Set(r.eintraege.map((e) => e.symbol));
  for (const s of EINRICHTUNG_SYMBOLE) assert.ok(genutzt.has(s), `Symbol ${s} kommt im Seed nicht vor`);
});

test("Kopie, Gruppen und Suche", () => {
  const a = leseEinrichtung({ id: "a", name: "WC", kategorie: "Bad", breite_cm: 38, tiefe_cm: 55, symbol: "wc" });
  const b = leseEinrichtung({ id: "b", name: "Bett", kategorie: "Schlafen", breite_cm: 90, tiefe_cm: 200, symbol: "bett" });
  const c = leseEinrichtung({ id: "c", name: "Badewanne", kategorie: "Bad", breite_cm: 170, tiefe_cm: 75, symbol: "badewanne" });
  assert.equal(einrichtungKopie(a).name, "WC (Kopie)");
  assert.ok(!("id" in einrichtungKopie(a)));
  assert.deepEqual(
    gruppiereEinrichtung([b, a, c]).map((g) => [g.kategorie, g.eintraege.map((e) => e.name)]),
    [
      ["Bad", ["Badewanne", "WC"]],
      ["Schlafen", ["Bett"]],
    ],
  );
  assert.deepEqual(filtereEinrichtung([a, b, c], "bad").map((e) => e.id), ["a", "c"]);
  assert.equal(filtereEinrichtung([a, b, c], "  ").length, 3);
});

test("symbolPfad: jedes Symbol bleibt im Umriss, Rechteck und ungültige Maße ohne Linien", () => {
  assert.equal(symbolPfad("rechteck", 100, 60), "");
  assert.equal(symbolPfad("bett", 0, 60), "");
  assert.equal(symbolPfad("unbekannt", 100, 60), "");
  for (const s of EINRICHTUNG_SYMBOLE) {
    if (s === "rechteck") continue;
    for (const [b, t] of [
      [90, 200],
      [210, 90],
      [38, 55],
      [60, 60],
    ] as const) {
      const d = symbolPfad(s, b, t);
      assert.ok(d.startsWith("M"), `${s} ${b}×${t}: kein Pfad`);
      assert.ok(!/NaN|Infinity/.test(d), `${s}: ungültige Zahl`);
      // Absolute Koordinaten (nach M und L) liegen im Umriss.
      for (const m of d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) {
        assert.ok(Math.abs(Number(m[1])) <= b / 2 + 0.01 && Math.abs(Number(m[2])) <= t / 2 + 0.01, `${s} ${b}×${t}: Punkt ${m[0]} außerhalb`);
      }
    }
  }
});

test("symbolPfad: Bett hat ab 120 cm Breite zwei Kissen", () => {
  const kissen = (b: number) => (symbolPfad("bett", b, 200).match(/Z/g) ?? []).length;
  assert.equal(kissen(90), 1);
  assert.equal(kissen(180), 2);
});

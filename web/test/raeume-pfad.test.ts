import assert from "node:assert/strict";
import { test } from "node:test";
import { hashVon, merkeUnterpfad, parseHash, type Route } from "../src/state.ts";
import { geschossAbgleich, KEIN_ORT, ortAusTeilen, ortImGeschoss, pfadStufen, teileAusOrt, type RaumOrt } from "../src/views/raeume/pfad.ts";

const BASIS = "#/p/p1/s/s1";

test("Adresse: Unterpfad hinter dem Reiter wird gelesen und wieder geschrieben", () => {
  const r = parseHash(`${BASIS}/raum/g1/raum-a/wand%3Aw7/2`);
  assert.deepEqual(r, { ansicht: "raum", projektId: "p1", saveId: "s1", unter: ["g1", "raum-a", "wand:w7", "2"] });
  assert.equal(hashVon(r), `${BASIS}/raum/g1/raum-a/wand%3Aw7/2`);
  assert.deepEqual(parseHash(hashVon(r)), r);
});

test("Adresse: ohne Unterpfad wie bisher; unbekannter Reiter führt ohne Unterpfad zum Grundriss", () => {
  assert.deepEqual(parseHash(`${BASIS}/raum`), { ansicht: "raum", projektId: "p1", saveId: "s1", unter: [] });
  assert.equal(hashVon({ ansicht: "raum", projektId: "p1", saveId: "s1", unter: [] }), `${BASIS}/raum`);
  assert.deepEqual(parseHash(`${BASIS}/gibtsnicht/a/b`), { ansicht: "grundriss", projektId: "p1", saveId: "s1", unter: [] });
  assert.deepEqual(parseHash("#/bibliothek/x"), { ansicht: "bibliothek", projektId: null, saveId: null, unter: [] });
  assert.deepEqual(parseHash(""), { ansicht: "start", projektId: null, saveId: null, unter: [] });
  assert.equal(hashVon({ ansicht: "einstellungen", projektId: null, saveId: null, unter: ["x"] }), "#/einstellungen");
});

test("Adresse: Sonderzeichen in Schlüsseln überstehen Hin und Zurück", () => {
  const r: Route = { ansicht: "raum", projektId: "p1", saveId: "s1", unter: ["g/1", "raum a|b", "decke:0"] };
  assert.deepEqual(parseHash(hashVon(r)), r);
});

test("Unterpfad je Reiter merken: bleibt im selben Speicherstand, wird beim Wechsel geleert", () => {
  const m = new Map<string, readonly string[]>();
  let save = merkeUnterpfad(m, null, { ansicht: "raum", projektId: "p1", saveId: "s1", unter: ["g1", "raum-a"] });
  save = merkeUnterpfad(m, save, { ansicht: "grundriss", projektId: "p1", saveId: "s1", unter: [] });
  assert.deepEqual(m.get("raum"), ["g1", "raum-a"]);
  save = merkeUnterpfad(m, save, { ansicht: "grundriss", projektId: "p1", saveId: "s2", unter: [] });
  assert.equal(m.get("raum"), undefined);
  assert.equal(save, "s2");
  save = merkeUnterpfad(m, save, { ansicht: "start", projektId: null, saveId: null, unter: [] });
  assert.equal(save, null);
  assert.equal(m.size, 0);
});

test("Ort: Teile lesen, Ebene für Ebene", () => {
  assert.deepEqual(ortAusTeilen([]), KEIN_ORT);
  assert.deepEqual(ortAusTeilen(["g1"]), { ...KEIN_ORT, geschossId: "g1" });
  assert.deepEqual(ortAusTeilen(["g1", "r1"]), { ...KEIN_ORT, geschossId: "g1", raumKey: "r1" });
  assert.deepEqual(ortAusTeilen(["g1", "r1", "boden"]), { geschossId: "g1", raumKey: "r1", flaecheKey: "boden", schichtIndex: null });
  assert.deepEqual(ortAusTeilen(["g1", "r1", "boden", "0"]), { geschossId: "g1", raumKey: "r1", flaecheKey: "boden", schichtIndex: 0 });
});

test("Ort: unlesbarer Schichtindex fällt auf die Fläche zurück", () => {
  for (const s of ["x", "-1", "1.5", "1e3", " 2"]) {
    assert.equal(ortAusTeilen(["g1", "r1", "boden", s]).schichtIndex, null, s);
  }
});

test("Ort: Teile schreiben endet an der ersten fehlenden Ebene", () => {
  assert.deepEqual(teileAusOrt(KEIN_ORT), []);
  assert.deepEqual(teileAusOrt({ geschossId: null, raumKey: "r1", flaecheKey: "boden", schichtIndex: 1 }), []);
  assert.deepEqual(teileAusOrt({ geschossId: "g1", raumKey: null, flaecheKey: "boden", schichtIndex: 1 }), ["g1"]);
  assert.deepEqual(teileAusOrt({ geschossId: "g1", raumKey: "r1", flaecheKey: null, schichtIndex: 1 }), ["g1", "r1"]);
  assert.deepEqual(teileAusOrt({ geschossId: "g1", raumKey: "r1", flaecheKey: "boden", schichtIndex: 0 }), ["g1", "r1", "boden", "0"]);
  const ort: RaumOrt = { geschossId: "g1", raumKey: "r1", flaecheKey: "wand:w7", schichtIndex: 3 };
  assert.deepEqual(ortAusTeilen(teileAusOrt(ort)), ort);
});

test("Ort gilt nur im notierten Geschoss", () => {
  const ort = ortAusTeilen(["g1", "r1", "boden"]);
  assert.equal(ortImGeschoss(ort, "g1"), ort);
  assert.deepEqual(ortImGeschoss(ort, "g2"), KEIN_ORT);
  assert.deepEqual(ortImGeschoss(ort, null), KEIN_ORT);
  assert.deepEqual(ortImGeschoss(KEIN_ORT, null), KEIN_ORT);
});

test("Geschoss-Abgleich: Adresse vom Browser wechselt das Geschoss, sonst wird der Ort verworfen", () => {
  assert.deepEqual(geschossAbgleich("g1", "g1", ["g1", "g2"], true), { art: "nichts" });
  assert.deepEqual(geschossAbgleich(null, "g1", ["g1"], true), { art: "nichts" });
  assert.deepEqual(geschossAbgleich("g1", null, ["g1"], true), { art: "nichts" });
  assert.deepEqual(geschossAbgleich("g2", "g1", ["g1", "g2"], true), { art: "setze", id: "g2" });
  // Geschoss aus der Adresse gibt es nicht mehr: auf die Vorgabe des aktuellen Geschosses fallen.
  assert.deepEqual(geschossAbgleich("weg", "g1", ["g1", "g2"], true), { art: "leeren" });
  // Der Nutzer hat das Geschoss gewechselt: Seine Wahl gilt, die Adresse wird berichtigt.
  assert.deepEqual(geschossAbgleich("g2", "g1", ["g1", "g2"], false), { art: "leeren" });
});

test("Pfadleiste: Stufen mit Ziel, nur die letzte ist die aktuelle", () => {
  const stufen = pfadStufen({
    geschoss: { id: "g1", name: "Testgeschoss" },
    raum: { key: "r1", name: "Testraum" },
    flaeche: { key: "boden", name: "Boden" },
    plan: { index: 2, name: "Verlegeplan Testmaterial" },
  });
  assert.deepEqual(stufen.map((s) => s.text), ["Testgeschoss", "Testraum", "Boden", "Verlegeplan Testmaterial"]);
  assert.deepEqual(stufen.map((s) => s.ebene), ["geschoss", "raum", "flaeche", "plan"]);
  assert.deepEqual(stufen.map((s) => s.aktuell), [false, false, false, true]);
  assert.deepEqual(stufen.map((s) => teileAusOrt(s.ort)), [["g1"], ["g1", "r1"], ["g1", "r1", "boden"], ["g1", "r1", "boden", "2"]]);
});

test("Pfadleiste: endet an der ersten fehlenden Ebene", () => {
  assert.deepEqual(pfadStufen({ geschoss: null, raum: { key: "r1", name: "Testraum" } }), []);
  const nurRaum = pfadStufen({ geschoss: { id: "g1", name: "Testgeschoss" }, raum: { key: "r1", name: "Testraum" }, flaeche: null, plan: { index: 0, name: "Plan" } });
  assert.deepEqual(nurRaum.map((s) => [s.text, s.aktuell]), [["Testgeschoss", false], ["Testraum", true]]);
  const nurGeschoss = pfadStufen({ geschoss: { id: "g1", name: "Testgeschoss" } });
  assert.deepEqual(nurGeschoss.map((s) => [s.ebene, s.aktuell]), [["geschoss", true]]);
});

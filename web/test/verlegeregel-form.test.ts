import assert from "node:assert/strict";
import { test } from "node:test";
import {
  belegeFuerFeld,
  belegeNachZubehoerAenderung,
  leseVerlegeregel,
  verlegeregelKopie,
  verlegeregelOhneVerwaltung,
  verwaisteBelegVerweise,
  zubehoerIndexVon,
  zusatzfelder,
  type Verlegeregel,
  type VerlegeregelRecord,
} from "../../shared/verlegeregeln.ts";
import {
  belegBrauchbar,
  eingabeText,
  jeDickeAendern,
  jeDickeNeu,
  jeDickeZeilen,
  leereRegel,
  leseZahlOderBereich,
  mitWert,
  parseBelegFelder,
  setzeMass,
  setzeQuerschnitt,
  setzeVerbrauch,
  unerwarteterWert,
  verweiseAufZubehoer,
  zubehoerEntfernen,
  zubehoerTauschen,
} from "../src/views/bibliothek/regel-logik.ts";

// KÜNSTLICHE TESTDATEN: alle Namen und Zahlen sind erfunden und ohne fachliche Bedeutung.

function regel(): Verlegeregel {
  return leseVerlegeregel({
    id: "vr-test",
    material_ids: ["testmaterial-a"],
    produkt: "Testplatte",
    hersteller: "Testhersteller",
    anwendung: "boden",
    mindestversatz_mm: 11,
    zubehoer: [
      { name: "Testleiste", art: "leiste", test_zusatz: [1] },
      { name: "Testkleber", art: "kleber", verbrauch: { wert: 5, einheit: "Testeinheit" } },
      { name: "Testschraube", art: "schraube", achsabstand_mm: 13 },
    ],
    hinweise: ["Testhinweis"],
    belege: [
      { felder: ["mindestversatz_mm", "zubehoer[1].verbrauch (Testzusatz)"], titel: "Testbeleg 1", test_am_beleg: true },
      { felder: ["zubehoer[2]", "zubehoer.achsabstand_mm", "zubehoer[0].name"], url: "https://example.invalid/2" },
    ],
    test_zusatzfeld: { tief: [1, null] },
  });
}

test("leere Regel: nichts vorbelegt, ohne Beleg", () => {
  const r = leereRegel();
  assert.deepEqual(r, { material_ids: [], produkt: "Neue Verlegeregel", hersteller: null, anwendung: null, zubehoer: [], hinweise: [], belege: [] });
  const gelesen = leseVerlegeregel({ ...r, id: "x" });
  assert.deepEqual(belegeFuerFeld(gelesen, "mindestversatz_mm"), []);
});

test("Kopie: ohne Kennung und Verwaltung, Produkt mit Kopie, tief kopiert, Zusatzfelder bleiben", () => {
  const record = { ...regel(), herkunft: "seed", geaendert: false, version: 3, geaendertVon: "Testnutzer", geaendertAm: "2026-01-01" } as VerlegeregelRecord;
  const kopie = verlegeregelKopie(record);
  assert.equal("id" in kopie, false);
  for (const k of ["herkunft", "geaendert", "version", "geaendertVon", "geaendertAm"]) assert.equal(k in kopie, false, k);
  assert.equal(kopie.produkt, "Testplatte (Kopie)");
  assert.deepEqual(kopie.zubehoer, record.zubehoer);
  assert.notEqual(kopie.zubehoer, record.zubehoer);
  assert.deepEqual(kopie.belege, record.belege);
  assert.deepEqual(kopie["test_zusatzfeld"], { tief: [1, null] });
  assert.equal(verlegeregelKopie({ ...regel(), produkt: null }).produkt, "Kopie");
  assert.deepEqual(verlegeregelOhneVerwaltung(record), regel());
});

test("mitWert: leer wird null, wenn es das Feld gab, sonst bleibt es weg; nie 0", () => {
  assert.deepEqual(mitWert({ a: 1 }, "a", null), { a: null });
  assert.deepEqual(mitWert({ a: 1 }, "b", null), { a: 1 });
  assert.deepEqual(mitWert({ a: 1 }, "b", "  "), { a: 1 });
  assert.deepEqual(mitWert({ a: 1 }, "b", 0), { a: 1, b: 0 });
  assert.deepEqual(mitWert({ a: 1 }, "b", false), { a: 1, b: false });
});

test("Zahl oder Bereich lesen und wieder anzeigen", () => {
  assert.deepEqual(leseZahlOderBereich("", false), { ok: true, wert: null });
  assert.deepEqual(leseZahlOderBereich(" 12,5 ", false), { ok: true, wert: 12.5 });
  assert.deepEqual(leseZahlOderBereich("0", false), { ok: true, wert: 0 });
  assert.equal(leseZahlOderBereich("1 bis 5", false).ok, false);
  assert.equal(leseZahlOderBereich("-3", true).ok, false);
  assert.equal(leseZahlOderBereich("ungefähr 3", true).ok, false);
  assert.deepEqual(leseZahlOderBereich("1 bis 5", true), { ok: true, wert: { min: 1, max: 5 } });
  assert.deepEqual(leseZahlOderBereich("1–5", true), { ok: true, wert: { min: 1, max: 5 } });
  assert.deepEqual(leseZahlOderBereich("1,5 - 2,5", true), { ok: true, wert: { min: 1.5, max: 2.5 } });
  assert.deepEqual(leseZahlOderBereich("3 bis 3", true), { ok: true, wert: 3 });
  assert.deepEqual(leseZahlOderBereich("ab 1", true), { ok: true, wert: { min: 1 } });
  assert.deepEqual(leseZahlOderBereich("Bis 5", true), { ok: true, wert: { max: 5 } });
  assert.equal(leseZahlOderBereich("5 bis 1", true).ok, false);
  assert.equal(leseZahlOderBereich("1 bis 2 bis 3", true).ok, false);

  assert.equal(eingabeText(null), "");
  assert.equal(eingabeText(12.5), "12,5");
  assert.equal(eingabeText({ min: 1, max: 5 }), "1 bis 5");
  assert.equal(eingabeText({ min: 1 }), "ab 1");
  assert.equal(eingabeText({ max: 5 }), "bis 5");
  assert.equal(eingabeText("Testtext"), "Testtext");
  // Was angezeigt wird, liest das Feld auch wieder so ein.
  for (const w of [7, { min: 1, max: 5 }, { min: 2 }, { max: 9 }]) {
    assert.deepEqual(leseZahlOderBereich(eingabeText(w), true), { ok: true, wert: w });
  }

  assert.equal(unerwarteterWert(null, false), false);
  assert.equal(unerwarteterWert(3, false), false);
  assert.equal(unerwarteterWert({ min: 1, max: 5 }, false), true);
  assert.equal(unerwarteterWert({ min: 1, max: 5 }, true), false);
  assert.equal(unerwarteterWert("Testtext", true), true);
});

test("Maß, Querschnitt, Verbrauch: Teile ändern, Fremdes behalten, leer wird null", () => {
  assert.deepEqual(setzeMass(null, { l_mm: 100 }), { l_mm: 100, b_mm: null });
  assert.deepEqual(setzeMass({ l_mm: 100, b_mm: 50, test: "x" }, { b_mm: 60 }), { l_mm: 100, b_mm: 60, test: "x" });
  assert.equal(setzeMass({ l_mm: 100, b_mm: null }, { l_mm: null }), null);
  assert.deepEqual(setzeMass({ l_mm: 100, test: "x" }, { l_mm: null }), { l_mm: null, b_mm: null, test: "x" });
  assert.deepEqual(setzeMass("Testtext", { b_mm: 5 }), { l_mm: null, b_mm: 5 });

  assert.deepEqual(setzeQuerschnitt(null, { b: 3 }), [3, null]);
  assert.deepEqual(setzeQuerschnitt([3, 4], { h: 5 }), [3, 5]);
  assert.deepEqual(setzeQuerschnitt({ b_mm: 3, h_mm: 4 }, { b: 6 }), [6, 4]);
  assert.equal(setzeQuerschnitt([3, null], { b: null }), null);

  assert.deepEqual(setzeVerbrauch(null, { wert: 5 }), { wert: 5, einheit: null });
  assert.deepEqual(setzeVerbrauch({ wert: 5, einheit: "Testeinheit", test: 1 }, { einheit: null }), { wert: 5, einheit: null, test: 1 });
  assert.equal(setzeVerbrauch({ wert: 5, einheit: null }, { wert: null }), null);
});

test("Deckmaß je Dicke: Zeilen lesen, anlegen, umbenennen, ändern, entfernen", () => {
  assert.deepEqual(jeDickeZeilen(null), []);
  assert.equal(jeDickeZeilen("Testtext"), null);
  assert.equal(jeDickeZeilen({ a: 1 }), null);
  const alt = { "20": { l_mm: 200, b_mm: 100 }, "10": { l_mm: 199, b_mm: 99, test: "x" } };
  assert.deepEqual(
    jeDickeZeilen(alt)!.map((x) => [x.schluessel, x.dicke_mm]),
    [
      ["10", 10],
      ["20", 20],
    ],
  );

  const neu = jeDickeNeu(alt, 15);
  assert.deepEqual(neu, { ok: true, wert: { "10": alt["10"], "15": { l_mm: null, b_mm: null }, "20": alt["20"] } });
  assert.equal(jeDickeNeu(alt, 20).ok, false);
  assert.equal(jeDickeNeu(alt, 0).ok, false);
  assert.equal(jeDickeNeu("Testtext", 5).ok, false);
  assert.deepEqual(jeDickeNeu(null, 12.5), { ok: true, wert: { "12.5": { l_mm: null, b_mm: null } } });

  assert.deepEqual(jeDickeAendern(alt, "10", { dicke_mm: 12 }), { ok: true, wert: { "12": alt["10"], "20": alt["20"] } });
  assert.equal(jeDickeAendern(alt, "10", { dicke_mm: 20 }).ok, false);
  assert.deepEqual(jeDickeAendern(alt, "20", { wert: { l_mm: 1, b_mm: 2 } }), { ok: true, wert: { "10": alt["10"], "20": { l_mm: 1, b_mm: 2 } } });
  assert.deepEqual(jeDickeAendern(alt, "10", { entfernen: true }), { ok: true, wert: { "20": alt["20"] } });
  assert.deepEqual(jeDickeAendern({ "20": alt["20"] }, "20", { entfernen: true }), { ok: true, wert: null });
  assert.equal(jeDickeAendern(alt, "fehlt", { entfernen: true }).ok, false);
});

test("Zubehör tauschen: Belege zeigen weiter auf dasselbe Zubehör, Zusätze und Felder ohne Nummer bleiben", () => {
  const r = regel();
  const e = zubehoerTauschen(r, 1, 2);
  assert.deepEqual(e.entfernt, []);
  assert.deepEqual(
    e.regel.zubehoer.map((x) => x.name),
    ["Testleiste", "Testschraube", "Testkleber"],
  );
  assert.deepEqual(e.regel.belege[0]!.felder, ["mindestversatz_mm", "zubehoer[2].verbrauch (Testzusatz)"]);
  assert.deepEqual(e.regel.belege[1]!.felder, ["zubehoer[1]", "zubehoer.achsabstand_mm", "zubehoer[0].name"]);
  assert.equal(e.regel.belege[0]!["test_am_beleg"], true);
  assert.deepEqual(e.regel["test_zusatzfeld"], { tief: [1, null] });
  // Der Beleg für den Kleber gilt nach dem Tausch weiter für den Kleber.
  assert.deepEqual(
    belegeFuerFeld(e.regel, "zubehoer[2].verbrauch").map((x) => x.index),
    [0],
  );
  // … und der Beleg für die Schraube (ganzes Zubehör) weiter für die Schraube, jetzt an Stelle 1.
  assert.deepEqual(
    belegeFuerFeld(e.regel, "zubehoer[1].verbrauch").map((x) => x.index),
    [1],
  );
  // Das Original bleibt unverändert, Ungültiges ändert nichts.
  assert.deepEqual(r, regel());
  assert.equal(zubehoerTauschen(r, 0, 7).regel, r);
  assert.equal(zubehoerTauschen(r, 1, 1).regel, r);
});

test("Zubehör entfernen: Verweise darauf fallen weg und werden gemeldet, spätere rücken vor", () => {
  const r = regel();
  assert.deepEqual(verweiseAufZubehoer(r, 1), [{ beleg: 0, feld: "zubehoer[1].verbrauch (Testzusatz)" }]);
  assert.deepEqual(verweiseAufZubehoer(r, 0), [{ beleg: 1, feld: "zubehoer[0].name" }]);
  const e = zubehoerEntfernen(r, 1);
  assert.deepEqual(e.entfernt, [{ beleg: 0, feld: "zubehoer[1].verbrauch (Testzusatz)" }]);
  assert.deepEqual(
    e.regel.zubehoer.map((x) => x.name),
    ["Testleiste", "Testschraube"],
  );
  assert.deepEqual(e.regel.belege[0]!.felder, ["mindestversatz_mm"]);
  assert.deepEqual(e.regel.belege[1]!.felder, ["zubehoer[1]", "zubehoer.achsabstand_mm", "zubehoer[0].name"]);
  assert.deepEqual(e.regel.zubehoer[0]!["test_zusatz"], [1]);
  assert.equal(e.regel.belege.length, 2, "Belege selbst bleiben");
  assert.deepEqual(verwaisteBelegVerweise(e.regel), []);
  assert.equal(zubehoerEntfernen(r, 9).regel, r);
});

test("Verwaiste Verweise werden erkannt und beim Umordnen nicht umgedeutet", () => {
  assert.equal(zubehoerIndexVon("zubehoer[12].name"), 12);
  assert.equal(zubehoerIndexVon("zubehoer.name"), null);
  assert.equal(zubehoerIndexVon("mindestversatz_mm"), null);
  const r: Verlegeregel = { ...regel(), belege: [{ felder: ["zubehoer[5].name", "zubehoer[2]"], titel: "Testbeleg" }] };
  assert.deepEqual(verwaisteBelegVerweise(r), [{ beleg: 0, feld: "zubehoer[5].name" }]);
  const e = zubehoerEntfernen(r, 0);
  assert.deepEqual(e.regel.belege[0]!.felder, ["zubehoer[5].name", "zubehoer[1]"]);
  assert.deepEqual(verwaisteBelegVerweise(e.regel), [{ beleg: 0, feld: "zubehoer[5].name" }]);
  const b = belegeNachZubehoerAenderung(r.belege, 3, (alt) => alt);
  assert.deepEqual(b.belege, r.belege);
});

test("Belege: Feldliste nur an Komma und Strichpunkt trennen; Titel oder Adresse nötig", () => {
  assert.deepEqual(parseBelegFelder(" mindestversatz_mm, zubehoer[0].verbrauch (Test Zusatz); deckmass ,, deckmass "), [
    "mindestversatz_mm",
    "zubehoer[0].verbrauch (Test Zusatz)",
    "deckmass",
  ]);
  assert.deepEqual(parseBelegFelder("  "), []);
  assert.equal(belegBrauchbar({ titel: "Testbeleg" }), true);
  assert.equal(belegBrauchbar({ url: "https://example.invalid" }), true);
  assert.equal(belegBrauchbar({ titel: " ", url: null }), false);
});

test("Speichern verliert nichts: geänderter Satz übersteht den Parser des Servers samt Zusatzfeldern", () => {
  const r = regel();
  const geaendert = mitWert(zubehoerTauschen(r, 0, 2).regel, "randabstand_mm", 12);
  const gelesen = leseVerlegeregel(JSON.parse(JSON.stringify(geaendert)), { id: r.id });
  assert.deepEqual(gelesen, geaendert);
  assert.deepEqual(zusatzfelder(gelesen), [{ feld: "test_zusatzfeld", wert: { tief: [1, null] } }]);
});

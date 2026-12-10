import assert from "node:assert/strict";
import { test } from "node:test";
import {
  anwendungName,
  belegeFuerFeld,
  belegFuerFeld,
  bereichVon,
  feldText,
  gewaehlteRegel,
  jeDickeVon,
  ZUBEHOER_BEKANNTE_FELDER,
  ZUBEHOER_ZUSATZ_FELDER,
  zubehoerMaterialId,
  leseVerlegeregel,
  leseVerlegeregeln,
  massText,
  massVon,
  querschnittText,
  querschnittVon,
  regelnFuerMaterial,
  unbekannteMaterialien,
  unsicherText,
  verbrauchText,
  verlegeregelId,
  wertText,
  zahlVon,
  zusatzfelder,
} from "./verlegeregeln.ts";

// Alle Angaben in dieser Datei sind künstliche Testwerte ohne fachliche Bedeutung.

/** Künstlicher Regelsatz im vermuteten Aufbau der Seed-Datei. */
function testsatz(): Record<string, unknown> {
  return {
    material_ids: ["testmaterial-a", "testmaterial-b"],
    produkt: "Testplatte Größe 1",
    hersteller: "Testhersteller",
    anwendung: "boden",
    mindestversatz_mm: 11,
    mindestlaenge_reststueck_mm: null,
    randabstand_mm: 12,
    fugenbreite_mm: { min: 1, max: 2 },
    kreuzfugen_erlaubt: false,
    verband: "Testverband",
    kante: null,
    deckmass: { l_mm: 100, b_mm: 50 },
    aussenmass: { l_mm: 101, b_mm: null },
    deckmass_je_dicke_mm: { "20": { l_mm: 100, b_mm: 50 }, "10": { l_mm: 99, b_mm: 49 } },
    zubehoer: [
      {
        name: "Testschraube",
        art: "schraube",
        querschnitt_mm: [3, 4],
        laenge_mm: 30,
        achsabstand_mm: 13,
        abstand_wand_mm: null,
        verbrauch: { wert: 5, einheit: "Stück/m²" },
        hinweis: "Testhinweis zum Zubehör",
        test_zusatz: "bleibt",
      },
    ],
    hinweise: ["Testhinweis 1", "Testhinweis 2"],
    belege: [
      { felder: ["mindestversatz_mm", "deckmass"], url: "https://example.invalid/test", titel: "Testbeleg", zitat: "Testzitat" },
      { felder: ["zubehoer[0].achsabstand_mm"], url: "kein link", titel: "Testbeleg 2", zitat: null },
    ],
    unsicher: "Testunsicherheit",
    test_unbekanntes_feld: { a: [1, null, "x"] },
  };
}

test("leseVerlegeregel: verlustfrei, id abgeleitet und stabil, leere Werte bleiben null", () => {
  const roh = testsatz();
  const r = leseVerlegeregel(roh);
  assert.equal(r.id, "vr-testhersteller-testplatte-groesse-1-boden");
  assert.equal(leseVerlegeregel(testsatz()).id, r.id, "gleiche Angaben, gleiche Kennung");
  // Alles aus der Datei steht unverändert im Ergebnis.
  for (const [feld, wert] of Object.entries(roh)) assert.deepEqual(r[feld], wert, feld);
  assert.equal(r.mindestlaenge_reststueck_mm, null);
  assert.equal(zahlVon(r.mindestlaenge_reststueck_mm), null, "leer ist nicht 0");
  assert.equal(r.zubehoer[0]!["test_zusatz"], "bleibt");
  // Ein zweites Einlesen (z. B. Speichern über PUT) ändert nichts.
  assert.deepEqual(leseVerlegeregel(r), r);
  assert.deepEqual(leseVerlegeregel(JSON.parse(JSON.stringify(r))), r);
});

test("leseVerlegeregel: eigene id, Vorgabe aus dem Pfad, Verwaltungsfelder fallen weg", () => {
  assert.equal(leseVerlegeregel({ ...testsatz(), id: " eigene-id " }).id, "eigene-id");
  assert.equal(leseVerlegeregel({ ...testsatz(), id: "a" }, { id: "b" }).id, "b");
  const r = leseVerlegeregel({ ...testsatz(), herkunft: "seed", version: 7, geaendertVon: "x" });
  assert.ok(!("herkunft" in r) && !("version" in r) && !("geaendertVon" in r));
  assert.equal(verlegeregelId({}), "vr-ohne-angabe");
  assert.equal(verlegeregelId({ hersteller: "Tëst & Söhne", produkt: "Größe/2", anwendung: "wand" }), "vr-test-soehne-groesse-2-wand");
  assert.ok(verlegeregelId({ produkt: "x".repeat(300) }).length <= 100);
});

test("leseVerlegeregel: tolerant bei fehlenden Feldern und unerwarteten Formen", () => {
  const leer = leseVerlegeregel({});
  assert.deepEqual(leer, {
    id: "vr-ohne-angabe",
    material_ids: [],
    produkt: null,
    hersteller: null,
    anwendung: null,
    zubehoer: [],
    hinweise: [],
    belege: [],
  });

  const r = leseVerlegeregel({
    hersteller: "Testhersteller",
    produkt: "Testplatte",
    anwendung: "Boden",
    material_ids: "testmaterial-a",
    fugenbreite_mm: "ca. 2 bis 3",
    zubehoer: { name: "kein Array" },
    hinweise: "ein einzelner Testhinweis",
    belege: ["https://example.invalid/a", "Testprospekt", { felder: "randabstand_mm, verband", titel: "T" }],
  });
  assert.equal(r.anwendung, "boden");
  assert.deepEqual(r.material_ids, ["testmaterial-a"]);
  assert.equal(r.fugenbreite_mm, "ca. 2 bis 3", "unerwartete Form bleibt erhalten");
  assert.equal(feldText(r, "fugenbreite_mm"), "ca. 2 bis 3");
  assert.equal(zahlVon(r.fugenbreite_mm), null, "Text wird nicht in eine Zahl umgedeutet");
  assert.deepEqual(r.zubehoer, []);
  assert.deepEqual(r["zubehoer_unerwartet"], { name: "kein Array" });
  assert.deepEqual(r.hinweise, ["ein einzelner Testhinweis"]);
  assert.deepEqual(r.belege, [
    { felder: [], url: "https://example.invalid/a" },
    { felder: [], titel: "Testprospekt" },
    { felder: ["randabstand_mm", "verband"], titel: "T" },
  ]);
  assert.deepEqual(
    zusatzfelder(r).map((z) => z.feld),
    ["zubehoer_unerwartet"],
  );

  assert.equal(leseVerlegeregel({ anwendung: "fassade" }).anwendung, "fassade", "unbekannte Anwendung bleibt");
  assert.equal(anwendungName({ anwendung: "fassade" }), "fassade");
  assert.equal(anwendungName({ anwendung: null }), "Anwendung nicht angegeben");
});

test("leseVerlegeregel und leseVerlegeregeln lehnen nur klar Falsches ab", () => {
  assert.throws(() => leseVerlegeregel("text"), /muss ein Objekt sein/);
  assert.throws(() => leseVerlegeregel([]), /muss ein Objekt sein/);
  assert.throws(() => leseVerlegeregel({ material_ids: { a: 1 } }), /material_ids/);
  assert.throws(() => leseVerlegeregel({ material_ids: [{}] }), /material_ids/);
  assert.throws(() => leseVerlegeregeln({ a: 1 }), /Liste von Regelsätzen/);
  assert.throws(() => leseVerlegeregeln("x"), /Liste von Regelsätzen/);

  const e = leseVerlegeregeln([testsatz(), 5, null, { hersteller: "Testhersteller", produkt: "Zweite Testplatte" }]);
  assert.equal(e.regeln.length, 2);
  assert.equal(e.fehler.length, 2);
  assert.match(e.fehler[0]!, /Regelsatz 2: .*Objekt/);
  assert.match(e.fehler[1]!, /Regelsatz 3/);

  assert.equal(leseVerlegeregeln({ verlegeregeln: [testsatz()] }).regeln.length, 1);
});

test("leseVerlegeregeln: doppelte abgeleitete Kennungen bekommen eine Nummer, doppelte eigene sind ein Fehler", () => {
  const e = leseVerlegeregeln([testsatz(), testsatz(), testsatz()]);
  assert.deepEqual(
    e.regeln.map((r) => r.id),
    [
      "vr-testhersteller-testplatte-groesse-1-boden",
      "vr-testhersteller-testplatte-groesse-1-boden-2",
      "vr-testhersteller-testplatte-groesse-1-boden-3",
    ],
  );
  assert.equal(e.hinweise.length, 2);
  assert.deepEqual(e.fehler, []);

  const f = leseVerlegeregeln([{ id: "x" }, { id: "x" }]);
  assert.equal(f.regeln.length, 1);
  assert.match(f.fehler[0]!, /mehrfach/);
});

test("regelnFuerMaterial: nach Material, mit Anwendung zuerst die genaue, dann die ohne Angabe", () => {
  const regeln = [
    leseVerlegeregel({ id: "wand", material_ids: ["m1"], anwendung: "wand" }),
    leseVerlegeregel({ id: "allgemein", material_ids: ["m1", "m2"] }),
    leseVerlegeregel({ id: "boden", material_ids: ["m1"], anwendung: "boden" }),
    leseVerlegeregel({ id: "fremd", material_ids: ["m3"], anwendung: "boden" }),
    leseVerlegeregel({ id: "ohne", material_ids: [] }),
  ];
  const ids = (l: { id: string }[]): string[] => l.map((r) => r.id);
  assert.deepEqual(ids(regelnFuerMaterial(regeln, "m1")), ["wand", "allgemein", "boden"]);
  assert.deepEqual(ids(regelnFuerMaterial(regeln, "m1", "boden")), ["boden", "allgemein"]);
  assert.deepEqual(ids(regelnFuerMaterial(regeln, "m1", "dach")), ["allgemein"]);
  assert.deepEqual(ids(regelnFuerMaterial(regeln, "m2", "wand")), ["allgemein"]);
  assert.deepEqual(ids(regelnFuerMaterial(regeln, "gibt-es-nicht")), []);
  assert.deepEqual(unbekannteMaterialien(regeln[1]!, (id) => id === "m1"), ["m2"]);
});

test("belegFuerFeld: genauer Feldname, Teilfelder und Zubehör", () => {
  const r = leseVerlegeregel(testsatz());
  assert.equal(belegFuerFeld(r, "mindestversatz_mm")?.titel, "Testbeleg");
  assert.equal(belegFuerFeld(r, "deckmass.l_mm")?.titel, "Testbeleg");
  assert.equal(belegFuerFeld(r, "randabstand_mm"), undefined);
  assert.equal(belegFuerFeld(r, "deckmass_je_dicke_mm"), undefined, "ähnlicher Name ist kein Treffer");
  assert.equal(belegFuerFeld(r, "zubehoer[0]")?.titel, "Testbeleg 2");
  assert.equal(belegFuerFeld(r, "zubehoer")?.titel, "Testbeleg 2");
  assert.equal(belegFuerFeld(r, "zubehoer[1]"), undefined);
  assert.deepEqual(
    belegeFuerFeld(r, "deckmass").map((t) => t.index),
    [0],
  );
});

test("Werte lesen und anzeigen: nichts wird geschätzt, Unerwartetes wird Text", () => {
  assert.equal(zahlVon(0), 0);
  assert.equal(zahlVon("3"), null);
  assert.equal(zahlVon(null), null);
  assert.deepEqual(bereichVon(2), { min: 2, max: 2 });
  assert.deepEqual(bereichVon([1, 2]), { min: 1, max: 2 });
  assert.deepEqual(bereichVon({ von: 1, bis: null }), { min: 1, max: null });
  assert.equal(bereichVon({ l_mm: 1 }), null);
  assert.equal(bereichVon("1-2"), null);
  assert.deepEqual(massVon({ l_mm: 100, b_mm: null }), { l_mm: 100, b_mm: null });
  assert.equal(massVon({ l_mm: null, b_mm: null }), null);
  assert.deepEqual(querschnittVon([3, 4]), { b: 3, h: 4 });
  assert.deepEqual(querschnittVon({ b: 3, h: null }), { b: 3, h: null });
  assert.equal(querschnittVon([null, null]), null);

  assert.equal(wertText(null), null);
  assert.equal(wertText(undefined), null);
  assert.equal(wertText("  "), null);
  assert.equal(wertText(0, "mm"), "0 mm");
  assert.equal(wertText(1.5, "mm"), "1,5 mm");
  assert.equal(wertText(true), "ja");
  assert.equal(wertText({ min: 1, max: 2 }, "mm"), "1 – 2 mm");
  assert.equal(wertText({ min: 1, max: null }, "mm"), "ab 1 mm");
  assert.equal(wertText(["a", 2]), "a, 2");
  assert.equal(wertText({ x: 1, y: null }), "x: 1; y: nicht angegeben");
  assert.equal(massText({ l_mm: 100, b_mm: 50 }), "100 × 50 mm");
  assert.equal(massText({ l_mm: 100, b_mm: null }), "100 × ? mm");
  assert.equal(massText({ l_mm: null, b_mm: null }), null);
  assert.equal(massText(null), null);
  assert.equal(massText("100 x 50"), "100 x 50");
  assert.equal(querschnittText([3, 4]), "3 × 4 mm");
  assert.equal(querschnittText([null, null]), null);
  assert.equal(querschnittText("rund"), "rund");
  assert.equal(verbrauchText({ wert: 5, einheit: "Stück/m²" }), "5 Stück/m²");
  assert.equal(verbrauchText({ wert: null, einheit: "Stück/m²" }), null);

  const r = leseVerlegeregel(testsatz());
  assert.equal(feldText(r, "mindestversatz_mm"), "11 mm");
  assert.equal(feldText(r, "mindestlaenge_reststueck_mm"), null);
  assert.equal(feldText(r, "fugenbreite_mm"), "1 – 2 mm");
  assert.equal(feldText(r, "kreuzfugen_erlaubt"), "nein");
  assert.equal(feldText(r, "kante"), null);
  assert.equal(feldText(r, "aussenmass"), "101 × ? mm");
  assert.deepEqual(
    jeDickeVon(r.deckmass_je_dicke_mm)?.map((d) => d.dicke_mm),
    [10, 20],
  );
  assert.equal(jeDickeVon("text"), null);
  assert.equal(jeDickeVon({ duenn: 1 }), null);
  assert.deepEqual(
    zusatzfelder(r).map((z) => z.feld),
    ["test_unbekanntes_feld"],
  );

  assert.equal(unsicherText(r), "Testunsicherheit");
  assert.equal(unsicherText({ unsicher: null }), null);
  assert.equal(unsicherText({ unsicher: "" }), null);
  assert.equal(unsicherText({ unsicher: false }), null);
  assert.match(unsicherText({ unsicher: true })!, /unsicher/);
});

test("Zubehör: optionale benannte Felder bleiben verlustfrei erhalten; fehlen sie, wird nichts ergänzt", () => {
  const r = leseVerlegeregel({
    hersteller: "Testhersteller",
    produkt: "Testplatte Größe 2",
    anwendung: "boden",
    zubehoer: [
      { name: "Testleiste", art: "leiste", material_id: " testmaterial-leiste ", stossfuge_mm: 3, mindestlaenge_mm: 250, mindestversatz_mm: null },
      { name: "Testkleber", art: "kleber" },
    ],
  });
  const [leiste, kleber] = r.zubehoer;
  // Werte unverändert (auch der Leerraum und null bleiben, wie sie in der Datei stehen).
  assert.equal(leiste!.material_id, " testmaterial-leiste ");
  assert.equal(leiste!.stossfuge_mm, 3);
  assert.equal(leiste!.mindestlaenge_mm, 250);
  assert.equal(leiste!.mindestversatz_mm, null);
  assert.equal(zubehoerMaterialId(leiste), "testmaterial-leiste");
  // Ohne die Felder: nichts hinzugefügt, keine Zuordnung.
  assert.deepEqual(Object.keys(kleber!), ["name", "art"]);
  assert.equal(zubehoerMaterialId(kleber), null);
  assert.equal(zubehoerMaterialId({ material_id: 7 }), null);
  // Zweites Einlesen ändert nichts mehr.
  assert.deepEqual(leseVerlegeregel(JSON.parse(JSON.stringify(r))).zubehoer, r.zubehoer);
  // Die Felder gelten als bekannt (keine Anzeige als Zusatzfeld).
  for (const f of ["material_id", ...ZUBEHOER_ZUSATZ_FELDER.map((x) => x.feld)]) assert.ok(ZUBEHOER_BEKANNTE_FELDER.includes(f), f);
});

test("gewaehlteRegel: gewählte Kennung, sonst der erste passende Regelsatz", () => {
  const a = { id: "vr-a" };
  const b = { id: "vr-b" };
  assert.equal(gewaehlteRegel([a, b]), a);
  assert.equal(gewaehlteRegel([a, b], null), a);
  assert.equal(gewaehlteRegel([a, b], "vr-b"), b);
  // Kennung, die nicht (mehr) passt: zurück zur Vorgabe.
  assert.equal(gewaehlteRegel([a, b], "vr-weg"), a);
  assert.equal(gewaehlteRegel([], "vr-a"), null);
});

test("belegeFuerFeld: Zusatz in Klammern wird überlesen, Zubehör ohne Nummer gilt für jedes Zubehör", async () => {
  const { belegeFuerFeld } = await import("./verlegeregeln.ts");
  const regel = {
    belege: [
      { felder: ["hinweise (Spachtelfuge)"], url: null, titel: "A", zitat: null },
      { felder: ["zubehoer.achsabstand_mm (Klammern 80–100 mm)"], url: null, titel: "B", zitat: null },
      { felder: ["mindestversatz_mm"], url: null, titel: "C", zitat: null },
    ],
  } as never;
  assert.deepEqual(belegeFuerFeld(regel, "hinweise").map((t) => t.index), [0]);
  assert.deepEqual(belegeFuerFeld(regel, "zubehoer[2]").map((t) => t.index), [1]);
  assert.deepEqual(belegeFuerFeld(regel, "zubehoer[0].achsabstand_mm").map((t) => t.index), [1]);
  assert.deepEqual(belegeFuerFeld(regel, "randabstand_mm").map((t) => t.index), []);
});

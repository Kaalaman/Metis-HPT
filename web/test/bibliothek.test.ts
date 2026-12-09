import assert from "node:assert/strict";
import { test } from "node:test";
import { aufbauKennzahlen, type Material, type MaterialRecord } from "../../shared/library.ts";
import {
  aenderbareZusatzfelder,
  allesLeer,
  fehlVermerk,
  feldName,
  filterAktiv,
  filtereMaterialien,
  fmtDicken,
  fmtSpanne,
  fmtWert,
  formatNamen,
  gruppeOffen,
  gruppiereNachKategorie,
  hauptwert,
  KEIN_FILTER,
  kennzahlenAnzeige,
  leeresMaterial,
  normalisiere,
  ohneVerwaltung,
  parseDicken,
  parseFelder,
  passtZurSuche,
  quelleFuer,
  schichtR,
  sichereUrl,
  verwendetIn,
  zusatzwerte,
} from "../src/views/bibliothek/logik.ts";

/** Offensichtlich künstliche Testdaten – keine echten Kennwerte. */
function testmaterial(teil: Partial<MaterialRecord> & { id: string }): MaterialRecord {
  return {
    ...leeresMaterial(),
    name: "Testmaterial " + teil.id,
    herkunft: "seed",
    geaendert: false,
    version: 1,
    geaendertVon: "Test",
    geaendertAm: "2026-01-01T00:00:00.000Z",
    ...teil,
  } as MaterialRecord;
}

test("fmtWert: leer ist „–“, niemals 0", () => {
  assert.equal(fmtWert(null), "–");
  assert.equal(fmtWert(undefined), "–");
  assert.equal(fmtWert(Number.NaN), "–");
  assert.equal(fmtWert(0), "0");
  assert.equal(fmtWert(0.0123), "0,0123");
  assert.equal(fmtWert(12.5), "12,5");
  assert.equal(fmtWert(11000), "11.000");
  assert.equal(fmtWert(1.23456, 2), "1,23");
});

test("fmtSpanne: Bereich, Einzelwert, leer", () => {
  assert.equal(fmtSpanne(1, 9), "1 – 9");
  assert.equal(fmtSpanne(7, 7), "7");
  assert.equal(fmtSpanne(null, 7), "7");
  assert.equal(fmtSpanne(7, null), "7");
  assert.equal(fmtSpanne(null, null), "–");
  assert.equal(fmtSpanne(undefined, undefined), "–");
});

test("hauptwert: nur Bereich wird als Bereich gezeigt, es wird nichts gemittelt", () => {
  const nurBereich = testmaterial({ id: "a", rohdichte_min_kg_m3: 11, rohdichte_max_kg_m3: 99 });
  const h = hauptwert(nurBereich, "rohdichte_kg_m3");
  assert.equal(h.wert, null);
  assert.equal(h.nurBereich, true);
  assert.equal(h.text, "11 – 99");

  const mitWert = testmaterial({ id: "b", rohdichte_kg_m3: 77, rohdichte_min_kg_m3: 11, rohdichte_max_kg_m3: 99 });
  const h2 = hauptwert(mitWert, "rohdichte_kg_m3");
  assert.equal(h2.nurBereich, false);
  assert.equal(h2.text, "77");
  assert.deepEqual([h2.min, h2.max], [11, 99]);

  const leer = hauptwert(testmaterial({ id: "c" }), "lambda_w_mk");
  assert.equal(leer.nurBereich, false);
  assert.equal(leer.text, "–");

  const lam = hauptwert(testmaterial({ id: "d", lambda_min_w_mk: 0.111, lambda_max_w_mk: 0.999 }), "lambda_w_mk");
  assert.equal(lam.text, "0,111 – 0,999");
  assert.equal(lam.nurBereich, true);
});

test("zusatzwerte: bekannte mit Beschriftung, Tabelle je Dicke, ja/nein, unbekannte mit Feldname", () => {
  const m = testmaterial({
    id: "z",
    dyn_steifigkeit_mn_m3: { "30": 222, "20": 111 },
    dampfdicht: true,
    lambda_nennwert_w_mk: 0.555,
    r_m2k_w: null,
    testfeld_xyz: "frei",
    testobjekt: { a: 1 },
  });
  const z = zusatzwerte(m);
  assert.deepEqual(
    z.map((x) => x.feld),
    ["lambda_nennwert_w_mk", "dampfdicht", "dyn_steifigkeit_mn_m3", "testfeld_xyz", "testobjekt"],
  );
  const dyn = z.find((x) => x.feld === "dyn_steifigkeit_mn_m3")!;
  assert.equal(dyn.name, "Dynamische Steifigkeit");
  assert.equal(dyn.einheit, "MN/m³");
  assert.deepEqual(dyn.anzeige, {
    art: "tabelle",
    zeilen: [
      { dicke_mm: 20, wert: 111 },
      { dicke_mm: 30, wert: 222 },
    ],
  });
  assert.deepEqual(z.find((x) => x.feld === "dampfdicht")!.anzeige, { art: "janein", wert: true });
  const frei = z.find((x) => x.feld === "testfeld_xyz")!;
  assert.equal(frei.bekannt, false);
  assert.equal(frei.name, "testfeld_xyz");
  assert.deepEqual(z.find((x) => x.feld === "testobjekt")!.anzeige, { art: "text", wert: '{"a":1}' });
  // Verwaltungs- und Hauptfelder sind keine Zusatzwerte.
  assert.ok(!z.some((x) => ["herkunft", "version", "name", "preis"].includes(x.feld)));
});

test("aenderbareZusatzfelder: nur einfache Zahlen (oder leer), keine Tabellen, kein dampfdicht", () => {
  const m = testmaterial({ id: "y", lambda_nennwert_w_mk: 0.555, r_m2k_w: null, dyn_steifigkeit_mn_m3: { "20": 111 }, dampfdicht: false });
  assert.deepEqual(
    aenderbareZusatzfelder(m).map((x) => [x.feld, x.wert]),
    [
      ["lambda_nennwert_w_mk", 0.555],
      ["r_m2k_w", null],
    ],
  );
});

test("Quellen: Zuordnung zum Feld, auch über Kurzschreibweisen", () => {
  const m = testmaterial({
    id: "q",
    quellen: [
      { titel: "Testquelle A", url: "https://example.invalid/a", felder: ["lambda_w_mk", "rohdichte_min", "rohdichte_max"] },
      { titel: "Testquelle B", url: "", felder: ["mu_min"] },
    ],
  });
  assert.equal(quelleFuer(m, "lambda_w_mk")?.titel, "Testquelle A");
  assert.equal(quelleFuer(m, "rohdichte_kg_m3", "rohdichte_min_kg_m3")?.titel, "Testquelle A");
  assert.equal(quelleFuer(m, "mu_min", "mu_max")?.titel, "Testquelle B");
  assert.equal(quelleFuer(m, "c_j_kgk"), undefined);
  assert.equal(feldName("lambda_w_mk"), "λ");
  assert.equal(feldName("rohdichte_min"), "Rohdichte von");
  assert.equal(feldName("dyn_steifigkeit_mn_m3"), "Dynamische Steifigkeit");
  assert.equal(feldName("irgendwas"), "irgendwas");
  assert.deepEqual(parseFelder(" lambda_w_mk, mu_min;mu_max  "), ["lambda_w_mk", "mu_min", "mu_max"]);
  assert.deepEqual(parseFelder(""), []);
});

test("sichereUrl lässt nur http(s) durch", () => {
  assert.equal(sichereUrl("https://example.invalid/x?y=1"), "https://example.invalid/x?y=1");
  assert.equal(sichereUrl(" http://example.invalid "), "http://example.invalid");
  assert.equal(sichereUrl("javascript:alert(1)"), null);
  assert.equal(sichereUrl("example.invalid"), null);
  assert.equal(sichereUrl(""), null);
  assert.equal(sichereUrl(null), null);
});

test("Dickenliste lesen und schreiben", () => {
  assert.deepEqual(parseDicken("20; 30"), [20, 30]);
  assert.deepEqual(parseDicken("30 / 20 / 20"), [20, 30]);
  assert.deepEqual(parseDicken("12,5; 0.25"), [0.25, 12.5]);
  assert.deepEqual(parseDicken("  "), []);
  assert.equal(parseDicken("20; abc"), null);
  assert.equal(parseDicken("0"), null);
  assert.equal(parseDicken("-5"), null);
  assert.equal(fmtDicken([12.5, 20]), "12,5; 20");
  assert.equal(fmtDicken([]), "–");
  assert.equal(fmtDicken(null), "–");
  // Was geschrieben wird, lässt sich wieder lesen.
  assert.deepEqual(parseDicken(fmtDicken([0.25, 12.5, 100])), [0.25, 12.5, 100]);
});

test("formatNamen je Verlegeart", () => {
  assert.deepEqual(formatNamen("stein"), { l: "Länge", b: "Höhe", d: "Wanddicke" });
  assert.deepEqual(formatNamen("lattung"), { l: "Lieferlänge", b: "Breite", d: "Höhe" });
  assert.deepEqual(formatNamen("profil"), { l: "Lieferlänge", b: "Breite", d: "Höhe" });
  assert.equal(formatNamen("platten").d, "Dicken");
  assert.equal(formatNamen(null).l, "Länge");
});

test("Suche: Name, Hersteller, Kategorie, Kennung; ohne Rücksicht auf Groß/Klein und Umlaute", () => {
  const m = testmaterial({ id: "test-daemm-1", name: "Testmaterial Dämmplatte", kategorie: "Testkategorie Grün", hersteller: "Testhersteller Müßig" });
  assert.equal(passtZurSuche(m, ""), true);
  assert.equal(passtZurSuche(m, "DÄMM"), true);
  assert.equal(passtZurSuche(m, "dammplatte"), true);
  assert.equal(passtZurSuche(m, "mussig"), true);
  assert.equal(passtZurSuche(m, "grun testmaterial"), true);
  assert.equal(passtZurSuche(m, "test-daemm"), true);
  assert.equal(passtZurSuche(m, "dämm fehlt"), false);
  assert.equal(normalisiere("Größe"), "grosse");
});

test("Filter: Bereich, eigene, Verlegeart, Preis, geändert", () => {
  const liste = [
    testmaterial({ id: "1", bereich: "massiv", verlegeart: "stein" }),
    testmaterial({ id: "2", bereich: "daemmung", verlegeart: "platten", preis: { wert: 1, einheit: "€/m²", stand: null, quelle_url: null } }),
    testmaterial({ id: "3", bereich: "daemmung", verlegeart: "platten", geaendert: true, preis: { wert: null, einheit: "€/m²", stand: null, quelle_url: null } }),
    testmaterial({ id: "4", herkunft: "nutzer", verlegeart: null }),
  ];
  const ids = (f: Partial<typeof KEIN_FILTER>) => filtereMaterialien(liste, { ...KEIN_FILTER, ...f }).map((m) => m.id);
  assert.deepEqual(ids({}), ["1", "2", "3", "4"]);
  assert.deepEqual(ids({ bereich: "daemmung" }), ["2", "3"]);
  assert.deepEqual(ids({ bereich: "eigene" }), ["4"]);
  assert.deepEqual(ids({ verlegeart: "platten" }), ["2", "3"]);
  assert.deepEqual(ids({ nurMitPreis: true }), ["2"]);
  assert.deepEqual(ids({ nurGeaenderte: true }), ["3"]);
  assert.deepEqual(ids({ bereich: "daemmung", nurMitPreis: true, suche: "testmaterial 2" }), ["2"]);
  assert.equal(filterAktiv(KEIN_FILTER), false);
  assert.equal(filterAktiv({ ...KEIN_FILTER, suche: "  " }), false);
  assert.equal(filterAktiv({ ...KEIN_FILTER, nurMitPreis: true }), true);
});

test("Gruppen nach Kategorie, alphabetisch", () => {
  const g = gruppiereNachKategorie([
    testmaterial({ id: "1", name: "Testmaterial B", kategorie: "Zeta" }),
    testmaterial({ id: "2", name: "Testmaterial Ä", kategorie: "alpha" }),
    testmaterial({ id: "3", name: "Testmaterial A", kategorie: "Zeta" }),
    testmaterial({ id: "4", name: "Testmaterial C", kategorie: "" }),
  ]);
  assert.deepEqual(
    g.map((x) => [x.name, x.eintraege.map((m) => m.id)]),
    [
      ["alpha", ["2"]],
      ["Sonstiges", ["4"]],
      ["Zeta", ["3", "1"]],
    ],
  );
});

test("gruppeOffen: Wahl des Nutzers geht vor, sonst Auswahl oder überschaubare Treffer", () => {
  assert.equal(gruppeOffen(undefined, false, false, 400), false);
  assert.equal(gruppeOffen(undefined, true, false, 400), true);
  assert.equal(gruppeOffen(undefined, false, true, 12), true);
  assert.equal(gruppeOffen(undefined, false, true, 400), false);
  assert.equal(gruppeOffen(false, true, true, 5), false);
  assert.equal(gruppeOffen(true, false, false, 400), true);
});

test("Kennzahlen eines Aufbaus: fehlende Werte werden gemeldet, „kein Wert“ bleibt leer", () => {
  const mats = new Map<string, Material>([
    ["voll", testmaterial({ id: "voll", rohdichte_kg_m3: 1000, lambda_w_mk: 0.5, mu_min: 10, mu_max: 20 })],
    ["leer", testmaterial({ id: "leer" })],
  ]);
  const von = (id: string) => mats.get(id);

  const gemischt = { schichten: [{ materialId: "voll", dicke_mm: 100 }, { materialId: "leer", dicke_mm: 50 }, { materialId: "gibtsnicht", dicke_mm: 10 }] };
  const k = kennzahlenAnzeige(aufbauKennzahlen(gemischt, von), 3);
  assert.equal(k.dicke_mm, 160);
  assert.equal(k.flaechengewicht.wert, 100);
  assert.equal(k.flaechengewicht.fehlend, 2);
  assert.equal(k.r.wert, 0.2);
  assert.equal(k.r.fehlend, 2);
  assert.deepEqual(k.sd, { min: 1, max: 2, fehlend: 2 });
  assert.equal(fehlVermerk(k.r.fehlend, 3, "λ"), "2 von 3 Schichten ohne λ nicht mitgerechnet");

  const ohne = { schichten: [{ materialId: "leer", dicke_mm: 50 }] };
  const k2 = kennzahlenAnzeige(aufbauKennzahlen(ohne, von), 1);
  assert.equal(k2.dicke_mm, 50);
  assert.equal(k2.flaechengewicht.wert, null);
  assert.equal(k2.r.wert, null);
  assert.deepEqual(k2.sd, { min: null, max: null, fehlend: 1 });
  assert.equal(fmtWert(k2.r.wert), "–");
  assert.equal(fehlVermerk(k2.r.fehlend, 1, "λ"), "keine Schicht hat λ");

  const nichts = kennzahlenAnzeige(aufbauKennzahlen({ schichten: [] }, von), 0);
  assert.equal(nichts.dicke_mm, null);
  assert.equal(nichts.r.wert, null);
  assert.equal(fehlVermerk(0, 0, "λ"), "");

  const komplett = kennzahlenAnzeige(aufbauKennzahlen({ schichten: [{ materialId: "voll", dicke_mm: 100 }] }, von), 1);
  assert.equal(komplett.r.fehlend, 0);
  assert.equal(fehlVermerk(komplett.r.fehlend, 1, "λ"), "");
});

test("schichtR und verwendetIn", () => {
  assert.equal(schichtR(100, { lambda_w_mk: 0.5 }), 0.2);
  assert.equal(schichtR(100, { lambda_w_mk: null }), null);
  assert.equal(schichtR(100, { lambda_w_mk: 0 }), null);
  assert.equal(schichtR(100, undefined), null);
  const aufbauten = [
    { id: "a", schichten: [{ materialId: "x", dicke_mm: 1 }] },
    { id: "b", schichten: [{ materialId: "y", dicke_mm: 1 }] },
    { id: "c", schichten: [{ materialId: "y", dicke_mm: 1 }, { materialId: "x", dicke_mm: 2 }] },
  ];
  assert.deepEqual(verwendetIn(aufbauten, "x").map((a) => a.id), ["a", "c"]);
  assert.deepEqual(verwendetIn(aufbauten, "z"), []);
});

test("ohneVerwaltung behält alle Stammdaten samt Zusatzfeldern", () => {
  const m = testmaterial({ id: "v", dyn_steifigkeit_mn_m3: { "20": 111 }, testfeld_xyz: "bleibt" });
  const o = ohneVerwaltung(m) as Record<string, unknown>;
  for (const k of ["herkunft", "geaendert", "version", "geaendertVon", "geaendertAm"]) assert.ok(!(k in o), k);
  assert.deepEqual(o["dyn_steifigkeit_mn_m3"], { "20": 111 });
  assert.equal(o["testfeld_xyz"], "bleibt");
  assert.equal(o["id"], "v");
  // Das Original bleibt unberührt.
  assert.equal(m.herkunft, "seed");
});

test("leeresMaterial: keine vorbelegten Zahlen", () => {
  const m = leeresMaterial();
  assert.equal(m.name, "Neues Material");
  assert.equal(m.kategorie, "Sonstiges");
  for (const [k, v] of Object.entries(m)) {
    if (k === "name" || k === "kategorie") continue;
    if (k === "quellen") assert.deepEqual(v, []);
    else assert.equal(v, null, k);
  }
  assert.equal(allesLeer({ wert: null, einheit: "", liste: [] }), true);
  assert.equal(allesLeer({ wert: 0 }), false);
});

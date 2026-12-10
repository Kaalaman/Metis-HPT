import assert from "node:assert/strict";
import { test } from "node:test";
import { INST_HEIZKREIS, INST_LEITUNG, INST_PUNKT, type AuswertungsZeile, type InstElement } from "../../shared/installation/index.ts";
import type { Aufbau, Material } from "../../shared/library.ts";
import {
  bauphysikZeilen,
  berechneKosten,
  berechneMengen,
  berechneZubehoer,
  berechneZubehoerKosten,
  CSV_BOM,
  summiereZubehoer,
  zubehoerZeilen,
  type MengenFlaeche,
} from "../../shared/mengen/index.ts";
import {
  ALLES,
  alleWaehlen,
  bedarf,
  datumFuerDatei,
  exportName,
  flaecheAn,
  flaechenZustand,
  fuehreZusammen,
  gewaehlteFlaechen,
  gewaehlteRaeume,
  installationCsvBlock,
  installationFuerAuswahl,
  instMengeText,
  jeGewerk,
  keineWaehlen,
  leseAuswahl,
  listeCsv,
  listeJson,
  nichtGerechnetTexte,
  ohneKostenText,
  plattenKennzeichen,
  raumId,
  setzeFlaeche,
  setzeFlaechenDesRaums,
  setzeGeschoss,
  setzeGewerk,
  setzeRaum,
  setzeVerschnitt,
  weitereMengen,
  type MatFlaeche,
  type MatRaum,
} from "../src/views/material/logik.ts";

// Nur offensichtlich künstliche Werte.

function flaeche(id: string, geschossId: string, raumKey: string, art = "boden", netto = 10): MatFlaeche {
  return { id, geschossId, raumKey, raumName: "Testraum " + raumKey, name: art, art, netto_m2: netto, aufbauId: null };
}

function raum(geschossId: string, raumKey: string, flaechen: MatFlaeche[]): MatRaum {
  return { geschossId, geschossName: "Testgeschoss " + geschossId, raumKey, name: "Testraum " + raumKey, flaeche_m2: 10, flaechen };
}

const RAEUME: MatRaum[] = [
  raum("g1", "a", [flaeche("f1", "g1", "a"), flaeche("f2", "g1", "a", "wand")]),
  raum("g1", "b", [flaeche("f3", "g1", "b")]),
  raum("g2", "a", [flaeche("f4", "g2", "a")]),
];

const ids = (fs: MatFlaeche[]) => fs.map((f) => f.id);

test("Auswahl: ohne Abwahl zählt alles", () => {
  assert.deepEqual(ids(gewaehlteFlaechen(RAEUME, ALLES)), ["f1", "f2", "f3", "f4"]);
  assert.equal(gewaehlteRaeume(RAEUME, ALLES).length, 3);
});

test("Auswahl: Geschoss, Raum und Fläche abwählen und wieder anwählen", () => {
  let a = setzeGeschoss(ALLES, "g2", false);
  assert.deepEqual(ids(gewaehlteFlaechen(RAEUME, a)), ["f1", "f2", "f3"]);
  a = setzeRaum(a, RAEUME[1]!, false);
  assert.deepEqual(ids(gewaehlteFlaechen(RAEUME, a)), ["f1", "f2"]);
  a = setzeFlaeche(a, "f2", false);
  assert.deepEqual(ids(gewaehlteFlaechen(RAEUME, a)), ["f1"]);
  assert.equal(flaecheAn(a, RAEUME[0]!.flaechen[1]!), false);
  a = setzeFlaeche(setzeFlaeche(a, "f2", false), "f2", true);
  a = setzeGeschoss(a, "g2", true);
  assert.deepEqual(ids(gewaehlteFlaechen(RAEUME, a)), ["f1", "f2", "f4"]);
});

test("Auswahl: gleicher Raumschlüssel in zwei Geschossen bleibt getrennt", () => {
  const a = setzeRaum(ALLES, { geschossId: "g1", raumKey: "a" }, false);
  assert.deepEqual(ids(gewaehlteFlaechen(RAEUME, a)), ["f3", "f4"]);
  assert.notEqual(raumId(RAEUME[0]!), raumId(RAEUME[2]!));
});

test("Auswahl: alle / keine, Flächen eines Raums", () => {
  const keine = keineWaehlen(setzeGeschoss(ALLES, "g1", false), RAEUME);
  assert.deepEqual(gewaehlteFlaechen(RAEUME, keine), []);
  assert.deepEqual(keine.geschosseAus, []);
  assert.equal(gewaehlteFlaechen(RAEUME, alleWaehlen(setzeFlaeche(keine, "f1", false))).length, 4);

  let a = setzeFlaechenDesRaums(ALLES, RAEUME[0]!, false);
  assert.equal(flaechenZustand(RAEUME[0]!, a), "keine");
  assert.deepEqual(ids(gewaehlteFlaechen(RAEUME, a)), ["f3", "f4"]);
  a = setzeFlaeche(a, "f1", true);
  assert.equal(flaechenZustand(RAEUME[0]!, a), "teils");
  a = setzeFlaechenDesRaums(a, RAEUME[0]!, true);
  assert.equal(flaechenZustand(RAEUME[0]!, a), "alle");
});

test("Auswahl: Gewerke und Verschnitt bleiben bei alle/keine erhalten", () => {
  let a = setzeGewerk(setzeVerschnitt(ALLES, "testmaterial", 12.5), "lu", false);
  a = alleWaehlen(keineWaehlen(a, RAEUME));
  assert.deepEqual(a.gewerkeAus, ["lu"]);
  assert.deepEqual(a.verschnitt, { testmaterial: 12.5 });
  assert.deepEqual(setzeVerschnitt(a, "testmaterial", null).verschnitt, {});
  assert.deepEqual(setzeVerschnitt(a, "testmaterial", -1).verschnitt, {});
  assert.deepEqual(setzeVerschnitt(ALLES, "testmaterial", 0).verschnitt, { testmaterial: 0 });
});

test("leseAuswahl: Unbrauchbares fällt weg", () => {
  assert.deepEqual(leseAuswahl(null), ALLES);
  assert.deepEqual(leseAuswahl("x"), ALLES);
  const a = leseAuswahl({ geschosseAus: ["g1", 3], raeumeAus: "nein", flaechenAus: ["f1"], gewerkeAus: ["el", "xx"], verschnitt: { a: 5, b: "7", c: -1 } });
  assert.deepEqual(a, { geschosseAus: ["g1"], raeumeAus: [], flaechenAus: ["f1"], gewerkeAus: ["el"], verschnitt: { a: 5 } });
  const hin = setzeRaum(setzeVerschnitt(ALLES, "m", 3), RAEUME[0]!, false);
  assert.deepEqual(leseAuswahl(JSON.parse(JSON.stringify(hin))), hin);
});

// ---------- Mengen und Kosten über die Auswahl ----------

function testmaterial(teil: Partial<Material>): Material {
  return {
    id: "testmaterial",
    name: "Testmaterial",
    kategorie: "Test",
    hersteller: null,
    rohdichte_kg_m3: null,
    lambda_w_mk: null,
    mu_min: null,
    mu_max: null,
    sd_m: null,
    sd_max_m: null,
    c_j_kgk: null,
    verlegeart: null,
    format: null,
    ergiebigkeit: null,
    preis: null,
    quellen: [],
    hinweis: null,
    ...teil,
  };
}

const MATERIALIEN: Material[] = [
  testmaterial({ id: "t-bahn", name: "Testbahn", verlegeart: "bahn", preis: { wert: 2, einheit: "€/m²", stand: null, quelle_url: null } }),
  testmaterial({ id: "t-platte", name: "Testplatte", verlegeart: "platten" }),
  testmaterial({ id: "t-rolle", name: "Testrolle", verlegeart: "bahn", preis: { wert: 5, einheit: "€/Rolle", stand: null, quelle_url: null } }),
];
const materialVon = (id: string) => MATERIALIEN.find((m) => m.id === id);

function mengenFlaeche(f: MatFlaeche, schichten: string[] | null): MengenFlaeche {
  return {
    id: f.id,
    raumName: f.raumName,
    name: f.name,
    art: f.art,
    netto_m2: f.netto_m2,
    aufbau: schichten ? schichten.map((materialId) => ({ materialId, dicke_mm: 10 })) : null,
  };
}

function rechne(a = ALLES) {
  const gewaehlt = gewaehlteFlaechen(RAEUME, a);
  const aufbau: Record<string, string[] | null> = { f1: ["t-bahn", "t-platte"], f2: null, f3: ["t-bahn", "t-rolle"], f4: ["t-bahn"] };
  const m = berechneMengen(
    gewaehlt.map((f) => mengenFlaeche(f, aufbau[f.id] ?? null)),
    materialVon,
    { verschnitt_prozent: a.verschnitt },
  );
  return { m, k: berechneKosten(m, materialVon) };
}

test("Auswahl wirkt auf Mengen und Kosten; eingestellter Verschnitt hat Vorrang", () => {
  const alle = rechne();
  const bahn = alle.k.zeilen.find((z) => z.materialId === "t-bahn")!;
  assert.equal(bahn.material.netto_m2, 30);
  assert.equal(bahn.material.verschnittQuelle, "keine");
  assert.equal(bahn.kosten, 60);
  assert.deepEqual(
    alle.m.ohneAufbau.map((f) => f.id),
    ["f2"],
  );

  const teil = rechne(setzeVerschnitt(setzeGeschoss(ALLES, "g2", false), "t-bahn", 10));
  const bahn2 = teil.k.zeilen.find((z) => z.materialId === "t-bahn")!;
  assert.equal(bahn2.material.netto_m2, 20);
  assert.equal(bahn2.material.verschnittQuelle, "eingestellt");
  assert.ok(Math.abs(bahn2.kosten! - 44) < 1e-9);
});

test("Fehlende Preise: Text statt 0 €, nicht gerechnete Einheiten mit Grund", () => {
  const { k } = rechne();
  const platte = k.zeilen.find((z) => z.materialId === "t-platte")!;
  assert.equal(platte.kosten, null);
  assert.equal(ohneKostenText(platte), "kein Preis");
  assert.deepEqual(nichtGerechnetTexte(platte.material), ["kg: Rohdichte fehlt", "Stück: Format fehlt"]);
  assert.equal(bedarf(platte.material)?.einheit, "m2");
  assert.deepEqual(
    weitereMengen(platte.material).map((x) => x.einheit),
    ["m3"],
  );
  const rolle = k.zeilen.find((z) => z.materialId === "t-rolle")!;
  assert.equal(rolle.kosten, null);
  assert.match(ohneKostenText(rolle), /Einheit passt nicht/);
  assert.equal(k.ohneKosten, 2);
  assert.equal(k.summe, 60);
});

// ---------- Installation ----------

function zeile(teil: Partial<AuswertungsZeile>): AuswertungsZeile {
  return {
    gewerk: "el",
    gruppe: "Testgruppe",
    bezeichnung: "Testzeile",
    menge: 1,
    einheit: "Stück",
    details: "",
    art: "test_art",
    materialId: null,
    elementIds: ["e1"],
    istSumme: false,
    ...teil,
  };
}

test("fuehreZusammen: gleiche Zeilen addieren, Reihenfolge nach Gewerk", () => {
  const erg = fuehreZusammen([
    [zeile({ gewerk: "wa", bezeichnung: "Testrohr", einheit: "m", menge: 1.25, details: "A" }), zeile({ menge: 2, elementIds: ["e1", "e2"] })],
    [zeile({ menge: 3, elementIds: ["e3"] }), zeile({ gewerk: "wa", bezeichnung: "Testrohr", einheit: "m", menge: 2.5, details: "B" })],
  ]);
  assert.deepEqual(
    erg.map((z) => [z.gewerk, z.bezeichnung, z.menge]),
    [
      ["el", "Testzeile", 5],
      ["wa", "Testrohr", 3.75],
    ],
  );
  assert.deepEqual(erg[0]!.elementIds, ["e1", "e2", "e3"]);
  assert.equal(erg[1]!.details, "A; B");
});

test("fuehreZusammen: Material trennt, einzelne Heizkreise bleiben getrennt, Summen addieren", () => {
  const hk = (id: string, menge: number | null): AuswertungsZeile =>
    zeile({ gewerk: "fb", art: "fb_heizkreis", bezeichnung: "Testkreis", einheit: "m", menge, elementIds: [id], details: menge == null ? "Grund" : "" });
  const summe = (menge: number): AuswertungsZeile =>
    zeile({ gewerk: "fb", art: "fb_heizkreis", bezeichnung: "Summe Heizkreise", einheit: "m", menge, istSumme: true });
  const erg = fuehreZusammen([
    [hk("h1", 10), summe(10), zeile({ materialId: "m1" })],
    [hk("h2", null), summe(0), zeile({ materialId: "m2" })],
  ]);
  const fb = erg.filter((z) => z.gewerk === "fb");
  assert.deepEqual(
    fb.map((z) => [z.bezeichnung, z.menge, z.istSumme]),
    [
      ["Testkreis", 10, false],
      ["Testkreis", null, false],
      ["Summe Heizkreise", 10, true],
    ],
  );
  assert.equal(erg.filter((z) => z.gewerk === "el").length, 2);
});

test("jeGewerk: Summenzeilen und nicht gerechnete Zeilen zählen nicht mit", () => {
  const bloecke = jeGewerk([
    zeile({ menge: 4 }),
    zeile({ bezeichnung: "Testleitung", einheit: "m", menge: 2.5 }),
    zeile({ gewerk: "fb", einheit: "m", menge: 10 }),
    zeile({ gewerk: "fb", einheit: "m", menge: null }),
    zeile({ gewerk: "fb", einheit: "m", menge: 10, istSumme: true }),
  ]);
  assert.deepEqual(
    bloecke.map((b) => [b.gewerk, b.stueck, b.meter, b.offen, b.zeilen.length]),
    [
      ["el", 4, 2.5, 0, 2],
      ["fb", 0, 10, 1, 3],
    ],
  );
  assert.equal(instMengeText(zeile({ menge: null })), "nicht gerechnet");
  assert.equal(instMengeText(zeile({ menge: 3 })), "3");
  assert.equal(instMengeText(zeile({ einheit: "m", menge: 2.5 })), "2,50");
});

function punkt(id: string, geschossId: string, raumKey: string | null, gewerk: "el" | "wa" = "el"): InstElement {
  return {
    id,
    type: INST_PUNKT,
    data: { geschossId, gewerk, art: gewerk === "el" ? "el_steckdose" : "wa_test", name: "Testpunkt", x: 0, y: 0, raumKey, eigenschaften: {} },
  };
}

const ELEMENTE: InstElement[] = [
  punkt("p1", "g1", "a"),
  punkt("p2", "g1", "b"),
  punkt("p3", "g1", null),
  punkt("p4", "g2", "a"),
  punkt("p5", "g2", "a", "wa"),
  punkt("p6", "weg", "a"),
  {
    id: "l1",
    type: INST_LEITUNG,
    data: { geschossId: "g2", gewerk: "el", art: "el_test_leitung", name: "Testleitung", punkte: [{ x: 0, y: 0 }, { x: 300, y: 0 }], eigenschaften: {} },
  },
  {
    id: "h1",
    type: INST_HEIZKREIS,
    data: {
      geschossId: "g2",
      gewerk: "fb",
      name: "Testkreis",
      flaeche: [],
      raumKey: "a",
      verlegeabstand_cm: null,
      randabstand_cm: null,
      muster: "maeander",
      winkel_grad: 0,
      anschluss: null,
      zuleitung: [],
      eigenschaften: {},
    },
  },
];
const QUELLE = { geschosse: [{ id: "g1", name: "Testgeschoss 1" }, { id: "g2", name: "Testgeschoss 2" }], raeume: RAEUME, vielecke: [] };
const stueck = (zeilen: AuswertungsZeile[], gewerk: string): number =>
  zeilen.filter((z) => z.gewerk === gewerk && z.einheit === "Stück").reduce((s, z) => s + (z.menge ?? 0), 0);

test("Installation: alles gewählt – beide Geschosse zusammengeführt, unbekanntes Geschoss zählt nicht", () => {
  const erg = installationFuerAuswahl(ELEMENTE, ALLES, QUELLE);
  assert.equal(stueck(erg.zeilen, "el"), 4);
  assert.equal(stueck(erg.zeilen, "wa"), 1);
  const leitung = erg.zeilen.find((z) => z.einheit === "m" && z.gewerk === "el")!;
  assert.equal(leitung.menge, 3);
  const kreis = erg.zeilen.find((z) => z.gewerk === "fb" && !z.istSumme)!;
  assert.equal(kreis.menge, null);
  assert.ok(kreis.details.length > 0);
  assert.deepEqual(erg.hinweise, []);
});

test("Installation: Geschoss und Gewerk abwählen", () => {
  const a = setzeGewerk(setzeGeschoss(ALLES, "g2", false), "wa", false);
  const erg = installationFuerAuswahl(ELEMENTE, a, QUELLE);
  assert.equal(stueck(erg.zeilen, "el"), 3);
  assert.equal(erg.zeilen.filter((z) => z.gewerk !== "el").length, 0);
  const ohne = installationFuerAuswahl(ELEMENTE, { ...ALLES, gewerkeAus: ["el", "wa", "fb", "lu"] }, QUELLE);
  assert.deepEqual(ohne.zeilen, []);
});

test("Installation: Teilauswahl von Räumen zählt nur diese Räume und meldet fehlende Umrisse", () => {
  const a = setzeRaum(ALLES, { geschossId: "g1", raumKey: "b" }, false);
  const erg = installationFuerAuswahl(ELEMENTE, a, QUELLE);
  // g1: nur p1 (Raum a); p3 ohne Raum fällt weg. g2 vollständig: p4.
  assert.equal(stueck(erg.zeilen, "el"), 2);
  assert.equal(erg.hinweise.length, 1);
  // Kein Raum eines Geschosses gewählt: nichts aus diesem Geschoss.
  const b = setzeRaum(a, { geschossId: "g1", raumKey: "a" }, false);
  assert.equal(stueck(installationFuerAuswahl(ELEMENTE, b, QUELLE).zeilen, "el"), 1);
});

// ---------- Export ----------

test("installationCsvBlock: Semikolon, Dezimalkomma, Summen gekennzeichnet, Felder maskiert", () => {
  const csv = installationCsvBlock([
    zeile({ menge: 4 }),
    zeile({ bezeichnung: 'Testleitung; "dick"', einheit: "m", menge: 2.5, details: "im Plan 2,50 m" }),
    zeile({ gewerk: "fb", einheit: "m", menge: null, details: "Grund" }),
    zeile({ gewerk: "fb", bezeichnung: "Summe Heizkreise", einheit: "m", menge: 0, istSumme: true }),
  ]);
  const z = csv.split("\r\n");
  assert.equal(z[0], "Installation (ohne Preise)");
  assert.equal(z[1], "Gewerk;Gruppe;Bezeichnung;Menge;Einheit;Art der Zeile;Details");
  assert.equal(z[2], "Elektro;Testgruppe;Testzeile;4;Stück;;");
  assert.equal(z[3], 'Elektro;Testgruppe;"Testleitung; ""dick""";2,50;m;;im Plan 2,50 m');
  assert.equal(z[4], "Fußbodenheizung;Testgruppe;Testzeile;;m;nicht gerechnet;Grund");
  assert.match(z[5]!, /;0,00;m;Summe \(nicht zusätzlich zählen\);$/);
  assert.equal(z[6], "");
});

test("listeCsv: Materialliste, Leerzeile, Installation als zweiter Block – ein BOM", () => {
  const { k } = rechne();
  const nur = listeCsv(k, []);
  assert.ok(nur.startsWith(CSV_BOM + "Material;"));
  assert.ok(!nur.includes("Installation"));
  const beide = listeCsv(k, [zeile({ menge: 4 })]);
  assert.ok(beide.startsWith(nur));
  assert.ok(beide.includes("\r\n\r\nInstallation (ohne Preise)\r\n"));
  assert.equal(beide.split(CSV_BOM).length, 2);
  assert.ok(beide.includes("kein Preis"));
});

test("listeJson: Kopf, Materialzeilen, Installation, Flächen ohne Aufbau", () => {
  const { k, m } = rechne();
  const j = listeJson(k, [zeile({ menge: 4 })], { exportiertAm: "2000-01-01T00:00:00.000Z", projekt: "Testprojekt", speicherstand: "Teststand", ohneAufbau: m.ohneAufbau });
  assert.equal(j.format, "metis-hpt");
  assert.equal(j.art, "materialliste");
  assert.equal(j.projekt, "Testprojekt");
  assert.equal(j.speicherstand, "Teststand");
  assert.equal(j.zeilen.length, 3);
  assert.equal(j.zeilen.find((z) => z.materialId === "t-platte")!.kosten_eur, null);
  assert.equal(j.installation.length, 1);
  assert.equal("elementIds" in j.installation[0]!, false);
  assert.deepEqual(
    j.flaechenOhneAufbau.map((f) => f.id),
    ["f2"],
  );
  assert.match(j.kostenHinweis, /Nur Materialpreise/);
  assert.doesNotThrow(() => JSON.stringify(j));
});

test("exportName: Projekt, Speicherstand, Datum; unerlaubte Zeichen fallen weg", () => {
  const d = new Date(2000, 0, 5, 12);
  assert.equal(datumFuerDatei(d), "2000-01-05");
  assert.equal(exportName("Testprojekt", "Teststand", d, "csv"), "Materialliste Testprojekt – Teststand 2000-01-05.csv");
  assert.equal(exportName('Test/Pro:jekt?', '  "Stand" <1> ', d, "json"), "Materialliste Test Pro jekt – Stand 1 2000-01-05.json");
  assert.equal(exportName(null, undefined, d, "csv"), "Materialliste 2000-01-05.csv");
  assert.equal(exportName("", "Teststand", d, "csv"), "Materialliste Teststand 2000-01-05.csv");
});

test("Export mit Zubehör aus Verlegeregeln: eigener CSV-Block vor der Installation, im JSON unter zubehoer", () => {
  const { k, m } = rechne();
  // 0,5 kg/m² × 8 m² = 4 kg (künstliche Werte).
  const zub = zubehoerZeilen([
    {
      flaecheId: "f1",
      raumName: "Testraum",
      flaechenName: "Boden",
      netto_m2: 8,
      umfang_m: 12,
      schichtIndex: 0,
      materialId: "t-platte",
      materialName: "Testplatte",
      regel: { id: "vr-t", hersteller: "Testhersteller", produkt: "Testplatte", anwendung: "boden", zubehoer: [{ name: "Testkleber", art: "kleber", verbrauch: { wert: 0.5, einheit: "kg/m²" } }], belege: [] },
      plan: null,
    },
  ]);
  const csv = listeCsv(k, [zeile({ menge: 4 })], zub);
  const iZub = csv.indexOf("\r\n\r\nZubehör aus Verlegeregeln (ohne Preise)\r\n");
  const iInst = csv.indexOf("\r\n\r\nInstallation (ohne Preise)\r\n");
  assert.ok(iZub > 0 && iInst > iZub);
  assert.ok(csv.includes("\r\nTestkleber;kleber;Testplatte;Testraum · Boden;4,00;kg;berechnet;"));
  assert.equal(csv.split(CSV_BOM).length, 2);
  // Ohne Zubehör bleibt die Datei wie bisher.
  assert.equal(listeCsv(k, [], []), listeCsv(k, []));
  // Die Summe der Materialliste ändert sich durch Zubehör nicht.
  const summe = (t: string): string => t.split("\r\n").find((x) => x.startsWith("Summe"))!;
  assert.equal(summe(csv), summe(listeCsv(k, [])));

  const kopf = { exportiertAm: "2000-01-01T00:00:00.000Z", projekt: null, speicherstand: null, ohneAufbau: m.ohneAufbau };
  const j = listeJson(k, [], { ...kopf, zubehoer: zub });
  assert.equal(j.zubehoer.length, 1);
  assert.deepEqual(j.zubehoer[0]!.mengen, [{ wert: 4, einheit: "kg" }]);
  assert.match(j.zubehoerHinweis, /zählt nicht in die Kosten/);
  assert.equal(j.summe_eur, listeJson(k, [], kopf).summe_eur);
  assert.deepEqual(listeJson(k, [], kopf).zubehoer, []);
});

test("Export: Zubehör mit zugeordnetem Material zählt in Liste und Summe; Bauphysik je Aufbau als eigener Abschnitt", () => {
  const { k, m } = rechne();
  // Schichten: Testbahn 30 m² × 2 €/m² = 60 €.
  assert.equal(k.summe, 60);
  // Zubehör: 0,5 m²/m² × 8 m² = 4 m² Testbahn; 4 m² × 2 €/m² = 8 €. Summe 60 + 8 = 68 €.
  const posten = berechneZubehoer([
    {
      flaecheId: "f1",
      raumName: "Testraum",
      flaechenName: "Boden",
      netto_m2: 8,
      umfang_m: 12,
      schichtIndex: 1,
      materialId: "t-platte",
      materialName: "Testplatte",
      regel: {
        id: "vr-t",
        hersteller: "Testhersteller",
        produkt: "Testplatte",
        anwendung: "boden",
        zubehoer: [
          { name: "Testunterlage", art: "unterlage", verbrauch: { wert: 0.5, einheit: "m²/m²" }, material_id: "t-bahn" },
          { name: "Testkleber", art: "kleber", verbrauch: { wert: 0.5, einheit: "kg/m²" } },
        ],
        belege: [],
      },
      plan: null,
    },
  ]);
  const zub = summiereZubehoer(posten);
  const zk = berechneZubehoerKosten(posten, materialVon, new Set(k.zeilen.map((z) => z.materialId)));
  assert.equal(zk.zeilen.length, 1);
  assert.equal(zk.summe, 8);
  assert.equal(zk.zeilen[0]!.auchAlsSchicht, true);

  // Bauphysik: 10 mm / 0,5 W/(m·K) = 0,02 m²K/W; R_T = 0,17 + 0,02 + 0,04 = 0,23; U = 1/0,23 = 4,3478… → 4,348.
  const L = testmaterial({ id: "t-l", name: "Testschicht", lambda_w_mk: 0.5 });
  const aufbau: Aufbau = { id: "ab-t", name: "Testaufbau", flaechenart: "boden", schichten: [{ materialId: "t-l", dicke_mm: 10 }], hinweis: null };
  const ohne: Aufbau = { id: "ab-o", name: "Testaufbau ohne Lambda", flaechenart: "wand", schichten: [{ materialId: "t-platte", dicke_mm: 10 }], hinweis: null };
  const bauphysik = bauphysikZeilen(
    [
      { aufbau, flaechen: [{ raumName: "Testraum a", name: "boden", art: "boden", netto_m2: 10 }] },
      { aufbau: ohne, flaechen: [{ raumName: "Testraum a", name: "wand", art: "wand", netto_m2: 10 }] },
    ],
    (id) => (id === "t-l" ? L : materialVon(id)),
  );

  const csv = listeCsv(k, [zeile({ menge: 4 })], zub, { zubehoerKosten: zk, bauphysik });
  const z = csv.split("\r\n");
  // Zubehör-Position als eigene, gekennzeichnete Zeile in der Materialliste – neben der Schicht-Zeile desselben Materials.
  assert.ok(z.includes("Testbahn;Zubehör;Testraum · Boden;;;;;4,00;m²;Zubehör aus Verlegeregel Testhersteller Testplatte (Boden): Testunterlage;2,00;€/m²;8,00;;Testraum · Boden: 0,5 m² je m² × 8 m² Nettofläche = 4 m² | dasselbe Material steht auch als Schicht in der Liste (eigene Zeile, nicht addiert)"));
  assert.equal(z.filter((x) => x.startsWith("Testbahn;")).length, 2);
  assert.ok(z.includes("Summe (nur Zeilen mit Kosten);;;;;;;;;;;;68,00;;"));
  assert.ok(z.includes("davon Zubehör aus Verlegeregeln;;;;;;;;;;;;8,00;;"));
  // Zubehör-Block: wo es zählt.
  assert.ok(z.find((x) => x.startsWith("Testunterlage;"))!.endsWith(";als Zubehör-Zeile in der Materialliste"));
  assert.ok(z.find((x) => x.startsWith("Testkleber;"))!.endsWith(";nicht in den Kosten"));
  // Reihenfolge der Blöcke: Material, Zubehör, Installation, Bauphysik – ein BOM.
  const iZub = csv.indexOf("\r\n\r\nZubehör aus Verlegeregeln (ohne Preise)\r\n");
  const iInst = csv.indexOf("\r\n\r\nInstallation (ohne Preise)\r\n");
  const iBau = csv.indexOf("\r\n\r\nBauphysik je Aufbau (U-Wert und Kennzahlen)\r\n");
  assert.ok(iZub > 0 && iInst > iZub && iBau > iInst);
  assert.equal(csv.split(CSV_BOM).length, 2);
  assert.ok(csv.includes('\r\n"Überschlägige Berechnung zur Planung, kein Nachweis; Kennwerte teils aus Sekundärquellen – vor Verwendung fachlich prüfen."\r\n'));
  assert.ok(z.includes("Testaufbau;Boden;Testraum a · boden;10,00;10,0;abwärts (Vorbelegung aus der Flächenart);0,17;0,04;0,230;4,348;;;;;sd: 1 Schicht ohne Diffusionswert – nicht mitgerechnet. | Masse: 1 Schicht ohne Rohdichte – nicht mitgerechnet. | Wärmespeicherfähigkeit: 1 Schicht ohne Rohdichte oder spezifische Wärmekapazität – nicht mitgerechnet."));
  assert.ok(z.find((x) => x.startsWith("Testaufbau ohne Lambda;"))!.includes(";kein U-Wert;"));
  assert.ok(z.find((x) => x.startsWith("Testaufbau ohne Lambda;"))!.includes("Fehler: Schicht 1 „Testplatte“: kein λ und kein eigener R-Wert hinterlegt – kein U-Wert."));
  // Ohne Zusatz bleibt die Datei wie bisher.
  assert.equal(listeCsv(k, [], zub, {}), listeCsv(k, [], zub));

  const kopf = { exportiertAm: "2000-01-01T00:00:00.000Z", projekt: null, speicherstand: null, ohneAufbau: m.ohneAufbau };
  const j = listeJson(k, [], { ...kopf, zubehoer: zub, zubehoerKosten: zk, bauphysik });
  assert.equal(j.summe_eur, 68);
  assert.equal(j.summeSchichten_eur, 60);
  assert.equal(j.summeZubehoer_eur, 8);
  assert.equal(j.zubehoerPositionen.length, 1);
  assert.equal(j.zubehoerPositionen[0]!.kennzeichnung, "Zubehör aus Verlegeregel Testhersteller Testplatte (Boden): Testunterlage");
  assert.equal(j.bauphysik.hinweis, "Überschlägige Berechnung zur Planung, kein Nachweis; Kennwerte teils aus Sekundärquellen – vor Verwendung fachlich prüfen.");
  assert.equal(j.bauphysik.aufbauten.length, 2);
  assert.ok(Math.abs(j.bauphysik.aufbauten[0]!.u_w_m2k! - 1 / 0.23) < 1e-9);
  assert.deepEqual(j.bauphysik.aufbauten[0]!.verwendet, ["Testraum a · boden"]);
  assert.equal(j.bauphysik.aufbauten[1]!.u_w_m2k, null);
  // Ohne Angaben: leerer Abschnitt mit Hinweis, Summe nur aus den Schichten.
  const leer = listeJson(k, [], kopf);
  assert.deepEqual(leer.bauphysik.aufbauten, []);
  assert.deepEqual(leer.zubehoerPositionen, []);
  assert.equal(leer.summe_eur, 60);
  assert.doesNotThrow(() => JSON.stringify(j));
});

test("plattenKennzeichen: ohne Verlegeplan sichtbar, mit Plan gekaufte Fläche und Netto", () => {
  // 10 Platten 1000 × 500 mm = 5 m² gekauft, Netto 4,2 m².
  const P: Material = { ...testmaterial({ id: "t-p", name: "Testplatte P", verlegeart: "platten" }), format: { l_mm: 1000, b_mm: 500, dicken_mm: [] } };
  const fl = (id: string, netto: number, stueck: number | null): MengenFlaeche => ({
    id,
    raumName: "Testraum",
    name: "Boden",
    art: "boden",
    netto_m2: netto,
    aufbau: [{ materialId: P.id, dicke_mm: 20 }],
    ...(stueck != null ? { verlegeErgebnisse: { 0: { art: "platten" as const, platten_stueck: stueck } } } : {}),
  });
  const von = (id: string) => (id === P.id ? P : undefined);
  const mit = plattenKennzeichen(berechneMengen([fl("a", 4.2, 10)], von).materialien[0]!)!;
  assert.equal(mit.kurz, "10 Platten laut Verlegeplan · 5,00 m² gekauft · netto 4,20 m²");
  assert.equal(mit.warn, false);
  const ohne = plattenKennzeichen(berechneMengen([fl("a", 4.2, null)], von).materialien[0]!)!;
  assert.equal(ohne.kurz, "ohne Verlegeplan");
  assert.equal(ohne.warn, true);
  const teils = plattenKennzeichen(berechneMengen([fl("a", 4.2, 10), fl("b", 3, null)], von).materialien[0]!)!;
  assert.equal(teils.kurz, "10 Platten laut Verlegeplan · 5,00 m² gekauft · netto 4,20 m² · teils ohne Verlegeplan (netto 3,00 m²)");
  assert.equal(teils.warn, true);
  // Andere Verlegearten: kein Kennzeichen.
  const B = testmaterial({ id: "t-b", name: "Testbahn B", verlegeart: "bahn" });
  assert.equal(plattenKennzeichen(berechneMengen([{ ...fl("a", 4.2, null), aufbau: [{ materialId: B.id, dicke_mm: 1 }] }], () => B).materialien[0]!), null);
});

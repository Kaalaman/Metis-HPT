import assert from "node:assert/strict";
import { test } from "node:test";
import type { Aufbau, Material } from "./library.ts";
import {
  bereicheVon,
  felderOhneBeleg,
  filtereZeilen,
  KEIN_PRUEF_FILTER,
  leseAenderungen,
  leseOffenePunkte,
  linkBrauchtProjekt,
  loeseLink,
  nenntWiderspruch,
  neuesteVersion,
  neueSeit,
  projektLink,
  pruefZeilen,
  sammleBibliothekPunkte,
  sammleProjektPunkte,
  vergleicheVersionen,
  zaehleZeilen,
  zustandVon,
  type OffenerPunkt,
  type PrueflisteFlaeche,
  type PruefPunkt,
  type PruefStatus,
} from "./pruefliste.ts";
import type { Verlegeregel } from "./verlegeregeln.ts";

// KÜNSTLICHE TESTDATEN: alle Namen und Zahlen sind erfunden und ohne fachliche Bedeutung.

function testMaterial(id: string, mehr: Partial<Material> = {}): Material {
  return {
    id,
    name: `Testmaterial ${id}`,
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
    ...mehr,
  };
}

function testRegel(id: string, mehr: Partial<Verlegeregel> = {}): Verlegeregel {
  return { id, material_ids: ["m1"], produkt: `Testplatte ${id}`, hersteller: "Testhersteller", anwendung: "boden", zubehoer: [], hinweise: [], belege: [], ...mehr };
}

const punkt = (id: string, mehr: Partial<OffenerPunkt> = {}): OffenerPunkt => ({
  id,
  titel: `Testpunkt ${id}`,
  art: "offen",
  bereich: "Testbereich",
  beschreibung: "",
  link: "#/bibliothek",
  seit_version: "0.1.0",
  ...mehr,
});

const status = (id: string, mehr: Partial<PruefStatus> = {}): PruefStatus => ({ id, geprueft: true, notiz: "", merkmal: null, von: "Testperson", am: "2000-01-01T00:00:00.000Z", ...mehr });

test("leseOffenePunkte: liest gültige Einträge, übergeht kaputte und doppelte mit Meldung", () => {
  const { punkte, fehler } = leseOffenePunkte([
    { id: "a", titel: "Punkt A", art: "pruefen", bereich: "Test", beschreibung: "Text", link: "#/bibliothek", seit_version: "0.1.0", ziel: { art: "aufbau", id: "x" } },
    { id: "b", titel: "Punkt B", art: "einschraenkung", link: null },
    { id: "c", titel: "Punkt C", art: "erledigt" },
    { titel: "ohne Kennung", art: "offen" },
    { id: "a", titel: "doppelt", art: "offen" },
    "kein Objekt",
    { id: "d", titel: "Punkt D", art: "offen", link: "https://example.invalid/", ziel: { art: "unbekannt" } },
  ]);
  assert.deepEqual(
    punkte.map((p) => p.id),
    ["a", "b", "d"],
  );
  assert.deepEqual(punkte[0]!.ziel, { art: "aufbau", id: "x" });
  assert.equal(punkte[1]!.bereich, "Allgemein");
  assert.equal(punkte[1]!.link, null);
  // Fremde Adressen sind keine Stelle in der App.
  assert.equal(punkte[2]!.link, null);
  assert.equal(punkte[2]!.ziel, undefined);
  assert.equal(fehler.length, 4);
  assert.match(fehler.join("\n"), /mehrfach/);
});

test("leseOffenePunkte: keine Liste → leer mit Meldung", () => {
  const { punkte, fehler } = leseOffenePunkte({ punkte: [] });
  assert.equal(punkte.length, 0);
  assert.equal(fehler.length, 1);
});

test("vergleicheVersionen: zahlenweise, 0.10.0 ist neuer als 0.9.0", () => {
  assert.ok(vergleicheVersionen("0.10.0", "0.9.0") > 0);
  assert.ok(vergleicheVersionen("0.2.0", "0.10.0") < 0);
  assert.equal(vergleicheVersionen("1.0", "1.0.0"), 0);
  assert.ok(vergleicheVersionen("1.0.1", "1.0") > 0);
});

test("leseAenderungen: sortiert die neueste Version nach vorn und meldet kaputte Einträge", () => {
  const { versionen, fehler } = leseAenderungen([
    { version: "0.2.0", datum: "2000-01-02", eintraege: [{ titel: "B", beschreibung: "", art: "behoben", link: "#/" }] },
    { version: "0.10.0", datum: "2000-01-10", eintraege: [{ titel: "Z", art: "unbekannt" }, { beschreibung: "ohne Titel" }] },
    { version: "0.9.0", datum: "2000-01-09", eintraege: [] },
    { version: "neu" },
    { version: "0.2.0", eintraege: [] },
  ]);
  assert.deepEqual(
    versionen.map((v) => v.version),
    ["0.10.0", "0.9.0", "0.2.0"],
  );
  assert.equal(versionen[0]!.eintraege.length, 1);
  assert.equal(versionen[0]!.eintraege[0]!.art, "geaendert");
  assert.equal(versionen[0]!.eintraege[0]!.link, null);
  assert.equal(fehler.length, 3);
  assert.equal(neuesteVersion(versionen), "0.10.0");
  assert.equal(neuesteVersion([]), null);
});

test("neueSeit: alles Neuere als die gesehene Version; beim ersten Besuch nur die neueste", () => {
  const { versionen } = leseAenderungen([
    { version: "0.1.0", eintraege: [] },
    { version: "0.9.0", eintraege: [] },
    { version: "0.10.0", eintraege: [] },
  ]);
  assert.deepEqual(
    neueSeit(versionen, "0.1.0").map((v) => v.version),
    ["0.10.0", "0.9.0"],
  );
  assert.deepEqual(neueSeit(versionen, "0.10.0"), []);
  assert.deepEqual(
    neueSeit(versionen, null).map((v) => v.version),
    ["0.10.0"],
  );
  assert.deepEqual(neueSeit([], null), []);
});

test("loeseLink: feste Links bleiben, Muster brauchen Projekt und Speicherstand", () => {
  assert.equal(loeseLink("#/bibliothek", {}), "#/bibliothek");
  assert.equal(loeseLink(null, { projektId: "p", saveId: "s" }), null);
  const muster = projektLink("raum");
  assert.equal(muster, "#/p/{projekt}/s/{stand}/raum");
  assert.equal(linkBrauchtProjekt(muster), true);
  assert.equal(linkBrauchtProjekt("#/"), false);
  assert.equal(loeseLink(muster, { projektId: "p 1", saveId: "s/2" }), "#/p/p%201/s/s%2F2/raum");
  assert.equal(loeseLink(muster, { projektId: "p", saveId: null }), null);
});

test("nenntWiderspruch: nur ausdrücklich genannte Widersprüche", () => {
  assert.equal(nenntWiderspruch("Widerspruch: Testquelle A nennt 1, Testquelle B nennt 2."), true);
  assert.equal(nenntWiderspruch("Die Testquellen sind WIDERSPRÜCHLICH."), true);
  assert.equal(nenntWiderspruch("Wert weicht je Testhersteller ab."), false);
  assert.equal(nenntWiderspruch(null), false);
});

test("felderOhneBeleg: Werte mit Wert, aber ohne Beleg; leere Werte zählen nicht", () => {
  const regel = testRegel("r1", {
    mindestversatz_mm: 11,
    randabstand_mm: 12,
    verband: null,
    zubehoer: [{ name: "Testleiste" }, { name: "Testschraube" }],
    belege: [{ felder: ["mindestversatz_mm", "zubehoer[1].laenge_mm"] }],
  });
  assert.deepEqual(
    felderOhneBeleg(regel).map((f) => f.feld),
    ["randabstand_mm", "zubehoer[0]"],
  );
});

test("sammleBibliothekPunkte: unsicher, ohne Beleg, ohne Material, Widerspruch, Aufbau ohne U-Wert", () => {
  const materialien = [
    testMaterial("m1", { lambda_w_mk: 0.5 }),
    testMaterial("m2", { hinweis: "Widerspruch: Testquelle A 1, Testquelle B 2." }),
    testMaterial("m3"),
  ];
  const aufbauten: Aufbau[] = [
    { id: "a-ok", name: "Testaufbau mit λ", flaechenart: "wand", schichten: [{ materialId: "m1", dicke_mm: 100 }], hinweis: null },
    { id: "a-ohne", name: "Testaufbau ohne λ", flaechenart: "wand", schichten: [{ materialId: "m3", dicke_mm: 100 }], hinweis: null },
    { id: "a-leer", name: "Testaufbau leer", flaechenart: "boden", schichten: [], hinweis: null },
  ];
  const verlegeregeln = [
    testRegel("r-unsicher", { unsicher: "Testangabe nicht belegt." }),
    testRegel("r-beleg", { randabstand_mm: 12 }),
    testRegel("r-frei", { material_ids: [] }),
    testRegel("r-gut", { randabstand_mm: 12, belege: [{ felder: ["randabstand_mm"] }], unsicher: null }),
  ];
  const punkte = sammleBibliothekPunkte({ materialien, aufbauten, verlegeregeln });
  assert.deepEqual(
    punkte.map((p) => p.id),
    [
      "auto:regel-unsicher:r-unsicher",
      "auto:regel-ohne-beleg:r-beleg",
      "auto:regel-ohne-material:r-frei",
      "auto:material-widerspruch:m2",
      "auto:aufbau-ohne-u:a-ohne",
    ],
  );
  assert.ok(punkte.every((p) => p.quelle === "daten" && p.link === "#/bibliothek"));
  assert.deepEqual(punkte[0]!.ziel, { art: "verlegeregel", id: "r-unsicher" });
  assert.equal(punkte[0]!.art, "pruefen");
  assert.equal(punkte[1]!.merkmal, "randabstand_mm");
  assert.deepEqual(punkte[3]!.ziel, { art: "material", id: "m2" });
  assert.deepEqual(punkte[4]!.ziel, { art: "aufbau", id: "a-ohne" });
  assert.equal(punkte[4]!.art, "offen");
  assert.ok(punkte[4]!.beschreibung.length > 0);
  // Dieselben Daten ergeben dieselben Kennungen (stabil).
  assert.deepEqual(
    sammleBibliothekPunkte({ materialien, aufbauten, verlegeregeln }).map((p) => p.id),
    punkte.map((p) => p.id),
  );
});

const flaeche = (key: string, mehr: Partial<PrueflisteFlaeche> = {}): PrueflisteFlaeche => ({
  id: `g1|r1|${key}`,
  geschossId: "g1",
  geschossName: "Testgeschoss",
  raumKey: "r1",
  raumName: "Testraum",
  flaecheKey: key,
  name: key,
  hatAufbau: true,
  plaene: [],
  ...mehr,
});

test("sammleProjektPunkte: Flächen ohne Aufbau je Raum, Pläne mit Hinweisen, neu bitte prüfen", () => {
  const flaechen = [
    flaeche("boden", { plaene: [{ schichtIndex: 0, materialName: "Testplatte", grund: null, hinweise: ["Testhinweis"] }] }),
    flaeche("wand:w1", { hatAufbau: false }),
    flaeche("wand:w2", { hatAufbau: false, neuPruefen: true }),
    flaeche("decke:0", { plaene: [{ schichtIndex: 2, materialName: "Testlatte", grund: "Testgrund", hinweise: [] }, { schichtIndex: 3, materialName: "Testplatte", grund: null, hinweise: [] }] }),
    flaeche("boden", { id: "g1|r2|boden", raumKey: "r2", raumName: "Testraum 2" }),
  ];
  const punkte = sammleProjektPunkte({ saveId: "s1", flaechen });
  assert.deepEqual(
    punkte.map((p) => p.id),
    [
      "auto:flaechen-ohne-aufbau:s1:g1|r1",
      "auto:plan-warnung:s1:g1|r1|boden:0",
      "auto:flaeche-neu:s1:g1|r1|wand:w2",
      "auto:plan-warnung:s1:g1|r1|decke:0:2",
    ],
  );
  assert.match(punkte[0]!.titel, /2 von 4 Flächen ohne Aufbau/);
  assert.equal(punkte[1]!.art, "pruefen");
  assert.equal(punkte[3]!.art, "offen");
  assert.ok(punkte.every((p) => p.link === "#/p/{projekt}/s/{stand}/raum" && p.bereich === "Projekt"));
  // Tiefe Links hängen Geschoss/Raum/Fläche/Schicht an; die Kennungen bleiben dieselben.
  const tief = sammleProjektPunkte({ saveId: "s1", flaechen, tiefeLinks: true });
  assert.deepEqual(
    tief.map((p) => p.link),
    [
      "#/p/{projekt}/s/{stand}/raum/g1/r1",
      "#/p/{projekt}/s/{stand}/raum/g1/r1/boden/0",
      "#/p/{projekt}/s/{stand}/raum/g1/r1/wand%3Aw2",
      "#/p/{projekt}/s/{stand}/raum/g1/r1/decke%3A0/2",
    ],
  );
  assert.deepEqual(
    tief.map((p) => p.id),
    punkte.map((p) => p.id),
  );
  // Anderer Speicherstand → andere Kennungen.
  assert.ok(sammleProjektPunkte({ saveId: "s2", flaechen }).every((p) => p.id.includes(":s2:")));
});

test("zustandVon: geprüft bleibt über die Kennung; ein geändertes Merkmal öffnet Punkte aus den Daten wieder", () => {
  const ausListe: PruefPunkt = { ...punkt("a"), quelle: "liste" };
  const ausDaten: PruefPunkt = { ...punkt("b"), quelle: "daten", merkmal: "neu" };
  assert.equal(zustandVon(ausListe, undefined), "offen");
  assert.equal(zustandVon(ausListe, status("a")), "geprueft");
  assert.equal(zustandVon(ausListe, status("a", { geprueft: false })), "offen");
  assert.equal(zustandVon(ausDaten, status("b", { merkmal: "neu" })), "geprueft");
  assert.equal(zustandVon(ausDaten, status("b", { merkmal: "alt" })), "geaendert");
  // Ohne gespeichertes Merkmal gibt es nichts zu vergleichen.
  assert.equal(zustandVon(ausDaten, status("b", { merkmal: null })), "geprueft");
});

test("pruefZeilen, Filter und Zähler", () => {
  const liste = [punkt("a", { art: "offen", bereich: "Eins" }), punkt("b", { art: "pruefen", bereich: "Zwei" }), punkt("c", { art: "einschraenkung", bereich: "Eins" })];
  const auto: PruefPunkt[] = [
    { ...punkt("auto:x", { art: "pruefen", bereich: "Drei" }), quelle: "daten", merkmal: "m" },
    { ...punkt("a", { titel: "doppelte Kennung" }), quelle: "daten" },
  ];
  const zeilen = pruefZeilen(liste, auto, [status("b"), status("auto:x", { merkmal: "anders" }), status("gibt-es-nicht-mehr")]);
  assert.deepEqual(
    zeilen.map((z) => [z.punkt.id, z.zustand]),
    [
      ["a", "offen"],
      ["b", "geprueft"],
      ["c", "offen"],
      ["auto:x", "geaendert"],
    ],
  );
  assert.equal(zeilen[0]!.punkt.titel, "Testpunkt a");
  assert.deepEqual(bereicheVon(zeilen), ["Eins", "Zwei", "Drei"]);

  const z = zaehleZeilen(zeilen);
  assert.deepEqual(z, { gesamt: 4, geprueft: 1, offen: { offen: 1, pruefen: 1, einschraenkung: 1 }, offenGesamt: 3 });

  assert.equal(KEIN_PRUEF_FILTER.stand, "offen");
  const ids = (f: Parameters<typeof filtereZeilen>[1]) => filtereZeilen(zeilen, f).map((x) => x.punkt.id);
  assert.deepEqual(ids(KEIN_PRUEF_FILTER), ["a", "c", "auto:x"]);
  assert.deepEqual(ids({ stand: "geprueft", art: "", bereich: "" }), ["b"]);
  assert.deepEqual(ids({ stand: "alle", art: "pruefen", bereich: "" }), ["b", "auto:x"]);
  assert.deepEqual(ids({ stand: "alle", art: "", bereich: "Eins" }), ["a", "c"]);
  assert.deepEqual(ids({ stand: "offen", art: "einschraenkung", bereich: "Eins" }), ["c"]);
});

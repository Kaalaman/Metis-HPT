import assert from "node:assert/strict";
import { test } from "node:test";
import type { Aufbau, Material } from "../../shared/library.ts";
import { loeseLink, projektLink, sammleProjektPunkte } from "../../shared/pruefliste.ts";
import { raumIdAusSchluessel } from "../../shared/sketch/rooms.ts";
import { einstellungenMitFormat } from "../../shared/verlegeplan/model.ts";
import { FELD_NEU_PRUEFEN, flaechenAusElementen } from "../src/modell/pruefliste.ts";
import type { VerlegeplanGespeichert } from "../src/modell/raumdaten.ts";
import { parseHash } from "../src/state.ts";

// Nur künstliche Testwerte.

type El = { id: string; type: string; data: unknown };
const G = "g1";
const RAUMKEY = "w1|w2|w3|w4";
const RAUMID = raumIdAusSchluessel(G, RAUMKEY);

/** Rechteckraum b × t wie in raumdaten.test.ts: Wände w1..w4, Geschosshöhe 250 cm. */
function rechteckraum(b: number, t: number): El[] {
  const ecken = [
    [0, 0],
    [b, 0],
    [b, t],
    [0, t],
  ] as const;
  const els: El[] = [{ id: G, type: "geschoss", data: { name: "Testgeschoss", kuerzel: "T", reihenfolge: 0, hoehe_cm: 250 } }];
  ecken.forEach(([x, y], i) => els.push({ id: `p${i + 1}`, type: "punkt", data: { geschossId: G, x, y } }));
  for (let i = 0; i < 4; i++) {
    els.push({
      id: `w${i + 1}`,
      type: "linie",
      data: { geschossId: G, a: `p${i + 1}`, b: `p${((i + 1) % 4) + 1}`, art: "wand", wand: { dicke_cm: 20, bezug: "innen", hoehe_cm: null, seite: -1 } },
    });
  }
  return els;
}

function mat(name: string, mehr: Partial<Material> = {}): Material {
  return {
    id: name,
    name,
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
const PLATTE = mat("Testplatte", { verlegeart: "platten", format: { l_mm: 1000, b_mm: 500, dicken_mm: [] } });
const OHNE_FORMAT = mat("Testplatte ohne Format", { verlegeart: "platten" });
const AUFBAU: Aufbau = {
  id: "a1",
  name: "Testaufbau",
  flaechenart: "boden",
  hinweis: null,
  schichten: [
    { materialId: PLATTE.id, dicke_mm: 20 },
    { materialId: OHNE_FORMAT.id, dicke_mm: 10 },
  ],
};
const materialVon = (id: string): Material | undefined => [PLATTE, OHNE_FORMAT].find((m) => m.id === id);
const aufbauVon = (id: string): Aufbau | undefined => (id === AUFBAU.id ? AUFBAU : undefined);
const plan = (materialId: string): VerlegeplanGespeichert => ({ art: "platten", materialId, formatQuelle: "vorschlag", einstellungen: einstellungenMitFormat(1000, 500) });

test("flaechenAusElementen: Aufbau, Verlegepläne mit Grund und das Merkmal „neu, bitte prüfen“", () => {
  const elemente: El[] = [
    ...rechteckraum(400, 300),
    {
      id: "fl-boden",
      type: "flaeche",
      data: { geschossId: G, raumKey: RAUMKEY, flaecheKey: "boden", aufbauId: "a1", aussparungen: [], verlegeplaene: { "0": plan(PLATTE.id), "1": plan(OHNE_FORMAT.id) } },
    },
    { id: "fl-wand", type: "flaeche", data: { geschossId: G, raumKey: RAUMKEY, flaecheKey: "wand:w1", aufbauId: null, aussparungen: [], [FELD_NEU_PRUEFEN]: true } },
    { id: "fl-decke", type: "flaeche", data: { geschossId: G, raumKey: RAUMKEY, flaecheKey: "decke:0", aufbauId: "gibt-es-nicht", aussparungen: [] } },
  ];
  const flaechen = flaechenAusElementen(elemente, aufbauVon, materialVon);
  // Boden, vier Wände, Decke.
  assert.equal(flaechen.length, 6);
  const von = (key: string) => {
    const f = flaechen.find((x) => x.id === `${G}|${RAUMID}|${key}`);
    assert.ok(f, `Fläche ${key} fehlt`);
    return f;
  };

  const boden = von("boden");
  assert.equal(boden.hatAufbau, true);
  assert.equal(boden.raumKey, RAUMID);
  assert.equal(boden.geschossName, "Testgeschoss");
  assert.deepEqual(
    boden.plaene.map((p) => [p.schichtIndex, p.materialName, p.grund === null]),
    [
      [0, "Testplatte", true],
      [1, "Testplatte ohne Format", false],
    ],
  );
  assert.match(boden.plaene[1]!.grund ?? "", /Format fehlt/);

  assert.equal(von("wand:w1").hatAufbau, false);
  assert.equal(von("wand:w1").neuPruefen, true);
  assert.equal(von("wand:w2").neuPruefen, undefined);
  // Ein Aufbau, den es in der Bibliothek nicht gibt, zählt wie kein Aufbau.
  assert.equal(von("decke:0").hatAufbau, false);

  const punkte = sammleProjektPunkte({ saveId: "s1", flaechen });
  const ids = punkte.map((p) => p.id);
  assert.ok(ids.includes(`auto:flaechen-ohne-aufbau:s1:${G}|${RAUMID}`));
  assert.ok(ids.includes(`auto:plan-warnung:s1:${G}|${RAUMID}|boden:1`));
  assert.ok(ids.includes(`auto:flaeche-neu:s1:${G}|${RAUMID}|wand:w1`));
  assert.match(punkte.find((p) => p.id.startsWith("auto:flaechen-ohne-aufbau"))!.titel, /5 von 6 Flächen ohne Aufbau/);
});

test("Links der Prüfliste passen zur Routenlogik der App", () => {
  const wahl = { projektId: "proj 1", saveId: "stand/2" };
  for (const reiter of ["grundriss", "installation", "raum", "technik", "material", "modell", "bibliothek"] as const) {
    const href = loeseLink(projektLink(reiter), wahl);
    assert.ok(href);
    const r = parseHash(href);
    assert.equal(r.ansicht, reiter);
    assert.equal(r.projektId, "proj 1");
    assert.equal(r.saveId, "stand/2");
  }
  assert.equal(parseHash("#/bibliothek").ansicht, "bibliothek");
  assert.equal(parseHash("#/einstellungen").ansicht, "einstellungen");
  assert.equal(parseHash("#/").ansicht, "start");
});

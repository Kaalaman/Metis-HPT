import assert from "node:assert/strict";
import { test } from "node:test";
import { heizlastRaum, LEERES_PROJEKT, leererRaum, type AuslProjektData } from "../../shared/auslegung/index.ts";
import { INST_HEIZKREIS, INST_LEITUNG, INST_PUNKT, type InstElement, type RaumFlaeche } from "../../shared/installation/model.ts";
import {
  BEREICHE,
  eigenschaftZahl,
  heizkreisEingaenge,
  heizlastEingang,
  leseBereich,
  lueftungEingaenge,
  mitFlaeche,
  mitHeizkreis,
  mitOeffnungU,
  uDerFlaeche,
  verteilerVon,
  type TechnikRaum,
} from "../src/views/technik/logik.ts";

const projekt = (teil: Partial<AuslProjektData> = {}): AuslProjektData => ({ ...LEERES_PROJEKT, ...teil });

test("Teilbereich aus der Adresse: Heizlast steht vor Heizung, Unbekanntes fällt auf den ersten", () => {
  assert.deepEqual(BEREICHE.map((b) => b.id), ["heizlast", "heizung", "lueftung", "pv"]);
  assert.equal(leseBereich([]), "heizlast");
  assert.equal(leseBereich(["lueftung"]), "lueftung");
  assert.equal(leseBereich(["quatsch"]), "heizlast");
});

const RAUM: TechnikRaum = {
  id: "g|r1",
  geschossId: "g",
  geschossName: "EG",
  raumKey: "r1",
  name: "Wohnen",
  flaeche_m2: 20,
  volumen_m3: 50,
  flaechen: [
    { key: "boden", name: "Boden", art: "boden", brutto_m2: 20, aufbauId: "a-boden", oeffnungen: [] },
    { key: "wand:w1", name: "Wand 1", art: "wand", brutto_m2: 12, aufbauId: null, oeffnungen: [{ id: "o1", name: "Fenster 1", art: "fenster", flaeche_m2: 2 }] },
  ],
};

test("U-Wert einer Fläche: eigener Wert vor Aufbau, sonst Grund", () => {
  const u = (id: string) => (id === "a-boden" ? { u: 0.25 } : { u: null, grund: "Aufbau ohne U-Wert" });
  assert.deepEqual(uDerFlaeche({ aufbauId: "a-boden" }, null, u), { u: 0.25, uQuelle: "aufbau" });
  assert.deepEqual(uDerFlaeche({ aufbauId: "a-boden" }, 0.4, u), { u: 0.4, uQuelle: "eingabe" });
  assert.deepEqual(uDerFlaeche({ aufbauId: null }, null, u), { u: null, uQuelle: null, uFehlt: "kein Aufbau zugewiesen" });
  assert.deepEqual(uDerFlaeche({ aufbauId: "x" }, null, u), { u: null, uQuelle: null, uFehlt: "Aufbau ohne U-Wert" });
});

test("Heizlast-Eingang aus Raum und Eingaben rechnet durch", () => {
  let d = { ...leererRaum("g", "r1"), innen_c: 20, luftwechsel_1h: 0 };
  d = mitFlaeche(d, "boden", { grenzt: "erdreich" });
  d = mitFlaeche(d, "wand:w1", { grenzt: "aussen", u_wert: 0.2 });
  const p = projekt({ aussen_c: -10, erdreich_c: 5, u_fenster: 1 });
  const e = heizlastRaum(heizlastEingang(RAUM, d, p, () => ({ u: 0.25 })), p);
  // Boden 0,25 · 20 · 15 = 75; Wand 0,2 · (12 − 2) · 30 = 60; Fenster 1 · 2 · 30 = 60
  assert.deepEqual(e.zeilen.map((z) => z.phi_w), [75, 60, 60]);
  assert.equal(e.heizlast_w, 195);
  // eigener U-Wert des Fensters hat Vorrang
  const p2 = mitOeffnungU(p, "o1", 0.8);
  assert.equal(heizlastRaum(heizlastEingang(RAUM, d, p2, () => ({ u: 0.25 })), p2).zeilen[2]!.phi_w, 48);
  assert.deepEqual(mitOeffnungU(p2, "o1", null).oeffnungen, {});
});

const VIELECKE: RaumFlaeche[] = [{ key: "r1", name: "Wohnen", geschossId: "g", punkte: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 400 }, { x: 0, y: 400 }] }];

function punkt(id: string, art: string, x: number, y: number, eigenschaften: Record<string, string | number | null> = {}): InstElement {
  return { id, type: INST_PUNKT, data: { geschossId: "g", gewerk: art.startsWith("fb") ? "fb" : "lu", art, name: "", x, y, eigenschaften } };
}

test("Heizkreise: Raum aus der Lage, Verteiler am Anschluss, eigene Werte vor den allgemeinen", () => {
  const kreis: InstElement = {
    id: "hk1",
    type: INST_HEIZKREIS,
    data: {
      geschossId: "g",
      gewerk: "fb",
      name: "",
      flaeche: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }],
      verlegeabstand_cm: 15,
      randabstand_cm: 10,
      muster: "maeander",
      winkel_grad: 0,
      anschluss: { x: 0, y: 350 },
      zuleitung: [],
      eigenschaften: {},
    },
  };
  const elemente = [kreis, punkt("v1", "fb_verteiler", 10, 360), punkt("v2", "fb_verteiler", 900, 900)];
  const p = mitHeizkreis(projekt({ rohr_innen_mm: 12, k_w_m2k: 4 }), "hk1", { k_w_m2k: 3.2 });
  const [e] = heizkreisEingaenge(elemente, VIELECKE, p, (id) => (id === "g|r1" ? 21 : null));
  assert.ok(e);
  assert.equal(e.name, "Heizkreis 1");
  assert.equal(e.raumKey, "g|r1");
  assert.equal(e.verteilerId, "v1");
  assert.equal(e.raum_c, 21);
  assert.equal(e.innen_mm, 12);
  assert.equal(e.k_w_m2k, 3.2);
  assert.equal(e.flaeche_m2, 12);
  assert.ok(e.rohr_m != null && e.rohr_m > 60 && e.rohr_m < 100, String(e.rohr_m));
  // ohne Anschluss: nur bei genau einem Verteiler im Geschoss
  assert.equal(verteilerVon(null, "g", elemente), null);
  assert.equal(verteilerVon(null, "g", elemente.slice(0, 2)), "v1");
  assert.equal(verteilerVon({ x: 0, y: 0 }, "anderes", elemente), null);
  // ein Eintrag ohne Werte fällt weg
  assert.deepEqual(mitHeizkreis(p, "hk1", { k_w_m2k: null }).heizkreise, {});
});

test("Lüftung: Ventile mit Raum und Volumenstrom, Kanal gehört zum Ventil an seinem Ende", () => {
  const kanal: InstElement = {
    id: "k1",
    type: INST_LEITUNG,
    data: { geschossId: "g", gewerk: "lu", art: "lu_kanal_zuluft", name: "", punkte: [{ x: 900, y: 100 }, { x: 100, y: 100 }], eigenschaften: { querschnitt: "rund" } },
  };
  const lose: InstElement = { ...kanal, id: "k2", data: { ...kanal.data, art: "lu_kanal_abluft", punkte: [{ x: 900, y: 300 }, { x: 600, y: 300 }], eigenschaften: {} } };
  const { ventile, kanaele } = lueftungEingaenge(
    [punkt("z1", "lu_zuluftventil", 100, 100, { volumenstrom: "30,5" }), punkt("a1", "lu_abluftventil", 2000, 2000, { volumenstrom: 40 }), punkt("g1", "lu_geraet", 900, 100), kanal, lose],
    VIELECKE,
  );
  assert.deepEqual(ventile, [
    { id: "z1", name: "Zuluftventil", luftart: "zuluft", raumKey: "g|r1", volumenstrom_m3h: 30.5 },
    { id: "a1", name: "Abluftventil", luftart: "abluft", raumKey: null, volumenstrom_m3h: 40 },
  ]);
  assert.deepEqual(kanaele, [
    { id: "k1", name: "Kanal Zuluft 1", art: "zuluft", form: "rund", laenge_m: 8, ventilIds: ["z1"] },
    { id: "k2", name: "Kanal Abluft 2", art: "abluft", form: null, laenge_m: 3, ventilIds: [] },
  ]);
});

test("Zahl aus einer Eigenschaft", () => {
  assert.equal(eigenschaftZahl("12,5"), 12.5);
  assert.equal(eigenschaftZahl(7), 7);
  assert.equal(eigenschaftZahl(""), null);
  assert.equal(eigenschaftZahl("viel"), null);
  assert.equal(eigenschaftZahl(null), null);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AUSL_PROJEKT_ID,
  auslRaumId,
  heizlastRaum,
  heizlastSumme,
  leseProjekt,
  LEERES_PROJEKT,
  leseRaum,
  LUFT_WAERMEKAPAZITAET_WH_M3K,
  lueftungsverlust,
  opakeFlaeche,
  type HeizlastFlaeche,
  type HeizlastRaum,
} from "./index.ts";

const RAND = { aussen_c: -10, erdreich_c: 5, unbeheizt_c: 10 };

function flaeche(teil: Partial<HeizlastFlaeche> & Pick<HeizlastFlaeche, "key">): HeizlastFlaeche {
  return { name: teil.key, art: "wand", brutto_m2: 10, u: 0.2, uQuelle: "aufbau", grenzt: "aussen", gegen_c: null, oeffnungen: [], ...teil };
}

function raum(teil: Partial<HeizlastRaum> = {}): HeizlastRaum {
  return { key: "r1", name: "Wohnen", beheizt: true, innen_c: 20, luftwechsel_1h: 0.5, volumen_m3: 50, bodenflaeche_m2: 20, flaechen: [], ...teil };
}

test("Stoffwert der Luft: 1,2 · 1005 / 3600 = 0,335 Wh/(m³K)", () => {
  assert.equal(Math.round(LUFT_WAERMEKAPAZITAET_WH_M3K * 1000) / 1000, 0.335);
});

test("Lüftungswärmeverlust: 0,335 · n · V · Δθ", () => {
  // 0,335 · 0,5 · 50 · 30 = 251,25 → 251,3 (auf Zehntel)
  assert.equal(lueftungsverlust(0.5, 50, 20, -10), 251.3);
});

test("Transmission einer Außenwand: U · A · Δθ", () => {
  const e = heizlastRaum(raum({ luftwechsel_1h: 0, flaechen: [flaeche({ key: "wand:a" })] }), RAND);
  // 0,2 · 10 · 30 = 60
  assert.equal(e.zeilen[0]!.phi_w, 60);
  assert.equal(e.zeilen[0]!.delta_k, 30);
  assert.equal(e.lueftung_w, 0);
  assert.equal(e.heizlast_w, 60);
  assert.equal(e.jeM2_w, 3);
  assert.deepEqual(e.fehlt, []);
});

test("Fenster wird von der Wand abgezogen und mit eigenem U-Wert gerechnet", () => {
  const f = flaeche({ key: "wand:a", oeffnungen: [{ id: "o1", name: "Fenster 1", art: "fenster", flaeche_m2: 2, u: 1 }] });
  assert.equal(opakeFlaeche(f), 8);
  const e = heizlastRaum(raum({ luftwechsel_1h: 0, flaechen: [f] }), RAND);
  // Wand 0,2 · 8 · 30 = 48; Fenster 1 · 2 · 30 = 60
  assert.deepEqual(e.zeilen.map((z) => z.phi_w), [48, 60]);
  assert.equal(e.zeilen[1]!.id, "wand:a#o1");
  assert.equal(e.heizlast_w, 108);
});

test("grenzt an: Erdreich, unbeheizt, beheizt und eigene Temperatur", () => {
  const e = heizlastRaum(
    raum({
      luftwechsel_1h: 0,
      flaechen: [
        flaeche({ key: "boden", art: "boden", grenzt: "erdreich" }), // 0,2 · 10 · 15 = 30
        flaeche({ key: "wand:u", grenzt: "unbeheizt" }), // 0,2 · 10 · 10 = 20
        flaeche({ key: "wand:b", grenzt: "beheizt", u: null, uQuelle: null }), // kein Strom, U nicht nötig
        flaeche({ key: "wand:bad", grenzt: "beheizt", gegen_c: 24 }), // 0,2 · 10 · −4 = −8
      ],
    }),
    RAND,
  );
  assert.deepEqual(e.zeilen.map((z) => z.phi_w), [30, 20, 0, -8]);
  assert.equal(e.heizlast_w, 42);
});

test("Fehlende Eingaben: keine Summe, aber eine Liste dessen, was fehlt", () => {
  const e = heizlastRaum(
    raum({
      innen_c: null,
      luftwechsel_1h: null,
      flaechen: [flaeche({ key: "wand:a", name: "Wand 1", grenzt: null }), flaeche({ key: "wand:b", name: "Wand 2", u: null, uQuelle: null, uFehlt: "kein Aufbau" })],
    }),
    { aussen_c: null, erdreich_c: null, unbeheizt_c: null },
  );
  assert.equal(e.heizlast_w, null);
  assert.equal(e.jeM2_w, null);
  assert.deepEqual(e.fehlt, [
    "Innentemperatur fehlt",
    "Wand 1: „grenzt an“ nicht festgelegt",
    "Wand 2: Außentemperatur fehlt",
    "Wand 2: U-Wert fehlt (kein Aufbau)",
    "Luftwechsel fehlt",
  ]);
});

test("Fenster einer Wand ohne „grenzt an“: nicht gerechnet, Meldung nur an der Wand", () => {
  const f = flaeche({ key: "wand:a", name: "Wand 1", grenzt: null, oeffnungen: [{ id: "o1", name: "Fenster 1", art: "fenster", flaeche_m2: 2, u: null }] });
  const e = heizlastRaum(raum({ luftwechsel_1h: 0, flaechen: [f] }), RAND);
  assert.deepEqual(e.zeilen.map((z) => z.phi_w), [null, null]);
  assert.deepEqual(e.fehlt, ["Wand 1: „grenzt an“ nicht festgelegt", "Fenster 1: U-Wert des Fensters fehlt"]);
  // gegen einen beheizten Raum braucht die Tür keinen U-Wert
  const innen = heizlastRaum(raum({ luftwechsel_1h: 0, flaechen: [{ ...f, grenzt: "beheizt", u: null, uQuelle: null }] }), RAND);
  assert.deepEqual(innen.fehlt, []);
  assert.equal(innen.heizlast_w, 0);
});

test("Lüftung braucht Volumen und Außentemperatur; Teil-Summe bleibt sichtbar", () => {
  const e = heizlastRaum(raum({ volumen_m3: null, flaechen: [flaeche({ key: "wand:a" })] }), RAND);
  assert.equal(e.transmissionTeil_w, 60);
  assert.equal(e.lueftung_w, null);
  assert.equal(e.heizlast_w, null);
  assert.deepEqual(e.fehlt, ["Raumvolumen fehlt (Raumhöhe eintragen)"]);
});

test("Unbeheizter Raum wird nicht gerechnet und zählt nicht in der Summe", () => {
  const a = heizlastRaum(raum({ luftwechsel_1h: 0, flaechen: [flaeche({ key: "wand:a" })] }), RAND);
  const b = heizlastRaum(raum({ key: "r2", beheizt: false, innen_c: null }), RAND);
  const c = heizlastRaum(raum({ key: "r3", innen_c: null }), RAND);
  assert.deepEqual(b.fehlt, []);
  assert.equal(b.heizlast_w, null);
  assert.deepEqual(heizlastSumme([a, b]), { raeume: 1, vollstaendig: 1, summe_w: 60, komplett: true, flaeche_m2: 20, jeM2_w: 3 });
  const s = heizlastSumme([a, b, c]);
  assert.equal(s.komplett, false);
  assert.equal(s.vollstaendig, 1);
  assert.equal(heizlastSumme([]).komplett, false);
});

test("Gespeichertes wird nachsichtig gelesen", () => {
  assert.deepEqual(leseProjekt(null), { ...LEERES_PROJEKT });
  const p = leseProjekt({ aussen_c: -12, u_fenster: 0.9, u_tuer: -1, oeffnungen: { a: 1.1, b: "x", c: 0 }, heizkreise: { h: { innen_mm: 12, zusatz_mbar: -3 } }, pv: [{ id: "d1", lage: "quer", module: 7.9 }, { name: "ohne id" }] });
  assert.equal(p.aussen_c, -12);
  assert.equal(p.u_fenster, 0.9);
  assert.equal(p.u_tuer, null);
  assert.deepEqual(p.oeffnungen, { a: 1.1 });
  assert.deepEqual(p.heizkreise, { h: { innen_mm: 12, k_w_m2k: null, zusatz_mbar: null } });
  assert.equal(p.pv.length, 1);
  assert.equal(p.pv[0]!.lage, "quer");
  assert.equal(p.pv[0]!.module, 7);
  const r = leseRaum({ beheizt: false, innen_c: 20, luftwechsel_1h: -1, flaechen: { boden: { grenzt: "erdreich", u_wert: 0.3 }, x: { grenzt: "quatsch" } } }, "g", "r");
  assert.equal(r.beheizt, false);
  assert.equal(r.luftwechsel_1h, null);
  assert.deepEqual(r.flaechen, { boden: { grenzt: "erdreich", gegen_c: null, u_wert: 0.3 }, x: { grenzt: null, gegen_c: null, u_wert: null } });
  assert.equal(leseRaum(undefined, "g", "r").beheizt, true);
});

test("Feste Element-ids", () => {
  assert.equal(auslRaumId("g", "r"), auslRaumId("g", "r"));
  assert.notEqual(auslRaumId("g", "r"), auslRaumId("g", "r2"));
  assert.notEqual(auslRaumId("g", "r"), AUSL_PROJEKT_ID);
});

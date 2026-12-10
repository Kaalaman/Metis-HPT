import assert from "node:assert/strict";
import { test } from "node:test";
import {
  anzahlImRaster,
  durchfluss,
  heizkreiseRechnen,
  hydraulischerDurchmesser,
  kanaeleRechnen,
  kanalQuerschnitt,
  kreisflaeche,
  leerePvFlaeche,
  LUFT,
  luftmengen,
  pvFlaeche,
  pvSumme,
  raumDeckung,
  reibungszahl,
  rohrreibung,
  verteilerSummen,
  waermeabgabe,
  WASSER,
  WASSER_VISKOSITAET_PA_S,
  type HeizkreisEingang,
  type KanalEingang,
  type VentilEingang,
} from "./index.ts";

const nah = (ist: number | null, soll: number, tol: number) => assert.ok(ist != null && Math.abs(ist - soll) <= tol, `${ist} statt ${soll} ± ${tol}`);

// ---------------------------------------------------------------- Strömung

test("Rohrreibungszahl: laminar 64/Re, darüber Blasius, Übergang gekennzeichnet", () => {
  assert.deepEqual(reibungszahl(1000), { lambda: 0.064, bereich: "laminar" });
  assert.equal(reibungszahl(3000).bereich, "uebergang");
  assert.equal(reibungszahl(10000).bereich, "turbulent");
  // 0,3164 / 10000^0,25 = 0,3164 / 10 = 0,03164
  nah(reibungszahl(10000).lambda, 0.03164, 1e-9);
  assert.equal(reibungszahl(0).lambda, 0);
});

test("Laminar stimmt Darcy-Weisbach mit Hagen-Poiseuille überein: Δp = 32 · μ · L · v / d²", () => {
  const d = 0.012;
  const strom = 0.5 / 1000 / 60; // 0,5 l/min
  const r = rohrreibung(strom, kreisflaeche(d), d, 60, WASSER);
  assert.equal(r.bereich, "laminar");
  // v = 8,333e-6 / 1,131e-4 = 0,0737 m/s; Δp = 32 · 0,0008 · 60 · 0,0737 / 0,000144 ≈ 786 Pa
  nah(r.v_ms, 0.0737, 0.0001);
  nah(r.druck_pa, (32 * WASSER_VISKOSITAET_PA_S * 60 * r.v_ms) / (d * d), 1e-6);
  nah(r.druck_pa, 786, 1);
});

test("Hydraulischer Durchmesser: Quadrat = Kantenlänge, Rechteck 2bh/(b+h)", () => {
  nah(hydraulischerDurchmesser(0.1, 0.1), 0.1, 1e-12);
  nah(hydraulischerDurchmesser(0.14, 0.05), 0.07368, 0.00001);
});

// ---------------------------------------------------------------- Heizung

const RAND = { vorlauf_c: 30, ruecklauf_c: 25 };

function kreis(teil: Partial<HeizkreisEingang> & Pick<HeizkreisEingang, "id">): HeizkreisEingang {
  return { name: teil.id, raumKey: "r1", verteilerId: "v1", flaeche_m2: 10, rohr_m: 80, verlegeabstand_cm: 15, raum_c: 20, innen_mm: 12, k_w_m2k: 4, zusatz_mbar: 0, ...teil };
}

test("Wärmeabgabe und Durchfluss wie in der Tabelle: q = k · (θm − θRaum), V̇ = Φ / (c · Δθ · ρ)", () => {
  // θm = 27,5; q = 4 · 7,5 = 30 W/m²
  assert.equal(waermeabgabe(4, 30, 25, 20), 30);
  // 300 W / (4180 · 5) = 0,014354 kg/s → / 996 kg/m³ → 0,8647 l/min
  nah(durchfluss(300, 5), 0.8647, 0.0001);
});

test("Heizkreis: Leistung, Durchfluss, Druckverlust", () => {
  const [e] = heizkreiseRechnen([kreis({ id: "a" })], RAND);
  assert.ok(e);
  assert.equal(e.q_w_m2, 30);
  assert.equal(e.leistung_w, 300);
  assert.equal(e.durchfluss_l_min, 0.865);
  assert.equal(e.bereich, "laminar");
  // v = 1,4412e-5 / 1,131e-4 = 0,1274 m/s; Δp = 32 · 0,0008 · 80 · 0,1274 / 0,000144 ≈ 1812 Pa = 18,1 mbar
  nah(e.v_ms, 0.127, 0.001);
  nah(e.reibung_mbar, 18.12, 0.05);
  assert.deepEqual(e.fehlt, []);
});

test("Abgleich je Verteiler: ungünstigster Kreis, Drosseldruck, Summen", () => {
  const e = heizkreiseRechnen([kreis({ id: "a", rohr_m: 80 }), kreis({ id: "b", rohr_m: 40, zusatz_mbar: 2 }), kreis({ id: "c", verteilerId: "v2" })], RAND);
  const [a, b, c] = e;
  assert.ok(a && b && c);
  assert.equal(a.unguenstigster, true);
  assert.equal(a.drossel_mbar, 0);
  assert.equal(b.unguenstigster, false);
  // b: halbe Länge → halbe Reibung, plus 2 mbar Zusatz
  nah(b.druck_mbar, a.reibung_mbar! / 2 + 2, 0.01);
  nah(b.drossel_mbar, a.druck_mbar! - b.druck_mbar!, 0.011);
  assert.equal(c.unguenstigster, true);
  const s = verteilerSummen(e);
  assert.equal(s.length, 2);
  assert.equal(s[0]!.kreise, 2);
  assert.equal(s[0]!.leistung_w, 600);
  nah(s[0]!.durchfluss_l_min, 1.73, 0.001);
  assert.equal(s[0]!.druck_mbar, a.druck_mbar);
});

test("Heizkreis mit fehlenden Eingaben: kein Ergebnis, kein Abgleich am Verteiler", () => {
  const e = heizkreiseRechnen([kreis({ id: "a" }), kreis({ id: "b", k_w_m2k: null, innen_mm: null })], RAND);
  assert.deepEqual(e[1]!.fehlt, ["Wärmeabgabe k fehlt", "Innendurchmesser des Rohrs fehlt"]);
  assert.equal(e[1]!.leistung_w, null);
  assert.equal(e[0]!.drossel_mbar, null);
  const kalt = heizkreiseRechnen([kreis({ id: "a", raum_c: 28 })], RAND);
  assert.deepEqual(kalt[0]!.fehlt, ["mittlere Heizwassertemperatur liegt nicht über der Raumtemperatur"]);
  const ohne = heizkreiseRechnen([kreis({ id: "a" })], { vorlauf_c: 25, ruecklauf_c: 25 });
  assert.ok(ohne[0]!.fehlt.includes("Vorlauf muss wärmer sein als der Rücklauf"));
  assert.equal(ohne[0]!.durchfluss_l_min, null);
});

test("Deckung je Raum: Leistung der Kreise gegen die Heizlast, nötige Fläche", () => {
  const e = heizkreiseRechnen([kreis({ id: "a" }), kreis({ id: "b", flaeche_m2: 5 }), kreis({ id: "c", raumKey: "r2" })], RAND);
  const d = raumDeckung("r1", 600, e);
  assert.equal(d.kreise, 2);
  assert.equal(d.leistung_w, 450);
  assert.equal(d.deckung_prozent, 75);
  // 600 W / 30 W/m² = 20 m²
  assert.equal(d.noetigeFlaeche_m2, 20);
  assert.equal(d.belegteFlaeche_m2, 15);
  assert.equal(raumDeckung("r1", null, e).deckung_prozent, null);
  assert.equal(raumDeckung("r9", 100, e).leistung_w, null);
});

// ---------------------------------------------------------------- Lüftung

const VENTILE: VentilEingang[] = [
  { id: "z1", name: "Zuluft Wohnen", luftart: "zuluft", raumKey: "wohnen", volumenstrom_m3h: 40 },
  { id: "z2", name: "Zuluft Schlafen", luftart: "zuluft", raumKey: "schlafen", volumenstrom_m3h: 30 },
  { id: "a1", name: "Abluft Bad", luftart: "abluft", raumKey: "bad", volumenstrom_m3h: 40 },
  { id: "a2", name: "Abluft Küche", luftart: "abluft", raumKey: "kueche", volumenstrom_m3h: 30 },
];
const MASSE = { rund_mm: 75, flach_b_mm: 140, flach_h_mm: 50, grenze_ms: 2.5 };

test("Luftmengen je Raum, Luftwechsel und Bilanz", () => {
  const { raeume, bilanz } = luftmengen(VENTILE, (k) => (k === "wohnen" ? 80 : null));
  assert.deepEqual(bilanz, { zuluft_m3h: 70, abluft_m3h: 70, differenz_m3h: 0, ohneWert: 0, ohneRaum: 0 });
  assert.equal(raeume.find((r) => r.raumKey === "wohnen")!.luftwechsel_1h, 0.5);
  assert.equal(raeume.find((r) => r.raumKey === "bad")!.luftwechsel_1h, null);
  const lueckig = luftmengen([...VENTILE, { id: "x", name: "", luftart: "zuluft", raumKey: null, volumenstrom_m3h: null }], () => null);
  assert.equal(lueckig.bilanz.ohneWert, 1);
  assert.equal(lueckig.bilanz.ohneRaum, 1);
});

test("Kanalquerschnitt: rund und flach, fehlende Maße werden genannt", () => {
  const rund = kanalQuerschnitt("rund", MASSE);
  assert.ok(!("fehlt" in rund));
  nah(rund.a_m2, 0.0044179, 1e-6);
  const flach = kanalQuerschnitt("flach", MASSE);
  assert.ok(!("fehlt" in flach));
  nah(flach.a_m2, 0.007, 1e-9);
  assert.deepEqual(kanalQuerschnitt(null, MASSE), { fehlt: "Querschnitt am Kanal nicht gewählt (Reiter Installation)" });
  assert.deepEqual(kanalQuerschnitt("rund", { ...MASSE, rund_mm: null }), { fehlt: "Innendurchmesser runder Kanäle fehlt" });
});

test("Kanäle: Volumenstrom vom Ventil, geteilt auf zwei Kanäle, Außenluft als Summe", () => {
  const kanal = (teil: Partial<KanalEingang> & Pick<KanalEingang, "id">): KanalEingang => ({ name: teil.id, art: "zuluft", form: "rund", laenge_m: 10, ventilIds: [], ...teil });
  const { bilanz } = luftmengen(VENTILE, () => null);
  const e = kanaeleRechnen(
    [kanal({ id: "k1", ventilIds: ["z2"] }), kanal({ id: "k2", ventilIds: ["z1"] }), kanal({ id: "k3", ventilIds: ["z1"] }), kanal({ id: "k4", art: "aussenluft" }), kanal({ id: "k5" })],
    VENTILE,
    MASSE,
    bilanz,
  );
  const [k1, k2, k3, k4, k5] = e;
  assert.ok(k1 && k2 && k3 && k4 && k5);
  // 30 m³/h in Ø 75 mm: v = 0,008333 / 0,0044179 = 1,886 m/s; Re = 1,886 · 0,075 / 15e-6 = 9431
  assert.equal(k1.volumenstrom_m3h, 30);
  nah(k1.v_ms, 1.89, 0.006);
  nah(k1.reynolds, 9431, 5);
  assert.equal(k1.bereich, "turbulent");
  // λ = 0,3164 / 9431^0,25 = 0,03211; Δp = 0,03211 · 10 / 0,075 · 1,2 · 1,886² / 2 ≈ 9,1 Pa
  nah(k1.druck_pa, 9.1, 0.1);
  assert.equal(k1.zuSchnell, false);
  assert.equal(k2.volumenstrom_m3h, 20);
  assert.equal(k3.volumenstrom_m3h, 20);
  assert.equal(k4.volumenstrom_m3h, 70);
  assert.equal(k4.herkunft, "summe");
  assert.equal(k4.zuSchnell, true); // 70 m³/h in Ø 75 mm ≈ 4,4 m/s
  assert.deepEqual(k5.fehlt, ["endet an keinem Ventil – Volumenstrom nicht bestimmbar"]);
  assert.equal(k5.druck_pa, null);
});

test("Luft: Dichte und Viskosität wie dokumentiert", () => {
  assert.deepEqual(LUFT, { dichte_kg_m3: 1.2, nu_m2_s: 15e-6 });
});

// ---------------------------------------------------------------- PV

test("Raster: Anzahl in einer Richtung", () => {
  // nutzbar 960; (960 + 2) / (113 + 2) = 8,37 → 8
  assert.equal(anzahlImRaster(1000, 20, 113, 2), 8);
  assert.equal(anzahlImRaster(100, 20, 113, 2), 0);
  // genau passend: 2 · 100 + 1 · 2 = 202
  assert.equal(anzahlImRaster(202, 0, 100, 2), 2);
});

test("PV-Fläche: Belegung hoch und quer, Leistung, Ertrag", () => {
  const f = { ...leerePvFlaeche("d1", "Süd"), breite_cm: 1000, tiefe_cm: 500, rand_cm: 20, modul_lang_cm: 172, modul_kurz_cm: 113, fuge_cm: 2, modul_wp: 430, ertrag_kwh_kwp: 950 };
  const hoch = pvFlaeche(f);
  // Traufe: 8 Spalten (siehe oben); Neigung: (460 + 2) / 174 = 2,66 → 2 Reihen
  assert.equal(hoch.spalten, 8);
  assert.equal(hoch.reihen, 2);
  assert.equal(hoch.module, 16);
  // 16 · 430 Wp = 6,88 kWp; · 950 = 6536 kWh
  assert.equal(hoch.leistung_kwp, 6.88);
  assert.equal(hoch.ertrag_kwh, 6536);
  assert.deepEqual(hoch.fehlt, []);
  const quer = pvFlaeche({ ...f, lage: "quer" });
  // Traufe: 962 / 174 = 5,53 → 5; Neigung: 462 / 115 = 4,02 → 4
  assert.equal(quer.module, 20);
  const fest = pvFlaeche({ ...f, module: 20 });
  assert.equal(fest.module, 20);
  assert.equal(fest.hinweise.length, 1);
  const s = pvSumme([hoch, quer]);
  assert.equal(s.module, 36);
  assert.equal(s.leistung_kwp, 15.48);
  assert.equal(s.ertrag_kwh, 6536 + 8170);
});

test("PV-Fläche ohne Eingaben nennt, was fehlt", () => {
  const e = pvFlaeche(leerePvFlaeche("d1", ""));
  assert.deepEqual(e.fehlt, ["Maße der Dachfläche fehlen", "Modulmaße fehlen", "Nennleistung des Moduls fehlt", "spezifischer Jahresertrag fehlt"]);
  assert.equal(e.module, null);
  assert.equal(pvSumme([e]).ertrag_kwh, null);
});

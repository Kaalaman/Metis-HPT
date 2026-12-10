/**
 * Lüftung: Luftmengen je Raum, Bilanz und Druckverlust der Kanäle – als Überschlag, kein
 * Lüftungskonzept nach einer Norm.
 *
 * Grundlage sind die Ventile und Kanäle aus dem Reiter „Installation“:
 *  - Luftmenge eines Raums = Summe der Volumenströme seiner Zuluft- bzw. Abluftventile
 *    (Eigenschaft „Volumenstrom“ am Ventil). Luftwechsel n = V̇ / V.
 *  - Bilanz: Summe Zuluft gegen Summe Abluft.
 *  - Ein Kanal, der an einem Ventil endet, führt dessen Volumenstrom; enden mehrere Kanäle am
 *    selben Ventil, teilt er sich gleichmäßig auf.
 *  - Kanäle für Außenluft und Fortluft führen die ganze Zuluft bzw. Abluft.
 *  - Druckverlust je Kanal: Rohrreibung über seine Länge (stroemung.ts), bei flachen und
 *    rechteckigen Kanälen mit dem hydraulischen Durchmesser und dem Querschnitt b · h.
 *
 * Grenzen:
 *  - Kanäle ohne Ventil am Ende (Sammelkanäle, Abzweige) werden nicht durchgerechnet: ein
 *    verzweigtes Netz wird nicht aufgelöst.
 *  - Bögen, Verteiler, Ventile, Schalldämpfer und das Gerät fehlen im Druckverlust.
 *  - Flache Kanäle sind als Rechteck b · h gerechnet (ohne gerundete Ecken); gewellte Rohre sind
 *    rauer als die Formel annimmt.
 *  - Soll-Luftmengen (welcher Raum wie viel braucht) gibt das Programm nicht vor.
 *
 * Rechenweg wie in der Tabelle „Lüftung.xlsx“ des Nutzers, Blatt „Berechnung“ (dort Re mit festen
 * 74 mm und eingetragenem λ; hier Re und λ aus dem tatsächlichen Querschnitt).
 */

import { LUFT_DICHTE_KG_M3 } from "./heizlast.ts";
import { hydraulischerDurchmesser, kreisflaeche, rohrreibung, type Medium, type Stroemungsbereich } from "./stroemung.ts";

/**
 * Kinematische Viskosität der Luft bei etwa 20 °C: 15 · 10⁻⁶ m²/s (auch in der Tabelle des
 * Nutzers verwendet). Ohne geprüfte Quelle, siehe Prüfliste.
 */
export const LUFT_NU_M2_S = 15e-6;
export const LUFT: Medium = { dichte_kg_m3: LUFT_DICHTE_KG_M3, nu_m2_s: LUFT_NU_M2_S };

export const LUEFTUNG_NICHT_ENTHALTEN: readonly string[] = [
  "Soll-Luftmengen je Raum und Nutzung (kein Lüftungskonzept)",
  "verzweigte Netze: Kanäle ohne Ventil am Ende",
  "Bögen, Verteiler, Ventile, Schalldämpfer, Gerät (Einzelwiderstände)",
  "Rauigkeit gewellter Rohre",
  "Schall",
];

export type Luftart = "zuluft" | "abluft";

export interface VentilEingang {
  id: string;
  name: string;
  luftart: Luftart;
  raumKey: string | null;
  /** Volumenstrom in m³/h; null = nicht eingetragen. */
  volumenstrom_m3h: number | null;
}

export type KanalArt = "zuluft" | "abluft" | "aussenluft" | "fortluft";
export type KanalForm = "rund" | "flach" | "rechteckig";

export interface KanalEingang {
  id: string;
  name: string;
  art: KanalArt;
  /** null = am Kanal nicht gewählt. */
  form: KanalForm | null;
  laenge_m: number;
  /** Ventile, an denen der Kanal endet (in der Regel eines). */
  ventilIds: readonly string[];
}

export interface KanalMasse {
  rund_mm: number | null;
  flach_b_mm: number | null;
  flach_h_mm: number | null;
  grenze_ms: number | null;
}

export interface RaumLuft {
  raumKey: string;
  zuluft_m3h: number;
  abluft_m3h: number;
  /** Ventile des Raums ohne eingetragenen Volumenstrom. */
  ohneWert: number;
  /** Luftwechsel aus der größeren der beiden Mengen; null ohne Volumen. */
  luftwechsel_1h: number | null;
}

export interface LuftBilanz {
  zuluft_m3h: number;
  abluft_m3h: number;
  /** Zuluft − Abluft. */
  differenz_m3h: number;
  /** Ventile ohne eingetragenen Volumenstrom (die Summen sind dann unvollständig). */
  ohneWert: number;
  /** Ventile ohne Raum. */
  ohneRaum: number;
}

/** Luftmengen je Raum aus den Ventilen. `volumen` liefert das Raumvolumen in m³ oder null. */
export function luftmengen(ventile: readonly VentilEingang[], volumen: (raumKey: string) => number | null): { raeume: RaumLuft[]; bilanz: LuftBilanz } {
  const map = new Map<string, RaumLuft>();
  const bilanz: LuftBilanz = { zuluft_m3h: 0, abluft_m3h: 0, differenz_m3h: 0, ohneWert: 0, ohneRaum: 0 };
  for (const v of ventile) {
    const menge = v.volumenstrom_m3h != null && v.volumenstrom_m3h > 0 ? v.volumenstrom_m3h : null;
    if (menge == null) bilanz.ohneWert++;
    else if (v.luftart === "zuluft") bilanz.zuluft_m3h += menge;
    else bilanz.abluft_m3h += menge;
    if (v.raumKey == null) {
      bilanz.ohneRaum++;
      continue;
    }
    let r = map.get(v.raumKey);
    if (!r) map.set(v.raumKey, (r = { raumKey: v.raumKey, zuluft_m3h: 0, abluft_m3h: 0, ohneWert: 0, luftwechsel_1h: null }));
    if (menge == null) r.ohneWert++;
    else if (v.luftart === "zuluft") r.zuluft_m3h += menge;
    else r.abluft_m3h += menge;
  }
  for (const r of map.values()) {
    const vol = volumen(r.raumKey);
    const menge = Math.max(r.zuluft_m3h, r.abluft_m3h);
    r.luftwechsel_1h = vol != null && vol > 0 && menge > 0 ? Math.round((menge / vol) * 100) / 100 : null;
  }
  bilanz.differenz_m3h = bilanz.zuluft_m3h - bilanz.abluft_m3h;
  return { raeume: [...map.values()], bilanz };
}

export interface KanalErgebnis {
  id: string;
  name: string;
  art: KanalArt;
  form: KanalForm | null;
  laenge_m: number;
  /** Volumenstrom im Kanal in m³/h; null = nicht bestimmbar. */
  volumenstrom_m3h: number | null;
  /** Woher der Volumenstrom kommt. */
  herkunft: "ventil" | "summe" | null;
  /** Durchströmter Querschnitt in cm². */
  querschnitt_cm2: number | null;
  v_ms: number | null;
  reynolds: number | null;
  bereich: Stroemungsbereich | null;
  druck_pa: number | null;
  /** true = schneller als die eingetragene Grenze. */
  zuSchnell: boolean;
  fehlt: string[];
}

/** Querschnitt in m² und (hydraulischer) Durchmesser in m; `fehlt` mit Grund, wenn Maße fehlen. */
export function kanalQuerschnitt(form: KanalForm | null, masse: KanalMasse): { a_m2: number; d_m: number } | { fehlt: string } {
  if (form == null) return { fehlt: "Querschnitt am Kanal nicht gewählt (Reiter Installation)" };
  if (form === "rund") {
    if (masse.rund_mm == null) return { fehlt: "Innendurchmesser runder Kanäle fehlt" };
    const d = masse.rund_mm / 1000;
    return { a_m2: kreisflaeche(d), d_m: d };
  }
  if (masse.flach_b_mm == null || masse.flach_h_mm == null) return { fehlt: "Innenmaße flacher Kanäle fehlen" };
  const b = masse.flach_b_mm / 1000;
  const h = masse.flach_h_mm / 1000;
  return { a_m2: b * h, d_m: hydraulischerDurchmesser(b, h) };
}

/** Rechnet die Kanäle. `bilanz` liefert die Mengen für Außenluft und Fortluft. */
export function kanaeleRechnen(kanaele: readonly KanalEingang[], ventile: readonly VentilEingang[], masse: KanalMasse, bilanz: LuftBilanz): KanalErgebnis[] {
  const ventil = new Map(ventile.map((v) => [v.id, v]));
  const anVentil = new Map<string, number>();
  for (const k of kanaele) for (const id of k.ventilIds) anVentil.set(id, (anVentil.get(id) ?? 0) + 1);

  return kanaele.map((k) => {
    const fehlt: string[] = [];
    let menge: number | null = null;
    let herkunft: KanalErgebnis["herkunft"] = null;
    if (k.art === "aussenluft" || k.art === "fortluft") {
      const summe = k.art === "aussenluft" ? bilanz.zuluft_m3h : bilanz.abluft_m3h;
      if (summe > 0 && bilanz.ohneWert === 0) {
        menge = summe;
        herkunft = "summe";
      } else fehlt.push(bilanz.ohneWert > 0 ? "Volumenstrom fehlt an einem Ventil" : "keine Ventile mit Volumenstrom");
    } else if (k.ventilIds.length === 0) fehlt.push("endet an keinem Ventil – Volumenstrom nicht bestimmbar");
    else {
      let summe = 0;
      for (const id of k.ventilIds) {
        const v = ventil.get(id);
        if (!v || v.volumenstrom_m3h == null || !(v.volumenstrom_m3h > 0)) {
          fehlt.push("Volumenstrom am Ventil fehlt");
          summe = NaN;
          break;
        }
        summe += v.volumenstrom_m3h / (anVentil.get(id) ?? 1);
      }
      if (Number.isFinite(summe)) {
        menge = summe;
        herkunft = "ventil";
      }
    }
    const q = kanalQuerschnitt(k.form, masse);
    if ("fehlt" in q) fehlt.push(q.fehlt);
    const aus: KanalErgebnis = {
      id: k.id,
      name: k.name,
      art: k.art,
      form: k.form,
      laenge_m: k.laenge_m,
      volumenstrom_m3h: menge == null ? null : Math.round(menge * 10) / 10,
      herkunft,
      querschnitt_cm2: "fehlt" in q ? null : Math.round(q.a_m2 * 1e4 * 10) / 10,
      v_ms: null,
      reynolds: null,
      bereich: null,
      druck_pa: null,
      zuSchnell: false,
      fehlt,
    };
    if (menge == null || "fehlt" in q) return aus;
    const r = rohrreibung(menge / 3600, q.a_m2, q.d_m, k.laenge_m, LUFT);
    aus.v_ms = Math.round(r.v_ms * 100) / 100;
    aus.reynolds = Math.round(r.reynolds);
    aus.bereich = r.bereich;
    aus.druck_pa = Math.round(r.druck_pa * 10) / 10;
    aus.zuSchnell = masse.grenze_ms != null && r.v_ms > masse.grenze_ms;
    return aus;
  });
}

/**
 * Gespeicherte Eingaben der Auslegung (Reiter „Technik“; Element-`type` + `data`, Hülle siehe
 * shared/element.ts).
 *
 * Grundsatz wie in der Installation: Technische Größen haben keine Vorgabewerte. Felder bleiben
 * leer (null), bis der Nutzer etwas einträgt; ohne Eingabe wird nicht gerechnet, sondern gemeldet,
 * was fehlt.
 *
 * Temperaturen in °C, U-Werte in W/(m²K), Luftwechsel in 1/h.
 */

import { festeId } from "../sketch/rooms.ts";

export const AUSL_PROJEKT = "ausl_projekt";
export const AUSL_RAUM = "ausl_raum";

/** Elementtypen dieses Moduls. */
export const AUSL_TYPEN: readonly string[] = [AUSL_PROJEKT, AUSL_RAUM];

/** Feste Element-id der Randbedingungen (eines je Speicherstand). */
export const AUSL_PROJEKT_ID = festeId("ausl_projekt");

/** Feste Element-id der Eingaben eines Raums (zwei Clients legen dasselbe Element an). */
export function auslRaumId(geschossId: string, raumKey: string): string {
  return festeId(`ausl_raum|${geschossId}|${raumKey}`);
}

/** Woran eine Fläche auf der anderen Seite grenzt. */
export type Grenzt = "aussen" | "erdreich" | "unbeheizt" | "beheizt";

export const GRENZT_REIHENFOLGE: readonly Grenzt[] = ["aussen", "erdreich", "unbeheizt", "beheizt"];

export const GRENZT_NAME: Readonly<Record<Grenzt, string>> = {
  aussen: "Außenluft",
  erdreich: "Erdreich",
  unbeheizt: "unbeheizter Raum",
  beheizt: "beheizter Raum",
};

/** Eigene Werte eines Heizkreises (Schlüssel in `AuslProjektData.heizkreise`: id des `inst_heizkreis`). */
export interface AuslHeizkreisData {
  /** Innendurchmesser des Rohrs; hat Vorrang vor dem Wert für alle Kreise. */
  innen_mm?: number | null;
  /** Wärmeabgabe je m² und Kelvin Übertemperatur; hat Vorrang vor dem Wert für alle Kreise. */
  k_w_m2k?: number | null;
  /** Zusätzlicher Druckverlust (Verteiler, Ventil, Anschlüsse), frei eingetragen. */
  zusatz_mbar?: number | null;
}

/** Eine Dachfläche mit Modulen (Rechteck: Breite entlang der Traufe, Tiefe entlang der Dachneigung). */
export interface AuslPvFlaeche {
  id: string;
  name: string;
  breite_cm: number | null;
  tiefe_cm: number | null;
  /** Freier Rand ringsum. */
  rand_cm: number | null;
  /** Modulmaße: lange und kurze Seite. */
  modul_lang_cm: number | null;
  modul_kurz_cm: number | null;
  /** Abstand zwischen den Modulen. */
  fuge_cm: number | null;
  /** "hoch" = lange Seite entlang der Dachneigung, "quer" = lange Seite entlang der Traufe. */
  lage: "hoch" | "quer";
  /** Nennleistung eines Moduls. */
  modul_wp: number | null;
  /** Erwarteter Jahresertrag je kWp für diese Fläche (Ausrichtung, Neigung, Standort) – Eingabe. */
  ertrag_kwh_kwp: number | null;
  /** Vom Nutzer festgelegte Modulzahl; leer = so viele, wie rechnerisch passen. */
  module?: number | null;
}

/** Typ `ausl_projekt`: Randbedingungen und Eingaben für den ganzen Speicherstand. */
export interface AuslProjektData {
  /** Außentemperatur, mit der ausgelegt wird. */
  aussen_c: number | null;
  /** Temperatur des Erdreichs an erdberührten Flächen. */
  erdreich_c: number | null;
  /** Temperatur in unbeheizten Nachbarräumen. */
  unbeheizt_c: number | null;
  /** U-Wert für alle Fenster ohne eigenen Wert. */
  u_fenster: number | null;
  /** U-Wert für alle Türen ohne eigenen Wert. */
  u_tuer: number | null;
  /** Eigener U-Wert je Öffnung (Schlüssel: id des Öffnungs-Elements). */
  oeffnungen: Record<string, number>;

  /* Heizung */
  vorlauf_c: number | null;
  ruecklauf_c: number | null;
  /** Innendurchmesser des Heizrohrs für alle Kreise. */
  rohr_innen_mm: number | null;
  /** Wärmeabgabe der Flächenheizung je m² und Kelvin Übertemperatur für alle Kreise (Herstellerangabe). */
  k_w_m2k: number | null;
  heizkreise: Record<string, AuslHeizkreisData>;

  /* Lüftung */
  /** Innendurchmesser runder Kanäle. */
  kanal_rund_mm: number | null;
  /** Innenmaße flacher und rechteckiger Kanäle. */
  kanal_flach_b_mm: number | null;
  kanal_flach_h_mm: number | null;
  /** Höchste gewünschte Luftgeschwindigkeit im Kanal; darüber gibt es einen Hinweis. */
  kanal_grenze_ms: number | null;

  /* PV */
  pv: AuslPvFlaeche[];
}

export const LEERES_PROJEKT: AuslProjektData = {
  aussen_c: null,
  erdreich_c: null,
  unbeheizt_c: null,
  u_fenster: null,
  u_tuer: null,
  oeffnungen: {},
  vorlauf_c: null,
  ruecklauf_c: null,
  rohr_innen_mm: null,
  k_w_m2k: null,
  heizkreise: {},
  kanal_rund_mm: null,
  kanal_flach_b_mm: null,
  kanal_flach_h_mm: null,
  kanal_grenze_ms: null,
  pv: [],
};

export function leerePvFlaeche(id: string, name: string): AuslPvFlaeche {
  return { id, name, breite_cm: null, tiefe_cm: null, rand_cm: null, modul_lang_cm: null, modul_kurz_cm: null, fuge_cm: null, lage: "hoch", modul_wp: null, ertrag_kwh_kwp: null, module: null };
}

/** Eingaben zu einer Fläche des Raums (Schlüssel: `flaecheKey` wie in `FlaecheData`). */
export interface AuslFlaecheData {
  grenzt: Grenzt | null;
  /** Eigene Temperatur auf der anderen Seite; hat Vorrang vor der Randbedingung. */
  gegen_c?: number | null;
  /** Eigener U-Wert; hat Vorrang vor dem U-Wert aus dem Aufbau. */
  u_wert?: number | null;
}

/** Typ `ausl_raum`: Eingaben der Auslegung zu einem Raum. */
export interface AuslRaumData {
  geschossId: string;
  raumKey: string;
  /** false = Raum wird nicht beheizt und nicht gerechnet. */
  beheizt: boolean;
  /** Innentemperatur, mit der ausgelegt wird. */
  innen_c: number | null;
  /** Luftwechsel mit Außenluft. */
  luftwechsel_1h: number | null;
  flaechen: Record<string, AuslFlaecheData>;
}

export function leererRaum(geschossId: string, raumKey: string): AuslRaumData {
  return { geschossId, raumKey, beheizt: true, innen_c: null, luftwechsel_1h: null, flaechen: {} };
}

const zahl = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const istObjekt = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const istGrenzt = (v: unknown): v is Grenzt => typeof v === "string" && (GRENZT_REIHENFOLGE as readonly string[]).includes(v);
const positiv = (v: unknown): number | null => {
  const n = zahl(v);
  return n != null && n > 0 ? n : null;
};
const nichtNegativ = (v: unknown): number | null => {
  const n = zahl(v);
  return n != null && n >= 0 ? n : null;
};

function lesePv(roh: unknown): AuslPvFlaeche[] {
  if (!Array.isArray(roh)) return [];
  const aus: AuslPvFlaeche[] = [];
  for (const v of roh) {
    if (!istObjekt(v) || typeof v.id !== "string" || !v.id) continue;
    const module = nichtNegativ(v.module);
    aus.push({
      id: v.id,
      name: typeof v.name === "string" ? v.name : "",
      breite_cm: positiv(v.breite_cm),
      tiefe_cm: positiv(v.tiefe_cm),
      rand_cm: nichtNegativ(v.rand_cm),
      modul_lang_cm: positiv(v.modul_lang_cm),
      modul_kurz_cm: positiv(v.modul_kurz_cm),
      fuge_cm: nichtNegativ(v.fuge_cm),
      lage: v.lage === "quer" ? "quer" : "hoch",
      modul_wp: positiv(v.modul_wp),
      ertrag_kwh_kwp: positiv(v.ertrag_kwh_kwp),
      module: module == null ? null : Math.floor(module),
    });
  }
  return aus;
}

/** Liest gespeicherte Randbedingungen nachsichtig (Fremdes und Unbrauchbares fällt weg). */
export function leseProjekt(roh: unknown): AuslProjektData {
  if (!istObjekt(roh)) return { ...LEERES_PROJEKT, oeffnungen: {}, heizkreise: {}, pv: [] };
  const oeffnungen: Record<string, number> = {};
  if (istObjekt(roh.oeffnungen)) {
    for (const [id, v] of Object.entries(roh.oeffnungen)) {
      const u = positiv(v);
      if (u != null) oeffnungen[id] = u;
    }
  }
  const heizkreise: Record<string, AuslHeizkreisData> = {};
  if (istObjekt(roh.heizkreise)) {
    for (const [id, v] of Object.entries(roh.heizkreise)) {
      if (!istObjekt(v)) continue;
      heizkreise[id] = { innen_mm: positiv(v.innen_mm), k_w_m2k: positiv(v.k_w_m2k), zusatz_mbar: nichtNegativ(v.zusatz_mbar) };
    }
  }
  return {
    aussen_c: zahl(roh.aussen_c),
    erdreich_c: zahl(roh.erdreich_c),
    unbeheizt_c: zahl(roh.unbeheizt_c),
    u_fenster: positiv(roh.u_fenster),
    u_tuer: positiv(roh.u_tuer),
    oeffnungen,
    vorlauf_c: zahl(roh.vorlauf_c),
    ruecklauf_c: zahl(roh.ruecklauf_c),
    rohr_innen_mm: positiv(roh.rohr_innen_mm),
    k_w_m2k: positiv(roh.k_w_m2k),
    heizkreise,
    kanal_rund_mm: positiv(roh.kanal_rund_mm),
    kanal_flach_b_mm: positiv(roh.kanal_flach_b_mm),
    kanal_flach_h_mm: positiv(roh.kanal_flach_h_mm),
    kanal_grenze_ms: positiv(roh.kanal_grenze_ms),
    pv: lesePv(roh.pv),
  };
}

/** Liest gespeicherte Raum-Eingaben nachsichtig. */
export function leseRaum(roh: unknown, geschossId: string, raumKey: string): AuslRaumData {
  const leer = leererRaum(geschossId, raumKey);
  if (!istObjekt(roh)) return leer;
  const flaechen: Record<string, AuslFlaecheData> = {};
  if (istObjekt(roh.flaechen)) {
    for (const [key, v] of Object.entries(roh.flaechen)) {
      if (!istObjekt(v)) continue;
      flaechen[key] = { grenzt: istGrenzt(v.grenzt) ? v.grenzt : null, gegen_c: zahl(v.gegen_c), u_wert: positiv(v.u_wert) };
    }
  }
  return { ...leer, beheizt: roh.beheizt !== false, innen_c: zahl(roh.innen_c), luftwechsel_1h: nichtNegativ(roh.luftwechsel_1h), flaechen };
}

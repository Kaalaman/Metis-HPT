/**
 * Flächenheizung: Leistung, Durchfluss und Druckverlust je Heizkreis, Vergleich mit der Heizlast
 * des Raums und Abgleich je Verteiler – als Überschlag, kein Nachweis.
 *
 * Rechenweg je Heizkreis (wie in der Tabelle „Heizung.xlsx“ des Nutzers, Blatt „Fußbodenheizung“):
 *   θm  = (θVorlauf + θRücklauf) / 2            mittlere Heizwassertemperatur
 *   q   = k · (θm − θRaum)                       Wärmeabgabe je m² [W/m²]
 *   Φ   = q · A                                  Leistung des Kreises [W], A = belegte Fläche
 *   ṁ   = Φ / (c · (θVorlauf − θRücklauf))       Massenstrom [kg/s]
 *   V̇   = ṁ / ρ                                  Volumenstrom, Anzeige in l/min
 *   Δp  = Rohrreibung über die ganze Rohrlänge (Feld + Zuleitung, siehe stroemung.ts)
 *         + frei eingetragener Zusatz für Verteiler und Ventile
 * Abgleich je Verteiler: Der Kreis mit dem größten Druckverlust bestimmt den Bedarf; jeder andere
 * Kreis muss den Unterschied abdrosseln.
 *
 * Eingaben, die das Programm nicht kennt und nicht annimmt:
 *  - k in W/(m²K): Wärmeabgabe der Fläche je Kelvin Übertemperatur. Hängt von System,
 *    Verlegeabstand, Überdeckung und Bodenbelag ab – aus den Unterlagen des Herstellers.
 *  - Innendurchmesser des Rohrs, Vorlauf- und Rücklauftemperatur.
 *
 * Unterschied zur Tabelle: Dort wird immer mit λ = 64/Re gerechnet; hier ab Re 2300 mit der
 * Formel für turbulente Strömung im glatten Rohr. Die Stoffwerte des Wassers gelten hier für etwa
 * 30 °C (die Tabelle rechnet mit 995 kg/m³, 4186 J/(kgK) und 0,001 Pa·s).
 */

import { kreisflaeche, rohrreibung, type Medium, type Stroemungsbereich } from "./stroemung.ts";

/**
 * Stoffwerte von Wasser bei etwa 30 °C, gerundete Literaturwerte ohne geprüfte Quelle
 * (docs/offene-punkte.json). Nicht temperaturabhängig gerechnet.
 */
export const WASSER_DICHTE_KG_M3 = 996;
export const WASSER_CP_J_KGK = 4180;
/** Dynamische Viskosität in Pa·s. */
export const WASSER_VISKOSITAET_PA_S = 0.0008;
export const WASSER: Medium = { dichte_kg_m3: WASSER_DICHTE_KG_M3, nu_m2_s: WASSER_VISKOSITAET_PA_S / WASSER_DICHTE_KG_M3 };

export const HEIZUNG_NICHT_ENTHALTEN: readonly string[] = [
  "Ermittlung von k aus dem Bodenaufbau (Eingabe nach Herstellerunterlagen)",
  "Wärmeabgabe nach unten",
  "Prüfung der Oberflächentemperatur des Bodens",
  "Wärmeabgabe der Zuleitungen in anderen Räumen",
  "Bögen, Verteiler und Ventile (nur als frei eingetragener Zusatz)",
  "Einstellwerte der Ventile am Verteiler (herstellerabhängig)",
  "Auswahl der Pumpe",
];

export interface HeizkreisEingang {
  id: string;
  name: string;
  /** Raum, in dem der Kreis liegt; null = keiner gefunden. */
  raumKey: string | null;
  /** Verteiler, an dem der Kreis hängt (für den Abgleich); null = keiner gefunden. */
  verteilerId: string | null;
  /** Belegte Fläche in m²; null = Kreis konnte nicht gerechnet werden. */
  flaeche_m2: number | null;
  /** Ganze Rohrlänge (Feld + Zuleitung) in m; null = nicht gerechnet. */
  rohr_m: number | null;
  verlegeabstand_cm: number | null;
  /** Innentemperatur des Raums. */
  raum_c: number | null;
  innen_mm: number | null;
  k_w_m2k: number | null;
  zusatz_mbar: number | null;
}

export interface HeizungRand {
  vorlauf_c: number | null;
  ruecklauf_c: number | null;
}

export interface HeizkreisTechnik {
  id: string;
  name: string;
  raumKey: string | null;
  verteilerId: string | null;
  flaeche_m2: number | null;
  rohr_m: number | null;
  verlegeabstand_cm: number | null;
  /** Wärmeabgabe je m² in W/m²; null = nicht berechenbar. */
  q_w_m2: number | null;
  /** Leistung in W. */
  leistung_w: number | null;
  /** Durchfluss in l/min. */
  durchfluss_l_min: number | null;
  v_ms: number | null;
  reynolds: number | null;
  bereich: Stroemungsbereich | null;
  /** Druckverlust aus Rohrreibung in mbar. */
  reibung_mbar: number | null;
  /** Rohrreibung + Zusatz in mbar. */
  druck_mbar: number | null;
  /** Abgleich: abzudrosselnder Druck gegenüber dem ungünstigsten Kreis am selben Verteiler. */
  drossel_mbar: number | null;
  /** true = dieser Kreis hat am Verteiler den größten Druckverlust. */
  unguenstigster: boolean;
  fehlt: string[];
  hinweise: string[];
}

const endlich = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Wärmeabgabe je m²: q = k · ((θV + θR)/2 − θRaum). */
export function waermeabgabe(k_w_m2k: number, vorlauf_c: number, ruecklauf_c: number, raum_c: number): number {
  return k_w_m2k * ((vorlauf_c + ruecklauf_c) / 2 - raum_c);
}

/** Durchfluss in l/min für eine Leistung bei gegebener Spreizung. */
export function durchfluss(leistung_w: number, spreizung_k: number): number {
  return (leistung_w / (WASSER_CP_J_KGK * spreizung_k) / WASSER_DICHTE_KG_M3) * 1000 * 60;
}

function einKreis(k: HeizkreisEingang, rand: HeizungRand): HeizkreisTechnik {
  const fehlt: string[] = [];
  const hinweise: string[] = [];
  const aus: HeizkreisTechnik = {
    id: k.id,
    name: k.name,
    raumKey: k.raumKey,
    verteilerId: k.verteilerId,
    flaeche_m2: k.flaeche_m2,
    rohr_m: k.rohr_m,
    verlegeabstand_cm: k.verlegeabstand_cm,
    q_w_m2: null,
    leistung_w: null,
    durchfluss_l_min: null,
    v_ms: null,
    reynolds: null,
    bereich: null,
    reibung_mbar: null,
    druck_mbar: null,
    drossel_mbar: null,
    unguenstigster: false,
    fehlt,
    hinweise,
  };
  if (!endlich(rand.vorlauf_c)) fehlt.push("Vorlauftemperatur fehlt");
  if (!endlich(rand.ruecklauf_c)) fehlt.push("Rücklauftemperatur fehlt");
  if (!endlich(k.raum_c)) fehlt.push(k.raumKey ? "Innentemperatur des Raums fehlt" : "kein Raum zugeordnet");
  if (!endlich(k.k_w_m2k)) fehlt.push("Wärmeabgabe k fehlt");
  if (!endlich(k.flaeche_m2) || !endlich(k.rohr_m)) fehlt.push("Rohrverlauf nicht gerechnet (Verlegeabstand im Reiter Installation eintragen)");
  if (!endlich(k.innen_mm)) fehlt.push("Innendurchmesser des Rohrs fehlt");

  const spreizung = endlich(rand.vorlauf_c) && endlich(rand.ruecklauf_c) ? rand.vorlauf_c - rand.ruecklauf_c : null;
  if (spreizung != null && !(spreizung > 0)) fehlt.push("Vorlauf muss wärmer sein als der Rücklauf");

  if (endlich(rand.vorlauf_c) && endlich(rand.ruecklauf_c) && endlich(k.raum_c) && endlich(k.k_w_m2k)) {
    const q = waermeabgabe(k.k_w_m2k, rand.vorlauf_c, rand.ruecklauf_c, k.raum_c);
    if (!(q > 0)) {
      fehlt.push("mittlere Heizwassertemperatur liegt nicht über der Raumtemperatur");
      return aus;
    }
    aus.q_w_m2 = r1(q);
    if (endlich(k.flaeche_m2)) aus.leistung_w = r1(q * k.flaeche_m2);
  }
  if (aus.leistung_w == null || spreizung == null || !(spreizung > 0)) return aus;
  const l_min = durchfluss(aus.leistung_w, spreizung);
  aus.durchfluss_l_min = r3(l_min);
  if (!endlich(k.innen_mm) || !endlich(k.rohr_m)) return aus;
  const d = k.innen_mm / 1000;
  const reib = rohrreibung(l_min / 1000 / 60, kreisflaeche(d), d, k.rohr_m, WASSER);
  aus.v_ms = r3(reib.v_ms);
  aus.reynolds = Math.round(reib.reynolds);
  aus.bereich = reib.bereich;
  aus.reibung_mbar = r2(reib.druck_pa / 100);
  aus.druck_mbar = r2(reib.druck_pa / 100 + (k.zusatz_mbar ?? 0));
  if (reib.bereich === "uebergang") hinweise.push("Strömung im Übergang zwischen laminar und turbulent – Druckverlust unsicher, gerechnet wie turbulent.");
  if (!endlich(k.zusatz_mbar)) hinweise.push("Ohne Zusatz für Verteiler und Ventile: nur Rohrreibung.");
  return aus;
}

/** Rechnet alle Heizkreise und den Abgleich je Verteiler. */
export function heizkreiseRechnen(kreise: readonly HeizkreisEingang[], rand: HeizungRand): HeizkreisTechnik[] {
  const aus = kreise.map((k) => einKreis(k, rand));
  const jeVerteiler = new Map<string, HeizkreisTechnik[]>();
  for (const e of aus) {
    if (e.verteilerId == null) continue;
    const l = jeVerteiler.get(e.verteilerId);
    if (l) l.push(e);
    else jeVerteiler.set(e.verteilerId, [e]);
  }
  for (const gruppe of jeVerteiler.values()) {
    // Abgleich nur, wenn für JEDEN Kreis am Verteiler ein Druckverlust vorliegt.
    if (gruppe.some((e) => e.druck_mbar == null)) continue;
    const max = Math.max(...gruppe.map((e) => e.druck_mbar!));
    let markiert = false;
    for (const e of gruppe) {
      e.drossel_mbar = r2(max - e.druck_mbar!);
      if (!markiert && e.druck_mbar === max) {
        e.unguenstigster = true;
        markiert = true;
      }
    }
  }
  return aus;
}

export interface VerteilerSumme {
  verteilerId: string | null;
  kreise: number;
  /** Summe der Durchflüsse in l/min; null, solange einer fehlt. */
  durchfluss_l_min: number | null;
  /** Größter Druckverlust; null, solange einer fehlt. */
  druck_mbar: number | null;
  leistung_w: number | null;
}

export function verteilerSummen(ergebnisse: readonly HeizkreisTechnik[]): VerteilerSumme[] {
  const map = new Map<string | null, HeizkreisTechnik[]>();
  for (const e of ergebnisse) {
    const l = map.get(e.verteilerId);
    if (l) l.push(e);
    else map.set(e.verteilerId, [e]);
  }
  return [...map.entries()].map(([verteilerId, l]) => ({
    verteilerId,
    kreise: l.length,
    durchfluss_l_min: l.every((e) => e.durchfluss_l_min != null) ? r3(l.reduce((s, e) => s + e.durchfluss_l_min!, 0)) : null,
    druck_mbar: l.every((e) => e.druck_mbar != null) ? Math.max(...l.map((e) => e.druck_mbar!)) : null,
    leistung_w: l.every((e) => e.leistung_w != null) ? r1(l.reduce((s, e) => s + e.leistung_w!, 0)) : null,
  }));
}

export interface RaumDeckung {
  raumKey: string;
  /** Heizlast aus dem Teilbereich Heizlast; null = dort unvollständig. */
  heizlast_w: number | null;
  kreise: number;
  /** Summe der Kreisleistungen; null, solange ein Kreis nicht gerechnet ist. */
  leistung_w: number | null;
  /** Leistung / Heizlast in Prozent. */
  deckung_prozent: number | null;
  /** Fläche, die bei der Wärmeabgabe der Kreise für die Heizlast nötig wäre; null ohne einheitliches q. */
  noetigeFlaeche_m2: number | null;
  belegteFlaeche_m2: number;
}

/** Vergleich je Raum: Leistung der Heizkreise gegen die Heizlast. */
export function raumDeckung(raumKey: string, heizlast_w: number | null, kreise: readonly HeizkreisTechnik[]): RaumDeckung {
  const eigene = kreise.filter((k) => k.raumKey === raumKey);
  const fertig = eigene.length > 0 && eigene.every((k) => k.leistung_w != null);
  const leistung = fertig ? r1(eigene.reduce((s, k) => s + k.leistung_w!, 0)) : null;
  const flaeche = eigene.reduce((s, k) => s + (k.flaeche_m2 ?? 0), 0);
  const q = eigene.map((k) => k.q_w_m2);
  const einQ = q.length > 0 && q.every((x) => x != null && x === q[0]) ? q[0]! : null;
  return {
    raumKey,
    heizlast_w,
    kreise: eigene.length,
    leistung_w: leistung,
    deckung_prozent: leistung != null && heizlast_w != null && heizlast_w > 0 ? Math.round((leistung / heizlast_w) * 100) : null,
    noetigeFlaeche_m2: einQ != null && heizlast_w != null && heizlast_w > 0 ? r2(heizlast_w / einQ) : null,
    belegteFlaeche_m2: r2(flaeche),
  };
}

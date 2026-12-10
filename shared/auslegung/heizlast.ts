/**
 * Heizlast je Raum als Überschlag – kein Nachweis nach einer Norm.
 *
 * Verfahren (stationär, je Raum):
 *  - Transmission je Fläche:   Φ_T = U · A · (θi − θa)                    [W]
 *      A  = Fläche in m² (bei Wänden ohne Türen und Fenster),
 *      U  = Wärmedurchgangskoeffizient in W/(m²K): eigener Wert, sonst aus dem Aufbau,
 *      θa = Temperatur auf der anderen Seite: eigener Wert der Fläche, sonst je nach
 *           „grenzt an“ die Außentemperatur, die Temperatur des Erdreichs oder die
 *           unbeheizter Räume. „Beheizter Raum“ ohne eigenen Wert: kein Wärmestrom.
 *  - Türen und Fenster wie Flächen, mit ihrem eigenen U-Wert und dem θa ihrer Wand.
 *  - Lüftung:                  Φ_V = ρ · c_p · n · V · (θi − θe) / 3600    [W]
 *      n = Luftwechsel in 1/h, V = Raumvolumen in m³, θe = Außentemperatur.
 *  - Raum:                     Φ = ΣΦ_T + Φ_V
 *
 * Grenzen (auch in der Oberfläche sichtbar, siehe NICHT_ENTHALTEN):
 *  - Fehlt eine Eingabe, gibt es für den Raum keine Summe, sondern die Liste dessen, was fehlt.
 *    Angenommen wird nichts.
 *  - Flächen sind die lichten Innenflächen aus den Räumen. Wandquerschnitte an Ecken und
 *    Deckenauflagern sowie Wärmebrücken fehlen; das Ergebnis liegt dadurch eher zu niedrig.
 *  - Der U-Wert aus dem Aufbau enthält die Übergangswiderstände gegen Außenluft, auch wenn die
 *    Fläche an Erdreich oder einen Raum grenzt.
 *  - Negative Wärmeströme (andere Seite wärmer) werden mit Vorzeichen mitgerechnet.
 */

import type { Grenzt } from "./model.ts";

/**
 * Stoffwerte der Luft für den Lüftungswärmeverlust. Übliche Rechenwerte für trockene Luft bei
 * etwa 20 °C und Normaldruck; nicht temperatur- oder höhenabhängig gerechnet. Ohne Beleg aus
 * einer Norm – in docs/offene-punkte.json als zu prüfen geführt.
 */
export const LUFT_DICHTE_KG_M3 = 1.2;
export const LUFT_CP_J_KGK = 1005;
/** ρ · c_p / 3600 in Wh/(m³K): 1,2 · 1005 / 3600 = 0,335. */
export const LUFT_WAERMEKAPAZITAET_WH_M3K = (LUFT_DICHTE_KG_M3 * LUFT_CP_J_KGK) / 3600;

export const HINWEIS_UEBERSCHLAG =
  "Überschlag zur Planung, kein Nachweis nach einer Norm. Vor Bestellung oder Ausführung von einer Fachperson prüfen und freigeben lassen.";

export const NICHT_ENTHALTEN: readonly string[] = [
  "Wärmebrücken",
  "Wandquerschnitte an Ecken und Deckenauflagern (gerechnet wird mit lichten Innenflächen)",
  "Zuschlag für das Aufheizen nach Absenkung",
  "Wärmerückgewinnung einer Lüftungsanlage",
  "Wärmegewinne durch Sonne, Personen und Geräte",
  "genauere Verfahren für erdberührte Bauteile",
];

/** Woher der U-Wert einer Fläche stammt. */
export type UQuelle = "eingabe" | "aufbau";

export interface HeizlastOeffnung {
  id: string;
  name: string;
  art: "tuer" | "fenster";
  flaeche_m2: number;
  /** null = kein U-Wert eingetragen. */
  u: number | null;
}

export interface HeizlastFlaeche {
  key: string;
  name: string;
  art: "boden" | "wand" | "decke";
  /** Ganze Fläche einschließlich Türen und Fenstern. */
  brutto_m2: number;
  /** U-Wert; null = keiner bekannt. */
  u: number | null;
  uQuelle: UQuelle | null;
  /** Warum der U-Wert fehlt (z. B. „kein Aufbau“), zur Anzeige. */
  uFehlt?: string;
  grenzt: Grenzt | null;
  /** Eigene Temperatur auf der anderen Seite. */
  gegen_c: number | null;
  oeffnungen: readonly HeizlastOeffnung[];
}

export interface HeizlastRaum {
  key: string;
  name: string;
  beheizt: boolean;
  innen_c: number | null;
  luftwechsel_1h: number | null;
  /** null = Raumhöhe fehlt. */
  volumen_m3: number | null;
  bodenflaeche_m2: number;
  flaechen: readonly HeizlastFlaeche[];
}

export interface HeizlastRand {
  aussen_c: number | null;
  erdreich_c: number | null;
  unbeheizt_c: number | null;
}

export interface HeizlastZeile {
  /** Kennung: `flaecheKey` bzw. `flaecheKey#oeffnungId`. */
  id: string;
  flaecheKey: string;
  /** Gesetzt bei Türen und Fenstern. */
  oeffnungId: string | null;
  name: string;
  art: "boden" | "wand" | "decke" | "tuer" | "fenster";
  grenzt: Grenzt | null;
  flaeche_m2: number;
  u: number | null;
  uQuelle: UQuelle | null;
  /** Temperatur auf der anderen Seite; null = unbekannt oder kein Wärmestrom gerechnet. */
  gegen_c: number | null;
  /** θi − θa; null, wenn eine der beiden fehlt. */
  delta_k: number | null;
  /** Wärmestrom in W; null = nicht berechenbar. 0 bei „beheizter Raum“ ohne eigene Temperatur. */
  phi_w: number | null;
  /** Was für diese Zeile fehlt (leer = vollständig). */
  fehlt: string[];
}

export interface HeizlastRaumErgebnis {
  key: string;
  name: string;
  beheizt: boolean;
  zeilen: HeizlastZeile[];
  /** Summe der berechenbaren Zeilen (auch wenn andere fehlen). */
  transmissionTeil_w: number;
  /** Lüftungswärmeverlust; null = nicht berechenbar. */
  lueftung_w: number | null;
  /** Heizlast des Raums; null, solange etwas fehlt. */
  heizlast_w: number | null;
  /** Heizlast je m² Bodenfläche; null, solange etwas fehlt oder die Bodenfläche 0 ist. */
  jeM2_w: number | null;
  bodenflaeche_m2: number;
  /** Alles, was fehlt, als Klartext (leer = vollständig). */
  fehlt: string[];
}

const endlich = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** Auf ganze Zehntel Watt runden (hält Summen frei von Gleitkomma-Resten). */
function runde(w: number): number {
  return Math.round(w * 10) / 10;
}

/** Temperatur auf der anderen Seite einer Fläche; `fehlt` nennt die fehlende Eingabe. */
function gegenTemperatur(f: Pick<HeizlastFlaeche, "grenzt" | "gegen_c">, rand: HeizlastRand): { gegen_c: number | null; keinStrom: boolean; fehlt: string | null } {
  if (!f.grenzt) return { gegen_c: null, keinStrom: false, fehlt: "„grenzt an“ nicht festgelegt" };
  if (endlich(f.gegen_c)) return { gegen_c: f.gegen_c, keinStrom: false, fehlt: null };
  if (f.grenzt === "beheizt") return { gegen_c: null, keinStrom: true, fehlt: null };
  if (f.grenzt === "aussen") return endlich(rand.aussen_c) ? { gegen_c: rand.aussen_c, keinStrom: false, fehlt: null } : { gegen_c: null, keinStrom: false, fehlt: "Außentemperatur fehlt" };
  if (f.grenzt === "erdreich")
    return endlich(rand.erdreich_c) ? { gegen_c: rand.erdreich_c, keinStrom: false, fehlt: null } : { gegen_c: null, keinStrom: false, fehlt: "Temperatur des Erdreichs fehlt" };
  return endlich(rand.unbeheizt_c) ? { gegen_c: rand.unbeheizt_c, keinStrom: false, fehlt: null } : { gegen_c: null, keinStrom: false, fehlt: "Temperatur unbeheizter Räume fehlt" };
}

/** Opake Fläche einer Wand: brutto ohne Türen und Fenster, nie negativ. */
export function opakeFlaeche(f: Pick<HeizlastFlaeche, "brutto_m2" | "oeffnungen">): number {
  const ab = f.oeffnungen.reduce((s, o) => s + Math.max(0, o.flaeche_m2), 0);
  return Math.max(0, f.brutto_m2 - ab);
}

function zeile(
  basis: Pick<HeizlastZeile, "id" | "flaecheKey" | "oeffnungId" | "name" | "art" | "grenzt" | "flaeche_m2" | "u" | "uQuelle">,
  innen_c: number | null,
  gegen: ReturnType<typeof gegenTemperatur>,
  uFehlt: string,
): HeizlastZeile {
  const fehlt: string[] = [];
  // Bei Türen und Fenstern steht die fehlende Angabe zur anderen Seite schon an ihrer Wand.
  if (gegen.fehlt && basis.oeffnungId == null) fehlt.push(gegen.fehlt);
  if (gegen.keinStrom) return { ...basis, gegen_c: null, delta_k: null, phi_w: 0, fehlt };
  if (!endlich(basis.u) || basis.u <= 0) fehlt.push(uFehlt);
  if (!endlich(innen_c)) fehlt.push("Innentemperatur fehlt");
  const delta = endlich(innen_c) && endlich(gegen.gegen_c) ? innen_c - gegen.gegen_c : null;
  const phi = fehlt.length === 0 && !gegen.fehlt && delta != null && endlich(basis.u) ? runde(basis.u * basis.flaeche_m2 * delta) : null;
  return { ...basis, gegen_c: gegen.gegen_c, delta_k: delta, phi_w: phi, fehlt };
}

/** Lüftungswärmeverlust in W. */
export function lueftungsverlust(luftwechsel_1h: number, volumen_m3: number, innen_c: number, aussen_c: number): number {
  return runde(LUFT_WAERMEKAPAZITAET_WH_M3K * luftwechsel_1h * volumen_m3 * (innen_c - aussen_c));
}

/** Rechnet die Heizlast eines Raums. Unbeheizte Räume: keine Zeilen, Heizlast null, nichts fehlt. */
export function heizlastRaum(raum: HeizlastRaum, rand: HeizlastRand): HeizlastRaumErgebnis {
  const kopf = { key: raum.key, name: raum.name, beheizt: raum.beheizt, bodenflaeche_m2: raum.bodenflaeche_m2 };
  if (!raum.beheizt) return { ...kopf, zeilen: [], transmissionTeil_w: 0, lueftung_w: null, heizlast_w: null, jeM2_w: null, fehlt: [] };

  const zeilen: HeizlastZeile[] = [];
  for (const f of raum.flaechen) {
    const gegen = gegenTemperatur(f, rand);
    zeilen.push(
      zeile(
        { id: f.key, flaecheKey: f.key, oeffnungId: null, name: f.name, art: f.art, grenzt: f.grenzt, flaeche_m2: opakeFlaeche(f), u: f.u, uQuelle: f.uQuelle },
        raum.innen_c,
        gegen,
        f.uFehlt ? `U-Wert fehlt (${f.uFehlt})` : "U-Wert fehlt",
      ),
    );
    for (const o of f.oeffnungen) {
      zeilen.push(
        zeile(
          {
            id: `${f.key}#${o.id}`,
            flaecheKey: f.key,
            oeffnungId: o.id,
            name: o.name,
            art: o.art,
            grenzt: f.grenzt,
            flaeche_m2: Math.max(0, o.flaeche_m2),
            u: o.u,
            uQuelle: o.u != null ? "eingabe" : null,
          },
          raum.innen_c,
          gegen,
          o.art === "fenster" ? "U-Wert des Fensters fehlt" : "U-Wert der Tür fehlt",
        ),
      );
    }
  }

  const fehlt: string[] = [];
  const merke = (t: string) => {
    if (!fehlt.includes(t)) fehlt.push(t);
  };
  if (!endlich(raum.innen_c)) merke("Innentemperatur fehlt");
  for (const z of zeilen) for (const t of z.fehlt) merke(t === "Innentemperatur fehlt" ? t : `${z.name}: ${t}`);

  let lueftung: number | null = null;
  if (!endlich(raum.luftwechsel_1h)) merke("Luftwechsel fehlt");
  else if (raum.luftwechsel_1h === 0) lueftung = 0;
  else {
    if (!endlich(raum.volumen_m3)) merke("Raumvolumen fehlt (Raumhöhe eintragen)");
    if (!endlich(rand.aussen_c)) merke("Außentemperatur fehlt");
    if (endlich(raum.volumen_m3) && endlich(rand.aussen_c) && endlich(raum.innen_c)) lueftung = lueftungsverlust(raum.luftwechsel_1h, raum.volumen_m3, raum.innen_c, rand.aussen_c);
  }

  const transmissionTeil = runde(zeilen.reduce((s, z) => s + (z.phi_w ?? 0), 0));
  const vollstaendig = fehlt.length === 0 && lueftung != null;
  const heizlast = vollstaendig ? runde(transmissionTeil + lueftung!) : null;
  return {
    ...kopf,
    zeilen,
    transmissionTeil_w: transmissionTeil,
    lueftung_w: lueftung,
    heizlast_w: heizlast,
    jeM2_w: heizlast != null && raum.bodenflaeche_m2 > 0 ? runde(heizlast / raum.bodenflaeche_m2) : null,
    fehlt,
  };
}

export interface HeizlastSumme {
  /** Beheizte Räume. */
  raeume: number;
  /** Davon vollständig gerechnet. */
  vollstaendig: number;
  /** Summe der vollständig gerechneten Räume in W. */
  summe_w: number;
  /** true = alle beheizten Räume sind gerechnet; nur dann ist `summe_w` die Heizlast des Gebäudes. */
  komplett: boolean;
  /** Bodenfläche der vollständig gerechneten Räume. */
  flaeche_m2: number;
  /** Summe / Fläche der gerechneten Räume; null ohne gerechneten Raum. */
  jeM2_w: number | null;
}

/**
 * Summe über die Räume. Schlichte Summe der Raumheizlasten: Wärmeströme zwischen beheizten
 * Räumen mit eigener Temperatur heben sich nur auf, wenn sie in beiden Räumen eingetragen sind.
 */
export function heizlastSumme(ergebnisse: readonly HeizlastRaumErgebnis[]): HeizlastSumme {
  const beheizt = ergebnisse.filter((e) => e.beheizt);
  const fertig = beheizt.filter((e) => e.heizlast_w != null);
  const summe = runde(fertig.reduce((s, e) => s + e.heizlast_w!, 0));
  const flaeche = fertig.reduce((s, e) => s + e.bodenflaeche_m2, 0);
  return {
    raeume: beheizt.length,
    vollstaendig: fertig.length,
    summe_w: summe,
    komplett: beheizt.length > 0 && fertig.length === beheizt.length,
    flaeche_m2: flaeche,
    jeM2_w: fertig.length > 0 && flaeche > 0 ? runde(summe / flaeche) : null,
  };
}

import type { Aufbau, Flaechenart, Material, Schicht, Waermestromrichtung } from "../library.ts";

/**
 * Bauphysik eines Aufbaus (Stufe 1): Wärmedurchgang, Diffusion, Masse, Speicherfähigkeit und
 * Temperaturverlauf – gerechnet nur mit den Werten der Bibliothek. Ohne DOM, ohne node:.
 *
 * Grundsätze
 *  - Es wird nichts angenommen. Fehlt einer Schicht der Wärmewiderstand, gibt es keinen
 *    U-Wert, sondern eine Meldung, die die Schicht nennt.
 *  - Überschlägige Berechnung zur Planung, kein Nachweis.
 *
 * Formeln
 *  - Schicht:            R = d / λ                       [m²K/W], d in m, λ in W/(m·K)
 *  - homogenes Bauteil:  R_T = Rsi + ΣR + Rse,  U = 1 / R_T
 *  - inhomogene Schicht (Gefach), Verfahren oberer/unterer Grenzwert:
 *      oberer Grenzwert  1/R'_T = Σ f_m / R_Tm  über alle Abschnitte m,
 *                        R_Tm = Rsi + ΣR (Schichten dieses Abschnitts) + Rse
 *      unterer Grenzwert je Schicht 1/R_j = Σ f_m / R_mj,  R''_T = Rsi + ΣR_j + Rse
 *      R_T = (R'_T + R''_T) / 2,  U = 1 / R_T;  Hinweis, wenn R'_T / R''_T > 1,5
 *  - Diffusion:          sd = μ · d bzw. sd der Bahn     [m]
 *  - Masse:              m' = ρ · d                      [kg/m²]
 *  - Speicherfähigkeit:  ρ · c · d                       [kJ/(m²K)], schlichte Summe der Schichten
 *  - Temperaturverlauf:  q = (θi − θe) / R_T,  Δθ = q · R je Schicht bzw. Übergang
 *
 * Annahmen (auch in der Oberfläche sichtbar)
 *  - Sind mehrere Schichten inhomogen, gelten ihre Flächenanteile als voneinander unabhängig:
 *    Abschnitte sind alle Kombinationen, der Anteil eines Abschnitts ist das Produkt der Anteile.
 *  - Lage der Innenseite: Wand und Boden letzte Schicht, Decke erste Schicht (die Schichten
 *    zählen bei der Wand von außen nach innen, bei Boden und Decke von unten nach oben).
 */

// ---------------------------------------------------------------------------
// Benannte Konstanten mit Quelle
// ---------------------------------------------------------------------------

/**
 * Wärmeübergangswiderstände in m²K/W je Richtung des Wärmestroms.
 * Aus Sekundärquelle (UEBERGANG_QUELLEN), nicht aus der Norm geprüft. Die Quellen nennen
 * dafür DIN EN ISO 6946 (dort ohne Ausgabejahr).
 */
export const UEBERGANGSWIDERSTAENDE: Readonly<Record<Waermestromrichtung, { rsi: number; rse: number }>> = {
  aufwaerts: { rsi: 0.1, rse: 0.04 },
  horizontal: { rsi: 0.13, rse: 0.04 },
  abwaerts: { rsi: 0.17, rse: 0.04 },
};

export const UEBERGANG_QUELLEN: readonly { titel: string; url: string }[] = [
  { titel: "Wikipedia: Wärmeübergangswiderstand", url: "https://de.wikipedia.org/wiki/W%C3%A4rme%C3%BCbergangswiderstand" },
  {
    titel: "HaustechnikDialog, SHKwissen: Wärmeübergangswiderstand",
    url: "https://www.haustechnikdialog.de/SHKwissen/1325/Waermeuebergangswiderstand",
  },
];
/** So nennen die Sekundärquellen die Norm (ohne Ausgabejahr). */
export const UEBERGANG_NORM = "DIN EN ISO 6946";
export const UEBERGANG_KENNZEICHNUNG = "aus Sekundärquelle, nicht aus der Norm geprüft";

/** Quelle des Verfahrens oberer/unterer Grenzwert. */
export const VERFAHREN_QUELLE = {
  titel: "Universität Kassel, Bauphysik (Hoettges_UWert6946)",
  url: "https://www.uni-kassel.de/fb6/bpy/de/forschung/veroeffentlichungen/Publikationen00/Hoettges_UWert6946",
} as const;

/** Ab diesem Verhältnis R'_T / R''_T erscheint ein Hinweis. */
export const GRENZWERT_VERHAELTNIS_MAX = 1.5;

/** Pflichthinweis im Wortlaut – überall anzeigen, wo ein Ergebnis steht. */
export const HINWEIS_UEBERSCHLAG =
  "Überschlägige Berechnung zur Planung, kein Nachweis; Kennwerte teils aus Sekundärquellen – vor Verwendung fachlich prüfen.";

export const ANNAHME_UNABHAENGIG =
  "Annahme: Sind mehrere Schichten inhomogen, gelten ihre Flächenanteile als voneinander unabhängig. Die Abschnitte sind alle Kombinationen; der Anteil eines Abschnitts ist das Produkt der Anteile.";

export const NICHT_ENTHALTEN: readonly string[] = [
  "Tauwassernachweis (Glaser-Verfahren)",
  "Phasenverschiebung und Temperaturamplitudenverhältnis",
  "Luftschicht-Tabellen für belüftete Schichten",
  "Vergleich mit Grenzwerten (GEG)",
];

export const WAERMESTROM_NAME: Readonly<Record<Waermestromrichtung, string>> = {
  aufwaerts: "aufwärts",
  horizontal: "horizontal",
  abwaerts: "abwärts",
};

/** Vorbelegung der Wärmestromrichtung aus der Flächenart; am Aufbau überschreibbar. */
export function vorgabeWaermestrom(flaechenart: Flaechenart): Waermestromrichtung {
  if (flaechenart === "wand") return "horizontal";
  if (flaechenart === "boden") return "abwaerts";
  return "aufwaerts";
}

/** Größte Zahl inhomogener Schichten (2^n Abschnitte). */
export const MAX_INHOMOGEN = 8;

// ---------------------------------------------------------------------------
// Ergebnis
// ---------------------------------------------------------------------------

/** Woher der Wärmewiderstand eines Schichtteils kommt. */
export type RQuelle =
  /** R = d/λ mit dem λ des Materials. */
  | "material"
  /** R = d/λ mit dem am Aufbau gewählten λ (Material führt nur einen Bereich). */
  | "gewaehlt"
  /** Eigener R-Wert des Materials (r_m2k_w bzw. je Richtung). */
  | "eigener-r"
  /** Ausdrücklich als „ohne Wärmewiderstand“ markiert, R = 0. */
  | "ohne"
  /** Kein Wert – kein U-Wert möglich. */
  | "fehlt";

export const RQUELLE_NAME: Readonly<Record<RQuelle, string>> = {
  material: "Material",
  gewaehlt: "gewählt aus Bereich",
  "eigener-r": "eigener R-Wert",
  ohne: "ohne Wärmewiderstand markiert",
  fehlt: "fehlt",
};

export interface SchichtTeil {
  materialId: string;
  /** null = Material fehlt in der Bibliothek. */
  name: string | null;
  /** Verwendetes λ; null bei eigenem R-Wert, Markierung oder fehlendem Wert. */
  lambda_w_mk: number | null;
  /** Bereich laut Material, wenn es keinen Rechenwert führt. */
  lambdaMin: number | null;
  lambdaMax: number | null;
  /** Wärmedurchlasswiderstand dieses Teils in m²K/W; null = fehlt. */
  r: number | null;
  quelle: RQuelle;
  /** Bei quelle = "fehlt": warum. */
  grund: string | null;
}

export interface SchichtErgebnis {
  /** Stelle in aufbau.schichten (ab 0). */
  index: number;
  dicke_mm: number;
  haupt: SchichtTeil;
  /** Zweites Material einer inhomogenen Schicht. `anteil` 0…1; null = Angabe fehlt oder ist ungültig. */
  zweites: (SchichtTeil & { anteil: number | null; anteilAus: "breite" | "prozent" | null }) | null;
  /**
   * Wärmedurchlasswiderstand der Schicht: homogen = R des Materials; inhomogen = R_j des
   * unteren Grenzwerts. null = fehlt.
   */
  r: number | null;
  mu_min: number | null;
  mu_max: number | null;
  /** sd in m (untere/obere Grenze); null = kein Diffusionswert. Bei Gefach nur das erste Material. */
  sd_min_m: number | null;
  sd_max_m: number | null;
  /** kg/m², bei Gefach anteilig; null = Rohdichte fehlt. */
  masse_kg_m2: number | null;
  /** ρ·c·d in kJ/(m²K), bei Gefach anteilig; null = Rohdichte oder c fehlt. */
  speicher_kj_m2k: number | null;
}

/** Eindimensionaler Abschnitt durch das Bauteil (bei homogenem Bauteil genau einer). */
export interface Abschnitt {
  name: string;
  /** Flächenanteil 0…1. */
  anteil: number;
  /** Je Schicht: 0 = erstes Material, 1 = zweites Material. */
  wahl: number[];
  /** Wärmedurchlasswiderstand je Schicht in diesem Abschnitt. */
  r: number[];
  /** R_Tm = Rsi + ΣR + Rse. */
  rT: number;
}

export interface Rechenschritt {
  name: string;
  /** Rechnung in Worten und Zahlen, ohne das Ergebnis. */
  formel: string;
  wert: number;
  einheit: string;
}

export interface Meldung {
  /** "fehler" = verhindert den U-Wert; "hinweis" = Ergebnis steht, bitte beachten. */
  art: "fehler" | "hinweis";
  text: string;
  /** Betroffene Schicht (Stelle ab 0), falls eine. */
  schicht?: number;
}

export interface Summe {
  /** null = keine einzige Schicht hat den Wert. */
  wert: number | null;
  /** Schichten ohne Wert – nicht mitgerechnet. */
  fehlend: number;
}

export interface BauphysikErgebnis {
  richtung: Waermestromrichtung;
  /** true = Richtung aus der Flächenart vorbelegt, nicht am Aufbau festgelegt. */
  richtungVorgabe: boolean;
  rsi: number;
  rse: number;
  /** true = am Aufbau überschrieben. */
  rsiEigen: boolean;
  rseEigen: boolean;
  /** true = die erste Schicht liegt innen (Decke), sonst die letzte. */
  innenIstErste: boolean;
  dicke_mm: number;
  schichten: SchichtErgebnis[];
  inhomogen: boolean;
  /** Abschnitte; leer, wenn kein U-Wert gerechnet werden kann. */
  abschnitte: Abschnitt[];
  /** Oberer und unterer Grenzwert (nur bei inhomogenem Bauteil, sonst null). */
  rTOben: number | null;
  rTUnten: number | null;
  /** R'_T / R''_T. */
  verhaeltnis: number | null;
  /** Wärmedurchgangswiderstand in m²K/W; null = nicht berechenbar. */
  rT: number | null;
  /** U in W/(m²K); null = nicht berechenbar. */
  u: number | null;
  sd: { min: number | null; max: number | null; fehlend: number };
  masse: Summe;
  speicher: Summe;
  schritte: Rechenschritt[];
  meldungen: Meldung[];
}

// ---------------------------------------------------------------------------
// Hilfen
// ---------------------------------------------------------------------------

function zahl(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Zahl in deutscher Schreibweise für den Rechenweg. */
export function de(n: number, stellen = 4): string {
  return n.toLocaleString("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: stellen });
}

function schichtName(index: number, name: string | null): string {
  return `Schicht ${index + 1} „${name ?? "unbekanntes Material"}“`;
}

/** Eigener R-Wert des Materials: erst der Wert für die Richtung, dann der allgemeine. */
function eigenerR(m: Material, richtung: Waermestromrichtung, dicke_mm: number): { r: number } | { grund: string } | null {
  const felder: string[] = [];
  if (richtung === "aufwaerts") felder.push("r_aufwaerts_m2k_w");
  if (richtung === "abwaerts") felder.push("r_abwaerts_m2k_w");
  felder.push("r_m2k_w");
  let grund: string | null = null;
  for (const feld of felder) {
    const v = m[feld];
    const n = zahl(v);
    if (n != null && n >= 0) return { r: n };
    if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      // Wert je Dicke: { "<Dicke in mm>": R }. Nur die genau passende Dicke gilt.
      const eintraege = Object.entries(v as Record<string, unknown>);
      for (const [dicke, w] of eintraege) {
        const r = zahl(w);
        if (Number(dicke) === dicke_mm && r != null && r >= 0) return { r };
      }
      const dicken = eintraege.map(([d]) => de(Number(d))).join("; ");
      grund = `eigener R-Wert nur für die Dicken ${dicken} mm hinterlegt, nicht für ${de(dicke_mm)} mm`;
    }
  }
  return grund ? { grund } : null;
}

interface TeilUmfeld {
  richtung: Waermestromrichtung;
  dicke_mm: number;
  ohne: boolean;
  gewaehlt: number | null;
  /** Für Meldungen, z. B. „Schicht 2 „Name““ oder „Schicht 2, zweites Material „Name““. */
  wo: (name: string | null) => string;
  index: number;
  meldungen: Meldung[];
}

function teilVon(materialId: string, m: Material | undefined, u: TeilUmfeld): SchichtTeil {
  const t: SchichtTeil = {
    materialId,
    name: m?.name ?? null,
    lambda_w_mk: null,
    lambdaMin: null,
    lambdaMax: null,
    r: null,
    quelle: "fehlt",
    grund: null,
  };
  if (u.ohne) {
    t.r = 0;
    t.quelle = "ohne";
    return t;
  }
  if (!m) {
    t.grund = "Material fehlt in der Bibliothek";
    return t;
  }
  const d = u.dicke_mm / 1000;
  const eigen = eigenerR(m, u.richtung, u.dicke_mm);
  if (eigen && "r" in eigen) {
    t.r = eigen.r;
    t.quelle = "eigener-r";
    const dicken = m.format?.dicken_mm ?? [];
    if (dicken.length > 1 || (dicken.length === 1 && dicken[0] !== u.dicke_mm)) {
      u.meldungen.push({
        art: "hinweis",
        schicht: u.index,
        text: `${u.wo(m.name)}: Der eigene R-Wert des Materials (${de(eigen.r)} m²K/W) gilt unabhängig von der eingetragenen Dicke ${de(u.dicke_mm)} mm (Dicken laut Material: ${dicken.map((x) => de(x)).join("; ")} mm) – bitte prüfen, für welche Dicke er gilt.`,
      });
    }
    return t;
  }
  const lambda = zahl(m.lambda_w_mk);
  if (lambda != null && lambda > 0) {
    t.lambda_w_mk = lambda;
    t.r = d / lambda;
    t.quelle = "material";
    return t;
  }
  const min = zahl(m["lambda_min_w_mk"]);
  const max = zahl(m["lambda_max_w_mk"]);
  if (min != null || max != null) {
    t.lambdaMin = min;
    t.lambdaMax = max;
    const bereich = min != null && max != null && min !== max ? `${de(min)} – ${de(max)}` : de((min ?? max)!);
    if (u.gewaehlt != null && u.gewaehlt > 0) {
      t.lambda_w_mk = u.gewaehlt;
      t.r = d / u.gewaehlt;
      t.quelle = "gewaehlt";
      if ((min != null && u.gewaehlt < min) || (max != null && u.gewaehlt > max)) {
        u.meldungen.push({
          art: "hinweis",
          schicht: u.index,
          text: `${u.wo(m.name)}: Das gewählte λ ${de(u.gewaehlt)} W/(m·K) liegt außerhalb des Bereichs laut Material (${bereich}).`,
        });
      }
      return t;
    }
    t.grund = `λ liegt nur als Bereich vor (${bereich} W/(m·K)) – bitte am Aufbau einen Wert wählen`;
    return t;
  }
  t.grund = eigen && "grund" in eigen ? `kein λ hinterlegt; ${eigen.grund}` : "kein λ und kein eigener R-Wert hinterlegt";
  return t;
}

/** Flächenanteil des zweiten Materials (0…1) oder null, wenn die Angabe fehlt bzw. nicht stimmt. */
export function anteilZweites(z: NonNullable<Schicht["zweites"]>): { anteil: number; aus: "breite" | "prozent" } | null {
  const b = zahl(z.breite_mm);
  const a = zahl(z.achsabstand_mm);
  if (b != null && a != null) {
    return b > 0 && a > 0 && b < a ? { anteil: b / a, aus: "breite" } : null;
  }
  const p = zahl(z.anteil_prozent);
  if (p != null) return p > 0 && p < 100 ? { anteil: p / 100, aus: "prozent" } : null;
  return null;
}

// ---------------------------------------------------------------------------
// Berechnung
// ---------------------------------------------------------------------------

export type BauphysikAufbau = Pick<Aufbau, "flaechenart" | "schichten"> & Partial<Pick<Aufbau, "waermestrom" | "rsi_m2k_w" | "rse_m2k_w">>;

/** Rechnet einen Aufbau mit den Werten der Bibliothek. Wirft nicht; was fehlt, steht in `meldungen`. */
export function berechneBauteil(aufbau: BauphysikAufbau, material: (id: string) => Material | undefined): BauphysikErgebnis {
  const meldungen: Meldung[] = [];
  const schritte: Rechenschritt[] = [];
  const richtungVorgabe = aufbau.waermestrom == null;
  const richtung = aufbau.waermestrom ?? vorgabeWaermestrom(aufbau.flaechenart);
  const vorgabe = UEBERGANGSWIDERSTAENDE[richtung];
  const rsiEigen = zahl(aufbau.rsi_m2k_w) != null && aufbau.rsi_m2k_w! >= 0;
  const rseEigen = zahl(aufbau.rse_m2k_w) != null && aufbau.rse_m2k_w! >= 0;
  const rsi = rsiEigen ? aufbau.rsi_m2k_w! : vorgabe.rsi;
  const rse = rseEigen ? aufbau.rse_m2k_w! : vorgabe.rse;

  let dicke_mm = 0;
  const schichten: SchichtErgebnis[] = aufbau.schichten.map((s, index) => {
    dicke_mm += s.dicke_mm;
    const d = s.dicke_mm / 1000;
    const ohne = s.ohne_waermewiderstand === true;
    const m = material(s.materialId);
    const haupt = teilVon(s.materialId, m, {
      richtung,
      dicke_mm: s.dicke_mm,
      ohne,
      gewaehlt: zahl(s.lambda_w_mk),
      wo: (name) => schichtName(index, name),
      index,
      meldungen,
    });
    if (m && haupt.quelle === "material" && zahl(s.lambda_w_mk) != null) {
      meldungen.push({
        art: "hinweis",
        schicht: index,
        text: `${schichtName(index, m.name)}: Das am Aufbau gewählte λ wird nicht verwendet – das Material hat einen eigenen Rechenwert.`,
      });
    }

    let zweites: SchichtErgebnis["zweites"] = null;
    let m2: Material | undefined;
    if (s.zweites) {
      m2 = material(s.zweites.materialId);
      const t2 = teilVon(s.zweites.materialId, m2, {
        richtung,
        dicke_mm: s.dicke_mm,
        ohne,
        gewaehlt: zahl(s.zweites.lambda_w_mk),
        wo: (name) => `Schicht ${index + 1}, zweites Material „${name ?? "unbekanntes Material"}“`,
        index,
        meldungen,
      });
      const a = anteilZweites(s.zweites);
      zweites = { ...t2, anteil: a?.anteil ?? null, anteilAus: a?.aus ?? null };
      if (!a) {
        meldungen.push({
          art: "fehler",
          schicht: index,
          text: `${schichtName(index, haupt.name)}: Für das zweite Material fehlt ein gültiger Flächenanteil (Breite kleiner als Achsabstand oder Prozent zwischen 0 und 100) – kein U-Wert.`,
        });
      }
      if (t2.r == null) {
        meldungen.push({
          art: "fehler",
          schicht: index,
          text: `Schicht ${index + 1}, zweites Material „${t2.name ?? s.zweites.materialId}“: ${t2.grund ?? "kein Wärmewiderstand"} – kein U-Wert.`,
        });
      }
    }
    if (haupt.r == null) {
      meldungen.push({
        art: "fehler",
        schicht: index,
        text: `${schichtName(index, haupt.name ?? s.materialId)}: ${haupt.grund ?? "kein Wärmewiderstand"} – kein U-Wert.`,
      });
    }

    // Wärmedurchlasswiderstand der Schicht (bei Gefach: R_j des unteren Grenzwerts).
    let r: number | null = haupt.r;
    if (zweites) {
      const f = zweites.anteil;
      if (haupt.r == null || zweites.r == null || f == null) r = null;
      else if (haupt.r === 0 || zweites.r === 0) r = 0;
      else r = 1 / ((1 - f) / haupt.r + f / zweites.r);
    }

    // Diffusion: sd der Bahn oder μ·d; bei Gefach nur das erste Material.
    let mu_min: number | null = null;
    let mu_max: number | null = null;
    let sd_min_m: number | null = null;
    let sd_max_m: number | null = null;
    if (m) {
      mu_min = zahl(m.mu_min) ?? zahl(m.mu_max);
      mu_max = zahl(m.mu_max) ?? zahl(m.mu_min);
      const sd = zahl(m.sd_m);
      if (sd != null) {
        sd_min_m = sd;
        sd_max_m = zahl(m.sd_max_m) ?? sd;
      } else if (mu_min != null && mu_max != null) {
        sd_min_m = mu_min * d;
        sd_max_m = mu_max * d;
      }
    }

    // Masse und Speicherfähigkeit; bei Gefach nach Flächenanteil.
    const rho1 = m ? zahl(m.rohdichte_kg_m3) : null;
    const c1 = m ? zahl(m.c_j_kgk) : null;
    let masse_kg_m2: number | null = rho1 == null ? null : rho1 * d;
    let speicher_kj_m2k: number | null = rho1 == null || c1 == null ? null : (rho1 * c1 * d) / 1000;
    if (zweites) {
      const f = zweites.anteil;
      const rho2 = m2 ? zahl(m2.rohdichte_kg_m3) : null;
      const c2 = m2 ? zahl(m2.c_j_kgk) : null;
      masse_kg_m2 = masse_kg_m2 == null || rho2 == null || f == null ? null : (1 - f) * masse_kg_m2 + f * rho2 * d;
      speicher_kj_m2k =
        speicher_kj_m2k == null || rho2 == null || c2 == null || f == null ? null : (1 - f) * speicher_kj_m2k + (f * rho2 * c2 * d) / 1000;
      if (sd_min_m != null) {
        meldungen.push({
          art: "hinweis",
          schicht: index,
          text: `${schichtName(index, haupt.name)}: sd der inhomogenen Schicht gilt nur für das erste Material; das zweite Material ist dabei nicht eingerechnet.`,
        });
      }
    }
    return { index, dicke_mm: s.dicke_mm, haupt, zweites, r, mu_min, mu_max, sd_min_m, sd_max_m, masse_kg_m2, speicher_kj_m2k };
  });

  // Summen: nur Schichten mit Wert; wie viele fehlen, steht dabei.
  const summe = (wert: (s: SchichtErgebnis) => number | null): Summe => {
    let w = 0;
    let fehlend = 0;
    for (const s of schichten) {
      const v = wert(s);
      if (v == null) fehlend++;
      else w += v;
    }
    return { wert: schichten.length - fehlend > 0 ? w : null, fehlend };
  };
  const sdMin = summe((s) => s.sd_min_m);
  const sdMax = summe((s) => s.sd_max_m);

  const ergebnis: BauphysikErgebnis = {
    richtung,
    richtungVorgabe,
    rsi,
    rse,
    rsiEigen,
    rseEigen,
    innenIstErste: aufbau.flaechenart === "decke",
    dicke_mm,
    schichten,
    inhomogen: schichten.some((s) => s.zweites),
    abschnitte: [],
    rTOben: null,
    rTUnten: null,
    verhaeltnis: null,
    rT: null,
    u: null,
    sd: { min: sdMin.wert, max: sdMax.wert, fehlend: sdMin.fehlend },
    masse: summe((s) => s.masse_kg_m2),
    speicher: summe((s) => s.speicher_kj_m2k),
    schritte,
    meldungen,
  };

  if (schichten.length === 0) {
    meldungen.push({ art: "fehler", text: "Der Aufbau hat keine Schichten – kein U-Wert." });
    return ergebnis;
  }
  if (meldungen.some((m) => m.art === "fehler")) return ergebnis;

  const inhomogene = schichten.filter((s) => s.zweites);
  if (inhomogene.length > MAX_INHOMOGEN) {
    meldungen.push({ art: "fehler", text: `Mehr als ${MAX_INHOMOGEN} inhomogene Schichten – kein U-Wert.` });
    return ergebnis;
  }

  // ---- Rechenweg: Übergänge und Schichten ----
  const herkunft = (eigen: boolean): string =>
    eigen ? "eigener Wert am Aufbau" : `Wärmestrom ${WAERMESTROM_NAME[richtung]}${richtungVorgabe ? " (Vorbelegung aus der Flächenart)" : ""}, ${UEBERGANG_KENNZEICHNUNG}`;
  schritte.push({ name: "Rsi", formel: herkunft(rsiEigen), wert: rsi, einheit: "m²K/W" });
  const teilFormel = (t: SchichtTeil, dicke: number): string =>
    t.quelle === "ohne"
      ? "als „ohne Wärmewiderstand“ markiert"
      : t.quelle === "eigener-r"
        ? "eigener R-Wert des Materials"
        : `d / λ = ${de(dicke / 1000, 5)} m / ${de(t.lambda_w_mk!, 5)} W/(m·K)${t.quelle === "gewaehlt" ? " (λ gewählt aus Bereich)" : ""}`;
  for (const s of schichten) {
    const nr = s.index + 1;
    if (!s.zweites) {
      schritte.push({ name: `R${nr} (${s.haupt.name})`, formel: teilFormel(s.haupt, s.dicke_mm), wert: s.haupt.r!, einheit: "m²K/W" });
    } else {
      const f = s.zweites.anteil!;
      schritte.push({
        name: `R${nr}a (${s.haupt.name}, Anteil ${de((1 - f) * 100, 2)} %)`,
        formel: teilFormel(s.haupt, s.dicke_mm),
        wert: s.haupt.r!,
        einheit: "m²K/W",
      });
      schritte.push({
        name: `R${nr}b (${s.zweites.name}, Anteil ${de(f * 100, 2)} %)`,
        formel: teilFormel(s.zweites, s.dicke_mm),
        wert: s.zweites.r!,
        einheit: "m²K/W",
      });
    }
  }
  schritte.push({ name: "Rse", formel: herkunft(rseEigen), wert: rse, einheit: "m²K/W" });

  // ---- Abschnitte: alle Kombinationen der inhomogenen Schichten ----
  const abschnitte: Abschnitt[] = [];
  const kombis = 1 << inhomogene.length;
  for (let k = 0; k < kombis; k++) {
    let anteil = 1;
    const wahl: number[] = [];
    const r: number[] = [];
    const namen: string[] = [];
    let bit = 0;
    for (const s of schichten) {
      if (!s.zweites) {
        wahl.push(0);
        r.push(s.haupt.r!);
        continue;
      }
      const zweit = ((k >> bit) & 1) === 1;
      bit++;
      const f = s.zweites.anteil!;
      anteil *= zweit ? f : 1 - f;
      wahl.push(zweit ? 1 : 0);
      r.push(zweit ? s.zweites.r! : s.haupt.r!);
      namen.push(`Schicht ${s.index + 1}: ${zweit ? s.zweites.name : s.haupt.name}`);
    }
    const rT = rsi + r.reduce((a, b) => a + b, 0) + rse;
    abschnitte.push({ name: namen.length > 0 ? namen.join(" · ") : "Bauteil", anteil, wahl, r, rT });
  }
  const summeFormel = (r: readonly number[]): string => [rsi, ...r, rse].map((x) => de(x)).join(" + ");

  if (inhomogene.length === 0) {
    const rT = abschnitte[0]!.rT;
    if (!(rT > 0)) {
      meldungen.push({ art: "fehler", text: "Der Wärmedurchgangswiderstand R_T ist 0 – kein U-Wert." });
      return ergebnis;
    }
    schritte.push({ name: "R_T", formel: `Rsi + ΣR + Rse = ${summeFormel(abschnitte[0]!.r)}`, wert: rT, einheit: "m²K/W" });
    schritte.push({ name: "U", formel: `1 / R_T = 1 / ${de(rT)}`, wert: 1 / rT, einheit: "W/(m²K)" });
    ergebnis.abschnitte = abschnitte;
    ergebnis.rT = rT;
    ergebnis.u = 1 / rT;
    return ergebnis;
  }

  if (abschnitte.some((a) => !(a.rT > 0))) {
    meldungen.push({ art: "fehler", text: "Ein Abschnitt hat den Wärmedurchgangswiderstand 0 – kein U-Wert." });
    return ergebnis;
  }
  // Oberer Grenzwert: Abschnitte nebeneinander.
  abschnitte.forEach((a, i) => {
    schritte.push({
      name: `Abschnitt ${i + 1} (${a.name}): R_T${i + 1}`,
      formel: `Anteil f${i + 1} = ${de(a.anteil, 5)}; Rsi + ΣR + Rse = ${summeFormel(a.r)}`,
      wert: a.rT,
      einheit: "m²K/W",
    });
  });
  const rTOben = 1 / abschnitte.reduce((s, a) => s + a.anteil / a.rT, 0);
  schritte.push({
    name: "Oberer Grenzwert R′_T",
    formel: `1 / Σ(f_m / R_Tm) = 1 / (${abschnitte.map((a) => `${de(a.anteil, 5)} / ${de(a.rT)}`).join(" + ")})`,
    wert: rTOben,
    einheit: "m²K/W",
  });
  // Unterer Grenzwert: je Schicht die Teile nebeneinander, dann die Schichten hintereinander.
  for (const s of inhomogene) {
    const f = s.zweites!.anteil!;
    schritte.push({
      name: `Schicht ${s.index + 1}: R_${s.index + 1}`,
      formel:
        s.r === 0
          ? "ein Teil hat R = 0, damit R_j = 0"
          : `1 / Σ(f_m / R_mj) = 1 / (${de(1 - f, 5)} / ${de(s.haupt.r!)} + ${de(f, 5)} / ${de(s.zweites!.r!)})`,
      wert: s.r!,
      einheit: "m²K/W",
    });
  }
  const rJ = schichten.map((s) => s.r!);
  const rTUnten = rsi + rJ.reduce((a, b) => a + b, 0) + rse;
  schritte.push({ name: "Unterer Grenzwert R″_T", formel: `Rsi + ΣR_j + Rse = ${summeFormel(rJ)}`, wert: rTUnten, einheit: "m²K/W" });
  if (!(rTUnten > 0)) {
    meldungen.push({ art: "fehler", text: "Der untere Grenzwert R″_T ist 0 – kein U-Wert." });
    return ergebnis;
  }
  const rT = (rTOben + rTUnten) / 2;
  const verhaeltnis = rTOben / rTUnten;
  schritte.push({ name: "R_T", formel: `(R′_T + R″_T) / 2 = (${de(rTOben)} + ${de(rTUnten)}) / 2`, wert: rT, einheit: "m²K/W" });
  schritte.push({ name: "U", formel: `1 / R_T = 1 / ${de(rT)}`, wert: 1 / rT, einheit: "W/(m²K)" });
  schritte.push({ name: "Verhältnis R′_T / R″_T", formel: `${de(rTOben)} / ${de(rTUnten)}`, wert: verhaeltnis, einheit: "" });
  if (verhaeltnis > GRENZWERT_VERHAELTNIS_MAX) {
    meldungen.push({
      art: "hinweis",
      text: `Das Verhältnis R′_T / R″_T beträgt ${de(verhaeltnis, 2)} und ist größer als ${de(GRENZWERT_VERHAELTNIS_MAX)} – das Verfahren oberer/unterer Grenzwert ist dafür nur eingeschränkt geeignet; das Ergebnis ist entsprechend unsicher.`,
    });
  }
  if (inhomogene.length > 1) meldungen.push({ art: "hinweis", text: ANNAHME_UNABHAENGIG });
  ergebnis.abschnitte = abschnitte;
  ergebnis.rTOben = rTOben;
  ergebnis.rTUnten = rTUnten;
  ergebnis.verhaeltnis = verhaeltnis;
  ergebnis.rT = rT;
  ergebnis.u = 1 / rT;
  return ergebnis;
}

// ---------------------------------------------------------------------------
// Temperaturverlauf
// ---------------------------------------------------------------------------

export interface TemperaturStufe {
  /** "Rsi", Name der Schicht oder "Rse" – von innen nach außen. */
  name: string;
  /** Stelle in aufbau.schichten; null bei den Übergängen. */
  schicht: number | null;
  r: number;
  /** Temperaturabfall in K (positiv, wenn es innen wärmer ist). */
  abfall_k: number;
  /** Lage in mm ab der inneren Oberfläche: Beginn und Ende (bei den Übergängen gleich). */
  von_mm: number;
  bis_mm: number;
  /** Temperatur am Beginn (innen) und am Ende (außen) in °C. */
  von_c: number;
  bis_c: number;
}

/** Eindimensionaler Temperaturverlauf eines Abschnitts, von innen nach außen. */
export interface Temperaturverlauf {
  name: string;
  anteil: number;
  rT: number;
  /** Wärmestromdichte in W/m² (positiv = von innen nach außen). */
  q_w_m2: number;
  innen_c: number;
  aussen_c: number;
  oberflaecheInnen_c: number;
  oberflaecheAussen_c: number;
  stufen: TemperaturStufe[];
}

/**
 * Temperaturverlauf je Abschnitt für frei gewählte Lufttemperaturen innen und außen.
 * Bei einem Gefach ist jeder Abschnitt ein eigener eindimensionaler Verlauf (ohne Querleitung).
 * Leere Liste, wenn es kein Ergebnis gibt.
 */
export function temperaturverlauf(e: BauphysikErgebnis, innen_c: number, aussen_c: number): Temperaturverlauf[] {
  if (e.rT == null || !Number.isFinite(innen_c) || !Number.isFinite(aussen_c)) return [];
  const folge = e.innenIstErste ? e.schichten.map((s) => s.index) : e.schichten.map((s) => s.index).reverse();
  return e.abschnitte.map((a) => {
    const q = (innen_c - aussen_c) / a.rT;
    const stufen: TemperaturStufe[] = [];
    let t = innen_c;
    let x = 0;
    const stufe = (name: string, schicht: number | null, r: number, dicke: number): void => {
      const abfall_k = q * r;
      stufen.push({ name, schicht, r, abfall_k, von_mm: x, bis_mm: x + dicke, von_c: t, bis_c: t - abfall_k });
      t -= abfall_k;
      x += dicke;
    };
    stufe("Rsi", null, e.rsi, 0);
    for (const i of folge) {
      const s = e.schichten[i]!;
      const teil = a.wahl[i] === 1 && s.zweites ? s.zweites : s.haupt;
      stufe(teil.name ?? `Schicht ${i + 1}`, i, a.r[i]!, s.dicke_mm);
    }
    stufe("Rse", null, e.rse, 0);
    return {
      name: a.name,
      anteil: a.anteil,
      rT: a.rT,
      q_w_m2: q,
      innen_c,
      aussen_c,
      oberflaecheInnen_c: stufen[0]!.bis_c,
      oberflaecheAussen_c: stufen[stufen.length - 1]!.von_c,
      stufen,
    };
  });
}

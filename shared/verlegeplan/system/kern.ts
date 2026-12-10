/**
 * System-Verlegung rechnen: Bänder bilden, Reihen legen, optimieren, Stückgut zählen, prüfen.
 * Übernommen aus `planer.html` (früherer eigener Planer, bis Commit efb16e3 unter docs/referenz/), Block "floor" (compute, plan, pooled).
 * Rechenweg, Reihenfolgen und Hinweistexte entsprechen dem Original; Ergänzungen sind als
 * solche gekennzeichnet (Reststücke, Verschnitt in m², Hinweise auf Vereinfachungen).
 *
 * Eingabe in Plankoordinaten (mm). Ablauf:
 *  1. Plan → Verlegekoordinaten (u entlang der Reihen, v quer), Randabstand: Raum nach innen,
 *     Hindernisse nach außen versetzt.
 *  2. Bänder quer zu v: Platte (1. Reihe) | Leiste | Platte | Leiste | … bis zur gegenüberliegenden Seite.
 *     Mit "Randreihen gleich": erste und letzte Plattenreihe gleich breit –
 *       Raumtiefe = 2·f + k·Plattenbreite + (k+1)·Leistenbreite, kleinstes k mit f ≤ Plattenbreite.
 *  3. Je Band die belegbaren Abschnitte (siehe baender.ts) und – wenn das Band kein Rechteck
 *     ist – die echte freie Fläche (streifen.ts).
 *  4. Reihen legen (reihen.ts), optional optimieren (optimierung.ts).
 *  5. Stückgut: Welche Stücke teilen sich eine Platte/Leiste (stueckliste.ts).
 *
 * GEWOLLTE ABWEICHUNG VOM ORIGINAL (echte Geometrie):
 *  Das Original rechnet jede Reihe als umschriebenes Rechteck: schräge Kanten werden nicht
 *  geschnitten, Hindernisse und Stufen auf einem Teil der Reihenhöhe nicht abgezogen. Hier gilt:
 *  - Jedes Stück ist die Schnittfläche aus Plattenrechteck und freier Fläche (Raum minus
 *    Hindernisse beliebiger Form). Zerfällt sie, sind es getrennte Stücke.
 *  - Materialbedarf je Stück: das kleinste Rechteck in Plattenrichtung, das es umschließt
 *    (Länge entlang der Reihe × Ausdehnung quer dazu). Daraus ergeben sich Zuschnitt,
 *    Schnittfuge und Reststück wie bisher; weiterverwendbar ist nur der rechteckige Rest.
 *    Ein schräger Abschnitt wird nur genutzt, wenn ein Anfangsstück wirklich hineinpasst
 *    (Nut und Feder: `paarLaenge` in form.ts); sonst ist er Abfall.
 *  - Ein Hindernis auf einem Teil der Reihenhöhe ergibt eine Ausklinkung im Stück; über die
 *    volle Reihenhöhe teilt es die Reihe.
 *  - Mindestlänge und Versatz gelten für die wirklichen Stücke und Stöße; Leisten enden an der
 *    wirklichen Kante und werden an Hindernissen unterbrochen (ein Hindernis, das in ein
 *    Leistenband ragt, sperrt es auf seiner ganzen Länge – Leisten werden nicht ausgeklinkt).
 *  - Fläche und Verschnitt: gekaufte Fläche minus wirklich verlegte Fläche.
 *  Bänder, deren freie Fläche genau "Abschnitte × Bandhöhe" ist (rechtwinklige Räume, Hindernisse
 *  über die volle Reihenhöhe), laufen unverändert über den Rechenweg des Originals – die
 *  Ergebnisse stimmen dort weiterhin überein (vergleich.test.ts).
 *
 * BEKANNTE VEREINFACHUNG (wie im Original):
 *  - Der Versatz wird nur gegen die vorige Reihe derselben Art geprüft; Platten- und Leistenstöße
 *    werden nicht gegeneinander abgestimmt.
 */
import { ausdehnungImBand, bandFlaeche, kuerzeEntlangX, rasteAufLinien, type Teilflaeche } from "../streifen.ts";
import { EPS, bandAbschnitte, istRechteckband, nettoFlaeche_mm2, umfang, vereinige, versetzeVieleck, type Intervall, type P2 } from "./baender.ts";
import { bestimmeForm, geradeForm, paarLaenge, type StueckForm } from "./form.ts";
import { leistenAbschnitte, leistenBedarf, leistenZusatzabstand } from "./leisten.ts";
import { optimiere } from "./optimierung.ts";
import { hatLeisten, type Pruefgrenzen, type SystemParameter } from "./parameter.ts";
import { MIN_STUECK_MM2, legeReihen, type EchteReihe, type Reihe, type ReihenLage, type ReihenStueck } from "./reihen.ts";
import {
  ersteFolge,
  gruppiereLeisten,
  gruppierePlatten,
  nummeriere,
  packeStumpf,
  type FreierRest,
  type Gruppe,
  type StueckArt,
} from "./stueckliste.ts";

/** Raum in Plankoordinaten (mm). */
export interface SystemRaum {
  punkte: readonly P2[];
  hindernisse: readonly (readonly P2[])[];
}

export interface Band {
  art: "platte" | "leiste";
  v0: number;
  v1: number;
  /** Belegbare Abschnitte entlang u (umschrieben). */
  abschnitte: Intervall[];
  /**
   * true: Die freie Fläche im Band ist kein Rechteck (schräge Kante, Stufe, Hindernis auf einem
   * Teil der Bandhöhe) – die Stücke dieses Bandes sind mit ihrer echten Form gerechnet.
   */
  echt: boolean;
  /** Plattenband mit Teilbreite (Randreihe). Original: part */
  teilbreite: boolean;
  /** Plattenband, das seine Platten nicht mit den übrigen Reihen teilt. Original: sep */
  getrennt: boolean;
}

export interface SystemPlatte {
  /** Materialrechteck in Verlegekoordinaten (mm): kleinstes Rechteck in Plattenrichtung um das Stück. */
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  /** Länge entlang der Reihe (Materialrechteck). */
  len: number;
  /** Breite quer zur Reihe (Materialrechteck; höchstens die Breite der Reihe). */
  h: number;
  /** Wirkliche Kontur (Außenrand, Löcher) in Verlegekoordinaten und ihr Flächeninhalt. */
  kontur: P2[];
  loecher: P2[][];
  flaeche_mm2: number;
  /** Form für die Schnittliste: gerade, Schrägschnitt, Ausklinkung. */
  form: StueckForm;
  /** Index der Plattenreihe (0 = erste). */
  reihe: number;
  /** Randreihe mit Teilbreite. */
  teilbreite: boolean;
  type: StueckArt;
  seq: number;
  /** Nummer der Platte, aus der das Stück kommt; mehrere Teile einer Platte: 7a, 7b … */
  nr: string;
  /** true, wenn das Stück nicht das erste aus seiner Platte ist (kommt aus einem Reststück). */
  ausRest: boolean;
  /** Kürzer als die Mindestlänge. */
  zuKurz: boolean;
  band: Band;
}

export interface SystemLeiste {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  len: number;
  h: number;
  kontur: P2[];
  loecher: P2[][];
  flaeche_mm2: number;
  form: StueckForm;
  /** Index der Leistenreihe (0 = erste). */
  reihe: number;
  /** Ganze Lieferlänge. */
  full: boolean;
  seq: number;
  /** Nummer der Leiste (L1, L2 …; mehrere Teile: L3a, L3b). */
  nr: string;
  ausRest: boolean;
  zuKurz: boolean;
}

/** Übriges, noch verwendbares Reststück (Ergänzung zum Original). */
export interface SystemRest {
  /** Nummer des Stückguts, aus dem der Rest stammt. */
  aus: string;
  laenge_mm: number;
  /** Bei Leisten: Leistenbreite. */
  breite_mm: number;
}

/** Stücke für die flächenübergreifende Restnutzung. Original: pool */
export interface SystemPool {
  stumpf: boolean;
  /** Stumpfe Platten: alle Stücke. */
  stuecke: { len: number; h: number }[];
  /** Nut und Feder: Stücke aus dem gemeinsamen Pool. */
  breit: { type: StueckArt; len: number; seq: number }[];
  /** Platten der getrennt gerechneten Randreihen. */
  getrennt: number;
  leisten: { len: number; full: boolean; seq: number }[];
}

export interface SystemFehler {
  ok: false;
  /** Klartext. Original: warn[0] */
  grund: string;
}

export interface SystemErgebnis {
  ok: true;
  /** Hinweise und Verstöße, Wortlaut wie im Original. Original: warn */
  hinweise: string[];
  /** true: Mindestens ein Band ist mit echter Geometrie gerechnet (Abweichung vom Original). */
  echteGeometrie: boolean;
  parameter: SystemParameter;
  /** Raum nach Abzug des Randabstands und vergrößerte Hindernisse, Verlegekoordinaten. Original: R, O */
  R: P2[];
  O: P2[][];
  /** Plan → Verlegekoordinaten und zurück. Original: T, Ti */
  zuVerlege: (q: P2) => P2;
  zuPlan: (q: P2) => P2;
  baender: Band[];
  platten: SystemPlatte[];
  leisten: SystemLeiste[];
  /** Platten je Stückgut (Gruppe = eine gekaufte Platte). */
  plattenGruppen: SystemPlatte[][];
  leistenGruppen: SystemLeiste[][];

  /** Wirksame Breite der ersten Reihe. Original: firstRow */
  ersteReihe_mm: number;
  /** Breite und Art des letzten Bandes. Original: lastRow, lastKind */
  letzteReihe_mm: number;
  letzteArt: "platte" | "leiste";
  /** Anzahl Reihen. Original: rowsP, rowsS */
  reihenPlatten: number;
  reihenLeisten: number;
  /** Fläche netto (ohne Randabstand gerechnet) in m², Umfang von Raum und Hindernissen in m. Original: area, edge */
  flaeche_m2: number;
  umfang_m: number;

  /** Benötigte Platten bzw. Leisten. Original: plateCount, stripCount */
  plattenAnzahl: number;
  leistenAnzahl: number;
  /** Mit Verschnittzuschlag aufgerundet. Original: plateOrder, stripOrder */
  plattenBestellung: number;
  leistenBestellung: number;
  /** Platten, die ganz (volle Länge und Breite) verlegt werden. Original: plateFull */
  plattenGanz: number;
  /** Zugeschnittene Plattenstücke (Länge oder Breite). Original: plateCutPieces */
  plattenZuschnitte: number;
  /** Ganze Leisten / zugeschnittene Leistenstücke / dafür angeschnittene Leisten. Original: stripFull, stripCutPieces, stripCutFrom */
  leistenGanz: number;
  leistenZuschnitte: number;
  leistenAngeschnitten: number;
  /** Verlegte Leistenlänge in m. Original: stripMeters */
  leistenMeter: number;
  /** Richtwert Leisten aus Fläche × Leisten je m² (Prüfgrenzen), sonst null. Original: ruleStrips */
  leistenRichtwert: number | null;
  /** Anteil Verschnitt an der gekauften Plattenfläche (0…1): 1 − verlegte Fläche / gekaufte Fläche. Original: plateWaste */
  plattenVerschnittAnteil: number;
  /** Stoßverstöße und zu kurze Stücke. Original: badP, shortP, badS, shortS */
  plattenVersatzVerstoesse: number;
  plattenZuKurz: number;
  leistenVersatzVerstoesse: number;
  leistenZuKurz: number;

  /** Längsrest-Paarung erste/letzte Reihe. Original: rip */
  laengsrest: { hF: number; hL: number; passt: boolean; genutzt: boolean; ausPool: boolean } | null;
  /** Plattenbedarf vor/nach der Optimierung. Original: optInfo */
  optimierung: { vorher: number; nachher: number; an: boolean } | null;
  /** Leistenbedarf vor/nach der Optimierung. Original: optS */
  leistenOptimierung: { vorher: number; nachher: number } | null;
  /** Schmalster Streifen. Original: narrow */
  schmalster: { m: number; was: string };
  /** Automatisch gewählte erste Reihe (nur mit "Schmale Streifen vermeiden"). Original: autoRow */
  autoErsteReihe_mm?: number;
  /**
   * Zur automatisch gewählten ersten Reihe: Schlüssel aus Geometrie und Einstellungen, für den
   * sie gilt (Ergänzung zum Original). Mit Breite zusammen gespeichert, erspart er beim nächsten
   * Mal die Suche (`SystemOptionen.ersteReihe`).
   */
  autoErsteReiheSchluessel?: string;
  /**
   * Schnittlisten: Nummer, gerundetes Maß des Materialrechtecks und (Ergänzung) die Form mit
   * Maßen: "gerade", Schrägschnitt (beide Längen, Winkel), Ausklinkung (Maße, Lage).
   * Original: plateCuts, stripCuts
   */
  plattenSchnittliste: { nr: string; mass: string; form: string }[];
  leistenSchnittliste: { nr: string; mass: string; form: string }[];
  pool: SystemPool;
  stumpf: boolean;
  /** Original: noStrips */
  ohneLeisten: boolean;

  // ---- Ergänzungen zum Original
  /** Gekaufte Plattenfläche, wirklich verlegte Fläche (Summe der Stückflächen) und Differenz. */
  plattenGekauft_m2: number;
  plattenVerlegt_m2: number;
  plattenVerschnitt_m2: number;
  plattenVerschnitt_prozent: number;
  /** Gekaufte Leistenlänge, Verschnitt. */
  leistenGekauft_m: number;
  leistenVerschnitt_m: number;
  leistenVerschnitt_prozent: number;
  /** Übrige Reststücke (ab 1 mm Länge; bei Nut und Feder nur der Längenrest je Platte). */
  plattenReste: SystemRest[];
  leistenReste: SystemRest[];
  /** Stücke mit Schrägschnitt bzw. mit Ausklinkung/Ausschnitt. */
  plattenSchraeg: number;
  plattenAusgeklinkt: number;
  leistenSchraeg: number;
}

export interface SystemOptionen {
  /** Optimierung nicht neu rechnen, nur gemerkte Ergebnisse benutzen. Original: opt.fast */
  schnell?: boolean;
  /** Nur für Tests: auch rechteckige Bänder über die echte Geometrie rechnen. */
  geometrieErzwingen?: boolean;
  /**
   * Früher gefundene Breite der ersten Reihe ("Schmale Streifen vermeiden") mit ihrem Schlüssel.
   * Stimmt der Schlüssel mit Geometrie und Einstellungen überein, entfällt die Suche; sonst wird
   * die Angabe nicht beachtet.
   */
  ersteReihe?: { schluessel: string; breite_mm: number } | null;
}

/** Prüfgrenzen, deren Quelle je Grenze abweichen kann (z. B. "Hersteller (Beleg 2)" neben einer eigenen Voreinstellung). */
export type GrenzSchluessel = "randabstand_mm" | "leistenStossfuge_mm" | "leistenWandabstandMin_mm" | "plattenVersatzMin_mm" | "leistenVersatzMin_mm" | "leistenJeM2" | "randreiheMindestbreite_mm";

/**
 * Prüfgrenzen mit eigener Quelle je Grenze (Ergänzung zum Original): Steht für eine Grenze ein
 * Eintrag in `quellen`, erscheint er in der Klammer hinter dem Hinweis; sonst gilt `quelle`.
 */
export interface PruefgrenzenMitQuellen extends Pruefgrenzen {
  quellen?: Partial<Record<GrenzSchluessel, string>>;
}

const KEINE_GRENZEN: Pruefgrenzen = {
  quelle: "",
  randabstand_mm: null,
  leistenStossfuge_mm: null,
  leistenWandabstandMin_mm: null,
  plattenVersatzMin_mm: null,
  plattenVersatzIstAnnahme: false,
  leistenVersatzMin_mm: null,
  leistenJeM2: null,
};

/** Original: compute */
export function berechneSystem(raum: SystemRaum, p: SystemParameter, grenzen: PruefgrenzenMitQuellen | null = null, opt: SystemOptionen = {}): SystemErgebnis | SystemFehler {
  const schnell = !!opt.schnell;
  const gz: PruefgrenzenMitQuellen = grenzen ?? KEINE_GRENZEN;
  /** Quelle einer Grenze: die eigene, sonst die allgemeine (Original: sys.src). */
  const quelleVon = (k?: GrenzSchluessel): string => (k ? gz.quellen?.[k] : undefined) ?? gz.quelle;
  const warn: string[] = [];
  if (!raum.punkte || raum.punkte.length < 3) return { ok: false, grund: "Noch kein Raum gezeichnet." };
  const swap = p.reihenrichtung === "y";
  const sg = p.beginnGegenueber ? -1 : 1;
  const T = (q: P2): P2 => ({ x: swap ? q.y : q.x, y: (swap ? q.x : q.y) * sg });
  const Ti = (q: P2): P2 => (swap ? { x: q.y * sg, y: q.x } : { x: q.x, y: q.y * sg });
  const rawRoom = raum.punkte.map(T);
  const rawObs = raum.hindernisse.map((o) => o.map(T));
  const gap = p.randabstand_mm;
  const R = versetzeVieleck(rawRoom, gap);
  const O = rawObs.map((o) => versetzeVieleck(o, -gap));
  if (R.length < 3) return { ok: false, grund: "Raumgeometrie ungültig." };
  const vs = R.map((q) => q.y);
  const vmin = Math.min(...vs);
  const vmax = Math.max(...vs);
  const L = p.plattenlaenge_mm;
  const W = p.plattenbreite_mm;
  const mitLeisten = hatLeisten(p);
  const SW = mitLeisten ? p.leistenbreite_mm : 0;
  const SL = p.leistenlaenge_mm;
  const butt = p.kante === "stumpf";
  // Abweichung vom Original: Die Lieferlänge der Leisten wird nur verlangt, wenn es Leisten gibt.
  if (!(L > 0 && W > 0 && (!p.mitLeisten || (SW > 0 && SL > 0)) && (p.randreihenGleich || p.ersteReihe_mm > 0))) return { ok: false, grund: "Materialmaße unvollständig." };

  let fr = Math.min(p.ersteReihe_mm, W);
  if (p.randreihenGleich) {
    const H0 = vmax - vmin;
    const k = Math.max(0, Math.ceil((H0 - SW - 2 * W) / (W + SW) - 1e-9));
    const f = (H0 - (k + 1) * SW - k * W) / 2;
    if (f >= 20) fr = Math.min(f, W);
  }
  // Bänder: Platte (1. Reihe) | Leiste | Platte | Leiste | …
  const bands: Band[] = [];
  {
    let v = vmin;
    let first = true;
    while (v < vmax - EPS) {
      const h = first ? fr : W;
      first = false;
      bands.push({ art: "platte", v0: v, v1: Math.min(v + h, vmax), abschnitte: [], echt: false, teilbreite: false, getrennt: false });
      v += h;
      if (v >= vmax - EPS) break;
      if (SW > 0) {
        bands.push({ art: "leiste", v0: v, v1: Math.min(v + SW, vmax), abschnitte: [], echt: false, teilbreite: false, getrennt: false });
        v += SW;
      }
    }
  }
  if (bands.length === 0) return { ok: false, grund: "Raumgeometrie ungültig." };
  const sd = leistenZusatzabstand(p.leistenWandabstand_mm, gap);
  let rowsP = 0;
  let rowsS = 0;
  let badP = 0;
  let badS = 0;
  let shortP = 0;
  let shortS = 0;
  // Echte Fläche der Bänder, die kein Rechteck sind (Abweichung vom Original, siehe Kopf).
  const echtVon = new Map<Band, EchteReihe>();
  let ungenau = 0;
  {
    const linien = [...new Set(bands.flatMap((b) => [b.v0, b.v1]))];
    let Rs: P2[] | null = null;
    let Os: P2[][] = [];
    for (const b of bands) {
      b.abschnitte = bandAbschnitte(R, O, b.v0, b.v1);
      if (b.art === "leiste") b.abschnitte = leistenAbschnitte(b.abschnitte, sd);
      if (!opt.geometrieErzwingen && istRechteckband(R, O, b.v0, b.v1)) continue;
      if (!Rs) {
        // Ecken, die innerhalb der Toleranz auf einer Bandgrenze liegen, genau darauf setzen.
        Rs = rasteAufLinien(R, linien, EPS);
        Os = O.map((o) => rasteAufLinien(o, linien, EPS));
      }
      let teile: Teilflaeche[] | null = null;
      try {
        if (b.art === "platte") teile = bandFlaeche(Rs, Os, b.v0, b.v1, MIN_STUECK_MM2);
        else {
          // Leisten werden nicht ausgeklinkt: Ein Hindernis, das ins Band ragt, sperrt es auf seiner ganzen Länge.
          const sperren: P2[][] = [];
          for (const o of Os) {
            const x = ausdehnungImBand(o, b.v0, b.v1, EPS);
            if (x)
              sperren.push([
                { x: x[0], y: b.v0 - 1 },
                { x: x[1], y: b.v0 - 1 },
                { x: x[1], y: b.v1 + 1 },
                { x: x[0], y: b.v1 + 1 },
              ]);
          }
          teile = bandFlaeche(Rs, sperren, b.v0, b.v1, MIN_STUECK_MM2).flatMap((t) => kuerzeEntlangX(t, sd, MIN_STUECK_MM2));
        }
      } catch {
        teile = null;
      }
      if (!teile) {
        // Fläche nicht bestimmbar: Band wie im Original als umschriebene Rechtecke, mit Hinweis.
        if (b.abschnitte.length) ungenau++;
        continue;
      }
      // Wie im Original entfallen Abschnitte bis 1 mm Länge.
      teile = teile.filter((t) => t.x1 - t.x0 > 1 && t.y1 - t.y0 > EPS);
      b.echt = true;
      b.abschnitte = vereinige(teile.map((t): Intervall => [t.x0, t.x1])).filter((q) => q[1] - q[0] > 1);
      const r1 = (x: number): number => Math.round(x * 100);
      echtVon.set(b, { teile, v0: b.v0, v1: b.v1, sig: JSON.stringify(teile.map((t) => [t.aussen, ...t.loecher].map((ring) => ring.map((q) => [r1(q.x), r1(q.y)])))) });
    }
  }
  // Plattenlänge, die ein Endstück und ein Anfangsstück zusammen brauchen: Summe der Längen;
  // sind beide schräg geschnitten (gleiche Reihenhöhe), die Länge beim Ineinanderlegen.
  const paarR = (e: ReihenStueck, x: ReihenStueck): number => {
    const sum = e.len + x.len;
    const ge = e.geo;
    const gx = x.geo;
    if (!ge || !gx || sum + kerf <= L + EPS || Math.abs(ge.bh - gx.bh) > EPS) return sum;
    return paarLaenge({ kontur: ge.kontur, u0: e.a, u1: e.b, v0: ge.v0, v1: ge.v1, bv0: ge.bv0 }, { kontur: gx.kontur, u0: x.a, u1: x.b, v0: gx.v0, v1: gx.v1, bv0: gx.bv0 });
  };
  const paarP = (e: SystemPlatte, x: SystemPlatte): number => {
    const sum = e.len + x.len;
    if (!e.band.echt || !x.band.echt || sum + kerf <= L + EPS || Math.abs(e.band.v1 - e.band.v0 - (x.band.v1 - x.band.v0)) > EPS) return sum;
    return paarLaenge({ kontur: e.kontur, u0: e.u0, u1: e.u1, v0: e.v0, v1: e.v1, bv0: e.band.v0 }, { kontur: x.kontur, u0: x.u0, u1: x.u1, v0: x.v0, v1: x.v1, bv0: x.band.v0 });
  };
  // Welche Plattenreihen teilen sich die Reste?
  //  - Normalfall: ein gemeinsamer Restepool für alle Reihen. Randreihen mit Teilbreite werden aus
  //    Platten/Resten besäumt (randreihenAusResten).
  //  - Längsrest-Paarung: Passen erste und letzte Reihe zusammen in eine Plattenbreite, teilen sich
  //    diese beiden Reihen ihre Platten (laengsrestNutzen).
  const kerf = p.saegeschnitt_mm;
  const reuse = p.resteNutzen;
  const pbs = bands.filter((b) => b.art === "platte" && b.abschnitte.length);
  const fB = pbs[0];
  const lB = pbs[pbs.length - 1];
  pbs.forEach((b) => {
    b.teilbreite = b.v1 - b.v0 < W - EPS;
  });
  let rip: SystemErgebnis["laengsrest"] = null;
  if (!butt && fB && lB && fB !== lB && fB.teilbreite && lB.teilbreite) {
    const hF = fB.v1 - fB.v0;
    const hL = lB.v1 - lB.v0;
    const fits = hF + hL + kerf <= W + EPS;
    rip = { hF, hL, passt: fits, genutzt: fits && p.laengsrestNutzen, ausPool: p.randreihenAusResten && !(fits && p.laengsrestNutzen) };
  }
  const paired = (b: Band): boolean => !!(rip && rip.genutzt && (b === fB || b === lB));
  pbs.forEach((b) => {
    b.getrennt = !butt && b.teilbreite && (!p.randreihenAusResten || paired(b));
  });
  // Stückzahl einer Menge von Stücken (wie gruppierePlatten, nur gezählt) – Zielgröße der Optimierung.
  // Hinweis: Beidseitig geschnittene Stücke zählen hier je als eigene Platte, gruppierePlatten legt sie
  // dagegen in passende Reste (Verhalten des Originals).
  // Die Optimierung ruft das tausendfach mit meist denselben Reihen auf (gleiche Phase → dasselbe
  // Stück-Array, siehe optimierung.ts). Deshalb wird je Reihe gemerkt, was nur von ihr abhängt;
  // Reihenfolge und Rechenweg bleiben wie oben beschrieben, das Ergebnis ist dasselbe.
  type Aufteilung = { ganz: number; st: ReihenStueck[]; en: ReihenStueck[] };
  const aufteilung = new WeakMap<readonly ReihenStueck[], Aufteilung>();
  const teileAuf = (ps: readonly ReihenStueck[]): Aufteilung => {
    let a = aufteilung.get(ps);
    if (!a) {
      a = { ganz: 0, st: [], en: [] };
      for (const q of ps) {
        if (q.cs === q.ce) a.ganz++;
        else if (q.cs) a.st.push(q);
        else a.en.push(q);
      }
      aufteilung.set(ps, a);
    }
    return a;
  };
  // Plattenlänge eines Paares je (Endstück, Anfangsstück) gemerkt – paarLaenge ist teuer.
  const paarMerk = new WeakMap<ReihenStueck, Map<ReihenStueck, number>>();
  const paarRM = (e: ReihenStueck, x: ReihenStueck): number => {
    if (!e.geo || !x.geo) return e.len + x.len;
    let m = paarMerk.get(e);
    if (!m) paarMerk.set(e, (m = new Map()));
    let v = m.get(x);
    if (v === undefined) m.set(x, (v = paarR(e, x)));
    return v;
  };
  // Stückzahl der Stücke mehrerer Reihen zusammen (in Reihenfolge der Reihen).
  const cntReihen = (reihen: readonly (readonly ReihenStueck[])[]): number => {
    let n = 0;
    for (const ps of reihen) n += reuse ? teileAuf(ps).ganz : ps.length;
    if (!reuse) return n;
    const st: ReihenStueck[] = [];
    const en: ReihenStueck[] = [];
    for (const ps of reihen) {
      const a = teileAuf(ps);
      for (const q of a.st) st.push(q);
      for (const q of a.en) en.push(q);
    }
    st.sort((x, y) => y.len - x.len);
    en.sort((x, y) => y.len - x.len);
    let enGeo = 0;
    for (const e of en) if (e.geo) enGeo++;
    for (const x of st) {
      let i = -1;
      if (!x.geo || enGeo === 0) {
        // Ohne echte Form ist die Paarlänge die Summe der Längen; sie wächst mit der Länge des
        // Endstücks, und en ist absteigend sortiert: Die passenden bilden das Ende der Liste,
        // das erste passende findet eine binäre Suche (dasselbe wie die Suche von vorn).
        let lo = 0;
        let hi = en.length;
        while (lo < hi) {
          const m = (lo + hi) >>> 1;
          if (en[m]!.len + x.len + kerf <= L + EPS) hi = m;
          else lo = m + 1;
        }
        if (lo < en.length) i = lo;
      } else
        for (let k = 0; k < en.length; k++)
          if (paarRM(en[k]!, x) + kerf <= L + EPS) {
            i = k;
            break;
          }
      if (i >= 0) {
        if (en[i]!.geo) enGeo--;
        en.splice(i, 1);
      }
      n++;
    }
    return n + en.length;
  };
  const cnt = (ps: readonly ReihenStueck[]): number => cntReihen([ps]);
  // Stumpfe Kante: Stück mit Länge und Höhe, je Reihe gemerkt.
  const stumpfMerk = new WeakMap<readonly ReihenStueck[], { len: number; h: number }[]>();
  const cost = (rp: ReihenStueck[][]): number => {
    if (butt) {
      const all: { len: number; h: number }[] = [];
      rp.forEach((ps, i) => {
        let l = stumpfMerk.get(ps);
        if (!l) {
          const h = pbs[i]!.v1 - pbs[i]!.v0;
          l = ps.map((q) => ({ len: q.len, h: q.geo ? q.geo.v1 - q.geo.v0 : h }));
          stumpfMerk.set(ps, l);
        }
        for (const q of l) all.push(q);
      });
      return packeStumpf(all, L, W, kerf, reuse).length;
    }
    const main: ReihenStueck[][] = [];
    let c = 0;
    let cf = 0;
    let cl = 0;
    rp.forEach((ps, i) => {
      const b = pbs[i]!;
      if (!b.getrennt) main.push(ps);
      else if (paired(b)) {
        if (b === fB) cf = cnt(ps);
        else cl = cnt(ps);
      } else c += cnt(ps);
    });
    return c + cntReihen(main) + Math.max(cf, cl);
  };
  const rundeSegs = (rows: readonly Band[]): number[][][] => rows.map((b) => b.abschnitte.map((q) => [Math.round(q[0] * 10), Math.round(q[1] * 10)]));

  const plates: SystemPlatte[] = [];
  const strips: SystemLeiste[] = [];
  let optInfo: SystemErgebnis["optimierung"] = null;
  let optS: SystemErgebnis["leistenOptimierung"] = null;
  for (const kind of ["platte", "leiste"] as const) {
    const rows = bands.filter((b) => b.art === kind && b.abschnitte.length);
    const segs: Reihe[] = rows.map((b) => ({ segs: b.abschnitte, echt: echtVon.get(b) ?? null }));
    const sigs = rows.map((b) => echtVon.get(b)?.sig ?? 0);
    const pl = kind === "platte";
    let res: ReihenLage[] = pl
      ? legeReihen(segs, L, 0, p.plattenMindestlaenge_mm, p.plattenVersatz_mm, kerf)
      : legeReihen(segs, SL, p.leistenStossfuge_mm, p.leistenMindestlaenge_mm, p.leistenVersatz_mm, kerf);
    if (!pl && rows.length && p.leistenOptimieren && reuse) {
      const costS = (rp: ReihenStueck[][]): number => leistenBedarf(rp, SL, kerf);
      const before = costS(res.map((r) => r.pieces));
      const key = "S" + JSON.stringify([rundeSegs(rows), sigs, SL, p.leistenStossfuge_mm, p.leistenMindestlaenge_mm, p.leistenVersatz_mm, kerf]);
      res = optimiere(segs, res, SL, p.leistenStossfuge_mm, p.leistenMindestlaenge_mm, p.leistenVersatz_mm, kerf, costS, key, schnell);
      optS = { vorher: before, nachher: costS(res.map((r) => r.pieces)) };
    }
    if (pl && rows.length) {
      const before = cost(res.map((r) => r.pieces));
      if (p.optimieren && reuse) {
        const key = JSON.stringify([
          rundeSegs(rows),
          sigs,
          rows.map((b) => (b.getrennt ? (paired(b) ? 2 : 1) : 0)),
          butt ? rows.map((b) => Math.round((b.v1 - b.v0) * 10)) : 0,
          L,
          W,
          p.plattenMindestlaenge_mm,
          p.plattenVersatz_mm,
          kerf,
        ]);
        res = optimiere(segs, res, L, 0, p.plattenMindestlaenge_mm, p.plattenVersatz_mm, kerf, cost, key, schnell);
      }
      optInfo = { vorher: before, nachher: cost(res.map((r) => r.pieces)), an: !!(p.optimieren && reuse) };
    }
    rows.forEach((b, i) => {
      const r = res[i]!;
      if (pl) {
        rowsP++;
        badP += r.offV;
        shortP += r.short;
      } else {
        rowsS++;
        badS += r.offV;
        shortS += r.short;
      }
      for (const q of r.pieces) {
        // Rechteckstück (Rechenweg des Originals): Rechteck a…b über die Bandhöhe. Sonst echte Form.
        const g = q.geo;
        if (g?.naeherung) ungenau++;
        const v0 = g ? g.v0 : b.v0;
        const v1 = g ? g.v1 : b.v1;
        const h = v1 - v0;
        const kontur = g
          ? g.kontur
          : [
              { x: q.a, y: v0 },
              { x: q.b, y: v0 },
              { x: q.b, y: v1 },
              { x: q.a, y: v1 },
            ];
        const loecher = g ? g.loecher : [];
        const flaeche_mm2 = g ? g.flaeche : q.len * h;
        const form = g ? bestimmeForm(kontur, loecher, q.a, q.b, v0, v1, flaeche_mm2) : geradeForm(q.len, h);
        if (pl)
          plates.push({
            u0: q.a,
            u1: q.b,
            v0,
            v1,
            len: q.len,
            h,
            kontur,
            loecher,
            flaeche_mm2,
            form,
            reihe: i,
            teilbreite: b.teilbreite,
            type: !q.cs && !q.ce ? "full" : q.cs && q.ce ? "both" : q.cs ? "start" : "end",
            seq: 0,
            nr: "",
            ausRest: false,
            zuKurz: q.len < p.plattenMindestlaenge_mm - EPS,
            band: b,
          });
        else
          strips.push({
            u0: q.a,
            u1: q.b,
            v0,
            v1,
            len: q.len,
            h,
            kontur,
            loecher,
            flaeche_mm2,
            form,
            reihe: i,
            full: !q.cs && !q.ce && form.art === "gerade",
            seq: 0,
            nr: "",
            ausRest: false,
            zuKurz: q.len < p.leistenMindestlaenge_mm - EPS,
          });
      }
    });
  }

  // Mengen + Nummerierung
  plates.forEach((x, i) => (x.seq = i));
  strips.forEach((x, i) => (x.seq = i));
  const stumpfReste: FreierRest<SystemPlatte>[] = [];
  const wideG: Gruppe<SystemPlatte>[] = butt
    ? packeStumpf(plates, L, W, kerf, reuse, stumpfReste)
    : gruppierePlatten(
        plates.filter((x) => !x.band.getrennt),
        L,
        kerf,
        reuse,
        paarP,
      );
  const sepBands = pbs.filter((b) => b.getrennt);
  const lanes = sepBands.map((bd) =>
    gruppierePlatten(
      plates.filter((x) => x.band === bd),
      L,
      kerf,
      reuse,
      paarP,
    ).sort((x, y) => ersteFolge(x) - ersteFolge(y)),
  );
  const narG: Gruppe<SystemPlatte>[] = [];
  if (rip && rip.genutzt && fB && lB) {
    const iF = sepBands.indexOf(fB);
    const iL = sepBands.indexOf(lB);
    const A = lanes[iF]!;
    const B = lanes[iL]!;
    for (let i = 0; i < Math.max(A.length, B.length); i++) narG.push({ ps: [...(A[i] ? A[i]!.ps : []), ...(B[i] ? B[i]!.ps : [])] });
    lanes[iF] = [];
    lanes[iL] = [];
  }
  for (const l of lanes) narG.push(...l);
  const plateG = nummeriere([...wideG, ...narG], "");
  const stripG = nummeriere(gruppiereLeisten(strips, SL, kerf, reuse), "L");
  for (const g of [...plateG, ...stripG]) g.ps.forEach((x, k) => (x.ausRest = k > 0));
  const plateCount = plateG.length;
  const stripCount = stripG.length;
  const f = 1 + (p.verschnittzuschlag_prozent || 0) / 100;
  const area = nettoFlaeche_mm2(rawRoom, rawObs) / 1e6;
  const edge = (umfang(rawRoom) + rawObs.reduce((s, o) => s + umfang(o), 0)) / 1000;

  // Hinweise
  // Klammer mit der Quelle der Grenze; ohne Quelle (keine Prüfgrenzen übergeben) entfällt sie.
  const klammer = (k?: GrenzSchluessel, zusatz = ""): string => {
    const q = quelleVon(k);
    return q || zusatz ? " (" + q + zusatz + ")." : ".";
  };
  if (gz.randabstand_mm && (gap < gz.randabstand_mm[0] || gap > gz.randabstand_mm[1])) warn.push("Randabstand außerhalb " + gz.randabstand_mm.join("–") + " mm" + klammer("randabstand_mm"));
  if (gz.leistenStossfuge_mm && (p.leistenStossfuge_mm < gz.leistenStossfuge_mm[0] || p.leistenStossfuge_mm > gz.leistenStossfuge_mm[1]))
    warn.push("Stirnfuge der Leisten außerhalb " + gz.leistenStossfuge_mm.join("–") + " mm" + klammer("leistenStossfuge_mm"));
  if (gz.leistenWandabstandMin_mm != null && (p.leistenWandabstand_mm || 0) < gz.leistenWandabstandMin_mm) warn.push("Leisten-Wandabstand kleiner als " + gz.leistenWandabstandMin_mm + " mm" + klammer("leistenWandabstandMin_mm"));
  if (gz.plattenVersatzMin_mm != null && p.plattenVersatz_mm < gz.plattenVersatzMin_mm)
    warn.push("Platten-Stoßversatz kleiner als " + gz.plattenVersatzMin_mm + " mm" + klammer("plattenVersatzMin_mm", gz.plattenVersatzIstAnnahme ? ", dort Annahme" : ""));
  if (gz.leistenVersatzMin_mm != null && p.leistenVersatz_mm < gz.leistenVersatzMin_mm) warn.push("Leisten-Stoßversatz kleiner als " + gz.leistenVersatzMin_mm + " mm" + klammer("leistenVersatzMin_mm"));
  const mer = p.randreiheMindestbreite_mm || 0;
  const merQuelle = quelleVon("randreiheMindestbreite_mm");
  if (mer && Math.min(fr, vmax - vmin) < mer - EPS) warn.push("Erste Plattenreihe schmaler als " + mer + " mm" + klammer("randreiheMindestbreite_mm"));
  if (badP) warn.push(badP + " Plattenstoß/-stöße mit weniger als " + p.plattenVersatz_mm + " mm Versatz zur Vorreihe – Geometrie lässt es nicht anders zu, bitte prüfen.");
  if (shortP) warn.push(shortP + " Plattenstück(e) kürzer als " + p.plattenMindestlaenge_mm + " mm.");
  if (badS) warn.push(badS + " Leistenstoß/-stöße mit weniger als " + p.leistenVersatz_mm + " mm Versatz zur vorhergehenden Leistenreihe.");
  if (shortS) warn.push(shortS + " Leistenstück(e) kürzer als " + p.leistenMindestlaenge_mm + " mm.");
  const nicheS = strips.filter((s) => s.len < p.leistenMindestlaenge_mm - EPS).length - shortS;
  if (nicheS > 0) warn.push(nicheS + " Leistenstück(e) in Nischen kürzer als " + p.leistenMindestlaenge_mm + " mm, weil der Bereich selbst kürzer ist.");
  const narrow = ((): { m: number; was: string } => {
    let m = Infinity;
    let what = "";
    const lv = new Set<number>();
    for (const poly of [R, ...O]) for (const q of poly) lv.add(Math.round(q.y * 10) / 10);
    const bs = bands.filter((b) => b.abschnitte.length);
    const len = (a: number, b: number): number => bandAbschnitte(R, O, a, b).reduce((t, q) => t + q[1] - q[0], 0);
    const pb = bs.filter((b) => b.art === "platte");
    for (const b of [pb[0], pb[pb.length - 1]])
      if (b) {
        const h = b.v1 - b.v0;
        if (h < m) {
          m = h;
          what = "Randreihe";
        }
      }
    for (const b of bs)
      for (const v of lv) {
        const d1 = v - b.v0;
        const d2 = b.v1 - v;
        if (d1 > 1 && d2 > 1 && Math.abs(len(v - 0.07, v - 0.03) - len(v + 0.03, v + 0.07)) > 30) {
          const d = b.art === "leiste" ? 0 : Math.min(d1, d2);
          if (d < m) {
            m = d;
            what = b.art === "leiste" ? "eine Leiste läuft in eine Stufe oder einen Vorsprung" : "Stufe oder Vorsprung in einer Plattenreihe";
          }
        }
      }
    return { m: isFinite(m) ? m : 0, was: what };
  })();
  const lastB = bands[bands.length - 1]!;
  const lh = lastB.v1 - lastB.v0;
  const H = vmax - vmin;
  const pitch = W + SW;
  const endOk = (x: number): boolean => {
    if (x >= H) return true;
    const r = (H - x) % pitch;
    return r < EPS || r - SW >= Math.max(80, mer);
  };
  let sug = "";
  for (let d = 1; d < W; d++) {
    const c = [W / 2 - d, W / 2 + d].find((x) => x >= Math.max(80, mer) && x <= W && endOk(x));
    if (c) {
      sug = " Vorschlag: " + c + " mm.";
      break;
    }
  }
  if (lastB.art === "leiste") warn.push("Die Verlegung endet mit einer Leiste direkt am Rand" + (lh < SW - EPS ? " (nur " + Math.round(lh) + " mm Platz)" : "") + ". Breite der 1. Plattenreihe anpassen." + sug);
  else if (lh < Math.max(50, mer) - EPS) warn.push("Letzte Plattenreihe nur " + Math.round(lh) + " mm breit" + (mer ? " (mind. " + mer + " mm" + (merQuelle ? ", " + merQuelle : "") + ")" : "") + ". Breite der 1. Plattenreihe anpassen." + sug);
  const isCutP = (x: SystemPlatte): boolean => x.type !== "full" || x.h < W - EPS || x.form.art !== "gerade";
  // Ergänzung (nur bei echter Geometrie): Leisten, die in eine Stufe laufen; nicht exakt schneidbare Stücke.
  const leistenGeklinkt = strips.filter((x) => x.form.ausklinkungen.length > 0).length;
  if (leistenGeklinkt > 0) warn.push(leistenGeklinkt + " Leistenstück(e) laufen in eine Stufe oder einen Vorsprung und müssten ausgeklinkt werden – bitte prüfen.");
  if (ungenau > 0) warn.push(ungenau + " Reihe(n) oder Stück(e) ließen sich nicht exakt schneiden und sind als Rechteck gerechnet – bitte prüfen.");

  // Stücke für die flächenübergreifende Restnutzung
  const pool: SystemPool = butt
    ? { stumpf: true, stuecke: plates.map((x) => ({ len: x.len, h: x.h })), breit: [], getrennt: 0, leisten: [] }
    : { stumpf: false, stuecke: [], breit: plates.filter((x) => !x.band.getrennt).map((x) => ({ type: x.type, len: x.len, seq: 0 })), getrennt: narG.length, leisten: [] };
  pool.leisten = strips.map((x) => ({ len: x.len, full: x.full, seq: 0 }));

  // ---- Ergänzungen: Verschnitt in m² (gekauft − wirklich verlegt), Reststücke
  const verlegt_mm2 = plates.reduce((t, x) => t + x.flaeche_mm2, 0);
  const gekauft_mm2 = plateCount * L * W;
  const plattenReste: SystemRest[] = [];
  if (butt) {
    for (const r of stumpfReste) plattenReste.push({ aus: (r.g.ps[0]?.nr ?? "").replace(/[a-z]+$/, ""), laenge_mm: r.len, breite_mm: r.wid });
  } else {
    for (const g of plateG) if (g.rem != null && g.rem >= 1) plattenReste.push({ aus: (g.ps[0]?.nr ?? "").replace(/[a-z]+$/, ""), laenge_mm: g.rem, breite_mm: W });
  }
  const leistenReste: SystemRest[] = [];
  for (const g of stripG) if (g.rem != null && g.rem >= 1) leistenReste.push({ aus: (g.ps[0]?.nr ?? "").replace(/[a-z]+$/, ""), laenge_mm: g.rem, breite_mm: p.leistenbreite_mm });
  const stripMeters = strips.reduce((s, x) => s + x.len, 0) / 1000;
  const leistenGekauft_m = (stripCount * SL) / 1000;

  return {
    ok: true,
    hinweise: warn,
    echteGeometrie: bands.some((b) => b.echt),
    parameter: p,
    R,
    O,
    zuVerlege: T,
    zuPlan: Ti,
    baender: bands,
    platten: plates,
    leisten: strips,
    plattenGruppen: plateG.map((g) => g.ps),
    leistenGruppen: stripG.map((g) => g.ps),
    ersteReihe_mm: fr,
    letzteReihe_mm: lh,
    letzteArt: lastB.art,
    reihenPlatten: rowsP,
    reihenLeisten: rowsS,
    flaeche_m2: area,
    umfang_m: edge,
    plattenAnzahl: plateCount,
    leistenAnzahl: stripCount,
    plattenBestellung: Math.ceil(plateCount * f - 1e-9),
    leistenBestellung: Math.ceil(stripCount * f - 1e-9),
    plattenGanz: plateG.filter((g) => g.ps.length === 1 && !isCutP(g.ps[0]!)).length,
    plattenZuschnitte: plates.filter(isCutP).length,
    leistenGanz: strips.filter((x) => x.full).length,
    leistenZuschnitte: strips.filter((x) => !x.full).length,
    leistenAngeschnitten: stripG.filter((g) => !g.ps[0]!.full || g.ps.length > 1).length,
    leistenMeter: stripMeters,
    leistenRichtwert: gz.leistenJeM2 ? Math.ceil(area * gz.leistenJeM2 - 1e-9) : null,
    plattenVerschnittAnteil: 1 - verlegt_mm2 / gekauft_mm2,
    plattenVersatzVerstoesse: badP,
    plattenZuKurz: shortP,
    leistenVersatzVerstoesse: badS,
    leistenZuKurz: shortS,
    laengsrest: rip,
    optimierung: optInfo,
    leistenOptimierung: optS,
    schmalster: narrow,
    plattenSchnittliste: plates.filter(isCutP).map((x) => ({ nr: x.nr, mass: Math.round(x.len) + " × " + Math.round(x.h), form: x.form.text })),
    leistenSchnittliste: strips.filter((x) => !x.full).map((x) => ({ nr: x.nr, mass: String(Math.round(x.len)), form: x.form.text })),
    pool,
    stumpf: butt,
    ohneLeisten: !mitLeisten,
    plattenGekauft_m2: gekauft_mm2 / 1e6,
    plattenVerlegt_m2: verlegt_mm2 / 1e6,
    plattenVerschnitt_m2: (gekauft_mm2 - verlegt_mm2) / 1e6,
    plattenVerschnitt_prozent: gekauft_mm2 > 0 ? (1 - verlegt_mm2 / gekauft_mm2) * 100 : 0,
    leistenGekauft_m,
    leistenVerschnitt_m: leistenGekauft_m - stripMeters,
    leistenVerschnitt_prozent: leistenGekauft_m > 0 ? (1 - stripMeters / leistenGekauft_m) * 100 : 0,
    plattenReste,
    leistenReste,
    plattenSchraeg: plates.filter((x) => x.form.schnitte.length > 0).length,
    plattenAusgeklinkt: plates.filter((x) => x.form.ausklinkungen.length > 0).length,
    leistenSchraeg: strips.filter((x) => x.form.schnitte.length > 0).length,
  };
}

const merkErsteReihe = new Map<string, number>();

/**
 * Kurzer Schlüssel für einen langen Text (53-Bit-Streuwert „cyrb53“, hexadezimal) mit
 * Verfahrensstand vorne. Ändert sich die Suche nach der ersten Reihe so, dass gespeicherte
 * Breiten nicht mehr gelten, wird der Stand erhöht.
 */
export function ersteReiheSchluessel(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return "1:" + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

/**
 * Wie `berechneSystem`; mit "Schmale Streifen vermeiden" wird die Breite der ersten Reihe so
 * gewählt, dass weder Randreihen noch Streifen an Stufen/Vorsprüngen schmaler als die
 * Mindest-Streifenbreite sind – unter den zulässigen Breiten die mit den wenigsten Platten
 * (Suche in 2-mm-Schritten). Ergebnis je Geometrie und Einstellung gemerkt; eine gespeicherte
 * Breite mit passendem Schlüssel (`opt.ersteReihe`) erspart die Suche ganz.
 * Original: plan
 */
export function planeSystem(raum: SystemRaum, p: SystemParameter, grenzen: PruefgrenzenMitQuellen | null = null, opt: SystemOptionen = {}): SystemErgebnis | SystemFehler {
  const lim = p.mindestStreifenbreite_mm;
  if (!(p.schmaleStreifenVermeiden && lim > 0) || !raum.punkte || raum.punkte.length < 3) return berechneSystem(raum, p, grenzen, opt);
  const key = JSON.stringify([raum.punkte.map((q) => [Math.round(q.x), Math.round(q.y)]), raum.hindernisse.map((o) => o.map((q) => [Math.round(q.x), Math.round(q.y)])), p]);
  const W = p.plattenbreite_mm;
  const at = (x: number): SystemParameter => ({ ...p, randreihenGleich: false, ersteReihe_mm: x });
  const schluessel = ersteReiheSchluessel(key);
  let f = merkErsteReihe.get(key);
  // Gespeicherte Breite (z. B. im Verlegeplan der App): gilt nur für genau diese Eingabe.
  const gemerkt = opt.ersteReihe;
  if (f == null && gemerkt && gemerkt.schluessel === schluessel && Number.isFinite(gemerkt.breite_mm)) {
    f = gemerkt.breite_mm;
    if (merkErsteReihe.size > 60) merkErsteReihe.delete(merkErsteReihe.keys().next().value!);
    merkErsteReihe.set(key, f);
  }
  if (f == null) {
    if (opt.schnell) return berechneSystem(raum, p, grenzen, opt);
    const cand: { x: number; m: number; n: number }[] = [];
    for (let x = Math.min(W, Math.max(lim, 60)); x <= W + EPS; x += 2) {
      const r = berechneSystem(raum, at(x), grenzen, { ...opt, schnell: true });
      if (!r.ok) break;
      cand.push({ x, m: r.letzteArt === "platte" ? r.schmalster.m : 0, n: r.plattenAnzahl });
    }
    if (!cand.length) return berechneSystem(raum, p, grenzen, opt);
    const ok = cand.filter((c) => c.m >= lim - EPS);
    if (ok.length) {
      ok.sort((a, b) => a.n - b.n || b.m - a.m);
      let best: { x: number; n: number; m: number } | null = null;
      for (const c of ok.slice(0, 3)) {
        const r = berechneSystem(raum, at(c.x), grenzen, { ...opt, schnell: false });
        const n = r.ok ? r.plattenAnzahl : Infinity;
        if (!best || n < best.n || (n === best.n && c.m > best.m)) best = { x: c.x, n, m: c.m };
      }
      f = best!.x;
    } else {
      cand.sort((a, b) => b.m - a.m);
      f = cand[0]!.x;
    }
    if (merkErsteReihe.size > 60) merkErsteReihe.delete(merkErsteReihe.keys().next().value!);
    merkErsteReihe.set(key, f);
  }
  const r = berechneSystem(raum, at(f), grenzen, opt);
  if (r.ok) {
    r.autoErsteReihe_mm = f;
    r.autoErsteReiheSchluessel = schluessel;
    if (r.schmalster.m < lim - EPS) r.hinweise.push("Mindest-Streifenbreite " + lim + " mm nicht erreichbar: schmalster Streifen " + Math.round(r.schmalster.m) + " mm (" + r.schmalster.was + ").");
  }
  return r;
}

/**
 * Flächenübergreifende Restnutzung: alle Stücke gleicher Platten/Leisten gemeinsam packen.
 * Voraussetzung: gleiche Materialmaße in allen Ergebnissen (es gelten die Maße des ersten).
 * Original: pooled
 */
export function gemeinsamerBedarf(liste: readonly SystemErgebnis[]): { platten: number; leisten: number } {
  let platten = 0;
  const wide: SystemPool["breit"] = [];
  const bt: SystemPool["stuecke"] = [];
  const sp: SystemPool["leisten"] = [];
  const P0 = liste[0]?.parameter;
  for (const r of liste) {
    if (r.pool.stumpf) bt.push(...r.pool.stuecke);
    else {
      wide.push(...r.pool.breit.map((x) => ({ ...x })));
      platten += r.pool.getrennt;
    }
    sp.push(...r.pool.leisten.map((x) => ({ ...x })));
  }
  if (!P0) return { platten: 0, leisten: 0 };
  const L = P0.plattenlaenge_mm;
  const W = P0.plattenbreite_mm;
  const k = P0.saegeschnitt_mm;
  wide.forEach((x, i) => (x.seq = i));
  sp.forEach((x, i) => (x.seq = i));
  if (bt.length) platten += packeStumpf(bt, L, W, k, true).length;
  if (wide.length) platten += gruppierePlatten(wide, L, k, true).length;
  return { platten, leisten: sp.length ? gruppiereLeisten(sp, P0.leistenlaenge_mm, k, true).length : 0 };
}

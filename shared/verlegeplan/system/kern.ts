/**
 * System-Verlegung rechnen: Bänder bilden, Reihen legen, optimieren, Stückgut zählen, prüfen.
 * Übernommen aus `docs/referenz/planer.html`, Block "floor" (compute, plan, pooled).
 * Rechenweg, Reihenfolgen und Hinweistexte entsprechen dem Original; Ergänzungen sind als
 * solche gekennzeichnet (Reststücke, Verschnitt in m², Hinweise auf Vereinfachungen).
 *
 * Eingabe in Plankoordinaten (mm). Ablauf:
 *  1. Plan → Verlegekoordinaten (u entlang der Reihen, v quer), Randabstand: Raum nach innen,
 *     Hindernisse nach außen versetzt.
 *  2. Bänder quer zu v: Platte (1. Reihe) | Leiste | Platte | Leiste | … bis zur gegenüberliegenden Seite.
 *     Mit "Randreihen gleich": erste und letzte Plattenreihe gleich breit –
 *       Raumtiefe = 2·f + k·Plattenbreite + (k+1)·Leistenbreite, kleinstes k mit f ≤ Plattenbreite.
 *  3. Je Band die belegbaren Abschnitte (umschriebene Intervalle, siehe baender.ts).
 *  4. Reihen legen (reihen.ts), optional optimieren (optimierung.ts).
 *  5. Stückgut: Welche Stücke teilen sich eine Platte/Leiste (stueckliste.ts).
 *
 * BEKANNTE VEREINFACHUNGEN DES VERFAHRENS (wie im Original, hier als Hinweis ausgewiesen):
 *  - Schräge Kanten: Ein Stück belegt das umschriebene Rechteck seiner Reihe; der Schrägschnitt
 *    ist nicht modelliert (Stücklängen = längste Seite, Verschnitt bezieht sich auf die Rechtecke).
 *  - Ein Hindernis oder eine Stufe, die eine Reihe nur auf einem Teil ihrer Breite trifft, teilt
 *    die Reihe nicht; das Stück wird dort ausgeklinkt, die Ausklinkung wird nicht abgezogen.
 *  - Der Versatz wird nur gegen die vorige Reihe derselben Art geprüft; Platten- und Leistenstöße
 *    werden nicht gegeneinander abgestimmt.
 */
import {
  EPS,
  bandAbschnitte,
  freieIntervalle,
  kritischeHoehen,
  nettoFlaeche_mm2,
  umfang,
  versetzeVieleck,
  type Intervall,
  type P2,
} from "./baender.ts";
import { leistenAbschnitte, leistenBedarf, leistenZusatzabstand } from "./leisten.ts";
import { optimiere } from "./optimierung.ts";
import { hatLeisten, type Pruefgrenzen, type SystemParameter } from "./parameter.ts";
import { legeReihen, type ReihenLage, type ReihenStueck } from "./reihen.ts";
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
  /** Belegbare Abschnitte entlang u. */
  abschnitte: Intervall[];
  /** Plattenband mit Teilbreite (Randreihe). Original: part */
  teilbreite: boolean;
  /** Plattenband, das seine Platten nicht mit den übrigen Reihen teilt. Original: sep */
  getrennt: boolean;
}

export interface SystemPlatte {
  /** Lage in Verlegekoordinaten (mm). */
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  /** Länge entlang der Reihe. */
  len: number;
  /** Breite der Reihe. */
  h: number;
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
  /** Ergänzung: Hinweise auf Vereinfachungen des Verfahrens, die in diesem Plan zutreffen. */
  vereinfachungen: string[];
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
  /** Anteil Verschnitt an der gekauften Plattenfläche (0…1), bezogen auf die Stückrechtecke. Original: plateWaste */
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
  /** Schnittlisten: Nummer und gerundetes Maß. Original: plateCuts, stripCuts */
  plattenSchnittliste: { nr: string; mass: string }[];
  leistenSchnittliste: { nr: string; mass: string }[];
  pool: SystemPool;
  stumpf: boolean;
  /** Original: noStrips */
  ohneLeisten: boolean;

  // ---- Ergänzungen zum Original
  /** Gekaufte Plattenfläche, Fläche der Stückrechtecke und Differenz. */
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
}

export interface SystemOptionen {
  /** Optimierung nicht neu rechnen, nur gemerkte Ergebnisse benutzen. Original: opt.fast */
  schnell?: boolean;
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
export function berechneSystem(raum: SystemRaum, p: SystemParameter, grenzen: Pruefgrenzen | null = null, opt: SystemOptionen = {}): SystemErgebnis | SystemFehler {
  const schnell = !!opt.schnell;
  const gz = grenzen ?? KEINE_GRENZEN;
  const quelle = gz.quelle;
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
      bands.push({ art: "platte", v0: v, v1: Math.min(v + h, vmax), abschnitte: [], teilbreite: false, getrennt: false });
      v += h;
      if (v >= vmax - EPS) break;
      if (SW > 0) {
        bands.push({ art: "leiste", v0: v, v1: Math.min(v + SW, vmax), abschnitte: [], teilbreite: false, getrennt: false });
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
  for (const b of bands) {
    b.abschnitte = bandAbschnitte(R, O, b.v0, b.v1);
    if (b.art === "leiste") b.abschnitte = leistenAbschnitte(b.abschnitte, sd);
  }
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
  const cnt = (ps: readonly ReihenStueck[]): number => {
    if (!reuse) return ps.length;
    let n = 0;
    const st: number[] = [];
    const en: number[] = [];
    for (const q of ps) {
      if (q.cs === q.ce) n++;
      else if (q.cs) st.push(q.len);
      else en.push(q.len);
    }
    st.sort((x, y) => y - x);
    en.sort((x, y) => y - x);
    for (const x of st) {
      const i = en.findIndex((e) => e + x + kerf <= L + EPS);
      if (i >= 0) en.splice(i, 1);
      n++;
    }
    return n + en.length;
  };
  const cost = (rp: ReihenStueck[][]): number => {
    if (butt) {
      const all: { len: number; h: number }[] = [];
      rp.forEach((ps, i) => {
        const h = pbs[i]!.v1 - pbs[i]!.v0;
        for (const q of ps) all.push({ len: q.len, h });
      });
      return packeStumpf(all, L, W, kerf, reuse).length;
    }
    const main: ReihenStueck[] = [];
    let c = 0;
    let cf = 0;
    let cl = 0;
    rp.forEach((ps, i) => {
      const b = pbs[i]!;
      if (!b.getrennt) main.push(...ps);
      else if (paired(b)) {
        if (b === fB) cf = cnt(ps);
        else cl = cnt(ps);
      } else c += cnt(ps);
    });
    return c + cnt(main) + Math.max(cf, cl);
  };
  const rundeSegs = (rows: readonly Band[]): number[][][] => rows.map((b) => b.abschnitte.map((q) => [Math.round(q[0] * 10), Math.round(q[1] * 10)]));

  const plates: SystemPlatte[] = [];
  const strips: SystemLeiste[] = [];
  let optInfo: SystemErgebnis["optimierung"] = null;
  let optS: SystemErgebnis["leistenOptimierung"] = null;
  for (const kind of ["platte", "leiste"] as const) {
    const rows = bands.filter((b) => b.art === kind && b.abschnitte.length);
    const segs = rows.map((b) => b.abschnitte);
    const pl = kind === "platte";
    let res: ReihenLage[] = pl
      ? legeReihen(segs, L, 0, p.plattenMindestlaenge_mm, p.plattenVersatz_mm, kerf)
      : legeReihen(segs, SL, p.leistenStossfuge_mm, p.leistenMindestlaenge_mm, p.leistenVersatz_mm, kerf);
    if (!pl && rows.length && p.leistenOptimieren && reuse) {
      const costS = (rp: ReihenStueck[][]): number => leistenBedarf(rp, SL, kerf);
      const before = costS(res.map((r) => r.pieces));
      const key = "S" + JSON.stringify([rundeSegs(rows), SL, p.leistenStossfuge_mm, p.leistenMindestlaenge_mm, p.leistenVersatz_mm, kerf]);
      res = optimiere(segs, res, SL, p.leistenStossfuge_mm, p.leistenMindestlaenge_mm, p.leistenVersatz_mm, kerf, costS, key, schnell);
      optS = { vorher: before, nachher: costS(res.map((r) => r.pieces)) };
    }
    if (pl && rows.length) {
      const before = cost(res.map((r) => r.pieces));
      if (p.optimieren && reuse) {
        const key = JSON.stringify([
          rundeSegs(rows),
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
      const h = b.v1 - b.v0;
      const r = res[i]!;
      if (pl) {
        rowsP++;
        badP += r.offV;
        shortP += r.short;
        for (const q of r.pieces)
          plates.push({
            u0: q.a,
            u1: q.b,
            v0: b.v0,
            v1: b.v1,
            len: q.len,
            h,
            reihe: i,
            teilbreite: b.teilbreite,
            type: !q.cs && !q.ce ? "full" : q.cs && q.ce ? "both" : q.cs ? "start" : "end",
            seq: 0,
            nr: "",
            ausRest: false,
            zuKurz: q.len < p.plattenMindestlaenge_mm - EPS,
            band: b,
          });
      } else {
        rowsS++;
        badS += r.offV;
        shortS += r.short;
        for (const q of r.pieces)
          strips.push({ u0: q.a, u1: q.b, v0: b.v0, v1: b.v1, len: q.len, h, reihe: i, full: !q.cs && !q.ce, seq: 0, nr: "", ausRest: false, zuKurz: q.len < p.leistenMindestlaenge_mm - EPS });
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
      );
  const sepBands = pbs.filter((b) => b.getrennt);
  const lanes = sepBands.map((bd) =>
    gruppierePlatten(
      plates.filter((x) => x.band === bd),
      L,
      kerf,
      reuse,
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
  const klammer = (zusatz = ""): string => " (" + quelle + zusatz + ").";
  if (gz.randabstand_mm && (gap < gz.randabstand_mm[0] || gap > gz.randabstand_mm[1])) warn.push("Randabstand außerhalb " + gz.randabstand_mm.join("–") + " mm" + klammer());
  if (gz.leistenStossfuge_mm && (p.leistenStossfuge_mm < gz.leistenStossfuge_mm[0] || p.leistenStossfuge_mm > gz.leistenStossfuge_mm[1]))
    warn.push("Stirnfuge der Leisten außerhalb " + gz.leistenStossfuge_mm.join("–") + " mm" + klammer());
  if (gz.leistenWandabstandMin_mm != null && (p.leistenWandabstand_mm || 0) < gz.leistenWandabstandMin_mm) warn.push("Leisten-Wandabstand kleiner als " + gz.leistenWandabstandMin_mm + " mm" + klammer());
  if (gz.plattenVersatzMin_mm != null && p.plattenVersatz_mm < gz.plattenVersatzMin_mm)
    warn.push("Platten-Stoßversatz kleiner als " + gz.plattenVersatzMin_mm + " mm" + klammer(gz.plattenVersatzIstAnnahme ? ", dort Annahme" : ""));
  if (gz.leistenVersatzMin_mm != null && p.leistenVersatz_mm < gz.leistenVersatzMin_mm) warn.push("Leisten-Stoßversatz kleiner als " + gz.leistenVersatzMin_mm + " mm" + klammer());
  const mer = p.randreiheMindestbreite_mm || 0;
  if (mer && Math.min(fr, vmax - vmin) < mer - EPS) warn.push("Erste Plattenreihe schmaler als " + mer + " mm" + klammer());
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
  else if (lh < Math.max(50, mer) - EPS) warn.push("Letzte Plattenreihe nur " + Math.round(lh) + " mm breit" + (mer ? " (mind. " + mer + " mm, " + quelle + ")" : "") + ". Breite der 1. Plattenreihe anpassen." + sug);
  const isCutP = (x: SystemPlatte): boolean => x.type !== "full" || x.h < W - EPS;

  // Stücke für die flächenübergreifende Restnutzung
  const pool: SystemPool = butt
    ? { stumpf: true, stuecke: plates.map((x) => ({ len: x.len, h: x.h })), breit: [], getrennt: 0, leisten: [] }
    : { stumpf: false, stuecke: [], breit: plates.filter((x) => !x.band.getrennt).map((x) => ({ type: x.type, len: x.len, seq: 0 })), getrennt: narG.length, leisten: [] };
  pool.leisten = strips.map((x) => ({ len: x.len, full: x.full, seq: 0 }));

  // ---- Ergänzungen: Verschnitt in m², Reststücke, Vereinfachungen
  const verlegt_mm2 = plates.reduce((t, x) => t + x.len * x.h, 0);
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
    vereinfachungen: findeVereinfachungen(R, O, bands),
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
    plattenSchnittliste: plates.filter(isCutP).map((x) => ({ nr: x.nr, mass: Math.round(x.len) + " × " + Math.round(x.h) })),
    leistenSchnittliste: strips.filter((x) => !x.full).map((x) => ({ nr: x.nr, mass: String(Math.round(x.len)) })),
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
  };
}

/**
 * Ergänzung zum Original: prüft, ob die Vereinfachungen des Verfahrens in diesem Plan zutreffen.
 * Je Plattenband wird die belegte Rechteckfläche (Abschnitte × Bandbreite) mit der wirklich freien
 * Fläche im Band verglichen. Weicht sie ab, liegt im Band eine schräge Kante (wenn eine nicht
 * achsparallele Kante das Band kreuzt) oder eine Ausklinkung (Stufe, Hindernis auf Teilbreite).
 */
export function findeVereinfachungen(R: readonly P2[], O: readonly (readonly P2[])[], bands: readonly Band[]): string[] {
  let schraeg = 0;
  let ausklinkung = 0;
  let flaeche_mm2 = 0;
  const pb = bands.filter((b) => b.art === "platte" && b.abschnitte.length);
  for (const b of pb) {
    const h = b.v1 - b.v0;
    if (!(h > 2 * EPS)) continue;
    const belegt = b.abschnitte.reduce((t, q) => t + q[1] - q[0], 0) * h;
    const c = kritischeHoehen(R, O, b.v0, b.v1);
    const len = (v: number): number => freieIntervalle(R, O, v).reduce((t, i) => t + i[1] - i[0], 0);
    let frei = 0;
    for (let i = 0; i + 1 < c.length; i++) frei += ((len(c[i]! + EPS) + len(c[i + 1]! - EPS)) / 2) * (c[i + 1]! - c[i]!);
    const diff = belegt - frei;
    // Schwelle: 1 cm² je Band und mehr als 1 mm mittlere Abweichung über die Bandbreite.
    if (diff < 100 || diff / h < 1) continue;
    flaeche_mm2 += diff;
    let hatSchraege = false;
    for (const poly of [R, ...O])
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i]!;
        const q = poly[(i + 1) % poly.length]!;
        if (Math.abs(a.x - q.x) < 0.5 || Math.abs(a.y - q.y) < 0.5) continue;
        if (Math.max(a.y, q.y) > b.v0 + EPS && Math.min(a.y, q.y) < b.v1 - EPS) hatSchraege = true;
      }
    if (hatSchraege) schraeg++;
    else ausklinkung++;
  }
  const out: string[] = [];
  const m2 = (Math.round(flaeche_mm2 / 1e4) / 100).toLocaleString("de-DE");
  if (schraeg > 0)
    out.push(
      `${schraeg} Plattenreihe(n) an schräger Kante: Die Stücke sind als umschriebene Rechtecke gerechnet, der Schrägschnitt ist nicht modelliert (Stückmaß = längste Seite).`,
    );
  if (ausklinkung > 0)
    out.push(
      `${ausklinkung} Plattenreihe(n) mit Stufe oder Hindernis auf einem Teil der Reihenbreite: Die Reihe wird dort nicht geteilt, die Stücke sind auszuklinken; die Ausklinkung ist in Stückmaß und Verschnitt nicht abgezogen.`,
    );
  if (out.length > 0) out.push(`Dadurch sind die Stückrechtecke zusammen rund ${m2} m² größer als die wirklich belegte Fläche.`);
  return out;
}

const merkErsteReihe = new Map<string, number>();

/**
 * Wie `berechneSystem`; mit "Schmale Streifen vermeiden" wird die Breite der ersten Reihe so
 * gewählt, dass weder Randreihen noch Streifen an Stufen/Vorsprüngen schmaler als die
 * Mindest-Streifenbreite sind – unter den zulässigen Breiten die mit den wenigsten Platten
 * (Suche in 2-mm-Schritten). Ergebnis je Geometrie und Einstellung gemerkt.
 * Original: plan
 */
export function planeSystem(raum: SystemRaum, p: SystemParameter, grenzen: Pruefgrenzen | null = null, opt: SystemOptionen = {}): SystemErgebnis | SystemFehler {
  const lim = p.mindestStreifenbreite_mm;
  if (!(p.schmaleStreifenVermeiden && lim > 0) || !raum.punkte || raum.punkte.length < 3) return berechneSystem(raum, p, grenzen, opt);
  const key = JSON.stringify([raum.punkte.map((q) => [Math.round(q.x), Math.round(q.y)]), raum.hindernisse.map((o) => o.map((q) => [Math.round(q.x), Math.round(q.y)])), p]);
  const W = p.plattenbreite_mm;
  const at = (x: number): SystemParameter => ({ ...p, randreihenGleich: false, ersteReihe_mm: x });
  let f = merkErsteReihe.get(key);
  if (f == null) {
    if (opt.schnell) return berechneSystem(raum, p, grenzen, opt);
    const cand: { x: number; m: number; n: number }[] = [];
    for (let x = Math.min(W, Math.max(lim, 60)); x <= W + EPS; x += 2) {
      const r = berechneSystem(raum, at(x), grenzen, { schnell: true });
      if (!r.ok) break;
      cand.push({ x, m: r.letzteArt === "platte" ? r.schmalster.m : 0, n: r.plattenAnzahl });
    }
    if (!cand.length) return berechneSystem(raum, p, grenzen, opt);
    const ok = cand.filter((c) => c.m >= lim - EPS);
    if (ok.length) {
      ok.sort((a, b) => a.n - b.n || b.m - a.m);
      let best: { x: number; n: number; m: number } | null = null;
      for (const c of ok.slice(0, 3)) {
        const r = berechneSystem(raum, at(c.x), grenzen);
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

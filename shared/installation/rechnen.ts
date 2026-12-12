/**
 * Rechnen für die Installation: Leitungslängen, Rohrverlauf und Rohrlänge eines
 * Fußbodenheizkreises, Zuordnung von Punkten zu Räumen.
 *
 * Eingaben in cm (Modell), Ergebnisse in m bzw. m².
 *
 * Mäander – Verfahren und Grenzen:
 * - Die Bahnen laufen gerade in Richtung `winkel_grad`, im Verlegeabstand
 *   nebeneinander. Die erste und letzte Bahn halten den Randabstand zur Hülle der
 *   Fläche; ein Rest wird gleichmäßig auf beide Seiten verteilt.
 * - Jede Bahn reicht so weit, wie alle ihre Punkte mindestens den Randabstand zu
 *   JEDER Kante haben (gilt auch für schräge Kanten und einspringende Ecken).
 * - Benachbarte Bahnen werden an den Enden GERADE verbunden (kein Bogen). Die
 *   Länge der Wendebögen ist damit nur genähert.
 * - Der Rohrverlauf folgt schrägen Rändern nicht zusätzlich; an schrägen Rändern
 *   sind die Verbindungen schräge Strecken.
 * - Ist eine gerade Verbindung nicht innerhalb der Fläche möglich oder zerfällt die
 *   Fläche quer zur Bahnrichtung in mehrere Bereiche (z. B. U-Form), entstehen
 *   mehrere Teilstücke. Ihre Verbindung wird als Luftlinie mitgerechnet und als
 *   Hinweis gemeldet – dann ist die Länge eine Untergrenze. Abhilfe: Winkel ändern
 *   oder die Fläche in mehrere Heizkreise teilen.
 * - Vieleck muss einfach sein (keine Überschneidungen), Löcher gibt es nicht.
 *
 * Schnecke (bifilare Spirale) – Verfahren und Grenzen:
 * - Grundlage sind Ringe: die Fläche wird um Randabstand + m · Verlegeabstand nach
 *   innen versetzt (m = 0, 1, 2, …). Ring 0 hält genau den Randabstand; ein Rest wird
 *   NICHT verteilt, er bleibt in der Mitte.
 * - Gelegt werden so viele Ringe M, wie die Fläche hergibt, ohne dass gegenüber
 *   liegende Rohre desselben Rings näher als der Verlegeabstand a liegen:
 *   M = ⌊(ρ + a/2) / a⌋, mit ρ = Inkreisradius der um den Randabstand verkleinerten
 *   Fläche (beim Rechteck die halbe kurze Seite).
 * - Der Vorlauf läuft auf den Ringen 0, 2, 4, … nach innen, der Rücklauf liegt auf den
 *   Ringen 1, 3, 5, … dazwischen. Ein Umlauf beginnt auf einer Startkante, folgt dem
 *   Ring und endet kurz vor dem Schließen dort, wo die Startkante des übernächsten
 *   Rings beginnt (Abstand 2a zur eigenen Startkante); so geht er ohne Sprung in den
 *   nächsten Umlauf über.
 * - Umkehr in der Mitte: Die beiden innersten Umläufe enden auf derselben Geraden
 *   (Startkante im Abstand M · a) und werden dort GERADE verbunden. Das ist eine
 *   Näherung: kein Bogen, kein Biegeradius.
 * - Ecken sind scharfe Knicke (kein Biegeradius).
 * - In der Mitte kann ein Streifen frei bleiben: die innersten Rohre liegen zwischen
 *   a und knapp 3a auseinander. Das wird ab 2a als Hinweis gemeldet.
 * - Startkante: mit Anschluss die Kante, deren Anfangsecke dem Anschluss am nächsten
 *   liegt; sonst die Kante, die im innersten Ring am längsten ist. `winkel_grad` hat
 *   keine Wirkung.
 * - Nur für Flächen ohne einspringende Ecken (konvex, z. B. Rechteck, Trapez). Für
 *   andere Flächen wird nichts gerechnet und das gemeldet.
 * - Mindestens zwei Ringe (einer für den Vorlauf, einer für den Rücklauf); sonst wird
 *   nichts gerechnet.
 */

import type { Punkt } from "./geo.ts";
import { abstand, abstandZumRand, drehe, flaeche, linienzugLaenge, punktInVieleck, runde, versetzeLinienzug } from "./geo.ts";
import { artVon } from "./katalog.ts";
import type { HeizkreisMuster, InstHeizkreisData, InstLeitungData, InstPunktData, RaumFlaeche } from "./model.ts";

/* ---------- Leitungen ---------- */

/*
 * Höhen einer Leitung (`InstLeitungData.hoehen_cm`) – Verfahren und Grenzen:
 * - Jeder Stützpunkt kann eine Höhe über dem Boden des Geschosses tragen. Ein Abschnitt
 *   mit Höhe an beiden Enden ist eine gerade Strecke im Raum: Länge = √(Plan² + Δh²).
 *   Zwei Punkte an derselben Stelle mit verschiedener Höhe sind ein senkrechtes Stück.
 * - Fehlt an einem Ende die Höhe, zählt der Abschnitt nur mit seiner Länge im Plan
 *   (wie vor den Höhen) und es gibt einen Hinweis, sobald irgendein Punkt eine Höhe hat.
 * - Anschluss an Symbole: Endet die Leitung (erster oder letzter Punkt) an einem Symbol
 *   desselben Geschosses und Gewerks (Abstand im Plan ≤ ANSCHLUSS_TOL_CM) und haben
 *   Endpunkt und Symbol eine Höhe, wird die senkrechte Strecke dazwischen gerechnet.
 *   Ohne Höhe am Endpunkt wird nichts ergänzt (alte Leitungen rechnen unverändert).
 * - `senkrecht_cm` bleibt als freier Zusatz und kommt obendrauf.
 * - `senkrecht_m` in `LeitungLaenge` ist die Summe aus Mehrlänge durch Höhen,
 *   Anschlüssen und Zusatz; `waagrecht_m` bleibt die Länge im Plan.
 * - Prüfhinweis „frei im Raum“: Abschnitt über dem Boden und unter der Decke, der im
 *   Plan nicht in einem Wandkörper liegt. Als Decke gilt die Geschosshöhe (Näherung:
 *   abgehängte Decken, eigene Raumhöhen und Dachschrägen werden nicht berücksichtigt).
 */

/** Höchster Abstand im Plan zwischen Leitungsende und Symbol für den automatischen Anschluss. */
export const ANSCHLUSS_TOL_CM = 2;
/** Spielraum, in dem eine Höhe als „auf dem Boden“ bzw. „an der Decke“ gilt. */
export const HOEHE_TOL_CM = 1;

/** Höhe am Stützpunkt i; null = keine. */
export function hoeheBei(l: Pick<InstLeitungData, "hoehen_cm">, i: number): number | null {
  const h = l.hoehen_cm?.[i];
  return typeof h === "number" && Number.isFinite(h) ? h : null;
}

/** Höhen in der Länge von `punkte` (fehlende als null). */
export function hoehenListe(l: Pick<InstLeitungData, "punkte" | "hoehen_cm">): (number | null)[] {
  return l.punkte.map((_, i) => hoeheBei(l, i));
}

export interface LeitungsAbschnitt {
  /** Index des Anfangspunkts; der Abschnitt reicht bis index + 1. */
  index: number;
  a: Punkt;
  b: Punkt;
  ha: number | null;
  hb: number | null;
  /** Länge im Plan (cm). */
  plan_cm: number;
  /** Länge im Raum (cm); ohne Höhe an einem Ende gleich der Länge im Plan. */
  raum_cm: number;
}

export function leitungsAbschnitte(l: Pick<InstLeitungData, "punkte" | "hoehen_cm">): LeitungsAbschnitt[] {
  const aus: LeitungsAbschnitt[] = [];
  for (let i = 1; i < l.punkte.length; i++) {
    const a = l.punkte[i - 1]!;
    const b = l.punkte[i]!;
    const ha = hoeheBei(l, i - 1);
    const hb = hoeheBei(l, i);
    const plan = abstand(a, b);
    const raum = ha != null && hb != null ? Math.hypot(plan, hb - ha) : plan;
    aus.push({ index: i - 1, a, b, ha, hb, plan_cm: plan, raum_cm: raum });
  }
  return aus;
}

/** Ein Symbol, so weit es für den Anschluss gebraucht wird (passt auf InstPunktData). */
export interface AnschlussSymbol {
  id: string;
  data: Pick<InstPunktData, "geschossId" | "gewerk" | "x" | "y" | "hoehe_cm">;
}

export interface LeitungsAnschluss {
  ende: "anfang" | "ende";
  symbolId: string;
  /** Lage des Leitungsendes im Plan. */
  punkt: Punkt;
  von_cm: number;
  bis_cm: number;
  laenge_cm: number;
}

/** Senkrechte Strecken von den Leitungsenden zu Symbolen (siehe oben). */
export function leitungsAnschluesse(
  l: Pick<InstLeitungData, "geschossId" | "gewerk" | "punkte" | "hoehen_cm">,
  symbole: readonly AnschlussSymbol[],
): LeitungsAnschluss[] {
  const aus: LeitungsAnschluss[] = [];
  const n = l.punkte.length;
  if (n < 2) return aus;
  const enden: [LeitungsAnschluss["ende"], number][] = [
    ["anfang", 0],
    ["ende", n - 1],
  ];
  for (const [ende, i] of enden) {
    const p = l.punkte[i]!;
    const h = hoeheBei(l, i);
    if (h == null) continue;
    let best: AnschlussSymbol | null = null;
    let bestAbstand = Infinity;
    for (const s of symbole) {
      if (s.data.geschossId !== l.geschossId || s.data.gewerk !== l.gewerk) continue;
      const hs = s.data.hoehe_cm;
      if (typeof hs !== "number" || !Number.isFinite(hs)) continue;
      const d = abstand(p, s.data);
      if (d <= ANSCHLUSS_TOL_CM && d < bestAbstand) {
        best = s;
        bestAbstand = d;
      }
    }
    const hs = best?.data.hoehe_cm;
    if (!best || typeof hs !== "number" || Math.abs(hs - h) < EPS_CM) continue;
    aus.push({ ende, symbolId: best.id, punkt: p, von_cm: h, bis_cm: hs, laenge_cm: Math.abs(hs - h) });
  }
  return aus;
}

const EPS_CM = 1e-6;

export interface LeitungLaenge {
  /** Länge im Plan. */
  waagrecht_m: number;
  /** Senkrechter Anteil: Mehrlänge durch Höhen + Anschlüsse an Symbole + freier Zusatz. */
  senkrecht_m: number;
  /** Davon Mehrlänge durch die Höhen der Stützpunkte (bei senkrechten Stücken der Höhenunterschied). */
  hoehe_m?: number;
  /** Davon senkrechte Anschlüsse an Symbole. */
  anschluss_m?: number;
  /** Davon der frei eingetragene Zusatz `senkrecht_cm`. */
  zusatz_m?: number;
  /** Zuschlag auf waagrecht + senkrecht; 0, wenn keiner eingetragen ist. */
  zuschlag_m: number;
  gesamt_m: number;
}

/** Länge eines Linienzugs im Plan in m. */
export function linienzugLaengeM(punkte: readonly Punkt[]): number {
  return linienzugLaenge(punkte) / 100;
}

/**
 * Setzt eine Leitungslänge zusammen: waagrecht + senkrecht, darauf der Zuschlag –
 * nur wenn einer eingetragen ist.
 */
export function laengeZusammensetzen(waagrecht_cm: number, senkrecht_cm: number | null | undefined, zuschlag_prozent: number | null | undefined): LeitungLaenge {
  const w = waagrecht_cm / 100;
  const s = Math.max(0, senkrecht_cm ?? 0) / 100;
  const z = zuschlag_prozent == null ? 0 : ((w + s) * zuschlag_prozent) / 100;
  return { waagrecht_m: w, senkrecht_m: s, zuschlag_m: z, gesamt_m: w + s + z };
}

/**
 * Länge einer Leitung in m. Ohne `symbole` werden keine Anschlüsse gerechnet; ohne
 * Höhen ist das Ergebnis dasselbe wie vor den Höhen (Plan + Zusatz + Zuschlag).
 * `rohr`: Weg eines Rohrs eines Rohrpaars (`leitungsRohre`) statt des Linienzugs; die
 * Anschlüsse an Symbole werden weiter am Linienzug (Achse) gesucht.
 */
export function leitungLaenge(
  l: Pick<InstLeitungData, "punkte" | "hoehen_cm" | "senkrecht_cm" | "zuschlag_prozent"> & Partial<Pick<InstLeitungData, "geschossId" | "gewerk">>,
  symbole: readonly AnschlussSymbol[] = [],
  rohr?: readonly Punkt[],
): LeitungLaenge {
  let plan = 0;
  let hoehe = 0;
  for (const s of leitungsAbschnitte(rohr ? { ...l, punkte: [...rohr] } : l)) {
    plan += s.plan_cm;
    hoehe += s.raum_cm - s.plan_cm;
  }
  const anschluss =
    l.geschossId != null && l.gewerk != null
      ? leitungsAnschluesse({ ...l, geschossId: l.geschossId, gewerk: l.gewerk }, symbole).reduce((s, a) => s + a.laenge_cm, 0)
      : 0;
  const zusatz = Math.max(0, l.senkrecht_cm ?? 0);
  return {
    ...laengeZusammensetzen(plan, hoehe + anschluss + zusatz, l.zuschlag_prozent),
    hoehe_m: hoehe / 100,
    anschluss_m: anschluss / 100,
    zusatz_m: zusatz / 100,
  };
}

/* ---------- Rohrpaar: Vorlauf und Rücklauf ---------- */

/*
 * Rohrpaar (Katalog `paar`, z. B. FBH-Zuleitung) – Verfahren und Grenzen:
 * - Der gezeichnete Linienzug ist die Mitte zwischen beiden Rohren. Vorlauf und Rücklauf
 *   liegen je um den halben Achsabstand parallel versetzt daneben (geo.ts,
 *   `versetzeLinienzug`, mit Gehrung an Knicken); Höhen je Stützpunkt gelten für beide.
 * - Der Vorlauf liegt rechts der Zeichenrichtung (am Bildschirm), mit „getauscht“ links.
 * - Ohne Achsabstand liegen beide Rohre auf dem Linienzug; gezählt werden trotzdem zwei.
 * - Länge: jedes Rohr mit seinem eigenen versetzten Weg (an Knicken innen kürzer, außen
 *   länger), dazu Anschlüsse an Symbole (an der Achse gesucht), `senkrecht_cm` und
 *   Zuschlag je Rohr.
 */

export type RohrRolle = "vorlauf" | "ruecklauf";

export const ROHR_ROLLE_NAME: Readonly<Record<RohrRolle, string>> = { vorlauf: "Vorlauf", ruecklauf: "Rücklauf" };
export const ROHR_ROLLE_KURZ: Readonly<Record<RohrRolle, string>> = { vorlauf: "VL", ruecklauf: "RL" };

export interface Rohrweg {
  /** null = einzelne Leitung (kein Paar). */
  rolle: RohrRolle | null;
  punkte: Punkt[];
}

/** Gültiger Achsabstand oder null. */
export function paarAbstand(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

/** Vorlauf und Rücklauf um einen Linienzug (siehe oben). */
export function rohrPaar(punkte: readonly Punkt[], abstand_cm: number | null | undefined, getauscht?: boolean | null): { vorlauf: Punkt[]; ruecklauf: Punkt[] } {
  const a = paarAbstand(abstand_cm) ?? 0;
  const seite = getauscht ? -1 : 1;
  return { vorlauf: versetzeLinienzug(punkte, (seite * a) / 2), ruecklauf: versetzeLinienzug(punkte, (-seite * a) / 2) };
}

/** true, wenn die Art der Leitung ein Rohrpaar ist. */
export function istPaarLeitung(l: Pick<InstLeitungData, "art">): boolean {
  return artVon(l.art)?.paar === true;
}

/** Die Rohre einer Leitung: bei einem Paar Vorlauf und Rücklauf, sonst der Linienzug selbst. */
export function leitungsRohre(l: Pick<InstLeitungData, "art" | "punkte" | "paar_abstand_cm" | "paar_getauscht">): Rohrweg[] {
  if (!istPaarLeitung(l)) return [{ rolle: null, punkte: l.punkte.map((p) => ({ x: p.x, y: p.y })) }];
  const p = rohrPaar(l.punkte, l.paar_abstand_cm, l.paar_getauscht);
  return [
    { rolle: "vorlauf", punkte: p.vorlauf },
    { rolle: "ruecklauf", punkte: p.ruecklauf },
  ];
}

export type PaarPruefung = { art: "abstand_fehlt" } | { art: "ueberlappt"; abstand_cm: number; breite_cm: number } | null;

/**
 * Prüfung eines Rohrpaars: Abstand fehlt, oder der Achsabstand ist kleiner als die
 * Außenbreite eines Rohrs (mit Dämmung) – dann überlappen die Rohre. Ohne Breite
 * (kein Leitungsmaß) wird nur der fehlende Abstand gemeldet.
 */
export function pruefeRohrPaar(abstand_cm: number | null | undefined, breite_cm: number | null | undefined): PaarPruefung {
  const a = paarAbstand(abstand_cm);
  if (a == null) return { art: "abstand_fehlt" };
  if (typeof breite_cm === "number" && breite_cm > 0 && a < breite_cm - EPS_CM) return { art: "ueberlappt", abstand_cm: a, breite_cm };
  return null;
}

/**
 * Zuleitung eines Heizkreises als Linienzüge für die Darstellung: gezeichneter Weg (mit
 * Achsabstand als Vorlauf und Rücklauf daneben), sonst gerade vom Anschluss zum Anfang
 * des Rohrverlaufs und vom Ende zurück. `teile` = Rohrverlauf im Feld.
 */
export function heizkreisZuleitungen(
  d: Pick<InstHeizkreisData, "zuleitung" | "anschluss" | "zuleitung_abstand_cm" | "zuleitung_getauscht">,
  teile: readonly (readonly Punkt[])[],
): Rohrweg[] {
  const zl = d.zuleitung ?? [];
  if (zl.length >= 2) {
    if (paarAbstand(d.zuleitung_abstand_cm) == null) return [{ rolle: null, punkte: zl.map((p) => ({ x: p.x, y: p.y })) }];
    const p = rohrPaar(zl, d.zuleitung_abstand_cm, d.zuleitung_getauscht);
    return [
      { rolle: "vorlauf", punkte: p.vorlauf },
      { rolle: "ruecklauf", punkte: p.ruecklauf },
    ];
  }
  const aus: Rohrweg[] = [];
  if (d.anschluss) {
    const anfang = teile[0]?.[0];
    const letztes = teile[teile.length - 1];
    const ende = letztes?.[letztes.length - 1];
    if (anfang) aus.push({ rolle: "vorlauf", punkte: [{ ...d.anschluss }, { ...anfang }] });
    if (ende) aus.push({ rolle: "ruecklauf", punkte: [{ ...ende }, { ...d.anschluss }] });
  }
  return aus;
}

export interface LeitungsHinweis {
  /** Index des Stützpunkts bzw. Anfangspunkt des Abschnitts. */
  index: number;
  art: "ohne_hoehe" | "frei_im_raum" | "ueber_geschoss";
  text: string;
}

/**
 * Prüfhinweise zu den Höhen einer Leitung (siehe oben). `waende`: Wandkörper des
 * Geschosses im Plan; `geschosshoehe_cm`: null = Decke unbekannt, dann kein Hinweis
 * „frei im Raum“ und „über dem Geschoss“.
 */
export function leitungsHinweise(
  l: Pick<InstLeitungData, "punkte" | "hoehen_cm">,
  umgebung: { waende: readonly (readonly Punkt[])[]; geschosshoehe_cm: number | null },
): LeitungsHinweis[] {
  const aus: LeitungsHinweis[] = [];
  const hoehen = hoehenListe(l);
  const mitHoehe = hoehen.filter((h) => h != null).length;
  if (mitHoehe > 0 && mitHoehe < hoehen.length) {
    hoehen.forEach((h, i) => {
      if (h == null) aus.push({ index: i, art: "ohne_hoehe", text: `Punkt ${i + 1} hat keine Höhe; die Abschnitte daran zählen nur mit ihrer Länge im Plan.` });
    });
  }
  const decke = umgebung.geschosshoehe_cm;
  if (decke == null) return aus;
  hoehen.forEach((h, i) => {
    if (h != null && h > decke + HOEHE_TOL_CM) aus.push({ index: i, art: "ueber_geschoss", text: `Punkt ${i + 1} liegt mit ${h} cm über der Geschosshöhe (${decke} cm).` });
  });
  const inWand = (p: Punkt): boolean => umgebung.waende.some((w) => punktInVieleck(p, w, 0.5));
  for (const s of leitungsAbschnitte(l)) {
    if (s.ha == null || s.hb == null) continue;
    const amBoden = s.ha <= HOEHE_TOL_CM && s.hb <= HOEHE_TOL_CM;
    const anDecke = s.ha >= decke - HOEHE_TOL_CM && s.hb >= decke - HOEHE_TOL_CM;
    if (amBoden || anDecke) continue;
    const mitte = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
    if (inWand(s.a) && inWand(s.b) && inWand(mitte)) continue;
    const was = s.plan_cm < 0.5 ? `Senkrechtes Stück an Punkt ${s.index + 1}` : `Abschnitt ${s.index + 1}–${s.index + 2}`;
    aus.push({ index: s.index, art: "frei_im_raum", text: `${was} liegt über dem Boden und unter der Decke, aber nicht in einer Wand.` });
  }
  return aus;
}

/* ---------- Räume ---------- */

/** Erster Raum der Liste, in dem der Punkt liegt (Rand zählt mit); sonst null. */
export function raumVonPunkt(p: Punkt, raeume: readonly RaumFlaeche[], geschossId?: string): RaumFlaeche | null {
  for (const r of raeume) {
    if (geschossId !== undefined && r.geschossId !== undefined && r.geschossId !== geschossId) continue;
    if (punktInVieleck(p, r.punkte)) return r;
  }
  return null;
}

/** Wie raumVonPunkt, liefert nur den Schlüssel. */
export function raumKeyVonPunkt(p: Punkt, raeume: readonly RaumFlaeche[], geschossId?: string): string | null {
  return raumVonPunkt(p, raeume, geschossId)?.key ?? null;
}

/* ---------- Mäander ---------- */

type Intervall = [number, number];

/** Lösungsmenge von lo ≤ p·x + q ≤ hi als Intervall; null = leer. */
function linIntervall(p: number, q: number, lo: number, hi: number): Intervall | null {
  if (Math.abs(p) < 1e-12) return q >= lo && q <= hi ? [-Infinity, Infinity] : null;
  const a = (lo - q) / p;
  const b = (hi - q) / p;
  return a <= b ? [a, b] : [b, a];
}

/** Abschnitt der Waagrechten y = c, der näher als r an der Strecke a–b liegt; null = keiner. */
function sperrIntervall(a: Punkt, b: Punkt, c: number, r: number): Intervall | null {
  let lo = Infinity;
  let hi = -Infinity;
  const nimm = (i: Intervall | null): void => {
    if (!i) return;
    lo = Math.min(lo, i[0]);
    hi = Math.max(hi, i[1]);
  };
  for (const e of [a, b]) {
    const h = r * r - (c - e.y) * (c - e.y);
    if (h >= 0) nimm([e.x - Math.sqrt(h), e.x + Math.sqrt(h)]);
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy);
  if (l > 1e-9) {
    // Fußpunkt-Parameter t und Querabstand d sind entlang der Waagrechten linear in x.
    const it = linIntervall(dx / (l * l), (-a.x * dx + (c - a.y) * dy) / (l * l), 0, 1);
    const id = linIntervall(dy / l, (-a.x * dy - (c - a.y) * dx) / l, -r, r);
    if (it && id) {
      const u: Intervall = [Math.max(it[0], id[0]), Math.min(it[1], id[1])];
      if (u[0] <= u[1]) nimm(u);
    }
  }
  return lo <= hi ? [lo, hi] : null;
}

/** Abschnitte der Waagrechten y = c innerhalb des Vielecks mit Abstand ≥ rand zu allen Kanten. */
function bahnAbschnitte(poly: readonly Punkt[], c: number, rand: number): Intervall[] {
  const xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    if (a.y <= c !== b.y <= c) xs.push(a.x + ((c - a.y) * (b.x - a.x)) / (b.y - a.y));
  }
  xs.sort((p, q) => p - q);
  let frei: Intervall[] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) frei.push([xs[i]!, xs[i + 1]!]);
  const r = rand - 1e-7;
  if (r > 0) {
    for (let i = 0; i < poly.length; i++) {
      const s = sperrIntervall(poly[i]!, poly[(i + 1) % poly.length]!, c, r);
      if (!s) continue;
      const neu: Intervall[] = [];
      for (const f of frei) {
        if (s[1] <= f[0] || s[0] >= f[1]) neu.push(f);
        else {
          if (s[0] > f[0]) neu.push([f[0], s[0]]);
          if (s[1] < f[1]) neu.push([s[1], f[1]]);
        }
      }
      frei = neu;
    }
  }
  return frei.filter((f) => f[1] - f[0] > 1e-6);
}

interface Bahn {
  y: number;
  x0: number;
  x1: number;
}

/** Liegt die gerade Verbindung p–q in der Fläche und nicht näher als der halbe Randabstand am Rand? */
function verbindungFrei(p: Punkt, q: Punkt, poly: readonly Punkt[], rand: number): boolean {
  const n = Math.max(4, Math.ceil(abstand(p, q) / 5));
  for (let i = 1; i < n; i++) {
    const m = { x: p.x + ((q.x - p.x) * i) / n, y: p.y + ((q.y - p.y) * i) / n };
    if (!punktInVieleck(m, poly, 1e-4)) return false;
    if (rand > 0 && abstandZumRand(m, poly) < rand / 2 - 1e-4) return false;
  }
  return true;
}

/** Hängt die Bahnen eines Bereichs abwechselnd aneinander; trennt, wo die Verbindung nicht frei ist. */
function bereichVerlegen(bahnen: readonly Bahn[], poly: readonly Punkt[], rand: number, startLinks: boolean): { teile: Punkt[][]; wenden: number } {
  const teile: Punkt[][] = [];
  let akt: Punkt[] = [];
  let wenden = 0;
  bahnen.forEach((b, i) => {
    const nachRechts = (i % 2 === 0) === startLinks;
    const a = { x: nachRechts ? b.x0 : b.x1, y: b.y };
    const e = { x: nachRechts ? b.x1 : b.x0, y: b.y };
    const letzter = akt[akt.length - 1];
    if (letzter) {
      if (verbindungFrei(letzter, a, poly, rand)) wenden += abstand(letzter, a);
      else {
        teile.push(akt);
        akt = [];
      }
    }
    akt.push(a, e);
  });
  if (akt.length) teile.push(akt);
  return { teile, wenden };
}

export interface MaeanderErgebnis {
  /** Rohrverlauf als ein oder mehrere Linienzüge (Geschoss-Koordinaten, cm). */
  teile: Punkt[][];
  /** Anzahl der geraden Bahnen. */
  bahnen: number;
  /** Länge aller Teilstücke in cm (ohne Verbindung zwischen Teilstücken). */
  laenge_cm: number;
  /** Luftlinien zwischen aufeinander folgenden Teilstücken in cm; 0 bei einem Teilstück. */
  verbindungen_cm: number;
}

/**
 * Erzeugt den Rohrverlauf als Mäander über ein Vieleck. Grenzen siehe Kopf der Datei.
 * Liefert `teile: []`, wenn keine Bahn in die Fläche passt.
 */
export function maeander(vieleck: readonly Punkt[], verlegeabstand_cm: number, randabstand_cm: number, winkel_grad: number): MaeanderErgebnis {
  const leer: MaeanderErgebnis = { teile: [], bahnen: 0, laenge_cm: 0, verbindungen_cm: 0 };
  if (vieleck.length < 3 || !(verlegeabstand_cm > 0) || !(randabstand_cm >= 0)) return leer;
  // In ein Hilfssystem drehen, in dem die Bahnen waagrecht liegen.
  const poly = vieleck.map((p) => drehe(p, -winkel_grad));
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const nutz = maxY - minY - 2 * randabstand_cm;
  if (nutz < -1e-9) return leer;
  const n = Math.floor(Math.max(0, nutz) / verlegeabstand_cm + 1e-9) + 1;
  const start = minY + randabstand_cm + (Math.max(0, nutz) - (n - 1) * verlegeabstand_cm) / 2;

  // Bahnen je Zeile bestimmen und zu Bereichen ordnen (eine Bahn je Zeile und Bereich).
  const bereiche: { bahnen: Bahn[]; zeile: number }[] = [];
  let anzahl = 0;
  for (let z = 0; z < n; z++) {
    const y = Math.min(maxY - 1e-7, Math.max(minY + 1e-7, start + z * verlegeabstand_cm));
    const abschnitte = bahnAbschnitte(poly, y, randabstand_cm);
    const offen = bereiche.filter((b) => b.zeile === z - 1);
    const ueberlappt = (b: Bahn, i: Intervall): boolean => i[0] < b.x1 && i[1] > b.x0;
    for (const i of abschnitte) {
      anzahl++;
      const bahn: Bahn = { y, x0: i[0], x1: i[1] };
      const vor = offen.filter((b) => ueberlappt(b.bahnen[b.bahnen.length - 1]!, i));
      const einzig = vor.length === 1 ? vor[0]! : null;
      if (einzig && abschnitte.filter((j) => ueberlappt(einzig.bahnen[einzig.bahnen.length - 1]!, j)).length === 1) {
        einzig.bahnen.push(bahn);
        einzig.zeile = z;
      } else bereiche.push({ bahnen: [bahn], zeile: z });
    }
  }

  const teile: Punkt[][] = [];
  let laenge = 0;
  for (const b of bereiche) {
    // Beide Laufrichtungen probieren: weniger Trennstellen gewinnt, dann kürzere Wenden.
    const l = bereichVerlegen(b.bahnen, poly, randabstand_cm, true);
    const r = bereichVerlegen(b.bahnen, poly, randabstand_cm, false);
    const besser = r.teile.length < l.teile.length || (r.teile.length === l.teile.length && r.wenden < l.wenden - 1e-9) ? r : l;
    teile.push(...besser.teile);
  }
  let verbindungen = 0;
  for (let i = 0; i < teile.length; i++) {
    laenge += linienzugLaenge(teile[i]!);
    if (i > 0) {
      const vor = teile[i - 1]!;
      verbindungen += abstand(vor[vor.length - 1]!, teile[i]![0]!);
    }
  }
  return {
    teile: teile.map((t) =>
      t.map((p) => {
        const q = drehe(p, winkel_grad);
        return { x: runde(q.x), y: runde(q.y) };
      }),
    ),
    bahnen: anzahl,
    laenge_cm: laenge,
    verbindungen_cm: verbindungen,
  };
}

/* ---------- Schnecke ---------- */

/** Kante eines konvexen Vielecks als Gerade: Abstand nach innen = n·p − c. */
interface Kante {
  nx: number;
  ny: number;
  c: number;
}

/** Ecke eines Rings; `kante` = Nummer der Kante, die an dieser Ecke beginnt. */
interface RingEcke {
  p: Punkt;
  kante: number;
}

/**
 * Bereinigt ein Vieleck (doppelte Punkte und Punkte auf gerader Linie entfallen) und
 * prüft, ob es konvex ist. null = nicht konvex oder entartet.
 */
function konvexesVieleck(vieleck: readonly Punkt[]): { poly: Punkt[]; kanten: Kante[] } | null {
  let poly: Punkt[] = [];
  for (const p of vieleck) {
    const v = poly[poly.length - 1];
    if (!v || abstand(v, p) > 1e-7) poly.push({ x: p.x, y: p.y });
  }
  if (poly.length > 1 && abstand(poly[0]!, poly[poly.length - 1]!) <= 1e-7) poly.pop();
  // Punkte auf gerader Linie entfernen (wiederholt, bis nichts mehr entfällt).
  for (let geaendert = true; geaendert && poly.length >= 3; ) {
    geaendert = false;
    const neu: Punkt[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[(i + poly.length - 1) % poly.length]!;
      const b = poly[i]!;
      const c = poly[(i + 1) % poly.length]!;
      const kreuz = ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) / (abstand(a, b) * abstand(b, c));
      const zurueck = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0;
      if (Math.abs(kreuz) < 1e-9 && !zurueck) geaendert = true;
      else neu.push(b);
    }
    poly = neu;
  }
  if (poly.length < 3) return null;
  let s2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    s2 += a.x * b.y - b.x * a.y;
  }
  if (Math.abs(s2) < 1e-9) return null;
  const sinn = s2 > 0 ? 1 : -1;
  const kanten: Kante[] = [];
  let drehung = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const c = poly[(i + 2) % poly.length]!;
    const l = abstand(a, b);
    const tx = (b.x - a.x) / l;
    const ty = (b.y - a.y) / l;
    const l2 = abstand(b, c);
    const ux = (c.x - b.x) / l2;
    const uy = (c.y - b.y) / l2;
    const kreuz = (tx * uy - ty * ux) * sinn;
    // Jede Ecke muss zur selben Seite abbiegen; in Summe genau eine volle Drehung
    // (schließt Sternfiguren mit Überschneidungen aus).
    if (kreuz <= 0) return null;
    drehung += Math.atan2(kreuz, tx * ux + ty * uy);
    const nx = -ty * sinn;
    const ny = tx * sinn;
    kanten.push({ nx, ny, c: nx * a.x + ny * a.y });
  }
  if (Math.abs(drehung - 2 * Math.PI) > 1e-6) return null;
  return { poly, kanten };
}

/**
 * Ring = Vieleck, um d nach innen versetzt (Schnitt der verschobenen Halbebenen).
 * Jede Ecke trägt die Nummer der Kante, die dort beginnt; Kanten, die beim Versetzen
 * verschwinden, fehlen. Leere Liste = der Ring existiert nicht mehr.
 */
function ringVersetzt(poly: readonly Punkt[], kanten: readonly Kante[], d: number): RingEcke[] {
  let ring: RingEcke[] = poly.map((p, i) => ({ p, kante: i }));
  for (let i = 0; i < kanten.length && ring.length; i++) {
    const k = kanten[i]!;
    const f = (p: Punkt): number => k.nx * p.x + k.ny * p.y - k.c - d;
    const neu: RingEcke[] = [];
    for (let j = 0; j < ring.length; j++) {
      const a = ring[j]!;
      const b = ring[(j + 1) % ring.length]!;
      const fa = f(a.p);
      const fb = f(b.p);
      const aIn = fa >= -1e-9;
      const bIn = fb >= -1e-9;
      if (aIn) neu.push(a);
      if (aIn !== bIn) {
        const t = fa / (fa - fb);
        const x = { x: a.p.x + (b.p.x - a.p.x) * t, y: a.p.y + (b.p.y - a.p.y) * t };
        // Beim Verlassen beginnt am Schnittpunkt die neue Kante i, beim Eintreten geht die alte weiter.
        neu.push({ p: x, kante: aIn ? i : a.kante });
      }
    }
    ring = neu;
  }
  // Kanten ohne Länge entfernen.
  ring = ring.filter((e, j) => abstand(e.p, ring[(j + 1) % ring.length]!.p) > 1e-7);
  return ring.length >= 3 ? ring : [];
}

export type SchneckeGrund = "nicht_konvex" | "zu_klein";

export interface SchneckeOk {
  ok: true;
  /** Rohrverlauf als EIN Linienzug: Vorlauf von außen nach innen, Umkehr, Rücklauf nach außen (cm). */
  linie: Punkt[];
  /** Anzahl der Punkte, die zum Vorlauf gehören (der Rest ist Rücklauf). */
  vorlaufPunkte: number;
  /** Anzahl der Ringe M (Vorlauf und Rücklauf zusammen). */
  umlaeufe: number;
  /** Länge des Linienzugs in cm, einschließlich der geraden Umkehr. */
  laenge_cm: number;
  /** Abstand der innersten gegenüber liegenden Rohre in cm (zwischen a und knapp 3a). */
  mitte_cm: number;
}

export type SchneckeErgebnis = SchneckeOk | { ok: false; grund: SchneckeGrund };

/**
 * Erzeugt den Rohrverlauf als Schnecke (bifilare Spirale) über ein konvexes Vieleck.
 * Verfahren, Näherungen und Grenzen siehe Kopf der Datei.
 * `start`: bevorzugte Lage des Rohranfangs (z. B. der Anschluss am Verteiler).
 */
export function schnecke(vieleck: readonly Punkt[], verlegeabstand_cm: number, randabstand_cm: number, start?: Punkt | null): SchneckeErgebnis {
  const a = verlegeabstand_cm;
  const zuKlein: SchneckeErgebnis = { ok: false, grund: "zu_klein" };
  if (!(a > 0) || !(randabstand_cm >= 0)) return zuKlein;
  const k = konvexesVieleck(vieleck);
  if (!k) return { ok: false, grund: "nicht_konvex" };
  const { poly, kanten } = k;
  const ring = (d: number): RingEcke[] => ringVersetzt(poly, kanten, d);

  // Inkreisradius der um den Randabstand verkleinerten Fläche: größter Versatz, bei dem
  // noch ein Ring übrig ist (Intervallhalbierung).
  if (!ring(randabstand_cm).length) return zuKlein;
  let lo = randabstand_cm;
  let hi = randabstand_cm + Math.max(...poly.map((p) => p.x)) - Math.min(...poly.map((p) => p.x)) + Math.max(...poly.map((p) => p.y)) - Math.min(...poly.map((p) => p.y));
  for (let i = 0; i < 80; i++) {
    const m = (lo + hi) / 2;
    if (ring(m).length) lo = m;
    else hi = m;
  }
  const rho = lo - randabstand_cm;
  // Ring m ist nutzbar, wenn seine gegenüber liegenden Rohre mindestens a auseinander
  // liegen: 2·(ρ − m·a) ≥ a  ⇔  m ≤ (ρ − a/2)/a. Anzahl M = ⌊(ρ + a/2)/a⌋.
  const anzahl = Math.floor((rho + a / 2) / a + 1e-6);
  if (anzahl < 2) return zuKlein;

  const ringe: RingEcke[][] = [];
  for (let m = 0; m < anzahl; m++) ringe.push(ring(randabstand_cm + m * a));
  const innen = ringe[anzahl - 1]!;
  if (!innen.length) return zuKlein;

  // Startkante: muss im innersten Ring noch vorhanden sein (dann auch in allen äußeren).
  let s = -1;
  let guete = Infinity;
  for (let j = 0; j < innen.length; j++) {
    const e = innen[j]!;
    let g: number;
    if (start) {
      const aussen = ringe[0]!.find((r) => r.kante === e.kante);
      g = aussen ? abstand(start, aussen.p) : Infinity;
    } else g = -abstand(e.p, innen[(j + 1) % innen.length]!.p);
    if (g < guete - 1e-7 || (Math.abs(g - guete) <= 1e-7 && e.kante < s)) {
      guete = g;
      s = e.kante;
    }
  }
  const ks = kanten[s];
  if (!ks) return zuKlein;

  // Eine Spirale über die Ringe erster, erster + 2, …
  const spirale = (erster: number): Punkt[] | null => {
    const pfad: Punkt[] = [];
    for (let m = erster; m < anzahl; m += 2) {
      const r = ringe[m]!;
      const j = r.findIndex((e) => e.kante === s);
      if (j < 0) return null;
      // Am Anfang die Anfangsecke der Startkante; später schließt der Umlauf an den Schnittpunkt davor an.
      if (!pfad.length) pfad.push(r[j]!.p);
      const umlauf: Punkt[] = [];
      for (let i = 1; i <= r.length; i++) umlauf.push(r[(j + i) % r.length]!.p);
      // Kurz vor dem Schließen abschneiden: dort, wo der Umlauf zuletzt den Abstand `grenze`
      // zur eigenen Startkante hat. Übernächster Ring vorhanden: 2a; sonst bis zur
      // gemeinsamen Umkehrgeraden im Abstand M·a (a oder 2a).
      const versatz = randabstand_cm + m * a;
      const grenze = m + 2 < anzahl ? 2 * a : (anzahl - m) * a;
      const dist = (p: Punkt): number => ks.nx * p.x + ks.ny * p.y - ks.c - versatz;
      let i = umlauf.length - 1;
      while (i >= 0 && dist(umlauf[i]!) < grenze - 1e-7) i--;
      if (i < 0 || i === umlauf.length - 1) return null;
      const p = umlauf[i]!;
      const q = umlauf[i + 1]!;
      const t = Math.min(1, Math.max(0, (dist(p) - grenze) / (dist(p) - dist(q))));
      pfad.push(...umlauf.slice(0, i + 1), { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
    return pfad;
  };
  const vor = spirale(0);
  const rueck = spirale(1);
  if (!vor || !rueck) return zuKlein;

  const ohneDoppelte = (punkte: readonly Punkt[]): Punkt[] => punkte.filter((p, i) => i === 0 || abstand(p, punkte[i - 1]!) > 1e-7);
  const v = ohneDoppelte(vor);
  const linie = ohneDoppelte([...v, ...rueck.reverse()]);
  return {
    ok: true,
    linie: linie.map((p) => ({ x: runde(p.x), y: runde(p.y) })),
    vorlaufPunkte: v.length,
    umlaeufe: anzahl,
    laenge_cm: linienzugLaenge(linie),
    mitte_cm: 2 * (rho - (anzahl - 1) * a),
  };
}

/* ---------- Heizkreis ---------- */

/**
 * Einfache Überschlagsformel Rohrlänge = Fläche / Verlegeabstand, in m.
 * Reiner Vergleichswert, unabhängig vom erzeugten Rohrverlauf. null ohne Verlegeabstand.
 */
export function heizkreisUeberschlagM(vieleck: readonly Punkt[], verlegeabstand_cm: number | null | undefined): number | null {
  if (verlegeabstand_cm == null || !(verlegeabstand_cm > 0) || vieleck.length < 3) return null;
  return flaeche(vieleck) / verlegeabstand_cm / 100;
}

export type HeizkreisGrund = "kein_verlegeabstand" | "schnecke_nicht_konvex" | "flaeche_ungueltig" | "keine_bahn";

export interface HeizkreisOk {
  ok: true;
  /** Muster, nach dem gerechnet wurde. */
  muster: HeizkreisMuster;
  /** Rohrverlauf im Feld als Linienzüge (cm); in der Regel genau einer. */
  teile: Punkt[][];
  /** Mäander: Anzahl der geraden Bahnen. Schnecke: Anzahl der Umläufe (Vorlauf und Rücklauf zusammen). */
  bahnen: number;
  /** Fläche des Vielecks (belegte Fläche) in m². */
  flaeche_m2: number;
  /** Rohr im Feld. Mäander: Bahnen + Wenden + Verbindungen zwischen Teilstücken. Schnecke: Umläufe + gerade Umkehr. */
  rohr_m: number;
  /** Darin enthaltene Luftlinien zwischen Teilstücken; 0 im Normalfall. */
  verbindungen_m: number;
  /** Vom Anschluss zum Anfang des Rohrverlaufs. */
  vorlauf_m: number;
  /** Vom Ende des Rohrverlaufs zum Anschluss. */
  ruecklauf_m: number;
  /** Vorlauf + Rücklauf. */
  zuleitung_m: number;
  /** rohr_m + zuleitung_m. */
  gesamt_m: number;
  /** Vergleichswert Fläche / Verlegeabstand (ohne Zuleitung), getrennt vom gerechneten Verlauf. */
  ueberschlag_m: number;
  /** Klartext-Hinweise zu Annahmen und Grenzen dieses Ergebnisses. */
  hinweise: string[];
}

export interface HeizkreisFehlt {
  ok: false;
  grund: HeizkreisGrund;
  /** Meldung zur Anzeige. */
  meldung: string;
}

export type HeizkreisErgebnis = HeizkreisOk | HeizkreisFehlt;

type HeizkreisEingabe = Pick<InstHeizkreisData, "flaeche" | "verlegeabstand_cm" | "randabstand_cm" | "muster" | "winkel_grad" | "anschluss" | "zuleitung"> &
  Partial<Pick<InstHeizkreisData, "zuleitung_abstand_cm">>;

/**
 * Rechnet einen Heizkreis: Rohrverlauf, Rohrlänge, Fläche, Zuleitung.
 *
 * Zuleitung:
 * - `zuleitung` mit mindestens 2 Punkten: die gezeichnete Länge gilt einmal für den
 *   Vorlauf und einmal für den Rücklauf (beide Rohre liegen nebeneinander).
 * - sonst mit `anschluss`: gerade Linie vom Anschluss zum Anfang des Rohrverlaufs
 *   (Vorlauf) und vom Ende zurück zum Anschluss (Rücklauf).
 * - ohne beides: 0, mit Hinweis.
 */
export function heizkreisRechnen(k: HeizkreisEingabe): HeizkreisErgebnis {
  const a = k.verlegeabstand_cm;
  if (a == null || !(a > 0)) return { ok: false, grund: "kein_verlegeabstand", meldung: "Kein Verlegeabstand eingetragen – es wird nichts gerechnet." };
  if (k.flaeche.length < 3 || flaeche(k.flaeche) < 1e-6) return { ok: false, grund: "flaeche_ungueltig", meldung: "Die Fläche des Heizkreises ist kein gültiges Vieleck." };

  const hinweise: string[] = [];
  let rand = k.randabstand_cm;
  if (rand == null || !(rand >= 0)) {
    rand = 0;
    hinweise.push("Kein Randabstand eingetragen – gerechnet ohne Randabstand.");
  }
  let m: MaeanderErgebnis;
  if (k.muster === "schnecke") {
    const s = schnecke(k.flaeche, a, rand, k.anschluss);
    if (!s.ok) {
      return s.grund === "nicht_konvex"
        ? {
            ok: false,
            grund: "schnecke_nicht_konvex",
            meldung:
              "Das Muster Schnecke wird nur für Flächen ohne einspringende Ecken gerechnet (z. B. Rechteck) – es wird nichts gerechnet. Abhilfe: Fläche in mehrere Heizkreise teilen oder Mäander wählen.",
          }
        : {
            ok: false,
            grund: "keine_bahn",
            meldung: "Die Fläche ist mit diesem Verlege- und Randabstand zu klein für eine Schnecke (es passen keine zwei Umläufe hinein).",
          };
    }
    m = { teile: [s.linie], bahnen: s.umlaeufe, laenge_cm: s.laenge_cm, verbindungen_cm: 0 };
    hinweise.push("Schnecke: Ecken sind als scharfe Knicke gerechnet, ohne Biegeradius.");
    hinweise.push("Schnecke: Die Umkehr in der Mitte ist als gerades Stück gerechnet, nicht als Bogen.");
    if (s.mitte_cm >= 2 * a - 1e-6) {
      hinweise.push(
        `Schnecke: In der Mitte liegen die innersten Rohre etwa ${String(runde(s.mitte_cm, 1)).replace(".", ",")} cm auseinander (mindestens der doppelte Verlegeabstand). Dort ist kein Rohr gerechnet.`,
      );
    }
    hinweise.push(
      k.anschluss
        ? "Schnecke: Der Rohranfang liegt an der Ecke, die dem Anschluss am nächsten ist."
        : "Schnecke: Ohne Anschluss beginnt das Rohr an der längsten Kante; mit Anschluss an der Ecke, die ihm am nächsten liegt.",
    );
  } else {
    m = maeander(k.flaeche, a, rand, k.winkel_grad);
    if (m.teile.length > 1) {
      hinweise.push(
        `Der Rohrverlauf zerfällt in ${m.teile.length} Teilstücke. Ihre Verbindung ist als Luftlinie gerechnet, die Rohrlänge ist daher eine Untergrenze. Abhilfe: Winkel ändern oder die Fläche teilen.`,
      );
    }
    if (m.teile.length) hinweise.push("Wenden sind als gerade Strecken gerechnet, nicht als Bögen.");
  }
  const erstes = m.teile[0];
  const letztes = m.teile[m.teile.length - 1];
  if (!erstes || !letztes) return { ok: false, grund: "keine_bahn", meldung: "In die Fläche passt mit diesem Randabstand keine Bahn." };

  let vorlauf = 0;
  let ruecklauf = 0;
  if (k.zuleitung.length >= 2) {
    vorlauf = ruecklauf = linienzugLaenge(k.zuleitung);
    hinweise.push("Zuleitung: gezeichneter Weg, je einmal für Vorlauf und Rücklauf.");
    if (paarAbstand(k.zuleitung_abstand_cm) != null)
      hinweise.push("Zuleitung: Vorlauf und Rücklauf sind mit Abstand gezeichnet, gerechnet ist aber zweimal der gezeichnete Weg (Mitte) – an Knicken ist das innere Rohr kürzer, das äußere länger.");
  } else if (k.anschluss) {
    vorlauf = abstand(k.anschluss, erstes[0]!);
    ruecklauf = abstand(letztes[letztes.length - 1]!, k.anschluss);
    hinweise.push("Zuleitung: gerade Linie zwischen Anschluss und Anfang bzw. Ende des Rohrverlaufs.");
  } else hinweise.push("Kein Anschluss und keine Zuleitung – Zuleitung nicht eingerechnet.");

  const rohr = (m.laenge_cm + m.verbindungen_cm) / 100;
  const zuleitung = (vorlauf + ruecklauf) / 100;
  return {
    ok: true,
    muster: k.muster === "schnecke" ? "schnecke" : "maeander",
    teile: m.teile,
    bahnen: m.bahnen,
    flaeche_m2: flaeche(k.flaeche) / 1e4,
    rohr_m: rohr,
    verbindungen_m: m.verbindungen_cm / 100,
    vorlauf_m: vorlauf / 100,
    ruecklauf_m: ruecklauf / 100,
    zuleitung_m: zuleitung,
    gesamt_m: rohr + zuleitung,
    ueberschlag_m: flaeche(k.flaeche) / a / 100,
    hinweise,
  };
}

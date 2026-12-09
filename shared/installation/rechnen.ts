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
 * - Schnecke: noch nicht unterstützt, es wird nichts gerechnet.
 */

import type { Punkt } from "./geo.ts";
import { abstand, abstandZumRand, drehe, flaeche, linienzugLaenge, punktInVieleck, runde } from "./geo.ts";
import type { InstHeizkreisData, InstLeitungData, RaumFlaeche } from "./model.ts";

/* ---------- Leitungen ---------- */

export interface LeitungLaenge {
  /** Länge im Plan. */
  waagrecht_m: number;
  /** Zusätzliche senkrechte Länge. */
  senkrecht_m: number;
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

/** Länge einer Leitung in m. */
export function leitungLaenge(l: Pick<InstLeitungData, "punkte" | "senkrecht_cm" | "zuschlag_prozent">): LeitungLaenge {
  return laengeZusammensetzen(linienzugLaenge(l.punkte), l.senkrecht_cm, l.zuschlag_prozent);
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

/* ---------- Heizkreis ---------- */

/**
 * Einfache Überschlagsformel Rohrlänge = Fläche / Verlegeabstand, in m.
 * Reiner Vergleichswert, unabhängig vom erzeugten Rohrverlauf. null ohne Verlegeabstand.
 */
export function heizkreisUeberschlagM(vieleck: readonly Punkt[], verlegeabstand_cm: number | null | undefined): number | null {
  if (verlegeabstand_cm == null || !(verlegeabstand_cm > 0) || vieleck.length < 3) return null;
  return flaeche(vieleck) / verlegeabstand_cm / 100;
}

export type HeizkreisGrund = "kein_verlegeabstand" | "schnecke_nicht_unterstuetzt" | "flaeche_ungueltig" | "keine_bahn";

export interface HeizkreisOk {
  ok: true;
  /** Rohrverlauf im Feld als Linienzüge (cm); in der Regel genau einer. */
  teile: Punkt[][];
  /** Anzahl der geraden Bahnen. */
  bahnen: number;
  /** Fläche des Vielecks (belegte Fläche) in m². */
  flaeche_m2: number;
  /** Rohr im Feld: Bahnen + Wenden + Verbindungen zwischen Teilstücken. */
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

type HeizkreisEingabe = Pick<InstHeizkreisData, "flaeche" | "verlegeabstand_cm" | "randabstand_cm" | "muster" | "winkel_grad" | "anschluss" | "zuleitung">;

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
  if (k.muster !== "maeander") return { ok: false, grund: "schnecke_nicht_unterstuetzt", meldung: "Das Muster Schnecke wird noch nicht unterstützt – es wird nichts gerechnet." };

  const hinweise: string[] = [];
  let rand = k.randabstand_cm;
  if (rand == null || !(rand >= 0)) {
    rand = 0;
    hinweise.push("Kein Randabstand eingetragen – gerechnet ohne Randabstand.");
  }
  const m = maeander(k.flaeche, a, rand, k.winkel_grad);
  const erstes = m.teile[0];
  const letztes = m.teile[m.teile.length - 1];
  if (!erstes || !letztes) return { ok: false, grund: "keine_bahn", meldung: "In die Fläche passt mit diesem Randabstand keine Bahn." };
  if (m.teile.length > 1) {
    hinweise.push(
      `Der Rohrverlauf zerfällt in ${m.teile.length} Teilstücke. Ihre Verbindung ist als Luftlinie gerechnet, die Rohrlänge ist daher eine Untergrenze. Abhilfe: Winkel ändern oder die Fläche teilen.`,
    );
  }
  hinweise.push("Wenden sind als gerade Strecken gerechnet, nicht als Bögen.");

  let vorlauf = 0;
  let ruecklauf = 0;
  if (k.zuleitung.length >= 2) {
    vorlauf = ruecklauf = linienzugLaenge(k.zuleitung);
    hinweise.push("Zuleitung: gezeichneter Weg, je einmal für Vorlauf und Rücklauf.");
  } else if (k.anschluss) {
    vorlauf = abstand(k.anschluss, erstes[0]!);
    ruecklauf = abstand(letztes[letztes.length - 1]!, k.anschluss);
    hinweise.push("Zuleitung: gerade Linie zwischen Anschluss und Anfang bzw. Ende des Rohrverlaufs.");
  } else hinweise.push("Kein Anschluss und keine Zuleitung – Zuleitung nicht eingerechnet.");

  const rohr = (m.laenge_cm + m.verbindungen_cm) / 100;
  const zuleitung = (vorlauf + ruecklauf) / 100;
  return {
    ok: true,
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

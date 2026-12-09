/**
 * Deckenprofil: Höhe an einem Punkt im Grundriss, Zerlegung in ebene Abschnitte,
 * Dachneigung und schräge Länge.
 *
 * Längen in cm, Winkel in Grad. Der Abstand eines Punkts von der Bezugslinie ist
 * der senkrechte Abstand zur (unendlich verlängerten) Geraden durch bezug.a und
 * bezug.b, positiv auf der Raumseite.
 */

import type { Deckenprofil, ProfilPunkt } from "./model.ts";
import type { Punkt } from "./poly.ts";
import { EPS, schwerpunkt } from "./poly.ts";

/** Lage des Profils im Grundriss. */
export interface ProfilLage {
  /** Punkt auf der Bezugslinie. */
  a: Punkt;
  /** Einheitsvektor entlang der Bezugslinie (a → b). */
  u: Punkt;
  /** Einheitsvektor quer zur Bezugslinie, zeigt in den Raum (Richtung wachsender Abstände). */
  n: Punkt;
  /** 1 = Raumseite liegt in Blickrichtung a → b rechts am Bildschirm, -1 = links. */
  seite: 1 | -1;
}

/** Ein ebenes Stück des Deckenprofils. */
export interface ProfilAbschnitt {
  /**
   * Schlüssel: Index des ersten Profilpunkts des Abschnitts als Text ("0", "1" ...),
   * "vor" = vor dem ersten Profilpunkt, "nach" = hinter dem letzten.
   */
  key: string;
  /** Abstand von der Bezugslinie, an dem der Abschnitt beginnt; -Infinity = offen. */
  von_cm: number;
  /** Abstand, an dem der Abschnitt endet; Infinity = offen. */
  bis_cm: number;
  /** Höhe am Anfang bzw. Ende (bei offenem Ende die gleichbleibende Höhe). */
  hoeheVon_cm: number;
  hoeheBis_cm: number;
  /** Höhenänderung je cm Abstand (positiv = steigt mit dem Abstand). */
  steigung: number;
  /** Dachneigung gegen die Waagrechte, 0 … 90. */
  neigung_grad: number;
  /** Faktor schräge Länge / Grundriss-Länge = 1 / cos(Neigung). */
  streckung: number;
  /** Schräge Länge des ganzen Abschnitts; Infinity bei offenem Abschnitt. */
  schraegeLaenge_cm: number;
}

/**
 * Einfacher Fall "Wandhöhe an zwei gegenüberliegenden Seiten": Profil mit zwei Punkten.
 * @param bezug Bezugslinie (die erste Wand)
 * @param abstand_cm Abstand der gegenüberliegenden Wand von der Bezugslinie
 */
export function profilAusZweiHoehen(
  bezug: { a: Punkt; b: Punkt },
  abstand_cm: number,
  hoeheAnBezug_cm: number,
  hoeheGegenueber_cm: number,
): Deckenprofil {
  return {
    bezug: { a: { ...bezug.a }, b: { ...bezug.b } },
    punkte: [
      { abstand_cm: 0, hoehe_cm: hoeheAnBezug_cm },
      { abstand_cm, hoehe_cm: hoeheGegenueber_cm },
    ],
  };
}

/** Sortiert nach Abstand; bei gleichem Abstand bleibt der erste Punkt (kein senkrechter Sprung). */
export function ordneProfilpunkte(punkte: readonly ProfilPunkt[]): ProfilPunkt[] {
  const s = punkte
    .filter((p) => Number.isFinite(p.abstand_cm) && Number.isFinite(p.hoehe_cm))
    .map((p, i) => ({ p, i }))
    .sort((x, y) => x.p.abstand_cm - y.p.abstand_cm || x.i - y.i);
  const out: ProfilPunkt[] = [];
  for (const { p } of s) {
    const l = out[out.length - 1];
    if (l && p.abstand_cm - l.abstand_cm <= EPS) continue;
    out.push({ abstand_cm: p.abstand_cm, hoehe_cm: p.hoehe_cm });
  }
  return out;
}

/** Prüft ein Deckenprofil. Leere Liste = in Ordnung. Meldungen für die Oberfläche. */
export function pruefeDeckenprofil(profil: Deckenprofil): string[] {
  const f: string[] = [];
  const { a, b } = profil.bezug;
  if (Math.hypot(b.x - a.x, b.y - a.y) <= EPS) f.push("Die Bezugslinie hat keine Länge.");
  if (profil.punkte.length < 2) f.push("Das Deckenprofil braucht mindestens zwei Punkte.");
  profil.punkte.forEach((p, i) => {
    if (!Number.isFinite(p.abstand_cm) || !Number.isFinite(p.hoehe_cm)) f.push(`Punkt ${i + 1}: Wert fehlt.`);
    else if (p.hoehe_cm < 0) f.push(`Punkt ${i + 1}: Die Höhe ist negativ.`);
    const v = profil.punkte[i - 1];
    if (v && p.abstand_cm - v.abstand_cm <= EPS) {
      f.push(`Punkt ${i + 1}: Der Abstand muss größer sein als beim Punkt davor.`);
    }
  });
  const erster = profil.punkte[0];
  if (erster && Math.abs(erster.abstand_cm) > EPS) f.push("Der erste Punkt muss den Abstand 0 haben.");
  return f;
}

/** Höhe des Querschnitts bei einem Abstand; außerhalb gilt die Höhe des nächstliegenden Endpunkts. */
export function hoeheBeiAbstand(punkte: readonly ProfilPunkt[], abstand_cm: number): number {
  const p = ordneProfilpunkte(punkte);
  const erster = p[0];
  const letzter = p[p.length - 1];
  if (!erster || !letzter) return 0;
  if (abstand_cm <= erster.abstand_cm) return erster.hoehe_cm;
  if (abstand_cm >= letzter.abstand_cm) return letzter.hoehe_cm;
  for (let i = 0; i + 1 < p.length; i++) {
    const a = p[i]!;
    const b = p[i + 1]!;
    if (abstand_cm <= b.abstand_cm) {
      return a.hoehe_cm + ((b.hoehe_cm - a.hoehe_cm) * (abstand_cm - a.abstand_cm)) / (b.abstand_cm - a.abstand_cm);
    }
  }
  return letzter.hoehe_cm;
}

/**
 * Lage des Profils im Grundriss. `raumPunkte` bestimmt die Raumseite, wenn
 * `profil.seite` fehlt. null, wenn die Bezugslinie keine Länge hat.
 */
export function profilLage(profil: Deckenprofil, raumPunkte?: readonly Punkt[]): ProfilLage | null {
  const { a, b } = profil.bezug;
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(l > EPS)) return null;
  const u: Punkt = { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
  let seite: 1 | -1 = 1;
  if (profil.seite === 1 || profil.seite === -1) seite = profil.seite;
  else if (raumPunkte && raumPunkte.length > 0) {
    const s = schwerpunkt(raumPunkte);
    const d = -u.y * (s.x - a.x) + u.x * (s.y - a.y);
    if (d < -EPS) seite = -1;
  }
  return { a: { ...a }, u, n: { x: -u.y * seite, y: u.x * seite }, seite };
}

/** Abstand eines Grundriss-Punkts von der Bezugslinie, positiv auf der Raumseite. */
export function abstandVonBezug(lage: ProfilLage, p: Punkt): number {
  return (p.x - lage.a.x) * lage.n.x + (p.y - lage.a.y) * lage.n.y;
}

/**
 * Deckenhöhe an einem Punkt im Grundriss.
 * @param profil Deckenprofil oder null für eine waagrechte Decke
 * @param waagrecht_cm Höhe der waagrechten Decke (gilt bei profil = null oder unbrauchbarem Profil)
 * @param raumPunkte Raum-Vieleck, bestimmt die Raumseite der Bezugslinie, wenn `profil.seite` fehlt
 */
export function hoeheAnPunkt(
  profil: Deckenprofil | null | undefined,
  waagrecht_cm: number,
  p: Punkt,
  raumPunkte?: readonly Punkt[],
): number {
  if (!profil || ordneProfilpunkte(profil.punkte).length === 0) return waagrecht_cm;
  const lage = profilLage(profil, raumPunkte);
  if (!lage) return ordneProfilpunkte(profil.punkte)[0]!.hoehe_cm;
  return hoeheBeiAbstand(profil.punkte, abstandVonBezug(lage, p));
}

function abschnitt(key: string, von: number, bis: number, hVon: number, hBis: number): ProfilAbschnitt {
  const offen = !Number.isFinite(von) || !Number.isFinite(bis);
  const steigung = offen ? 0 : (hBis - hVon) / (bis - von);
  const streckung = Math.hypot(1, steigung);
  return {
    key,
    von_cm: von,
    bis_cm: bis,
    hoeheVon_cm: hVon,
    hoeheBis_cm: hBis,
    steigung,
    neigung_grad: (Math.atan(Math.abs(steigung)) * 180) / Math.PI,
    streckung,
    schraegeLaenge_cm: offen ? Infinity : (bis - von) * streckung,
  };
}

/**
 * Zerlegt die Decke in ebene Abschnitte, geordnet nach Abstand von der Bezugslinie.
 * Die Abschnitte decken lückenlos alle Abstände von -Infinity bis Infinity ab:
 * vor dem ersten und hinter dem letzten Profilpunkt läuft die Decke waagrecht weiter.
 * Benachbarte Stücke mit gleicher Steigung werden zu einem Abschnitt zusammengefasst
 * (z. B. das waagrechte Stück "vor" mit einem waagrechten ersten Profilstück).
 *
 * Waagrechte Decke (profil = null, weniger als 2 brauchbare Punkte oder Bezugslinie
 * ohne Länge): genau ein Abschnitt mit key "0".
 */
export function profilAbschnitte(profil: Deckenprofil | null | undefined, waagrecht_cm: number): ProfilAbschnitt[] {
  const p = profil ? ordneProfilpunkte(profil.punkte) : [];
  const bezugOk = !!profil && profilLage(profil) !== null;
  if (p.length < 2 || !bezugOk) {
    const h = p.length > 0 ? p[0]!.hoehe_cm : waagrecht_cm;
    return [abschnitt("0", -Infinity, Infinity, h, h)];
  }
  const erster = p[0]!;
  const letzter = p[p.length - 1]!;
  const roh: ProfilAbschnitt[] = [abschnitt("vor", -Infinity, erster.abstand_cm, erster.hoehe_cm, erster.hoehe_cm)];
  for (let i = 0; i + 1 < p.length; i++) {
    roh.push(abschnitt(String(i), p[i]!.abstand_cm, p[i + 1]!.abstand_cm, p[i]!.hoehe_cm, p[i + 1]!.hoehe_cm));
  }
  roh.push(abschnitt("nach", letzter.abstand_cm, Infinity, letzter.hoehe_cm, letzter.hoehe_cm));

  const out: ProfilAbschnitt[] = [];
  for (const r of roh) {
    const l = out[out.length - 1];
    if (l && Math.abs(l.steigung - r.steigung) < 1e-9) {
      const istZahl = (k: string): boolean => k !== "vor" && k !== "nach";
      const key = istZahl(l.key) ? l.key : r.key;
      const von = l.von_cm;
      const bis = r.bis_cm;
      const m = abschnitt(key, von, bis, l.hoeheVon_cm, r.hoeheBis_cm);
      // Steigung des zusammengefassten Stücks bleibt die gemeinsame Steigung (auch bei offenem Ende).
      m.steigung = l.steigung;
      m.streckung = Math.hypot(1, m.steigung);
      m.neigung_grad = (Math.atan(Math.abs(m.steigung)) * 180) / Math.PI;
      m.schraegeLaenge_cm = Number.isFinite(von) && Number.isFinite(bis) ? (bis - von) * m.streckung : Infinity;
      out[out.length - 1] = m;
    } else out.push(r);
  }
  return out;
}

/** Dachneigung in Grad aus Höhenunterschied und Grundriss-Länge. */
export function neigungGrad(grundlaenge_cm: number, hoehenunterschied_cm: number): number {
  return (Math.atan2(Math.abs(hoehenunterschied_cm), Math.abs(grundlaenge_cm)) * 180) / Math.PI;
}

/** Schräge Länge aus Grundriss-Länge und Höhenunterschied. */
export function schraegeLaenge(grundlaenge_cm: number, hoehenunterschied_cm: number): number {
  return Math.hypot(grundlaenge_cm, hoehenunterschied_cm);
}

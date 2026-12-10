/**
 * Aussparung zeichnen: reine Logik ohne DOM und ohne Signale (mit node:test prüfbar).
 * Benutzt den Zeichenkern des Grundrisses unverändert: `fange` (Endpunkt, Mittelpunkt, Linie,
 * Flucht, Winkel, Raster) und die Maßeingabe beim Zeichnen (`zielAusEingabe`: Länge/Winkel tippen).
 *
 * Ablauf wie bei der Wandkette: Klick für Klick ein Punkt; ein Klick auf den ersten Punkt (ab drei
 * Punkten) oder Enter schließt das Vieleck.
 */
import { newId } from "../../../../shared/id.ts";
import { formFehler } from "../../../../shared/raum/aussparung.ts";
import type { AussparungData } from "../../../../shared/raum/model.ts";
import { fangKontextFlaeche, NEU, vorschlagBedingungen } from "../../../../shared/raum/skizze.ts";
import { abstand, richtungGrad, sub } from "../../../../shared/sketch/geometry.ts";
import { fange, type FangErgebnis, type FangOptionen } from "../../../../shared/sketch/snap.ts";
import { ringFlaeche, schneide } from "../../../../shared/verlegeplan/poly.ts";
import { eingabeLeer, zielAusEingabe, type MassEingabe } from "../grundriss/eingabe.ts";

type Pkt = { x: number; y: number };

/** Kürzer als das gilt als Klick auf dieselbe Stelle (cm), wie bei der Wandkette. */
export const MIN_LAENGE_CM = 0.5;

export interface ZeichenLage {
  /** Umriss der Fläche. */
  umriss: readonly Pkt[];
  /** Vorhandene Aussparungen und Öffnungen (Fang an Ecken und Kanten). */
  formen: readonly { id: string; punkte: readonly Pkt[] }[];
  /** Schon gesetzte Punkte der neuen Aussparung. */
  offen: readonly Pkt[];
}

export interface ZeichenZiel {
  /** Letzter gesetzter Punkt; null vor dem ersten Klick. */
  start: Pkt | null;
  fang: FangErgebnis;
  /** Punkt, der beim Klick gesetzt würde. */
  punkt: Pkt;
  /** true = Länge oder Winkel sind eingetippt; der Fang gilt dann nur für die Richtung. */
  getippt: boolean;
  laenge: number;
  winkel: number;
  /** true = der Klick schließt das Vieleck (Ziel ist der erste Punkt, mindestens drei Punkte gesetzt). */
  schliesst: boolean;
}

/** Wohin der nächste Punkt ginge (für Vorschau und Klick). */
/** `cmJe`: cm je angezeigte Längeneinheit für die getippte Länge (Einstellungen). */
export function zeichenZiel(lage: ZeichenLage, cursor: Pkt, eingabe: MassEingabe, opt: FangOptionen, cmJe = 1): ZeichenZiel {
  const start = lage.offen[lage.offen.length - 1] ?? null;
  const fang = fange(cursor, fangKontextFlaeche(lage.umriss, lage.formen, lage.offen), opt);
  const getippt = start !== null && !eingabeLeer(eingabe);
  const punkt = start && getippt ? zielAusEingabe(start, fang.punkt, eingabe, cmJe) : { x: fang.punkt.x, y: fang.punkt.y };
  const erster = lage.offen[0];
  const schliesst = lage.offen.length >= 3 && !!erster && ((!getippt && fang.art === "endpunkt" && fang.punktId === `${NEU}:e0`) || abstand(punkt, erster) < MIN_LAENGE_CM);
  const lang = start ? abstand(start, punkt) : 0;
  return { start, fang, punkt: schliesst && erster ? { x: erster.x, y: erster.y } : punkt, getippt, laenge: lang, winkel: start && lang > 1e-9 ? richtungGrad(sub(punkt, start)) : 0, schliesst };
}

export type ZeichenSchritt =
  /** Punkt gesetzt, es geht weiter. */
  | { art: "weiter"; offen: Pkt[] }
  /** Vieleck geschlossen. */
  | { art: "fertig"; punkte: Pkt[] }
  /** Nichts geändert (z. B. Klick auf dieselbe Stelle); `grund` nur, wenn es etwas zu melden gibt. */
  | { art: "nichts"; grund?: string };

const runde = (v: number): number => Math.round(v * 1e4) / 1e4 + 0;

/** Vieleck aus den gesetzten Punkten schließen (Enter oder Klick auf den ersten Punkt). */
export function schliesseVieleck(offen: readonly Pkt[]): ZeichenSchritt {
  const punkte = offen.map((p) => ({ x: runde(p.x), y: runde(p.y) }));
  const fehler = formFehler(punkte);
  return fehler ? { art: "nichts", grund: fehler } : { art: "fertig", punkte };
}

/** Nächsten Punkt setzen. Verändert nichts, liefert den neuen Stand. */
export function setzeZeichenPunkt(offen: readonly Pkt[], ziel: Pick<ZeichenZiel, "punkt" | "schliesst">): ZeichenSchritt {
  if (ziel.schliesst) return schliesseVieleck(offen);
  const letzter = offen[offen.length - 1];
  if (letzter && abstand(letzter, ziel.punkt) < MIN_LAENGE_CM) return { art: "nichts" };
  if (offen.some((p) => abstand(p, ziel.punkt) < MIN_LAENGE_CM)) return { art: "nichts", grund: "Hier liegt schon eine Ecke dieser Aussparung." };
  return { art: "weiter", offen: [...offen, { x: runde(ziel.punkt.x), y: runde(ziel.punkt.y) }] };
}

/**
 * Neue Aussparung aus gezeichneten Punkten. Mit `autoBedingungen` bekommt sie die Bedingungen,
 * die der Zeichenkern auch für Wände vorschlägt (waagrecht, senkrecht, rechtwinklig, parallel).
 */
export function neueAussparung(punkte: readonly Pkt[], name: string, autoBedingungen: boolean, id: string = newId()): AussparungData {
  const a: AussparungData = { id, name: name.trim() || "Aussparung", punkte: punkte.map((p) => ({ x: p.x, y: p.y })) };
  const b = autoBedingungen ? vorschlagBedingungen(a.punkte) : [];
  if (b.length > 0) a.bedingungen = b;
  return a;
}

/** Vorgeschlagener Name: "Aussparung", "Aussparung 2", … (der erste, den es in der Fläche noch nicht gibt). */
export function freierName(vorhanden: readonly string[]): string {
  const namen = new Set(vorhanden.map((n) => n.trim()));
  if (!namen.has("Aussparung")) return "Aussparung";
  for (let i = 2; ; i++) if (!namen.has(`Aussparung ${i}`)) return `Aussparung ${i}`;
}

/**
 * Löcher für die Darstellung (3D): auf die Fläche beschnitten und ohne Überlappung, sodass jede
 * Stelle höchstens in einem Loch liegt. Die größten zuerst; von jedem weiteren bleibt, was noch
 * frei ist (Schneideverfahren des Verlegeplans). Liegt alles in der Fläche und überlappt nichts,
 * kommen die Vielecke unverändert zurück.
 */
export function lochStuecke(umriss: readonly Pkt[], loecher: readonly (readonly Pkt[])[]): Pkt[][] {
  const gueltig = loecher.filter((l) => l.length >= 3);
  if (gueltig.length === 0 || umriss.length < 3) return [];
  const kopie = (p: readonly Pkt[]): Pkt[] => p.map((q) => ({ x: q.x, y: q.y }));
  const basis = kopie(umriss);
  const sortiert = [...gueltig].sort((a, b) => ringFlaeche(b) - ringFlaeche(a));
  const aus: Pkt[][] = [];
  let veraendert = false;
  for (const l of sortiert) {
    // Selbstüberschneidende Formen kann das Schneideverfahren nicht als Schneideform nehmen.
    if (formFehler(l) !== null) {
      aus.push(kopie(l));
      continue;
    }
    const teile = schneide({ punkte: basis, aussparungen: aus.map(kopie) }, l);
    const summe = teile.reduce((s, t) => s + ringFlaeche(t.punkte), 0);
    if (teile.length !== 1 || Math.abs(summe - ringFlaeche(l)) > 1e-3) veraendert = true;
    for (const t of teile) aus.push(t.punkte);
  }
  return veraendert ? aus : gueltig.map(kopie);
}

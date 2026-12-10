/**
 * Wandflächen erben ihre Festlegungen, wenn eine Wand geteilt wird. Reine Rechnung.
 *
 * Eine Wandfläche hängt am Schlüssel "wand:<wandId>". Beim Teilen einer Wand behält ein Stück die
 * Wand-id, das andere bekommt eine neue: Die eine Fläche wird kürzer, die andere ist neu und hätte
 * keinen Aufbau. Dasselbe passiert, wenn eine neue Wand an eine Raumwand stößt und den Raum teilt:
 * Die Raumkante endet dann am Anschluss.
 *
 * VERGLEICH: letzter bekannter Stand der Wandflächen eines Raums (`vorher`, mit ihren gespeicherten
 * Daten und ihrer Lage im Grundriss) gegen den jetzigen (`nachher`). Der Raum ist derselbe (gleiche
 * Raum-id).
 *
 * WANN GEERBT WIRD – eine alte Wandfläche V mit gespeicherten Daten gilt als GETEILT, wenn
 *  - mindestens eine jetzige Wandfläche des Raums ganz auf der alten Kante liegt, aber nicht mehr
 *    deckungsgleich mit ihr ist oder einen anderen Schlüssel trägt, UND
 *  - die alte Kante weiterhin von Raumkanten des Geschosses bedeckt ist (`alleNachher`): An beiden
 *    Enden reicht die Bedeckung bis zum alten Ende; dazwischen darf eine Lücke bleiben, so breit wie
 *    eine anstoßende Wand (lichte Konturen sparen die Dicke der Trennwand aus; Grenze
 *    `luecke_cm`, Standard 60 cm – eine dickere anstoßende Wand gilt als Maßänderung).
 *    Ist die Kante nicht bedeckt, wurde die Wand verkürzt oder verschoben (Maßänderung): dann
 *    bleibt alles beim Alten, nichts wird umgerechnet und nichts markiert.
 *
 * WAS GEERBT WIRD – je Teilstück T (Lage x0…x1 auf der alten Fläche, von links in der Ansicht):
 *  - Aufbau: ja, auf jedes Teilstück.
 *  - Verlegepläne (Material, Format, Verband, Verfahren …): ja, auf jedes Teilstück.
 *    Startpunkt: Liegt er im Teilstück, wandert er mit (um x0 verschoben). Sonst ist seine Lage
 *    für dieses Stück nicht eindeutig: Er wird auf die Vorgabe (0/0, linke obere Ecke) gesetzt.
 *  - Aussparungen des Nutzers (beliebige Vielecke): Liegt eine ganz in einem Teilstück, wandert
 *    sie dorthin (verschoben). Liegt sie über der Teilung, bleibt sie ungeteilt bei dem Stück, in
 *    dem ihr Flächenschwerpunkt liegt (beim Rechteck die Mitte). Was ganz außerhalb des Teilstücks
 *    liegt, entfällt dort (es gehört zum anderen Stück). Feste Maße und Bedingungen der Aussparung
 *    wandern mit; Abstände zum Flächenrand werden auf das Teilstück umgerechnet (`aufTeilstueck`).
 *  - Höhen: Hat das Teilstück eine andere größte Wandhöhe (Dachschräge), werden y-Werte um die
 *    Differenz verschoben, damit der Abstand zum Boden gleich bleibt.
 *  - Aufmaß (gemessener Umriss): nein, es gilt für die ganze alte Wand und entfällt.
 *  - Jedes Teilstück bekommt `neuPruefen: true`.
 * Nicht überschrieben wird: ein Teilstück mit neuem Schlüssel, für das schon Daten gespeichert
 * sind; und das Stück mit dem alten Schlüssel, wenn seine gespeicherten Daten nicht mehr dem
 * letzten bekannten Stand entsprechen (dann hat schon jemand – z. B. ein anderer Client –
 * umgerechnet oder geändert).
 * Teilstücke in einem ANDEREN Raum (der neue Raum nach dem Teilen eines Raums) erben nichts.
 */
import type { AussparungData, FlaecheData } from "./model.ts";
import { aufTeilstueck } from "./aussparung.ts";
import type { Punkt } from "./poly.ts";
import { schwerpunkt } from "./poly.ts";

/** Lage einer Wandfläche im Grundriss. */
export interface WandLage {
  flaecheKey: string;
  /** Linkes und rechtes Ende der Wandfläche in der Ansicht von innen (Geschoss-Koordinaten). */
  links: Punkt;
  rechts: Punkt;
  /** y des Bodens in Flächenkoordinaten (= größte Wandhöhe), siehe flaechen.ts. */
  bodenY_cm: number;
}

/** Wandfläche mit ihren gespeicherten Daten (null = nichts gespeichert). */
export interface WandStand extends WandLage {
  daten: FlaecheData | null;
}

export interface ErbEingang {
  /** Wandflächen des Raums im letzten bekannten Stand. */
  vorher: readonly WandStand[];
  /** Wandflächen desselben Raums jetzt. */
  nachher: readonly WandStand[];
  /** Kanten aller Räume des Geschosses jetzt (für die Frage, ob die alte Kante noch ganz da ist). */
  alleNachher: readonly { links: Punkt; rechts: Punkt }[];
  /** Fangweite in cm, Standard 0,5. */
  toleranz_cm?: number;
  /** Größte Lücke zwischen zwei Kanten auf der alten Kante (Dicke einer anstoßenden Wand), Standard 60. */
  luecke_cm?: number;
}

export interface Erbe {
  /** Schlüssel der Fläche, die die Daten bekommt. */
  flaecheKey: string;
  /** Schlüssel der alten Fläche, von der sie stammen. */
  vonFlaecheKey: string;
  daten: FlaecheData;
}

const istObjekt = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const zahl = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

interface Lage {
  /** Lage entlang der alten Kante ab ihrem linken Ende. */
  t: number;
  /** Abstand quer zur alten Kante. */
  quer: number;
}

function lageAuf(p: Punkt, a: Punkt, b: Punkt): Lage {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(l > 1e-9)) return { t: 0, quer: Math.hypot(p.x - a.x, p.y - a.y) };
  const ux = (b.x - a.x) / l;
  const uy = (b.y - a.y) / l;
  const dx = p.x - a.x;
  const dy = p.y - a.y;
  return { t: dx * ux + dy * uy, quer: Math.abs(dx * uy - dy * ux) };
}

/** Abschnitt [x0, x1] einer Kante auf der alten Kante; null, wenn sie nicht ganz darauf liegt. */
function abschnittAuf(k: { links: Punkt; rechts: Punkt }, alt: WandLage, laenge: number, tol: number): { x0: number; x1: number } | null {
  const l = lageAuf(k.links, alt.links, alt.rechts);
  const r = lageAuf(k.rechts, alt.links, alt.rechts);
  if (l.quer > tol || r.quer > tol) return null;
  if (Math.min(l.t, r.t) < -tol || Math.max(l.t, r.t) > laenge + tol) return null;
  return { x0: l.t, x1: r.t };
}

function rahmenX(a: AussparungData): { min: number; max: number } | null {
  if (!Array.isArray(a.punkte) || a.punkte.length === 0) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const p of a.punkte) {
    if (!zahl(p?.x)) return null;
    min = Math.min(min, p.x);
    max = Math.max(max, p.x);
  }
  return { min, max };
}

/** Daten der alten Fläche auf ein Teilstück umrechnen (Regeln siehe Dateikopf). */
export function datenFuerTeilstueck(
  alt: FlaecheData,
  teil: { flaecheKey: string; x0: number; x1: number; dy: number; letztes: boolean },
  tol = 0.5,
): FlaecheData {
  const { x0, x1, dy } = teil;
  const aussparungen: AussparungData[] = [];
  for (const a of Array.isArray(alt.aussparungen) ? alt.aussparungen : []) {
    const r = rahmenX(a);
    if (!r) continue;
    const ganzDrin = r.min >= x0 - tol && r.max <= x1 + tol;
    const mitte = schwerpunkt(a.punkte).x;
    const ueberTeilung = !ganzDrin && r.max > x0 + tol && r.min < x1 - tol;
    const mitteDrin = mitte >= x0 && (mitte < x1 || (teil.letztes && mitte <= x1 + tol));
    if (!ganzDrin && !(ueberTeilung && mitteDrin)) continue;
    aussparungen.push(aufTeilstueck(a, x0, x1, dy));
  }
  const neu: FlaecheData = { ...alt, flaecheKey: teil.flaecheKey, aufbauId: alt.aufbauId ?? null, aussparungen, neuPruefen: true };
  // Ein Aufmaß gilt für die ganze alte Wand und lässt sich nicht auf ein Teilstück umrechnen: es entfällt.
  delete neu.aufmass;
  if (istObjekt(alt.verlegeplaene)) {
    const plaene: Record<string, unknown> = {};
    for (const [k, plan] of Object.entries(alt.verlegeplaene)) {
      if (!istObjekt(plan) || !istObjekt(plan.einstellungen) || !istObjekt(plan.einstellungen.start)) {
        plaene[k] = plan;
        continue;
      }
      const s = plan.einstellungen.start;
      const drin = zahl(s.x) && zahl(s.y) && s.x >= x0 - tol && s.x <= x1 + tol;
      const start = drin ? { x: (s.x as number) - x0, y: (s.y as number) + dy } : { x: 0, y: 0 };
      plaene[k] = { ...plan, einstellungen: { ...plan.einstellungen, start } };
    }
    neu.verlegeplaene = plaene;
  }
  return neu;
}

/** Reichen die Abschnitte von 0 bis `laenge` (Enden auf `tol` genau, Lücken dazwischen höchstens `luecke`)? */
function bedeckt(abschnitte: readonly { x0: number; x1: number }[], laenge: number, tol: number, luecke: number): boolean {
  const sortiert = abschnitte.map((a) => ({ von: Math.min(a.x0, a.x1), bis: Math.max(a.x0, a.x1) })).sort((a, b) => a.von - b.von);
  const erster = sortiert[0];
  if (!erster || erster.von > tol) return false;
  let bis = erster.bis;
  for (const a of sortiert) {
    if (a.von > bis + Math.max(tol, luecke)) return false;
    bis = Math.max(bis, a.bis);
  }
  return bis >= laenge - tol;
}

/** Welche Wandflächen eines Raums bekommen nach einer Teilung welche Daten? Leer = nichts zu tun. */
export function erbeWandflaechen(e: ErbEingang): Erbe[] {
  const tol = e.toleranz_cm ?? 0.5;
  const aus: Erbe[] = [];
  for (const alt of e.vorher) {
    if (!alt.daten) continue;
    const laenge = Math.hypot(alt.rechts.x - alt.links.x, alt.rechts.y - alt.links.y);
    if (!(laenge > tol)) continue;
    const teile: { stand: WandStand; x0: number; x1: number }[] = [];
    for (const n of e.nachher) {
      const ab = abschnittAuf(n, alt, laenge, tol);
      // Nur gleich gerichtete Stücke mit Länge (links → rechts wie die alte Fläche).
      if (ab && ab.x1 - ab.x0 > tol) teile.push({ stand: n, x0: Math.max(0, ab.x0), x1: Math.min(laenge, ab.x1) });
    }
    if (teile.length === 0) continue;
    teile.sort((a, b) => a.x0 - b.x0);
    const unveraendert = teile.length === 1 && teile[0]!.stand.flaecheKey === alt.flaecheKey && teile[0]!.x0 <= tol && teile[0]!.x1 >= laenge - tol;
    if (unveraendert) continue;
    const decke: { x0: number; x1: number }[] = [];
    for (const k of e.alleNachher) {
      const ab = abschnittAuf(k, alt, laenge, tol);
      if (ab) decke.push(ab);
    }
    if (!bedeckt(decke, laenge, tol, e.luecke_cm ?? 60)) continue;
    const altText = JSON.stringify(alt.daten);
    teile.forEach((t, i) => {
      const gleicherSchluessel = t.stand.flaecheKey === alt.flaecheKey;
      if (gleicherSchluessel ? JSON.stringify(t.stand.daten) !== altText : t.stand.daten != null) return;
      aus.push({
        flaecheKey: t.stand.flaecheKey,
        vonFlaecheKey: alt.flaecheKey,
        daten: datenFuerTeilstueck(alt.daten!, { flaecheKey: t.stand.flaecheKey, x0: t.x0, x1: t.x1, dy: t.stand.bodenY_cm - alt.bodenY_cm, letztes: i === teile.length - 1 }, tol),
      });
    });
  }
  return aus;
}

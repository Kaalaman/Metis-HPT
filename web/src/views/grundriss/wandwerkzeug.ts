/**
 * Zustandsautomat des Wand- und Hilfslinien-Werkzeugs: eine Kette von Linien,
 * Klick für Klick. Reine Logik ohne DOM; liefert `ElementOp`-Listen.
 *
 * Ablauf
 * - Erster Klick: merkt nur den Anfang (noch kein Element).
 * - Jeder weitere Klick: eine Linie vom letzten Punkt zum Ziel. Wurde auf einen
 *   vorhandenen Endpunkt gefangen, wird dessen Punkt-id wiederverwendet, damit
 *   Ecken und Räume zusammenhängen.
 * - Klick auf den Anfangspunkt der Kette schließt sie (ab drei Punkten); auch auf
 *   dem Endpunkt einer anderen Wand endet die Kette.
 * - Wandseite: Solange die Leertaste nicht benutzt wurde, richtet sich die Seite
 *   ALLER Wände der Kette nach ihrem Umlaufsinn, sodass der Wandkörper außen
 *   liegt (`seiteFuerInnenraum`). Die Korrektur früherer Wände steckt in den Ops
 *   desselben Schritts.
 * - Automatische Bedingungen (`schlageBedingungenVor`) kommen als eigene Ops dazu;
 *   ihre ids stehen in `autoIds`, damit der Aufrufer überzählige weglassen kann.
 */
import type { ElementOp } from "../../../../shared/element.ts";
import { newId } from "../../../../shared/id.ts";
import { nachbarLinien, schlageBedingungenVor } from "../../../../shared/sketch/autoconstraints.ts";
import { abstand, flaecheMitVorzeichen } from "../../../../shared/sketch/geometry.ts";
import type { Vec } from "../../../../shared/sketch/geometry.ts";
import { BEDINGUNG } from "../../../../shared/sketch/model.ts";
import type { LinienArt, WandData } from "../../../../shared/sketch/model.ts";
import { seiteFuerInnenraum } from "../../../../shared/sketch/rooms.ts";
import { linieAendern, linieAnlegen, punktLage } from "../../../../shared/sketch/sketch.ts";
import type { OpOptionen, PunktRef, Sketch } from "../../../../shared/sketch/sketch.ts";
import type { FangErgebnis } from "../../../../shared/sketch/snap.ts";

export interface KettenPunkt {
  x: number;
  y: number;
  /** Fang, mit dem der Punkt gesetzt wurde (fehlt bei eingetippter Länge). */
  fang?: FangErgebnis;
}

export interface Kette {
  /** Erster Klick, solange noch keine Linie gezeichnet ist. */
  anfang: KettenPunkt | null;
  /** Punkte der Kette in Zeichenreihenfolge (ab der ersten Linie). */
  punktIds: string[];
  linieIds: string[];
  /** true = Seite mit der Leertaste gewählt; dann wird sie nicht mehr automatisch gesetzt. */
  handSeite: boolean;
}

export const LEERE_KETTE: Kette = { anfang: null, punktIds: [], linieIds: [], handSeite: false };

/** Kürzer als das gilt als Doppelklick auf derselben Stelle (cm). */
export const MIN_LAENGE_CM = 0.5;

export function ketteAktiv(k: Kette): boolean {
  return k.anfang !== null || k.punktIds.length > 0;
}

/** Punkt, von dem die nächste Linie ausgeht; null, wenn noch nichts gesetzt ist. */
export function kettenStart(s: Sketch, k: Kette): Vec | null {
  const letzter = k.punktIds[k.punktIds.length - 1];
  if (letzter !== undefined) return punktLage(s, letzter) ?? null;
  return k.anfang ? { x: k.anfang.x, y: k.anfang.y } : null;
}

/** Lagen der bisherigen Kettenpunkte (fehlende Punkte werden übergangen). */
export function kettenPunkte(s: Sketch, k: Kette): Vec[] {
  if (k.punktIds.length === 0) return k.anfang ? [{ x: k.anfang.x, y: k.anfang.y }] : [];
  const aus: Vec[] = [];
  for (const id of k.punktIds) {
    const p = punktLage(s, id);
    if (p) aus.push(p);
  }
  return aus;
}

/**
 * Seite des Wandkörpers für eine Kette durch `punkte`: außen bezogen auf den
 * Umlaufsinn. Bei weniger als drei Punkten oder einer geraden Kette gilt `vorgabe`.
 */
export function seiteAusKette(punkte: readonly Vec[], vorgabe: 1 | -1): 1 | -1 {
  if (punkte.length < 3) return vorgabe;
  if (Math.abs(flaecheMitVorzeichen(punkte)) < 1) return vorgabe;
  return seiteFuerInnenraum(punkte);
}

/** Seite, mit der die nächste Linie zum `ziel` gezeichnet würde (für die Vorschau). */
export function vorschauSeite(s: Sketch, k: Kette, ziel: Vec, vorgabe: 1 | -1): 1 | -1 {
  return k.handSeite ? vorgabe : seiteAusKette([...kettenPunkte(s, k), ziel], vorgabe);
}

export interface KettenVorgabe {
  art: LinienArt;
  /** Wand-Eigenschaften neuer Wände; `seite` ist die Vorgabe bzw. die mit der Leertaste gewählte Seite. */
  wand: WandData;
  autoBedingungen: boolean;
}

export interface KettenSchritt {
  kette: Kette;
  /** Leer, wenn nur der Anfang gemerkt oder das Ziel verworfen wurde. */
  ops: ElementOp[];
  /** ids der automatisch vorgeschlagenen Bedingungen in `ops`. */
  autoIds: string[];
  linieId?: string;
  /** true = die Kette endet auf einem vorhandenen Endpunkt (eigener Anfang oder Ecke einer anderen Wand) und ist damit beendet. */
  geschlossen: boolean;
}

/** Vorhandener Punkt, auf den gefangen wurde. */
function gefangenerPunkt(s: Sketch, p: KettenPunkt): string | undefined {
  const id = p.fang?.art === "endpunkt" ? p.fang.punktId : undefined;
  return id !== undefined && s.punkte.has(id) ? id : undefined;
}

/** Nächsten Punkt der Kette setzen. Verändert weder Skizze noch Kette. */
export function setzePunkt(s: Sketch, k: Kette, ziel: KettenPunkt, vorgabe: KettenVorgabe, opt?: OpOptionen): KettenSchritt {
  const nichts: KettenSchritt = { kette: k, ops: [], autoIds: [], geschlossen: false };
  if (!ketteAktiv(k)) return { ...nichts, kette: { ...k, anfang: ziel } };

  const start = kettenStart(s, k);
  if (!start) return { ...nichts, kette: LEERE_KETTE };
  const erste = k.punktIds.length === 0;
  const letzter = k.punktIds[k.punktIds.length - 1];
  const zielId = gefangenerPunkt(s, ziel);
  if (abstand(start, ziel) < MIN_LAENGE_CM || (zielId !== undefined && zielId === letzter)) return nichts;

  const anfangId = erste && k.anfang ? gefangenerPunkt(s, k.anfang) : undefined;
  const a: PunktRef = letzter !== undefined ? { id: letzter } : anfangId !== undefined ? { id: anfangId } : start;
  const b: PunktRef = zielId !== undefined ? { id: zielId } : { x: ziel.x, y: ziel.y };
  // Zurück auf den eigenen Anfang mit weniger als drei Punkten wäre eine doppelte Linie.
  if (zielId !== undefined && zielId === k.punktIds[0] && k.punktIds.length < 3) return nichts;
  // Auf einem vorhandenen Endpunkt endet die Kette: der eigene Anfang (Raum geschlossen) oder die Ecke einer anderen Wand.
  const geschlossen = zielId !== undefined;

  const punkte = [...kettenPunkte(s, k), { x: ziel.x, y: ziel.y }];
  const seite = k.handSeite ? vorgabe.wand.seite : seiteAusKette(punkte, vorgabe.wand.seite);
  const gen = opt?.neueId ?? newId;
  const linie = linieAnlegen(s, { a, b, art: vorgabe.art, wand: { ...vorgabe.wand, seite } }, { neueId: gen });
  const ops: ElementOp[] = [...linie.ops];

  // Frühere Wände der Kette auf dieselbe Seite bringen.
  if (vorgabe.art === "wand" && !k.handSeite) {
    for (const id of k.linieIds) {
      const w = s.linien.get(id)?.data.wand;
      if (w && w.seite !== seite) ops.push(...linieAendern(s, id, { wand: { seite } }));
    }
  }

  const autoIds: string[] = [];
  if (vorgabe.autoBedingungen) {
    const fangA = erste ? k.anfang?.fang : undefined;
    const eingabe = {
      linieId: linie.linieId,
      aId: linie.aId,
      bId: linie.bId,
      ...(fangA ? { fangA } : {}),
      ...(ziel.fang ? { fangB: ziel.fang } : {}),
    };
    const vorschlaege = schlageBedingungenVor({
      geschossId: s.geschossId,
      ...eingabe,
      a: start,
      b: { x: ziel.x, y: ziel.y },
      nachbarn: nachbarLinien(s, eingabe),
    });
    for (const data of vorschlaege) {
      const id = gen();
      autoIds.push(id);
      ops.push({ op: "put", id, type: BEDINGUNG, data });
    }
  }

  const kette: Kette = {
    anfang: null,
    punktIds: [...(erste ? [linie.aId] : k.punktIds), linie.bId],
    linieIds: [...k.linieIds, linie.linieId],
    handSeite: k.handSeite,
  };
  return { kette, ops, autoIds, linieId: linie.linieId, geschlossen };
}

/** Leertaste: Seite aller Wände der Kette umkehren. Liefert die Ops und die Kette mit `handSeite`. */
export function ketteUmkehren(s: Sketch, k: Kette, neueSeite: 1 | -1): { kette: Kette; ops: ElementOp[] } {
  const ops: ElementOp[] = [];
  for (const id of k.linieIds) {
    const w = s.linien.get(id)?.data.wand;
    if (w && w.seite !== neueSeite) ops.push(...linieAendern(s, id, { wand: { seite: neueSeite } }));
  }
  return { kette: { ...k, handSeite: true }, ops };
}

/**
 * Welche Bedingungen und Maße passen zur Auswahl? Reine Logik ohne DOM.
 *
 *   eine Linie            waagrecht, senkrecht, fest            Maß: Länge
 *   zwei Linien           parallel, rechtwinklig, gleich lang   Maß: Abstand, Winkel
 *   ein Punkt             fest
 *   zwei Punkte           deckungsgleich, waagrecht, senkrecht  Maß: Abstand
 *   Punkt + Linie         Punkt auf Linie, mittig               Maß: Abstand
 *   zwei Punkte + Linie   symmetrisch (die Linie ist die Achse)
 */
import { massIstwert } from "../../../../shared/sketch/constraints.ts";
import type { BedingungArt, MassArt, MassData } from "../../../../shared/sketch/model.ts";
import type { Sketch } from "../../../../shared/sketch/sketch.ts";

export interface BedingungsAngebot {
  art: BedingungArt;
  refs: string[];
  text: string;
  /** id einer schon vorhandenen gleichen Bedingung. */
  vorhandenId?: string;
}

export interface MassAngebot {
  art: MassArt;
  refs: string[];
  text: string;
  /** Aktueller Wert aus der Geometrie (cm bzw. Grad). */
  wert: number;
}

export const BEDINGUNG_TEXT: Record<BedingungArt, string> = {
  waagrecht: "waagrecht",
  senkrecht: "senkrecht",
  parallel: "parallel",
  rechtwinklig: "rechtwinklig",
  deckungsgleich: "deckungsgleich",
  punkt_auf_linie: "Punkt auf Linie",
  gleich_lang: "gleich lang",
  mittig: "mittig",
  symmetrisch: "symmetrisch",
  fest: "fest",
};

export const MASS_TEXT: Record<MassArt, string> = { laenge: "Länge", abstand: "Abstand", winkel: "Winkel" };

/** Auswahl in Punkte und Linien teilen (Reihenfolge der Auswahl bleibt); alles andere wird übergangen. */
export function teileAuswahl(s: Sketch, ids: readonly string[]): { punkte: string[]; linien: string[]; andere: number } {
  const punkte: string[] = [];
  const linien: string[] = [];
  let andere = 0;
  for (const id of ids) {
    if (s.punkte.has(id)) punkte.push(id);
    else if (s.linien.has(id)) linien.push(id);
    else andere++;
  }
  return { punkte, linien, andere };
}

/** Bei diesen Arten ist die Reihenfolge der gleichartigen Verweise ohne Bedeutung. */
function gleicheRefs(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const x = [...a].sort();
  const y = [...b].sort();
  return x.every((v, i) => v === y[i]);
}

export function bedingungsAngebote(s: Sketch, ids: readonly string[]): BedingungsAngebot[] {
  const { punkte: p, linien: l, andere } = teileAuswahl(s, ids);
  if (andere > 0) return [];
  const aus: BedingungsAngebot[] = [];
  const neu = (art: BedingungArt, refs: string[]): void => {
    const a: BedingungsAngebot = { art, refs, text: BEDINGUNG_TEXT[art] };
    for (const b of s.bedingungen.values()) {
      if (b.data.art === art && gleicheRefs(b.data.refs, refs)) {
        a.vorhandenId = b.id;
        break;
      }
    }
    aus.push(a);
  };
  const form = `${p.length}p${l.length}l`;
  switch (form) {
    case "0p1l":
      neu("waagrecht", [l[0]!]);
      neu("senkrecht", [l[0]!]);
      neu("fest", [l[0]!]);
      break;
    case "0p2l":
      neu("parallel", [l[0]!, l[1]!]);
      neu("rechtwinklig", [l[0]!, l[1]!]);
      neu("gleich_lang", [l[0]!, l[1]!]);
      break;
    case "1p0l":
      neu("fest", [p[0]!]);
      break;
    case "2p0l":
      neu("deckungsgleich", [p[0]!, p[1]!]);
      neu("waagrecht", [p[0]!, p[1]!]);
      neu("senkrecht", [p[0]!, p[1]!]);
      break;
    case "1p1l":
      neu("punkt_auf_linie", [p[0]!, l[0]!]);
      neu("mittig", [p[0]!, l[0]!]);
      break;
    case "2p1l":
      neu("symmetrisch", [p[0]!, p[1]!, l[0]!]);
      break;
    default:
      break;
  }
  return aus;
}

export function massAngebote(s: Sketch, ids: readonly string[]): MassAngebot[] {
  const { punkte: p, linien: l, andere } = teileAuswahl(s, ids);
  if (andere > 0) return [];
  const aus: MassAngebot[] = [];
  const neu = (art: MassArt, refs: string[]): void => {
    const probe: MassData = { geschossId: s.geschossId, art, refs, wert: 0, treibend: false };
    const wert = massIstwert(s, probe);
    if (wert !== null) aus.push({ art, refs, text: MASS_TEXT[art], wert });
  };
  const form = `${p.length}p${l.length}l`;
  if (form === "0p1l") neu("laenge", [l[0]!]);
  else if (form === "0p2l") {
    neu("abstand", [l[0]!, l[1]!]);
    neu("winkel", [l[0]!, l[1]!]);
  } else if (form === "2p0l") neu("abstand", [p[0]!, p[1]!]);
  else if (form === "1p1l") neu("abstand", [p[0]!, l[0]!]);
  return aus;
}

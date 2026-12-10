/**
 * Bedingungen und Maße ohne Löser auswerten: Istwert eines Maßes (für
 * Anzeigemaße), Abweichung einer Bedingung (für Symbole/Farben und zur
 * Gegenprobe nach dem Lösen) und Benennung in Klartext.
 *
 * `lagen` überschreibt Punktkoordinaten der Skizze (z. B. das Ergebnis des
 * Lösers), ohne die Skizze zu ändern.
 */
import type { BedingungData, MassData } from "./model.ts";
import type { Sketch } from "./sketch.ts";
import { abstand, cross, dot, laenge, mitte, projektionAufGerade, sub, winkelZwischen } from "./geometry.ts";
import type { Vec } from "./geometry.ts";

export type Lagen = ReadonlyMap<string, Vec>;

function punkt(s: Sketch, id: string | undefined, lagen?: Lagen): Vec | undefined {
  if (id === undefined) return undefined;
  const l = lagen?.get(id);
  if (l) return l;
  const p = s.punkte.get(id);
  return p ? { x: p.data.x, y: p.data.y } : undefined;
}

function linie(s: Sketch, id: string | undefined, lagen?: Lagen): { a: Vec; b: Vec } | undefined {
  if (id === undefined) return undefined;
  const l = s.linien.get(id);
  if (!l) return undefined;
  const a = punkt(s, l.data.a, lagen);
  const b = punkt(s, l.data.b, lagen);
  return a && b ? { a, b } : undefined;
}

/** Was die refs einer Bedingung / eines Maßes bedeuten; null bei fehlenden oder unpassenden Verweisen. */
export type Aufgeloest =
  | { form: "linie"; linieId: string }
  | { form: "punkt"; punktId: string }
  | { form: "punkt_punkt"; p1: string; p2: string }
  | { form: "linie_linie"; l1: string; l2: string }
  | { form: "punkt_linie"; p: string; l: string }
  | { form: "punkt_punkt_linie"; p1: string; p2: string; l: string };

function form(s: Sketch, refs: readonly string[]): Aufgeloest | null {
  const art = refs.map((r) => (s.punkte.has(r) ? "p" : s.linien.has(r) ? "l" : "?")).join("");
  const [r0, r1, r2] = refs;
  switch (art) {
    case "l":
      return { form: "linie", linieId: r0! };
    case "p":
      return { form: "punkt", punktId: r0! };
    case "pp":
      return { form: "punkt_punkt", p1: r0!, p2: r1! };
    case "ll":
      return { form: "linie_linie", l1: r0!, l2: r1! };
    case "pl":
      return { form: "punkt_linie", p: r0!, l: r1! };
    case "ppl":
      return { form: "punkt_punkt_linie", p1: r0!, p2: r1!, l: r2! };
    default:
      return null;
  }
}

const ERLAUBT_BEDINGUNG: Record<BedingungData["art"], readonly Aufgeloest["form"][]> = {
  waagrecht: ["linie", "punkt_punkt"],
  senkrecht: ["linie", "punkt_punkt"],
  parallel: ["linie_linie"],
  rechtwinklig: ["linie_linie"],
  deckungsgleich: ["punkt_punkt"],
  punkt_auf_linie: ["punkt_linie"],
  gleich_lang: ["linie_linie"],
  mittig: ["punkt_linie"],
  symmetrisch: ["punkt_punkt_linie"],
  fest: ["punkt", "linie"],
};

const ERLAUBT_MASS: Record<MassData["art"], readonly Aufgeloest["form"][]> = {
  laenge: ["linie"],
  abstand: ["punkt_punkt", "punkt_linie", "linie_linie"],
  winkel: ["linie_linie"],
};

/** Verweise einer Bedingung auflösen; null, wenn sie nicht zur Art passen oder Elemente fehlen. */
export function bedingungForm(s: Sketch, b: BedingungData): Aufgeloest | null {
  const f = form(s, b.refs);
  return f && ERLAUBT_BEDINGUNG[b.art]?.includes(f.form) ? f : null;
}

/** Verweise eines Maßes auflösen; null, wenn sie nicht zur Art passen oder Elemente fehlen. */
export function massForm(s: Sketch, m: MassData): Aufgeloest | null {
  const f = form(s, m.refs);
  return f && ERLAUBT_MASS[m.art]?.includes(f.form) ? f : null;
}

/**
 * Abweichung einer Bedingung in cm (0 = erfüllt). Richtungsbedingungen
 * werden als Querversatz am Linienende gemessen. "fest" ist hier immer 0
 * (die Bedingung hält die gespeicherte Lage; der Löser prüft sie selbst).
 * null bei ungültigen Verweisen.
 */
export function bedingungAbweichung(s: Sketch, b: BedingungData, lagen?: Lagen): number | null {
  const f = bedingungForm(s, b);
  if (!f) return null;
  const zwei = (): { a: Vec; b: Vec } | undefined => {
    if (f.form === "linie") return linie(s, f.linieId, lagen);
    if (f.form === "punkt_punkt") {
      const a = punkt(s, f.p1, lagen);
      const bb = punkt(s, f.p2, lagen);
      return a && bb ? { a, b: bb } : undefined;
    }
    return undefined;
  };
  switch (b.art) {
    case "waagrecht": {
      const l = zwei();
      return l ? Math.abs(l.b.y - l.a.y) : null;
    }
    case "senkrecht": {
      const l = zwei();
      return l ? Math.abs(l.b.x - l.a.x) : null;
    }
    case "deckungsgleich": {
      const l = zwei();
      return l ? abstand(l.a, l.b) : null;
    }
    case "fest":
      return 0;
    default:
      break;
  }
  if (f.form === "linie_linie") {
    const l1 = linie(s, f.l1, lagen);
    const l2 = linie(s, f.l2, lagen);
    if (!l1 || !l2) return null;
    const d1 = sub(l1.b, l1.a);
    const d2 = sub(l2.b, l2.a);
    const n1 = laenge(d1);
    if (b.art === "gleich_lang") return Math.abs(n1 - laenge(d2));
    if (n1 < 1e-9) return 0;
    return b.art === "parallel" ? Math.abs(cross(d1, d2)) / n1 : Math.abs(dot(d1, d2)) / n1;
  }
  if (f.form === "punkt_linie") {
    const p = punkt(s, f.p, lagen);
    const l = linie(s, f.l, lagen);
    if (!p || !l) return null;
    return b.art === "mittig" ? abstand(p, mitte(l.a, l.b)) : projektionAufGerade(p, l.a, l.b).abstand;
  }
  if (f.form === "punkt_punkt_linie") {
    const p1 = punkt(s, f.p1, lagen);
    const p2 = punkt(s, f.p2, lagen);
    const l = linie(s, f.l, lagen);
    if (!p1 || !p2 || !l) return null;
    const fuss = projektionAufGerade(p1, l.a, l.b).punkt;
    return abstand(p2, { x: 2 * fuss.x - p1.x, y: 2 * fuss.y - p1.y });
  }
  return null;
}

/**
 * Aktueller Wert eines Maßes aus der Geometrie (cm bzw. Grad; Bedeutung
 * siehe MassData). Für Anzeigemaße ist das der gezeigte Wert. null bei
 * ungültigen Verweisen.
 */
export function massIstwert(s: Sketch, m: MassData, lagen?: Lagen): number | null {
  const f = massForm(s, m);
  if (!f) return null;
  switch (f.form) {
    case "linie": {
      const l = linie(s, f.linieId, lagen);
      return l ? abstand(l.a, l.b) : null;
    }
    case "punkt_punkt": {
      const a = punkt(s, f.p1, lagen);
      const b = punkt(s, f.p2, lagen);
      return a && b ? abstand(a, b) : null;
    }
    case "punkt_linie": {
      const p = punkt(s, f.p, lagen);
      const l = linie(s, f.l, lagen);
      return p && l ? projektionAufGerade(p, l.a, l.b).abstand : null;
    }
    case "linie_linie": {
      const l1 = linie(s, f.l1, lagen);
      const l2 = linie(s, f.l2, lagen);
      if (!l1 || !l2) return null;
      if (m.art === "winkel") return winkelZwischen(sub(l1.b, l1.a), sub(l2.b, l2.a));
      return projektionAufGerade(l1.a, l2.a, l2.b).abstand;
    }
    default:
      return null;
  }
}

/** Abweichung eines Maßes vom Sollwert in cm (Winkel: als Bogen am Ende der kürzeren Linie). null bei ungültigen Verweisen. */
export function massAbweichung(s: Sketch, m: MassData, lagen?: Lagen): number | null {
  const ist = massIstwert(s, m, lagen);
  if (ist === null) return null;
  if (m.art !== "winkel") return Math.abs(ist - m.wert);
  let diff = Math.abs(ist - m.wert) % 360;
  if (diff > 180) diff = 360 - diff;
  const l1 = linie(s, m.refs[0], lagen);
  const l2 = linie(s, m.refs[1], lagen);
  const arm = l1 && l2 ? Math.min(abstand(l1.a, l1.b), abstand(l2.a, l2.b)) : 1;
  return ((diff * Math.PI) / 180) * arm;
}

const BEDINGUNG_NAME: Record<BedingungData["art"], string> = {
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

const MASS_NAME: Record<MassData["art"], string> = { laenge: "Länge", abstand: "Abstand", winkel: "Winkel" };

const zahl = (v: number): string => String(Math.round(v * 100) / 100).replace(".", ",");

/** Länge in cm als Text; Standard „620 cm“, die Oberfläche gibt die Einheit aus den Einstellungen mit. */
export type LaengenText = (cm: number) => string;
const cmText: LaengenText = (cm) => `${zahl(cm)} cm`;

/** Punkt oder Linie in Klartext, z. B. „Wand Nord“, „Wand (620 cm)“, „Hilfslinie (300 cm)“, „Punkt (0 / 520)“. */
export function benenneGeometrie(s: Sketch, id: string, laenge: LaengenText = cmText): string {
  const l = s.linien.get(id);
  if (l) {
    const art = l.data.art === "wand" ? "Wand" : "Hilfslinie";
    if (l.data.wand?.name) return `${art} ${l.data.wand.name}`;
    const e = linie(s, id);
    return e ? `${art} (${laenge(abstand(e.a, e.b))})` : art;
  }
  const p = s.punkte.get(id);
  if (p) return `Punkt (${zahl(p.data.x)} / ${zahl(p.data.y)})`;
  return "gelöschtes Element";
}

/** Bedingung oder Maß in Klartext, z. B. „Maß Länge 700 cm an Wand (620 cm)“ oder „Bedingung waagrecht an Wand Nord“. */
export function benenne(s: Sketch, id: string, laenge: LaengenText = cmText): string {
  const m = s.masse.get(id);
  if (m) {
    const wert = m.data.art === "winkel" ? `${zahl(m.data.wert)}°` : laenge(m.data.wert);
    return `Maß ${MASS_NAME[m.data.art]} ${wert} an ${m.data.refs.map((r) => benenneGeometrie(s, r, laenge)).join(" und ")}`;
  }
  const b = s.bedingungen.get(id);
  if (b) return `Bedingung ${BEDINGUNG_NAME[b.data.art]} an ${b.data.refs.map((r) => benenneGeometrie(s, r, laenge)).join(" und ")}`;
  return benenneGeometrie(s, id, laenge);
}

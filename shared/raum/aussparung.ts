/**
 * Aussparungen als beliebige Vielecke: Prüfungen, Istwerte der Maße und das Bearbeiten der Form
 * (Ecke einfügen/löschen, verschieben). Reine Rechnung ohne Oberfläche und ohne Löser; das Lösen
 * mit festen Maßen und Bedingungen steht in skizze.ts.
 *
 * Ecke i = `punkte[i]`, Kante i = `punkte[i]` → `punkte[(i + 1) % n]`. Längen in cm,
 * Flächenkoordinaten (y nach unten, siehe flaechen.ts).
 *
 * REGELN DER RECHNUNG (gelten in flaechen.ts, raumdaten.ts und in den Verlegeplänen gleich)
 *  - Teile einer Aussparung außerhalb der Fläche zählen nicht (Beschnitt auf die Fläche).
 *  - Überlappen sich Aussparungen (auch mit Türen, Fenstern, Inseln), zählt die Überlappung einmal
 *    (Vereinigung).
 *  - Ein sich selbst überschneidendes Vieleck wird nach der Regel gerade-ungerade gewertet und
 *    gemeldet; die Oberfläche lässt es gar nicht erst entstehen.
 */
import type { AussparungBedingung, AussparungData, AussparungMass, FlaechenRand } from "./model.ts";
import type { Punkt } from "./poly.ts";
import { abstand, flaeche, flaecheGeradeUngerade, istEinfach, rahmen, ueberdeckteFlaeche } from "./poly.ts";

/** Umschließendes Rechteck der Fläche: x von 0 bis `breite_cm`, y von 0 bis `hoehe_cm`. */
export interface FlaechenRahmen {
  breite_cm: number;
  hoehe_cm: number;
}

export const RAND_NAME: Record<FlaechenRand, string> = { links: "links", rechts: "rechts", oben: "oben", unten: "unten" };

/** Rahmen einer Fläche aus ihrem Umriss (Flächenkoordinaten beginnen bei 0/0). */
export function rahmenVonUmriss(umriss: readonly Punkt[]): FlaechenRahmen {
  const r = rahmen(umriss);
  return { breite_cm: r.maxX, hoehe_cm: r.maxY };
}

const istZahl = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Punkte einer gespeicherten Aussparung, nur gültige Koordinaten; leer, wenn es kein Vieleck ist. */
export function aussparungPunkte(a: Pick<AussparungData, "punkte"> | null | undefined): Punkt[] {
  if (!a || !Array.isArray(a.punkte)) return [];
  const aus: Punkt[] = [];
  for (const p of a.punkte) {
    if (!p || !istZahl(p.x) || !istZahl(p.y)) return [];
    aus.push({ x: p.x, y: p.y });
  }
  return aus.length >= 3 ? aus : [];
}

// ---------------------------------------------------------------- Prüfung

export type AussparungLage = "innen" | "teils" | "aussen";

export interface AussparungPruefung {
  id: string;
  name: string;
  /** false: weniger als 3 Ecken, ohne Fläche oder mit Selbstüberschneidung. */
  einfach: boolean;
  /** Lage zur Fläche: ganz darin, teils außerhalb oder ganz außerhalb. */
  lage: AussparungLage;
  /** Flächeninhalt des Vielecks für sich, cm². */
  flaeche_cm2: number;
  /** Davon innerhalb der Fläche (das zählt in der Rechnung), cm². */
  wirksam_cm2: number;
  /** ids anderer Aussparungen, die sich mit dieser überlappen. */
  ueberlappt: string[];
  /** Klartext für die Anzeige; leer, wenn alles in Ordnung ist. */
  hinweise: string[];
}

const TOL_CM2 = 1e-4;

/**
 * Prüft die Aussparungen einer Fläche. `umriss` = Umriss der Fläche. `andere` = weitere Vielecke
 * (Öffnungen, Inseln), gegen die nur die Überlappung geprüft wird.
 */
export function pruefeAussparungen(
  umriss: readonly Punkt[],
  liste: readonly Pick<AussparungData, "id" | "name" | "punkte">[],
  andere: readonly { id: string; name: string; punkte: readonly Punkt[] }[] = [],
): AussparungPruefung[] {
  const formen = liste.map((a) => ({ id: a.id, name: a.name, punkte: aussparungPunkte(a) as readonly Punkt[] }));
  const alle = [...formen, ...andere];
  return formen.map((a) => {
    const einfach = istEinfach(a.punkte);
    const eigen = a.punkte.length >= 3 ? (einfach ? flaeche(a.punkte) : flaecheGeradeUngerade(a.punkte)) : 0;
    const wirksam = a.punkte.length >= 3 ? ueberdeckteFlaeche(umriss, [a.punkte]) : 0;
    const lage: AussparungLage = wirksam <= TOL_CM2 ? "aussen" : eigen - wirksam > TOL_CM2 ? "teils" : "innen";
    const ueberlappt: string[] = [];
    const namen: string[] = [];
    if (a.punkte.length >= 3) {
      for (const b of alle) {
        if (b.id === a.id || b.punkte.length < 3) continue;
        if (ueberdeckteFlaeche(a.punkte, [b.punkte]) > TOL_CM2) {
          ueberlappt.push(b.id);
          namen.push(b.name);
        }
      }
    }
    const hinweise: string[] = [];
    const n = a.name || "Aussparung";
    if (a.punkte.length < 3) hinweise.push(`${n}: kein Vieleck (weniger als 3 Ecken), wird nicht abgezogen.`);
    else if (!einfach) hinweise.push(`${n}: Die Form überschneidet sich selbst. Gerechnet wird die tatsächlich bedeckte Fläche; bitte die Ecken ordnen.`);
    if (a.punkte.length >= 3 && lage === "aussen") hinweise.push(`${n} liegt ganz außerhalb der Fläche und wird nicht abgezogen.`);
    else if (lage === "teils") hinweise.push(`${n} ragt über die Fläche hinaus. Abgezogen wird nur der Teil innerhalb der Fläche.`);
    if (namen.length > 0) hinweise.push(`${n} überlappt ${namen.map((x) => x || "Aussparung").join(", ")}. Die Überlappung wird nur einmal abgezogen.`);
    return { id: a.id, name: a.name, einfach, lage, flaeche_cm2: eigen, wirksam_cm2: wirksam, ueberlappt, hinweise };
  });
}

/** Darf diese Form gespeichert werden? Liefert den Grund, wenn nicht; sonst null. */
export function formFehler(punkte: readonly Punkt[]): string | null {
  if (punkte.length < 3) return "Eine Aussparung braucht mindestens drei Ecken.";
  if (!(flaecheGeradeUngerade(punkte) > 1e-3)) return "Die Form hat keine Fläche.";
  if (!istEinfach(punkte)) return "Die Form würde sich selbst überschneiden.";
  return null;
}

// ---------------------------------------------------------------- Maße

/** Länge der Kante i. */
export function kantenLaenge(punkte: readonly Punkt[], kante: number): number | null {
  const a = punkte[kante];
  const b = punkte[(kante + 1) % punkte.length];
  return a && b && punkte.length >= 2 ? abstand(a, b) : null;
}

/** Abstand eines Punkts von einer Seite des Rahmens (kann negativ sein, wenn der Punkt außerhalb liegt). */
export function randAbstand(p: Punkt, rand: FlaechenRand, r: FlaechenRahmen): number {
  switch (rand) {
    case "links":
      return p.x;
    case "rechts":
      return r.breite_cm - p.x;
    case "oben":
      return p.y;
    case "unten":
      return r.hoehe_cm - p.y;
  }
}

/** Tatsächlicher Wert eines Maßes aus den Punkten; null, wenn es auf keine Kante/Ecke (mehr) zeigt. */
export function massIstwert(punkte: readonly Punkt[], m: AussparungMass, r: FlaechenRahmen): number | null {
  if (m.art === "laenge") return Number.isInteger(m.kante) ? kantenLaenge(punkte, m.kante) : null;
  if (m.art === "diagonale") {
    const a = punkte[m.von];
    const b = punkte[m.bis];
    return a && b ? abstand(a, b) : null;
  }
  const p = punkte[m.ecke];
  return p ? randAbstand(p, m.rand, r) : null;
}

/** Feste Maße, deren Wert nicht (mehr) zu den Punkten passt – z. B. nachdem sich die Fläche geändert hat. */
export function abweichendeMasse(a: Pick<AussparungData, "punkte" | "masse">, r: FlaechenRahmen, tol_cm = 0.01): AussparungMass[] {
  const punkte = aussparungPunkte(a);
  return (a.masse ?? []).filter((m) => {
    const ist = massIstwert(punkte, m, r);
    return ist === null || Math.abs(ist - m.wert_cm) > tol_cm;
  });
}

export function massZuKante(a: Pick<AussparungData, "masse">, kante: number): Extract<AussparungMass, { art: "laenge" }> | null {
  for (const m of a.masse ?? []) if (m.art === "laenge" && m.kante === kante) return m;
  return null;
}

export function massZuDiagonale(a: Pick<AussparungData, "masse">, von: number, bis: number): Extract<AussparungMass, { art: "diagonale" }> | null {
  for (const m of a.masse ?? []) if (m.art === "diagonale" && ((m.von === von && m.bis === bis) || (m.von === bis && m.bis === von))) return m;
  return null;
}

export function massZuEcke(a: Pick<AussparungData, "masse">, ecke: number, rand: FlaechenRand): Extract<AussparungMass, { art: "abstand" }> | null {
  for (const m of a.masse ?? []) if (m.art === "abstand" && m.ecke === ecke && m.rand === rand) return m;
  return null;
}

/** Klartext eines Maßes ("Länge Kante 2", "Abstand Ecke 1 von links"). */
export function massName(m: AussparungMass): string {
  if (m.art === "diagonale") return `Diagonale Ecke ${m.von + 1} – ${m.bis + 1}`;
  return m.art === "laenge" ? `Länge Kante ${m.kante + 1}` : `Abstand Ecke ${m.ecke + 1} von ${RAND_NAME[m.rand]}`;
}

export function bedingungName(b: AussparungBedingung): string {
  if (!("zu" in b)) return `Kante ${b.kante + 1} ${b.art}`;
  return `Kante ${b.kante + 1} ${b.art} zu Kante ${b.zu + 1}`;
}

/** Aussparung mit gesetztem (oder ersetztem) Maß. Die Punkte bleiben; das Lösen folgt in skizze.ts. */
export function mitMass(a: AussparungData, m: AussparungMass): AussparungData {
  const gleich = (x: AussparungMass): boolean => {
    if (x.art === "laenge") return m.art === "laenge" && x.kante === m.kante;
    if (x.art === "diagonale") return m.art === "diagonale" && ((x.von === m.von && x.bis === m.bis) || (x.von === m.bis && x.bis === m.von));
    return m.art === "abstand" && x.ecke === m.ecke && x.rand === m.rand;
  };
  return { ...a, masse: [...(a.masse ?? []).filter((x) => !gleich(x)), m] };
}

function ohneLeere(a: AussparungData): AussparungData {
  const aus: AussparungData = { ...a };
  if (aus.masse && aus.masse.length === 0) delete aus.masse;
  if (aus.bedingungen && aus.bedingungen.length === 0) delete aus.bedingungen;
  return aus;
}

export function ohneMass(a: AussparungData, massId: string): AussparungData {
  return ohneLeere({ ...a, masse: (a.masse ?? []).filter((m) => m.id !== massId) });
}

const gleicheBedingung = (x: AussparungBedingung, y: AussparungBedingung): boolean =>
  x.art === y.art && x.kante === y.kante && ("zu" in x ? x.zu : -1) === ("zu" in y ? y.zu : -1);

/** Richtungsbedingung einer Kante setzen: waagrecht, senkrecht oder null = frei (ersetzt alle Bedingungen dieser Kante). */
export function mitRichtung(a: AussparungData, kante: number, art: "waagrecht" | "senkrecht" | null): AussparungData {
  const rest = (a.bedingungen ?? []).filter((b) => b.kante !== kante);
  return ohneLeere({ ...a, bedingungen: art ? [...rest, { art, kante }] : rest });
}

export function ohneBedingung(a: AussparungData, b: AussparungBedingung): AussparungData {
  return ohneLeere({ ...a, bedingungen: (a.bedingungen ?? []).filter((x) => !gleicheBedingung(x, b)) });
}

/** Richtungsbedingung einer Kante, falls gesetzt. */
export function richtungVon(a: Pick<AussparungData, "bedingungen">, kante: number): AussparungBedingung | null {
  return (a.bedingungen ?? []).find((b) => b.kante === kante) ?? null;
}

// ---------------------------------------------------------------- Form bearbeiten

/**
 * Ecke auf der Kante `kante` einfügen (neue Ecke = Index `kante + 1`). Maß und Bedingungen der
 * geteilten Kante entfallen (die beiden neuen Kanten sind frei); alles dahinter rückt um eins.
 */
export function eckeEinfuegen(a: AussparungData, kante: number, p: Punkt): AussparungData {
  const n = a.punkte.length;
  if (!(kante >= 0 && kante < n)) return a;
  const punkte = [...a.punkte.slice(0, kante + 1), { x: p.x, y: p.y }, ...a.punkte.slice(kante + 1)];
  const k = (i: number): number => (i > kante ? i + 1 : i);
  const masse = (a.masse ?? [])
    .filter((m) => !(m.art === "laenge" && m.kante === kante))
    .map((m): AussparungMass => (m.art === "laenge" ? { ...m, kante: k(m.kante) } : m.art === "diagonale" ? { ...m, von: k(m.von), bis: k(m.bis) } : { ...m, ecke: k(m.ecke) }));
  const bedingungen = (a.bedingungen ?? [])
    .filter((b) => b.kante !== kante && !("zu" in b && b.zu === kante))
    .map((b): AussparungBedingung => ("zu" in b ? { ...b, kante: k(b.kante), zu: k(b.zu) } : { ...b, kante: k(b.kante) }));
  return ohneLeere({ ...a, punkte, masse, bedingungen });
}

/**
 * Ecke löschen (nur bei mehr als drei Ecken, sonst unverändert). Die beiden Kanten an der Ecke
 * werden zu einer; ihre Maße und Bedingungen und die Abstände der Ecke entfallen.
 */
export function eckeLoeschen(a: AussparungData, ecke: number): AussparungData {
  const n = a.punkte.length;
  if (n <= 3 || !(ecke >= 0 && ecke < n)) return a;
  const davor = (ecke - 1 + n) % n;
  const punkte = a.punkte.filter((_, i) => i !== ecke);
  const betroffen = (kante: number): boolean => kante === ecke || kante === davor;
  const k = (i: number): number => (i > ecke ? i - 1 : i);
  const masse = (a.masse ?? [])
    .filter((m) => (m.art === "laenge" ? !betroffen(m.kante) : m.art === "diagonale" ? m.von !== ecke && m.bis !== ecke : m.ecke !== ecke))
    .map((m): AussparungMass => (m.art === "laenge" ? { ...m, kante: k(m.kante) } : m.art === "diagonale" ? { ...m, von: k(m.von), bis: k(m.bis) } : { ...m, ecke: k(m.ecke) }));
  const bedingungen = (a.bedingungen ?? [])
    .filter((b) => !betroffen(b.kante) && !("zu" in b && betroffen(b.zu)))
    .map((b): AussparungBedingung => ("zu" in b ? { ...b, kante: k(b.kante), zu: k(b.zu) } : { ...b, kante: k(b.kante) }));
  return ohneLeere({ ...a, punkte, masse, bedingungen });
}

/** Rechteck als Vieleck mit vier Ecken (links oben, rechts oben, rechts unten, links unten). */
export function rechteckPunkte(x: number, y: number, breite: number, hoehe: number): Punkt[] {
  return [
    { x, y },
    { x: x + breite, y },
    { x: x + breite, y: y + hoehe },
    { x, y: y + hoehe },
  ];
}

/**
 * Aussparung einer Wandfläche auf ein Teilstück der Wand umrechnen (erben.ts): Das Teilstück
 * beginnt bei x0 und endet bei x1 der alten Fläche; dy = Änderung der größten Wandhöhe (y des
 * Bodens). Die Form bleibt, die Punkte rücken um -x0 / +dy. Längenmaße und Bedingungen bleiben;
 * Abstandsmaße gelten zur neuen Fläche: links um x0 kleiner, oben um dy größer, rechts neu vom
 * rechten Ende des Teilstücks, unten (über dem Boden) unverändert.
 */
export function aufTeilstueck(a: AussparungData, x0: number, x1: number, dy: number): AussparungData {
  const punkte = a.punkte.map((p) => ({ x: p.x - x0, y: p.y + dy }));
  const aus: AussparungData = { ...a, punkte };
  if (Array.isArray(a.masse)) {
    const masse: AussparungMass[] = [];
    for (const m of a.masse) {
      if (m.art !== "abstand") masse.push(m);
      else if (m.rand === "links") masse.push({ ...m, wert_cm: m.wert_cm - x0 });
      else if (m.rand === "oben") masse.push({ ...m, wert_cm: m.wert_cm + dy });
      else if (m.rand === "unten") masse.push(m);
      else {
        const p = punkte[m.ecke];
        if (p) masse.push({ ...m, wert_cm: x1 - x0 - p.x });
      }
    }
    aus.masse = masse;
  }
  return aus;
}

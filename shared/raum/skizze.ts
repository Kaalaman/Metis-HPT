/**
 * Dünne Anpassung der Aussparungen an den Zeichenkern (shared/sketch): Eine Aussparung wird als
 * kleine Skizze dargestellt, damit Fang, automatische Bedingungen, Maße und der Löser (planegcs)
 * des Grundrisses unverändert benutzt werden können. Reine Rechnung, ohne Oberfläche.
 *
 * ABBILDUNG (Kennungen nur innerhalb dieser Skizze)
 *   Ecke i          → Punkt  "P:<i>"
 *   Kante i         → Linie  "L:<i>" (Hilfslinie von P:i nach P:(i+1) % n)
 *   Flächenrand     → Linie  "R:links" | "R:rechts" | "R:oben" | "R:unten" auf dem umschließenden
 *                     Rechteck der Fläche, jede mit der Bedingung "fest" ("F:<rand>").
 *                     Angelegt werden nur die Seiten, auf die sich ein Abstandsmaß bezieht.
 *   Bedingung j     → Bedingung "B:<j>" (waagrecht, senkrecht, rechtwinklig, parallel)
 *   Maß             → Maß "M:<id>", treibend: "laenge" [L:i], "abstand" [P:i, R:<rand>]
 *   Diagonale       → Hilfslinie "D:<id>" von P:von nach P:bis und Maß "M:<id>" "laenge" [D:<id>]
 *
 * Der Abstand zum Rand ist im Löser ohne Vorzeichen (Abstand zur Geraden). Weil der Löser von der
 * jetzigen Lage ausgeht, bleibt die Ecke auf ihrer Seite des Rands.
 */
import { schlageBedingungenVor } from "../sketch/autoconstraints.ts";
import type { BedingungData, LinieData, MassData, PunktData, SkizzenElement } from "../sketch/model.ts";
import { BEDINGUNG, LINIE, MASS, PUNKT } from "../sketch/model.ts";
import { fromElements } from "../sketch/sketch.ts";
import type { Sketch } from "../sketch/sketch.ts";
import type { FangKontext } from "../sketch/snap.ts";
import type { LoeseStatus, Solver } from "../sketch/solver.ts";
import type { FlaechenRahmen } from "./aussparung.ts";
import { aussparungPunkte, bedingungName, formFehler, massName, mitMass } from "./aussparung.ts";
import type { AussparungBedingung, AussparungData, AussparungMass, FlaechenRand } from "./model.ts";
import type { Punkt } from "./poly.ts";

/** Kennung der Skizze (steht in jedem Element als `geschossId`). */
const G = "flaeche";

const RAND_LINIE: Record<FlaechenRand, (r: FlaechenRahmen) => [Punkt, Punkt]> = {
  links: (r) => [{ x: 0, y: 0 }, { x: 0, y: r.hoehe_cm }],
  rechts: (r) => [{ x: r.breite_cm, y: 0 }, { x: r.breite_cm, y: r.hoehe_cm }],
  oben: (r) => [{ x: 0, y: 0 }, { x: r.breite_cm, y: 0 }],
  unten: (r) => [{ x: 0, y: r.hoehe_cm }, { x: r.breite_cm, y: r.hoehe_cm }],
};

const kanteOk = (i: unknown, n: number): i is number => typeof i === "number" && Number.isInteger(i) && i >= 0 && i < n;

/** Braucht die Aussparung den Löser (hat sie feste Maße oder Bedingungen)? */
export function brauchtLoeser(a: Pick<AussparungData, "masse" | "bedingungen">): boolean {
  return (a.masse?.length ?? 0) > 0 || (a.bedingungen?.length ?? 0) > 0;
}

/** Aussparung als Skizze des Zeichenkerns (siehe Dateikopf). Verweise auf fehlende Kanten/Ecken werden übergangen. */
export function skizzeAus(a: Pick<AussparungData, "punkte" | "masse" | "bedingungen">, rahmen: FlaechenRahmen): Sketch {
  const punkte = aussparungPunkte(a);
  const n = punkte.length;
  const el: SkizzenElement[] = [];
  const punkt = (id: string, p: Punkt): void => {
    const data: PunktData = { geschossId: G, x: p.x, y: p.y };
    el.push({ id, type: PUNKT, data });
  };
  const linie = (id: string, von: string, bis: string): void => {
    const data: LinieData = { geschossId: G, a: von, b: bis, art: "hilfslinie" };
    el.push({ id, type: LINIE, data });
  };
  const bedingung = (id: string, art: BedingungData["art"], refs: string[]): void => {
    const data: BedingungData = { geschossId: G, art, refs };
    el.push({ id, type: BEDINGUNG, data });
  };
  punkte.forEach((p, i) => punkt(`P:${i}`, p));
  if (n >= 2) punkte.forEach((_, i) => linie(`L:${i}`, `P:${i}`, `P:${(i + 1) % n}`));

  (a.bedingungen ?? []).forEach((b, j) => {
    if (!kanteOk(b.kante, n)) return;
    if (!("zu" in b)) bedingung(`B:${j}`, b.art, [`L:${b.kante}`]);
    else if (kanteOk(b.zu, n) && b.zu !== b.kante) bedingung(`B:${j}`, b.art, [`L:${b.kante}`, `L:${b.zu}`]);
  });

  const raender = new Set<FlaechenRand>();
  for (const m of a.masse ?? []) {
    if (!Number.isFinite(m.wert_cm)) continue;
    let refs: string[];
    let art: MassData["art"] = m.art === "diagonale" ? "laenge" : m.art;
    if (m.art === "laenge") {
      if (!kanteOk(m.kante, n) || !(m.wert_cm > 0)) continue;
      refs = [`L:${m.kante}`];
    } else if (m.art === "diagonale") {
      if (!kanteOk(m.von, n) || !kanteOk(m.bis, n) || m.von === m.bis || !(m.wert_cm > 0)) continue;
      linie(`D:${m.id}`, `P:${m.von}`, `P:${m.bis}`);
      refs = [`D:${m.id}`];
      art = "laenge";
    } else {
      if (!kanteOk(m.ecke, n) || !(m.rand in RAND_LINIE)) continue;
      raender.add(m.rand);
      refs = [`P:${m.ecke}`, `R:${m.rand}`];
    }
    const data: MassData = { geschossId: G, art, refs, wert: Math.abs(m.wert_cm), treibend: true };
    el.push({ id: `M:${m.id}`, type: MASS, data });
  }
  for (const rand of raender) {
    const [p, q] = RAND_LINIE[rand](rahmen);
    punkt(`RP:${rand}:a`, p);
    punkt(`RP:${rand}:b`, q);
    linie(`R:${rand}`, `RP:${rand}:a`, `RP:${rand}:b`);
    bedingung(`F:${rand}`, "fest", [`R:${rand}`]);
  }
  return fromElements(el, G);
}

/** Kennungen der Skizze in Klartext ("Länge Kante 2", "Kante 1 waagrecht"). */
function benenne(a: Pick<AussparungData, "masse" | "bedingungen">, ids: readonly string[]): string[] {
  const aus: string[] = [];
  for (const id of ids) {
    let name: string | null = null;
    if (id.startsWith("M:")) {
      const m = (a.masse ?? []).find((x) => `M:${x.id}` === id);
      if (m) name = massName(m);
    } else if (id.startsWith("B:")) {
      const b = (a.bedingungen ?? [])[Number(id.slice(2))];
      if (b) name = bedingungName(b);
    } else if (id.startsWith("F:")) name = `Flächenrand ${id.slice(2)}`;
    if (name && !aus.includes(name)) aus.push(name);
  }
  return aus;
}

export interface AussparungLoesung {
  /** true = `aussparung` trägt die neuen Punkte und darf gespeichert werden. */
  ok: boolean;
  /** Bei `ok: false` die unveränderte Aussparung. */
  aussparung: AussparungData;
  status: LoeseStatus | "ohne_loeser" | "form";
  /** Klartext, warum nichts geändert wurde; leer bei Erfolg. */
  meldung: string;
  /** Überzählige Maße/Bedingungen in Klartext. */
  redundant: string[];
  /** Kennungen ("M:<id>", "B:<j>") der überzähligen Maße/Bedingungen. */
  redundantIds: string[];
  /** Verbleibende Freiheitsgrade der Form; null, wenn nicht bestimmbar. */
  freiheitsgrade: number | null;
}

export interface AussparungLoeseOptionen {
  /** Ecken, die an eine Stelle gezogen werden. */
  ziehen?: readonly { ecke: number; x: number; y: number }[];
  /** false = Form nicht auf Selbstüberschneidung prüfen (Standard: prüfen). */
  formPruefen?: boolean;
}

const runde = (v: number): number => Math.round(v * 1e4) / 1e4 + 0;

/**
 * Aussparung mit ihren festen Maßen und Bedingungen lösen. Ohne Maße und Bedingungen gehen
 * gezogene Ecken direkt an ihre Stelle (kein Löser nötig, `solver` darf null sein).
 * Nichts wird verändert, wenn der Löser keine Lösung findet oder die Form sich danach selbst
 * überschneiden würde.
 */
export function loeseAussparung(solver: Solver | null, a: AussparungData, rahmen: FlaechenRahmen, opt?: AussparungLoeseOptionen): AussparungLoesung {
  const nein = (status: AussparungLoesung["status"], meldung: string, teil?: Partial<AussparungLoesung>): AussparungLoesung => ({
    ok: false,
    aussparung: a,
    status,
    meldung,
    redundant: [],
    redundantIds: [],
    freiheitsgrade: null,
    ...teil,
  });
  const alt = aussparungPunkte(a);
  const n = alt.length;
  const ziehen = (opt?.ziehen ?? []).filter((z) => kanteOk(z.ecke, n) && Number.isFinite(z.x) && Number.isFinite(z.y));
  const fertig = (punkte: Punkt[], status: LoeseStatus, teil?: Partial<AussparungLoesung>): AussparungLoesung => {
    if (opt?.formPruefen !== false) {
      const fehler = formFehler(punkte);
      if (fehler) return nein("form", fehler);
    }
    return { ok: true, aussparung: { ...a, punkte }, status, meldung: "", redundant: [], redundantIds: [], freiheitsgrade: null, ...teil };
  };

  if (!brauchtLoeser(a)) {
    const punkte = alt.map((p) => ({ ...p }));
    for (const z of ziehen) punkte[z.ecke] = { x: runde(z.x), y: runde(z.y) };
    return fertig(punkte, "unterbestimmt", { freiheitsgrade: 2 * n });
  }
  if (!solver) return nein("ohne_loeser", "Der Löser ist noch nicht geladen.");
  const s = skizzeAus(a, rahmen);
  const r = solver.loese(s, ziehen.length > 0 ? { ziehen: ziehen.map((z) => ({ punktId: `P:${z.ecke}`, x: z.x, y: z.y })) } : undefined);
  const redundant = benenne(a, r.redundant);
  if (!r.angewendet) {
    const beteiligt = benenne(a, [...r.konflikt, ...r.verletzt]);
    const meldung =
      ziehen.length > 0 && beteiligt.length === 0
        ? "Die Ecke lässt sich nicht an diese Stelle ziehen (feste Maße oder Bedingungen stehen dagegen)."
        : beteiligt.length > 0
          ? `Das passt nicht zusammen mit: ${beteiligt.join("; ")}. Nichts wurde verändert.`
          : "Dafür gibt es keine Lösung. Nichts wurde verändert.";
    return nein(r.status, meldung, { redundant, redundantIds: [...r.redundant] });
  }
  const punkte = alt.map((p, i) => {
    const q = r.punkte.get(`P:${i}`);
    return q ? { x: runde(q.x), y: runde(q.y) } : p;
  });
  return fertig(punkte, r.status, { redundant, redundantIds: [...r.redundant], freiheitsgrade: r.freiheitsgrade });
}

/**
 * Festes Maß setzen und die Form danach lösen. Ist das Maß durch andere schon bestimmt
 * (überzählig), wird es NICHT angelegt – nichts wird still überbestimmt.
 */
export function setzeMass(solver: Solver | null, a: AussparungData, rahmen: FlaechenRahmen, m: AussparungMass): AussparungLoesung {
  const mit = mitMass(a, m);
  const r = loeseAussparung(solver, mit, rahmen);
  if (!r.ok) return { ...r, aussparung: a };
  if (r.redundantIds.includes(`M:${m.id}`)) {
    const andere = r.redundant.filter((x) => x !== massName(m));
    return {
      ...r,
      ok: false,
      aussparung: a,
      status: "ueberbestimmt",
      meldung: `${massName(m)} ist durch andere feste Maße und Bedingungen schon bestimmt${andere.length > 0 ? ` (${andere.join("; ")})` : ""}. Erst eines davon lösen.`,
    };
  }
  return r;
}

/**
 * Bedingungen aus der gezeichneten Form vorschlagen – dieselben Regeln wie beim Zeichnen von
 * Wänden (`schlageBedingungenVor`): waagrecht/senkrecht, sonst rechtwinklig oder parallel zur
 * vorherigen Kante (die letzte Kante auch zur ersten).
 */
export function vorschlagBedingungen(punkte: readonly Punkt[], toleranz_grad?: number): AussparungBedingung[] {
  const n = punkte.length;
  if (n < 3) return [];
  const aus: AussparungBedingung[] = [];
  const kante = (i: number): { id: string; a: Punkt; b: Punkt } => ({ id: `L:${i}`, a: punkte[i]!, b: punkte[(i + 1) % n]! });
  for (let i = 0; i < n; i++) {
    const k = kante(i);
    const nachbarn = i === 0 ? [] : i === n - 1 ? [kante(i - 1), kante(0)] : [kante(i - 1)];
    const vorschlaege = schlageBedingungenVor({
      geschossId: G,
      linieId: k.id,
      aId: `P:${i}`,
      bId: `P:${(i + 1) % n}`,
      a: k.a,
      b: k.b,
      nachbarn,
      ...(toleranz_grad !== undefined ? { toleranz_grad } : {}),
    });
    for (const v of vorschlaege) {
      if (v.art === "waagrecht" || v.art === "senkrecht") aus.push({ art: v.art, kante: i });
      else if ((v.art === "rechtwinklig" || v.art === "parallel") && v.refs[1]?.startsWith("L:")) aus.push({ art: v.art, kante: i, zu: Number(v.refs[1].slice(2)) });
    }
  }
  return aus;
}

/**
 * Überzählige oder unlösbare Bedingungen weglassen (Vorschläge sind kein Wunsch des Nutzers).
 * Ohne Löser entfallen alle Bedingungen außer waagrecht/senkrecht – die können sich bei einem
 * einfachen Vieleck nicht widersprechen.
 */
export function bereinigeBedingungen(solver: Solver | null, a: AussparungData, rahmen: FlaechenRahmen): AussparungData {
  const alle = a.bedingungen ?? [];
  if (alle.length === 0) return a;
  const mit = (liste: AussparungBedingung[]): AussparungData => {
    const aus: AussparungData = { ...a, bedingungen: liste };
    if (liste.length === 0) delete aus.bedingungen;
    return aus;
  };
  if (!solver) return mit(alle.filter((b) => b.art === "waagrecht" || b.art === "senkrecht"));
  let liste = alle;
  for (let runde = 0; runde < 3; runde++) {
    const r = solver.loese(skizzeAus(mit(liste), rahmen));
    if (!r.angewendet) return mit([]);
    const weg = new Set(r.redundant.filter((id) => id.startsWith("B:")).map((id) => Number(id.slice(2))));
    if (weg.size === 0) return mit(liste);
    liste = liste.filter((_, j) => !weg.has(j));
  }
  return mit(liste);
}

// ---------------------------------------------------------------- Fang

/** Kennung der Punkte, die gerade gezeichnet werden, im Fangkontext ("neu:e<i>"). */
export const NEU = "neu";

/**
 * Fangkontext des Zeichenkerns (`fange` in shared/sketch/snap.ts) für eine Fläche: Ecken und
 * Kanten des Umrisses ("rand:e<i>", "rand:k<i>") und aller übergebenen Formen
 * ("<id>:e<i>", "<id>:k<i>"). `offen` sind die schon gesetzten Punkte der Form, die gerade
 * gezeichnet wird (Kennung "neu", als offener Linienzug); ihr letzter Punkt ist der Startpunkt.
 */
export function fangKontextFlaeche(
  umriss: readonly Punkt[],
  formen: readonly { id: string; punkte: readonly Punkt[] }[],
  offen: readonly Punkt[] = [],
): FangKontext {
  const punkte: { id: string; x: number; y: number }[] = [];
  const linien: { id: string; a: Punkt; b: Punkt }[] = [];
  const ring = (id: string, p: readonly Punkt[], geschlossen: boolean): void => {
    p.forEach((q, i) => punkte.push({ id: `${id}:e${i}`, x: q.x, y: q.y }));
    const m = geschlossen ? p.length : p.length - 1;
    for (let i = 0; i < m; i++) linien.push({ id: `${id}:k${i}`, a: p[i]!, b: p[(i + 1) % p.length]! });
  };
  if (umriss.length >= 2) ring("rand", umriss, true);
  for (const f of formen) if (f.punkte.length >= 2) ring(f.id, f.punkte, true);
  if (offen.length > 0) ring(NEU, offen, false);
  const k: FangKontext = { punkte, linien };
  const start = offen[offen.length - 1];
  if (start) k.start = { x: start.x, y: start.y };
  return k;
}

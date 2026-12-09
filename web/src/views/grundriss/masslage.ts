/**
 * Lage einer Maßlinie im Plan (reine Geometrie, ohne DOM).
 *
 * Strecken-Maße (Länge, Abstand): Die Maßlinie liegt parallel zur gemessenen
 * Strecke a–b, um `versatz` cm entlang deren Normalen verschoben (rechts von
 * a→b positiv). Winkel-Maße: Bogen um den Schnittpunkt der beiden Linien mit
 * dem Radius |versatz|.
 */
import { massForm } from "../../../../shared/sketch/constraints.ts";
import {
  abstand,
  abstandZurGeradeMitVorzeichen,
  add,
  mitte,
  mul,
  normale,
  projektionAufGerade,
  richtung,
  richtungGrad,
  schnittGeraden,
  sub,
  winkelZwischen,
} from "../../../../shared/sketch/geometry.ts";
import type { Vec } from "../../../../shared/sketch/geometry.ts";
import type { MassData } from "../../../../shared/sketch/model.ts";
import { linieEnden, punktLage } from "../../../../shared/sketch/sketch.ts";
import type { Sketch } from "../../../../shared/sketch/sketch.ts";

export type MassBild =
  | {
      form: "strecke";
      /** Gemessene Punkte. */
      a: Vec;
      b: Vec;
      /** Enden der Maßlinie. */
      la: Vec;
      lb: Vec;
      text: Vec;
      /** Drehung des Texts in Grad, so gewählt, dass er nie auf dem Kopf steht. */
      textWinkel: number;
    }
  | {
      form: "bogen";
      mitte: Vec;
      radius: number;
      von: Vec;
      bis: Vec;
      /** true = Bogen läuft auf dem Bildschirm im Uhrzeigersinn von `von` nach `bis`. */
      uhrzeiger: boolean;
      text: Vec;
      textWinkel: 0;
    };

/** Abstand der Maßlinie, wenn keiner gespeichert ist (cm). */
export const STANDARD_VERSATZ_CM = 30;
const STANDARD_RADIUS_CM = 45;

function aufrecht(grad: number): number {
  let w = grad;
  if (w > 90) w -= 180;
  if (w <= -90) w += 180;
  return w;
}

/** Die gemessene Strecke eines Längen- oder Abstandsmaßes; null bei Winkeln und ungültigen Verweisen. */
export function massStrecke(s: Sketch, m: MassData): { a: Vec; b: Vec } | null {
  const f = massForm(s, m);
  if (!f || m.art === "winkel") return null;
  if (f.form === "linie") return linieEnden(s, f.linieId) ?? null;
  if (f.form === "punkt_punkt") {
    const a = punktLage(s, f.p1);
    const b = punktLage(s, f.p2);
    return a && b ? { a, b } : null;
  }
  if (f.form === "punkt_linie") {
    const a = punktLage(s, f.p);
    const l = linieEnden(s, f.l);
    return a && l ? { a, b: projektionAufGerade(a, l.a, l.b).punkt } : null;
  }
  if (f.form === "linie_linie") {
    const l1 = linieEnden(s, f.l1);
    const l2 = linieEnden(s, f.l2);
    return l1 && l2 ? { a: l1.a, b: projektionAufGerade(l1.a, l2.a, l2.b).punkt } : null;
  }
  return null;
}

/**
 * Vorgabe für den Versatz: bei einer Wand zur Raumseite hin (gegenüber dem
 * Wandkörper), sonst rechts der Strecke; bei Abständen Punkt–Linie direkt auf
 * der Messstrecke.
 */
export function standardVersatz(s: Sketch, m: MassData): number {
  if (m.art === "winkel") return STANDARD_RADIUS_CM;
  const f = massForm(s, m);
  if (f?.form === "linie") {
    const seite = s.linien.get(f.linieId)?.data.wand?.seite ?? -1;
    return -seite * STANDARD_VERSATZ_CM;
  }
  if (f?.form === "punkt_punkt") return STANDARD_VERSATZ_CM;
  return 0;
}

/** Versatz, mit dem die Maßlinie durch `cursor` läuft (zum Ziehen und beim Absetzen). */
export function versatzAus(s: Sketch, m: MassData, cursor: Vec): number | null {
  if (m.art === "winkel") {
    const f = massForm(s, m);
    if (f?.form !== "linie_linie") return null;
    const l1 = linieEnden(s, f.l1);
    const l2 = linieEnden(s, f.l2);
    if (!l1 || !l2) return null;
    const z = schnittGeraden(l1.a, l1.b, l2.a, l2.b)?.punkt ?? l1.a;
    return Math.max(5, abstand(z, cursor));
  }
  const st = massStrecke(s, m);
  if (!st || abstand(st.a, st.b) < 1e-6) return null;
  return abstandZurGeradeMitVorzeichen(cursor, st.a, st.b);
}

/** Zeichnungsdaten eines Maßes; null, wenn es sich nicht darstellen lässt. */
export function massBild(s: Sketch, m: MassData): MassBild | null {
  const versatz = m.versatz ?? standardVersatz(s, m);
  if (m.art === "winkel") {
    const f = massForm(s, m);
    if (f?.form !== "linie_linie") return null;
    const l1 = linieEnden(s, f.l1);
    const l2 = linieEnden(s, f.l2);
    if (!l1 || !l2) return null;
    const z = schnittGeraden(l1.a, l1.b, l2.a, l2.b)?.punkt ?? l1.a;
    const r = Math.max(5, Math.abs(versatz));
    const w1 = richtungGrad(sub(l1.b, l1.a));
    const ist = winkelZwischen(sub(l1.b, l1.a), sub(l2.b, l2.a));
    return {
      form: "bogen",
      mitte: z,
      radius: r,
      von: add(z, mul(richtung(w1), r)),
      bis: add(z, mul(richtung(w1 + ist), r)),
      uhrzeiger: ist >= 0,
      text: add(z, mul(richtung(w1 + ist / 2), r * 1.25)),
      textWinkel: 0,
    };
  }
  const st = massStrecke(s, m);
  if (!st) return null;
  if (abstand(st.a, st.b) < 1e-6) return null;
  const n = normale(sub(st.b, st.a));
  const la = add(st.a, mul(n, versatz));
  const lb = add(st.b, mul(n, versatz));
  return { form: "strecke", a: st.a, b: st.b, la, lb, text: mitte(la, lb), textWinkel: aufrecht(richtungGrad(sub(st.b, st.a))) };
}

/**
 * Automatische Bedingungen beim Zeichnen einer Linie (Vorschlag).
 *
 * Regeln
 * - waagrecht / senkrecht, wenn die Linie innerhalb der Toleranz so liegt.
 * - sonst rechtwinklig oder parallel zu einer Nachbarlinie (die vorherige
 *   Wand der Kette zuerst). Liegt die Linie schon waagrecht/senkrecht, wird
 *   KEIN rechtwinklig/parallel dazu vorgeschlagen: das wäre gegenüber einer
 *   ebenfalls waagrechten/senkrechten Nachbarin überbestimmt.
 * - deckungsgleich, wenn ein Ende auf einen vorhandenen Endpunkt gefangen
 *   wurde, die Linie aber einen EIGENEN Punkt bekommen hat. Verwendet die
 *   Linie den gefangenen Punkt direkt (gleiche id – der Normalfall bei
 *   Wandketten, damit Räume und Ecken zusammenhängen), entsteht nichts.
 * - punkt_auf_linie bei Fang auf eine Linie, mittig bei Fang auf den Mittelpunkt.
 *
 * Alle Vorschläge tragen `auto: true`.
 */
import type { BedingungData } from "./model.ts";
import type { FangErgebnis } from "./snap.ts";
import type { Sketch } from "./sketch.ts";
import { linieEnden, linienAnPunkt } from "./sketch.ts";
import { cross, dot, laenge, sub } from "./geometry.ts";
import type { Vec } from "./geometry.ts";

export interface LinienEingabe {
  geschossId: string;
  linieId: string;
  aId: string;
  bId: string;
  a: Vec;
  b: Vec;
  /** Fang am Anfang und am Ende der Linie, falls vorhanden. */
  fangA?: FangErgebnis;
  fangB?: FangErgebnis;
  /** Nachbarlinien in der Reihenfolge ihres Vorrangs (vorherige Wand zuerst). */
  nachbarn?: readonly { id: string; a: Vec; b: Vec }[];
  /** Winkel-Toleranz in Grad, Standard 0,5. */
  toleranz_grad?: number;
}

/** Vorschlag der Bedingungen für eine neue Linie. */
export function schlageBedingungenVor(e: LinienEingabe): BedingungData[] {
  const aus: BedingungData[] = [];
  const neu = (art: BedingungData["art"], refs: string[]): void => {
    aus.push({ geschossId: e.geschossId, art, refs, auto: true });
  };
  const d = sub(e.b, e.a);
  const lang = laenge(d);
  const sinTol = Math.sin(((e.toleranz_grad ?? 0.5) * Math.PI) / 180);

  if (lang > 1e-6) {
    if (Math.abs(d.y) / lang <= sinTol) neu("waagrecht", [e.linieId]);
    else if (Math.abs(d.x) / lang <= sinTol) neu("senkrecht", [e.linieId]);
    else {
      for (const n of e.nachbarn ?? []) {
        if (n.id === e.linieId) continue;
        const dn = sub(n.b, n.a);
        const ln = laenge(dn);
        if (ln < 1e-6) continue;
        if (Math.abs(dot(d, dn)) / (lang * ln) <= sinTol) {
          neu("rechtwinklig", [e.linieId, n.id]);
          break;
        }
        if (Math.abs(cross(d, dn)) / (lang * ln) <= sinTol) {
          neu("parallel", [e.linieId, n.id]);
          break;
        }
      }
    }
  }

  const ende = (punktId: string, fang: FangErgebnis | undefined): void => {
    if (!fang) return;
    if (fang.art === "endpunkt" && fang.punktId !== undefined && fang.punktId !== punktId) {
      neu("deckungsgleich", [punktId, fang.punktId]);
    } else if (fang.art === "linie" && fang.linieId !== undefined && fang.linieId !== e.linieId) {
      neu("punkt_auf_linie", [punktId, fang.linieId]);
    } else if (fang.art === "mittelpunkt" && fang.linieId !== undefined && fang.linieId !== e.linieId) {
      neu("mittig", [punktId, fang.linieId]);
    }
  };
  ende(e.aId, e.fangA);
  ende(e.bId, e.fangB);
  return aus;
}

/**
 * Nachbarlinien für den Vorschlag aus der Skizze: alle Linien, die an einem
 * der beiden Endpunkte hängen (Anfangspunkt zuerst = vorherige Wand der
 * Kette), dazu Linien, auf die ein Ende gefangen wurde.
 */
export function nachbarLinien(
  s: Sketch,
  eingabe: { linieId: string; aId: string; bId: string; fangA?: FangErgebnis; fangB?: FangErgebnis },
): { id: string; a: Vec; b: Vec }[] {
  const ids: string[] = [];
  const merke = (id: string | undefined): void => {
    if (id !== undefined && id !== eingabe.linieId && !ids.includes(id)) ids.push(id);
  };
  for (const punktId of [eingabe.aId, eingabe.fangA?.punktId, eingabe.bId, eingabe.fangB?.punktId]) {
    if (punktId !== undefined) for (const l of linienAnPunkt(s, punktId)) merke(l.id);
  }
  merke(eingabe.fangA?.linieId);
  merke(eingabe.fangB?.linieId);
  const aus: { id: string; a: Vec; b: Vec }[] = [];
  for (const id of ids) {
    const e = linieEnden(s, id);
    if (e) aus.push({ id, a: e.a, b: e.b });
  }
  return aus;
}

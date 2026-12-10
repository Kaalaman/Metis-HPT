/**
 * Eingabe von Länge und Winkel beim Zeichnen (Zahl tippen, Tab wechselt das
 * Feld, Enter setzt den Punkt). Ohne DOM.
 *
 * Winkel wie im Zeichenkern: Richtungswinkel in Grad, 0° = nach rechts,
 * positive Winkel drehen auf dem Bildschirm im Uhrzeigersinn (+90° = nach unten).
 */
import { abstand, add, mul, richtung, richtungGrad, sub } from "../../../../shared/sketch/geometry.ts";
import type { Vec } from "../../../../shared/sketch/geometry.ts";

export interface MassEingabe {
  feld: "laenge" | "winkel";
  /** Getippter Text; leer = Wert folgt dem Cursor. */
  laenge: string;
  winkel: string;
}

export const LEERE_EINGABE: MassEingabe = { feld: "laenge", laenge: "", winkel: "" };

export function eingabeLeer(e: MassEingabe): boolean {
  return e.laenge === "" && e.winkel === "";
}

function zahl(text: string): number | null {
  if (text === "" || text === "-" || text === ",") return null;
  const n = Number(text.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/**
 * Getippte Werte als Zahlen; null = nicht (gültig) getippt. Eine Länge ≤ 0 gilt als nicht getippt.
 * Die Länge wird in der angezeigten Einheit getippt; `cmJe` (cm je Einheit, 100 bei Metern) rechnet sie in cm um.
 */
export function eingabeWerte(e: MassEingabe, cmJe = 1): { laenge: number | null; winkel: number | null } {
  const l = zahl(e.laenge);
  return { laenge: l != null && l > 0 ? Math.round(l * cmJe * 1e9) / 1e9 : null, winkel: zahl(e.winkel) };
}

/**
 * Taste verarbeiten. Liefert den neuen Stand oder null, wenn die Taste nicht
 * zur Eingabe gehört. Ziffern, Komma/Punkt und Rücktaste ändern das aktive
 * Feld, Tab wechselt es; ein Minus ist nur am Anfang des Winkels erlaubt.
 */
export function eingabeTaste(e: MassEingabe, taste: string): MassEingabe | null {
  if (taste === "Tab") return { ...e, feld: e.feld === "laenge" ? "winkel" : "laenge" };
  const text = e[e.feld];
  let neu: string;
  if (/^[0-9]$/.test(taste)) neu = text + taste;
  else if (taste === "," || taste === ".") {
    if (text.includes(",")) return e;
    neu = (text === "" || text === "-" ? text + "0" : text) + ",";
  } else if (taste === "-") {
    if (e.feld !== "winkel" || text !== "") return e;
    neu = "-";
  } else if (taste === "Backspace") {
    if (text === "") return eingabeLeer(e) ? null : e;
    neu = text.slice(0, -1);
  } else return null;
  if (neu.length > 9) return e;
  return { ...e, [e.feld]: neu };
}

/**
 * Zielpunkt aus Startpunkt, (gefangenem) Cursor und Eingabe: getippte Werte
 * gelten exakt, nicht getippte kommen vom Cursor.
 */
export function zielAusEingabe(start: Vec, cursor: Vec, e: MassEingabe, cmJe = 1): Vec {
  const w = eingabeWerte(e, cmJe);
  if (w.laenge == null && w.winkel == null) return cursor;
  const d = sub(cursor, start);
  const winkel = w.winkel ?? (abstand(cursor, start) < 1e-9 ? 0 : richtungGrad(d));
  const lang = w.laenge ?? Math.max(0, d.x * richtung(winkel).x + d.y * richtung(winkel).y);
  const ziel = add(start, mul(richtung(winkel), lang));
  // Rundungsreste aus sin/cos entfernen (0° und 90° sollen exakt waagrecht/senkrecht sein).
  return { x: Math.round(ziel.x * 1e6) / 1e6, y: Math.round(ziel.y * 1e6) / 1e6 };
}

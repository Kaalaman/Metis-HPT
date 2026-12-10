/**
 * Kontextmenü (rechte Maustaste): Datenform der Einträge und reine Hilfen ohne DOM.
 * Die Darstellung steht in `kontextmenue.tsx`; die Ansichten liefern ihre Einträge
 * als reine Funktion (in `web/test/` geprüft) und hängen erst beim Öffnen die Handlung an.
 */

/** Ein Eintrag mit einem Wert, den die Ansicht beim Wählen ausführt. */
export interface MenuePunkt<T> {
  art: "punkt";
  text: string;
  /** Tastenkürzel zur Anzeige (z. B. "Entf", "Strg+Z"). */
  kurz?: string;
  /** Gesperrt (grau, nicht wählbar). */
  aus?: boolean;
  /** Mit Haken (z. B. eine Bedingung, die schon gesetzt ist). */
  haken?: boolean;
  /** Warnfarbe (Löschen). */
  gefahr?: boolean;
  wert: T;
}

export type MenueEintrag<T> = MenuePunkt<T> | { art: "titel"; text: string } | { art: "trenner" };

export const trenner = <T>(): MenueEintrag<T> => ({ art: "trenner" });
export const titel = <T>(text: string): MenueEintrag<T> => ({ art: "titel", text });

/** Trenner am Anfang, am Ende und doppelte Trenner entfernen; Titel ohne Punkte darunter auch. */
export function aufraeumen<T>(liste: readonly MenueEintrag<T>[]): MenueEintrag<T>[] {
  const aus: MenueEintrag<T>[] = [];
  for (let i = 0; i < liste.length; i++) {
    const e = liste[i]!;
    if (e.art === "titel") {
      const naechster = liste[i + 1];
      if (!naechster || naechster.art !== "punkt") continue;
    }
    if (e.art === "trenner" && (aus.length === 0 || aus[aus.length - 1]!.art === "trenner")) continue;
    aus.push(e);
  }
  while (aus.length && aus[aus.length - 1]!.art === "trenner") aus.pop();
  return aus;
}

/**
 * Lage des Menüs so, dass es ganz im Fenster bleibt: rechts bzw. unten zu wenig Platz →
 * links bzw. oberhalb des Zeigers öffnen; nie über den Rand hinaus.
 */
export function menueLage(zeiger: { x: number; y: number }, menue: { b: number; h: number }, fenster: { b: number; h: number }, rand = 4): { x: number; y: number } {
  let x = zeiger.x;
  let y = zeiger.y;
  if (x + menue.b > fenster.b - rand) x = Math.max(rand, zeiger.x - menue.b);
  if (y + menue.h > fenster.h - rand) y = Math.max(rand, fenster.h - rand - menue.h);
  return { x, y };
}

/** Nächster wählbarer Eintrag ab `von` in Richtung `schritt` (±1, ringsum); -1, wenn es keinen gibt. */
export function naechsterPunkt<T>(liste: readonly MenueEintrag<T>[], von: number, schritt: 1 | -1): number {
  const n = liste.length;
  for (let k = 1; k <= n; k++) {
    const i = (((von + schritt * k) % n) + n) % n;
    const e = liste[i]!;
    if (e.art === "punkt" && !e.aus) return i;
  }
  return -1;
}

/** Teil der Oberfläche, in dem mit der rechten Maustaste geklickt wurde. */
export type Bereich = "kopf" | "links" | "mitte" | "rechts";

/**
 * Teile eines Menüs (innerstes Element zuerst, dann Ansicht, dann Rahmen) mit Trennern
 * aneinanderhängen; leere Teile fallen weg, doppelte Trenner räumt `aufraeumen` ab.
 */
export function verbinde<T>(teile: readonly (readonly MenueEintrag<T>[])[]): MenueEintrag<T>[] {
  const aus: MenueEintrag<T>[] = [];
  for (const t of teile) {
    if (t.length === 0) continue;
    if (aus.length) aus.push({ art: "trenner" });
    aus.push(...t);
  }
  return aufraeumen(aus);
}

/** Werte der Punkte umsetzen (z. B. Aktion → Handlung); Titel und Trenner bleiben. */
export function mitWert<T, U>(liste: readonly MenueEintrag<T>[], f: (wert: T) => U): MenueEintrag<U>[] {
  return liste.map((e) => (e.art === "punkt" ? { ...e, wert: f(e.wert) } : e));
}

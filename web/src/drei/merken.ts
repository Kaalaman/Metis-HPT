/**
 * Was sich der Browser für die 3D-Ansichten merkt (localStorage): je Schlüssel, ob 2D oder 3D
 * gewählt ist, und die zuletzt eingestellte Kamera.
 */
import { signal } from "@preact/signals";
import { alsKamera } from "./kamera.ts";
import type { Kamera3 } from "./kamera.ts";

const MODUS = "metis.drei.modus";
const KAMERA = "metis.drei.kamera";
/** So viele Kameras bleiben höchstens gemerkt (die ältesten fallen heraus). */
const KAMERAS_MAX = 60;

function lies<T>(schluessel: string): T | null {
  try {
    const roh = localStorage.getItem(schluessel);
    return roh == null ? null : (JSON.parse(roh) as T);
  } catch {
    return null;
  }
}

function merke(schluessel: string, wert: unknown): void {
  try {
    localStorage.setItem(schluessel, JSON.stringify(wert));
  } catch {
    // Speicher voll oder gesperrt: gilt dann nur bis zum Neuladen.
  }
}

function alsVerzeichnis(w: unknown): Record<string, unknown> {
  return typeof w === "object" && w !== null && !Array.isArray(w) ? (w as Record<string, unknown>) : {};
}

// ---------- 2D oder 3D ----------

/** Schlüssel, für die 3D gewählt ist. */
const in3D = signal<Readonly<Record<string, true>>>(
  Object.fromEntries(
    Object.entries(alsVerzeichnis(lies(MODUS)))
      .filter(([, v]) => v === true)
      .map(([k]) => [k, true as const]),
  ),
);

/** true, wenn für diesen Schlüssel 3D gewählt ist (liest ein Signal – in Komponenten direkt benutzbar). */
export function ist3D(merkKey: string): boolean {
  return in3D.value[merkKey] === true;
}

export function setze3D(merkKey: string, an: boolean): void {
  if ((in3D.peek()[merkKey] === true) === an) return;
  const neu: Record<string, true> = { ...in3D.peek() };
  if (an) neu[merkKey] = true;
  else delete neu[merkKey];
  in3D.value = neu;
  merke(MODUS, neu);
}

// ---------- Kamera ----------

export function gemerkteKamera(merkKey: string): Kamera3 | null {
  return alsKamera(alsVerzeichnis(lies(KAMERA))[merkKey]);
}

/** Kamera merken; `null` vergisst sie (dann wird beim nächsten Mal wieder eingepasst). */
export function merkeKamera(merkKey: string, k: Kamera3 | null): void {
  const alle = alsVerzeichnis(lies(KAMERA));
  delete alle[merkKey];
  if (k) alle[merkKey] = k;
  const schluessel = Object.keys(alle);
  for (const s of schluessel.slice(0, Math.max(0, schluessel.length - KAMERAS_MAX))) delete alle[s];
  merke(KAMERA, alle);
}

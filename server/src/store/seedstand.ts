import { createHash } from "node:crypto";

/**
 * Seed-Stand: Woran der Server erkennt, ob sich ein Eintrag einer Seed-Datei seit dem
 * letzten Einlesen geändert hat. Gemeinsam für Materialien/Aufbauten (seed.ts) und
 * Verlegeregeln (store/verlegeregeln.ts).
 */

function sortiert(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortiert);
  if (typeof value === "object" && value !== null) {
    const quelle = value as Record<string, unknown>;
    const ziel: Record<string, unknown> = {};
    for (const key of Object.keys(quelle).sort()) ziel[key] = sortiert(quelle[key]);
    return ziel;
  }
  return value;
}

/**
 * Kanonisches JSON: Schlüssel aller Objekte sortiert, Listen in ihrer Reihenfolge, ohne
 * Leerraum. Zwei Sätze mit gleichem Inhalt ergeben denselben Text, auch wenn die Felder
 * in anderer Reihenfolge stehen.
 */
export function kanonisch(value: unknown): string {
  // Erst durch JSON schicken: So gilt genau das, was auch in der Datenbank landet
  // (undefined fällt weg).
  return JSON.stringify(sortiert(JSON.parse(JSON.stringify(value)) as unknown));
}

/** SHA-256 (hex) über das kanonische JSON eines Satzes. */
export function pruefsumme(value: unknown): string {
  return createHash("sha256").update(kanonisch(value), "utf8").digest("hex");
}

/** Was mit einem Seed-Eintrag zu tun ist, den die Datei (wieder) liefert. */
export type SeedSchritt =
  /** Unbekannte Kennung, kein Satz vorhanden: anlegen und vermerken. */
  | "anlegen"
  /** Unbekannte Kennung, aber es gibt den Satz schon (z. B. von Hand): nur vermerken, ohne Prüfsumme. */
  | "vermerken"
  /** Satz aus der Datei ersetzen (Version +1) und die Prüfsumme vermerken. */
  | "aktualisieren"
  /** Satz stimmt schon mit der Datei überein: nur die Prüfsumme vermerken. */
  | "pruefsumme"
  /** Nichts tun. */
  | "lassen";

export interface SeedLage {
  /** Steht die Kennung im Seed-Log? */
  imLog: boolean;
  /** Im Log vermerkte Prüfsumme; null = noch keine (Altbestand oder fremder Satz). */
  vermerkt: string | null;
  /** Gespeicherter Satz; undefined = gibt es nicht (nie angelegt oder gelöscht). */
  zeile: { data: string; herkunft: string; geaendert: boolean } | undefined;
}

/**
 * Die Regel für das Nachziehen, an einer Stelle für alle Seed-Arten.
 *
 * Aus der Datei nachgezogen wird ein Satz nur, wenn er noch `herkunft = 'seed'` trägt und
 * nicht geändert ist (`geaendert = 0`) UND die Prüfsumme des Dateistandes von der im
 * Seed-Log vermerkten abweicht (oder noch keine vermerkt ist – Altbestand). Geschrieben
 * wird dabei nur, wenn sich der gespeicherte Inhalt wirklich vom Dateistand unterscheidet;
 * sonst wird nur die Prüfsumme vermerkt. Vom Nutzer geänderte Sätze, Sätze anderer
 * Herkunft und gelöschte Sätze bleiben unangetastet.
 *
 * `satz` liefert den geprüften Dateistand und wird nur aufgerufen, wenn er gebraucht wird;
 * wirft die Prüfung, reicht diese Funktion den Fehler durch.
 */
export function seedSchritt<T>(lage: SeedLage, satz: () => T): { schritt: SeedSchritt; satz?: T; summe?: string } {
  if (!lage.imLog) {
    if (lage.zeile) return { schritt: "vermerken" };
    const neu = satz();
    return { schritt: "anlegen", satz: neu, summe: pruefsumme(neu) };
  }
  // Gelöscht, vom Nutzer geändert oder nicht aus dem Seed: nicht anfassen.
  if (!lage.zeile || lage.zeile.herkunft !== "seed" || lage.zeile.geaendert) return { schritt: "lassen" };
  const neu = satz();
  const summe = pruefsumme(neu);
  if (lage.vermerkt === summe) return { schritt: "lassen" };
  const gleich = kanonisch(JSON.parse(lage.zeile.data) as unknown) === kanonisch(neu);
  return { schritt: gleich ? "pruefsumme" : "aktualisieren", satz: neu, summe };
}

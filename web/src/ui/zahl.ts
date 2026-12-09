/** Zahlen und Zeitpunkte in deutscher Schreibweise. Ohne DOM, damit mit node:test prüfbar. */

/** Feste Nachkommastellen, mit Tausenderpunkt: 1234.5 → "1.234,50". */
export function fmt(n: number, nachkomma = 2): string {
  return n.toLocaleString("de-DE", { minimumFractionDigits: nachkomma, maximumFractionDigits: nachkomma });
}

/** Für Eingabefelder: ohne Tausenderpunkt, ohne überflüssige Nullen: 12.5 → "12,5". Leer bei null. */
export function fmtEingabe(n: number | null | undefined, maxNachkomma = 3): string {
  if (n == null || !Number.isFinite(n)) return "";
  return n.toLocaleString("de-DE", { useGrouping: false, minimumFractionDigits: 0, maximumFractionDigits: maxNachkomma });
}

/**
 * Eingabe lesen. Komma und Punkt gelten beide als Dezimalzeichen ("12,5" = "12.5").
 * Kommen beide vor, ist das letzte das Dezimalzeichen ("1.234,5" → 1234.5).
 * Leere oder ungültige Eingabe → null.
 */
export function parseZahl(text: string): number | null {
  let s = text.trim().replace(/[\s  ]/g, "").replace("−", "-");
  if (s === "") return null;
  const komma = s.lastIndexOf(",");
  const punkt = s.lastIndexOf(".");
  if (komma >= 0 && punkt >= 0) {
    const tausender = komma > punkt ? "." : ",";
    s = s.split(tausender).join("");
  }
  s = s.replace(",", ".");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** ISO-Zeitpunkt als "08.12.2026, 21:40". Ungültiges bleibt unverändert stehen. */
export function fmtDatum(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** "1 Stand" / "3 Stände". */
export function anzahl(n: number, einzahl: string, mehrzahl: string): string {
  return `${n} ${n === 1 ? einzahl : mehrzahl}`;
}

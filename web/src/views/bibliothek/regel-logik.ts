import {
  belegeNachZubehoerAenderung,
  bereichVon,
  massVon,
  querschnittVon,
  wertText,
  zahlVon,
  type Verlegeregel,
  type VerlegeregelBeleg,
} from "../../../../shared/verlegeregeln.ts";
import { fmtEingabe, parseZahl } from "../../ui/zahl.ts";

/**
 * Reine Logik zum Bearbeiten von Verlegeregeln (ohne DOM, mit node:test prüfbar:
 * web/test/verlegeregel-form.test.ts).
 *
 * Grundsätze: Es wird nichts vorbelegt und nichts geschätzt. Ein geleertes Feld wird null
 * (bzw. bleibt weg, wenn es das Feld am Satz nie gab) – niemals 0. Alles, was das Formular
 * nicht kennt (Zusatzfelder am Satz, am Zubehör, an Belegen, an Maßen), bleibt erhalten.
 */

type Obj = Record<string, unknown>;

function istObj(wert: unknown): wert is Obj {
  return typeof wert === "object" && wert !== null && !Array.isArray(wert);
}

export function istLeer(wert: unknown): boolean {
  return wert === undefined || wert === null || (typeof wert === "string" && wert.trim() === "");
}

/** Leerer Regelsatz zum Anlegen: nur ein Platzhalter als Produkt, sonst nichts – keine vorbelegten Werte. */
export function leereRegel(): Omit<Verlegeregel, "id"> {
  return { material_ids: [], produkt: "Neue Verlegeregel", hersteller: null, anwendung: null, zubehoer: [], hinweise: [], belege: [] };
}

/**
 * Kopie mit gesetztem Feld. Ein leerer Wert wird null, wenn es das Feld schon gab; gab es das
 * Feld nicht, bleibt es weg.
 */
export function mitWert<T extends object>(o: T, feld: string, wert: unknown): T {
  const kopie: Obj = { ...(o as Obj) };
  if (istLeer(wert)) {
    if (feld in kopie) kopie[feld] = null;
  } else kopie[feld] = wert;
  return kopie as T;
}

/** Text → getrimmter Text oder null. */
export function textOderNull(text: string): string | null {
  return text.trim() === "" ? null : text.trim();
}

/** Beliebigen gespeicherten Wert als Text für ein Textfeld (ohne Einheit); leer = "". */
export function textVon(wert: unknown): string {
  if (typeof wert === "string") return wert;
  return wertText(wert) ?? "";
}

// ---------- Zahl oder Bereich ----------

const z = (n: number): string => fmtEingabe(n, 6);

/**
 * Gespeicherten Wert für das Eingabefeld: Zahl "12,5", Bereich "1 bis 5", "ab 1", "bis 5".
 * Alles andere (Text, unerwartete Form) wird ausgeschrieben, damit sichtbar ist, was gespeichert ist.
 */
export function eingabeText(wert: unknown): string {
  if (istLeer(wert)) return "";
  const n = zahlVon(wert);
  if (n !== null) return z(n);
  const b = bereichVon(wert);
  if (b) {
    if (b.min !== null && b.max !== null) return b.min === b.max ? z(b.min) : `${z(b.min)} bis ${z(b.max)}`;
    return b.min !== null ? `ab ${z(b.min)}` : `bis ${z(b.max!)}`;
  }
  return wertText(wert) ?? "";
}

export type Gelesen = { ok: true; wert: number | { min?: number; max?: number } | null } | { ok: false; grund: string };

/**
 * Eingabe lesen: leer → null; "12,5" → Zahl; mit `bereich` zusätzlich "1 bis 5", "1–5", "1-5"
 * → { min, max }, "ab 1" → { min }, "bis 5" → { max }. Negative Werte und Text werden abgelehnt.
 */
export function leseZahlOderBereich(text: string, bereich: boolean): Gelesen {
  const t = text.trim();
  if (t === "") return { ok: true, wert: null };
  const zahl = (s: string): number | null => {
    const n = parseZahl(s);
    return n !== null && n >= 0 ? n : null;
  };
  const einzeln = zahl(t);
  if (einzeln !== null) return { ok: true, wert: einzeln };
  const nurZahl = "Bitte eine Zahl (0 oder größer) eingeben oder das Feld leeren.";
  if (!bereich) return { ok: false, grund: nurZahl };
  const mitBereich = "Bitte eine Zahl oder einen Bereich eingeben, z. B. „3“ oder „1 bis 5“.";
  const halb = /^(ab|bis)\s+(.+)$/i.exec(t);
  if (halb) {
    const n = zahl(halb[2]!);
    if (n === null) return { ok: false, grund: mitBereich };
    return { ok: true, wert: halb[1]!.toLowerCase() === "ab" ? { min: n } : { max: n } };
  }
  const teile = t.split(/\s*(?:\bbis\b|–|—|-)\s*/i);
  if (teile.length !== 2) return { ok: false, grund: mitBereich };
  const min = zahl(teile[0]!);
  const max = zahl(teile[1]!);
  if (min === null || max === null) return { ok: false, grund: mitBereich };
  if (min > max) return { ok: false, grund: "Im Bereich muss der erste Wert der kleinere sein." };
  return { ok: true, wert: min === max ? min : { min, max } };
}

/** Steht im Feld etwas, das weder Zahl noch (falls erlaubt) Bereich ist? Dann bleibt es, bis der Nutzer es ersetzt. */
export function unerwarteterWert(wert: unknown, bereich: boolean): boolean {
  if (istLeer(wert)) return false;
  if (zahlVon(wert) !== null) return false;
  return !(bereich && bereichVon(wert) !== null);
}

// ---------- Maß, Querschnitt, Verbrauch ----------

/** Maß { l_mm, b_mm } ändern; weitere Schlüssel eines vorhandenen Objekts bleiben. Sind beide Maße leer und gibt es sonst nichts: null. */
export function setzeMass(alt: unknown, teil: { l_mm?: number | null; b_mm?: number | null }): unknown {
  const basis: Obj = istObj(alt) ? { ...alt } : {};
  const m = massVon(alt);
  const neu: Obj = { ...basis, l_mm: m?.l_mm ?? null, b_mm: m?.b_mm ?? null, ...teil };
  const sonst = Object.keys(neu).some((k) => k !== "l_mm" && k !== "b_mm" && !istLeer(neu[k]));
  return neu["l_mm"] === null && neu["b_mm"] === null && !sonst ? null : neu;
}

/** Querschnitt als [b, h] ändern; beide leer → null. */
export function setzeQuerschnitt(alt: unknown, teil: { b?: number | null; h?: number | null }): unknown {
  const q = querschnittVon(alt);
  const b = teil.b !== undefined ? teil.b : (q?.b ?? null);
  const h = teil.h !== undefined ? teil.h : (q?.h ?? null);
  return b === null && h === null ? null : [b, h];
}

/** Verbrauch { wert, einheit } ändern; weitere Schlüssel bleiben. Beide leer und sonst nichts: null. */
export function setzeVerbrauch(alt: unknown, teil: { wert?: number | null; einheit?: string | null }): unknown {
  const basis: Obj = istObj(alt) ? { ...alt } : {};
  const neu: Obj = { ...basis, wert: basis["wert"] ?? null, einheit: basis["einheit"] ?? null, ...teil };
  return Object.values(neu).every(istLeer) ? null : neu;
}

// ---------- Deckmaß je Dicke ----------

export interface JeDickeZeile {
  /** Schlüssel, wie er gespeichert ist (z. B. "22"). */
  schluessel: string;
  dicke_mm: number;
  wert: unknown;
}

const DICKE = /^\d+([.,]\d+)?$/;

/**
 * Zeilen der Zuordnung Dicke → Deckmaß, nach Dicke sortiert. [] = leer.
 * null = unerwartete Form (kein Objekt mit Zahlen als Schlüsseln): wird nur angezeigt, nicht bearbeitet.
 */
export function jeDickeZeilen(wert: unknown): JeDickeZeile[] | null {
  if (istLeer(wert)) return [];
  if (!istObj(wert)) return null;
  const eintraege = Object.entries(wert);
  if (eintraege.some(([k]) => !DICKE.test(k.trim()))) return null;
  return eintraege
    .map(([k, w]) => ({ schluessel: k, dicke_mm: Number(k.trim().replace(",", ".")), wert: w }))
    .sort((a, b) => a.dicke_mm - b.dicke_mm);
}

function ausZeilen(zeilen: readonly JeDickeZeile[]): unknown {
  if (zeilen.length === 0) return null;
  const o: Obj = {};
  for (const zeile of [...zeilen].sort((a, b) => a.dicke_mm - b.dicke_mm)) o[zeile.schluessel] = zeile.wert;
  return o;
}

export type JeDickeErgebnis = { ok: true; wert: unknown } | { ok: false; grund: string };

/** Neue Zeile für eine Dicke (Maße noch leer). Abgelehnt, wenn es die Dicke schon gibt oder die Form unerwartet ist. */
export function jeDickeNeu(alt: unknown, dicke_mm: number): JeDickeErgebnis {
  const zeilen = jeDickeZeilen(alt);
  if (zeilen === null) return { ok: false, grund: "Die gespeicherte Zuordnung hat eine unerwartete Form und wird hier nicht geändert." };
  if (!(dicke_mm > 0)) return { ok: false, grund: "Bitte eine Dicke größer 0 eintragen." };
  if (zeilen.some((x) => x.dicke_mm === dicke_mm)) return { ok: false, grund: "Diese Dicke gibt es schon." };
  return { ok: true, wert: ausZeilen([...zeilen, { schluessel: String(dicke_mm), dicke_mm, wert: { l_mm: null, b_mm: null } }]) };
}

/**
 * Zeile ändern: `dicke_mm` benennt sie um, `wert` ersetzt das Maß, `entfernen` nimmt sie heraus.
 * Die letzte entfernte Zeile ergibt null.
 */
export function jeDickeAendern(
  alt: unknown,
  schluessel: string,
  aenderung: { dicke_mm?: number; wert?: unknown; entfernen?: true },
): JeDickeErgebnis {
  const zeilen = jeDickeZeilen(alt);
  if (zeilen === null) return { ok: false, grund: "Die gespeicherte Zuordnung hat eine unerwartete Form und wird hier nicht geändert." };
  const i = zeilen.findIndex((x) => x.schluessel === schluessel);
  const zeile = zeilen[i];
  if (!zeile) return { ok: false, grund: "Diese Zeile gibt es nicht mehr." };
  if (aenderung.entfernen) return { ok: true, wert: ausZeilen(zeilen.filter((_, j) => j !== i)) };
  let neu: JeDickeZeile = zeile;
  if (aenderung.dicke_mm !== undefined && aenderung.dicke_mm !== zeile.dicke_mm) {
    const d = aenderung.dicke_mm;
    if (!(d > 0)) return { ok: false, grund: "Bitte eine Dicke größer 0 eintragen." };
    if (zeilen.some((x, j) => j !== i && x.dicke_mm === d)) return { ok: false, grund: "Diese Dicke gibt es schon." };
    neu = { ...neu, schluessel: String(d), dicke_mm: d };
  }
  if ("wert" in aenderung) neu = { ...neu, wert: aenderung.wert };
  return { ok: true, wert: ausZeilen(zeilen.map((x, j) => (j === i ? neu : x))) };
}

// ---------- Zubehör und Belege ----------

export interface ZubehoerAenderung {
  regel: Verlegeregel;
  /** Verweise, die mit dem entfernten Zubehör aus den Belegen genommen wurden. */
  entfernt: { beleg: number; feld: string }[];
}

/** Zwei Zubehörteile tauschen; die Belege zeigen danach weiter auf dasselbe Zubehör. */
export function zubehoerTauschen(regel: Verlegeregel, i: number, j: number): ZubehoerAenderung {
  const a = regel.zubehoer[i];
  const b = regel.zubehoer[j];
  if (!a || !b || i === j) return { regel, entfernt: [] };
  const zubehoer = [...regel.zubehoer];
  zubehoer[i] = b;
  zubehoer[j] = a;
  const { belege, entfernt } = belegeNachZubehoerAenderung(regel.belege, regel.zubehoer.length, (alt) => (alt === i ? j : alt === j ? i : alt));
  return { regel: { ...regel, zubehoer, belege }, entfernt };
}

/** Verweise der Belege auf genau dieses Zubehör (für die Rückfrage vor dem Entfernen). */
export function verweiseAufZubehoer(regel: Pick<Verlegeregel, "belege" | "zubehoer">, i: number): { beleg: number; feld: string }[] {
  return belegeNachZubehoerAenderung(regel.belege, regel.zubehoer.length, (alt) => (alt === i ? null : alt)).entfernt;
}

/**
 * Zubehör entfernen. Verweise auf das entfernte Zubehör fallen aus den Belegen (sie stehen in
 * `entfernt`), Verweise auf spätere Zubehörteile rücken eine Stelle vor.
 */
export function zubehoerEntfernen(regel: Verlegeregel, i: number): ZubehoerAenderung {
  if (i < 0 || i >= regel.zubehoer.length) return { regel, entfernt: [] };
  const { belege, entfernt } = belegeNachZubehoerAenderung(regel.belege, regel.zubehoer.length, (alt) =>
    alt === i ? null : alt > i ? alt - 1 : alt,
  );
  return { regel: { ...regel, zubehoer: regel.zubehoer.filter((_, j) => j !== i), belege }, entfernt };
}

/**
 * "mindestversatz_mm, zubehoer[0].verbrauch" → Feldliste. Getrennt wird nur an Komma und
 * Strichpunkt, weil Feldnamen einen Zusatz in Klammern mit Leerzeichen tragen können.
 */
export function parseBelegFelder(text: string): string[] {
  const aus: string[] = [];
  for (const teil of text.split(/[,;]/)) {
    const t = teil.trim();
    if (t !== "" && !aus.includes(t)) aus.push(t);
  }
  return aus;
}

/** Hat der Beleg einen Titel oder eine Adresse? Ohne beides wird er nicht gespeichert. */
export function belegBrauchbar(b: Pick<VerlegeregelBeleg, "titel" | "url">): boolean {
  return !istLeer(b.titel) || !istLeer(b.url);
}

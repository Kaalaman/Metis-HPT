/**
 * Fotos: Dateien auf dem Server und ihre Verwendung.
 *
 * DATEIEN (Server, Tabelle `fotos`, Ordner `<DATA_DIR>/fotos`)
 * Jedes Foto wird VOR dem Hochladen im Browser verkleinert (längste Kante höchstens
 * `FOTO_KANTE_MAX`, Lage aus den Kameradaten schon eingerechnet) und kommt mit einem Vorschaubild
 * (`VORSCHAU_KANTE`). Eine Datei ändert sich nie; sie hat eine eigene Kennung und wird nur
 * entfernt, wenn nichts mehr auf sie verweist (Aufräumen beim Serverstart).
 *
 * VERWENDUNG
 *  - Im Speicherstand: Element vom Typ `foto` (`FotoData`), z. B. an einer Fläche (Wand, Boden,
 *    Decke) eines Raums. Mit vier Passpunkten wird es perspektivisch entzerrt und maßstäblich in der
 *    Flächenansicht gezeigt (shared/fotos/entzerrung.ts) – als Dokumentation, wo Leitungen liegen.
 *    Ein Foto liegt auf der fertigen Oberfläche oder auf einer Schicht des Aufbaus (`FotoData.ebene`),
 *    z. B. eines mit den sichtbaren Kabeln auf der Installationsebene und eines der fertigen Wand.
 *  - In der Bibliothek: Zeile in `bib_fotos` (Material, Aufbau, Einrichtung …).
 *
 * Diese Datei läuft in Node und im Browser (keine DOM- oder Node-Abhängigkeit).
 */

export const FOTO = "foto";

/** Erlaubte Bildarten. Der Server prüft die ersten Bytes, nicht nur die Angabe. */
export type FotoMime = "image/jpeg" | "image/png" | "image/webp";
export const FOTO_MIMES: readonly FotoMime[] = ["image/jpeg", "image/png", "image/webp"];
export const FOTO_ENDUNG: Record<FotoMime, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Längste Kante des gespeicherten Bildes in Pixel (Browser verkleinert vorher). */
export const FOTO_KANTE_MAX = 2560;
/** Längste Kante des Vorschaubildes. */
export const VORSCHAU_KANTE = 360;
/** Obergrenzen der Dateigröße nach dem Verkleinern. */
export const FOTO_BYTES_MAX = 12 * 1024 * 1024;
export const VORSCHAU_BYTES_MAX = 1024 * 1024;
export const FOTO_TITEL_MAX = 120;
export const FOTO_NOTIZ_MAX = 2000;

/** Bildart an den ersten Bytes erkennen; null = keine der erlaubten. */
export function erkenneBildart(b: Uint8Array): FotoMime | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && // RIFF
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 // WEBP
  ) return "image/webp";
  return null;
}

/** Breite und Höhe so verkleinern, dass die längste Kante höchstens `max` ist (nie vergrößern). */
export function verkleinerteMasse(breite: number, hoehe: number, max: number): { breite: number; hoehe: number } {
  const f = Math.min(1, max / Math.max(breite, hoehe, 1));
  return { breite: Math.max(1, Math.round(breite * f)), hoehe: Math.max(1, Math.round(hoehe * f)) };
}

/** Kennung eines Fotos (wie newId: 16 Zeichen a–z, 0–9). Schützt auch die Dateipfade. */
export function istFotoId(id: unknown): id is string {
  return typeof id === "string" && /^[a-z0-9]{16}$/.test(id);
}

// ---------- REST ----------

/** Angaben zu einer gespeicherten Datei. */
export interface FotoDto {
  id: string;
  mime: FotoMime;
  breite: number;
  hoehe: number;
  bytes: number;
  /** Ursprünglicher Dateiname (nur zur Anzeige). */
  dateiname: string;
  /** Aufnahmezeitpunkt, soweit bekannt (Dateidatum des Geräts); sonst null. */
  aufgenommen_am: string | null;
  von: string;
  am: string;
}

/** Körper von POST /api/fotos. Bild und Vorschau als Base64 (ohne "data:"-Vorspann). */
export interface FotoHochladen {
  bild: string;
  vorschau: string;
  breite: number;
  hoehe: number;
  dateiname?: string;
  aufgenommen_am?: string | null;
}

export type BibFotoArt = "material" | "aufbau" | "verlegeregel" | "einrichtung";
export const BIB_FOTO_ARTEN: readonly BibFotoArt[] = ["material", "aufbau", "verlegeregel", "einrichtung"];

/** Foto an einem Datensatz der Bibliothek. */
export interface BibFotoDto {
  fotoId: string;
  art: BibFotoArt;
  bibId: string;
  titel: string;
  breite: number;
  hoehe: number;
  von: string;
  am: string;
}

// ---------- Element `foto` im Speicherstand ----------

export interface Pkt {
  x: number;
  y: number;
}

/** Woran das Foto hängt. Bisher nur Flächen eines Raums. */
export type FotoZiel = { art: "flaeche"; geschossId: string; raumKey: string; flaecheKey: string };

/**
 * Passpunkt: ein Punkt im Foto (`bild`, Pixel des gespeicherten Bildes, y nach unten) und derselbe
 * Punkt auf der Fläche (`flaeche`, cm in den Koordinaten der Flächenansicht).
 */
export interface Passpunkt {
  bild: Pkt;
  flaeche: Pkt;
}

/**
 * Schicht des Aufbaus, auf der ein Foto liegt: Index in `Aufbau.schichten` und das Material dieser
 * Schicht zum Zeitpunkt der Zuordnung. Passt das Material nicht mehr (Aufbau geändert oder ein
 * anderer gewählt), gilt die Zuordnung als verwaist und wird dem Nutzer gemeldet – nie still umgehängt.
 */
export interface FotoSchicht {
  schicht: number;
  materialId: string;
}

/** Typ `foto`. */
export interface FotoData {
  /** Kennung der Datei auf dem Server. */
  datei: string;
  breite: number;
  hoehe: number;
  titel: string;
  notiz?: string;
  aufgenommen_am?: string | null;
  ziel: FotoZiel;
  /** Ebene im Aufbau der Fläche; fehlt = fertige Oberfläche (so auch alle Fotos von vor 0.31). */
  ebene?: FotoSchicht;
  /** Genau vier Passpunkte, sobald das Foto entzerrt ist; null = noch nicht ausgerichtet. */
  passpunkte: Passpunkt[] | null;
  /** In der Flächenansicht zeigen. */
  sichtbar: boolean;
  /** Deckkraft in der Flächenansicht, 0,1 … 1. */
  deckkraft: number;
}

export const STANDARD_DECKKRAFT = 0.75;

const zahl = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const pkt = (v: unknown): v is Pkt => typeof v === "object" && v !== null && zahl((v as Pkt).x) && zahl((v as Pkt).y);

/** Liest ein `foto`-Element; null, wenn die Form nicht stimmt. Fehlende freiwillige Felder bekommen Vorgaben. */
export function leseFotoData(data: unknown): FotoData | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  if (!istFotoId(d["datei"]) || !zahl(d["breite"]) || !zahl(d["hoehe"]) || (d["breite"] as number) <= 0 || (d["hoehe"] as number) <= 0) return null;
  const z = d["ziel"] as Record<string, unknown> | null | undefined;
  if (!z || z["art"] !== "flaeche" || typeof z["geschossId"] !== "string" || typeof z["raumKey"] !== "string" || typeof z["flaecheKey"] !== "string") return null;
  const pp = d["passpunkte"];
  const passpunkte =
    Array.isArray(pp) && pp.length === 4 && pp.every((p) => typeof p === "object" && p !== null && pkt((p as Passpunkt).bild) && pkt((p as Passpunkt).flaeche))
      ? (pp as Passpunkt[]).map((p) => ({ bild: { x: p.bild.x, y: p.bild.y }, flaeche: { x: p.flaeche.x, y: p.flaeche.y } }))
      : null;
  const deck = zahl(d["deckkraft"]) ? Math.min(1, Math.max(0.1, d["deckkraft"] as number)) : STANDARD_DECKKRAFT;
  const out: FotoData = {
    datei: d["datei"] as string,
    breite: d["breite"] as number,
    hoehe: d["hoehe"] as number,
    titel: typeof d["titel"] === "string" ? (d["titel"] as string) : "",
    ziel: { art: "flaeche", geschossId: z["geschossId"] as string, raumKey: z["raumKey"] as string, flaecheKey: z["flaecheKey"] as string },
    passpunkte,
    sichtbar: d["sichtbar"] !== false,
    deckkraft: deck,
  };
  if (typeof d["notiz"] === "string" && d["notiz"] !== "") out.notiz = d["notiz"] as string;
  if (typeof d["aufgenommen_am"] === "string") out.aufgenommen_am = d["aufgenommen_am"] as string;
  const e = d["ebene"] as Record<string, unknown> | null | undefined;
  if (e && typeof e === "object" && Number.isInteger(e["schicht"]) && (e["schicht"] as number) >= 0 && typeof e["materialId"] === "string") {
    out.ebene = { schicht: e["schicht"] as number, materialId: e["materialId"] as string };
  }
  return out;
}

/** Datei-Kennungen, auf die `foto`-Elemente verweisen (für das Aufräumen auf dem Server). */
export function dateiVon(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const v = (data as Record<string, unknown>)["datei"];
  return istFotoId(v) ? v : null;
}

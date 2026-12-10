import { entzerre, fotoAufloesung, homographie, rasterFuer, type Raster } from "../../shared/entzerrung.ts";
import { FOTO_KANTE_MAX, verkleinerteMasse, VORSCHAU_KANTE, type FotoDto, type FotoHochladen, type Passpunkt } from "../../shared/fotos.ts";
import { fotoUrl, ladeFotoHoch } from "./api.ts";

/**
 * Fotos im Browser: auswählen, verkleinern, hochladen und entzerrt darstellen.
 * Braucht DOM (Canvas, createImageBitmap); die Rechnung selbst steht in shared/entzerrung.ts.
 */

/** Dateiauswahl für Bilder öffnen. Auf Handy und Tablet bietet das System dabei auch die Kamera an. */
export function waehleBilder(mehrere = true): Promise<File[]> {
  return new Promise((fertig) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png,image/webp,image/heic,image/heif,image/*";
    input.multiple = mehrere;
    input.style.display = "none";
    input.addEventListener("change", () => {
      fertig([...(input.files ?? [])]);
      input.remove();
    });
    input.addEventListener("cancel", () => {
      fertig([]);
      input.remove();
    });
    document.body.append(input);
    input.click();
  });
}

function alsBlob(canvas: HTMLCanvasElement, typ: string, qualitaet?: number): Promise<Blob> {
  return new Promise((fertig, fehler) => canvas.toBlob((b) => (b ? fertig(b) : fehler(new Error("Bild konnte nicht erzeugt werden."))), typ, qualitaet));
}

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function zeichne(quelle: ImageBitmap, max: number): HTMLCanvasElement {
  const m = verkleinerteMasse(quelle.width, quelle.height, max);
  const c = document.createElement("canvas");
  c.width = m.breite;
  c.height = m.hoehe;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("Der Browser kann keine Bilder bearbeiten (Canvas fehlt).");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(quelle, 0, 0, m.breite, m.hoehe);
  return c;
}

/**
 * Datei für das Hochladen vorbereiten: Lage aus den Kameradaten übernehmen (createImageBitmap mit
 * "from-image"), auf FOTO_KANTE_MAX verkleinern, als JPEG speichern, dazu ein Vorschaubild.
 * Als Aufnahmezeit gilt das Dateidatum des Geräts (die Kameradaten werden nicht ausgelesen).
 */
export async function bereiteVor(datei: File): Promise<FotoHochladen> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(datei, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`„${datei.name}“ kann der Browser nicht als Bild lesen (z. B. HEIC: am Gerät als JPEG speichern).`);
  }
  try {
    const gross = zeichne(bitmap, FOTO_KANTE_MAX);
    const klein = zeichne(bitmap, VORSCHAU_KANTE);
    const daten: FotoHochladen = {
      bild: await base64(await alsBlob(gross, "image/jpeg", 0.86)),
      vorschau: await base64(await alsBlob(klein, "image/jpeg", 0.78)),
      breite: gross.width,
      hoehe: gross.height,
      dateiname: datei.name,
      aufgenommen_am: datei.lastModified ? new Date(datei.lastModified).toISOString() : null,
    };
    return daten;
  } finally {
    bitmap.close();
  }
}

/** Dateien nacheinander vorbereiten und hochladen. Fehler einzelner Dateien werden gesammelt. */
export async function ladeBilderHoch(dateien: readonly File[]): Promise<{ fotos: FotoDto[]; fehler: string[] }> {
  const fotos: FotoDto[] = [];
  const fehler: string[] = [];
  for (const d of dateien) {
    try {
      fotos.push(await ladeFotoHoch(await bereiteVor(d)));
    } catch (e) {
      fehler.push(e instanceof Error ? e.message : String(e));
    }
  }
  return { fotos, fehler };
}

// ---------- Entzerrtes Bild ----------

/** Pixel der gespeicherten Bilder; wenige zuletzt benutzte bleiben im Speicher. */
const quellen = new Map<string, Promise<ImageData>>();

function quelleVon(datei: string): Promise<ImageData> {
  let q = quellen.get(datei);
  if (q) {
    quellen.delete(datei);
    quellen.set(datei, q);
    return q;
  }
  q = (async () => {
    const antwort = await fetch(fotoUrl(datei, "bild"));
    if (!antwort.ok) throw new Error("Die Bilddatei fehlt auf dem Server (z. B. Projekt aus einer Datei eingelesen).");
    const bitmap = await createImageBitmap(await antwort.blob());
    const c = document.createElement("canvas");
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas fehlt.");
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return ctx.getImageData(0, 0, c.width, c.height);
  })();
  q.catch(() => quellen.delete(datei));
  quellen.set(datei, q);
  while (quellen.size > 3) quellen.delete(quellen.keys().next().value!);
  return q;
}

export interface Entzerrt {
  url: string;
  raster: Raster;
}

const fertige = new Map<string, Promise<Entzerrt>>();

/** Längste Kante des entzerrten Bildes. */
const ENTZERRT_MAX = 2400;

/**
 * Entzerrtes Bild für den Bereich der Fläche (cm), als Objekt-URL (PNG mit Durchsichtigkeit).
 * Ergebnis wird je Datei, Passpunkten und Bereich gemerkt.
 */
export function entzerrtesBild(datei: string, passpunkte: readonly Passpunkt[], bereich: { x0: number; y0: number; x1: number; y1: number }): Promise<Entzerrt> {
  const schluessel = JSON.stringify([datei, passpunkte, bereich]);
  const da = fertige.get(schluessel);
  if (da) return da;
  const p = (async (): Promise<Entzerrt> => {
    const h = homographie(
      passpunkte.map((pp) => pp.flaeche),
      passpunkte.map((pp) => pp.bild),
    );
    if (!h.ok) throw new Error(h.grund);
    const quelle = await quelleVon(datei);
    const raster = rasterFuer(bereich, ENTZERRT_MAX, fotoAufloesung(passpunkte) * 1.25);
    const daten = entzerre({ breite: quelle.width, hoehe: quelle.height, daten: quelle.data }, h.h, raster);
    const c = document.createElement("canvas");
    c.width = raster.breite;
    c.height = raster.hoehe;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Canvas fehlt.");
    ctx.putImageData(new ImageData(daten, raster.breite, raster.hoehe), 0, 0);
    const blob = await alsBlob(c, "image/png");
    return { url: URL.createObjectURL(blob), raster };
  })();
  p.catch(() => fertige.delete(schluessel));
  fertige.set(schluessel, p);
  // Ältere Fassungen derselben Datei freigeben (nach dem Ausrichten entstehen viele).
  const fremd = [...fertige.keys()].filter((k) => k !== schluessel && k.startsWith(JSON.stringify([datei]).slice(0, -1)));
  for (const k of fremd.slice(0, Math.max(0, fremd.length - 2))) {
    void fertige.get(k)?.then((e) => URL.revokeObjectURL(e.url), () => undefined);
    fertige.delete(k);
  }
  return p;
}

import { signal, type ReadonlySignal } from "@preact/signals";
import type { BibFotoArt, BibFotoDto } from "../../../shared/fotos.ts";
import { aendereBibFoto, listBibFotos, loescheBibFoto, verknuepfeBibFoto } from "../api.ts";
import { ladeBilderHoch, waehleBilder } from "../fotos.ts";
import { bestaetige, toast, toastFehler } from "../ui/index.ts";
import { beiBibFotos } from "./bib-sync.ts";

/**
 * Fotos der Bibliothek (Material, Aufbau, Einrichtung …), siehe shared/fotos.ts. Die Liste ist
 * klein und wird bei jeder Meldung `bib-fotos` des Bibliothek-Kanals ganz neu geladen.
 */

const liste = signal<readonly BibFotoDto[]>([]);
export const bibFotos: ReadonlySignal<readonly BibFotoDto[]> = liste;
/** Art und Kennung, zu der gerade hochgeladen wird; null = nichts. */
export const bibLaedtHoch = signal<string | null>(null);

let laeuft: Promise<void> | null = null;
let nochmal = false;

export function ladeBibFotos(): Promise<void> {
  if (laeuft) {
    nochmal = true;
    return laeuft;
  }
  laeuft = (async () => {
    try {
      do {
        nochmal = false;
        liste.value = await listBibFotos();
      } while (nochmal);
    } catch {
      // Server nicht erreichbar: beim nächsten Verbinden lädt die Liste neu.
    } finally {
      laeuft = null;
    }
  })();
  return laeuft;
}

beiBibFotos(() => void ladeBibFotos());

export function bibFotosVon(art: BibFotoArt, id: string): BibFotoDto[] {
  return liste.value.filter((f) => f.art === art && f.bibId === id);
}

export async function fuegeBibFotosHinzu(art: BibFotoArt, bibId: string): Promise<void> {
  const dateien = await waehleBilder(true);
  if (dateien.length === 0) return;
  bibLaedtHoch.value = `${art}:${bibId}`;
  try {
    const { fotos, fehler } = await ladeBilderHoch(dateien);
    if (fehler.length) toast(fehler.join(" "), 6000);
    for (const f of fotos) await verknuepfeBibFoto({ fotoId: f.id, art, bibId, titel: f.dateiname.replace(/\.[a-z0-9]{2,5}$/i, "") });
    await ladeBibFotos();
  } catch (e) {
    toastFehler(e);
  } finally {
    bibLaedtHoch.value = null;
  }
}

export async function benenneBibFoto(fotoId: string, titel: string): Promise<void> {
  try {
    await aendereBibFoto(fotoId, titel);
    await ladeBibFotos();
  } catch (e) {
    toastFehler(e);
  }
}

export async function entferneBibFoto(f: BibFotoDto): Promise<void> {
  const ja = await bestaetige({ titel: "Foto entfernen?", text: `„${f.titel || "Foto"}“ wird aus der Bibliothek entfernt.`, ok: "Entfernen" });
  if (!ja) return;
  try {
    await loescheBibFoto(f.fotoId);
    await ladeBibFotos();
  } catch (e) {
    toastFehler(e);
  }
}

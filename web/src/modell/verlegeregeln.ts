import { computed, signal } from "@preact/signals";
import { gewaehlteRegel, regelnFuerMaterial, type Anwendung, type VerlegeregelRecord } from "../../../shared/verlegeregeln.ts";
import * as api from "../api.ts";
import { toastFehler } from "../ui/toast.tsx";

/**
 * Verlegeregeln (recherchierte Herstellerregeln) im Browser. Gelten gemeinsam für alle
 * Projekte und werden zusammen mit der Bibliothek geladen (`ladeBibliothek` ruft
 * `ladeVerlegeregeln` auf); andere Ansichten können `ladeVerlegeregeln()` auch selbst rufen.
 *
 * Werte lesen: Die Wertfelder eines Regelsatzes sind `unknown` (verlustfrei gespeichert).
 * Zum Rechnen `zahlVon`, `bereichVon`, `massVon`, `querschnittVon` aus
 * shared/verlegeregeln.ts nehmen – sie liefern null, wenn nichts Brauchbares dasteht.
 */

/** Alle Regelsätze, sortiert nach Hersteller, Produkt, Anwendung. */
export const verlegeregeln = signal<VerlegeregelRecord[]>([]);
/** "nein" = noch nie geladen. */
export const verlegeregelnStand = signal<"nein" | "laedt" | "ja" | "fehler">("nein");
export const verlegeregelnFehler = signal("");

const jeMaterial = computed(() => {
  const index = new Map<string, VerlegeregelRecord[]>();
  for (const r of verlegeregeln.value) {
    for (const id of r.material_ids) {
      const liste = index.get(id);
      if (liste) liste.push(r);
      else index.set(id, [r]);
    }
  }
  return index;
});

/**
 * Regelsätze eines Materials; liest das Signal (Komponenten zeichnen bei Änderungen neu).
 * Mit `anwendung`: zuerst die Sätze genau dieser Anwendung, danach Sätze ohne Angabe.
 */
export function verlegeregelnFuer(materialId: string | null | undefined, anwendung?: Anwendung | null): VerlegeregelRecord[] {
  if (!materialId) return [];
  return regelnFuerMaterial(jeMaterial.value.get(materialId) ?? [], materialId, anwendung);
}

/**
 * Der für einen Verlegeplan geltende Regelsatz: der mit `regelId` gewählte, wenn er zu Material
 * und Anwendung passt; sonst der erste passende (Vorgabe). null, wenn keiner passt.
 * Verlegeplan (Räume) und Mengen/Zubehör (Material) benutzen beide diese Funktion.
 */
export function verlegeregelFuer(materialId: string | null | undefined, anwendung?: Anwendung | null, regelId?: string | null): VerlegeregelRecord | null {
  return gewaehlteRegel(verlegeregelnFuer(materialId, anwendung), regelId);
}

let laeuft: Promise<void> | null = null;

/**
 * Verlegeregeln laden. Ohne `neu` nur beim ersten Mal (danach sofort fertig); mit
 * `neu = true` frisch vom Server. Wirft nie: Fehler erscheinen als Meldung und stehen in
 * `verlegeregelnFehler`.
 */
export function ladeVerlegeregeln(neu = false): Promise<void> {
  if (laeuft) return laeuft;
  if (!neu && verlegeregelnStand.peek() === "ja") return Promise.resolve();
  if (verlegeregelnStand.peek() !== "ja") verlegeregelnStand.value = "laedt";
  laeuft = (async () => {
    try {
      verlegeregeln.value = await api.listVerlegeregeln();
      verlegeregelnStand.value = "ja";
      verlegeregelnFehler.value = "";
    } catch (e) {
      verlegeregelnFehler.value = api.fehlerText(e);
      if (verlegeregelnStand.peek() !== "ja") verlegeregelnStand.value = "fehler";
      toastFehler(e);
    } finally {
      laeuft = null;
    }
  })();
  return laeuft;
}

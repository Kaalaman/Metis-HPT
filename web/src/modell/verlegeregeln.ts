import { computed, signal } from "@preact/signals";
import {
  gewaehlteRegel,
  regelnFuerMaterial,
  verlegeregelOhneVerwaltung,
  type Anwendung,
  type Verlegeregel,
  type VerlegeregelRecord,
} from "../../../shared/verlegeregeln.ts";
import * as api from "../api.ts";
import { toastFehler } from "../ui/toast.tsx";

/**
 * Verlegeregeln (recherchierte Herstellerregeln und eigene Regelsätze) im Browser. Gelten gemeinsam für alle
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

/** Schreibende Aufrufe laufen nacheinander, damit schnelle Änderungen sich nicht überholen. */
let kette: Promise<unknown> = Promise.resolve();
function einreihen<T>(f: () => Promise<T>): Promise<T> {
  const p = kette.then(f, f);
  kette = p.catch(() => undefined);
  return p;
}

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
      // Erst offene Änderungen abwarten, sonst käme ein alter Stand zurück.
      await kette;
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

/** Wartet, bis alle laufenden Änderungen an Verlegeregeln beim Server angekommen sind (z. B. vor Export/Import). */
export function verlegeregelnGespeichert(): Promise<void> {
  return kette.then(() => undefined);
}

// ---------- Ändern (Bedienung in web/src/views/bibliothek/regel-form.tsx) ----------

const vergleich = (a: string | null, b: string | null): number => (a ?? "").localeCompare(b ?? "", "de", { sensitivity: "base" });

/** Eintrag ersetzen oder anfügen; Reihenfolge wie vom Server (Hersteller, Produkt, Anwendung, Kennung). */
function setzeRegel(r: VerlegeregelRecord): void {
  const liste = verlegeregeln.peek();
  const neu = liste.some((x) => x.id === r.id) ? liste.map((x) => (x.id === r.id ? r : x)) : [...liste, r];
  verlegeregeln.value = neu.sort(
    (a, b) =>
      vergleich(a.hersteller, b.hersteller) ||
      vergleich(a.produkt, b.produkt) ||
      vergleich(a.anwendung, b.anwendung) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** Offene Änderungen je Regelsatz: die Antwort des Servers gilt erst, wenn keine neuere unterwegs ist. */
const offen = new Map<string, number>();
const zaehle = (id: string, d: number): number => {
  const n = (offen.get(id) ?? 0) + d;
  if (n <= 0) offen.delete(id);
  else offen.set(id, n);
  return n;
};

/**
 * Regelsatz ändern: `aendere` bekommt den ganzen Satz (mit allen Zusatzfeldern, ohne
 * Verwaltungsfelder) und gibt die neue Fassung zurück. Sie wird vollständig per PUT gespeichert;
 * der Server markiert einen Stammdaten-Satz dabei als geändert. true = gespeichert.
 * Bei einem Fehler erscheint eine Meldung und die Liste wird frisch geladen.
 */
export async function regelAendern(id: string, aendere: (r: Verlegeregel) => Verlegeregel): Promise<boolean> {
  const alt = verlegeregeln.peek().find((r) => r.id === id);
  if (!alt) return false;
  const neu: Verlegeregel = { ...aendere(verlegeregelOhneVerwaltung(alt)), id };
  // Sofort anzeigen; die Antwort des Servers ersetzt den Eintrag danach.
  setzeRegel({
    ...neu,
    herkunft: alt.herkunft,
    geaendert: alt.geaendert,
    version: alt.version,
    geaendertVon: alt.geaendertVon,
    geaendertAm: alt.geaendertAm,
  });
  zaehle(id, 1);
  try {
    const antwort = await einreihen(() => api.updateVerlegeregel(id, neu));
    if (zaehle(id, -1) === 0) setzeRegel(antwort);
    return true;
  } catch (e) {
    zaehle(id, -1);
    toastFehler(e);
    void ladeVerlegeregeln(true);
    return false;
  }
}

/** Legt einen Regelsatz an (der Server vergibt die Kennung). null = fehlgeschlagen, Meldung ist gezeigt. */
export async function regelAnlegen(vorlage: Omit<Verlegeregel, "id">): Promise<VerlegeregelRecord | null> {
  try {
    const r = await einreihen(() => api.createVerlegeregel(vorlage));
    setzeRegel(r);
    return r;
  } catch (e) {
    toastFehler(e);
    return null;
  }
}

/** Löscht einen Regelsatz (ohne Rückfrage – die stellt die Oberfläche). true = gelöscht. */
export async function regelEntfernen(id: string): Promise<boolean> {
  try {
    await einreihen(() => api.deleteVerlegeregel(id));
  } catch (e) {
    toastFehler(e);
    void ladeVerlegeregeln(true);
    return false;
  }
  verlegeregeln.value = verlegeregeln.peek().filter((r) => r.id !== id);
  return true;
}

import { computed, signal } from "@preact/signals";
import {
  einrichtungOhneVerwaltung,
  einrichtungReihenfolge,
  type Einrichtung,
  type EinrichtungRecord,
} from "../../../shared/einrichtung.ts";
import * as api from "../api.ts";
import { toast, toastFehler } from "../ui/toast.tsx";
import { abgleicher, hinweisGelesen } from "./bib-sync.ts";

/**
 * Einrichtung (Möbel und Einrichtungsgegenstände) im Browser. Gilt gemeinsam für alle
 * Projekte und wird mit der Bibliothek geladen (`ladeBibliothek` ruft `ladeEinrichtung`);
 * der Grundriss ruft `ladeEinrichtung()` selbst, wenn das Möbel-Werkzeug gewählt wird.
 *
 * Live-Abgleich wie bei den Verlegeregeln: Änderungen anderer kommen über den
 * Bibliothek-Kanal (bib-sync.ts) an, die letzte gespeicherte Änderung gewinnt.
 */

export const einrichtung = signal<EinrichtungRecord[]>([]);
/** "nein" = noch nie geladen. */
export const einrichtungStand = signal<"nein" | "laedt" | "ja" | "fehler">("nein");

const index = computed(() => new Map(einrichtung.value.map((e) => [e.id, e])));

/** Eintrag zur Kennung; liest das Signal. */
export function einrichtungVon(id: string | null | undefined): EinrichtungRecord | undefined {
  return id ? index.value.get(id) : undefined;
}

let laeuft: Promise<void> | null = null;

let kette: Promise<unknown> = Promise.resolve();
function einreihen<T>(f: () => Promise<T>): Promise<T> {
  const p = kette.then(f, f);
  kette = p.catch(() => undefined);
  return p;
}

/** Laden. Ohne `neu` nur beim ersten Mal; wirft nie (Fehler als Meldung). */
export function ladeEinrichtung(neu = false): Promise<void> {
  if (laeuft) return laeuft;
  if (!neu && einrichtungStand.peek() === "ja") return Promise.resolve();
  if (einrichtungStand.peek() !== "ja") einrichtungStand.value = "laedt";
  laeuft = (async () => {
    try {
      await kette;
      abgleich.ladenBeginnt();
      abgleich.ladenFertig(await api.listEinrichtung());
      einrichtungStand.value = "ja";
    } catch (e) {
      abgleich.ladenAbgebrochen();
      if (einrichtungStand.peek() !== "ja") einrichtungStand.value = "fehler";
      toastFehler(e);
    } finally {
      laeuft = null;
    }
  })();
  return laeuft;
}

/** Wartet, bis alle laufenden Änderungen beim Server angekommen sind (vor Export/Import). */
export function einrichtungGespeichert(): Promise<void> {
  return kette.then(() => undefined);
}

function setze(r: EinrichtungRecord): void {
  const liste = einrichtung.peek();
  const neu = liste.some((x) => x.id === r.id) ? liste.map((x) => (x.id === r.id ? r : x)) : [...liste, r];
  einrichtung.value = neu.sort(einrichtungReihenfolge);
}

const offen = new Map<string, number>();
const zaehle = (id: string, d: number): number => {
  const n = (offen.get(id) ?? 0) + d;
  if (n <= 0) offen.delete(id);
  else offen.set(id, n);
  return n;
};

/** Wird gerufen, wenn jemand anderes den gewählten Eintrag gelöscht hat (setzt die Bibliothek-Ansicht). */
let beiFremdGeloescht: (id: string) => void = () => undefined;
export function setzeBeiFremdGeloescht(f: (id: string) => void): void {
  beiFremdGeloescht = f;
}

const abgleich = abgleicher<EinrichtungRecord>({
  art: "einrichtung",
  liste: einrichtung,
  geladen: () => einrichtungStand.peek() === "ja",
  offen: (id) => offen.has(id),
  sortiere: einrichtungReihenfolge,
  beiGeloescht: (r, name) => {
    beiFremdGeloescht(r.id);
    toast(`${name} hat „${r.name}“ aus der Einrichtung gelöscht`, 5000);
  },
  neuLaden: (wieder) => {
    if (laeuft) {
      if (wieder) void laeuft.then(() => ladeEinrichtung(true));
    } else if (einrichtungStand.peek() === "ja") void ladeEinrichtung(true);
  },
});

/**
 * Eintrag ändern: `aendere` bekommt den Eintrag ohne Verwaltungsfelder und gibt die neue
 * Fassung zurück; gespeichert wird vollständig per PUT. true = gespeichert.
 */
export async function einrichtungAendern(id: string, aendere: (e: Einrichtung) => Einrichtung): Promise<boolean> {
  const alt = einrichtung.peek().find((r) => r.id === id);
  if (!alt) return false;
  const neu: Einrichtung = { ...aendere(einrichtungOhneVerwaltung(alt)), id };
  setze({ ...neu, herkunft: alt.herkunft, geaendert: alt.geaendert, version: alt.version, geaendertVon: alt.geaendertVon, geaendertAm: alt.geaendertAm });
  zaehle(id, 1);
  try {
    const antwort = await einreihen(() => api.updateEinrichtung(id, neu));
    if (zaehle(id, -1) === 0) {
      setze(antwort);
      abgleich.nachholen(id);
    }
    hinweisGelesen("einrichtung", id);
    return true;
  } catch (e) {
    if (zaehle(id, -1) === 0) abgleich.nachholen(id);
    toastFehler(e);
    void ladeEinrichtung(true);
    return false;
  }
}

async function versuche<T>(aktion: () => Promise<T>): Promise<T | null> {
  try {
    return await einreihen(aktion);
  } catch (e) {
    toastFehler(e);
    return null;
  }
}

/** Legt einen Eintrag an (der Server vergibt die Kennung). */
export async function einrichtungAnlegen(vorlage: Omit<Einrichtung, "id">): Promise<EinrichtungRecord | null> {
  const r = await versuche(() => api.createEinrichtung(vorlage));
  if (r) abgleich.antwort(r);
  return r;
}

export async function einrichtungDuplizieren(id: string): Promise<EinrichtungRecord | null> {
  const r = await versuche(() => api.duplicateEinrichtung(id));
  if (r) abgleich.antwort(r);
  return r;
}

/** Löscht ohne Rückfrage (die stellt die Oberfläche). true = gelöscht. */
export async function einrichtungEntfernen(id: string): Promise<boolean> {
  const ok = await versuche(async () => {
    await api.deleteEinrichtung(id);
    return true;
  });
  if (!ok) {
    void ladeEinrichtung(true);
    return false;
  }
  einrichtung.value = einrichtung.peek().filter((r) => r.id !== id);
  return true;
}

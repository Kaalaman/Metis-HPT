import { computed, signal } from "@preact/signals";
import {
  KEIN_PRUEF_FILTER,
  loeseLink,
  neuesteVersion,
  neueSeit,
  pruefZeilen,
  sammleBibliothekPunkte,
  sammleProjektPunkte,
  zaehleZeilen,
  type AenderungenDto,
  type PrueflisteDto,
  type PruefFilter,
  type PruefPunkt,
  type PruefStatus,
  type PunktZiel,
} from "../../../../shared/pruefliste.ts";
import * as api from "../../api.ts";
import { flaechenAusElementen } from "../../modell/pruefliste.ts";
import { verlegeregelFuer, verlegeregeln } from "../../modell/verlegeregeln.ts";
import { toastFehler } from "../../ui/index.ts";
import { aufbauten, aufbauVon, ladeBibliothek, materialien, materialVon, setzeReiter, waehleAufbau, waehleMaterial } from "../bibliothek/daten.ts";
import { gewaehlteRegel } from "../bibliothek/verlegung.tsx";

/**
 * Daten der beiden Bereiche der Startseite: "Offene Punkte und Prüfliste" und
 * "Neu seit dem letzten Update". Die Rechnung selbst steht in shared/pruefliste.ts.
 */

// ---------- Aufgeklappt? (merkt sich der Browser) ----------

const MERK = "metis.start.bereiche";

function gemerkt(): { pruef: boolean; neu: boolean; todo: boolean } {
  try {
    const g = JSON.parse(localStorage.getItem(MERK) ?? "{}") as { pruef?: unknown; neu?: unknown; todo?: unknown };
    return { pruef: g.pruef === true, neu: g.neu === true, todo: g.todo !== false };
  } catch {
    return { pruef: false, neu: false, todo: true };
  }
}

const anfang = gemerkt();
/** Beide Bereiche sind anfangs zugeklappt (nur Überschrift mit Zähler). */
export const prueflisteOffen = signal(anfang.pruef);
export const aenderungenOffen = signal(anfang.neu);
/** Das To-do ist anfangs aufgeklappt: Man soll gleich etwas notieren können. */
export const todoOffen = signal(anfang.todo);

export function klappe(welcher: "pruef" | "neu" | "todo"): void {
  const s = welcher === "pruef" ? prueflisteOffen : welcher === "neu" ? aenderungenOffen : todoOffen;
  s.value = !s.value;
  try {
    localStorage.setItem(MERK, JSON.stringify({ pruef: prueflisteOffen.peek(), neu: aenderungenOffen.peek(), todo: todoOffen.peek() }));
  } catch {
    // nur Komfort
  }
}

// ---------- Prüfliste ----------

const liste = signal<PrueflisteDto | null>(null);
export const prueflisteStand = signal<"nein" | "laedt" | "ja" | "fehler">("nein");
export const prueflisteFehler = signal("");

let listeLaeuft: Promise<void> | null = null;

/** Gepflegte Liste und Stand "geprüft" vom Server holen; dazu die Bibliothek für die Punkte aus den Daten. */
export function ladePruefliste(): Promise<void> {
  if (listeLaeuft) return listeLaeuft;
  if (prueflisteStand.peek() !== "ja") prueflisteStand.value = "laedt";
  listeLaeuft = (async () => {
    try {
      const [dto] = await Promise.all([api.ladePruefliste(), ladeBibliothek()]);
      liste.value = dto;
      prueflisteStand.value = "ja";
      prueflisteFehler.value = "";
    } catch (e) {
      prueflisteFehler.value = api.fehlerText(e);
      if (prueflisteStand.peek() !== "ja") prueflisteStand.value = "fehler";
    } finally {
      listeLaeuft = null;
    }
  })();
  return listeLaeuft;
}

/** Meldungen des Servers zur Datei docs/offene-punkte.json. */
export const dateiFehler = computed<string[]>(() => liste.value?.fehler ?? []);

const bibliothekPunkte = computed<PruefPunkt[]>(() =>
  sammleBibliothekPunkte({ materialien: materialien.value, aufbauten: aufbauten.value, verlegeregeln: verlegeregeln.value }),
);

/** Punkte aus dem zuletzt untersuchten Speicherstand. */
interface ProjektStand {
  saveId: string;
  stand: "laedt" | "ja" | "fehler";
  punkte: PruefPunkt[];
  fehler: string;
}
export const projektStand = signal<ProjektStand | null>(null);

let projektLauf = 0;

/**
 * Speicherstand untersuchen (Flächen ohne Aufbau, Verlegepläne mit Hinweisen, "neu, bitte prüfen").
 * Die Elemente kommen über den Export des Speicherstands; geöffnet wird er dafür nicht.
 * Ohne `neu` wird ein schon untersuchter Speicherstand nicht noch einmal geholt.
 */
export async function ladeProjektPunkte(saveId: string | null, neu = false): Promise<void> {
  if (!saveId) {
    projektLauf++;
    projektStand.value = null;
    return;
  }
  const alt = projektStand.peek();
  if (!neu && alt?.saveId === saveId && alt.stand !== "fehler") return;
  const lauf = ++projektLauf;
  projektStand.value = { saveId, stand: "laedt", punkte: alt?.saveId === saveId ? alt.punkte : [], fehler: "" };
  try {
    const [datei] = await Promise.all([api.exportSave(saveId), ladeBibliothek()]);
    if (lauf !== projektLauf) return;
    const elemente = datei.projekt.saves[0]?.elements ?? [];
    const flaechen = flaechenAusElementen(
      elemente,
      (id) => aufbauVon(id),
      (id) => materialVon(id),
      (materialId, art, regelId) => verlegeregelFuer(materialId, art, regelId),
    );
    projektStand.value = { saveId, stand: "ja", punkte: sammleProjektPunkte({ saveId, flaechen, tiefeLinks: true }), fehler: "" };
  } catch (e) {
    if (lauf !== projektLauf) return;
    projektStand.value = { saveId, stand: "fehler", punkte: [], fehler: api.fehlerText(e) };
  }
}

/** Alle Punkte mit ihrem Stand: gepflegte Liste, dann Bibliothek, dann Speicherstand. */
export const zeilen = computed(() =>
  pruefZeilen(liste.value?.punkte ?? [], [...bibliothekPunkte.value, ...(projektStand.value?.punkte ?? [])], liste.value?.status ?? []),
);
export const zaehler = computed(() => zaehleZeilen(zeilen.value));

export const filter = signal<PruefFilter>(KEIN_PRUEF_FILTER);
export function setzeFilter(teil: Partial<PruefFilter>): void {
  filter.value = { ...filter.peek(), ...teil };
}

function setzeStatusLokal(s: PruefStatus): void {
  const l = liste.peek();
  if (!l) return;
  liste.value = { ...l, status: l.status.some((x) => x.id === s.id) ? l.status.map((x) => (x.id === s.id ? s : x)) : [...l.status, s] };
}

/** Abhaken, wieder öffnen oder nur die Notiz ändern (dann `geprueft` unverändert übergeben). */
export async function setzeStatus(punkt: PruefPunkt, geprueft: boolean, notiz?: string): Promise<boolean> {
  try {
    setzeStatusLokal(await api.setzePruefstatus({ id: punkt.id, geprueft, notiz, merkmal: punkt.merkmal ?? null }));
    return true;
  } catch (e) {
    toastFehler(e);
    return false;
  }
}

// ---------- Links ----------

/** Projekt und Speicherstand, in denen projektbezogene Links aufgelöst werden. */
export interface LinkWahl {
  projektId: string | null;
  saveId: string | null;
}

export function hrefVon(link: string | null, wahl: LinkWahl): string | null {
  return loeseLink(link, wahl);
}

/** Vor dem Sprung in die Bibliothek den Datensatz auswählen, damit er dort gleich offen ist. */
export function waehleZiel(ziel: PunktZiel | undefined): void {
  if (!ziel) return;
  if (ziel.art === "material") {
    if (ziel.id) waehleMaterial(ziel.id);
    else setzeReiter("mat");
  } else if (ziel.art === "aufbau") {
    if (ziel.id) waehleAufbau(ziel.id);
    else setzeReiter("auf");
  } else {
    setzeReiter("vr");
    if (ziel.id) gewaehlteRegel.value = ziel.id;
  }
}

// ---------- Änderungsprotokoll ----------

export const aenderungen = signal<AenderungenDto | null>(null);
export const aenderungenStand = signal<"nein" | "laedt" | "ja" | "fehler">("nein");
export const aenderungenFehler = signal("");

let aenderungenLaeuft: Promise<void> | null = null;

export function ladeAenderungen(): Promise<void> {
  if (aenderungenLaeuft) return aenderungenLaeuft;
  if (aenderungenStand.peek() !== "ja") aenderungenStand.value = "laedt";
  aenderungenLaeuft = api
    .ladeAenderungen()
    .then(
      (dto) => {
        aenderungen.value = dto;
        aenderungenStand.value = "ja";
        aenderungenFehler.value = "";
      },
      (e) => {
        aenderungenFehler.value = api.fehlerText(e);
        if (aenderungenStand.peek() !== "ja") aenderungenStand.value = "fehler";
      },
    )
    .finally(() => {
      aenderungenLaeuft = null;
    });
  return aenderungenLaeuft;
}

/** Versionen, die der gewählte Nutzer noch nicht als gelesen markiert hat. */
export const neueVersionen = computed(() => {
  const a = aenderungen.value;
  return a ? neueSeit(a.versionen, a.gesehen) : [];
});
export const neueEintraege = computed(() => neueVersionen.value.reduce((n, v) => n + v.eintraege.length, 0));
/** true, wenn es nichts Ungelesenes gibt (auch beim allerersten Besuch erst nach "als gelesen markieren"). */
export const allesGelesen = computed(() => {
  const a = aenderungen.value;
  const neueste = a ? neuesteVersion(a.versionen) : null;
  return !a || neueste === null || a.gesehen === neueste || neueVersionen.value.length === 0;
});

/** Merkt für den gewählten Namen die neueste Version des Protokolls als gelesen. */
export async function alsGelesenMarkieren(): Promise<void> {
  const a = aenderungen.peek();
  const neueste = a ? neuesteVersion(a.versionen) : null;
  if (!a || neueste === null) return;
  try {
    const { gesehen } = await api.setzeAenderungenGesehen(neueste);
    aenderungen.value = { ...a, gesehen };
  } catch (e) {
    toastFehler(e);
  }
}

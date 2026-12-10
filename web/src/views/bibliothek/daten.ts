import { computed, signal } from "@preact/signals";
import type { LibraryImportResult } from "../../../../shared/api.ts";
import type { Aufbau, AufbauRecord, Flaechenart, Material, MaterialRecord } from "../../../../shared/library.ts";
import * as api from "../../api.ts";
import { abgleicher, hinweisGelesen } from "../../modell/bib-sync.ts";
import { einrichtungGespeichert, ladeEinrichtung } from "../../modell/einrichtung.ts";
import { ladeVerlegeregeln, verlegeregelnGespeichert } from "../../modell/verlegeregeln.ts";
import { geheZu } from "../../state.ts";
import { bestaetige, toast, toastFehler } from "../../ui/index.ts";
import { leeresMaterial, ohneVerwaltung } from "./logik.ts";

/**
 * Daten der Materialbibliothek (gemeinsam für alle Projekte) und die Auswahl der Ansicht.
 * Andere Ansichten nutzen `materialien`, `aufbauten`, `materialVon`, `aufbauVon`,
 * `ladeBibliothek` sowie `zeigeMaterial` / `zeigeAufbau` zum Hineinspringen.
 *
 * Live-Abgleich: Speichert jemand anderes ein Material oder einen Aufbau, kommt der Datensatz
 * über den Bibliothek-Kanal (modell/bib-sync.ts) sofort hier an – auch wenn gerade ein Projekt
 * oder die Startseite offen ist. Die letzte gespeicherte Änderung gewinnt.
 */

// ---------- Daten ----------

export const materialien = signal<MaterialRecord[]>([]);
export const aufbauten = signal<AufbauRecord[]>([]);
/** "nein" = noch nie geladen. */
export const bibliothekStand = signal<"nein" | "laedt" | "ja" | "fehler">("nein");
export const bibliothekFehler = signal("");

const materialIndex = computed(() => new Map(materialien.value.map((m) => [m.id, m])));
const aufbauIndex = computed(() => new Map(aufbauten.value.map((a) => [a.id, a])));

/** Material zur Kennung; liest das Signal (Komponenten zeichnen bei Änderungen neu). */
export function materialVon(id: string | null | undefined): MaterialRecord | undefined {
  return id ? materialIndex.value.get(id) : undefined;
}

export function aufbauVon(id: string | null | undefined): AufbauRecord | undefined {
  return id ? aufbauIndex.value.get(id) : undefined;
}

/** Schreibende Aufrufe laufen nacheinander, damit schnelle Änderungen sich nicht überholen. */
let kette: Promise<unknown> = Promise.resolve();
function einreihen<T>(f: () => Promise<T>): Promise<T> {
  const p = kette.then(f, f);
  kette = p.catch(() => undefined);
  return p;
}

let laeuft: Promise<void> | null = null;

/**
 * Bibliothek laden. Ohne `neu` nur beim ersten Mal (danach sofort fertig);
 * mit `neu = true` frisch vom Server. Fehler erscheinen als Meldung.
 */
export function ladeBibliothek(neu = false): Promise<void> {
  if (laeuft) return laeuft;
  if (!neu && bibliothekStand.peek() === "ja") return Promise.resolve();
  if (bibliothekStand.peek() !== "ja") bibliothekStand.value = "laedt";
  laeuft = (async () => {
    try {
      // Erst offene Änderungen abwarten, sonst käme ein alter Stand zurück.
      await kette;
      // Die Verlegeregeln gehören zur Bibliothek und werden mitgeladen; ein Fehler dort
      // (eigene Meldung) hält Materialien und Aufbauten nicht auf.
      // Meldungen anderer, die während des Ladens eintreffen, werden danach noch einmal eingespielt.
      materialAbgleich.ladenBeginnt();
      aufbauAbgleich.ladenBeginnt();
      const [m, a] = await Promise.all([api.listMaterials(), api.listAssemblies(), ladeVerlegeregeln(true), ladeEinrichtung(true)]);
      materialAbgleich.ladenFertig(m);
      aufbauAbgleich.ladenFertig(a);
      bibliothekStand.value = "ja";
      bibliothekFehler.value = "";
    } catch (e) {
      materialAbgleich.ladenAbgebrochen();
      aufbauAbgleich.ladenAbgebrochen();
      bibliothekFehler.value = api.fehlerText(e);
      if (bibliothekStand.peek() !== "ja") bibliothekStand.value = "fehler";
      toastFehler(e);
    } finally {
      laeuft = null;
    }
  })();
  return laeuft;
}

function setzeMaterial(m: MaterialRecord): void {
  const liste = materialien.peek();
  materialien.value = liste.some((x) => x.id === m.id) ? liste.map((x) => (x.id === m.id ? m : x)) : [...liste, m];
}

function setzeAufbau(a: AufbauRecord): void {
  const liste = aufbauten.peek();
  aufbauten.value = liste.some((x) => x.id === a.id) ? liste.map((x) => (x.id === a.id ? a : x)) : [...liste, a];
}

/** Offene Änderungen je Eintrag: die Antwort des Servers gilt erst, wenn keine neuere unterwegs ist. */
const offen = new Map<string, number>();
const zaehle = (id: string, d: number) => {
  const n = (offen.get(id) ?? 0) + d;
  if (n <= 0) offen.delete(id);
  else offen.set(id, n);
  return n;
};

/** Neu laden, wenn der Bibliothek-Kanal es verlangt (Import eines anderen, Verbindung war unterbrochen). */
function neuLaden(wieder: boolean): void {
  if (laeuft) {
    if (wieder) void laeuft.then(() => ladeBibliothek(true));
  } else if (bibliothekStand.peek() === "ja") void ladeBibliothek(true);
}

/** Anbindung an den Bibliothek-Kanal: Änderungen anderer mit Versionsvergleich einspielen. */
const materialAbgleich = abgleicher<MaterialRecord>({
  art: "material",
  liste: materialien,
  geladen: () => bibliothekStand.peek() === "ja",
  offen: (id) => offen.has(id),
  beiGeloescht: (m, name) => {
    if (gewaehltesMaterial.peek() === m.id) waehleMaterial(null);
    toast(`${name} hat das Material „${m.name}“ gelöscht`, 5000);
  },
  neuLaden,
});
const aufbauAbgleich = abgleicher<AufbauRecord>({
  art: "aufbau",
  liste: aufbauten,
  geladen: () => bibliothekStand.peek() === "ja",
  offen: (id) => offen.has(id),
  beiGeloescht: (a, name) => {
    if (gewaehlterAufbau.peek() === a.id) waehleAufbau(null);
    toast(`${name} hat den Aufbau „${a.name}“ gelöscht`, 5000);
  },
  // Das Neuladen stößt schon der Abgleich der Materialien an.
  neuLaden: () => undefined,
});

function verwaltungVon<T extends MaterialRecord | AufbauRecord>(r: T) {
  return {
    herkunft: r.herkunft,
    geaendert: r.geaendert,
    version: r.version,
    geaendertVon: r.geaendertVon,
    geaendertAm: r.geaendertAm,
  };
}

/**
 * Material ändern: `aendere` bekommt das ganze Material (mit allen Zusatzfeldern) und gibt
 * die neue Fassung zurück. Es wird vollständig per PUT gespeichert. true = gespeichert.
 */
export async function materialAendern(id: string, aendere: (m: Material) => Material): Promise<boolean> {
  const alt = materialIndex.peek().get(id);
  if (!alt) return false;
  const neu: Material = { ...aendere(ohneVerwaltung(alt) as Material), id };
  // Sofort anzeigen; die Antwort des Servers ersetzt den Eintrag danach.
  setzeMaterial({ ...neu, ...verwaltungVon(alt) } as MaterialRecord);
  zaehle(id, 1);
  try {
    const antwort = await einreihen(() => api.updateMaterial(id, neu));
    if (zaehle(id, -1) === 0) {
      setzeMaterial(antwort);
      // Was andere inzwischen gespeichert haben, gilt, wenn es neuer ist (letzte Änderung gewinnt).
      materialAbgleich.nachholen(id);
    }
    hinweisGelesen("material", id);
    return true;
  } catch (e) {
    if (zaehle(id, -1) === 0) materialAbgleich.nachholen(id);
    toastFehler(e);
    void ladeBibliothek(true);
    return false;
  }
}

export async function aufbauAendern(id: string, aendere: (a: Aufbau) => Aufbau): Promise<boolean> {
  const alt = aufbauIndex.peek().get(id);
  if (!alt) return false;
  const neu: Aufbau = { ...aendere(ohneVerwaltung(alt) as Aufbau), id };
  setzeAufbau({ ...neu, ...verwaltungVon(alt) });
  zaehle(id, 1);
  try {
    const antwort = await einreihen(() => api.updateAssembly(id, neu));
    if (zaehle(id, -1) === 0) {
      setzeAufbau(antwort);
      aufbauAbgleich.nachholen(id);
    }
    hinweisGelesen("aufbau", id);
    return true;
  } catch (e) {
    if (zaehle(id, -1) === 0) aufbauAbgleich.nachholen(id);
    toastFehler(e);
    void ladeBibliothek(true);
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

/** Legt ein leeres Material an (nur Name und Kategorie) und wählt es aus. */
export async function materialAnlegen(): Promise<MaterialRecord | null> {
  const m = await versuche(() => api.createMaterial(leeresMaterial()));
  if (!m) return null;
  materialAbgleich.antwort(m);
  waehleMaterial(m.id);
  toast("Material angelegt. Alle Werte sind noch leer.");
  return m;
}

export async function materialDuplizieren(id: string): Promise<MaterialRecord | null> {
  const m = await versuche(() => api.duplicateMaterial(id));
  if (!m) return null;
  materialAbgleich.antwort(m);
  waehleMaterial(m.id);
  toast("Material dupliziert");
  return m;
}

/** Löscht nach Rückfrage. Wird das Material noch verwendet, erklärt ein Fenster warum es bleibt. */
export async function materialLoeschen(id: string): Promise<boolean> {
  const m = materialIndex.peek().get(id);
  if (!m) return false;
  const ja = await bestaetige({
    titel: `Material „${m.name}“ löschen?`,
    text: "Die Bibliothek gilt für alle Projekte. Das Löschen lässt sich nicht rückgängig machen. Tipp: vorher die Bibliothek exportieren.",
    ok: "Löschen",
  });
  if (!ja) return false;
  try {
    await einreihen(() => api.deleteMaterial(id));
  } catch (e) {
    if (e instanceof api.ApiFehler && e.status === 409) {
      await bestaetige({
        titel: "Das Material wird noch verwendet",
        text: `${e.message} Entferne es zuerst aus den Schichten dieser Aufbauten oder lösche die Aufbauten.`,
        ok: "Verstanden",
        abbrechen: "Schließen",
      });
    } else toastFehler(e);
    return false;
  }
  materialien.value = materialien.peek().filter((x) => x.id !== id);
  if (gewaehltesMaterial.peek() === id) waehleMaterial(null);
  toast("Material gelöscht");
  return true;
}

export async function aufbauAnlegen(flaechenart: Flaechenart = "boden"): Promise<AufbauRecord | null> {
  const a = await versuche(() => api.createAssembly({ name: "Neuer Aufbau", flaechenart, schichten: [], hinweis: null }));
  if (!a) return null;
  aufbauAbgleich.antwort(a);
  waehleAufbau(a.id);
  toast("Aufbau angelegt. Schichten fügst du rechts hinzu.");
  return a;
}

export async function aufbauDuplizieren(id: string): Promise<AufbauRecord | null> {
  const a = await versuche(() => api.duplicateAssembly(id));
  if (!a) return null;
  aufbauAbgleich.antwort(a);
  waehleAufbau(a.id);
  toast("Aufbau dupliziert");
  return a;
}

export async function aufbauLoeschen(id: string): Promise<boolean> {
  const a = aufbauIndex.peek().get(id);
  if (!a) return false;
  const ja = await bestaetige({
    titel: `Aufbau „${a.name}“ löschen?`,
    text: "Die Bibliothek gilt für alle Projekte. Flächen, die diesen Aufbau verwenden, verlieren ihn. Das lässt sich nicht rückgängig machen.",
    ok: "Löschen",
  });
  if (!ja) return false;
  const ok = await versuche(async () => {
    await api.deleteAssembly(id);
    return true;
  });
  if (!ok) return false;
  aufbauten.value = aufbauten.peek().filter((x) => x.id !== id);
  if (gewaehlterAufbau.peek() === id) waehleAufbau(null);
  toast("Aufbau gelöscht");
  return true;
}

// ---------- Import und Export ----------

/** Ergebnis des letzten Imports, für die Anzeige in der linken Spalte. */
export const importErgebnis = signal<LibraryImportResult | null>(null);

export async function bibliothekExportieren(): Promise<void> {
  try {
    await kette;
    await verlegeregelnGespeichert();
    await einrichtungGespeichert();
    await api.bibliothekHerunterladen();
  } catch (e) {
    toastFehler(e);
  }
}

/** Datei wählen und einspielen. "alle" überschreibt vorhandene Einträge gleicher Kennung (mit Rückfrage). */
export async function bibliothekImportieren(modus: "neu" | "alle"): Promise<void> {
  try {
    if (modus === "alle") {
      const ja = await bestaetige({
        titel: "Vorhandene Einträge überschreiben?",
        text: "Einträge mit gleicher Kennung werden durch die Fassung aus der Datei ersetzt – für alle Projekte. Tipp: vorher exportieren.",
        ok: "Datei wählen",
      });
      if (!ja) return;
    }
    await kette;
    await verlegeregelnGespeichert();
    await einrichtungGespeichert();
    const ergebnis = await api.bibliothekAusDateiImportieren(modus);
    if (!ergebnis) return;
    importErgebnis.value = ergebnis;
    await ladeBibliothek(true);
    toast("Import abgeschlossen");
  } catch (e) {
    toastFehler(e);
  }
}

// ---------- Auswahl der Ansicht ----------

/** "vr" = Verlegeregeln (alle Regelsätze, auch die ohne Material), "ein" = Einrichtung (Möbel). */
export type BibReiter = "mat" | "auf" | "vr" | "ein";

const MERK = "metis.bibliothek";

interface Gemerkt {
  reiter: BibReiter;
  mat: string | null;
  auf: string | null;
}

function gemerkt(): Gemerkt {
  try {
    const roh = typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(MERK);
    const g = roh ? (JSON.parse(roh) as Partial<Gemerkt>) : {};
    return {
      reiter: g.reiter === "auf" || g.reiter === "vr" || g.reiter === "ein" ? g.reiter : "mat",
      mat: typeof g.mat === "string" ? g.mat : null,
      auf: typeof g.auf === "string" ? g.auf : null,
    };
  } catch {
    return { reiter: "mat", mat: null, auf: null };
  }
}

const start = gemerkt();
/** Gewählter Reiter der linken Spalte. */
export const reiter = signal<BibReiter>(start.reiter);
export const gewaehltesMaterial = signal<string | null>(start.mat);
export const gewaehlterAufbau = signal<string | null>(start.auf);

function merke(): void {
  try {
    sessionStorage.setItem(
      MERK,
      JSON.stringify({ reiter: reiter.peek(), mat: gewaehltesMaterial.peek(), auf: gewaehlterAufbau.peek() } satisfies Gemerkt),
    );
  } catch {
    // nur Komfort
  }
}

export function setzeReiter(r: BibReiter): void {
  reiter.value = r;
  merke();
}

/** Material in der Bibliothek auswählen (ohne die Ansicht zu wechseln). */
export function waehleMaterial(id: string | null): void {
  gewaehltesMaterial.value = id;
  if (id) reiter.value = "mat";
  merke();
}

export function waehleAufbau(id: string | null): void {
  gewaehlterAufbau.value = id;
  if (id) reiter.value = "auf";
  merke();
}

/** Aus einer anderen Ansicht in die Bibliothek springen und dieses Material zeigen. */
export function zeigeMaterial(id: string): void {
  waehleMaterial(id);
  geheZu("bibliothek");
}

/** Aus einer anderen Ansicht in die Bibliothek springen und diesen Aufbau zeigen. */
export function zeigeAufbau(id: string): void {
  waehleAufbau(id);
  geheZu("bibliothek");
}

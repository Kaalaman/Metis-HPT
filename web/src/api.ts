import type {
  ApiError,
  HealthDto,
  LibraryImportResult,
  ProjectDto,
  ProjectExport,
  SaveDto,
  UserDto,
} from "../../shared/api.ts";
import type { Aufbau, AufbauRecord, LibraryExport, Material, MaterialRecord } from "../../shared/library.ts";
import type { Einrichtung, EinrichtungRecord } from "../../shared/einrichtung.ts";
import type { Verlegeregel, VerlegeregelRecord } from "../../shared/verlegeregeln.ts";
import type { AenderungenDto, PrueflisteDto, PruefStatus, PruefStatusEingabe } from "../../shared/pruefliste.ts";
import type { TodoAenderung, TodoDto } from "../../shared/todo.ts";
import type { BibFotoArt, BibFotoDto, FotoDto, FotoHochladen } from "../../shared/fotos.ts";
import { nutzerName } from "./state.ts";

/**
 * Typisierter REST-Client für alle Routen aus shared/api.ts.
 * Schickt den gewählten Namen im Kopf X-Metis-User und wirft bei Fehlern `ApiFehler`
 * mit der Meldung des Servers.
 */

export class ApiFehler extends Error {
  /** HTTP-Status; 0 = Server nicht erreichbar. */
  status: number;
  /** Fehlercode des Servers, z. B. "not_found"; "netz" wenn nicht erreichbar. */
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiFehler";
    this.status = status;
    this.code = code;
  }
}

/** Text für eine Meldung an den Nutzer, egal was geworfen wurde. */
export function fehlerText(e: unknown): string {
  if (e instanceof ApiFehler) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return "Unbekannter Fehler.";
}

type Methode = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/** Eigene Kennung im Bibliothek-Kanal (modell/bib-sync.ts setzt sie); geht als Kopf X-Metis-Client mit. */
let clientKennung: string | null = null;
export function setzeClientKennung(id: string | null): void {
  clientKennung = id;
}

async function ruf<T>(methode: Methode, pfad: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const name = nutzerName.peek();
  if (name) headers["X-Metis-User"] = encodeURIComponent(name);
  if (clientKennung) headers["X-Metis-Client"] = clientKennung;
  // Content-Type nur mit Inhalt: ein leerer JSON-Körper wäre für den Server ein Fehler.
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let antwort: Response;
  try {
    antwort = await fetch(pfad, {
      method: methode,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiFehler(0, "netz", "Der Server ist nicht erreichbar.");
  }

  if (antwort.status === 204) return undefined as T;
  const text = await antwort.text();
  let daten: unknown = undefined;
  if (text) {
    try {
      daten = JSON.parse(text);
    } catch {
      daten = undefined;
    }
  }
  if (!antwort.ok) {
    const f = (daten as Partial<ApiError> | undefined)?.error;
    throw new ApiFehler(
      antwort.status,
      f?.code ?? "http_" + antwort.status,
      f?.message ?? `Der Server meldet einen Fehler (${antwort.status}).`,
    );
  }
  if (daten === undefined && text) throw new ApiFehler(antwort.status, "antwort", "Unerwartete Antwort vom Server.");
  return daten as T;
}

const e = encodeURIComponent;

// ---------- Projekte ----------

export const listProjects = () => ruf<ProjectDto[]>("GET", "/api/projects");
export const createProject = (daten: { name: string; description?: string; geschosshoehe_cm?: number }) =>
  ruf<ProjectDto>("POST", "/api/projects", daten);
export const updateProject = (id: string, daten: { name?: string; description?: string }) =>
  ruf<ProjectDto>("PATCH", `/api/projects/${e(id)}`, daten);
export const deleteProject = (id: string) => ruf<void>("DELETE", `/api/projects/${e(id)}`);
export const duplicateProject = (id: string) => ruf<ProjectDto>("POST", `/api/projects/${e(id)}/duplicate`);
export const exportProject = (id: string) => ruf<ProjectExport>("GET", `/api/projects/${e(id)}/export`);
export const importProject = (datei: ProjectExport) => ruf<ProjectDto>("POST", "/api/projects/import", datei);

// ---------- Speicherstände ----------

/** Ohne `fromSaveId` entsteht ein leerer Speicherstand (auch ohne Geschoss), sonst eine Kopie. */
export const createSave = (projektId: string, daten: { name: string; note?: string; fromSaveId?: string }) =>
  ruf<SaveDto>("POST", `/api/projects/${e(projektId)}/saves`, daten);
export const updateSave = (id: string, daten: { name?: string; note?: string }) =>
  ruf<SaveDto>("PATCH", `/api/saves/${e(id)}`, daten);
export const deleteSave = (id: string) => ruf<void>("DELETE", `/api/saves/${e(id)}`);
export const duplicateSave = (id: string) => ruf<SaveDto>("POST", `/api/saves/${e(id)}/duplicate`);
export const exportSave = (id: string) => ruf<ProjectExport>("GET", `/api/saves/${e(id)}/export`);

// ---------- Nutzer ----------

export const listUsers = () => ruf<UserDto[]>("GET", "/api/users");
/** Legt den Namen an oder meldet "zuletzt gesehen". */
export const registerUser = (name: string) => ruf<UserDto>("POST", "/api/users", { name });

// ---------- Bibliothek ----------

export const listMaterials = () => ruf<MaterialRecord[]>("GET", "/api/materials");
export const createMaterial = (m: Omit<Material, "id"> & { id?: string }) =>
  ruf<MaterialRecord>("POST", "/api/materials", m);
export const updateMaterial = (id: string, m: Material) => ruf<MaterialRecord>("PUT", `/api/materials/${e(id)}`, m);
/** Wirft ApiFehler mit Status 409, wenn das Material in einem Aufbau verwendet wird. */
export const deleteMaterial = (id: string) => ruf<void>("DELETE", `/api/materials/${e(id)}`);
export const duplicateMaterial = (id: string) => ruf<MaterialRecord>("POST", `/api/materials/${e(id)}/duplicate`);

export const listAssemblies = () => ruf<AufbauRecord[]>("GET", "/api/assemblies");
export const createAssembly = (a: Omit<Aufbau, "id"> & { id?: string }) =>
  ruf<AufbauRecord>("POST", "/api/assemblies", a);
export const updateAssembly = (id: string, a: Aufbau) => ruf<AufbauRecord>("PUT", `/api/assemblies/${e(id)}`, a);
export const deleteAssembly = (id: string) => ruf<void>("DELETE", `/api/assemblies/${e(id)}`);
export const duplicateAssembly = (id: string) => ruf<AufbauRecord>("POST", `/api/assemblies/${e(id)}/duplicate`);

export const exportLibrary = () => ruf<LibraryExport>("GET", "/api/library/export");
/** "neu" legt nur unbekannte Einträge an, "alle" überschreibt zusätzlich vorhandene mit gleicher Kennung. */
export const importLibrary = (datei: LibraryExport, modus: "neu" | "alle" = "neu") =>
  ruf<LibraryImportResult>("POST", `/api/library/import?modus=${modus}`, datei);

// ---------- Verlegeregeln ----------

export const listVerlegeregeln = () => ruf<VerlegeregelRecord[]>("GET", "/api/verlegeregeln");
export const createVerlegeregel = (r: Omit<Verlegeregel, "id"> & { id?: string }) =>
  ruf<VerlegeregelRecord>("POST", "/api/verlegeregeln", r);
export const updateVerlegeregel = (id: string, r: Verlegeregel) =>
  ruf<VerlegeregelRecord>("PUT", `/api/verlegeregeln/${e(id)}`, r);
export const deleteVerlegeregel = (id: string) => ruf<void>("DELETE", `/api/verlegeregeln/${e(id)}`);

// ---------- Einrichtung (Möbel) ----------

export const listEinrichtung = () => ruf<EinrichtungRecord[]>("GET", "/api/einrichtung");
export const createEinrichtung = (r: Omit<Einrichtung, "id"> & { id?: string }) => ruf<EinrichtungRecord>("POST", "/api/einrichtung", r);
export const updateEinrichtung = (id: string, r: Einrichtung) => ruf<EinrichtungRecord>("PUT", `/api/einrichtung/${e(id)}`, r);
export const deleteEinrichtung = (id: string) => ruf<void>("DELETE", `/api/einrichtung/${e(id)}`);
export const duplicateEinrichtung = (id: string) => ruf<EinrichtungRecord>("POST", `/api/einrichtung/${e(id)}/duplicate`);

export const health = () => ruf<HealthDto>("GET", "/api/health");

// ---------- Startseite: Prüfliste und Änderungsprotokoll ----------

export const ladePruefliste = () => ruf<PrueflisteDto>("GET", "/api/pruefliste");
/** Punkt abhaken, wieder öffnen oder die Notiz ändern (für alle sichtbar). */
export const setzePruefstatus = (eingabe: PruefStatusEingabe) => ruf<PruefStatus>("PUT", "/api/pruefliste/status", eingabe);
export const ladeAenderungen = () => ruf<AenderungenDto>("GET", "/api/aenderungen");
/** Merkt für den gewählten Namen, bis zu welcher Version das Protokoll gelesen ist. */
export const setzeAenderungenGesehen = (version: string) => ruf<{ gesehen: string }>("PUT", "/api/aenderungen/gesehen", { version });

// ---------- Dateien: Export als Download, Import über die Dateiauswahl ----------

/** Aus einem Namen einen Dateinamen machen (ohne Endung). */
export function dateiname(name: string): string {
  const sauber = name
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return sauber || "export";
}

/** Daten als JSON-Datei herunterladen (Blob + Link). */
export function ladeHerunter(name: string, daten: unknown): void {
  const blob = new Blob([JSON.stringify(daten, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name.endsWith(".json") ? name : name + ".json";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Dateiauswahl öffnen und die gewählte JSON-Datei lesen.
 * Liefert null, wenn nichts gewählt wurde; wirft ApiFehler, wenn die Datei kein JSON ist.
 * Muss aus einem Klick heraus aufgerufen werden.
 */
export function waehleJsonDatei(): Promise<unknown | null> {
  return new Promise((fertig, fehler) => {
    const eingabe = document.createElement("input");
    eingabe.type = "file";
    eingabe.accept = ".json,application/json";
    eingabe.style.display = "none";
    const ende = () => eingabe.remove();
    eingabe.addEventListener("cancel", () => {
      ende();
      fertig(null);
    });
    eingabe.addEventListener("change", () => {
      const datei = eingabe.files?.[0];
      ende();
      if (!datei) return fertig(null);
      datei.text().then(
        (text) => {
          try {
            fertig(JSON.parse(text));
          } catch {
            fehler(new ApiFehler(0, "datei", `„${datei.name}“ ist keine gültige JSON-Datei.`));
          }
        },
        () => fehler(new ApiFehler(0, "datei", `„${datei.name}“ konnte nicht gelesen werden.`)),
      );
    });
    document.body.append(eingabe);
    eingabe.click();
  });
}

function pruefeArt(daten: unknown, art: "projekt" | "bibliothek"): void {
  const d = daten as { format?: unknown; art?: unknown } | null;
  if (!d || typeof d !== "object" || d.format !== "metis-hpt") {
    throw new ApiFehler(0, "datei", "Das ist keine Datei aus dem Hausplaner.");
  }
  if (d.art !== art) {
    throw new ApiFehler(
      0,
      "datei",
      art === "projekt"
        ? "Das ist keine Projektdatei, sondern eine Bibliotheksdatei."
        : "Das ist keine Bibliotheksdatei, sondern eine Projektdatei.",
    );
  }
}

const heute = () => new Date().toISOString().slice(0, 10);

export async function projektHerunterladen(p: Pick<ProjectDto, "id" | "name">): Promise<void> {
  ladeHerunter(`${dateiname(p.name)} ${heute()}`, await exportProject(p.id));
}

export async function speicherstandHerunterladen(projektName: string, s: Pick<SaveDto, "id" | "name">): Promise<void> {
  ladeHerunter(`${dateiname(projektName + " – " + s.name)} ${heute()}`, await exportSave(s.id));
}

export async function bibliothekHerunterladen(): Promise<void> {
  ladeHerunter(`Materialbibliothek ${heute()}`, await exportLibrary());
}

/** Projektdatei wählen und als neues Projekt anlegen. null = abgebrochen. */
export async function projektAusDateiImportieren(): Promise<ProjectDto | null> {
  const daten = await waehleJsonDatei();
  if (daten == null) return null;
  pruefeArt(daten, "projekt");
  return importProject(daten as ProjectExport);
}

/** Bibliotheksdatei wählen und einspielen. null = abgebrochen. */
export async function bibliothekAusDateiImportieren(modus: "neu" | "alle" = "neu"): Promise<LibraryImportResult | null> {
  const daten = await waehleJsonDatei();
  if (daten == null) return null;
  pruefeArt(daten, "bibliothek");
  return importLibrary(daten as LibraryExport, modus);
}

// ---------- To-do der Startseite ----------

export const listTodos = () => ruf<TodoDto[]>("GET", "/api/todo");
export const createTodo = (text: string) => ruf<TodoDto>("POST", "/api/todo", { text });
export const updateTodo = (id: string, aenderung: TodoAenderung) => ruf<TodoDto>("PUT", `/api/todo/${e(id)}`, aenderung);
export const deleteTodo = (id: string) => ruf<void>("DELETE", `/api/todo/${e(id)}`);
export const deleteErledigteTodos = () => ruf<{ geloescht: number }>("DELETE", "/api/todo/erledigte");

// ---------- Fotos (shared/fotos.ts) ----------

export const ladeFotoHoch = (daten: FotoHochladen) => ruf<FotoDto>("POST", "/api/fotos", daten);
/** Adresse der Bilddatei bzw. des Vorschaubildes (für <img> und zum Öffnen in einem neuen Fenster). */
export const fotoUrl = (id: string, groesse: "bild" | "vorschau" = "bild") => `/api/fotos/${e(id)}/${groesse}`;
export const listBibFotos = () => ruf<BibFotoDto[]>("GET", "/api/bibliothek/fotos");
export const verknuepfeBibFoto = (daten: { fotoId: string; art: BibFotoArt; bibId: string; titel?: string }) => ruf<BibFotoDto>("POST", "/api/bibliothek/fotos", daten);
export const aendereBibFoto = (fotoId: string, titel: string) => ruf<BibFotoDto>("PATCH", `/api/bibliothek/fotos/${e(fotoId)}`, { titel });
export const loescheBibFoto = (fotoId: string) => ruf<void>("DELETE", `/api/bibliothek/fotos/${e(fotoId)}`);

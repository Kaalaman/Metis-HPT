import { signal } from "@preact/signals";
import type { ProjectDto, SaveDto } from "../../shared/api.ts";
import { fehlerText, listProjects } from "./api.ts";

/** Liste der Projekte mit ihren Speicherständen, wie der Server sie liefert. */
export const projekte = signal<ProjectDto[]>([]);
/** "nein" = noch nie geladen, "ja" = mindestens einmal erfolgreich. */
export const projekteStand = signal<"nein" | "laedt" | "ja" | "fehler">("nein");
export const projekteFehler = signal<string | null>(null);

let laeuft: Promise<void> | null = null;

/** Liste vom Server holen. Gleichzeitige Aufrufe teilen sich eine Anfrage. */
export function ladeProjekte(): Promise<void> {
  if (laeuft) return laeuft;
  if (projekteStand.peek() !== "ja") projekteStand.value = "laedt";
  laeuft = listProjects()
    .then(
      (liste) => {
        projekte.value = liste;
        projekteStand.value = "ja";
        projekteFehler.value = null;
      },
      (e) => {
        projekteFehler.value = fehlerText(e);
        if (projekteStand.peek() !== "ja") projekteStand.value = "fehler";
      },
    )
    .finally(() => {
      laeuft = null;
    });
  return laeuft;
}

export function findeProjekt(id: string | null): ProjectDto | undefined {
  return id == null ? undefined : projekte.value.find((p) => p.id === id);
}

export function findeSave(id: string | null): SaveDto | undefined {
  if (id == null) return undefined;
  for (const p of projekte.value) {
    const s = p.saves.find((x) => x.id === id);
    if (s) return s;
  }
  return undefined;
}

/** Antwort des Servers einsetzen (ersetzt das Projekt mit gleicher Kennung oder hängt es an). */
export function setzeProjekt(p: ProjectDto): void {
  const liste = projekte.value;
  projekte.value = liste.some((x) => x.id === p.id) ? liste.map((x) => (x.id === p.id ? p : x)) : [...liste, p];
}

/** Antwort des Servers einsetzen (ersetzt den Speicherstand oder stellt ihn vorne an). */
export function setzeSave(s: SaveDto): void {
  projekte.value = projekte.value.map((p) =>
    p.id !== s.projectId
      ? p
      : { ...p, saves: p.saves.some((x) => x.id === s.id) ? p.saves.map((x) => (x.id === s.id ? s : x)) : [s, ...p.saves] },
  );
}

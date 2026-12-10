/**
 * To-do der Startseite: kleine Punkte, die man sich notiert und später abarbeitet.
 * Gemeinsam für alle Nutzer, nicht an ein Projekt gebunden. Gespeichert in der Tabelle `todo`.
 */

export const TODO_TEXT_MAX = 1000;

export interface TodoDto {
  id: string;
  text: string;
  erledigt: boolean;
  /** Wer den Punkt angelegt hat und wann. */
  von: string;
  am: string;
  /** Wer ihn abgehakt hat und wann; null, solange er offen ist. */
  erledigt_von: string | null;
  erledigt_am: string | null;
}

/** Eingabe zum Ändern: fehlende Felder bleiben, wie sie sind. */
export interface TodoAenderung {
  text?: string;
  erledigt?: boolean;
}

/** Offene zuerst (älteste oben, in Reihenfolge des Notierens), dann erledigte (zuletzt erledigte oben). */
export function sortiereTodos(liste: readonly TodoDto[]): TodoDto[] {
  const offen = liste.filter((t) => !t.erledigt).sort((a, b) => (a.am < b.am ? -1 : a.am > b.am ? 1 : a.id < b.id ? -1 : 1));
  const zu = liste.filter((t) => t.erledigt).sort((a, b) => ((a.erledigt_am ?? "") > (b.erledigt_am ?? "") ? -1 : 1));
  return [...offen, ...zu];
}

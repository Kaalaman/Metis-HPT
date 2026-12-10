import { newId } from "../../../shared/id.ts";
import { sortiereTodos, TODO_TEXT_MAX, type TodoAenderung, type TodoDto } from "../../../shared/todo.ts";
import { badRequest, notFound } from "../context.ts";
import { now, type Db } from "../db.ts";

/** To-do der Startseite (Tabelle `todo`, siehe shared/todo.ts). */

type Row = Record<string, unknown>;

function toDto(row: Row): TodoDto {
  return {
    id: row["id"] as string,
    text: row["text"] as string,
    erledigt: row["erledigt"] === 1,
    von: row["created_by"] as string,
    am: row["created_at"] as string,
    erledigt_von: (row["erledigt_von"] as string | null) ?? null,
    erledigt_am: (row["erledigt_am"] as string | null) ?? null,
  };
}

const SPALTEN = "id, text, erledigt, created_by, created_at, erledigt_von, erledigt_am";

function text(wert: unknown): string {
  if (typeof wert !== "string" || wert.trim() === "") throw badRequest('Feld "text" fehlt oder ist leer.');
  return wert.replace(/\s+/g, " ").trim().slice(0, TODO_TEXT_MAX);
}

function hole(db: Db, id: string): TodoDto {
  const row = db.sqlite.prepare(`SELECT ${SPALTEN} FROM todo WHERE id = ?`).get(id);
  if (!row) throw notFound("Dieses To-do");
  return toDto(row);
}

export function listTodos(db: Db): TodoDto[] {
  return sortiereTodos(db.sqlite.prepare(`SELECT ${SPALTEN} FROM todo`).all().map(toDto));
}

export function createTodo(db: Db, body: unknown, user: string): TodoDto {
  const t = text((body as { text?: unknown } | null | undefined)?.text);
  const id = newId();
  db.sqlite.prepare("INSERT INTO todo (id, text, erledigt, created_by, created_at) VALUES (?, ?, 0, ?, ?)").run(id, t, user, now());
  return hole(db, id);
}

/** Text ändern und/oder abhaken bzw. wieder öffnen. Abhaken merkt sich wer und wann. */
export function updateTodo(db: Db, id: string, body: unknown, user: string): TodoDto {
  const e = (body ?? {}) as TodoAenderung;
  if (e.erledigt !== undefined && typeof e.erledigt !== "boolean") throw badRequest('Feld "erledigt" muss true oder false sein.');
  return db.tx(() => {
    const alt = hole(db, id);
    const neuText = e.text !== undefined ? text(e.text) : alt.text;
    const erledigt = e.erledigt ?? alt.erledigt;
    const wechsel = erledigt !== alt.erledigt;
    const von = erledigt ? (wechsel ? user : alt.erledigt_von) : null;
    const am = erledigt ? (wechsel ? now() : alt.erledigt_am) : null;
    db.sqlite.prepare("UPDATE todo SET text = ?, erledigt = ?, erledigt_von = ?, erledigt_am = ? WHERE id = ?").run(neuText, erledigt ? 1 : 0, von, am, id);
    return hole(db, id);
  });
}

export function deleteTodo(db: Db, id: string): void {
  const r = db.sqlite.prepare("DELETE FROM todo WHERE id = ?").run(id);
  if (Number(r.changes) === 0) throw notFound("Dieses To-do");
}

/** Alle erledigten löschen; gibt die Anzahl zurück. */
export function deleteErledigte(db: Db): number {
  return Number(db.sqlite.prepare("DELETE FROM todo WHERE erledigt = 1").run().changes);
}

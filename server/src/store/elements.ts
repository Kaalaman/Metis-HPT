import type { AppliedOp, ElementExport, ElementOp, ElementRecord } from "../../../shared/element.ts";
import { now, type Db } from "../db.ts";

export class SaveNotFoundError extends Error {
  constructor(saveId: string) {
    super(`Speicherstand ${saveId} gibt es nicht.`);
    this.name = "SaveNotFoundError";
  }
}

function saveExists(db: Db, saveId: string): boolean {
  return db.sqlite.prepare("SELECT 1 FROM saves WHERE id = ?").get(saveId) !== undefined;
}

function toRecord(row: Record<string, unknown>): ElementRecord {
  return {
    id: row["id"] as string,
    type: row["type"] as string,
    data: JSON.parse(row["data"] as string) as unknown,
    version: row["version"] as number,
    updatedBy: row["updated_by"] as string,
    updatedAt: row["updated_at"] as string,
  };
}

export function listElements(db: Db, saveId: string): ElementRecord[] {
  if (!saveExists(db, saveId)) throw new SaveNotFoundError(saveId);
  return db.sqlite
    .prepare(
      "SELECT id, type, data, version, updated_by, updated_at FROM elements WHERE save_id = ? ORDER BY id",
    )
    .all(saveId)
    .map(toRecord);
}

export function countElements(db: Db, saveId: string): number {
  const row = db.sqlite.prepare("SELECT count(*) AS n FROM elements WHERE save_id = ?").get(saveId);
  return (row?.["n"] as number | undefined) ?? 0;
}

/** Schreibt ohne eigene Transaktion; der Aufrufer öffnet sie. */
function applyOpsInTx(db: Db, saveId: string, ops: readonly ElementOp[], user: string): AppliedOp[] {
  const at = now();
  const put = db.sqlite.prepare(
    `INSERT INTO elements (save_id, id, type, data, version, updated_by, updated_at)
     VALUES (?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT (save_id, id) DO UPDATE SET
       type = excluded.type, data = excluded.data, version = elements.version + 1,
       updated_by = excluded.updated_by, updated_at = excluded.updated_at
     RETURNING version`,
  );
  const del = db.sqlite.prepare("DELETE FROM elements WHERE save_id = ? AND id = ?");
  const applied: AppliedOp[] = [];
  for (const op of ops) {
    if (op.op === "put") {
      const row = put.get(saveId, op.id, op.type, JSON.stringify(op.data ?? null), user, at);
      applied.push({
        op: "put",
        el: {
          id: op.id,
          type: op.type,
          data: op.data ?? null,
          version: row!["version"] as number,
          updatedBy: user,
          updatedAt: at,
        },
      });
    } else {
      del.run(saveId, op.id);
      applied.push({ op: "del", id: op.id });
    }
  }
  db.sqlite
    .prepare("UPDATE saves SET updated_at = ?, updated_by = ? WHERE id = ?")
    .run(at, user, saveId);
  // Auch das Projekt gilt als geändert, damit es in der Projektliste nach oben rückt.
  db.sqlite
    .prepare(
      `UPDATE projects SET updated_at = ?, updated_by = ?
       WHERE id = (SELECT project_id FROM saves WHERE id = ?)`,
    )
    .run(at, user, saveId);
  return applied;
}

/**
 * Speichert mehrere Änderungen zusammen: alles oder nichts.
 * Letzte Änderung gewinnt; die Version eines Elements zählt bei jedem Schreiben hoch.
 */
export function applyOps(
  db: Db,
  saveId: string,
  ops: readonly ElementOp[],
  user: string,
): AppliedOp[] {
  return db.tx(() => {
    if (!saveExists(db, saveId)) throw new SaveNotFoundError(saveId);
    return applyOpsInTx(db, saveId, ops, user);
  });
}

/** Elemente ohne Verwaltungsfelder, für Export. */
export function exportElements(db: Db, saveId: string): ElementExport[] {
  return listElements(db, saveId).map(({ id, type, data }) => ({ id, type, data }));
}

/**
 * Legt Elemente in einem (leeren) Speicherstand an, z. B. beim Import.
 * Ohne eigene Transaktion – innerhalb von db.tx() aufrufen.
 */
export function insertElements(
  db: Db,
  saveId: string,
  elements: readonly ElementExport[],
  user: string,
): void {
  applyOpsInTx(
    db,
    saveId,
    elements.map((e) => ({ op: "put" as const, id: e.id, type: e.type, data: e.data })),
    user,
  );
}

/**
 * Kopiert alle Elemente von einem Speicherstand in einen anderen (Duplizieren).
 * Kennungen bleiben gleich, die Version beginnt wieder bei 1.
 * Ohne eigene Transaktion – innerhalb von db.tx() aufrufen.
 */
export function copyElements(db: Db, fromSaveId: string, toSaveId: string, user: string): void {
  db.sqlite
    .prepare(
      `INSERT INTO elements (save_id, id, type, data, version, updated_by, updated_at)
       SELECT ?, id, type, data, 1, ?, ? FROM elements WHERE save_id = ?`,
    )
    .run(toSaveId, user, now(), fromSaveId);
}

import type {
  ProjectDto,
  ProjectExport,
  SaveDto,
  SaveExport,
  UserDto,
} from "../../../shared/api.ts";
import type { ElementExport } from "../../../shared/element.ts";
import { newId } from "../../../shared/id.ts";
import { FLAECHENARTEN, type Aufbau, type Material } from "../../../shared/library.ts";
import { GESCHOSS, STANDARD_GESCHOSSE } from "../../../shared/model.ts";
import { badRequest, cleanUserName, notFound } from "../context.ts";
import { now, type Db } from "../db.ts";
import { copyElements, countElements, exportElements, insertElements } from "./elements.ts";

/** Obergrenzen für frei eingegebene Texte. */
export const NAME_MAX = 200;
export const TEXT_MAX = 2000;

export const ERSTER_STAND = "Erster Stand";
const KOPIE = " (Kopie)";

type Row = Record<string, unknown>;

// ---------- Hilfen ----------

function cleanName(raw: string, was: string): string {
  const name = raw.trim().slice(0, NAME_MAX);
  if (name === "") throw badRequest(`${was} braucht einen Namen.`);
  return name;
}

function cleanText(raw: string | undefined): string {
  return (raw ?? "").trim().slice(0, TEXT_MAX);
}

/** Hängt " (Kopie)" an und bleibt dabei unter der Obergrenze. */
function copyName(name: string): string {
  return name.slice(0, NAME_MAX - KOPIE.length).trimEnd() + KOPIE;
}

function projectRow(db: Db, id: string): Row {
  const row = db.sqlite
    .prepare(
      "SELECT id, name, description, created_at, updated_at, updated_by FROM projects WHERE id = ?",
    )
    .get(id);
  if (!row) throw notFound("Dieses Projekt");
  return row;
}

function saveRow(db: Db, id: string): Row {
  const row = db.sqlite
    .prepare(
      "SELECT id, project_id, name, note, created_at, updated_at, updated_by FROM saves WHERE id = ?",
    )
    .get(id);
  if (!row) throw notFound("Diesen Speicherstand");
  return row;
}

function toSaveDto(db: Db, row: Row): SaveDto {
  const id = row["id"] as string;
  return {
    id,
    projectId: row["project_id"] as string,
    name: row["name"] as string,
    note: row["note"] as string,
    createdAt: row["created_at"] as string,
    updatedAt: row["updated_at"] as string,
    updatedBy: row["updated_by"] as string,
    elementCount: countElements(db, id),
  };
}

/** Speicherstände eines Projekts, neuester zuerst. */
function saveRows(db: Db, projectId: string): Row[] {
  return db.sqlite
    .prepare(
      `SELECT id, project_id, name, note, created_at, updated_at, updated_by
       FROM saves WHERE project_id = ? ORDER BY created_at DESC, rowid DESC`,
    )
    .all(projectId);
}

function toProjectDto(db: Db, row: Row): ProjectDto {
  const id = row["id"] as string;
  return {
    id,
    name: row["name"] as string,
    description: row["description"] as string,
    createdAt: row["created_at"] as string,
    updatedAt: row["updated_at"] as string,
    updatedBy: row["updated_by"] as string,
    saves: saveRows(db, id).map((s) => toSaveDto(db, s)),
  };
}

function touchProject(db: Db, projectId: string, user: string, at: string): void {
  db.sqlite
    .prepare("UPDATE projects SET updated_at = ?, updated_by = ? WHERE id = ?")
    .run(at, user, projectId);
}

function insertProject(db: Db, name: string, description: string, user: string, at: string): string {
  const id = newId();
  db.sqlite
    .prepare(
      `INSERT INTO projects (id, name, description, created_at, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(id, name, description, at, at, user);
  return id;
}

function insertSave(
  db: Db,
  projectId: string,
  name: string,
  note: string,
  user: string,
  at: string,
): string {
  const id = newId();
  db.sqlite
    .prepare(
      `INSERT INTO saves (id, project_id, name, note, created_at, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, projectId, name, note, at, at, user);
  return id;
}

// ---------- Projekte ----------

/** Alle Projekte, zuletzt geändertes zuerst. */
export function listProjects(db: Db): ProjectDto[] {
  return db.sqlite
    .prepare(
      `SELECT id, name, description, created_at, updated_at, updated_by
       FROM projects ORDER BY updated_at DESC, rowid DESC`,
    )
    .all()
    .map((row) => toProjectDto(db, row));
}

export function getProject(db: Db, id: string): ProjectDto {
  return toProjectDto(db, projectRow(db, id));
}

/**
 * Legt ein Projekt mit dem Speicherstand "Erster Stand" an; darin die Standard-Geschosse.
 * `geschosshoehe_cm` (aus den Einstellungen des Nutzers) ersetzt deren Raumhöhe.
 */
export function createProject(
  db: Db,
  input: { name: string; description?: string; geschosshoehe_cm?: number },
  user: string,
): ProjectDto {
  const name = cleanName(input.name, "Das Projekt");
  const description = cleanText(input.description);
  return db.tx(() => {
    const at = now();
    const projectId = insertProject(db, name, description, user, at);
    const saveId = insertSave(db, projectId, ERSTER_STAND, "", user, at);
    insertElements(
      db,
      saveId,
      STANDARD_GESCHOSSE.map((g) => ({
        id: newId(),
        type: GESCHOSS,
        data: input.geschosshoehe_cm == null ? { ...g } : { ...g, hoehe_cm: input.geschosshoehe_cm },
      })),
      user,
    );
    return getProject(db, projectId);
  });
}

/** Ändert Name und/oder Beschreibung. Fehlende Felder bleiben, wie sie sind. */
export function updateProject(
  db: Db,
  id: string,
  patch: { name?: string; description?: string },
  user: string,
): ProjectDto {
  return db.tx(() => {
    const row = projectRow(db, id);
    if (patch.name === undefined && patch.description === undefined) return toProjectDto(db, row);
    const name = patch.name === undefined ? (row["name"] as string) : cleanName(patch.name, "Das Projekt");
    const description =
      patch.description === undefined ? (row["description"] as string) : cleanText(patch.description);
    db.sqlite
      .prepare(
        "UPDATE projects SET name = ?, description = ?, updated_at = ?, updated_by = ? WHERE id = ?",
      )
      .run(name, description, now(), user, id);
    return getProject(db, id);
  });
}

/** Löscht das Projekt samt Speicherständen und Elementen. Gibt die Kennungen der gelöschten Speicherstände zurück. */
export function deleteProject(db: Db, id: string): string[] {
  return db.tx(() => {
    projectRow(db, id);
    const saveIds = saveRows(db, id).map((s) => s["id"] as string);
    db.sqlite.prepare("DELETE FROM projects WHERE id = ?").run(id);
    return saveIds;
  });
}

/** Kopie mit allen Speicherständen; Name + " (Kopie)". */
export function duplicateProject(db: Db, id: string, user: string): ProjectDto {
  return db.tx(() => {
    const row = projectRow(db, id);
    const at = now();
    const copyId = insertProject(
      db,
      copyName(row["name"] as string),
      row["description"] as string,
      user,
      at,
    );
    // Ältester zuerst, damit die Reihenfolge (neuester zuerst) in der Kopie gleich bleibt.
    for (const s of saveRows(db, id).reverse()) {
      const saveId = insertSave(db, copyId, s["name"] as string, s["note"] as string, user, at);
      copyElements(db, s["id"] as string, saveId, user);
    }
    return getProject(db, copyId);
  });
}

// ---------- Speicherstände ----------

export function getSave(db: Db, id: string): SaveDto {
  return toSaveDto(db, saveRow(db, id));
}

/** Neuer Speicherstand: leer oder als Kopie von fromSaveId (muss zum selben Projekt gehören). */
export function createSave(
  db: Db,
  projectId: string,
  input: { name: string; note?: string; fromSaveId?: string },
  user: string,
): SaveDto {
  const name = cleanName(input.name, "Der Speicherstand");
  const note = cleanText(input.note);
  return db.tx(() => {
    projectRow(db, projectId);
    if (input.fromSaveId !== undefined) {
      const from = saveRow(db, input.fromSaveId);
      if (from["project_id"] !== projectId) {
        throw badRequest("Der Speicherstand, der kopiert werden soll, gehört zu einem anderen Projekt.");
      }
    }
    const at = now();
    const saveId = insertSave(db, projectId, name, note, user, at);
    if (input.fromSaveId !== undefined) copyElements(db, input.fromSaveId, saveId, user);
    touchProject(db, projectId, user, at);
    return getSave(db, saveId);
  });
}

export function updateSave(
  db: Db,
  id: string,
  patch: { name?: string; note?: string },
  user: string,
): SaveDto {
  return db.tx(() => {
    const row = saveRow(db, id);
    if (patch.name === undefined && patch.note === undefined) return toSaveDto(db, row);
    const name =
      patch.name === undefined ? (row["name"] as string) : cleanName(patch.name, "Der Speicherstand");
    const note = patch.note === undefined ? (row["note"] as string) : cleanText(patch.note);
    const at = now();
    db.sqlite
      .prepare("UPDATE saves SET name = ?, note = ?, updated_at = ?, updated_by = ? WHERE id = ?")
      .run(name, note, at, user, id);
    touchProject(db, row["project_id"] as string, user, at);
    return getSave(db, id);
  });
}

/** Löscht den Speicherstand samt Elementen. Auch der letzte darf gelöscht werden. */
export function deleteSave(db: Db, id: string, user: string): void {
  db.tx(() => {
    const row = saveRow(db, id);
    db.sqlite.prepare("DELETE FROM saves WHERE id = ?").run(id);
    touchProject(db, row["project_id"] as string, user, now());
  });
}

/** Kopie im selben Projekt; Name + " (Kopie)". */
export function duplicateSave(db: Db, id: string, user: string): SaveDto {
  return db.tx(() => {
    const row = saveRow(db, id);
    const at = now();
    const projectId = row["project_id"] as string;
    const copyId = insertSave(db, projectId, copyName(row["name"] as string), row["note"] as string, user, at);
    copyElements(db, id, copyId, user);
    touchProject(db, projectId, user, at);
    return getSave(db, copyId);
  });
}

// ---------- Nutzer ----------

function toUserDto(row: Row): UserDto {
  return {
    name: row["name"] as string,
    createdAt: row["created_at"] as string,
    lastSeenAt: row["last_seen_at"] as string,
  };
}

/** Alle Nutzer, nach Name sortiert. */
export function listUsers(db: Db): UserDto[] {
  return db.sqlite
    .prepare("SELECT name, created_at, last_seen_at FROM users ORDER BY name COLLATE NOCASE, name")
    .all()
    .map(toUserDto);
}

/** Legt den Nutzer an oder merkt sich "zuletzt gesehen". */
export function upsertUser(db: Db, rawName: string): UserDto {
  if (typeof rawName !== "string" || rawName.trim() === "") {
    throw badRequest("Der Name fehlt oder ist leer.");
  }
  const name = cleanUserName(rawName);
  const at = now();
  const row = db.sqlite
    .prepare(
      `INSERT INTO users (name, created_at, last_seen_at) VALUES (?, ?, ?)
       ON CONFLICT (name) DO UPDATE SET last_seen_at = excluded.last_seen_at
       RETURNING name, created_at, last_seen_at`,
    )
    .get(name, at, at);
  return toUserDto(row!);
}

// ---------- Export ----------

/** Sammelt alle Textwerte der Felder `aufbauId` und `materialId`, beliebig tief verschachtelt. */
function collectRefs(value: unknown, aufbauIds: Set<string>, materialIds: Set<string>): void {
  if (Array.isArray(value)) {
    for (const v of value) collectRefs(v, aufbauIds, materialIds);
    return;
  }
  if (value === null || typeof value !== "object") return;
  for (const [key, v] of Object.entries(value)) {
    if (typeof v === "string") {
      if (key === "aufbauId" && v !== "") aufbauIds.add(v);
      else if (key === "materialId" && v !== "") materialIds.add(v);
    } else {
      collectRefs(v, aufbauIds, materialIds);
    }
  }
}

/** Liest die in den Speicherständen verwendeten Aufbauten und Materialien aus der Bibliothek. */
function usedLibrary(db: Db, saves: readonly SaveExport[]): ProjectExport["bibliothek"] {
  const aufbauIds = new Set<string>();
  const materialIds = new Set<string>();
  for (const save of saves) {
    for (const el of save.elements) collectRefs(el.data, aufbauIds, materialIds);
  }

  const aufbauten: Aufbau[] = [];
  const readAufbau = db.sqlite.prepare("SELECT data FROM assemblies WHERE id = ?");
  for (const id of [...aufbauIds].sort()) {
    const row = readAufbau.get(id);
    if (!row) continue; // in der Bibliothek gelöscht – die Datei bleibt trotzdem gültig
    const aufbau = JSON.parse(row["data"] as string) as Aufbau;
    aufbauten.push(aufbau);
    if (Array.isArray(aufbau.schichten)) {
      for (const s of aufbau.schichten) {
        if (typeof s?.materialId === "string" && s.materialId !== "") materialIds.add(s.materialId);
      }
    }
  }

  const materialien: Material[] = [];
  const readMaterial = db.sqlite.prepare("SELECT data FROM materials WHERE id = ?");
  for (const id of [...materialIds].sort()) {
    const row = readMaterial.get(id);
    if (row) materialien.push(JSON.parse(row["data"] as string) as Material);
  }
  return { materialien, aufbauten };
}

function buildExport(db: Db, project: Row, saves: readonly Row[]): ProjectExport {
  const saveExports: SaveExport[] = saves.map((s) => ({
    name: s["name"] as string,
    note: s["note"] as string,
    elements: exportElements(db, s["id"] as string),
  }));
  return {
    format: "metis-hpt",
    art: "projekt",
    version: 1,
    exportiertAm: now(),
    projekt: {
      name: project["name"] as string,
      description: project["description"] as string,
      saves: saveExports,
    },
    bibliothek: usedLibrary(db, saveExports),
  };
}

/** Projekt mit allen Speicherständen (neuester zuerst) und den verwendeten Bibliothekseinträgen. */
export function exportProject(db: Db, id: string): ProjectExport {
  const project = projectRow(db, id);
  return buildExport(db, project, saveRows(db, id));
}

/** Projekt mit nur diesem einen Speicherstand. */
export function exportSave(db: Db, saveId: string): ProjectExport {
  const save = saveRow(db, saveId);
  return buildExport(db, projectRow(db, save["project_id"] as string), [save]);
}

// ---------- Import ----------

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textField(obj: Record<string, unknown>, field: string, wo: string, pflicht: boolean): string {
  const value = obj[field];
  if (value === undefined || value === null) {
    if (pflicht) throw badRequest(`${wo}: Feld "${field}" fehlt.`);
    return "";
  }
  if (typeof value !== "string") throw badRequest(`${wo}: Feld "${field}" muss Text sein.`);
  if (pflicht && value.trim() === "") throw badRequest(`${wo}: Feld "${field}" ist leer.`);
  return value;
}

function listField(obj: Record<string, unknown>, field: string, wo: string): unknown[] {
  const value = obj[field];
  if (!Array.isArray(value)) throw badRequest(`${wo}: Feld "${field}" fehlt oder ist keine Liste.`);
  return value;
}

function parseElements(raw: unknown[], wo: string): ElementExport[] {
  const seen = new Set<string>();
  return raw.map((el, i) => {
    const woEl = `${wo}, Element ${i + 1}`;
    if (!isObject(el)) throw badRequest(`${woEl}: ist kein Objekt.`);
    const id = textField(el, "id", woEl, true);
    const type = textField(el, "type", woEl, true);
    if (id.length > NAME_MAX || type.length > NAME_MAX) {
      throw badRequest(`${woEl}: Kennung oder Typ ist zu lang.`);
    }
    if (seen.has(id)) throw badRequest(`${woEl}: Die Kennung "${id}" kommt doppelt vor.`);
    seen.add(id);
    return { id, type, data: el["data"] ?? null };
  });
}

function parseMaterial(raw: unknown, wo: string): Material {
  if (!isObject(raw)) throw badRequest(`${wo}: ist kein Objekt.`);
  textField(raw, "id", wo, true);
  textField(raw, "name", wo, true);
  textField(raw, "kategorie", wo, true);
  return raw as unknown as Material;
}

function parseAufbau(raw: unknown, wo: string): Aufbau {
  if (!isObject(raw)) throw badRequest(`${wo}: ist kein Objekt.`);
  textField(raw, "id", wo, true);
  textField(raw, "name", wo, true);
  const flaechenart = raw["flaechenart"];
  if (typeof flaechenart !== "string" || !(FLAECHENARTEN as readonly string[]).includes(flaechenart)) {
    throw badRequest(`${wo}: Feld "flaechenart" muss eines von ${FLAECHENARTEN.join(", ")} sein.`);
  }
  listField(raw, "schichten", wo).forEach((s, i) => {
    const woS = `${wo}, Schicht ${i + 1}`;
    if (!isObject(s)) throw badRequest(`${woS}: ist kein Objekt.`);
    textField(s, "materialId", woS, true);
    const dicke = s["dicke_mm"];
    if (typeof dicke !== "number" || !Number.isFinite(dicke) || dicke < 0) {
      throw badRequest(`${woS}: Feld "dicke_mm" muss eine Zahl ab 0 sein.`);
    }
  });
  return raw as unknown as Aufbau;
}

/**
 * Prüft eine Projektdatei und gibt sie in sauberer Form zurück.
 * Wirft einen 400-Fehler mit verständlicher Meldung, wenn etwas nicht stimmt.
 */
export function parseProjectExport(file: unknown): ProjectExport {
  if (!isObject(file)) throw badRequest("Das ist keine Projektdatei von Metis-HPT.");
  if (file["format"] !== "metis-hpt") {
    throw badRequest('Das ist keine Datei von Metis-HPT (Feld "format" fehlt oder ist falsch).');
  }
  if (file["art"] !== "projekt") {
    throw badRequest(
      file["art"] === "bibliothek"
        ? "Das ist eine Bibliotheksdatei, keine Projektdatei. Bitte über die Bibliothek einlesen."
        : 'Das ist keine Projektdatei (Feld "art" muss "projekt" sein).',
    );
  }
  if (file["version"] !== 1) {
    throw badRequest(
      `Die Projektdatei hat die Version ${JSON.stringify(file["version"]) ?? "?"}; dieser Server kann nur Version 1 lesen.`,
    );
  }

  const projekt = file["projekt"];
  if (!isObject(projekt)) throw badRequest('Projektdatei: Feld "projekt" fehlt.');
  const name = textField(projekt, "name", "Projekt", true).trim().slice(0, NAME_MAX);
  const description = cleanText(textField(projekt, "description", "Projekt", false));

  const saves: SaveExport[] = listField(projekt, "saves", "Projekt").map((raw, i) => {
    const wo = `Speicherstand ${i + 1}`;
    if (!isObject(raw)) throw badRequest(`${wo}: ist kein Objekt.`);
    return {
      name: textField(raw, "name", wo, true).trim().slice(0, NAME_MAX),
      note: cleanText(textField(raw, "note", wo, false)),
      elements: parseElements(listField(raw, "elements", wo), wo),
    };
  });

  // Die Bibliothek darf fehlen (dann wird nichts mitgenommen), aber nicht falsch aufgebaut sein.
  let materialien: Material[] = [];
  let aufbauten: Aufbau[] = [];
  const bibliothek = file["bibliothek"];
  if (bibliothek !== undefined && bibliothek !== null) {
    if (!isObject(bibliothek)) throw badRequest('Projektdatei: Feld "bibliothek" ist kein Objekt.');
    materialien = listField(bibliothek, "materialien", "Bibliothek").map((m, i) =>
      parseMaterial(m, `Material ${i + 1}`),
    );
    aufbauten = listField(bibliothek, "aufbauten", "Bibliothek").map((a, i) =>
      parseAufbau(a, `Aufbau ${i + 1}`),
    );
  }

  const exportiertAm = typeof file["exportiertAm"] === "string" ? file["exportiertAm"] : "";
  return {
    format: "metis-hpt",
    art: "projekt",
    version: 1,
    exportiertAm,
    projekt: { name, description, saves },
    bibliothek: { materialien, aufbauten },
  };
}

/** Legt mitgebrachte Bibliothekseinträge an, deren id es noch nicht gibt. Innerhalb von db.tx() aufrufen. */
function importLibrary(db: Db, bibliothek: ProjectExport["bibliothek"], user: string, at: string): void {
  const insertMaterial = db.sqlite.prepare(
    `INSERT INTO materials (id, name, kategorie, data, herkunft, geaendert, version, updated_by, updated_at)
     VALUES (?, ?, ?, ?, 'nutzer', 0, 1, ?, ?)
     ON CONFLICT (id) DO NOTHING`,
  );
  for (const m of bibliothek.materialien) {
    insertMaterial.run(m.id, m.name, m.kategorie, JSON.stringify(m), user, at);
  }
  const insertAufbau = db.sqlite.prepare(
    `INSERT INTO assemblies (id, name, flaechenart, data, herkunft, geaendert, version, updated_by, updated_at)
     VALUES (?, ?, ?, ?, 'nutzer', 0, 1, ?, ?)
     ON CONFLICT (id) DO NOTHING`,
  );
  for (const a of bibliothek.aufbauten) {
    insertAufbau.run(a.id, a.name, a.flaechenart, JSON.stringify(a), user, at);
  }
}

/** Liest eine Projektdatei ein – immer als neues Projekt. Alles oder nichts. */
export function importProject(db: Db, file: unknown, user: string): ProjectDto {
  const parsed = parseProjectExport(file);
  return db.tx(() => {
    const at = now();
    importLibrary(db, parsed.bibliothek, user, at);
    const projectId = insertProject(db, parsed.projekt.name, parsed.projekt.description, user, at);
    // In der Datei steht der neueste Stand zuerst; ältester zuerst anlegen erhält die Reihenfolge.
    for (const save of [...parsed.projekt.saves].reverse()) {
      const saveId = insertSave(db, projectId, save.name, save.note, user, at);
      insertElements(db, saveId, save.elements, user);
    }
    return getProject(db, projectId);
  });
}

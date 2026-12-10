import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  BIB_FOTO_ARTEN,
  dateiVon,
  erkenneBildart,
  FOTO,
  FOTO_BYTES_MAX,
  FOTO_ENDUNG,
  FOTO_KANTE_MAX,
  FOTO_TITEL_MAX,
  istFotoId,
  VORSCHAU_BYTES_MAX,
  type BibFotoArt,
  type BibFotoDto,
  type FotoDto,
  type FotoMime,
} from "../../../shared/fotos.ts";
import { newId } from "../../../shared/id.ts";
import { badRequest, notFound } from "../context.ts";
import { now, type Db } from "../db.ts";

/**
 * Fotos (shared/fotos.ts): Dateien unter `<ordner>/<id>.<endung>` und `<id>_v.<endung>` (Vorschau),
 * Angaben in der Tabelle `fotos`, Verwendung in der Bibliothek in `bib_fotos`.
 */

type Row = Record<string, unknown>;

export type FotoGroesse = "bild" | "vorschau";

function toDto(row: Row): FotoDto {
  return {
    id: row["id"] as string,
    mime: row["mime"] as FotoMime,
    breite: Number(row["breite"]),
    hoehe: Number(row["hoehe"]),
    bytes: Number(row["bytes"]),
    dateiname: row["dateiname"] as string,
    aufgenommen_am: (row["aufgenommen_am"] as string | null) ?? null,
    von: row["created_by"] as string,
    am: row["created_at"] as string,
  };
}

export function dateiPfad(ordner: string, id: string, mime: FotoMime, groesse: FotoGroesse): string {
  if (!istFotoId(id)) throw badRequest("Ungültige Foto-Kennung.");
  return join(ordner, `${id}${groesse === "vorschau" ? "_v" : ""}.${FOTO_ENDUNG[mime]}`);
}

function base64(body: Record<string, unknown>, feld: string, max: number): { bytes: Buffer; mime: FotoMime } {
  const roh = body[feld];
  if (typeof roh !== "string" || roh === "") throw badRequest(`Feld "${feld}" fehlt.`);
  // Base64 ist 4/3 so lang wie die Daten: vor dem Dekodieren grob prüfen.
  if (roh.length > Math.ceil((max * 4) / 3) + 4) throw badRequest(`"${feld}" ist zu groß (höchstens ${Math.round(max / 1024 / 1024)} MB).`);
  const bytes = Buffer.from(roh, "base64");
  if (bytes.length === 0 || bytes.length > max) throw badRequest(`"${feld}" ist leer oder zu groß.`);
  const mime = erkenneBildart(bytes);
  if (!mime) throw badRequest(`"${feld}" ist kein JPEG-, PNG- oder WebP-Bild.`);
  return { bytes, mime };
}

function ganzzahl(body: Record<string, unknown>, feld: string): number {
  const v = body[feld];
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > FOTO_KANTE_MAX) throw badRequest(`Feld "${feld}" muss eine ganze Zahl von 1 bis ${FOTO_KANTE_MAX} sein.`);
  return v;
}

/** Foto speichern (Körper siehe `FotoHochladen`). Die Dateien entstehen vor dem Datensatz. */
export function speichereFoto(db: Db, ordner: string, body: unknown, user: string): FotoDto {
  if (typeof body !== "object" || body === null) throw badRequest("Körper fehlt.");
  const b = body as Record<string, unknown>;
  const bild = base64(b, "bild", FOTO_BYTES_MAX);
  const vorschau = base64(b, "vorschau", VORSCHAU_BYTES_MAX);
  const breite = ganzzahl(b, "breite");
  const hoehe = ganzzahl(b, "hoehe");
  const dateiname = typeof b["dateiname"] === "string" ? b["dateiname"].replace(/[\u0000-\u001f]/g, "").trim().slice(0, 200) : "";
  const roh = b["aufgenommen_am"];
  const aufgenommen = typeof roh === "string" && !Number.isNaN(Date.parse(roh)) ? new Date(roh).toISOString() : null;

  const id = newId();
  mkdirSync(ordner, { recursive: true });
  const schreibe = (ziel: string, daten: Buffer): void => {
    const tmp = ziel + ".teil";
    writeFileSync(tmp, daten);
    renameSync(tmp, ziel);
  };
  schreibe(dateiPfad(ordner, id, bild.mime, "bild"), bild.bytes);
  schreibe(dateiPfad(ordner, id, vorschau.mime, "vorschau"), vorschau.bytes);
  // Die Vorschau darf eine andere Bildart haben; gespeichert wird die Art des Bildes, die Vorschau
  // wird beim Ausliefern an der Endung gefunden (`findeDatei`).
  db.sqlite
    .prepare("INSERT INTO fotos (id, mime, breite, hoehe, bytes, dateiname, aufgenommen_am, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, bild.mime, breite, hoehe, bild.bytes.length, dateiname, aufgenommen, user, now());
  return holeFoto(db, id);
}

export function holeFoto(db: Db, id: string): FotoDto {
  if (!istFotoId(id)) throw notFound("Dieses Foto");
  const row = db.sqlite.prepare("SELECT * FROM fotos WHERE id = ?").get(id);
  if (!row) throw notFound("Dieses Foto");
  return toDto(row);
}

/** Pfad und Bildart der Datei; die Vorschau kann eine andere Endung haben als das Bild. */
export function findeDatei(db: Db, ordner: string, id: string, groesse: FotoGroesse): { pfad: string; mime: FotoMime } {
  const foto = holeFoto(db, id);
  const arten: FotoMime[] = [foto.mime, ...(["image/jpeg", "image/webp", "image/png"] as FotoMime[]).filter((m) => m !== foto.mime)];
  for (const mime of arten) {
    const pfad = dateiPfad(ordner, id, mime, groesse);
    if (existsSync(pfad)) return { pfad, mime };
  }
  throw notFound("Die Bilddatei");
}

// ---------- Bibliothek ----------

function bibDto(row: Row): BibFotoDto {
  return {
    fotoId: row["foto_id"] as string,
    art: row["art"] as BibFotoArt,
    bibId: row["bib_id"] as string,
    titel: row["titel"] as string,
    breite: Number(row["breite"]),
    hoehe: Number(row["hoehe"]),
    von: row["created_by"] as string,
    am: row["created_at"] as string,
  };
}

const BIB_SELECT = "SELECT b.foto_id, b.art, b.bib_id, b.titel, b.created_by, b.created_at, f.breite, f.hoehe FROM bib_fotos b JOIN fotos f ON f.id = b.foto_id";

export function listBibFotos(db: Db): BibFotoDto[] {
  return db.sqlite.prepare(`${BIB_SELECT} ORDER BY b.created_at, b.foto_id`).all().map(bibDto);
}

function holeBibFoto(db: Db, fotoId: string): BibFotoDto {
  const row = db.sqlite.prepare(`${BIB_SELECT} WHERE b.foto_id = ?`).get(fotoId);
  if (!row) throw notFound("Dieses Foto der Bibliothek");
  return bibDto(row);
}

const titelVon = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, FOTO_TITEL_MAX) : "");

/** Ein hochgeladenes Foto an einen Datensatz der Bibliothek hängen. */
export function verknuepfeBibFoto(db: Db, body: unknown, user: string): BibFotoDto {
  const b = (body ?? {}) as Record<string, unknown>;
  const fotoId = b["fotoId"];
  const art = b["art"];
  const bibId = b["bibId"];
  if (!istFotoId(fotoId)) throw badRequest('Feld "fotoId" fehlt oder ist ungültig.');
  if (typeof art !== "string" || !(BIB_FOTO_ARTEN as readonly string[]).includes(art)) throw badRequest('Feld "art" ist ungültig.');
  if (typeof bibId !== "string" || bibId === "" || bibId.length > 200) throw badRequest('Feld "bibId" fehlt.');
  holeFoto(db, fotoId);
  const vorhanden = db.sqlite.prepare("SELECT 1 FROM bib_fotos WHERE foto_id = ?").get(fotoId);
  if (vorhanden) throw badRequest("Dieses Foto hängt schon an einem Datensatz.");
  db.sqlite.prepare("INSERT INTO bib_fotos (foto_id, art, bib_id, titel, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(fotoId, art, bibId, titelVon(b["titel"]), user, now());
  return holeBibFoto(db, fotoId);
}

export function aendereBibFoto(db: Db, fotoId: string, body: unknown): BibFotoDto {
  holeBibFoto(db, fotoId);
  db.sqlite.prepare("UPDATE bib_fotos SET titel = ? WHERE foto_id = ?").run(titelVon((body as Record<string, unknown> | null)?.["titel"]), fotoId);
  return holeBibFoto(db, fotoId);
}

/** Verknüpfung lösen; die Datei verschwindet beim nächsten Aufräumen. */
export function loescheBibFoto(db: Db, fotoId: string): void {
  const r = db.sqlite.prepare("DELETE FROM bib_fotos WHERE foto_id = ?").run(fotoId);
  if (Number(r.changes) === 0) throw notFound("Dieses Foto der Bibliothek");
}

// ---------- Aufräumen ----------

const BIB_TABELLE: Record<BibFotoArt, string> = {
  material: "materials",
  aufbau: "assemblies",
  verlegeregel: "verlegeregeln",
  einrichtung: "einrichtung",
};

export interface AufraeumErgebnis {
  bibVerknuepfungen: number;
  fotos: number;
  dateien: number;
}

/**
 * Entfernt, was nicht mehr gebraucht wird:
 *  1. Verknüpfungen zu gelöschten Datensätzen der Bibliothek,
 *  2. Fotos, auf die weder ein `foto`-Element (irgendein Speicherstand) noch die Bibliothek
 *     verweist und die älter als `mindestAlter_ms` sind (frisch hochgeladene sind evtl. noch
 *     unterwegs zu ihrem Element),
 *  3. Dateien im Ordner ohne Datensatz (z. B. abgebrochenes Hochladen), ebenfalls erst nach `mindestAlter_ms`.
 * Ein gelöschter Speicherstand nimmt seine `foto`-Elemente mit; deren Dateien gehen hier.
 */
export function raeumeFotosAuf(db: Db, ordner: string, mindestAlter_ms = 24 * 3600 * 1000, jetzt = Date.now()): AufraeumErgebnis {
  const grenze = new Date(jetzt - mindestAlter_ms).toISOString();
  let bibVerknuepfungen = 0;
  for (const art of BIB_FOTO_ARTEN) {
    bibVerknuepfungen += Number(
      db.sqlite.prepare(`DELETE FROM bib_fotos WHERE art = ? AND bib_id NOT IN (SELECT id FROM ${BIB_TABELLE[art]})`).run(art).changes,
    );
  }
  const benutzt = new Set<string>();
  for (const row of db.sqlite.prepare("SELECT data FROM elements WHERE type = ?").all(FOTO)) {
    try {
      const id = dateiVon(JSON.parse(row["data"] as string));
      if (id) benutzt.add(id);
    } catch {
      // kaputtes JSON: übergehen
    }
  }
  for (const row of db.sqlite.prepare("SELECT foto_id FROM bib_fotos").all()) benutzt.add(row["foto_id"] as string);

  const weg: string[] = [];
  for (const row of db.sqlite.prepare("SELECT id FROM fotos WHERE created_at < ?").all(grenze)) {
    const id = row["id"] as string;
    if (!benutzt.has(id)) weg.push(id);
  }
  for (const id of weg) db.sqlite.prepare("DELETE FROM fotos WHERE id = ?").run(id);

  let dateien = 0;
  if (existsSync(ordner)) {
    const bekannt = new Set(db.sqlite.prepare("SELECT id FROM fotos").all().map((r) => r["id"] as string));
    for (const name of readdirSync(ordner)) {
      const id = name.slice(0, 16);
      if (bekannt.has(id) && !name.endsWith(".teil")) continue;
      const pfad = join(ordner, name);
      try {
        const st = statSync(pfad);
        if (!st.isFile() || st.mtimeMs > jetzt - mindestAlter_ms) continue;
        rmSync(pfad);
        dateien++;
      } catch {
        // gleichzeitig entfernt oder gesperrt: beim nächsten Mal
      }
    }
  }
  return { bibVerknuepfungen, fotos: weg.length, dateien };
}

import type { ElementExport } from "./element.ts";
import type { Aufbau, LibraryExport, Material } from "./library.ts";
import type { Einrichtung } from "./einrichtung.ts";
import type { Verlegeregel } from "./verlegeregeln.ts";

/**
 * REST-Schnittstelle. Alle Pfade unter /api, JSON rein und raus.
 * Schreibende Aufrufe schicken den gewählten Namen im Kopf
 *   X-Metis-User: <Name, mit encodeURIComponent kodiert>
 * Fehlt er, gilt "unbekannt". Fehler kommen als { error: { code, message } }
 * mit passendem HTTP-Status (400 ungültig, 404 nicht gefunden, 409 Konflikt).
 *
 * Projekte und Speicherstände
 *   GET    /api/projects                       → ProjectDto[]
 *   POST   /api/projects                       { name, description?, geschosshoehe_cm? } → ProjectDto (mit einem leeren Speicherstand "Erster Stand",
 *                                              darin das Erdgeschoss; geschosshoehe_cm ersetzt dessen Raumhöhe)
 *   PATCH  /api/projects/:id                   { name?, description? } → ProjectDto
 *   DELETE /api/projects/:id                   → 204
 *   POST   /api/projects/:id/duplicate         → ProjectDto (Kopie mit allen Speicherständen, Name + " (Kopie)")
 *   GET    /api/projects/:id/export            → ProjectExport (Download)
 *   POST   /api/projects/import                ProjectExport → ProjectDto (immer als neues Projekt)
 *   POST   /api/projects/:id/saves             { name, note?, fromSaveId? } → SaveDto (leer oder Kopie von fromSaveId)
 *   PATCH  /api/saves/:id                      { name?, note? } → SaveDto
 *   DELETE /api/saves/:id                      → 204
 *   POST   /api/saves/:id/duplicate            → SaveDto (Name + " (Kopie)")
 *   GET    /api/saves/:id/export               → ProjectExport (Projekt mit nur diesem Speicherstand)
 *
 * Nutzer
 *   GET    /api/users                          → UserDto[]
 *   POST   /api/users                          { name } → UserDto (legt an oder meldet "zuletzt gesehen")
 *
 * Bibliothek
 *   GET    /api/materials                      → MaterialRecord[]
 *   POST   /api/materials                      Material ohne id (oder mit) → MaterialRecord
 *   PUT    /api/materials/:id                  Material → MaterialRecord
 *   DELETE /api/materials/:id                  → 204, oder 409 wenn in einem Aufbau verwendet
 *   POST   /api/materials/:id/duplicate        → MaterialRecord
 *   GET    /api/assemblies                     → AufbauRecord[]
 *   POST   /api/assemblies                     Aufbau → AufbauRecord
 *   PUT    /api/assemblies/:id                 Aufbau → AufbauRecord
 *   DELETE /api/assemblies/:id                 → 204
 *   POST   /api/assemblies/:id/duplicate       → AufbauRecord
 *   GET    /api/library/export                 → LibraryExportMitVerlegeregeln
 *   POST   /api/library/import?modus=neu|alle  LibraryExport(MitVerlegeregeln) → LibraryImportResult
 *            neu  = nur Einträge mit unbekannter id anlegen (Standard)
 *            alle = zusätzlich vorhandene Einträge mit gleicher id überschreiben
 *            Gilt ebenso für die Verlegeregeln und die Einrichtung der Datei; ältere Dateien ohne
 *            die Liste "verlegeregeln" bzw. "einrichtung" werden weiterhin gelesen (der Teil
 *            bleibt dann unberührt).
 *
 * Verlegeregeln (shared/verlegeregeln.ts; gemeinsam für alle Projekte)
 *   GET    /api/verlegeregeln                  → VerlegeregelRecord[]
 *   POST   /api/verlegeregeln                  Verlegeregel ohne id (oder mit) → VerlegeregelRecord
 *   PUT    /api/verlegeregeln/:id              Verlegeregel → VerlegeregelRecord
 *   DELETE /api/verlegeregeln/:id              → 204
 *   POST   /api/verlegeregeln/:id/duplicate    → VerlegeregelRecord (neue Kennung, Produkt + " (Kopie)")
 *
 * Einrichtung: Möbel und Einrichtungsgegenstände (shared/einrichtung.ts; gemeinsam für alle Projekte)
 *   GET    /api/einrichtung                    → EinrichtungRecord[]
 *   POST   /api/einrichtung                    Einrichtung ohne id (oder mit) → EinrichtungRecord
 *   PUT    /api/einrichtung/:id                Einrichtung → EinrichtungRecord
 *   DELETE /api/einrichtung/:id                → 204 (gesetzte Möbel im Grundriss bleiben, sie sind Kopien)
 *   POST   /api/einrichtung/:id/duplicate      → EinrichtungRecord (neue Kennung, Name + " (Kopie)")
 *
 * Fotos (shared/fotos.ts). Dateien unter <DATA_DIR>/fotos, unveränderlich; nicht mehr verwendete
 * räumt der Server beim Start auf (nach 24 h, siehe server/src/store/fotos.ts).
 *   POST   /api/fotos                          FotoHochladen (Base64, im Browser verkleinert) → 201 FotoDto
 *   GET    /api/fotos/:id                      → FotoDto
 *   GET    /api/fotos/:id/bild                 → Bilddatei (JPEG/PNG/WebP)
 *   GET    /api/fotos/:id/vorschau             → Vorschaubild
 *   GET    /api/bibliothek/fotos               → BibFotoDto[] (alle Fotos der Bibliothek)
 *   POST   /api/bibliothek/fotos               { fotoId, art, bibId, titel? } → 201 BibFotoDto
 *   PATCH  /api/bibliothek/fotos/:fotoId       { titel } → BibFotoDto
 *   DELETE /api/bibliothek/fotos/:fotoId       → 204
 *   Änderungen an Fotos der Bibliothek meldet der Bibliothek-Kanal mit `bib-fotos`. Fotos im
 *   Speicherstand sind Elemente vom Typ `foto` und laufen über den Live-Abgleich.
 *   Projektdateien (Export) enthalten die `foto`-Elemente, aber NICHT die Bilddateien.
 *
 * Startseite: Prüfliste und Änderungsprotokoll (Typen in shared/pruefliste.ts)
 *   GET    /api/pruefliste                     → PrueflisteDto (docs/offene-punkte.json + Stand "geprüft" aller Punkte)
 *   PUT    /api/pruefliste/status              PruefStatusEingabe { id, geprueft, notiz?, merkmal? } → PruefStatus
 *   GET    /api/aenderungen                    → AenderungenDto (docs/aenderungen.json, Version aus package.json,
 *                                                zuletzt gesehene Version des Nutzers aus X-Metis-User)
 *   PUT    /api/aenderungen/gesehen            { version } → { gesehen }
 */

export const USER_HEADER = "x-metis-user";
export const UNKNOWN_USER = "unbekannt";

export interface SaveDto {
  id: string;
  projectId: string;
  name: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  elementCount: number;
}

export interface ProjectDto {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  /** Neuester zuerst. */
  saves: SaveDto[];
}

export interface UserDto {
  name: string;
  createdAt: string;
  lastSeenAt: string;
}

export interface SaveExport {
  name: string;
  note: string;
  elements: ElementExport[];
}

/**
 * Projektdatei. Nimmt die verwendeten Materialien und Aufbauten mit, damit sie
 * auf einem anderen Gerät vollständig ist. Beim Import werden davon nur die
 * angelegt, deren id es dort noch nicht gibt.
 */
export interface ProjectExport {
  format: "metis-hpt";
  art: "projekt";
  version: 1;
  exportiertAm: string;
  projekt: {
    name: string;
    description: string;
    saves: SaveExport[];
  };
  bibliothek: {
    materialien: Material[];
    aufbauten: Aufbau[];
  };
}

export interface LibraryImportResult {
  materialienNeu: number;
  materialienErsetzt: number;
  materialienUebersprungen: number;
  aufbautenNeu: number;
  aufbautenErsetzt: number;
  aufbautenUebersprungen: number;
  /** Die drei Zähler der Verlegeregeln gibt es nur, wenn die Datei die Liste "verlegeregeln" enthält. */
  verlegeregelnNeu?: number;
  verlegeregelnErsetzt?: number;
  verlegeregelnUebersprungen?: number;
  /** Die drei Zähler der Einrichtung gibt es nur, wenn die Datei die Liste "einrichtung" enthält. */
  einrichtungNeu?: number;
  einrichtungErsetzt?: number;
  einrichtungUebersprungen?: number;
}

/**
 * Bibliotheksdatei mit Verlegeregeln (ohne Verwaltungsfelder). Dateien älterer Fassungen
 * haben die Liste nicht; beim Import ist sie deshalb freiwillig.
 */
export interface LibraryExportMitVerlegeregeln extends LibraryExport {
  verlegeregeln?: Verlegeregel[];
  /** Möbel und Einrichtungsgegenstände (shared/einrichtung.ts); freiwillig wie die Verlegeregeln. */
  einrichtung?: Einrichtung[];
}

export interface ApiError {
  error: { code: string; message: string };
}

export interface HealthDto {
  ok: true;
  version: string;
  schemaVersion: number;
}

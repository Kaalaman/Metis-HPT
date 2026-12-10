/**
 * Prüfliste ("Offene Punkte und Prüfliste") und Änderungsprotokoll der Startseite.
 *
 * Zwei Quellen für Punkte:
 *  1. die gepflegte Liste `docs/offene-punkte.json` (Form: OffenerPunkt[]),
 *  2. Punkte, die sich aus den Daten ergeben (`sammleBibliothekPunkte`, `sammleProjektPunkte`).
 * Beide tragen stabile Kennungen; der Stand "geprüft" hängt nur an der Kennung (Tabelle
 * `pruefstatus`). Punkte aus den Daten führen zusätzlich ein `merkmal` (kurzer Text des
 * geprüften Inhalts): Weicht es vom beim Abhaken gespeicherten Merkmal ab, gilt der Punkt als
 * "seit der Prüfung geändert" und zählt wieder als offen. Punkte der gepflegten Liste haben kein
 * Merkmal – sie bleiben abgehakt, auch wenn die Datei geändert wird.
 *
 * Alles hier ist rein rechnend (kein DOM, kein node:), damit Server, Browser und Tests es nutzen.
 */
import { berechneBauteil } from "./bauphysik/index.ts";
import type { Aufbau, Material } from "./library.ts";
import {
  belegeFuerFeld,
  feldText,
  regelTitel,
  unsicherText,
  VERLEGEREGEL_FELDER,
  wertText,
  type Verlegeregel,
} from "./verlegeregeln.ts";

// ---------------------------------------------------------------------------
// Typen
// ---------------------------------------------------------------------------

export const PUNKT_ARTEN = ["offen", "pruefen", "einschraenkung"] as const;
export type PunktArt = (typeof PUNKT_ARTEN)[number];

export const PUNKT_ART_NAME: Readonly<Record<PunktArt, string>> = {
  offen: "Offen",
  pruefen: "Zu prüfen",
  einschraenkung: "Einschränkung",
};

/** Datensatz der Bibliothek, zu dem ein Link springt. Ohne `id`: nur der passende Reiter. */
export interface PunktZiel {
  art: "material" | "aufbau" | "verlegeregel";
  id?: string;
}

/** Ein Eintrag der gepflegten Liste `docs/offene-punkte.json`. */
export interface OffenerPunkt {
  /** Stabil und sprechend; an ihr hängt der Stand "geprüft". Nie nachträglich ändern. */
  id: string;
  titel: string;
  art: PunktArt;
  /** Gruppe für den Filter, z. B. "Bauphysik", "Verlegeregeln", "Betrieb". */
  bereich: string;
  beschreibung: string;
  /**
   * Hash-Route in der App, z. B. "#/bibliothek". Projektbezogen als Muster mit den Platzhaltern
   * {projekt} und {stand}: "#/p/{projekt}/s/{stand}/raum" – aufgelöst im gewählten Projekt
   * (`loeseLink`). null = es gibt keine Stelle in der App (z. B. Betrieb, Skripte).
   */
  link: string | null;
  seit_version: string;
  /** Optional: Datensatz der Bibliothek, der beim Folgen des Links ausgewählt wird. */
  ziel?: PunktZiel;
}

/** Ein Punkt der Prüfliste, egal aus welcher Quelle. */
export interface PruefPunkt extends OffenerPunkt {
  /** "liste" = gepflegte Datei, "daten" = aus den Daten ermittelt. */
  quelle: "liste" | "daten";
  /** Nur bei "daten": Kurzfassung des Inhalts, siehe Kopfkommentar. */
  merkmal?: string;
}

/** Gespeicherter Stand zu einer Punkt-Kennung. */
export interface PruefStatus {
  id: string;
  geprueft: boolean;
  notiz: string;
  /** Merkmal des Punkts zum Zeitpunkt des Abhakens; null bei Punkten der gepflegten Liste. */
  merkmal: string | null;
  /** Wer zuletzt geändert hat (gewählter Name) und wann (ISO). */
  von: string;
  am: string;
}

/** Körper von PUT /api/pruefliste/status. */
export interface PruefStatusEingabe {
  id: string;
  geprueft: boolean;
  /** Fehlt sie, bleibt die gespeicherte Notiz. */
  notiz?: string;
  merkmal?: string | null;
}

/** Antwort von GET /api/pruefliste. */
export interface PrueflisteDto {
  punkte: OffenerPunkt[];
  status: PruefStatus[];
  /** Meldungen zur Datei (nicht lesbar, Eintrag übergangen). Leer, wenn alles passt. */
  fehler: string[];
}

export const AENDERUNG_ARTEN = ["neu", "geaendert", "behoben"] as const;
export type AenderungArt = (typeof AENDERUNG_ARTEN)[number];

export const AENDERUNG_ART_NAME: Readonly<Record<AenderungArt, string>> = {
  neu: "Neu",
  geaendert: "Geändert",
  behoben: "Behoben",
};

export interface AenderungsEintrag {
  titel: string;
  beschreibung: string;
  art: AenderungArt;
  /** Hash-Route wie bei OffenerPunkt.link; null = keine Stelle in der App. */
  link: string | null;
}

/** Eine Version im Änderungsprotokoll `docs/aenderungen.json`. */
export interface AenderungsVersion {
  version: string;
  /** JJJJ-MM-TT. */
  datum: string;
  eintraege: AenderungsEintrag[];
}

/** Antwort von GET /api/aenderungen. */
export interface AenderungenDto {
  /** Version der laufenden App aus package.json. */
  version: string;
  /** Neueste zuerst. */
  versionen: AenderungsVersion[];
  /** Zuletzt als gelesen markierte Version des anfragenden Nutzers; null = noch nie. */
  gesehen: string | null;
  fehler: string[];
}

// ---------------------------------------------------------------------------
// Dateien lesen (tolerant: kaputte Einträge werden übergangen und gemeldet)
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const istObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

function leseLink(v: unknown): string | null {
  const t = text(v);
  return t.startsWith("#/") ? t : null;
}

function leseZiel(v: unknown): PunktZiel | undefined {
  if (!istObj(v)) return undefined;
  const art = v["art"];
  if (art !== "material" && art !== "aufbau" && art !== "verlegeregel") return undefined;
  const id = text(v["id"]);
  return id ? { art, id } : { art };
}

/** Liest `docs/offene-punkte.json`. Doppelte Kennungen: der erste Eintrag gilt. */
export function leseOffenePunkte(json: unknown): { punkte: OffenerPunkt[]; fehler: string[] } {
  const punkte: OffenerPunkt[] = [];
  const fehler: string[] = [];
  if (!Array.isArray(json)) return { punkte, fehler: ["Die Liste der offenen Punkte ist keine Liste."] };
  const gesehen = new Set<string>();
  json.forEach((roh, i) => {
    const wo = `Eintrag ${i + 1}`;
    if (!istObj(roh)) return void fehler.push(`${wo}: kein Objekt.`);
    const id = text(roh["id"]);
    const titel = text(roh["titel"]);
    const art = roh["art"];
    if (!id) return void fehler.push(`${wo}: "id" fehlt.`);
    if (!titel) return void fehler.push(`${wo} (${id}): "titel" fehlt.`);
    if (!(PUNKT_ARTEN as readonly unknown[]).includes(art)) return void fehler.push(`${wo} (${id}): "art" muss offen, pruefen oder einschraenkung sein.`);
    if (gesehen.has(id)) return void fehler.push(`${wo}: Kennung "${id}" kommt mehrfach vor – der erste Eintrag gilt.`);
    gesehen.add(id);
    const punkt: OffenerPunkt = {
      id,
      titel,
      art: art as PunktArt,
      bereich: text(roh["bereich"]) || "Allgemein",
      beschreibung: text(roh["beschreibung"]),
      link: leseLink(roh["link"]),
      seit_version: text(roh["seit_version"]),
    };
    const ziel = leseZiel(roh["ziel"]);
    if (ziel) punkt.ziel = ziel;
    punkte.push(punkt);
  });
  return { punkte, fehler };
}

const VERSION = /^\d+(\.\d+){0,3}$/;

/** Vergleicht Versionen wie "0.10.0" zahlenweise. < 0: a ist älter als b. Unlesbares zählt als 0. */
export function vergleicheVersionen(a: string, b: string): number {
  const teile = (v: string): number[] => v.trim().split(".").map((t) => (/^\d+$/.test(t) ? Number(t) : 0));
  const x = teile(a);
  const y = teile(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Liest `docs/aenderungen.json`; Ergebnis mit der neuesten Version zuerst. */
export function leseAenderungen(json: unknown): { versionen: AenderungsVersion[]; fehler: string[] } {
  const versionen: AenderungsVersion[] = [];
  const fehler: string[] = [];
  if (!Array.isArray(json)) return { versionen, fehler: ["Das Änderungsprotokoll ist keine Liste."] };
  const gesehen = new Set<string>();
  json.forEach((roh, i) => {
    const wo = `Version ${i + 1}`;
    if (!istObj(roh)) return void fehler.push(`${wo}: kein Objekt.`);
    const version = text(roh["version"]);
    if (!VERSION.test(version)) return void fehler.push(`${wo}: "version" fehlt oder ist keine Versionsnummer.`);
    if (gesehen.has(version)) return void fehler.push(`${wo}: Version ${version} kommt mehrfach vor – der erste Eintrag gilt.`);
    gesehen.add(version);
    const eintraege: AenderungsEintrag[] = [];
    const liste = Array.isArray(roh["eintraege"]) ? (roh["eintraege"] as unknown[]) : [];
    liste.forEach((e, k) => {
      if (!istObj(e) || !text(e["titel"])) return void fehler.push(`Version ${version}, Eintrag ${k + 1}: "titel" fehlt.`);
      const art = e["art"];
      eintraege.push({
        titel: text(e["titel"]),
        beschreibung: text(e["beschreibung"]),
        art: (AENDERUNG_ARTEN as readonly unknown[]).includes(art) ? (art as AenderungArt) : "geaendert",
        link: leseLink(e["link"]),
      });
    });
    versionen.push({ version, datum: text(roh["datum"]), eintraege });
  });
  versionen.sort((a, b) => vergleicheVersionen(b.version, a.version));
  return { versionen, fehler };
}

/**
 * Was der Nutzer noch nicht gesehen hat: alle Versionen, die neuer sind als `gesehen`.
 * Hat er noch nie etwas als gelesen markiert (null), gilt nur die neueste Version als neu –
 * sonst stünde beim ersten Besuch das ganze Protokoll als "neu" da.
 */
export function neueSeit(versionen: readonly AenderungsVersion[], gesehen: string | null): AenderungsVersion[] {
  const sortiert = [...versionen].sort((a, b) => vergleicheVersionen(b.version, a.version));
  if (gesehen == null || gesehen.trim() === "") return sortiert.slice(0, 1);
  return sortiert.filter((v) => vergleicheVersionen(v.version, gesehen) > 0);
}

/** Die neueste Version des Protokolls; null, wenn es leer ist. */
export function neuesteVersion(versionen: readonly AenderungsVersion[]): string | null {
  let neu: string | null = null;
  for (const v of versionen) if (neu === null || vergleicheVersionen(v.version, neu) > 0) neu = v.version;
  return neu;
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

/** true, wenn der Link die Platzhalter {projekt}/{stand} enthält, also ein Projekt braucht. */
export function linkBrauchtProjekt(link: string | null | undefined): boolean {
  return !!link && /\{(projekt|stand)\}/.test(link);
}

/**
 * Löst das Muster im gewählten Projekt auf. null = kein Link oder (bei Platzhaltern) kein
 * Projekt bzw. kein Speicherstand gewählt.
 */
export function loeseLink(link: string | null | undefined, wahl: { projektId?: string | null; saveId?: string | null }): string | null {
  if (!link) return null;
  if (!linkBrauchtProjekt(link)) return link;
  if (!wahl.projektId || !wahl.saveId) return null;
  return link.replaceAll("{projekt}", encodeURIComponent(wahl.projektId)).replaceAll("{stand}", encodeURIComponent(wahl.saveId));
}

/** Muster für einen Reiter im geöffneten Speicherstand. */
export function projektLink(reiter: "grundriss" | "installation" | "raum" | "technik" | "material" | "modell" | "bibliothek"): string {
  return `#/p/{projekt}/s/{stand}/${reiter}`;
}

// ---------------------------------------------------------------------------
// Punkte aus der Bibliothek
// ---------------------------------------------------------------------------

/** Version, mit der die automatische Prüfung dazukam (nur Anzeige). */
const SEIT_AUTO = "0.10.0";

const kurz = (t: string, max = 400): string => (t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t);

/** true, wenn der Hinweis eines Materials ausdrücklich einen Widerspruch der Quellen nennt. */
export function nenntWiderspruch(hinweis: unknown): boolean {
  return typeof hinweis === "string" && /widerspr/i.test(hinweis);
}

/**
 * Wertfelder eines Regelsatzes, die einen Wert haben, den aber kein Beleg nennt – dieselbe
 * Regel wie die Anzeige "ohne Beleg" in der Bibliothek. Zubehör zählt je Teil ("zubehoer[2]").
 */
export function felderOhneBeleg(regel: Verlegeregel): { feld: string; name: string }[] {
  const ohne: { feld: string; name: string }[] = [];
  for (const f of VERLEGEREGEL_FELDER) {
    if (feldText(regel, f.feld) !== null && belegeFuerFeld(regel, f.feld).length === 0) ohne.push({ feld: f.feld, name: f.name });
  }
  regel.zubehoer.forEach((z, i) => {
    const feld = `zubehoer[${i}]`;
    if (belegeFuerFeld(regel, feld).length === 0) ohne.push({ feld, name: `Zubehör „${wertText(z.name) ?? `Nr. ${i + 1}`}“` });
  });
  return ohne;
}

export interface BibliothekEingang {
  materialien: readonly Material[];
  aufbauten: readonly Aufbau[];
  verlegeregeln: readonly Verlegeregel[];
}

/**
 * Punkte, die sich aus der Bibliothek ergeben:
 *  - Verlegeregel als unsicher gekennzeichnet            auto:regel-unsicher:<id>
 *  - Verlegeregel mit Werten ohne Beleg                   auto:regel-ohne-beleg:<id>
 *  - Verlegeregel ohne Materialzuordnung                  auto:regel-ohne-material:<id>
 *  - Material, dessen Hinweis einen Widerspruch nennt     auto:material-widerspruch:<id>
 *  - Aufbau mit Schichten, aber ohne U-Wert               auto:aufbau-ohne-u:<id>
 */
export function sammleBibliothekPunkte(e: BibliothekEingang): PruefPunkt[] {
  const punkte: PruefPunkt[] = [];
  const material = new Map(e.materialien.map((m) => [m.id, m]));

  for (const r of e.verlegeregeln) {
    const titel = regelTitel(r);
    const ziel: PunktZiel = { art: "verlegeregel", id: r.id };
    const unsicher = unsicherText(r);
    if (unsicher !== null) {
      punkte.push({
        id: `auto:regel-unsicher:${r.id}`,
        quelle: "daten",
        titel: `Verlegeregel „${titel}“ ist als unsicher gekennzeichnet`,
        art: "pruefen",
        bereich: "Verlegeregeln",
        beschreibung: kurz(unsicher),
        link: "#/bibliothek",
        ziel,
        seit_version: SEIT_AUTO,
        merkmal: unsicher,
      });
    }
    const ohne = felderOhneBeleg(r);
    if (ohne.length > 0) {
      punkte.push({
        id: `auto:regel-ohne-beleg:${r.id}`,
        quelle: "daten",
        titel: `Verlegeregel „${titel}“: ${ohne.length === 1 ? "ein Wert" : `${ohne.length} Werte`} ohne Beleg`,
        art: "pruefen",
        bereich: "Verlegeregeln",
        beschreibung: `Kein Beleg des Regelsatzes nennt: ${ohne.map((o) => o.name).join(", ")}.`,
        link: "#/bibliothek",
        ziel,
        seit_version: SEIT_AUTO,
        merkmal: ohne.map((o) => o.feld).join(","),
      });
    }
    if (r.material_ids.length === 0) {
      punkte.push({
        id: `auto:regel-ohne-material:${r.id}`,
        quelle: "daten",
        titel: `Verlegeregel „${titel}“ ist keinem Material zugeordnet`,
        art: "offen",
        bereich: "Verlegeregeln",
        beschreibung: "Ohne Materialzuordnung wird der Regelsatz in keinem Verlegeplan vorgeschlagen.",
        link: "#/bibliothek",
        ziel,
        seit_version: SEIT_AUTO,
      });
    }
  }

  for (const m of e.materialien) {
    if (!nenntWiderspruch(m.hinweis)) continue;
    const hinweis = String(m.hinweis);
    punkte.push({
      id: `auto:material-widerspruch:${m.id}`,
      quelle: "daten",
      titel: `Material „${m.name}“: Quellen widersprechen sich`,
      art: "pruefen",
      bereich: "Materialien",
      beschreibung: kurz(hinweis),
      link: "#/bibliothek",
      ziel: { art: "material", id: m.id },
      seit_version: SEIT_AUTO,
      merkmal: hinweis,
    });
  }

  for (const a of e.aufbauten) {
    if (a.schichten.length === 0) continue;
    const ergebnis = berechneBauteil(a, (id) => material.get(id));
    if (ergebnis.u !== null) continue;
    const gruende = ergebnis.meldungen.filter((x) => x.art === "fehler").map((x) => x.text);
    punkte.push({
      id: `auto:aufbau-ohne-u:${a.id}`,
      quelle: "daten",
      titel: `Aufbau „${a.name}“: kein U-Wert berechenbar`,
      art: "offen",
      bereich: "Bauphysik",
      beschreibung: kurz(gruende.length > 0 ? gruende.join(" ") : "Der U-Wert ist nicht berechenbar."),
      link: "#/bibliothek",
      ziel: { art: "aufbau", id: a.id },
      seit_version: SEIT_AUTO,
      merkmal: gruende.join("|"),
    });
  }
  return punkte;
}

// ---------------------------------------------------------------------------
// Punkte aus einem Speicherstand
// ---------------------------------------------------------------------------

/** Eine Fläche des Speicherstands, soweit die Prüfliste sie braucht. */
export interface PrueflisteFlaeche {
  /** Stabile Kennung der Fläche im Speicherstand (`geschossId|raumKey|flaecheKey`). */
  id: string;
  geschossId: string;
  geschossName: string;
  raumKey: string;
  raumName: string;
  /** "boden" | "decke:<n>" | "wand:<wandId>" wie in FlaecheData. */
  flaecheKey: string;
  /** Name der Fläche, z. B. "Boden". */
  name: string;
  /** true = der Fläche ist ein Aufbau zugewiesen, den es in der Bibliothek gibt. */
  hatAufbau: boolean;
  /** Je gespeichertem Verlegeplan: Grund (nicht berechenbar) und Hinweise der Rechnung. */
  plaene: { schichtIndex: number; materialName: string; grund: string | null; hinweise: string[] }[];
  /** Optional: Die Fläche ist als "neu, bitte prüfen" markiert. */
  neuPruefen?: boolean;
  /** Optional: Die Fläche hat ein Aufmaß, und der Grundriss hat sich seit dem Anlegen geändert. */
  aufmassVeraltet?: boolean;
}

/**
 * Punkte aus einem Speicherstand:
 *  - je Raum: Flächen ohne Aufbau                 auto:flaechen-ohne-aufbau:<save>:<geschoss>|<raum>
 *  - je Verlegeplan mit Grund oder Hinweisen      auto:plan-warnung:<save>:<flaeche>:<schicht>
 *  - je Fläche "neu, bitte prüfen"                auto:flaeche-neu:<save>:<flaeche>
 *  - je Fläche mit Aufmaß nach Grundrissänderung   auto:aufmass-veraltet:<save>:<flaeche>
 * Die Links führen in die Räume-Ansicht des Speicherstands (Muster mit {projekt}/{stand}).
 * Mit `tiefeLinks` hängen sie den Ort an, wie ihn die Räume-Ansicht in der Adresse führt
 * (web/src/views/raeume/pfad.ts: Geschoss/Raum/Fläche/Schicht); ohne (Vorgabe) enden sie am Reiter.
 */
export function sammleProjektPunkte(e: { saveId: string; flaechen: readonly PrueflisteFlaeche[]; tiefeLinks?: boolean }): PruefPunkt[] {
  const punkte: PruefPunkt[] = [];
  const basis = projektLink("raum");
  const zu = (...teile: (string | number)[]): string => (e.tiefeLinks ? `${basis}/${teile.map((t) => encodeURIComponent(String(t))).join("/")}` : basis);
  const ort = (f: PrueflisteFlaeche): string => `${f.geschossName} › ${f.raumName}`;

  const jeRaum = new Map<string, PrueflisteFlaeche[]>();
  for (const f of e.flaechen) {
    const k = `${f.geschossId}|${f.raumKey}`;
    const liste = jeRaum.get(k);
    if (liste) liste.push(f);
    else jeRaum.set(k, [f]);
  }
  for (const [k, liste] of jeRaum) {
    const ohne = liste.filter((f) => !f.hatAufbau);
    const erste = liste[0];
    if (ohne.length === 0 || !erste) continue;
    punkte.push({
      id: `auto:flaechen-ohne-aufbau:${e.saveId}:${k}`,
      quelle: "daten",
      titel: `${ort(erste)}: ${ohne.length} von ${liste.length} Flächen ohne Aufbau`,
      art: "offen",
      bereich: "Projekt",
      beschreibung: `Ohne Aufbau: ${ohne.map((f) => f.name).join(", ")}. Diese Flächen fehlen in Mengen und Kosten.`,
      link: zu(erste.geschossId, erste.raumKey),
      seit_version: SEIT_AUTO,
    });
  }

  for (const f of e.flaechen) {
    for (const p of f.plaene) {
      const texte = [...(p.grund ? [p.grund] : []), ...p.hinweise];
      if (texte.length === 0) continue;
      punkte.push({
        id: `auto:plan-warnung:${e.saveId}:${f.id}:${p.schichtIndex}`,
        quelle: "daten",
        titel: `${ort(f)} › ${f.name}: Verlegeplan „${p.materialName}“ ${p.grund ? "nicht berechenbar" : `mit ${texte.length === 1 ? "einem Hinweis" : `${texte.length} Hinweisen`}`}`,
        art: p.grund ? "offen" : "pruefen",
        bereich: "Projekt",
        beschreibung: kurz(texte.join(" · "), 600),
        link: zu(f.geschossId, f.raumKey, f.flaecheKey, p.schichtIndex),
        seit_version: SEIT_AUTO,
        merkmal: texte.join("|"),
      });
    }
    if (f.neuPruefen === true) {
      punkte.push({
        id: `auto:flaeche-neu:${e.saveId}:${f.id}`,
        quelle: "daten",
        titel: `${ort(f)} › ${f.name}: neu, bitte prüfen`,
        art: "pruefen",
        bereich: "Projekt",
        beschreibung: "Die Fläche ist nach einer Änderung am Grundriss neu entstanden oder neu zugeordnet. Aufbau, Aussparungen und Verlegepläne bitte prüfen.",
        link: zu(f.geschossId, f.raumKey, f.flaecheKey),
        seit_version: SEIT_AUTO,
      });
    }
    if (f.aufmassVeraltet === true) {
      punkte.push({
        id: `auto:aufmass-veraltet:${e.saveId}:${f.id}`,
        quelle: "daten",
        titel: `${ort(f)} › ${f.name}: Grundriss nach dem Aufmaß geändert`,
        art: "pruefen",
        bereich: "Projekt",
        beschreibung: "Die Fläche hat ein Aufmaß; der Grundriss hat sich seit dem Anlegen geändert. Gerechnet wird weiter mit dem Aufmaß. Bitte prüfen, ob es noch stimmt, und die Änderung übernehmen oder das Aufmaß verwerfen.",
        link: zu(f.geschossId, f.raumKey, f.flaecheKey),
        seit_version: SEIT_AUTO,
      });
    }
  }
  return punkte;
}

// ---------------------------------------------------------------------------
// Stand, Filter, Zähler
// ---------------------------------------------------------------------------

/** "geaendert" = abgehakt, aber der Inhalt hat sich seither geändert (zählt wieder als offen). */
export type PunktZustand = "offen" | "geprueft" | "geaendert";

export function zustandVon(punkt: Pick<PruefPunkt, "quelle" | "merkmal">, status: PruefStatus | undefined): PunktZustand {
  if (!status?.geprueft) return "offen";
  if (punkt.quelle === "daten" && punkt.merkmal !== undefined && status.merkmal !== null && status.merkmal !== punkt.merkmal) return "geaendert";
  return "geprueft";
}

export interface PruefZeile {
  punkt: PruefPunkt;
  status: PruefStatus | undefined;
  zustand: PunktZustand;
}

/** Gepflegte Liste und Punkte aus den Daten zusammenführen; bei gleicher Kennung gilt der erste. */
export function pruefZeilen(liste: readonly OffenerPunkt[], auto: readonly PruefPunkt[], status: readonly PruefStatus[]): PruefZeile[] {
  const jeId = new Map(status.map((s) => [s.id, s]));
  const gesehen = new Set<string>();
  const zeilen: PruefZeile[] = [];
  const alle: PruefPunkt[] = [...liste.map((p): PruefPunkt => ({ ...p, quelle: "liste" })), ...auto];
  for (const punkt of alle) {
    if (gesehen.has(punkt.id)) continue;
    gesehen.add(punkt.id);
    const s = jeId.get(punkt.id);
    zeilen.push({ punkt, status: s, zustand: zustandVon(punkt, s) });
  }
  return zeilen;
}

export interface PruefFilter {
  /** "offen" schließt "seit der Prüfung geändert" ein. */
  stand: "alle" | "offen" | "geprueft";
  /** "" = alle Arten. */
  art: PunktArt | "";
  /** "" = alle Bereiche. */
  bereich: string;
}

export const KEIN_PRUEF_FILTER: PruefFilter = { stand: "offen", art: "", bereich: "" };

export function filtereZeilen(zeilen: readonly PruefZeile[], f: PruefFilter): PruefZeile[] {
  return zeilen.filter((z) => {
    if (f.stand === "offen" && z.zustand === "geprueft") return false;
    if (f.stand === "geprueft" && z.zustand !== "geprueft") return false;
    if (f.art !== "" && z.punkt.art !== f.art) return false;
    if (f.bereich !== "" && z.punkt.bereich !== f.bereich) return false;
    return true;
  });
}

export interface PruefZaehler {
  gesamt: number;
  geprueft: number;
  /** Nicht geprüft (einschließlich "geändert"), je Art. */
  offen: Record<PunktArt, number>;
  offenGesamt: number;
}

export function zaehleZeilen(zeilen: readonly PruefZeile[]): PruefZaehler {
  const z: PruefZaehler = { gesamt: zeilen.length, geprueft: 0, offen: { offen: 0, pruefen: 0, einschraenkung: 0 }, offenGesamt: 0 };
  for (const zeile of zeilen) {
    if (zeile.zustand === "geprueft") z.geprueft++;
    else {
      z.offen[zeile.punkt.art]++;
      z.offenGesamt++;
    }
  }
  return z;
}

/** Bereiche in der Reihenfolge ihres ersten Auftretens. */
export function bereicheVon(zeilen: readonly PruefZeile[]): string[] {
  return [...new Set(zeilen.map((z) => z.punkt.bereich))];
}

import { computed, effect, signal } from "@preact/signals";
import { LIMITS } from "../../shared/protocol.ts";

/**
 * Zustand der Oberfläche als Signale: Ansicht (über den URL-Hash), aktuelles
 * Projekt/Speicherstand, Geschoss, Auswahl, Einstellungen und Name.
 * Einstellungen und Name merkt sich der Browser (localStorage).
 * Diese Datei kennt weder Server noch WebSocket.
 */

// ---------- Ansichten und Adresse ----------

/** Reiter im geöffneten Speicherstand, in der Reihenfolge der Kopfzeile. */
export const PROJEKT_REITER = ["grundriss", "installation", "raum", "material", "modell", "bibliothek"] as const;
export type ProjektReiter = (typeof PROJEKT_REITER)[number];
/** Alle Ansichten. "bibliothek" gibt es von der Startseite aus und als Reiter im Projekt. */
export type AnsichtId = "start" | "einstellungen" | ProjektReiter;

export interface Route {
  ansicht: AnsichtId;
  /** Beide gesetzt = ein Speicherstand ist geöffnet. */
  projektId: string | null;
  saveId: string | null;
}

const START: Route = { ansicht: "start", projektId: null, saveId: null };

function istReiter(s: string | undefined): s is ProjektReiter {
  return (PROJEKT_REITER as readonly string[]).includes(s ?? "");
}

function dekodiere(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * Adressen:  #/  ·  #/einstellungen  ·  #/bibliothek  ·  #/p/<projektId>/s/<saveId>/<reiter>
 * Unbekanntes führt zur Startseite.
 */
export function parseHash(hash: string): Route {
  const teile = hash.replace(/^#/, "").split("/").filter(Boolean).map(dekodiere);
  if (teile[0] === "p" && teile[1] && teile[2] === "s" && teile[3]) {
    return { ansicht: istReiter(teile[4]) ? teile[4] : "grundriss", projektId: teile[1], saveId: teile[3] };
  }
  if (teile[0] === "einstellungen" || teile[0] === "bibliothek") return { ...START, ansicht: teile[0] };
  return START;
}

export function hashVon(r: Route): string {
  if (r.projektId && r.saveId) {
    return `#/p/${encodeURIComponent(r.projektId)}/s/${encodeURIComponent(r.saveId)}/${r.ansicht}`;
  }
  return r.ansicht === "start" ? "#/" : `#/${r.ansicht}`;
}

function gleich(a: Route, b: Route): boolean {
  return a.ansicht === b.ansicht && a.projektId === b.projektId && a.saveId === b.saveId;
}

const hatFenster = typeof window !== "undefined";

export const route = signal<Route>(hatFenster ? parseHash(location.hash) : START);
export const ansicht = computed<AnsichtId>(() => route.value.ansicht);
export const projektId = computed(() => route.value.projektId);
export const saveId = computed(() => route.value.saveId);
/** true, wenn ein Speicherstand geöffnet ist. */
export const imProjekt = computed(() => route.value.saveId != null && route.value.projektId != null);

function setzeRoute(r: Route): void {
  if (!gleich(route.peek(), r)) route.value = r;
  const h = hashVon(r);
  if (hatFenster && location.hash !== h) location.hash = h;
}

/**
 * Zu einer Ansicht wechseln. Reiter bleiben im geöffneten Speicherstand;
 * "start" und "einstellungen" verlassen ihn. "bibliothek" bleibt im Projekt, wenn eines offen ist.
 */
export function geheZu(a: AnsichtId): void {
  const r = route.peek();
  if (a === "start" || a === "einstellungen") setzeRoute({ ...START, ansicht: a });
  else if (r.projektId && r.saveId) setzeRoute({ ...r, ansicht: a });
  else if (a === "bibliothek") setzeRoute({ ...START, ansicht: a });
  // Andere Reiter ohne geöffneten Speicherstand: nichts tun.
}

export function oeffneSpeicherstand(projekt: string, save: string, reiter: ProjektReiter = "grundriss"): void {
  setzeRoute({ ansicht: reiter, projektId: projekt, saveId: save });
}

export function geheZurStartseite(): void {
  setzeRoute(START);
}

if (hatFenster) {
  addEventListener("hashchange", () => {
    const r = parseHash(location.hash);
    if (!gleich(route.peek(), r)) route.value = r;
  });
}

// ---------- Merken im Browser ----------

function lies<T>(schluessel: string): T | null {
  try {
    const roh = localStorage.getItem(schluessel);
    return roh == null ? null : (JSON.parse(roh) as T);
  } catch {
    return null;
  }
}

function merke(schluessel: string, wert: unknown): void {
  try {
    localStorage.setItem(schluessel, JSON.stringify(wert));
  } catch {
    // Speicher voll oder gesperrt: Einstellung gilt dann nur bis zum Neuladen.
  }
}

// ---------- Einstellungen ----------

export const SCHRIFTGROESSEN = { klein: 0.93, normal: 1, gross: 1.15, sehrgross: 1.3 } as const;
export type Schriftgroesse = keyof typeof SCHRIFTGROESSEN;
export type Farbschema = "system" | "light" | "dark";
/** Welche Wandkante ein eingegebenes Maß meint. */
export type Massbezug = "innen" | "achse" | "aussen";

export interface ZeichenEinstellungen {
  /** Abstand der Rasterpunkte und des Rasterfangs in cm. */
  raster_cm: number;
  /** Schritt in Grad, auf den Winkel beim Zeichnen rasten. */
  winkelfang_grad: number;
  /** Vorgabe für neue Wände; je Wand änderbar. */
  massbezug: Massbezug;
  /** Beim Zeichnen passende Bedingungen (waagrecht, rechtwinklig ...) automatisch setzen. */
  autoBedingungen: boolean;
}

export interface Einstellungen {
  schrift: Schriftgroesse;
  farbschema: Farbschema;
  linksOffen: boolean;
  rechtsOffen: boolean;
  /** Breite in px; 0 = Standardbreite aus dem Stylesheet. */
  breiteLinks: number;
  breiteRechts: number;
  zeichnen: ZeichenEinstellungen;
}

export const STANDARD_EINSTELLUNGEN: Einstellungen = {
  schrift: "normal",
  farbschema: "system",
  linksOffen: true,
  rechtsOffen: true,
  breiteLinks: 0,
  breiteRechts: 0,
  zeichnen: { raster_cm: 10, winkelfang_grad: 15, massbezug: "innen", autoBedingungen: true },
};

function ladeEinstellungen(): Einstellungen {
  const g = lies<Partial<Einstellungen>>("metis.einstellungen") ?? {};
  const s = STANDARD_EINSTELLUNGEN;
  const zahl = (v: unknown, std: number, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : std;
  const z: Partial<ZeichenEinstellungen> = g.zeichnen ?? {};
  return {
    schrift: g.schrift && g.schrift in SCHRIFTGROESSEN ? g.schrift : s.schrift,
    farbschema: g.farbschema === "light" || g.farbschema === "dark" ? g.farbschema : "system",
    linksOffen: g.linksOffen !== false,
    rechtsOffen: g.rechtsOffen !== false,
    breiteLinks: zahl(g.breiteLinks, 0, 0, 2000),
    breiteRechts: zahl(g.breiteRechts, 0, 0, 2000),
    zeichnen: {
      raster_cm: zahl(z.raster_cm, s.zeichnen.raster_cm, 0.1, 1000),
      winkelfang_grad: zahl(z.winkelfang_grad, s.zeichnen.winkelfang_grad, 0.1, 90),
      massbezug: z.massbezug === "achse" || z.massbezug === "aussen" ? z.massbezug : "innen",
      autoBedingungen: z.autoBedingungen !== false,
    },
  };
}

export const einstellungen = signal<Einstellungen>(hatFenster ? ladeEinstellungen() : STANDARD_EINSTELLUNGEN);
/** Kurzform für den Grundriss-Editor. */
export const zeichnen = computed(() => einstellungen.value.zeichnen);

export function setzeEinstellungen(teil: Partial<Einstellungen>): void {
  einstellungen.value = { ...einstellungen.peek(), ...teil };
}

export function setzeZeichnen(teil: Partial<ZeichenEinstellungen>): void {
  setzeEinstellungen({ zeichnen: { ...einstellungen.peek().zeichnen, ...teil } });
}

export function seitenleistenZuruecksetzen(): void {
  setzeEinstellungen({ linksOffen: true, rechtsOffen: true, breiteLinks: 0, breiteRechts: 0 });
}

if (hatFenster) {
  effect(() => {
    const e = einstellungen.value;
    merke("metis.einstellungen", e);
    const wurzel = document.documentElement;
    wurzel.style.setProperty("--fs", String(SCHRIFTGROESSEN[e.schrift]));
    if (e.farbschema === "system") wurzel.removeAttribute("data-theme");
    else wurzel.setAttribute("data-theme", e.farbschema);
  });
}

// ---------- Nutzer ----------

/** Gewählter Name; leer = noch nicht gewählt (dann erscheint die Namenswahl). */
export const nutzerName = signal<string>(hatFenster ? (lies<string>("metis.name") ?? "") : "");

/** Namen säubern: Leerraum zusammenfassen, auf die erlaubte Länge kürzen. */
export function saeubereName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, LIMITS.nameLength);
}

export function setzeNutzerName(name: string): void {
  const n = saeubereName(name);
  if (!n) return;
  nutzerName.value = n;
  merke("metis.name", n);
}

// ---------- Geschoss und Auswahl im geöffneten Speicherstand ----------

/**
 * Aktuelles Geschoss (Kennung des Elements vom Typ "geschoss"). Gilt in ALLEN Ansichten.
 * null, solange keines gewählt ist oder es noch keines gibt. Dass die Kennung zu einem
 * vorhandenen Geschoss gehört, stellt verdrahtung.ts sicher.
 */
export const geschossId = signal<string | null>(null);

function gemerkteGeschosse(): Record<string, string> {
  return lies<Record<string, string>>("metis.geschoss") ?? {};
}

/** Zuletzt gewähltes Geschoss dieses Speicherstands auf diesem Gerät. */
export function gemerktesGeschoss(save: string): string | null {
  return gemerkteGeschosse()[save] ?? null;
}

export function setzeGeschoss(id: string | null): void {
  geschossId.value = id;
  const save = route.peek().saveId;
  if (!save || !id) return;
  const alle = gemerkteGeschosse();
  delete alle[save];
  alle[save] = id;
  const schluessel = Object.keys(alle);
  for (const k of schluessel.slice(0, Math.max(0, schluessel.length - 50))) delete alle[k];
  merke("metis.geschoss", alle);
}

/**
 * Kennungen der ausgewählten Elemente im geöffneten Speicherstand. Wird den anderen
 * angezeigt (verdrahtung.ts schickt sie an den Server) und beim Wechsel des
 * Speicherstands geleert.
 */
export const auswahl = signal<readonly string[]>([]);

export function setzeAuswahl(ids: readonly string[]): void {
  const alt = auswahl.peek();
  if (alt.length === ids.length && alt.every((id, i) => id === ids[i])) return;
  auswahl.value = [...ids];
}

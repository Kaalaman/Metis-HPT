/**
 * Reine Logik des Reiters „Technik“: setzt aus Räumen, Installation und den gespeicherten
 * Eingaben die Eingänge der Rechenkerne in shared/auslegung zusammen. Ohne DOM, ohne Preact
 * (in web/test/technik-logik.test.ts geprüft).
 */
import type {
  AuslProjektData,
  AuslRaumData,
  HeizkreisEingang,
  HeizlastFlaeche,
  HeizlastRaum,
  KanalArt,
  KanalEingang,
  KanalForm,
  VentilEingang,
} from "../../../../shared/auslegung/index.ts";
import type { Punkt } from "../../../../shared/installation/geo.ts";
import { INST_HEIZKREIS, INST_LEITUNG, INST_PUNKT, type InstElement, type RaumFlaeche } from "../../../../shared/installation/model.ts";
import { ANSCHLUSS_TOL_CM, heizkreisRechnen, leitungLaenge, raumKeyVonPunkt, type AnschlussSymbol } from "../../../../shared/installation/rechnen.ts";

// ---------------------------------------------------------------- Teilbereiche

export type Bereich = "heizlast" | "heizung" | "lueftung" | "pv";

/** Teilbereiche in der Reihenfolge der Auslegung. Ein weiteres Gewerk kommt hier als Eintrag dazu. */
export const BEREICHE: readonly { id: Bereich; titel: string; kurz: string }[] = [
  { id: "heizlast", titel: "Heizlast", kurz: "Wärmebedarf je Raum" },
  { id: "heizung", titel: "Heizung", kurz: "Heizkreise, Durchfluss, Abgleich" },
  { id: "lueftung", titel: "Lüftung", kurz: "Luftmengen, Kanäle" },
  { id: "pv", titel: "PV-Anlage", kurz: "Module, Leistung, Ertrag" },
];

/** Teilbereich aus dem Unterpfad der Adresse; unbekannt oder leer = der erste. */
export function leseBereich(unter: readonly string[]): Bereich {
  const b = unter[0];
  return BEREICHE.some((x) => x.id === b) ? (b as Bereich) : "heizlast";
}

// ---------------------------------------------------------------- Räume

export interface TechnikOeffnung {
  id: string;
  name: string;
  art: "tuer" | "fenster";
  flaeche_m2: number;
}

export interface TechnikFlaeche {
  key: string;
  name: string;
  art: "boden" | "wand" | "decke";
  brutto_m2: number;
  aufbauId: string | null;
  oeffnungen: TechnikOeffnung[];
}

/** Ein Raum, so weit die Technik ihn braucht (schlanke Form von `RaumInfo`). */
export interface TechnikRaum {
  /** `${geschossId}|${raumKey}` */
  id: string;
  geschossId: string;
  geschossName: string;
  raumKey: string;
  name: string;
  flaeche_m2: number;
  volumen_m3: number | null;
  flaechen: TechnikFlaeche[];
}

/** U-Wert eines Aufbaus aus der Bibliothek; `grund` sagt, warum es keinen gibt. */
export type UVonAufbau = (aufbauId: string) => { u: number | null; grund?: string };

/** U-Wert einer Öffnung: eigener Wert, sonst der für alle Fenster bzw. Türen. */
export function uDerOeffnung(o: Pick<TechnikOeffnung, "id" | "art">, projekt: Pick<AuslProjektData, "oeffnungen" | "u_fenster" | "u_tuer">): number | null {
  return projekt.oeffnungen[o.id] ?? (o.art === "fenster" ? projekt.u_fenster : projekt.u_tuer);
}

/** U-Wert einer Fläche: eigener Wert vor dem aus dem Aufbau. */
export function uDerFlaeche(f: Pick<TechnikFlaeche, "aufbauId">, eigen: number | null | undefined, uVonAufbau: UVonAufbau): Pick<HeizlastFlaeche, "u" | "uQuelle" | "uFehlt"> {
  if (eigen != null) return { u: eigen, uQuelle: "eingabe" };
  if (!f.aufbauId) return { u: null, uQuelle: null, uFehlt: "kein Aufbau zugewiesen" };
  const a = uVonAufbau(f.aufbauId);
  if (a.u != null) return { u: a.u, uQuelle: "aufbau" };
  return { u: null, uQuelle: null, uFehlt: a.grund ?? "Aufbau ohne U-Wert" };
}

/** Eingang für `heizlastRaum` aus Raum, gespeicherten Eingaben und Randbedingungen. */
export function heizlastEingang(raum: TechnikRaum, eingabe: AuslRaumData, projekt: AuslProjektData, uVonAufbau: UVonAufbau): HeizlastRaum {
  return {
    key: raum.id,
    name: raum.name || "Raum ohne Namen",
    beheizt: eingabe.beheizt,
    innen_c: eingabe.innen_c,
    luftwechsel_1h: eingabe.luftwechsel_1h,
    volumen_m3: raum.volumen_m3,
    bodenflaeche_m2: raum.flaeche_m2,
    flaechen: raum.flaechen.map((f) => {
      const e = eingabe.flaechen[f.key];
      return {
        key: f.key,
        name: f.name,
        art: f.art,
        brutto_m2: f.brutto_m2,
        ...uDerFlaeche(f, e?.u_wert, uVonAufbau),
        grenzt: e?.grenzt ?? null,
        gegen_c: e?.gegen_c ?? null,
        oeffnungen: f.oeffnungen.map((o) => ({ ...o, u: uDerOeffnung(o, projekt) })),
      };
    }),
  };
}

// ---------------------------------------------------------------- Installation

/** Mittelwert der Ecken – genügt, um ein Vieleck einem Raum zuzuordnen. */
export function mittelpunkt(punkte: readonly Punkt[]): Punkt | null {
  if (punkte.length === 0) return null;
  let x = 0;
  let y = 0;
  for (const p of punkte) {
    x += p.x;
    y += p.y;
  }
  return { x: x / punkte.length, y: y / punkte.length };
}

const ART_VERTEILER = "fb_verteiler";

/**
 * Verteiler eines Heizkreises: der Heizkreisverteiler desselben Geschosses, der dem Anschluss des
 * Kreises am nächsten liegt; ohne Anschluss der einzige Verteiler des Geschosses, sonst keiner.
 */
export function verteilerVon(anschluss: Punkt | null, geschossId: string, elemente: readonly InstElement[]): string | null {
  const verteiler = elemente.filter((e) => e.type === INST_PUNKT && e.data.art === ART_VERTEILER && e.data.geschossId === geschossId);
  if (verteiler.length === 0) return null;
  if (!anschluss) return verteiler.length === 1 ? verteiler[0]!.id : null;
  let best: string | null = null;
  let bestAbstand = Infinity;
  for (const v of verteiler) {
    if (v.type !== INST_PUNKT) continue;
    const d = Math.hypot(v.data.x - anschluss.x, v.data.y - anschluss.y);
    if (d < bestAbstand) {
      bestAbstand = d;
      best = v.id;
    }
  }
  return best;
}

/** Eingänge für `heizkreiseRechnen` aus den Heizkreisen der Installation. `innenC` liefert die Innentemperatur eines Raums (`geschossId|raumKey`). */
export function heizkreisEingaenge(
  elemente: readonly InstElement[],
  vielecke: readonly RaumFlaeche[],
  projekt: AuslProjektData,
  innenC: (raumId: string) => number | null,
): HeizkreisEingang[] {
  const aus: HeizkreisEingang[] = [];
  let nr = 0;
  for (const e of elemente) {
    if (e.type !== INST_HEIZKREIS) continue;
    nr++;
    const d = e.data;
    const mitte = mittelpunkt(d.flaeche);
    const raumKey = d.raumKey ?? (mitte ? raumKeyVonPunkt(mitte, vielecke, d.geschossId) : null);
    const raumId = raumKey ? `${d.geschossId}|${raumKey}` : null;
    const r = heizkreisRechnen({ ...d, zuleitung: d.zuleitung ?? [] });
    const eigen = projekt.heizkreise[e.id];
    aus.push({
      id: e.id,
      name: d.name || `Heizkreis ${nr}`,
      raumKey: raumId,
      verteilerId: verteilerVon(d.anschluss, d.geschossId, elemente),
      flaeche_m2: r.ok ? r.flaeche_m2 : null,
      rohr_m: r.ok ? r.gesamt_m : null,
      verlegeabstand_cm: d.verlegeabstand_cm,
      raum_c: raumId ? innenC(raumId) : null,
      innen_mm: eigen?.innen_mm ?? projekt.rohr_innen_mm,
      k_w_m2k: eigen?.k_w_m2k ?? projekt.k_w_m2k,
      zusatz_mbar: eigen?.zusatz_mbar ?? null,
    });
  }
  return aus;
}

/** Zahl aus einer frei belegten Eigenschaft (Zahl oder Text mit Komma). */
export function eigenschaftZahl(v: string | number | null | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || v.trim() === "") return null;
  const n = Number(v.trim().replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

const VENTIL_ART: Readonly<Record<string, VentilEingang["luftart"]>> = { lu_zuluftventil: "zuluft", lu_abluftventil: "abluft" };
const KANAL_ART: Readonly<Record<string, KanalArt>> = {
  lu_kanal_zuluft: "zuluft",
  lu_kanal_abluft: "abluft",
  lu_kanal_aussenluft: "aussenluft",
  lu_kanal_fortluft: "fortluft",
};
const KANAL_ART_NAME: Readonly<Record<KanalArt, string>> = { zuluft: "Zuluft", abluft: "Abluft", aussenluft: "Außenluft", fortluft: "Fortluft" };
const FORMEN: readonly string[] = ["rund", "flach", "rechteckig"];

/** Ventile und Kanäle der Lüftung aus der Installation. Ein Kanal gehört zu einem Ventil, wenn eines seiner Enden dort liegt. */
export function lueftungEingaenge(elemente: readonly InstElement[], vielecke: readonly RaumFlaeche[]): { ventile: VentilEingang[]; kanaele: KanalEingang[] } {
  const ventile: VentilEingang[] = [];
  const lage = new Map<string, { geschossId: string; x: number; y: number }>();
  const symbole: AnschlussSymbol[] = [];
  for (const e of elemente) {
    if (e.type !== INST_PUNKT || e.data.gewerk !== "lu") continue;
    symbole.push({ id: e.id, data: e.data });
    const luftart = VENTIL_ART[e.data.art];
    if (!luftart) continue;
    const raumKey = e.data.raumKey ?? raumKeyVonPunkt(e.data, vielecke, e.data.geschossId);
    ventile.push({
      id: e.id,
      name: e.data.name || (luftart === "zuluft" ? "Zuluftventil" : "Abluftventil"),
      luftart,
      raumKey: raumKey ? `${e.data.geschossId}|${raumKey}` : null,
      volumenstrom_m3h: eigenschaftZahl(e.data.eigenschaften?.volumenstrom),
    });
    lage.set(e.id, { geschossId: e.data.geschossId, x: e.data.x, y: e.data.y });
  }
  const kanaele: KanalEingang[] = [];
  let nr = 0;
  for (const e of elemente) {
    if (e.type !== INST_LEITUNG || e.data.gewerk !== "lu") continue;
    const art = KANAL_ART[e.data.art];
    if (!art || e.data.punkte.length < 2) continue;
    nr++;
    const enden = [e.data.punkte[0]!, e.data.punkte[e.data.punkte.length - 1]!];
    const ventilIds: string[] = [];
    for (const [id, l] of lage) {
      if (l.geschossId !== e.data.geschossId) continue;
      if (enden.some((p) => Math.hypot(p.x - l.x, p.y - l.y) <= ANSCHLUSS_TOL_CM)) ventilIds.push(id);
    }
    const form = e.data.eigenschaften?.querschnitt;
    kanaele.push({
      id: e.id,
      name: e.data.name || `Kanal ${KANAL_ART_NAME[art]} ${nr}`,
      art,
      form: typeof form === "string" && FORMEN.includes(form) ? (form as KanalForm) : null,
      laenge_m: Math.round(leitungLaenge(e.data, symbole).gesamt_m * 100) / 100,
      ventilIds,
    });
  }
  return { ventile, kanaele };
}

export const KANAL_ART_TEXT = KANAL_ART_NAME;

// ---------------------------------------------------------------- Eingaben ändern

/** Setzt ein Feld einer Fläche in den Raum-Eingaben (unveränderlich). */
export function mitFlaeche(d: AuslRaumData, key: string, aenderung: Partial<AuslRaumData["flaechen"][string]>): AuslRaumData {
  const alt = d.flaechen[key] ?? { grenzt: null, gegen_c: null, u_wert: null };
  return { ...d, flaechen: { ...d.flaechen, [key]: { ...alt, ...aenderung } } };
}

/** Legt „grenzt an“ für alle Flächen fest, bei denen es noch fehlt. */
export function mitGrenztFuerOffene(d: AuslRaumData, keys: readonly string[], grenzt: NonNullable<AuslRaumData["flaechen"][string]["grenzt"]>): AuslRaumData {
  let aus = d;
  for (const key of keys) if (aus.flaechen[key]?.grenzt == null) aus = mitFlaeche(aus, key, { grenzt });
  return aus;
}

/** Setzt oder entfernt den eigenen U-Wert einer Öffnung. */
export function mitOeffnungU(p: AuslProjektData, id: string, u: number | null): AuslProjektData {
  const oeffnungen = { ...p.oeffnungen };
  if (u == null) delete oeffnungen[id];
  else oeffnungen[id] = u;
  return { ...p, oeffnungen };
}

/** Setzt eigene Werte eines Heizkreises; ein Eintrag ohne Werte fällt weg. */
export function mitHeizkreis(p: AuslProjektData, id: string, aenderung: Partial<AuslProjektData["heizkreise"][string]>): AuslProjektData {
  const neu = { ...(p.heizkreise[id] ?? {}), ...aenderung };
  const heizkreise = { ...p.heizkreise };
  if (neu.innen_mm == null && neu.k_w_m2k == null && neu.zusatz_mbar == null) delete heizkreise[id];
  else heizkreise[id] = neu;
  return { ...p, heizkreise };
}

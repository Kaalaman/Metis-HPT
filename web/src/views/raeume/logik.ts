/**
 * Reine Hilfen der Räume-Ansicht (ohne DOM und ohne Signale, mit node:test prüfbar):
 * Anzeige leerer Werte, Daten zum Speichern (`flaeche`, `raum_daten`), neue Verlegepläne
 * aus dem Material, Rechteck-Aussparung, Deckenprofil, Stückliste, Abwicklung.
 */
import type { Material } from "../../../../shared/library.ts";
import type { AufmassData, AussparungData, AussparungMass, Deckenprofil, FlaecheData, ProfilPunkt, RaumDatenData } from "../../../../shared/raum/model.ts";
import type { LattungEinstellungen } from "../../../../shared/verlegeplan/lattung.ts";
import type { PlattenStueck } from "../../../../shared/verlegeplan/layout.ts";
import { einstellungenMitFormat, vorschlagAusMaterial } from "../../../../shared/verlegeplan/model.ts";
import type { FlaecheInfo, RaumInfo, VerlegeplanGespeichert } from "../../modell/raumdaten.ts";

type Pkt = { x: number; y: number };

export const LEER = "–";

/** Zahl in deutscher Schreibweise; null, undefined und Ungültiges als "–" (nie als 0). */
export function z(n: number | null | undefined, nachkomma = 2, einheit = ""): string {
  if (n == null || !Number.isFinite(n)) return LEER;
  const t = n.toLocaleString("de-DE", { minimumFractionDigits: nachkomma, maximumFractionDigits: nachkomma });
  return einheit ? `${t} ${einheit}` : t;
}

// ---------------------------------------------------------------- Aufmaß

/**
 * Kennung des Umrisses im Editor der Flächenansicht. Der gemessene Umriss wird dort wie eine
 * Aussparung bearbeitet (gleicher Zeichenkern); gespeichert wird er in `FlaecheData.aufmass`.
 * Aussparungen haben zufällige ids, die nie so heißen.
 */
export const UMRISS = "umriss";
export const UMRISS_NAME = "Umriss (Aufmaß)";

/** Neues Aufmaß aus dem abgeleiteten Umriss: zunächst genau dieser, ohne Maße und Bedingungen; Kante j ↔ Raumkante j. */
export function neuesAufmass(abgeleitet: readonly Pkt[]): AufmassData {
  return {
    punkte: abgeleitet.map((p) => ({ x: p.x, y: p.y })),
    grundlage: abgeleitet.map((p) => ({ x: p.x, y: p.y })),
    kanten: abgeleitet.map((_, i) => i),
  };
}

/**
 * Zuordnung der Kanten zum Grundriss (`AufmassData.kanten`) nach einer Änderung der Ecken
 * nachführen. Eine Ecke mehr: Die geteilte Kante gehört mit beiden Stücken zu ihrer Raumkante.
 * Eine Ecke weniger: Die beiden Kanten an der Ecke werden eine, mit der Raumkante der vorderen.
 * Welche Ecke dazukam oder wegfiel, ergibt sich aus dem Vergleich der Punkte (die übrigen bleiben
 * beim Einfügen und Löschen, wo sie sind). Ohne bekannte Zuordnung: keine.
 */
export function kantenNach(alt: Pick<AufmassData, "punkte" | "grundlage" | "kanten">, neu: readonly Pkt[]): number[] | undefined {
  const n = alt.punkte.length;
  const k = Array.isArray(alt.kanten) && alt.kanten.length === n ? alt.kanten : n === alt.grundlage.length ? alt.punkte.map((_, i) => i) : null;
  if (!k) return undefined;
  if (neu.length === n) return [...k];
  const d = (p: Pkt, q: Pkt): number => Math.hypot(p.x - q.x, p.y - q.y);
  // Bestes i: ohne neu[i] (Einfügen) bzw. ohne alt[i] (Löschen) stimmen die übrigen Punkte am besten überein.
  const bestes = (lang: readonly Pkt[], kurz: readonly Pkt[]): number => {
    let best = 0;
    let fehler = Infinity;
    for (let i = 0; i < lang.length; i++) {
      let s = 0;
      for (let j = 0; j < kurz.length; j++) s += d(kurz[j]!, lang[j < i ? j : j + 1]!);
      if (s < fehler) {
        fehler = s;
        best = i;
      }
    }
    return best;
  };
  if (neu.length === n + 1) {
    const i = bestes(neu, alt.punkte);
    const aus = [...k];
    aus.splice(i, 0, k[(i - 1 + n) % n]!);
    return aus;
  }
  if (neu.length === n - 1) {
    const i = bestes(alt.punkte, neu);
    return k.filter((_, j) => j !== i);
  }
  return undefined;
}

/** Aufmaß als Form für den Zeichenkern. */
export function umrissAlsForm(a: AufmassData): AussparungData {
  const form: AussparungData = { id: UMRISS, name: UMRISS_NAME, punkte: a.punkte };
  if (a.masse?.length) form.masse = a.masse;
  if (a.bedingungen?.length) form.bedingungen = a.bedingungen;
  return form;
}

/** Bearbeitete Form zurück ins Aufmaß (Grundlage und Versatz bleiben). */
export function aufmassMitForm(alt: AufmassData, form: AussparungData): AufmassData {
  const aus: AufmassData = { ...alt, punkte: form.punkte };
  const kanten = kantenNach(alt, form.punkte);
  if (kanten) aus.kanten = kanten;
  else delete aus.kanten;
  if (form.masse?.length) aus.masse = form.masse;
  else delete aus.masse;
  if (form.bedingungen?.length) aus.bedingungen = form.bedingungen;
  else delete aus.bedingungen;
  return aus;
}

const rund4 = (v: number): number => Math.round(v * 1e4) / 1e4 + 0;

/**
 * Liegt eine Ecke des Aufmaßes links oder oberhalb von 0, wird die ganze Fläche verschoben, bis
 * wieder alle Koordinaten >= 0 sind: Aufmaß und Aussparungen des Nutzers, Abstände zum linken und
 * oberen Rand mit. `versatz` zählt die Verschiebung mit (shared/raum/model.ts, `AufmassData`).
 */
export function normiereAufmass(a: AufmassData, aussparungen: readonly AussparungData[]): { aufmass: AufmassData; aussparungen: AussparungData[] } {
  const sx = Math.max(0, -Math.min(...a.punkte.map((p) => p.x)));
  const sy = Math.max(0, -Math.min(...a.punkte.map((p) => p.y)));
  if (!(sx > 0) && !(sy > 0)) return { aufmass: a, aussparungen: [...aussparungen] };
  const schiebe = (p: Pkt): Pkt => ({ x: rund4(p.x + sx), y: rund4(p.y + sy) });
  const masse = (liste: AussparungMass[] | undefined): AussparungMass[] | undefined =>
    liste?.map((m) => (m.art !== "abstand" ? m : m.rand === "links" ? { ...m, wert_cm: m.wert_cm + sx } : m.rand === "oben" ? { ...m, wert_cm: m.wert_cm + sy } : m));
  const v = a.versatz ?? { x: 0, y: 0 };
  return {
    aufmass: { ...a, punkte: a.punkte.map(schiebe), versatz: { x: rund4(v.x + sx), y: rund4(v.y + sy) } },
    aussparungen: aussparungen.map((x) => {
      const neu: AussparungData = { ...x, punkte: x.punkte.map(schiebe) };
      const m = masse(x.masse);
      if (m) neu.masse = m;
      return neu;
    }),
  };
}

/** Startpunkte der Verlegepläne um (dx, dy) verschieben (die Fläche selbst wurde verschoben). */
export function verschobenePlanStarts(plaene: Record<string, unknown> | undefined, dx: number, dy: number): Record<string, unknown> | undefined {
  if (!plaene || typeof plaene !== "object") return plaene;
  const aus: Record<string, unknown> = {};
  for (const [k, plan] of Object.entries(plaene)) {
    const e = (plan as { einstellungen?: { start?: { x?: unknown; y?: unknown } } } | null)?.einstellungen;
    const s = e?.start;
    if (!s || typeof s.x !== "number" || typeof s.y !== "number") {
      aus[k] = plan;
      continue;
    }
    aus[k] = { ...(plan as object), einstellungen: { ...e, start: { x: rund4(s.x + dx), y: rund4(s.y + dy) } } };
  }
  return aus;
}

/** Die Änderung am Grundriss übernehmen: Grundlage = jetziger abgeleiteter Umriss (ohne Versatz); die Form bleibt. */
export function aufmassGrundlageNeu(a: AufmassData, grundriss: readonly Pkt[]): AufmassData {
  const v = a.versatz ?? { x: 0, y: 0 };
  return { ...a, grundlage: grundriss.map((p) => ({ x: rund4(p.x - v.x), y: rund4(p.y - v.y) })) };
}

/** Paare nicht benachbarter Ecken (mögliche Diagonalen) eines Vielecks mit n Ecken. */
export function diagonalPaare(n: number): [number, number][] {
  const aus: [number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if (!(i === 0 && j === n - 1)) aus.push([i, j]);
  return aus;
}

// ---------------------------------------------------------------- Speichern

/** Daten des `flaeche`-Elements einer Fläche mit einer Änderung; Vorhandenes bleibt erhalten. */
export function flaecheDatenMit(f: FlaecheInfo, teil: Partial<Pick<FlaecheData, "aufbauId" | "aussparungen" | "verlegeplaene" | "aufmass">>): FlaecheData {
  const alt = f.element?.data;
  const data: FlaecheData = {
    ...alt,
    geschossId: f.geschossId,
    raumKey: f.raumKey,
    flaecheKey: f.flaecheKey,
    aufbauId: alt?.aufbauId ?? null,
    aussparungen: Array.isArray(alt?.aussparungen) ? alt.aussparungen : [],
    ...teil,
  };
  return data;
}

/** Daten eines `flaeche`-Elements ohne die Marke "neu, bitte prüfen"; alles andere bleibt. */
export function flaecheDatenOhnePruefmarke(data: FlaecheData): FlaecheData {
  const { neuPruefen: _weg, ...rest } = data;
  return rest;
}

/** Was an einem verwaisten Raum hängt, als kurzer Text ("Höhe/Decke, 3 Flächen (2 mit Aufbau), 1 Verlegeplan"). */
export function verwaistText(v: { hatRaumDaten: boolean; flaechen: number; mitAufbau: number; plaene: number }): string {
  const teile: string[] = [];
  if (v.hatRaumDaten) teile.push("Höhe/Decke");
  if (v.flaechen > 0) teile.push(`${v.flaechen} ${v.flaechen === 1 ? "Fläche" : "Flächen"}${v.mitAufbau > 0 ? ` (${v.mitAufbau} mit Aufbau)` : ""}`);
  if (v.plaene > 0) teile.push(`${v.plaene} ${v.plaene === 1 ? "Verlegeplan" : "Verlegepläne"}`);
  return teile.length > 0 ? teile.join(", ") : "nur der Name";
}

/** Daten des `raum_daten`-Elements eines Raums mit einer Änderung. */
export function raumDatenMit(r: RaumInfo, teil: Partial<Pick<RaumDatenData, "deckenprofil" | "hoehe_cm">>): RaumDatenData {
  const alt = r.daten?.data;
  return {
    ...alt,
    geschossId: r.geschossId,
    raumKey: r.raumKey,
    deckenprofil: alt?.deckenprofil ?? null,
    hoehe_cm: alt?.hoehe_cm ?? null,
    ...teil,
  };
}

/** Verlegepläne einer Fläche mit einem gesetzten (oder mit null entfernten) Plan. */
export function verlegeplaeneMit(f: FlaecheInfo, schichtIndex: number, plan: VerlegeplanGespeichert | null): Record<string, unknown> {
  const neu: Record<string, unknown> = { ...(f.element?.data.verlegeplaene ?? {}) };
  if (plan) neu[String(schichtIndex)] = plan;
  else delete neu[String(schichtIndex)];
  return neu;
}

// ---------------------------------------------------------------- Neue Verlegepläne

export interface NeuerPlan {
  plan: VerlegeplanGespeichert;
  /** Was nicht aus dem Material kam (Klartext für die Anzeige). */
  hinweise: string[];
}

/**
 * Neuer Plattenplan. Neue Pläne beginnen im Verfahren "system" (Reihen mit Versatz, Reste,
 * Leisten) ohne Voreinstellung und ohne eigene Werte: Die Werte kommen aus der Verlegeregel bzw.
 * dem Format des Materials, was fehlt, bleibt leer und wird im Plan gemeldet.
 * Die Einstellungen des einfachen Rasters werden wie bisher mit angelegt (zum Umschalten):
 * Hat das Material ein Format, gilt es dort als Vorschlag; sonst eigene Eingabe mit leerem Format.
 * Die Hinweise zu diesen Raster-Einstellungen ("Keine Fugenbreite hinterlegt …") gehören NICHT zum
 * neuen Plan – er benutzt das Raster nicht. Sie erscheinen erst beim Umschalten auf das einfache
 * Raster (`rasterHinweise`); was dem System-Plan fehlt, meldet der Plan selbst (Hinweise zu den Vorgaben).
 */
export function neuerPlattenPlan(m: Material): NeuerPlan {
  const v = vorschlagAusMaterial(m);
  const system = { verfahren: "system" as const, system: { voreinstellung: null, eigene: {} } };
  const plan: VerlegeplanGespeichert =
    v.status === "ok"
      ? { art: "platten", materialId: m.id, formatQuelle: "vorschlag", einstellungen: v.einstellungen, ...system }
      : { art: "platten", materialId: m.id, formatQuelle: "eigen", einstellungen: einstellungenMitFormat(0, 0), ...system };
  return { plan, hinweise: rasterHinweise(plan, m) };
}

/**
 * Hinweise zu den neutral vorbelegten Werten des einfachen Rasters ("Keine Fugenbreite hinterlegt –
 * 0 mm vorbelegt", "Kein Verband hinterlegt – Kreuzfuge vorbelegt", "Format fehlt …").
 * Nur für Plattenpläne, die das einfache Raster tatsächlich benutzen (Verfahren "raster" oder – bei
 * älteren Plänen – ohne Angabe); im Verfahren "system" leer. Ein Hinweis entfällt, sobald der Wert
 * im Plan nicht mehr der neutralen Vorbelegung entspricht (der Nutzer hat ihn selbst gesetzt).
 */
export function rasterHinweise(plan: VerlegeplanGespeichert | null | undefined, m: Material | undefined): string[] {
  if (!plan || plan.art !== "platten" || plan.verfahren === "system" || !m) return [];
  const v = vorschlagAusMaterial(m);
  const e = plan.einstellungen;
  if (v.status !== "ok") return plan.formatQuelle === "vorschlag" || !(e.l_mm > 0) || !(e.b_mm > 0) ? [v.grund] : [];
  const aus: string[] = [];
  // Die Texte kommen aus `vorschlagAusMaterial` (dort je fehlendem Wert einer).
  if (m.verarbeitung?.fuge_mm == null && e.fuge_mm === 0) aus.push(...v.hinweise.filter((h) => h.includes("Fugenbreite")));
  if (m.verarbeitung?.verband == null && e.verband === "kreuz") aus.push(...v.hinweise.filter((h) => h.includes("Verband")));
  return aus;
}

/** Neuer Lattungsplan; der Achsabstand kommt nur aus dem Material, wenn er dort hinterlegt ist. */
export function neuerLattungPlan(m: Material): NeuerPlan {
  const a = m.verarbeitung?.achsabstand_mm;
  const hat = typeof a === "number" && Number.isFinite(a) && a > 0;
  const einstellungen: LattungEinstellungen = {
    achsabstand_mm: hat ? a : 0,
    winkel_grad: 0,
    start: { x: 0, y: 0 },
    versatz_mm: 0,
    randabstand_mm: 0,
    lieferlaenge_mm: null,
    stossen: false,
    saegeschnitt_mm: 0,
  };
  return {
    plan: { art: "lattung", materialId: m.id, achsQuelle: hat ? "vorschlag" : "eigen", einstellungen },
    hinweise: hat ? [] : ["Kein Achsabstand hinterlegt – bitte eingeben"],
  };
}

/** Hat das Material ein vollständiges Plattenformat (Länge und Breite)? */
export function hatFormat(m: Material | undefined): boolean {
  return !!m && vorschlagAusMaterial(m).status === "ok";
}

// ---------------------------------------------------------------- Aussparung

export interface RechteckEingabe {
  name: string;
  /** Abstand vom linken Rand der Fläche. */
  links_cm: number;
  /** Boden/Decke: Abstand vom oberen Rand. Wand: Unterkante über dem Boden. */
  lage_cm: number;
  breite_cm: number;
  hoehe_cm: number;
}

/**
 * Rechteckige Nutzer-Aussparung in Flächenkoordinaten. Bei Wänden zählt `lage_cm` vom Boden
 * nach oben (der Boden liegt in der Wandansicht unten bei y = bodenY), sonst vom oberen Rand.
 * null bei Breite oder Höhe ≤ 0.
 */
export function rechteckAussparung(f: Pick<FlaecheInfo, "detail">, e: RechteckEingabe, id: string): AussparungData | null {
  if (!(e.breite_cm > 0) || !(e.hoehe_cm > 0)) return null;
  const x0 = e.links_cm;
  const y0 = f.detail.art === "wand" ? f.detail.bodenY_cm - e.lage_cm - e.hoehe_cm : e.lage_cm;
  return {
    id,
    name: e.name.trim() || "Aussparung",
    punkte: [
      { x: x0, y: y0 },
      { x: x0 + e.breite_cm, y: y0 },
      { x: x0 + e.breite_cm, y: y0 + e.hoehe_cm },
      { x: x0, y: y0 + e.hoehe_cm },
    ],
  };
}

// ---------------------------------------------------------------- Deckenprofil

/** Größter Abstand der Raumecken von der Geraden durch a und b (Raumtiefe quer zur Bezugslinie). */
export function tiefeQuerZu(polygon: readonly Pkt[], a: Pkt, b: Pkt): number {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(l > 1e-9)) return 0;
  let max = 0;
  for (const p of polygon) max = Math.max(max, Math.abs(((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / l));
  return Math.round(max * 1000) / 1000;
}

/** Index der Raumkante, auf der die Bezugslinie des Profils liegt; -1, wenn keine passt. */
export function bezugsKante(r: Pick<RaumInfo, "kanten">, profil: Deckenprofil | null): number {
  if (!profil) return -1;
  const nah = (p: Pkt, q: Pkt): boolean => Math.hypot(p.x - q.x, p.y - q.y) < 0.5;
  return r.kanten.findIndex((k) => (nah(k.a, profil.bezug.a) && nah(k.b, profil.bezug.b)) || (nah(k.a, profil.bezug.b) && nah(k.b, profil.bezug.a)));
}

/**
 * Dachschräge über zwei Wandhöhen: Bezugslinie = Raumkante `kante`, gegenüber im Abstand der
 * Raumtiefe quer dazu. Beide Höhen gibt der Nutzer vor.
 */
export function profilZweiHoehen(r: Pick<RaumInfo, "kanten" | "polygon">, kante: number, hoeheBezug_cm: number, hoeheGegenueber_cm: number): Deckenprofil | null {
  const k = r.kanten[kante];
  if (!k) return null;
  const tiefe = tiefeQuerZu(r.polygon, k.a, k.b);
  if (!(tiefe > 0)) return null;
  return {
    bezug: { a: { ...k.a }, b: { ...k.b } },
    punkte: [
      { abstand_cm: 0, hoehe_cm: hoeheBezug_cm },
      { abstand_cm: tiefe, hoehe_cm: hoeheGegenueber_cm },
    ],
  };
}

/**
 * Bezugslinie auf eine andere Raumkante legen. Bei zwei Profilpunkten rückt der zweite auf die
 * neue Raumtiefe; bei mehr Punkten bleiben die Abstände, wie sie sind.
 */
export function profilMitBezug(r: Pick<RaumInfo, "kanten" | "polygon">, profil: Deckenprofil, kante: number): Deckenprofil | null {
  const k = r.kanten[kante];
  if (!k) return null;
  let punkte = profil.punkte.map((p) => ({ ...p }));
  if (punkte.length === 2) {
    const tiefe = tiefeQuerZu(r.polygon, k.a, k.b);
    if (tiefe > 0) punkte = [{ ...punkte[0]!, abstand_cm: 0 }, { ...punkte[1]!, abstand_cm: tiefe }];
  }
  return { bezug: { a: { ...k.a }, b: { ...k.b } }, punkte };
}

/** Knickpunkt in die Mitte des längsten Profilstücks einfügen (Höhe dort wie bisher, also ohne Formänderung). */
export function profilMitKnick(profil: Deckenprofil): Deckenprofil {
  const p = profil.punkte;
  let bei = 0;
  let max = -1;
  for (let i = 0; i + 1 < p.length; i++) {
    const d = p[i + 1]!.abstand_cm - p[i]!.abstand_cm;
    if (d > max) {
      max = d;
      bei = i;
    }
  }
  const a = p[bei];
  const b = p[bei + 1];
  if (!a || !b) return profil;
  const neu: ProfilPunkt = { abstand_cm: (a.abstand_cm + b.abstand_cm) / 2, hoehe_cm: (a.hoehe_cm + b.hoehe_cm) / 2 };
  return { ...profil, punkte: [...p.slice(0, bei + 1), neu, ...p.slice(bei + 1)] };
}

/** Einen Profilpunkt ändern; die Liste bleibt nach Abstand geordnet. */
export function profilMitPunkt(profil: Deckenprofil, index: number, teil: Partial<ProfilPunkt>): Deckenprofil {
  const punkte = profil.punkte.map((p, i) => (i === index ? { ...p, ...teil } : { ...p }));
  punkte.sort((x, y) => x.abstand_cm - y.abstand_cm);
  return { ...profil, punkte };
}

// ---------------------------------------------------------------- Stückliste

export interface StuecklistenZeile {
  ganz: boolean;
  laenge_mm: number;
  breite_mm: number;
  anzahl: number;
  /** Davon als zu klein markiert. */
  zuKlein: number;
}

/** Stücke nach Maß zusammenfassen: ganze Platten zuerst, dann Zuschnitte von groß nach klein. */
export function stueckliste(stuecke: readonly Pick<PlattenStueck, "ganz" | "laenge_mm" | "breite_mm" | "zuKlein">[]): StuecklistenZeile[] {
  const map = new Map<string, StuecklistenZeile>();
  for (const s of stuecke) {
    const l = Math.round(s.laenge_mm * 10) / 10;
    const b = Math.round(s.breite_mm * 10) / 10;
    const key = `${s.ganz ? 1 : 0}|${l}|${b}`;
    let zeile = map.get(key);
    if (!zeile) map.set(key, (zeile = { ganz: s.ganz, laenge_mm: l, breite_mm: b, anzahl: 0, zuKlein: 0 }));
    zeile.anzahl++;
    if (s.zuKlein) zeile.zuKlein++;
  }
  return [...map.values()].sort(
    (a, b) => Number(b.ganz) - Number(a.ganz) || b.laenge_mm * b.breite_mm - a.laenge_mm * a.breite_mm || b.laenge_mm - a.laenge_mm,
  );
}

// ---------------------------------------------------------------- Abwicklung

export interface AbwicklungTeil {
  flaecheKey: string;
  /** Verschiebung der Flächenkoordinaten in der Übersicht. */
  dx: number;
  dy: number;
  breite: number;
  hoehe: number;
}

export interface Abwicklung {
  teile: AbwicklungTeil[];
  breite: number;
  hoehe: number;
}

/**
 * Lage der Flächen in der Raumübersicht: oben Boden und Decken nebeneinander, darunter die
 * Wände in einer Reihe, unten bündig (Boden der Wände auf einer Linie).
 */
export function abwicklung(flaechen: readonly Pick<FlaecheInfo, "flaecheKey" | "art" | "polygon">[], luecke = 60): Abwicklung {
  const mass = (f: Pick<FlaecheInfo, "polygon">): { b: number; h: number } => ({
    b: Math.max(0, ...f.polygon.map((p) => p.x)),
    h: Math.max(0, ...f.polygon.map((p) => p.y)),
  });
  const teile: AbwicklungTeil[] = [];
  let x = 0;
  let obenH = 0;
  for (const f of flaechen.filter((q) => q.art !== "wand")) {
    const m = mass(f);
    teile.push({ flaecheKey: f.flaecheKey, dx: x, dy: 0, breite: m.b, hoehe: m.h });
    x += m.b + luecke;
    obenH = Math.max(obenH, m.h);
  }
  let breite = Math.max(0, x - luecke);
  const waende = flaechen.filter((q) => q.art === "wand");
  const wandH = Math.max(0, ...waende.map((w) => mass(w).h));
  const y0 = obenH > 0 ? obenH + luecke : 0;
  x = 0;
  for (const w of waende) {
    const m = mass(w);
    teile.push({ flaecheKey: w.flaecheKey, dx: x, dy: y0 + wandH - m.h, breite: m.b, hoehe: m.h });
    x += m.b + luecke / 2;
  }
  if (waende.length > 0) breite = Math.max(breite, x - luecke / 2);
  return { teile, breite, hoehe: waende.length > 0 ? y0 + wandH : obenH };
}

/** Punkte für das SVG-Attribut `points`. */
export function punkteText(p: readonly Pkt[], dx = 0, dy = 0): string {
  return p.map((q) => `${Math.round((q.x + dx) * 100) / 100},${Math.round((q.y + dy) * 100) / 100}`).join(" ");
}

/** Pfad für ein Vieleck mit Löchern (fill-rule evenodd). */
export function pfadText(aussen: readonly Pkt[], loecher: readonly (readonly Pkt[])[] = []): string {
  const ring = (p: readonly Pkt[]): string =>
    p.length === 0 ? "" : "M" + p.map((q) => `${Math.round(q.x * 100) / 100} ${Math.round(q.y * 100) / 100}`).join("L") + "Z";
  return [aussen, ...loecher].map(ring).join("");
}

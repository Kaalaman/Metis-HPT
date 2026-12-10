/**
 * Reine Logik der Installationsansicht – ohne DOM, ohne Signale, mit node:test prüfbar:
 * Symboltransformation, Treffertest, Anlegen und
 * Ändern der Elementdaten, Namen und Anzeigeformate.
 *
 * Modell in cm, y nach unten. `zoom` = Pixel je cm der Zeichenfläche.
 */
import type { Punkt } from "../../../../shared/installation/geo.ts";
import { abstand, abstandPunktStrecke, drehe, flaeche, punktInVieleck } from "../../../../shared/installation/geo.ts";
import { ART_HEIZKREIS, artVon, leereEigenschaften, type KatalogArt } from "../../../../shared/installation/katalog.ts";
import {
  INST_HEIZKREIS,
  INST_LEITUNG,
  INST_PUNKT,
  type Gewerk,
  type InstElement,
  type InstHeizkreisData,
  type InstLeitungData,
  type InstPunktData,
} from "../../../../shared/installation/model.ts";
import { hoehenListe } from "../../../../shared/installation/rechnen.ts";

/* ---------- Symbole ---------- */

/** Kantenlänge des Symbolfelds im Katalog (−20 … 20). */
export const SYMBOL_FELD = 40;
/** Grenzen der Symbolgröße am Bildschirm. Reine Darstellung, kein Maß des Bauteils. */
export const SYMBOL_MIN_PX = 16;
export const SYMBOL_MAX_PX = 44;

/**
 * Maßstab eines Symbols: cm im Modell je Einheit des Symbolfelds.
 * Grundgröße 1 (Feld = 40 cm wie im Entwurf); am Bildschirm wird das Feld nie
 * kleiner als SYMBOL_MIN_PX und nie größer als SYMBOL_MAX_PX gezeichnet.
 */
export function symbolMassstab(zoom: number): number {
  if (!(zoom > 0)) return 1;
  const px = Math.min(SYMBOL_MAX_PX, Math.max(SYMBOL_MIN_PX, SYMBOL_FELD * zoom));
  return px / (SYMBOL_FELD * zoom);
}

/** Halbe Kantenlänge des Symbolfelds im Modell (cm) – Umkreis für Auswahlrahmen und Treffertest. */
export function symbolRadiusCm(zoom: number): number {
  return (SYMBOL_FELD / 2) * symbolMassstab(zoom);
}

export interface SymbolLage {
  x: number;
  y: number;
  winkel_grad?: number | undefined;
}

/** SVG-Transform für ein Symbol an seiner Stelle (Modellkoordinaten): verschieben, drehen, skalieren. */
export function symbolTransform(l: SymbolLage, zoom: number): string {
  const w = normWinkel(l.winkel_grad ?? 0);
  const s = symbolMassstab(zoom);
  return `translate(${rund(l.x)} ${rund(l.y)})${w ? ` rotate(${rund(w)})` : ""} scale(${rund(s, 5)})`;
}

/** Punkt des Symbolfelds → Modell (dieselbe Abbildung wie symbolTransform). */
export function symbolZuModell(lokal: Punkt, l: SymbolLage, zoom: number): Punkt {
  const s = symbolMassstab(zoom);
  const d = drehe({ x: lokal.x * s, y: lokal.y * s }, l.winkel_grad ?? 0);
  return { x: l.x + d.x, y: l.y + d.y };
}

/** Modell → Punkt des Symbolfelds (Umkehrung). */
export function modellZuSymbol(p: Punkt, l: SymbolLage, zoom: number): Punkt {
  const s = symbolMassstab(zoom);
  const d = drehe({ x: p.x - l.x, y: p.y - l.y }, -(l.winkel_grad ?? 0));
  return { x: d.x / s, y: d.y / s };
}

/** Winkel in den Bereich [0, 360). */
export function normWinkel(grad: number): number {
  if (!Number.isFinite(grad)) return 0;
  const w = grad % 360;
  return w < 0 ? w + 360 : w === 0 ? 0 : w;
}

function rund(v: number, stellen = 3): number {
  const f = 10 ** stellen;
  const r = Math.round(v * f) / f;
  return r === 0 ? 0 : r;
}

/* ---------- Gültigkeit und Namen ---------- */

const istZahl = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const istPunkt = (v: unknown): v is Punkt => typeof v === "object" && v !== null && istZahl((v as Punkt).x) && istZahl((v as Punkt).y);
const istPunktListe = (v: unknown): v is Punkt[] => Array.isArray(v) && v.every(istPunkt);
const GEWERK_KENNUNGEN: readonly string[] = ["el", "wa", "fb", "lu"];

/** Prüft die Form eines gespeicherten Elements, damit fremde oder alte Daten die Ansicht nicht brechen. */
export function istInstElement(el: { id: string; type: string; data: unknown }): el is InstElement {
  const d = el.data as Record<string, unknown> | null;
  if (typeof d !== "object" || d === null) return false;
  if (typeof d.geschossId !== "string" || !GEWERK_KENNUNGEN.includes(d.gewerk as string)) return false;
  if (el.type === INST_PUNKT) return typeof d.art === "string" && istZahl(d.x) && istZahl(d.y);
  if (el.type === INST_LEITUNG) return typeof d.art === "string" && istPunktListe(d.punkte) && d.punkte.length >= 2;
  if (el.type === INST_HEIZKREIS) {
    return d.gewerk === "fb" && istPunktListe(d.flaeche) && (d.anschluss == null || istPunkt(d.anschluss)) && (d.zuleitung == null || istPunktListe(d.zuleitung));
  }
  return false;
}

/**
 * Gültiges Element mit aufgefüllten Pflichtfeldern (`name`, `eigenschaften`, beim
 * Heizkreis `zuleitung`, `anschluss`, `muster`, `winkel_grad`); null, wenn die Form
 * nicht passt. Ist nichts aufzufüllen, kommt DASSELBE Objekt zurück.
 */
export function leseInstElement(el: { id: string; type: string; data: unknown }): InstElement | null {
  if (!istInstElement(el)) return null;
  const d = el.data as unknown as Record<string, unknown>;
  const fehlt: Record<string, unknown> = {};
  if (typeof d.name !== "string") fehlt.name = "";
  if (typeof d.eigenschaften !== "object" || d.eigenschaften === null) fehlt.eigenschaften = {};
  if (el.type === INST_LEITUNG && d.hoehen_cm != null && !Array.isArray(d.hoehen_cm)) fehlt.hoehen_cm = null;
  if (el.type === INST_HEIZKREIS) {
    if (!Array.isArray(d.zuleitung)) fehlt.zuleitung = [];
    if (d.anschluss === undefined) fehlt.anschluss = null;
    if (d.muster !== "maeander" && d.muster !== "schnecke") fehlt.muster = "maeander";
    if (!istZahl(d.winkel_grad)) fehlt.winkel_grad = 0;
    if (!istZahl(d.verlegeabstand_cm)) fehlt.verlegeabstand_cm = null;
    if (!istZahl(d.randabstand_cm)) fehlt.randabstand_cm = null;
  }
  if (Object.keys(fehlt).length === 0) return el;
  return { ...el, data: { ...d, ...fehlt } } as unknown as InstElement;
}

/** Katalogart eines Elements (Heizkreise haben kein eigenes `art`-Feld). */
export function artVonElement(el: InstElement): KatalogArt | undefined {
  return artVon(el.type === INST_HEIZKREIS ? ART_HEIZKREIS : el.data.art);
}

/** Anzeigename der Art, z. B. "Steckdose"; unbekannte Kennungen erscheinen unverändert. */
export function artName(el: InstElement): string {
  const a = artVonElement(el);
  if (a) return a.name;
  return el.type === INST_HEIZKREIS ? "Heizkreis" : el.data.art;
}

/** Name für Listen und Überschriften; ohne vergebenen Namen der Name der Art. */
export function elementName(el: InstElement): string {
  const n = typeof el.data.name === "string" ? el.data.name.trim() : "";
  return n || artName(el);
}

/** Wohin ein Klick auf eine Stufe der Pfadleiste führt; null = kein Ziel (bleibt Text). */
export type PfadZiel = "geschoss" | "gewerk" | null;

export interface PfadStufe {
  text: string;
  ziel: PfadZiel;
}

/**
 * Stufen der Pfadleiste: Installation › Geschoss › Gewerk [› Auswahl].
 *  - "Installation" hat kein eigenes Ziel (der Reiter ist schon offen) und bleibt Text.
 *  - Geschoss: zur Übersicht des Geschosses (Auswahl aufheben, Zeichnen beenden, alles zeigen).
 *  - Gewerk: nur mit Auswahl ein Ziel (Auswahl aufheben, Ebene bleibt); sonst die aktuelle Stelle.
 *  - Auswahl: Name des gewählten Elements bzw. "n Elemente"; immer die letzte Stufe.
 * Die letzte Stufe hat nie ein Ziel. Ohne Geschoss nur "Installation".
 */
export function pfadStufen(e: { geschoss: string | null; gewerk: string; auswahl: readonly string[] }): PfadStufe[] {
  const stufen: PfadStufe[] = [{ text: "Installation", ziel: null }];
  if (e.geschoss == null) return stufen;
  stufen.push({ text: e.geschoss, ziel: "geschoss" }, { text: e.gewerk, ziel: "gewerk" });
  if (e.auswahl.length === 1) stufen.push({ text: e.auswahl[0]!, ziel: null });
  else if (e.auswahl.length > 1) stufen.push({ text: `${e.auswahl.length} Elemente`, ziel: null });
  stufen[stufen.length - 1]!.ziel = null;
  return stufen;
}

/** Nächster freier Name "Basis n" (n ab 1), z. B. "Steckdose 3". */
export function naechsterName(basis: string, vorhandene: Iterable<string>): string {
  const belegt = new Set<number>();
  for (const v of vorhandene) {
    const t = v.trim();
    if (!t.startsWith(basis + " ")) continue;
    const n = Number(t.slice(basis.length + 1));
    if (Number.isInteger(n) && n > 0) belegt.add(n);
  }
  let n = 1;
  while (belegt.has(n)) n++;
  return `${basis} ${n}`;
}

/* ---------- Anlegen ---------- */

const kopie = (p: Punkt): Punkt => ({ x: rund(p.x), y: rund(p.y) });

/** Neues Symbol. Alle technischen Felder leer. */
export function neuerPunkt(geschossId: string, art: KatalogArt, p: Punkt, name: string): InstPunktData {
  return {
    geschossId,
    gewerk: art.gewerk,
    art: art.kennung,
    name,
    x: rund(p.x),
    y: rund(p.y),
    winkel_grad: 0,
    hoehe_cm: null,
    raumKey: null,
    kreis: null,
    eigenschaften: leereEigenschaften(art.kennung),
    materialId: null,
    notiz: "",
  };
}

/** Punkte, die (fast) auf dem Vorgänger liegen, weglassen. */
export function bereinigeLinienzug(punkte: readonly Punkt[], min_cm = 0.5): Punkt[] {
  const aus: Punkt[] = [];
  for (const p of punkte) {
    const letzter = aus[aus.length - 1];
    if (!letzter || abstand(letzter, p) >= min_cm) aus.push(kopie(p));
  }
  return aus;
}

/** Neue Leitung; null, wenn weniger als 2 verschiedene Punkte übrig bleiben. */
export function neueLeitung(geschossId: string, art: KatalogArt, punkte: readonly Punkt[], name: string): InstLeitungData | null {
  const p = bereinigeLinienzug(punkte);
  if (p.length < 2) return null;
  return {
    geschossId,
    gewerk: art.gewerk,
    art: art.kennung,
    name,
    punkte: p,
    verlegung: null,
    dimension: null,
    kreis: null,
    zuschlag_prozent: null,
    senkrecht_cm: null,
    eigenschaften: leereEigenschaften(art.kennung),
    materialId: null,
    notiz: "",
  };
}

/** Neuer Heizkreis über einem Vieleck; null, wenn das Vieleck keine Fläche hat. Abstände bleiben leer. */
export function neuerHeizkreis(geschossId: string, vieleck: readonly Punkt[], name: string, raumKey: string | null): InstHeizkreisData | null {
  let p = bereinigeLinienzug(vieleck);
  if (p.length > 2 && abstand(p[0]!, p[p.length - 1]!) < 0.5) p = p.slice(0, -1);
  if (p.length < 3 || flaeche(p) < 1) return null;
  return {
    geschossId,
    gewerk: "fb",
    name,
    flaeche: p,
    raumKey,
    verlegeabstand_cm: null,
    randabstand_cm: null,
    muster: "maeander",
    winkel_grad: 0,
    anschluss: null,
    zuleitung: [],
    eigenschaften: leereEigenschaften(ART_HEIZKREIS),
    materialId: null,
    notiz: "",
  };
}

/* ---------- Stützpunkte und Verschieben ---------- */

/** Welcher Teil eines Elements einen Griff hat. */
export type StuetzTeil = "punkte" | "flaeche" | "zuleitung" | "anschluss";

export interface Stuetzpunkt {
  teil: StuetzTeil;
  index: number;
  punkt: Punkt;
}

/** Alle Griffe eines Elements (Symbole haben keine; sie werden als Ganzes gezogen). */
export function stuetzpunkte(el: InstElement): Stuetzpunkt[] {
  if (el.type === INST_LEITUNG) return el.data.punkte.map((punkt, index) => ({ teil: "punkte" as const, index, punkt }));
  if (el.type === INST_HEIZKREIS) {
    const aus: Stuetzpunkt[] = el.data.flaeche.map((punkt, index) => ({ teil: "flaeche" as const, index, punkt }));
    (el.data.zuleitung ?? []).forEach((punkt, index) => aus.push({ teil: "zuleitung", index, punkt }));
    if (el.data.anschluss) aus.push({ teil: "anschluss", index: 0, punkt: el.data.anschluss });
    return aus;
  }
  return [];
}

/** Daten mit einem versetzten Stützpunkt; null, wenn es den Stützpunkt nicht gibt. */
export function setzeStuetzpunkt(el: InstElement, teil: StuetzTeil, index: number, p: Punkt): InstElement["data"] | null {
  const ersetze = (liste: readonly Punkt[]): Punkt[] | null => (index >= 0 && index < liste.length ? liste.map((q, i) => (i === index ? kopie(p) : q)) : null);
  if (el.type === INST_LEITUNG && teil === "punkte") {
    // Punkte an derselben Stelle direkt davor und danach (senkrechtes Stück) wandern mit.
    const alt = el.data.punkte;
    const mit = zwillinge(alt, index);
    if (!mit) return null;
    return { ...el.data, punkte: alt.map((q, i) => (mit.has(i) ? kopie(p) : q)) };
  }
  if (el.type === INST_HEIZKREIS) {
    if (teil === "flaeche") {
      const fl = ersetze(el.data.flaeche);
      return fl ? { ...el.data, flaeche: fl } : null;
    }
    if (teil === "zuleitung") {
      const z = ersetze(el.data.zuleitung ?? []);
      return z ? { ...el.data, zuleitung: z } : null;
    }
    if (teil === "anschluss") return { ...el.data, anschluss: kopie(p) };
  }
  return null;
}

/**
 * Daten ohne einen Stützpunkt; null, wenn er nicht entfernt werden kann
 * (Leitung braucht 2 Punkte, Fläche 3; der Anschluss wird geleert).
 */
export function entferneStuetzpunkt(el: InstElement, teil: StuetzTeil, index: number): InstElement["data"] | null {
  const ohne = (liste: readonly Punkt[], min: number): Punkt[] | null =>
    index >= 0 && index < liste.length && liste.length - 1 >= min ? liste.filter((_, i) => i !== index) : null;
  if (el.type === INST_LEITUNG && teil === "punkte") {
    const punkte = ohne(el.data.punkte, 2);
    if (!punkte) return null;
    const d = { ...el.data, punkte };
    if (Array.isArray(el.data.hoehen_cm)) d.hoehen_cm = hoehenListe(el.data).filter((_, i) => i !== index);
    return d;
  }
  if (el.type === INST_HEIZKREIS) {
    if (teil === "flaeche") {
      const fl = ohne(el.data.flaeche, 3);
      return fl ? { ...el.data, flaeche: fl } : null;
    }
    if (teil === "zuleitung") {
      const z = ohne(el.data.zuleitung ?? [], 0);
      return z ? { ...el.data, zuleitung: z } : null;
    }
    if (teil === "anschluss") return { ...el.data, anschluss: null };
  }
  return null;
}

/** Indizes der Punkte, die an derselben Stelle wie `index` liegen und mit ihm zusammenhängen (einschließlich). */
function zwillinge(punkte: readonly Punkt[], index: number): Set<number> | null {
  const p = punkte[index];
  if (!p) return null;
  const aus = new Set([index]);
  for (let i = index - 1; i >= 0 && abstand(punkte[i]!, p) < GLEICHE_STELLE_CM; i--) aus.add(i);
  for (let i = index + 1; i < punkte.length && abstand(punkte[i]!, p) < GLEICHE_STELLE_CM; i++) aus.add(i);
  return aus;
}

/* ---------- Höhen der Leitungen ---------- */

/** Abstand, unter dem zwei Stützpunkte als dieselbe Stelle gelten (senkrechtes Stück). */
export const GLEICHE_STELLE_CM = 0.5;

/** Leitung mit neuer Höhe an Punkt `index` (null = leeren). Die Liste wird auf die Länge von `punkte` gebracht. */
export function setzeHoehe(d: InstLeitungData, index: number, h: number | null): InstLeitungData | null {
  if (index < 0 || index >= d.punkte.length) return null;
  const hoehen = hoehenListe(d);
  hoehen[index] = h;
  return { ...d, hoehen_cm: hoehen.some((x) => x != null) ? hoehen : null };
}

/** Leitung mit derselben Höhe an allen Punkten (null = alle leeren). */
export function setzeAlleHoehen(d: InstLeitungData, h: number | null): InstLeitungData {
  return { ...d, hoehen_cm: h == null ? null : d.punkte.map(() => h) };
}

/**
 * Leitung mit einem senkrechten Stück an Punkt `index`: Hinter dem Punkt wird ein
 * zweiter an derselben Stelle mit Höhe `h` eingefügt; die Abschnitte danach beginnen
 * auf der neuen Höhe.
 */
export function fuegeSenkrechtEin(d: InstLeitungData, index: number, h: number | null): InstLeitungData | null {
  const p = d.punkte[index];
  if (!p) return null;
  const hoehen = hoehenListe(d);
  hoehen.splice(index + 1, 0, h);
  const punkte = [...d.punkte.slice(0, index + 1), kopie(p), ...d.punkte.slice(index + 1)];
  return { ...d, punkte, hoehen_cm: hoehen.some((x) => x != null) ? hoehen : null };
}

/** Daten des ganzen Elements um (dx, dy) verschoben. */
export function verschobeneDaten(el: InstElement, dx: number, dy: number): InstElement["data"] {
  const v = (p: Punkt): Punkt => ({ x: rund(p.x + dx), y: rund(p.y + dy) });
  if (el.type === INST_PUNKT) return { ...el.data, x: rund(el.data.x + dx), y: rund(el.data.y + dy) };
  if (el.type === INST_LEITUNG) return { ...el.data, punkte: el.data.punkte.map(v) };
  return { ...el.data, flaeche: el.data.flaeche.map(v), zuleitung: (el.data.zuleitung ?? []).map(v), anschluss: el.data.anschluss ? v(el.data.anschluss) : null };
}

/** Kopie der Daten für "Duplizieren": versetzt, mit neuem Namen. */
export function duplikatDaten(el: InstElement, name: string, versatz_cm: number): InstElement["data"] {
  const d = verschobeneDaten(el, versatz_cm, versatz_cm);
  return { ...d, name, eigenschaften: { ...el.data.eigenschaften } };
}

/* ---------- Treffertest ---------- */

export type TrefferArt = "punkt" | "leitung" | "heizkreis";

export interface Treffer {
  id: string;
  art: TrefferArt;
  /** Gesetzt, wenn ein Griff eines ausgewählten Elements getroffen wurde. */
  stuetz?: { teil: StuetzTeil; index: number };
}

export interface TrefferOptionen {
  /** Fangweite in cm (aus Pixeln umgerechnet, z. B. 8 px / zoom). */
  tol_cm: number;
  /** Pixel je cm – bestimmt die Größe der Symbole. */
  zoom: number;
  /** Nur Elemente dieses Gewerks; fehlt/null = alle. */
  gewerk?: Gewerk | null;
  /** Ausgewählte Elemente: nur ihre Griffe sind greifbar. */
  auswahl?: ReadonlySet<string>;
}

/** Kürzester Abstand eines Punkts zu einem offenen Linienzug. */
export function abstandZumLinienzug(p: Punkt, linie: readonly Punkt[]): number {
  if (linie.length === 1) return abstand(p, linie[0]!);
  let m = Infinity;
  for (let i = 1; i < linie.length; i++) m = Math.min(m, abstandPunktStrecke(p, linie[i - 1]!, linie[i]!));
  return m;
}

/**
 * Was liegt unter dem Cursor? Rangfolge:
 *   1. Griff eines ausgewählten Elements (nächster innerhalb der Fangweite)
 *   2. Symbol (Umkreis des Symbolfelds, nächstes zuerst)
 *   3. Leitung, Zuleitung oder Anschluss eines Heizkreises (nächste innerhalb der Fangweite)
 *   4. Fläche eines Heizkreises (die kleinste, in der der Punkt liegt)
 */
export function treffe(elemente: readonly InstElement[], p: Punkt, opt: TrefferOptionen): Treffer | null {
  const liste = opt.gewerk ? elemente.filter((e) => e.data.gewerk === opt.gewerk) : elemente;

  if (opt.auswahl?.size) {
    let best: Treffer | null = null;
    let bestD = opt.tol_cm;
    for (const el of liste) {
      if (!opt.auswahl.has(el.id)) continue;
      for (const s of stuetzpunkte(el)) {
        const d = abstand(p, s.punkt);
        if (d <= bestD) {
          bestD = d;
          best = { id: el.id, art: el.type === INST_LEITUNG ? "leitung" : "heizkreis", stuetz: { teil: s.teil, index: s.index } };
        }
      }
    }
    if (best) return best;
  }

  {
    const r = Math.max(symbolRadiusCm(opt.zoom), opt.tol_cm);
    let best: Treffer | null = null;
    let bestD = r;
    for (const el of liste) {
      if (el.type !== INST_PUNKT) continue;
      const d = abstand(p, el.data);
      if (d <= bestD) {
        bestD = d;
        best = { id: el.id, art: "punkt" };
      }
    }
    if (best) return best;
  }

  {
    let best: Treffer | null = null;
    let bestD = opt.tol_cm;
    for (const el of liste) {
      let d = Infinity;
      if (el.type === INST_LEITUNG) d = abstandZumLinienzug(p, el.data.punkte);
      else if (el.type === INST_HEIZKREIS) {
        if (el.data.anschluss) d = abstand(p, el.data.anschluss);
        if ((el.data.zuleitung ?? []).length >= 2) d = Math.min(d, abstandZumLinienzug(p, el.data.zuleitung));
      } else continue;
      if (d <= bestD) {
        bestD = d;
        best = { id: el.id, art: el.type === INST_LEITUNG ? "leitung" : "heizkreis" };
      }
    }
    if (best) return best;
  }

  let best: Treffer | null = null;
  let bestF = Infinity;
  for (const el of liste) {
    if (el.type !== INST_HEIZKREIS || !punktInVieleck(p, el.data.flaeche)) continue;
    const f = flaeche(el.data.flaeche);
    if (f < bestF) {
      bestF = f;
      best = { id: el.id, art: "heizkreis" };
    }
  }
  return best;
}

/* ---------- Anzeige ---------- */

export const LEER = "–";

/** Länge in cm als "3,25 m". */
export function fmtLaengeCm(cm: number): string {
  return fmtZahl(cm / 100, 2) + " m";
}

/** Zahl in deutscher Schreibweise mit festen Nachkommastellen; "–" bei null. */
export function fmtZahl(v: number | null | undefined, stellen = 2): string {
  if (v == null || !Number.isFinite(v)) return LEER;
  return v.toLocaleString("de-DE", { minimumFractionDigits: stellen, maximumFractionDigits: stellen });
}

/** Punktliste für SVG (`points`). */
export function svgPunkte(p: readonly Punkt[]): string {
  return p.map((q) => `${rund(q.x)},${rund(q.y)}`).join(" ");
}

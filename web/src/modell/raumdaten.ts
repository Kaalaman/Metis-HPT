/**
 * Brücke Grundriss → Räume → Flächen → Mengen.
 *
 * Aus den Elementen eines Speicherstands (Skizze je Geschoss, `raum`, `raum_daten`,
 * `flaeche`) werden die Räume erkannt und je Raum alle Flächen abgeleitet
 * (shared/raum). Die Flächen selbst werden nie gespeichert.
 *
 * Aufbau der Datei: oben reine Funktionen (ohne DOM, mit node:test prüfbar), ganz
 * unten eine dünne Signal-Hülle über sync.ts (`alleRaeume`, `alleFlaechen`).
 *
 * FESTER VERTRAG (von der Material-Ansicht benutzt): `FlaecheInfo`, `RaumInfo`,
 * `berechneRaeume`, `alleRaeume`, `alleFlaechen`, `mengenFlaechen`.
 *
 * ERGÄNZUNGEN zum ursprünglichen Vertrag (nichts umbenannt):
 *  - `FlaecheInfo.detail`: die volle Fläche aus shared/raum (Maße, Neigung, Oberkante,
 *    Abbildung Grundriss ↔ Fläche); `FlaecheInfo.aussparungenInfo`: Name, Herkunft und
 *    Kennung je Aussparung, gleiche Reihenfolge wie `aussparungen`.
 *  - `RaumInfo`: `benannt`, `raumElementId`, `wandIds`, `polygon`, `kanten`,
 *    `geschosshoehe_cm`, `hoehe_cm`, `daten`, `hinweise`.
 *  - `berechneRaeume(elemente, geschosse?)`: `geschosse` darf fehlen, dann kommen sie
 *    aus den Elementen vom Typ `geschoss`.
 *  - Verlegepläne: `VerlegeplanGespeichert` (Form der Einträge in
 *    `FlaecheData.verlegeplaene`, Schlüssel = Schichtindex als Text),
 *    `schichtArt`, `rechneVerlegeplan`.
 *
 * REGELN
 *  - Raum-Vieleck = lichte Kontur (Innenmaß) aus der Raumerkennung. Kante i der lichten
 *    Kontur gehört zu Kante i der Bezugskontur und damit zu einer Wand.
 *  - Öffnungen sind an der Wand gespeichert (Abstand vom Wandanfang auf der Bezugslinie).
 *    Für shared/raum werden ihre beiden Kanten auf die Raumkante projiziert; der Abstand
 *    zählt dort vom Anfangspunkt der Raumkante. Teile außerhalb der Kante schneidet
 *    shared/raum ab (Wand, die an mehreren Räumen liegt).
 *  - Raumhöhe: `raum_daten.hoehe_cm`, sonst Höhe des Geschosses. Mit Deckenprofil gelten
 *    dessen Höhen. Fehlt die Höhe ganz, wird NICHTS angenommen: Wandflächen entfallen,
 *    Rauminhalt und Wandsummen sind null, der Grund steht in `hinweise`.
 *  - Öffnung ohne Höhe: wird nicht abgezogen und gemeldet.
 *  - BAUTEILE des Ausbaus (Element `ausbau`, Klasse Bauteil: Balken, Stützen, Rohre, Kanäle,
 *    Nischen) sparen Boden, Wände und Decken aus, wo sie die fertige Oberfläche erreichen
 *    (shared/raum/bauteil-schnitt.ts); abgeleitet, nie gespeichert, `quelle: "bauteil"`, id
 *    "bauteil:<ausbauId>". Liegt ein Bauteil ganz hinter der Oberfläche, bleibt die Fläche ganz;
 *    es steht in `FlaecheInfo.bauteileImAufbau`. Einrichtung spart nie aus.
 *  - Insel im Raum (frei stehende Wandgruppe): bei Boden und Decke als Aussparung
 *    abgezogen; Rauminhalt und Wandflächen der Insel sind nicht berücksichtigt (Hinweis).
 *  - RAUM-IDENTITÄT: `raumKey` ist die dauerhafte Raum-id (id des Raum-Elements `raum`), nicht
 *    mehr die Wandmenge. Zuordnung erkannter Raum ↔ Raum-Element: `ordneRaeume` in
 *    shared/sketch/rooms.ts (gleiche Wände, sonst Anker im Raum + Überdeckung der Wände).
 *    Ein Raum, für den noch nichts gespeichert ist, hat eine vorläufige id aus seinem
 *    Wand-Schlüssel; beim ersten Speichern entsteht das Raum-Element mit genau dieser id
 *    (`raumElementOps`). `raum_daten`, `flaeche` und Heizkreise hängen an der Raum-id und bleiben
 *    beim Teilen/Ergänzen von Wänden erhalten.
 *    Alte Stände (raumKey = Wandmenge) werden beim Rechnen im Speicher überführt
 *    (shared/raum/identitaet.ts) und von der Raumpflege unten gespeichert.
 *    Raum-Elemente ohne erkannten Raum sind verwaist: `verwaisteRaeume()` meldet sie, gelöscht
 *    wird nichts.
 *  - Wird eine Wand geteilt, erben die Teilflächen Aufbau und Einstellungen der alten Wandfläche
 *    und tragen `neuPruefen` (shared/raum/erben.ts, gespeichert von der Raumpflege unten).
 *  - WANDHÖHE – Vorrang: eigene Wandhöhe > Raumhöhe/Dachschräge > Geschosshöhe.
 *    Ist an einer Wand eine eigene Höhe eingetragen (`WandData.hoehe_cm` > 0), ist die
 *    Wandfläche des Raums an dieser Kante ein Rechteck bis zu dieser Höhe – auch unter einer
 *    Dachschräge. Ist die eigene Höhe größer als die Decke an dieser Wand, gilt trotzdem die
 *    eingetragene Höhe (bewusst gesetzt); am Raum steht dann der Hinweis
 *    "Wand … mit eigener Höhe x cm weicht von der Raumhöhe ab". Eine niedrigere Wand
 *    (Kniestock, halbhohe Wand) gilt als gewollt und wird nicht gemeldet; ihre Herkunft
 *    steht in `FlaecheInfo.hoeheHerkunft`.
 *    Eine Wand, die an zwei Räume grenzt, gilt in beiden mit ihrer eigenen Höhe. Jede
 *    Raumkante gehört zu genau einer Wand (Linie); besteht eine Raumseite aus mehreren
 *    Linien, hat jede ihre eigene Kante und Wandfläche und damit ihre eigene Höhe.
 *    Öffnungen, die über die Wandhöhe hinausragen, schneidet shared/raum an der Oberkante ab.
 *    Decke, Boden und Rauminhalt bleiben unverändert aus Raumhöhe bzw. Deckenprofil:
 *    Der Rauminhalt folgt der Decke, nicht der Wandhöhe. `eckhoehen_cm`, `hoeheMin_cm`,
 *    `hoeheMax_cm` sind Deckenhöhen.
 *    Fehlen Raum- und Geschosshöhe, gibt es trotzdem die Wandflächen der Wände mit eigener
 *    Höhe; die Wandsummen bleiben null, solange nicht alle Wände eine Höhe haben.
 *    Dieselbe Regel rechnet shared/raum/flaechen.ts (`KanteEingang.eigeneHoehe_cm`); Abwicklung,
 *    Verlegeplan, Mengen (`mengenFlaechen`) und das 3D der Räume lesen nur dessen Ergebnis.
 */
import { computed, effect, type ReadonlySignal } from "@preact/signals";
import type { Aufbau, Material, Verlegeart } from "../../../shared/library.ts";
import type { MengenFlaeche, VerlegeErgebnis } from "../../../shared/mengen/mengen.ts";
import type { ZubehoerPlan, ZubehoerSchicht } from "../../../shared/mengen/zubehoer.ts";
import type { ElementOp } from "../../../shared/element.ts";
import { GESCHOSS } from "../../../shared/model.ts";
import { erbeWandflaechen, type WandStand } from "../../../shared/raum/erben.ts";
import { mitRaumUebernahme, raumIdentitaetOps } from "../../../shared/raum/identitaet.ts";
import type { Flaeche as RaumFlaeche, KanteEingang, OeffnungEingang, RaumKennwerte } from "../../../shared/raum/flaechen.ts";
import { planZuFlaeche, raumFlaechen } from "../../../shared/raum/flaechen.ts";
import { bauteilSchnitte, type BauteilEingang, type BauteilImAufbau, type Tiefe } from "../../../shared/raum/bauteil-schnitt.ts";
import { AUSBAU, klasseVonArt, leseAusbau } from "../../../shared/ausbau/model.ts";
import { FLAECHE, RAUM_DATEN, type FlaecheData, type RaumDatenData } from "../../../shared/raum/model.ts";
import { flaeche as vieleckFlaeche, ueberdeckteFlaeche } from "../../../shared/raum/poly.ts";
import { hoeheAnPunkt, ordneProfilpunkte, pruefeDeckenprofil } from "../../../shared/raum/profil.ts";
import { abstand, projektionAufStrecke } from "../../../shared/sketch/geometry.ts";
import { RAUM, type RaumData, type SkizzenElement } from "../../../shared/sketch/model.ts";
import { ankerFuer, erkenneRaeume, festeId, ordneRaeume } from "../../../shared/sketch/rooms.ts";
import { fromElements, linieEnden, oeffnungenVonWand } from "../../../shared/sketch/sketch.ts";
import { oeffnungGeometrie } from "../../../shared/sketch/walls.ts";
import { berechneLattung, type LattungEinstellungen, type LattungErgebnis } from "../../../shared/verlegeplan/lattung.ts";
import { berechneLayout, type VerlegeLayout } from "../../../shared/verlegeplan/layout.ts";
import { vorschlagAusMaterial, type VerlegeEinstellungen } from "../../../shared/verlegeplan/model.ts";
import { berechneResteAusLayout, type ResteErgebnis } from "../../../shared/verlegeplan/reste.ts";
import { berechneSystemVerlegung, type SystemVerlegung } from "../../../shared/verlegeplan/system/index.ts";
import { vorgabenAusRegel, type RegelEingang, type SystemVorgaben, type SystemWahl } from "../../../shared/verlegeplan/system/vorgaben.ts";
import * as sync from "../sync.ts";

type Pkt = { x: number; y: number };

// ---------------------------------------------------------------- Vertrag

export interface AussparungInfo {
  /** Öffnung: id des Öffnungs-Elements; Nutzer: id aus `FlaecheData.aussparungen`; Insel: "insel:<n>"; Bauteil: "bauteil:<ausbauId>". */
  id: string;
  name: string;
  quelle: "oeffnung" | "nutzer" | "insel" | "bauteil";
  punkte: Pkt[];
  flaeche_m2: number;
  /** Nur bei Bauteilen: wie weit es hinter die Oberfläche reicht (null = nur bis zur Oberfläche). */
  tiefe?: Tiefe | null;
  /** Nur bei Bauteilen: Nische (in die Fläche hinein). */
  negativ?: boolean;
}

export interface FlaecheInfo {
  /** `${geschossId}|${raumKey}|${flaecheKey}` */
  id: string;
  geschossId: string;
  geschossName: string;
  raumKey: string;
  raumName: string;
  /** "boden" | "decke:<n>" | "wand:<wandId>" (genau wie `FlaecheData.flaecheKey`). */
  flaecheKey: string;
  name: string;
  art: "boden" | "wand" | "decke";
  /** Umriss in Flächenkoordinaten, cm. */
  polygon: Pkt[];
  /** Öffnungen, Nutzer-Aussparungen und Inseln, Flächenkoordinaten. */
  aussparungen: Pkt[][];
  brutto_m2: number;
  netto_m2: number;
  aufbauId: string | null;
  /** Gespeichertes FLAECHE-Element, falls vorhanden. */
  element: { id: string; data: FlaecheData } | null;
  /** Ergänzung: je Aussparung Name und Herkunft, gleiche Reihenfolge wie `aussparungen`. */
  aussparungenInfo: AussparungInfo[];
  /** Ergänzung: die Fläche aus shared/raum mit allen Maßen. */
  detail: RaumFlaeche;
  /** true = "neu, bitte prüfen" (`FlaecheData.neuPruefen`): nach einer Wandteilung geerbt. */
  neuPruefen: boolean;
  /**
   * Ergänzung, nur bei Wänden: woher die Höhe der Wandfläche kommt.
   * "wand" = eigene Wandhöhe, "deckenprofil" = Dachschräge, "raum" = Raumhöhe, "geschoss" = Geschosshöhe.
   */
  hoeheHerkunft?: HoeheHerkunft;
  /** Ergänzung: Bauteile des Ausbaus ganz hinter der Oberfläche (Fläche bleibt ganz), mit Tiefenbereich. */
  bauteileImAufbau?: BauteilImAufbau[];
}

export type HoeheHerkunft = "wand" | "deckenprofil" | "raum" | "geschoss";

/** Anzeigename der Herkunft einer Wandhöhe. */
export const HOEHE_HERKUNFT_NAME: Readonly<Record<HoeheHerkunft, string>> = {
  wand: "eigene Wandhöhe",
  deckenprofil: "Dachschräge",
  raum: "Raumhöhe",
  geschoss: "Geschosshöhe",
};

export interface RaumKennwerteInfo {
  bodenflaeche_m2: number;
  umfang_cm: number;
  /** null, wenn die Raumhöhe fehlt und nicht jede Wand eine eigene Höhe hat. */
  wandflaeche_m2: number | null;
  wandflaecheNetto_m2: number | null;
  deckenflaeche_m2: number;
  volumen_m3: number | null;
  hoeheMin_cm: number | null;
  hoeheMax_cm: number | null;
  /** Deckenhöhe an jeder Ecke von `RaumInfo.polygon`; null ohne Raumhöhe. */
  eckhoehen_cm: number[] | null;
  decken: RaumKennwerte["decken"];
}

export interface RaumKante {
  /** Wand an dieser Kante der lichten Kontur, falls gefunden. */
  wandId: string | null;
  wandName: string | null;
  /** Eigene Höhe der Wand (`WandData.hoehe_cm` > 0), sonst null. */
  eigeneHoehe_cm: number | null;
  a: Pkt;
  b: Pkt;
  laenge_cm: number;
}

export interface RaumInfo {
  geschossId: string;
  geschossName: string;
  /**
   * Dauerhafte Raum-id: id des Raum-Elements; ohne Raum-Element die vorläufige id aus dem
   * Wand-Schlüssel (mit ihr wird das Raum-Element beim ersten Speichern angelegt).
   */
  raumKey: string;
  /** Aktuelle Wandmenge als Schlüssel (sortierte Wand-ids mit "|"); früher der `raumKey`. */
  schluessel: string;
  /** Punkt im Rauminneren (Anker für ein neues Raum-Element). */
  anker: Pkt;
  name: string;
  /** Lichte Bodenfläche (abzüglich Inseln). */
  flaeche_m2: number;
  volumen_m3: number | null;
  flaechen: FlaecheInfo[];
  kennwerte: RaumKennwerteInfo;
  /** false = der Raum hat noch keinen Namen ("Raum 1" ...). */
  benannt: boolean;
  /** Kennung des `raum`-Elements (= `raumKey`), falls es schon gespeichert ist; sonst null. */
  raumElementId: string | null;
  wandIds: string[];
  /** Lichte Kontur in Geschoss-Koordinaten, im Uhrzeigersinn (Bildschirm). */
  polygon: Pkt[];
  /** Kanten der lichten Kontur; Kante i läuft von polygon[i] nach polygon[i+1]. */
  kanten: RaumKante[];
  /** Raumhöhe des Geschosses oder null, wenn sie fehlt. */
  geschosshoehe_cm: number | null;
  /** Wirksame Höhe der waagrechten Decke (Raum oder Geschoss); null, wenn sie fehlt. */
  hoehe_cm: number | null;
  /** Gespeichertes RAUM_DATEN-Element, falls vorhanden. */
  daten: { id: string; data: RaumDatenData } | null;
  /** Meldungen: fehlende Höhe, Öffnung ohne Höhe, Insel, Fehler im Deckenprofil. */
  hinweise: string[];
}

export interface GeschossEingang {
  id: string;
  name: string;
  /** null = keine brauchbare Höhe hinterlegt. */
  hoehe_cm: number | null;
}

type ElementEingang = { id: string; type: string; data: unknown };

/** Raum-Element ohne erkannten Raum, an dem ein Name oder Daten hängen. */
export interface VerwaisterRaum {
  geschossId: string;
  geschossName: string;
  /** id des Raum-Elements. */
  raumKey: string;
  /** Vergebener Name; leer, wenn der Raum nie benannt wurde. */
  name: string;
  /** Raumhöhe oder Deckenprofil gespeichert. */
  hatRaumDaten: boolean;
  /** Gespeicherte Flächen (`flaeche`-Elemente) dieses Raums. */
  flaechen: number;
  /** Davon mit Aufbau. */
  mitAufbau: number;
  /** Gespeicherte Verlegepläne. */
  plaene: number;
  /** ids aller Elemente, die zu diesem Raum gehören (Raum-Element, `raum_daten`, `flaeche`). */
  elementIds: string[];
}

export interface RaumStand {
  raeume: RaumInfo[];
  verwaist: VerwaisterRaum[];
}

// ---------------------------------------------------------------- Räume

const istObjekt = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const positiv = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
/** Länge in cm für Hinweise: höchstens eine Nachkommastelle, Komma als Dezimalzeichen. */
const cmText = (v: number): string => String(Math.round(v * 10) / 10).replace(".", ",");

/** Geschosse aus den Elementen lesen, von unten nach oben. Fehlt die Höhe, bleibt sie null. */
export function geschosseAus(elemente: readonly ElementEingang[]): GeschossEingang[] {
  return elemente
    .filter((e) => e.type === GESCHOSS && istObjekt(e.data))
    .map((e) => {
      const d = e.data as Record<string, unknown>;
      const name = typeof d.name === "string" && d.name ? d.name : typeof d.kuerzel === "string" && d.kuerzel ? d.kuerzel : "Geschoss";
      const reihenfolge = typeof d.reihenfolge === "number" ? d.reihenfolge : 0;
      return { id: e.id, name, hoehe_cm: positiv(d.hoehe_cm), reihenfolge };
    })
    .sort((a, b) => a.reihenfolge - b.reihenfolge || (a.id < b.id ? -1 : 1))
    .map(({ reihenfolge: _r, ...g }) => g);
}

/** Fangweite, mit der eine Raumkante einer Wand zugeordnet wird (cm). */
const KANTEN_TOL = 0.1;

/**
 * Öffnungen einer Wand auf eine Raumkante umrechnen.
 * `a`, `b`: Anfang und Ende der Raumkante (lichte Kontur). Die Öffnungskanten liegen auf der
 * Bezugslinie der Wand und werden senkrecht auf die Raumkante projiziert.
 * Öffnungen ganz außerhalb der Kante fehlen im Ergebnis; solche ohne Höhe stehen in `ohneHoehe`.
 */
export function oeffnungenAufKante(
  a: Pkt,
  b: Pkt,
  wand: { a: Pkt; b: Pkt; data: Parameters<typeof oeffnungGeometrie>[2] },
  oeffnungen: readonly { id: string; data: Parameters<typeof oeffnungGeometrie>[3] }[],
): { oeffnungen: OeffnungEingang[]; ohneHoehe: string[] } {
  const laenge = abstand(a, b);
  const aus: OeffnungEingang[] = [];
  const ohneHoehe: string[] = [];
  if (!(laenge > 1e-9)) return { oeffnungen: aus, ohneHoehe };
  const u = { x: (b.x - a.x) / laenge, y: (b.y - a.y) / laenge };
  const lage = (p: Pkt): number => (p.x - a.x) * u.x + (p.y - a.y) * u.y;
  for (const o of oeffnungen) {
    const g = oeffnungGeometrie(wand.a, wand.b, wand.data, o.data);
    const t0 = Math.min(lage(g.start), lage(g.ende));
    const t1 = Math.max(lage(g.start), lage(g.ende));
    if (t1 <= 1e-6 || t0 >= laenge - 1e-6) continue;
    const name = o.data.name?.trim() || (o.data.art === "tuer" ? "Tür" : "Fenster");
    const hoehe = positiv(o.data.hoehe_cm);
    if (hoehe == null) {
      ohneHoehe.push(name);
      continue;
    }
    aus.push({
      id: o.id,
      art: o.data.art,
      name,
      abstand_cm: t0,
      breite_cm: t1 - t0,
      hoehe_cm: hoehe,
      bruestung_cm: o.data.bruestung_cm ?? null,
    });
  }
  return { oeffnungen: aus, ohneHoehe };
}

/** Räume und Flächen aller Geschosse berechnen. Rein: gleiche Eingabe, gleiches Ergebnis. */
export function berechneRaeume(elemente: readonly ElementEingang[], geschosse?: readonly GeschossEingang[]): RaumInfo[] {
  return berechneRaumStand(elemente, geschosse).raeume;
}

/** Wie `berechneRaeume`, dazu die verwaisten Raum-Elemente (Daten ohne erkannten Raum). */
export function berechneRaumStand(roh: readonly ElementEingang[], geschosse?: readonly GeschossEingang[]): RaumStand {
  // Alte Stände (raumKey = Wandmenge) im Speicher überführen; am gespeicherten Stand ändert das nichts.
  const elemente = mitRaumUebernahme(roh);
  const gs = geschosse ?? geschosseAus(elemente);
  const raumDaten = elemente.filter((e) => e.type === RAUM_DATEN && istObjekt(e.data)) as { id: string; type: string; data: RaumDatenData }[];
  const flaechenEl = elemente.filter((e) => e.type === FLAECHE && istObjekt(e.data)) as { id: string; type: string; data: FlaecheData }[];
  const out: RaumInfo[] = [];
  const verwaist: VerwaisterRaum[] = [];

  for (const g of gs) {
    const skizze = fromElements(elemente as readonly SkizzenElement[], g.id);
    const erkannt = erkenneRaeume(skizze);
    const zuordnung = ordneRaeume(erkannt, [...skizze.raeume.values()], g.id);
    for (const el of zuordnung.verwaist) {
      const eigene = flaechenEl.filter((f) => f.data.geschossId === g.id && f.data.raumKey === el.id);
      const rd = raumDaten.filter((d) => d.data.geschossId === g.id && d.data.raumKey === el.id);
      const name = typeof el.data.name === "string" ? el.data.name.trim() : "";
      if (!name && eigene.length === 0 && rd.length === 0) continue;
      verwaist.push({
        geschossId: g.id,
        geschossName: g.name,
        raumKey: el.id,
        name,
        hatRaumDaten: rd.some((d) => d.data.deckenprofil != null || positiv(d.data.hoehe_cm) != null),
        flaechen: eigene.length,
        mitAufbau: eigene.filter((f) => !!f.data.aufbauId).length,
        plaene: eigene.reduce((n, f) => n + (istObjekt(f.data.verlegeplaene) ? Object.keys(f.data.verlegeplaene).length : 0), 0),
        elementIds: [el.id, ...rd.map((d) => d.id), ...eigene.map((f) => f.id)],
      });
    }
    if (erkannt.length === 0) continue;
    const unbenannt = zuordnung.raeume
      .filter((z) => !z.element?.data.name?.trim())
      .map((z) => z.raum.schluessel)
      .sort();
    const imGeschoss: RaumInfo[] = [];
    const bauteile = bauteileImGeschoss(elemente, g.id);

    for (const z of zuordnung.raeume) {
      const r = z.raum;
      const raumId = z.raumId;
      const hinweise: string[] = [];
      const raumEl = z.element;
      const eigenerName = raumEl?.data.name?.trim() ?? "";
      const name = eigenerName || `Raum ${unbenannt.indexOf(r.schluessel) + 1}`;
      const daten = raumDaten.find((d) => d.data.geschossId === g.id && d.data.raumKey === raumId) ?? null;
      const gespeichert = flaechenEl.filter((f) => f.data.geschossId === g.id && f.data.raumKey === raumId);

      // Lichte Kontur; sie hat so viele Ecken wie die Bezugskontur (Kante i ↔ Kante i).
      const polygon = (r.innenPolygon.length === r.polygon.length ? r.innenPolygon : r.polygon).map((p) => ({ x: p.x, y: p.y }));
      const n = polygon.length;

      // Kanten: Wand suchen, Öffnungen umrechnen.
      const kantenEingang: KanteEingang[] = [];
      const kanten: RaumKante[] = [];
      for (let i = 0; i < n; i++) {
        const ba = r.polygon[i]!;
        const bb = r.polygon[(i + 1) % n]!;
        const a = polygon[i]!;
        const b = polygon[(i + 1) % n]!;
        let wandId: string | null = null;
        let wandName: string | null = null;
        let eigeneHoehe: number | null = null;
        const eingang: KanteEingang = {};
        for (const id of r.wandIds) {
          const e = linieEnden(skizze, id);
          const linie = skizze.linien.get(id);
          if (!e || !linie) continue;
          if (projektionAufStrecke(ba, e.a, e.b).abstand > KANTEN_TOL || projektionAufStrecke(bb, e.a, e.b).abstand > KANTEN_TOL) continue;
          wandId = id;
          wandName = linie.data.wand?.name?.trim() || null;
          eingang.wandId = id;
          eingang.wandName = wandName;
          eigeneHoehe = positiv(linie.data.wand?.hoehe_cm);
          eingang.eigeneHoehe_cm = eigeneHoehe;
          if (linie.data.wand) {
            const um = oeffnungenAufKante(a, b, { a: e.a, b: e.b, data: linie.data.wand }, oeffnungenVonWand(skizze, id));
            eingang.oeffnungen = um.oeffnungen;
            for (const o of um.ohneHoehe) hinweise.push(`${o} ohne Höhe: in der Wandfläche nicht abgezogen.`);
          }
          break;
        }
        kantenEingang.push(eingang);
        kanten.push({ wandId, wandName, eigeneHoehe_cm: eigeneHoehe, a, b, laenge_cm: abstand(a, b) });
      }

      // Höhe
      const profil = daten?.data.deckenprofil ?? null;
      if (profil) for (const f of pruefeDeckenprofil(profil)) hinweise.push(`Deckenprofil: ${f}`);
      const hoehe = positiv(daten?.data.hoehe_cm) ?? g.hoehe_cm;
      const profilTraegt = !!profil && ordneProfilpunkte(profil.punkte).length > 0;
      const hoeheBekannt = hoehe != null || profilTraegt;
      if (!hoeheBekannt) {
        hinweise.push(
          kanten.some((k) => k.eigeneHoehe_cm != null)
            ? "Raumhöhe fehlt: Rauminhalt und Wandflächen ohne eigene Wandhöhe werden nicht berechnet."
            : "Raumhöhe fehlt: Wandflächen und Rauminhalt werden nicht berechnet.",
        );
      }
      const herkunftDecke: HoeheHerkunft = profilTraegt ? "deckenprofil" : positiv(daten?.data.hoehe_cm) != null ? "raum" : "geschoss";

      const rf = raumFlaechen({
        punkte: polygon,
        geschosshoehe_cm: hoehe ?? 0,
        daten: { deckenprofil: profil, hoehe_cm: hoehe },
        kanten: kantenEingang,
        flaechen: gespeichert.map((f) => ({
          flaecheKey: f.data.flaecheKey,
          aufbauId: f.data.aufbauId ?? null,
          aussparungen: Array.isArray(f.data.aussparungen) ? f.data.aussparungen : [],
          aufmass: f.data.aufmass ?? null,
        })),
      });

      const ausBauteilen = bauteile.length > 0 && hoeheBekannt
        ? bauteilSchnitte(rf, (p) => hoeheAnPunkt(profil, hoehe ?? 0, p, polygon), bauteile)
        : bauteile.length > 0
          ? bauteilSchnitte(rf, () => null, bauteile)
          : null;
      let wandNettoAenderung = 0;

      if (r.loecher.length > 0) {
        hinweise.push("Insel im Raum: bei Boden und Decke abgezogen; Rauminhalt und Wandflächen der Insel sind nicht berücksichtigt.");
      }

      const flaechen: FlaecheInfo[] = [];
      for (const f of rf.alle) {
        // Ohne Raumhöhe gibt es nur die Wandflächen mit eigener Wandhöhe.
        if (f.art === "wand" && !hoeheBekannt && f.eigeneHoehe_cm == null) continue;
        if (f.art === "wand" && f.eigeneHoehe_cm != null && hoeheBekannt && f.eigeneHoehe_cm > f.deckenhoeheMin_cm + 0.05) {
          const decke =
            f.deckenhoeheMax_cm - f.deckenhoeheMin_cm > 0.05
              ? `${cmText(f.deckenhoeheMin_cm)} bis ${cmText(f.deckenhoeheMax_cm)} cm`
              : `${cmText(f.deckenhoeheMin_cm)} cm`;
          // Unbenannte Wände heißen schon "Wand 2": das Wort nicht doppelt setzen.
          const bez = /^wand\b/i.test(f.name) ? f.name : `Wand ${f.name}`;
          hinweise.push(`${bez} mit eigener Höhe ${cmText(f.eigeneHoehe_cm)} cm weicht von der Raumhöhe ab: höher als die Decke an dieser Wand (${decke}).`);
        }
        const info: AussparungInfo[] = f.aussparungen.map((a) => ({
          id: a.id,
          name: a.name,
          quelle: a.quelle,
          punkte: a.punkte,
          flaeche_m2: a.flaeche_m2,
        }));
        let netto = f.flaecheNetto_m2;
        let neuRechnen = false;
        if (f.art !== "wand" && r.loecher.length > 0) {
          r.loecher.forEach((loch, i) => {
            const punkte = loch.map((p) => planZuFlaeche(f.abbildung, p));
            info.push({ id: `insel:${i}`, name: "Insel", quelle: "insel", punkte, flaeche_m2: vieleckFlaeche(punkte) / 1e4 });
          });
          neuRechnen = true;
        }
        for (const b of ausBauteilen?.schnitte.get(f.key) ?? []) {
          info.push({ id: `bauteil:${b.id}`, name: b.name, quelle: "bauteil", punkte: b.punkte, flaeche_m2: vieleckFlaeche(b.punkte) / 1e4, tiefe: b.tiefe, negativ: b.negativ });
          neuRechnen = true;
        }
        if (neuRechnen) {
          const abzug = ueberdeckteFlaeche(f.punkte, info.map((a) => a.punkte));
          const neu = Math.max(0, f.flaeche_m2 - abzug / 1e4);
          if (f.art === "wand") wandNettoAenderung += neu - netto;
          netto = neu;
        }
        const imAufbau = ausBauteilen?.imAufbau.get(f.key);
        const el = gespeichert.find((x) => x.data.flaecheKey === f.key) ?? null;
        flaechen.push({
          id: `${g.id}|${raumId}|${f.key}`,
          geschossId: g.id,
          geschossName: g.name,
          raumKey: raumId,
          raumName: name,
          flaecheKey: f.key,
          name: f.name,
          art: f.art,
          polygon: f.punkte,
          aussparungen: info.map((a) => a.punkte),
          brutto_m2: f.flaeche_m2,
          netto_m2: netto,
          aufbauId: f.aufbauId,
          element: el ? { id: el.id, data: el.data } : null,
          aussparungenInfo: info,
          detail: f,
          neuPruefen: el?.data.neuPruefen === true,
          ...(f.art === "wand" ? { hoeheHerkunft: f.eigeneHoehe_cm != null ? ("wand" as const) : herkunftDecke } : {}),
          ...(imAufbau ? { bauteileImAufbau: imAufbau } : {}),
        });
      }

      const k = rf.kennwerte;
      const volumen = hoeheBekannt ? k.volumen_m3 : null;
      // Wandsummen nur, wenn jede Wand eine Höhe hat (Decke bekannt oder überall eigene Wandhöhe).
      const wandSumme = hoeheBekannt || (rf.waende.length > 0 && rf.waende.every((w) => w.eigeneHoehe_cm != null));
      imGeschoss.push({
        geschossId: g.id,
        geschossName: g.name,
        raumKey: raumId,
        schluessel: r.schluessel,
        anker: ankerFuer(r),
        name,
        // Gemessener Boden: Raumfläche aus dem Aufmaß (shared/raum/flaechen.ts), sonst aus dem Grundriss.
        flaeche_m2: rf.bodenGemessen ? k.bodenflaeche_m2 : r.flaeche_m2,
        volumen_m3: volumen,
        flaechen,
        kennwerte: {
          bodenflaeche_m2: rf.bodenGemessen ? k.bodenflaeche_m2 : r.flaeche_m2,
          umfang_cm: k.umfang_cm,
          wandflaeche_m2: wandSumme ? k.wandflaeche_m2 : null,
          wandflaecheNetto_m2: wandSumme ? k.wandflaecheNetto_m2 + wandNettoAenderung : null,
          deckenflaeche_m2: k.deckenflaeche_m2,
          volumen_m3: volumen,
          hoeheMin_cm: hoeheBekannt ? k.hoeheMin_cm : null,
          hoeheMax_cm: hoeheBekannt ? k.hoeheMax_cm : null,
          eckhoehen_cm: hoeheBekannt ? k.eckhoehen_cm : null,
          decken: k.decken,
        },
        benannt: eigenerName !== "",
        raumElementId: raumEl?.id ?? null,
        wandIds: [...r.wandIds],
        polygon,
        kanten,
        geschosshoehe_cm: g.hoehe_cm,
        hoehe_cm: hoehe,
        daten: daten ? { id: daten.id, data: daten.data } : null,
        hinweise,
      });
    }
    imGeschoss.sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }) || (a.raumKey < b.raumKey ? -1 : 1));
    out.push(...imGeschoss);
  }
  return { raeume: out, verwaist };
}

/** Bauteile (Klasse Bauteil) des Ausbaus in einem Geschoss; unlesbare Elemente fallen weg. */
function bauteileImGeschoss(elemente: readonly ElementEingang[], geschossId: string): BauteilEingang[] {
  const aus: BauteilEingang[] = [];
  for (const e of elemente) {
    if (e.type !== AUSBAU) continue;
    const el = leseAusbau(e);
    if (el && el.data.geschossId === geschossId && klasseVonArt(el.data.art) === "bauteil") aus.push({ id: el.id, data: el.data });
  }
  return aus;
}

// ---------------------------------------------------------------- Raum-Element und Raumpflege

/**
 * Änderung, die das Raum-Element eines Raums anlegt, falls es noch fehlt (leer, wenn es da ist).
 * Gehört in DENSELBEN `sync.send` wie die erste Festlegung für den Raum, damit nie Daten an einer
 * Raum-id hängen, zu der es kein Raum-Element gibt. Die id ist die vorläufige des Raums: Legen zwei
 * Clients gleichzeitig an, entsteht dasselbe Element.
 */
export function raumElementOps(r: Pick<RaumInfo, "geschossId" | "raumKey" | "raumElementId" | "wandIds" | "anker">): ElementOp[] {
  if (r.raumElementId) return [];
  const data: RaumData = { geschossId: r.geschossId, name: "", wandIds: [...r.wandIds].sort(), anker: { x: r.anker.x, y: r.anker.y } };
  return [{ op: "put", id: r.raumKey, type: RAUM, data }];
}

/** Feste Element-id für die `flaeche` eines Raums (zwei Clients legen dasselbe Element an). */
export function flaecheElementId(geschossId: string, raumKey: string, flaecheKey: string): string {
  return festeId(`flaeche|${geschossId}|${raumKey}|${flaecheKey}`);
}

/** Feste Element-id für die `raum_daten` eines Raums. */
export function raumDatenElementId(geschossId: string, raumKey: string): string {
  return festeId(`raum_daten|${geschossId}|${raumKey}`);
}

/** Wandflächen eines Raums mit Lage im Grundriss und gespeicherten Daten (Eingang für erben.ts). */
export function wandStaende(r: Pick<RaumInfo, "flaechen" | "kanten">): WandStand[] {
  const aus: WandStand[] = [];
  for (const f of r.flaechen) {
    if (f.detail.art !== "wand") continue;
    // Lage im Grundriss: Raumkante des Grundrisses (auch bei gemessenem Boden).
    const k = r.kanten[f.detail.grundrissKante];
    if (!k) continue;
    aus.push({
      flaecheKey: f.flaecheKey,
      links: f.detail.xVonKantenEnde ? k.b : k.a,
      rechts: f.detail.xVonKantenEnde ? k.a : k.b,
      bodenY_cm: f.detail.bodenY_cm,
      daten: f.element?.data ?? null,
    });
  }
  return aus;
}

const merkSchluessel = (r: Pick<RaumInfo, "geschossId" | "raumKey">): string => `${r.geschossId}|${r.raumKey}`;

/**
 * Änderungen für geerbte Wandflächen: vergleicht je Raum den gemerkten Stand (`merk`, Schlüssel
 * `${geschossId}|${raumKey}`) mit dem jetzigen. Regeln siehe shared/raum/erben.ts.
 */
export function erbOps(merk: ReadonlyMap<string, readonly WandStand[]>, raeume: readonly RaumInfo[]): ElementOp[] {
  const ops: ElementOp[] = [];
  const jeGeschoss = new Map<string, WandStand[]>();
  const staende = new Map<RaumInfo, WandStand[]>();
  for (const r of raeume) {
    const st = wandStaende(r);
    staende.set(r, st);
    const l = jeGeschoss.get(r.geschossId);
    if (l) l.push(...st);
    else jeGeschoss.set(r.geschossId, [...st]);
  }
  for (const r of raeume) {
    const vorher = merk.get(merkSchluessel(r));
    if (!vorher || !vorher.some((v) => v.daten)) continue;
    for (const e of erbeWandflaechen({ vorher, nachher: staende.get(r) ?? [], alleNachher: jeGeschoss.get(r.geschossId) ?? [] })) {
      const vorhanden = r.flaechen.find((f) => f.flaecheKey === e.flaecheKey)?.element?.id;
      ops.push({
        op: "put",
        id: vorhanden ?? flaecheElementId(r.geschossId, r.raumKey, e.flaecheKey),
        type: FLAECHE,
        data: { ...e.daten, geschossId: r.geschossId, raumKey: r.raumKey },
      });
    }
  }
  return ops;
}

/** Gemerkten Stand der Wandflächen fortschreiben (Räume, die gerade nicht erkannt sind, bleiben stehen). */
export function merkeWandStaende(merk: Map<string, readonly WandStand[]>, raeume: readonly RaumInfo[]): void {
  for (const r of raeume) merk.set(merkSchluessel(r), wandStaende(r));
}

// ---------------------------------------------------------------- Verlegepläne

/**
 * Ein gespeicherter Verlegeplan. Ablage: `FlaecheData.verlegeplaene[String(schichtIndex)]`.
 * `materialId` hält fest, für welches Material der Plan angelegt wurde: Steht an dieser
 * Stelle des Aufbaus inzwischen ein anderes Material, gilt der Plan nicht mehr.
 *
 * `formatQuelle` / `achsQuelle`:
 *   "vorschlag" = Format bzw. Achsabstand folgen dem Material der Bibliothek (auch späteren
 *                 Änderungen dort); die gespeicherten Zahlen sind dann nur der letzte Stand.
 *   "eigen"     = der Nutzer hat den Wert für diese Schicht selbst eingegeben.
 *
 * Platten – `verfahren`:
 *   "system" = Reihen mit Mindestversatz, Reststück-Nutzung, Optimierung und – je nach System –
 *              Leisten (shared/verlegeplan/system, übernommen aus dem früheren eigenen Planer).
 *              Standard für neue Pläne. Gespeichert wird in `system` nur die gewählte
 *              Voreinstellung und was der Nutzer selbst eingegeben hat; alles andere folgt der
 *              Verlegeregel bzw. dem Material (auch späteren Änderungen dort).
 *   "raster" oder fehlend = einfaches Raster (`einstellungen`; freier Winkel, Fuge, fester Verband).
 *              Ältere Pläne haben kein `verfahren` und bleiben beim Raster.
 * `einstellungen` bleibt beim Wechsel erhalten, damit man ohne Verlust zurückschalten kann.
 *
 * `regelId` (nur Platten): Kennung des gewählten Regelsatzes der Verlegeregeln, wenn mehrere zu
 * Material und Fläche passen. Fehlt sie oder passt sie nicht mehr, gilt der erste passende Satz
 * (`gewaehlteRegel` in shared/verlegeregeln.ts). Verlegeplan, Mengen und Zubehör benutzen
 * denselben Satz.
 */
export type VerlegeplanGespeichert =
  | {
      art: "platten";
      materialId: string;
      formatQuelle: "vorschlag" | "eigen";
      einstellungen: VerlegeEinstellungen;
      verfahren?: "raster" | "system";
      system?: SystemWahl;
      regelId?: string | null;
      /**
       * Nur Verfahren "system": Drehung der Reihen in Grad zusätzlich zur Reihenrichtung
       * (von +x nach +y, fehlend = 0). Das Raster nimmt `einstellungen.winkel_grad`.
       */
      drehung_grad?: number;
      /**
       * Nur Verfahren "system" mit „Schmale Streifen vermeiden“: zuletzt gefundene Breite der
       * ersten Reihe (mm) und der Schlüssel aus Fläche und Einstellungen, für den sie gilt.
       * Zwischenspeicher, kein Teil der Planung: Passt der Schlüssel, entfällt die lange Suche;
       * passt er nicht mehr, wird neu gesucht und überschrieben (`views/raeume/daten.ts`).
       */
      ersteReihe_auto?: { schluessel: string; breite_mm: number };
    }
  | { art: "lattung"; materialId: string; achsQuelle: "vorschlag" | "eigen"; einstellungen: LattungEinstellungen };

/** Welche Art Verlegeplan eine Schicht bekommt; null = keiner (Menge nur über die Fläche). */
export function schichtArt(verlegeart: Verlegeart | null | undefined): "platten" | "lattung" | null {
  if (verlegeart === "platten") return "platten";
  if (verlegeart === "lattung" || verlegeart === "profil") return "lattung";
  return null;
}

/** Gespeicherten Plan einer Schicht lesen; null, wenn keiner da ist oder er nicht zum Material passt. */
export function leseVerlegeplan(
  data: Pick<FlaecheData, "verlegeplaene"> | null | undefined,
  schichtIndex: number,
  materialId: string,
): VerlegeplanGespeichert | null {
  const roh = data?.verlegeplaene?.[String(schichtIndex)];
  if (!istObjekt(roh) || !istObjekt(roh.einstellungen) || roh.materialId !== materialId) return null;
  if (roh.art !== "platten" && roh.art !== "lattung") return null;
  return roh as unknown as VerlegeplanGespeichert;
}

export type VerlegeRechnung =
  | {
      art: "platten";
      /** Die wirksamen Einstellungen (bei "vorschlag" mit dem Format aus dem Material). */
      einstellungen: VerlegeEinstellungen;
      layout: VerlegeLayout;
      /** null, wenn das Layout nicht gerechnet werden konnte. */
      reste: ResteErgebnis | null;
      /** Klartext, warum nichts gerechnet wurde; sonst null. */
      grund: string | null;
      hinweise: string[];
    }
  | {
      /** Platten im Verfahren "system". */
      art: "system";
      /** Die gespeicherten Raster-Einstellungen (unbenutzt, nur für das Zurückschalten). */
      einstellungen: VerlegeEinstellungen;
      /** Wirksame Parameter mit Herkunft je Wert, Belegen und Hinweisen zu fehlenden Werten. */
      vorgaben: SystemVorgaben;
      /** Gezeichnete Stücke (Platten, Leisten), Kennzahlen und Stücklisten. */
      verlegung: SystemVerlegung;
      grund: string | null;
      /** Hinweise und Verstöße der Rechnung (ohne die Hinweise zu den Vorgaben). */
      hinweise: string[];
    }
  | { art: "lattung"; einstellungen: LattungEinstellungen; ergebnis: LattungErgebnis; grund: string | null; hinweise: string[] };

/** Zusätzliche Angaben für `rechneVerlegeplan` (nur das Verfahren "system" benutzt sie). */
export interface VerlegeZusatz {
  /** Regelsatz der Verlegeregeln für dieses Material und diese Fläche; null/fehlend = keiner. */
  regel?: RegelEingang | null;
  /** Dicke der Schicht (wählt ein Deckmaß je Dicke). */
  dicke_mm?: number | null;
  /** Optimierung nicht neu rechnen (nur gemerkte Ergebnisse). */
  schnell?: boolean;
}

/**
 * Liefert den Regelsatz zu einem Material auf einer Fläche (boden, wand, decke) oder null.
 * `regelId` ist die im Verlegeplan gewählte Kennung (null/fehlend = Vorgabe: der erste passende).
 */
export type RegelVon = (materialId: string, flaechenart: FlaecheInfo["art"], regelId?: string | null) => RegelEingang | null | undefined;

/** Die im Plan gewählte Regel-Kennung (nur Plattenpläne führen eine). */
export function planRegelId(plan: VerlegeplanGespeichert | null | undefined): string | null {
  return plan?.art === "platten" && typeof plan.regelId === "string" && plan.regelId !== "" ? plan.regelId : null;
}

/** Gespeicherte Breite der ersten Reihe eines System-Plans, wenn sie gültig aussieht; sonst null. */
export function gespeicherteErsteReihe(plan: VerlegeplanGespeichert | null | undefined): { schluessel: string; breite_mm: number } | null {
  if (plan?.art !== "platten") return null;
  const e = plan.ersteReihe_auto as unknown;
  if (!istObjekt(e) || typeof e.schluessel !== "string" || typeof e.breite_mm !== "number" || !Number.isFinite(e.breite_mm) || e.breite_mm <= 0) return null;
  return { schluessel: e.schluessel, breite_mm: e.breite_mm };
}

/** Wirksame Parameter eines System-Plans (Regel + Voreinstellung + eigene Eingaben). */
export function systemVorgaben(plan: Extract<VerlegeplanGespeichert, { art: "platten" }>, material: Material | undefined, zusatz: VerlegeZusatz = {}): SystemVorgaben {
  // Die gespeicherte Regel-Kennung geht mit: Gibt es den Satz nicht mehr, meldet der Plan das (`vorgaben.meldungen`).
  return vorgabenAusRegel(zusatz.regel ?? null, { ...(plan.system ?? {}), regelId: planRegelId(plan) }, { format: material?.format ?? null, dicke_mm: zusatz.dicke_mm ?? null });
}

/**
 * Einen gespeicherten Verlegeplan für eine Fläche rechnen.
 * Fehlt bei "vorschlag" das Format bzw. der Achsabstand im Material, wird nichts angenommen:
 * Das Ergebnis nennt den Grund, die Stückzahl bleibt aus.
 */
export function rechneVerlegeplan(
  flaeche: Pick<FlaecheInfo, "polygon" | "aussparungen">,
  plan: VerlegeplanGespeichert,
  material: Material | undefined,
  zusatz: VerlegeZusatz = {},
): VerlegeRechnung {
  const f = { punkte: flaeche.polygon, aussparungen: flaeche.aussparungen };
  if (plan.art === "platten" && plan.verfahren === "system") {
    const vorgaben = systemVorgaben(plan, material, zusatz);
    const verlegung = berechneSystemVerlegung(f, vorgaben.parameter, vorgaben.grenzen, { schnell: zusatz.schnell, drehung_grad: plan.drehung_grad ?? 0, ersteReihe: gespeicherteErsteReihe(plan) });
    return {
      art: "system",
      einstellungen: plan.einstellungen,
      vorgaben,
      verlegung,
      grund: verlegung.status === "ok" ? null : (verlegung.grund ?? "Verlegeplan nicht berechenbar"),
      // Verweise, die es nicht mehr gibt (Voreinstellung, Regelsatz), stehen vor den Hinweisen der Rechnung.
      hinweise: [...vorgaben.meldungen.map((m) => m.text), ...verlegung.hinweise],
    };
  }
  if (plan.art === "platten") {
    let e = plan.einstellungen;
    if (plan.formatQuelle === "vorschlag") {
      const v = material ? vorschlagAusMaterial(material) : null;
      e = { ...e, l_mm: v?.status === "ok" ? v.einstellungen.l_mm : 0, b_mm: v?.status === "ok" ? v.einstellungen.b_mm : 0 };
    }
    const layout = berechneLayout(f, e);
    const ok = layout.status === "ok";
    return {
      art: "platten",
      einstellungen: e,
      layout,
      reste: ok ? berechneResteAusLayout(layout.stuecke, e) : null,
      grund: ok ? null : (layout.grund ?? "Verlegeplan nicht berechenbar"),
      hinweise: layout.hinweise,
    };
  }
  let e = plan.einstellungen;
  if (plan.achsQuelle === "vorschlag") {
    e = { ...e, achsabstand_mm: positiv(material?.verarbeitung?.achsabstand_mm) ?? 0 };
  }
  const ergebnis = berechneLattung(f, e);
  const hinweise: string[] = [];
  const zuLang = ergebnis.bedarf?.zuLang_mm ?? [];
  if (zuLang.length > 0) {
    hinweise.push(`${zuLang.length} Stück länger als die Lieferlänge – Stoßen erlauben oder Lieferlänge ändern; keine Stückzahl.`);
  }
  return { art: "lattung", einstellungen: e, ergebnis, grund: ergebnis.status === "ok" ? null : (ergebnis.grund ?? "Lattung nicht berechenbar"), hinweise };
}

// ---------------------------------------------------------------- Mengen

/**
 * Flächen für `berechneMengen` aufbereiten. Flächen ohne Aufbau (oder mit einem Aufbau, den
 * es nicht mehr gibt) bekommen `aufbau: null`. Für Schichten mit gespeichertem, berechenbarem
 * Verlegeplan kommt das Ergebnis mit: Platten als Stück einschließlich angeschnittener Platten
 * (Reststück-Rechnung), Lattung als Länge und – mit Lieferlänge – Stück.
 *
 * Verfahren "system": Platten zählen mit der Bestellmenge des Plans (Stückgut einschließlich
 * Verschnittzuschlag des Plans). LEISTEN laufen NICHT über die Schichten, sondern über das Zubehör
 * der Verlegeregel (`zubehoerSchichten` → shared/mengen/zubehoer.ts und zubehoerkosten.ts): Ist der
 * Leiste dort ein Material zugeordnet (`material_id`), steht sie als eigene Zeile "Zubehör aus
 * Verlegeregel …" mit Stück und Länge in der Materialliste – unabhängig von der Verlegeart des
 * Leisten-Materials. Ohne Zuordnung erscheinen die Leisten nur in der Stückliste des Plans
 * ("Leisten (ohne Material)") und nicht in Mengen und Kosten.
 * `regelVon` liefert die Verlegeregel je Material; fehlt es, wird ohne Regel gerechnet.
 * Plattenpläne geben ihr Plattenmaß mit (`platte_mm`): Ersatz für die Kosten nach gekauften
 * Platten, wenn das Material kein Format hat (siehe shared/mengen/mengen.ts).
 */
export function mengenFlaechen(
  flaechen: readonly FlaecheInfo[],
  aufbauVon: (id: string) => Aufbau | undefined,
  materialVon: (id: string) => Material | undefined,
  regelVon?: RegelVon,
): MengenFlaeche[] {
  return flaechen.map((f) => {
    const aufbau = f.aufbauId ? aufbauVon(f.aufbauId) : undefined;
    const m: MengenFlaeche = {
      id: f.id,
      raumName: f.raumName,
      name: f.name,
      art: f.art,
      netto_m2: f.netto_m2,
      aufbau: aufbau ? aufbau.schichten : null,
    };
    if (!aufbau || !f.element) return m;
    const ergebnisse: Record<number, VerlegeErgebnis | undefined> = {};
    let hat = false;
    aufbau.schichten.forEach((s, i) => {
      const plan = leseVerlegeplan(f.element?.data, i, s.materialId);
      if (!plan) return;
      const material = materialVon(s.materialId);
      if (!material || schichtArt(material.verlegeart) !== plan.art) return;
      const r = rechneVerlegeplan(f, plan, material, { regel: regelVon?.(s.materialId, f.art, planRegelId(plan)) ?? null, dicke_mm: s.dicke_mm });
      if (r.grund != null) return;
      if (r.art === "system") {
        const e = r.verlegung.ergebnis;
        if (!e) return;
        ergebnisse[i] = { art: "platten", platten_stueck: e.plattenBestellung, platte_mm: plattenmass(e.parameter.plattenlaenge_mm, e.parameter.plattenbreite_mm) };
        hat = true;
        return;
      }
      if (r.art === "platten" && r.reste) {
        ergebnisse[i] = { art: "platten", platten_stueck: r.reste.platten_stueck, platte_mm: plattenmass(r.einstellungen.l_mm, r.einstellungen.b_mm) };
        hat = true;
      } else if (r.art === "lattung") {
        ergebnisse[i] = { art: "lattung", laenge_m: r.ergebnis.gesamtlaenge_m, lieferlaengen_stueck: r.ergebnis.bedarf?.stueck ?? null };
        hat = true;
      }
    });
    if (hat) m.verlegeErgebnisse = ergebnisse;
    return m;
  });
}

function plattenmass(l: unknown, b: unknown): { l_mm: number; b_mm: number } | null {
  const lp = positiv(l);
  const bp = positiv(b);
  return lp != null && bp != null ? { l_mm: lp, b_mm: bp } : null;
}

/** Umfang eines Vielecks in m (Punkte in cm). */
export function umfang_m(polygon: readonly Pkt[]): number {
  let u = 0;
  for (let i = 0; i < polygon.length; i++) u += abstand(polygon[i]!, polygon[(i + 1) % polygon.length]!);
  return u / 100;
}

/**
 * Eingang für die Zubehörrechnung (shared/mengen/zubehoer.ts): je Schicht, deren Material einen
 * Regelsatz mit Zubehör hat, ein Eintrag mit Nettofläche, Umfang und dem Ergebnis des
 * Verlegeplans (Plattenzahl, Leisten). Der Regelsatz ist derselbe wie im Verlegeplan
 * (`regelVon` mit der im Plan gewählten Kennung; ohne Plan der erste passende).
 * Ein Plan, der nicht gerechnet werden kann oder nicht zum Material passt, gilt als "kein Plan".
 * Leisten des Verlegeplans zählen nur hier (nicht über eine Zusatzschicht in `mengenFlaechen`);
 * die Zubehörkosten führen sie als eigene Zeile.
 */
export function zubehoerSchichten(
  flaechen: readonly FlaecheInfo[],
  aufbauVon: (id: string) => Aufbau | undefined,
  materialVon: (id: string) => Material | undefined,
  regelVon: RegelVon,
): ZubehoerSchicht[] {
  const aus: ZubehoerSchicht[] = [];
  for (const f of flaechen) {
    const aufbau = f.aufbauId ? aufbauVon(f.aufbauId) : undefined;
    if (!aufbau) continue;
    const umfang = f.polygon.length >= 3 ? umfang_m(f.polygon) : null;
    aufbau.schichten.forEach((s, i) => {
      const material = materialVon(s.materialId);
      const gespeichert = material ? leseVerlegeplan(f.element?.data, i, s.materialId) : null;
      const plan = gespeichert && material && schichtArt(material.verlegeart) === gespeichert.art ? gespeichert : null;
      const regel = regelVon(s.materialId, f.art, planRegelId(plan));
      if (!regel || !Array.isArray(regel.zubehoer) || regel.zubehoer.length === 0) return;
      let zp: ZubehoerPlan | null = null;
      if (plan && plan.art === "platten") {
        const r = rechneVerlegeplan(f, plan, material, { regel, dicke_mm: s.dicke_mm });
        if (r.grund == null && r.art === "system" && r.verlegung.ergebnis) {
          const e = r.verlegung.ergebnis;
          const mitLeisten = !e.ohneLeisten && e.leistenAnzahl > 0;
          zp = {
            verfahren: "system",
            platten_stueck: e.plattenAnzahl,
            leisten: mitLeisten ? { stueck: e.leistenBestellung, laenge_m: e.leistenMeter, lieferlaenge_mm: positiv(e.parameter.leistenlaenge_mm) } : null,
          };
        } else if (r.grund == null && r.art === "platten" && r.reste) {
          zp = { verfahren: "raster", platten_stueck: r.reste.platten_stueck, leisten: null };
        }
      }
      aus.push({
        flaecheId: f.id,
        raumName: f.raumName,
        flaechenName: f.name,
        netto_m2: f.netto_m2,
        umfang_m: umfang,
        schichtIndex: i,
        dicke_mm: s.dicke_mm,
        materialId: s.materialId,
        materialName: material?.name ?? s.materialId,
        regel,
        plan: zp,
      });
    });
  }
  return aus;
}

// ---------------------------------------------------------------- Signale

const standSignal: ReadonlySignal<RaumStand> = computed(() => berechneRaumStand([...sync.elements.value.values()]));
const raeumeSignal: ReadonlySignal<RaumInfo[]> = computed(() => standSignal.value.raeume);
const flaechenSignal: ReadonlySignal<FlaecheInfo[]> = computed(() => raeumeSignal.value.flatMap((r) => r.flaechen));

/** Alle Räume des geöffneten Speicherstands (alle Geschosse). Liest Signale: Komponenten zeichnen bei Änderungen neu. */
export function alleRaeume(): RaumInfo[] {
  return raeumeSignal.value;
}

/** Alle Flächen aller Räume. */
export function alleFlaechen(): FlaecheInfo[] {
  return flaechenSignal.value;
}

/** Raum-Elemente des geöffneten Speicherstands, die derzeit zu keinem erkannten Raum gehören und einen Namen oder Daten tragen. */
export function verwaisteRaeume(): VerwaisterRaum[] {
  return standSignal.value.verwaist;
}

/** Der Raum mit dieser Raum-id im Geschoss (liest Signale). */
export function raumMitId(geschossId: string, raumKey: string): RaumInfo | undefined {
  return raeumeSignal.value.find((r) => r.geschossId === geschossId && r.raumKey === raumKey);
}

// ---------------------------------------------------------------- Raumpflege (speichert selbst)

/**
 * RAUMPFLEGE: läuft kurz nach jeder Änderung am geöffneten Speicherstand und speichert, was aus dem
 * Stand folgt und nicht vom Nutzer kommt:
 *  1. Übernahme alter Raumbezüge und Nachführen von Wänden/Anker der Raum-Elemente
 *     (`raumIdentitaetOps`). Feste ids und vom Stand bestimmter Inhalt: Öffnen zwei Clients
 *     denselben alten Stand, schreiben beide dasselbe.
 *  2. Erben von Wandflächen nach einer Teilung (`erbOps`). Verglichen wird mit dem Stand, den DIESER
 *     Client zuletzt gesehen hat; deshalb erbt nur, wer die Teilung miterlebt (selbst gemacht oder
 *     live empfangen). Auch hier feste ids; was schon ein anderer umgerechnet hat, bleibt stehen.
 * Die Pause sammelt zusammengehörige Änderungen und lässt Zwischenstände beim Zeichnen aus.
 */
const PFLEGE_PAUSE_MS = 300;
let pflegeUhr: ReturnType<typeof setTimeout> | null = null;
let pflegeSave: string | null = null;
let pflegeMerk = new Map<string, readonly WandStand[]>();

function raumpflege(): void {
  pflegeUhr = null;
  const save = sync.saveId.peek();
  if (!save || !sync.geladen.peek() || sync.fehler.peek() != null) return;
  if (save !== pflegeSave) {
    pflegeSave = save;
    pflegeMerk = new Map();
  }
  const ops = raumIdentitaetOps([...sync.elements.peek().values()]);
  const raeume = raeumeSignal.peek();
  ops.push(...erbOps(pflegeMerk, raeume));
  merkeWandStaende(pflegeMerk, raeume);
  if (ops.length > 0) sync.send(ops);
}

effect(() => {
  void sync.elements.value;
  if (!sync.geladen.value || !sync.saveId.value) return;
  if (pflegeUhr) clearTimeout(pflegeUhr);
  pflegeUhr = setTimeout(raumpflege, PFLEGE_PAUSE_MS);
});

/**
 * Grundriss in einfachem 3D (Etappe 9): baut aus der Skizze eines Geschosses eine
 * Szene für den Renderer (web/src/drei). Nur Ansicht und Auswahl, kein Bearbeiten.
 *
 * Rein und ohne DOM/Signale (mit node:test prüfbar). Die Signal-Hülle steht in szene.ts.
 * Koordinaten wie im Grundriss (cm, y nach unten), z nach oben, 0 = Oberkante Boden.
 *
 * WAS UMGESETZT IST
 *  - Wände: Körper aus `wandKoerper` (Grundriss mit bereinigten Ecken), zwei Seitenflächen,
 *    Deckel, Stirnflächen an freien Enden. Die Unterseite fehlt (nie sichtbar).
 *  - Wandhöhe, in dieser Reihenfolge:
 *      1. eigene Höhe der Wand (`WandData.hoehe_cm`), wenn eingetragen;
 *      2. grenzt ein Raum mit bekannter Höhe an: höchste angrenzende Raumhöhe je Wandende
 *         (waagrechte Decke oder Deckenprofil). Knickt ein Deckenprofil entlang der Wand
 *         (First in der Giebelwand), folgt die Oberkante dem Knick;
 *      3. sonst die Höhe des Geschosses;
 *      4. fehlt alles: `ANGEDEUTETE_WANDHOEHE_CM` (reine Darstellung) und `hoeheFehlt = true`.
 *  - Türen und Fenster mit Höhe (Fenster zusätzlich mit Brüstung): Aussparung in beiden
 *    Wandseiten, vier Flächen in der Öffnung (zwei Laibungen, Sturz, Brüstung bzw. bei Türen
 *    die Schwelle in Bodenfarbe auf z = 0), Fenster mit halbtransparenter Scheibe in Wandmitte.
 *    Türblatt und Aufschlag werden nicht gezeigt. Am Wandende wird die Öffnung auf den Bereich
 *    begrenzt, den beide Wandseiten haben (Gehrung) – nichts steht über den Wandkörper hinaus.
 *  - Öffnungen ohne Höhe, Fenster ohne Brüstung und Öffnungen, die nicht unter die
 *    Oberkante passen: farbig markierter Streifen auf beiden Wandseiten über die ganze
 *    Wandhöhe plus hohle Marke mit Text; ihre ids stehen in `oeffnungenOhneHoehe`.
 *  - Böden je erkanntem Raum (lichte Kontur, z = 0) mit Raumname als Marke.
 *  - Objekte als Quader mit Winkel. Die Höhe steht nicht im Modell: je Art eine
 *    Darstellungs-Konstante; Kamin und Schacht reichen bis zur Raum- bzw. Geschosshöhe.
 *  - ids = Element-ids wie in der 2D-Auswahl (Räume: id des Raum-Elements, sonst "raum:<Schlüssel>").
 *
 * GRENZEN
 *  - Grenzen an derselben Wand Räume verschiedener Höhe, gilt je Wandende die höchste;
 *    eine Stufe in der Oberkante gibt es nicht.
 *  - In Gehrungsecken gilt über das Wandende hinaus die Höhe am Wandende, damit die Ecken
 *    schließen; der Deckel einer schrägen Wand ist dort nicht ganz eben.
 *  - Decken werden nicht gezeichnet (man sieht von oben in die Räume).
 */
import { ebene, quader, wandflaeche, type Stil } from "../../drei/bau.ts";
import { formTeile } from "../../../../shared/ausbau/form.ts";
import { teileFlaechen } from "./ausbau/koerper.ts";
import type { Flaeche3, Linie3, Marke3, Szene, V3 } from "../../drei/typen.ts";
import { abstandVonBezug, hoeheAnPunkt, ordneProfilpunkte, profilLage } from "../../../../shared/raum/profil.ts";
import { abstand, add, dot, einheit, mul, normale, punktInPolygon, sub, type Vec } from "../../../../shared/sketch/geometry.ts";
import type { ObjektArt, WandData } from "../../../../shared/sketch/model.ts";
import { erkenneRaeume, ordneRaeumeZu } from "../../../../shared/sketch/rooms.ts";
import { objektWinkelAbsolut, oeffnungenVonWand, waende, type Sketch } from "../../../../shared/sketch/sketch.ts";
import { oeffnungGeometrie, wandKoerper, wandVersaetze } from "../../../../shared/sketch/walls.ts";
import type { RaumInfo as RaumMitHoehen } from "../../modell/raumdaten.ts";

// ---------------------------------------------------------------- Darstellungs-Konstanten
// Keine Maße des Modells: nur damit etwas zu sehen ist, wo das Modell keine Höhe kennt.

/** Wandhöhe, wenn weder Wand, Raum noch Geschoss eine Höhe haben. Reine Darstellung. */
export const ANGEDEUTETE_WANDHOEHE_CM = 100;
/** Höhe der Objekte in 3D; das Modell kennt keine Objekthöhe. null = bis zur Raum- bzw. Geschosshöhe. Reine Darstellung. */
export const OBJEKT_DARSTELLHOEHE_CM: Readonly<Record<ObjektArt, number | null>> = { moebel: 75, treppe: 100, kamin: null, schacht: null };
/** Deckkraft der Fensterscheibe. */
export const GLAS_DECKKRAFT = 0.35;
/** Deckkraft der ganzen Szene mit `blass` (Unterlage, andere Geschosse). */
export const BLASS_DECKKRAFT = 0.3;
/** Abstand des Markierungsstreifens vor der Wandfläche, damit er nicht in ihr liegt. */
const MARKE_VOR_WAND_CM = 0.5;

const FARBE_WAND = "color-mix(in srgb,var(--ink) 30%,var(--surface))";
const FARBE_LAIBUNG = "color-mix(in srgb,var(--ink) 10%,var(--surface))";
// Boden im Ton des Seitengrunds: hell wie dunkel klar von der Wand abgesetzt.
const FARBE_BODEN = "var(--bg)";
const FARBE_OBJEKT = "var(--surface)";
const FARBE_GLAS = "color-mix(in srgb,var(--ink) 8%,var(--surface))";
const FARBE_MARKE = "var(--accent-soft)";
const FARBE_MARKE_RAND = "var(--accent-strong)";

// ---------------------------------------------------------------- Eingang

/** Raum, wie ihn die 2D-Ansicht kennt (passt auf `RaumInfo` aus daten.ts). */
export interface SzenenRaum {
  /** Kennung für die Auswahl: id des Raum-Elements, sonst "raum:" + Schlüssel. */
  id: string;
  anzeigeName: string;
  innenPolygon: readonly Vec[];
  loecher: readonly (readonly Vec[])[];
  labelPunkt: Vec;
}

/** Höhenangaben eines Raums (passt auf `RaumInfo` aus modell/raumdaten.ts). */
export type RaumHoehe = Pick<RaumMitHoehen, "polygon" | "kanten" | "hoehe_cm" | "daten">;

export interface GrundrissEingang {
  skizze: Sketch;
  /** Höhe des Geschosses; null = keine hinterlegt. */
  geschosshoehe_cm: number | null;
  /** Räume dieses Geschosses mit Höhen (aus raumdaten). Ohne Angabe gilt nur die Geschosshöhe. */
  raumHoehen?: readonly RaumHoehe[];
  /** Erkannte Räume mit Namen; ohne Angabe aus der Skizze bestimmt. */
  raeume?: readonly SzenenRaum[];
}

export interface GrundrissSzenenOptionen {
  /** Alles blass (Unterlage für die Installation, andere Geschosse). */
  blass?: boolean;
  /** Nichts anklickbar. */
  stumm?: boolean;
  /** Ganze Szene in z verschieben (andere Geschosse). */
  versatz_cm?: number;
}

export interface GrundrissSzene extends Szene {
  /** true = mindestens eine Wand hat keine Höhe und ist nur angedeutet. */
  hoeheFehlt: boolean;
  /** Öffnungen, die nur als Markierung gezeigt werden (Höhe/Brüstung fehlt oder passt nicht). */
  oeffnungenOhneHoehe: string[];
}

// ---------------------------------------------------------------- Oberkante einer Wand

export interface Station {
  /** Lage entlang der Bezugslinie ab Wandanfang, cm. */
  t: number;
  /** Höhe der Oberkante dort, cm. */
  z: number;
}

export interface Oberkante {
  /** Mindestens zwei Stationen: Wandanfang (t = 0) und Wandende (t = Länge); dazwischen Knicke. */
  stationen: Station[];
  /** true = keine Höhe bekannt, `ANGEDEUTETE_WANDHOEHE_CM` eingesetzt. */
  fehlt: boolean;
}

const positiv = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** Oberkante einer Wand a→b (Regeln siehe Kopf der Datei). */
export function wandOberkante(
  wandId: string,
  wand: Pick<WandData, "hoehe_cm">,
  a: Vec,
  b: Vec,
  raumHoehen: readonly RaumHoehe[],
  geschosshoehe_cm: number | null,
): Oberkante {
  const lang = abstand(a, b);
  const d = einheit(sub(b, a));
  const eben = (z: number, fehlt = false): Oberkante => ({ stationen: [{ t: 0, z }, { t: lang, z }], fehlt });
  const eigen = positiv(wand.hoehe_cm);
  if (eigen != null) return eben(eigen);

  const hoehen: ((t: number) => number)[] = [];
  const knicke: number[] = [];
  for (const r of raumHoehen) {
    const profil = r.daten?.data.deckenprofil ?? null;
    const punkte = profil ? ordneProfilpunkte(profil.punkte) : [];
    if (r.hoehe_cm == null && punkte.length === 0) continue;
    const lage = profil && punkte.length > 0 ? profilLage(profil, r.polygon) : null;
    for (const k of r.kanten) {
      if (k.wandId !== wandId) continue;
      // Punkt der Raumkante (lichte Kontur) zur Stelle t der Wand.
      const t0 = dot(sub(k.a, a), d);
      const ort = (t: number): Vec => add(k.a, mul(d, t - t0));
      hoehen.push((t) => hoeheAnPunkt(profil, r.hoehe_cm ?? 0, ort(t), r.polygon));
      if (!lage) continue;
      const jeCm = dot(d, lage.n);
      if (Math.abs(jeCm) < 1e-9) continue;
      const start = abstandVonBezug(lage, ort(0));
      for (const p of punkte) {
        const t = (p.abstand_cm - start) / jeCm;
        if (t > 0.01 && t < lang - 0.01) knicke.push(t);
      }
    }
  }
  if (hoehen.length === 0) return geschosshoehe_cm != null ? eben(geschosshoehe_cm) : eben(ANGEDEUTETE_WANDHOEHE_CM, true);

  const ts = [0, ...knicke.sort((x, y) => x - y), lang].filter((t, i, alle) => i === 0 || t - alle[i - 1]! > 0.01);
  if (ts[ts.length - 1]! < lang) ts[ts.length - 1] = lang;
  let stationen: Station[] = ts.map((t) => ({ t, z: Math.max(0, ...hoehen.map((h) => h(t))) }));
  // Stationen ohne Knick wieder herausnehmen.
  stationen = stationen.filter((s, i) => {
    const v = stationen[i - 1];
    const n = stationen[i + 1];
    if (!v || !n) return true;
    const gerade = v.z + ((n.z - v.z) * (s.t - v.t)) / (n.t - v.t);
    return Math.abs(gerade - s.z) > 1e-6;
  });
  return { stationen, fehlt: false };
}

/** Höhe der Oberkante bei t; vor dem Anfang und hinter dem Ende gilt die Höhe am Wandende. */
export function hoeheBei(ok: Oberkante, t0: number): number {
  const s = ok.stationen;
  const t = Math.min(s[s.length - 1]!.t, Math.max(s[0]!.t, t0));
  let i = 0;
  while (i < s.length - 2 && t > s[i + 1]!.t) i++;
  const p = s[i]!;
  const q = s[i + 1] ?? p;
  if (q.t - p.t < 1e-9) return Math.max(0, p.z);
  return Math.max(0, p.z + ((q.z - p.z) * (t - p.t)) / (q.t - p.t));
}

// ---------------------------------------------------------------- Öffnungen

/** Aussparung in Wandkoordinaten: von/bis entlang der Bezugslinie ab Wandanfang, z0/z1 über dem Boden. */
export interface WandLoch {
  id: string;
  von_cm: number;
  bis_cm: number;
  z0: number;
  z1: number;
}

// ---------------------------------------------------------------- Szene

const gleich = (p: Vec, q: Vec): boolean => Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6;
const knotenSchluessel = (p: Vec): string => `${Math.round(p.x * 100)}:${Math.round(p.y * 100)}`;
const v3 = (p: Vec, z: number): V3 => ({ x: p.x, y: p.y, z });

/** Szene eines Geschosses bauen. Rein: gleiche Eingabe, gleiches Ergebnis. */
export function baueGrundrissSzene(eingang: GrundrissEingang, opt?: GrundrissSzenenOptionen): GrundrissSzene {
  const s = eingang.skizze;
  const raumHoehen = eingang.raumHoehen ?? [];
  const blass = opt?.blass === true;
  const stumm = opt?.stumm === true;
  const flaechen: Flaeche3[] = [];
  const linien: Linie3[] = [];
  const marken: Marke3[] = [];
  const ohneHoehe: string[] = [];
  let hoeheFehlt = false;

  const stil = (id: string, fuellung: string, mehr?: { rand?: string; deckkraft?: number }): Stil => {
    const st: Stil = { id, fuellung };
    if (mehr?.rand !== undefined) st.rand = mehr.rand;
    const deckkraft = (mehr?.deckkraft ?? 1) * (blass ? BLASS_DECKKRAFT : 1);
    if (deckkraft < 1) st.deckkraft = deckkraft;
    if (stumm) st.stumm = true;
    return st;
  };

  // ---------- Böden und Raumnamen
  const raeume: readonly SzenenRaum[] = eingang.raeume ?? raeumeDerSkizze(s);
  for (const r of raeume) {
    if (r.innenPolygon.length < 3) continue;
    flaechen.push(ebene(r.innenPolygon, 0, stil(r.id, FARBE_BODEN), r.loecher));
    if (!blass) {
      const m: Marke3 = { id: r.id, ort: v3(r.labelPunkt, 0), farbe: "var(--ink)", radius_px: 0, text: r.anzeigeName };
      if (stumm) m.stumm = true;
      marken.push(m);
    }
  }

  // ---------- Wände
  const koerper = wandKoerper(s);
  const endenJeKnoten = new Map<string, number>();
  for (const g of koerper.values()) {
    for (const p of [g.a, g.b]) endenJeKnoten.set(knotenSchluessel(p), (endenJeKnoten.get(knotenSchluessel(p)) ?? 0) + 1);
  }
  const frei = (p: Vec): boolean => (endenJeKnoten.get(knotenSchluessel(p)) ?? 0) <= 1;
  const mehrere = (p: Vec): boolean => (endenJeKnoten.get(knotenSchluessel(p)) ?? 0) >= 3;

  for (const w of waende(s)) {
    const g = koerper.get(w.id);
    const wand = w.data.wand;
    if (!g || !wand) continue;
    const A = g.a;
    const B = g.b;
    const lang = abstand(A, B);
    const d = einheit(sub(B, A));
    const n = normale(d);
    const { min, max } = wandVersaetze(wand);
    const lage = (p: Vec): number => dot(sub(p, A), d);
    const ok = wandOberkante(w.id, wand, A, B, raumHoehen, eingang.geschosshoehe_cm);
    if (ok.fehlt) hoeheFehlt = true;
    const h = (t: number): number => hoeheBei(ok, t);
    const innen = ok.stationen.slice(1, -1).map((st) => st.t);
    const st = stil(w.id, FARBE_WAND);

    // Umlauf des Körpers: M0, M1, (B), X1, X0, (A) – M = Kante bei `min`, X = Kante bei `max`.
    const poly = g.polygon;
    const M0 = poly[0]!;
    const M1 = poly[1]!;
    // Der Knotenpunkt steht im Umlauf, wenn sich dort drei oder mehr Wände treffen (wie in walls.ts).
    // Nicht an den Koordinaten ablesen: Bei Bezug „innen“ fällt X0 mit A bzw. X1 mit B zusammen.
    let knotenA = mehrere(A);
    let knotenB = mehrere(B);
    if (poly.length !== 4 + (knotenA ? 1 : 0) + (knotenB ? 1 : 0)) {
      knotenA = poly.length >= 6 || (poly.length === 5 && !gleich(poly[2]!, B));
      knotenB = poly.length >= 6 || (poly.length === 5 && !knotenA);
    }
    const X1 = poly[knotenB ? 3 : 2]!;
    const X0 = poly[knotenB ? 4 : 3]!;

    // Öffnungen: Aussparungen sammeln, Laibungen/Scheiben/Markierungen gleich erzeugen.
    // Beide Wandseiten reichen in einer Gehrung verschieden weit. Eine Öffnung am Wandende wird
    // auf den Bereich begrenzt, in dem es beide Seitenflächen gibt – sonst stünden Laibung und
    // Sturz über den Wandkörper hinaus frei im Raum bzw. in der Nachbarwand.
    const tMin = Math.max(0, lage(M0), lage(X0));
    const tMax = Math.min(lang, lage(M1), lage(X1));
    const aufMin = (t: number): Vec => add(add(A, mul(d, t)), mul(n, min));
    const aufMax = (t: number): Vec => add(add(A, mul(d, t)), mul(n, max));
    const loecher: WandLoch[] = [];
    for (const o of oeffnungenVonWand(s, w.id)) {
      const geo = oeffnungGeometrie(A, B, wand, o.data);
      const von = Math.min(tMax, Math.max(tMin, geo.abstand_cm));
      const bis = Math.min(tMax, Math.max(tMin, geo.abstand_cm + Math.min(o.data.breite_cm, lang)));
      if (bis - von < 1) continue; // liegt ganz in der Ecke: nichts darstellbar
      const oben = Math.min(h(von), h(bis), ...innen.filter((t) => t > von && t < bis).map(h));
      const hoehe = positiv(o.data.hoehe_cm);
      const roh = o.data.bruestung_cm;
      const bruestung = typeof roh === "number" && Number.isFinite(roh) && roh >= 0 ? roh : o.data.art === "tuer" ? 0 : null;
      // Ausschnitt durch die ganze Wanddicke: Anfang/min, Ende/min, Ende/max, Anfang/max.
      const p0 = aufMin(von);
      const p1 = aufMin(bis);
      const p2 = aufMax(bis);
      const p3 = aufMax(von);
      const ausschnitt = [p0, p1, p2, p3];
      const z0 = bruestung ?? 0;
      const z1 = Math.min(z0 + (hoehe ?? 0), oben);
      if (hoehe != null && bruestung != null && z1 - z0 > 0.5) {
        loecher.push({ id: o.id, von_cm: von, bis_cm: bis, z0, z1 });
        const lai = stil(o.id, FARBE_LAIBUNG);
        flaechen.push(wandflaeche(p0, p3, z0, z1, z1, lai), wandflaeche(p1, p2, z0, z1, z1, lai));
        // Unten: Brüstung bzw. bei Türen die Schwelle (schließt den Boden zwischen den Räumen).
        flaechen.push(ebene(ausschnitt, z0, z0 > 0.01 ? lai : stil(o.id, FARBE_BODEN)));
        if (z1 < oben - 0.01) flaechen.push(ebene(ausschnitt, z1, lai));
        if (o.data.art === "fenster") {
          const mitteA = mul(add(p0, p3), 0.5);
          const mitteB = mul(add(p1, p2), 0.5);
          flaechen.push(wandflaeche(mitteA, mitteB, z0, z1, z1, stil(o.id, FARBE_GLAS, { rand: "var(--ink)", deckkraft: GLAS_DECKKRAFT })));
        }
      } else {
        // Nicht darstellbar: deutlich markierter Streifen auf beiden Wandseiten.
        ohneHoehe.push(o.id);
        const marke = stil(o.id, FARBE_MARKE, { rand: FARBE_MARKE_RAND });
        const vor = mul(n, MARKE_VOR_WAND_CM);
        flaechen.push(
          wandflaeche(sub(p0, vor), sub(p1, vor), 0, h(von), h(bis), marke),
          wandflaeche(add(p2, vor), add(p3, vor), 0, h(bis), h(von), marke),
        );
        if (!blass) {
          const name = o.data.name?.trim() || (o.data.art === "tuer" ? "Tür" : "Fenster");
          const grund = hoehe == null ? "Höhe fehlt" : bruestung == null ? "Brüstung fehlt" : "passt nicht unter die Oberkante";
          const m: Marke3 = { id: o.id, ort: v3(add(A, mul(d, (von + bis) / 2)), oben / 2), farbe: FARBE_MARKE_RAND, hohl: true, text: `${name}: ${grund}` };
          if (stumm) m.stumm = true;
          marken.push(m);
        }
      }
    }

    // Seitenflächen
    flaechen.push(seitenflaeche(M0, M1, lage(M0), lage(M1), ok, st, loecher), seitenflaeche(X1, X0, lage(X1), lage(X0), ok, st, loecher));

    // Stirnflächen an freien Enden
    const stirn = (punkte: Vec[]): void => {
      for (let i = 0; i + 1 < punkte.length; i++) {
        const p = punkte[i]!;
        const q = punkte[i + 1]!;
        if (abstand(p, q) > 1e-6) flaechen.push(wandflaeche(p, q, 0, h(lage(p)), h(lage(q)), st));
      }
    };
    if (frei(B)) stirn(knotenB ? [M1, B, X1] : [M1, X1]);
    if (frei(A)) stirn(knotenA ? [X0, A, M0] : [X0, M0]);

    // Deckel: je Abschnitt der Oberkante eine Fläche.
    const deckel = (punkte: Vec[]): void => {
      flaechen.push({ ...st, punkte: punkte.map((p) => v3(p, h(lage(p)))) });
    };
    if (innen.length === 0) deckel(poly);
    else {
      const m = (t: number): Vec => add(add(A, mul(d, t)), mul(n, min));
      const x = (t: number): Vec => add(add(A, mul(d, t)), mul(n, max));
      const erste = innen[0]!;
      const letzte = innen[innen.length - 1]!;
      deckel([M0, m(erste), x(erste), X0, ...(knotenA ? [A] : [])]);
      for (let i = 0; i + 1 < innen.length; i++) deckel([m(innen[i]!), m(innen[i + 1]!), x(innen[i + 1]!), x(innen[i]!)]);
      deckel([m(letzte), M1, ...(knotenB ? [B] : []), X1, x(letzte)]);
    }
  }

  // ---------- Objekte
  for (const o of s.objekte.values()) {
    const ort = { x: o.data.x, y: o.data.y };
    // Eigene Höhe (Möbel aus der Bibliothek) vor der Darstellungshöhe der Art.
    const eigene = o.data.hoehe_cm;
    let hoehe = typeof eigene === "number" && eigene > 0 ? eigene : (OBJEKT_DARSTELLHOEHE_CM[o.data.art] ?? null);
    if (hoehe == null) {
      const raum = raumHoehen.find((r) => (r.hoehe_cm != null || r.daten?.data.deckenprofil) && punktInPolygon(ort, r.polygon));
      const imRaum = raum ? hoeheAnPunkt(raum.daten?.data.deckenprofil ?? null, raum.hoehe_cm ?? 0, ort, raum.polygon) : 0;
      hoehe = imRaum > 0 ? imRaum : (eingang.geschosshoehe_cm ?? ANGEDEUTETE_WANDHOEHE_CM);
    }
    const winkel = objektWinkelAbsolut(s, o.data);
    const st = stil(o.id, FARBE_OBJEKT, { rand: "var(--ink)" });
    // Mit Form aus der Bibliothek (Störkonturen): aus ihren Teilen, sonst ein Quader.
    if (o.data.form) flaechen.push(...teileFlaechen(formTeile(o.data.form, o.data.breite_cm, o.data.tiefe_cm, hoehe), { x: ort.x, y: ort.y, winkel_grad: winkel, z0: 0 }, st));
    else flaechen.push(...quader(ort, o.data.breite_cm, o.data.tiefe_cm, winkel, 0, hoehe, st));
  }

  const szene: GrundrissSzene = { flaechen, linien, marken, hoeheFehlt, oeffnungenOhneHoehe: ohneHoehe };
  const dz = opt?.versatz_cm ?? 0;
  return dz === 0 ? szene : { ...versetze(szene, dz), hoeheFehlt, oeffnungenOhneHoehe: ohneHoehe };
}

/**
 * Eine Wandseite von `start` nach `ende` (parallel zur Bezugslinie; `tStart`/`tEnde` = Lage der
 * beiden Punkte entlang der Wand). Gerade Oberkante: `wandflaeche` des Renderers; mit Knick:
 * ein Vieleck mit der Oberkante als Linienzug.
 */
function seitenflaeche(start: Vec, ende: Vec, tStart: number, tEnde: number, ok: Oberkante, stil: Stil, loecher: readonly WandLoch[]): Flaeche3 {
  const lang = abstand(start, ende);
  const vor = tEnde >= tStart;
  const lo = Math.min(tStart, tEnde);
  const hi = Math.max(tStart, tEnde);
  // Lage auf der Fläche (ab `start`) zu einer Lage t der Wand.
  const auf = (t: number): number => Math.min(lang, Math.max(0, vor ? t - tStart : tStart - t));
  const oeffnungen = loecher
    .map((l) => ({ von_cm: Math.min(auf(l.von_cm), auf(l.bis_cm)), bis_cm: Math.max(auf(l.von_cm), auf(l.bis_cm)), z0: l.z0, z1: l.z1 }))
    .filter((l) => l.bis_cm - l.von_cm > 0.5);
  // Stationen innerhalb der Fläche (in einer Gehrung auch Wandanfang und -ende), ohne die, an denen nichts knickt.
  const z = (t: number): number => hoeheBei(ok, t);
  let knicke = ok.stationen.map((s) => s.t).filter((t) => t > lo + 0.01 && t < hi - 0.01);
  knicke = knicke.filter((t, i) => {
    const v = knicke[i - 1] ?? lo;
    const n = knicke[i + 1] ?? hi;
    return Math.abs(z(v) + ((z(n) - z(v)) * (t - v)) / (n - v) - z(t)) > 1e-6;
  });
  if (knicke.length === 0) return wandflaeche(start, ende, 0, hoeheBei(ok, tStart), hoeheBei(ok, tEnde), stil, oeffnungen);

  const u = lang > 1e-9 ? mul(sub(ende, start), 1 / lang) : { x: 0, y: 0 };
  const bei = (weg: number, z: number): V3 => ({ x: start.x + u.x * weg, y: start.y + u.y * weg, z });
  // Oberkante vom Ende zurück zum Anfang.
  const oben = [...knicke].sort((p, q) => (vor ? q - p : p - q)).map((t) => bei(auf(t), hoeheBei(ok, t)));
  const f: Flaeche3 = { ...stil, punkte: [bei(0, 0), bei(lang, 0), bei(lang, hoeheBei(ok, tEnde)), ...oben, bei(0, hoeheBei(ok, tStart))] };
  if (oeffnungen.length > 0) f.loecher = oeffnungen.map((l) => [bei(l.von_cm, l.z0), bei(l.bis_cm, l.z0), bei(l.bis_cm, l.z1), bei(l.von_cm, l.z1)]);
  return f;
}

/** Räume der Skizze mit denselben Kennungen und Namen wie in der 2D-Ansicht (`raeumeAus` in daten.ts). */
export function raeumeDerSkizze(s: Sketch): SzenenRaum[] {
  const erkannt = erkenneRaeume(s);
  const zuordnung = ordneRaeumeZu(erkannt, [...s.raeume.values()]);
  return erkannt.map((r, i) => {
    const element = zuordnung.get(r.schluessel);
    return {
      id: element?.id ?? "raum:" + r.schluessel,
      anzeigeName: element?.data.name?.trim() || `Raum ${i + 1}`,
      innenPolygon: r.innenPolygon,
      loecher: r.loecher,
      labelPunkt: r.labelPunkt,
    };
  });
}

/** Szene in z verschieben (für andere Geschosse). */
export function versetze(szene: Szene, dz: number): Szene {
  const p = (q: V3): V3 => ({ x: q.x, y: q.y, z: q.z + dz });
  return {
    flaechen: szene.flaechen.map((f) => {
      const neu: Flaeche3 = { ...f, punkte: f.punkte.map(p) };
      if (f.loecher) neu.loecher = f.loecher.map((l) => l.map(p));
      return neu;
    }),
    linien: szene.linien.map((l) => ({ ...l, punkte: l.punkte.map(p) })),
    marken: szene.marken.map((m) => ({ ...m, ort: p(m.ort) })),
  };
}

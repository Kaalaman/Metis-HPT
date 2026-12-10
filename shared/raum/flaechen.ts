/**
 * Leitet aus einem Raum (Vieleck im Grundriss) alle Flächen ab: Boden, Wände, Decke(n).
 * Reine Rechnung ohne Oberfläche, nutzbar in Browser und Node.
 *
 * EINHEITEN: Längen und Koordinaten in cm, Flächen in m², Rauminhalt in m³, Winkel in Grad.
 *
 * KOORDINATEN
 * Grundriss: Geschoss-Koordinaten, y nach unten wie am Bildschirm.
 * Jede Fläche hat eigene Flächenkoordinaten in echten Maßen, y nach unten, Ursprung an
 * der linken oberen Ecke ihres umschließenden Rechtecks (alle Koordinaten >= 0):
 *
 *  - Boden: Draufsicht wie der Grundriss, nur verschoben. Punkt i der Fläche gehört zu
 *    Punkt i des Raum-Vielecks.
 *  - Decke: Draufsicht wie der Grundriss (nicht gespiegelt), ABGEWICKELT: quer zur
 *    Bezugslinie um 1/cos(Neigung) gestreckt. Steht die Bezugslinie schief im Grundriss,
 *    ist die Fläche zusätzlich um höchstens 45° gedreht, sodass die Bezugslinie parallel
 *    zur x- oder y-Achse liegt. `querAchse` nennt die gestreckte Achse, `abbildung` die
 *    Umrechnung vom Grundriss in die Fläche.
 *  - Wand: Ansicht von innen (aus dem Raum auf die Wand geblickt). x läuft von links nach
 *    rechts entlang der Raumkante, x = 0 an der linken Wandecke. Der Boden liegt bei
 *    y = `bodenY_cm` (= größte Wandhöhe), die höchste Stelle der Oberkante bei y = 0.
 *    Eine Höhe h über dem Boden hat also y = bodenY_cm - h.
 *    Ist das Raum-Vieleck am Bildschirm im Uhrzeigersinn angegeben, ist links der
 *    Anfangspunkt der Kante; sonst der Endpunkt (`xVonKantenEnde` = true).
 *
 * Kante i des Raums läuft von punkte[i] nach punkte[(i + 1) % n].
 *
 * WANDHÖHE (gilt überall gleich: Flächen, Abwicklung, Verlegeplan, Mengen, 3D)
 * Vorrang: eigene Wandhöhe > Raumhöhe/Dachschräge > Geschosshöhe.
 *  - Ist an einer Kante eine eigene Wandhöhe angegeben (`KanteEingang.eigeneHoehe_cm` > 0,
 *    aus `WandData.hoehe_cm`), ist die Wandfläche an dieser Kante ein Rechteck
 *    Kantenlänge × eigene Höhe – auch unter einer Dachschräge und auch dann, wenn die
 *    eigene Höhe größer ist als die Decke an dieser Stelle (die Angabe ist bewusst gesetzt;
 *    `WandFlaeche.deckenhoeheMin_cm`/`deckenhoeheMax_cm` nennen die Decke zum Vergleich).
 *  - Sonst folgt die Oberkante der Decke: Deckenprofil (Dachschräge), sonst
 *    `daten.hoehe_cm` (Raumhöhe), sonst `geschosshoehe_cm`.
 *  - Die eigene Höhe gilt je Wandfläche (je Kante). Eine Wand an zwei Räumen gilt in beiden
 *    mit ihrer eigenen Höhe; liegt dieselbe Wand an mehreren Kanten eines Raums
 *    ("wand:<id>", "wand:<id>:1" …), gilt sie an jeder davon.
 *  - Öffnungen werden wie sonst auf die Wandfläche begrenzt: Was über die (eigene) Wandhöhe
 *    hinausragt, wird abgeschnitten; liegt die Öffnung ganz darüber, entfällt die Aussparung.
 *  - Boden, Decke, Rauminhalt, `eckhoehen_cm`, `hoeheMin_cm`/`hoeheMax_cm` bleiben unverändert
 *    aus Raumhöhe bzw. Deckenprofil: Der Rauminhalt folgt der Decke, nicht der Wandhöhe.
 *
 * Gemessener Boden (Aufmaß am Boden, `AufmassData` in model.ts):
 *  - Der gemessene Boden ist der Umriss des Raums: Wände, Decken, Rauminhalt und Kennwerte
 *    rechnen mit ihm (`RaumFlaechen.umriss`), der Grundriss bleibt unverändert.
 *  - Jede Kante des Aufmaßes gehört zu einer Raumkante des Grundrisses (`AufmassData.kanten`) und
 *    übernimmt deren Wand, eigene Höhe und Öffnungen. Ist eine Raumkante durch eingefügte Ecken in
 *    mehrere Stücke geteilt, wird jedes Stück eine eigene Wandfläche ("wand:<id>", "wand:<id>:1" …);
 *    eine Öffnung kommt auf das Stück, in dem ihr Abstand vom Anfang der Raumkante liegt.
 *  - Lässt sich keine Zuordnung bilden (Liste fehlt oder passt nicht, Eckenzahl anders als im
 *    Grundriss), gilt das Aufmaß nur für den Boden selbst.
 */

import type { AufmassData, AussparungData, Deckenprofil, FlaecheData, RaumDatenData } from "./model.ts";
import { aussparungPunkte, formFehler } from "./aussparung.ts";
import type { Punkt } from "./poly.ts";
import {
  EPS,
  abstand,
  bereinige,
  flaeche,
  flaecheGeradeUngerade,
  flaecheSigniert,
  istEinfach,
  rahmen,
  runde,
  teileInStreifen,
  ueberdeckteFlaeche,
  umfang,
} from "./poly.ts";
import type { ProfilAbschnitt, ProfilLage } from "./profil.ts";
import { abstandVonBezug, hoeheBeiAbstand, ordneProfilpunkte, profilAbschnitte, profilLage } from "./profil.ts";

// ---------------------------------------------------------------- Eingang

/** Tür oder Fenster einer Wand, bezogen auf die Raumkante. */
export interface OeffnungEingang {
  /** id des Öffnungs-Elements im Grundriss; verknüpft die Aussparung mit der Öffnung. */
  id: string;
  art: "tuer" | "fenster";
  name?: string | null;
  /** Abstand vom Anfangspunkt der Kante (punkte[i]) bis zur näheren Seite der Öffnung, entlang der Kante. */
  abstand_cm: number;
  breite_cm: number;
  hoehe_cm: number;
  /** Unterkante über dem Boden. Bei Türen ohne Bedeutung (immer ab Boden). */
  bruestung_cm?: number | null;
}

export interface KanteEingang {
  /** id der Wand, die den Raum an dieser Kante begrenzt. */
  wandId?: string | null;
  /** Name der Wand, falls vorhanden; sonst heißt die Fläche "Wand <Nummer>". */
  wandName?: string | null;
  /**
   * Eigene Höhe der Wand (`WandData.hoehe_cm`). Größer 0: Die Wandfläche dieser Kante ist ein
   * Rechteck bis zu dieser Höhe, unabhängig von der Decke. Fehlt/null/≤ 0: Die Wand folgt der Decke.
   */
  eigeneHoehe_cm?: number | null;
  /** Öffnungen der Wand, die in diese Kante fallen. */
  oeffnungen?: readonly OeffnungEingang[];
}

export interface RaumEingang {
  /** Raum-Vieleck im Grundriss, Punkte in Reihenfolge (Umlaufsinn beliebig), ohne wiederholten Schlusspunkt. */
  punkte: readonly Punkt[];
  /** Raumhöhe des Geschosses (GeschossData.hoehe_cm). */
  geschosshoehe_cm: number;
  /** Gespeicherte Festlegungen zum Raum; es zählen nur `deckenprofil` und `hoehe_cm`. */
  daten?: Pick<RaumDatenData, "deckenprofil" | "hoehe_cm"> | null;
  /** Je Kante i (punkte[i] → punkte[i+1]) Wand und Öffnungen; fehlende Einträge = Kante ohne Wand. */
  kanten?: readonly (KanteEingang | null | undefined)[];
  /** Gespeicherte `flaeche`-Daten dieses Raums; Zuordnung über `flaecheKey`. */
  flaechen?: readonly (Pick<FlaecheData, "flaecheKey" | "aufbauId" | "aussparungen"> & Partial<Pick<FlaecheData, "aufmass">>)[];
}

// ---------------------------------------------------------------- Ergebnis

/**
 * Umrechnung Grundriss → Flächenkoordinaten:
 *   X = xx * x + xy * y + dx,  Y = yx * x + yy * y + dy
 */
export interface PlanAbbildung {
  xx: number;
  xy: number;
  yx: number;
  yy: number;
  dx: number;
  dy: number;
}

export interface Aussparung {
  /** Öffnung: id der Öffnung. Nutzer: id aus den gespeicherten Daten. */
  id: string;
  name: string;
  /** "oeffnung" = automatisch aus Tür/Fenster (nicht in `flaeche` gespeichert), "nutzer" = gespeichert. */
  quelle: "oeffnung" | "nutzer";
  /** Nur bei quelle "oeffnung". */
  oeffnungArt?: "tuer" | "fenster";
  /**
   * Vieleck in Flächenkoordinaten. Öffnungen sind bereits auf die Wandfläche begrenzt.
   * Aussparungen des Nutzers stehen hier, wie sie gezeichnet sind: Sie dürfen über die Fläche
   * hinausragen und sich überlappen; `flaecheNetto_m2` und die Verlegepläne rechnen damit richtig.
   */
  punkte: Punkt[];
  /** Flächeninhalt dieses Vielecks für sich (ohne Abgleich mit anderen Aussparungen und ohne Beschnitt auf die Fläche). */
  flaeche_m2: number;
}

/** Angaben zum Aufmaß einer Fläche (siehe `AufmassData` in model.ts und `mitAufmass` unten). */
export interface AufmassInfo {
  /** Aus dem Grundriss abgeleiteter Umriss in den Koordinaten dieser Fläche, zum Vergleich. */
  grundriss: Punkt[];
  /** Brutto des abgeleiteten Umrisses. */
  grundrissFlaeche_m2: number;
  /** true = Der Grundriss hat sich geändert, seit das Aufmaß angelegt wurde (das Aufmaß gilt weiter). */
  veraltet: boolean;
  /**
   * Das Aufmaß, mit dem gerechnet wird (bei Wänden auf die jetzige Länge gestreckt, siehe
   * `wandAufmassAngepasst`); Ausgang für das Bearbeiten.
   */
  daten: AufmassData;
  /** Verschiebung der Flächenkoordinaten gegenüber dem abgeleiteten Umriss. */
  versatz: { x: number; y: number };
}

interface FlaecheGemeinsam {
  /** Schlüssel innerhalb des Raums, entspricht `FlaecheData.flaecheKey`. */
  key: string;
  name: string;
  /** Umriss in Flächenkoordinaten. */
  punkte: Punkt[];
  aussparungen: Aussparung[];
  /** Brutto: Flächeninhalt des Umrisses. */
  flaeche_m2: number;
  /** Netto: abzüglich Aussparungen; Überlappungen und Teile außerhalb des Umrisses zählen nicht doppelt. */
  flaecheNetto_m2: number;
  /** Umschließendes Rechteck in Flächenkoordinaten. */
  breite_cm: number;
  hoehe_cm: number;
  /** true, wenn der Umriss sein umschließendes Rechteck ausfüllt. */
  rechteckig: boolean;
  /** Gewählter Aufbau aus den gespeicherten `flaeche`-Daten, sonst null. */
  aufbauId: string | null;
  /**
   * Gesetzt, wenn die Fläche ein gültiges Aufmaß hat: Dann ist `punkte` der gemessene Umriss und
   * alle Werte oben rechnen damit. null = Umriss aus dem Grundriss.
   */
  aufmass: AufmassInfo | null;
}

export interface BodenFlaeche extends FlaecheGemeinsam {
  art: "boden";
  abbildung: PlanAbbildung;
}

export interface DeckenFlaeche extends FlaecheGemeinsam {
  art: "decke";
  /** Schlüssel des Profilabschnitts ("0", "1", "vor", "nach"). */
  abschnitt: string;
  /** Dachneigung gegen die Waagrechte. */
  neigung_grad: number;
  /** Schräge Länge dieser Deckenfläche quer zur Bezugslinie (von ihrer tiefsten zur höchsten Kante im Raum). */
  schraegeLaenge_cm: number;
  /** Niedrigste und höchste Höhe über dem Boden innerhalb dieser Deckenfläche. */
  hoeheMin_cm: number;
  hoeheMax_cm: number;
  /** 1 / cos(Neigung): Faktor, um den die Fläche quer zur Bezugslinie gestreckt ist. */
  streckung: number;
  /** Achse der Flächenkoordinaten, die quer zur Bezugslinie liegt (die gestreckte). */
  querAchse: "x" | "y";
  /** Seite der Fläche, an der die Decke am tiefsten ist; null bei waagrechter Decke. */
  tiefSeite: "oben" | "unten" | "links" | "rechts" | null;
  abbildung: PlanAbbildung;
  /** Umriss dieses Deckenstücks im Grundriss (Geschoss-Koordinaten); `punkte[i]` gehört zu `grundriss[i]`. */
  grundriss: Punkt[];
  /** Grundfläche unter dieser Deckenfläche. */
  grundflaeche_m2: number;
  /** Rauminhalt unter dieser Deckenfläche. */
  volumen_m3: number;
}

export interface WandFlaeche extends FlaecheGemeinsam {
  art: "wand";
  /** Index der Kante von `RaumFlaechen.umriss` (umriss[kante] → umriss[kante + 1]). */
  kante: number;
  /** Index der Raumkante im Grundriss (punkte des Eingangs), zu der die Fläche gehört; ohne gemessenen Boden = `kante`. */
  grundrissKante: number;
  /** Anfangs- und Endpunkt der Kante im Grundriss-Koordinatensystem (bei gemessenem Boden dessen Kante). */
  kanteVon: Punkt;
  kanteBis: Punkt;
  wandId: string | null;
  /** Länge der Kante = Breite der Wandfläche unten. */
  laenge_cm: number;
  /** Eigene Wandhöhe, wenn sie die Höhe dieser Fläche bestimmt; null = die Wand folgt der Decke. */
  eigeneHoehe_cm: number | null;
  /** Niedrigste und höchste Deckenhöhe entlang dieser Kante (unabhängig von einer eigenen Wandhöhe). */
  deckenhoeheMin_cm: number;
  deckenhoeheMax_cm: number;
  /** Wandhöhe am Anfangs- bzw. Endpunkt der Kante. */
  hoeheA_cm: number;
  hoeheB_cm: number;
  /** Wandhöhe am linken bzw. rechten Rand der Ansicht. */
  hoeheLinks_cm: number;
  hoeheRechts_cm: number;
  /** true: x zählt vom Endpunkt der Kante (Raum-Vieleck läuft am Bildschirm gegen den Uhrzeigersinn). */
  xVonKantenEnde: boolean;
  /** y des Bodens in Flächenkoordinaten (= größte Wandhöhe). */
  bodenY_cm: number;
  /** Verlauf der Oberkante von links nach rechts; Knickpunkte, wo die Kante eine Knicklinie des Profils kreuzt. */
  oberkante: { x_cm: number; hoehe_cm: number }[];
}

export type Flaeche = BodenFlaeche | WandFlaeche | DeckenFlaeche;

export interface RaumKennwerte {
  bodenflaeche_m2: number;
  umfang_cm: number;
  /** Deckenhöhe an jeder Ecke, Index wie `punkte` des Eingangs. */
  eckhoehen_cm: number[];
  hoeheMin_cm: number;
  hoeheMax_cm: number;
  /** Exakt: Integral der Deckenhöhe über die Grundfläche. */
  volumen_m3: number;
  /** Summe der Wandflächen, brutto und netto. */
  wandflaeche_m2: number;
  wandflaecheNetto_m2: number;
  /** Summe der abgewickelten Deckenflächen, brutto. */
  deckenflaeche_m2: number;
  /** Kontrolle je Deckenfläche. */
  decken: { key: string; name: string; neigung_grad: number; schraegeLaenge_cm: number; flaeche_m2: number }[];
}

export interface RaumFlaechen {
  /** Umriss des Raums, mit dem Wände, Decken und Rauminhalt gerechnet sind (Grundriss oder gemessener Boden). */
  umriss: Punkt[];
  /** true = `umriss` ist der gemessene Boden. */
  bodenGemessen: boolean;
  boden: BodenFlaeche;
  /** In der Reihenfolge der Raumkanten. */
  waende: WandFlaeche[];
  /** Geordnet nach Abstand von der Bezugslinie. */
  decken: DeckenFlaeche[];
  /** Boden, Wände, Decken in dieser Reihenfolge. */
  alle: Flaeche[];
  kennwerte: RaumKennwerte;
}

// ---------------------------------------------------------------- Helfer

const M2 = 1e-4;
const M3 = 1e-6;

/** Grundriss-Punkt in Flächenkoordinaten umrechnen. */
export function planZuFlaeche(abb: PlanAbbildung, p: Punkt): Punkt {
  return { x: abb.xx * p.x + abb.xy * p.y + abb.dx, y: abb.yx * p.x + abb.yy * p.y + abb.dy };
}

/** Flächenkoordinaten zurück in den Grundriss umrechnen (Boden, Decke). */
export function flaecheZuPlan(abb: PlanAbbildung, p: Punkt): Punkt {
  const det = abb.xx * abb.yy - abb.xy * abb.yx;
  const X = p.x - abb.dx;
  const Y = p.y - abb.dy;
  return { x: (abb.yy * X - abb.xy * Y) / det, y: (-abb.yx * X + abb.xx * Y) / det };
}

function rundePunkte(p: readonly Punkt[]): Punkt[] {
  return p.map((q) => ({ x: runde(q.x), y: runde(q.y) }));
}

/** Decke eines Raums, fertig aufbereitet zum Rechnen. */
interface Decke {
  profil: Deckenprofil | null;
  lage: ProfilLage | null;
  abschnitte: ProfilAbschnitt[];
  hoeheBei(t: number): number;
  hoeheAn(p: Punkt): number;
  abstandVon(p: Punkt): number;
}

function deckeVon(e: RaumEingang): Decke {
  const waagrecht = e.daten?.hoehe_cm ?? e.geschosshoehe_cm;
  const profil = e.daten?.deckenprofil ?? null;
  const abschnitte = profilAbschnitte(profil, waagrecht);
  const lage = profil && abschnitte.length > 1 ? profilLage(profil, e.punkte) : null;
  if (!profil || !lage) {
    const h = abschnitte[0]!.hoeheVon_cm;
    return { profil: null, lage: null, abschnitte, hoeheBei: () => h, hoeheAn: () => h, abstandVon: () => 0 };
  }
  const punkte = ordneProfilpunkte(profil.punkte);
  const hoeheBei = (t: number): number => hoeheBeiAbstand(punkte, t);
  const abstandVon = (p: Punkt): number => abstandVonBezug(lage, p);
  return { profil, lage, abschnitte, hoeheBei, hoeheAn: (p) => hoeheBei(abstandVon(p)), abstandVon };
}

/**
 * Aussparungen des Nutzers: beliebige Vielecke (ein Rechteck ist ein Vieleck mit vier Ecken).
 * Einträge ohne gültiges Vieleck (weniger als 3 Ecken, ungültige Koordinaten) entfallen. Bei einem
 * sich selbst überschneidenden Vieleck zählt die tatsächlich bedeckte Fläche (gerade-ungerade),
 * so wie sie auch in die Nettofläche eingeht.
 */
function nutzerAussparungen(liste: readonly AussparungData[] | undefined): Aussparung[] {
  const aus: Aussparung[] = [];
  for (const a of liste ?? []) {
    const punkte = aussparungPunkte(a);
    if (punkte.length < 3) continue;
    aus.push({ id: a.id, name: a.name, quelle: "nutzer", punkte, flaeche_m2: (istEinfach(punkte) ? flaeche(punkte) : flaecheGeradeUngerade(punkte)) * M2 });
  }
  return aus;
}

function gemeinsam(
  key: string,
  name: string,
  punkte: Punkt[],
  aussparungen: Aussparung[],
  gespeichert: Pick<FlaecheData, "aufbauId"> | undefined,
): FlaecheGemeinsam {
  const r = rahmen(punkte);
  const brutto = flaeche(punkte);
  const abzug = aussparungen.length > 0 ? ueberdeckteFlaeche(punkte, aussparungen.map((a) => a.punkte)) : 0;
  return {
    key,
    name,
    punkte,
    aussparungen,
    flaeche_m2: brutto * M2,
    flaecheNetto_m2: Math.max(0, brutto - abzug) * M2,
    breite_cm: runde(r.maxX),
    hoehe_cm: runde(r.maxY),
    rechteckig: punkte.length >= 3 && Math.abs(r.breite * r.hoehe - brutto) < 0.01,
    aufbauId: gespeichert?.aufbauId ?? null,
    aufmass: null,
  };
}

// ---------------------------------------------------------------- Aufmaß

/** Spielraum, in dem der abgeleitete Umriss noch als unverändert gegenüber `grundlage` gilt. */
export const AUFMASS_TOL_CM = 0.5;

const gueltigerPunkt = (p: unknown): p is Punkt =>
  typeof p === "object" && p !== null && Number.isFinite((p as Punkt).x) && Number.isFinite((p as Punkt).y);

/** Aufmaß in brauchbarer Form; null, wenn es fehlt oder keine einfache Form mit mindestens 3 Ecken ist. */
export function gueltigesAufmass(a: AufmassData | null | undefined): (AufmassData & { versatz: { x: number; y: number } }) | null {
  if (!a || !Array.isArray(a.punkte) || a.punkte.length < 3 || !a.punkte.every(gueltigerPunkt)) return null;
  if (formFehler(a.punkte)) return null;
  const grundlage = Array.isArray(a.grundlage) ? a.grundlage.filter(gueltigerPunkt) : [];
  const v = a.versatz;
  const versatz = v && Number.isFinite(v.x) && Number.isFinite(v.y) ? { x: v.x, y: v.y } : { x: 0, y: 0 };
  return { ...a, grundlage, versatz };
}

/** Gleicher Umriss (gleiche Ecken in gleicher Reihenfolge, je bis AUFMASS_TOL_CM)? */
export function gleicherUmriss(a: readonly Punkt[], b: readonly Punkt[]): boolean {
  return a.length === b.length && a.every((p, i) => abstand(p, b[i]!) <= AUFMASS_TOL_CM);
}

/**
 * Fläche mit Aufmaß: Der gemessene Umriss ersetzt den abgeleiteten; Brutto, Netto, Rahmen und Form
 * rechnen damit. Öffnungen aus dem Grundriss und die Abbildung Grundriss ↔ Fläche rücken um den
 * `versatz` mit (Aussparungen des Nutzers sind schon in diesen Koordinaten gespeichert). Ohne
 * gültiges Aufmaß bleibt die Fläche, wie sie ist.
 */
export function mitAufmass<T extends Flaeche>(f: T, roh: AufmassData | null | undefined): T {
  const a = gueltigesAufmass(roh);
  if (!a) return f;
  const v = a.versatz;
  const schiebe = (p: Punkt): Punkt => ({ x: p.x + v.x, y: p.y + v.y });
  const aussparungen = f.aussparungen.map((x) => (x.quelle === "nutzer" ? x : { ...x, punkte: rundePunkte(x.punkte.map(schiebe)) }));
  const aus = {
    ...f,
    ...gemeinsam(f.key, f.name, rundePunkte(a.punkte), aussparungen, { aufbauId: f.aufbauId }),
    aufmass: {
      daten: roh as AufmassData,
      grundriss: rundePunkte(f.punkte.map(schiebe)),
      grundrissFlaeche_m2: f.flaeche_m2,
      veraltet: !gleicherUmriss(a.grundlage, f.punkte),
      versatz: v,
    },
  } as T;
  if (aus.art === "wand") {
    aus.bodenY_cm = runde(aus.bodenY_cm + v.y);
    aus.oberkante = aus.oberkante.map((p) => ({ ...p, x_cm: runde(p.x_cm + v.x) }));
  } else {
    aus.abbildung = { ...aus.abbildung, dx: aus.abbildung.dx + v.x, dy: aus.abbildung.dy + v.y };
  }
  return aus;
}

/** Unterkante (größtes y) und deren Breite eines Wandumrisses in Flächenkoordinaten. */
function wandUnten(p: readonly Punkt[]): { y: number; von: number; bis: number } | null {
  if (p.length < 3) return null;
  const y = Math.max(...p.map((q) => q.y));
  const unten = p.filter((q) => q.y >= y - AUFMASS_TOL_CM);
  return { y, von: Math.min(...unten.map((q) => q.x)), bis: Math.max(...unten.map((q) => q.x)) };
}

/**
 * Aufmaß einer Wand an die jetzige Wand anpassen: Hat sich die Länge der Kante geändert (Grundriss
 * oder gemessener Boden), wird das Aufmaß waagrecht auf die neue Länge gestreckt; ändert sich die
 * Höhe des Wandumrisses, bleiben die gemessenen Höhen über dem Boden erhalten (das Aufmaß rückt mit
 * dem Boden der Ansicht). `grundlage` wird genauso umgerechnet; weicht sie danach noch ab (etwa eine
 * andere Deckenform), meldet die Fläche „veraltet“. Ohne Änderung: unverändert.
 */
export function wandAufmassAngepasst(roh: AufmassData | null | undefined, w: Pick<WandFlaeche, "punkte" | "laenge_cm" | "bodenY_cm">): AufmassData | null | undefined {
  const a = gueltigesAufmass(roh);
  const alt = a ? wandUnten(a.grundlage) : null;
  if (!a || !alt) return roh;
  const lAlt = alt.bis - alt.von;
  const dy = w.bodenY_cm - alt.y;
  if (!(lAlt > EPS) || (Math.abs(w.laenge_cm - lAlt) <= 0.01 && Math.abs(dy) <= 0.01)) return roh;
  const s = w.laenge_cm / lAlt;
  const v = a.versatz;
  const neu = (p: Punkt, mitVersatz: boolean): Punkt => {
    const ox = mitVersatz ? v.x : 0;
    return { x: runde((p.x - ox - alt.von) * s + ox), y: runde(p.y + dy) };
  };
  return { ...(roh as AufmassData), punkte: a.punkte.map((p) => neu(p, true)), grundlage: a.grundlage.map((p) => neu(p, false)) };
}

// ---------------------------------------------------------------- Decke

/** Integral der Höhe über ein Vieleck, auf dem die Höhe linear ist (Dreiecksfächer, Vorzeichen gleichen sich aus). */
function hoehenIntegral(p: readonly Punkt[], h: readonly number[]): number {
  let s = 0;
  for (let i = 1; i + 1 < p.length; i++) {
    const a = p[0]!;
    const b = p[i]!;
    const c = p[i + 1]!;
    const f = ((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
    s += (f * (h[0]! + h[i]! + h[i + 1]!)) / 3;
  }
  return Math.abs(s);
}

interface DeckenStueck {
  abschnitt: ProfilAbschnitt;
  /** Umriss im Grundriss. */
  grundriss: Punkt[];
  /** Kleinster und größter Abstand von der Bezugslinie. */
  tMin: number;
  tMax: number;
}

function deckenStuecke(punkte: readonly Punkt[], decke: Decke): DeckenStueck[] {
  const lage = decke.lage;
  if (!lage) {
    const g = punkte.map((p) => ({ x: p.x, y: p.y }));
    return flaeche(g) > EPS ? [{ abschnitt: decke.abschnitte[0]!, grundriss: g, tMin: 0, tMax: 0 }] : [];
  }
  const c0 = lage.a.x * lage.n.x + lage.a.y * lage.n.y;
  const entlang = (p: Punkt): number => p.x * lage.u.x + p.y * lage.u.y;
  const out: DeckenStueck[] = [];
  for (const ab of decke.abschnitte) {
    const teile = teileInStreifen(punkte, lage.n, ab.von_cm + c0, ab.bis_cm + c0);
    teile.sort((a, b) => Math.min(...a.map(entlang)) - Math.min(...b.map(entlang)));
    for (const g of teile) {
      const ts = g.map((p) => decke.abstandVon(p));
      out.push({ abschnitt: ab, grundriss: g, tMin: Math.min(...ts), tMax: Math.max(...ts) });
    }
  }
  return out;
}

/** Achsen der Deckenfläche: Grundriss um höchstens 45° gedreht, sodass die Bezugslinie achsparallel liegt. */
function deckenAchsen(lage: ProfilLage | null): { ex: Punkt; ey: Punkt } {
  if (!lage) return { ex: { x: 1, y: 0 }, ey: { x: 0, y: 1 } };
  const alpha = Math.atan2(lage.u.y, lage.u.x);
  const phi = alpha - Math.round(alpha / (Math.PI / 2)) * (Math.PI / 2);
  const c = Math.abs(phi) < 1e-12 ? 1 : Math.cos(phi);
  const s = Math.abs(phi) < 1e-12 ? 0 : Math.sin(phi);
  return { ex: { x: c, y: s }, ey: { x: -s, y: c } };
}

// ---------------------------------------------------------------- Wand

/** Öffnung als Vieleck in Wandkoordinaten, begrenzt auf Wandlänge und Oberkante. */
function oeffnungsVieleck(
  o: OeffnungEingang,
  laenge: number,
  bodenY: number,
  xVonEnde: boolean,
  knickX: readonly number[],
  hoeheBeiX: (x: number) => number,
): Punkt[] {
  const breite = Math.max(0, o.breite_cm);
  let x0 = xVonEnde ? laenge - o.abstand_cm - breite : o.abstand_cm;
  let x1 = x0 + breite;
  x0 = Math.max(0, x0);
  x1 = Math.min(laenge, x1);
  if (!(x1 - x0 > EPS)) return [];
  const unten = o.art === "tuer" ? 0 : Math.max(0, o.bruestung_cm ?? 0);
  const oben = unten + Math.max(0, o.hoehe_cm);
  if (!(oben - unten > EPS)) return [];
  // Oberkante der Aussparung: Öffnungshöhe, aber höchstens die Decke und mindestens die Unterkante.
  const g = (x: number): number => Math.max(unten, Math.min(oben, hoeheBeiX(x)));
  const xs = [x0, x1, ...knickX.filter((x) => x > x0 + EPS && x < x1 - EPS)].sort((a, b) => a - b);
  // Stellen, an denen die Decke die Ober- oder Unterkante der Öffnung kreuzt.
  const mitKreuzung: number[] = [];
  for (let i = 0; i < xs.length; i++) {
    mitKreuzung.push(xs[i]!);
    const a = xs[i]!;
    const b = xs[i + 1];
    if (b === undefined) continue;
    const ha = hoeheBeiX(a);
    const hb = hoeheBeiX(b);
    const kreuz: number[] = [];
    for (const grenze of [oben, unten]) {
      if ((ha - grenze) * (hb - grenze) < 0) kreuz.push(a + ((b - a) * (grenze - ha)) / (hb - ha));
    }
    mitKreuzung.push(...kreuz.sort((u, v) => u - v));
  }
  const pts: Punkt[] = [
    { x: x0, y: bodenY - unten },
    { x: x1, y: bodenY - unten },
  ];
  for (let i = mitKreuzung.length - 1; i >= 0; i--) {
    const x = mitKreuzung[i]!;
    pts.push({ x, y: bodenY - g(x) });
  }
  const sauber = bereinige(pts);
  return sauber.length >= 3 && flaeche(sauber) > EPS ? rundePunkte(sauber) : [];
}

// ---------------------------------------------------------------- Kernfunktion

/**
 * Leitet alle Flächen eines Raums ab.
 *
 * Voraussetzung: einfaches Vieleck (keine Selbstüberschneidung, keine Löcher) mit
 * mindestens 3 Punkten. Nicht-konvexe Räume (L-, U-Form) sind erlaubt; Grenzen der
 * Teilung an den Knicklinien siehe `teileAnGerade` in poly.ts.
 * Bei weniger als 3 Punkten kommt ein leeres Ergebnis (Flächen 0, keine Wände/Decken).
 */
export function raumFlaechen(eingang: RaumEingang): RaumFlaechen {
  const roh = raumFlaechenGrundriss(eingang);
  const boden = roh.boden;
  const n = eingang.punkte.length;
  const aufmass = boden.aufmass ? gueltigesAufmass((eingang.flaechen ?? []).find((f) => f.flaecheKey === "boden")?.aufmass) : null;
  const zuordnung = aufmass ? bodenKanten(aufmass, n, boden.aufmass?.grundriss) : null;
  if (!aufmass || !zuordnung) return roh;
  // Gemessener Boden als Raumumriss (Regel siehe Dateikopf).
  const umriss = boden.punkte.map((p) => flaecheZuPlan(boden.abbildung, p));
  const kanten = gemesseneKanten(eingang.kanten ?? [], zuordnung, umriss);
  const innen = raumFlaechenGrundriss({ ...eingang, punkte: umriss, kanten, flaechen: (eingang.flaechen ?? []).filter((f) => f.flaecheKey !== "boden") });
  // Namen wie im Grundriss: "Wand <Raumkante + 1>"; geteilte Raumkanten mit " · Teil n".
  const stueckZahl = new Map<number, number>();
  for (const k of zuordnung) stueckZahl.set(k, (stueckZahl.get(k) ?? 0) + 1);
  const teil = new Map<number, number>();
  const waende = innen.waende.map((w) => {
    const k = zuordnung[w.kante]!;
    const nr = (teil.get(k) ?? 0) + 1;
    teil.set(k, nr);
    const grundname = eingang.kanten?.[k]?.wandName?.trim() || `Wand ${k + 1}`;
    const name = (stueckZahl.get(k) ?? 1) > 1 ? `${grundname} · Teil ${nr}` : grundname;
    return { ...w, grundrissKante: k, name };
  });
  return {
    ...innen,
    umriss: rundePunkte(umriss),
    bodenGemessen: true,
    boden,
    waende,
    alle: [boden, ...waende, ...innen.decken],
    kennwerte: { ...innen.kennwerte, bodenflaeche_m2: boden.flaeche_m2 },
  };
}

/**
 * Zuordnung Kante des Aufmaßes → Raumkante des Grundrisses (`AufmassData.kanten`); null, wenn
 * keine brauchbare vorliegt. Ohne (gültige) Liste: bei gleicher Eckenzahl Kante j ↔ Kante j, sonst
 * nach der Lage – jede Kante des Aufmaßes gehört zu der Raumkante, der ihre Mitte am nächsten liegt
 * (`grundriss`: Umriss aus dem Grundriss in den Koordinaten des Aufmaßes, Ecke i ↔ Raumecke i).
 */
export function bodenKanten(a: Pick<AufmassData, "punkte" | "kanten">, n: number, grundriss?: readonly Punkt[]): number[] | null {
  const m = a.punkte.length;
  if (n < 3 || m < 3) return null;
  const k = a.kanten;
  if (Array.isArray(k) && k.length === m && k.every((x) => Number.isInteger(x) && x >= 0 && x < n)) return [...k];
  if (m === n) return Array.from({ length: n }, (_, i) => i);
  if (!grundriss || grundriss.length !== n) return null;
  return a.punkte.map((p, j) => {
    const q = a.punkte[(j + 1) % m]!;
    const mitte = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    let best = 0;
    let dist = Infinity;
    for (let i = 0; i < n; i++) {
      const d = abstandZuStrecke(mitte, grundriss[i]!, grundriss[(i + 1) % n]!);
      if (d < dist) {
        dist = d;
        best = i;
      }
    }
    return best;
  });
}

function abstandZuStrecke(p: Punkt, a: Punkt, b: Punkt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/**
 * Kanten-Eingang für den gemessenen Umriss: Jede Kante übernimmt Wand und eigene Höhe ihrer
 * Raumkante; Öffnungen kommen auf das Stück, in dem ihr Abstand vom Anfang der Raumkante liegt
 * (gezählt über die gemessenen Längen der Stücke in Laufrichtung).
 */
function gemesseneKanten(alt: readonly (KanteEingang | null | undefined)[], zuordnung: readonly number[], umriss: readonly Punkt[]): (KanteEingang | null)[] {
  const m = zuordnung.length;
  const aus: (KanteEingang | null)[] = zuordnung.map((k) => {
    const e = alt[k];
    if (!e) return null;
    const kopie: KanteEingang = { ...e };
    delete kopie.oeffnungen;
    return kopie;
  });
  const laenge = (j: number): number => abstand(umriss[j]!, umriss[(j + 1) % m]!);
  for (let k = 0; k < alt.length; k++) {
    const oeffnungen = alt[k]?.oeffnungen ?? [];
    if (oeffnungen.length === 0) continue;
    // Stücke der Raumkante k in Laufrichtung: Beginn dort, wo die Vorgängerkante zu einer anderen Raumkante gehört.
    const start = zuordnung.findIndex((x, j) => x === k && zuordnung[(j - 1 + m) % m] !== k);
    const stuecke: number[] = [];
    if (start >= 0) for (let j = start; zuordnung[j % m] === k && stuecke.length < m; j++) stuecke.push(j % m);
    else {
      const j = zuordnung.indexOf(k);
      if (j >= 0) stuecke.push(j);
    }
    if (stuecke.length === 0) continue;
    for (const o of oeffnungen) {
      let rest = o.abstand_cm;
      let ziel = stuecke[stuecke.length - 1]!;
      for (const j of stuecke) {
        if (rest < laenge(j) || j === ziel) {
          ziel = j;
          break;
        }
        rest -= laenge(j);
      }
      const e = aus[ziel];
      if (!e) continue;
      e.oeffnungen = [...(e.oeffnungen ?? []), { ...o, abstand_cm: Math.max(0, rest) }];
    }
  }
  return aus;
}

/** Flächen eines Raums aus dem Umriss `eingang.punkte` (ohne Rücksicht auf einen gemessenen Boden). */
function raumFlaechenGrundriss(eingang: RaumEingang): RaumFlaechen {
  const punkte = eingang.punkte.map((p) => ({ x: p.x, y: p.y }));
  const n = punkte.length >= 3 ? punkte.length : 0;
  const decke = deckeVon(eingang);
  const gespeichert = new Map<string, Pick<FlaecheData, "flaecheKey" | "aufbauId" | "aussparungen"> & Partial<Pick<FlaecheData, "aufmass">>>();
  for (const f of eingang.flaechen ?? []) gespeichert.set(f.flaecheKey, f);

  // ---- Boden
  const rb = rahmen(punkte);
  const bodenAbb: PlanAbbildung = { xx: 1, xy: 0, yx: 0, yy: 1, dx: -rb.minX, dy: -rb.minY };
  const bodenAbgeleitet: BodenFlaeche = {
    ...gemeinsam(
      "boden",
      "Boden",
      rundePunkte(punkte.map((p) => planZuFlaeche(bodenAbb, p))),
      nutzerAussparungen(gespeichert.get("boden")?.aussparungen),
      gespeichert.get("boden"),
    ),
    art: "boden",
    abbildung: bodenAbb,
  };
  const boden = mitAufmass(bodenAbgeleitet, gespeichert.get("boden")?.aufmass);

  // ---- Decken
  const stuecke = n > 0 ? deckenStuecke(punkte, decke) : [];
  const { ex, ey } = deckenAchsen(decke.lage);
  const querAchse: "x" | "y" = decke.lage && Math.abs(decke.lage.n.x * ex.x + decke.lage.n.y * ex.y) > 0.5 ? "x" : "y";
  const jeAbschnitt = new Map<string, number>();
  const deckenAbgeleitet: DeckenFlaeche[] = stuecke.map((st, nr) => {
    const ab = st.abschnitt;
    const k = ab.streckung;
    const kx = querAchse === "x" ? k : 1;
    const ky = querAchse === "y" ? k : 1;
    const roh = st.grundriss.map((p) => ({
      x: (p.x * ex.x + p.y * ex.y) * kx,
      y: (p.x * ey.x + p.y * ey.y) * ky,
    }));
    const r = rahmen(roh);
    const abbildung: PlanAbbildung = {
      xx: ex.x * kx,
      xy: ex.y * kx,
      yx: ey.x * ky,
      yy: ey.y * ky,
      dx: -r.minX,
      dy: -r.minY,
    };
    const zaehler = jeAbschnitt.get(ab.key) ?? 0;
    jeAbschnitt.set(ab.key, zaehler + 1);
    const key = zaehler === 0 ? `decke:${ab.key}` : `decke:${ab.key}:${zaehler}`;
    const name = stuecke.length === 1 ? "Decke" : `Decke ${nr + 1}`;
    const hoehen = st.grundriss.map((p) => decke.hoeheAn(p));
    const hA = decke.hoeheBei(st.tMin);
    const hB = decke.hoeheBei(st.tMax);
    // Richtung wachsender Abstände in Flächenkoordinaten entlang der Querachse.
    const quer = decke.lage
      ? querAchse === "x"
        ? decke.lage.n.x * ex.x + decke.lage.n.y * ex.y
        : decke.lage.n.x * ey.x + decke.lage.n.y * ey.y
      : 0;
    let tiefSeite: DeckenFlaeche["tiefSeite"] = null;
    if (Math.abs(ab.steigung) > 1e-9 && quer !== 0) {
      // Höhe wächst in Richtung positiver Achse, wenn Steigung und Achsrichtung gleiches Vorzeichen haben.
      const waechstPositiv = ab.steigung * quer > 0;
      tiefSeite = querAchse === "x" ? (waechstPositiv ? "links" : "rechts") : waechstPositiv ? "oben" : "unten";
    }
    return {
      ...gemeinsam(
        key,
        name,
        rundePunkte(roh.map((p) => ({ x: p.x - r.minX, y: p.y - r.minY }))),
        nutzerAussparungen(gespeichert.get(key)?.aussparungen),
        gespeichert.get(key),
      ),
      art: "decke" as const,
      abschnitt: ab.key,
      neigung_grad: ab.neigung_grad,
      schraegeLaenge_cm: runde((st.tMax - st.tMin) * k),
      hoeheMin_cm: runde(Math.min(hA, hB)),
      hoeheMax_cm: runde(Math.max(hA, hB)),
      streckung: k,
      querAchse,
      tiefSeite,
      abbildung,
      grundriss: rundePunkte(st.grundriss),
      grundflaeche_m2: flaeche(st.grundriss) * M2,
      volumen_m3: hoehenIntegral(st.grundriss, hoehen) * M3,
    };
  });

  const decken = deckenAbgeleitet.map((d) => mitAufmass(d, gespeichert.get(d.key)?.aufmass));

  // ---- Wände
  const uhrzeiger = flaecheSigniert(punkte) >= 0;
  const grenzen = decke.abschnitte.map((a) => a.von_cm).filter((v) => Number.isFinite(v));
  const jeWand = new Map<string, number>();
  const waende: WandFlaeche[] = [];
  for (let i = 0; i < n; i++) {
    const a = punkte[i]!;
    const b = punkte[(i + 1) % n]!;
    const laenge = abstand(a, b);
    const kante = eingang.kanten?.[i] ?? null;
    const tA = decke.abstandVon(a);
    const tB = decke.abstandVon(b);
    // Stellen entlang der Kante (ab Anfangspunkt), an denen sich die Steigung der Oberkante ändert.
    const ds: number[] = [0, laenge];
    for (const g of grenzen) {
      if ((tA - g) * (tB - g) < 0) ds.push((laenge * (g - tA)) / (tB - tA));
    }
    ds.sort((u, v) => u - v);
    const deckeBeiD = (d: number): number => decke.hoeheBei(laenge > EPS ? tA + ((tB - tA) * d) / laenge : tA);
    // Eigene Wandhöhe hat Vorrang vor der Decke (Regel siehe Dateikopf).
    const eigenRoh = kante?.eigeneHoehe_cm;
    const eigen = typeof eigenRoh === "number" && Number.isFinite(eigenRoh) && eigenRoh > 0 ? eigenRoh : null;
    const hoeheBeiD = eigen != null ? (): number => eigen : deckeBeiD;
    const deckenHoehen = ds.map(deckeBeiD);
    const xVonD = (d: number): number => (uhrzeiger ? d : laenge - d);
    const dVonX = (x: number): number => (uhrzeiger ? x : laenge - x);
    const hoeheBeiX = (x: number): number => hoeheBeiD(dVonX(x));
    let verlauf = (eigen != null ? [0, laenge] : ds).map((d) => ({ x: xVonD(d), h: hoeheBeiD(d) })).sort((u, v) => u.x - v.x);
    // Punkte ohne Knick entfernen.
    verlauf = verlauf.filter((p, j) => {
      const v = verlauf[j - 1];
      const w = verlauf[j + 1];
      if (!v || !w) return true;
      if (p.x - v.x <= EPS) return false;
      const erwartet = v.h + ((w.h - v.h) * (p.x - v.x)) / (w.x - v.x);
      return Math.abs(erwartet - p.h) > EPS;
    });
    const bodenY = Math.max(...verlauf.map((p) => p.h), 0);
    const umriss: Punkt[] = [
      { x: 0, y: bodenY },
      { x: laenge, y: bodenY },
    ];
    for (let j = verlauf.length - 1; j >= 0; j--) umriss.push({ x: verlauf[j]!.x, y: bodenY - verlauf[j]!.h });
    const wandPunkte = rundePunkte(bereinige(umriss));

    const wandId = kante?.wandId ?? null;
    const basis = wandId ? `wand:${wandId}` : `wand:k${i}`;
    const zaehler = jeWand.get(basis) ?? 0;
    jeWand.set(basis, zaehler + 1);
    const key = zaehler === 0 ? basis : `${basis}:${zaehler}`;
    const name = kante?.wandName?.trim() ? kante.wandName.trim() : `Wand ${i + 1}`;

    const knickX = verlauf.map((p) => p.x);
    const aussparungen: Aussparung[] = [];
    for (const o of kante?.oeffnungen ?? []) {
      const pts = oeffnungsVieleck(o, laenge, bodenY, !uhrzeiger, knickX, hoeheBeiX);
      if (pts.length < 3) continue;
      aussparungen.push({
        id: o.id,
        name: o.name?.trim() ? o.name.trim() : o.art === "tuer" ? "Tür" : "Fenster",
        quelle: "oeffnung",
        oeffnungArt: o.art,
        punkte: pts,
        flaeche_m2: flaeche(pts) * M2,
      });
    }
    aussparungen.push(...nutzerAussparungen(gespeichert.get(key)?.aussparungen));

    const hA = hoeheBeiD(0);
    const hB = hoeheBeiD(laenge);
    const wandAbgeleitet: WandFlaeche = {
      ...gemeinsam(key, name, wandPunkte, aussparungen, gespeichert.get(key)),
      art: "wand",
      kante: i,
      grundrissKante: i,
      kanteVon: { x: runde(a.x), y: runde(a.y) },
      kanteBis: { x: runde(b.x), y: runde(b.y) },
      wandId,
      laenge_cm: runde(laenge),
      eigeneHoehe_cm: eigen,
      deckenhoeheMin_cm: runde(Math.min(...deckenHoehen)),
      deckenhoeheMax_cm: runde(Math.max(...deckenHoehen)),
      hoeheA_cm: runde(hA),
      hoeheB_cm: runde(hB),
      hoeheLinks_cm: runde(uhrzeiger ? hA : hB),
      hoeheRechts_cm: runde(uhrzeiger ? hB : hA),
      xVonKantenEnde: !uhrzeiger,
      bodenY_cm: runde(bodenY),
      oberkante: verlauf.map((p) => ({ x_cm: runde(p.x), hoehe_cm: runde(p.h) })),
    };
    waende.push(mitAufmass(wandAbgeleitet, wandAufmassAngepasst(gespeichert.get(key)?.aufmass, wandAbgeleitet)));
  }

  // ---- Kennwerte
  const eckhoehen = punkte.map((p) => runde(decke.hoeheAn(p)));
  const alleHoehen = [...eckhoehen, ...decken.flatMap((d) => [d.hoeheMin_cm, d.hoeheMax_cm])];
  const kennwerte: RaumKennwerte = {
    bodenflaeche_m2: boden.flaeche_m2,
    umfang_cm: runde(n > 0 ? umfang(punkte) : 0),
    eckhoehen_cm: eckhoehen,
    hoeheMin_cm: alleHoehen.length > 0 ? Math.min(...alleHoehen) : 0,
    hoeheMax_cm: alleHoehen.length > 0 ? Math.max(...alleHoehen) : 0,
    volumen_m3: decken.reduce((s, d) => s + d.volumen_m3, 0),
    wandflaeche_m2: waende.reduce((s, w) => s + w.flaeche_m2, 0),
    wandflaecheNetto_m2: waende.reduce((s, w) => s + w.flaecheNetto_m2, 0),
    deckenflaeche_m2: decken.reduce((s, d) => s + d.flaeche_m2, 0),
    decken: decken.map((d) => ({
      key: d.key,
      name: d.name,
      neigung_grad: d.neigung_grad,
      schraegeLaenge_cm: d.schraegeLaenge_cm,
      flaeche_m2: d.flaeche_m2,
    })),
  };

  return { umriss: rundePunkte(punkte), bodenGemessen: false, boden, waende, decken, alle: [boden, ...waende, ...decken], kennwerte };
}

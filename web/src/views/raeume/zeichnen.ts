/**
 * Aussparungen in der Flächenansicht zeichnen und bearbeiten: Zustand (Signale) und Bedienlogik
 * ohne JSX. Vorschau und Ziehen leben nur lokal; gespeichert wird beim Schließen des Vielecks bzw.
 * beim Loslassen, immer über `setzeAussparungen` (daten.ts, mit Verlauf).
 *
 * Der gemessene Umriss (Aufmaß) wird hier wie eine Aussparung mit der Kennung `UMRISS` bearbeitet
 * (Ecken ziehen, einfügen, löschen, feste Maße, Diagonalen); gespeichert wird er über `setzeAufmass`.
 *
 * Wiederverwendet aus dem Zeichenkern des Grundrisses: Fang (`fange`), Maßeingabe beim Zeichnen
 * (grundriss/eingabe.ts), automatische Bedingungen, Löser planegcs (über shared/raum/skizze.ts;
 * geladen wird derselbe Löser wie im Grundriss) und der Verlauf.
 */
import { computed, effect, signal } from "@preact/signals";
import { newId } from "../../../../shared/id.ts";
import {
  eckeEinfuegen,
  eckeLoeschen,
  formFehler,
  massZuDiagonale,
  massZuEcke,
  massZuKante,
  mitMass,
  mitRichtung,
  ohneBedingung,
  ohneMass,
  type FlaechenRahmen,
} from "../../../../shared/raum/aussparung.ts";
import type { AussparungBedingung, AussparungData, AussparungMass, FlaechenRand, LinienBezug } from "../../../../shared/raum/model.ts";
import { bereinigeBedingungen, brauchtLoeser, fangKontextFlaeche, loeseAussparung, setzeMass } from "../../../../shared/raum/skizze.ts";
import { fange, fangeRaster, type FangErgebnis, type FangOptionen } from "../../../../shared/sketch/snap.ts";
import type { Solver } from "../../../../shared/sketch/solver.ts";
import type { FlaecheInfo } from "../../modell/raumdaten.ts";
import { zeichnen } from "../../state.ts";
import { toast } from "../../ui/index.ts";
import { geladenerSolver, ladeSolver } from "../grundriss/daten.ts";
import { eingabeLeer, eingabeTaste, eingabeWerte, LEERE_EINGABE, type MassEingabe } from "../grundriss/eingabe.ts";
import { aufmassVon, aussparungRueckgaengig, aussparungWiederholen, flaeche, hilfslinienVon, nutzerAussparungen, raum, richtungModus, schicht, setzeAufmass, setzeAussparungen, setzeFlaechenform, setzeHilfslinien, startpunktModus } from "./daten.ts";
import { erzeugeAnsicht, tipptInFeld, zeigeAlles } from "../grundriss/Zeichenflaeche.tsx";
import { aufmassBasis, aufmassMitForm, aufmassGrundlageNeu, bezugAusFang, HL, istHilfslinie, kanteZwischen, linieAlsForm, linieMitEnden, linieMitLaenge, linienNachEckenAenderung, massStreckeFlaeche, versatzDurch, wurzelBezug, type EckenAenderung, naechsterRand, neuesAufmass, stelleBei, UMRISS, umrissAlsForm, wandFolgen } from "./logik.ts";
import { freierName, neueAussparung, schliesseVieleck, setzeZeichenPunkt, zeichenZiel, type ZeichenSchritt, type ZeichenZiel } from "./zeichenlogik.ts";
import { einheitFuer } from "../../ui/einheit.ts";

type Pkt = { x: number; y: number };
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

// ---------------------------------------------------------------- Werkzeuge (wie im Grundriss)

export type FlaechenWerkzeug = "auswahl" | "aussparung" | "hilfslinie" | "mass";

/** Werkzeuge von „Fläche bearbeiten“; Tasten und Bedienung wie im Grundriss (V, H, D, Esc). */
export const FLAECHEN_WERKZEUGE: readonly { id: FlaechenWerkzeug; name: string; taste: string; hinweis: string }[] = [
  {
    id: "auswahl",
    name: "Auswahl",
    taste: "V",
    hinweis: "Klick wählt Umriss, Aussparung oder Hilfslinie. Umschalt wählt mehrere. Ecken ziehen, in der Form ziehen verschiebt sie, der kleine Punkt in der Kantenmitte fügt eine Ecke ein. Maßlinie anklicken: Wert ändern, ziehen verschiebt sie. Entf löscht das Gewählte.",
  },
  {
    id: "aussparung",
    name: "Aussparung",
    taste: "A",
    hinweis: "Klick setzt Ecken. Zahl + Enter setzt die Länge, Tab wechselt zum Winkel, Rücktaste nimmt die letzte Ecke zurück. Klick auf die erste Ecke, Doppelklick oder Enter schließt.",
  },
  { id: "hilfslinie", name: "Hilfslinie", taste: "H", hinweis: "Wie Aussparung, aber offen: Linien zum Messen und Fangen, die nicht abgezogen werden. Doppelklick, Enter oder Esc beendet." },
  {
    id: "mass",
    name: "Maß",
    taste: "D",
    hinweis: "Kante anklicken und Maßlinie absetzen: Länge. Zwei Ecken derselben Form: Diagonale (Nachbarecken: Kante). Ecke einer Aussparung, dann Flächenrand: Abstand. Rechts den Wert eintippen.",
  },
];

export const werkzeug = signal<FlaechenWerkzeug>("auswahl");
/** true = Klicks in die Fläche setzen Punkte (Aussparung oder Hilfslinie). */
export const zeichenModus = computed<boolean>(() => werkzeug.value === "aussparung" || werkzeug.value === "hilfslinie");
/** Was gezeichnet wird: eine Aussparung (Vieleck) oder Hilfslinien (Kette offener Strecken). */
export const zeichenArt = computed<"aussparung" | "linie">(() => (werkzeug.value === "hilfslinie" ? "linie" : "aussparung"));
/** Maß-Werkzeug: erste angeklickte Ecke. */
export const massAnfang = signal<{ id: string; ecke: number; kante?: undefined } | { id: string; kante: number; ecke?: undefined } | null>(null);
/** Gewähltes Maß (Maßlinie angeklickt): Entf löscht es. Gehört zur gewählten Form. */
export const gewaehltesMass = signal<string | null>(null);
/** Während die Maßlinie gezogen wird: ihr vorläufiger Versatz. */
export const ziehVersatz = signal<{ massId: string; versatz_cm: number } | null>(null);
/** Zoom und Ausschnitt der Flächenzeichnung (dieselbe Zeichenfläche wie im Grundriss). */
export const ansicht = erzeugeAnsicht();

/** `n` Bildschirmpixel in Flächen-cm (beim jetzigen Zoom). */
export function px(n: number): number {
  return n / ansicht.zoom.value;
}

// ---------------------------------------------------------------- Zustand

/** Schon gesetzte Ecken der neuen Aussparung. */
export const offen = signal<Pkt[]>([]);
/** Je Punkt in `offen`: die Ecke, an der er eingerastet ist (für Hilfslinien, die ihr folgen); sonst null. */
const offenBezug = signal<(LinienBezug | null)[]>([]);
/** Letzte Lage des Zeigers in Flächenkoordinaten; `alt` = Fang ausgesetzt. */
export const zeiger = signal<{ modell: Pkt; alt: boolean } | null>(null);
/** Getippte Länge / getippter Winkel der nächsten Kante. */
export const eingabe = signal<MassEingabe>(LEERE_EINGABE);
/** Gewählte Aussparung (id) und darin gewählte Ecke. */
export const gewaehlt = signal<string | null>(null);
/**
 * Weitere gewählte Formen (Umschalt+Klick, wie im Grundriss): Aussparungen und Hilfslinien, die
 * zusammen mit `gewaehlt` verschoben und gelöscht werden. Der Umriss gehört nie dazu.
 */
export const mitGewaehlt = signal<string[]>([]);
/** Alle gewählten Formen (die erste ist `gewaehlt`). */
export const auswahlIds = computed<string[]>(() => (gewaehlt.value ? [gewaehlt.value, ...mitGewaehlt.value] : []));
/** Während mehrere Formen gezogen werden: ihre Verschiebung (für die Anzeige). */
export const ziehGruppe = signal<{ ids: string[]; dx: number; dy: number } | null>(null);
export const gewaehlteEcke = signal<number | null>(null);
/** Vorläufige Form während des Ziehens; null = es wird nicht gezogen. */
export const ziehForm = signal<{ id: string; punkte: Pkt[] } | null>(null);
/** Fang beim Ziehen einer Ecke (für die Anzeige). */
export const ziehFang = signal<FangErgebnis | null>(null);
/** Beim Ziehen einer gerade eingefügten Ecke: wo sie eingefügt wurde (die Anzeige der Hilfslinien rückt die Bezüge mit). */
export const ziehEcken = signal<EckenAenderung | null>(null);
/** Warum die letzte Ziehbewegung nicht ging; null = alles in Ordnung. */
export const ziehMeldung = signal<string | null>(null);
/** Zählt abgelehnte Eingaben; die Felder rechts bauen sich dann neu auf, damit wieder der gültige Wert dasteht. */
export const abgelehnt = signal(0);

export function rahmenVon(f: FlaecheInfo): FlaechenRahmen {
  return { breite_cm: f.detail.breite_cm, hoehe_cm: f.detail.hoehe_cm };
}

/** Fangradius in cm: 10 Pixel wie im Grundriss. */
export function fangRadius(): number {
  return px(10);
}

function fangOptionen(alt: boolean): FangOptionen {
  const e = zeichnen.peek();
  return { aktiv: !alt, raster_cm: e.raster_cm, radius_cm: fangRadius(), winkelSchritt_grad: e.winkelfang_grad };
}

/** „Alles zeigen“: die ganze Fläche (mit Vergleichsumriss) in den Ausschnitt. */
export function allesZeigen(): void {
  const f = flaeche.peek();
  if (!f) return;
  const punkte = [{ x: 0, y: 0 }, { x: f.detail.breite_cm, y: f.detail.hoehe_cm }, ...f.polygon, ...(f.detail.aufmass?.grundriss ?? [])];
  const xs = punkte.map((p) => p.x);
  const ys = punkte.map((p) => p.y);
  // Unten Platz für die Maßzahl der Breite.
  zeigeAlles(ansicht, { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) + Math.max(f.detail.breite_cm, f.detail.hoehe_cm) * 0.06 });
}

/** Ansicht der Fläche selbst (nicht eines Verlegeplans). */
export const flaechenEbene = computed<boolean>(() => flaeche.value != null && schicht.value == null);

/**
 * Modus „Fläche bearbeiten“: Umriss und Aussparungen in einem. Der Umriss ist greifbar (das Aufmaß
 * entsteht bei der ersten Änderung), Aussparungen lassen sich wählen und ändern, ein Klick auf eine
 * freie Stelle beginnt eine neue Aussparung. Außerhalb des Modus wird nur angezeigt.
 */
export const bearbeiten = signal(false);

/** Bearbeitbar ist die Fläche selbst im Modus „Fläche bearbeiten“. */
export const bearbeitbar = computed<boolean>(() => flaechenEbene.value && bearbeiten.value);

export function schalteBearbeiten(an: boolean): void {
  if (!an) {
    beendeKette();
    werkzeug.value = "auswahl";
    massAnfang.value = null;
    gewaehlt.value = null;
    gewaehlteEcke.value = null;
    ziehMeldung.value = null;
  }
  bearbeiten.value = an;
}

/** Form mit der Kennung `id`: eine Aussparung des Nutzers oder (`UMRISS`) das Aufmaß. */
export function formVon(f: FlaecheInfo, id: string): AussparungData | null {
  if (id === UMRISS) return umrissAlsForm(aufmassBasis(f));
  if (istHilfslinie(id)) {
    const l = hilfslinienVon(f).find((x) => HL + x.id === id);
    return l ? linieAlsForm(l) : null;
  }
  return nutzerAussparungen(f).find((a) => a.id === id) ?? null;
}

/** Die gewählte Form (Aussparung oder Umriss) aus den gespeicherten Daten; null, wenn es sie nicht (mehr) gibt. */
export const gewaehlteAussparung = computed<AussparungData | null>(() => {
  const f = flaeche.value;
  const id = gewaehlt.value;
  if (!f || !id || !bearbeitbar.value) return null;
  return formVon(f, id);
});

/** Umriss aus dem Grundriss in den Koordinaten der Fläche (mit Aufmaß der Vergleichsumriss). */
export function grundrissUmriss(f: FlaecheInfo): Pkt[] {
  return f.detail.aufmass?.grundriss ?? f.polygon;
}

/** Formen, an denen gefangen wird: Aussparungen und Hilfslinien. */
function fangFormen(f: FlaecheInfo): { id: string; punkte: Pkt[] }[] {
  return [...f.aussparungenInfo.map((a) => ({ id: a.id, punkte: a.punkte })), ...hilfslinienVon(f).map((l) => ({ id: HL + l.id, punkte: [l.a, l.b] }))];
}

/** Wohin der nächste Punkt ginge (Vorschau und Klick). */
export const ziel = computed<ZeichenZiel | null>(() => {
  const f = flaeche.value;
  const z = zeiger.value;
  if (!zeichenModus.value || !f || !z) return null;
  void zeichnen.value;
  return zeichenZiel(
    { umriss: f.polygon, formen: fangFormen(f), offen: offen.value },
    z.modell,
    eingabe.value,
    fangOptionen(z.alt),
    einheitFuer("laenge").faktor,
  );
});

// Andere Fläche, anderer Raum oder Verlegeplan geöffnet: Zeichnen und Auswahl enden.
// (Über einen eigenen Schlüssel: Die Fläche selbst ist nach jedem Speichern ein neues Objekt.)
const ortKey = computed<string>(() => `${flaeche.value?.id ?? ""}|${schicht.value?.index ?? ""}`);
effect(() => {
  void ortKey.value;
  werkzeug.value = "auswahl";
  massAnfang.value = null;
  offen.value = [];
  offenBezug.value = [];
  eingabe.value = LEERE_EINGABE;
  gewaehlt.value = null;
  gewaehlteEcke.value = null;
  mitGewaehlt.value = [];
  ziehGruppe.value = null;
  ziehForm.value = null;
  ziehMeldung.value = null;
});

// ---------------------------------------------------------------- Löser

/** Der Löser des Grundrisses; null, wenn er sich nicht laden lässt. */
async function mitLoeser(): Promise<Solver | null> {
  const s = geladenerSolver();
  if (s) return s;
  try {
    return await ladeSolver();
  } catch {
    return null;
  }
}

function ablehnen(text: string): void {
  abgelehnt.value++;
  toast(text, 6000);
}

// ---------------------------------------------------------------- Zeichnen

/**
 * Werkzeug wechseln (wie `setzeWerkzeug` im Grundriss): beendet eine angefangene Kette, ein
 * Zeichenwerkzeug hebt die Auswahl auf und schaltet „Fläche bearbeiten“ ein.
 */
export function setzeWerkzeug(w: FlaechenWerkzeug): void {
  if (!flaechenEbene.peek()) return;
  beendeKette();
  massAnfang.value = null;
  if (w !== "auswahl") {
    bearbeiten.value = true;
    startpunktModus.value = false;
    richtungModus.value = false;
    if (werkzeug.peek() !== w) waehleAussparung(null);
    // Fokus vom Knopf nehmen: Enter und Leertaste sollen zeichnen, nicht den Knopf noch einmal auslösen.
    const aktiv = document.activeElement;
    if (aktiv instanceof HTMLElement && aktiv !== document.body) aktiv.blur();
    // Der Löser wird beim Schließen (überzählige Bedingungen) und für feste Maße gebraucht.
    void ladeSolver().catch(() => undefined);
  }
  werkzeug.value = w;
}

export function starteZeichnen(): void {
  setzeWerkzeug("aussparung");
}

export function starteLinie(): void {
  setzeWerkzeug("hilfslinie");
}

/** Zurück zur Auswahl (eine angefangene Kette entfällt). */
export function beendeZeichnen(): void {
  setzeWerkzeug("auswahl");
}

/** Angefangene Kette verwerfen; das Werkzeug bleibt. */
export function beendeKette(): void {
  offen.value = [];
  offenBezug.value = [];
  eingabe.value = LEERE_EINGABE;
}

/** Neue Hilfslinie; Enden, die an einer Ecke eingerastet sind, bleiben daran gebunden. Liefert die Kennung. */
function legeLinieAn(a: Pkt, b: Pkt, anA: LinienBezug | null = null, anB: LinienBezug | null = null): string | null {
  const f = flaeche.peek();
  if (!f || Math.hypot(b.x - a.x, b.y - a.y) < 0.1) return null;
  const id = newId();
  setzeHilfslinien(f, [...hilfslinienVon(f), linieMitEnden({ id, a, b }, a, b, { anA, anB })], "Hilfslinie zeichnen");
  return id;
}

/** Länge der gewählten Hilfslinie setzen (der zweite Punkt rückt auf der Linie). */
/** Letzte gesetzte Ecke der laufenden Zeichnung zurücknehmen (wie die Rücktaste). */
export function nimmLetzteEcke(): void {
  const punkte = offen.peek();
  if (punkte.length === 0) return;
  offen.value = punkte.slice(0, -1);
  offenBezug.value = offenBezug.peek().slice(0, punkte.length - 1);
}

/** Laufende Zeichnung abschließen wie mit Enter: Aussparung schließen, Hilfslinie beenden. */
export function schliesseOderBeende(): void {
  if (werkzeug.peek() === "aussparung") schliesseZeichnung();
  else beendeKette();
}

export function setzeLinienLaenge(wert_cm: number): void {
  const f = flaeche.peek();
  const id = gewaehlt.peek();
  const l = f && id ? hilfslinienVon(f).find((x) => HL + x.id === id) : undefined;
  if (!f || !l) return;
  setzeHilfslinien(f, hilfslinienVon(f).map((x) => (x.id === l.id ? linieMitLaenge(l, wert_cm) : x)), "Hilfslinie Länge");
}

async function legeAn(punkte: Pkt[]): Promise<void> {
  const f = flaeche.peek();
  if (!f) return;
  let a = neueAussparung(punkte, freierName(nutzerAussparungen(f).map((x) => x.name)), zeichnen.peek().autoBedingungen);
  beendeKette();
  if (a.bedingungen) a = bereinigeBedingungen(await mitLoeser(), a, rahmenVon(f));
  const jetzt = flaeche.peek();
  if (!jetzt || jetzt.id !== f.id) return;
  setzeAussparungen(jetzt, [...nutzerAussparungen(jetzt), a], "Aussparung zeichnen");
}

function uebernimm(s: ZeichenSchritt, bezug: LinienBezug | null = null): void {
  if (s.art === "weiter" && zeichenArt.peek() === "linie" && s.offen.length >= 2) {
    // Hilfslinien als Kette wie im Grundriss: das Ende ist der Anfang der nächsten (gemeinsamer Punkt).
    const b = s.offen[s.offen.length - 1]!;
    const anA = offenBezug.peek()[s.offen.length - 2] ?? null;
    const id = legeLinieAn(s.offen[s.offen.length - 2]!, b, anA, bezug);
    offen.value = [b];
    offenBezug.value = [bezug ?? (id ? { form: HL + id, ecke: 1 } : null)];
    eingabe.value = LEERE_EINGABE;
    return;
  }
  if (s.art === "weiter") {
    offenBezug.value = [...offenBezug.peek().slice(0, s.offen.length - 1), bezug];
    offen.value = s.offen;
    eingabe.value = LEERE_EINGABE;
  } else if (s.art === "fertig") void legeAn(s.punkte);
  else if (s.grund) toast(s.grund, 4000);
}

function setzePunkt(): void {
  const z = ziel.peek();
  if (!z) return;
  // Klick auf eine Ecke (Umriss, Aussparung, Hilfslinie): der Punkt rastet dort ein und bleibt gebunden.
  const bezug = !z.getippt && z.fang.art === "endpunkt" ? bezugAusFang(z.fang.punktId) : null;
  uebernimm(setzeZeichenPunkt(offen.peek(), z), bezug);
}

/** Vieleck mit den gesetzten Punkten schließen (Enter, Doppelklick, Knopf). */
export function schliesseZeichnung(): void {
  if (offen.peek().length < 3) {
    toast("Eine Aussparung braucht mindestens drei Ecken.");
    return;
  }
  uebernimm(schliesseVieleck(offen.peek()));
}

// ---------------------------------------------------------------- Auswahl und Bearbeiten

export function waehleAussparung(id: string | null, ecke: number | null = null): void {
  if (id && zeichenModus.peek()) beendeKette();
  if (id && flaechenEbene.peek()) bearbeiten.value = true;
  gewaehlt.value = id;
  gewaehlteEcke.value = id ? ecke : null;
  gewaehltesMass.value = null;
  mitGewaehlt.value = [];
}

function ersetze(a: AussparungData, name: string, neu: { anA?: LinienBezug | null; anB?: LinienBezug | null } = {}, ecken?: EckenAenderung): void {
  const f = flaeche.peek();
  if (!f) return;
  if (istHilfslinie(a.id)) {
    const [p, q] = a.punkte;
    if (a.punkte.length !== 2 || !p || !q) return;
    // Ein bewegtes Ende verliert seine Bindung; beim Ziehen an eine Ecke rastet es neu ein (`neu`).
    setzeHilfslinien(f, hilfslinienVon(f).map((x) => (HL + x.id === a.id ? linieMitEnden(x, p, q, neu) : x)), name.replace("Aussparung", "Hilfslinie"));
    return;
  }
  // Ecke eingefügt oder gelöscht: Hilfslinien bleiben an derselben Ecke (Nummern rücken).
  const linien = ecken ? linienNachEckenAenderung(hilfslinienVon(f), a.id, ecken) : undefined;
  if (a.id === UMRISS) {
    // Erste Änderung am Umriss legt das Aufmaß an (Ausgang: Umriss aus dem Grundriss); bei
    // Wänden ziehen Länge und Eckhöhen Boden und Nachbarwände mit (`wandFolgen`).
    const alt = aufmassBasis(f);
    const neu = aufmassMitForm(alt, a);
    const r = raum.peek();
    if (f.detail.art === "wand" && r) {
      const folgen = wandFolgen(r, f, alt, neu);
      setzeAufmass(f, folgen.wand, name, folgen.weitere, linien);
    } else setzeAufmass(f, neu, name, [], linien);
    return;
  }
  const aussparungen = nutzerAussparungen(f).map((x) => (x.id === a.id ? a : x));
  if (linien) setzeFlaechenform(f, { aussparungen, hilfslinien: linien }, name);
  else setzeAussparungen(f, aussparungen, name);
}

function aktuelle(id: string): { f: FlaecheInfo; a: AussparungData } | null {
  const f = flaeche.peek();
  const a = f ? formVon(f, id) : null;
  return f && a ? { f, a } : null;
}

// ---------------------------------------------------------------- Aufmaß

/** Aufmaß verwerfen: Es gilt wieder der Umriss aus dem Grundriss. */
export function verwerfeAufmass(): void {
  const f = flaeche.peek();
  if (!f || !aufmassVon(f)) return;
  if (gewaehlt.peek() === UMRISS) waehleAussparung(null);
  setzeAufmass(f, null, "Aufmaß verwerfen");
}

/** Änderung am Grundriss zur Kenntnis nehmen: Das Aufmaß bleibt, die Meldung entfällt. */
export function uebernimmGrundriss(): void {
  const f = flaeche.peek();
  const a = f?.detail.aufmass?.daten ?? null;
  const g = f?.detail.aufmass?.grundriss;
  if (!f || !a || !g) return;
  setzeAufmass(f, aufmassGrundlageNeu(a, g), "Grundriss-Änderung übernehmen");
}

/** Diagonale zwischen zwei Ecken als festes Maß eintragen; `null` löst sie wieder (die Form bleibt). */
export function setzeDiagonale(von: number, bis: number, wert_cm: number | null): void {
  const a = gewaehlteAussparung.peek();
  if (!a || von === bis) return;
  const alt = massZuDiagonale(a, von, bis);
  if (wert_cm == null) {
    if (alt) ersetze(ohneMass(a, alt.id), "Diagonale lösen");
    return;
  }
  void setzeFestesMass(a.id, { id: alt?.id ?? newId(), art: "diagonale", von, bis, wert_cm, ...versatzVon(alt) }, "Diagonale setzen");
}

/** Lage der Maßlinie eines bestehenden Maßes übernehmen (Wert ändern verschiebt die Linie nicht). */
const versatzVon = (m: AussparungMass | null): { versatz_cm?: number } => (m?.versatz_cm !== undefined ? { versatz_cm: m.versatz_cm } : {});

async function setzeFestesMass(id: string, m: AussparungMass, name: string): Promise<boolean> {
  const solver = await mitLoeser();
  const jetzt = aktuelle(id);
  if (!jetzt) return false;
  if (!solver) {
    ablehnen("Der Löser konnte nicht geladen werden. Das Maß wurde nicht übernommen.");
    return false;
  }
  const r = setzeMass(solver, jetzt.a, rahmenVon(jetzt.f), m);
  if (r.ok) ersetze(r.aussparung, name);
  else ablehnen(r.meldung);
  return r.ok;
}

/** Feld rechts, in dem ein Maß steht (`data-fokus`). */
function fokusSchluessel(m: AussparungMass): string {
  if (m.art === "laenge") return `kante:${m.kante}`;
  if (m.art === "diagonale") return `diag:${Math.min(m.von, m.bis)}-${Math.max(m.von, m.bis)}`;
  return `abstand:${m.rand}`;
}

/**
 * Maß anwählen wie im Grundriss: Form wählen, Maß markieren. Nur ein neu angelegtes Maß öffnet
 * sein Feld rechts zum Tippen; ein angeklicktes bleibt gewählt, damit Entf es löscht.
 */
function waehleMass(formId: string, m: AussparungMass, fokus = false): void {
  waehleAussparung(formId, m.art === "abstand" ? m.ecke : null);
  gewaehltesMass.value = m.id;
  if (fokus) fokussiere(fokusSchluessel(m));
}

/**
 * Maß mit dem Maß-Werkzeug anlegen (wie `legeMassAn` im Grundriss): mit dem jetzigen Wert als
 * festes Maß; gibt es dasselbe Maß schon, wird es nur angewählt (und die Maßlinie neu gelegt).
 */
async function legeMassAn(formId: string, ohneWert: DistributiveOmit<AussparungMass, "id" | "wert_cm">): Promise<void> {
  const jetzt = aktuelle(formId);
  if (!jetzt) return;
  const probe = { ...ohneWert, id: newId(), wert_cm: 0 } as AussparungMass;
  const strecke = massStreckeFlaeche(jetzt.a.punkte, probe, rahmenVon(jetzt.f));
  if (!strecke) return;
  const alt =
    probe.art === "laenge" ? massZuKante(jetzt.a, probe.kante) : probe.art === "diagonale" ? massZuDiagonale(jetzt.a, probe.von, probe.bis) : massZuEcke(jetzt.a, probe.ecke, probe.rand);
  if (alt) {
    if (probe.versatz_cm !== undefined && probe.versatz_cm !== alt.versatz_cm) ersetze(mitMass(jetzt.a, { ...alt, versatz_cm: probe.versatz_cm }), "Maßlinie verschieben");
    waehleMass(formId, alt, true);
    return;
  }
  const m = { ...probe, wert_cm: runde3(Math.hypot(strecke.b.x - strecke.a.x, strecke.b.y - strecke.a.y)) } as AussparungMass;
  if (await setzeFestesMass(formId, m, "Maß setzen")) waehleMass(formId, m, true);
}

/** Gewähltes Maß löschen (die Form bleibt, wie sie ist). */
export function loescheGewaehltesMass(): boolean {
  const id = gewaehlt.peek();
  const massId = gewaehltesMass.peek();
  const jetzt = id && massId ? aktuelle(id) : null;
  if (!jetzt || !massId) return false;
  ersetze(ohneMass(jetzt.a, massId), "Maß löschen");
  gewaehltesMass.value = null;
  return true;
}

/** Länge einer Kante als festes Maß eintragen; `null` löst das Maß wieder (die Form bleibt). */
export function setzeLaenge(kante: number, wert_cm: number | null): void {
  const a = gewaehlteAussparung.peek();
  if (!a) return;
  const alt = massZuKante(a, kante);
  if (wert_cm == null) {
    if (alt) ersetze(ohneMass(a, alt.id), "Maß lösen");
    return;
  }
  void setzeFestesMass(a.id, { id: alt?.id ?? newId(), art: "laenge", kante, wert_cm, ...versatzVon(alt) }, "Kantenlänge setzen");
}

/** Abstand einer Ecke vom Flächenrand als festes Maß eintragen; `null` löst das Maß. */
export function setzeAbstand(ecke: number, rand: FlaechenRand, wert_cm: number | null): void {
  const a = gewaehlteAussparung.peek();
  if (!a) return;
  const alt = massZuEcke(a, ecke, rand);
  if (wert_cm == null) {
    if (alt) ersetze(ohneMass(a, alt.id), "Maß lösen");
    return;
  }
  void setzeFestesMass(a.id, { id: alt?.id ?? newId(), art: "abstand", ecke, rand, wert_cm, ...versatzVon(alt) }, "Abstand setzen");
}

/** Kante waagrecht/senkrecht stellen oder freigeben (`null`). */
export async function setzeRichtung(kante: number, art: "waagrecht" | "senkrecht" | null): Promise<void> {
  const a = gewaehlteAussparung.peek();
  if (!a) return;
  const mit = mitRichtung(a, kante, art);
  if (!art) {
    ersetze(mit, "Bedingung lösen");
    return;
  }
  const solver = await mitLoeser();
  const jetzt = aktuelle(a.id);
  if (!jetzt) return;
  if (!solver) {
    ablehnen("Der Löser konnte nicht geladen werden. Die Bedingung wurde nicht übernommen.");
    return;
  }
  const r = loeseAussparung(solver, mitRichtung(jetzt.a, kante, art), rahmenVon(jetzt.f));
  const index = (r.aussparung.bedingungen ?? []).findIndex((b) => b.kante === kante && b.art === art);
  if (!r.ok) ablehnen(r.meldung);
  else if (r.redundantIds.includes(`B:${index}`)) ablehnen(`Kante ${kante + 1} ist durch andere Maße und Bedingungen schon so festgelegt.`);
  else ersetze(r.aussparung, art === "waagrecht" ? "Kante waagrecht" : "Kante senkrecht");
}

export function loeseBedingung(b: AussparungBedingung): void {
  const a = gewaehlteAussparung.peek();
  if (a) ersetze(ohneBedingung(a, b), "Bedingung lösen");
}

/** Feste Maße, die nicht mehr zu den Punkten passen (Fläche geändert), wieder herstellen. */
export async function wendeMasseAn(): Promise<void> {
  const a = gewaehlteAussparung.peek();
  if (!a) return;
  const solver = await mitLoeser();
  const jetzt = aktuelle(a.id);
  if (!jetzt) return;
  const r = loeseAussparung(solver, jetzt.a, rahmenVon(jetzt.f));
  if (r.ok) ersetze(r.aussparung, "Maße anwenden");
  else ablehnen(r.meldung);
}

/** Ecke in der Mitte einer Kante einfügen und wählen. */
export function fuegeEckeEin(kante: number): void {
  const a = gewaehlteAussparung.peek();
  const p = a?.punkte[kante];
  const q = a?.punkte[(kante + 1) % (a?.punkte.length ?? 1)];
  if (!a || !p || !q) return;
  ersetze(eckeEinfuegen(a, kante, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }), "Ecke einfügen", {}, { art: "einfuegen", ecke: kante + 1 });
  gewaehlteEcke.value = kante + 1;
}

export function loescheEcke(ecke: number): void {
  const a = gewaehlteAussparung.peek();
  if (!a) return;
  if (a.punkte.length <= 3) {
    toast(a.id === UMRISS ? "Der Umriss braucht mindestens drei Ecken." : "Eine Aussparung braucht mindestens drei Ecken.");
    return;
  }
  const neu = eckeLoeschen(a, ecke);
  const fehler = formFehler(neu.punkte);
  if (fehler) {
    toast(`Die Ecke lässt sich nicht löschen: ${fehler}`, 5000);
    return;
  }
  ersetze(neu, "Ecke löschen", {}, { art: "loeschen", ecke });
  gewaehlteEcke.value = null;
}

export function loescheGewaehlte(): void {
  const f = flaeche.peek();
  const id = gewaehlt.peek();
  if (!f || !id) return;
  if (id === UMRISS) {
    verwerfeAufmass();
    return;
  }
  if (istHilfslinie(id)) {
    setzeHilfslinien(f, hilfslinienVon(f).filter((x) => HL + x.id !== id), "Hilfslinie löschen");
    waehleAussparung(null);
    return;
  }
  setzeAussparungen(f, nutzerAussparungen(f).filter((a) => a.id !== id), "Aussparung löschen");
  waehleAussparung(null);
}

export function benenneGewaehlte(name: string): void {
  const a = gewaehlteAussparung.peek();
  const n = name.trim();
  if (a && a.id !== UMRISS && !istHilfslinie(a.id) && n && n !== a.name) ersetze({ ...a, name: n }, "Aussparung benennen");
}

export function macheRueckgaengig(): void {
  const name = aussparungRueckgaengig();
  if (name !== null) toast(`Rückgängig: ${name || "letzter Schritt"}`, 1500);
}

export function macheWiederholen(): void {
  const name = aussparungWiederholen();
  if (name !== null) toast(`Wiederholt: ${name || "Schritt"}`, 1500);
}

// ---------------------------------------------------------------- Zeiger

export type Treffer =
  | { art: "ecke"; id: string; ecke: number }
  /** Griff in der Mitte einer Kante: fügt dort eine Ecke ein, die sich gleich ziehen lässt. */
  | { art: "kante"; id: string; kante: number }
  | { art: "form"; id: string }
  /** Maßlinie eines Maßes der Form `id`. */
  | { art: "mass"; id: string; mass: string };

interface Druck {
  art: "ecke" | "form" | "mass" | "gruppe";
  /** Bei "gruppe": die gezogenen Formen. */
  ids?: string[];
  /** Bei "mass": das gezogene Maß. */
  massId?: string;
  /** Stand, von dem aus gezogen wird (bei "kante" schon mit der neuen Ecke). */
  basis: AussparungData;
  ecke: number;
  start: Pkt;
  startPx: Pkt;
  bewegt: boolean;
  /** Letzte gültige Form; null = noch nichts zu speichern. */
  ergebnis: AussparungData | null;
  name: string;
}

let druck: Druck | null = null;

export interface ZeigerInfo {
  /** Lage in Flächenkoordinaten (cm). */
  modell: Pkt;
  /** Lage am Bildschirm (Pixel). */
  bildschirm: Pkt;
  alt: boolean;
  /** Umschalt gedrückt: Klick nimmt eine Form zur Auswahl hinzu oder heraus. */
  umschalt?: boolean;
}

/** Umschalt+Klick: Form zur Auswahl hinzunehmen bzw. herausnehmen (der Umriss wählt allein). */
function schalteInAuswahl(id: string): void {
  const erst = gewaehlt.peek();
  if (!erst || id === UMRISS || erst === UMRISS) {
    waehleAussparung(id);
    return;
  }
  const alle = auswahlIds.peek();
  const neu = alle.includes(id) ? alle.filter((x) => x !== id) : [...alle, id];
  const [kopf, ...rest] = neu;
  gewaehlt.value = kopf ?? null;
  gewaehlteEcke.value = null;
  gewaehltesMass.value = null;
  mitGewaehlt.value = rest;
}

/** Mehrere gewählte Formen um (dx, dy) verschieben; ein Schritt im Verlauf. */
function verschiebeGruppe(ids: readonly string[], dx: number, dy: number): void {
  const f = flaeche.peek();
  if (!f || (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9)) return;
  const menge = new Set(ids);
  const schiebe = (p: Pkt): Pkt => ({ x: Math.round((p.x + dx) * 1e4) / 1e4, y: Math.round((p.y + dy) * 1e4) / 1e4 });
  const rahmen = rahmenVon(f);
  const solver = geladenerSolver();
  const aussparungen: AussparungData[] = [];
  for (const a of nutzerAussparungen(f)) {
    if (!menge.has(a.id)) {
      aussparungen.push(a);
      continue;
    }
    // Wie beim Verschieben einer einzelnen Aussparung: feste Abstände und Maße gelten weiter.
    const r = loeseAussparung(solver, a, rahmen, { ziehen: a.punkte.map((p, i) => ({ ecke: i, ...schiebe(p) })) });
    if (!r.ok) {
      ablehnen(r.status === "ohne_loeser" ? "Der Löser wird geladen … bitte noch einmal ziehen." : `${a.name}: ${r.meldung}`);
      return;
    }
    aussparungen.push(r.aussparung);
  }
  // Ein Ende bleibt gebunden, wenn seine Ecke mitwandert; sonst löst es sich (es wurde bewegt).
  const wandert = (bz: LinienBezug | undefined): boolean => !!bz && menge.has(bz.form);
  const hilfslinien = hilfslinienVon(f).map((l) =>
    menge.has(HL + l.id) ? linieMitEnden(l, schiebe(l.a), schiebe(l.b), { anA: wandert(l.anA) ? l.anA! : null, anB: wandert(l.anB) ? l.anB! : null }) : l,
  );
  setzeFlaechenform(f, { aussparungen, hilfslinien }, "Auswahl verschieben");
}

/** Alle gewählten Formen löschen (mehrere: ein Schritt im Verlauf). */
function loescheAuswahl(): void {
  const f = flaeche.peek();
  const ids = new Set(auswahlIds.peek());
  if (!f || ids.size < 2) return;
  setzeFlaechenform(
    f,
    { aussparungen: nutzerAussparungen(f).filter((a) => !ids.has(a.id)), hilfslinien: hilfslinienVon(f).filter((l) => !ids.has(HL + l.id)) },
    `${ids.size} Teile löschen`,
  );
  waehleAussparung(null);
}

/** Löschen-Knopf im Bedienfeld bei mehreren gewählten Formen. */
export function loescheGewaehlteAlle(): void {
  if (auswahlIds.peek().length > 1) loescheAuswahl();
  else loescheGewaehlte();
}

/**
 * Gebundenes Ende einer Hilfslinie: Gezogen wird der gemeinsame Punkt (die Ecke, an der es hängt),
 * wie im Grundriss; die Linie folgt ihm. Lässt sich die Ecke nicht ziehen (Öffnung aus dem
 * Grundriss), bleibt es beim Ende der Linie, das dann seine Bindung löst.
 */
function gemeinsamerPunkt(t: Treffer): Treffer {
  const f = flaeche.peek();
  if (!f || t.art !== "ecke" || !istHilfslinie(t.id)) return t;
  const linien = hilfslinienVon(f);
  const l = linien.find((x) => HL + x.id === t.id);
  const bz = l ? (t.ecke === 0 ? l.anA : l.anB) : undefined;
  if (!bz) return t;
  const w = wurzelBezug(linien, bz);
  const form = formVon(f, w.form);
  return form && w.ecke < form.punkte.length ? { art: "ecke", id: w.form, ecke: w.ecke } : t;
}

export function zeigerAb(z: ZeigerInfo, t: Treffer | null): void {
  zeiger.value = { modell: z.modell, alt: z.alt };
  if (!bearbeitbar.peek()) return;
  if (zeichenModus.peek()) {
    setzePunkt();
    return;
  }
  if (werkzeug.peek() === "mass") {
    massKlick(z.modell);
    return;
  }
  ziehMeldung.value = null;
  // Freie Stelle: Auswahl aufheben (wie im Grundriss).
  if (!t) {
    waehleAussparung(null);
    return;
  }
  if (z.umschalt && t.art !== "mass") {
    schalteInAuswahl(t.id);
    return;
  }
  // In der Form einer Mehrfachauswahl ziehen: alle gewählten Formen wandern mit.
  if (t.art === "form" && mitGewaehlt.peek().length > 0 && auswahlIds.peek().includes(t.id)) {
    const ids = auswahlIds.peek();
    druck = { art: "gruppe", ids, basis: { id: t.id, name: "", punkte: [] }, ecke: -1, start: z.modell, startPx: z.bildschirm, bewegt: false, ergebnis: null, name: "Auswahl verschieben" };
    return;
  }
  t = gemeinsamerPunkt(t);
  const jetzt = aktuelle(t.id);
  if (!jetzt) return;
  if (t.art === "mass") {
    const m = (jetzt.a.masse ?? []).find((x) => x.id === t.mass);
    if (!m) return;
    waehleMass(t.id, m);
    druck = { art: "mass", massId: m.id, basis: jetzt.a, ecke: -1, start: z.modell, startPx: z.bildschirm, bewegt: false, ergebnis: null, name: "Maßlinie verschieben" };
    return;
  }
  let basis = jetzt.a;
  let ecke = t.art === "ecke" ? t.ecke : -1;
  let ergebnis: AussparungData | null = null;
  let name = t.art === "form" ? (t.id === UMRISS ? "Umriss verschieben" : "Aussparung verschieben") : "Ecke ziehen";
  if (t.art === "kante" && !istHilfslinie(t.id)) {
    const p = basis.punkte[t.kante];
    const q = basis.punkte[(t.kante + 1) % basis.punkte.length];
    if (!p || !q) return;
    basis = eckeEinfuegen(basis, t.kante, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    ecke = t.kante + 1;
    ergebnis = basis;
    name = "Ecke einfügen";
    ziehForm.value = { id: basis.id, punkte: basis.punkte };
    ziehEcken.value = { art: "einfuegen", ecke };
  }
  waehleAussparung(t.id, ecke >= 0 ? ecke : null);
  druck = { art: t.art === "form" ? "form" : "ecke", basis, ecke, start: z.modell, startPx: z.bildschirm, bewegt: false, ergebnis, name };
  if (brauchtLoeser(basis)) void ladeSolver().catch(() => undefined);
}

export function zeigerBewegt(z: ZeigerInfo): void {
  zeiger.value = { modell: z.modell, alt: z.alt };
  const d = druck;
  const f = flaeche.peek();
  if (!d || !f) return;
  if (!d.bewegt) {
    if (Math.hypot(z.bildschirm.x - d.startPx.x, z.bildschirm.y - d.startPx.y) < 4) return;
    d.bewegt = true;
  }
  const rahmen = rahmenVon(f);
  if (d.art === "gruppe") {
    let dx = z.modell.x - d.start.x;
    let dy = z.modell.y - d.start.y;
    if (!z.alt) {
      // Die Verschiebung rastet auf das Raster (wie beim Verschieben einer einzelnen Form).
      const g = fangeRaster({ x: dx, y: dy }, zeichnen.peek().raster_cm);
      dx = g.x;
      dy = g.y;
    }
    ziehGruppe.value = { ids: d.ids ?? [], dx, dy };
    return;
  }
  if (d.art === "mass") {
    const m = (d.basis.masse ?? []).find((x) => x.id === d.massId);
    const st = m ? massStreckeFlaeche(d.basis.punkte, m, rahmen) : null;
    if (!m || !st) return;
    const v = versatzDurch(st.a, st.b, z.modell);
    ziehVersatz.value = { massId: m.id, versatz_cm: v };
    d.ergebnis = mitMass(d.basis, { ...m, versatz_cm: v });
    return;
  }
  let ziehen: { ecke: number; x: number; y: number }[];
  if (d.art === "ecke") {
    // Fang an Flächenrand und den anderen Aussparungen; die gezogene Form selbst bleibt außen vor.
    // Beim Umriss ist der Rand der Umriss aus dem Grundriss.
    const formen = fangFormen(f).filter((a) => a.id !== d.basis.id);
    const rand = d.basis.id === UMRISS ? grundrissUmriss(f) : f.polygon;
    const fang = fange(z.modell, fangKontextFlaeche(rand, formen), fangOptionen(z.alt));
    ziehFang.value = fang;
    ziehen = [{ ecke: d.ecke, x: fang.punkt.x, y: fang.punkt.y }];
  } else {
    const p0 = d.basis.punkte[0];
    if (!p0) return;
    let dx = z.modell.x - d.start.x;
    let dy = z.modell.y - d.start.y;
    if (!z.alt) {
      const g = fangeRaster({ x: p0.x + dx, y: p0.y + dy }, zeichnen.peek().raster_cm);
      dx = g.x - p0.x;
      dy = g.y - p0.y;
    }
    ziehen = d.basis.punkte.map((p, i) => ({ ecke: i, x: p.x + dx, y: p.y + dy }));
  }
  const r = loeseAussparung(geladenerSolver(), d.basis, rahmen, { ziehen });
  if (r.ok) {
    d.ergebnis = r.aussparung;
    ziehForm.value = { id: d.basis.id, punkte: r.aussparung.punkte };
    ziehMeldung.value = null;
  } else ziehMeldung.value = r.status === "ohne_loeser" ? "Der Löser wird geladen …" : r.meldung;
}

export function zeigerAuf(): void {
  const d = druck;
  const fang = ziehFang.peek();
  druck = null;
  ziehFang.value = null;
  ziehVersatz.value = null;
  const gruppe = ziehGruppe.peek();
  ziehGruppe.value = null;
  if (d?.art === "gruppe") {
    if (d.bewegt && gruppe) verschiebeGruppe(gruppe.ids, gruppe.dx, gruppe.dy);
    return;
  }
  ziehMeldung.value = null;
  if (d?.ergebnis) {
    const alt = aktuelle(d.basis.id);
    // Ein Klick ohne Bewegung ändert nichts – außer am Griff in der Kantenmitte (neue Ecke).
    if (alt && JSON.stringify(alt.a) !== JSON.stringify(d.ergebnis)) {
      // Ende einer Hilfslinie auf eine Ecke gezogen: dort binden (wie beim Zeichnen).
      const bz = d.art === "ecke" && istHilfslinie(d.basis.id) && fang?.art === "endpunkt" ? bezugAusFang(fang.punktId) : null;
      ersetze(d.ergebnis, d.name, bz ? (d.ecke === 0 ? { anA: bz } : { anB: bz }) : {}, d.name === "Ecke einfügen" ? { art: "einfuegen", ecke: d.ecke } : undefined);
    }
  }
  ziehForm.value = null;
  ziehEcken.value = null;
}

export function zeigerWeg(): void {
  if (!druck) zeiger.value = null;
}

/** Doppelklick: Aussparung schließen bzw. Hilfslinien-Kette beenden. */
export function doppelklick(): void {
  if (!bearbeitbar.peek()) return;
  if (werkzeug.peek() === "aussparung") schliesseZeichnung();
  else if (werkzeug.peek() === "hilfslinie") beendeKette();
}

// ---------------------------------------------------------------- Maß-Werkzeug

/** Formen, an denen das Maß-Werkzeug misst: Umriss, eigene Aussparungen, Hilfslinien. */
export function massFormen(f: FlaecheInfo): { id: string; punkte: Pkt[] }[] {
  const u = formVon(f, UMRISS);
  return [
    ...(u ? [{ id: UMRISS, punkte: u.punkte }] : []),
    ...nutzerAussparungen(f).map((a) => ({ id: a.id, punkte: a.punkte })),
    ...hilfslinienVon(f).map((l) => ({ id: HL + l.id, punkte: [l.a, l.b] })),
  ];
}

/** Feld rechts mit `data-fokus="schluessel"` fokussieren, sobald es da ist (es erscheint erst nach der Auswahl). */
function fokussiere(schluessel: string): void {
  let n = 0;
  const versuch = (): void => {
    const el = document.querySelector<HTMLInputElement>(`[data-fokus="${schluessel}"] input`);
    if (el) {
      el.focus();
      el.select();
    } else if (n++ < 30) requestAnimationFrame(versuch);
  };
  requestAnimationFrame(versuch);
}

const runde3 = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * Maß-Werkzeug wie im Grundriss: Kante anklicken und Maßlinie absetzen (zweiter Klick legt ihre
 * Lage fest) = Länge. Zwei Ecken einer Form = Kante (Nachbarecken) bzw. Diagonale. Ecke einer
 * Aussparung, dann Umriss oder freie Stelle = Abstand zum nächsten Rand. Angelegt wird ein festes
 * Maß mit dem jetzigen Wert; rechts öffnet sich sein Feld zum Tippen. Hilfslinien: Feld der Länge.
 */
function massKlick(p: Pkt): void {
  const f = flaeche.peek();
  if (!f) return;
  const st = stelleBei(massFormen(f), p, fangRadius());
  const a = massAnfang.peek();
  if (!a) {
    if (!st) return;
    if (istHilfslinie(st.id)) massAnKante(st.id, 0);
    else if (st.art === "kante") massAnfang.value = { id: st.id, kante: st.kante };
    else massAnfang.value = { id: st.id, ecke: st.ecke };
    return;
  }
  massAnfang.value = null;
  const form = formVon(f, a.id);
  if (!form) return;
  if (a.kante !== undefined) {
    const q = form.punkte[a.kante];
    const w = form.punkte[(a.kante + 1) % form.punkte.length];
    if (q && w) void legeMassAn(a.id, { art: "laenge", kante: a.kante, versatz_cm: versatzDurch(q, w, p) });
    return;
  }
  if (st?.art === "ecke" && st.id === a.id && st.ecke !== a.ecke) {
    const k = kanteZwischen(form.punkte.length, a.ecke, st.ecke);
    if (k != null) void legeMassAn(a.id, { art: "laenge", kante: k });
    else void legeMassAn(a.id, { art: "diagonale", von: Math.min(a.ecke, st.ecke), bis: Math.max(a.ecke, st.ecke) });
    return;
  }
  // Ecke einer Aussparung, dann der Flächenrand: Abstand zu dieser Seite des Rahmens.
  if (a.id !== UMRISS && (!st || st.id === UMRISS)) {
    const rand = naechsterRand(p, f.detail.breite_cm, f.detail.hoehe_cm);
    void legeMassAn(a.id, { art: "abstand", ecke: a.ecke, rand });
  }
}

/** Länge einer Kante (bzw. einer Hilfslinie) messen: Form wählen, Feld rechts zum Tippen öffnen. */
function massAnKante(id: string, kante: number): void {
  waehleAussparung(id);
  fokussiere(istHilfslinie(id) ? "linie" : `kante:${kante}`);
}

// ---------------------------------------------------------------- Tastatur

const KUERZEL: Record<string, FlaechenWerkzeug> = { v: "auswahl", a: "aussparung", h: "hilfslinie", d: "mass" };

/** Tastatur der Flächenansicht, wie im Grundriss. Greift nur, wenn kein Eingabefeld den Fokus hat. */
export function taste(ev: KeyboardEvent): void {
  if (tipptInFeld() || !bearbeitbar.peek()) return;
  const strg = ev.ctrlKey || ev.metaKey;
  const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if (strg) {
    if (k === "z" && !ev.shiftKey) macheRueckgaengig();
    else if (k === "y" || (k === "z" && ev.shiftKey)) macheWiederholen();
    else return;
    ev.preventDefault();
    return;
  }
  if (ev.altKey) {
    // Alt setzt den Fang aus: Vorschau sofort nachführen.
    if (k === "Alt") {
      ev.preventDefault();
      const z = zeiger.peek();
      if (z && !z.alt) zeiger.value = { ...z, alt: true };
    }
    return;
  }
  const w = werkzeug.peek();
  const punkte = offen.peek();
  const zeichnet = zeichenModus.peek() && punkte.length > 0;
  if (zeichnet) {
    const e = eingabe.peek();
    if (k === "Enter") {
      ev.preventDefault();
      const werte = eingabeWerte(e, einheitFuer("laenge").faktor);
      const z = ziel.peek();
      if (werte.laenge != null || (werte.winkel != null && z != null && z.laenge > 0.5)) setzePunkt();
      else if (w === "aussparung") schliesseZeichnung();
      else beendeKette();
      return;
    }
    if (k === "Escape" && !eingabeLeer(e)) {
      ev.preventDefault();
      eingabe.value = LEERE_EINGABE;
      return;
    }
    if (k === "Backspace" && eingabeLeer(e)) {
      ev.preventDefault();
      offen.value = punkte.slice(0, -1);
      offenBezug.value = offenBezug.peek().slice(0, punkte.length - 1);
      return;
    }
    const neu = eingabeTaste(e, ev.key);
    if (neu) {
      ev.preventDefault();
      eingabe.value = neu;
      return;
    }
  }
  if (k === "Escape") {
    ev.preventDefault();
    if (zeichnet) beendeKette();
    else if (massAnfang.peek()) massAnfang.value = null;
    else if (gewaehltesMass.peek()) gewaehltesMass.value = null;
    else if (w !== "auswahl") setzeWerkzeug("auswahl");
    else waehleAussparung(null);
    return;
  }
  if (k === "Enter" && zeichenModus.peek()) {
    beendeKette();
    return;
  }
  if ((k === "Delete" || k === "Backspace") && !zeichnet) {
    if (gewaehlt.peek()) {
      ev.preventDefault();
      const ecke = gewaehlteEcke.peek();
      if (gewaehltesMass.peek()) loescheGewaehltesMass();
      else if (mitGewaehlt.peek().length > 0) loescheAuswahl();
      else if (ecke != null) loescheEcke(ecke);
      else loescheGewaehlte();
    }
    return;
  }
  const neuesWerkzeug = KUERZEL[k];
  if (neuesWerkzeug && !ev.shiftKey) {
    ev.preventDefault();
    setzeWerkzeug(neuesWerkzeug);
  }
}

/** Alt losgelassen: Fang wieder an. */
export function tasteAuf(ev: KeyboardEvent): void {
  if (ev.key !== "Alt") return;
  const z = zeiger.peek();
  if (z?.alt) zeiger.value = { ...z, alt: false };
}

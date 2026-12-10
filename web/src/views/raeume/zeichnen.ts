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
  mitRichtung,
  ohneBedingung,
  ohneMass,
  type FlaechenRahmen,
} from "../../../../shared/raum/aussparung.ts";
import type { AussparungBedingung, AussparungData, AussparungMass, FlaechenRand } from "../../../../shared/raum/model.ts";
import { bereinigeBedingungen, brauchtLoeser, fangKontextFlaeche, loeseAussparung, setzeMass } from "../../../../shared/raum/skizze.ts";
import { fange, fangeRaster, type FangErgebnis, type FangOptionen } from "../../../../shared/sketch/snap.ts";
import type { Solver } from "../../../../shared/sketch/solver.ts";
import type { FlaecheInfo } from "../../modell/raumdaten.ts";
import { zeichnen } from "../../state.ts";
import { toast } from "../../ui/index.ts";
import { geladenerSolver, ladeSolver } from "../grundriss/daten.ts";
import { eingabeLeer, eingabeTaste, eingabeWerte, LEERE_EINGABE, type MassEingabe } from "../grundriss/eingabe.ts";
import { aufmassVon, aussparungRueckgaengig, aussparungWiederholen, flaeche, hilfslinienVon, nutzerAussparungen, raum, schicht, setzeAufmass, setzeAussparungen, setzeHilfslinien, startpunktModus } from "./daten.ts";
import { erzeugeAnsicht, tipptInFeld, zeigeAlles } from "../grundriss/Zeichenflaeche.tsx";
import { aufmassBasis, aufmassMitForm, aufmassGrundlageNeu, HL, istHilfslinie, kanteZwischen, linieAlsForm, linieMitLaenge, naechsterRand, neuesAufmass, stelleBei, UMRISS, umrissAlsForm, wandFolgen } from "./logik.ts";
import { freierName, neueAussparung, schliesseVieleck, setzeZeichenPunkt, zeichenZiel, type ZeichenSchritt, type ZeichenZiel } from "./zeichenlogik.ts";
import { einheitFuer } from "../../ui/einheit.ts";

type Pkt = { x: number; y: number };

// ---------------------------------------------------------------- Werkzeuge (wie im Grundriss)

export type FlaechenWerkzeug = "auswahl" | "aussparung" | "hilfslinie" | "mass";

/** Werkzeuge von „Fläche bearbeiten“; Tasten und Bedienung wie im Grundriss (V, H, D, Esc). */
export const FLAECHEN_WERKZEUGE: readonly { id: FlaechenWerkzeug; name: string; taste: string; hinweis: string }[] = [
  {
    id: "auswahl",
    name: "Auswahl",
    taste: "V",
    hinweis: "Klick wählt Umriss, Aussparung oder Hilfslinie. Ecken ziehen, in der Form ziehen verschiebt sie, der kleine Punkt in der Kantenmitte fügt eine Ecke ein. Entf löscht die gewählte Ecke bzw. Form.",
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
    hinweis: "Kante anklicken: Länge. Zwei Ecken derselben Form: Diagonale. Ecke einer Aussparung, dann Flächenrand: Abstand. Den Wert gleich eintippen.",
  },
];

export const werkzeug = signal<FlaechenWerkzeug>("auswahl");
/** true = Klicks in die Fläche setzen Punkte (Aussparung oder Hilfslinie). */
export const zeichenModus = computed<boolean>(() => werkzeug.value === "aussparung" || werkzeug.value === "hilfslinie");
/** Was gezeichnet wird: eine Aussparung (Vieleck) oder Hilfslinien (Kette offener Strecken). */
export const zeichenArt = computed<"aussparung" | "linie">(() => (werkzeug.value === "hilfslinie" ? "linie" : "aussparung"));
/** Maß-Werkzeug: erste angeklickte Ecke. */
export const massAnfang = signal<{ id: string; ecke: number } | null>(null);
/** Zoom und Ausschnitt der Flächenzeichnung (dieselbe Zeichenfläche wie im Grundriss). */
export const ansicht = erzeugeAnsicht();

/** `n` Bildschirmpixel in Flächen-cm (beim jetzigen Zoom). */
export function px(n: number): number {
  return n / ansicht.zoom.value;
}

// ---------------------------------------------------------------- Zustand

/** Schon gesetzte Ecken der neuen Aussparung. */
export const offen = signal<Pkt[]>([]);
/** Letzte Lage des Zeigers in Flächenkoordinaten; `alt` = Fang ausgesetzt. */
export const zeiger = signal<{ modell: Pkt; alt: boolean } | null>(null);
/** Getippte Länge / getippter Winkel der nächsten Kante. */
export const eingabe = signal<MassEingabe>(LEERE_EINGABE);
/** Gewählte Aussparung (id) und darin gewählte Ecke. */
export const gewaehlt = signal<string | null>(null);
export const gewaehlteEcke = signal<number | null>(null);
/** Vorläufige Form während des Ziehens; null = es wird nicht gezogen. */
export const ziehForm = signal<{ id: string; punkte: Pkt[] } | null>(null);
/** Fang beim Ziehen einer Ecke (für die Anzeige). */
export const ziehFang = signal<FangErgebnis | null>(null);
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
  eingabe.value = LEERE_EINGABE;
  gewaehlt.value = null;
  gewaehlteEcke.value = null;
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
  eingabe.value = LEERE_EINGABE;
}

function legeLinieAn(a: Pkt, b: Pkt): void {
  const f = flaeche.peek();
  if (!f || Math.hypot(b.x - a.x, b.y - a.y) < 0.1) return;
  setzeHilfslinien(f, [...hilfslinienVon(f), { id: newId(), a, b }], "Hilfslinie zeichnen");
}

/** Länge der gewählten Hilfslinie setzen (der zweite Punkt rückt auf der Linie). */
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

function uebernimm(s: ZeichenSchritt): void {
  if (s.art === "weiter" && zeichenArt.peek() === "linie" && s.offen.length >= 2) {
    // Hilfslinien als Kette wie im Grundriss: das Ende ist der Anfang der nächsten.
    const b = s.offen[s.offen.length - 1]!;
    legeLinieAn(s.offen[s.offen.length - 2]!, b);
    offen.value = [b];
    eingabe.value = LEERE_EINGABE;
    return;
  }
  if (s.art === "weiter") {
    offen.value = s.offen;
    eingabe.value = LEERE_EINGABE;
  } else if (s.art === "fertig") void legeAn(s.punkte);
  else if (s.grund) toast(s.grund, 4000);
}

function setzePunkt(): void {
  const z = ziel.peek();
  if (z) uebernimm(setzeZeichenPunkt(offen.peek(), z));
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
}

function ersetze(a: AussparungData, name: string): void {
  const f = flaeche.peek();
  if (!f) return;
  if (istHilfslinie(a.id)) {
    const [p, q] = a.punkte;
    if (a.punkte.length !== 2 || !p || !q) return;
    setzeHilfslinien(f, hilfslinienVon(f).map((x) => (HL + x.id === a.id ? { ...x, a: p, b: q } : x)), name.replace("Aussparung", "Hilfslinie"));
    return;
  }
  if (a.id === UMRISS) {
    // Erste Änderung am Umriss legt das Aufmaß an (Ausgang: Umriss aus dem Grundriss); bei
    // Wänden ziehen Länge und Eckhöhen Boden und Nachbarwände mit (`wandFolgen`).
    const alt = aufmassBasis(f);
    const neu = aufmassMitForm(alt, a);
    const r = raum.peek();
    if (f.detail.art === "wand" && r) {
      const folgen = wandFolgen(r, f, alt, neu);
      setzeAufmass(f, folgen.wand, name, folgen.weitere);
    } else setzeAufmass(f, neu, name);
    return;
  }
  setzeAussparungen(f, nutzerAussparungen(f).map((x) => (x.id === a.id ? a : x)), name);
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
  void setzeFestesMass(a.id, { id: alt?.id ?? newId(), art: "diagonale", von, bis, wert_cm }, "Diagonale setzen");
}

async function setzeFestesMass(id: string, m: AussparungMass, name: string): Promise<void> {
  const solver = await mitLoeser();
  const jetzt = aktuelle(id);
  if (!jetzt) return;
  if (!solver) {
    ablehnen("Der Löser konnte nicht geladen werden. Das Maß wurde nicht übernommen.");
    return;
  }
  const r = setzeMass(solver, jetzt.a, rahmenVon(jetzt.f), m);
  if (r.ok) ersetze(r.aussparung, name);
  else ablehnen(r.meldung);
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
  void setzeFestesMass(a.id, { id: alt?.id ?? newId(), art: "laenge", kante, wert_cm }, "Kantenlänge setzen");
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
  void setzeFestesMass(a.id, { id: alt?.id ?? newId(), art: "abstand", ecke, rand, wert_cm }, "Abstand setzen");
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
  ersetze(eckeEinfuegen(a, kante, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }), "Ecke einfügen");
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
  ersetze(neu, "Ecke löschen");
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
  | { art: "form"; id: string };

interface Druck {
  art: "ecke" | "form";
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
  const jetzt = aktuelle(t.id);
  if (!jetzt) return;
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
  druck = null;
  ziehFang.value = null;
  ziehMeldung.value = null;
  if (d?.ergebnis) {
    const alt = aktuelle(d.basis.id);
    // Ein Klick ohne Bewegung ändert nichts – außer am Griff in der Kantenmitte (neue Ecke).
    if (alt && JSON.stringify(alt.a) !== JSON.stringify(d.ergebnis)) ersetze(d.ergebnis, d.name);
  }
  ziehForm.value = null;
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

function massKlick(p: Pkt): void {
  const f = flaeche.peek();
  if (!f) return;
  const st = stelleBei(massFormen(f), p, fangRadius());
  const a = massAnfang.peek();
  if (!a) {
    if (!st) return;
    if (st.art === "kante") massAnKante(st.id, st.kante);
    else if (istHilfslinie(st.id)) massAnKante(st.id, 0);
    else massAnfang.value = { id: st.id, ecke: st.ecke };
    return;
  }
  massAnfang.value = null;
  const form = formVon(f, a.id);
  if (!form) return;
  if (st?.art === "ecke" && st.id === a.id && st.ecke !== a.ecke) {
    const n = form.punkte.length;
    const k = kanteZwischen(n, a.ecke, st.ecke);
    if (k != null) {
      massAnKante(a.id, k);
      return;
    }
    const von = Math.min(a.ecke, st.ecke);
    const bis = Math.max(a.ecke, st.ecke);
    waehleAussparung(a.id);
    // Bis sechs Ecken stehen rechts alle Diagonalen; sonst erst als festes Maß eintragen.
    if (n > 6 && !massZuDiagonale(form, von, bis)) {
      const q = form.punkte[von]!;
      const w = form.punkte[bis]!;
      setzeDiagonale(von, bis, runde3(Math.hypot(w.x - q.x, w.y - q.y)));
    }
    fokussiere(`diag:${von}-${bis}`);
    return;
  }
  // Ecke einer Aussparung, dann der Flächenrand: Abstand zu dieser Seite des Rahmens.
  if (a.id !== UMRISS && (!st || st.id === UMRISS)) {
    const rand = naechsterRand(p, f.detail.breite_cm, f.detail.hoehe_cm);
    waehleAussparung(a.id, a.ecke);
    fokussiere(`abstand:${rand}`);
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
      if (ecke != null) loescheEcke(ecke);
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

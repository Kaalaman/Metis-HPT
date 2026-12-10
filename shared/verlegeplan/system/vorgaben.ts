/**
 * Parameter der System-Verlegung zusammenstellen – mit Herkunft je Wert.
 *
 * Quellen und Vorrang je Wert:
 *   1. "eigene Eingabe"      – im Plan überschrieben
 *   2. "aus planer.html"     – vom Nutzer gewählte Voreinstellung (eigene Einstellungen des
 *                              Eigentümers aus seinem früheren Planer, KEINE Herstellerangabe)
 *   3. "Hersteller (Beleg)"  – Regelsatz der Verlegeregeln (eigener Datensatz, siehe
 *                              shared/verlegeregeln.ts), wenn ein Beleg den Wert trägt
 *                              (`belegeFuerFeld`); Anzeige mit Nummer: "Hersteller (Beleg 2)"
 *      "Hersteller (ohne Beleg)" – der Regelsatz nennt den Wert, aber kein Beleg nennt das Feld
 *   4. "Material (Format)"   – nur das Plattenmaß: Format des Materials, wenn kein Deckmaß belegt ist
 *   5. "aus planer.html"     – nur allgemeine Schalter ohne Herstellerbezug (Sägeschnitt, Reste
 *                              nutzen, optimieren …), siehe GRUNDEINSTELLUNG
 *   6. "ohne Vorgabe"        – nichts hinterlegt: Der Wert ist LEER (in `leer` aufgeführt). Der
 *                              Rechenkern braucht eine Zahl und rechnet dann mit dem neutralen
 *                              Wert 0 bzw. "aus" (= keine Prüfung, kein Abstand); das wird als
 *                              Hinweis gemeldet und nie als Herstellerangabe ausgegeben.
 * Ein unbekannter Wert der Regel (null) wird nie als 0 übernommen. Werte aus planer.html
 * erscheinen nur, wenn der Nutzer eine Voreinstellung gewählt hat, und sind so gekennzeichnet.
 * Eine ausdrücklich gewählte Voreinstellung geht der Regel vor (bewusste Wahl für diesen Plan);
 * weicht sie von der Regel ab, steht das in den Hinweisen.
 */
import { belegeFuerFeld, bereichText, bereichVon, unsicherText, type Verlegeregel, type VerlegeregelBeleg, type VerlegeregelZubehoer } from "../../verlegeregeln.ts";
import { PARAMETER_NAME, PARAMETER_SCHLUESSEL, type Kantenart, type Pruefgrenzen, type SystemParameter } from "./parameter.ts";
import { GRUNDEINSTELLUNG, voreinstellung } from "./voreinstellungen.ts";

export type WertHerkunft = "eigene Eingabe" | "aus planer.html" | "Hersteller (Beleg)" | "Hersteller (ohne Beleg)" | "Material (Format)" | "ohne Vorgabe";

/** Beleg zu einem Wert: Nummer (Stelle in `regel.belege`, ab 1) und der Beleg selbst. */
export interface WertBeleg {
  nr: number;
  beleg: VerlegeregelBeleg;
}

export type RegelBeleg = VerlegeregelBeleg;
export type RegelZubehoer = VerlegeregelZubehoer;

/**
 * Regelsatz, soweit er hier gelesen wird: ein `Verlegeregel`/`VerlegeregelRecord` aus
 * shared/verlegeregeln.ts (alle Felder dürfen fehlen). Die Wertfelder sind dort `unknown`
 * und werden hier beim Lesen geprüft; Unbrauchbares und null gelten als unbekannt.
 * Zusätzlich gelesen, falls ein Regelsatz sie führt (Zusatzfelder am Zubehör "leiste"):
 * `stossfuge_mm` (Zahl oder Bereich), `mindestlaenge_mm`, `mindestversatz_mm`, `material_id`,
 * `fuer_dicke_mm` (wählt unter mehreren Leisten die zur Schichtdicke, siehe `leisteAusRegel`).
 */
export type RegelEingang = Partial<Verlegeregel>;

/** Was im Plan gespeichert wird: gewählte Voreinstellung und die selbst eingegebenen Werte. */
export interface SystemWahl {
  /** id aus `VOREINSTELLUNGEN` oder null. */
  voreinstellung: string | null;
  /** Nur die überschriebenen Werte; alles andere folgt Voreinstellung bzw. Regel. */
  eigene: Partial<SystemParameter>;
}

/** Angaben des Materials, die neben der Regel benutzt werden. */
export interface MaterialEingang {
  format?: { l_mm: number | null; b_mm: number | null } | null;
  /** Dicke der Schicht – wählt den Eintrag aus `deckmass_je_dicke_mm`. */
  dicke_mm?: number | null;
}

export interface SystemVorgaben {
  parameter: SystemParameter;
  herkunft: Record<keyof SystemParameter, WertHerkunft>;
  /** Je Wert mit Herkunft "Hersteller (Beleg)": der erste Beleg, der das Feld nennt, mit seiner Nummer. */
  belege: Partial<Record<keyof SystemParameter, WertBeleg>>;
  /** Werte ohne Vorgabe (leer); gerechnet wird dort mit dem neutralen Wert. */
  leer: (keyof SystemParameter)[];
  /** Prüfgrenzen: aus der Voreinstellung, sonst aus der Regel, sonst null. */
  grenzen: Pruefgrenzen | null;
  /** Fehlende Werte, nicht abgebildete Regeln, Abweichungen Voreinstellung ↔ Regel, Hinweise der Regel. */
  hinweise: string[];
  /** Die Leiste des Plans aus dem Zubehör der Regel (`leisteAusRegel`: Name und – falls geführt – Material), sonst null. */
  leiste: { name: string; materialId: string | null } | null;
  /**
   * Werte, für die der Hersteller keinen einzelnen Wert, sondern einen BEREICH nennt (bisher: Stoßfuge
   * der Leisten). Ein solcher Wert wird NICHT vorbelegt: Er bleibt leer (`leer`), der Bereich steht
   * hier und wird am Feld gezeigt; der Nutzer wählt. Eine Eingabe außerhalb wird gemeldet, nicht gesperrt.
   */
  bereiche: Partial<Record<keyof SystemParameter, HerstellerBereich>>;
}

/** Vom Hersteller genannter Bereich eines Werts, mit Beleg (null = kein Beleg nennt das Feld). */
export interface HerstellerBereich {
  min: number | null;
  max: number | null;
  beleg: WertBeleg | null;
}

const zahl = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const positiv = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const istObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
/** Maß { l_mm, b_mm } – nur wenn beide Werte da und positiv sind. */
function mass(v: unknown): { l: number; b: number } | null {
  if (!istObj(v)) return null;
  const l = positiv(v["l_mm"]);
  const b = positiv(v["b_mm"]);
  return l != null && b != null ? { l, b } : null;
}
/** Breite aus dem Querschnitt [b, h], { b, h } oder { b_mm, h_mm }. */
function querschnittBreite(v: unknown): number | null {
  if (Array.isArray(v)) return positiv(v[0]);
  if (istObj(v)) return positiv(v["b"] ?? v["b_mm"]);
  return null;
}

/** Herstellerbereich in Worten: "1 bis 5 mm". */
const bereichMm = (b: { min: number | null; max: number | null }): string => bereichText({ min: b.min, max: b.max }, "mm") ?? "?";

/** Kantenangabe (Freitext) auf die beiden Fälle des Rechenkerns abbilden; null = nicht erkennbar. */
export function kanteAusText(wert: unknown): Kantenart | null {
  const t = text(wert).toLowerCase();
  if (!t) return null;
  if (t.includes("stumpf")) return "stumpf";
  if (t.includes("nut") || t.includes("feder") || t.includes("falz") || /^n\s*[+&\/-]?\s*f$/.test(t)) return "nut-feder";
  return null;
}

/** Die Leiste des Plans: Stelle in `zubehoer`, das Zubehör selbst und wie sie gewählt wurde. */
export interface GewaehlteLeiste {
  index: number;
  leiste: RegelZubehoer;
  /** true = ihre `fuer_dicke_mm` passt zur Schichtdicke; false = die erste Leiste (keine Angabe oder keine passt). */
  passtZurDicke: boolean;
  /** Text, wenn Leisten mit `fuer_dicke_mm` da sind, aber keine zur Schichtdicke passt; sonst null. */
  hinweis: string | null;
}

/**
 * Die Leiste des Plans aus dem Zubehör der Regel – EINE Stelle für Verlegeplan, Mengen und Zubehör:
 * die Leiste (art "leiste"), deren `fuer_dicke_mm` zur Schichtdicke passt; führt keine Leiste das
 * Feld oder passt keine (auch: Schichtdicke unbekannt), die erste Leiste – dann mit Hinweis, wenn
 * Leisten mit `fuer_dicke_mm` vorhanden sind. null, wenn die Regel keine Leiste führt.
 */
export function leisteAusRegel(regel: RegelEingang | null | undefined, dicke_mm?: number | null): GewaehlteLeiste | null {
  const z = regel?.zubehoer;
  if (!Array.isArray(z)) return null;
  const leisten: { index: number; leiste: RegelZubehoer; fuer: number | null }[] = [];
  z.forEach((x, index) => {
    if (istObj(x) && text(x["art"]).toLowerCase() === "leiste") leisten.push({ index, leiste: x, fuer: positiv(x["fuer_dicke_mm"]) });
  });
  const erste = leisten[0];
  if (!erste) return null;
  const dicke = positiv(dicke_mm);
  const passend = dicke != null ? leisten.find((l) => l.fuer != null && Math.abs(l.fuer - dicke) < 1e-9) : undefined;
  if (passend) return { index: passend.index, leiste: passend.leiste, passtZurDicke: true, hinweis: null };
  const dicken = [...new Set(leisten.flatMap((l) => (l.fuer != null ? [l.fuer] : [])))].sort((a, b) => a - b);
  const hinweis =
    dicken.length === 0
      ? null
      : `Leiste: ${dicke != null ? `Keine Leiste der Verlegeregel gehört zur Schichtdicke ${dicke} mm` : "Die Schichtdicke ist nicht bekannt"} (Leisten hinterlegt für ${dicken.join(", ")} mm) – gerechnet wird mit der ersten Leiste „${text(erste.leiste.name) || "Leiste"}“. Bitte prüfen.`;
  return { index: erste.index, leiste: erste.leiste, passtZurDicke: false, hinweis };
}

/** Erster Beleg, der eines der Felder nennt (über `belegeFuerFeld`). */
function belegFuer(regel: RegelEingang, felder: readonly string[]): WertBeleg | null {
  const belege = Array.isArray(regel.belege) ? regel.belege.filter((b) => istObj(b) && Array.isArray(b.felder)) : [];
  for (const feld of felder) {
    const t = belegeFuerFeld({ belege }, feld)[0];
    if (t) return { nr: regel.belege!.indexOf(t.beleg) + 1, beleg: t.beleg };
  }
  return null;
}

interface RegelWerte {
  werte: Partial<SystemParameter>;
  belege: Partial<Record<keyof SystemParameter, WertBeleg>>;
  /** Werte, die die Regel nur als Bereich nennt (nicht in `werte`). */
  bereiche: Partial<Record<keyof SystemParameter, HerstellerBereich>>;
  hinweise: string[];
}

/** Werte, die die Regel nennt (nur vorhandene; nichts wird angenommen), je mit Beleg. */
export function parameterAusRegel(regel: RegelEingang | null | undefined, material?: MaterialEingang | null): RegelWerte {
  const werte: Partial<SystemParameter> = {};
  const belege: RegelWerte["belege"] = {};
  const bereiche: RegelWerte["bereiche"] = {};
  const hinweise: string[] = [];
  if (!regel) return { werte, belege, bereiche, hinweise };
  const nimm = <K extends keyof SystemParameter>(k: K, wert: SystemParameter[K], felder: readonly string[]): void => {
    werte[k] = wert;
    const b = belegFuer(regel, felder);
    if (b) belege[k] = b;
  };
  // Deckmaß: allgemein oder je Dicke.
  let deck = mass(regel.deckmass);
  let deckFeld = "deckmass";
  const dicke = positiv(material?.dicke_mm);
  // Nennt die Regel ein Deckmaß für genau diese Schichtdicke, geht es dem allgemeinen Deckmaß vor.
  if (istObj(regel.deckmass_je_dicke_mm) && dicke != null) {
    for (const [k, v] of Object.entries(regel.deckmass_je_dicke_mm)) {
      if (Math.abs(Number(k.trim().replace(",", ".")) - dicke) < 1e-9 && mass(v)) {
        deck = mass(v);
        deckFeld = "deckmass_je_dicke_mm";
      }
    }
  }
  const db = deck ? deck.b : null;
  if (deck) {
    nimm("plattenlaenge_mm", deck.l, [deckFeld, "deckmass"]);
    nimm("plattenbreite_mm", deck.b, [deckFeld, "deckmass"]);
  }
  const kante = kanteAusText(regel.kante);
  if (kante) nimm("kante", kante, ["kante"]);
  else if (text(regel.kante)) hinweise.push(`Kante „${text(regel.kante)}“ nicht zugeordnet – bitte Nut und Feder oder stumpf wählen.`);
  const versatz = zahl(regel.mindestversatz_mm);
  if (versatz != null) nimm("plattenVersatz_mm", versatz, ["mindestversatz_mm"]);
  const minLaenge = zahl(regel.mindestlaenge_reststueck_mm);
  if (minLaenge != null) nimm("plattenMindestlaenge_mm", minLaenge, ["mindestlaenge_reststueck_mm"]);
  const rand = zahl(regel.randabstand_mm);
  if (rand != null) nimm("randabstand_mm", rand, ["randabstand_mm"]);
  const fugeB = bereichVon(regel.fugenbreite_mm);
  const fuge = fugeB ? (fugeB.min === fugeB.max ? String(fugeB.min) : `${fugeB.min ?? "?"}–${fugeB.max ?? "?"}`) : null;
  if (fugeB && ((fugeB.max ?? fugeB.min ?? 0) > 0)) hinweise.push(`Fugenbreite ${fuge} mm ist in der Regel genannt, wird im Reihenverfahren aber nicht gerechnet (Platten stoßen dicht). Für Beläge mit Fuge das einfache Raster verwenden.`);
  if (regel.kreuzfugen_erlaubt === false && versatz == null) hinweise.push("Kreuzfugen sind laut Verlegeregel nicht erlaubt, ein Mindestversatz ist aber nicht genannt – bitte eingeben.");
  // Die Leiste zur Schichtdicke (sonst die erste) – dieselbe Wahl gilt für Mengen und Zubehör.
  const gefunden = leisteAusRegel(regel, dicke);
  if (gefunden) {
    const leiste = gefunden.leiste;
    if (gefunden.hinweis) hinweise.push(gefunden.hinweis);
    const zf = (feld: string): string[] => [`zubehoer[${gefunden.index}].${feld}`];
    const b = querschnittBreite(leiste.querschnitt_mm);
    const l = positiv(leiste.laenge_mm);
    if (b != null) nimm("leistenbreite_mm", b, zf("querschnitt_mm"));
    if (l != null) nimm("leistenlaenge_mm", l, zf("laenge_mm"));
    if (b != null && l != null) nimm("mitLeisten", true, zf("art"));
    else hinweise.push(`Leiste „${text(leiste.name)}“: Breite oder Lieferlänge ist nicht genannt – Leisten werden erst gerechnet, wenn beide Werte da sind.`);
    const wand = zahl(leiste.abstand_wand_mm);
    if (wand != null) nimm("leistenWandabstand_mm", wand, zf("abstand_wand_mm"));
    // Stoßfuge: eine einzelne Zahl wird vorbelegt. Nennt der Hersteller einen BEREICH, wird keine Zahl
    // daraus gemacht – der Wert bleibt leer, der Bereich wird am Feld gezeigt, der Nutzer wählt.
    const sfB = bereichVon(leiste.stossfuge_mm);
    if (sfB && sfB.min !== null && sfB.min === sfB.max) {
      if (sfB.min >= 0) nimm("leistenStossfuge_mm", sfB.min, zf("stossfuge_mm"));
    } else if (sfB) {
      bereiche.leistenStossfuge_mm = { min: sfB.min, max: sfB.max, beleg: belegFuer(regel, zf("stossfuge_mm")) };
    }
    const ml = zahl(leiste.mindestlaenge_mm);
    if (ml != null) nimm("leistenMindestlaenge_mm", ml, zf("mindestlaenge_mm"));
    const mv = zahl(leiste.mindestversatz_mm);
    if (mv != null) nimm("leistenVersatz_mm", mv, zf("mindestversatz_mm"));
    const achse = positiv(leiste.achsabstand_mm);
    if (achse != null && db != null && b != null && Math.abs(achse - (db + b)) > 1) {
      hinweise.push(`Achsabstand der Leisten laut Verlegeregel ${achse} mm; gerechnet wird Plattenbreite + Leistenbreite = ${db + b} mm.`);
    }
    if (text(leiste.hinweis)) hinweise.push(`Leiste: ${text(leiste.hinweis)}`);
  }
  if (Array.isArray(regel.hinweise)) for (const h of regel.hinweise) if (text(h)) hinweise.push(`Verlegeregel: ${text(h)}`);
  const unsicher = unsicherText({ unsicher: regel.unsicher });
  if (unsicher) hinweise.push(`Verlegeregel unsicher: ${unsicher}`);
  return { werte, belege, bereiche, hinweise };
}

/** Neutrale Rechenwerte für leere Werte. Maße 0 = "fehlt" (der Rechenkern meldet das). */
const NEUTRAL: SystemParameter = {
  plattenlaenge_mm: 0,
  plattenbreite_mm: 0,
  kante: "nut-feder",
  mitLeisten: false,
  leistenbreite_mm: 0,
  leistenlaenge_mm: 0,
  reihenrichtung: "x",
  beginnGegenueber: false,
  randabstand_mm: 0,
  randreihenGleich: false,
  ersteReihe_mm: 0,
  randreiheMindestbreite_mm: 0,
  schmaleStreifenVermeiden: false,
  mindestStreifenbreite_mm: 0,
  plattenMindestlaenge_mm: 0,
  plattenVersatz_mm: 0,
  leistenWandabstand_mm: 0,
  leistenStossfuge_mm: 0,
  leistenMindestlaenge_mm: 0,
  leistenVersatz_mm: 0,
  saegeschnitt_mm: 0,
  resteNutzen: true,
  optimieren: false,
  leistenOptimieren: false,
  randreihenAusResten: true,
  laengsrestNutzen: false,
  verschnittzuschlag_prozent: 0,
};

/** Leere Werte, die gemeldet werden (Regeln, die das Ergebnis fachlich bestimmen). */
const MELDEN: readonly [keyof SystemParameter, string, (p: SystemParameter) => boolean][] = [
  ["plattenVersatz_mm", "Mindestversatz der Platten ist leer – gerechnet wird ohne Versatzprüfung (0 mm).", () => true],
  ["plattenMindestlaenge_mm", "Mindestlänge der Plattenstücke ist leer – gerechnet wird ohne Prüfung (0 mm).", () => true],
  ["randabstand_mm", "Randabstand ist leer – gerechnet wird ohne Randabstand (0 mm).", () => true],
  ["kante", "Kante ist nicht hinterlegt – gerechnet wird wie Nut und Feder (Reststücke passen nur mit der richtigen Seite).", () => true],
  ["leistenWandabstand_mm", "Leisten: Wandabstand ist leer – gerechnet wird mit 0 mm.", (p) => p.mitLeisten],
  ["leistenStossfuge_mm", "Leisten: Stoßfuge ist leer – gerechnet wird mit 0 mm.", (p) => p.mitLeisten],
  ["leistenMindestlaenge_mm", "Leisten: Mindestlänge ist leer – gerechnet wird ohne Prüfung (0 mm).", (p) => p.mitLeisten],
  ["leistenVersatz_mm", "Leisten: Mindestversatz der Stöße ist leer – gerechnet wird ohne Prüfung (0 mm).", (p) => p.mitLeisten],
];

/** Werte, bei denen eine Abweichung der gewählten Voreinstellung von der Regel gemeldet wird. */
const VERGLEICHEN: readonly (keyof SystemParameter)[] = [
  "plattenlaenge_mm",
  "plattenbreite_mm",
  "plattenVersatz_mm",
  "plattenMindestlaenge_mm",
  "randabstand_mm",
  "leistenbreite_mm",
  "leistenlaenge_mm",
  "leistenWandabstand_mm",
  "leistenStossfuge_mm",
  "leistenMindestlaenge_mm",
  "leistenVersatz_mm",
];

/**
 * Parameter für einen Plan aus Regelsatz, gewählter Voreinstellung und eigenen Eingaben.
 * @param regel  Regelsatz der Verlegeregeln oder null (keiner zugeordnet)
 * @param wahl   id einer Voreinstellung oder { voreinstellung, eigene }; fehlt = reiner Vorschlag aus der Regel
 * @param material  Format des Materials (Ersatz für ein fehlendes Deckmaß) und Schichtdicke
 */
export function vorgabenAusRegel(regel: RegelEingang | null | undefined, wahl?: Partial<SystemWahl> | string | null, material?: MaterialEingang | null): SystemVorgaben {
  const w: Partial<SystemWahl> = typeof wahl === "string" ? { voreinstellung: wahl } : (wahl ?? {});
  const vor = voreinstellung(w.voreinstellung ?? null);
  const eigene = w.eigene ?? {};
  const ausRegel = parameterAusRegel(regel, material);
  const parameter = { ...NEUTRAL } as SystemParameter;
  const herkunft = {} as Record<keyof SystemParameter, WertHerkunft>;
  const belege: SystemVorgaben["belege"] = {};
  const leer: (keyof SystemParameter)[] = [];
  const setze = <K extends keyof SystemParameter>(k: K, wert: SystemParameter[K], h: WertHerkunft): void => {
    parameter[k] = wert;
    herkunft[k] = h;
  };
  const allgemein = GRUNDEINSTELLUNG as Partial<SystemParameter>;
  const fl = positiv(material?.format?.l_mm);
  const fb = positiv(material?.format?.b_mm);
  const format: Partial<SystemParameter> = fl != null && fb != null ? { plattenlaenge_mm: fl, plattenbreite_mm: fb } : {};
  for (const k of PARAMETER_SCHLUESSEL) {
    if (eigene[k] !== undefined && eigene[k] !== null) setze(k, eigene[k] as never, "eigene Eingabe");
    else if (vor) setze(k, vor.parameter[k] as never, "aus planer.html");
    else if (ausRegel.werte[k] !== undefined) {
      const b = ausRegel.belege[k];
      setze(k, ausRegel.werte[k] as never, b ? "Hersteller (Beleg)" : "Hersteller (ohne Beleg)");
      if (b) belege[k] = b;
    } else if (format[k] !== undefined) setze(k, format[k] as never, "Material (Format)");
    else if (allgemein[k] !== undefined) setze(k, allgemein[k] as never, "aus planer.html");
    else {
      herkunft[k] = "ohne Vorgabe";
      leer.push(k);
    }
  }
  // Erste Reihe ohne eigene Angabe und ohne Voreinstellung: volle Plattenbreite (Folge des Plattenmaßes, keine Vorgabe).
  if (herkunft.ersteReihe_mm === "ohne Vorgabe" && parameter.plattenbreite_mm > 0) parameter.ersteReihe_mm = parameter.plattenbreite_mm;

  const hinweise: string[] = [];
  if (!(parameter.plattenlaenge_mm > 0) || !(parameter.plattenbreite_mm > 0)) hinweise.push("Plattenmaß fehlt – bitte Länge und Breite eingeben oder eine Voreinstellung wählen.");
  else if (herkunft.plattenlaenge_mm === "Material (Format)") hinweise.push("Plattenmaß aus dem Format des Materials; ein Deckmaß ist nicht belegt (bei Nut und Feder bitte prüfen).");
  for (const [k, text, gilt] of MELDEN) {
    if (herkunft[k] !== "ohne Vorgabe" || !gilt(parameter)) continue;
    const b = ausRegel.bereiche[k];
    // Der Hersteller nennt einen Bereich: Es wird nichts daraus gewählt, das Feld bleibt leer.
    if (b) hinweise.push(`${PARAMETER_NAME[k]} ist leer – der Hersteller nennt ${bereichMm(b)}${b.beleg ? ` (Beleg ${b.beleg.nr})` : ""}; bitte einen Wert wählen. Bis dahin wird mit 0 mm gerechnet.`);
    else hinweise.push(text);
  }
  // Wirksamer Wert (eigene Eingabe oder Voreinstellung) außerhalb des Herstellerbereichs: melden, nicht sperren.
  const vorgabenBisher = { parameter, herkunft, leer, bereiche: ausRegel.bereiche };
  for (const k of Object.keys(ausRegel.bereiche) as (keyof SystemParameter)[]) {
    if (k.startsWith("leisten") && !parameter.mitLeisten) continue;
    const t = bereichAbweichung(vorgabenBisher, k);
    if (t) hinweise.push(t);
  }
  if (vor) {
    hinweise.push(`Voreinstellung „${vor.name}“ aus planer.html: eigene Einstellungen aus dem früheren Planer, keine geprüfte Herstellerangabe (dort vermerkt: ${vor.vermerk}).`);
    for (const k of VERGLEICHEN) {
      const r = ausRegel.werte[k];
      if (typeof r === "number" && herkunft[k] === "aus planer.html" && Math.abs((parameter[k] as number) - r) > 1e-9) {
        hinweise.push(`${PARAMETER_NAME[k]}: Voreinstellung ${parameter[k]} mm weicht von der Verlegeregel ab (${r} mm).`);
      }
    }
  }
  hinweise.push(...ausRegel.hinweise);

  let grenzen: Pruefgrenzen | null = vor ? vor.grenzen : null;
  if (!grenzen && regel) {
    const g: Pruefgrenzen = {
      quelle: "Verlegeregel" + (regel.produkt ? ` ${regel.produkt}` : ""),
      randabstand_mm: null,
      leistenStossfuge_mm: null,
      leistenWandabstandMin_mm: ausRegel.werte.leistenWandabstand_mm ?? null,
      plattenVersatzMin_mm: ausRegel.werte.plattenVersatz_mm ?? null,
      plattenVersatzIstAnnahme: false,
      leistenVersatzMin_mm: ausRegel.werte.leistenVersatz_mm ?? null,
      leistenJeM2: null,
    };
    if (g.leistenWandabstandMin_mm != null || g.plattenVersatzMin_mm != null || g.leistenVersatzMin_mm != null) grenzen = g;
  }
  const leiste = leisteAusRegel(regel, material?.dicke_mm)?.leiste ?? null;
  return {
    parameter,
    herkunft,
    belege,
    leer,
    grenzen,
    hinweise,
    leiste: leiste ? { name: text(leiste.name) || "Leiste", materialId: text(leiste.material_id) || null } : null,
    bereiche: ausRegel.bereiche,
  };
}

/** Herstellerbereich eines Werts für die Anzeige am Feld: "Hersteller: 1 bis 5 mm (Beleg 8)"; null = kein Bereich. */
export function bereichHerkunftText(v: Pick<SystemVorgaben, "bereiche">, k: keyof SystemParameter): string | null {
  const b = v.bereiche[k];
  if (!b) return null;
  return `Hersteller: ${bereichMm(b)} (${b.beleg ? `Beleg ${b.beleg.nr}` : "ohne Beleg – bitte in der Verarbeitungsanleitung prüfen"})`;
}

/**
 * Text, wenn der wirksame Wert außerhalb des Herstellerbereichs liegt (nur ein Hinweis, keine Sperre);
 * null, wenn es keinen Bereich gibt, der Wert leer ist oder er im Bereich liegt.
 */
export function bereichAbweichung(v: Pick<SystemVorgaben, "parameter" | "herkunft" | "leer" | "bereiche">, k: keyof SystemParameter): string | null {
  const b = v.bereiche[k];
  const wert = v.parameter[k];
  if (!b || v.leer.includes(k) || typeof wert !== "number") return null;
  if ((b.min === null || wert >= b.min - 1e-9) && (b.max === null || wert <= b.max + 1e-9)) return null;
  return `${PARAMETER_NAME[k]}: ${wert} mm (${v.herkunft[k]}) liegt außerhalb der Herstellerangabe ${bereichMm(b)}${b.beleg ? ` (Beleg ${b.beleg.nr})` : ""}.`;
}

/** Herkunft eines Werts als Text für die Anzeige, mit Belegnummer: "Hersteller (Beleg 2)". */
export function herkunftText(v: Pick<SystemVorgaben, "herkunft" | "belege">, k: keyof SystemParameter): string {
  const h = v.herkunft[k];
  if (h === "Hersteller (Beleg)") return `Hersteller (Beleg ${v.belege[k]?.nr ?? "?"})`;
  return h;
}

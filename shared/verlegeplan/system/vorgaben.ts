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
import { belegeFuerFeld, bereichVon, unsicherText, type Verlegeregel, type VerlegeregelBeleg, type VerlegeregelZubehoer } from "../../verlegeregeln.ts";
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
 * `stossfuge_mm`, `mindestlaenge_mm`, `mindestversatz_mm`, `material_id`.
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
  /** Leiste aus dem Zubehör der Regel (Name und – falls geführt – Material), sonst null. */
  leiste: { name: string; materialId: string | null } | null;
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

/** Kantenangabe (Freitext) auf die beiden Fälle des Rechenkerns abbilden; null = nicht erkennbar. */
export function kanteAusText(wert: unknown): Kantenart | null {
  const t = text(wert).toLowerCase();
  if (!t) return null;
  if (t.includes("stumpf")) return "stumpf";
  if (t.includes("nut") || t.includes("feder") || t.includes("falz") || /^n\s*[+&\/-]?\s*f$/.test(t)) return "nut-feder";
  return null;
}

/** Erste Leiste im Zubehör der Regel, mit ihrer Stelle in `zubehoer`. */
export function leisteAusRegel(regel: RegelEingang | null | undefined): { index: number; leiste: RegelZubehoer } | null {
  const z = regel?.zubehoer;
  if (!Array.isArray(z)) return null;
  const index = z.findIndex((x) => istObj(x) && text(x["art"]).toLowerCase() === "leiste");
  return index >= 0 ? { index, leiste: z[index]! } : null;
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
  hinweise: string[];
}

/** Werte, die die Regel nennt (nur vorhandene; nichts wird angenommen), je mit Beleg. */
export function parameterAusRegel(regel: RegelEingang | null | undefined, material?: MaterialEingang | null): RegelWerte {
  const werte: Partial<SystemParameter> = {};
  const belege: RegelWerte["belege"] = {};
  const hinweise: string[] = [];
  if (!regel) return { werte, belege, hinweise };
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
  const gefunden = leisteAusRegel(regel);
  if (gefunden) {
    const leiste = gefunden.leiste;
    const zf = (feld: string): string[] => [`zubehoer[${gefunden.index}].${feld}`];
    const b = querschnittBreite(leiste.querschnitt_mm);
    const l = positiv(leiste.laenge_mm);
    if (b != null) nimm("leistenbreite_mm", b, zf("querschnitt_mm"));
    if (l != null) nimm("leistenlaenge_mm", l, zf("laenge_mm"));
    if (b != null && l != null) nimm("mitLeisten", true, zf("art"));
    else hinweise.push(`Leiste „${text(leiste.name)}“: Breite oder Lieferlänge ist nicht genannt – Leisten werden erst gerechnet, wenn beide Werte da sind.`);
    const wand = zahl(leiste.abstand_wand_mm);
    if (wand != null) nimm("leistenWandabstand_mm", wand, zf("abstand_wand_mm"));
    const sf = zahl(leiste.stossfuge_mm);
    if (sf != null) nimm("leistenStossfuge_mm", sf, zf("stossfuge_mm"));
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
  return { werte, belege, hinweise };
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
  for (const [k, text, gilt] of MELDEN) if (herkunft[k] === "ohne Vorgabe" && gilt(parameter)) hinweise.push(text);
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
  const leiste = leisteAusRegel(regel)?.leiste ?? null;
  return {
    parameter,
    herkunft,
    belege,
    leer,
    grenzen,
    hinweise,
    leiste: leiste ? { name: text(leiste.name) || "Leiste", materialId: text(leiste.material_id) || null } : null,
  };
}

/** Herkunft eines Werts als Text für die Anzeige, mit Belegnummer: "Hersteller (Beleg 2)". */
export function herkunftText(v: Pick<SystemVorgaben, "herkunft" | "belege">, k: keyof SystemParameter): string {
  const h = v.herkunft[k];
  if (h === "Hersteller (Beleg)") return `Hersteller (Beleg ${v.belege[k]?.nr ?? "?"})`;
  return h;
}

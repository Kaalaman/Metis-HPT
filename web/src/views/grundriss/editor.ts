import type { Form } from "../../../../shared/ausbau/form.ts";
/**
 * Zustand und Bedienlogik des Grundriss-Editors (ohne JSX): aktives Werkzeug,
 * Vorgaben, Wandkette, Vorschau, Ziehen, Tastatur. Die drei Spalten lesen die
 * Signale hier; gespeichert wird ausschließlich über `fuehreAus` (daten.ts).
 *
 * Vorschau und Ziehen leben nur lokal (Signale `zeiger`, `ziehSkizze`); gesendet
 * wird erst beim Klick bzw. beim Loslassen.
 */
import { computed, signal } from "@preact/signals";
import type { ElementOp } from "../../../../shared/element.ts";
import {
  abstand,
  applyOps,
  bedingungAnlegen,
  cross,
  fange,
  fangeRaster,
  fangKontext,
  linieEnden,
  linieWinkel,
  loeschen,
  massAendern,
  massAnlegen,
  massIstwert,
  normWinkel,
  objektDrehen,
  objektSetzen,
  objektVerschieben,
  oeffnungEinpassen,
  oeffnungGeometrie,
  oeffnungSetzen,
  oeffnungVerschieben,
  projektionAufStrecke,
  abstandZurGeradeMitVorzeichen,
  richtungGrad,
  sub,
  waende,
  wandSeiteUmkehren,
  type FangErgebnis,
  type FangOptionen,
  type MassArt,
  type MassData,
  type ObjektArt,
  type ObjektData,
  type OeffnungArt,
  type OeffnungData,
  type OeffnungGeometrie,
  type Sketch,
  type Vec,
  type WandBezug,
} from "../../../../shared/sketch/index.ts";
import { auswahl, geschossId, setzeAuswahl, werte, zeichnen } from "../../state.ts";
import { wandDickeVorgabe, type WandArt } from "../../werte.ts";
import { toast } from "../../ui/toast.tsx";
import {
  beschaeftigt,
  brauchtLoeser,
  fuehreAus,
  geladenerSolver,
  ladeSolver,
  loeseVorschau,
  meldung,
  raeume,
  rueckgaengig,
  skizze,
  verlaufInfo,
  wiederholen,
} from "./daten.ts";
import { eingabeLeer, eingabeTaste, eingabeWerte, LEERE_EINGABE, zielAusEingabe, type MassEingabe } from "./eingabe.ts";
import type { Treffer } from "./GrundrissEbene.tsx";
import { skizzenBox } from "./kamera.ts";
import { versatzAus } from "./masslage.ts";
import { ketteAktiv, kettenPunkte, kettenStart, ketteUmkehren, LEERE_KETTE, setzePunkt, vorschauSeite, type Kette, type KettenPunkt } from "./wandwerkzeug.ts";
import { erzeugeAnsicht, tipptInFeld, zeigeAlles, type ZeigerInfo } from "./Zeichenflaeche.tsx";
import type { Werkzeug } from "./werkzeuge.ts";
import { einheitFuer } from "../../ui/einheit.ts";

// ---------------------------------------------------------------- Werkzeuge und Vorgaben

export { WERKZEUGE, type Werkzeug } from "./werkzeuge.ts";

export const werkzeug = signal<Werkzeug>("auswahl");
export const ansicht = erzeugeAnsicht();

const OBJEKT_ARTEN: readonly ObjektArt[] = ["moebel", "treppe", "kamin", "schacht"];
export const istObjektWerkzeug = (w: Werkzeug): w is ObjektArt => (OBJEKT_ARTEN as readonly string[]).includes(w);

export interface Vorgaben {
  wand: {
    /** Außen- oder Innenwand: wählt die Dicke aus den Einstellungen. */
    art: WandArt;
    /** Eigene Dicke im Werkzeug; null = Vorgabe der Wandart aus den Einstellungen. */
    dicke_cm: number | null;
    hoehe_cm: number | null;
    /** null = Maßbezug aus den Einstellungen. */
    bezug: WandBezug | null;
  };
  tuer: { breite_cm: number; hoehe_cm: number };
  fenster: { breite_cm: number; hoehe_cm: number; bruestung_cm: number };
  objekt: Record<ObjektArt, ObjektVorgabe>;
}

/**
 * Startwerte für ein Objekt. Beim Möbel kommen sie meist aus einem Eintrag der Bibliothek
 * („Einrichtung“): dann stehen dessen Kennung, Symbol und Höhe mit dabei und werden beim
 * Setzen ins Objekt kopiert.
 */
export interface ObjektVorgabe {
  name: string;
  breite_cm: number;
  tiefe_cm: number;
  vorlageId?: string | null;
  symbol?: string | null;
  hoehe_cm?: number | null;
  /** 3D-Form der Vorlage (shared/ausbau/form.ts). */
  form?: Form | null;
}

/** Startwerte für neue Bauteile. Reine Eingabe-Vorgaben, links beim Werkzeug änderbar. */
export const vorgaben = signal<Vorgaben>({
  wand: { art: "aussen", dicke_cm: null, hoehe_cm: null, bezug: null },
  tuer: { breite_cm: 90, hoehe_cm: 200 },
  fenster: { breite_cm: 120, hoehe_cm: 120, bruestung_cm: 90 },
  objekt: {
    moebel: { name: "Möbel", breite_cm: 100, tiefe_cm: 60 },
    treppe: { name: "Treppe", breite_cm: 100, tiefe_cm: 250 },
    kamin: { name: "Ofen/Kamin", breite_cm: 40, tiefe_cm: 40 },
    schacht: { name: "Schacht", breite_cm: 40, tiefe_cm: 40 },
  },
});

export function setzeVorgaben(teil: Partial<Vorgaben>): void {
  vorgaben.value = { ...vorgaben.peek(), ...teil };
}

export const wandBezug = computed<WandBezug>(() => vorgaben.value.wand.bezug ?? zeichnen.value.massbezug);
/** Dicke der nächsten Wand: eigene Eingabe, sonst Vorgabe für Außen- bzw. Innenwand aus den Einstellungen. */
export const wandDicke = computed<number>(() => wandDickeVorgabe(werte.value, vorgaben.value.wand.art, vorgaben.value.wand.dicke_cm));

// ---------------------------------------------------------------- Auswahl

/**
 * Ausgewählter Raum (`RaumInfo.id`). Unbenannte Räume sind keine Elemente und
 * stehen deshalb nicht in `state.auswahl`; benannte stehen in beiden.
 */
export const raumAuswahl = signal<string | null>(null);

/** Alles Ausgewählte für die Darstellung. */
export const auswahlMenge = computed<ReadonlySet<string>>(() => {
  const m = new Set(auswahl.value);
  const r = raumAuswahl.value;
  if (r) m.add(r);
  return m;
});

export function waehle(ids: readonly string[], raum: string | null = null): void {
  raumAuswahl.value = raum;
  setzeAuswahl(ids);
}

export function waehleRaum(raumId: string): void {
  const r = raeume.peek().find((x) => x.id === raumId);
  if (!r) return;
  waehle(r.element ? [r.element.id] : [], r.id);
}

function waehleTreffer(t: Treffer | null, dazu: boolean): void {
  if (!t) {
    if (!dazu) waehle([]);
    return;
  }
  if (t.art === "raum") {
    waehleRaum(t.id);
    return;
  }
  const id = t.id;
  if (!dazu) {
    waehle([id]);
    return;
  }
  const alt = auswahl.peek();
  waehle(alt.includes(id) ? alt.filter((x) => x !== id) : [...alt, id]);
}

export async function loescheAuswahl(): Promise<void> {
  const ids = auswahl.peek();
  if (ids.length === 0) return;
  const ops = loeschen(skizze.peek(), ids);
  if (await fuehreAus(ids.length === 1 ? "Löschen" : `${ids.length} Teile löschen`, ops, { loesen: false })) waehle([]);
}

// ---------------------------------------------------------------- Zeiger, Fang, Vorschau

/** Letzte Lage des Zeigers im Modell; `drin` = über der Zeichenfläche. */
export const zeiger = signal<{ modell: Vec; alt: boolean; drin: boolean } | null>(null);

export const kette = signal<Kette>(LEERE_KETTE);
/** Vorgabe der Wandseite bzw. die mit der Leertaste gewählte. -1 passt zum Zeichnen im Uhrzeigersinn. */
export const wandSeite = signal<1 | -1>(-1);
export const eingabe = signal<MassEingabe>(LEERE_EINGABE);

function fangOptionen(alt: boolean): FangOptionen {
  const e = zeichnen.value;
  return {
    aktiv: !alt,
    raster_cm: e.raster_cm,
    radius_cm: 10 / ansicht.zoom.value,
    winkelSchritt_grad: e.winkelfang_grad,
  };
}

export interface WandZiel {
  /** Startpunkt der nächsten Linie; null vor dem ersten Klick. */
  start: Vec | null;
  fang: FangErgebnis;
  /** Punkt, der beim Klick gesetzt wird. */
  punkt: Vec;
  /** true = Länge oder Winkel sind eingetippt; der Fang gilt dann nur für die Richtung. */
  getippt: boolean;
  seite: 1 | -1;
  laenge: number;
  winkel: number;
}

/** Wohin die nächste Wand/Hilfslinie ginge (für Vorschau und Klick). */
export const wandZiel = computed<WandZiel | null>(() => {
  const w = werkzeug.value;
  const z = zeiger.value;
  if (!z || (w !== "wand" && w !== "hilfslinie")) return null;
  const s = skizze.value;
  const k = kette.value;
  const start = kettenStart(s, k);
  const fang = fange(z.modell, fangKontext(s, start ?? undefined), fangOptionen(z.alt));
  const e = eingabe.value;
  const getippt = start !== null && !eingabeLeer(e);
  const punkt = start && getippt ? zielAusEingabe(start, fang.punkt, e, einheitFuer("laenge").faktor) : fang.punkt;
  const d = start ? sub(punkt, start) : { x: 0, y: 0 };
  return {
    start,
    fang,
    punkt,
    getippt,
    seite: vorschauSeite(s, k, punkt, wandSeite.value),
    laenge: start ? abstand(start, punkt) : 0,
    winkel: start && abstand(start, punkt) > 1e-9 ? richtungGrad(d) : 0,
  };
});

export interface OeffnungZiel {
  wandId: string;
  daten: Omit<OeffnungData, "geschossId">;
  geometrie: OeffnungGeometrie;
}

/** Nächste Wand unter dem Cursor und die Lage einer Öffnung der Breite `breite` darauf. */
function oeffnungAufWand(s: Sketch, cursor: Vec, breite: number, alt: boolean, nurWand?: string): { wandId: string; abstand_cm: number; seite: 1 | -1 } | null {
  const reichweite = 14 / ansicht.zoom.peek();
  let best: { wandId: string; d: number; t: number; lang: number; seite: 1 | -1 } | null = null;
  for (const w of waende(s)) {
    if (nurWand !== undefined && w.id !== nurWand) continue;
    const e = linieEnden(s, w.id);
    if (!e || !w.data.wand) continue;
    const pr = projektionAufStrecke(cursor, e.a, e.b);
    const grenze = nurWand !== undefined ? Infinity : w.data.wand.dicke_cm + reichweite;
    if (pr.abstand > grenze || (best && pr.abstand >= best.d)) continue;
    best = { wandId: w.id, d: pr.abstand, t: pr.t, lang: abstand(e.a, e.b), seite: abstandZurGeradeMitVorzeichen(cursor, e.a, e.b) >= 0 ? 1 : -1 };
  }
  if (!best) return null;
  let roh = best.t * best.lang - breite / 2;
  const raster = zeichnen.peek().raster_cm;
  if (!alt && raster > 0) roh = Math.round(roh / raster) * raster;
  return { wandId: best.wandId, abstand_cm: oeffnungEinpassen(roh, breite, best.lang), seite: best.seite };
}

export const oeffnungZiel = computed<OeffnungZiel | null>(() => {
  const w = werkzeug.value;
  const z = zeiger.value;
  if (!z || (w !== "tuer" && w !== "fenster")) return null;
  void ansicht.zoom.value;
  void vorgaben.value;
  return oeffnungBei(skizze.value, w, z.modell, z.alt);
});

/** Tür oder Fenster mit den Vorgaben an der Wand bei `cursor` (mit `nurWand` an genau dieser Wand). */
function oeffnungBei(s: Sketch, art: OeffnungArt, cursor: Vec, alt: boolean, nurWand?: string): OeffnungZiel | null {
  const v = vorgaben.peek();
  const breite = art === "tuer" ? v.tuer.breite_cm : v.fenster.breite_cm;
  const ort = oeffnungAufWand(s, cursor, breite, alt, nurWand);
  if (!ort) return null;
  const linie = s.linien.get(ort.wandId);
  const e = linieEnden(s, ort.wandId);
  if (!linie?.data.wand || !e) return null;
  const daten: Omit<OeffnungData, "geschossId"> = {
    wandId: ort.wandId,
    art,
    abstand_cm: ort.abstand_cm,
    breite_cm: breite,
    hoehe_cm: art === "tuer" ? v.tuer.hoehe_cm : v.fenster.hoehe_cm,
    bruestung_cm: art === "tuer" ? null : v.fenster.bruestung_cm,
    aufschlag: art === "tuer" ? ort.seite : 0,
  };
  return { wandId: ort.wandId, daten, geometrie: oeffnungGeometrie(e.a, e.b, linie.data.wand, { ...daten, geschossId: s.geschossId }) };
}

/** Felder aus der Bibliothek, die ein neues Objekt mitbekommt (nur gesetzte Werte; Symbol nur bei Möbeln). */
export function objektVorlageDaten(art: ObjektArt, v: ObjektVorgabe): Pick<ObjektData, "vorlageId" | "symbol" | "hoehe_cm" | "form"> {
  const d: Pick<ObjektData, "vorlageId" | "symbol" | "hoehe_cm" | "form"> = {};
  if (v.vorlageId) d.vorlageId = v.vorlageId;
  if (v.form) d.form = v.form;
  if (art === "moebel" && v.symbol) d.symbol = v.symbol;
  if (v.hoehe_cm != null && v.hoehe_cm > 0) d.hoehe_cm = v.hoehe_cm;
  return d;
}

/** Wo ein Objekt abgesetzt würde. */
export const objektZiel = computed<Vec | null>(() => {
  const w = werkzeug.value;
  const z = zeiger.value;
  if (!z || !istObjektWerkzeug(w)) return null;
  return z.alt ? z.modell : fangeRaster(z.modell, zeichnen.value.raster_cm);
});

/** Erstes angeklicktes Teil im Maß-Werkzeug. */
export const massAnfang = signal<Treffer | null>(null);
/** Maß, dessen Wert-Feld rechts den Fokus bekommen soll (gerade angelegt). */
export const fokusMass = signal<string | null>(null);

// ---------------------------------------------------------------- Ziehen (Auswahl-Werkzeug)

/** Vorläufige Skizze während des Ziehens; null = es wird nicht gezogen. */
export const ziehSkizze = signal<Sketch | null>(null);
/** Fang beim Ziehen eines Punkts (für die Anzeige). */
export const ziehFang = signal<FangErgebnis | null>(null);

interface Druck {
  treffer: Treffer | null;
  start: Vec;
  startPx: Vec;
  dazu: boolean;
  bewegt: boolean;
  ops: ElementOp[];
  name: string;
  /** Endpunkt, auf den ein gezogener Punkt gefangen wurde. */
  aufPunkt?: string;
}

let druck: Druck | null = null;
let bild = 0;
let letzter: ZeigerInfo | null = null;

function zieheWeiter(): void {
  bild = 0;
  const d = druck;
  const z = letzter;
  if (!d || !z || !d.treffer || !d.bewegt) return;
  const s = skizze.peek();
  const alt = z.ev.altKey;
  const raster = zeichnen.peek().raster_cm;
  const delta = sub(z.modell, d.start);
  const t = d.treffer;
  let ops: ElementOp[] | null = null;
  delete d.aufPunkt;

  if (t.art === "punkt") {
    const fang = fange(z.modell, fangKontext(s, undefined, new Set([t.id])), fangOptionen(alt));
    ziehFang.value = fang;
    const r = loeseVorschau(s, { ziehen: [{ punktId: t.id, x: fang.punkt.x, y: fang.punkt.y }] });
    if (r?.angewendet) {
      ops = r.ops;
      if (fang.art === "endpunkt" && fang.punktId !== undefined) d.aufPunkt = fang.punktId;
    }
    d.name = "Punkt ziehen";
  } else if (t.art === "wand" || t.art === "hilfslinie") {
    const l = s.linien.get(t.id);
    const e = linieEnden(s, t.id);
    if (l && e) {
      let v = delta;
      if (!alt) v = sub(fangeRaster({ x: e.a.x + delta.x, y: e.a.y + delta.y }, raster), e.a);
      const r = loeseVorschau(s, {
        ziehen: [
          { punktId: l.data.a, x: e.a.x + v.x, y: e.a.y + v.y },
          { punktId: l.data.b, x: e.b.x + v.x, y: e.b.y + v.y },
        ],
      });
      if (r?.angewendet) ops = r.ops;
    }
    d.name = t.art === "wand" ? "Wand verschieben" : "Hilfslinie verschieben";
  } else if (t.art === "objekt") {
    const o = s.objekte.get(t.id);
    if (o) {
      let ziel = { x: o.data.x + delta.x, y: o.data.y + delta.y };
      if (!alt) ziel = fangeRaster(ziel, raster);
      ops = objektVerschieben(s, t.id, ziel.x, ziel.y);
    }
    d.name = "Objekt verschieben";
  } else if (t.art === "drehgriff") {
    const o = s.objekte.get(t.id);
    if (o && abstand(z.modell, o.data) > 1e-6) {
      const absolut = richtungGrad(sub(z.modell, o.data)) + 90;
      const basis = o.data.bezugWandId ? (linieWinkel(s, o.data.bezugWandId) ?? 0) : 0;
      ops = objektDrehen(s, t.id, normWinkel(absolut - basis), alt ? undefined : 15);
    }
    d.name = "Objekt drehen";
  } else if (t.art === "oeffnung") {
    const o = s.oeffnungen.get(t.id);
    if (o) {
      const ort = oeffnungAufWand(s, z.modell, o.data.breite_cm, alt) ?? oeffnungAufWand(s, z.modell, o.data.breite_cm, alt, o.data.wandId);
      if (ort) ops = oeffnungVerschieben(s, t.id, { wandId: ort.wandId, abstand_cm: ort.abstand_cm });
    }
    d.name = "Öffnung verschieben";
  } else if (t.art === "mass") {
    const m = s.masse.get(t.id);
    const v = m ? versatzAus(s, m.data, z.modell) : null;
    if (m && v !== null) ops = massAendern(s, t.id, { versatz: Math.round(v * 10) / 10 });
    d.name = "Maßlinie verschieben";
  }

  if (ops) {
    d.ops = ops;
    ziehSkizze.value = ops.length ? applyOps(s, ops) : null;
  }
}

const ZIEHBAR = new Set(["punkt", "wand", "hilfslinie", "objekt", "drehgriff", "oeffnung", "mass"]);

function auswahlAb(z: ZeigerInfo, t: Treffer | null): void {
  const dazu = z.ev.shiftKey || z.ev.ctrlKey || z.ev.metaKey;
  druck = { treffer: t, start: z.modell, startPx: z.bildschirm, dazu, bewegt: false, ops: [], name: "" };
  // Sofort wählen, damit sich ein noch nicht gewähltes Teil ohne zweiten Klick ziehen lässt.
  if (t && !dazu && t.art !== "drehgriff" && !auswahlMenge.peek().has(t.id)) waehleTreffer(t, false);
  if (t && ZIEHBAR.has(t.art) && brauchtLoeser(skizze.peek())) void ladeSolver().catch(() => undefined);
}

function auswahlBewegt(z: ZeigerInfo): void {
  const d = druck;
  if (!d) return;
  letzter = z;
  if (!d.bewegt) {
    if (Math.hypot(z.bildschirm.x - d.startPx.x, z.bildschirm.y - d.startPx.y) < 4) return;
    if (!d.treffer || !ZIEHBAR.has(d.treffer.art) || beschaeftigt.peek()) return;
    d.bewegt = true;
  }
  if (!bild) bild = requestAnimationFrame(zieheWeiter);
}

async function auswahlAuf(z: ZeigerInfo): Promise<void> {
  const d = druck;
  if (!d) return;
  if (d.bewegt) {
    // Letzte Lage noch einrechnen, falls das Bild dazu noch aussteht.
    letzter = z;
    if (bild) cancelAnimationFrame(bild);
    zieheWeiter();
  }
  druck = null;
  ziehFang.value = null;
  if (!d.bewegt) {
    if (d.treffer?.art !== "drehgriff") waehleTreffer(d.treffer, d.dazu);
    return;
  }
  let ops = d.ops;
  let opt: Parameters<typeof fuehreAus>[2] = { loesen: false };
  const t = d.treffer;
  if (ops.length && t?.art === "punkt" && d.aufPunkt && zeichnen.peek().autoBedingungen) {
    // Auf einen anderen Endpunkt gezogen: die beiden Punkte bleiben zusammen.
    const b = bedingungAnlegen(skizze.peek(), { art: "deckungsgleich", refs: [t.id, d.aufPunkt], auto: true });
    ops = [...ops, ...b.ops];
    opt = { autoIds: [b.id] };
  }
  if (ops.length) await fuehreAus(d.name, ops, opt);
  ziehSkizze.value = null;
}

// ---------------------------------------------------------------- Wand / Hilfslinie

function kettenVorgabe() {
  const v = vorgaben.peek().wand;
  return {
    art: werkzeug.peek() === "hilfslinie" ? ("hilfslinie" as const) : ("wand" as const),
    wand: { dicke_cm: wandDicke.peek(), hoehe_cm: v.hoehe_cm, bezug: wandBezug.peek(), seite: wandSeite.peek() },
    autoBedingungen: zeichnen.peek().autoBedingungen,
  };
}

async function setzeKettenPunkt(): Promise<void> {
  const ziel = wandZiel.peek();
  if (!ziel || beschaeftigt.peek()) return;
  const punkt: KettenPunkt = { x: ziel.punkt.x, y: ziel.punkt.y };
  if (!ziel.getippt) punkt.fang = ziel.fang;
  const vorgabe = kettenVorgabe();
  const schritt = setzePunkt(skizze.peek(), kette.peek(), punkt, vorgabe);
  if (schritt.ops.length === 0) {
    kette.value = schritt.kette;
    return;
  }
  const ok = await fuehreAus(vorgabe.art === "wand" ? "Wand zeichnen" : "Hilfslinie zeichnen", schritt.ops, { autoIds: schritt.autoIds });
  if (!ok) return;
  kette.value = schritt.geschlossen ? LEERE_KETTE : schritt.kette;
  eingabe.value = LEERE_EINGABE;
}

export function beendeKette(): void {
  kette.value = LEERE_KETTE;
  eingabe.value = LEERE_EINGABE;
}

/**
 * Rücktaste beim Zeichnen (wie bei einer Aussparung in der Fläche): die letzte Linie der Kette
 * zurücknehmen; ihr Anfang bleibt der Punkt, an dem weitergezeichnet wird.
 */
export function nimmLetztenPunkt(): void {
  const k = kette.peek();
  if (k.linieIds.length === 0) {
    beendeKette();
    return;
  }
  if (beschaeftigt.peek()) return;
  // Nur, wenn der letzte Schritt im Verlauf genau diese Linie ist (sonst nähme Rückgängig etwas anderes zurück).
  const v = verlaufInfo();
  if (v.undo !== "Wand zeichnen" && v.undo !== "Hilfslinie zeichnen") {
    toast("Die letzte Linie lässt sich hier nicht zurücknehmen. Strg+Z macht den letzten Schritt rückgängig.");
    return;
  }
  const erster = kettenPunkte(skizze.peek(), k)[0];
  const ersterId = k.punktIds[0];
  if (rueckgaengig() === null) return;
  const linieIds = k.linieIds.slice(0, -1);
  if (linieIds.length > 0) {
    kette.value = { ...k, punktIds: k.punktIds.slice(0, -1), linieIds };
  } else if (erster) {
    // Zurück zum ersten Klick: Lag er auf einem vorhandenen Punkt, wird dieser wieder angeschlossen.
    const anfang: KettenPunkt = { x: erster.x, y: erster.y };
    if (ersterId !== undefined && skizze.peek().punkte.has(ersterId)) anfang.fang = { punkt: erster, art: "endpunkt", punktId: ersterId, hilfslinien: [] };
    kette.value = { ...LEERE_KETTE, anfang, handSeite: k.handSeite };
  } else beendeKette();
  eingabe.value = LEERE_EINGABE;
}

/** Leertaste: im Wand-Werkzeug die Seite umkehren (auch der schon gezeichneten Kette), sonst die der gewählten Wände. */
export function leertaste(): void {
  const s = skizze.peek();
  if (werkzeug.peek() === "wand") {
    const jetzt = wandZiel.peek()?.seite ?? wandSeite.peek();
    const neu: 1 | -1 = jetzt === 1 ? -1 : 1;
    wandSeite.value = neu;
    const r = ketteUmkehren(s, kette.peek(), neu);
    kette.value = r.kette;
    if (r.ops.length) void fuehreAus("Wandseite umkehren", r.ops, { loesen: false });
    return;
  }
  if (werkzeug.peek() === "auswahl") {
    const ops = auswahl.peek().flatMap((id) => wandSeiteUmkehren(s, id));
    if (ops.length) void fuehreAus("Wandseite umkehren", ops, { loesen: false });
  }
}

// ---------------------------------------------------------------- Maß anlegen

/** Maß anlegen. Wäre es überzählig, entsteht ein Anzeigemaß (nichts wird still überbestimmt). */
export async function legeMassAn(art: MassArt, refs: string[], versatz?: number): Promise<string | null> {
  const s = skizze.peek();
  const probe: MassData = { geschossId: s.geschossId, art, refs, wert: 0, treibend: true };
  const ist = massIstwert(s, probe);
  if (ist === null) return null;
  const wert = Math.round(ist * 1000) / 1000;
  const daten: Omit<MassData, "geschossId"> = { art, refs, wert, treibend: true };
  if (versatz !== undefined) daten.versatz = Math.round(versatz * 10) / 10;
  let anlage = massAnlegen(s, daten);
  let treibend = true;
  try {
    const l = geladenerSolver() ?? (await ladeSolver());
    const r = l.loese(applyOps(s, anlage.ops));
    if (!r.angewendet || r.redundant.includes(anlage.id)) treibend = false;
  } catch {
    treibend = false;
  }
  if (!treibend) anlage = massAnlegen(s, { ...daten, treibend: false });
  if (!(await fuehreAus("Maß setzen", anlage.ops, { loesen: false }))) return null;
  if (!treibend) toast("Die Geometrie ist hier schon bestimmt. Das Maß wurde als Anzeigemaß angelegt.", 5000);
  waehle([anlage.id]);
  fokusMass.value = treibend ? anlage.id : null;
  return anlage.id;
}

async function massKlick(z: ZeigerInfo, t: Treffer | null): Promise<void> {
  const s = skizze.peek();
  const istLinie = (x: Treffer | null): boolean => !!x && (x.art === "wand" || x.art === "hilfslinie") && s.linien.has(x.id);
  const istPunkt = (x: Treffer | null): boolean => !!x && x.art === "punkt" && s.punkte.has(x.id);
  const a = massAnfang.peek();
  if (!a) {
    if (istLinie(t) || istPunkt(t)) massAnfang.value = t;
    else if (t?.art === "mass") waehle([t.id]);
    return;
  }
  massAnfang.value = null;
  if (istLinie(a)) {
    if (t && istLinie(t) && t.id !== a.id) {
      const e1 = linieEnden(s, a.id);
      const e2 = linieEnden(s, t.id);
      if (!e1 || !e2) return;
      const d1 = sub(e1.b, e1.a);
      const d2 = sub(e2.b, e2.a);
      const parallel = Math.abs(cross(d1, d2)) <= 1e-3 * abstand(e1.a, e1.b) * abstand(e2.a, e2.b);
      await legeMassAn(parallel ? "abstand" : "winkel", [a.id, t.id]);
    } else if (t && istPunkt(t)) await legeMassAn("abstand", [t.id, a.id]);
    else {
      const probe: MassData = { geschossId: s.geschossId, art: "laenge", refs: [a.id], wert: 0, treibend: true };
      await legeMassAn("laenge", [a.id], versatzAus(s, probe, z.modell) ?? undefined);
    }
    return;
  }
  if (istPunkt(a)) {
    if (t && istPunkt(t) && t.id !== a.id) await legeMassAn("abstand", [a.id, t.id]);
    else if (t && istLinie(t)) await legeMassAn("abstand", [a.id, t.id]);
  }
}

// ---------------------------------------------------------------- Zeiger-Ereignisse der Zeichenfläche

export function zeigerAb(z: ZeigerInfo, t: Treffer | null): void {
  if (z.ev.button !== 0) return;
  zeiger.value = { modell: z.modell, alt: z.ev.altKey, drin: true };
  if (!geschossId.peek()) return;
  const w = werkzeug.peek();
  if (w === "auswahl") {
    auswahlAb(z, t);
    return;
  }
  if (beschaeftigt.peek()) return;
  if (w === "wand" || w === "hilfslinie") void setzeKettenPunkt();
  else if (w === "tuer" || w === "fenster") void setzeOeffnung();
  else if (w === "mass") void massKlick(z, t);
  else if (istObjektWerkzeug(w)) void setzeObjekt(w);
}

export function zeigerBewegt(z: ZeigerInfo): void {
  zeiger.value = { modell: z.modell, alt: z.ev.altKey, drin: true };
  if (werkzeug.peek() === "auswahl") auswahlBewegt(z);
}

export function zeigerAuf(z: ZeigerInfo): void {
  if (werkzeug.peek() === "auswahl" || druck) void auswahlAuf(z);
}

export function zeigerWeg(): void {
  const z = zeiger.peek();
  if (z?.drin) zeiger.value = { ...z, drin: false };
}

export function doppelklick(): void {
  const w = werkzeug.peek();
  if (w === "wand" || w === "hilfslinie") beendeKette();
}

async function setzeOeffnung(): Promise<void> {
  const ziel = oeffnungZiel.peek();
  if (!ziel) {
    toast("Türen und Fenster sitzen in einer Wand. Klicke auf eine Wand.");
    return;
  }
  const r = oeffnungSetzen(skizze.peek(), ziel.daten);
  if (r && (await fuehreAus(ziel.daten.art === "tuer" ? "Tür setzen" : "Fenster setzen", r.ops, { loesen: false }))) waehle([r.id]);
}

/** Tür oder Fenster an einer bestimmten Wand bei `punkt` einsetzen (Kontextmenü). */
export async function setzeOeffnungAn(art: OeffnungArt, wandId: string, punkt: Vec): Promise<void> {
  if (beschaeftigt.peek()) return;
  const s = skizze.peek();
  const ziel = oeffnungBei(s, art, punkt, false, wandId);
  if (!ziel) return;
  const r = oeffnungSetzen(s, ziel.daten);
  if (r && (await fuehreAus(art === "tuer" ? "Tür setzen" : "Fenster setzen", r.ops, { loesen: false }))) waehle([r.id]);
}

async function setzeObjekt(art: ObjektArt): Promise<void> {
  const ziel = objektZiel.peek();
  if (!ziel) return;
  const v = vorgaben.peek().objekt[art];
  const r = objektSetzen(skizze.peek(), { art, name: v.name, x: ziel.x, y: ziel.y, breite_cm: v.breite_cm, tiefe_cm: v.tiefe_cm, winkel_grad: 0, ...objektVorlageDaten(art, v) });
  if (await fuehreAus(`${v.name || "Objekt"} setzen`, r.ops, { loesen: false })) waehle([r.id]);
}

// ---------------------------------------------------------------- Werkzeugwechsel, Tastatur

export function setzeWerkzeug(w: Werkzeug): void {
  beendeKette();
  massAnfang.value = null;
  if (w !== "auswahl" && werkzeug.peek() !== w) waehle([]);
  werkzeug.value = w;
}

export function allesZeigen(): void {
  zeigeAlles(ansicht, skizzenBox(skizze.peek()));
}

export function macheRueckgaengig(): void {
  beendeKette();
  const name = rueckgaengig();
  if (name !== null) toast(`Rückgängig: ${name || "letzter Schritt"}`, 1500);
}

export function macheWiederholen(): void {
  beendeKette();
  const name = wiederholen();
  if (name !== null) toast(`Wiederholt: ${name || "Schritt"}`, 1500);
}

const KUERZEL: Record<string, Werkzeug> = { w: "wand", h: "hilfslinie", t: "tuer", f: "fenster", d: "mass", r: "treppe", k: "kamin", s: "schacht", v: "auswahl" };

/** Tastatur des Editors. Greift nur, wenn kein Eingabefeld den Fokus hat. */
export function taste(ev: KeyboardEvent): void {
  if (tipptInFeld() || !geschossId.peek()) return;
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
  const zeichnet = (w === "wand" || w === "hilfslinie") && ketteAktiv(kette.peek());
  if (zeichnet) {
    const e = eingabe.peek();
    if (k === "Enter") {
      ev.preventDefault();
      const werte = eingabeWerte(e, einheitFuer("laenge").faktor);
      if (werte.laenge != null || (werte.winkel != null && wandZiel.peek() && wandZiel.peek()!.laenge > 0.5)) void setzeKettenPunkt();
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
      nimmLetztenPunkt();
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
    else {
      waehle([]);
      meldung.value = null;
    }
    return;
  }
  if (k === "Enter" && (w === "wand" || w === "hilfslinie")) {
    beendeKette();
    return;
  }
  if (k === "Delete" || (k === "Backspace" && !zeichnet)) {
    if (auswahl.peek().length) {
      ev.preventDefault();
      void loescheAuswahl();
    }
    return;
  }
  const ziel = KUERZEL[k];
  if (ziel && !ev.shiftKey) {
    ev.preventDefault();
    setzeWerkzeug(ziel);
  }
}

/** Alt losgelassen: Fang wieder an. */
export function tasteAuf(ev: KeyboardEvent): void {
  if (ev.key !== "Alt") return;
  const z = zeiger.peek();
  if (z?.alt) zeiger.value = { ...z, alt: false };
}

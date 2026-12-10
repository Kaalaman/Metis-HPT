import type { JSX } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { flaechenPunkt, waehle } from "./auswahl.ts";
import { berechneBild, bereiteVor, rasterLinien } from "./bild.ts";
import type { BildTeil, Vorbereitet } from "./bild.ts";
import "./drei.css";
import { kontextBeitrag } from "../ui/kontextmenue.tsx";
import { Farben } from "./farben.ts";
import { GlBild } from "./gl.ts";
import { drehe, passeEin, radFaktor, START_HOEHE_GRAD, STANDARD_KAMERA3, verschiebe, zoome } from "./kamera.ts";
import type { Groesse, Kamera3 } from "./kamera.ts";
import { gemerkteKamera, merkeKamera } from "./merken.ts";
import { baueNetz, verdeckt } from "./netz.ts";
import type { Netz } from "./netz.ts";
import { projiziere, sichtVon } from "./projektion.ts";
import type { Sicht } from "./projektion.ts";
import { vorderstes } from "./treffer.ts";
import type { Marke3, Szene, V3 } from "./typen.ts";

/**
 * Einfache 3D-Ansicht einer Szene: nur ansehen und auswählen, kein Bearbeiten.
 *
 * DARSTELLUNG
 *  - Flächen, Kanten und Linien zeichnet WebGL mit Tiefenpuffer (gl.ts): Was vorn liegt,
 *    verdeckt je Bildpunkt, was dahinter liegt.
 *  - Marken (Kreise in Bildschirmgröße) liegen auf einer zweiten, durchsichtigen Zeichenfläche
 *    (Canvas 2D) darüber, Beschriftungen als HTML-Elemente. Gewählt, weil Schrift als HTML
 *    scharf bleibt, der Schriftgröße der Oberfläche folgt und nie beschnitten wird. Ob eine
 *    Marke oder Beschriftung zu sehen ist, entscheidet ein Sehstrahl vom Auge zu ihrem Ort
 *    gegen die Dreiecke der deckenden Flächen (netz.ts): ganz sichtbar oder ganz verdeckt.
 *    Verdeckte Marken (mit ihrem Text) entfallen; reine Beschriftungen ohne Kreis (Raumnamen)
 *    bekommen die Klasse `verdeckt` und stehen blass da – sonst wären bei flachem Blick alle
 *    Raumnamen hinter den Wänden verschwunden. Ganz ausblenden: eine Zeile in drei.css.
 *    Beschriftungen stehen mittig auf ihrem Ort (bzw. rechts neben dem Kreis), werden am
 *    Bildrand nach innen geschoben und nie gekürzt.
 *  - Auswahl: Sehstrahl durch den Zeiger gegen dieselben Dreiecke (auswahl.ts).
 *  - Liefert der Browser kein WebGL oder geht der Kontext verloren, erscheint ein Hinweis und
 *    die Szene wird mit dem früheren Verfahren gezeichnet (Canvas 2D, Flächen nach Entfernung
 *    geordnet: bild.ts, sortierung.ts, treffer.ts) – dort können Verdeckungen falsch sein.
 *
 * Bedienung: Ziehen dreht, Umschalt + Ziehen oder rechte/mittlere Taste verschiebt, das Rad zoomt
 * auf den Zeiger, Doppelklick setzt zurück. Tastatur (Fläche im Fokus): Pfeile drehen,
 * Umschalt + Pfeile verschieben, + und − zoomen, 0 oder Pos1 setzt zurück.
 * Die Kamera wird je `merkKey` gemerkt, sobald sie von Hand verstellt wurde; bis dahin wird beim
 * ersten Anzeigen auf die Szene eingepasst. Ändert sich die Szene, bleibt die Kamera stehen.
 * Nicht enthalten: Zwei-Finger-Gesten auf Berührbildschirmen (ein Finger dreht).
 */

const HINWEIS = "Ziehen dreht, Umschalt + Ziehen verschiebt, Mausrad zoomt, Doppelklick setzt zurück";
/** Ab so vielen Pixeln Bewegung gilt ein Druck als Ziehen, nicht als Klick. */
const ZIEH_SCHWELLE = 4;
const SCHRAEG: readonly (readonly [zeichen: string, name: string, azimut: number])[] = [
  ["↙", "Schräg von vorn links", 120],
  ["↘", "Schräg von vorn rechts", 60],
  ["↗", "Schräg von hinten rechts", 300],
  ["↖", "Schräg von hinten links", 240],
];
const MELDUNG = {
  fehlt: "Dieser Browser stellt kein WebGL bereit. Die 3D-Ansicht wird vereinfacht gezeichnet; Verdeckungen können falsch sein.",
  verloren: "Die 3D-Beschleunigung (WebGL) ist ausgefallen. Bis sie zurück ist, wird vereinfacht gezeichnet; Verdeckungen können falsch sein.",
} as const;
type Rueckfall = keyof typeof MELDUNG;

function ring(ctx: CanvasRenderingContext2D, p: readonly number[]): void {
  ctx.moveTo(p[0]!, p[1]!);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i]!, p[i + 1]!);
  ctx.closePath();
}

/** Kreis einer Marke in Bildschirmgröße (ohne Text). */
function maleKreis(ctx: CanvasRenderingContext2D, m: Marke3, x: number, y: number, gewaehlt: boolean, farben: Farben): void {
  const r = Math.max(0, m.radius_px ?? 5);
  if (r <= 0) return;
  const grund = farben.css("var(--surface)");
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = m.hohl ? grund : farben.css(m.farbe);
  ctx.fill();
  ctx.lineWidth = m.hohl ? 2 : 1;
  ctx.strokeStyle = m.hohl ? farben.css(m.farbe) : grund;
  ctx.stroke();
  if (gewaehlt) {
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = farben.css("var(--accent-strong)");
    ctx.stroke();
  }
}

/** Rückfall ohne WebGL: das ganze Bild auf Canvas 2D, Teile in der Reihenfolge von `bild` (hinten zuerst). */
function male(ctx: CanvasRenderingContext2D, bild: readonly BildTeil[], raster: readonly number[], farben: Farben, wahl: ReadonlySet<string>): void {
  ctx.lineJoin = "round";
  if (raster.length) {
    ctx.beginPath();
    for (let i = 0; i < raster.length; i += 4) {
      ctx.moveTo(raster[i]!, raster[i + 1]!);
      ctx.lineTo(raster[i + 2]!, raster[i + 3]!);
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = farben.css("var(--line)", 0.75);
    ctx.stroke();
  }
  const akzent = farben.css("var(--accent-strong)");
  const rand = farben.css("var(--muted)", 0.55);

  for (const t of bild) {
    const teil = t.teil;
    const gewaehlt = teil.id !== undefined && wahl.has(teil.id);
    if (teil.f) {
      const f = teil.f;
      const deck = Math.min(1, Math.max(0, f.deckkraft ?? 1));
      ctx.beginPath();
      ring(ctx, t.pfad);
      if (t.loecher) for (const l of t.loecher) ring(ctx, l);
      ctx.globalAlpha = deck;
      ctx.fillStyle = farben.flaeche(f.fuellung, t.licht, gewaehlt);
      ctx.fill("evenodd");
      if (gewaehlt) {
        ctx.globalAlpha = 1;
        ctx.lineWidth = 2;
        ctx.strokeStyle = akzent;
        ctx.stroke();
      } else if (f.rand !== "kein") {
        ctx.lineWidth = 1;
        ctx.strokeStyle = f.rand ? farben.css(f.rand) : rand;
        ctx.stroke();
      }
    } else if (teil.l) {
      const l = teil.l;
      const deck = Math.min(1, Math.max(0, l.deckkraft ?? 1));
      const breite = l.breite_px ?? 1.5;
      ctx.beginPath();
      ctx.moveTo(t.pfad[0]!, t.pfad[1]!);
      ctx.lineTo(t.pfad[2]!, t.pfad[3]!);
      if (gewaehlt && !teil.lot) {
        ctx.globalAlpha = 0.35;
        ctx.lineCap = "butt";
        ctx.lineWidth = breite + 7;
        ctx.strokeStyle = akzent;
        ctx.stroke();
      }
      ctx.globalAlpha = deck;
      ctx.lineCap = l.gestrichelt || deck < 1 ? "butt" : "round";
      ctx.lineWidth = gewaehlt && !teil.lot ? breite + 1 : breite;
      ctx.strokeStyle = farben.css(l.farbe);
      if (l.gestrichelt) {
        ctx.setLineDash([6, 4]);
        ctx.lineDashOffset = teil.weg * t.mass;
        ctx.stroke();
        ctx.setLineDash([]);
      } else ctx.stroke();
    } else if (teil.m) {
      // Der Text kommt auch hier als HTML darüber (nie beschnitten oder übermalt).
      maleKreis(ctx, teil.m, t.pfad[0]!, t.pfad[1]!, gewaehlt, farben);
    }
  }
  ctx.globalAlpha = 1;
}

interface Zustand {
  merkKey: string;
  kamera: Kamera3;
  /** false = noch nicht auf die Szene eingepasst. */
  eingepasst: boolean;
  groesse: Groesse;
  netz: Netz;
  quelle: Szene;
  wahl: ReadonlySet<string>;
  farben: Farben | null;
  /** Zählt Farbwechsel (hell/dunkel), damit die Puffer neu gefüllt werden. */
  farbStand: number;
  bildWunsch: number;
  merkUhr: number;
  /** Laufendes Ziehen. */
  zug: { zeiger: number; x: number; y: number; startX: number; startY: number; schieben: boolean; gezogen: boolean; taste: number } | null;
  anklickbar: boolean;
  /** Der letzte Druck der rechten Taste hat die Ansicht verschoben: dann kein Kontextmenü. */
  rechtsGezogen: boolean;
  onWahl: ((id: string | null, ev: { umschalt: boolean }) => void) | undefined;
  onPunkt: ((t: PunktTreffer | null) => void) | undefined;
  onDoppelklick: (() => void) | undefined;

  // ---- WebGL
  gl: GlBild | null;
  /** null = WebGL zeichnet; sonst der Grund für den Rückfall. */
  rueckfall: Rueckfall | null;
  /** Wofür die Puffer zuletzt gefüllt wurden. */
  glNetz: Netz | null;
  glWahl: ReadonlySet<string> | null;
  glFarbStand: number;
  /** Sicht des letzten Bildes (für die Auswahl). */
  sicht: Sicht | null;
  /** Elemente der Beschriftungen und gemessene Größen je Text. */
  textEls: HTMLDivElement[];
  textMass: Map<string, { b: number; h: number }>;

  // ---- Rückfall (Canvas 2D)
  vorbereitet: { quelle: Szene; v: Vorbereitet } | null;
  bild: readonly BildTeil[];
  /** Dauer des letzten sorgfältig gezeichneten Bildes in ms; `eilig` = zuletzt mit gröberer Ordnung gezeichnet. */
  bildDauer: number;
  eilig: boolean;
}

/** Klick auf eine Fläche: ihre id und der getroffene Punkt im Raum (cm). */
export interface PunktTreffer {
  id: string | undefined;
  punkt: V3;
}

export function Ansicht3D(props: {
  szene: Szene;
  merkKey: string;
  auswahl?: readonly string[];
  onWahl?: (id: string | null, ev: { umschalt: boolean }) => void;
  /**
   * Zeichenmodus: Ein Klick (ohne Ziehen) meldet die getroffene Fläche mit dem Punkt im Raum statt
   * einer Auswahl; null = keine Fläche getroffen oder kein WebGL (der Rückfall kennt keine Tiefe).
   */
  onPunkt?: (t: PunktTreffer | null) => void;
  onDoppelklick?: () => void;
  leerText?: string;
}): JSX.Element {
  const huelle = useRef<HTMLDivElement>(null);
  const glLeinwand = useRef<HTMLCanvasElement>(null);
  const leinwand2d = useRef<HTMLCanvasElement>(null);
  const markenLeinwand = useRef<HTMLCanvasElement>(null);
  const texte = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const [rueckfall, setzeRueckfall] = useState<Rueckfall | null>(null);
  const netz = useMemo(() => baueNetz(props.szene), [props.szene]);
  const wahlSchluessel = (props.auswahl ?? []).join("\u0000");
  const wahl = useMemo(() => new Set(props.auswahl ?? []), [wahlSchluessel]);

  const zustand = useRef<Zustand | null>(null);
  if (!zustand.current || zustand.current.merkKey !== props.merkKey) {
    const alt = zustand.current;
    const gemerkt = gemerkteKamera(props.merkKey);
    zustand.current = {
      merkKey: props.merkKey,
      kamera: gemerkt ?? STANDARD_KAMERA3,
      eingepasst: gemerkt != null,
      groesse: alt?.groesse ?? { b: 0, h: 0 },
      netz,
      quelle: props.szene,
      wahl,
      farben: alt?.farben ?? null,
      farbStand: alt?.farbStand ?? 0,
      bildWunsch: alt?.bildWunsch ?? 0,
      merkUhr: 0,
      zug: null,
      anklickbar: false,
      rechtsGezogen: false,
      onWahl: props.onWahl,
      onPunkt: props.onPunkt,
      onDoppelklick: props.onDoppelklick,
      gl: alt?.gl ?? null,
      rueckfall: alt?.rueckfall ?? null,
      glNetz: null,
      glWahl: null,
      glFarbStand: -1,
      sicht: null,
      textEls: alt?.textEls ?? [],
      textMass: alt?.textMass ?? new Map(),
      vorbereitet: null,
      bild: [],
      bildDauer: 0,
      eilig: false,
    };
  }
  const z = zustand.current;
  z.netz = netz;
  z.quelle = props.szene;
  z.wahl = wahl;
  z.onWahl = props.onWahl;
  z.onPunkt = props.onPunkt;
  z.onDoppelklick = props.onDoppelklick;

  // Alle Handgriffe arbeiten auf `zustand.current`, damit sie beim Wechsel des Schlüssels weiter stimmen.
  const werk = useMemo(() => {
    const st = () => zustand.current!;

    /** Auf den Rückfall umschalten (oder zurück zu WebGL mit null). */
    const falleZurueck = (grund: Rueckfall | null) => {
      const s = st();
      if (s.rueckfall === grund) return;
      s.rueckfall = grund;
      s.glNetz = null;
      setzeRueckfall(grund);
    };

    /** Beschriftungen als HTML: mittig auf dem Ort bzw. rechts neben dem Kreis, im Bild gehalten, nie gekürzt. */
    const setzeTexte = (eintraege: readonly { m: Marke3; x: number; y: number; gewaehlt: boolean; verdeckt: boolean }[]) => {
      const s = st();
      const kasten = texte.current;
      if (!kasten) return;
      const g = s.groesse;
      let k = 0;
      for (const e of eintraege) {
        const text = e.m.text!;
        let el = s.textEls[k];
        if (!el) {
          el = document.createElement("div");
          el.className = "drei-text";
          kasten.appendChild(el);
          s.textEls[k] = el;
        }
        k++;
        if (el.textContent !== text) el.textContent = text;
        const r = Math.max(0, e.m.radius_px ?? 5);
        const farbe = e.gewaehlt && r === 0 ? "var(--accent-strong)" : r > 0 ? "var(--ink)" : e.m.farbe;
        if (el.dataset.farbe !== farbe) {
          el.dataset.farbe = farbe;
          el.style.color = farbe;
        }
        el.style.display = "";
        el.classList.toggle("verdeckt", e.verdeckt);
        let mass = s.textMass.get(text);
        if (!mass) {
          mass = { b: el.offsetWidth, h: el.offsetHeight };
          if (mass.b > 0) s.textMass.set(text, mass);
        }
        // Passt die Beschriftung nicht ganz ins Bild, wird sie ausgeblendet statt beschnitten.
        if (mass.b > g.b - 4 || mass.h > g.h - 4) {
          el.style.display = "none";
          continue;
        }
        const x = Math.min(g.b - mass.b - 2, Math.max(2, r > 0 ? e.x + r + 5 : e.x - mass.b / 2));
        const y = Math.min(g.h - mass.h - 2, Math.max(2, e.y - mass.h / 2));
        el.style.transform = `translate(${Math.round(x * 10) / 10}px,${Math.round(y * 10) / 10}px)`;
      }
      for (; k < s.textEls.length; k++) s.textEls[k]!.style.display = "none";
    };

    /** Marken und Beschriftungen über dem WebGL-Bild. */
    const zeichneMarken = (sicht: Sicht, dpr: number, bp: number, hp: number) => {
      const s = st();
      const c = markenLeinwand.current;
      const ctx = c?.getContext("2d");
      if (!c || !ctx || !s.farben) return;
      if (c.width !== bp || c.height !== hp) {
        c.width = bp;
        c.height = hp;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, s.groesse.b, s.groesse.h);
      const sichtbar: { m: Marke3; x: number; y: number; tiefe: number; gewaehlt: boolean; verdeckt: boolean }[] = [];
      for (const nm of s.netz.marken) {
        const p = projiziere(sicht, nm.m.ort);
        // Liegt der Ort außerhalb des Bildes, entfällt die Marke samt Beschriftung.
        if (!p || p.x < 0 || p.x > sicht.b || p.y < 0 || p.y > sicht.h) continue;
        const zu = verdeckt(s.netz, sicht.auge, nm.m.ort);
        // Verdeckte Marken entfallen samt Text. Reine Beschriftungen (ohne Kreis, z. B. Raumnamen)
        // bleiben als „verdeckt“ gekennzeichnet stehen; wie sie dann aussehen, regelt drei.css.
        if (zu && !(nm.m.text && (nm.m.radius_px ?? 5) <= 0)) continue;
        sichtbar.push({ m: nm.m, x: p.x, y: p.y, tiefe: p.tiefe, gewaehlt: nm.id !== undefined && s.wahl.has(nm.id), verdeckt: zu });
      }
      sichtbar.sort((p, q) => q.tiefe - p.tiefe);
      for (const e of sichtbar) maleKreis(ctx, e.m, e.x, e.y, e.gewaehlt, s.farben);
      setzeTexte(sichtbar.filter((e) => e.m.text));
    };

    const raeumeUeberlagerung = () => {
      const s = st();
      const c = markenLeinwand.current;
      if (c && (c.width > 1 || c.height > 1)) c.width = c.height = 1;
      for (const el of s.textEls) el.style.display = "none";
    };

    const zeichneGl = (dpr: number, bp: number, hp: number) => {
      const s = st();
      const gl = s.gl!;
      const farben = s.farben!;
      if (s.glNetz !== s.netz || s.glWahl !== s.wahl || s.glFarbStand !== s.farbStand) {
        gl.setzeSzene(s.netz, farben, s.wahl);
        s.glNetz = s.netz;
        s.glWahl = s.wahl;
        s.glFarbStand = s.farbStand;
      }
      const sicht = sichtVon(s.kamera, s.groesse);
      s.sicht = sicht;
      gl.zeichne(s.netz, sicht, bp, hp, farben.dunkel);
      if (s.netz.leer || !s.netz.box) raeumeUeberlagerung();
      else zeichneMarken(sicht, dpr, bp, hp);
    };

    const zeichne2d = (dpr: number, bp: number, hp: number) => {
      const s = st();
      raeumeUeberlagerung();
      const c = leinwand2d.current;
      const g = s.groesse;
      const ctx = c?.getContext("2d");
      if (!c || !ctx || !s.farben) return;
      if (c.width !== bp || c.height !== hp) {
        c.width = bp;
        c.height = hp;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, g.b, g.h);
      if (s.vorbereitet?.quelle !== s.quelle) s.vorbereitet = { quelle: s.quelle, v: bereiteVor(s.quelle) };
      const v = s.vorbereitet.v;
      if (v.leer || !v.box) {
        s.bild = [];
        return;
      }
      const sicht = sichtVon(s.kamera, g);
      s.sicht = sicht;
      // Während des Ziehens darf die Ordnung gröber sein, wenn das letzte Bild zu lange gebraucht hat;
      // nach dem Loslassen wird einmal sorgfältig gezeichnet.
      const eilig = s.zug?.gezogen === true && s.bildDauer > 28;
      const t0 = performance.now();
      s.bild = berechneBild(v, sicht, true, eilig ? 15_000 : undefined);
      male(ctx, s.bild, rasterLinien(v.box, sicht), s.farben, s.wahl);
      const mitText: { m: Marke3; x: number; y: number; gewaehlt: boolean; verdeckt: boolean }[] = [];
      for (const t of s.bild) {
        const m = t.teil.m;
        if (m?.text && t.pfad[0]! >= 0 && t.pfad[0]! <= g.b && t.pfad[1]! >= 0 && t.pfad[1]! <= g.h) {
          mitText.push({ m, x: t.pfad[0]!, y: t.pfad[1]!, gewaehlt: t.teil.id !== undefined && s.wahl.has(t.teil.id), verdeckt: false });
        }
      }
      setzeTexte(mitText);
      if (!eilig) s.bildDauer = performance.now() - t0;
      s.eilig = eilig;
    };

    const zeichne = () => {
      const s = st();
      s.bildWunsch = 0;
      const g = s.groesse;
      if (!s.farben || g.b <= 0 || g.h <= 0) return;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const bp = Math.max(1, Math.round(g.b * dpr));
      const hp = Math.max(1, Math.round(g.h * dpr));
      if (!s.eingepasst && s.netz.box) {
        s.kamera = passeEin(s.netz.box, g);
        s.eingepasst = true;
      }
      if (s.gl && !s.rueckfall && !s.gl.verloren) {
        try {
          zeichneGl(dpr, bp, hp);
          return;
        } catch (fehler) {
          console.warn("3D-Ansicht: WebGL-Fehler, weiter mit Canvas 2D.", fehler);
          falleZurueck("fehlt");
          // Das 2D-Canvas erscheint erst mit dem nächsten Aufbau der Oberfläche; danach wird neu gezeichnet.
          return;
        }
      }
      zeichne2d(dpr, bp, hp);
    };

    /** Neues Bild anfordern; gezeichnet wird höchstens einmal je Bildwechsel des Browsers. */
    const fordere = () => {
      const s = st();
      if (!s.bildWunsch) s.bildWunsch = requestAnimationFrame(zeichne);
    };

    /** Kamera von Hand verstellt: übernehmen, neu zeichnen und (verzögert) merken. */
    const stelle = (k: Kamera3) => {
      const s = st();
      s.kamera = k;
      s.eingepasst = true;
      fordere();
      clearTimeout(s.merkUhr);
      const key = s.merkKey;
      s.merkUhr = window.setTimeout(() => merkeKamera(key, k), 300);
    };

    /** Aus einer festen Richtung auf die ganze Szene einpassen. */
    const blick = (azimut: number, hoehe: number) => {
      const s = st();
      stelle(passeEin(s.netz.box, s.groesse, azimut, hoehe));
    };

    /** Zurück zur Startansicht; die gemerkte Kamera wird vergessen. */
    const zurueck = () => {
      const s = st();
      clearTimeout(s.merkUhr);
      merkeKamera(s.merkKey, null);
      s.kamera = passeEin(s.netz.box, s.groesse);
      s.eingepasst = s.netz.box != null && s.groesse.b > 0;
      fordere();
    };

    const ort = (ev: MouseEvent) => {
      const r = huelle.current!.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };

    /** id unter dem Zeiger: `undefined` = nichts getroffen, `null` = Teil ohne id. */
    const unterZeiger = (ev: MouseEvent): string | null | undefined => {
      const s = st();
      const p = ort(ev);
      if (s.rueckfall || !s.gl) {
        const t = vorderstes(s.bild, p.x, p.y);
        return t ? (t.teil.id ?? null) : undefined;
      }
      if (!s.sicht) return undefined;
      const t = waehle(s.netz, s.sicht, p.x, p.y);
      return t ? (t.id ?? null) : undefined;
    };

    const zeigeCursor = (ev: PointerEvent) => {
      const s = st();
      const c = ev.currentTarget as HTMLElement | null;
      if (!c) return;
      const an = s.onPunkt != null || (s.onWahl != null && typeof unterZeiger(ev) === "string");
      if (an !== s.anklickbar || (c.style.cursor === "pointer") !== an) {
        s.anklickbar = an;
        c.style.cursor = an ? (s.onPunkt ? "crosshair" : "pointer") : "";
      }
    };

    const ab = (ev: PointerEvent) => {
      const s = st();
      const c = ev.currentTarget as HTMLElement | null;
      if (!c || s.zug || ev.button > 2) return;
      if (ev.button !== 0) ev.preventDefault();
      c.focus({ preventScroll: true });
      c.setPointerCapture(ev.pointerId);
      s.zug = { zeiger: ev.pointerId, x: ev.clientX, y: ev.clientY, startX: ev.clientX, startY: ev.clientY, schieben: ev.button !== 0 || ev.shiftKey, gezogen: false, taste: ev.button };
    };

    const bewegt = (ev: PointerEvent) => {
      const s = st();
      const zug = s.zug;
      if (!zug || zug.zeiger !== ev.pointerId) {
        if (ev.pointerType === "mouse" && ev.buttons === 0) zeigeCursor(ev);
        return;
      }
      if (!zug.gezogen) {
        if (Math.hypot(ev.clientX - zug.startX, ev.clientY - zug.startY) < ZIEH_SCHWELLE) return;
        zug.gezogen = true;
        huelle.current?.classList.add("zieht");
      }
      const dx = ev.clientX - zug.x;
      const dy = ev.clientY - zug.y;
      zug.x = ev.clientX;
      zug.y = ev.clientY;
      if (zug.schieben) stelle(verschiebe(s.kamera, s.groesse, dx, dy));
      else stelle(drehe(s.kamera, dx * 0.4, dy * 0.3));
    };

    const auf = (ev: PointerEvent) => {
      const s = st();
      const zug = s.zug;
      if (!zug || zug.zeiger !== ev.pointerId) return;
      s.zug = null;
      const c = ev.currentTarget as HTMLElement | null;
      if (c?.hasPointerCapture(ev.pointerId)) c.releasePointerCapture(ev.pointerId);
      huelle.current?.classList.remove("zieht");
      if (s.eilig) fordere();
      if (ev.type === "pointerup" && !zug.gezogen && zug.taste === 0 && s.onPunkt) {
        const p = ort(ev);
        s.onPunkt(!s.rueckfall && s.gl && s.sicht ? flaechenPunkt(s.netz, s.sicht, p.x, p.y) : null);
      } else if (ev.type === "pointerup" && !zug.gezogen && zug.taste === 0 && s.onWahl) {
        s.onWahl(unterZeiger(ev) ?? null, { umschalt: ev.shiftKey });
      }
      if (zug.taste === 2) {
        s.rechtsGezogen = zug.gezogen || ev.type !== "pointerup";
        // Rechtsklick ohne Ziehen auf ein Teil: es auswählen, das Kontextmenü zeigt dann seine Einträge.
        if (!s.rechtsGezogen && s.onWahl) {
          const id = unterZeiger(ev);
          if (typeof id === "string") s.onWahl(id, { umschalt: false });
        }
      }
    };

    const rad = (ev: WheelEvent) => {
      ev.preventDefault();
      const s = st();
      const d = ev.deltaMode === 1 ? ev.deltaY * 32 : ev.deltaMode === 2 ? ev.deltaY * 240 : ev.deltaY;
      stelle(zoome(s.kamera, s.groesse, ort(ev), radFaktor(d)));
    };

    const taste = (ev: KeyboardEvent) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const s = st();
      const g = s.groesse;
      const mitte = { x: g.b / 2, y: g.h / 2 };
      const pfeil = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key] as [number, number] | undefined;
      if (pfeil) {
        // Umschalt: das Bild wandert in Pfeilrichtung. Sonst dreht die Kamera um die Szene.
        if (ev.shiftKey) stelle(verschiebe(s.kamera, g, pfeil[0] * 40, pfeil[1] * 40));
        else stelle(drehe(s.kamera, pfeil[0] * 7.5, -pfeil[1] * 5));
      } else if (ev.key === "+" || ev.key === "=") stelle(zoome(s.kamera, g, mitte, 1.2));
      else if (ev.key === "-" || ev.key === "_") stelle(zoome(s.kamera, g, mitte, 1 / 1.2));
      else if (ev.key === "0" || ev.key === "Home") zurueck();
      else return;
      ev.preventDefault();
    };

    return { zeichne, fordere, blick, zurueck, ab, bewegt, auf, rad, taste, falleZurueck };
  }, []);

  // Einmal: WebGL einrichten, Größe verfolgen, Wechsel hell/dunkel und Schriftgröße.
  useEffect(() => {
    const el = huelle.current;
    const c = glLeinwand.current;
    if (!el || !c || !probe.current) return;
    const st = () => zustand.current!;
    st().farben = new Farben(probe.current);

    try {
      st().gl = new GlBild(c, () => werk.fordere());
    } catch (fehler) {
      console.warn("3D-Ansicht: kein WebGL, weiter mit Canvas 2D.", fehler);
      st().gl = null;
      werk.falleZurueck("fehlt");
    }
    const verloren = (ev: Event) => {
      // Ohne preventDefault stellt der Browser den Kontext nicht wieder her.
      ev.preventDefault();
      werk.falleZurueck("verloren");
      werk.fordere();
    };
    const wieder = () => {
      const s = st();
      try {
        s.gl?.richteEin();
        s.glNetz = null;
        werk.falleZurueck(null);
      } catch (fehler) {
        console.warn("3D-Ansicht: WebGL ließ sich nicht wiederherstellen.", fehler);
      }
      werk.fordere();
    };
    c.addEventListener("webglcontextlost", verloren);
    c.addEventListener("webglcontextrestored", wieder);

    const messe = () => {
      const r = el.getBoundingClientRect();
      const g = st().groesse;
      if (Math.abs(g.b - r.width) > 0.5 || Math.abs(g.h - r.height) > 0.5) st().groesse = { b: r.width, h: r.height };
      werk.fordere();
    };
    messe();
    const beobachter = new ResizeObserver(messe);
    beobachter.observe(el);
    addEventListener("resize", messe);

    const farbwechsel = () => {
      const s = st();
      s.farben?.erneuere();
      s.farbStand++;
      s.textMass.clear();
      werk.fordere();
    };
    const wurzel = new MutationObserver(farbwechsel);
    wurzel.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style", "class"] });
    const schema = matchMedia("(prefers-color-scheme: dark)");
    schema.addEventListener("change", farbwechsel);

    return () => {
      beobachter.disconnect();
      removeEventListener("resize", messe);
      c.removeEventListener("webglcontextlost", verloren);
      c.removeEventListener("webglcontextrestored", wieder);
      wurzel.disconnect();
      schema.removeEventListener("change", farbwechsel);
      const s = st();
      if (s.bildWunsch) cancelAnimationFrame(s.bildWunsch);
      s.bildWunsch = 0;
    };
  }, []);

  // Das Rad darf die Seite nicht rollen: nicht passiv, an der gerade gezeigten Zeichenfläche.
  useEffect(() => {
    const c = rueckfall ? leinwand2d.current : glLeinwand.current;
    if (!c) return;
    c.addEventListener("wheel", werk.rad, { passive: false });
    return () => c.removeEventListener("wheel", werk.rad);
  }, [rueckfall]);

  // Szene, Auswahl, Schlüssel oder Darstellungsweg geändert: neu zeichnen (die Kamera bleibt stehen).
  useEffect(() => {
    werk.fordere();
  }, [netz, wahl, props.merkKey, rueckfall]);

  const griffe = {
    role: "img",
    "aria-label": "3D-Ansicht. Pfeiltasten drehen, Umschalt und Pfeiltasten verschieben, Plus und Minus zoomen, 0 setzt zurück.",
    tabIndex: 0,
    onPointerDown: werk.ab,
    onPointerMove: werk.bewegt,
    onPointerUp: werk.auf,
    onPointerCancel: werk.auf,
    // Doppelklick setzt die Kamera zurück; im Zeichenmodus beendet er stattdessen die Kette.
    onDblClick: () => {
      const d = zustand.current?.onDoppelklick;
      if (d) d();
      else werk.zurueck();
    },
    onKeyDown: werk.taste,
    onContextMenu: (ev: MouseEvent) => {
      // Nach dem Verschieben mit der rechten Taste kein Menü; sonst Einträge der 3D-Ansicht
      // beitragen, den Rest liefern Ansicht und Rahmen (shell/rechtsklick.ts).
      const s = zustand.current;
      if (s && ev.button === 2 && s.rechtsGezogen) {
        s.rechtsGezogen = false;
        ev.preventDefault();
        return;
      }
      kontextBeitrag(ev, [
        { art: "punkt", text: "Ansicht zurücksetzen", kurz: "0", wert: werk.zurueck },
        { art: "punkt", text: "Von oben", wert: () => werk.blick(90, 90) },
        ...SCHRAEG.slice(0, 2).map(([, name, azimut]) => ({ art: "punkt" as const, text: name, wert: () => werk.blick(azimut, START_HOEHE_GRAD) })),
      ]);
    },
    onAuxClick: (ev: Event) => ev.preventDefault(),
  } as const;

  return (
    <div class="drei" ref={huelle}>
      <span class="drei-probe" ref={probe} aria-hidden="true" />
      {/* Das WebGL-Canvas bleibt auch im Rückfall bestehen: An ihm meldet der Browser, wenn der Kontext zurück ist. */}
      {rueckfall ? <canvas ref={glLeinwand} hidden aria-hidden="true" /> : <canvas ref={glLeinwand} {...griffe} />}
      {rueckfall ? <canvas ref={leinwand2d} {...griffe} /> : null}
      <canvas class="drei-marken" ref={markenLeinwand} aria-hidden="true" />
      <div class="drei-texte" ref={texte} aria-hidden="true" />
      {rueckfall ? (
        <div class="drei-hinweis cap" role="status">
          {MELDUNG[rueckfall]}
        </div>
      ) : null}
      {netz.leer ? (
        props.leerText ? (
          <div class="drei-leer cap">{props.leerText}</div>
        ) : null
      ) : (
        <div class="drei-knoepfe">
          <button type="button" class="btn sm" title={HINWEIS} onClick={werk.zurueck}>
            Ansicht zurücksetzen
          </button>
          <button type="button" class="btn sm" title="Senkrecht von oben, wie der Grundriss" onClick={() => werk.blick(90, 90)}>
            Von oben
          </button>
          <div class="seg" role="group" aria-label="Schrägansichten">
            {SCHRAEG.map(([zeichen, name, azimut]) => (
              <button key={name} type="button" title={name} aria-label={name} onClick={() => werk.blick(azimut, START_HOEHE_GRAD)}>
                {zeichen}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

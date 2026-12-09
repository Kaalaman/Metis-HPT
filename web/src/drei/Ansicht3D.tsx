import type { JSX } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import { berechneBild, bereiteVor, rasterLinien } from "./bild.ts";
import type { BildTeil, Vorbereitet } from "./bild.ts";
import "./drei.css";
import { drehe, passeEin, radFaktor, START_HOEHE_GRAD, STANDARD_KAMERA3, verschiebe, zoome } from "./kamera.ts";
import type { Groesse, Kamera3 } from "./kamera.ts";
import { gemerkteKamera, merkeKamera } from "./merken.ts";
import { sichtVon } from "./projektion.ts";
import { vorderstes } from "./treffer.ts";
import type { Szene } from "./typen.ts";

/**
 * Einfache 3D-Ansicht einer Szene: nur ansehen und auswählen, kein Bearbeiten.
 *
 * Gezeichnet wird auf ein Canvas (2D-Kontext), nicht als SVG: Beim Drehen ändert sich in jedem
 * Bild die Reihenfolge aller Flächen. Als SVG müssten dafür tausende Knoten umsortiert und neu
 * gesetzt werden; das Canvas zeichnet dieselbe Menge in wenigen Millisekunden. Den Treffertest,
 * den SVG mitbrächte, macht `treffer.ts` auf den ohnehin berechneten Bildvielecken.
 *
 * Bedienung: Ziehen dreht, Umschalt + Ziehen oder rechte/mittlere Taste verschiebt, das Rad zoomt
 * auf den Zeiger, Doppelklick setzt zurück. Tastatur (Fläche im Fokus): Pfeile drehen,
 * Umschalt + Pfeile verschieben, + und − zoomen, 0 oder Pos1 setzt zurück.
 * Die Kamera wird je `merkKey` gemerkt, sobald sie von Hand verstellt wurde; bis dahin wird beim
 * ersten Anzeigen auf die Szene eingepasst. Ändert sich die Szene, bleibt die Kamera stehen.
 * Nicht enthalten: Zwei-Finger-Gesten auf Berührbildschirmen (ein Finger dreht).
 */

type RGBA = readonly [number, number, number, number];

const HINWEIS = "Ziehen dreht, Umschalt + Ziehen verschiebt, Mausrad zoomt, Doppelklick setzt zurück";
/** Ab so vielen Pixeln Bewegung gilt ein Druck als Ziehen, nicht als Klick. */
const ZIEH_SCHWELLE = 4;
const SCHRAEG: readonly (readonly [zeichen: string, name: string, azimut: number])[] = [
  ["↙", "Schräg von vorn links", 120],
  ["↘", "Schräg von vorn rechts", 60],
  ["↗", "Schräg von hinten rechts", 300],
  ["↖", "Schräg von hinten links", 240],
];

/** Löst CSS-Farben (auch `var(--…)`) über ein unsichtbares Element zu Zahlen auf und merkt sie sich. */
class Farben {
  private readonly merk = new Map<string, RGBA>();
  private readonly fertig = new Map<string, string>();
  private hilfe: CanvasRenderingContext2D | null = null;
  dunkel = false;
  schrift = "12px sans-serif";
  private readonly probe: HTMLElement;

  constructor(probe: HTMLElement) {
    this.probe = probe;
    this.erneuere();
  }

  /** Nach einem Wechsel hell/dunkel oder der Schriftgröße: alles neu auflösen. */
  erneuere(): void {
    this.merk.clear();
    this.fertig.clear();
    const [r, g, b] = this.loese("var(--surface)");
    this.dunkel = 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
    const stil = getComputedStyle(this.probe);
    const px = parseFloat(stil.fontSize) || 14;
    this.schrift = `${Math.round(px * 0.86 * 10) / 10}px ${stil.fontFamily || "sans-serif"}`;
  }

  loese(farbe: string): RGBA {
    const bekannt = this.merk.get(farbe);
    if (bekannt) return bekannt;
    this.probe.style.color = "";
    this.probe.style.color = farbe;
    const text = getComputedStyle(this.probe).color;
    let wert: RGBA | null = null;
    const rgb = /^rgba?\(([^)]+)\)$/.exec(text);
    if (rgb) {
      const z = rgb[1]!.split(/[\s,/]+/).filter(Boolean).map(Number);
      if (z.length >= 3 && z.every(Number.isFinite)) wert = [z[0]!, z[1]!, z[2]!, z[3] ?? 1];
    }
    if (!wert) {
      // Andere Schreibweisen (z. B. color-mix → color(srgb …)): ein Pixel malen und ablesen.
      this.hilfe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const h = this.hilfe;
      if (h) {
        h.canvas.width = h.canvas.height = 1;
        h.clearRect(0, 0, 1, 1);
        h.fillStyle = text;
        h.fillRect(0, 0, 1, 1);
        const d = h.getImageData(0, 0, 1, 1).data;
        const a = d[3]! / 255;
        wert = a > 0 ? [d[0]!, d[1]!, d[2]!, a] : [0, 0, 0, 0];
      }
    }
    wert ??= [128, 128, 128, 1];
    this.merk.set(farbe, wert);
    return wert;
  }

  /** Farbe als Zeichenkette fürs Canvas, mit zusätzlicher Deckkraft. */
  css(farbe: string, deckkraft = 1): string {
    const schluessel = farbe + "|" + deckkraft;
    let s = this.fertig.get(schluessel);
    if (!s) {
      const [r, g, b, a] = this.loese(farbe);
      s = `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${Math.round(a * deckkraft * 1000) / 1000})`;
      this.fertig.set(schluessel, s);
    }
    return s;
  }

  /**
   * Füllfarbe einer Fläche: zurückhaltend nach der Helligkeit (0…1) schattiert – im hellen
   * Schema werden abgewandte Flächen etwas dunkler, im dunklen beleuchtete etwas heller.
   * Ausgewählte Flächen werden zur Auswahlfarbe hin getönt.
   */
  flaeche(farbe: string, licht: number, gewaehlt: boolean): string {
    const stufe = Math.round(licht * 24);
    const schluessel = farbe + "#" + stufe + (gewaehlt ? "s" : "");
    let s = this.fertig.get(schluessel);
    if (!s) {
      let [r, g, b] = this.loese(farbe);
      const a = this.loese(farbe)[3];
      if (gewaehlt) {
        const t = this.loese("var(--accent-soft)");
        r += (t[0] - r) * 0.7;
        g += (t[1] - g) * 0.7;
        b += (t[2] - b) * 0.7;
      }
      const l = stufe / 24;
      if (this.dunkel) {
        const k = 0.11 * l;
        r += (255 - r) * k;
        g += (255 - g) * k;
        b += (255 - b) * k;
      } else {
        const k = 1 - 0.17 * (1 - l);
        r *= k;
        g *= k;
        b *= k;
      }
      s = `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;
      this.fertig.set(schluessel, s);
    }
    return s;
  }
}

function ring(ctx: CanvasRenderingContext2D, p: readonly number[]): void {
  ctx.moveTo(p[0]!, p[1]!);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i]!, p[i + 1]!);
  ctx.closePath();
}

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
  const grund = farben.css("var(--surface)");
  ctx.font = farben.schrift;
  ctx.textBaseline = "middle";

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
      const m = teil.m;
      const x = t.pfad[0]!;
      const y = t.pfad[1]!;
      const r = Math.max(0, m.radius_px ?? 5);
      ctx.globalAlpha = 1;
      if (r > 0) {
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
          ctx.strokeStyle = akzent;
          ctx.stroke();
        }
      }
      if (m.text) {
        // Ohne Kreis (Radius 0) steht der Text mittig auf dem Ort, sonst rechts daneben.
        ctx.textAlign = r > 0 ? "left" : "center";
        const tx = r > 0 ? x + r + 5 : x;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = grund;
        ctx.strokeText(m.text, tx, y);
        ctx.fillStyle = gewaehlt && r === 0 ? akzent : farben.css(r > 0 ? "var(--ink)" : m.farbe);
        ctx.fillText(m.text, tx, y);
      }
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
  szene: Vorbereitet;
  wahl: ReadonlySet<string>;
  bild: readonly BildTeil[];
  farben: Farben | null;
  bildWunsch: number;
  /** Dauer des letzten sorgfältig gezeichneten Bildes in ms; `eilig` = zuletzt mit gröberer Ordnung gezeichnet. */
  bildDauer: number;
  eilig: boolean;
  merkUhr: number;
  /** Laufendes Ziehen. */
  zug: { zeiger: number; x: number; y: number; startX: number; startY: number; schieben: boolean; gezogen: boolean; taste: number } | null;
  anklickbar: boolean;
  onWahl: ((id: string | null, ev: { umschalt: boolean }) => void) | undefined;
}

export function Ansicht3D(props: {
  szene: Szene;
  merkKey: string;
  auswahl?: readonly string[];
  onWahl?: (id: string | null, ev: { umschalt: boolean }) => void;
  leerText?: string;
}): JSX.Element {
  const huelle = useRef<HTMLDivElement>(null);
  const leinwand = useRef<HTMLCanvasElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const szene = useMemo(() => bereiteVor(props.szene), [props.szene]);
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
      szene,
      wahl,
      bild: [],
      farben: alt?.farben ?? null,
      bildWunsch: alt?.bildWunsch ?? 0,
      bildDauer: 0,
      eilig: false,
      merkUhr: 0,
      zug: null,
      anklickbar: false,
      onWahl: props.onWahl,
    };
  }
  const z = zustand.current;
  z.szene = szene;
  z.wahl = wahl;
  z.onWahl = props.onWahl;

  // Alle Handgriffe arbeiten auf `zustand.current`, damit sie beim Wechsel des Schlüssels weiter stimmen.
  const werk = useMemo(() => {
    const st = () => zustand.current!;

    const zeichne = () => {
      const s = st();
      s.bildWunsch = 0;
      const c = leinwand.current;
      const g = s.groesse;
      if (!c || !s.farben || g.b <= 0 || g.h <= 0) return;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const bp = Math.max(1, Math.round(g.b * dpr));
      const hp = Math.max(1, Math.round(g.h * dpr));
      if (c.width !== bp || c.height !== hp) {
        c.width = bp;
        c.height = hp;
      }
      const ctx = c.getContext("2d");
      if (!ctx) return;
      if (!s.eingepasst && s.szene.box) {
        s.kamera = passeEin(s.szene.box, g);
        s.eingepasst = true;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, g.b, g.h);
      if (s.szene.leer || !s.szene.box) {
        s.bild = [];
        return;
      }
      const sicht = sichtVon(s.kamera, g);
      // Während des Ziehens darf die Ordnung gröber sein, wenn das letzte Bild zu lange gebraucht hat;
      // nach dem Loslassen wird einmal sorgfältig gezeichnet.
      const eilig = s.zug?.gezogen === true && s.bildDauer > 28;
      const t0 = performance.now();
      s.bild = berechneBild(s.szene, sicht, true, eilig ? 15_000 : undefined);
      male(ctx, s.bild, rasterLinien(s.szene.box, sicht), s.farben, s.wahl);
      if (!eilig) s.bildDauer = performance.now() - t0;
      s.eilig = eilig;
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
      stelle(passeEin(s.szene.box, s.groesse, azimut, hoehe));
    };

    /** Zurück zur Startansicht; die gemerkte Kamera wird vergessen. */
    const zurueck = () => {
      const s = st();
      clearTimeout(s.merkUhr);
      merkeKamera(s.merkKey, null);
      s.kamera = passeEin(s.szene.box, s.groesse);
      s.eingepasst = s.szene.box != null && s.groesse.b > 0;
      fordere();
    };

    const ort = (ev: MouseEvent) => {
      const r = leinwand.current!.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };

    const zeigeCursor = (ev: PointerEvent) => {
      const s = st();
      const c = leinwand.current;
      if (!c) return;
      let an = false;
      if (s.onWahl) {
        const p = ort(ev);
        an = vorderstes(s.bild, p.x, p.y)?.teil.id !== undefined;
      }
      if (an !== s.anklickbar) {
        s.anklickbar = an;
        c.style.cursor = an ? "pointer" : "";
      }
    };

    const ab = (ev: PointerEvent) => {
      const s = st();
      const c = leinwand.current;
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
      const c = leinwand.current;
      if (c?.hasPointerCapture(ev.pointerId)) c.releasePointerCapture(ev.pointerId);
      huelle.current?.classList.remove("zieht");
      if (s.eilig) fordere();
      if (ev.type === "pointerup" && !zug.gezogen && zug.taste === 0 && s.onWahl) {
        const p = ort(ev);
        s.onWahl(vorderstes(s.bild, p.x, p.y)?.teil.id ?? null, { umschalt: ev.shiftKey });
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

    return { zeichne, fordere, blick, zurueck, ab, bewegt, auf, rad, taste };
  }, []);

  // Einmal: Größe verfolgen, Rad (nicht passiv), Wechsel hell/dunkel und Schriftgröße.
  useEffect(() => {
    const el = huelle.current;
    const c = leinwand.current;
    if (!el || !c || !probe.current) return;
    const st = () => zustand.current!;
    st().farben = new Farben(probe.current);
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
    c.addEventListener("wheel", werk.rad, { passive: false });

    const farbwechsel = () => {
      st().farben?.erneuere();
      werk.fordere();
    };
    const wurzel = new MutationObserver(farbwechsel);
    wurzel.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style", "class"] });
    const schema = matchMedia("(prefers-color-scheme: dark)");
    schema.addEventListener("change", farbwechsel);

    return () => {
      beobachter.disconnect();
      removeEventListener("resize", messe);
      c.removeEventListener("wheel", werk.rad);
      wurzel.disconnect();
      schema.removeEventListener("change", farbwechsel);
      const s = st();
      if (s.bildWunsch) cancelAnimationFrame(s.bildWunsch);
      s.bildWunsch = 0;
    };
  }, []);

  // Szene, Auswahl oder Schlüssel geändert: neu zeichnen (die Kamera bleibt stehen).
  useEffect(() => {
    werk.fordere();
  }, [szene, wahl, props.merkKey]);

  return (
    <div class="drei" ref={huelle}>
      <span class="drei-probe" ref={probe} aria-hidden="true" />
      <canvas
        ref={leinwand}
        role="img"
        aria-label="3D-Ansicht. Pfeiltasten drehen, Umschalt und Pfeiltasten verschieben, Plus und Minus zoomen, 0 setzt zurück."
        tabIndex={0}
        onPointerDown={werk.ab}
        onPointerMove={werk.bewegt}
        onPointerUp={werk.auf}
        onPointerCancel={werk.auf}
        onDblClick={werk.zurueck}
        onKeyDown={werk.taste}
        onContextMenu={(ev) => ev.preventDefault()}
        onAuxClick={(ev) => ev.preventDefault()}
      />
      {szene.leer ? (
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

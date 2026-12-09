/**
 * Farben der 3D-Ansicht: löst CSS-Farben (auch `var(--…)`) über ein unsichtbares Element zu
 * Zahlen auf und merkt sie sich. Nach einem Wechsel hell/dunkel: `erneuere()`.
 */
export type RGBA = readonly [number, number, number, number];

export class Farben {
  private readonly merk = new Map<string, RGBA>();
  private readonly fertig = new Map<string, string>();
  private hilfe: CanvasRenderingContext2D | null = null;
  dunkel = false;
  private readonly probe: HTMLElement;

  constructor(probe: HTMLElement) {
    this.probe = probe;
    this.erneuere();
  }

  /** Nach einem Wechsel hell/dunkel: alles neu auflösen. */
  erneuere(): void {
    this.merk.clear();
    this.fertig.clear();
    const [r, g, b] = this.loese("var(--surface)");
    this.dunkel = 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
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

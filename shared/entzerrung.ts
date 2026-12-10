/**
 * Perspektivische Entzerrung eines Fotos auf eine ebene Fläche (Wand, Boden, Decke).
 *
 * VERFAHREN
 * Ein Foto einer ebenen Fläche ist eine Zentralprojektion dieser Ebene. Zwischen Punkten der Ebene
 * (cm) und Pixeln des Fotos besteht deshalb eine projektive Abbildung (Homographie, 3 × 3-Matrix,
 * 8 Freiheitsgrade). Vier Passpunkte, von denen keine drei auf einer Geraden liegen, legen sie
 * eindeutig fest (lineares Gleichungssystem 8 × 8, vorher auf Schwerpunkt und mittleren Abstand √2
 * normiert, damit Pixel- und cm-Werte gut zusammen rechnen).
 * Für jedes Pixel des Ergebnisbildes wird der Punkt auf der Fläche bestimmt, über die Homographie
 * ins Foto abgebildet und dort bilinear abgetastet. Was außerhalb des Fotos liegt, bleibt durchsichtig.
 *
 * GRENZEN (bewusst, für die Dokumentation von Leitungen ausreichend)
 *  - Verzeichnung des Objektivs (tonnen-/kissenförmig) wird NICHT herausgerechnet. Gerade Kanten
 *    am Bildrand können deshalb leicht gebogen bleiben; Weitwinkel und Handy-Ultraweitwinkel
 *    verzeichnen am stärksten. Lage im Bild ist damit nur so genau wie Passpunkte und Objektiv.
 *  - Gilt nur für Punkte IN der Ebene: Was vor der Wand steht (Dosen, Rohre auf Putz), ist
 *    perspektivisch verschoben.
 *
 * Reine Funktionen ohne DOM; laufen in Node (Tests) und im Browser.
 */

export interface P2 {
  x: number;
  y: number;
}

/** 3 × 3-Matrix zeilenweise, h[8] = 1 nach dem Normieren. */
export type Homographie = readonly [number, number, number, number, number, number, number, number, number];

/** Abbildung eines Punktes; null, wenn er auf der Fluchtgeraden (oder dahinter) liegt. */
export function bilde(h: Homographie, p: P2): P2 | null {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  if (!(w > 1e-12)) return null;
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

function mal(a: readonly number[], b: readonly number[]): number[] {
  const r = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j]! += a[i * 3 + k]! * b[k * 3 + j]!;
  return r;
}

/** Normierung: Schwerpunkt in den Ursprung, mittlerer Abstand √2. Liefert T und T⁻¹. */
function normierung(pts: readonly P2[]): { t: number[]; inv: number[] } | null {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const d = pts.reduce((s, p) => s + Math.hypot(p.x - cx, p.y - cy), 0) / pts.length;
  if (!(d > 1e-9)) return null;
  const s = Math.SQRT2 / d;
  return { t: [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1], inv: [1 / s, 0, cx, 0, 1 / s, cy, 0, 0, 1] };
}

/** Löst A·x = b (n × n) mit Spaltenpivotsuche; null, wenn (fast) singulär. */
function loese(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(a[i]![k]!) > Math.abs(a[p]![k]!)) p = i;
    if (Math.abs(a[p]![k]!) < 1e-10) return null;
    [a[k], a[p]] = [a[p]!, a[k]!];
    [b[k], b[p]] = [b[p]!, b[k]!];
    for (let i = k + 1; i < n; i++) {
      const f = a[i]![k]! / a[k]![k]!;
      for (let j = k; j < n; j++) a[i]![j]! -= f * a[k]![j]!;
      b[i]! -= f * b[k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i]!;
    for (let j = i + 1; j < n; j++) s -= a[i]![j]! * x[j]!;
    x[i] = s / a[i]![i]!;
  }
  return x;
}

/** Doppelte Dreiecksfläche (Vorzeichen = Umlaufsinn). */
function kreuz(a: P2, b: P2, c: P2): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** true, wenn drei der vier Punkte (fast) auf einer Geraden liegen. */
export function entartet(pts: readonly P2[]): boolean {
  if (pts.length !== 4) return true;
  const n = normierung(pts);
  if (!n) return true;
  const q = pts.map((p) => ({ x: n.t[0]! * p.x + n.t[2]!, y: n.t[4]! * p.y + n.t[5]! }));
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [q[(i + 1) % 4]!, q[(i + 2) % 4]!, q[(i + 3) % 4]!];
    if (Math.abs(kreuz(a, b, c)) < 1e-3) return true;
  }
  return false;
}

export type HomographieErgebnis = { ok: true; h: Homographie } | { ok: false; grund: string };

/**
 * Homographie von `von` nach `nach` aus genau vier Punktpaaren.
 * Abgelehnt werden: drei Punkte auf einer Geraden (in einer der beiden Mengen) und Zuordnungen,
 * bei denen die Fluchtgerade zwischen den Punkten liegt (über Kreuz gesetzte Passpunkte).
 */
export function homographie(von: readonly P2[], nach: readonly P2[]): HomographieErgebnis {
  if (von.length !== 4 || nach.length !== 4) return { ok: false, grund: "Es werden genau vier Passpunkte gebraucht." };
  if (entartet(von)) return { ok: false, grund: "Drei Passpunkte auf der Fläche liegen auf einer Geraden oder fallen zusammen." };
  if (entartet(nach)) return { ok: false, grund: "Drei Passpunkte im Foto liegen auf einer Geraden oder fallen zusammen." };
  // Umlaufsinn an den vier Ecken: Bei gleicher Reihenfolge stimmt das Muster überein (oder ist
  // insgesamt gespiegelt). Sonst ist ein Viereck verdreht oder über Kreuz gesetzt.
  const muster = (q: readonly P2[]): string => q.map((_, i) => (kreuz(q[i]!, q[(i + 1) % 4]!, q[(i + 2) % 4]!) > 0 ? "+" : "-")).join("");
  const mv = muster(von);
  const mn = muster(nach);
  const gespiegelt = mn.replace(/[+-]/g, (c) => (c === "+" ? "-" : "+"));
  if (mv !== mn && mv !== gespiegelt) return { ok: false, grund: "Die Passpunkte sind über Kreuz gesetzt – Reihenfolge im Foto und auf der Fläche muss übereinstimmen." };
  const n1 = normierung(von)!;
  const n2 = normierung(nach)!;
  const v = von.map((p) => ({ x: n1.t[0]! * p.x + n1.t[2]!, y: n1.t[4]! * p.y + n1.t[5]! }));
  const w = nach.map((p) => ({ x: n2.t[0]! * p.x + n2.t[2]!, y: n2.t[4]! * p.y + n2.t[5]! }));
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = v[i]!;
    const { x: u, y: s } = w[i]!;
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -s * x, -s * y]);
    b.push(s);
  }
  const x = loese(a, b);
  if (!x) return { ok: false, grund: "Die Passpunkte ergeben keine eindeutige Abbildung." };
  let h = mal(n2.inv, mal([...x, 1], n1.t));
  // Vorzeichen so wählen, dass w an den Passpunkten positiv ist; alle vier müssen dasselbe haben.
  const ws = von.map((p) => h[6]! * p.x + h[7]! * p.y + h[8]!);
  if (ws.every((wi) => wi < 0)) h = h.map((e) => -e);
  else if (!ws.every((wi) => wi > 0)) return { ok: false, grund: "Die Passpunkte sind über Kreuz gesetzt – Reihenfolge im Foto und auf der Fläche muss übereinstimmen." };
  const s = h[8]!;
  return { ok: true, h: h.map((e) => e / s) as unknown as Homographie };
}

/** Raster des Ergebnisbildes für einen Bereich der Fläche (cm). */
export interface Raster {
  x0: number;
  y0: number;
  /** Pixel je cm. */
  pxProCm: number;
  breite: number;
  hoehe: number;
}

/**
 * Raster für einen Bereich: höchstens `maxPx` an der längsten Kante und nicht feiner als die
 * Auflösung, die das Foto hergibt (`fotoPxProCm`), mindestens aber 0,5 px/cm.
 */
export function rasterFuer(bereich: { x0: number; y0: number; x1: number; y1: number }, maxPx: number, fotoPxProCm = Infinity): Raster {
  const b = Math.max(1e-6, bereich.x1 - bereich.x0);
  const h = Math.max(1e-6, bereich.y1 - bereich.y0);
  const pxProCm = Math.max(0.5, Math.min(maxPx / Math.max(b, h), fotoPxProCm));
  return { x0: bereich.x0, y0: bereich.y0, pxProCm, breite: Math.max(1, Math.round(b * pxProCm)), hoehe: Math.max(1, Math.round(h * pxProCm)) };
}

/**
 * Ungefähre Auflösung des Fotos auf der Fläche in Pixel je cm (Mittel über die Passpunkte):
 * Länge der Kanten des Passpunkt-Vierecks im Foto geteilt durch ihre Länge auf der Fläche.
 */
export function fotoAufloesung(paare: readonly { bild: P2; flaeche: P2 }[]): number {
  let px = 0;
  let cm = 0;
  for (let i = 0; i < paare.length; i++) {
    const a = paare[i]!;
    const b = paare[(i + 1) % paare.length]!;
    px += Math.hypot(b.bild.x - a.bild.x, b.bild.y - a.bild.y);
    cm += Math.hypot(b.flaeche.x - a.flaeche.x, b.flaeche.y - a.flaeche.y);
  }
  return cm > 0 ? px / cm : 1;
}

export interface Bilddaten {
  breite: number;
  hoehe: number;
  /** RGBA, zeilenweise (wie ImageData.data). */
  daten: Uint8ClampedArray;
}

/**
 * Entzerrtes Bild berechnen. `zuFoto` bildet Flächenpunkte (cm) auf Fotopixel ab.
 * Pixelmitte (i + 0,5) wird abgetastet; Fotopixel-Koordinaten zählen ebenfalls von der Ecke des
 * Bildes (Pixel j deckt j … j + 1 ab).
 */
export function entzerre(quelle: Bilddaten, zuFoto: Homographie, r: Raster): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(r.breite * r.hoehe * 4);
  const { breite: qb, hoehe: qh, daten: q } = quelle;
  const h = zuFoto;
  for (let j = 0; j < r.hoehe; j++) {
    const y = r.y0 + (j + 0.5) / r.pxProCm;
    for (let i = 0; i < r.breite; i++) {
      const x = r.x0 + (i + 0.5) / r.pxProCm;
      const w = h[6] * x + h[7] * y + h[8];
      if (!(w > 1e-12)) continue;
      // Pixelmitten liegen bei j + 0,5: für die bilineare Abtastung um eine halbe Zelle verschieben.
      const u = (h[0] * x + h[1] * y + h[2]) / w - 0.5;
      const v = (h[3] * x + h[4] * y + h[5]) / w - 0.5;
      if (u < -0.5 || v < -0.5 || u > qb - 0.5 || v > qh - 0.5) continue;
      const u0 = Math.max(0, Math.min(qb - 1, Math.floor(u)));
      const v0 = Math.max(0, Math.min(qh - 1, Math.floor(v)));
      const u1 = Math.min(qb - 1, u0 + 1);
      const v1 = Math.min(qh - 1, v0 + 1);
      const fu = Math.max(0, Math.min(1, u - u0));
      const fv = Math.max(0, Math.min(1, v - v0));
      const a = (v0 * qb + u0) * 4;
      const b = (v0 * qb + u1) * 4;
      const c = (v1 * qb + u0) * 4;
      const d = (v1 * qb + u1) * 4;
      const o = (j * r.breite + i) * 4;
      for (let k = 0; k < 4; k++) {
        const oben = q[a + k]! + (q[b + k]! - q[a + k]!) * fu;
        const unten = q[c + k]! + (q[d + k]! - q[c + k]!) * fu;
        out[o + k] = oben + (unten - oben) * fv;
      }
    }
  }
  return out;
}

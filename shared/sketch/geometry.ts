/**
 * Vektor- und Polygon-Helfer des Zeichenkerns. Einheiten: cm und Grad.
 * Die y-Achse zeigt nach unten (Bildschirm), siehe model.ts:
 * positive Winkel und positive Flächen = im Uhrzeigersinn auf dem Bildschirm.
 */

export interface Vec {
  x: number;
  y: number;
}

/** Vieleck als Folge von Ecken, ohne Wiederholung der ersten Ecke am Ende. */
export type Polygon = Vec[];

export const EPS = 1e-9;

export const vec = (x: number, y: number): Vec => ({ x, y });
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Vec, f: number): Vec => ({ x: a.x * f, y: a.y * f });
export const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y;
/** z-Anteil des Kreuzprodukts. Positiv, wenn b auf dem Bildschirm im Uhrzeigersinn von a liegt. */
export const cross = (a: Vec, b: Vec): number => a.x * b.y - a.y * b.x;
export const laenge = (a: Vec): number => Math.hypot(a.x, a.y);
export const abstand = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
export const mitte = (a: Vec, b: Vec): Vec => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const lerp = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Einheitsvektor; für den Nullvektor (1, 0). */
export function einheit(a: Vec): Vec {
  const l = laenge(a);
  return l < EPS ? { x: 1, y: 0 } : { x: a.x / l, y: a.y / l };
}

/** Normale der Richtung d: (-dy, dx), normiert. Liegt auf dem Bildschirm rechts der Laufrichtung. */
export function normale(d: Vec): Vec {
  const e = einheit(d);
  return { x: -e.y, y: e.x };
}

export const gradZuRad = (g: number): number => (g * Math.PI) / 180;
export const radZuGrad = (r: number): number => (r * 180) / Math.PI;

/** Winkel auf (-180, 180] bringen. */
export function normWinkel(grad: number): number {
  let w = grad % 360;
  if (w > 180) w -= 360;
  if (w <= -180) w += 360;
  return w;
}

/** Richtungswinkel eines Vektors in Grad: 0 = rechts, +90 = unten (Bildschirm). */
export function richtungGrad(d: Vec): number {
  return radZuGrad(Math.atan2(d.y, d.x));
}

/** Einheitsvektor zum Richtungswinkel. */
export function richtung(grad: number): Vec {
  const r = gradZuRad(grad);
  return { x: Math.cos(r), y: Math.sin(r) };
}

/** Drehung von d1 nach d2 in Grad, (-180, 180]; positiv im Uhrzeigersinn (Bildschirm). */
export function winkelZwischen(d1: Vec, d2: Vec): number {
  return normWinkel(radZuGrad(Math.atan2(cross(d1, d2), dot(d1, d2))));
}

/** Vektor um den Ursprung drehen (Grad, positiv im Uhrzeigersinn auf dem Bildschirm). */
export function drehe(v: Vec, grad: number): Vec {
  const r = gradZuRad(grad);
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

export interface Projektion {
  /** Fußpunkt. */
  punkt: Vec;
  /** Lage entlang a→b: 0 = a, 1 = b (bei der Strecke auf 0…1 begrenzt). */
  t: number;
  /** Abstand des Punkts zum Fußpunkt. */
  abstand: number;
}

/** Senkrechte Projektion auf die Gerade durch a und b. */
export function projektionAufGerade(p: Vec, a: Vec, b: Vec): Projektion {
  const d = sub(b, a);
  const l2 = dot(d, d);
  const t = l2 < EPS ? 0 : dot(sub(p, a), d) / l2;
  const punkt = lerp(a, b, t);
  return { punkt, t, abstand: abstand(p, punkt) };
}

/** Nächster Punkt auf der Strecke a–b. */
export function projektionAufStrecke(p: Vec, a: Vec, b: Vec): Projektion {
  const g = projektionAufGerade(p, a, b);
  const t = Math.min(1, Math.max(0, g.t));
  const punkt = lerp(a, b, t);
  return { punkt, t, abstand: abstand(p, punkt) };
}

/** Abstand zur Geraden mit Vorzeichen: positiv auf der Seite der Normalen (rechts von a→b). */
export function abstandZurGeradeMitVorzeichen(p: Vec, a: Vec, b: Vec): number {
  const d = sub(b, a);
  const l = laenge(d);
  return l < EPS ? abstand(p, a) : cross(d, sub(p, a)) / l;
}

export interface Schnitt {
  punkt: Vec;
  /** Lage auf der ersten Geraden (0 = a1, 1 = b1). */
  t: number;
  /** Lage auf der zweiten Geraden (0 = a2, 1 = b2). */
  u: number;
}

/** Schnitt zweier Geraden; null bei (fast) parallelen Geraden. */
export function schnittGeraden(a1: Vec, b1: Vec, a2: Vec, b2: Vec): Schnitt | null {
  const d1 = sub(b1, a1);
  const d2 = sub(b2, a2);
  const den = cross(d1, d2);
  if (Math.abs(den) < 1e-9 * (laenge(d1) * laenge(d2) + EPS)) return null;
  const w = sub(a2, a1);
  const t = cross(w, d2) / den;
  const u = cross(w, d1) / den;
  return { punkt: lerp(a1, b1, t), t, u };
}

/** Schnitt zweier Strecken (Endpunkte eingeschlossen, mit Toleranz `tol` in t/u); sonst null. */
export function schnittStrecken(a1: Vec, b1: Vec, a2: Vec, b2: Vec, tol = 1e-9): Schnitt | null {
  const s = schnittGeraden(a1, b1, a2, b2);
  if (!s) return null;
  if (s.t < -tol || s.t > 1 + tol || s.u < -tol || s.u > 1 + tol) return null;
  return s;
}

/** Schuhband-Fläche mit Vorzeichen (cm²). Positiv = im Uhrzeigersinn auf dem Bildschirm. */
export function flaecheMitVorzeichen(poly: readonly Vec[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    s += cross(p, q);
  }
  return s / 2;
}

/** Fläche in cm². */
export function flaeche(poly: readonly Vec[]): number {
  return Math.abs(flaecheMitVorzeichen(poly));
}

/** Umfang in cm. */
export function umfang(poly: readonly Vec[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) s += abstand(poly[i]!, poly[(i + 1) % poly.length]!);
  return s;
}

/** Flächenschwerpunkt; bei entarteten Polygonen das Mittel der Ecken. */
export function schwerpunkt(poly: readonly Vec[]): Vec {
  const a = flaecheMitVorzeichen(poly);
  if (Math.abs(a) < EPS) {
    if (poly.length === 0) return { x: 0, y: 0 };
    let sx = 0;
    let sy = 0;
    for (const p of poly) {
      sx += p.x;
      sy += p.y;
    }
    return { x: sx / poly.length, y: sy / poly.length };
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const k = cross(p, q);
    cx += (p.x + q.x) * k;
    cy += (p.y + q.y) * k;
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

/** Punkt im Polygon (Strahlverfahren). Punkte genau auf dem Rand gelten je nach Lage als innen oder außen. */
export function punktInPolygon(p: Vec, poly: readonly Vec[]): boolean {
  let innen = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) innen = !innen;
  }
  return innen;
}

/** Kleinster Abstand eines Punkts zum Rand des Polygons. */
export function abstandZumRand(p: Vec, poly: readonly Vec[]): number {
  let min = Infinity;
  for (let i = 0; i < poly.length; i++) {
    min = Math.min(min, projektionAufStrecke(p, poly[i]!, poly[(i + 1) % poly.length]!).abstand);
  }
  return min;
}

/** Linie parallel versetzen; positiver Abstand = zur Seite der Normalen (rechts von a→b). */
export function versetzeLinie(a: Vec, b: Vec, abstandCm: number): [Vec, Vec] {
  const n = mul(normale(sub(b, a)), abstandCm);
  return [add(a, n), add(b, n)];
}

/**
 * Kanten eines Polygons einzeln nach INNEN versetzen (`nachInnen[i]` gehört
 * zur Kante von Ecke i nach Ecke i+1; negative Werte versetzen nach außen).
 * Neue Ecken sind die Schnittpunkte benachbarter versetzter Kanten.
 * Grenzen: Liegen zwei Nachbarkanten in einer Flucht, aber mit
 * verschiedenem Versatz, entsteht eine Näherung (Mittel der beiden); Kanten,
 * die durch den Versatz verschwinden oder sich überschneiden, werden nicht
 * bereinigt.
 */
export function versetzePolygonKanten(poly: readonly Vec[], nachInnen: readonly number[]): Polygon {
  const n = poly.length;
  if (n < 3) return poly.map((p) => ({ ...p }));
  // Bei positivem Umlauf (Uhrzeigersinn, y unten) liegt das Innere auf der Seite der Normalen.
  const vz = flaecheMitVorzeichen(poly) >= 0 ? 1 : -1;
  const kanten: [Vec, Vec][] = [];
  for (let i = 0; i < n; i++) {
    kanten.push(versetzeLinie(poly[i]!, poly[(i + 1) % n]!, vz * (nachInnen[i] ?? 0)));
  }
  const aus: Polygon = [];
  for (let i = 0; i < n; i++) {
    const vor = kanten[(i - 1 + n) % n]!;
    const nach = kanten[i]!;
    const s = schnittGeraden(vor[0], vor[1], nach[0], nach[1]);
    aus.push(s ? s.punkt : mitte(vor[1], nach[0]));
  }
  return aus;
}

/**
 * Punkt für die Beschriftung, sicher im Inneren, auch bei nicht-konvexen
 * Polygonen (L-, U-Form). Verfahren: waagrechte Schnittlinien durch das
 * Polygon, je Schnittlinie die Mitten der inneren Abschnitte als Kandidaten,
 * dazu der Schwerpunkt; gewählt wird der Kandidat mit dem größten Abstand
 * zum Rand. `loecher` (z. B. Inseln im Raum) werden gemieden.
 */
export function labelPunkt(poly: readonly Vec[], loecher: readonly (readonly Vec[])[] = [], zeilen = 24): Vec {
  if (poly.length < 3) return schwerpunkt(poly);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const guete = (p: Vec): number => {
    if (!punktInPolygon(p, poly)) return -1;
    let d = abstandZumRand(p, poly);
    for (const l of loecher) {
      if (punktInPolygon(p, l)) return -1;
      d = Math.min(d, abstandZumRand(p, l));
    }
    return d;
  };
  const c = schwerpunkt(poly);
  let best = c;
  // Der Schwerpunkt bekommt einen kleinen Vorzug: er wirkt bei einfachen Räumen am ruhigsten.
  let bestG = guete(c) * 1.15;
  const ringe = [poly, ...loecher];
  for (let z = 0; z < zeilen; z++) {
    const y = minY + ((z + 0.5) / zeilen) * (maxY - minY);
    const xs: number[] = [];
    for (const ring of ringe) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i]!;
        const b = ring[j]!;
        if (a.y > y !== b.y > y) xs.push(((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x);
      }
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const kandidat = { x: (xs[i]! + xs[i + 1]!) / 2, y };
      const g = guete(kandidat);
      if (g > bestG) {
        bestG = g;
        best = kandidat;
      }
    }
  }
  return best;
}

/** Ecken eines gedrehten Rechtecks um seine Mitte (Reihenfolge: im Uhrzeigersinn auf dem Bildschirm). */
export function rechteckPolygon(mittelpunkt: Vec, breite: number, tiefe: number, winkelGrad: number): Polygon {
  const ecken: Vec[] = [
    { x: -breite / 2, y: -tiefe / 2 },
    { x: breite / 2, y: -tiefe / 2 },
    { x: breite / 2, y: tiefe / 2 },
    { x: -breite / 2, y: tiefe / 2 },
  ];
  return ecken.map((e) => add(mittelpunkt, drehe(e, winkelGrad)));
}

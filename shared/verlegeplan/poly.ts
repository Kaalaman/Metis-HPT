/**
 * Geometrie-Helfer für den Verlegeplan. Eigenständig (keine Importe aus
 * shared/raum oder shared/sketch). Alle Längen in cm, Flächenkoordinaten.
 *
 * Schneideverfahren (`schneide`): "Kanten zerlegen und einordnen".
 *  1. Alle Kanten beider Formen (Fläche mit Aussparungen, Schneideform)
 *     werden an allen gegenseitigen Schnitt- und Berührpunkten zerlegt, auch
 *     bei deckungsgleichen (kollinearen) Kanten.
 *  2. Jedes Teilstück wird eingeordnet: Ein Prüfpunkt knapp links und knapp
 *     rechts der Mitte zeigt, ob dort das Ergebnis liegt (innerhalb der
 *     Schneideform UND innerhalb der Fläche UND in keiner Aussparung).
 *     Behalten werden nur Teilstücke mit genau einer Ergebnis-Seite; sie
 *     werden so gerichtet, dass das Ergebnis links liegt.
 *  3. Die gerichteten Teilstücke werden zu Ringen verkettet (an Knoten mit
 *     mehreren Möglichkeiten: am weitesten links abbiegen, damit Stücke, die
 *     sich nur in einem Punkt berühren, getrennt bleiben).
 *  4. Ringe mit positivem Umlauf sind Außenränder, negative sind Löcher und
 *     werden dem umschließenden Außenrand zugeordnet.
 * Das Verfahren kommt ohne Sonderfälle für deckungsgleiche Kanten aus – beim
 * Verlegen der Normalfall (Plattenkante liegt auf der Wand). Es gilt für
 * beliebige, auch nicht-konvexe Flächen mit Aussparungen; Aussparungen dürfen
 * den Rand berühren oder überragen. Grenze: Details kleiner als etwa
 * 0,0001 cm werden nicht aufgelöst.
 */

export interface Pt {
  x: number;
  y: number;
}

/** Eine Fläche: Außenrand und Aussparungen, jeweils als Vieleck in cm. Umlaufsinn beliebig. */
export interface Flaeche {
  punkte: Pt[];
  aussparungen: Pt[][];
}

/** Ein zusammenhängendes Teilstück: Außenrand (positiver Umlauf) und Löcher. */
export interface Stueck {
  punkte: Pt[];
  loecher: Pt[][];
}

/** Punkte, die näher beieinander liegen, gelten als derselbe Punkt (cm). */
export const PUNKT_EPS = 1e-6;
/** Abstand der Prüfpunkte links/rechts einer Kante beim Einordnen (cm). */
export const SEITE_EPS = 1e-5;

/** Flächeninhalt mit Vorzeichen (Gaußsche Trapezformel); positiv bei Umlauf von +x nach +y. */
export function flaecheMitVorzeichen(p: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

export function ringFlaeche(p: readonly Pt[]): number {
  return Math.abs(flaecheMitVorzeichen(p));
}

/** Punkt im Vieleck (Strahlverfahren, gerade/ungerade). Punkte genau auf dem Rand sind nicht definiert. */
export function punktImRing(q: Pt, p: readonly Pt[]): boolean {
  let innen = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i]!;
    const b = p[j]!;
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) innen = !innen;
  }
  return innen;
}

/** Punkt in der Fläche: im Außenrand und in keiner Aussparung. */
export function punktInFlaeche(q: Pt, f: Flaeche): boolean {
  if (!punktImRing(q, f.punkte)) return false;
  for (const a of f.aussparungen) if (punktImRing(q, a)) return false;
  return true;
}

export interface Rahmen {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function rahmenVon(p: readonly Pt[]): Rahmen {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const q of p) {
    if (q.x < x0) x0 = q.x;
    if (q.x > x1) x1 = q.x;
    if (q.y < y0) y0 = q.y;
    if (q.y > y1) y1 = q.y;
  }
  return { x0, y0, x1, y1 };
}

/** Dreht um den Ursprung `o` um `grad` (von +x nach +y) – bzw. zurück mit negativem Winkel. */
export function drehe(p: Pt, o: Pt, grad: number): Pt {
  const w = (grad * Math.PI) / 180;
  const c = Math.cos(w);
  const s = Math.sin(w);
  const dx = p.x - o.x;
  const dy = p.y - o.y;
  return { x: o.x + dx * c - dy * s, y: o.y + dx * s + dy * c };
}

/**
 * Flächenkoordinaten → Rasterkoordinaten (u entlang der Verlegerichtung, v quer dazu).
 * `ursprung` wird zu (0,0); `grad` ist der Winkel der u-Achse gegen die x-Achse.
 */
export function inRaster(p: Pt, ursprung: Pt, grad: number): Pt {
  const w = (grad * Math.PI) / 180;
  const c = Math.cos(w);
  const s = Math.sin(w);
  const dx = p.x - ursprung.x;
  const dy = p.y - ursprung.y;
  return { x: dx * c + dy * s, y: -dx * s + dy * c };
}

/** Umkehrung von `inRaster`. */
export function ausRaster(p: Pt, ursprung: Pt, grad: number): Pt {
  const w = (grad * Math.PI) / 180;
  const c = Math.cos(w);
  const s = Math.sin(w);
  return { x: ursprung.x + p.x * c - p.y * s, y: ursprung.y + p.x * s + p.y * c };
}

/** Schneidet die Strecke a–b das (geschlossene, um `eps` erweiterte) achsparallele Rechteck? */
export function streckeTrifftRahmen(a: Pt, b: Pt, r: Rahmen, eps = PUNKT_EPS): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - (r.x0 - eps), r.x1 + eps - a.x, a.y - (r.y0 - eps), r.y1 + eps - a.y];
  for (let i = 0; i < 4; i++) {
    const pi = p[i]!;
    const qi = q[i]!;
    if (pi === 0) {
      if (qi < 0) return false;
    } else {
      const t = qi / pi;
      if (pi < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return true;
}

export interface VersatzErgebnis {
  punkte: Pt[];
  /**
   * false, wenn das Ergebnis nur eine Näherung ist oder verworfen werden muss:
   * eine Kante ist beim Versetzen umgeklappt oder verschwunden (Abstand größer
   * als die örtliche Breite der Form).
   */
  exakt: boolean;
  /** true, wenn nach dem Versetzen nichts übrig bleibt. */
  leer: boolean;
}

/**
 * Versetzt alle Kanten eines Vielecks parallel um `d` cm: d > 0 nach innen
 * (Form wird kleiner), d < 0 nach außen. Ecken werden auf Gehrung verlängert
 * (Schnitt der versetzten Nachbarkanten).
 * Exakt für konvexe Vielecke und für nicht-konvexe, solange keine Kante
 * verschwindet und sich versetzte Kanten nicht überkreuzen (Abstand klein
 * gegen die Abmessungen der Form). Andernfalls Näherung: `exakt = false`.
 */
export function versetzeRing(p: readonly Pt[], d: number): VersatzErgebnis {
  const n = p.length;
  if (n < 3) return { punkte: [], exakt: true, leer: true };
  if (d === 0) return { punkte: p.map((q) => ({ x: q.x, y: q.y })), exakt: true, leer: false };
  const sinn = flaecheMitVorzeichen(p) >= 0 ? 1 : -1;
  // Versetzte Geraden je Kante: Punkt + Richtung.
  const linien: { px: number; py: number; dx: number; dy: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % n]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < PUNKT_EPS) continue;
    // Innen liegt bei positivem Umlauf links der Kante: (-dy, dx).
    const nx = (-dy / len) * sinn;
    const ny = (dx / len) * sinn;
    linien.push({ px: a.x + nx * d, py: a.y + ny * d, dx: dx / len, dy: dy / len });
  }
  const m = linien.length;
  if (m < 3) return { punkte: [], exakt: true, leer: true };
  const out: Pt[] = [];
  for (let i = 0; i < m; i++) {
    const l0 = linien[(i + m - 1) % m]!;
    const l1 = linien[i]!;
    const det = l0.dx * l1.dy - l0.dy * l1.dx;
    if (Math.abs(det) < 1e-9) {
      // Nachbarkanten parallel: Anfangspunkt der versetzten Kante übernehmen.
      out.push({ x: l1.px, y: l1.py });
    } else {
      const t = ((l1.px - l0.px) * l1.dy - (l1.py - l0.py) * l1.dx) / det;
      out.push({ x: l0.px + l0.dx * t, y: l0.py + l0.dy * t });
    }
  }
  // Prüfung: Jede Kante muss ihre Richtung behalten haben.
  let exakt = true;
  for (let i = 0; i < m; i++) {
    const a = out[i]!;
    const b = out[(i + 1) % m]!;
    const l = linien[i]!;
    const s = (b.x - a.x) * l.dx + (b.y - a.y) * l.dy;
    if (s < -PUNKT_EPS) exakt = false;
  }
  const f = flaecheMitVorzeichen(out) * sinn;
  const leer = f <= 1e-9 || (!exakt && d > 0 && f <= 1e-9);
  return { punkte: leer ? [] : out, exakt, leer };
}

/**
 * Fläche mit Randabstand: Außenrand um `d` cm nach innen, Aussparungen um `d`
 * nach außen versetzt (Dehnungsfuge auch um Aussparungen).
 */
export function flaecheMitRandabstand(f: Flaeche, d: number): { flaeche: Flaeche; exakt: boolean; leer: boolean } {
  if (d <= 0) return { flaeche: f, exakt: true, leer: f.punkte.length < 3 };
  const a = versetzeRing(f.punkte, d);
  let exakt = a.exakt;
  const aus: Pt[][] = [];
  for (const h of f.aussparungen) {
    if (h.length < 3) continue;
    const v = versetzeRing(h, -d);
    exakt = exakt && v.exakt;
    if (!v.leer) aus.push(v.punkte);
  }
  return { flaeche: { punkte: a.punkte, aussparungen: aus }, exakt, leer: a.leer };
}

/** Nettofläche in cm²: (Fläche ∩ nichts weiter) = Außenrand minus Aussparungen, auch wenn diese überlappen oder überragen. */
export function flaecheNetto_cm2(f: Flaeche): number {
  if (f.punkte.length < 3) return 0;
  if (f.aussparungen.length === 0) return ringFlaeche(f.punkte);
  const r = rahmenVon(f.punkte);
  const rand = [
    { x: r.x0 - 1, y: r.y0 - 1 },
    { x: r.x1 + 1, y: r.y0 - 1 },
    { x: r.x1 + 1, y: r.y1 + 1 },
    { x: r.x0 - 1, y: r.y1 + 1 },
  ];
  let s = 0;
  for (const t of schneide(f, rand)) s += stueckFlaeche(t);
  return s;
}

export function stueckFlaeche(s: Stueck): number {
  let f = ringFlaeche(s.punkte);
  for (const l of s.loecher) f -= ringFlaeche(l);
  return f;
}

interface Kante {
  a: Pt;
  b: Pt;
}

function kantenVon(p: readonly Pt[], out: Kante[], filter?: Rahmen): void {
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    if (Math.abs(a.x - b.x) < PUNKT_EPS && Math.abs(a.y - b.y) < PUNKT_EPS) continue;
    if (filter && !streckeTrifftRahmen(a, b, filter)) continue;
    out.push({ a, b });
  }
}

/** Parameter t (0..1) von q auf a–b, wenn q auf der Strecke liegt; sonst null. */
function paramAuf(q: Pt, k: Kante): number | null {
  const dx = k.b.x - k.a.x;
  const dy = k.b.y - k.a.y;
  const l2 = dx * dx + dy * dy;
  const t = ((q.x - k.a.x) * dx + (q.y - k.a.y) * dy) / l2;
  if (t < 0 || t > 1) return null;
  const px = k.a.x + t * dx - q.x;
  const py = k.a.y + t * dy - q.y;
  if (px * px + py * py > PUNKT_EPS * PUNKT_EPS) return null;
  return t;
}

/** Echter Kreuzungspunkt zweier nicht paralleler Strecken als Parameter auf k; sonst null. */
function kreuzung(k: Kante, o: Kante): number | null {
  const rx = k.b.x - k.a.x;
  const ry = k.b.y - k.a.y;
  const sx = o.b.x - o.a.x;
  const sy = o.b.y - o.a.y;
  const det = rx * sy - ry * sx;
  if (Math.abs(det) < 1e-12 * (Math.hypot(rx, ry) * Math.hypot(sx, sy) + 1e-300)) return null;
  const qx = o.a.x - k.a.x;
  const qy = o.a.y - k.a.y;
  const t = (qx * sy - qy * sx) / det;
  const u = (qx * ry - qy * rx) / det;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return t;
}

/**
 * Schnittmenge einer Fläche (mit Aussparungen) mit einer einfachen
 * Schneideform (z. B. Plattenrechteck). Ergebnis: null bis mehrere Teilstücke.
 * Verfahren siehe Kopf der Datei.
 */
export function schneide(f: Flaeche, form: readonly Pt[]): Stueck[] {
  if (f.punkte.length < 3 || form.length < 3) return [];
  const rf = rahmenVon(form);
  const kanten: Kante[] = [];
  kantenVon(f.punkte, kanten, rf);
  for (const a of f.aussparungen) if (a.length >= 3) kantenVon(a, kanten, rf);
  kantenVon(form, kanten);

  // Punktverzeichnis: nahe Punkte fallen zusammen.
  const pts: Pt[] = [];
  const idVon = (q: Pt): number => {
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      if (Math.abs(p.x - q.x) <= PUNKT_EPS && Math.abs(p.y - q.y) <= PUNKT_EPS) return i;
    }
    pts.push({ x: q.x, y: q.y });
    return pts.length - 1;
  };

  const innen = (q: Pt): boolean => punktImRing(q, form) && punktInFlaeche(q, f);

  // 1. Zerlegen, 2. Einordnen.
  const gesehen = new Set<string>();
  const gerichtet: { von: number; nach: number; benutzt: boolean }[] = [];
  for (let i = 0; i < kanten.length; i++) {
    const k = kanten[i]!;
    const ts: number[] = [0, 1];
    for (let j = 0; j < kanten.length; j++) {
      if (i === j) continue;
      const o = kanten[j]!;
      const ta = paramAuf(o.a, k);
      if (ta != null) ts.push(ta);
      const tb = paramAuf(o.b, k);
      if (tb != null) ts.push(tb);
      const tk = kreuzung(k, o);
      if (tk != null) ts.push(tk);
    }
    ts.sort((x, y) => x - y);
    let vor = idVon(k.a);
    for (let n = 1; n < ts.length; n++) {
      const t = ts[n]!;
      const q = { x: k.a.x + (k.b.x - k.a.x) * t, y: k.a.y + (k.b.y - k.a.y) * t };
      const id = idVon(q);
      if (id === vor) continue;
      const von = vor;
      vor = id;
      const schluessel = von < id ? `${von}/${id}` : `${id}/${von}`;
      if (gesehen.has(schluessel)) continue;
      gesehen.add(schluessel);
      const a = pts[von]!;
      const b = pts[id]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const nx = (-dy / len) * SEITE_EPS;
      const ny = (dx / len) * SEITE_EPS;
      const links = innen({ x: mx + nx, y: my + ny });
      const rechts = innen({ x: mx - nx, y: my - ny });
      if (links === rechts) continue;
      gerichtet.push(links ? { von, nach: id, benutzt: false } : { von: id, nach: von, benutzt: false });
    }
  }

  // 3. Verketten.
  const ab = new Map<number, number[]>();
  gerichtet.forEach((g, i) => {
    const l = ab.get(g.von);
    if (l) l.push(i);
    else ab.set(g.von, [i]);
  });
  const ringe: Pt[][] = [];
  for (let s = 0; s < gerichtet.length; s++) {
    const start = gerichtet[s]!;
    if (start.benutzt) continue;
    const ring: number[] = [];
    let akt = start;
    let ok = false;
    for (let schritt = 0; schritt <= gerichtet.length; schritt++) {
      akt.benutzt = true;
      ring.push(akt.von);
      if (akt.nach === start.von) {
        ok = true;
        break;
      }
      const a = pts[akt.von]!;
      const b = pts[akt.nach]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      let beste: (typeof gerichtet)[number] | null = null;
      let besterWinkel = -Infinity;
      for (const i of ab.get(akt.nach) ?? []) {
        const g = gerichtet[i]!;
        if (g.benutzt) continue;
        const c = pts[g.nach]!;
        const ex = c.x - b.x;
        const ey = c.y - b.y;
        // Winkel der Abbiegung: positiv = nach links.
        const w = Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey);
        if (w > besterWinkel) {
          besterWinkel = w;
          beste = g;
        }
      }
      if (!beste) break;
      akt = beste;
    }
    if (ok && ring.length >= 3) ringe.push(ring.map((i) => pts[i]!));
  }

  // 4. Außenränder und Löcher.
  const aussen: Stueck[] = [];
  const loecher: Pt[][] = [];
  for (const r of ringe) {
    const fl = flaecheMitVorzeichen(r);
    if (Math.abs(fl) < 1e-9) continue;
    if (fl > 0) aussen.push({ punkte: bereinige(r), loecher: [] });
    else loecher.push(r);
  }
  for (const l of loecher) {
    // Prüfpunkt knapp links der ersten Lochkante liegt im Material.
    const a = l[0]!;
    const b = l[1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const q = {
      x: (a.x + b.x) / 2 - ((b.y - a.y) / len) * SEITE_EPS,
      y: (a.y + b.y) / 2 + ((b.x - a.x) / len) * SEITE_EPS,
    };
    const ziel = aussen.find((s) => punktImRing(q, s.punkte));
    if (ziel) ziel.loecher.push(bereinige(l));
  }
  return aussen;
}

/** Entfernt Zwischenpunkte auf gerader Linie (entstehen durch das Zerlegen). */
function bereinige(r: Pt[]): Pt[] {
  const out: Pt[] = [];
  const n = r.length;
  for (let i = 0; i < n; i++) {
    const a = r[(i + n - 1) % n]!;
    const b = r[i]!;
    const c = r[(i + 1) % n]!;
    const kreuz = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const skalar = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
    const l = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y);
    if (Math.abs(kreuz) <= 1e-9 * l && skalar > 0) continue;
    out.push(b);
  }
  return out.length >= 3 ? out : r;
}

/**
 * Abschnitte einer waagrechten Linie y = c innerhalb der Fläche, als sortierte
 * Liste [x0, x1]. Liegt die Linie genau auf einem Rand, zählt sie als innen
 * (es wird knapp darüber und darunter geprüft und das längere Ergebnis genommen).
 */
export function linieInFlaeche(f: Flaeche, c: number): [number, number][] {
  const a = linieRoh(f, c + SEITE_EPS);
  const b = linieRoh(f, c - SEITE_EPS);
  const sum = (l: [number, number][]): number => l.reduce((s, i) => s + i[1] - i[0], 0);
  return sum(a) >= sum(b) ? a : b;
}

function schnitteX(p: readonly Pt[], c: number): number[] {
  const xs: number[] = [];
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i]!;
    const b = p[j]!;
    if (a.y > c !== b.y > c) xs.push(a.x + ((b.x - a.x) * (c - a.y)) / (b.y - a.y));
  }
  return xs.sort((x, y) => x - y);
}

function linieRoh(f: Flaeche, c: number): [number, number][] {
  const xs = schnitteX(f.punkte, c);
  let teile: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) teile.push([xs[i]!, xs[i + 1]!]);
  for (const h of f.aussparungen) {
    const hx = schnitteX(h, c);
    for (let i = 0; i + 1 < hx.length; i += 2) {
      const h0 = hx[i]!;
      const h1 = hx[i + 1]!;
      const neu: [number, number][] = [];
      for (const [a, b] of teile) {
        if (h1 <= a || h0 >= b) neu.push([a, b]);
        else {
          if (h0 > a) neu.push([a, h0]);
          if (h1 < b) neu.push([h1, b]);
        }
      }
      teile = neu;
    }
  }
  return teile.filter((t) => t[1] - t[0] > PUNKT_EPS);
}

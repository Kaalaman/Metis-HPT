/**
 * Geometrie-Helfer für das Verlegen in Reihen: Fläche eines Bandes (Reihe) als Vielecke mit
 * Löchern, Schneiden an senkrechten Rasterlinien, Querschnitte. Einheitenfrei (die
 * System-Verlegung rechnet in mm). Koordinaten: x entlang der Reihe, y quer dazu.
 *
 * Umlaufsinn überall: Außenrand positiv (von +x nach +y), Löcher negativ – das Innere liegt
 * also immer links der Laufrichtung.
 *
 * Schneiden an einer Linie (`schneideHalbebene`):
 *  1. Punkte, die näher als die Toleranz an der Linie liegen, gelten als "auf der Linie" und
 *     werden genau darauf gesetzt (Kanten auf Rasterlinien ergeben so keine Splitter).
 *  2. Jeder Ring wird abgelaufen; die Teile auf der behaltenen Seite sind Ketten vom Eintritt
 *     bis zum Austritt. Kettenstücke, die nur auf der Linie liegen, entfallen.
 *  3. Auf der Linie werden die Durchgänge sortiert und paarweise verbunden: vom Austritt zum
 *     nächsten Eintritt – in der Richtung, bei der das Innere links liegt. Dadurch zerfällt
 *     das Ergebnis richtig in getrennte Teile (kein "Zusammenkleben" entlang der Linie).
 *  4. Ringe mit positiver Fläche sind Außenränder, negative Löcher (`ordneRinge`).
 * Gilt für beliebige (nicht-konvexe) Vielecke mit Löchern, solange sich die Ränder nicht
 * überkreuzen – das stellt `schneide` (poly.ts) sicher, aus dem die Bandflächen kommen.
 */
import { flaecheMitVorzeichen, punktImRing, rahmenVon, schneide, type Pt } from "./poly.ts";

/** Ein zusammenhängendes Flächenstück mit Rahmen und Flächeninhalt. */
export interface Teilflaeche {
  aussen: Pt[];
  loecher: Pt[][];
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Flächeninhalt (Außenrand minus Löcher). */
  flaeche: number;
}

/**
 * Ringe (Außenränder positiv, Löcher negativ) an der Linie x = c schneiden.
 * `seite` 1: behalten wird x ≥ c; −1: behalten wird x ≤ c.
 * Ergebnis: Ringe des Rests (wieder Außenränder positiv, Löcher negativ) oder null, wenn die
 * Durchgänge auf der Linie nicht zusammenpassen (entartete Eingabe).
 */
export function schneideHalbebene(ringe: readonly (readonly Pt[])[], c: number, seite: 1 | -1, tol: number): Pt[][] | null {
  // Kanonisch gerechnet wird mit (x, y) → (seite·x, seite·y): eine Drehung um 180° (erhält den
  // Umlaufsinn); behalten wird dann immer x' ≥ c'.
  const cc = seite * c;
  const fertig: Pt[][] = [];
  const ketten: Pt[][] = [];
  for (const ring of ringe) {
    const n = ring.length;
    if (n < 3) continue;
    const q: Pt[] = new Array<Pt>(n);
    const d: number[] = new Array<number>(n);
    let innen = 0;
    let aussen = 0;
    for (let i = 0; i < n; i++) {
      let x = seite * ring[i]!.x;
      const y = seite * ring[i]!.y;
      let di = x - cc;
      if (Math.abs(di) <= tol) {
        di = 0;
        x = cc;
      }
      q[i] = { x, y };
      d[i] = di;
      if (di >= 0) innen++;
      else aussen++;
    }
    if (aussen === 0) {
      fertig.push(q);
      continue;
    }
    if (innen === 0) continue;
    let i0 = 0;
    while (d[i0]! >= 0) i0++;
    let kette: Pt[] | null = null;
    for (let k = 0; k < n; k++) {
      const ia = (i0 + k) % n;
      const ib = (i0 + k + 1) % n;
      const a = q[ia]!;
      const b = q[ib]!;
      const da = d[ia]!;
      const db = d[ib]!;
      if (da < 0 && db >= 0) {
        kette = [];
        if (db > 0) kette.push({ x: cc, y: a.y + (da / (da - db)) * (b.y - a.y) });
        kette.push(b);
      } else if (da >= 0 && db >= 0) {
        kette?.push(b);
      } else if (da >= 0 && db < 0) {
        if (!kette) continue;
        if (da > 0) kette.push({ x: cc, y: a.y + (da / (da - db)) * (b.y - a.y) });
        // Anfang und Ende, die nur auf der Linie laufen, entfallen (gehören zur Schnittlinie).
        while (kette.length >= 2 && kette[0]!.x === cc && kette[1]!.x === cc) kette.shift();
        while (kette.length >= 2 && kette[kette.length - 1]!.x === cc && kette[kette.length - 2]!.x === cc) kette.pop();
        if (kette.length >= 2) ketten.push(kette);
        kette = null;
      }
    }
  }
  if (ketten.length > 0) {
    // Durchgänge von oben nach unten; bei gleichem y zuerst der Austritt.
    const durch: { y: number; aus: boolean; k: number }[] = [];
    ketten.forEach((kt, k) => {
      durch.push({ y: kt[0]!.y, aus: false, k }, { y: kt[kt.length - 1]!.y, aus: true, k });
    });
    durch.sort((a, b) => b.y - a.y || Number(b.aus) - Number(a.aus));
    for (let i = 0; i < durch.length; i++) {
      const soll = i % 2 === 0;
      if (durch[i]!.aus === soll) continue;
      // Gleichstand innerhalb der Toleranz: Reihenfolge so tauschen, dass Aus- und Eintritt wechseln.
      let j = i + 1;
      while (j < durch.length && durch[j]!.aus !== soll && Math.abs(durch[j]!.y - durch[i]!.y) <= tol) j++;
      if (j >= durch.length || durch[j]!.aus !== soll || Math.abs(durch[j]!.y - durch[i]!.y) > tol) return null;
      const t = durch[i]!;
      durch[i] = durch[j]!;
      durch[j] = t;
    }
    const weiter: number[] = new Array<number>(ketten.length).fill(-1);
    for (let i = 0; i + 1 < durch.length; i += 2) weiter[durch[i]!.k] = durch[i + 1]!.k;
    const benutzt: boolean[] = new Array<boolean>(ketten.length).fill(false);
    for (let s = 0; s < ketten.length; s++) {
      if (benutzt[s]) continue;
      const ring: Pt[] = [];
      let k = s;
      for (let schritt = 0; schritt <= ketten.length; schritt++) {
        if (k < 0 || benutzt[k]) return null;
        benutzt[k] = true;
        for (const p of ketten[k]!) {
          const l = ring[ring.length - 1];
          if (!l || Math.abs(l.x - p.x) > 1e-9 || Math.abs(l.y - p.y) > 1e-9) ring.push(p);
        }
        k = weiter[k]!;
        if (k === s) break;
      }
      if (k !== s) return null;
      const e = ring[0]!;
      const l = ring[ring.length - 1]!;
      if (ring.length > 1 && Math.abs(l.x - e.x) <= 1e-9 && Math.abs(l.y - e.y) <= 1e-9) ring.pop();
      if (ring.length >= 3) fertig.push(ring);
    }
  }
  if (seite === 1) return fertig;
  return fertig.map((r) => r.map((p) => ({ x: -p.x, y: -p.y })));
}

/** Ringe zu Flächenstücken ordnen: positive Ringe sind Außenränder, negative Löcher des umschließenden Außenrands. */
export function ordneRinge(ringe: readonly (readonly Pt[])[], minFlaeche = 0): Teilflaeche[] {
  const aussen: Teilflaeche[] = [];
  const loecher: { ring: Pt[]; f: number }[] = [];
  for (const r of ringe) {
    if (r.length < 3) continue;
    const f = flaecheMitVorzeichen(r);
    if (Math.abs(f) <= minFlaeche) continue;
    if (f > 0) {
      const rr = rahmenVon(r);
      aussen.push({ aussen: r.map((p) => ({ x: p.x, y: p.y })), loecher: [], x0: rr.x0, x1: rr.x1, y0: rr.y0, y1: rr.y1, flaeche: f });
    } else loecher.push({ ring: r.map((p) => ({ x: p.x, y: p.y })), f: -f });
  }
  for (const l of loecher) {
    // Prüfpunkt knapp links der längsten Lochkante liegt im Material.
    let bi = 0;
    let bl = -1;
    for (let i = 0; i < l.ring.length; i++) {
      const a = l.ring[i]!;
      const b = l.ring[(i + 1) % l.ring.length]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len > bl) {
        bl = len;
        bi = i;
      }
    }
    const a = l.ring[bi]!;
    const b = l.ring[(bi + 1) % l.ring.length]!;
    const e = Math.min(1e-4, bl / 10);
    const q = { x: (a.x + b.x) / 2 - ((b.y - a.y) / bl) * e, y: (a.y + b.y) / 2 + ((b.x - a.x) / bl) * e };
    const ziel = aussen.find((s) => punktImRing(q, s.aussen)) ?? aussen.find((s) => punktImRing(a, s.aussen));
    if (ziel) {
      ziel.loecher.push(l.ring);
      ziel.flaeche -= l.f;
    }
  }
  return aussen.filter((t) => t.flaeche > minFlaeche);
}

/**
 * Flächenstück auf den senkrechten Streifen xa ≤ x ≤ xb beschneiden. Ergebnis: kein, ein oder
 * mehrere getrennte Stücke; null, wenn nicht sauber geschnitten werden konnte.
 */
export function schneideStreifen(t: Teilflaeche, xa: number, xb: number, tol: number, minFlaeche = 0): Teilflaeche[] | null {
  if (t.x1 <= xa + tol || t.x0 >= xb - tol) return [];
  const links = t.x0 < xa - tol;
  const rechts = t.x1 > xb + tol;
  if (!links && !rechts) return [t];
  let ringe: readonly (readonly Pt[])[] | null = [t.aussen, ...t.loecher];
  if (links) ringe = schneideHalbebene(ringe, xa, 1, tol);
  if (ringe && rechts) ringe = schneideHalbebene(ringe, xb, -1, tol);
  if (!ringe) return null;
  return ordneRinge(ringe, minFlaeche).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

/** Schnitt der Linie x = c mit dem Flächenstück: Intervalle [y0, y1] im Material. */
export function querschnittSenkrecht(t: Pick<Teilflaeche, "aussen" | "loecher">, c: number): [number, number][] {
  const ys: number[] = [];
  for (const ring of [t.aussen, ...t.loecher])
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      if (a.x > c !== b.x > c) ys.push(a.y + ((c - a.x) / (b.x - a.x)) * (b.y - a.y));
    }
  ys.sort((p, q) => p - q);
  const r: [number, number][] = [];
  for (let i = 0; i + 1 < ys.length; i += 2) if (ys[i + 1]! > ys[i]!) r.push([ys[i]!, ys[i + 1]!]);
  return r;
}

/** Schnitt der Linie y = c mit dem Flächenstück: Intervalle [x0, x1] im Material. */
export function querschnittWaagrecht(t: Pick<Teilflaeche, "aussen" | "loecher">, c: number): [number, number][] {
  const xs: number[] = [];
  for (const ring of [t.aussen, ...t.loecher])
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      if (a.y > c !== b.y > c) xs.push(a.x + ((c - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
  xs.sort((p, q) => p - q);
  const r: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1]! > xs[i]!) r.push([xs[i]!, xs[i + 1]!]);
  return r;
}

/** Gemeinsame Länge zweier sortierter Intervall-Listen. */
export function gemeinsameLaenge(a: readonly (readonly [number, number])[], b: readonly (readonly [number, number])[]): number {
  let s = 0;
  for (const p of a) for (const q of b) s += Math.max(0, Math.min(p[1], q[1]) - Math.max(p[0], q[0]));
  return s;
}

/** y-Werte, die näher als `tol` an einer der Linien liegen, genau auf die Linie setzen. */
export function rasteAufLinien(p: readonly Pt[], linien: readonly number[], tol: number): Pt[] {
  return p.map((q) => {
    for (const l of linien) if (Math.abs(q.y - l) <= tol) return { x: q.x, y: l };
    return { x: q.x, y: q.y };
  });
}

/**
 * Freie Fläche im Band y0…y1: (Raum minus Hindernisse beliebiger Form) ∩ Band, als getrennte
 * Flächenstücke mit Löchern. Hindernisse dürfen sich überlappen und über den Raum hinausragen.
 */
export function bandFlaeche(raum: readonly Pt[], hindernisse: readonly (readonly Pt[])[], y0: number, y1: number, minFlaeche = 0): Teilflaeche[] {
  if (raum.length < 3 || !(y1 > y0)) return [];
  const r = rahmenVon(raum);
  const band = [
    { x: r.x0 - 1, y: y0 },
    { x: r.x1 + 1, y: y0 },
    { x: r.x1 + 1, y: y1 },
    { x: r.x0 - 1, y: y1 },
  ];
  const teile = schneide({ punkte: raum.map((p) => ({ x: p.x, y: p.y })), aussparungen: hindernisse.filter((h) => h.length >= 3).map((h) => h.map((p) => ({ x: p.x, y: p.y }))) }, band);
  return ordneRinge(
    teile.flatMap((t) => [t.punkte, ...t.loecher]),
    minFlaeche,
  ).sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0);
}

/** x-Ausdehnung des Teils eines Vielecks, der im offenen Band y0…y1 liegt; null, wenn es das Band nicht (mehr als `tol`) trifft. */
export function ausdehnungImBand(p: readonly Pt[], y0: number, y1: number, tol: number): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  let trifft = false;
  const nimm = (x: number): void => {
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  };
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    if (a.y >= y0 && a.y <= y1) nimm(a.x);
    if (a.y > y0 + tol && a.y < y1 - tol) trifft = true;
    for (const y of [y0, y1]) if (a.y > y !== b.y > y) nimm(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
    if (Math.min(a.y, b.y) <= y0 + tol && Math.max(a.y, b.y) >= y1 - tol) trifft = true;
  }
  // Auch ohne Ecke im Band: Das Vieleck trifft das Band, wenn es die Mittellinie schneidet.
  if (!trifft) {
    const m = (y0 + y1) / 2;
    for (let i = 0; i < p.length; i++) if (p[i]!.y > m !== p[(i + 1) % p.length]!.y > m) trifft = true;
  }
  return trifft && hi > lo ? [lo, hi] : null;
}

/**
 * Fläche entlang x um `d` an beiden Enden kürzen: Ein Punkt bleibt, wenn er selbst und die
 * Punkte im Abstand d links und rechts in der Fläche liegen (für Leistenenden mit Wandabstand).
 */
export function kuerzeEntlangX(t: Teilflaeche, d: number, minFlaeche = 0): Teilflaeche[] {
  if (!(d > 0)) return [t];
  const schiebe = (p: readonly Pt[], dx: number): Pt[] => p.map((q) => ({ x: q.x + dx, y: q.y }));
  const aus: Teilflaeche[] = [];
  const a = schneide({ punkte: t.aussen, aussparungen: t.loecher }, schiebe(t.aussen, d));
  for (const s of a) {
    const b = schneide({ punkte: s.punkte, aussparungen: s.loecher }, schiebe(t.aussen, -d));
    aus.push(
      ...ordneRinge(
        b.flatMap((x) => [x.punkte, ...x.loecher]),
        minFlaeche,
      ),
    );
  }
  return aus.sort((p, q) => p.x0 - q.x0 || p.y0 - q.y0);
}

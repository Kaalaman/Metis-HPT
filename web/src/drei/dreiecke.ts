/**
 * Flächen in Dreiecke zerlegen. Ohne DOM.
 *
 * Verfahren: Zerlegung in waagrechte Streifen (Trapeze) nach der Regel „gerade/ungerade“ –
 * dieselbe Regel, nach der die Canvas-Darstellung füllt. Gewählt statt Ear-Clipping mit
 * Lochbrücken, weil die Szenen Löcher enthalten, die den Rand berühren oder auf ihm liegen
 * (Tür bis zum Boden, Öffnung bis zur Oberkante); das ist für Brücken ein Sonderfall, für die
 * Streifen keiner. Nicht-konvexe Umrisse, Löcher, Inseln in Löchern und sich kreuzende Kanten
 * werden richtig gefüllt.
 *
 * Damit innerhalb einer Fläche keine Ritzen entstehen, bekommen die Trapeze auf ihren
 * waagrechten Kanten alle Eckpunkte der Nachbarstreifen als Zwischenpunkte (keine T-Stöße).
 */
import type { V3 } from "./typen.ts";

interface Ecke {
  u: number;
  v: number;
  p: V3;
}

interface Kante {
  /** a liegt unten (kleineres v). */
  a: Ecke;
  b: Ecke;
}

function eckeAuf(k: Kante, v: number): Ecke {
  if (v === k.a.v) return k.a;
  if (v === k.b.v) return k.b;
  const t = (v - k.a.v) / (k.b.v - k.a.v);
  return {
    u: k.a.u + (k.b.u - k.a.u) * t,
    v,
    p: { x: k.a.p.x + (k.b.p.x - k.a.p.x) * t, y: k.a.p.y + (k.b.p.y - k.a.p.y) * t, z: k.a.p.z + (k.b.p.z - k.a.p.z) * t },
  };
}

/** Kern: Ringe (Umriss und Löcher, Reihenfolge und Umlaufsinn beliebig) → Dreiecke als Ecken-Tripel. */
function zerlege(ringe: readonly (readonly Ecke[])[]): Ecke[] {
  let gross = 0;
  for (const r of ringe) for (const e of r) gross = Math.max(gross, Math.abs(e.u), Math.abs(e.v));
  const eps = 1e-9 * Math.max(1, gross);

  // Höhen der Streifengrenzen: nahe beieinander liegende Werte fallen zusammen.
  const roh: number[] = [];
  for (const r of ringe) for (const e of r) roh.push(e.v);
  roh.sort((p, q) => p - q);
  let linien: number[] = [];
  for (const v of roh) if (linien.length === 0 || v - linien[linien.length - 1]! > eps) linien.push(v);
  const raste = (v: number): number => {
    let lo = 0;
    let hi = linien.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (linien[m]! <= v + eps) lo = m;
      else hi = m - 1;
    }
    return linien[lo]!;
  };

  const kanten: Kante[] = [];
  for (const r of ringe) {
    if (r.length < 3) continue;
    const g = r.map((e) => ({ u: e.u, v: raste(e.v), p: e.p }));
    for (let i = 0; i < g.length; i++) {
      const a = g[i]!;
      const b = g[(i + 1) % g.length]!;
      if (a.v === b.v) continue;
      kanten.push(a.v < b.v ? { a, b } : { a: b, b: a });
    }
  }
  if (kanten.length < 2) return [];

  // Kreuzen sich Kanten, kommt die Höhe des Schnittpunkts als Streifengrenze dazu.
  const extra: number[] = [];
  for (let i = 0; i < kanten.length; i++) {
    const k = kanten[i]!;
    for (let j = i + 1; j < kanten.length; j++) {
      const l = kanten[j]!;
      const unten = Math.max(k.a.v, l.a.v);
      const oben = Math.min(k.b.v, l.b.v);
      if (oben - unten <= eps) continue;
      const d0 = eckeAuf(k, unten).u - eckeAuf(l, unten).u;
      const d1 = eckeAuf(k, oben).u - eckeAuf(l, oben).u;
      if ((d0 > eps && d1 < -eps) || (d0 < -eps && d1 > eps)) extra.push(unten + ((oben - unten) * d0) / (d0 - d1));
    }
  }
  if (extra.length) {
    const alle = [...linien, ...extra].sort((p, q) => p - q);
    const neu: number[] = [];
    for (const v of alle) {
      const l = neu[neu.length - 1];
      if (l === undefined || v - l > eps) neu.push(v);
      // Eine Grenze aus einer Ecke (in `linien`) geht vor einem fast gleichen Schnittpunkt.
      else if (linien.includes(v)) neu[neu.length - 1] = v;
    }
    linien = neu;
  }

  // Trapeze je Streifen
  interface Trapez {
    streifen: number;
    ul: Ecke;
    ur: Ecke;
    ol: Ecke;
    or: Ecke;
  }
  const trapeze: Trapez[] = [];
  const aufLinie: Ecke[][] = linien.map(() => []);
  for (let s = 0; s + 1 < linien.length; s++) {
    const v0 = linien[s]!;
    const v1 = linien[s + 1]!;
    const aktiv: { k: Kante; unten: Ecke; oben: Ecke }[] = [];
    for (const k of kanten) if (k.a.v <= v0 && k.b.v >= v1) aktiv.push({ k, unten: eckeAuf(k, v0), oben: eckeAuf(k, v1) });
    aktiv.sort((p, q) => p.unten.u + p.oben.u - (q.unten.u + q.oben.u) || p.unten.u - q.unten.u);
    for (let i = 0; i + 1 < aktiv.length; i += 2) {
      const l = aktiv[i]!;
      const r = aktiv[i + 1]!;
      if (r.unten.u - l.unten.u <= eps && r.oben.u - l.oben.u <= eps) continue;
      trapeze.push({ streifen: s, ul: l.unten, ur: r.unten, ol: l.oben, or: r.oben });
      aufLinie[s]!.push(l.unten, r.unten);
      aufLinie[s + 1]!.push(l.oben, r.oben);
    }
  }
  for (const l of aufLinie) l.sort((p, q) => p.u - q.u);

  const aus: Ecke[] = [];
  const dreieck = (a: Ecke, b: Ecke, c: Ecke): void => {
    const f = (b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v);
    if (Math.abs(f) > eps * eps) aus.push(a, b, c);
  };
  /** Kette von links nach rechts mit den Zwischenpunkten der Linie. */
  const kette = (links: Ecke, rechts: Ecke, linie: readonly Ecke[]): Ecke[] => {
    const k = [links];
    for (const e of linie) {
      if (e.u <= k[k.length - 1]!.u + eps) continue;
      if (e.u >= rechts.u - eps) break;
      k.push(e);
    }
    k.push(rechts);
    return k;
  };
  for (const t of trapeze) {
    const unten = kette(t.ul, t.ur, aufLinie[t.streifen]!);
    const oben = kette(t.ol, t.or, aufLinie[t.streifen + 1]!);
    let i = 0;
    let j = 0;
    while (i < unten.length - 1 || j < oben.length - 1) {
      const untenWeiter = j >= oben.length - 1 || (i < unten.length - 1 && unten[i + 1]!.u <= oben[j + 1]!.u);
      if (untenWeiter) {
        dreieck(unten[i]!, unten[i + 1]!, oben[j]!);
        i++;
      } else {
        dreieck(unten[i]!, oben[j + 1]!, oben[j]!);
        j++;
      }
    }
  }
  return aus;
}

/** Normale eines (fast) ebenen Vielecks nach Newell, Länge 1; null bei entarteten Vielecken. */
export function normaleVon(punkte: readonly V3[]): V3 | null {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < punkte.length; i++) {
    const a = punkte[i]!;
    const b = punkte[(i + 1) % punkte.length]!;
    nx += (a.y - b.y) * (a.z + b.z);
    ny += (a.z - b.z) * (a.x + b.x);
    nz += (a.x - b.x) * (a.y + b.y);
  }
  const len = Math.hypot(nx, ny, nz);
  if (!(len > 1e-9)) return null;
  return { x: nx / len, y: ny / len, z: nz / len };
}

/**
 * Ebene Fläche im Raum (Umriss, Löcher in derselben Ebene) in Dreiecke zerlegen.
 * Ergebnis: Weltpunkte x, y, z fortlaufend, neun Zahlen je Dreieck. Eckpunkte der Fläche
 * bleiben exakt erhalten; Zwischenpunkte liegen auf ihren Kanten.
 */
export function trianguliere(punkte: readonly V3[], loecher?: readonly (readonly V3[])[] | null): Float64Array {
  const n = normaleVon(punkte);
  if (!n || punkte.length < 3) return new Float64Array(0);
  // Achsen in der Ebene: u waagrecht (bei liegenden Flächen entlang x), v quer dazu.
  let ux: number;
  let uy: number;
  let uz = 0;
  if (Math.abs(n.z) > 0.9) {
    ux = 1 - n.x * n.x;
    uy = -n.x * n.y;
    uz = -n.x * n.z;
  } else {
    ux = -n.y;
    uy = n.x;
  }
  const ul = Math.hypot(ux, uy, uz);
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const vx = n.y * uz - n.z * uy;
  const vy = n.z * ux - n.x * uz;
  const vz = n.x * uy - n.y * ux;
  const o = punkte[0]!;
  const ecke = (p: V3): Ecke => {
    const dx = p.x - o.x;
    const dy = p.y - o.y;
    const dz = p.z - o.z;
    return { u: dx * ux + dy * uy + dz * uz, v: dx * vx + dy * vy + dz * vz, p };
  };
  const ringe = [punkte.map(ecke)];
  for (const l of loecher ?? []) if (l.length >= 3) ringe.push(l.map(ecke));
  const ecken = zerlege(ringe);
  const aus = new Float64Array(ecken.length * 3);
  for (let i = 0; i < ecken.length; i++) {
    const p = ecken[i]!.p;
    aus[i * 3] = p.x;
    aus[i * 3 + 1] = p.y;
    aus[i * 3 + 2] = p.z;
  }
  return aus;
}

/**
 * Vieleck in der Ebene (Ringe: Umriss und Löcher) in Dreiecke zerlegen.
 * Ergebnis: x, y fortlaufend, sechs Zahlen je Dreieck.
 */
export function trianguliere2(ringe: readonly (readonly { x: number; y: number }[])[]): number[] {
  const ecken = zerlege(ringe.map((r) => r.map((p) => ({ u: p.x, v: p.y, p: { x: p.x, y: p.y, z: 0 } }))));
  const aus: number[] = [];
  for (const e of ecken) aus.push(e.p.x, e.p.y);
  return aus;
}

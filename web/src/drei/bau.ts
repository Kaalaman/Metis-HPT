/**
 * Geometriehelfer für 3D-Szenen: aus Grundriss-Vielecken werden Flächen im Raum.
 * Ohne DOM. Koordinaten in cm, x/y wie im Grundriss (y nach unten), z nach oben.
 */
import type { Flaeche3, V3 } from "./typen.ts";

export type Stil = Pick<Flaeche3, "id" | "fuellung" | "rand" | "deckkraft" | "stumm">;
export type P2 = { x: number; y: number };

const EPS = 1e-9;

/** Nur die Stil-Felder übernehmen (ohne `undefined`-Einträge). */
function stilVon(stil: Stil): Stil {
  const s: Stil = { fuellung: stil.fuellung };
  if (stil.id !== undefined) s.id = stil.id;
  if (stil.rand !== undefined) s.rand = stil.rand;
  if (stil.deckkraft !== undefined) s.deckkraft = stil.deckkraft;
  if (stil.stumm !== undefined) s.stumm = stil.stumm;
  return s;
}

/** Vieleck säubern: unendliche Werte, doppelte Nachbarpunkte und den wiederholten Schlusspunkt entfernen. */
function saeubere(vieleck: readonly P2[]): P2[] {
  const aus: P2[] = [];
  for (const p of vieleck) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const l = aus[aus.length - 1];
    if (l && Math.abs(l.x - p.x) < EPS && Math.abs(l.y - p.y) < EPS) continue;
    aus.push({ x: p.x, y: p.y });
  }
  while (aus.length > 1) {
    const a = aus[0]!;
    const l = aus[aus.length - 1]!;
    if (Math.abs(l.x - a.x) < EPS && Math.abs(l.y - a.y) < EPS) aus.pop();
    else break;
  }
  return aus;
}

const hoch = (p: P2, z: number): V3 => ({ x: p.x, y: p.y, z });

/** Flächeninhalt eines ebenen Vielecks im Raum (ohne Löcher), in cm². */
function inhaltRing(punkte: readonly V3[]): number {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  const n = punkte.length;
  for (let i = 0; i < n; i++) {
    const a = punkte[i]!;
    const b = punkte[(i + 1) % n]!;
    nx += a.y * b.z - a.z * b.y;
    ny += a.z * b.x - a.x * b.z;
    nz += a.x * b.y - a.y * b.x;
  }
  return Math.hypot(nx, ny, nz) / 2;
}

/** Flächeninhalt einer Fläche abzüglich ihrer Löcher, in cm². */
export function flaecheninhalt(f: Pick<Flaeche3, "punkte" | "loecher">): number {
  let a = inhaltRing(f.punkte);
  for (const l of f.loecher ?? []) a -= inhaltRing(l);
  return a;
}

/** Waagrechte Fläche in Höhe z. */
export function ebene(vieleck: readonly P2[], z: number, stil: Stil, loecher?: readonly (readonly P2[])[]): Flaeche3 {
  const f: Flaeche3 = { ...stilVon(stil), punkte: saeubere(vieleck).map((p) => hoch(p, z)) };
  const l = (loecher ?? []).map(saeubere).filter((r) => r.length >= 3);
  if (l.length) f.loecher = l.map((r) => r.map((p) => hoch(p, z)));
  return f;
}

/**
 * Senkrechtes Prisma über einem Grundriss-Vieleck (Umlaufsinn beliebig): Mantelflächen,
 * wahlweise Boden und Deckel (mit Löchern). Ohne Angabe werden Boden und Deckel erzeugt.
 * Löcher bekommen ebenfalls Mantelflächen (Innenseiten).
 * Reihenfolge im Ergebnis: Mantel außen (eine Fläche je Kante), Mantel der Löcher, Boden, Deckel.
 */
export function prisma(
  grundriss: readonly P2[],
  z0: number,
  z1: number,
  stil: Stil,
  opt?: { loecher?: readonly (readonly P2[])[]; boden?: boolean; deckel?: boolean },
): Flaeche3[] {
  const ring = saeubere(grundriss);
  if (ring.length < 3) return [];
  const unten = Math.min(z0, z1);
  const oben = Math.max(z0, z1);
  const loecher = (opt?.loecher ?? []).map(saeubere).filter((r) => r.length >= 3);
  const s = stilVon(stil);
  const aus: Flaeche3[] = [];
  if (oben - unten > EPS) {
    for (const r of [ring, ...loecher]) {
      for (let i = 0; i < r.length; i++) {
        const a = r[i]!;
        const b = r[(i + 1) % r.length]!;
        aus.push({ ...s, punkte: [hoch(a, unten), hoch(b, unten), hoch(b, oben), hoch(a, oben)] });
      }
    }
  }
  if (opt?.boden !== false) aus.push(ebene(ring, unten, s, loecher));
  if (opt?.deckel !== false && (oben - unten > EPS || opt?.boden === false)) aus.push(ebene(ring, oben, s, loecher));
  return aus;
}

/**
 * Quader um einen Mittelpunkt, gedreht um die z-Achse (Winkel wie im Grundriss:
 * 0° = +x, positiv im Uhrzeigersinn auf dem Bildschirm, y nach unten).
 * Die Breite liegt entlang der gedrehten x-Achse, die Tiefe quer dazu. Sechs Flächen.
 */
export function quader(mitte: P2, breite_cm: number, tiefe_cm: number, winkel_grad: number, z0: number, z1: number, stil: Stil): Flaeche3[] {
  const w = (winkel_grad * Math.PI) / 180;
  const c = Math.cos(w);
  const s = Math.sin(w);
  const b = breite_cm / 2;
  const t = tiefe_cm / 2;
  const ecke = (u: number, v: number): P2 => ({ x: mitte.x + u * c - v * s, y: mitte.y + u * s + v * c });
  return prisma([ecke(-b, -t), ecke(b, -t), ecke(b, t), ecke(-b, t)], z0, z1, stil);
}

// ---------- Stück einer Leitung (Rohr, Kanal) ----------

/** Querschnitt eines Strangstücks: rund (Durchmesser = breite_cm) oder eckig (breite quer, hoehe senkrecht). */
export interface StrangQuerschnitt {
  querschnitt: "rund" | "flach" | "rechteckig";
  breite_cm: number;
  hoehe_cm: number;
}

/** Ecken des runden Querschnitts. Reine Darstellung. */
export const STRANG_RUND_ECKEN = 12;

const v3 = (x: number, y: number, z: number): V3 => ({ x, y, z });
const plus = (a: V3, b: V3, f = 1): V3 => v3(a.x + b.x * f, a.y + b.y * f, a.z + b.z * f);
const kreuz = (a: V3, b: V3): V3 => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const einheit = (a: V3): V3 => {
  const l = Math.hypot(a.x, a.y, a.z);
  return l > EPS ? v3(a.x / l, a.y / l, a.z / l) : v3(0, 0, 0);
};

/**
 * Waagrechte Querachse eines Strangstücks von a nach b (Einheitsvektor, rechts der Laufrichtung
 * im Plan). Bei senkrechten Stücken null – dann gibt der Aufrufer die Achse des vorigen Stücks vor.
 */
export function strangQuerachse(a: V3, b: V3): V3 | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy);
  const gesamt = Math.hypot(dx, dy, b.z - a.z);
  if (gesamt < EPS || l / gesamt < 1e-6) return null;
  return v3(-dy / l, dx / l, 0);
}

/**
 * Körper entlang der Strecke a → b mit dem Querschnitt mittig um die Strecke (Achse):
 * rund als Prisma mit STRANG_RUND_ECKEN Ecken, flach/rechteckig als Quader mit der Breite
 * entlang der Querachse und der Höhe senkrecht dazu (bei waagrechten Stücken nach oben).
 * `quer` gibt die Querachse für senkrechte Stücke vor (Vorgabe +x). Mantel und beide Kappen.
 * An Knicken werden die Stücke nicht auf Gehrung geschnitten, sie überlappen.
 */
export function strangStueck(a: V3, b: V3, q: StrangQuerschnitt, stil: Stil, quer?: V3): Flaeche3[] {
  const d = einheit(v3(b.x - a.x, b.y - a.y, b.z - a.z));
  if (d.x === 0 && d.y === 0 && d.z === 0) return [];
  if (!(q.breite_cm > 0) || !(q.hoehe_cm > 0)) return [];
  const u = strangQuerachse(a, b) ?? einheit(quer ?? v3(1, 0, 0));
  // v senkrecht zu Laufrichtung und Querachse; bei waagrechten Stücken nach oben.
  let v = einheit(kreuz(u, d));
  if (v.z < -EPS) v = v3(-v.x, -v.y, -v.z);
  const profil: [number, number][] = [];
  if (q.querschnitt === "rund") {
    const r = q.breite_cm / 2;
    for (let i = 0; i < STRANG_RUND_ECKEN; i++) {
      const w = (2 * Math.PI * i) / STRANG_RUND_ECKEN;
      profil.push([r * Math.cos(w), r * Math.sin(w)]);
    }
  } else {
    const hb = q.breite_cm / 2;
    const hh = q.hoehe_cm / 2;
    profil.push([-hb, -hh], [hb, -hh], [hb, hh], [-hb, hh]);
  }
  const ring = (m: V3): V3[] => profil.map(([pu, pv]) => plus(plus(m, u, pu), v, pv));
  const ra = ring(a);
  const rb = ring(b);
  const s = stilVon(stil);
  const mantel: Stil = q.querschnitt === "rund" ? { ...s, rand: "kein" } : s;
  const aus: Flaeche3[] = [];
  for (let i = 0; i < profil.length; i++) {
    const j = (i + 1) % profil.length;
    aus.push({ ...mantel, punkte: [ra[i]!, ra[j]!, rb[j]!, rb[i]!] });
  }
  aus.push({ ...s, punkte: [...ra].reverse() });
  aus.push({ ...s, punkte: rb });
  return aus;
}

// ---------- Wandfläche mit Öffnungen ----------

type P = [s: number, z: number];

/** Vieleck an der Halbebene k·p ≤ c kappen (Sutherland–Hodgman), p = (s, z). */
function kappe(ring: readonly P[], ks: number, kz: number, c: number): P[] {
  const aus: P[] = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    const da = ks * a[0] + kz * a[1] - c;
    const db = ks * b[0] + kz * b[1] - c;
    const aDrin = da <= EPS;
    const bDrin = db <= EPS;
    if (aDrin !== bDrin) {
      const t = da / (da - db);
      aus.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    if (bDrin) aus.push(b);
  }
  return aus;
}

/** Doppelte und auf einer Geraden liegende Punkte entfernen; zu kleine Ringe verwerfen. */
function vereinfache(ring: readonly P[]): P[] {
  let r = ring.filter((p, i) => {
    const q = ring[(i + ring.length - 1) % ring.length]!;
    return Math.abs(p[0] - q[0]) > 1e-7 || Math.abs(p[1] - q[1]) > 1e-7;
  });
  for (let lauf = 0; lauf < 3; lauf++) {
    const n = r.length;
    const naechste = r.filter((p, i) => {
      const a = r[(i + n - 1) % n]!;
      const b = r[(i + 1) % n]!;
      const kreuz = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]);
      return Math.abs(kreuz) > 1e-7;
    });
    if (naechste.length === r.length) break;
    r = naechste;
  }
  return r.length >= 3 ? r : [];
}

function inhalt2(ring: readonly P[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/**
 * Vereinigung achsparalleler Rechtecke als Umrisse (jeder Umriss ein einfaches Vieleck).
 * Rechnet auf dem Gitter aller Kanten: belegte Zellen bestimmen, Randkanten zu Ringen verketten.
 * Einschlüsse (Ringe um unbelegte Inseln) entfallen – bei Wandöffnungen ohne Bedeutung.
 */
function vereinigeRechtecke(rechtecke: readonly { s0: number; s1: number; z0: number; z1: number }[]): P[][] {
  const eindeutig = (werte: number[]) => {
    werte.sort((a, b) => a - b);
    return werte.filter((w, i) => i === 0 || w - werte[i - 1]! > 1e-7);
  };
  const ss = eindeutig(rechtecke.flatMap((r) => [r.s0, r.s1]));
  const zs = eindeutig(rechtecke.flatMap((r) => [r.z0, r.z1]));
  const ns = ss.length - 1;
  const nz = zs.length - 1;
  if (ns < 1 || nz < 1) return [];
  const belegt = new Uint8Array(ns * nz);
  for (const r of rechtecke) {
    for (let i = 0; i < ns; i++) {
      const ms = (ss[i]! + ss[i + 1]!) / 2;
      if (ms < r.s0 || ms > r.s1) continue;
      for (let j = 0; j < nz; j++) {
        const mz = (zs[j]! + zs[j + 1]!) / 2;
        if (mz >= r.z0 && mz <= r.z1) belegt[i * nz + j] = 1;
      }
    }
  }
  const voll = (i: number, j: number) => i >= 0 && j >= 0 && i < ns && j < nz && belegt[i * nz + j] === 1;
  // Gerichtete Randkanten (belegte Zelle links der Laufrichtung), Schlüssel = Startknoten.
  const kn = (i: number, j: number) => i * (nz + 1) + j;
  const ab = new Map<number, number[]>();
  const kante = (von: number, nach: number) => {
    const l = ab.get(von);
    if (l) l.push(nach);
    else ab.set(von, [nach]);
  };
  for (let i = 0; i < ns; i++) {
    for (let j = 0; j < nz; j++) {
      if (!voll(i, j)) continue;
      if (!voll(i, j - 1)) kante(kn(i, j), kn(i + 1, j));
      if (!voll(i + 1, j)) kante(kn(i + 1, j), kn(i + 1, j + 1));
      if (!voll(i, j + 1)) kante(kn(i + 1, j + 1), kn(i, j + 1));
      if (!voll(i - 1, j)) kante(kn(i, j + 1), kn(i, j));
    }
  }
  const ringe: P[][] = [];
  for (const start of [...ab.keys()]) {
    while ((ab.get(start)?.length ?? 0) > 0) {
      const ring: P[] = [];
      let k = start;
      for (let schutz = 0; schutz < 4 * (ns + 1) * (nz + 1) + 8; schutz++) {
        ring.push([ss[Math.floor(k / (nz + 1))]!, zs[k % (nz + 1)]!]);
        const weiter = ab.get(k);
        if (!weiter || weiter.length === 0) break;
        k = weiter.pop()!;
        if (k === start) break;
      }
      const r = vereinfache(ring);
      // Gegen den Uhrzeigersinn (in s/z) = Außenumriss; Einschlüsse laufen anders herum.
      if (r.length >= 3 && inhalt2(r) > 0) ringe.push(r);
    }
  }
  return ringe;
}

/**
 * Senkrechte Fläche über der Strecke a→b von zUnten bis zur Oberkante (linear von
 * zObenA nach zObenB – Dachschräge), mit rechteckigen Öffnungen (Lage entlang a→b in cm ab a).
 * Öffnungen, die über die Wandfläche hinausragen, werden abgeschnitten; überlappende
 * werden zu einem Loch zusammengefasst. Löcher dürfen den Rand berühren (Tür bis zum Boden).
 */
export function wandflaeche(
  a: P2,
  b: P2,
  zUnten: number,
  zObenA: number,
  zObenB: number,
  stil: Stil,
  oeffnungen?: readonly { von_cm: number; bis_cm: number; z0: number; z1: number }[],
): Flaeche3 {
  const laenge = Math.hypot(b.x - a.x, b.y - a.y);
  const obenA = Math.max(zObenA, zUnten);
  const obenB = Math.max(zObenB, zUnten);
  const zu3 = (p: P): V3 => {
    const t = laenge > 0 ? p[0] / laenge : 0;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: p[1] };
  };
  const umriss: P[] = [[0, zUnten], [laenge, zUnten]];
  if (obenB - zUnten > EPS) umriss.push([laenge, obenB]);
  if (obenA - zUnten > EPS) umriss.push([0, obenA]);
  const f: Flaeche3 = { ...stilVon(stil), punkte: umriss.map(zu3) };
  if (!oeffnungen?.length || laenge <= EPS || umriss.length < 3) return f;

  const zMax = Math.max(obenA, obenB);
  const rechtecke: { s0: number; s1: number; z0: number; z1: number }[] = [];
  for (const o of oeffnungen) {
    const s0 = Math.max(0, Math.min(o.von_cm, o.bis_cm));
    const s1 = Math.min(laenge, Math.max(o.von_cm, o.bis_cm));
    const z0 = Math.max(zUnten, Math.min(o.z0, o.z1));
    const z1 = Math.min(zMax, Math.max(o.z0, o.z1));
    if ([s0, s1, z0, z1].every(Number.isFinite) && s1 - s0 > 1e-6 && z1 - z0 > 1e-6) rechtecke.push({ s0, s1, z0, z1 });
  }
  // Oberkante als Halbebene: z ≤ obenA + (obenB − obenA)·s/laenge
  const steigung = (obenB - obenA) / laenge;
  const loecher: V3[][] = [];
  for (const ring of vereinigeRechtecke(rechtecke)) {
    const gekappt = vereinfache(kappe(ring, -steigung, 1, obenA));
    if (gekappt.length >= 3 && Math.abs(inhalt2(gekappt)) > 1e-6) loecher.push(gekappt.map(zu3));
  }
  if (loecher.length) f.loecher = loecher;
  return f;
}

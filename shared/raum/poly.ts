/**
 * Kleine Geometrie-Helfer für Vielecke. Eigenständig (kein Import aus shared/sketch),
 * nutzbar in Browser und Node.
 *
 * Koordinaten: Zentimeter, y nach unten wie am Bildschirm.
 * Ein Vieleck ist eine Punktliste ohne wiederholten Schlusspunkt.
 */

export interface Punkt {
  x: number;
  y: number;
}

/** Toleranz für Längen in cm. */
export const EPS = 1e-6;

/** Rundet Rechenrauschen weg (6 Nachkommastellen). */
export function runde(v: number): number {
  const r = Math.round(v * 1e6) / 1e6;
  return r === 0 ? 0 : r;
}

export function abstand(a: Punkt, b: Punkt): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Flächeninhalt mit Vorzeichen (Gaußsche Trapezformel).
 * Positiv = am Bildschirm (y nach unten) im Uhrzeigersinn umlaufen.
 */
export function flaecheSigniert(p: readonly Punkt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

export function flaeche(p: readonly Punkt[]): number {
  return Math.abs(flaecheSigniert(p));
}

export function umfang(p: readonly Punkt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += abstand(p[i]!, p[(i + 1) % p.length]!);
  return s;
}

export interface Rahmen {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  breite: number;
  hoehe: number;
}

export function rahmen(p: readonly Punkt[]): Rahmen {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const q of p) {
    if (q.x < minX) minX = q.x;
    if (q.y < minY) minY = q.y;
    if (q.x > maxX) maxX = q.x;
    if (q.y > maxY) maxY = q.y;
  }
  if (p.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0, breite: 0, hoehe: 0 };
  return { minX, minY, maxX, maxY, breite: maxX - minX, hoehe: maxY - minY };
}

/** Flächenschwerpunkt; bei entartetem Vieleck der Mittelwert der Punkte. */
export function schwerpunkt(p: readonly Punkt[]): Punkt {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < p.length; i++) {
    const u = p[i]!;
    const v = p[(i + 1) % p.length]!;
    const k = u.x * v.y - v.x * u.y;
    a += k;
    cx += (u.x + v.x) * k;
    cy += (u.y + v.y) * k;
  }
  if (Math.abs(a) < EPS) {
    const n = Math.max(1, p.length);
    return { x: p.reduce((t, q) => t + q.x, 0) / n, y: p.reduce((t, q) => t + q.y, 0) / n };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

/**
 * Entfernt doppelte Nachbarpunkte und Punkte, die auf der Geraden zwischen ihren
 * Nachbarn liegen (auch Spitzen ohne Fläche).
 */
export function bereinige(p: readonly Punkt[], eps: number = EPS): Punkt[] {
  let q: Punkt[] = [];
  for (const pt of p) {
    const l = q[q.length - 1];
    if (!l || abstand(l, pt) > eps) q.push(pt);
  }
  while (q.length > 1 && abstand(q[0]!, q[q.length - 1]!) <= eps) q.pop();
  let geaendert = true;
  while (geaendert && q.length >= 3) {
    geaendert = false;
    const r: Punkt[] = [];
    for (let i = 0; i < q.length; i++) {
      const a = r.length > 0 ? r[r.length - 1]! : q[q.length - 1]!;
      const b = q[i]!;
      const c = q[(i + 1) % q.length]!;
      const l = abstand(a, c);
      // Abstand von b zur Geraden a–c; bei a = c ist b eine Spitze ohne Fläche.
      const d = l <= eps ? 0 : Math.abs((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / l;
      if (d <= eps || abstand(a, b) <= eps) {
        geaendert = true;
        continue;
      }
      r.push(b);
    }
    q = r;
  }
  return q;
}

/**
 * Teilt ein einfaches Vieleck (ohne Selbstüberschneidung, ohne Löcher) an einer Geraden
 * und gibt die Teile auf einer Seite zurück.
 *
 * Die Gerade ist n·p = c mit Einheitsvektor n. Behalten wird die Seite
 * `seite * (n·p - c) >= 0`.
 *
 * Auch nicht-konvexe Vielecke: zerfällt die Seite in mehrere getrennte Stücke
 * (z. B. die Schenkel einer U-Form), kommt je Stück ein eigenes Vieleck zurück.
 * Verfahren: Zuschnitt nach Sutherland-Hodgman; die dabei entstehenden Brücken
 * ohne Fläche auf der Schnittgeraden werden herausgerechnet (hin und zurück
 * durchlaufene Strecken heben sich auf), danach werden die Stücke neu verkettet.
 *
 * Grenzen: Punkte näher als `eps` an der Geraden gelten als auf der Geraden.
 * Berührt das Vieleck die Gerade nur in einem Punkt von innen, bleibt das Stück
 * ein Vieleck, das sich in diesem Punkt selbst berührt. Selbstüberschneidende
 * Vielecke und Vielecke mit Löchern werden nicht unterstützt.
 */
export function teileAnGerade(
  poly: readonly Punkt[],
  n: Punkt,
  c: number,
  seite: 1 | -1,
  eps: number = EPS,
): Punkt[][] {
  if (poly.length < 3) return [];
  const dist = (p: Punkt): number => {
    const d = seite * (n.x * p.x + n.y * p.y - c);
    return Math.abs(d) < eps ? 0 : d;
  };
  // 1. Sutherland-Hodgman
  const roh: Punkt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const da = dist(a);
    const db = dist(b);
    if (da >= 0) roh.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const t = da / (da - db);
      roh.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  const q: Punkt[] = [];
  for (const p of roh) {
    const l = q[q.length - 1];
    if (!l || abstand(l, p) > eps) q.push(p);
  }
  while (q.length > 1 && abstand(q[0]!, q[q.length - 1]!) <= eps) q.pop();
  if (q.length < 3) return [];

  const m = q.length;
  const auf = q.map((p) => dist(p) === 0);
  const kanteAuf = (i: number): boolean => auf[i]! && auf[(i + 1) % m]!;
  let anzahlAuf = 0;
  for (let i = 0; i < m; i++) if (kanteAuf(i)) anzahlAuf++;
  const fertig = (ring: Punkt[]): Punkt[][] => {
    const r = bereinige(ring, eps);
    return r.length >= 3 && flaeche(r) > eps ? [r] : [];
  };
  if (anzahlAuf === 0) return fertig(q);
  if (anzahlAuf === m) return [];

  // 2. Lage auf der Schnittgeraden: p = c*n + s*u
  const u: Punkt = { x: -n.y, y: n.x };
  const sVon = (p: Punkt): number => p.x * u.x + p.y * u.y;
  const knoten: number[] = [];
  for (let i = 0; i < m; i++) {
    if (!kanteAuf(i)) continue;
    for (const p of [q[i]!, q[(i + 1) % m]!]) {
      const s = sVon(p);
      if (!knoten.some((k) => Math.abs(k - s) <= eps)) knoten.push(s);
    }
  }
  knoten.sort((a, b) => a - b);
  const knotenVon = (p: Punkt): number => {
    const s = sVon(p);
    let best = 0;
    for (let k = 1; k < knoten.length; k++) {
      if (Math.abs(knoten[k]! - s) < Math.abs(knoten[best]! - s)) best = k;
    }
    return best;
  };
  const punktAuf = (k: number): Punkt => ({
    x: c * n.x + knoten[k]! * u.x,
    y: c * n.y + knoten[k]! * u.y,
  });

  // 3. Strecken auf der Geraden gegeneinander aufrechnen
  const netto: number[] = new Array<number>(Math.max(0, knoten.length - 1)).fill(0);
  for (let i = 0; i < m; i++) {
    if (!kanteAuf(i)) continue;
    const von = knotenVon(q[i]!);
    const bis = knotenVon(q[(i + 1) % m]!);
    if (von < bis) for (let k = von; k < bis; k++) netto[k]! += 1;
    else for (let k = bis; k < von; k++) netto[k]! -= 1;
  }
  interface Strecke {
    von: number;
    bis: number;
    benutzt: boolean;
  }
  const strecken: Strecke[] = [];
  netto.forEach((w, k) => {
    if (w > 0) strecken.push({ von: k, bis: k + 1, benutzt: false });
    else if (w < 0) strecken.push({ von: k + 1, bis: k, benutzt: false });
  });

  // 4. Ketten abseits der Geraden
  interface Kette {
    punkte: Punkt[];
    von: number;
    bis: number;
    benutzt: boolean;
  }
  const ketten: Kette[] = [];
  for (let j = 0; j < m; j++) {
    if (!kanteAuf((j - 1 + m) % m) || kanteAuf(j)) continue;
    const punkte: Punkt[] = [q[j]!];
    let i = j;
    do {
      i = (i + 1) % m;
      punkte.push(q[i]!);
    } while (!kanteAuf(i));
    ketten.push({ punkte, von: knotenVon(q[j]!), bis: knotenVon(q[i]!), benutzt: false });
  }

  // 5. Neu verketten
  const teile: Punkt[][] = [];
  for (const start of ketten) {
    if (start.benutzt) continue;
    const ring: Punkt[] = [];
    let kette: Kette | null = start;
    let wache = 0;
    while (kette && wache++ < 10000) {
      kette.benutzt = true;
      ring.push(...kette.punkte);
      let k: number = kette.bis;
      let perStrecke = false;
      kette = null;
      while (wache++ < 10000) {
        const naechsteKette: Kette | undefined =
          ketten.find((x) => !x.benutzt && x.von === k) ?? (start.von === k ? start : undefined);
        const naechsteStrecke: Strecke | undefined = strecken.find((x) => !x.benutzt && x.von === k);
        const nimmStrecke: boolean = perStrecke ? !naechsteKette && !!naechsteStrecke : !!naechsteStrecke;
        if (nimmStrecke && naechsteStrecke) {
          naechsteStrecke.benutzt = true;
          k = naechsteStrecke.bis;
          ring.push(punktAuf(k));
          perStrecke = true;
          continue;
        }
        if (naechsteKette && naechsteKette !== start) kette = naechsteKette;
        break;
      }
    }
    teile.push(...fertig(ring));
  }
  return teile;
}

/**
 * Teilt ein einfaches Vieleck in den Streifen `von <= n·p <= bis`
 * (Grenzen dürfen ±Infinity sein). Grenzen siehe `teileAnGerade`.
 */
export function teileInStreifen(
  poly: readonly Punkt[],
  n: Punkt,
  von: number,
  bis: number,
  eps: number = EPS,
): Punkt[][] {
  let teile: Punkt[][] = [poly.slice()];
  if (Number.isFinite(von)) teile = teile.flatMap((t) => teileAnGerade(t, n, von, 1, eps));
  if (Number.isFinite(bis)) teile = teile.flatMap((t) => teileAnGerade(t, n, bis, -1, eps));
  return teile.map((t) => bereinige(t, eps)).filter((t) => t.length >= 3 && flaeche(t) > eps);
}

/** Schnitt-x zweier Strecken, falls sie sich im Inneren kreuzen. */
function kreuzungX(a: Punkt, b: Punkt, c: Punkt, d: Punkt): number | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const nenner = r.x * s.y - r.y * s.x;
  if (Math.abs(nenner) < 1e-12) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / nenner;
  const w = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / nenner;
  if (t <= 0 || t >= 1 || w <= 0 || w >= 1) return null;
  return a.x + t * r.x;
}

/** Schnitt eines Vielecks mit der Senkrechten bei x: sortierte y-Abschnitte (gerade-ungerade). */
function abschnitteBei(p: readonly Punkt[], x: number): [number, number][] {
  const ys: number[] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    if ((a.x < x && b.x > x) || (b.x < x && a.x > x)) {
      ys.push(a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x));
    }
  }
  ys.sort((u, v) => u - v);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < ys.length; i += 2) out.push([ys[i]!, ys[i + 1]!]);
  return out;
}

function vereinige(iv: [number, number][]): [number, number][] {
  const s = iv.slice().sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [a, b] of s) {
    const l = out[out.length - 1];
    if (l && a <= l[1]) l[1] = Math.max(l[1], b);
    else out.push([a, b]);
  }
  return out;
}

/**
 * Flächeninhalt von `basis ∩ (Vereinigung der loecher)`.
 * Überlappende Löcher zählen nur einmal, Teile außerhalb der Basis gar nicht.
 * Exakt für einfache Vielecke: die Ebene wird an allen Ecken und Kreuzungen in
 * senkrechte Streifen geteilt; in jedem Streifen ist die überdeckte Länge linear,
 * die Mitte des Streifens liefert deshalb den genauen Wert.
 */
export function ueberdeckteFlaeche(basis: readonly Punkt[], loecher: readonly (readonly Punkt[])[]): number {
  const alle = [basis, ...loecher].filter((p) => p.length >= 3);
  if (basis.length < 3 || alle.length < 2) return 0;
  const xs: number[] = [];
  const kanten: [Punkt, Punkt][] = [];
  for (const p of alle) {
    for (let i = 0; i < p.length; i++) {
      xs.push(p[i]!.x);
      kanten.push([p[i]!, p[(i + 1) % p.length]!]);
    }
  }
  for (let i = 0; i < kanten.length; i++) {
    for (let j = i + 1; j < kanten.length; j++) {
      const x = kreuzungX(kanten[i]![0], kanten[i]![1], kanten[j]![0], kanten[j]![1]);
      if (x !== null) xs.push(x);
    }
  }
  xs.sort((a, b) => a - b);
  let summe = 0;
  for (let i = 0; i + 1 < xs.length; i++) {
    const x0 = xs[i]!;
    const x1 = xs[i + 1]!;
    if (x1 - x0 < 1e-9) continue;
    const xm = (x0 + x1) / 2;
    const b = abschnitteBei(basis, xm);
    if (b.length === 0) continue;
    const l = vereinige(loecher.flatMap((p) => abschnitteBei(p, xm)));
    let laenge = 0;
    for (const [b0, b1] of b) {
      for (const [l0, l1] of l) {
        const d = Math.min(b1, l1) - Math.max(b0, l0);
        if (d > 0) laenge += d;
      }
    }
    summe += laenge * (x1 - x0);
  }
  return summe;
}

/** Liegt q auf der Strecke a–b (auf `eps` genau)? */
function aufStrecke(q: Punkt, a: Punkt, b: Punkt, eps: number): boolean {
  const l = abstand(a, b);
  if (l <= eps) return abstand(q, a) <= eps;
  const quer = Math.abs((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) / l;
  if (quer > eps) return false;
  const t = ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / l;
  return t >= -eps && t <= l + eps;
}

/** Punkt im Vieleck (gerade-ungerade); Punkte auf dem Rand zählen als innen. */
export function punktImVieleck(q: Punkt, p: readonly Punkt[], eps: number = EPS): boolean {
  let innen = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i]!;
    const b = p[j]!;
    if (aufStrecke(q, a, b, eps)) return true;
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) innen = !innen;
  }
  return innen;
}

/** Treffen sich die Strecken a–b und c–d (Kreuzung, Berührung oder Überdeckung)? */
function streckenTreffen(a: Punkt, b: Punkt, c: Punkt, d: Punkt, eps: number): boolean {
  const o = (p: Punkt, q: Punkt, r: Punkt): number => {
    const v = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const mass = Math.max(abstand(p, q), 1e-12);
    return Math.abs(v) / mass <= eps ? 0 : v > 0 ? 1 : -1;
  };
  const o1 = o(a, b, c);
  const o2 = o(a, b, d);
  const o3 = o(c, d, a);
  const o4 = o(c, d, b);
  if (o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0) return true;
  return (
    (o1 === 0 && aufStrecke(c, a, b, eps)) ||
    (o2 === 0 && aufStrecke(d, a, b, eps)) ||
    (o3 === 0 && aufStrecke(a, c, d, eps)) ||
    (o4 === 0 && aufStrecke(b, c, d, eps))
  );
}

/**
 * Ist das Vieleck einfach? Mindestens 3 Ecken, Flächeninhalt > 0, keine doppelten Nachbarpunkte,
 * und keine zwei Kanten treffen sich außer benachbarte in ihrer gemeinsamen Ecke
 * (keine Selbstüberschneidung, keine Selbstberührung, keine zurücklaufende Kante).
 */
export function istEinfach(p: readonly Punkt[], eps: number = 1e-6): boolean {
  const n = p.length;
  if (n < 3 || !(flaeche(p) > eps)) return false;
  for (let i = 0; i < n; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % n]!;
    if (abstand(a, b) <= eps) return false;
    // Nachbarkanten: Die nächste darf nicht auf die Kante zurücklaufen.
    const c = p[(i + 2) % n]!;
    if (aufStrecke(c, a, b, eps) || aufStrecke(a, b, c, eps)) return false;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (streckenTreffen(a, b, p[j]!, p[(j + 1) % n]!, eps)) return false;
    }
  }
  return true;
}

/**
 * Flächeninhalt eines Vielecks nach der Regel gerade-ungerade. Für einfache Vielecke gleich
 * `flaeche`; bei einem sich selbst überschneidenden Vieleck die tatsächlich bedeckte Fläche
 * (die Trapezformel würde dort Teile gegeneinander aufrechnen).
 */
export function flaecheGeradeUngerade(p: readonly Punkt[]): number {
  if (p.length < 3) return 0;
  const r = rahmen(p);
  const gross: Punkt[] = [
    { x: r.minX - 1, y: r.minY - 1 },
    { x: r.maxX + 1, y: r.minY - 1 },
    { x: r.maxX + 1, y: r.maxY + 1 },
    { x: r.minX - 1, y: r.maxY + 1 },
  ];
  return ueberdeckteFlaeche(gross, [p]);
}

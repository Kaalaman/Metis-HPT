/**
 * 3D-Form von Einrichtung, Bauteilen und Störkonturen – rein, ohne DOM (Tests: form.test.ts).
 *
 * KOORDINATEN (Objektkoordinaten, cm)
 * Mitte der Grundfläche = (0, 0). x entlang der Breite (−b/2 … b/2), y entlang der Tiefe
 * (−t/2 … t/2) mit der RÜCKSEITE bei y = −t/2 (wie `symbolPfad` in shared/einrichtung.ts:
 * Kopfende, Rückenlehne, Spülkasten), z von 0 (Unterkante des Gegenstands) bis h.
 *
 * TEILE
 * Jedes Teil ist ein achsparalleler Körper in einer Box `x0…x1, y0…y1, z0…z1`:
 *  - "quader": die Box selbst,
 *  - "zylinder_z" / "zylinder_x" / "zylinder_y": Zylinder (elliptischer Querschnitt), der die
 *    Box ausfüllt, Achse entlang z (stehend), x bzw. y (liegend).
 * Alle Teile liegen in der Hülle b × t × h (`formTeile` kappt Überstände).
 *
 * VORLAGEN
 * Eine Form ist entweder eine VORLAGE mit Parametern (Tisch, Bett, Sofa …), aus der die Teile
 * für die jeweiligen Hüllmaße berechnet werden, oder eine freie Liste von Teilen. Die Vorgaben
 * der Parameter (Plattenstärke, Beinquerschnitt, Sitzhöhe …) sind DARSTELLUNGSANNAHMEN für
 * eine erkennbare Form, keine Herstellerangaben (Prüfliste: ausbau-form-darstellungsmasse).
 */

export const TOENE = ["korpus", "holz", "polster", "platte", "keramik", "metall", "glas"] as const;
export type Ton = (typeof TOENE)[number];

export const KOERPER = ["quader", "zylinder_z", "zylinder_x", "zylinder_y"] as const;
export type Koerper = (typeof KOERPER)[number];

export interface Teil {
  k: Koerper;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  ton?: Ton;
}

export type Form = { vorlage: string; param?: Record<string, number> } | { teile: Teil[] };

export interface ParamDef {
  name: string;
  vorgabe: number;
  min: number;
  max: number;
  /** "cm" (Länge) oder "" (Anzahl, Schalter 0/1). */
  einheit: "cm" | "";
}

export interface VorlageDef {
  name: string;
  param: Record<string, ParamDef>;
  teile: (b: number, t: number, h: number, p: Record<string, number>) => Teil[];
}

const q = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, ton?: Ton): Teil => (ton ? { k: "quader", x0, x1, y0, y1, z0, z1, ton } : { k: "quader", x0, x1, y0, y1, z0, z1 });
const zyl = (k: Koerper, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, ton?: Ton): Teil => ({ ...q(x0, x1, y0, y1, z0, z1, ton), k });

const cm = (name: string, vorgabe: number, max = 500, min = 0): ParamDef => ({ name, vorgabe, min, max, einheit: "cm" });
const anzahl = (name: string, vorgabe: number, max: number, min = 0): ParamDef => ({ name, vorgabe, min, max, einheit: "" });

/** Vier Beine in den Ecken (eingerückt), von z0 bis z1. */
function beine(hb: number, ht: number, bein: number, einzug: number, z0: number, z1: number, ton?: Ton): Teil[] {
  const xa = -hb + einzug;
  const xb = hb - einzug - bein;
  const ya = -ht + einzug;
  const yb = ht - einzug - bein;
  if (xb <= xa || yb <= ya || z1 <= z0) return [];
  return [q(xa, xa + bein, ya, ya + bein, z0, z1, ton), q(xb, xb + bein, ya, ya + bein, z0, z1, ton), q(xa, xa + bein, yb, yb + bein, z0, z1, ton), q(xb, xb + bein, yb, yb + bein, z0, z1, ton)];
}

/** Korpus mit Sockel (Sockel vorn eingerückt), optional mit Arbeitsplatte. */
function korpus(hb: number, ht: number, h: number, p: { sockel: number; einzug: number; platte?: number; ueberstand?: number }, ton: Ton = "korpus"): Teil[] {
  const so = Math.min(p.sockel, h / 2);
  const pl = Math.min(p.platte ?? 0, (h - so) / 2);
  const u = Math.min(p.ueberstand ?? 0, ht);
  const aus: Teil[] = [];
  if (so > 0) aus.push(q(-hb, hb, -ht, Math.max(-ht + 1, ht - u - p.einzug), 0, so, "korpus"));
  aus.push(q(-hb, hb, -ht, ht - u, so, h - pl, ton));
  if (pl > 0) aus.push(q(-hb, hb, -ht, ht, h - pl, h, "platte"));
  return aus;
}

export const VORLAGEN: Record<string, VorlageDef> = {
  block: { name: "Block", param: {}, teile: (b, t, h) => [q(-b / 2, b / 2, -t / 2, t / 2, 0, h)] },
  tisch: {
    name: "Tisch (Platte und vier Beine)",
    param: { platte: cm("Plattenstärke", 3, 20, 0.5), bein: cm("Bein", 6, 30, 1), einzug: cm("Einzug der Beine", 4, 50) },
    teile: (b, t, h, p) => {
      const pl = Math.min(p.platte!, h);
      return [q(-b / 2, b / 2, -t / 2, t / 2, h - pl, h, "platte"), ...beine(b / 2, t / 2, p.bein!, p.einzug!, 0, h - pl, "holz")];
    },
  },
  tisch_rund: {
    name: "Tisch rund (Säule und Fuß)",
    param: { platte: cm("Plattenstärke", 3, 20, 0.5), saeule: cm("Säule Ø", 10, 60, 1), fuss: cm("Fuß Ø", 50, 200, 1), fuss_hoehe: cm("Fußhöhe", 3, 20, 0) },
    teile: (b, t, h, p) => {
      const pl = Math.min(p.platte!, h);
      const fh = Math.min(p.fuss_hoehe!, h - pl);
      const s = Math.min(p.saeule!, b, t) / 2;
      const fb = Math.min(p.fuss!, b) / 2;
      const ft = Math.min(p.fuss!, t) / 2;
      const aus = [zyl("zylinder_z", -b / 2, b / 2, -t / 2, t / 2, h - pl, h, "platte"), zyl("zylinder_z", -s, s, -s, s, fh, h - pl, "metall")];
      if (fh > 0) aus.push(zyl("zylinder_z", -fb, fb, -ft, ft, 0, fh, "metall"));
      return aus;
    },
  },
  stuhl: {
    name: "Stuhl (Sitz, Beine, Lehne)",
    param: { sitzhoehe: cm("Sitzhöhe", 46, 120, 5), sitz: cm("Sitzstärke", 4, 20, 1), bein: cm("Bein", 4, 15, 1), lehne: cm("Lehnenstärke", 3, 20, 1) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const sh = Math.min(p.sitzhoehe!, h);
      const si = Math.min(p.sitz!, sh);
      const aus = [q(-hb, hb, -ht, ht, sh - si, sh, "holz"), ...beine(hb, ht, p.bein!, 1, 0, sh - si, "holz")];
      if (h > sh + 1) aus.push(q(-hb, hb, -ht, -ht + Math.min(p.lehne!, t / 3), sh, h, "holz"));
      return aus;
    },
  },
  buerostuhl: {
    name: "Bürostuhl (Fußkreuz, Säule, Sitz, Lehne)",
    param: { sitzhoehe: cm("Sitzhöhe", 48, 120, 10), sitz: cm("Sitzstärke", 8, 20, 1), lehne: cm("Lehnenstärke", 6, 20, 1), fuss: cm("Fußhöhe", 10, 30, 1) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const fh = Math.min(p.fuss!, h / 4);
      const sh = Math.min(p.sitzhoehe!, h);
      const si = Math.min(p.sitz!, sh - fh);
      const aus = [zyl("zylinder_z", -hb, hb, -ht, ht, 0, fh, "metall"), zyl("zylinder_z", -3, 3, -3, 3, fh, sh - si, "metall"), q(-hb + 5, hb - 5, -ht + 6, ht - 3, sh - si, sh, "polster")];
      if (h > sh + 6) aus.push(q(-hb + 8, hb - 8, -ht + 2, -ht + 2 + Math.min(p.lehne!, t / 4), sh + 5, h, "polster"));
      return aus;
    },
  },
  bett: {
    name: "Bett (Rahmen, Matratze, Kopfteil)",
    param: { liegehoehe: cm("Liegehöhe (Oberseite Matratze)", 50, 120, 5), matratze: cm("Matratzenhöhe", 20, 60, 1), kopfteil: cm("Kopfteil, Stärke", 6, 30, 0) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const lh = Math.min(p.liegehoehe!, h);
      const m = Math.min(p.matratze!, lh);
      const kt = h > lh + 1 ? Math.min(p.kopfteil!, t / 4) : 0;
      const aus = [q(-hb, hb, -ht + kt, ht, 0, lh - m, "holz"), q(-hb + 2, hb - 2, -ht + kt + 2, ht - 2, lh - m, lh, "polster")];
      if (kt > 0) aus.push(q(-hb, hb, -ht, -ht + kt, 0, h, "holz"));
      return aus;
    },
  },
  kinderbett: {
    name: "Kinderbett (Gitter rundum)",
    param: { liegehoehe: cm("Liegehöhe (Oberseite Matratze)", 35, 100, 5), matratze: cm("Matratzenhöhe", 10, 30, 1), gitter: cm("Gitter, Stärke", 4, 15, 1) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const g = Math.min(p.gitter!, b / 4, t / 4);
      const lh = Math.min(p.liegehoehe!, h);
      const m = Math.min(p.matratze!, lh);
      return [
        q(-hb, hb, -ht, -ht + g, 0, h, "holz"),
        q(-hb, hb, ht - g, ht, 0, h, "holz"),
        q(-hb, -hb + g, -ht + g, ht - g, 0, h, "holz"),
        q(hb - g, hb, -ht + g, ht - g, 0, h, "holz"),
        q(-hb + g, hb - g, -ht + g, ht - g, lh - m, lh, "polster"),
      ];
    },
  },
  sofa: {
    name: "Sofa / Sessel (Sitz, Rückenlehne, Armlehnen)",
    param: { sitzhoehe: cm("Sitzhöhe", 44, 100, 5), lehne: cm("Rückenlehne, Tiefe", 22, 60, 1), arm: cm("Armlehne, Breite", 20, 60, 0), armhoehe: cm("Armlehne, Höhe", 62, 120, 5) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const a = Math.min(p.arm!, b / 4);
      const l = Math.min(p.lehne!, t / 2);
      const sh = Math.min(p.sitzhoehe!, h);
      const ah = Math.min(p.armhoehe!, h);
      const aus = [q(-hb + a, hb - a, -ht + l, ht, 0, sh, "polster"), q(-hb + a, hb - a, -ht, -ht + l, 0, h, "polster")];
      if (a > 0) aus.push(q(-hb, -hb + a, -ht, ht, 0, ah, "polster"), q(hb - a, hb, -ht, ht, 0, ah, "polster"));
      return aus;
    },
  },
  ecksofa: {
    name: "Ecksofa / Eckbank (L-Form, Ecke hinten links)",
    param: { schenkel: cm("Schenkeltiefe", 95, 200, 20), sitzhoehe: cm("Sitzhöhe", 44, 100, 5), lehne: cm("Rückenlehne, Tiefe", 22, 60, 1), arm: cm("Armlehne, Breite", 20, 60, 0), armhoehe: cm("Armlehne, Höhe", 62, 120, 5) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const s = Math.min(p.schenkel!, b, t);
      const a = Math.min(p.arm!, s / 3);
      const l = Math.min(p.lehne!, s / 2);
      const sh = Math.min(p.sitzhoehe!, h);
      const ah = Math.min(p.armhoehe!, h);
      const ton: Ton = a > 0 ? "polster" : "holz";
      const aus = [
        q(-hb, hb - a, -ht, -ht + l, 0, h, ton),
        q(-hb, -hb + l, -ht + l, ht - a, 0, h, ton),
        q(-hb + l, hb - a, -ht + l, -ht + s, 0, sh, ton),
        q(-hb + l, -hb + s, -ht + s, ht - a, 0, sh, ton),
      ];
      if (a > 0) aus.push(q(hb - a, hb, -ht, -ht + s, 0, ah, ton), q(-hb, -hb + s, ht - a, ht, 0, ah, ton));
      return aus;
    },
  },
  schrank: {
    name: "Schrank / Kommode (Korpus und Sockel)",
    param: { sockel: cm("Sockelhöhe", 8, 40), einzug: cm("Sockel, Einzug vorn", 5, 30) },
    teile: (b, t, h, p) => korpus(b / 2, t / 2, h, { sockel: p.sockel!, einzug: p.einzug! }),
  },
  vitrine: {
    name: "Vitrine (Korpus mit Glasfront)",
    param: { sockel: cm("Sockelhöhe", 8, 40), front: cm("Glasfront, Stärke", 2, 10, 0.5) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const so = Math.min(p.sockel!, h / 2);
      const f = Math.min(p.front!, t / 4);
      const aus = [q(-hb, hb, -ht, ht - f, so, h, "korpus"), q(-hb, hb, ht - f, ht, so, h, "glas")];
      if (so > 0) aus.push(q(-hb, hb, -ht, ht - f, 0, so, "korpus"));
      return aus;
    },
  },
  regal: {
    name: "Regal (Seiten, Böden, Rückwand)",
    param: { faecher: anzahl("Anzahl Fächer", 5, 20, 1), boden: cm("Bodenstärke", 2.5, 10, 0.5), seite: cm("Seitenstärke", 2.5, 10, 0.5), rueckwand: cm("Rückwand", 0.8, 5, 0) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const n = Math.max(1, Math.round(p.faecher!));
      const bo = Math.min(p.boden!, h / (2 * n + 2));
      const se = Math.min(p.seite!, b / 4);
      const rw = Math.min(p.rueckwand!, t / 4);
      const aus = [q(-hb, -hb + se, -ht, ht, 0, h, "holz"), q(hb - se, hb, -ht, ht, 0, h, "holz")];
      if (rw > 0) aus.push(q(-hb + se, hb - se, -ht, -ht + rw, 0, h, "holz"));
      for (let i = 0; i <= n; i++) {
        const z = i === n ? h - bo : (i * (h - bo)) / n;
        aus.push(q(-hb + se, hb - se, -ht + rw, ht, z, z + bo, "holz"));
      }
      return aus;
    },
  },
  kuechenzeile: {
    name: "Küchenschrank mit Arbeitsplatte",
    param: { sockel: cm("Sockelhöhe", 10, 30), einzug: cm("Sockel, Einzug vorn", 5, 20), platte: cm("Arbeitsplatte, Stärke", 4, 10, 0), ueberstand: cm("Platte, Überstand vorn", 2, 10) },
    teile: (b, t, h, p) => korpus(b / 2, t / 2, h, { sockel: p.sockel!, einzug: p.einzug!, platte: p.platte!, ueberstand: p.ueberstand! }),
  },
  kochfeld: {
    name: "Küchenschrank mit Kochfeld",
    param: { sockel: cm("Sockelhöhe", 10, 30), einzug: cm("Sockel, Einzug vorn", 5, 20), platte: cm("Arbeitsplatte, Stärke", 4, 10, 1), rand: cm("Rand ums Kochfeld", 5, 30) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const r = Math.min(p.rand!, hb / 2, ht / 2);
      const teile = korpus(hb, ht, h - 0.6, { sockel: p.sockel!, einzug: p.einzug!, platte: p.platte!, ueberstand: 2 });
      return [...teile, q(-hb + r, hb - r, -ht + r, ht - r, h - 0.6, h, "glas")];
    },
  },
  spuele: {
    name: "Küchenschrank mit Spüle",
    param: { sockel: cm("Sockelhöhe", 10, 30), einzug: cm("Sockel, Einzug vorn", 5, 20), platte: cm("Arbeitsplatte, Stärke", 4, 10, 1), rand: cm("Rand ums Becken", 8, 30) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const r = Math.min(p.rand!, hb / 2, ht / 2);
      const teile = korpus(hb, ht, h - 0.4, { sockel: p.sockel!, einzug: p.einzug!, platte: p.platte!, ueberstand: 2 });
      return [...teile, q(-hb + r, hb - r, -ht + r, ht - r, h - 0.4, h, "metall")];
    },
  },
  wc: {
    name: "WC (Becken, wahlweise stehend und mit Spülkasten)",
    param: { sitzhoehe: cm("Sitzhöhe", 40, 60, 20), becken: cm("Beckenhöhe", 34, 50, 10), stehend: anzahl("Stehend (1) / wandhängend (0)", 0, 1) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const sh = Math.min(p.sitzhoehe!, h);
      const bk = Math.min(p.becken!, sh);
      const hinten = Math.min(15, t / 3);
      const aus = [q(-hb * 0.85, hb * 0.85, -ht, -ht + hinten, sh - bk, sh, "keramik"), zyl("zylinder_z", -hb, hb, -ht + hinten / 2, ht, sh - bk, sh, "keramik")];
      if (p.stehend! >= 0.5 && sh - bk > 0) aus.push(q(-hb * 0.45, hb * 0.45, -ht + 4, ht - 12, 0, sh - bk, "keramik"));
      if (h > sh + 5) aus.push(q(-hb, hb, -ht, -ht + Math.min(18, t / 3), sh, h, "keramik"));
      return aus;
    },
  },
  waschtisch: {
    name: "Waschtisch (Becken, wahlweise Unterschrank)",
    param: { becken: cm("Beckenhöhe", 16, 40, 3), unterschrank: cm("Unterschrank, Höhe (0 = keiner)", 0, 100) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const bk = Math.min(p.becken!, h);
      const aus = [q(-hb, hb, -ht, ht, h - bk, h, "keramik")];
      const us = Math.min(p.unterschrank!, h - bk);
      if (us > 0) aus.push(q(-hb + 2, hb - 2, -ht, ht - 3, h - bk - us, h - bk, "korpus"));
      return aus;
    },
  },
  wanne: { name: "Wanne (Dusche, Badewanne)", param: {}, teile: (b, t, h) => [q(-b / 2, b / 2, -t / 2, t / 2, 0, h, "keramik")] },
  geraet: {
    name: "Gerät mit runder Tür vorn (Waschmaschine, Trockner)",
    param: { tuer: cm("Tür Ø", 32, 80, 0) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const r = Math.min(p.tuer!, b * 0.8, h * 0.8) / 2;
      const aus = [q(-hb, hb, -ht, ht - 1, 0, h, "keramik")];
      if (r > 0) aus.push(zyl("zylinder_y", -r, r, ht - 1, ht, h * 0.5 - r, h * 0.5 + r, "glas"));
      return aus;
    },
  },
  garderobe: {
    name: "Garderobe (Paneel mit Hutablage)",
    param: { paneel: cm("Paneel, Stärke", 3, 10, 1), ablage: cm("Hutablage, Stärke", 3, 10, 0) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const pa = Math.min(p.paneel!, t / 2);
      const ab = Math.min(p.ablage!, h / 4);
      const aus = [q(-hb, hb, -ht, -ht + pa, 0, h, "holz")];
      if (ab > 0) aus.push(q(-hb, hb, -ht + pa, ht, h - ab, h, "holz"));
      return aus;
    },
  },
  bank: {
    name: "Bank (Sitzbrett und zwei Wangen)",
    param: { platte: cm("Sitzbrett, Stärke", 4, 15, 1), wange: cm("Wange, Stärke", 4, 15, 1) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const pl = Math.min(p.platte!, h);
      const w = Math.min(p.wange!, b / 4);
      return [q(-hb, hb, -ht, ht, h - pl, h, "holz"), q(-hb, -hb + w, -ht, ht, 0, h - pl, "holz"), q(hb - w, hb, -ht, ht, 0, h - pl, "holz")];
    },
  },
  // ---------- Bauteile und Störkonturen
  traeger: {
    name: "Träger, I-Profil (Länge entlang der Breite)",
    param: { flansch: cm("Flansch, Stärke", 1, 10, 0.2), steg: cm("Steg, Stärke", 0.6, 10, 0.2) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const f = Math.min(p.flansch!, h / 3);
      const s = Math.min(p.steg!, t) / 2;
      return [q(-hb, hb, -ht, ht, h - f, h, "metall"), q(-hb, hb, -ht, ht, 0, f, "metall"), q(-hb, hb, -s, s, f, h - f, "metall")];
    },
  },
  zylinder_stehend: { name: "Zylinder, stehend (Stütze rund)", param: {}, teile: (b, t, h) => [zyl("zylinder_z", -b / 2, b / 2, -t / 2, t / 2, 0, h, "korpus")] },
  zylinder_liegend: { name: "Zylinder, liegend (Rohr; Länge entlang der Breite)", param: {}, teile: (b, t, h) => [zyl("zylinder_x", -b / 2, b / 2, -t / 2, t / 2, 0, h, "metall")] },
  ofen: {
    name: "Ofen / Kamin (Block mit Feuerraum vorn)",
    param: { feuerraum: cm("Feuerraum, Breite", 40, 200, 0), feuerraum_hoehe: cm("Feuerraum, Höhe", 40, 200, 0), feuerraum_unten: cm("Feuerraum, Unterkante", 40, 200, 0) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const fb = Math.min(p.feuerraum!, b * 0.8) / 2;
      const z0 = Math.min(p.feuerraum_unten!, h);
      const z1 = Math.min(z0 + p.feuerraum_hoehe!, h);
      const aus = [q(-hb, hb, -ht, ht - 1, 0, h, "korpus")];
      if (fb > 0 && z1 > z0) aus.push(q(-fb, fb, ht - 1, ht, z0, z1, "glas"));
      return aus;
    },
  },
  treppe: {
    name: "Treppe, gerade (Antritt vorn, Austritt hinten)",
    param: { steigung: cm("Steigung (Stufenhöhe)", 18, 30, 10) },
    teile: (b, t, h, p) => {
      const hb = b / 2;
      const ht = t / 2;
      const n = Math.max(1, Math.round(h / p.steigung!));
      const d = t / n;
      const aus: Teil[] = [];
      for (let i = 0; i < n; i++) aus.push(q(-hb, hb, ht - (i + 1) * d, ht - i * d, 0, ((i + 1) * h) / n, "holz"));
      return aus;
    },
  },
};

export const istVorlage = (v: unknown): v is string => typeof v === "string" && Object.hasOwn(VORLAGEN, v);

/** Parameter mit Vorgaben aufgefüllt und auf ihren Bereich begrenzt. */
export function vorlagenParam(vorlage: string, param?: Readonly<Record<string, number>>): Record<string, number> {
  const def = VORLAGEN[vorlage];
  const aus: Record<string, number> = {};
  if (!def) return aus;
  for (const [k, d] of Object.entries(def.param)) {
    const w = param?.[k];
    aus[k] = typeof w === "number" && Number.isFinite(w) ? Math.min(d.max, Math.max(d.min, w)) : d.vorgabe;
  }
  return aus;
}

const EPS = 0.05;

/** Teil auf die Hülle b × t × h kappen; null, wenn nichts übrig bleibt. */
export function kappeTeil(teil: Teil, b: number, t: number, h: number): Teil | null {
  const k = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
  const x0 = k(Math.min(teil.x0, teil.x1), -b / 2, b / 2);
  const x1 = k(Math.max(teil.x0, teil.x1), -b / 2, b / 2);
  const y0 = k(Math.min(teil.y0, teil.y1), -t / 2, t / 2);
  const y1 = k(Math.max(teil.y0, teil.y1), -t / 2, t / 2);
  const z0 = k(Math.min(teil.z0, teil.z1), 0, h);
  const z1 = k(Math.max(teil.z0, teil.z1), 0, h);
  if (x1 - x0 < EPS || y1 - y0 < EPS || z1 - z0 < EPS) return null;
  const aus: Teil = { k: teil.k, x0, x1, y0, y1, z0, z1 };
  if (teil.ton) aus.ton = teil.ton;
  return aus;
}

/**
 * Teile einer Form für die Hüllmaße b × t × h (cm). Ohne Form, bei unbekannter Vorlage oder
 * wenn nichts übrig bleibt: ein Block über die ganze Hülle.
 */
export function formTeile(form: Form | null | undefined, b: number, t: number, h: number): Teil[] {
  if (!(b > 0 && t > 0 && h > 0)) return [];
  let roh: Teil[];
  if (form && "teile" in form) roh = form.teile;
  else if (form && istVorlage(form.vorlage)) roh = VORLAGEN[form.vorlage]!.teile(b, t, h, vorlagenParam(form.vorlage, form.param));
  else roh = [];
  const aus = roh.map((x) => kappeTeil(x, b, t, h)).filter((x): x is Teil => x !== null);
  return aus.length ? aus : [q(-b / 2, b / 2, -t / 2, t / 2, 0, h)];
}

function istObjekt(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function zahl(v: unknown, feld: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`"${feld}" muss eine Zahl sein.`);
  return v;
}

/** Form aus Datei oder Anfrage lesen (null/fehlend = keine Form). Wirft mit verständlicher Meldung. */
export function leseForm(input: unknown, feld = "form"): Form | null {
  if (input === undefined || input === null) return null;
  if (!istObjekt(input)) throw new Error(`"${feld}" muss ein Objekt sein.`);
  if ("teile" in input) {
    const roh = input["teile"];
    if (!Array.isArray(roh)) throw new Error(`"${feld}.teile" muss eine Liste sein.`);
    if (roh.length > 200) throw new Error(`"${feld}.teile": höchstens 200 Teile.`);
    const teile = roh.map((t, i): Teil => {
      const f = `${feld}.teile[${i}]`;
      if (!istObjekt(t)) throw new Error(`"${f}" muss ein Objekt sein.`);
      const k = t["k"];
      if (typeof k !== "string" || !(KOERPER as readonly string[]).includes(k)) throw new Error(`"${f}.k" muss eines von ${KOERPER.join(", ")} sein.`);
      const ton = t["ton"];
      if (ton !== undefined && ton !== null && (typeof ton !== "string" || !(TOENE as readonly string[]).includes(ton))) throw new Error(`"${f}.ton" muss eines von ${TOENE.join(", ")} sein.`);
      const teil: Teil = { k: k as Koerper, x0: zahl(t["x0"], `${f}.x0`), x1: zahl(t["x1"], `${f}.x1`), y0: zahl(t["y0"], `${f}.y0`), y1: zahl(t["y1"], `${f}.y1`), z0: zahl(t["z0"], `${f}.z0`), z1: zahl(t["z1"], `${f}.z1`) };
      if (typeof ton === "string") teil.ton = ton as Ton;
      return teil;
    });
    return { teile };
  }
  const vorlage = input["vorlage"];
  if (!istVorlage(vorlage)) throw new Error(`"${feld}.vorlage" ist unbekannt (${JSON.stringify(vorlage)}). Erlaubt: ${Object.keys(VORLAGEN).join(", ")}.`);
  const roh = input["param"];
  if (roh === undefined || roh === null) return { vorlage };
  if (!istObjekt(roh)) throw new Error(`"${feld}.param" muss ein Objekt sein.`);
  const def = VORLAGEN[vorlage]!;
  const param: Record<string, number> = {};
  for (const [k, v] of Object.entries(roh)) {
    const d = def.param[k];
    if (!d) throw new Error(`"${feld}.param.${k}" gibt es bei der Vorlage „${def.name}“ nicht.`);
    const n = zahl(v, `${feld}.param.${k}`);
    if (n < d.min || n > d.max) throw new Error(`"${feld}.param.${k}" (${d.name}) muss zwischen ${d.min} und ${d.max} liegen.`);
    param[k] = n;
  }
  return Object.keys(param).length ? { vorlage, param } : { vorlage };
}

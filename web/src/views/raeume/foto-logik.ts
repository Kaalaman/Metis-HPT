import { homographie } from "../../../../shared/entzerrung.ts";
import { FOTO, leseFotoData, STANDARD_DECKKRAFT, type FotoData, type Passpunkt, type Pkt } from "../../../../shared/fotos.ts";

/**
 * Fotos an einer Fläche (Räume-Ansicht): Zuordnung, Vorgaben für die Passpunkte, wählbare Punkte
 * der Fläche, Bereich des entzerrten Bildes. Reine Funktionen ohne DOM und ohne Preact (Tests in
 * web/test/raeume-fotos.test.ts).
 */

export interface FotoEl {
  id: string;
  data: FotoData;
}

type FlaecheBezug = { geschossId: string; raumKey: string; flaecheKey: string };

/** `foto`-Elemente einer Fläche, älteste zuerst (nach Aufnahmezeit, sonst Kennung). */
export function fotosDerFlaeche(elemente: Iterable<{ id: string; type: string; data: unknown }>, f: FlaecheBezug): FotoEl[] {
  const out: FotoEl[] = [];
  for (const el of elemente) {
    if (el.type !== FOTO) continue;
    const d = leseFotoData(el.data);
    if (!d) continue;
    const z = d.ziel;
    if (z.geschossId === f.geschossId && z.raumKey === f.raumKey && z.flaecheKey === f.flaecheKey) out.push({ id: el.id, data: d });
  }
  return out.sort((a, b) => {
    const ta = a.data.aufgenommen_am ?? "";
    const tb = b.data.aufgenommen_am ?? "";
    return ta < tb ? -1 : ta > tb ? 1 : a.id < b.id ? -1 : 1;
  });
}

/** Sichtbare, fertig ausgerichtete Fotos einer Fläche (für Flächenansicht, Raumübersicht und 3D). */
export function gezeigteFotos(elemente: Iterable<{ id: string; type: string; data: unknown }>, f: FlaecheBezug): FotoEl[] {
  return fotosDerFlaeche(elemente, f).filter((x) => x.data.sichtbar && x.data.passpunkte != null && passpunkteFehler(x.data.passpunkte) == null);
}

/** Achsparalleles Rechteck um den Umriss. */
export function bereichVon(polygon: readonly Pkt[]): { x0: number; y0: number; x1: number; y1: number } {
  if (polygon.length === 0) return { x0: 0, y0: 0, x1: 1, y1: 1 };
  const xs = polygon.map((p) => p.x);
  const ys = polygon.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Ein Punkt der Fläche, den man als Passpunkt wählen kann. */
export interface FlaechenPunkt {
  /** Eindeutiger Schlüssel für die Auswahl. */
  key: string;
  name: string;
  p: Pkt;
}

const r1 = (v: number): number => Math.round(v * 10) / 10;

/**
 * Wählbare Punkte: Ecken des Umrisses (links oben zuerst, dann im Uhrzeigersinn benannt nach Lage)
 * und Ecken der Öffnungen und Aussparungen. Bei Wänden sind Tür- und Fensterecken gute Passpunkte,
 * wenn das Foto nur einen Teil der Wand zeigt.
 */
export function flaechenPunkte(f: { polygon: readonly Pkt[]; aussparungenInfo: readonly { name: string; punkte: readonly Pkt[] }[] }): FlaechenPunkt[] {
  const b = bereichVon(f.polygon);
  const lage = (p: Pkt): string => {
    const mx = (b.x0 + b.x1) / 2;
    const my = (b.y0 + b.y1) / 2;
    return `${p.y <= my ? "oben" : "unten"} ${p.x <= mx ? "links" : "rechts"}`;
  };
  const out: FlaechenPunkt[] = [];
  f.polygon.forEach((p, i) => out.push({ key: `u${i}`, name: `Umriss: Ecke ${i + 1} (${lage(p)})`, p: { x: r1(p.x), y: r1(p.y) } }));
  f.aussparungenInfo.forEach((a, j) => {
    const ab = bereichVon(a.punkte);
    a.punkte.forEach((p, i) => {
      const t = `${p.y <= (ab.y0 + ab.y1) / 2 ? "oben" : "unten"} ${p.x <= (ab.x0 + ab.x1) / 2 ? "links" : "rechts"}`;
      out.push({ key: `a${j}.${i}`, name: `${a.name}: ${t}`, p: { x: r1(p.x), y: r1(p.y) } });
    });
  });
  return out;
}

/** Schlüssel des wählbaren Punktes an dieser Stelle (auf 0,05 cm genau), sonst null. */
export function punktSchluessel(punkte: readonly FlaechenPunkt[], p: Pkt): string | null {
  return punkte.find((q) => Math.abs(q.p.x - p.x) < 0.05 && Math.abs(q.p.y - p.y) < 0.05)?.key ?? null;
}

/**
 * Vorgabe beim ersten Ausrichten: auf der Fläche die vier Ecken des umschließenden Rechtecks
 * (links oben, rechts oben, rechts unten, links unten), im Foto ein etwas eingerücktes Viereck.
 * Der Nutzer zieht dann die Marken im Foto auf die Ecken der Wand.
 */
export function standardPasspunkte(polygon: readonly Pkt[], breite: number, hoehe: number): Passpunkt[] {
  const b = bereichVon(polygon);
  const fl: Pkt[] = [
    { x: b.x0, y: b.y0 },
    { x: b.x1, y: b.y0 },
    { x: b.x1, y: b.y1 },
    { x: b.x0, y: b.y1 },
  ];
  const rx = breite * 0.15;
  const ry = hoehe * 0.15;
  const bi: Pkt[] = [
    { x: rx, y: ry },
    { x: breite - rx, y: ry },
    { x: breite - rx, y: hoehe - ry },
    { x: rx, y: hoehe - ry },
  ];
  return fl.map((p, i) => ({ flaeche: { x: r1(p.x), y: r1(p.y) }, bild: { x: Math.round(bi[i]!.x), y: Math.round(bi[i]!.y) } }));
}

/** Prüft die Passpunkte; null = in Ordnung, sonst ein Satz für den Nutzer. */
export function passpunkteFehler(pp: readonly Passpunkt[] | null): string | null {
  if (!pp) return "Noch nicht ausgerichtet.";
  const h = homographie(
    pp.map((p) => p.flaeche),
    pp.map((p) => p.bild),
  );
  return h.ok ? null : h.grund;
}

/** Daten eines neuen `foto`-Elements an einer Fläche. */
export function neuesFoto(
  f: FlaecheBezug,
  datei: { id: string; breite: number; hoehe: number; dateiname: string; aufgenommen_am: string | null },
): FotoData {
  const d: FotoData = {
    datei: datei.id,
    breite: datei.breite,
    hoehe: datei.hoehe,
    titel: datei.dateiname.replace(/\.[a-z0-9]{2,5}$/i, "").slice(0, 120),
    ziel: { art: "flaeche", geschossId: f.geschossId, raumKey: f.raumKey, flaecheKey: f.flaecheKey },
    passpunkte: null,
    sichtbar: true,
    deckkraft: STANDARD_DECKKRAFT,
  };
  if (datei.aufgenommen_am) d.aufgenommen_am = datei.aufgenommen_am;
  return d;
}

/** Passpunkte mit einem geänderten Punkt (Teil `bild` und/oder `flaeche`). */
export function passpunktMit(pp: readonly Passpunkt[], i: number, teil: Partial<Passpunkt>): Passpunkt[] {
  return pp.map((p, j) => (j === i ? { bild: teil.bild ?? p.bild, flaeche: teil.flaeche ?? p.flaeche } : p));
}

/** Bildpunkt auf das Foto begrenzen und auf ganze Pixel runden (halbe Pixel bringen nichts). */
export function imFoto(p: Pkt, breite: number, hoehe: number): Pkt {
  return { x: Math.round(Math.min(breite, Math.max(0, p.x)) * 2) / 2, y: Math.round(Math.min(hoehe, Math.max(0, p.y)) * 2) / 2 };
}

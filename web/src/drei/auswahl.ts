/**
 * Auswahl per Sehstrahl: Was liegt unter dem Zeiger? Ohne DOM.
 *
 * Flächen werden über den Schnitt des Sehstrahls mit ihren Dreiecken gefunden (genau wie sie
 * der Tiefenpuffer zeigt), Linien und Marken über ihren Abstand im Bild; sie zählen nur, wenn
 * keine deckende Fläche davor liegt. Stumme Teile sind für den Zeiger durchlässig, Flächen mit
 * `nurVonUnten` bei Blick von oben.
 */
import { strahlTreffer, verdeckt } from "./netz.ts";
import type { Netz } from "./netz.ts";
import { projiziere, sehstrahl } from "./projektion.ts";
import type { Sicht } from "./projektion.ts";
import type { V3 } from "./typen.ts";
import type { NetzFlaeche } from "./netz.ts";

/** Fläche zählt für den Zeiger bei dieser Blickrichtung. */
const fuerZeiger = (richtung: V3) => (f: NetzFlaeche): boolean => !f.stumm && !(f.f.nurVonUnten === true && richtung.z <= 0);

export interface Getroffen {
  art: "flaeche" | "linie" | "marke";
  /** undefined: Das getroffene Teil hat keine id (es verdeckt trotzdem, was dahinter liegt). */
  id: string | undefined;
  /** Abstand in Blickrichtung in cm. */
  tiefe: number;
}

const tiefeVon = (s: Sicht, p: V3): number => (p.x - s.auge.x) * s.vor.x + (p.y - s.auge.y) * s.vor.y + (p.z - s.auge.z) * s.vor.z;
const zwischen = (a: V3, b: V3, t: number): V3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

/**
 * Vorderstes getroffenes, nicht stummes Teil an der Bildstelle (x, y); `toleranz` = Fangbereich
 * in Pixeln um Linien und Marken. null = nichts getroffen.
 */
export function waehle(netz: Netz, s: Sicht, x: number, y: number, toleranz = 4): Getroffen | null {
  let best = null as Getroffen | null;
  const nimm = (g: Getroffen): void => {
    if (!best || g.tiefe < best.tiefe) best = g;
  };

  // Flächen: Der Sehstrahl hat in Blickrichtung die Länge 1, t ist also die Tiefe. Start an der Nahebene.
  const { richtung } = sehstrahl(s, { x, y });
  const start = { x: s.auge.x + richtung.x * s.nah, y: s.auge.y + richtung.y * s.nah, z: s.auge.z + richtung.z * s.nah };
  const fl = strahlTreffer(netz, start, richtung, fuerZeiger(richtung));
  if (fl) nimm({ art: "flaeche", id: fl.flaeche.id, tiefe: fl.t + s.nah });

  for (const st of netz.strecken) {
    if (st.stumm) continue;
    let a = st.a;
    let b = st.b;
    const za = tiefeVon(s, a);
    const zb = tiefeVon(s, b);
    if (za < s.nah && zb < s.nah) continue;
    if (za < s.nah) a = zwischen(a, b, (s.nah - za) / (zb - za));
    else if (zb < s.nah) b = zwischen(b, a, (s.nah - zb) / (za - zb));
    const pa = projiziere(s, a);
    const pb = projiziere(s, b);
    if (!pa || !pb) continue;
    const r = (st.l.breite_px ?? 1.5) / 2 + toleranz;
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const l2 = dx * dx + dy * dy;
    const tau = l2 > 0 ? Math.min(1, Math.max(0, ((x - pa.x) * dx + (y - pa.y) * dy) / l2)) : 0;
    if (Math.hypot(x - pa.x - dx * tau, y - pa.y - dy * tau) > r) continue;
    // Bildanteil tau → Anteil im Raum (perspektivisch richtig)
    const w = tau / pb.tiefe / ((1 - tau) / pa.tiefe + tau / pb.tiefe);
    const p = zwischen(a, b, w);
    const tiefe = tiefeVon(s, p) - 1;
    if (best && tiefe >= best.tiefe) continue;
    if (!verdeckt(netz, s.auge, p)) nimm({ art: "linie", id: st.id, tiefe });
  }

  for (const m of netz.marken) {
    if (m.stumm) continue;
    const p = projiziere(s, m.m.ort);
    if (!p) continue;
    if (Math.hypot(x - p.x, y - p.y) > (m.m.radius_px ?? 5) + toleranz) continue;
    const tiefe = p.tiefe - 2;
    if (best && tiefe >= best.tiefe) continue;
    if (!verdeckt(netz, s.auge, m.m.ort)) nimm({ art: "marke", id: m.id, tiefe });
  }
  return best;
}

/**
 * Vorderste nicht stumme Fläche an der Bildstelle mit dem getroffenen Punkt im Raum (cm).
 * Linien und Marken zählen hier nicht. null = keine Fläche getroffen.
 */
export function flaechenPunkt(netz: Netz, s: Sicht, x: number, y: number): { id: string | undefined; punkt: V3 } | null {
  const { richtung } = sehstrahl(s, { x, y });
  const start = { x: s.auge.x + richtung.x * s.nah, y: s.auge.y + richtung.y * s.nah, z: s.auge.z + richtung.z * s.nah };
  const fl = strahlTreffer(netz, start, richtung, fuerZeiger(richtung));
  if (!fl) return null;
  return { id: fl.flaeche.id, punkt: { x: start.x + richtung.x * fl.t, y: start.y + richtung.y * fl.t, z: start.z + richtung.z * fl.t } };
}

/** id des vordersten getroffenen, nicht stummen Teils; null bei Klick ins Leere oder auf ein Teil ohne id. */
export function wahlId(netz: Netz, s: Sicht, x: number, y: number, toleranz = 4): string | null {
  return waehle(netz, s, x, y, toleranz)?.id ?? null;
}

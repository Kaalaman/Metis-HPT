/**
 * Installation in einfachem 3D (Etappe 9): baut aus den Installationselementen eines
 * Geschosses eine Szene für den Renderer (web/src/drei). Nur Ansicht und Auswahl.
 * Rein und ohne DOM/Signale (mit node:test prüfbar). Der Grundriss als blasse Unterlage
 * kommt getrennt aus `grundrissSzene` und wird in mitte.tsx dazugelegt.
 *
 * WAS GEZEIGT WIRD (je sichtbarem Gewerk, in Gewerkfarbe)
 *  - Symbole als Marken auf ihrer Montagehöhe (`hoehe_cm`), mit Lot bei Höhe > 0.
 *    Ohne eingetragene Höhe: hohle Marke auf z = 0 (in der Legende „ohne Höhe“).
 *  - Leitungen als Linienzug auf der Höhe ihrer Stützpunkte (`hoehen_cm`; ohne Höhe auf
 *    z = 0), gestrichelt laut Katalog. Senkrechte Anschlüsse an Symbole (rechnen.ts,
 *    `leitungsAnschluesse`) als senkrechte Stücke am Leitungsende. `senkrecht_cm` als
 *    senkrechtes Stück am ersten Punkt, ab dessen Höhe.
 *  - Leitungen mit Leitungsmaß (Material, `querschnitt`) zusätzlich als Körper in echter
 *    Größe um die Achse, halb durchsichtig und stumm (gewählt wird über die Mittellinie, die
 *    sichtbar bleibt). An Knicken ohne Gehrung (drei/bau.ts, `strangStueck`).
 *  - Rohrpaar (FBH-Zuleitung, rechnen.ts `leitungsRohre`): Vorlauf und Rücklauf je als
 *    eigene Linie und eigener Körper, waagrecht um den halben Achsabstand versetzt; die
 *    Mitte dünn gestrichelt. Senkrechte Anschlüsse je Rohr an dessen Ende.
 *  - Heizkreise: Rand der Fläche gestrichelt, Rohrverlauf und Zuleitung (mit Abstand als
 *    Vorlauf und Rücklauf) als Linien knapp
 *    über dem Boden (`HEIZKREIS_Z_CM`), Anschluss als kleine Marke.
 *  - Ist `aktiv` gesetzt, sind die Elemente der anderen Gewerke blasser und nicht
 *    anklickbar – wie in 2D, wo nur die aktive Ebene bearbeitet wird.
 *  - ids = Element-ids; ausgewählte Symbole tragen ihren Namen als Text.
 */
import type { Flaeche3, Linie3, Marke3, Szene, V3 } from "../../drei/typen.ts";
import { strangQuerachse, strangStueck } from "../../drei/bau.ts";
import type { LeitungsQuerschnitt } from "../../../../shared/installation/mass.ts";
import type { Punkt } from "../../../../shared/installation/geo.ts";
import { artVon, GEWERKE } from "../../../../shared/installation/katalog.ts";
import { INST_HEIZKREIS, INST_LEITUNG, INST_PUNKT, type Gewerk, type InstElement, type InstLeitungData } from "../../../../shared/installation/model.ts";
import { heizkreisRechnen, heizkreisZuleitungen, hoehenListe, leitungsAnschluesse, leitungsRohre, type AnschlussSymbol } from "../../../../shared/installation/rechnen.ts";

/** Höhe des Rohrverlaufs der Heizkreise über dem Boden. Reine Darstellung, damit er nicht im Boden liegt. */
export const HEIZKREIS_Z_CM = 2;
/** Deckkraft der Linien nicht aktiver Gewerke. Reine Darstellung. */
export const NEBEN_DECKKRAFT = 0.45;
/** Deckkraft der Leitungskörper (aktive bzw. andere Gewerke). Reine Darstellung. */
export const KOERPER_DECKKRAFT = 0.5;
export const KOERPER_NEBEN_DECKKRAFT = 0.25;

export interface InstallationEingang {
  /** Elemente des Geschosses (alle Gewerke). */
  elemente: readonly InstElement[];
  /** Eingeblendete Gewerke (dieselben Haken wie in 2D). */
  sichtbar: Readonly<Record<Gewerk, boolean>>;
  /** Aktive Ebene; die anderen sind blasser und nicht anklickbar. Ohne Angabe sind alle gleichrangig. */
  aktiv?: Gewerk;
  /** Ausgewählte ids: diese Symbole bekommen ihren Namen als Text. */
  auswahl?: ReadonlySet<string>;
  /** Querschnitt einer Leitung aus dem Leitungsmaß ihres Materials; ohne Angabe nur Linien. */
  querschnitt?: (materialId: string | null | undefined, lage: InstLeitungData["lage"]) => LeitungsQuerschnitt | null;
}

export interface InstallationSzene extends Szene {
  /** Anzahl gezeigter Symbole ohne Montagehöhe (hohl, auf dem Boden). */
  symboleOhneHoehe: number;
  /** Anzahl gezeigter Symbole mit Montagehöhe. */
  symboleMitHoehe: number;
  /** Anzahl gezeigter Leitungen. */
  leitungen: number;
  /** Davon Leitungen ohne jede Höhe (liegen auf dem Boden). */
  leitungenOhneHoehe: number;
  /** Davon Leitungen ohne Leitungsmaß (nur als Linie). */
  leitungenOhneMass: number;
}

const zahl = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Szene der Installation bauen. Rein: gleiche Eingabe, gleiches Ergebnis. */
export function baueInstallationSzene(e: InstallationEingang): InstallationSzene {
  const linien: Linie3[] = [];
  const marken: Marke3[] = [];
  const flaechen: Flaeche3[] = [];
  let leitungenOhneMass = 0;
  let ohne = 0;
  let mit = 0;
  let leitungen = 0;
  let leitungenOhneHoehe = 0;
  const symbole: AnschlussSymbol[] = e.elemente.filter((x): x is Extract<InstElement, { type: typeof INST_PUNKT }> => x.type === INST_PUNKT);

  for (const el of e.elemente) {
    const gw = el.data.gewerk;
    if (!e.sichtbar[gw]) continue;
    const neben = e.aktiv !== undefined && gw !== e.aktiv;
    const farbe = `var(${GEWERKE[gw].farbe})`;
    const linie3 = (pts: V3[], mehr?: { breite_px?: number; gestrichelt?: boolean }): void => {
      if (pts.length < 2) return;
      const l: Linie3 = { id: el.id, punkte: pts, farbe, breite_px: mehr?.breite_px ?? 2.5 };
      if (mehr?.gestrichelt) l.gestrichelt = true;
      if (neben) {
        l.deckkraft = NEBEN_DECKKRAFT;
        l.stumm = true;
      }
      linien.push(l);
    };
    const linie = (punkte: readonly Punkt[], z: number, mehr?: { breite_px?: number; gestrichelt?: boolean; zu?: boolean }): void => {
      if (punkte.length < 2) return;
      const pts: V3[] = punkte.map((p) => ({ x: p.x, y: p.y, z }));
      if (mehr?.zu) pts.push({ ...pts[0]! });
      const l: Linie3 = { id: el.id, punkte: pts, farbe, breite_px: mehr?.breite_px ?? 2.5 };
      if (mehr?.gestrichelt) l.gestrichelt = true;
      if (neben) {
        l.deckkraft = NEBEN_DECKKRAFT;
        l.stumm = true;
      }
      linien.push(l);
    };
    const marke = (m: Marke3): void => {
      if (neben) m.stumm = true;
      marken.push(m);
    };

    if (el.type === INST_PUNKT) {
      const hoehe = zahl(el.data.hoehe_cm);
      const m: Marke3 = { id: el.id, ort: { x: el.data.x, y: el.data.y, z: hoehe ?? 0 }, farbe, radius_px: neben ? 4 : 5 };
      if (hoehe == null) {
        m.hohl = true;
        ohne++;
      } else {
        mit++;
        if (hoehe > 0) m.lot = true;
      }
      if (e.auswahl?.has(el.id)) m.text = el.data.name || artVon(el.data.art)?.name || "Symbol";
      marke(m);
    } else if (el.type === INST_LEITUNG) {
      leitungen++;
      const gestrichelt = artVon(el.data.art)?.gestrichelt === true;
      const hoehen = hoehenListe(el.data);
      if (hoehen.every((h) => h == null)) leitungenOhneHoehe++;
      const q = e.querschnitt?.(el.data.materialId, el.data.lage) ?? null;
      if (!q) leitungenOhneMass++;
      const stil = { id: el.id, fuellung: farbe, deckkraft: neben ? KOERPER_NEBEN_DECKKRAFT : KOERPER_DECKKRAFT, stumm: true };
      const anschluesse = leitungsAnschluesse(el.data, symbole);
      const rohre = leitungsRohre(el.data);
      // Bei einem Rohrpaar die Mitte dünn gestrichelt, die beiden Rohre als eigene Linien und Körper.
      if (rohre.length > 1) linie3(el.data.punkte.map((p, i) => ({ x: p.x, y: p.y, z: hoehen[i] ?? 0 })), { breite_px: 1, gestrichelt: true });
      for (const rohr of rohre) {
        const achse: V3[] = rohr.punkte.map((p, i) => ({ x: p.x, y: p.y, z: hoehen[i] ?? 0 }));
        linie3(achse, { gestrichelt });
        // Querachse des ersten bzw. letzten waagrechten Stücks, für senkrechte Stücke ohne eigene.
        let quer: V3 | undefined;
        let ersteQuer: V3 | undefined;
        const koerper = (a: V3, b: V3, vorgabe?: V3): void => {
          if (!q) return;
          const u = strangQuerachse(a, b);
          if (u) {
            quer = u;
            ersteQuer ??= u;
          }
          flaechen.push(...strangStueck(a, b, q, stil, u ?? vorgabe ?? quer));
        };
        for (let i = 1; i < achse.length; i++) koerper(achse[i - 1]!, achse[i]!);
        // Anschlüsse an Symbole werden an der Achse gesucht, senkrecht am Ende dieses Rohrs.
        for (const a of anschluesse) {
          const p = a.ende === "anfang" ? rohr.punkte[0] : rohr.punkte[rohr.punkte.length - 1];
          if (!p) continue;
          const von = { x: p.x, y: p.y, z: a.von_cm };
          const bis = { x: p.x, y: p.y, z: a.bis_cm };
          linie3([von, bis], { gestrichelt });
          koerper(von, bis);
        }
        const hoch = zahl(el.data.senkrecht_cm);
        const p = rohr.punkte[0];
        if (p && hoch != null && hoch > 0) {
          const z0 = hoehen[0] ?? 0;
          const von = { x: p.x, y: p.y, z: z0 };
          const bis = { x: p.x, y: p.y, z: z0 + hoch };
          linie3([von, bis], { gestrichelt });
          koerper(von, bis, ersteQuer);
        }
      }
    } else if (el.type === INST_HEIZKREIS) {
      const d = el.data;
      const z = HEIZKREIS_Z_CM;
      linie(d.flaeche, z, { breite_px: 1, gestrichelt: true, zu: true });
      const r = heizkreisRechnen({ ...d, zuleitung: d.zuleitung ?? [] });
      const teile = r.ok ? r.teile : [];
      for (const t of teile) linie(t, z, { breite_px: 1.5 });
      // Zuleitung wie in 2D: gezeichneter Weg (mit Abstand als Vorlauf und Rücklauf), sonst gerade vom Anschluss zum Anfang und vom Ende zurück.
      for (const zl of heizkreisZuleitungen({ ...d, zuleitung: d.zuleitung ?? [] }, teile)) linie(zl.punkte, z, { breite_px: 2 });
      if (d.anschluss) marke({ id: el.id, ort: { x: d.anschluss.x, y: d.anschluss.y, z }, farbe, radius_px: 3 });
    }
  }
  return { flaechen, linien, marken, symboleOhneHoehe: ohne, symboleMitHoehe: mit, leitungen, leitungenOhneHoehe, leitungenOhneMass };
}

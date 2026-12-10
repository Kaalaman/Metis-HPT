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
 *  - Heizkreise: Rand der Fläche gestrichelt, Rohrverlauf und Zuleitung als Linien knapp
 *    über dem Boden (`HEIZKREIS_Z_CM`), Anschluss als kleine Marke.
 *  - Ist `aktiv` gesetzt, sind die Elemente der anderen Gewerke blasser und nicht
 *    anklickbar – wie in 2D, wo nur die aktive Ebene bearbeitet wird.
 *  - ids = Element-ids; ausgewählte Symbole tragen ihren Namen als Text.
 */
import type { Linie3, Marke3, Szene, V3 } from "../../drei/typen.ts";
import type { Punkt } from "../../../../shared/installation/geo.ts";
import { artVon, GEWERKE } from "../../../../shared/installation/katalog.ts";
import { INST_HEIZKREIS, INST_LEITUNG, INST_PUNKT, type Gewerk, type InstElement } from "../../../../shared/installation/model.ts";
import { heizkreisRechnen, hoehenListe, leitungsAnschluesse, type AnschlussSymbol } from "../../../../shared/installation/rechnen.ts";

/** Höhe des Rohrverlaufs der Heizkreise über dem Boden. Reine Darstellung, damit er nicht im Boden liegt. */
export const HEIZKREIS_Z_CM = 2;
/** Deckkraft der Linien nicht aktiver Gewerke. Reine Darstellung. */
export const NEBEN_DECKKRAFT = 0.45;

export interface InstallationEingang {
  /** Elemente des Geschosses (alle Gewerke). */
  elemente: readonly InstElement[];
  /** Eingeblendete Gewerke (dieselben Haken wie in 2D). */
  sichtbar: Readonly<Record<Gewerk, boolean>>;
  /** Aktive Ebene; die anderen sind blasser und nicht anklickbar. Ohne Angabe sind alle gleichrangig. */
  aktiv?: Gewerk;
  /** Ausgewählte ids: diese Symbole bekommen ihren Namen als Text. */
  auswahl?: ReadonlySet<string>;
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
}

const zahl = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Szene der Installation bauen. Rein: gleiche Eingabe, gleiches Ergebnis. */
export function baueInstallationSzene(e: InstallationEingang): InstallationSzene {
  const linien: Linie3[] = [];
  const marken: Marke3[] = [];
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
      linie3(
        el.data.punkte.map((p, i) => ({ x: p.x, y: p.y, z: hoehen[i] ?? 0 })),
        { gestrichelt },
      );
      for (const a of leitungsAnschluesse(el.data, symbole)) {
        linie3([{ ...a.punkt, z: a.von_cm }, { ...a.punkt, z: a.bis_cm }], { gestrichelt });
      }
      const hoch = zahl(el.data.senkrecht_cm);
      const p = el.data.punkte[0];
      if (p && hoch != null && hoch > 0) {
        const z0 = hoehen[0] ?? 0;
        linie3([{ x: p.x, y: p.y, z: z0 }, { x: p.x, y: p.y, z: z0 + hoch }], { gestrichelt });
      }
    } else if (el.type === INST_HEIZKREIS) {
      const d = el.data;
      const z = HEIZKREIS_Z_CM;
      linie(d.flaeche, z, { breite_px: 1, gestrichelt: true, zu: true });
      const r = heizkreisRechnen({ ...d, zuleitung: d.zuleitung ?? [] });
      const teile = r.ok ? r.teile : [];
      for (const t of teile) linie(t, z, { breite_px: 1.5 });
      // Zuleitung wie in 2D: gezeichneter Weg, sonst gerade vom Anschluss zum Anfang und vom Ende zurück.
      if ((d.zuleitung ?? []).length >= 2) linie(d.zuleitung, z, { breite_px: 2 });
      else if (d.anschluss) {
        const anfang = teile[0]?.[0];
        const letztes = teile[teile.length - 1];
        const ende = letztes?.[letztes.length - 1];
        if (anfang) linie([d.anschluss, anfang], z, { breite_px: 2 });
        if (ende) linie([ende, d.anschluss], z, { breite_px: 2 });
      }
      if (d.anschluss) marke({ id: el.id, ort: { x: d.anschluss.x, y: d.anschluss.y, z }, farbe, radius_px: 3 });
    }
  }
  return { flaechen: [], linien, marken, symboleOhneHoehe: ohne, symboleMitHoehe: mit, leitungen, leitungenOhneHoehe };
}

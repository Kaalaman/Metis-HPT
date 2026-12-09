/**
 * Testhelfer (keine eigenen Tests): übersetzt die Parameter des Originals (planer.html) in die
 * Parameter des neuen Kerns. Heißt `*.test.ts`, weil er Typen des Referenz-Laders benutzt.
 */
import type { OrigParameter, OrigSystem } from "../referenz/lade.test.ts";
import { reihenrichtungAusDielen, type Pruefgrenzen, type SystemParameter } from "./parameter.ts";

/** Parameter des Originals in die Parameter des neuen Kerns übersetzen. */
export function ausOriginal(o: OrigParameter, sys: OrigSystem): { p: SystemParameter; grenzen: Pruefgrenzen } {
  return {
    p: {
      plattenlaenge_mm: +o.plateL,
      plattenbreite_mm: +o.plateW,
      kante: sys.butt ? "stumpf" : "nut-feder",
      mitLeisten: !sys.noStrips,
      leistenbreite_mm: +o.stripW,
      leistenlaenge_mm: +o.stripL,
      reihenrichtung: reihenrichtungAusDielen(o.dielen),
      beginnGegenueber: !!+o.flip,
      randabstand_mm: o.gap,
      randreihenGleich: !!o.symm,
      ersteReihe_mm: +o.firstRow,
      randreiheMindestbreite_mm: +o.minEdgeRow || 0,
      schmaleStreifenVermeiden: !!o.avoidNarrow,
      mindestStreifenbreite_mm: +(o.narrowMin ?? 0),
      plattenMindestlaenge_mm: +o.minPlate,
      plattenVersatz_mm: +o.offPlate,
      leistenWandabstand_mm: +o.stripWall || 0,
      leistenStossfuge_mm: +o.stripGap,
      leistenMindestlaenge_mm: +o.minStrip,
      leistenVersatz_mm: +o.offStrip,
      saegeschnitt_mm: +o.kerf,
      resteNutzen: !!o.reuse,
      optimieren: !!o.opt,
      leistenOptimieren: !!o.optStrip,
      randreihenAusResten: !!o.poolEdge,
      laengsrestNutzen: !!o.halves,
      verschnittzuschlag_prozent: +o.waste || 0,
    },
    grenzen: {
      quelle: sys.src,
      randabstand_mm: sys.gapR,
      leistenStossfuge_mm: sys.sgR,
      leistenWandabstandMin_mm: sys.stripWall,
      plattenVersatzMin_mm: sys.offPlate,
      plattenVersatzIstAnnahme: sys.src.startsWith("GUTEX"),
      leistenVersatzMin_mm: sys.offStrip,
      leistenJeM2: sys.rulePcs || null,
    },
  };
}

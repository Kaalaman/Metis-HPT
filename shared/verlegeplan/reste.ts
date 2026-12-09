/**
 * Reststück-Weiterverwendung, Stückliste und Schnittliste – zum EINFACHEN RASTER (layout.ts).
 * Die System-Verlegung (`./system/`) zählt ihr Stückgut selbst (system/stueckliste.ts).
 *
 * Verfahren (bewusst einfach und nachvollziehbar):
 *  - Jede ganze Platte ist eine Platte.
 *  - Die Zuschnitte werden nach Fläche ihres umschriebenen Rechtecks
 *    absteigend bearbeitet (größte zuerst; bei Gleichstand nach Reihe, Spalte).
 *  - Für jeden Zuschnitt wird das kleinste Reststück gesucht, in das sein
 *    umschriebenes Rechteck passt ("bestes passendes Reststück"). Gedreht
 *    (90°) wird nur mit `drehbar`. Passt keines, wird eine neue Platte
 *    angeschnitten.
 *  - Der Zuschnitt wird in eine Ecke gelegt. Übrig bleiben nach Abzug des
 *    Sägeschnitts zwei Rechtecke; von den beiden möglichen Aufteilungen wird
 *    die genommen, die das größere einzelne Reststück ergibt.
 *  - Reststücke, deren Länge oder Breite unter max(minRest_mm, 1 mm) liegt,
 *    sind Abfall und werden nicht weitergeführt.
 * Mit `restNutzen: false` zählt jeder Zuschnitt als eigene Platte.
 * Grenzen: Gerechnet wird nur mit umschriebenen Rechtecken (schräge Zuschnitte
 * verbrauchen ihr ganzes Rechteck); es ist keine Optimierung, sondern eine
 * Reihenfolge, die man auf der Baustelle nachvollziehen kann.
 */
import type { PlattenStueck } from "./layout.ts";
import type { VerlegeEinstellungen } from "./model.ts";

export type ResteEingang = Pick<
  PlattenStueck,
  "id" | "reihe" | "spalte" | "teil" | "ganz" | "laenge_mm" | "breite_mm" | "flaeche_cm2"
>;

export type ResteOptionen = Pick<VerlegeEinstellungen, "l_mm" | "b_mm" | "saegeschnitt_mm" | "restNutzen" | "drehbar"> & {
  minRest_mm?: number;
};

export interface Schnitt {
  /** Laufende Nummer in der Reihenfolge der Bearbeitung, ab 1. */
  nr: number;
  stueckId: string;
  reihe: number;
  spalte: number;
  teil: number;
  laenge_mm: number;
  breite_mm: number;
  /** "platte" = aus einer neuen Platte, "rest" = aus einem Reststück. */
  quelle: "platte" | "rest";
  /** Nummer der angeschnittenen Platte (ab 1), aus der der Zuschnitt (direkt oder über ein Reststück) stammt. */
  platteNr: number;
  /** Bei quelle "rest": Nummer des verwendeten Reststücks. */
  restNr: number | null;
  /** Im Reststück um 90° gedreht eingelegt. */
  gedreht: boolean;
}

export interface Reststueck {
  nr: number;
  platteNr: number;
  laenge_mm: number;
  breite_mm: number;
}

export interface ResteErgebnis {
  /** Benötigte Platten insgesamt = ganze + angeschnittene. */
  platten_stueck: number;
  ganze: number;
  /** Für Zuschnitte angeschnittene Platten. */
  angeschnitten: number;
  zuschnitte: number;
  /** Zuschnitte, die aus einem Reststück gewonnen wurden. */
  ausRest: number;
  /** Eingekaufte Fläche = Platten × Format. */
  plattenflaeche_m2: number;
  verlegt_m2: number;
  /** Eingekauft minus verlegt (enthält auch die übrigen Reststücke). */
  verschnitt_m2: number;
  /** Verschnitt bezogen auf die verlegte Fläche (entspricht einem Zuschlag). */
  verschnitt_prozent: number;
  /** Verschnitt bezogen auf die eingekaufte Fläche. */
  verschnittAnteil_prozent: number;
  schnittliste: Schnitt[];
  /** Übrige, noch verwendbare Reststücke. */
  reste: Reststueck[];
  reste_m2: number;
}

const rund = (x: number): number => Math.round(x * 1000) / 1000;
const TOL = 1e-6;

export function berechneReste(stuecke: readonly ResteEingang[], o: ResteOptionen): ResteErgebnis {
  const saege = Math.max(0, o.saegeschnitt_mm || 0);
  const minSeite = Math.max(o.minRest_mm || 0, 1);
  let ganze = 0;
  let verlegt_cm2 = 0;
  const zus: ResteEingang[] = [];
  for (const s of stuecke) {
    verlegt_cm2 += s.flaeche_cm2;
    if (s.ganz) ganze++;
    else zus.push(s);
  }
  zus.sort(
    (a, b) =>
      b.laenge_mm * b.breite_mm - a.laenge_mm * a.breite_mm ||
      a.reihe - b.reihe ||
      a.spalte - b.spalte ||
      a.teil - b.teil,
  );

  const reste: Reststueck[] = [];
  const schnittliste: Schnitt[] = [];
  let platteNr = 0;
  let restNr = 0;
  let ausRest = 0;

  const restAblegen = (pNr: number, W: number, H: number, L: number, B: number): void => {
    // Zuschnitt L×B liegt in der Ecke von W×H. Zwei Aufteilungen:
    //  A: rechts (W−L−s)×H und oben L×(H−B−s)
    //  B: rechts (W−L−s)×B und oben W×(H−B−s)
    const rw = W - L - saege;
    const oh = H - B - saege;
    const A: [number, number][] = [
      [rw, H],
      [L, oh],
    ];
    const Bv: [number, number][] = [
      [rw, B],
      [W, oh],
    ];
    const brauchbar = (t: [number, number]): boolean => t[0] >= minSeite - TOL && t[1] >= minSeite - TOL;
    const groesstes = (v: [number, number][]): number => Math.max(0, ...v.filter(brauchbar).map((t) => t[0] * t[1]));
    const wahl = groesstes(A) >= groesstes(Bv) ? A : Bv;
    for (const t of wahl) {
      if (brauchbar(t)) reste.push({ nr: ++restNr, platteNr: pNr, laenge_mm: rund(t[0]), breite_mm: rund(t[1]) });
    }
  };

  for (const z of zus) {
    const L = z.laenge_mm;
    const B = z.breite_mm;
    let gewaehlt = -1;
    let gedreht = false;
    if (o.restNutzen) {
      let besteFlaeche = Infinity;
      reste.forEach((r, i) => {
        const gerade = L <= r.laenge_mm + TOL && B <= r.breite_mm + TOL;
        const quer = o.drehbar && B <= r.laenge_mm + TOL && L <= r.breite_mm + TOL;
        if (!gerade && !quer) return;
        const f = r.laenge_mm * r.breite_mm;
        if (f < besteFlaeche - TOL) {
          besteFlaeche = f;
          gewaehlt = i;
          gedreht = !gerade;
        }
      });
    }
    if (gewaehlt >= 0) {
      const r = reste.splice(gewaehlt, 1)[0]!;
      ausRest++;
      schnittliste.push({
        nr: schnittliste.length + 1,
        stueckId: z.id,
        reihe: z.reihe,
        spalte: z.spalte,
        teil: z.teil,
        laenge_mm: L,
        breite_mm: B,
        quelle: "rest",
        platteNr: r.platteNr,
        restNr: r.nr,
        gedreht,
      });
      if (gedreht) restAblegen(r.platteNr, r.laenge_mm, r.breite_mm, B, L);
      else restAblegen(r.platteNr, r.laenge_mm, r.breite_mm, L, B);
    } else {
      platteNr++;
      schnittliste.push({
        nr: schnittliste.length + 1,
        stueckId: z.id,
        reihe: z.reihe,
        spalte: z.spalte,
        teil: z.teil,
        laenge_mm: L,
        breite_mm: B,
        quelle: "platte",
        platteNr,
        restNr: null,
        gedreht: false,
      });
      if (o.restNutzen) restAblegen(platteNr, o.l_mm, o.b_mm, L, B);
    }
  }

  const platten_stueck = ganze + platteNr;
  const plattenflaeche_m2 = (platten_stueck * o.l_mm * o.b_mm) / 1e6;
  const verlegt_m2 = verlegt_cm2 / 1e4;
  const verschnitt_m2 = Math.max(0, plattenflaeche_m2 - verlegt_m2);
  return {
    platten_stueck,
    ganze,
    angeschnitten: platteNr,
    zuschnitte: zus.length,
    ausRest,
    plattenflaeche_m2,
    verlegt_m2,
    verschnitt_m2,
    verschnitt_prozent: verlegt_m2 > 0 ? (verschnitt_m2 / verlegt_m2) * 100 : 0,
    verschnittAnteil_prozent: plattenflaeche_m2 > 0 ? (verschnitt_m2 / plattenflaeche_m2) * 100 : 0,
    schnittliste,
    reste,
    reste_m2: reste.reduce((s, r) => s + r.laenge_mm * r.breite_mm, 0) / 1e6,
  };
}

/** Bequem: Reste direkt aus Layout-Stücken und den Einstellungen des Verlegeplans. */
export function berechneResteAusLayout(stuecke: readonly ResteEingang[], e: VerlegeEinstellungen): ResteErgebnis {
  return berechneReste(stuecke, {
    l_mm: e.l_mm,
    b_mm: e.b_mm,
    saegeschnitt_mm: e.saegeschnitt_mm,
    restNutzen: e.restNutzen,
    drehbar: e.drehbar,
    minRest_mm: e.minRest_mm,
  });
}

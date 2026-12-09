/**
 * Zeichenreihenfolge für das Maler-Verfahren (hinten zuerst). Ohne DOM.
 *
 * Reines Sortieren nach Entfernung scheitert an großen Flächen (ein Boden liegt mit seinem
 * Schwerpunkt oft "vor" dem Schrank, der darauf steht). Deshalb zweistufig:
 *
 * 1. Grundordnung nach Entfernung des Schwerpunkts vom Auge.
 * 2. Für Paare, deren Bildrechtecke sich überlappen, wird geprüft, ob eines ganz auf einer
 *    Seite der Ebene des anderen liegt. Daraus folgt sicher, wer wen verdecken kann
 *    ("liegt A ganz auf der Augenseite der Ebene von B, kann B A nie verdecken").
 *    Diese Bedingungen werden beim Ausgeben eingehalten (Tiefensuche über die Grundordnung).
 *
 * Grenzen:
 * - Flächen, die sich durchdringen oder gegenseitig umgreifen (jede schneidet die Ebene der
 *   anderen), lassen sich ohne Zerschneiden nicht richtig ordnen: Dann gilt die Grundordnung,
 *   es kann zu falschen Überdeckungen kommen. Dasselbe gilt für Ringe aus drei und mehr
 *   Flächen, die sich reihum verdecken.
 * - Flächen in derselben Ebene, die sich überlappen, werden in der Reihenfolge der Szene
 *   gezeichnet (spätere liegen oben) – es sei denn, eine Kette sicherer Bedingungen verlangt das
 *   Gegenteil (z. B. liegt die Unterseite eines Schranks in der Bodenebene, der Schrank aber vor dem Boden).
 *   Ob sie sich überlappen, wird nur an den umschließenden Quadern geprüft.
 * - Linien und Marken haben keine Ebene: Sie werden nur gegen Flächen geprüft (mit beiden
 *   Endpunkten bzw. dem Ort); liegen sie in der Fläche, gelten sie als davor. Eine Linie, die
 *   eine Fläche durchstößt, wird nach Entfernung eingeordnet.
 * - Die Zahl der Paarprüfungen je Bild ist begrenzt (`grenze`); darüber hinaus gilt die Grundordnung.
 *   Erreicht wird die Grenze erst bei mehreren tausend Flächen, die sich im Bild stark überdecken
 *   (flacher Blick über eine große Szene).
 */
import type { V3 } from "./typen.ts";

export interface Sortierbar {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Entfernung vom Auge (cm). */
  tiefe: number;
  teil: {
    /** Weltpunkte x, y, z fortlaufend (bei Flächen die Außenkontur). */
    welt: ArrayLike<number>;
    /** true = Fläche mit Ebene n·p = d. */
    flaeche: boolean;
    nx: number;
    ny: number;
    nz: number;
    d: number;
    /** Nummer der Ebene; gleiche Nummer = dieselbe Ebene. */
    ebene: number;
    /** Laufende Nummer in der Szene. */
    nr: number;
    /** Umschließender Quader in der Welt: min x, y, z, max x, y, z. Fehlt er, gilt jede Überlappung als möglich. */
    rahmen?: ArrayLike<number> | null;
  };
}

/** Zähler des letzten Aufrufs von `ordne` (zum Messen und Prüfen). */
export const zaehler = { schritte: 0, pruefungen: 0, hart: 0, weich: 0, weichGeprueft: 0 };

/** Vorgabe für die Zahl der Ebenenprüfungen je Bild. Ein Haus mit 60 Wänden braucht etwa 9.000. */
export const PRUEF_GRENZE = 120_000;

const EPS_FLAECHE = 0.02;
const EPS_LINIE = 1;

/**
 * Lage von `q` zur Ebene der Fläche `p`, vom Auge aus gesehen:
 * +1 = q liegt ganz auf der Augenseite (davor), −1 = ganz dahinter, 0 = unklar.
 */
function lage(p: Sortierbar["teil"], q: Sortierbar["teil"], auge: V3): -1 | 0 | 1 {
  const nx = p.nx;
  const ny = p.ny;
  const nz = p.nz;
  const d = p.d;
  const sAuge = nx * auge.x + ny * auge.y + nz * auge.z - d;
  if (Math.abs(sAuge) < 1e-7) return 0;
  const v = sAuge > 0 ? 1 : -1;
  const eps = q.flaeche ? EPS_FLAECHE : EPS_LINIE;
  const w = q.welt;
  let vorn = true;
  let hinten = true;
  for (let i = 0, n = w.length - 2; i < n; i += 3) {
    const s = (nx * w[i]! + ny * w[i + 1]! + nz * w[i + 2]! - d) * v;
    if (s < -eps) vorn = false;
    else if (s > eps) hinten = false;
    if (!vorn && !hinten) return 0;
  }
  if (vorn && hinten) return q.flaeche ? 0 : 1;
  return vorn ? 1 : -1;
}

/**
 * Wer muss zuerst gezeichnet werden? −1 = a (a liegt hinter b), +1 = b, 0 = nicht entscheidbar.
 */
export function verdeckung(a: Sortierbar["teil"], b: Sortierbar["teil"], auge: V3): -1 | 0 | 1 {
  if (a.flaeche && b.flaeche && a.ebene === b.ebene) return a.nr < b.nr ? -1 : a.nr > b.nr ? 1 : 0;
  if (a.flaeche) {
    const l = lage(a, b, auge);
    if (l !== 0) return l === 1 ? -1 : 1;
  }
  if (b.flaeche) {
    const l = lage(b, a, auge);
    if (l !== 0) return l === 1 ? 1 : -1;
  }
  return 0;
}

/**
 * Teile in Zeichenreihenfolge bringen (hinten zuerst).
 * `g` = Größe der Bildfläche in Pixeln, `grenze` = höchste Zahl der Ebenenprüfungen je Bild.
 */
export function ordne<T extends Sortierbar>(teile: readonly T[], auge: V3, g: { b: number; h: number }, grenze = PRUEF_GRENZE): T[] {
  const n = teile.length;
  if (n < 2) return teile.slice();

  // 1. Kennwerte in zusammenhängenden Feldern statt in Objekten: Die Paarprüfung unten läuft
  //    zehntausendfach je Bild und soll nicht für jedes Paar durch Objekte springen.
  let m2 = 1;
  while (m2 < n) m2 *= 2;
  const schluessel = new Float64Array(n);
  const x0 = new Float32Array(n);
  const x1 = new Float32Array(n);
  const y0 = new Float32Array(n);
  const y1 = new Float32Array(n);
  const eb = new Int32Array(n); // Ebenennummer, −1 = keine Fläche
  const ebene = new Float64Array(n * 4); // nx, ny, nz, d
  const augenseite = new Int8Array(n); // Vorzeichen der Ebene zum Auge; 0 = keine Ebene oder Auge in der Ebene
  const punktAb = new Int32Array(n + 1);
  let punktZahl = 0;
  for (let i = 0; i < n; i++) punktZahl += teile[i]!.teil.welt.length;
  const punkte = new Float64Array(punktZahl);
  punktZahl = 0;
  for (let i = 0; i < n; i++) {
    const t = teile[i]!;
    const tt = t.teil;
    // Grundordnung: Entfernung und Nummer in eine Zahl gepackt, damit ohne Vergleichsfunktion
    // sortiert werden kann (deutlich schneller).
    const tiefe = Number.isFinite(t.tiefe) ? Math.min(Math.max(t.tiefe, 0), 1e8) : 0;
    schluessel[i] = Math.round(tiefe * 16) * m2 + (m2 - 1 - i);
    x0[i] = t.minX;
    x1[i] = t.maxX;
    y0[i] = t.minY;
    y1[i] = t.maxY;
    eb[i] = tt.flaeche ? tt.ebene : -1;
    if (tt.flaeche) {
      ebene[i * 4] = tt.nx;
      ebene[i * 4 + 1] = tt.ny;
      ebene[i * 4 + 2] = tt.nz;
      ebene[i * 4 + 3] = tt.d;
      const sAuge = tt.nx * auge.x + tt.ny * auge.y + tt.nz * auge.z - tt.d;
      augenseite[i] = Math.abs(sAuge) < 1e-7 ? 0 : sAuge > 0 ? 1 : -1;
    }
    const w = tt.welt;
    punktAb[i] = punktZahl;
    for (let k = 0; k < w.length; k++) punkte[punktZahl++] = w[k]!;
  }
  punktAb[n] = punktZahl;
  schluessel.sort();
  const reihe = new Int32Array(n); // fern → nah
  for (let r = 0; r < n; r++) reihe[r] = m2 - 1 - (schluessel[n - 1 - r]! % m2);

  /** Wie `lage`, aber auf den Feldern: Lage von q zur Ebene von p. */
  const lageNr = (p: number, q: number): number => {
    const v = augenseite[p]!;
    if (v === 0) return 0;
    const nx = ebene[p * 4]!;
    const ny = ebene[p * 4 + 1]!;
    const nz = ebene[p * 4 + 2]!;
    const d = ebene[p * 4 + 3]!;
    const qFlaeche = eb[q]! >= 0;
    const eps = qFlaeche ? EPS_FLAECHE : EPS_LINIE;
    let vorn = true;
    let hinten = true;
    for (let k = punktAb[q]!, ende = punktAb[q + 1]! - 2; k < ende; k += 3) {
      const s = (nx * punkte[k]! + ny * punkte[k + 1]! + nz * punkte[k + 2]! - d) * v;
      if (s < -eps) vorn = false;
      else if (s > eps) hinten = false;
      if (!vorn && !hinten) return 0;
    }
    if (vorn && hinten) return qFlaeche ? 0 : 1;
    return vorn ? 1 : -1;
  };

  // 2. Bildraster, damit nur Nachbarn im Bild verglichen werden
  const b = Math.max(g.b, 1);
  const h = Math.max(g.h, 1);
  let spalten = Math.min(48, Math.max(2, Math.round(b / 36)));
  let zeilen = Math.min(48, Math.max(2, Math.round(h / 36)));
  const zellen = new Int32Array(n * 4);
  let summe = 0;
  for (;;) {
    summe = 0;
    for (let i = 0; i < n; i++) {
      const zx0 = Math.min(spalten - 1, Math.max(0, Math.floor((x0[i]! / b) * spalten)));
      const zx1 = Math.min(spalten - 1, Math.max(0, Math.floor((x1[i]! / b) * spalten)));
      const zy0 = Math.min(zeilen - 1, Math.max(0, Math.floor((y0[i]! / h) * zeilen)));
      const zy1 = Math.min(zeilen - 1, Math.max(0, Math.floor((y1[i]! / h) * zeilen)));
      zellen[i * 4] = zx0;
      zellen[i * 4 + 1] = zx1;
      zellen[i * 4 + 2] = zy0;
      zellen[i * 4 + 3] = zy1;
      summe += (zx1 - zx0 + 1) * (zy1 - zy0 + 1);
    }
    if (summe <= Math.max(200_000, n * 8) || (spalten <= 2 && zeilen <= 2)) break;
    spalten = Math.max(2, spalten >> 1);
    zeilen = Math.max(2, zeilen >> 1);
  }
  const anfang = new Int32Array(spalten * zeilen + 1);
  for (let i = 0; i < n; i++) {
    for (let y = zellen[i * 4 + 2]!; y <= zellen[i * 4 + 3]!; y++) {
      for (let x = zellen[i * 4]!; x <= zellen[i * 4 + 1]!; x++) anfang[y * spalten + x + 1]!++;
    }
  }
  for (let z = 0; z < spalten * zeilen; z++) anfang[z + 1]! += anfang[z]!;
  const inhalt = new Int32Array(summe);
  const fuell = anfang.slice(0, spalten * zeilen);
  for (let i = 0; i < n; i++) {
    for (let y = zellen[i * 4 + 2]!; y <= zellen[i * 4 + 3]!; y++) {
      for (let x = zellen[i * 4]!; x <= zellen[i * 4 + 1]!; x++) inhalt[fuell[y * spalten + x]!++] = i;
    }
  }

  // 3. Bedingungen sammeln: Kante (zuerst → danach) heißt "zuerst muss vor danach gezeichnet werden".
  //    "Hart" = aus der Ebenenprüfung (geometrisch sicher); "weich" = gleiche Ebene, Reihenfolge der Szene.
  //    Als verkettete Listen in Feldern: kopf[i] → Kante → nächste Kante (−1 = Ende).
  const kopf = new Int32Array(n).fill(-1);
  let naechste = new Int32Array(Math.max(1024, n * 4));
  let wert = new Int32Array(naechste.length);
  let kanten = 0;
  const kante = (zuerst: number, danach: number) => {
    if (kanten === naechste.length) {
      const gn = new Int32Array(kanten * 2);
      gn.set(naechste);
      naechste = gn;
      const gw = new Int32Array(kanten * 2);
      gw.set(wert);
      wert = gw;
    }
    wert[kanten] = zuerst;
    naechste[kanten] = kopf[danach]!;
    kopf[danach] = kanten++;
  };
  const weich: number[] = []; // Paare (zuerst, danach) fortlaufend
  const gesehen = new Int32Array(n).fill(-1);
  let pruefungen = 0;
  let schritte = 0;
  let hart = 0;
  const schrittGrenze = grenze * 8;
  sammeln: for (let i = 0; i < n; i++) {
    const ax0 = x0[i]! + 0.5;
    const ax1 = x1[i]! - 0.5;
    const ay0 = y0[i]! + 0.5;
    const ay1 = y1[i]! - 0.5;
    const ae = eb[i]!;
    for (let y = zellen[i * 4 + 2]!; y <= zellen[i * 4 + 3]!; y++) {
      for (let x = zellen[i * 4]!; x <= zellen[i * 4 + 1]!; x++) {
        const z = y * spalten + x;
        for (let k = anfang[z]!, ende = anfang[z + 1]!; k < ende; k++) {
          const j = inhalt[k]!;
          if (j <= i || gesehen[j] === i) continue;
          gesehen[j] = i;
          if (++schritte > schrittGrenze) break sammeln;
          // Nur wenn sich die Bildrechtecke wirklich überlappen (Berührung zählt nicht).
          if (x0[j]! >= ax1 || x1[j]! <= ax0 || y0[j]! >= ay1 || y1[j]! <= ay0) continue;
          const ce = eb[j]!;
          if (ae < 0 && ce < 0) continue;
          if (ae === ce) {
            // Gleiche Ebene: nur von Belang, wenn sich die Flächen dort überlappen können.
            // Geprüft werden die umschließenden Quader; in Richtungen, in denen beide flach
            // sind (Ebene parallel zu einer Achse), trennt der Quader nichts.
            const at = teile[i]!.teil;
            const ct = teile[j]!.teil;
            const ra = at.rahmen;
            const rc = ct.rahmen;
            if (ra && rc) {
              let getrennt = false;
              for (let d = 0; d < 3 && !getrennt; d++) {
                const flach = ra[d + 3]! - ra[d]! < 0.02 && rc[d + 3]! - rc[d]! < 0.02;
                getrennt = !flach && (ra[d]! >= rc[d + 3]! - 0.01 || rc[d]! >= ra[d + 3]! - 0.01);
              }
              if (getrennt) continue;
            }
            if (at.nr < ct.nr) weich.push(i, j);
            else if (at.nr > ct.nr) weich.push(j, i);
            continue;
          }
          if (++pruefungen > grenze) break sammeln;
          // Wie `verdeckung`: erst die Ebene von i, dann die von j befragen.
          let l = ae >= 0 ? lageNr(i, j) : 0;
          if (l !== 0) {
            if (l === 1) kante(i, j);
            else kante(j, i);
          } else {
            l = ce >= 0 ? lageNr(j, i) : 0;
            if (l === 0) continue;
            if (l === 1) kante(j, i);
            else kante(i, j);
          }
          hart++;
        }
      }
    }
  }

  zaehler.weichGeprueft = 0;
  zaehler.schritte = schritte;
  zaehler.pruefungen = pruefungen;
  zaehler.weich = weich.length / 2;
  zaehler.hart = hart;

  // 4. Ausgeben: Grundordnung, aber jedes Teil erst nach allen, die davor kommen müssen.
  //    Kreise werden an der Stelle aufgebrochen, an der sie bemerkt werden.
  const folge = new Int32Array(n);
  const zustand = new Uint8Array(n); // 0 = offen, 1 = in Arbeit, 2 = ausgegeben
  const stapel: number[] = [];
  const stelle: number[] = [];
  const gibAus = () => {
    let m = 0;
    zustand.fill(0);
    for (let r = 0; r < n; r++) {
      const start = reihe[r]!;
      if (zustand[start] !== 0) continue;
      stapel.push(start);
      stelle.push(kopf[start]!);
      zustand[start] = 1;
      while (stapel.length) {
        const i = stapel[stapel.length - 1]!;
        let s = stelle[stelle.length - 1]!;
        let weiter = -1;
        while (s >= 0) {
          const j = wert[s]!;
          s = naechste[s]!;
          if (zustand[j] === 0) {
            weiter = j;
            break;
          }
        }
        stelle[stelle.length - 1] = s;
        if (weiter >= 0) {
          zustand[weiter] = 1;
          stapel.push(weiter);
          stelle.push(kopf[weiter]!);
        } else {
          zustand[i] = 2;
          folge[m++] = i;
          stapel.pop();
          stelle.pop();
        }
      }
    }
  };
  gibAus();

  // 5. Weiche Bedingungen (gleiche Ebene) nur übernehmen, wenn keine Kette harter Bedingungen
  //    das Gegenteil verlangt – sonst entstünden Kreise, die sichere Ordnungen zerreißen.
  if (weich.length) {
    const platz = new Int32Array(n);
    for (let m = 0; m < n; m++) platz[folge[m]!] = m;
    const marke = new Int32Array(n).fill(-1);
    let neu = 0;
    // Die Suche nach harten Ketten ist begrenzt; ist das Guthaben verbraucht, entfallen weiche Bedingungen.
    let guthaben = 60_000;
    for (let w = 0; w < weich.length; w += 2) {
      const zuerst = weich[w]!;
      const danach = weich[w + 1]!;
      let frei = true;
      if (platz[zuerst]! > platz[danach]!) {
        zaehler.weichGeprueft++;
        // Steht es schon andersherum: Gibt es eine harte Kette "danach … vor zuerst"?
        // Suche rückwärts von `zuerst`; nur Teile, die nicht vor `danach` stehen, kommen in Frage.
        const ab = platz[danach]!;
        const offen = [zuerst];
        marke[zuerst] = w;
        let besucht = 0;
        suche: while (offen.length) {
          const i = offen.pop()!;
          for (let e = kopf[i]!; e >= 0; e = naechste[e]!) {
            const j = wert[e]!;
            if (j === danach || ++besucht > 400 || --guthaben < 0) {
              frei = false;
              break suche;
            }
            if (marke[j] !== w && platz[j]! > ab) {
              marke[j] = w;
              offen.push(j);
            }
          }
        }
      }
      if (frei) {
        kante(zuerst, danach);
        neu++;
      }
    }
    if (neu) gibAus();
  }

  const aus: T[] = new Array(n);
  for (let m = 0; m < n; m++) aus[m] = teile[folge[m]!]!;
  return aus;
}

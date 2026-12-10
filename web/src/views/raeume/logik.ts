/**
 * Reine Hilfen der Räume-Ansicht (ohne DOM und ohne Signale, mit node:test prüfbar):
 * Anzeige leerer Werte, Daten zum Speichern (`flaeche`, `raum_daten`), neue Verlegepläne
 * aus dem Material, Rechteck-Aussparung, Deckenprofil, Stückliste, Abwicklung.
 */
import type { Material } from "../../../../shared/library.ts";
import type { AufmassData, AussparungData, AussparungMass, Deckenprofil, FlaecheData, FlaechenRand, HilfslinieData, LinienBezug, ProfilPunkt, RaumDatenData } from "../../../../shared/raum/model.ts";
import type { LattungEinstellungen } from "../../../../shared/verlegeplan/lattung.ts";
import type { PlattenStueck } from "../../../../shared/verlegeplan/layout.ts";
import { einstellungenMitFormat, vorschlagAusMaterial } from "../../../../shared/verlegeplan/model.ts";
import type { FlaecheInfo, RaumInfo, VerlegeplanGespeichert } from "../../modell/raumdaten.ts";

type Pkt = { x: number; y: number };

export const LEER = "–";

/** Zahl in deutscher Schreibweise; null, undefined und Ungültiges als "–" (nie als 0). */
export function z(n: number | null | undefined, nachkomma = 2, einheit = ""): string {
  if (n == null || !Number.isFinite(n)) return LEER;
  const t = n.toLocaleString("de-DE", { minimumFractionDigits: nachkomma, maximumFractionDigits: nachkomma });
  return einheit ? `${t} ${einheit}` : t;
}

// ---------------------------------------------------------------- Aufmaß

/**
 * Kennung des Umrisses im Editor der Flächenansicht. Der gemessene Umriss wird dort wie eine
 * Aussparung bearbeitet (gleicher Zeichenkern); gespeichert wird er in `FlaecheData.aufmass`.
 * Aussparungen haben zufällige ids, die nie so heißen.
 */
export const UMRISS = "umriss";
export const UMRISS_NAME = "Umriss (Aufmaß)";

/** Neues Aufmaß aus dem abgeleiteten Umriss: zunächst genau dieser, ohne Maße und Bedingungen; Kante j ↔ Raumkante j. */
export function neuesAufmass(abgeleitet: readonly Pkt[]): AufmassData {
  return {
    punkte: abgeleitet.map((p) => ({ x: p.x, y: p.y })),
    grundlage: abgeleitet.map((p) => ({ x: p.x, y: p.y })),
    kanten: abgeleitet.map((_, i) => i),
  };
}

/**
 * Zuordnung der Kanten zum Grundriss (`AufmassData.kanten`) nach einer Änderung der Ecken
 * nachführen. Eine Ecke mehr: Die geteilte Kante gehört mit beiden Stücken zu ihrer Raumkante.
 * Eine Ecke weniger: Die beiden Kanten an der Ecke werden eine, mit der Raumkante der vorderen.
 * Welche Ecke dazukam oder wegfiel, ergibt sich aus dem Vergleich der Punkte (die übrigen bleiben
 * beim Einfügen und Löschen, wo sie sind). Ohne bekannte Zuordnung: keine.
 */
export function kantenNach(alt: Pick<AufmassData, "punkte" | "grundlage" | "kanten">, neu: readonly Pkt[]): number[] | undefined {
  const n = alt.punkte.length;
  const k = Array.isArray(alt.kanten) && alt.kanten.length === n ? alt.kanten : n === alt.grundlage.length ? alt.punkte.map((_, i) => i) : null;
  if (!k) return undefined;
  if (neu.length === n) return [...k];
  const d = (p: Pkt, q: Pkt): number => Math.hypot(p.x - q.x, p.y - q.y);
  // Bestes i: ohne neu[i] (Einfügen) bzw. ohne alt[i] (Löschen) stimmen die übrigen Punkte am besten überein.
  const bestes = (lang: readonly Pkt[], kurz: readonly Pkt[]): number => {
    let best = 0;
    let fehler = Infinity;
    for (let i = 0; i < lang.length; i++) {
      let s = 0;
      for (let j = 0; j < kurz.length; j++) s += d(kurz[j]!, lang[j < i ? j : j + 1]!);
      if (s < fehler) {
        fehler = s;
        best = i;
      }
    }
    return best;
  };
  if (neu.length === n + 1) {
    const i = bestes(neu, alt.punkte);
    const aus = [...k];
    aus.splice(i, 0, k[(i - 1 + n) % n]!);
    return aus;
  }
  if (neu.length === n - 1) {
    const i = bestes(alt.punkte, neu);
    return k.filter((_, j) => j !== i);
  }
  return undefined;
}

/** Aufmaß als Form für den Zeichenkern. */
export function umrissAlsForm(a: AufmassData): AussparungData {
  const form: AussparungData = { id: UMRISS, name: UMRISS_NAME, punkte: a.punkte };
  if (a.masse?.length) form.masse = a.masse;
  if (a.bedingungen?.length) form.bedingungen = a.bedingungen;
  return form;
}

/** Bearbeitete Form zurück ins Aufmaß (Grundlage und Versatz bleiben). */
export function aufmassMitForm(alt: AufmassData, form: AussparungData): AufmassData {
  const aus: AufmassData = { ...alt, punkte: form.punkte };
  const kanten = kantenNach(alt, form.punkte);
  if (kanten) aus.kanten = kanten;
  else delete aus.kanten;
  if (form.masse?.length) aus.masse = form.masse;
  else delete aus.masse;
  if (form.bedingungen?.length) aus.bedingungen = form.bedingungen;
  else delete aus.bedingungen;
  return aus;
}

const rund4 = (v: number): number => Math.round(v * 1e4) / 1e4 + 0;

/**
 * Liegt eine Ecke des Aufmaßes links oder oberhalb von 0, wird die ganze Fläche verschoben, bis
 * wieder alle Koordinaten >= 0 sind: Aufmaß und Aussparungen des Nutzers, Abstände zum linken und
 * oberen Rand mit. `versatz` zählt die Verschiebung mit (shared/raum/model.ts, `AufmassData`).
 */
export function normiereAufmass(a: AufmassData, aussparungen: readonly AussparungData[]): { aufmass: AufmassData; aussparungen: AussparungData[] } {
  const sx = Math.max(0, -Math.min(...a.punkte.map((p) => p.x)));
  const sy = Math.max(0, -Math.min(...a.punkte.map((p) => p.y)));
  if (!(sx > 0) && !(sy > 0)) return { aufmass: a, aussparungen: [...aussparungen] };
  const schiebe = (p: Pkt): Pkt => ({ x: rund4(p.x + sx), y: rund4(p.y + sy) });
  const masse = (liste: AussparungMass[] | undefined): AussparungMass[] | undefined =>
    liste?.map((m) => (m.art !== "abstand" ? m : m.rand === "links" ? { ...m, wert_cm: m.wert_cm + sx } : m.rand === "oben" ? { ...m, wert_cm: m.wert_cm + sy } : m));
  const v = a.versatz ?? { x: 0, y: 0 };
  return {
    aufmass: { ...a, punkte: a.punkte.map(schiebe), versatz: { x: rund4(v.x + sx), y: rund4(v.y + sy) } },
    aussparungen: aussparungen.map((x) => {
      const neu: AussparungData = { ...x, punkte: x.punkte.map(schiebe) };
      const m = masse(x.masse);
      if (m) neu.masse = m;
      return neu;
    }),
  };
}

/** Startpunkte der Verlegepläne um (dx, dy) verschieben (die Fläche selbst wurde verschoben). */
export function verschobenePlanStarts(plaene: Record<string, unknown> | undefined, dx: number, dy: number): Record<string, unknown> | undefined {
  if (!plaene || typeof plaene !== "object") return plaene;
  const aus: Record<string, unknown> = {};
  for (const [k, plan] of Object.entries(plaene)) {
    const e = (plan as { einstellungen?: { start?: { x?: unknown; y?: unknown } } } | null)?.einstellungen;
    const s = e?.start;
    if (!s || typeof s.x !== "number" || typeof s.y !== "number") {
      aus[k] = plan;
      continue;
    }
    aus[k] = { ...(plan as object), einstellungen: { ...e, start: { x: rund4(s.x + dx), y: rund4(s.y + dy) } } };
  }
  return aus;
}

/** Die Änderung am Grundriss übernehmen: Grundlage = jetziger abgeleiteter Umriss (ohne Versatz); die Form bleibt. */
export function aufmassGrundlageNeu(a: AufmassData, grundriss: readonly Pkt[]): AufmassData {
  const v = a.versatz ?? { x: 0, y: 0 };
  return { ...a, grundlage: grundriss.map((p) => ({ x: rund4(p.x - v.x), y: rund4(p.y - v.y) })) };
}

// ---------------------------------------------------------------- Hilfslinien

/** Kennungen der Hilfslinien im Editor beginnen mit "hl:" (Aussparungen haben zufällige ids ohne Doppelpunkt). */
export const HL = "hl:";
export const istHilfslinie = (id: string | null | undefined): boolean => !!id && id.startsWith(HL);

/** Gültige Hilfslinien aus den Daten einer Fläche. */
export function hilfslinienAus(data: Pick<FlaecheData, "hilfslinien"> | null | undefined): HilfslinieData[] {
  const ok = (p: unknown): p is Pkt => typeof p === "object" && p !== null && Number.isFinite((p as Pkt).x) && Number.isFinite((p as Pkt).y);
  if (!Array.isArray(data?.hilfslinien)) return [];
  return data.hilfslinien
    .filter((l) => l && typeof l.id === "string" && ok(l.a) && ok(l.b))
    .map((l) => {
      const { anA, anB, ...rest } = l;
      const aus: HilfslinieData = { ...rest };
      if (bezugOk(anA)) aus.anA = anA;
      if (bezugOk(anB)) aus.anB = anB;
      return aus;
    });
}

function bezugOk(b: unknown): b is LinienBezug {
  return typeof b === "object" && b !== null && typeof (b as LinienBezug).form === "string" && Number.isInteger((b as LinienBezug).ecke) && (b as LinienBezug).ecke >= 0;
}

/**
 * Bezug aus der Kennung eines gefangenen Punkts (`fangKontextFlaeche`: "<form>:e<i>", der Umriss
 * heißt dort "rand"). Punkte der Kette, die gerade gezeichnet wird ("neu"), geben keinen Bezug.
 */
export function bezugAusFang(punktId: string | undefined): LinienBezug | null {
  if (!punktId) return null;
  const i = punktId.lastIndexOf(":e");
  if (i <= 0) return null;
  const form = punktId.slice(0, i);
  const ecke = Number(punktId.slice(i + 2));
  if (!Number.isInteger(ecke) || ecke < 0 || form === "neu") return null;
  return { form: form === "rand" ? UMRISS : form, ecke };
}

/**
 * Hilfslinien mit gebundenen Enden auf die jetzige Lage ihrer Ecken setzen (wie gemeinsame Punkte
 * im Grundriss). `umriss` ist der Umriss der Fläche, `formen` die Aussparungen. Ein Ende an einer
 * anderen Hilfslinie folgt deren Ende; Kreise und fehlende Ecken lassen die gespeicherte Lage.
 */
export function gebundeneLinien(linien: readonly HilfslinieData[], umriss: readonly Pkt[], formen: readonly { id: string; punkte: readonly Pkt[] }[]): HilfslinieData[] {
  const nachId = new Map(linien.map((l) => [l.id, l]));
  const lage = (l: HilfslinieData, ecke: number, tiefe: number): Pkt => {
    const eigen = ecke === 0 ? l.a : l.b;
    const bz = ecke === 0 ? l.anA : l.anB;
    if (!bz || tiefe > linien.length + 1) return eigen;
    let p: Pkt | undefined;
    if (bz.form === UMRISS) p = umriss[bz.ecke];
    else if (istHilfslinie(bz.form)) {
      const ziel = nachId.get(bz.form.slice(HL.length));
      if (ziel && ziel.id !== l.id && bz.ecke <= 1) p = lage(ziel, bz.ecke, tiefe + 1);
    } else p = formen.find((f) => f.id === bz.form)?.punkte[bz.ecke];
    return p ? { x: p.x, y: p.y } : eigen;
  };
  return linien.map((l) => (l.anA || l.anB ? { ...l, a: lage(l, 0, 0), b: lage(l, 1, 0) } : l));
}

/**
 * Hilfslinie mit neuen Enden: Ein Ende, das sich bewegt, verliert seinen Bezug; `neu` setzt ihn
 * (Ende neu eingerastet). Ein Bezug auf die Linie selbst wird nicht gesetzt.
 */
export function linieMitEnden(l: HilfslinieData, a: Pkt, b: Pkt, neu: { anA?: LinienBezug | null; anB?: LinienBezug | null } = {}): HilfslinieData {
  const gleich = (p: Pkt, q: Pkt): boolean => Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6;
  const { anA, anB, ...rest } = l;
  const aus: HilfslinieData = { ...rest, a, b };
  const eigen = (bz: LinienBezug | null | undefined): bz is LinienBezug => !!bz && bz.form !== HL + l.id;
  const wa = neu.anA !== undefined ? neu.anA : gleich(a, l.a) ? anA : null;
  const wb = neu.anB !== undefined ? neu.anB : gleich(b, l.b) ? anB : null;
  if (eigen(wa)) aus.anA = wa;
  if (eigen(wb)) aus.anB = wb;
  return aus;
}

/** Hilfslinie als Form für den Editor (zwei Ecken). */
export function linieAlsForm(l: HilfslinieData): AussparungData {
  return { id: HL + l.id, name: "Hilfslinie", punkte: [l.a, l.b] };
}

/** Hilfslinien um (dx, dy) verschieben (die Fläche wurde verschoben). */
export function verschobeneLinien(liste: readonly HilfslinieData[], dx: number, dy: number): HilfslinieData[] {
  return liste.map((l) => ({ ...l, a: { x: rund4(l.a.x + dx), y: rund4(l.a.y + dy) }, b: { x: rund4(l.b.x + dx), y: rund4(l.b.y + dy) } }));
}

/** Hilfslinie mit neuer Länge: b rückt auf der Linie, a bleibt. */
export function linieMitLaenge(l: HilfslinieData, laenge: number): HilfslinieData {
  const d = Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y);
  if (!(d > 1e-9) || !(laenge > 0)) return l;
  const s = laenge / d;
  // Das Ende rückt: Ein Bezug würde es zurückholen, er entfällt.
  const { anB: _anB, ...rest } = l;
  return { ...rest, b: { x: rund4(l.a.x + (l.b.x - l.a.x) * s), y: rund4(l.a.y + (l.b.y - l.a.y) * s) } };
}

/** Wirksames Aufmaß einer Fläche (bei Wänden auf die jetzige Länge gestreckt) oder ein neues aus dem jetzigen Umriss. */
export function aufmassBasis(f: Pick<FlaecheInfo, "detail" | "polygon">): AufmassData {
  return f.detail.aufmass?.daten ?? neuesAufmass(f.polygon);
}

/** Unterkante eines Wandumrisses: Index der linken und rechten unteren Ecke. */
function wandEcken(p: readonly Pkt[]): { links: number; rechts: number; y: number } | null {
  if (p.length < 3) return null;
  const y = Math.max(...p.map((q) => q.y));
  let links = -1;
  let rechts = -1;
  p.forEach((q, i) => {
    if (q.y < y - 0.5) return;
    if (links < 0 || q.x < p[links]!.x) links = i;
    if (rechts < 0 || q.x > p[rechts]!.x) rechts = i;
  });
  return links >= 0 && rechts >= 0 && links !== rechts ? { links, rechts, y } : null;
}

/** Index der oberen Ecke an einer unteren Ecke: der höher liegende ihrer beiden Nachbarn. */
function obenAn(p: readonly Pkt[], i: number): number | null {
  const n = p.length;
  const a = (i - 1 + n) % n;
  const b = (i + 1) % n;
  const best = p[a]!.y <= p[b]!.y ? a : b;
  return p[best]!.y < p[i]!.y - 0.5 ? best : null;
}

/** Höhe über dem Boden an der linken und rechten Ecke der Unterkante (null, wenn dort keine Seite hochgeht). */
function eckHoehen(p: readonly Pkt[]): { links: number | null; rechts: number | null; xLinks: number; xRechts: number } | null {
  const e = wandEcken(p);
  if (!e) return null;
  const h = (i: number): number | null => {
    const o = obenAn(p, i);
    return o == null ? null : p[i]!.y - p[o]!.y;
  };
  return { links: h(e.links), rechts: h(e.rechts), xLinks: p[e.links]!.x, xRechts: p[e.rechts]!.x };
}

const GLEICH_CM = 0.05;
const ECKE_CM = 1;
const gleichePunkte = (a: Pkt, b: Pkt): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= ECKE_CM;

/** Änderung des Aufmaßes einer weiteren Fläche, die eine Wandänderung nach sich zieht. */
export interface FolgeAenderung {
  f: FlaecheInfo;
  aufmass: AufmassData;
}

/**
 * Folgen einer Änderung am Aufmaß einer Wand (Mitziehen in beide Richtungen):
 *  - Wird die Unterkante links oder rechts länger oder kürzer, wandert die Bodenecke an diesem Ende
 *    entlang der Wand mit (Boden-Aufmaß, bei Bedarf neu angelegt). Das Wand-Aufmaß wird auf die neue
 *    Kante umgestellt (x ab der verschobenen Ecke, `grundlage` auf die neue Länge), damit es beim
 *    Rechnen nicht noch einmal gestreckt wird.
 *  - Ändert sich die Höhe an einer Ecke der Unterkante, bekommt die Nachbarwand an derselben
 *    Raumecke dieselbe Höhe (ihre obere Ecke dort rückt hoch oder runter).
 * Die Decke zieht nicht mit. Ohne Änderung an Länge und Eckhöhen: keine Folgen.
 */
export function wandFolgen(raum: Pick<RaumInfo, "flaechen">, wand: FlaecheInfo, alt: AufmassData, neu: AufmassData): { wand: AufmassData; weitere: FolgeAenderung[] } {
  const d = wand.detail;
  const weitere: FolgeAenderung[] = [];
  if (d.art !== "wand") return { wand: neu, weitere };
  // Eine verschobene untere Ecke nimmt ihre obere Ecke mit (die Raumecke bleibt senkrecht), wenn
  // diese nicht selbst bewegt wurde.
  const eA = wandEcken(alt.punkte);
  const eN = wandEcken(neu.punkte);
  if (eA && eN && alt.punkte.length === neu.punkte.length) {
    const punkte = neu.punkte.map((p) => ({ ...p }));
    for (const [ia, inn] of [
      [eA.links, eN.links],
      [eA.rechts, eN.rechts],
    ] as const) {
      if (ia !== inn) continue;
      const dx = neu.punkte[inn]!.x - alt.punkte[ia]!.x;
      const o = obenAn(alt.punkte, ia);
      if (o == null || Math.abs(dx) <= GLEICH_CM) continue;
      if (gleichePunkte(alt.punkte[o]!, neu.punkte[o]!) && Math.hypot(alt.punkte[o]!.x - neu.punkte[o]!.x, alt.punkte[o]!.y - neu.punkte[o]!.y) < 1e-6) {
        punkte[o] = { x: rund4(punkte[o]!.x + dx), y: punkte[o]!.y };
      }
    }
    neu = { ...neu, punkte };
  }
  const vorher = eckHoehen(alt.punkte);
  const nachher = eckHoehen(neu.punkte);
  if (!vorher || !nachher) return { wand: neu, weitere };
  // Raumecken am linken (x klein) und rechten Ende der Wand.
  const eckeLinks = d.xVonKantenEnde ? d.kanteBis : d.kanteVon;
  const eckeRechts = d.xVonKantenEnde ? d.kanteVon : d.kanteBis;
  const l = Math.hypot(d.kanteBis.x - d.kanteVon.x, d.kanteBis.y - d.kanteVon.y);
  let wandNeu = neu;

  // ---- Länge: Bodenecken
  const dl = nachher.xLinks - vorher.xLinks;
  const dr = nachher.xRechts - vorher.xRechts;
  const boden = raum.flaechen.find((x) => x.detail.art === "boden");
  if (boden && boden.detail.art === "boden" && l > 1e-6 && (Math.abs(dl) > GLEICH_CM || Math.abs(dr) > GLEICH_CM)) {
    // Richtung wachsender x der Wand im Grundriss.
    const u = { x: (eckeRechts.x - eckeLinks.x) / l, y: (eckeRechts.y - eckeLinks.y) / l };
    const abb = boden.detail.abbildung;
    const zuFlaeche = (p: Pkt): Pkt => ({ x: abb.xx * p.x + abb.xy * p.y + abb.dx, y: abb.yx * p.x + abb.yy * p.y + abb.dy });
    const basis = aufmassBasis(boden);
    const punkte = basis.punkte.map((p) => ({ ...p }));
    const schiebe = (ecke: Pkt, um: number): void => {
      if (Math.abs(um) <= GLEICH_CM) return;
      const ziel = zuFlaeche(ecke);
      let best = -1;
      let dist = 2;
      punkte.forEach((p, i) => {
        const a = Math.hypot(p.x - ziel.x, p.y - ziel.y);
        if (a < dist) {
          dist = a;
          best = i;
        }
      });
      if (best < 0) return;
      const ux = abb.xx * u.x + abb.xy * u.y;
      const uy = abb.yx * u.x + abb.yy * u.y;
      punkte[best] = { x: rund4(punkte[best]!.x + ux * um), y: rund4(punkte[best]!.y + uy * um) };
    };
    schiebe(eckeLinks, dl);
    schiebe(eckeRechts, dr);
    weitere.push({ f: boden, aufmass: { ...basis, punkte } });
    // Wand: neue Kante beginnt an der verschobenen linken Ecke; grundlage auf die neue Länge.
    const lNeu = l - dl + dr;
    const g = wandEcken(neu.grundlage);
    const lG = g ? neu.grundlage[g.rechts]!.x - neu.grundlage[g.links]!.x : 0;
    const s = lG > 1e-6 ? lNeu / lG : 1;
    wandNeu = {
      ...neu,
      punkte: neu.punkte.map((p) => ({ x: rund4(p.x - dl), y: p.y })),
      grundlage: neu.grundlage.map((p) => ({ x: rund4(p.x * s), y: p.y })),
    };
  }

  // ---- Eckhöhen: Nachbarwände
  const hoehe = (ecke: Pkt, hAlt: number | null, hNeu: number | null): void => {
    if (hAlt == null || hNeu == null || Math.abs(hNeu - hAlt) <= GLEICH_CM) return;
    for (const nb of raum.flaechen) {
      const nd = nb.detail;
      if (nd.art !== "wand" || nb.id === wand.id) continue;
      const amAnfang = gleichePunkte(nd.kanteVon, ecke);
      if (!amAnfang && !gleichePunkte(nd.kanteBis, ecke)) continue;
      // Liegt die Raumecke am linken Ende der Nachbarwand?
      const links = amAnfang !== nd.xVonKantenEnde;
      const basis = weitere.find((w) => w.f.id === nb.id)?.aufmass ?? aufmassBasis(nb);
      const e = wandEcken(basis.punkte);
      if (!e) continue;
      const unten = links ? e.links : e.rechts;
      const oben = obenAn(basis.punkte, unten);
      if (oben == null) continue;
      const punkte = basis.punkte.map((p, i) => (i === oben ? { x: p.x, y: rund4(basis.punkte[unten]!.y - hNeu) } : { ...p }));
      const i = weitere.findIndex((w) => w.f.id === nb.id);
      const aenderung = { f: nb, aufmass: { ...basis, punkte } };
      if (i >= 0) weitere[i] = aenderung;
      else weitere.push(aenderung);
    }
  };
  hoehe(eckeLinks, vorher.links, nachher.links);
  hoehe(eckeRechts, vorher.rechts, nachher.rechts);
  return { wand: wandNeu, weitere };
}

/** Paare nicht benachbarter Ecken (mögliche Diagonalen) eines Vielecks mit n Ecken. */
export function diagonalPaare(n: number): [number, number][] {
  const aus: [number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if (!(i === 0 && j === n - 1)) aus.push([i, j]);
  return aus;
}

// ---------------------------------------------------------------- Speichern

/** Daten des `flaeche`-Elements einer Fläche mit einer Änderung; Vorhandenes bleibt erhalten. */
export function flaecheDatenMit(f: FlaecheInfo, teil: Partial<Pick<FlaecheData, "aufbauId" | "aussparungen" | "verlegeplaene" | "aufmass" | "hilfslinien">>): FlaecheData {
  const alt = f.element?.data;
  const data: FlaecheData = {
    ...alt,
    geschossId: f.geschossId,
    raumKey: f.raumKey,
    flaecheKey: f.flaecheKey,
    aufbauId: alt?.aufbauId ?? null,
    aussparungen: Array.isArray(alt?.aussparungen) ? alt.aussparungen : [],
    ...teil,
  };
  return data;
}

/** Daten eines `flaeche`-Elements ohne die Marke "neu, bitte prüfen"; alles andere bleibt. */
export function flaecheDatenOhnePruefmarke(data: FlaecheData): FlaecheData {
  const { neuPruefen: _weg, ...rest } = data;
  return rest;
}

/** Was an einem verwaisten Raum hängt, als kurzer Text ("Höhe/Decke, 3 Flächen (2 mit Aufbau), 1 Verlegeplan"). */
export function verwaistText(v: { hatRaumDaten: boolean; flaechen: number; mitAufbau: number; plaene: number }): string {
  const teile: string[] = [];
  if (v.hatRaumDaten) teile.push("Höhe/Decke");
  if (v.flaechen > 0) teile.push(`${v.flaechen} ${v.flaechen === 1 ? "Fläche" : "Flächen"}${v.mitAufbau > 0 ? ` (${v.mitAufbau} mit Aufbau)` : ""}`);
  if (v.plaene > 0) teile.push(`${v.plaene} ${v.plaene === 1 ? "Verlegeplan" : "Verlegepläne"}`);
  return teile.length > 0 ? teile.join(", ") : "nur der Name";
}

/** Daten des `raum_daten`-Elements eines Raums mit einer Änderung. */
export function raumDatenMit(r: RaumInfo, teil: Partial<Pick<RaumDatenData, "deckenprofil" | "hoehe_cm">>): RaumDatenData {
  const alt = r.daten?.data;
  return {
    ...alt,
    geschossId: r.geschossId,
    raumKey: r.raumKey,
    deckenprofil: alt?.deckenprofil ?? null,
    hoehe_cm: alt?.hoehe_cm ?? null,
    ...teil,
  };
}

/** Verlegepläne einer Fläche mit einem gesetzten (oder mit null entfernten) Plan. */
export function verlegeplaeneMit(f: FlaecheInfo, schichtIndex: number, plan: VerlegeplanGespeichert | null): Record<string, unknown> {
  const neu: Record<string, unknown> = { ...(f.element?.data.verlegeplaene ?? {}) };
  if (plan) neu[String(schichtIndex)] = plan;
  else delete neu[String(schichtIndex)];
  return neu;
}

// ---------------------------------------------------------------- Neue Verlegepläne

export interface NeuerPlan {
  plan: VerlegeplanGespeichert;
  /** Was nicht aus dem Material kam (Klartext für die Anzeige). */
  hinweise: string[];
}

/**
 * Neuer Plattenplan. Neue Pläne beginnen im Verfahren "system" (Reihen mit Versatz, Reste,
 * Leisten) ohne Voreinstellung und ohne eigene Werte: Die Werte kommen aus der Verlegeregel bzw.
 * dem Format des Materials, was fehlt, bleibt leer und wird im Plan gemeldet.
 * Die Einstellungen des einfachen Rasters werden wie bisher mit angelegt (zum Umschalten):
 * Hat das Material ein Format, gilt es dort als Vorschlag; sonst eigene Eingabe mit leerem Format.
 * Die Hinweise zu diesen Raster-Einstellungen ("Keine Fugenbreite hinterlegt …") gehören NICHT zum
 * neuen Plan – er benutzt das Raster nicht. Sie erscheinen erst beim Umschalten auf das einfache
 * Raster (`rasterHinweise`); was dem System-Plan fehlt, meldet der Plan selbst (Hinweise zu den Vorgaben).
 */
export function neuerPlattenPlan(m: Material): NeuerPlan {
  const v = vorschlagAusMaterial(m);
  const system = { verfahren: "system" as const, system: { voreinstellung: null, eigene: {} } };
  const plan: VerlegeplanGespeichert =
    v.status === "ok"
      ? { art: "platten", materialId: m.id, formatQuelle: "vorschlag", einstellungen: v.einstellungen, ...system }
      : { art: "platten", materialId: m.id, formatQuelle: "eigen", einstellungen: einstellungenMitFormat(0, 0), ...system };
  return { plan, hinweise: rasterHinweise(plan, m) };
}

/**
 * Hinweise zu den neutral vorbelegten Werten des einfachen Rasters ("Keine Fugenbreite hinterlegt –
 * 0 mm vorbelegt", "Kein Verband hinterlegt – Kreuzfuge vorbelegt", "Format fehlt …").
 * Nur für Plattenpläne, die das einfache Raster tatsächlich benutzen (Verfahren "raster" oder – bei
 * älteren Plänen – ohne Angabe); im Verfahren "system" leer. Ein Hinweis entfällt, sobald der Wert
 * im Plan nicht mehr der neutralen Vorbelegung entspricht (der Nutzer hat ihn selbst gesetzt).
 */
export function rasterHinweise(plan: VerlegeplanGespeichert | null | undefined, m: Material | undefined): string[] {
  if (!plan || plan.art !== "platten" || plan.verfahren === "system" || !m) return [];
  const v = vorschlagAusMaterial(m);
  const e = plan.einstellungen;
  if (v.status !== "ok") return plan.formatQuelle === "vorschlag" || !(e.l_mm > 0) || !(e.b_mm > 0) ? [v.grund] : [];
  const aus: string[] = [];
  // Die Texte kommen aus `vorschlagAusMaterial` (dort je fehlendem Wert einer).
  if (m.verarbeitung?.fuge_mm == null && e.fuge_mm === 0) aus.push(...v.hinweise.filter((h) => h.includes("Fugenbreite")));
  if (m.verarbeitung?.verband == null && e.verband === "kreuz") aus.push(...v.hinweise.filter((h) => h.includes("Verband")));
  return aus;
}

/** Neuer Lattungsplan; der Achsabstand kommt nur aus dem Material, wenn er dort hinterlegt ist. */
export function neuerLattungPlan(m: Material): NeuerPlan {
  const a = m.verarbeitung?.achsabstand_mm;
  const hat = typeof a === "number" && Number.isFinite(a) && a > 0;
  const einstellungen: LattungEinstellungen = {
    achsabstand_mm: hat ? a : 0,
    winkel_grad: 0,
    start: { x: 0, y: 0 },
    versatz_mm: 0,
    randabstand_mm: 0,
    lieferlaenge_mm: null,
    stossen: false,
    saegeschnitt_mm: 0,
  };
  return {
    plan: { art: "lattung", materialId: m.id, achsQuelle: hat ? "vorschlag" : "eigen", einstellungen },
    hinweise: hat ? [] : ["Kein Achsabstand hinterlegt – bitte eingeben"],
  };
}

/** Hat das Material ein vollständiges Plattenformat (Länge und Breite)? */
export function hatFormat(m: Material | undefined): boolean {
  return !!m && vorschlagAusMaterial(m).status === "ok";
}

// ---------------------------------------------------------------- Aussparung

export interface RechteckEingabe {
  name: string;
  /** Abstand vom linken Rand der Fläche. */
  links_cm: number;
  /** Boden/Decke: Abstand vom oberen Rand. Wand: Unterkante über dem Boden. */
  lage_cm: number;
  breite_cm: number;
  hoehe_cm: number;
}

/**
 * Rechteckige Nutzer-Aussparung in Flächenkoordinaten. Bei Wänden zählt `lage_cm` vom Boden
 * nach oben (der Boden liegt in der Wandansicht unten bei y = bodenY), sonst vom oberen Rand.
 * null bei Breite oder Höhe ≤ 0.
 */
export function rechteckAussparung(f: Pick<FlaecheInfo, "detail">, e: RechteckEingabe, id: string): AussparungData | null {
  if (!(e.breite_cm > 0) || !(e.hoehe_cm > 0)) return null;
  const x0 = e.links_cm;
  const y0 = f.detail.art === "wand" ? f.detail.bodenY_cm - e.lage_cm - e.hoehe_cm : e.lage_cm;
  return {
    id,
    name: e.name.trim() || "Aussparung",
    punkte: [
      { x: x0, y: y0 },
      { x: x0 + e.breite_cm, y: y0 },
      { x: x0 + e.breite_cm, y: y0 + e.hoehe_cm },
      { x: x0, y: y0 + e.hoehe_cm },
    ],
  };
}

// ---------------------------------------------------------------- Deckenprofil

/** Größter Abstand der Raumecken von der Geraden durch a und b (Raumtiefe quer zur Bezugslinie). */
export function tiefeQuerZu(polygon: readonly Pkt[], a: Pkt, b: Pkt): number {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(l > 1e-9)) return 0;
  let max = 0;
  for (const p of polygon) max = Math.max(max, Math.abs(((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / l));
  return Math.round(max * 1000) / 1000;
}

/** Index der Raumkante, auf der die Bezugslinie des Profils liegt; -1, wenn keine passt. */
export function bezugsKante(r: Pick<RaumInfo, "kanten">, profil: Deckenprofil | null): number {
  if (!profil) return -1;
  const nah = (p: Pkt, q: Pkt): boolean => Math.hypot(p.x - q.x, p.y - q.y) < 0.5;
  return r.kanten.findIndex((k) => (nah(k.a, profil.bezug.a) && nah(k.b, profil.bezug.b)) || (nah(k.a, profil.bezug.b) && nah(k.b, profil.bezug.a)));
}

/**
 * Dachschräge über zwei Wandhöhen: Bezugslinie = Raumkante `kante`, gegenüber im Abstand der
 * Raumtiefe quer dazu. Beide Höhen gibt der Nutzer vor.
 */
export function profilZweiHoehen(r: Pick<RaumInfo, "kanten" | "polygon">, kante: number, hoeheBezug_cm: number, hoeheGegenueber_cm: number): Deckenprofil | null {
  const k = r.kanten[kante];
  if (!k) return null;
  const tiefe = tiefeQuerZu(r.polygon, k.a, k.b);
  if (!(tiefe > 0)) return null;
  return {
    bezug: { a: { ...k.a }, b: { ...k.b } },
    punkte: [
      { abstand_cm: 0, hoehe_cm: hoeheBezug_cm },
      { abstand_cm: tiefe, hoehe_cm: hoeheGegenueber_cm },
    ],
  };
}

/**
 * Bezugslinie auf eine andere Raumkante legen. Bei zwei Profilpunkten rückt der zweite auf die
 * neue Raumtiefe; bei mehr Punkten bleiben die Abstände, wie sie sind.
 */
export function profilMitBezug(r: Pick<RaumInfo, "kanten" | "polygon">, profil: Deckenprofil, kante: number): Deckenprofil | null {
  const k = r.kanten[kante];
  if (!k) return null;
  let punkte = profil.punkte.map((p) => ({ ...p }));
  if (punkte.length === 2) {
    const tiefe = tiefeQuerZu(r.polygon, k.a, k.b);
    if (tiefe > 0) punkte = [{ ...punkte[0]!, abstand_cm: 0 }, { ...punkte[1]!, abstand_cm: tiefe }];
  }
  return { bezug: { a: { ...k.a }, b: { ...k.b } }, punkte };
}

/** Knickpunkt in die Mitte des längsten Profilstücks einfügen (Höhe dort wie bisher, also ohne Formänderung). */
export function profilMitKnick(profil: Deckenprofil): Deckenprofil {
  const p = profil.punkte;
  let bei = 0;
  let max = -1;
  for (let i = 0; i + 1 < p.length; i++) {
    const d = p[i + 1]!.abstand_cm - p[i]!.abstand_cm;
    if (d > max) {
      max = d;
      bei = i;
    }
  }
  const a = p[bei];
  const b = p[bei + 1];
  if (!a || !b) return profil;
  const neu: ProfilPunkt = { abstand_cm: (a.abstand_cm + b.abstand_cm) / 2, hoehe_cm: (a.hoehe_cm + b.hoehe_cm) / 2 };
  return { ...profil, punkte: [...p.slice(0, bei + 1), neu, ...p.slice(bei + 1)] };
}

/** Einen Profilpunkt ändern; die Liste bleibt nach Abstand geordnet. */
export function profilMitPunkt(profil: Deckenprofil, index: number, teil: Partial<ProfilPunkt>): Deckenprofil {
  const punkte = profil.punkte.map((p, i) => (i === index ? { ...p, ...teil } : { ...p }));
  punkte.sort((x, y) => x.abstand_cm - y.abstand_cm);
  return { ...profil, punkte };
}

// ---------------------------------------------------------------- Stückliste

export interface StuecklistenZeile {
  ganz: boolean;
  laenge_mm: number;
  breite_mm: number;
  anzahl: number;
  /** Davon als zu klein markiert. */
  zuKlein: number;
}

/** Stücke nach Maß zusammenfassen: ganze Platten zuerst, dann Zuschnitte von groß nach klein. */
export function stueckliste(stuecke: readonly Pick<PlattenStueck, "ganz" | "laenge_mm" | "breite_mm" | "zuKlein">[]): StuecklistenZeile[] {
  const map = new Map<string, StuecklistenZeile>();
  for (const s of stuecke) {
    const l = Math.round(s.laenge_mm * 10) / 10;
    const b = Math.round(s.breite_mm * 10) / 10;
    const key = `${s.ganz ? 1 : 0}|${l}|${b}`;
    let zeile = map.get(key);
    if (!zeile) map.set(key, (zeile = { ganz: s.ganz, laenge_mm: l, breite_mm: b, anzahl: 0, zuKlein: 0 }));
    zeile.anzahl++;
    if (s.zuKlein) zeile.zuKlein++;
  }
  return [...map.values()].sort(
    (a, b) => Number(b.ganz) - Number(a.ganz) || b.laenge_mm * b.breite_mm - a.laenge_mm * a.breite_mm || b.laenge_mm - a.laenge_mm,
  );
}

// ---------------------------------------------------------------- Abwicklung

export interface AbwicklungTeil {
  flaecheKey: string;
  /** Verschiebung der Flächenkoordinaten in der Übersicht. */
  dx: number;
  dy: number;
  breite: number;
  hoehe: number;
}

export interface Abwicklung {
  teile: AbwicklungTeil[];
  breite: number;
  hoehe: number;
}

/**
 * Lage der Flächen in der Raumübersicht: oben Boden und Decken nebeneinander, darunter die
 * Wände in einer Reihe, unten bündig (Boden der Wände auf einer Linie).
 */
export function abwicklung(flaechen: readonly Pick<FlaecheInfo, "flaecheKey" | "art" | "polygon">[], luecke = 60): Abwicklung {
  const mass = (f: Pick<FlaecheInfo, "polygon">): { b: number; h: number } => ({
    b: Math.max(0, ...f.polygon.map((p) => p.x)),
    h: Math.max(0, ...f.polygon.map((p) => p.y)),
  });
  const teile: AbwicklungTeil[] = [];
  let x = 0;
  let obenH = 0;
  for (const f of flaechen.filter((q) => q.art !== "wand")) {
    const m = mass(f);
    teile.push({ flaecheKey: f.flaecheKey, dx: x, dy: 0, breite: m.b, hoehe: m.h });
    x += m.b + luecke;
    obenH = Math.max(obenH, m.h);
  }
  let breite = Math.max(0, x - luecke);
  const waende = flaechen.filter((q) => q.art === "wand");
  const wandH = Math.max(0, ...waende.map((w) => mass(w).h));
  const y0 = obenH > 0 ? obenH + luecke : 0;
  x = 0;
  for (const w of waende) {
    const m = mass(w);
    teile.push({ flaecheKey: w.flaecheKey, dx: x, dy: y0 + wandH - m.h, breite: m.b, hoehe: m.h });
    x += m.b + luecke / 2;
  }
  if (waende.length > 0) breite = Math.max(breite, x - luecke / 2);
  return { teile, breite, hoehe: waende.length > 0 ? y0 + wandH : obenH };
}

/** Punkte für das SVG-Attribut `points`. */
export function punkteText(p: readonly Pkt[], dx = 0, dy = 0): string {
  return p.map((q) => `${Math.round((q.x + dx) * 100) / 100},${Math.round((q.y + dy) * 100) / 100}`).join(" ");
}

/** Pfad für ein Vieleck mit Löchern (fill-rule evenodd). */
export function pfadText(aussen: readonly Pkt[], loecher: readonly (readonly Pkt[])[] = []): string {
  const ring = (p: readonly Pkt[]): string =>
    p.length === 0 ? "" : "M" + p.map((q) => `${Math.round(q.x * 100) / 100} ${Math.round(q.y * 100) / 100}`).join("L") + "Z";
  return [aussen, ...loecher].map(ring).join("");
}

// ---------------------------------------------------------------- Maß-Werkzeug der Fläche

/** Stelle einer Form unter dem Zeiger: eine Ecke oder eine Kante. */
export type FormStelle = { art: "ecke"; id: string; ecke: number } | { art: "kante"; id: string; kante: number };

/**
 * Was das Maß-Werkzeug bei `p` trifft: die nächste Ecke im Umkreis `radius`, sonst die nächste
 * Kante im Umkreis. Offene Formen (zwei Punkte, Hilfslinien) haben nur die eine Kante 0.
 */
export function stelleBei(formen: readonly { id: string; punkte: readonly Pkt[] }[], p: Pkt, radius: number): FormStelle | null {
  let ecke: FormStelle | null = null;
  let bestE = radius;
  let kante: FormStelle | null = null;
  let bestK = radius;
  for (const f of formen) {
    const n = f.punkte.length;
    f.punkte.forEach((q, i) => {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= bestE) {
        bestE = d;
        ecke = { art: "ecke", id: f.id, ecke: i };
      }
    });
    const kanten = n === 2 ? 1 : n;
    for (let i = 0; i < kanten; i++) {
      const a = f.punkte[i]!;
      const b = f.punkte[(i + 1) % n]!;
      const d = abstandZurStrecke(p, a, b);
      if (d <= bestK) {
        bestK = d;
        kante = { art: "kante", id: f.id, kante: i };
      }
    }
  }
  return ecke ?? kante;
}

function abstandZurStrecke(p: Pkt, a: Pkt, b: Pkt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ll = dx * dx + dy * dy;
  const t = ll < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / ll));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
}

/** Zwei Ecken einer geschlossenen Form mit `n` Ecken: die Kante zwischen ihnen oder null (Diagonale). */
export function kanteZwischen(n: number, i: number, j: number): number | null {
  if ((i + 1) % n === j) return i;
  if ((j + 1) % n === i) return j;
  return null;
}

/** Die Seite des umschließenden Rechtecks (Breite × Höhe), die `p` am nächsten liegt. */
export function naechsterRand(p: Pkt, breite: number, hoehe: number): FlaechenRand {
  const d: [FlaechenRand, number][] = [
    ["links", Math.abs(p.x)],
    ["rechts", Math.abs(breite - p.x)],
    ["oben", Math.abs(p.y)],
    ["unten", Math.abs(hoehe - p.y)],
  ];
  return d.reduce((m, x) => (x[1] < m[1] ? x : m))[0];
}

// ---------- Verlegerichtung aus einer Linie ----------

/** Richtung der Strecke a→b in Grad (von +x nach +y), als Richtung ohne Sinn: 0 ≤ w < 180, auf 0,01° gerundet. */
export function kantenWinkel(a: Pkt, b: Pkt): number {
  let w = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  w = Math.round(w * 100) / 100;
  w = ((w % 180) + 180) % 180;
  return w >= 179.995 ? 0 : w;
}

/** Nächste Linie (Strecke) zum Punkt `p` innerhalb von `radius`; Index in `linien` oder null. */
export function naechsteLinie(linien: readonly (readonly [Pkt, Pkt])[], p: Pkt, radius: number): number | null {
  let best: number | null = null;
  let bestD = radius;
  linien.forEach(([a, b], i) => {
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-9) return;
    const d = abstandZurStrecke(p, a, b);
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** Alle Kanten der Ringe (geschlossen) und offenen Strecken als Liste von Linien. */
export function linienAus(ringe: readonly (readonly Pkt[])[], strecken: readonly (readonly [Pkt, Pkt])[] = []): [Pkt, Pkt][] {
  const aus: [Pkt, Pkt][] = [];
  for (const r of ringe) {
    if (r.length < 2) continue;
    const n = r.length === 2 ? 1 : r.length;
    for (let i = 0; i < n; i++) aus.push([r[i]!, r[(i + 1) % r.length]!]);
  }
  for (const [a, b] of strecken) aus.push([a, b]);
  return aus;
}

/**
 * Drehung für „Reihen mit Versatz“, damit die Reihen parallel zur Richtung `winkel` (Grad) laufen:
 * Reihen „x“ liegen ungedreht bei 0°, Reihen „y“ bei 90°. Ergebnis in (-90°, 90°].
 */
export function systemDrehung(winkel: number, reihenrichtung: "x" | "y"): number {
  let d = winkel - (reihenrichtung === "y" ? 90 : 0);
  d = ((d % 180) + 180) % 180;
  if (d > 90) d -= 180;
  return Math.round(d * 100) / 100;
}

/** Ecke einer Form eingefügt (neue Ecke hat den Index `ecke`) oder gelöscht. */
export interface EckenAenderung {
  art: "einfuegen" | "loeschen";
  ecke: number;
}

/**
 * Bezüge der Hilfslinien an eine geänderte Eckenzahl der Form `form` anpassen: Nach dem Einfügen
 * rücken die Nummern dahinter auf, nach dem Löschen nach vorn; ein Ende an der gelöschten Ecke
 * verliert die Bindung und bleibt, wo es war.
 */
export function linienNachEckenAenderung(linien: readonly HilfslinieData[], form: string, aenderung: EckenAenderung): HilfslinieData[] {
  const neu = (bz: LinienBezug | undefined): LinienBezug | null | undefined => {
    if (!bz || bz.form !== form) return bz;
    if (aenderung.art === "einfuegen") return bz.ecke >= aenderung.ecke ? { form, ecke: bz.ecke + 1 } : bz;
    if (bz.ecke === aenderung.ecke) return null;
    return bz.ecke > aenderung.ecke ? { form, ecke: bz.ecke - 1 } : bz;
  };
  return linien.map((l) => {
    if (l.anA?.form !== form && l.anB?.form !== form) return l;
    const { anA, anB, ...rest } = l;
    const aus: HilfslinieData = { ...rest };
    const a = neu(anA);
    const b = neu(anB);
    if (a) aus.anA = a;
    if (b) aus.anB = b;
    return aus;
  });
}

/**
 * Der Punkt, der beim Ziehen am gebundenen Ende einer Hilfslinie wirklich bewegt wird (gemeinsamer
 * Punkt wie im Grundriss): Bezüge auf andere Hilfslinien werden bis zu deren freiem Ende verfolgt.
 * Ergebnis: eine Ecke des Umrisses, einer Aussparung oder das ungebundene Ende einer Hilfslinie.
 */
export function wurzelBezug(linien: readonly HilfslinieData[], start: LinienBezug): LinienBezug {
  let bz = start;
  for (let i = 0; i <= linien.length; i++) {
    if (!istHilfslinie(bz.form)) return bz;
    const l = linien.find((x) => HL + x.id === bz.form);
    const weiter = l ? (bz.ecke === 0 ? l.anA : l.anB) : undefined;
    if (!weiter) return bz;
    bz = weiter;
  }
  return bz;
}

// ---------- Maßlinien der Fläche ----------

/** Zeichnungsdaten einer Maßlinie (wie `MassBild` im Grundriss, Form "strecke"). */
export interface FlaechenMassBild {
  /** Gemessene Punkte. */
  a: Pkt;
  b: Pkt;
  /** Enden der Maßlinie. */
  la: Pkt;
  lb: Pkt;
  text: Pkt;
  /** Drehung des Texts in Grad, nie auf dem Kopf. */
  textWinkel: number;
  /** Einheitsnormale rechts von a→b (Richtung des positiven Versatzes). */
  normale: Pkt;
}

/** Gemessene Strecke eines Maßes der Fläche; null bei ungültigen Ecken. */
export function massStreckeFlaeche(punkte: readonly Pkt[], m: AussparungMass, rahmen: { breite_cm: number; hoehe_cm: number }): { a: Pkt; b: Pkt } | null {
  const n = punkte.length;
  if (m.art === "laenge") {
    const a = punkte[m.kante];
    const b = punkte[(m.kante + 1) % n];
    return a && b ? { a, b } : null;
  }
  if (m.art === "diagonale") {
    const a = punkte[m.von];
    const b = punkte[m.bis];
    return a && b ? { a, b } : null;
  }
  const a = punkte[m.ecke];
  if (!a) return null;
  const b =
    m.rand === "links" ? { x: 0, y: a.y } : m.rand === "rechts" ? { x: rahmen.breite_cm, y: a.y } : m.rand === "oben" ? { x: a.x, y: 0 } : { x: a.x, y: rahmen.hoehe_cm };
  return { a, b };
}

function imVieleck(p: Pkt, ring: readonly Pkt[]): boolean {
  let drin = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) drin = !drin;
  }
  return drin;
}

/**
 * Lage der Maßlinie: parallel zur Messstrecke um den Versatz verschoben. Ohne gespeicherten
 * Versatz liegen Kantenmaße `standard_cm` außerhalb der Form (Umriss: außen, Aussparung: außen),
 * Diagonalen und Abstände direkt auf der Messstrecke.
 */
export function flaechenMassBild(punkte: readonly Pkt[], m: AussparungMass, rahmen: { breite_cm: number; hoehe_cm: number }, standard_cm: number): FlaechenMassBild | null {
  const st = massStreckeFlaeche(punkte, m, rahmen);
  if (!st) return null;
  const { a, b } = st;
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(l > 1e-9)) return null;
  const d = { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
  // Rechts von a→b bei y nach unten: (−dy, dx).
  const nrm = { x: -d.y, y: d.x };
  let v = m.versatz_cm;
  if (v === undefined) {
    if (m.art !== "laenge") v = 0;
    else {
      const mitte = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const probe = { x: mitte.x + nrm.x * 0.01 * l, y: mitte.y + nrm.y * 0.01 * l };
      v = imVieleck(probe, punkte) ? -standard_cm : standard_cm;
    }
  }
  const la = { x: a.x + nrm.x * v, y: a.y + nrm.y * v };
  const lb = { x: b.x + nrm.x * v, y: b.y + nrm.y * v };
  let w = (Math.atan2(d.y, d.x) * 180) / Math.PI;
  if (w > 90) w -= 180;
  if (w <= -90) w += 180;
  return { a, b, la, lb, text: { x: (la.x + lb.x) / 2, y: (la.y + lb.y) / 2 }, textWinkel: w, normale: nrm };
}

/** Versatz, mit dem die Maßlinie durch `p` läuft (Ziehen der Maßlinie, Absetzen mit dem Maß-Werkzeug). */
export function versatzDurch(a: Pkt, b: Pkt, p: Pkt): number {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(l > 1e-9)) return 0;
  return Math.round((((p.x - a.x) * -(b.y - a.y)) / l + ((p.y - a.y) * (b.x - a.x)) / l) * 10) / 10;
}

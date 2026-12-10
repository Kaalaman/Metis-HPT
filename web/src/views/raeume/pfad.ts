/**
 * Ort in der Räume-Ansicht (Geschoss › Raum › Fläche › Verlegeplan) als Teil der Adresse und als
 * Stufen der Pfadleiste. Reine Funktionen ohne Signale und ohne DOM.
 *
 * Adresse hinter dem Reiter: `<geschossId>/<raumKey>/<flaecheKey>/<schichtIndex>`, von vorn so weit
 * gefüllt, wie abgestiegen wurde. Ohne Teile gilt die Vorgabe der Ansicht (2D: erster Raum,
 * 3D: alle Räume des Geschosses); nur das Geschoss = die Raumliste des Geschosses.
 *
 * `raumKey` ist die Raum-id (id des Raum-Elements). Früher stand dort die Wandmenge
 * ("w1|w2|w3|w4"); solche Adressen (Lesezeichen, Verlauf) übersetzt `alteAdresse`.
 */

export interface RaumOrt {
  geschossId: string | null;
  raumKey: string | null;
  flaecheKey: string | null;
  /** Index der Schicht im Aufbau, deren Verlegeplan gezeigt wird. */
  schichtIndex: number | null;
}

export const KEIN_ORT: RaumOrt = { geschossId: null, raumKey: null, flaecheKey: null, schichtIndex: null };

/** Teile der Adresse lesen. Eine höhere Ebene ohne die darüber gibt es nicht; Unlesbares fällt weg. */
export function ortAusTeilen(teile: readonly string[]): RaumOrt {
  const [g, r, f, s] = teile;
  const ort: RaumOrt = { ...KEIN_ORT };
  if (!g) return ort;
  ort.geschossId = g;
  if (!r) return ort;
  ort.raumKey = r;
  if (!f) return ort;
  ort.flaecheKey = f;
  if (s !== undefined && /^\d{1,6}$/.test(s)) ort.schichtIndex = Number(s);
  return ort;
}

/** Gegenstück zu `ortAusTeilen`: endet an der ersten Ebene, die nicht gesetzt ist. */
export function teileAusOrt(ort: RaumOrt): string[] {
  const teile: string[] = [];
  if (!ort.geschossId) return teile;
  teile.push(ort.geschossId);
  if (!ort.raumKey) return teile;
  teile.push(ort.raumKey);
  if (!ort.flaecheKey) return teile;
  teile.push(ort.flaecheKey);
  if (ort.schichtIndex != null && Number.isInteger(ort.schichtIndex) && ort.schichtIndex >= 0) teile.push(String(ort.schichtIndex));
  return teile;
}

/** Der Ort gilt nur im Geschoss, für das er notiert wurde; in einem anderen ist nichts gewählt. */
export function ortImGeschoss(ort: RaumOrt, geschossId: string | null): RaumOrt {
  return ort.geschossId != null && ort.geschossId === geschossId ? ort : KEIN_ORT;
}

/**
 * Alte Adresse mit Wandmengen-Schlüssel übersetzen. Rückgabe: der Ort, auf den die Adresse
 * umgeschrieben werden soll, oder null, wenn nichts zu tun ist (kein Raum in der Adresse, oder der
 * Raum-Teil ist schon eine Raum-id – eine id enthält nie "|").
 *  - Es gibt einen Raum mit genau diesen Wänden: dessen Raum-id, Fläche und Schicht bleiben.
 *  - Sonst: die Raumliste des Geschosses (der Raum ist so nicht mehr auffindbar).
 */
export function alteAdresse(ort: RaumOrt, raeume: readonly { raumKey: string; schluessel: string }[]): RaumOrt | null {
  const k = ort.raumKey;
  if (k == null || !k.includes("|")) return null;
  // Ein Raum, dessen id zufällig so lautet, gibt es nicht; trotzdem zuerst die id gelten lassen.
  if (raeume.some((r) => r.raumKey === k)) return null;
  const sortiert = k.split("|").sort().join("|");
  const r = raeume.find((x) => x.schluessel === sortiert);
  return r ? { ...ort, raumKey: r.raumKey } : { ...KEIN_ORT, geschossId: ort.geschossId };
}

export type GeschossAbgleich = { art: "nichts" } | { art: "setze"; id: string } | { art: "leeren" };

/**
 * Was tun, wenn das Geschoss in der Adresse nicht das aktuelle ist?
 *  - Kam die Adresse vom Browser (Zurück/Vor, Neuladen) und gibt es das Geschoss: dorthin wechseln.
 *  - Sonst (Geschoss gelöscht, oder der Nutzer hat das Geschoss gewechselt): den Ort aus der
 *    Adresse nehmen – die Ansicht fällt auf die Vorgabe des aktuellen Geschosses.
 */
export function geschossAbgleich(ortGeschoss: string | null, aktuell: string | null, vorhanden: readonly string[], vomBrowser: boolean): GeschossAbgleich {
  if (ortGeschoss == null || aktuell == null || ortGeschoss === aktuell) return { art: "nichts" };
  if (vomBrowser && vorhanden.includes(ortGeschoss)) return { art: "setze", id: ortGeschoss };
  return { art: "leeren" };
}

export type Ebene = "geschoss" | "raum" | "flaeche" | "plan";

export interface Stufe {
  ebene: Ebene;
  text: string;
  /** Wohin ein Klick auf diese Stufe führt. */
  ort: RaumOrt;
  /** Die letzte Stufe: Dort ist man schon, sie ist nicht anklickbar. */
  aktuell: boolean;
}

export interface PfadEingabe {
  geschoss: { id: string; name: string } | null;
  raum?: { key: string; name: string } | null;
  flaeche?: { key: string; name: string } | null;
  plan?: { index: number; name: string } | null;
}

/** Stufen der Pfadleiste; endet an der ersten Ebene, die fehlt. */
export function pfadStufen(e: PfadEingabe): Stufe[] {
  const stufen: Stufe[] = [];
  const g = e.geschoss;
  if (!g) return stufen;
  const ort: RaumOrt = { ...KEIN_ORT, geschossId: g.id };
  stufen.push({ ebene: "geschoss", text: g.name, ort: { ...ort }, aktuell: false });
  if (e.raum) {
    ort.raumKey = e.raum.key;
    stufen.push({ ebene: "raum", text: e.raum.name, ort: { ...ort }, aktuell: false });
    if (e.flaeche) {
      ort.flaecheKey = e.flaeche.key;
      stufen.push({ ebene: "flaeche", text: e.flaeche.name, ort: { ...ort }, aktuell: false });
      if (e.plan) {
        ort.schichtIndex = e.plan.index;
        stufen.push({ ebene: "plan", text: e.plan.name, ort: { ...ort }, aktuell: false });
      }
    }
  }
  stufen[stufen.length - 1]!.aktuell = true;
  return stufen;
}

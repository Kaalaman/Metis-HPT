/**
 * Zubehör aus Verlegeregeln als Materialposition: Sobald einem Zubehör in der Verlegeregel ein
 * Material der Bibliothek zugeordnet ist (`material_id`), zählt seine Menge in Mengen und Kosten.
 *
 * Grundsätze:
 *  - Gerechnet wird nur, was die Zubehörrechnung (zubehoer.ts) eindeutig liefert. Es wird nichts
 *    geschätzt und nichts zwischen Größenarten umgerechnet (kg ↔ Stück, m ↔ Stück, kg ↔ Sack …).
 *    Umgerechnet wird nur innerhalb einer Größe über `leseEinheit` (g → kg, ml → l, t → kg).
 *  - Einheit des Materials = Preiseinheit des Bibliotheksmaterials (wie bei den Schicht-Positionen
 *    in kosten.ts). Kosten gibt es nur, wenn das Zubehör eine Menge in genau dieser Einheit hat.
 *    Sonst bleibt die Zeile ohne Kosten und nennt den Grund ("kein Preis", "Einheit passt nicht …",
 *    "nicht gerechnet – …") und zählt nicht in die Summe.
 *  - Rundung wie bei den übrigen Positionen: Stück auf ganze Stück aufgerundet (erst in der Summe
 *    über die Flächen), alle anderen Einheiten ungerundet. Gebinde kennt das Materialmodell nicht.
 *  - Keine Doppelzählung: Jedes Zubehör eines Regelsatzes ist EINE eigene Zeile, getrennt von den
 *    Schicht-Zeilen und gekennzeichnet "Zubehör aus Verlegeregel …". Kommt dasselbe Material auch
 *    als Schicht vor, bleiben beide Zeilen getrennt (`auchAlsSchicht`). Leisten des Verlegeplans,
 *    die schon über die Schicht-Zeile ihres Materials zählen (`ZubehoerPosten.inMaterialliste`),
 *    werden hier NICHT noch einmal gezählt.
 *  - Ist das Zubehör nur auf einem Teil der Flächen berechenbar, zählt dieser Teil; die Zeile ist
 *    als "teils" gekennzeichnet und nennt die nicht gerechneten Flächen mit Grund.
 */
import type { Material } from "../library.ts";
import { type MengenEinheit, EINHEIT_NAME, leseEinheit, lesePreisEinheit } from "./einheiten.ts";
import type { KostenErgebnis, KostenStatus } from "./kosten.ts";
import type { ZubehoerMenge, ZubehoerPosten } from "./zubehoer.ts";

export const ZUBEHOER_VERLEGEART_TEXT = "Zubehör";
/** Verweis für Zubehör ohne zugeordnetes Material. */
export const ZUBEHOER_ZUORDNEN_HINWEIS = "Material zuordnen: in der Bibliothek an der Verlegeregel";

/** Eine Menge des Zubehörs in einer Mengeneinheit der Materialliste. */
export interface ZubehoerKostenMenge {
  einheit: MengenEinheit;
  /** In der Grundeinheit (kg, l, m, m², m³, Stück, Sack); Stück aufgerundet. */
  wert: number;
  /** Wie die Zahl aus der Zubehörmenge entsteht, z. B. "1800 g = 1,8 kg"; null, wenn unverändert. */
  umrechnung: string | null;
}

export interface ZubehoerKostenZeile {
  /** Regelsatz + Stelle im Zubehör (wie `ZubehoerZeile.schluessel`). */
  schluessel: string;
  zubehoerName: string;
  art: string | null;
  regelId: string;
  regelTitel: string;
  /** "Zubehör aus Verlegeregel <Regelsatz>: <Zubehör>" – steht an jeder Zeile. */
  kennzeichnung: string;
  /** Das zugeordnete Material der Bibliothek. */
  materialId: string;
  /** Name aus der Bibliothek; bei unbekanntem Material die ID. */
  name: string;
  bekannt: boolean;
  /** Alle Flächen, auf denen das Zubehör vorkommt ("Raum · Fläche"). */
  flaechen: string[];
  /** Mengen, wie die Zubehörrechnung sie liefert (Summe über die Flächen, Einheit wie in der Regel). */
  zubehoerMengen: ZubehoerMenge[];
  /** Dieselben Mengen in Einheiten der Materialliste; was nicht lesbar ist, steht in `nichtLesbar`. */
  mengen: ZubehoerKostenMenge[];
  /** Einheiten des Zubehörs, die keine Mengeneinheit der Materialliste sind (z. B. "Kartusche"). */
  nichtLesbar: string[];
  /** true = nur auf einem Teil der Flächen gerechnet. */
  teils: boolean;
  rechenwege: { flaeche: string; text: string }[];
  nichtBerechnet: { flaeche: string; grund: string }[];
  status: KostenStatus;
  /** "", "kein Preis", "Einheit passt nicht (…)", "nicht gerechnet – …". */
  statusText: string;
  preis: number | null;
  preisEinheit: string | null;
  /** Einheit, in der die Zeile geführt wird: die Preiseinheit, wenn damit gerechnet wurde, sonst die erste lesbare. */
  einheit: MengenEinheit | null;
  menge: number | null;
  kosten: number | null;
  /** true = dasselbe Material steht auch als Schicht in der Materialliste (eigene Zeile, nicht addiert). */
  auchAlsSchicht: boolean;
  unsicher: string | null;
}

export interface ZubehoerKostenErgebnis {
  zeilen: ZubehoerKostenZeile[];
  /** Summe nur über Zeilen mit Kosten. */
  summe: number;
  mitKosten: number;
  ohneKosten: number;
  keinPreis: number;
  einheitPasstNicht: number;
  mengeFehlt: number;
}

const LEER: ZubehoerKostenErgebnis = { zeilen: [], summe: 0, mitKosten: 0, ohneKosten: 0, keinPreis: 0, einheitPasstNicht: 0, mengeFehlt: 0 };

/** Zahl mit Dezimalkomma, höchstens vier Nachkommastellen, ohne überflüssige Nullen. */
function z(n: number): string {
  return String(Math.round(n * 1e4) / 1e4).replace(".", ",");
}

const flaecheText = (p: Pick<ZubehoerPosten, "raumName" | "flaechenName">): string => [p.raumName, p.flaechenName].filter(Boolean).join(" · ");

/** Zubehörmengen in Mengeneinheiten der Materialliste lesen (g → kg, ml → l; Stück aufgerundet). */
export function leseZubehoerMengen(mengen: readonly ZubehoerMenge[]): { mengen: ZubehoerKostenMenge[]; nichtLesbar: string[] } {
  const aus: ZubehoerKostenMenge[] = [];
  const nichtLesbar: string[] = [];
  for (const m of mengen) {
    const e = leseEinheit(m.einheit);
    if (!e) {
      nichtLesbar.push(m.einheit);
      continue;
    }
    const roh = m.wert * e.faktor;
    const wert = e.einheit === "stueck" ? Math.ceil(roh - 1e-9) : roh;
    const name = EINHEIT_NAME[e.einheit];
    const umrechnung =
      e.faktor !== 1
        ? `${z(m.wert)} ${m.einheit} = ${z(roh)} ${name}`
        : e.einheit === "stueck" && Math.abs(wert - roh) > 1e-9
          ? `${z(roh)} Stück, aufgerundet auf ${wert} Stück`
          : null;
    const da = aus.find((x) => x.einheit === e.einheit);
    if (da) {
      // Zwei Schreibweisen derselben Größe (z. B. g und kg): zusammenzählen.
      da.wert += wert;
      da.umrechnung = [da.umrechnung, umrechnung].filter(Boolean).join("; ") || null;
    } else aus.push({ einheit: e.einheit, wert, umrechnung });
  }
  return { mengen: aus, nichtLesbar };
}

/**
 * Zubehör mit zugeordnetem Material als Materialpositionen mit Kosten.
 * `posten` kommt aus `berechneZubehoer`; `schichtMaterialIds` sind die Materialien, die schon als
 * Schicht in der Materialliste stehen (nur für die Kennzeichnung `auchAlsSchicht`).
 */
export function berechneZubehoerKosten(
  posten: readonly ZubehoerPosten[],
  material: (id: string) => Material | undefined,
  schichtMaterialIds: ReadonlySet<string> = new Set(),
): ZubehoerKostenErgebnis {
  const gruppen = new Map<string, ZubehoerPosten[]>();
  for (const p of posten) {
    // Ohne Zuordnung keine Materialposition; was schon über die Schicht-Zeile zählt, nicht noch einmal.
    if (p.zugeordnetesMaterialId == null || p.inMaterialliste) continue;
    const g = gruppen.get(p.schluessel);
    if (g) g.push(p);
    else gruppen.set(p.schluessel, [p]);
  }
  if (gruppen.size === 0) return LEER;

  const zeilen: ZubehoerKostenZeile[] = [];
  for (const [schluessel, liste] of gruppen) {
    const erster = liste[0]!;
    const materialId = erster.zugeordnetesMaterialId!;
    const m = material(materialId);
    const flaechen: string[] = [];
    const summen: ZubehoerMenge[] = [];
    const rechenwege: ZubehoerKostenZeile["rechenwege"] = [];
    const nichtBerechnet: ZubehoerKostenZeile["nichtBerechnet"] = [];
    for (const p of liste) {
      const fl = flaecheText(p);
      if (!flaechen.includes(fl)) flaechen.push(fl);
      if (p.mengen.length === 0) {
        nichtBerechnet.push({ flaeche: fl, grund: p.grund ?? "nicht berechnet" });
        continue;
      }
      rechenwege.push({ flaeche: fl, text: p.rechenweg ?? "" });
      for (const x of p.mengen) {
        const da = summen.find((s) => s.einheit === x.einheit);
        if (da) da.wert += x.wert;
        else summen.push({ ...x });
      }
    }
    const gelesen = leseZubehoerMengen(summen);
    const basis = {
      schluessel,
      zubehoerName: erster.name,
      art: erster.art,
      regelId: erster.regelId,
      regelTitel: erster.regelTitel,
      kennzeichnung: `Zubehör aus Verlegeregel ${erster.regelTitel}: ${erster.name}`,
      materialId,
      name: m?.name ?? materialId,
      bekannt: !!m,
      flaechen,
      zubehoerMengen: summen,
      mengen: gelesen.mengen,
      nichtLesbar: gelesen.nichtLesbar,
      teils: rechenwege.length > 0 && nichtBerechnet.length > 0,
      rechenwege,
      nichtBerechnet,
      preis: m?.preis?.wert ?? null,
      preisEinheit: m?.preis?.einheit ?? null,
      einheit: gelesen.mengen[0]?.einheit ?? null,
      menge: gelesen.mengen[0]?.wert ?? null,
      kosten: null as number | null,
      auchAlsSchicht: schichtMaterialIds.has(materialId),
      unsicher: erster.unsicher,
    };
    const ohne = (status: KostenStatus, statusText: string): void => {
      zeilen.push({ ...basis, status, statusText });
    };
    // Dieselbe Reihenfolge der Prüfungen wie bei den Schicht-Positionen (kostenZeile).
    if (!m || !m.preis || m.preis.wert == null || !Number.isFinite(m.preis.wert)) {
      ohne("kein-preis", "kein Preis");
      continue;
    }
    const e = lesePreisEinheit(m.preis.einheit);
    if (!e) {
      ohne("einheit-passt-nicht", `Einheit passt nicht (${m.preis.einheit ?? "keine Einheit"})`);
      continue;
    }
    if (summen.length === 0) {
      const gruende = [...new Set(nichtBerechnet.map((n) => n.grund))].join("; ");
      ohne("menge-fehlt", `nicht gerechnet – ${gruende || "keine Menge"}`);
      continue;
    }
    const menge = gelesen.mengen.find((x) => x.einheit === e.einheit);
    if (!menge) {
      const hat = summen.map((s) => s.einheit).join(", ");
      ohne("einheit-passt-nicht", `Einheit passt nicht (${m.preis.einheit}) – das Zubehör ist in ${hat} gerechnet, keine Umrechnung`);
      continue;
    }
    zeilen.push({
      ...basis,
      einheit: e.einheit,
      menge: menge.wert,
      kosten: (menge.wert / e.faktor) * m.preis.wert,
      status: "ok",
      statusText: "",
    });
  }
  const zaehle = (s: KostenStatus): number => zeilen.filter((x) => x.status === s).length;
  const mitKosten = zaehle("ok");
  return {
    zeilen,
    summe: zeilen.reduce((s, x) => s + (x.kosten ?? 0), 0),
    mitKosten,
    ohneKosten: zeilen.length - mitKosten,
    keinPreis: zaehle("kein-preis"),
    einheitPasstNicht: zaehle("einheit-passt-nicht"),
    mengeFehlt: zaehle("menge-fehlt"),
  };
}

/** Hinweise einer Zubehör-Zeile in Klartext (Tabelle, CSV): Umrechnung, Teilmenge, Gründe, Doppelvorkommen. */
export function zubehoerKostenHinweise(x: ZubehoerKostenZeile): string[] {
  const aus: string[] = [];
  for (const m of x.mengen) if (m.umrechnung) aus.push(m.umrechnung);
  for (const r of x.rechenwege) aus.push(`${r.flaeche}: ${r.text}`);
  if (x.teils) aus.push("nur ein Teil der Flächen gerechnet – Menge und Kosten gelten nur für diesen Teil");
  for (const n of x.nichtBerechnet) aus.push(`nicht gerechnet – ${n.flaeche}: ${n.grund}`);
  if (x.nichtLesbar.length > 0) aus.push(`Einheit ${x.nichtLesbar.join(", ")} ist keine Mengeneinheit der Materialliste – nicht umgerechnet`);
  if (!x.bekannt) aus.push("zugeordnetes Material fehlt in der Bibliothek");
  if (x.auchAlsSchicht) aus.push("dasselbe Material steht auch als Schicht in der Liste (eigene Zeile, nicht addiert)");
  if (x.unsicher) aus.push(`Regelsatz unsicher: ${x.unsicher}`);
  return aus;
}

/** Summen über Schicht-Positionen und Zubehör-Positionen zusammen. */
export interface GesamtKosten {
  summe: number;
  summeSchichten: number;
  summeZubehoer: number;
  zeilen: number;
  mitKosten: number;
  ohneKosten: number;
  keinPreis: number;
  einheitPasstNicht: number;
  mengeFehlt: number;
}

export function gesamtKosten(k: KostenErgebnis, zk: ZubehoerKostenErgebnis = LEER): GesamtKosten {
  return {
    summe: k.summe + zk.summe,
    summeSchichten: k.summe,
    summeZubehoer: zk.summe,
    zeilen: k.zeilen.length + zk.zeilen.length,
    mitKosten: k.mitKosten + zk.mitKosten,
    ohneKosten: k.ohneKosten + zk.ohneKosten,
    keinPreis: k.keinPreis + zk.keinPreis,
    einheitPasstNicht: k.einheitPasstNicht + zk.einheitPasstNicht,
    mengeFehlt: k.mengeFehlt + zk.mengeFehlt,
  };
}

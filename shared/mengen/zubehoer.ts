/**
 * Zubehör aus den Verlegeregeln (Leisten, Kleber, Schrauben/Klammern, Randstreifen …) für die
 * Materialübersicht – soweit berechenbar; sonst ausdrücklich "nicht berechnet" mit Grund.
 *
 * Grundsätze:
 *  - Es wird nichts angenommen. Fehlt ein Wert oder ist die Einheit des Verbrauchs nicht
 *    auswertbar, wird NICHT gerechnet und der Grund genannt.
 *  - Jede Menge nennt ihren Rechenweg und ihre Herkunft (Regelsatz, Beleg, Kennzeichen "unsicher").
 *  - Zubehör OHNE zugeordnetes Material zählt nicht in die Kosten. Ist dem Zubehör über
 *    `material_id` ein Material der Bibliothek zugeordnet, wird es als eigene Materialposition
 *    geführt (zubehoerkosten.ts: Menge in der Preiseinheit des Materials, Preis, Kosten).
 *    Sonderfall Leisten aus dem Verlegeplan: die zählt die Materialliste schon über eine Schicht
 *    ihres Materials (siehe `mengenFlaechen` in web/src/modell/raumdaten.ts). Solche Posten sind
 *    hier als `inMaterialliste` gekennzeichnet und werden kein zweites Mal gezählt.
 *
 * Rechenwege je Zubehör einer Schicht auf einer Fläche (in dieser Reihenfolge):
 *  1. Leiste des Verlegeplans (`leisteAusRegel`: die Leiste, deren `fuer_dicke_mm` zur Schichtdicke
 *     passt, sonst die erste mit art "leiste" – dieselbe Wahl wie im Verlegeplan) und ein Plan "Reihen
 *     mit Versatz" mit Leisten: Stück (Bestellmenge des Plans) und verlegte Länge in m. Die übrigen
 *     Leisten des Regelsatzes bleiben "nicht berechnet" (z. B. "gehört zu Plattendicke 60 mm").
 *  2. Verbrauch { wert, einheit }: Menge = wert × Bezugsgröße. Die Einheit ist Freitext
 *     "<Menge>/<Bezug>" (auch "je", "pro"); Klammerzusätze und Spannen werden überlesen, bei
 *     Spannen steht der obere Wert in `wert` (wird im Rechenweg vermerkt). Erkannte Bezüge:
 *       m² (m2, qm; auch "m² Fläche")          → × Nettofläche der Schicht
 *       Platte (auch "Stück", "Stk")           → × Platten laut Verlegeplan (nur mit Plan)
 *       m / lfm / lfd. m, nur wenn eindeutig:   "… Rand/Umfang" oder art Randstreifen → × Umfang der Fläche;
 *                                               "… Leiste" → × verlegte Leistenlänge des Plans;
 *                                               sonst nicht berechnet (z. B. Fugenlänge ist nicht bekannt).
 *     Die Mengeneinheit (kg, g, ml, Stück, Kartusche …) wird nicht umgerechnet, sondern übernommen.
 *  3. Ohne Verbrauch, art enthält "rand" (Randstreifen): Umfang der Fläche in m; mit `laenge_mm`
 *     zusätzlich Stück = ⌈Umfang / Länge⌉. Umfang = Außenumriss der Fläche; Öffnungen (Türen)
 *     und Aussparungen bleiben unberücksichtigt.
 *  4. Sonst: nicht berechnet (kein Verbrauch angegeben; ein Befestigungsabstand allein genügt
 *     nicht, weil die Länge der Befestigungslinien nicht bekannt ist).
 *
 * Summen: je Zubehör eines Regelsatzes über alle gewählten Flächen, getrennt je Einheit.
 * Stückzahlen werden erst in der Summe aufgerundet (Anzeige), nicht je Fläche – außer beim
 * Randstreifen, dort je Fläche (Streifen werden je Raum zugeschnitten).
 */
import { leisteAusRegel, type RegelEingang } from "../verlegeplan/system/vorgaben.ts";
import { anwendungName, belegeFuerFeld, regelTitel, unsicherText, zubehoerMaterialId } from "../verlegeregeln.ts";
import { CSV_BOM, zahlDe } from "./export.ts";

// ---------------------------------------------------------------- Einheit des Verbrauchs

export type VerbrauchBezug = "m2" | "m" | "platte";

export interface GelesenerVerbrauch {
  /** Einheit der Menge, wie geschrieben ("kg", "g", "ml", "Kartusche"); Stück-Schreibweisen als "Stück". */
  menge: string;
  bezug: VerbrauchBezug;
  /** Zusatz hinter dem Bezug, klein geschrieben ("fuge", "rand", "leiste", "fläche"); sonst "". */
  bezugZusatz: string;
  /** true = als Bezug stand "Stück" (wird als "je Platte" gelesen). */
  jeStueck: boolean;
  /** Im Text genannte Spanne ("0,2–0,3"); sonst null. */
  spanne: string | null;
}

const STUECK = /^(stück|stueck|stck\.?|stk\.?|st\.?)$/i;

/**
 * Einheit eines Verbrauchs lesen: "g/m²", "kg/m² (0,2–0,3)", "Stück/m²", "ml/m", "ml/lfd. m Fuge",
 * "Stück je Platte". null, wenn die Einheit nicht auswertbar ist (kein Bezug, unbekannter Bezug,
 * mehr als ein Bezug wie "kg/m²/mm").
 */
export function leseVerbrauchEinheit(text: unknown): GelesenerVerbrauch | null {
  if (typeof text !== "string") return null;
  const sp = /(\d+(?:[.,]\d+)?)\s*(?:–|—|-|bis)\s*(\d+(?:[.,]\d+)?)/.exec(text);
  let t = text.replace(/\([^)]*\)|\[[^\]]*\]/g, " ");
  const sp2 = /(\d+(?:[.,]\d+)?)\s*(?:–|—|-|bis)\s*(\d+(?:[.,]\d+)?)/.exec(t);
  if (sp2) t = t.replace(sp2[0], " ");
  const teile = t
    .replace(/\s+(?:je|pro|per)\s+/gi, "/")
    .split("/")
    .map((x) => x.replace(/\s+/g, " ").trim());
  if (teile.length !== 2) return null;
  const [mengeRoh, bezugRoh] = teile as [string, string];
  if (mengeRoh === "" || bezugRoh === "" || /\d/.test(mengeRoh)) return null;
  const menge = STUECK.test(mengeRoh) ? "Stück" : mengeRoh;
  const spanne = sp ? `${sp[1]}–${sp[2]}` : null;
  const b = bezugRoh.toLowerCase().replace(/²/g, "2").replace(/\^/g, "");
  let m = /^(?:m2|qm)(?:\s+(.*))?$/.exec(b);
  if (m) {
    const zusatz = (m[1] ?? "").trim();
    // Nur reine Flächenangaben; "m² und mm" o. Ä. wäre ein zweiter Bezug.
    if (zusatz !== "" && !/^(?:[a-zäöüß-]*fläche|platten?fläche|belag|platte|verlegefläche)$/.test(zusatz)) return null;
    return { menge, bezug: "m2", bezugZusatz: zusatz, jeStueck: false, spanne };
  }
  m = /^(?:lfd\.?\s*m\.?|lfdm\.?|lfm\.?|laufende[rn]?\s+meter|laufmeter|meter|m)(?:\s+(.*))?$/.exec(b);
  if (m) return { menge, bezug: "m", bezugZusatz: (m[1] ?? "").trim(), jeStueck: false, spanne };
  if (/^platten?$/.test(b)) return { menge, bezug: "platte", bezugZusatz: "", jeStueck: false, spanne };
  if (STUECK.test(b)) return { menge, bezug: "platte", bezugZusatz: "", jeStueck: true, spanne };
  return null;
}

// ---------------------------------------------------------------- Eingang

/** Was der Verlegeplan einer Schicht für das Zubehör liefert. */
export interface ZubehoerPlan {
  /** "system" = Reihen mit Versatz (kann Leisten rechnen), "raster" = einfaches Raster. */
  verfahren: "system" | "raster";
  /** Platten laut Verlegeplan (benötigte Platten, ohne einen Verschnittzuschlag des Plans); null = keine Zahl. */
  platten_stueck: number | null;
  /** Leisten des Plans; null = der Plan rechnet keine. */
  leisten: { stueck: number; laenge_m: number; lieferlaenge_mm: number | null } | null;
}

/** Eine Schicht auf einer Fläche mit dem für sie geltenden Regelsatz. */
export interface ZubehoerSchicht {
  flaecheId: string;
  raumName: string;
  flaechenName: string;
  /** Nettofläche der Schicht, m². */
  netto_m2: number;
  /** Umfang des Außenumrisses der Fläche, m; null = nicht bekannt. */
  umfang_m: number | null;
  schichtIndex: number;
  /** Dicke der Schicht, mm – wählt wie im Verlegeplan die Leiste (`fuer_dicke_mm`); null/fehlend = unbekannt. */
  dicke_mm?: number | null;
  materialId: string;
  materialName: string;
  /** Der gewählte Regelsatz (derselbe wie im Verlegeplan). */
  regel: RegelEingang;
  /** Ergebnis des Verlegeplans dieser Schicht; null = kein (berechenbarer) Plan. */
  plan: ZubehoerPlan | null;
  /** true = das Leisten-Material des Plans zählt schon in der Materialliste. */
  leistenInMaterialliste?: boolean;
}

// ---------------------------------------------------------------- Ergebnis je Fläche

export interface ZubehoerMenge {
  wert: number;
  einheit: string;
}

export interface ZubehoerBeleg {
  /** Stelle in `regel.belege`, ab 1. */
  nr: number;
  titel: string | null;
  url: string | null;
}

export interface ZubehoerPosten {
  /** Regelsatz + Stelle im Zubehör: fasst dasselbe Zubehör über Flächen zusammen. */
  schluessel: string;
  regelId: string;
  regelTitel: string;
  zubehoerIndex: number;
  name: string;
  art: string | null;
  flaecheId: string;
  raumName: string;
  flaechenName: string;
  schichtIndex: number;
  materialId: string;
  materialName: string;
  /** Leer = nicht berechnet (dann steht der Grund in `grund`). */
  mengen: ZubehoerMenge[];
  rechenweg: string | null;
  grund: string | null;
  belege: ZubehoerBeleg[];
  /** Text, wenn der Regelsatz als unsicher gekennzeichnet ist; sonst null. */
  unsicher: string | null;
  /** `material_id` am Zubehör (Material der Bibliothek) oder null. */
  zugeordnetesMaterialId: string | null;
  /** true = diese Menge zählt bereits in der Materialliste (und nur dort in die Kosten). */
  inMaterialliste: boolean;
}

type Obj = Record<string, unknown>;
const istObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const txt = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const positiv = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const leer = (v: unknown): boolean => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/** Zahl mit Dezimalkomma, höchstens `stellen` Nachkommastellen, ohne überflüssige Nullen. */
function z(n: number, stellen = 2): string {
  return String(Math.round(n * 10 ** stellen) / 10 ** stellen).replace(".", ",");
}

interface Rechnung {
  mengen: ZubehoerMenge[];
  rechenweg: string | null;
  grund: string | null;
  ausPlanLeisten?: boolean;
}

const nicht = (grund: string): Rechnung => ({ mengen: [], rechenweg: null, grund });

function rechne(zub: Obj, istPlanLeiste: boolean, s: ZubehoerSchicht): Rechnung {
  const art = txt(zub["art"]).toLowerCase();

  // 1. Leiste des Verlegeplans
  let leistenGrund: string | null = null;
  if (istPlanLeiste) {
    const l = s.plan?.leisten;
    if (l) {
      return {
        mengen: [
          { wert: l.stueck, einheit: "Stück" },
          { wert: l.laenge_m, einheit: "m" },
        ],
        rechenweg: `aus dem Verlegeplan: ${z(l.stueck, 0)} Stück${l.lieferlaenge_mm != null ? ` zu ${z(l.lieferlaenge_mm, 0)} mm` : ""} (Bestellmenge), verlegte Länge ${z(l.laenge_m)} m`,
        grund: null,
        ausPlanLeisten: true,
      };
    }
    leistenGrund = !s.plan
      ? "kein Verlegeplan für diese Schicht – Leisten werden nur aus dem Verlegeplan „Reihen mit Versatz“ gerechnet"
      : s.plan.verfahren === "raster"
        ? "der Verlegeplan dieser Schicht ist ein einfaches Raster – Leisten rechnet nur „Reihen mit Versatz“"
        : "der Verlegeplan dieser Schicht rechnet ohne Leisten";
  } else if (art === "leiste") {
    const fuer = positiv(zub["fuer_dicke_mm"]);
    const dicke = positiv(s.dicke_mm);
    leistenGrund =
      fuer != null
        ? `gehört zu Plattendicke ${z(fuer)} mm${dicke != null ? ` (diese Schicht: ${z(dicke)} mm)` : ""} – gerechnet wird nur die Leiste des Verlegeplans, damit Leisten nicht doppelt zählen`
        : "weitere Leiste im Regelsatz (andere Plattendicke oder Variante) – gerechnet wird nur die Leiste des Verlegeplans, damit Leisten nicht doppelt zählen";
  }

  // 2. Verbrauch
  const v = zub["verbrauch"];
  // Eine weitere Leiste wird auch nicht über ihren Verbrauch gerechnet (sonst zählten Leisten doppelt).
  if (!leer(v) && !(art === "leiste" && !istPlanLeiste)) {
    if (!istObj(v)) return nicht("Verbrauch nicht auswertbar (erwartet: Wert und Einheit)");
    const wert = positiv(v["wert"]);
    const einheitText = txt(v["einheit"]);
    if (wert == null) return nicht(leer(v["wert"]) ? "Verbrauch ohne Wert" : "Verbrauch ist keine positive Zahl");
    if (einheitText === "") return nicht("Verbrauch ohne Einheit");
    const e = leseVerbrauchEinheit(einheitText);
    if (!e) return nicht(`Einheit „${einheitText}“ nicht auswertbar`);
    const spanne = e.spanne ? ` (oberer Wert der Spanne ${e.spanne})` : "";
    const kopf = `${z(wert, 4)} ${e.menge}`;
    if (e.bezug === "m2") {
      if (positiv(s.netto_m2) == null) return nicht("Nettofläche der Schicht fehlt");
      const m = wert * s.netto_m2;
      return { mengen: [{ wert: m, einheit: e.menge }], rechenweg: `${kopf} je m²${spanne} × ${z(s.netto_m2)} m² Nettofläche = ${z(m)} ${e.menge}`, grund: null };
    }
    if (e.bezug === "platte") {
      const n = s.plan?.platten_stueck;
      if (n == null) return nicht(s.plan ? "Verbrauch je Platte: der Verlegeplan liefert keine Plattenzahl" : "Verbrauch je Platte: ohne Verlegeplan gibt es keine Plattenzahl");
      const m = wert * n;
      const je = e.jeStueck ? "je Stück (als je Platte gelesen)" : "je Platte";
      return { mengen: [{ wert: m, einheit: e.menge }], rechenweg: `${kopf} ${je}${spanne} × ${z(n, 0)} Platten laut Verlegeplan = ${z(m)} ${e.menge}`, grund: null };
    }
    // laufender Meter – nur wenn eindeutig
    const zusatz = e.bezugZusatz;
    const umfang = /rand|umfang/.test(zusatz) || (zusatz === "" && art.includes("rand"));
    if (umfang) {
      if (positiv(s.umfang_m) == null) return nicht("Umfang der Fläche fehlt");
      const m = wert * s.umfang_m!;
      return { mengen: [{ wert: m, einheit: e.menge }], rechenweg: `${kopf} je m Rand${spanne} × ${z(s.umfang_m!)} m Umfang der Fläche = ${z(m)} ${e.menge}`, grund: null };
    }
    if (/leiste/.test(zusatz)) {
      const l = s.plan?.leisten;
      if (!l) return nicht("Verbrauch je m Leiste: der Verlegeplan liefert keine Leistenlänge");
      const m = wert * l.laenge_m;
      return { mengen: [{ wert: m, einheit: e.menge }], rechenweg: `${kopf} je m Leiste${spanne} × ${z(l.laenge_m)} m verlegte Leistenlänge laut Verlegeplan = ${z(m)} ${e.menge}`, grund: null };
    }
    if (/fuge|stoß|stoss/.test(zusatz)) return nicht(`Verbrauch je m ${e.bezugZusatz}: die Fugenlänge wird nicht ermittelt`);
    return nicht(`Verbrauch je laufendem Meter („${einheitText}“): nicht eindeutig, worauf sich die Länge bezieht`);
  }

  // 3. Randstreifen ohne Verbrauch: Umfang
  if (art.includes("rand")) {
    if (positiv(s.umfang_m) == null) return nicht("Umfang der Fläche fehlt");
    const u = s.umfang_m!;
    const mengen: ZubehoerMenge[] = [{ wert: u, einheit: "m" }];
    let weg = `Umfang der Fläche ${z(u)} m (Außenumriss, Öffnungen nicht abgezogen)`;
    const laenge = positiv(zub["laenge_mm"]);
    if (laenge != null) {
      const stueck = Math.ceil((u * 1000) / laenge - 1e-9);
      mengen.unshift({ wert: stueck, einheit: "Stück" });
      weg += `; ⌈${z(u)} m / ${z(laenge / 1000, 3)} m Länge⌉ = ${stueck} Stück`;
    }
    return { mengen, rechenweg: weg, grund: null };
  }

  // 4. nichts Berechenbares
  if (leistenGrund) return nicht(leistenGrund);
  if (positiv(zub["achsabstand_mm"]) != null) {
    return nicht("kein Verbrauch angegeben – nur ein Abstand; die Länge der Befestigungslinien ist nicht bekannt");
  }
  return nicht("kein Verbrauch angegeben");
}

/** Zubehör aller übergebenen Schichten rechnen: je Schicht und Zubehör des Regelsatzes ein Posten. */
export function berechneZubehoer(schichten: readonly ZubehoerSchicht[]): ZubehoerPosten[] {
  const aus: ZubehoerPosten[] = [];
  for (const s of schichten) {
    const regel = s.regel;
    const liste = Array.isArray(regel.zubehoer) ? regel.zubehoer : [];
    if (liste.length === 0) continue;
    const regelId = txt(regel.id) || "ohne-kennung";
    const titel = `${regelTitel({ hersteller: regel.hersteller ?? null, produkt: regel.produkt ?? null })} (${anwendungName({ anwendung: regel.anwendung ?? null })})`;
    const unsicher = unsicherText({ unsicher: regel.unsicher });
    const belegListe = Array.isArray(regel.belege) ? regel.belege.filter((b) => istObj(b) && Array.isArray(b.felder)) : [];
    // Dieselbe Leiste wie im Verlegeplan (eine gemeinsame Funktion, keine zweite Logik).
    const leisteIndex = leisteAusRegel(regel, s.dicke_mm)?.index ?? -1;
    liste.forEach((zub, index) => {
      if (!istObj(zub)) return;
      const r = rechne(zub, index === leisteIndex, s);
      const belege = belegeFuerFeld({ belege: belegListe }, `zubehoer[${index}]`).map(({ beleg }) => ({
        nr: (regel.belege ?? []).indexOf(beleg) + 1,
        titel: txt(beleg.titel) || null,
        url: txt(beleg.url) || null,
      }));
      const zugeordnet = zubehoerMaterialId(zub);
      aus.push({
        schluessel: `${regelId}#${index}`,
        regelId,
        regelTitel: titel,
        zubehoerIndex: index,
        name: txt(zub["name"]) || "Zubehör ohne Namen",
        art: txt(zub["art"]) || null,
        flaecheId: s.flaecheId,
        raumName: s.raumName,
        flaechenName: s.flaechenName,
        schichtIndex: s.schichtIndex,
        materialId: s.materialId,
        materialName: s.materialName,
        mengen: r.mengen,
        rechenweg: r.rechenweg,
        grund: r.grund,
        belege,
        unsicher,
        zugeordnetesMaterialId: zugeordnet,
        inMaterialliste: !!r.ausPlanLeisten && zugeordnet != null && !!s.leistenInMaterialliste,
      });
    });
  }
  return aus;
}

// ---------------------------------------------------------------- Summe je Zubehör

export interface ZubehoerZeile {
  schluessel: string;
  name: string;
  art: string | null;
  regelId: string;
  regelTitel: string;
  /** Materialien (Namen), zu denen das Zubehör gehört. */
  materialien: string[];
  /** Alle Flächen, auf denen das Zubehör vorkommt ("Raum · Fläche"). */
  flaechen: string[];
  /** Summen je Einheit über die berechneten Flächen; leer = nirgends berechnet. */
  mengen: ZubehoerMenge[];
  /** "berechnet" = auf allen Flächen, "teils" = nur auf einigen, "nicht berechnet" = auf keiner. */
  status: "berechnet" | "teils" | "nicht berechnet";
  /** Rechenweg je berechneter Fläche. */
  rechenwege: { flaeche: string; text: string }[];
  /** Grund je nicht berechneter Fläche. */
  nichtBerechnet: { flaeche: string; grund: string }[];
  /** "Regelsatz …, Beleg 2: Titel" bzw. "…, ohne Beleg". */
  herkunft: string;
  belege: ZubehoerBeleg[];
  unsicher: string | null;
  zugeordnetesMaterialId: string | null;
  /** true = (mindestens ein Teil) zählt bereits in der Materialliste. */
  inMaterialliste: boolean;
}

const flaecheText = (p: Pick<ZubehoerPosten, "raumName" | "flaechenName">): string => [p.raumName, p.flaechenName].filter(Boolean).join(" · ");

/** Posten je Zubehör eines Regelsatzes über alle Flächen zusammenfassen (Reihenfolge des ersten Vorkommens). */
export function summiereZubehoer(posten: readonly ZubehoerPosten[]): ZubehoerZeile[] {
  const map = new Map<string, ZubehoerZeile>();
  for (const p of posten) {
    let zeile = map.get(p.schluessel);
    if (!zeile) {
      const belegText = p.belege.length === 0 ? "ohne Beleg" : p.belege.slice(0, 3).map((b) => `Beleg ${b.nr}${b.titel ? `: ${b.titel}` : ""}`).join(", ") + (p.belege.length > 3 ? ` und ${p.belege.length - 3} weitere` : "");
      zeile = {
        schluessel: p.schluessel,
        name: p.name,
        art: p.art,
        regelId: p.regelId,
        regelTitel: p.regelTitel,
        materialien: [],
        flaechen: [],
        mengen: [],
        status: "nicht berechnet",
        rechenwege: [],
        nichtBerechnet: [],
        herkunft: `Regelsatz ${p.regelTitel}, ${belegText}`,
        belege: p.belege,
        unsicher: p.unsicher,
        zugeordnetesMaterialId: p.zugeordnetesMaterialId,
        inMaterialliste: false,
      };
      map.set(p.schluessel, zeile);
    }
    const fl = flaecheText(p);
    if (!zeile.materialien.includes(p.materialName)) zeile.materialien.push(p.materialName);
    if (!zeile.flaechen.includes(fl)) zeile.flaechen.push(fl);
    if (p.inMaterialliste) zeile.inMaterialliste = true;
    if (p.mengen.length === 0) {
      zeile.nichtBerechnet.push({ flaeche: fl, grund: p.grund ?? "nicht berechnet" });
      continue;
    }
    zeile.rechenwege.push({ flaeche: fl, text: p.rechenweg ?? "" });
    for (const m of p.mengen) {
      const vorhanden = zeile.mengen.find((x) => x.einheit === m.einheit);
      if (vorhanden) vorhanden.wert += m.wert;
      else zeile.mengen.push({ ...m });
    }
  }
  for (const zeile of map.values()) {
    zeile.status = zeile.rechenwege.length === 0 ? "nicht berechnet" : zeile.nichtBerechnet.length === 0 ? "berechnet" : "teils";
  }
  return [...map.values()];
}

/** Rechnen und zusammenfassen in einem Schritt. */
export function zubehoerZeilen(schichten: readonly ZubehoerSchicht[]): ZubehoerZeile[] {
  return summiereZubehoer(berechneZubehoer(schichten));
}

/** Zahl einer Menge für die Anzeige: Stück auf ganze Stück aufgerundet, sonst zwei Nachkommastellen. */
export function zubehoerMengeZahl(m: ZubehoerMenge): string {
  return m.einheit === "Stück" ? String(Math.ceil(m.wert - 1e-9)) : zahlDe(m.wert, 2);
}

/** "3,60 kg" bzw. "20 Stück" (Stück aufgerundet). */
export function zubehoerMengeText(m: ZubehoerMenge): string {
  return `${zubehoerMengeZahl(m)} ${m.einheit}`;
}

/** Gründe einer Zeile ohne Wiederholung: "Raum A · Boden, Raum B · Boden: Grund". */
export function zubehoerGruende(zeile: Pick<ZubehoerZeile, "nichtBerechnet">): string[] {
  const jeGrund = new Map<string, string[]>();
  for (const n of zeile.nichtBerechnet) {
    const l = jeGrund.get(n.grund);
    if (l) l.push(n.flaeche);
    else jeGrund.set(n.grund, [n.flaeche]);
  }
  return [...jeGrund].map(([grund, flaechen]) => `${flaechen.join(", ")}: ${grund}`);
}

// ---------------------------------------------------------------- Export

export const ZUBEHOER_TITEL = "Zubehör aus Verlegeregeln";
export const ZUBEHOER_KOSTEN_HINWEIS =
  "Zubehör ohne zugeordnetes Material zählt nicht in die Kosten. Ist dem Zubehör in der Verlegeregel ein Material der Bibliothek zugeordnet, steht es als eigene Zeile „Zubehör aus Verlegeregel …“ in der Materialliste und zählt dort in die Summe, soweit Menge und Preis vorliegen.";

export const ZUBEHOER_CSV_SPALTEN = ["Zubehör", "Art", "Material", "Flächen", "Menge", "Einheit", "Status", "Rechenweg", "Herkunft", "Unsicher", "Kosten"] as const;

function csvFeld(s: string): string {
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Zubehör als CSV-Block (ohne BOM), gleiche Schreibweise wie die Materialliste. Je Zubehör und
 * Einheit eine Zeile; nicht Berechnetes hat eine leere Menge und den Grund im Status.
 * `alsPosition`: Schlüssel der Zubehöre, die als eigene Zeile in der Materialliste stehen
 * (`ZubehoerKostenZeile.schluessel`) – nur für die Spalte "Kosten".
 */
export function zubehoerCsvBlock(zeilen: readonly ZubehoerZeile[], alsPosition: ReadonlySet<string> = new Set()): string {
  const tab: string[][] = [[`${ZUBEHOER_TITEL} (ohne Preise)`], [...ZUBEHOER_CSV_SPALTEN]];
  for (const zeile of zeilen) {
    const gruende = zubehoerGruende(zeile).join(" | ");
    const status = zeile.status === "berechnet" ? "berechnet" : zeile.status === "teils" ? `teils nicht berechnet – ${gruende}` : `nicht berechnet – ${gruende}`;
    const rest = [
      status,
      zeile.rechenwege.map((r) => `${r.flaeche}: ${r.text}`).join(" | "),
      zeile.herkunft,
      zeile.unsicher ?? "",
      [
        zeile.inMaterialliste ? "in der Materialliste gezählt (Schicht-Zeile des Materials)" : "",
        alsPosition.has(zeile.schluessel) ? "als Zubehör-Zeile in der Materialliste" : "",
      ]
        .filter(Boolean)
        .join("; ") || "nicht in den Kosten",
    ];
    const kopf = [zeile.name, zeile.art ?? "", zeile.materialien.join(", "), zeile.flaechen.join(", ")];
    if (zeile.mengen.length === 0) tab.push([...kopf, "", "", ...rest]);
    for (const m of zeile.mengen) tab.push([...kopf, zubehoerMengeZahl(m), m.einheit, ...rest]);
  }
  return tab.map((r) => r.map(csvFeld).join(";")).join("\r\n") + "\r\n";
}

/** Nur das Zubehör als eigene CSV-Datei (mit BOM). */
export function zubehoerCsv(zeilen: readonly ZubehoerZeile[]): string {
  return CSV_BOM + zubehoerCsvBlock(zeilen);
}

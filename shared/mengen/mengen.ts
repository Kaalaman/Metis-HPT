/**
 * Mengen je Material über eine Auswahl von Flächen.
 *
 * Grundsätze:
 *  - Es wird nichts angenommen. Fehlt ein nötiger Wert (Format, Achsabstand,
 *    Fuge, Rohdichte …), wird die Menge in dieser Einheit NICHT berechnet und
 *    der Grund unter `nichtBerechnet` genannt.
 *  - Verschnittzuschlag je Material: eingestellter Wert, sonst
 *    `verarbeitung.verschnitt_prozent`, sonst die Vorgabe aus den Einstellungen
 *    (`verschnitt_vorgabe`, getrennt für Plattenmaterial und übriges Material),
 *    sonst 0 % mit Kennzeichen "kein Zuschlag hinterlegt".
 *  - Stückzahlen und Längen aus einem Verlegeplan enthalten den echten
 *    Verschnitt; auf sie kommt kein Zuschlag. Überschlägige Werte (aus
 *    Fläche und Format bzw. Achsabstand) sind als solche gekennzeichnet.
 *
 * Mengen je Verlegeart:
 *  - platten:    m² und Stück (Verlegeplan, sonst ⌈m² mit Zuschlag / Format⌉).
 *                Mit Verlegeplan (Raster oder Reihen mit Versatz) zählen Menge und Kosten nach
 *                GEKAUFTEN Platten: m² = Stück × Plattenfläche, m³ = m² × Schichtdicke,
 *                kg = Rohdichte × m³. Plattenfläche = Liefermaß, d. h. das Format des Materials
 *                (l × b), falls vorhanden; sonst das Plattenmaß des Plans (bei Nut und Feder das
 *                Deckmaß). Fehlt beides, werden m², m³ und kg nicht gerechnet (Grund genannt).
 *                Flächen ohne Plan zählen daneben wie bisher mit Netto-m² + Verschnittzuschlag;
 *                `MaterialMenge.plattenKauf` sagt, was vorliegt ("plan", "teils", "ohne-plan").
 *                `netto_m2` und `brutto_m2` der Zeile bleiben die Nettofläche (ohne/mit Zuschlag).
 *  - bahn:       m²
 *  - masse, anstrich: m² und m³, dazu über die Ergiebigkeit deren Einheit
 *  - schuettung: m³ (mit Verdichtungszuschlag nur wenn hinterlegt)
 *  - lattung, profil: m (Verlegeplan, sonst m² / Achsabstand – nur wenn hinterlegt)
 *  - stein:      Stück = m² / ((l + Fuge) · (b + Fuge)), nur wenn Länge, Breite
 *                und Fuge vorliegen; Format l × b gilt dabei als Ansichtsfläche
 *                des Steins in der Wand. Sonst m² bzw. m³.
 *  - kg (für Preise je kg): Rohdichte × Volumen, nur wenn die Rohdichte als
 *    Einzelwert vorliegt; nicht bei Lattung und Profilen (Schicht ist nicht massiv).
 */
import type { Material, Schicht, Verlegeart } from "../library.ts";
import { type MengenEinheit, EINHEIT_NAME, leseErgiebigkeitEinheit } from "./einheiten.ts";

/** Ergebnis eines Verlegeplans für eine Schicht einer Fläche (schlichte Daten). */
export type VerlegeErgebnis =
  | {
      art: "platten";
      /** Zu kaufende Platten laut Plan (angeschnittene eingeschlossen, ggf. mit Zuschlag des Plans). */
      platten_stueck: number;
      /** Plattenmaß, mit dem der Plan gerechnet hat – Ersatz, wenn das Material kein Format hat. */
      platte_mm?: { l_mm: number; b_mm: number } | null;
    }
  | { art: "lattung"; laenge_m: number; lieferlaengen_stueck?: number | null };

export interface MengenFlaeche {
  id: string;
  raumName: string;
  /** Name der Fläche, z. B. "Boden". */
  name: string;
  /** boden, wand, decke … */
  art: string;
  netto_m2: number;
  aufbau: Schicht[] | null;
  /** Je Schichtindex das Ergebnis aus dem Verlegeplan, soweit vorhanden. */
  verlegeErgebnisse?: Record<number, VerlegeErgebnis | undefined>;
}

export interface MengenOptionen {
  /** Eingestellter Verschnittzuschlag in % je Material-ID; hat Vorrang vor dem Material. */
  verschnitt_prozent?: Record<string, number | undefined>;
  /**
   * Vorgabe aus den Einstellungen für Material ohne eigenen Wert: `platten` gilt für
   * Verlegeart "platten", `uebrige` für alles andere (auch Material ohne Verlegeart). null = keine.
   */
  verschnitt_vorgabe?: { platten?: number | null; uebrige?: number | null };
}

export type MengenHerkunft =
  /** Aus Fläche und Schichtdicke. */
  | "flaeche"
  /** Aus dem Verlegeplan (enthält echten Verschnitt, kein Zuschlag). */
  | "verlegeplan"
  /** Überschlägig aus Fläche und Format bzw. Achsabstand. */
  | "ueberschlaegig"
  /** Teils Verlegeplan, Rest überschlägig. */
  | "teils-verlegeplan"
  | "ergiebigkeit"
  | "rohdichte";

export interface Menge {
  einheit: MengenEinheit;
  /** Bedarf in dieser Einheit, einschließlich der genannten Zuschläge. */
  wert: number;
  herkunft: MengenHerkunft;
  /** true, wenn der Verschnittzuschlag in `wert` enthalten ist. */
  mitVerschnitt: boolean;
  hinweis: string | null;
}

export interface NichtBerechnet {
  einheit: MengenEinheit;
  grund: string;
}

export interface MengenPosition {
  flaecheId: string;
  raumName: string;
  flaechenName: string;
  art: string;
  schichtIndex: number;
  netto_m2: number;
  dicke_mm: number;
  volumen_m3: number;
  /** true, wenn für diese Schicht ein Verlegeplan-Ergebnis eingerechnet wurde. */
  ausVerlegeplan: boolean;
}

export interface RaumAnteil {
  raumName: string;
  netto_m2: number;
  volumen_m3: number;
}

/** Nur Platten: wie Menge und Kosten zustande kommen (nach gekauften Platten oder nach Netto-m²). */
export interface PlattenKauf {
  /** "plan" = alle Flächen mit Verlegeplan, "teils" = nur ein Teil, "ohne-plan" = keine. */
  status: "plan" | "teils" | "ohne-plan";
  /** Gekaufte Platten aus den Verlegeplänen. */
  planStueck: number;
  /** Nettofläche der Flächen mit Verlegeplan. */
  planNetto_m2: number;
  /** Gekaufte Fläche = Σ Stück × Plattenfläche; null, wenn ein Plattenmaß fehlt. */
  planGekauft_m2: number | null;
  /** Nettofläche der Flächen ohne Verlegeplan (zählt mit Verschnittzuschlag). */
  ohnePlanNetto_m2: number;
  /** Plattenmaße, mit denen gerechnet wurde: "format" = Format des Materials (Liefermaß), "plan" = Maß des Plans. */
  platten: { stueck: number; l_mm: number; b_mm: number; quelle: "format" | "plan" }[];
  /** Kennzeichnung für die Zeile, z. B. "nach Verlegeplan: 25 Platten × 1500 × 500 mm … = 18,75 m² gekauft; Netto 11,58 m²". */
  text: string;
}

export interface MaterialMenge {
  materialId: string;
  /** Name aus der Bibliothek; bei unbekanntem Material die ID. */
  name: string;
  /** false, wenn es das Material in der Bibliothek nicht (mehr) gibt. */
  bekannt: boolean;
  verlegeart: Verlegeart | null;
  netto_m2: number;
  /** Vorkommende Schichtdicken, aufsteigend. */
  dicken_mm: number[];
  /** Netto-Volumen der Schichten (Fläche × Dicke), ohne Zuschläge. */
  volumen_m3: number;
  verschnitt_prozent: number;
  /**
   * "eingestellt" = vom Nutzer in der Übersicht, "material" = aus der Bibliothek,
   * "vorgabe" = Vorgabe aus den Einstellungen, "keine" = kein Zuschlag hinterlegt (0 %).
   */
  verschnittQuelle: "eingestellt" | "material" | "vorgabe" | "keine";
  /** Netto-m² mit Verschnittzuschlag. */
  brutto_m2: number;
  /** Alle berechneten Mengen, höchstens eine je Einheit. */
  mengen: Menge[];
  /** Die für diese Verlegeart maßgebliche Einheit (zur Anzeige als "Bedarf"). */
  massgeblich: MengenEinheit;
  nichtBerechnet: NichtBerechnet[];
  raeume: RaumAnteil[];
  positionen: MengenPosition[];
  hinweise: string[];
  /** Nur bei Verlegeart "platten" (bekanntes Material). */
  plattenKauf?: PlattenKauf;
}

export interface MengenErgebnis {
  materialien: MaterialMenge[];
  /** Flächen ohne zugewiesenen Aufbau – sie tragen nichts zur Liste bei. */
  ohneAufbau: { id: string; raumName: string; name: string }[];
  /** Summe der Nettoflächen aller übergebenen Flächen. */
  flaechen_m2: number;
}

export function mengeIn(m: MaterialMenge, einheit: MengenEinheit): Menge | null {
  return m.mengen.find((x) => x.einheit === einheit) ?? null;
}

const istZahl = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

export function berechneMengen(
  flaechen: readonly MengenFlaeche[],
  material: (id: string) => Material | undefined,
  optionen: MengenOptionen = {},
): MengenErgebnis {
  interface Sammel {
    positionen: MengenPosition[];
    verlege: (VerlegeErgebnis | undefined)[];
  }
  const sammel = new Map<string, Sammel>();
  const ohneAufbau: MengenErgebnis["ohneAufbau"] = [];
  let flaechen_m2 = 0;
  for (const f of flaechen) {
    flaechen_m2 += f.netto_m2;
    if (!f.aufbau) {
      ohneAufbau.push({ id: f.id, raumName: f.raumName, name: f.name });
      continue;
    }
    f.aufbau.forEach((s, i) => {
      let e = sammel.get(s.materialId);
      if (!e) sammel.set(s.materialId, (e = { positionen: [], verlege: [] }));
      const v = f.verlegeErgebnisse?.[i];
      e.positionen.push({
        flaecheId: f.id,
        raumName: f.raumName,
        flaechenName: f.name,
        art: f.art,
        schichtIndex: i,
        netto_m2: f.netto_m2,
        dicke_mm: s.dicke_mm,
        volumen_m3: (f.netto_m2 * s.dicke_mm) / 1000,
        ausVerlegeplan: false,
      });
      e.verlege.push(v);
    });
  }

  const materialien: MaterialMenge[] = [];
  for (const [id, e] of sammel) {
    const m = material(id);
    const art = m?.verlegeart ?? null;
    const netto_m2 = e.positionen.reduce((s, p) => s + p.netto_m2, 0);
    const volumen_m3 = e.positionen.reduce((s, p) => s + p.volumen_m3, 0);
    const hinweise: string[] = [];
    const mengen: Menge[] = [];
    const nichtBerechnet: NichtBerechnet[] = [];
    if (!m) hinweise.push("Material fehlt in der Bibliothek");
    else if (art == null) hinweise.push("Keine Verlegeart hinterlegt – nur m² und m³");

    // Verschnittzuschlag
    const eingestellt = optionen.verschnitt_prozent?.[id];
    const ausMaterial = m?.verarbeitung?.verschnitt_prozent;
    let verschnitt_prozent = 0;
    let verschnittQuelle: MaterialMenge["verschnittQuelle"] = "keine";
    if (istZahl(eingestellt)) {
      verschnitt_prozent = eingestellt;
      verschnittQuelle = "eingestellt";
    } else if (istZahl(ausMaterial)) {
      verschnitt_prozent = ausMaterial;
      verschnittQuelle = "material";
    } else {
      const vorgabe = art === "platten" ? optionen.verschnitt_vorgabe?.platten : optionen.verschnitt_vorgabe?.uebrige;
      if (istZahl(vorgabe)) {
        verschnitt_prozent = vorgabe;
        verschnittQuelle = "vorgabe";
      } else hinweise.push("kein Zuschlag hinterlegt");
    }
    const zu = 1 + verschnitt_prozent / 100;
    const brutto_m2 = netto_m2 * zu;

    const massiv = art !== "lattung" && art !== "profil";
    mengen.push({ einheit: "m2", wert: brutto_m2, herkunft: "flaeche", mitVerschnitt: true, hinweis: null });

    // Volumen
    let bedarf_m3 = volumen_m3 * zu;
    if (massiv) {
      let hinweis: string | null = null;
      if (art === "schuettung") {
        const verd = m?.verarbeitung?.verdichtung_prozent;
        if (istZahl(verd)) {
          bedarf_m3 *= 1 + verd / 100;
          hinweis = `mit ${verd} % Verdichtung`;
        } else hinweis = "ohne Verdichtungszuschlag (keiner hinterlegt)";
      }
      mengen.push({ einheit: "m3", wert: bedarf_m3, herkunft: "flaeche", mitVerschnitt: true, hinweis });
    }

    // Gewicht – nur mit Rohdichte als Einzelwert.
    if (m && massiv) {
      if (istZahl(m.rohdichte_kg_m3)) {
        mengen.push({
          einheit: "kg",
          wert: m.rohdichte_kg_m3 * volumen_m3 * zu,
          herkunft: "rohdichte",
          mitVerschnitt: true,
          hinweis: art === "schuettung" ? "Rohdichte × eingebautes Volumen, ohne Verdichtungszuschlag" : null,
        });
      } else if (istZahl(m["rohdichte_min_kg_m3"]) || istZahl(m["rohdichte_max_kg_m3"])) {
        nichtBerechnet.push({ einheit: "kg", grund: "Rohdichte nur als Bereich, bitte Wert wählen" });
      } else nichtBerechnet.push({ einheit: "kg", grund: "Rohdichte fehlt" });
    }

    let massgeblich: MengenEinheit = "m2";
    let plattenKauf: PlattenKauf | undefined;

    if (m && art === "platten") {
      let plan = 0;
      let restNetto = 0;
      let restVolumen = 0;
      let planPositionen = 0;
      let planNetto = 0;
      let gekauft_m2 = 0;
      let gekauft_m3 = 0;
      let massFehlt = false;
      const platten: PlattenKauf["platten"] = [];
      const l = m.format?.l_mm;
      const b = m.format?.b_mm;
      const formatDa = istZahl(l) && istZahl(b) && l > 0 && b > 0;
      e.positionen.forEach((p, i) => {
        const v = e.verlege[i];
        if (v?.art === "platten") {
          plan += v.platten_stueck;
          p.ausVerlegeplan = true;
          planPositionen++;
          planNetto += p.netto_m2;
          // Plattenfläche: Liefermaß (Format des Materials), sonst das Maß des Plans.
          const pl = v.platte_mm;
          const mass: { l_mm: number; b_mm: number; quelle: "format" | "plan" } | null = formatDa
            ? { l_mm: l as number, b_mm: b as number, quelle: "format" }
            : pl && istZahl(pl.l_mm) && istZahl(pl.b_mm) && pl.l_mm > 0 && pl.b_mm > 0
              ? { l_mm: pl.l_mm, b_mm: pl.b_mm, quelle: "plan" }
              : null;
          if (!mass) {
            massFehlt = true;
            return;
          }
          const a = (v.platten_stueck * mass.l_mm * mass.b_mm) / 1e6;
          gekauft_m2 += a;
          gekauft_m3 += (a * p.dicke_mm) / 1000;
          const gleich = platten.find((x) => x.l_mm === mass.l_mm && x.b_mm === mass.b_mm && x.quelle === mass.quelle);
          if (gleich) gleich.stueck += v.platten_stueck;
          else platten.push({ stueck: v.platten_stueck, ...mass });
        } else {
          restNetto += p.netto_m2;
          restVolumen += p.volumen_m3;
        }
      });

      // Mit Verlegeplan: m², m³ und kg nach gekauften Platten (Flächen ohne Plan daneben mit Zuschlag).
      const de = (x: number, stellen = 2): string => x.toFixed(stellen).replace(".", ",");
      const ohnePlanText =
        `ohne Verlegeplan: Netto ${de(restNetto)} m²` + (verschnitt_prozent !== 0 ? ` + ${de(verschnitt_prozent, 1)} % Verschnitt = ${de(restNetto * zu)} m²` : " (kein Verschnittzuschlag)");
      if (planPositionen === 0) {
        plattenKauf = { status: "ohne-plan", planStueck: 0, planNetto_m2: 0, planGekauft_m2: 0, ohnePlanNetto_m2: restNetto, platten: [], text: ohnePlanText };
      } else {
        const teils = restNetto > 1e-9;
        const setze = (einheit: MengenEinheit, neu: Menge | null, grund: string): void => {
          const i = mengen.findIndex((x) => x.einheit === einheit);
          if (neu) {
            if (i >= 0) mengen[i] = neu;
            else mengen.push(neu);
          } else {
            if (i >= 0) mengen.splice(i, 1);
            if (!nichtBerechnet.some((x) => x.einheit === einheit)) nichtBerechnet.push({ einheit, grund });
          }
        };
        const herkunft: MengenHerkunft = teils ? "teils-verlegeplan" : "verlegeplan";
        let text: string;
        if (massFehlt) {
          const grund = "Plattenmaß fehlt (kein Format am Material, kein Maß im Verlegeplan) – gekaufte Fläche nicht berechenbar";
          text = `nach Verlegeplan: ${plan} Platten, ${grund}; Netto ${de(planNetto)} m²`;
          const hatKg = mengen.some((x) => x.einheit === "kg");
          setze("m2", null, grund);
          setze("m3", null, grund);
          if (hatKg) setze("kg", null, grund);
        } else {
          const teile = platten.map(
            (x) => `${x.stueck} Platten × ${x.l_mm} × ${x.b_mm} mm (${x.quelle === "format" ? "Liefermaß: Format des Materials" : "Maß des Verlegeplans, kein Format am Material"})`,
          );
          text = `nach Verlegeplan: ${teile.join(" + ")} = ${de(gekauft_m2)} m² gekauft; Netto ${de(planNetto)} m²`;
          const hinweis = teils ? `${text}; dazu ${ohnePlanText}` : text;
          setze("m2", { einheit: "m2", wert: gekauft_m2 + restNetto * zu, herkunft, mitVerschnitt: teils, hinweis }, "");
          setze("m3", { einheit: "m3", wert: gekauft_m3 + restVolumen * zu, herkunft, mitVerschnitt: teils, hinweis: "gekaufte Plattenfläche × Schichtdicke" }, "");
          if (istZahl(m.rohdichte_kg_m3)) {
            setze(
              "kg",
              { einheit: "kg", wert: m.rohdichte_kg_m3 * (gekauft_m3 + restVolumen * zu), herkunft: "rohdichte", mitVerschnitt: teils, hinweis: "Rohdichte × gekaufte Plattenfläche × Schichtdicke" },
              "",
            );
          }
        }
        plattenKauf = {
          status: teils ? "teils" : "plan",
          planStueck: plan,
          planNetto_m2: planNetto,
          planGekauft_m2: massFehlt ? null : gekauft_m2,
          ohnePlanNetto_m2: restNetto,
          platten,
          text: teils ? `${text}; dazu ${ohnePlanText}` : text,
        };
      }
      if (restNetto <= 1e-9) {
        mengen.push({ einheit: "stueck", wert: plan, herkunft: "verlegeplan", mitVerschnitt: false, hinweis: null });
        massgeblich = "stueck";
      } else if (istZahl(l) && istZahl(b) && l > 0 && b > 0) {
        const geschaetzt = Math.ceil((restNetto * zu) / ((l * b) / 1e6) - 1e-9);
        mengen.push({
          einheit: "stueck",
          wert: plan + geschaetzt,
          herkunft: plan > 0 ? "teils-verlegeplan" : "ueberschlaegig",
          mitVerschnitt: true,
          hinweis:
            plan > 0
              ? `${plan} Stück aus Verlegeplan, ${geschaetzt} Stück überschlägig aus Fläche und Format`
              : "überschlägig aus Fläche und Format, ohne Verlegeplan",
        });
        massgeblich = "stueck";
      } else {
        nichtBerechnet.push({
          einheit: "stueck",
          grund: plan > 0 ? "Format fehlt (für Flächen ohne Verlegeplan)" : "Format fehlt",
        });
      }
    } else if (m && (art === "lattung" || art === "profil")) {
      let plan_m = 0;
      let planStueck: number | null = 0;
      let restNetto = 0;
      e.positionen.forEach((p, i) => {
        const v = e.verlege[i];
        if (v?.art === "lattung") {
          plan_m += v.laenge_m;
          p.ausVerlegeplan = true;
          if (planStueck != null && istZahl(v.lieferlaengen_stueck)) planStueck += v.lieferlaengen_stueck;
          else planStueck = null;
        } else {
          restNetto += p.netto_m2;
          planStueck = null;
        }
      });
      const a = m.verarbeitung?.achsabstand_mm;
      if (restNetto <= 1e-9) {
        mengen.push({ einheit: "m", wert: plan_m * zu, herkunft: "verlegeplan", mitVerschnitt: true, hinweis: null });
        massgeblich = "m";
        if (planStueck != null) {
          mengen.push({
            einheit: "stueck",
            wert: planStueck,
            herkunft: "verlegeplan",
            mitVerschnitt: false,
            hinweis: "Lieferlängen aus dem Verlegeplan",
          });
        }
      } else if (istZahl(a) && a > 0) {
        const geschaetzt = restNetto / (a / 1000);
        mengen.push({
          einheit: "m",
          wert: (plan_m + geschaetzt) * zu,
          herkunft: plan_m > 0 ? "teils-verlegeplan" : "ueberschlaegig",
          mitVerschnitt: true,
          hinweis: "überschlägig aus Fläche / Achsabstand, ohne Randlatten",
        });
        massgeblich = "m";
      } else nichtBerechnet.push({ einheit: "m", grund: "Achsabstand fehlt" });
    } else if (m && art === "stein") {
      const l = m.format?.l_mm;
      const b = m.format?.b_mm;
      const fuge = m.verarbeitung?.fuge_mm;
      const fehlt: string[] = [];
      if (!istZahl(l) || l <= 0) fehlt.push("Länge");
      if (!istZahl(b) || b <= 0) fehlt.push("Breite");
      if (!istZahl(fuge)) fehlt.push("Fuge");
      if (fehlt.length === 0) {
        const jeStein_m2 = (((l as number) + (fuge as number)) * ((b as number) + (fuge as number))) / 1e6;
        const dicken = m.format?.dicken_mm ?? [];
        const fremd = e.positionen.some((p) => dicken.length > 0 && !dicken.includes(p.dicke_mm));
        mengen.push({
          einheit: "stueck",
          wert: Math.ceil(brutto_m2 / jeStein_m2 - 1e-9),
          herkunft: "ueberschlaegig",
          mitVerschnitt: true,
          hinweis: fremd
            ? "überschlägig aus Fläche, Format und Fuge; Schichtdicke entspricht keiner hinterlegten Steindicke"
            : "überschlägig aus Fläche, Format und Fuge",
        });
        massgeblich = "stueck";
      } else nichtBerechnet.push({ einheit: "stueck", grund: `${fehlt.join(", ")} fehlt` });
    } else if (art === "schuettung" || art === "masse") massgeblich = "m3";

    // Ergiebigkeit (Masse, Anstrich – und überall, wo eine hinterlegt ist)
    if (m?.ergiebigkeit && (m.ergiebigkeit.wert != null || m.ergiebigkeit.einheit != null || m.ergiebigkeit.min != null || m.ergiebigkeit.max != null)) {
      const g = leseErgiebigkeitEinheit(m.ergiebigkeit.einheit);
      const w = m.ergiebigkeit.wert;
      if (!g) {
        hinweise.push(`Einheit der Ergiebigkeit nicht auswertbar (${m.ergiebigkeit.einheit ?? "keine Einheit"})`);
      } else if (!istZahl(w) || w <= 0) {
        nichtBerechnet.push({
          einheit: g.einheit,
          grund:
            istZahl(m.ergiebigkeit.min) || istZahl(m.ergiebigkeit.max)
              ? "Ergiebigkeit nur als Bereich, bitte Wert wählen"
              : "Ergiebigkeit ohne Wert",
        });
      } else if (!mengen.some((x) => x.einheit === g.einheit) || g.einheit === "kg") {
        const wert =
          g.art === "je-m2"
            ? w * brutto_m2
            : g.art === "je-m2-mm"
              ? w * volumen_m3 * 1000 * zu
              : g.art === "je-m3"
                ? w * volumen_m3 * zu
                : brutto_m2 / w;
        const neu: Menge = {
          einheit: g.einheit,
          wert: wert * g.faktor,
          herkunft: "ergiebigkeit",
          mitVerschnitt: true,
          hinweis: `aus Ergiebigkeit ${String(w).replace(".", ",")} ${m.ergiebigkeit.einheit}`,
        };
        // Eine Ergiebigkeit in kg geht der Rechnung über die Rohdichte vor.
        const i = mengen.findIndex((x) => x.einheit === g.einheit);
        if (i >= 0) mengen[i] = neu;
        else mengen.push(neu);
        const j = nichtBerechnet.findIndex((x) => x.einheit === g.einheit);
        if (j >= 0) nichtBerechnet.splice(j, 1);
        if (art === "masse" || art === "anstrich") massgeblich = g.einheit;
      }
    }

    // Verteilung auf Räume
    const raeume: RaumAnteil[] = [];
    for (const p of e.positionen) {
      let r = raeume.find((x) => x.raumName === p.raumName);
      if (!r) raeume.push((r = { raumName: p.raumName, netto_m2: 0, volumen_m3: 0 }));
      r.netto_m2 += p.netto_m2;
      r.volumen_m3 += p.volumen_m3;
    }

    materialien.push({
      materialId: id,
      name: m?.name ?? id,
      bekannt: !!m,
      verlegeart: art,
      netto_m2,
      dicken_mm: [...new Set(e.positionen.map((p) => p.dicke_mm))].sort((x, y) => x - y),
      volumen_m3,
      verschnitt_prozent,
      verschnittQuelle,
      brutto_m2,
      mengen,
      massgeblich,
      nichtBerechnet,
      raeume,
      positionen: e.positionen,
      hinweise,
      ...(plattenKauf ? { plattenKauf } : {}),
    });
  }
  materialien.sort((a, b) => a.name.localeCompare(b.name, "de") || a.materialId.localeCompare(b.materialId));
  return { materialien, ohneAufbau, flaechen_m2 };
}

/** Text für die Anzeige, z. B. "23 Stück" oder "4,50 m³". */
export function mengeText(m: Menge): string {
  const stellen = m.einheit === "stueck" ? 0 : m.einheit === "m3" ? 3 : 2;
  return `${m.wert.toFixed(stellen).replace(".", ",")} ${EINHEIT_NAME[m.einheit]}`;
}

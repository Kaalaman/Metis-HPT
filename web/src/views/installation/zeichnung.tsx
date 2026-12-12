/**
 * Darstellung der Installationselemente als SVG (rein zeichnend, ohne eigene
 * Zeigerereignisse – getroffen wird geometrisch über `treffe` in logik.ts).
 * Die Gewerkfarbe kommt über die CSS-Variable `--gf` der umgebenden Gruppe.
 */
import { useMemo } from "preact/hooks";
import type { Punkt } from "../../../../shared/installation/geo.ts";
import { SYMBOLE, type Fuellung, type SymbolForm } from "../../../../shared/installation/katalog.ts";
import { INST_HEIZKREIS, INST_LEITUNG, INST_PUNKT, type InstElement, type InstHeizkreisData } from "../../../../shared/installation/model.ts";
import { heizkreisRechnen, heizkreisZuleitungen, leitungsRohre, ROHR_ROLLE_KURZ, type Rohrweg } from "../../../../shared/installation/rechnen.ts";
import { leitungsQuerschnitt, type LeitungsQuerschnitt } from "../../../../shared/installation/mass.ts";
import { materialVon } from "../bibliothek/index.tsx";
import type { Peer } from "../../../../shared/protocol.ts";
import { artVonElement, elementName, stuetzpunkte, svgPunkte, symbolTransform } from "./logik.ts";

function fuellung(f: Fuellung | undefined): { fill: string; "fill-opacity"?: number } {
  if (f === "flaeche") return { fill: "var(--surface)" };
  if (f === "gewerk") return { fill: "var(--gf)" };
  if (f === "gewerk_hell") return { fill: "var(--gf)", "fill-opacity": 0.18 };
  return { fill: "none" };
}

function Form(p: { f: SymbolForm }) {
  const f = p.f;
  if (f.form === "kreis") return <circle cx={f.cx} cy={f.cy} r={f.r} {...fuellung(f.fuellung)} />;
  if (f.form === "rechteck") return <rect x={f.x} y={f.y} width={f.b} height={f.h} rx={f.rx ?? 0} {...fuellung(f.fuellung)} />;
  if (f.form === "linie") return <line x1={f.x1} y1={f.y1} x2={f.x2} y2={f.y2} stroke-dasharray={f.gestrichelt ? "7 5" : undefined} />;
  return <path d={f.d} {...fuellung(f.fuellung)} />;
}

/** Symbol aus dem Katalog im Feld −20 … 20. Unbekannte Kennung: schlichter Kreis mit Fragezeichen. */
export function SymbolBild(p: { symbol: string }) {
  const formen = SYMBOLE[p.symbol];
  return (
    <g class="inst-sym">
      {formen ? (
        formen.map((f, i) => <Form key={i} f={f} />)
      ) : (
        <>
          <circle cx={0} cy={0} r={12} fill="var(--surface)" stroke-dasharray="4 3" />
          <text class="inst-sym-unbekannt" text-anchor="middle" y={6}>
            ?
          </text>
        </>
      )}
    </g>
  );
}

/** Symbol als kleines Bild für Werkzeugleiste und Listen. */
export function SymbolIcon(p: { symbol: string; farbe: string }) {
  return (
    <svg class="inst-ico" viewBox="-22 -22 44 44" aria-hidden="true" style={{ "--gf": `var(${p.farbe})` }}>
      <SymbolBild symbol={p.symbol} />
    </svg>
  );
}

function heizkreisBild(d: InstHeizkreisData): { teile: Punkt[][]; zuleitung: Rohrweg[] } {
  const e = heizkreisRechnen({ ...d, zuleitung: d.zuleitung ?? [] });
  const teile = e.ok ? e.teile : [];
  return { teile, zuleitung: heizkreisZuleitungen({ ...d, zuleitung: d.zuleitung ?? [] }, teile) };
}

/** Mitte des ersten Stücks mit Länge im Plan und dessen Index; null ohne ein solches. */
function stueckMitte(punkte: readonly Punkt[]): { m: Punkt; i: number } | null {
  for (let i = 1; i < punkte.length; i++) {
    const a = punkte[i - 1]!;
    const b = punkte[i]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-6) return { m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, i };
  }
  return null;
}

/**
 * Kennzeichen VL/RL eines Rohrpaars in fester Bildschirmgröße, an der Mitte des ersten
 * Stücks auf der Außenseite des jeweiligen Rohrs (weg von der Mitte `achse`). Liegen beide
 * Rohre aufeinander (kein Abstand), steht nur „VL/RL“ über der Linie.
 */
function RohrMarken(p: { rohre: readonly Rohrweg[]; achse: readonly Punkt[]; px: number }) {
  const ABSTAND_PX = 10;
  const marken = p.rohre.flatMap((r) => {
    const s = r.rolle ? stueckMitte(r.punkte) : null;
    if (!s || !r.rolle) return [];
    const a = p.achse[s.i - 1];
    const b = p.achse[s.i];
    const mitte = a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : s.m;
    const l = Math.hypot(s.m.x - mitte.x, s.m.y - mitte.y);
    const v = l > 1e-6 ? { x: (s.m.x - mitte.x) / l, y: (s.m.y - mitte.y) / l } : { x: 0, y: -1 };
    return [{ m: s.m, v, text: ROHR_ROLLE_KURZ[r.rolle], aufLinie: l <= 1e-6 }];
  });
  const [x, y] = marken;
  const liste = x && y && x.aufLinie && y.aufLinie ? [{ ...x, text: `${x.text}/${y.text}` }] : marken;
  return (
    <>
      {liste.map((k) => (
        <g key={k.text} transform={`translate(${k.m.x} ${k.m.y}) scale(${p.px})`}>
          <text class="inst-rohr-marke" x={k.v.x * ABSTAND_PX} y={k.v.y * ABSTAND_PX}>
            {k.text}
          </text>
        </g>
      ))}
    </>
  );
}

export interface ElementBildProps {
  el: InstElement;
  zoom: number;
  sel: boolean;
  /** Andere Personen, die dieses Element ausgewählt haben. */
  fremd: readonly Peer[];
}

/** Ein Installationselement in Modellkoordinaten. */
export function ElementBild(p: ElementBildProps) {
  const { el, zoom, sel } = p;
  const klasse = "it inst-el" + (sel ? " sel" : "");
  const fremdFarbe = p.fremd[0]?.color;
  const fremdName = p.fremd.map((f) => f.name).join(", ");
  const px = 1 / zoom;

  if (el.type === INST_PUNKT) {
    const art = artVonElement(el);
    return (
      <g class={klasse}>
        <title>{elementName(el)}</title>
        <g transform={symbolTransform(el.data, zoom)}>
          {fremdFarbe ? <circle class="inst-fremd inst-fremd-kreis" cx={0} cy={0} r={25} style={{ stroke: fremdFarbe }} /> : null}
          <circle class="halo" cx={0} cy={0} r={26} />
          <SymbolBild symbol={art?.symbol ?? ""} />
        </g>
        {fremdFarbe ? <FremdName x={el.data.x} y={el.data.y} px={px} farbe={fremdFarbe} name={fremdName} /> : null}
      </g>
    );
  }

  if (el.type === INST_LEITUNG) {
    const punkte = svgPunkte(el.data.punkte);
    const anfang = el.data.punkte[0];
    const q = leitungsQuerschnitt(materialVon(el.data.materialId), el.data.lage);
    // Rohrpaar (FBH-Zuleitung): Vorlauf und Rücklauf neben dem Linienzug, dieser als Mitte gestrichelt.
    const rohre = leitungsRohre(el.data);
    const paar = rohre.length > 1;
    const klasseLinie = "inst-leitung" + (artVonElement(el)?.gestrichelt ? " gestrichelt" : "") + (paar ? " paar" : "");
    return (
      <g class={klasse}>
        <title>{elementName(el)}</title>
        {fremdFarbe ? <polyline class="inst-fremd inst-fremd-linie" points={punkte} style={{ stroke: fremdFarbe }} /> : null}
        {sel ? <polyline class="inst-halo-linie" points={punkte} /> : null}
        {q ? rohre.map((r, i) => <Band key={"b" + i} punkte={svgPunkte(r.punkte)} q={q} />) : null}
        {paar ? <polyline class="inst-achse" points={punkte} /> : null}
        {rohre.map((r, i) => (
          <polyline key={"l" + i} class={klasseLinie} points={paar ? svgPunkte(r.punkte) : punkte} />
        ))}
        {paar ? <RohrMarken rohre={rohre} achse={el.data.punkte} px={px} /> : null}
        {fremdFarbe && anfang ? <FremdName x={anfang.x} y={anfang.y} px={px} farbe={fremdFarbe} name={fremdName} /> : null}
      </g>
    );
  }

  return <HeizkreisBild {...p} klasse={klasse} />;
}

/**
 * Leitung in echter Breite (Modellmaß, skaliert mit dem Zoom): Dämmung blass, Rohr bzw. Kanal
 * kräftiger; runde Leitungen mit runden, eckige mit spitzen Ecken. Die Mittellinie liegt darüber.
 */
function Band(p: { punkte: string; q: LeitungsQuerschnitt; klasse?: string }) {
  const rund = p.q.querschnitt === "rund";
  const stil = (breite: number) => ({ strokeWidth: breite, strokeLinejoin: rund ? "round" : "miter", strokeLinecap: rund ? "round" : "butt" }) as const;
  return (
    <>
      {p.q.daemmung_cm > 0 ? <polyline class={"inst-band-daemmung " + (p.klasse ?? "")} points={p.punkte} style={stil(p.q.breite_cm)} /> : null}
      <polyline class={"inst-band " + (p.klasse ?? "")} points={p.punkte} style={stil(p.q.kern_breite_cm)} />
    </>
  );
}

function HeizkreisBild(p: ElementBildProps & { klasse: string }) {
  const el = p.el;
  if (el.type !== INST_HEIZKREIS) return null;
  const d = el.data;
  const bild = useMemo(() => heizkreisBild(d), [d]);
  const fremdFarbe = p.fremd[0]?.color;
  const px = 1 / p.zoom;
  const ecke = d.flaeche[0];
  // Rohr in echter Breite, wenn das Material ein Leitungsmaß hat.
  const q = leitungsQuerschnitt(materialVon(d.materialId));
  return (
    <g class={p.klasse}>
      <title>{elementName(el)}</title>
      <polygon class="inst-hk-flaeche" points={svgPunkte(d.flaeche)} style={fremdFarbe ? { stroke: fremdFarbe } : undefined} />
      {q
        ? [...bild.teile, ...bild.zuleitung.map((z) => z.punkte)].map((t, i) => <Band key={"b" + i} punkte={svgPunkte(t)} q={q} klasse="inst-band-hk" />)
        : null}
      {bild.teile.map((t, i) => (
        <polyline key={i} class="inst-hk-rohr" points={svgPunkte(t)} />
      ))}
      {bild.zuleitung.map((t, i) => (
        <polyline key={"z" + i} class="inst-hk-zuleitung" points={svgPunkte(t.punkte)} />
      ))}
      {/* VL/RL nur an der gezeichneten Zuleitung mit Abstand; die geraden Stücke zum Anschluss sind ohnehin getrennt. */}
      {(d.zuleitung ?? []).length >= 2 && bild.zuleitung.length > 1 ? <RohrMarken rohre={bild.zuleitung} achse={d.zuleitung} px={px} /> : null}
      {d.anschluss ? <circle class="inst-hk-anschluss" cx={d.anschluss.x} cy={d.anschluss.y} r={5 * px} /> : null}
      {fremdFarbe && ecke ? <FremdName x={ecke.x} y={ecke.y} px={px} farbe={fremdFarbe} name={p.fremd.map((f) => f.name).join(", ")} /> : null}
    </g>
  );
}

function FremdName(p: { x: number; y: number; px: number; farbe: string; name: string }) {
  return (
    <g transform={`translate(${p.x} ${p.y}) scale(${p.px})`}>
      <text class="inst-fremd-name" x={16} y={-16} style={{ fill: p.farbe }}>
        {p.name}
      </text>
    </g>
  );
}

/** Griffe (Stützpunkte) eines ausgewählten Elements in fester Bildschirmgröße. */
export function Griffe(p: { el: InstElement; zoom: number }) {
  const g = 4 / p.zoom;
  return (
    <g class="inst-griffe">
      {stuetzpunkte(p.el).map((s) => (
        <rect
          key={s.teil + s.index}
          class={"inst-griff" + (s.teil === "anschluss" ? " rund" : "")}
          x={s.punkt.x - g}
          y={s.punkt.y - g}
          width={2 * g}
          height={2 * g}
          rx={s.teil === "anschluss" ? g : 0}
        />
      ))}
    </g>
  );
}

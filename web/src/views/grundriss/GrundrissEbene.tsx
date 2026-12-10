import { symbolPfad } from "../../../../shared/einrichtung.ts";
import { useMemo } from "preact/hooks";
import {
  abstand,
  add,
  cross,
  einheit,
  massIstwert,
  mitte,
  mul,
  normale,
  objektWinkelAbsolut,
  oeffnungenGeometrie,
  sub,
  wandKoerper,
  type BedingungArt,
  type BedingungElement,
  type MassElement,
  type ObjektElement,
  type OeffnungElement,
  type OeffnungGeometrie,
  type Polygon,
  type Sketch,
  type Vec,
} from "../../../../shared/sketch/index.ts";
import { fmt, fmtEingabe } from "../../ui/zahl.ts";
import { raeumeAus, type RaumInfo } from "./daten.ts";
import { massBild } from "./masslage.ts";
import { Fest } from "./Zeichenflaeche.tsx";
import { laengeKurz } from "../../ui/einheit.ts";

/**
 * Zeichnet den Grundriss eines Geschosses rein darstellend aus einer Skizze:
 * Räume, Wandkörper mit Öffnungen, Objekte, Hilfslinien, Maße, Bedingungen,
 * Punkte und Beschriftung. Gehört in den Modell-Bereich einer `Zeichenflaeche`.
 *
 * Interaktion macht die Ebene nicht selbst: Jedes anklickbare Teil trägt
 * `data-id` (Element-id; bei unbenannten Räumen "raum:<Schlüssel>") und
 * `data-art` ("raum", "wand", "hilfslinie", "punkt", "oeffnung", "objekt",
 * "drehgriff", "mass", "bedingung"); `trefferVon(ev.target)` liest beides.
 *
 * Mit `unterlage` erscheint der Grundriss blass und ohne Zeigerereignisse,
 * nur Räume, Wände, Öffnungen, Objekte und Beschriftung (für die Installation).
 */

export interface FremdeAuswahl {
  name: string;
  color: string;
}

export interface Sichtbar {
  punkte: boolean;
  masse: boolean;
  bedingungen: boolean;
  hilfslinien: boolean;
  beschriftung: boolean;
  objekte: boolean;
}

export interface GrundrissEbeneProps {
  skizze: Sketch;
  /** Pixel je cm der Zeichenfläche (`ansicht.zoom.value`). */
  zoom: number;
  /** Erkannte Räume; ohne Angabe aus der Skizze berechnet. */
  raeume?: readonly RaumInfo[];
  /** Blass und nicht anklickbar, als Hintergrund für andere Ansichten. */
  unterlage?: boolean;
  /** Ausgewählte ids (Elemente und Raum-Kennungen). */
  auswahl?: ReadonlySet<string>;
  /** Bedingungen/Maße, die als fehlerhaft hervorgehoben werden. */
  hervorgehoben?: ReadonlySet<string>;
  /** Auswahl anderer Personen: Element-id → wer. */
  fremd?: ReadonlyMap<string, readonly FremdeAuswahl[]>;
  zeige?: Partial<Sichtbar>;
}

export interface Treffer {
  id: string;
  art: string;
}

/** Welches Teil des Grundrisses liegt unter dem Ereignisziel? */
export function trefferVon(ziel: EventTarget | null): Treffer | null {
  const el = ziel instanceof Element ? ziel.closest("[data-id]") : null;
  const id = el?.getAttribute("data-id");
  const art = el?.getAttribute("data-art");
  return id && art ? { id, art } : null;
}

const pts = (poly: readonly Vec[]): string => poly.map((p) => `${p.x},${p.y}`).join(" ");

export const BEDINGUNG_ZEICHEN: Record<BedingungArt, string> = {
  waagrecht: "—",
  senkrecht: "|",
  parallel: "∥",
  rechtwinklig: "⊥",
  deckungsgleich: "◎",
  punkt_auf_linie: "∈",
  gleich_lang: "=",
  mittig: "◇",
  symmetrisch: "⋈",
  fest: "⊗",
};

const BEDINGUNG_NAME: Record<BedingungArt, string> = {
  waagrecht: "waagrecht",
  senkrecht: "senkrecht",
  parallel: "parallel",
  rechtwinklig: "rechtwinklig",
  deckungsgleich: "deckungsgleich",
  punkt_auf_linie: "Punkt auf Linie",
  gleich_lang: "gleich lang",
  mittig: "mittig",
  symmetrisch: "symmetrisch",
  fest: "fest",
};

/** Tür (Blatt und Aufschlagbogen) oder Fenster in der Wand. Auch für die Vorschau beim Absetzen. */
export function OeffnungBild(p: { g: OeffnungGeometrie; art: "tuer" | "fenster"; klasse?: string; id?: string; titel?: string }) {
  const [p0, p1, p2, p3] = p.g.polygon as [Vec, Vec, Vec, Vec];
  const a = p.g.aufschlag;
  const daten = p.id ? { "data-id": p.id, "data-art": "oeffnung" } : {};
  return (
    <g class={"gr-oeff" + (p.klasse ? " " + p.klasse : "")} {...daten}>
      <polygon class="gr-oeff-loch" points={pts(p.g.polygon)}>
        {p.titel ? <title>{p.titel}</title> : null}
      </polygon>
      <path class="gr-oeff-laibung" d={`M${p0.x} ${p0.y}L${p3.x} ${p3.y}M${p1.x} ${p1.y}L${p2.x} ${p2.y}`} />
      {p.art === "fenster" ? (
        <>
          <polygon class="gr-oeff-rahmen" points={pts(p.g.polygon)} />
          <line class="gr-oeff-glas" x1={(p0.x + p3.x) / 2} y1={(p0.y + p3.y) / 2} x2={(p1.x + p2.x) / 2} y2={(p1.y + p2.y) / 2} />
        </>
      ) : null}
      {a ? (
        <path
          class="gr-oeff-blatt"
          d={`M${a.scharnier.x} ${a.scharnier.y}L${a.offen.x} ${a.offen.y}A${a.radius} ${a.radius} 0 0 ${
            cross(sub(a.offen, a.scharnier), sub(a.zu, a.scharnier)) > 0 ? 1 : 0
          } ${a.zu.x} ${a.zu.y}`}
        />
      ) : null}
    </g>
  );
}

/** Möbel, Treppe, Kamin oder Schacht als gedrehtes Rechteck um seine Mitte. Auch für die Vorschau. */
export function ObjektBild(p: {
  art: ObjektElement["data"]["art"];
  x: number;
  y: number;
  breite: number;
  tiefe: number;
  winkel: number;
  zoom: number;
  name?: string;
  id?: string;
  sel?: boolean;
  klasse?: string;
  drehgriff?: boolean;
  /** Zeichen der Draufsicht (nur Möbel), siehe shared/einrichtung.ts. */
  symbol?: string;
}) {
  const b = p.breite;
  const t = p.tiefe;
  const linien: string[] = [];
  if (p.art === "moebel" && p.symbol) {
    const d = symbolPfad(p.symbol, b, t);
    if (d) linien.push(d);
  } else if (p.art === "treppe") {
    const n = Math.max(2, Math.round(t / 25));
    for (let i = 1; i < n; i++) {
      const y = -t / 2 + (i * t) / n;
      linien.push(`M${-b / 2} ${y}H${b / 2}`);
    }
  } else if (p.art === "kamin" || p.art === "schacht") {
    linien.push(`M${-b / 2} ${-t / 2}L${b / 2} ${t / 2}M${b / 2} ${-t / 2}L${-b / 2} ${t / 2}`);
  }
  const daten = p.id ? { "data-id": p.id, "data-art": "objekt" } : {};
  const griff = 22 / p.zoom;
  return (
    <g transform={`translate(${p.x} ${p.y}) rotate(${p.winkel})`} class={p.klasse}>
      <rect
        class={"obj gr-obj" + (p.sel ? " sel" : "")}
        {...daten}
        x={-b / 2}
        y={-t / 2}
        width={b}
        height={t}
        rx={p.art === "moebel" ? Math.min(8, b / 4, t / 4) : 0}
      >
        {p.name ? <title>{p.name}</title> : null}
      </rect>
      {linien.length ? <path class="gr-obj-linien" d={linien.join("")} /> : null}
      {p.drehgriff && p.id ? (
        <>
          <line class="gr-griff-linie" x1={0} y1={-t / 2} x2={0} y2={-t / 2 - griff} />
          <circle class="gr-drehgriff" data-id={p.id} data-art="drehgriff" cx={0} cy={-t / 2 - griff} r={5.5 / p.zoom}>
            <title>Drehen (rastet auf 15°, Alt setzt aus)</title>
          </circle>
        </>
      ) : null}
    </g>
  );
}

export function GrundrissEbene(p: GrundrissEbeneProps) {
  const s = p.skizze;
  const z = p.zoom;
  const u = p.unterlage === true;
  const zeige: Sichtbar = {
    punkte: !u,
    masse: !u,
    bedingungen: !u,
    hilfslinien: !u,
    beschriftung: true,
    objekte: true,
    ...p.zeige,
  };
  const koerper = useMemo(() => wandKoerper(s), [s]);
  const oeffnungen = useMemo(() => oeffnungenGeometrie(s), [s]);
  const raeume = useMemo(() => p.raeume ?? raeumeAus(s), [s, p.raeume]);
  const sel = (id: string): boolean => p.auswahl?.has(id) === true;
  const px = 1 / z;

  // Linien, die an einer hervorgehobenen (widersprüchlichen) Bedingung hängen.
  const konfliktGeometrie = new Set<string>();
  if (p.hervorgehoben?.size) {
    for (const id of p.hervorgehoben) {
      const refs = s.bedingungen.get(id)?.data.refs ?? s.masse.get(id)?.data.refs ?? [];
      for (const r of refs) konfliktGeometrie.add(r);
    }
  }

  const linien = [...s.linien.values()];
  const waende = linien.filter((l) => l.data.art === "wand" && koerper.has(l.id));
  const hilfslinien = linien.filter((l) => l.data.art === "hilfslinie");
  const enden = (id: string): { a: Vec; b: Vec } | null => {
    const l = s.linien.get(id);
    const a = l ? s.punkte.get(l.data.a) : undefined;
    const b = l ? s.punkte.get(l.data.b) : undefined;
    return a && b ? { a: { x: a.data.x, y: a.data.y }, b: { x: b.data.x, y: b.data.y } } : null;
  };

  /** Stelle, an der ein Element „sitzt“ (für Namen anderer Personen). */
  const anker = (id: string): Vec | null => {
    const pt = s.punkte.get(id);
    if (pt) return { x: pt.data.x, y: pt.data.y };
    const e = enden(id);
    if (e) return mitte(e.a, e.b);
    const o = s.objekte.get(id);
    if (o) return { x: o.data.x, y: o.data.y };
    const oe = oeffnungen.get(id);
    if (oe) return oe.mitte;
    const r = raeume.find((x) => x.id === id);
    if (r) return r.labelPunkt;
    const m = s.masse.get(id);
    if (m) return massBild(s, m.data)?.text ?? null;
    return null;
  };

  // ---------- Bedingungs-Symbole: je Linie bzw. Punkt nebeneinander aufgereiht
  const symbole: { b: BedingungElement; pos: Vec; key: string }[] = [];
  if (zeige.bedingungen) {
    const belegt = new Map<string, number>();
    const platz = (id: string): number => {
      const n = belegt.get(id) ?? 0;
      belegt.set(id, n + 1);
      return n;
    };
    for (const b of s.bedingungen.values()) {
      const linienRefs = b.data.refs.filter((r) => s.linien.has(r));
      const ziele = linienRefs.length > 0 && b.data.art !== "punkt_auf_linie" && b.data.art !== "mittig" ? linienRefs : b.data.refs.slice(0, 1);
      for (const ref of ziele) {
        const e = enden(ref);
        const k = platz(ref);
        if (e) {
          const d = einheit(sub(e.b, e.a));
          const seite = s.linien.get(ref)?.data.wand?.seite ?? -1;
          const lang = abstand(e.a, e.b);
          const entlang = Math.min(lang * 0.4, (k + 0.5) * 16 * px) * (k % 2 === 0 ? 1 : -1);
          symbole.push({ b, key: b.id + ref, pos: add(add(mitte(e.a, e.b), mul(d, entlang)), mul(normale(d), seite * 13 * px)) });
        } else {
          const pt = s.punkte.get(ref);
          if (pt) symbole.push({ b, key: b.id + ref, pos: { x: pt.data.x + (13 + k * 16) * px, y: pt.data.y - 13 * px } });
        }
      }
    }
  }

  const massText = (m: MassElement): string => {
    const wert = m.data.treibend ? m.data.wert : (massIstwert(s, m.data) ?? m.data.wert);
    const t = m.data.art === "winkel" ? fmtEingabe(wert, 1) + "°" : laengeKurz(wert, 1);
    return m.data.treibend ? t : `(${t})`;
  };

  const oeffnungTitel = (o: OeffnungElement): string => o.data.name || (o.data.art === "tuer" ? "Tür" : "Fenster");

  return (
    <g class={"gr" + (u ? " base" : "")}>
      {/* Räume */}
      {raeume.map((r) => (
        <polygon key={r.id} class={"room gr-raum" + (sel(r.id) ? " sel" : "")} data-id={r.id} data-art="raum" points={pts(r.polygon)} />
      ))}

      {/* Wandkörper: erst alle Umrisse, dann alle Füllungen – so verschwinden die Stoßfugen in den Ecken. */}
      <g class="gr-wand-umriss">
        {waende.map((w) => (
          <polygon key={w.id} points={pts(koerper.get(w.id)!.polygon)} />
        ))}
      </g>
      <g class="gr-wand-flaeche">
        {waende.map((w) => (
          <polygon key={w.id} class={sel(w.id) ? "sel" : ""} data-id={w.id} data-art="wand" points={pts(koerper.get(w.id)!.polygon)}>
            {w.data.wand?.name ? <title>{w.data.wand.name}</title> : null}
          </polygon>
        ))}
      </g>
      {!u
        ? waende.map((w) => {
            const g = koerper.get(w.id)!;
            const s2 = sel(w.id);
            return (
              <g key={w.id}>
                {s2 ? <polygon class="gr-wand-auswahl" points={pts(g.polygon)} /> : null}
                <line class={"gr-bezug" + (s2 ? " sel" : "")} x1={g.a.x} y1={g.a.y} x2={g.b.x} y2={g.b.y} />
              </g>
            );
          })
        : null}

      {/* Öffnungen */}
      {[...s.oeffnungen.values()].map((o) => {
        const g = oeffnungen.get(o.id);
        return g ? <OeffnungBild key={o.id} g={g} art={o.data.art} id={o.id} klasse={sel(o.id) ? "sel" : ""} titel={oeffnungTitel(o)} /> : null;
      })}

      {/* Hilfslinien */}
      {zeige.hilfslinien
        ? hilfslinien.map((l) => {
            const e = enden(l.id);
            if (!e) return null;
            return (
              <g key={l.id} data-id={l.id} data-art="hilfslinie" class="gr-hilf-gruppe">
                <line class="gr-treffer" x1={e.a.x} y1={e.a.y} x2={e.b.x} y2={e.b.y} />
                <line class={"gr-hilf" + (sel(l.id) ? " sel" : "")} x1={e.a.x} y1={e.a.y} x2={e.b.x} y2={e.b.y} />
              </g>
            );
          })
        : null}

      {/* Objekte */}
      {zeige.objekte
        ? [...s.objekte.values()].map((o) => (
            <ObjektBild
              key={o.id}
              id={o.id}
              art={o.data.art}
              name={o.data.name}
              symbol={o.data.symbol}
              x={o.data.x}
              y={o.data.y}
              breite={o.data.breite_cm}
              tiefe={o.data.tiefe_cm}
              winkel={objektWinkelAbsolut(s, o.data)}
              zoom={z}
              sel={sel(o.id)}
              drehgriff={!u && sel(o.id) && p.auswahl?.size === 1}
            />
          ))
        : null}

      {/* Hervorhebung bei Widerspruch */}
      {[...konfliktGeometrie].map((id) => {
        const e = enden(id);
        if (e) return <line key={"k" + id} class="gr-konflikt" x1={e.a.x} y1={e.a.y} x2={e.b.x} y2={e.b.y} />;
        const pt = s.punkte.get(id);
        return pt ? <circle key={"k" + id} class="gr-konflikt" cx={pt.data.x} cy={pt.data.y} r={8 * px} /> : null;
      })}

      {/* Maße */}
      {zeige.masse
        ? [...s.masse.values()].map((m) => {
            const bild = massBild(s, m.data);
            if (!bild) return null;
            const klasse =
              "gr-mass" + (m.data.treibend ? " treibend" : " anzeige") + (sel(m.id) ? " sel" : "") + (p.hervorgehoben?.has(m.id) ? " konflikt" : "");
            const text = massText(m);
            const breite = text.length * 7 + 8;
            if (bild.form === "bogen") {
              return (
                <g key={m.id} class={klasse} data-id={m.id} data-art="mass">
                  <path
                    class="gr-treffer"
                    d={`M${bild.von.x} ${bild.von.y}A${bild.radius} ${bild.radius} 0 0 ${bild.uhrzeiger ? 1 : 0} ${bild.bis.x} ${bild.bis.y}`}
                  />
                  <path
                    class="gr-mass-linie"
                    d={`M${bild.mitte.x} ${bild.mitte.y}L${bild.von.x} ${bild.von.y}A${bild.radius} ${bild.radius} 0 0 ${bild.uhrzeiger ? 1 : 0} ${bild.bis.x} ${bild.bis.y}Z`}
                  />
                  <Fest x={bild.text.x} y={bild.text.y} zoom={z}>
                    <rect class="gr-mass-feld" x={-breite / 2} y={-9} width={breite} height={18} rx={4} />
                    <text class="gr-mass-text" text-anchor="middle" y={4}>
                      {text}
                    </text>
                  </Fest>
                </g>
              );
            }
            const d = einheit(sub(bild.lb, bild.la));
            const n = einheit(sub(bild.la, bild.a));
            const ueber = abstand(bild.la, bild.a) > 1e-6 ? mul(n, 6 * px) : { x: 0, y: 0 };
            const strich = mul(add(d, normale(d)), 4.5 * px);
            return (
              <g key={m.id} class={klasse} data-id={m.id} data-art="mass">
                <line class="gr-treffer" x1={bild.la.x} y1={bild.la.y} x2={bild.lb.x} y2={bild.lb.y} />
                <path
                  class="gr-mass-linie"
                  d={
                    `M${bild.a.x} ${bild.a.y}L${bild.la.x + ueber.x} ${bild.la.y + ueber.y}` +
                    `M${bild.b.x} ${bild.b.y}L${bild.lb.x + ueber.x} ${bild.lb.y + ueber.y}` +
                    `M${bild.la.x} ${bild.la.y}L${bild.lb.x} ${bild.lb.y}` +
                    `M${bild.la.x - strich.x} ${bild.la.y - strich.y}L${bild.la.x + strich.x} ${bild.la.y + strich.y}` +
                    `M${bild.lb.x - strich.x} ${bild.lb.y - strich.y}L${bild.lb.x + strich.x} ${bild.lb.y + strich.y}`
                  }
                />
                <Fest x={bild.text.x} y={bild.text.y} zoom={z} winkel={bild.textWinkel}>
                  <rect class="gr-mass-feld" x={-breite / 2} y={-9} width={breite} height={18} rx={4} />
                  <text class="gr-mass-text" text-anchor="middle" y={4}>
                    {text}
                  </text>
                </Fest>
              </g>
            );
          })
        : null}

      {/* Bedingungen als kleine Symbole */}
      {symbole.map(({ b, pos, key }) => (
        <Fest key={key} x={pos.x} y={pos.y} zoom={z}>
          <g
            class={"gr-bed" + (b.data.auto ? " auto" : "") + (sel(b.id) ? " sel" : "") + (p.hervorgehoben?.has(b.id) ? " konflikt" : "")}
            data-id={b.id}
            data-art="bedingung"
          >
            <rect x={-7} y={-7} width={14} height={14} rx={4} />
            <text text-anchor="middle" y={3.5}>
              {BEDINGUNG_ZEICHEN[b.data.art]}
            </text>
            <title>{`Bedingung ${BEDINGUNG_NAME[b.data.art]}${b.data.auto ? " (automatisch gesetzt)" : ""}`}</title>
          </g>
        </Fest>
      ))}

      {/* Punkte als Griffe */}
      {zeige.punkte
        ? [...s.punkte.values()].map((pt) => (
            <g key={pt.id} data-id={pt.id} data-art="punkt" class={"gr-punkt" + (sel(pt.id) ? " sel" : "")}>
              <circle class="gr-treffer-flaeche" cx={pt.data.x} cy={pt.data.y} r={9 * px} />
              <circle class="gr-punkt-kern" cx={pt.data.x} cy={pt.data.y} r={(sel(pt.id) ? 5 : 3.2) * px} />
            </g>
          ))
        : null}

      {/* Auswahl anderer Personen */}
      {p.fremd
        ? [...p.fremd].map(([id, wer]) => {
            const erste = wer[0];
            const an = anker(id);
            if (!erste || !an) return null;
            const g = koerper.get(id);
            const o = s.objekte.get(id);
            const raum = raeume.find((x) => x.id === id);
            const e = enden(id);
            const oe = oeffnungen.get(id);
            let form = <circle cx={an.x} cy={an.y} r={10 * px} />;
            if (g) form = <polygon points={pts(g.polygon)} />;
            else if (e) form = <line x1={e.a.x} y1={e.a.y} x2={e.b.x} y2={e.b.y} />;
            else if (oe) form = <polygon points={pts(oe.polygon)} />;
            else if (raum) form = <polygon points={pts(raum.innenPolygon as Polygon)} />;
            else if (o) {
              form = (
                <rect
                  transform={`translate(${o.data.x} ${o.data.y}) rotate(${objektWinkelAbsolut(s, o.data)})`}
                  x={-o.data.breite_cm / 2}
                  y={-o.data.tiefe_cm / 2}
                  width={o.data.breite_cm}
                  height={o.data.tiefe_cm}
                />
              );
            }
            return (
              <g key={"f" + id} class="gr-fremd" style={{ stroke: erste.color }}>
                {form}
                <Fest x={an.x} y={an.y} zoom={z}>
                  <text class="gr-fremd-name" y={-13} text-anchor="middle" style={{ fill: erste.color }}>
                    {wer.map((w) => w.name).join(", ")}
                  </text>
                </Fest>
              </g>
            );
          })
        : null}

      {/* Beschriftung */}
      {zeige.beschriftung ? (
        <g class="gr-schrift">
          {raeume.map((r) => (
            <Fest key={r.id} x={r.labelPunkt.x} y={r.labelPunkt.y} zoom={z}>
              <text class={"gr-raumname" + (r.name ? "" : " leer")} text-anchor="middle" y={-3}>
                {r.anzeigeName}
              </text>
              <text class="gr-raumflaeche" text-anchor="middle" y={13}>
                {fmt(r.flaeche_m2, 2)} m²
              </text>
            </Fest>
          ))}
          {zeige.objekte
            ? [...s.objekte.values()].map((o) =>
                o.data.name && Math.max(o.data.breite_cm, o.data.tiefe_cm) * z > o.data.name.length * 7 + 10 && Math.min(o.data.breite_cm, o.data.tiefe_cm) * z > 18 ? (
                  <Fest
                    key={o.id}
                    x={o.data.x}
                    y={o.data.y}
                    zoom={z}
                    winkel={o.data.breite_cm >= o.data.tiefe_cm ? aufrecht(objektWinkelAbsolut(s, o.data)) : aufrecht(objektWinkelAbsolut(s, o.data) + 90)}
                  >
                    <text class="gr-objname" text-anchor="middle" y={4}>
                      {o.data.name}
                    </text>
                  </Fest>
                ) : null,
              )
            : null}
        </g>
      ) : null}
    </g>
  );
}

function aufrecht(grad: number): number {
  let w = ((grad % 360) + 360) % 360;
  if (w > 90 && w <= 270) w -= 180;
  return w;
}

import { pruefeAussparungen, randAbstand, RAND_NAME } from "../../../../shared/raum/aussparung.ts";
import type { AussparungData, FlaechenRand } from "../../../../shared/raum/model.ts";
import type { FlaecheInfo } from "../../modell/raumdaten.ts";
import { nutzerAussparungen } from "./daten.ts";
import { istHilfslinie, punkteText, UMRISS, z } from "./logik.ts";
import { laengenEinheit, laengeText, laengeZahl } from "../../ui/einheit.ts";
import {
  eingabe,
  FLAECHEN_WERKZEUGE,
  formVon,
  gewaehlt,
  gewaehlteEcke,
  massAnfang,
  massFormen,
  offen,
  px,
  rahmenVon,
  werkzeug,
  zeichenModus,
  ziehFang,
  ziehForm,
  ziehMeldung,
  ziel,
  type Treffer,
} from "./zeichnen.ts";

/**
 * Zeichen-Ebene der Flächenansicht: Vorschau beim Zeichnen einer Aussparung, Griffe und Maße der
 * gewählten Aussparung. Alles in Flächenkoordinaten (cm) auf der Zeichenfläche; Griffe und Schrift
 * haben feste Bildschirmgröße (`px`, wie im Grundriss).
 */

type Pkt = { x: number; y: number };

/** Was unter dem Zeiger liegt (Griff, Kantenmitte oder Aussparung), aus den Kennungen am Element. */
export function trefferVon(ziel: EventTarget | null): Treffer | null {
  const el = ziel instanceof Element ? ziel.closest<SVGElement>("[data-aus]") : null;
  const id = el?.dataset.aus;
  if (!el || !id) return null;
  if (el.dataset.ecke != null) return { art: "ecke", id, ecke: Number(el.dataset.ecke) };
  if (el.dataset.kante != null) return { art: "kante", id, kante: Number(el.dataset.kante) };
  return { art: "form", id };
}

/** Punkte einer Aussparung für die Anzeige: während des Ziehens die vorläufige Form. */
export function anzeigePunkte(id: string, punkte: Pkt[]): Pkt[] {
  const zf = ziehForm.value;
  return zf && zf.id === id ? zf.punkte : punkte;
}

/** Hinweise zu den Aussparungen des Nutzers (außerhalb der Fläche, Überlappung, Selbstüberschneidung). */
export function aussparungHinweise(f: FlaecheInfo): string[] {
  const eigene = nutzerAussparungen(f);
  if (eigene.length === 0) return [];
  const ids = new Set(eigene.map((a) => a.id));
  const andere = f.aussparungenInfo.filter((a) => !ids.has(a.id));
  return pruefeAussparungen(f.polygon, eigene, andere).flatMap((p) => p.hinweise);
}

const mitteVon = (a: Pkt, b: Pkt): Pkt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function aufrecht(grad: number): number {
  let w = grad;
  if (w > 90) w -= 180;
  if (w <= -90) w += 180;
  return w;
}

/** Fußpunkt einer Ecke auf einer Seite des umschließenden Rechtecks der Fläche. */
function fusspunkt(p: Pkt, rand: FlaechenRand, breite: number, hoehe: number): Pkt {
  if (rand === "links") return { x: 0, y: p.y };
  if (rand === "rechts") return { x: breite, y: p.y };
  if (rand === "oben") return { x: p.x, y: 0 };
  return { x: p.x, y: hoehe };
}

/** Maße und Griffe der gewählten Aussparung. */
function Gewaehlte(p: { f: FlaecheInfo; a: AussparungData; fs: number }) {
  const { f, a, fs } = p;
  const punkte = anzeigePunkte(a.id, a.punkte);
  const n = punkte.length;
  const r = rahmenVon(f);
  const griff = px(5);
  const ecke = gewaehlteEcke.value;
  // Außenseite für die Beschriftung der Kanten: weg vom Schwerpunkt der Ecken.
  const c = { x: punkte.reduce((s, q) => s + q.x, 0) / Math.max(1, n), y: punkte.reduce((s, q) => s + q.y, 0) / Math.max(1, n) };
  const fest = new Set((a.masse ?? []).filter((m) => m.art === "laenge").map((m) => (m.art === "laenge" ? m.kante : -1)));
  const richtung = new Map((a.bedingungen ?? []).map((b) => [b.kante, b.art] as const));
  const KURZ: Record<string, string> = { waagrecht: "—", senkrecht: "|", rechtwinklig: "∟", parallel: "∥" };
  // Hilfslinie: nur die Strecke, ihre Länge und die beiden Endpunkte.
  if (istHilfslinie(a.id)) {
    const [q, w] = punkte;
    if (!q || !w) return null;
    const m = mitteVon(q, w);
    const grad = aufrecht((Math.atan2(w.y - q.y, w.x - q.x) * 180) / Math.PI);
    return (
      <g>
        <line class="rm-hilfslinie on" x1={q.x} y1={q.y} x2={w.x} y2={w.y} />
        <text class="rm-kmass" style={{ fontSize: `${fs}px` }} x={m.x} y={m.y} dy={-fs * 0.4} text-anchor="middle" transform={`rotate(${grad} ${m.x} ${m.y})`}>
          {z(Math.hypot(w.x - q.x, w.y - q.y), 1)}
        </text>
        {punkte.map((e, i) => (
          <circle key={i} class={"rm-griff" + (ecke === i ? " on" : "")} data-aus={a.id} data-ecke={i} cx={e.x} cy={e.y} r={griff}>
            <title>Endpunkt: ziehen zum Verschieben</title>
          </circle>
        ))}
      </g>
    );
  }
  return (
    <g class="rm-zk">
      <polygon class="rm-aus-wahl" points={punkteText(punkte)} />
      {(a.masse ?? []).map((m) => {
        if (m.art !== "diagonale") return null;
        const q = punkte[m.von];
        const w = punkte[m.bis];
        if (!q || !w) return null;
        const t = mitteVon(q, w);
        const grad = aufrecht((Math.atan2(w.y - q.y, w.x - q.x) * 180) / Math.PI);
        return (
          <g key={m.id} class="rm-diag">
            <line x1={q.x} y1={q.y} x2={w.x} y2={w.y} />
            <text style={{ fontSize: `${fs}px` }} x={t.x} y={t.y} dy={-fs * 0.3} text-anchor="middle" transform={`rotate(${grad} ${t.x} ${t.y})`}>
              {z(Math.hypot(w.x - q.x, w.y - q.y), 1)}
            </text>
            <title>{`Diagonale Ecke ${m.von + 1} – ${m.bis + 1}, fest: ${laengeText(m.wert_cm, 1)}`}</title>
          </g>
        );
      })}
      {(a.masse ?? []).map((m) => {
        if (m.art !== "abstand") return null;
        const q = punkte[m.ecke];
        if (!q) return null;
        const fuss = fusspunkt(q, m.rand, r.breite_cm, r.hoehe_cm);
        const t = mitteVon(q, fuss);
        const senkrecht = m.rand === "oben" || m.rand === "unten";
        return (
          <g key={m.id} class="rm-mass">
            <line x1={q.x} y1={q.y} x2={fuss.x} y2={fuss.y} />
            <text style={{ fontSize: `${fs}px` }} x={t.x} y={t.y} dx={senkrecht ? fs * 0.3 : 0} dy={senkrecht ? 0 : -fs * 0.3} text-anchor={senkrecht ? "start" : "middle"}>
              {z(randAbstand(q, m.rand, r), 1)}
            </text>
            <title>{`Fester Abstand von ${RAND_NAME[m.rand]}: ${laengeText(m.wert_cm, 1)}`}</title>
          </g>
        );
      })}
      {punkte.map((q, i) => {
        const b = punkte[(i + 1) % n]!;
        const m = mitteVon(q, b);
        const l = Math.hypot(b.x - q.x, b.y - q.y);
        if (!(l > 1e-6)) return null;
        // Normale nach außen
        let nx = (b.y - q.y) / l;
        let ny = -(b.x - q.x) / l;
        if ((m.x - c.x) * nx + (m.y - c.y) * ny < 0) {
          nx = -nx;
          ny = -ny;
        }
        const w = aufrecht((Math.atan2(b.y - q.y, b.x - q.x) * 180) / Math.PI);
        const tx = m.x + nx * fs * 0.9;
        const ty = m.y + ny * fs * 0.9;
        const marke = richtung.get(i);
        return (
          <g key={`k${i}`}>
            <text class={"rm-kmass" + (fest.has(i) ? " fest" : "")} style={{ fontSize: `${fs}px` }} x={tx} y={ty} text-anchor="middle" dominant-baseline="central" transform={`rotate(${w} ${tx} ${ty})`}>
              {`${z(l, 1)}${marke ? ` ${KURZ[marke] ?? ""}` : ""}`}
            </text>
            <circle class="rm-griff mitte" data-aus={a.id} data-kante={i} cx={m.x} cy={m.y} r={griff * 0.7}>
              <title>{`Kante ${i + 1}: hier ziehen, um eine Ecke einzufügen`}</title>
            </circle>
          </g>
        );
      })}
      {punkte.map((q, i) => (
        <circle key={`e${i}`} class={"rm-griff" + (ecke === i ? " on" : "")} data-aus={a.id} data-ecke={i} cx={q.x} cy={q.y} r={griff}>
          <title>{`Ecke ${i + 1}: ziehen zum Verschieben`}</title>
        </circle>
      ))}
      {punkte.map((q, i) => (
        <text key={`n${i}`} class="rm-enr" style={{ fontSize: `${fs * 0.8}px` }} x={q.x + (q.x >= c.x ? 1 : -1) * fs * 0.9} y={q.y + (q.y >= c.y ? 1 : -1) * fs * 0.9} text-anchor="middle" dominant-baseline="central">
          {i + 1}
        </text>
      ))}
    </g>
  );
}

function FangBild(p: { fang: { art: string; punkt: Pkt; hilfslinien: [Pkt, Pkt][] }; groesse: number }) {
  const { fang, groesse } = p;
  return (
    <g class="rm-fang">
      {fang.hilfslinien.map(([a, b], i) => (
        <line key={i} class="hilf" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      ))}
      {fang.art === "endpunkt" ? (
        <rect x={fang.punkt.x - groesse} y={fang.punkt.y - groesse} width={groesse * 2} height={groesse * 2} />
      ) : fang.art === "mittelpunkt" ? (
        <polygon points={`${fang.punkt.x},${fang.punkt.y - groesse} ${fang.punkt.x + groesse},${fang.punkt.y + groesse} ${fang.punkt.x - groesse},${fang.punkt.y + groesse}`} />
      ) : fang.art === "linie" ? (
        <path d={`M${fang.punkt.x - groesse} ${fang.punkt.y - groesse}L${fang.punkt.x + groesse} ${fang.punkt.y + groesse}M${fang.punkt.x - groesse} ${fang.punkt.y + groesse}L${fang.punkt.x + groesse} ${fang.punkt.y - groesse}`} />
      ) : null}
    </g>
  );
}

/** Vorschau der Aussparung, die gerade gezeichnet wird. */
function Vorschau(p: { f: FlaecheInfo; fs: number }) {
  const punkte = offen.value;
  const zl = ziel.value;
  const griff = px(4);
  const linie = zl ? [...punkte, zl.punkt] : punkte;
  return (
    <g class="rm-vorschau">
      {linie.length >= 2 ? <polyline points={punkteText(linie)} /> : null}
      {zl && punkte.length >= 2 && !zl.schliesst ? <line class="schluss" x1={zl.punkt.x} y1={zl.punkt.y} x2={punkte[0]!.x} y2={punkte[0]!.y} /> : null}
      {punkte.map((q, i) => (
        <circle key={i} class={i === 0 && zl?.schliesst ? "on" : ""} cx={q.x} cy={q.y} r={i === 0 && punkte.length >= 3 ? griff * 1.4 : griff} />
      ))}
      {zl ? <FangBild fang={zl.fang} groesse={griff} /> : null}
      {zl ? <circle class="ziel" cx={zl.punkt.x} cy={zl.punkt.y} r={griff * 0.6} /> : null}
      {zl?.start && zl.laenge > 0.5 ? (
        <text class="rm-kmass" style={{ fontSize: `${p.fs}px` }} x={zl.punkt.x + p.fs} y={zl.punkt.y - p.fs} text-anchor="start">
          {`${laengeText(zl.laenge, 1)} · ${z(zl.winkel, 1)}°`}
        </text>
      ) : null}
    </g>
  );
}

/** Alles, was über der Fläche gezeichnet wird: gewählte Aussparung, Fang beim Ziehen, Vorschau. */
export function AussparungEbene(p: { f: FlaecheInfo; fs: number }) {
  const { f, fs } = p;
  const id = gewaehlt.value;
  const a = id ? formVon(f, id) : null;
  // Der Umriss zeigt seine Griffe im Bearbeiten-Modus immer (er muss nicht erst getroffen werden).
  const umriss = id !== UMRISS && !zeichenModus.value ? formVon(f, UMRISS) : null;
  const zf = ziehFang.value;
  return (
    <g>
      {umriss ? (
        <g class="rm-umriss-griffe">
          <Gewaehlte f={f} a={umriss} fs={fs} />
        </g>
      ) : null}
      {a ? <Gewaehlte f={f} a={a} fs={fs} /> : null}
      {zf ? <FangBild fang={zf} groesse={px(6)} /> : null}
      {zeichenModus.value ? <Vorschau f={f} fs={fs} /> : null}
      {werkzeug.value === "mass" ? <MassMarken f={f} /> : null}
    </g>
  );
}

/** Maß-Werkzeug: alle Ecken als Ziele, die erste angeklickte hervorgehoben. */
function MassMarken(p: { f: FlaecheInfo }) {
  const a = massAnfang.value;
  const r = px(3.5);
  return (
    <g class="rm-massziele">
      {massFormen(p.f).flatMap((form) =>
        form.punkte.map((q, i) => <circle key={`${form.id}:${i}`} class={a && a.id === form.id && a.ecke === i ? "on" : ""} cx={q.x} cy={q.y} r={a && a.id === form.id && a.ecke === i ? r * 1.6 : r} />),
      )}
    </g>
  );
}

/** Zeile über der Zeichnung: Hinweis zum aktiven Werkzeug (wie links im Grundriss) und die getippte Länge / der getippte Winkel. */
export function ZeichenLeiste() {
  const melde = ziehMeldung.value;
  const w = werkzeug.value;
  const e = eingabe.value;
  const zl = ziel.value;
  const n = offen.value.length;
  const feld = (name: "laenge" | "winkel", titel: string, live: string, einheit: string) => (
    <span class={"rm-tipp" + (e.feld === name && n > 0 ? " on" : "")}>
      {titel} <b>{e[name] !== "" ? e[name] : live}</b> {einheit}
    </span>
  );
  let text = FLAECHEN_WERKZEUGE.find((x) => x.id === w)?.hinweis ?? "";
  if (melde) text = melde;
  else if (w === "mass" && massAnfang.value) text = "Zweite Ecke derselben Form anklicken (Diagonale, bei Nachbarecken die Kante) oder bei einer Aussparung den Flächenrand (Abstand). Esc bricht ab.";
  else if (w === "aussparung" && n > 0 && n < 3) text = "Nächste Ecke klicken – oder Länge tippen (Tab: Winkel) und Enter. Rücktaste nimmt die letzte Ecke zurück, Esc verwirft.";
  else if (w === "aussparung" && n >= 3) text = "Nächste Ecke klicken. Klick auf die erste Ecke, Doppelklick oder Enter schließt die Aussparung.";
  else if (w === "hilfslinie" && n > 0) text = "Nächsten Punkt klicken – oder Länge tippen (Tab: Winkel) und Enter. Doppelklick, Enter oder Esc beendet die Kette.";
  return (
    <p class="note rm-modus" role="status">
      {text}
      {w === "auswahl" || w === "mass" || melde ? "" : " Alt setzt den Fang aus."}
      {zeichenModus.value && n > 0 ? (
        <span class="rm-tipps">
          {feld("laenge", "Länge", zl ? laengeZahl(zl.laenge, 1) : "–", laengenEinheit())}
          {feld("winkel", "Winkel", zl ? z(zl.winkel, 1) : "–", "°")}
        </span>
      ) : null}
    </p>
  );
}

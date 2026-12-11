import { useEffect } from "preact/hooks";
import type { AusbauElement } from "../../../../../shared/ausbau/model.ts";
import type { Vec } from "../../../../../shared/sketch/geometry.ts";
import { einrichtungVon } from "../../../modell/einrichtung.ts";
import { auswahl, geschossId, zeichnen } from "../../../state.ts";
import { Knopf } from "../../../ui/index.ts";
import { laengeKurz, laengeText, laengenEinheit } from "../../../ui/einheit.ts";
import { Fest, Zeichenflaeche, type ZeigerInfo } from "../Zeichenflaeche.tsx";
import { ausbauImGeschoss, befunde, deckeBei, melde, vorlageAus, wz } from "./daten.ts";
import { oeffneAusbauMenue } from "./kontext.ts";
import { achseInWand, elementeInWand, setzeInWand, zuRaum, type WandUmriss } from "./wand.ts";
import {
  aktuelleWand,
  blaettereWand,
  imWandRahmen,
  klickWand,
  WAND_FANG_PX,
  WAND_HINTEN_CM,
  WAND_VORNE_CM,
  wandAllesZeigen,
  wandAnfang,
  wandCursor,
  wandKamera,
  waende,
  waehleWand,
} from "./wand-daten.ts";

const pts = (p: readonly Vec[]): string => p.map((q) => `${q.x},${q.y}`).join(" ");

function trefferId(ev: Event): string | null {
  const t = ev.target as Element | null;
  return t?.closest?.("[data-ausbau]")?.getAttribute("data-ausbau") ?? null;
}

const fangCm = (): number => WAND_FANG_PX / wandKamera.zoom.peek();

function breiteVon(poly: readonly Vec[]): { x0: number; x1: number } {
  const xs = poly.map((p) => p.x);
  return { x0: Math.min(...xs), x1: Math.max(...xs) };
}

const BEZUG_TEXT: Record<WandUmriss["bezug"], string> = {
  schneidet: "reicht an oder in die Wand",
  davor: "steht davor",
  dahinter: "liegt hinter der Oberfläche (im Aufbau)",
};

function Umriss(p: { u: WandUmriss; an: boolean; befund: boolean; vorschau?: boolean }) {
  const u = p.u;
  const kl = ["ab-wu", `ab-wu-${u.bezug}`, u.einrichtung ? "ab-einr" : "ab-bauteil", u.negativ ? "ab-negativ" : "", p.an ? "an" : "", p.befund ? "befund" : "", p.vorschau ? "ab-vorschau" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <g class={kl} data-ausbau={p.vorschau ? undefined : u.id}>
      <polygon points={pts(u.punkte)}>
        <title>{`${u.name} – ${BEZUG_TEXT[u.bezug]}${u.bezug === "davor" ? ` (${laengeText(Math.max(0, u.nMin))} vor der Wand)` : ""}`}</title>
      </polygon>
    </g>
  );
}

/** Vorschau des Elements, das ein Klick an der Cursorstelle setzen würde. */
function Vorschau() {
  const c = wandCursor.value;
  const w = wz.value.werkzeug;
  const wand = aktuelleWand.value;
  const g = geschossId.value;
  if (!c || !wand || !g || w.art === "auswahl" || !imWandRahmen(wand, c)) return null;
  const v = einrichtungVon(w.vorlageId);
  if (!v) return null;
  const z = wandKamera.zoom.value;
  const vorlage = vorlageAus(v);
  const fang = WAND_FANG_PX / z;
  let data = null;
  if (w.art === "setzen") {
    const r = setzeInWand(vorlage, g, wand.lage, c.x, c.y, deckeBei(g, zuRaum(wand.lage, c.x, c.y)), fang, v.name);
    data = r.ok ? r.data : null;
  } else {
    const a = wandAnfang.value;
    if (!a) return <circle class="ab-fang" cx={c.x} cy={c.y} r={4 / z} />;
    data = achseInWand(vorlage, g, wand.lage, a, c, deckeBei(g, zuRaum(wand.lage, (a.x + c.x) / 2, (a.y + c.y) / 2)), fang, v.name);
  }
  if (!data) return null;
  const el: AusbauElement = { id: "vorschau", type: "ausbau", data };
  const [u] = elementeInWand(wand.lage, { x0: -Infinity, x1: Infinity }, [el], { vorne_cm: Infinity, hinten_cm: Infinity });
  if (!u) return null;
  const unten = u.punkte[2]!;
  return (
    <g pointer-events="none">
      <Umriss u={u} an={false} befund={false} vorschau />
      <Fest x={unten.x} y={unten.y} zoom={z}>
        <g class="gr-hud" transform="translate(8 8)">
          <rect x={0} y={0} width={190} height={22} rx={6} />
          <text x={8} y={15}>
            UK {laengeKurz(data.unterkante_cm, 1)} · OK {laengeKurz(data.unterkante_cm + data.hoehe_cm, 1)} {laengenEinheit()}
          </text>
        </g>
      </Fest>
    </g>
  );
}

/** Wandansicht: eine Raumwand von vorn, mit den Elementen des Ausbaus davor, darin und dahinter. */
export function WandAnsicht() {
  const wand = aktuelleWand.value;
  const alle = waende.value;
  // Neue Wand oder Fläche erst jetzt gemessen: Wand einpassen.
  const gemessen = wandKamera.groesse.value.b > 0;
  const schluessel = wand ? `${wand.raum.raumKey}|${wand.f.flaecheKey}` : "";
  useEffect(() => {
    if (gemessen && schluessel) wandAllesZeigen();
  }, [gemessen, schluessel]);
  if (!wand) {
    return (
      <div class="canvas gr-canvas ab-wand-leer">
        <p class="note">In diesem Geschoss gibt es noch keine erkannten Räume mit Wänden.</p>
      </div>
    );
  }
  const f = wand.f;
  const breite = breiteVon(f.polygon);
  const umrisse = elementeInWand(wand.lage, breite, ausbauImGeschoss.value, { vorne_cm: WAND_VORNE_CM, hinten_cm: WAND_HINTEN_CM });
  const sel = new Set(auswahl.value);
  const bef = befunde.value;
  const w = wz.value.werkzeug;
  const raeume = [...new Map(alle.map((e) => [e.raum.raumKey, e.raum])).values()];
  const imRaum = alle.filter((e) => e.raum.raumKey === wand.raum.raumKey);
  const unten = f.detail.art === "wand" ? f.detail.bodenY_cm + (f.detail.aufmass?.versatz.y ?? 0) : 0;
  const ab = (z: ZeigerInfo) => {
    if (z.ev.button !== 0) return;
    klickWand(z.modell, w.art === "auswahl" ? trefferId(z.ev) : null, z.ev.shiftKey, fangCm());
  };
  return (
    <div class="canvas gr-canvas ab-wand">
      <div class="ab-wandwahl">
        <Knopf klein onClick={() => blaettereWand(-1)} title="Vorige Wand">
          ◀
        </Knopf>
        <select aria-label="Raum" value={wand.raum.raumKey} onChange={(e) => {
          const k = (e.currentTarget as HTMLSelectElement).value;
          const erste = alle.find((x) => x.raum.raumKey === k);
          if (erste) waehleWand(k, erste.f.flaecheKey);
        }}>
          {raeume.map((r) => (
            <option key={r.raumKey} value={r.raumKey}>
              {r.name}
            </option>
          ))}
        </select>
        <select aria-label="Wand" value={f.flaecheKey} onChange={(e) => waehleWand(wand.raum.raumKey, (e.currentTarget as HTMLSelectElement).value)}>
          {imRaum.map((x) => (
            <option key={x.f.flaecheKey} value={x.f.flaecheKey}>
              {x.f.name} ({laengeText(x.f.detail.art === "wand" ? x.f.detail.laenge_cm : 0)})
            </option>
          ))}
        </select>
        <Knopf klein onClick={() => blaettereWand(1)} title="Nächste Wand">
          ▶
        </Knopf>
        <Knopf klein onClick={wandAllesZeigen}>
          Alles zeigen
        </Knopf>
      </div>
      <Zeichenflaeche
        ansicht={wandKamera}
        raster_cm={zeichnen.value.raster_cm}
        label={`Wandansicht ${wand.raum.name} – ${f.name}`}
        cursor={w.art === "auswahl" ? "default" : "crosshair"}
        onZeigerAb={ab}
        onZeigerBewegt={(z) => {
          wandCursor.value = z.modell;
        }}
        onZeigerWeg={() => {
          wandCursor.value = null;
        }}
        onKontextmenue={(z, tastatur) => oeffneAusbauMenue(z.ev.clientX, z.ev.clientY, tastatur ? null : trefferId(z.ev), tastatur)}
      >
        <polygon class="ab-wandflaeche" points={pts(f.polygon)} />
        {f.aussparungenInfo
          .filter((a) => a.quelle !== "bauteil")
          .map((a, i) => (
            <polygon key={i} class="ab-wandloch" points={pts(a.punkte)}>
              <title>{a.name}</title>
            </polygon>
          ))}
        <line class="ab-wandboden" x1={breite.x0 - 50} y1={unten} x2={breite.x1 + 50} y2={unten} />
        {umrisse.map((u) => (
          <Umriss key={u.id} u={u} an={sel.has(u.id)} befund={bef.has(u.id)} />
        ))}
        <Vorschau />
      </Zeichenflaeche>
    </div>
  );
}

/** Esc in der Wandansicht: angefangene Achse verwerfen, sonst wie üblich. */
export function wandEsc(): void {
  if (wandAnfang.peek()) wandAnfang.value = null;
  else melde({ art: "esc" });
}

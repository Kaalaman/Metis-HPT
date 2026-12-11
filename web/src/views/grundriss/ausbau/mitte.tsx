import { useEffect } from "preact/hooks";
import { ARTEN } from "../../../../../shared/ausbau/katalog.ts";
import { ausbauTeile, ecken, klasseVonArt, type AusbauData, type AusbauElement } from "../../../../../shared/ausbau/model.ts";
import type { Vec } from "../../../../../shared/sketch/geometry.ts";
import { fange, type FangKontext } from "../../../../../shared/sketch/snap.ts";
import { wandKoerper } from "../../../../../shared/sketch/walls.ts";
import { Ansicht3D, ist3D, Umschalter3D, vereine } from "../../../drei/index.ts";
import { aktuellesGeschoss, geschossName } from "../../../geschosse.ts";
import { einrichtungVon, ladeEinrichtung } from "../../../modell/einrichtung.ts";
import { auswahl, geschossId, setzeAuswahl, zeichnen } from "../../../state.ts";
import { Karte, Klein, Knopf, Sec } from "../../../ui/index.ts";
import { laengeKurz, laengenEinheit } from "../../../ui/einheit.ts";
import { skizzeFuerGeschoss } from "../daten.ts";
import { GrundrissEbene } from "../GrundrissEbene.tsx";
import { boxAus } from "../kamera.ts";
import { MERK_3D } from "../mitte.tsx";
import { grundrissSzene } from "../szene.ts";
import { Fest, tipptInFeld, Zeichenflaeche, zeigeAlles, type ZeigerInfo } from "../Zeichenflaeche.tsx";
import { ansicht, anzeige, auswahlAusbau, ausbauImGeschoss, befunde, drehe, melde, rueckgaengig, verlaufInfo, wiederholen, wz } from "./daten.ts";
import { baueAusbauSzene } from "./drei.ts";
import { beende3D, brich3DAb, hinweis3D, kette3D, klick3D, nimm3DZurueck, setztIn3D, ziele3D } from "./drei-daten.ts";
import { kettenVorschau, zielFlaechen } from "../../../drei/ziele.ts";
import { oeffneAusbauMenue } from "./kontext.ts";
import { teilUmriss } from "./koerper.ts";
import { ModusUmschalter } from "./umschalter.tsx";
import { WandAnsicht, wandEsc } from "./wand.tsx";
import { aktuelleWand, setzeWandAn, wandAn, wandBei } from "./wand-daten.ts";
import { zugZiel } from "./werkzeug.ts";

const FANG_PX = 10;
const ZIEH_PX = 4;

const pts = (p: readonly Vec[]): string => p.map((q) => `${q.x},${q.y}`).join(" ");

/** Cursor fangen: Wandkanten und -ecken, Ecken anderer Elemente, Raster. Alt setzt aus. */
function fang(roh: Vec, alt: boolean, start: Vec | null, ohne?: ReadonlySet<string>): Vec {
  const g = geschossId.peek();
  if (!g || alt) return roh;
  const punkte: { id: string; x: number; y: number }[] = [];
  const linien: { id: string; a: Vec; b: Vec }[] = [];
  const k: FangKontext = { punkte, linien };
  for (const w of wandKoerper(skizzeFuerGeschoss(g).peek()).values()) {
    linien.push({ id: w.id + ":i", a: w.innenkante[0], b: w.innenkante[1] }, { id: w.id + ":a", a: w.aussenkante[0], b: w.aussenkante[1] });
    w.polygon.forEach((p, i) => punkte.push({ id: `${w.id}:${i}`, x: p.x, y: p.y }));
  }
  for (const e of ausbauImGeschoss.peek()) {
    if (ohne?.has(e.id)) continue;
    ecken(e.data).forEach((p, i) => punkte.push({ id: `${e.id}:${i}`, x: p.x, y: p.y }));
  }
  if (start) k.start = start;
  const z = zeichnen.peek();
  return fange(roh, k, { raster_cm: z.raster_cm, radius_cm: FANG_PX / ansicht.zoom.peek(), winkelSchritt_grad: z.winkelfang_grad, mittelpunkte: true, fluchten: start != null, winkel: start != null }).punkt;
}

export function ausbauAllesZeigen(): void {
  const g = geschossId.peek();
  if (!g) return;
  const punkte: Vec[] = [];
  for (const w of wandKoerper(skizzeFuerGeschoss(g).peek()).values()) punkte.push(...w.polygon);
  for (const e of ausbauImGeschoss.peek()) punkte.push(...ecken(e.data));
  zeigeAlles(ansicht, boxAus(punkte));
}

function trefferId(ev: Event): string | null {
  const t = ev.target as Element | null;
  return t?.closest?.("[data-ausbau]")?.getAttribute("data-ausbau") ?? null;
}

function zeigerAb(z: ZeigerInfo): void {
  if (z.ev.button !== 0) return;
  const st = wz.peek();
  const id = st.werkzeug.art === "auswahl" ? trefferId(z.ev) : null;
  const el = id ? ausbauImGeschoss.peek().find((e) => e.id === id) : undefined;
  melde({
    art: "ab",
    roh: z.modell,
    punkt: fang(z.modell, z.ev.altKey, st.anfang),
    treffer: el ? el.id : null,
    anker: el ? { x: el.data.x, y: el.data.y } : null,
    umschalt: z.ev.shiftKey,
    auswahl: auswahl.peek(),
  });
}

function zeigerBewegt(z: ZeigerInfo): void {
  const st = wz.peek();
  const punkt = st.zug ? fang(zugZiel(st, z.modell), z.ev.altKey, null, new Set(st.zug.ids)) : fang(z.modell, z.ev.altKey, st.anfang);
  melde({ art: "bewegt", roh: z.modell, punkt, schwelle_cm: ZIEH_PX / ansicht.zoom.peek() });
}

function taste(ev: KeyboardEvent): void {
  if (tipptInFeld()) return;
  if (wandAn.peek()) {
    const strg = ev.ctrlKey || ev.metaKey;
    const k = ev.key.toLowerCase();
    if (strg && (k === "z" || k === "y")) {
      ev.preventDefault();
      if (k === "y" || ev.shiftKey) wiederholen();
      else rueckgaengig();
    } else if (!strg && !ev.altKey) {
      if (ev.key === "Escape") wandEsc();
      else if (ev.key === "Delete") melde({ art: "entf", auswahl: auswahl.peek() });
    }
    return;
  }
  if (ist3D(MERK_3D)) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const setzt = wz.peek().werkzeug.art !== "auswahl";
    if (ev.key === "Escape") {
      if (kette3D.peek().length) brich3DAb();
      else if (setzt) melde({ art: "werkzeug", werkzeug: { art: "auswahl" } });
      else setzeAuswahl([]);
    } else if (ev.key === "Enter" && kette3D.peek().length) {
      ev.preventDefault();
      beende3D();
    } else if (ev.key === "Backspace" && kette3D.peek().length) {
      ev.preventDefault();
      nimm3DZurueck();
    } else if (ev.key.toLowerCase() === "r" && wz.peek().werkzeug.art === "setzen") melde({ art: "drehen" });
    return;
  }
  const strg = ev.ctrlKey || ev.metaKey;
  const k = ev.key.toLowerCase();
  if (strg && k === "z") {
    ev.preventDefault();
    if (ev.shiftKey) wiederholen();
    else rueckgaengig();
    return;
  }
  if (strg && k === "y") {
    ev.preventDefault();
    wiederholen();
    return;
  }
  if (strg || ev.altKey) return;
  if (ev.key === "Escape") melde({ art: "esc" });
  else if (ev.key === "Delete") melde({ art: "entf", auswahl: auswahl.peek() });
  else if (k === "r") {
    if (wz.peek().werkzeug.art === "setzen") melde({ art: "drehen" });
    else if (auswahl.peek().length) drehe(auswahl.peek());
  }
}

/** Ein Element in der Draufsicht: Umriss der Hülle, Teile, Rückseite kräftig. */
export function AusbauBild(p: { d: AusbauData; id?: string; an?: boolean; befund?: boolean; klasse?: string; blass?: boolean }) {
  const d = p.d;
  const e = ecken(d);
  const lage = { x: d.x, y: d.y, winkel_grad: d.winkel_grad };
  const bauteil = klasseVonArt(d.art) !== "einrichtung";
  const negativ = ARTEN[d.art]?.negativ === true;
  const kl = ["ab-el", bauteil ? "ab-bauteil" : "ab-einr", negativ ? "ab-negativ" : "", p.an ? "an" : "", p.befund ? "befund" : "", p.blass ? "blass" : "", p.klasse ?? ""].filter(Boolean).join(" ");
  return (
    <g class={kl} data-ausbau={p.id}>
      <polygon class="ab-huelle" points={pts(e)} />
      {ausbauTeile(d).map((t, i) => (
        <polygon key={i} class="ab-teil" points={pts(teilUmriss(t, lage))} />
      ))}
      <line class="ab-rueck" x1={e[0]!.x} y1={e[0]!.y} x2={e[1]!.x} y2={e[1]!.y} />
    </g>
  );
}

function Elemente() {
  const sel = new Set(auswahl.value);
  const bef = befunde.value;
  return (
    <g class="ab-ebene">
      {anzeige.value.map((e) => (
        <AusbauBild key={e.id} id={e.id} d={e.data} an={sel.has(e.id)} befund={bef.has(e.id)} />
      ))}
    </g>
  );
}

function Vorschau() {
  const st = wz.value;
  const c = st.cursor;
  const g = geschossId.value;
  if (!c || !g) return null;
  const w = st.werkzeug;
  if (w.art === "auswahl") return null;
  const v = einrichtungVon(w.vorlageId);
  if (!v) return null;
  const z = ansicht.zoom.value;
  const basis: AusbauData = {
    geschossId: g,
    art: v.art,
    name: v.name,
    x: c.x,
    y: c.y,
    winkel_grad: st.winkel_grad,
    breite_cm: v.breite_cm,
    tiefe_cm: v.tiefe_cm,
    hoehe_cm: v.hoehe_cm ?? 75,
    unterkante_cm: 0,
    hoehenbezug: v.hoehenbezug,
    form: v.form,
  };
  if (w.art === "achse") {
    const a = st.anfang;
    if (!a) return <circle class="ab-fang" cx={c.x} cy={c.y} r={4 / z} />;
    const laenge = Math.hypot(c.x - a.x, c.y - a.y);
    if (laenge < 1) return null;
    const d = { ...basis, x: (a.x + c.x) / 2, y: (a.y + c.y) / 2, breite_cm: laenge, winkel_grad: (Math.atan2(c.y - a.y, c.x - a.x) * 180) / Math.PI };
    return (
      <g class="ab-vorschau">
        <AusbauBild d={d} />
        <Fest x={c.x} y={c.y} zoom={z}>
          <g class="gr-hud" transform="translate(14 -30)">
            <rect x={0} y={0} width={120} height={22} rx={6} />
            <text x={8} y={15}>
              {laengeKurz(laenge, 1)} {laengenEinheit()}
            </text>
          </g>
        </Fest>
      </g>
    );
  }
  return (
    <g class="ab-vorschau">
      <AusbauBild d={basis} />
    </g>
  );
}

function Kopf(p: { drei: boolean }) {
  const v = verlaufInfo();
  const wand = wandAn.value;
  return (
    <>
      <ModusUmschalter />
      {p.drei && !wand ? null : (
        <>
          <Knopf klein disabled={v.undo === null} onClick={rueckgaengig} title={v.undo === null ? "Nichts rückgängig zu machen (Strg+Z)" : `Rückgängig: ${v.undo} (Strg+Z)`}>
            ↶ {v.undo || "Rückgängig"}
          </Knopf>
          <Knopf klein disabled={v.redo === null} onClick={wiederholen} title={v.redo === null ? "Nichts zu wiederholen (Strg+Y)" : `Wiederholen: ${v.redo} (Strg+Y)`}>
            ↷ {v.redo || "Wiederholen"}
          </Knopf>
        </>
      )}
      <Knopf
        klein
        art={wand ? "pri" : undefined}
        onClick={() => {
          if (!wand) {
            const e = auswahlAusbau.peek()[0];
            if (e) wandBei(e.data);
          }
          setzeWandAn(!wand);
        }}
        title={wand ? "Zurück zu Draufsicht bzw. 3D" : "Eine Raumwand von vorn zeigen und in der Höhe setzen (Nische, Balken, Kanal, Oberschrank)"}
      >
        Wandansicht
      </Knopf>
      {wand ? null : <Umschalter3D merkKey={MERK_3D} />}
    </>
  );
}

function wahl3D(id: string | null, ev: { umschalt: boolean }): void {
  const istAusbau = id != null && ausbauImGeschoss.peek().some((e) => e.id === id);
  if (!istAusbau) {
    if (!ev.umschalt) setzeAuswahl([]);
    return;
  }
  const alt = auswahl.peek();
  if (!ev.umschalt) setzeAuswahl([id]);
  else setzeAuswahl(alt.includes(id) ? alt.filter((x) => x !== id) : [...alt, id]);
}

const FARBE_ZIEL = "var(--accent-strong)";

/**
 * Ausbau räumlich. Ist eine Vorlage gewählt, liegen Böden, Wände und Decken der Räume als
 * Zielflächen darüber; die Elemente sind dann stumm, damit der Klick die Fläche dahinter trifft.
 */
function Raumbild(p: { geschossId: string }) {
  const setzt = setztIn3D();
  const grund = grundrissSzene(p.geschossId, { stumm: true });
  const ausbau = baueAusbauSzene(ausbauImGeschoss.value, { befund: new Set(befunde.value.keys()), ...(setzt ? { stumm: true } : {}) });
  const vorschau = kettenVorschau(kette3D.value, FARBE_ZIEL);
  const szene = setzt ? vereine(grund, ausbau, { flaechen: zielFlaechen(ziele3D.value, FARBE_ZIEL, { decken: true }), linien: vorschau.linien, marken: vorschau.marken }) : vereine(grund, ausbau);
  const hinweis = hinweis3D();
  return (
    <>
      <div class="canvas gr-canvas gr-drei">
        <Ansicht3D
          szene={szene}
          merkKey={MERK_3D}
          auswahl={auswahl.value}
          onWahl={wahl3D}
          {...(setzt ? { onPunkt: klick3D, onDoppelklick: beende3D } : {})}
          leerText="Dieses Geschoss ist noch leer."
        />
      </div>
      {hinweis ? (
        <p class="note ab-hinweis" role="status">
          {hinweis}{" "}
          {kette3D.value.length >= 2 ? (
            <Knopf klein art="pri" onClick={beende3D}>
              Anlegen
            </Knopf>
          ) : null}
        </p>
      ) : null}
    </>
  );
}

export function AusbauMitte() {
  const drei = ist3D(MERK_3D);
  useEffect(() => {
    void ladeEinrichtung();
    addEventListener("keydown", taste);
    return () => removeEventListener("keydown", taste);
  }, []);
  const g = aktuellesGeschoss.value;
  if (!g) {
    return (
      <Karte pfad={["Grundriss", "Ausbau"]} rechts={<ModusUmschalter />}>
        <Sec>
          <p>In diesem Speicherstand gibt es noch kein Geschoss.</p>
          <Klein>Lege im Rohbau ein Geschoss an und zeichne die Wände; danach richtest du es hier ein.</Klein>
        </Sec>
      </Karte>
    );
  }
  if (wandAn.value) {
    const wand = aktuelleWand.value;
    return (
      <Karte pfad={["Grundriss", geschossName(g), "Ausbau", wand ? `${wand.raum.name} – ${wand.f.name}` : "Wandansicht"]} rechts={<Kopf drei={drei} />}>
        <WandAnsicht />
      </Karte>
    );
  }
  if (drei) {
    return (
      <Karte pfad={["Grundriss", geschossName(g), "Ausbau"]} rechts={<Kopf drei />}>
        <Raumbild geschossId={g.id} />
      </Karte>
    );
  }
  const w = wz.value.werkzeug;
  const leer = ausbauImGeschoss.value.length === 0;
  const gr = ansicht.groesse.value;
  return (
    <Karte pfad={["Grundriss", geschossName(g), "Ausbau"]} rechts={<Kopf drei={false} />}>
      <div class="canvas gr-canvas">
        <Zeichenflaeche
          ansicht={ansicht}
          raster_cm={zeichnen.value.raster_cm}
          label={`Ausbau ${geschossName(g)}`}
          cursor={w.art === "auswahl" ? "default" : "crosshair"}
          onZeigerAb={zeigerAb}
          onZeigerBewegt={zeigerBewegt}
          onZeigerAuf={() => melde({ art: "auf" })}
          onZeigerWeg={() => melde({ art: "weg" })}
          onKontextmenue={(z, tastatur) => oeffneAusbauMenue(z.ev.clientX, z.ev.clientY, tastatur ? null : trefferId(z.ev), tastatur)}
          darueber={
            leer && w.art === "auswahl" && gr.b > 0 ? (
              <text class="gr-leer" x={gr.b / 2} y={gr.h / 2} text-anchor="middle">
                Wähle links eine Vorlage aus der Bibliothek und klicke in den Plan.
              </text>
            ) : null
          }
        >
          <GrundrissEbene skizze={skizzeFuerGeschoss(g.id).value} zoom={ansicht.zoom.value} unterlage />
          <Elemente />
          <Vorschau />
        </Zeichenflaeche>
      </div>
    </Karte>
  );
}

/** Ausbau-Elemente blass als Unterlage (Rohbau, Installation): stumm, nicht anklickbar. */
export function AusbauUnterlage(p: { elemente: readonly AusbauElement[]; einrichtung?: boolean }) {
  return (
    <g class="ab-unterlage" pointer-events="none">
      {p.elemente
        .filter((e) => p.einrichtung !== false || klasseVonArt(e.data.art) !== "einrichtung")
        .map((e) => (
          <AusbauBild key={e.id} d={e.data} blass />
        ))}
    </g>
  );
}

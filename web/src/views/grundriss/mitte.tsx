import { effect } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { wandPolygonEinfach, type FangArt, type Vec } from "../../../../shared/sketch/index.ts";
import { Ansicht3D, ist3D, Umschalter3D } from "../../drei/index.ts";
import { aktuellesGeschoss, geschossName } from "../../geschosse.ts";
import { auswahl, geschossId, zeichnen } from "../../state.ts";
import * as sync from "../../sync.ts";
import { Chip, Karte, Klein, Knopf, Sec } from "../../ui/index.ts";
import { fmtEingabe } from "../../ui/zahl.ts";
import { brauchtLoeser, ladeSolver, meldung, raeume, raeumeAus, skizze, skizzenStatus, solverStand, verlaufInfo, beschaeftigt } from "./daten.ts";
import {
  ansicht,
  auswahlMenge,
  doppelklick,
  eingabe,
  istObjektWerkzeug,
  kette,
  leertaste,
  macheRueckgaengig,
  macheWiederholen,
  massAnfang,
  objektZiel,
  oeffnungZiel,
  setzeWerkzeug,
  taste,
  tasteAuf,
  vorgaben,
  wandDicke,
  waehle,
  waehleRaum,
  wandBezug,
  wandZiel,
  werkzeug,
  WERKZEUGE,
  zeiger,
  zeigerAb,
  zeigerAuf,
  zeigerBewegt,
  zeigerWeg,
  ziehFang,
  ziehSkizze,
  allesZeigen,
} from "./editor.ts";
import { eingabeLeer } from "./eingabe.ts";
import { oeffneGrundrissMenue } from "./kontextaktion.ts";
import { GrundrissEbene, ObjektBild, OeffnungBild, trefferVon, type FremdeAuswahl } from "./GrundrissEbene.tsx";
import { andereGeschosseZeigen, grundrissSzene, grundrissSzeneMitGeschossen } from "./szene.ts";
import { ketteAktiv } from "./wandwerkzeug.ts";
import { Fest, tipptInFeld, Zeichenflaeche } from "./Zeichenflaeche.tsx";
import { laengeKurz, laengenEinheit } from "../../ui/einheit.ts";
import { ausbauImGeschoss } from "./ausbau/daten.ts";
import { baueAusbauSzene } from "./ausbau/drei.ts";
import { AusbauUnterlage } from "./ausbau/mitte.tsx";
import { ModusUmschalter } from "./ausbau/umschalter.tsx";
import { vereine } from "../../drei/index.ts";

/** Schlüssel, unter dem der Umschalter 2D/3D dieser Ansicht gemerkt wird. */
export const MERK_3D = "grundriss";

const pts = (poly: readonly Vec[]): string => poly.map((p) => `${p.x},${p.y}`).join(" ");

const FANG_NAME: Record<FangArt, string> = {
  kein: "",
  raster: "",
  endpunkt: "Endpunkt",
  mittelpunkt: "Mitte",
  linie: "auf Linie",
  flucht: "Flucht",
  winkel: "Winkel",
};

/** Der Plan selbst: zeichnet neu, wenn sich Skizze, Zoom oder Auswahl ändern – nicht bei jeder Mausbewegung. */
function Plan() {
  const vorlaeufig = ziehSkizze.value;
  const s = vorlaeufig ?? skizze.value;
  const rs = vorlaeufig ? raeumeAus(vorlaeufig) : raeume.value;
  const m = meldung.value;
  const status = skizzenStatus.value;
  const hervor = new Set<string>(m?.ids ?? []);
  if (status.status === "widerspruechlich" || status.status === "nicht_loesbar") for (const id of status.ids) hervor.add(id);

  const fremd = new Map<string, FremdeAuswahl[]>();
  for (const p of sync.peers.value) {
    for (const id of p.selection) {
      const liste = fremd.get(id);
      if (liste) liste.push({ name: p.name, color: p.color });
      else fremd.set(id, [{ name: p.name, color: p.color }]);
    }
  }
  return (
    <>
      <GrundrissEbene skizze={s} raeume={rs} zoom={ansicht.zoom.value} auswahl={auswahlMenge.value} hervorgehoben={hervor} fremd={fremd} />
      <AusbauUnterlage elemente={ausbauImGeschoss.value} />
    </>
  );
}

function FangZeichen(p: { art: FangArt; x: number; y: number; zoom: number }) {
  let form = <circle r={4} />;
  if (p.art === "endpunkt") form = <rect x={-5} y={-5} width={10} height={10} />;
  else if (p.art === "mittelpunkt") form = <path d="M0 -6L6 5H-6Z" />;
  else if (p.art === "linie") form = <path d="M-5 -5L5 5M5 -5L-5 5" />;
  else if (p.art === "raster") form = <circle r={2.5} />;
  else if (p.art === "kein") form = <path d="M-6 0H6M0 -6V6" />;
  return (
    <Fest x={p.x} y={p.y} zoom={p.zoom} class="gr-fang">
      {form}
      {FANG_NAME[p.art] ? (
        <text class="gr-fang-text" x={10} y={18}>
          {FANG_NAME[p.art]}
        </text>
      ) : null}
    </Fest>
  );
}

/** Alles, was dem Cursor folgt: Fang, Hilfslinien, die nächste Wand, Länge am Cursor, Tür/Fenster/Objekt vor dem Absetzen. */
function Vorschau() {
  const z = ansicht.zoom.value;
  const w = werkzeug.value;
  const zg = zeiger.value;
  const zf = ziehFang.value;

  if (w === "auswahl") {
    if (!zf || zf.art === "kein" || zf.art === "raster") return null;
    return (
      <g class="gr-vorschau">
        {zf.hilfslinien.map(([a, b], i) => (
          <line key={i} class="gr-fluchtlinie" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
        ))}
        <FangZeichen art={zf.art} x={zf.punkt.x} y={zf.punkt.y} zoom={z} />
      </g>
    );
  }

  if (w === "wand" || w === "hilfslinie") {
    const ziel = wandZiel.value;
    if (!ziel) return null;
    const aktiv = ketteAktiv(kette.value);
    if (!zg?.drin && !aktiv) return null;
    const e = eingabe.value;
    const v = vorgaben.value.wand;
    const start = ziel.start;
    const koerper =
      w === "wand" && start && ziel.laenge > 0.5
        ? wandPolygonEinfach(start, ziel.punkt, { dicke_cm: wandDicke.value, hoehe_cm: v.hoehe_cm, bezug: wandBezug.value, seite: ziel.seite })
        : null;
    return (
      <g class="gr-vorschau">
        {ziel.fang.hilfslinien.map(([a, b], i) => (
          <line key={i} class="gr-fluchtlinie" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
        ))}
        {koerper ? <polygon class="gr-vorschau-wand" points={pts(koerper)} /> : null}
        {start ? <line class={w === "wand" ? "gr-vorschau-linie" : "gr-hilf"} x1={start.x} y1={start.y} x2={ziel.punkt.x} y2={ziel.punkt.y} /> : null}
        {start ? <circle class="gr-vorschau-start" cx={start.x} cy={start.y} r={4 / z} /> : null}
        <FangZeichen art={ziel.getippt ? "kein" : ziel.fang.art} x={ziel.punkt.x} y={ziel.punkt.y} zoom={z} />
        {start ? (
          <Fest x={ziel.punkt.x} y={ziel.punkt.y} zoom={z}>
            <g class="gr-hud" transform="translate(14 -30)">
              <rect x={0} y={0} width={176} height={22} rx={6} />
              <text x={8} y={15}>
                <tspan class={e.feld === "laenge" ? "aktiv" : ""}>
                  {e.laenge !== "" ? e.laenge : laengeKurz(ziel.laenge, 1)} {laengenEinheit()}{e.feld === "laenge" && !eingabeLeer(e) ? "▏" : ""}
                </tspan>
                <tspan dx={10} class={e.feld === "winkel" ? "aktiv" : ""}>
                  {e.winkel !== "" ? e.winkel : fmtEingabe(ziel.winkel, 1)}°{e.feld === "winkel" ? "▏" : ""}
                </tspan>
              </text>
            </g>
          </Fest>
        ) : null}
      </g>
    );
  }

  if (!zg?.drin) return null;

  if (w === "tuer" || w === "fenster") {
    const ziel = oeffnungZiel.value;
    if (!ziel) return <FangZeichen art="kein" x={zg.modell.x} y={zg.modell.y} zoom={z} />;
    return (
      <g class="gr-vorschau">
        <OeffnungBild g={ziel.geometrie} art={ziel.daten.art} klasse="vorschau" />
        <Fest x={ziel.geometrie.mitte.x} y={ziel.geometrie.mitte.y} zoom={z}>
          <g class="gr-hud" transform="translate(14 -30)">
            <rect x={0} y={0} width={150} height={22} rx={6} />
            <text x={8} y={15}>
              {laengeKurz(ziel.geometrie.abstand_cm, 1)} {laengenEinheit()} vom Wandanfang
            </text>
          </g>
        </Fest>
      </g>
    );
  }

  if (istObjektWerkzeug(w)) {
    const ziel = objektZiel.value;
    const v = vorgaben.value.objekt[w];
    if (!ziel) return null;
    return <ObjektBild art={w} x={ziel.x} y={ziel.y} breite={v.breite_cm} tiefe={v.tiefe_cm} winkel={0} zoom={z} symbol={v.symbol ?? undefined} klasse="gr-vorschau gr-vorschau-objekt" />;
  }

  if (w === "mass") {
    const a = massAnfang.value;
    return (
      <Fest x={zg.modell.x} y={zg.modell.y} zoom={z}>
        <g class="gr-hud" transform="translate(14 -30)">
          <rect x={0} y={0} width={a ? 232 : 176} height={22} rx={6} />
          <text x={8} y={15}>
            {a ? (a.art === "punkt" ? "Zweiten Punkt oder Linie wählen" : "Maßlinie absetzen oder 2. Linie") : "Linie oder Punkt anklicken"}
          </text>
        </g>
      </Fest>
    );
  }
  return null;
}

function StatusChip() {
  const st = skizzenStatus.value;
  switch (st.status) {
    case "leer":
      return null;
    case "laedt":
      return <Chip>Löser lädt …</Chip>;
    case "geloest":
      return (
        <Chip punkt title="Alle Punkte liegen durch Maße und Bedingungen fest.">
          vollständig bestimmt
        </Chip>
      );
    case "unterbestimmt":
      return (
        <Chip title="So viele Richtungen sind noch frei beweglich. Maße und Bedingungen legen sie fest.">
          {st.freiheitsgrade} {st.freiheitsgrade === 1 ? "Freiheitsgrad" : "Freiheitsgrade"}
        </Chip>
      );
    case "ueberbestimmt":
      return (
        <Chip punkt="warn" title={st.meldung}>
          überbestimmt
        </Chip>
      );
    case "widerspruechlich":
    case "nicht_loesbar":
      return (
        <Chip punkt="bad" title={st.meldung}>
          Widerspruch
        </Chip>
      );
    case "zu_gross":
      return (
        <Chip punkt="bad" title={st.meldung}>
          zu groß für den Löser
        </Chip>
      );
    default:
      return (
        <Chip punkt="bad" title={st.meldung}>
          Löser ausgefallen
        </Chip>
      );
  }
}

/** Tastatur: in 3D wird nicht bearbeitet – nur Esc (Auswahl aufheben) bleibt, Werkzeug-Kürzel lösen nichts aus. */
function tasteMitte(ev: KeyboardEvent): void {
  if (!ist3D(MERK_3D)) {
    taste(ev);
    return;
  }
  if (ev.key === "Escape" && !tipptInFeld()) waehle([]);
}

/** Klick in der 3D-Ansicht: wählt dasselbe wie in 2D (Umschalt nimmt hinzu bzw. heraus). */
function wahl3D(id: string | null, ev: { umschalt: boolean }): void {
  if (id === null) {
    if (!ev.umschalt) waehle([]);
    return;
  }
  if (raeume.peek().some((r) => r.id === id)) {
    waehleRaum(id);
    return;
  }
  if (!ev.umschalt) {
    waehle([id]);
    return;
  }
  const alt = auswahl.peek();
  waehle(alt.includes(id) ? alt.filter((x) => x !== id) : [...alt, id]);
}

/** Der Grundriss räumlich: nur Ansicht und Auswahl. */
function Raumbild(p: { geschossId: string }) {
  const grund = andereGeschosseZeigen.value ? grundrissSzeneMitGeschossen(p.geschossId) : grundrissSzene(p.geschossId);
  // Ausbau (Einrichtung, Bauteile) blass und nicht anklickbar darüber.
  const szene = vereine(grund, baueAusbauSzene(ausbauImGeschoss.value, { blass: true, stumm: true }));
  return (
    <div class="canvas gr-canvas gr-drei">
      <Ansicht3D
        szene={szene}
        merkKey={MERK_3D}
        auswahl={[...auswahlMenge.value]}
        onWahl={wahl3D}
        leerText="Dieses Geschoss ist noch leer. Gezeichnet wird in 2D."
      />
    </div>
  );
}

function Kopf3D(p: { geschossId: string }) {
  const fehlt = grundrissSzene(p.geschossId).hoeheFehlt;
  return (
    <>
      <span class="cap gr-kopf-info" title={fehlt ? "Weder Geschoss noch Raum noch Wand haben eine Höhe. Die Wände sind mit einer festen Darstellungshöhe gezeichnet." : undefined}>
        {fehlt ? "Höhe fehlt – Wände nur angedeutet" : "Ansicht · Bearbeiten in 2D"}
      </span>
      <ModusUmschalter />
      <Umschalter3D merkKey={MERK_3D} />
    </>
  );
}

function Kopf() {
  const w = WERKZEUGE.find((x) => x.id === werkzeug.value);
  const v = verlaufInfo();
  const e = zeichnen.value;
  return (
    <>
      <span class="cap gr-kopf-info">
        {w?.name} · Raster {laengeKurz(e.raster_cm, 1)} {laengenEinheit()}{beschaeftigt.value ? " · Löser lädt …" : ""}
      </span>
      <StatusChip />
      <ModusUmschalter />
      <Knopf klein disabled={v.undo === null} onClick={macheRueckgaengig} title={v.undo === null ? "Nichts rückgängig zu machen (Strg+Z)" : `Rückgängig: ${v.undo} (Strg+Z)`}>
        ↶ {v.undo || "Rückgängig"}
      </Knopf>
      <Knopf klein disabled={v.redo === null} onClick={macheWiederholen} title={v.redo === null ? "Nichts zu wiederholen (Strg+Y)" : `Wiederholen: ${v.redo} (Strg+Y)`}>
        ↷ {v.redo || "Wiederholen"}
      </Knopf>
      <Umschalter3D merkKey={MERK_3D} />
    </>
  );
}

function Meldung() {
  const m = meldung.value;
  const st = skizzenStatus.value;
  const s = skizze.value;
  if (m) {
    return (
      <div class="gr-meldung" role="alert">
        <div>
          <b>Nicht übernommen.</b> {m.text}
          {m.ids.some((id) => s.bedingungen.has(id) || s.masse.has(id)) ? <Klein>Die beteiligten Maße und Bedingungen sind im Plan markiert.</Klein> : null}
        </div>
        <Knopf klein onClick={() => (meldung.value = null)}>
          Schließen
        </Knopf>
      </div>
    );
  }
  if (st.status === "widerspruechlich" || st.status === "nicht_loesbar" || st.status === "zu_gross" || st.status === "fehler") {
    return (
      <div class="gr-meldung" role="status">
        <div>
          <b>Die Skizze ist so nicht lösbar.</b> {st.meldung}
          {st.ids.length > 0 ? <Klein>Im Plan markiert. Lösche oder ändere eines der beteiligten Maße oder eine der Bedingungen.</Klein> : null}
        </div>
      </div>
    );
  }
  if (st.status === "ueberbestimmt") {
    return (
      <div class="gr-meldung leise" role="status">
        <div>{st.meldung}</div>
      </div>
    );
  }
  return null;
}

/** Schlüssel des zuletzt eingepassten Geschosses: beim ersten Anzeigen wird „Alles zeigen“ ausgeführt. */
let eingepasst = "";

export function Mitte() {
  const drei = ist3D(MERK_3D);
  // Beim Wechsel nach 3D das Zeichnen beenden: dort gibt es nur die Auswahl.
  useEffect(() => {
    if (drei) setzeWerkzeug("auswahl");
  }, [drei]);
  useEffect(() => {
    addEventListener("keydown", tasteMitte);
    addEventListener("keyup", tasteAuf);
    // Beim ersten Anzeigen eines Geschosses alles zeigen.
    const stop1 = effect(() => {
      const g = geschossId.value;
      const gr = ansicht.groesse.value;
      const schluessel = `${sync.saveId.value}|${g}`;
      if (!g || gr.b === 0 || eingepasst === schluessel) return;
      eingepasst = schluessel;
      allesZeigen();
    });
    // Hat die Skizze Bedingungen, wird der Löser gebraucht (Zustand in der Kopfzeile, Ziehen).
    const stop2 = effect(() => {
      if (solverStand.value === "nein" && brauchtLoeser(skizze.value)) void ladeSolver().catch(() => undefined);
    });
    return () => {
      removeEventListener("keydown", tasteMitte);
      removeEventListener("keyup", tasteAuf);
      stop1();
      stop2();
    };
  }, []);

  const g = aktuellesGeschoss.value;
  if (!g) {
    return (
      <Karte pfad={["Grundriss"]}>
        <Sec>
          <p>In diesem Speicherstand gibt es noch kein Geschoss.</p>
          <Klein style="margin-top:4px">Lege links ein Geschoss an. Danach zeichnest du hier seinen Grundriss.</Klein>
        </Sec>
      </Karte>
    );
  }
  if (drei) {
    return (
      <Karte pfad={["Grundriss", geschossName(g)]} rechts={<Kopf3D geschossId={g.id} />}>
        <Raumbild geschossId={g.id} />
      </Karte>
    );
  }
  const s = skizze.value;
  const w = werkzeug.value;
  const leer = s.linien.size === 0 && s.objekte.size === 0 && !ketteAktiv(kette.value);
  const gr = ansicht.groesse.value;
  return (
    <Karte pfad={["Grundriss", geschossName(g)]} rechts={<Kopf />}>
      <Meldung />
      <div class="canvas gr-canvas">
        <Zeichenflaeche
          ansicht={ansicht}
          raster_cm={zeichnen.value.raster_cm}
          label={`Grundriss ${geschossName(g)}`}
          cursor={beschaeftigt.value ? "progress" : w === "auswahl" ? "default" : "crosshair"}
          onZeigerAb={(z) => zeigerAb(z, trefferVon(z.ev.target))}
          onZeigerBewegt={zeigerBewegt}
          onZeigerAuf={zeigerAuf}
          onZeigerWeg={zeigerWeg}
          onDoppelklick={doppelklick}
          onLeertaste={leertaste}
          onKontextmenue={(z, tastatur) => oeffneGrundrissMenue(z, trefferVon(z.ev.target), tastatur)}
          darueber={
            leer && gr.b > 0 ? (
              <text class="gr-leer" x={gr.b / 2} y={gr.h / 2} text-anchor="middle">
                Zeichne Wände mit dem Werkzeug Wand (W).
              </text>
            ) : null
          }
        >
          <Plan />
          <Vorschau />
        </Zeichenflaeche>
      </div>
    </Karte>
  );
}

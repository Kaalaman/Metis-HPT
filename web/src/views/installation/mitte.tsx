import { computed } from "@preact/signals";
import { useEffect } from "preact/hooks";
import type { Punkt } from "../../../../shared/installation/geo.ts";
import { artVon, GEWERKE } from "../../../../shared/installation/katalog.ts";
import { GEWERK_REIHENFOLGE, INST_PUNKT, type Gewerk, type InstElement } from "../../../../shared/installation/model.ts";
import { fange, type FangKontext } from "../../../../shared/sketch/snap.ts";
import { Ansicht3D, ist3D, Umschalter3D, vereine } from "../../drei/index.ts";
import { aktuellesGeschoss, geschossName } from "../../geschosse.ts";
import { auswahl, geschossId, setzeAuswahl, zeichnen } from "../../state.ts";
import * as sync from "../../sync.ts";
import { Karte, Klein, Knopf, Sec, type PfadTeil } from "../../ui/index.ts";
import {
  ansicht,
  anzeige,
  fotosZeigen,
  auswahlInst,
  gewerk,
  instImGeschoss,
  melde,
  raeume,
  raumBei,
  rueckgaengig,
  setzeFotosZeigen,
  sichtbar,
  verlaufInfo,
  wiederholen,
  wz,
} from "./daten.ts";
import { raeume as raeumeMitFlaechen } from "../raeume/daten.ts";
import { flaecheImRaum, fotoSzene } from "../raeume/drei.ts";
import { useFotoTexturen } from "../raeume/fotos.tsx";
import { baueInstallationSzene } from "./drei.ts";
import { ladeBibliothek, materialVon } from "../bibliothek/index.tsx";
import { leitungsQuerschnitt } from "../../../../shared/installation/mass.ts";
import { beende3D, brich3DAb, kette3D, klick3D, leitungsKennung, nimm3DZurueck } from "./drei-daten.ts";
import { kettenVorschau, zielFlaechen, type ZielEingang } from "./drei-zeichnen.ts";
import { elementName, fmtLaengeCm, pfadStufen, stuetzpunkte, svgPunkte, symbolTransform, treffe, type Treffer } from "./logik.ts";
import {
  AusbauUnterlage,
  ausbauFuerGeschoss,
  baueAusbauSzene,
  boxAus,
  einrichtungZeigen,
  fangGeometrie,
  grundrissBox,
  grundrissSzene,
  GrundrissUnterlage,
  setzeEinrichtungZeigen,
  tipptInFeld,
  Zeichenflaeche,
  zeigeAlles,
  zuBildschirm,
  type ZeigerInfo,
} from "./unterlage.tsx";
import { istKettenWerkzeug, kettenLaenge, kettenStart, zugZiel, type Werkzeug } from "./werkzeug.ts";
import { ElementBild, Griffe, SymbolBild } from "./zeichnung.tsx";
import { oeffneInstallationsMenue } from "./kontextaktion.ts";

/** Schlüssel, unter dem der Umschalter 2D/3D dieser Ansicht gemerkt wird. */
export const MERK_3D = "installation";

/** Fangweite und Ziehschwelle in Pixeln (Bedienung, kein Maß im Modell). */
const FANG_PX = 10;
const TREFFER_PX = 7;
const ZIEH_PX = 4;

/** Cursor fangen: Wandkanten und -ecken, Symbole, Raster; in einer Kette auch Winkel und Fluchten. Alt setzt aus. */
function fang(roh: Punkt, alt: boolean, start: Punkt | null, ohne?: ReadonlySet<string>): Punkt {
  const g = geschossId.peek();
  if (!g || alt) return roh;
  const basis = fangGeometrie(g).peek();
  const zeigt = sichtbar.peek();
  const punkte = [...basis.punkte];
  for (const e of instImGeschoss.peek()) {
    if (e.type === INST_PUNKT && zeigt[e.data.gewerk] && !ohne?.has(e.id)) punkte.push({ id: e.id, x: e.data.x, y: e.data.y });
  }
  const kontext: FangKontext = { punkte, linien: basis.linien };
  if (start) kontext.start = start;
  const z = zeichnen.peek();
  return fange(roh, kontext, {
    raster_cm: z.raster_cm,
    radius_cm: FANG_PX / ansicht.zoom.peek(),
    winkelSchritt_grad: z.winkelfang_grad,
    mittelpunkte: false,
    fluchten: start != null,
    winkel: start != null,
  }).punkt;
}

export function alleZeigen(): void {
  const g = geschossId.peek();
  if (!g) return;
  const punkte: Punkt[] = [];
  const box = grundrissBox(g);
  if (box) punkte.push({ x: box.minX, y: box.minY }, { x: box.maxX, y: box.maxY });
  for (const e of instImGeschoss.peek()) {
    if (e.type === INST_PUNKT) punkte.push(e.data);
    else for (const s of stuetzpunkte(e)) punkte.push(s.punkt);
  }
  zeigeAlles(ansicht, boxAus(punkte));
}

/** Ziel der Stufe "Geschoss" in der Pfadleiste: nichts gewählt, kein Zeichnen, in 2D der ganze Grundriss. */
function zurUebersicht(): void {
  melde({ art: "werkzeug", werkzeug: { art: "auswahl" } });
  setzeAuswahl([]);
  if (!ist3D(MERK_3D)) alleZeigen();
}

function ankerVon(t: Treffer, elemente: readonly InstElement[]): Punkt | null {
  const el = elemente.find((e) => e.id === t.id);
  if (!el) return null;
  if (t.stuetz) {
    const s = stuetzpunkte(el).find((q) => q.teil === t.stuetz!.teil && q.index === t.stuetz!.index);
    return s ? s.punkt : null;
  }
  return el.type === INST_PUNKT ? { x: el.data.x, y: el.data.y } : null;
}

function zeigerAb(z: ZeigerInfo): void {
  if (z.ev.button !== 0) return;
  const st = wz.peek();
  const zoom = ansicht.zoom.peek();
  const ev = z.ev;
  const ids = auswahlInst.peek().map((e) => e.id);
  let treffer: Treffer | null = null;
  let anker: Punkt | null = null;
  if (st.werkzeug.art === "auswahl") {
    const g = gewerk.peek();
    const liste = sichtbar.peek()[g] ? instImGeschoss.peek() : [];
    treffer = treffe(liste, z.modell, { tol_cm: TREFFER_PX / zoom, zoom, gewerk: g, auswahl: new Set(ids) });
    if (treffer) anker = ankerVon(treffer, liste);
  }
  const raum = st.werkzeug.art === "heizkreis" && st.werkzeug.modus === "raum" ? raumBei(z.modell) : null;
  melde({
    art: "ab",
    roh: z.modell,
    punkt: fang(z.modell, ev.altKey, kettenStart(st)),
    treffer,
    anker,
    umschalt: ev.shiftKey,
    auswahl: ids,
    raum: raum ? { key: raum.key, punkte: raum.punkte } : null,
    schwelle_cm: ZIEH_PX / zoom,
  });
}

/** Rechte Maustaste: mit dem Werkzeug „Auswahl“ zählt das Element unter dem Zeiger (wie beim Klick). */
function kontextmenue(z: ZeigerInfo, tastatur: boolean): void {
  let treffer: Treffer | null = null;
  if (!tastatur && wz.peek().werkzeug.art === "auswahl") {
    const g = gewerk.peek();
    const zoom = ansicht.zoom.peek();
    const liste = sichtbar.peek()[g] ? instImGeschoss.peek() : [];
    treffer = treffe(liste, z.modell, { tol_cm: TREFFER_PX / zoom, zoom, gewerk: g, auswahl: new Set(auswahlInst.peek().map((e) => e.id)) });
  }
  oeffneInstallationsMenue(z.ev.clientX, z.ev.clientY, treffer, tastatur);
}

function zeigerBewegt(z: ZeigerInfo): void {
  const st = wz.peek();
  const zoom = ansicht.zoom.peek();
  let punkt: Punkt;
  if (st.zug) {
    const ohne = new Set(st.zug.art === "elemente" ? st.zug.ids : [st.zug.id]);
    punkt = fang(zugZiel(st, z.modell), z.ev.altKey, null, ohne);
  } else punkt = fang(z.modell, z.ev.altKey, istKettenWerkzeug(st.werkzeug) ? kettenStart(st) : null);
  melde({ art: "bewegt", roh: z.modell, punkt, schwelle_cm: ZIEH_PX / zoom });
}

function taste(ev: KeyboardEvent): void {
  if (tipptInFeld()) return;
  if (ist3D(MERK_3D)) {
    // In 3D wird nur mit dem Leitungswerkzeug gezeichnet (Kette in drei-daten.ts); sonst nur Esc.
    const zeichnet = leitungsKennung() != null;
    if (ev.key === "Escape") {
      if (kette3D.peek().length) brich3DAb();
      else if (zeichnet) melde({ art: "werkzeug", werkzeug: { art: "auswahl" } });
      else setzeAuswahl([]);
    } else if (zeichnet && ev.key === "Enter" && kette3D.peek().length) {
      ev.preventDefault();
      beende3D();
    } else if (zeichnet && ev.key === "Backspace" && kette3D.peek().length) {
      ev.preventDefault();
      nimm3DZurueck();
    }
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
  else if (ev.key === "Enter") {
    if (wz.peek().kette.length === 0) return; // Enter auf einem Knopf soll den Knopf auslösen
    ev.preventDefault();
    melde({ art: "enter" });
  } else if (ev.key === "Backspace") {
    if (wz.peek().kette.length) {
      ev.preventDefault();
      melde({ art: "zurueck" });
    }
  } else if (ev.key === "Delete") {
    melde({
      art: "entf",
      auswahl: auswahlInst.peek().map((e) => e.id),
    });
  }
}

function hinweis(w: Werkzeug, kette: number): string {
  switch (w.art) {
    case "auswahl":
      return "Klick wählt aus, Umschalt nimmt hinzu. Symbole und Griffe lassen sich ziehen. Entf löscht.";
    case "punkt":
      return `${artVon(w.kennung)?.name ?? "Symbol"}: Klick setzt. Fang auf Raster und Wände, Alt setzt den Fang aus. Esc beendet.`;
    case "leitung":
      return kette ? "Weiter klicken. Doppelklick oder Enter beendet, Rücktaste nimmt den letzten Punkt weg, Esc bricht ab." : `${artVon(w.kennung)?.name ?? "Leitung"}: ersten Punkt klicken.`;
    case "heizkreis":
      return w.modus === "raum"
        ? "Klick in einen erkannten Raum übernimmt dessen Fläche."
        : kette
          ? "Weiter klicken. Klick auf den ersten Punkt, Doppelklick oder Enter schließt die Fläche, Esc bricht ab."
          : "Fläche als Vieleck: erste Ecke klicken.";
    case "anschluss":
      return "Anschluss am Verteiler: Stelle klicken. Esc bricht ab.";
    case "zuleitung":
      return kette ? "Weiter klicken. Doppelklick oder Enter beendet, Esc bricht ab." : "Zuleitung: vom Heizkreis zum Verteiler klicken.";
  }
}

/** Die Installationselemente des Geschosses als 3D-Szene (ohne Unterlage). */
const instSzene = computed(() =>
  baueInstallationSzene({
    elemente: instImGeschoss.value,
    sichtbar: sichtbar.value,
    aktiv: gewerk.value,
    auswahl: new Set(auswahl.value),
    querschnitt: (materialId, lage) => leitungsQuerschnitt(materialVon(materialId), lage),
  }),
);

/** Klick in der 3D-Ansicht: wählt das Element (Umschalt nimmt hinzu bzw. heraus). */
function wahl3D(id: string | null, ev: { umschalt: boolean }): void {
  const alt = auswahl.peek();
  if (id === null) {
    if (!ev.umschalt) setzeAuswahl([]);
  } else if (!ev.umschalt) setzeAuswahl([id]);
  else setzeAuswahl(alt.includes(id) ? alt.filter((x) => x !== id) : [...alt, id]);
}

/**
 * Installation räumlich: Grundriss blass und stumm als Unterlage, auf Wunsch die Fotos der Räume
 * (Wände und Böden, entzerrt wie im Reiter „Räume“), darüber die sichtbaren Gewerke.
 */
function Raumbild(p: { geschossId: string }) {
  const inst = instSzene.value;
  const mitFotos = fotosZeigen.value;
  const alle = raeumeMitFlaechen.value;
  const fotos = useFotoTexturen(alle, mitFotos, true);
  const anzahl = [...fotos.values()].reduce((n, je) => n + [...je.values()].reduce((m, l) => m + l.length, 0), 0);
  const zeichnet = leitungsKennung() != null;
  const farbe = `var(${GEWERKE[gewerk.value].farbe})`;
  const kette = kette3D.value;
  const ziele: ZielEingang[] = zeichnet
    ? alle.flatMap((r) =>
        r.flaechen.flatMap((f) => {
          const g = flaecheImRaum(r, f);
          return g ? [{ raumKey: r.raumKey, flaecheKey: f.flaecheKey, art: f.art, punkte: g.punkte, loecher: g.loecher }] : [];
        }),
      )
    : [];
  const vorschau = kettenVorschau(kette, farbe);
  const szene = vereine(
    grundrissSzene(p.geschossId, { blass: true, stumm: true }),
    // Ausbau blass und stumm: nie Klickziel, auch nicht beim Zeichnen der Leitungen.
    baueAusbauSzene(ausbauFuerGeschoss(p.geschossId).value, { blass: true, stumm: true, einrichtung: einrichtungZeigen.value }),
    ...(mitFotos ? [fotoSzene(alle, fotos)] : []),
    inst,
    ...(zeichnet ? [{ flaechen: zielFlaechen(ziele, farbe), linien: vorschau.linien, marken: vorschau.marken }] : []),
  );
  return (
    <>
      <div class="canvas inst-canvas inst-drei">
        <Ansicht3D
          szene={szene}
          merkKey={MERK_3D}
          auswahl={auswahl.value}
          onWahl={wahl3D}
          {...(zeichnet ? { onPunkt: klick3D, onDoppelklick: beende3D } : {})}
          leerText="In diesem Geschoss ist noch nichts gezeichnet."
        />
      </div>
      {zeichnet ? (
        <p class="note inst-hinweis" role="status">
          {kette.length === 0
            ? "Leitung in 3D: auf Wände und Böden klicken – jeder Punkt wird in die Installationsebene des Aufbaus der Fläche gelegt. Ziehen dreht die Ansicht."
            : `${kette.length} Punkt${kette.length === 1 ? "" : "e"} gesetzt. Weiter klicken; Doppelklick oder Enter legt die Leitung an, Rücktaste nimmt den letzten Punkt weg, Esc bricht ab.`}{" "}
          {kette.length >= 2 ? (
            <Knopf klein art="pri" onClick={beende3D}>
              Leitung anlegen
            </Knopf>
          ) : null}
        </p>
      ) : null}
      <p class="cap inst-hinweis">
        <span class="inst-legende">
          <i /> Symbol auf Montagehöhe, mit Lot zum Boden
        </span>
        <span class="inst-legende">
          <i class="hohl" /> ohne Höhe{inst.symboleOhneHoehe > 0 ? ` (${inst.symboleOhneHoehe})` : ""}: liegt auf dem Boden
        </span>
        Leitungen auf der Höhe ihrer Punkte{inst.leitungenOhneHoehe > 0 ? `; ohne Höhe (${inst.leitungenOhneHoehe}) auf dem Boden` : ""}. Mit Leitungsmaß des Materials in echter
        Größe um die Achse{inst.leitungenOhneMass > 0 ? `, ohne Maß (${inst.leitungenOhneMass}) nur als Linie` : ""}. Links eine Leitungsart wählen, um in 3D zu zeichnen; alles andere in 2D.
        <label class="inst-legende inst-fotos">
          <input type="checkbox" checked={mitFotos} onChange={(e) => setzeFotosZeigen((e.currentTarget as HTMLInputElement).checked)} />
          Fotos der Räume zeigen{mitFotos ? ` (${anzahl})` : ""}
        </label>
        <label class="inst-legende inst-fotos" title="Bauteile des Ausbaus (Balken, Stützen, Kanäle) sind immer zu sehen">
          <input type="checkbox" checked={einrichtungZeigen.value} onChange={(e) => setzeEinrichtungZeigen((e.currentTarget as HTMLInputElement).checked)} />
          Einrichtung zeigen
        </label>
      </p>
    </>
  );
}

export function Mitte() {
  const g = geschossId.value;
  const gw = gewerk.value;
  const zoom = ansicht.zoom.value;
  const st = wz.value;
  const zeigt = sichtbar.value;
  const elemente = anzeige.value;
  const gewaehlt = new Set(auswahl.value);
  const groesse = ansicht.groesse.value;
  const hatFlaeche = groesse.b > 0 && groesse.h > 0;
  const info = verlaufInfo();
  const drei = ist3D(MERK_3D);

  useEffect(() => {
    addEventListener("keydown", taste);
    // Leitungsmaße der Materialien für die Darstellung in echter Größe.
    void ladeBibliothek();
    return () => removeEventListener("keydown", taste);
  }, []);
  // Beim ersten Anzeigen und beim Geschosswechsel alles zeigen.
  useEffect(() => {
    if (g && hatFlaeche) alleZeigen();
  }, [g, hatFlaeche]);
  // Beim Wechsel zwischen 2D und 3D die angefangene Kette verwerfen; in 3D gibt es nur Auswahl und Leitungen.
  useEffect(() => {
    brich3DAb();
    const w = wz.peek().werkzeug;
    if (drei && w.art !== "auswahl" && w.art !== "leitung") melde({ art: "werkzeug", werkzeug: { art: "auswahl" } });
    else if (w.art !== "auswahl") melde({ art: "werkzeug", werkzeug: w });
  }, [drei]);

  // Pfadleiste: Geschoss führt zur Übersicht des Geschosses, das Gewerk hebt die Auswahl auf.
  const pfad: PfadTeil[] = pfadStufen({
    geschoss: g ? geschossName(aktuellesGeschoss.value) : null,
    gewerk: GEWERKE[gw].name,
    auswahl: auswahlInst.value.map(elementName),
  }).map((s) =>
    s.ziel === "geschoss"
      ? { text: s.text, zu: zurUebersicht, title: `Ganzes Geschoss zeigen: ${s.text}` }
      : s.ziel === "gewerk"
        ? { text: s.text, zu: () => setzeAuswahl([]), title: `Auswahl aufheben: ${s.text}` }
        : s.text,
  );
  if (!g) {
    return (
      <Karte pfad={pfad}>
        <Sec>
          <p>In diesem Speicherstand gibt es noch kein Geschoss.</p>
          <Klein style="margin-top:4px">Lege links ein Geschoss an und zeichne im Grundriss die Wände.</Klein>
        </Sec>
      </Karte>
    );
  }

  if (drei) {
    return (
      <Karte
        pfad={pfad}
        rechts={
          <span class="inst-kopf">
            <Umschalter3D merkKey={MERK_3D} />
          </span>
        }
      >
        <Raumbild geschossId={g} />
      </Karte>
    );
  }

  const w = st.werkzeug;
  const reihenfolge: Gewerk[] = [...GEWERK_REIHENFOLGE.filter((k) => k !== gw), gw].filter((k) => zeigt[k]);
  const farbe = `var(${GEWERKE[gw].farbe})`;
  const kette = st.kette;
  const vorschau = st.cursor && istKettenWerkzeug(w) && kette.length ? [...kette, st.cursor] : null;
  const laenge = kettenLaenge(st);
  const cursorPx = st.cursor ? zuBildschirm(ansicht.kamera.value, st.cursor) : null;
  const punktArt = w.art === "punkt" ? artVon(w.kennung) : undefined;
  const raumUnterCursor = w.art === "heizkreis" && w.modus === "raum" && st.cursor ? raumBei(st.cursor) : null;

  return (
    <Karte
      pfad={pfad}
      rechts={
        <span class="inst-kopf">
          <Knopf klein disabled={info.undo == null} onClick={rueckgaengig} title={info.undo != null ? `Rückgängig: ${info.undo} (Strg+Z)` : "Nichts rückgängig zu machen"}>
            Rückgängig
          </Knopf>
          <Knopf klein disabled={info.redo == null} onClick={wiederholen} title={info.redo != null ? `Wiederholen: ${info.redo} (Strg+Y)` : "Nichts zu wiederholen"}>
            Wiederholen
          </Knopf>
          <Knopf klein onClick={alleZeigen} title="Ansicht auf den ganzen Grundriss stellen">
            Alles zeigen
          </Knopf>
          <Umschalter3D merkKey={MERK_3D} />
        </span>
      }
    >
      <div class="canvas inst-canvas">
        <Zeichenflaeche
          ansicht={ansicht}
          raster_cm={zeichnen.value.raster_cm}
          label={`Installation ${GEWERKE[gw].name}, ${geschossName(aktuellesGeschoss.value)}`}
          cursor={st.zug?.bewegt ? "grabbing" : w.art === "auswahl" ? "default" : "crosshair"}
          onZeigerAb={zeigerAb}
          onZeigerBewegt={zeigerBewegt}
          onZeigerAuf={() => melde({ art: "auf" })}
          onZeigerWeg={() => {
            if (!wz.peek().zug) melde({ art: "weg" });
          }}
          onDoppelklick={() => melde({ art: "doppelklick" })}
          onKontextmenue={kontextmenue}
          darueber={
            laenge && cursorPx ? (
              <text class="inst-mass" x={cursorPx.x + 14} y={cursorPx.y - 12}>
                {fmtLaengeCm(laenge.stueck_cm)}
                {kette.length > 1 ? ` · gesamt ${fmtLaengeCm(laenge.gesamt_cm)}` : ""}
              </text>
            ) : null
          }
        >
          <GrundrissUnterlage geschossId={g} zoom={zoom} />
          <AusbauUnterlage elemente={ausbauFuerGeschoss(g).value} einrichtung={einrichtungZeigen.value} />
          {raumUnterCursor ? <polygon class="inst-raum-ziel" points={svgPunkte(raumUnterCursor.punkte)} style={{ "--gf": farbe }} /> : null}
          {reihenfolge.map((k) => (
            <g key={k} class={"gw inst-gw" + (k === gw ? "" : " dimmed")} style={{ "--gf": `var(${GEWERKE[k].farbe})` }}>
              {elemente
                .filter((e) => e.data.gewerk === k)
                .map((e) => (
                  <ElementBild key={e.id} el={e} zoom={zoom} sel={gewaehlt.has(e.id)} fremd={sync.selectedBy(e.id)} />
                ))}
            </g>
          ))}
          <g class="inst-gw" style={{ "--gf": farbe }}>
            {elemente
              .filter((e) => gewaehlt.has(e.id) && e.data.gewerk === gw && zeigt[gw])
              .map((e) => (
                <Griffe key={e.id} el={e} zoom={zoom} />
              ))}
            {vorschau ? (
              w.art === "heizkreis" ? (
                <polygon class="inst-vorschau flaeche" points={svgPunkte(vorschau)} />
              ) : (
                <polyline class="inst-vorschau" points={svgPunkte(vorschau)} />
              )
            ) : null}
            {kette.map((p, i) => (
              <circle key={i} class="inst-vorschau-punkt" cx={p.x} cy={p.y} r={3 / zoom} />
            ))}
            {punktArt && st.cursor ? (
              <g class="inst-geist" transform={symbolTransform(st.cursor, zoom)}>
                <SymbolBild symbol={punktArt.symbol} />
              </g>
            ) : null}
            {!punktArt && w.art !== "auswahl" && st.cursor ? <circle class="inst-fangpunkt" cx={st.cursor.x} cy={st.cursor.y} r={4 / zoom} /> : null}
          </g>
        </Zeichenflaeche>
      </div>
      <p class="cap inst-hinweis">
        {hinweis(w, kette.length)}
        {raeume.value.length === 0 && w.art === "heizkreis" && w.modus === "raum" ? " In diesem Geschoss ist noch kein geschlossener Raum gezeichnet." : ""}
      </p>
    </Karte>
  );
}

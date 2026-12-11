import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { FlaecheInfo, RaumInfo, VerlegeRechnung } from "../../modell/raumdaten.ts";
import { aktuellesGeschoss, geschossName } from "../../geschosse.ts";
import { bestaetige, Karte, Klein, Knopf, Li, Liste, Sec, type PfadTeil } from "../../ui/index.ts";
import { Ansicht3D, ist3D, Umschalter3D, vereine } from "../../drei/index.ts";
import { ausbauFuerGeschoss } from "../grundriss/ausbau/daten.ts";
import { baueAusbauSzene } from "../grundriss/ausbau/drei.ts";
import { punktInPolygon } from "../../../../shared/sketch/geometry.ts";
import {
  aussparungVerlaufInfo,
  deckeAusblenden,
  flaeche,
  geheZuOrt,
  geschossEbene,
  hilfslinienVon,
  raeume,
  raum,
  raumGewaehlt,
  rechnung,
  schicht,
  richtungModus,
  setzeRichtungAusLinie,
  setzeStart,
  startpunktModus,
  verwaist,
  verwerfeVerwaist,
  waehleFlaeche,
  waehleKeinenRaum,
  waehleRaum,
  waehleSchicht,
} from "./daten.ts";
import { baueGeschossSzene, baueRaumSzene, hatHoehe } from "./drei.ts";
import { pfadStufen, type PfadEingabe } from "./pfad.ts";
import { abwicklung, gebundeneLinien, hilfslinienAus, HL, kantenWinkel, linienAus, linienNachEckenAenderung, naechsteLinie, pfadText, punkteText, UMRISS, verwaistText, z } from "./logik.ts";
import { SystemBild } from "./system.tsx";
import { FotoAusrichtenKarte, FotoEbene, useFotoTexturen } from "./fotos.tsx";
import { fotoAusrichten } from "./foto-daten.ts";
import { anzeigePunkte, AussparungEbene, aussparungHinweise, MassLinien, trefferVon, ZeichenLeiste } from "./aussparung-ebene.tsx";
import { oeffneFlaechenMenue } from "./kontextaktion.ts";
import { Zeichenflaeche, type ZeigerInfo as ZfZeiger } from "../grundriss/Zeichenflaeche.tsx";
import { effect } from "@preact/signals";
import { zeichnen } from "../../state.ts";
import { laengeText, laengeZahl } from "../../ui/einheit.ts";
import {
  allesZeigen,
  ansicht,
  bearbeitbar,
  bearbeiten,
  doppelklick,
  FLAECHEN_WERKZEUGE,
  flaechenEbene,
  gewaehlt,
  macheRueckgaengig,
  macheWiederholen,
  px,
  schalteBearbeiten,
  setzeWerkzeug,
  taste,
  tasteAuf,
  werkzeug,
  auswahlIds,
  ziehEcken,
  ziehGruppe,
  ziehForm,
  zeichenModus,
  zeigerAb,
  zeigerAuf,
  zeigerBewegt,
  zeigerWeg,
} from "./zeichnen.ts";

/**
 * Mittlere Spalte: Raumübersicht mit Abwicklung oder die gewählte Fläche mit Verlegeplan (2D),
 * oder der Raum als Körper (3D, umschaltbar rechts in der Kopfzeile; nur Ansicht und Auswahl).
 */

/** Merk-Schlüssel des Renderers für Umschalter und Kamera dieser Ansicht. */
const MERK = "raum";

/**
 * Pfadleiste Geschoss › Raum › Fläche › Verlegeplan: Jede Stufe außer der letzten führt per Klick
 * (oder Tab + Eingabe) zu ihrer Ebene.
 */
function pfadTeile(r: RaumInfo, f?: FlaecheInfo | null, plan?: PfadEingabe["plan"]): PfadTeil[] {
  const g = aktuellesGeschoss.value;
  const stufen = pfadStufen({
    geschoss: g ? { id: g.id, name: geschossName(g) } : null,
    raum: { key: r.raumKey, name: r.name },
    flaeche: f ? { key: f.flaecheKey, name: f.name } : null,
    plan,
  });
  return stufen.map((st) => ({
    text: st.text,
    zu: st.aktuell ? undefined : () => geheZuOrt(st.ort),
    title: st.ebene === "geschoss" ? `Alle Räume: ${st.text}` : `Zu „${st.text}“`,
  }));
}

function Wert(p: { name: string; children: ComponentChildren }) {
  return (
    <span>
      <i>{p.name}</i>
      <b>{p.children}</b>
    </span>
  );
}

function Hinweise(p: { texte: readonly string[] }) {
  if (p.texte.length === 0) return null;
  return (
    <div class="rm-hinweise">
      {p.texte.map((t, i) => (
        <p key={i} class="note rm-warn">
          {t}
        </p>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Raumübersicht

function Kennleiste(p: { r: RaumInfo }) {
  const k = p.r.kennwerte;
  const hoehe = k.hoeheMin_cm == null || k.hoeheMax_cm == null ? null : k.hoeheMin_cm === k.hoeheMax_cm ? laengeText(k.hoeheMin_cm, 1) : `${laengeZahl(k.hoeheMin_cm, 1)} – ${laengeText(k.hoeheMax_cm, 1)}`;
  return (
    <div class="strip">
      <Wert name="Bodenfläche">{z(k.bodenflaeche_m2, 2, "m²")}</Wert>
      <Wert name="Wandflächen">{z(k.wandflaeche_m2, 2, "m²")}</Wert>
      <Wert name="Wände netto">{z(k.wandflaecheNetto_m2, 2, "m²")}</Wert>
      <Wert name="Decke">{z(k.deckenflaeche_m2, 2, "m²")}</Wert>
      <Wert name="Rauminhalt">{z(k.volumen_m3, 2, "m³")}</Wert>
      <Wert name="Umfang">{z(k.umfang_cm / 100, 2, "m")}</Wert>
      <Wert name="Raumhöhe">{hoehe ?? "–"}</Wert>
    </div>
  );
}

function Raumuebersicht(p: { r: RaumInfo }) {
  const r = p.r;
  // Erst die Größe schätzen, dann die Lücken so wählen, dass die zweizeilige Beschriftung hineinpasst.
  const grob = abwicklung(r.flaechen);
  const fs = Math.max(8, Math.max(grob.breite, grob.hoehe) / 46);
  const ab = abwicklung(r.flaechen, Math.max(60, fs * 3.2));
  const rand = Math.max(ab.breite, ab.hoehe) * 0.04 + 10;
  return (
    <Karte pfad={pfadTeile(r)} rechts={<Umschalter3D merkKey={MERK} />}>
      <Kennleiste r={r} />
      <Hinweise texte={r.hinweise} />
      <div class="canvas">
        <svg
          viewBox={`${-rand} ${-rand} ${ab.breite + 2 * rand} ${ab.hoehe + 2 * rand + fs * 2.6}`}
          role="img"
          aria-label={`Abwicklung ${r.name}: Boden, Decke und Wände`}
        >
          {ab.teile.map((t) => {
            const f = r.flaechen.find((x) => x.flaecheKey === t.flaecheKey);
            if (!f) return null;
            return (
              <g key={f.id} transform={`translate(${t.dx} ${t.dy})`}>
                <polygon
                  class="surf rm-surf"
                  points={punkteText(f.polygon)}
                  role="button"
                  tabIndex={0}
                  aria-label={`${f.name} öffnen`}
                  onClick={() => waehleFlaeche(f.flaecheKey)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      waehleFlaeche(f.flaecheKey);
                    }
                  }}
                >
                  <title>{`${f.name}: ${z(f.netto_m2, 2, "m²")} netto`}</title>
                </polygon>
                <FotoEbene f={f} />
                {f.aussparungen.map((a, i) => (
                  <polygon key={i} class="rm-aus" points={punkteText(a)} />
                ))}
                <text class="rm-lbl" style={{ fontSize: `${fs}px` }} x={t.breite / 2} y={t.hoehe + fs * 1.1} text-anchor="middle">
                  {f.name}
                </text>
                <text class="rm-lbl2" style={{ fontSize: `${fs * 0.8}px` }} x={t.breite / 2} y={t.hoehe + fs * 2.1} text-anchor="middle">
                  {z(f.netto_m2, 2, "m²")}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <Sec>
        <Klein>Abwicklung: oben Boden und Decke, darunter die Wände von innen gesehen, mit den sichtbaren Fotos der Flächen. Eine Fläche anklicken, um Aufbau und Verlegeplan festzulegen.</Klein>
      </Sec>
    </Karte>
  );
}

// ---------------------------------------------------------------- Fläche

function PlanBild(p: { rechnung: VerlegeRechnung }) {
  const r = p.rechnung;
  if (r.art === "system") return <SystemBild re={r} />;
  if (r.art === "platten") {
    return (
      <g>
        {r.layout.stuecke.map((s) => (
          <path key={s.id} class={"rm-st" + (s.ganz ? "" : " cut") + (s.zuKlein ? " klein" : "")} fill-rule="evenodd" d={pfadText(s.punkte, s.loecher)}>
            <title>
              {`${s.ganz ? "Ganze Platte" : "Zuschnitt"} ${z(s.laenge_mm, 0)} × ${z(s.breite_mm, 0)} mm${s.zuKlein ? " – kleiner als das Mindest-Reststück" : ""}`}
            </title>
          </path>
        ))}
        {r.einstellungen.randabstand_mm > 0 && r.layout.belegbar.punkte.length >= 3 ? (
          <polygon class="rm-rand" points={punkteText(r.layout.belegbar.punkte)} />
        ) : null}
      </g>
    );
  }
  return (
    <g>
      {r.ergebnis.stuecke.map((s, i) => (
        <line key={i} class="rm-latte" x1={s.von.x} y1={s.von.y} x2={s.bis.x} y2={s.bis.y}>
          <title>{`Latte ${z(s.laenge_mm, 0)} mm`}</title>
        </line>
      ))}
    </g>
  );
}

/**
 * Hilfslinien zum Zeichnen: Beim Bearbeiten mit der Vorschau einer gerade gezogenen Form, damit
 * gebundene Enden schon während des Ziehens mitlaufen. Die gezogene Linie selbst folgt nur dem Zeiger.
 */
function hilfslinienAnzeige(f: FlaecheInfo, edit: boolean, umriss: readonly { x: number; y: number }[]) {
  if (!edit) return hilfslinienVon(f);
  const z = ziehForm.value;
  const ecken = ziehEcken.value;
  const linien = z && ecken ? linienNachEckenAenderung(hilfslinienAus(f.element?.data), z.id, ecken) : hilfslinienAus(f.element?.data);
  const roh = linien.map((l) => {
    const id = HL + l.id;
    const [a, b] = anzeigePunkte(id, [l.a, l.b]);
    const gezogen = ziehForm.value?.id === id;
    if (gezogen) return { id: l.id, a: a ?? l.a, b: b ?? l.b };
    // In einer gezogenen Gruppe bleibt ein Ende nur an einer Ecke, die mitwandert.
    const g = ziehGruppe.value;
    if (g && g.ids.includes(id)) {
      const aus: typeof l = { id: l.id, a: a ?? l.a, b: b ?? l.b };
      if (l.anA && g.ids.includes(l.anA.form)) aus.anA = l.anA;
      if (l.anB && g.ids.includes(l.anB.form)) aus.anB = l.anB;
      return aus;
    }
    return { ...l, a: a ?? l.a, b: b ?? l.b };
  });
  const formen = f.aussparungenInfo.map((a) => ({ id: a.id, punkte: a.quelle === "nutzer" ? anzeigePunkte(a.id, a.punkte) : a.punkte }));
  return gebundeneLinien(roh, umriss, formen);
}

/** Schlüssel der zuletzt eingepassten Fläche: beim ersten Anzeigen wird „Alles zeigen“ ausgeführt. */
let eingepasst = "";

function Flaechenansicht(p: { r: RaumInfo; f: FlaecheInfo }) {
  const { r, f } = p;
  const d = f.detail;
  const s = schicht.value;
  const re = rechnung.value;
  const klickbar = startpunktModus.value && !!s?.plan && re?.art !== "system";
  // Richtung wählen: Klick auf eine Linie (Umriss, Aussparung, Hilfslinie) legt parallel dazu.
  const richtet = richtungModus.value && !!s?.plan && !!re && !re.grund;
  const [richtLinie, setzeRichtLinie] = useState<number | null>(null);
  const linien = richtet ? linienAus([f.polygon, ...f.aussparungen], hilfslinienVon(f).map((l) => [l.a, l.b] as const)) : [];
  const zielLinie = richtet && richtLinie != null ? (linien[richtLinie] ?? null) : null;
  useEffect(() => {
    if (!richtet) return;
    const esc = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") richtungModus.value = false;
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [richtet]);
  const b = d.breite_cm;
  const h = d.hoehe_cm;
  const vergleich = d.aufmass?.grundriss ?? null;
  // Schrift in fester Bildschirmgröße (12 px), wie im Grundriss.
  const fs = px(12);
  const start = re?.einstellungen.start ?? null;
  const winkel = ((re?.einstellungen.winkel_grad ?? 0) * Math.PI) / 180;
  const pfeil = Math.max(b, h) * 0.07;

  const klick = (q: { x: number; y: number }): void => {
    // Nahe an einer Ecke des Umrisses oder einer Aussparung: genau diese Ecke nehmen.
    const fang = px(10);
    let ziel = { x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 };
    let best = fang;
    for (const ecke of [...f.polygon, ...f.aussparungen.flat()]) {
      const dist = Math.hypot(ecke.x - q.x, ecke.y - q.y);
      if (dist < best) {
        best = dist;
        ziel = { x: ecke.x, y: ecke.y };
      }
    }
    setzeStart(ziel);
  };

  // Aussparungen zeichnen und bearbeiten (nur auf der Ebene der Fläche, nicht im Verlegeplan).
  const ebene = flaechenEbene.value;
  void bearbeiten.value;
  const edit = bearbeitbar.value;
  const zeichnet = edit && zeichenModus.value;
  const misst = edit && werkzeug.value === "mass";
  const wahl = gewaehlt.value;
  const gewaehlte = new Set(auswahlIds.value);
  const verlauf = aussparungVerlaufInfo();
  const umriss = edit ? anzeigePunkte(UMRISS, f.polygon) : f.polygon;
  useEffect(() => {
    if (!edit) return;
    window.addEventListener("keydown", taste);
    window.addEventListener("keyup", tasteAuf);
    return () => {
      window.removeEventListener("keydown", taste);
      window.removeEventListener("keyup", tasteAuf);
    };
  }, [edit]);
  // Beim Öffnen einer Fläche (oder eines Verlegeplans) alles zeigen, sobald die Zeichenfläche eine Größe hat.
  const ort = `${f.flaecheKey}|${s?.index ?? ""}`;
  useEffect(
    () =>
      effect(() => {
        const g = ansicht.groesse.value;
        if (g.b === 0 || eingepasst === ort) return;
        eingepasst = ort;
        allesZeigen();
      }),
    [ort],
  );
  const info = (zi: ZfZeiger) => ({ modell: zi.modell, bildschirm: zi.bildschirm, alt: zi.ev.altKey, umschalt: zi.ev.shiftKey });
  const zeigerDrueckt = (zi: ZfZeiger): void => {
    if (zi.ev.button !== 0) return;
    if (richtet) {
      const i = naechsteLinie(linien, zi.modell, px(10));
      const l = i != null ? linien[i] : undefined;
      if (l) setzeRichtungAusLinie(kantenWinkel(l[0], l[1]));
      setzeRichtLinie(null);
      return;
    }
    if (klickbar) {
      klick(zi.modell);
      return;
    }
    if (!edit) return;
    // Fokus aus einem Eingabefeld nehmen, damit die Tastatur (Länge tippen, Entf, Esc) hier ankommt.
    const aktiv = document.activeElement;
    if (aktiv instanceof HTMLElement && aktiv !== document.body) aktiv.blur();
    zeigerAb(info(zi), zeichenModus.peek() ? null : trefferVon(zi.ev.target));
  };

  const pfad = pfadTeile(r, f, s ? { index: s.index, name: `${s.planArt === "platten" ? "Verlegeplan" : "Lattung"} ${s.material?.name ?? ""}`.trim() } : null);

  const kopf = (
    <>
      {ebene ? (
        <button
          type="button"
          class={"btn sm rm-werkzeug" + (edit ? " pri" : "")}
          aria-pressed={edit}
          onClick={() => schalteBearbeiten(!edit)}
          title="Umriss nachmessen und anpassen, Aussparungen zeichnen und ändern"
        >
          {edit ? "Bearbeiten beenden" : "Fläche bearbeiten"}
        </button>
      ) : null}
      {edit ? (
        <>
          <span class="rm-werkzeuge" role="group" aria-label="Werkzeug">
            {FLAECHEN_WERKZEUGE.map((t) => (
              <button
                key={t.id}
                type="button"
                class={"btn sm" + (werkzeug.value === t.id ? " pri" : "")}
                aria-pressed={werkzeug.value === t.id}
                title={`${t.name} (${t.taste}): ${t.hinweis}`}
                onClick={(ev) => {
                  setzeWerkzeug(t.id);
                  (ev.currentTarget as HTMLElement).blur();
                }}
              >
                {t.name}
                <span class="gr-taste">{t.taste}</span>
              </button>
            ))}
          </span>
          <button type="button" class="btn sm" disabled={verlauf.undo == null} onClick={macheRueckgaengig} title={verlauf.undo != null ? `Rückgängig: ${verlauf.undo} (Strg+Z)` : "Nichts rückgängig zu machen"} aria-label="Rückgängig">
            ↶
          </button>
          <button type="button" class="btn sm" disabled={verlauf.redo == null} onClick={macheWiederholen} title={verlauf.redo != null ? `Wiederholen: ${verlauf.redo} (Strg+Y)` : "Nichts zu wiederholen"} aria-label="Wiederholen">
            ↷
          </button>
        </>
      ) : null}
      <button type="button" class="btn sm" onClick={allesZeigen} title="Zoom und Ausschnitt so stellen, dass die ganze Fläche sichtbar ist (Mausrad zoomt; Ziehen verschiebt, beim Bearbeiten mit Leertaste oder mittlerer Taste)">
        Alles zeigen
      </button>
      <button type="button" class={"btn sm" + (ebene ? "" : " rm-zurueck")} onClick={() => (s ? waehleSchicht(null) : waehleFlaeche(null))}>
        {s ? "Zur Fläche" : "Zur Raumübersicht"}
      </button>
      <Umschalter3D merkKey={MERK} />
    </>
  );

  const planHinweise: string[] = [];
  if (s && !s.plan) planHinweise.push("Für diese Schicht ist noch kein Verlegeplan angelegt (rechts anlegen).");
  if (re?.grund) planHinweise.push(re.grund);
  if (re) planHinweise.push(...re.hinweise);

  return (
    <Karte pfad={pfad} rechts={kopf}>
      <div class="strip">
        <Wert name="Maß">{`${laengeZahl(b, 1)} × ${laengeText(h, 1)}`}</Wert>
        <Wert name="Brutto">{z(f.brutto_m2, 2, "m²")}</Wert>
        <Wert name="Netto">{z(f.netto_m2, 2, "m²")}</Wert>
        <Wert name="Aussparungen">{String(f.aussparungen.length)}</Wert>
        {d.art === "decke" && d.neigung_grad > 0 ? (
          <>
            <Wert name="Neigung">{z(d.neigung_grad, 1, "°")}</Wert>
            <Wert name="schräge Länge">{laengeText(d.schraegeLaenge_cm, 1)}</Wert>
          </>
        ) : null}
        {d.art === "wand" && d.hoeheLinks_cm !== d.hoeheRechts_cm ? (
          <Wert name="Höhe links / rechts">{`${laengeZahl(d.hoeheLinks_cm, 1)} / ${laengeText(d.hoeheRechts_cm, 1)}`}</Wert>
        ) : null}
        {re?.art === "platten" && !re.grund ? (
          <>
            <Wert name="Platten">{z(re.reste?.platten_stueck, 0)}</Wert>
            <Wert name="ganze">{z(re.layout.kennzahlen.ganze, 0)}</Wert>
            <Wert name="Zuschnitte">{z(re.layout.kennzahlen.zuschnitte, 0)}</Wert>
            <Wert name="zu klein">{z(re.layout.kennzahlen.zuKlein, 0)}</Wert>
            <Wert name="Verschnitt">{z(re.reste?.verschnitt_prozent, 1, "%")}</Wert>
          </>
        ) : null}
        {re?.art === "system" && !re.grund && re.verlegung.ergebnis ? (
          <>
            <Wert name="Platten">{z(re.verlegung.ergebnis.plattenBestellung, 0)}</Wert>
            <Wert name="ganze">{z(re.verlegung.ergebnis.plattenGanz, 0)}</Wert>
            <Wert name="Zuschnitte">{z(re.verlegung.ergebnis.plattenZuschnitte, 0)}</Wert>
            <Wert name="Verschnitt">{z(re.verlegung.ergebnis.plattenVerschnitt_prozent, 1, "%")}</Wert>
            {!re.verlegung.ergebnis.ohneLeisten ? (
              <>
                <Wert name="Leisten">{z(re.verlegung.ergebnis.leistenBestellung, 0)}</Wert>
                <Wert name="Leisten Länge">{z(re.verlegung.ergebnis.leistenMeter, 2, "m")}</Wert>
              </>
            ) : null}
          </>
        ) : null}
        {re?.art === "lattung" && !re.grund ? (
          <>
            <Wert name="Latten">{z(re.ergebnis.anzahl, 0)}</Wert>
            <Wert name="Länge">{z(re.ergebnis.gesamtlaenge_m, 2, "m")}</Wert>
            <Wert name="Lieferlängen">{z(re.ergebnis.bedarf?.stueck, 0, "Stück")}</Wert>
          </>
        ) : null}
      </div>
      <Hinweise texte={[...aussparungHinweise(f), ...planHinweise]} />
      {edit ? <ZeichenLeiste /> : null}
      {richtet ? (
        <p class="note rm-modus" role="status">
          Richtung wählen: eine Linie anklicken (Umriss, Aussparung oder Hilfslinie), parallel dazu wird verlegt. Esc bricht ab.
        </p>
      ) : null}
      {klickbar ? (
        <p class="note rm-modus" role="status">
          Startpunkt setzen: in die Fläche klicken. Nahe an einer Ecke rastet der Punkt auf die Ecke.
        </p>
      ) : null}
      <div class="canvas gr-canvas rm-flaeche-canvas">
        <Zeichenflaeche
          ansicht={ansicht}
          raster_cm={edit ? zeichnen.value.raster_cm : 0}
          klasse={(klickbar || richtet || zeichnet || misst ? "rm-klick" : "") + (edit ? " rm-edit" : "")}
          cursor={klickbar || zeichnet || misst ? "crosshair" : richtet ? (zielLinie ? "pointer" : "crosshair") : "default"}
          linksSchiebt={!edit && !klickbar && !richtet}
          label={`${f.name}, ${r.name}${s ? ", mit Verlegeplan" : ""}`}
          onZeigerAb={zeigerDrueckt}
          onZeigerBewegt={(zi) => {
            if (richtet) setzeRichtLinie(naechsteLinie(linien, zi.modell, px(10)));
            else if (edit) zeigerBewegt(info(zi));
          }}
          onZeigerAuf={() => (edit ? zeigerAuf() : undefined)}
          onZeigerWeg={() => (edit ? zeigerWeg() : undefined)}
          onDoppelklick={() => doppelklick()}
          onKontextmenue={(zi, tastatur) =>
            oeffneFlaechenMenue(
              zi.ev.clientX,
              zi.ev.clientY,
              edit && !tastatur && !zeichenModus.peek() ? trefferVon(zi.ev.target) : null,
              tastatur,
              s?.plan && re?.art !== "system" ? () => klick(zi.modell) : null,
            )
          }
        >
          <polygon class="rm-grund" points={punkteText(umriss)} />
          <FotoEbene f={f} />
          {vergleich ? (
            <polygon class="rm-grundriss-ref" points={punkteText(vergleich)}>
              <title>Umriss laut Grundriss</title>
            </polygon>
          ) : null}
          {re && !re.grund ? <PlanBild rechnung={re} /> : null}
          {f.aussparungenInfo.map((a) => (
            <polygon
              key={a.id}
              class={"rm-aus" + (a.quelle === "nutzer" ? " nutzer" : "") + (a.quelle === "bauteil" ? " bauteil" : "") + (edit && a.quelle === "nutzer" ? " greifbar" : "") + (edit && gewaehlte.has(a.id) ? " on" : "")}
              data-aus={edit && a.quelle === "nutzer" ? a.id : undefined}
              points={punkteText(edit && a.quelle === "nutzer" ? anzeigePunkte(a.id, a.punkte) : a.punkte)}
            >
              <title>{`${a.name}: ${z(a.flaeche_m2, 2, "m²")}`}</title>
            </polygon>
          ))}
          {edit ? <polygon class="rm-umriss-hit" data-aus={UMRISS} points={punkteText(umriss)} /> : null}
          <polygon
            class={"rm-umriss" + (edit ? " greifbar" : "") + (edit && wahl === UMRISS ? " on" : "")}
            data-aus={edit ? UMRISS : undefined}
            points={punkteText(umriss)}
          >
            {edit ? <title>Umriss anklicken: Ecken ziehen, Maße und Diagonalen rechts eintragen</title> : null}
          </polygon>
          {hilfslinienAnzeige(f, edit, umriss).map((l) => {
            const id = HL + l.id;
            const [a, b] = [l.a, l.b];
            if (!a || !b) return null;
            return (
              <g key={l.id}>
                <line class={"rm-hilfslinie" + (edit && gewaehlte.has(id) ? " on" : "")} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
                {edit ? (
                  <line class="rm-linie-hit" data-aus={id} x1={a.x} y1={a.y} x2={b.x} y2={b.y}>
                    <title>{`Hilfslinie ${laengeText(Math.hypot(b.x - a.x, b.y - a.y), 1)}: anklicken, ziehen verschiebt`}</title>
                  </line>
                ) : null}
              </g>
            );
          })}
          {ebene ? <MassLinien f={f} fs={fs} edit={edit} /> : null}
          {edit ? <AussparungEbene f={f} fs={fs} /> : null}
          {zielLinie ? (
            <line class="rm-richtung-ziel" x1={zielLinie[0].x} y1={zielLinie[0].y} x2={zielLinie[1].x} y2={zielLinie[1].y}>
              <title>{`Parallel zu dieser Linie verlegen (${z(kantenWinkel(zielLinie[0], zielLinie[1]), 1, "°")})`}</title>
            </line>
          ) : null}
          {start && re && !re.grund && re.art !== "system" ? (
            <g class="rm-start">
              <line x1={start.x} y1={start.y} x2={start.x + Math.cos(winkel) * pfeil} y2={start.y + Math.sin(winkel) * pfeil} />
              <circle cx={start.x} cy={start.y} r={pfeil * 0.14} />
              <title>Startpunkt und Verlegerichtung</title>
            </g>
          ) : null}
          {/* Im Bearbeiten-Modus stehen die Kantenlängen am Umriss; die Gesamtmaße würden sie überdecken. */}
          {edit ? null : (
            <>
              <text class="rm-lbl2" style={{ fontSize: `${fs}px` }} x={b / 2} y={h + fs * 1.5} text-anchor="middle">
                {laengeText(b, 1)}
              </text>
              <text class="rm-lbl2" style={{ fontSize: `${fs}px` }} x={-fs * 0.6} y={h / 2} text-anchor="middle" transform={`rotate(-90 ${-fs * 0.6} ${h / 2})`}>
                {laengeText(h, 1)}
              </text>
            </>
          )}
        </Zeichenflaeche>
      </div>
      <Sec>
        <Klein>
          {d.art === "wand"
            ? "Wand von innen gesehen, Boden unten. "
            : d.art === "decke"
              ? "Decke in Draufsicht, bei Schrägen abgewickelt (in echter Länge). "
              : "Boden in Draufsicht wie im Grundriss. "}
          Gestrichelt: Öffnungen und Aussparungen.
          {edit
            ? " Werkzeuge und Tasten wie im Grundriss: V Auswahl, A Aussparung, H Hilfslinie, D Maß, Esc zurück zur Auswahl. Mausrad zoomt, Leertaste oder mittlere Taste + Ziehen verschiebt."
            : " Ziehen mit der Maus verschiebt die Ansicht, das Mausrad zoomt." +
              (ebene ? " „Fläche bearbeiten“: Umriss nachmessen und anpassen, Aussparungen zeichnen." : "")}
          {re?.art === "platten" && !re.grund ? " Weiß: ganze Platten. Getönt: Zuschnitte. Rot umrandet: kleiner als das Mindest-Reststück." : ""}
          {re?.art === "system" && !re.grund
            ? " Weiß: ganze Platten. Getönt: Zuschnitte; gestrichelt umrandet: aus einem Reststück. Dunkel: Leisten. Rot umrandet: kürzer als die Mindestlänge. Die Nummern nennen die Platte, aus der ein Stück kommt (7a, 7b = zwei Stücke aus Platte 7)."
            : ""}
          {re?.art === "lattung" && !re.grund ? " Linien: Achsen der Latten." : ""}
        </Klein>
      </Sec>
    </Karte>
  );
}

// ---------------------------------------------------------------- 3D

/** Alle Räume des Geschosses als Körper; ein Klick wählt den Raum. */
function Geschoss3D() {
  const alle = raeume.value;
  const fotos = useFotoTexturen(alle);
  const gid = aktuellesGeschoss.value?.id ?? "";
  const ausbau = gid ? ausbauFuerGeschoss(gid).value : [];
  // Einrichtung und Bauteile aus dem Grundriss-Modus „Ausbau“, nicht anklickbar.
  const szene = useMemo(() => vereine(baueGeschossSzene(alle, fotos), baueAusbauSzene(ausbau, { stumm: true })), [alle, fotos, ausbau]);
  const ohneHoehe = alle.filter((r) => !hatHoehe(r));
  return (
    <Karte pfad={["Räume", geschossName(aktuellesGeschoss.value)]} rechts={<Umschalter3D merkKey={MERK} />}>
      <Hinweise texte={ohneHoehe.map((r) => `${r.name}: Raumhöhe fehlt, gezeigt werden nur der Boden und Wände mit eigener Wandhöhe.`)} />
      <div class="canvas rm-drei">
        <Ansicht3D szene={szene} merkKey={`${MERK}:${aktuellesGeschoss.value?.id ?? ""}`} onWahl={(id) => (id ? waehleRaum(id) : undefined)} leerText="In diesem Geschoss gibt es noch keinen Raum." />
      </div>
      <Sec>
        <Klein>Alle Räume des Geschosses, oben offen, mit den sichtbaren Fotos an Wänden und Böden. Einen Raum anklicken, um ihn mit Decke und Flächen zu sehen.</Klein>
      </Sec>
    </Karte>
  );
}

/**
 * Gespeicherte Räume ohne erkannten Raum im Grundriss (Wandzug offen, Raum mit einem anderen
 * verschmolzen …). Die Daten bleiben gespeichert und greifen wieder, sobald der Raum wieder erkannt
 * wird; gelöscht wird nur auf ausdrücklichen Wunsch.
 */
function Verwaiste() {
  const liste = verwaist.value;
  if (liste.length === 0) return null;
  const verwerfen = async (v: (typeof liste)[number]): Promise<void> => {
    const name = v.name || "Raum ohne Namen";
    const ja = await bestaetige({
      titel: `Daten von „${name}“ löschen?`,
      text: `Gespeichert sind: ${verwaistText(v)}. Das Löschen lässt sich nicht rückgängig machen.`,
      ok: "Löschen",
    });
    if (ja) verwerfeVerwaist(v);
  };
  return (
    <Sec titel="Gespeicherte Räume ohne Raum im Grundriss">
      <div class="rm-verwaist">
        {liste.map((v) => (
          <div key={v.raumKey} class="rm-aus-zeile">
            <span class="t">
              {v.name || "Raum ohne Namen"}
              <span class="cap rm-unter">{verwaistText(v)}</span>
            </span>
            <Knopf klein label={`Daten von ${v.name || "Raum ohne Namen"} löschen`} onClick={() => void verwerfen(v)}>
              Daten löschen
            </Knopf>
          </div>
        ))}
      </div>
      <Klein>
        Diese Räume werden im Grundriss gerade nicht erkannt – der Wandzug ist offen, oder der Raum ist mit einem anderen verschmolzen. Ihre Daten bleiben gespeichert und gelten wieder, sobald der Raum wieder
        entsteht (der gespeicherte Punkt im Rauminneren liegt dann wieder in einem eigenen Raum).
      </Klein>
    </Sec>
  );
}

/** 2D, Ebene des Geschosses: die Räume als Liste; ein Klick öffnet den Raum. */
function Raumliste() {
  const alle = raeume.value;
  return (
    <Karte pfad={["Räume", geschossName(aktuellesGeschoss.value)]} rechts={<Umschalter3D merkKey={MERK} />}>
      <Sec titel="Räume dieses Geschosses">
        <Liste>
          {alle.map((x) => (
            <Li key={x.raumKey} titel={x.name} n={z(x.flaeche_m2, 2, "m²")} onClick={() => waehleRaum(x.raumKey)} />
          ))}
        </Liste>
      </Sec>
      <Sec>
        <Klein>Einen Raum anklicken, um seine Abwicklung mit Boden, Decke und Wänden zu sehen.</Klein>
      </Sec>
      <Verwaiste />
    </Karte>
  );
}

/** Der gewählte Raum als Körper; ein Klick auf eine Fläche wählt sie wie in der Abwicklung. */
function Raum3D(p: { r: RaumInfo; f: FlaecheInfo | null }) {
  const { r, f } = p;
  const s = schicht.value;
  const ohneDecke = deckeAusblenden.value;
  const key = f?.flaecheKey ?? null;
  const alleFotos = useFotoTexturen([r]);
  const fotos = alleFotos.get(r.raumKey);
  const ausbauAlle = ausbauFuerGeschoss(r.geschossId).value;
  const szene = useMemo(() => {
    // Ausbau dieses Raums (Mitte im lichten Umriss), nicht anklickbar.
    const imRaum = ausbauAlle.filter((e) => punktInPolygon(e.data, r.polygon));
    return vereine(baueRaumSzene(r, { gewaehlteFlaeche: key, deckeAusblenden: ohneDecke, ...(fotos ? { fotos } : {}) }), baueAusbauSzene(imRaum, { stumm: true }));
  }, [r, key, ohneDecke, fotos, ausbauAlle]);
  const auswahl = useMemo(() => (key ? [key] : []), [key]);
  const mitHoehe = hatHoehe(r);
  const pfad = pfadTeile(r, f);
  const kopf = (
    <>
      <button type="button" class="btn sm rm-zurueck" onClick={() => (f ? waehleFlaeche(null) : waehleKeinenRaum())}>
        {f ? "Zur Raumübersicht" : "Alle Räume"}
      </button>
      <Umschalter3D merkKey={MERK} />
    </>
  );
  return (
    <Karte pfad={pfad} rechts={kopf}>
      <Kennleiste r={r} />
      <Hinweise texte={r.hinweise} />
      {mitHoehe ? (
        <div class="rm-drei-wahl">
          <label class="rm-haken">
            <input type="checkbox" checked={ohneDecke} onChange={(e) => (deckeAusblenden.value = (e.currentTarget as HTMLInputElement).checked)} />
            Decke ausblenden
          </label>
        </div>
      ) : null}
      <div class="canvas rm-drei">
        {/* Kamera je Raum merken: Mit einer gemeinsamen Kamera läge ein anderer Raum außerhalb des Bildes. */}
        <Ansicht3D szene={szene} merkKey={`${MERK}:${r.geschossId}:${r.raumKey}`} auswahl={auswahl} onWahl={(id) => waehleFlaeche(id)} />
      </div>
      <Sec>
        <Klein>
          {mitHoehe
            ? "Raum als Körper: Wände halb durchsichtig, Öffnungen und Aussparungen als Löcher, sichtbare Fotos auf ihren Flächen. Eine Fläche anklicken, um sie zu wählen; Aufbau und Maße stehen rechts."
            : "Ohne Raumhöhe werden nur der Boden und Wände mit eigener Wandhöhe gezeigt."}
          {mitHoehe && ohneDecke ? " Gestrichelt: Umriss der ausgeblendeten Decke; eine gewählte Deckenfläche wird trotzdem gezeigt." : ""}
          {s ? " Der Verlegeplan wird nur in 2D gezeichnet." : ""}
        </Klein>
      </Sec>
    </Karte>
  );
}

export function Mitte() {
  const g = aktuellesGeschoss.value;
  const r = raum.value;
  const f = flaeche.value;
  const drei = ist3D(MERK);
  // Ausrichten eines Fotos geht vor, auch in 3D (sonst bliebe der Knopf „Ausrichten“ ohne Wirkung).
  if (g && r && f && fotoAusrichten.value && !schicht.value) return <FotoAusrichtenKarte f={f} foto={fotoAusrichten.value} pfad={pfadTeile(r, f)} />;
  if (g && r && drei) return raumGewaehlt.value ? <Raum3D r={r} f={f} /> : <Geschoss3D />;
  if (!g || !r) {
    return (
      <Karte pfad={g ? ["Räume", geschossName(g)] : ["Räume"]}>
        <Sec>
          <p>{g ? "In diesem Geschoss gibt es noch keinen Raum." : "In diesem Speicherstand gibt es noch kein Geschoss."}</p>
          <Klein style="margin-top:4px">
            Räume werden aus dem Grundriss erkannt: Sobald Wände eine Fläche ganz umschließen, erscheint sie hier mit Boden, Wänden und Decke.
          </Klein>
        </Sec>
      </Karte>
    );
  }
  if (geschossEbene.value) return <Raumliste />;
  return f ? <Flaechenansicht r={r} f={f} /> : <Raumuebersicht r={r} />;
}

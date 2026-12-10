import { useEffect, useRef, useState } from "preact/hooks";
import type { Passpunkt, Pkt } from "../../../../shared/fotos.ts";
import { fotoUrl } from "../../api.ts";
import { entzerrtesBild, type Entzerrt } from "../../fotos.ts";
import { FOTO } from "../../../../shared/fotos.ts";
import type { FlaecheInfo, RaumInfo } from "../../modell/raumdaten.ts";
import * as sync from "../../sync.ts";
import { F, Hinweis, Karte, Klein, Knopf, Reihe, Sel, ZahlFeld, type PfadTeil } from "../../ui/index.ts";
import { fmtDatum } from "../../ui/zahl.ts";
import {
  ausrichten,
  beendeAusrichten,
  ebenenWahl,
  neueEbene,
  schichtenVon,
  setzeEbenenWahl,
  setzeFotoEbene,
  setzeNeueEbene,
  fotoGewaehlt,
  fotos,
  fuegeFotosHinzu,
  laedtHoch,
  loescheFoto,
  passpunktAktiv,
  setzeFoto,
  starteAusrichten,
  waehleFoto,
} from "./foto-daten.ts";
import { materialVon } from "../bibliothek/index.tsx";
import { ebenenOptionen, ebeneVon, bereichVon, flaechenPunkte, gezeigteFotos, imFoto, passpunkteFehler, passpunktMit, punktSchluessel, standardPasspunkte, type FotoEl } from "./foto-logik.ts";
import type { FotoTextur, FotoTexturen } from "./drei.ts";
import { punkteText } from "./logik.ts";

/**
 * Fotos an einer Fläche: entzerrt als Schicht in der Flächenansicht (`FotoEbene`), Ausrichten mit
 * vier Passpunkten (`FotoAusrichtenKarte`, ersetzt dabei die Flächenansicht in der Mitte) und der
 * Abschnitt "Fotos" in der rechten Spalte (`FotoAbschnitt`).
 */

/** Farben der vier Marken (auch rechts in der Liste). */
const MARKEN = ["#cf5136", "#2b78c5", "#23907f", "#b98200"] as const;

type Zustand = Entzerrt | { fehler: string } | null;

/** Entzerrtes Bild eines Fotos für den Bereich der Fläche; rechnet nur neu, wenn sich etwas ändert. */
function useEntzerrt(foto: FotoEl, bereich: { x0: number; y0: number; x1: number; y1: number }): Zustand {
  const [z, setZ] = useState<Zustand>(null);
  const pp = foto.data.passpunkte;
  const schluessel = JSON.stringify([foto.data.datei, pp, bereich]);
  useEffect(() => {
    if (!pp || passpunkteFehler(pp)) {
      setZ(null);
      return;
    }
    let aus = false;
    // Einen Takt warten, damit die Oberfläche erst zeichnet (das Entzerren dauert einen Moment).
    const uhr = setTimeout(() => {
      entzerrtesBild(foto.data.datei, pp, bereich).then(
        (e) => !aus && setZ(e),
        (e: unknown) => !aus && setZ({ fehler: e instanceof Error ? e.message : String(e) }),
      );
    }, 0);
    return () => {
      aus = true;
      clearTimeout(uhr);
    };
  }, [schluessel]);
  return z;
}

function EntzerrtesBild(p: { foto: FotoEl; bereich: { x0: number; y0: number; x1: number; y1: number }; clip?: string; deckkraft?: number }) {
  const z = useEntzerrt(p.foto, p.bereich);
  if (!z || "fehler" in z) return null;
  const r = z.raster;
  return (
    <image
      class="rm-foto"
      href={z.url}
      x={r.x0}
      y={r.y0}
      width={r.breite / r.pxProCm}
      height={r.hoehe / r.pxProCm}
      preserveAspectRatio="none"
      opacity={p.deckkraft ?? p.foto.data.deckkraft}
      clip-path={p.clip ? `url(#${p.clip})` : undefined}
    >
      <title>{p.foto.data.titel || "Foto"}</title>
    </image>
  );
}

/**
 * Schicht mit allen sichtbaren, ausgerichteten Fotos einer Fläche, auf den Umriss beschnitten
 * (Flächenansicht und Raumübersicht; Koordinaten der Fläche).
 */
export function FotoEbene(p: { f: FlaecheInfo }) {
  const liste = gezeigteFotos(sync.byType(FOTO).value, p.f, { schichten: schichtenVon(p.f), nur: ebenenWahl(p.f) });
  if (liste.length === 0) return null;
  const bereich = bereichVon(p.f.polygon);
  const clip = `rm-foto-clip-${p.f.id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  return (
    <g class="rm-fotos">
      <defs>
        <clipPath id={clip}>
          <polygon points={punkteText(p.f.polygon)} />
        </clipPath>
      </defs>
      {liste.map((x) => (
        <EntzerrtesBild key={x.id} foto={x} bereich={bereich} clip={clip} />
      ))}
    </g>
  );
}

/**
 * Entzerrte Fotos aller Flächen der gegebenen Räume für die 3D-Ansichten, je `raumKey` und
 * `flaecheKey`. Rechnet im Hintergrund (dieselben Bilder wie in der Flächenansicht, aus dem
 * Zwischenspeicher); ein Foto, das sich nicht entzerren lässt, fehlt einfach. `an = false`
 * rechnet nichts (leere Karte). Reihenfolge je Fläche wie in `gezeigteFotos` (hintere Schichten
 * zuerst); `installationVorn` legt Fotos auf einer Installationsebene nach vorn.
 */
export function useFotoTexturen(raeume: readonly RaumInfo[], an = true, installationVorn = false): FotoTexturen {
  const elemente = sync.byType(FOTO).value;
  const auftraege = an
    ? raeume.flatMap((r) =>
        r.flaechen.flatMap((f) => {
          const bereich = bereichVon(f.polygon);
          return gezeigteFotos(elemente, f, { schichten: schichtenVon(f), nur: ebenenWahl(f), installationVorn }).map((foto) => ({ raum: r.raumKey, key: f.flaecheKey, foto, bereich }));
        }),
      )
    : [];
  const schluessel = JSON.stringify(auftraege.map((a) => [a.raum, a.key, a.foto.id, a.foto.data.datei, a.foto.data.passpunkte, a.foto.data.deckkraft, a.bereich]));
  const [karte, setKarte] = useState<FotoTexturen>(new Map());
  useEffect(() => {
    if (auftraege.length === 0) {
      setKarte(new Map());
      return;
    }
    let aus = false;
    const uhr = setTimeout(() => {
      void Promise.allSettled(auftraege.map((a) => entzerrtesBild(a.foto.data.datei, a.foto.data.passpunkte!, a.bereich))).then((ergebnisse) => {
        if (aus) return;
        const neu = new Map<string, Map<string, FotoTextur[]>>();
        ergebnisse.forEach((e, i) => {
          if (e.status !== "fulfilled") return;
          const a = auftraege[i]!;
          const r = e.value.raster;
          const t: FotoTextur = { url: e.value.url, x0: r.x0, y0: r.y0, x1: r.x0 + r.breite / r.pxProCm, y1: r.y0 + r.hoehe / r.pxProCm, deckkraft: a.foto.data.deckkraft };
          const je = neu.get(a.raum) ?? new Map<string, FotoTextur[]>();
          je.set(a.key, [...(je.get(a.key) ?? []), t]);
          neu.set(a.raum, je);
        });
        setKarte(neu);
      });
    }, 0);
    return () => {
      aus = true;
      clearTimeout(uhr);
    };
  }, [schluessel]);
  return karte;
}

// ---------------------------------------------------------------- Ausrichten (Mitte)

interface Sicht {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Punkt im Koordinatensystem des SVG (viewBox) aus einem Zeiger-Ereignis. */
function svgPunkt(svg: SVGSVGElement, ev: { clientX: number; clientY: number }): Pkt {
  const m = svg.getScreenCTM();
  if (!m) return { x: 0, y: 0 };
  const q = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse());
  return { x: q.x, y: q.y };
}

/** Das Foto mit den vier Marken. Ziehen verschiebt eine Marke, Mausrad zoomt, Ziehen im Leeren verschiebt die Ansicht. */
function FotoMitMarken(p: { foto: FotoEl; pp: Passpunkt[]; onPp: (pp: Passpunkt[], fertig: boolean) => void }) {
  const { breite: B, hoehe: H } = p.foto.data;
  const ganz: Sicht = { x: -B * 0.03, y: -H * 0.03, w: B * 1.06, h: H * 1.06 };
  const [sicht, setSicht] = useState<Sicht>(ganz);
  const svg = useRef<SVGSVGElement>(null);
  const zug = useRef<{ art: "marke"; i: number } | { art: "schieben"; start: Pkt; sicht: Sicht } | null>(null);
  const [geladen, setGeladen] = useState<"fehler" | "ok">("ok");
  // Letzter Stand der Marken: Beim schnellen Ziehen kommt das Loslassen vor dem nächsten Zeichnen.
  const letzte = useRef(p.pp);
  letzte.current = p.pp;
  useEffect(() => setSicht(ganz), [p.foto.id]);

  // Größe der Marken in Bildpixeln, so dass sie auf dem Bildschirm etwa gleich groß bleiben.
  const breitePx = svg.current?.clientWidth || 600;
  const k = Math.max(sicht.w / breitePx, sicht.h / (svg.current?.clientHeight || 400));
  const rad = 9 * k;

  const ab = (ev: PointerEvent): void => {
    if (!svg.current || ev.button !== 0) return;
    const ziel = (ev.target as Element).closest("[data-marke]");
    const pt = svgPunkt(svg.current, ev);
    svg.current.setPointerCapture(ev.pointerId);
    if (ziel) {
      const i = Number(ziel.getAttribute("data-marke"));
      zug.current = { art: "marke", i };
      passpunktAktiv.value = i;
      return;
    }
    // Klick ins Foto mit gewählter Marke (rechts angeklickt): Marke dorthin setzen.
    const aktiv = passpunktAktiv.peek();
    if (aktiv != null && ev.shiftKey) {
      p.onPp(passpunktMit(p.pp, aktiv, { bild: imFoto(pt, B, H) }), true);
      return;
    }
    zug.current = { art: "schieben", start: { x: ev.clientX, y: ev.clientY }, sicht };
  };
  const bewegt = (ev: PointerEvent): void => {
    const z = zug.current;
    if (!z || !svg.current) return;
    if (z.art === "marke") {
      letzte.current = passpunktMit(letzte.current, z.i, { bild: imFoto(svgPunkt(svg.current, ev), B, H) });
      p.onPp(letzte.current, false);
    } else {
      const f = z.sicht.w / (svg.current.clientWidth || 1);
      const g = z.sicht.h / (svg.current.clientHeight || 1);
      const s = Math.max(f, g);
      setSicht({ ...z.sicht, x: z.sicht.x - (ev.clientX - z.start.x) * s, y: z.sicht.y - (ev.clientY - z.start.y) * s });
    }
  };
  const auf = (): void => {
    if (zug.current?.art === "marke") p.onPp(letzte.current, true);
    zug.current = null;
  };
  const rad_ = (ev: WheelEvent): void => {
    if (!svg.current) return;
    ev.preventDefault();
    const pt = svgPunkt(svg.current, ev);
    const f = Math.exp(ev.deltaY * 0.0015);
    const w = Math.min(ganz.w * 1.5, Math.max(B * 0.01, sicht.w * f));
    const s = w / sicht.w;
    setSicht({ x: pt.x - (pt.x - sicht.x) * s, y: pt.y - (pt.y - sicht.y) * s, w, h: sicht.h * s });
  };
  // Mausrad nicht passiv anmelden, sonst scrollt die Seite mit.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    el.addEventListener("wheel", rad_, { passive: false });
    return () => el.removeEventListener("wheel", rad_);
  });

  const zoomAuf = (i: number): void => {
    const q = p.pp[i]!.bild;
    const w = Math.max(B, H) * 0.12;
    setSicht({ x: q.x - w / 2, y: q.y - w / 2, w, h: w });
    passpunktAktiv.value = i;
  };

  return (
    <div class="rm-foto-pane">
      <div class="rm-foto-werkzeuge">
        <span class="cap">Foto</span>
        {p.pp.map((_, i) => (
          <button key={i} type="button" class={"btn sm" + (passpunktAktiv.value === i ? " pri" : "")} onClick={() => zoomAuf(i)} title={`Zu Marke ${i + 1} zoomen`}>
            <span class="rm-marke-farbe" style={{ background: MARKEN[i] }} />
            {i + 1}
          </button>
        ))}
        <button type="button" class="btn sm" onClick={() => setSicht(ganz)} title="Ganzes Foto zeigen">
          Ganzes Foto
        </button>
      </div>
      <svg
        ref={svg}
        class="rm-foto-svg"
        viewBox={`${sicht.x} ${sicht.y} ${sicht.w} ${sicht.h}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={ab}
        onPointerMove={bewegt}
        onPointerUp={auf}
        onPointerCancel={auf}
        role="img"
        aria-label={`Foto ${p.foto.data.titel} mit vier Marken zum Ausrichten`}
      >
        <image href={fotoUrl(p.foto.data.datei)} x={0} y={0} width={B} height={H} onLoad={() => setGeladen("ok")} onError={() => setGeladen("fehler")} />
        <polygon class="rm-foto-viereck" points={punkteText(p.pp.map((q) => q.bild))} />
        {p.pp.map((q, i) => (
          <g key={i} data-marke={i} class={"rm-foto-marke" + (passpunktAktiv.value === i ? " on" : "")} style={{ color: MARKEN[i] }}>
            <circle cx={q.bild.x} cy={q.bild.y} r={rad * 2.2} class="hit" />
            <circle cx={q.bild.x} cy={q.bild.y} r={rad} />
            <line x1={q.bild.x - rad * 1.8} y1={q.bild.y} x2={q.bild.x + rad * 1.8} y2={q.bild.y} />
            <line x1={q.bild.x} y1={q.bild.y - rad * 1.8} x2={q.bild.x} y2={q.bild.y + rad * 1.8} />
            <text x={q.bild.x + rad * 1.4} y={q.bild.y - rad * 1.2} style={{ fontSize: `${rad * 1.7}px` }}>
              {i + 1}
            </text>
          </g>
        ))}
      </svg>
      {geladen === "fehler" ? <Hinweis>Die Bilddatei fehlt auf dem Server (z. B. Projekt aus einer Datei eingelesen).</Hinweis> : null}
    </div>
  );
}

/** Vorschau: entzerrtes Foto auf der Fläche mit Umriss und Aussparungen zum Vergleichen. */
function Vorschau(p: { f: FlaecheInfo; foto: FotoEl; pp: Passpunkt[] }) {
  const b = bereichVon(p.f.polygon);
  const rand = Math.max(b.x1 - b.x0, b.y1 - b.y0) * 0.04;
  const fehler = passpunkteFehler(p.pp);
  const foto: FotoEl = { ...p.foto, data: { ...p.foto.data, passpunkte: p.pp } };
  const z = useEntzerrt(foto, b);
  return (
    <div class="rm-foto-pane">
      <div class="rm-foto-werkzeuge">
        <span class="cap">Entzerrt auf der Fläche</span>
      </div>
      <svg class="rm-foto-svg" viewBox={`${b.x0 - rand} ${b.y0 - rand} ${b.x1 - b.x0 + 2 * rand} ${b.y1 - b.y0 + 2 * rand}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Entzerrtes Foto auf der Fläche">
        <polygon class="rm-grund" points={punkteText(p.f.polygon)} />
        {!fehler ? <EntzerrtesBild foto={foto} bereich={b} deckkraft={1} /> : null}
        {p.f.aussparungen.map((a, i) => (
          <polygon key={i} class="rm-foto-kontrolle" points={punkteText(a)} />
        ))}
        <polygon class="rm-foto-kontrolle" points={punkteText(p.f.polygon)} />
        {p.pp.map((q, i) => (
          <circle key={i} class="rm-foto-pp" cx={q.flaeche.x} cy={q.flaeche.y} r={rand * 0.35} style={{ fill: MARKEN[i] }} />
        ))}
      </svg>
      {fehler ? <Hinweis>{fehler}</Hinweis> : z && "fehler" in z ? <Hinweis>{z.fehler}</Hinweis> : null}
    </div>
  );
}

/** Mitte beim Ausrichten: Foto mit Marken links, entzerrte Vorschau rechts. */
export function FotoAusrichtenKarte(p: { f: FlaecheInfo; foto: FotoEl; pfad: PfadTeil[] }) {
  const gespeichert = p.foto.data.passpunkte ?? standardPasspunkte(p.f.polygon, p.foto.data.breite, p.foto.data.hoehe);
  // Beim Ziehen lokal, beim Loslassen gespeichert (sonst ginge jede Mausbewegung an alle).
  const [lokal, setLokal] = useState<Passpunkt[] | null>(null);
  useEffect(() => setLokal(null), [JSON.stringify(gespeichert)]);
  const pp = lokal ?? gespeichert;
  useEffect(() => {
    const esc = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") beendeAusrichten();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  return (
    <Karte
      pfad={[...p.pfad, `Foto ausrichten: ${p.foto.data.titel || "Foto"}`]}
      rechts={
        <Knopf klein art="pri" onClick={beendeAusrichten} label="Fertig" title="Ausrichten beenden (Esc)">
          Fertig
        </Knopf>
      }
    >
      <p class="note rm-modus" role="status">
        Die vier Marken im Foto auf vier Punkte der Fläche ziehen – meist die Ecken der Wand, sonst z. B. Ecken von Tür oder Fenster (rechts zuordnen). Reihenfolge wie auf der Fläche: 1 links oben, 2 rechts oben, 3 rechts unten, 4 links unten. Mausrad zoomt, Ziehen im Foto verschiebt; Umschalt+Klick setzt die gewählte Marke an die Stelle.
      </p>
      <div class="rm-foto-aus">
        <FotoMitMarken
          foto={p.foto}
          pp={pp}
          onPp={(neu, fertig) => {
            if (fertig) {
              setLokal(neu);
              setzeFoto(p.foto.id, { passpunkte: neu });
            } else setLokal(neu);
          }}
        />
        <Vorschau f={p.f} foto={p.foto} pp={gespeichert} />
      </div>
    </Karte>
  );
}

// ---------------------------------------------------------------- Rechte Spalte

function Passpunkte(p: { f: FlaecheInfo; foto: FotoEl }) {
  const pp = p.foto.data.passpunkte;
  if (!pp) return null;
  const punkte = flaechenPunkte(p.f);
  const setze = (i: number, q: Pkt): void => setzeFoto(p.foto.id, { passpunkte: passpunktMit(pp, i, { flaeche: q }) });
  return (
    <>
      <h3 class="rm-h">Passpunkte auf der Fläche</h3>
      <Klein>Jede Marke im Foto gehört zu einem Punkt der Fläche. Zeigt das Foto nicht die ganze Wand, hier Tür- oder Fensterecken wählen oder Maße eintragen (von links und von oben).</Klein>
      {pp.map((q, i) => {
        const key = punktSchluessel(punkte, q.flaeche) ?? "";
        return (
          <div key={i} class={"rm-punkt rm-pp" + (passpunktAktiv.value === i ? " on" : "")} onFocusCapture={() => (passpunktAktiv.value = i)}>
            <span class="rm-pp-kopf">
              <span class="rm-marke-farbe" style={{ background: MARKEN[i] }} />
              Marke {i + 1}
            </span>
            <Sel
              label="Punkt"
              optionen={[...(key === "" ? ([["", "eigener Punkt"]] as const) : []), ...punkte.map((x) => [x.key, x.name] as const)]}
              wert={key}
              onChange={(k) => {
                const x = punkte.find((y) => y.key === k);
                if (x) setze(i, x.p);
              }}
            />
            <ZahlFeld label="von links" wert={q.flaeche.x} groesse="laenge" nachkomma={1} onCommit={(n) => n != null && setze(i, { x: n, y: q.flaeche.y })} />
            <ZahlFeld label="von oben" wert={q.flaeche.y} groesse="laenge" nachkomma={1} onCommit={(n) => n != null && setze(i, { x: q.flaeche.x, y: n })} />
          </div>
        );
      })}
      <Reihe>
        <Knopf klein onClick={() => setzeFoto(p.foto.id, { passpunkte: standardPasspunkte(p.f.polygon, p.foto.data.breite, p.foto.data.hoehe) })} title="Marken zurück auf die Vorgabe (Ecken der Fläche)">
          Zurücksetzen
        </Knopf>
      </Reihe>
    </>
  );
}

/** Abschnitt "Fotos" in den Eigenschaften einer Fläche. */
export function FotoAbschnitt(p: { f: FlaecheInfo }) {
  const liste = fotos.value;
  const foto = fotoGewaehlt.value;
  const aus = ausrichten.value === foto?.id;
  const fehler = foto ? passpunkteFehler(foto.data.passpunkte) : null;
  const schichten = schichtenVon(p.f);
  const ebenen = ebenenOptionen(schichten, (id) => materialVon(id)?.name);
  const zeige = ebenenWahl(p.f);
  const stand = foto ? ebeneVon(foto.data, schichten) : null;
  const kurz = (x: FotoEl): string => {
    const s = ebeneVon(x.data, schichten);
    return s.art === "oberflaeche" ? "" : s.art === "verwaist" ? "?" : s.installation ? `Inst. ${s.index + 1}` : `S${s.index + 1}`;
  };
  return (
    <>
      <h3 class="rm-h">Fotos ({liste.length})</h3>
      {liste.length === 0 ? (
        <Klein>Foto der Fläche hinzufügen, z. B. vor dem Verputzen: Es wird entzerrt und maßstäblich in die Ansicht gelegt, damit man später sieht, wo Leitungen liegen.</Klein>
      ) : (
        <div class="rm-foto-leiste" role="group" aria-label="Fotos dieser Fläche">
          {liste.map((x) => (
            <button
              key={x.id}
              type="button"
              class={"rm-foto-vs" + (x.id === foto?.id ? " on" : "") + (x.data.sichtbar ? "" : " aus")}
              onClick={() => waehleFoto(x.id)}
              title={x.data.titel || "Foto"}
              aria-pressed={x.id === foto?.id}
            >
              <img src={fotoUrl(x.data.datei, "vorschau")} alt={x.data.titel || "Foto"} loading="lazy" />
              {passpunkteFehler(x.data.passpunkte) ? <span class="rm-foto-marke-offen" title="Noch nicht ausgerichtet" /> : null}
              {kurz(x) ? <span class="rm-foto-ebene">{kurz(x)}</span> : null}
            </button>
          ))}
        </div>
      )}
      {schichten ? (
        <>
          {liste.length > 0 ? (
            <Sel
              label="Zeigen"
              optionen={[["alle", "Alle Ebenen (Oberfläche zuoberst)"], ...ebenen.map(([k, n]) => [k === "" ? "oberflaeche" : k, `Nur: ${n}`] as [string, string])]}
              wert={String(zeige)}
              onChange={(k) => setzeEbenenWahl(p.f, k === "alle" || k === "oberflaeche" ? k : Number(k))}
            />
          ) : null}
          <Sel label="Neue Fotos auf" optionen={ebenen} wert={neueEbene(p.f) == null ? "" : String(neueEbene(p.f))} onChange={(k) => setzeNeueEbene(p.f, k === "" ? null : Number(k))} />
        </>
      ) : (
        <Klein>Ohne Aufbau liegen Fotos auf der fertigen Oberfläche. Mit einem Aufbau lassen sie sich auf eine Schicht legen, z. B. auf die Installationsebene.</Klein>
      )}
      <Reihe>
        <Knopf klein disabled={laedtHoch.value} onClick={() => void fuegeFotosHinzu(p.f)} title="Foto wählen oder aufnehmen (am Handy/Tablet bietet das System die Kamera an)">
          {laedtHoch.value ? "Lädt hoch …" : "Foto hinzufügen"}
        </Knopf>
      </Reihe>
      {foto ? (
        <div class="rm-block">
          <F label="Titel" value={foto.data.titel} maxLength={120} placeholder="z. B. Elektro vor dem Putz" onCommit={(t) => setzeFoto(foto.id, { titel: t.trim() })} />
          {schichten || stand?.art === "verwaist" ? (
            <Sel
              label="Ebene"
              optionen={[...(stand?.art === "verwaist" ? ([["x", `Schicht ${stand.index + 1} (fehlt)`]] as [string, string][]) : []), ...ebenen]}
              wert={stand?.art === "verwaist" ? "x" : stand?.art === "schicht" ? String(stand.index) : ""}
              onChange={(k) => {
                if (k !== "x") setzeFotoEbene(foto.id, k === "" ? null : Number(k), p.f);
              }}
            />
          ) : null}
          {stand?.art === "verwaist" ? <Hinweis>Die Schicht, auf der dieses Foto lag, gibt es im Aufbau nicht mehr oder sie hat ein anderes Material. Bitte die Ebene neu wählen.</Hinweis> : null}
          <F label="Notiz" value={foto.data.notiz ?? ""} maxLength={2000} placeholder="frei" onCommit={(t) => setzeFoto(foto.id, { notiz: t.trim() })} />
          {foto.data.aufgenommen_am ? <Klein>{`Aufgenommen (Dateidatum): ${fmtDatum(foto.data.aufgenommen_am)}`}</Klein> : null}
          <label class="rm-haken">
            <input type="checkbox" checked={foto.data.sichtbar} onChange={(e) => setzeFoto(foto.id, { sichtbar: e.currentTarget.checked })} />
            <span>Zeigen (Fläche, Raumübersicht, 3D)</span>
          </label>
          <label class="rm-deckkraft">
            <span>Deckkraft</span>
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              value={Math.round(foto.data.deckkraft * 100)}
              onChange={(e) => setzeFoto(foto.id, { deckkraft: Number(e.currentTarget.value) / 100 })}
            />
            <span class="n">{Math.round(foto.data.deckkraft * 100)} %</span>
          </label>
          {fehler ? <Hinweis>{fehler === "Noch nicht ausgerichtet." ? "Noch nicht ausgerichtet: „Ausrichten“ und die vier Marken im Foto setzen." : fehler}</Hinweis> : null}
          <Reihe>
            <Knopf klein art={aus ? "pri" : undefined} onClick={() => (aus ? beendeAusrichten() : starteAusrichten(foto.id))}>
              {aus ? "Ausrichten beenden" : "Ausrichten"}
            </Knopf>
            <a class="btn sm" href={fotoUrl(foto.data.datei)} target="_blank" rel="noopener">
              Original öffnen
            </a>
            <Knopf klein onClick={() => void loescheFoto(foto.id)}>
              Entfernen
            </Knopf>
          </Reihe>
          {aus ? <Passpunkte f={p.f} foto={foto} /> : null}
          <Klein>Entzerrt wird nur die Ebene der Fläche; was davor liegt (Dosen, Rohre auf Putz), ist leicht versetzt. Objektivverzeichnung wird nicht herausgerechnet.</Klein>
        </div>
      ) : null}
    </>
  );
}

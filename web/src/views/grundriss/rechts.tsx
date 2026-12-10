import { EINRICHTUNG_SYMBOLE, istSymbol, SYMBOL_NAME } from "../../../../shared/einrichtung.ts";
import { einrichtungVon } from "../../modell/einrichtung.ts";
import { zeigeEinrichtung } from "../bibliothek/index.tsx";
import type { ComponentChildren } from "preact";
import type { ElementOp } from "../../../../shared/element.ts";
import {
  bedingungAnlegen,
  bedingungenUndMasseZu,
  benenne,
  benenneGeometrie,
  linieAendern,
  linieEnden,
  linieLaenge,
  linieWinkel,
  loeschen,
  massAendern,
  massAnlegen,
  massIstwert,
  OBJEKT,
  objektBezugSetzen,
  objektDrehen,
  objektVerschieben,
  objektWinkelAbsolut,
  OEFFNUNG,
  oeffnungVerschieben,
  punktVerschieben,
  raumBenennen,
  waende,
  wandSeiteUmkehren,
  type BedingungElement,
  type LinieElement,
  type MassElement,
  type ObjektArt,
  type ObjektData,
  type ObjektElement,
  type OeffnungArt,
  type OeffnungData,
  type OeffnungElement,
  type PunktElement,
  type Sketch,
  type WandBezug,
} from "../../../../shared/sketch/index.ts";
import { auswahl } from "../../state.ts";
import * as sync from "../../sync.ts";
import { F, Hinweis, Klein, Knopf, Kv, P, Reihe, Segment, Sel, ZahlFeld } from "../../ui/index.ts";
import { fmt, fmtEingabe, parseZahl } from "../../ui/zahl.ts";
import { einheitFuer, laengeKurz, laengenEinheit, laengeText } from "../../ui/einheit.ts";

/** Längen in Klartexten (Bedingungen, Maße): in der eingestellten Einheit ohne überflüssige Nullen. */
const laengeAnzeige = (cm: number): string => `${laengeKurz(cm, 2)} ${laengenEinheit()}`;
import { ausAnzeige, inAnzeige, nachkommaFuer } from "../../werte.ts";
import { BEDINGUNG_TEXT, bedingungsAngebote, MASS_TEXT, massAngebote } from "./angebote.ts";
import { abgelehnt, fuehreAus, raeume, skizze, type AusfuehrOptionen, type RaumInfo } from "./daten.ts";
import { fokusMass, legeMassAn, loescheAuswahl, raumAuswahl, waehle } from "./editor.ts";

const tu = (name: string, ops: readonly ElementOp[], opt?: AusfuehrOptionen): void => void fuehreAus(name, ops, opt);
const OHNE: AusfuehrOptionen = { loesen: false };

const BEZUG: readonly (readonly [WandBezug, string])[] = [
  ["innen", "Innenkante"],
  ["achse", "Achse"],
  ["aussen", "Außenkante"],
];
const OBJEKT_ART: readonly (readonly [ObjektArt, string])[] = [
  ["moebel", "Möbel"],
  ["treppe", "Treppe"],
  ["kamin", "Kamin"],
  ["schacht", "Schacht"],
];

function Titel(p: { children: ComponentChildren }) {
  return <h3 class="gr-titel">{p.children}</h3>;
}

/** Bedingungen und Maße an bestimmten Elementen, jeweils anklickbar und löschbar. */
function Abhaengige(p: { s: Sketch; ids: readonly string[] }) {
  const liste = bedingungenUndMasseZu(p.s, new Set(p.ids));
  if (liste.length === 0) return <Klein>Keine Bedingungen oder Maße.</Klein>;
  return (
    <div class="gr-abh">
      {liste.map((el) => (
        <div key={el.id} class="gr-abh-zeile">
          <button type="button" class="li" onClick={() => waehle([el.id])} title="Auswählen">
            <span class="t">{benenne(p.s, el.id, laengeAnzeige)}</span>
          </button>
          <Knopf klein label={`${benenne(p.s, el.id, laengeAnzeige)} löschen`} title="Löschen" onClick={() => tu("Bedingung löschen", loeschen(p.s, [el.id]), OHNE)}>
            ×
          </Knopf>
        </div>
      ))}
    </div>
  );
}

/** Passende Bedingungen und Maße zur Auswahl als Knöpfe. */
function Angebote(p: { s: Sketch; ids: readonly string[] }) {
  const bed = bedingungsAngebote(p.s, p.ids);
  const mas = massAngebote(p.s, p.ids);
  if (bed.length === 0 && mas.length === 0) return null;
  return (
    <>
      {bed.length > 0 ? (
        <>
          <Titel>Bedingung setzen</Titel>
          <Reihe>
            {bed.map((a) => (
              <Knopf
                key={a.art}
                klein
                disabled={a.vorhandenId !== undefined}
                title={a.vorhandenId !== undefined ? "Schon gesetzt" : undefined}
                onClick={() => tu(`Bedingung ${a.text}`, bedingungAnlegen(p.s, { art: a.art, refs: a.refs }).ops)}
              >
                {a.vorhandenId !== undefined ? "✓ " : ""}
                {a.text}
              </Knopf>
            ))}
          </Reihe>
        </>
      ) : null}
      {mas.length > 0 ? (
        <>
          <Titel>Maß anlegen</Titel>
          <Reihe>
            {mas.map((a) => (
              <Knopf key={a.art} klein onClick={() => void legeMassAn(a.art, a.refs)} title="Legt ein Maß mit dem jetzigen Wert an; den Wert änderst du danach hier rechts.">
                {a.text} {a.art === "winkel" ? `${fmtEingabe(a.wert, 1)}°` : `${laengeKurz(a.wert)} ${laengenEinheit()}`}
              </Knopf>
            ))}
          </Reihe>
        </>
      ) : null}
    </>
  );
}

const Loeschen = () => (
  <Knopf voll onClick={() => void loescheAuswahl()} title="Entf">
    Löschen
  </Knopf>
);

// ---------------------------------------------------------------- Linie (Wand / Hilfslinie)

function LiniePanel(p: { s: Sketch; l: LinieElement }) {
  const { s, l } = p;
  const id = l.id;
  const w = l.data.wand;
  const lang = linieLaenge(s, id) ?? 0;
  const langMass = [...s.masse.values()].find((m) => m.data.art === "laenge" && m.data.refs[0] === id && m.data.treibend);
  const setzeLaenge = (n: number) => {
    const ops = langMass ? massAendern(s, langMass.id, { wert: n }) : massAnlegen(s, { art: "laenge", refs: [id], wert: n, treibend: true }).ops;
    tu("Länge setzen", ops);
  };
  const istWand = l.data.art === "wand";
  return (
    <P art={istWand ? "Wand" : "Hilfslinie"} titel={w?.name || (istWand ? "Wand" : "Hilfslinie")} aktionen={<Loeschen />}>
      {istWand ? (
        <F label="Name" value={w?.name ?? ""} maxLength={60} placeholder="ohne Namen" onCommit={(t) => tu("Wand benennen", linieAendern(s, id, { wand: { name: t.trim() || undefined } as Partial<NonNullable<typeof w>> }), OHNE)} />
      ) : null}
      <ZahlFeld label="Länge" wert={lang} groesse="laenge" min={0.1} max={100000} nachkomma={2} onCommit={(n) => n != null && setzeLaenge(n)} />
      <Klein>{langMass ? "Die Länge ist durch ein Maß festgelegt; eine Eingabe ändert dieses Maß." : "Eine Eingabe legt ein Längenmaß an, das die Länge hält."}</Klein>
      <Kv name="Richtung">{fmt(linieWinkel(s, id) ?? 0, 1)}°</Kv>
      {istWand && w ? (
        <>
          <ZahlFeld label="Dicke" wert={w.dicke_cm} groesse="laenge" min={1} max={200} onCommit={(n) => n != null && tu("Wanddicke ändern", linieAendern(s, id, { wand: { dicke_cm: n } }), OHNE)} />
          <ZahlFeld
            label="Höhe"
            wert={w.hoehe_cm}
            groesse="laenge"
            min={1}
            max={2000}
            leerErlaubt
            onCommit={(n) => tu("Wandhöhe ändern", linieAendern(s, id, { wand: { hoehe_cm: n } }), OHNE)}
          />
          {w.hoehe_cm == null ? <Klein>Höhe leer = Raumhöhe des Geschosses.</Klein> : null}
          <Sel label="Maßbezug" optionen={BEZUG} wert={w.bezug} onChange={(bezug) => tu("Maßbezug ändern", linieAendern(s, id, { wand: { bezug } }), OHNE)} />
          <Reihe>
            <Knopf klein onClick={() => tu("Wandseite umkehren", wandSeiteUmkehren(s, id), OHNE)} title="Legt den Wandkörper auf die andere Seite der gezeichneten Linie (Leertaste)">
              Seite umkehren
            </Knopf>
            <Knopf klein onClick={() => tu("In Hilfslinie umwandeln", linieAendern(s, id, { art: "hilfslinie" }), OHNE)}>
              Zur Hilfslinie machen
            </Knopf>
          </Reihe>
        </>
      ) : (
        <Reihe>
          <Knopf klein onClick={() => tu("In Wand umwandeln", linieAendern(s, id, { art: "wand" }), OHNE)}>
            Zur Wand machen
          </Knopf>
        </Reihe>
      )}
      <Angebote s={s} ids={[id]} />
      <Titel>Bedingungen und Maße</Titel>
      <Abhaengige s={s} ids={[id, l.data.a, l.data.b]} />
    </P>
  );
}

// ---------------------------------------------------------------- Punkt

function PunktPanel(p: { s: Sketch; pt: PunktElement }) {
  const { s, pt } = p;
  const id = pt.id;
  const setze = (x: number, y: number) => tu("Punkt versetzen", punktVerschieben(s, id, x, y), { ziehen: [{ punktId: id, x, y }] });
  return (
    <P art="Punkt" titel="Punkt" aktionen={<Loeschen />}>
      <ZahlFeld label="x" wert={pt.data.x} groesse="laenge" nachkomma={2} onCommit={(n) => n != null && setze(n, pt.data.y)} />
      <ZahlFeld label="y" wert={pt.data.y} groesse="laenge" nachkomma={2} onCommit={(n) => n != null && setze(pt.data.x, n)} />
      <Klein>y zählt nach unten. Löschen entfernt auch die Linien an diesem Punkt.</Klein>
      <Angebote s={s} ids={[id]} />
      <Titel>Bedingungen und Maße</Titel>
      <Abhaengige s={s} ids={[id]} />
    </P>
  );
}

// ---------------------------------------------------------------- Raum

function RaumPanel(p: { s: Sketch; r: RaumInfo }) {
  const { s, r } = p;
  const benenneRaum = async (text: string) => {
    const name = text.trim();
    // Das Raum-Element trägt die Raum-id, an der Höhe, Flächen und Heizkreise hängen: Es wird mit
    // der Raum-id angelegt und beim Entfernen des Namens NICHT gelöscht (nur der Name wird leer).
    if (!name && !r.element) return;
    const ziel: Parameters<typeof raumBenennen>[1] = { raumElementId: r.raumId, wandIds: r.wandIds };
    // Der Anker bleibt, solange er im Raum liegt; die Raumpflege führt ihn sonst nach.
    if (!r.element?.data.anker) ziel.anker = { x: Math.round(r.labelPunkt.x * 100) / 100, y: Math.round(r.labelPunkt.y * 100) / 100 };
    // Fehlt das Raum-Element noch, entsteht es zuerst unbenannt und außerhalb des Verlaufs:
    // "Rückgängig" nimmt dann nur den Namen zurück, nicht den Raum (an ihm kann inzwischen mehr hängen).
    if (!r.element) sync.send(raumBenennen(s, ziel, "").ops);
    const b = raumBenennen(s, ziel, name);
    if (await fuehreAus(name ? "Raum benennen" : "Raumname entfernen", b.ops, OHNE)) waehle([b.id], b.id);
  };
  return (
    <P art="Raum" titel={r.anzeigeName}>
      <F label="Name" value={r.name} maxLength={60} placeholder={r.anzeigeName} onCommit={(t) => void benenneRaum(t)} />
      <F label="Fläche" value={fmt(r.flaeche_m2, 2)} einheit="m²" readOnly />
      <F label="Umfang" value={fmt(r.umfang_cm / 100, 2)} einheit="m" readOnly />
      <Klein>Lichte Maße an den raumseitigen Wandkanten. Zwischen den gezeichneten Linien: {fmt(r.flaecheBezug_m2, 2)} m².</Klein>
      {r.loecher.length > 0 ? <Kv name="Inseln im Raum">{r.loecher.length}</Kv> : null}
      <Titel>Wände ({r.wandIds.length})</Titel>
      <div class="gr-abh">
        {r.wandIds.map((id) => (
          <button key={id} type="button" class="li" onClick={() => waehle([id])}>
            <span class="t">{benenneGeometrie(s, id, laengeAnzeige)}</span>
          </button>
        ))}
      </div>
      {r.name ? null : <Hinweis>Der Raum ist erkannt, aber noch nicht benannt.</Hinweis>}
    </P>
  );
}

// ---------------------------------------------------------------- Öffnung

function OeffnungPanel(p: { s: Sketch; o: OeffnungElement }) {
  const { s, o } = p;
  const d = o.data;
  const lang = linieLaenge(s, d.wandId) ?? 0;
  const setze = (name: string, teil: Partial<OeffnungData>) => {
    const neu = { ...d, ...teil };
    if (teil.name === "") delete neu.name;
    tu(name, [{ op: "put", id: o.id, type: OEFFNUNG, data: neu }], OHNE);
  };
  const art = d.art === "tuer" ? "Tür" : "Fenster";
  const vomEnde = Math.max(0, lang - d.abstand_cm - d.breite_cm);
  return (
    <P art={art} titel={d.name || art} aktionen={<Loeschen />}>
      <F label="Name" value={d.name ?? ""} maxLength={60} placeholder="ohne Namen" onCommit={(t) => setze("Öffnung benennen", { name: t.trim() })} />
      <Sel<OeffnungArt>
        label="Art"
        optionen={[
          ["tuer", "Tür"],
          ["fenster", "Fenster"],
        ]}
        wert={d.art}
        onChange={(a) => setze("Art ändern", { art: a, aufschlag: a === "fenster" ? 0 : d.aufschlag || 1 })}
      />
      <ZahlFeld
        label="Breite"
        wert={d.breite_cm}
        groesse="laenge"
        min={1}
        max={5000}
        onCommit={(n) => n != null && tu("Breite ändern", oeffnungVerschieben(s, o.id, { breite_cm: n }), OHNE)}
      />
      <ZahlFeld label="Höhe" wert={d.hoehe_cm} groesse="laenge" min={1} max={2000} leerErlaubt onCommit={(n) => setze("Höhe ändern", { hoehe_cm: n })} />
      <ZahlFeld label="Brüstung" wert={d.bruestung_cm} groesse="laenge" min={0} max={2000} leerErlaubt onCommit={(n) => setze("Brüstung ändern", { bruestung_cm: n })} />
      <ZahlFeld
        label="Vom Wandanfang"
        wert={d.abstand_cm}
        groesse="laenge"
        min={0}
        nachkomma={2}
        onCommit={(n) => n != null && tu("Öffnung verschieben", oeffnungVerschieben(s, o.id, { abstand_cm: n }), OHNE)}
      />
      <ZahlFeld
        label="Vom Wandende"
        wert={vomEnde}
        groesse="laenge"
        min={0}
        nachkomma={2}
        onCommit={(n) => n != null && tu("Öffnung verschieben", oeffnungVerschieben(s, o.id, { abstand_cm: lang - d.breite_cm - n }), OHNE)}
      />
      <Sel<"-1" | "0" | "1">
        label="Aufschlag"
        optionen={[
          ["0", "keiner"],
          ["1", "zur rechten Seite der Wand"],
          ["-1", "zur linken Seite der Wand"],
        ]}
        wert={String(d.aufschlag) as "-1" | "0" | "1"}
        onChange={(a) => setze("Aufschlag ändern", { aufschlag: Number(a) as -1 | 0 | 1 })}
      />
      <Kv name="Wand">{benenneGeometrie(s, d.wandId, laengeAnzeige)}</Kv>
      <Klein>Abstände gelten entlang der gezeichneten Wandlinie bis zur Öffnungskante. Ändert sich die Wand, bleibt der Abstand vom Wandanfang.</Klein>
      {d.breite_cm > lang + 1e-6 ? <Hinweis>Die Öffnung ist breiter als die Wand ({laengeText(lang, 1)}).</Hinweis> : null}
    </P>
  );
}

// ---------------------------------------------------------------- Objekt

const SYMBOL_OPT: readonly (readonly [string, string])[] = EINRICHTUNG_SYMBOLE.map((s) => [s === "rechteck" ? "" : s, s === "rechteck" ? "kein Zeichen" : SYMBOL_NAME[s]] as const);

/** Möbel: Zeichen der Draufsicht, Höhe für 3D und Herkunft aus der Bibliothek. */
function MoebelFelder(p: { d: ObjektData; setze: (name: string, teil: Partial<ObjektData>) => void }) {
  const { d, setze } = p;
  const vorlage = einrichtungVon(d.vorlageId);
  const symbol = d.symbol && istSymbol(d.symbol) && d.symbol !== "rechteck" ? d.symbol : "";
  return (
    <>
      <Sel label="Zeichen" optionen={SYMBOL_OPT} wert={symbol} onChange={(s) => setze("Zeichen ändern", { symbol: s || undefined })} />
      <ZahlFeld
        label="Höhe"
        wert={d.hoehe_cm ?? null}
        groesse="laenge"
        min={1}
        max={5000}
        leerErlaubt
        onCommit={(n) => setze("Höhe ändern", { hoehe_cm: n ?? undefined })}
      />
      {d.vorlageId ? (
        <Klein>
          {vorlage ? (
            <>
              Aus der Bibliothek: „{vorlage.name}“{vorlage.richtwert ? " (Maße typische Richtwerte)" : ""}.{" "}
              <button type="button" class="bib-link" onClick={() => zeigeEinrichtung(vorlage.id)}>
                Ansehen
              </button>
            </>
          ) : (
            "Der Eintrag der Bibliothek, aus dem dieses Möbel stammt, ist nicht (mehr) vorhanden. Das Möbel bleibt, wie es ist."
          )}
        </Klein>
      ) : null}
      <Klein>Höhe leer = Darstellungshöhe in 3D. Maße und Zeichen sind eine Kopie: Änderungen in der Bibliothek wirken hier nicht.</Klein>
    </>
  );
}

function ObjektPanel(p: { s: Sketch; o: ObjektElement }) {
  const { s, o } = p;
  const d = o.data;
  const setze = (name: string, teil: Partial<ObjektData>) => tu(name, [{ op: "put", id: o.id, type: OBJEKT, data: { ...d, ...teil } }], OHNE);
  const wandOptionen: (readonly [string, string])[] = [["", "keine (Winkel absolut)"], ...waende(s).map((w) => [w.id, benenneGeometrie(s, w.id, laengeAnzeige)] as const)];
  const artName = OBJEKT_ART.find(([k]) => k === d.art)?.[1] ?? "Objekt";
  return (
    <P art={artName} titel={d.name || artName} aktionen={<Loeschen />}>
      <F label="Name" value={d.name} maxLength={60} onCommit={(t) => setze("Objekt benennen", { name: t.trim() })} />
      <Sel label="Art" optionen={OBJEKT_ART} wert={d.art} onChange={(art) => setze("Art ändern", { art })} />
      <ZahlFeld label="Breite" wert={d.breite_cm} groesse="laenge" min={1} max={5000} onCommit={(n) => n != null && setze("Breite ändern", { breite_cm: n })} />
      <ZahlFeld label="Tiefe" wert={d.tiefe_cm} groesse="laenge" min={1} max={5000} onCommit={(n) => n != null && setze("Tiefe ändern", { tiefe_cm: n })} />
      {d.art === "moebel" ? <MoebelFelder d={d} setze={setze} /> : null}
      <ZahlFeld label="Winkel" wert={d.winkel_grad} einheit="°" min={-360} max={360} nachkomma={2} onCommit={(n) => n != null && tu("Objekt drehen", objektDrehen(s, o.id, n), OHNE)} />
      <Sel label="Bezugswand" optionen={wandOptionen} wert={d.bezugWandId ?? ""} onChange={(id) => tu("Bezugswand ändern", objektBezugSetzen(s, o.id, id || undefined), OHNE)} />
      <Klein>
        {d.bezugWandId
          ? `Der Winkel zählt ab der Richtung dieser Wand; das Objekt dreht mit ihr mit. Im Plan: ${fmt(objektWinkelAbsolut(s, d), 1)}°.`
          : "0° = Breite waagrecht; positive Winkel drehen im Uhrzeigersinn."}
      </Klein>
      <ZahlFeld label="Mitte x" wert={d.x} groesse="laenge" nachkomma={2} onCommit={(n) => n != null && tu("Objekt verschieben", objektVerschieben(s, o.id, n, d.y), OHNE)} />
      <ZahlFeld label="Mitte y" wert={d.y} groesse="laenge" nachkomma={2} onCommit={(n) => n != null && tu("Objekt verschieben", objektVerschieben(s, o.id, d.x, n), OHNE)} />
    </P>
  );
}

// ---------------------------------------------------------------- Maß und Bedingung

function MassPanel(p: { s: Sketch; m: MassElement }) {
  const { s, m } = p;
  const d = m.data;
  const ist = massIstwert(s, d);
  // Längen in der Einheit aus den Einstellungen; Winkel in Grad.
  const u = d.art === "winkel" ? { einheit: "°", faktor: 1, stellen: 0 } : einheitFuer("laenge");
  const einheit = u.einheit;
  const wertModell = d.treibend ? d.wert : (ist ?? d.wert);
  const wert = inAnzeige(wertModell, u);
  const fokus = fokusMass.value === m.id;
  return (
    <P art="Maß" titel={`${MASS_TEXT[d.art]} ${fmtEingabe(wert, nachkommaFuer(2, u))} ${einheit}`} aktionen={<Loeschen />}>
      <F
        key={m.id + (d.treibend ? "t" : "a") + (fokus ? "f" : "")}
        label="Wert"
        value={fmtEingabe(wert, nachkommaFuer(3, u))}
        einheit={einheit}
        zahl
        readOnly={!d.treibend}
        autoFocus={fokus && d.treibend}
        onCommit={(text) => {
          const t = parseZahl(text);
          const n = t == null ? null : ausAnzeige(t, u);
          if (n == null || (d.art !== "winkel" && n <= 0) || Math.abs(n) > 100000) return false;
          fokusMass.value = null;
          tu("Maß ändern", massAendern(s, m.id, { wert: n }));
          return true;
        }}
      />
      <Segment
        label="Art des Maßes"
        optionen={[
          ["treibend", "steuert"],
          ["anzeige", "zeigt nur an"],
        ]}
        wert={d.treibend ? "treibend" : "anzeige"}
        onChange={(a) => {
          if ((a === "treibend") === d.treibend) return;
          // Beim Einschalten gilt der jetzige Wert, damit nichts springt.
          tu(a === "treibend" ? "Maß steuert" : "Maß zeigt nur an", massAendern(s, m.id, a === "treibend" ? { treibend: true, wert: Math.round((ist ?? d.wert) * 1000) / 1000 } : { treibend: false }));
        }}
      />
      <Klein>{d.treibend ? "Das Maß steuert die Geometrie: Wert ändern, die Zeichnung folgt." : "Anzeigemaß: zeigt den aktuellen Wert, hält nichts fest. Im Plan in Klammern."}</Klein>
      <Titel>Gemessen an</Titel>
      <div class="gr-abh">
        {d.refs.map((id) => (
          <button key={id} type="button" class="li" onClick={() => waehle([id])}>
            <span class="t">{benenneGeometrie(s, id, laengeAnzeige)}</span>
          </button>
        ))}
      </div>
      {d.art === "winkel" ? <Klein>Winkel von der ersten zur zweiten Linie, positiv im Uhrzeigersinn.</Klein> : null}
    </P>
  );
}

function BedingungPanel(p: { s: Sketch; b: BedingungElement }) {
  const { s, b } = p;
  return (
    <P art="Bedingung" titel={BEDINGUNG_TEXT[b.data.art]} aktionen={<Loeschen />}>
      <Kv name="Art">{BEDINGUNG_TEXT[b.data.art]}</Kv>
      <Kv name="Entstanden">{b.data.auto ? "automatisch beim Zeichnen" : "von Hand gesetzt"}</Kv>
      <Titel>Gilt für</Titel>
      <div class="gr-abh">
        {b.data.refs.map((id) => (
          <button key={id} type="button" class="li" onClick={() => waehle([id])}>
            <span class="t">{benenneGeometrie(s, id, laengeAnzeige)}</span>
          </button>
        ))}
      </div>
      {b.data.art === "fest" ? <Klein>Hält die Lage fest, die das Element beim Setzen hatte.</Klein> : null}
    </P>
  );
}

// ---------------------------------------------------------------- Spalte

export function Rechts() {
  const s = skizze.value;
  const ids = auswahl.value.filter((id) => !s.raeume.has(id));
  const raumId = raumAuswahl.value;
  // Nach einer abgelehnten Eingabe neu aufbauen: im Feld steht dann wieder der gültige Wert.
  const n = abgelehnt.value;

  if (ids.length === 0) {
    const r = raumId ? raeume.value.find((x) => x.id === raumId) : undefined;
    if (r) return <RaumPanel key={r.schluessel} s={s} r={r} />;
    return (
      <P art="Auswahl" titel="Nichts ausgewählt">
        <Klein>Klicke im Grundriss auf eine Wand, einen Raum, einen Punkt, ein Maß oder ein Objekt. Umschalt + Klick wählt mehrere.</Klein>
      </P>
    );
  }

  if (ids.length === 1) {
    const id = ids[0]!;
    const l = s.linien.get(id);
    if (l) return <LiniePanel key={id + n} s={s} l={l} />;
    const pt = s.punkte.get(id);
    if (pt) return <PunktPanel key={id + n} s={s} pt={pt} />;
    const o = s.oeffnungen.get(id);
    if (o) return <OeffnungPanel key={id + n} s={s} o={o} />;
    const ob = s.objekte.get(id);
    if (ob) return <ObjektPanel key={id + n} s={s} o={ob} />;
    const m = s.masse.get(id);
    if (m) return <MassPanel key={id + n} s={s} m={m} />;
    const b = s.bedingungen.get(id);
    if (b) return <BedingungPanel key={id + n} s={s} b={b} />;
    return (
      <P art="Auswahl" titel="Nicht in diesem Geschoss">
        <Klein>Das ausgewählte Teil gehört nicht zum Grundriss dieses Geschosses.</Klein>
      </P>
    );
  }

  const bekannt = ids.filter((id) => s.punkte.has(id) || s.linien.has(id) || s.oeffnungen.has(id) || s.objekte.has(id) || s.masse.has(id) || s.bedingungen.has(id));
  const angebote = bedingungsAngebote(s, ids).length + massAngebote(s, ids).length;
  return (
    <P art="Mehrfachauswahl" titel={`${ids.length} Teile ausgewählt`} aktionen={<Loeschen />}>
      <div class="gr-abh">
        {bekannt.map((id) => (
          <button key={id + n} type="button" class="li" onClick={() => waehle([id])}>
            <span class="t">
              {s.oeffnungen.has(id) ? (s.oeffnungen.get(id)!.data.art === "tuer" ? "Tür" : "Fenster") : s.objekte.has(id) ? s.objekte.get(id)!.data.name || "Objekt" : benenne(s, id, laengeAnzeige)}
            </span>
          </button>
        ))}
      </div>
      <Angebote s={s} ids={ids} />
      {angebote === 0 ? (
        <Klein>
          Für diese Kombination gibt es keine Bedingung. Möglich sind: eine oder zwei Linien, ein oder zwei Punkte, Punkt + Linie, zwei Punkte + Linie (Spiegelachse).
        </Klein>
      ) : null}
      {linieEnden(s, ids[0]!) && ids.length === 2 && s.linien.has(ids[1]!) ? <Klein>Die Reihenfolge der Auswahl zählt beim Winkel: von der ersten zur zweiten Linie.</Klein> : null}
    </P>
  );
}

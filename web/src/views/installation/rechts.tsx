import { useEffect, useState } from "preact/hooks";
import { auswerten } from "../../../../shared/installation/auswertung.ts";
import { artenVon, GEWERKE, leereEigenschaften, type Feld, type KatalogArt } from "../../../../shared/installation/katalog.ts";
import {
  INST_HEIZKREIS,
  INST_LEITUNG,
  INST_PUNKT,
  type Eigenschaften,
  type HeizkreisMuster,
  type InstElement,
  type InstHeizkreisData,
  type InstLeitungData,
  type InstPunktData,
} from "../../../../shared/installation/model.ts";
import {
  heizkreisRechnen,
  hoehenListe,
  leitungLaenge,
  leitungsHinweise,
  leitungsRohre,
  pruefeRohrPaar,
  raumKeyVonPunkt,
  ROHR_ROLLE_NAME,
  type LeitungLaenge,
} from "../../../../shared/installation/rechnen.ts";
import { leitungsQuerschnitt } from "../../../../shared/installation/mass.ts";
import { geschossDaten, geschosse } from "../../geschosse.ts";
import { schwerpunkt } from "../../../../shared/installation/geo.ts";
import { geheZu, geschossId, setzeAuswahl } from "../../state.ts";
import { F, Hinweis, Klein, Knopf, Kv, P, Reihe, Sel, ZahlEingabe, ZahlFeld, type Option } from "../../ui/index.ts";
import { ladeBibliothek, MaterialAuswahl, materialVon, zeigeMaterial } from "../bibliothek/index.tsx";
import { leitungsAussenmass, leitungsmassText, type MaterialRecord } from "../../../../shared/library.ts";
import { aendere, auswahlInst, dupliziere, gewerk, instImGeschoss, loesche, raumFlaechen, raumName, setzeWerkzeug, wz } from "./daten.ts";
import { artName, artVonElement, elementName, fmtZahl, fuegeSenkrechtEin, LEER, normWinkel, setzeAlleHoehen, setzeHoehe } from "./logik.ts";
import { wandVielecke } from "./unterlage.tsx";
import { laengeText } from "../../ui/einheit.ts";

type PunktEl = Extract<InstElement, { type: typeof INST_PUNKT }>;
type LeitungEl = Extract<InstElement, { type: typeof INST_LEITUNG }>;
type HeizkreisEl = Extract<InstElement, { type: typeof INST_HEIZKREIS }>;

const textOderNull = (t: string): string | null => t.trim() || null;

/* ---------- gemeinsame Felder ---------- */

function KatalogFelder(p: { felder: readonly Feld[]; werte: Eigenschaften; onChange: (e: Eigenschaften) => void }) {
  const setze = (key: string, v: string | number | null) => p.onChange({ ...p.werte, [key]: v });
  return (
    <>
      {p.felder.map((f) => {
        const v = p.werte[f.key] ?? null;
        if (f.art === "zahl") {
          return <ZahlFeld
              key={f.key}
              label={f.name}
              wert={typeof v === "number" ? v : null}
              einheit={f.einheit}
              groesse={f.einheit === "cm" ? "laenge" : undefined}
              leerErlaubt
              onCommit={(n) => setze(f.key, n)}
            />;
        }
        if (f.art === "auswahl") {
          const optionen: Option[] = [["", LEER], ...(f.optionen ?? []).map((o) => [o, o] as const)];
          const wert = v == null ? "" : String(v);
          if (wert && !optionen.some(([k]) => k === wert)) optionen.push([wert, wert]);
          return <Sel key={f.key} label={f.name} optionen={optionen} wert={wert} onChange={(w) => setze(f.key, w || null)} />;
        }
        return <F key={f.key} label={f.name} value={v == null ? "" : String(v)} onCommit={(t) => setze(f.key, textOderNull(t))} />;
      })}
    </>
  );
}

/** Art wechseln: vorhandene Angaben bleiben, Felder der neuen Art kommen leer dazu. */
function ArtWahl<T extends PunktEl | LeitungEl>(p: { el: T; form: "punkt" | "leitung" }) {
  const arten: KatalogArt[] = artenVon(p.el.data.gewerk, p.form);
  const optionen: Option[] = arten.map((a) => [a.kennung, a.name] as const);
  if (!arten.some((a) => a.kennung === p.el.data.art)) optionen.push([p.el.data.art, `${p.el.data.art} (nicht im Katalog)`]);
  return (
    <Sel
      label="Art"
      optionen={optionen}
      wert={p.el.data.art}
      onChange={(art) => aendere(p.el, { ...p.el.data, art, eigenschaften: { ...leereEigenschaften(art), ...p.el.data.eigenschaften } }, "Art ändern")}
    />
  );
}

/** Material eignet sich als Rohr, Kabel oder Kanal (Verlegeart „leitung“ oder mit Leitungsmaß). */
const istLeitungsMaterial = (m: MaterialRecord): boolean => m.verlegeart === "leitung" || m.leitungsmass != null;

/**
 * Optionaler Verweis auf ein Material der Bibliothek (nur Zuordnung, keine Werte werden übernommen).
 * `leitung`: Auswahl zuerst auf Rohre, Kabel und Kanäle begrenzt, und das Leitungsmaß wird gezeigt.
 */
function MaterialFeld(p: { el: InstElement; label?: string; leitung?: boolean }) {
  const [offen, setOffen] = useState(false);
  const [alle, setAlle] = useState(false);
  const id = p.el.data.materialId ?? null;
  useEffect(() => {
    if (id) void ladeBibliothek(); // für den Namen des zugeordneten Materials
  }, [id]);
  const m = materialVon(id);
  const setze = (materialId: string | null) => {
    aendere(p.el, { ...p.el.data, materialId }, materialId ? "Material zuordnen" : "Material entfernen");
    setOffen(false);
  };
  return (
    <div class="inst-material">
      <Kv name={p.label ?? "Material"}>{id ? (m ? m.name : "nicht in der Bibliothek") : LEER}</Kv>
      <Reihe>
        <Knopf klein onClick={() => setOffen(!offen)}>
          {offen ? "Schließen" : id ? "Ändern" : "Aus Bibliothek wählen"}
        </Knopf>
        {id && m ? (
          <Knopf
            klein
            title="Material in der Bibliothek öffnen"
            onClick={() => {
              zeigeMaterial(id);
              geheZu("bibliothek");
            }}
          >
            Zeigen
          </Knopf>
        ) : null}
        {id ? (
          <Knopf klein onClick={() => setze(null)}>
            Entfernen
          </Knopf>
        ) : null}
      </Reihe>
      {p.leitung && id ? <Klein>{massText(m)}</Klein> : null}
      {offen && p.leitung ? (
        <label class="cap">
          <input type="checkbox" checked={alle} onChange={(e) => setAlle(e.currentTarget.checked)} /> Alle Materialien zeigen, nicht nur Rohre, Kabel und Kanäle
        </label>
      ) : null}
      {offen ? <MaterialAuswahl gewaehlt={id} onWahl={(mat) => setze(mat.id)} filter={p.leitung && !alle ? istLeitungsMaterial : undefined} autoFocus /> : null}
    </div>
  );
}

function massText(m: MaterialRecord | undefined): string {
  const a = leitungsAussenmass(m);
  return a ? `Leitungsmaß: ${leitungsmassText(a)}` : "Das Material hat kein Leitungsmaß – die Leitung wird ohne echte Größe gezeigt.";
}

function Aktionen(p: { el: InstElement }) {
  return (
    <>
      <Knopf voll onClick={() => dupliziere(p.el)}>
        Duplizieren
      </Knopf>
      <Knopf voll onClick={() => loesche([p.el.id])}>
        Löschen
      </Knopf>
    </>
  );
}

/* ---------- Symbol ---------- */

function PunktEigenschaften(p: { el: PunktEl }) {
  const el = p.el;
  const d = el.data;
  const setze = (teil: Partial<InstPunktData>, name?: string) => aendere(el, { ...d, ...teil }, name);
  const raumFest = d.raumKey ? raumName(d.raumKey) : null;
  const raumLage = raumName(raumKeyVonPunkt(d, raumFlaechen.value));
  const winkel = d.winkel_grad ?? 0;
  return (
    <P art={artName(el)} titel={elementName(el)} aktionen={<Aktionen el={el} />}>
      <F label="Name" value={d.name} maxLength={80} onCommit={(t) => setze({ name: t.trim() }, "Umbenennen")} />
      <ArtWahl el={el} form="punkt" />
      <ZahlFeld label="Winkel" wert={winkel} einheit="°" nachkomma={1} onCommit={(n) => n != null && setze({ winkel_grad: normWinkel(n) }, "Drehen")} />
      <Reihe>
        <Knopf klein title="Um 90° gegen den Uhrzeigersinn drehen" onClick={() => setze({ winkel_grad: normWinkel(winkel - 90) }, "Drehen")}>
          ↺ 90°
        </Knopf>
        <Knopf klein title="Um 90° im Uhrzeigersinn drehen" onClick={() => setze({ winkel_grad: normWinkel(winkel + 90) }, "Drehen")}>
          ↻ 90°
        </Knopf>
      </Reihe>
      <ZahlFeld label="Montagehöhe" wert={d.hoehe_cm ?? null} groesse="laenge" leerErlaubt min={0} onCommit={(n) => setze({ hoehe_cm: n })} />
      <F label="Kreis" value={d.kreis ?? ""} maxLength={60} onCommit={(t) => setze({ kreis: textOderNull(t) })} />
      <KatalogFelder felder={artVonElement(el)?.felder ?? []} werte={d.eigenschaften} onChange={(eigenschaften) => setze({ eigenschaften })} />
      <Kv name="Raum">{raumFest ?? raumLage ?? LEER}</Kv>
      <Klein>{raumFest ? "Raum fest zugeordnet." : raumLage ? "Raum aus der Lage im Grundriss." : "Das Symbol liegt in keinem erkannten Raum."}</Klein>
      <MaterialFeld el={el} />
      <F label="Notiz" value={d.notiz ?? ""} maxLength={400} onCommit={(t) => setze({ notiz: t.trim() })} />
    </P>
  );
}

/* ---------- Leitung ---------- */

/** Geschosshöhe des Geschosses der Leitung; null, wenn das Geschoss fehlt. */
function geschossHoehe(id: string): number | null {
  const g = geschosse.value.find((x) => x.id === id);
  return g ? geschossDaten(g).hoehe_cm : null;
}

function LeitungHoehen(p: { el: LeitungEl }) {
  const el = p.el;
  const d = el.data;
  const hoehen = hoehenListe(d);
  const decke = geschossHoehe(d.geschossId);
  const setze = (neu: InstLeitungData | null, name: string) => {
    if (neu) aendere(el, neu, name);
  };
  return (
    <div class="inst-hoehen">
      <h3>Höhen der Stützpunkte</h3>
      <Klein>Über dem Boden des Geschosses (Oberkante Boden = 0, im Bodenaufbau negativ). Leer = keine Höhe, der Abschnitt zählt dann nur im Plan. „+ senkrecht“ setzt an derselben Stelle einen weiteren Punkt, dessen Höhe du danach einträgst.</Klein>
      {d.punkte.map((_, i) => (
        <div class="inst-hoehe" key={`${i}:${d.punkte.length}`}>
          <span class="n">Punkt {i + 1}</span>
          <ZahlEingabe wert={hoehen[i] ?? null} groesse="laenge" leerErlaubt onCommit={(n) => setze(setzeHoehe(d, i, n), "Höhe ändern")} />
          <Knopf klein title="Senkrechtes Stück an diesem Punkt einfügen" onClick={() => setze(fuegeSenkrechtEin(d, i, hoehen[i] ?? null), "Senkrechtes Stück einfügen")}>
            + senkrecht
          </Knopf>
        </div>
      ))}
      <Reihe>
        <Knopf klein onClick={() => setze(setzeAlleHoehen(d, 0), "Alle Höhen: Boden")}>
          Alle auf Boden
        </Knopf>
        {decke != null ? (
          <Knopf klein onClick={() => setze(setzeAlleHoehen(d, decke), "Alle Höhen: Decke")}>
            Alle an Decke ({laengeText(decke, 0)})
          </Knopf>
        ) : null}
        <Knopf klein onClick={() => setze(setzeAlleHoehen(d, null), "Höhen leeren")}>
          Leeren
        </Knopf>
      </Reihe>
    </div>
  );
}

const LAGE_OPT: readonly Option[] = [
  ["liegend", "liegend (Breite waagrecht)"],
  ["stehend", "stehend (Breite senkrecht)"],
];

const flachOderEckig = (materialId: string | null | undefined): boolean => {
  const a = leitungsAussenmass(materialVon(materialId ?? null));
  return a != null && a.querschnitt !== "rund";
};

/**
 * Abstand von Vorlauf und Rücklauf (Mitte zu Mitte), Seitentausch und Prüfung, ob sich die
 * Rohre überlappen (Abstand kleiner als die Außenbreite eines Rohrs mit Dämmung).
 */
function RohrPaarFelder(p: {
  abstand: number | null | undefined;
  getauscht: boolean | null | undefined;
  materialId: string | null | undefined;
  onAbstand: (n: number | null) => void;
  onTausch: (t: boolean) => void;
}) {
  const q = leitungsQuerschnitt(materialVon(p.materialId ?? null));
  const pr = pruefeRohrPaar(p.abstand, q?.breite_cm);
  return (
    <>
      <ZahlFeld label="Abstand Vorlauf–Rücklauf" wert={p.abstand ?? null} groesse="laenge" leerErlaubt min={0.1} onCommit={p.onAbstand} />
      <label class="cap">
        <input type="checkbox" checked={p.getauscht === true} onChange={(e) => p.onTausch(e.currentTarget.checked)} /> Seiten tauschen (Vorlauf links statt rechts der
        Zeichenrichtung)
      </label>
      <Klein>Achsabstand Mitte zu Mitte; die gezeichnete Linie ist die Mitte zwischen beiden Rohren.</Klein>
      {pr?.art === "abstand_fehlt" ? <Hinweis>Abstand fehlt – Vorlauf und Rücklauf liegen beide auf der gezeichneten Linie.</Hinweis> : null}
      {pr?.art === "ueberlappt" ? (
        <Hinweis>
          Rohre überlappen: Der Abstand {laengeText(pr.abstand_cm)} ist kleiner als das Außenmaß eines Rohrs ({laengeText(pr.breite_cm)}).
        </Hinweis>
      ) : null}
    </>
  );
}

function summeLaenge(ls: readonly LeitungLaenge[]): LeitungLaenge {
  const s = (f: (l: LeitungLaenge) => number | undefined) => ls.reduce((a, l) => a + (f(l) ?? 0), 0);
  return {
    waagrecht_m: s((l) => l.waagrecht_m),
    senkrecht_m: s((l) => l.senkrecht_m),
    hoehe_m: s((l) => l.hoehe_m),
    anschluss_m: s((l) => l.anschluss_m),
    zusatz_m: s((l) => l.zusatz_m),
    zuschlag_m: s((l) => l.zuschlag_m),
    gesamt_m: s((l) => l.gesamt_m),
  };
}

function LeitungEigenschaften(p: { el: LeitungEl }) {
  const el = p.el;
  const d = el.data;
  const setze = (teil: Partial<InstLeitungData>, name?: string) => aendere(el, { ...d, ...teil }, name);
  const symbole = instImGeschoss.value.filter((x): x is PunktEl => x.type === INST_PUNKT);
  // Rohrpaar: jedes Rohr mit seinem versetzten Weg; angezeigt wird die Summe und je Rohr die Gesamtlänge.
  const rohre = leitungsRohre(d);
  const paar = rohre.length > 1;
  const jeRohr = rohre.map((r) => ({ rolle: r.rolle, l: leitungLaenge(d, symbole, r.punkte) }));
  const l = paar ? summeLaenge(jeRohr.map((x) => x.l)) : leitungLaenge(d, symbole);
  const hinweise = leitungsHinweise(d, { waende: wandVielecke(d.geschossId).value, geschosshoehe_cm: geschossHoehe(d.geschossId) });
  return (
    <P art={artName(el)} titel={elementName(el)} aktionen={<Aktionen el={el} />}>
      <F label="Name" value={d.name} maxLength={80} onCommit={(t) => setze({ name: t.trim() }, "Umbenennen")} />
      <ArtWahl el={el} form="leitung" />
      <F label="Dimension" value={d.dimension ?? ""} maxLength={60} onCommit={(t) => setze({ dimension: textOderNull(t) })} />
      <F label="Verlegung" value={d.verlegung ?? ""} maxLength={80} onCommit={(t) => setze({ verlegung: textOderNull(t) })} />
      <F label="Kreis" value={d.kreis ?? ""} maxLength={60} onCommit={(t) => setze({ kreis: textOderNull(t) })} />
      <LeitungHoehen el={el} />
      <ZahlFeld label="Zusätzlich senkrecht" wert={d.senkrecht_cm ?? null} groesse="laenge" leerErlaubt min={0} onCommit={(n) => setze({ senkrecht_cm: n })} />
      <ZahlFeld label="Zuschlag" wert={d.zuschlag_prozent ?? null} einheit="%" leerErlaubt min={0} onCommit={(n) => setze({ zuschlag_prozent: n })} />
      <KatalogFelder felder={artVonElement(el)?.felder ?? []} werte={d.eigenschaften} onChange={(eigenschaften) => setze({ eigenschaften })} />
      <MaterialFeld el={el} leitung />
      {flachOderEckig(d.materialId) ? (
        <Sel label="Lage" optionen={LAGE_OPT} wert={d.lage ?? "liegend"} onChange={(w) => setze({ lage: w === "stehend" ? "stehend" : null }, "Lage ändern")} />
      ) : null}
      {paar ? (
        <RohrPaarFelder
          abstand={d.paar_abstand_cm}
          getauscht={d.paar_getauscht}
          materialId={d.materialId}
          onAbstand={(n) => setze({ paar_abstand_cm: n }, "Abstand Vorlauf–Rücklauf")}
          onTausch={(t) => setze({ paar_getauscht: t || null }, "Seiten tauschen")}
        />
      ) : null}
      <F label="Notiz" value={d.notiz ?? ""} maxLength={400} onCommit={(t) => setze({ notiz: t.trim() })} />
      <div class="inst-ergebnis">
        <h3>{paar ? "Länge beider Rohre (berechnet)" : "Länge (berechnet)"}</h3>
        <Kv name="Im Plan">{fmtZahl(l.waagrecht_m)} m</Kv>
        <Kv name="Durch Höhen">{(l.hoehe_m ?? 0) > 0 ? `${fmtZahl(l.hoehe_m)} m` : LEER}</Kv>
        <Kv name="Anschluss an Symbole">{(l.anschluss_m ?? 0) > 0 ? `${fmtZahl(l.anschluss_m)} m` : LEER}</Kv>
        <Kv name="Zusätzlich senkrecht">{d.senkrecht_cm == null ? LEER : `${fmtZahl(l.zusatz_m)} m`}</Kv>
        <Kv name="Zuschlag">{d.zuschlag_prozent == null ? LEER : `${fmtZahl(l.zuschlag_m)} m`}</Kv>
        <Kv name="Gesamt">
          <b>{fmtZahl(l.gesamt_m)} m</b>
        </Kv>
        {paar
          ? jeRohr.map((x) => (
              <Kv key={x.rolle ?? ""} name={`davon ${x.rolle ? ROHR_ROLLE_NAME[x.rolle] : ""}`}>
                {fmtZahl(x.l.gesamt_m)} m
              </Kv>
            ))
          : null}
        <Klein>
          {paar ? "Vorlauf und Rücklauf: jedes Rohr mit seinem eigenen, parallel versetzten Weg (an Knicken innen kürzer, außen länger). " : ""}
          {d.punkte.length} Stützpunkte. Abschnitte mit Höhe an beiden Enden zählen mit ihrer Länge im Raum. Endet die Leitung an einem Symbol dieses Gewerks mit Montagehöhe, wird
          die Senkrechte dorthin ergänzt. Ohne eingetragenen Zuschlag wird keiner gerechnet.
        </Klein>
      </div>
      {hinweise.map((h) => (
        <Hinweis key={`${h.art}:${h.index}`}>{h.text}</Hinweis>
      ))}
    </P>
  );
}

/* ---------- Heizkreis ---------- */

const MUSTER: readonly Option<HeizkreisMuster>[] = [
  ["maeander", "Mäander"],
  ["schnecke", "Schnecke"],
];

function HeizkreisEigenschaften(p: { el: HeizkreisEl }) {
  const el = p.el;
  const d = el.data;
  const setze = (teil: Partial<InstHeizkreisData>, name?: string) => aendere(el, { ...d, ...teil }, name);
  const e = heizkreisRechnen(d);
  const w = wz.value.werkzeug;
  const setztAnschluss = w.art === "anschluss" && w.id === el.id;
  const zeichnetZuleitung = w.art === "zuleitung" && w.id === el.id;
  const raum = raumName(d.raumKey) ?? (d.flaeche.length ? raumName(raumKeyVonPunkt(schwerpunkt(d.flaeche), raumFlaechen.value)) : null);
  return (
    <P art={artName(el)} titel={elementName(el)} aktionen={<Aktionen el={el} />}>
      <F label="Name" value={d.name} maxLength={80} onCommit={(t) => setze({ name: t.trim() }, "Umbenennen")} />
      <ZahlFeld label="Verlegeabstand" wert={d.verlegeabstand_cm} groesse="laenge" leerErlaubt min={0.1} onCommit={(n) => setze({ verlegeabstand_cm: n })} />
      <ZahlFeld label="Randabstand" wert={d.randabstand_cm} groesse="laenge" leerErlaubt min={0} onCommit={(n) => setze({ randabstand_cm: n })} />
      <Sel label="Muster" optionen={MUSTER} wert={d.muster} onChange={(muster) => setze({ muster })} />
      {/* Der Winkel richtet nur die Bahnen des Mäanders aus; bei der Schnecke hat er keine Wirkung. */}
      {d.muster === "schnecke" ? null : (
        <ZahlFeld label="Winkel" wert={d.winkel_grad} einheit="°" nachkomma={1} onCommit={(n) => n != null && setze({ winkel_grad: normWinkel(n) })} />
      )}
      <Kv name="Anschluss">{d.anschluss ? "gesetzt" : LEER}</Kv>
      <Reihe>
        <Knopf klein art={setztAnschluss ? "pri" : undefined} onClick={() => setzeWerkzeug(setztAnschluss ? { art: "auswahl" } : { art: "anschluss", id: el.id })}>
          {setztAnschluss ? "Im Plan klicken …" : d.anschluss ? "Anschluss neu setzen" : "Anschluss per Klick setzen"}
        </Knopf>
        {d.anschluss ? (
          <Knopf klein onClick={() => setze({ anschluss: null }, "Anschluss entfernen")}>
            Entfernen
          </Knopf>
        ) : null}
      </Reihe>
      <Kv name="Zuleitung">{d.zuleitung.length >= 2 ? "gezeichnet" : d.anschluss ? "gerade zum Anschluss" : LEER}</Kv>
      <Reihe>
        <Knopf klein art={zeichnetZuleitung ? "pri" : undefined} onClick={() => setzeWerkzeug(zeichnetZuleitung ? { art: "auswahl" } : { art: "zuleitung", id: el.id })}>
          {zeichnetZuleitung ? "Im Plan zeichnen …" : d.zuleitung.length >= 2 ? "Zuleitung neu zeichnen" : "Zuleitung zeichnen"}
        </Knopf>
        {d.zuleitung.length ? (
          <Knopf klein onClick={() => setze({ zuleitung: [] }, "Zuleitung entfernen")}>
            Entfernen
          </Knopf>
        ) : null}
      </Reihe>
      {d.zuleitung.length >= 2 ? (
        <RohrPaarFelder
          abstand={d.zuleitung_abstand_cm}
          getauscht={d.zuleitung_getauscht}
          materialId={d.materialId}
          onAbstand={(n) => setze({ zuleitung_abstand_cm: n }, "Abstand Vorlauf–Rücklauf")}
          onTausch={(t) => setze({ zuleitung_getauscht: t || null }, "Seiten tauschen")}
        />
      ) : null}
      <KatalogFelder felder={artVonElement(el)?.felder ?? []} werte={d.eigenschaften} onChange={(eigenschaften) => setze({ eigenschaften })} />
      <Kv name="Raum">{raum ?? LEER}</Kv>
      <MaterialFeld el={el} label="Rohr (Material)" leitung />
      <F label="Notiz" value={d.notiz ?? ""} maxLength={400} onCommit={(t) => setze({ notiz: t.trim() })} />
      <div class="inst-ergebnis">
        <h3>Ergebnis (berechnet)</h3>
        {e.ok ? (
          <>
            <Kv name="Fläche">{fmtZahl(e.flaeche_m2)} m²</Kv>
            <Kv name={e.muster === "schnecke" ? "Umläufe" : "Bahnen"}>{e.bahnen}</Kv>
            <Kv name="Rohr im Feld">{fmtZahl(e.rohr_m)} m</Kv>
            <Kv name="Zuleitung">{fmtZahl(e.zuleitung_m)} m</Kv>
            <Kv name="Gesamt">
              <b>{fmtZahl(e.gesamt_m)} m</b>
            </Kv>
            <div class="inst-ueberschlag">
              <Kv name="Überschlag">{fmtZahl(e.ueberschlag_m)} m</Kv>
              <Klein>Nur Vergleichswert: Fläche geteilt durch Verlegeabstand, ohne Zuleitung. Nicht der gerechnete Rohrverlauf.</Klein>
            </div>
            {e.hinweise.map((h, i) => (
              <Hinweis key={i}>{h}</Hinweis>
            ))}
          </>
        ) : (
          <Hinweis>{e.meldung}</Hinweis>
        )}
      </div>
    </P>
  );
}

/* ---------- ohne Auswahl / mehrere ---------- */

function Zusammenfassung() {
  const g = gewerk.value;
  const gid = geschossId.value;
  const zeilen = gid ? auswerten(instImGeschoss.value, { geschossId: gid, gewerke: [g] }) : [];
  return (
    <P art="Ebene" titel={GEWERKE[g].name}>
      {zeilen.length === 0 ? (
        <Klein>In dieser Ebene gibt es in diesem Geschoss noch keine Elemente. Wähle links ein Werkzeug und klicke in den Plan.</Klein>
      ) : (
        <>
          <Klein>Zusammenfassung dieses Geschosses. Klick auf eine Zeile wählt die Elemente aus.</Klein>
          <div class="inst-summe">
            {zeilen.map((z, i) => (
              <button
                key={i}
                type="button"
                class={"inst-zeile" + (z.istSumme ? " summe" : "")}
                title={z.details || undefined}
                onClick={() => {
                  setzeWerkzeug({ art: "auswahl" });
                  setzeAuswahl(z.elementIds);
                }}
              >
                <span class="t">
                  {z.bezeichnung}
                  {z.details ? <span class="cap inst-details">{z.details}</span> : null}
                </span>
                <span class="n">{z.menge == null ? LEER : z.einheit === "Stück" ? `${z.menge} Stück` : `${fmtZahl(z.menge)} m`}</span>
              </button>
            ))}
          </div>
          <Klein>Stückzahlen und Längen; Leitungen mit senkrechtem Anteil und eingetragenem Zuschlag.</Klein>
        </>
      )}
    </P>
  );
}

function Mehrere(p: { elemente: readonly InstElement[] }) {
  const n = p.elemente.length;
  return (
    <P
      art="Auswahl"
      titel={`${n} Elemente ausgewählt`}
      aktionen={
        <Knopf voll onClick={() => loesche(p.elemente.map((e) => e.id))}>
          Alle {n} löschen
        </Knopf>
      }
    >
      <div class="list">
        {p.elemente.map((e) => (
          <button key={e.id} type="button" class="li" onClick={() => setzeAuswahl([e.id])}>
            <span class="t">{elementName(e)}</span>
            <span class="n">{artName(e)}</span>
          </button>
        ))}
      </div>
      <Klein>Ausgewählte Symbole lassen sich gemeinsam ziehen.</Klein>
    </P>
  );
}

export function Rechts() {
  const sel = auswahlInst.value;
  if (!geschossId.value) {
    return (
      <P art="Installation" titel="Kein Geschoss">
        <Klein>Lege zuerst ein Geschoss an.</Klein>
      </P>
    );
  }
  const el = sel[0];
  if (!el) return <Zusammenfassung />;
  if (sel.length > 1) return <Mehrere elemente={sel} />;
  // `key`: Eingabefelder eines anderen Elements nicht weiterverwenden.
  if (el.type === INST_PUNKT) return <PunktEigenschaften key={el.id} el={el} />;
  if (el.type === INST_LEITUNG) return <LeitungEigenschaften key={el.id} el={el} />;
  return <HeizkreisEigenschaften key={el.id} el={el} />;
}


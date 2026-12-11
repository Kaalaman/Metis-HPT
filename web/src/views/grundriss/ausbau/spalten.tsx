import { ARTEN, HOEHENBEZUG_NAME, KLASSE_NAME } from "../../../../../shared/ausbau/katalog.ts";
import { VORLAGEN } from "../../../../../shared/ausbau/form.ts";
import { befundText, klasseVonArt, type AusbauElement } from "../../../../../shared/ausbau/model.ts";
import { ist3D } from "../../../drei/index.ts";
import { einrichtungVon } from "../../../modell/einrichtung.ts";
import { auswahl, geschossId, setzeAuswahl } from "../../../state.ts";
import { F, GeschossWahl, Hinweis, Klein, Knopf, Kv, Li, Liste, P, Reihe, Sec, ZahlFeld } from "../../../ui/index.ts";
import { laengeKurz, laengeText } from "../../../ui/einheit.ts";
import { zeigeEinrichtung } from "../../bibliothek/index.tsx";
import { MERK_3D } from "../mitte.tsx";
import {
  alteMoebel,
  anDeckeAnpassen,
  aendere,
  ausbauImGeschoss,
  auswahlAusbau,
  ausbauVorlagen,
  befunde,
  drehe,
  dupliziere,
  loesche,
  setzeWerkzeug,
  uebernimmAlteMoebel,
  waehleVorlage,
  wz,
} from "./daten.ts";
import { ausbauAllesZeigen } from "./mitte.tsx";
import { VorlagenWahl } from "./vorlagenwahl.tsx";
import { wandAllesZeigen, wandAn } from "./wand-daten.ts";

const HINWEIS_SETZEN = "Klick setzt die Vorlage ab, R dreht um 90°, Esc beendet. Alt setzt den Fang aus.";
const HINWEIS_ACHSE = "Zwei Klicks: Anfang und Ende des Bauteils (Länge aus der Achse, Querschnitt aus der Vorlage). Esc bricht ab.";

function name(e: AusbauElement): string {
  return e.data.name || ARTEN[e.data.art]?.name || "Element";
}

export function AusbauLinks() {
  const g = geschossId.value;
  const st = wz.value;
  const w = st.werkzeug;
  const drei = ist3D(MERK_3D);
  const elemente = ausbauImGeschoss.value;
  const bef = befunde.value;
  const alt = alteMoebel.value;
  const sel = new Set(auswahl.value);
  const einr = elemente.filter((e) => klasseVonArt(e.data.art) === "einrichtung");
  const bauteile = elemente.filter((e) => klasseVonArt(e.data.art) !== "einrichtung");
  const zeile = (e: AusbauElement) => (
    <Li
      key={e.id}
      titel={name(e)}
      n={`${laengeKurz(e.data.breite_cm)} × ${laengeKurz(e.data.tiefe_cm)}`}
      an={sel.has(e.id)}
      onClick={() => setzeAuswahl([e.id])}
      kontext={() => {
        if (!auswahl.peek().includes(e.id)) setzeAuswahl([e.id]);
      }}
    >
      {bef.has(e.id) ? <span class="dot warn" title={bef.get(e.id)!.map(befundText).join("; ")} /> : null}
    </Li>
  );
  return (
    <>
      <GeschossWahl />
      {g ? (
        <>
          <Sec titel="Einfügen aus der Bibliothek">
            <Reihe>
              <Knopf klein art={w.art === "auswahl" ? "pri" : undefined} onClick={() => setzeWerkzeug({ art: "auswahl" })} title="Auswählen (Esc)">
                Auswahl
              </Knopf>
              {drei && !wandAn.value ? null : (
                <Knopf klein onClick={wandAn.value ? wandAllesZeigen : ausbauAllesZeigen}>
                  Alles zeigen
                </Knopf>
              )}
            </Reihe>
            <VorlagenWahl
              kennung="ausbau"
              eintraege={ausbauVorlagen.value}
              gewaehlt={w.art === "auswahl" ? null : w.vorlageId}
              onWahl={waehleVorlage}
              platzhalter="Esstisch, Bett, Balken …"
            />
            <Klein>
              {wandAn.value
                ? w.art === "auswahl"
                  ? "Wandansicht: Vorlage wählen und in die Wand klicken – der Klick gibt Stelle und Höhe der Mitte; nahe am Boden oder an der Decke rückt es dorthin. Ohne Vorlage wählt ein Klick aus."
                  : w.art === "achse"
                    ? "Wandansicht: Anfang und Ende entlang der Wand klicken (Höhe = Mitte der beiden Klicks)."
                    : "Wandansicht: Klick setzt mit der Rückseite an die Wand (Nische in die Wand)."
                : drei
                ? w.art === "auswahl"
                  ? "In 3D: Vorlage wählen und auf Boden, Wand oder Decke klicken. Ohne Vorlage wählt ein Klick ein Element aus."
                  : "Klick auf Boden, Wand oder Decke setzt; Hinweis unter der Ansicht."
                : w.art === "achse"
                  ? HINWEIS_ACHSE
                  : w.art === "setzen"
                    ? HINWEIS_SETZEN
                    : "Klick wählt, Ziehen verschiebt, R dreht, Entf löscht."}
            </Klein>
          </Sec>
          {bef.size > 0 ? (
            <Sec titel="Passt nicht">
              <Klein>Einrichtung berührt nur die fertige Oberfläche. Nach Änderungen im Rohbau wird nichts verschoben – bitte prüfen:</Klein>
              <Liste>
                {elemente
                  .filter((e) => bef.has(e.id))
                  .map((e) => (
                    <Li key={e.id} titel={name(e)} n={befundText(bef.get(e.id)![0]!)} an={sel.has(e.id)} onClick={() => setzeAuswahl([e.id])} />
                  ))}
              </Liste>
            </Sec>
          ) : null}
          {alt.length > 0 ? (
            <Sec titel="Möbel aus dem Rohbau">
              <Klein>
                {alt.length === 1 ? "Ein Möbel ist" : `${alt.length} Möbel sind`} noch im Rohbau gezeichnet (früherer Stand). Übernehmen legt sie hier mit 3D-Form an und entfernt sie aus dem Rohbau – ein Schritt, „Rückgängig“ nimmt ihn zurück.
              </Klein>
              <Reihe>
                <Knopf klein onClick={uebernimmAlteMoebel}>
                  {alt.length === 1 ? "1 Möbel übernehmen" : `${alt.length} Möbel übernehmen`}
                </Knopf>
              </Reihe>
            </Sec>
          ) : null}
          <Sec titel={`Einrichtung (${einr.length})`}>
            {einr.length ? <Liste>{einr.map(zeile)}</Liste> : <Klein>Noch keine Einrichtung in diesem Geschoss.</Klein>}
          </Sec>
          <Sec titel={`Bauteile (${bauteile.length})`}>
            {bauteile.length ? <Liste>{bauteile.map(zeile)}</Liste> : <Klein>Balken, Stützen, Rohre und Kanäle: Vorlagen unter „Bauteile“ in der Liste oben.</Klein>}
          </Sec>
        </>
      ) : null}
    </>
  );
}

export function AusbauRechts() {
  const liste = auswahlAusbau.value;
  if (liste.length === 0) {
    return (
      <P art="Ausbau" titel="Nichts ausgewählt">
        <Klein>
          Im Ausbau stehen Einrichtung (Möbel, Sanitär, Geräte) und Bauteile (Balken, Stützen, Rohre …). Einrichtung berührt nur die fertige Oberfläche und spart nichts aus; Bauteile dürfen in Aufbauten reichen.
        </Klein>
        <Klein>Wände, Türen und Fenster bearbeitest du im Rohbau.</Klein>
      </P>
    );
  }
  if (liste.length > 1) {
    const ids = liste.map((e) => e.id);
    return (
      <P
        art="Ausbau"
        titel={`${liste.length} Elemente`}
        aktionen={
          <>
            <Knopf voll onClick={() => drehe(ids)}>
              Um 90° drehen
            </Knopf>
            <Knopf voll onClick={() => loesche(ids)}>
              Löschen
            </Knopf>
          </>
        }
      >
        <Klein>{liste.map(name).join(", ")}</Klein>
      </P>
    );
  }
  const e = liste[0]!;
  const d = e.data;
  const art = ARTEN[d.art];
  const klasse = klasseVonArt(d.art);
  const bef = befunde.value.get(e.id) ?? [];
  const vorlage = einrichtungVon(d.vorlageId);
  const setze = (teil: Partial<typeof d>, wie = "Eigenschaft ändern") => aendere(e, { ...d, ...teil }, wie);
  const formName = d.form && "vorlage" in d.form ? (VORLAGEN[d.form.vorlage]?.name ?? d.form.vorlage) : d.form ? "eigene Teile" : "Block";
  return (
    <P
      art={KLASSE_NAME[klasse]}
      titel={name(e)}
      aktionen={
        <>
          <Knopf voll onClick={() => drehe([e.id])}>
            Um 90° drehen
          </Knopf>
          <Knopf voll onClick={() => dupliziere(e)}>
            Duplizieren
          </Knopf>
          <Knopf voll onClick={() => loesche([e.id])}>
            Löschen
          </Knopf>
        </>
      }
    >
      {bef.length ? <Hinweis>Passt nicht: {bef.map(befundText).join("; ")}.</Hinweis> : null}
      <F key={`n${e.id}${d.name}`} label="Name" value={d.name} maxLength={80} onCommit={(t) => setze({ name: t.trim() })} />
      <Kv name="Art">{art?.name ?? d.art}</Kv>
      <Kv name="3D-Form">{formName}</Kv>
      <ZahlFeld label="Breite" wert={d.breite_cm} groesse="laenge" min={1} max={5000} onCommit={(n) => n != null && setze({ breite_cm: n })} />
      <ZahlFeld label="Tiefe" wert={d.tiefe_cm} groesse="laenge" min={1} max={5000} onCommit={(n) => n != null && setze({ tiefe_cm: n })} />
      <ZahlFeld label="Höhe" wert={d.hoehe_cm} groesse="laenge" min={1} max={5000} onCommit={(n) => n != null && setze({ hoehe_cm: n })} />
      <ZahlFeld label="Unterkante über Boden" wert={d.unterkante_cm} groesse="laenge" min={klasse === "einrichtung" ? 0 : -1000} max={5000} onCommit={(n) => n != null && setze({ unterkante_cm: n })} />
      <ZahlFeld label="Drehung" wert={d.winkel_grad} einheit="°" min={-360} max={360} onCommit={(n) => n != null && setze({ winkel_grad: ((n % 360) + 360) % 360 })} />
      <Kv name="Oberkante">{laengeText(d.unterkante_cm + d.hoehe_cm)}</Kv>
      <Kv name="Höhenlage der Vorlage">{HOEHENBEZUG_NAME[d.hoehenbezug]}</Kv>
      {d.hoehenbezug !== "boden" ? (
        <Reihe>
          <Knopf klein onClick={() => anDeckeAnpassen(e)} title="Höhe neu aus der Deckenhöhe am jetzigen Ort">
            {d.hoehenbezug === "voll" ? "Boden bis Decke anpassen" : "An Decke anpassen"}
          </Knopf>
        </Reihe>
      ) : null}
      <F key={`t${e.id}${d.notiz ?? ""}`} label="Notiz" value={d.notiz ?? ""} maxLength={400} onCommit={(t) => setze({ notiz: t.trim() })} />
      <Klein>
        {vorlage ? (
          <>
            Kopie der Vorlage „{vorlage.name}“.{" "}
            <button type="button" class="bib-link" onClick={() => zeigeEinrichtung(vorlage.id)}>
              In der Bibliothek ansehen
            </button>
          </>
        ) : (
          "Ohne (vorhandene) Vorlage in der Bibliothek."
        )}{" "}
        Spätere Änderungen an der Vorlage ändern dieses Element nicht. {klasse === "einrichtung" ? "Einrichtung spart in Flächen nichts aus." : "Bauteile sparen Flächen aus, wo sie die fertige Oberfläche erreichen (siehe Reiter „Räume“)."}
      </Klein>
    </P>
  );
}

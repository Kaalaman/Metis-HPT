import { useState } from "preact/hooks";
import { schichtenImBereich } from "../../../../shared/raum/bauteil-schnitt.ts";
import { newId } from "../../../../shared/id.ts";
import { aufbauKennzahlen } from "../../../../shared/library.ts";
import { VERBAENDE, VERBAND_NAME, type Verband } from "../../../../shared/verlegeplan/model.ts";
import { berechneBahn, berechneSchuettung } from "../../../../shared/verlegeplan/schuettung.ts";
import { HOEHE_HERKUNFT_NAME, type FlaecheInfo, type RaumInfo, type VerlegeRechnung } from "../../modell/raumdaten.ts";
import { F, Hinweis, Klein, Knopf, Kv, P, Reihe, Segment, Sel, ZahlFeld, toast } from "../../ui/index.ts";
import { dickeText, laengenEinheit, laengeText, laengeZahl } from "../../ui/einheit.ts";
import { AufbauAuswahl, BauphysikKurz, bibliothekStand, materialVon, zeigeAufbau, zeigeMaterial } from "../bibliothek/index.tsx";
import { fehlVermerk, kennzahlenAnzeige } from "../bibliothek/logik.ts";
import {
  aendereEinstellungen,
  aufbau,
  aussparungAnlegen,
  aussparungLoeschen,
  flaeche,
  planAnlegen,
  raum,
  rechnung,
  schicht,
  schichten,
  setzeAufbau,
  setzeDeckenprofil,
  setzeGeprueft,
  setzeRaumGeprueft,
  setzeRaumHoehe,
  setzeRaumName,
  setzeVerfahren,
  richtungModus,
  speicherePlan,
  startpunktModus,
  waehleFlaeche,
  waehleSchicht,
  type SchichtInfo,
} from "./daten.ts";
import {
  bezugsKante,
  diagonalPaare,
  hatFormat,
  istHilfslinie,
  profilMitBezug,
  profilMitKnick,
  profilMitPunkt,
  profilZweiHoehen,
  rechteckAussparung,
  stueckliste,
  UMRISS,
  z,
} from "./logik.ts";

import { RichtungAusLinieKnopf, SystemEinstellungen, SystemErgebnisAnzeige } from "./system.tsx";
import { FotoAbschnitt } from "./fotos.tsx";
import { abweichendeMasse, bedingungName, kantenLaenge, massName, massZuDiagonale, massZuEcke, massZuKante, pruefeAussparungen, randAbstand, richtungVon } from "../../../../shared/raum/aussparung.ts";
import type { AussparungData, FlaechenRand } from "../../../../shared/raum/model.ts";
import {
  abgelehnt,
  beendeZeichnen,
  benenneGewaehlte,
  fuegeEckeEin,
  auswahlIds,
  gewaehlteAussparung,
  loescheGewaehlteAlle,
  gewaehlteEcke,
  loescheEcke,
  loescheGewaehlte,
  loeseBedingung,
  rahmenVon,
  setzeAbstand,
  setzeDiagonale,
  setzeLaenge,
  setzeLinienLaenge,
  setzeRichtung,
  starteZeichnen,
  uebernimmGrundriss,
  verwerfeAufmass,
  waehleAussparung,
  wendeMasseAn,
  zeichenModus,
} from "./zeichnen.ts";

/** Rechte Spalte: Eigenschaften des Raums, der Fläche oder des Verlegeplans. */

const ART_NAME = { boden: "Boden", wand: "Wand", decke: "Decke" } as const;

function Haken(p: { label: string; wert: boolean; onChange: (wert: boolean) => void; title?: string }) {
  return (
    <label class="rm-haken" title={p.title}>
      <input type="checkbox" checked={p.wert} onChange={(e) => p.onChange(e.currentTarget.checked)} />
      <span>{p.label}</span>
    </label>
  );
}

// ---------------------------------------------------------------- Raum

/** Dezente Marke "neu, bitte prüfen" einer Fläche mit dem Knopf "geprüft". */
function Pruefmarke(p: { f: FlaecheInfo }) {
  if (!p.f.neuPruefen) return null;
  return (
    <div class="rm-pruefzeile">
      <span class="rm-pruef" />
      <span class="t" title="Diese Fläche ist durch eine Änderung am Grundriss entstanden oder verändert worden (Wand geteilt). Aufbau, Aussparungen und Verlegepläne wurden von der bisherigen Wandfläche übernommen.">
        Neu – bitte prüfen
      </span>
      <Knopf klein onClick={() => setzeGeprueft(p.f)} title="Marke zurücknehmen: Aufbau, Aussparungen und Verlegepläne dieser Fläche stimmen">
        geprüft
      </Knopf>
    </div>
  );
}

/** Dieselbe Marke am Raum: nennt die betroffenen Flächen. */
function RaumPruefmarke(p: { r: RaumInfo }) {
  const neu = p.r.flaechen.filter((f) => f.neuPruefen);
  if (neu.length === 0) return null;
  return (
    <div class="rm-pruefzeile">
      <span class="rm-pruef" />
      <span class="t" title="Nach dem Teilen einer Wand haben diese Flächen Aufbau und Einstellungen der bisherigen Wandfläche übernommen.">
        Neu – bitte prüfen: {neu.map((f) => f.name).join(", ")}
      </span>
      <Knopf klein onClick={() => setzeRaumGeprueft(p.r)} title="Alle Marken dieses Raums zurücknehmen">
        alle geprüft
      </Knopf>
    </div>
  );
}

function RaumEigenschaften(p: { r: RaumInfo }) {
  const r = p.r;
  const k = r.kennwerte;
  const profil = r.daten?.data.deckenprofil ?? null;
  const eigeneHoehe = r.daten?.data.hoehe_cm ?? null;
  const kante = bezugsKante(r, profil);
  const kantenName = (i: number): string => `${r.kanten[i]?.wandName ?? `Wand ${i + 1}`} (${laengeText(r.kanten[i]?.laenge_cm, 1)})`;

  const schraeg = (): void => {
    if (r.hoehe_cm == null) {
      toast("Erst eine Raumhöhe eingeben – daraus entstehen die beiden Wandhöhen.");
      return;
    }
    const neu = profilZweiHoehen(r, 0, r.hoehe_cm, r.hoehe_cm);
    if (neu) setzeDeckenprofil(r, neu);
  };

  return (
    <P art="Raum" titel={r.name}>
      <F label="Name" value={r.benannt ? r.name : ""} placeholder={r.name} maxLength={60} onCommit={(t) => (t.trim() ? setzeRaumName(r, t) : false)} />
      <RaumPruefmarke r={r} />
      <ZahlFeld label="Raumhöhe" wert={eigeneHoehe} groesse="laenge" min={1} max={2000} leerErlaubt onCommit={(n) => setzeRaumHoehe(r, n)} />
      <Klein>
        {eigeneHoehe != null
          ? `Eigene Höhe dieses Raums. Leer lassen = Höhe des Geschosses (${laengeText(r.geschosshoehe_cm, 1)}).`
          : r.geschosshoehe_cm != null
            ? `Leer = Höhe des Geschosses: ${laengeText(r.geschosshoehe_cm, 1)}.`
            : "Im Geschoss ist keine Höhe hinterlegt – bitte hier eingeben."}
        {profil ? " Mit Dachschräge gelten die Höhen des Deckenprofils." : ""}
      </Klein>

      <h3 class="rm-h">Decke</h3>
      <Segment
        label="Deckenform"
        optionen={[
          ["waagrecht", "Waagrecht"],
          ["schraeg", "Dachschräge"],
        ]}
        wert={profil ? "schraeg" : "waagrecht"}
        onChange={(w) => {
          if (w === "waagrecht" && profil) setzeDeckenprofil(r, null);
          else if (w === "schraeg" && !profil) schraeg();
        }}
      />
      {profil ? (
        <>
          <Sel
            label="Bezugswand"
            optionen={[...(kante < 0 ? ([["-1", "eigene Linie"]] as const) : []), ...r.kanten.map((_, i) => [String(i), kantenName(i)] as const)]}
            wert={String(kante)}
            onChange={(w) => {
              const neu = profilMitBezug(r, profil, Number(w));
              if (neu) setzeDeckenprofil(r, neu);
            }}
          />
          <Klein>Die Höhe ändert sich nur quer zur Bezugswand (in der Regel die Traufwand); entlang der Bezugswand bleibt sie gleich.</Klein>
          {profil.punkte.map((pt, i) => {
            const letzter = i === profil.punkte.length - 1;
            const zwei = profil.punkte.length === 2;
            return (
              <div key={i} class="rm-punkt">
                {i > 0 ? (
                  <ZahlFeld
                    label={zwei ? "Abstand gegenüber" : `Abstand ${i + 1}`}
                    wert={pt.abstand_cm}
                    groesse="laenge"
                    min={0.1}
                    onCommit={(n) => n != null && setzeDeckenprofil(r, profilMitPunkt(profil, i, { abstand_cm: n }))}
                  />
                ) : null}
                <ZahlFeld
                  label={i === 0 ? "Höhe an der Bezugswand" : zwei ? "Höhe gegenüber" : `Höhe ${i + 1}`}
                  wert={pt.hoehe_cm}
                  groesse="laenge"
                  min={0}
                  max={5000}
                  onCommit={(n) => n != null && setzeDeckenprofil(r, profilMitPunkt(profil, i, { hoehe_cm: n }))}
                />
                {i > 0 && !letzter ? (
                  <Reihe>
                    <Knopf klein onClick={() => setzeDeckenprofil(r, { ...profil, punkte: profil.punkte.filter((_, j) => j !== i) })}>
                      Knickpunkt {i + 1} entfernen
                    </Knopf>
                  </Reihe>
                ) : null}
              </div>
            );
          })}
          <Reihe>
            <Knopf klein onClick={() => setzeDeckenprofil(r, profilMitKnick(profil))} title="Fügt in der Mitte des längsten Stücks einen Punkt ein. Ein Knick ergibt einen First, zwei Knicke ein waagrechtes Stück.">
              Knickpunkt einfügen
            </Knopf>
          </Reihe>
          <h3 class="rm-h">Berechnet</h3>
          {k.decken.map((d) => (
            <div key={d.key} class="rm-block">
              <Kv name={`${d.name}: Dachneigung`}>{z(d.neigung_grad, 1, "°")}</Kv>
              <Kv name={`${d.name}: schräge Länge`}>{laengeText(d.schraegeLaenge_cm, 1)}</Kv>
              <Kv name={`${d.name}: Fläche`}>{z(d.flaeche_m2, 2, "m²")}</Kv>
            </div>
          ))}
          {k.eckhoehen_cm ? <Kv name="Höhe an den Ecken">{k.eckhoehen_cm.map((h) => laengeZahl(h, 1)).join(" · ")} {laengenEinheit()}</Kv> : null}
        </>
      ) : null}

      <h3 class="rm-h">Kennwerte</h3>
      <Kv name="Bodenfläche">{z(k.bodenflaeche_m2, 2, "m²")}</Kv>
      <Kv name="Wandflächen brutto">{z(k.wandflaeche_m2, 2, "m²")}</Kv>
      <Kv name="Wandflächen netto">{z(k.wandflaecheNetto_m2, 2, "m²")}</Kv>
      <Kv name="Deckenfläche">{z(k.deckenflaeche_m2, 2, "m²")}</Kv>
      <Kv name="Rauminhalt">{z(k.volumen_m3, 2, "m³")}</Kv>
      <Kv name="Umfang">{z(k.umfang_cm / 100, 2, "m")}</Kv>
      {r.hinweise.map((h, i) => (
        <Hinweis key={i}>{h}</Hinweis>
      ))}
    </P>
  );
}

// ---------------------------------------------------------------- Fläche

function SchichtMenge(p: { f: FlaecheInfo; s: SchichtInfo }): string {
  const { f, s } = p;
  const art = s.material?.verlegeart;
  if (art === "schuettung") {
    const e = berechneSchuettung({ netto_m2: f.netto_m2, dicke_mm: s.schicht.dicke_mm, verdichtung_prozent: s.material?.verarbeitung?.verdichtung_prozent ?? null });
    return e.verdichtung_prozent == null ? `${z(e.volumen_m3, 3, "m³")}` : `${z(e.bedarf_m3, 3, "m³")} mit ${z(e.verdichtung_prozent, 0, "%")} Verdichtung`;
  }
  if (art === "bahn") return z(berechneBahn({ netto_m2: f.netto_m2 }).bedarf_m2, 2, "m²");
  if (s.planArt) return s.plan ? "Verlegeplan" : "Verlegeplan offen";
  return "";
}

function AussparungNeu(p: { f: FlaecheInfo }) {
  const wand = p.f.detail.art === "wand";
  const [name, setName] = useState("");
  const [links, setLinks] = useState<number | null>(null);
  const [lage, setLage] = useState<number | null>(null);
  const [breite, setBreite] = useState<number | null>(null);
  const [hoehe, setHoehe] = useState<number | null>(null);
  const anlegen = (): void => {
    if (links == null || lage == null || breite == null || hoehe == null) {
      toast("Bitte alle vier Maße eingeben.");
      return;
    }
    const a = rechteckAussparung(p.f, { name, links_cm: links, lage_cm: lage, breite_cm: breite, hoehe_cm: hoehe }, newId());
    if (!a) {
      toast("Breite und Höhe müssen größer als 0 sein.");
      return;
    }
    aussparungAnlegen(p.f, a);
    setName("");
    setLinks(null);
    setLage(null);
    setBreite(null);
    setHoehe(null);
    toast("Aussparung angelegt");
  };
  return (
    <div class="rm-block">
      <F label="Name" value={name} placeholder="z. B. Kamin" maxLength={40} onCommit={(t) => setName(t)} />
      <ZahlFeld label="Abstand links" wert={links} groesse="laenge" leerErlaubt onCommit={setLinks} />
      <ZahlFeld label={wand ? "Unterkante über Boden" : "Abstand oben"} wert={lage} groesse="laenge" leerErlaubt onCommit={setLage} />
      <ZahlFeld label="Breite" wert={breite} groesse="laenge" min={0.1} leerErlaubt onCommit={setBreite} />
      <ZahlFeld label={wand ? "Höhe" : "Tiefe"} wert={hoehe} groesse="laenge" min={0.1} leerErlaubt onCommit={setHoehe} />
      <Reihe>
        <Knopf klein onClick={anlegen}>
          Rechteck anlegen
        </Knopf>
      </Reihe>
    </div>
  );
}

const runde2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * Die gewählte Aussparung bearbeiten: Name, Kantenlängen, Richtung der Kanten, Abstände der
 * gewählten Ecke zum Flächenrand. Ein eingetragenes Maß ist fest (der Zeichenkern hält es beim
 * Ziehen); "lösen" gibt es wieder frei, ohne die Form zu ändern.
 */
/** Gewählte Hilfslinie: Länge eintragen, löschen. */
function HilfslinieBearbeiten(p: { a: AussparungData }) {
  const [q, w] = p.a.punkte;
  if (!q || !w) return null;
  const l = Math.hypot(w.x - q.x, w.y - q.y);
  const grad = (Math.atan2(-(w.y - q.y), w.x - q.x) * 180) / Math.PI;
  return (
    <div class="rm-aus-edit">
      <h3 class="rm-h">Hilfslinie</h3>
      <Klein>Nur zum Messen und Fangen; sie geht in keine Rechnung ein. Endpunkte ziehen, die Linie in der Mitte ziehen verschiebt sie.</Klein>
      <div data-fokus="linie">
        <ZahlFeld label="Länge" wert={runde2(l)} groesse="laenge" min={0.1} nachkomma={2} onCommit={(x) => (x != null ? setzeLinienLaenge(x) : undefined)} />
      </div>
      <Kv name="Winkel">{z(grad, 1, "°")}</Kv>
      <Reihe>
        <Knopf klein onClick={() => loescheGewaehlte()}>
          Hilfslinie löschen
        </Knopf>
      </Reihe>
    </div>
  );
}

/** Diagonalen einer Form: gemessene Abstände von Ecke zu Ecke als feste Maße. */
function Diagonalen(p: { a: AussparungData }) {
  const { a } = p;
  const n = a.punkte.length;
  const [von, setVon] = useState("0");
  const [bis, setBis] = useState("2");
  if (n < 4) return null;
  const fest = (a.masse ?? []).flatMap((m) => (m.art === "diagonale" ? [[Math.min(m.von, m.bis), Math.max(m.von, m.bis)] as [number, number]] : []));
  // Bis sechs Ecken stehen alle Diagonalen da; bei mehr Ecken nur die festen, weitere über die Auswahl.
  const paare = n <= 6 ? diagonalPaare(n) : fest;
  const ecken = a.punkte.map((_, i) => [String(i), `Ecke ${i + 1}`] as const);
  return (
    <>
      <h3 class="rm-h">Diagonalen</h3>
      <Klein>Gemessene Abstände von Ecke zu Ecke. Zusammen mit den Kantenlängen legen sie die Winkel fest – etwa bei einem Boden ohne rechte Winkel.</Klein>
      {paare.map(([i, j]) => {
        const q = a.punkte[i];
        const w = a.punkte[j];
        if (!q || !w) return null;
        const l = Math.hypot(w.x - q.x, w.y - q.y);
        const m = massZuDiagonale(a, i, j);
        return (
          <div key={`${i}-${j}`} class="rm-kante" data-fokus={`diag:${i}-${j}`}>
            <ZahlFeld label={`Ecke ${i + 1} → ${j + 1}`} wert={runde2(l)} groesse="laenge" min={0.1} nachkomma={2} onCommit={(x) => (x != null ? setzeDiagonale(i, j, x) : undefined)} />
            <div class="rm-zusatz">
              {m ? (
                <>
                  <span class="fest">fest</span>
                  <button type="button" onClick={() => setzeDiagonale(i, j, null)}>
                    lösen
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setzeDiagonale(i, j, Math.round(l * 1000) / 1000)} title="Die jetzige Länge als festes Maß eintragen">
                  festlegen
                </button>
              )}
            </div>
          </div>
        );
      })}
      {n > 6 ? (
        <>
          <Sel label="Von" optionen={ecken} wert={von} onChange={setVon} />
          <Sel label="Bis" optionen={ecken} wert={bis} onChange={setBis} />
          <Reihe>
            <Knopf
              klein
              disabled={von === bis}
              onClick={() => {
                const i = Number(von);
                const j = Number(bis);
                const q = a.punkte[i];
                const w = a.punkte[j];
                if (q && w) setzeDiagonale(i, j, Math.round(Math.hypot(w.x - q.x, w.y - q.y) * 1000) / 1000);
              }}
            >
              Diagonale festlegen
            </Knopf>
          </Reihe>
        </>
      ) : null}
    </>
  );
}

function AussparungBearbeiten(p: { f: FlaecheInfo; a: AussparungData }) {
  const { f, a } = p;
  const umriss = a.id === UMRISS;
  const wand = f.detail.art === "wand";
  const r = rahmenVon(f);
  const n = a.punkte.length;
  const ecke = gewaehlteEcke.value;
  const eckPunkt = ecke != null ? a.punkte[ecke] : undefined;
  const abw = abweichendeMasse(a, r, 0.05);
  const pr = pruefeAussparungen(f.polygon, [a])[0];
  const RAND: readonly (readonly [FlaechenRand, string])[] = [
    ["links", "Abstand von links"],
    ["rechts", "Abstand von rechts"],
    ["oben", "Abstand von oben"],
    ["unten", wand ? "Höhe über Boden" : "Abstand von unten"],
  ];
  return (
    // Nach einer abgelehnten Eingabe neu aufbauen, damit wieder der gültige Wert im Feld steht.
    <div class="rm-aus-edit" key={abgelehnt.value}>
      {umriss ? (
        <Klein>Ecken ziehen, an der Kantenmitte ziehen für eine neue Ecke. Gemessene Längen und Diagonalen fest eintragen – die Form folgt den Maßen. Gestrichelt: Umriss laut Grundriss.</Klein>
      ) : (
        <F label="Name" value={a.name} maxLength={40} onCommit={(t) => (t.trim() ? benenneGewaehlte(t) : false)} />
      )}
      {pr && !umriss ? (
        <Kv name="Fläche">
          {z(pr.flaeche_cm2 / 1e4, 2, "m²")}
          {pr.lage !== "innen" ? ` (in der Fläche ${z(pr.wirksam_cm2 / 1e4, 2, "m²")})` : ""}
        </Kv>
      ) : null}
      {abw.length > 0 ? (
        <>
          <Hinweis>Feste Maße stimmen nicht mehr mit der Form überein ({abw.map(massName).join("; ")}) – zum Beispiel, weil sich die Fläche geändert hat. Gerechnet wird mit der gezeichneten Form.</Hinweis>
          <Reihe>
            <Knopf klein onClick={() => void wendeMasseAn()}>
              Maße anwenden
            </Knopf>
          </Reihe>
        </>
      ) : null}
      <h3 class="rm-h">Kanten</h3>
      {a.punkte.map((_, i) => {
        const l = kantenLaenge(a.punkte, i);
        const m = massZuKante(a, i);
        const b = richtungVon(a, i);
        return (
          <div key={i} class="rm-kante" data-fokus={`kante:${i}`}>
            <ZahlFeld label={`Kante ${i + 1} (Ecke ${i + 1} → ${((i + 1) % n) + 1})`} wert={l == null ? null : runde2(l)} groesse="laenge" min={0.1} nachkomma={2} onCommit={(w) => (w != null ? setzeLaenge(i, w) : undefined)} />
            <div class="rm-zusatz">
              {m ? (
                <>
                  <span class="fest">Länge fest</span>
                  <button type="button" onClick={() => setzeLaenge(i, null)}>
                    lösen
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => (l != null ? setzeLaenge(i, Math.round(l * 1000) / 1000) : undefined)} title="Die jetzige Länge als festes Maß eintragen">
                  Länge festlegen
                </button>
              )}
              <button type="button" aria-pressed={b?.art === "waagrecht"} onClick={() => void setzeRichtung(i, b?.art === "waagrecht" ? null : "waagrecht")}>
                waagrecht
              </button>
              <button type="button" aria-pressed={b?.art === "senkrecht"} onClick={() => void setzeRichtung(i, b?.art === "senkrecht" ? null : "senkrecht")}>
                senkrecht
              </button>
              {b && (b.art === "rechtwinklig" || b.art === "parallel") ? (
                <>
                  <span class="fest">{bedingungName(b).replace(/^Kante \d+ /, "")}</span>
                  <button type="button" onClick={() => loeseBedingung(b)}>
                    lösen
                  </button>
                </>
              ) : null}
              <button type="button" onClick={() => fuegeEckeEin(i)} title="Ecke in der Mitte dieser Kante einfügen">
                Ecke einfügen
              </button>
            </div>
          </div>
        );
      })}
      <h3 class="rm-h">Ecke</h3>
      <Sel
        label="Ecke"
        optionen={[["", "– wählen –"] as const, ...a.punkte.map((_, i) => [String(i), `Ecke ${i + 1}`] as const)]}
        wert={ecke != null && ecke < n ? String(ecke) : ""}
        onChange={(w) => waehleAussparung(a.id, w === "" ? null : Number(w))}
      />
      {ecke != null && eckPunkt ? (
        <>
          {(umriss ? [] : RAND).map(([rand, label]) => {
            const m = massZuEcke(a, ecke, rand);
            const ist = randAbstand(eckPunkt, rand, r);
            return (
              <div key={rand} class="rm-kante" data-fokus={`abstand:${rand}`}>
                <ZahlFeld label={label} wert={runde2(ist)} groesse="laenge" nachkomma={2} onCommit={(w) => (w != null ? setzeAbstand(ecke, rand, w) : undefined)} />
                <div class="rm-zusatz">
                  {m ? (
                    <>
                      <span class="fest">fest</span>
                      <button type="button" onClick={() => setzeAbstand(ecke, rand, null)}>
                        lösen
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => setzeAbstand(ecke, rand, Math.round(ist * 1000) / 1000)} title="Den jetzigen Abstand als festes Maß eintragen">
                      festlegen
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {umriss ? null : <Klein>Abstände zählen zum umschließenden Rechteck der Fläche{wand ? " (unten = Boden)" : ""}.</Klein>}
          <Reihe>
            <Knopf klein disabled={n <= 3} onClick={() => loescheEcke(ecke)} title={n <= 3 ? "Mindestens drei Ecken" : undefined}>
              Ecke löschen
            </Knopf>
          </Reihe>
        </>
      ) : (
        <Klein>{umriss ? "Eine Ecke in der Zeichnung anklicken oder hier wählen, um sie zu löschen." : "Eine Ecke in der Zeichnung anklicken oder hier wählen, um ihre Abstände zum Flächenrand einzutragen."}</Klein>
      )}
      <Diagonalen a={a} />
      <Reihe>
        <Knopf klein onClick={() => loescheGewaehlte()} disabled={umriss && !f.detail.aufmass}>
          {umriss ? "Auf Grundriss zurücksetzen" : "Aussparung löschen"}
        </Knopf>
        <Knopf klein onClick={() => waehleAussparung(null)}>
          Fertig
        </Knopf>
      </Reihe>
    </div>
  );
}

/** Zweite Zeile einer Aussparung, die nicht vom Nutzer gezeichnet ist. */
function aussparungHerkunft(x: FlaecheInfo["aussparungenInfo"][number]): string {
  if (x.quelle === "oeffnung") return "aus dem Grundriss";
  if (x.quelle === "insel") return "Insel im Raum";
  const art = x.negativ ? "Nische aus dem Ausbau" : "aus Bauteil im Ausbau";
  return x.tiefe ? `${art} · reicht ${laengeText(x.tiefe.bis_cm)} in den Aufbau` : art;
}

/** Bauteile, die ganz hinter der Oberfläche liegen: welche Schichten sie berühren. */
function BauteileImAufbau(p: { f: FlaecheInfo }) {
  const liste = p.f.bauteileImAufbau ?? [];
  const a = aufbau.value;
  if (liste.length === 0) return null;
  const gesamt_cm = a ? a.schichten.reduce((s, x) => s + Math.max(0, x.dicke_mm), 0) / 10 : null;
  // Ohne Aufbau nur, was nahe an der Oberfläche liegt; mit Aufbau, was in ihm liegt.
  const sichtbar = liste.filter((b) => b.tiefe.von_cm < (gesamt_cm ?? 0) - 1e-6 || (gesamt_cm == null && b.tiefe.von_cm < 1e-6));
  if (sichtbar.length === 0) return null;
  return (
    <>
      <h3 class="rm-h">Bauteile im Aufbau</h3>
      <Klein>Liegen ganz hinter der Oberfläche: Die Fläche bleibt ganz, der Aufbau ist dort unterbrochen (Mengen nicht abgezogen).</Klein>
      {sichtbar.map((b) => {
        let schichtText: string;
        if (!a) schichtText = "Kein Aufbau gewählt";
        else if (p.f.art === "decke") schichtText = "Schichtfolge der Decke nicht festgelegt";
        else {
          const s = schichtenImBereich(
            a.schichten.map((x) => x.dicke_mm),
            b.tiefe,
          );
          const namen = s.schichten.map((i) => materialVon(a.schichten[i]!.materialId)?.name ?? `Schicht ${i + 1}`);
          schichtText = (namen.length ? namen.join(", ") : "keine Schicht") + (s.dahinter ? " und dahinter" : "");
        }
        return (
          <div key={b.id} class="rm-aus-zeile">
            <span class="t">
              {b.name}
              <span class="cap rm-unter">{`${laengeText(b.tiefe.von_cm)} bis ${laengeText(b.tiefe.bis_cm)} hinter der Oberfläche · ${schichtText}`}</span>
            </span>
          </div>
        );
      })}
    </>
  );
}

function FlaecheEigenschaften(p: { r: RaumInfo; f: FlaecheInfo }) {
  const { r, f } = p;
  const d = f.detail;
  const a = aufbau.value;
  const liste = schichten.value;
  const [wahlOffen, setWahlOffen] = useState(false);
  const geladen = bibliothekStand.value === "ja";
  const kz = a ? kennzahlenAnzeige(aufbauKennzahlen(a, (id) => materialVon(id)), a.schichten.length) : null;
  const planbar = liste.filter((s) => s.planArt);
  const wahlAus = gewaehlteAussparung.value;

  return (
    <P
      art={ART_NAME[f.art]}
      titel={`${f.name}, ${r.name}`}
      aktionen={
        <>
          {planbar.map((s) => (
            <Knopf key={s.index} art="pri" voll onClick={() => waehleSchicht(s.index)}>
              {s.planArt === "platten" ? "Verlegeplan" : "Lattung"} {s.material?.name ?? ""}
            </Knopf>
          ))}
          {a ? (
            <Knopf voll onClick={() => zeigeAufbau(a.id)}>
              Aufbau in Bibliothek öffnen
            </Knopf>
          ) : null}
          <Knopf voll onClick={() => waehleFlaeche(null)}>
            Zur Raumübersicht
          </Knopf>
        </>
      }
    >
      <Pruefmarke f={f} />
      <F label="Breite" value={laengeZahl(d.breite_cm, 1)} einheit={laengenEinheit()} readOnly />
      <F label={d.art === "wand" ? "Höhe" : d.art === "decke" && d.neigung_grad > 0 ? "Länge schräg" : "Tiefe"} value={laengeZahl(d.hoehe_cm, 1)} einheit={laengenEinheit()} readOnly />
      {f.hoeheHerkunft ? <F label="Höhe aus" value={HOEHE_HERKUNFT_NAME[f.hoeheHerkunft]} readOnly /> : null}
      {d.art === "wand" && d.eigeneHoehe_cm != null ? (
        <Klein>Die eigene Höhe ist an der Wand im Grundriss eingetragen und hat Vorrang vor Raumhöhe, Dachschräge und Geschosshöhe.</Klein>
      ) : null}
      <F label="Form" value={d.rechteckig ? "Rechteck" : `${f.polygon.length} Ecken`} readOnly />
      <F label="Brutto" value={z(f.brutto_m2, 2)} einheit="m²" readOnly />
      <F label="Netto" value={z(f.netto_m2, 2)} einheit="m²" readOnly />

      <h3 class="rm-h">Umriss</h3>
      {d.aufmass ? (
        <>
          <Kv name="Nach Aufmaß">{z(f.brutto_m2, 2, "m²")}</Kv>
          <Kv name="Laut Grundriss">{z(d.aufmass.grundrissFlaeche_m2, 2, "m²")}</Kv>
          <Klein>Brutto, Netto, Verlegeplan und Mengen dieser Fläche rechnen mit dem Aufmaß. Der Grundriss bleibt wie geplant.</Klein>
          {d.aufmass.veraltet ? (
            <>
              <Hinweis>Der Grundriss hat sich geändert, seit das Aufmaß angelegt wurde (gestrichelt: Umriss laut Grundriss). Gerechnet wird weiter mit dem Aufmaß.</Hinweis>
              <Reihe>
                <Knopf klein onClick={uebernimmGrundriss} title="Das Aufmaß stimmt weiter; die Meldung entfällt">
                  Aufmaß bestätigen
                </Knopf>
              </Reihe>
            </>
          ) : null}
          <Reihe>
            <Knopf klein onClick={verwerfeAufmass} title="Wieder den Umriss aus dem Grundriss verwenden (Rückgängig möglich)">
              Auf Grundriss zurücksetzen
            </Knopf>
          </Reihe>
        </>
      ) : (
        <Klein>Aus dem Grundriss abgeleitet. Für die Detailplanung lässt sich die Fläche nachmessen: „Fläche bearbeiten“, dann den Umriss anklicken, Ecken ziehen, gemessene Kantenlängen und Diagonalen eintragen.</Klein>
      )}
      {d.art === "boden" && d.aufmass ? <Klein>Der gemessene Boden ist der Umriss des Raums: Wände, Decke und Rauminhalt folgen ihm.</Klein> : null}
      {wahlAus?.id === UMRISS ? <AussparungBearbeiten f={f} a={wahlAus} /> : null}

      <h3 class="rm-h">Aufbau</h3>
      {a ? (
        <>
          <p class="rm-name">{a.name}</p>
          <div class="layers mini">
            {liste.map((s) => {
              const text = (
                <>
                  <span class="t">
                    {s.material?.name ?? (geladen ? `Material fehlt (${s.schicht.materialId})` : "…")}
                    {s.planArt === "platten" ? <span class="dot rm-dot" title="Plattenmaterial – Verlegeplan möglich" /> : null}
                    {s.schicht.installationsebene ? (
                      <span class="rm-inst" title="In der Bibliothek als Installationsebene gekennzeichnet; Fotos lassen sich auf diese Schicht legen">
                        Installationsebene
                      </span>
                    ) : null}
                    <span class="cap rm-unter">{SchichtMenge({ f, s })}</span>
                  </span>
                  <span class="n">{dickeText(s.schicht.dicke_mm, 1)}</span>
                </>
              );
              return s.planArt ? (
                <button key={s.index} type="button" class="layer rm-layer" onClick={() => waehleSchicht(s.index)} title="Verlegeplan dieser Schicht öffnen">
                  {text}
                </button>
              ) : (
                <div key={s.index} class="layer">
                  {text}
                </div>
              );
            })}
          </div>
          <Klein>Reihenfolge wie in der Bibliothek: von {f.art === "wand" ? "außen nach innen" : "unten nach oben"}.</Klein>
          {kz ? (
            <>
              <Kv name="Gesamtdicke">{dickeText(kz.dicke_mm, 1)}</Kv>
              <Kv name="Flächengewicht">{z(kz.flaechengewicht.wert, 1, "kg/m²")}</Kv>
              <Kv name="sd">{kz.sd.min == null ? "–" : kz.sd.min === kz.sd.max ? z(kz.sd.min, 2, "m") : `${z(kz.sd.min, 2)} – ${z(kz.sd.max, 2, "m")}`}</Kv>
              {[
                fehlVermerk(kz.flaechengewicht.fehlend, kz.schichten, "Rohdichte"),
                fehlVermerk(kz.sd.fehlend, kz.schichten, "Diffusionswert"),
              ]
                .filter(Boolean)
                .map((t, i) => (
                  <Klein key={i}>{t}</Klein>
                ))}
              {geladen ? <BauphysikKurz a={a} /> : null}
            </>
          ) : null}
        </>
      ) : f.aufbauId && geladen ? (
        <Hinweis>Der gewählte Aufbau ist in der Bibliothek nicht mehr vorhanden. Bitte einen anderen wählen.</Hinweis>
      ) : f.aufbauId ? (
        <Klein>Bibliothek wird geladen …</Klein>
      ) : (
        <p class="rm-name rm-leer">kein Aufbau</p>
      )}
      <Reihe>
        <Knopf klein onClick={() => setWahlOffen(!wahlOffen)}>
          {wahlOffen ? "Auswahl schließen" : a || f.aufbauId ? "Aufbau ändern" : "Aufbau wählen"}
        </Knopf>
        {f.aufbauId ? (
          <Knopf klein onClick={() => setzeAufbau(f, null)}>
            Aufbau entfernen
          </Knopf>
        ) : null}
      </Reihe>
      {wahlOffen ? (
        <AufbauAuswahl
          flaechenart={f.art}
          gewaehlt={f.aufbauId}
          onWahl={(x) => {
            setzeAufbau(f, x.id);
            setWahlOffen(false);
          }}
        />
      ) : null}
      {a && planbar.length === 0 ? <Hinweis>Dieser Aufbau enthält weder Platten noch Lattung. Ein Verlegeplan ist nicht nötig; die Mengen kommen aus der Fläche.</Hinweis> : null}

      <h3 class="rm-h">Aussparungen</h3>
      {f.aussparungenInfo.length === 0 ? <Klein>Keine. Türen und Fenster aus dem Grundriss erscheinen hier von selbst.</Klein> : null}
      {f.aussparungenInfo.map((x) => (
        <div key={x.id} class={"rm-aus-zeile" + (wahlAus?.id === x.id ? " on" : "")}>
          {x.quelle === "nutzer" ? (
            <button type="button" class="rm-aus-name" aria-pressed={wahlAus?.id === x.id} onClick={() => waehleAussparung(wahlAus?.id === x.id ? null : x.id)} title="Zum Bearbeiten wählen">
              {x.name}
              <span class="cap rm-unter">eigene Aussparung · {x.punkte.length} Ecken</span>
            </button>
          ) : (
            <span class="t">
              {x.name}
              <span class="cap rm-unter">{aussparungHerkunft(x)}</span>
            </span>
          )}
          <span class="n">{z(x.flaeche_m2, 2, "m²")}</span>
          {x.quelle === "nutzer" ? (
            <Knopf klein label={`Aussparung ${x.name} löschen`} onClick={() => aussparungLoeschen(f, x.id)}>
              Löschen
            </Knopf>
          ) : null}
        </div>
      ))}
      <BauteileImAufbau f={f} />
      {auswahlIds.value.length > 1 ? (
        <>
          <Hinweis>{`${auswahlIds.value.length} Teile gewählt (Umschalt+Klick nimmt weitere dazu oder heraus). In einer davon ziehen verschiebt alle.`}</Hinweis>
          <Reihe>
            <Knopf klein onClick={loescheGewaehlteAlle}>
              Alle gewählten löschen
            </Knopf>
            <Knopf klein onClick={() => waehleAussparung(null)}>
              Auswahl aufheben
            </Knopf>
          </Reihe>
        </>
      ) : wahlAus && istHilfslinie(wahlAus.id) ? (
        <HilfslinieBearbeiten a={wahlAus} />
      ) : wahlAus && wahlAus.id !== UMRISS ? (
        <AussparungBearbeiten f={f} a={wahlAus} />
      ) : null}
      <Reihe>
        <Knopf klein art={zeichenModus.value ? "pri" : undefined} onClick={() => (zeichenModus.value ? beendeZeichnen() : starteZeichnen())} title="Beliebige Form Ecke für Ecke in die Fläche klicken">
          {zeichenModus.value ? "Zeichnen beenden" : "Aussparung zeichnen"}
        </Knopf>
      </Reihe>
      <details class="rm-details">
        <summary>Rechteckige Aussparung anlegen</summary>
        <AussparungNeu f={f} />
      </details>
      <FotoAbschnitt f={f} />
    </P>
  );
}

// ---------------------------------------------------------------- Verlegeplan

function ErgebnisPlatten(p: { re: Extract<VerlegeRechnung, { art: "platten" }> }) {
  const { re } = p;
  if (re.grund || !re.reste) return <Hinweis>{re.grund ?? "Nicht berechenbar."}</Hinweis>;
  const k = re.layout.kennzahlen;
  const rs = re.reste;
  const sl = stueckliste(re.layout.stuecke);
  return (
    <>
      <Kv name="Platten zu kaufen">{z(rs.platten_stueck, 0, "Stück")}</Kv>
      <Kv name="davon ganz verlegt">{z(rs.ganze, 0)}</Kv>
      <Kv name="für Zuschnitte angeschnitten">{z(rs.angeschnitten, 0)}</Kv>
      <Kv name="Zuschnitte">{z(k.zuschnitte, 0)}</Kv>
      <Kv name="davon aus Reststücken">{z(rs.ausRest, 0)}</Kv>
      <Kv name="zu klein markiert">{z(k.zuKlein, 0)}</Kv>
      <Kv name="Fläche netto">{z(k.flaeche_m2, 2, "m²")}</Kv>
      <Kv name="verlegt">{z(rs.verlegt_m2, 2, "m²")}</Kv>
      <Kv name="eingekauft">{z(rs.plattenflaeche_m2, 2, "m²")}</Kv>
      <Kv name="Verschnitt">{`${z(rs.verschnitt_m2, 2, "m²")} · ${z(rs.verschnitt_prozent, 1, "%")}`}</Kv>
      <Kv name="Fugenanteil">{z(k.fugenanteil_prozent, 1, "%")}</Kv>
      <Kv name="übrige Reststücke">{`${z(rs.reste.length, 0)} · ${z(rs.reste_m2, 2, "m²")}`}</Kv>
      <Klein>Verschnitt bezogen auf die verlegte Fläche; die übrigen Reststücke sind darin enthalten.</Klein>
      <details class="rm-details">
        <summary>Stückliste ({sl.length})</summary>
        <table class="rm-tab">
          <thead>
            <tr>
              <th>Stück</th>
              <th class="r">L × B mm</th>
              <th class="r">Anzahl</th>
            </tr>
          </thead>
          <tbody>
            {sl.map((s, i) => (
              <tr key={i}>
                <td>
                  {s.ganz ? "ganz" : "Zuschnitt"}
                  {s.zuKlein > 0 ? ` (${s.zuKlein} zu klein)` : ""}
                </td>
                <td class="r">{`${z(s.laenge_mm, 0)} × ${z(s.breite_mm, 0)}`}</td>
                <td class="r">{s.anzahl}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <details class="rm-details">
        <summary>Schnittliste ({rs.schnittliste.length})</summary>
        {rs.schnittliste.length === 0 ? (
          <Klein>Keine Zuschnitte.</Klein>
        ) : (
          <table class="rm-tab">
            <thead>
              <tr>
                <th>Nr.</th>
                <th class="r">L × B mm</th>
                <th>aus</th>
                <th>Lage</th>
              </tr>
            </thead>
            <tbody>
              {rs.schnittliste.map((s) => (
                <tr key={s.nr}>
                  <td>{s.nr}</td>
                  <td class="r">{`${z(s.laenge_mm, 0)} × ${z(s.breite_mm, 0)}`}</td>
                  <td>{s.quelle === "platte" ? `Platte ${s.platteNr}` : `Rest ${s.restNr} (Platte ${s.platteNr})${s.gedreht ? ", gedreht" : ""}`}</td>
                  <td>{`R${s.reihe} / S${s.spalte}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </details>
      {rs.reste.length > 0 ? (
        <details class="rm-details">
          <summary>Übrige Reststücke ({rs.reste.length})</summary>
          <table class="rm-tab">
            <thead>
              <tr>
                <th>Nr.</th>
                <th class="r">L × B mm</th>
                <th>aus</th>
              </tr>
            </thead>
            <tbody>
              {rs.reste.map((x) => (
                <tr key={x.nr}>
                  <td>{x.nr}</td>
                  <td class="r">{`${z(x.laenge_mm, 0)} × ${z(x.breite_mm, 0)}`}</td>
                  <td>Platte {x.platteNr}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : null}
    </>
  );
}

function ErgebnisLattung(p: { re: Extract<VerlegeRechnung, { art: "lattung" }> }) {
  const { re } = p;
  if (re.grund) return <Hinweis>{re.grund}</Hinweis>;
  const e = re.ergebnis;
  const b = e.bedarf;
  return (
    <>
      <Kv name="Latten (Einzelstücke)">{z(e.anzahl, 0)}</Kv>
      <Kv name="Gesamtlänge">{z(e.gesamtlaenge_m, 2, "m")}</Kv>
      <Kv name="Lieferlängen">{z(b?.stueck, 0, "Stück")}</Kv>
      <Kv name="Verschnitt">{b?.verschnitt_m == null ? "–" : `${z(b.verschnitt_m, 2, "m")} · ${z(b.verschnitt_prozent, 1, "%")}`}</Kv>
      {b && b.stoesse > 0 ? <Kv name="Stöße">{z(b.stoesse, 0)}</Kv> : null}
      {!b ? <Klein>Ohne Lieferlänge gibt es keine Stückzahl.</Klein> : null}
      <Klein>Gerechnet wird mit Achslinien; der Querschnitt der Latte bleibt unberücksichtigt.</Klein>
      <details class="rm-details">
        <summary>Stückliste ({e.stuecke.length})</summary>
        <table class="rm-tab">
          <thead>
            <tr>
              <th>Achse</th>
              <th class="r">Länge mm</th>
            </tr>
          </thead>
          <tbody>
            {e.stuecke.map((s, i) => (
              <tr key={i}>
                <td>{s.achse}</td>
                <td class="r">{z(s.laenge_mm, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

/** 0 gilt in den Formatfeldern als "nicht eingegeben". */
const oderLeer = (n: number | null | undefined): number | null => (n != null && n > 0 ? n : null);

function PlanEigenschaften(p: { r: RaumInfo; f: FlaecheInfo; s: SchichtInfo }) {
  const { f, s } = p;
  const re = rechnung.value;
  const m = s.material;
  const titel = m?.name ?? "Material fehlt";
  const art = s.planArt === "platten" ? "Verlegeplan" : "Lattung";

  const aktionen = (
    <>
      {s.plan ? (
        <Knopf
          voll
          onClick={() => {
            speicherePlan(f, s.index, null);
            toast("Verlegeplan gelöscht");
          }}
        >
          Verlegeplan löschen
        </Knopf>
      ) : null}
      {m ? (
        <Knopf voll onClick={() => zeigeMaterial(m.id)}>
          Material in Bibliothek öffnen
        </Knopf>
      ) : null}
      <Knopf voll onClick={() => waehleSchicht(null)}>
        Zur Fläche
      </Knopf>
    </>
  );

  if (!s.plan || !re) {
    return (
      <P art={art} titel={titel} aktionen={aktionen}>
        <Klein>
          Schicht {s.index + 1}, {dickeText(s.schicht.dicke_mm, 1)}. Für diese Schicht gibt es noch keinen Verlegeplan; in der Materialliste wird sie überschlägig aus der Fläche gerechnet.
        </Klein>
        <Reihe>
          <Knopf
            art="pri"
            disabled={!m}
            onClick={() => {
              const h = planAnlegen(f, s);
              toast(h.length > 0 ? h.join(" · ") : "Verlegeplan angelegt", 5000);
            }}
          >
            Verlegeplan anlegen
          </Knopf>
        </Reihe>
        {s.planArt === "platten" && !hatFormat(m) ? <Hinweis>Im Material ist kein vollständiges Format hinterlegt. Es wird keines angenommen – Länge und Breite bitte nach dem Anlegen hier eingeben.</Hinweis> : null}
      </P>
    );
  }

  const start = re.einstellungen.start ?? { x: 0, y: 0 };
  const startFelder = (
    <>
      <ZahlFeld label="Start X" wert={start.x} groesse="laenge" onCommit={(n) => n != null && aendereEinstellungen({ start: { x: n, y: start.y } })} />
      <ZahlFeld label="Start Y" wert={start.y} groesse="laenge" onCommit={(n) => n != null && aendereEinstellungen({ start: { x: start.x, y: n } })} />
      <Reihe>
        <Knopf
          klein
          art={startpunktModus.value ? "pri" : undefined}
          onClick={() => {
            richtungModus.value = false;
            startpunktModus.value = !startpunktModus.value;
          }}
        >
          {startpunktModus.value ? "Klick in die Fläche … (abbrechen)" : "Startpunkt in der Fläche klicken"}
        </Knopf>
      </Reihe>
    </>
  );

  // Platten: Wahl des Verfahrens. Standard ist die System-Verlegung (Reihen mit Versatz, Reste, Leisten).
  const verfahrenWahl =
    s.plan.art === "platten" ? (
      <>
        <h3 class="rm-h">Verfahren</h3>
        <Segment
          label="Verlegeverfahren"
          optionen={[
            ["system", "Reihen mit Versatz"],
            ["raster", "Einfaches Raster"],
          ]}
          wert={s.plan.verfahren === "system" ? "system" : "raster"}
          onChange={(w) => setzeVerfahren(w)}
        />
        <Klein>
          {s.plan.verfahren === "system"
            ? "Reihen mit Mindestversatz zur Vorreihe, Reststücke beginnen die nächste Reihe, Stoßlagen werden optimiert; je nach System mit Leisten zwischen den Reihen. Verlegt wird längs oder quer zur Fläche."
            : "Festes Raster mit freiem Winkel, Startpunkt, Fuge und festem Verband (z. B. für Beläge mit Fuge). Ohne Mindestversatz, Optimierung und Leisten."}
        </Klein>
      </>
    ) : null;

  if (re.art === "system" && s.plan.art === "platten") {
    return (
      <P art={art} titel={titel} aktionen={aktionen}>
        <Klein>
          Schicht {s.index + 1}, {dickeText(s.schicht.dicke_mm, 1)} · {f.name}
        </Klein>
        {verfahrenWahl}
        <SystemEinstellungen re={re} voreinstellung={s.plan.system?.voreinstellung ?? null} flaechenArt={f.art} drehung_grad={s.plan.drehung_grad ?? 0} />
        {m?.hinweis ? <Hinweis>Hinweis am Material: {m.hinweis}</Hinweis> : null}

        <h3 class="rm-h">Ergebnis</h3>
        <SystemErgebnisAnzeige re={re} />
      </P>
    );
  }

  if (re.art === "platten" && s.plan.art === "platten") {
    const e = re.einstellungen;
    const vorschlag = s.plan.formatQuelle === "vorschlag";
    return (
      <P art={art} titel={titel} aktionen={aktionen}>
        <Klein>
          Schicht {s.index + 1}, {dickeText(s.schicht.dicke_mm, 1)} · {f.name}
        </Klein>
        {verfahrenWahl}
        <h3 class="rm-h">Format</h3>
        <Segment
          label="Herkunft des Formats"
          optionen={[
            ["vorschlag", "Vorschlag"],
            ["eigen", "Eigene Eingabe"],
          ]}
          wert={s.plan.formatQuelle}
          onChange={(w) => {
            if (w === "vorschlag") {
              if (!hatFormat(m)) {
                toast("Im Material ist kein vollständiges Format hinterlegt.");
                return;
              }
              aendereEinstellungen({}, { formatQuelle: "vorschlag" });
            } else aendereEinstellungen({ l_mm: e.l_mm, b_mm: e.b_mm }, { formatQuelle: "eigen" });
          }}
        />
        <ZahlFeld label="Plattenlänge" wert={oderLeer(e.l_mm)} einheit="mm" min={1} readOnly={vorschlag} onCommit={(n) => n != null && aendereEinstellungen({ l_mm: n })} />
        <ZahlFeld label="Plattenbreite" wert={oderLeer(e.b_mm)} einheit="mm" min={1} readOnly={vorschlag} onCommit={(n) => n != null && aendereEinstellungen({ b_mm: n })} />
        <p class={"note" + (vorschlag ? "" : " rm-eigen")}>
          {vorschlag
            ? "Vorschlag aus dem Material der Bibliothek; ändert sich das Format dort, ändert sich dieser Plan mit. Stimmt das Maß nicht (z. B. Deckmaß bei Nut und Feder), auf „Eigene Eingabe“ stellen."
            : "Eigene Eingabe für diese Schicht – unabhängig vom Material der Bibliothek."}
        </p>

        <h3 class="rm-h">Verlegung</h3>
        <ZahlFeld label="Fuge" wert={e.fuge_mm} einheit="mm" min={0} onCommit={(n) => n != null && aendereEinstellungen({ fuge_mm: n })} />
        <ZahlFeld label="Randabstand" wert={e.randabstand_mm} einheit="mm" min={0} onCommit={(n) => n != null && aendereEinstellungen({ randabstand_mm: n })} />
        <Sel<Verband> label="Verband" optionen={VERBAENDE.map((v) => [v, VERBAND_NAME[v]] as const)} wert={e.verband} onChange={(v) => aendereEinstellungen({ verband: v })} />
        {e.verband === "frei" ? (
          <ZahlFeld label="Versatz je Reihe" wert={e.reihenversatz_mm} einheit="mm" onCommit={(n) => n != null && aendereEinstellungen({ reihenversatz_mm: n })} />
        ) : null}
        <ZahlFeld label="Winkel" wert={e.winkel_grad} einheit="°" min={-360} max={360} onCommit={(n) => n != null && aendereEinstellungen({ winkel_grad: n })} />
        <RichtungAusLinieKnopf />
        {startFelder}
        <ZahlFeld label="Versatz längs" wert={e.versatz_x_mm} einheit="mm" onCommit={(n) => n != null && aendereEinstellungen({ versatz_x_mm: n })} />
        <ZahlFeld label="Versatz quer" wert={e.versatz_y_mm} einheit="mm" onCommit={(n) => n != null && aendereEinstellungen({ versatz_y_mm: n })} />
        <ZahlFeld label="Mindest-Reststück" wert={e.minRest_mm} einheit="mm" min={0} onCommit={(n) => n != null && aendereEinstellungen({ minRest_mm: n })} />
        <ZahlFeld label="Sägeschnitt" wert={e.saegeschnitt_mm} einheit="mm" min={0} onCommit={(n) => n != null && aendereEinstellungen({ saegeschnitt_mm: n })} />
        <Haken label="Reststücke weiterverwenden" wert={e.restNutzen} onChange={(w) => aendereEinstellungen({ restNutzen: w })} />
        <Haken
          label="Zuschnitte dürfen gedreht werden"
          wert={e.drehbar}
          onChange={(w) => aendereEinstellungen({ drehbar: w })}
          title="Bei gerichteten Materialien (Maserung, Nut und Feder) ausgeschaltet lassen."
        />
        <Klein>Winkel 0° = Plattenlänge entlang der Breite der Fläche. Mindest-Reststück 0 = keine Prüfung.</Klein>
        {m?.hinweis ? <Hinweis>Hinweis am Material: {m.hinweis}</Hinweis> : null}
        {re.hinweise.map((h, i) => (
          <Hinweis key={i}>{h}</Hinweis>
        ))}

        <h3 class="rm-h">Ergebnis</h3>
        <ErgebnisPlatten re={re} />
      </P>
    );
  }

  if (re.art === "lattung" && s.plan.art === "lattung") {
    const e = re.einstellungen;
    const vorschlag = s.plan.achsQuelle === "vorschlag";
    const hatAchse = typeof m?.verarbeitung?.achsabstand_mm === "number" && m.verarbeitung.achsabstand_mm > 0;
    return (
      <P art={art} titel={titel} aktionen={aktionen}>
        <Klein>
          Schicht {s.index + 1}, {dickeText(s.schicht.dicke_mm, 1)} · {f.name}
        </Klein>
        <h3 class="rm-h">Achsabstand</h3>
        <Segment
          label="Herkunft des Achsabstands"
          optionen={[
            ["vorschlag", "Vorschlag"],
            ["eigen", "Eigene Eingabe"],
          ]}
          wert={s.plan.achsQuelle}
          onChange={(w) => {
            if (w === "vorschlag") {
              if (!hatAchse) {
                toast("Im Material ist kein Achsabstand hinterlegt.");
                return;
              }
              aendereEinstellungen({}, { achsQuelle: "vorschlag" });
            } else aendereEinstellungen({ achsabstand_mm: e.achsabstand_mm }, { achsQuelle: "eigen" });
          }}
        />
        <ZahlFeld label="Achsabstand" wert={oderLeer(e.achsabstand_mm)} einheit="mm" min={1} readOnly={vorschlag} onCommit={(n) => n != null && aendereEinstellungen({ achsabstand_mm: n })} />
        <p class={"note" + (vorschlag ? "" : " rm-eigen")}>
          {vorschlag ? "Vorschlag aus dem Material der Bibliothek; ändert er sich dort, ändert sich dieser Plan mit." : "Eigene Eingabe für diese Schicht – unabhängig vom Material der Bibliothek."}
        </p>

        <h3 class="rm-h">Verlegung</h3>
        <ZahlFeld label="Winkel" wert={e.winkel_grad} einheit="°" min={-360} max={360} onCommit={(n) => n != null && aendereEinstellungen({ winkel_grad: n })} />
        <RichtungAusLinieKnopf />
        {startFelder}
        <ZahlFeld label="Versatz quer" wert={e.versatz_mm ?? 0} einheit="mm" onCommit={(n) => n != null && aendereEinstellungen({ versatz_mm: n })} />
        <ZahlFeld label="Randabstand" wert={e.randabstand_mm ?? 0} einheit="mm" min={0} onCommit={(n) => n != null && aendereEinstellungen({ randabstand_mm: n })} />
        <ZahlFeld label="Lieferlänge" wert={oderLeer(e.lieferlaenge_mm)} einheit="mm" min={1} leerErlaubt onCommit={(n) => aendereEinstellungen({ lieferlaenge_mm: n })} />
        <ZahlFeld label="Sägeschnitt" wert={e.saegeschnitt_mm ?? 0} einheit="mm" min={0} onCommit={(n) => n != null && aendereEinstellungen({ saegeschnitt_mm: n })} />
        <Haken label="Latten dürfen gestoßen werden" wert={e.stossen ?? false} onChange={(w) => aendereEinstellungen({ stossen: w })} />
        <Klein>Winkel 0° = Latten entlang der Breite der Fläche. Die erste Achse läuft durch den Startpunkt. Lieferlänge leer = keine Stückzahl.</Klein>
        {m?.hinweis ? <Hinweis>Hinweis am Material: {m.hinweis}</Hinweis> : null}
        {re.hinweise.map((h, i) => (
          <Hinweis key={i}>{h}</Hinweis>
        ))}

        <h3 class="rm-h">Ergebnis</h3>
        <ErgebnisLattung re={re} />
      </P>
    );
  }
  return <P art={art} titel={titel} aktionen={aktionen} />;
}

export function Rechts() {
  const r = raum.value;
  const f = flaeche.value;
  const s = schicht.value;
  if (!r) {
    return (
      <P art="Auswahl" titel="Kein Raum">
        <Klein>Räume entstehen im Grundriss aus geschlossenen Wandzügen.</Klein>
      </P>
    );
  }
  if (f && s) return <PlanEigenschaften key={`${f.id}#${s.index}`} r={r} f={f} s={s} />;
  if (f) return <FlaecheEigenschaften key={f.id} r={r} f={f} />;
  return <RaumEigenschaften key={r.raumKey} r={r} />;
}

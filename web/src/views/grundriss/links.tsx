import type { ObjektArt, WandBezug } from "../../../../shared/sketch/index.ts";
import { ist3D } from "../../drei/index.ts";
import { geschosse } from "../../geschosse.ts";
import { auswahl, geschossId, setzeZeichnen, werte, zeichnen } from "../../state.ts";
import type { WandArt } from "../../werte.ts";
import { GeschossWahl, Klein, Knopf, Li, Liste, Reihe, Sec, Sel, ZahlFeld, F } from "../../ui/index.ts";
import { fmt } from "../../ui/zahl.ts";
import { raeume, skizze } from "./daten.ts";
import {
  allesZeigen,
  auswahlMenge,
  istObjektWerkzeug,
  setzeVorgaben,
  setzeWerkzeug,
  vorgaben,
  wandDicke,
  waehle,
  waehleRaum,
  wandBezug,
  wandSeite,
  werkzeug,
  WERKZEUGE,
} from "./editor.ts";
import { MERK_3D } from "./mitte.tsx";
import { andereGeschosseZeigen } from "./szene.ts";
import { laengeKurz, laengeText } from "../../ui/einheit.ts";
import { VorlagenWahl } from "./ausbau/vorlagenwahl.tsx";
import { einrichtung } from "../../modell/einrichtung.ts";
import { klasseVon, type EinrichtungRecord } from "../../../../shared/einrichtung.ts";

const BEZUG: readonly (readonly [WandBezug, string])[] = [
  ["innen", "Innenkante"],
  ["achse", "Achse"],
  ["aussen", "Außenkante"],
];

const OBJEKT_NAME: Record<ObjektArt, string> = { moebel: "Möbel (alt)", treppe: "Treppe", kamin: "Ofen/Kamin", schacht: "Schacht" };

/** Art der Störkontur in der Bibliothek zum Objekt-Werkzeug des Rohbaus. */
const STOER_ART: Partial<Record<ObjektArt, string>> = { kamin: "ofen", schacht: "schacht", treppe: "treppe" };

/** Vorgaben des aktiven Werkzeugs: Startwerte für das nächste Bauteil, danach rechts exakt einstellbar. */
function WerkzeugVorgaben() {
  const w = werkzeug.value;
  const v = vorgaben.value;
  const info = WERKZEUGE.find((x) => x.id === w);
  let felder = null;
  if (w === "wand") {
    felder = (
      <>
        <Sel label="Maßbezug" optionen={BEZUG} wert={wandBezug.value} onChange={(bezug) => setzeVorgaben({ wand: { ...v.wand, bezug } })} />
        <Sel<WandArt>
          label="Wandart"
          optionen={[
            ["aussen", "Außenwand"],
            ["innen", "Innenwand"],
          ]}
          wert={v.wand.art}
          onChange={(art) => setzeVorgaben({ wand: { ...v.wand, art, dicke_cm: null } })}
        />
        <ZahlFeld
          label="Dicke"
          wert={wandDicke.value}
          groesse="laenge"
          min={1}
          max={200}
          leerErlaubt
          onCommit={(n) => setzeVorgaben({ wand: { ...v.wand, dicke_cm: n } })}
        />
        <ZahlFeld
          label="Höhe"
          wert={v.wand.hoehe_cm}
          groesse="laenge"
          min={1}
          max={2000}
          leerErlaubt
          onCommit={(n) => setzeVorgaben({ wand: { ...v.wand, hoehe_cm: n } })}
        />
        <Klein>
          Dicke leer = Vorgabe für {v.wand.art === "aussen" ? "Außenwände" : "Innenwände"} aus den Einstellungen ({laengeText(werte.value[v.wand.art === "aussen" ? "wand_aussen_cm" : "wand_innen_cm"], 1)}).
        </Klein>
        <Klein>Höhe leer = Raumhöhe des Geschosses. Körper liegt {wandSeite.value === 1 ? "rechts" : "links"} der Zeichenrichtung, bis die Kette eine Ecke hat; die Leertaste kehrt um.</Klein>
      </>
    );
  } else if (w === "tuer") {
    felder = (
      <>
        <ZahlFeld label="Breite" wert={v.tuer.breite_cm} groesse="laenge" min={10} max={1000} onCommit={(n) => n != null && setzeVorgaben({ tuer: { ...v.tuer, breite_cm: n } })} />
        <ZahlFeld label="Höhe" wert={v.tuer.hoehe_cm} groesse="laenge" min={10} max={1000} onCommit={(n) => n != null && setzeVorgaben({ tuer: { ...v.tuer, hoehe_cm: n } })} />
      </>
    );
  } else if (w === "fenster") {
    felder = (
      <>
        <ZahlFeld label="Breite" wert={v.fenster.breite_cm} groesse="laenge" min={10} max={2000} onCommit={(n) => n != null && setzeVorgaben({ fenster: { ...v.fenster, breite_cm: n } })} />
        <ZahlFeld label="Höhe" wert={v.fenster.hoehe_cm} groesse="laenge" min={10} max={1000} onCommit={(n) => n != null && setzeVorgaben({ fenster: { ...v.fenster, hoehe_cm: n } })} />
        <ZahlFeld label="Brüstung" wert={v.fenster.bruestung_cm} groesse="laenge" min={0} max={1000} onCommit={(n) => n != null && setzeVorgaben({ fenster: { ...v.fenster, bruestung_cm: n } })} />
      </>
    );
  } else if (istObjektWerkzeug(w)) {
    const o = v.objekt[w];
    const setze = (teil: Partial<typeof o>) => setzeVorgaben({ objekt: { ...v.objekt, [w]: { ...o, ...teil } } });
    felder = (
      <>
        {STOER_ART[w] ? (
          <VorlagenWahl
            kennung={`rohbau-${w}`}
            eintraege={einrichtung.value.filter((e) => klasseVon(e) === "stoerkontur" && e.art === STOER_ART[w])}
            gewaehlt={o.vorlageId ?? null}
            onWahl={(e: EinrichtungRecord | null) =>
              setze(e ? { name: e.name, breite_cm: e.breite_cm, tiefe_cm: e.tiefe_cm, vorlageId: e.id, hoehe_cm: e.hoehenbezug === "voll" ? null : e.hoehe_cm, form: e.form } : { vorlageId: null, form: null, hoehe_cm: null })
            }
            platzhalter="Vorlage suchen …"
          />
        ) : null}
        <F label="Name" value={o.name} maxLength={60} onCommit={(t) => setze({ name: t.trim() })} />
        <ZahlFeld label="Breite" wert={o.breite_cm} groesse="laenge" min={1} max={5000} onCommit={(n) => n != null && setze({ breite_cm: n })} />
        <ZahlFeld label="Tiefe" wert={o.tiefe_cm} groesse="laenge" min={1} max={5000} onCommit={(n) => n != null && setze({ tiefe_cm: n })} />
      </>
    );
  } else if (w === "auswahl" || w === "hilfslinie" || w === "mass") {
    const e = zeichnen.value;
    felder = (
      <>
        <ZahlFeld label="Raster" wert={e.raster_cm} groesse="laenge" min={0.1} max={1000} onCommit={(n) => n != null && setzeZeichnen({ raster_cm: n })} />
        <ZahlFeld label="Winkelfang" wert={e.winkelfang_grad} einheit="°" min={0.1} max={90} onCommit={(n) => n != null && setzeZeichnen({ winkelfang_grad: n })} />
      </>
    );
  }
  return (
    <Sec titel={w === "auswahl" || w === "hilfslinie" || w === "mass" ? "Fang" : `Vorgabe für ${info?.name ?? "das Werkzeug"}`}>
      {felder ? <div class="pb gr-vorgaben">{felder}</div> : null}
      <Klein style="margin-top:6px">{info?.hinweis} Alt setzt den Fang aus.</Klein>
    </Sec>
  );
}

export function Links() {
  const hatGeschoss = geschossId.value != null;
  const w = werkzeug.value;
  const rs = raeume.value;
  const objekte = [...skizze.value.objekte.values()];
  const gewaehlt = auswahlMenge.value;
  // In 3D wird nur angesehen und ausgewählt: die Zeichenwerkzeuge sind ausgegraut.
  const drei = ist3D(MERK_3D);
  return (
    <>
      <GeschossWahl />
      {hatGeschoss ? (
        <>
          <Sec titel="Werkzeug">
            <div class={"tools" + (drei ? " gr-tools-aus" : "")} role="group" aria-label="Werkzeug">
              {WERKZEUGE.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  class={"li" + (w === t.id && !drei ? " on" : "")}
                  aria-pressed={w === t.id && !drei}
                  disabled={drei}
                  title={drei ? "Bearbeiten in 2D" : `${t.name} (${t.taste}): ${t.hinweis}`}
                  onClick={(ev) => {
                    setzeWerkzeug(t.id);
                    // Fokus abgeben, damit Tasten (Leertaste, Enter) danach dem Zeichnen gehören.
                    (ev.currentTarget as HTMLElement).blur();
                  }}
                >
                  {t.name}
                  <span class="n gr-taste">{t.taste}</span>
                </button>
              ))}
            </div>
            {drei ? (
              <Klein style="margin-top:8px">Bearbeiten in 2D. In 3D wählt ein Klick ein Bauteil aus; rechts stehen seine Eigenschaften.</Klein>
            ) : (
              <Reihe style="margin-top:8px">
                <Knopf klein onClick={allesZeigen} title="Zoom und Ausschnitt so stellen, dass der ganze Grundriss sichtbar ist">
                  Alles zeigen
                </Knopf>
              </Reihe>
            )}
          </Sec>
          {drei ? (
            <Sec titel="3D-Ansicht">
              <label class="gr-haken" title="Die übrigen Geschosse blass darüber und darunter zeigen, versetzt um die Geschosshöhen">
                <input
                  type="checkbox"
                  checked={andereGeschosseZeigen.value}
                  disabled={geschosse.value.length < 2}
                  onChange={(e) => (andereGeschosseZeigen.value = e.currentTarget.checked)}
                />
                Andere Geschosse blass zeigen
              </label>
            </Sec>
          ) : (
            <WerkzeugVorgaben />
          )}
          <Sec titel="Räume">
            {rs.length === 0 ? <Klein>Ein Raum entsteht, sobald Wände eine Fläche schließen.</Klein> : null}
            <Liste>
              {rs.map((r) => (
                <Li key={r.id} titel={r.anzeigeName} n={`${fmt(r.flaeche_m2, 1)} m²`} an={gewaehlt.has(r.id)} onClick={() => waehleRaum(r.id)} kontext={() => waehleRaum(r.id)} />
              ))}
            </Liste>
          </Sec>
          {objekte.length > 0 ? (
            <Sec titel="Objekte">
              <Liste>
                {objekte.map((o) => (
                  <Li key={o.id} titel={o.data.name || OBJEKT_NAME[o.data.art]} n={`${laengeKurz(o.data.breite_cm)} × ${laengeKurz(o.data.tiefe_cm)}`} an={auswahl.value.includes(o.id)}
                    onClick={() => waehle([o.id])}
                    kontext={() => {
                      // Rechtsklick wählt das Objekt (eine Auswahl, die es enthält, bleibt); die Einträge liefert die Ansicht.
                      if (!auswahl.peek().includes(o.id)) waehle([o.id]);
                    }}
                  />
                ))}
              </Liste>
            </Sec>
          ) : null}
        </>
      ) : null}
    </>
  );
}

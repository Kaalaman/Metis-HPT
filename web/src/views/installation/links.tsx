import { artenVon, GEWERKE, type KatalogArt } from "../../../../shared/installation/katalog.ts";
import { GEWERK_REIHENFOLGE, type Gewerk } from "../../../../shared/installation/model.ts";
import { ist3D } from "../../drei/index.ts";
import { auswahl, geschossId, setzeAuswahl } from "../../state.ts";
import { GeschossWahl, Klein, kontextBeitrag, Li, Liste, Sec } from "../../ui/index.ts";
import { einrichtungZeigen, setzeEinrichtungZeigen } from "./unterlage.tsx";
import { anzahlJeGewerk, gewerk, instDerEbene, setzeGewerk, setzeSichtbar, setzeWerkzeug, sichtbar, wz } from "./daten.ts";
import { artName, elementName } from "./logik.ts";
import { ebenenMenue } from "./kontextaktion.ts";
import { MERK_3D } from "./mitte.tsx";
import type { Werkzeug } from "./werkzeug.ts";
import { SymbolIcon } from "./zeichnung.tsx";

function Ebenen() {
  const aktiv = gewerk.value;
  const zeigt = sichtbar.value;
  const n = anzahlJeGewerk.value;
  return (
    <Sec titel="Ebenen">
      <Liste>
        {GEWERK_REIHENFOLGE.map((k: Gewerk) => (
          <div
            key={k}
            class={"li" + (aktiv === k ? " on" : "")}
            role="button"
            tabIndex={0}
            aria-pressed={aktiv === k}
            title={`${GEWERKE[k].name} bearbeiten`}
            onClick={() => setzeGewerk(k)}
            onContextMenu={(ev) => kontextBeitrag(ev, ebenenMenue(k), { allein: true })}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                setzeGewerk(k);
              }
            }}
          >
            <span class="sw" style={{ background: `var(${GEWERKE[k].farbe})` }} />
            <span class="t">{GEWERKE[k].name}</span>
            <span class="n">{n[k]}</span>
            <input
              type="checkbox"
              aria-label={`${GEWERKE[k].name} anzeigen`}
              title="Ebene ein- oder ausblenden"
              checked={zeigt[k]}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setzeSichtbar(k, e.currentTarget.checked)}
            />
          </div>
        ))}
      </Liste>
      <Klein style="margin-top:8px">Die markierte Ebene wird bearbeitet. Der Haken blendet eine Ebene ein oder aus.</Klein>
      <label class="gr-haken" style="margin-top:8px" title="Möbel und Geräte aus dem Grundriss-Modus „Ausbau“; Bauteile (Balken, Stützen, Kanäle) sind immer zu sehen">
        <input type="checkbox" checked={einrichtungZeigen.value} onChange={(e) => setzeEinrichtungZeigen(e.currentTarget.checked)} />
        Einrichtung zeigen
      </label>
    </Sec>
  );
}

function gleich(a: Werkzeug, b: Werkzeug): boolean {
  if (a.art !== b.art) return false;
  if ((a.art === "punkt" || a.art === "leitung") && (b.art === "punkt" || b.art === "leitung")) return a.kennung === b.kennung;
  if (a.art === "heizkreis" && b.art === "heizkreis") return a.modus === b.modus;
  return true;
}

function WzKnopf(p: { werkzeug: Werkzeug; name: string; symbol?: string; farbe: string }) {
  // In 3D gibt es nur Auswahl und Leitungen (auf Wand und Boden in der Installationsebene); der Rest ist ausgegraut.
  const drei = ist3D(MERK_3D);
  const geht = !drei || p.werkzeug.art === "auswahl" || p.werkzeug.art === "leitung";
  const an = geht && gleich(wz.value.werkzeug, p.werkzeug);
  return (
    <button
      type="button"
      class={"li inst-wz" + (an ? " on" : "")}
      aria-pressed={an}
      disabled={!geht}
      title={!geht ? "Nur in 2D" : drei && p.werkzeug.art === "leitung" ? "In 3D auf Wände und Böden klicken: die Leitung liegt in der Installationsebene des Aufbaus" : undefined}
      onClick={() => setzeWerkzeug(p.werkzeug)}
    >
      {p.symbol ? <SymbolIcon symbol={p.symbol} farbe={p.farbe} /> : <span class="inst-ico leer" aria-hidden="true" />}
      <span class="t">{p.name}</span>
    </button>
  );
}

function Werkzeuge() {
  const g = gewerk.value;
  const farbe = GEWERKE[g].farbe;
  const symbole = artenVon(g, "punkt");
  const leitungen = artenVon(g, "leitung");
  const heizkreis = artenVon(g, "heizkreis")[0];
  const knopf = (a: KatalogArt, art: "punkt" | "leitung") => <WzKnopf key={a.kennung} werkzeug={{ art, kennung: a.kennung }} name={a.name} symbol={a.symbol} farbe={farbe} />;
  const drei = ist3D(MERK_3D);
  return (
    <Sec titel={`Werkzeuge ${GEWERKE[g].name}`} class={drei ? "inst-wz-aus" : ""}>
      {drei ? (
        <Klein style="margin-bottom:6px">
          In 3D: Auswahl per Klick, oder eine Leitungsart wählen und auf Wände und Böden klicken – die Punkte liegen in der Installationsebene des Aufbaus der Fläche. Symbole und Heizkreise in 2D.
        </Klein>
      ) : null}
      <Liste>
        <WzKnopf werkzeug={{ art: "auswahl" }} name="Auswahl" farbe={farbe} />
      </Liste>
      {symbole.length ? (
        <>
          <p class="cap inst-gruppe">Symbole</p>
          <Liste>{symbole.map((a) => knopf(a, "punkt"))}</Liste>
        </>
      ) : null}
      {heizkreis ? (
        <>
          <p class="cap inst-gruppe">Heizkreis</p>
          <Liste>
            <WzKnopf werkzeug={{ art: "heizkreis", modus: "raum" }} name="Heizkreis aus Raum" symbol={heizkreis.symbol} farbe={farbe} />
            <WzKnopf werkzeug={{ art: "heizkreis", modus: "vieleck" }} name="Heizkreis als Vieleck" symbol={heizkreis.symbol} farbe={farbe} />
          </Liste>
        </>
      ) : null}
      {leitungen.length ? (
        <>
          <p class="cap inst-gruppe">Leitungen</p>
          <Liste>{leitungen.map((a) => knopf(a, "leitung"))}</Liste>
        </>
      ) : null}
    </Sec>
  );
}

function Elemente() {
  const g = gewerk.value;
  const liste = instDerEbene.value;
  const gewaehlt = new Set(auswahl.value);
  return (
    <Sec titel={`${GEWERKE[g].name} in diesem Geschoss`}>
      {liste.length === 0 ? (
        <Klein>Noch keine Elemente in dieser Ebene.</Klein>
      ) : (
        <Liste>
          {liste.map((e) => (
            <Li
              key={e.id}
              titel={elementName(e)}
              n={artName(e)}
              an={gewaehlt.has(e.id)}
              onClick={() => {
                setzeWerkzeug({ art: "auswahl" });
                setzeAuswahl([e.id]);
              }}
              kontext={() => {
                // Rechtsklick wählt das Element (eine Auswahl, die es enthält, bleibt); die Einträge liefert die Ansicht.
                if (!auswahl.peek().includes(e.id)) {
                  setzeWerkzeug({ art: "auswahl" });
                  setzeAuswahl([e.id]);
                }
              }}
            />
          ))}
        </Liste>
      )}
    </Sec>
  );
}

export function Links() {
  return (
    <>
      <GeschossWahl />
      {geschossId.value ? (
        <>
          <Ebenen />
          <Werkzeuge />
          <Elemente />
        </>
      ) : null}
    </>
  );
}

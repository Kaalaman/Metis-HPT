import { useEffect } from "preact/hooks";
import { aktuellesGeschoss } from "../../geschosse.ts";
import { GeschossWahl, Klein, Li, Liste, Sec } from "../../ui/index.ts";
import { aufbauVon, bibliothekStand, ladeBibliothek } from "../bibliothek/index.tsx";
import { flaeche, geschossEbene, raeume, raum, schicht, schichten, verwaist, waehleFlaeche, waehleRaum, waehleSchicht } from "./daten.ts";
import { z } from "./logik.ts";
import { flaecheEintragMenue, raumEintragMenue, schichtEintragMenue } from "./kontextaktion.ts";

/** Linke Spalte: Geschoss, Räume, darunter die Flächen des gewählten Raums und deren Verlegepläne. */
export function Links() {
  useEffect(() => {
    void ladeBibliothek();
  }, []);
  const alle = raeume.value;
  const r = raum.value;
  const f = flaeche.value;
  const s = schicht.value;
  const geladen = bibliothekStand.value === "ja";

  const aufbauText = (id: string | null): string => {
    if (!id) return "kein Aufbau";
    const a = aufbauVon(id);
    if (a) return a.name;
    return geladen ? "Aufbau fehlt" : "…";
  };

  return (
    <>
      <GeschossWahl verwalten={false} />
      <Sec titel="Räume und Flächen">
        {!aktuellesGeschoss.value ? (
          <Klein>Kein Geschoss gewählt.</Klein>
        ) : alle.length === 0 ? (
          <Klein>In diesem Geschoss gibt es noch keinen Raum. Ein Raum entsteht im Grundriss, sobald Wände eine Fläche ganz umschließen.</Klein>
        ) : (
          <Liste>
            {alle.map((x) => {
              // Auf der Ebene des Geschosses (Raumliste in der Mitte) ist kein Raum aufgeklappt.
              const an = x.raumKey === r?.raumKey && !geschossEbene.value;
              const zuPruefen = x.flaechen.filter((fl) => fl.neuPruefen).length;
              return (
                <>
                  <Li
                    key={x.raumKey}
                    an={an && !f}
                    onClick={() => waehleRaum(x.raumKey)}
                    kontext={() => raumEintragMenue({ raumKey: x.raumKey, name: x.name, zuPruefen })}
                    kontextAllein
                    title={zuPruefen > 0 ? `${x.name}: ${zuPruefen} ${zuPruefen === 1 ? "Fläche" : "Flächen"} neu, bitte prüfen` : undefined}>
                    <span class="t">
                      {x.name}
                      {zuPruefen > 0 ? <span class="rm-pruef" aria-label="neu, bitte prüfen" /> : null}
                    </span>
                    <span class="n">{z(x.flaeche_m2, 2, "m²")}</span>
                  </Li>
                  {an
                    ? x.flaechen.map((fl) => {
                        const gewaehlt = fl.flaecheKey === f?.flaecheKey;
                        return (
                          <>
                            <Li
                              key={fl.id}
                              stufe={1}
                              an={gewaehlt && !s}
                              onClick={() => waehleFlaeche(fl.flaecheKey)}
                              kontext={() => flaecheEintragMenue({ raumKey: x.raumKey, flaecheKey: fl.flaecheKey, name: fl.name, neuPruefen: !!fl.neuPruefen })}
                              kontextAllein
                              title={`${fl.name}: ${z(fl.netto_m2, 2, "m²")} netto${fl.neuPruefen ? " – neu, bitte prüfen" : ""}`}
                            >
                              <span class="t">
                                {fl.name}
                                {fl.neuPruefen ? <span class="rm-pruef" aria-label="neu, bitte prüfen" /> : null}
                                <span class="cap rm-unter">{aufbauText(fl.aufbauId)}</span>
                              </span>
                              <span class="n">{z(fl.netto_m2, 2, "m²")}</span>
                            </Li>
                            {gewaehlt
                              ? schichten.value
                                  .filter((sc) => sc.planArt)
                                  .map((sc) => (
                                    <Li
                                      key={`${fl.id}#${sc.index}`}
                                      stufe={2}
                                      an={s?.index === sc.index}
                                      titel={`${sc.planArt === "platten" ? "Verlegeplan" : "Lattung"} ${sc.material?.name ?? ""}`}
                                      n={sc.plan ? "" : "offen"}
                                      onClick={() => waehleSchicht(sc.index)}
                                      kontext={() => schichtEintragMenue({ raumKey: x.raumKey, flaecheKey: fl.flaecheKey, index: sc.index, offen: s?.index === sc.index })}
                                    />
                                  ))
                              : null}
                          </>
                        );
                      })
                    : null}
                </>
              );
            })}
          </Liste>
        )}
        {verwaist.value.length > 0 ? (
          <Klein>
            {verwaist.value.length === 1 ? "Ein gespeicherter Raum ist" : `${verwaist.value.length} gespeicherte Räume sind`} derzeit keinem Raum im Grundriss zugeordnet – siehe Raumliste des Geschosses.
          </Klein>
        ) : null}
      </Sec>
    </>
  );
}

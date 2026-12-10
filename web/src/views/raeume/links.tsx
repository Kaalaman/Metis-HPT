import { useEffect } from "preact/hooks";
import { aktuellesGeschoss } from "../../geschosse.ts";
import { GeschossWahl, Klein, Li, Liste, Sec } from "../../ui/index.ts";
import { aufbauVon, bibliothekStand, ladeBibliothek } from "../bibliothek/index.tsx";
import { flaeche, geschossEbene, raeume, raum, schicht, schichten, waehleFlaeche, waehleRaum, waehleSchicht } from "./daten.ts";
import { z } from "./logik.ts";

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
              return (
                <>
                  <Li key={x.raumKey} titel={x.name} n={z(x.flaeche_m2, 2, "m²")} an={an && !f} onClick={() => waehleRaum(x.raumKey)} />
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
                              title={`${fl.name}: ${z(fl.netto_m2, 2, "m²")} netto`}
                            >
                              <span class="t">
                                {fl.name}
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
      </Sec>
    </>
  );
}

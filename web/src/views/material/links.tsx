import { useEffect } from "preact/hooks";
import { GEWERK_REIHENFOLGE, GEWERKE } from "../../../../shared/installation/index.ts";
import { anzahl, fmt, Klein, Knopf, kontextBeitrag, Reihe, Sec } from "../../ui/index.ts";
import { materialMenue } from "./kontextaktion.ts";
import { aendereAuswahl, auswahl, flaechenGewaehlt, geschosse, hatInstallation, ladeNamen, raeume, raeumeGewaehlt } from "./daten.ts";
import {
  alleWaehlen,
  flaechenZustand,
  geschossAn,
  gewerkAn,
  keineWaehlen,
  raumAn,
  setzeFlaeche,
  setzeFlaechenDesRaums,
  setzeGeschoss,
  setzeGewerk,
  setzeRaum,
  type MatRaum,
} from "./logik.ts";
import { ladeBibliothek } from "./quelle.ts";

/** Linke Spalte: was gezählt wird – Geschosse, Räume, Flächen je Raum, Installation je Gewerk. */

const ART_NAME: Record<string, string> = { boden: "Boden", wand: "Wand", decke: "Decke" };

function Raum(p: { r: MatRaum }) {
  const r = p.r;
  const a = auswahl.value;
  const an = raumAn(a, r);
  const zustand = flaechenZustand(r, a);
  return (
    <>
      <label
        class={"li sub mat-raum" + (an ? "" : " mat-aus")}
        onContextMenu={(ev) => kontextBeitrag(ev, materialMenue({ geschossId: r.geschossId, raumKey: r.raumKey, name: r.name || "Raum ohne Namen" }), { allein: true })}
      >
        <input type="checkbox" checked={an} onChange={(e) => aendereAuswahl((x) => setzeRaum(x, r, e.currentTarget.checked))} />
        <span class="t">{r.name || "Raum ohne Namen"}</span>
        <span class="n">{fmt(r.flaeche_m2, 1)} m²</span>
      </label>
      {an
        ? r.flaechen.map((f) => (
            <label key={f.id} class={"li sub2" + (a.flaechenAus.includes(f.id) ? " mat-aus" : "")} title={f.aufbauId ? undefined : "Noch kein Aufbau zugewiesen"}>
              <input
                type="checkbox"
                checked={!a.flaechenAus.includes(f.id)}
                onChange={(e) => aendereAuswahl((x) => setzeFlaeche(x, f.id, e.currentTarget.checked))}
              />
              <span class="t">
                {f.name || ART_NAME[f.art] || f.art}
                {f.aufbauId ? "" : " · ohne Aufbau"}
              </span>
              <span class="n">{fmt(f.netto_m2, 1)} m²</span>
            </label>
          ))
        : null}
      {an && r.flaechen.length > 1 ? (
        <div class="li sub2" style="cursor:default">
          <button type="button" class="mat-link" disabled={zustand === "alle"} onClick={() => aendereAuswahl((x) => setzeFlaechenDesRaums(x, r, true))}>
            alle Flächen
          </button>
          <button type="button" class="mat-link" disabled={zustand === "keine"} onClick={() => aendereAuswahl((x) => setzeFlaechenDesRaums(x, r, false))}>
            keine
          </button>
        </div>
      ) : null}
      {an && r.flaechen.length === 0 ? (
        <div class="li sub2" style="cursor:default">
          <span class="cap">Noch keine Flächen angelegt.</span>
        </div>
      ) : null}
    </>
  );
}

export function Links() {
  useEffect(() => {
    void ladeBibliothek();
    ladeNamen();
  }, []);

  const a = auswahl.value;
  const alle = raeume.value;
  const stockwerke = geschosse.value;
  // Räume, deren Geschoss es nicht (mehr) gibt, trotzdem zeigen.
  const bekannte = new Set(stockwerke.map((g) => g.id));
  const fremde = [...new Map(alle.filter((r) => !bekannte.has(r.geschossId)).map((r) => [r.geschossId, r.geschossName])).entries()];
  const gruppen = [...stockwerke.map((g) => [g.id, g.name] as const), ...fremde];

  return (
    <div class="mat-links">
      <Sec titel="In der Summe">
        <Klein style="margin-bottom:8px">
          {anzahl(raeumeGewaehlt.value.length, "Raum", "Räume")} von {alle.length}, {anzahl(flaechenGewaehlt.value.length, "Fläche", "Flächen")}. Die Auswahl gilt nur auf diesem
          Gerät.
        </Klein>
        <Reihe>
          <Knopf klein onClick={() => aendereAuswahl(alleWaehlen)}>
            Alle
          </Knopf>
          <Knopf klein onClick={() => aendereAuswahl((x) => keineWaehlen(x, raeume.peek()))}>
            Keine
          </Knopf>
        </Reihe>
      </Sec>
      <Sec titel="Geschosse, Räume, Flächen">
        {gruppen.length === 0 ? <Klein>Noch kein Geschoss angelegt.</Klein> : null}
        {gruppen.map(([id, name]) => {
          const an = geschossAn(a, id);
          const eigene = alle.filter((r) => r.geschossId === id);
          return (
            <div key={id} class="mat-g">
              <label class="mat-gkopf">
                <input type="checkbox" checked={an} onChange={(e) => aendereAuswahl((x) => setzeGeschoss(x, id, e.currentTarget.checked))} />
                <span class="t">{name || "Geschoss ohne Namen"}</span>
                <span class="n">{anzahl(eigene.length, "Raum", "Räume")}</span>
              </label>
              {an ? (
                <div class="list">
                  {eigene.map((r) => (
                    <Raum key={r.raumKey} r={r} />
                  ))}
                  {eigene.length === 0 ? (
                    <div class="li sub" style="cursor:default">
                      <span class="cap">Noch keine Räume.</span>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </Sec>
      <Sec titel="Installation">
        <div class="list">
          {GEWERK_REIHENFOLGE.map((g) => (
            <label key={g} class={"li" + (gewerkAn(a, g) ? "" : " mat-aus")}>
              <input type="checkbox" checked={gewerkAn(a, g)} onChange={(e) => aendereAuswahl((x) => setzeGewerk(x, g, e.currentTarget.checked))} />
              <span class="sw" style={{ background: `var(${GEWERKE[g].farbe})` }} />
              <span class="t">{GEWERKE[g].name}</span>
            </label>
          ))}
        </div>
        <Klein style="margin-top:6px">
          {hatInstallation.value
            ? "Gezählt wird die Installation der angekreuzten Geschosse und Räume. Sind alle Räume eines Geschosses gewählt, zählt auch, was außerhalb der Räume liegt."
            : "In diesem Speicherstand ist noch keine Installation gezeichnet."}
        </Klein>
      </Sec>
    </div>
  );
}

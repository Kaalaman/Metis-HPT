import type { ComponentChildren } from "preact";
import { useEffect, useErrorBoundary, useLayoutEffect } from "preact/hooks";
import { einstellungen, geheZurStartseite, imProjekt, nutzerName, route } from "../state.ts";
import * as sync from "../sync.ts";
import { DialogHost, Karte, Klein, KontextmenueHost, Knopf, P, Reihe, Sec, ToastHost } from "../ui/index.ts";
import { ANSICHTEN } from "../views/index.ts";
import { Kopf } from "./Kopf.tsx";
import { Namenswahl } from "./Namenswahl.tsx";
import { installiereRechtsklick } from "./rechtsklick.ts";
import { Seite } from "./Seite.tsx";

/** Fängt Fehler einer Spalte ab, damit der Rest der Oberfläche bedienbar bleibt. */
function Fang(p: { children: ComponentChildren }) {
  const [fehler, zuruecksetzen] = useErrorBoundary((e) => console.error(e));
  if (fehler) {
    return (
      <Sec titel="Fehler in dieser Ansicht">
        <Klein>{String((fehler as Error)?.message ?? fehler)}</Klein>
        <Reihe style="margin-top:8px">
          <Knopf klein onClick={zuruecksetzen}>
            Erneut versuchen
          </Knopf>
        </Reihe>
      </Sec>
    );
  }
  return <>{p.children}</>;
}

/** Solange der Speicherstand noch nicht geladen ist. */
function Laedt() {
  const ohneName = nutzerName.value === "";
  return (
    <Karte pfad={["Speicherstand"]}>
      <Sec>
        <p>{ohneName ? "Wähle zuerst deinen Namen." : "Der Speicherstand wird geladen …"}</p>
        {sync.status.value === "getrennt" && !ohneName ? (
          <Klein style="margin-top:4px">Der Server ist gerade nicht erreichbar. Es wird von selbst neu verbunden.</Klein>
        ) : null}
        <Reihe style="margin-top:12px">
          <Knopf onClick={geheZurStartseite}>Zur Startseite</Knopf>
        </Reihe>
      </Sec>
    </Karte>
  );
}

/**
 * Rahmen: Kopfzeile, darunter drei Spalten (links Auswahl, Mitte Ansicht, rechts Eigenschaften).
 * Wird in <div id="app"> gerendert; dieses Element ist das Raster aus dem Stylesheet.
 */
export function App() {
  const r = route.value;
  const e = einstellungen.value;
  const ansicht = ANSICHTEN[r.ansicht];
  // Reiter (außer der Bibliothek) brauchen den geladenen Speicherstand.
  const wartet = imProjekt.value && r.ansicht !== "bibliothek" && !sync.geladen.value;

  // Rechte Maustaste auf der ganzen Oberfläche (Kopfzeile und alle drei Spalten).
  useEffect(installiereRechtsklick, []);

  useLayoutEffect(() => {
    const app = document.getElementById("app");
    if (!app) return;
    app.classList.toggle("nl", !e.linksOffen);
    app.classList.toggle("nr", !e.rechtsOffen);
    for (const [name, offen, breite] of [
      ["--lw", e.linksOffen, e.breiteLinks],
      ["--rw", e.rechtsOffen, e.breiteRechts],
    ] as const) {
      if (offen && breite > 0) app.style.setProperty(name, breite + "px");
      else app.style.removeProperty(name);
    }
  }, [e.linksOffen, e.rechtsOffen, e.breiteLinks, e.breiteRechts]);

  // Der Schlüssel sorgt dafür, dass eine Ansicht beim Wechsel (auch des Speicherstands) frisch beginnt.
  const schluessel = `${r.ansicht}|${r.saveId ?? ""}`;
  return (
    <>
      <Kopf />
      <Seite seite="l" name="Auswahl" id="left">
        <Fang key={schluessel}>
          {wartet ? (
            <Sec titel="Auswahl">
              <Klein>Wird geladen …</Klein>
            </Sec>
          ) : (
            <ansicht.Links />
          )}
        </Fang>
      </Seite>
      <main id="center">
        <Fang key={schluessel}>{wartet ? <Laedt /> : <ansicht.Mitte />}</Fang>
      </main>
      <Seite seite="r" name="Eigenschaften" id="right">
        <Fang key={schluessel}>
          {wartet ? (
            <P art="Speicherstand" titel="Wird geladen …" />
          ) : (
            <ansicht.Rechts />
          )}
        </Fang>
      </Seite>
      <ToastHost />
      <KontextmenueHost />
      <DialogHost />
      <Namenswahl />
    </>
  );
}

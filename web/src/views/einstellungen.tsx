import { signal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import * as api from "../api.ts";
import {
  einstellungen,
  geheZurStartseite,
  nutzerName,
  saeubereName,
  seitenleistenZuruecksetzen,
  setzeEinstellungen,
  setzeNutzerName,
  setzeWerte,
  setzeZeichnen,
  werte,
  zeichnen,
  type Farbschema,
  type Massbezug,
  type Schriftgroesse,
} from "../state.ts";
import {
  Auswahl,
  bestaetige,
  Eingabe,
  Hinweis,
  Klein,
  Knopf,
  Kv,
  Li,
  Liste,
  P,
  Sec,
  Segment,
  toast,
  toastFehler,
  ZahlEingabe,
  ZahlFeld,
} from "../ui/index.ts";
import { LIMITS } from "../../../shared/protocol.ts";
import { DICKEN_EINHEITEN, GRENZEN, LAENGEN_EINHEITEN, WAEHRUNGEN, type DickenEinheit, type LaengenEinheit, type Waehrung } from "../werte.ts";
import type { Ansicht } from "./typ.ts";

/** Einstellungen: alles an einer Stelle, erreichbar von der Startseite. */

const KATEGORIEN = {
  darstellung: "Darstellung",
  zeichnen: "Zeichnen",
  werte: "Einheiten und Standardwerte",
  nutzer: "Nutzer",
  daten: "Daten und Sicherung",
} as const;
type Kategorie = keyof typeof KATEGORIEN;

const kategorie = signal<Kategorie>("darstellung");
const importModus = signal<"neu" | "alle">("neu");

/** Von außen eine Kategorie öffnen, z. B. "nutzer". */
export function oeffneKategorie(k: Kategorie): void {
  kategorie.value = k;
}

function Zeile(p: { titel: string; text: string; spaeter?: boolean; children?: ComponentChildren }) {
  return (
    <div class="setrow">
      <div>
        <b>{p.titel}</b>
        {p.spaeter ? <span class="tag">kommt später</span> : null}
        <p>{p.text}</p>
      </div>
      <div>{p.children}</div>
    </div>
  );
}

function Darstellung() {
  const e = einstellungen.value;
  return (
    <>
      <Zeile titel="Schriftgröße" text="Normal ist der Standard. Klein lässt der Zeichnung mehr Platz, größer liest sich leichter.">
        <Segment<Schriftgroesse>
          label="Schriftgröße"
          optionen={[
            ["klein", "Klein"],
            ["normal", "Normal"],
            ["gross", "Groß"],
            ["sehrgross", "Sehr groß"],
          ]}
          wert={e.schrift}
          onChange={(schrift) => setzeEinstellungen({ schrift })}
        />
      </Zeile>
      <Zeile titel="Farbschema" text="Hell, dunkel oder wie am Gerät eingestellt.">
        <Segment<Farbschema>
          label="Farbschema"
          optionen={[
            ["system", "Gerät"],
            ["light", "Hell"],
            ["dark", "Dunkel"],
          ]}
          wert={e.farbschema}
          onChange={(farbschema) => setzeEinstellungen({ farbschema })}
        />
      </Zeile>
      <Zeile titel="Seitenleisten" text="Breite und eingeklappten Zustand auf den Standard zurücksetzen.">
        <Knopf
          klein
          onClick={() => {
            seitenleistenZuruecksetzen();
            toast("Seitenleisten zurückgesetzt");
          }}
        >
          Zurücksetzen
        </Knopf>
      </Zeile>
    </>
  );
}

function Zeichnen() {
  const z = zeichnen.value;
  return (
    <>
      <Zeile titel="Raster" text="Abstand der Rasterpunkte und des Rasterfangs.">
        <ZahlEingabe label="Raster" wert={z.raster_cm} groesse="laenge" min={0.1} max={1000} onCommit={(n) => n != null && setzeZeichnen({ raster_cm: n })} />
      </Zeile>
      <Zeile titel="Winkelfang" text="Schritt, auf den Winkel beim Zeichnen rasten.">
        <ZahlEingabe label="Winkelfang in Grad" wert={z.winkelfang_grad} einheit="°" min={0.1} max={90} onCommit={(n) => n != null && setzeZeichnen({ winkelfang_grad: n })} />
      </Zeile>
      <Zeile titel="Maßbezug der Wand" text="Welche Wandkante das eingegebene Maß meint. Gilt als Vorgabe für neue Wände.">
        <Auswahl<Massbezug>
          label="Maßbezug der Wand"
          optionen={[
            ["innen", "Innenmaß"],
            ["achse", "Wandachse"],
            ["aussen", "Außenmaß"],
          ]}
          wert={z.massbezug}
          onChange={(massbezug) => setzeZeichnen({ massbezug })}
        />
      </Zeile>
      <Zeile titel="Bedingungen automatisch setzen" text="Beim Zeichnen passende Bedingungen wie waagrecht oder rechtwinklig von selbst setzen.">
        <Segment<"ja" | "nein">
          label="Bedingungen automatisch setzen"
          optionen={[
            ["ja", "Ja"],
            ["nein", "Nein"],
          ]}
          wert={z.autoBedingungen ? "ja" : "nein"}
          onChange={(v) => setzeZeichnen({ autoBedingungen: v === "ja" })}
        />
      </Zeile>
      <Zeile titel="Standard für 3D" text="Startansicht der einfachen 3D-Ansicht." spaeter />
    </>
  );
}

function Werte() {
  const w = werte.value;
  const G = GRENZEN;
  return (
    <>
      <Zeile titel="Längen" text="Einheit für Maße und Eingaben in Grundriss, Räumen, Installation und hier bei den Vorgaben, auch für die beim Zeichnen getippte Länge. Gespeichert wird weiter in Zentimetern.">
        <Auswahl<LaengenEinheit>
          label="Einheit für Längen"
          optionen={(Object.keys(LAENGEN_EINHEITEN) as LaengenEinheit[]).map((k) => [k, `${LAENGEN_EINHEITEN[k].name} (${k})`] as const)}
          wert={w.laengen}
          onChange={(laengen) => setzeWerte({ laengen })}
        />
      </Zeile>
      <Zeile titel="Schichtdicken" text="Einheit für die Dicke der Schichten in Aufbauten (Bibliothek, Räume, Materialübersicht). Gespeichert wird weiter in Millimetern.">
        <Auswahl<DickenEinheit>
          label="Einheit für Schichtdicken"
          optionen={(Object.keys(DICKEN_EINHEITEN) as DickenEinheit[]).map((k) => [k, `${DICKEN_EINHEITEN[k].name} (${k})`] as const)}
          wert={w.dicken}
          onChange={(dicken) => setzeWerte({ dicken })}
        />
      </Zeile>
      <Zeile titel="Raumhöhe" text="Vorgabe für neue Geschosse, auch für das Erdgeschoss eines neuen Projekts. Bestehende Geschosse änderst du in der Geschosswahl.">
        <ZahlEingabe
          label="Raumhöhe"
          wert={w.raumhoehe_cm}
          groesse="laenge"
          min={G.raumhoehe_cm[0]}
          max={G.raumhoehe_cm[1]}
          onCommit={(n) => n != null && setzeWerte({ raumhoehe_cm: n })}
        />
      </Zeile>
      <Zeile titel="Wanddicken" text="Vorgabe für neue Wände. Im Wandwerkzeug wählst du Außen- oder Innenwand; dort lässt sich die Dicke für die nächsten Wände auch abweichend eintragen.">
        <div style="display:flex;flex-direction:column;gap:6px;min-width:220px">
          <ZahlFeld
            label="Außenwand"
            wert={w.wand_aussen_cm}
            groesse="laenge"
            min={G.wand_cm[0]}
            max={G.wand_cm[1]}
            onCommit={(n) => n != null && setzeWerte({ wand_aussen_cm: n })}
          />
          <ZahlFeld
            label="Innenwand"
            wert={w.wand_innen_cm}
            groesse="laenge"
            min={G.wand_cm[0]}
            max={G.wand_cm[1]}
            onCommit={(n) => n != null && setzeWerte({ wand_innen_cm: n })}
          />
        </div>
      </Zeile>
      <Zeile
        titel="Verschnitt"
        text="Zuschlag in der Materialübersicht für Material, das selbst keinen Verschnitt hinterlegt hat. Leer = kein Zuschlag. Mit Verlegeplan zählt bei Platten der echte Verschnitt des Plans."
      >
        <div style="display:flex;flex-direction:column;gap:6px;min-width:220px">
          <ZahlFeld
            label="Platten"
            wert={w.verschnitt_platten_prozent}
            einheit="%"
            min={G.verschnitt_prozent[0]}
            max={G.verschnitt_prozent[1]}
            nachkomma={1}
            leerErlaubt
            onCommit={(n) => setzeWerte({ verschnitt_platten_prozent: n })}
          />
          <ZahlFeld
            label="Übriges"
            wert={w.verschnitt_uebrige_prozent}
            einheit="%"
            min={G.verschnitt_prozent[0]}
            max={G.verschnitt_prozent[1]}
            nachkomma={1}
            leerErlaubt
            onCommit={(n) => setzeWerte({ verschnitt_uebrige_prozent: n })}
          />
        </div>
      </Zeile>
      <Zeile titel="Währung" text="Zeichen für Preise und Kosten in Materialübersicht und Export. Es wird nichts umgerechnet: Die Preise der Bibliothek gelten als in dieser Währung eingetragen.">
        <Auswahl<Waehrung>
          label="Währung"
          optionen={(Object.keys(WAEHRUNGEN) as Waehrung[]).map((k) => [k, `${WAEHRUNGEN[k].name} (${WAEHRUNGEN[k].zeichen})`] as const)}
          wert={w.waehrung}
          onChange={(waehrung) => setzeWerte({ waehrung })}
        />
      </Zeile>
    </>
  );
}

function Nutzer() {
  return (
    <>
      <Zeile titel="Dein Name" text="Wird angezeigt, wenn du ein Bauteil ausgewählt oder geändert hast. Kein Passwort.">
        <Eingabe
          label="Dein Name"
          value={nutzerName.value}
          maxLength={LIMITS.nameLength}
          onCommit={(t) => {
            const name = saeubereName(t);
            if (!name) {
              toast("Der Name darf nicht leer sein.");
              return false;
            }
            setzeNutzerName(name);
            toast(`Du heißt jetzt ${name}.`);
            return true;
          }}
        />
      </Zeile>
      <Zeile titel="Deine Farbe" text="Markiert deine Auswahl für die anderen. Der Server vergibt sie beim Öffnen eines Speicherstands; eine eigene Wahl ist noch nicht möglich." spaeter />
    </>
  );
}

async function bibliothekImportieren(): Promise<void> {
  const modus = importModus.value;
  try {
    if (modus === "alle") {
      const ja = await bestaetige({
        titel: "Vorhandene Einträge überschreiben?",
        text: "Materialien, Aufbauten und Verlegeregeln, die es mit gleicher Kennung schon gibt, werden durch die Fassung aus der Datei ersetzt. Das wirkt in allen Projekten.",
        ok: "Datei wählen",
      });
      if (!ja) return;
    }
    const r = await api.bibliothekAusDateiImportieren(modus);
    if (!r) return;
    toast(
      `Materialien: ${r.materialienNeu} neu, ${r.materialienErsetzt} ersetzt, ${r.materialienUebersprungen} übersprungen. ` +
        `Aufbauten: ${r.aufbautenNeu} neu, ${r.aufbautenErsetzt} ersetzt, ${r.aufbautenUebersprungen} übersprungen. ` +
        (r.verlegeregelnNeu === undefined
          ? "Verlegeregeln: in der Datei nicht enthalten, unverändert."
          : `Verlegeregeln: ${r.verlegeregelnNeu} neu, ${r.verlegeregelnErsetzt ?? 0} ersetzt, ${r.verlegeregelnUebersprungen ?? 0} übersprungen.`),
      8000,
    );
  } catch (e) {
    toastFehler(e);
  }
}

function Daten() {
  return (
    <>
      <Zeile titel="Bibliothek exportieren" text="Alle Materialien und Aufbauten als eine JSON-Datei herunterladen.">
        <Knopf klein onClick={() => api.bibliothekHerunterladen().catch(toastFehler)}>
          Exportieren
        </Knopf>
      </Zeile>
      <Zeile titel="Bibliothek importieren" text="Materialien und Aufbauten aus einer Datei einspielen. Die Bibliothek gilt für alle Projekte.">
        <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-start">
          <Auswahl<"neu" | "alle">
            label="Umgang mit vorhandenen Einträgen"
            optionen={[
              ["neu", "Nur neue Einträge anlegen"],
              ["alle", "Vorhandene überschreiben"],
            ]}
            wert={importModus.value}
            onChange={(m) => (importModus.value = m)}
          />
          <Knopf klein onClick={() => void bibliothekImportieren()}>
            Importieren
          </Knopf>
        </div>
      </Zeile>
      <Zeile titel="Projekte" text="Einzelne Projekte und Speicherstände exportierst und importierst du auf der Startseite.">
        <Knopf klein onClick={geheZurStartseite}>
          Zur Startseite
        </Knopf>
      </Zeile>
      <Zeile titel="Sicherung" text="Alle Projekte, Speicherstände und die Bibliothek als eine Datei herunterladen." spaeter />
      <Zeile titel="Wiederherstellen" text="Eine Sicherung einspielen." spaeter />
      <Zeile titel="Automatische Sicherung" text="Der Server legt regelmäßig eine Kopie der Datenbank ab." spaeter />
    </>
  );
}

const INHALT: Record<Kategorie, () => ComponentChildren> = {
  darstellung: Darstellung,
  zeichnen: Zeichnen,
  werte: Werte,
  nutzer: Nutzer,
  daten: Daten,
};

const UNTERTITEL: Record<Kategorie, string> = {
  darstellung: "",
  zeichnen: "Wird auf diesem Gerät gemerkt und gilt für den Grundriss-Editor.",
  werte: "Wird auf diesem Gerät gemerkt. Einheiten ändern nur Anzeige und Eingabe, gespeichert wird immer gleich.",
  nutzer: "",
  daten: "",
};

function Links() {
  return (
    <>
      <Sec titel="Einstellungen">
        <Liste>
          {(Object.keys(KATEGORIEN) as Kategorie[]).map((k) => (
            <Li key={k} titel={KATEGORIEN[k]} an={kategorie.value === k} onClick={() => (kategorie.value = k)} />
          ))}
        </Liste>
      </Sec>
      <Sec>
        <Knopf onClick={geheZurStartseite}>Zurück zu den Projekten</Knopf>
      </Sec>
    </>
  );
}

function Mitte() {
  const k = kategorie.value;
  const Inhalt = INHALT[k];
  return (
    <div class="card scroll" style="flex:1">
      <div class="ctx">
        <h1>{KATEGORIEN[k]}</h1>
        {UNTERTITEL[k] ? <span class="cap">{UNTERTITEL[k]}</span> : null}
      </div>
      <Inhalt />
    </div>
  );
}

function Rechts() {
  const k = kategorie.value;
  const lokal = k === "darstellung" || k === "nutzer" || k === "zeichnen" || k === "werte";
  return (
    <P
      art="Einstellungen"
      titel={KATEGORIEN[k]}
      aktionen={
        <Knopf voll onClick={geheZurStartseite}>
          Zurück zu den Projekten
        </Knopf>
      }
    >
      <Klein>Alle Einstellungen der App stehen hier an einer Stelle. In den Planungsansichten gibt es keine versteckten Optionen.</Klein>
      <Kv name="Gilt für">{lokal ? "dich, auf diesem Gerät" : "alle Nutzer"}</Kv>
      <Hinweis>Was mit „kommt später“ markiert ist, hat noch keine Wirkung und deshalb auch kein Eingabefeld.</Hinweis>
    </P>
  );
}

export const einstellungenAnsicht: Ansicht = { id: "einstellungen", titel: "Einstellungen", Links, Mitte, Rechts };

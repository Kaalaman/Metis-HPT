import { useEffect, useRef, useState } from "preact/hooks";
import {
  ANWENDUNG_NAME,
  ANWENDUNGEN,
  massText,
  massVon,
  querschnittVon,
  regelTitel,
  unsicherText,
  verbrauchText,
  VERLEGEREGEL_BEKANNTE_FELDER,
  VERLEGEREGEL_FELDER,
  verlegeregelKopie,
  verwaisteBelegVerweise,
  wertText,
  zahlVon,
  ZUBEHOER_BEKANNTE_FELDER,
  zubehoerIndexVon,
  zubehoerMaterialId,
  zusatzfelder,
  type Verlegeregel,
  type VerlegeregelBeleg,
  type VerlegeregelRecord,
  type VerlegeregelZubehoer,
} from "../../../../shared/verlegeregeln.ts";
import { regelAendern, regelAnlegen, regelEntfernen } from "../../modell/verlegeregeln.ts";
import { bestaetige, F, Hinweis, Klein, Knopf, P, Reihe, Sel, toast, ZahlFeld, type Option } from "../../ui/index.ts";
import { MaterialAuswahl } from "./auswahl.tsx";
import { materialVon, waehleMaterial } from "./daten.ts";
import {
  belegBrauchbar,
  eingabeText,
  istLeer,
  jeDickeAendern,
  jeDickeNeu,
  jeDickeZeilen,
  leseZahlOderBereich,
  mitWert,
  parseBelegFelder,
  setzeMass,
  setzeQuerschnitt,
  setzeVerbrauch,
  textOderNull,
  textVon,
  unerwarteterWert,
  verweiseAufZubehoer,
  zubehoerEntfernen,
  zubehoerTauschen,
} from "./regel-logik.ts";

/**
 * Rechte Spalte im Reiter „Verlegeregeln“: einen Regelsatz bearbeiten, duplizieren, löschen.
 * Wie bei Material und Aufbau speichert jedes Feld beim Verlassen oder mit Enter.
 * Es wird nichts vorbelegt; was das Formular nicht kennt, bleibt beim Speichern erhalten.
 */

/** Zahlfeld, das leer sein darf: leer = kein Wert (null), niemals 0. */
function Nz(p: { label: string; wert: number | null | undefined; einheit?: string; onCommit: (wert: number | null) => void }) {
  return <ZahlFeld label={p.label} wert={p.wert ?? null} einheit={p.einheit} leerErlaubt min={0} nachkomma={6} onCommit={p.onCommit} />;
}

/** Mehrzeiliges Textfeld; speichert beim Verlassen, Esc verwirft. */
function Mehrzeilig(p: { label: string; value: string; maxLength?: number; onCommit: (text: string) => void | boolean }) {
  const [text, setText] = useState(p.value);
  const tippt = useRef(false);
  useEffect(() => {
    if (!tippt.current) setText(p.value);
  }, [p.value]);
  return (
    <label class="bib-mehr-f">
      <span>{p.label}</span>
      <textarea
        class="bib-text"
        rows={Math.min(12, Math.max(2, Math.ceil(text.length / 34)))}
        value={text}
        maxLength={p.maxLength}
        onInput={(e) => {
          tippt.current = true;
          setText(e.currentTarget.value);
        }}
        onBlur={() => {
          tippt.current = false;
          if (text !== p.value && p.onCommit(text) === false) setText(p.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && tippt.current) {
            e.stopPropagation();
            tippt.current = false;
            setText(p.value);
          }
        }}
      />
    </label>
  );
}

function Titel(p: { children: string }) {
  return <h3 class="bib-abschnitt">{p.children}</h3>;
}

/**
 * Feld für eine Zahl in mm, auf Wunsch auch für einen Bereich („1 bis 5“). Steht etwas anderes
 * im Satz (Text, unerwartete Form), wird es gezeigt und bleibt, bis der Nutzer es ersetzt.
 */
function WertFeld(p: { label: string; wert: unknown; einheit?: string; bereich?: boolean; onCommit: (wert: unknown) => void }) {
  const bereich = p.bereich === true;
  return (
    <>
      <F
        label={p.label}
        value={eingabeText(p.wert)}
        einheit={p.einheit}
        zahl={!bereich}
        placeholder={bereich ? "3 oder 1 bis 5" : undefined}
        maxLength={200}
        onCommit={(t) => {
          const e = leseZahlOderBereich(t, bereich);
          if (!e.ok) {
            toast(e.grund);
            return false;
          }
          p.onCommit(e.wert);
          return true;
        }}
      />
      {unerwarteterWert(p.wert, bereich) ? (
        <Klein>
          {p.label}: Gespeichert ist {bereich ? "weder Zahl noch Bereich" : "keine einfache Zahl"}. Der Wert bleibt so, bis du ihn ersetzt; gerechnet wird damit
          nicht.
        </Klein>
      ) : null}
    </>
  );
}

function TextFeld(p: { label: string; wert: unknown; placeholder?: string; onCommit: (wert: string | null) => void }) {
  return <F label={p.label} value={textVon(p.wert)} maxLength={400} placeholder={p.placeholder} onCommit={(t) => p.onCommit(textOderNull(t))} />;
}

/** Länge und Breite eines Maßes { l_mm, b_mm }. */
function MassFelder(p: { name: string; wert: unknown; onCommit: (wert: unknown) => void }) {
  const m = massVon(p.wert);
  const fremd = !istLeer(p.wert) && m === null ? wertText(p.wert) : null;
  return (
    <>
      <Nz label={`${p.name} Länge`} wert={m?.l_mm} einheit="mm" onCommit={(w) => p.onCommit(setzeMass(p.wert, { l_mm: w }))} />
      <Nz label={`${p.name} Breite`} wert={m?.b_mm} einheit="mm" onCommit={(w) => p.onCommit(setzeMass(p.wert, { b_mm: w }))} />
      {fremd !== null ? (
        <Klein>
          {p.name}: Gespeichert ist „{fremd}“ (kein Maß aus Länge und Breite). Das bleibt so, bis du hier Länge oder Breite einträgst.
        </Klein>
      ) : null}
    </>
  );
}

const JANEIN_OPT: readonly Option[] = [
  ["", "– nicht angegeben –"],
  ["ja", "ja"],
  ["nein", "nein"],
];
const FREMD = "__unveraendert__";

function JaNein(p: { label: string; wert: unknown; onCommit: (wert: boolean | null) => void }) {
  const fremd = !istLeer(p.wert) && typeof p.wert !== "boolean";
  const optionen: Option[] = fremd ? [...JANEIN_OPT, [FREMD, `unverändert: ${wertText(p.wert) ?? ""}`]] : [...JANEIN_OPT];
  return (
    <Sel
      label={p.label}
      optionen={optionen}
      wert={fremd ? FREMD : p.wert === true ? "ja" : p.wert === false ? "nein" : ""}
      onChange={(w) => {
        if (w !== FREMD) p.onCommit(w === "ja" ? true : w === "nein" ? false : null);
      }}
    />
  );
}

/** Kleines Eingabefeld mit Knopf, das einen neuen Text an eine Liste hängt. */
function NeuerText(p: { label: string; knopf: string; onNeu: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <div class="bib-block">
      <label class="bib-mehr-f">
        <span>{p.label}</span>
        <textarea class="bib-text" rows={2} value={text} maxLength={4000} onInput={(e) => setText(e.currentTarget.value)} />
      </label>
      <Knopf
        klein
        onClick={() => {
          if (text.trim() === "") {
            toast("Bitte erst einen Text eintragen.");
            return;
          }
          p.onNeu(text.trim());
          setText("");
        }}
      >
        {p.knopf}
      </Knopf>
    </div>
  );
}

// ---------- Materialien ----------

function Materialien(p: { r: VerlegeregelRecord; aendere: (f: (alt: Verlegeregel) => Verlegeregel) => void }) {
  const [wahl, setWahl] = useState(false);
  const ids = p.r.material_ids;
  return (
    <>
      {ids.map((id) => {
        const m = materialVon(id);
        return (
          <div key={id} class={"bib-block" + (m ? "" : " bib-unbekannt")}>
            {m ? (
              <button type="button" class="bib-link bib-schichtname" title="Material anzeigen" onClick={() => waehleMaterial(m.id)}>
                {m.name || "Ohne Namen"}
              </button>
            ) : (
              <span class="bib-schichtname">
                Unbekanntes Material <code class="bib-feld">{id}</code>
              </span>
            )}
            <Knopf
              klein
              label={`Zuordnung zu ${m?.name ?? id} entfernen`}
              onClick={() => p.aendere((alt) => ({ ...alt, material_ids: alt.material_ids.filter((x) => x !== id) }))}
            >
              Zuordnung entfernen
            </Knopf>
          </div>
        );
      })}
      {ids.length === 0 ? <Klein>Keinem Material zugeordnet – der Regelsatz gilt dann für kein Material.</Klein> : null}
      {wahl ? (
        <div class="bib-block">
          <span class="cap">Material wählen, für das dieser Regelsatz gilt</span>
          <MaterialAuswahl
            autoFocus
            maxTreffer={12}
            filter={(m) => !ids.includes(m.id)}
            onWahl={(m) => {
              p.aendere((alt) => (alt.material_ids.includes(m.id) ? alt : { ...alt, material_ids: [...alt.material_ids, m.id] }));
              setWahl(false);
            }}
          />
          <Knopf klein onClick={() => setWahl(false)}>
            Abbrechen
          </Knopf>
        </div>
      ) : (
        <Knopf voll onClick={() => setWahl(true)}>
          Material zuordnen
        </Knopf>
      )}
    </>
  );
}

// ---------- Deckmaß je Dicke ----------

function JeDicke(p: { wert: unknown; setze: (wert: unknown) => void }) {
  const zeilen = jeDickeZeilen(p.wert);
  /** Nach dem Hinzufügen das Eingabefeld neu aufbauen, damit es wieder leer ist. */
  const [runde, setRunde] = useState(0);
  if (zeilen === null) {
    return (
      <Klein>
        Gespeichert ist „{wertText(p.wert) ?? ""}“ – keine Zuordnung Dicke → Maß. Der Wert bleibt unverändert erhalten und wird hier nicht bearbeitet.
      </Klein>
    );
  }
  const anwenden = (e: ReturnType<typeof jeDickeAendern>): boolean => {
    if (!e.ok) {
      toast(e.grund);
      return false;
    }
    p.setze(e.wert);
    return true;
  };
  return (
    <>
      {zeilen.map((zeile) => {
        const m = massVon(zeile.wert);
        const fremd = !istLeer(zeile.wert) && m === null ? massText(zeile.wert) : null;
        return (
          <div key={zeile.schluessel} class="bib-block">
            <ZahlFeld
              label="Dicke"
              wert={zeile.dicke_mm}
              einheit="mm"
              min={0.0001}
              nachkomma={4}
              onCommit={(d) => {
                if (d != null) anwenden(jeDickeAendern(p.wert, zeile.schluessel, { dicke_mm: d }));
              }}
            />
            <Nz label="Deckmaß Länge" wert={m?.l_mm} einheit="mm" onCommit={(w) => anwenden(jeDickeAendern(p.wert, zeile.schluessel, { wert: setzeMass(zeile.wert, { l_mm: w }) ?? { l_mm: null, b_mm: null } }))} />
            <Nz label="Deckmaß Breite" wert={m?.b_mm} einheit="mm" onCommit={(w) => anwenden(jeDickeAendern(p.wert, zeile.schluessel, { wert: setzeMass(zeile.wert, { b_mm: w }) ?? { l_mm: null, b_mm: null } }))} />
            {fremd !== null ? <Klein>Gespeichert ist „{fremd}“; das bleibt, bis du Länge oder Breite einträgst.</Klein> : null}
            <Knopf klein label={`Deckmaß für Dicke ${eingabeText(zeile.dicke_mm)} mm entfernen`} onClick={() => anwenden(jeDickeAendern(p.wert, zeile.schluessel, { entfernen: true }))}>
              Entfernen
            </Knopf>
          </div>
        );
      })}
      {zeilen.length === 0 ? <Klein>Kein Deckmaß je Dicke angegeben.</Klein> : null}
      <ZahlFeld
        key={runde}
        label="Weitere Dicke"
        wert={null}
        einheit="mm"
        leerErlaubt
        min={0.0001}
        nachkomma={4}
        onCommit={(d) => {
          if (d != null && anwenden(jeDickeNeu(p.wert, d))) setRunde(runde + 1);
        }}
      />
      <Klein>Dicke eintragen und Enter drücken: Es entsteht eine Zeile, deren Maße noch leer sind. Das Deckmaß je Dicke geht dem allgemeinen Deckmaß vor.</Klein>
    </>
  );
}

// ---------- Zubehör ----------

function achsabstandName(art: unknown): string {
  return typeof art === "string" && /schraub|klammer|nagel|nägel|befestig|dübel|duebel/i.test(art) ? "Befestigungsabstand" : "Achsabstand";
}

function ZubehoerBlock(p: {
  z: VerlegeregelZubehoer;
  i: number;
  n: number;
  setze: (f: (alt: VerlegeregelZubehoer) => VerlegeregelZubehoer) => void;
  tausche: (j: number) => void;
  entferne: () => void;
}) {
  const { z, i } = p;
  const [wahl, setWahl] = useState(false);
  const feld = (name: string, wert: unknown) => p.setze((alt) => mitWert(alt, name, wert));
  const q = querschnittVon(z.querschnitt_mm);
  const verbrauch = typeof z.verbrauch === "object" && z.verbrauch !== null && !Array.isArray(z.verbrauch) ? (z.verbrauch as Record<string, unknown>) : null;
  const verbrauchFremd = !istLeer(z.verbrauch) && (verbrauch === null || (!istLeer(verbrauch["wert"]) && zahlVon(verbrauch["wert"]) === null));
  const zugeordnet = zubehoerMaterialId(z);
  const m = materialVon(zugeordnet);
  const weitere = Object.keys(z).filter((k) => !ZUBEHOER_BEKANNTE_FELDER.includes(k) && wertText(z[k]) !== null);
  const titel = wertText(z.name) ?? `Zubehör ${i + 1}`;
  return (
    <div class="bib-block">
      <div class="bib-schichtkopf">
        <span class="cap">{i + 1}</span>
        <b class="bib-schichtname">{wertText(z.name) ?? "Zubehör ohne Namen"}</b>
        <code class="bib-feld" title="So heißt dieses Zubehör in den Belegen (Feld „Belegt“)">
          zubehoer[{i}]
        </code>
      </div>
      <TextFeld label="Name" wert={z.name} onCommit={(t) => feld("name", t)} />
      <TextFeld label="Art" wert={z.art} placeholder="z. B. leiste, kleber, schraube" onCommit={(t) => feld("art", t)} />

      <span class="cap">Material der Bibliothek</span>
      {m ? (
        <button type="button" class="bib-link bib-schichtname" title="Material anzeigen" onClick={() => waehleMaterial(m.id)}>
          {m.name || "Ohne Namen"}
        </button>
      ) : !istLeer(z.material_id) ? (
        <span class="bib-schichtname">
          Unbekanntes Material <code class="bib-feld">{wertText(z.material_id)}</code>
        </span>
      ) : (
        <Klein>Nicht zugeordnet – das Zubehör zählt dann nicht in Mengen und Kosten.</Klein>
      )}
      {wahl ? (
        <>
          <MaterialAuswahl
            autoFocus
            maxTreffer={12}
            gewaehlt={zugeordnet}
            label="Material für dieses Zubehör suchen"
            onWahl={(x) => {
              feld("material_id", x.id);
              setWahl(false);
            }}
          />
          <Knopf klein onClick={() => setWahl(false)}>
            Abbrechen
          </Knopf>
        </>
      ) : (
        <Reihe>
          <Knopf klein onClick={() => setWahl(true)}>
            {istLeer(z.material_id) ? "Material zuordnen" : "Anderes Material"}
          </Knopf>
          {!istLeer(z.material_id) ? (
            <Knopf klein label={`Materialzuordnung von ${titel} entfernen`} onClick={() => feld("material_id", null)}>
              Zuordnung entfernen
            </Knopf>
          ) : null}
        </Reihe>
      )}

      <Nz label="Querschnitt B" wert={q?.b} einheit="mm" onCommit={(w) => feld("querschnitt_mm", setzeQuerschnitt(z.querschnitt_mm, { b: w }))} />
      <Nz label="Querschnitt H" wert={q?.h} einheit="mm" onCommit={(w) => feld("querschnitt_mm", setzeQuerschnitt(z.querschnitt_mm, { h: w }))} />
      <WertFeld label="Länge" wert={z.laenge_mm} einheit="mm" onCommit={(w) => feld("laenge_mm", w)} />
      <WertFeld label={achsabstandName(z.art)} wert={z.achsabstand_mm} einheit="mm" onCommit={(w) => feld("achsabstand_mm", w)} />
      <WertFeld label="Abstand zur Wand" wert={z.abstand_wand_mm} einheit="mm" bereich onCommit={(w) => feld("abstand_wand_mm", w)} />
      <Nz label="Verbrauch" wert={zahlVon(verbrauch?.["wert"])} onCommit={(w) => feld("verbrauch", setzeVerbrauch(z.verbrauch, { wert: w }))} />
      <F
        label="Verbrauch Einheit"
        value={textVon(verbrauch?.["einheit"])}
        maxLength={40}
        placeholder="z. B. Stück/m²"
        onCommit={(t) => feld("verbrauch", setzeVerbrauch(z.verbrauch, { einheit: textOderNull(t) }))}
      />
      {verbrauchFremd ? <Klein>Verbrauch: Gespeichert ist „{verbrauchText(z.verbrauch) ?? ""}“; das bleibt, bis du Wert oder Einheit einträgst.</Klein> : null}
      <WertFeld label="Für Plattendicke" wert={z.fuer_dicke_mm} einheit="mm" onCommit={(w) => feld("fuer_dicke_mm", w)} />
      <WertFeld label="Stoßfuge" wert={z.stossfuge_mm} einheit="mm" bereich onCommit={(w) => feld("stossfuge_mm", w)} />
      <WertFeld label="Mindestlänge" wert={z.mindestlaenge_mm} einheit="mm" onCommit={(w) => feld("mindestlaenge_mm", w)} />
      <WertFeld label="Mindestversatz" wert={z.mindestversatz_mm} einheit="mm" onCommit={(w) => feld("mindestversatz_mm", w)} />
      <Mehrzeilig label="Hinweis" value={textVon(z.hinweis)} maxLength={4000} onCommit={(t) => feld("hinweis", textOderNull(t))} />
      {weitere.length > 0 ? (
        <Klein>
          Weitere Felder bleiben unverändert erhalten:{" "}
          {weitere.map((k, j) => (
            <>
              {j > 0 ? ", " : ""}
              <code class="bib-feld">{k}</code>
            </>
          ))}
        </Klein>
      ) : null}
      <Reihe>
        <Knopf klein disabled={i === 0} label={`${titel} nach oben`} onClick={() => p.tausche(i - 1)}>
          ↑
        </Knopf>
        <Knopf klein disabled={i === p.n - 1} label={`${titel} nach unten`} onClick={() => p.tausche(i + 1)}>
          ↓
        </Knopf>
        <Knopf klein label={`${titel} entfernen`} onClick={p.entferne}>
          Entfernen
        </Knopf>
      </Reihe>
    </div>
  );
}

// ---------- Belege ----------

function BelegNeu(p: { onNeu: (b: VerlegeregelBeleg) => void }) {
  const [titel, setTitel] = useState("");
  const [url, setUrl] = useState("");
  const [felder, setFelder] = useState("");
  const [zitat, setZitat] = useState("");
  const hinzu = () => {
    if (titel.trim() === "" && url.trim() === "") {
      toast("Ein Beleg braucht einen Titel oder eine Adresse.");
      return;
    }
    const b: VerlegeregelBeleg = { felder: parseBelegFelder(felder) };
    if (url.trim() !== "") b.url = url.trim();
    if (titel.trim() !== "") b.titel = titel.trim();
    if (zitat.trim() !== "") b.zitat = zitat.trim();
    p.onNeu(b);
    setTitel("");
    setUrl("");
    setFelder("");
    setZitat("");
  };
  const feld = (label: string, wert: string, setze: (t: string) => void, placeholder: string) => (
    <label class="f">
      <span>{label}</span>
      <span class="in">
        <input value={wert} placeholder={placeholder} autocomplete="off" maxLength={2000} onInput={(e) => setze(e.currentTarget.value)} />
      </span>
    </label>
  );
  return (
    <div class="bib-block">
      <span class="cap">Neuer Beleg</span>
      {feld("Titel", titel, setTitel, "z. B. Verlegeanleitung")}
      {feld("Adresse", url, setUrl, "https://…")}
      {feld("Belegt", felder, setFelder, "mindestversatz_mm, zubehoer[0].verbrauch")}
      <label class="bib-mehr-f">
        <span>Zitat</span>
        <textarea class="bib-text" rows={2} value={zitat} maxLength={4000} onInput={(e) => setZitat(e.currentTarget.value)} />
      </label>
      <Knopf klein onClick={hinzu}>
        Beleg hinzufügen
      </Knopf>
    </div>
  );
}

function verweisText(v: { beleg: number; feld: string }): string {
  return `„${v.feld}“ in Beleg ${v.beleg + 1}`;
}

// ---------- Formular ----------

export function RegelFormular(p: { r: VerlegeregelRecord; onWahl: (id: string | null) => void }) {
  const r = p.r;
  const aendere = (f: (alt: Verlegeregel) => Verlegeregel) => void regelAendern(r.id, f);
  const setze = (feld: string, wert: unknown) => aendere((alt) => mitWert(alt, feld, wert));
  const zubehoer = (i: number, f: (alt: VerlegeregelZubehoer) => VerlegeregelZubehoer) =>
    aendere((alt) => ({ ...alt, zubehoer: alt.zubehoer.map((x, j) => (j === i ? f(x) : x)) }));
  const belege = (f: (alt: VerlegeregelBeleg[]) => VerlegeregelBeleg[]) => aendere((alt) => ({ ...alt, belege: f(alt.belege) }));
  const beleg = (i: number, teil: Partial<VerlegeregelBeleg>): boolean => {
    const neu: VerlegeregelBeleg = { ...r.belege[i]!, ...teil };
    if (!belegBrauchbar(neu)) {
      toast("Ein Beleg braucht einen Titel oder eine Adresse. Zum Löschen „Entfernen“ wählen.");
      return false;
    }
    belege((alt) => alt.map((b, j) => (j === i ? { ...b, ...teil } : b)));
    return true;
  };

  const duplizieren = async () => {
    const kopie = await regelAnlegen(verlegeregelKopie(r));
    if (!kopie) return;
    p.onWahl(kopie.id);
    toast("Regelsatz dupliziert");
  };
  const loeschen = async () => {
    const ja = await bestaetige({
      titel: `Regelsatz „${regelTitel(r)}“ löschen?`,
      text:
        "Die Verlegeregeln gelten für alle Projekte. Verlegepläne, die diesen Regelsatz verwenden, rechnen danach ohne ihn. " +
        (r.herkunft === "seed" ? "Ein gelöschter Regelsatz der Stammdaten kommt nicht von selbst wieder. " : "") +
        "Das Löschen lässt sich nicht rückgängig machen. Tipp: vorher die Bibliothek exportieren.",
      ok: "Löschen",
    });
    if (!ja) return;
    if (!(await regelEntfernen(r.id))) return;
    p.onWahl(null);
    toast("Regelsatz gelöscht");
  };
  const zubehoerWeg = async (i: number) => {
    const verweise = verweiseAufZubehoer(r, i);
    if (verweise.length > 0) {
      const ja = await bestaetige({
        titel: `Zubehör „${wertText(r.zubehoer[i]?.name) ?? i + 1}“ entfernen?`,
        text: `Belege verweisen auf dieses Zubehör: ${verweise.map(verweisText).join(", ")}. Diese Verweise werden mit entfernt; die Belege selbst bleiben.`,
        ok: "Entfernen",
      });
      if (!ja) return;
    }
    aendere((alt) => zubehoerEntfernen(alt, i).regel);
    if (verweise.length > 0) toast(`Zubehör entfernt, ${verweise.length === 1 ? "ein Verweis" : `${verweise.length} Verweise`} aus den Belegen genommen.`);
  };

  const anwendungOpt: Option[] = [["", "– nicht angegeben –"], ...ANWENDUNGEN.map((a) => [a, ANWENDUNG_NAME[a]] as const)];
  if (r.anwendung !== null && !(ANWENDUNGEN as readonly string[]).includes(r.anwendung)) anwendungOpt.push([r.anwendung, r.anwendung]);
  const verwaist = verwaisteBelegVerweise(r);
  const zusatz = zusatzfelder(r);
  const unsicher = unsicherText(r);
  const n = r.zubehoer.length;

  return (
    <P
      art="Verlegeregel"
      titel={regelTitel(r)}
      aktionen={
        <>
          <Knopf voll onClick={() => void duplizieren()}>
            Duplizieren
          </Knopf>
          <Knopf voll onClick={() => void loeschen()}>
            Löschen
          </Knopf>
        </>
      }
    >
      <Hinweis>
        Änderungen wirken in allen Projekten. Leere Felder bleiben leer – es wird nichts angenommen.
        {r.herkunft === "seed" ? " Ein von Hand geänderter Regelsatz der Stammdaten wird von späteren Stammdaten nicht mehr überschrieben." : ""}
      </Hinweis>
      <F label="Hersteller" value={r.hersteller ?? ""} maxLength={200} onCommit={(t) => aendere((alt) => ({ ...alt, hersteller: textOderNull(t) }))} />
      <F label="Produkt" value={r.produkt ?? ""} maxLength={200} onCommit={(t) => aendere((alt) => ({ ...alt, produkt: textOderNull(t) }))} />
      <Sel label="Anwendung" optionen={anwendungOpt} wert={r.anwendung ?? ""} onChange={(a) => aendere((alt) => ({ ...alt, anwendung: a === "" ? null : a }))} />

      <Titel>Materialien</Titel>
      <Materialien r={r} aendere={aendere} />

      <Titel>Werte</Titel>
      {VERLEGEREGEL_FELDER.map((f) =>
        f.art === "mass" ? (
          <MassFelder key={f.feld} name={f.feld === "deckmass" ? "Deckmaß" : "Außenmaß"} wert={r[f.feld]} onCommit={(w) => setze(f.feld, w)} />
        ) : f.art === "janein" ? (
          <JaNein key={f.feld} label={f.name} wert={r[f.feld]} onCommit={(w) => setze(f.feld, w)} />
        ) : f.einheit === "mm" ? (
          <WertFeld key={f.feld} label={f.name} wert={r[f.feld]} einheit="mm" bereich={f.feld === "fugenbreite_mm" || f.feld === "randabstand_mm"} onCommit={(w) => setze(f.feld, w)} />
        ) : (
          <TextFeld key={f.feld} label={f.name} wert={r[f.feld]} onCommit={(t) => setze(f.feld, t)} />
        ),
      )}
      <Klein>Randabstand, Fugenbreite, Stoßfuge und Abstand zur Wand nehmen eine Zahl oder einen Bereich („1 bis 5“, „ab 1“, „bis 5“). Alle Maße in mm.</Klein>

      <Titel>Deckmaß je Dicke</Titel>
      <JeDicke wert={r.deckmass_je_dicke_mm} setze={(w) => setze("deckmass_je_dicke_mm", w)} />

      <Titel>Zubehör</Titel>
      {r.zubehoer.map((z, i) => (
        <ZubehoerBlock
          key={i}
          z={z}
          i={i}
          n={n}
          setze={(f) => zubehoer(i, f)}
          tausche={(j) => aendere((alt) => zubehoerTauschen(alt, i, j).regel)}
          entferne={() => void zubehoerWeg(i)}
        />
      ))}
      {n === 0 ? <Klein>Kein Zubehör angegeben.</Klein> : null}
      <Knopf voll onClick={() => aendere((alt) => ({ ...alt, zubehoer: [...alt.zubehoer, {}] }))}>
        Zubehör hinzufügen
      </Knopf>
      <Klein>Neues Zubehör kommt ans Ende und ist leer. Beim Umordnen und Entfernen werden die Verweise der Belege (zubehoer[Nummer]) mitgeführt.</Klein>

      <Titel>Hinweise</Titel>
      {r.hinweise.map((h, i) => (
        <div key={i} class="bib-block">
          <Mehrzeilig
            label={`Hinweis ${i + 1}`}
            value={h}
            maxLength={4000}
            onCommit={(t) => {
              if (t.trim() === "") {
                toast("Ein Hinweis darf nicht leer sein. Zum Löschen „Entfernen“ wählen.");
                return false;
              }
              aendere((alt) => ({ ...alt, hinweise: alt.hinweise.map((x, j) => (j === i ? t.trim() : x)) }));
              return true;
            }}
          />
          <Knopf klein label={`Hinweis ${i + 1} entfernen`} onClick={() => aendere((alt) => ({ ...alt, hinweise: alt.hinweise.filter((_, j) => j !== i) }))}>
            Entfernen
          </Knopf>
        </div>
      ))}
      <NeuerText label="Neuer Hinweis" knopf="Hinweis hinzufügen" onNeu={(t) => aendere((alt) => ({ ...alt, hinweise: [...alt.hinweise, t] }))} />

      <Titel>Unsicherheit</Titel>
      <Mehrzeilig
        label="Was an den Angaben unsicher ist (leer = nicht als unsicher gekennzeichnet)"
        value={typeof r.unsicher === "string" ? r.unsicher : ""}
        maxLength={4000}
        onCommit={(t) => setze("unsicher", textOderNull(t))}
      />
      {unsicher !== null && typeof r.unsicher !== "string" ? (
        <>
          <Klein>Gespeichert ist: {unsicher}</Klein>
          <Knopf klein onClick={() => setze("unsicher", null)}>
            Kennzeichnung entfernen
          </Knopf>
        </>
      ) : null}

      <Titel>Belege</Titel>
      {verwaist.length > 0 ? (
        <p class="note bib-rechenwert" role="note">
          <span>
            <b>Verwaiste Verweise:</b> {verwaist.map(verweisText).join(", ")} {verwaist.length === 1 ? "nennt" : "nennen"} ein Zubehör, das es in diesem
            Regelsatz nicht gibt (vorhanden: {n === 0 ? "keines" : `zubehoer[0] bis zubehoer[${n - 1}]`}). Bitte im Feld „Belegt“ berichtigen.
          </span>
        </p>
      ) : null}
      {r.belege.map((b, i) => {
        const hier = verwaist.filter((v) => v.beleg === i);
        const zub = b.felder
          .map(zubehoerIndexVon)
          .filter((x): x is number => x !== null && x < n)
          .filter((x, j, alle) => alle.indexOf(x) === j);
        return (
          <div key={i} class={"bib-block" + (hier.length > 0 ? " bib-unbekannt" : "")}>
            <span class="cap">Beleg {i + 1}</span>
            <F label="Titel" value={textVon(b.titel)} maxLength={400} onCommit={(t) => beleg(i, { titel: textOderNull(t) })} />
            <F label="Adresse" value={textVon(b.url)} maxLength={2000} placeholder="https://…" onCommit={(t) => beleg(i, { url: textOderNull(t) })} />
            <F label="Belegt" value={b.felder.join(", ")} maxLength={2000} onCommit={(t) => beleg(i, { felder: parseBelegFelder(t) })} />
            {b.felder.length === 0 ? <Klein>Ohne Angabe, welche Werte er belegt – die Werte gelten dann als „ohne Beleg“.</Klein> : null}
            {zub.length > 0 ? <Klein>Zubehör: {zub.map((x) => `zubehoer[${x}] = ${wertText(r.zubehoer[x]?.name) ?? "ohne Namen"}`).join("; ")}</Klein> : null}
            {hier.length > 0 ? <Klein>Verwaist: {hier.map((v) => v.feld).join(", ")} – dieses Zubehör gibt es nicht.</Klein> : null}
            <Mehrzeilig label="Zitat" value={textVon(b.zitat)} maxLength={4000} onCommit={(t) => beleg(i, { zitat: textOderNull(t) })} />
            <Knopf klein label={`Beleg ${i + 1} entfernen`} onClick={() => belege((alt) => alt.filter((_, j) => j !== i))}>
              Entfernen
            </Knopf>
          </div>
        );
      })}
      {r.belege.length === 0 ? <Klein>Kein Beleg hinterlegt – alle Werte dieses Regelsatzes werden als „ohne Beleg“ angezeigt.</Klein> : null}
      <BelegNeu onNeu={(b) => belege((alt) => [...alt, b])} />
      <Klein>
        „Belegt“ nennt die Feldnamen, die der Beleg stützt, getrennt durch Komma – z. B. {VERLEGEREGEL_BEKANNTE_FELDER.filter((f) => f !== "id" && f !== "belege" && f !== "unsicher" && f !== "zubehoer").join(", ")}
        . Zubehör heißt zubehoer[Nummer], auch mit Feld: zubehoer[0].achsabstand_mm. Die Nummer zählt ab 0 und steht an jedem Zubehör.
      </Klein>

      {zusatz.length > 0 ? (
        <>
          <Titel>Weitere Felder</Titel>
          <Klein>
            Diese Felder kennt das Formular nicht. Sie stehen in der Mitte und bleiben beim Speichern unverändert erhalten:{" "}
            {zusatz.map((x, j) => (
              <>
                {j > 0 ? ", " : ""}
                <code class="bib-feld">{x.feld}</code>
              </>
            ))}
          </Klein>
        </>
      ) : null}
    </P>
  );
}

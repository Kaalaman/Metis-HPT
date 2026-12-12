import { EinrichtungRechts } from "./einrichtung.tsx";
import { BibFotoLeiste } from "../../ui/bib-fotoleiste.tsx";
import { waehrung } from "../../state.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import { UEBERGANG_KENNZEICHNUNG, UEBERGANGSWIDERSTAENDE, vorgabeWaermestrom, WAERMESTROM_NAME } from "../../../../shared/bauphysik/index.ts";
import {
  FLAECHENARTEN,
  LEITUNG_QUERSCHNITT_NAME,
  LEITUNG_QUERSCHNITTE,
  leitungsAussenmass,
  leitungsmassText,
  VERLEGEARTEN,
  VERLEGEART_NAME,
  WAERMESTROMRICHTUNGEN,
  type Aufbau,
  type AufbauRecord,
  type Flaechenart,
  type Leitungsmass,
  type Material,
  type MaterialFormat,
  type MaterialQuelle,
  type MaterialRecord,
  type MaterialVerarbeitung,
  type Schicht,
  type SchichtZweitmaterial,
  type Verlegeart,
  type Waermestromrichtung,
} from "../../../../shared/library.ts";
import { F, Hinweis, Klein, Knopf, P, Reihe, Segment, Sel, toast, ZahlEingabe, ZahlFeld, type Option } from "../../ui/index.ts";
import { AmDatensatz } from "./anwesend.tsx";
import { MaterialAuswahl } from "./auswahl.tsx";
import {
  aufbauAendern,
  aufbauDuplizieren,
  aufbauLoeschen,
  aufbauVon,
  bibliothekStand,
  gewaehlterAufbau,
  gewaehltesMaterial,
  materialAendern,
  materialDuplizieren,
  materialLoeschen,
  materialVon,
  reiter,
  waehleMaterial,
} from "./daten.ts";
import {
  aenderbareZusatzfelder,
  allesLeer,
  BEREICHE,
  feldName,
  FLAECHENART_NAME,
  fmtDicken,
  fmtSpanne,
  fmtWert,
  formatNamen,
  hauptwert,
  istVerlegeart,
  parseDicken,
  parseFelder,
  schichtRichtung,
  type BereichsFeld,
} from "./logik.ts";
import { RegelRechts } from "./verlegung.tsx";
import { dickeKurz, dickenEinheit } from "../../ui/einheit.ts";

/** Rechte Spalte der Bibliothek: Eigenschaften ändern. Jedes Feld speichert beim Verlassen oder mit Enter. */

/** Zahlfeld, das leer sein darf: leer = kein Wert (null), niemals 0. */
function Nz(p: { label: string; wert: number | null | undefined; einheit?: string; onCommit: (wert: number | null) => void }) {
  return <ZahlFeld label={p.label} wert={p.wert ?? null} einheit={p.einheit} leerErlaubt min={0} nachkomma={6} onCommit={p.onCommit} />;
}

/** Mehrzeiliges Textfeld; speichert beim Verlassen, Esc verwirft. */
function Mehrzeilig(p: { label: string; value: string; maxLength?: number; onCommit: (text: string) => void }) {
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
        rows={Math.min(12, Math.max(3, Math.ceil(text.length / 34)))}
        value={text}
        maxLength={p.maxLength}
        onInput={(e) => {
          tippt.current = true;
          setText(e.currentTarget.value);
        }}
        onBlur={() => {
          tippt.current = false;
          if (text !== p.value) p.onCommit(text);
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

const textOderNull = (t: string): string | null => (t.trim() === "" ? null : t.trim());

const VERLEGE_OPT: readonly Option[] = [["", "– nicht festgelegt –"], ...VERLEGEARTEN.map((v) => [v, VERLEGEART_NAME[v]] as const)];
const VERBAND_OPT: readonly Option[] = [
  ["", "– kein Vorschlag –"],
  ["kreuz", "Kreuzfuge"],
  ["halb", "Halbverband"],
  ["drittel", "Drittelverband"],
];

/** Welche Verarbeitungsvorgaben es je Verlegeart gibt. */
function vorgabenFelder(v: Verlegeart | null): (keyof MaterialVerarbeitung)[] {
  switch (v) {
    case "platten":
      return ["verband", "fuge_mm", "verschnitt_prozent"];
    case "stein":
      return ["fuge_mm", "verschnitt_prozent"];
    case "lattung":
      return ["achsabstand_mm", "querschnitt_b_mm", "querschnitt_h_mm", "verschnitt_prozent"];
    case "profil":
      return ["achsabstand_mm", "verschnitt_prozent"];
    case "schuettung":
      return ["verdichtung_prozent"];
    default:
      return ["verschnitt_prozent"];
  }
}

const QUERSCHNITT_OPT: readonly Option[] = [["", "– kein Leitungsmaß –"], ...LEITUNG_QUERSCHNITTE.map((q) => [q, LEITUNG_QUERSCHNITT_NAME[q]] as const)];

/** Leitungsmaß eines Rohrs, Kabels oder Kanals: Querschnitt und Maße, daraus das Außenmaß mit Dämmung. */
function LeitungsmassFelder(p: { m: MaterialRecord; setze: (lm: Leitungsmass | null) => void }) {
  const lm = p.m.leitungsmass ?? null;
  const teil = (t: Partial<Leitungsmass>) => lm && p.setze({ ...lm, ...t });
  const aussen = leitungsAussenmass(p.m);
  return (
    <>
      <Titel>Leitungsmaß</Titel>
      <Sel
        label="Querschnitt"
        optionen={QUERSCHNITT_OPT}
        wert={lm?.querschnitt ?? ""}
        onChange={(w) => {
          if (w === "") return p.setze(null);
          const querschnitt = w as Leitungsmass["querschnitt"];
          p.setze({ ...(lm ?? {}), querschnitt });
        }}
      />
      {lm?.querschnitt === "rund" ? <Nz label="Außendurchmesser" wert={lm.d_aussen_mm} einheit="mm" onCommit={(w) => teil({ d_aussen_mm: w })} /> : null}
      {lm && lm.querschnitt !== "rund" ? (
        <>
          <Nz label="Breite" wert={lm.b_mm} einheit="mm" onCommit={(w) => teil({ b_mm: w })} />
          <Nz label="Höhe" wert={lm.h_mm} einheit="mm" onCommit={(w) => teil({ h_mm: w })} />
        </>
      ) : null}
      {lm ? <Nz label="Dämmung ringsum" wert={lm.daemmung_mm} einheit="mm" onCommit={(w) => teil({ daemmung_mm: w })} /> : null}
      <Klein>
        {aussen
          ? `Außenmaß: ${leitungsmassText(aussen)}. Damit zeichnet die Installation Leitungen mit diesem Material in echter Größe.`
          : "Mit Querschnitt und Maßen zeichnet die Installation Leitungen mit diesem Material in echter Größe. Es wird kein Maß angenommen."}
      </Klein>
    </>
  );
}

const VORGABE_NAME: Record<Exclude<keyof MaterialVerarbeitung, "verband">, [string, string]> = {
  fuge_mm: ["Fugenbreite", "mm"],
  achsabstand_mm: ["Achsabstand", "mm"],
  querschnitt_b_mm: ["Querschnitt Breite", "mm"],
  querschnitt_h_mm: ["Querschnitt Höhe", "mm"],
  verdichtung_prozent: ["Verdichtung", "%"],
  verschnitt_prozent: ["Verschnitt", "%"],
};

/** Punkt 5: Liegt nur ein Bereich vor, legt der Nutzer den Rechenwert selbst fest. Kein Vorschlag, kein Mittelwert. */
function RechenwertWahl(p: { m: MaterialRecord; feld: BereichsFeld; name: string; einheit: string; setze: (wert: number) => void }) {
  const h = hauptwert(p.m, p.feld);
  if (h.min == null && h.max == null) return null;
  if (!h.nurBereich) {
    return (
      <Klein>
        {p.name}: Bereich laut Stammdaten {fmtSpanne(h.min, h.max)} {p.einheit}; Rechenwert von dir festgelegt.
      </Klein>
    );
  }
  return (
    <div class="note bib-rechenwert">
      <span>
        <b>{p.name}:</b> Es liegt nur ein Bereich vor ({fmtSpanne(h.min, h.max)} {p.einheit}). Für Berechnungen legst du oben selbst einen Wert fest –
        solange das Feld leer ist, wird diese Schicht nicht mitgerechnet.
      </span>
      <Reihe>
        {h.min != null ? (
          <Knopf klein onClick={() => p.setze(h.min!)} title={`${fmtWert(h.min)} ${p.einheit} als Rechenwert eintragen`}>
            Unteren Wert übernehmen
          </Knopf>
        ) : null}
        {h.max != null && h.max !== h.min ? (
          <Knopf klein onClick={() => p.setze(h.max!)} title={`${fmtWert(h.max)} ${p.einheit} als Rechenwert eintragen`}>
            Oberen Wert übernehmen
          </Knopf>
        ) : null}
      </Reihe>
    </div>
  );
}

function QuelleNeu(p: { onNeu: (q: MaterialQuelle) => void }) {
  const [titel, setTitel] = useState("");
  const [url, setUrl] = useState("");
  const [felder, setFelder] = useState("");
  const hinzu = () => {
    if (titel.trim() === "" && url.trim() === "") {
      toast("Eine Quelle braucht einen Titel oder eine Adresse.");
      return;
    }
    p.onNeu({ titel: titel.trim(), url: url.trim(), felder: parseFelder(felder) });
    setTitel("");
    setUrl("");
    setFelder("");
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
      <span class="cap">Neue Quelle</span>
      {feld("Titel", titel, setTitel, "z. B. Datenblatt")}
      {feld("Adresse", url, setUrl, "https://…")}
      {feld("Belegt", felder, setFelder, "lambda_w_mk, mu_min")}
      <Knopf klein onClick={hinzu}>
        Quelle hinzufügen
      </Knopf>
    </div>
  );
}

function MaterialRechts(p: { m: MaterialRecord }) {
  const m = p.m;
  const aendere = (f: (alt: Material) => Material) => void materialAendern(m.id, f);
  const setze = (teil: Partial<Material>) => aendere((alt) => ({ ...alt, ...teil }));

  const format = (teil: Partial<MaterialFormat>) =>
    aendere((alt) => {
      const f: MaterialFormat = { l_mm: null, b_mm: null, dicken_mm: [], ...(alt.format ?? {}), ...teil };
      return { ...alt, format: allesLeer(f) ? null : f };
    });
  const preis = (teil: Partial<NonNullable<Material["preis"]>>) =>
    aendere((alt) => {
      const neu = { wert: null, einheit: null, stand: null, quelle_url: null, ...(alt.preis ?? {}), ...teil };
      return { ...alt, preis: allesLeer(neu) ? null : neu };
    });
  const ergiebigkeit = (teil: Partial<NonNullable<Material["ergiebigkeit"]>>) =>
    aendere((alt) => {
      const neu = { wert: null, einheit: null, ...(alt.ergiebigkeit ?? {}), ...teil };
      return { ...alt, ergiebigkeit: allesLeer(neu) ? null : neu };
    });
  const verarbeitung = (teil: Partial<MaterialVerarbeitung>) =>
    aendere((alt) => {
      const neu = { ...(alt.verarbeitung ?? {}), ...teil };
      return { ...alt, verarbeitung: allesLeer(neu) ? null : neu };
    });
  const quellen = (f: (alt: MaterialQuelle[]) => MaterialQuelle[]) => aendere((alt) => ({ ...alt, quellen: f(alt.quellen ?? []) }));
  const quelle = (i: number, teil: Partial<MaterialQuelle>): boolean => {
    const neu = { ...m.quellen[i]!, ...teil };
    if (neu.titel.trim() === "" && neu.url.trim() === "") {
      toast("Eine Quelle braucht einen Titel oder eine Adresse. Zum Löschen „Entfernen“ wählen.");
      return false;
    }
    quellen((alt) => alt.map((q, j) => (j === i ? neu : q)));
    return true;
  };

  const fn = formatNamen(m.verlegeart);
  const v = m.verarbeitung ?? {};
  const zusatz = aenderbareZusatzfelder(m);
  const bereichOpt: Option[] = [["", "– keiner –"], ...BEREICHE];
  if (m.bereich && !BEREICHE.some(([k]) => k === m.bereich)) bereichOpt.push([m.bereich, m.bereich]);

  return (
    <P
      art="Material"
      titel={m.name || "Ohne Namen"}
      aktionen={
        <>
          <Knopf voll onClick={() => void materialDuplizieren(m.id)}>
            Duplizieren
          </Knopf>
          <Knopf voll onClick={() => void materialLoeschen(m.id)}>
            Löschen
          </Knopf>
        </>
      }
    >
      <Hinweis>Änderungen wirken in allen Projekten, auch in alten Speicherständen. Leere Felder bleiben leer – es wird nichts geschätzt.</Hinweis>
      <F
        label="Name"
        value={m.name}
        maxLength={200}
        onCommit={(t) => {
          if (t.trim() === "") {
            toast("Der Name darf nicht leer sein.");
            return false;
          }
          setze({ name: t.trim() });
          return true;
        }}
      />
      <F label="Kategorie" value={m.kategorie} maxLength={200} onCommit={(t) => setze({ kategorie: t.trim() || "Sonstiges" })} />
      <Sel label="Bereich" optionen={bereichOpt} wert={m.bereich ?? ""} onChange={(b) => setze({ bereich: b || null })} />
      <F label="Hersteller" value={m.hersteller ?? ""} maxLength={200} onCommit={(t) => setze({ hersteller: textOderNull(t) })} />

      <Titel>Kennwerte</Titel>
      <Nz label="Rohdichte ρ" wert={m.rohdichte_kg_m3} einheit="kg/m³" onCommit={(w) => setze({ rohdichte_kg_m3: w })} />
      <RechenwertWahl m={m} feld="rohdichte_kg_m3" name="Rohdichte" einheit="kg/m³" setze={(w) => setze({ rohdichte_kg_m3: w })} />
      <Nz label="Wärmeleitf. λ" wert={m.lambda_w_mk} einheit="W/(m·K)" onCommit={(w) => setze({ lambda_w_mk: w })} />
      <RechenwertWahl m={m} feld="lambda_w_mk" name="λ" einheit="W/(m·K)" setze={(w) => setze({ lambda_w_mk: w })} />
      <Nz label="Diffusion μ von" wert={m.mu_min} onCommit={(w) => setze({ mu_min: w })} />
      <Nz label="Diffusion μ bis" wert={m.mu_max} onCommit={(w) => setze({ mu_max: w })} />
      <Nz label="sd-Wert" wert={m.sd_m} einheit="m" onCommit={(w) => setze({ sd_m: w })} />
      <Nz label="sd bis" wert={m.sd_max_m} einheit="m" onCommit={(w) => setze({ sd_max_m: w })} />
      <Nz label="Wärmekap. c" wert={m.c_j_kgk} einheit="J/(kg·K)" onCommit={(w) => setze({ c_j_kgk: w })} />
      <Klein>sd nur bei Bahnen; „sd bis“ ist die obere Grenze feuchtevariabler Bahnen.</Klein>

      {zusatz.length > 0 ? (
        <>
          <Titel>Weitere Werte</Titel>
          {zusatz.map((z) => (
            <Nz key={z.feld} label={z.name} wert={z.wert} einheit={z.einheit} onCommit={(w) => setze({ [z.feld]: w })} />
          ))}
          <Klein>Alle übrigen Zusatzwerte (z. B. Tabellen je Dicke) bleiben beim Speichern unverändert erhalten.</Klein>
        </>
      ) : null}

      <Titel>Verarbeitung</Titel>
      <Sel
        label="Verlegeart"
        optionen={VERLEGE_OPT}
        wert={m.verlegeart ?? ""}
        onChange={(w) => setze({ verlegeart: istVerlegeart(w) ? w : null })}
      />
      <Nz label={fn.l} wert={m.format?.l_mm} einheit="mm" onCommit={(w) => format({ l_mm: w })} />
      <Nz label={fn.b} wert={m.format?.b_mm} einheit="mm" onCommit={(w) => format({ b_mm: w })} />
      <F
        label={fn.d}
        value={m.format && m.format.dicken_mm.length > 0 ? fmtDicken(m.format.dicken_mm) : ""}
        einheit="mm"
        placeholder="z. B. 20; 30"
        onCommit={(t) => {
          const d = parseDicken(t);
          if (d == null) {
            toast("Bitte Zahlen größer 0 eingeben, getrennt durch Strichpunkt.");
            return false;
          }
          format({ dicken_mm: d });
          return true;
        }}
      />
      <Klein>Mehrere Werte mit Strichpunkt trennen. Sie werden beim Aufbau als Dicke angeboten.</Klein>
      {vorgabenFelder(m.verlegeart).map((feld) =>
        feld === "verband" ? (
          <Sel
            key={feld}
            label="Verband"
            optionen={VERBAND_OPT}
            wert={v.verband ?? ""}
            onChange={(w) => verarbeitung({ verband: w === "" ? null : (w as NonNullable<MaterialVerarbeitung["verband"]>) })}
          />
        ) : (
          <Nz key={feld} label={VORGABE_NAME[feld][0]} wert={v[feld]} einheit={VORGABE_NAME[feld][1]} onCommit={(w) => verarbeitung({ [feld]: w })} />
        ),
      )}

      {m.verlegeart === "leitung" || m.leitungsmass ? <LeitungsmassFelder m={m} setze={(leitungsmass) => setze({ leitungsmass })} /> : null}

      <Titel>Ergiebigkeit</Titel>
      <Nz label="Wert" wert={m.ergiebigkeit?.wert} onCommit={(w) => ergiebigkeit({ wert: w })} />
      <F label="Einheit" value={m.ergiebigkeit?.einheit ?? ""} maxLength={40} placeholder="z. B. kg/m²" onCommit={(t) => ergiebigkeit({ einheit: textOderNull(t) })} />
      <Nz label="von" wert={m.ergiebigkeit?.min} onCommit={(w) => ergiebigkeit({ min: w })} />
      <Nz label="bis" wert={m.ergiebigkeit?.max} onCommit={(w) => ergiebigkeit({ max: w })} />

      <Titel>Preis (nur Material)</Titel>
      <Nz label="Preis" wert={m.preis?.wert} onCommit={(w) => preis({ wert: w })} />
      <F label="Einheit" value={m.preis?.einheit ?? ""} maxLength={40} placeholder={`z. B. ${waehrung.value}/m²`} onCommit={(t) => preis({ einheit: textOderNull(t) })} />
      <F label="Stand" value={m.preis?.stand ?? ""} maxLength={40} placeholder="z. B. 2026-12" onCommit={(t) => preis({ stand: textOderNull(t) })} />
      <F label="Quelle" value={m.preis?.quelle_url ?? ""} maxLength={2000} placeholder="https://…" onCommit={(t) => preis({ quelle_url: textOderNull(t) })} />

      <Titel>Hinweis</Titel>
      <Mehrzeilig label="Hinweis, Unsicherheiten, Widersprüche der Quellen" value={m.hinweis ?? ""} maxLength={4000} onCommit={(t) => setze({ hinweis: textOderNull(t) })} />

      <Titel>Quellen</Titel>
      {m.quellen.map((q, i) => (
        <div key={i} class="bib-block">
          <F label="Titel" value={q.titel} maxLength={400} onCommit={(t) => quelle(i, { titel: t.trim() })} />
          <F label="Adresse" value={q.url} maxLength={2000} onCommit={(t) => quelle(i, { url: t.trim() })} />
          <F label="Belegt" value={q.felder.join(", ")} onCommit={(t) => quelle(i, { felder: parseFelder(t) })} />
          {q.felder.length > 0 ? <Klein>{q.felder.map(feldName).join(", ")}</Klein> : null}
          <Knopf klein label={`Quelle ${q.titel || i + 1} entfernen`} onClick={() => quellen((alt) => alt.filter((_, j) => j !== i))}>
            Entfernen
          </Knopf>
        </div>
      ))}
      <QuelleNeu onNeu={(q) => quellen((alt) => [...alt, q])} />
      <Klein>„Belegt“ nennt die Feldnamen, die die Quelle stützt, z. B. rohdichte_kg_m3, lambda_w_mk, mu_min, mu_max, sd_m, c_j_kgk, format, preis.</Klein>
      <BibFotoLeiste art="material" id={m.id} />
    </P>
  );
}

// ---------- Aufbau ----------

function DickenVorschlaege(p: { dicken: readonly number[] | undefined; aktuell: number | null; onWahl: (d: number) => void }) {
  if (!p.dicken || p.dicken.length === 0) return null;
  return (
    <div class="bib-chips" role="group" aria-label="Lieferbare Dicken laut Bibliothek">
      <span class="cap">Dicken laut Material ({dickenEinheit()}):</span>
      {p.dicken.map((d) => (
        <button key={d} type="button" class={"bib-chipknopf" + (d === p.aktuell ? " on" : "")} aria-pressed={d === p.aktuell} onClick={() => p.onWahl(d)}>
          {dickeKurz(d, 4)}
        </button>
      ))}
    </div>
  );
}

function SchichtNeu(p: { onNeu: (s: Schicht) => void; onZu: () => void }) {
  const [materialId, setMaterialId] = useState<string | null>(null);
  const [dicke, setDicke] = useState<number | null>(null);
  // Der Klick auf „Hinzufügen“ kommt direkt nach dem Verlassen des Dickenfelds: Wert auch ohne Neuzeichnen kennen.
  const dickeJetzt = useRef<number | null>(null);
  const setze = (d: number | null) => {
    dickeJetzt.current = d;
    setDicke(d);
  };
  const m = materialVon(materialId);
  if (!m) {
    return (
      <div class="bib-block">
        <span class="cap">Material für die neue Schicht wählen</span>
        <MaterialAuswahl autoFocus maxTreffer={12} onWahl={(x) => setMaterialId(x.id)} />
        <Knopf klein onClick={p.onZu}>
          Abbrechen
        </Knopf>
      </div>
    );
  }
  const hinzu = () => {
    const d = dickeJetzt.current;
    if (d == null || !(d > 0)) {
      toast("Bitte eine Dicke größer 0 eintragen.");
      return;
    }
    p.onNeu({ materialId: m.id, dicke_mm: d });
  };
  return (
    <div class="bib-block">
      <span class="cap">Neue Schicht</span>
      <b class="bib-schichtname">{m.name}</b>
      <ZahlFeld label="Dicke" wert={dicke} groesse="dicke" leerErlaubt min={0.0001} nachkomma={4} onCommit={setze} />
      <DickenVorschlaege dicken={m.format?.dicken_mm} aktuell={dicke} onWahl={setze} />
      <Reihe>
        <Knopf klein art="pri" onClick={hinzu}>
          Hinzufügen
        </Knopf>
        <Knopf klein onClick={() => setMaterialId(null)}>
          Anderes Material
        </Knopf>
        <Knopf klein onClick={p.onZu}>
          Abbrechen
        </Knopf>
      </Reihe>
    </div>
  );
}

/** Kopie mit gesetztem Feld; leer (null/undefined/false) = das Feld steht gar nicht im Satz. */
function mitFeld<T extends object>(o: T, feld: keyof T & string, wert: unknown): T {
  const kopie: Record<string, unknown> = { ...(o as Record<string, unknown>) };
  if (wert == null || wert === false) delete kopie[feld];
  else kopie[feld] = wert;
  return kopie as T;
}

/**
 * λ am Aufbau wählen, wenn das Material nur einen Bereich führt. Kein Vorschlag, kein Mittelwert:
 * Solange nichts gewählt ist, gibt es für den Aufbau keinen U-Wert.
 */
function LambdaWahl(p: { m: MaterialRecord | undefined; wert: number | undefined; setze: (wert: number | null) => void }) {
  if (!p.m) return null;
  const h = hauptwert(p.m, "lambda_w_mk");
  const eigenerR = typeof p.m["r_m2k_w"] === "number";
  if (!h.nurBereich || eigenerR) {
    if (p.wert == null) return null;
    return (
      <>
        <Klein>Das hier gewählte λ ({fmtWert(p.wert)} W/(m·K)) wird nicht verwendet – das Material hat inzwischen einen eigenen Rechenwert.</Klein>
        <Knopf klein onClick={() => p.setze(null)}>
          Gewähltes λ entfernen
        </Knopf>
      </>
    );
  }
  return (
    <>
      <ZahlFeld label="λ gewählt" wert={p.wert ?? null} einheit="W/(m·K)" leerErlaubt min={0.000001} nachkomma={6} onCommit={p.setze} />
      <Klein>
        λ liegt am Material nur als Bereich vor ({fmtSpanne(h.min, h.max)} W/(m·K)). Für den U-Wert wählst du hier einen Wert; er gilt nur für diese
        Schicht. Leer = kein U-Wert.
      </Klein>
      <Reihe>
        {h.min != null ? (
          <Knopf klein onClick={() => p.setze(h.min!)} title={`${fmtWert(h.min)} W/(m·K) wählen`}>
            Unteren Wert wählen
          </Knopf>
        ) : null}
        {h.max != null && h.max !== h.min ? (
          <Knopf klein onClick={() => p.setze(h.max!)} title={`${fmtWert(h.max)} W/(m·K) wählen`}>
            Oberen Wert wählen
          </Knopf>
        ) : null}
      </Reihe>
    </>
  );
}

/** Zweites Material einer inhomogenen Schicht (Gefach): Anteil als Breite/Achsabstand oder als Prozent. */
function ZweitesEditor(p: { z: SchichtZweitmaterial; setze: (z: SchichtZweitmaterial | null) => void }) {
  const z = p.z;
  const m = materialVon(z.materialId);
  const [art, setArt] = useState<"breite" | "prozent">(z.breite_mm != null || z.achsabstand_mm != null ? "breite" : "prozent");
  const wechsle = (neu: "breite" | "prozent") => {
    setArt(neu);
    // Es gilt immer nur eine Art der Angabe; die andere wird entfernt.
    const rest = neu === "breite" ? mitFeld(z, "anteil_prozent", null) : mitFeld(mitFeld(z, "breite_mm", null), "achsabstand_mm", null);
    if (Object.keys(rest).length !== Object.keys(z).length) p.setze(rest);
  };
  const anteil = art === "breite" && z.breite_mm != null && z.achsabstand_mm != null ? (z.breite_mm / z.achsabstand_mm) * 100 : null;
  return (
    <div class="bp-zweitblock">
      <span class="cap">Zweites Material (Gefach)</span>
      {m ? (
        <button type="button" class="bib-link bib-schichtname" title="Material anzeigen" onClick={() => waehleMaterial(m.id)}>
          {m.name}
        </button>
      ) : (
        <span class="bib-schichtname">
          Unbekanntes Material <code class="bib-feld">{z.materialId}</code>
        </span>
      )}
      <Segment
        label="Angabe des Flächenanteils"
        optionen={[
          ["breite", "Breite / Achsabstand"],
          ["prozent", "Prozent"],
        ]}
        wert={art}
        onChange={wechsle}
      />
      {art === "breite" ? (
        <>
          <ZahlFeld
            label="Breite"
            wert={z.breite_mm ?? null}
            einheit="mm"
            leerErlaubt
            min={0.0001}
            max={z.achsabstand_mm != null ? z.achsabstand_mm * 0.999999 : undefined}
            nachkomma={4}
            onCommit={(w) => p.setze(mitFeld(z, "breite_mm", w))}
          />
          <ZahlFeld
            label="Achsabstand"
            wert={z.achsabstand_mm ?? null}
            einheit="mm"
            leerErlaubt
            min={z.breite_mm != null ? z.breite_mm * 1.000001 : 0.0001}
            nachkomma={4}
            onCommit={(w) => p.setze(mitFeld(z, "achsabstand_mm", w))}
          />
          <Klein>
            Flächenanteil des zweiten Materials = Breite / Achsabstand{anteil != null ? ` = ${fmtWert(anteil, 2)} %` : " – beide Werte eintragen"}. Die Breite
            muss kleiner sein als der Achsabstand.
          </Klein>
        </>
      ) : (
        <>
          <ZahlFeld
            label="Flächenanteil"
            wert={z.anteil_prozent ?? null}
            einheit="%"
            leerErlaubt
            min={0.0001}
            max={99.9999}
            nachkomma={4}
            onCommit={(w) => p.setze(mitFeld(z, "anteil_prozent", w))}
          />
          <Klein>Anteil des zweiten Materials an der Fläche der Schicht, größer 0 und kleiner 100 %.</Klein>
        </>
      )}
      <LambdaWahl m={m} wert={z.lambda_w_mk} setze={(w) => p.setze(mitFeld(z, "lambda_w_mk", w))} />
      <Knopf klein onClick={() => p.setze(null)}>
        Zweites Material entfernen
      </Knopf>
    </div>
  );
}

function AufbauRechts(p: { a: AufbauRecord }) {
  const a = p.a;
  const [neu, setNeu] = useState(false);
  /** Stelle der Schicht, für die gerade ein zweites Material gesucht wird. */
  const [zweitWahl, setZweitWahl] = useState<number | null>(null);
  const schichtAendern = (i: number, f: (alt: Schicht) => Schicht) => schichten((alt) => alt.map((x, j) => (j === i ? f(x) : x)));
  const vorgabeRichtung = vorgabeWaermestrom(a.flaechenart);
  const uebergang = UEBERGANGSWIDERSTAENDE[a.waermestrom ?? vorgabeRichtung];
  const richtungOpt: readonly Option[] = [
    ["", `Vorbelegung: ${WAERMESTROM_NAME[vorgabeRichtung]}`],
    ...WAERMESTROMRICHTUNGEN.map((r) => [r, WAERMESTROM_NAME[r]] as const),
  ];
  const aendere = (f: (alt: Aufbau) => Aufbau) => void aufbauAendern(a.id, f);
  const schichten = (f: (alt: Schicht[]) => Schicht[]) => aendere((alt) => ({ ...alt, schichten: f(alt.schichten) }));
  const tausche = (i: number, j: number) =>
    schichten((alt) => {
      const x = alt[i];
      const y = alt[j];
      if (!x || !y) return alt;
      const kopie = [...alt];
      kopie[i] = y;
      kopie[j] = x;
      return kopie;
    });
  const n = a.schichten.length;

  return (
    <P
      art="Aufbau"
      titel={a.name || "Ohne Namen"}
      aktionen={
        <>
          <Knopf voll onClick={() => void aufbauDuplizieren(a.id)}>
            Duplizieren
          </Knopf>
          <Knopf voll onClick={() => void aufbauLoeschen(a.id)}>
            Löschen
          </Knopf>
        </>
      }
    >
      <Hinweis>Änderungen wirken in allen Projekten, auch in alten Speicherständen.</Hinweis>
      <F
        label="Name"
        value={a.name}
        maxLength={200}
        onCommit={(t) => {
          if (t.trim() === "") {
            toast("Der Name darf nicht leer sein.");
            return false;
          }
          aendere((alt) => ({ ...alt, name: t.trim() }));
          return true;
        }}
      />
      <Sel
        label="Flächenart"
        optionen={FLAECHENARTEN.map((f) => [f, FLAECHENART_NAME[f]] as const)}
        wert={a.flaechenart}
        onChange={(f: Flaechenart) => aendere((alt) => ({ ...alt, flaechenart: f }))}
      />
      <Mehrzeilig label="Hinweis" value={a.hinweis ?? ""} maxLength={4000} onCommit={(t) => aendere((alt) => ({ ...alt, hinweis: textOderNull(t) }))} />

      <Titel>Bauphysik</Titel>
      <Sel
        label="Wärmestrom"
        optionen={richtungOpt}
        wert={a.waermestrom ?? ""}
        onChange={(w) => aendere((alt) => mitFeld(alt, "waermestrom", w === "" ? null : (w as Waermestromrichtung)))}
      />
      <Klein>Vorbelegung aus der Flächenart: Wand horizontal, Decke aufwärts, Boden abwärts. Hier überschreibbar.</Klein>
      <Nz label="Rsi eigen" wert={a.rsi_m2k_w} einheit="m²K/W" onCommit={(w) => aendere((alt) => mitFeld(alt, "rsi_m2k_w", w))} />
      <Nz label="Rse eigen" wert={a.rse_m2k_w} einheit="m²K/W" onCommit={(w) => aendere((alt) => mitFeld(alt, "rse_m2k_w", w))} />
      <Klein>
        Leer = Vorgabe für Wärmestrom {WAERMESTROM_NAME[a.waermestrom ?? vorgabeRichtung]}: Rsi {fmtWert(uebergang.rsi)} und Rse {fmtWert(uebergang.rse)}{" "}
        m²K/W ({UEBERGANG_KENNZEICHNUNG}; Quellen stehen im Abschnitt „Bauphysik“).
      </Klein>

      <Titel>Schichten</Titel>
      <Klein>Reihenfolge {schichtRichtung(a.flaechenart)}.</Klein>
      {a.schichten.map((s, i) => {
        const m = materialVon(s.materialId);
        return (
          <div key={i} class={"bib-block" + (m ? "" : " bib-unbekannt")}>
            <div class="bib-schichtkopf">
              <span class="cap">{i + 1}</span>
              {m ? (
                <button type="button" class="bib-link bib-schichtname" title="Material anzeigen" onClick={() => waehleMaterial(m.id)}>
                  {m.name}
                </button>
              ) : (
                <span class="bib-schichtname">
                  Unbekanntes Material <code class="bib-feld">{s.materialId}</code>
                </span>
              )}
            </div>
            {m ? null : <Klein>Dieses Material gibt es in der Bibliothek nicht (mehr). Die Schicht wird nirgends mitgerechnet.</Klein>}
            <ZahlFeld
              label="Dicke"
              wert={s.dicke_mm}
              groesse="dicke"
              min={0.0001}
              nachkomma={4}
              onCommit={(d) => {
                if (d != null) schichten((alt) => alt.map((x, j) => (j === i ? { ...x, dicke_mm: d } : x)));
              }}
            />
            <DickenVorschlaege
              dicken={m?.format?.dicken_mm}
              aktuell={s.dicke_mm}
              onWahl={(d) => schichten((alt) => alt.map((x, j) => (j === i ? { ...x, dicke_mm: d } : x)))}
            />
            <LambdaWahl m={m} wert={s.lambda_w_mk} setze={(w) => schichtAendern(i, (x) => mitFeld(x, "lambda_w_mk", w))} />
            <label class="bib-haken" title="Nur für Bahnen und Folien ohne λ: Die Schicht zählt dann mit R = 0. Wird nie von selbst gesetzt.">
              <input
                type="checkbox"
                checked={s.ohne_waermewiderstand === true}
                onChange={(e) => {
                  const an = e.currentTarget.checked;
                  schichtAendern(i, (x) => mitFeld(x, "ohne_waermewiderstand", an));
                }}
              />
              <span>ohne Wärmewiderstand rechnen (Bahn, Folie)</span>
            </label>
            <label class="bib-haken" title="Kennzeichnet die Schicht, in der Leitungen liegen. Ändert keine Rechnung; Fotos einer Fläche lassen sich im Reiter „Räume“ auf diese Schicht legen.">
              <input
                type="checkbox"
                checked={s.installationsebene === true}
                onChange={(e) => {
                  const an = e.currentTarget.checked;
                  schichtAendern(i, (x) => mitFeld(x, "installationsebene", an));
                }}
              />
              <span>Installationsebene (hier liegen Leitungen)</span>
            </label>
            {s.zweites ? (
              <ZweitesEditor key={s.zweites.materialId} z={s.zweites} setze={(z) => schichtAendern(i, (x) => mitFeld(x, "zweites", z))} />
            ) : zweitWahl === i ? (
              <div class="bp-zweitblock">
                <span class="cap">Zweites Material für diese Schicht wählen (z. B. Holzrippe neben der Dämmung)</span>
                <MaterialAuswahl
                  autoFocus
                  maxTreffer={12}
                  onWahl={(x) => {
                    schichtAendern(i, (alt) => ({ ...alt, zweites: { materialId: x.id } }));
                    setZweitWahl(null);
                  }}
                />
                <Knopf klein onClick={() => setZweitWahl(null)}>
                  Abbrechen
                </Knopf>
              </div>
            ) : (
              <Knopf klein onClick={() => setZweitWahl(i)} title="Inhomogene Schicht: zweites Material mit Flächenanteil, z. B. Holz neben Dämmung">
                Zweites Material (Gefach) hinzufügen
              </Knopf>
            )}
            <Reihe>
              <Knopf klein disabled={i === 0} label={`Schicht ${i + 1} nach vorn (Richtung außen/unten)`} title="Richtung außen bzw. unten" onClick={() => tausche(i, i - 1)}>
                ↑
              </Knopf>
              <Knopf klein disabled={i === n - 1} label={`Schicht ${i + 1} nach hinten (Richtung innen/oben)`} title="Richtung innen bzw. oben" onClick={() => tausche(i, i + 1)}>
                ↓
              </Knopf>
              <Knopf klein label={`Schicht ${i + 1} entfernen`} onClick={() => schichten((alt) => alt.filter((_, j) => j !== i))}>
                Entfernen
              </Knopf>
            </Reihe>
          </div>
        );
      })}
      {neu ? (
        <SchichtNeu
          onZu={() => setNeu(false)}
          onNeu={(s) => {
            schichten((alt) => [...alt, s]);
            setNeu(false);
          }}
        />
      ) : (
        <Knopf voll onClick={() => setNeu(true)}>
          Schicht hinzufügen
        </Knopf>
      )}
      <Klein>Eine neue Schicht kommt ans Ende (innen bzw. oben) und lässt sich mit den Pfeilen verschieben.</Klein>
      <BibFotoLeiste art="aufbau" id={a.id} />
    </P>
  );
}

export function Rechts() {
  const stand = bibliothekStand.value;
  if (reiter.value === "mat") {
    const m = materialVon(gewaehltesMaterial.value);
    if (m)
      return (
        <>
          <AmDatensatz art="material" id={m.id} rand />
          <MaterialRechts key={m.id} m={m} />
        </>
      );
  } else if (reiter.value === "vr") {
    return <RegelRechts />;
  } else if (reiter.value === "ein") {
    return <EinrichtungRechts />;
  } else {
    const a = aufbauVon(gewaehlterAufbau.value);
    if (a)
      return (
        <>
          <AmDatensatz art="aufbau" id={a.id} rand />
          <AufbauRechts key={a.id} a={a} />
        </>
      );
  }
  return (
    <P art={reiter.value === "mat" ? "Material" : "Aufbau"} titel="Nichts ausgewählt">
      <Klein>{stand === "ja" ? "Wähle links einen Eintrag oder lege einen neuen an." : stand === "fehler" ? "Die Bibliothek ist nicht geladen." : "Wird geladen …"}</Klein>
    </P>
  );
}

import { useMemo } from "preact/hooks";
import { formTeile, KOERPER, TOENE, VORLAGEN, vorlagenParam, type Form, type Koerper, type Teil, type Ton } from "../../../../shared/ausbau/form.ts";
import { ARTEN, artenDerKlasse, HOEHENBEZUEGE, HOEHENBEZUG_NAME, KLASSE_NAME, KLASSEN } from "../../../../shared/ausbau/katalog.ts";
import { EINRICHTUNG_MAX_CM, type EinrichtungRecord } from "../../../../shared/einrichtung.ts";
import { Ansicht3D } from "../../drei/index.ts";
import type { Szene } from "../../drei/typen.ts";
import { Klein, Knopf, Sel, ZahlFeld, type Option } from "../../ui/index.ts";
import { teileFlaechen } from "../grundriss/ausbau/koerper.ts";

/**
 * Bibliothek „Einrichtung“: Art, Höhenlage und 3D-Form eines Eintrags bearbeiten und als
 * 3D-Vorschau zeigen. Rechnung in shared/ausbau/form.ts.
 */

/** Höhe für Vorschau und Form, wenn der Eintrag keine hat (nur Darstellung). */
export const VORSCHAU_HOEHE_CM = 75;

/** Hülle eines Eintrags: Breite, Tiefe, Höhe (ohne Höhe: Darstellungshöhe). */
export function huelle(e: Pick<EinrichtungRecord, "breite_cm" | "tiefe_cm" | "hoehe_cm">): [number, number, number] {
  return [e.breite_cm, e.tiefe_cm, e.hoehe_cm ?? VORSCHAU_HOEHE_CM];
}

/** 3D-Vorschau eines Eintrags (Form in ihrer Hülle, Rückseite hinten). */
export function FormVorschau(p: { e: EinrichtungRecord }) {
  const [b, t, h] = huelle(p.e);
  const szene = useMemo<Szene>(
    () => ({ flaechen: teileFlaechen(formTeile(p.e.form, b, t, h), { x: 0, y: 0, winkel_grad: 0, z0: 0 }, { fuellung: "var(--surface)", rand: "var(--ink)", stumm: true }), linien: [], marken: [] }),
    [p.e.form, b, t, h],
  );
  return (
    <div class="bib-einr-3d">
      <Ansicht3D szene={szene} merkKey="metis.bibliothek.einrichtung.3d" />
    </div>
  );
}

const ART_OPT: readonly Option[] = KLASSEN.flatMap((k) => artenDerKlasse(k).map((a) => [a, `${KLASSE_NAME[k]}: ${ARTEN[a]!.name}`] as const));
const BEZUG_OPT = HOEHENBEZUEGE.map((b) => [b, HOEHENBEZUG_NAME[b]] as const);
const EIGENE = "__teile";
const FORM_OPT: readonly Option[] = [...Object.entries(VORLAGEN).map(([k, d]) => [k, d.name] as const), [EIGENE, "Eigene Teile"]];
const KOERPER_NAME: Record<Koerper, string> = { quader: "Quader", zylinder_z: "Zylinder stehend", zylinder_x: "Zylinder liegend (Breite)", zylinder_y: "Zylinder liegend (Tiefe)" };
const TON_NAME: Record<Ton, string> = { korpus: "Korpus", holz: "Holz", polster: "Polster", platte: "Platte", keramik: "Keramik", metall: "Metall", glas: "Glas" };
const KOERPER_OPT = KOERPER.map((k) => [k, KOERPER_NAME[k]] as const);
const TON_OPT: readonly Option[] = [["", "ohne"], ...TOENE.map((t) => [t, TON_NAME[t]] as const)];

/** Felder für Art, Höhenlage und Form im rechten Formular. */
export function FormFelder(p: { e: EinrichtungRecord; setze: (teil: Partial<EinrichtungRecord>) => void }) {
  const e = p.e;
  const [b, t, h] = huelle(e);
  const form: Form | null = e.form;
  const vorlage = form && "vorlage" in form ? form.vorlage : form ? EIGENE : "block";
  const setzeForm = (f: Form | null) => p.setze({ form: f });
  return (
    <>
      <Sel label="Art" optionen={ART_OPT} wert={e.art} onChange={(art) => p.setze({ art })} />
      <Sel label="Höhenlage" optionen={BEZUG_OPT} wert={e.hoehenbezug} onChange={(hoehenbezug) => p.setze({ hoehenbezug })} />
      {e.hoehenbezug === "boden" ? (
        <ZahlFeld label="Unterkante über Boden" wert={e.unterkante_cm} groesse="laenge" min={0} max={EINRICHTUNG_MAX_CM} onCommit={(n) => n != null && p.setze({ unterkante_cm: n })} />
      ) : null}
      <Sel
        label="3D-Form"
        optionen={FORM_OPT}
        wert={vorlage}
        onChange={(v) => {
          if (v === EIGENE) setzeForm({ teile: formTeile(form, b, t, h) });
          else setzeForm({ vorlage: v });
        }}
      />
      {form && "teile" in form ? (
        <TeileFelder teile={form.teile} huelle={[b, t, h]} onChange={(teile) => setzeForm({ teile })} />
      ) : (
        <VorlagenFelder vorlage={vorlage} param={form && "vorlage" in form ? form.param : undefined} onChange={(param) => setzeForm(Object.keys(param).length ? { vorlage, param } : { vorlage })} />
      )}
      {e.hoehe_cm == null ? <Klein>Ohne Höhe zeigt die Vorschau die Form mit {VORSCHAU_HOEHE_CM} cm Höhe.</Klein> : null}
    </>
  );
}

function VorlagenFelder(p: { vorlage: string; param: Readonly<Record<string, number>> | undefined; onChange: (param: Record<string, number>) => void }) {
  const def = VORLAGEN[p.vorlage];
  if (!def || Object.keys(def.param).length === 0) return null;
  const werte = vorlagenParam(p.vorlage, p.param);
  return (
    <>
      {Object.entries(def.param).map(([k, d]) => (
        <ZahlFeld
          key={k}
          label={d.name}
          wert={werte[k] ?? d.vorgabe}
          {...(d.einheit === "cm" ? { groesse: "laenge" as const } : {})}
          min={d.min}
          max={d.max}
          leerErlaubt
          onCommit={(n) => {
            const neu: Record<string, number> = { ...(p.param ?? {}) };
            if (n == null || n === d.vorgabe) delete neu[k];
            else neu[k] = n;
            p.onChange(neu);
          }}
        />
      ))}
      <Klein>Leer = Vorgabe. Die Vorgaben sind Darstellungsannahmen für eine erkennbare Form, keine Herstellerangaben.</Klein>
    </>
  );
}

function TeileFelder(p: { teile: readonly Teil[]; huelle: [number, number, number]; onChange: (teile: Teil[]) => void }) {
  const [b, t, h] = p.huelle;
  const aendere = (i: number, teil: Partial<Teil>) => p.onChange(p.teile.map((x, j) => (j === i ? { ...x, ...teil } : x)));
  const feld = (i: number, k: "x0" | "x1" | "y0" | "y1" | "z0" | "z1", name: string) => (
    <ZahlFeld key={k} label={name} wert={p.teile[i]![k]} groesse="laenge" min={-EINRICHTUNG_MAX_CM} max={EINRICHTUNG_MAX_CM} onCommit={(n) => n != null && aendere(i, { [k]: n })} />
  );
  return (
    <div class="bib-teile">
      <Klein>
        Koordinaten in der Hülle: Breite {-b / 2} … {b / 2}, Tiefe {-t / 2} (Rückseite) … {t / 2}, Höhe 0 … {h} (cm). Überstände werden abgeschnitten.
      </Klein>
      {p.teile.map((teil, i) => (
        <details key={i} class="bib-teil">
          <summary>
            Teil {i + 1}: {KOERPER_NAME[teil.k]}
            {teil.ton ? `, ${TON_NAME[teil.ton]}` : ""}
          </summary>
          <Sel label="Körper" optionen={KOERPER_OPT} wert={teil.k} onChange={(k) => aendere(i, { k })} />
          <Sel
            label="Ton"
            optionen={TON_OPT}
            wert={teil.ton ?? ""}
            onChange={(ton) => {
              const { ton: _alt, ...rest } = teil;
              p.onChange(p.teile.map((x, j) => (j === i ? (ton ? { ...rest, ton: ton as Ton } : rest) : x)));
            }}
          />
          {feld(i, "x0", "Breite von")}
          {feld(i, "x1", "Breite bis")}
          {feld(i, "y0", "Tiefe von")}
          {feld(i, "y1", "Tiefe bis")}
          {feld(i, "z0", "Höhe von")}
          {feld(i, "z1", "Höhe bis")}
          <Knopf klein onClick={() => p.onChange(p.teile.filter((_, j) => j !== i))} disabled={p.teile.length <= 1}>
            Teil entfernen
          </Knopf>
        </details>
      ))}
      <Knopf klein onClick={() => p.onChange([...p.teile, { k: "quader", x0: -b / 4, x1: b / 4, y0: -t / 4, y1: t / 4, z0: 0, z1: h / 2 }])}>
        Teil hinzufügen
      </Knopf>
    </div>
  );
}

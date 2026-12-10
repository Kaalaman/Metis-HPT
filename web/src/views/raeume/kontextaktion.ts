/**
 * Kontextmenü der Räume: Lage aus den Signalen lesen, Einträge aus `kontext.ts` holen und mit
 * den Handlungen verbinden (Zeichenfläche einer Fläche, Spalten, Einträge der linken Liste).
 */
import { geheZu } from "../../state.ts";
import { oeffneKontextmenue, type Handlung } from "../../ui/kontextmenue.tsx";
import { mitWert, type MenueEintrag } from "../../ui/menue.ts";
import { raeume as grundrissRaeume } from "../grundriss/daten.ts";
import { waehleRaum as waehleGrundrissRaum } from "../grundriss/editor.ts";
import {
  aussparungVerlaufInfo,
  flaeche,
  geschossEbene,
  raeume,
  raum,
  rechnung,
  richtungModus,
  schicht,
  setzeGeprueft,
  setzeRaumGeprueft,
  startpunktModus,
  waehleFlaeche,
  waehleKeinenRaum,
  waehleRaum,
  waehleSchicht,
} from "./daten.ts";
import { flaecheEintragKontext, raeumeKontext, raumEintragKontext, type RmAktion, type RmEintrag, type RmKontextLage } from "./kontext.ts";
import { istHilfslinie, UMRISS, UMRISS_NAME } from "./logik.ts";
import {
  allesZeigen,
  auswahlIds,
  bearbeitbar,
  FLAECHEN_WERKZEUGE,
  flaechenEbene,
  formVon,
  fuegeEckeEin,
  gewaehlt,
  gewaehltesMass,
  loescheEcke,
  loescheGewaehlteAlle,
  loescheGewaehltesMass,
  macheRueckgaengig,
  macheWiederholen,
  nimmLetzteEcke,
  offen,
  schalteBearbeiten,
  schliesseOderBeende,
  setzeWerkzeug,
  waehleAussparung,
  werkzeug,
  type FlaechenWerkzeug,
  type Treffer,
} from "./zeichnen.ts";

/** Startpunkt an der Klickstelle setzen (kommt von der Zeichenfläche, mit Fang auf Ecken). */
let startHier: (() => void) | null = null;

function zeigeImGrundriss(raumKey: string): void {
  geheZu("grundriss");
  const r = grundrissRaeume.peek().find((x) => x.raumId === raumKey);
  if (r) waehleGrundrissRaum(r.id);
}

function fuehreAus(a: RmAktion): void {
  switch (a.art) {
    case "fertig":
      schliesseOderBeende();
      return;
    case "letzte_ecke":
      nimmLetzteEcke();
      return;
    case "werkzeug":
      setzeWerkzeug(a.werkzeug as FlaechenWerkzeug);
      return;
    case "ecke_loeschen":
      loescheEcke(a.ecke);
      return;
    case "ecke_einfuegen":
      fuegeEckeEin(a.kante);
      return;
    case "mass_loeschen":
      loescheGewaehltesMass();
      return;
    case "loeschen":
      loescheGewaehlteAlle();
      return;
    case "auswahl_aufheben":
      waehleAussparung(null);
      return;
    case "rueckgaengig":
      macheRueckgaengig();
      return;
    case "wiederholen":
      macheWiederholen();
      return;
    case "bearbeiten":
      schalteBearbeiten(a.an);
      return;
    case "startpunkt_hier":
      startHier?.();
      return;
    case "startpunkt_modus":
      richtungModus.value = false;
      startpunktModus.value = a.an;
      return;
    case "richtung_modus":
      startpunktModus.value = false;
      richtungModus.value = a.an;
      return;
    case "alles_zeigen":
      allesZeigen();
      return;
    case "zur_flaeche":
      waehleSchicht(null);
      return;
    case "zur_raumuebersicht":
      waehleFlaeche(null);
      return;
    case "zur_raumliste":
      waehleKeinenRaum();
      return;
    case "im_grundriss":
      zeigeImGrundriss(a.raumKey);
      return;
    case "raum_oeffnen":
      waehleRaum(a.raumKey);
      return;
    case "raum_geprueft": {
      const r = raeume.peek().find((x) => x.raumKey === a.raumKey);
      if (r) setzeRaumGeprueft(r);
      return;
    }
    case "flaeche_oeffnen":
      if (raum.peek()?.raumKey !== a.raumKey) waehleRaum(a.raumKey);
      waehleFlaeche(a.flaecheKey);
      if (a.bearbeiten) schalteBearbeiten(true);
      return;
    case "flaeche_geprueft": {
      const f = raeume.peek().find((x) => x.raumKey === a.raumKey)?.flaechen.find((x) => x.flaecheKey === a.flaecheKey);
      if (f) setzeGeprueft(f);
      return;
    }
    case "schicht_oeffnen":
      if (raum.peek()?.raumKey !== a.raumKey) waehleRaum(a.raumKey);
      if (flaeche.peek()?.flaecheKey !== a.flaecheKey) waehleFlaeche(a.flaecheKey);
      waehleSchicht(a.index);
      return;
  }
}

const mitHandlung = (liste: readonly RmEintrag[]): MenueEintrag<Handlung>[] => mitWert(liste, (a): Handlung => () => fuehreAus(a));

function lage(griff: RmKontextLage["griff"], hier: boolean): RmKontextLage {
  const r = raum.peek();
  const f = flaeche.peek();
  const s = schicht.peek();
  const re = rechnung.peek();
  const ids = auswahlIds.peek();
  const eins = ids.length === 1 ? ids[0]! : null;
  const form = eins && f ? formVon(f, eins) : null;
  const ebene: RmKontextLage["ebene"] = geschossEbene.peek() || !r ? "geschoss" : !f ? "raum" : s ? "schicht" : "flaeche";
  const w = werkzeug.peek();
  return {
    ebene,
    raumKey: r?.raumKey ?? null,
    edit: flaechenEbene.peek() && bearbeitbar.peek(),
    werkzeug: w,
    werkzeuge: FLAECHEN_WERKZEUGE,
    offen: offen.peek().length,
    offenMin: w === "aussparung" ? 3 : 2,
    auswahl: { anzahl: ids.length, name: eins === UMRISS ? UMRISS_NAME : (form?.name ?? null), umriss: eins === UMRISS },
    griff,
    verlauf: aussparungVerlaufInfo(),
    startpunkt: { moeglich: !!s?.plan && re?.art !== "system", modus: startpunktModus.peek(), hier },
    richtung: { moeglich: !!s?.plan && !!re && !re.grund, modus: richtungModus.peek() },
  };
}

/**
 * Rechte Maustaste auf der Zeichenfläche einer Fläche. Beim Bearbeiten mit dem Werkzeug „Auswahl“
 * wählt der Rechtsklick die getroffene Form (eine Auswahl, die sie enthält, bleibt).
 */
export function oeffneFlaechenMenue(x: number, y: number, t: Treffer | null, tastatur: boolean, setzeStartHier: (() => void) | null): void {
  let griff: RmKontextLage["griff"] = null;
  if (t && bearbeitbar.peek() && werkzeug.peek() === "auswahl" && offen.peek().length === 0) {
    const ids = auswahlIds.peek();
    if (t.art === "mass") {
      waehleAussparung(t.id);
      gewaehltesMass.value = t.mass;
      griff = { art: "mass" };
    } else if (!ids.includes(t.id)) {
      waehleAussparung(t.id, t.art === "ecke" ? t.ecke : null);
    }
    const eine = auswahlIds.peek().length === 1 && gewaehlt.peek() === t.id && !istHilfslinie(t.id);
    if (eine && t.art === "ecke") griff = { art: "ecke", ecke: t.ecke };
    if (eine && t.art === "kante") griff = { art: "kante", kante: t.kante };
  }
  startHier = setzeStartHier;
  oeffneKontextmenue(x, y, mitHandlung(raeumeKontext(lage(griff, !tastatur && setzeStartHier != null))), { tastatur });
}

/** Rechte Maustaste in den Spalten oder im Kopf der Karte. */
export function raeumeBereichMenue(): MenueEintrag<Handlung>[] {
  startHier = null;
  return mitHandlung(raeumeKontext(lage(null, false)));
}

/** Rechte Maustaste auf einen Raum der linken Liste. */
export function raumEintragMenue(r: { raumKey: string; name: string; zuPruefen: number }): MenueEintrag<Handlung>[] {
  const offenGerade = !geschossEbene.peek() && raum.peek()?.raumKey === r.raumKey && !flaeche.peek();
  return mitHandlung(raumEintragKontext({ ...r, offen: offenGerade }));
}

/** Rechte Maustaste auf eine Fläche der linken Liste. */
export function flaecheEintragMenue(f: { raumKey: string; flaecheKey: string; name: string; neuPruefen: boolean }): MenueEintrag<Handlung>[] {
  const offenGerade = flaeche.peek()?.flaecheKey === f.flaecheKey && raum.peek()?.raumKey === f.raumKey && !schicht.peek();
  return mitHandlung(flaecheEintragKontext({ ...f, offen: offenGerade }));
}

/** Rechte Maustaste auf einen Verlegeplan der linken Liste. */
export function schichtEintragMenue(s: { raumKey: string; flaecheKey: string; index: number; offen: boolean }): MenueEintrag<Handlung>[] {
  return s.offen ? [] : mitHandlung([{ art: "punkt", text: "Öffnen", wert: { art: "schicht_oeffnen", raumKey: s.raumKey, flaecheKey: s.flaecheKey, index: s.index } }]);
}

/**
 * Kontextmenü des Grundrisses: Auswahl nach der Regel für den Rechtsklick nachführen,
 * Einträge aus `kontext.ts` holen und mit den Handlungen des Editors öffnen.
 */
import { bedingungAnlegen, linieAendern, massAendern, massIstwert, objektDrehen, OEFFNUNG, wandSeiteUmkehren } from "../../../../shared/sketch/index.ts";
import { auswahl, geheZu } from "../../state.ts";
import { oeffneKontextmenue, type Handlung } from "../../ui/kontextmenue.tsx";
import { laengeKurz, laengenEinheit } from "../../ui/einheit.ts";
import { mitWert, type MenueEintrag } from "../../ui/menue.ts";
import type { Vec } from "../../../../shared/sketch/geometry.ts";
import { ist3D } from "../../drei/index.ts";
import { waehleRaum as oeffneRaumInRaeume } from "../raeume/daten.ts";
import { fuehreAus, raeume, skizze, verlaufInfo } from "./daten.ts";
import {
  allesZeigen,
  auswahlMenge,
  beendeKette,
  fokusMass,
  kette,
  legeMassAn,
  leertaste,
  loescheAuswahl,
  macheRueckgaengig,
  macheWiederholen,
  massAnfang,
  nimmLetztenPunkt,
  raumAuswahl,
  setzeOeffnungAn,
  setzeWerkzeug,
  waehle,
  waehleRaum,
  werkzeug,
} from "./editor.ts";
import type { Treffer } from "./GrundrissEbene.tsx";
import { auswahlBeiRechtsklick, grundrissKontext, trefferFuerMenue, type GrAktion, type GrEintrag } from "./kontext.ts";
import { MERK_3D } from "./mitte.tsx";
import { ketteAktiv } from "./wandwerkzeug.ts";
import type { ZeigerInfo } from "./Zeichenflaeche.tsx";

const OHNE = { loesen: false } as const;

function fuehreAktionAus(a: GrAktion): void {
  const s = skizze.peek();
  switch (a.art) {
    case "kette_beenden":
      beendeKette();
      return;
    case "letzte_linie":
      nimmLetztenPunkt();
      return;
    case "kette_seite":
      leertaste();
      return;
    case "werkzeug":
      setzeWerkzeug(a.werkzeug);
      return;
    case "mass_abbrechen":
      massAnfang.value = null;
      return;
    case "seite_umkehren": {
      const ops = a.ids.flatMap((id) => wandSeiteUmkehren(s, id));
      if (ops.length) void fuehreAus("Wandseite umkehren", ops, OHNE);
      return;
    }
    case "linie_art":
      void fuehreAus(a.zu === "wand" ? "In Wand umwandeln" : "In Hilfslinie umwandeln", linieAendern(s, a.id, { art: a.zu }), OHNE);
      return;
    case "oeffnung_hier":
      void setzeOeffnungAn(a.oeffnung, a.wandId, a.punkt);
      return;
    case "aufschlag_wechseln": {
      const o = s.oeffnungen.get(a.id);
      if (!o) return;
      void fuehreAus("Aufschlag ändern", [{ op: "put", id: o.id, type: OEFFNUNG, data: { ...o.data, aufschlag: o.data.aufschlag === 1 ? -1 : 1 } }], OHNE);
      return;
    }
    case "oeffnung_art": {
      const o = s.oeffnungen.get(a.id);
      if (!o) return;
      const aufschlag = a.zu === "fenster" ? 0 : o.data.aufschlag || 1;
      void fuehreAus("Art ändern", [{ op: "put", id: o.id, type: OEFFNUNG, data: { ...o.data, art: a.zu, aufschlag } }], OHNE);
      return;
    }
    case "drehen": {
      const o = s.objekte.get(a.id);
      if (o) void fuehreAus("Objekt drehen", objektDrehen(s, a.id, o.data.winkel_grad + a.grad), OHNE);
      return;
    }
    case "mass_wert":
      // Erst leeren, dann setzen: Das Feld rechts wird so neu aufgebaut und bekommt den Fokus.
      fokusMass.value = null;
      setTimeout(() => (fokusMass.value = a.id), 0);
      return;
    case "mass_treibend": {
      const m = s.masse.get(a.id);
      if (!m) return;
      // Beim Einschalten gilt der jetzige Wert, damit nichts springt (wie rechts).
      const ist = massIstwert(s, m.data);
      const teil = a.treibend ? { treibend: true, wert: Math.round((ist ?? m.data.wert) * 1000) / 1000 } : { treibend: false };
      void fuehreAus(a.treibend ? "Maß steuert" : "Maß zeigt nur an", massAendern(s, a.id, teil));
      return;
    }
    case "bedingung":
      void fuehreAus(`Bedingung ${a.bedingung}`, bedingungAnlegen(s, { art: a.bedingung, refs: a.refs }).ops);
      return;
    case "mass":
      void legeMassAn(a.mass, a.refs);
      return;
    case "raum_oeffnen":
      geheZu("raum");
      oeffneRaumInRaeume(a.raumId);
      return;
    case "loeschen":
      void loescheAuswahl();
      return;
    case "auswahl_aufheben":
      waehle([]);
      return;
    case "rueckgaengig":
      macheRueckgaengig();
      return;
    case "wiederholen":
      macheWiederholen();
      return;
    case "alles_zeigen":
      allesZeigen();
      return;
  }
}

/** Einträge zur jetzigen Lage (Auswahl, Werkzeug, Kette) und zum Teil unter dem Zeiger. */
function eintraege(treffer: ReturnType<typeof trefferFuerMenue>, tastatur: boolean, punkt: Vec): GrEintrag[] {
  const rId = raumAuswahl.peek();
  const r = rId ? raeume.peek().find((x) => x.id === rId) : undefined;
  const k = kette.peek();
  return grundrissKontext({
    s: skizze.peek(),
    werkzeug: werkzeug.peek(),
    zeichnet: ketteAktiv(k),
    kettenLinien: k.linieIds.length,
    massAnfang: massAnfang.peek() !== null,
    auswahl: auswahl.peek(),
    raum: r ? { raumId: r.raumId, anzeigeName: r.anzeigeName } : null,
    treffer,
    tastatur,
    punkt,
    verlauf: verlaufInfo(),
    laenge: (cm) => `${laengeKurz(cm, 2)} ${laengenEinheit()}`,
  });
}

const mitHandlung = (liste: readonly GrEintrag[]): MenueEintrag<Handlung>[] => mitWert(liste, (a): Handlung => () => fuehreAktionAus(a));

/** Rechte Maustaste bzw. Menütaste auf der Zeichenfläche des Grundrisses. */
export function oeffneGrundrissMenue(z: ZeigerInfo, roh: Treffer | null, tastatur: boolean): void {
  const treffer = tastatur ? null : trefferFuerMenue(roh);
  // Nur mit dem Auswahl-Werkzeug wählt der Rechtsklick (sonst gehört das Menü dem Werkzeug).
  if (werkzeug.peek() === "auswahl" && treffer && auswahlBeiRechtsklick(treffer, auswahlMenge.peek()) === "waehlen") {
    if (treffer.art === "raum") waehleRaum(treffer.id);
    else waehle([treffer.id]);
  }
  oeffneKontextmenue(z.ev.clientX, z.ev.clientY, mitHandlung(eintraege(treffer, tastatur, z.modell)), { tastatur });
}

/** Zeichnen gibt es nur in 2D; in 3D wird angesehen und ausgewählt. */
const NUR_2D: ReadonlySet<GrAktion["art"]> = new Set(["werkzeug", "alles_zeigen", "kette_beenden", "letzte_linie", "kette_seite", "mass_abbrechen", "mass_wert"]);

/**
 * Rechte Maustaste außerhalb der Zeichenfläche (Spalten, Kopf der Karte, 3D-Ansicht):
 * dasselbe Menü wie mit der Menütaste auf der Fläche – zur Auswahl, sonst Zeichnen und Verlauf.
 */
export function grundrissBereichMenue(): MenueEintrag<Handlung>[] {
  let liste = eintraege(null, true, { x: 0, y: 0 });
  if (ist3D(MERK_3D)) liste = liste.filter((e) => e.art !== "punkt" || !NUR_2D.has(e.wert.art));
  return mitHandlung(liste);
}

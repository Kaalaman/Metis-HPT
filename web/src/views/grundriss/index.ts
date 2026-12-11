import type { Ansicht as AnsichtTyp } from "../typ.ts";
import "./grundriss.css";
import { modusAnsicht } from "./modus.tsx";

/**
 * Grundriss-Editor: CAD-artiges Zeichnen in 2D. Jedes Geschoss ist eine eigene Skizze.
 * Umschalter „Rohbau | Ausbau“ (modus.tsx): Rohbau = Wände, Öffnungen, Maße, Störkonturen;
 * Ausbau (Ordner ausbau/) = Einrichtung und Bauteile aus der Bibliothek mit 3D-Form.
 *
 * Für andere Ansichten (Raumflächen, Installation):
 *
 *   import { Zeichenflaeche, erzeugeAnsicht, zeigeAlles, skizzenBox, GrundrissEbene,
 *            skizzeFuerGeschoss, raeumeFuerGeschoss } from "../grundriss/index.ts";
 *
 *   const ansicht = erzeugeAnsicht();                        // einmal im Modul
 *   const s = skizzeFuerGeschoss(geschossId).value;           // in der Komponente
 *   <Zeichenflaeche ansicht={ansicht} raster_cm={10} label="Installation">
 *     <GrundrissEbene skizze={s} zoom={ansicht.zoom.value} unterlage />
 *     … eigener Inhalt in cm, y nach unten …
 *   </Zeichenflaeche>
 *   zeigeAlles(ansicht, skizzenBox(s));                       // „Alles zeigen“
 */
export const grundrissAnsicht: AnsichtTyp = { id: "grundriss", titel: "Grundriss", ...modusAnsicht };

/**
 * 3D (Etappe 9): `grundrissSzene(geschossId, { blass, stumm })` liefert den Grundriss eines
 * Geschosses als Szene für `Ansicht3D` (liest Signale); `baueGrundrissSzene` ist die reine
 * Funktion dahinter (drei.ts, getestet).
 */
export {
  ANGEDEUTETE_WANDHOEHE_CM,
  baueGrundrissSzene,
  OBJEKT_DARSTELLHOEHE_CM,
  type GrundrissEingang,
  type GrundrissSzene,
  type GrundrissSzenenOptionen,
} from "./drei.ts";
export { grundrissSzene, grundrissSzeneMitGeschossen } from "./szene.ts";
export { erzeugeAnsicht, Fest, tipptInFeld, Zeichenflaeche, zeigeAlles, type Ansicht, type ZeichenflaecheProps, type ZeigerInfo } from "./Zeichenflaeche.tsx";
export {
  boxAus,
  passeEin,
  skizzenBox,
  STANDARD_KAMERA,
  zoomeAuf,
  zuBildschirm,
  zuModell,
  type Box,
  type Groesse,
  type Kamera,
} from "./kamera.ts";
export {
  GrundrissEbene,
  ObjektBild,
  OeffnungBild,
  trefferVon,
  type FremdeAuswahl,
  type GrundrissEbeneProps,
  type Sichtbar,
  type Treffer,
} from "./GrundrissEbene.tsx";
export {
  brauchtLoeser,
  fuehreAus,
  ladeSolver,
  raeumeAus,
  raeumeFuerGeschoss,
  skizzeFuerGeschoss,
  type AusfuehrOptionen,
  type RaumInfo,
} from "./daten.ts";

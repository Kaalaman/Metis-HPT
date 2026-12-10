import type { Ansicht } from "../typ.ts";
import "./installation.css";
import { Links } from "./links.tsx";
import { Mitte } from "./mitte.tsx";
import { Rechts } from "./rechts.tsx";
import { installationBereichMenue } from "./kontextaktion.ts";

/**
 * Installation (Etappe 8): Elektro, Wasser, Fußbodenheizung und Lüftung als eigene
 * Ebenen über dem Grundriss des gewählten Geschosses.
 *
 * Aufbau des Ordners:
 *   logik.ts      reine Logik (Kamera, Symboltransformation, Treffertest, Elementdaten) – getestet
 *   werkzeug.ts   Zustandsautomat der Werkzeuge – getestet
 *   daten.ts      Signale, Verlauf, Speichern über sync
 *   unterlage.tsx ADAPTER zum Grundriss (Zeichenfläche, blasse Unterlage, Räume, Fang)
 *   zeichnung.tsx SVG-Darstellung der Elemente und Symbole
 *   kontext.ts    Einträge des Kontextmenüs (rechte Maustaste) – getestet; kontextaktion.ts führt sie aus
 *   links/mitte/rechts.tsx  die drei Spalten
 */
export const installationAnsicht: Ansicht = { id: "installation", titel: "Installation", Links, Mitte, Rechts, kontext: installationBereichMenue };

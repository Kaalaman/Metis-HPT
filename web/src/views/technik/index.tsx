import type { Ansicht } from "../typ.ts";
import { Links } from "./links.tsx";
import { Mitte } from "./mitte.tsx";
import { Rechts } from "./rechts.tsx";
import { technikBereichMenue } from "./kontextaktion.ts";
import "./technik.css";

/**
 * Technik: Auslegung der Haustechnik als Überschlag, in Teilbereichen – Heizlast, Heizung,
 * Lüftung, PV-Anlage. Leitungen, Heizkreise, Ventile und Kanäle kommen aus der Installation,
 * Flächen, Volumen und Aufbauten aus den Räumen; hier werden nur die fehlenden Größen
 * eingetragen. Rechenkerne in shared/auslegung, Teilbereiche in logik.ts (`BEREICHE`).
 */
export const technikAnsicht: Ansicht = { id: "technik", titel: "Technik", Links, Mitte, Rechts, kontext: technikBereichMenue };

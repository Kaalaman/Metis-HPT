import type { Ansicht } from "../typ.ts";
import { Links } from "./links.tsx";
import "./material.css";
import { Mitte } from "./mitte.tsx";
import { Rechts } from "./rechts.tsx";
import { materialMenue } from "./kontextaktion.ts";

/**
 * Materialübersicht (Etappe 7): Mengen und Kosten je Material über die angekreuzten
 * Flächen, dazu die Installation als Stückzahlen und Längen. Export als CSV und JSON.
 * Kosten sind nur Materialpreise.
 */
export const materialAnsicht: Ansicht = { id: "material", titel: "Material", Links, Mitte, Rechts, kontext: () => materialMenue() };

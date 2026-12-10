import type { AnsichtId } from "../state.ts";
import { einstellungenAnsicht } from "./einstellungen.tsx";
import { bibliothekAnsicht } from "./bibliothek/index.tsx";
import { grundrissAnsicht } from "./grundriss/index.ts";
import { installationAnsicht } from "./installation/index.tsx";
import { materialAnsicht } from "./material/index.tsx";
import { platzhalterAnsicht } from "./platzhalter.tsx";
import { raeumeAnsicht } from "./raeume/index.tsx";
import { startAnsicht } from "./start.tsx";
import { technikAnsicht } from "./technik/index.tsx";
import type { Ansicht } from "./typ.ts";

export type { Ansicht } from "./typ.ts";

/**
 * Registrierung aller Ansichten – die EINE Stelle, an der eine Ansicht eingetragen wird.
 *
 * Neue Ansicht eintragen:
 *  1. Modul anlegen, z. B. `views/grundriss/index.tsx`, das ein Objekt vom Typ `Ansicht`
 *     exportiert (`id`, `titel`, Komponenten `Links`, `Mitte`, `Rechts`).
 *  2. Hier importieren und den Platzhalter in `ANSICHTEN` ersetzen.
 * Die Kennungen und die Reihenfolge der Reiter stehen in state.ts (`AnsichtId`, `PROJEKT_REITER`).
 *
 * Der Rahmen zeigt die Reiter-Ansichten (außer der Bibliothek) erst, wenn der Speicherstand
 * geladen ist: `sync.elements` ist dann vollständig, und `state.geschossId` zeigt auf ein
 * vorhandenes Geschoss oder ist null, wenn es noch keines gibt.
 */
const SPAETER = "Dieser Bereich wird in einer späteren Etappe gebaut.";
const GERADE = "Dieser Bereich wird gerade gebaut.";

export const ANSICHTEN: Record<AnsichtId, Ansicht> = {
  start: startAnsicht,
  einstellungen: einstellungenAnsicht,
  grundriss: grundrissAnsicht,
  installation: installationAnsicht,
  raum: raeumeAnsicht,
  technik: technikAnsicht,
  material: materialAnsicht,
  modell: platzhalterAnsicht("modell", "3D-Modell", SPAETER),
  bibliothek: bibliothekAnsicht,
};

import { useEffect, useRef, useState } from "preact/hooks";
import { LIMITS } from "../../../shared/protocol.ts";
import { listUsers } from "../api.ts";
import { nutzerName, saeubereName, setzeNutzerName } from "../state.ts";
import { Dialog, Knopf } from "../ui/index.ts";

/**
 * Namenswahl beim ersten Öffnen: kein Passwort, nur ein Name. Bekannte Namen vom Server
 * stehen als Vorschläge da. Gemerkt wird der Name im Browser; ändern lässt er sich in den Einstellungen.
 */
export function Namenswahl() {
  const offen = nutzerName.value === "";
  const [name, setName] = useState("");
  const [bekannt, setBekannt] = useState<string[]>([]);
  const eingabe = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!offen) return;
    let aktuell = true;
    listUsers().then(
      (liste) => aktuell && setBekannt(liste.map((u) => u.name)),
      () => {}, // ohne Vorschläge geht es auch
    );
    eingabe.current?.focus();
    return () => {
      aktuell = false;
    };
  }, [offen]);

  const sauber = saeubereName(name);
  return (
    <Dialog offen={offen} titel="Wer bist du?" onSubmit={() => sauber && setzeNutzerName(sauber)}>
      <p class="cap">
        Dein Name zeigt den anderen, wer ein Bauteil ausgewählt oder geändert hat. Es gibt kein Passwort. Der Name wird auf diesem Gerät gemerkt.
      </p>
      <label class="f">
        <span>Name</span>
        <span class="in">
          <input
            ref={eingabe}
            value={name}
            maxLength={LIMITS.nameLength}
            autocomplete="off"
            list="namenswahl-bekannt"
            onInput={(e) => setName(e.currentTarget.value)}
          />
        </span>
      </label>
      <datalist id="namenswahl-bekannt">
        {bekannt.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {bekannt.length ? (
        <div>
          <h3 style="margin-bottom:6px">Schon bekannt</h3>
          <div class="row">
            {bekannt.map((n) => (
              <Knopf key={n} klein onClick={() => setzeNutzerName(n)}>
                {n}
              </Knopf>
            ))}
          </div>
        </div>
      ) : null}
      <div class="row end">
        <Knopf type="submit" art="pri" disabled={!sauber}>
          Los geht's
        </Knopf>
      </div>
    </Dialog>
  );
}

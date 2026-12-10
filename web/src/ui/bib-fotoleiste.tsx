import { useState } from "preact/hooks";
import type { BibFotoArt } from "../../../shared/fotos.ts";
import { fotoUrl } from "../api.ts";
import { benenneBibFoto, bibFotosVon, bibLaedtHoch, entferneBibFoto, fuegeBibFotosHinzu } from "../modell/bib-fotos.ts";
import { F } from "./feld.tsx";
import { Klein } from "./bausteine.tsx";
import { Knopf, Reihe } from "./knopf.tsx";

/**
 * Fotos eines Datensatzes der Bibliothek: Vorschaubilder, eins anklicken zeigt es größer mit Titel.
 * Bilder öffnen in voller Größe in einem neuen Fenster.
 */
export function BibFotoLeiste(p: { art: BibFotoArt; id: string }) {
  const liste = bibFotosVon(p.art, p.id);
  const [wahl, setWahl] = useState<string | null>(null);
  const foto = liste.find((f) => f.fotoId === wahl) ?? null;
  const laedt = bibLaedtHoch.value === `${p.art}:${p.id}`;
  return (
    <div class="bib-fotos">
      <h3>Fotos ({liste.length})</h3>
      {liste.length === 0 ? <Klein>z. B. Produktfoto, Kante, Verlegung beim Hersteller.</Klein> : null}
      {liste.length > 0 ? (
        <div class="rm-foto-leiste" role="group" aria-label="Fotos">
          {liste.map((f) => (
            <button key={f.fotoId} type="button" class={"rm-foto-vs" + (f.fotoId === wahl ? " on" : "")} onClick={() => setWahl(f.fotoId === wahl ? null : f.fotoId)} title={f.titel || "Foto"} aria-pressed={f.fotoId === wahl}>
              <img src={fotoUrl(f.fotoId, "vorschau")} alt={f.titel || "Foto"} loading="lazy" />
            </button>
          ))}
        </div>
      ) : null}
      {foto ? (
        <>
          <a href={fotoUrl(foto.fotoId)} target="_blank" rel="noopener" title="In voller Größe öffnen">
            <img class="bib-foto-gross" src={fotoUrl(foto.fotoId)} alt={foto.titel || "Foto"} />
          </a>
          <F label="Titel" value={foto.titel} maxLength={120} placeholder="ohne Titel" onCommit={(t) => void benenneBibFoto(foto.fotoId, t.trim())} />
        </>
      ) : null}
      <Reihe>
        <Knopf klein disabled={laedt} onClick={() => void fuegeBibFotosHinzu(p.art, p.id)}>
          {laedt ? "Lädt hoch …" : "Foto hinzufügen"}
        </Knopf>
        {foto ? (
          <Knopf klein onClick={() => void entferneBibFoto(foto)}>
            Foto entfernen
          </Knopf>
        ) : null}
      </Reihe>
    </div>
  );
}

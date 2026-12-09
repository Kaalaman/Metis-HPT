import type { JSX } from "preact";
import { Segment } from "../ui/index.ts";
import { ist3D, setze3D } from "./merken.ts";

const OPTIONEN = [
  ["2D", "2D"],
  ["3D", "3D"],
] as const;

/** Umschalter 2D/3D (Segment wie im Entwurf), Zustand je merkKey in localStorage. */
export function Umschalter3D(props: { merkKey: string }): JSX.Element {
  return (
    <Segment
      class="dimseg"
      label="Ansicht"
      optionen={OPTIONEN}
      wert={ist3D(props.merkKey) ? "3D" : "2D"}
      onChange={(w) => setze3D(props.merkKey, w === "3D")}
    />
  );
}

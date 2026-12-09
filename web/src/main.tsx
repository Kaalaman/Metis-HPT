import { render } from "preact";
import { App } from "./shell/App.tsx";
import "./styles.css";
import { verdrahte } from "./verdrahtung.ts";

verdrahte();

const wurzel = document.getElementById("app");
if (wurzel) render(<App />, wurzel);

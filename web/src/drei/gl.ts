/**
 * WebGL-Darstellung der 3D-Ansicht (natives WebGL 1, kein Paket): Tiefenpuffer je Bildpunkt.
 *
 * Reihenfolge eines Bildes:
 *  1. Bodenraster, ohne Tiefentest (liegt immer unter allem).
 *  2. Deckende Flächen mit Tiefentest und Tiefenschreiben, flach schattiert (beidseitig).
 *     `polygonOffset` rückt sie etwas nach hinten, damit die Kanten nicht flimmern.
 *  3. Kanten der deckenden Flächen.
 *  4. Durchscheinende Flächen (Deckkraft < 1): von hinten nach vorn sortiert (nach der Mitte
 *     der Fläche – eine Näherung), mit Mischen, ohne Tiefenschreiben; dann ihre Kanten.
 *  5. Bilder auf Flächen (Szene.bilder, z. B. entzerrte Fotos): mit Tiefentest gegen die deckenden
 *     Flächen, ohne Tiefenschreiben, etwas nach vorn gerückt; über den durchscheinenden Flächen.
 *  6. Linien der Szene (und Lote der Marken).
 * Kanten und Linien sind Bänder in Bildschirmbreite (je Strecke ein Viereck, im Vertex-Shader
 * aufgezogen), mit Tiefentest gegen die deckenden Flächen und kleinem Tiefenversatz (wenige
 * Bildpunkte, in Augenabstand umgerechnet).
 * Marken und Beschriftungen zeichnet Ansicht3D als Überlagerung.
 *
 * Orte gehen bezogen auf die Mitte der Szene an die Grafikkarte (32-Bit-Zahlen bleiben so genau).
 */
import { rasterWeite } from "./bild.ts";
import type { Farben, RGBA } from "./farben.ts";
import type { Netz, NetzBild, NetzFlaeche } from "./netz.ts";
import { LICHT } from "./projektion.ts";
import type { Sicht } from "./projektion.ts";
import type { V3 } from "./typen.ts";

const VS_FLAECHE = `
attribute vec3 a_ort;
attribute vec3 a_normale;
attribute vec4 a_farbe;
uniform mat4 u_mvp;
uniform vec3 u_auge;
uniform vec3 u_licht;
varying vec4 v_farbe;
varying float v_licht;
void main() {
  gl_Position = u_mvp * vec4(a_ort, 1.0);
  // Normale zum Betrachter drehen: Vorder- und Rückseite werden gleich behandelt.
  float seite = dot(u_auge - a_ort, a_normale) < 0.0 ? -1.0 : 1.0;
  v_licht = (dot(a_normale, u_licht) * seite + 1.0) * 0.5;
  v_farbe = a_farbe;
}`;

const FS_FLAECHE = `
precision mediump float;
uniform float u_dunkel;
varying vec4 v_farbe;
varying float v_licht;
void main() {
  vec3 c = v_farbe.rgb;
  // Zurückhaltend: hell werden abgewandte Flächen etwas dunkler, dunkel beleuchtete etwas heller.
  if (u_dunkel > 0.5) c += (1.0 - c) * 0.13 * v_licht;
  else c *= 1.0 - 0.19 * (1.0 - v_licht);
  gl_FragColor = vec4(c, v_farbe.a);
}`;

const VS_LINIE = `
attribute vec3 a_a;
attribute vec3 a_b;
attribute vec2 a_ecke;
attribute vec4 a_farbe;
attribute vec4 a_art;
uniform mat4 u_mvp;
uniform vec2 u_bild;
uniform float u_nah;
uniform float u_zA;
uniform float u_zB;
uniform float u_f;
varying vec4 v_farbe;
varying vec3 v_lin;
varying vec2 v_mass;
void main() {
  vec4 pa = u_mvp * vec4(a_a, 1.0);
  vec4 pb = u_mvp * vec4(a_b, 1.0);
  v_farbe = a_farbe;
  v_mass = vec2(a_art.x * 0.5, a_art.y);
  v_lin = vec3(0.0, 0.0, 1.0);
  if (pa.w < u_nah && pb.w < u_nah) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  if (pa.w < u_nah) pa = mix(pa, pb, (u_nah - pa.w) / (pb.w - pa.w));
  else if (pb.w < u_nah) pb = mix(pb, pa, (u_nah - pb.w) / (pa.w - pb.w));
  vec2 halb = u_bild * 0.5;
  vec2 sa = pa.xy / pa.w * halb;
  vec2 sb = pb.xy / pb.w * halb;
  vec2 d = sb - sa;
  float lang = length(d);
  vec2 r = lang > 0.0001 ? d / lang : vec2(1.0, 0.0);
  vec2 n = vec2(-r.y, r.x);
  float quer = a_ecke.y * (a_art.x * 0.5 + 1.0);
  float ueber = a_art.w * a_art.x * 0.5;
  bool anfang = a_ecke.x < 0.5;
  vec4 p = anfang ? pa : pb;
  float entlang = anfang ? -ueber : lang + ueber;
  p.xy += (n * quer + r * (anfang ? -ueber : ueber)) / halb * p.w;
  // Tiefenversatz zur Kamera hin: a_art.z in Bildpunkten (Größe eines Bildpunkts in der Tiefe w
  // ist w / u_f cm). Die Tiefe wird als Augenabstand w - rueck neu projiziert, x und y bleiben:
  // z / w = A + B / (w - rueck). (Früher wurde z im Clip-Raum verschoben – das waren je nach
  // Abstand 20 cm und mehr, verdeckte Kanten schienen an Ecken ein Stück durch.)
  float rueck = a_art.z * 2.5 * p.w / u_f;
  p.z = p.w * (u_zA + u_zB / max(p.w - rueck, u_nah * 0.5));
  // Strichelung: Versatz aus dem Weg entlang des Linienzugs
  float versatz = a_art.y >= 0.0 ? a_art.y * u_f / pa.w : 0.0;
  // Mit w multipliziert und im Fragment wieder geteilt: so wird im Bild gleichmäßig interpoliert.
  v_lin = vec3(quer, entlang + versatz, 1.0) * p.w;
  gl_Position = p;
}`;

const FS_LINIE = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform float u_dpr;
varying vec4 v_farbe;
varying vec3 v_lin;
varying vec2 v_mass;
void main() {
  float quer = abs(v_lin.x / v_lin.z);
  float a = clamp((v_mass.x - quer) * u_dpr + 0.5, 0.0, 1.0);
  if (v_mass.y >= 0.0 && mod(v_lin.y / v_lin.z, 10.0) > 6.0) discard;
  a *= v_farbe.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(v_farbe.rgb, a);
}`;

const VS_BILD = `
attribute vec3 a_ort;
attribute vec2 a_uv;
attribute float a_deck;
uniform mat4 u_mvp;
varying vec2 v_uv;
varying float v_deck;
void main() {
  gl_Position = u_mvp * vec4(a_ort, 1.0);
  v_uv = a_uv;
  v_deck = a_deck;
}`;

const FS_BILD = `
precision mediump float;
uniform sampler2D u_bild;
varying vec2 v_uv;
varying float v_deck;
void main() {
  if (v_uv.x < 0.0 || v_uv.x > 1.0 || v_uv.y < 0.0 || v_uv.y > 1.0) discard;
  vec4 c = texture2D(u_bild, v_uv);
  float a = c.a * v_deck;
  if (a < 0.004) discard;
  gl_FragColor = vec4(c.rgb, a);
}`;

/** Bild für eine Textur: geladen (oder fehlgeschlagen) und auf die Grenze der Grafikkarte verkleinert. */
interface Textur {
  tex: WebGLTexture | null;
  bereit: boolean;
}

/** Zahlen je Ecke eines Bildes: Ort 3, Bildkoordinaten 2, Deckkraft 1. */
const BI = 6;

/** Zahlen je Ecke: Fläche = Ort 3, Normale 3, Farbe 4; Linie = a 3, b 3, Ecke 2, Farbe 4, Art 4. */
const FL = 10;
const LI = 16;
const ECKEN: readonly (readonly [number, number])[] = [[0, -1], [1, -1], [1, 1], [0, -1], [1, 1], [0, 1]];

interface Programm {
  p: WebGLProgram;
  attribute: Record<string, number>;
  uniform: Record<string, WebGLUniformLocation | null>;
}

interface Bereich {
  ab: number;
  anzahl: number;
}

export class GlBild {
  private readonly leinwand: HTMLCanvasElement;
  private gl: WebGLRenderingContext;
  private flaeche!: Programm;
  private linie!: Programm;
  private bildProg!: Programm;
  private biPuffer: WebGLBuffer | null = null;
  /** Bereiche der Bilder im Bildpuffer (Ecken) mit ihrer Adresse. */
  private bildTeile: { url: string; ab: number; anzahl: number }[] = [];
  private texturen = new Map<string, Textur>();
  /** Wird gerufen, wenn ein Bild fertig geladen ist (dann neu zeichnen). */
  private readonly beiBild: () => void;
  private flPuffer: WebGLBuffer | null = null;
  private liPuffer: WebGLBuffer | null = null;
  private ixPuffer: WebGLBuffer | null = null;
  private lang32 = false;
  /** Mitte der Szene: Bezugspunkt der Orte im Puffer. */
  private mitte: V3 = { x: 0, y: 0, z: 0 };
  private nDeckend = 0;
  /** Durchscheinende Flächen mit ihrem Bereich im Flächenpuffer (Ecken). */
  private durch: { f: NetzFlaeche; ab: number; anzahl: number; weit: number }[] = [];
  private index: Uint32Array | Uint16Array = new Uint16Array(0);
  private sortierbar = true;
  private raster: Bereich = { ab: 0, anzahl: 0 };
  private kantenDeckend: Bereich = { ab: 0, anzahl: 0 };
  private kantenDurch: Bereich = { ab: 0, anzahl: 0 };
  private linien: Bereich = { ab: 0, anzahl: 0 };

  /** Wirft, wenn der Browser keinen WebGL-Kontext liefert. */
  constructor(leinwand: HTMLCanvasElement, beiBild: () => void = () => undefined) {
    this.leinwand = leinwand;
    this.beiBild = beiBild;
    const opt: WebGLContextAttributes = { alpha: true, antialias: true, depth: true, premultipliedAlpha: true, stencil: false };
    const gl = (leinwand.getContext("webgl", opt) ?? leinwand.getContext("experimental-webgl", opt)) as WebGLRenderingContext | null;
    if (!gl) throw new Error("WebGL ist nicht verfügbar");
    this.gl = gl;
    this.richteEin();
  }

  /** Programme und Puffer anlegen – beim Start und nach einem wiederhergestellten Kontext. */
  richteEin(): void {
    const gl = this.gl;
    if (gl.isContextLost()) throw new Error("WebGL-Kontext verloren");
    this.flaeche = this.programm(VS_FLAECHE, FS_FLAECHE, ["a_ort", "a_normale", "a_farbe"], ["u_mvp", "u_auge", "u_licht", "u_dunkel"]);
    this.linie = this.programm(VS_LINIE, FS_LINIE, ["a_a", "a_b", "a_ecke", "a_farbe", "a_art"], ["u_mvp", "u_bild", "u_nah", "u_zA", "u_zB", "u_f", "u_dpr"]);
    this.flPuffer = gl.createBuffer();
    this.liPuffer = gl.createBuffer();
    this.ixPuffer = gl.createBuffer();
    this.bildProg = this.programm(VS_BILD, FS_BILD, ["a_ort", "a_uv", "a_deck"], ["u_mvp", "u_bild"]);
    this.biPuffer = gl.createBuffer();
    this.bildTeile = [];
    // Texturen gehören zum alten Kontext; sie werden beim nächsten setzeSzene neu geladen.
    this.texturen = new Map();
    this.lang32 = gl.getExtension("OES_element_index_uint") != null;
    this.nDeckend = 0;
    this.durch = [];
    this.raster = this.kantenDeckend = this.kantenDurch = this.linien = { ab: 0, anzahl: 0 };
  }

  private programm(vs: string, fs: string, attribute: string[], uniforms: string[]): Programm {
    const gl = this.gl;
    const teil = (art: number, quelle: string): WebGLShader => {
      const s = gl.createShader(art);
      if (!s) throw new Error("WebGL: Shader lässt sich nicht anlegen");
      gl.shaderSource(s, quelle);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error("WebGL: " + (gl.getShaderInfoLog(s) ?? "Shader-Fehler"));
      return s;
    };
    const p = gl.createProgram();
    if (!p) throw new Error("WebGL: Programm lässt sich nicht anlegen");
    gl.attachShader(p, teil(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, teil(gl.FRAGMENT_SHADER, fs));
    attribute.forEach((name, i) => gl.bindAttribLocation(p, i, name));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("WebGL: " + (gl.getProgramInfoLog(p) ?? "Programm-Fehler"));
    const a: Record<string, number> = {};
    attribute.forEach((name, i) => (a[name] = i));
    const u: Record<string, WebGLUniformLocation | null> = {};
    for (const name of uniforms) u[name] = gl.getUniformLocation(p, name);
    return { p, attribute: a, uniform: u };
  }

  /**
   * Szene, Farben oder Auswahl haben sich geändert: Puffer neu füllen.
   * Setzt nebenbei `deckend` der Netzflächen nach der aufgelösten Farbe.
   */
  setzeSzene(netz: Netz, farben: Farben, wahl: ReadonlySet<string>): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    const box = netz.box;
    this.mitte = box ? { x: (box.min.x + box.max.x) / 2, y: (box.min.y + box.max.y) / 2, z: (box.min.z + box.max.z) / 2 } : { x: 0, y: 0, z: 0 };
    const M = this.mitte;
    const hell = farben.loese("var(--accent-soft)");
    const akzent = farben.loese("var(--accent-strong)");
    const rand = farben.loese("var(--muted)");

    // ---------- Flächen: erst die deckenden, dann die durchscheinenden
    const fuellung = new Map<NetzFlaeche, [number, number, number, number]>();
    let nDeckend = 0;
    let nAlle = 0;
    for (const f of netz.flaechen) {
      const gewaehlt = f.id !== undefined && wahl.has(f.id);
      let [r, g, b] = farben.loese(f.f.fuellung);
      const a = farben.loese(f.f.fuellung)[3] * f.deckkraft;
      if (gewaehlt) {
        r += (hell[0] - r) * 0.7;
        g += (hell[1] - g) * 0.7;
        b += (hell[2] - b) * 0.7;
      }
      fuellung.set(f, [r / 255, g / 255, b / 255, a]);
      f.deckend = a >= 0.999;
      if (f.deckend) nDeckend += f.anzahl * 3;
      nAlle += f.anzahl * 3;
    }
    const fl = new Float32Array(nAlle * FL);
    let zDeckend = 0;
    let zDurch = nDeckend;
    this.durch = [];
    for (const f of netz.flaechen) {
      const farbe = fuellung.get(f)!;
      const n = f.anzahl * 3;
      let z = f.deckend ? zDeckend : zDurch;
      if (f.deckend) zDeckend += n;
      else {
        this.durch.push({ f, ab: zDurch, anzahl: n, weit: 0 });
        zDurch += n;
      }
      const quelle = f.ab * 9;
      for (let i = 0; i < n; i++, z++) {
        const k = z * FL;
        fl[k] = netz.orte[quelle + i * 3]! - M.x;
        fl[k + 1] = netz.orte[quelle + i * 3 + 1]! - M.y;
        fl[k + 2] = netz.orte[quelle + i * 3 + 2]! - M.z;
        fl[k + 3] = f.nx;
        fl[k + 4] = f.ny;
        fl[k + 5] = f.nz;
        fl[k + 6] = farbe[0];
        fl[k + 7] = farbe[1];
        fl[k + 8] = farbe[2];
        fl[k + 9] = farbe[3];
      }
    }
    this.nDeckend = nDeckend;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.flPuffer);
    gl.bufferData(gl.ARRAY_BUFFER, fl, gl.STATIC_DRAW);
    const nDurch = nAlle - nDeckend;
    this.sortierbar = this.lang32 || nAlle <= 65_535;
    this.index = this.lang32 ? new Uint32Array(nDurch) : new Uint16Array(this.sortierbar ? nDurch : 0);

    // ---------- Linien: Raster, Kanten deckend, Kanten durchscheinend, Linien der Szene
    const li: number[] = [];
    const strecke = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, c: RGBA, deck: number, breite: number, weg: number, versatz: number, kappe: number): void => {
      for (const [ende, seite] of ECKEN) {
        li.push(ax - M.x, ay - M.y, az - M.z, bx - M.x, by - M.y, bz - M.z, ende, seite, c[0] / 255, c[1] / 255, c[2] / 255, c[3] * deck, breite, weg, versatz, kappe);
      }
    };
    const bereich = (fuelle: () => void): Bereich => {
      const ab = li.length / LI;
      fuelle();
      return { ab, anzahl: li.length / LI - ab };
    };

    this.raster = bereich(() => {
      if (!box) return;
      const w = rasterWeite(box);
      const z = Math.min(0, box.min.z);
      const x0 = (Math.floor(box.min.x / w) - 1) * w;
      const x1 = (Math.ceil(box.max.x / w) + 1) * w;
      const y0 = (Math.floor(box.min.y / w) - 1) * w;
      const y1 = (Math.ceil(box.max.y / w) + 1) * w;
      const c = farben.loese("var(--line)");
      for (let x = x0; x <= x1 + 1e-6; x += w) strecke(x, y0, z, x, y1, z, c, 0.75, 1, -1, 0, 0);
      for (let y = y0; y <= y1 + 1e-6; y += w) strecke(x0, y, z, x1, y, z, c, 0.75, 1, -1, 0, 0);
    });
    const kanten = (deckend: boolean) => (): void => {
      for (const f of netz.flaechen) {
        if (f.deckend !== deckend) continue;
        const gewaehlt = f.id !== undefined && wahl.has(f.id);
        if (!gewaehlt && f.f.rand === "kein") continue;
        const c = gewaehlt ? akzent : f.f.rand ? farben.loese(f.f.rand) : rand;
        const deck = gewaehlt ? 1 : (f.f.rand ? 1 : 0.55) * f.deckkraft;
        const k = f.kanten;
        for (let i = 0; i < k.length; i += 6) strecke(k[i]!, k[i + 1]!, k[i + 2]!, k[i + 3]!, k[i + 4]!, k[i + 5]!, c, deck, gewaehlt ? 2 : 1, -1, gewaehlt ? 0.8 : 0.4, 0);
      }
    };
    this.kantenDeckend = bereich(kanten(true));
    this.kantenDurch = bereich(kanten(false));
    this.linien = bereich(() => {
      for (const durchgang of [0, 1]) {
        for (const s of netz.strecken) {
          const gewaehlt = !s.lot && s.id !== undefined && wahl.has(s.id);
          const breite = s.l.breite_px ?? 1.5;
          const deck = Math.min(1, Math.max(0, s.l.deckkraft ?? 1));
          const weg = s.l.gestrichelt ? s.weg : -1;
          // Erst der Schein der ausgewählten Linien, dann alle Linien selbst.
          if (durchgang === 0) {
            if (gewaehlt) strecke(s.a.x, s.a.y, s.a.z, s.b.x, s.b.y, s.b.z, akzent, 0.35, breite + 7, -1, 1, 0);
          } else {
            const kappe = s.l.gestrichelt || deck < 1 ? 0 : 1;
            strecke(s.a.x, s.a.y, s.a.z, s.b.x, s.b.y, s.b.z, farben.loese(s.l.farbe), deck, gewaehlt ? breite + 1 : breite, weg, 1.2, kappe);
          }
        }
      }
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.liPuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(li), gl.STATIC_DRAW);
    this.setzeBilder(netz.bilder);
  }

  /** Bildpuffer füllen, fehlende Texturen laden, nicht mehr gebrauchte freigeben. */
  private setzeBilder(bilder: readonly NetzBild[]): void {
    const gl = this.gl;
    const M = this.mitte;
    let n = 0;
    for (const b of bilder) n += b.orte.length / 3;
    const bi = new Float32Array(n * BI);
    this.bildTeile = [];
    let z = 0;
    for (const b of bilder) {
      const ecken = b.orte.length / 3;
      this.bildTeile.push({ url: b.b.url, ab: z, anzahl: ecken });
      for (let i = 0; i < ecken; i++, z++) {
        const k = z * BI;
        bi[k] = b.orte[i * 3]! - M.x;
        bi[k + 1] = b.orte[i * 3 + 1]! - M.y;
        bi[k + 2] = b.orte[i * 3 + 2]! - M.z;
        bi[k + 3] = b.uv[i * 2]!;
        bi[k + 4] = b.uv[i * 2 + 1]!;
        bi[k + 5] = b.deckkraft;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.biPuffer);
    gl.bufferData(gl.ARRAY_BUFFER, bi, gl.STATIC_DRAW);
    const gebraucht = new Set(bilder.map((b) => b.b.url));
    for (const [url, t] of this.texturen) {
      if (gebraucht.has(url)) continue;
      if (t.tex) gl.deleteTexture(t.tex);
      this.texturen.delete(url);
    }
    for (const url of gebraucht) if (!this.texturen.has(url)) this.ladeTextur(url);
  }

  private ladeTextur(url: string): void {
    const t: Textur = { tex: null, bereit: false };
    this.texturen.set(url, t);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      const gl = this.gl;
      // Inzwischen nicht mehr gebraucht oder Kontext neu eingerichtet: verwerfen.
      if (this.texturen.get(url) !== t || gl.isContextLost()) return;
      const max = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 2048;
      let quelle: TexImageSource = img;
      if (img.naturalWidth > max || img.naturalHeight > max) {
        const f = max / Math.max(img.naturalWidth, img.naturalHeight);
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.floor(img.naturalWidth * f));
        c.height = Math.max(1, Math.floor(img.naturalHeight * f));
        c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
        quelle = c;
      }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, quelle);
      // Beliebige Bildgröße (WebGL 1): ohne Mipmaps, Rand festhalten.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      t.tex = tex;
      t.bereit = true;
      this.beiBild();
    };
    img.onerror = () => {
      // Bild fehlt (z. B. freigegeben): die Fläche bleibt ohne Bild.
      t.bereit = true;
    };
    img.src = url;
  }

  /** Ein Bild zeichnen. `bp`/`hp` = Größe der Zeichenfläche in Gerätepixeln. */
  zeichne(netz: Netz, s: Sicht, bp: number, hp: number, dunkel: boolean): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    const c = this.leinwand;
    if (c.width !== bp || c.height !== hp) {
      c.width = bp;
      c.height = hp;
    }
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (netz.leer || !netz.box) return;

    // ---------- Abbildung: Welt (bezogen auf die Mitte) → Bild
    const M = this.mitte;
    const e = { x: s.auge.x - M.x, y: s.auge.y - M.y, z: s.auge.z - M.z };
    const b = netz.box;
    const w = rasterWeite(b);
    let fern = s.nah * 4;
    for (const x of [b.min.x - 2 * w, b.max.x + 2 * w]) {
      for (const y of [b.min.y - 2 * w, b.max.y + 2 * w]) {
        for (const z of [b.min.z, b.max.z]) fern = Math.max(fern, (x - s.auge.x) * s.vor.x + (y - s.auge.y) * s.vor.y + (z - s.auge.z) * s.vor.z);
      }
    }
    fern = fern * 1.02 + 10;
    const nah = s.nah;
    const A = (fern + nah) / (fern - nah);
    const B = (-2 * fern * nah) / (fern - nah);
    const sx = s.f / (s.b / 2);
    const sy = s.f / (s.h / 2);
    const re = s.rechts.x * e.x + s.rechts.y * e.y + s.rechts.z * e.z;
    const oe = s.oben.x * e.x + s.oben.y * e.y + s.oben.z * e.z;
    const ve = s.vor.x * e.x + s.vor.y * e.y + s.vor.z * e.z;
    // Spaltenweise, wie WebGL es erwartet
    const mvp = new Float32Array([
      sx * s.rechts.x, sy * s.oben.x, A * s.vor.x, s.vor.x,
      sx * s.rechts.y, sy * s.oben.y, A * s.vor.y, s.vor.y,
      sx * s.rechts.z, sy * s.oben.z, A * s.vor.z, s.vor.z,
      -sx * re, -sy * oe, -A * ve + B, -ve,
    ]);

    const linien = (teil: Bereich): void => {
      if (teil.anzahl === 0) return;
      const p = this.linie;
      gl.useProgram(p.p);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.liPuffer);
      this.zeiger(p, [["a_a", 3], ["a_b", 3], ["a_ecke", 2], ["a_farbe", 4], ["a_art", 4]], LI);
      gl.uniformMatrix4fv(p.uniform.u_mvp!, false, mvp);
      gl.uniform2f(p.uniform.u_bild!, s.b, s.h);
      gl.uniform1f(p.uniform.u_nah!, nah);
      gl.uniform1f(p.uniform.u_zA!, A);
      gl.uniform1f(p.uniform.u_zB!, B);
      gl.uniform1f(p.uniform.u_f!, s.f);
      gl.uniform1f(p.uniform.u_dpr!, bp / Math.max(1, s.b));
      gl.drawArrays(gl.TRIANGLES, teil.ab, teil.anzahl);
    };
    const flaechen = (): void => {
      const p = this.flaeche;
      gl.useProgram(p.p);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.flPuffer);
      this.zeiger(p, [["a_ort", 3], ["a_normale", 3], ["a_farbe", 4]], FL);
      gl.uniformMatrix4fv(p.uniform.u_mvp!, false, mvp);
      gl.uniform3f(p.uniform.u_auge!, e.x, e.y, e.z);
      gl.uniform3f(p.uniform.u_licht!, LICHT.x, LICHT.y, LICHT.z);
      gl.uniform1f(p.uniform.u_dunkel!, dunkel ? 1 : 0);
    };

    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthFunc(gl.LEQUAL);

    // 1. Raster
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    linien(this.raster);

    // 2. Deckende Flächen
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
    if (this.nDeckend > 0) {
      flaechen();
      gl.drawArrays(gl.TRIANGLES, 0, this.nDeckend);
    }

    // 3. Kanten der deckenden Flächen
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    linien(this.kantenDeckend);

    // 4. Durchscheinende Flächen von hinten nach vorn, dann ihre Kanten
    if (this.durch.length > 0) {
      flaechen();
      if (this.sortierbar) {
        for (const d of this.durch) d.weit = Math.hypot(d.f.mitte.x - s.auge.x, d.f.mitte.y - s.auge.y, d.f.mitte.z - s.auge.z);
        this.durch.sort((p, q) => q.weit - p.weit || p.f.nr - q.f.nr);
        let z = 0;
        for (const d of this.durch) for (let i = 0; i < d.anzahl; i++) this.index[z++] = d.ab + i;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ixPuffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.index, gl.DYNAMIC_DRAW);
        gl.drawElements(gl.TRIANGLES, z, this.lang32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
      } else {
        // Sehr große Szene ohne 32-Bit-Indizes: in der Reihenfolge der Szene.
        let n = 0;
        for (const d of this.durch) n += d.anzahl;
        gl.drawArrays(gl.TRIANGLES, this.nDeckend, n);
      }
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    linien(this.kantenDurch);

    // 5. Bilder auf Flächen
    if (this.bildTeile.some((b) => this.texturen.get(b.url)?.tex)) {
      const p = this.bildProg;
      gl.useProgram(p.p);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.biPuffer);
      this.zeiger(p, [["a_ort", 3], ["a_uv", 2], ["a_deck", 1]], BI);
      gl.uniformMatrix4fv(p.uniform.u_mvp!, false, mvp);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(p.uniform.u_bild!, 0);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-1, -2);
      for (const b of this.bildTeile) {
        const t = this.texturen.get(b.url);
        if (!t?.tex) continue;
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.drawArrays(gl.TRIANGLES, b.ab, b.anzahl);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    // 6. Linien der Szene
    linien(this.linien);
    gl.depthMask(true);
  }

  private zeiger(p: Programm, felder: readonly (readonly [string, number])[], schritt: number): void {
    const gl = this.gl;
    let ab = 0;
    for (let i = 0; i < 5; i++) {
      const feld = felder[i];
      if (!feld) {
        gl.disableVertexAttribArray(i);
        continue;
      }
      const ort = p.attribute[feld[0]]!;
      gl.enableVertexAttribArray(ort);
      gl.vertexAttribPointer(ort, feld[1], gl.FLOAT, false, schritt * 4, ab * 4);
      ab += feld[1];
    }
  }

  get verloren(): boolean {
    return this.gl.isContextLost();
  }
}

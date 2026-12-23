// Diseños de las gift cards: 180 × 116 mm, dibujadas sobre una base de 680 × 440.
// Acá va el dibujo (SVG) y dónde cae cada dato; los textos y las barras los pone dibujar.ts.
// Para sumar un diseño: agregarlo a DISENOS. Se van intercalando solos, en este orden.

export const ANCHO = 680, ALTO = 440;
const ROJO = "#e8444b", AMARILLO = "#ffe500", CELESTE = "#00cccb", TINTA = "#1f2a44", BLANCO = "#fff";

type Texto = { lineas: string[]; x: number; y: number; tam: number; color?: string; centro?: boolean };
export type Diseno = {
  id: string; nombre: string;
  arte: string;                                       // SVG, sin textos
  logo: { x: number; y: number; ancho: number };
  titulo: Texto; sub?: Texto;
  campos: { x: number; y: number; ancho: number };    // Para, De parte de, Vale por, Válida hasta
  barras: { x: number; y: number; ancho: number; alto: number };
  pie: { x: number; y: number; color?: string };
};

const estrella = (x: number, y: number, r: number, color: string, borde = "none") => {
  const p = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5 + 0.15, q = i % 2 ? r * 0.45 : r;
    return `${(x + q * Math.cos(a)).toFixed(1)},${(y + q * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
  return `<polygon points="${p}" fill="${color}" stroke="${borde}" stroke-width="3" stroke-linejoin="round"/>`;
};
const globo = (x: number, y: number, r: number, color: string, xe: number, ye: number) =>
  `<path d="M${x} ${y + r * 1.25} Q${x + 18} ${(y + r + ye) / 2} ${xe} ${ye}" fill="none" stroke="${TINTA}" stroke-width="2.5"/>` +
  `<path d="M${x - 7} ${y + r * 1.38} L${x} ${y + r * 1.17} L${x + 7} ${y + r * 1.38} Z" fill="${color}" stroke="${TINTA}" stroke-width="3" stroke-linejoin="round"/>` +
  `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 1.2}" fill="${color}" stroke="${TINTA}" stroke-width="3"/>` +
  `<path d="M${x - r * 0.55} ${y - r * 0.35} Q${x - r * 0.45} ${y - r * 0.8} ${x - r * 0.05} ${y - r * 0.88}" fill="none" stroke="${color === BLANCO ? TINTA : BLANCO}" stroke-width="4" stroke-linecap="round"/>`;
const regalo = (x: number, y: number, caja: string, cinta: string) =>
  `<g stroke="${TINTA}" stroke-width="3.5" stroke-linejoin="round"><rect x="${x}" y="${y + 22}" width="84" height="60" fill="${caja}"/><rect x="${x - 6}" y="${y}" width="96" height="24" rx="4" fill="${caja}"/>` +
  `<rect x="${x + 34}" y="${y}" width="16" height="82" fill="${cinta}"/><path d="M${x + 42} ${y} C${x + 10} ${y - 34} ${x + 2} ${y - 4} ${x + 42} ${y} C${x + 82} ${y - 34} ${x + 90} ${y - 4} ${x + 42} ${y} Z" fill="${cinta}"/></g>`;
/** Bonete de cumpleaños apoyado en (x, y), inclinado. */
const bonete = (x: number, y: number, giro: number, color: string, raya: string, pompon: string, escala = 1) =>
  `<g transform="translate(${x} ${y}) rotate(${giro}) scale(${escala})" stroke="${TINTA}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"><path d="M-32 0 L0 -66 L32 0 Q0 -14 -32 0 Z" fill="${color}"/><path d="M-14 -32 L15 -32 M-22 -17 L24 -17" stroke="${raya}" stroke-width="5"/><circle cx="0" cy="-66" r="9" fill="${pompon}"/></g>`;
/** Varias formas como una sola figura: el borde queda solo por fuera. */
const figura = (formas: string, borde = 9) => `<g stroke="${TINTA}" stroke-width="${borde}" stroke-linejoin="round" stroke-linecap="round">${formas}</g><g>${formas}</g>`;

/** El patito, mirando a la izquierda, en una caja de 240 × 270. */
const pato = (cuerpo: string, ala: string) =>
  figura(`<path d="M58 176 C44 236 88 260 138 258 C196 256 226 222 228 160 C206 178 184 176 164 164 C140 150 74 150 58 176 Z" fill="${cuerpo}"/><circle cx="98" cy="120" r="54" fill="${cuerpo}"/>`) +
  `<g stroke="${TINTA}" stroke-width="4.5" stroke-linejoin="round" stroke-linecap="round"><path d="M112 196 C126 180 172 186 192 198 C182 230 134 238 112 196 Z" fill="${ala}"/>` +
  `<path d="M54 118 C34 112 14 118 8 130 C20 146 44 146 58 138 Z" fill="#ff8a1f"/><path d="M10 130 Q34 132 54 128" fill="none"/>` +
  `<path d="M66 76 L112 8 L138 84 Q102 60 66 76 Z" fill="${ROJO}"/><path d="M88 46 L124 46 M78 60 L130 63" stroke="${BLANCO}" stroke-width="6"/><circle cx="112" cy="10" r="10" fill="${CELESTE}"/></g>` +
  `<circle cx="82" cy="108" r="7.5" fill="${TINTA}"/><circle cx="79.5" cy="105" r="2.5" fill="#fff"/>`;

const fondo = (color: string) => `<rect width="${ANCHO}" height="${ALTO}" fill="${color}"/>`;
const ojo = (x: number, y: number, r = 6.5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${TINTA}"/><circle cx="${x - r / 3}" cy="${y - r / 3}" r="${r / 3}" fill="#fff"/>`;

type Base = { id: string; nombre: string; titulo: string; tam?: number; fondo: string; arte: string };
/** Dibujo a la izquierda (0 a 285) y los datos en un cuadro blanco a la derecha. */
const datosDerecha = (d: Base & { sub: string }): Diseno => ({
  id: d.id, nombre: d.nombre,
  arte: `${fondo(d.fondo)}${d.arte}<rect x="290" y="22" width="366" height="396" rx="22" fill="#fff"/>`,
  logo: { x: 48, y: 10, ancho: 166 },
  titulo: { lineas: [d.titulo], x: 312, y: 40, tam: d.tam ?? 38 }, sub: { lineas: [d.sub], x: 312, y: 86, tam: 17 },
  campos: { x: 312, y: 118, ancho: 322 }, barras: { x: 306, y: 318, ancho: 210, alto: 50 }, pie: { x: 530, y: 319 },
});
/** Datos a la izquierda y el dibujo a la derecha (405 a 680). */
const datosIzquierda = (d: Base & { colorTitulo?: string; colorPie?: string }): Diseno => ({
  id: d.id, nombre: d.nombre,
  arte: `${fondo(d.fondo)}${d.arte}<rect x="26" y="74" width="370" height="212" rx="20" fill="#fff"/><rect x="26" y="342" width="234" height="78" rx="10" fill="#fff"/>`,
  logo: { x: 456, y: 14, ancho: 166 },
  titulo: { lineas: [d.titulo], x: 28, y: 24, tam: d.tam ?? 37, color: d.colorTitulo },
  campos: { x: 46, y: 88, ancho: 330 }, barras: { x: 38, y: 349, ancho: 210, alto: 46 }, pie: { x: 276, y: 348, color: d.colorPie },
});

const vela = (x: number, y: number, color: string) =>
  `<g stroke="${TINTA}" stroke-width="3.5" stroke-linejoin="round"><rect x="${x - 6}" y="${y}" width="12" height="40" rx="3" fill="${color}"/><path d="M${x} ${y - 30} Q${x + 14} ${y - 10} ${x} ${y - 4} Q${x - 14} ${y - 10} ${x} ${y - 30} Z" fill="#ffb21f"/></g>`;
/** Un piso de torta con el baño chorreado. */
const piso = (x: number, y: number, w: number, h: number, masa: string, bano: string) => {
  const n = Math.round(w / 32), a = w / n;
  let chorro = "";
  for (let i = 0; i < n; i++) chorro += `a${a / 2} ${i % 2 ? 15 : 24} 0 0 1 ${-a} 0 `;
  return `<g stroke="${TINTA}" stroke-width="4" stroke-linejoin="round"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${masa}"/><path d="M${x} ${y + 12} Q${x} ${y} ${x + 12} ${y} H${x + w - 12} Q${x + w} ${y} ${x + w} ${y + 12} V${y + 26} ${chorro}Z" fill="${bano}"/></g>`;
};
const nube = (x: number, y: number, e = 1) => `<g transform="translate(${x} ${y}) scale(${e})">${figura(`<circle cx="0" cy="0" r="24" fill="#fff"/><circle cx="30" cy="-14" r="30" fill="#fff"/><circle cx="62" cy="0" r="24" fill="#fff"/><rect x="0" y="-4" width="62" height="28" fill="#fff"/>`, 8)}</g>`;

export const DISENOS: Diseno[] = [
  datosDerecha({
    id: "globos", nombre: "Globos", titulo: "¡Feliz cumple!", sub: "Gift card para elegir lo que más te guste", fondo: "#bdeaf3",
    arte: globo(78, 196, 44, BLANCO, 140, 440) + globo(212, 206, 42, CELESTE, 140, 440) + globo(145, 162, 54, ROJO, 140, 440) + globo(96, 300, 30, AMARILLO, 140, 440) + globo(196, 310, 30, ROJO, 140, 440) +
      estrella(30, 120, 14, AMARILLO, TINTA) + estrella(258, 120, 13, ROJO, TINTA) + estrella(34, 372, 13, CELESTE, TINTA) + estrella(252, 392, 15, AMARILLO, TINTA),
  }),
  datosIzquierda({
    id: "patito", nombre: "Patito", titulo: "¡Vale por un regalo!", fondo: AMARILLO, tam: 36,
    arte: `<rect y="332" width="${ANCHO}" height="108" fill="${CELESTE}"/><g transform="translate(402 92) scale(1.133)">${pato(BLANCO, "#dff6f6")}</g>` +
      estrella(424, 66, 16, ROJO) + estrella(650, 120, 20, CELESTE) + estrella(410, 196, 11, CELESTE) + estrella(646, 40, 11, ROJO),
  }),
  {
    id: "boleto", nombre: "Boleto",
    arte: `${fondo(BLANCO)}<rect x="4.5" y="4.5" width="671" height="431" rx="22" fill="none" stroke="${ROJO}" stroke-width="9"/><path d="M422 14 V426" stroke="${ROJO}" stroke-width="4" stroke-dasharray="4 7"/>` +
      `<circle cx="422" cy="0" r="18" fill="#fff" stroke="${ROJO}" stroke-width="9"/><circle cx="422" cy="440" r="18" fill="#fff" stroke="${ROJO}" stroke-width="9"/>` +
      regalo(560, 58, AMARILLO, ROJO) + estrella(468, 70, 17, CELESTE) + estrella(520, 126, 12, ROJO) + estrella(466, 136, 10, AMARILLO, TINTA),
    logo: { x: 30, y: 28, ancho: 170 },
    titulo: { lineas: ["Gift card"], x: 309, y: 44, tam: 36, color: "#c8243a", centro: true },
    sub: { lineas: ["Para abrir", "con ganas"], x: 547, y: 172, tam: 27, centro: true },
    campos: { x: 34, y: 122, ancho: 362 }, barras: { x: 442, y: 250, ancho: 210, alto: 62 }, pie: { x: 34, y: 338 },
  },
  datosDerecha({
    id: "torta", nombre: "Torta", titulo: "¡Que los cumplas!", tam: 34, sub: "Gift card para elegir tu regalo", fondo: "#ffcfd9",
    arte: vela(102, 172, CELESTE) + vela(142, 160, AMARILLO) + vela(182, 172, ROJO) + piso(76, 208, 134, 82, BLANCO, CELESTE) + piso(40, 290, 206, 98, AMARILLO, ROJO) +
      `<rect x="18" y="386" width="250" height="18" rx="9" fill="#fff" stroke="${TINTA}" stroke-width="4"/>` +
      estrella(34, 168, 15, AMARILLO, TINTA) + estrella(252, 176, 16, CELESTE, TINTA) + estrella(42, 246, 11, ROJO, TINTA) + estrella(246, 252, 11, BLANCO, TINTA),
  }),
  datosIzquierda({
    id: "cohete", nombre: "Cohete", titulo: "¡3, 2, 1... a jugar!", fondo: "#253064", colorTitulo: BLANCO, colorPie: BLANCO,
    arte: `<circle cx="620" cy="384" r="66" fill="#8f7be8" stroke="${TINTA}" stroke-width="4"/><circle cx="600" cy="362" r="12" fill="#7661d6"/><circle cx="640" cy="390" r="16" fill="#7661d6"/>` +
      `<g stroke="${TINTA}" stroke-width="4"><circle cx="446" cy="168" r="24" fill="${AMARILLO}"/><ellipse cx="446" cy="168" rx="40" ry="9" transform="rotate(-18 446 168)" fill="none" stroke="#ff8a1f" stroke-width="6"/></g>` +
      `<g transform="translate(545 262) rotate(24)" stroke="${TINTA}" stroke-width="4.5" stroke-linejoin="round"><path d="M-22 84 Q-30 120 0 150 Q30 120 22 84 Z" fill="#ff8a1f"/><path d="M-11 84 Q-14 106 0 124 Q14 106 11 84 Z" fill="${AMARILLO}"/>` +
      `<path d="M-36 30 L-68 76 L-62 98 L-28 82 Z M36 30 L68 76 L62 98 L28 82 Z" fill="${CELESTE}"/><path d="M-30 86 C-52 30 -46 -56 0 -112 C46 -56 52 30 30 86 Z" fill="#fff"/><path d="M-31 -56 C-22 -80 -12 -97 0 -112 C12 -97 22 -80 31 -56 Q0 -44 -31 -56 Z" fill="${ROJO}"/>` +
      `<circle cx="0" cy="-8" r="23" fill="#bdeaf3"/><path d="M-36 58 Q0 70 36 58" fill="none" stroke="${ROJO}" stroke-width="7"/></g>` +
      estrella(420, 268, 11, BLANCO) + estrella(656, 130, 14, AMARILLO) + estrella(652, 238, 9, BLANCO) + estrella(440, 396, 13, AMARILLO) + estrella(500, 126, 8, BLANCO),
  }),
  datosDerecha({
    id: "dino", nombre: "Dinosaurio", titulo: "¡Un regalo gigante!", tam: 32, sub: "Gift card para elegir lo que más te guste", fondo: "#ffe9a8",
    arte: `<path d="M0 392 Q140 368 290 392 V440 H0 Z" fill="#9ad97b"/>` +
      figura(`<path d="M70 318 C46 268 46 220 52 184 L104 184 C102 232 118 262 156 270 Z" fill="#5cc6a1"/><ellipse cx="152" cy="322" rx="90" ry="58" fill="#5cc6a1"/><ellipse cx="66" cy="178" rx="48" ry="33" fill="#5cc6a1"/><path d="M214 288 C250 300 268 330 272 372 C244 366 216 358 196 346 Z" fill="#5cc6a1"/>` +
        `<rect x="84" y="340" width="36" height="66" rx="13" fill="#5cc6a1"/><rect x="180" y="340" width="36" height="66" rx="13" fill="#5cc6a1"/>`) +
      `<g fill="#36a07c"><circle cx="150" cy="300" r="13"/><circle cx="190" cy="316" r="10"/><circle cx="166" cy="336" r="8"/><circle cx="88" cy="246" r="8"/><circle cx="78" cy="222" r="5"/></g>` +
      `<ellipse cx="40" cy="190" rx="9" ry="6" fill="#ff9aa8"/>${ojo(56, 170)}<path d="M26 184 Q44 202 66 194" fill="none" stroke="${TINTA}" stroke-width="4" stroke-linecap="round"/>` +
      bonete(82, 152, 14, ROJO, BLANCO, CELESTE, 0.8) + globo(218, 168, 34, ROJO, 262, 344) + estrella(150, 154, 13, CELESTE, TINTA) + estrella(156, 226, 10, BLANCO, TINTA) + estrella(26, 118, 12, ROJO, TINTA),
  }),
  datosIzquierda({
    id: "arcoiris", nombre: "Arcoíris", titulo: "¡A puro color!", fondo: "#bfe9fb",
    arte: `<path d="M405 440 V404 Q540 372 680 404 V440 Z" fill="#9ad97b"/>` +
      [[118, ROJO], [100, "#ff8a1f"], [82, AMARILLO], [64, "#6fcf6a"], [46, CELESTE]].map(([r, c]) => `<path d="M${542 - Number(r)} 330 A${r} ${r} 0 0 1 ${542 + Number(r)} 330" fill="none" stroke="${c}" stroke-width="18.5"/>`).join("") +
      `<path d="M415 330 A127 127 0 0 1 669 330 M505 330 A37 37 0 0 1 579 330" fill="none" stroke="${TINTA}" stroke-width="4"/>` +
      nube(424, 338, 0.95) + nube(600, 338, 0.95) + `<g transform="translate(498 292) scale(.42)">${pato(AMARILLO, "#ffc800")}</g>` +
      estrella(420, 180, 14, AMARILLO, TINTA) + estrella(656, 168, 13, ROJO, TINTA) + estrella(540, 172, 11, BLANCO, TINTA),
  }),
  datosDerecha({
    id: "osito", nombre: "Osito", titulo: "Un mimo para vos", tam: 35, sub: "Gift card de juguetes y pañalera", fondo: "#c8f0e4",
    arte: figura(`<circle cx="88" cy="164" r="24" fill="#c98b52"/><circle cx="196" cy="164" r="24" fill="#c98b52"/><ellipse cx="142" cy="348" rx="76" ry="68" fill="#c98b52"/><circle cx="82" cy="400" r="28" fill="#c98b52"/><circle cx="202" cy="400" r="28" fill="#c98b52"/>`) +
      `<circle cx="88" cy="164" r="12" fill="#f3cfa0"/><circle cx="196" cy="164" r="12" fill="#f3cfa0"/>` + figura(`<ellipse cx="142" cy="218" rx="78" ry="68" fill="#c98b52"/>`) +
      `<ellipse cx="142" cy="240" rx="36" ry="27" fill="#f3cfa0"/><ellipse cx="142" cy="228" rx="11" ry="8" fill="${TINTA}"/><path d="M142 236 V244 M128 246 Q142 260 156 246" fill="none" stroke="${TINTA}" stroke-width="4" stroke-linecap="round"/>` +
      ojo(110, 206, 7) + ojo(174, 206, 7) + `<g fill="#ff9aa8"><ellipse cx="90" cy="232" rx="11" ry="7"/><ellipse cx="194" cy="232" rx="11" ry="7"/></g>` +
      `<g fill="#f3cfa0" stroke="${TINTA}" stroke-width="3.5"><circle cx="80" cy="402" r="13"/><circle cx="204" cy="402" r="13"/></g>` + regalo(100, 318, ROJO, AMARILLO) +
      figura(`<circle cx="86" cy="344" r="18" fill="#c98b52"/><circle cx="198" cy="344" r="18" fill="#c98b52"/>`, 7) +
      estrella(28, 158, 13, AMARILLO, TINTA) + estrella(256, 150, 14, ROJO, TINTA) + estrella(26, 300, 11, BLANCO, TINTA) + estrella(258, 296, 12, CELESTE, TINTA),
  }),
];

export const disenoPorId = (id: string): Diseno => DISENOS.find((d) => d.id === id) ?? DISENOS[0]!;

/** Los próximos diseños para una tanda: siguen después del último que se usó y no se repiten hasta dar la vuelta. */
export function disenosIntercalados(cantidad: number, ultimo: string | null | undefined): string[] {
  const desde = DISENOS.findIndex((d) => d.id === ultimo) + 1; // si no está, arranca por el primero
  return Array.from({ length: cantidad }, (_, i) => DISENOS[(desde + i) % DISENOS.length]!.id);
}

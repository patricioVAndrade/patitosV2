// Códigos de barras EAN-13: dígito verificador, validación y el dibujo de las barras.
// (El código interno de los artículos sin código de fábrica lo arma la base: «20» + número del PB.)

/** Dígito verificador de los primeros 12 números. */
export function digitoEan13(doce: string): number {
  if (!/^\d{12}$/.test(doce)) throw new Error("Se necesitan 12 números");
  const suma = [...doce].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return (10 - (suma % 10)) % 10;
}

/**
 * ¿Es un código de barras de producto que cierra con su dígito verificador? (EAN-8, UPC-A de 12,
 * EAN-13 o GTIN-14: todos usan la misma cuenta). Sirve para descartar números mal leídos de una foto:
 * si se cambia, falta o sobra un número, casi nunca cierra.
 */
export function codigoBarrasValido(codigo: string): boolean {
  if (!/^(\d{8}|\d{12,14})$/.test(codigo)) return false;
  const cuerpo = codigo.slice(0, -1);
  // desde la derecha: ×3, ×1, ×3…
  const suma = [...cuerpo].reverse().reduce((s, d, i) => s + Number(d) * (i % 2 ? 1 : 3), 0);
  return (10 - (suma % 10)) % 10 === Number(codigo.at(-1));
}

export function esEan13(codigo: string): boolean {
  return /^\d{13}$/.test(codigo) && digitoEan13(codigo.slice(0, 12)) === Number(codigo[12]);
}

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
// qué tabla (L o G) usa cada uno de los 6 números de la izquierda, según el primer número
const PARIDAD = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/** Las 95 franjas del código («1» = barra negra), con las guardas al principio, medio y final. */
export function franjasEan13(codigo: string): string {
  if (!esEan13(codigo)) throw new Error(`Código EAN-13 inválido: ${codigo}`);
  const d = [...codigo].map(Number);
  const paridad = PARIDAD[d[0]!]!;
  let s = "101";
  for (let i = 1; i <= 6; i++) s += (paridad[i - 1] === "L" ? L : G)[d[i]!]!;
  s += "01010";
  for (let i = 7; i <= 12; i++) s += R[d[i]!]!;
  return s + "101";
}

/** Las barras como tramos [desde, ancho] en módulos, para dibujarlas como rectángulos. */
export function barrasEan13(codigo: string): [number, number][] {
  const f = franjasEan13(codigo);
  const tramos: [number, number][] = [];
  for (let i = 0; i < f.length; i++) {
    if (f[i] !== "1") continue;
    const desde = i;
    while (f[i + 1] === "1") i++;
    tramos.push([desde, i - desde + 1]);
  }
  return tramos;
}

// Código de barras Code 128 (juego B: letras y números). Lo leen los lectores del local y la cámara.
// Se usa en las gift cards, que llevan letras; las etiquetas de artículos usan EAN-13 (ean13.ts).

// Ancho de cada barra y espacio, empezando por barra. Orden del estándar: valores 0 a 105.
const DIBUJOS = ("212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 " +
  "223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 " +
  "132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 " +
  "312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 " +
  "241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 " +
  "411311 113141 114131 311141 411131 211412 211214 211232").split(" ");
const INICIO_B = 104;
const FIN = "2331112";

/** Las barras negras como [desde, ancho] en módulos, y cuántos módulos ocupa (sin el margen blanco: dejar 10 por lado). */
export function barrasCode128(texto: string): { barras: [number, number][]; modulos: number } {
  const valores = [...texto].map((c) => {
    const v = c.charCodeAt(0) - 32;
    if (v < 0 || v > 94) throw new Error("El código tiene un carácter que no se puede imprimir");
    return v;
  });
  const control = (INICIO_B + valores.reduce((s, v, i) => s + v * (i + 1), 0)) % 103;
  const anchos = [INICIO_B, ...valores, control].map((v) => DIBUJOS[v]!).join("") + FIN;
  const barras: [number, number][] = [];
  let x = 0;
  [...anchos].forEach((a, i) => { if (i % 2 === 0) barras.push([x, Number(a)]); x += Number(a); });
  return { barras, modulos: x };
}

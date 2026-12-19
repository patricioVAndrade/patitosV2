// Buscar en la web de DyG un artículo nuestro por su nombre, aunque el código haya cambiado o se lo hayamos
// sacado al nombre. La búsqueda de DyG encuentra un pedazo de texto seguido («JULIANA» sí, «JULIANA ASPIRADORA»
// no si en DyG dice «JULIANA MI PRIMERA ASPIRADORA»), así que se busca palabra por palabra y después se ordena
// por parecido.
import { limpio } from "@/lib/parecidos";
import { palabrasDe, parecido } from "./cruce";
import type { ArticuloDyg } from "./dyg";

/** Palabras que aparecen en casi todo y no sirven para buscar. */
const GENERICAS = new Set([
  "caja", "bolsa", "blister", "set", "juego", "surtido", "surtidos", "modelos", "modelo", "colores", "color", "accesorios",
  "acc", "pila", "pilas", "luz", "sonido", "nene", "nena", "ninos", "infantil", "chico", "grande", "mini", "x1", "x2", "x3",
]);

/** Hasta `cuantas` palabras para buscar en DyG: primero los modelos (letras y números), después las más largas. */
export function terminosDyg(nombre: string, cuantas = 3): string[] {
  // se busca la palabra como está escrita (con la Ñ): «UÑAS», no «UNAS»
  const escrita = new Map(nombre.toUpperCase().split(/[^A-Z0-9ÑÁÉÍÓÚÜ]+/).filter(Boolean).map((t) => [limpio(t), t] as const));
  const valor = (p: string) => (/\d/.test(p) && /[a-zñ]/.test(p) ? 100 : 0) + (/^\d{4,}$/.test(p) ? 50 : 0) + p.length;
  return palabrasDe(nombre)
    .filter((p) => !GENERICAS.has(p) && (p.length >= 4 || (/\d/.test(p) && p.length >= 3)))
    .sort((a, b) => valor(b) - valor(a))
    .slice(0, cuantas)
    .map((p) => escrita.get(p) ?? p.toUpperCase());
}

export type CandidatoDyg = { art: ArticuloDyg; puntaje: number; mismoCodigo: boolean };

/** Los más parecidos por nombre (con foto), sin repetir; el del mismo código va siempre si tiene foto. */
export function candidatosDyg(
  nombre: string,
  encontrados: ArticuloDyg[],
  porCodigo: ArticuloDyg | null,
  cuantos = 3,
  minimo = 0.35,
): CandidatoDyg[] {
  const mias = palabrasDe(nombre);
  const vistos = new Map<string, CandidatoDyg>();
  if (porCodigo?.fotos.length) vistos.set(porCodigo.codigo, { art: porCodigo, puntaje: parecido(mias, palabrasDe(porCodigo.nombre)), mismoCodigo: true });
  for (const a of encontrados) {
    if (!a.fotos.length || vistos.has(a.codigo)) continue;
    const puntaje = parecido(mias, palabrasDe(a.nombre));
    if (puntaje >= minimo) vistos.set(a.codigo, { art: a, puntaje, mismoCodigo: false });
  }
  return [...vistos.values()]
    .sort((x, y) => y.puntaje - x.puntaje || Number(y.mismoCodigo) - Number(x.mismoCodigo))
    .slice(0, cuantos);
}

/** El que se puede elegir solo: mismo código con nombre parecido, o el nombre casi igual y bien por encima del segundo. */
export function elegidoSolo(c: CandidatoDyg[]): CandidatoDyg | null {
  const conCodigo = c.find((x) => x.mismoCodigo && x.puntaje >= 0.5);
  if (conCodigo) return conCodigo;
  const [a, b] = c;
  return a && a.puntaje >= 0.85 && (!b || a.puntaje - b.puntaje >= 0.1) ? a : null;
}

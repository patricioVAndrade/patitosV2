// Fiados: nombres casi iguales (para no abrirle dos cuentas a la misma persona), avisos y recordatorio.
import { distancia, limpio } from "./parecidos";
import { moneda } from "./formato";
import type { PersonaFiado } from "./supabase/database.types";

const DIA = 24 * 3600_000;
const VACIAS = new Set(["de", "del", "la", "las", "los", "y"]);

/** Palabras del nombre como suenan: sin tildes ni h, b = v, s = z = c (ce, ci), y = ll, sin letras dobles. */
function comoSuena(nombre: string): string[] {
  return limpio(nombre).split(" ").filter((p) => p.length > 1 && !VACIAS.has(p)).map((p) =>
    p.replace(/ch/g, "x").replace(/h/g, "").replace(/v/g, "b").replace(/z/g, "s").replace(/c(?=[ei])/g, "s").replace(/qu|k/g, "c")
      .replace(/ll/g, "y").replace(/i$/, "y").replace(/(.)\1+/g, "$1"));
}

function mismaPalabra(a: string, b: string): boolean {
  const corto = Math.min(a.length, b.length);
  // en las cortas la inicial tiene que coincidir: «Sosa» y «Rosa» son otra familia
  return a === b || (corto >= 4 && (corto >= 6 || a[0] === b[0]) && distancia(a, b) <= (corto >= 7 ? 2 : 1));
}

const soloNumeros = (t: string | null | undefined) => (t ?? "").replace(/\D/g, "");

export type Parecida<T> = { persona: T; casiIgual: boolean; motivo: string };

/**
 * Las cuentas que pueden ser la misma persona. «casiIgual»: todas las palabras coinciden (aunque cambie el
 * orden o alguna letra) o tiene el mismo teléfono: hay que confirmar que es otra. Si no, coincide en parte
 * («María Gómez» y «María Laura Gómez»): solo se avisa.
 */
export function personasParecidas<T extends Pick<PersonaFiado, "id" | "nombre" | "telefono">>(
  nombre: string, telefono: string, personas: T[], menos?: number,
): Parecida<T>[] {
  const mias = comoSuena(nombre);
  const tel = soloNumeros(telefono).slice(-8);
  const res: Parecida<T>[] = [];
  for (const persona of personas) {
    if (persona.id === menos) continue;
    if (tel.length >= 6 && soloNumeros(persona.telefono).endsWith(tel)) {
      res.push({ persona, casiIgual: true, motivo: "tiene el mismo teléfono" });
      continue;
    }
    const libres = comoSuena(persona.nombre);
    const total = libres.length;
    let iguales = 0;
    for (const p of mias) {
      const i = libres.findIndex((l) => mismaPalabra(p, l));
      if (i >= 0) { iguales++; libres.splice(i, 1); }
    }
    if (!iguales) continue;
    if (iguales === mias.length && iguales === total) res.push({ persona, casiIgual: true, motivo: "el nombre es casi igual" });
    else if (iguales === Math.min(mias.length, total)) res.push({ persona, casiIgual: false, motivo: "el nombre coincide en parte" });
  }
  return res.sort((a, b) => Number(b.casiIgual) - Number(a.casiIgual));
}

/** ¿La persona aparece al buscar? Por nombre, nota o teléfono. */
export function coincide(p: Pick<PersonaFiado, "nombre" | "nota" | "telefono">, busqueda: string): boolean {
  const q = limpio(busqueda);
  if (!q) return true;
  const numeros = soloNumeros(busqueda);
  if (numeros.length >= 3 && !/[a-z]/.test(q)) return soloNumeros(p.telefono).includes(numeros);
  const texto = limpio(`${p.nombre} ${p.nota ?? ""}`);
  return q.split(" ").every((w) => texto.includes(w));
}

export const diasQueDebe = (p: Pick<PersonaFiado, "desde">, ahora = Date.now()) =>
  p.desde ? Math.max(0, Math.floor((ahora - new Date(p.desde).getTime()) / DIA)) : 0;

/** Debe hace más de lo permitido. */
export const atrasada = (p: PersonaFiado, dias: number, ahora = Date.now()) => p.saldo > 0 && diasQueDebe(p, ahora) >= dias;
export const pospuesta = (p: PersonaFiado, ahora = Date.now()) => !!p.avisar_desde && new Date(p.avisar_desde).getTime() > ahora;

/** «0358 15-4000001», «3582 43-2556» → «5493584000001» (celular argentino para wa.me); null si no parece un teléfono. */
export function telefonoWhatsApp(telefono: string | null): string | null {
  let n = soloNumeros(telefono);
  if (n.startsWith("549") && n.length === 13) return n;
  if (n.startsWith("54") && n.length >= 12) n = n.slice(2);
  if (n.startsWith("0")) n = n.slice(1);
  // el 15 va después de la característica (2 a 4 números)
  if (n.length === 12) for (const c of [4, 3, 2]) if (n.slice(c, c + 2) === "15") { n = n.slice(0, c) + n.slice(c + 2); break; }
  return n.length === 10 ? `549${n}` : null;
}

export function textoRecordatorio(p: PersonaFiado): string {
  const desde = p.desde ? new Date(p.desde).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", timeZone: "America/Argentina/Buenos_Aires" }) : null;
  return `Hola ${p.nombre.split(" ")[0]}, ¿cómo estás? Te escribimos de Patito's Bebé. Te recordamos que tenés un saldo pendiente de ${moneda(p.saldo)}${desde ? `, desde el ${desde}` : ""}. Cuando puedas, pasá por el local. ¡Gracias!`;
}

// Qué pedir y cuánto. La base junta los datos (pedido_datos) y acá se hace la cuenta, siempre con el porqué:
//
//   pedir = lo que se espera vender + un margen por las dudas − lo que hay − lo que ya se pidió
//
// Lo que se espera vender sale de dos lados, y se va corriendo solo del primero al segundo a medida que se juntan ventas:
//   1. sin un año de ventas: el ritmo de los últimos 90 días × los días de la temporada × cuánto más se vende en esa temporada
//   2. con la temporada del año pasado: lo que se vendió esa vez, ajustado por cuánto creció el negocio
// A un artículo con pocas ventas no se le cree del todo: se lo mezcla con el promedio de su categoría.
// Después se ajusta por si está en alza (con tope: una moda no puede inflar el pedido más de MAX_ALZA) y por lo que se erró la vez anterior.

export type ArticuloPedido = {
  id: string; sku: string; nombre: string; categoria_id: number; categoria: string; proveedor_id: number | null; codigo: string | null; costo: number | null;
  ruta_thumb: string | null; disponibilidad: string; cargado: string; entra_por: string;
  vend_temporada: number; vend_90: number; vend_14: number; ultima_venta: string | null;
  vistas_14: number; vistas_70: number; cartitas: number; en_camino: number; moda: string | null; viene_de_a: number | null;
};
export type Temporada = {
  id: number; clave: string; nombre: string; desde: string; hasta: string; pedir_desde: string; pedir_hasta: string; impulso: number; nota: string | null;
};
export type DatosPedido = {
  hoy: string; primera_venta: string | null; temporada: Temporada | null; anterior: { desde: string; hasta: string } | null;
  crecimiento: { ahora: number; antes: number };
  correccion: Record<string, { esperado: number; vendido: number }> | null;
  articulos: ArticuloPedido[];
};
export type Confianza = "alta" | "media" | "baja";
export type Sugerencia = { esperado: number; margen: number; alza: number; confianza: Confianza; porque: string[] };

export const DIAS_REPONER = 30;  // sin temporada: para cuántos días se repone
export const MAX_ALZA = 1.75;    // lo más que puede subir un pedido por estar de moda
const DIAS_CATEGORIA = 45;       // cuánto pesa el promedio de la categoría, medido en días de ventas
const PARTE_CATEGORIA = 0.3;     // lo mismo para la temporada anterior, medido en temporadas
const MARGEN = 0.8;              // «por las dudas»: desvíos de más (≈ 8 de cada 10 veces alcanza)

const DIA = 86_400_000;
export const diasEntre = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DIA) + 1; // los dos incluidos
const entre = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const r1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString("es-AR");
const veces = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Los días que quedan por vender de la temporada (o los de la reposición común). */
export function diasPorVender(d: Pick<DatosPedido, "hoy" | "temporada">): number {
  const t = d.temporada;
  if (!t) return DIAS_REPONER;
  return Math.max(0, diasEntre(t.desde > d.hoy ? t.desde : d.hoy, t.hasta));
}

/** Qué parte de la temporada anterior quedó registrada (0 a 1): si se empezó a usar Cobrar a la mitad, falta el resto. */
export function parteRegistrada(d: Pick<DatosPedido, "anterior" | "primera_venta">): number {
  if (!d.anterior || !d.primera_venta || d.primera_venta > d.anterior.hasta) return 0;
  const desde = d.primera_venta > d.anterior.desde ? d.primera_venta : d.anterior.desde;
  return diasEntre(desde, d.anterior.hasta) / diasEntre(d.anterior.desde, d.anterior.hasta);
}

export function predecir(d: DatosPedido): Map<string, Sugerencia> {
  const quedan = diasPorVender(d);
  const total = d.temporada ? diasEntre(d.temporada.desde, d.temporada.hasta) : DIAS_REPONER;
  const parte = parteRegistrada(d);
  const conHistoria = parte >= 0.4; // con menos, estirar lo que hay daría cualquier cosa
  const impulso = d.temporada?.impulso ?? 1;
  const crecimiento = d.crecimiento.antes >= 30 ? entre((d.crecimiento.ahora + 20) / (d.crecimiento.antes + 20), 0.7, 1.5) : 1; // el 20 calma el azar cuando son pocas

  /** Cuántos días de los últimos 90 pudo haberse vendido: desde que se cobra con el sistema y desde que está cargado. */
  const diasCon = (a: ArticuloPedido) => {
    const desde = [a.cargado, d.primera_venta ?? d.hoy].reduce((x, y) => (x > y ? x : y));
    return entre(diasEntre(desde, d.hoy), 1, 90);
  };

  // el promedio de cada categoría
  const cat = new Map<number, { ventas: number; dias: number; temporada: number; n: number }>();
  for (const a of d.articulos) {
    const c = cat.get(a.categoria_id) ?? { ventas: 0, dias: 0, temporada: 0, n: 0 };
    c.ventas += a.vend_90; c.dias += diasCon(a);
    if (!d.anterior || a.cargado <= d.anterior.hasta) { c.temporada += a.vend_temporada; c.n++; }
    cat.set(a.categoria_id, c);
  }

  // En diciembre todo se vende más rápido: para decir que uno está en alza tiene que crecer más que el resto
  const porQuincena = (a: ArticuloPedido) => Math.max(0, a.vend_90 - a.vend_14) / Math.max(1, (diasCon(a) - 14) / 14);
  let ahora = 0, antes = 0;
  for (const a of d.articulos) { ahora += a.vend_14; antes += porQuincena(a); }
  const general = antes >= 20 ? Math.max(1, ahora / antes) : 1;

  const salida = new Map<string, Sugerencia>();
  for (const a of d.articulos) {
    const c = cat.get(a.categoria_id)!;
    const porque: string[] = [];

    // 1. por el ritmo de ahora
    const dias = diasCon(a);
    const ritmo = (a.vend_90 + DIAS_CATEGORIA * (c.ventas / c.dias)) / (dias + DIAS_CATEGORIA);
    let esperado = ritmo * quedan * impulso;

    // 2. por la misma temporada del año pasado, si el artículo ya estaba
    const estaba = conHistoria && !!d.anterior && a.cargado <= d.anterior.hasta;
    if (estaba) {
      const promedio = c.n ? c.temporada / c.n : 0;
      const pasada = ((a.vend_temporada + PARTE_CATEGORIA * promedio) / (1 + PARTE_CATEGORIA) / parte) * crecimiento * (quedan / total);
      esperado = 0.75 * pasada + 0.25 * esperado;
      porque.push(`La temporada pasada se ${a.vend_temporada === 1 ? "vendió" : "vendieron"} ${a.vend_temporada}${parte < 0.95 ? " (faltan los días de antes de usar Cobrar)" : ""}`);
      if (Math.abs(crecimiento - 1) >= 0.1) porque.push(`El negocio vende ${crecimiento > 1 ? "más" : "menos"} que hace un año: ×${r1(crecimiento)}`);
    }
    // 33 vendidos ×1,5 no da 35: que se entienda de dónde sale
    if (estaba && Math.abs(esperado - (a.vend_temporada / parte) * crecimiento * (quedan / total)) >= Math.max(2, 0.15 * esperado)) {
      porque.push(`Se promedia con el ritmo de ahora y con lo que vende el resto de ${a.categoria}`);
    }
    if (a.vend_90) porque.push(`${veces(a.vend_90, "vendido", "vendidos")} en ${dias} días`);
    else if (!a.vend_temporada) porque.push(`Sin ventas propias: se estima por lo que se vende en ${a.categoria}`);
    if (d.temporada && !estaba) porque.push(`En esta temporada se calcula ×${impulso.toLocaleString("es-AR")} sobre un día común`);

    // 3. ¿está en alza?
    let alza = 1;
    const habitual = porQuincena(a);
    const normal = habitual * general;
    if (a.vend_14 >= 3 && dias >= 28 && a.vend_14 >= 1.5 * normal) {
      alza += entre(0.2 * (a.vend_14 / Math.max(normal, 1) - 1), 0.1, 0.4);
      porque.push(`Se está vendiendo más rápido que el resto: ${a.vend_14} en los últimos 14 días`);
    } else if (habitual >= 3 && a.vend_14 <= habitual / 2) {
      // pasó su momento (por ejemplo, los juguetes en enero): los 90 días cuentan una venta que ya no está
      alza -= 0.4 * (1 - a.vend_14 / habitual);
      porque.push(`Se frenó: ${a.vend_14} en los últimos 14 días, antes ${Math.round(habitual)} por quincena`);
    }
    const vistasHabitual = Math.max(0, a.vistas_70 - a.vistas_14) / 4;
    if (a.vistas_14 >= 10 && a.vistas_14 >= 1.5 * vistasHabitual) {
      alza += 0.15;
      porque.push(`Lo miran más en la web: ${a.vistas_14} personas en 14 días`);
    }
    if (a.moda) { alza += 0.25; porque.push(`Está de moda: «${a.moda}»`); }
    if (a.cartitas) { alza += Math.min(0.2, 0.05 * a.cartitas); porque.push(`Lo pidieron en ${veces(a.cartitas, "cartita", "cartitas")}`); }
    alza = Math.min(MAX_ALZA, alza);
    esperado *= alza;

    // 4. lo que se erró la vez anterior en esta categoría
    const k = d.correccion?.[a.categoria_id];
    if (k) {
      const f = entre((k.vendido + 5) / (k.esperado + 5), 0.6, 1.6);
      esperado *= f;
      if (Math.abs(f - 1) >= 0.05) porque.push(`La vez pasada se calculó ${f > 1 ? "de menos" : "de más"} en ${a.categoria}: ×${r1(f)}`);
    }

    const pruebas = estaba ? a.vend_temporada + a.vend_90 / 2 : a.vend_90;
    const confianza: Confianza = estaba && pruebas >= 5 ? "alta" : pruebas >= 3 ? "media" : "baja";
    salida.set(a.id, { esperado: Math.round(esperado * 100) / 100, margen: Math.round(MARGEN * Math.sqrt(esperado) * 100) / 100, alza: Math.round(alza * 100) / 100, confianza, porque });
  }
  return salida;
}

/** Cuánto pedir, con lo que hay en el local. `hay` null = no se contó: se toma 0 y la pantalla lo avisa. */
export function cuantoPedir(a: Pick<ArticuloPedido, "en_camino" | "viene_de_a">, s: Pick<Sugerencia, "esperado" | "margen">, hay: number | null): number {
  if (s.esperado < 0.75) return 0; // menos de uno: no alcanza para recomendar traerlo
  const cubierto = (hay ?? 0) + a.en_camino;
  const faltan = Math.ceil(s.esperado + s.margen - cubierto - 0.25); // 6,2 son 6
  if (faltan <= 0) return 0;
  const de = a.viene_de_a ?? 1;
  // de a tantos: se redondea para abajo si igual alcanza para lo que se espera vender; si no, para arriba
  const menos = Math.floor(faltan / de) * de;
  return menos > 0 && menos >= s.esperado - cubierto ? menos : Math.ceil(faltan / de) * de;
}

export type Momento = { estado: "falta" | "pedir" | "apurar" | "en_curso" | "termino"; texto: string };
const corta = (f: string) => `${Number(f.slice(8, 10))}/${Number(f.slice(5, 7))}`;
/** En qué momento está cada temporada: si todavía falta, si es hora de pedir o si ya se está vendiendo. */
export function momento(t: Temporada, hoy: string): Momento {
  if (hoy > t.hasta) return { estado: "termino", texto: `Terminó el ${corta(t.hasta)}` };
  if (hoy < t.pedir_desde) {
    const dias = diasEntre(hoy, t.pedir_desde) - 1;
    return { estado: "falta", texto: `Empezar a pedir el ${corta(t.pedir_desde)}${dias <= 45 ? ` (${dias === 1 ? "mañana" : `en ${dias} días`})` : ""}` };
  }
  if (hoy <= t.pedir_hasta) {
    const dias = diasEntre(hoy, t.pedir_hasta) - 1;
    return dias <= 7 ? { estado: "apurar", texto: `Pedir ya: hasta el ${corta(t.pedir_hasta)}` } : { estado: "pedir", texto: `Es momento de pedir: hasta el ${corta(t.pedir_hasta)}` };
  }
  return { estado: "en_curso", texto: hoy < t.desde ? `Se vende desde el ${corta(t.desde)}` : `Se está vendiendo, hasta el ${corta(t.hasta)}` };
}

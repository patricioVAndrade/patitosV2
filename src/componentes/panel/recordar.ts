"use client";
// Lo que se buscó, los filtros y hasta dónde se bajó: se recuerdan mientras la pestaña esté abierta
// (sessionStorage), para que al entrar a un artículo y volver no haya que escribir todo de nuevo.
// Las pantallas del panel se dibujan recién en el navegador (después de saber quién entró), así que
// se puede leer al empezar sin diferencias con lo que mandó el servidor.
import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

const clave = (c: string) => `patitos.recordado.${c}`;

export function leerRecordado<T>(c: string): T | undefined {
  try {
    const s = sessionStorage.getItem(clave(c));
    return s === null ? undefined : (JSON.parse(s) as T);
  } catch {
    return undefined;
  }
}

export function guardarRecordado(c: string, valor: unknown) {
  try { sessionStorage.setItem(clave(c), JSON.stringify(valor)); } catch { /* sin espacio o bloqueado: no pasa nada */ }
}

/** Como useState, pero se acuerda del valor al irse de la pantalla y volver. */
export function useRecordado<T>(c: string, inicial: T): [T, Dispatch<SetStateAction<T>>] {
  const [valor, setValor] = useState<T>(() => leerRecordado<T>(c) ?? inicial);
  useEffect(() => { guardarRecordado(c, valor); }, [c, valor]);
  return [valor, setValor];
}

/**
 * Vuelve a la misma altura de la pantalla al volver, cuando ya está dibujado lo que se cargó (`listo`).
 * `de` identifica lo que se estaba mirando (por ejemplo la búsqueda): si cambió, no se mueve.
 */
export function useAlturaRecordada(c: string, de: string, listo: boolean) {
  const guardada = useRef(leerRecordado<{ de: string; y: number }>(`${c}.altura`));
  const y = useRef(0);
  const deActual = useRef(de);
  deActual.current = de;

  useEffect(() => {
    const anotar = () => { y.current = window.scrollY; };
    window.addEventListener("scroll", anotar, { passive: true });
    return () => window.removeEventListener("scroll", anotar);
  }, []);
  // al irse: antes de que la pantalla nueva vuelva arriba
  useLayoutEffect(() => () => guardarRecordado(`${c}.altura`, { de: deActual.current, y: y.current }), [c]);

  useEffect(() => {
    const g = guardada.current;
    if (!listo || !g) return;
    guardada.current = undefined;
    if (g.de !== de || g.y <= 0) return;
    requestAnimationFrame(() => window.scrollTo({ top: g.y }));
  }, [listo, de]);
}

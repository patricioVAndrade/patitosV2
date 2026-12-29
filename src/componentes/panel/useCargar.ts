"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Carga datos en el navegador con estado de "cargando" y una función para recargar.
 * Vale siempre lo último que se pidió: si se cambia un filtro mientras llega otra respuesta (o alguien
 * guardó un `recargar` de antes), la vieja no pisa a la nueva.
 */
export function useCargar<T>(cargar: () => Promise<T>, deps: unknown[] = []) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [cargando, setCargando] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ejecutar = useCallback(cargar, deps);
  const actual = useRef(ejecutar);
  actual.current = ejecutar;
  const pedido = useRef(0);
  const recargar = useCallback(async () => {
    const n = ++pedido.current;
    const vigente = () => n === pedido.current;
    setCargando(true);
    try {
      const d = await actual.current();
      if (vigente()) { setDatos(d); setError(null); }
    } catch (e) {
      if (vigente()) setError(e);
    } finally {
      if (vigente()) setCargando(false);
    }
  }, []);
  useEffect(() => { recargar(); }, [recargar, ejecutar]);
  return { datos, error, cargando, recargar };
}

"use client";
// Antes de irse de una pantalla con cambios sin guardar, pregunta y muestra cuáles son.
// Cubre los links del panel, salir de la sesión y el «atrás» del celular o del navegador. Al cerrar la
// pestaña o recargar, el navegador solo deja mostrar su propio cartel, sin el detalle.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Cambio } from "@/lib/cambiosFicha";
import { ModalConfirmar } from "./ModalConfirmar";

/**
 * El «atrás» no se puede frenar: cuando avisa, ya pasó. Por eso, con el primer cambio se agrega al
 * historial un paso más de esta misma página; el primer «atrás» gasta ese paso y ahí se pregunta.
 * Si ya no hay nada sin guardar, se sigue de largo hasta la página anterior y no se nota.
 */
export function useSalidaSinGuardar({ cambios, nuevo }: { cambios: Cambio[]; nuevo: boolean }) {
  const router = useRouter();
  const hay = cambios.length > 0;
  const hayRef = useRef(hay);
  hayRef.current = hay;
  const pasoExtra = useRef(false);
  const saliendo = useRef(false);
  const alVolver = useRef<(() => void) | null>(null); // el «atrás» lo hicimos nosotros
  const [irse, setIrse] = useState<(() => void) | null>(null); // qué hacer si elige salir

  /** Saca el paso extra del historial. Llamarla antes de cambiar de página desde el código. */
  const soltar = useCallback(async () => {
    if (!pasoExtra.current) return;
    pasoExtra.current = false;
    await new Promise<void>((listo) => {
      const plazo = setTimeout(() => { alVolver.current = null; listo(); }, 1000);
      alVolver.current = () => { clearTimeout(plazo); alVolver.current = null; listo(); };
      window.history.back();
    });
  }, []);

  /** Hace `accion` (cambiar de página), preguntando antes si hay algo sin guardar. */
  const intentar = useCallback((accion: () => void) => {
    const salir = () => { saliendo.current = true; void soltar().then(accion); };
    if (hayRef.current) setIrse(() => salir);
    else salir();
  }, [soltar]);

  useEffect(() => {
    if (!hay || pasoExtra.current || saliendo.current) return;
    pasoExtra.current = true;
    window.history.pushState({}, "");
  }, [hay]);

  useEffect(() => {
    function atras(e: PopStateEvent) {
      if (alVolver.current) { e.stopImmediatePropagation(); alVolver.current(); return; }
      if (!pasoExtra.current) return;
      e.stopImmediatePropagation(); // seguimos en la misma página: Next no tiene nada que hacer
      if (!hayRef.current) { pasoExtra.current = false; window.history.back(); return; }
      window.history.pushState({}, "");
      // abierta en una pestaña aparte no hay página anterior: se va a la lista
      const hayAnterior = window.history.length > 2;
      setIrse(() => () => {
        saliendo.current = true;
        if (!hayAnterior) return void soltar().then(() => router.replace("/panel/articulos"));
        pasoExtra.current = false;
        window.history.go(-2);
      });
    }
    function clic(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      if (a.origin !== window.location.origin || a.pathname + a.search === window.location.pathname + window.location.search) return;
      if (!hayRef.current && !pasoExtra.current) return;
      e.preventDefault();
      e.stopPropagation();
      const destino = a.pathname + a.search + a.hash;
      intentar(() => router.push(destino));
    }
    function envio(e: SubmitEvent) {
      const f = e.target as HTMLFormElement;
      if (!hayRef.current || f.getAttribute("action") !== "/auth/salir") return;
      e.preventDefault();
      e.stopPropagation();
      intentar(() => f.submit());
    }
    function cerrar(e: BeforeUnloadEvent) { if (hayRef.current && !saliendo.current) e.preventDefault(); }
    window.addEventListener("popstate", atras, true);
    document.addEventListener("click", clic, true);
    document.addEventListener("submit", envio, true);
    window.addEventListener("beforeunload", cerrar);
    return () => {
      window.removeEventListener("popstate", atras, true);
      document.removeEventListener("click", clic, true);
      document.removeEventListener("submit", envio, true);
      window.removeEventListener("beforeunload", cerrar);
    };
  }, [intentar, router, soltar]);

  const seguir = useCallback(() => setIrse(null), []);
  const aviso = irse && (
    <ModalConfirmar titulo="¿Salir sin guardar?" textoConfirmar="Salir sin guardar" textoCancelar="Seguir editando" peligro
      alConfirmar={() => { setIrse(null); irse(); }} alCancelar={seguir}>
      <p>{nuevo ? "Este artículo nuevo todavía no se guardó. Se pierde:" : cambios.length === 1 ? "Este cambio no se guardó:" : "Estos cambios no se guardaron:"}</p>
      <ul className="mt-2 max-h-[40dvh] space-y-1.5 overflow-y-auto rounded-xl bg-crema p-3" data-testid="cambios-sin-guardar">
        {cambios.map((c) => (
          <li key={c.campo} className="break-words">
            <span className="text-suave">{c.campo}:</span>{" "}
            {c.antes && !nuevo && <><span className="line-through">{c.antes}</span> → </>}<strong>{c.ahora}</strong>
          </li>
        ))}
      </ul>
    </ModalConfirmar>
  );
  return { intentar, soltar, aviso };
}

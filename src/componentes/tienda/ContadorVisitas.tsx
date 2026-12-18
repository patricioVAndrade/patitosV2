"use client";
// Cuenta las visitas a la web, sin datos de la persona: un número al azar por pestaña, la página que
// mira, si es celular y de qué sitio llegó. Cada 30 s (con la pestaña a la vista) avisa «sigo acá».
// Lo lee el panel en «Visitas a la web».
import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/cliente";

const CLAVE = "pb-visita";
const CADA_MS = 30_000;
const QUIETA_MS = 1_500; // la búsqueda cambia la dirección mientras se escribe: contar cuando se queda quieta

function sesion(): string | null {
  try {
    let s = sessionStorage.getItem(CLAVE);
    if (!s) { s = crypto.randomUUID(); sessionStorage.setItem(CLAVE, s); }
    return s;
  } catch { return null; }
}

function origen(): string | null {
  try {
    const r = document.referrer ? new URL(document.referrer) : null;
    return r && r.hostname !== location.hostname ? r.hostname : null;
  } catch { return null; }
}

export function ContadorVisitas() {
  const ruta = usePathname();
  const q = useSearchParams().get("q");
  const pagina = `${ruta}${q ? `?q=${encodeURIComponent(q.trim().toLowerCase()).replace(/%20/g, "+")}` : ""}`;
  const actual = useRef(pagina);
  const primera = useRef(true);

  useEffect(() => {
    actual.current = pagina;
    const s = sesion();
    if (!s) return;
    const t = setTimeout(() => {
      void supabaseNavegador().rpc("latido", {
        p_sesion: s, p_ruta: pagina, p_nueva: true,
        p_movil: matchMedia("(max-width: 768px)").matches,
        p_origen: primera.current ? origen() : null,
      }).then(() => undefined, () => undefined);
      primera.current = false;
    }, QUIETA_MS);
    return () => clearTimeout(t);
  }, [pagina]);

  useEffect(() => {
    const s = sesion();
    if (!s) return;
    const i = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void supabaseNavegador().rpc("latido", { p_sesion: s, p_ruta: actual.current, p_nueva: false }).then(() => undefined, () => undefined);
    }, CADA_MS);
    return () => clearInterval(i);
  }, []);

  return null;
}

"use client";
import Link from "next/link";
import { registrar } from "@/lib/registro";
import { useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { CADA_CUANTO_MS, revisarFotosCoronel } from "@/lib/proveedores/revisarFotos";

const CANDADO = "patitos.revisandoFotosCoronel";

/**
 * En el Inicio: avisa si Coronel ya tiene foto de artículos que acá no tienen. Si la última revisión tiene
 * más de un día, la hace sola, de fondo (una sola pestaña a la vez).
 */
export function AvisoFotosCoronel() {
  const [cuantos, setCuantos] = useState(0);

  useEffect(() => {
    const supabase = supabaseNavegador();
    let vivo = true;
    async function contar() {
      const { data } = await supabase.rpc("fotos_disponibles");
      if (vivo && data) setCuantos(data.articulos.length);
      return data;
    }
    (async () => {
      const data = await contar();
      if (!data) return;
      const vieja = !data.revisado || Date.now() - new Date(data.revisado).getTime() > CADA_CUANTO_MS;
      let candado = 0;
      try { candado = Number(localStorage.getItem(CANDADO) ?? 0); } catch { /* sin almacenamiento */ }
      // en las pruebas automáticas no se consulta la web de Coronel por su cuenta
      if (!vieja || Date.now() - candado < 10 * 60 * 1000 || navigator.webdriver) return;
      try { localStorage.setItem(CANDADO, String(Date.now())); } catch { /* idem */ }
      const t0 = Date.now();
      try {
        await revisarFotosCoronel(supabase);
        const despues = await contar();
        registrar(supabase, { nivel: "info", origen: "automatico", evento: "fotos_coronel",
          mensaje: `Revisión diaria de fotos en Coronel: ${despues?.articulos.length ?? 0} artículos sin foto tienen foto allá`, detalle: { segundos: Math.round((Date.now() - t0) / 1000) } });
      } catch (e) {
        // Coronel no respondió: se reintenta otro día
        registrar(supabase, { nivel: "aviso", origen: "automatico", evento: "fotos_coronel", mensaje: "La revisión diaria de fotos en Coronel no pudo terminar (se reintenta otro día)", detalle: e });
      }
      finally { try { localStorage.removeItem(CANDADO); } catch { /* idem */ } }
    })();
    return () => { vivo = false; };
  }, []);

  if (!cuantos) return null;
  return (
    <Link href="/panel/coronel/fotos" className="tarjeta flex items-center gap-3 border-emerald-300 bg-emerald-50 p-4 hover:border-coral" data-testid="aviso-fotos-coronel">
      <span className="text-2xl" aria-hidden>📷</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">Coronel tiene foto para {cuantos === 1 ? "1 artículo" : `${cuantos} artículos`} que no tienen</span>
        <span className="block text-sm text-suave">Abrilos para copiar la foto y pegarla</span>
      </span>
    </Link>
  );
}

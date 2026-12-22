"use client";
import { useAlturaRecordada, useRecordado } from "@/componentes/panel/recordar";
import Link from "next/link";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { mensajeError } from "@/lib/errores";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { urlFoto } from "@/lib/formato";
import type { GrupoFaltante, ItemSimple } from "@/lib/supabase/database.types";

const GRUPOS: { g: GrupoFaltante; titulo: string; porque: string }[] = [
  { g: "sin_foto", titulo: "Sin foto", porque: "Con foto se consultan mucho más." },
  { g: "agotado_viejo", titulo: "Agotados hace más de 45 días", porque: "Si no van a volver, conviene ocultarlos de la web." },
  { g: "oferta_sin_antes", titulo: "Ofertas sin precio anterior", porque: "Sin el precio tachado no se nota el descuento." },
  { g: "sin_precio", titulo: "Sin precio", porque: "No se puede mostrar el precio ni ponerlos en oferta." },
  { g: "nombre_corto", titulo: "Nombre muy corto", porque: "Un nombre más completo ayuda a que los encuentren, también en Google." },
  { g: "en_varios", titulo: "En la categoría «Varios»", porque: "¿Van en otra categoría?" },
  { g: "sin_marca", titulo: "Sin marca", porque: "La marca ayuda a encontrarlos y a aumentar precios por marca." },
];

export function DatosQueFaltan() {
  const supabase = supabaseNavegador();
  const { avisar, confirmar } = usePanel();
  const { datos, error: errorCarga, recargar } = useCargar(async () => {
    const { data, error } = await supabase.rpc("datos_faltantes", { p_limite: 40 });
    if (error) throw error;
    return data;
  });

  async function ocultarTodos(items: ItemSimple[], total: number) {
    if (!await confirmar(`¿Ocultar de la web ${items.length < total ? `estos ${items.length}` : `los ${total}`} artículos agotados hace más de 45 días? Se pueden volver a mostrar cuando quieras.`)) return;
    const { data, error } = await supabase.rpc("cambiar_productos", { p_ids: items.map((i) => i.id), p_cambios: { estado: "borrador" } });
    if (error) return avisar(mensajeError(error), "error");
    avisar(`${data} artículos ocultos ✔`);
    recargar();
  }

  if (errorCarga && !datos) return <ErrorCarga error={errorCarga} reintentar={recargar} />;
  const [abiertos, setAbiertos] = useRecordado<string[]>("faltan.abiertos", []);
  useAlturaRecordada("faltan", "", !!datos);
  if (!datos) return <p className="text-suave">Cargando…</p>;
  const grupos = GRUPOS.filter(({ g }) => (datos[g]?.total ?? 0) > 0);
  if (!grupos.length) return <p className="tarjeta p-6 text-center">No falta nada 🎉</p>;

  return (
    <section className="space-y-2" data-testid="faltantes">
      <p className="text-sm text-suave">Tocá un grupo para ver los artículos y completarlos.</p>
      {grupos.map(({ g, titulo, porque }) => {
        const { total, items } = datos[g]!;
        return (
          <details key={g} className="tarjeta group p-0" open={abiertos.includes(g)}
            onToggle={(e) => { const abierto = e.currentTarget.open; setAbiertos((a) => (abierto ? [...new Set([...a, g])] : a.filter((x) => x !== g))); }}>
            <summary className="flex cursor-pointer list-none items-center gap-3 p-4">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{titulo}</span>
                <span className="block text-sm text-suave">{porque}</span>
              </span>
              <span className="shrink-0 rounded-full bg-crema px-2.5 py-0.5 text-sm font-semibold">{total.toLocaleString("es-AR")}</span>
            </summary>
            <div className="border-t border-borde p-3">
              {g === "agotado_viejo" && (
                <button className="btn-claro mb-2 w-full text-sm" onClick={() => ocultarTodos(items, total)}>Ocultar estos de la web</button>
              )}
              <ul className="divide-y divide-borde">
                {items.map((i) => (
                  <li key={i.id}>
                    <Link href={`/panel/articulos/${i.id}`} className="flex items-center gap-3 py-2 text-sm hover:text-coral">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={urlFoto(i.ruta_thumb)} alt="" className="size-10 shrink-0 rounded-lg bg-crema object-contain" />
                      <span className="min-w-0 flex-1 truncate">{i.nombre}</span>
                      <span className="shrink-0 text-xs text-suave">{i.sku}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {total > items.length && <p className="pt-2 text-xs text-suave">Mostrando los {items.length} más viejos de {total.toLocaleString("es-AR")}.</p>}
            </div>
          </details>
        );
      })}
    </section>
  );
}


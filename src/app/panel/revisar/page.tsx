"use client";
import { useAlturaRecordada, useRecordado } from "@/componentes/panel/recordar";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { mensajeError } from "@/lib/errores";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { PrepararTarjetas } from "@/componentes/panel/PrepararTarjetas";
import { urlFoto } from "@/lib/formato";
import type { Disponibilidad, GrupoFaltante, ItemRevision, ItemSimple } from "@/lib/supabase/database.types";

const DIAS = [30, 60, 90, 180];

/** "hace 3 meses" */
function hace(fecha: string): string {
  const dias = Math.floor((Date.now() - new Date(fecha).getTime()) / 86_400_000);
  if (dias < 31) return `hace ${dias} días`;
  const meses = Math.round(dias / 30);
  return meses < 12 ? `hace ${meses} ${meses === 1 ? "mes" : "meses"}` : "hace más de un año";
}

function Revisar() {
  const sp = useSearchParams();
  const router = useRouter();
  // «Datos que faltan» se mudó a su propio apartado
  const faltan = sp.get("ver") === "faltan";
  useEffect(() => { if (faltan) router.replace("/panel/completar"); }, [faltan, router]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Verificar existencia de artículos</h1>
        <p className="text-sm text-suave">Los que nadie tocó hace tiempo: ¿siguen habiendo en el local?</p>
      </div>
      {!faltan && <SigueHabiendo />}
    </div>
  );
}

function SigueHabiendo() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [dias, setDias] = useRecordado("revisar.dias", 60);
  const [hechos, setHechos] = useState<Set<string>>(new Set());
  const { datos, error: errorCarga, recargar } = useCargar(async () => {
    const { data, error } = await supabase.rpc("pendientes_revision", { p_dias: dias, p_limite: 60 });
    if (error) throw error;
    setHechos(new Set());
    return data;
  }, [dias]);

  async function resolver(i: ItemRevision, cambio: { disponibilidad?: Disponibilidad; estado?: "borrador" } | null, texto: string) {
    if (cambio) {
      const { error } = await supabase.from("productos").update(cambio).eq("id", i.id);
      if (error) return avisar(mensajeError(error), "error");
    }
    const { error } = await supabase.rpc("marcar_revisado", { p_ids: [i.id] });
    if (error) return avisar(mensajeError(error), "error");
    setHechos((h) => new Set(h).add(i.id));
    avisar(texto);
  }

  const pendientes = (datos?.items ?? []).filter((i) => !hechos.has(i.id));
  const total = Math.max(0, (datos?.total ?? 0) - hechos.size);

  return (
    <section className="space-y-3">
      <p className="text-sm text-suave">
        Artículos publicados que nadie tocó ni confirmó en un tiempo. Revisá si siguen en el local: así la web no muestra cosas que ya no están.
      </p>
      <label className="flex items-center gap-2 text-sm">
        Sin revisar hace más de
        <select className="campo w-auto py-1" value={dias} onChange={(e) => setDias(Number(e.target.value))}>
          {DIAS.map((d) => <option key={d} value={d}>{d} días</option>)}
        </select>
      </label>
      {errorCarga && !datos ? (
        <ErrorCarga error={errorCarga} reintentar={recargar} />
      ) : !datos ? (
        <p className="text-suave">Cargando…</p>
      ) : total === 0 ? (
        <p className="tarjeta p-6 text-center">Todo al día 🎉 No hay artículos sin revisar hace más de {dias} días.</p>
      ) : (
        <>
          <p className="font-medium" aria-live="polite">{total} para revisar</p>
          <ul className="space-y-2" data-testid="revisar">
            {pendientes.map((i) => (
              <li key={i.id} className="tarjeta p-3">
                <div className="flex gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={urlFoto(i.ruta_thumb)} alt="" className="size-16 shrink-0 rounded-xl bg-crema object-contain" />
                  <div className="min-w-0 flex-1">
                    <Link href={`/panel/articulos/${i.id}`} className="line-clamp-2 font-medium leading-tight hover:underline">{i.nombre}</Link>
                    <p className="text-xs text-suave">{i.sku} · última vez {hace(i.ultima_vez)}{i.disponibilidad !== "disponible" ? ` · ${i.disponibilidad === "pocas" ? "figura «pocas»" : "figura agotado"}` : ""}</p>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-4 gap-1.5 text-xs">
                  <button className="btn border border-emerald-600 bg-emerald-600 px-1 text-white" onClick={() => resolver(i, i.disponibilidad === "disponible" ? null : { disponibilidad: "disponible" }, "Confirmado: sigue habiendo ✔")}>Sí, hay</button>
                  <button className="btn border border-amber-400 px-1 text-amber-800" onClick={() => resolver(i, { disponibilidad: "pocas" }, "Marcado: quedan pocas")}>Pocas</button>
                  <button className="btn border border-red-300 px-1 text-red-700" onClick={() => resolver(i, { disponibilidad: "agotado" }, "Marcado como agotado")}>Agotado</button>
                  <button className="btn-claro px-1" onClick={() => resolver(i, { estado: "borrador" }, "Oculto de la web")}>Ocultar</button>
                </div>
              </li>
            ))}
          </ul>
          {pendientes.length === 0 && <button className="btn-claro w-full" onClick={recargar}>Ver más</button>}
        </>
      )}
    </section>
  );
}

export default function PaginaRevisar() {
  return <Suspense><Revisar /></Suspense>;
}

"use client";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { marcarFotoExistente, MARCA } from "@/lib/imagenes";
import { actualizarTarjetas } from "@/lib/tarjetas";
import { mensajeError } from "@/lib/errores";

/**
 * Marca de agua para las fotos que ya estaban cargadas. Las nuevas la llevan solas al subirlas.
 * Se hace en este navegador, de a una; si se corta, se vuelve a tocar el botón y sigue.
 */
export default function PaginaMarcaAgua() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [trabajando, setTrabajando] = useState(false);
  const [hechas, setHechas] = useState(0);
  const [fallidas, setFallidas] = useState<string[]>([]);
  const [motivo, setMotivo] = useState<string | null>(null);
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabase.rpc("fotos_sin_marca", { p_limite: 1 });
    if (error) throw error;
    return data;
  });

  async function marcarTodas() {
    setTrabajando(true); setHechas(0); setFallidas([]); setMotivo(null);
    const malas = new Set<string>();
    let n = 0;
    try {
      for (let vuelta = 0; vuelta < 1000; vuelta++) {
        const { data, error } = await supabase.rpc("fotos_sin_marca", { p_limite: 30 + malas.size });
        if (error) throw error;
        const rutas = data.rutas.filter((r) => !malas.has(r));
        if (!rutas.length) break;
        for (const r of rutas) {
          try {
            await marcarFotoExistente(supabase, r);
            setHechas(++n);
          } catch (e) {
            console.error("marca de agua", r, e);
            malas.add(r);
            setFallidas([...malas]);
            const texto = (e as { message?: string })?.message ?? String(e);
            setMotivo((m) => m ?? `${r}: ${texto}`);
            // si las primeras fallan todas por lo mismo, no tiene sentido seguir con las 1900
            if (malas.size >= 5 && n === 0) throw new Error(`No se pudo poner la marca: ${texto}`);
          }
        }
      }
      // las vistas previas de los links se rehacen con la foto nueva (sin marca)
      await actualizarTarjetas(supabase).catch(() => 0);
      avisar(malas.size ? `Listo: ${n} fotos con marca. ${malas.size} no se pudieron hacer.` : `Listo: ${n} fotos con marca de agua ✔`, malas.size ? "error" : "ok");
    } catch (e) {
      avisar(mensajeError(e), "error");
    } finally {
      setTrabajando(false);
      recargar();
    }
  }

  if (error && !datos) return <ErrorCarga error={error} reintentar={recargar} />;
  const total = datos?.total ?? 0;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Marca de agua en las fotos</h1>
        <p className="text-sm text-suave">
          En la página, la foto grande de cada artículo lleva el logo al medio ({Math.round(MARCA.opacidad * 100)}% de opacidad).
          Las miniaturas no. La original sin marca queda guardada aparte, solo para el panel: con esa se hacen las imágenes para
          compartir y las vistas previas de los links. Las fotos nuevas la llevan solas al subirlas.
        </p>
      </div>

      <section className="tarjeta space-y-3 p-4" data-testid="marca-agua">
        {!datos ? (
          <p className="text-suave">Contando fotos…</p>
        ) : total === 0 && !trabajando ? (
          <p className="font-medium text-green-700">Todas las fotos tienen la marca de agua ✔</p>
        ) : (
          <>
            <p><strong>{total}</strong> {total === 1 ? "foto cargada antes no tiene" : "fotos cargadas antes no tienen"} la marca todavía.</p>
            <p className="text-sm text-suave">Se hace en este dispositivo, de a una: dejá esta pantalla abierta hasta que termine. Si se corta, volvé a tocar el botón y sigue donde quedó.</p>
            <button className="btn-primario w-full py-3" disabled={trabajando} onClick={marcarTodas}>
              {trabajando ? `Poniendo la marca… ${hechas} hechas` : "Poner la marca de agua a todas"}
            </button>
          </>
        )}
        {trabajando && total > 0 && (
          <div className="h-2 overflow-hidden rounded-full bg-crema" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={hechas}>
            <div className="h-full bg-coral transition-all" style={{ width: `${Math.min(100, (hechas / total) * 100)}%` }} />
          </div>
        )}
        {!!fallidas.length && (
          <div className="text-sm text-red-700">
            <p>{fallidas.length} {fallidas.length === 1 ? "foto no se pudo" : "fotos no se pudieron"} hacer (quedan sin marca, se puede reintentar).</p>
            {motivo && <p className="mt-1 break-all font-mono text-xs" data-testid="motivo">{motivo}</p>}
          </div>
        )}
      </section>
    </div>
  );
}

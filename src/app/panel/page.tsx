"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { IconoCaja, IconoEscanear } from "@/componentes/ui/Iconos";
import { Escanear } from "@/componentes/panel/Escanear";
import { useCargar } from "@/componentes/panel/useCargar";
import { AvisoFotosCoronel } from "@/componentes/panel/AvisoFotosCoronel";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { moneda } from "@/lib/formato";
import { puede } from "@/lib/permisos";

/** Para el administrador: si hubo errores en las últimas 24 horas, un aviso que lleva al registro. */
function ErroresRecientes() {
  const { perfil } = usePanel();
  const admin = puede.verHistorial(perfil.rol);
  const { datos } = useCargar(async () => {
    if (!admin) return 0;
    const { count } = await supabaseNavegador().from("registro").select("id", { count: "exact", head: true })
      .eq("nivel", "error").gte("fecha", new Date(Date.now() - 24 * 3600_000).toISOString());
    return count ?? 0;
  }, [admin]);
  if (!datos) return null;
  return (
    <Link href="/panel/registro" className="tarjeta flex items-center gap-3 border-red-300 bg-red-50 p-4 hover:border-coral" data-testid="aviso-errores">
      <span className="text-2xl" aria-hidden>⚠️</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{datos === 1 ? "Hubo 1 error" : `Hubo ${datos} errores`} en las últimas 24 horas</span>
        <span className="block text-sm text-suave">Tocá para ver qué pasó en el registro de eventos</span>
      </span>
    </Link>
  );
}

/** Lo apartado para clientes: cuánto hay y si a algo se le pasó la fecha. */
function GuardadosParaClientes() {
  const { datos: g } = useCargar(async () => (await supabaseNavegador().rpc("guardados_resumen")).data);
  if (!g?.abiertos) return null;
  const detalle = [g.hoy && `${g.hoy} hasta hoy`, g.vencidos && `${g.vencidos} con la fecha pasada`].filter(Boolean).join(" · ");
  return (
    <Link href="/panel/guardados" className={`tarjeta flex items-center gap-3 p-4 hover:border-coral ${g.vencidos ? "border-amber-300 bg-amber-50" : ""}`} data-testid="aviso-guardados">
      <span className="text-2xl" aria-hidden>🛍️</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{g.abiertos === 1 ? "1 guardado para un cliente" : `${g.abiertos} guardados para clientes`}</span>
        <span className="block text-sm text-suave">{detalle || "Para retirar"}</span>
      </span>
    </Link>
  );
}

/** Notas internas de artículos que siguen pendientes. */
function NotasPendientes() {
  const { datos } = useCargar(async () => (await supabaseNavegador().from("notas_articulo").select("tomada_en").is("resuelta_en", null)).data);
  const n = datos?.length;
  if (!n) return null;
  const libres = datos.filter((x) => !x.tomada_en).length;
  return (
    <Link href="/panel/notas" className="tarjeta flex items-center gap-3 p-4 hover:border-coral" data-testid="aviso-notas">
      <span className="text-2xl" aria-hidden>📝</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{n === 1 ? "1 nota pendiente" : `${n} notas pendientes`}</span>
        <span className="block text-sm text-suave">{!libres ? "Ya las tomó alguien" : libres === n ? "Sin tomar todavía" : `${libres} sin tomar`}</span>
      </span>
    </Link>
  );
}

/** Cuánta gente hay ahora en la web (se actualiza cada 30 s). */
function EnLaWeb() {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    const cargar = () => supabaseNavegador().rpc("visitas_panel", { p_dias: 1 }).then(({ data }) => { if (data) setN((data as { ahora: number }).ahora); });
    void cargar();
    const i = setInterval(() => { if (document.visibilityState === "visible") void cargar(); }, 30_000);
    return () => clearInterval(i);
  }, []);
  if (n === null) return null;
  return (
    <Link href="/panel/visitas" className="tarjeta flex items-center gap-3 p-3 hover:bg-crema" data-testid="en-la-web">
      <span className={`size-2.5 shrink-0 rounded-full ${n > 0 ? "bg-green-500" : "bg-borde"}`} />
      <span className="text-sm"><strong className="tabular-nums">{n}</strong> {n === 1 ? "persona en la web ahora" : "personas en la web ahora"}</span>
      <span className="ml-auto text-sm text-suave">Ver qué miran ›</span>
    </Link>
  );
}

/** Fiados que pasaron los días sin pagarse. */
function FiadosParaReclamar() {
  const { datos } = useCargar(async () => (await supabaseNavegador().rpc("fiados_avisos")).data);
  if (!datos?.cantidad) return null;
  return (
    <Link href="/panel/fiados?ver=avisos" className="tarjeta flex items-center gap-3 border-amber-300 bg-amber-50 p-4 hover:border-coral" data-testid="aviso-fiados">
      <span className="text-2xl" aria-hidden>📒</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{datos.cantidad === 1 ? "1 fiado para reclamar" : `${datos.cantidad} fiados para reclamar`}: {moneda(datos.total)}</span>
        <span className="block text-sm text-suave">Deben hace {datos.dias} días o más</span>
      </span>
    </Link>
  );
}

function Inicio() {
  const abrir = useSearchParams().get("escanear") === "1";
  const { datos: r } = useCargar(async () => (await supabaseNavegador().rpc("resumen_panel")).data);
  const { datos: aRevisar } = useCargar(async () => (await supabaseNavegador().rpc("pendientes_revision", { p_dias: 60, p_limite: 1 })).data?.total ?? 0);
  const tarjetas = r
    ? [
        { n: r.publicados, t: "Publicados", href: "/panel/articulos" },
        { n: r.hoy, t: "Cargados hoy", href: "/panel/articulos" },
        { n: r.agotados, t: "Agotados", href: "/panel/articulos?f=agotados" },
        { n: r.sin_foto, t: "Sin foto", href: "/panel/articulos?f=sinfoto" },
        { n: r.sin_marca, t: "Sin marca", href: "/panel/articulos?f=sinmarca" },
        { n: r.borradores + r.archivados, t: "Ocultos", href: "/panel/articulos?f=ocultos" },
      ]
    : [];
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2">
        <Link href="/panel/consultar" className="tarjeta flex flex-col gap-1 border-coral bg-coral/5 p-4 hover:bg-coral/10 sm:flex-row sm:items-center sm:gap-3" data-testid="ir-consultar">
          <IconoEscanear className="size-8 shrink-0 text-coral" />
          <span className="min-w-0">
            <span className="block font-semibold">Consultar precio</span>
            <span className="block text-sm text-suave">Pasá el producto y ves el precio</span>
          </span>
        </Link>
        <Link href="/panel/cobrar" className="tarjeta flex flex-col gap-1 border-coral bg-coral/5 p-4 hover:bg-coral/10 sm:flex-row sm:items-center sm:gap-3" data-testid="ir-cobrar">
          <IconoCaja className="size-8 shrink-0 text-coral" />
          <span className="min-w-0">
            <span className="block font-semibold">Cobrar</span>
            <span className="block text-sm text-suave">Armá la cuenta y guardá la venta</span>
          </span>
        </Link>
      </div>
      <Escanear abrirAlInicio={abrir} />
      <section aria-label="Resumen" className="grid grid-cols-3 gap-2">
        {tarjetas.map((c) => (
          <Link key={c.t} href={c.href} className="tarjeta p-3 text-center hover:border-coral">
            <p className="text-2xl font-semibold">{c.n.toLocaleString("es-AR")}</p>
            <p className="text-xs text-suave">{c.t}</p>
          </Link>
        ))}
      </section>
      <ErroresRecientes />
      <FiadosParaReclamar />
      <EnLaWeb />
      <AvisoFotosCoronel />
      <GuardadosParaClientes />
      <NotasPendientes />
      {!!aRevisar && (
        <Link href="/panel/revisar" className="tarjeta flex items-center gap-3 border-amber-300 bg-amber-50 p-4 hover:border-coral">
          <span className="text-2xl" aria-hidden>🔎</span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{aRevisar.toLocaleString("es-AR")} artículos para revisar</span>
            <span className="block text-sm text-suave">Nadie los tocó en 2 meses: ¿siguen habiendo?</span>
          </span>
        </Link>
      )}
    </div>
  );
}

export default function PaginaInicio() {
  return <Suspense><Inicio /></Suspense>;
}

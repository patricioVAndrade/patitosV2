"use client";
import Link from "next/link";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { useCargar } from "@/componentes/panel/useCargar";
import { mensajeError } from "@/lib/errores";
import { fechaHora } from "@/lib/formato";
import { revisarFotosCoronel } from "@/lib/proveedores/revisarFotos";
import { FotosDyg } from "@/componentes/panel/FotosDyg";

/** Los artículos sin foto que ya tienen foto en la web de Coronel. */
export default function PaginaFotosCoronel() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [vez, setVez] = useState(0);
  const { datos, cargando } = useCargar(async () => (await supabase.rpc("fotos_disponibles")).data, [vez]);
  const [revisando, setRevisando] = useState<string | null>(null);
  const [fuera, setFuera] = useState<Set<string>>(new Set());

  async function revisarAhora() {
    setRevisando("Revisando en Coronel…");
    try {
      const r = await revisarFotosCoronel(supabase, (h, t) => setRevisando(`Revisando en Coronel: ${h} de ${t}…`));
      avisar(`Listo ✔ Se revisaron ${r.revisados} artículos sin foto: ${r.conFoto} tienen foto en Coronel${r.nuevos ? ` (${r.nuevos} nuevos)` : ""}.`);
      setVez((v) => v + 1);
    } catch (e) {
      avisar(mensajeError(e), "error");
    } finally {
      setRevisando(null);
    }
  }

  async function descartar(id: string) {
    const { error } = await supabase.rpc("descartar_foto_proveedor", { p_producto: id });
    if (error) return avisar(mensajeError(error), "error");
    setFuera((f) => new Set(f).add(id));
  }

  const lista = (datos?.articulos ?? []).filter((a) => !fuera.has(a.id));
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Fotos nuevas en Coronel</h1>
        <p className="text-sm text-suave">
          Artículos que acá no tienen foto y en la web de Coronel sí. Se revisa solo una vez por día al abrir el Inicio.
          Para usar una: abrí el artículo, <strong>clic derecho en la foto de Coronel → «Copiar imagen»</strong> y <strong>«Pegar foto»</strong> (o Ctrl+V).
        </p>
      </div>
      <p className="flex items-center gap-2 text-xs text-suave">
        <span className="min-w-0 flex-1">{datos?.revisado ? `Última revisión: ${fechaHora(datos.revisado)}` : "Todavía no se revisó."}</span>
        <button className="btn-claro px-3 py-1.5 text-xs" disabled={!!revisando} onClick={revisarAhora}>{revisando ?? "Revisar ahora"}</button>
      </p>
      {cargando && !datos && <p className="tarjeta animate-pulse p-4 text-center text-sm text-suave">Cargando…</p>}
      {datos && !lista.length && <p className="tarjeta p-4 text-center text-sm text-suave">Por ahora Coronel no tiene fotos de tus artículos sin foto.</p>}
      <ul className="space-y-2" data-testid="fotos-disponibles">
        {lista.map((a) => (
          <li key={a.id} className="tarjeta space-y-2 p-3">
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1 text-sm">
                <span className="line-clamp-2 font-medium leading-tight">{a.nombre}</span>
                <span className="block text-xs text-suave">{a.sku} · Coronel {a.codigo}{a.estado !== "publicado" ? " · oculto" : ""}</span>
              </span>
              <button className="text-xs text-suave underline underline-offset-2" onClick={() => descartar(a.id)}>No la quiero</button>
            </div>
            <div className="flex gap-2 overflow-x-auto">
              {a.fotos.map((u) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={u} src={u} alt="Foto de Coronel" className="size-24 shrink-0 rounded-lg bg-white object-contain" loading="lazy" />
              ))}
            </div>
            <Link href={`/panel/articulos/${a.id}`} className="btn-primario w-full py-2 text-sm">Abrir el artículo para pegar la foto</Link>
          </li>
        ))}
      </ul>
      <FotosDyg />
    </div>
  );
}

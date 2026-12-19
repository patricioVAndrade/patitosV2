"use client";
import Link from "next/link";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { traerFotos } from "@/componentes/panel/CoronelFactura";
import { mensajeError } from "@/lib/errores";

type Hallado = { id: string; sku: string; nombre: string; codigo: string; nombreDyg: string; fotos: string[] };

/** Busca en la web de DyG los artículos de DyG que no tienen foto y la trae (las fotos de DyG son temporales: se traen enseguida). */
export function FotosDyg() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [estado, setEstado] = useState<string | null>(null);
  const [hallados, setHallados] = useState<Hallado[] | null>(null);
  const [sinEncontrar, setSinEncontrar] = useState(0);

  async function buscar() {
    setEstado("Buscando artículos de DyG sin foto…");
    try {
      const prov = await supabase.from("proveedores").select("id,nombre");
      const dyg = prov.data?.find((p) => /^dyg$/i.test(p.nombre.trim()));
      if (!dyg) throw new Error("No hay un proveedor llamado DyG.");
      const { data, error } = await supabase
        .from("productos")
        .select("id,sku,nombre,imagenes(id),codigos(codigo,tipo)")
        .eq("proveedor_id", dyg.id)
        .neq("estado", "archivado");
      if (error) throw error;
      type Fila = { id: string; sku: string; nombre: string; imagenes: { id: string }[]; codigos: { codigo: string; tipo: string }[] };
      const sinFoto = ((data ?? []) as unknown as Fila[])
        .filter((p) => !p.imagenes.length)
        .map((p) => ({ ...p, codigo: p.codigos.find((c) => c.tipo === "proveedor")?.codigo }))
        .filter((p): p is typeof p & { codigo: string } => !!p.codigo);
      if (!sinFoto.length) { setHallados([]); setSinEncontrar(0); return; }
      setEstado(`Buscando ${sinFoto.length} en la web de DyG…`);
      const arts: Record<string, { nombre: string; fotos: string[] } | null> = {};
      for (let i = 0; i < sinFoto.length; i += 60) {
        const r = await fetch("/panel/proveedor/dyg", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ codigos: sinFoto.slice(i, i + 60).map((p) => p.codigo) }),
        });
        const j = (await r.json().catch(() => ({}))) as { articulos?: typeof arts; error?: string };
        if (!r.ok || !j.articulos) throw new Error(j.error ?? `DyG no respondió (${r.status})`);
        Object.assign(arts, j.articulos);
      }
      const h = sinFoto.flatMap((p) => {
        const a = arts[p.codigo];
        return a?.fotos.length ? [{ id: p.id, sku: p.sku, nombre: p.nombre, codigo: p.codigo, nombreDyg: a.nombre, fotos: a.fotos }] : [];
      });
      setHallados(h);
      setSinEncontrar(sinFoto.length - h.length);
    } catch (e) {
      avisar(mensajeError(e), "error");
    } finally {
      setEstado(null);
    }
  }

  async function traer(lista: Hallado[]) {
    try {
      const r = await traerFotos(supabase, lista.map((h) => ({ producto_id: h.id, fotos: h.fotos })), (x, t) => setEstado(`Trayendo fotos: ${x} de ${t}…`));
      avisar(r.fallidas ? `Se trajeron ${r.fotos} fotos y ${r.fallidas} fallaron${r.motivo ? ` (${r.motivo})` : ""}.` : `Listo ✔ Fotos traídas: ${r.fotos}.`, r.fallidas ? "error" : undefined);
      const hechos = new Set(lista.map((h) => h.id));
      setHallados((v) => v?.filter((h) => !hechos.has(h.id)) ?? null);
    } catch (e) {
      avisar(mensajeError(e), "error");
    } finally {
      setEstado(null);
    }
  }

  return (
    <section className="space-y-2 border-t border-borde pt-4" data-testid="fotos-dyg">
      <h2 className="font-semibold">Fotos de DyG</h2>
      <p className="text-sm text-suave">Busca en la web de DyG, por su código, los artículos de DyG que acá no tienen foto.</p>
      <button className="btn-claro px-3 py-1.5 text-sm" disabled={!!estado} onClick={buscar}>{estado ?? "Buscar en DyG"}</button>
      {hallados && (
        <p className="text-sm text-suave">
          {hallados.length ? hallados.length === 1 ? "1 tiene foto en DyG." : `${hallados.length} tienen foto en DyG.` : "Ninguno tiene foto en DyG."}
          {sinEncontrar ? sinEncontrar === 1 ? " 1 ya no está en la web de DyG (o no tiene foto)." : ` ${sinEncontrar} ya no están en la web de DyG (o no tienen foto).` : ""}
        </p>
      )}
      {!!hallados?.length && (
        <button className="btn-primario w-full py-2 text-sm" disabled={!!estado} onClick={() => traer(hallados)}>{hallados.length === 1 ? "Traer la foto" : `Traer las ${hallados.length} fotos`}</button>
      )}
      <ul className="space-y-2">
        {hallados?.map((h) => (
          <li key={h.id} className="tarjeta flex items-center gap-3 p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/panel/proveedor/foto?url=${encodeURIComponent(h.fotos[0]!)}`} alt="Foto de DyG" className="size-20 shrink-0 rounded-lg bg-white object-contain" />
            <span className="min-w-0 flex-1 text-sm">
              <Link href={`/panel/articulos/${h.id}`} className="line-clamp-2 font-medium leading-tight underline-offset-2 hover:underline">{h.nombre}</Link>
              <span className="block text-xs text-suave">{h.sku} · DyG {h.codigo}</span>
              {h.nombreDyg !== h.nombre && <span className="block text-xs text-suave">En DyG: {h.nombreDyg}</span>}
            </span>
            <button className="btn-claro shrink-0 px-3 py-1.5 text-xs" disabled={!!estado} onClick={() => traer([h])}>Traer</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

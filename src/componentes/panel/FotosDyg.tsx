"use client";
import Link from "next/link";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { codigoConProveedor, codigoSinProveedor } from "@/lib/codigoProveedor";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { traerFotos } from "@/componentes/panel/CoronelFactura";
import { mensajeError } from "@/lib/errores";
import type { ArticuloDyg } from "@/lib/proveedores/dyg";
import { candidatosDyg, elegidoSolo, terminosDyg, type CandidatoDyg } from "@/lib/proveedores/parecidosDyg";

type Nuestro = { id: string; sku: string; nombre: string; codigos: string[]; codigoDyg: string | null };
type Fila = { p: Nuestro; candidatos: CandidatoDyg[] };

const urlFotoDyg = (u: string) => `/panel/proveedor/foto?url=${encodeURIComponent(u)}`;

async function pedirDyg<T>(cuerpo: object): Promise<T> {
  const r = await fetch("/panel/proveedor/dyg", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok || j.error) throw new Error(j.error ?? `DyG no respondió (${r.status})`);
  return j;
}

/**
 * Los artículos de DyG sin foto: se buscan en la web de DyG por su código y por su nombre (el código a veces
 * cambia y el nombre suele estar retocado). Se elige cuál es y se trae la foto (las de DyG son temporales).
 */
export function FotosDyg() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [estado, setEstado] = useState<string | null>(null);
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [sinNada, setSinNada] = useState<Nuestro[]>([]);
  const [elegidos, setElegidos] = useState<Record<string, string | null>>({});
  const [proveedorDyg, setProveedorDyg] = useState<number | null>(null);
  const [sumarCodigo, setSumarCodigo] = useState(true);

  async function buscar() {
    setEstado("Buscando artículos de DyG sin foto…");
    try {
      const prov = await supabase.from("proveedores").select("id,nombre");
      const dyg = prov.data?.find((p) => /^dyg$/i.test(p.nombre.trim()));
      if (!dyg) throw new Error("No hay un proveedor llamado DyG.");
      setProveedorDyg(dyg.id);
      const { data, error } = await supabase
        .from("productos")
        .select("id,sku,nombre,imagenes(id),codigos(codigo,tipo)")
        .eq("proveedor_id", dyg.id)
        .neq("estado", "archivado");
      if (error) throw error;
      type Crudo = { id: string; sku: string; nombre: string; imagenes: { id: string }[]; codigos: { codigo: string; tipo: string }[] };
      const sinFoto: Nuestro[] = ((data ?? []) as unknown as Crudo[])
        .filter((p) => !p.imagenes.length)
        .map((p) => ({ id: p.id, sku: p.sku, nombre: p.nombre, codigos: p.codigos.map((c) => codigoSinProveedor(dyg.nombre, c.codigo)), codigoDyg: codigoSinProveedor(dyg.nombre, (p.codigos.find((c) => c.codigo.startsWith(codigoConProveedor(dyg.nombre, ""))) ?? p.codigos.find((c) => c.tipo === "proveedor"))?.codigo ?? "") || null }));
      if (!sinFoto.length) { setFilas([]); setSinNada([]); return; }

      // 1) por su código
      const codigos = sinFoto.flatMap((p) => (p.codigoDyg ? [p.codigoDyg] : []));
      const porCodigo: Record<string, ArticuloDyg | null | { error: string }> = {};
      for (let i = 0; i < codigos.length; i += 20) {
        setEstado("Buscando en DyG por código…");
        Object.assign(porCodigo, (await pedirDyg<{ articulos: typeof porCodigo }>({ codigos: codigos.slice(i, i + 20) })).articulos);
      }
      // 2) por las palabras del nombre (DyG busca un pedazo de texto seguido: se busca palabra por palabra)
      const terminos = [...new Set(sinFoto.flatMap((p) => terminosDyg(p.nombre)))];
      const porTermino: Record<string, ArticuloDyg[]> = {};
      for (let i = 0; i < terminos.length; i += 10) {
        setEstado(`Buscando en DyG por nombre: ${Math.min(i + 10, terminos.length)} de ${terminos.length} palabras…`);
        const r = await pedirDyg<{ resultados: Record<string, ArticuloDyg[] | { error: string }> }>({ textos: terminos.slice(i, i + 10) });
        for (const [t, v] of Object.entries(r.resultados)) porTermino[t] = Array.isArray(v) ? v : [];
      }

      const con: Fila[] = [];
      const sin: Nuestro[] = [];
      const elegir: Record<string, string | null> = {};
      for (const p of sinFoto) {
        const enc = terminosDyg(p.nombre).flatMap((t) => porTermino[t] ?? []);
        const pc = p.codigoDyg ? porCodigo[p.codigoDyg] ?? null : null;
        const candidatos = candidatosDyg(p.nombre, enc, pc && !("error" in pc) ? pc : null);
        if (candidatos.length) {
          con.push({ p, candidatos });
          elegir[p.id] = elegidoSolo(candidatos)?.art.codigo ?? null;
        } else sin.push(p);
      }
      con.sort((a, b) => b.candidatos[0]!.puntaje - a.candidatos[0]!.puntaje);
      setFilas(con);
      setSinNada(sin);
      setElegidos(elegir);
    } catch (e) {
      avisar(mensajeError(e), "error");
    } finally {
      setEstado(null);
    }
  }

  const aTraer = (filas ?? []).flatMap((f) => {
    const c = f.candidatos.find((x) => x.art.codigo === elegidos[f.p.id]);
    return c ? [{ f, c }] : [];
  });

  async function traer() {
    if (!aTraer.length) return;
    try {
      const r = await traerFotos(supabase, aTraer.map(({ f, c }) => ({ producto_id: f.p.id, fotos: c.art.fotos })), (x, t) => setEstado(`Trayendo fotos: ${x} de ${t}…`));
      const mensajes = [r.fallidas ? `Se trajeron ${r.fotos} fotos y ${r.fallidas} fallaron${r.motivo ? ` (${r.motivo})` : ""}` : `Fotos traídas: ${r.fotos}`];
      const nuevos = aTraer.filter(({ f, c }) => !f.p.codigos.includes(c.art.codigo));
      if (sumarCodigo && nuevos.length && proveedorDyg !== null) {
        const { error } = await supabase.rpc("vincular_proveedor", {
          p_proveedor: proveedorDyg,
          p_items: nuevos.map(({ f, c }) => ({ producto_id: f.p.id, codigo: c.art.codigo })),
        });
        mensajes.push(error ? `no se pudo sumar el código nuevo (${mensajeError(error)})` : `se sumó el código nuevo de DyG a ${nuevos.length}`);
      }
      avisar(`${r.fallidas ? "" : "Listo ✔ "}${mensajes.join("; ")}.`, r.fallidas ? "error" : undefined);
      const hechos = new Set(aTraer.map(({ f }) => f.p.id));
      setFilas((v) => v?.filter((f) => !hechos.has(f.p.id)) ?? null);
    } catch (e) {
      avisar(mensajeError(e), "error");
    } finally {
      setEstado(null);
    }
  }

  return (
    <section className="space-y-3" data-testid="fotos-dyg">
      <div>
        <h2 className="text-lg font-semibold">Fotos de DyG</h2>
        <p className="text-sm text-suave">
          Busca en la web de DyG los artículos de DyG que acá no tienen foto, por su código y por nombres parecidos
          (el código a veces cambia). Elegí cuál es cada uno y se trae la foto.
        </p>
      </div>
      <button className="btn-claro px-3 py-1.5 text-sm" disabled={!!estado} onClick={buscar}>{estado ?? (filas ? "Volver a buscar en DyG" : "Buscar en DyG")}</button>
      {filas && (
        <p className="text-sm text-suave">
          {filas.length ? `${filas.length === 1 ? "1 artículo tiene" : `${filas.length} artículos tienen`} algo parecido en DyG.` : "No se encontró nada parecido en DyG."}
          {sinNada.length ? ` ${sinNada.length === 1 ? "1 no se parece" : `${sinNada.length} no se parecen`} a nada de DyG.` : ""}
        </p>
      )}
      <ul className="space-y-3">
        {filas?.map(({ p, candidatos }) => (
          <li key={p.id} className="tarjeta space-y-2 p-3" data-testid="dyg-sin-foto">
            <div className="text-sm">
              <Link href={`/panel/articulos/${p.id}`} target="_blank" className="font-medium leading-tight underline-offset-2 hover:underline">{p.nombre}</Link>
              <span className="block text-xs text-suave">{p.sku}{p.codigoDyg ? ` · DyG ${p.codigoDyg}` : ""}</span>
            </div>
            {candidatos.map((c) => (
              <label key={c.art.codigo} className="flex cursor-pointer items-center gap-3 rounded-lg border border-borde p-2 has-[:checked]:border-coral has-[:checked]:bg-coral/5">
                <input type="radio" name={`dyg-${p.id}`} className="size-4 shrink-0" checked={elegidos[p.id] === c.art.codigo}
                  onChange={() => setElegidos((e) => ({ ...e, [p.id]: c.art.codigo }))} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urlFotoDyg(c.art.fotos[0]!)} alt="Foto de DyG" className="size-16 shrink-0 rounded-md bg-white object-contain" loading="lazy" />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="line-clamp-2 leading-tight">{c.art.nombre}</span>
                  <span className="block text-xs text-suave">
                    DyG {c.art.codigo} · nombre {Math.round(c.puntaje * 100)}% parecido{c.mismoCodigo ? " · mismo código" : ""}
                  </span>
                </span>
              </label>
            ))}
            <label className="flex cursor-pointer items-center gap-3 px-2 text-sm text-suave">
              <input type="radio" name={`dyg-${p.id}`} className="size-4" checked={!elegidos[p.id]} onChange={() => setElegidos((e) => ({ ...e, [p.id]: null }))} />
              Ninguno
            </label>
          </li>
        ))}
      </ul>
      {!!filas?.length && (
        <div className="sticky bottom-20 space-y-2 rounded-xl bg-white/95 p-2 shadow-sm backdrop-blur">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" checked={sumarCodigo} onChange={(e) => setSumarCodigo(e.target.checked)} />
            Si el código de DyG cambió, sumarle el nuevo al artículo
          </label>
          <button className="btn-primario w-full py-2 text-sm" disabled={!!estado || !aTraer.length} onClick={traer}>
            {aTraer.length ? (aTraer.length === 1 ? "Traer la foto del elegido" : `Traer las fotos de los ${aTraer.length} elegidos`) : "Elegí cuál es cada uno"}
          </button>
        </div>
      )}
      {!!sinNada.length && (
        <details className="text-sm text-suave">
          <summary className="cursor-pointer">Sin nada parecido en DyG ({sinNada.length})</summary>
          <ul className="mt-1 list-disc pl-5">
            {sinNada.map((p) => <li key={p.id}><Link href={`/panel/articulos/${p.id}`} target="_blank" className="underline-offset-2 hover:underline">{p.nombre}</Link> · {p.sku}</li>)}
          </ul>
        </details>
      )}
    </section>
  );
}

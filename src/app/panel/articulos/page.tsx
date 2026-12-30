"use client";
import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { ListaArticulos } from "@/componentes/panel/ListaArticulos";
import { escribirFiltros, leerFiltros } from "@/lib/filtrosArticulos";
import { useCargar } from "@/componentes/panel/useCargar";
import { leerRecordado } from "@/componentes/panel/recordar";
import { IconoMas } from "@/componentes/ui/Iconos";

function Articulos() {
  const sp = useSearchParams();
  const { datos } = useCargar(async () => {
    const s = supabaseNavegador();
    const [cats, marcas, provs] = await Promise.all([
      s.from("categorias").select("id,nombre").eq("activa", true).order("orden"),
      s.from("marcas").select("id,nombre").eq("activa", true).order("nombre"),
      s.from("proveedores").select("id,nombre").order("nombre"),
    ]);
    return { categorias: cats.data ?? [], marcas: marcas.data ?? [], proveedores: provs.data ?? [] };
  });
  // lo de la dirección (un enlace del Inicio, o «atrás»); si no trae nada, lo último que se buscó
  const conDireccion = sp.has("q") || sp.has("f") || sp.has("prov");
  const ultimo = conDireccion ? undefined : leerRecordado<{ f: string; q: string }>("articulos.busqueda");
  // «prov» viene en los enlaces de antes; ahora el proveedor es un filtro más
  const inicial = { f: escribirFiltros(leerFiltros(sp.get("f") ?? ultimo?.f ?? "", sp.get("prov") ?? "")), q: sp.get("q") ?? ultimo?.q ?? "" };
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Artículos</h1>
        <Link href="/panel/articulos/nuevo" className="btn-primario"><IconoMas className="size-4" /> Nuevo</Link>
      </div>
      {datos && <ListaArticulos filtroInicial={inicial.f} textoInicial={inicial.q} categorias={datos.categorias} marcas={datos.marcas} proveedores={datos.proveedores} />}
    </div>
  );
}

export default function PaginaArticulos() {
  return <Suspense><Articulos /></Suspense>;
}

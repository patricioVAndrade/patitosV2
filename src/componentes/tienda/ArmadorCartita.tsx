"use client";
import { useEffect, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { linkWhatsApp, nombreVisible, urlFoto } from "@/lib/formato";
import { env } from "@/lib/env";
import { negocio } from "@/lib/negocio";
import { generarCartita, TEXTOS_CARTITA, type Deseo } from "@/lib/imagenCartita";
import { compartirNativo, linkMensaje, puedeCompartirArchivo } from "@/lib/compartir";
import { IconoBuscar, IconoCerrar, IconoCompartir, IconoDescargar, IconoWhatsApp } from "@/componentes/ui/Iconos";
import type { NombreTemporada } from "@/lib/temporada";
import type { ItemCatalogo } from "@/lib/supabase/database.types";

const PORTES = ["¡muy bien!", "bien", "más o menos"];
const MAX = 5;

/** Formulario con forma de carta. El nombre del chico no se guarda en ningún lado: queda en la imagen. */
export function ArmadorCartita({ temporada, sitio, deseoInicial }: { temporada: NombreTemporada; sitio: string; deseoInicial?: string }) {
  const t = TEXTOS_CARTITA[temporada];
  const tinta = temporada === "reyes" ? "text-reyes" : "text-rojo-texto";
  const supabase = supabaseNavegador();
  const [nombre, setNombre] = useState("");
  const [edad, setEdad] = useState<string>("");
  const [porte, setPorte] = useState(PORTES[0]!);
  // viene de una búsqueda sin resultados: ya queda escrito como deseo
  const [deseos, setDeseos] = useState<Deseo[]>(() => (deseoInicial && deseoInicial.trim().length >= 2 ? [{ nombre: deseoInicial.trim().slice(0, 80) }] : []));
  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<ItemCatalogo[]>([]);
  const [texto, setTexto] = useState("");
  const [imagen, setImagen] = useState<{ blob: Blob; url: string } | null>(null);
  const [armando, setArmando] = useState(false);
  const enviada = useRef(false);

  // buscar en el catálogo mientras escribe
  useEffect(() => {
    const q = busqueda.trim();
    if (q.length < 3) { setResultados([]); return; }
    let vigente = true;
    const espera = setTimeout(async () => {
      const { data } = await supabase.rpc("buscar_catalogo", { p_q: q, p_cantidad: 6 });
      if (vigente) setResultados((data?.items ?? []).filter((i) => !i.agotado));
    }, 250);
    return () => { vigente = false; clearTimeout(espera); };
  }, [busqueda, supabase]);

  useEffect(() => () => { if (imagen) URL.revokeObjectURL(imagen.url); }, [imagen]);

  const lleno = deseos.length >= MAX;
  const agregar = (d: Deseo) => { if (!lleno) { setDeseos((l) => [...l, d]); setImagen(null); enviada.current = false; } };
  const quitar = (i: number) => { setDeseos((l) => l.filter((_, j) => j !== i)); setImagen(null); enviada.current = false; };
  const edadNum = edad === "" ? null : Number(edad);

  async function armar() {
    setArmando(true);
    try {
      // para saber qué se pide (sin nombre ni edad); una sola vez por cartita, mientras se arma
      // la imagen. Si falla, la cartita sale igual.
      const registrar = async () => {
        if (enviada.current) return;
        enviada.current = true;
        await supabase.rpc("enviar_cartita", { p_deseos: deseos.map((d) => (d.sku ? { sku: d.sku } : { texto: d.nombre })) });
      };
      const [blob] = await Promise.all([generarCartita({ temporada, nombre, edad: edadNum, porte, deseos, sitio }), registrar().catch(() => undefined)]);
      setImagen({ blob, url: URL.createObjectURL(blob) });
    } finally {
      setArmando(false);
    }
  }

  const archivo = imagen ? new File([imagen.blob], `${t.archivo}${nombre.trim() ? `-${nombre.trim().toLowerCase().replace(/[^a-z0-9áéíóúñ]+/gi, "-")}` : ""}.jpg`, { type: "image/jpeg" }) : null;
  const mensaje = `Hola! Armé la cartita para ${t.para}${nombre.trim() ? ` de ${nombre.trim()}` : ""}${edadNum !== null ? ` (${edadNum} ${edadNum === 1 ? "año" : "años"})` : ""}. Pide:\n${deseos
    .map((d) => `• ${d.nombre}${d.sku ? ` (Cód: ${d.sku})\n${linkMensaje(env.sitioUrl, d.sku)}` : ""}`).join("\n")}\n¿Lo tienen?`;

  return (
    <div className="mt-6 space-y-5">
      {/* la carta */}
      <div className="cartita rounded-[1.5rem] p-[14px]">
        <div className="space-y-4 rounded-[1.1rem] bg-[#fffdf4] p-5 sm:p-7">
          <p className={`font-display text-3xl sm:text-4xl ${tinta}`}>{t.saludo}</p>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-2 text-lg">
            <label htmlFor="c-nombre">Me llamo</label>
            <input id="c-nombre" value={nombre} onChange={(e) => { setNombre(e.target.value.slice(0, 24)); setImagen(null); }} placeholder="tu nombre"
              className="w-36 border-b-2 border-dashed border-azul/40 bg-transparent px-1 font-bold outline-none focus:border-azul" />
            <label htmlFor="c-edad">y tengo</label>
            <select id="c-edad" value={edad} onChange={(e) => { setEdad(e.target.value); setImagen(null); }}
              className="border-b-2 border-dashed border-azul/40 bg-transparent px-1 font-bold outline-none focus:border-azul">
              <option value="">…</option>
              {Array.from({ length: 15 }, (_, i) => <option key={i} value={i}>{i}</option>)}
            </select>
            <span>años.</span>
          </div>
          <fieldset className="flex flex-wrap items-center gap-2 text-lg">
            <legend className="float-left mr-1">Este año me porté</legend>
            {PORTES.map((p) => (
              <button key={p} type="button" onClick={() => { setPorte(p); setImagen(null); }} aria-pressed={porte === p}
                className={porte === p ? "chip-tienda chip-tienda-activo" : "chip-tienda"}>{p}</button>
            ))}
          </fieldset>

          <p className="pt-1 text-lg font-bold">{t.pido}</p>
          {deseos.length > 0 && (
            <ol className="space-y-2" data-testid="deseos">
              {deseos.map((d, i) => (
                <li key={i} className="flex items-center gap-3 rounded-2xl border-2 border-linea bg-white p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {d.foto ? <img src={d.foto} alt="" className="size-12 shrink-0 rounded-xl object-contain" /> : <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-patito text-xl text-rojo" aria-hidden>★</span>}
                  <span className="min-w-0 flex-1 leading-snug">{d.nombre}</span>
                  <button type="button" onClick={() => quitar(i)} aria-label={`Sacar ${d.nombre}`} className="shrink-0 rounded-full p-2 text-gris hover:bg-linea hover:text-azul">
                    <IconoCerrar className="size-5" />
                  </button>
                </li>
              ))}
            </ol>
          )}

          {!lleno ? (
            <div className="space-y-4">
              <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); const x = texto.trim(); if (x.length >= 2) { agregar({ nombre: x.slice(0, 80) }); setTexto(""); } }}>
                <label htmlFor="c-texto" className="block font-bold">Escribí lo que quieras pedir</label>
                <div className="flex gap-2">
                  <input id="c-texto" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={80} placeholder="Ej.: una bici rosa con canasto"
                    className="h-12 min-w-0 flex-1 rounded-full border-2 border-linea bg-white px-4 outline-none focus:border-azul" />
                  <button type="submit" className="shrink-0 rounded-full bg-azul px-5 font-bold text-white hover:bg-azul/90">Sumar</button>
                </div>
                <p className="text-sm text-gris">Aunque no esté en la web: si no lo tenemos, ¡lo buscamos!</p>
              </form>
              <div className="space-y-2">
                <label htmlFor="c-buscar" className="block font-bold">…o elegilo del catálogo</label>
                <div className="relative">
                  <IconoBuscar className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-gris" />
                  <input id="c-buscar" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscá un juguete del local"
                    className="h-12 w-full rounded-full border-2 border-linea bg-white pl-11 pr-4 outline-none focus:border-azul" />
                </div>
                {resultados.length > 0 && (
                  <ul className="divide-y-2 divide-linea overflow-hidden rounded-2xl border-2 border-linea bg-white" data-testid="resultados-cartita">
                    {resultados.map((r) => (
                      <li key={r.id}>
                        <button type="button" className="flex w-full items-center gap-3 p-2 text-left hover:bg-celeste-claro"
                          onClick={() => { agregar({ sku: r.sku, nombre: nombreVisible(r.nombre, r.marca), foto: r.ruta_full ? urlFoto(r.ruta_full) : null }); setBusqueda(""); }}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={urlFoto(r.ruta_thumb)} alt="" className="size-12 shrink-0 rounded-xl object-contain" />
                          <span className="min-w-0 flex-1 leading-snug">{nombreVisible(r.nombre, r.marca)}</span>
                          <span className="shrink-0 rounded-full bg-azul px-3 py-1 text-sm font-bold text-white">Agregar</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {busqueda.trim().length >= 3 && resultados.length === 0 && (
                  <button type="button" onClick={() => { agregar({ nombre: busqueda.trim().slice(0, 80) }); setBusqueda(""); }}
                    className="w-full rounded-2xl border-2 border-dashed border-linea bg-white p-3 text-left text-sm hover:border-azul">
                    No lo encontramos en la web. <strong>Sumar «{busqueda.trim()}» igual</strong>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <p className="text-sm text-gris">¡Ya pediste {MAX} cosas! {t.lleno} muchos chicos para visitar 😉</p>
          )}

          <p className={`pt-2 text-right font-display text-2xl ${tinta}`}>Con cariño, {nombre.trim() || "…"}</p>
        </div>
      </div>

      {!imagen ? (
        <button type="button" disabled={!deseos.length || armando} onClick={armar}
          className={`inline-flex w-full items-center justify-center gap-2 rounded-full ${temporada === "reyes" ? "bg-reyes" : "bg-rojo-texto"} px-5 py-3.5 text-lg font-bold text-white transition hover:brightness-110 disabled:opacity-40`}>
          {armando ? "Armando la cartita…" : "¡Lista! Ver mi cartita"}
        </button>
      ) : (
        <section className="space-y-3" aria-label="Tu cartita">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imagen.url} alt={`Tu cartita para ${t.para}`} className="mx-auto w-full max-w-sm rounded-2xl border-2 border-linea" data-testid="imagen-cartita" />
          {puedeCompartirArchivo(archivo) && (
            <button type="button" onClick={() => compartirNativo({ files: [archivo!], text: `¡Mirá mi cartita para ${t.para}! ${t.emoji}` })}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-azul px-5 py-3 font-bold text-white">
              <IconoCompartir className="size-5" /> Mandársela a la familia
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <a href={imagen.url} download={archivo?.name} className="inline-flex items-center justify-center gap-2 rounded-full border-2 border-azul px-4 py-3 font-bold text-azul">
              <IconoDescargar className="size-5" /> Descargar
            </a>
            <a href={linkWhatsApp(negocio.whatsapp, mensaje)} target="_blank" rel="noopener" className="inline-flex items-center justify-center gap-2 rounded-full bg-wa px-4 py-3 font-bold text-white">
              <IconoWhatsApp className="size-5" /> ¿Lo tienen?
            </a>
          </div>
        </section>
      )}
      <p className="text-center text-xs text-gris">El nombre y la edad no se guardan: quedan solo en la cartita. Anotamos qué se pide para tenerlo en el local.</p>
    </div>
  );
}

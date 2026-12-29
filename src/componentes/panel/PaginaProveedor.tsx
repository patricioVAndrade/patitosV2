"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { mensajeError } from "@/lib/errores";
import { esCodigoDeBarras, fechaHora, moneda, urlFoto } from "@/lib/formato";
import { distanciaHuellas, huellaDeFoto, jpegParaBuscar } from "@/lib/imagenes";
import { bajarFotoCoronel, buscarPorBarrasCoronel, buscarPorFotoCoronel, deAPocos, marcaDeFabricante, type ArticuloCoronel, type EnListaCoronel, type ParecidoCoronel } from "@/lib/proveedores/coronel";
import { codigoSinProveedor } from "@/lib/codigoProveedor";
import { barrasQueFaltan, cruzar, indexar, type Cruce, type Indice, type Nuestro, type OpcionesCruce, type Por } from "@/lib/proveedores/cruce";
import { traerFotos } from "@/componentes/panel/CoronelFactura";

/** De dónde sale la lista de cada proveedor y lo que cambia entre uno y otro (Coronel, DyG…). */
export type Fuente = {
  nombre: string;
  esProveedor: (nombre: string) => boolean;
  /** el párrafo de arriba: de dónde sale la lista y qué precio se toma como costo */
  explicacion: string;
  traerLista: (avance: (mensaje: string) => void) => Promise<EnListaCoronel[]>;
  /** la ficha de un artículo (fotos, modelos, marca); null si la web no lo muestra */
  ficha: (codigo: string) => Promise<ArticuloCoronel | null>;
  /** para mostrar una foto de su web */
  verFoto: (url: string) => string;
  cruce: OpcionesCruce;
  /** buscar por foto y por código de barras en su web (sólo Coronel) */
  porFoto: boolean;
  /** cómo se llama el precio que se toma como costo («lista», «costo») */
  precio: string;
  /** «Agregar por código»: el código como lo guardamos (null si no tiene el formato de este proveedor) */
  normalizarCodigo: (codigo: string) => string | null;
  ejemploCodigo: string;
  /** las fichas de varios códigos en su web (null: no está) */
  buscarCodigos: (codigos: string[]) => Promise<Record<string, ArticuloCoronel | null | "error">>;
  /** el costo para nosotros de un artículo de su web */
  costoDe: (a: ArticuloCoronel) => number | null;
};

/** Un cambio de costo de más de esto (50%) viene destildado: suele ser otro artículo, otra unidad o un costo viejo. */
const MUCHO = 0.5;
/** Buscar por foto en Coronel: desde esto la foto suma un candidato (con fotos reales, de 0,75 a 0,85 suele ser «del mismo tipo», no el mismo)… */
const FOTO_PARECIDA = 0.85;
/** …y desde esto (con margen sobre el segundo) queda elegido solo. */
const FOTO_MISMA = 0.9;
type Candidato = { art: EnListaCoronel; puntaje: number; /** parecido por foto (0 a 1), si se buscó */ foto?: number };
type ParaConfirmar = { p: Nuestro; candidatos: Candidato[]; /** no tenía nombre parecido: lo encontró la foto */ porFoto: boolean };
/** Nombre casi idéntico: queda elegido (igual se puede cambiar a «Ninguno»). */
const CASI_IGUAL = 0.9;
/** Fotos a ≤ 8 bits de 256 se consideran la misma (las fotos distintas con fondo blanco quedan a 7–18). */
const MISMA_FOTO = 8;
const POR: Record<Por, string> = { codigo: "por su código", barras: "por el código de barras", nombre: "mismo nombre" };

type Datos = { proveedorId: number; ix: Indice; nuestros: Nuestro[]; cruce: Cruce; fecha: Date; sugeridos: Map<string, number | null>; /** cambia en cada cruce: las listas vuelven a empezar */ vez: number };
/** Lo que trae la ficha de Coronel de cada código (fotos, modelos, marca), a medida que se necesita. */
type Detalle = ArticuloCoronel | "no" | "error";

export function PaginaProveedor({ fuente }: { fuente: Fuente }) {
  const supabase = supabaseNavegador();
  const { avisar, confirmar } = usePanel();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [cargando, setCargando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pestana, setPestana] = useState<"precios" | "vincular">("precios");

  async function traer() {
    setError(null); setCargando(`Trayendo la lista de ${fuente.nombre}…`);
    try {
      const prov = await supabase.from("proveedores").select("id,nombre");
      if (prov.error) throw prov.error;
      const coronel = (prov.data ?? []).find((p) => fuente.esProveedor(p.nombre));
      if (!coronel) throw new Error(`No hay un proveedor «${fuente.nombre}» cargado.`);
      const [lista, nuestros] = await Promise.all([
        fuente.traerLista((m) => setCargando(m)),
        supabase.rpc("articulos_para_proveedor", { p_proveedor: coronel.id }).then((r) => { if (r.error) throw r.error; return r.data.map((p) => ({ ...p, codigos: p.codigos.map((c) => codigoSinProveedor(coronel.nombre, c)) })); }),
      ]);
      setCargando("Comparando con tus artículos…");
      const ix = indexar(lista);
      setDatos(await armar(coronel.id, ix, nuestros));
    } catch (e) {
      setError(`No se pudo traer la lista: ${mensajeError(e)}`);
    } finally {
      setCargando(null);
    }
  }

  async function armar(proveedorId: number, ix: Indice, nuestros: Nuestro[]): Promise<Datos> {
    const cruce = cruzar(nuestros, ix, fuente.cruce);
    const r = await supabase.rpc("precios_sugeridos", { p_costos: cruce.cambios.map((c) => c.costo) });
    const sugeridos = new Map(cruce.cambios.map((c, k) => [c.p.id, r.data?.[k] ?? null]));
    return { proveedorId, ix, nuestros, cruce, fecha: datos?.ix === ix ? datos.fecha : new Date(), sugeridos, vez: Date.now() };
  }

  /** Después de guardar: se aplica lo guardado a nuestros artículos y se vuelve a cruzar (sin bajar la lista otra vez). */
  async function rehacer(cambiar: (p: Nuestro) => Nuestro) {
    if (!datos) return;
    setDatos(await armar(datos.proveedorId, datos.ix, datos.nuestros.map(cambiar)));
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Precios y vincular</h2>
        <p className="text-sm text-suave">{fuente.explicacion} No se cambia nada hasta que lo confirmes.</p>
      </div>

      {!datos && (
        <button className="btn-primario w-full" disabled={!!cargando} onClick={traer}>{cargando ?? `Traer la lista de ${fuente.nombre}`}</button>
      )}
      {error && <p role="alert" className="tarjeta border-red-300 bg-red-50 p-4 text-sm text-red-800">{error}</p>}

      {datos && (
        <>
          <p className="flex items-center gap-2 text-xs text-suave">
            <span className="min-w-0 flex-1">Lista de {fuente.nombre} del {fechaHora(datos.fecha.toISOString())}: {datos.ix.lista.length.toLocaleString("es-AR")} artículos.</span>
            <button className="underline underline-offset-2" disabled={!!cargando} onClick={traer}>{cargando ?? "Volver a traer"}</button>
          </p>
          <div className="grid grid-cols-2 gap-1 rounded-full bg-borde/50 p-1" role="tablist">
            {([["precios", `Precios (${datos.cruce.cambios.length})`], ["vincular", `Vincular (${datos.cruce.seguros.length + datos.cruce.probables.length})`]] as const).map(([k, t]) => (
              <button key={k} role="tab" aria-selected={pestana === k} onClick={() => setPestana(k)}
                className={`rounded-full px-3 py-2 text-sm font-medium ${pestana === k ? "bg-white shadow-sm" : "text-suave"}`}>{t}</button>
            ))}
          </div>
          {pestana === "precios"
            ? <Precios key={datos.vez} datos={datos} rehacer={rehacer} avisar={avisar} fuente={fuente} />
            : <Vincular key={datos.vez} datos={datos} rehacer={rehacer} avisar={avisar} fuente={fuente} />}
        </>
      )}
    </div>
  );
}

type Props = { datos: Datos; rehacer: (cambiar: (p: Nuestro) => Nuestro) => Promise<void>; avisar: (m: string, t?: "error") => void; fuente: Fuente };

const pct = (antes: number | null, despues: number) => (antes ? Math.round(((despues - antes) / antes) * 100) : null);

const cambioGrande = (antes: number | null, despues: number) => antes !== null && antes > 0 && Math.abs(despues - antes) / antes > MUCHO;

function Precios({ datos, rehacer, avisar, fuente }: Props) {
  const { confirmar } = usePanel();
  const supabase = supabaseNavegador();
  const { cambios, iguales, noEncontrados, encontrados } = datos.cruce;
  // los que cambiaron mucho vienen destildados: hay que mirarlos uno por uno
  const grandes = useMemo(() => new Set(cambios.filter((c) => cambioGrande(c.p.costo, c.costo)).map((c) => c.p.id)), [cambios]);
  const [fuera, setFuera] = useState<Set<string>>(() => new Set(grandes));
  // códigos de barras de Coronel que les faltan a los encontrados (uno por modelo)
  const faltan = useMemo(() => encontrados.map((e) => ({ ...e, barras: barrasQueFaltan(e.p, e.art) })).filter((x) => x.barras.length), [encontrados]);
  const totalBarras = faltan.reduce((n, x) => n + x.barras.length, 0);
  const [sumarBarras, setSumarBarras] = useState(true);
  const [tambienPrecio, setTambienPrecio] = useState(false);
  const [ver, setVer] = useState(50);
  const [guardando, setGuardando] = useState(false);
  const elegidos = cambios.filter((c) => !fuera.has(c.p.id));
  // los que más cambiaron primero; los que no tenían costo, al final
  const ordenados = useMemo(() => [...cambios].sort((a, b) => Math.abs(pct(b.p.costo, b.costo) ?? -1) - Math.abs(pct(a.p.costo, a.costo) ?? -1)), [cambios]);
  const total = cambios.length + iguales + noEncontrados.length;

  const conBarras = sumarBarras ? faltan : [];

  async function actualizar() {
    const conPrecio = tambienPrecio ? elegidos.filter((c) => datos.sugeridos.get(c.p.id) != null).length : 0;
    const partes = [
      elegidos.length && `actualizar el costo de ${elegidos.length}${conPrecio ? ` y el precio de venta de ${conPrecio}` : ""}`,
      conBarras.length && `sumar ${totalBarras} códigos de barras a ${conBarras.length} artículos`,
    ].filter(Boolean);
    if (!await confirmar(`Se va a ${partes.join(" y ")}.`)) return;
    setGuardando(true);
    const items = elegidos.map((c) => ({ producto_id: c.p.id, costo: c.costo, precio: tambienPrecio ? datos.sugeridos.get(c.p.id) ?? null : null }));
    const mensajes: string[] = [];
    if (items.length) {
      const { data, error } = await supabase.rpc("actualizar_costos", { p_items: items });
      if (error) { setGuardando(false); return avisar(mensajeError(error), "error"); }
      mensajes.push(`Se actualizó el costo de ${data.costos}${data.precios ? ` y el precio de ${data.precios}` : ""}`);
    }
    if (conBarras.length) {
      const { data, error } = await supabase.rpc("vincular_proveedor", {
        p_proveedor: datos.proveedorId,
        p_items: conBarras.map((x) => ({ producto_id: x.p.id, codigo: x.art.codigo, barras: x.barras })),
      });
      if (error) avisar(`No se pudieron sumar los códigos de barras: ${mensajeError(error)}`, "error");
      else {
        mensajes.push(`se ${data.barras === 1 ? "sumó 1 código" : `sumaron ${data.barras} códigos`} de barras`);
        if (data.ocupados.length) mensajes.push(`${data.ocupados.length} ya eran de otro artículo y no se tocaron`);
      }
    }
    setGuardando(false);
    if (mensajes.length) avisar(`Listo ✔ ${mensajes.join("; ")}.`);
    const porId = new Map(items.map((i) => [i.producto_id, i]));
    const barrasDe = new Map(conBarras.map((x) => [x.p.id, x.barras]));
    await rehacer((p) => {
      const i = porId.get(p.id);
      const b = barrasDe.get(p.id) ?? [];
      return i || b.length ? { ...p, costo: i?.costo ?? p.costo, precio: i?.precio ?? p.precio, codigos: [...p.codigos, ...b] } : p;
    });
  }

  return (
    <section className="space-y-3" data-testid="coronel-precios">
      <p className="tarjeta p-3 text-sm">
        De tus <strong>{total}</strong> artículos de {fuente.nombre}: <strong>{cambios.length}</strong> {cambios.length === 1 ? "cambió" : "cambiaron"} de costo,{" "}
        {iguales} {iguales === 1 ? "sigue" : "siguen"} igual{noEncontrados.length > 0 && <>, <span className="text-amber-800">{noEncontrados.length} no se {noEncontrados.length === 1 ? "encontró" : "encontraron"}</span></>}.
        {datos.cruce.seguros.length + datos.cruce.probables.length > 0 && <> Los que no tienen proveedor están en «Vincular».</>}
        {grandes.size > 0 && <> <strong className="text-amber-800">{grandes.size} cambiaron más de un 50%</strong>: vienen destildados para que los mires uno por uno (puede ser otro artículo, otra unidad —caja o unidad— o un costo viejo).</>}
      </p>

      {totalBarras > 0 && (
        <label className="tarjeta flex items-center gap-2 p-3 text-sm" data-testid="coronel-barras">
          <input type="checkbox" className="size-4" checked={sumarBarras} onChange={(e) => setSumarBarras(e.target.checked)} />
          <span>Sumar <strong>{totalBarras === 1 ? "1 código de barras" : `${totalBarras} códigos de barras`}</strong> de {fuente.nombre} que {totalBarras === 1 ? "falta" : "faltan"} en {faltan.length === 1 ? "1 artículo" : `${faltan.length} artículos`} (uno por modelo, aunque el costo no haya cambiado)</span>
        </label>
      )}

      {cambios.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4" checked={tambienPrecio} onChange={(e) => setTambienPrecio(e.target.checked)} />
              Ponerles también el precio de venta sugerido
            </label>
            <button className="text-suave underline underline-offset-2" onClick={() => setFuera(fuera.size ? new Set() : new Set(cambios.map((c) => c.p.id)))}>
              {fuera.size ? "Tildar todos" : "Destildar todos"}
            </button>
          </div>
          <ul className="tarjeta divide-y divide-borde" data-testid="coronel-cambios">
            {ordenados.slice(0, ver).map((c) => {
              const v = pct(c.p.costo, c.costo);
              const sug = datos.sugeridos.get(c.p.id);
              return (
                <li key={c.p.id}>
                  <label className="flex items-center gap-3 p-2.5">
                    <input type="checkbox" className="size-5 shrink-0" checked={!fuera.has(c.p.id)} aria-label={`Actualizar ${c.p.nombre}`}
                      onChange={(e) => { const s = new Set(fuera); if (e.target.checked) s.delete(c.p.id); else s.add(c.p.id); setFuera(s); }} />
                    <Miniatura ruta={c.p.thumb} />
                    <span className="min-w-0 flex-1 text-sm">
                      <Link href={`/panel/articulos/${c.p.id}`} target="_blank" className="line-clamp-2 leading-tight hover:underline">{c.p.nombre}</Link>
                      <span className="block text-xs text-suave">
                        {c.p.sku} · {c.art.codigo}{c.p.estado !== "publicado" ? " · oculto" : ""}
                        {grandes.has(c.p.id) && <> · <span className="font-medium text-amber-800">revisalo</span></>}
                      </span>
                      <span className="block text-xs">
                        Costo {c.p.costo === null ? "sin cargar" : moneda(c.p.costo)} → <strong>{moneda(c.costo)}</strong>
                        {v !== null && v !== 0 && <span className={v > 0 ? "text-red-700" : "text-emerald-700"}> ({v > 0 ? "+" : ""}{v}%)</span>}
                        {tambienPrecio && sug != null && <> · precio {c.p.precio === null ? "sin precio" : moneda(c.p.precio)} → <strong>{moneda(sug)}</strong></>}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {ordenados.length > ver && <button className="btn-claro w-full" onClick={() => setVer(ver + 100)}>Ver más ({ordenados.length - ver})</button>}
        </>
      )}

      {(cambios.length > 0 || totalBarras > 0) && (
        <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 -mx-4 border-t border-borde bg-crema/95 px-4 py-3 backdrop-blur md:bottom-0">
          <button className="btn-primario w-full" disabled={(!elegidos.length && !conBarras.length) || guardando} onClick={actualizar}>
            {guardando ? "Guardando…" : elegidos.length || conBarras.length ? [
              elegidos.length && `Actualizar ${elegidos.length} ${elegidos.length === 1 ? "costo" : "costos"}${tambienPrecio ? " y precios" : ""}`,
              conBarras.length && `${elegidos.length ? "sumar" : "Sumar"} ${totalBarras === 1 ? "1 código" : `${totalBarras} códigos`} de barras`,
            ].filter(Boolean).join(" · ") : "No hay nada elegido"}
          </button>
        </div>
      )}

      {noEncontrados.length > 0 && (
        <section className="space-y-2" data-testid="coronel-no-encontrados">
          <h2 className="font-semibold">No se encontraron en {fuente.nombre} ({noEncontrados.length})</h2>
          <p className="text-sm text-suave">Tienen el código de {fuente.nombre}, pero no están en su lista (los suelen sacar cuando no tienen). No se actualizaron.</p>
          <ul className="tarjeta divide-y divide-borde text-sm">
            {noEncontrados.map((p) => (
              <li key={p.id} className="flex items-center gap-3 p-2.5">
                <Miniatura ruta={p.thumb} />
                <span className="min-w-0 flex-1">
                  <Link href={`/panel/articulos/${p.id}`} target="_blank" className="line-clamp-2 leading-tight hover:underline">{p.nombre}</Link>
                  <span className="block text-xs text-suave">{p.sku} · {p.codigos.join(" · ")}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

function Vincular({ datos, rehacer, avisar, fuente }: Props) {
  const { confirmar } = usePanel();
  const supabase = supabaseNavegador();
  const { seguros, probables: deNombre, sinCoincidencia, sinParecido } = datos.cruce;
  /** artículo → lo que dio buscarlo por foto en Coronel */
  const [porFoto, setPorFoto] = useState<Record<string, ParecidoCoronel[] | "error">>({});
  const [buscandoFoto, setBuscandoFoto] = useState<string | null>(null);
  const probables = useMemo<ParaConfirmar[]>(() => {
    const deLaFoto = (p: Nuestro, ya: Set<string>): Candidato[] => {
      const r = porFoto[p.id];
      return Array.isArray(r)
        ? r.filter((x) => x.score >= FOTO_PARECIDA && !ya.has(x.codigo) && datos.ix.porCodigo.has(x.codigo))
          .map((x) => ({ art: datos.ix.porCodigo.get(x.codigo)!, puntaje: 0, foto: x.score }))
        : [];
    };
    const ordenar = (c: Candidato[]) => c.sort((a, b) => (b.foto ?? -1) - (a.foto ?? -1) || b.puntaje - a.puntaje);
    const nuevos = sinParecido.flatMap((p) => {
      const c = deLaFoto(p, new Set());
      return c.length ? [{ p, porFoto: true, candidatos: ordenar(c).slice(0, 3) }] : [];
    });
    const conNombre = deNombre.map((x) => {
      const r = porFoto[x.p.id];
      const c: Candidato[] = x.candidatos.map((y) => ({ ...y, foto: Array.isArray(r) ? r.find((z) => z.codigo === y.art.codigo)?.score : undefined }));
      return { p: x.p, porFoto: false, candidatos: ordenar([...c, ...deLaFoto(x.p, new Set(c.map((y) => y.art.codigo)))]).slice(0, 4) };
    });
    return [...nuevos, ...conNombre];
  }, [deNombre, sinParecido, porFoto, datos.ix]);
  const barrasDe = (p: Nuestro) => p.codigos.filter(esCodigoDeBarras);
  const paraBuscarPorFoto = useMemo(() => (fuente.porFoto ? [...deNombre.map((x) => x.p), ...sinParecido].filter((p) => p.thumb || barrasDe(p).length) : []), [deNombre, sinParecido, fuente.porFoto]);
  const buscadosPorFoto = paraBuscarPorFoto.filter((p) => p.id in porFoto).length;
  /** seguros destildados */
  const [fuera, setFuera] = useState<Set<string>>(new Set());
  /** probables: producto → código de Coronel elegido (de entrada, los de nombre casi idéntico) */
  const inicial = () => Object.fromEntries(probables.filter((x) => x.candidatos[0]!.puntaje >= CASI_IGUAL).map((x) => [x.p.id, x.candidatos[0]!.art.codigo]));
  const [elegido, setElegido] = useState<Record<string, string>>(inicial);
  const [verSeguros, setVerSeguros] = useState(30);
  const [verProbables, setVerProbables] = useState(20);
  const [detalles, setDetalles] = useState<Record<string, Detalle>>({});
  /** «producto|código» → distancia entre fotos */
  const [fotos, setFotos] = useState<Record<string, number>>({});
  const [traerFotosWeb, setTraerFotosWeb] = useState(true);
  const [progreso, setProgreso] = useState<string | null>(null);

  const visiblesSeguros = useMemo(() => seguros.slice(0, verSeguros), [seguros, verSeguros]);
  const visiblesProbables = useMemo(() => probables.slice(0, verProbables), [probables, verProbables]);
  // pedidos a Coronel que ya salieron (para no repetirlos); lo que llega después de salir de la página se descarta
  const enCurso = useRef(new Set<string>());
  const montado = useRef(true);
  useEffect(() => { montado.current = true; return () => { montado.current = false; }; }, []);

  // la ficha de Coronel (foto, modelos, marca) de lo que está a la vista, de a 4
  const aVer = useMemo(() => [...new Set([
    ...visiblesSeguros.map((s) => s.art.codigo),
    ...visiblesProbables.flatMap((x) => x.candidatos.map((c) => c.art.codigo)),
  ])], [visiblesSeguros, visiblesProbables]);
  useEffect(() => {
    const faltan = aVer.filter((c) => !(c in detalles) && !enCurso.current.has(`d|${c}`));
    if (!faltan.length) return;
    for (const c of faltan) enCurso.current.add(`d|${c}`);
    void deAPocos(faltan, 4, async (codigo) => {
      let d: Detalle;
      try { d = (await fuente.ficha(codigo)) ?? "no"; } catch { d = "error"; }
      if (montado.current) setDetalles((x) => ({ ...x, [codigo]: d }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aVer]);

  // la foto de cada candidato contra las del artículo (si tiene): «la foto coincide»
  useEffect(() => {
    const pendientes = visiblesProbables.flatMap((x) => x.p.huellas.length
      ? x.candidatos.flatMap((c) => {
        const d = detalles[c.art.codigo];
        const k = `${x.p.id}|${c.art.codigo}`;
        return typeof d === "object" && d.fotos[0] && !(k in fotos) && !enCurso.current.has(`f|${k}`) ? [{ k, foto: d.fotos[0], huellas: x.p.huellas, p: x.p.id, codigo: c.art.codigo }] : [];
      })
      : []);
    if (!pendientes.length) return;
    for (const x of pendientes) enCurso.current.add(`f|${x.k}`);
    void deAPocos(pendientes, 2, async (x) => {
      let d = 256;
      try {
        const h = await huellaDeFoto(await bajarFotoCoronel(x.foto));
        d = Math.min(...x.huellas.map((y) => distanciaHuellas(h, y)));
      } catch { /* sin foto para comparar */ }
      if (!montado.current) return;
      setFotos((f) => ({ ...f, [x.k]: d }));
      // si la foto coincide y no se eligió nada todavía, queda elegido ése
      if (d <= MISMA_FOTO) setElegido((e) => (x.p in e ? e : { ...e, [x.p]: x.codigo }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detalles, visiblesProbables]);

  // lo que la foto confirma queda elegido (una sola vez por artículo: después manda la persona)
  const yaVistoFoto = useRef(new Set<string>());
  useEffect(() => {
    const cambios: Record<string, string> = {};
    for (const x of probables) {
      if (!(x.p.id in porFoto) || yaVistoFoto.current.has(x.p.id)) continue;
      yaVistoFoto.current.add(x.p.id);
      const [a, b] = x.candidatos;
      if (!a?.foto || a.foto < FOTO_MISMA || (b?.foto !== undefined && a.foto - b.foto < 0.04)) continue;
      const actual = x.candidatos.find((c) => c.art.codigo === elegido[x.p.id]);
      if (!actual || (actual.foto ?? 0) < FOTO_PARECIDA) cambios[x.p.id] = a.art.codigo;
    }
    if (Object.keys(cambios).length) setElegido((e) => ({ ...e, ...cambios }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [probables, porFoto]);

  async function buscarPorFoto() {
    const faltan = paraBuscarPorFoto.filter((p) => !(p.id in porFoto));
    let hechos = 0;
    setBuscandoFoto(`Buscando por foto en Coronel: 0 de ${faltan.length}…`);
    await deAPocos(faltan, 3, async (p) => {
      let r: ParecidoCoronel[] | "error" = [];
      try {
        // primero el código de barras (exacto: cuenta como 100%), después la foto
        for (const b of barrasDe(p)) {
          r = await buscarPorBarrasCoronel(b);
          if (r.length) break;
        }
        if (!r.length && p.thumb) {
          const foto = await fetch(urlFoto(p.thumb)).then((x) => { if (!x.ok) throw new Error(); return x.blob(); });
          r = await buscarPorFotoCoronel(await jpegParaBuscar(foto), { top: 5 });
        }
      } catch { r = "error"; }
      if (!montado.current) return;
      setPorFoto((f) => ({ ...f, [p.id]: r }));
      setBuscandoFoto(`Buscando por foto en Coronel: ${++hechos} de ${faltan.length}…`);
    });
    if (!montado.current) return;
    setBuscandoFoto(null);
    const errores = faltan.filter((p) => porFotoRef.current[p.id] === "error").length;
    if (errores === faltan.length && faltan.length) avisar("No se pudo buscar por foto: la web de Coronel no respondió.", "error");
    else avisar(`Listo: se buscaron ${faltan.length - errores} por foto.`);
  }
  const porFotoRef = useRef(porFoto);
  porFotoRef.current = porFoto;

  const aVincular = [
    ...seguros.filter((s) => !fuera.has(s.p.id)).map((s) => ({ p: s.p, art: s.art })),
    ...probables.flatMap((x) => {
      const c = x.candidatos.find((y) => y.art.codigo === elegido[x.p.id]);
      return c ? [{ p: x.p, art: c.art }] : [];
    }),
  ];

  async function vincular() {
    if (!await confirmar(`Se van a asignar ${aVincular.length} artículos a ${fuente.nombre} (con su código, los códigos de barras de cada modelo y la marca si ya la tenés)${traerFotosWeb ? ", y traer las fotos a los que no tienen" : ""}.`)) return;
    setProgreso(`Trayendo los datos de ${fuente.nombre}…`);
    try {
      // la ficha de cada uno (modelos, fotos, marca); si Coronel no la muestra, alcanza con la lista
      let hechas = 0;
      const fichas = await deAPocos(aVincular, 4, async (x) => {
        let d = detalles[x.art.codigo];
        if (d === undefined || d === "error") { try { d = (await fuente.ficha(x.art.codigo)) ?? "no"; } catch { d = "error"; } }
        setProgreso(`Trayendo los datos de ${fuente.nombre}: ${++hechas} de ${aVincular.length}…`);
        return { ...x, a: typeof d === "object" ? d : null };
      });
      // la marca: sólo si es seguro (una nuestra, o lo que ya se eligió para ese fabricante al cargar facturas)
      const [mm, rr] = await Promise.all([
        supabase.from("marcas").select("id,nombre"),
        supabase.from("marcas_fabricante").select("fabricante,marca_id").eq("proveedor_id", datos.proveedorId),
      ]);
      const marcas = mm.data ?? [];
      const recordadas = new Map((rr.data ?? []).map((x) => [x.fabricante, x.marca_id]));
      const marcaSegura = (a: ArticuloCoronel | null) => {
        const m = a ? marcaDeFabricante(a.marca, a.nombre, marcas, recordadas) : null;
        return m?.tipo === "marca" ? m.id : null;
      };
      setProgreso("Guardando…");
      const r = await supabase.rpc("vincular_proveedor", {
        p_proveedor: datos.proveedorId,
        p_items: fichas.map((x) => ({
          producto_id: x.p.id, codigo: x.art.codigo,
          barras: [...new Set([...x.art.barras, ...(x.a?.barras ?? [])])],
          modelos: x.a?.modelos.map((m) => m.nombre) ?? [],
          marca_id: x.p.marca_id ? null : marcaSegura(x.a),
        })),
      });
      if (r.error) throw r.error;
      let traidas = 0;
      if (traerFotosWeb) {
        const pedidos = fichas.filter((x) => !x.p.thumb && x.a?.fotos.length).map((x) => ({ producto_id: x.p.id, fotos: x.a!.fotos }));
        if (pedidos.length) traidas = (await traerFotos(supabase, pedidos, (h, t) => setProgreso(`Trayendo fotos de ${fuente.nombre}: ${h} de ${t}…`))).fotos;
      }
      avisar(`Listo ✔ Se vincularon ${r.data.vinculados} con ${fuente.nombre}${r.data.barras ? `, ${r.data.barras} códigos de barras` : ""}${r.data.marcas ? `, ${r.data.marcas} con marca` : ""}${traidas ? ` y ${traidas} fotos` : ""}. Ahora aparecen en «Precios».`);
      if (r.data.ocupados.length) avisar(`${r.data.ocupados.length} códigos de barras ya eran de otro artículo y no se tocaron.`, "error");
      const hechos = new Map(fichas.map((x) => [x.p.id, x]));
      setFuera(new Set()); setElegido({});
      await rehacer((p) => {
        const x = hechos.get(p.id);
        return x ? { ...p, del_proveedor: true, codigos: [...new Set([...p.codigos, x.art.codigo])] } : p;
      });
    } catch (e) {
      avisar(`No se pudo vincular: ${mensajeError(e)}`, "error");
    } finally {
      setProgreso(null);
    }
  }

  return (
    <section className="space-y-4" data-testid="coronel-vincular">
      <p className="tarjeta p-3 text-sm">
        Artículos <strong>sin proveedor</strong> (o de {fuente.nombre} sin su código) que están en la lista de {fuente.nombre}. Al vincularlos quedan con {fuente.nombre} como proveedor,
        su código, los códigos de barras de cada modelo y la marca (si ya la tenés cargada). Los de otros proveedores no se tocan.
        {sinCoincidencia > 0 && <span className="text-suave"> {sinCoincidencia} sin proveedor no se parecen por el nombre a nada de {fuente.nombre}.</span>}
      </p>

      {paraBuscarPorFoto.length > 0 && (
        <section className="tarjeta space-y-2 border-coral/40 p-3" data-testid="buscar-por-foto">
          <p className="text-sm">
            <strong>Buscar por foto en Coronel:</strong> busca cada artículo pendiente ({paraBuscarPorFoto.length}) en Coronel por su código de barras (si tiene) y si no, por su foto.
            Encuentra los que tienen otro nombre y confirma los parecidos; lo que coincide en {Math.round(FOTO_MISMA * 100)}% o más queda elegido.
          </p>
          <button className="btn-claro w-full" disabled={!!buscandoFoto || buscadosPorFoto === paraBuscarPorFoto.length} onClick={buscarPorFoto}>
            {buscandoFoto ?? (buscadosPorFoto === paraBuscarPorFoto.length ? `Listo: ${buscadosPorFoto} buscados por foto` : `📷 Buscar por foto (${paraBuscarPorFoto.length - buscadosPorFoto})`)}
          </button>
        </section>
      )}

      {seguros.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-semibold">Seguros ({seguros.length})</h2>
            <button className="text-sm text-suave underline underline-offset-2" onClick={() => setFuera(fuera.size ? new Set() : new Set(seguros.map((s) => s.p.id)))}>
              {fuera.size ? "Tildar todos" : "Destildar todos"}
            </button>
          </div>
          <p className="text-sm text-suave">Mismo código de barras, mismo código de {fuente.nombre} o exactamente el mismo nombre.</p>
          <ul className="space-y-2" data-testid="coronel-seguros">
            {visiblesSeguros.map((s) => (
              <li key={s.p.id} className={`tarjeta p-2.5 ${fuera.has(s.p.id) ? "opacity-60" : ""}`}>
                <label className="flex items-start gap-3">
                  <input type="checkbox" className="mt-1 size-5 shrink-0" checked={!fuera.has(s.p.id)} aria-label={`Vincular ${s.p.nombre}`}
                    onChange={(e) => { const x = new Set(fuera); if (e.target.checked) x.delete(s.p.id); else x.add(s.p.id); setFuera(x); }} />
                  <Par p={s.p} art={s.art} d={detalles[s.art.codigo]} nota={POR[s.por]} fuente={fuente} />
                </label>
              </li>
            ))}
          </ul>
          {seguros.length > verSeguros && <button className="btn-claro w-full" onClick={() => setVerSeguros(verSeguros + 50)}>Ver más ({seguros.length - verSeguros})</button>}
        </section>
      )}

      {probables.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Para confirmar ({probables.length})</h2>
          <p className="text-sm text-suave">Tienen un nombre {fuente.porFoto ? "o una foto " : ""}parecido a uno de {fuente.nombre}. Elegí cuál es, o «Ninguno».</p>
          <ul className="space-y-2" data-testid="coronel-probables">
            {visiblesProbables.map((x) => (
              <li key={x.p.id} className="tarjeta space-y-2 p-2.5">
                <div className="flex items-center gap-3">
                  <Miniatura ruta={x.p.thumb} />
                  <span className="min-w-0 flex-1 text-sm">
                    <Link href={`/panel/articulos/${x.p.id}`} target="_blank" className="line-clamp-2 font-medium leading-tight hover:underline">{x.p.nombre}</Link>
                    <span className="block text-xs text-suave">{x.p.sku}{x.p.costo !== null ? ` · costo ${moneda(x.p.costo)}` : ""}
                      {x.porFoto && <> · <span className="font-medium text-coral">{x.candidatos[0]?.foto === 1 ? "encontrado por el código de barras" : "encontrado por foto"}</span></>}</span>
                  </span>
                </div>
                {x.candidatos.map((c) => {
                  const d = detalles[c.art.codigo];
                  const f = fotos[`${x.p.id}|${c.art.codigo}`];
                  const sel = elegido[x.p.id] === c.art.codigo;
                  return (
                    <label key={c.art.codigo} className={`flex items-center gap-3 rounded-xl border p-2 ${sel ? "border-coral bg-coral/5" : "border-borde"}`}>
                      <input type="radio" name={`v-${x.p.id}`} checked={sel} onChange={() => setElegido({ ...elegido, [x.p.id]: c.art.codigo })} />
                      <FotoCoronel d={d} fuente={fuente} />
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="block font-medium">Es este</span>
                        <span className="block leading-tight">{c.art.nombre}</span>
                        <span className="text-xs text-suave">
                          {c.art.codigo} · {fuente.precio} {c.art.precioLista ? moneda(c.art.precioLista) : "—"}{c.puntaje > 0 && ` · nombre ${Math.round(c.puntaje * 100)}% parecido`}
                          {c.foto !== undefined && <> · <span className={c.foto >= FOTO_MISMA ? "font-medium text-emerald-700" : ""} data-testid="foto-coronel">{c.foto >= 1 ? "mismo código de barras en Coronel" : `foto ${Math.round(c.foto * 100)}% parecida`}</span></>}
                          {f !== undefined && f <= MISMA_FOTO && <> · <span className="font-medium text-emerald-700" data-testid="foto-coincide">la foto coincide</span></>}
                        </span>
                      </span>
                    </label>
                  );
                })}
                <label className={`flex items-center gap-3 rounded-xl border p-2 text-sm ${!elegido[x.p.id] ? "border-coral bg-coral/5" : "border-borde"}`}>
                  <input type="radio" name={`v-${x.p.id}`} checked={!elegido[x.p.id]}
                    onChange={() => { const e = { ...elegido }; delete e[x.p.id]; setElegido(e); }} />
                  Ninguno (no es de {fuente.nombre} o no está)
                </label>
              </li>
            ))}
          </ul>
          {probables.length > verProbables && <button className="btn-claro w-full" onClick={() => setVerProbables(verProbables + 30)}>Ver más ({probables.length - verProbables})</button>}
        </section>
      )}

      {seguros.length + probables.length === 0 && <p className="tarjeta p-4 text-center text-sm text-suave">No hay artículos sin proveedor que estén en la lista de {fuente.nombre}.</p>}

      {seguros.length + probables.length > 0 && (
        <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 -mx-4 space-y-2 border-t border-borde bg-crema/95 px-4 py-3 backdrop-blur md:bottom-0">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" checked={traerFotosWeb} onChange={(e) => setTraerFotosWeb(e.target.checked)} />
            Traer las fotos de {fuente.nombre} a los que no tienen foto
          </label>
          <button className="btn-primario w-full" disabled={!aVincular.length || !!progreso} onClick={vincular}>
            {progreso ?? (aVincular.length ? `Vincular ${aVincular.length} con ${fuente.nombre}` : "No hay nada elegido")}
          </button>
        </div>
      )}
    </section>
  );
}

/** Nuestro artículo y el del proveedor, uno al lado del otro. */
function Par({ p, art, d, nota, fuente }: { p: Nuestro; art: EnListaCoronel; d: Detalle | undefined; nota: string; fuente: Fuente }) {
  return (
    <span className="grid min-w-0 flex-1 gap-1.5 text-sm sm:grid-cols-2 sm:gap-2">
      <span className="flex min-w-0 items-start gap-2">
        <Miniatura ruta={p.thumb} />
        <span className="min-w-0">
          <Link href={`/panel/articulos/${p.id}`} target="_blank" className="line-clamp-2 leading-tight hover:underline">{p.nombre}</Link>
          <span className="block text-xs text-suave">{p.sku}</span>
        </span>
      </span>
      <span className="flex min-w-0 items-start gap-2 rounded-lg bg-emerald-50 p-1 text-emerald-950">
        <FotoCoronel d={d} fuente={fuente} />
        <span className="min-w-0">
          <span className="line-clamp-2 leading-tight">{art.nombre}</span>
          <span className="block text-xs">{fuente.nombre} {art.codigo} · {nota}{art.precioLista ? ` · ${fuente.precio} ${moneda(art.precioLista)}` : ""}</span>
        </span>
      </span>
    </span>
  );
}

function Miniatura({ ruta }: { ruta: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={urlFoto(ruta)} alt="" className="size-12 shrink-0 rounded-lg bg-crema object-contain" loading="lazy" />;
}

function FotoCoronel({ d, fuente }: { d: Detalle | undefined; fuente: Fuente }) {
  if (typeof d === "object" && d.fotos[0]) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={fuente.verFoto(d.fotos[0])} alt="" className="size-12 shrink-0 rounded-lg bg-white object-contain" loading="lazy" />;
  }
  return <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-white text-center text-[10px] leading-tight text-suave">{d === undefined ? "…" : "sin foto"}</span>;
}

"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { analizarConProveedor } from "@/lib/codigoProveedor";
import { duenosDeCodigos, type DuenoCodigo } from "@/lib/codigos";
import { mensajeError } from "@/lib/errores";
import { fechaHora, moneda, normalizar, urlFoto } from "@/lib/formato";
import { agruparPorCodigo, FacturaIlegible, imagenesDePdf, leerFactura, textoDePdf, type ArticuloFactura, type Factura } from "@/lib/facturas";
import { facturaDeFotos, PARTE_ABAJO, PARTE_ARRIBA, unirMitades, type Dudoso, type HojaLeida } from "@/lib/facturas/foto";
import { IconoCamara, IconoEscanear, IconoEtiqueta, IconoFactura } from "@/componentes/ui/Iconos";
import { mandarAEtiquetas } from "@/lib/etiquetasLista";
import { buscarTodos, buscarTodosDyg, esDeCoronel, esDeDyg, InfoCoronel, traerFotos, type EstadoCoronel } from "@/componentes/panel/CoronelFactura";
import { claveMarca, marcaDeFabricante, type ArticuloCoronel, type MarcaFabricante } from "@/lib/proveedores/coronel";

/** DyG no dice la marca aparte: va dentro del nombre ("BINGO 2734 DITOYS"). Se usa sólo si es una de las nuestras. */
function marcaEnNombre(nombre: string, marcas: { id: number; nombre: string }[]): MarcaFabricante {
  const palabras = nombre.split(/[^A-Za-zÑñ0-9&]+/).map((p) => claveMarca(p)).filter(Boolean);
  const m = marcas.find((x) => {
    const c = claveMarca(x.nombre);
    return !!c && c.length >= 4 && palabras.includes(c);
  });
  return m ? { tipo: "marca", id: m.id } : { tipo: "sin" };
}
import { limpio } from "@/lib/parecidos";
import type { AnalisisFactura, FichaCorta, ItemFacturaExiste, ItemFacturaNuevo, ResultadoCargaFactura } from "@/lib/supabase/database.types";

/** "crear" | "saltar" | id del artículo existente al que se le suma el código */
type Decision = "crear" | "saltar" | { vincular: string };
type FilaNueva = {
  art: ArticuloFactura; item: ItemFacturaNuevo; decision: Decision; nombre: string; categoria_id: number; marca_id: number | null; precio: string;
  /** marca de la web del proveedor que todavía no tenemos (clave de marcasWeb); se resuelve al cargar */
  marcaWeb?: string;
  /** la marca la puso la web (no la persona): si se elige otro artículo de la web, se cambia */
  marcaDeWeb?: boolean;
};
type FilaExiste = { art: ArticuloFactura; item: ItemFacturaExiste; actualizar: boolean; /** ponerle la marca de la web aunque tenga otra */ pisarMarca?: boolean };
/** Marca de la web que no tenemos: crearla, dejarlos sin marca ("") o usar una nuestra (id). */
type MarcaWeb = { nombre: string; usar: "crear" | "" | number };
type Lectura = {
  archivo: string; factura: Factura; analisis: AnalisisFactura; nuevas: FilaNueva[]; existentes: FilaExiste[]; barras: Record<string, string>;
  /** con qué código se guardan los que comparten el suyo con otro proveedor («1234» → «DYG-1234») */
  guardarComo: Record<string, string>;
  /** códigos de barras leídos de la foto que no cierran con su dígito verificador (no se guardan) */
  dudosos: Dudoso[];
  /** datos de la web del proveedor por código (sólo Coronel, por ahora); null = este proveedor no se busca */
  web: Record<string, EstadoCoronel> | null;
  /** de qué web: «Coronel» o «DyG» */
  webNombre: string;
  /** precio sugerido con el costo de lista de la web */
  sugeridos: Record<string, number | null>;
  /** marcas de la web que no tenemos, por clave (ver claveMarca) */
  marcasWeb: Record<string, MarcaWeb>;
};
/** Factura leída de fotos, esperando que se elija el proveedor. */
type DeFotos = { factura: Factura; barras: Record<string, string>; dudosos: Dudoso[]; archivo: string; proveedor: string; otro: string };

/**
 * Achica la foto para mandarla a leer: suficiente para la letra chica, liviana para el celular.
 * Con `desde`/`hasta` (0 a 1) manda sólo esa franja de arriba a abajo (para partir una hoja en dos).
 */
async function reducirParaLeer(archivo: File, desde = 0, hasta = 1): Promise<Blob> {
  const img = await createImageBitmap(archivo, { imageOrientation: "from-image" });
  const y = Math.round(img.height * desde);
  const alto = Math.round(img.height * hasta) - y;
  const escala = Math.min(1, 2200 / Math.max(img.width, alto));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(img.width * escala);
  lienzo.height = Math.round(alto * escala);
  lienzo.getContext("2d")!.drawImage(img, 0, y, img.width, alto, 0, 0, lienzo.width, lienzo.height);
  img.close();
  return await new Promise((ok, mal) => lienzo.toBlob((b) => (b ? ok(b) : mal(new Error("No se pudo preparar la foto"))), "image/jpeg", 0.88));
}

/** Manda fotos a leer a la IA. `demorada`: tardó demasiado (conviene partirla). */
async function pedirLectura(fotos: { blob: Blob; nombre: string }[]): Promise<{ hojas: HojaLeida[] } | { error: string; demorada: boolean }> {
  const datos = new FormData();
  for (const f of fotos) datos.append("fotos", f.blob, f.nombre);
  const r = await fetch("/panel/factura/leer", { method: "POST", body: datos });
  const json = (await r.json().catch(() => ({}))) as { hojas?: HojaLeida[]; error?: string; demorada?: boolean };
  if (r.ok && json.hojas) return { hojas: json.hojas };
  return { error: json.error ?? "No se pudo leer la foto. Probá de nuevo.", demorada: !!json.demorada };
}

/** El proveedor que leyó la IA, si se parece a uno que ya tenemos. */
function proveedorParecido(leido: string, lista: { nombre: string }[]): string {
  const l = normalizar(leido);
  if (!l) return "";
  return lista.find((p) => normalizar(p.nombre) === l)?.nombre
    ?? lista.find((p) => l.includes(normalizar(p.nombre)) || normalizar(p.nombre).includes(l))?.nombre
    ?? "";
}

const numero = (t: string) => (t.trim() === "" ? null : Number(t.replace(/\./g, "").replace(",", ".")));
/** El costo a usar: el precio de lista de la web del proveedor (sin el descuento de la oferta, que vence), o el de la factura. */
const costoDe = (l: Pick<Lectura, "web">, art: ArticuloFactura) => {
  const e = l.web?.[art.codigo];
  // en DyG el costo es el de la factura (su lista no tiene el 10% de descuento)
  return e?.estado === "ok" && e.a.precioLista && e.a.fuente !== "dyg" ? e.a.precioLista : art.costo;
};
const cambioCosto = (f: FilaExiste, costo: number) => f.item.producto.costo === null || Math.abs(Number(f.item.producto.costo) - costo) >= 1;

export default function PaginaFactura() {
  const supabase = supabaseNavegador();
  const { avisar, confirmar } = usePanel();
  const [leyendo, setLeyendo] = useState(false);
  const [avisoLectura, setAvisoLectura] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lectura, setLectura] = useState<Lectura | null>(null);
  const [tambienPrecio, setTambienPrecio] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [hecho, setHecho] = useState<ResultadoCargaFactura | null>(null);
  const [deFotos, setDeFotos] = useState<DeFotos | null>(null);
  const [fotosWeb, setFotosWeb] = useState(true);
  const [progreso, setProgreso] = useState<string | null>(null);
  /** lo que ya se eligió antes para cada fabricante de Coronel (clave → marca, o null = sin marca) */
  const recordadas = useRef(new Map<string, number | null>());

  const { datos: listas } = useCargar(async () => {
    const [c, m, p] = await Promise.all([
      supabase.from("categorias").select("id,nombre").eq("activa", true).order("orden"),
      supabase.from("marcas").select("id,nombre").eq("activa", true).order("nombre"),
      supabase.from("proveedores").select("id,nombre").eq("activo", true).order("nombre"),
    ]);
    return { categorias: c.data ?? [], marcas: m.data ?? [], proveedores: p.data ?? [] };
  });

  async function leer(archivo: File) {
    setError(null); setLectura(null); setHecho(null); setDeFotos(null); setLeyendo(true);
    try {
      let factura: Factura;
      try {
        factura = leerFactura(await textoDePdf(archivo));
      } catch (e) {
        if (!(e instanceof FacturaIlegible)) throw e;
        // formato que no conocemos (u hoja escaneada): las hojas van a la IA como si fueran fotos
        setLeyendo(false);
        return leerFotos(await imagenesDePdf(archivo), archivo.name);
      }
      await analizar(factura, archivo.name, {});
    } catch (e) {
      setError(e instanceof FacturaIlegible ? e.message : `No pude leer la factura: ${mensajeError(e)}`);
    } finally {
      setLeyendo(false);
    }
  }

  /** Fotos: las lee la IA en el servidor; después se elige el proveedor y sigue igual que el PDF. */
  async function leerFotos(archivos: File[], nombre?: string) {
    setError(null); setLectura(null); setHecho(null); setDeFotos(null); setLeyendo(true);
    try {
      if (archivos.length > 4) throw new FacturaIlegible("Hasta 4 fotos por factura (una por hoja).");
      // de a una hoja; si una tarda demasiado (muchos renglones), se lee partida en dos y se junta
      const hojas: HojaLeida[] = [];
      for (const [i, a] of archivos.entries()) {
        const nombreFoto = a.name.replace(/\.\w+$/, "") + ".jpg";
        if (archivos.length > 1) setAvisoLectura(`Leyendo la hoja ${i + 1} de ${archivos.length}…`);
        let r = await pedirLectura([{ blob: await reducirParaLeer(a), nombre: nombreFoto }]);
        if ("error" in r && r.demorada) {
          setAvisoLectura(`La hoja${archivos.length > 1 ? ` ${i + 1}` : ""} tiene muchos renglones: la leo en dos partes…`);
          r = await pedirLectura([
            { blob: await reducirParaLeer(a, 0, PARTE_ARRIBA), nombre: `arriba-${nombreFoto}` },
            { blob: await reducirParaLeer(a, PARTE_ABAJO, 1), nombre: `abajo-${nombreFoto}` },
          ]);
          if (!("error" in r)) r = { hojas: [unirMitades(r.hojas[0]!, r.hojas[1]!)] };
        }
        if ("error" in r) throw new FacturaIlegible(archivos.length > 1 ? `Hoja ${i + 1}: ${r.error}` : r.error);
        hojas.push(...r.hojas);
      }
      const { barras, dudosos, ...factura } = facturaDeFotos(hojas);
      if (!factura.renglones.length) throw new FacturaIlegible(factura.avisos[0] ?? "No se pudo leer ningún renglón.");
      const archivo = nombre ?? (archivos.length === 1 ? archivos[0]!.name : `${archivos.length} fotos`);
      setDeFotos({ factura, barras, dudosos, archivo, proveedor: proveedorParecido(factura.proveedor, listas?.proveedores ?? []), otro: "" });
    } catch (e) {
      setError(e instanceof FacturaIlegible ? e.message : `No pude leer la factura: ${mensajeError(e)}`);
    } finally {
      setLeyendo(false);
      setAvisoLectura(null);
    }
  }

  async function seguirConProveedor() {
    if (!deFotos) return;
    const nombre = (deFotos.proveedor === "otro" ? deFotos.otro : deFotos.proveedor).trim();
    if (nombre.length < 2) return avisar("Elegí de qué proveedor es la factura", "error");
    setLeyendo(true);
    try {
      await analizar({ ...deFotos.factura, proveedor: nombre }, deFotos.archivo, deFotos.barras, deFotos.dudosos);
      setDeFotos(null);
    } catch (e) {
      setError(`No pude revisar la factura: ${mensajeError(e)}`);
    } finally {
      setLeyendo(false);
    }
  }

  async function analizar(factura: Factura, archivo: string, barras: Record<string, string>, dudosos: Dudoso[] = []) {
    const articulos = agruparPorCodigo(factura.renglones);
    const { analisis: data, guardarComo } = await analizarConProveedor(supabase, factura.proveedor, factura.numero,
      articulos.map((a) => ({ codigo: a.codigo, descripcion: a.descripcion, costo: a.costo })));
    const porCodigo = new Map(data.items.map((i) => [i.codigo, i]));
    const nuevas: FilaNueva[] = [];
    const existentes: FilaExiste[] = [];
    for (const art of articulos) {
      const item = porCodigo.get(art.codigo);
      if (!item) continue;
      if (item.estado === "existe") {
        const f: FilaExiste = { art, item, actualizar: false };
        f.actualizar = cambioCosto(f, art.costo);
        existentes.push(f);
      } else {
        nuevas.push({
          art, item, decision: item.estado === "nuevo" ? "crear" : "saltar",
          nombre: art.descripcion, categoria_id: item.categoria_id, marca_id: item.marca_id,
          precio: item.precio_sugerido === null ? "" : String(item.precio_sugerido),
        });
      }
    }
    const conWebDe = esDeCoronel(factura.proveedor) ? "Coronel" : esDeDyg(factura.proveedor) ? "DyG" : null;
    const web = conWebDe ? Object.fromEntries(articulos.map((a) => [a.codigo, { estado: "buscando" } as EstadoCoronel])) : null;
    if (web) {
      const r = await supabase.from("marcas_fabricante").select("fabricante,marca_id").eq("proveedor_id", data.proveedor_id);
      recordadas.current = new Map((r.data ?? []).map((x) => [x.fabricante, x.marca_id]));
    }
    setLectura({ archivo, factura, analisis: data, guardarComo, nuevas, existentes, barras, dudosos, web, webNombre: conWebDe ?? "", sugeridos: {}, marcasWeb: {} });
    if (web) void (conWebDe === "DyG" ? buscarTodosDyg : buscarTodos)(Object.keys(web), (codigo, e) => usarWeb(codigo, e));
  }

  /** La marca según el «fabricante» de la web de Coronel (ver marcaDeFabricante). */
  const marcaWeb = (e: EstadoCoronel | undefined): MarcaFabricante =>
    e?.estado === "ok" && e.a.fuente === "dyg" ? marcaEnNombre(e.a.nombre, listas?.marcas ?? []) :
    e?.estado === "ok" ? marcaDeFabricante(e.a.marca, e.a.nombre, listas?.marcas ?? [], recordadas.current) : { tipo: "sin" };

  /** Llegó lo de la web del proveedor para un código: costo de lista, precio sugerido, marca y si cambió el costo. */
  async function usarWeb(codigo: string, e: EstadoCoronel) {
    let sugerido: number | null = null;
    if (e.estado === "ok" && e.a.precioLista && e.a.fuente !== "dyg") {
      const r = await supabase.rpc("precio_sugerido", { p_costo: e.a.precioLista });
      sugerido = r.data ?? null;
    }
    const m = marcaWeb(e);
    setLectura((l) => {
      if (!l?.web) return l;
      const web = { ...l.web, [codigo]: e };
      const conWeb = { web };
      const marcasWeb = { ...l.marcasWeb };
      // un fabricante que no conocemos: se pregunta (crearla, una nuestra o sin marca) y se recuerda
      if (m.tipo === "preguntar" && !marcasWeb[m.clave]) marcasWeb[m.clave] = { nombre: m.nombre, usar: m.sugerida };
      return {
        ...l, web, marcasWeb,
        sugeridos: { ...l.sugeridos, [codigo]: sugerido },
        nuevas: l.nuevas.map((f) => {
          if (f.art.codigo !== codigo) return f;
          const g = sugerido !== null ? { ...f, precio: String(sugerido) } : f;
          // la marca: sólo si no tiene una (o la había puesto la web)
          if (g.marca_id !== null && !g.marcaDeWeb) return g;
          return { ...g, marca_id: m.tipo === "marca" ? m.id : null, marcaWeb: m.tipo === "preguntar" ? m.clave : undefined, marcaDeWeb: m.tipo !== "sin" };
        }),
        existentes: l.existentes.map((f) => (f.art.codigo === codigo ? { ...f, actualizar: cambioCosto(f, costoDe(conWeb, f.art)) } : f)),
      };
    });
  }
  const elegirWeb = (codigo: string) => (a: ArticuloCoronel) => void usarWeb(codigo, { estado: "ok", a, elegido: true });

  function cambiarNueva(codigo: string, cambio: Partial<FilaNueva>) {
    setLectura((l) => l && { ...l, nuevas: l.nuevas.map((f) => (f.art.codigo === codigo ? { ...f, ...cambio } : f)) });
  }
  function cambiarExiste(codigo: string, cambio: Partial<FilaExiste>) {
    setLectura((l) => l && { ...l, existentes: l.existentes.map((f) => (f.art.codigo === codigo ? { ...f, ...cambio } : f)) });
  }
  function cambiarMarcaWeb(clave: string, usar: MarcaWeb["usar"]) {
    setLectura((l) => l && { ...l, marcasWeb: { ...l.marcasWeb, [clave]: { ...l.marcasWeb[clave]!, usar } } });
  }

  // Códigos de barras de la factura (y de la web del proveedor) que ya son de algún artículo nuestro
  const [duenos, setDuenos] = useState<Map<string, DuenoCodigo>>(new Map());
  const barrasLeidas = lectura ? [...new Set([...lectura.nuevas, ...lectura.existentes].flatMap((f) => barrasDe(lectura, f.art.codigo)))].sort().join(",") : "";
  useEffect(() => {
    if (!barrasLeidas) return;
    let vigente = true;
    // con espera: lo de la web va llegando de a un artículo
    const t = setTimeout(() => {
      duenosDeCodigos(supabase, barrasLeidas.split(",")).then((d) => { if (vigente) setDuenos(d); }).catch(() => undefined);
    }, 300);
    return () => { vigente = false; clearTimeout(t); };
  }, [supabase, barrasLeidas]);
  /** Los códigos de barras de un renglón que ya son de otro artículo (`propio`: al que se le va a sumar, si hay). */
  const ajenos = (codigo: string, propio: string | null) => (lectura ? barrasDe(lectura, codigo) : [])
    .flatMap((c) => { const d = duenos.get(c); return d && d.id !== propio ? [{ codigo: c, dueno: d }] : []; });

  const resumen = useMemo(() => {
    const n = lectura?.nuevas ?? [];
    const crear = n.filter((f) => f.decision === "crear");
    const vincular = n.filter((f) => typeof f.decision === "object");
    const costos = (lectura?.existentes ?? []).filter((f) => f.actualizar);
    const invalidos = crear.filter((f) => f.nombre.trim().length < 2 || f.nombre.trim().length > 200 || (f.precio.trim() !== "" && !(Number(numero(f.precio)) >= 0)));
    // los que ya estaban y la factura trae su código de barras (se guarda si todavía no lo tienen)
    const conBarras = (lectura?.existentes ?? []).filter((f) => {
      const c = lectura?.barras[f.art.codigo];
      const d = c ? duenos.get(c) : undefined;
      return c && (!d || d.id === f.item.producto.id);
    });
    return { crear, vincular, costos, conBarras, invalidos, sinDecidir: n.filter((f) => f.item.estado === "parecido" && f.decision === "saltar").length };
  }, [lectura, duenos]);

  async function cargar() {
    if (!lectura) return;
    const { crear, vincular, costos, conBarras } = resumen;
    // marcas de la web que hay que crear (sólo las que van a usar los artículos de esta carga)
    const claveWeb = (codigo: string) => {
      const m = marcaWeb(lectura.web?.[codigo]);
      return m.tipo === "preguntar" ? m.clave : null;
    };
    const usadas = new Set([
      ...crear.map((f) => f.marcaWeb),
      ...vincular.map((f) => claveWeb(f.art.codigo)),
      ...lectura.existentes.filter((f) => !f.item.producto.marca || f.pisarMarca).map((f) => claveWeb(f.art.codigo)),
    ].filter((c): c is string => !!c && !!lectura.marcasWeb[c]));
    const aCrear = [...usadas].filter((c) => lectura.marcasWeb[c]!.usar === "crear");
    // los nuevos que van a tener la foto de Coronel
    const conFotoWeb = fotosWeb ? crear.filter((f) => { const e = lectura.web?.[f.art.codigo]; return e?.estado === "ok" && e.a.fotos.length > 0; }).length : 0;
    const partes = [
      aCrear.length && `crear ${aCrear.length === 1 ? "la marca" : "las marcas"} ${aCrear.map((c) => lectura.marcasWeb[c]!.nombre).join(", ")}`,
      crear.length && `crear ${crear.length === 1 ? "1 artículo nuevo" : `${crear.length} artículos nuevos`} (ocultos hasta que los publiques; ${
        conFotoWeb === 0 ? "sin foto" : conFotoWeb === crear.length ? `con la foto de ${lectura.webNombre}` : `${conFotoWeb} con la foto de ${lectura.webNombre} y ${crear.length - conFotoWeb} sin foto`})`,
      vincular.length && `sumarle el código a ${vincular.length} que ya estaban`,
      costos.length && `actualizar el costo${tambienPrecio ? " y el precio" : ""} de ${costos.length}`,
      conBarras.length && `guardar el código de barras de ${conBarras.length} que ya estaban (a los que no lo tengan)`,
    ].filter(Boolean);
    if (partes.length && !await confirmar(`Se va a ${partes.join(", ")}.`)) return;
    setGuardando(true);
    const creadas = new Map<string, number>();
    if (aCrear.length) {
      const r = await supabase.rpc("crear_marcas", { p_nombres: aCrear.map((c) => lectura.marcasWeb[c]!.nombre) });
      if (r.error) { setGuardando(false); return avisar(`No se pudieron crear las marcas: ${mensajeError(r.error)}`, "error"); }
      aCrear.forEach((c, k) => creadas.set(c, r.data[k]!));
    }
    /** El id de la marca de un fabricante que se preguntó: la recién creada o la que eligió la persona. */
    const marcaDe = (clave: string | null | undefined): number | null => {
      if (!clave) return null;
      const usar = lectura.marcasWeb[clave]?.usar;
      return creadas.get(clave) ?? (typeof usar === "number" ? usar : null);
    };
    /** La marca de la web para un artículo (conocida, o la que se eligió en el recuadro). */
    const marcaDeArticulo = (a: ArticuloCoronel): number | null => {
      const m = marcaWeb({ estado: "ok", a });
      return m.tipo === "marca" ? m.id : m.tipo === "preguntar" ? marcaDe(m.clave) : null;
    };
    // Un código de barras que ya es de otro artículo no se manda (también si está con o sin el 0 adelante)
    const libre = (codigo: string | undefined, id: string | null) => {
      const d = codigo ? duenos.get(codigo) : undefined;
      return codigo && (!d || d.id === id) ? codigo : null;
    };
    const { data, error } = await supabase.rpc("cargar_factura", {
      p_datos: {
        proveedor_id: lectura.analisis.proveedor_id, numero: lectura.factura.numero,
        renglones: lectura.factura.renglones.length, total: lectura.factura.control.totalLeido,
        crear: crear.map((f) => ({
          codigo: lectura.guardarComo[f.art.codigo] ?? f.art.codigo, nombre: f.nombre.trim(), categoria_id: f.categoria_id, marca_id: f.marca_id ?? marcaDe(f.marcaWeb),
          costo: costoDe(lectura, f.art), precio: numero(f.precio), barras: libre(lectura.barras[f.art.codigo], null),
        })),
        // los códigos de barras que traía la factura, para los que ya estaban cargados
        barras: [
          ...lectura.existentes.map((f) => ({ producto_id: f.item.producto.id, codigo: libre(lectura.barras[f.art.codigo], f.item.producto.id) })),
          ...vincular.map((f) => ({ producto_id: (f.decision as { vincular: string }).vincular, codigo: libre(lectura.barras[f.art.codigo], (f.decision as { vincular: string }).vincular) })),
        ].filter((b) => b.codigo),
        vincular: vincular.map((f) => ({ producto_id: (f.decision as { vincular: string }).vincular, codigo: lectura.guardarComo[f.art.codigo] ?? f.art.codigo, costo: costoDe(lectura, f.art) })),
        costos: costos.map((f) => ({ producto_id: f.item.producto.id, costo: costoDe(lectura, f.art), precio: tambienPrecio ? (lectura.sugeridos[f.art.codigo] ?? f.item.precio_sugerido) : null })),
      },
    });
    if (error) { setGuardando(false); return avisar(mensajeError(error), "error"); }
    // todos los artículos de la factura, con lo que llegó y los modelos («Adicional»)
    const todos: { id: string; art: ArticuloFactura; pisar?: boolean }[] = [
      ...data.creados.map((c, k) => ({ id: c.id, art: crear[k]!.art })),
      ...vincular.map((f) => ({ id: (f.decision as { vincular: string }).vincular, art: f.art })),
      ...lectura.existentes.map((f) => ({ id: f.item.producto.id, art: f.art, pisar: f.pisarMarca })),
    ].filter((x) => x.id && x.art);
    // los renglones, para después controlar lo que llega escaneándolo contra esta factura
    let controlable = false;
    if (data.factura_id) {
      const ids = new Map(todos.map((x) => [x.art.codigo, x.id])); // los que no se cargaron van igual, sin artículo
      const r = await supabase.rpc("guardar_renglones_factura", { p_factura: data.factura_id, p_renglones: [...lectura.existentes, ...lectura.nuevas].map(({ art: a }) => ({
        producto_id: ids.get(a.codigo) ?? null, codigo: lectura.guardarComo[a.codigo] ?? a.codigo, descripcion: a.descripcion, cantidad: a.cantidad, costo: a.costo,
      })).sort((x, y) => x.descripcion.localeCompare(y.descripcion, "es")) });
      if (r.error) avisar(`La factura se cargó, pero no se guardaron las cantidades para controlarla: ${mensajeError(r.error)}`, "error");
      else controlable = true;
    }
    const conModelos = todos.filter((x) => x.art.adicionales.length > 0);
    let modelos = 0;
    if (conModelos.length) {
      const r = await supabase.rpc("agregar_variantes", { p_items: conModelos.map((x) => ({ producto_id: x.id, modelos: x.art.adicionales })) });
      if (r.error) avisar(`La factura se cargó, pero no se pudieron guardar los modelos: ${mensajeError(r.error)}`, "error");
      else modelos = r.data;
    }

    // lo que se eligió para cada fabricante nuevo se recuerda para las próximas facturas
    if (usadas.size) {
      const { error: e } = await supabase.from("marcas_fabricante").upsert(
        [...usadas].map((c) => ({ proveedor_id: lectura.analisis.proveedor_id, fabricante: c, marca_id: marcaDe(c), actualizado: new Date().toISOString() })),
        { onConflict: "proveedor_id,fabricante" });
      if (e) avisar(`La factura se cargó, pero no se pudo recordar la marca elegida: ${mensajeError(e)}`, "error");
    }

    // lo de la web del proveedor: proveedor, códigos de barras de cada modelo, modelos y fotos
    let web: ResultadoCargaFactura["web"] = null;
    if (lectura.web) {
      const conWeb = todos.flatMap((x) => {
        const e = lectura.web![x.art.codigo];
        return e?.estado === "ok" ? [{ ...x, a: e.a }] : [];
      });
      const noEncontrados = todos.filter((x) => lectura.web![x.art.codigo]?.estado !== "ok").map((x) => x.art.descripcion);
      const conMarca = crear.filter((f) => f.marca_id === null && marcaDe(f.marcaWeb)).length + crear.filter((f) => f.marca_id !== null && f.marcaDeWeb).length;
      web = { proveedor: lectura.webNombre, encontrados: conWeb.length, noEncontrados, barras: 0, ocupados: 0, fotos: 0, fotosFallidas: 0, marcas: conMarca, marcasNuevas: aCrear.map((c) => lectura.marcasWeb[c]!.nombre) };
      if (conWeb.length) {
        setProgreso(`Guardando los datos de ${lectura.webNombre}…`);
        const r = await supabase.rpc("vincular_proveedor", {
          p_proveedor: lectura.analisis.proveedor_id!,
          p_items: conWeb.map((x) => ({
            producto_id: x.id, codigo: x.a.codigo, barras: x.a.barras.filter((b) => libre(b, x.id)), modelos: x.a.modelos.map((m) => m.nombre),
            // la marca: a los que no tienen; a los que tienen otra, sólo si se eligió «Usar la de Coronel»
            marca_id: marcaDeArticulo(x.a), pisar_marca: !!x.pisar,
          })),
        });
        if (r.error) avisar(`La factura se cargó, pero no se pudieron guardar los datos de ${lectura.webNombre}: ${mensajeError(r.error)}`, "error");
        else { web.barras = r.data.barras; web.ocupados = conWeb.reduce((n, x) => n + x.a.barras.filter((b) => !libre(b, x.id)).length, 0) + r.data.ocupados.length; web.marcas += r.data.marcas; }
        // fotos: a los que no tienen ninguna (los nuevos, y los que ya estaban sin foto)
        const sinFoto = new Set([...data.creados.map((c) => c.id), ...lectura.existentes.filter((f) => !f.item.producto.ruta_thumb).map((f) => f.item.producto.id)]);
        const pedidos = fotosWeb ? conWeb.filter((x) => sinFoto.has(x.id) && x.a.fotos.length).map((x) => ({ producto_id: x.id, fotos: x.a.fotos })) : [];
        if (pedidos.length) {
          const f = await traerFotos(supabase, pedidos, (h, t) => setProgreso(`Trayendo fotos de ${lectura.webNombre}: ${h} de ${t}…`));
          web.fotos = f.fotos; web.fotosFallidas = f.fallidas;
          if (f.motivo) console.warn("fotos de Coronel:", f.motivo);
        }
        setProgreso(null);
      }
    }

    setGuardando(false);
    setHecho({ ...data, controlable, modelos, web, etiquetas: todos.map((x) => ({ id: x.id, cantidad: Math.max(1, Math.round(x.art.cantidad || 1)) })) });
    setLectura(null);
    window.scrollTo({ top: 0 });
  }

  if (hecho) return <Listo hecho={hecho} otra={() => setHecho(null)} />;

  /** Lo que va a quedar de marca para un nuevo con una marca de la web que no tenemos. */
  const textoMarcaWeb = (f: FilaNueva) => {
    const m = f.marcaWeb ? lectura?.marcasWeb[f.marcaWeb] : undefined;
    if (!m || m.usar === "") return undefined;
    return m.usar === "crear" ? `${m.nombre} (nueva)` : listas?.marcas.find((x) => x.id === m.usar)?.nombre;
  };

  const parecidas = lectura?.nuevas.filter((f) => f.item.estado === "parecido") ?? [];
  const nuevas = lectura?.nuevas.filter((f) => f.item.estado === "nuevo") ?? [];
  const algo = resumen.crear.length + resumen.vincular.length + resumen.costos.length + resumen.conBarras.length;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Cargar desde factura</h1>
        <p className="text-sm text-suave">
          Subí la foto o el PDF de la factura: se leen los renglones, se revisan acá y recién ahí se cargan. La foto la lee una IA y no se guarda.
          Los artículos que ya tenemos se reconocen por su código; los nuevos se crean <strong>ocultos</strong>, para que los revises (y les agregues la foto si no la tienen) antes de publicarlos. En las facturas de Coronel, la foto se trae de su web.
        </p>
      </div>

      {leyendo ? (
        <p className="tarjeta animate-pulse p-5 text-center font-medium" role="status">{avisoLectura ?? "Leyendo la factura…"} (con fotos tarda hasta un minuto por hoja)</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="tarjeta flex cursor-pointer flex-col items-center gap-1 border-dashed p-5 text-center hover:border-coral">
            <IconoCamara className="size-7 text-coral" />
            <span className="font-medium">Subir Foto de las facturas</span>
            <span className="text-xs text-suave">Una por hoja, hasta 4. Desde el celular también se puede sacar en el momento.</span>
            <input type="file" accept="image/*" multiple className="sr-only" data-testid="fotos-factura"
              onChange={(e) => { const a = Array.from(e.target.files ?? []); e.target.value = ""; if (a.length) leerFotos(a); }} />
          </label>
          <label className="tarjeta flex cursor-pointer flex-col items-center gap-1 border-dashed p-5 text-center hover:border-coral">
            <IconoFactura className="size-7 text-coral" />
            <span className="font-medium">Subir PDF de la factura</span>
            <span className="text-xs text-suave">El archivo PDF, si el proveedor lo manda así.</span>
            <input type="file" accept="application/pdf,.pdf" className="sr-only" data-testid="archivo-factura"
              onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ""; if (a) leer(a); }} />
          </label>
        </div>
      )}
      {lectura && <p className="text-center text-xs text-suave">Revisando: {lectura.archivo}</p>}

      {error && <p role="alert" className="tarjeta border-red-300 bg-red-50 p-4 text-sm text-red-800">{error}</p>}

      {deFotos && listas && !leyendo && (
        <section className="tarjeta space-y-3 p-4" data-testid="factura-proveedor">
          <div>
            <h2 className="font-semibold">¿De qué proveedor es?</h2>
            <p className="text-sm text-suave">
              {deFotos.factura.renglones.length === 1 ? "Se leyó 1 renglón" : `Se leyeron ${deFotos.factura.renglones.length} renglones`}{deFotos.factura.numero ? ` de la factura ${deFotos.factura.numero}` : ""}
              {deFotos.factura.proveedor ? <>. En la foto dice «{deFotos.factura.proveedor}».</> : ". En la foto no se ve el nombre del proveedor."}
            </p>
          </div>
          <select className="campo" aria-label="Proveedor" value={deFotos.proveedor} onChange={(e) => setDeFotos({ ...deFotos, proveedor: e.target.value })}>
            <option value="">Elegí el proveedor…</option>
            {listas.proveedores.map((p) => <option key={p.id} value={p.nombre}>{p.nombre}</option>)}
            <option value="otro">Otro (escribirlo)</option>
          </select>
          {deFotos.proveedor === "otro" && (
            <input className="campo" aria-label="Nombre del proveedor" placeholder="Nombre del proveedor" value={deFotos.otro}
              onChange={(e) => setDeFotos({ ...deFotos, otro: e.target.value })} />
          )}
          <button className="btn-primario w-full" onClick={seguirConProveedor}>Seguir</button>
        </section>
      )}

      {lectura && listas && (
        <>
          <Control lectura={lectura} />
          {lectura.web && <ResumenWeb web={lectura.web} fotos={fotosWeb} setFotos={setFotosWeb} proveedor={lectura.webNombre} />}
          {lectura.web && Object.keys(lectura.marcasWeb).length > 0 && (
            <MarcasWeb lectura={lectura} marcas={listas.marcas} cambiar={cambiarMarcaWeb} />
          )}

          {parecidas.length > 0 && (
            <section className="space-y-2">
              <h2 className="font-semibold">Para confirmar ({parecidas.length})</h2>
              <p className="text-sm text-suave">Hay uno cargado con un nombre casi igual, o con el mismo código pero de otro proveedor. ¿Es el mismo? Si no elegís, no se cargan.</p>
              <ul className="space-y-2" data-testid="factura-parecidos">
                {parecidas.map((f) => (
                  <li key={f.art.codigo} className="tarjeta space-y-2 p-3">
                    <Renglon art={f.art} />
                    <CodigoDeOtro lista={ajenos(f.art.codigo, typeof f.decision === "object" ? f.decision.vincular : null)} esEse={(id) => cambiarNueva(f.art.codigo, { decision: { vincular: id } })} />
                    {lectura.web && <InfoCoronel e={lectura.web[f.art.codigo]} nombre={f.art.descripcion} elegir={elegirWeb(f.art.codigo)} proveedor={lectura.webNombre} />}
                    {f.item.de_otro_proveedor && (
                      <p className="rounded-xl border border-amber-300 bg-amber-50 p-2 text-sm" data-testid="codigo-otro-proveedor">
                        El código <strong className="font-mono">{f.art.codigo}</strong> también es de un artículo de <strong>{f.item.de_otro_proveedor.proveedor}</strong>. ¿A cuál se refiere esta factura de {lectura.factura.proveedor}?
                      </p>
                    )}
                    {f.item.parecidos.map((p) => (
                      <label key={p.id} className={`flex items-center gap-3 rounded-xl border p-2 ${typeof f.decision === "object" && f.decision.vincular === p.id ? "border-coral bg-coral/5" : "border-borde"}`}>
                        <input type="radio" name={`d-${f.art.codigo}`} checked={typeof f.decision === "object" && f.decision.vincular === p.id}
                          onChange={() => cambiarNueva(f.art.codigo, { decision: { vincular: p.id } })} />
                        <Miniatura ficha={p} />
                        <span className="min-w-0 flex-1 text-sm">
                          <span className="block font-medium">Es este</span>
                          <span className="block leading-tight">{p.nombre}</span>
                          <span className="text-xs text-suave">{p.sku}{p.estado !== "publicado" ? " · oculto" : ""}</span>
                        </span>
                      </label>
                    ))}
                    <label className="flex items-center gap-3 rounded-xl border border-borde p-2 text-sm">
                      <input type="radio" name={`d-${f.art.codigo}`} checked={f.decision === "crear"} onChange={() => cambiarNueva(f.art.codigo, { decision: "crear" })} />
                      Es otro: crearlo nuevo
                    </label>
                    {f.decision === "crear" && <CamposNuevo f={f} listas={listas} cambiar={cambiarNueva} pendiente={textoMarcaWeb(f)} />}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {nuevas.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-semibold">Nuevos ({nuevas.length})</h2>
                <button className="text-sm text-suave underline underline-offset-2" onClick={() => {
                  const todos = nuevas.every((f) => f.decision === "crear");
                  for (const f of nuevas) cambiarNueva(f.art.codigo, { decision: todos ? "saltar" : "crear" });
                }}>{nuevas.every((f) => f.decision === "crear") ? "Destildar todos" : "Tildar todos"}</button>
              </div>
              <p className="text-sm text-suave">Revisá la categoría y el precio (sugerido: costo × margen, redondeado). Con «Cambiar» también corregís el nombre y la marca.</p>
              <ul className="space-y-2" data-testid="factura-nuevos">
                {nuevas.map((f) => (
                  <li key={f.art.codigo} className={`tarjeta space-y-2 p-3 ${f.decision === "crear" ? "" : "opacity-60"}`}>
                    <label className="flex items-start gap-3">
                      <input type="checkbox" className="mt-1 size-5 shrink-0" checked={f.decision === "crear"}
                        onChange={(e) => cambiarNueva(f.art.codigo, { decision: e.target.checked ? "crear" : "saltar" })} aria-label={`Crear ${f.art.descripcion}`} />
                      <Renglon art={f.art} nombre={f.nombre} />
                    </label>
                    <CodigoDeOtro lista={ajenos(f.art.codigo, typeof f.decision === "object" ? f.decision.vincular : null)} esEse={(id) => cambiarNueva(f.art.codigo, { decision: { vincular: id } })} />
                    {typeof f.decision === "object" && (
                      <p className="text-sm font-medium text-emerald-800">No se crea: se le suma el código del proveedor al que ya tenés. (Para crearlo igual, tildalo.)</p>
                    )}
                    {lectura.web && <InfoCoronel e={lectura.web[f.art.codigo]} nombre={f.art.descripcion} elegir={elegirWeb(f.art.codigo)} proveedor={lectura.webNombre} />}
                    {f.decision === "crear" && <CamposNuevo f={f} listas={listas} cambiar={cambiarNueva} pendiente={textoMarcaWeb(f)} />}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {lectura.existentes.length > 0 && (
            <section className="space-y-2">
              <h2 className="font-semibold">Ya los tenemos ({lectura.existentes.length})</h2>
              {lectura.existentes.some((f) => cambioCosto(f, costoDe(lectura, f.art))) && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4" checked={tambienPrecio} onChange={(e) => setTambienPrecio(e.target.checked)} />
                  A los que les cambió el costo, ponerles también el precio sugerido
                </label>
              )}
              <ul className="tarjeta divide-y divide-borde" data-testid="factura-existentes">
                {lectura.existentes.map((f) => {
                  const p = f.item.producto;
                  const costo = costoDe(lectura, f.art);
                  const cambio = cambioCosto(f, costo);
                  const pct = p.costo ? Math.round(((costo - p.costo) / p.costo) * 100) : null;
                  const sugerido = lectura.sugeridos[f.art.codigo] ?? f.item.precio_sugerido;
                  return (
                    <li key={f.art.codigo} className="flex items-center gap-3 p-2.5">
                      <Miniatura ficha={p} />
                      <div className="min-w-0 flex-1 text-sm">
                        <Link href={`/panel/articulos/${p.id}`} className="line-clamp-2 leading-tight hover:underline">{p.nombre}</Link>
                        <p className="text-xs text-suave">
                          {p.sku}{p.estado !== "publicado" ? ` · ${p.estado === "archivado" ? "archivado" : "oculto"}` : ""} · ×{f.art.cantidad}
                          {lectura.barras[f.art.codigo] && <> · <span data-testid="barras-leido">cód. barras {lectura.barras[f.art.codigo]}</span></>}
                        </p>
                        {cambio ? (
                          <label className="mt-1 flex items-center gap-2 text-xs">
                            <input type="checkbox" checked={f.actualizar} onChange={(e) => cambiarExiste(f.art.codigo, { actualizar: e.target.checked })} />
                            <span>
                              Costo {p.costo === null ? "sin cargar" : moneda(p.costo)} → <strong>{moneda(costo)}</strong>
                              {pct !== null && pct !== 0 && <span className={pct > 0 ? "text-red-700" : "text-emerald-700"}> ({pct > 0 ? "+" : ""}{pct}%)</span>}
                              {tambienPrecio && f.actualizar && sugerido !== null && <> · precio {moneda(p.precio)} → <strong>{moneda(sugerido)}</strong></>}
                            </span>
                          </label>
                        ) : (
                          <p className="mt-1 text-xs text-suave">Mismo costo ({moneda(costo)})</p>
                        )}
                        {lectura.web && <div className="mt-1"><InfoCoronel e={lectura.web[f.art.codigo]} nombre={f.art.descripcion} elegir={elegirWeb(f.art.codigo)} proveedor={lectura.webNombre} /></div>}
                        <CodigoDeOtro lista={ajenos(f.art.codigo, p.id)} />
                        {(() => {
                          // tiene una marca distinta a la de Coronel: no se pisa, salvo que se elija
                          const m = marcaWeb(lectura.web?.[f.art.codigo]);
                          const web = m.tipo === "marca" ? listas.marcas.find((x) => x.id === m.id)?.nombre : m.tipo === "preguntar" ? m.nombre : null;
                          // si su marca está en el nombre del artículo, ésa es la buena: no se ofrece cambiarla
                          if (!web || !p.marca || claveMarca(p.marca) === claveMarca(web) || ` ${limpio(p.nombre)} `.includes(` ${limpio(p.marca)} `)) return null;
                          return (
                            <label className="mt-1 flex items-center gap-2 text-xs" data-testid="coronel-otra-marca">
                              <input type="checkbox" checked={!!f.pisarMarca} onChange={(x) => cambiarExiste(f.art.codigo, { pisarMarca: x.target.checked })} />
                              <span>Marca: tiene «{p.marca}», Coronel dice «{web}». Usar la de Coronel</span>
                            </label>
                          );
                        })()}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 -mx-4 space-y-1 border-t border-borde bg-crema/95 px-4 py-3 backdrop-blur md:bottom-0">
            {resumen.invalidos.length > 0 && <p className="text-xs text-red-700">Revisá {resumen.invalidos.length === 1 ? "un nombre o precio" : `${resumen.invalidos.length} nombres o precios`}.</p>}
            {resumen.sinDecidir > 0 && <p className="text-xs text-suave">{resumen.sinDecidir} para confirmar sin elegir (no se cargan).</p>}
            <button className="btn-primario w-full" disabled={guardando || resumen.invalidos.length > 0 || (!algo && !lectura.existentes.length)} onClick={cargar}>
              {guardando ? (progreso ?? "Cargando…") : algo ? `Cargar: ${[
                resumen.crear.length && `${resumen.crear.length} nuevos`,
                resumen.vincular.length && `${resumen.vincular.length} con código`,
                resumen.costos.length && `${resumen.costos.length} ${resumen.costos.length === 1 ? "costo" : "costos"}`,
                resumen.conBarras.length && `${resumen.conBarras.length} ${resumen.conBarras.length === 1 ? "código de barras" : "códigos de barras"}`,
              ].filter(Boolean).join(" · ")}` : lectura.existentes.length ? "Guardarla para controlar lo que llegó" : "No hay nada para cargar"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Los códigos de barras de un artículo de la factura: el que se leyó de la foto y los de la web del proveedor. */
function barrasDe(l: Lectura, codigo: string): string[] {
  const e = l.web?.[codigo];
  return [l.barras[codigo], ...(e?.estado === "ok" ? e.a.barras : [])].filter((c): c is string => !!c);
}

/** Aviso: el código de barras de este renglón ya es de otro artículo (¿será el mismo?). */
function CodigoDeOtro({ lista, esEse }: { lista: { codigo: string; dueno: DuenoCodigo }[]; esEse?: (id: string) => void }) {
  if (!lista.length) return null;
  const unicos = [...new Map(lista.map((x) => [x.dueno.id, x])).values()];
  return (
    <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-2 text-sm" data-testid="codigo-de-otro">
      {unicos.map(({ codigo, dueno }) => (
        <div key={dueno.id} className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 basis-52">
            El código de barras <strong className="font-mono">{codigo}</strong> ya es de{" "}
            <a href={`/panel/articulos/${dueno.id}`} target="_blank" rel="noopener" className="font-medium underline">{dueno.nombre} ({dueno.sku})</a>. No se le cambia.
          </p>
          {esEse && <button type="button" className="btn-claro px-3 py-1.5 text-xs" onClick={() => esEse(dueno.id)}>Es el mismo artículo</button>}
        </div>
      ))}
    </div>
  );
}

/** Cuánto se encontró en la web del proveedor (mientras busca, avanza solo). */
function ResumenWeb({ web, fotos, setFotos, proveedor }: { web: Record<string, EstadoCoronel>; fotos: boolean; setFotos: (v: boolean) => void; proveedor: string }) {
  const e = Object.values(web);
  const buscando = e.filter((x) => x.estado === "buscando").length;
  const ok = e.filter((x) => x.estado === "ok").length;
  const no = e.length - buscando - ok;
  return (
    <section className="tarjeta space-y-2 p-3 text-sm" data-testid="coronel-resumen">
      <p className="font-medium">
        {buscando ? `Buscando en la web de ${proveedor}… ${e.length - buscando} de ${e.length}` : `${proveedor}: se encontraron ${ok} de ${e.length}`}
        {!buscando && no > 0 && <span className="font-normal text-amber-800"> · {no} no {no === 1 ? "aparece" : "aparecen"} (se cargan con los datos de la factura)</span>}
      </p>
      <p className="text-xs text-suave">{proveedor === "DyG"
        ? "De la web de DyG se toman la foto y la marca (si está en el nombre). El costo es el de la factura, con el descuento. DyG no publica códigos de barras: se escanean al recibir."
        : "De la web se toman el costo de lista (sin el descuento de la oferta), los códigos de barras de cada modelo y los modelos; el artículo queda con Coronel como proveedor."}</p>
      <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={fotos} onChange={(x) => setFotos(x.target.checked)} /> Traer las fotos de {proveedor} a los que no tienen foto</label>
    </section>
  );
}

/** Marcas que trae la web y no tenemos: crearlas, usar una nuestra o dejarlos sin marca. Nunca se crea una sin verla acá. */
function MarcasWeb({ lectura, marcas, cambiar }: {
  lectura: Lectura; marcas: { id: number; nombre: string }[]; cambiar: (clave: string, usar: MarcaWeb["usar"]) => void;
}) {
  const cuantos = (clave: string) => Object.values(lectura.web ?? {}).filter((e) => e.estado === "ok" && claveMarca(e.a.marca) === clave).length;
  const lista = Object.entries(lectura.marcasWeb);
  return (
    <section className="tarjeta space-y-2 p-3 text-sm" data-testid="coronel-marcas">
      <p className="font-medium">{lista.length === 1 ? "Un fabricante nuevo de Coronel: ¿qué marca es?" : `${lista.length} fabricantes nuevos de Coronel: ¿qué marca son?`}</p>
      <p className="text-xs text-suave">
        Coronel no dice la marca sino el fabricante o importador. Elegí si es una de tus marcas, si se crea o si quedan sin marca.
        Se recuerda para las próximas facturas. A los que ya tienen otra marca (o la dicen en el nombre) no se les cambia.
      </p>
      <ul className="space-y-2">
        {lista.map(([clave, m]) => (
          <li key={clave} className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 font-medium">{m.nombre} <span className="font-normal text-suave">({cuantos(clave) === 1 ? "1 artículo" : `${cuantos(clave)} artículos`})</span></span>
            <select className="campo w-auto py-1.5 text-sm" aria-label={`Marca ${m.nombre}`} value={String(m.usar)}
              onChange={(e) => cambiar(clave, e.target.value === "crear" || e.target.value === "" ? e.target.value : Number(e.target.value))}>
              <option value="crear">Crearla</option>
              <option value="">Sin marca</option>
              <optgroup label="Es una de las mías:">
                {marcas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
              </optgroup>
            </select>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Lo que dice la factura y si se leyó completa. */
function Control({ lectura }: { lectura: Lectura }) {
  const { factura, analisis } = lectura;
  const { renglonesDeclarados, totalDeclarado, totalLeido } = factura.control;
  const completa = factura.avisos.length === 0 && renglonesDeclarados !== null;
  return (
    <section className="space-y-2" data-testid="factura-control">
      <div className={`tarjeta p-3 text-sm ${completa ? "border-emerald-300 bg-emerald-50" : "border-amber-300 bg-amber-50"}`}>
        <p className="font-medium">
          {factura.proveedor}{factura.numero ? ` · n.º ${factura.numero}` : ""} · {factura.renglones.length} renglones · {moneda(totalDeclarado ?? totalLeido)}
        </p>
        {completa ? (
          <p>✔ Se leyó completa: coinciden la cantidad de renglones y el total.</p>
        ) : (
          <ul className="list-disc pl-5">
            {factura.avisos.map((a) => <li key={a}>{a}</li>)}
            {renglonesDeclarados === null && <li>No encontré el pie de la factura: fijate que estén todas las páginas.</li>}
          </ul>
        )}
      </div>
      {lectura.dudosos.length > 0 && (
        <div className="tarjeta border-amber-300 bg-amber-50 p-3 text-sm" data-testid="barras-dudosos">
          <p className="font-medium">
            {lectura.dudosos.length === 1 ? "Un código de barras se leyó mal" : `${lectura.dudosos.length} códigos de barras se leyeron mal`} y no se va{lectura.dudosos.length === 1 ? "" : "n"} a guardar
          </p>
          <p className="text-xs">No {lectura.dudosos.length === 1 ? "cierra" : "cierran"} con su último número (el verificador): seguro la foto confundió algún número.{lectura.web ? " Si el artículo está en la web de Coronel, sus códigos se traen de ahí." : " Se pueden escanear después desde la ficha."}</p>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {lectura.dudosos.map((d) => <li key={d.codigo}>{d.descripcion}: se leyó {d.leido}</li>)}
          </ul>
        </div>
      )}
      {analisis.ya_cargada && (
        <p className="tarjeta border-amber-300 bg-amber-50 p-3 text-sm" role="status">
          <strong>Ojo: esta factura ya se cargó</strong> el {fechaHora(analisis.ya_cargada.fecha)}{analisis.ya_cargada.usuario ? ` (${analisis.ya_cargada.usuario})` : ""}.
          Los artículos que se crearon esa vez ya aparecen abajo como «Ya los tenemos».
        </p>
      )}
    </section>
  );
}

function Renglon({ art, nombre }: { art: ArticuloFactura; nombre?: string }) {
  return (
    <span className="block min-w-0 flex-1 text-sm">
      <span className="block font-medium leading-tight">{nombre?.trim() || art.descripcion}</span>
      <span className="block text-xs text-suave">
        Cód. {art.codigo} · ×{art.cantidad} · costo {moneda(art.costo)}
        {art.adicionales.length > 0 && <> · modelos: {art.adicionales.join(", ")}</>}
      </span>
    </span>
  );
}

function Miniatura({ ficha }: { ficha: Pick<FichaCorta, "ruta_thumb"> }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={urlFoto(ficha.ruta_thumb)} alt="" className="size-12 shrink-0 rounded-lg bg-crema object-contain" />;
}

function CamposNuevo({ f, listas, cambiar, pendiente }: {
  f: FilaNueva;
  /** la marca de la web que se va a crear o asignar al cargar */
  pendiente?: string;
  listas: { categorias: { id: number; nombre: string }[]; marcas: { id: number; nombre: string }[] };
  cambiar: (codigo: string, cambio: Partial<FilaNueva>) => void;
}) {
  const id = f.art.codigo;
  const [abierto, setAbierto] = useState(false);
  if (!abierto) {
    // Resumen en un renglón: con 60 artículos, la lista entera abierta se hace eterna en el celular
    const precio = numero(f.precio);
    return (
      <p className="flex items-center gap-2 pl-8 text-sm">
        <span className="min-w-0 flex-1">
          {listas.categorias.find((c) => c.id === f.categoria_id)?.nombre ?? "—"}
          {" · "}{precio === null ? "sin precio" : <strong>{moneda(precio)}</strong>}
          {" · "}{listas.marcas.find((m) => m.id === f.marca_id)?.nombre ?? (pendiente ?? "sin marca")}
        </span>
        <button className="btn-claro shrink-0 px-3 py-1 text-xs" onClick={() => setAbierto(true)}>Cambiar</button>
      </p>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-2 pl-8">
      <label className="col-span-2">
        <span className="etiqueta-campo">Nombre</span>
        <textarea className="campo min-h-[2.75rem] py-1.5 text-sm" rows={2} maxLength={200} value={f.nombre} onChange={(e) => cambiar(id, { nombre: e.target.value })} />
      </label>
      <label>
        <span className="etiqueta-campo">Categoría</span>
        <select className="campo py-1.5 text-sm" value={f.categoria_id} onChange={(e) => cambiar(id, { categoria_id: Number(e.target.value) })}>
          {listas.categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
      </label>
      <label>
        <span className="etiqueta-campo">Precio</span>
        <input className="campo py-1.5 text-sm" inputMode="numeric" value={f.precio} placeholder="Sin precio" onChange={(e) => cambiar(id, { precio: e.target.value })} />
      </label>
      <label className="col-span-2">
        <span className="etiqueta-campo">Marca</span>
        <select className="campo py-1.5 text-sm" value={f.marca_id ?? ""} onChange={(e) => cambiar(id, { marca_id: e.target.value ? Number(e.target.value) : null, marcaWeb: undefined, marcaDeWeb: false })}>
          <option value="">Sin marca</option>
          {listas.marcas.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
        </select>
      </label>
    </div>
  );
}

function Listo({ hecho, otra }: { hecho: ResultadoCargaFactura; otra: () => void }) {
  return (
    <div className="space-y-4" data-testid="factura-lista">
      <h1 className="text-xl font-semibold">Factura cargada ✔</h1>
      {hecho.web?.proveedor === "DyG" && (
        <p className="text-sm">DyG no publica códigos de barras: <Link href="/panel/escanear-codigos" className="font-medium text-coral underline">escanealos ahora en el estante</Link>.</p>
      )}
      <p className="tarjeta p-4 text-sm">
        {hecho.creados.length > 0 && <>Se crearon <strong>{hecho.creados.length} artículos nuevos</strong>, ocultos hasta que {hecho.web?.fotos ? "los revises" : "les pongas foto"} y los publiques. </>}
        {hecho.vinculados > 0 && <>{hecho.vinculados} ya cargados ahora tienen el código del proveedor. </>}
        {hecho.costos > 0 && <>Se actualizó el costo de {hecho.costos}. </>}
        {hecho.web && <>
          De {hecho.web.proveedor}: se encontraron {hecho.web.encontrados}{hecho.web.barras ? `, se guardaron ${hecho.web.barras} códigos de barras` : ""}{hecho.web.fotos ? ` y ${hecho.web.fotos} fotos` : ""}.{" "}
          {hecho.web.fotosFallidas > 0 && <>{hecho.web.fotosFallidas === 1 ? "1 foto no se pudo" : `${hecho.web.fotosFallidas} fotos no se pudieron`} traer sola{hecho.web.fotosFallidas === 1 ? "" : "s"} (el servidor de fotos de {hecho.web.proveedor} no lo permitió): en cada artículo aparecen sus «Fotos de Coronel» para copiarlas y pegarlas. </>}
          {hecho.web.marcas > 0 && <>Se puso la marca a {hecho.web.marcas === 1 ? "1 artículo" : `${hecho.web.marcas} artículos`}{hecho.web.marcasNuevas.length ? ` (marcas nuevas: ${hecho.web.marcasNuevas.join(", ")})` : ""}. </>}
          {hecho.web.ocupados > 0 && <>{hecho.web.ocupados} {hecho.web.ocupados === 1 ? "código de barras ya era" : "códigos de barras ya eran"} de otro artículo y no se tocaron. </>}
        </>}
        {!!hecho.modelos && <>Se anotaron los modelos (columna «Adicional») en {hecho.modelos === 1 ? "1 artículo" : `${hecho.modelos} artículos`}. </>}
        {!hecho.creados.length && !hecho.vinculados && !hecho.costos && <>Todo lo de esta factura ya estaba cargado. </>}
        {!!hecho.barras && <>{hecho.barras === 1 ? "Se guardó 1 código de barras" : `Se guardaron ${hecho.barras} códigos de barras`}: Consultar precio y Cobrar ya los reconocen.</>}
      </p>
      {hecho.controlable && (
        <Link href={`/panel/controlar?factura=${hecho.factura_id}`} className="btn-primario w-full py-3" data-testid="ir-controlar">
          <IconoEscanear className="size-5" /> Controlar lo que llegó
        </Link>
      )}
      {!!hecho.etiquetas?.length && (
        <Link href="/panel/etiquetas" className="btn-claro w-full" onClick={() => mandarAEtiquetas(hecho.etiquetas!, true)}>
          <IconoEtiqueta className="size-5" /> Imprimir etiquetas de los que no tienen código de barras
        </Link>
      )}
      {!!hecho.web?.noEncontrados.length && (
        <section className="space-y-2" data-testid="coronel-no-encontrados">
          <h2 className="font-semibold">No se encontraron en {hecho.web.proveedor} ({hecho.web.noEncontrados.length})</h2>
          <p className="text-sm text-suave">Se cargaron con los datos de la factura, pero sin foto ni códigos de barras de la web ({hecho.web.proveedor} a veces oculta los que no tiene). Se pueden completar desde la ficha o con etiquetas.</p>
          <ul className="tarjeta divide-y divide-borde text-sm">
            {hecho.web.noEncontrados.map((n, k) => <li key={k} className="p-2.5">{n}</li>)}
          </ul>
        </section>
      )}
      {hecho.creados.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">{hecho.web?.fotos ? "Para revisar y publicar" : "Para agregarles foto"}</h2>
          <ul className="tarjeta divide-y divide-borde">
            {hecho.creados.map((c) => (
              <li key={c.id}>
                <Link href={`/panel/articulos/${c.id}`} className="flex items-center gap-3 p-3 text-sm hover:text-coral">
                  <span className="min-w-0 flex-1 truncate">{c.nombre}</span>
                  <span className="shrink-0 text-xs text-suave">{c.sku}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="text-sm text-suave">También los encontrás en Artículos → Ocultos.</p>
        </section>
      )}
      <div className="flex gap-2">
        <button className="btn-claro flex-1" onClick={otra}>Cargar otra factura</button>
        <Link href="/panel/articulos?f=ocultos" className="btn-claro flex-1">Ver los ocultos</Link>
      </div>
    </div>
  );
}

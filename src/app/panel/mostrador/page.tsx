"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { Escaner } from "@/componentes/panel/Escaner";
import { NoEncontrado } from "@/componentes/panel/Escanear";
import { mensajeError } from "@/lib/errores";
import { esCodigoDeBarras, moneda, palabrasBusqueda, urlFoto } from "@/lib/formato";
import { conRecargo, cuenta, pitido, subtotal, useCuenta, useLectorTeclado, valorCuota, type FormaPago, type ItemCuenta } from "@/lib/mostrador";
import { IconoCamara, IconoCerrar } from "@/componentes/ui/Iconos";
import type { ConsultaMostrador } from "@/lib/supabase/database.types";

type Encontrado = Extract<ConsultaMostrador, { encontrado: true }>;

/**
 * Mostrador: escaneás y ves el precio. Si hay una cuenta en curso, lo que escaneás se suma.
 * Funciona con lector USB/inalámbrico (escribe como un teclado) y con la cámara.
 */
export default function PaginaMostrador() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const items = useCuenta();
  const cobrando = items.length > 0;
  const [codigo, setCodigo] = useState("");
  const [ultimo, setUltimo] = useState<ConsultaMostrador | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [camara, setCamara] = useState(false);
  const [forma, setForma] = useState<number | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [varios, setVarios] = useState<{ monto: string; texto: string } | null>(null);

  const { datos: faltan, recargar: recargarFaltan } = useCargar(async () => {
    const { data } = await supabase.from("codigos_no_encontrados").select("codigo,veces,ultima_vez").order("ultima_vez", { ascending: false }).limit(50);
    return data ?? [];
  });
  const { datos: formas } = useCargar(async () => {
    const { data } = await supabase.from("formas_pago").select("*").eq("activa", true).order("orden");
    return (data ?? []) as FormaPago[];
  });

  /** Lo que pasa al escanear (lector, cámara o tipeado). */
  async function leer(crudo: string) {
    const c = crudo.trim();
    if (!c || buscando) return;
    setBuscando(true);
    setCodigo("");
    const { data, error } = await supabase.rpc("consulta_mostrador", { p_codigo: c });
    setBuscando(false);
    if (error) { pitido(false); return avisar(mensajeError(error), "error"); }
    if (!data) return;
    pitido(data.encontrado);
    setUltimo(data);
    if (!data.encontrado) recargarFaltan();
    // con una cuenta en curso, lo que se escanea se suma
    if (data.encontrado && cuenta_en_curso()) sumar(data);
  }
  const cuenta_en_curso = () => items.length > 0;
  useLectorTeclado(leer);

  function sumar(p: Encontrado) {
    cuenta.sumar({ clave: p.id, producto_id: p.id, sku: p.sku, nombre: p.nombre, precio: p.precio, foto: p.ruta_thumb });
  }

  async function cobrado() {
    const f = formas?.find((x) => x.id === forma);
    if (!f) return;
    setGuardando(true);
    const { data, error } = await supabase.rpc("registrar_venta", {
      p_forma_pago: f.id,
      p_items: items.map((i) => ({ producto_id: i.producto_id, nombre: i.nombre, precio: i.precio, cantidad: i.cantidad })),
    });
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    cuenta.vaciar();
    setForma(null);
    setUltimo(null);
    avisar(`Venta guardada ✔ ${moneda(data.total)} · ${f.nombre}`);
  }

  const total = subtotal(items);
  const sinPrecio = items.filter((i) => i.precio === null).length;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* encabezado: en qué modo está */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Mostrador</h1>
        <span data-testid="modo" className={`rounded-full px-3 py-1 text-sm font-semibold ${cobrando ? "bg-coral text-white" : "bg-sky-100 text-sky-900"}`}>
          {cobrando ? `Cobrando · ${items.reduce((s, i) => s + i.cantidad, 0)} ${items.length === 1 && items[0]!.cantidad === 1 ? "artículo" : "artículos"}` : "Consultando precios"}
        </span>
      </div>

      {/* escanear */}
      <div className="tarjeta space-y-2 p-3">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); leer(codigo); }}>
          <input
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            placeholder="Escaneá o escribí el código"
            aria-label="Código"
            inputMode="numeric"
            className="campo min-w-0 flex-1 text-lg"
            enterKeyHint="search"
          />
          <button className="btn-claro px-4" disabled={buscando}>{buscando ? "…" : "Buscar"}</button>
        </form>
        <button type="button" onClick={() => setCamara(true)} className="btn-primario w-full py-3">
          <IconoCamara className="size-5" /> Escanear con la cámara
        </button>
        <BuscarPorNombre alElegir={(sku) => leer(sku)} />
        <p className="text-center text-xs text-suave">Con lector de códigos: escaneá directo, sin tocar nada (con esta pantalla abierta).</p>
      </div>

      <div className="space-y-4">
        {/* lo último escaneado */}
        <div className="space-y-3">
          {ultimo?.encontrado ? (
            cobrando ? <UltimoSumado p={ultimo} /> : <FichaPrecio p={ultimo} formas={formas ?? []} alCobrar={() => { sumar(ultimo); }} />
          ) : ultimo && !ultimo.encontrado ? (
            <NoEncontrado
              codigo={ultimo.codigo}
              alAsignar={async (id) => {
                const { error } = await supabase.from("codigos").insert({ codigo: ultimo.codigo, producto_id: id, tipo: esCodigoDeBarras(ultimo.codigo) ? "barras" : "legado" });
                if (error) return avisar(mensajeError(error), "error");
                avisar("Código asignado ✔ La próxima vez lo encuentra directo.");
                recargarFaltan();
                leer(ultimo.codigo);
              }}
            />
          ) : !cobrando ? (
            <div className="tarjeta p-8 text-center text-suave">
              <p className="text-4xl" aria-hidden>🏷️</p>
              <p className="mt-2 text-lg font-medium text-tinta">Escaneá un artículo para ver el precio</p>
              <p className="mt-1 text-sm">Para cobrar, tocá «Cobrar este» o «Varios».</p>
            </div>
          ) : null}
          {!cobrando && (
            <button type="button" className="btn-claro w-full" onClick={() => setVarios({ monto: "", texto: "" })}>+ Cobrar algo sin código («Varios»)</button>
          )}
        </div>

        {/* la cuenta */}
        {(cobrando || varios) && (
          <section className="tarjeta space-y-3 border-2 border-coral p-3" aria-label="Cuenta" data-testid="cuenta">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Cuenta</h2>
              {cobrando && (
                <button type="button" className="text-sm text-suave underline underline-offset-2" onClick={() => { if (confirm("¿Vaciar la cuenta?")) { cuenta.vaciar(); setForma(null); } }}>
                  Vaciar
                </button>
              )}
            </div>
            <ul className="divide-y divide-borde">
              {items.map((i) => <Renglon key={i.clave} i={i} />)}
            </ul>

            {varios ? (
              <form className="space-y-2 rounded-xl bg-crema p-2" onSubmit={(e) => {
                e.preventDefault();
                const monto = Number(varios.monto.replace(/\./g, "").replace(",", "."));
                if (!(monto > 0)) return;
                cuenta.sumar({ clave: `varios-${Date.now()}`, producto_id: null, sku: null, nombre: varios.texto.trim() || "Varios", precio: monto, foto: null });
                setVarios(null);
              }}>
                <div className="flex gap-2">
                  <input autoFocus inputMode="decimal" placeholder="Monto $" aria-label="Monto" className="campo w-32" value={varios.monto} onChange={(e) => setVarios({ ...varios, monto: e.target.value })} />
                  <input placeholder="Qué es (opcional)" aria-label="Qué es" className="campo min-w-0 flex-1" value={varios.texto} onChange={(e) => setVarios({ ...varios, texto: e.target.value })} />
                </div>
                <div className="flex gap-2">
                  <button type="button" className="btn-claro flex-1" onClick={() => setVarios(null)}>Cancelar</button>
                  <button className="btn-primario flex-1">Sumar</button>
                </div>
              </form>
            ) : (
              <button type="button" className="btn-claro w-full text-sm" onClick={() => setVarios({ monto: "", texto: "" })}>+ Varios (sin código)</button>
            )}

            {cobrando && (
              <>
                <div className="flex items-baseline justify-between rounded-xl bg-crema px-3 py-2">
                  <span className="font-medium">Total de lista</span>
                  <span className="text-3xl font-bold tabular-nums" data-testid="total">{moneda(total)}</span>
                </div>
                {sinPrecio > 0 && <p className="text-sm text-red-700">Falta el precio de {sinPrecio === 1 ? "un artículo" : `${sinPrecio} artículos`}.</p>}

                <fieldset>
                  <legend className="mb-1.5 text-sm font-medium">Forma de pago</legend>
                  <div className="grid grid-cols-2 gap-2" role="radiogroup">
                    {(formas ?? []).map((f) => {
                      const monto = conRecargo(total, f.recargo);
                      return (
                        <button key={f.id} type="button" role="radio" aria-checked={forma === f.id} onClick={() => setForma(f.id)}
                          className={`rounded-xl border-2 px-2.5 py-2 text-left ${forma === f.id ? "border-coral bg-coral/10" : "border-borde bg-white"}`}>
                          <span className="block text-sm font-medium leading-tight">{f.nombre}</span>
                          <span className="block text-lg font-bold tabular-nums">{moneda(monto)}</span>
                          <span className="block text-xs text-suave">
                            {f.recargo ? `+${f.recargo}%` : "Precio de lista"}{f.cuotas > 1 ? ` · ${f.cuotas} × ${moneda(valorCuota(monto, f.cuotas))}` : ""}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <button type="button" className="btn-primario w-full py-4 text-lg" disabled={!forma || guardando || sinPrecio > 0} onClick={cobrado}>
                  {guardando ? "Guardando…" : forma ? `Cobrado · ${moneda(conRecargo(total, formas?.find((f) => f.id === forma)?.recargo ?? 0))}` : "Elegí la forma de pago"}
                </button>
                <p className="text-center text-xs text-suave">El cobro se hace en la caja como siempre (redondeo y descuentos, a mano). Esto guarda la venta.</p>
              </>
            )}
          </section>
        )}
      </div>

      <Link href="/panel/ventas" className="btn-claro w-full">Ver ventas de hoy</Link>

      {!cobrando && !!faltan?.length && (
        <details className="tarjeta p-0" data-testid="codigos-faltan">
          <summary className="flex cursor-pointer list-none items-center gap-3 p-4">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">Códigos que no estaban cargados</span>
              <span className="block text-sm text-suave">Se escanearon y no se encontraron. Tocá uno para asignárselo a un artículo o crearlo.</span>
            </span>
            <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-0.5 text-sm font-semibold text-amber-900">{faltan.length}</span>
          </summary>
          <ul className="divide-y divide-borde border-t border-borde">
            {faltan.map((f) => (
              <li key={f.codigo}>
                <button type="button" className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-crema"
                  onClick={() => { setUltimo({ encontrado: false, codigo: f.codigo }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                  <span className="min-w-0 flex-1 font-mono">{f.codigo}</span>
                  <span className="shrink-0 text-xs text-suave">{f.veces > 1 ? `${f.veces} veces` : "1 vez"}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <Escaner abierto={camara} alLeer={(c) => { setCamara(false); leer(c); }} alCerrar={() => setCamara(false)} />
    </div>
  );
}

/** Para los artículos cargados que no tienen código de barras: se buscan por nombre. */
function BuscarPorNombre({ alElegir }: { alElegir: (sku: string) => void }) {
  const supabase = supabaseNavegador();
  const [texto, setTexto] = useState("");
  const [opciones, setOpciones] = useState<{ id: string; sku: string; nombre: string; precio: number | null }[]>([]);
  useEffect(() => {
    const palabras = palabrasBusqueda(texto).filter((p) => p.length > 1);
    if (!palabras.length) { setOpciones([]); return; }
    let vigente = true;
    const t = setTimeout(async () => {
      let q = supabase.from("productos").select("id,sku,nombre,precio").neq("estado", "archivado").order("nombre").limit(8);
      for (const p of palabras) q = q.ilike("busqueda", `%${p}%`);
      const { data } = await q;
      if (vigente) setOpciones(data ?? []);
    }, 250);
    return () => { vigente = false; clearTimeout(t); };
  }, [texto, supabase]);
  return (
    <div>
      <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="…o buscá por nombre (si no tiene código)" aria-label="Buscar por nombre" className="campo" />
      {opciones.length > 0 && (
        <ul className="mt-1 divide-y divide-borde overflow-hidden rounded-xl border border-borde bg-white" data-testid="por-nombre">
          {opciones.map((o) => (
            <li key={o.id}>
              <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-crema"
                onClick={() => { alElegir(o.sku); setTexto(""); setOpciones([]); }}>
                <span className="min-w-0 flex-1 leading-tight">{o.nombre} <span className="text-suave">· {o.sku}</span></span>
                <span className="shrink-0 font-semibold tabular-nums">{o.precio === null ? "Sin precio" : moneda(o.precio)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {texto.trim().length > 2 && opciones.length === 0 && <p className="mt-1 text-xs text-suave">No hay artículos con ese nombre.</p>}
    </div>
  );
}

/** El artículo escaneado, con el precio en grande y lo que sale con tarjeta. */
function FichaPrecio({ p, formas, alCobrar }: { p: Encontrado; formas: FormaPago[]; alCobrar: () => void }) {
  const conRecargos = formas.filter((f) => f.recargo !== 0);
  return (
    <article className="tarjeta overflow-hidden" data-testid="ficha-precio">
      <div className="flex gap-3 p-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={urlFoto(p.ruta_thumb)} alt="" className="size-24 shrink-0 rounded-xl bg-crema object-contain sm:size-32" />
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold leading-tight">{p.nombre}</p>
          <p className="text-sm text-suave">{p.marca ? `${p.marca} · ` : ""}{p.sku}</p>
          <p className="mt-1 flex flex-wrap gap-1 text-xs">
            {p.disponibilidad === "agotado" && <span className="rounded-full bg-red-100 px-2 py-0.5 text-red-800">Figura agotado</span>}
            {p.disponibilidad === "pocas" && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">Quedan pocas</span>}
            {p.estado !== "publicado" && <span className="rounded-full bg-crema px-2 py-0.5">No está en la web</span>}
          </p>
        </div>
      </div>
      <div className="border-t border-borde bg-crema/60 px-3 py-3">
        {p.precio === null ? (
          <p className="text-lg font-semibold text-red-700">Sin precio cargado</p>
        ) : (
          <>
            <p className="text-sm text-suave">Precio de lista (efectivo, transferencia, débito)</p>
            <p className="flex items-baseline gap-3">
              <span className="text-5xl font-bold tabular-nums" data-testid="precio">{moneda(p.precio)}</span>
              {p.en_oferta && p.precio_anterior && <span className="text-lg text-suave line-through">{moneda(p.precio_anterior)}</span>}
            </p>
            {conRecargos.length > 0 && (
              <ul className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2" data-testid="cuotas">
                {conRecargos.map((f) => {
                  const m = conRecargo(p.precio!, f.recargo);
                  return (
                    <li key={f.id} className="flex justify-between gap-2">
                      <span className="text-suave">{f.nombre}</span>
                      <span className="font-semibold tabular-nums">{f.cuotas > 1 ? `${f.cuotas} × ${moneda(valorCuota(m, f.cuotas))}` : moneda(m)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 p-3">
        <Link href={`/panel/articulos/${p.id}`} className="btn-claro">Ver / editar</Link>
        <button type="button" className="btn-primario" onClick={alCobrar}>Cobrar este</button>
      </div>
    </article>
  );
}

/** Mientras se cobra: el último escaneado en un renglón, para que la cuenta quede a la vista. */
function UltimoSumado({ p }: { p: Encontrado }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-2.5" data-testid="ficha-precio" role="status">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={urlFoto(p.ruta_thumb)} alt="" className="size-12 shrink-0 rounded-lg bg-white object-contain" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{p.nombre}</p>
        <p className="text-xs font-medium text-emerald-800">✔ Sumado a la cuenta</p>
      </div>
      <span className="shrink-0 text-xl font-bold tabular-nums">{p.precio === null ? "Sin precio" : moneda(p.precio)}</span>
    </div>
  );
}

function Renglon({ i }: { i: ItemCuenta }) {
  const [precio, setPrecio] = useState("");
  return (
    <li className="flex items-center gap-2 py-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {i.foto !== null || i.producto_id ? <img src={urlFoto(i.foto)} alt="" className="size-11 shrink-0 rounded-lg bg-crema object-contain" /> : <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-crema text-xs text-suave">Varios</span>}
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-sm leading-tight">{i.nombre}</p>
        {i.precio === null ? (
          <form className="mt-1 flex gap-1" onSubmit={(e) => { e.preventDefault(); const n = Number(precio.replace(/\./g, "").replace(",", ".")); if (n > 0) cuenta.precio(i.clave, n); }}>
            <input inputMode="decimal" placeholder="Precio $" aria-label={`Precio de ${i.nombre}`} value={precio} onChange={(e) => setPrecio(e.target.value)} className="campo w-28 py-1 text-sm" />
            <button className="btn-claro px-2 py-1 text-xs">OK</button>
          </form>
        ) : (
          <p className="text-xs text-suave tabular-nums">{moneda(i.precio)} c/u</p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button type="button" aria-label={`Uno menos de ${i.nombre}`} className="grid size-8 place-items-center rounded-full border border-borde text-lg" onClick={() => cuenta.cantidad(i.clave, i.cantidad - 1)}>−</button>
        <span className="w-6 text-center font-semibold tabular-nums" aria-label="Cantidad">{i.cantidad}</span>
        <button type="button" aria-label={`Uno más de ${i.nombre}`} className="grid size-8 place-items-center rounded-full border border-borde text-lg" onClick={() => cuenta.cantidad(i.clave, i.cantidad + 1)}>+</button>
      </div>
      <span className="w-20 shrink-0 text-right text-sm font-semibold tabular-nums">{i.precio === null ? "—" : moneda(i.precio * i.cantidad)}</span>
      <button type="button" aria-label={`Quitar ${i.nombre}`} className="shrink-0 p-1 text-suave hover:text-red-700" onClick={() => cuenta.quitar(i.clave)}>
        <IconoCerrar className="size-4" />
      </button>
    </li>
  );
}

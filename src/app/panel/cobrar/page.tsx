"use client";
import Link from "next/link";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { Escaner } from "@/componentes/panel/Escaner";
import { NoEncontrado } from "@/componentes/panel/Escanear";
import { BuscarPorNombre, type Encontrado } from "@/componentes/panel/FichaPrecio";
import { mensajeError } from "@/lib/errores";
import { esCodigoDeBarras, moneda, urlFoto } from "@/lib/formato";
import { conRecargo, cuenta, pitido, subtotal, useCuenta, useLectorTeclado, valorCuota, type FormaPago, type ItemCuenta } from "@/lib/mostrador";
import { IconoCamara, IconoCerrar } from "@/componentes/ui/Iconos";
import type { ConsultaMostrador } from "@/lib/supabase/database.types";

/**
 * Cobrar: todo lo que se escanea se suma a la cuenta. Con lector USB/inalámbrico (escribe como
 * un teclado), con la cámara, tipeando el código o buscando por nombre.
 * Para ver un precio sin cobrar está «Consultar precio».
 */
export default function PaginaCobrar() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const items = useCuenta();
  const [codigo, setCodigo] = useState("");
  const [ultimo, setUltimo] = useState<ConsultaMostrador | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [camara, setCamara] = useState(false);
  const [forma, setForma] = useState<number | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [varios, setVarios] = useState<{ monto: string; texto: string } | null>(null);

  const { datos: formas } = useCargar(async () => {
    const { data } = await supabase.from("formas_pago").select("*").eq("activa", true).order("orden");
    return (data ?? []) as FormaPago[];
  });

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
    if (data.encontrado) sumar(data);
  }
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
  const unidades = items.reduce((s, i) => s + i.cantidad, 0);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Cobrar</h1>
        <span data-testid="modo" className={`rounded-full px-3 py-1 text-sm font-semibold ${items.length ? "bg-coral text-white" : "bg-crema text-suave"}`}>
          {items.length ? `${unidades} ${unidades === 1 ? "artículo" : "artículos"}` : "Cuenta vacía"}
        </span>
      </div>

      <div className="tarjeta space-y-2 p-3">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); leer(codigo); }}>
          <input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Escaneá o escribí el código" aria-label="Código"
            inputMode="numeric" className="campo min-w-0 flex-1 text-lg" enterKeyHint="go" />
          <button className="btn-claro px-4" disabled={buscando}>{buscando ? "…" : "Sumar"}</button>
        </form>
        <button type="button" onClick={() => setCamara(true)} className="btn-primario w-full py-3">
          <IconoCamara className="size-5" /> Escanear con la cámara
        </button>
        <BuscarPorNombre alElegir={(sku) => leer(sku)} />
        <p className="text-center text-xs text-suave">Con lector de códigos: escaneá directo, sin tocar nada (con esta pantalla abierta).</p>
      </div>

      {ultimo?.encontrado ? (
        <UltimoSumado p={ultimo} />
      ) : ultimo && !ultimo.encontrado ? (
        <NoEncontrado
          codigo={ultimo.codigo}
          alAsignar={async (id) => {
            const { error } = await supabase.from("codigos").insert({ codigo: ultimo.codigo, producto_id: id, tipo: esCodigoDeBarras(ultimo.codigo) ? "barras" : "legado" });
            if (error) return avisar(mensajeError(error), "error");
            avisar("Código asignado ✔ La próxima vez lo encuentra directo.");
            leer(ultimo.codigo);
          }}
        />
      ) : null}

      <section className={`tarjeta space-y-3 p-3 ${items.length ? "border-2 border-coral" : ""}`} aria-label="Cuenta" data-testid="cuenta">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Cuenta</h2>
          {items.length > 0 && (
            <button type="button" className="text-sm text-suave underline underline-offset-2" onClick={() => { if (confirm("¿Vaciar la cuenta?")) { cuenta.vaciar(); setForma(null); setUltimo(null); } }}>
              Vaciar
            </button>
          )}
        </div>
        {items.length === 0 && !varios && (
          <p className="py-4 text-center text-suave">Escaneá el primer artículo para empezar.</p>
        )}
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
          <button type="button" className="btn-claro w-full text-sm" onClick={() => setVarios({ monto: "", texto: "" })}>+ Varios (sin código, con el precio a mano)</button>
        )}

        {items.length > 0 && (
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

      <div className="grid grid-cols-2 gap-2">
        <Link href="/panel/consultar" className="btn-claro">Consultar precio</Link>
        <Link href="/panel/ventas" className="btn-claro">Ventas de hoy</Link>
      </div>

      <Escaner abierto={camara} alLeer={(c) => { setCamara(false); leer(c); }} alCerrar={() => setCamara(false)} />
    </div>
  );
}

/** El último escaneado, en un renglón, para que la cuenta quede a la vista. */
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

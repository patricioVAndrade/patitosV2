"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { AvisoGuardado } from "@/componentes/panel/AvisoGuardado";
import { Escaner } from "@/componentes/panel/Escaner";
import { NoEncontrado } from "@/componentes/panel/Escanear";
import { FacturaUltimaVenta, useArca } from "@/componentes/panel/FacturaVenta";
import { ElegirPersona } from "@/componentes/panel/PersonasFiado";
import { BuscarPorNombre, type Encontrado } from "@/componentes/panel/FichaPrecio";
import { mensajeError } from "@/lib/errores";
import { esCodigoDeBarras, moneda, urlFoto } from "@/lib/formato";
import { guardadosEnCuenta } from "@/lib/mostrador";
import { conRecargo, cuenta, pitido, subtotal, useCuenta, useLectorTeclado, valorCuota, type FormaPago, type ItemCuenta } from "@/lib/mostrador";
import { IconoCerrar, IconoEscanear } from "@/componentes/ui/Iconos";
import { codigoGift, fechaVence, giftLinda } from "@/lib/giftcards/codigo";
import type { ConsultaMostrador, GiftValida } from "@/lib/supabase/database.types";

/** La forma de pago (su id) o «fiado»; con una gift card, es cómo se paga lo que falta. */
type Pago = number | "fiado";
type Persona = { id: number; nombre: string };

/** ¿Pantalla ancha (tablet o PC)? Ahí la forma de pago queda siempre a la vista, al costado. */
function useAncho() {
  const [ancho, setAncho] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 768px)");
    const cambiar = () => setAncho(m.matches);
    cambiar();
    m.addEventListener("change", cambiar);
    return () => m.removeEventListener("change", cambiar);
  }, []);
  return ancho;
}

/**
 * Cobrar: todo lo que se escanea se suma a la cuenta, sin tocar nada (lector USB/inalámbrico),
 * con la cámara, tipeando el código o buscando por nombre.
 * Celular: la cuenta y abajo el total con «Cobrar», que abre las formas de pago.
 * Tablet/PC: la cuenta a la izquierda y el total con las formas de pago a la derecha.
 * Gift card: se escanea (o se escribe el código) y descuenta; lo que falta se paga con otra forma o queda fiado,
 * y si sobra se devuelve. Fiado: se elige a quién se le anota.
 * Teclado (PC): 1…9 elige la forma de pago, Enter guarda, + y − cambian el último artículo.
 */
export default function PaginaCobrar() {
  const supabase = supabaseNavegador();
  const { avisar, confirmar } = usePanel();
  const items = useCuenta();
  const ancho = useAncho();
  const [codigo, setCodigo] = useState("");
  const [ultimo, setUltimo] = useState<ConsultaMostrador | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [camara, setCamara] = useState(false);
  const [forma, setForma] = useState<Pago | null>(null);
  const [persona, setPersona] = useState<Persona | null>(null);
  const [gift, setGift] = useState<GiftValida | null>(null);
  const [devolver, setDevolver] = useState(true);
  const [hoja, setHoja] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [vendida, setVendida] = useState<{ id: number; total: number } | null>(null); // la última, por si pide factura
  const arca = useArca();
  const [varios, setVarios] = useState<{ monto: string; texto: string } | null>(null);
  const [porNombre, setPorNombre] = useState(false);

  const { datos: formas } = useCargar(async () => {
    const { data } = await supabase.from("formas_pago").select("*").eq("activa", true).order("orden");
    return (data ?? []) as FormaPago[];
  });

  async function leer(crudo: string) {
    const c = crudo.trim();
    if (!c || buscando) return;
    setBuscando(true);
    setCodigo("");
    if (codigoGift(c)) { await ponerGift(c); setBuscando(false); return; }
    const { data, error } = await supabase.rpc("consulta_mostrador", { p_codigo: c });
    setBuscando(false);
    if (error) { pitido(false); return avisar(mensajeError(error), "error"); }
    if (!data) return;
    pitido(data.encontrado);
    setUltimo(data);
    if (data.encontrado) sumar(data);
  }
  useLectorTeclado(leer);

  /** Se fija que la gift card valga y la pone en el pago. Recién se gasta al guardar la venta. */
  async function ponerGift(c: string): Promise<boolean> {
    const { data, error } = await supabase.rpc("consultar_gift_card", { p_codigo: c });
    pitido(!error);
    if (error) { avisar(mensajeError(error), "error"); return false; }
    setGift(data);
    setDevolver(true);
    if (!ancho && items.length) setHoja(true); // en el celular, el pago está en la hoja de abajo
    avisar(`Gift card de ${moneda(data.monto)} ✔`);
    return true;
  }

  function sumar(p: Encontrado) {
    cuenta.sumar({ clave: p.id, producto_id: p.id, sku: p.sku, nombre: p.nombre, precio: p.precio, foto: p.ruta_thumb });
  }

  const total = subtotal(items);
  const sinPrecio = items.filter((i) => i.precio === null).length;
  const unidades = items.reduce((s, i) => s + i.cantidad, 0);
  const elegida = formas?.find((f) => f.id === forma) ?? null;
  const cubre = gift ? Math.min(gift.monto, total) : 0;       // lo que paga la gift card
  const falta = Math.round((total - cubre) * 100) / 100;      // lo que se paga con otra cosa
  const pagoListo = (!!gift && falta <= 0) || (forma === "fiado" ? !!persona && falta > 0 : !!elegida);
  const puedeGuardar = pagoListo && items.length > 0 && sinPrecio === 0 && !guardando;

  function limpiarPago() { setForma(null); setPersona(null); setGift(null); }

  async function cobrado() {
    if (!puedeGuardar) return;
    setGuardando(true);
    const soloGift = !!gift && falta <= 0;
    const { data, error } = await supabase.rpc("cobrar", {
      p: {
        forma_pago: soloGift ? null : elegida?.id ?? null,
        persona: !soloGift && forma === "fiado" ? persona!.id : null,
        gift_card: gift?.codigo ?? null, devolver,
        items: items.map((i) => ({ producto_id: i.producto_id, nombre: i.nombre, precio: i.precio, cantidad: i.cantidad })),
      },
    });
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    const como = [gift && "Gift card", !soloGift && (forma === "fiado" ? `Fiado a ${persona!.nombre}` : elegida!.nombre)].filter(Boolean).join(" + ");
    cuenta.vaciar();
    limpiarPago();
    setHoja(false);
    await cerrarGuardados(!soloGift && forma === "fiado");
    setUltimo(null);
    setVendida({ id: data.id, total: data.total });
    avisar(`Venta guardada ✔ ${moneda(data.total)} · ${como}${data.vuelto > 0 ? ` · devolver ${moneda(data.vuelto)}` : ""}`);
  }

  /** Lo que venía de «Guardados» queda cobrado (y entregado, si se lo lleva), siempre que se haya cobrado entero. */
  async function cerrarGuardados(fiado: boolean) {
    for (const g of guardadosEnCuenta(items)) {
      if (!g.completo) { avisar(`El guardado de ${g.nombre} sigue abierto: no se cobró todo.`, "info"); continue; }
      const { error } = await supabase.rpc("cambiar_guardado", { p_id: g.id, p_accion: g.entregar ? "entregado" : "pagado", p_pagado: true, p_fiado: fiado });
      if (error) avisar(`La venta se guardó, pero el guardado de ${g.nombre} no se actualizó. Marcalo en «Guardados».`, "error");
    }
  }

  // Atajos de teclado (PC). Un número solo elige la forma de pago; si siguen llegando teclas
  // enseguida es el lector escribiendo un código, y no se toca nada.
  const estado = useRef({ formas, items, cobrado, puedeGuardar });
  estado.current = { formas, items, cobrado, puedeGuardar };
  useEffect(() => {
    let pendiente: ReturnType<typeof setTimeout> | undefined;
    let anterior = 0;
    const alTeclear = (e: KeyboardEvent) => {
      clearTimeout(pendiente);
      const ahora = performance.now();
      const enRafaga = ahora - anterior < 50; // el lector teclea varias por milisegundo
      anterior = ahora;
      if (enRafaga) return;
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      if (document.querySelector('[role="alertdialog"]')) return; // hay una pregunta abierta: Enter es para esa ventana
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      const { formas, items, cobrado, puedeGuardar } = estado.current;
      if (/^[1-9]$/.test(e.key)) {
        const f = formas?.[Number(e.key) - 1];
        if (f && items.length) pendiente = setTimeout(() => setForma(f.id), 150);
      } else if (e.key === "Enter" && puedeGuardar) {
        e.preventDefault();
        cobrado();
      } else if ((e.key === "+" || e.key === "-") && items.length) {
        const u = items[items.length - 1]!;
        e.preventDefault();
        cuenta.cantidad(u.clave, u.cantidad + (e.key === "+" ? 1 : -1));
      } else if (e.key === "Escape") {
        setHoja(false);
      }
    };
    window.addEventListener("keydown", alTeclear);
    return () => { clearTimeout(pendiente); window.removeEventListener("keydown", alTeclear); };
  }, []);

  const pago = (
    <PanelPago formas={formas ?? []} total={total} falta={falta} forma={forma} elegir={setForma} atajos={ancho}
      sinPrecio={sinPrecio} guardando={guardando} puedeGuardar={puedeGuardar} guardar={cobrado} vacia={!items.length}
      persona={persona} elegirPersona={setPersona} gift={gift} ponerGift={ponerGift} quitarGift={() => setGift(null)} devolver={devolver} cambiarDevolver={setDevolver} />
  );

  return (
    <div className="mx-auto max-w-6xl pb-28 md:pb-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Cobrar</h1>
        <span className="flex items-center gap-1.5">
          {gift && !ancho && <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-semibold text-emerald-900">Gift card {moneda(gift.monto)}</span>}
          <span data-testid="modo" className={`rounded-full px-3 py-1 text-sm font-semibold ${items.length ? "bg-coral text-white" : "bg-crema text-suave"}`}>
            {items.length ? `${unidades} ${unidades === 1 ? "artículo" : "artículos"}` : "Cuenta vacía"}
          </span>
        </span>
      </div>

      <div className="md:grid md:grid-cols-[minmax(0,1fr)_340px] md:items-start md:gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-3">
          <div className="tarjeta space-y-2 p-3">
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); leer(codigo); }}>
              <input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Escaneá o escribí el código" aria-label="Código"
                data-lector="propio" inputMode="numeric" className="campo min-w-0 flex-1 text-lg" enterKeyHint="go" />
              <button type="button" onClick={() => setCamara(true)} className="btn-primario px-3" aria-label="Escanear con la cámara">
                <IconoEscanear className="size-6" />
              </button>
            </form>
            <div className="flex items-center justify-between gap-2 text-xs text-suave">
              <span>{ancho ? "Con el lector: escaneá directo, sin hacer clic." : "Con el lector: escaneá directo."}</span>
              <button type="button" className="shrink-0 underline underline-offset-2" onClick={() => setPorNombre((v) => !v)} aria-expanded={porNombre}>
                {porNombre ? "Cerrar búsqueda" : "Buscar por nombre"}
              </button>
            </div>
            {porNombre && <BuscarPorNombre alElegir={(sku) => leer(sku)} />}
          </div>

          {vendida && items.length === 0 && arca && (
            <section className="tarjeta p-3" aria-label="Última venta">
              <p className="text-sm">Última venta: <strong>{moneda(vendida.total)}</strong>. ¿Pidió factura?</p>
              <FacturaUltimaVenta key={vendida.id} venta={vendida} arca={arca} />
            </section>
          )}

          {ultimo?.encontrado ? (
            <>
              <UltimoSumado p={ultimo} />
              <AvisoGuardado producto={ultimo.id} />
            </>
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

          <section className="tarjeta p-3" aria-label="Cuenta" data-testid="cuenta">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">Cuenta</h2>
              <div className="flex items-center gap-3 text-sm">
                {!varios && <button type="button" className="text-coral underline-offset-2 hover:underline" onClick={() => setVarios({ monto: "", texto: "" })}>+ Varios (sin código)</button>}
                {items.length > 0 && (
                  <button type="button" className="text-suave underline underline-offset-2" onClick={async () => { if (await confirmar("¿Vaciar la cuenta?")) { cuenta.vaciar(); limpiarPago(); setUltimo(null); } }}>
                    Vaciar
                  </button>
                )}
              </div>
            </div>

            {varios && (
              <form className="mt-2 space-y-2 rounded-xl bg-crema p-2" onSubmit={(e) => {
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
            )}

            {items.length === 0 && !varios ? (
              <p className="py-6 text-center text-suave">Escaneá el primer artículo para empezar.</p>
            ) : (
              <ul className="mt-1 divide-y divide-borde">
                {items.map((i) => <Renglon key={i.clave} i={i} />)}
              </ul>
            )}
            {sinPrecio > 0 && <p className="mt-2 text-sm text-red-700">Falta el precio de {sinPrecio === 1 ? "un artículo" : `${sinPrecio} artículos`}.</p>}
            {guardadosEnCuenta(items).map((g) => (
              <p key={g.id} className="mt-2 rounded-xl bg-crema px-3 py-2 text-sm" data-testid="guardado-en-cuenta">
                {!g.completo ? `Falta parte de lo guardado para ${g.nombre}: va a seguir abierto.` : g.entregar ? `Al cobrar, lo guardado para ${g.nombre} queda entregado.` : `Al cobrar, lo guardado para ${g.nombre} queda cobrado y lo retira después.`}
              </p>
            ))}
            {items.length > 0 && !items.some((i) => i.guardado) && <Link href="/panel/guardados?nuevo=cuenta" className="btn-claro mt-2 w-full">Guardar para un cliente</Link>}
          </section>

          <div className="grid grid-cols-2 gap-2">
            <Link href="/panel/consultar" className="btn-claro">Consultar precio</Link>
            <Link href="/panel/ventas" className="btn-claro">Ventas</Link>
            <Link href="/panel/fiados" className="btn-claro">Fiados</Link>
            <Link href="/panel/mercado-pago" className="btn-claro">Mercado Pago</Link>
          </div>
        </div>

        {/* Tablet / PC: total y forma de pago siempre a la vista */}
        {ancho && <aside className="sticky top-4">{pago}</aside>}
      </div>

      {/* Celular: total abajo y «Cobrar» abre las formas de pago */}
      {!ancho && items.length > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 border-t border-borde bg-white px-4 py-2.5 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
          <div className="mx-auto flex max-w-3xl items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-suave">Total de lista · {unidades} {unidades === 1 ? "artículo" : "artículos"}</p>
              <p className="text-2xl font-bold tabular-nums" data-testid="total">{moneda(total)}</p>
            </div>
            <button type="button" className="btn-primario px-6 py-3 text-lg" onClick={() => setHoja(true)}>Cobrar</button>
          </div>
        </div>
      )}
      {!ancho && hoja && items.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={() => setHoja(false)}>
          <div role="dialog" aria-label="Forma de pago" className="max-h-[90vh] w-full overflow-y-auto rounded-t-3xl bg-crema p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-semibold">¿Cómo paga?</h2>
              <button type="button" aria-label="Volver a la cuenta" className="p-1 text-suave" onClick={() => setHoja(false)}><IconoCerrar className="size-5" /></button>
            </div>
            {pago}
          </div>
        </div>
      )}

      <Escaner abierto={camara} alLeer={(c) => { setCamara(false); leer(c); }} alCerrar={() => setCamara(false)} />
    </div>
  );
}

/** Total y formas de pago con lo que sale cada una; la gift card descuenta y lo que falta se paga con el resto. */
function PanelPago({ formas, total, falta, forma, elegir, atajos, sinPrecio, guardando, puedeGuardar, guardar, vacia, persona, elegirPersona, gift, ponerGift, quitarGift, devolver, cambiarDevolver }: {
  formas: FormaPago[]; total: number; falta: number; forma: Pago | null; elegir: (id: Pago) => void; atajos: boolean;
  sinPrecio: number; guardando: boolean; puedeGuardar: boolean; guardar: () => void; vacia: boolean;
  persona: Persona | null; elegirPersona: (p: Persona | null) => void;
  gift: GiftValida | null; ponerGift: (codigo: string) => Promise<boolean>; quitarGift: () => void; devolver: boolean; cambiarDevolver: (si: boolean) => void;
}) {
  const elegida = formas.find((f) => f.id === forma);
  const cubierta = !!gift && !vacia && falta <= 0;
  const sobra = gift ? Math.round((gift.monto - (total - falta)) * 100) / 100 : 0;
  const listo = cubierta ? "Guardar venta con gift card"
    : forma === "fiado" ? (persona ? `Anotar fiado · ${moneda(falta)}` : "Elegí a quién se le anota")
    : elegida ? `Cobrado · ${moneda(conRecargo(falta, elegida.recargo))}` : "Elegí la forma de pago";
  return (
    <div className={`space-y-3 ${atajos ? "tarjeta p-4" : ""} ${atajos && !vacia ? "border-2 border-coral" : ""}`} data-testid="panel-pago">
      <div>
        <p className="text-sm text-suave">Total de lista</p>
        <p className="text-4xl font-bold tabular-nums" data-testid={atajos ? "total" : undefined}>{moneda(total)}</p>
      </div>
      {gift && (
        <div className="space-y-1.5 rounded-xl border-2 border-emerald-300 bg-emerald-50 p-3 text-sm" data-testid="gift-puesta">
          <div className="flex items-start justify-between gap-2">
            <p><strong className="text-base">Gift card {moneda(gift.monto)}</strong><span className="block text-xs text-suave">{giftLinda(gift.codigo)}{gift.para ? ` · para ${gift.para}` : ""} · hasta el {fechaVence(gift.vence)}</span></p>
            <button type="button" className="shrink-0 underline underline-offset-2" onClick={quitarGift}>Quitar</button>
          </div>
          {!vacia && (falta > 0
            ? <p className="flex justify-between text-base font-semibold"><span>Falta pagar</span><span className="tabular-nums" data-testid="falta">{moneda(falta)}</span></p>
            : sobra > 0 && (
              <>
                <p className="flex justify-between text-base font-semibold"><span>{devolver ? "Devolver" : "Sobra"}</span><span className="tabular-nums" data-testid="sobra">{moneda(sobra)}</span></p>
                <label className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-coral" checked={devolver} onChange={(e) => cambiarDevolver(e.target.checked)} /> Se le devuelve lo que sobra</label>
              </>
            ))}
        </div>
      )}
      {!cubierta && (
        <div className="space-y-1.5" role="radiogroup" aria-label="Forma de pago">
          {formas.map((f, k) => {
            const monto = conRecargo(falta, f.recargo);
            const activa = forma === f.id;
            return (
              <button key={f.id} type="button" role="radio" aria-checked={activa} onClick={() => elegir(f.id)} disabled={vacia}
                className={`flex w-full items-center gap-2.5 rounded-xl border-2 px-3 py-2 text-left disabled:opacity-50 ${activa ? "border-coral bg-coral/10" : "border-borde bg-white"}`}>
                {atajos && k < 9 && <kbd className={`grid size-6 shrink-0 place-items-center rounded-md border text-xs font-semibold ${activa ? "border-coral bg-coral text-white" : "border-borde bg-crema text-suave"}`}>{k + 1}</kbd>}
                <span className="min-w-0 flex-1">
                  <span className="block font-medium leading-tight">{f.nombre}</span>
                  {(f.recargo > 0 || f.cuotas > 1) && (
                    <span className="block text-xs text-suave">{f.recargo ? `+${f.recargo}%` : ""}{f.cuotas > 1 ? `${f.recargo ? " · " : ""}${f.cuotas} cuotas de ${moneda(valorCuota(monto, f.cuotas))}` : ""}</span>
                  )}
                </span>
                <span className="shrink-0 text-lg font-bold tabular-nums">{moneda(monto)}</span>
              </button>
            );
          })}
          <button type="button" role="radio" aria-checked={forma === "fiado"} onClick={() => elegir("fiado")} disabled={vacia}
            className={`flex w-full items-center gap-2.5 rounded-xl border-2 px-3 py-2 text-left disabled:opacity-50 ${forma === "fiado" ? "border-coral bg-coral/10" : "border-borde bg-white"}`}>
            <span className="min-w-0 flex-1"><span className="block font-medium leading-tight">Fiado</span><span className="block text-xs text-suave">Queda anotado en su cuenta</span></span>
            <span className="shrink-0 text-lg font-bold tabular-nums">{moneda(falta)}</span>
          </button>
          {forma === "fiado" && !vacia && <ElegirPersona elegida={persona} elegir={elegirPersona} />}
        </div>
      )}
      {!gift && !vacia && <PonerGift poner={ponerGift} />}
      <button type="button" className="btn-primario w-full py-4 text-lg" disabled={!puedeGuardar} onClick={guardar}>
        {guardando ? "Guardando…" : vacia ? "Escaneá algo para cobrar" : sinPrecio ? "Falta algún precio" : listo}
      </button>
      <p className="text-center text-xs text-suave">
        {atajos ? "Teclado: 1, 2, 3… elige · Enter guarda · + / − cambia el último. " : ""}
        Redondeo y descuentos, a mano en la caja como siempre.
      </p>
    </div>
  );
}

/** «Tiene gift card»: se escanea directo o se escribe el código acá. */
function PonerGift({ poner }: { poner: (codigo: string) => Promise<boolean> }) {
  const [abierto, setAbierto] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [camara, setCamara] = useState(false);
  if (!abierto) return <button type="button" className="btn-claro w-full" onClick={() => setAbierto(true)}>Tiene gift card</button>;
  return (
    <form className="space-y-2 rounded-xl border border-borde bg-white p-3" onSubmit={(e) => { e.preventDefault(); if (codigo.trim()) poner(codigo.trim()); }}>
      <label className="block"><span className="etiqueta-campo">Escaneá la gift card o escribí el código</span>
        <input data-lector="propio" className="campo uppercase placeholder:normal-case" autoFocus autoComplete="off" autoCapitalize="characters" placeholder="GC-XXXX-XXXX" value={codigo} onChange={(e) => setCodigo(e.target.value)} /></label>
      <div className="flex gap-2">
        <button type="button" className="btn-claro flex-1" onClick={() => setAbierto(false)}>Cancelar</button>
        <button type="button" className="btn-claro px-3" aria-label="Escanear la gift card con la cámara" onClick={() => setCamara(true)}><IconoEscanear className="size-6" /></button>
        <button className="btn-primario flex-1">Usar</button>
      </div>
      <Escaner abierto={camara} alLeer={(c) => { setCamara(false); poner(c); }} alCerrar={() => setCamara(false)} />
    </form>
  );
}

/** El último escaneado, en un renglón, para que la cuenta quede a la vista. */
function UltimoSumado({ p }: { p: Encontrado }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-2" data-testid="ficha-precio" role="status">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={urlFoto(p.ruta_thumb)} alt="" className="size-10 shrink-0 rounded-lg bg-white object-contain" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{p.nombre}</p>
        <p className="text-xs font-medium text-emerald-800">✔ Sumado</p>
      </div>
      <span className="shrink-0 text-lg font-bold tabular-nums">{p.precio === null ? "Sin precio" : moneda(p.precio)}</span>
    </div>
  );
}

function Renglon({ i }: { i: ItemCuenta }) {
  const [precio, setPrecio] = useState("");
  return (
    <li className="flex items-center gap-2.5 py-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {i.foto !== null || i.producto_id ? <img src={urlFoto(i.foto)} alt="" className="hidden size-11 shrink-0 rounded-lg bg-crema object-contain sm:block" /> : <span className="hidden size-11 shrink-0 place-items-center rounded-lg bg-crema text-xs text-suave sm:grid">Varios</span>}
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <p className="line-clamp-2 min-w-0 flex-1 text-sm leading-tight">{i.nombre}</p>
          <button type="button" aria-label={`Quitar ${i.nombre}`} className="-mr-1 -mt-0.5 shrink-0 p-1 text-suave hover:text-red-700" onClick={() => cuenta.quitar(i.clave)}>
            <IconoCerrar className="size-4" />
          </button>
        </div>
        <div className="mt-1 flex items-center gap-2">
          {i.precio === null ? (
            <form className="flex min-w-0 flex-1 gap-1" onSubmit={(e) => { e.preventDefault(); const n = Number(precio.replace(/\./g, "").replace(",", ".")); if (n > 0) cuenta.precio(i.clave, n); }}>
              <input inputMode="decimal" placeholder="Precio $" aria-label={`Precio de ${i.nombre}`} value={precio} onChange={(e) => setPrecio(e.target.value)} className="campo w-24 py-1 text-sm" />
              <button className="btn-claro px-2 py-1 text-xs">OK</button>
            </form>
          ) : (
            <p className="min-w-0 flex-1 text-xs text-suave tabular-nums">{moneda(i.precio)} c/u</p>
          )}
          <div className="flex shrink-0 items-center gap-0.5">
            <button type="button" aria-label={`Uno menos de ${i.nombre}`} className="grid size-7 place-items-center rounded-full border border-borde" onClick={() => cuenta.cantidad(i.clave, i.cantidad - 1)}>−</button>
            <span className="w-6 text-center font-semibold tabular-nums" aria-label="Cantidad">{i.cantidad}</span>
            <button type="button" aria-label={`Uno más de ${i.nombre}`} className="grid size-7 place-items-center rounded-full border border-borde" onClick={() => cuenta.cantidad(i.clave, i.cantidad + 1)}>+</button>
          </div>
          <span className="w-[4.75rem] shrink-0 text-right text-sm font-semibold tabular-nums">{i.precio === null ? "—" : moneda(i.precio * i.cantidad)}</span>
        </div>
      </div>
    </li>
  );
}

"use client";
// La factura C de una venta: hacerla, verla, mandarla y anularla con nota de crédito. La usan Ventas y Cobrar.
import { useCallback, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "./useCargar";
import { usePanel } from "./ContextoPanel";
import { Hoja } from "./Hoja";
import { mensajeError } from "@/lib/errores";
import { moneda } from "@/lib/formato";
import { CONDICIONES, cuitLindo, FACTURA_C, faltaConfigurar, leerDocumento, NOTA_CREDITO_C, nombreComprobante, nombreDoc, numeroComprobante, TOPE_SIN_IDENTIFICAR } from "@/lib/arca/comun";
import type { Comprobante, ConfigArca } from "@/lib/supabase/database.types";

type Venta = { id: number; total: number; anulada?: boolean };

/** La configuración de ARCA, o null si todavía no está completa (y entonces no se ofrece facturar). */
export function useArca(): ConfigArca | null {
  const { datos } = useCargar(async () => {
    const { data } = await supabaseNavegador().from("config").select("valor").eq("clave", "arca").maybeSingle();
    const c = data?.valor as ConfigArca | undefined;
    return c && faltaConfigurar(c).length === 0 ? c : null;
  }, []);
  return datos ?? null;
}

async function pedir(cuerpo: unknown): Promise<Comprobante> {
  const r = await fetch("/panel/ventas/facturar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  const d = (await r.json().catch(() => ({}))) as { comprobante?: Comprobante; error?: string };
  if (!d.comprobante) throw new Error(d.error ?? "No se pudo hacer la factura. Fijate en Ventas antes de repetirla.");
  return d.comprobante;
}

async function archivo(c: Comprobante): Promise<File> {
  const supabase = supabaseNavegador();
  const [{ data: items, error }, { data: venta, error: errorVenta }] = await Promise.all([
    supabase.from("venta_items").select("nombre, sku, precio, cantidad").eq("venta_id", c.venta_id).order("id"),
    supabase.from("ventas").select("forma_pago").eq("id", c.venta_id).single(),
  ]);
  if (error ?? errorVenta) throw error ?? errorVenta;
  let factura: Comprobante | undefined;
  if (c.asociado_id) {
    const { data, error } = await supabase.from("comprobantes").select("*").eq("id", c.asociado_id).single();
    if (error) throw error;
    factura = data;
  }
  const { pdfFactura, nombreArchivo } = await import("@/lib/arca/pdf");
  return new File([await pdfFactura(c, items!, venta!.forma_pago, factura)], nombreArchivo(c), { type: "application/pdf" });
}

export function FacturaVenta({ venta, arca, comprobantes, alCambiar }: {
  venta: Venta; arca: ConfigArca | null; comprobantes: Comprobante[]; alCambiar: () => void;
}) {
  const { avisar, confirmar } = usePanel();
  const [abierta, setAbierta] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const cerrar = useCallback(() => setAbierta(false), []);

  const emitidas = comprobantes.filter((c) => c.estado === "emitida");
  const viva = comprobantes.find((c) => c.tipo === FACTURA_C && c.estado !== "rechazada" && !c.anulada && (!arca || c.ambiente === arca.ambiente));
  const sinTerminar = comprobantes.find((c) => c.estado === "pendiente" && (!arca || c.ambiente === arca.ambiente));
  const ultimo = comprobantes.at(-1);
  if (!arca && comprobantes.length === 0) return null;

  async function hacer(cuerpo: unknown) {
    setOcupado(true);
    try {
      const c = await pedir(cuerpo);
      avisar(`${nombreComprobante(c.tipo)} ${numeroComprobante(c.punto_venta, c.numero!)} lista ✔`);
      setAbierta(false);
      alCambiar();
    } catch (e) {
      avisar(mensajeError(e), "error");
      alCambiar();
    } finally {
      setOcupado(false);
    }
  }
  async function conArchivo(c: Comprobante, compartir: boolean) {
    setOcupado(true);
    try {
      const f = await archivo(c);
      if (compartir && navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: f.name });
      else {
        const url = URL.createObjectURL(f);
        const a = Object.assign(document.createElement("a"), { href: url, download: f.name });
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") avisar(`No se pudo armar el PDF: ${mensajeError(e)}`, "error");
    } finally {
      setOcupado(false);
    }
  }
  async function anular(c: Comprobante) {
    if (!await confirmar(`¿Anular la factura ${numeroComprobante(c.punto_venta, c.numero!)} de ${moneda(c.importe)}?\n\nSe hace una nota de crédito en ARCA por el total. No se puede deshacer, pero después podés hacer otra factura.`)) return;
    await hacer({ nota_de: c.id });
  }

  return (
    <div className="mt-2 space-y-2" data-testid="factura-venta">
      {emitidas.map((c) => (
        <div key={c.id} className="rounded-xl bg-crema p-3 text-sm">
          <p className="font-semibold">
            {nombreComprobante(c.tipo)} {numeroComprobante(c.punto_venta, c.numero!)}
            {c.ambiente === "prueba" && <span className="ml-2 rounded-full bg-amber-200 px-2 py-0.5 text-xs">DE PRUEBA</span>}
            {c.anulada && <span className="ml-2 text-xs font-normal text-suave">anulada con nota de crédito</span>}
          </p>
          <p className="text-suave">{moneda(c.importe)}{c.doc_tipo !== 99 ? ` · ${nombreDoc(c.doc_tipo)} ${cuitLindo(c.doc_nro)}` : ""}{c.nombre ? ` · ${c.nombre}` : ""}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn-claro px-3 py-1.5" disabled={ocupado} onClick={() => conArchivo(c, true)}>Mandar</button>
            <button type="button" className="btn-claro px-3 py-1.5" disabled={ocupado} onClick={() => conArchivo(c, false)}>Descargar PDF</button>
            {c.tipo === FACTURA_C && !c.anulada && c.ambiente === arca?.ambiente && sinTerminar?.asociado_id !== c.id && (
              <button type="button" className="btn-claro px-3 py-1.5 text-red-700" disabled={ocupado} onClick={() => anular(c)}>Anular factura</button>
            )}
          </div>
        </div>
      ))}
      {ultimo?.estado === "rechazada" && <p className="text-sm text-red-700">ARCA rechazó la última: {ultimo.error}</p>}
      {sinTerminar && (
        <div className="rounded-xl bg-amber-50 p-3 text-sm">
          <p className="font-semibold">{sinTerminar.tipo === NOTA_CREDITO_C ? "Nota de crédito" : "Factura"} sin terminar</p>
          {sinTerminar.error && <p className="text-suave">{sinTerminar.error}</p>}
          {arca && (
            <button type="button" className="btn-primario mt-2 w-full" disabled={ocupado}
              onClick={() => (sinTerminar.asociado_id ? hacer({ nota_de: sinTerminar.asociado_id }) : sinTerminar.numero
                ? hacer({ venta_id: venta.id, importe: Number(sinTerminar.importe), documento: sinTerminar.doc_tipo === 99 ? "" : sinTerminar.doc_nro, condicion_iva: sinTerminar.condicion_iva, nombre: sinTerminar.nombre ?? "" })
                : setAbierta(true))}>
              {ocupado ? "Hablando con ARCA…" : "Terminar"}
            </button>
          )}
        </div>
      )}
      {arca && !venta.anulada && !viva && (
        <button type="button" className="btn-claro w-full" onClick={() => setAbierta(true)}>Hacer factura C</button>
      )}
      {abierta && arca && <FormFactura venta={venta} prueba={arca.ambiente === "prueba"} previa={sinTerminar} ocupado={ocupado} alCerrar={cerrar} alHacer={hacer} />}
    </div>
  );
}

/** Para Cobrar: busca sola los comprobantes de la venta recién hecha. */
export function FacturaUltimaVenta({ venta, arca }: { venta: Venta; arca: ConfigArca }) {
  const { datos, recargar } = useCargar(async () => {
    const { data, error } = await supabaseNavegador().from("comprobantes").select("*").eq("venta_id", venta.id).order("id");
    if (error) throw error;
    return data;
  }, [venta.id]);
  return <FacturaVenta venta={venta} arca={arca} comprobantes={datos ?? []} alCambiar={recargar} />;
}

function FormFactura({ venta, prueba, previa, ocupado, alCerrar, alHacer }: {
  venta: Venta; prueba: boolean; previa?: Comprobante; ocupado: boolean; alCerrar: () => void; alHacer: (cuerpo: unknown) => void;
}) {
  const [documento, setDocumento] = useState(previa && previa.doc_tipo !== 99 ? previa.doc_nro : "");
  const [condicion, setCondicion] = useState(previa?.condicion_iva ?? 5);
  const [nombre, setNombre] = useState(previa?.nombre ?? "");
  const [importe, setImporte] = useState(String(Number(previa?.importe ?? venta.total)).replace(".", ","));
  const monto = Number(importe.replace(/\./g, "").replace(",", "."));
  const doc = leerDocumento(documento, condicion);
  const mal = !(monto > 0) ? "Falta el importe"
    : monto > venta.total * 1.1 ? `La venta fue de ${moneda(venta.total)}: revisá el importe`
    : "error" in doc ? doc.error
    : doc.doc_tipo === 99 && monto >= TOPE_SIN_IDENTIFICAR ? "Por este importe ARCA pide el CUIL o DNI" : null;

  return (
    <Hoja titulo="Factura C" alCerrar={alCerrar}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!mal && !ocupado) alHacer({ venta_id: venta.id, importe: monto, documento, condicion_iva: condicion, nombre }); }}>
        {prueba && <p className="rounded-xl bg-amber-100 p-2 text-sm">Está en modo de prueba: no vale como factura.</p>}
        <label className="block"><span className="etiqueta-campo">CUIL, CUIT o DNI</span>
          <input className="campo text-lg" inputMode="numeric" autoComplete="off" autoFocus value={documento} onChange={(e) => setDocumento(e.target.value)} placeholder="20-12345678-6" /></label>
        <label className="block"><span className="etiqueta-campo">El cliente es</span>
          <select className="campo" value={condicion} onChange={(e) => setCondicion(Number(e.target.value))}>
            {CONDICIONES.map((c) => <option key={c.id} value={c.id}>{c.texto}</option>)}
          </select></label>
        <label className="block"><span className="etiqueta-campo">Nombre (opcional)</span>
          <input className="campo" maxLength={100} autoComplete="off" value={nombre} onChange={(e) => setNombre(e.target.value)} /></label>
        <label className="block"><span className="etiqueta-campo">Importe cobrado $</span>
          <input className="campo" inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} />
          <span className="mt-1 block text-xs text-suave">Si en la caja redondeaste o hiciste un descuento, poné lo que se cobró de verdad.</span></label>
        {mal && (documento || !(monto > 0) || condicion !== 5 || monto > venta.total) && <p role="alert" className="text-sm text-red-700">{mal}</p>}
        {!documento && !mal && <p className="text-sm text-suave">Sin documento sale a «Consumidor final».</p>}
        <button className="btn-primario w-full" disabled={!!mal || ocupado}>{ocupado ? "Hablando con ARCA…" : `Hacer factura por ${moneda(monto || 0)}`}</button>
      </form>
    </Hoja>
  );
}

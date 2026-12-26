"use client";
import { useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { mensajeError } from "@/lib/errores";
import { puede } from "@/lib/permisos";
import { ARCA_INICIAL, cuitValido, faltaConfigurar } from "@/lib/arca/comun";
import type { ConfigArca } from "@/lib/supabase/database.types";

function descargar(nombre: string, texto: string) {
  const url = URL.createObjectURL(new Blob([texto], { type: "application/octet-stream" }));
  Object.assign(document.createElement("a"), { href: url, download: nombre }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Facturación ARCA (admin): los datos de quien factura, el pedido de certificado y la prueba de conexión. */
export default function PaginaArca() {
  const supabase = supabaseNavegador();
  const { perfil, avisar, confirmar } = usePanel();
  const [c, setC] = useState<ConfigArca | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState<{ bien: boolean; texto: string } | null>(null);
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabase.from("config").select("valor").eq("clave", "arca").maybeSingle();
    if (error) throw error;
    return { ...ARCA_INICIAL, ...(data?.valor as Partial<ConfigArca> | undefined) };
  }, []);
  useEffect(() => { if (datos) setC(datos); }, [datos]);

  if (!puede.administrarUsuarios(perfil.rol)) return <p className="tarjeta p-6 text-center">Esta pantalla es del administrador.</p>;
  if (error && !datos) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!c || !datos) return <p className="text-suave">Cargando…</p>;

  const cambiar = (x: Partial<ConfigArca>) => { setC({ ...c, ...x }); setResultado(null); };
  const falta = faltaConfigurar(c);
  const cambios = JSON.stringify(c) !== JSON.stringify(datos);

  async function guardar() {
    if (!c || !datos) return;
    if (c.ambiente === "real" && datos.ambiente !== "real"
      && !await confirmar("¿Pasar a facturas reales?\n\nDesde ahora, cada «Hacer factura C» queda informada en ARCA a nombre de este CUIT.")) return;
    setOcupado(true);
    const { error } = await supabase.from("config").upsert({ clave: "arca", valor: c, descripcion: "Facturación ARCA: los datos de quien factura" });
    setOcupado(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar("Datos guardados ✔");
    recargar();
  }
  async function probar() {
    setOcupado(true);
    setResultado(null);
    try {
      const r = await fetch("/panel/arca/probar", { method: "POST" });
      const d = (await r.json()) as { ok?: boolean; ultimo?: number; vence?: string; error?: string };
      setResultado(d.ok
        ? { bien: true, texto: `Anda. La próxima factura C es la n.º ${d.ultimo! + 1}. El certificado vence el ${new Date(d.vence!).toLocaleDateString("es-AR")}.` }
        : { bien: false, texto: d.error ?? "No se pudo probar." });
    } catch (e) { setResultado({ bien: false, texto: mensajeError(e) }); }
    setOcupado(false);
  }
  async function certificado() {
    if (!c) return;
    if (!await confirmar("Se van a descargar dos archivos:\n\n• El pedido (.csr): es el que se sube a ARCA.\n• La clave privada (.key): se carga en Cloudflare y se guarda en un lugar seguro. No la mandes por WhatsApp ni por mail.\n\nHacelo desde la PC.")) return;
    setOcupado(true);
    try {
      const { crearPedido } = await import("@/lib/arca/pedidoCertificado");
      const p = await crearPedido({ cuit: c.cuit, razonSocial: c.razon_social.trim(), alias: "patitos" });
      descargar("patitos-arca.csr", p.pedido);
      await new Promise((ok) => setTimeout(ok, 600)); // dos descargas pegadas: algunos navegadores toman una sola
      descargar("patitos-arca.key", p.clave);
    } catch (e) { avisar(mensajeError(e), "error"); }
    setOcupado(false);
  }

  const texto = (rotulo: string, clave: "razon_social" | "domicilio" | "ingresos_brutos", ayuda?: string) => (
    <label className="block"><span className="etiqueta-campo">{rotulo}</span>
      <input className="campo" maxLength={120} value={c[clave]} onChange={(e) => cambiar({ [clave]: e.target.value })} />
      {ayuda && <span className="mt-1 block text-xs text-suave">{ayuda}</span>}</label>
  );
  return (
    <div className="max-w-xl space-y-4">
      <h1 className="text-xl font-semibold">Facturación ARCA</h1>

      <section className="tarjeta space-y-3 p-4" aria-label="Quién factura">
        <h2 className="font-semibold">1. Quién factura</h2>
        <p className="text-sm text-suave">Salen impresos en cada factura.</p>
        <label className="block"><span className="etiqueta-campo">CUIT</span>
          <input className="campo" inputMode="numeric" value={c.cuit} onChange={(e) => cambiar({ cuit: e.target.value.replace(/\D/g, "").slice(0, 11) })} />
          {c.cuit.length === 11 && !cuitValido(c.cuit) && <span role="alert" className="mt-1 block text-sm text-red-700">Ese CUIT no existe: revisá los números.</span>}</label>
        {texto("Nombre o razón social", "razon_social", "Como figura en ARCA.")}
        {texto("Domicilio comercial", "domicilio")}
        <label className="block"><span className="etiqueta-campo">Condición frente al IVA</span>
          <select className="campo" value={c.condicion} onChange={(e) => cambiar({ condicion: e.target.value })}>
            <option>Responsable Monotributo</option><option>IVA Exento</option>
          </select></label>
        <div className="grid grid-cols-2 gap-2">
          {texto("Ingresos Brutos", "ingresos_brutos", "Número o «Exento».")}
          <label className="block"><span className="etiqueta-campo">Inicio de actividades</span>
            <input type="date" className="campo" value={c.inicio} onChange={(e) => cambiar({ inicio: e.target.value })} /></label>
        </div>
        <label className="block"><span className="etiqueta-campo">Punto de venta</span>
          <input className="campo w-32" inputMode="numeric" value={c.punto_venta || ""} onChange={(e) => cambiar({ punto_venta: Number(e.target.value.replace(/\D/g, "").slice(0, 5)) })} />
          <span className="mt-1 block text-xs text-suave">Uno nuevo, de tipo «Web Services». No sirve el que se usa para facturar desde la página de ARCA.</span></label>
        <fieldset><legend className="etiqueta-campo">Facturas</legend>
          <div className="grid grid-cols-2 gap-2">
            {([["prueba", "De prueba", "No valen"], ["real", "Reales", "Van a ARCA"]] as const).map(([v, t, d]) => (
              <label key={v} className={`cursor-pointer rounded-xl border p-3 text-sm ${c.ambiente === v ? "border-coral bg-crema" : "border-borde"}`}>
                <input type="radio" name="ambiente" className="mr-2 accent-coral" checked={c.ambiente === v} onChange={() => cambiar({ ambiente: v })} />
                <strong>{t}</strong><span className="block text-suave">{d}</span>
              </label>
            ))}
          </div></fieldset>
        {falta.length > 0 && <p className="text-sm text-suave">Falta {falta.join(", ")}.</p>}
        <button type="button" className="btn-primario w-full" disabled={ocupado || !cambios || (c.ambiente === "real" && falta.length > 0)} onClick={guardar}>Guardar</button>
      </section>

      <section className="tarjeta space-y-3 p-4 text-sm" aria-label="Certificado">
        <h2 className="text-base font-semibold">2. Certificado</h2>
        <p>Es lo que le permite al sistema facturar sin tu clave fiscal. <strong>La clave fiscal no se carga en ningún lado.</strong></p>
        <button type="button" className="btn-claro w-full" disabled={ocupado || !cuitValido(c.cuit) || !c.razon_social.trim()} onClick={certificado}>Crear el pedido y la clave privada</button>
        <ol className="list-decimal space-y-2 pl-5">
          <li>En ARCA, con clave fiscal: <strong>Administración de Certificados Digitales</strong> → Agregar alias → subir el archivo <code>.csr</code> → Ver → descargar el certificado.</li>
          <li>En ARCA: <strong>Administrador de Relaciones</strong> → Nueva relación → buscar el servicio web de <strong>Facturación Electrónica</strong> → elegir como representante el alias recién creado.</li>
          <li>En Cloudflare, en los secretos del sitio: <code>ARCA_CERTIFICADO</code> (el certificado) y <code>ARCA_CLAVE_PRIVADA</code> (el archivo <code>.key</code>), pegando todo el texto.</li>
        </ol>
        <p className="text-suave">Para las de prueba, el certificado se saca en el servicio WSASS de ARCA con el mismo <code>.csr</code> y se carga como <code>ARCA_CERTIFICADO_PRUEBA</code>.</p>
      </section>

      <section className="tarjeta space-y-3 p-4" aria-label="Probar">
        <h2 className="font-semibold">3. Probar</h2>
        <p className="text-sm text-suave">Revisa la conexión, el certificado y el punto de venta. No hace ninguna factura.</p>
        <button type="button" className="btn-claro w-full" disabled={ocupado || cambios} onClick={probar}>{cambios ? "Primero guardá los datos" : ocupado ? "Probando…" : "Probar conexión"}</button>
        {resultado && <p role="status" className={`rounded-xl p-3 text-sm ${resultado.bien ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>{resultado.texto}</p>}
      </section>
    </div>
  );
}

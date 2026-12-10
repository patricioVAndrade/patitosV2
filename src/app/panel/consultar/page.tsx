"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { NoEncontrado } from "@/componentes/panel/Escanear";
import { CamaraContinua, type Lado } from "@/componentes/panel/CamaraContinua";
import { BuscarPorNombre, FichaPrecio } from "@/componentes/panel/FichaPrecio";
import { mensajeError } from "@/lib/errores";
import { esCodigoDeBarras } from "@/lib/formato";
import { cuenta, pitido, useLectorTeclado, type FormaPago } from "@/lib/mostrador";
import type { ConsultaMostrador } from "@/lib/supabase/database.types";

const VOLVER_EN = 20; // segundos que queda el precio en pantalla
const CLAVE_CAMARA = "patitos.consultar.camara";
type Camara = Lado | "no";

/**
 * Consultar precio: para dejar la tablet fija con la cámara frontal prendida. Se pasa el producto
 * y muestra el precio en grande; a los 20 segundos vuelve a esperar el próximo. También lee con
 * el lector de códigos, la cámara trasera, tipeando o buscando por nombre.
 */
export default function PaginaConsultar() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [camara, setCamara] = useState<Camara>("no");
  const [codigo, setCodigo] = useState("");
  const [ultimo, setUltimo] = useState<ConsultaMostrador | null>(null);
  const [restan, setRestan] = useState(0);
  const buscando = useRef(false);

  const { datos: formas } = useCargar(async () => {
    const { data } = await supabase.from("formas_pago").select("*").eq("activa", true).order("orden");
    return (data ?? []) as FormaPago[];
  });
  const { datos: faltan, recargar: recargarFaltan } = useCargar(async () => {
    const { data } = await supabase.from("codigos_no_encontrados").select("codigo,veces,ultima_vez").order("ultima_vez", { ascending: false }).limit(50);
    return data ?? [];
  });

  // la cámara elegida se recuerda en este equipo (la tablet queda siempre con la frontal)
  useEffect(() => {
    let guardada: string | null = null;
    try { guardada = localStorage.getItem(CLAVE_CAMARA); } catch { /* sin almacenamiento */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- se lee una vez al abrir
    setCamara(guardada === "environment" || guardada === "no" ? guardada : "user");
  }, []);
  function elegirCamara(c: Camara) {
    setCamara(c);
    try { localStorage.setItem(CLAVE_CAMARA, c); } catch { /* sin almacenamiento */ }
  }

  // que la tablet no apague la pantalla mientras esto está abierto
  useEffect(() => {
    let bloqueo: { release(): Promise<void> } | null = null;
    const pedir = async () => {
      try { bloqueo = await (navigator as unknown as { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock?.request("screen") ?? null; } catch { /* no soportado */ }
    };
    pedir();
    const alVolver = () => { if (document.visibilityState === "visible") pedir(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => { document.removeEventListener("visibilitychange", alVolver); bloqueo?.release().catch(() => undefined); };
  }, []);

  // cuenta regresiva para volver a «Pasá un producto»
  useEffect(() => {
    if (restan <= 0) return;
    const t = setTimeout(() => {
      if (restan === 1) setUltimo(null);
      setRestan(restan - 1);
    }, 1000);
    return () => clearTimeout(t);
  }, [restan]);

  async function leer(crudo: string) {
    const c = crudo.trim();
    if (!c || buscando.current) return;
    buscando.current = true;
    setCodigo("");
    const { data, error } = await supabase.rpc("consulta_mostrador", { p_codigo: c });
    buscando.current = false;
    if (error) { pitido(false); return avisar(mensajeError(error), "error"); }
    if (!data) return;
    pitido(data.encontrado);
    setUltimo(data);
    setRestan(data.encontrado ? VOLVER_EN : 0); // si no está cargado, queda hasta resolverlo
    if (!data.encontrado) recargarFaltan();
  }
  useLectorTeclado(leer);

  const boton = (activo: boolean) => `flex-1 whitespace-nowrap rounded-full px-3 py-1.5 text-sm ${activo ? "bg-coral text-white" : "bg-white"}`;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Consultar precio</h1>
        <div className="flex w-full gap-1 rounded-full border border-borde bg-white p-1 sm:w-auto" role="radiogroup" aria-label="Cámara">
          <button type="button" role="radio" aria-checked={camara === "user"} className={boton(camara === "user")} onClick={() => elegirCamara("user")}>Frontal</button>
          <button type="button" role="radio" aria-checked={camara === "environment"} className={boton(camara === "environment")} onClick={() => elegirCamara("environment")}>Trasera</button>
          <button type="button" role="radio" aria-checked={camara === "no"} className={boton(camara === "no")} onClick={() => elegirCamara("no")}>Sin cámara</button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 md:items-start">
        <div className="space-y-3">
          {camara !== "no" && <CamaraContinua key={camara} lado={camara} alLeer={leer} />}
          <div className="tarjeta space-y-2 p-3">
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); leer(codigo); }}>
              <input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="…o escribí el código" aria-label="Código" inputMode="numeric" className="campo min-w-0 flex-1" enterKeyHint="search" />
              <button className="btn-claro px-4">Ver</button>
            </form>
            <BuscarPorNombre alElegir={(sku) => leer(sku)} />
            <p className="text-center text-xs text-suave">Con lector de códigos: escaneá directo, sin tocar nada.</p>
          </div>
        </div>

        <div className="space-y-3" aria-live="polite">
          {ultimo?.encontrado ? (
            <>
              <FichaPrecio p={ultimo} formas={formas ?? []} grande alCobrar={() => {
                cuenta.sumar({ clave: ultimo.id, producto_id: ultimo.id, sku: ultimo.sku, nombre: ultimo.nombre, precio: ultimo.precio, foto: ultimo.ruta_thumb });
                avisar("Sumado a la cuenta de «Cobrar» ✔");
              }} />
              <p className="text-center text-xs text-suave">Vuelve a esperar el próximo en {restan} s</p>
            </>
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
          ) : (
            <div className="tarjeta grid min-h-64 place-items-center p-8 text-center" data-testid="esperando">
              <div>
                <p className="text-5xl" aria-hidden>🏷️</p>
                <p className="mt-3 text-2xl font-semibold">Pasá un producto por la cámara</p>
                <p className="mt-1 text-suave">o escanealo con el lector, y te muestro el precio.</p>
              </div>
            </div>
          )}

          {!!faltan?.length && (
            <details className="tarjeta p-0" data-testid="codigos-faltan">
              <summary className="flex cursor-pointer list-none items-center gap-3 p-4">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">Códigos que no estaban cargados</span>
                  <span className="block text-sm text-suave">Tocá uno para asignárselo a un artículo o crearlo.</span>
                </span>
                <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-0.5 text-sm font-semibold text-amber-900">{faltan.length}</span>
              </summary>
              <ul className="divide-y divide-borde border-t border-borde">
                {faltan.map((f) => (
                  <li key={f.codigo}>
                    <button type="button" className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-crema"
                      onClick={() => { setUltimo({ encontrado: false, codigo: f.codigo }); setRestan(0); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                      <span className="min-w-0 flex-1 font-mono">{f.codigo}</span>
                      <span className="shrink-0 text-xs text-suave">{f.veces > 1 ? `${f.veces} veces` : "1 vez"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <Link href="/panel/cobrar" className="btn w-full bg-green-600 py-3 text-base font-semibold text-white hover:bg-green-700">Ir a Cobrar</Link>
        </div>
      </div>
    </div>
  );
}

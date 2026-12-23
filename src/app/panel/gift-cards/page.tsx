"use client";
import { useEffect, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { Escaner } from "@/componentes/panel/Escaner";
import { Hoja } from "@/componentes/panel/Hoja";
import { IconoEscanear } from "@/componentes/ui/Iconos";
import { mensajeError } from "@/lib/errores";
import { fechaHora, moneda, montoEscrito } from "@/lib/formato";
import { conRecargo, pitido, useLectorTeclado, type FormaPago } from "@/lib/mostrador";
import { hoyArgentina } from "@/lib/temporada";
import { fechaVence, giftLinda } from "@/lib/giftcards/codigo";
import { DISENOS, disenoPorId, disenosIntercalados } from "@/lib/giftcards/disenos";
import { dibujarGift, pdfGiftCards, type DatosGift } from "@/lib/giftcards/dibujar";
import type { GiftCard, GiftValida } from "@/lib/supabase/database.types";

type Estado = "activa" | "usada" | "vencida" | "anulada";
const ESTADOS: Record<Estado, [string, string]> = {
  activa: ["Activas", "bg-emerald-100 text-emerald-900"], usada: ["Usadas", "bg-sky-100 text-sky-900"],
  vencida: ["Vencidas", "bg-amber-100 text-amber-900"], anulada: ["Anuladas", "bg-red-100 text-red-800"],
};
const estadoDe = (g: GiftCard, hoy: string): Estado => (g.anulada_en ? "anulada" : g.usada_en ? "usada" : g.vence < hoy ? "vencida" : "activa");
const enDias = (n: number) => hoyArgentina(new Date(Date.now() + n * 24 * 3600_000));

function bajar(pdf: Blob, nombre: string) {
  const url = URL.createObjectURL(pdf);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Gift cards: crearlas, imprimirlas (dos por hoja A4) y validar la que traen. Se usan en Cobrar, una sola vez. */
export default function PaginaGiftCards() {
  const supabase = supabaseNavegador();
  const { avisar, confirmar } = usePanel();
  const hoy = hoyArgentina();
  const [filtro, setFiltro] = useState<Estado>("activa");
  const [q, setQ] = useState("");
  const [nueva, setNueva] = useState(false);
  const [marcadas, setMarcadas] = useState<number[]>([]);
  const [imprimiendo, setImprimiendo] = useState(false);
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabase.from("gift_cards").select("*").order("creado", { ascending: false }).order("id", { ascending: false }).limit(1000);
    if (error) throw error;
    return data as GiftCard[];
  });

  async function imprimir(lista: DatosGift[]) {
    setImprimiendo(true);
    try {
      bajar(await pdfGiftCards(lista), `gift cards ${hoyArgentina()}.pdf`);
      avisar("PDF listo ✔ Imprimilo en tamaño real (100%)");
      setMarcadas([]);
    } catch (e) {
      avisar(`No se pudo armar el PDF: ${mensajeError(e)}`, "error");
    } finally {
      setImprimiendo(false);
    }
  }
  async function anular(g: GiftCard) {
    if (!await confirmar(`¿Anular la gift card ${giftLinda(g.codigo)} de ${moneda(g.monto)}?\n\nDeja de valer y no se puede volver a activar.`)) return;
    const { error } = await supabase.rpc("anular_gift_card", { p_id: g.id });
    if (error) return avisar(mensajeError(error), "error");
    avisar("Gift card anulada");
    recargar();
  }

  if (error && !datos) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!datos) return <p className="text-suave">Cargando…</p>;
  const busca = q.trim().toLowerCase();
  const codigoBuscado = busca.replace(/[^a-z0-9]/g, "");
  const lista = datos.filter((g) => (busca
    ? `${g.para ?? ""} ${g.de ?? ""}`.toLowerCase().includes(busca) || (codigoBuscado.length > 1 && g.codigo.toLowerCase().includes(codigoBuscado))
    : estadoDe(g, hoy) === filtro));

  return (
    <div className="mx-auto max-w-3xl space-y-3 pb-20 md:pb-0">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Gift cards</h1>
        <button className="btn-primario" onClick={() => setNueva(true)}>+ Nueva</button>
      </div>
      <Validar />
      <section className="tarjeta p-3" aria-label="Gift cards creadas">
        <input type="search" className="campo" placeholder="Buscar por nombre o código" aria-label="Buscar gift card" value={q} onChange={(e) => setQ(e.target.value)} />
        {!busca && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(Object.keys(ESTADOS) as Estado[]).map((e) => (
              <button key={e} type="button" aria-pressed={filtro === e} onClick={() => setFiltro(e)} className={`chip py-1.5 ${filtro === e ? "chip-activo" : ""}`}>
                {ESTADOS[e][0]} ({datos.filter((g) => estadoDe(g, hoy) === e).length})
              </button>
            ))}
          </div>
        )}
        <ul className="mt-2 divide-y divide-borde" data-testid="lista-gift">
          {lista.map((g) => {
            const e = estadoDe(g, hoy);
            return (
              <li key={g.id} className="flex items-start gap-3 py-2.5">
                {e === "activa" && <input type="checkbox" className="mt-1 size-5 shrink-0 accent-coral" aria-label={`Elegir ${giftLinda(g.codigo)} para imprimir`} checked={marcadas.includes(g.id)}
                  onChange={(ev) => setMarcadas((m) => (ev.target.checked ? [...m, g.id] : m.filter((x) => x !== g.id)))} />}
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">{g.para ? `Para ${g.para}` : "Sin nombre"}{g.de ? <span className="text-suave"> · de {g.de}</span> : null}</p>
                  <p className="font-mono text-xs">{giftLinda(g.codigo)}</p>
                  <p className="text-xs text-suave">
                    {e === "usada" ? `Usada el ${fechaHora(g.usada_en!)}` : e === "anulada" ? `Anulada el ${fechaHora(g.anulada_en!)}` : `${e === "vencida" ? "Venció" : "Vale hasta"} el ${fechaVence(g.vence)}`}
                    {" · "}{disenoPorId(g.diseno).nombre}{" · "}{g.forma_pago ? `pagada con ${g.forma_pago}` : "no se cobró"}
                    {e === "activa" && <> · <button type="button" className="underline underline-offset-2" onClick={() => anular(g)}>Anular</button></>}
                  </p>
                </div>
                <span className="shrink-0 text-right"><span className="block font-semibold tabular-nums">{moneda(g.monto)}</span>
                  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${ESTADOS[e][1]}`}>{e[0]!.toUpperCase() + e.slice(1)}</span></span>
              </li>
            );
          })}
        </ul>
        {!lista.length && <p className="py-6 text-center text-suave">{busca ? "No hay ninguna con esa búsqueda." : `No hay gift cards ${ESTADOS[filtro][0].toLowerCase()}.`}</p>}
      </section>
      {marcadas.length > 0 && (
        <button className="btn-primario sticky bottom-20 z-20 w-full py-3 shadow-lg md:bottom-4" disabled={imprimiendo} onClick={() => imprimir(datos.filter((g) => marcadas.includes(g.id)))}>
          {imprimiendo ? "Armando el PDF…" : `Imprimir ${marcadas.length} (${Math.ceil(marcadas.length / 2)} ${marcadas.length > 2 ? "hojas" : "hoja"})`}
        </button>
      )}
      {nueva && (
        <Hoja titulo="Nueva gift card" alCerrar={() => setNueva(false)}>
          <FormGift ultimo={datos[0]?.diseno} alCancelar={() => setNueva(false)}
            alCrear={async (creadas) => { setNueva(false); setFiltro("activa"); setQ(""); recargar(); await imprimir(creadas); }} />
        </Hoja>
      )}
    </div>
  );
}

/** ¿Esta gift card vale? Se escanea (lector o cámara) o se escribe el código. Mirarla no la gasta. */
function Validar() {
  const [codigo, setCodigo] = useState("");
  const [camara, setCamara] = useState(false);
  const [res, setRes] = useState<{ bien: GiftValida } | { mal: string } | null>(null);
  async function validar(crudo: string) {
    if (!crudo.trim()) return;
    setCodigo("");
    const { data, error } = await supabaseNavegador().rpc("consultar_gift_card", { p_codigo: crudo.trim() });
    pitido(!error);
    setRes(error ? { mal: mensajeError(error) } : { bien: data });
  }
  useLectorTeclado(validar);
  return (
    <section className="tarjeta space-y-2 p-3" aria-label="Validar">
      <h2 className="font-semibold">¿Vale esta gift card?</h2>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); validar(codigo); }}>
        <input data-lector="propio" className="campo min-w-0 flex-1 uppercase placeholder:normal-case" autoComplete="off" autoCapitalize="characters" placeholder="GC-XXXX-XXXX" aria-label="Código de la gift card" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
        <button className="btn-claro">Validar</button>
        <button type="button" onClick={() => setCamara(true)} className="btn-primario px-3" aria-label="Escanear con la cámara"><IconoEscanear className="size-6" /></button>
      </form>
      {res && ("bien" in res
        ? <div role="status" data-testid="gift-valida" className="rounded-xl border-2 border-emerald-300 bg-emerald-50 p-3">
            <p className="font-semibold text-emerald-900">✔ Vale {moneda(res.bien.monto)}</p>
            <p className="text-sm">{giftLinda(res.bien.codigo)}{res.bien.para ? ` · para ${res.bien.para}` : ""} · hasta el {fechaVence(res.bien.vence)}</p>
            <p className="text-sm text-suave">Para usarla, escaneala en Cobrar.</p>
          </div>
        : <p role="alert" className="rounded-xl border-2 border-red-300 bg-red-50 p-3 font-medium text-red-800">✖ {res.mal}</p>)}
      <Escaner abierto={camara} alLeer={(c) => { setCamara(false); validar(c); }} alCerrar={() => setCamara(false)} />
    </section>
  );
}

function FormGift({ ultimo, alCrear, alCancelar }: { ultimo: string | undefined; alCrear: (g: GiftCard[]) => void; alCancelar: () => void }) {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [para, setPara] = useState("");
  const [de, setDe] = useState("");
  const [monto, setMonto] = useState("");
  const [vence, setVence] = useState(() => enDias(60));
  const [cantidad, setCantidad] = useState("1");
  const [forma, setForma] = useState("");              // id, "no" = no se cobró, "" = falta elegir
  const [diseno, setDiseno] = useState("");            // "" = se van intercalando
  const [guardando, setGuardando] = useState(false);
  const { datos: formas } = useCargar(async () => ((await supabase.from("formas_pago").select("*").eq("activa", true).order("orden")).data ?? []) as FormaPago[]);
  const n = montoEscrito(monto);
  const cuantas = Math.min(50, Math.max(1, Math.floor(Number(cantidad)) || 1));
  const disenos = diseno ? Array<string>(cuantas).fill(diseno) : disenosIntercalados(cuantas, ultimo);
  const pago = formas?.find((f) => String(f.id) === forma);

  async function crear() {
    setGuardando(true);
    const { data, error } = await supabase.rpc("crear_gift_cards", {
      p: { monto: n, vence, para, de, forma_pago: pago?.id ?? null, disenos },
    });
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    alCrear(data);
  }

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (n > 0 && forma) crear(); }}>
      <Muestra g={{ codigo: "GCXXXXXXXX", para: para.trim() || null, de: de.trim() || null, monto: n, vence, diseno: disenos[0]! }} />
      <div className="grid grid-cols-2 gap-2">
        <label><span className="etiqueta-campo">Monto $</span>
          <input className="campo" autoFocus inputMode="decimal" autoComplete="off" value={monto} onChange={(e) => setMonto(e.target.value)} /></label>
        <label><span className="etiqueta-campo">Vale hasta</span>
          <input type="date" className="campo" min={hoyArgentina()} max={enDias(730)} value={vence} onChange={(e) => { if (e.target.value) setVence(e.target.value); }} /></label>
        <label><span className="etiqueta-campo">Para (opcional)</span>
          <input className="campo" autoComplete="off" maxLength={40} value={para} onChange={(e) => setPara(e.target.value)} /></label>
        <label><span className="etiqueta-campo">De parte de (opcional)</span>
          <input className="campo" autoComplete="off" maxLength={40} value={de} onChange={(e) => setDe(e.target.value)} /></label>
        <label><span className="etiqueta-campo">Cantidad</span>
          <input className="campo" type="number" inputMode="numeric" min={1} max={50} value={cantidad} onChange={(e) => setCantidad(e.target.value)} /></label>
        <label><span className="etiqueta-campo">Diseño</span>
          <select className="campo" value={diseno} onChange={(e) => setDiseno(e.target.value)}>
            <option value="">Intercalar solos</option>
            {DISENOS.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
          </select></label>
      </div>
      <label className="block"><span className="etiqueta-campo">¿Cómo la pagaron?</span>
        <select className="campo" value={forma} onChange={(e) => setForma(e.target.value)}>
          <option value="" disabled>Elegí…</option>
          {(formas ?? []).map((f) => <option key={f.id} value={f.id}>{f.nombre}{f.recargo ? ` (+${f.recargo}%)` : ""}</option>)}
          <option value="no">No se cobra (la regala el local)</option>
        </select></label>
      {pago && n > 0 && <p className="text-sm">A cobrar: <strong className="tabular-nums">{moneda(conRecargo(n, pago.recargo) * cuantas)}</strong>{pago.recargo ? " con el recargo" : ""}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn-claro flex-1" onClick={alCancelar}>Cancelar</button>
        <button className="btn-primario flex-1" disabled={guardando || n <= 0 || !forma}>{guardando ? "Creando…" : `Crear ${cuantas > 1 ? cuantas : ""} e imprimir`}</button>
      </div>
      <p className="text-center text-xs text-suave">Entran dos por hoja A4. Cada una sale con su código propio.</p>
    </form>
  );
}

function Muestra({ g }: { g: DatosGift }) {
  const ref = useRef<HTMLDivElement>(null);
  const clave = JSON.stringify(g);
  useEffect(() => {
    let vigente = true;
    dibujarGift(JSON.parse(clave) as DatosGift, 1.5).then((c) => {
      if (!vigente || !ref.current) return;
      c.className = "block h-auto w-full";
      ref.current.replaceChildren(c);
    }).catch(() => { /* sin muestra se puede crear igual */ });
    return () => { vigente = false; };
  }, [clave]);
  return <div ref={ref} role="img" aria-label={`Así queda: diseño ${disenoPorId(g.diseno).nombre}`} className="aspect-[680/440] overflow-hidden rounded-xl border border-borde bg-crema" />;
}

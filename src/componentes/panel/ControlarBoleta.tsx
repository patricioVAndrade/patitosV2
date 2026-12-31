"use client";
// Contar lo que llegó contra la factura. Cada unidad que se escanea se guarda al momento en la base: se puede dejar por la
// mitad, seguir desde otro equipo o contar entre dos.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { CamaraContinua } from "@/componentes/panel/CamaraContinua";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { borrarFotosGuardado, ElegirFotosGuardado, subirFotosGuardado, VerFotosGuardado, type FotoGuardado } from "@/componentes/panel/FotosGuardado";
import { Hoja } from "@/componentes/panel/Hoja";
import { useCargar } from "@/componentes/panel/useCargar";
import { IconoEscanear } from "@/componentes/ui/Iconos";
import { copiar } from "@/lib/compartir";
import { fechaDMA, limiteReclamo, numerosFacturas, planillaReclamo, resumenControl, situacion, textoReclamo } from "@/lib/control";
import { mensajeError } from "@/lib/errores";
import { fechaHora, moneda, palabrasBusqueda, normalizar, urlFoto } from "@/lib/formato";
import { fechaLocal } from "@/lib/guardados";
import { pitido, useLectorTeclado } from "@/lib/mostrador";
import type { Anotado, Control, ItemControl } from "@/lib/supabase/database.types";

const FILTROS = [["pendientes", "Faltan contar"], ["todos", "Todos"], ["completos", "Completos"]] as const;
type Filtro = (typeof FILTROS)[number][0];

export function ControlarBoleta({ id, volver }: { id: number; volver: () => void }) {
  const supabase = supabaseNavegador();
  const { avisar, confirmar } = usePanel();
  const [codigo, setCodigo] = useState("");
  const [camara, setCamara] = useState(false);
  const [ultimo, setUltimo] = useState<Anotado | null>(null);
  const [desconocido, setDesconocido] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("pendientes");
  const [buscar, setBuscar] = useState("");
  const [detalle, setDetalle] = useState<string | null>(null);
  const [datosEnvio, setDatosEnvio] = useState(false);
  const { datos: c, error, recargar } = useCargar(async () => {
    const { data, error } = await supabase.rpc("control_ver", { p_id: id });
    if (error) throw error;
    if (!data) throw new Error("Ese control no existe");
    return data;
  }, [id]);

  // De a uno y en orden: el lector puede mandar el siguiente antes de que vuelva la respuesta del anterior
  const cola = useRef<Promise<unknown>>(Promise.resolve());
  const enFila = (hacer: () => Promise<void>) => { cola.current = cola.current.then(hacer, hacer); return cola.current; };

  function mostrar(r: Anotado) {
    pitido(r.resultado === "falta" || r.resultado === "completo");
    setUltimo(r);
    setDesconocido(null);
    recargar();
  }
  const leer = (crudo: string) => {
    const cod = crudo.trim();
    if (!cod) return;
    setCodigo("");
    enFila(async () => {
      const { data, error } = await supabase.rpc("control_leer", { p_id: id, p_codigo: cod });
      if (error) { pitido(false); return avisar(mensajeError(error), "error"); }
      if (data.resultado === "desconocido") { pitido(false); setUltimo(null); return setDesconocido(data.codigo); }
      mostrar(data);
    });
  };
  const cerrado = !!c?.cerrado_en;
  useLectorTeclado((x) => { if (!cerrado) leer(x); });

  const sumar = (clave: string, cantidad = 1, fallado = false, nota: string | null = null, yaContada = false) => enFila(async () => {
    const { data, error } = await supabase.rpc("control_sumar", { p_id: id, p_clave: clave, p_cantidad: cantidad, p_fallado: fallado, p_nota: nota, p_ya_contada: yaContada });
    if (error) return avisar(mensajeError(error), "error");
    if (yaContada) { avisar("Falla anotada ✔ Va a la planilla de reclamo."); recargar(); return; }
    mostrar(data);
  });
  const asignar = (cod: string, clave: string) => enFila(async () => {
    const { data, error } = await supabase.rpc("control_asignar", { p_id: id, p_codigo: cod, p_clave: clave });
    if (error) return avisar(mensajeError(error), "error");
    avisar("Código guardado ✔ La próxima lo reconoce solo.");
    mostrar(data);
  });
  const deshacer = (lectura?: number) => enFila(async () => {
    const { error } = await supabase.rpc("control_deshacer", { p_id: id, p_lectura: lectura ?? null });
    if (error) return avisar(mensajeError(error), "error");
    setUltimo(null);
    await recargar();
  });
  async function cambiar(accion: "terminar" | "reabrir" | "descartar") {
    const { error } = await supabase.rpc("cambiar_control", { p_id: id, p_accion: accion });
    if (error) return avisar(mensajeError(error), "error");
    if (accion === "descartar") return volver();
    setUltimo(null); setDesconocido(null); setCamara(false);
    await recargar();
    window.scrollTo({ top: 0 });
  }

  const visibles = useMemo(() => {
    const palabras = palabrasBusqueda(buscar);
    const lista = (c?.items ?? []).filter((i) => palabras.every((p) => normalizar(`${i.nombre} ${i.codigo ?? ""} ${i.sku ?? ""}`).includes(p)));
    // buscando, se ven todos; si no, lo último que se tocó queda arriba
    const filtrados = palabras.length || filtro === "todos" ? lista : lista.filter((i) => (filtro === "completos") === (i.llego >= i.pedida));
    return filtrados.sort((a, b) => (b.ultima ?? 0) - (a.ultima ?? 0));
  }, [c, filtro, buscar]);

  if (error) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!c) return <p className="text-suave">Cargando…</p>;
  if (c.cerrado_en) return <Terminado c={c} recargar={recargar} reabrir={() => cambiar("reabrir")} volver={volver} />;

  const r = resumenControl(c);
  const abierto = detalle ? c.items.find((i) => i.clave === detalle) : null;
  return (
    <div className="mx-auto max-w-3xl space-y-3 pb-24 md:pb-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Controlar {c.proveedor}</h1>
          <p className="text-sm text-suave">{numerosFacturas(c)} · llegó el {fechaDMA(c.recibido)}</p>
        </div>
        <button type="button" className="btn-claro shrink-0 px-3 py-1.5 text-sm" onClick={volver}>Dejar para después</button>
      </div>

      <div className="tarjeta p-3" data-testid="avance">
        <div className="flex items-baseline justify-between gap-2">
          <p><strong className="text-2xl tabular-nums">{r.contadas}</strong> <span className="text-suave">de {r.pedidas} unidades</span></p>
          <p className="text-sm text-suave">{r.completos} de {c.items.length} artículos completos</p>
        </div>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-crema"><div className="h-full rounded-full bg-emerald-600 transition-[width]" style={{ width: `${r.pedidas ? (r.contadas / r.pedidas) * 100 : 0}%` }} /></div>
        <button type="button" className="mt-2 text-sm text-coral underline-offset-2 hover:underline" onClick={() => setDatosEnvio(true)}>
          {c.bultos === null ? "Anotar cuántas cajas llegaron y sacarles fotos" : `Cajas: ${c.bultos}${c.bultos_dice !== null ? ` de ${c.bultos_dice}` : ""}${c.fotos.length ? ` · ${c.fotos.length} ${c.fotos.length === 1 ? "foto" : "fotos"}` : ""}`}
        </button>
      </div>

      <div className="tarjeta space-y-2 p-3">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); leer(codigo); }}>
          <input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Escaneá, o escribí el código" aria-label="Código" data-lector="propio" autoComplete="off" className="campo min-w-0 flex-1 text-lg" enterKeyHint="go" />
          <button type="button" onClick={() => setCamara((v) => !v)} aria-pressed={camara} className={`${camara ? "btn-claro" : "btn-primario"} px-3`} aria-label={camara ? "Apagar la cámara" : "Escanear con la cámara"}><IconoEscanear className="size-6" /></button>
        </form>
        {camara && <CamaraContinua lado="environment" alLeer={leer} />}
        {!camara && <p className="text-xs text-suave">También sirve el código interno del proveedor, el que está en la boleta.</p>}
      </div>

      {ultimo && <Ultimo r={ultimo} deshacer={() => deshacer()} mas={() => sumar(ultimo.clave)} />}
      {desconocido && <Desconocido codigo={desconocido} items={c.items} elegir={(clave) => asignar(desconocido, clave)} leer={leer} cerrar={() => setDesconocido(null)} />}

      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTROS.map(([k, t]) => <button key={k} type="button" aria-pressed={filtro === k} onClick={() => setFiltro(k)} className={`chip py-1.5 ${filtro === k ? "chip-activo" : ""}`}>{t}</button>)}
          <input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar en la boleta" aria-label="Buscar en la boleta" className="campo min-w-40 flex-1 py-1.5 text-sm" />
        </div>
        {visibles.length === 0 ? (
          <p className="tarjeta p-6 text-center text-suave">{buscar ? "No hay nada con ese nombre o código en la boleta." : filtro === "completos" ? "Todavía no se completó ninguno." : "Está todo contado. Podés terminar el control."}</p>
        ) : (
          <ul className="tarjeta divide-y divide-borde" data-testid="items-control">
            {visibles.map((i) => <Renglon key={i.clave} i={i} sumar={() => sumar(i.clave)} abrir={() => setDetalle(i.clave)} />)}
          </ul>
        )}
      </section>

      {c.de_mas.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Llegaron y no figuran en la boleta</h2>
          <ul className="tarjeta divide-y divide-borde" data-testid="de-mas">
            {c.de_mas.map((i) => (
              <li key={i.clave} className="flex items-center gap-3 p-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urlFoto(i.ruta_thumb)} alt="" className="size-11 shrink-0 rounded-lg bg-crema object-contain" />
                <p className="min-w-0 flex-1 text-sm leading-tight">{i.nombre}<span className="block text-xs text-suave">{i.sku}</span></p>
                <span className="font-semibold tabular-nums">×{i.llego}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {c.lecturas.length > 0 ? (
        <details className="tarjeta p-3 text-sm">
          <summary className="cursor-pointer font-medium">Lo último que se contó</summary>
          <ul className="mt-2 divide-y divide-borde">
            {c.lecturas.slice(0, 15).map((l) => (
              <li key={l.id} className="flex items-center gap-2 py-1.5">
                <span className="min-w-0 flex-1 truncate">{l.cantidad > 1 ? `${l.cantidad} × ` : ""}{l.nombre}{l.ya_contada ? " (falla anotada)" : l.fallado ? " (con falla)" : ""}<span className="block text-xs text-suave">{fechaHora(l.fecha)} · {l.quien}</span></span>
                <button type="button" className="shrink-0 underline underline-offset-2" onClick={() => deshacer(l.id)}>Quitar</button>
              </li>
            ))}
          </ul>
        </details>
      ) : <button type="button" className="text-sm text-suave underline underline-offset-2" onClick={() => cambiar("descartar")}>No era esta factura: volver a elegir</button>}

      <div className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 border-t border-borde bg-crema/95 px-4 py-2.5 backdrop-blur md:static md:border-0 md:bg-transparent md:p-0">
        <button type="button" className={`${r.unidadesFaltan ? "btn-claro" : "btn-primario"} w-full py-3`} onClick={async () => {
          if (r.unidadesFaltan && !await confirmar(`Faltan ${r.unidadesFaltan} unidades de ${r.faltan.length} ${r.faltan.length === 1 ? "artículo" : "artículos"}. ¿Ya revisaste todas las cajas? Al terminar se arma la planilla para reclamar.`)) return;
          cambiar("terminar");
        }}>{r.unidadesFaltan ? `Terminar con ${r.unidadesFaltan} sin aparecer` : "Terminar: llegó todo"}</button>
      </div>

      {abierto && <Detalle i={abierto} cerrar={() => setDetalle(null)} sumar={(n, fallado, nota, yaContada) => { setDetalle(null); sumar(abierto.clave, n, fallado, nota, yaContada); }} asignar={(cod) => { setDetalle(null); asignar(cod, abierto.clave); }} />}
      {datosEnvio && <DatosEnvio c={c} cerrar={() => setDatosEnvio(false)} listo={() => { setDatosEnvio(false); recargar(); }} />}
    </div>
  );
}

/** Lo que se acaba de escanear, bien grande: «2 de 3». */
function Ultimo({ r, deshacer, mas }: { r: Anotado; deshacer: () => void; mas: () => void }) {
  const estilo = r.resultado === "completo" ? "border-emerald-500 bg-emerald-50" : r.resultado === "falta" ? "border-sky-300 bg-sky-50" : "border-red-400 bg-red-50";
  return (
    <div className={`rounded-2xl border-2 p-3 ${estilo}`} role="status" data-testid="ultimo-control">
      <p className="text-sm font-medium leading-tight">{r.nombre}</p>
      <div className="mt-1 flex items-end justify-between gap-3">
        <p className="text-4xl font-bold tabular-nums">{r.resultado === "no_figura" ? "No figura" : <>{r.llego} <span className="text-xl font-semibold">de {r.pedida}</span></>}</p>
        <p className="pb-1 text-right text-sm font-semibold">
          {r.resultado === "completo" ? "✔ Completo" : r.resultado === "falta" ? `${r.pedida - r.llego === 1 ? "Falta" : "Faltan"} ${r.pedida - r.llego}` : r.resultado === "de_mas" ? `${r.llego - r.pedida} de más` : `Van ${r.llego}, y no están en la boleta`}
        </p>
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" className="btn-claro flex-1 py-1.5 text-sm" onClick={deshacer}>Deshacer</button>
        <button type="button" className="btn-claro flex-1 py-1.5 text-sm" onClick={mas}>+1 igual</button>
      </div>
    </div>
  );
}

function Renglon({ i, sumar, abrir }: { i: ItemControl; sumar: () => void; abrir: () => void }) {
  const s = situacion(i);
  const color = s === "completo" ? "bg-emerald-100 text-emerald-900" : s === "falta" ? "bg-sky-100 text-sky-900" : s === "de_mas" ? "bg-red-100 text-red-800" : "bg-crema text-tinta";
  return (
    <li className="flex items-center gap-2.5 p-2.5">
      <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={abrir} aria-label={`Más opciones de ${i.nombre}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={urlFoto(i.ruta_thumb)} alt="" className="size-12 shrink-0 rounded-lg bg-crema object-contain" />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm leading-tight">{i.nombre}</span>
          <span className="block text-xs text-suave">{i.codigo ? <>Cód. <strong className="font-mono text-tinta">{i.codigo}</strong></> : i.sku}{!i.con_barras && " · sin código de barras"}{i.fallados > 0 && <span className="text-amber-800"> · {i.fallados} con falla</span>}</span>
        </span>
      </button>
      <span className={`min-w-16 shrink-0 rounded-lg px-2 py-1 text-center text-sm font-semibold tabular-nums ${color}`}>{i.llego} / {i.pedida}</span>
      <button type="button" aria-label={`Sumar uno de ${i.nombre}`} className="grid size-9 shrink-0 place-items-center rounded-full border border-borde text-lg" onClick={sumar}>+</button>
    </li>
  );
}

/** El código no es de nadie: se elige de qué renglón es (o se escribe el código interno del proveedor) y queda guardado. */
function Desconocido({ codigo, items, elegir, leer, cerrar }: { codigo: string; items: ItemControl[]; elegir: (clave: string) => void; leer: (codigo: string) => void; cerrar: () => void }) {
  const [texto, setTexto] = useState("");
  const palabras = palabrasBusqueda(texto);
  const lista = items.filter((i) => i.llego < i.pedida && palabras.every((p) => normalizar(`${i.nombre} ${i.codigo ?? ""}`).includes(p)))
    .sort((a, b) => Number(a.con_barras) - Number(b.con_barras));
  return (
    <div className="tarjeta space-y-2 border-2 border-amber-300 p-3" data-testid="codigo-desconocido">
      <p className="text-sm">El código <strong className="font-mono">{codigo}</strong> todavía no lo conocemos. ¿Cuál de estos es?</p>
      <form onSubmit={(e) => {
        e.preventDefault();
        const t = texto.trim().toUpperCase();
        const exacto = items.find((i) => i.codigo?.split(" / ").includes(t));
        if (exacto) elegir(exacto.clave);          // el código interno y Enter: listo
        else if (/^\d{8,14}$/.test(t)) leer(t);    // siguió escaneando otro sin contestar
      }}>
        <input value={texto} onChange={(e) => setTexto(e.target.value)} autoFocus data-lector="propio" autoComplete="off" enterKeyHint="go" placeholder="Código interno de la boleta, o el nombre" aria-label="Buscar de cuál es" className="campo" />
      </form>
      <ul className="max-h-72 divide-y divide-borde overflow-y-auto rounded-xl border border-borde bg-white">
        {lista.slice(0, 30).map((i) => (
          <li key={i.clave}>
            <button type="button" className="flex w-full items-center gap-2.5 p-2 text-left text-sm hover:bg-crema" onClick={() => elegir(i.clave)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={urlFoto(i.ruta_thumb)} alt="" className="size-11 shrink-0 rounded-lg bg-crema object-contain" />
              <span className="min-w-0 flex-1 leading-tight">{i.nombre}<span className="block text-xs text-suave">{i.codigo ? `Cód. ${i.codigo} · ` : ""}{i.llego} de {i.pedida}</span></span>
            </button>
          </li>
        ))}
        {!lista.length && <li className="p-3 text-sm text-suave">No está entre lo que falta contar.</li>}
      </ul>
      <p className="text-xs text-suave">Se le guarda este código al artículo y cuenta la unidad que tenés en la mano.</p>
      <button type="button" className="btn-claro w-full py-1.5 text-sm" onClick={cerrar}>No es ninguno: dejarlo aparte</button>
    </div>
  );
}

function Detalle({ i, cerrar, sumar, asignar }: { i: ItemControl; cerrar: () => void; sumar: (n: number, fallado: boolean, nota: string | null, yaContada?: boolean) => void; asignar: (codigo: string) => void }) {
  const [n, setN] = useState(`${Math.max(1, i.pedida - i.llego)}`);
  const [falla, setFalla] = useState("");
  const [ya, setYa] = useState(i.llego > i.fallados); // casi siempre la falla se ve después de escanearlo
  const [cod, setCod] = useState("");
  const cantidad = Math.floor(Number(n)) || 0;
  return (
    <Hoja titulo={i.nombre} alCerrar={cerrar}>
      <p className="mb-3 text-sm text-suave">{i.codigo && `Cód. ${i.codigo} · `}{i.llego} de {i.pedida} contados{i.facturas.length > 1 && ` (${i.facturas.map((f) => `n.º ${f.numero}: ${f.cantidad}`).join(", ")})`}</p>
      <div className="space-y-4">
        <form className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); if (cantidad > 0) sumar(cantidad, false, null); }}>
          <p className="etiqueta-campo">Sumar varias juntas (una caja cerrada, por ejemplo)</p>
          <div className="flex gap-2"><input inputMode="numeric" aria-label="Cuántas" className="campo w-24" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, ""))} /><button className="btn-primario flex-1" disabled={cantidad < 1}>Sumar {cantidad || ""}</button></div>
        </form>
        <form className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); if (falla.trim()) sumar(1, true, falla.trim(), ya); }}>
          <p className="etiqueta-campo">Llegó uno con falla</p>
          <div className="flex gap-2"><input aria-label="Qué falla tiene" placeholder="Qué tiene: caja rota, no prende…" maxLength={300} className="campo min-w-0 flex-1" value={falla} onChange={(e) => setFalla(e.target.value)} /><button className="btn-claro" disabled={!falla.trim()}>Anotar</button></div>
          {i.llego > i.fallados && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-coral" checked={ya} onChange={(e) => setYa(e.target.checked)} /> Ya lo había escaneado: no sumar otro</label>}
          <p className="text-xs text-suave">Cuenta como llegado y va a la planilla de reclamo.</p>
        </form>
        {!i.con_barras && (
          <form className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); if (cod.trim().length >= 4) asignar(cod.trim()); }}>
            <p className="etiqueta-campo">Ponerle su código de barras</p>
            <div className="flex gap-2"><input aria-label="Código de barras" data-lector="propio" inputMode="numeric" placeholder="Escanealo acá" className="campo min-w-0 flex-1" value={cod} onChange={(e) => setCod(e.target.value)} /><button className="btn-claro" disabled={cod.trim().length < 4}>Guardar y contar 1</button></div>
          </form>
        )}
      </div>
    </Hoja>
  );
}

function DatosEnvio({ c, cerrar, listo }: { c: Control; cerrar: () => void; listo: () => void }) {
  const { avisar } = usePanel();
  const [recibido, setRecibido] = useState(c.recibido);
  const [dice, setDice] = useState(c.bultos_dice?.toString() ?? "");
  const [llegaron, setLlegaron] = useState(c.bultos?.toString() ?? "");
  const [nota, setNota] = useState(c.nota ?? "");
  const [fotos, setFotos] = useState<FotoGuardado[]>(c.fotos);
  const [guardando, setGuardando] = useState(false);
  async function guardar() {
    setGuardando(true);
    try {
      const { rutas, nuevas } = await subirFotosGuardado(fotos, "controles");
      const { error } = await supabaseNavegador().rpc("control_datos", { p_id: c.id, p: { recibido, bultos_dice: dice, bultos: llegaron, nota, fotos: rutas } });
      await borrarFotosGuardado(error ? nuevas : c.fotos.filter((r) => !rutas.includes(r)), "controles").catch(() => undefined);
      if (error) throw error;
      listo();
    } catch (e) {
      avisar(mensajeError(e), "error");
      setGuardando(false);
    }
  }
  return (
    <Hoja titulo="Datos del envío" alCerrar={cerrar}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); guardar(); }}>
        <label className="block"><span className="etiqueta-campo">Qué día llegó</span><input type="date" className="campo" value={recibido} max={fechaLocal()} onChange={(e) => setRecibido(e.target.value)} required /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="etiqueta-campo">Cajas que dice el remito</span><input inputMode="numeric" className="campo" value={dice} onChange={(e) => setDice(e.target.value.replace(/\D/g, "").slice(0, 3))} /></label>
          <label className="block"><span className="etiqueta-campo">Cajas que llegaron</span><input inputMode="numeric" className="campo" value={llegaron} onChange={(e) => setLlegaron(e.target.value.replace(/\D/g, "").slice(0, 3))} /></label>
        </div>
        <div><p className="etiqueta-campo">Fotos de las cajas cerradas y de la etiqueta del transporte</p><ElegirFotosGuardado fotos={fotos} cambiar={setFotos} lugar="controles" /></div>
        <label className="block"><span className="etiqueta-campo">Observaciones (opcional)</span><input className="campo" maxLength={500} placeholder="Ej.: una caja vino abierta y encintada de nuevo" value={nota} onChange={(e) => setNota(e.target.value)} /></label>
        <button className="btn-primario w-full py-3" disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>
      </form>
    </Hoja>
  );
}

/** El resultado: qué falta, cuánta plata es, hasta cuándo reclamar, y la planilla. */
function Terminado({ c, recargar, reabrir, volver }: { c: Control; recargar: () => Promise<void>; reabrir: () => void; volver: () => void }) {
  const { avisar } = usePanel();
  const [armando, setArmando] = useState(false);
  const [datosEnvio, setDatosEnvio] = useState(false);
  const r = resumenControl(c);
  const reclamo = r.faltan.length > 0 || r.fallados.length > 0;
  const limite = limiteReclamo(c.recibido, fechaLocal());
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  async function planilla() {
    setArmando(true);
    try {
      const fotos: Blob[] = [];
      for (const f of c.fotos) {
        const { data } = await supabaseNavegador().storage.from("controles").download(f);
        if (data) fotos.push(data);
      }
      const u = URL.createObjectURL(await planillaReclamo(c, fotos));
      setUrl(u);
      const a = document.createElement("a");
      a.href = u; a.download = `reclamo-${normalizar(c.proveedor).replace(/\W+/g, "-")}-${c.facturas.map((f) => f.numero ?? f.id).join("-")}.pdf`;
      a.click();
      if (fotos.length < c.fotos.length) avisar("La planilla salió, pero alguna foto no se pudo traer.", "info");
    } catch (e) {
      avisar(mensajeError(e), "error");
    } finally {
      setArmando(false);
    }
  }
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div><h1 className="text-xl font-semibold">Control de {c.proveedor}</h1><p className="text-sm text-suave">{numerosFacturas(c)} · llegó el {fechaDMA(c.recibido)}</p></div>
        <button type="button" className="btn-claro shrink-0 px-3 py-1.5 text-sm" onClick={volver}>Volver</button>
      </div>
      <div className={`rounded-2xl border-2 p-4 ${reclamo ? "border-amber-300 bg-amber-50" : "border-emerald-400 bg-emerald-50"}`} data-testid="resultado-control">
        <p className="text-2xl font-bold">{!reclamo ? "Llegó todo ✔" : [r.unidadesFaltan && `${r.unidadesFaltan === 1 ? "Falta" : "Faltan"} ${r.unidadesFaltan}`, r.unidadesFalladas && `${r.unidadesFalladas} con falla`].filter(Boolean).join(" y ")}</p>
        {reclamo && <p className="mt-1">Para reclamar: <strong>{moneda(r.importe)}</strong>. {limite.quedan >= 0 ? <>Avisá antes del <strong>{fechaDMA(limite.fecha)}</strong> ({limite.quedan === 0 ? "hoy es el último día" : limite.quedan === 1 ? "queda 1 día" : `quedan ${limite.quedan} días`}).</> : "Ya pasaron los 10 días desde que llegó: reclamá igual, pero puede que no lo tomen."}</p>}
        <p className="mt-1 text-sm text-suave">{c.contaron.length > 0 && `Contó ${c.contaron.join(" y ")}. `}Terminado el {fechaHora(c.cerrado_en!)}</p>
      </div>
      {reclamo && (
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" className="btn-primario py-3" disabled={armando} onClick={planilla}>{armando ? "Armando…" : "Bajar la planilla (PDF)"}</button>
          <button type="button" className="btn-claro py-3" onClick={async () => { if (await copiar(textoReclamo(c))) avisar("Mensaje copiado ✔ Pegalo en el WhatsApp del proveedor."); }}>Copiar el mensaje</button>
        </div>
      )}
      {r.faltan.length > 0 && <Bloque titulo="Lo que falta" filas={r.faltan.map((i) => ({ ...i, der: `Falta${i.faltan === 1 ? "" : "n"} ${i.faltan}`, sub: `dice ${i.pedida}, llegó ${i.llego}` }))} />}
      {r.fallados.length > 0 && (
        <Bloque titulo="Con falla" filas={r.fallados.map((i) => ({ ...i, der: `×${i.fallados}`, sub: i.falla ?? "", link: i.producto_id ? { href: `/panel/outlet?producto=${i.producto_id}&falla=${encodeURIComponent(i.falla ?? "")}`, texto: "Pasar a Outlet" } : undefined }))} />
      )}
      {r.sobran.length > 0 && <Bloque titulo="Llegó de más" filas={r.sobran.map((i, k) => ({ clave: `s${k}`, nombre: i.nombre, codigo: i.codigo ?? i.sku, ruta_thumb: c.de_mas.find((x) => x.sku === i.sku)?.ruta_thumb ?? c.items.find((x) => x.sku === i.sku)?.ruta_thumb ?? null, der: `×${i.sobran}`, sub: i.figura ? "más de lo facturado" : "no figura en la boleta" }))} />}
      <section className="tarjeta space-y-2 p-3 text-sm">
        <h2 className="font-semibold">Pruebas del control</h2>
        <p className="text-suave">{c.lecturas.length} {c.lecturas.length === 1 ? "lectura" : "lecturas"} con hora y quién contó, que van en la planilla{c.primera && c.ultima ? `: del ${fechaHora(c.primera)} al ${fechaHora(c.ultima)}` : ""}</p>
        <p>Cajas: {c.bultos ?? "sin anotar"}{c.bultos_dice !== null ? ` de ${c.bultos_dice}` : ""}{c.nota && ` · ${c.nota}`}</p>
        <VerFotosGuardado rutas={c.fotos} lugar="controles" />
        <button type="button" className="text-coral underline-offset-2 hover:underline" onClick={() => setDatosEnvio(true)}>{c.fotos.length ? "Cambiar los datos o las fotos" : "Agregar fotos de las cajas"}</button>
      </section>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-claro flex-1" onClick={reabrir}>{r.unidadesFaltan ? "Apareció algo: seguir contando" : "Seguir contando"}</button>
        <Link href="/panel/factura" className="btn-claro flex-1">Cargar otra factura</Link>
      </div>
      {datosEnvio && <DatosEnvio c={c} cerrar={() => setDatosEnvio(false)} listo={() => { setDatosEnvio(false); recargar(); }} />}
    </div>
  );
}

function Bloque({ titulo, filas }: { titulo: string; filas: { clave: string; nombre: string; codigo: string | null; ruta_thumb: string | null; der: string; sub: string; link?: { href: string; texto: string } }[] }) {
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">{titulo}</h2>
      <ul className="tarjeta divide-y divide-borde">
        {filas.map((f) => (
          <li key={f.clave} className="flex items-center gap-3 p-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={urlFoto(f.ruta_thumb)} alt="" className="size-12 shrink-0 rounded-lg bg-crema object-contain" />
            <span className="min-w-0 flex-1 text-sm leading-tight">{f.nombre}<span className="block text-xs text-suave">{[f.codigo && `Cód. ${f.codigo}`, f.sub].filter(Boolean).join(" · ")}</span>{f.link && <Link href={f.link.href} className="text-xs font-medium text-coral underline">{f.link.texto}</Link>}</span>
            <span className="shrink-0 font-semibold tabular-nums">{f.der}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

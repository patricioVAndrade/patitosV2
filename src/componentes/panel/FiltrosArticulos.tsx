"use client";
// Filtros de Artículos: una sola lista de arriba para abajo, en una hoja que ocupa la pantalla del
// celular (en la PC, una columna a la derecha). Cada cambio se aplica en el momento.
import { useEffect, useRef, useState } from "react";
import {
  conDato, conLista, conPrecio, DATOS, diaArgentino, DISPONIBILIDADES, ESTADOS, LISTAS, ORDENES, RANGOS, SIN_FILTROS,
  type Eleccion, type Filtros, type Nombres, type Orden,
} from "@/lib/filtrosArticulos";
import { normalizar } from "@/lib/formato";

const TITULO = "mb-1 text-sm font-semibold text-suave";

export function FiltrosArticulos({ filtros: f, cambiar, nombres, total, cargando, cerrar }: {
  filtros: Filtros; cambiar: (f: Filtros) => void; nombres: Nombres; total: number; cargando: boolean; cerrar: () => void;
}) {
  const hoja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    hoja.current?.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar(); };
    window.addEventListener("keydown", tecla);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", tecla); document.body.style.overflow = overflow; antes?.focus?.({ preventScroll: true }); };
  }, [cerrar]);

  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-black/40" onClick={cerrar}>
      <div ref={hoja} role="dialog" aria-modal="true" aria-label="Filtros" tabIndex={-1} onClick={(e) => e.stopPropagation()} className="flex h-dvh w-full flex-col bg-white outline-none sm:max-w-md">
        <div className="flex items-center gap-3 border-b border-borde px-4 py-3">
          <h2 className="flex-1 text-lg font-semibold">Filtros</h2>
          <button type="button" onClick={() => cambiar({ ...SIN_FILTROS, orden: f.orden })} className="px-2 py-1 text-sm text-coral-oscuro underline">Limpiar</button>
          <button type="button" onClick={cerrar} aria-label="Cerrar filtros" className="grid size-9 place-items-center rounded-full border border-borde text-xl leading-none">×</button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4">
          <section>
            <h3 className={TITULO}>Qué tiene y qué le falta</h3>
            <ul className="divide-y divide-borde">
              {DATOS.map((d) => (
                <li key={d.v} role="radiogroup" aria-label={d.t} className="flex items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1 text-sm leading-tight">{d.t}</span>
                  <span className="flex shrink-0 overflow-hidden rounded-full border border-borde text-sm">
                    {([[undefined, "Todos"], ["con", "Con"], ["sin", "Sin"]] as const).map(([v, t]) => {
                      const puesto = f.datos[d.v] === v;
                      return (
                        <button key={t} type="button" role="radio" aria-checked={puesto} onClick={() => cambiar(conDato(f, d.v, v))}
                          className={`px-3 py-1.5 ${!puesto ? "bg-white" : v ? "bg-coral text-white" : "bg-slate-200"}`}>{t}</button>
                      );
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <Tildes titulo="Estado en la tienda" opciones={ESTADOS} puestos={f.estados} cambiar={(estados) => cambiar({ ...f, estados })}
            nota="Si filtrás y no elegís ninguno, los archivados no aparecen." />
          <Tildes titulo="Disponibilidad" opciones={DISPONIBILIDADES} puestos={f.disponibilidad} cambiar={(disponibilidad) => cambiar({ ...f, disponibilidad })} />

          <section>
            <h3 className={TITULO}>Categoría, marca y proveedor</h3>
            <div className="divide-y divide-borde border-y border-borde">
              {LISTAS.map((l) => (
                <ListaParaElegir key={l.v} titulo={l.t} opciones={nombres[l.v]} eleccion={f.listas[l.v] ?? { ids: [], menos: false }} cambiar={(e) => cambiar(conLista(f, l.v, e))} />
              ))}
            </div>
          </section>

          <section>
            <h3 className={TITULO}>Precio de venta</h3>
            <div className="grid grid-cols-2 gap-2">
              <Monto rotulo="Desde $" valor={f.precio.desde} cambiar={(desde) => cambiar(conPrecio(f, { ...f.precio, desde }))} />
              <Monto rotulo="Hasta $" valor={f.precio.hasta} cambiar={(hasta) => cambiar(conPrecio(f, { ...f.precio, hasta }))} />
            </div>
          </section>

          {RANGOS.map(({ v, t }) => {
            const r = f.fechas[v] ?? {};
            const poner = (n: { desde?: string; hasta?: string }) => cambiar({ ...f, fechas: { ...f.fechas, [v]: n.desde || n.hasta ? n : undefined } });
            return (
              <section key={v} role="group" aria-label={t}>
                <h3 className={TITULO}>{t}</h3>
                <div className="grid grid-cols-2 gap-2">
                  {(["desde", "hasta"] as const).map((k) => (
                    <label key={k} className="min-w-0 text-sm">
                      <span className="text-suave">{k === "desde" ? "Desde" : "Hasta"}</span>
                      <input type="date" value={r[k] ?? ""} onChange={(e) => poner({ ...r, [k]: e.target.value || undefined })} className="campo min-w-0" />
                    </label>
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {([["Hoy", 0], ["Últimos 7 días", 6], ["Últimos 30 días", 29]] as const).map(([texto, dias]) => (
                    <button key={texto} type="button" onClick={() => poner({ desde: diaArgentino(dias) })} className={`chip ${r.desde === diaArgentino(dias) && !r.hasta ? "chip-activo" : ""}`}>{texto}</button>
                  ))}
                </div>
              </section>
            );
          })}

          <label className="block">
            <span className={`block ${TITULO}`}>Ordenar por</span>
            <select value={f.orden} onChange={(e) => cambiar({ ...f, orden: e.target.value as Orden })} className="campo">
              {ORDENES.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}
            </select>
          </label>
        </div>

        <div className="border-t border-borde p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={cerrar} className="btn-primario w-full py-3">
            {cargando ? "Buscando…" : total === 0 ? "Ningún artículo cumple todo" : `Ver ${total.toLocaleString("es-AR")} artículo${total === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function Tildes<T extends string>({ titulo, opciones, puestos, cambiar, nota }: {
  titulo: string; opciones: { v: T; t: string }[]; puestos: T[]; cambiar: (v: T[]) => void; nota?: string;
}) {
  return (
    <section role="group" aria-label={titulo}>
      <h3 className={TITULO}>{titulo}</h3>
      {opciones.map((o) => (
        <label key={o.v} className="flex items-center gap-3 py-1.5 text-sm">
          <input type="checkbox" checked={puestos.includes(o.v)} className="size-5 accent-coral"
            onChange={(e) => cambiar(opciones.map((x) => x.v).filter((v) => (v === o.v ? e.target.checked : puestos.includes(v))))} />
          {o.t}
        </label>
      ))}
      {nota && <p className="text-xs text-suave">{nota}</p>}
    </section>
  );
}

function ListaParaElegir({ titulo, opciones, eleccion, cambiar }: {
  titulo: string; opciones: { id: number; nombre: string }[]; eleccion: Eleccion; cambiar: (e: Eleccion) => void;
}) {
  const [abierta, setAbierta] = useState(false);
  const [busca, setBusca] = useState("");
  // recién al elegir alguna se puede guardar en los filtros; hasta entonces se recuerda acá
  const [menos, setMenos] = useState(eleccion.menos);
  const alReves = eleccion.ids.length ? eleccion.menos : menos;
  const visibles = opciones.filter((o) => normalizar(o.nombre).includes(normalizar(busca.trim())));
  const elegidos = opciones.filter((o) => eleccion.ids.includes(o.id)).map((o) => o.nombre);
  return (
    <div role="group" aria-label={titulo}>
      <button type="button" aria-expanded={abierta} onClick={() => setAbierta(!abierta)} className="flex w-full items-center gap-3 py-3 text-left text-sm">
        <span className="shrink-0 font-medium">{titulo}</span>
        <span className={`min-w-0 flex-1 truncate text-right ${elegidos.length ? "text-coral-oscuro" : "text-suave"}`}>{elegidos.length ? `${alReves ? "Menos " : ""}${elegidos.join(", ")}` : "Todas las opciones"}</span>
        <span aria-hidden className={`transition ${abierta ? "rotate-90" : ""}`}>›</span>
      </button>
      {abierta && (
        <div className="space-y-2 pb-3">
          <div className="flex gap-4 text-sm">
            {([[false, "Solo estas"], [true, "Todas menos estas"]] as const).map(([v, t]) => (
              <label key={t} className="flex items-center gap-2 py-1">
                <input type="radio" name={`modo-${titulo}`} checked={alReves === v} onChange={() => { setMenos(v); cambiar({ ...eleccion, menos: v }); }} className="size-4 accent-coral" />{t}
              </label>
            ))}
          </div>
          {opciones.length > 8 && <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={`Buscar ${titulo.toLowerCase()}`} aria-label={`Buscar ${titulo.toLowerCase()}`} className="campo" />}
          <div className="max-h-64 overflow-y-auto rounded-xl border border-borde px-3">
            {visibles.map((o) => (
              <label key={o.id} className="flex items-center gap-3 py-2 text-sm">
                <input type="checkbox" checked={eleccion.ids.includes(o.id)} className="size-5 shrink-0 accent-coral"
                  onChange={(e) => cambiar({ menos: alReves, ids: e.target.checked ? [...eleccion.ids, o.id] : eleccion.ids.filter((x) => x !== o.id) })} />
                {o.nombre}
              </label>
            ))}
            {!visibles.length && <p className="py-3 text-sm text-suave">No hay ninguna con ese nombre.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function Monto({ rotulo, valor, cambiar }: { rotulo: string; valor: number | undefined; cambiar: (v: number | undefined) => void }) {
  return (
    <label className="min-w-0 text-sm">
      <span className="text-suave">{rotulo}</span>
      <input inputMode="numeric" value={valor === undefined ? "" : valor.toLocaleString("es-AR")} className="campo"
        onChange={(e) => { const n = e.target.value.replace(/\D/g, "").slice(0, 9); cambiar(n ? Number(n) : undefined); }} />
    </label>
  );
}

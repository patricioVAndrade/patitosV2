"use client";
import { useAlturaRecordada, useRecordado } from "@/componentes/panel/recordar";
import { useMemo, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { mensajeError } from "@/lib/errores";
import { limpio, marcaParecida } from "@/lib/parecidos";

type MarcaConCantidad = { id: number; nombre: string; cantidad: number };

/** Junta en grupos las marcas que parecen la misma escrita distinto. */
function gruposParecidos(marcas: MarcaConCantidad[]): MarcaConCantidad[][] {
  const padre = new Map<number, number>(marcas.map((m) => [m.id, m.id]));
  const raiz = (x: number): number => (padre.get(x) === x ? x : raiz(padre.get(x)!));
  for (let i = 0; i < marcas.length; i++)
    for (let j = i + 1; j < marcas.length; j++)
      if (marcaParecida(marcas[i]!.nombre, marcas[j]!.nombre)) padre.set(raiz(marcas[i]!.id), raiz(marcas[j]!.id));
  const grupos = new Map<number, MarcaConCantidad[]>();
  for (const m of marcas) grupos.set(raiz(m.id), [...(grupos.get(raiz(m.id)) ?? []), m]);
  return [...grupos.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => b.cantidad - a.cantidad));
}

/**
 * Marcas: las que se pueden elegir al cargar un artículo. Acá se cargan las nuevas (avisando si
 * ya hay una parecida) y se unen las repetidas (los artículos pasan a la que queda).
 */
export default function PaginaMarcas() {
  const supabase = supabaseNavegador();
  const { avisar, confirmar } = usePanel();
  const [nueva, setNueva] = useState("");
  const [buscar, setBuscar] = useRecordado("marcas.buscar", "");
  const [elegidas, setElegidas] = useState<Set<number>>(new Set());
  const [destino, setDestino] = useState<number | "">("");
  const [ocupado, setOcupado] = useState(false);

  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabase.from("marcas").select("id,nombre,productos(count)").order("nombre");
    if (error) throw error;
    return ((data ?? []) as unknown as { id: number; nombre: string; productos: { count: number }[] }[])
      .map((m) => ({ id: m.id, nombre: m.nombre, cantidad: m.productos[0]?.count ?? 0 }));
  });
  const marcas = useMemo(() => datos ?? [], [datos]);
  const grupos = useMemo(() => gruposParecidos(marcas), [marcas]);
  const parecidasANueva = nueva.trim() ? marcas.filter((m) => marcaParecida(m.nombre, nueva) || limpio(m.nombre) === limpio(nueva)) : [];
  const exacta = marcas.find((m) => limpio(m.nombre) === limpio(nueva));
  const filtradas = marcas.filter((m) => !buscar.trim() || limpio(m.nombre).includes(limpio(buscar)));

  async function crear() {
    const t = nueva.trim().toUpperCase();
    if (t.length < 2 || exacta) return;
    if (parecidasANueva.length && !await confirmar(`Ya hay marcas parecidas: ${parecidasANueva.map((m) => m.nombre).join(", ")}.\n¿Seguro que «${t}» es otra marca?`)) return;
    const { error } = await supabase.from("marcas").insert({ nombre: t, slug: "" });
    if (error) return avisar(mensajeError(error), "error");
    avisar(`Marca «${t}» cargada ✔ Ya se puede elegir en los artículos.`);
    setNueva("");
    recargar();
  }

  async function unir(queda: number, sobran: number[]) {
    const q = marcas.find((m) => m.id === queda)!;
    const s = marcas.filter((m) => sobran.includes(m.id));
    const arts = s.reduce((n, m) => n + m.cantidad, 0);
    if (!await confirmar(`¿Unir ${s.map((m) => `«${m.nombre}»`).join(", ")} en «${q.nombre}»?\n\n${arts} ${arts === 1 ? "artículo pasa" : "artículos pasan"} a «${q.nombre}» y ${s.length === 1 ? "esa marca se borra" : "esas marcas se borran"}. No se puede deshacer.`)) return;
    setOcupado(true);
    const { data, error } = await supabase.rpc("unir_marcas", { p_destino: queda, p_origenes: sobran });
    setOcupado(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(`Listo: ${data} ${data === 1 ? "artículo pasó" : "artículos pasaron"} a «${q.nombre}» ✔`);
    setElegidas(new Set()); setDestino("");
    recargar();
  }

  async function renombrar(m: MarcaConCantidad) {
    const t = prompt(`Nuevo nombre para «${m.nombre}»:`, m.nombre)?.trim().toUpperCase();
    if (!t || t === m.nombre) return;
    const igual = marcas.find((x) => x.id !== m.id && limpio(x.nombre) === limpio(t));
    if (igual) return avisar(`Ya existe «${igual.nombre}»: en vez de renombrar, unilas.`, "error");
    const { error } = await supabase.from("marcas").update({ nombre: t }).eq("id", m.id);
    if (error) return avisar(mensajeError(error), "error");
    recargar();
  }

  if (error && !datos) return <ErrorCarga error={error} reintentar={recargar} />;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Marcas</h1>
        <p className="text-sm text-suave">Al cargar un artículo, la marca se elige de esta lista. Las nuevas se cargan acá, así no quedan repetidas escritas distinto.</p>
      </div>

      <section className="tarjeta space-y-2 p-4">
        <h2 className="font-semibold">Cargar una marca nueva</h2>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); crear(); }}>
          <input value={nueva} onChange={(e) => setNueva(e.target.value)} className="campo min-w-0 flex-1 uppercase" placeholder="Nombre de la marca" aria-label="Nombre de la marca nueva" />
          <button className="btn-primario" disabled={nueva.trim().length < 2 || !!exacta}>Agregar</button>
        </form>
        {exacta ? (
          <p className="text-sm text-amber-800">Ya existe: «{exacta.nombre}».</p>
        ) : !!parecidasANueva.length && (
          <p className="text-sm text-amber-800">Ojo, ya hay parecidas: {parecidasANueva.map((m) => `«${m.nombre}»`).join(", ")}. ¿No es alguna de esas?</p>
        )}
      </section>

      {!!grupos.length && (
        <section className="tarjeta space-y-3 border-amber-300 p-4" data-testid="marcas-parecidas">
          <div>
            <h2 className="font-semibold">Parecen la misma marca</h2>
            <p className="text-sm text-suave">Elegí cuál queda; los artículos de las otras pasan a esa.</p>
          </div>
          {grupos.map((g) => <GrupoParecido key={g.map((m) => m.id).join("-")} grupo={g} ocupado={ocupado} alUnir={unir} />)}
        </section>
      )}

      <section className="tarjeta space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Todas las marcas ({marcas.length})</h2>
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} className="campo w-full sm:w-56" placeholder="Buscar marca" aria-label="Buscar marca" />
        </div>
        {elegidas.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-crema p-2 text-sm" data-testid="unir-elegidas">
            <span>Unir {elegidas.size} {elegidas.size === 1 ? "marca" : "marcas"} en:</span>
            <select className="campo w-auto min-w-40 flex-1" value={destino} onChange={(e) => setDestino(e.target.value ? Number(e.target.value) : "")} aria-label="Marca que queda">
              <option value="">Elegí la que queda…</option>
              {marcas.filter((m) => !elegidas.has(m.id)).map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
            </select>
            <button className="btn-primario" disabled={!destino || ocupado} onClick={() => destino && unir(destino, [...elegidas])}>Unir</button>
            <button className="btn-claro" onClick={() => setElegidas(new Set())}>Cancelar</button>
          </div>
        )}
        <ul className="divide-y divide-borde">
          {filtradas.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-2">
              <input type="checkbox" className="size-4 accent-coral" aria-label={`Elegir ${m.nombre} para unir`} checked={elegidas.has(m.id)}
                onChange={(e) => setElegidas((s) => { const n = new Set(s); if (e.target.checked) n.add(m.id); else n.delete(m.id); return n; })} />
              <span className="min-w-0 flex-1 font-medium">{m.nombre}</span>
              <span className="text-sm text-suave">{m.cantidad} {m.cantidad === 1 ? "artículo" : "artículos"}</span>
              <button className="text-sm text-suave underline underline-offset-2" onClick={() => renombrar(m)}>Cambiar nombre</button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function GrupoParecido({ grupo, ocupado, alUnir }: { grupo: MarcaConCantidad[]; ocupado: boolean; alUnir: (queda: number, sobran: number[]) => void }) {
  const [queda, setQueda] = useState(grupo[0]!.id);
  return (
    <div className="rounded-xl border border-borde p-3">
      <ul className="space-y-1" role="radiogroup" aria-label="Cuál queda">
        {grupo.map((m) => (
          <li key={m.id}>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" className="size-4 accent-coral" checked={queda === m.id} onChange={() => setQueda(m.id)} />
              <span className="font-medium">{m.nombre}</span>
              <span className="text-suave">· {m.cantidad} {m.cantidad === 1 ? "artículo" : "artículos"}</span>
              {queda === m.id && <span className="rounded-full bg-green-100 px-2 text-xs text-green-800">queda</span>}
            </label>
          </li>
        ))}
      </ul>
      <button className="btn-primario mt-2 w-full sm:w-auto" disabled={ocupado} onClick={() => alUnir(queda, grupo.filter((m) => m.id !== queda).map((m) => m.id))}>
        Unir en «{grupo.find((m) => m.id === queda)?.nombre}»
      </button>
    </div>
  );
}

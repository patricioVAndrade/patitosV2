"use client";
import Link from "next/link";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { mensajeError } from "@/lib/errores";
import { fechaHora } from "@/lib/formato";
import type { NotaArticulo } from "@/lib/supabase/database.types";
import { usePanel } from "./ContextoPanel";
import { useCargar } from "./useCargar";

export const LARGO_NOTA = 1000;

/** Una nota con sus botones: Listo (o Volver a abrir) y Editar. */
export function Nota({ nota, recargar }: { nota: NotaArticulo; recargar: () => Promise<void> }) {
  const { avisar } = usePanel();
  const [editando, setEditando] = useState<string | null>(null);
  const [ocupada, setOcupada] = useState(false);
  const lista = nota.lista_en !== null;

  async function cambiar(cambios: Partial<Pick<NotaArticulo, "texto" | "lista_en">>) {
    setOcupada(true);
    const { error } = await supabaseNavegador().from("notas_articulo").update(cambios).eq("id", nota.id);
    if (error) avisar(mensajeError(error), "error");
    else { setEditando(null); await recargar(); }
    setOcupada(false);
  }

  if (editando !== null) {
    return (
      <div className="space-y-2">
        <textarea value={editando} onChange={(e) => setEditando(e.target.value)} rows={3} maxLength={LARGO_NOTA} aria-label="Editar nota" className="campo" autoFocus />
        <div className="flex gap-2">
          <button type="button" className="btn-claro flex-1 py-1.5 text-sm" onClick={() => setEditando(null)}>Cancelar</button>
          <button type="button" className="btn-primario flex-1 py-1.5 text-sm" disabled={ocupada || !editando.trim()} onClick={() => cambiar({ texto: editando.trim() })}>Guardar nota</button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2" data-testid="nota">
      <div className="min-w-0 flex-1">
        <p className={`whitespace-pre-wrap break-words ${lista ? "text-suave line-through" : ""}`}>{nota.texto}</p>
        <p className="text-xs text-suave">{fechaHora(nota.creado)}</p>
      </div>
      {!lista && <button type="button" className="btn-claro shrink-0 px-3 py-1 text-xs" disabled={ocupada} onClick={() => setEditando(nota.texto)}>Editar</button>}
      <button type="button" className="btn-claro shrink-0 px-3 py-1 text-xs" disabled={ocupada} onClick={() => cambiar({ lista_en: lista ? null : new Date().toISOString() })}>
        {lista ? "Volver a abrir" : "Listo ✔"}
      </button>
    </div>
  );
}

/**
 * Las notas pendientes de un artículo, arriba de su ficha. Lo escrito lo tiene la ficha (`texto`): si se toca
 * «Guardar cambios» sin haber tocado «Agregar nota», también se guarda.
 */
export function NotasArticulo({ productoId, texto, alEscribir, version }: { productoId: string | null; texto: string; alEscribir: (t: string) => void; version: number }) {
  const { avisar } = usePanel();
  const [abierto, setAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const { datos: notas, error, recargar } = useCargar(async () => {
    if (!productoId) return [];
    const { data, error } = await supabaseNavegador().from("notas_articulo").select("*").eq("producto_id", productoId).is("lista_en", null).order("creado", { ascending: false });
    if (error) throw error;
    return data;
  }, [productoId, version]);

  async function agregar() {
    if (!productoId || !texto.trim()) return;
    setGuardando(true);
    const { error } = await supabaseNavegador().from("notas_articulo").insert({ producto_id: productoId, texto: texto.trim() });
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    alEscribir("");
    setAbierto(false);
    avisar("Nota guardada ✔");
    await recargar();
  }

  const escribiendo = abierto || texto !== "";
  return (
    <section aria-label="Notas internas" data-testid="notas" className={notas?.length || escribiendo ? "space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm" : ""}>
      {(!!notas?.length || escribiendo) && (
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-semibold">📝 Mis notas <span className="font-normal text-suave">(solo las ves vos)</span></h2>
          <Link href="/panel/notas" className="shrink-0 text-xs underline">Ver todas</Link>
        </div>
      )}
      {!!error && <p className="text-sm text-red-700">No se pudieron cargar las notas.</p>}
      {notas?.map((n) => <Nota key={n.id} nota={n} recargar={recargar} />)}
      {escribiendo ? (
        <div className="space-y-2">
          <textarea value={texto} onChange={(e) => alEscribir(e.target.value)} rows={2} maxLength={LARGO_NOTA} aria-label="Nota nueva" className="campo" autoFocus={abierto}
            placeholder="Ej: falta una caja, pedirle más al proveedor" />
          {productoId ? (
            <div className="flex gap-2">
              <button type="button" className="btn-claro flex-1 py-1.5" onClick={() => { alEscribir(""); setAbierto(false); }}>Cancelar</button>
              <button type="button" className="btn-primario flex-1 py-1.5" disabled={guardando || !texto.trim()} onClick={agregar}>{guardando ? "Guardando…" : "Agregar nota"}</button>
            </div>
          ) : <p className="text-xs text-suave">Se guarda junto con el artículo.</p>}
        </div>
      ) : (
        <button type="button" className="btn-claro w-full py-1.5 text-sm" onClick={() => setAbierto(true)}>📝 Agregar una nota interna</button>
      )}
    </section>
  );
}

"use client";
import { createContext, useCallback, useContext, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { ModalConfirmar } from "./ModalConfirmar";
import { registrar } from "@/lib/registro";
import type { Perfil } from "@/lib/supabase/database.types";

type TipoAviso = "ok" | "error" | "info";
interface Aviso { id: number; texto: string; tipo: TipoAviso }

const Ctx = createContext<{ perfil: Perfil; avisar: (texto: string, tipo?: TipoAviso) => void; confirmar: (texto: string) => Promise<boolean> } | null>(null);

export function ProveedorPanel({ perfil, children }: { perfil: Perfil; children: React.ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const avisar = useCallback((texto: string, tipo: TipoAviso = "ok") => {
    // cada aviso queda en el registro: los rojos como error y los demás como lo que se hizo
    registrar(supabaseNavegador(), tipo === "error"
      ? { nivel: "error", origen: "panel", evento: "aviso", mensaje: texto }
      : { nivel: "info", origen: "panel", evento: tipo === "ok" ? "accion" : "info", mensaje: texto });
    const id = Date.now() + Math.random();
    setAvisos((a) => [...a.slice(-2), { id, texto, tipo }]);
    setTimeout(() => setAvisos((a) => a.filter((x) => x.id !== id)), tipo === "error" ? 6000 : 2800);
  }, []);
  // La pregunta va en una ventana propia y no con window.confirm: en el celular el navegador puede tener
  // bloqueados esos carteles (después de varios seguidos, o abriendo la página desde otra app) y entonces
  // contesta «no» sin mostrar nada, como si el botón no anduviera.
  const [pregunta, setPregunta] = useState<{ texto: string; responder: (si: boolean) => void } | null>(null);
  const confirmar = useCallback((texto: string) => new Promise<boolean>((listo) => {
    setPregunta((anterior) => {
      anterior?.responder(false);
      return { texto, responder: listo };
    });
  }), []);
  const responder = useCallback((si: boolean) => { pregunta?.responder(si); setPregunta(null); }, [pregunta]);
  const cancelar = useCallback(() => responder(false), [responder]);
  return (
    <Ctx.Provider value={{ perfil, avisar, confirmar }}>
      {children}
      {pregunta && (
        <ModalConfirmar titulo="¿Seguimos?" textoConfirmar="Sí, seguir" alConfirmar={() => responder(true)} alCancelar={cancelar}>
          <p className="max-h-[50dvh] overflow-y-auto whitespace-pre-line">{pregunta.texto}</p>
        </ModalConfirmar>
      )}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6" aria-live="polite">
        {avisos.map((a) => (
          <div
            key={a.id}
            role={a.tipo === "error" ? "alert" : "status"}
            className={`pointer-events-auto max-w-md rounded-xl px-4 py-2 text-sm font-medium text-white shadow-lg ${a.tipo === "error" ? "bg-red-600" : a.tipo === "info" ? "bg-slate-700" : "bg-emerald-600"}`}
          >
            {a.texto}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function usePanel() {
  const c = useContext(Ctx);
  if (!c) throw new Error("usePanel fuera del panel");
  return c;
}

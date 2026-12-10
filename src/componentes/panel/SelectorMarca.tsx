"use client";
// Marca: se elige de las que ya están cargadas (las nuevas se cargan en «Marcas»).
// Mientras se escribe, muestra las que coinciden y avisa si es parecida a una que ya existe,
// para no terminar con «SEBIGUS», «SABIGUS» y «SBG» como marcas distintas.
import { useMemo, useState } from "react";
import { normalizar } from "@/lib/formato";
import { limpio, marcaParecida } from "@/lib/parecidos";

export type Marca = { id: number; nombre: string };

export function SelectorMarca({ id, marcas, valor, alCambiar, leida }: {
  id: string;
  marcas: Marca[];
  valor: number | null;
  alCambiar: (id: number | null) => void;
  /** Una marca escrita en otro lado (lista del proveedor) que todavía no está cargada. */
  leida?: string | null;
}) {
  const actual = marcas.find((m) => m.id === valor) ?? null;
  const [texto, setTexto] = useState(actual?.nombre ?? "");
  const [abierto, setAbierto] = useState(false);

  const t = limpio(texto);
  const coinciden = useMemo(() => {
    if (!t) return marcas.slice(0, 30);
    const empiezan = marcas.filter((m) => limpio(m.nombre).startsWith(t));
    const contienen = marcas.filter((m) => !empiezan.includes(m) && limpio(m.nombre).includes(t));
    const parecidas = marcas.filter((m) => !empiezan.includes(m) && !contienen.includes(m) && marcaParecida(m.nombre, texto));
    return [...empiezan, ...contienen, ...parecidas].slice(0, 30);
  }, [marcas, t, texto]);

  function elegir(m: Marca | null) {
    alCambiar(m?.id ?? null);
    setTexto(m?.nombre ?? "");
    setAbierto(false);
  }

  const escritaSinElegir = !!t && (!actual || normalizar(actual.nombre) !== normalizar(texto));
  const exacta = marcas.find((m) => limpio(m.nombre) === t);

  return (
    <div className="relative">
      <input
        id={id}
        role="combobox"
        aria-expanded={abierto}
        aria-controls={`${id}-lista`}
        aria-autocomplete="list"
        value={texto}
        onFocus={() => setAbierto(true)}
        onBlur={() => setTimeout(() => {
          setAbierto(false);
          // si escribió el nombre exacto, queda elegida; si no, vuelve a la que estaba
          if (exacta) elegir(exacta);
          else if (!t) elegir(null);
        }, 150)}
        onChange={(e) => { setTexto(e.target.value); setAbierto(true); if (!e.target.value.trim()) alCambiar(null); }}
        className={`campo uppercase ${escritaSinElegir && !exacta ? "border-amber-400" : ""}`}
        placeholder="Elegí la marca"
        autoComplete="off"
      />
      {abierto && (
        <ul id={`${id}-lista`} role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-xl border border-borde bg-white py-1 shadow-lg">
          {actual && <li><button type="button" className="w-full px-3 py-2 text-left text-sm text-suave hover:bg-crema" onMouseDown={() => elegir(null)}>Sin marca</button></li>}
          {coinciden.map((m) => (
            <li key={m.id} role="option" aria-selected={m.id === valor}>
              <button type="button" className={`w-full px-3 py-2 text-left text-sm hover:bg-crema ${m.id === valor ? "font-semibold text-coral" : ""}`} onMouseDown={() => elegir(m)}>
                {m.nombre}
                {!limpio(m.nombre).includes(t) && t && <span className="ml-2 text-xs text-amber-700">parecida</span>}
              </button>
            </li>
          ))}
          {!coinciden.length && <li className="px-3 py-2 text-sm text-suave">No hay ninguna marca así.</li>}
        </ul>
      )}
      {escritaSinElegir && !exacta && !abierto && (
        <p className="mt-1 text-xs text-amber-800">
          «{texto.toUpperCase()}» no está en la lista. Elegí una de la lista o cargala en{" "}
          <a href="/panel/marcas" target="_blank" rel="noopener" className="underline">Marcas ↗</a>.
        </p>
      )}
      {!valor && !texto && leida && (
        <p className="mt-1 text-xs text-suave">La lista del proveedor dice «{leida}», que no está cargada como marca.</p>
      )}
    </div>
  );
}

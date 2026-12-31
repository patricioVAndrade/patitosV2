"use client";
import Link from "next/link";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { useCargar } from "@/componentes/panel/useCargar";
import { fechaDMA } from "@/lib/control";
import { mensajeError } from "@/lib/errores";
import { moneda, normalizar, urlFoto } from "@/lib/formato";
import { fechaLocal } from "@/lib/guardados";
import type { DeProveedor } from "@/lib/supabase/database.types";

/** Lo que está creciendo, lo que está de moda y lo que piden y no tenemos, con qué proveedor conocido lo tiene. */
export function EnAlza() {
  const { avisar } = usePanel();
  const [palabra, setPalabra] = useState("");
  const [nota, setNota] = useState("");
  const { datos: d, error, recargar } = useCargar(async () => {
    const { data, error } = await supabaseNavegador().rpc("en_alza");
    if (error) throw error;
    return data;
  });
  async function anotar(texto: string, n = "") {
    const p = texto.trim().toLowerCase();
    if (normalizar(p).length < 3) return avisar("Escribí al menos 3 letras", "error");
    const { error } = await supabaseNavegador().from("tendencias").upsert({ palabra: p, nota: n.trim() || null, hasta: fechaLocal(60) }, { onConflict: "palabra" });
    if (error) return avisar(mensajeError(error), "error");
    setPalabra(""); setNota("");
    avisar(`Anotado: «${p}» ✔`);
    recargar();
  }
  async function borrar(id: number) {
    const { error } = await supabaseNavegador().from("tendencias").delete().eq("id", id);
    if (error) return avisar(mensajeError(error), "error");
    recargar();
  }
  if (error) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!d) return <p className="text-suave">Cargando…</p>;
  return (
    <div className="grid gap-3 md:grid-cols-2 md:items-start" data-testid="en-alza">
      <section className="tarjeta p-3">
        <h2 className="font-semibold">Lo que está creciendo acá</h2>
        <p className="mb-2 text-sm text-suave">Últimos 14 días contra las 8 semanas anteriores.</p>
        {!d.crecen.length ? <p className="py-3 text-center text-suave">Nada se despegó de lo habitual.</p> : (
          <ul className="divide-y divide-borde">
            {d.crecen.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urlFoto(c.ruta_thumb)} alt="" loading="lazy" className="size-12 shrink-0 rounded-lg bg-crema object-contain" />
                <div className="min-w-0 flex-1 text-sm">
                  <Link href={`/panel/articulos/${c.id}`} className="line-clamp-1 font-medium hover:underline">{c.nombre}</Link>
                  <p className="text-suave">Vendidos: <strong className="text-tinta">{c.v14}</strong> (antes {quincena(c.v56)}) · En la web: <strong className="text-tinta">{c.w14}</strong> (antes {quincena(c.w56)})</p>
                  {c.disponibilidad !== "disponible" && <p className="text-red-700">Hoy figura como no disponible</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="tarjeta p-3">
        <h2 className="font-semibold">De moda</h2>
        <p className="mb-2 text-sm text-suave">Anotá un personaje o producto que esté pegando: suma en los pedidos por 60 días y se busca quién lo tiene.</p>
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); anotar(palabra, nota); }}>
          <div className="flex gap-2"><input className="campo min-w-0 flex-1" placeholder="Ej.: capibara" aria-label="Qué está de moda" maxLength={40} value={palabra} onChange={(e) => setPalabra(e.target.value)} /><button className="btn-primario" disabled={palabra.trim().length < 3}>Anotar</button></div>
          {palabra.trim().length >= 3 && <input className="campo" placeholder="Dónde lo viste (opcional)" aria-label="Dónde lo viste" maxLength={200} value={nota} onChange={(e) => setNota(e.target.value)} />}
        </form>
        <ul className="mt-2 divide-y divide-borde">
          {d.tendencias.map((t) => (
            <li key={t.id} className={`py-2.5 text-sm ${t.vigente ? "" : "opacity-60"}`}>
              <div className="flex items-start justify-between gap-2">
                <p><strong className="text-base">{t.palabra}</strong> <span className="text-suave">· {t.vigente ? `suma hasta el ${fechaDMA(t.hasta).slice(0, 5)}` : "ya no suma"}</span></p>
                <span className="flex shrink-0 gap-3">{!t.vigente && <button type="button" className="underline underline-offset-2" onClick={() => anotar(t.palabra, t.nota ?? "")}>Sigue de moda</button>}<button type="button" className="text-suave underline underline-offset-2" onClick={() => borrar(t.id)}>Quitar</button></span>
              </div>
              {t.nota && <p className="text-suave">{t.nota}</p>}
              <p className="mt-0.5">{t.tenemos ? <>Tenemos {t.tenemos} {t.tenemos === 1 ? "artículo" : "artículos"}.</> : "No tenemos ninguno."} {t.proveedores.length ? "Los proveedores tienen esto que no trajimos:" : "En las listas de los proveedores no aparece nada más."}</p>
              <Proveedores l={t.proveedores} />
            </li>
          ))}
        </ul>
      </section>

      <section className="tarjeta p-3 md:col-span-2">
        <h2 className="font-semibold">Lo que piden y no está en la web</h2>
        <p className="mb-2 text-sm text-suave">Lo que los chicos escribieron en las cartitas de los últimos 60 días.{d.no_encontrados > 0 && <> Además, <Link href="/panel/consultar" className="underline underline-offset-2">{d.no_encontrados} códigos</Link> se escanearon y no estaban cargados.</>}</p>
        {!d.piden.length ? <p className="py-3 text-center text-suave">Nada por ahora.</p> : (
          <ul className="grid gap-x-6 md:grid-cols-2">
            {d.piden.map((p) => (
              <li key={p.texto} className="border-b border-borde py-2 text-sm">
                <div className="flex items-baseline justify-between gap-2"><p><strong>{p.texto}</strong> <span className="text-suave">· {p.veces === 1 ? "1 vez" : `${p.veces} veces`}</span></p>{p.veces > 1 && <button type="button" className="shrink-0 text-coral-oscuro underline underline-offset-2" onClick={() => anotar(p.texto.slice(0, 40), "Lo piden en las cartitas")}>Es moda</button>}</div>
                {p.proveedores.length ? <Proveedores l={p.proveedores} /> : <p className="text-suave">No aparece en las listas de los proveedores.</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
const quincena = (n: number) => (n / 4).toLocaleString("es-AR", { maximumFractionDigits: 0 });

function Proveedores({ l }: { l: DeProveedor[] }) {
  if (!l.length) return null;
  return <ul className="mt-1 space-y-0.5">{l.map((x) => <li key={`${x.proveedor}-${x.codigo}`} className="flex gap-2 rounded-lg bg-crema px-2 py-1"><span className="min-w-0 flex-1">{x.nombre}</span><span className="shrink-0 text-right text-suave">{x.proveedor} · {x.codigo}{x.costo !== null && <><br />{moneda(x.costo)}</>}</span></li>)}</ul>;
}

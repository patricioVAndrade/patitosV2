// Hace una factura (o nota de crédito) de punta a punta. Solo servidor.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Comprobante, Database, Json } from "@/lib/supabase/database.types";
import { mensajeError } from "@/lib/errores";
import { hoyArgentina } from "@/lib/temporada";
import { cifrar, descifrar, ErrorArca, leerCredencial, type Credencial } from "./firma";
import { consultar, pedirPermiso, RespuestaError, SinRespuesta, solicitar, ultimoNumero, type Ambiente, type Autorizado, type Permiso, type Sesion } from "./servicio";

type Base = SupabaseClient<Database>;

/** El certificado y la clave de Cloudflare. El de prueba puede llevar su propia clave o usar la misma. */
export async function credencial(a: Ambiente): Promise<Credencial> {
  const cert = a === "real" ? process.env.ARCA_CERTIFICADO : process.env.ARCA_CERTIFICADO_PRUEBA;
  const clave = (a === "prueba" && process.env.ARCA_CLAVE_PRIVADA_PRUEBA) || process.env.ARCA_CLAVE_PRIVADA;
  if (!cert?.trim() || !clave?.trim()) {
    throw new ErrorArca(`Falta cargar en Cloudflare ${!cert?.trim() ? `el certificado (${a === "real" ? "ARCA_CERTIFICADO" : "ARCA_CERTIFICADO_PRUEBA"})` : "la clave privada (ARCA_CLAVE_PRIVADA)"}.`);
  }
  return leerCredencial(cert, clave);
}

/** El permiso de ARCA dura 12 horas y no da dos seguidos: se guarda cifrado y se reusa. */
export async function abrirSesion(supabase: Base, ambiente: Ambiente, cuit: string, nuevo = false): Promise<Sesion> {
  const c = await credencial(ambiente);
  if (!nuevo) {
    const { data } = await supabase.rpc("arca_ticket", { p_ambiente: ambiente });
    const texto = data && await descifrar(data, c);
    if (texto) return { ambiente, cuit, permiso: JSON.parse(texto) as Permiso };
  }
  const permiso = await pedirPermiso(ambiente, c);
  const { error } = await supabase.rpc("arca_guardar_ticket", { p_ambiente: ambiente, p_cifrado: await cifrar(JSON.stringify(permiso), c), p_vence: permiso.vence });
  if (error) throw error;
  return { ambiente, cuit, permiso };
}

export type Resultado = { comprobante: Comprobante } | { error: string; estado: number; tecnico?: string };

export async function emitir(supabase: Base, pedido: Json): Promise<Resultado> {
  const { data: c, error } = await supabase.rpc("comprobante_iniciar", { p: pedido });
  if (error) return { error: mensajeError(error), estado: 400 };

  const guardar = async (a: Autorizado): Promise<Resultado> => {
    const { data, error } = await supabase.rpc("comprobante_emitido", { p_id: c.id, p_numero: a.numero, p_fecha: a.fecha, p_cae: a.cae, p_cae_vence: a.cae_vence });
    if (error) throw error;
    return { comprobante: data };
  };
  const fallo = async (mensaje: string, rechazado: boolean) => { await supabase.rpc("comprobante_fallo", { p_id: c.id, p_error: mensaje, p_rechazado: rechazado }); };

  let mandado = false;
  try {
    const s = await abrirSesion(supabase, c.ambiente, c.cuit);
    // Un intento anterior llegó a tener número: puede estar hecha en ARCA aunque no nos hayamos enterado.
    if (c.numero) {
      const hecha = await consultar(s, c.punto_venta, c.tipo, c.numero);
      if (hecha && hecha.importe === Number(c.importe) && hecha.doc_nro === String(Number(c.doc_nro))) return await guardar(hecha);
    }
    const numero = await ultimoNumero(s, c.punto_venta, c.tipo) + 1;
    const { error } = await supabase.rpc("comprobante_numerar", { p_id: c.id, p_numero: numero });
    if (error) throw new ErrorArca(mensajeError(error));
    mandado = true;
    return await guardar(await solicitar(s, { ...c, numero, importe: Number(c.importe), fecha: hoyArgentina() }));
  } catch (e) {
    const tecnico = (e as Error).message ?? String(e);
    if (e instanceof RespuestaError) {
      if (e.codigos.some((x) => x >= 600 && x <= 601)) { // permiso vencido o de otra configuración: el próximo intento pide otro
        await supabase.rpc("arca_guardar_ticket", { p_ambiente: c.ambiente, p_cifrado: "-", p_vence: new Date(0).toISOString() });
        await fallo(tecnico, false);
        return { error: `ARCA no aceptó el permiso: ${tecnico}`, estado: 502, tecnico };
      }
      const interno = e.codigos.some((x) => x >= 500 && x <= 502); // error de ellos: no se sabe si quedó hecha
      if (mandado && !interno) {
        await fallo(tecnico, true);
        return { error: `ARCA la rechazó: ${tecnico}`, estado: 422, tecnico };
      }
      await fallo(tecnico, false);
      return { error: `ARCA contestó con un error: ${tecnico}`, estado: 502, tecnico };
    }
    if (e instanceof ErrorArca) { await fallo(tecnico, false); return { error: tecnico, estado: 400, tecnico }; }
    await fallo(tecnico, false);
    const dudoso = mandado || c.numero;
    return {
      error: dudoso ? "ARCA no contestó y no sabemos si la factura salió. Tocá «Terminar»: primero se fija si ya está hecha, así no sale dos veces."
        : e instanceof SinRespuesta ? "ARCA no contesta en este momento. Probá de nuevo en un rato; no se hizo ninguna factura." : "No se pudo hacer la factura. Probá de nuevo.",
      estado: 502, tecnico,
    };
  }
}

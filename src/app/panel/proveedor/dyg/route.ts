// Consulta la web de DyG desde nuestro servidor (DyG no deja consultarla desde el navegador).
// Entra con el usuario del local (secretos DYG_USUARIO y DYG_CLAVE de Cloudflare: nunca en el código).
// Sólo para el personal. Body: { codigos: string[] }, { texto: string } o { textos: string[] } (varias búsquedas en la misma sesión).
import { NextResponse, type NextRequest } from "next/server";
import { supabaseServidor } from "@/lib/supabase/servidor";
import { registrarServidor } from "@/lib/registroServidor";
import { SesionDyg, codigoDyg, type ArticuloDyg } from "@/lib/proveedores/dyg";
import { secretoDyg as secreto } from "@/lib/proveedores/dygServidor";

const MAX_CODIGOS = 60;
const MAX_TEXTOS = 12;

export async function POST(req: NextRequest) {
  const supabase = await supabaseServidor();
  const { data: esStaff } = await supabase.rpc("es_staff");
  if (!esStaff) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const usuario = secreto("DYG_USUARIO"), clave = secreto("DYG_CLAVE");
  if (!usuario || !clave) {
    return NextResponse.json({ error: "Falta cargar el usuario y la contraseña de DyG en Cloudflare (DYG_USUARIO y DYG_CLAVE)" }, { status: 503 });
  }

  const cuerpo = (await req.json().catch(() => null)) as { codigos?: unknown; texto?: unknown; textos?: unknown } | null;
  const codigos = Array.isArray(cuerpo?.codigos)
    ? [...new Set(cuerpo.codigos.map((c) => codigoDyg(String(c))).filter(Boolean))].slice(0, MAX_CODIGOS)
    : [];
  const consulta = typeof cuerpo?.texto === "string" ? cuerpo.texto.replace(/\s+/g, " ").trim().slice(0, 60) : "";
  const textos = Array.isArray(cuerpo?.textos)
    ? [...new Set(cuerpo.textos.map((t) => String(t).replace(/\s+/g, " ").trim().slice(0, 60)).filter((t) => t.length >= 3))].slice(0, MAX_TEXTOS)
    : [];
  if (!codigos.length && consulta.length < 3 && !textos.length) return NextResponse.json({ error: "Nada para buscar" }, { status: 400 });

  const sesion = new SesionDyg();
  try {
    await sesion.entrar(usuario, clave);
  } catch (e) {
    await registrarServidor(supabase, { evento: "dyg", mensaje: `No se pudo entrar a la web de DyG: ${e instanceof Error ? e.message : e}`, detalle: e });
    return NextResponse.json({ error: `No se pudo entrar a la web de DyG: ${e instanceof Error ? e.message : e}` }, { status: 502 });
  }

  if (consulta) {
    try {
      return NextResponse.json({ articulos: (await sesion.buscar(consulta)).slice(0, 12) });
    } catch (e) {
      await registrarServidor(supabase, { evento: "dyg", mensaje: `DyG no respondió a una búsqueda: ${e instanceof Error ? e.message : e}`, detalle: { error: e, consulta } });
      return NextResponse.json({ error: `DyG no respondió: ${e instanceof Error ? e.message : e}` }, { status: 502 });
    }
  }

  if (textos.length) {
    const resultados: Record<string, ArticuloDyg[] | { error: string }> = {};
    let k = 0;
    await Promise.all(Array.from({ length: Math.min(3, textos.length) }, async () => {
      while (k < textos.length) {
        const t = textos[k++]!;
        try {
          resultados[t] = (await sesion.buscar(t)).slice(0, 50);
        } catch (e) {
          resultados[t] = { error: e instanceof Error ? e.message : String(e) };
        }
      }
    }));
    return NextResponse.json({ resultados });
  }

  // de a 3 a la vez, para no cargar su servidor
  const resultado: Record<string, ArticuloDyg | null | { error: string }> = {};
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(3, codigos.length) }, async () => {
    while (i < codigos.length) {
      const c = codigos[i++]!;
      try {
        resultado[c] = await sesion.articulo(c);
      } catch (e) {
        resultado[c] = { error: e instanceof Error ? e.message : String(e) };
      }
    }
  }));
  return NextResponse.json({ articulos: resultado });
}

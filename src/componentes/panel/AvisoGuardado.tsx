"use client";
import Link from "next/link";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";

/** «Hay 1 guardado para un cliente»: para no vender lo apartado. No dice para quién: esta pantalla la puede ver cualquiera. */
export function AvisoGuardado({ producto }: { producto: string }) {
  const { datos: n } = useCargar(async () => (await supabaseNavegador().rpc("guardados_de_producto", { p_producto: producto })).data, [producto]);
  if (!n) return null;
  return (
    <Link href="/panel/guardados" className="block rounded-xl bg-amber-100 px-3 py-2 text-sm font-medium text-amber-900" data-testid="aviso-guardado">
      🛍️ {n === 1 ? "Hay 1 guardado para un cliente" : `Hay ${n} guardados para clientes`}
    </Link>
  );
}

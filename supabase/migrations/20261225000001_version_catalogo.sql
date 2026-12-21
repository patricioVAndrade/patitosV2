-- =====================================================================
-- Versión del catálogo: cambia cada vez que se toca algo que muestra la tienda.
-- Cloudflare guarda las páginas de la tienda ya armadas junto con esta versión y las vuelve a armar
-- recién cuando cambia (ver cloudflare/worker.ts): así cada visita no arma la página de cero
-- (eso pasaba el límite de CPU del plan gratis) y lo que se carga en el panel sigue apareciendo enseguida.
-- =====================================================================

create table public.version_catalogo (
  id     boolean primary key default true check (id),
  cambio timestamptz not null default now()
);
insert into public.version_catalogo default values;
alter table public.version_catalogo enable row level security;  -- sin permisos: solo por las funciones

-- Una vez por sentencia (no por fila): un cambio masivo de precios es un solo aviso.
create function public.marcar_cambio_catalogo()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.version_catalogo set cambio = clock_timestamp();
  return null;
end $$;

do $$
declare t text;
begin
  -- todo lo que leen v_catalogo, v_categorias, v_marcas, v_producto, v_web y buscar_catalogo
  foreach t in array array['productos', 'imagenes', 'categorias', 'marcas', 'etiquetas', 'producto_etiquetas', 'tarjetas', 'config'] loop
    execute format('create trigger cambio_catalogo after insert or update or delete or truncate on public.%I
                    for each statement execute function public.marcar_cambio_catalogo()', t);
  end loop;
end $$;

-- La versión: el último cambio y el día (los «¡Nuevo!» vencen por fecha).
create function public.version_catalogo()
returns text language sql stable security definer set search_path = '' as $$
  select extract(epoch from v.cambio)::bigint::text || '-' ||
         to_char((now() at time zone 'America/Argentina/Buenos_Aires')::date, 'YYYYMMDD')
    from public.version_catalogo v
$$;
revoke all on function public.version_catalogo() from public;
grant execute on function public.version_catalogo() to anon, authenticated;
revoke all on function public.marcar_cambio_catalogo() from public;

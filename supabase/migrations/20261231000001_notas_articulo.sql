-- Notas internas de cada artículo («falta una rueda», «pedirle más al proveedor»): recordatorios de quien las escribe.
-- Cada uno ve solo las suyas; ni la tienda ni el resto del personal las leen. Van en su propia tabla (y no en
-- productos_privado, que lee todo el personal) y sin el trigger «auditar», para que el texto no quede en el historial.
-- No se borran: se marcan como listas y se pueden volver a abrir.

create table public.notas_articulo (
  id           bigint generated always as identity primary key,
  producto_id  uuid not null references public.productos(id) on delete cascade,
  texto        text not null check (char_length(btrim(texto)) between 1 and 1000),
  creado       timestamptz not null default now(),
  creado_por   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  lista_en     timestamptz                       -- null = pendiente
);
create index notas_articulo_producto on public.notas_articulo (producto_id);
create index notas_articulo_de on public.notas_articulo (creado_por, creado desc);

alter table public.notas_articulo enable row level security;
revoke all on public.notas_articulo from anon, authenticated;
create policy notas_propias on public.notas_articulo for all to authenticated
  using (public.es_staff() and creado_por = (select auth.uid()))
  with check (public.es_staff() and creado_por = (select auth.uid()));
grant select, insert (producto_id, texto), update (texto, lista_en) on public.notas_articulo to authenticated;

-- Al unir dos repetidos, las notas (de todos) pasan al artículo que queda.
create function public.mover_notas_al_unir()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.notas_articulo set producto_id = new.unido_a where producto_id = new.id;
  return null;
end $$;
revoke all on function public.mover_notas_al_unir() from public, anon, authenticated;
create trigger mover_notas after update of unido_a on public.productos
  for each row when (new.unido_a is not null and new.unido_a is distinct from old.unido_a)
  execute function public.mover_notas_al_unir();

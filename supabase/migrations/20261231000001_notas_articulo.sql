-- Notas internas de cada artículo («falta una rueda», «pedirle más al proveedor»), compartidas entre el personal
-- como si fueran un ticket: cualquiera las escribe, cualquiera la toma y cualquiera la resuelve. La tienda no las lee.
-- No se borran: se resuelven y se pueden volver a abrir.
-- Se escriben directo; tomarlas y resolverlas va por cambiar_nota, para que quede siempre quién lo hizo.

create table public.notas_articulo (
  id           bigint generated always as identity primary key,
  producto_id  uuid not null references public.productos(id) on delete cascade,
  texto        text not null check (char_length(btrim(texto)) between 1 and 1000),
  creado       timestamptz not null default now(),
  creado_por   uuid default auth.uid() references auth.users(id) on delete set null,
  tomada_en    timestamptz,                      -- null = no la tomó nadie
  tomada_por   uuid references auth.users(id) on delete set null,
  resuelta_en  timestamptz,                      -- null = pendiente
  resuelta_por uuid references auth.users(id) on delete set null
);
create index notas_articulo_producto on public.notas_articulo (producto_id);
create index notas_articulo_pendientes on public.notas_articulo (creado desc) where resuelta_en is null;
create index notas_articulo_resueltas on public.notas_articulo (resuelta_en desc) where resuelta_en is not null;

alter table public.notas_articulo enable row level security;
revoke all on public.notas_articulo from anon, authenticated;
create policy notas_leer on public.notas_articulo for select to authenticated using (public.es_staff());
create policy notas_escribir on public.notas_articulo for insert to authenticated with check (public.es_staff());
-- el texto lo corrige solo quien la escribió
create policy notas_corregir on public.notas_articulo for update to authenticated
  using (public.es_staff() and creado_por = (select auth.uid()))
  with check (public.es_staff() and creado_por = (select auth.uid()));
grant select, insert (producto_id, texto), update (texto) on public.notas_articulo to authenticated;

-- Las notas con los nombres (una empleada no puede leer los perfiles de los demás). Pendientes: todas, primero la más
-- nueva; resueltas: las últimas 100. Con p_producto, solo las de ese artículo.
create function public.notas_lista(p_resueltas boolean default false, p_producto uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', n.id, 'producto_id', n.producto_id, 'sku', p.sku, 'nombre', p.nombre, 'ruta_thumb', img.ruta_thumb,
             'texto', n.texto, 'creado', n.creado, 'creado_por', n.creado_por, 'escribio', coalesce(nullif(a.nombre, ''), a.email),
             'tomada_en', n.tomada_en, 'tomada_por', n.tomada_por, 'tomo', coalesce(nullif(t.nombre, ''), t.email),
             'resuelta_en', n.resuelta_en, 'resolvio', coalesce(nullif(r.nombre, ''), r.email))
           order by n.resuelta_en desc nulls first, n.creado desc, n.id desc)
      from (select * from public.notas_articulo
             where (resuelta_en is not null) = coalesce(p_resueltas, false)
               and (p_producto is null or producto_id = p_producto)
             order by resuelta_en desc nulls first
             limit case when p_resueltas then 100 end) n
      join public.productos p on p.id = n.producto_id
      left join lateral (select m.ruta_thumb from public.imagenes m
                          where m.producto_id = n.producto_id order by m.orden, m.creado limit 1) img on true
      left join public.perfiles a on a.id = n.creado_por
      left join public.perfiles t on t.id = n.tomada_por
      left join public.perfiles r on r.id = n.resuelta_por), '[]'::jsonb);
end $$;

-- p_accion: tomar | soltar | resolver | reabrir. Resolver puede cualquiera, aunque la haya tomado otro.
create function public.cambiar_nota(p_id bigint, p_accion text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if p_accion = 'tomar' then
    update public.notas_articulo set tomada_en = now(), tomada_por = auth.uid()
     where id = p_id and resuelta_en is null and tomada_en is null;
  elsif p_accion = 'soltar' then
    update public.notas_articulo set tomada_en = null, tomada_por = null
     where id = p_id and resuelta_en is null and tomada_por = auth.uid();
  elsif p_accion = 'resolver' then
    update public.notas_articulo set resuelta_en = now(), resuelta_por = auth.uid()
     where id = p_id and resuelta_en is null;
  elsif p_accion = 'reabrir' then
    update public.notas_articulo set resuelta_en = null, resuelta_por = null, tomada_en = null, tomada_por = null
     where id = p_id and resuelta_en is not null;
  else
    raise exception 'Acción desconocida' using errcode = '22023';
  end if;
  if not found then
    raise exception 'Otra persona ya tomó o cambió esa nota' using errcode = 'P0002';
  end if;
end $$;

revoke all on function public.notas_lista(boolean, uuid), public.cambiar_nota(bigint, text) from public, anon;
grant execute on function public.notas_lista(boolean, uuid), public.cambiar_nota(bigint, text) to authenticated;

-- Al unir dos repetidos, las notas pasan al artículo que queda.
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

-- Guardados: artículos apartados para un cliente que los pasa a buscar en otro momento.
--  · guardados: para quién, teléfono, nota, hasta cuándo se guarda y si ya está pago.
--  · guardado_items: qué se guardó, con el precio de ese momento (lo que se le dijo al cliente).
-- No se borran: se entregan o se cancelan, y se pueden volver a abrir. No cambian el stock ni lo que se ve en la web.
-- Las tablas se leen siendo del personal y se escriben solo con estas funciones.

create table public.guardados (
  id           bigint generated always as identity primary key,
  nombre       text not null check (char_length(btrim(nombre)) between 2 and 80),   -- el cliente
  telefono     text check (char_length(telefono) <= 30),
  nota         text check (char_length(nota) <= 300),
  hasta        date,                             -- null = sin fecha
  pagado       boolean not null default false,   -- ya se cobró: al retirar solo se entrega
  fiado        boolean not null default false,   -- se «cobró» anotándolo en la cuenta de fiados (la plata se debe allá)
  fotos        text[] not null default '{}' check (cardinality(fotos) <= 4),   -- rutas en el bucket privado «guardados»
  estado       text not null default 'guardado' check (estado in ('guardado', 'entregado', 'cancelado')),
  creado       timestamptz not null default now(),
  creado_por   uuid default auth.uid() references auth.users(id) on delete set null,
  cerrado_en   timestamptz,
  cerrado_por  uuid references auth.users(id) on delete set null,
  check ((estado = 'guardado') = (cerrado_en is null))
);
create index guardados_abiertos on public.guardados (hasta) where estado = 'guardado';
create index guardados_cerrados on public.guardados (cerrado_en desc) where estado <> 'guardado';

create table public.guardado_items (
  id           bigint generated always as identity primary key,
  guardado_id  bigint not null references public.guardados(id) on delete cascade,
  producto_id  uuid references public.productos(id) on delete set null,   -- null = «varios», sin código
  sku          text,
  nombre       text not null check (char_length(btrim(nombre)) between 1 and 200),
  precio       numeric(12,2) check (precio >= 0),                          -- unitario, de lista; null = sin precio cargado
  precio_fecha timestamptz not null default now(),                         -- de cuándo es ese precio
  cantidad     integer not null check (cantidad between 1 and 999)
);
create index guardado_items_guardado on public.guardado_items (guardado_id);
create index guardado_items_producto on public.guardado_items (producto_id);

alter table public.guardados enable row level security;
alter table public.guardado_items enable row level security;
revoke all on public.guardados, public.guardado_items from anon, authenticated;
create policy guardados_leer on public.guardados for select to authenticated using (public.es_staff());
create policy guardado_items_leer on public.guardado_items for select to authenticated using (public.es_staff());
grant select on public.guardados, public.guardado_items to authenticated;

-- Las fotos de lo guardado: bucket privado, solo para el personal
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('guardados', 'guardados', false, 1048576, array['image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg'];
create policy guardados_fotos_ver    on storage.objects for select to authenticated using (bucket_id = 'guardados' and public.es_staff());
create policy guardados_fotos_subir  on storage.objects for insert to authenticated with check (bucket_id = 'guardados' and public.es_staff());
create policy guardados_fotos_borrar on storage.objects for delete to authenticated using (bucket_id = 'guardados' and public.es_staff());

create trigger auditar after insert or update on public.guardados for each row execute function public.auditar();

-- Los abiertos (primero lo que vence antes) o los últimos 100 cerrados
create function public.guardados_lista(p_cerrados boolean default false)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', g.id, 'nombre', g.nombre, 'telefono', g.telefono, 'nota', g.nota, 'hasta', g.hasta,
             'pagado', g.pagado, 'fiado', g.fiado, 'fotos', to_jsonb(g.fotos), 'estado', g.estado, 'creado', g.creado, 'cerrado_en', g.cerrado_en,
             'quien', coalesce(nullif(a.nombre, ''), a.email), 'cerro', coalesce(nullif(c.nombre, ''), c.email),
             'items', (
               select jsonb_agg(jsonb_build_object(
                        'id', i.id, 'producto_id', i.producto_id, 'sku', i.sku, 'nombre', i.nombre,
                        'precio', i.precio, 'precio_fecha', i.precio_fecha, 'cantidad', i.cantidad, 'precio_hoy', p.precio, 'ruta_thumb', img.ruta_thumb)
                      order by i.id)
                 from public.guardado_items i
                 left join public.productos p on p.id = i.producto_id
                 left join lateral (select m.ruta_thumb from public.imagenes m
                                     where m.producto_id = i.producto_id order by m.orden, m.creado limit 1) img on true
                where i.guardado_id = g.id))
           order by g.cerrado_en desc nulls first, g.hasta nulls last, g.creado, g.id)
      from (select * from public.guardados
             where (estado <> 'guardado') = coalesce(p_cerrados, false)
             order by cerrado_en desc nulls first
             limit case when p_cerrados then 100 end) g
      left join public.perfiles a on a.id = g.creado_por
      left join public.perfiles c on c.id = g.cerrado_por), '[]'::jsonb);
end $$;

-- Para el aviso del Inicio: cuántos hay, cuántos se retiran hoy y cuántos pasaron la fecha
create function public.guardados_resumen()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return (select jsonb_build_object('abiertos', count(*), 'hoy', count(*) filter (where hasta = v_hoy),
                                    'vencidos', count(*) filter (where hasta < v_hoy))
            from public.guardados where estado = 'guardado');
end $$;

-- Cuántas unidades de un artículo están guardadas (aviso en Consultar y Cobrar, sin decir para quién)
create function public.guardados_de_producto(p_producto uuid)
returns integer language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return (select coalesce(sum(i.cantidad), 0)::int
            from public.guardado_items i join public.guardados g on g.id = i.guardado_id
           where i.producto_id = p_producto and g.estado = 'guardado');
end $$;

-- p: {id?, nombre, telefono, nota, hasta, pagado, fotos: [rutas], items: [{producto_id, nombre, precio, cantidad}]}
create function public.guardar_guardado(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id     bigint := nullif(p ->> 'id', '')::bigint;
  v_nombre text := btrim(regexp_replace(coalesce(p ->> 'nombre', ''), '\s+', ' ', 'g'));
  v_items  jsonb := p -> 'items';
  v_fotos  text[];
  v_antes  jsonb := '[]';
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if char_length(v_nombre) not between 2 and 80 then
    raise exception 'Escribí para quién es' using errcode = '22023';
  end if;
  if jsonb_typeof(v_items) is distinct from 'array' or jsonb_array_length(v_items) not between 1 and 200 then
    raise exception 'Agregá al menos un artículo' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_items) x
              where jsonb_typeof(x) <> 'object'
                 or coalesce((x ->> 'precio')::numeric, 0) < 0
                 or coalesce((x ->> 'cantidad')::int, 0) not between 1 and 999
                 or char_length(btrim(coalesce(x ->> 'nombre', ''))) = 0) then
    raise exception 'Hay un renglón con precio o cantidad inválida' using errcode = '22023';
  end if;

  if jsonb_typeof(p -> 'fotos') = 'array' then
    v_fotos := array(select jsonb_array_elements_text(p -> 'fotos'));
    if cardinality(v_fotos) > 4 or exists (select 1 from unnest(v_fotos) f where f !~ '^\d{4}-\d{2}/[0-9a-f-]{36}\.jpg$') then
      raise exception 'Se pueden guardar hasta 4 fotos' using errcode = '22023';
    end if;
  end if;

  if v_id is null then
    insert into public.guardados (nombre, telefono, nota, hasta, pagado, fotos)
    values (v_nombre, nullif(btrim(p ->> 'telefono'), ''), nullif(btrim(p ->> 'nota'), ''),
            nullif(p ->> 'hasta', '')::date, coalesce((p ->> 'pagado')::boolean, false), coalesce(v_fotos, '{}'))
    returning id into v_id;
  else
    update public.guardados
       set nombre = v_nombre, telefono = nullif(btrim(p ->> 'telefono'), ''), nota = nullif(btrim(p ->> 'nota'), ''),
           hasta = nullif(p ->> 'hasta', '')::date, pagado = coalesce((p ->> 'pagado')::boolean, pagado), fotos = coalesce(v_fotos, fotos),
           fiado = fiado and coalesce((p ->> 'pagado')::boolean, pagado)
     where id = v_id and estado = 'guardado';
    if not found then
      raise exception 'Ese guardado no existe o ya se cerró' using errcode = 'P0002';
    end if;
    -- el que sigue con el mismo precio conserva la fecha de ese precio
    select coalesce(jsonb_agg(to_jsonb(i)), '[]') into v_antes from public.guardado_items i where i.guardado_id = v_id;
    delete from public.guardado_items where guardado_id = v_id;
  end if;

  insert into public.guardado_items (guardado_id, producto_id, sku, nombre, precio, cantidad, precio_fecha)
  select v_id, pr.id, pr.sku, left(btrim(x.valor ->> 'nombre'), 200), round((x.valor ->> 'precio')::numeric, 2), (x.valor ->> 'cantidad')::int,
         coalesce((select min((a ->> 'precio_fecha')::timestamptz) from jsonb_array_elements(v_antes) a
                    where (a ->> 'producto_id') is not distinct from nullif(x.valor ->> 'producto_id', '')
                      and a ->> 'nombre' = left(btrim(x.valor ->> 'nombre'), 200)
                      and (a ->> 'precio')::numeric is not distinct from round((x.valor ->> 'precio')::numeric, 2)), now())
    from jsonb_array_elements(v_items) with ordinality x(valor, orden)
    left join public.productos pr on pr.id = nullif(x.valor ->> 'producto_id', '')::uuid
   order by x.orden;
  return v_id;
end $$;

-- p_accion: pagado | no_pagado | entregado | cancelado | reabrir.  Desde Cobrar: p_pagado = ya se cobró;
-- p_fiado = la venta quedó anotada en fiados
create function public.cambiar_guardado(p_id bigint, p_accion text, p_pagado boolean default false, p_fiado boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if p_accion in ('pagado', 'no_pagado') then
    update public.guardados set pagado = (p_accion = 'pagado'), fiado = (p_accion = 'pagado' and coalesce(p_fiado, false)) where id = p_id and estado = 'guardado';
  elsif p_accion in ('entregado', 'cancelado') then
    update public.guardados
       set estado = p_accion, cerrado_en = now(), cerrado_por = auth.uid(), pagado = pagado or coalesce(p_pagado, false), fiado = fiado or coalesce(p_fiado, false)
     where id = p_id and estado = 'guardado';
  elsif p_accion = 'reabrir' then
    update public.guardados set estado = 'guardado', cerrado_en = null, cerrado_por = null
     where id = p_id and estado <> 'guardado';
  else
    raise exception 'Acción desconocida' using errcode = '22023';
  end if;
  if not found then
    raise exception 'Ese guardado no existe o ya cambió: actualizá la pantalla' using errcode = 'P0002';
  end if;
end $$;

-- Pasa lo guardado (que todavía no se cobró) al precio que tiene hoy cada artículo. Lo que no tiene código queda igual.
create function public.actualizar_precios_guardado(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  perform 1 from public.guardados where id = p_id and estado = 'guardado' and not pagado for update;
  if not found then
    raise exception 'Ese guardado no existe o ya se cobró' using errcode = 'P0002';
  end if;
  update public.guardado_items i set precio = p.precio, precio_fecha = now()
    from public.productos p
   where i.guardado_id = p_id and p.id = i.producto_id and p.precio is not null;
end $$;

revoke all on function public.guardados_lista(boolean), public.guardados_resumen(), public.guardados_de_producto(uuid),
  public.guardar_guardado(jsonb), public.cambiar_guardado(bigint, text, boolean, boolean), public.actualizar_precios_guardado(bigint) from public, anon;
grant execute on function public.guardados_lista(boolean), public.guardados_resumen(), public.guardados_de_producto(uuid),
  public.guardar_guardado(jsonb), public.cambiar_guardado(bigint, text, boolean, boolean), public.actualizar_precios_guardado(bigint) to authenticated;

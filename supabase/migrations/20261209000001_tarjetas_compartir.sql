-- Vista previa de los links (la imagen que aparece al pegar el link de un artículo en
-- WhatsApp, Facebook, Instagram, etc.).
--  · La "tarjeta" es un JPG de 1200×630 con la foto del artículo y el logo. Se dibuja en el
--    navegador del panel (como la imagen para compartir) y se guarda en Storage: tarjetas/…
--  · No lleva precio: los aumentos en lote la dejarían vieja.
--  · La "firma" dice con qué foto se hizo: si cambia la foto principal, queda pendiente de rehacer.

create table public.tarjetas (
  producto_id uuid primary key references public.productos(id) on delete cascade,
  ruta        text not null check (ruta ~ '^tarjetas/[0-9a-f-]{36}-[0-9a-f]{8}\.jpg$'),
  firma       text not null,
  creada      timestamptz not null default now()
);
alter table public.tarjetas enable row level security;
revoke all on public.tarjetas from anon;
create policy tarjetas_staff on public.tarjetas for all to authenticated
  using (public.es_staff()) with check (public.es_staff());

-- Firma de la tarjeta: cambia si cambia la foto principal (o el diseño: subir la "v1")
create or replace function public.firma_tarjeta(p_ruta_full text)
returns text language sql immutable set search_path = '' as $$
  select md5('tarjeta-v1|' || p_ruta_full)
$$;

-- Artículos con foto a los que les falta la tarjeta o la tienen vieja.
-- p_ids: solo esos (después de guardar uno); null = todos. Primero los publicados más recientes.
create or replace function public.tarjetas_pendientes(p_ids uuid[] default null, p_limite integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return (
    with base as (
      select p.id, p.sku, p.estado, p.actualizado, img.ruta_full,
             public.firma_tarjeta(img.ruta_full) as firma
        from public.productos p
        join lateral (
          select i.ruta_full from public.imagenes i
           where i.producto_id = p.id order by i.orden, i.creado limit 1
        ) img on true
       where p.estado <> 'archivado'
         and (p_ids is null or p.id = any (p_ids))
    ), pendientes as (
      select b.* from base b
        left join public.tarjetas t on t.producto_id = b.id
       where t.firma is distinct from b.firma
    )
    select jsonb_build_object(
      'total', (select count(*) from pendientes),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.id, 'sku', x.sku, 'ruta_full', x.ruta_full, 'firma', x.firma))
          from (select * from pendientes
                 order by (estado = 'publicado') desc, actualizado desc
                 limit greatest(1, least(coalesce(p_limite, 30), 200))) x
      ), '[]'::jsonb))
  );
end $$;

-- p_datos: [{"id", "ruta", "firma"}, …]. Devuelve las tarjetas viejas que quedaron sin uso,
-- para borrarlas de Storage.
create or replace function public.guardar_tarjetas(p_datos jsonb)
returns text[] language plpgsql security invoker set search_path = '' as $$
declare
  v_viejas text[];
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select coalesce(array_agg(t.ruta), '{}') into v_viejas
    from public.tarjetas t
    join jsonb_array_elements(coalesce(p_datos, '[]'::jsonb)) x on (x ->> 'id')::uuid = t.producto_id
   where t.ruta <> x ->> 'ruta';
  insert into public.tarjetas (producto_id, ruta, firma)
  select (x ->> 'id')::uuid, x ->> 'ruta', x ->> 'firma'
    from jsonb_array_elements(coalesce(p_datos, '[]'::jsonb)) x
  on conflict (producto_id) do update set ruta = excluded.ruta, firma = excluded.firma, creada = now();
  return v_viejas;
end $$;

-- La ficha pública suma la tarjeta (al final, para no cambiar las columnas que ya había)
create or replace view public.v_producto with (security_barrier = true) as
select
  v.*,
  p.descripcion,
  p.variantes,
  coalesce((
    select jsonb_agg(jsonb_build_object('thumb', i.ruta_thumb, 'full', i.ruta_full, 'ancho', i.ancho, 'alto', i.alto)
                     order by i.orden, i.creado)
    from public.imagenes i where i.producto_id = p.id), '[]'::jsonb) as imagenes,
  coalesce((
    select jsonb_agg(e.nombre order by e.nombre)
    from public.producto_etiquetas pe join public.etiquetas e on e.id = pe.etiqueta_id and e.visible
    where pe.producto_id = p.id), '[]'::jsonb) as etiquetas,
  (select t.ruta from public.tarjetas t where t.producto_id = p.id) as tarjeta
from public.v_catalogo v
join public.productos p on p.id = v.id;

revoke all on function public.tarjetas_pendientes(uuid[], integer) from public, anon;
revoke all on function public.guardar_tarjetas(jsonb) from public, anon;
grant execute on function public.tarjetas_pendientes(uuid[], integer), public.guardar_tarjetas(jsonb) to authenticated;

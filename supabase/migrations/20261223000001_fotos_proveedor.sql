-- Aviso de fotos nuevas en la web del proveedor: los artículos sin foto se revisan una vez por día contra
-- la web de Coronel (lo hace el panel, desde el navegador: el servicio de Coronel está en una IP que los
-- servidores de Cloudflare no pueden pedir) y se anota cuáles ya tienen foto allá.

create table public.fotos_proveedor (
  producto_id  uuid primary key references public.productos(id) on delete cascade,
  codigo       text not null,
  fotos        text[] not null,
  encontrado   timestamptz not null default now(),
  descartado   boolean not null default false     -- «no la quiero»: no se vuelve a avisar
);
alter table public.fotos_proveedor enable row level security;
revoke all on public.fotos_proveedor from anon;
grant select on public.fotos_proveedor to authenticated;
create policy fotos_proveedor_staff on public.fotos_proveedor for select to authenticated using (public.es_staff());

-- Cuándo se hizo cada revisión periódica (por ahora sólo «fotos_coronel»)
create table public.revisiones_periodicas (
  clave  text primary key,
  fecha  timestamptz not null default now()
);
alter table public.revisiones_periodicas enable row level security;
revoke all on public.revisiones_periodicas from anon;
grant select on public.revisiones_periodicas to authenticated;
create policy revisiones_periodicas_staff on public.revisiones_periodicas for select to authenticated using (public.es_staff());

-- Los artículos sin ninguna foto (no archivados) con sus códigos: los que hay que buscar en la web
create or replace function public.sin_foto_para_revisar()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'codigos', (select jsonb_agg(c.codigo) from public.codigos c where c.producto_id = p.id)))
      from public.productos p
     where p.estado <> 'archivado'
       and not exists (select 1 from public.imagenes i where i.producto_id = p.id)
       and exists (select 1 from public.codigos c where c.producto_id = p.id)
  ), '[]'::jsonb);
end $$;
revoke all on function public.sin_foto_para_revisar() from public, anon;
grant execute on function public.sin_foto_para_revisar() to authenticated;

-- Guarda una revisión: p_revisados = los que se miraron; p_encontrados = [{producto_id, codigo, fotos}]
-- de esos, los que tienen foto en la web. Devuelve cuántos son nuevos (no estaban anotados).
create or replace function public.guardar_revision_fotos(p_revisados uuid[], p_encontrados jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_nuevos integer;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if jsonb_typeof(p_encontrados) <> 'array' or coalesce(array_length(p_revisados, 1), 0) > 5000 then
    raise exception 'Datos inválidos' using errcode = '22023';
  end if;
  -- los que se revisaron y ya no tienen foto allá (o se la sacaron): se borran
  delete from public.fotos_proveedor f
   where f.producto_id = any(p_revisados)
     and not exists (select 1 from jsonb_array_elements(p_encontrados) e where (e ->> 'producto_id')::uuid = f.producto_id);
  with filas as (
    select (e ->> 'producto_id')::uuid as producto_id, left(e ->> 'codigo', 40) as codigo,
           (select coalesce(array_agg(left(u, 300)), '{}') from (select jsonb_array_elements_text(e -> 'fotos') limit 6) x(u)
             where u ~ '^https://imgcoronel\.dyndns\.org(:\d+)?/') as fotos
      from jsonb_array_elements(p_encontrados) e
  ),
  puestas as (
    insert into public.fotos_proveedor (producto_id, codigo, fotos)
    select f.producto_id, f.codigo, f.fotos from filas f
     where cardinality(f.fotos) > 0 and exists (select 1 from public.productos p where p.id = f.producto_id)
    on conflict (producto_id) do update set codigo = excluded.codigo, fotos = excluded.fotos  -- descartado y encontrado quedan
    returning (xmax = 0) as nueva
  )
  select count(*) filter (where nueva) into v_nuevos from puestas;
  -- los que vinieron sin ninguna foto válida: como si no estuvieran
  delete from public.fotos_proveedor f using jsonb_array_elements(p_encontrados) e
   where f.producto_id = (e ->> 'producto_id')::uuid
     and not exists (select 1 from jsonb_array_elements_text(e -> 'fotos') u(u) where u ~ '^https://imgcoronel\.dyndns\.org(:\d+)?/');
  insert into public.revisiones_periodicas (clave, fecha) values ('fotos_coronel', now())
  on conflict (clave) do update set fecha = excluded.fecha;
  return v_nuevos;
end $$;
revoke all on function public.guardar_revision_fotos(uuid[], jsonb) from public, anon;
grant execute on function public.guardar_revision_fotos(uuid[], jsonb) to authenticated;

-- Los que siguen sin foto acá y tienen foto en la web (sin los descartados), y cuándo fue la última revisión
create or replace function public.fotos_disponibles()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'revisado', (select fecha from public.revisiones_periodicas where clave = 'fotos_coronel'),
    'articulos', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'sku', p.sku, 'nombre', p.nombre, 'estado', p.estado,
                                          'codigo', f.codigo, 'fotos', f.fotos, 'encontrado', f.encontrado)
                       order by f.encontrado desc, p.nombre)
        from public.fotos_proveedor f
        join public.productos p on p.id = f.producto_id
       where not f.descartado and p.estado <> 'archivado'
         and not exists (select 1 from public.imagenes i where i.producto_id = p.id)
    ), '[]'::jsonb));
end $$;
revoke all on function public.fotos_disponibles() from public, anon;
grant execute on function public.fotos_disponibles() to authenticated;

-- «No la quiero»: deja de avisar por ese artículo
create or replace function public.descartar_foto_proveedor(p_producto uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  update public.fotos_proveedor set descartado = true where producto_id = p_producto;
end $$;
revoke all on function public.descartar_foto_proveedor(uuid) from public, anon;
grant execute on function public.descartar_foto_proveedor(uuid) to authenticated;

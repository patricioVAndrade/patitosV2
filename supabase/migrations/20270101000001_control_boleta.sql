-- Controlar boleta: lo que llega se escanea contra lo que dice la factura, y lo que falta queda anotado con pruebas.
--  · factura_renglones: qué artículos trae cada factura cargada y cuántos (antes solo se guardaban los totales).
--  · controles: un control de mercadería, de una factura o de varias del mismo envío. Se puede dejar y seguir después.
--  · control_lecturas: cada unidad contada, con hora y quién. No se borran: si alguien se equivoca, se anulan. Es la
--    prueba de que se controló.
-- Lo que falta = lo que dice la factura menos lo que se escaneó. No cambia el stock ni lo que se ve en la web.
-- Las tablas se leen siendo del personal y se escriben solo con estas funciones.

create table public.factura_renglones (
  id           bigint generated always as identity primary key,
  factura_id   bigint not null references public.facturas_cargadas(id) on delete cascade,
  producto_id  uuid references public.productos(id) on delete set null,   -- null = no se pudo saber qué artículo es
  codigo       text,                                                      -- el del proveedor, como vino en la factura
  descripcion  text not null check (char_length(btrim(descripcion)) between 1 and 300),
  cantidad     integer not null check (cantidad between 1 and 99999),
  costo        numeric(12,2) check (costo >= 0)
);
create index factura_renglones_factura on public.factura_renglones (factura_id);
create index factura_renglones_producto on public.factura_renglones (producto_id);

create table public.controles (
  id           bigint generated always as identity primary key,
  proveedor_id smallint not null references public.proveedores(id),
  recibido     date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,   -- cuándo llegó
  bultos_dice  smallint check (bultos_dice between 0 and 999),     -- cajas que dice el remito
  bultos       smallint check (bultos between 0 and 999),          -- cajas que llegaron
  nota         text check (char_length(nota) <= 500),
  fotos        text[] not null default '{}' check (cardinality(fotos) <= 8),   -- rutas en el bucket privado «controles»
  creado       timestamptz not null default now(),
  creado_por   uuid default auth.uid() references auth.users(id) on delete set null,
  cerrado_en   timestamptz,                                        -- null = sin terminar
  cerrado_por  uuid references auth.users(id) on delete set null
);
create index controles_creado on public.controles (creado desc);

-- Una factura se controla una sola vez
create table public.control_facturas (
  factura_id  bigint primary key references public.facturas_cargadas(id) on delete cascade,
  control_id  bigint not null references public.controles(id) on delete cascade
);
create index control_facturas_control on public.control_facturas (control_id);

create table public.control_lecturas (
  id           bigint generated always as identity primary key,
  control_id   bigint not null references public.controles(id) on delete cascade,
  producto_id  uuid references public.productos(id) on delete set null,
  renglon_id   bigint references public.factura_renglones(id) on delete cascade,   -- para los renglones sin artículo
  codigo       text check (char_length(codigo) <= 60),                             -- lo que se escaneó; null = a mano
  cantidad     integer not null check (cantidad between 1 and 9999),
  fallado      boolean not null default false,
  ya_contada   boolean not null default false,                                     -- la falla se vio después de escanearlo: no suma otra unidad
  nota         text check (char_length(nota) <= 300),                              -- qué falla tiene
  fecha        timestamptz not null default now(),
  usuario_id   uuid default auth.uid() references auth.users(id) on delete set null,
  anulada_en   timestamptz,
  anulada_por  uuid references auth.users(id) on delete set null,
  check (producto_id is not null or renglon_id is not null or codigo is not null)
);
create index control_lecturas_control on public.control_lecturas (control_id, id desc);

do $$ declare t text; begin
  foreach t in array array['factura_renglones', 'controles', 'control_facturas', 'control_lecturas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.es_staff())', t || '_leer', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
create trigger auditar after insert or update on public.controles for each row execute function public.auditar();

-- Fotos de las cajas y de la etiqueta del transporte: bucket privado, solo para el personal
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('controles', 'controles', false, 1048576, array['image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg'];
create policy controles_fotos_ver    on storage.objects for select to authenticated using (bucket_id = 'controles' and public.es_staff());
create policy controles_fotos_subir  on storage.objects for insert to authenticated with check (bucket_id = 'controles' and public.es_staff());
create policy controles_fotos_borrar on storage.objects for delete to authenticated using (bucket_id = 'controles' and public.es_staff());

-- ------------------------------------------------------------------ los renglones de la factura
-- La pantalla de facturas la llama después de cargar_factura, cuando ya sabe qué artículo es cada renglón.
-- p_renglones: [{"producto_id": uuid | null, "codigo", "descripcion", "cantidad", "costo"}]
create function public.guardar_renglones_factura(p_factura bigint, p_renglones jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  perform 1 from public.facturas_cargadas where id = p_factura for update;
  if not found then
    raise exception 'Esa factura no existe' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.factura_renglones where factura_id = p_factura) then
    raise exception 'Los renglones de esa factura ya estaban guardados' using errcode = '22023';
  end if;
  if jsonb_typeof(p_renglones) is distinct from 'array' or jsonb_array_length(p_renglones) not between 1 and 2000 then
    raise exception 'La factura no tiene renglones' using errcode = '22023';
  end if;
  insert into public.factura_renglones (factura_id, producto_id, codigo, descripcion, cantidad, costo)
  select p_factura, pr.id, nullif(upper(regexp_replace(coalesce(x.v ->> 'codigo', ''), '\s+', '', 'g')), ''),
         left(coalesce(nullif(btrim(x.v ->> 'descripcion'), ''), pr.nombre, 'Sin nombre'), 300),
         greatest(1, round((x.v ->> 'cantidad')::numeric)::int), nullif(x.v ->> 'costo', '')::numeric
    from jsonb_array_elements(p_renglones) with ordinality x(v, orden)
    left join public.productos pr on pr.id = nullif(x.v ->> 'producto_id', '')::uuid
   where coalesce((x.v ->> 'cantidad')::numeric, 0) > 0
   order by x.orden;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- cargar_factura: igual que antes, y además devuelve el id de la factura (para guardarle los renglones)
create or replace function public.cargar_factura(p_datos jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_prov     smallint := (p_datos ->> 'proveedor_id')::smallint;
  v_x        jsonb;
  v_cod      text;
  v_res      jsonb;
  v_creados  jsonb := '[]'::jsonb;
  v_dueno    record;
  v_nv       integer := 0;
  v_nc       integer := 0;
  v_nb       integer := 0;
  v_cb       text;
  v_cods     jsonb;
  v_factura  bigint;
begin
  if not public.es_staff() then
    raise exception 'No tenés permiso para cargar artículos.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.proveedores where id = v_prov) then
    raise exception 'Proveedor desconocido.' using errcode = '22023';
  end if;

  -- Nuevos: ocultos (borrador) hasta que tengan foto y se publiquen
  for v_x in select * from jsonb_array_elements(coalesce(p_datos -> 'crear', '[]'::jsonb)) loop
    v_cod := upper(regexp_replace(coalesce(v_x ->> 'codigo', ''), '\s+', '', 'g'));
    v_cb := regexp_replace(coalesce(v_x ->> 'barras', ''), '\D', '', 'g');
    v_cods := case when v_cod = '' then '[]'::jsonb
                   else jsonb_build_array(jsonb_build_object('codigo', v_cod, 'tipo', 'proveedor', 'proveedor_id', v_prov)) end;
    -- el código de barras solo si no es de otro artículo
    if char_length(v_cb) between 8 and 14 and v_cb <> v_cod
       and not exists (select 1 from public.codigos c where c.codigo = v_cb) then
      v_cods := v_cods || jsonb_build_array(jsonb_build_object('codigo', v_cb, 'tipo', 'barras'));
      v_nb := v_nb + 1;
    end if;
    v_res := public.guardar_producto(jsonb_build_object(
      'nombre', btrim(v_x ->> 'nombre'),
      'categoria_id', v_x -> 'categoria_id',
      'marca_id', coalesce(v_x ->> 'marca_id', ''),
      'proveedor_id', v_prov,
      'precio', coalesce(v_x ->> 'precio', ''),
      'costo', coalesce(v_x ->> 'costo', ''),
      'estado', 'borrador',
      'codigos', v_cods));
    v_creados := v_creados || jsonb_build_object('id', v_res -> 'id', 'sku', v_res -> 'sku', 'nombre', btrim(v_x ->> 'nombre'));
  end loop;

  -- "Es este": el artículo ya estaba cargado sin el código del proveedor
  for v_x in select * from jsonb_array_elements(coalesce(p_datos -> 'vincular', '[]'::jsonb)) loop
    v_cod := upper(regexp_replace(coalesce(v_x ->> 'codigo', ''), '\s+', '', 'g'));
    continue when v_cod = '';
    select p.sku, p.nombre into v_dueno
      from public.codigos c join public.productos p on p.id = c.producto_id
     where c.codigo = v_cod and c.producto_id <> (v_x ->> 'producto_id')::uuid;
    if found then
      raise exception 'El código % ya pertenece a "%" (%).', v_cod, v_dueno.nombre, v_dueno.sku using errcode = '23505';
    end if;
    insert into public.codigos (codigo, producto_id, tipo, proveedor_id)
    values (v_cod, (v_x ->> 'producto_id')::uuid, 'proveedor', v_prov)
    on conflict (codigo) do nothing;
    update public.productos set proveedor_id = v_prov
     where id = (v_x ->> 'producto_id')::uuid and proveedor_id is null;
    if nullif(v_x ->> 'costo', '') is not null then
      insert into public.productos_privado (producto_id, costo)
      values ((v_x ->> 'producto_id')::uuid, (v_x ->> 'costo')::numeric)
      on conflict (producto_id) do update set costo = excluded.costo
        where public.productos_privado.costo is distinct from excluded.costo;
    end if;
    v_nv := v_nv + 1;
  end loop;

  -- Costos (y precio, si se pidió) de los que ya teníamos
  for v_x in select * from jsonb_array_elements(coalesce(p_datos -> 'costos', '[]'::jsonb)) loop
    insert into public.productos_privado (producto_id, costo)
    values ((v_x ->> 'producto_id')::uuid, (v_x ->> 'costo')::numeric)
    on conflict (producto_id) do update set costo = excluded.costo
      where public.productos_privado.costo is distinct from excluded.costo;
    if nullif(v_x ->> 'precio', '') is not null then
      update public.productos set precio = (v_x ->> 'precio')::numeric
       where id = (v_x ->> 'producto_id')::uuid and precio is distinct from (v_x ->> 'precio')::numeric;
    end if;
    v_nc := v_nc + 1;
  end loop;

  -- Códigos de barras para los que ya teníamos (si el código no es de otro artículo)
  for v_x in select * from jsonb_array_elements(coalesce(p_datos -> 'barras', '[]'::jsonb)) loop
    v_cb := regexp_replace(coalesce(v_x ->> 'codigo', ''), '\D', '', 'g');
    continue when char_length(v_cb) not between 8 and 14;
    insert into public.codigos (codigo, producto_id, tipo)
    values (v_cb, (v_x ->> 'producto_id')::uuid, 'barras')
    on conflict (codigo) do nothing;
    if found then v_nb := v_nb + 1; end if;
  end loop;

  insert into public.facturas_cargadas (proveedor_id, numero, renglones, creados, vinculados, costos, total)
  values (v_prov, nullif(btrim(p_datos ->> 'numero'), ''), coalesce((p_datos ->> 'renglones')::integer, 0),
          jsonb_array_length(v_creados), v_nv, v_nc, nullif(p_datos ->> 'total', '')::numeric)
  returning id into v_factura;

  return jsonb_build_object('creados', v_creados, 'vinculados', v_nv, 'costos', v_nc, 'barras', v_nb, 'factura_id', v_factura);
end $$;

-- ------------------------------------------------------------------ ver un control
-- Los renglones juntos por artículo (el mismo puede venir en dos facturas), con lo que ya se contó. `llego` incluye los
-- fallados. Lo que no estaba en ninguna factura sale en «de_mas».
create function public.control_ver(p_id bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return (
    with lect as (
      select coalesce(l.producto_id::text, 'r' || l.renglon_id) as clave, l.producto_id,
             coalesce(sum(l.cantidad) filter (where not l.ya_contada), 0)::int as llego, coalesce(sum(l.cantidad) filter (where l.fallado), 0)::int as fallados,
             string_agg(distinct l.nota, ' · ') filter (where l.fallado) as falla, max(l.id) as ultima
        from public.control_lecturas l
       where l.control_id = p_id and l.anulada_en is null and (l.producto_id is not null or l.renglon_id is not null)
       group by 1, 2
    ),
    pedido as (
      select coalesce(r.producto_id::text, 'r' || r.id) as clave, r.producto_id, min(r.id) as orden,
             case when r.producto_id is null then min(r.id) end as renglon_id,
             string_agg(distinct r.codigo, ' / ') as codigo, min(r.descripcion) as descripcion, sum(r.cantidad)::int as pedida,
             max(r.costo) as costo,
             jsonb_agg(jsonb_build_object('numero', f.numero, 'cantidad', r.cantidad) order by r.id) as facturas
        from public.control_facturas cf
        join public.factura_renglones r on r.factura_id = cf.factura_id
        join public.facturas_cargadas f on f.id = cf.factura_id
       where cf.control_id = p_id
       group by 1, r.producto_id
    )
    select jsonb_build_object(
      'id', c.id, 'proveedor', pv.nombre, 'recibido', c.recibido, 'bultos_dice', c.bultos_dice, 'bultos', c.bultos, 'nota', c.nota,
      'fotos', to_jsonb(c.fotos), 'creado', c.creado, 'abrio', coalesce(nullif(a.nombre, ''), a.email),
      'cerrado_en', c.cerrado_en, 'cerro', coalesce(nullif(z.nombre, ''), z.email),
      'facturas', (select jsonb_agg(jsonb_build_object('id', f.id, 'numero', f.numero, 'fecha', f.fecha) order by f.id)
                     from public.control_facturas cf join public.facturas_cargadas f on f.id = cf.factura_id where cf.control_id = c.id),
      'contaron', coalesce((select jsonb_agg(distinct coalesce(nullif(u.nombre, ''), u.email))
                     from public.control_lecturas l join public.perfiles u on u.id = l.usuario_id where l.control_id = c.id and l.anulada_en is null), '[]'::jsonb),
      'primera', (select min(fecha) from public.control_lecturas where control_id = c.id and anulada_en is null),
      'ultima', (select max(fecha) from public.control_lecturas where control_id = c.id and anulada_en is null),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'clave', p.clave, 'producto_id', p.producto_id, 'renglon_id', p.renglon_id, 'codigo', p.codigo,
                 'nombre', coalesce(pr.nombre, p.descripcion), 'sku', pr.sku, 'ruta_thumb', img.ruta_thumb,
                 'con_barras', exists (select 1 from public.codigos k where k.producto_id = p.producto_id and k.codigo ~ '^\d{8,14}$' and k.tipo = 'barras'),
                 'pedida', p.pedida, 'llego', coalesce(l.llego, 0), 'fallados', coalesce(l.fallados, 0), 'falla', l.falla,
                 'costo', p.costo, 'facturas', p.facturas, 'ultima', l.ultima) order by p.orden)
          from pedido p
          left join lect l on l.clave = p.clave
          left join public.productos pr on pr.id = p.producto_id
          left join lateral (select m.ruta_thumb from public.imagenes m where m.producto_id = p.producto_id order by m.orden, m.creado limit 1) img on true), '[]'::jsonb),
      'de_mas', coalesce((
        select jsonb_agg(jsonb_build_object('clave', l.clave, 'producto_id', l.producto_id, 'nombre', pr.nombre, 'sku', pr.sku,
                 'ruta_thumb', img.ruta_thumb, 'llego', l.llego, 'fallados', l.fallados, 'falla', l.falla, 'ultima', l.ultima) order by l.ultima)
          from lect l
          join public.productos pr on pr.id = l.producto_id
          left join lateral (select m.ruta_thumb from public.imagenes m where m.producto_id = l.producto_id order by m.orden, m.creado limit 1) img on true
         where not exists (select 1 from pedido p where p.clave = l.clave)), '[]'::jsonb),
      'lecturas', coalesce((
        select jsonb_agg(jsonb_build_object('id', l.id, 'clave', coalesce(l.producto_id::text, 'r' || l.renglon_id), 'codigo', l.codigo,
                 'nombre', coalesce(pr.nombre, r.descripcion, 'Artículo borrado'), 'cantidad', l.cantidad, 'fallado', l.fallado, 'ya_contada', l.ya_contada, 'fecha', l.fecha,
                 'quien', coalesce(nullif(u.nombre, ''), u.email)) order by l.id desc)
          from public.control_lecturas l
          left join public.productos pr on pr.id = l.producto_id
          left join public.factura_renglones r on r.id = l.renglon_id
          left join public.perfiles u on u.id = l.usuario_id
         where l.control_id = c.id and l.anulada_en is null), '[]'::jsonb))
      from public.controles c
      join public.proveedores pv on pv.id = c.proveedor_id
      left join public.perfiles a on a.id = c.creado_por
      left join public.perfiles z on z.id = c.cerrado_por
     where c.id = p_id);
end $$;

-- ------------------------------------------------------------------ la lista
-- Facturas con renglones que nadie controló todavía (últimos 90 días) y los controles, primero los que están sin terminar
create function public.controles_lista()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'sin_controlar', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'proveedor_id', f.proveedor_id, 'proveedor', pv.nombre, 'numero', f.numero, 'fecha', f.fecha,
               'articulos', r.n, 'unidades', r.u) order by f.fecha desc)
        from public.facturas_cargadas f
        join public.proveedores pv on pv.id = f.proveedor_id
        join lateral (select count(distinct coalesce(x.producto_id::text, 'r' || x.id)) as n, sum(x.cantidad) as u
                        from public.factura_renglones x where x.factura_id = f.id) r on r.n > 0
       where f.fecha > now() - interval '90 days' and not exists (select 1 from public.control_facturas cf where cf.factura_id = f.id)), '[]'::jsonb),
    'controles', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'proveedor', pv.nombre, 'recibido', c.recibido, 'creado', c.creado, 'cerrado_en', c.cerrado_en,
               'facturas', (select jsonb_agg(f.numero order by f.id) from public.control_facturas cf join public.facturas_cargadas f on f.id = cf.factura_id where cf.control_id = c.id),
               'pedidas', t.pedidas, 'llegaron', t.llegaron, 'faltan', t.faltan, 'fallados', t.fallados, 'de_mas', t.de_mas) order by c.cerrado_en desc nulls first, c.creado desc)
        from (select * from public.controles order by cerrado_en desc nulls first, creado desc limit 60) c
        join public.proveedores pv on pv.id = c.proveedor_id
        cross join lateral (
          select coalesce(sum(q.pedida), 0)::int as pedidas, coalesce(sum(q.llego), 0)::int as llegaron, coalesce(sum(q.fallados), 0)::int as fallados,
                 coalesce(sum(greatest(q.pedida - q.llego, 0)), 0)::int as faltan, coalesce(sum(greatest(q.llego - q.pedida, 0)), 0)::int as de_mas
            from (select z.clave, sum(z.pedida) as pedida, sum(z.llego) as llego, sum(z.fallados) as fallados
                    from (select coalesce(r.producto_id::text, 'r' || r.id) as clave, r.cantidad as pedida, 0 as llego, 0 as fallados
                            from public.control_facturas cf join public.factura_renglones r on r.factura_id = cf.factura_id where cf.control_id = c.id
                          union all
                          select coalesce(l.producto_id::text, 'r' || l.renglon_id), 0, case when l.ya_contada then 0 else l.cantidad end, case when l.fallado then l.cantidad else 0 end
                            from public.control_lecturas l where l.control_id = c.id and l.anulada_en is null) z
                   group by z.clave) q) t), '[]'::jsonb));
end $$;

-- ------------------------------------------------------------------ empezar
create function public.abrir_control(p_facturas bigint[])
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_prov smallint; v_n integer; v_id bigint;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select min(f.proveedor_id), count(distinct f.proveedor_id) into v_prov, v_n from public.facturas_cargadas f where f.id = any(p_facturas);
  if coalesce(v_n, 0) = 0 then
    raise exception 'Elegí la factura que llegó' using errcode = '22023';
  end if;
  if v_n > 1 then
    raise exception 'Las facturas son de proveedores distintos: controlalas por separado' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_facturas) u(id) where not exists (select 1 from public.factura_renglones r where r.factura_id = u.id)) then
    raise exception 'Esa factura se cargó antes de que se guardaran los renglones: volvé a cargarla para controlarla' using errcode = '22023';
  end if;
  if exists (select 1 from public.control_facturas where factura_id = any(p_facturas)) then
    raise exception 'Esa factura ya se está controlando o ya se controló' using errcode = '22023';
  end if;
  insert into public.controles (proveedor_id) values (v_prov) returning id into v_id;
  insert into public.control_facturas (factura_id, control_id) select distinct u.id, v_id from unnest(p_facturas) u(id);
  -- los que se cargaron sin saber qué artículo eran, por si después se les puso el código
  update public.factura_renglones r set producto_id = k.producto_id
    from public.codigos k
   where r.factura_id = any(p_facturas) and r.producto_id is null and k.codigo = r.codigo;
  return v_id;
end $$;

create function public.control_abierto(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  perform 1 from public.controles where id = p_id and cerrado_en is null for update;
  if not found then
    raise exception 'Ese control ya se terminó: reabrilo para seguir contando' using errcode = 'P0002';
  end if;
end $$;

-- ------------------------------------------------------------------ contar
-- Anota unidades de un artículo (o de un renglón sin artículo) y devuelve cómo quedó.
create function public.control_anotar(p_id bigint, p_producto uuid, p_renglon bigint, p_codigo text, p_cantidad integer, p_fallado boolean, p_nota text, p_ya_contada boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_pedida integer; v_llego integer; v_nombre text;
begin
  if coalesce(p_cantidad, 0) not between 1 and 9999 then
    raise exception 'La cantidad no es válida' using errcode = '22023';
  end if;
  if p_ya_contada and (not coalesce(p_fallado, false) or p_cantidad > (
       select coalesce(sum(case when l.ya_contada then -l.cantidad when l.fallado then 0 else l.cantidad end), 0) from public.control_lecturas l
        where l.control_id = p_id and l.anulada_en is null and (case when p_producto is not null then l.producto_id = p_producto else l.renglon_id = p_renglon end))) then
    raise exception 'No hay tantas unidades sanas contadas de ese artículo' using errcode = '22023';
  end if;
  insert into public.control_lecturas (control_id, producto_id, renglon_id, codigo, cantidad, fallado, ya_contada, nota)
  values (p_id, p_producto, case when p_producto is null then p_renglon end, nullif(p_codigo, ''), p_cantidad, coalesce(p_fallado, false), coalesce(p_ya_contada, false), nullif(btrim(p_nota), ''));
  select coalesce(sum(r.cantidad), 0)::int, min(r.descripcion) into v_pedida, v_nombre
    from public.control_facturas cf join public.factura_renglones r on r.factura_id = cf.factura_id
   where cf.control_id = p_id and (case when p_producto is not null then r.producto_id = p_producto else r.id = p_renglon end);
  select coalesce(sum(l.cantidad), 0)::int into v_llego from public.control_lecturas l
   where l.control_id = p_id and l.anulada_en is null and not l.ya_contada and (case when p_producto is not null then l.producto_id = p_producto else l.renglon_id = p_renglon end);
  return jsonb_build_object(
    'resultado', case when v_pedida = 0 then 'no_figura' when v_llego > v_pedida then 'de_mas' when v_llego = v_pedida then 'completo' else 'falta' end,
    'clave', coalesce(p_producto::text, 'r' || p_renglon), 'nombre', coalesce((select nombre from public.productos where id = p_producto), v_nombre),
    'pedida', v_pedida, 'llego', v_llego);
end $$;

-- Lo que manda el lector. Si el código no es de nadie, no anota nada: la pantalla pregunta cuál es.
create function public.control_leer(p_id bigint, p_codigo text, p_cantidad integer default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cod  text := upper(btrim(coalesce(p_codigo, '')));
  v_prod uuid;
  v_ren  bigint;
begin
  perform public.control_abierto(p_id);
  if v_cod = '' or char_length(v_cod) > 60 then
    raise exception 'El código no es válido' using errcode = '22023';
  end if;
  select id into v_prod from public.productos where sku = v_cod;
  if v_prod is null then
    -- un UPC de 12 números a veces se lee con un 0 adelante, y al revés
    select producto_id into v_prod from public.codigos
     where codigo in (v_cod, '0' || v_cod, case when v_cod ~ '^0\d{12}$' then substr(v_cod, 2) end)
     order by codigo = v_cod desc limit 1;
  end if;
  if v_prod is null then
    -- renglones sin artículo: por el código de la factura, o porque ya se dijo antes en este control que era ese
    select r.id into v_ren from public.control_facturas cf join public.factura_renglones r on r.factura_id = cf.factura_id
     where cf.control_id = p_id and r.producto_id is null
       and (r.codigo = v_cod or exists (select 1 from public.control_lecturas l where l.control_id = p_id and l.renglon_id = r.id and l.codigo = v_cod and l.anulada_en is null))
     order by r.id limit 1;
  end if;
  if v_prod is null and v_ren is null then
    return jsonb_build_object('resultado', 'desconocido', 'codigo', v_cod);
  end if;
  return public.control_anotar(p_id, v_prod, v_ren, v_cod, p_cantidad, false, null);
end $$;

-- A mano: los que no traen código de barras, una caja cerrada de 12, o los que llegaron rotos
create function public.control_sumar(p_id bigint, p_clave text, p_cantidad integer default 1, p_fallado boolean default false, p_nota text default null, p_codigo text default null, p_ya_contada boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_prod uuid; v_ren bigint;
begin
  perform public.control_abierto(p_id);
  if p_clave ~ '^r\d+$' then
    select r.id into v_ren from public.control_facturas cf join public.factura_renglones r on r.factura_id = cf.factura_id
     where cf.control_id = p_id and r.id = substr(p_clave, 2)::bigint and r.producto_id is null;
  else
    select id into v_prod from public.productos where id = p_clave::uuid;
  end if;
  if v_prod is null and v_ren is null then
    raise exception 'Ese artículo no está en este control' using errcode = 'P0002';
  end if;
  return public.control_anotar(p_id, v_prod, v_ren, p_codigo, p_cantidad, p_fallado, p_nota, p_ya_contada);
end $$;

-- «Este código es de…»: se lo guarda al artículo para siempre y cuenta la unidad que se tenía en la mano
create function public.control_asignar(p_id bigint, p_codigo text, p_clave text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cod text := upper(btrim(coalesce(p_codigo, ''))); v_dueno record;
begin
  perform public.control_abierto(p_id);
  if p_clave !~ '^r\d+$' then
    select p.id, p.nombre, p.sku into v_dueno from public.codigos k join public.productos p on p.id = k.producto_id where k.codigo = v_cod;
    if found and v_dueno.id <> p_clave::uuid then
      raise exception 'El código % ya es de «%» (%)', v_cod, v_dueno.nombre, v_dueno.sku using errcode = '23505';
    end if;
    if not found then
      insert into public.codigos (codigo, producto_id, tipo) values (v_cod, p_clave::uuid, 'barras');
    end if;
  end if;
  return public.control_sumar(p_id, p_clave, 1, false, null, v_cod);
end $$;

-- Anula una lectura (la última que se hizo, o la que se elija)
create function public.control_deshacer(p_id bigint, p_lectura bigint default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.control_abierto(p_id);
  update public.control_lecturas set anulada_en = now(), anulada_por = auth.uid()
   where control_id = p_id and anulada_en is null
     and id = coalesce(p_lectura, (select max(id) from public.control_lecturas where control_id = p_id and anulada_en is null));
  if not found then
    raise exception 'No hay nada para deshacer' using errcode = 'P0002';
  end if;
end $$;

-- ------------------------------------------------------------------ datos del envío y cierre
-- p: {recibido, bultos_dice, bultos, nota, fotos: [rutas]}
create function public.control_datos(p_id bigint, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_fotos text[];
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if jsonb_typeof(p -> 'fotos') = 'array' then
    v_fotos := array(select jsonb_array_elements_text(p -> 'fotos'));
    if cardinality(v_fotos) > 8 or exists (select 1 from unnest(v_fotos) f where f !~ '^\d{4}-\d{2}/[0-9a-f-]{36}\.jpg$') then
      raise exception 'Se pueden guardar hasta 8 fotos' using errcode = '22023';
    end if;
  end if;
  update public.controles
     set recibido = coalesce(nullif(p ->> 'recibido', '')::date, recibido), bultos_dice = nullif(p ->> 'bultos_dice', '')::smallint,
         bultos = nullif(p ->> 'bultos', '')::smallint, nota = nullif(btrim(p ->> 'nota'), ''), fotos = coalesce(v_fotos, fotos)
   where id = p_id;
  if not found then
    raise exception 'Ese control no existe' using errcode = 'P0002';
  end if;
end $$;

-- p_accion: terminar | reabrir | descartar (solo si no se contó nada: la factura vuelve a quedar sin controlar)
create function public.cambiar_control(p_id bigint, p_accion text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if p_accion = 'terminar' then
    update public.controles set cerrado_en = now(), cerrado_por = auth.uid() where id = p_id and cerrado_en is null;
  elsif p_accion = 'reabrir' then
    update public.controles set cerrado_en = null, cerrado_por = null where id = p_id and cerrado_en is not null;
  elsif p_accion = 'descartar' then
    delete from public.controles where id = p_id and not exists (select 1 from public.control_lecturas where control_id = p_id);
  else
    raise exception 'Acción desconocida' using errcode = '22023';
  end if;
  if not found then
    raise exception 'Ese control no existe o ya cambió: actualizá la pantalla' using errcode = 'P0002';
  end if;
end $$;

-- Al unir dos repetidos, lo de la factura y lo contado pasan al artículo que queda.
create function public.mover_control_al_unir()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.factura_renglones set producto_id = new.unido_a where producto_id = new.id;
  update public.control_lecturas set producto_id = new.unido_a where producto_id = new.id;
  return null;
end $$;
create trigger mover_control after update of unido_a on public.productos
  for each row when (new.unido_a is not null and new.unido_a is distinct from old.unido_a)
  execute function public.mover_control_al_unir();

revoke all on function public.guardar_renglones_factura(bigint, jsonb), public.control_ver(bigint), public.controles_lista(), public.abrir_control(bigint[]),
  public.control_abierto(bigint), public.control_anotar(bigint, uuid, bigint, text, integer, boolean, text, boolean), public.control_leer(bigint, text, integer),
  public.control_sumar(bigint, text, integer, boolean, text, text, boolean), public.control_asignar(bigint, text, text), public.control_deshacer(bigint, bigint),
  public.control_datos(bigint, jsonb), public.cambiar_control(bigint, text), public.mover_control_al_unir() from public, anon, authenticated;
grant execute on function public.guardar_renglones_factura(bigint, jsonb), public.control_ver(bigint), public.controles_lista(), public.abrir_control(bigint[]),
  public.control_leer(bigint, text, integer), public.control_sumar(bigint, text, integer, boolean, text, text, boolean), public.control_asignar(bigint, text, text),
  public.control_deshacer(bigint, bigint), public.control_datos(bigint, jsonb), public.cambiar_control(bigint, text) to authenticated;

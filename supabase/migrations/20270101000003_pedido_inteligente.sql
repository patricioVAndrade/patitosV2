-- Pedido inteligente: qué pedirles a los proveedores, cuánto y cuándo, según la temporada, lo que se vende y lo que está en alza.
-- La base junta los datos (ventas, visitas, lo que pide la gente, lo que ya se pidió); la cuenta está en src/lib/prediccion.ts, con
-- sus pruebas, y siempre dice por qué. Decide la persona: acá nada se pide solo.
--  · temporadas: cuándo se vende cada una y desde y hasta cuándo conviene pedir. Una fila por año, porque las fechas cambian.
--  · temporada_reglas: qué categorías y palabras son de cada temporada; articulo_temporada: lo corregido a mano en un artículo.
--  · tendencias: lo que está de moda (lo anota el personal, o sale del informe semanal).
--  · pedidos + pedido_items: lo que se armó, con lo sugerido al lado de lo que se terminó pidiendo.
--  · predicciones: lo que se esperaba vender. Cuando la temporada termina se compara con lo vendido, y esa diferencia corrige la próxima.

create table public.temporadas (
  id           bigint generated always as identity primary key,
  clave        text not null check (clave ~ '^[a-z0-9-]{3,30}$'),      -- la misma todos los años: «clases»
  nombre       text not null check (char_length(btrim(nombre)) between 3 and 60),
  desde        date not null,                                          -- cuándo se vende
  hasta        date not null,
  pedir_desde  date not null,                                          -- cuándo conviene pedir
  pedir_hasta  date not null,
  impulso      numeric(4,2) not null default 1.5 check (impulso between 0.5 and 5),   -- cuánto más se vende que un día común, mientras no haya un año de ventas
  nota         text check (char_length(nota) <= 300),
  check (hasta >= desde and hasta - desde <= 200),
  check (pedir_hasta >= pedir_desde and pedir_desde <= desde),
  unique (clave, desde)
);
create table public.temporada_reglas (
  id           bigint generated always as identity primary key,
  clave        text not null,
  categoria_id smallint references public.categorias(id) on delete cascade,
  palabra      text check (palabra = lower(btrim(palabra)) and char_length(palabra) between 3 and 40),
  check ((categoria_id is null) <> (palabra is null)),
  unique nulls not distinct (clave, categoria_id, palabra)
);
create table public.articulo_temporada (
  producto_id  uuid not null references public.productos(id) on delete cascade,
  clave        text not null,
  va           boolean not null,                                       -- true = va aunque las reglas no lo digan; false = no va
  primary key (producto_id, clave)
);
create table public.articulo_compra (
  producto_id  uuid primary key references public.productos(id) on delete cascade,
  viene_de_a   smallint check (viene_de_a between 1 and 500),          -- el proveedor lo vende de a tantos
  no_pedir     boolean not null default false                          -- no se trae más
);
create table public.tendencias (
  id           bigint generated always as identity primary key,
  palabra      text not null unique check (palabra = lower(btrim(palabra)) and char_length(palabra) between 3 and 40),
  nota         text check (char_length(nota) <= 200),
  hasta        date not null default ((now() at time zone 'America/Argentina/Buenos_Aires')::date + 60),   -- las modas pasan: después no cuenta más
  creada       timestamptz not null default now(),
  creada_por   uuid default auth.uid() references auth.users(id) on delete set null
);
create table public.pedidos (
  id           bigint generated always as identity primary key,
  proveedor_id smallint references public.proveedores(id) on delete set null,
  temporada_id bigint references public.temporadas(id) on delete set null,   -- null = reposición de todos los días
  estado       text not null default 'armado' check (estado in ('armado', 'pedido', 'recibido', 'cancelado')),
  creado       timestamptz not null default now(),
  creado_por   uuid default auth.uid() references auth.users(id) on delete set null,
  cambiado     timestamptz not null default now()
);
create table public.pedido_items (
  id           bigint generated always as identity primary key,
  pedido_id    bigint not null references public.pedidos(id) on delete cascade,
  producto_id  uuid references public.productos(id) on delete set null,
  nombre       text not null,
  codigo       text,                                                   -- el del proveedor
  costo        numeric(12,2),
  hay          integer check (hay >= 0),                               -- lo que había en ese momento; null = no se contó
  sugerido     integer not null check (sugerido >= 0),
  cantidad     integer not null check (cantidad between 1 and 9999)
);
create index pedido_items_pedido on public.pedido_items (pedido_id);
create index pedido_items_producto on public.pedido_items (producto_id);
create table public.predicciones (
  temporada_id bigint not null references public.temporadas(id) on delete cascade,
  producto_id  uuid not null references public.productos(id) on delete cascade,
  esperado     numeric(10,2) not null check (esperado >= 0),
  desde        date not null,                                          -- desde cuándo cuenta (si se predijo con la temporada empezada)
  guardada     timestamptz not null default now(),
  primary key (temporada_id, producto_id)
);

do $$ declare t text; begin
  foreach t in array array['temporadas', 'temporada_reglas', 'articulo_temporada', 'articulo_compra', 'tendencias', 'pedidos', 'pedido_items', 'predicciones'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    if t in ('pedidos', 'pedido_items', 'predicciones') then
      execute format('create policy %I on public.%I for select to authenticated using (public.es_staff())', t || '_leer', t);
      execute format('grant select on public.%I to authenticated', t);
    else
      execute format('create policy %I on public.%I for all to authenticated using (public.es_staff()) with check (public.es_staff())', t || '_staff', t);
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    end if;
  end loop;
end $$;
create trigger auditar after insert or update or delete on public.temporadas for each row execute function public.auditar();
create trigger auditar after insert or update on public.pedidos for each row execute function public.auditar();

-- Fechas 2027: las clases en Córdoba empiezan el 1/3, vacaciones de invierno del 12 al 23/7, Día del Niño el 15/8. Se corrigen en el panel.
insert into public.temporadas (clave, nombre, desde, hasta, pedir_desde, pedir_hasta, impulso) values
  ('navidad',  'Navidad y Reyes 2026',         '2026-12-01', '2027-01-06', '2026-10-05', '2026-11-20', 2.5),
  ('verano',   'Verano 2027',                  '2026-11-15', '2027-02-15', '2026-09-21', '2026-11-13', 1.5),
  ('clases',   'Vuelta al cole 2027',          '2027-02-01', '2027-03-14', '2027-01-04', '2027-01-29', 2.5),
  ('invierno', 'Vacaciones de invierno 2027',  '2027-07-05', '2027-07-25', '2027-05-17', '2027-06-18', 1.5),
  ('ninio',    'Día del Niño 2027',            '2027-07-26', '2027-08-15', '2027-06-14', '2027-07-16', 2.5),
  ('verano',   'Verano 2028',                  '2027-11-15', '2028-02-15', '2027-09-20', '2027-11-12', 1.5),
  ('navidad',  'Navidad y Reyes 2027',         '2027-12-01', '2028-01-06', '2027-10-04', '2027-11-19', 2.5);
insert into public.temporada_reglas (clave, categoria_id)
select v.clave, c.id from (values ('clases', 'libreria'), ('clases', 'mochilas-y-bolsos'), ('clases', 'marroquineria'), ('verano', 'verano'), ('ninio', 'jugueteria'), ('ninio', 'pelucheria'),
  ('navidad', 'jugueteria'), ('navidad', 'pelucheria')) v(clave, slug) join public.categorias c on c.slug = v.slug;
insert into public.temporada_reglas (clave, palabra)
select v.clave, p from (values
  ('clases',   array['mochila', 'cartuchera', 'cuaderno', 'lapiz', 'lapices', 'lapicera', 'marcador', 'crayon', 'tijera', 'lunchera', 'botella']),
  ('verano',   array['inflable', 'pileta', 'flota', 'playa', 'agua', 'burbuj', 'balde']),
  ('invierno', array['juego de mesa', 'rompecabezas', 'puzzle', 'bloque', 'masa', 'cartas', 'pintar', 'slime'])) v(clave, palabras), unnest(v.palabras) p;

-- ------------------------------------------------------------------ los datos para la cuenta
-- p_temporada null = reponer lo de todos los días. Las ventas anuladas y las de outlet no cuentan (no dicen cuánto se vende al precio normal).
create function public.pedido_datos(p_temporada bigint default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  t       public.temporadas;
  v_hoy   date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_prim  date;
  v_ad    date;   -- la misma temporada, la vez anterior
  v_ah    date;
  v_ult   bigint; -- la última terminada con predicción guardada
  v_dias  integer; -- cuántos días se pueden comparar con hace un año (hasta 60)
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if p_temporada is not null then
    select * into t from public.temporadas where id = p_temporada;
    if not found then
      raise exception 'Esa temporada no existe' using errcode = 'P0002';
    end if;
    select a.desde, a.hasta into v_ad, v_ah from public.temporadas a where a.clave = t.clave and a.desde < t.desde order by a.desde desc limit 1;
    if v_ad is null then
      v_ad := (t.desde - interval '1 year')::date; v_ah := (t.hasta - interval '1 year')::date;
    end if;
    select a.id into v_ult from public.temporadas a
     where a.clave = t.clave and a.hasta < v_hoy and a.desde < t.desde and exists (select 1 from public.predicciones x where x.temporada_id = a.id)
     order by a.desde desc limit 1;
  end if;
  select (min(fecha) at time zone 'America/Argentina/Buenos_Aires')::date into v_prim from public.ventas where not anulada;
  v_dias := greatest(0, least(60, v_hoy - 365 - v_prim + 1));

  return (
    with vendido as materialized (
      select i.producto_id, (v.fecha at time zone 'America/Argentina/Buenos_Aires')::date as dia, i.cantidad
        from public.venta_items i join public.ventas v on v.id = i.venta_id
       where not v.anulada and i.producto_id is not null and i.outlet_id is null
         and v.fecha > now() - interval '430 days'
    ),
    ventas as (
      select producto_id,
             coalesce(sum(cantidad) filter (where dia between v_ad and v_ah), 0)::int as temporada,
             coalesce(sum(cantidad) filter (where dia > v_hoy - 90), 0)::int as d90,
             coalesce(sum(cantidad) filter (where dia > v_hoy - 14), 0)::int as d14,
             max(dia) as ultima
        from vendido group by 1
    ),
    vistas as (
      select substr(ruta, 4) as sku, count(distinct sesion) filter (where creado > now() - interval '14 days')::int as d14, count(distinct sesion)::int as d70
        from public.visitas where creado > now() - interval '70 days' and ruta like '/p/%' group by 1
    ),
    cartas as (
      select upper(x ->> 'sku') as sku, count(*)::int as n
        from public.cartitas c, jsonb_array_elements(c.deseos) x where c.creada > now() - interval '60 days' and x ? 'sku' group by 1
    ),
    camino as (
      select i.producto_id, sum(i.cantidad)::int as n from public.pedido_items i join public.pedidos p on p.id = i.pedido_id
       where p.estado in ('armado', 'pedido') and p.creado > now() - interval '90 days' group by 1
    ),
    moda as (select palabra from public.tendencias where hasta >= v_hoy),
    base as (
      select p.*, case
               when t.id is null then 'reponer'
               when m.va then 'a mano'
               when r.palabra is not null then r.palabra
               when rc.categoria_id is not null then 'categoría' end as entra_por
        from public.productos p
        left join public.articulo_temporada m on m.producto_id = p.id and m.clave = t.clave
        left join lateral (select x.palabra from public.temporada_reglas x where x.clave = t.clave and x.palabra is not null
                             and p.busqueda ~ ('\m' || regexp_replace(x.palabra, '[^a-z0-9ñ ]', '', 'g')) order by x.id limit 1) r on true
        left join public.temporada_reglas rc on rc.clave = t.clave and rc.categoria_id = p.categoria_id
       where p.estado <> 'archivado' and coalesce(m.va, true)
         and (t.id is null or m.va or r.palabra is not null or rc.categoria_id is not null)
    )
    select jsonb_build_object(
      'hoy', v_hoy, 'primera_venta', v_prim,
      'temporada', case when t.id is not null then to_jsonb(t) end,
      'anterior', case when t.id is not null then jsonb_build_object('desde', v_ad, 'hasta', v_ah) end,
      -- los mismos días de hace un año, solo desde que se cobra con el sistema: si no, parecería que se vende mucho más
      'crecimiento', (select jsonb_build_object('ahora', coalesce(sum(cantidad) filter (where dia > v_hoy - v_dias), 0),
                              'antes', coalesce(sum(cantidad) filter (where dia > v_hoy - 365 - v_dias and dia <= v_hoy - 365), 0)) from vendido),
      -- cuánto se vendió la última vez por cada unidad que se esperaba, en cada categoría
      'correccion', case when v_ult is not null then (
        select jsonb_object_agg(q.categoria_id, jsonb_build_object('esperado', q.e, 'vendido', q.v)) from (
          select p.categoria_id, sum(x.esperado) as e, coalesce(sum(s.n), 0) as v
            from public.predicciones x join public.productos p on p.id = x.producto_id join public.temporadas a on a.id = x.temporada_id
            left join lateral (select sum(cantidad) as n from vendido w where w.producto_id = x.producto_id and w.dia between x.desde and a.hasta) s on true
           where x.temporada_id = v_ult group by 1) q) end,
      'articulos', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', b.id, 'sku', b.sku, 'nombre', b.nombre, 'categoria_id', b.categoria_id, 'categoria', c.nombre,
                 'proveedor_id', b.proveedor_id, 'codigo', k.codigo, 'costo', pp.costo, 'ruta_thumb', img.ruta_thumb, 'disponibilidad', b.disponibilidad,
                 'cargado', (b.creado at time zone 'America/Argentina/Buenos_Aires')::date, 'entra_por', b.entra_por,
                 'vend_temporada', coalesce(v.temporada, 0), 'vend_90', coalesce(v.d90, 0), 'vend_14', coalesce(v.d14, 0), 'ultima_venta', v.ultima,
                 'vistas_14', coalesce(w.d14, 0), 'vistas_70', coalesce(w.d70, 0), 'cartitas', coalesce(ca.n, 0), 'en_camino', coalesce(cm.n, 0),
                 'moda', (select palabra from moda where b.busqueda ~ ('\m' || regexp_replace(public.normalizar(moda.palabra), '[^a-z0-9ñ ]', '', 'g')) limit 1),
                 'viene_de_a', ac.viene_de_a) order by b.nombre)
          from base b
          join public.categorias c on c.id = b.categoria_id
          left join ventas v on v.producto_id = b.id
          left join vistas w on w.sku = b.sku
          left join cartas ca on ca.sku = b.sku
          left join camino cm on cm.producto_id = b.id
          left join public.productos_privado pp on pp.producto_id = b.id
          left join public.articulo_compra ac on ac.producto_id = b.id
          left join lateral (select x.codigo from public.codigos x where x.producto_id = b.id and x.tipo = 'proveedor'
                              order by x.proveedor_id is not distinct from b.proveedor_id desc, x.creado desc limit 1) k on true
          left join lateral (select i.ruta_thumb from public.imagenes i where i.producto_id = b.id order by i.orden, i.creado limit 1) img on true
         where not coalesce(ac.no_pedir, false) and (t.id is not null or v.d90 > 0)), '[]'::jsonb)));
end $$;

-- ------------------------------------------------------------------ lo que está en alza
-- · crecen: los artículos que esta quincena se vendieron o se miraron mucho más que lo habitual
-- · tendencias: cada palabra anotada, con lo que ya tenemos y lo que tienen los proveedores conocidos y nosotros no
-- · piden: lo que la gente escribió en las cartitas (no está en la web), con quién lo tiene
create function public.en_alza()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return (
    with v as (
      select i.producto_id as id, coalesce(sum(i.cantidad) filter (where v.fecha > now() - interval '14 days'), 0)::int as v14,
             coalesce(sum(i.cantidad) filter (where v.fecha <= now() - interval '14 days'), 0)::int as v56
        from public.venta_items i join public.ventas v on v.id = i.venta_id
       where not v.anulada and i.producto_id is not null and v.fecha > now() - interval '70 days' group by 1
    ),
    w as (
      select p.id, count(distinct x.sesion) filter (where x.creado > now() - interval '14 days')::int as w14,
             count(distinct x.sesion) filter (where x.creado <= now() - interval '14 days')::int as w56
        from public.visitas x join public.productos p on p.sku = substr(x.ruta, 4)
       where x.creado > now() - interval '70 days' and x.ruta like '/p/%' group by 1
    ),
    crecen as (
      select p.id, p.sku, p.nombre, p.disponibilidad, coalesce(v.v14, 0) as v14, coalesce(v.v56, 0) as v56, coalesce(w.w14, 0) as w14, coalesce(w.w56, 0) as w56,
             -- contra lo habitual de 14 días (las 8 semanas anteriores entre 4), con 1 y 5 de base para que una venta suelta no parezca una moda
             -- y contra cómo vende todo el negocio: en diciembre crece todo
             (coalesce(v.v14, 0) + 1) / ((coalesce(v.v56, 0) / 4.0 + 1) * (select greatest(1, (sum(g.v14) + 10) / (sum(g.v56) / 4.0 + 10)) from v g)) as xv, (coalesce(w.w14, 0) + 5) / (coalesce(w.w56, 0) / 4.0 + 5) as xw
        from public.productos p left join v on v.id = p.id left join w on w.id = p.id
       where p.estado = 'publicado' and (v.v14 >= 3 or w.w14 >= 10)
    )
    select jsonb_build_object(
      'crecen', coalesce((select jsonb_agg(to_jsonb(q) - 'xv' - 'xw' order by greatest(q.xv, q.xw) desc) from (
          select c.*, img.ruta_thumb from crecen c
            left join lateral (select i.ruta_thumb from public.imagenes i where i.producto_id = c.id order by i.orden, i.creado limit 1) img on true
           where greatest(c.xv, c.xw) >= 1.5 order by greatest(c.xv, c.xw) desc limit 12) q), '[]'::jsonb),
      'tendencias', coalesce((
        select jsonb_agg(jsonb_build_object('id', t.id, 'palabra', t.palabra, 'nota', t.nota, 'hasta', t.hasta, 'vigente', t.hasta >= v_hoy,
                 'tenemos', (select count(*) from public.productos p where p.estado <> 'archivado' and p.busqueda like '%' || public.normalizar(t.palabra) || '%'),
                 'proveedores', coalesce((
                    select jsonb_agg(jsonb_build_object('proveedor', pv.nombre, 'codigo', l.codigo, 'nombre', l.nombre, 'costo', l.costo) order by l.actualizado desc, l.nombre)
                      from (select * from public.lista_proveedores x
                             where x.busqueda like '%' || public.normalizar(t.palabra) || '%' and not exists (select 1 from public.codigos k where k.codigo = x.codigo)
                             order by x.actualizado desc, x.nombre limit 8) l join public.proveedores pv on pv.id = l.proveedor_id), '[]'::jsonb)) order by t.hasta >= v_hoy desc, t.creada desc)
          from public.tendencias t), '[]'::jsonb),
      'piden', coalesce((
        select jsonb_agg(jsonb_build_object('texto', q.texto, 'veces', q.n,
                 'proveedores', coalesce((
                    select jsonb_agg(jsonb_build_object('proveedor', pv.nombre, 'codigo', l.codigo, 'nombre', l.nombre, 'costo', l.costo))
                      from (select * from public.lista_proveedores x
                             where (select bool_and(x.busqueda like '%' || pal || '%') from regexp_split_to_table(regexp_replace(public.normalizar(q.texto), '[^a-z0-9ñ ]', '', 'g'), '\s+') pal where length(pal) >= 3)
                             order by x.actualizado desc limit 3) l join public.proveedores pv on pv.id = l.proveedor_id), '[]'::jsonb)) order by q.n desc, q.texto)
          from (select min(x ->> 'texto') as texto, count(*)::int as n from public.cartitas c, jsonb_array_elements(c.deseos) x
                 where c.creada > now() - interval '60 days' and x ? 'texto' group by public.normalizar(x ->> 'texto') order by count(*) desc limit 12) q), '[]'::jsonb),
      'no_encontrados', (select count(*) from public.codigos_no_encontrados where ultima_vez > now() - interval '30 days')));
end $$;

-- ------------------------------------------------------------------ armar el pedido
-- p: {temporada_id, proveedor_id, items: [{producto_id, sugerido, hay, cantidad}], predicciones: [{producto_id, esperado}]}
-- Las predicciones son de todos los artículos de la temporada, no solo de lo que se pide: si no, después no se sabe en qué se erró.
create function public.armar_pedido(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_temp bigint := nullif(p ->> 'temporada_id', '')::bigint; v_prov smallint := nullif(p ->> 'proveedor_id', '')::smallint;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') not between 1 and 2000 then
    raise exception 'El pedido está vacío' using errcode = '22023';
  end if;
  insert into public.pedidos (proveedor_id, temporada_id) values (v_prov, v_temp) returning id into v_id;
  insert into public.pedido_items (pedido_id, producto_id, nombre, codigo, costo, hay, sugerido, cantidad)
  select v_id, pr.id, pr.nombre,
         (select k.codigo from public.codigos k where k.producto_id = pr.id and k.tipo = 'proveedor' order by k.proveedor_id is not distinct from v_prov desc, k.creado desc limit 1),
         pp.costo, nullif(x.v ->> 'hay', '')::int, coalesce((x.v ->> 'sugerido')::int, 0), (x.v ->> 'cantidad')::int
    from jsonb_array_elements(p -> 'items') with ordinality x(v, orden)
    join public.productos pr on pr.id = (x.v ->> 'producto_id')::uuid
    left join public.productos_privado pp on pp.producto_id = pr.id
   order by x.orden;
  if v_temp is not null and jsonb_typeof(p -> 'predicciones') = 'array' then
    insert into public.predicciones (temporada_id, producto_id, esperado, desde)
    select v_temp, pr.id, (x ->> 'esperado')::numeric, greatest(t.desde, (now() at time zone 'America/Argentina/Buenos_Aires')::date)
      from jsonb_array_elements(p -> 'predicciones') x join public.productos pr on pr.id = (x ->> 'producto_id')::uuid
      join public.temporadas t on t.id = v_temp
    on conflict (temporada_id, producto_id) do nothing;   -- vale la primera: la que se usó para decidir
  end if;
  return v_id;
end $$;

create function public.cambiar_pedido(p_id bigint, p_estado text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  update public.pedidos set estado = p_estado, cambiado = now() where id = p_id and estado <> p_estado;
  if not found then
    raise exception 'Ese pedido no existe o ya cambió' using errcode = 'P0002';
  end if;
end $$;

create function public.pedidos_lista()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', q.id, 'proveedor', pv.nombre, 'temporada', t.nombre, 'estado', q.estado, 'creado', q.creado,
             'quien', coalesce(nullif(a.nombre, ''), a.email), 'items', (
               select jsonb_agg(jsonb_build_object('nombre', i.nombre, 'codigo', i.codigo, 'costo', i.costo, 'hay', i.hay, 'sugerido', i.sugerido, 'cantidad', i.cantidad) order by i.id)
                 from public.pedido_items i where i.pedido_id = q.id)) order by q.creado desc)
      from (select * from public.pedidos order by creado desc limit 40) q
      left join public.proveedores pv on pv.id = q.proveedor_id
      left join public.temporadas t on t.id = q.temporada_id
      left join public.perfiles a on a.id = q.creado_por), '[]'::jsonb);
end $$;

-- Cómo anduvo: lo que se esperaba contra lo que se vendió, por categoría y por artículo (los que más se corrieron)
create function public.temporada_balance(p_temporada bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return (
    with x as (
      select p.id, p.nombre, c.nombre as categoria, z.esperado, coalesce((
               select sum(i.cantidad) from public.venta_items i join public.ventas v on v.id = i.venta_id
                where i.producto_id = p.id and not v.anulada and i.outlet_id is null
                  and (v.fecha at time zone 'America/Argentina/Buenos_Aires')::date between z.desde and t.hasta), 0)::int as vendido
        from public.predicciones z join public.temporadas t on t.id = z.temporada_id
        join public.productos p on p.id = z.producto_id join public.categorias c on c.id = p.categoria_id
       where z.temporada_id = p_temporada)
    select jsonb_build_object('articulos', count(*), 'esperado', coalesce(round(sum(esperado)), 0), 'vendido', coalesce(sum(vendido), 0),
      'categorias', coalesce((select jsonb_agg(jsonb_build_object('categoria', q.categoria, 'esperado', q.e, 'vendido', q.v) order by q.v desc)
                                from (select categoria, round(sum(esperado)) as e, sum(vendido) as v from x group by 1) q), '[]'::jsonb),
      'corridos', coalesce((select jsonb_agg(jsonb_build_object('nombre', q.nombre, 'esperado', round(q.esperado), 'vendido', q.vendido) order by abs(q.vendido - q.esperado) desc)
                              from (select * from x order by abs(vendido - esperado) desc limit 10) q), '[]'::jsonb)) from x);
end $$;

revoke all on function public.pedido_datos(bigint), public.en_alza(), public.armar_pedido(jsonb), public.cambiar_pedido(bigint, text), public.pedidos_lista(),
  public.temporada_balance(bigint) from public, anon;
grant execute on function public.pedido_datos(bigint), public.en_alza(), public.armar_pedido(jsonb), public.cambiar_pedido(bigint, text), public.pedidos_lista(),
  public.temporada_balance(bigint) to authenticated;

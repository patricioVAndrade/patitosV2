-- Control de stock del local.
-- * Un artículo tiene stock recién cuando se cuenta (o entra nuevo por una factura): los demás
--   siguen «sin contar» y su disponibilidad en la web se maneja a mano, como hasta ahora.
-- * Cobrar resta, anular una venta devuelve y cargar una factura suma.
-- * Al cambiar el stock, la web pasa sola a «Quedan pocas» (2 o menos) o «Agotado» (0).
-- El número vive en su propia tabla para no tocar el artículo en cada venta (el orden del
-- catálogo y el historial usan la fecha de modificación del artículo).

create table if not exists public.stock (
  producto_id  uuid primary key references public.productos(id) on delete cascade,
  cantidad     integer not null check (cantidad >= 0),
  contado_en   timestamptz,
  actualizado  timestamptz not null default now()
);
alter table public.stock enable row level security;
drop policy if exists stock_leer on public.stock;
create policy stock_leer on public.stock for select to authenticated using (public.es_staff());
create index if not exists stock_cantidad on public.stock (cantidad);

-- borrar un artículo borra sus movimientos (antes lo impedía)
alter table public.movimientos_stock drop constraint if exists movimientos_stock_producto_id_fkey;
alter table public.movimientos_stock add constraint movimientos_stock_producto_id_fkey
  foreign key (producto_id) references public.productos(id) on delete cascade;

insert into public.ubicaciones (nombre) values ('Local') on conflict (nombre) do nothing;

create or replace function public.disponibilidad_por_stock(p_cantidad integer)
returns text language sql immutable set search_path = '' as $$
  select case when p_cantidad <= 0 then 'agotado' when p_cantidad <= 2 then 'pocas' else 'disponible' end
$$;

-- Interna: deja el stock en p_nueva (o le suma p_delta), anota el movimiento y ajusta la web.
create or replace function public.stock_fijar(p_producto uuid, p_nueva integer, p_tipo text, p_referencia text, p_delta integer default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_antes integer;
  v_nueva integer;
  v_mov   integer;
begin
  select cantidad into v_antes from public.stock where producto_id = p_producto for update;
  if p_delta is not null then
    if v_antes is null then return null; end if;           -- sin contar: no se lleva la cuenta
    v_nueva := greatest(0, v_antes + p_delta);
    v_mov := p_delta;
  else
    v_nueva := greatest(0, p_nueva);
    v_mov := v_nueva - coalesce(v_antes, 0);
  end if;
  insert into public.stock (producto_id, cantidad, contado_en, actualizado)
  values (p_producto, v_nueva, case when p_tipo in ('conteo', 'ajuste') then now() end, now())
  on conflict (producto_id) do update
    set cantidad = excluded.cantidad, actualizado = now(),
        contado_en = coalesce(excluded.contado_en, public.stock.contado_en);
  if v_mov <> 0 then
    insert into public.movimientos_stock (producto_id, ubicacion_id, tipo, cantidad, referencia, motivo)
    values (p_producto, (select id from public.ubicaciones where nombre = 'Local'), p_tipo, v_mov, left(p_referencia, 120),
            case when v_antes is null then 'primer conteo' end);
  end if;
  update public.productos set disponibilidad = public.disponibilidad_por_stock(v_nueva)
   where id = p_producto and disponibilidad is distinct from public.disponibilidad_por_stock(v_nueva);
  return v_nueva;
end $$;
revoke all on function public.stock_fijar(uuid, integer, text, text, integer) from public, anon, authenticated;

-- Cobrar resta; anular devuelve
create or replace function public.stock_por_venta()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.producto_id is not null then
    perform public.stock_fijar(new.producto_id, null, 'venta', 'Venta ' || new.venta_id, -new.cantidad);
  end if;
  return null;
end $$;
drop trigger if exists venta_items_stock on public.venta_items;
create trigger venta_items_stock after insert on public.venta_items
  for each row execute function public.stock_por_venta();

create or replace function public.stock_por_anulacion()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.anulada and not old.anulada then
    perform public.stock_fijar(i.producto_id, null, 'devolucion', 'Venta anulada ' || new.id, i.cantidad)
       from public.venta_items i where i.venta_id = new.id and i.producto_id is not null;
  end if;
  return null;
end $$;
drop trigger if exists ventas_stock on public.ventas;
create trigger ventas_stock after update of anulada on public.ventas
  for each row execute function public.stock_por_anulacion();

-- Conteo de un estante (o de un artículo desde su ficha): p_items [{producto_id, cantidad}]
create or replace function public.guardar_conteo(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_x jsonb;
  v_id uuid;
  v_n integer;
  v_antes integer;
  v_cont integer := 0;
  v_nuevos integer := 0;
  v_dif integer := 0;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 1000 then
    raise exception 'Conteo inválido' using errcode = '22023';
  end if;
  for v_x in select * from jsonb_array_elements(p_items) loop
    v_id := nullif(v_x ->> 'producto_id', '')::uuid;
    v_n := (v_x ->> 'cantidad')::integer;
    if v_id is null or v_n is null or v_n not between 0 and 99999 then
      raise exception 'Hay una cantidad inválida' using errcode = '22023';
    end if;
    continue when not exists (select 1 from public.productos where id = v_id);
    select cantidad into v_antes from public.stock where producto_id = v_id;
    if v_antes is null then v_nuevos := v_nuevos + 1;
    elsif v_antes <> v_n then v_dif := v_dif + 1;
    end if;
    perform public.stock_fijar(v_id, v_n, 'conteo', coalesce(nullif(btrim(v_x ->> 'nota'), ''), 'Conteo'));
    v_cont := v_cont + 1;
  end loop;
  return jsonb_build_object('contados', v_cont, 'nuevos', v_nuevos, 'diferencias', v_dif);
end $$;
revoke all on function public.guardar_conteo(jsonb) from public, anon;
grant execute on function public.guardar_conteo(jsonb) to authenticated;

-- Dejar de llevar el stock de un artículo (vuelve a «sin contar»)
create or replace function public.dejar_de_contar(p_producto uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  delete from public.stock where producto_id = p_producto;
end $$;
revoke all on function public.dejar_de_contar(uuid) from public, anon;
grant execute on function public.dejar_de_contar(uuid) to authenticated;

-- Lo que entra con una factura: p_items [{producto_id, cantidad, nuevo}].
-- Los creados con esa factura empiezan a contarse con lo que llegó; los que ya estaban suman
-- sólo si ya se cuentan (si no, no sabemos cuántos había antes).
create or replace function public.ingresar_stock(p_items jsonb, p_referencia text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_x jsonb;
  v_id uuid;
  v_n integer;
  v_art integer := 0;
  v_uni integer := 0;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 1000 then
    raise exception 'Datos inválidos' using errcode = '22023';
  end if;
  for v_x in select * from jsonb_array_elements(p_items) loop
    v_id := nullif(v_x ->> 'producto_id', '')::uuid;
    v_n := floor(coalesce((v_x ->> 'cantidad')::numeric, 0))::integer;
    continue when v_id is null or v_n not between 1 and 99999;
    continue when not exists (select 1 from public.productos where id = v_id);
    if exists (select 1 from public.stock where producto_id = v_id) then
      perform public.stock_fijar(v_id, null, 'ingreso', coalesce(p_referencia, 'Factura'), v_n);
    elsif coalesce((v_x ->> 'nuevo')::boolean, false) then
      perform public.stock_fijar(v_id, v_n, 'ingreso', coalesce(p_referencia, 'Factura'));
    else
      continue;
    end if;
    v_art := v_art + 1;
    v_uni := v_uni + v_n;
  end loop;
  return jsonb_build_object('articulos', v_art, 'unidades', v_uni);
end $$;
revoke all on function public.ingresar_stock(jsonb, text) from public, anon;
grant execute on function public.ingresar_stock(jsonb, text) to authenticated;

-- Resumen para la pantalla de stock
create or replace function public.resumen_stock()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'articulos', count(*) filter (where p.estado <> 'archivado'),
      'contados', count(s.producto_id) filter (where p.estado <> 'archivado'),
      'agotados', count(*) filter (where p.estado <> 'archivado' and s.cantidad = 0),
      'pocas', count(*) filter (where p.estado <> 'archivado' and s.cantidad between 1 and 2),
      'hace_mucho', count(*) filter (where p.estado <> 'archivado' and s.producto_id is not null
                                        and coalesce(s.contado_en, s.actualizado) < now() - interval '90 days'))
      from public.productos p left join public.stock s on s.producto_id = p.id
  );
end $$;
revoke all on function public.resumen_stock() from public, anon;
grant execute on function public.resumen_stock() to authenticated;

-- Para pedir: lo contado que se está terminando, según lo que se vendió.
-- sugerido = lo que se vendería en p_cobertura días al ritmo de los últimos p_dias, menos lo que hay.
create or replace function public.para_pedir(p_dias integer default 30, p_cobertura integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x order by x.proveedor nulls last, x.marca nulls last, x.nombre)
      from (
        select p.id, p.sku, p.nombre, s.cantidad as stock, pr.nombre as proveedor, m.nombre as marca,
               coalesce(v.vendidos, 0) as vendidos,
               greatest(0, ceil(coalesce(v.vendidos, 0)::numeric * greatest(p_cobertura, 1) / greatest(p_dias, 1))::integer - s.cantidad) as sugerido
          from public.stock s
          join public.productos p on p.id = s.producto_id and p.estado <> 'archivado'
          left join public.proveedores pr on pr.id = p.proveedor_id
          left join public.marcas m on m.id = p.marca_id
          left join lateral (
            select sum(i.cantidad)::integer as vendidos
              from public.venta_items i join public.ventas ve on ve.id = i.venta_id
             where i.producto_id = p.id and not ve.anulada
               and ve.fecha >= now() - make_interval(days => greatest(p_dias, 1))) v on true
      ) x
     where x.stock <= 2 or x.sugerido > 0
  ), '[]'::jsonb);
end $$;
revoke all on function public.para_pedir(integer, integer) from public, anon;
grant execute on function public.para_pedir(integer, integer) to authenticated;

-- Consultar precio / Cobrar: también cuántos hay (null = sin contar)
create or replace function public.consulta_mostrador(p_codigo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cod text := upper(btrim(coalesce(p_codigo, '')));
  v_id  uuid;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if v_cod = '' then return null; end if;
  select id into v_id from public.productos where sku = v_cod;
  if v_id is null then
    select producto_id into v_id from public.codigos where codigo = v_cod;
  end if;
  if v_id is null then
    if char_length(v_cod) <= 40 then
      insert into public.codigos_no_encontrados (codigo) values (v_cod)
      on conflict (codigo) do update set veces = public.codigos_no_encontrados.veces + 1, ultima_vez = now();
    end if;
    return jsonb_build_object('encontrado', false, 'codigo', v_cod);
  end if;
  return (
    select jsonb_build_object(
      'encontrado', true, 'codigo', v_cod,
      'id', p.id, 'sku', p.sku, 'nombre', p.nombre, 'marca', m.nombre,
      'precio', p.precio,
      'precio_anterior', case when p.en_oferta then p.precio_anterior end,
      'en_oferta', p.en_oferta,
      'disponibilidad', p.disponibilidad, 'estado', p.estado,
      'stock', s.cantidad,
      'ruta_thumb', img.ruta_thumb, 'ruta_full', img.ruta_full)
      from public.productos p
      left join public.marcas m on m.id = p.marca_id
      left join public.stock s on s.producto_id = p.id
      left join lateral (select i.ruta_thumb, i.ruta_full from public.imagenes i
                          where i.producto_id = p.id order by i.orden, i.creado limit 1) img on true
     where p.id = v_id);
end $$;

-- Outlet: unidades con una falla que se venden más baratas. No son otro artículo: son unidades del mismo, apartadas,
-- con su propio código, su precio y la falla escrita y en foto.
--  · Se imprime una etiqueta con ese código para pegar encima del código de barras original: al escanearla, Cobrar y
--    Consultar toman el precio de outlet (un solo escaneo).
--  · La web tiene su sección Outlet, con la foto de la falla (Ley 24.240 art. 9: hay que avisar el defecto a la vista).
--  · Al cobrar descuenta de las que quedan; si se anula la venta, vuelve. No se borran: se retiran.
-- El código es un EAN-13 que empieza con «21» (los propios de los artículos empiezan con «20»; todo ese rango es de uso interno).

create table public.outlet (
  id           bigint generated always as identity primary key,
  codigo       text unique check (public.ean13_valido(codigo) and codigo like '21%'),
  producto_id  uuid not null references public.productos(id) on delete cascade,
  falla        text not null check (char_length(btrim(falla)) between 4 and 300),   -- se le muestra al cliente
  precio       numeric(12,2) not null check (precio > 0),
  cantidad     integer not null default 1 check (cantidad between 1 and 999),       -- las que tienen la misma falla
  vendidas     integer not null default 0 check (vendidas >= 0),
  fotos        jsonb not null default '[]' check (jsonb_typeof(fotos) = 'array' and jsonb_array_length(fotos) <= 4),   -- [{thumb, full}] en «productos»
  en_web       boolean not null default true,
  creado       timestamptz not null default now(),
  creado_por   uuid default auth.uid() references auth.users(id) on delete set null,
  retirado_en  timestamptz,                                                          -- se tiró, se devolvió o se arregló
  retirado_por uuid references auth.users(id) on delete set null,
  motivo       text check (char_length(motivo) <= 200)
);
create index outlet_producto on public.outlet (producto_id);

alter table public.outlet enable row level security;
revoke all on public.outlet from anon, authenticated;
create policy outlet_leer on public.outlet for select to authenticated using (public.es_staff());
grant select on public.outlet to authenticated;
create trigger auditar after insert or update on public.outlet for each row execute function public.auditar();
create trigger cambio_catalogo after insert or update or delete or truncate on public.outlet
  for each statement execute function public.marcar_cambio_catalogo();

create function public.outlet_codigo()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.codigo := '21' || lpad(new.id::text, 10, '0');
  new.codigo := new.codigo || public.ean13_digito(new.codigo);
  return new;
end $$;
create trigger outlet_codigo before insert on public.outlet for each row execute function public.outlet_codigo();

-- ------------------------------------------------------------------ lo que ve el cliente
-- Solo de artículos publicados. El precio de antes sale si la web ya mostraba ese precio.
create view public.v_outlet with (security_barrier = true) as
select o.id, p.sku, p.slug, p.nombre, m.nombre as marca, c.nombre as categoria, c.slug as categoria_slug,
       o.precio, case when (p.mostrar_precio or p.en_oferta) and p.precio > o.precio then p.precio end as precio_normal,
       o.falla, o.fotos, img.ruta_thumb, (o.cantidad - o.vendidas) as quedan, o.creado
  from public.outlet o
  join public.productos p on p.id = o.producto_id and p.estado = 'publicado'
  join public.categorias c on c.id = p.categoria_id and c.activa
  left join public.marcas m on m.id = p.marca_id
  left join lateral (select i.ruta_thumb from public.imagenes i where i.producto_id = p.id order by i.orden, i.creado limit 1) img on true
 where o.en_web and o.retirado_en is null and o.vendidas < o.cantidad;
revoke all on public.v_outlet from anon, authenticated;
grant select on public.v_outlet to anon, authenticated;

-- ------------------------------------------------------------------ panel
create function public.outlet_lista(p_cerrados boolean default false, p_producto uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', o.id, 'codigo', o.codigo, 'producto_id', o.producto_id, 'sku', p.sku, 'nombre', p.nombre, 'precio_normal', p.precio,
             'publicado', p.estado = 'publicado', 'ruta_thumb', img.ruta_thumb, 'falla', o.falla, 'precio', o.precio, 'cantidad', o.cantidad,
             'vendidas', o.vendidas, 'fotos', o.fotos, 'en_web', o.en_web, 'creado', o.creado, 'quien', coalesce(nullif(a.nombre, ''), a.email),
             'retirado_en', o.retirado_en, 'motivo', o.motivo) order by o.creado desc, o.id desc)
      from (select * from public.outlet
             where (retirado_en is not null or vendidas >= cantidad) = coalesce(p_cerrados, false)
               and (p_producto is null or producto_id = p_producto)
             order by creado desc limit case when p_cerrados then 100 end) o
      join public.productos p on p.id = o.producto_id
      left join lateral (select i.ruta_thumb from public.imagenes i where i.producto_id = p.id order by i.orden, i.creado limit 1) img on true
      left join public.perfiles a on a.id = o.creado_por), '[]'::jsonb);
end $$;

-- p: {id?, producto_id, falla, precio, cantidad, fotos: [{thumb, full}], en_web}. Devuelve id y código.
create function public.guardar_outlet(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id    bigint := nullif(p ->> 'id', '')::bigint;
  v_falla text := btrim(regexp_replace(coalesce(p ->> 'falla', ''), '\s+', ' ', 'g'));
  v_prec  numeric := round(nullif(p ->> 'precio', '')::numeric, 2);
  v_cant  integer := coalesce((p ->> 'cantidad')::int, 1);
  v_fotos jsonb := coalesce(p -> 'fotos', '[]'::jsonb);
  v_lista numeric;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if char_length(v_falla) not between 4 and 300 then
    raise exception 'Escribí qué falla tiene: es lo que lee el cliente' using errcode = '22023';
  end if;
  if coalesce(v_prec, 0) <= 0 then
    raise exception 'Poné el precio de outlet' using errcode = '22023';
  end if;
  if v_cant not between 1 and 999 then
    raise exception 'La cantidad no es válida' using errcode = '22023';
  end if;
  if jsonb_typeof(v_fotos) <> 'array' or jsonb_array_length(v_fotos) > 4
     or exists (select 1 from jsonb_array_elements(v_fotos) f
                 where coalesce(f ->> 'thumb', '') !~ '^[0-9]{4}-[0-9]{2}/[0-9a-z-]+\.(webp|jpg)$' or coalesce(f ->> 'full', '') !~ '^[0-9]{4}-[0-9]{2}/[0-9a-z-]+\.(webp|jpg)$') then
    raise exception 'Se pueden guardar hasta 4 fotos' using errcode = '22023';
  end if;
  if coalesce((p ->> 'en_web')::boolean, true) and jsonb_array_length(v_fotos) = 0 then
    raise exception 'Para mostrarlo en la web hace falta una foto de la falla' using errcode = '22023';
  end if;
  if v_id is null then
    select precio into v_lista from public.productos where id = nullif(p ->> 'producto_id', '')::uuid and estado <> 'archivado';
    if not found then
      raise exception 'Elegí el artículo' using errcode = '22023';
    end if;
  else
    select pr.precio into v_lista from public.outlet o join public.productos pr on pr.id = o.producto_id where o.id = v_id;
  end if;
  if v_prec >= v_lista then
    raise exception 'El precio de outlet tiene que ser menor que el de lista' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.outlet (producto_id, falla, precio, cantidad, fotos, en_web)
    values ((p ->> 'producto_id')::uuid, v_falla, v_prec, v_cant, v_fotos, coalesce((p ->> 'en_web')::boolean, true))
    returning id into v_id;
  else
    update public.outlet set falla = v_falla, precio = v_prec, cantidad = v_cant, fotos = v_fotos, en_web = coalesce((p ->> 'en_web')::boolean, en_web)
     where id = v_id and retirado_en is null and v_cant >= vendidas;
    if not found then
      raise exception 'Ese outlet ya no está en venta, o ya se vendieron más de esa cantidad' using errcode = 'P0002';
    end if;
  end if;
  return (select jsonb_build_object('id', id, 'codigo', codigo) from public.outlet where id = v_id);
end $$;

-- p_accion: retirar (con el motivo) | volver
create function public.cambiar_outlet(p_id bigint, p_accion text, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if p_accion = 'retirar' then
    update public.outlet set retirado_en = now(), retirado_por = auth.uid(), motivo = nullif(btrim(p_motivo), '') where id = p_id and retirado_en is null;
  elsif p_accion = 'volver' then
    update public.outlet set retirado_en = null, retirado_por = null, motivo = null where id = p_id and retirado_en is not null;
  else
    raise exception 'Acción desconocida' using errcode = '22023';
  end if;
  if not found then
    raise exception 'Ese outlet no existe o ya cambió: actualizá la pantalla' using errcode = 'P0002';
  end if;
end $$;

revoke all on function public.outlet_lista(boolean, uuid), public.guardar_outlet(jsonb), public.cambiar_outlet(bigint, text, text), public.outlet_codigo() from public, anon, authenticated;
grant execute on function public.outlet_lista(boolean, uuid), public.guardar_outlet(jsonb), public.cambiar_outlet(bigint, text, text) to authenticated;

create function public.mover_outlet_al_unir()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.outlet set producto_id = new.unido_a where producto_id = new.id;
  return null;
end $$;
revoke all on function public.mover_outlet_al_unir() from public, anon, authenticated;
create trigger mover_outlet after update of unido_a on public.productos
  for each row when (new.unido_a is not null and new.unido_a is distinct from old.unido_a)
  execute function public.mover_outlet_al_unir();

-- ------------------------------------------------------------------ vender y anular
-- Lo vendido queda atado a la unidad de outlet. Si se vende una que ya figuraba vendida, la venta se guarda igual (la
-- tienen en la mano) y en Outlet se ve que se pasó, para corregirlo.
alter table public.venta_items add column outlet_id bigint references public.outlet(id) on delete set null;
create index venta_items_outlet on public.venta_items (outlet_id) where outlet_id is not null;

create function public.outlet_vendido()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.outlet set vendidas = vendidas + new.cantidad where id = new.outlet_id;
  return null;
end $$;
create trigger outlet_vendido after insert on public.venta_items for each row when (new.outlet_id is not null) execute function public.outlet_vendido();

create function public.outlet_venta_anulada()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.outlet o set vendidas = greatest(0, o.vendidas - i.n)
    from (select outlet_id, sum(cantidad)::int as n from public.venta_items where venta_id = new.id and outlet_id is not null group by 1) i
   where o.id = i.outlet_id;
  return null;
end $$;
create trigger outlet_venta_anulada after update of anulada on public.ventas for each row when (new.anulada and not old.anulada) execute function public.outlet_venta_anulada();
revoke all on function public.outlet_vendido(), public.outlet_venta_anulada() from public, anon, authenticated;

-- Consultar y Cobrar: igual que antes, y además reconoce la etiqueta de outlet
create or replace function public.consulta_mostrador(p_codigo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cod text := upper(btrim(coalesce(p_codigo, '')));
  v_id  uuid;
  v_out public.outlet;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if v_cod = '' then return null; end if;
  if v_cod like '21%' then
    select * into v_out from public.outlet where codigo = v_cod;
    v_id := v_out.producto_id;
  end if;
  if v_id is null then
    select id into v_id from public.productos where sku = v_cod;
  end if;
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
      'ruta_thumb', img.ruta_thumb, 'ruta_full', img.ruta_full,
      -- si se escaneó la etiqueta de outlet, esa unidad; si no, cuántas de este artículo hay en outlet
      'outlet', case when v_out.id is not null then jsonb_build_object('id', v_out.id, 'precio', v_out.precio, 'falla', v_out.falla,
                  'quedan', case when v_out.retirado_en is null then greatest(v_out.cantidad - v_out.vendidas, 0) else 0 end) end,
      'outlet_hay', case when v_out.id is null then (select jsonb_build_object('unidades', sum(o.cantidad - o.vendidas)::int, 'desde', min(o.precio))
                  from public.outlet o where o.producto_id = p.id and o.retirado_en is null and o.vendidas < o.cantidad having count(*) > 0) end)
      from public.productos p
      left join public.marcas m on m.id = p.marca_id
      left join lateral (select i.ruta_thumb, i.ruta_full from public.imagenes i
                          where i.producto_id = p.id order by i.orden, i.creado limit 1) img on true
     where p.id = v_id);
end $$;

-- Cobrar: igual que antes; el renglón puede traer «outlet_id»
create or replace function public.cobrar(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_items  jsonb := p -> 'items';
  v_forma  public.formas_pago;
  v_gift   public.gift_cards;
  v_persona public.fiado_personas;
  v_sub    numeric(12,2);
  v_cubre  numeric(12,2) := 0;
  v_resto  numeric(12,2);
  v_vuelto numeric(12,2) := 0;
  v_id     bigint;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if jsonb_typeof(v_items) is distinct from 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'La cuenta está vacía' using errcode = '22023';
  end if;
  if jsonb_array_length(v_items) > 200 then
    raise exception 'Demasiados renglones' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_items) x
              where jsonb_typeof(x) <> 'object'
                 or nullif(x ->> 'precio', '') is null or (x ->> 'precio')::numeric < 0
                 or coalesce((x ->> 'cantidad')::int, 0) not between 1 and 999
                 or char_length(btrim(coalesce(x ->> 'nombre', ''))) = 0) then
    raise exception 'Hay un renglón sin precio o con cantidad inválida' using errcode = '22023';
  end if;
  select round(sum((x ->> 'precio')::numeric * (x ->> 'cantidad')::int), 2) into v_sub
    from jsonb_array_elements(v_items) x;

  if nullif(btrim(p ->> 'gift_card'), '') is not null then
    if v_sub <= 0 then
      raise exception 'La cuenta está en cero: no hace falta usar la gift card' using errcode = '22023';
    end if;
    v_gift := public.gift_card_valida(p ->> 'gift_card');
    v_cubre := least(v_gift.monto, v_sub);
    if coalesce((p ->> 'devolver')::boolean, true) then
      v_vuelto := v_gift.monto - v_cubre;
    end if;
  end if;
  v_resto := v_sub - v_cubre;

  if v_resto > 0 or v_gift.id is null then
    if nullif(p ->> 'persona', '') is not null then
      select * into v_persona from public.fiado_personas where id = (p ->> 'persona')::bigint for update;
      if not found then
        raise exception 'Elegí a quién se le anota' using errcode = '22023';
      end if;
      if v_resto <= 0 then
        raise exception 'No hay nada para anotar: el total es cero' using errcode = '22023';
      end if;
    else
      select * into v_forma from public.formas_pago where id = nullif(p ->> 'forma_pago', '')::int and activa;
      if not found then
        raise exception 'Elegí la forma de pago' using errcode = '22023';
      end if;
    end if;
  end if;

  insert into public.ventas (forma_pago, recargo, cuotas, subtotal, total, fiado_persona_id, gift_card_id, gift_monto, gift_vuelto)
  values (case when v_persona.id is not null then 'Fiado' when v_forma.id is not null then v_forma.nombre else 'Gift card' end,
          coalesce(v_forma.recargo, 0), coalesce(v_forma.cuotas, 1), v_sub,
          v_cubre + round(v_resto * (1 + coalesce(v_forma.recargo, 0) / 100), 2),
          v_persona.id, v_gift.id, v_cubre, v_vuelto)
  returning id into v_id;

  insert into public.venta_items (venta_id, producto_id, sku, nombre, precio, cantidad, outlet_id)
  select v_id, pr.id, pr.sku, left(btrim(x ->> 'nombre'), 200), round((x ->> 'precio')::numeric, 2), (x ->> 'cantidad')::int, o.id
    from jsonb_array_elements(v_items) x
    left join public.productos pr on pr.id = nullif(x ->> 'producto_id', '')::uuid
    left join public.outlet o on o.id = nullif(x ->> 'outlet_id', '')::bigint and o.producto_id = pr.id;

  if v_gift.id is not null then
    update public.gift_cards set usada_en = now(), usada_por = auth.uid() where id = v_gift.id;
  end if;
  if v_persona.id is not null then
    update public.fiado_personas set archivada = false where id = v_persona.id and archivada;
    insert into public.fiado_movimientos (persona_id, tipo, monto, venta_id, detalle)
    values (v_persona.id, 'fiado', v_resto, v_id,
            (select left(string_agg(case when i.cantidad > 1 then i.cantidad || '× ' else '' end || i.nombre, ', ' order by i.id), 300)
               from public.venta_items i where i.venta_id = v_id));
  end if;
  return (select jsonb_build_object('id', id, 'total', total, 'vuelto', gift_vuelto, 'gift_monto', gift_monto) from public.ventas where id = v_id);
end $$;

-- Guardados: lo de outlet también se le puede guardar a un cliente, con su precio
alter table public.guardado_items add column outlet_id bigint references public.outlet(id) on delete set null;

create or replace function public.guardados_lista(p_cerrados boolean default false)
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
                        'id', i.id, 'producto_id', i.producto_id, 'sku', i.sku, 'nombre', i.nombre, 'outlet_id', i.outlet_id,
                        'precio', i.precio, 'precio_fecha', i.precio_fecha, 'cantidad', i.cantidad, 'precio_hoy', coalesce(o.precio, p.precio), 'ruta_thumb', img.ruta_thumb)
                      order by i.id)
                 from public.guardado_items i
                 left join public.productos p on p.id = i.producto_id
                 left join public.outlet o on o.id = i.outlet_id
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

create or replace function public.guardar_guardado(p jsonb)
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

  insert into public.guardado_items (guardado_id, producto_id, sku, nombre, precio, cantidad, precio_fecha, outlet_id)
  select v_id, pr.id, pr.sku, left(btrim(x.valor ->> 'nombre'), 200), round((x.valor ->> 'precio')::numeric, 2), (x.valor ->> 'cantidad')::int,
         coalesce((select min((a ->> 'precio_fecha')::timestamptz) from jsonb_array_elements(v_antes) a
                    where (a ->> 'producto_id') is not distinct from nullif(x.valor ->> 'producto_id', '')
                      and a ->> 'nombre' = left(btrim(x.valor ->> 'nombre'), 200)
                      and (a ->> 'precio')::numeric is not distinct from round((x.valor ->> 'precio')::numeric, 2)), now()), o.id
    from jsonb_array_elements(v_items) with ordinality x(valor, orden)
    left join public.productos pr on pr.id = nullif(x.valor ->> 'producto_id', '')::uuid
    left join public.outlet o on o.id = nullif(x.valor ->> 'outlet_id', '')::bigint and o.producto_id = pr.id
   order by x.orden;
  return v_id;
end $$;

create or replace function public.actualizar_precios_guardado(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  perform 1 from public.guardados where id = p_id and estado = 'guardado' and not pagado for update;
  if not found then
    raise exception 'Ese guardado no existe o ya se cobró' using errcode = 'P0002';
  end if;
  update public.guardado_items i set precio = coalesce(o.precio, p.precio), precio_fecha = now()
    from public.guardado_items g join public.productos p on p.id = g.producto_id left join public.outlet o on o.id = g.outlet_id
   where i.guardado_id = p_id and g.id = i.id and coalesce(o.precio, p.precio) is not null;
end $$;

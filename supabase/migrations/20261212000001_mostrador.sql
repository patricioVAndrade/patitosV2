-- Mostrador: consultar precios escaneando y cobrar más rápido.
--  · formas_pago: recargo (%) y cuotas, editables por el admin. El precio cargado es el de lista
--    (efectivo / transferencia / débito).
--  · ventas + venta_items: se guardan al tocar «Cobrado», con el precio de ese momento. No se
--    borran: se anulan (y no suman en los totales).
--  · codigos_no_encontrados: lo que se escaneó y no estaba cargado, para completarlo.
-- El cobro en sí (caja, redondeo, descuentos) sigue siendo a mano.

-- ------------------------------------------------------------------ formas de pago
create table public.formas_pago (
  id       smallint generated always as identity primary key,
  nombre   text not null unique check (char_length(btrim(nombre)) between 2 and 40),
  recargo  numeric(5,2) not null default 0 check (recargo between -50 and 200),   -- %
  cuotas   smallint not null default 1 check (cuotas between 1 and 24),
  orden    smallint not null default 0,
  activa   boolean not null default true
);
alter table public.formas_pago enable row level security;
revoke all on public.formas_pago from anon;
create policy formas_pago_leer  on public.formas_pago for select to authenticated using (public.es_staff());
create policy formas_pago_admin on public.formas_pago for all    to authenticated using (public.es_admin()) with check (public.es_admin());
grant select, insert, update, delete on public.formas_pago to authenticated;

insert into public.formas_pago (nombre, recargo, cuotas, orden) values
  ('Efectivo', 0, 1, 1),
  ('Transferencia', 0, 1, 2),
  ('Débito', 0, 1, 3),
  ('Crédito 1 cuota', 5, 1, 4),
  ('Crédito 2 cuotas', 10, 2, 5),
  ('Crédito 3 cuotas', 15, 3, 6);

-- ------------------------------------------------------------------ ventas
create table public.ventas (
  id          bigint generated always as identity primary key,
  fecha       timestamptz not null default now(),
  usuario_id  uuid default auth.uid() references auth.users(id) on delete set null,
  forma_pago  text not null,                 -- nombre en ese momento (si después la renombran, queda)
  recargo     numeric(5,2) not null default 0,
  cuotas      smallint not null default 1,
  subtotal    numeric(12,2) not null check (subtotal >= 0),   -- a precio de lista
  total       numeric(12,2) not null check (total >= 0),      -- con el recargo
  anulada     boolean not null default false,
  anulada_por uuid references auth.users(id) on delete set null,
  anulada_en  timestamptz
);
create index ventas_fecha on public.ventas (fecha desc);

create table public.venta_items (
  id           bigint generated always as identity primary key,
  venta_id     bigint not null references public.ventas(id) on delete cascade,
  producto_id  uuid references public.productos(id) on delete set null,
  sku          text,
  nombre       text not null,
  precio       numeric(12,2) not null check (precio >= 0),  -- unitario, de lista
  cantidad     integer not null check (cantidad between 1 and 999)
);
create index venta_items_venta on public.venta_items (venta_id);
create index venta_items_producto on public.venta_items (producto_id);

alter table public.ventas enable row level security;
alter table public.venta_items enable row level security;
revoke all on public.ventas, public.venta_items from anon;
create policy ventas_leer on public.ventas for select to authenticated using (public.es_staff());
create policy venta_items_leer on public.venta_items for select to authenticated using (public.es_staff());
grant select on public.ventas, public.venta_items to authenticated;

-- ------------------------------------------------------------------ códigos no encontrados
create table public.codigos_no_encontrados (
  codigo      text primary key check (codigo = upper(btrim(codigo)) and codigo <> ''),
  veces       integer not null default 1,
  ultima_vez  timestamptz not null default now()
);
alter table public.codigos_no_encontrados enable row level security;
revoke all on public.codigos_no_encontrados from anon;
create policy no_encontrados_staff on public.codigos_no_encontrados for all to authenticated
  using (public.es_staff()) with check (public.es_staff());
grant select, delete on public.codigos_no_encontrados to authenticated;

-- Al asignarle el código a un artículo, sale de la lista de no encontrados
create or replace function public.codigo_ya_no_falta() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.codigos_no_encontrados where codigo = new.codigo;
  return new;
end $$;
create trigger codigos_ya_no_falta after insert on public.codigos
  for each row execute function public.codigo_ya_no_falta();

-- ------------------------------------------------------------------ consultar un código
-- Precio REAL de venta (aunque no se muestre en la web), para el mostrador.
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
      'ruta_thumb', img.ruta_thumb, 'ruta_full', img.ruta_full)
      from public.productos p
      left join public.marcas m on m.id = p.marca_id
      left join lateral (select i.ruta_thumb, i.ruta_full from public.imagenes i
                          where i.producto_id = p.id order by i.orden, i.creado limit 1) img on true
     where p.id = v_id);
end $$;

-- ------------------------------------------------------------------ cobrar
-- p_items: [{"producto_id": uuid | null, "nombre": "…", "precio": 1234.5, "cantidad": 2}, …]
create or replace function public.registrar_venta(p_forma_pago integer, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_forma public.formas_pago;
  v_sub   numeric(12,2);
  v_id    bigint;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select * into v_forma from public.formas_pago where id = p_forma_pago and activa;
  if not found then
    raise exception 'Elegí la forma de pago' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La cuenta está vacía' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'Demasiados renglones' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) x
              where jsonb_typeof(x) <> 'object'
                 or nullif(x ->> 'precio', '') is null or (x ->> 'precio')::numeric < 0
                 or coalesce((x ->> 'cantidad')::int, 0) not between 1 and 999
                 or char_length(btrim(coalesce(x ->> 'nombre', ''))) = 0) then
    raise exception 'Hay un renglón sin precio o con cantidad inválida' using errcode = '22023';
  end if;

  select round(sum((x ->> 'precio')::numeric * (x ->> 'cantidad')::int), 2) into v_sub
    from jsonb_array_elements(p_items) x;

  insert into public.ventas (forma_pago, recargo, cuotas, subtotal, total)
  values (v_forma.nombre, v_forma.recargo, v_forma.cuotas, v_sub, round(v_sub * (1 + v_forma.recargo / 100), 2))
  returning id into v_id;

  insert into public.venta_items (venta_id, producto_id, sku, nombre, precio, cantidad)
  select v_id, p.id, p.sku, left(btrim(x ->> 'nombre'), 200), round((x ->> 'precio')::numeric, 2), (x ->> 'cantidad')::int
    from jsonb_array_elements(p_items) x
    left join public.productos p on p.id = nullif(x ->> 'producto_id', '')::uuid;

  return (select jsonb_build_object('id', id, 'total', total) from public.ventas where id = v_id);
end $$;

create or replace function public.anular_venta(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  update public.ventas set anulada = true, anulada_por = auth.uid(), anulada_en = now()
   where id = p_id and not anulada;
  if not found then
    raise exception 'La venta no existe o ya estaba anulada' using errcode = 'P0002';
  end if;
end $$;

-- Ventas de un día (hora argentina), con totales por forma de pago (sin las anuladas)
create or replace function public.ventas_del_dia(p_dia date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_dia date := coalesce(p_dia, (now() at time zone 'America/Argentina/Buenos_Aires')::date);
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return (
    with v as (
      select * from public.ventas
       where (fecha at time zone 'America/Argentina/Buenos_Aires')::date = v_dia
    )
    select jsonb_build_object(
      'dia', v_dia,
      'cantidad', (select count(*) from v where not anulada),
      'total', coalesce((select sum(total) from v where not anulada), 0),
      'por_forma', coalesce((
        select jsonb_agg(jsonb_build_object('forma_pago', forma_pago, 'cantidad', n, 'total', t) order by t desc)
          from (select forma_pago, count(*) as n, sum(total) as t from v where not anulada group by forma_pago) f), '[]'::jsonb),
      'ventas', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', v.id, 'fecha', v.fecha, 'forma_pago', v.forma_pago, 'recargo', v.recargo, 'cuotas', v.cuotas,
                 'subtotal', v.subtotal, 'total', v.total, 'anulada', v.anulada,
                 'quien', coalesce(pe.nombre, pe.email),
                 'items', (select jsonb_agg(jsonb_build_object('nombre', i.nombre, 'sku', i.sku, 'precio', i.precio, 'cantidad', i.cantidad) order by i.id)
                             from public.venta_items i where i.venta_id = v.id))
               order by v.fecha desc)
          from v left join public.perfiles pe on pe.id = v.usuario_id), '[]'::jsonb)
    )
  );
end $$;

revoke all on function public.consulta_mostrador(text), public.registrar_venta(integer, jsonb),
  public.anular_venta(bigint), public.ventas_del_dia(date) from public, anon;
grant execute on function public.consulta_mostrador(text), public.registrar_venta(integer, jsonb),
  public.anular_venta(bigint), public.ventas_del_dia(date) to authenticated;

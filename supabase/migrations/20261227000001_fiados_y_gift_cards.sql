-- Fiados y gift cards.
--  · fiado_personas: quién saca fiado. fiado_movimientos: cada fiado y cada pago, con fecha, hora y
--    quién lo anotó. No se borran: se anulan. Los pagos cancelan primero lo más viejo.
--  · gift_cards: el código lo inventa la base (al azar). Vale una sola vez, hasta su vencimiento y
--    solo si está dada de alta acá: una copia o un código inventado no pasan.
--  · cobrar(): una venta con forma de pago, gift card, fiado, o gift card + el resto con otra cosa.
--    registrar_venta() sigue andando igual (llama a cobrar).
--  · ventas_periodo(): además de lo vendido, lo que entró en la caja (un fiado no entra hasta que se
--    paga; una gift card entra cuando se vende, no cuando se usa).
-- Las tablas se leen siendo del personal y se escriben solo con estas funciones.

-- ------------------------------------------------------------------ tablas
create table public.fiado_personas (
  id            bigint generated always as identity primary key,
  nombre        text not null check (char_length(btrim(nombre)) between 2 and 80),
  telefono      text check (char_length(telefono) <= 30),
  nota          text check (char_length(nota) <= 200),
  avisar_desde  timestamptz,                    -- «avisarme en 7 días»: hasta entonces no aparece en los avisos
  archivada     boolean not null default false,
  creado        timestamptz not null default now(),
  creado_por    uuid default auth.uid() references auth.users(id) on delete set null
);

create table public.gift_cards (
  id          bigint generated always as identity primary key,
  codigo      text not null unique check (codigo ~ '^GC[2-9A-HJ-NP-Z]{8}$'),
  para        text check (char_length(para) <= 40),
  de          text check (char_length(de) <= 40),
  monto       numeric(12,2) not null check (monto > 0),
  vence       date not null,                    -- vale hasta ese día inclusive
  diseno      text not null default 'globos' check (char_length(diseno) <= 30),
  forma_pago  text,                             -- cómo la pagó quien la compró (null = no se cobró)
  cobrado     numeric(12,2) not null default 0 check (cobrado >= 0),
  creado      timestamptz not null default now(),
  creado_por  uuid default auth.uid() references auth.users(id) on delete set null,
  usada_en    timestamptz,
  usada_por   uuid references auth.users(id) on delete set null,
  anulada_en  timestamptz,
  anulada_por uuid references auth.users(id) on delete set null
);
create index gift_cards_creado on public.gift_cards (creado desc);

alter table public.ventas
  add column fiado_persona_id bigint references public.fiado_personas(id),
  add column gift_card_id     bigint references public.gift_cards(id),
  add column gift_monto       numeric(12,2) not null default 0 check (gift_monto >= 0),   -- lo que cubrió la gift card
  add column gift_vuelto      numeric(12,2) not null default 0 check (gift_vuelto >= 0);  -- lo que se devolvió porque sobraba

create table public.fiado_movimientos (
  id          bigint generated always as identity primary key,
  persona_id  bigint not null references public.fiado_personas(id),
  fecha       timestamptz not null default now(),
  tipo        text not null check (tipo in ('fiado', 'pago')),
  monto       numeric(12,2) not null check (monto > 0),
  detalle     text check (char_length(detalle) <= 300),
  forma_pago  text,                             -- solo en los pagos
  venta_id    bigint references public.ventas(id),
  usuario_id  uuid default auth.uid() references auth.users(id) on delete set null,
  anulado     boolean not null default false,
  anulado_por uuid references auth.users(id) on delete set null,
  anulado_en  timestamptz
);
create index fiado_movimientos_persona on public.fiado_movimientos (persona_id, fecha);
create index fiado_movimientos_venta on public.fiado_movimientos (venta_id) where venta_id is not null;
create index fiado_movimientos_pagos on public.fiado_movimientos (fecha) where tipo = 'pago';

alter table public.fiado_personas enable row level security;
alter table public.fiado_movimientos enable row level security;
alter table public.gift_cards enable row level security;
revoke all on public.fiado_personas, public.fiado_movimientos, public.gift_cards from anon, authenticated;
create policy fiado_personas_leer on public.fiado_personas for select to authenticated using (public.es_staff());
create policy fiado_movimientos_leer on public.fiado_movimientos for select to authenticated using (public.es_staff());
create policy gift_cards_leer on public.gift_cards for select to authenticated using (public.es_staff());
grant select on public.fiado_personas, public.fiado_movimientos, public.gift_cards to authenticated;

create trigger auditar after insert or update on public.fiado_personas for each row execute function public.auditar();

insert into public.config (clave, valor, descripcion) values
  ('fiados', '{"dias": 30}', 'Fiados: a los cuántos días sin pagar aparece el aviso')
on conflict (clave) do nothing;

-- ------------------------------------------------------------------ fiados: cuentas
-- Uso interno: saldo y desde cuándo debe (la fecha del fiado más viejo que los pagos no llegan a cubrir)
create function public.fiados_saldos()
returns table (persona_id bigint, saldo numeric, desde timestamptz, ultimo timestamptz)
language sql stable security definer set search_path = '' as $$
  with m as (
    select f.persona_id, f.tipo, f.monto, f.fecha,
           sum(f.monto) filter (where f.tipo = 'fiado') over (partition by f.persona_id order by f.fecha, f.id) as acumulado,
           coalesce(sum(f.monto) filter (where f.tipo = 'pago') over (partition by f.persona_id), 0) as pagado
      from public.fiado_movimientos f where not f.anulado
  )
  select m.persona_id,
         sum(case when m.tipo = 'fiado' then m.monto else -m.monto end),
         min(m.fecha) filter (where m.tipo = 'fiado' and m.acumulado > m.pagado),
         max(m.fecha)
    from m group by m.persona_id
$$;

create function public.fiados_lista()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'dias', coalesce((select (valor ->> 'dias')::int from public.config where clave = 'fiados'), 30),
    'personas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'nombre', p.nombre, 'telefono', p.telefono, 'nota', p.nota, 'archivada', p.archivada,
               'avisar_desde', p.avisar_desde, 'saldo', coalesce(s.saldo, 0), 'desde', s.desde, 'ultimo', s.ultimo)
             order by s.desde nulls last, p.nombre)
        from public.fiado_personas p left join public.fiados_saldos() s on s.persona_id = p.id), '[]'::jsonb));
end $$;

-- Para el aviso del Inicio
create function public.fiados_avisos()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_dias int := coalesce((select (valor ->> 'dias')::int from public.config where clave = 'fiados'), 30);
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('dias', v_dias, 'cantidad', count(*), 'total', coalesce(sum(s.saldo), 0))
      from public.fiados_saldos() s join public.fiado_personas p on p.id = s.persona_id
     where s.saldo > 0 and s.desde <= now() - make_interval(days => v_dias)
       and (p.avisar_desde is null or p.avisar_desde <= now()));
end $$;

create function public.fiado_cuenta(p_persona bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', m.id, 'fecha', m.fecha, 'tipo', m.tipo, 'monto', m.monto, 'detalle', m.detalle,
             'forma_pago', m.forma_pago, 'venta_id', m.venta_id, 'anulado', m.anulado,
             'quien', coalesce(nullif(pe.nombre, ''), pe.email))
           order by m.fecha desc, m.id desc)
      from public.fiado_movimientos m left join public.perfiles pe on pe.id = m.usuario_id
     where m.persona_id = p_persona), '[]'::jsonb);
end $$;

-- «Gómez, María» = «maria gomez»: para no abrirle dos cuentas a la misma persona
create function public.fiado_clave(p_nombre text)
returns text language sql stable set search_path = '' as $$
  select array_to_string(array(
    select w from regexp_split_to_table(public.normalizar(p_nombre), '[^[:alnum:]]+') w where w <> '' order by w), ' ')
$$;

-- p: {id?, nombre, telefono, nota, confirmada}. Con el mismo nombre que otra (aunque cambie el orden o
-- las tildes) no deja, salvo confirmada = true. Los nombres parecidos los avisa el panel.
create function public.guardar_persona_fiado(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id     bigint := nullif(p ->> 'id', '')::bigint;
  v_nombre text := btrim(regexp_replace(coalesce(p ->> 'nombre', ''), '\s+', ' ', 'g'));
  v_otra   text;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if char_length(v_nombre) not between 2 and 80 then
    raise exception 'Escribí el nombre y el apellido' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('fiado_personas'));
  if not coalesce((p ->> 'confirmada')::boolean, false) then
    select nombre into v_otra from public.fiado_personas
     where public.fiado_clave(nombre) = public.fiado_clave(v_nombre) and id is distinct from v_id limit 1;
    if found then
      raise exception 'Ya hay una cuenta a nombre de %', v_otra using errcode = 'P0001';
    end if;
  end if;
  if v_id is null then
    insert into public.fiado_personas (nombre, telefono, nota)
    values (v_nombre, nullif(btrim(p ->> 'telefono'), ''), nullif(btrim(p ->> 'nota'), ''))
    returning id into v_id;
  else
    update public.fiado_personas
       set nombre = v_nombre, telefono = nullif(btrim(p ->> 'telefono'), ''), nota = nullif(btrim(p ->> 'nota'), '')
     where id = v_id;
    if not found then
      raise exception 'Esa persona no existe' using errcode = 'P0002';
    end if;
  end if;
  return v_id;
end $$;

create function public.archivar_persona_fiado(p_persona bigint, p_archivar boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  perform 1 from public.fiado_personas where id = p_persona for update;
  if not found then
    raise exception 'Esa persona no existe' using errcode = 'P0002';
  end if;
  if p_archivar and coalesce((select saldo from public.fiados_saldos() where persona_id = p_persona), 0) <> 0 then
    raise exception 'No se puede archivar: la cuenta no está en cero' using errcode = '22023';
  end if;
  update public.fiado_personas set archivada = p_archivar where id = p_persona;
end $$;

create function public.posponer_aviso_fiado(p_persona bigint, p_dias integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if p_dias is null or p_dias not between 0 and 90 then
    raise exception 'Elegí hasta 90 días' using errcode = '22023';
  end if;
  update public.fiado_personas set avisar_desde = case when p_dias > 0 then now() + make_interval(days => p_dias) end where id = p_persona;
  if not found then
    raise exception 'Esa persona no existe' using errcode = 'P0002';
  end if;
end $$;

-- ------------------------------------------------------------------ fiados: anotar y pagar
create function public.anotar_fiado(p_persona bigint, p_monto numeric, p_detalle text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if p_monto is null or round(p_monto, 2) <= 0 then
    raise exception 'Escribí el monto' using errcode = '22023';
  end if;
  update public.fiado_personas set archivada = false where id = p_persona;
  if not found then
    raise exception 'Esa persona no existe' using errcode = 'P0002';
  end if;
  insert into public.fiado_movimientos (persona_id, tipo, monto, detalle)
  values (p_persona, 'fiado', round(p_monto, 2), left(nullif(btrim(p_detalle), ''), 300)) returning id into v_id;
  return v_id;
end $$;

create function public.pagar_fiado(p_persona bigint, p_monto numeric, p_forma_pago text, p_detalle text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_saldo numeric;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if p_monto is null or round(p_monto, 2) <= 0 then
    raise exception 'Escribí el monto' using errcode = '22023';
  end if;
  if nullif(btrim(p_forma_pago), '') is null then
    raise exception 'Elegí cómo pagó' using errcode = '22023';
  end if;
  -- de a uno por persona: si lo anotan dos a la vez, el segundo ve el saldo ya actualizado
  perform 1 from public.fiado_personas where id = p_persona for update;
  if not found then
    raise exception 'Esa persona no existe' using errcode = 'P0002';
  end if;
  v_saldo := coalesce((select saldo from public.fiados_saldos() where persona_id = p_persona), 0);
  if round(p_monto, 2) > v_saldo then
    raise exception 'Es más de lo que debe' using errcode = '22023';
  end if;
  insert into public.fiado_movimientos (persona_id, tipo, monto, forma_pago, detalle)
  values (p_persona, 'pago', round(p_monto, 2), left(btrim(p_forma_pago), 40), left(nullif(btrim(p_detalle), ''), 300)) returning id into v_id;
  return v_id;
end $$;

create function public.anular_movimiento_fiado(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if exists (select 1 from public.fiado_movimientos where id = p_id and venta_id is not null) then
    raise exception 'Es de una venta: anulá la venta desde Ventas' using errcode = '22023';
  end if;
  update public.fiado_movimientos set anulado = true, anulado_por = auth.uid(), anulado_en = now()
   where id = p_id and not anulado;
  if not found then
    raise exception 'No existe o ya estaba anulado' using errcode = 'P0002';
  end if;
end $$;

-- ------------------------------------------------------------------ gift cards
-- 8 letras y números al azar (sin 0, 1, I ni O, que se confunden): un billón de códigos posibles.
create function public.codigo_gift_card()
returns text language plpgsql volatile set search_path = '' as $$
declare
  v_letras constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes bytea := uuid_send(gen_random_uuid());
  v_cod text := 'GC';
begin
  for i in 0..7 loop
    -- los bytes 6 y 8 del uuid no son del todo al azar: se saltean
    v_cod := v_cod || substr(v_letras, (get_byte(v_bytes, case when i < 6 then i else i + 4 end) & 31) + 1, 1);
  end loop;
  return v_cod;
end $$;

-- p: {monto, vence, para, de, forma_pago (id, o null si no se cobra), disenos: ["globos", …]}
-- Crea una por cada diseño de la lista y devuelve las filas creadas.
create function public.crear_gift_cards(p jsonb)
returns setof public.gift_cards language plpgsql security definer set search_path = '' as $$
declare
  v_monto numeric := round((p ->> 'monto')::numeric, 2);
  v_vence date := (p ->> 'vence')::date;
  v_hoy   date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_forma public.formas_pago;
  v_dis   text;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if v_monto is null or v_monto <= 0 then
    raise exception 'Escribí el monto' using errcode = '22023';
  end if;
  if v_vence is null or v_vence < v_hoy or v_vence > v_hoy + 730 then
    raise exception 'La fecha de vencimiento tiene que ser desde hoy y hasta dos años' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'disenos') is distinct from 'array' or jsonb_array_length(p -> 'disenos') not between 1 and 50 then
    raise exception 'Se pueden hacer de 1 a 50 por vez' using errcode = '22023';
  end if;
  if nullif(p ->> 'forma_pago', '') is not null then
    select * into v_forma from public.formas_pago where id = (p ->> 'forma_pago')::int and activa;
    if not found then
      raise exception 'Elegí la forma de pago' using errcode = '22023';
    end if;
  end if;
  for v_dis in select jsonb_array_elements_text(p -> 'disenos') loop
    return query
    insert into public.gift_cards (codigo, para, de, monto, vence, diseno, forma_pago, cobrado)
    values (public.codigo_gift_card(), nullif(btrim(p ->> 'para'), ''), nullif(btrim(p ->> 'de'), ''), v_monto, v_vence, v_dis,
            v_forma.nombre, case when v_forma.id is null then 0 else round(v_monto * (1 + v_forma.recargo / 100), 2) end)
    returning *;
  end loop;
end $$;

-- ¿Sirve este código? Uso interno: la fila (bloqueada) o el error con el motivo
create function public.gift_card_valida(p_codigo text)
returns public.gift_cards language plpgsql security definer set search_path = '' as $$
declare
  v_g public.gift_cards;
begin
  select * into v_g from public.gift_cards
   where codigo = regexp_replace(upper(coalesce(p_codigo, '')), '[^A-Z0-9]', '', 'g') for update;
  if not found then
    raise exception 'No es válida: ese código no está dado de alta' using errcode = 'P0002';
  elsif v_g.anulada_en is not null then
    raise exception 'No es válida: está anulada' using errcode = 'P0001';
  elsif v_g.usada_en is not null then
    raise exception 'No es válida: ya se usó el %', to_char(v_g.usada_en at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY "a las" HH24:MI') using errcode = 'P0001';
  elsif v_g.vence < (now() at time zone 'America/Argentina/Buenos_Aires')::date then
    raise exception 'No es válida: venció el %', to_char(v_g.vence, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  return v_g;
end $$;

create function public.consultar_gift_card(p_codigo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_g public.gift_cards;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  v_g := public.gift_card_valida(p_codigo);
  return jsonb_build_object('codigo', v_g.codigo, 'monto', v_g.monto, 'vence', v_g.vence, 'para', v_g.para, 'de', v_g.de);
end $$;

create function public.anular_gift_card(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  update public.gift_cards set anulada_en = now(), anulada_por = auth.uid()
   where id = p_id and anulada_en is null and usada_en is null;
  if not found then
    raise exception 'No existe, ya se usó o ya estaba anulada' using errcode = 'P0002';
  end if;
end $$;

-- ------------------------------------------------------------------ cobrar
-- p: {items: [{producto_id, nombre, precio, cantidad}], forma_pago (id), persona (id: queda fiado),
--     gift_card (código), devolver (si sobra de la gift card, ¿se devuelve? por defecto sí)}
-- Con gift card, lo que falta va con la forma de pago o fiado.
create function public.cobrar(p jsonb)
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

  insert into public.venta_items (venta_id, producto_id, sku, nombre, precio, cantidad)
  select v_id, pr.id, pr.sku, left(btrim(x ->> 'nombre'), 200), round((x ->> 'precio')::numeric, 2), (x ->> 'cantidad')::int
    from jsonb_array_elements(v_items) x
    left join public.productos pr on pr.id = nullif(x ->> 'producto_id', '')::uuid;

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

-- La de siempre: mismos datos y misma respuesta
create or replace function public.registrar_venta(p_forma_pago integer, p_items jsonb)
returns jsonb language sql security definer set search_path = '' as $$
  select public.cobrar(jsonb_build_object('forma_pago', p_forma_pago, 'items', p_items))
$$;

-- Al anular la venta también se anula lo que se había fiado y la gift card vuelve a servir
create or replace function public.anular_venta(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_gift bigint;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  update public.ventas set anulada = true, anulada_por = auth.uid(), anulada_en = now()
   where id = p_id and not anulada
  returning gift_card_id into v_gift;
  if not found then
    raise exception 'La venta no existe o ya estaba anulada' using errcode = 'P0002';
  end if;
  update public.fiado_movimientos set anulado = true, anulado_por = auth.uid(), anulado_en = now()
   where venta_id = p_id and not anulado;
  if v_gift is not null then
    update public.gift_cards set usada_en = null, usada_por = null where id = v_gift;
  end if;
end $$;

-- ------------------------------------------------------------------ ventas del período
-- Lo mismo que antes, más: la parte pagada con gift card separada por forma de pago, a quién se le
-- fió, y «caja»: lo que entró de verdad en esas fechas.
create or replace function public.ventas_periodo(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_desde date := coalesce(p_desde, (now() at time zone 'America/Argentina/Buenos_Aires')::date);
  v_hasta date := coalesce(p_hasta, v_desde);
  v_ini   timestamptz := v_desde::timestamp at time zone 'America/Argentina/Buenos_Aires';
  v_fin   timestamptz := (v_hasta + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires';
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if v_hasta < v_desde then
    raise exception 'La fecha «hasta» es anterior a «desde»' using errcode = '22023';
  end if;
  if v_hasta - v_desde > 400 then
    raise exception 'Elegí un período de hasta un año' using errcode = '22023';
  end if;
  return (
    with v as (
      select *, (fecha at time zone 'America/Argentina/Buenos_Aires')::date as dia from public.ventas
       where fecha >= v_ini and fecha < v_fin
    ),
    validas as (select * from v where not anulada),
    items as (
      select i.* from public.venta_items i join validas on validas.id = i.venta_id
    ),
    formas as (
      select forma_pago, total - gift_monto as monto from validas where gift_monto = 0 or total > gift_monto
      union all
      select 'Gift card', gift_monto from validas where gift_monto > 0
    ),
    pagos as (
      select forma_pago, count(*) as n, sum(monto) as t from public.fiado_movimientos
       where tipo = 'pago' and not anulado and fecha >= v_ini and fecha < v_fin group by forma_pago
    ),
    gifts as (
      select forma_pago, count(*) as n, sum(cobrado) as t from public.gift_cards
       where forma_pago is not null and anulada_en is null and creado >= v_ini and creado < v_fin group by forma_pago
    ),
    caja as (
      select coalesce((select sum(total - gift_monto) from validas where fiado_persona_id is null), 0) as ventas,
             coalesce((select sum(gift_vuelto) from validas), 0) as vueltos,
             coalesce((select sum(t) from pagos), 0) as pagos,
             coalesce((select sum(t) from gifts), 0) as gifts
    )
    select jsonb_build_object(
      'desde', v_desde, 'hasta', v_hasta,
      'cantidad', (select count(*) from validas),
      'total', coalesce((select sum(total) from validas), 0),
      'unidades', coalesce((select sum(cantidad) from items), 0),
      'por_forma', coalesce((
        select jsonb_agg(jsonb_build_object('forma_pago', forma_pago, 'cantidad', n, 'total', t) order by t desc)
          from (select forma_pago, count(*) as n, sum(monto) as t from formas group by forma_pago) f), '[]'::jsonb),
      'caja', (select jsonb_build_object('total', ventas + pagos + gifts - vueltos, 'ventas', ventas, 'vueltos', vueltos) from caja),
      'pagos_fiados', coalesce((select jsonb_agg(jsonb_build_object('forma_pago', forma_pago, 'cantidad', n, 'total', t) order by t desc) from pagos), '[]'::jsonb),
      'gift_vendidas', coalesce((select jsonb_agg(jsonb_build_object('forma_pago', forma_pago, 'cantidad', n, 'total', t) order by t desc) from gifts), '[]'::jsonb),
      'por_dia', coalesce((
        select jsonb_agg(jsonb_build_object('dia', dia, 'cantidad', n, 'total', t) order by dia)
          from (select dia, count(*) as n, sum(total) as t from validas group by dia) d), '[]'::jsonb),
      'articulos', coalesce((
        select jsonb_agg(jsonb_build_object('nombre', nombre, 'sku', sku, 'cantidad', c, 'total', t) order by c desc, t desc)
          from (select coalesce(max(i.sku), '') as sku, max(i.nombre) as nombre, sum(i.cantidad) as c, sum(i.precio * i.cantidad) as t
                  from items i group by coalesce(i.producto_id::text, 'varios:' || upper(i.nombre))) a), '[]'::jsonb),
      'ventas', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', v.id, 'fecha', v.fecha, 'forma_pago', v.forma_pago, 'recargo', v.recargo, 'cuotas', v.cuotas,
                 'subtotal', v.subtotal, 'total', v.total, 'anulada', v.anulada,
                 'persona', fp.nombre, 'gift_card', g.codigo, 'gift_monto', v.gift_monto, 'gift_vuelto', v.gift_vuelto,
                 'quien', coalesce(pe.nombre, pe.email),
                 'items', (select jsonb_agg(jsonb_build_object('nombre', i.nombre, 'sku', i.sku, 'precio', i.precio, 'cantidad', i.cantidad) order by i.id)
                             from public.venta_items i where i.venta_id = v.id))
               order by v.fecha desc)
          from v left join public.perfiles pe on pe.id = v.usuario_id
                 left join public.fiado_personas fp on fp.id = v.fiado_persona_id
                 left join public.gift_cards g on g.id = v.gift_card_id), '[]'::jsonb)
    )
  );
end $$;

-- ------------------------------------------------------------------ permisos
revoke all on function public.fiados_saldos(), public.fiado_clave(text), public.codigo_gift_card(), public.gift_card_valida(text)
  from public, anon, authenticated;
revoke all on function public.fiados_lista(), public.fiados_avisos(), public.fiado_cuenta(bigint), public.guardar_persona_fiado(jsonb),
  public.archivar_persona_fiado(bigint, boolean), public.posponer_aviso_fiado(bigint, integer),
  public.anotar_fiado(bigint, numeric, text), public.pagar_fiado(bigint, numeric, text, text), public.anular_movimiento_fiado(bigint),
  public.crear_gift_cards(jsonb), public.consultar_gift_card(text), public.anular_gift_card(bigint), public.cobrar(jsonb)
  from public, anon;
grant execute on function public.fiados_lista(), public.fiados_avisos(), public.fiado_cuenta(bigint), public.guardar_persona_fiado(jsonb),
  public.archivar_persona_fiado(bigint, boolean), public.posponer_aviso_fiado(bigint, integer),
  public.anotar_fiado(bigint, numeric, text), public.pagar_fiado(bigint, numeric, text, text), public.anular_movimiento_fiado(bigint),
  public.crear_gift_cards(jsonb), public.consultar_gift_card(text), public.anular_gift_card(bigint), public.cobrar(jsonb)
  to authenticated;

-- Factura C (y su nota de crédito) por ARCA, a pedido del cliente, sobre una venta ya cobrada.
--  · comprobantes: uno por pedido a ARCA. Nace «pendiente» ANTES de hablar con ARCA y con el número
--    anotado antes de mandarlo: si se corta la conexión, al reintentar se pregunta por ese número y
--    no se factura dos veces. No se borran.
--  · Una venta tiene una sola factura viva; para corregirla se hace la nota de crédito.
--  · arca_tickets: el permiso de 12 horas que da ARCA, cifrado con la clave privada (que está solo en
--    Cloudflare): lo que se guarda acá no sirve para nada sin ella.
--  · config.arca: los datos de quien factura. Los cambia el admin.
-- Se leen siendo del personal y se escriben solo con estas funciones.

create table public.comprobantes (
  id            bigint generated always as identity primary key,
  venta_id      bigint not null references public.ventas(id),
  ambiente      text not null check (ambiente in ('prueba', 'real')),
  cuit          text not null check (cuit ~ '^\d{11}$'),
  punto_venta   integer not null check (punto_venta between 1 and 99998),
  tipo          smallint not null check (tipo in (11, 13)),              -- 11 factura C · 13 nota de crédito C
  asociado_id   bigint references public.comprobantes(id),               -- la factura que anula una nota de crédito
  numero        bigint check (numero > 0),
  fecha         date,
  importe       numeric(12,2) not null check (importe > 0),
  doc_tipo      smallint not null check (doc_tipo in (80, 86, 96, 99)),  -- CUIT, CUIL, DNI, sin identificar
  doc_nro       text not null default '0' check (doc_nro ~ '^\d{1,11}$'),
  condicion_iva smallint not null default 5,
  nombre        text check (char_length(nombre) <= 100),
  emisor        jsonb not null,                                          -- los datos de quien factura, como estaban ese día
  estado        text not null default 'pendiente' check (estado in ('pendiente', 'emitida', 'rechazada')),
  anulada       boolean not null default false,                          -- la factura tiene su nota de crédito
  cae           text check (cae ~ '^\d{14}$'),
  cae_vence     date,
  error         text,
  en_curso      timestamptz,                                             -- alguien lo está mandando ahora
  creado        timestamptz not null default now(),
  usuario_id    uuid default auth.uid() references auth.users(id) on delete set null,
  check ((tipo = 13) = (asociado_id is not null)),
  check (estado <> 'emitida' or (numero is not null and cae is not null and fecha is not null))
);
create unique index comprobantes_una_por_venta on public.comprobantes (venta_id, ambiente)
  where tipo = 11 and estado <> 'rechazada' and not anulada;
create unique index comprobantes_una_nota on public.comprobantes (asociado_id) where tipo = 13 and estado <> 'rechazada';
create unique index comprobantes_numero on public.comprobantes (ambiente, cuit, punto_venta, tipo, numero) where numero is not null;
create index comprobantes_venta on public.comprobantes (venta_id);

create table public.arca_tickets (
  ambiente text primary key check (ambiente in ('prueba', 'real')),
  cifrado  text not null check (char_length(cifrado) <= 8000),
  vence    timestamptz not null
);

alter table public.comprobantes enable row level security;
alter table public.arca_tickets enable row level security;
revoke all on public.comprobantes, public.arca_tickets from anon, authenticated;
create policy comprobantes_leer on public.comprobantes for select to authenticated using (public.es_staff());
grant select on public.comprobantes to authenticated;
create trigger auditar after insert or update on public.comprobantes for each row execute function public.auditar();

-- ------------------------------------------------------------------ pedir un comprobante
-- p: {venta_id, importe, doc_tipo, doc_nro, condicion_iva, nombre} para la factura, o {nota_de: id}.
-- Si había uno pendiente lo devuelve para terminarlo. Si ya llegó a tener número, con sus datos de
-- entonces: puede que ARCA lo haya aprobado y falte enterarse.
create function public.comprobante_iniciar(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_conf  jsonb := (select valor from public.config where clave = 'arca');
  v_amb   text := v_conf ->> 'ambiente';
  v_venta public.ventas;
  v_de    public.comprobantes;
  v_c     public.comprobantes;
  v_doc   text := coalesce(nullif(p ->> 'doc_nro', ''), '0');
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if coalesce(v_conf ->> 'cuit', '') !~ '^\d{11}$' or coalesce((v_conf ->> 'punto_venta')::int, 0) < 1 then
    raise exception 'Faltan los datos de quien factura (Más → Facturación ARCA)' using errcode = '22023';
  end if;

  if p ? 'nota_de' then
    select * into v_de from public.comprobantes where id = (p ->> 'nota_de')::bigint and tipo = 11 for update;
    if not found or v_de.estado <> 'emitida' then
      raise exception 'Esa factura no está emitida' using errcode = 'P0002';
    end if;
    if v_de.anulada then
      raise exception 'Esa factura ya tiene su nota de crédito' using errcode = '22023';
    end if;
    if v_de.ambiente <> v_amb or v_de.cuit <> v_conf ->> 'cuit' then
      raise exception 'La factura se hizo con otra configuración (de prueba o de otro CUIT)' using errcode = '22023';
    end if;
    select * into v_c from public.comprobantes where asociado_id = v_de.id and estado = 'pendiente';
    if not found then
      insert into public.comprobantes (venta_id, ambiente, cuit, punto_venta, tipo, asociado_id, importe, doc_tipo, doc_nro, condicion_iva, nombre, emisor)
      values (v_de.venta_id, v_de.ambiente, v_de.cuit, v_de.punto_venta, 13, v_de.id, v_de.importe, v_de.doc_tipo, v_de.doc_nro, v_de.condicion_iva, v_de.nombre, v_conf)
      returning * into v_c;
    end if;
  else
    select * into v_venta from public.ventas where id = (p ->> 'venta_id')::bigint for update;
    if not found or v_venta.anulada then
      raise exception 'La venta no existe o está anulada' using errcode = 'P0002';
    end if;
    select * into v_c from public.comprobantes
     where venta_id = v_venta.id and ambiente = v_amb and tipo = 11 and estado <> 'rechazada' and not anulada;
    if v_c.estado = 'emitida' then
      raise exception 'Esa venta ya tiene factura' using errcode = '22023';
    end if;
    if v_c.numero is null then
      -- el redondeo o el descuento se hacen a mano en la caja: el importe se puede corregir, pero no por mucho
      if coalesce((p ->> 'importe')::numeric, 0) <= 0 or (p ->> 'importe')::numeric > v_venta.total * 1.1 then
        raise exception 'El importe tiene que ser lo que se cobró (la venta es de $ %)', v_venta.total using errcode = '22023';
      end if;
      if coalesce((p ->> 'doc_tipo')::int, 99) = 99 then v_doc := '0'; elsif v_doc = '0' then
        raise exception 'Falta el número de CUIL, CUIT o DNI' using errcode = '22023';
      end if;
      if v_c.id is null then
        insert into public.comprobantes (venta_id, ambiente, cuit, punto_venta, tipo, importe, doc_tipo, doc_nro, condicion_iva, nombre, emisor)
        values (v_venta.id, v_amb, v_conf ->> 'cuit', (v_conf ->> 'punto_venta')::int, 11, round((p ->> 'importe')::numeric, 2),
                coalesce((p ->> 'doc_tipo')::int, 99), v_doc, coalesce((p ->> 'condicion_iva')::int, 5), nullif(btrim(p ->> 'nombre'), ''), v_conf)
        returning * into v_c;
      elsif v_c.en_curso is null or v_c.en_curso < now() - interval '2 minutes' then
        update public.comprobantes
           set importe = round((p ->> 'importe')::numeric, 2), doc_tipo = coalesce((p ->> 'doc_tipo')::int, 99), doc_nro = v_doc,
               condicion_iva = coalesce((p ->> 'condicion_iva')::int, 5), nombre = nullif(btrim(p ->> 'nombre'), ''),
               cuit = v_conf ->> 'cuit', punto_venta = (v_conf ->> 'punto_venta')::int, emisor = v_conf
         where id = v_c.id returning * into v_c;
      end if;
    end if;
  end if;

  if v_c.en_curso > now() - interval '2 minutes' then
    raise exception 'Ya se está haciendo. Esperá un minuto y fijate en Ventas.' using errcode = '22023';
  end if;
  update public.comprobantes set en_curso = clock_timestamp(), error = null where id = v_c.id returning * into v_c;
  return to_jsonb(v_c) || jsonb_build_object('asociado', (
    select jsonb_build_object('tipo', a.tipo, 'punto_venta', a.punto_venta, 'numero', a.numero, 'fecha', a.fecha)
      from public.comprobantes a where a.id = v_c.asociado_id));
end $$;

-- El número que se le va a pedir a ARCA, anotado antes de mandarlo
create function public.comprobante_numerar(p_id bigint, p_numero bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  update public.comprobantes set numero = p_numero where id = p_id and estado = 'pendiente';
  if not found then
    raise exception 'El comprobante ya no está pendiente' using errcode = 'P0002';
  end if;
exception when unique_violation then
  raise exception 'Hay otra factura sin terminar con ese número. Terminá esa primero (Ventas, la que dice «Factura sin terminar»).' using errcode = '22023';
end $$;

create function public.comprobante_emitido(p_id bigint, p_numero bigint, p_fecha date, p_cae text, p_cae_vence date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_c public.comprobantes;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  update public.comprobantes
     set estado = 'emitida', numero = p_numero, fecha = p_fecha, cae = p_cae, cae_vence = p_cae_vence, error = null, en_curso = null
   where id = p_id and estado = 'pendiente' returning * into v_c;
  if not found then
    raise exception 'El comprobante ya no está pendiente' using errcode = 'P0002';
  end if;
  if v_c.tipo = 13 then
    update public.comprobantes set anulada = true where id = v_c.asociado_id;
  end if;
  return to_jsonb(v_c);
end $$;

-- No salió. p_rechazado: ARCA dijo que no (el número queda libre); si no, queda pendiente para reintentar.
create function public.comprobante_fallo(p_id bigint, p_error text, p_rechazado boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  update public.comprobantes
     set error = left(p_error, 1000), en_curso = null,
         estado = case when p_rechazado then 'rechazada' else estado end,
         numero = case when p_rechazado then null else numero end
   where id = p_id and estado = 'pendiente';
end $$;

-- ------------------------------------------------------------------ permiso de ARCA (cifrado)
create function public.arca_ticket(p_ambiente text)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return (select cifrado from public.arca_tickets where ambiente = p_ambiente and vence > now() + interval '10 minutes');
end $$;

create function public.arca_guardar_ticket(p_ambiente text, p_cifrado text, p_vence timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  insert into public.arca_tickets (ambiente, cifrado, vence) values (p_ambiente, p_cifrado, p_vence)
  on conflict (ambiente) do update set cifrado = excluded.cifrado, vence = excluded.vence;
end $$;

-- ------------------------------------------------------------------ anular una venta
-- Igual que antes, pero si tiene factura real primero va la nota de crédito
create or replace function public.anular_venta(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_gift bigint;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  perform 1 from public.ventas where id = p_id for update;
  if exists (select 1 from public.comprobantes where venta_id = p_id and ambiente = 'real' and tipo = 11
                and not anulada and (estado = 'emitida' or (estado = 'pendiente' and (numero is not null or en_curso is not null)))) then
    raise exception 'Esta venta tiene factura de ARCA: primero hacé la nota de crédito' using errcode = '22023';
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

-- ------------------------------------------------------------------ permisos
revoke all on function public.comprobante_iniciar(jsonb), public.comprobante_numerar(bigint, bigint),
  public.comprobante_emitido(bigint, bigint, date, text, date), public.comprobante_fallo(bigint, text, boolean),
  public.arca_ticket(text), public.arca_guardar_ticket(text, text, timestamptz) from public, anon;
grant execute on function public.comprobante_iniciar(jsonb), public.comprobante_numerar(bigint, bigint),
  public.comprobante_emitido(bigint, bigint, date, text, date), public.comprobante_fallo(bigint, text, boolean),
  public.arca_ticket(text), public.arca_guardar_ticket(text, text, timestamptz) to authenticated;

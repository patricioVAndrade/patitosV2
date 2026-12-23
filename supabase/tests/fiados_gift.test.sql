-- =====================================================================
-- Pruebas de Fiados y gift cards: cuentas, pagos, avisos, un solo uso, cobrar combinado y la caja.
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/fiados_gift.test.sql
-- =====================================================================
begin;

create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FALLÓ: %', msg; end if;
  raise notice 'ok - %', msg;
end $$;
create function pg_temp.como(usuario uuid) returns void language plpgsql as $$
begin
  if usuario is null then
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '', true);
  else
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', usuario, 'role', 'authenticated')::text, true);
  end if;
end $$;
create function pg_temp.falla(sentencia text, estado text, msg text) returns void language plpgsql as $$
begin
  execute sentencia;
  raise exception 'FALLÓ: % (no dio error)', msg;
exception when others then
  if sqlstate <> estado then
    raise exception 'FALLÓ: % (error % "%", se esperaba %)', msg, sqlstate, sqlerrm, estado;
  end if;
  raise notice 'ok - % (%)', msg, sqlerrm;
end $$;
grant execute on function pg_temp.ok(boolean, text), pg_temp.como(uuid), pg_temp.falla(text, text, text) to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000f001', 'empleada.fiados@x.com', '{"full_name": "Empleada Fiados"}'),
  ('00000000-0000-0000-0000-00000000f002', 'pendiente.fiados@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000f001';
create temp table t (k text primary key, v text) on commit drop;
grant all on t to anon, authenticated;
create function pg_temp.id(clave text) returns bigint language sql as $$ select v::bigint from t where k = clave $$;
create function pg_temp.persona(clave text) returns jsonb language sql as $$
  select x from jsonb_array_elements(fiados_lista() -> 'personas') x where (x ->> 'id')::bigint = pg_temp.id(clave) $$;
create function pg_temp.items(precio numeric) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('producto_id', null, 'nombre', 'Autito', 'precio', precio, 'cantidad', 1)) $$;
create function pg_temp.forma(n text) returns int language sql as $$ select id::int from formas_pago where nombre = n $$;
create function pg_temp.gift(clave text) returns text language sql as $$ select v from t where k = clave $$;
grant execute on function pg_temp.id(text), pg_temp.persona(text), pg_temp.items(numeric), pg_temp.forma(text), pg_temp.gift(text) to anon, authenticated;

select pg_temp.como('00000000-0000-0000-0000-00000000f001');
create temp table antes on commit drop as select ventas_periodo(null, null) as x;

-- ---------------------------------------------------------- personas
insert into t values ('maria', guardar_persona_fiado('{"nombre": "  María   Gómez ", "telefono": "3582 000001", "nota": "Mamá de Tomi"}'));
select pg_temp.ok(pg_temp.persona('maria') ->> 'nombre' = 'María Gómez' and (pg_temp.persona('maria') ->> 'saldo')::numeric = 0, 'alta de una persona, sin deuda');
select pg_temp.falla($$select guardar_persona_fiado('{"nombre": "gomez, maria"}')$$, 'P0001', 'mismo nombre dado vuelta y sin tildes: avisa');
insert into t values ('maria2', guardar_persona_fiado('{"nombre": "Maria Gomez", "nota": "otra", "confirmada": true}'));
select pg_temp.ok(pg_temp.id('maria2') <> pg_temp.id('maria'), 'si se confirma que es otra persona, la crea');
select guardar_persona_fiado(jsonb_build_object('id', pg_temp.id('maria'), 'nombre', 'María Gómez', 'telefono', '3582 000009', 'confirmada', true));
select pg_temp.ok(pg_temp.persona('maria') ->> 'telefono' = '3582 000009', 'se pueden corregir los datos');
select pg_temp.falla($$select guardar_persona_fiado('{"nombre": " "}')$$, '22023', 'sin nombre no');

-- ---------------------------------------------------------- fiados y pagos
select anotar_fiado(pg_temp.id('maria'), 18500, 'Muñeca');
select anotar_fiado(pg_temp.id('maria'), 6400.50, null);
insert into t values ('pago', pagar_fiado(pg_temp.id('maria'), 8000, 'Efectivo'));
select pg_temp.ok((pg_temp.persona('maria') ->> 'saldo')::numeric = 16900.50, 'saldo = fiados - pagos');
select pg_temp.falla($$select pagar_fiado(pg_temp.id('maria'), 16900.51, 'Efectivo')$$, '22023', 'no se paga más de lo que debe');
select pg_temp.falla($$select pagar_fiado(pg_temp.id('maria'), 100, '')$$, '22023', 'el pago pide cómo pagó');
select pg_temp.falla($$select anotar_fiado(pg_temp.id('maria'), 0)$$, '22023', 'fiado en cero no');
select pg_temp.falla($$select anotar_fiado(999999, 10)$$, 'P0002', 'persona que no existe');
select pg_temp.ok((select x ->> 'quien' = 'Empleada Fiados' and x ->> 'fecha' is not null from jsonb_array_elements(fiado_cuenta(pg_temp.id('maria'))) x limit 1), 'cada movimiento dice cuándo y quién');
select pg_temp.falla($$insert into fiado_movimientos (persona_id, tipo, monto) values (1, 'pago', 1)$$, '42501', 'no se escribe por fuera de las funciones');
select pg_temp.falla($$select archivar_persona_fiado(pg_temp.id('maria'), true)$$, '22023', 'con deuda no se archiva');
select archivar_persona_fiado(pg_temp.id('maria2'), true);
select pg_temp.ok((pg_temp.persona('maria2') ->> 'archivada')::boolean, 'en cero sí');

-- ---------------------------------------------------------- avisos
select pg_temp.ok((fiados_avisos() ->> 'cantidad')::int = 0, 'recién anotado: no avisa');
reset role;
update fiado_movimientos set fecha = now() - interval '52 days' where persona_id = pg_temp.id('maria') and monto = 18500;
update fiado_movimientos set fecha = now() - interval '12 days' where persona_id = pg_temp.id('maria') and monto = 6400.50;
select pg_temp.como('00000000-0000-0000-0000-00000000f001');
select pg_temp.ok((fiados_avisos() ->> 'cantidad')::int = 1 and (fiados_avisos() ->> 'total')::numeric = 16900.50, 'a los 30 días avisa');
select posponer_aviso_fiado(pg_temp.id('maria'), 7);
select pg_temp.ok((fiados_avisos() ->> 'cantidad')::int = 0, 'pospuesto: no avisa');
select posponer_aviso_fiado(pg_temp.id('maria'), 0);
insert into t values ('pago2', pagar_fiado(pg_temp.id('maria'), 10500, 'Transferencia'));
select pg_temp.ok((pg_temp.persona('maria') ->> 'desde')::timestamptz > now() - interval '13 days' and (fiados_avisos() ->> 'cantidad')::int = 0,
  'los pagos cancelan lo más viejo: la deuda pasa a ser la de hace 12 días');
select anular_movimiento_fiado(pg_temp.id('pago2'));
select pg_temp.ok((pg_temp.persona('maria') ->> 'saldo')::numeric = 16900.50 and (fiados_avisos() ->> 'cantidad')::int = 1, 'anular un pago lo devuelve a la deuda');
select pg_temp.falla($$select anular_movimiento_fiado(pg_temp.id('pago2'))$$, 'P0002', 'no se anula dos veces');

-- ---------------------------------------------------------- gift cards
create temp table g on commit drop as
  select * from crear_gift_cards(jsonb_build_object('monto', 20000, 'vence', current_date + 60, 'para', 'Emma', 'forma_pago', pg_temp.forma('Efectivo'), 'disenos', '["globos", "patito", "boleto"]'::jsonb));
insert into t select 'g' || row_number() over (order by id), codigo from g;
insert into t select 'gid' || row_number() over (order by id), id from g;
select pg_temp.ok((select count(distinct codigo) = 3 and bool_and(codigo ~ '^GC[2-9A-HJ-NP-Z]{8}$') and count(distinct diseno) = 3 from g), 'una por diseño, cada una con su código');
select pg_temp.ok((consultar_gift_card(' ' || lower(substr(pg_temp.gift('g1'), 1, 2)) || '-' || substr(pg_temp.gift('g1'), 3, 4) || '-' || substr(pg_temp.gift('g1'), 7)) ->> 'monto')::numeric = 20000, 'se lee con guiones, espacios o minúsculas');
select pg_temp.falla($$select consultar_gift_card('GC22222222')$$, 'P0002', 'código inventado: no vale');
select pg_temp.falla($$select crear_gift_cards('{"monto": 100, "vence": "2020-01-01", "disenos": ["globos"]}')$$, '22023', 'con vencimiento pasado no se crea');

-- cuenta de $30.000 con gift card de $20.000: el resto con crédito 1 cuota (+5%)
insert into t values ('v1', cobrar(jsonb_build_object('items', pg_temp.items(30000), 'gift_card', pg_temp.gift('g1'), 'forma_pago', pg_temp.forma('Crédito 1 cuota'))) ->> 'id');
select pg_temp.ok((select total = 30500 and gift_monto = 20000 and gift_vuelto = 0 and forma_pago = 'Crédito 1 cuota' from ventas where id = pg_temp.id('v1')), 'el recargo va solo sobre lo que falta');
select pg_temp.falla($$select consultar_gift_card(pg_temp.gift('g1'))$$, 'P0001', 'la segunda vez no vale');
select pg_temp.falla($$select cobrar(jsonb_build_object('items', pg_temp.items(100), 'gift_card', pg_temp.gift('g1')))$$, 'P0001', 'tampoco cobrando');
-- cuenta de $12.000 con una de $20.000: se devuelven $8.000
insert into t values ('v2', cobrar(jsonb_build_object('items', pg_temp.items(12000), 'gift_card', pg_temp.gift('g2'))) ->> 'id');
select pg_temp.ok((select total = 12000 and gift_monto = 12000 and gift_vuelto = 8000 and forma_pago = 'Gift card' from ventas where id = pg_temp.id('v2')), 'si sobra, se devuelve la diferencia');
-- si falta y no se dice con qué se paga, no se usa la gift card
select pg_temp.falla($$select cobrar(jsonb_build_object('items', pg_temp.items(50000), 'gift_card', pg_temp.gift('g3')))$$, '22023', 'falta plata y no hay forma de pago');
select pg_temp.ok((consultar_gift_card(pg_temp.gift('g3')) ->> 'monto')::numeric = 20000, '…y la gift card sigue sirviendo');
-- gift card + fiado
insert into t values ('v3', cobrar(jsonb_build_object('items', pg_temp.items(25000), 'gift_card', pg_temp.gift('g3'), 'persona', pg_temp.id('maria2'))) ->> 'id');
select pg_temp.ok((pg_temp.persona('maria2') ->> 'saldo')::numeric = 5000 and not (pg_temp.persona('maria2') ->> 'archivada')::boolean, 'lo que falta queda fiado (y la cuenta archivada vuelve)');
-- fiado desde Cobrar
insert into t values ('v4', cobrar(jsonb_build_object('items', pg_temp.items(3000), 'persona', pg_temp.id('maria2'))) ->> 'id');
select pg_temp.ok((pg_temp.persona('maria2') ->> 'saldo')::numeric = 8000, 'venta fiada: se anota en la cuenta');
select pg_temp.ok((select x ->> 'detalle' = 'Autito' and x ->> 'venta_id' is not null from jsonb_array_elements(fiado_cuenta(pg_temp.id('maria2'))) x limit 1), 'con lo que se llevó');
select pg_temp.falla($$select anular_movimiento_fiado((select max(id) from fiado_movimientos where venta_id is not null))$$, '22023', 'el fiado de una venta se anula desde Ventas');
select pg_temp.falla($$select cobrar(jsonb_build_object('items', pg_temp.items(10)))$$, '22023', 'sin forma de pago no cobra');
select pg_temp.falla($$select anular_gift_card(pg_temp.id('gid1'))$$, 'P0002', 'una usada no se anula');

-- ---------------------------------------------------------- la caja
create temp table d on commit drop as select ventas_periodo(null, null) as x;
create function pg_temp.dif(ruta text[]) returns numeric language sql as $$ select coalesce((d.x #>> ruta)::numeric, 0) - coalesce((antes.x #>> ruta)::numeric, 0) from d, antes $$;
select pg_temp.ok(pg_temp.dif('{total}') = 70500, 'vendido: 30.500 + 12.000 + 25.000 + 3.000');
-- entró: 10.500 con crédito + 60.000 de tres gift cards + 8.000 que pagó María - 8.000 de vuelto
select pg_temp.ok(pg_temp.dif('{caja,total}') = 70500 and pg_temp.dif('{caja,ventas}') = 10500 and pg_temp.dif('{caja,vueltos}') = 8000, 'en la caja: ni lo fiado ni la gift card dos veces');
select pg_temp.ok((select sum((f ->> 'total')::numeric) from d, jsonb_array_elements(d.x -> 'por_forma') f) = (select (x ->> 'total')::numeric from d), 'las formas de pago suman el total');
select anular_venta(pg_temp.id('v3'));
select pg_temp.ok((consultar_gift_card(pg_temp.gift('g3')) ->> 'monto')::numeric = 20000 and (pg_temp.persona('maria2') ->> 'saldo')::numeric = 3000, 'anular la venta: la gift card vuelve a servir y se descuenta lo fiado');
select anular_gift_card(pg_temp.id('gid3'));
select pg_temp.falla($$select consultar_gift_card(pg_temp.gift('g3'))$$, 'P0001', 'anulada no vale');
select pg_temp.ok((registrar_venta(pg_temp.forma('Efectivo'), pg_temp.items(100)) ->> 'total')::numeric = 100, 'registrar_venta sigue andando igual');

-- vencida
reset role;
insert into gift_cards (codigo, monto, vence) values ('GCVENC2222', 100, (now() at time zone 'America/Argentina/Buenos_Aires')::date - 1), ('GCHAY22222', 100, (now() at time zone 'America/Argentina/Buenos_Aires')::date);
select pg_temp.como('00000000-0000-0000-0000-00000000f001');
select pg_temp.falla($$select consultar_gift_card('GCVENC2222')$$, 'P0001', 'vencida no vale');
select pg_temp.ok(consultar_gift_card('GCHAY22222') is not null, 'el último día todavía vale');
select pg_temp.falla($$select gift_card_valida('GCHAY22222')$$, '42501', 'las funciones internas no se pueden llamar');
select pg_temp.falla($$select * from fiados_saldos()$$, '42501', 'ni la de saldos');

-- ---------------------------------------------------------- permisos
reset role;
select pg_temp.como('00000000-0000-0000-0000-00000000f002');
select pg_temp.falla($$select fiados_lista()$$, '42501', 'pendiente no ve los fiados');
select pg_temp.falla($$select cobrar(jsonb_build_object('items', pg_temp.items(10), 'forma_pago', 1))$$, '42501', 'pendiente no cobra');
select pg_temp.falla($$select crear_gift_cards('{"monto": 100}')$$, '42501', 'pendiente no crea gift cards');
select pg_temp.ok((select count(*) from fiado_personas) = 0 and (select count(*) from fiado_movimientos) = 0 and (select count(*) from gift_cards) = 0, 'pendiente no lee nada');
reset role;
select pg_temp.como(null);
select pg_temp.falla($$select count(*) from fiado_personas$$, '42501', 'el público no lee personas');
select pg_temp.falla($$select count(*) from gift_cards$$, '42501', 'ni gift cards');
select pg_temp.falla($$select fiados_avisos()$$, '42501', 'ni avisos');
select pg_temp.falla($$select consultar_gift_card('GCHAY22222')$$, '42501', 'ni consulta códigos');
reset role;

rollback;

-- =====================================================================
-- Pruebas de la facturación: una factura por venta, números sin repetir, nota de crédito y permisos.
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/facturacion.test.sql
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
  ('00000000-0000-0000-0000-00000000f001', 'empleada.factura@x.com', '{"full_name": "Empleada Factura"}'),
  ('00000000-0000-0000-0000-00000000f002', 'pendiente.factura@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000f001';
delete from config where clave = 'arca';

create function pg_temp.vender(monto numeric) returns bigint language sql as $$
  select (cobrar(jsonb_build_object('forma_pago', (select min(id) from formas_pago where activa and recargo = 0),
    'items', jsonb_build_array(jsonb_build_object('nombre', 'Pelota', 'precio', monto, 'cantidad', 1)))) ->> 'id')::bigint $$;
create function pg_temp.pedir(v bigint, monto numeric, doc text default '20123456786') returns jsonb language sql as $$
  select comprobante_iniciar(jsonb_build_object('venta_id', v, 'importe', monto, 'doc_tipo', case when doc = '' then 99 else 86 end, 'doc_nro', doc, 'condicion_iva', 5)) $$;
grant execute on function pg_temp.vender(numeric), pg_temp.pedir(bigint, numeric, text) to authenticated;
create temp table v (n int, id bigint) on commit drop;
create temp table c (n int, id bigint) on commit drop;
grant all on v, c to authenticated;

select pg_temp.como('00000000-0000-0000-0000-00000000f001');
insert into v select g, pg_temp.vender(1000 * g) from generate_series(1, 4) g;
select pg_temp.falla('select pg_temp.pedir((select id from v where n = 1), 1000)', '22023', 'sin los datos de quien factura no se puede');
select pg_temp.falla('insert into config (clave, valor) values (''arca'', ''{}'')', '42501', 'una empleada no cambia los datos de quien factura');
reset role;
insert into config (clave, valor) values ('arca', '{"ambiente": "real", "cuit": "20123456786", "punto_venta": 3}');
select pg_temp.como('00000000-0000-0000-0000-00000000f001');

-- ---------------------------------------------------------- una sola
insert into c select 1, (pg_temp.pedir((select id from v where n = 1), 1000) ->> 'id')::bigint;
select pg_temp.falla('select pg_temp.pedir((select id from v where n = 1), 1000)', '22023', 'dos toques seguidos: el segundo espera');
select pg_temp.falla('select anular_venta((select id from v where n = 1))', '22023', 'no se anula la venta mientras se está facturando');
select comprobante_numerar((select id from c where n = 1), 1);
insert into c select 2, (pg_temp.pedir((select id from v where n = 2), 2000) ->> 'id')::bigint;
select pg_temp.falla('select comprobante_numerar((select id from c where n = 2), 1)', '22023', 'otra venta no puede usar el número que está en duda');
select comprobante_fallo((select id from c where n = 1), 'se cortó', false);
select pg_temp.ok((select x ->> 'id' = (select id::text from c where n = 1) and (x ->> 'numero')::int = 1 and (x ->> 'importe')::numeric = 1000
                     from pg_temp.pedir((select id from v where n = 1), 900, '') x), 'al reintentar sigue la misma, con los datos que se mandaron');
select pg_temp.ok(comprobante_emitido((select id from c where n = 1), 1, current_date, '71234567890123', current_date + 10) ->> 'estado' = 'emitida', 'emitida');
select pg_temp.falla('select pg_temp.pedir((select id from v where n = 1), 1000)', '22023', 'esa venta ya tiene factura');
select comprobante_fallo((select id from c where n = 1), 'tarde', true);
select pg_temp.ok((select estado = 'emitida' and numero = 1 from comprobantes where id = (select id from c where n = 1)), 'una emitida no se puede marcar rechazada');
select comprobante_numerar((select id from c where n = 2), 2);

-- ---------------------------------------------------------- rechazada
select comprobante_fallo((select id from c where n = 2), 'CUIL inexistente', true);
select pg_temp.ok((select estado = 'rechazada' and numero is null from comprobantes where id = (select id from c where n = 2)), 'rechazada: libera el número');
select pg_temp.ok((pg_temp.pedir((select id from v where n = 2), 2000, '') ->> 'doc_nro') = '0', 'y se puede volver a pedir, sin documento');

-- ---------------------------------------------------------- importe
select pg_temp.falla('select pg_temp.pedir((select id from v where n = 3), 30000)', '22023', 'un cero de más no pasa');
select pg_temp.ok((pg_temp.pedir((select id from v where n = 3), 2900) ->> 'importe')::numeric = 2900, 'con descuento en la caja se factura lo cobrado');

-- ---------------------------------------------------------- nota de crédito
select pg_temp.falla('select anular_venta((select id from v where n = 1))', '22023', 'con factura real primero va la nota de crédito');
insert into c select 9, (x ->> 'id')::bigint from comprobante_iniciar(jsonb_build_object('nota_de', (select id from c where n = 1))) x
 where x -> 'asociado' ->> 'numero' = '1' and (x ->> 'tipo')::int = 13 and (x ->> 'importe')::numeric = 1000;
select pg_temp.ok((select count(*) from c where n = 9) = 1, 'la nota de crédito va por el total y dice qué factura anula');
select comprobante_numerar((select id from c where n = 9), 1);
select comprobante_emitido((select id from c where n = 9), 1, current_date, '71234567890124', current_date + 10);
select pg_temp.ok((select anulada from comprobantes where id = (select id from c where n = 1)), 'la factura queda anulada');
select pg_temp.falla('select comprobante_iniciar(jsonb_build_object(''nota_de'', (select id from c where n = 1)))', '22023', 'no se anula dos veces');
select anular_venta((select id from v where n = 1));
select pg_temp.ok((select anulada from ventas where id = (select id from v where n = 1)), 'ahora sí se anula la venta');
select pg_temp.falla('select pg_temp.pedir((select id from v where n = 1), 1000)', 'P0002', 'una venta anulada no se factura');

-- ---------------------------------------------------------- permisos
select arca_guardar_ticket('real', 'cifrado', now() + interval '12 hours');
select pg_temp.ok(arca_ticket('real') = 'cifrado', 'el permiso se reusa');
select arca_guardar_ticket('real', 'viejo', now() + interval '1 minute');
select pg_temp.ok(arca_ticket('real') is null, 'por vencer: se pide otro');
select pg_temp.falla('select * from arca_tickets', '42501', 'la tabla de permisos no se lee directo');
select pg_temp.falla('update comprobantes set importe = 1', '42501', 'los comprobantes no se tocan a mano');
select pg_temp.falla('delete from comprobantes', '42501', 'ni se borran');
select pg_temp.como('00000000-0000-0000-0000-00000000f002');
select pg_temp.ok((select count(*) from comprobantes) = 0, 'un usuario sin aprobar no ve facturas');
select pg_temp.falla('select comprobante_iniciar(''{"venta_id": 1}'')', '42501', 'ni las hace');
select pg_temp.falla('select arca_ticket(''real'')', '42501', 'ni ve el permiso');
select pg_temp.como(null);
select pg_temp.falla('select * from comprobantes', '42501', 'el público no ve facturas');
select pg_temp.falla('select comprobante_iniciar(''{}'')', '42501', 'ni las hace');
reset role;
rollback;

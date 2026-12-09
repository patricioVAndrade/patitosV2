-- =====================================================================
-- Pruebas del Mostrador: consultar precio, cobrar, ventas del día y formas de pago.
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/mostrador.test.sql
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
  ('00000000-0000-0000-0000-00000000c001', 'empleada.mostrador@x.com', '{"full_name": "Empleada Mostrador"}'),
  ('00000000-0000-0000-0000-00000000c002', 'pendiente.mostrador@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000c001';
delete from codigos_no_encontrados;

select pg_temp.como('00000000-0000-0000-0000-00000000c001');
-- precio oculto en la web (mostrar_precio = false), pero el mostrador lo ve igual
create temp table p on commit drop as
select (guardar_producto(jsonb_build_object(
          'nombre', 'MOSTRADOR PRUEBA AUTITO', 'categoria_id', (select id from categorias where slug = 'jugueteria'),
          'precio', 12000, 'costo', 5000, 'mostrar_precio', false, 'estado', 'borrador',
          'codigos', '[{"codigo": "7791111222334", "tipo": "barras"}]'::jsonb)) ->> 'id')::uuid as id;
grant select on p to anon, authenticated;
create function pg_temp.pid() returns uuid language sql as $$ select id from p $$;
grant execute on function pg_temp.pid() to anon, authenticated;

-- ---------------------------------------------------------- consultar
select pg_temp.ok((consulta_mostrador(' 7791111222334 ') ->> 'precio')::numeric = 12000, 'por código de barras: precio real aunque no se muestre en la web');
select pg_temp.ok(consulta_mostrador((select sku from productos where id = pg_temp.pid())) ->> 'id' = pg_temp.pid()::text, 'también por el código interno (PB-…)');
select pg_temp.ok(not (consulta_mostrador('7791111222334') ? 'costo'), 'el costo no aparece nunca');
select pg_temp.ok((consulta_mostrador('7791111222341') ->> 'encontrado')::boolean = false, 'código que no está cargado');
select consulta_mostrador('7791111222341');
select pg_temp.ok((select veces from codigos_no_encontrados where codigo = '7791111222341') = 2, 'queda anotado con las veces que se escaneó');
insert into codigos (codigo, producto_id, tipo) values ('7791111222341', pg_temp.pid(), 'barras');
select pg_temp.ok(not exists (select 1 from codigos_no_encontrados where codigo = '7791111222341'), 'al asignarlo sale de la lista de no encontrados');

-- ---------------------------------------------------------- cobrar
create temp table v on commit drop as
select registrar_venta((select id from formas_pago where nombre = 'Crédito 3 cuotas'), jsonb_build_array(
  jsonb_build_object('producto_id', pg_temp.pid(), 'nombre', 'MOSTRADOR PRUEBA AUTITO', 'precio', 12000, 'cantidad', 2),
  jsonb_build_object('producto_id', null, 'nombre', 'Varios', 'precio', 1000.5, 'cantidad', 1))) as r;
grant select on v to authenticated;
select pg_temp.ok((select (r ->> 'total')::numeric from v) = 28750.58, 'total con el recargo de la forma de pago (25000,50 + 15%)');
select pg_temp.ok((select subtotal = 25000.50 and recargo = 15 and cuotas = 3 and forma_pago = 'Crédito 3 cuotas'
                     and usuario_id = '00000000-0000-0000-0000-00000000c001' from ventas where id = (select (r ->> 'id')::bigint from v)),
  'guarda lista, recargo, cuotas, forma de pago y quién cobró');
select pg_temp.ok((select count(*) from venta_items where venta_id = (select (r ->> 'id')::bigint from v)) = 2, 'guarda los renglones');
select pg_temp.ok((select sku from venta_items where venta_id = (select (r ->> 'id')::bigint from v) and producto_id is not null) = (select sku from productos where id = pg_temp.pid()), 'con el código del artículo');
select registrar_venta((select id from formas_pago where nombre = 'Efectivo'), '[{"nombre": "Varios", "precio": 500, "cantidad": 1}]');

select pg_temp.falla($$select registrar_venta((select id from formas_pago where nombre = 'Efectivo'), '[]')$$, '22023', 'cuenta vacía');
select pg_temp.falla($$select registrar_venta((select id from formas_pago where nombre = 'Efectivo'), '[{"nombre": "x", "precio": null, "cantidad": 1}]')$$, '22023', 'renglón sin precio');
select pg_temp.falla($$select registrar_venta((select id from formas_pago where nombre = 'Efectivo'), '[{"nombre": "x", "precio": 10, "cantidad": 0}]')$$, '22023', 'cantidad cero');
select pg_temp.falla($$select registrar_venta(999, '[{"nombre": "x", "precio": 10, "cantidad": 1}]')$$, '22023', 'forma de pago que no existe');
select pg_temp.falla($$insert into ventas (forma_pago, subtotal, total) values ('x', 1, 1)$$, '42501', 'no se pueden cargar ventas por fuera del cobro');

-- ---------------------------------------------------------- ventas del día
create temp table d on commit drop as select ventas_del_dia() as x;
grant select on d to authenticated;
select pg_temp.ok((select (x ->> 'cantidad')::int from d) >= 2, 'ventas de hoy');
select pg_temp.ok((select x -> 'ventas' -> 0 ->> 'quien' from d) is not null, 'dice quién cobró');
select anular_venta((select (r ->> 'id')::bigint from v));
select pg_temp.ok((select anulada and anulada_por = '00000000-0000-0000-0000-00000000c001' from ventas where id = (select (r ->> 'id')::bigint from v)), 'anular: queda marcada, no se borra');
select pg_temp.ok((ventas_del_dia() ->> 'total')::numeric = (select x ->> 'total' from d)::numeric - 28750.58, 'la anulada no suma en el total');
select pg_temp.falla($$select anular_venta((select (r ->> 'id')::bigint from v))$$, 'P0002', 'no se anula dos veces');

-- ---------------------------------------------------------- formas de pago
select pg_temp.ok((select string_agg(nombre || ':' || recargo::int || ':' || cuotas, ' ' order by orden) from formas_pago)
  = 'Efectivo:0:1 Transferencia:0:1 Débito:0:1 Crédito 1 cuota:5:1 Crédito 2 cuotas:10:2 Crédito 3 cuotas:15:3', 'formas de pago iniciales');
update formas_pago set recargo = 99 where nombre = 'Efectivo';
select pg_temp.ok((select recargo from formas_pago where nombre = 'Efectivo') = 0, 'un empleado no cambia los recargos (solo el admin)');

-- ---------------------------------------------------------- permisos
reset role;
select pg_temp.como('00000000-0000-0000-0000-00000000c002');
select pg_temp.falla($$select consulta_mostrador('7791111222334')$$, '42501', 'pendiente no consulta');
select pg_temp.falla($$select registrar_venta(1, '[{"nombre": "x", "precio": 10, "cantidad": 1}]')$$, '42501', 'pendiente no cobra');
select pg_temp.falla($$select ventas_del_dia()$$, '42501', 'pendiente no ve ventas');
select pg_temp.ok((select count(*) from ventas) = 0 and (select count(*) from formas_pago) = 0, 'pendiente no ve ventas ni formas de pago');
reset role;
select pg_temp.como(null);
select pg_temp.falla($$select consulta_mostrador('7791111222334')$$, '42501', 'anónimo no consulta');
select pg_temp.falla($$select count(*) from ventas$$, '42501', 'anónimo no lee ventas');
reset role;

rollback;

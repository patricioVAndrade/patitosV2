-- =====================================================================
-- Pruebas del control de stock: conteo, ventas, anulaciones, facturas y la web.
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/stock.test.sql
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
  ('00000000-0000-0000-0000-00000000f101', 'empleada.stock@x.com', '{"full_name": "Empleada"}'),
  ('00000000-0000-0000-0000-00000000f102', 'pendiente.stock@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000f101';

select pg_temp.como('00000000-0000-0000-0000-00000000f101');
create temp table a (n text, id uuid);
grant all on a to authenticated;
insert into a select 'contado', (guardar_producto(jsonb_build_object('nombre', 'STOCK CONTADO', 'categoria_id', (select id from categorias where slug = 'jugueteria'), 'precio', 1000)) ->> 'id')::uuid;
insert into a select 'libre', (guardar_producto(jsonb_build_object('nombre', 'STOCK SIN CONTAR', 'categoria_id', (select id from categorias where slug = 'jugueteria'), 'precio', 500)) ->> 'id')::uuid;
insert into a select 'nuevo', (guardar_producto(jsonb_build_object('nombre', 'STOCK DE FACTURA', 'categoria_id', (select id from categorias where slug = 'jugueteria'), 'precio', 700)) ->> 'id')::uuid;
select pg_temp.ok((select actualizado from productos where id = (select id from a where n = 'contado')) is not null, 'artículos creados');

-- conteo
select pg_temp.ok(guardar_conteo(jsonb_build_array(jsonb_build_object('producto_id', (select id from a where n = 'contado'), 'cantidad', 5))) ->> 'nuevos' = '1', 'primer conteo');
select pg_temp.ok((select cantidad from stock where producto_id = (select id from a where n = 'contado')) = 5, 'quedan 5');
select pg_temp.ok((select disponibilidad from productos where id = (select id from a where n = 'contado')) = 'disponible', 'con 5 la web dice que hay');
select pg_temp.ok(guardar_conteo(jsonb_build_array(jsonb_build_object('producto_id', (select id from a where n = 'contado'), 'cantidad', 4))) ->> 'diferencias' = '1', 'recontar con diferencia');
select pg_temp.ok((select sum(cantidad) from movimientos_stock where producto_id = (select id from a where n = 'contado')) = 4, 'los movimientos suman lo que hay');

-- venta: resta y la web pasa a «quedan pocas»; el no contado no se toca
select registrar_venta((select id from formas_pago where activa order by orden limit 1), jsonb_build_array(
  jsonb_build_object('producto_id', (select id from a where n = 'contado'), 'nombre', 'STOCK CONTADO', 'precio', 1000, 'cantidad', 2),
  jsonb_build_object('producto_id', (select id from a where n = 'libre'), 'nombre', 'STOCK SIN CONTAR', 'precio', 500, 'cantidad', 1)));
select pg_temp.ok((select cantidad from stock where producto_id = (select id from a where n = 'contado')) = 2, 'la venta resta 2');
select pg_temp.ok((select disponibilidad from productos where id = (select id from a where n = 'contado')) = 'pocas', 'con 2 la web dice «quedan pocas»');
select pg_temp.ok(not exists (select 1 from stock where producto_id = (select id from a where n = 'libre')), 'el no contado sigue sin contar');

-- vender más de lo que hay deja 0 y agotado
select registrar_venta((select id from formas_pago where activa order by orden limit 1), jsonb_build_array(
  jsonb_build_object('producto_id', (select id from a where n = 'contado'), 'nombre', 'STOCK CONTADO', 'precio', 1000, 'cantidad', 3)));
select pg_temp.ok((select cantidad from stock where producto_id = (select id from a where n = 'contado')) = 0, 'no baja de 0');
select pg_temp.ok((select disponibilidad from productos where id = (select id from a where n = 'contado')) = 'agotado', 'con 0 la web dice agotado');

-- anular devuelve
select anular_venta((select max(id) from ventas));
select pg_temp.ok((select cantidad from stock where producto_id = (select id from a where n = 'contado')) = 3, 'anular devuelve las 3');
select pg_temp.ok((select disponibilidad from productos where id = (select id from a where n = 'contado')) = 'disponible', 'y vuelve a haber');

-- factura: suma al contado, empieza a contar el nuevo, ignora el que no se cuenta
select pg_temp.ok(ingresar_stock(jsonb_build_array(
  jsonb_build_object('producto_id', (select id from a where n = 'contado'), 'cantidad', 6, 'nuevo', false),
  jsonb_build_object('producto_id', (select id from a where n = 'nuevo'), 'cantidad', 12, 'nuevo', true),
  jsonb_build_object('producto_id', (select id from a where n = 'libre'), 'cantidad', 4, 'nuevo', false)), 'Factura X-1') = '{"articulos": 2, "unidades": 18}'::jsonb, 'la factura suma 18 unidades en 2 artículos');
select pg_temp.ok((select cantidad from stock where producto_id = (select id from a where n = 'contado')) = 9, '3 + 6 = 9');
select pg_temp.ok((select cantidad from stock where producto_id = (select id from a where n = 'nuevo')) = 12, 'el nuevo arranca con 12');
select pg_temp.ok(not exists (select 1 from stock where producto_id = (select id from a where n = 'libre')), 'el que no se cuenta sigue igual');

-- para pedir: el agotado aparece; lo vendido se sugiere
select guardar_conteo(jsonb_build_array(jsonb_build_object('producto_id', (select id from a where n = 'nuevo'), 'cantidad', 0)));
select pg_temp.ok(exists (select 1 from jsonb_array_elements(para_pedir()) x where x ->> 'nombre' = 'STOCK DE FACTURA' and (x ->> 'stock')::int = 0), 'el agotado está para pedir');
select pg_temp.ok((resumen_stock() ->> 'contados')::int >= 2, 'resumen cuenta los contados');

-- dejar de contar
select dejar_de_contar((select id from a where n = 'nuevo'));
select pg_temp.ok(not exists (select 1 from stock where producto_id = (select id from a where n = 'nuevo')), 'vuelve a «sin contar»');

-- consultar precio muestra el stock
select pg_temp.ok((consulta_mostrador((select sku from productos where id = (select id from a where n = 'contado'))) ->> 'stock')::int = 9, 'Consultar ve el stock');

-- validaciones y permisos
select pg_temp.falla($$select guardar_conteo('[{"producto_id": "00000000-0000-0000-0000-000000000000", "cantidad": -1}]')$$, '22023', 'cantidad negativa');
select pg_temp.falla($$select stock_fijar((select id from a limit 1), 1, 'ajuste', null)$$, '42501', 'la función interna no se llama de afuera');
reset role;
select pg_temp.como('00000000-0000-0000-0000-00000000f102');
select pg_temp.falla($$select guardar_conteo('[]')$$, '42501', 'pendiente no cuenta');
select pg_temp.falla($$select para_pedir()$$, '42501', 'pendiente no ve para pedir');
select pg_temp.ok(not exists (select 1 from stock), 'pendiente no lee el stock');
reset role;
select pg_temp.como(null);
select pg_temp.falla($$select resumen_stock()$$, '42501', 'anónimo no ve el stock');

reset role;
rollback;

-- =====================================================================
-- Pruebas de Outlet (unidades con falla: código propio, precio, venta y lo que ve la web).
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/outlet.test.sql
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
  ('00000000-0000-0000-0000-00000000f001', 'empleada.outlet@x.com', '{"full_name": "Empleada Outlet"}'),
  ('00000000-0000-0000-0000-00000000f002', 'pendiente.outlet@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000f001';

select pg_temp.como('00000000-0000-0000-0000-00000000f001');
insert into productos (nombre, categoria_id, precio, mostrar_precio, estado) values ('OUTLET CAMION', (select min(id) from categorias), 20000, true, 'publicado');
create temp table t on commit drop as select id as prod, sku, null::bigint as o, null::text as cod, null::bigint as venta from productos where nombre = 'OUTLET CAMION';

create function pg_temp.nuevo(extra jsonb) returns jsonb language sql as $$
  select guardar_outlet(jsonb_build_object('producto_id', (select prod from t), 'falla', 'Caja rota, el camión anda bien', 'precio', 14000,
    'fotos', '[{"thumb": "2026-12/aaaa-t.webp", "full": "2026-12/aaaa-f-m.webp"}]'::jsonb) || extra) $$;
grant execute on function pg_temp.nuevo(jsonb) to authenticated;
select pg_temp.falla($$select pg_temp.nuevo('{"falla": " "}')$$, '22023', 'sin la falla escrita no se guarda');
select pg_temp.falla($$select pg_temp.nuevo('{"precio": 20000}')$$, '22023', 'más barato que el de lista');
select pg_temp.falla($$select pg_temp.nuevo('{"fotos": []}')$$, '22023', 'para la web hace falta foto');
select pg_temp.falla($$select pg_temp.nuevo('{"fotos": [{"thumb": "../x", "full": "y"}]}')$$, '22023', 'no acepta cualquier ruta de foto');

update t set cod = pg_temp.nuevo('{"cantidad": 2}') ->> 'codigo';
update t set o = (select id from outlet where codigo = t.cod);
select pg_temp.ok((select ean13_valido(cod) and cod like '21%' from t), 'el código es un EAN-13 que empieza con 21');

-- escanear
select pg_temp.ok((select consulta_mostrador(cod) @> '{"encontrado": true, "nombre": "OUTLET CAMION", "outlet": {"precio": 14000, "quedan": 2}}' from t), 'la etiqueta de outlet trae el artículo con su precio de outlet');
select pg_temp.ok((select (consulta_mostrador(sku) ->> 'precio')::numeric = 20000 and consulta_mostrador(sku) -> 'outlet' = 'null'::jsonb and consulta_mostrador(sku) @> '{"outlet_hay": {"unidades": 2, "desde": 14000}}' from t), 'el código común sigue con el precio de lista y avisa que hay en outlet');

-- vender y anular
update t set venta = (cobrar(jsonb_build_object('forma_pago', (select min(id) from formas_pago), 'items', jsonb_build_array(
  jsonb_build_object('producto_id', prod, 'nombre', 'OUTLET CAMION', 'precio', 14000, 'cantidad', 1, 'outlet_id', o)))) ->> 'id')::bigint;
select pg_temp.ok((select vendidas = 1 from outlet where id = (select o from t)), 'cobrar descuenta de outlet');
select pg_temp.ok((select outlet_id = (select o from t) from venta_items where venta_id = (select venta from t)), 'el renglón queda atado a la unidad');
select anular_venta((select venta from t));
select pg_temp.ok((select vendidas = 0 from outlet where id = (select o from t)), 'anular la venta la devuelve');
select registrar_venta((select min(id)::int from formas_pago), jsonb_build_array(jsonb_build_object('producto_id', (select prod from t), 'nombre', 'OUTLET CAMION', 'precio', 20000, 'cantidad', 1)));
select pg_temp.ok((select vendidas = 0 from outlet where id = (select o from t)), 'vender uno bueno no toca el outlet');

-- guardado para un cliente
create temp table g on commit drop as select guardar_guardado(jsonb_build_object('nombre', 'Cliente Prueba', 'items', jsonb_build_array(
  jsonb_build_object('producto_id', (select prod from t), 'nombre', 'OUTLET CAMION', 'precio', 13000, 'cantidad', 1, 'outlet_id', (select o from t))))) as id;
select pg_temp.ok((select x -> 'items' -> 0 @> jsonb_build_object('outlet_id', (select o from t), 'precio_hoy', 14000) from jsonb_array_elements(guardados_lista()) x where (x ->> 'id')::bigint = (select id from g)), 'se puede guardar para un cliente y el precio de hoy es el de outlet');
select actualizar_precios_guardado((select id from g));
select pg_temp.ok((select precio = 14000 from guardado_items where guardado_id = (select id from g)), 'actualizar el precio usa el de outlet');

-- editar y retirar
select pg_temp.falla($$select guardar_outlet(jsonb_build_object('id', (select o from t), 'falla', 'Otra falla', 'precio', 25000, 'en_web', false))$$, '22023', 'al editar tampoco puede ser más caro que el de lista');
select guardar_outlet(jsonb_build_object('id', (select o from t), 'falla', 'Falta la caja', 'precio', 12000, 'cantidad', 2, 'fotos', '[{"thumb": "2026-12/aaaa-t.webp", "full": "2026-12/aaaa-f-m.webp"}]'::jsonb));
select pg_temp.falla($$insert into outlet (producto_id, falla, precio) values ((select prod from t), 'directo', 1)$$, '42501', 'la tabla no se escribe directo');

-- lo que ve la web
select pg_temp.como(null);
select pg_temp.ok((select falla = 'Falta la caja' and precio = 12000 and precio_normal = 20000 and quedan = 2 from v_outlet where nombre = 'OUTLET CAMION'), 'la web ve el precio, la falla y cuántas quedan');
select pg_temp.falla($$select * from outlet$$, '42501', 'pero no la tabla');
select pg_temp.falla($$select outlet_lista()$$, '42501', 'ni la lista del panel');
select pg_temp.como('00000000-0000-0000-0000-00000000f001');
update productos set mostrar_precio = false where id = (select prod from t);
select pg_temp.ok((select precio_normal is null from v_outlet where nombre = 'OUTLET CAMION'), 'si la web no mostraba el precio, no lo muestra acá');
update productos set estado = 'borrador' where id = (select prod from t);
select pg_temp.ok(not exists (select 1 from v_outlet where nombre = 'OUTLET CAMION'), 'de un artículo oculto no se muestra');
update productos set estado = 'publicado' where id = (select prod from t);
select cambiar_outlet((select o from t), 'retirar', 'Se lo llevó el proveedor');
select pg_temp.ok(not exists (select 1 from v_outlet where nombre = 'OUTLET CAMION') and (select consulta_mostrador(cod) @> '{"outlet": {"quedan": 0}}' from t), 'retirado: sale de la web y al escanearlo figura que no queda');
select cambiar_outlet((select o from t), 'volver');

-- unir repetidos
insert into productos (nombre, categoria_id) values ('OUTLET CAMION 2', (select min(id) from categorias));
select unir_productos((select id from productos where nombre = 'OUTLET CAMION 2'), (select prod from t));
select pg_temp.ok((select producto_id = (select id from productos where nombre = 'OUTLET CAMION 2') from outlet where id = (select o from t)), 'al unir repetidos pasa al que queda');

select pg_temp.como('00000000-0000-0000-0000-00000000f002');
select pg_temp.falla($$select guardar_outlet('{}')$$, '42501', 'un usuario pendiente no carga outlet');
select pg_temp.falla($$select cambiar_outlet(1, 'retirar')$$, '42501', 'ni lo retira');
select pg_temp.ok((select count(*) = 0 from outlet), 'ni lo ve');

rollback;

-- =====================================================================
-- Pruebas de la lista completa del proveedor: revisar precios y vincular.
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/lista_proveedor.test.sql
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
  ('00000000-0000-0000-0000-00000000f501', 'empleada.lista@x.com', '{"full_name": "Empleada"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000f501';
insert into proveedores (nombre) values ('PROVEEDOR PRUEBA LISTA'), ('OTRO PROVEEDOR PRUEBA LISTA') on conflict do nothing;

select pg_temp.como('00000000-0000-0000-0000-00000000f501');
create temp table a (n text, id uuid);
grant all on a to authenticated;
insert into a select 'suyo', (guardar_producto(jsonb_build_object('nombre', 'ARTICULO LISTA SUYO', 'categoria_id', (select id from categorias where slug = 'jugueteria'), 'proveedor_id', (select id from proveedores where nombre = 'PROVEEDOR PRUEBA LISTA'))) ->> 'id')::uuid;
insert into a select 'sin', (guardar_producto(jsonb_build_object('nombre', 'ARTICULO LISTA SIN PROVEEDOR', 'categoria_id', (select id from categorias where slug = 'jugueteria'))) ->> 'id')::uuid;
insert into a select 'otro', (guardar_producto(jsonb_build_object('nombre', 'ARTICULO LISTA DE OTRO', 'categoria_id', (select id from categorias where slug = 'jugueteria'), 'proveedor_id', (select id from proveedores where nombre = 'OTRO PROVEEDOR PRUEBA LISTA'))) ->> 'id')::uuid;
insert into codigos (codigo, producto_id, tipo) values ('LIS900001', (select id from a where n = 'suyo'), 'proveedor');
insert into productos_privado (producto_id, costo) values ((select id from a where n = 'suyo'), 1000);

create temp table r as select articulos_para_proveedor((select id from proveedores where nombre = 'PROVEEDOR PRUEBA LISTA')) as j;
grant all on r to authenticated;
select pg_temp.ok((select count(*) from r, jsonb_array_elements(j) e where e ->> 'nombre' like 'ARTICULO LISTA%') = 2, 'trae los suyos y los sin proveedor, no los de otro');
select pg_temp.ok((select e from r, jsonb_array_elements(j) e where e ->> 'nombre' = 'ARTICULO LISTA SUYO') @> '{"del_proveedor": true, "costo": 1000, "codigos": ["LIS900001"]}', 'con costo, códigos y si ya es del proveedor');
select pg_temp.ok((select e ->> 'del_proveedor' from r, jsonb_array_elements(j) e where e ->> 'nombre' = 'ARTICULO LISTA SIN PROVEEDOR') = 'false', 'el sin proveedor se marca como tal');

select pg_temp.ok(precios_sugeridos(array[6380, 50, null]::numeric[]) = array[12800, null, null]::numeric[], 'precios sugeridos de muchos costos juntos, en orden');

create temp table k as select actualizar_costos(jsonb_build_array(
  jsonb_build_object('producto_id', (select id from a where n = 'suyo'), 'costo', 1200, 'precio', 2400),
  jsonb_build_object('producto_id', (select id from a where n = 'sin'), 'costo', 500),
  jsonb_build_object('producto_id', gen_random_uuid(), 'costo', 1))) as j;
grant all on k to authenticated;
select pg_temp.ok((select j from k) = '{"costos": 2, "precios": 1}', 'cuenta los costos y precios cambiados (el inexistente no)');
select pg_temp.ok((select costo from productos_privado where producto_id = (select id from a where n = 'suyo')) = 1200, 'guarda el costo nuevo');
select pg_temp.ok((select precio from productos where id = (select id from a where n = 'suyo')) = 2400, 'y el precio, si vino');
select pg_temp.ok((select costo from productos_privado where producto_id = (select id from a where n = 'sin')) = 500, 'crea el costo si no tenía');
select pg_temp.ok((actualizar_costos(jsonb_build_array(jsonb_build_object('producto_id', (select id from a where n = 'suyo'), 'costo', 1200))) ->> 'costos')::int = 0, 'el mismo costo no cuenta');
select pg_temp.falla($$select actualizar_costos(jsonb_build_array(jsonb_build_object('producto_id', (select id from a where n = 'suyo'), 'costo', -5)))$$, '22023', 'costo negativo');

reset role;
select pg_temp.como(null);
select pg_temp.falla($$select articulos_para_proveedor(1::smallint)$$, '42501', 'anónimo no ve los artículos con costo');
select pg_temp.falla($$select actualizar_costos('[]')$$, '42501', 'anónimo no cambia costos');
select pg_temp.falla($$select precios_sugeridos(array[1000]::numeric[])$$, '42501', 'anónimo no calcula precios');

reset role;
rollback;

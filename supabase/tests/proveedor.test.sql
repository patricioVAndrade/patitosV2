-- =====================================================================
-- Pruebas de vincular artículos con la web del proveedor repetidas.
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/marcas.test.sql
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
  ('00000000-0000-0000-0000-00000000f401', 'empleada.marcas@x.com', '{"full_name": "Empleada"}'),
  ('00000000-0000-0000-0000-00000000f002', 'pendiente.marcas@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000f401';

select pg_temp.como('00000000-0000-0000-0000-00000000f401');
create temp table a (n text, id uuid);
grant all on a to authenticated;
insert into a select 'uno', (guardar_producto(jsonb_build_object('nombre', 'PERFUME PRUEBA PROVEEDOR', 'categoria_id', (select id from categorias where slug = 'jugueteria'))) ->> 'id')::uuid;
insert into a select 'otro', (guardar_producto(jsonb_build_object('nombre', 'OTRO ARTICULO PRUEBA', 'categoria_id', (select id from categorias where slug = 'jugueteria'))) ->> 'id')::uuid;
insert into codigos (codigo, producto_id, tipo) values ('7790000000028', (select id from a where n = 'otro'), 'barras');
insert into proveedores (nombre) values ('PROVEEDOR PRUEBA VINCULAR') on conflict do nothing;

create temp table r as select vincular_proveedor((select id from proveedores where nombre = 'PROVEEDOR PRUEBA VINCULAR'), jsonb_build_array(jsonb_build_object(
  'producto_id', (select id from a where n = 'uno'), 'codigo', 'JAC 900001',
  'barras', jsonb_build_array('7790000000011', '7790000000028', '7790000000011', 'xx'),
  'modelos', jsonb_build_array('BELLA', 'RAPUNZEL')))) as j;
grant all on r to authenticated;

select pg_temp.ok((select (j ->> 'vinculados')::int from r) = 1, 'un artículo vinculado');
select pg_temp.ok((select proveedor_id from productos where id = (select id from a where n = 'uno')) = (select id from proveedores where nombre = 'PROVEEDOR PRUEBA VINCULAR'), 'queda con ese proveedor');
select pg_temp.ok(exists (select 1 from codigos where codigo = 'JAC900001' and tipo = 'proveedor' and producto_id = (select id from a where n = 'uno')), 'guarda su código del proveedor (sin espacios)');
select pg_temp.ok((select (j ->> 'barras')::int from r) = 1, 'un código de barras nuevo (sin repetir ni basura)');
select pg_temp.ok((select jsonb_array_length(j -> 'ocupados') from r) = 1 and (select j -> 'ocupados' -> 0 ->> 'codigo' from r) = '7790000000028', 'avisa el que ya era de otro artículo');
select pg_temp.ok((select producto_id from codigos where codigo = '7790000000028') = (select id from a where n = 'otro'), 'y no se lo saca al otro');
select pg_temp.ok((select variantes from productos where id = (select id from a where n = 'uno')) = 'Bella, Rapunzel', 'anota los modelos');
select pg_temp.ok((vincular_proveedor((select id from proveedores where nombre = 'PROVEEDOR PRUEBA VINCULAR'), jsonb_build_array(jsonb_build_object('producto_id', (select id from a where n = 'uno'), 'codigo', 'JAC900001', 'barras', jsonb_build_array('7790000000011')))) ->> 'barras')::int = 0, 'la segunda vez no duplica nada');
select pg_temp.falla($$select vincular_proveedor(32000::smallint, '[]')$$, '22023', 'proveedor inexistente');

-- marcas: crear_marcas reusa la que se escribe igual y crea la que falta
reset role;
insert into marcas (nombre, slug) values ('DI TOYS PRUEBA', '');
select pg_temp.como('00000000-0000-0000-0000-00000000f401');
create temp table m as select crear_marcas(array['ditoys prueba', '  marca  nueva   prueba ']) as ids;
grant all on m to authenticated;
select pg_temp.ok((select ids[1] from m) = (select id from marcas where nombre = 'DI TOYS PRUEBA'), 'usa la marca que ya estaba (sin espacios ni mayúsculas)');
select pg_temp.ok((select nombre from marcas where id = (select ids[2] from m)) = 'MARCA NUEVA PRUEBA', 'crea la que falta, en mayúsculas y sin espacios de más');
select pg_temp.ok((select array[ids[2], ids[1]] from m) = crear_marcas(array['MARCA NUEVA PRUEBA', 'DI TOYS PRUEBA']), 'la segunda vez no duplica');
select pg_temp.falla($$select crear_marcas(array['x'])$$, '22023', 'nombre de marca muy corto');

-- la marca se pone si no tiene; con pisar_marca, aunque tenga otra
select pg_temp.ok((vincular_proveedor((select id from proveedores where nombre = 'PROVEEDOR PRUEBA VINCULAR'), jsonb_build_array(jsonb_build_object('producto_id', (select id from a where n = 'uno'), 'marca_id', (select ids[1] from m)))) ->> 'marcas')::int = 1, 'pone la marca al que no tenía: cuenta');
select pg_temp.ok((select marca_id from productos where id = (select id from a where n = 'uno')) = (select ids[1] from m), 'pone la marca al que no tenía');
select pg_temp.ok((vincular_proveedor((select id from proveedores where nombre = 'PROVEEDOR PRUEBA VINCULAR'), jsonb_build_array(jsonb_build_object('producto_id', (select id from a where n = 'uno'), 'marca_id', (select ids[2] from m)))) ->> 'marcas')::int = 0, 'no pisa la marca que ya tenía: cuenta');
select pg_temp.ok((select marca_id from productos where id = (select id from a where n = 'uno')) = (select ids[1] from m), 'no pisa la marca que ya tenía');
select pg_temp.ok((vincular_proveedor((select id from proveedores where nombre = 'PROVEEDOR PRUEBA VINCULAR'), jsonb_build_array(jsonb_build_object('producto_id', (select id from a where n = 'uno'), 'marca_id', (select ids[2] from m), 'pisar_marca', true))) ->> 'marcas')::int = 1, 'la cambia si la persona lo eligió: cuenta');
select pg_temp.ok((select marca_id from productos where id = (select id from a where n = 'uno')) = (select ids[2] from m), 'la cambia si la persona lo eligió');

-- lo elegido para cada fabricante se recuerda (el personal lo guarda y lo lee)
insert into marcas_fabricante (proveedor_id, fabricante, marca_id)
values ((select id from proveedores where nombre = 'PROVEEDOR PRUEBA VINCULAR'), 'fabprueba', (select ids[1] from m));
select pg_temp.ok((select marca_id from marcas_fabricante where fabricante = 'fabprueba') = (select ids[1] from m), 'recuerda la marca elegida para un fabricante');
select pg_temp.falla($$insert into marcas_fabricante (proveedor_id, fabricante) values (1, 'Con Espacios')$$, '23514', 'la clave del fabricante va sin mayúsculas ni espacios');

reset role;
select pg_temp.como(null);
select pg_temp.falla($$select count(*) from marcas_fabricante$$, '42501', 'anónimo no ve las marcas por fabricante');
select pg_temp.falla($$select vincular_proveedor(1::smallint, '[]')$$, '42501', 'anónimo no vincula');
select pg_temp.falla($$select crear_marcas(array['NADA'])$$, '42501', 'anónimo no crea marcas');

reset role;
rollback;

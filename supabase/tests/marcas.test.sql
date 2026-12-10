-- =====================================================================
-- Pruebas de unir marcas repetidas.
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
  ('00000000-0000-0000-0000-00000000f001', 'empleada.marcas@x.com', '{"full_name": "Empleada"}'),
  ('00000000-0000-0000-0000-00000000f002', 'pendiente.marcas@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000f001';

select pg_temp.como('00000000-0000-0000-0000-00000000f001');
insert into marcas (nombre, slug) values ('SEBIGUS PRUEBA', ''), ('SABIGUS PRUEBA', ''), ('SBG PRUEBA', '');
create temp table m as select id, nombre from marcas where nombre like '%PRUEBA';
grant select on m to authenticated;
select guardar_producto(jsonb_build_object('nombre', 'ART MARCA A', 'categoria_id', (select id from categorias where slug = 'jugueteria'), 'marca_id', (select id from m where nombre = 'SABIGUS PRUEBA')));
select guardar_producto(jsonb_build_object('nombre', 'ART MARCA B', 'categoria_id', (select id from categorias where slug = 'jugueteria'), 'marca_id', (select id from m where nombre = 'SBG PRUEBA')));
select guardar_producto(jsonb_build_object('nombre', 'ART MARCA C', 'categoria_id', (select id from categorias where slug = 'jugueteria'), 'marca_id', (select id from m where nombre = 'SEBIGUS PRUEBA')));

select pg_temp.ok(unir_marcas((select id from m where nombre = 'SEBIGUS PRUEBA'),
  array[(select id from m where nombre = 'SABIGUS PRUEBA'), (select id from m where nombre = 'SBG PRUEBA'), (select id from m where nombre = 'SEBIGUS PRUEBA')]) = 2,
  'pasa los 2 artículos (ignora la misma marca en la lista)');
select pg_temp.ok((select count(*) from productos where nombre like 'ART MARCA %' and marca_id = (select id from m where nombre = 'SEBIGUS PRUEBA')) = 3, 'los tres quedan con SEBIGUS');
select pg_temp.ok((select count(*) from marcas where nombre in ('SABIGUS PRUEBA', 'SBG PRUEBA')) = 0, 'las repetidas se borran');

select pg_temp.falla($$select unir_marcas((select id from m where nombre = 'SEBIGUS PRUEBA'), '{}')$$, '22023', 'sin marcas para unir');
select pg_temp.falla($$select unir_marcas(-1, array[1])$$, 'P0002', 'destino inexistente');

reset role;
select pg_temp.como('00000000-0000-0000-0000-00000000f002');
select pg_temp.falla($$select unir_marcas(1, array[2])$$, '42501', 'pendiente no une marcas');
reset role;
select pg_temp.como(null);
select pg_temp.falla($$select unir_marcas(1, array[2])$$, '42501', 'anónimo no une marcas');
reset role;

rollback;

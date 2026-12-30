-- Pruebas de las notas internas de cada artículo (cada uno ve solo las suyas).
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/notas.test.sql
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
  ('00000000-0000-0000-0000-00000000e001', 'una.notas@x.com', '{"full_name": "Una"}'),
  ('00000000-0000-0000-0000-00000000e002', 'admin.notas@x.com', '{"full_name": "Otro admin"}'),
  ('00000000-0000-0000-0000-00000000e003', 'pendiente.notas@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000e001';
update perfiles set estado = 'activo', rol = 'admin' where id = '00000000-0000-0000-0000-00000000e002';

create temp table a on commit drop as
  with n as (
    insert into productos (nombre, categoria_id, estado)
    select x, (select min(id) from categorias), 'publicado' from unnest(array['NOTA QUEDA', 'NOTA SALE']) x
    returning id, nombre)
  select * from n;
grant select on a to anon, authenticated;

select pg_temp.como('00000000-0000-0000-0000-00000000e001');
insert into notas_articulo (producto_id, texto) select id, 'le falta una rueda' from a where nombre = 'NOTA SALE';
select pg_temp.ok((select count(*) = 1 from notas_articulo), 'quien la escribe la lee');
select pg_temp.falla($$insert into notas_articulo (producto_id, texto) select id, '   ' from a limit 1$$, '23514', 'una nota vacía no se guarda');
select pg_temp.falla($$insert into notas_articulo (producto_id, texto, creado_por) select id, 'x', '00000000-0000-0000-0000-00000000e002' from a limit 1$$, '42501', 'no se escribe a nombre de otro');
select pg_temp.falla($$delete from notas_articulo where true$$, '42501', 'no se borran');

select pg_temp.como('00000000-0000-0000-0000-00000000e002');
select pg_temp.ok((select count(*) = 0 from notas_articulo), 'otro usuario no las ve, aunque sea admin');
update notas_articulo set texto = 'pisada' where true;
select pg_temp.ok((select count(*) = 0 from historial where cambios::text like '%le falta una rueda%'), 'el texto no queda en el historial');
insert into notas_articulo (producto_id, texto) select id, 'la del otro' from a where nombre = 'NOTA SALE';
-- otro es el que une: igual pasan las notas de los dos
select unir_productos((select id from a where nombre = 'NOTA QUEDA'), (select id from a where nombre = 'NOTA SALE'));

select pg_temp.como('00000000-0000-0000-0000-00000000e001');
select pg_temp.ok((select texto = 'le falta una rueda' and producto_id = (select id from a where nombre = 'NOTA QUEDA') from notas_articulo), 'al unir repetidos pasa al que queda, sin cambiar');
update notas_articulo set lista_en = now() where true;
select pg_temp.ok((select lista_en is not null from notas_articulo), 'se marca como lista');

select pg_temp.como('00000000-0000-0000-0000-00000000e003');
select pg_temp.ok((select count(*) = 0 from notas_articulo), 'un usuario pendiente no ve nada');
select pg_temp.falla($$insert into notas_articulo (producto_id, texto) select id, 'x' from a limit 1$$, '42501', 'un usuario pendiente no escribe');
select pg_temp.como(null);
select pg_temp.falla($$select * from notas_articulo$$, '42501', 'la tienda no puede leerlas');

rollback;

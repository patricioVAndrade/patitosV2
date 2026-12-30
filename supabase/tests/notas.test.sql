-- Pruebas de las notas internas de cada artículo (compartidas: cualquiera las toma y las resuelve).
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
create temp table t on commit drop as select id from notas_articulo;
grant select on t to anon, authenticated;
select pg_temp.falla($$insert into notas_articulo (producto_id, texto) select id, '   ' from a limit 1$$, '23514', 'una nota vacía no se guarda');
select pg_temp.falla($$insert into notas_articulo (producto_id, texto, creado_por) select id, 'x', '00000000-0000-0000-0000-00000000e002' from a limit 1$$, '42501', 'no se escribe a nombre de otro');
select pg_temp.falla($$update notas_articulo set tomada_en = now() where true$$, '42501', 'tomarla va solo por la función');
select pg_temp.falla($$delete from notas_articulo where true$$, '42501', 'no se borran');

select pg_temp.como('00000000-0000-0000-0000-00000000e002');
select pg_temp.ok((select notas_lista() -> 0 ->> 'escribio' = 'Una'), 'la ve otro usuario, con el nombre de quien la escribió');
update notas_articulo set texto = 'pisada' where true;
select pg_temp.ok((select texto = 'le falta una rueda' from notas_articulo), 'el texto lo corrige solo quien la escribió');
select cambiar_nota((select id from t), 'tomar');

select pg_temp.como('00000000-0000-0000-0000-00000000e001');
select pg_temp.ok((select notas_lista(false, (select id from a where nombre = 'NOTA SALE')) -> 0 ->> 'tomo' = 'Otro admin'), 'la empleada ve quién la tomó');
select pg_temp.falla($$select cambiar_nota((select id from t), 'tomar')$$, 'P0002', 'la que ya tomó otro no se puede tomar');
select pg_temp.falla($$select cambiar_nota((select id from t), 'soltar')$$, 'P0002', 'la suelta solo quien la tomó');
select cambiar_nota((select id from t), 'resolver');
select pg_temp.ok(notas_lista() = '[]' and notas_lista(true) -> 0 ->> 'resolvio' = 'Una', 'la resuelve cualquiera y sale de pendientes');
select pg_temp.falla($$select cambiar_nota((select id from t), 'resolver')$$, 'P0002', 'no se resuelve dos veces');
select cambiar_nota((select id from t), 'reabrir');
select pg_temp.ok((select notas_lista() -> 0 ->> 'tomada_en' is null), 'al volver a abrirla queda sin tomar');
select unir_productos((select id from a where nombre = 'NOTA QUEDA'), (select id from a where nombre = 'NOTA SALE'));
select pg_temp.ok((select producto_id = (select id from a where nombre = 'NOTA QUEDA') from notas_articulo), 'al unir repetidos pasa al que queda');

select pg_temp.como('00000000-0000-0000-0000-00000000e003');
select pg_temp.ok((select count(*) = 0 from notas_articulo), 'un usuario pendiente no ve nada');
select pg_temp.falla($$select notas_lista()$$, '42501', 'ni con la función');
select pg_temp.falla($$select cambiar_nota((select id from t), 'tomar')$$, '42501', 'ni las toma');
select pg_temp.falla($$insert into notas_articulo (producto_id, texto) select id, 'x' from a limit 1$$, '42501', 'ni escribe');
select pg_temp.como(null);
select pg_temp.falla($$select * from notas_articulo$$, '42501', 'la tienda no puede leerlas');
select pg_temp.falla($$select notas_lista()$$, '42501', 'la tienda tampoco con la función');

rollback;

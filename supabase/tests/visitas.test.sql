-- =====================================================================
-- Pruebas del contador de visitas.
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/visitas.test.sql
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

-- empezar de cero (todo se deshace al final)
delete from visitas; delete from visitas_sesiones;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000f701', 'visitas@prueba.test', '{"name":"Visitas"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000f701';

-- la web (anónima) avisa
select pg_temp.como(null);
select latido('00000000-0000-0000-0000-0000000000a1', '/', true, true, 'www.google.com');
select latido('00000000-0000-0000-0000-0000000000a1', '/', false, true, null);             -- «sigo acá»: no suma
select latido('00000000-0000-0000-0000-0000000000a1', '/p/pb-999999/algo', true, true, null);
select latido('00000000-0000-0000-0000-0000000000a2', '/?q=casita', true, false, '<script>');
select latido('00000000-0000-0000-0000-0000000000a3', 'javascript:alert(1)', true, false, null); -- no es una página
select latido('00000000-0000-0000-0000-0000000000a3', '//otro.sitio/x', true, false, null);
select pg_temp.falla($$select * from visitas$$, '42501', 'anónimo no lee las visitas');
select pg_temp.falla($$select visitas_panel(7)$$, '42501', 'anónimo no ve el resumen');

reset role;
select pg_temp.ok((select count(*) from visitas_sesiones) = 2, 'dos visitantes (lo que no es una página no cuenta)');
select pg_temp.ok((select count(*) from visitas) = 3, 'tres páginas vistas (el «sigo acá» no suma)');
select pg_temp.ok((select ruta from visitas_sesiones where sesion = '00000000-0000-0000-0000-0000000000a1') = '/p/PB-999999', 'el artículo se guarda sin el nombre de la dirección');
select pg_temp.ok((select origen from visitas_sesiones where sesion = '00000000-0000-0000-0000-0000000000a2') = 'script', 'el origen se limpia');

-- el personal ve el resumen
select pg_temp.como('00000000-0000-0000-0000-00000000f701');
select pg_temp.ok((visitas_panel(7)->>'ahora')::int = 2, 'dos en la web ahora');
select pg_temp.ok((visitas_panel(7)->'hoy'->>'paginas')::int = 3, 'tres páginas hoy');
select pg_temp.ok((visitas_panel(7)->'hoy'->>'celular')::int = 1, 'uno desde el celular');
select pg_temp.ok(jsonb_array_length(visitas_panel(7)->'dias') = 7, 'siete días');
select pg_temp.ok((visitas_panel(7)->'paginas') @> '[{"nombre":"Búsqueda: «casita»"}]', 'muestra la búsqueda con su texto');
select pg_temp.ok((visitas_panel(7)->'origenes') @> '[{"origen":"www.google.com"}]', 'de dónde llegó');

reset role;
rollback;

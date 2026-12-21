-- =====================================================================
-- Pruebas del registro de eventos.
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/registro.test.sql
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

delete from public.registro;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin-reg@prueba.local'),
  ('00000000-0000-0000-0000-0000000000e1', 'empleada-reg@prueba.local');
update public.perfiles set estado = 'activo', rol = 'admin', nombre = 'Admin Prueba' where id = '00000000-0000-0000-0000-0000000000a1';
update public.perfiles set estado = 'activo', rol = 'empleado', nombre = 'Empleada Prueba' where id = '00000000-0000-0000-0000-0000000000e1';

-- la empleada registra un error del panel: queda con su nombre
select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
select public.registrar_evento('{"nivel":"error","origen":"panel","evento":"aviso","mensaje":"UPDATE requires a WHERE clause","pantalla":"/panel/coronel","detalle":{"x":1}}');
select public.registrar_evento('{"nivel":"info","origen":"panel","evento":"accion","mensaje":"Listo ✔"}');
-- pero no lo puede leer (solo el administrador)
select pg_temp.ok((select count(*) from public.registro) = 0, 'la empleada no ve el registro');

-- sin sesión: solo errores de la tienda o del servidor
select pg_temp.como(null);
select public.registrar_evento('{"nivel":"error","origen":"tienda","evento":"error_programa","mensaje":"x is undefined"}');
select public.registrar_evento('{"nivel":"info","origen":"tienda","evento":"x","mensaje":"no se guarda"}');
select public.registrar_evento('{"nivel":"error","origen":"panel","evento":"x","mensaje":"no se guarda"}');
select public.registrar_evento('{"nivel":"error","origen":"automatico","evento":"x","mensaje":"no se guarda"}');

select pg_temp.como('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select count(*) from public.registro) = 3, 'se guardaron 3 (2 del panel y 1 de la tienda)');
select pg_temp.ok((select usuario = 'Empleada Prueba' and pantalla = '/panel/coronel' and detalle = '{"x":1}' from public.registro where evento = 'aviso'),
  'el error del panel tiene quién, dónde y el detalle');
select pg_temp.ok((select usuario_id is null and usuario is null from public.registro where origen = 'tienda'), 'el de la tienda no tiene usuario');

-- datos raros no rompen nada
select public.registrar_evento('{"nivel":"grave","origen":"panel","mensaje":"x"}');
select public.registrar_evento(jsonb_build_object('nivel', 'aviso', 'origen', 'panel', 'mensaje', repeat('a', 5000), 'detalle', jsonb_build_object('t', repeat('b', 30000))));
select pg_temp.ok((select count(*) from public.registro) = 4, 'un nivel inválido se ignora');
select pg_temp.ok((select char_length(mensaje) = 2000 and detalle ? 'recortado' from public.registro where nivel = 'aviso'), 'lo muy largo se recorta');

-- nadie lo escribe ni lo borra directo
select pg_temp.ok(not has_table_privilege('authenticated', 'public.registro', 'INSERT'), 'no se puede escribir directo');
select pg_temp.ok(not has_table_privilege('authenticated', 'public.registro', 'DELETE'), 'no se puede borrar');

rollback;

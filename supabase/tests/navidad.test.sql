-- =====================================================================
-- Pruebas de Navidad: temporada, aviso de la web y cartitas para Papá Noel.
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/navidad.test.sql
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
  ('00000000-0000-0000-0000-00000000e001', 'empleada.navidad@x.com', '{"full_name": "Empleada"}'),
  ('00000000-0000-0000-0000-00000000e002', 'pendiente.navidad@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000e001';
delete from cartitas;

select pg_temp.como('00000000-0000-0000-0000-00000000e001');
create temp table p on commit drop as
select x.clave, guardar_producto(jsonb_build_object('nombre', x.nombre, 'categoria_id', (select id from categorias where slug = 'jugueteria'), 'estado', x.estado)) ->> 'sku' as sku
  from (values ('pub', 'NAVIDAD PRUEBA PELOTA', 'publicado'), ('oculto', 'NAVIDAD PRUEBA OCULTO', 'borrador')) x(clave, nombre, estado);
grant select on p to anon, authenticated;
create function pg_temp.sku(c text) returns text language sql as $$ select sku from p where clave = c $$;
grant execute on function pg_temp.sku(text) to anon, authenticated;

-- ---------------------------------------------------------- temporada y aviso
select guardar_web('{"navidad": {"modo": "si", "desde": "12-01", "hasta": "12-26"}}', '{"texto": "  Abrimos el 24 de 9 a 13  ", "desde": "2026-12-20", "hasta": ""}');
reset role;
select pg_temp.como(null);
select pg_temp.ok((select temporada #>> '{navidad,modo}' from v_web) = 'si', 'la web lee la temporada');
select pg_temp.ok((select aviso ->> 'texto' from v_web) = 'Abrimos el 24 de 9 a 13', 'y el aviso, sin espacios de más');
select pg_temp.ok((select aviso ->> 'desde' from v_web) = '2026-12-20' and (select aviso -> 'hasta' from v_web) = 'null'::jsonb, 'fechas del aviso (vacía = sin fecha)');
select pg_temp.falla($$select guardar_web('{"navidad": {"modo": "no", "desde": "12-01", "hasta": "12-26"}}', '{"texto": ""}')$$, '42501', 'anónimo no cambia la web');
select pg_temp.falla($$select clave from config$$, '42501', 'anónimo no lee el resto de la configuración');
reset role;
select pg_temp.como('00000000-0000-0000-0000-00000000e002');
select pg_temp.falla($$select guardar_web('{"navidad": {"modo": "no", "desde": "12-01", "hasta": "12-26"}}', '{"texto": ""}')$$, '42501', 'pendiente no cambia la web');
reset role;
select pg_temp.como('00000000-0000-0000-0000-00000000e001');
select pg_temp.falla($$select guardar_web('{"navidad": {"modo": "quizas", "desde": "12-01", "hasta": "12-26"}}', '{"texto": ""}')$$, '22023', 'modo inválido');
select pg_temp.falla($$select guardar_web('{"navidad": {"modo": "auto", "desde": "1/12", "hasta": "12-26"}}', '{"texto": ""}')$$, '22023', 'fecha inválida');
select pg_temp.falla($$select guardar_web('{"navidad": {"modo": "auto", "desde": "12-01", "hasta": "12-26"}}', jsonb_build_object('texto', repeat('x', 161)))$$, '22023', 'aviso de más de 160 letras');

-- Reyes: se guarda igual que Navidad; un panel viejo que no lo manda no lo borra
select guardar_web('{"navidad": {"modo": "auto", "desde": "12-01", "hasta": "12-26"}, "reyes": {"modo": "si", "desde": "12-27", "hasta": "01-06"}}', '{"texto": ""}');
select pg_temp.ok((select temporada #>> '{reyes,modo}' from v_web) = 'si', 'guarda la temporada de Reyes');
select guardar_web('{"navidad": {"modo": "no", "desde": "12-01", "hasta": "12-26"}}', '{"texto": ""}');
select pg_temp.ok((select temporada #>> '{reyes,modo}' from v_web) = 'si' and (select temporada #>> '{navidad,modo}' from v_web) = 'no', 'sin Reyes en el pedido, queda como estaba');
select pg_temp.falla($$select guardar_web('{"navidad": {"modo": "no", "desde": "12-01", "hasta": "12-26"}, "reyes": {"modo": "quizas", "desde": "12-27", "hasta": "01-06"}}', '{"texto": ""}')$$, '22023', 'Reyes con modo inválido');

-- ---------------------------------------------------------- cartitas
reset role;
select pg_temp.como(null);
select enviar_cartita(jsonb_build_array(
  jsonb_build_object('sku', lower(pg_temp.sku('pub'))),
  jsonb_build_object('texto', '  Una   bici rosa  '),
  jsonb_build_object('sku', pg_temp.sku('oculto')),         -- oculto: no cuenta
  jsonb_build_object('sku', 'PB-999999'),                   -- no existe
  jsonb_build_object('texto', 'x'),                         -- muy corto
  '"suelto"'::jsonb));
select enviar_cartita('[{"texto": "una bici rosa"}, {"texto": "Un perrito"}, {"texto": "a3"}, {"texto": "a4"}, {"texto": "a5"}, {"texto": "a6"}]');
select pg_temp.falla($$select enviar_cartita('[{"texto": "x"}]')$$, '22023', 'cartita sin deseos válidos');
select pg_temp.falla($$select enviar_cartita('"hola"')$$, '22023', 'cartita que no es una lista');
select pg_temp.falla($$select count(*) from cartitas$$, '42501', 'anónimo no lee las cartitas');
select pg_temp.falla($$select resumen_cartitas()$$, '42501', 'anónimo no ve el resumen');
reset role;
select pg_temp.ok((select count(*) from cartitas) = 2, 'se guardaron las dos cartitas');
select pg_temp.ok((select deseos from cartitas order by id limit 1) = jsonb_build_array(jsonb_build_object('sku', pg_temp.sku('pub')), '{"texto": "Una bici rosa"}'::jsonb),
  'guarda solo lo válido, prolijo (sin nombre ni edad)');
select pg_temp.ok((select jsonb_array_length(deseos) from cartitas order by id desc limit 1) = 5, 'hasta 5 deseos');

select pg_temp.como('00000000-0000-0000-0000-00000000e001');
create temp table r on commit drop as select resumen_cartitas(30) as x;
grant select on r to authenticated;
select pg_temp.ok((select (x ->> 'total')::int from r) = 2, 'resumen: total');
select pg_temp.ok((select x -> 'textos' -> 0 from r) = '{"texto": "una bici rosa", "veces": 2}', 'resumen: lo que no hay, los más repetidos primero');
select pg_temp.ok((select x -> 'articulos' -> 0 ->> 'sku' from r) = pg_temp.sku('pub'), 'resumen: los del local más pedidos');
reset role;
select pg_temp.como('00000000-0000-0000-0000-00000000e002');
select pg_temp.falla($$select resumen_cartitas()$$, '42501', 'pendiente no ve el resumen');
select pg_temp.ok((select count(*) from cartitas) = 0, 'pendiente no ve las cartitas');
reset role;

rollback;

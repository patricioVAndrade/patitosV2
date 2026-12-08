-- =====================================================================
-- Pruebas de las tarjetas para links (vista previa al compartir).
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/tarjetas.test.sql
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
  ('00000000-0000-0000-0000-00000000d001', 'empleada.tarjetas@x.com', '{"full_name": "Empleada"}'),
  ('00000000-0000-0000-0000-00000000d002', 'pendiente.tarjetas@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000d001';

select pg_temp.como('00000000-0000-0000-0000-00000000d001');
create temp table p on commit drop as
select x.clave, (guardar_producto(jsonb_build_object(
          'nombre', x.nombre, 'categoria_id', (select id from categorias where slug = 'jugueteria'),
          'estado', x.estado, 'imagenes', x.imagenes)) ->> 'id')::uuid as id
  from (values
    ('con_foto', 'TARJETA PRUEBA CON FOTO', 'publicado', '[{"ruta_thumb": "2026-12/tp1-t.webp", "ruta_full": "2026-12/tp1-f.webp"}]'::jsonb),
    ('oculto',   'TARJETA PRUEBA OCULTO',   'borrador',  '[{"ruta_thumb": "2026-12/tp2-t.webp", "ruta_full": "2026-12/tp2-f.webp"}]'::jsonb),
    ('sin_foto', 'TARJETA PRUEBA SIN FOTO', 'publicado', '[]'::jsonb),
    ('archivado','TARJETA PRUEBA ARCHIVADO','archivado', '[{"ruta_thumb": "2026-12/tp3-t.webp", "ruta_full": "2026-12/tp3-f.webp"}]'::jsonb)
  ) as x(clave, nombre, estado, imagenes);
grant select on p to anon, authenticated;
create function pg_temp.id(c text) returns uuid language sql as $$ select id from p where clave = c $$;
grant execute on function pg_temp.id(text) to anon, authenticated;
create function pg_temp.pend() returns jsonb language sql as $$
  select tarjetas_pendientes((select array_agg(id) from p), 50) $$;
grant execute on function pg_temp.pend() to authenticated;

select pg_temp.ok((pg_temp.pend() ->> 'total')::int = 2, 'pendientes: los que tienen foto y no están archivados');
select pg_temp.ok(pg_temp.pend() -> 'items' -> 0 ->> 'id' = pg_temp.id('con_foto')::text, 'primero los publicados');
select pg_temp.ok(pg_temp.pend() -> 'items' -> 0 ->> 'ruta_full' = '2026-12/tp1-f.webp', 'con la foto principal');
select pg_temp.ok((tarjetas_pendientes(array[pg_temp.id('oculto')]) ->> 'total')::int = 1, 'se puede pedir uno solo');

-- guardar
select pg_temp.ok(cardinality(guardar_tarjetas(jsonb_build_array(
  jsonb_build_object('id', pg_temp.id('con_foto'), 'ruta', 'tarjetas/' || pg_temp.id('con_foto') || '-aaaaaaaa.jpg', 'firma', firma_tarjeta('2026-12/tp1-f.webp'))))) = 0,
  'la primera tarjeta no reemplaza nada');
select pg_temp.ok((pg_temp.pend() ->> 'total')::int = 1, 'ya no está pendiente');
select pg_temp.falla($$select guardar_tarjetas(jsonb_build_array(jsonb_build_object('id', pg_temp.id('oculto'), 'ruta', '../otra.jpg', 'firma', 'x')))$$, '23514', 'ruta inválida');

-- cambia la foto principal: queda pendiente y al rehacerla devuelve la vieja para borrar
select guardar_producto(jsonb_build_object('id', pg_temp.id('con_foto'), 'nombre', 'TARJETA PRUEBA CON FOTO',
  'categoria_id', (select id from categorias where slug = 'jugueteria'), 'estado', 'publicado',
  'imagenes', '[{"ruta_thumb": "2026-12/tp9-t.webp", "ruta_full": "2026-12/tp9-f.webp"}]'::jsonb));
select pg_temp.ok((pg_temp.pend() ->> 'total')::int = 2, 'foto nueva: la tarjeta queda vieja');
select pg_temp.ok(guardar_tarjetas(jsonb_build_array(
  jsonb_build_object('id', pg_temp.id('con_foto'), 'ruta', 'tarjetas/' || pg_temp.id('con_foto') || '-bbbbbbbb.jpg', 'firma', firma_tarjeta('2026-12/tp9-f.webp'))))
  = array['tarjetas/' || pg_temp.id('con_foto') || '-aaaaaaaa.jpg'], 'devuelve la tarjeta vieja para borrarla');

-- la ficha pública la muestra
reset role;
select pg_temp.como(null);
select pg_temp.ok((select tarjeta from v_producto where id = pg_temp.id('con_foto')) = 'tarjetas/' || pg_temp.id('con_foto') || '-bbbbbbbb.jpg', 'la ficha pública trae la tarjeta');
select pg_temp.ok((select tarjeta is null from v_producto where id = pg_temp.id('sin_foto')), 'sin tarjeta: null');
select pg_temp.falla($$select count(*) from tarjetas$$, '42501', 'anónimo no lee la tabla');
select pg_temp.falla($$select tarjetas_pendientes()$$, '42501', 'anónimo no ve pendientes');

-- permisos
reset role;
select pg_temp.como('00000000-0000-0000-0000-00000000d002');
select pg_temp.falla($$select tarjetas_pendientes()$$, '42501', 'pendiente no ve pendientes');
select pg_temp.falla($$select guardar_tarjetas('[]')$$, '42501', 'pendiente no guarda');
select pg_temp.ok((select count(*) from tarjetas) = 0, 'pendiente no ve las tarjetas');

-- borrar el artículo borra su tarjeta
reset role;
delete from productos where id = pg_temp.id('con_foto');
select pg_temp.ok(not exists (select 1 from tarjetas where producto_id = pg_temp.id('con_foto')), 'al borrar el artículo se va su tarjeta');

rollback;

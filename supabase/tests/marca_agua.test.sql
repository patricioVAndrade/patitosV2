-- =====================================================================
-- Pruebas de la marca de agua: fotos sin marca, marcar_foto() y el bucket privado.
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/marca_agua.test.sql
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
  ('00000000-0000-0000-0000-00000000e001', 'empleada.marca@x.com', '{"full_name": "Empleada"}'),
  ('00000000-0000-0000-0000-00000000e002', 'pendiente.marca@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000e001';

-- el bucket de originales es privado
select pg_temp.ok((select not public from storage.buckets where id = 'originales'), 'el bucket de originales es privado');
select pg_temp.ok((select public from storage.buckets where id = 'productos'), 'el de productos sigue público');

select pg_temp.como('00000000-0000-0000-0000-00000000e001');
delete from imagenes; -- solo dentro de esta prueba (se deshace al final)
select guardar_producto(jsonb_build_object('nombre', 'MARCA PRUEBA UNO', 'categoria_id', (select id from categorias where slug = 'jugueteria'),
  'imagenes', '[{"ruta_thumb": "2026-12/ma1-t.webp", "ruta_full": "2026-12/ma1-f.webp"}, {"ruta_thumb": "2026-12/ma2-t.webp", "ruta_full": "2026-12/ma2-f-m.webp"}]'::jsonb));
-- la misma foto en otro artículo
select guardar_producto(jsonb_build_object('nombre', 'MARCA PRUEBA DOS', 'categoria_id', (select id from categorias where slug = 'jugueteria'),
  'imagenes', '[{"ruta_thumb": "2026-12/ma1b-t.webp", "ruta_full": "2026-12/ma1-f.webp"}, {"ruta_thumb": "2026-12/ma3-t.jpg", "ruta_full": "2026-12/ma3-f.jpg"}]'::jsonb));

select pg_temp.ok((fotos_sin_marca() ->> 'total')::int = 2, 'faltan 2 fotos (la repetida cuenta una vez; la -m ya tiene)');
select pg_temp.ok(fotos_sin_marca() -> 'rutas' = '["2026-12/ma1-f.webp", "2026-12/ma3-f.jpg"]'::jsonb, 'cuáles faltan');
select pg_temp.ok(jsonb_array_length(fotos_sin_marca(1) -> 'rutas') = 1, 'de a tandas');

select pg_temp.ok(marcar_foto('2026-12/ma1-f.webp') = 2, 'cambia la foto en los dos artículos');
select pg_temp.ok((select count(*) from imagenes where ruta_full = '2026-12/ma1-f-m.webp') = 2, 'quedan con la ruta con marca');
select pg_temp.ok(marcar_foto('2026-12/ma3-f.jpg') = 1, 'también las JPG');
select pg_temp.ok((select ruta_full from imagenes where ruta_thumb = '2026-12/ma3-t.jpg') = '2026-12/ma3-f-m.jpg', 'x.jpg → x-m.jpg');
select pg_temp.ok((fotos_sin_marca() ->> 'total')::int = 0, 'no falta ninguna');
select pg_temp.ok(marcar_foto('2026-12/no-existe-f.webp') = 0, 'una que no está no cambia nada');

select pg_temp.falla($$select marcar_foto('2026-12/ma1-f-m.webp')$$, '22023', 'no marca dos veces');
select pg_temp.falla($$select marcar_foto('../otra/cosa.webp')$$, '22023', 'rutas raras no');
select pg_temp.falla($$select marcar_foto('2026-12/archivo.png')$$, '22023', 'solo webp o jpg');

-- ---------------------------------------------------------- permisos
reset role;
select pg_temp.como('00000000-0000-0000-0000-00000000e002');
select pg_temp.falla($$select fotos_sin_marca()$$, '42501', 'pendiente no ve las fotos');
select pg_temp.falla($$select marcar_foto('2026-12/x-f.webp')$$, '42501', 'pendiente no marca');
reset role;
select pg_temp.como(null);
select pg_temp.falla($$select fotos_sin_marca()$$, '42501', 'anónimo no ve las fotos');
select pg_temp.falla($$select marcar_foto('2026-12/x-f.webp')$$, '42501', 'anónimo no marca');
reset role;

rollback;

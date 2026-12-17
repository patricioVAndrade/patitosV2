-- =====================================================================
-- Pruebas del aviso de fotos nuevas en la web del proveedor.
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/fotos_proveedor.test.sql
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
  ('00000000-0000-0000-0000-00000000f601', 'empleada.fotos@x.com', '{"full_name": "Empleada"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000f601';

select pg_temp.como('00000000-0000-0000-0000-00000000f601');
create temp table a (n text, id uuid);
grant all on a to authenticated;
insert into a select 'uno', (guardar_producto(jsonb_build_object('nombre', 'ARTICULO SIN FOTO UNO', 'categoria_id', (select id from categorias where slug = 'jugueteria'))) ->> 'id')::uuid;
insert into a select 'dos', (guardar_producto(jsonb_build_object('nombre', 'ARTICULO SIN FOTO DOS', 'categoria_id', (select id from categorias where slug = 'jugueteria'))) ->> 'id')::uuid;
reset role;
insert into codigos (codigo, producto_id, tipo) values ('ZZF900001', (select id from a where n = 'uno'), 'proveedor'), ('ZZF900002', (select id from a where n = 'dos'), 'proveedor');
select pg_temp.como('00000000-0000-0000-0000-00000000f601');

select pg_temp.ok((select count(*) from jsonb_array_elements(sin_foto_para_revisar()) e where e ->> 'id' in (select id::text from a)) = 2, 'los sin foto con código se ofrecen para revisar');
select pg_temp.ok(guardar_revision_fotos(array(select id from a), jsonb_build_array(
  jsonb_build_object('producto_id', (select id from a where n = 'uno'), 'codigo', 'ZZF900001', 'fotos', jsonb_build_array('https://imgcoronel.dyndns.org:70/x/ZZF-900001.JPG', 'https://otro.sitio/malo.jpg')),
  jsonb_build_object('producto_id', (select id from a where n = 'dos'), 'codigo', 'ZZF900002', 'fotos', jsonb_build_array('https://otro.sitio/solo-malo.jpg')))) = 1, 'cuenta los nuevos (el que no trajo ninguna foto válida, no)');
select pg_temp.ok((select e -> 'fotos' from jsonb_array_elements(fotos_disponibles() -> 'articulos') e where e ->> 'codigo' = 'ZZF900001') = '["https://imgcoronel.dyndns.org:70/x/ZZF-900001.JPG"]', 'sólo guarda fotos del servidor de Coronel');
select pg_temp.ok(not exists (select 1 from jsonb_array_elements(fotos_disponibles() -> 'articulos') e where e ->> 'codigo' = 'ZZF900002'), 'sin ninguna foto válida no se avisa');
select pg_temp.ok(fotos_disponibles() ->> 'revisado' is not null, 'anota cuándo se revisó');
select pg_temp.ok(guardar_revision_fotos(array(select id from a where n = 'uno'), jsonb_build_array(
  jsonb_build_object('producto_id', (select id from a where n = 'uno'), 'codigo', 'ZZF900001', 'fotos', jsonb_build_array('https://imgcoronel.dyndns.org:70/x/ZZF-900001.JPG')))) = 0, 'el que ya estaba no es nuevo');

-- cuando el artículo tiene foto deja de aparecer
reset role;
insert into imagenes (producto_id, ruta_thumb, ruta_full) values ((select id from a where n = 'uno'), 'p/uno-t.webp', 'p/uno-f.webp');
select pg_temp.como('00000000-0000-0000-0000-00000000f601');
select pg_temp.ok(not exists (select 1 from jsonb_array_elements(fotos_disponibles() -> 'articulos') e where e ->> 'codigo' = 'ZZF900001'), 'con foto ya no se avisa');
reset role;
delete from imagenes where producto_id = (select id from a where n = 'uno');
select pg_temp.como('00000000-0000-0000-0000-00000000f601');

-- «No la quiero»
select descartar_foto_proveedor((select id from a where n = 'uno'));
select pg_temp.ok(not exists (select 1 from jsonb_array_elements(fotos_disponibles() -> 'articulos') e where e ->> 'codigo' = 'ZZF900001'), 'descartado no se avisa');
select guardar_revision_fotos(array(select id from a where n = 'uno'), jsonb_build_array(
  jsonb_build_object('producto_id', (select id from a where n = 'uno'), 'codigo', 'ZZF900001', 'fotos', jsonb_build_array('https://imgcoronel.dyndns.org:70/x/otra.JPG'))));
select pg_temp.ok(not exists (select 1 from jsonb_array_elements(fotos_disponibles() -> 'articulos') e where e ->> 'codigo' = 'ZZF900001'), 'y sigue descartado en la próxima revisión');

-- revisado y ya sin foto allá: se borra
select guardar_revision_fotos(array(select id from a where n = 'uno'), '[]');
select pg_temp.ok(not exists (select 1 from fotos_proveedor where producto_id = (select id from a where n = 'uno')), 'si allá ya no está, se borra');

reset role;
select pg_temp.como(null);
select pg_temp.falla($$select sin_foto_para_revisar()$$, '42501', 'anónimo no revisa');
select pg_temp.falla($$select fotos_disponibles()$$, '42501', 'anónimo no ve los avisos');
select pg_temp.falla($$select guardar_revision_fotos('{}', '[]')$$, '42501', 'anónimo no guarda');

reset role;
rollback;

-- =====================================================================
-- Pruebas de los filtros de la lista y el Inicio repetidas.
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
  ('00000000-0000-0000-0000-00000000f201', 'empleada.marcas@x.com', '{"full_name": "Empleada"}'),
  ('00000000-0000-0000-0000-00000000f002', 'pendiente.marcas@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000f201';

select pg_temp.como('00000000-0000-0000-0000-00000000f201');
create temp table a (n text, id uuid);
grant all on a to authenticated;
insert into a select 'sin', (guardar_producto(jsonb_build_object('nombre', 'FILTRO SIN NADA', 'categoria_id', (select id from categorias where slug = 'jugueteria'))) ->> 'id')::uuid;
insert into a select 'ean', (guardar_producto(jsonb_build_object('nombre', 'FILTRO CON EAN', 'categoria_id', (select id from categorias where slug = 'jugueteria'))) ->> 'id')::uuid;
insert into a select 'viejo', (guardar_producto(jsonb_build_object('nombre', 'FILTRO EAN VIEJO', 'categoria_id', (select id from categorias where slug = 'jugueteria'))) ->> 'id')::uuid;

insert into codigos (codigo, producto_id, tipo) values
  ('COLO281997', (select id from a where n = 'sin'), 'proveedor'),
  ('7791234567898', (select id from a where n = 'ean'), 'barras'),
  ('7790000012345', (select id from a where n = 'viejo'), 'legado');

select pg_temp.ok((select sin_barras(p) from productos p where id = (select id from a where n = 'sin')), 'con sólo el código del proveedor: sin código de barras');
select pg_temp.ok(not (select sin_barras(p) from productos p where id = (select id from a where n = 'ean')), 'con EAN: tiene código de barras');
select pg_temp.ok(not (select sin_barras(p) from productos p where id = (select id from a where n = 'viejo')), 'EAN del sistema anterior también cuenta');
select pg_temp.ok((select sin_foto(p) from productos p where id = (select id from a where n = 'sin')), 'sin fotos: sin_foto');

-- buscar por código: con un espacio en cada punta, en minúscula, y vacío si no tiene ninguno
select pg_temp.ok((select codigos_texto(p) from productos p where id = (select id from a where n = 'sin')) = ' colo281997 ', 'los códigos del artículo, para buscar');
select pg_temp.ok(exists (select 1 from productos p where codigos_texto(p) ilike '%281997%' and id = (select id from a where n = 'sin')), 'se encuentra por un pedazo del código');

-- el Inicio cuenta los ocultos sin foto, igual que la lista
update productos set estado = 'borrador' where id = (select id from a where n = 'sin');
select pg_temp.ok((resumen_panel() ->> 'sin_foto')::int = (select count(*) from productos p where estado <> 'archivado' and sin_foto(p)), 'el contador de Inicio coincide con el filtro de la lista');
select pg_temp.ok((resumen_panel() ->> 'sin_foto')::int >= 3, 'cuenta también los ocultos');
update productos set estado = 'archivado' where id = (select id from a where n = 'sin');
select pg_temp.ok((resumen_panel() ->> 'sin_foto')::int = (select count(*) from productos p where estado <> 'archivado' and sin_foto(p)), 'los archivados no cuentan');

reset role;
select pg_temp.como(null);
select pg_temp.falla($$select count(*) from productos p where sin_barras(p)$$, '42501', 'anónimo no usa el filtro');
select pg_temp.falla($$select count(*) from productos p where codigos_texto(p) ilike '%281997%'$$, '42501', 'anónimo no ve los códigos');

reset role;
rollback;

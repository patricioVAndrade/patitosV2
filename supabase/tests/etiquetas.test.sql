-- =====================================================================
-- Pruebas de las etiquetas con código y los modelos de las facturas repetidas.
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
  ('00000000-0000-0000-0000-00000000f301', 'empleada.marcas@x.com', '{"full_name": "Empleada"}'),
  ('00000000-0000-0000-0000-00000000f002', 'pendiente.marcas@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000f301';

select pg_temp.como('00000000-0000-0000-0000-00000000f301');
create temp table a (n text, id uuid);
grant all on a to authenticated;
insert into a select 'sin', (guardar_producto(jsonb_build_object('nombre', 'ETIQUETA SIN CODIGO', 'categoria_id', (select id from categorias where slug = 'jugueteria'))) ->> 'id')::uuid;
insert into a select 'ean', (guardar_producto(jsonb_build_object('nombre', 'ETIQUETA CON EAN', 'categoria_id', (select id from categorias where slug = 'jugueteria'))) ->> 'id')::uuid;
insert into a select 'upc', (guardar_producto(jsonb_build_object('nombre', 'ETIQUETA CON UPC', 'categoria_id', (select id from categorias where slug = 'jugueteria'))) ->> 'id')::uuid;
insert into codigos (codigo, producto_id, tipo) values
  ('COLO900001', (select id from a where n = 'sin'), 'proveedor'),
  ('7798435050662', (select id from a where n = 'ean'), 'barras'),
  ('036000291452', (select id from a where n = 'upc'), 'legado');

select pg_temp.ok(ean13_digito('200000000123') = 4 and ean13_valido('7798435050662') and not ean13_valido('7798435050663'), 'dígito verificador');

create temp table r as select codigos_etiqueta(array(select id from a order by n)) as j;
grant all on r to authenticated;
select pg_temp.ok(jsonb_array_length((select j from r)) = 3, 'un código por artículo');
select pg_temp.ok((select x ->> 'codigo' from r, jsonb_array_elements(j) x where (x ->> 'producto_id')::uuid = (select id from a where n = 'ean')) = '7798435050662', 'si tiene EAN, se usa ese');
select pg_temp.ok((select x ->> 'codigo' from r, jsonb_array_elements(j) x where (x ->> 'producto_id')::uuid = (select id from a where n = 'upc')) = '0036000291452', 'un UPC se imprime como EAN-13 con un 0 adelante');
select pg_temp.ok((select (x ->> 'nuevo')::boolean and x ->> 'codigo' = '20' || lpad(regexp_replace(p.sku, '\D', '', 'g'), 10, '0') || ean13_digito('20' || lpad(regexp_replace(p.sku, '\D', '', 'g'), 10, '0'))
                     from r, jsonb_array_elements(j) x join productos p on p.id = (x ->> 'producto_id')::uuid
                    where p.id = (select id from a where n = 'sin')), 'el que no tiene: 20 + número del PB + verificador');
select pg_temp.ok(exists (select 1 from codigos where producto_id = (select id from a where n = 'sin') and tipo = 'barras' and codigo like '20%'), 'el código nuevo queda guardado en el artículo');
select pg_temp.ok(not (select sin_barras(p) from productos p where id = (select id from a where n = 'sin')), 'y ya no figura como «sin código de barras»');
select pg_temp.ok(not (codigos_etiqueta(array[(select id from a where n = 'sin')]) -> 0 ->> 'nuevo')::boolean, 'la segunda vez usa el mismo, no crea otro');
select pg_temp.ok((select count(*) from codigos where producto_id = (select id from a where n = 'sin')) = 2, 'no se duplican códigos');
select pg_temp.ok(ean13_valido((select codigo from codigos where producto_id = (select id from a where n = 'sin') and codigo like '20%')), 'el interno es un EAN-13 válido');

-- modelos de la factura
select pg_temp.ok(agregar_variantes(jsonb_build_array(jsonb_build_object('producto_id', (select id from a where n = 'sin'), 'modelos', jsonb_build_array('RAPUNZEL', 'CENICIENTA')))) = 1, 'anota los modelos');
select pg_temp.ok((select variantes from productos where id = (select id from a where n = 'sin')) = 'Rapunzel, Cenicienta', 'con mayúscula inicial');
select agregar_variantes(jsonb_build_array(jsonb_build_object('producto_id', (select id from a where n = 'sin'), 'modelos', jsonb_build_array('cenicienta', 'BELLA'))));
select pg_temp.ok((select variantes from productos where id = (select id from a where n = 'sin')) = 'Rapunzel, Cenicienta, Bella', 'suma los nuevos sin repetir');
select pg_temp.ok(agregar_variantes(jsonb_build_array(jsonb_build_object('producto_id', (select id from a where n = 'sin'), 'modelos', jsonb_build_array('Bella')))) = 0, 'si no hay nada nuevo, no toca el artículo');

reset role;
select pg_temp.como(null);
select pg_temp.falla($$select codigos_etiqueta(array[gen_random_uuid()])$$, '42501', 'anónimo no crea códigos');
select pg_temp.falla($$select agregar_variantes('[]')$$, '42501', 'anónimo no anota modelos');

reset role;
rollback;

-- =====================================================================
-- Pruebas de Controlar boleta (lo que llega contra lo que dice la factura).
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/control_boleta.test.sql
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
  ('00000000-0000-0000-0000-00000000e001', 'empleada.control@x.com', '{"full_name": "Empleada Control"}'),
  ('00000000-0000-0000-0000-00000000e002', 'pendiente.control@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000e001';

select pg_temp.como('00000000-0000-0000-0000-00000000e001');

-- dos facturas de DyG del mismo envío y una de Coronel (datos inventados)
create temp table t on commit drop as
select (cargar_factura(jsonb_build_object('proveedor_id', (select id from proveedores where nombre = 'DyG'), 'numero', 'CB-1', 'renglones', 3, 'total', 1000,
         'crear', jsonb_build_array(
           jsonb_build_object('codigo', '91001', 'nombre', 'CONTROL ROBOT', 'categoria_id', (select min(id) from categorias), 'costo', '100', 'precio', '200', 'barras', '7791000000017'),
           jsonb_build_object('codigo', '91002', 'nombre', 'CONTROL SIN BARRAS', 'categoria_id', (select min(id) from categorias), 'costo', '50', 'precio', '90'))))) as f1,
       (cargar_factura(jsonb_build_object('proveedor_id', (select id from proveedores where nombre = 'DyG'), 'numero', 'CB-2', 'renglones', 1))) as f2,
       (cargar_factura(jsonb_build_object('proveedor_id', (select id from proveedores where nombre = 'Coronel'), 'numero', 'CB-3', 'renglones', 1))) as f3,
       null::bigint as c;
select pg_temp.ok((select (f1 ->> 'factura_id')::bigint > 0 from t), 'cargar_factura devuelve el id de la factura');
create temp view ids as select (f1 ->> 'factura_id')::bigint as fa, (f2 ->> 'factura_id')::bigint as fb, (f3 ->> 'factura_id')::bigint as fc,
  (f1 #>> '{creados,0,id}')::uuid as robot, (f1 #>> '{creados,1,id}')::uuid as sinb, c from t;

select pg_temp.falla($$select abrir_control(array[(select fa from ids)])$$, '22023', 'sin renglones no se puede controlar');
select pg_temp.ok(guardar_renglones_factura((select fa from ids), jsonb_build_array(
  jsonb_build_object('producto_id', (select robot from ids), 'codigo', '91001', 'descripcion', 'Robot', 'cantidad', 3, 'costo', 100),
  jsonb_build_object('producto_id', (select sinb from ids), 'codigo', '91002', 'descripcion', 'Sin barras', 'cantidad', 2, 'costo', 50),
  jsonb_build_object('codigo', '91099', 'descripcion', 'Renglón sin artículo', 'cantidad', 4, 'costo', 10))) = 3, 'guarda los renglones');
select guardar_renglones_factura((select fb from ids), jsonb_build_array(jsonb_build_object('producto_id', (select robot from ids), 'codigo', '91001', 'descripcion', 'Robot', 'cantidad', 1, 'costo', 100)));
select guardar_renglones_factura((select fc from ids), jsonb_build_array(jsonb_build_object('codigo', 'ABC1', 'descripcion', 'De Coronel', 'cantidad', 1)));
select pg_temp.falla($$select guardar_renglones_factura((select fa from ids), '[{"descripcion": "x", "cantidad": 1}]')$$, '22023', 'no se guardan dos veces');
select pg_temp.falla($$select abrir_control(array[(select fa from ids), (select fc from ids)])$$, '22023', 'no mezcla proveedores');
select pg_temp.ok((select jsonb_array_length(controles_lista() -> 'sin_controlar') >= 3), 'las facturas aparecen para controlar');

update t set c = abrir_control(array[(select fa from ids), (select fb from ids)]);
select pg_temp.falla($$select abrir_control(array[(select fa from ids)])$$, '22023', 'una factura no se controla dos veces');
create function pg_temp.item(p_clave text) returns jsonb language sql as $$
  select x from jsonb_array_elements(control_ver((select c from ids)) -> 'items') x where x ->> 'clave' = p_clave $$;
grant execute on function pg_temp.item(text) to authenticated;

select pg_temp.ok((select pg_temp.item((select robot from ids)::text) @> '{"pedida": 4, "llego": 0, "con_barras": true}'), 'el mismo artículo en dos facturas se suma');
select pg_temp.ok(control_leer((select c from ids), '7791000000017') @> '{"resultado": "falta", "llego": 1, "pedida": 4}', 'escaneo: 1 de 4');
select control_leer((select c from ids), '91001', 2);
select pg_temp.ok(control_leer((select c from ids), '7791000000017') @> '{"resultado": "completo", "llego": 4}', '4 de 4: completo');
select pg_temp.ok(control_leer((select c from ids), '7791000000017') @> '{"resultado": "de_mas", "llego": 5}', 'si se pasa, avisa que hay de más');
select control_deshacer((select c from ids));
select pg_temp.ok((select (pg_temp.item((select robot from ids)::text) ->> 'llego')::int = 4), 'deshacer anula la última');
select pg_temp.ok((select count(*) = 1 from control_lecturas where control_id = (select c from ids) and anulada_por = '00000000-0000-0000-0000-00000000e001'), 'y queda anotado quién la anuló');

-- código que no es de nadie
select pg_temp.ok(control_leer((select c from ids), '7792222222226') @> '{"resultado": "desconocido"}', 'código desconocido: no anota nada');
select pg_temp.ok(control_asignar((select c from ids), '7792222222226', (select sinb from ids)::text) @> '{"llego": 1, "pedida": 2}', 'se le asigna al artículo y cuenta 1');
select pg_temp.ok((select producto_id = (select sinb from ids) from codigos where codigo = '7792222222226'), 'el código quedó guardado en el artículo');
select pg_temp.falla($$select control_asignar((select c from ids), '7791000000017', (select sinb from ids)::text)$$, '23505', 'no roba el código de otro');

-- renglón sin artículo: se cuenta igual y recuerda el código dentro del control
create temp table r on commit drop as select 'r' || id as clave from factura_renglones where codigo = '91099';
select pg_temp.ok(control_leer((select c from ids), '91099') @> '{"llego": 1, "pedida": 4}', 'por el código de la factura');
select control_asignar((select c from ids), '7793333333330', (select clave from r));
select pg_temp.ok(control_leer((select c from ids), '7793333333330') @> '{"llego": 3, "pedida": 4}', 'el código que se le dijo sirve para los siguientes');

-- rotos y cosas que no figuran
select control_sumar((select c from ids), (select sinb from ids)::text, 1, true, 'rueda suelta');
select pg_temp.ok((select pg_temp.item((select sinb from ids)::text) @> '{"llego": 2, "fallados": 1, "falla": "rueda suelta"}'), 'un roto cuenta como llegado y queda aparte');
select pg_temp.falla($$select control_sumar((select c from ids), (select clave from r), 0)$$, '22023', 'cantidad inválida');
-- la falla se ve después de escanearlo: marca una de las que ya estaban, sin sumar otra
select pg_temp.ok(control_sumar((select c from ids), (select clave from r), 1, true, 'tapa rota', null, true) @> '{"llego": 3, "pedida": 4}', 'la falla vista después no suma otra unidad');
select pg_temp.ok((select pg_temp.item((select clave from r)) @> '{"llego": 3, "fallados": 1, "falla": "tapa rota"}'), 'y queda marcada');
select pg_temp.falla($$select control_sumar((select c from ids), (select clave from r), 3, true, 'x', null, true)$$, '22023', 'no se pueden marcar más de las sanas contadas');
select control_deshacer((select c from ids), (select max(id) from control_lecturas where ya_contada));
insert into productos (nombre, categoria_id) values ('CONTROL NO FIGURA', (select min(id) from categorias));
select pg_temp.ok(control_leer((select c from ids), (select sku from productos where nombre = 'CONTROL NO FIGURA')) @> '{"resultado": "no_figura"}', 'lo que no está en la factura avisa');
select pg_temp.ok((select jsonb_array_length(control_ver((select c from ids)) -> 'de_mas') = 1), 'y sale aparte');
select pg_temp.ok((select x @> '{"pedidas": 10, "llegaron": 10, "faltan": 1, "de_mas": 1, "fallados": 1}' from jsonb_array_elements(controles_lista() -> 'controles') x where (x ->> 'id')::bigint = (select c from ids)), 'los totales de la lista: falta 1 aunque el total dé igual');

-- datos y cierre
select control_datos((select c from ids), '{"bultos_dice": 3, "bultos": 2, "nota": "caja mojada", "fotos": ["2026-12/00000000-0000-0000-0000-000000000001.jpg"]}');
select pg_temp.falla($$select control_datos((select c from ids), '{"fotos": ["../x.jpg"]}')$$, '22023', 'no acepta cualquier ruta');
select pg_temp.falla($$select cambiar_control((select c from ids), 'descartar')$$, 'P0002', 'con algo contado no se descarta');
select cambiar_control((select c from ids), 'terminar');
select pg_temp.falla($$select control_leer((select c from ids), '91001')$$, 'P0002', 'terminado no se sigue contando');
select cambiar_control((select c from ids), 'reabrir');
select control_leer((select c from ids), '91099');
select pg_temp.falla($$select control_anotar(1, null, null, 'x', 1, false, null)$$, '42501', 'la función interna no se puede llamar suelta');
select pg_temp.falla($$insert into control_lecturas (control_id, codigo, cantidad) values ((select c from ids), 'x', 1)$$, '42501', 'ni escribir la tabla directo');

-- unir repetidos
select unir_productos((select id from productos where nombre = 'CONTROL NO FIGURA'), (select sinb from ids));
select pg_temp.ok((select pg_temp.item((select id from productos where nombre = 'CONTROL NO FIGURA')::text) @> '{"pedida": 2, "llego": 3}'), 'al unir dos artículos, el control sigue bien');

-- permisos
select pg_temp.como('00000000-0000-0000-0000-00000000e002');
select pg_temp.ok((select count(*) from factura_renglones) = 0 and (select count(*) from controles) = 0, 'un usuario pendiente no ve nada');
select pg_temp.falla($$select controles_lista()$$, '42501', 'ni la lista');
select pg_temp.falla($$select control_ver(1)$$, '42501', 'ni un control');
select pg_temp.falla($$select control_leer(1, '91001')$$, '42501', 'ni cuenta');
select pg_temp.como(null);
select pg_temp.falla($$select * from factura_renglones$$, '42501', 'el público no lee los renglones (tienen costos)');
select pg_temp.falla($$select control_ver(1)$$, '42501', 'ni llama a la función');

rollback;

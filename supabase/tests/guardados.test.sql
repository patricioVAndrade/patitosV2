-- =====================================================================
-- Pruebas de Guardados (artículos apartados para un cliente).
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/guardados.test.sql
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
  ('00000000-0000-0000-0000-00000000d001', 'empleada.guardados@x.com', '{"full_name": "Empleada Guardados"}'),
  ('00000000-0000-0000-0000-00000000d002', 'pendiente.guardados@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000d001';

select pg_temp.como('00000000-0000-0000-0000-00000000d001');
create temp table t on commit drop as
select (guardar_producto(jsonb_build_object(
          'nombre', 'GUARDADO PRUEBA MUÑECA', 'categoria_id', (select id from categorias where slug = 'jugueteria'),
          'precio', 9000, 'costo', 4000, 'estado', 'publicado')) ->> 'id')::uuid as prod, null::bigint as g;
grant select, update on t to anon, authenticated;

-- ---------------------------------------------------------- guardar
update t set g = guardar_guardado(jsonb_build_object('nombre', '  Ana   Prueba ', 'telefono', '3582 400000', 'hasta', current_date + 3,
  'items', jsonb_build_array(jsonb_build_object('producto_id', prod, 'nombre', 'GUARDADO PRUEBA MUÑECA', 'precio', 9000, 'cantidad', 2),
                             jsonb_build_object('producto_id', null, 'nombre', 'Moño', 'precio', null, 'cantidad', 1)))) where true;
select pg_temp.ok((select nombre = 'ANA PRUEBA' and not pagado and estado = 'guardado' from guardados where id = (select g from t)), 'se guarda, con el nombre prolijo, en mayúscula, y sin pagar');
select pg_temp.ok((select count(*) from guardado_items where guardado_id = (select g from t)) = 2, 'con sus artículos, también los que no tienen código ni precio');
select pg_temp.ok((select nombre = 'MOÑO' from guardado_items where guardado_id = (select g from t) and producto_id is null), 'lo que no tiene código también queda en mayúscula, con la ñ');
select pg_temp.ok(guardados_de_producto((select prod from t)) = 2, 'avisa cuántas unidades hay guardadas de un artículo');
select pg_temp.ok((select x -> 'items' -> 0 ->> 'precio_hoy' = '9000.00' and x ->> 'quien' = 'Empleada Guardados' from jsonb_array_elements(guardados_lista()) x where (x ->> 'id')::bigint = (select g from t)), 'la lista trae el precio de hoy y quién lo guardó');
select pg_temp.ok(guardados_lista()::text not like '%costo%' and guardados_lista()::text not like '%4000.00%', 'el costo no aparece nunca');
select pg_temp.falla($$select guardar_guardado('{"nombre": "Ana Prueba", "items": []}')$$, '22023', 'sin artículos no se guarda');
select pg_temp.falla($$select guardar_guardado('{"nombre": " ", "items": [{"nombre": "x", "cantidad": 1}]}')$$, '22023', 'sin nombre no se guarda');
select pg_temp.falla($$select guardar_guardado('{"nombre": "Ana Prueba", "items": [{"nombre": "x", "cantidad": 0}]}')$$, '22023', 'cantidad inválida');
select pg_temp.falla($$insert into guardados (nombre) values ('Directo')$$, '42501', 'no se escribe directo en la tabla');

-- ---------------------------------------------------------- de cuándo es el precio
reset role;
update guardado_items set precio_fecha = now() - interval '60 days' where guardado_id = (select g from t);
update productos set precio = 11000 where id = (select prod from t);
select pg_temp.como('00000000-0000-0000-0000-00000000d001');
select guardar_guardado(jsonb_build_object('id', g, 'nombre', 'Ana Prueba', 'items', jsonb_build_array(
  jsonb_build_object('producto_id', prod, 'nombre', 'GUARDADO PRUEBA MUÑECA', 'precio', 9000, 'cantidad', 3),
  jsonb_build_object('producto_id', null, 'nombre', 'Moño', 'precio', 700, 'cantidad', 1)))) from t;
select pg_temp.ok((select bool_and(case when producto_id is null then precio_fecha > now() - interval '1 day' else precio_fecha < now() - interval '59 days' end)
  from guardado_items where guardado_id = (select g from t)), 'al cambiar otra cosa, el precio conserva su fecha; el precio nuevo lleva la de hoy');
select actualizar_precios_guardado((select g from t));
select pg_temp.ok((select precio = 11000 and precio_fecha > now() - interval '1 day' from guardado_items where guardado_id = (select g from t) and producto_id is not null), 'se pasa al precio de hoy, con la fecha de hoy');
select pg_temp.ok((select precio = 700 from guardado_items where guardado_id = (select g from t) and producto_id is null), 'lo que no tiene código queda igual');
select cambiar_guardado((select g from t), 'pagado');
select pg_temp.falla($$select actualizar_precios_guardado((select g from t))$$, 'P0002', 'si ya se cobró, el precio no se toca');
select cambiar_guardado((select g from t), 'no_pagado');

-- ---------------------------------------------------------- cambiar
select guardar_guardado(jsonb_build_object('id', g, 'nombre', 'Ana Prueba', 'hasta', '', 'items', jsonb_build_array(
  jsonb_build_object('producto_id', prod, 'nombre', 'GUARDADO PRUEBA MUÑECA', 'precio', 9000, 'cantidad', 1)))) from t;
select pg_temp.ok(guardados_de_producto((select prod from t)) = 1 and (select hasta is null from guardados where id = (select g from t)), 'al cambiarlo se reemplazan los artículos y puede quedar sin fecha');
select cambiar_guardado((select g from t), 'pagado');
select pg_temp.ok((select pagado and estado = 'guardado' from guardados where id = (select g from t)), 'pago y todavía para retirar');
select cambiar_guardado((select g from t), 'pagado', true, true);
select pg_temp.ok((select pagado and fiado from guardados where id = (select g from t)), 'cobrado como fiado: no se vuelve a cobrar al retirar, y se sabe que se debe');
select cambiar_guardado((select g from t), 'no_pagado');
select pg_temp.ok((select not pagado and not fiado from guardados where id = (select g from t)), 'y se puede volver atrás');
select cambiar_guardado((select g from t), 'entregado', true);
select pg_temp.ok((select pagado and estado = 'entregado' and cerrado_por = '00000000-0000-0000-0000-00000000d001' from guardados where id = (select g from t)), 'entregado desde Cobrar: queda pago y con quién lo entregó');
select pg_temp.ok(guardados_de_producto((select prod from t)) = 0, 'entregado ya no cuenta como guardado');
select pg_temp.falla($$select cambiar_guardado((select g from t), 'entregado')$$, 'P0002', 'no se entrega dos veces');
select pg_temp.falla($$select guardar_guardado(jsonb_build_object('id', (select g from t), 'nombre', 'Otra', 'items', '[{"nombre": "x", "cantidad": 1}]'::jsonb))$$, 'P0002', 'cerrado no se cambia');
select pg_temp.ok(exists (select 1 from jsonb_array_elements(guardados_lista(true)) x where (x ->> 'id')::bigint = (select g from t)), 'aparece entre los cerrados');
select cambiar_guardado((select g from t), 'reabrir');
select cambiar_guardado((select g from t), 'cancelado');
select pg_temp.ok((select estado = 'cancelado' and pagado from guardados where id = (select g from t)), 'se puede reabrir y cancelar');
select pg_temp.falla($$select cambiar_guardado((select g from t), 'borrar')$$, '22023', 'acción desconocida');

-- ---------------------------------------------------------- fotos
select cambiar_guardado((select g from t), 'reabrir');
create function pg_temp.con_fotos(fotos jsonb) returns bigint language sql as $$
  select guardar_guardado(jsonb_build_object('id', (select g from t), 'nombre', 'Ana Prueba', 'items', '[{"nombre": "x", "cantidad": 1}]'::jsonb) || case when fotos is null then '{}' else jsonb_build_object('fotos', fotos) end) $$;
grant execute on function pg_temp.con_fotos(jsonb) to authenticated;
select pg_temp.con_fotos('["2026-12/00000000-0000-0000-0000-000000000001.jpg"]');
select pg_temp.con_fotos(null);
select pg_temp.ok((select x -> 'fotos' ->> 0 = '2026-12/00000000-0000-0000-0000-000000000001.jpg' from jsonb_array_elements(guardados_lista()) x where (x ->> 'id')::bigint = (select g from t)), 'la foto queda y sale en la lista, aunque después se cambie otra cosa');
select pg_temp.con_fotos('[]');
select pg_temp.ok((select fotos = '{}' from guardados where id = (select g from t)), 'se puede quitar');
select pg_temp.falla($$select pg_temp.con_fotos('["../productos/x.jpg"]')$$, '22023', 'no acepta cualquier ruta');
select pg_temp.ok((select not public from storage.buckets where id = 'guardados'), 'el lugar de las fotos es privado');
insert into storage.objects (bucket_id, name) values ('guardados', 'prueba.jpg');

-- ---------------------------------------------------------- permisos
select pg_temp.como('00000000-0000-0000-0000-00000000d002');
select pg_temp.ok((select count(*) from guardados) = 0, 'un usuario pendiente no ve nada');
select pg_temp.ok((select count(*) from storage.objects where bucket_id = 'guardados') = 0, 'ni las fotos');
select pg_temp.falla($$insert into storage.objects (bucket_id, name) values ('guardados', 'otra.jpg')$$, '42501', 'ni puede subir');
select pg_temp.falla($$select guardados_lista()$$, '42501', 'pendiente: sin lista');
select pg_temp.falla($$select guardar_guardado('{}')$$, '42501', 'pendiente: no guarda');
select pg_temp.falla($$select cambiar_guardado(1, 'entregado')$$, '42501', 'pendiente: no cambia');
select pg_temp.falla($$select actualizar_precios_guardado(1)$$, '42501', 'pendiente: no toca precios');
select pg_temp.como(null);
select pg_temp.falla($$select * from guardados$$, '42501', 'el público no lee la tabla');
select pg_temp.falla($$select guardados_lista()$$, '42501', 'el público no llama a la lista');
select pg_temp.falla($$select guardados_de_producto((select prod from t))$$, '42501', 'ni al aviso por artículo');

rollback;

-- =====================================================================
-- Pruebas de Pedido inteligente (los datos para la cuenta, lo que está en alza y los pedidos).
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/pedido.test.sql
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
  ('00000000-0000-0000-0000-00000000a701', 'empleada.pedido@x.com', '{"full_name": "Empleada Pedido"}'),
  ('00000000-0000-0000-0000-00000000a702', 'pendiente.pedido@x.com', '{"full_name": "Pendiente"}');
update perfiles set estado = 'activo' where id = '00000000-0000-0000-0000-00000000a701';

-- una temporada que se está por vender y la misma, hace un año (con ventas)
create temp table t on commit drop as select (now() at time zone 'America/Argentina/Buenos_Aires')::date as hoy;
insert into temporadas (clave, nombre, desde, hasta, pedir_desde, pedir_hasta)
select 'prueba', 'Prueba de antes', hoy - 360, hoy - 330, hoy - 400, hoy - 370 from t union all
select 'prueba', 'Prueba que viene', hoy + 5, hoy + 35, hoy - 10, hoy + 3 from t;
insert into categorias (nombre, slug) values ('Prueba pedido', 'prueba-pedido');
insert into temporada_reglas (clave, categoria_id) select 'prueba', id from categorias where slug = 'prueba-pedido';
insert into temporada_reglas (clave, palabra) values ('prueba', 'zambomba');
insert into productos (nombre, categoria_id, estado) values
  ('PEDIDO DE LA CATEGORIA', (select id from categorias where slug = 'prueba-pedido'), 'publicado'),
  ('PEDIDO ZAMBOMBA ROJA', 1, 'publicado'),
  ('PEDIDO A MANO', 1, 'publicado'),
  ('PEDIDO QUE NO VA', (select id from categorias where slug = 'prueba-pedido'), 'publicado'),
  ('PEDIDO DE OTRA COSA', 1, 'publicado'),
  ('PEDIDO NO TRAER MAS', (select id from categorias where slug = 'prueba-pedido'), 'publicado');
create temp table a on commit drop as select nombre, id, sku from productos where nombre like 'PEDIDO %';
grant select on t, a to authenticated, anon;
insert into articulo_temporada select id, 'prueba', nombre = 'PEDIDO A MANO' from a where nombre in ('PEDIDO A MANO', 'PEDIDO QUE NO VA');
insert into articulo_compra (producto_id, no_pedir) select id, true from a where nombre = 'PEDIDO NO TRAER MAS';

create function pg_temp.vender(p_nombre text, p_cant int, p_dias int, p_anulada boolean default false) returns void language sql as $$
  with v as (insert into ventas (fecha, forma_pago, subtotal, total, anulada) values (now() - make_interval(days => p_dias), 'Efectivo', 1, 1, p_anulada) returning id)
  insert into venta_items (venta_id, producto_id, nombre, precio, cantidad) select v.id, a.id, a.nombre, 1, p_cant from v, a where a.nombre = p_nombre $$;
select pg_temp.vender('PEDIDO DE LA CATEGORIA', 7, 340);
select pg_temp.vender('PEDIDO DE LA CATEGORIA', 4, 50);
select pg_temp.vender('PEDIDO DE LA CATEGORIA', 3, 5);
select pg_temp.vender('PEDIDO DE LA CATEGORIA', 90, 5, true);
insert into visitas (sesion, ruta) select gen_random_uuid(), '/p/' || sku from a, generate_series(1, 12) where nombre = 'PEDIDO ZAMBOMBA ROJA';
insert into cartitas (deseos) select jsonb_build_array(jsonb_build_object('sku', sku), jsonb_build_object('texto', 'Dinosaurio que ruge')) from a where nombre = 'PEDIDO ZAMBOMBA ROJA';
insert into lista_proveedores (proveedor_id, codigo, nombre, costo) values ((select id from proveedores where nombre = 'Coronel'), 'DINO77', 'DINOSAURIO CON LUZ QUE RUGE', 9000), ((select id from proveedores where nombre = 'Coronel'), 'ZAMB1', 'ZAMBOMBA GIGANTE', 5000);

select pg_temp.como('00000000-0000-0000-0000-00000000a701');
create temp table d on commit drop as select pedido_datos((select id from temporadas where nombre = 'Prueba que viene')) as j;
create function pg_temp.x(p text) returns jsonb language sql as $$ select e from d, jsonb_array_elements(j -> 'articulos') e where e ->> 'nombre' = p $$;
grant execute on function pg_temp.x(text) to authenticated;
select pg_temp.ok((select pg_temp.x('PEDIDO DE LA CATEGORIA') @> '{"entra_por": "categoría", "vend_temporada": 7, "vend_90": 7, "vend_14": 3}'), 'cuenta lo vendido la temporada pasada, en 90 y en 14 días, sin lo anulado');
select pg_temp.ok((select pg_temp.x('PEDIDO ZAMBOMBA ROJA') @> '{"entra_por": "zambomba", "vistas_14": 12, "cartitas": 1}'), 'entra por la palabra, con visitas y cartitas');
select pg_temp.ok((select pg_temp.x('PEDIDO A MANO') @> '{"entra_por": "a mano"}'), 'el que se agregó a mano entra');
select pg_temp.ok(pg_temp.x('PEDIDO QUE NO VA') is null and pg_temp.x('PEDIDO DE OTRA COSA') is null and pg_temp.x('PEDIDO NO TRAER MAS') is null, 'quedan afuera el que no va, el de otra cosa y el que no se trae más');
select pg_temp.ok((select (j #>> '{anterior,desde}')::date = (select hoy - 360 from t) from d), 'compara con la misma temporada anterior');
select pg_temp.ok((select bool_or(e ->> 'nombre' = 'PEDIDO DE LA CATEGORIA') and not bool_or(e ->> 'nombre' = 'PEDIDO A MANO') from jsonb_array_elements(pedido_datos() -> 'articulos') e), 'sin temporada: solo lo que se vendió en 90 días');
select pg_temp.falla($$select pedido_datos(-1)$$, 'P0002', 'temporada que no existe');

-- en alza
insert into tendencias (palabra) values ('zambomba');
select pg_temp.ok((select e @> '{"tenemos": 1}' and e -> 'proveedores' -> 0 @> '{"codigo": "ZAMB1", "proveedor": "Coronel"}' from jsonb_array_elements(en_alza() -> 'tendencias') e where e ->> 'palabra' = 'zambomba'), 'una tendencia dice qué tenemos y quién tiene lo que nos falta');
select pg_temp.ok((select e -> 'proveedores' -> 0 @> '{"codigo": "DINO77"}' from jsonb_array_elements(en_alza() -> 'piden') e where e ->> 'texto' = 'Dinosaurio que ruge'), 'lo que escribieron en las cartitas se busca en los proveedores');
select pg_temp.ok((select bool_or(e ->> 'nombre' = 'PEDIDO ZAMBOMBA ROJA') from jsonb_array_elements(en_alza() -> 'crecen') e), 'lo que se mira mucho más sale en alza');
select pg_temp.ok((select pedido_datos((select id from temporadas where nombre = 'Prueba que viene')) -> 'articulos' @> '[{"nombre": "PEDIDO ZAMBOMBA ROJA", "moda": "zambomba"}]'), 'y el artículo queda marcado de moda');
update tendencias set hasta = (select hoy - 1 from t) where palabra = 'zambomba';
select pg_temp.ok((select not pedido_datos((select id from temporadas where nombre = 'Prueba que viene')) -> 'articulos' @> '[{"moda": "zambomba"}]'), 'cuando la moda vence no cuenta más');

-- armar el pedido
create temp table p on commit drop as select armar_pedido(jsonb_build_object('temporada_id', (select id from temporadas where nombre = 'Prueba que viene'), 'proveedor_id', (select id from proveedores where nombre = 'Coronel'),
  'items', (select jsonb_build_array(jsonb_build_object('producto_id', id, 'sugerido', 9, 'hay', 1, 'cantidad', 6)) from a where nombre = 'PEDIDO DE LA CATEGORIA'),
  'predicciones', (select jsonb_agg(jsonb_build_object('producto_id', id, 'esperado', 8)) from a where nombre in ('PEDIDO DE LA CATEGORIA', 'PEDIDO A MANO')))) as id;
select pg_temp.ok((select pedido_datos((select id from temporadas where nombre = 'Prueba que viene')) -> 'articulos' @> '[{"nombre": "PEDIDO DE LA CATEGORIA", "en_camino": 6}]'), 'lo pedido cuenta como en camino');
select pg_temp.ok((select e -> 'items' -> 0 @> '{"sugerido": 9, "hay": 1, "cantidad": 6}' from jsonb_array_elements(pedidos_lista()) e where (e ->> 'id')::bigint = (select id from p)), 'guarda lo sugerido al lado de lo pedido');
select cambiar_pedido((select id from p), 'recibido');
select pg_temp.ok((select pedido_datos((select id from temporadas where nombre = 'Prueba que viene')) -> 'articulos' @> '[{"nombre": "PEDIDO DE LA CATEGORIA", "en_camino": 0}]'), 'al recibirlo deja de estar en camino');
select pg_temp.falla($$select armar_pedido('{"items": []}')$$, '22023', 'no se arma vacío');
select pg_temp.falla($$insert into pedidos (estado) values ('armado')$$, '42501', 'la tabla no se escribe directo');

-- cuando la temporada termina: cómo anduvo, y corrige la próxima
reset role;
insert into predicciones select (select id from temporadas where nombre = 'Prueba de antes'), id, 10, (select hoy - 360 from t) from a where nombre = 'PEDIDO DE LA CATEGORIA';
select pg_temp.como('00000000-0000-0000-0000-00000000a701');
select pg_temp.ok((select temporada_balance((select id from temporadas where nombre = 'Prueba de antes')) @> '{"articulos": 1, "esperado": 10, "vendido": 7}'), 'balance: esperado 10, vendido 7');
select pg_temp.ok((select pedido_datos((select id from temporadas where nombre = 'Prueba que viene')) -> 'correccion' -> (select id::text from categorias where slug = 'prueba-pedido') @> '{"esperado": 10, "vendido": 7}'), 'y esa diferencia llega a la próxima cuenta');

select pg_temp.como('00000000-0000-0000-0000-00000000a702');
select pg_temp.falla($$select pedido_datos()$$, '42501', 'un usuario pendiente no ve los datos');
select pg_temp.falla($$select en_alza()$$, '42501', 'ni lo que está en alza');
select pg_temp.falla($$select armar_pedido('{}')$$, '42501', 'ni arma pedidos');
select pg_temp.ok((select count(*) = 0 from temporadas) and (select count(*) = 0 from pedido_items), 'ni lee las tablas');
select pg_temp.como(null);
select pg_temp.falla($$select * from pedido_items$$, '42501', 'el público no lee los pedidos (tienen costos)');
select pg_temp.falla($$select pedidos_lista()$$, '42501', 'ni llama a la lista');

rollback;

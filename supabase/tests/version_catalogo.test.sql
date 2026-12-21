-- =====================================================================
-- Pruebas de la versión del catálogo (caché de la tienda en Cloudflare).
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/version_catalogo.test.sql
-- =====================================================================
begin;

create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FALLÓ: %', msg; end if;
  raise notice 'ok - %', msg;
end $$;

create temp table v (n int, valor text);
grant all on v to anon;
set local role anon;
insert into v select 1, public.version_catalogo();
reset role;
select pg_temp.ok((select valor from v where n = 1) ~ '^\d+-\d{8}$', 'la tienda (anon) puede leer la versión');

-- un cambio en un artículo cambia la versión
update public.version_catalogo set cambio = now() - interval '1 hour';
insert into v select 2, public.version_catalogo();
update public.productos set nombre = nombre where id = (select id from public.productos limit 1);
insert into v select 3, public.version_catalogo();
select pg_temp.ok((select valor from v where n = 2) <> (select valor from v where n = 3), 'cambiar un artículo cambia la versión');

-- también las fotos y la configuración de la web
update public.version_catalogo set cambio = now() - interval '1 hour';
insert into v select 4, public.version_catalogo();
update public.config set clave = clave where false;  -- sentencia sin filas: igual avisa (es por sentencia)
insert into v select 5, public.version_catalogo();
select pg_temp.ok((select valor from v where n = 4) <> (select valor from v where n = 5), 'tocar la configuración cambia la versión');

-- lo que no muestra la tienda no la cambia (ventas, visitas, códigos)
update public.version_catalogo set cambio = now() - interval '1 hour';
insert into v select 6, public.version_catalogo();
update public.codigos set codigo = codigo where false;
insert into v select 7, public.version_catalogo();
select pg_temp.ok((select valor from v where n = 6) = (select valor from v where n = 7), 'los códigos no cambian la versión');

-- nadie la puede tocar a mano
set local role anon;
do $$ begin
  begin
    update public.version_catalogo set cambio = now();
    if found then raise exception 'FALLÓ: anon pudo cambiar la versión'; end if;
  exception when insufficient_privilege then null;
  end;
  raise notice 'ok - anon no puede cambiar la versión';
end $$;
reset role;

rollback;

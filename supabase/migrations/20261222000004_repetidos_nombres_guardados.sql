-- Igual que las fotos (20261222000003): los nombres casi iguales se anotan al crear o renombrar un
-- artículo (una búsqueda con el índice de trigramas) y «Verificar repetidos» sólo lee lo anotado.
-- Compararlos todos contra todos al abrir la pantalla se pasaba del tiempo de la base.

set local statement_timeout = 0;

create table public.nombres_iguales (
  a        uuid not null references public.productos(id) on delete cascade,
  b        uuid not null references public.productos(id) on delete cascade,
  puntaje  real not null,
  primary key (a, b),
  check (a < b)
);
create index nombres_iguales_b on public.nombres_iguales (b);
alter table public.nombres_iguales enable row level security;
revoke all on public.nombres_iguales from anon;
grant select on public.nombres_iguales to authenticated;
create policy nombres_iguales_staff on public.nombres_iguales for select to authenticated using (public.es_staff());

-- Al crear o renombrar: los de nombre casi igual (≥ 0,8) y con los mismos números
create or replace function public.anotar_nombres_iguales()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_nc text := public.nombre_comparable(new.nombre);
  v_nums text[] := public.numeros_nombre(new.nombre);
  v_antes text := current_setting('pg_trgm.similarity_threshold', true);
begin
  delete from public.nombres_iguales where a = new.id or b = new.id;
  if char_length(v_nc) >= 6 then
    perform set_config('pg_trgm.similarity_threshold', '0.8', true);
    insert into public.nombres_iguales (a, b, puntaje)
    select least(new.id, p.id), greatest(new.id, p.id), extensions.similarity(public.nombre_comparable(p.nombre), v_nc)
      from public.productos p
     where public.nombre_comparable(p.nombre) operator(extensions.%) v_nc
       and p.id <> new.id
       and public.numeros_nombre(p.nombre) = v_nums
    on conflict do nothing;
    -- se deja el umbral como estaba (otras búsquedas de la misma operación usan el suyo)
    perform set_config('pg_trgm.similarity_threshold', coalesce(nullif(v_antes, ''), '0.3'), true);
  end if;
  return null;
end $$;
revoke all on function public.anotar_nombres_iguales() from public, anon, authenticated;

create trigger nombres_iguales_anotar
  after insert or update of nombre on public.productos
  for each row execute function public.anotar_nombres_iguales();

-- Los que ya están: una sola vez
select set_config('pg_trgm.similarity_threshold', '0.8', true);
with t as (
  select id, public.nombre_comparable(nombre) as nc, public.numeros_nombre(nombre) as nums
    from public.productos
   where char_length(public.nombre_comparable(nombre)) >= 6
)
insert into public.nombres_iguales (a, b, puntaje)
select x.id, y.id, extensions.similarity(x.nc, y.nc)
  from t x join t y on x.id < y.id and x.nums = y.nums and x.nc operator(extensions.%) y.nc
on conflict do nothing;

create or replace function public.pares_repetidos(p_limite integer default 60)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v jsonb;
begin
  with vivos as (
    select id from public.productos where estado <> 'archivado'
  ),
  por_nombre as (
    select n.a, n.b, 'nombre'::text as motivo, n.puntaje::numeric as puntaje
      from public.nombres_iguales n
     where n.a in (select id from vivos) and n.b in (select id from vivos)
  ),
  -- las fotos casi iguales ya anotadas, entre artículos distintos y vivos
  por_foto as (
    select least(ia.producto_id, ib.producto_id) as a, greatest(ia.producto_id, ib.producto_id) as b, 'foto'::text as motivo,
           1.0 + (18 - min(f.distancia)) / 36.0 as puntaje
      from public.fotos_iguales f
      join public.imagenes ia on ia.id = f.a
      join public.imagenes ib on ib.id = f.b
     where ia.producto_id <> ib.producto_id and ia.ruta_thumb <> ib.ruta_thumb
       and ia.producto_id in (select id from vivos) and ib.producto_id in (select id from vivos)
     group by 1, 2
  ),
  pares as (
    select a, b, array_agg(distinct motivo order by motivo) as motivos, max(puntaje) as puntaje
      from (select * from por_nombre union all select * from por_foto) t
     where not exists (select 1 from public.repetidos_descartados d where d.a = t.a and d.b = t.b)
       -- si comparten la misma foto es porque se usó "Duplicar" a propósito (otro color/modelo)
       and not exists (select 1 from public.imagenes x join public.imagenes y on y.ruta_thumb = x.ruta_thumb
                        where x.producto_id = t.a and y.producto_id = t.b)
     group by a, b
  )
  select jsonb_build_object(
    'total', (select count(*) from pares),
    'pares', coalesce((select jsonb_agg(jsonb_build_object(
                'a', public.ficha_corta(a), 'b', public.ficha_corta(b), 'motivos', motivos, 'puntaje', round(puntaje::numeric, 2))
              order by puntaje desc)
            from (select * from pares order by puntaje desc limit least(p_limite, 200)) z), '[]'::jsonb))
    into v;
  return v;
end $$;

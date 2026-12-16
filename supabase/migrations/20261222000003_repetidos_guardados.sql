-- «Verificar repetidos» se pasaba del tiempo de la base: comparaba cada foto con todas las demás y cada
-- nombre con todos los demás cada vez que se abría la pantalla. Las fotos de productos tienen fondo
-- blanco y sus huellas se parecen mucho entre sí, así que ningún atajo alcanzaba.
-- Ahora:
--  · las fotos casi iguales se guardan en una tabla cuando se guarda la huella de cada foto (se compara
--    esa foto con las demás: unas pocas miles de cuentas, instantáneo), y la pantalla sólo la lee;
--  · los nombres se buscan con el índice de trigramas (uno por artículo) en vez de todos contra todos.

set local statement_timeout = 0;

create table public.fotos_iguales (
  a          uuid not null references public.imagenes(id) on delete cascade,
  b          uuid not null references public.imagenes(id) on delete cascade,
  distancia  smallint not null,
  primary key (a, b),
  check (a < b)
);
create index fotos_iguales_b on public.fotos_iguales (b);
alter table public.fotos_iguales enable row level security;
revoke all on public.fotos_iguales from anon;
grant select on public.fotos_iguales to authenticated;
create policy fotos_iguales_staff on public.fotos_iguales for select to authenticated using (public.es_staff());

-- Cada vez que una foto tiene huella nueva: se compara con las demás y se anotan las casi iguales
create or replace function public.anotar_fotos_iguales()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.fotos_iguales where a = new.id or b = new.id;
  if new.huella is not null and bit_count(new.huella) > 0 then
    insert into public.fotos_iguales (a, b, distancia)
    select least(new.id, i.id), greatest(new.id, i.id), public.distancia_huella(new.huella, i.huella)
      from public.imagenes i
     where i.id <> new.id and i.huella is not null and bit_count(i.huella) > 0
       and public.distancia_huella(new.huella, i.huella) <= 18
    on conflict do nothing;
  end if;
  return null;
end $$;
revoke all on function public.anotar_fotos_iguales() from public, anon, authenticated;

create trigger fotos_iguales_anotar
  after insert or update of huella on public.imagenes
  for each row execute function public.anotar_fotos_iguales();

-- Las que ya están: una sola vez, todas contra todas
insert into public.fotos_iguales (a, b, distancia)
select ia.id, ib.id, public.distancia_huella(ia.huella, ib.huella)
  from public.imagenes ia
  join public.imagenes ib on ia.id < ib.id
 where ia.huella is not null and ib.huella is not null and bit_count(ia.huella) > 0 and bit_count(ib.huella) > 0
   and public.distancia_huella(ia.huella, ib.huella) <= 18
on conflict do nothing;

create or replace function public.pares_repetidos(p_limite integer default 60)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v jsonb;
begin
  perform set_config('pg_trgm.similarity_threshold', '0.8', true);
  with vivos as (
    select id, public.nombre_comparable(nombre) as nc, public.numeros_nombre(nombre) as nums
      from public.productos where estado <> 'archivado'
  ),
  -- por cada artículo, los de nombre casi igual que encuentra el índice (no todos contra todos)
  por_nombre as (
    select a.id as a, b.id as b, 'nombre'::text as motivo, extensions.similarity(a.nc, public.nombre_comparable(b.nombre)) as puntaje
      from vivos a
      join public.productos b
        on public.nombre_comparable(b.nombre) operator(extensions.%) a.nc
       and b.id > a.id and b.estado <> 'archivado'
       and public.numeros_nombre(b.nombre) = a.nums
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

-- Fotos «casi iguales»: el límite de 18 bits (de 256) era demasiado flojo. Con las fotos reales
-- (fondo blanco, producto centrado) la distancia entre fotos repetidas es 0 y entre fotos distintas va
-- de 7 a 18 (unas flotas y unas antiparras daban 18): no había nada entre 1 y 6. Ahora cuenta hasta 6.
-- (fotos_iguales sigue anotando hasta 18; el límite se aplica al leer.)

create or replace function public.fotos_parecidas(p_huellas text[], p_excluir uuid default null, p_limite integer default 3)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(public.ficha_corta(x.producto_id) || jsonb_build_object('distancia', x.d) order by x.d), '[]'::jsonb)
  from (
    select i.producto_id, min(public.distancia_huella(i.huella, hs.h)) as d
      from public.imagenes i
      join public.productos p on p.id = i.producto_id and p.estado <> 'archivado'
      cross join (select public.huella_desde_texto(t) as h from unnest(p_huellas) t) hs
     where i.huella is not null and bit_count(i.huella) > 0 and hs.h is not null and bit_count(hs.h) > 0  -- 0 = foto lisa o ilegible
       and (p_excluir is null or i.producto_id <> p_excluir)
       and public.distancia_huella(i.huella, hs.h) <= 6
     group by i.producto_id
     order by 2
     limit least(p_limite, 10)
  ) x
$$;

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
           1.0 + (6 - min(f.distancia)) / 12.0 as puntaje
      from public.fotos_iguales f
      join public.imagenes ia on ia.id = f.a
      join public.imagenes ib on ib.id = f.b
     where f.distancia <= 6
       and ia.producto_id <> ib.producto_id and ia.ruta_thumb <> ib.ruta_thumb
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

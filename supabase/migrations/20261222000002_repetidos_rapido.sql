-- «Verificar repetidos» comparaba cada foto con todas las demás (con 6.000 fotos, 18 millones de pares)
-- y se pasaba del tiempo máximo de la base. Ahora sólo se comparan las fotos que comparten un pedazo
-- igual de la huella: se parte la huella en 19 pedazos de 13 bits; dos fotos a ≤ 18 bits de distancia
-- tienen sí o sí algún pedazo idéntico (18 diferencias no alcanzan a tocar los 19), así que no se pierde
-- ningún par y se compara una fracción mínima.
create or replace function public.pares_repetidos(p_limite integer default 60)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v jsonb;
begin
  perform set_config('pg_trgm.similarity_threshold', '0.8', true);
  with vivos as (
    select id, nombre, public.nombre_comparable(nombre) as nc, public.numeros_nombre(nombre) as nums
      from public.productos where estado <> 'archivado'
  ),
  por_nombre as (
    select a.id as a, b.id as b, 'nombre'::text as motivo, extensions.similarity(a.nc, b.nc) as puntaje
      from vivos a join vivos b on a.id < b.id and a.nc operator(extensions.%) b.nc and a.nums = b.nums
  ),
  fotos as (
    select i.producto_id, i.ruta_thumb, i.huella
      from public.imagenes i
     where i.huella is not null and bit_count(i.huella) > 0
       and i.producto_id in (select id from vivos)
  ),
  pedazos as (
    select f.producto_id, f.ruta_thumb, f.huella, n, substring(f.huella from n * 13 + 1 for 13) as pedazo
      from fotos f cross join generate_series(0, 18) as n
  ),
  candidatas as (
    select distinct x.producto_id as pa, x.ruta_thumb as ra, x.huella as ha, y.producto_id as pb, y.ruta_thumb as rb, y.huella as hb
      from pedazos x
      join pedazos y on y.n = x.n and y.pedazo = x.pedazo and x.producto_id < y.producto_id and x.ruta_thumb <> y.ruta_thumb
  ),
  por_foto as (
    select pa as a, pb as b, 'foto'::text as motivo,
           1.0 + (18 - min(public.distancia_huella(ha, hb))) / 36.0 as puntaje
      from candidatas
     where public.distancia_huella(ha, hb) <= 18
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

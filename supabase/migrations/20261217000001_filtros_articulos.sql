-- Lista de artículos: filtros «Sin foto» y «Sin código de barras», y contadores del Inicio
-- que cuentan lo mismo que muestra la lista.
--
-- Antes, «Sin foto» del Inicio contaba sólo los publicados, pero la lista mostraba también
-- los ocultos (los artículos nuevos que entran por factura quedan ocultos hasta tener foto):
-- el Inicio decía 0 y la lista no estaba vacía. Ahora los dos cuentan todo lo que no está
-- archivado.

-- Campos calculados: se pueden usar como filtro en la lista (sin_foto=eq.true)
create or replace function public.sin_foto(p public.productos)
returns boolean language sql stable set search_path = '' as $$
  select not exists (select 1 from public.imagenes i where i.producto_id = p.id)
$$;

-- Sin código de barras: ningún código de tipo «barras» ni uno de 12 a 14 dígitos (EAN-13,
-- UPC, GTIN-14) que haya venido del sistema anterior. Los códigos del proveedor o internos
-- («COLO281997», «PB-000123») no cuentan.
create or replace function public.sin_barras(p public.productos)
returns boolean language sql stable set search_path = '' as $$
  select not exists (
    select 1 from public.codigos c
     where c.producto_id = p.id and (c.tipo = 'barras' or c.codigo ~ '^[0-9]{12,14}$'))
$$;

revoke all on function public.sin_foto(public.productos) from public, anon;
revoke all on function public.sin_barras(public.productos) from public, anon;
grant execute on function public.sin_foto(public.productos) to authenticated;
grant execute on function public.sin_barras(public.productos) to authenticated;

create or replace function public.resumen_panel()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'publicados', count(*) filter (where estado = 'publicado'),
    'borradores', count(*) filter (where estado = 'borrador'),
    'archivados', count(*) filter (where estado = 'archivado'),
    'agotados',   count(*) filter (where estado <> 'archivado' and disponibilidad = 'agotado'),
    'sin_foto',   count(*) filter (where estado <> 'archivado' and not exists (select 1 from public.imagenes i where i.producto_id = p.id)),
    'sin_marca',  count(*) filter (where estado <> 'archivado' and marca_id is null),
    'hoy',        count(*) filter (where creado >= date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires')
  )
  from public.productos p
$$;
revoke all on function public.resumen_panel() from public, anon;
grant execute on function public.resumen_panel() to authenticated;

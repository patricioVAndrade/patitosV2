-- «X1», «X UNIDAD», «XUNIDAD» no cambian el artículo: en las facturas de Coronel suelen estar y en el
-- nombre que cargamos nosotros no («TABLA … 3-8 EDAD X1 BESTWAY» = «TABLA … 3-8 EDAD»). Antes el «1»
-- contaba como un número más y no se reconocía como el mismo artículo (ni al cargar la factura ni en
-- «Verificar repetidos»). Los paquetes («X6», «X10») sí cuentan.
create or replace function public.nombre_comparable(t text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select btrim(regexp_replace(
           regexp_replace(
             regexp_replace(public.normalizar(t), '\s+-\s+[a-z0-9./-]*[0-9][a-z0-9./-]*$', ''),
             '(^|\s)(x\s?1|x\s?unid(ad)?|xunidad|por\s+unidad|unidad)(?=\s|$)', ' ', 'g'),
           '\s+', ' ', 'g'))
$$;

-- el índice está armado con la función: hay que rehacerlo
reindex index public.productos_nombre_trgm;

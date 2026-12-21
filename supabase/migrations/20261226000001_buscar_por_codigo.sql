-- Buscar también por código (el del proveedor, como los de 5 números de DyG, o el de barras).
-- Es un campo calculado aparte y no parte de «busqueda» porque esa columna se ve en la tienda
-- y los códigos del proveedor son solo del panel. Va con un espacio en cada punta para poder
-- pedir un código corto completo (« 657 ») sin traer todos los que lo contienen.
create or replace function public.codigos_texto(p public.productos)
returns text language sql stable set search_path = '' as $$
  select ' ' || coalesce(string_agg(lower(c.codigo), ' '), '') || ' '
    from public.codigos c where c.producto_id = p.id
$$;

revoke all on function public.codigos_texto(public.productos) from public, anon;
grant execute on function public.codigos_texto(public.productos) to authenticated;

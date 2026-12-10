-- Cartas Papá Noel: todo lo pedido (sin el tope de la pantalla), para descargarlo en Excel.
-- Los artículos del local vienen con cómo está su stock y su precio, para ver de cuáles traer más.
create or replace function public.cartitas_detalle(p_dias integer default 60)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return (
    with c as (select * from public.cartitas where creada >= now() - make_interval(days => greatest(p_dias, 1))),
    d as (select x from c, jsonb_array_elements(c.deseos) x)
    select jsonb_build_object(
      'total', (select count(*) from c),
      'textos', coalesce((
        select jsonb_agg(t order by t.veces desc, t.texto) from (
          select lower(trim(d.x ->> 'texto')) as texto, count(*)::int as veces
            from d where d.x ? 'texto' and trim(d.x ->> 'texto') <> ''
           group by 1) t), '[]'::jsonb),
      'articulos', coalesce((
        select jsonb_agg(a order by a.veces desc, a.nombre) from (
          select p.id, p.sku, p.nombre, p.disponibilidad, p.estado, p.precio,
                 m.nombre as marca, cat.nombre as categoria, count(*)::int as veces
            from d join public.productos p on p.sku = d.x ->> 'sku'
            left join public.marcas m on m.id = p.marca_id
            left join public.categorias cat on cat.id = p.categoria_id
           group by p.id, p.sku, p.nombre, p.disponibilidad, p.estado, p.precio, m.nombre, cat.nombre) a), '[]'::jsonb)
    )
  );
end $$;
revoke all on function public.cartitas_detalle(integer) from public, anon;
grant execute on function public.cartitas_detalle(integer) to authenticated;

-- Lista de precios completa de un proveedor (por ahora Coronel), cruzada con nuestros artículos
-- en el panel: «Revisar precios» y «Vincular» los que no tienen proveedor.
-- La lista la trae el navegador del servicio del proveedor; acá sólo se leen nuestros artículos
-- y se guardan los costos elegidos. Los costos nunca salen del personal.

-- Nuestros artículos de ese proveedor o sin proveedor (los archivados no), con lo necesario para
-- cruzarlos con la lista: códigos, costo, precio, foto principal y huellas de sus fotos.
create or replace function public.articulos_para_proveedor(p_proveedor smallint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'sku', p.sku, 'nombre', p.nombre, 'estado', p.estado,
      'del_proveedor', p.proveedor_id is not null, 'marca_id', p.marca_id,
      'precio', p.precio, 'costo', pp.costo,
      'thumb', (select i.ruta_thumb from public.imagenes i where i.producto_id = p.id order by i.orden, i.creado limit 1),
      'huellas', coalesce((select jsonb_agg(i.huella::text) from public.imagenes i
                            where i.producto_id = p.id and i.huella is not null and bit_count(i.huella) > 0), '[]'::jsonb),
      'codigos', coalesce((select jsonb_agg(c.codigo) from public.codigos c where c.producto_id = p.id), '[]'::jsonb)
    ) order by p.nombre)
    from public.productos p
    left join public.productos_privado pp on pp.producto_id = p.id
    where p.estado <> 'archivado' and (p.proveedor_id = p_proveedor or p.proveedor_id is null)
  ), '[]'::jsonb);
end $$;
revoke all on function public.articulos_para_proveedor(smallint) from public, anon;
grant execute on function public.articulos_para_proveedor(smallint) to authenticated;

-- Costos (y precio, si se eligió) nuevos según la lista del proveedor.
-- p_items: [{"producto_id", "costo", "precio"}]  (precio opcional)
create or replace function public.actualizar_costos(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_x jsonb;
  v_id uuid;
  v_costo numeric;
  v_precio numeric;
  v_n integer;
  v_costos integer := 0;
  v_precios integer := 0;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 5000 then
    raise exception 'Datos inválidos' using errcode = '22023';
  end if;
  for v_x in select * from jsonb_array_elements(p_items) loop
    v_id := nullif(v_x ->> 'producto_id', '')::uuid;
    v_costo := nullif(v_x ->> 'costo', '')::numeric;
    v_precio := nullif(v_x ->> 'precio', '')::numeric;
    continue when v_id is null or not exists (select 1 from public.productos where id = v_id);
    if v_costo is not null then
      if v_costo < 0 then raise exception 'Costo inválido' using errcode = '22023'; end if;
      insert into public.productos_privado (producto_id, costo) values (v_id, v_costo)
      on conflict (producto_id) do update set costo = excluded.costo
        where public.productos_privado.costo is distinct from excluded.costo;
      get diagnostics v_n = row_count;
      v_costos := v_costos + v_n;
    end if;
    if v_precio is not null then
      if v_precio < 0 then raise exception 'Precio inválido' using errcode = '22023'; end if;
      update public.productos set precio = v_precio where id = v_id and precio is distinct from v_precio;
      get diagnostics v_n = row_count;
      v_precios := v_precios + v_n;
    end if;
  end loop;
  return jsonb_build_object('costos', v_costos, 'precios', v_precios);
end $$;
revoke all on function public.actualizar_costos(jsonb) from public, anon;
grant execute on function public.actualizar_costos(jsonb) to authenticated;

-- precio_sugerido() de muchos costos juntos (mismo orden).
create or replace function public.precios_sugeridos(p_costos numeric[])
returns numeric[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(public.precio_sugerido(c) order by n), '{}') from unnest(p_costos) with ordinality as t(c, n)
$$;
revoke all on function public.precios_sugeridos(numeric[]) from public, anon;
grant execute on function public.precios_sugeridos(numeric[]) to authenticated;

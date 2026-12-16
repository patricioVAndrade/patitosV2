-- Datos traídos de la web del proveedor (por ahora Coronel) para artículos nuestros:
-- queda como proveedor del artículo, se guarda su código del proveedor, los códigos de barras
-- de cada modelo y los modelos («Colores / modelos»).
-- p_items: [{"producto_id", "codigo": "JAC284427", "barras": ["779…", …], "modelos": ["Bella", …]}]
-- Devuelve cuántos códigos de barras se agregaron y los que ya tenía OTRO artículo (no se tocan).
create or replace function public.vincular_proveedor(p_proveedor smallint, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_x jsonb;
  v_id uuid;
  v_cod text;
  v_b text;
  v_otro uuid;
  v_nuevos integer := 0;
  v_vinculados integer := 0;
  v_ocupados jsonb := '[]'::jsonb;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if not exists (select 1 from public.proveedores where id = p_proveedor) then
    raise exception 'Proveedor inexistente' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 1000 then
    raise exception 'Datos inválidos' using errcode = '22023';
  end if;

  for v_x in select * from jsonb_array_elements(p_items) loop
    v_id := nullif(v_x ->> 'producto_id', '')::uuid;
    continue when v_id is null or not exists (select 1 from public.productos where id = v_id);

    update public.productos set proveedor_id = p_proveedor where id = v_id and proveedor_id is distinct from p_proveedor;
    v_vinculados := v_vinculados + 1;

    -- su código en el proveedor (si es de otro artículo, no se toca)
    v_cod := upper(regexp_replace(coalesce(v_x ->> 'codigo', ''), '\s', '', 'g'));
    if v_cod ~ '^[A-Z0-9-]{2,40}$' then
      insert into public.codigos (codigo, producto_id, tipo, proveedor_id) values (v_cod, v_id, 'proveedor', p_proveedor)
      on conflict (codigo) do nothing;
    end if;

    -- los códigos de barras (uno por modelo)
    for v_b in select distinct btrim(b) from jsonb_array_elements_text(coalesce(v_x -> 'barras', '[]'::jsonb)) b loop
      continue when v_b !~ '^[0-9]{8,14}$';
      select producto_id into v_otro from public.codigos where codigo = v_b;
      if v_otro is null then
        insert into public.codigos (codigo, producto_id, tipo) values (v_b, v_id, 'barras');
        v_nuevos := v_nuevos + 1;
      elsif v_otro <> v_id then
        v_ocupados := v_ocupados || jsonb_build_array(jsonb_build_object(
          'codigo', v_b, 'producto_id', v_id,
          'de', (select jsonb_build_object('id', p.id, 'sku', p.sku, 'nombre', p.nombre) from public.productos p where p.id = v_otro)));
      end if;
    end loop;

    if jsonb_array_length(coalesce(v_x -> 'modelos', '[]'::jsonb)) > 0 then
      perform public.agregar_variantes(jsonb_build_array(jsonb_build_object('producto_id', v_id, 'modelos', v_x -> 'modelos')));
    end if;
  end loop;

  return jsonb_build_object('vinculados', v_vinculados, 'barras', v_nuevos, 'ocupados', v_ocupados);
end $$;
revoke all on function public.vincular_proveedor(smallint, jsonb) from public, anon;
grant execute on function public.vincular_proveedor(smallint, jsonb) to authenticated;

-- Datos traídos de la web del proveedor (por ahora Coronel) para artículos nuestros:
-- queda como proveedor del artículo, se guarda su código del proveedor, los códigos de barras
-- de cada modelo y los modelos («Colores / modelos»).
-- p_items: [{"producto_id", "codigo": "JAC284427", "barras": ["779…", …], "modelos": ["Bella", …],
--            "marca_id": 3, "pisar_marca": false}]
-- La marca se pone sólo si el artículo no tiene; con "pisar_marca" (lo eligió la persona), aunque tenga otra.
-- Devuelve cuántos códigos de barras y marcas se pusieron, y los códigos que ya tenía OTRO artículo (no se tocan).
create or replace function public.vincular_proveedor(p_proveedor smallint, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_x jsonb;
  v_id uuid;
  v_cod text;
  v_b text;
  v_otro uuid;
  v_marca integer;
  v_n integer;
  v_marcas integer := 0;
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

    v_marca := nullif(v_x ->> 'marca_id', '')::integer;
    if v_marca is not null and exists (select 1 from public.marcas where id = v_marca) then
      update public.productos set marca_id = v_marca
       where id = v_id and (marca_id is null or (coalesce((v_x ->> 'pisar_marca')::boolean, false) and marca_id <> v_marca));
      get diagnostics v_n = row_count;
      v_marcas := v_marcas + v_n;
    end if;

    if jsonb_array_length(coalesce(v_x -> 'modelos', '[]'::jsonb)) > 0 then
      perform public.agregar_variantes(jsonb_build_array(jsonb_build_object('producto_id', v_id, 'modelos', v_x -> 'modelos')));
    end if;
  end loop;

  return jsonb_build_object('vinculados', v_vinculados, 'barras', v_nuevos, 'marcas', v_marcas, 'ocupados', v_ocupados);
end $$;
revoke all on function public.vincular_proveedor(smallint, jsonb) from public, anon;
grant execute on function public.vincular_proveedor(smallint, jsonb) to authenticated;

-- Marcas que trae la web del proveedor y la persona eligió crear. Si ya hay una que se escribe igual
-- (sin importar mayúsculas, tildes, espacios ni signos; aunque esté desactivada), se usa esa.
-- Devuelve los id en el mismo orden que los nombres.
create or replace function public.crear_marcas(p_nombres text[])
returns integer[] language plpgsql security definer set search_path = '' as $$
declare
  v_n text;
  v_id integer;
  v_ids integer[] := '{}';
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if coalesce(array_length(p_nombres, 1), 0) > 200 then
    raise exception 'Datos inválidos' using errcode = '22023';
  end if;
  foreach v_n in array coalesce(p_nombres, '{}') loop
    v_n := upper(regexp_replace(btrim(coalesce(v_n, '')), '\s+', ' ', 'g'));
    if length(v_n) not between 2 and 60 then
      raise exception 'Nombre de marca inválido: %', v_n using errcode = '22023';
    end if;
    select id into v_id from public.marcas
     where regexp_replace(public.normalizar(nombre), '[^a-z0-9ñ]', '', 'g') = regexp_replace(public.normalizar(v_n), '[^a-z0-9ñ]', '', 'g')
     order by activa desc, id limit 1;
    if v_id is null then
      insert into public.marcas (nombre, slug) values (v_n, '') returning id into v_id;
    end if;
    v_ids := v_ids || v_id;
  end loop;
  return v_ids;
end $$;
revoke all on function public.crear_marcas(text[]) from public, anon;
grant execute on function public.crear_marcas(text[]) to authenticated;

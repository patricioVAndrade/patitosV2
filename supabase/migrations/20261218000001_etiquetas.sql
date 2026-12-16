-- Etiquetas con código de barras para los artículos que no traen uno de fábrica, y los
-- modelos que vienen en las facturas («Adicional»: Rapunzel, Cenicienta…) guardados en el artículo.
--
-- Código interno: EAN-13 que empieza con «20» (rango reservado para uso interno de cada
-- negocio: nunca coincide con un producto real) + el número del PB con ceros + dígito verificador.
--   PB-000123 → 20 0000000123 + 4 → 2000000001234
-- Sólo números: los lectores USB «escriben» como un teclado en inglés y un guion puede salir
-- como otro símbolo en un equipo configurado en español.

create or replace function public.ean13_digito(p_doce text)
returns integer language sql immutable set search_path = '' as $$
  select (10 - (sum(substr(p_doce, i, 1)::int * case when i % 2 = 0 then 3 else 1 end) % 10)) % 10
    from generate_series(1, 12) i
$$;

create or replace function public.ean13_valido(p_codigo text)
returns boolean language sql immutable set search_path = '' as $$
  select p_codigo ~ '^[0-9]{13}$' and public.ean13_digito(left(p_codigo, 12)) = right(p_codigo, 1)::int
$$;

-- El código de barras a imprimir de cada artículo: el EAN-13 (o UPC-12) que ya tenga, o uno
-- interno nuevo, que queda guardado como su código de barras.
create or replace function public.codigos_etiqueta(p_productos uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_sku text;
  v_cod text;
  v_nuevo boolean;
  v_res jsonb := '[]'::jsonb;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_productos), 0) > 3000 then
    raise exception 'Demasiados artículos de una vez' using errcode = '22023';
  end if;
  foreach v_id in array coalesce(p_productos, '{}') loop
    select sku into v_sku from public.productos where id = v_id;
    continue when v_sku is null;
    v_nuevo := false;
    -- uno que ya tenga: EAN-13 válido, o UPC-12 válido (se imprime como EAN-13 con un 0 adelante)
    select c.codigo into v_cod from public.codigos c
     where c.producto_id = v_id and public.ean13_valido(c.codigo)
     order by (c.codigo like '20%'), c.creado limit 1;
    if v_cod is null then
      select '0' || c.codigo into v_cod from public.codigos c
       where c.producto_id = v_id and public.ean13_valido('0' || c.codigo) and c.codigo ~ '^[0-9]{12}$'
       order by c.creado limit 1;
    end if;
    if v_cod is null then
      v_cod := '20' || lpad(coalesce(nullif(regexp_replace(v_sku, '\D', '', 'g'), ''), '0'), 10, '0');
      v_cod := v_cod || public.ean13_digito(v_cod);
      insert into public.codigos (codigo, producto_id, tipo) values (v_cod, v_id, 'barras')
      on conflict (codigo) do nothing;
      if not exists (select 1 from public.codigos where codigo = v_cod and producto_id = v_id) then
        continue; -- el número ya lo usa otro artículo (no debería pasar): no se imprime uno equivocado
      end if;
      v_nuevo := true;
    end if;
    v_res := v_res || jsonb_build_array(jsonb_build_object('producto_id', v_id, 'codigo', v_cod, 'nuevo', v_nuevo));
  end loop;
  return v_res;
end $$;
revoke all on function public.codigos_etiqueta(uuid[]) from public, anon;
grant execute on function public.codigos_etiqueta(uuid[]) to authenticated;

-- Modelos de la factura → «Colores / modelos» del artículo, sin repetir y sin pasar de 300 letras.
-- p_items: [{"producto_id", "modelos": ["RAPUNZEL", "CENICIENTA"]}]
create or replace function public.agregar_variantes(p_items jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_x jsonb;
  v_m text;
  v_actual text;
  v_lista text[];
  v_nuevo text;
  v_cambiados integer := 0;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 1000 then
    raise exception 'Datos inválidos' using errcode = '22023';
  end if;
  for v_x in select * from jsonb_array_elements(p_items) loop
    select variantes into v_actual from public.productos where id = nullif(v_x ->> 'producto_id', '')::uuid;
    continue when not found;
    v_lista := coalesce((select array_agg(btrim(t)) from unnest(string_to_array(coalesce(v_actual, ''), ',')) t where btrim(t) <> ''), '{}');
    for v_m in select initcap(lower(btrim(m))) from jsonb_array_elements_text(coalesce(v_x -> 'modelos', '[]'::jsonb)) m loop
      continue when v_m = '' or char_length(v_m) > 60;
      continue when exists (select 1 from unnest(v_lista) l where public.normalizar(l) = public.normalizar(v_m));
      exit when char_length(array_to_string(v_lista || v_m, ', ')) > 300;
      v_lista := v_lista || v_m;
    end loop;
    v_nuevo := nullif(array_to_string(v_lista, ', '), '');
    if v_nuevo is distinct from v_actual then
      update public.productos set variantes = v_nuevo where id = (v_x ->> 'producto_id')::uuid;
      v_cambiados := v_cambiados + 1;
    end if;
  end loop;
  return v_cambiados;
end $$;
revoke all on function public.agregar_variantes(jsonb) from public, anon;
grant execute on function public.agregar_variantes(jsonb) to authenticated;

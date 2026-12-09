-- Facturas desde fotos: la IA también lee la columna «Código de Barra» (Coronel la trae impresa).
-- cargar_factura ahora guarda esos códigos de barras, así Consultar precio y Cobrar reconocen los
-- artículos sin escanearlos uno por uno. Nunca pisa un código que ya sea de otro artículo.

-- p_datos: {
--   "proveedor_id": 1, "numero": "123456", "renglones": 62, "total": 1245800.6,
--   "crear":    [{"codigo", "nombre", "categoria_id", "marca_id", "costo", "precio"}],
--   "vincular": [{"producto_id", "codigo", "costo"}],   ← "es este": se le suma el código
--   "costos":   [{"producto_id", "costo", "precio"}],   ← precio opcional
--   "barras":   [{"producto_id", "codigo"}]             ← códigos de barras de la factura (fotos)
-- }
-- En "crear" cada artículo puede traer también "barras": su código de barras.
create or replace function public.cargar_factura(p_datos jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_prov     smallint := (p_datos ->> 'proveedor_id')::smallint;
  v_x        jsonb;
  v_cod      text;
  v_res      jsonb;
  v_creados  jsonb := '[]'::jsonb;
  v_dueno    record;
  v_nv       integer := 0;
  v_nc       integer := 0;
  v_nb       integer := 0;
  v_cb       text;
  v_cods     jsonb;
begin
  if not public.es_staff() then
    raise exception 'No tenés permiso para cargar artículos.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.proveedores where id = v_prov) then
    raise exception 'Proveedor desconocido.' using errcode = '22023';
  end if;

  -- Nuevos: ocultos (borrador) hasta que tengan foto y se publiquen
  for v_x in select * from jsonb_array_elements(coalesce(p_datos -> 'crear', '[]'::jsonb)) loop
    v_cod := upper(regexp_replace(coalesce(v_x ->> 'codigo', ''), '\s+', '', 'g'));
    v_cb := regexp_replace(coalesce(v_x ->> 'barras', ''), '\D', '', 'g');
    v_cods := case when v_cod = '' then '[]'::jsonb
                   else jsonb_build_array(jsonb_build_object('codigo', v_cod, 'tipo', 'proveedor', 'proveedor_id', v_prov)) end;
    -- el código de barras solo si no es de otro artículo
    if char_length(v_cb) between 8 and 14 and v_cb <> v_cod
       and not exists (select 1 from public.codigos c where c.codigo = v_cb) then
      v_cods := v_cods || jsonb_build_array(jsonb_build_object('codigo', v_cb, 'tipo', 'barras'));
      v_nb := v_nb + 1;
    end if;
    v_res := public.guardar_producto(jsonb_build_object(
      'nombre', btrim(v_x ->> 'nombre'),
      'categoria_id', v_x -> 'categoria_id',
      'marca_id', coalesce(v_x ->> 'marca_id', ''),
      'proveedor_id', v_prov,
      'precio', coalesce(v_x ->> 'precio', ''),
      'costo', coalesce(v_x ->> 'costo', ''),
      'estado', 'borrador',
      'codigos', v_cods));
    v_creados := v_creados || jsonb_build_object('id', v_res -> 'id', 'sku', v_res -> 'sku', 'nombre', btrim(v_x ->> 'nombre'));
  end loop;

  -- "Es este": el artículo ya estaba cargado sin el código del proveedor
  for v_x in select * from jsonb_array_elements(coalesce(p_datos -> 'vincular', '[]'::jsonb)) loop
    v_cod := upper(regexp_replace(coalesce(v_x ->> 'codigo', ''), '\s+', '', 'g'));
    continue when v_cod = '';
    select p.sku, p.nombre into v_dueno
      from public.codigos c join public.productos p on p.id = c.producto_id
     where c.codigo = v_cod and c.producto_id <> (v_x ->> 'producto_id')::uuid;
    if found then
      raise exception 'El código % ya pertenece a "%" (%).', v_cod, v_dueno.nombre, v_dueno.sku using errcode = '23505';
    end if;
    insert into public.codigos (codigo, producto_id, tipo, proveedor_id)
    values (v_cod, (v_x ->> 'producto_id')::uuid, 'proveedor', v_prov)
    on conflict (codigo) do nothing;
    update public.productos set proveedor_id = v_prov
     where id = (v_x ->> 'producto_id')::uuid and proveedor_id is null;
    if nullif(v_x ->> 'costo', '') is not null then
      insert into public.productos_privado (producto_id, costo)
      values ((v_x ->> 'producto_id')::uuid, (v_x ->> 'costo')::numeric)
      on conflict (producto_id) do update set costo = excluded.costo
        where public.productos_privado.costo is distinct from excluded.costo;
    end if;
    v_nv := v_nv + 1;
  end loop;

  -- Costos (y precio, si se pidió) de los que ya teníamos
  for v_x in select * from jsonb_array_elements(coalesce(p_datos -> 'costos', '[]'::jsonb)) loop
    insert into public.productos_privado (producto_id, costo)
    values ((v_x ->> 'producto_id')::uuid, (v_x ->> 'costo')::numeric)
    on conflict (producto_id) do update set costo = excluded.costo
      where public.productos_privado.costo is distinct from excluded.costo;
    if nullif(v_x ->> 'precio', '') is not null then
      update public.productos set precio = (v_x ->> 'precio')::numeric
       where id = (v_x ->> 'producto_id')::uuid and precio is distinct from (v_x ->> 'precio')::numeric;
    end if;
    v_nc := v_nc + 1;
  end loop;

  -- Códigos de barras para los que ya teníamos (si el código no es de otro artículo)
  for v_x in select * from jsonb_array_elements(coalesce(p_datos -> 'barras', '[]'::jsonb)) loop
    v_cb := regexp_replace(coalesce(v_x ->> 'codigo', ''), '\D', '', 'g');
    continue when char_length(v_cb) not between 8 and 14;
    insert into public.codigos (codigo, producto_id, tipo)
    values (v_cb, (v_x ->> 'producto_id')::uuid, 'barras')
    on conflict (codigo) do nothing;
    if found then v_nb := v_nb + 1; end if;
  end loop;

  insert into public.facturas_cargadas (proveedor_id, numero, renglones, creados, vinculados, costos, total)
  values (v_prov, nullif(btrim(p_datos ->> 'numero'), ''), coalesce((p_datos ->> 'renglones')::integer, 0),
          jsonb_array_length(v_creados), v_nv, v_nc, nullif(p_datos ->> 'total', '')::numeric);

  return jsonb_build_object('creados', v_creados, 'vinculados', v_nv, 'costos', v_nc, 'barras', v_nb);
end $$;


-- Marcas: se eligen de una lista (las nuevas se cargan en el panel, en «Marcas») y las repetidas
-- se unen: los artículos de las marcas que sobran pasan a la que queda y esas se borran.
-- Ej.: «SABIGUS», «SA» y «SBG» → «SEBIGUS».

create or replace function public.unir_marcas(p_destino integer, p_origenes integer[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  if not public.es_staff() then
    raise exception 'Solo el personal del local' using errcode = '42501';
  end if;
  if p_destino is null or not exists (select 1 from public.marcas where id = p_destino) then
    raise exception 'La marca que queda no existe' using errcode = 'P0002';
  end if;
  p_origenes := array(select distinct x from unnest(coalesce(p_origenes, '{}')) x where x is not null and x <> p_destino);
  if cardinality(p_origenes) = 0 then
    raise exception 'Elegí al menos una marca para unir' using errcode = '22023';
  end if;

  update public.productos set marca_id = p_destino where marca_id = any(p_origenes);
  get diagnostics v_n = row_count;
  delete from public.marcas where id = any(p_origenes);
  update public.marcas set activa = true where id = p_destino;
  return v_n;
end $$;

revoke all on function public.unir_marcas(integer, integer[]) from public, anon;
grant execute on function public.unir_marcas(integer, integer[]) to authenticated;

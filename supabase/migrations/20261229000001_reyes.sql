-- Reyes: otra temporada de la web, igual que Navidad (por fechas, siempre o apagada).
-- temporada: { "navidad": {…}, "reyes": { "modo": "auto" | "si" | "no", "desde": "12-27", "hasta": "01-06" } }
-- Si "reyes" no viene (un panel abierto de antes), queda como estaba.
create or replace function public.guardar_web(p_temporada jsonb, p_aviso jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_clave text;
  v_t     jsonb;
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  foreach v_clave in array array['navidad', 'reyes'] loop
    v_t := p_temporada -> v_clave;
    continue when v_clave = 'reyes' and v_t is null;
    if coalesce(v_t ->> 'modo', '') not in ('auto', 'si', 'no')
       or coalesce(v_t ->> 'desde', '') !~ '^\d{2}-\d{2}$'
       or coalesce(v_t ->> 'hasta', '') !~ '^\d{2}-\d{2}$' then
      raise exception 'Temporada inválida' using errcode = '22023';
    end if;
  end loop;
  if char_length(coalesce(p_aviso ->> 'texto', '')) > 160 then
    raise exception 'El aviso puede tener hasta 160 letras' using errcode = '22023';
  end if;
  update public.config
     set valor = jsonb_strip_nulls(jsonb_build_object(
           'navidad', p_temporada -> 'navidad',
           'reyes', coalesce(p_temporada -> 'reyes', valor -> 'reyes')))
   where clave = 'temporada';
  update public.config set valor = jsonb_build_object(
      'texto', btrim(coalesce(p_aviso ->> 'texto', '')),
      'desde', nullif(p_aviso ->> 'desde', '')::date,
      'hasta', nullif(p_aviso ->> 'hasta', '')::date)
   where clave = 'aviso_web';
end $$;

-- Marca de agua en las fotos de la página.
-- La foto grande pública (bucket «productos») lleva el logo al medio, semitransparente, y su
-- nombre termina en «-m.webp». La original sin marca se guarda con el mismo nombre en el bucket
-- privado «originales», que solo puede leer el personal (para compartir desde el panel).
-- Las fotos de antes se marcan desde el panel (/panel/marca-agua) con marcar_foto().

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('originales', 'originales', false, 1048576, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/webp', 'image/jpeg'];

drop policy if exists originales_ver on storage.objects;
drop policy if exists originales_subir on storage.objects;
drop policy if exists originales_editar on storage.objects;
drop policy if exists originales_borrar on storage.objects;
create policy originales_ver    on storage.objects for select to authenticated using (bucket_id = 'originales' and public.es_staff());
create policy originales_subir  on storage.objects for insert to authenticated with check (bucket_id = 'originales' and public.es_staff());
create policy originales_editar on storage.objects for update to authenticated using (bucket_id = 'originales' and public.es_staff());
create policy originales_borrar on storage.objects for delete to authenticated using (bucket_id = 'originales' and public.es_staff());

-- Fotos grandes que todavía no tienen marca (sin repetir: una foto puede estar en varios artículos)
create or replace function public.fotos_sin_marca(p_limite integer default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Solo el personal del local' using errcode = '42501';
  end if;
  return (
    with pendientes as (
      select distinct i.ruta_full from public.imagenes i where i.ruta_full !~ '-m\.(webp|jpg)$'
    )
    select jsonb_build_object(
      'total', (select count(*) from pendientes),
      'rutas', coalesce((select jsonb_agg(ruta_full order by ruta_full) from
                 (select ruta_full from pendientes order by ruta_full limit greatest(1, least(p_limite, 200))) x), '[]'::jsonb))
  );
end $$;

-- Cambia la foto vieja por su versión con marca («x.webp» → «x-m.webp») en todos los artículos
-- que la usan. La versión con marca y la original ya tienen que estar subidas.
create or replace function public.marcar_foto(p_ruta text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_nueva text;
  v_n     integer;
begin
  if not public.es_staff() then
    raise exception 'Solo el personal del local' using errcode = '42501';
  end if;
  if p_ruta is null or p_ruta !~ '\.(webp|jpg)$' or p_ruta ~ '-m\.(webp|jpg)$' or p_ruta ~ '(^/|\.\.|^https?:)' then
    raise exception 'Ruta de foto inválida' using errcode = '22023';
  end if;
  v_nueva := regexp_replace(p_ruta, '\.(webp|jpg)$', '-m.\1');
  update public.imagenes set ruta_full = v_nueva where ruta_full = p_ruta;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.fotos_sin_marca(integer) from public, anon;
revoke all on function public.marcar_foto(text) from public, anon;
grant execute on function public.fotos_sin_marca(integer), public.marcar_foto(text) to authenticated;

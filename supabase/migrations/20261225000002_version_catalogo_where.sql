-- La actualización de la versión necesita un WHERE: Supabase (pg-safeupdate) rechaza los UPDATE sin
-- WHERE que llegan desde la API, y como corre dentro de los cambios de artículos, los hacía fallar todos
-- («UPDATE requires a WHERE clause»).
create or replace function public.marcar_cambio_catalogo()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.version_catalogo set cambio = clock_timestamp() where id;
  return null;
end $$;

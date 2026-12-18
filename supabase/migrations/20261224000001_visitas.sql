-- Visitas a la web: cuánta gente hay ahora y qué mira.
--
-- Anónimo: la página pública genera un número al azar por pestaña (no se guarda IP, ni navegador,
-- ni nada de la persona) y cada ~30 s avisa «sigo acá, en esta página». Al cambiar de página suma una
-- vista. Se guarda solo la dirección (sin parámetros salvo la búsqueda ?q=), si es celular y de qué
-- sitio llegó (sólo el dominio, p. ej. google.com o instagram.com). Se borra solo a los 90 días.

create table public.visitas_sesiones (
  sesion  uuid primary key,
  primera timestamptz not null default now(),
  ultima  timestamptz not null default now(),
  ruta    text not null,
  paginas integer not null default 1,
  movil   boolean,
  origen  text
);
create index visitas_sesiones_ultima on public.visitas_sesiones (ultima desc);

create table public.visitas (
  id     bigint generated always as identity primary key,
  sesion uuid not null,
  ruta   text not null,
  creado timestamptz not null default now()
);
create index visitas_creado on public.visitas (creado desc);

alter table public.visitas_sesiones enable row level security;
alter table public.visitas enable row level security;
revoke all on public.visitas_sesiones, public.visitas from anon, authenticated;
-- nadie las lee directo: el panel usa visitas_panel()

-- La web avisa. p_nueva = cambió de página (suma una vista); si no, es sólo «sigo acá».
create or replace function public.latido(p_sesion uuid, p_ruta text, p_nueva boolean, p_movil boolean default null, p_origen text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ruta text := left(coalesce(p_ruta, ''), 200);
  v_paginas integer;
begin
  if p_sesion is null or left(v_ruta, 1) <> '/' or v_ruta like '//%' then return; end if;
  -- un artículo cuenta junto aunque cambie el nombre en la dirección: /p/PB-000123/lo-que-sea → /p/PB-000123
  if v_ruta like '/p/%' then v_ruta := '/p/' || upper(split_part(v_ruta, '/', 3)); end if;
  insert into public.visitas_sesiones as s (sesion, ruta, movil, origen)
  values (p_sesion, v_ruta, p_movil, nullif(left(lower(regexp_replace(coalesce(p_origen, ''), '[^a-zA-Z0-9.-]', '', 'g')), 80), ''))
  on conflict (sesion) do update
    set ultima = now(), ruta = excluded.ruta,
        paginas = s.paginas + case when p_nueva then 1 else 0 end
    where s.paginas < 2000                       -- tope por si alguien abusa
  returning paginas into v_paginas;
  if p_nueva and v_paginas is not null then
    insert into public.visitas (sesion, ruta) values (p_sesion, v_ruta);
  end if;
  -- de vez en cuando, limpiar lo viejo
  if random() < 0.005 then
    delete from public.visitas where creado < now() - interval '90 days';
    delete from public.visitas_sesiones where ultima < now() - interval '90 days';
  end if;
end $$;
revoke all on function public.latido(uuid, text, boolean, boolean, text) from public;
grant execute on function public.latido(uuid, text, boolean, boolean, text) to anon, authenticated;

-- «/p/PB-000123/casita» → nombre del artículo; «/c/…» categoría; «/m/…» marca; «/?q=…» búsqueda.
create or replace function public.nombre_ruta(p_ruta text)
returns text language sql stable set search_path = '' as $$
  select case
    when p_ruta = '/' then 'Inicio'
    when p_ruta like '/p/%' then coalesce((select p.nombre from public.productos p where p.sku = upper(split_part(p_ruta, '/', 3))), 'Artículo ' || split_part(p_ruta, '/', 3))
    when p_ruta like '/c/%' then 'Categoría: ' || coalesce((select c.nombre from public.categorias c where c.slug = split_part(split_part(p_ruta, '/', 3), '?', 1)), split_part(p_ruta, '/', 3))
    when p_ruta like '/m/%' then 'Marca: ' || coalesce((select m.nombre from public.marcas m where m.slug = split_part(split_part(p_ruta, '/', 3), '?', 1)), split_part(p_ruta, '/', 3))
    when p_ruta like '%?q=%' then 'Búsqueda: «' || replace(split_part(split_part(p_ruta, '?q=', 2), '&', 1), '+', ' ') || '»'
    when p_ruta like '/cartita%' then 'Cartita a Papá Noel'
    else p_ruta
  end
$$;

-- Lo que muestra el panel (sólo el personal).
create or replace function public.visitas_panel(p_dias integer default 7)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  hoy date := (now() at time zone 'America/Argentina/Cordoba')::date;
  desde timestamptz := ((hoy - (greatest(1, least(p_dias, 90)) - 1)) at time zone 'America/Argentina/Cordoba');
begin
  if not public.es_staff() then raise exception 'Sin permiso'; end if;
  return jsonb_build_object(
    'ahora', (select count(*) from public.visitas_sesiones where ultima > now() - interval '75 seconds'),
    'ahora_paginas', coalesce((
      select jsonb_agg(jsonb_build_object('ruta', ruta, 'nombre', public.nombre_ruta(ruta), 'n', n) order by n desc)
      from (select ruta, count(*) n from public.visitas_sesiones where ultima > now() - interval '75 seconds' group by ruta) x), '[]'::jsonb),
    'hoy', jsonb_build_object(
      'visitantes', (select count(*) from public.visitas_sesiones where (ultima at time zone 'America/Argentina/Cordoba')::date = hoy),
      'paginas', (select count(*) from public.visitas where (creado at time zone 'America/Argentina/Cordoba')::date = hoy),
      'celular', (select count(*) from public.visitas_sesiones where movil and (ultima at time zone 'America/Argentina/Cordoba')::date = hoy)),
    'dias', coalesce((
      select jsonb_agg(jsonb_build_object('dia', g.d::date, 'visitantes', coalesce(v.visitantes, 0), 'paginas', coalesce(v.paginas, 0)) order by g.d)
      from generate_series(hoy - (greatest(1, least(p_dias, 90)) - 1), hoy, interval '1 day') g(d)
      left join (
        select (creado at time zone 'America/Argentina/Cordoba')::date dia, count(distinct sesion) visitantes, count(*) paginas
        from public.visitas where creado >= desde group by 1) v on v.dia = g.d::date), '[]'::jsonb),
    'mas_vistos', coalesce((
      select jsonb_agg(jsonb_build_object('ruta', ruta, 'nombre', public.nombre_ruta(ruta), 'n', n) order by n desc)
      from (select ruta, count(*) n from public.visitas where creado >= desde and ruta like '/p/%' group by ruta order by n desc limit 15) x), '[]'::jsonb),
    'paginas', coalesce((
      select jsonb_agg(jsonb_build_object('ruta', ruta, 'nombre', public.nombre_ruta(ruta), 'n', n) order by n desc)
      from (select ruta, count(*) n from public.visitas where creado >= desde and ruta not like '/p/%' group by ruta order by n desc limit 15) x), '[]'::jsonb),
    'origenes', coalesce((
      select jsonb_agg(jsonb_build_object('origen', origen, 'n', n) order by n desc)
      from (select coalesce(origen, 'directo') origen, count(*) n from public.visitas_sesiones where primera >= desde group by 1 order by n desc limit 8) x), '[]'::jsonb)
  );
end $$;
revoke all on function public.visitas_panel(integer) from public, anon;
grant execute on function public.visitas_panel(integer) to authenticated;

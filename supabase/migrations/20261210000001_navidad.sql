-- Navidad: temporada con fechas, aviso editable para la web y "Cartita para Papá Noel"
-- (para saber qué piden, sobre todo lo que no hay en el local, y pedirlo al proveedor).

-- ------------------------------------------------------------------ temporada y aviso
-- temporada: { "navidad": { "modo": "auto" | "si" | "no", "desde": "12-01", "hasta": "12-26" } }
-- aviso_web: { "texto": "…", "desde": "2026-12-20", "hasta": "2026-12-31" }  (fechas opcionales)
insert into public.config (clave, valor, descripcion) values
  ('temporada', '{"navidad": {"modo": "auto", "desde": "12-01", "hasta": "12-26"}}', 'Decoración de la web por temporada'),
  ('aviso_web', '{"texto": "", "desde": null, "hasta": null}', 'Aviso arriba de la web (horarios de fiestas, etc.)')
on conflict (clave) do nothing;

-- Lo que la web pública puede leer de la configuración (solo estas dos claves)
create or replace view public.v_web with (security_barrier = true) as
select
  (select valor from public.config where clave = 'temporada') as temporada,
  (select valor from public.config where clave = 'aviso_web') as aviso;
grant select on public.v_web to anon, authenticated;

-- El personal (no solo el admin) puede cambiar la temporada y el aviso
create or replace function public.guardar_web(p_temporada jsonb, p_aviso jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_modo text := p_temporada #>> '{navidad,modo}';
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if v_modo is null or v_modo not in ('auto', 'si', 'no')
     or coalesce(p_temporada #>> '{navidad,desde}', '') !~ '^\d{2}-\d{2}$'
     or coalesce(p_temporada #>> '{navidad,hasta}', '') !~ '^\d{2}-\d{2}$' then
    raise exception 'Temporada inválida' using errcode = '22023';
  end if;
  if char_length(coalesce(p_aviso ->> 'texto', '')) > 160 then
    raise exception 'El aviso puede tener hasta 160 letras' using errcode = '22023';
  end if;
  update public.config set valor = jsonb_build_object('navidad', p_temporada -> 'navidad') where clave = 'temporada';
  update public.config set valor = jsonb_build_object(
      'texto', btrim(coalesce(p_aviso ->> 'texto', '')),
      'desde', nullif(p_aviso ->> 'desde', '')::date,
      'hasta', nullif(p_aviso ->> 'hasta', '')::date)
   where clave = 'aviso_web';
end $$;

-- ------------------------------------------------------------------ cartitas
-- Se guardan solo los deseos: ni el nombre ni la edad del chico (quedan en la imagen, en el
-- teléfono de la familia).
create table public.cartitas (
  id      bigint generated always as identity primary key,
  deseos  jsonb not null,            -- [{"sku": "PB-000123"} | {"texto": "una bici roja"}]
  creada  timestamptz not null default now()
);
create index cartitas_creada on public.cartitas (creada desc);
alter table public.cartitas enable row level security;
revoke all on public.cartitas from anon, authenticated;
create policy cartitas_staff on public.cartitas for select to authenticated using (public.es_staff());
grant select on public.cartitas to authenticated;

create or replace function public.enviar_cartita(p_deseos jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_deseos jsonb;
begin
  -- hasta 5 deseos: artículos publicados o textos cortos
  select coalesce(jsonb_agg(d), '[]'::jsonb) into v_deseos
    from (
      select case when x ? 'sku' then jsonb_build_object('sku', upper(x ->> 'sku'))
                  else jsonb_build_object('texto', left(btrim(regexp_replace(x ->> 'texto', '\s+', ' ', 'g')), 80)) end as d
        from jsonb_array_elements(case when jsonb_typeof(p_deseos) = 'array' then p_deseos else '[]'::jsonb end) x
       where jsonb_typeof(x) = 'object'
         and ((x ? 'sku' and exists (select 1 from public.productos p where p.sku = upper(x ->> 'sku') and p.estado = 'publicado'))
          or (not x ? 'sku' and char_length(btrim(coalesce(x ->> 'texto', ''))) between 2 and 80))
       limit 5
    ) s;
  if jsonb_array_length(v_deseos) = 0 then
    raise exception 'La cartita no tiene deseos' using errcode = '22023';
  end if;
  insert into public.cartitas (deseos) values (v_deseos);
end $$;
revoke all on function public.enviar_cartita(jsonb) from public;
grant execute on function public.enviar_cartita(jsonb) to anon, authenticated;

-- Para el panel: lo que piden y no está en el catálogo (para pedirlo al proveedor) y los
-- artículos del local más pedidos.
create or replace function public.resumen_cartitas(p_dias integer default 60)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return (
    with c as (select * from public.cartitas where creada >= now() - make_interval(days => greatest(p_dias, 1))),
    d as (select x from c, jsonb_array_elements(c.deseos) x)
    select jsonb_build_object(
      'total', (select count(*) from c),
      'textos', coalesce((
        select jsonb_agg(t order by t.veces desc, t.texto) from (
          select lower(d.x ->> 'texto') as texto, count(*)::int as veces
            from d where d.x ? 'texto'
           group by 1 order by 2 desc, 1 limit 80) t), '[]'::jsonb),
      'articulos', coalesce((
        select jsonb_agg(a order by a.veces desc) from (
          select p.id, p.sku, p.nombre, img.ruta_thumb, count(*)::int as veces
            from d join public.productos p on p.sku = d.x ->> 'sku'
            left join lateral (select i.ruta_thumb from public.imagenes i where i.producto_id = p.id order by i.orden, i.creado limit 1) img on true
           group by p.id, p.sku, p.nombre, img.ruta_thumb
           order by count(*) desc limit 30) a), '[]'::jsonb)
    )
  );
end $$;
revoke all on function public.resumen_cartitas(integer) from public, anon;
grant execute on function public.resumen_cartitas(integer) to authenticated;

-- =====================================================================
-- Registro de eventos: errores, avisos y lo que pasa solo (además del Historial, que guarda los
-- cambios en los datos). Lo escriben el panel, la tienda, el servidor y los procesos automáticos;
-- lo lee solo el administrador en «Registro de eventos».
-- =====================================================================

create table public.registro (
  id          bigint generated always as identity primary key,
  fecha       timestamptz not null default now(),
  nivel       text not null check (nivel in ('error', 'aviso', 'info')),
  origen      text not null check (origen in ('panel', 'tienda', 'servidor', 'automatico')),
  evento      text not null,             -- qué tipo de cosa: aviso, error_programa, dyg, cache_tienda, backup…
  mensaje     text not null,
  pantalla    text,                      -- dónde estaba (dirección)
  usuario_id  uuid,
  usuario     text,
  dispositivo text,                      -- celular o PC, navegador, ancho de pantalla
  version     text,                      -- versión del sistema publicada
  detalle     jsonb                      -- lo técnico: error completo, datos del pedido, etc.
);
create index registro_fecha on public.registro (fecha desc);
create index registro_nivel_fecha on public.registro (nivel, fecha desc);
alter table public.registro enable row level security;
create policy registro_leer on public.registro for select to authenticated using (public.es_admin());
revoke all on public.registro from anon, authenticated;
grant select on public.registro to authenticated;
-- (y la tabla de la versión del catálogo: solo por sus funciones)
revoke all on public.version_catalogo from anon, authenticated;

-- Escribir: el personal, todo; sin sesión (la tienda, el servidor de la tienda), solo errores y avisos
-- y con un tope por hora para que nadie lo pueda llenar.
create function public.registrar_evento(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_staff  boolean := public.es_staff();
  v_nivel  text := coalesce(p ->> 'nivel', 'info');
  v_origen text := coalesce(p ->> 'origen', '');
  v_det    jsonb := p -> 'detalle';
begin
  if v_nivel not in ('error', 'aviso', 'info') or v_origen not in ('panel', 'tienda', 'servidor', 'automatico') then
    return;
  end if;
  if not v_staff then
    if v_origen not in ('tienda', 'servidor') or v_nivel = 'info' then return; end if;
    if (select count(*) from public.registro where usuario_id is null and fecha > now() - interval '1 hour') >= 120 then
      return;
    end if;
  end if;
  if v_det is not null and octet_length(v_det::text) > 20000 then
    v_det := jsonb_build_object('recortado', left(v_det::text, 20000));
  end if;
  insert into public.registro (nivel, origen, evento, mensaje, pantalla, usuario_id, usuario, dispositivo, version, detalle)
  values (
    v_nivel, v_origen,
    left(coalesce(nullif(btrim(p ->> 'evento'), ''), 'otro'), 60),
    left(coalesce(nullif(btrim(p ->> 'mensaje'), ''), '(sin mensaje)'), 2000),
    left(p ->> 'pantalla', 300),
    case when v_staff then auth.uid() end,
    case when v_staff then (select coalesce(nullif(pe.nombre, ''), pe.email) from public.perfiles pe where pe.id = auth.uid()) end,
    left(p ->> 'dispositivo', 200),
    left(p ->> 'version', 40),
    v_det);
  -- se guarda medio año
  if random() < 0.01 then
    delete from public.registro where fecha < now() - interval '180 days';
  end if;
end $$;
revoke all on function public.registrar_evento(jsonb) from public;
grant execute on function public.registrar_evento(jsonb) to anon, authenticated;

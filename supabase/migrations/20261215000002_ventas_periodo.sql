-- Ventas de un período (desde/hasta, hora argentina): el resumen por forma de pago y por día, los
-- artículos vendidos con la cantidad, y el detalle de cada venta. Para la pantalla «Ventas» y la
-- descarga en Excel. ventas_del_dia() queda como un período de un solo día.

create or replace function public.ventas_periodo(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_desde date := coalesce(p_desde, (now() at time zone 'America/Argentina/Buenos_Aires')::date);
  v_hasta date := coalesce(p_hasta, v_desde);
begin
  if not public.es_staff() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if v_hasta < v_desde then
    raise exception 'La fecha «hasta» es anterior a «desde»' using errcode = '22023';
  end if;
  if v_hasta - v_desde > 400 then
    raise exception 'Elegí un período de hasta un año' using errcode = '22023';
  end if;
  return (
    with v as (
      select *, (fecha at time zone 'America/Argentina/Buenos_Aires')::date as dia from public.ventas
       where fecha >= (v_desde::timestamp at time zone 'America/Argentina/Buenos_Aires')
         and fecha <  ((v_hasta + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
    ),
    validas as (select * from v where not anulada),
    items as (
      select i.* from public.venta_items i join validas on validas.id = i.venta_id
    )
    select jsonb_build_object(
      'desde', v_desde, 'hasta', v_hasta,
      'cantidad', (select count(*) from validas),
      'total', coalesce((select sum(total) from validas), 0),
      'unidades', coalesce((select sum(cantidad) from items), 0),
      'por_forma', coalesce((
        select jsonb_agg(jsonb_build_object('forma_pago', forma_pago, 'cantidad', n, 'total', t) order by t desc)
          from (select forma_pago, count(*) as n, sum(total) as t from validas group by forma_pago) f), '[]'::jsonb),
      'por_dia', coalesce((
        select jsonb_agg(jsonb_build_object('dia', dia, 'cantidad', n, 'total', t) order by dia)
          from (select dia, count(*) as n, sum(total) as t from validas group by dia) d), '[]'::jsonb),
      'articulos', coalesce((
        select jsonb_agg(jsonb_build_object('nombre', nombre, 'sku', sku, 'cantidad', c, 'total', t) order by c desc, t desc)
          from (select coalesce(max(i.sku), '') as sku, max(i.nombre) as nombre, sum(i.cantidad) as c, sum(i.precio * i.cantidad) as t
                  from items i group by coalesce(i.producto_id::text, 'varios:' || upper(i.nombre))) a), '[]'::jsonb),
      'ventas', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', v.id, 'fecha', v.fecha, 'forma_pago', v.forma_pago, 'recargo', v.recargo, 'cuotas', v.cuotas,
                 'subtotal', v.subtotal, 'total', v.total, 'anulada', v.anulada,
                 'quien', coalesce(pe.nombre, pe.email),
                 'items', (select jsonb_agg(jsonb_build_object('nombre', i.nombre, 'sku', i.sku, 'precio', i.precio, 'cantidad', i.cantidad) order by i.id)
                             from public.venta_items i where i.venta_id = v.id))
               order by v.fecha desc)
          from v left join public.perfiles pe on pe.id = v.usuario_id), '[]'::jsonb)
    )
  );
end $$;

revoke all on function public.ventas_periodo(date, date) from public, anon;
grant execute on function public.ventas_periodo(date, date) to authenticated;

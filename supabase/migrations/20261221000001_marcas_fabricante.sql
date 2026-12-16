-- La web de Coronel no tiene marca: tiene «fabricante», que a veces es la marca (BESTWAY, JACTANS)
-- y a veces el importador («SBG» = Sebigus) o el mismo Coronel. Lo que la persona elige para cada
-- fabricante (una marca nuestra, o sin marca) se recuerda acá y no se vuelve a preguntar.
-- fabricante: la clave de comparación (sin mayúsculas, tildes, espacios ni signos: «sbg», «juegosyuyu»).
create table public.marcas_fabricante (
  proveedor_id  smallint not null references public.proveedores(id) on delete cascade,
  fabricante    text not null check (fabricante ~ '^[a-z0-9ñ]{2,80}$'),
  marca_id      integer references public.marcas(id) on delete cascade,   -- null = sin marca
  actualizado   timestamptz not null default now(),
  primary key (proveedor_id, fabricante)
);
alter table public.marcas_fabricante enable row level security;
revoke all on public.marcas_fabricante from anon;
grant select, insert, update, delete on public.marcas_fabricante to authenticated;
create policy marcas_fabricante_staff on public.marcas_fabricante for all to authenticated
  using (public.es_staff()) with check (public.es_staff());

-- «SBG» en Coronel es Sebigus (lo eligió la dueña), si las dos cosas existen
insert into public.marcas_fabricante (proveedor_id, fabricante, marca_id)
select p.id, 'sbg', m.id
  from public.proveedores p, public.marcas m
 where p.nombre ilike '%coronel%' and public.normalizar(m.nombre) = 'sebigus'
on conflict do nothing;

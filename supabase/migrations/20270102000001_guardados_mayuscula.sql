-- Guardados: el cliente, la nota y lo que no tiene código quedan siempre en mayúscula, como los
-- nombres de los artículos, los escriba como los escriba quien los carga. Va en la base para que
-- valga también para lo que llega desde Cobrar.
create function public.guardados_mayuscula()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.nombre := upper(new.nombre);
  if tg_table_name = 'guardados' then
    new.nota := upper(new.nota);
  end if;
  return new;
end $$;

create trigger mayuscula before insert or update on public.guardados
  for each row execute function public.guardados_mayuscula();
create trigger mayuscula before insert or update on public.guardado_items
  for each row execute function public.guardados_mayuscula();

-- Lo que ya estaba cargado
update public.guardados set nombre = upper(nombre), nota = upper(nota)
 where nombre <> upper(nombre) or nota <> upper(nota);
update public.guardado_items set nombre = upper(nombre) where nombre <> upper(nombre);

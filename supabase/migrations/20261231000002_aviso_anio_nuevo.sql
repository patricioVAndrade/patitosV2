-- Pedido de Patricio (30/12/2026): el aviso de la web dice los horarios del 31, el 1 y el 2.
-- Se apaga solo después del 6 de enero, como el de Reyes. Si ya lo cambiaron desde el panel, no se toca.
update public.config
   set valor = jsonb_build_object(
         'texto', 'Jueves 31: 9.30 a 13 y 17 a 19. Viernes 1: cerrado. Sábado 2: 10.30 a 12.30 y 18 a 20.30. Después, hasta Reyes: 9 a 13 y 17.30 a 21.30.',
         'desde', null,
         'hasta', '2027-01-06')
 where clave = 'aviso_web'
   and valor ->> 'texto' ilike 'la semana de reyes%';

-- Pedido de Patricio (29/12/2026): el aviso de la semana de Navidad pasa a ser el de Reyes, con el
-- mismo horario, y se apaga solo después del 6 de enero. Si ya lo cambiaron desde el panel, no se toca.
update public.config
   set valor = jsonb_build_object(
         'texto', 'La semana de Reyes abierto de 9 a 13 y de 17.30 a 21.30. ¡Felices Reyes!',
         'desde', null,
         'hasta', '2027-01-06')
 where clave = 'aviso_web'
   and valor ->> 'texto' ilike '%semana de navidad%';

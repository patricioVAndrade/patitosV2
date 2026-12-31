# Arquitectura

## Principios

1. **La base de datos manda.** Las reglas que no se pueden romper viven en Postgres como restricciones, permisos (RLS) y funciones transaccionales. Por ejemplo: códigos únicos, precios ≥ 0, un SKU que nunca cambia, quién puede ver costos. Si mañana se suma una app de caja o un script, las reglas siguen valiendo.
2. **Nada atado a un proveedor.** Next.js corre como servidor Node estándar (`output: "standalone"`) y Supabase es Postgres puro. Se puede mudar el hosting o la base sin reescribir.
3. **Cambios rápidos pero seguros.** Las migraciones están versionadas en git y cada cambio se prueba automáticamente: tipos, permisos, flujo completo en navegador. Se aplica primero a un proyecto de prueba y recién después a producción.
4. **Todo cambio deja rastro.** El historial lo llenan triggers de la base, así que es imposible "olvidarse" de registrar algo.

## Capas

```
Clientes ──► www.patitosbebe.com.ar ──┐
Personal ──► admin.patitosbebe.com.ar ┤  (opcional: Cloudflare Access delante)
                                      ▼
            Next.js en Cloudflare Workers (un solo Worker; next.config.ts separa por dominio)
              ├─ Catálogo público: Server Components → vistas v_catalogo / v_producto (solo lectura, anónimo)
              └─ Panel (solo en admin.*): app en el navegador → Supabase con la sesión del usuario (RLS) + RPC
                                    │
Supabase ────────────────────────────┤
  ├─ Postgres: tablas, RLS, triggers (historial, precios), funciones (guardar_producto, buscar_codigo…)
  ├─ Auth: Google → perfil "pendiente" → admin aprueba
  └─ Storage: bucket "productos" (WebP comprimido en el celular, caché 1 año; la grande con marca de agua, «-m.webp»)
              bucket "originales" (privado, solo personal: la grande sin marca, mismo nombre)
```

## Modelo de datos

```
productos ─┬─< codigos            (barras / proveedor / legado: todos encuentran el mismo artículo)
  │ sku    ├─< imagenes           (varias, ordenadas; la primera es la principal)
  │        ├─< producto_etiquetas >─ etiquetas   (campañas: Día del Niño, Navidad…)
  │        ├─1 productos_privado  (costo: lo ve el personal, nunca el público)
  │        ├─< notas_articulo     (internas del personal, como tickets: se toman y se resuelven)
  │        ├─< historial_precios  (cada cambio de precio, con el ajuste masivo que lo causó)
  │        └─< movimientos_stock  (etapa 2)
  ├─> categorias
  ├─> marcas          ← aumentos masivos por marca (etapa 3)
  └─> proveedores     ← aumentos por proveedor; lista_proveedores = 23.000 artículos para autocompletar

perfiles (rol: empleado | admin · estado: pendiente | activo | bloqueado)
historial (quién, qué tabla, qué cambió: antes → ahora)
ajustes_precio (registro de cada aumento masivo, con criterio y %; permite revertir)
ubicaciones (Local, Depósito… para stock por lugar)
config (margen, redondeo, admins iniciales)
```

**Identidad del artículo**: el `sku` (PB-000123) lo genera la base y no cambia nunca, ni aunque se intente. La URL pública usa el SKU (`/p/PB-000123/nombre`); si cambia el nombre, el link viejo redirige.

## Seguridad (tres capas)

| Capa | Qué hace |
|---|---|
| **RLS en Postgres** (la que importa) | El público no lee tablas: solo las vistas `v_catalogo` y `v_producto`, que muestran lo publicado y sin costos. Un usuario *pendiente* o *bloqueado* no puede nada. El personal (empleado o admin) ve costos y listas de proveedores. Solo el admin ve el historial, administra usuarios y borra definitivamente. Siempre queda al menos un admin. Una foto compartida entre artículos (duplicados) solo se borra del storage cuando ya no la usa nadie (`fotos_sin_uso`). |
| **Dominios separados** | En `www` el panel, el login y `/auth` responden 404; viven solo en `admin.`. Las cookies de sesión son del subdominio `admin` y nunca viajan al público. Opcional: Cloudflare Access delante de `admin.` (docs/CLOUDFLARE.md). |
| **Panel** | `GuardiaPanel` exige sesión y perfil activo antes de mostrar nada. Igual, sin RLS no habría datos que mostrar. |
| **Interfaz** | Oculta botones según el rol (`src/lib/permisos.ts`). Es solo comodidad: no es seguridad. |

Las vistas públicas son *security definer* a propósito: el linter de Supabase las va a marcar, pero filtran por `estado = 'publicado'` y exponen solo columnas seguras.

Las pruebas de `supabase/tests/*.test.sql` verifican todo esto en cada cambio.

## Estructura del código

```
src/
  app/
    (tienda)/            catálogo público: inicio, /c/[categoría], /p/[sku]/[slug]
    panel/               panel (protegido): inicio+escaneo, articulos, masiva, historial, usuarios
    ingresar/ auth/      login con Google (PKCE), callback, salir
    api/catalogo/        "ver más" del catálogo
  componentes/
    tienda/  panel/  ui/
  lib/
    supabase/            clientes (navegador / servidor / público) y tipos de la base
    catalogo.ts          consultas del catálogo público
    imagenes.ts          compresión y subida de fotos
    validacion.ts        reglas del formulario (zod)
    permisos.ts formato.ts errores.ts negocio.ts env.ts sesion.ts
supabase/
  migrations/            ÚNICA fuente de verdad del esquema (nunca editar las ya aplicadas)
  tests/                 pruebas de permisos en SQL
herramientas/            migración desde el sistema viejo (Python)
e2e/                     pruebas de punta a punta + Supabase de prueba sin Docker
```

## Cómo sumar un módulo (receta)

Ejemplo: **aumento de precios por marca**, que ya tiene la estructura creada.

1. **Migración** (`npm run db:nueva aumentos_por_marca`). Una función `ajustar_precios(criterio jsonb, porcentaje numeric, redondeo int, solo_vista boolean)` que:
   - verifica `es_staff()`;
   - con `solo_vista = true` devuelve la lista de artículos con precio actual → nuevo (para revisar antes de aplicar);
   - si se aplica, crea la fila en `ajustes_precio`, hace `set_config('patitos.ajuste_id', …)` y actualiza los precios. El trigger ya guarda cada cambio en `historial_precios`, vinculado al ajuste;
   - `revertir_ajuste(id)` vuelve cada precio al `precio_antes` de ese ajuste.
2. **Pruebas SQL**: un usuario pendiente no puede aplicar ajustes; el redondeo es correcto; revertir deja todo igual.
3. **Tipos**: `npm run db:tipos`.
4. **Pantalla**: `src/app/panel/precios/`. Se elige marca, proveedor o categoría, se pone el %, se ve la vista previa y se confirma.
5. **Prueba e2e** del flujo.
6. **PR** → CI en verde → merge → se aplica en *prueba* → se revisa → *produccion*.

## Lo que ya quedó preparado (sin implementar todavía)

| Futuro | Qué ya existe |
|---|---|
| **Stock real** (etapa 2) | `movimientos_stock` (ingreso / venta / ajuste / devolución / conteo / traslado; no se edita ni borra), `ubicaciones`, `productos.controla_stock`. Falta: la función `registrar_movimiento`, el cálculo de disponibilidad cuando `controla_stock` y las pantallas *Ingreso de mercadería* / *Venta rápida* / *Conteo*. |
| **Filtro por edad** en el catálogo | `edad_desde_meses`, `edad_hasta_meses` (ya se cargan en el editor). |
| **Campañas** (Día del Niño, Navidad) | `etiquetas` + `producto_etiquetas`; con `visible = true` se pueden mostrar como filtro público. |
| **Margen por artículo** y reportes | Costo en `productos_privado`; historial de precios. |
| **Etiquetas imprimibles** con código | SKU propio estable; los códigos están en `codigos`. |

## Decisiones (y por qué)

- **Next.js + React + TypeScript**: el ecosistema más usado, que ya conocés; páginas del servidor para Google y componentes interactivos para el panel en la misma app.
- **Cloudflare Workers** (adaptador OpenNext): el dominio ya estaba ahí; el panel queda estático (no gasta CPU) y el catálogo se genera en el servidor. Si algún día hay que mudarse, el mismo código corre en Node (`Dockerfile`).
- **Supabase**: Postgres real (sin lock-in), RLS, login con Google y almacenamiento en un solo servicio, con plan gratis suficiente para empezar.
- **Fotos comprimidas en el celular** y no en el servidor: el plan gratis no transforma imágenes, la subida es más rápida con mala señal y no se paga procesamiento.
- **Funciones RPC para operaciones compuestas** (`guardar_producto`): artículo + códigos + fotos + etiquetas + costo se guardan en una sola transacción. Si algo falla, no queda nada a medias.
- **Lector de códigos**: el nativo del navegador (Android) y, si no existe (iPhone/PC), ZXing en WebAssembly servido desde el propio sitio. No hace falta lectora física ni Python en el celular; una lectora USB también funciona porque se comporta como un teclado.
- **No** se hizo facturación ni carrito: la facturación electrónica conviene integrarla con un sistema que ya exista, y el carrito recién tiene sentido con stock confiable.

## Funciones agregadas después

| Función | Dónde |
|---|---|
| Búsqueda que perdona errores | `buscar_catalogo()` (pg_trgm contra el vocabulario del catálogo; exactos primero) |
| Páginas por marca | vista pública `v_marcas`, ruta `/m/[slug]` |
| Armá tu consulta | solo en el navegador del cliente (`src/lib/tienda/consulta.ts`), sin datos en el servidor |
| Aumentos de precio | `ajustar_precios()` / `revertir_ajuste()`, detalle en `ajustes_detalle` |
| Verificar existencia y Datos que faltan | tabla `revisiones` (no toca la fecha del artículo), `pendientes_revision()`, `datos_faltantes()` |
| Marcas | `SelectorMarca.tsx` (solo marcas existentes; sugiere la parecida), `src/lib/parecidos.ts` (distancia de edición y palabras en común, también agrupa los pedidos de las cartitas), `unir_marcas()`; pantalla `/panel/marcas` |
| Verificar repetidos | `posibles_repetidos()`, `fotos_parecidas()` (huella dHash de 256 bits en `imagenes.huella`), `pares_repetidos()`, `unir_productos()`; el link del unido redirige con `redireccion_producto()` |
| Consultar y Cobrar | `src/app/panel/consultar` (cámara continua `CamaraContinua.tsx`, frontal por defecto, no repite el mismo código por 4 s; Wake Lock) y `src/app/panel/cobrar` (`/panel/mostrador` redirige), con `FichaPrecio.tsx` compartida: `consulta_mostrador()` (precio real, nunca el costo; anota `codigos_no_encontrados`), cuenta en localStorage (`src/lib/mostrador.ts`, con `useLectorTeclado` para lectores que escriben como teclado), `registrar_venta()` calcula el total con el recargo de `formas_pago`; `ventas` / `venta_items` guardan el precio del momento; `anular_venta()`, `ventas_del_dia()` y `ventas_periodo()` (hora argentina, hasta 400 días; la pantalla Ventas lo baja a Excel con `src/lib/excel.ts`, write-excel-file). En tablet/PC Cobrar va en dos columnas con atajos de teclado; `useLectorTeclado` reconoce el lector por la velocidad aunque el cursor esté en otro campo |
| Aviso de salir sin guardar | `useSalidaSinGuardar.tsx` (links, «atrás» con un paso extra en el historial, salir de la sesión, cerrar la pestaña) y `src/lib/cambiosFicha.ts` (`cambiosDeFicha()`: qué cambió y cómo se dice). En `EditorProducto`, un campo nuevo hay que sumarlo a `ficha` para que lo avise; antes de un `router.push` desde el código, `salida.soltar()` |
| Filtros de Artículos | `src/lib/filtrosArticulos.ts` (qué filtros hay, cómo van en la dirección con `?f=`, qué se puede combinar y `conFiltros()`, que los suma a la consulta) y `FiltrosArticulos.tsx` (la hoja). Un dato más para «con / sin» = un elemento más en `DATOS` y su condición en `conFiltros()`. Con algún filtro y sin elegir estado, los archivados quedan afuera (como los números del Inicio). El costo se filtra sin traerlo |
| Códigos sin repetir | `codigos.codigo` es clave primaria. `src/lib/codigos.ts` dice de quién es un código y reconoce el mismo código de barras de 12 números o con un 0 adelante (`duenosDeCodigos()`, `asignarCodigo()`); lo usan la ficha, Escanear, Consultar, Cobrar y la revisión de la factura, que avisa antes de cargar |
| Mismo código en dos proveedores | `src/lib/codigoProveedor.ts`: `analizarConProveedor()` envuelve `analizar_factura()` y compara también el proveedor. Si el código es de otro, el renglón va a «Para confirmar»; lo elegido se guarda con el proveedor adelante («DYG-1234», porque en la base un código es de un solo artículo) y la próxima factura ya lo reconoce. Lo usan Cargar factura y Agregar por código |
| Fiados | `/panel/fiados`, `src/lib/fiados.ts` (nombres parecidos, avisos, teléfono para WhatsApp) y `PersonasFiado.tsx` (formulario y buscador, también en Cobrar). Tablas `fiado_personas` y `fiado_movimientos`: se leen siendo del personal y se escriben solo con `guardar_persona_fiado()`, `anotar_fiado()`, `pagar_fiado()`, `anular_movimiento_fiado()`, `archivar_persona_fiado()` y `posponer_aviso_fiado()`. El saldo se calcula de los movimientos (`fiados_lista()`); los pagos cubren primero lo más viejo. Días para avisar: `config.fiados` |
| Gift cards | `/panel/gift-cards`, `src/lib/giftcards/` (`disenos.ts`: un diseño más = un elemento más en la lista; `dibujar.ts`: canvas y PDF) y `src/lib/code128.ts`. `crear_gift_cards()` inventa el código («GC» + 8), `consultar_gift_card()` valida sin gastar, `anular_gift_card()`. `cobrar()` hace la venta con forma de pago, gift card, fiado o gift card + el resto, todo en una transacción (`registrar_venta()` la llama); `anular_venta()` devuelve la gift card a activa y saca el fiado. `ventas_periodo().caja`: lo que entró de verdad |
| Pagos de Mercado Pago | `/panel/mercado-pago` y su ruta `pagos/route.ts`: GET a `/v1/payments/search` con el secreto `MERCADOPAGO_ACCESS_TOKEN`, solo personal, sin guardar nada. `src/lib/mercadoPago.ts` deja solo lo recibido y los datos que se muestran. En las transferencias por CVU Mercado Pago no informa quién mandó |
| Navidad, Reyes y aviso | `config` claves `temporada` y `aviso_web`, leídas por la web con la vista `v_web` y guardadas con `guardar_web()` (personal); `src/lib/temporada.ts` decide con la fecha argentina (`temporadaDeHoy()`: una sola a la vez); `src/lib/tienda/web.ts` lo trae una vez por pedido; la clase `navidad` o `reyes` en la tienda activa el CSS. Cartitas: `enviar_cartita()` (anónima, solo deseos), `resumen_cartitas()` y `cartitas_detalle()` (personal, el segundo para el Excel), imagen en `src/lib/imagenCartita.ts` |
| Marca de agua | `src/lib/imagenes.ts` (`comprimirFoto` genera la grande con el logo, `subirFoto` sube la original a «originales», `urlOriginal` la baja para compartir, `marcarFotoExistente` para las viejas); `fotos_sin_marca()` y `marcar_foto()` en la base; pantalla `/panel/marca-agua` |
| Guardados para clientes | `/panel/guardados`, `FormGuardado.tsx`, `AvisoGuardado.tsx` y `src/lib/guardados.ts`. Tablas `guardados` y `guardado_items` (precio del momento): se leen siendo del personal y se escriben solo con `guardar_guardado()`, `cambiar_guardado()` y `actualizar_precios_guardado()` (`precio_fecha`: de cuándo es el precio); `guardados_lista()`, `guardados_resumen()` (Inicio) y `guardados_de_producto()` (aviso al escanear). En Cobrar, los renglones que vienen de un guardado llevan `guardado` en la cuenta (`cuenta.sumarGuardado()`); después de guardar la venta se cierra si se cobró entero (`guardadosEnCuenta()`). Fotos: `FotosGuardado.tsx`, JPEG de hasta 1200 px en el bucket privado `guardados`, rutas en `guardados.fotos` |
| Compartir y vista previa | `BotonCompartir` (tienda: solo el link, con `src/lib/compartir.ts`) y `CompartirImagen` (panel: imagen en canvas con `src/lib/imagenCompartir.ts`); la tarjeta Open Graph se guarda en Storage `tarjetas/<id>-<firma>.jpg`, la tabla `tarjetas` dice cuál está al día (`tarjetas_pendientes()`, `guardar_tarjetas()`) y `v_producto.tarjeta` la expone; metadatos en `src/lib/metadatos.ts` |
| Carteles de precio para la góndola | `/panel/gondola` y `src/lib/gondola.ts`: `componer()` ubica los textos y con eso se dibujan el PDF (jsPDF) y la vista previa (SVG); `armarHoja()` elige hoja parada o acostada según cuántos entran. La lista y los precios ya impresos (para avisar si cambian) quedan en el equipo (localStorage), no en la base |
| Controlar boleta | `/panel/controlar`, `ControlarBoleta.tsx` y `src/lib/control.ts` (faltantes, mensaje y planilla PDF). `cargar_factura()` devuelve `factura_id` y `guardar_renglones_factura()` guarda los renglones (`factura_renglones`). Un control (`controles` + `control_facturas`, puede juntar varias facturas) tiene una fila por lectura en `control_lecturas`: no se borran, se anulan, porque son la prueba. `control_leer()` (lector), `control_sumar()` (a mano o con falla; `ya_contada`: la falla se vio después de escanearlo y no suma otra), `control_asignar()` (código desconocido), `control_deshacer()`, `cambiar_control()`. Fotos en el bucket privado `controles`. Todavía no suma stock |
| Outlet | `/panel/outlet`, `FormOutlet.tsx`, `src/lib/outlet.ts` y la tienda en `/outlet` (vista `v_outlet`, sin costos). Tabla `outlet`: un código EAN-13 propio que empieza en 21, precio, falla, fotos y cantidad. `consulta_mostrador()` lo reconoce y `cobrar()` recibe `outlet_id` en el renglón; `venta_items.outlet_id` descuenta `vendidas` con un trigger y lo devuelve al anular. Las ventas de outlet no cuentan para la predicción |
| Pedido inteligente | `/panel/pedido` y `src/componentes/panel/pedido/`. La base junta los datos (`pedido_datos()`, `en_alza()`) y **la cuenta está en `src/lib/prediccion.ts`**, con el razonamiento arriba de todo y sus pruebas. `temporadas` tiene una fila por año (la siguiente se crea en el panel, en Temporadas), `temporada_reglas` qué categorías y palabras entran, `articulo_temporada` lo corregido a mano. `armar_pedido()` guarda lo sugerido al lado de lo pedido, y en `predicciones` lo que se esperaba de toda la temporada: con eso `temporada_balance()` muestra cómo anduvo y se corrige la próxima. Las ventas anteriores a Cobrar no existen: hasta tener un año, manda el ritmo de 90 días por el impulso de la temporada |
| Cargar desde factura | `src/lib/facturas/` lee el PDF en el navegador (pdf.js; el worker se copia a `public/pdfjs/` al instalar) y comprueba cantidad de renglones y total contra el pie; `analizar_factura()` dice existe / parecido / nuevo y sugiere categoría, marca y precio; `cargar_factura()` guarda todo junto; `facturas_cargadas` avisa si se repite. Fotos: `src/app/panel/factura/leer/route.ts` (solo personal) manda cada hoja a Workers AI (`env.AI`, binding en `wrangler.jsonc`, modelo `@cf/qwen/qwen3.8-27b`, 10.000 neuronas gratis por día ≈ unas 8 hojas) y `src/lib/facturas/foto.ts` arma la factura y la controla; fuera de Cloudflare la ruta responde 501. Las facturas reales no se suben al repositorio (tienen CUIT y costos) |
| Web de Coronel | `src/lib/proveedores/coronel.ts` consulta el servicio de Coronel **desde el navegador** (está en una IP con puerto: los Workers no pueden pedirle a una IP), sin usuario ni contraseña, sólo con el número de cliente, y de a un artículo (nunca se recorre su catálogo). Las fotos las baja `src/app/panel/proveedor/foto/route.ts` (solo personal, solo el host de fotos de Coronel, máx. 8 MB; necesita el flag `allow_custom_ports`). `vincular_proveedor()` guarda proveedor, código del proveedor, códigos de barras (sin sacárselos a otro artículo), modelos y marca; `crear_marcas()` crea las que eligió la persona reusando la que se escribe igual. `src/componentes/panel/CoronelFactura.tsx` tiene la parte de pantalla |
| Coronel: precios y vincular | `listaCoronel()` baja la lista completa (`/listaDePrecio`, una sola vez, ~4 MB); `src/lib/proveedores/cruce.ts` la cruza en el navegador con `articulos_para_proveedor()` (los de Coronel y los sin proveedor, con costo, códigos y huellas de fotos): por código, código de barras, nombre idéntico o parecido (palabras en común). `actualizar_costos()` guarda los costos elegidos y `precios_sugeridos()` calcula el precio de venta de muchos juntos. Las fotos de los candidatos se comparan con `huellaDeFoto()` (mismo recorte que las guardadas) contra las huellas del artículo |

# Patito's Bebé · Catálogo en vivo + panel de carga

Sistema nuevo, desde cero, que reemplaza al generador estático (`build.py` + GitHub Pages) y a la carga desde la PC.

- **Catálogo público** (`/`): se actualiza en el momento en que alguien carga u oculta algo. Tiene página propia por artículo (aparece en Google), búsqueda sin importar tildes, categorías, ofertas, novedades, agotados al final y botón de WhatsApp.
- **Panel del local** (`/panel`): pensado para el celular.
  - **Escanear** con la cámara o una lectora.
  - **Alta con fotos**: se comprimen en el celular a unos 20 + 90 KB. La foto grande de la página lleva el **logo como marca de agua** (al medio, 20%); la original sin marca queda en un bucket privado y es la que usan las imágenes para compartir y las vistas previas de los links. Las fotos cargadas antes se marcan en **Más → Marca de agua**.
  - **Autocompletar** desde las listas de proveedores.
  - **Carga masiva** a partir de varias fotos juntas.
  - **Cambios en lote**, **historial** de quién cambió qué y **usuarios con roles**.
- **Ingreso con Google**: la primera vez, el usuario queda *pendiente* hasta que un admin lo aprueba.

```
Next.js 16 + React 19 + TypeScript   →  app web (catálogo + panel), se aloja en cualquier lado
Supabase (Postgres + Auth + Storage) →  datos, login con Google, fotos
GitHub Actions                       →  pruebas automáticas, migraciones, backup diario
```

Arquitectura, decisiones y cómo sumar módulos: **[docs/ARQUITECTURA.md](docs/ARQUITECTURA.md)**.

---

## Puesta en marcha (una sola vez)

### 1. Supabase: dos proyectos (gratis)
Creá en <https://supabase.com> dos proyectos en la región **São Paulo**: `patitos-prueba` y `patitos` (producción). El plan gratis permite dos proyectos activos. Todo cambio se prueba primero en "prueba".

En cada proyecto:
1. **Aplicar el esquema.** Con la CLI: `npx supabase link --project-ref <ref>` y después `npx supabase db push`. También sirve pegar en el SQL Editor, en orden, los archivos de `supabase/migrations/`.
2. **Authentication → Sign In / Providers**:
   - **Desactivá Email**: solo se entra con Google.
   - **Dejá activado "Allow new users to sign up"**. Hace falta para el primer ingreso con Google; los usuarios nuevos quedan pendientes.
3. **Authentication → URL Configuration**:
   - *Site URL*: `https://admin.patitosbebe.com.ar`.
   - *Redirect URLs*: `https://admin.patitosbebe.com.ar/auth/callback` y `http://localhost:3000/auth/callback`.
4. **El admin inicial** es el mail de `config.emails_admin` (migración `…005_datos_iniciales.sql`: `pato08070@gmail.com`). Ese mail entra directo como admin.

### 2. Google (login)
1. En <https://console.cloud.google.com>: *APIs y servicios* → *Pantalla de consentimiento* (externa, con nombre "Patito's Bebé").
2. *Credenciales* → *Crear ID de cliente OAuth* → *Aplicación web*.
3. *URI de redireccionamiento autorizado*: `https://<ref>.supabase.co/auth/v1/callback`. Tenés que agregar uno por cada proyecto de Supabase.
4. Copiá el *Client ID* y el *Secret* en Supabase → *Authentication → Providers → Google*.

### 3. Migrar tus datos (desde tu PC con Windows)
```bat
cd herramientas
pip install -r requirements.txt
copy supabase.env.ejemplo supabase.env
:: completar supabase.env con la URL y la "service_role / secret key" (¡no se comparte!)

python migrar.py --excel "..\..\Lista_precios_estatico\stock_real.xlsx" ^
  --db "..\..\Gestion_Stock\productos_general.db" ^
  --fotos "..\..\Lista_precios_estatico\static\img" "..\..\ScrappingCoronel\resultados" ^
          "..\..\ScrappingPopeye\resultados" "..\..\ScrappingDyG\resultados" --prueba
```
En **PowerShell** el salto de línea es con `` ` `` en vez de `^`, o ponelo todo en una sola línea:
```powershell
python migrar.py --excel "C:\ruta\stock_real.xlsx" --db "C:\ruta\productos_general.db" --fotos "C:\ruta\static\img" --prueba
```
Tip: en el Explorador, clic derecho sobre el archivo → **Copiar como ruta de acceso** (o `Ctrl+Shift+C`) y pegalo después de `--excel`, `--db` o `--fotos`.

`--prueba` no sube nada: comprime las fotos en `salida_prueba/` y genera **`informe_migracion.csv`** con lo que conviene revisar (nombres repetidos, sin foto, costos de relleno, códigos corregidos). Si el resultado está bien, corré el mismo comando **sin** `--prueba`. Corrélo primero contra el proyecto de prueba y después contra producción. Se puede repetir sin duplicar artículos.

Qué hace la migración:
- Le da a cada artículo un **SKU propio** (PB-000001…). El código viejo queda asociado: escanearlo o buscarlo encuentra el artículo.
- Detecta la **marca** por el nombre: Duravit, Wabro, Filgo, Skora… (lista editable en `marcas_conocidas.txt`).
- Migra **solo los artículos publicados** (`estado = SI`): se arranca limpio. Con `--incluir-ocultos` trae también los ocultos.
- Asocia el **proveedor** (Coronel, Popeye, DyG) y guarda el **costo** aparte: lo ve el personal, nunca el público.
- Calcula el precio de venta: costo × 2, redondeado siempre para arriba para que termine en 500 o 000 (19.400 → 19.500, 19.600 → 20.000).
- Corrige los códigos tipo `74711.0`, los costos de relleno (0 o 1) y los costos mal leídos (`4.728` → 4728).
- Deja las fotos **cuadradas, con fondo blanco y centradas**, igual que las que se suben desde el celular.
- **No** sube las ≈23.000 líneas scrapeadas, salvo que agregues `--con-listas`. La base general se va a llenar con los scrapers nuevos.

### 4. Alojar la app en Cloudflare (donde ya tenés el dominio)
Catálogo en `www.patitosbebe.com.ar` y panel separado en **`admin.patitosbebe.com.ar`**. En el dominio público, el panel y el login no existen. Paso a paso, plan recomendado y la capa extra de **Cloudflare Access** sobre el panel: **[docs/CLOUDFLARE.md](docs/CLOUDFLARE.md)**.

Copiá tu logo y favicon a `public/logo.png` y `public/favicon.png`.

La app también corre sin cambios en cualquier servidor Node, con el `Dockerfile` incluido (Railway, Render, VPS), si algún día querés mudarla.

### 5. GitHub Actions (secrets)
| Secret | Para qué |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | Migraciones automáticas |
| `SUPABASE_REF_PRUEBA`, `SUPABASE_DB_PASSWORD_PRUEBA` | Base de prueba |
| `SUPABASE_REF_PRODUCCION`, `SUPABASE_DB_PASSWORD_PRODUCCION` | Base de producción |
| `SUPABASE_DB_URL_PRUEBA`, `SUPABASE_DB_URL_PRODUCCION` | Conexión por el *Session pooler* (Supabase → **Connect** → Session pooler → URI, con la contraseña). Si están, las migraciones las usan (GitHub no tiene IPv6). La de producción también hace el backup diario |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Que Supabase no pause el proyecto |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (+ variables `NEXT_PUBLIC_*`) | Publicar en Cloudflare (ver docs/CLOUDFLARE.md) |

---

## Trabajo diario

- **Empleados**: entran a `admin.patitosbebe.com.ar` desde el celular con Google. Las tareas principales:
  - **Escanear**: si el artículo existe, botones rápidos de *Disponible / Pocas / Agotado* y *Ocultar*. Si está en una lista de proveedor, se completa solo. Si no existe, *Crear nuevo* o *Asignar este código a un artículo existente*.
  - **Código en la ficha**: con el artículo abierto alcanza con pasar el lector: el código se agrega solo, la pantalla baja hasta mostrarlo y aparece *Guardar cambios*. Si ya es de otro artículo, avisa de cuál. El código queda asignado aunque el artículo se agote; para volver a imprimirlo, *Más → Etiquetas → Artículos con código generado* (la lista de todos los que tienen código creado por el sistema). A los que no traen código de barras, *Generar código* en la ficha les crea uno y ya aparecen en esa lista.
  - **Filtros en Artículos**: el botón *Filtros* abre una lista donde se combinan todos: con o sin foto, código de barras, precio, costo, marca…; estado, disponibilidad, categoría, marca y proveedor (varios a la vez, o todos menos esos), precio, fecha de carga y de último cambio, y el orden. Cada filtro puesto queda como cartelito arriba de la lista y se saca con un toque.
  - **Salir sin guardar**: si en la ficha se cambió algo y se va para atrás o a otra pantalla, pregunta antes y muestra qué se cambió («Precio Venta: $ 1.500 → $ 2.000»). Al cerrar la pestaña o recargar sale el cartel del navegador, que no permite mostrar el detalle.
  - **Modo continuo**: escanear → foto → publicar → vuelve a abrir la cámara.
  - **Carga Masiva**: elegir varias fotos, escribir los nombres (Enter pasa al siguiente) y *Publicar todos*.
- **Roles**:
  - **Empleado**: todo el trabajo diario, incluidos costos, precios y cambios en lote.
  - **Admin (vos)**: además ve el **historial**, aprueba **usuarios** y puede **eliminar definitivamente**.
  - Los empleados *ocultan* o *archivan*, que se puede deshacer.
- **Duplicar**: en el editor, para el mismo artículo en otro color o modelo. Copia datos y fotos; la foto no ocupa espacio de más.
- **Colores / modelos**: campo de texto libre opcional ("rojo, azul", "modelos surtidos"). Se muestra en la ficha y entra en la búsqueda. Si un mismo artículo tiene un código por color, se cargan todos los códigos en el mismo artículo.
- **¿Ya está cargado?**: al escribir el nombre o elegir la foto, el editor y la carga masiva avisan si hay otro artículo con un nombre casi igual (con los mismos números: 9″ ≠ 11″) o con una foto casi igual.
- **Compartir**: en el editor, arma una imagen para historias de Instagram, estados de WhatsApp o publicaciones.
- **Más** (en el celular) tiene las herramientas:
  - **Verificar Existencia de artículos**: artículos que nadie tocó en un tiempo, con botones *Sí hay / Pocas / Agotado / Ocultar*. **Datos que faltan** es una sección aparte (sin foto, sin precio, sin marca…).
  - **Marcas**: la marca de un artículo se elige de la lista (no se escribe), así no quedan repetidas escritas distinto. Las nuevas se cargan ahí; avisa las que parecen la misma (Sebigus / Sabigus / SBG) y las une (los artículos pasan a la que queda).
  - **Cargar desde factura**: *Subir Foto de las facturas* o *Subir PDF de la factura*. El PDF de un proveedor conocido (por ahora, Coronel) y se lee en el navegador, sin IA y sin guardar el archivo. Lo que ya está se reconoce por el código del proveedor (Codtex+Codnum); lo nuevo se crea **oculto y sin foto**, con categoría, marca y precio sugeridos; y avisa si cambió algún costo. Un PDF de otro proveedor se lee como si fuera foto. Para leer otro proveedor sin IA: un archivo como `src/lib/facturas/coronel.ts`. **Con foto** (cualquier proveedor, hasta 4 hojas): la lee una IA de Cloudflare Workers AI (Qwen 3.8, cupo gratis diario de la cuenta; la foto no se guarda), se elige el proveedor y sigue la misma revisión. Controla cantidad × precio = total en cada renglón y la suma contra el pie, y guarda los códigos de barras si la factura los trae (así Consultar y Cobrar los reconocen). **Facturas de Coronel**: además busca cada artículo en la web de Coronel y trae el costo de lista (sin el descuento de la oferta; venta = ×2 sugerido), el código de barras de cada modelo, los modelos, la marca (Coronel no da la marca sino el fabricante o importador: si es una de las nuestras se usa; los que importa el mismo Coronel quedan sin marca; si es uno nuevo se pregunta —crearla sólo se sugiere si el nombre aparece en el del artículo— y lo elegido se recuerda en `marcas_fabricante`; a los que tienen otra marca no se les cambia salvo que se elija) y las fotos a los que no tienen; queda Coronel como proveedor. Lo que no aparece por código se puede buscar por nombre, y al final se listan los que no se encontraron.
  - **Fotos nuevas en Coronel**: una vez por día, al abrir el Inicio, el panel busca en la web de Coronel los artículos sin foto que tienen su código y avisa «Coronel tiene foto para N artículos que no tienen». La lista (Coronel → Fotos nuevas, o el aviso) muestra las fotos y lleva al artículo para copiarlas y pegarlas; «No la quiero» deja de avisar. Corre en el navegador porque el servicio de Coronel está en una IP que Cloudflare no puede pedir.
  - **Coronel: precios y vincular** (en Más): trae la lista de precios completa de Coronel (la de su panel de clientes, ~18.000 artículos en un segundo, precio de lista sin el descuento de las ofertas) y la compara con nuestros artículos. *Precios*: los de Coronel cuyo costo cambió (con el % y, si se elige, el precio de venta sugerido) para actualizar los tildados, y los que ya no están en la lista (no se actualizan). *Vincular*: los que no tienen proveedor y están en la lista — seguros (mismo código de barras, mismo código de Coronel o nombre idéntico) y para confirmar (nombre parecido; si el artículo tiene foto se compara con la de Coronel y avisa «la foto coincide»). Al vincular quedan con Coronel de proveedor, su código, los códigos de barras de cada modelo, la marca si ya la tenemos y la foto si no tenían.
  - **Controlar boleta**: lo que llega se escanea contra la factura cargada (código de barras o el del proveedor; si el código no lo conoce nadie, se elige de la boleta y queda guardado). Lleva la cuenta por artículo, deja anotar cajas, fotos (privadas) y unidades con falla, y si falta algo arma la **planilla de reclamo** en PDF con el registro de cada lectura (hora y quién) y el mensaje para el proveedor, con el aviso de los 10 días. Las facturas cargadas antes de esta función no tienen los renglones guardados: hay que volver a cargarlas para controlarlas.
  - **Outlet**: unidades con alguna falla, más baratas. No es otro artículo: es el mismo, con su cantidad, su precio y una **etiqueta con código propio que se pega encima del original**, así en Cobrar se escanea una sola vez. En la web salen en `/outlet` con la foto y el texto de la falla.
  - **Pedido inteligente**: qué pedir, cuánto y cuándo. Por temporada (Vuelta al cole, Verano, Día del Niño…) o lo de siempre, con el porqué de cada número; *En alza* (lo que crece, lo que está de moda, lo que piden y quién lo tiene), *Temporadas* (fechas, qué entra y cómo anduvo la última) y los pedidos armados para copiar. No pide nada solo ni entra a la web de ningún proveedor.
  - **Guardados para clientes** (en Más, y desde Cobrar con *Guardar para un cliente*): lo que se aparta y pasan a buscar después, con nombre, teléfono, nota, hasta cuándo, si ya está pago y hasta 4 fotos (privadas, solo las ve el personal). Cada precio dice de qué día es (en rojo desde los 30 días); si cambió, muestra el de hoy y *Pasar al precio de hoy* lo actualiza. *Cobrar y entregar* lo pasa a la cuenta con el precio guardado y al cobrar lo da por entregado; *Cobrar, retira después* lo deja pago y pendiente de retirar. *Avisar por WhatsApp*, aviso en Inicio, y en Consultar y Cobrar avisa que hay unidades guardadas (sin decir para quién). No cambia el stock ni la web. No se borra nada: entregados y cancelados se pueden volver a abrir.
  - **Notas internas** (en Más, y arriba de la ficha de cada artículo): faltantes y recordatorios («falta una caja», «pedir más») que ve todo el personal y nunca la tienda. Funcionan como un ticket: cualquiera toca *La tomo yo* y cualquiera la marca *Resuelta*; queda quién la escribió, la tomó y la resolvió. El texto lo corrige solo quien la escribió. Las resueltas se pueden volver a abrir; en Inicio avisa cuántas quedan. Al unir repetidos, pasan al artículo que queda.
  - **Consultar precio** (barra de abajo en el celular / tablet): pensado para dejar la tablet fija con la **cámara frontal** prendida: se pasa el producto y muestra el **precio real de lista** en grande y lo que sale en cuotas; a los 20 segundos vuelve a esperar el próximo. Se puede elegir cámara frontal, trasera o sin cámara (queda guardado en ese equipo) y también lee con lector USB o inalámbrico (escribe como un teclado: con la pantalla abierta, alcanza con escanear), tipeando el código o **buscando por nombre**. La pantalla no se apaga mientras está abierta. Lo escaneado que no está cargado queda en una lista para asignarle el código o crearlo.
  - **Cobrar** (antes «Mostrador»; el link viejo redirige): todo lo que se escanea (lector, cámara, código o nombre) se suma a la cuenta; con el lector no hace falta hacer clic, aunque el cursor haya quedado en otro campo. *Varios* agrega algo sin código con el monto. En el celular, el total queda abajo y *Cobrar* abre las formas de pago; en tablet y PC, la cuenta a la izquierda y el total con las formas de pago (y lo que sale cada una) a la derecha. Teclado: 1, 2, 3… elige la forma de pago, Enter guarda, + / − cambia el último artículo. *Cobrado* guarda la venta (el cobro, redondeo y descuentos siguen siendo a mano).
  - **Fiados**: alta de personas (nombre, teléfono y nota) con control de nombres casi iguales —«Gonsalo Peres» avisa que ya está «Gonzalo Pérez»— para no abrir dos cuentas; cada fiado y cada pago con fecha, hora y quién lo anotó; búsqueda, filtros y aviso (acá y en Inicio) de los que deben hace más de 30 días (los días los cambia el admin), con *Recordar por WhatsApp* y *Avisarme en 7 días*. En Cobrar, la opción *Fiado* anota la venta en la cuenta.
  - **Gift cards**: se crean con monto, vencimiento y nombres (opcionales), y sale un PDF con dos por hoja A4. Los 8 diseños se intercalan solos. El código lo inventa la base y vale **una sola vez**. En Cobrar se escanea: si falta, se paga la diferencia con otra forma (o queda fiado); si sobra, se devuelve. También se pueden validar sin gastarlas y anular.
  - **Pagos de Mercado Pago**: lo que va entrando a la cuenta (transferencias, QR, posnet), solo para mirar; se actualiza cada 30 segundos y se busca por monto. Necesita la clave cargada en Cloudflare (`docs/CLOUDFLARE.md`).
  - **Ventas**: un día o un período con el calendario (atajos Hoy, Ayer, Esta semana, Este mes, Mes pasado); total por forma de pago y por día, artículos vendidos con cantidades, detalle de cada venta y quién la cobró, y *Descargar Excel* (resumen, artículos, ventas y renglones); *Anular* la deja tachada (no se borra). Con fiados o gift cards muestra además lo que entró en la caja: un fiado entra cuando se paga y una gift card cuando se vende. **Formas de pago**: recargo % y cuotas sobre el precio de lista, editables por el admin.
  - **Navidad y Reyes**: *Más → Temporadas y aviso*. Cada decoración se prende sola entre sus fechas, o siempre, o nunca, y se ve una sola a la vez. **Navidad** (1 al 26 de diciembre): guirnalda, gorrito en el logo, portada con Papá Noel, etiqueta de precio con moño y pie de fiestas. **Reyes** (27 de diciembre al 6 de enero): los tres Reyes en camello en la portada, coronita en el logo, luces y pie de Reyes. Ahí también se edita el **aviso** de arriba de la web (horarios de fiestas), con fechas opcionales. La imagen para compartir del panel tiene versión navideña y de Reyes, según la fecha.
  - **Cartita para Papá Noel o los Reyes Magos** (`/cartita`, solo en esas temporadas; el resto del año lleva al inicio): los chicos escriben lo que quieren aunque no esté en la web o lo eligen del catálogo; se arma una imagen para mandar a la familia y un WhatsApp al local. Una búsqueda sin resultados ofrece pedirlo en la cartita. Se guardan solo los deseos (ni nombre ni edad). En *Más → Cartitas de los chicos*: lo que piden y no está en la web, agrupando lo escrito distinto («bici roja», «bicicleta roja»), con *Copiar la lista para el proveedor*, lo más pedido del local y *Descargar Excel para editar* (no están en el local / en el local, con columnas para anotar stock y cuánto pedir). En Reyes arranca mostrando las que llegaron desde que empezó; eligiendo más días aparecen las de Navidad.
  - **Compartir**: en la tienda, *Compartir artículo* manda solo el link (menú de compartir del celular; en la PC lo copia) y la imagen chica sale de la vista previa. En el editor del panel, la imagen para publicación o historia con el link escrito abajo, para compartir con el link en cualquier app, más WhatsApp y Facebook directo, copiar el link y descargar la imagen.
  - **Vista previa de los links**: al pegar el link de un artículo en WhatsApp/Facebook sale una tarjeta (JPG 1200×630 con la foto y el logo, sin precio para que no quede vieja). Se hace sola al guardar la foto; para las que ya había: *Revisar → Datos que faltan → Preparar vistas previas*. Sin foto, o en la portada, sale la tarjeta general (`public/og.jpg`).
  - **Carteles de precio** (para la góndola): cartelitos con el nombre y el precio grande para los portaprecios, en hojas A4 para recortar. Se escanean seguidos con el lector o la cámara, se buscan por nombre o se tildan en Artículos (*Carteles de precio*). Medida chica, mediana, grande o a medida, con vista previa; el texto se puede acortar sin tocar el artículo. Las ofertas salen con el precio de antes tachado. Avisa cuando cambió el precio de algo ya impreso desde ese mismo equipo.
  - **Verificar Repetidos**: pares para revisar; *Dejar este* une los dos (códigos, fotos, datos) y el link del otro redirige.
  - **Ajuste de Precios**: aumentos o rebajas en % por marca, proveedor o categoría, con vista previa, redondeo, opción de costo y *Deshacer*. También *Redondear los precios que ya están*: lleva a 500 o 000 los que no terminan así, sin aumento.

En la web, los clientes tienen además: búsqueda que perdona errores ("pelpta" → pelota), páginas por marca (`/m/duravit`) y **Armá tu consulta** (juntan varios artículos y mandan un solo WhatsApp). Los mensajes de consulta llevan el nombre, el código y el link de cada artículo, para abrirlo desde el chat.

## Desarrollo

```bash
npm install
cp .env.example .env.local      # apuntando al proyecto de PRUEBA
npm run dev                     # http://localhost:3000
npm run typecheck && npm test   # tipos + pruebas unitarias
```
Las fotos de `e2e/fotos/` son 3 imágenes chicas de prueba (≈45 KB c/u) que usan solo las pruebas automáticas. Las fotos reales de los artículos van a Supabase Storage y **nunca** al repositorio.

Para cambiar la base:
1. `npm run db:nueva nombre_del_cambio` crea un archivo nuevo en `supabase/migrations/`.
2. Escribí el SQL en ese archivo.
3. Hacé el push.

GitHub prueba la migración y la aplica a **prueba**. A producción se aplica a mano desde *Actions → Base de datos → produccion*. Nunca se editan migraciones ya aplicadas.

Pruebas automáticas, en cada cambio:
- 52 de permisos y reglas en la base, 46 de las funciones nuevas (búsqueda, aumentos, revisar, repetidos), 40 de la carga desde factura (con los códigos de barras), 17 de las vistas previas de links, 24 de Navidad y Reyes (temporadas, aviso y cartitas), 39 de controlar boleta, 25 de outlet, 25 del pedido inteligente, 28 de Consultar y Cobrar (consulta, ventas y formas de pago) 54 de fiados y gift cards, 18 de la marca de agua y 7 de unir marcas.
- 42 unitarias de TypeScript.
- 4 de la migración en Python.
- 83 de punta a punta en un navegador: catálogo, búsqueda con errores, marcas, Armá tu consulta, separación de dominios, login con Google, aprobación, escaneo, alta con foto, autocompletar, carga masiva, cambios en lote, historial, aumentos de precio, revisar, repetidos, compartir (imagen, link y vista previa) carga desde factura (con un PDF de ejemplo armado en la prueba, y desde foto con la respuesta de la IA simulada) Navidad (decoración, aviso, cartita y su resumen) Consultar precio y Cobrar (escaneo como lector USB, cobro con cuotas, cobro solo con el teclado en PC, ventas con Excel y anular), Fiados, gift cards y pagos de Mercado Pago (con la respuesta simulada). Controlar boleta, Outlet y Pedido inteligente.
- Verificación de que la app compila para Cloudflare Workers.

Ver `e2e/README.md`.

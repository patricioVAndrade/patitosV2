# Publicar en Cloudflare (catálogo + panel en dominios separados)

```
www.patitosbebe.com.ar     → catálogo (público). /panel, /ingresar y /auth NO existen (404).
patitosbebe.com.ar         → redirige a www.
admin.patitosbebe.com.ar   → panel de carga. Opcional y recomendado: protegido además con Cloudflare Access.
```

Un solo Worker atiende los tres dominios. `next.config.ts` decide qué se ve en cada uno con reglas estáticas, sin middleware. La sesión del panel vive en cookies del subdominio `admin`, así que nunca viaja al dominio público.

## Plan de Cloudflare
- **Workers Free**: 100.000 pedidos por día y **10 ms de CPU por pedido**. El panel son páginas estáticas, así que no gasta CPU. El catálogo, en cambio, se arma en el servidor en cada visita y puede pasarse de esos 10 ms: si pasa, el visitante ve un error.
- **Workers Paid (US$ 5/mes)**: 30 s de CPU por pedido y 10 millones de pedidos al mes incluidos. **Recomendado** para un negocio.

## Pasos (una sola vez)

1. **DNS**: el dominio ya está en Cloudflare. Borrá los registros viejos de `www` y de `patitosbebe.com.ar` que apuntan a GitHub Pages (tipo CNAME/A). El despliegue crea los nuevos solo, por los `routes` de `wrangler.jsonc`.
2. **Token**: en *Mi perfil → API Tokens → Create token*, usá la plantilla **"Edit Cloudflare Workers"**. Copiá también tu **Account ID** (aparece en la página de inicio de Workers).
3. **GitHub** (Settings → Secrets and variables → Actions):
   - *Secrets*: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
   - *Variables*:
     - `NEXT_PUBLIC_SUPABASE_URL`
     - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
     - `NEXT_PUBLIC_SITIO_URL=https://www.patitosbebe.com.ar`
     - `NEXT_PUBLIC_ADMIN_URL=https://admin.patitosbebe.com.ar`
     - `NEXT_PUBLIC_WHATSAPP=5493582405970`
4. **Supabase → Authentication → URL Configuration**:
   - *Site URL*: `https://admin.patitosbebe.com.ar`.
   - *Redirect URLs*: `https://admin.patitosbebe.com.ar/auth/callback` (más `http://localhost:3000/auth/callback` para desarrollo).
5. **Primer despliegue**: *Actions → Desplegar → Run workflow*. Desde ahí, cada merge a `main` con CI en verde se publica solo.

Desde tu PC también se puede: `npx wrangler login` y después `npm run cf:deploy`, con las variables `NEXT_PUBLIC_*` en `.env.local`.

## Pagos de Mercado Pago (opcional)

Para que `/panel/mercado-pago` muestre lo que entra, hace falta el *Access Token* de la cuenta que recibe la plata:

1. Con **esa** cuenta, en [Tus integraciones](https://www.mercadopago.com.ar/developers/panel/app): crear una aplicación y, en *Credenciales de producción*, activarlas y copiar el **Access Token** (empieza con `APP_USR-`).
2. En Cloudflare: *Workers y Pages → el Worker del sitio → Configuración → Variables y secretos → Agregar*, tipo **Secreto**, nombre `MERCADOPAGO_ACCESS_TOKEN`, y pegarlo ahí. Queda guardado aunque se vuelva a publicar.

El sistema solo consulta, pero esa clave permite más que consultar: no va en el código, en GitHub ni por chat. Si se filtra, se renueva desde *Tus integraciones* y se vuelve a cargar.

## Factura C por ARCA (opcional)

El sistema entra a ARCA con un **certificado** y su **clave privada**. La clave fiscal no se carga en ningún lado.

1. En el panel, *Más → Facturación ARCA* (solo admin): completar quién factura, dejar **De prueba** y guardar. Con *Crear el pedido y la clave privada* se descargan `patitos-arca.csr` y `patitos-arca.key`; se arman en el navegador y la clave no se manda a ningún lado.
2. **Certificado de prueba**: en ARCA, servicio *WSASS*, crear un certificado con el texto del `.csr` y autorizarlo para `wsfe`.
3. **Certificado real**: en ARCA, *Administración de Certificados Digitales → Agregar alias*, subir el `.csr` y descargar el certificado. Después, en *Administrador de Relaciones → Nueva relación*, vincular el servicio web de facturación electrónica con ese alias. También hace falta un **punto de venta nuevo** para web services (no sirve el de «Comprobantes en línea»).
4. En Cloudflare: *Workers y Pages → el Worker del sitio → Configuración → Variables y secretos*, tipo **Secreto**, pegando el texto completo de cada archivo:

| Secreto | Qué es |
|---|---|
| `ARCA_CLAVE_PRIVADA` | el `.key` (la misma para prueba y real) |
| `ARCA_CERTIFICADO_PRUEBA` | el certificado de WSASS |
| `ARCA_CERTIFICADO` | el certificado real |
| `ARCA_CLAVE_PRIVADA_PRUEBA` | solo si el de prueba se pidió con otra clave |

5. *Probar conexión* en la misma pantalla. Cuando las de prueba anden, pasar a **Reales**.

El certificado vence (la pantalla dice cuándo): se renueva repitiendo los pasos. Si la clave se filtra, se da de baja el certificado en ARCA y se hace otro. `ARCA_SIMULADO_URL` es solo para las pruebas automáticas: no cargarla en Cloudflare.

## Capa extra: Cloudflare Access sobre el panel (gratis hasta 50 personas)

Con esto, quien no esté en tu lista **ni siquiera ve la pantalla de ingreso** de `admin.patitosbebe.com.ar`: Cloudflare lo frena antes de llegar a la app.

1. *Zero Trust → Access → Applications → Add an application → Self-hosted*.
2. *Application domain*: `admin.patitosbebe.com.ar`. *Session duration*: 1 mes, para no pedirlo todos los días.
3. *Policy* "Personal del local": *Action: Allow*, *Include → Emails*: los mails de los empleados (o *Emails ending in* si tienen dominio propio).
4. *Login methods*: "One-time PIN" (llega un código por mail) o Google.

Después, el empleado pasa dos puertas: Cloudflare Access y el login con Google de la app, que define su rol. Para sumar a alguien: agregás su mail en la política y lo aprobás en *Usuarios*.

## Probar localmente con el motor de Cloudflare
```bash
npm run cf:preview      # compila con OpenNext y levanta workerd (el mismo runtime de producción)
```

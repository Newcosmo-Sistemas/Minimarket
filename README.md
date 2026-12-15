# POS multinegocio (Perú, S/)

Punto de venta web para PC de mostrador, con login, roles y panel de superadministrador. HTML, Tailwind (CDN) + CSS propio, JavaScript puro y Google Apps Script. Sin inteligencia artificial.

## Archivos para GitHub

```
index.html    Pantallas
styles.css    Diseño
config.js     URL de la API y nombre comercial (EDITAR)
app.js        Sesión, caja y modo offline
caja.js       Turnos de caja e impresión de tickets
panel.js      Paneles base (productos, usuarios, negocios)
panel-extra.js Inventario, reportes, clientes, importación, pagos
panel-gestion.js Inicio, pedidos y cotizaciones, compras, devoluciones, respaldo descargable
README.md
```

`Code.gs` va en Apps Script, no en GitHub.

## Roles

| Rol | Puede |
|---|---|
| superadmin (tú) | Crear negocios, registrar pagos, suspender, restablecer claves, respaldos, ver toda la actividad |
| admin (dueño) | Todo lo de su negocio: ventas y reportes (con ganancia), anular ventas, inventario, importar productos, clientes y fiado, gastos, cierres, usuarios y actividad |
| cajero | Vender (incluido fiado), abrir y cerrar su caja, registrar gastos o retiros, cobrar abonos, registrar clientes. No ve costos |

## Datos

- **Hoja maestra** (tuya): `Negocios`, `Usuarios`, `Sesiones`, `Pagos`, `Actividad`.
- **Una hoja por negocio** (se crea sola en tu Drive): `Productos`, `Ventas`, `Promociones`, `Cajas`, `Clientes`, `Movimientos`. `Ventas` suma las columnas `Usuario`, `Observacion` y `Turno_ID`.

## Instalación

1. Crea una hoja de cálculo **nueva** (será la maestra). **Extensiones > Apps Script**, pega `Code.gs` y guarda.
2. Ejecuta **configurarSistema** y acepta los permisos (pide acceso a tus hojas de cálculo para crear una por negocio).
3. Copia del registro la **contraseña temporal** de `superadmin`.
4. **Implementar > Nueva implementación > Aplicación web**. Ejecutar como: **Yo**. Acceso: **Cualquier usuario**. Copia la URL `/exec`.
5. Pega la URL en `config.js` y pon tu marca.
6. Sube los archivos a GitHub y activa **Settings > Pages > Deploy from a branch > main / (root)**.
7. Ingresa como `superadmin`, cambia la clave y crea el primer negocio. Entrega al dueño su usuario y clave temporal.

**Si ya tenías la versión anterior:** pega el nuevo `Code.gs`, ejecuta de nuevo **configurarSistema** (agrega las pestañas y columnas nuevas sin borrar nada), publica **Nueva versión** y sube todos los archivos (menos tu `config.js`). Las hojas de negocios existentes se completan solas.

**Copias de seguridad:** ejecuta **instalarRespaldos** una vez. Cada día a las 2 a. m. se copia la hoja maestra y la de cada negocio a la carpeta "POS Respaldos" de tu Drive y se borran las de más de 14 días. También puedes pulsar **Respaldar ahora** en Negocios. Estas copias contienen contraseñas cifradas: no las compartas.

Para actualizar `Code.gs`: **Gestionar implementaciones > editar > Versión: Nueva versión**.

Si vienes de la versión de un solo negocio, copia las filas de tus `Productos` y `Promociones` antiguas a la hoja del negocio nuevo (botón **Abrir hoja**).

Carga masiva de productos: pégalos directamente en la pestaña `Productos` del negocio, con los códigos como texto.

## Novedades

- **Stock bajo:** cada producto tiene "Avisar cuando llegue a" (por defecto 5). El menú muestra Inventario (N) y ahí puedes reponer o descargar la lista de compra.
- **Ganancia:** agrega el *costo* a cada producto. El costo se guarda en cada venta, así que cambiarlo después no altera reportes pasados. Los productos sin costo no entran en la ganancia (el reporte te avisa).
- **Reportes:** por rango de fechas (hasta 93 días), más vendidos, ganancia bruta y neta (descontando los gastos).
- **Gastos y retiros:** el cajero los registra con la caja abierta y se descuentan del efectivo esperado al cerrar.
- **Anular ventas (dueño):** devuelve el stock y, si fue fiada, la deuda. La venta no se borra: queda marcada como anulada.
- **Importar productos:** botón en Productos. Acepta CSV (separador , ; o tabulación) y Excel .xlsx (el lector de Excel se descarga de internet al usarlo). Si el código ya existe se actualiza; si el archivo trae stock, lo reemplaza.
- **Fiado:** método de pago "Fiado" (tecla C) con cliente. Los abonos se cobran en Clientes; si son en efectivo entran en el cierre de caja.
- **Suscripciones:** en Negocios, *Registrar pago* suma los meses y reactiva el acceso; hay enlace de WhatsApp para recordar cobros. El negocio ve un aviso los últimos 7 días. El cobro en línea automático (Yape, tarjeta) no está incluido: el pago se registra a mano.
- **Alta de negocios:** solo la haces tú en *Negocios → Nuevo negocio*. No hay registro público.
- **Usuario del superadmin:** en el menú, "Cambiar usuario" (pide tu contraseña). Solo el superadmin lo tiene; los demás usuarios los administra el dueño.
- **Actividad:** registro de quién hizo cada cambio (no incluye ventas: esas están en Ventas).

## Caja por cajero

1. **Abrir caja** e indicar el efectivo inicial.
2. Vender. Si no hay caja abierta se puede vender igual, pero esas ventas no entran en ningún cierre.
3. **Cerrar caja** y escribir el efectivo contado. Recién entonces se muestra lo esperado (fondo + ventas en efectivo) y la diferencia.

Abrir, cerrar y registrar gastos requiere internet.

## Ticket

Se imprime desde el navegador en impresoras térmicas de 58 u 80 mm instaladas en la PC. Activa **Imprimir ticket al cobrar** o usa `F7` para reimprimir el último. En el diálogo de impresión elige la térmica, márgenes **Ninguno** y sin encabezados. Para imprimir sin diálogo, abre Chrome con `--kiosk-printing` (usa la impresora predeterminada). El ticket es una nota de venta, **no** un comprobante SUNAT.

## Atajos de caja

`F2` buscar · `C` fiado en el cobro · `12*arroz` cantidad rápida · `↑ ↓` elegir · `+ −` cantidad · `F4` escribir cantidad · `Supr` quitar · `F6` anular · `F7` reimprimir · `F8` sincronizar · `F9` cobrar · `E Y P T` método de pago · `Enter` confirmar

## Sin internet

Con una sesión ya iniciada y la página abierta se puede vender; las ventas quedan en cola y se envían al volver la conexión. Iniciar sesión, recargar la página y los paneles requieren internet. No borres los datos del navegador si hay ventas por enviar.

Si un negocio se suspende o vence, sus ventas en cola no se pierden: se envían cuando se reactive.

## Seguridad

- El negocio se deduce siempre de la sesión en el servidor.
- Contraseñas con salt, secreto del servidor y HMAC-SHA256 repetido; las sesiones duran 7 días. Es más débil que bcrypt o Argon2: **no compartas la hoja maestra con nadie**.
- 5 intentos fallidos bloquean ese usuario 15 minutos.
- Si compartes la hoja de un negocio con su dueño, hazlo como **lector**.

## Límites antes de vender

- Apps Script permite **30 ejecuciones simultáneas por usuario**, y todos tus clientes comparten tu cuota ([cuotas oficiales](https://developers.google.com/apps-script/guides/services/quotas?hl=en)). Además, las escrituras pasan una por una. Sirve para un piloto con pocos negocios; mide los tiempos antes de crecer y planifica migrar a una base de datos real.
- La hoja `Actividad` crece sin parar: bórrala o archívala de vez en cuando (se leen solo sus últimas 2000 filas).
- Cada petición lee las tablas completas: se vuelve más lento a medida que crecen las ventas. Archiva ventas antiguas periódicamente.
- El servidor respeta el precio que envía la caja (para ventas offline) y anota en `Observacion` cuando difiere del catálogo.
- No emite comprobantes electrónicos SUNAT ni imprime tickets.
- Los datos de tus clientes quedan en tu Drive: define por contrato su tratamiento (Ley 29733 de Protección de Datos Personales) y haz copias de respaldo.


## Novedades: gestión del negocio

- **Inicio (dueño):** ventas de hoy contra ayer, ganancia, gráfico de 7 días y alertas de stock bajo, vencimientos, pedidos por entregar y deudas (clientes y proveedores). Desde ahí se descarga el respaldo.
- **Devoluciones parciales:** *Ventas y reportes → Devolver*. Se eligen unidades de cada producto: vuelven al stock, bajan la deuda si fue fiada y, si fue en efectivo, salen del efectivo esperado del cierre de caja. Los reportes descuentan lo devuelto (ventas, ganancia, más vendidos).
- **Pedidos y cotizaciones:** se arman en *Vender* con *Guardar como pedido o cotización* (los precios quedan fijos). En *Pedidos* se entregan con *Entregar y cobrar*: se carga el pedido en la caja y al cobrar queda como entregado. Los cajeros también los usan.
- **Compras a proveedores:** *Compras → Nueva compra* suma stock, actualiza el costo y el vencimiento, y deja la deuda con el proveedor; los pagos parciales se registran con *Pagar*. Los pagos a proveedores no mueven el efectivo de la caja.
- **Vencimientos:** cada producto tiene una fecha de vencimiento opcional (la del lote más próximo). Inventario marca vencidos y por vencer (30 días) y el menú los cuenta junto al stock bajo. No se manejan lotes separados.
- **Respaldo descargable:** *Inicio → Descargar mis datos* baja todas las tablas del negocio en Excel (necesita internet para cargar el lector) o, si no se puede, en un archivo JSON. No incluye contraseñas.

Al actualizar, vuelve a implementar la Web App con el nuevo `Code.gs`: las pestañas nuevas se crean solas la primera vez que se usan.

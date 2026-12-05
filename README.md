# POS multinegocio (Perú, S/)

Punto de venta web para PC de mostrador, con login, roles y panel de superadministrador. HTML, Tailwind (CDN) + CSS propio, JavaScript puro y Google Apps Script. Sin inteligencia artificial.

## Archivos para GitHub

```
index.html    Pantallas
styles.css    Diseño
config.js     URL de la API y nombre comercial (EDITAR)
app.js        Sesión, caja y modo offline
caja.js       Turnos de caja e impresión de tickets
panel.js      Paneles de dueño y superadmin
README.md
```

`Code.gs` va en Apps Script, no en GitHub.

## Roles

| Rol | Puede |
|---|---|
| superadmin (tú) | Crear negocios, suspenderlos, fijar vencimiento, restablecer la clave del dueño, abrir sus hojas |
| admin (dueño) | Vender, cierres de caja, productos, sugerencias, reporte de ventas, usuarios de su negocio |
| cajero | Vender, abrir y cerrar su caja |

## Datos

- **Hoja maestra** (tuya): `Negocios`, `Usuarios`, `Sesiones`.
- **Una hoja por negocio** (se crea sola en tu Drive): `Productos`, `Ventas`, `Promociones`, `Cajas`. `Ventas` suma las columnas `Usuario`, `Observacion` y `Turno_ID`.

## Instalación

1. Crea una hoja de cálculo **nueva** (será la maestra). **Extensiones > Apps Script**, pega `Code.gs` y guarda.
2. Ejecuta **configurarSistema** y acepta los permisos (pide acceso a tus hojas de cálculo para crear una por negocio).
3. Copia del registro la **contraseña temporal** de `superadmin`.
4. **Implementar > Nueva implementación > Aplicación web**. Ejecutar como: **Yo**. Acceso: **Cualquier usuario**. Copia la URL `/exec`.
5. Pega la URL en `config.js` y pon tu marca.
6. Sube los archivos a GitHub y activa **Settings > Pages > Deploy from a branch > main / (root)**.
7. Ingresa como `superadmin`, cambia la clave y crea el primer negocio. Entrega al dueño su usuario y clave temporal.

Para actualizar `Code.gs`: **Gestionar implementaciones > editar > Versión: Nueva versión**.

Si vienes de la versión de un solo negocio, copia las filas de tus `Productos` y `Promociones` antiguas a la hoja del negocio nuevo (botón **Abrir hoja**).

Carga masiva de productos: pégalos directamente en la pestaña `Productos` del negocio, con los códigos como texto.

## Caja por cajero

1. **Abrir caja** e indicar el efectivo inicial.
2. Vender. Si no hay caja abierta se puede vender igual, pero esas ventas no entran en ningún cierre.
3. **Cerrar caja** y escribir el efectivo contado. Recién entonces se muestra lo esperado (fondo + ventas en efectivo) y la diferencia.

Abrir y cerrar requiere internet. No se registran retiros ni gastos en efectivo: anótalos en la nota del cierre.

## Ticket

Se imprime desde el navegador en impresoras térmicas de 58 u 80 mm instaladas en la PC. Activa **Imprimir ticket al cobrar** o usa `F7` para reimprimir el último. En el diálogo de impresión elige la térmica, márgenes **Ninguno** y sin encabezados. Para imprimir sin diálogo, abre Chrome con `--kiosk-printing` (usa la impresora predeterminada). El ticket es una nota de venta, **no** un comprobante SUNAT.

## Atajos de caja

`F2` buscar · `12*arroz` cantidad rápida · `↑ ↓` elegir · `+ −` cantidad · `F4` escribir cantidad · `Supr` quitar · `F6` anular · `F7` reimprimir · `F8` sincronizar · `F9` cobrar · `E Y P T` método de pago · `Enter` confirmar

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
- Cada petición lee las tablas completas: se vuelve más lento a medida que crecen las ventas. Archiva ventas antiguas periódicamente.
- El servidor respeta el precio que envía la caja (para ventas offline) y anota en `Observacion` cuando difiere del catálogo.
- No emite comprobantes electrónicos SUNAT ni imprime tickets.
- Los datos de tus clientes quedan en tu Drive: define por contrato su tratamiento (Ley 29733 de Protección de Datos Personales) y haz copias de respaldo.

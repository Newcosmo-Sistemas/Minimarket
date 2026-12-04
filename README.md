# POS Minimarket / Distribuidora (Perú, S/)

Punto de venta web para PC de mostrador. HTML, Tailwind (CDN) y JavaScript puro, con Google Sheets como base de datos. No usa inteligencia artificial.

## Archivos

```
tu-repositorio/
├── index.html    Interfaz
├── app.js        Lógica del POS
├── styles.css    Estilos propios
└── README.md     Este archivo
```

`Code.gs` no es necesario en GitHub: se pega en Google Apps Script.

## 1. Google Sheets y Apps Script

1. Crea una hoja de cálculo nueva en https://sheets.google.com
2. Menú **Extensiones > Apps Script**. Borra lo que haya, pega `Code.gs` y guarda.
3. Arriba, elige la función **configurarHojas** y pulsa **Ejecutar**. Acepta los permisos (si Google avisa que la app no está verificada: *Configuración avanzada > Ir al proyecto*).
4. Copia la **CLAVE DE ACCESO** que aparece en el registro de ejecución.
5. **Implementar > Nueva implementación > tipo: Aplicación web**
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier usuario**
6. Copia la URL que termina en `/exec`.

Si cambias `Code.gs` después: **Implementar > Gestionar implementaciones > editar (lápiz) > Versión: Nueva versión**. Así la URL no cambia.

## 2. GitHub Pages

1. Crea un repositorio y sube los 4 archivos a la raíz.
2. **Settings > Pages > Source: Deploy from a branch**, rama `main`, carpeta `/ (root)`, **Save**.
3. Espera unos minutos y abre `https://TU-USUARIO.github.io/TU-REPOSITORIO/`
4. En el POS: botón **Configuración**, pega la URL `/exec` y la clave, y **Guardar y sincronizar**.

## Pestañas

| Pestaña | Columnas (en este orden) |
|---|---|
| Productos | Codigo_Barras, Nombre, Categoria, Precio_Unidad, Precio_Mayor, Min_Mayor, Stock |
| Ventas | Ticket_ID, Fecha, Hora, Detalle_JSON, Total, Metodo_Pago |
| Promociones | Codigo_Trigger, Mensaje_Sugerencia |

- Los precios van como números (`4.5`), sin "S/".
- Los códigos no deben repetirse.
- `Min_Mayor` vacío o 0 desactiva el precio mayorista de ese producto.
- Borra los productos de ejemplo antes de usarlo de verdad.

## Atajos

| Tecla | Acción |
|---|---|
| F2 | Ir al buscador |
| Enter | Agregar producto / confirmar cobro |
| `12*arroz` + Enter | Agregar 12 unidades |
| ↑ ↓ | Elegir resultado o fila del carrito |
| + / − | Cambiar cantidad (buscador vacío) |
| F4 | Escribir cantidad |
| Supr | Quitar producto (buscador vacío) |
| F6 | Anular la venta actual |
| F8 | Sincronizar inventario |
| F9 | Cobrar |
| E / Y / P / T | Efectivo / Yape / Plin / Tarjeta |
| Esc | Cerrar o limpiar |

En algunos teclados hay que pulsar `Fn` junto con las teclas F.

El lector de barras debe estar en modo teclado (USB HID) y enviar **Enter** al final.

## Cómo funciona sin internet

- Con la página **ya abierta**, puedes buscar y vender. Las ventas quedan en cola en este navegador y se envían al volver la conexión.
- **Abrir o recargar** la página requiere internet (no incluye service worker y Tailwind viene de un CDN).
- No borres los datos del navegador ni uses modo incógnito: ahí viven las ventas por enviar.

## Limitaciones a tener en cuenta

- La clave evita accesos de terceros que conozcan la URL, pero no es un sistema de usuarios. No la publiques en el repositorio.
- El backend confía en los precios enviados por el POS (necesario para respetar ventas hechas sin conexión).
- Se permite vender por encima del stock registrado (se avisa); el stock puede quedar negativo.
- No emite boletas ni facturas electrónicas SUNAT.
- Si una venta se interrumpe a mitad de escritura en Apps Script (muy raro), revisa que el stock de ese ticket se haya descontado.
- Para el cierre de caja, la pestaña **Ventas** es la referencia.

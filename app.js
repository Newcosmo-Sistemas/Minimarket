/**
 * POS Minimarket - Frontend (JavaScript puro)
 * Catálogo en localStorage, cola de ventas offline y sincronización con Apps Script.
 */
'use strict';

/* ============================================================
 * 1. CONFIGURACIÓN Y ALMACENAMIENTO
 * ============================================================ */

// Opcional: pega aquí tu URL /exec para no configurarla en cada PC.
// NO escribas la clave en el código: el repositorio puede ser público.
const URL_API_POR_DEFECTO = '';

const METODOS = ['Efectivo', 'Yape', 'Plin', 'Tarjeta'];
const MAX_RESULTADOS = 12;
const MAX_VUELTO_CENTIMOS = 100000; // S/ 1000: frena códigos escaneados en "Paga con"

const LLAVES = {
  config: 'pos_config',
  catalogo: 'pos_catalogo',
  carrito: 'pos_carrito',
  pendientes: 'pos_pendientes',
  rechazadas: 'pos_rechazadas',
  resumen: 'pos_resumen'
};

// Datos de prueba: solo se usan mientras no haya URL configurada.
const CATALOGO_DEMO = {
  productos: [
    { codigo: '7750001000011', nombre: 'Arroz Extra 1 kg', categoria: 'Abarrotes', precioUnidad: 4.5, precioMayor: 4, minMayor: 12, stock: 100 },
    { codigo: '7750001000028', nombre: 'Azúcar Rubia 1 kg', categoria: 'Abarrotes', precioUnidad: 4.2, precioMayor: 3.8, minMayor: 12, stock: 80 },
    { codigo: '7750001000035', nombre: 'Aceite Vegetal 900 ml', categoria: 'Abarrotes', precioUnidad: 8.9, precioMayor: 8.2, minMayor: 6, stock: 48 },
    { codigo: '7750001000042', nombre: 'Fideos Tallarín 500 g', categoria: 'Abarrotes', precioUnidad: 2.8, precioMayor: 2.4, minMayor: 12, stock: 120 },
    { codigo: '7750001000059', nombre: 'Gaseosa Cola 1.5 L', categoria: 'Bebidas', precioUnidad: 6.5, precioMayor: 5.8, minMayor: 6, stock: 60 },
    { codigo: '7750001000066', nombre: 'Galletas de Soda 6 und', categoria: 'Snacks', precioUnidad: 3.5, precioMayor: 3, minMayor: 10, stock: 90 }
  ],
  promociones: [
    { codigo: '7750001000042', mensaje: 'Ofrecer aceite vegetal para acompañar los fideos.' },
    { codigo: '7750001000059', mensaje: 'Ofrecer galletas de soda.' }
  ]
};

function leer(llave, porDefecto) {
  try {
    const texto = localStorage.getItem(llave);
    return texto ? JSON.parse(texto) : porDefecto;
  } catch (e) {
    return porDefecto;
  }
}

/** Devuelve false si el navegador no pudo guardar (lleno o bloqueado). */
function guardar(llave, valor) {
  try {
    localStorage.setItem(llave, JSON.stringify(valor));
    return true;
  } catch (e) {
    avisar('No se pudo guardar en este navegador', 'error');
    return false;
  }
}

/* ============================================================
 * 2. ESTADO
 * ============================================================ */

const estado = {
  config: { url: URL_API_POR_DEFECTO, clave: '' },
  productos: [],
  porCodigo: new Map(),
  promos: new Map(),       // codigo -> [mensajes]
  fechaCatalogo: null,
  carrito: [],             // [{ producto, cantidad }]
  filaCarrito: -1,
  resultados: [],
  filaResultado: 0,
  metodo: 'Efectivo',
  teclasCobro: 0           // detecta escaneos accidentales en pagos digitales
};

const $ = (id) => document.getElementById(id);

const modoDemo = () => !estado.config.url;

/* ============================================================
 * 3. UTILIDADES
 * ============================================================ */

// Todo el dinero se calcula en céntimos para evitar errores de decimales.
const aCentimos = (soles) => Math.round(Number(soles) * 100);
const soles = (centimos) => 'S/ ' + (centimos / 100).toFixed(2);

const normalizar = (texto) =>
  String(texto).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const escapar = (texto) => String(texto).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Fecha yyyy-MM-dd en hora de Perú, igual que el backend. */
const fechaLima = (fecha = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(fecha);

let temporizadorAviso;
function avisar(mensaje, tipo = 'ok') {
  const caja = $('aviso');
  const colores = { ok: 'bg-emerald-700', alerta: 'bg-amber-600', error: 'bg-red-700' };
  caja.textContent = mensaje;
  caja.className = `fixed bottom-4 left-1/2 -translate-x-1/2 z-30 px-5 py-3 rounded-lg text-white shadow-lg ${colores[tipo]}`;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => caja.classList.add('hidden'), 3500);
}

/* ============================================================
 * 4. CATÁLOGO Y BÚSQUEDA
 * ============================================================ */

function cargarCatalogo(datos) {
  estado.productos = datos.productos.map((p) => ({ ...p, indice: normalizar(p.nombre) }));
  estado.porCodigo = new Map(estado.productos.map((p) => [p.codigo, p]));
  estado.promos = new Map();
  datos.promociones.forEach((promo) => {
    if (!estado.promos.has(promo.codigo)) estado.promos.set(promo.codigo, []);
    estado.promos.get(promo.codigo).push(promo.mensaje);
  });
  estado.fechaCatalogo = datos.fecha || null;
  // Refresca precios de los productos que ya estaban en el carrito.
  estado.carrito.forEach((item) => {
    item.producto = estado.porCodigo.get(item.producto.codigo) || item.producto;
  });
}

function guardarCatalogo() {
  guardar(LLAVES.catalogo, {
    productos: estado.productos.map(({ indice, ...p }) => p),
    promociones: [...estado.promos].flatMap(([codigo, mensajes]) => mensajes.map((mensaje) => ({ codigo, mensaje }))),
    fecha: estado.fechaCatalogo,
    url: estado.config.url
  });
}

/** Interpreta "12*arroz" como cantidad 12 y texto "arroz". */
function interpretarEntrada(texto) {
  const partes = texto.trim().match(/^(\d{1,4})\s*\*\s*(.*)$/);
  return partes
    ? { cantidad: Math.max(1, Number(partes[1])), consulta: partes[2].trim() }
    : { cantidad: 1, consulta: texto.trim() };
}

function buscar(consulta) {
  if (!consulta) return [];
  const palabras = normalizar(consulta).split(/\s+/);
  const exacto = estado.porCodigo.get(consulta);
  const lista = exacto ? [exacto] : [];
  for (const p of estado.productos) {
    if (lista.length >= MAX_RESULTADOS) break;
    if (p !== exacto && (p.codigo.startsWith(consulta) || palabras.every((w) => p.indice.includes(w)))) {
      lista.push(p);
    }
  }
  return lista;
}

function pintarResultados() {
  const { consulta } = interpretarEntrada($('buscador').value);
  const ul = $('resultados');
  ul.classList.toggle('hidden', !consulta);
  if (!consulta) return;

  ul.innerHTML = estado.resultados.length
    ? estado.resultados.map((p, i) => `
        <li data-i="${i}" class="px-4 py-2 cursor-pointer flex justify-between border-b ${i === estado.filaResultado ? 'fila-activa' : ''}">
          <span>${escapar(p.nombre)} <small class="text-slate-400">${escapar(p.codigo)}</small></span>
          <span><b>${soles(aCentimos(p.precioUnidad))}</b>
            <small class="ml-3 ${p.stock > 0 ? 'text-slate-400' : 'text-red-600'}">Stock: ${p.stock}</small></span>
        </li>`).join('')
    : '<li class="px-4 py-3 text-slate-500">Sin coincidencias</li>';

  const activo = ul.querySelector('.fila-activa');
  if (activo) activo.scrollIntoView({ block: 'nearest' });
}

function alEscribir() {
  estado.resultados = buscar(interpretarEntrada($('buscador').value).consulta);
  estado.filaResultado = 0;
  pintarResultados();
}

function limpiarBuscador() {
  $('buscador').value = '';
  estado.resultados = [];
  pintarResultados();
}

/** Enter en el buscador: lo usa el cajero y también el lector de barras. */
function confirmarBusqueda() {
  const { cantidad, consulta } = interpretarEntrada($('buscador').value);
  if (!consulta) return;
  let producto = estado.porCodigo.get(consulta);
  // Un código numérico largo que no existe NO debe agregar un producto parecido.
  const pareceCodigo = /^\d{6,}$/.test(consulta);
  if (!producto && !pareceCodigo) producto = estado.resultados[estado.filaResultado];

  if (!producto) {
    avisar(`Producto no encontrado: ${consulta}`, 'error');
    $('buscador').select();
    return;
  }
  agregarAlCarrito(producto, cantidad);
  limpiarBuscador();
}

/* ============================================================
 * 5. CARRITO, PRECIOS Y SUGERENCIAS
 * ============================================================ */

/** Precio escalonado: mayorista al llegar al mínimo configurado. */
function precioAplicado(producto, cantidad) {
  const esMayor = producto.minMayor > 0 && producto.precioMayor > 0 && cantidad >= producto.minMayor;
  return {
    tipo: esMayor ? 'MAYOR' : 'UNIDAD',
    centimos: aCentimos(esMayor ? producto.precioMayor : producto.precioUnidad)
  };
}

function totales() {
  let total = 0, subtotal = 0, unidades = 0;
  estado.carrito.forEach(({ producto, cantidad }) => {
    total += precioAplicado(producto, cantidad).centimos * cantidad;
    subtotal += aCentimos(producto.precioUnidad) * cantidad;
    unidades += cantidad;
  });
  return { total, subtotal, unidades, ahorro: subtotal - total };
}

function agregarAlCarrito(producto, cantidad) {
  if (producto.precioUnidad <= 0) {
    avisar(`"${producto.nombre}" no tiene precio en la hoja Productos`, 'error');
    return;
  }
  let i = estado.carrito.findIndex((item) => item.producto.codigo === producto.codigo);
  const esNuevo = i === -1;
  if (esNuevo) i = estado.carrito.push({ producto, cantidad: 0 }) - 1;
  estado.carrito[i].cantidad += cantidad;
  estado.filaCarrito = i;
  pintarCarrito();

  if (esNuevo && estado.promos.has(producto.codigo)) {
    const caja = $('sugerencias');
    caja.classList.remove('destello');
    void caja.offsetWidth; // reinicia la animación
    caja.classList.add('destello');
  }
  if (estado.carrito[i].cantidad > producto.stock) {
    avisar(`Atención: stock registrado de "${producto.nombre}": ${producto.stock}`, 'alerta');
  }
}

function fijarCantidad(i, cantidad) {
  const item = estado.carrito[i];
  if (!item || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > 9999) return;
  item.cantidad = cantidad;
  estado.filaCarrito = i;
  pintarCarrito();
}

function quitar(i) {
  if (!estado.carrito[i]) return;
  estado.carrito.splice(i, 1);
  estado.filaCarrito = Math.min(i, estado.carrito.length - 1);
  pintarCarrito();
}

function pedirCantidad() {
  const item = estado.carrito[estado.filaCarrito];
  if (!item) return;
  const texto = prompt(`Cantidad de "${item.producto.nombre}":`, item.cantidad);
  if (texto !== null) fijarCantidad(estado.filaCarrito, Number(texto));
  $('buscador').focus();
}

function pintarCarrito() {
  $('carrito').innerHTML = estado.carrito.map(({ producto, cantidad }, i) => {
    const precio = precioAplicado(producto, cantidad);
    return `
      <tr data-i="${i}" class="border-b ${i === estado.filaCarrito ? 'fila-activa' : ''}">
        <td class="p-2">
          <div class="font-medium">${escapar(producto.nombre)}</div>
          <div class="text-xs text-slate-400">${escapar(producto.codigo)}
            ${cantidad > producto.stock ? '<span class="text-red-600 font-semibold ml-2">Supera el stock</span>' : ''}</div>
        </td>
        <td class="p-2 text-center whitespace-nowrap">
          <button data-accion="menos" class="w-8 h-8 rounded bg-slate-200">−</button>
          <button data-accion="editar" class="inline-block w-14 font-bold">${cantidad}</button>
          <button data-accion="mas" class="w-8 h-8 rounded bg-slate-200">+</button>
        </td>
        <td class="p-2 text-right">${soles(precio.centimos)}
          ${precio.tipo === 'MAYOR' ? '<div class="text-xs text-emerald-600 font-semibold">POR MAYOR</div>' : ''}</td>
        <td class="p-2 text-right font-bold">${soles(precio.centimos * cantidad)}</td>
        <td class="p-2 text-center"><button data-accion="quitar" class="text-red-600" title="Quitar">✕</button></td>
      </tr>`;
  }).join('');

  const t = totales();
  $('carritoVacio').classList.toggle('hidden', estado.carrito.length > 0);
  $('totalUnidades').textContent = t.unidades;
  $('subtotal').textContent = soles(t.subtotal);
  $('ahorro').textContent = soles(t.ahorro);
  $('total').textContent = soles(t.total);
  $('btnCobrar').disabled = estado.carrito.length === 0;

  // Venta cruzada por reglas fijas de la pestaña Promociones.
  const mensajes = [...new Set(estado.carrito.flatMap((item) => estado.promos.get(item.producto.codigo) || []))];
  $('sugerencias').classList.toggle('hidden', mensajes.length === 0);
  $('listaSugerencias').innerHTML = mensajes.map((m) => `<li>• ${escapar(m)}</li>`).join('');

  const activa = $('carrito').querySelector('.fila-activa');
  if (activa) activa.scrollIntoView({ block: 'nearest' });
  guardar(LLAVES.carrito, estado.carrito);
}

/* ============================================================
 * 6. COBRO
 * ============================================================ */

const modalAbierto = () =>
  !$('modalCobro').classList.contains('hidden') || !$('modalConfig').classList.contains('hidden');

function abrirCobro() {
  if (!estado.carrito.length || modalAbierto()) return;
  limpiarBuscador();
  $('cobroTotal').textContent = soles(totales().total);
  $('recibido').value = '';
  $('cobroError').textContent = '';
  $('modalCobro').classList.remove('hidden');
  elegirMetodo('Efectivo');
}

function cerrarCobro() {
  $('modalCobro').classList.add('hidden');
  $('buscador').focus();
}

function elegirMetodo(metodo) {
  estado.metodo = metodo;
  estado.teclasCobro = 0;
  document.querySelectorAll('.metodo').forEach((b) => b.classList.toggle('activo', b.dataset.metodo === metodo));
  $('zonaEfectivo').classList.toggle('hidden', metodo !== 'Efectivo');
  $('cobroError').textContent = '';
  (metodo === 'Efectivo' ? $('recibido') : $('btnConfirmar')).focus();
  calcularVuelto();
}

/** Devuelve { valido, centimos (vuelto), error } según lo escrito en "Paga con". */
function calcularVuelto() {
  const total = totales().total;
  const texto = $('recibido').value.trim().replace(',', '.');
  let resultado = { valido: true, centimos: 0, error: '' };

  if (estado.metodo === 'Efectivo' && texto) {
    const recibido = aCentimos(texto);
    if (!/^\d+(\.\d{1,2})?$/.test(texto)) resultado = { valido: false, centimos: 0, error: 'Monto no válido' };
    else if (recibido < total) resultado = { valido: false, centimos: 0, error: `Falta ${soles(total - recibido)}` };
    else if (recibido - total > MAX_VUELTO_CENTIMOS) resultado = { valido: false, centimos: 0, error: 'Monto demasiado alto, revisa' };
    else resultado.centimos = recibido - total;
  }
  $('vuelto').textContent = soles(resultado.centimos);
  $('cobroError').textContent = resultado.error;
  return resultado;
}

function generarTicketId() {
  const marca = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const azar = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0');
  return `T-${marca}-${azar}`;
}

function confirmarVenta() {
  if ($('modalCobro').classList.contains('hidden') || !estado.carrito.length) return;
  const pago = calcularVuelto();
  if (!pago.valido) return;

  const venta = {
    ticketId: generarTicketId(),
    timestamp: new Date().toISOString(),
    metodo: estado.metodo,
    items: estado.carrito.map(({ producto, cantidad }) => {
      const precio = precioAplicado(producto, cantidad);
      return { codigo: producto.codigo, nombre: producto.nombre, cantidad, precio: precio.centimos / 100, tipo: precio.tipo };
    })
  };

  if (modoDemo()) {
    sumarAlResumenLocal(venta);
  } else {
    // Primero se asegura la venta en disco; recién después se limpia el carrito.
    const cola = leer(LLAVES.pendientes, []);
    cola.push(venta);
    if (!guardar(LLAVES.pendientes, cola)) {
      $('cobroError').textContent = 'No se pudo guardar la venta. No cierres esta ventana.';
      return;
    }
  }

  // Descuento inmediato del stock local.
  descontarStock(venta);
  guardarCatalogo();

  const vuelto = pago.centimos;
  estado.carrito = [];
  estado.filaCarrito = -1;
  cerrarCobro();
  pintarCarrito();
  pintarResumen();
  pintarEstado();
  avisar(`Venta ${venta.ticketId} registrada. Vuelto: ${soles(vuelto)}`);
  enviarPendientes();
}

function descontarStock(venta) {
  venta.items.forEach((item) => {
    const producto = estado.porCodigo.get(item.codigo);
    if (producto) producto.stock -= item.cantidad;
  });
}

const totalVenta = (venta) => venta.items.reduce((s, i) => s + aCentimos(i.precio) * i.cantidad, 0);

/* ============================================================
 * 7. RESUMEN DEL DÍA
 * ============================================================ */

function resumenVacio() {
  return { fecha: fechaLima(), tickets: 0, total: 0, porMetodo: { Efectivo: 0, Yape: 0, Plin: 0, Tarjeta: 0 } };
}

function resumenGuardado() {
  const r = leer(LLAVES.resumen, null);
  return r && r.fecha === fechaLima() && r.demo === modoDemo() ? r : resumenVacio();
}

function guardarResumen(resumen) {
  guardar(LLAVES.resumen, { ...resumen, demo: modoDemo() });
}

function sumarAlResumenLocal(venta) {
  const r = resumenGuardado();
  const monto = totalVenta(venta);
  r.tickets += 1;
  r.total = (aCentimos(r.total) + monto) / 100;
  r.porMetodo[venta.metodo] = (aCentimos(r.porMetodo[venta.metodo]) + monto) / 100;
  guardarResumen(r);
}

/** Muestra lo confirmado por Sheets más lo que aún está en cola. */
function pintarResumen() {
  const r = resumenGuardado();
  let tickets = r.tickets;
  let total = aCentimos(r.total);
  const metodos = Object.fromEntries(METODOS.map((m) => [m, aCentimos(r.porMetodo[m] || 0)]));

  if (!modoDemo()) {
    leer(LLAVES.pendientes, [])
      .filter((v) => fechaLima(new Date(v.timestamp)) === fechaLima())
      .forEach((v) => {
        tickets += 1;
        total += totalVenta(v);
        metodos[v.metodo] += totalVenta(v);
      });
  }
  $('resTickets').textContent = tickets;
  $('resTotal').textContent = soles(total);
  $('resMetodos').innerHTML = METODOS
    .map((m) => `<div class="flex justify-between"><span>${m}</span><span>${soles(metodos[m])}</span></div>`).join('');
}

/* ============================================================
 * 8. COMUNICACIÓN CON GOOGLE APPS SCRIPT
 * ============================================================ */

async function pedir(url, opciones = {}) {
  const control = new AbortController();
  const limite = setTimeout(() => control.abort(), 30000);
  try {
    const respuesta = await fetch(url, { ...opciones, signal: control.signal, cache: 'no-store' });
    if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
    return await respuesta.json();
  } finally {
    clearTimeout(limite);
  }
}

// Envíos y descargas se ejecutan de uno en uno para no mezclar el stock.
let turno = Promise.resolve();
function enSerie(tarea) {
  turno = turno.then(tarea).catch((e) => console.error(e));
  return turno;
}

async function procesarCola() {
  while (!modoDemo() && estado.config.clave) {
    const venta = leer(LLAVES.pendientes, [])[0];
    if (!venta) break;
    let respuesta;
    try {
      // text/plain evita el preflight CORS.
      respuesta = await pedir(estado.config.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ accion: 'venta', clave: estado.config.clave, venta })
      });
    } catch (e) {
      break; // sin conexión: se reintenta luego
    }
    if (!respuesta.ok && !respuesta.rechazada) {
      avisar(`Venta en cola: ${respuesta.error}`, 'error');
      break;
    }
    if (respuesta.rechazada) {
      // Datos inválidos: se aparta para no bloquear las siguientes ventas.
      if (!guardar(LLAVES.rechazadas, [...leer(LLAVES.rechazadas, []), { ...venta, error: respuesta.error }])) break;
    }
    guardar(LLAVES.pendientes, leer(LLAVES.pendientes, []).filter((v) => v.ticketId !== venta.ticketId));
    if (respuesta.resumen) guardarResumen(respuesta.resumen);
    if (respuesta.noEncontrados && respuesta.noEncontrados.length) {
      avisar(`Sin descontar stock (código no está en Sheets): ${respuesta.noEncontrados.join(', ')}`, 'alerta');
    }
    pintarResumen();
    pintarEstado();
  }
  pintarEstado();
}

const enviarPendientes = () => enSerie(procesarCola);

function sincronizar() {
  if (modoDemo()) {
    avisar('Modo demostración: configura la URL de Apps Script', 'alerta');
    return Promise.resolve();
  }
  const boton = $('btnSincronizar');
  boton.disabled = true;
  boton.textContent = 'Sincronizando...';

  return enSerie(async () => {
    try {
      await procesarCola();
      const url = new URL(estado.config.url);
      url.searchParams.set('accion', 'catalogo');
      url.searchParams.set('clave', estado.config.clave);
      const datos = await pedir(url);
      if (!datos.ok) throw new Error(datos.error);

      cargarCatalogo({ ...datos, fecha: new Date().toISOString() });
      leer(LLAVES.pendientes, []).forEach(descontarStock); // ventas aún no enviadas
      guardarCatalogo();
      guardarResumen(datos.resumen);
      pintarCarrito();
      pintarResumen();
      alEscribir();
      avisar(`Inventario sincronizado: ${estado.productos.length} productos`);
    } catch (e) {
      avisar(`No se pudo sincronizar (${e.message}). Se usa la copia local.`, 'error');
    } finally {
      boton.disabled = false;
      boton.textContent = 'Sincronizar Inventario (F8)';
      pintarEstado();
    }
  });
}

function pintarEstado() {
  const pendientes = leer(LLAVES.pendientes, []).length;
  const rechazadas = leer(LLAVES.rechazadas, []).length;
  $('estadoConexion').textContent = modoDemo() ? 'MODO DEMOSTRACIÓN' : (navigator.onLine ? 'En línea' : 'Sin conexión');
  $('estadoCatalogo').textContent = `${estado.productos.length} productos` +
    (estado.fechaCatalogo ? ` · sincronizado ${new Date(estado.fechaCatalogo).toLocaleString('es-PE', { timeZone: 'America/Lima' })}` : '');
  $('btnPendientes').classList.toggle('hidden', pendientes === 0);
  $('btnPendientes').textContent = `${pendientes} venta(s) por enviar`;
  $('btnRechazadas').classList.toggle('hidden', rechazadas === 0);
  $('btnRechazadas').textContent = `${rechazadas} venta(s) rechazada(s)`;
}

/* ============================================================
 * 9. CONFIGURACIÓN
 * ============================================================ */

function abrirConfig() {
  if (modalAbierto()) return;
  $('cfgUrl').value = estado.config.url;
  $('cfgClave').value = estado.config.clave;
  $('modalConfig').classList.remove('hidden');
  $('cfgUrl').focus();
}

function cerrarConfig() {
  $('modalConfig').classList.add('hidden');
  $('buscador').focus();
}

function guardarConfig(evento) {
  evento.preventDefault();
  const url = $('cfgUrl').value.trim();
  const clave = $('cfgClave').value.trim();
  if (url && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) {
    avisar('La URL debe ser de script.google.com y terminar en /exec', 'error');
    return;
  }
  if (url !== estado.config.url) {
    if (leer(LLAVES.pendientes, []).length) {
      avisar('Hay ventas por enviar. Envíalas antes de cambiar la URL.', 'error');
      return;
    }
    // Nunca mezclar datos de demostración (u otra hoja) con la nueva conexión.
    estado.carrito = [];
    estado.filaCarrito = -1;
    cargarCatalogo(url ? { productos: [], promociones: [] } : CATALOGO_DEMO);
  }
  estado.config = { url, clave };
  guardar(LLAVES.config, estado.config);
  guardarCatalogo();
  cerrarConfig();
  pintarCarrito();
  pintarResumen();
  pintarEstado();
  if (url) sincronizar();
}

/* ============================================================
 * 10. TECLADO Y EVENTOS
 * ============================================================ */

function teclasCobro(e) {
  const atajos = { e: 'Efectivo', y: 'Yape', p: 'Plin', t: 'Tarjeta' };
  const letra = e.key.toLowerCase();
  if (e.key === 'Escape') { e.preventDefault(); cerrarCobro(); return; }
  if (atajos[letra] && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); elegirMetodo(atajos[letra]); return; }
  if (e.key === 'Enter') {
    if (document.activeElement === $('btnCancelarCobro')) return;
    e.preventDefault();
    if (e.repeat) return; // tecla mantenida
    if (estado.metodo !== 'Efectivo' && estado.teclasCobro >= 4) {
      estado.teclasCobro = 0;
      $('cobroError').textContent = 'Se detectó un escaneo. Presiona Enter otra vez para confirmar.';
      return;
    }
    confirmarVenta();
    return;
  }
  if (/^\d$/.test(e.key)) estado.teclasCobro += 1;
}

function teclasGlobales(e) {
  // Bloquea la función del navegador en nuestras teclas.
  if (['F2', 'F4', 'F6', 'F8', 'F9'].includes(e.key)) e.preventDefault();

  if (!$('modalConfig').classList.contains('hidden')) {
    if (e.key === 'Escape') cerrarConfig();
    return;
  }
  if (!$('modalCobro').classList.contains('hidden')) { teclasCobro(e); return; }

  const buscador = $('buscador');
  const vacio = buscador.value === '';

  switch (e.key) {
    case 'F2': buscador.focus(); buscador.select(); return;
    case 'F4': pedirCantidad(); return;
    case 'F6':
      if (estado.carrito.length && confirm('¿Anular toda la venta actual?')) {
        estado.carrito = [];
        estado.filaCarrito = -1;
        pintarCarrito();
      }
      buscador.focus();
      return;
    case 'F8': sincronizar(); return;
    case 'F9': abrirCobro(); return;
    case 'Escape': limpiarBuscador(); buscador.focus(); return;
    case 'Enter':
      // Fuera del buscador, Enter conserva su función normal en botones.
      if (document.activeElement === buscador) { e.preventDefault(); if (!e.repeat) confirmarBusqueda(); }
      return;
    case 'ArrowDown':
    case 'ArrowUp': {
      e.preventDefault();
      const paso = e.key === 'ArrowDown' ? 1 : -1;
      const mover = (i, largo) => Math.max(0, Math.min(largo - 1, i + paso));
      if (vacio) { estado.filaCarrito = mover(estado.filaCarrito, estado.carrito.length); pintarCarrito(); }
      else { estado.filaResultado = mover(estado.filaResultado, estado.resultados.length); pintarResultados(); }
      return;
    }
  }

  // + / - / Supr actúan sobre el carrito solo con el buscador vacío.
  if (vacio && !e.ctrlKey && !e.metaKey) {
    const item = estado.carrito[estado.filaCarrito];
    if (e.key === '+' || e.key === '-') {
      e.preventDefault();
      if (item) fijarCantidad(estado.filaCarrito, item.cantidad + (e.key === '+' ? 1 : -1));
      return;
    }
    if (e.key === 'Delete') { e.preventDefault(); quitar(estado.filaCarrito); return; }
  }

  // Lector de barras o tecleo con el foco fuera del buscador.
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && document.activeElement !== buscador) buscador.focus();
}

function conectarEventos() {
  document.addEventListener('keydown', teclasGlobales);
  $('buscador').addEventListener('input', alEscribir);

  $('resultados').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    agregarAlCarrito(estado.resultados[Number(li.dataset.i)], interpretarEntrada($('buscador').value).cantidad);
    limpiarBuscador();
    $('buscador').focus();
  });

  $('carrito').addEventListener('click', (e) => {
    const fila = e.target.closest('tr[data-i]');
    if (!fila) return;
    const i = Number(fila.dataset.i);
    const boton = e.target.closest('button[data-accion]');
    const accion = boton ? boton.dataset.accion : '';
    estado.filaCarrito = i;
    if (accion === 'mas') fijarCantidad(i, estado.carrito[i].cantidad + 1);
    else if (accion === 'menos') fijarCantidad(i, estado.carrito[i].cantidad - 1);
    else if (accion === 'quitar') quitar(i);
    else if (accion === 'editar') pedirCantidad();
    else pintarCarrito();
    $('buscador').focus();
  });

  document.querySelectorAll('.metodo').forEach((b) => b.addEventListener('click', () => elegirMetodo(b.dataset.metodo)));
  $('recibido').addEventListener('input', calcularVuelto);
  $('btnCobrar').addEventListener('click', abrirCobro);
  $('btnConfirmar').addEventListener('click', confirmarVenta);
  $('btnCancelarCobro').addEventListener('click', cerrarCobro);
  $('btnSincronizar').addEventListener('click', () => sincronizar().then(() => $('buscador').focus()));
  $('btnPendientes').addEventListener('click', enviarPendientes);
  $('btnRechazadas').addEventListener('click', () => {
    const lista = leer(LLAVES.rechazadas, []);
    alert('Registra estas ventas a mano en Sheets:\n\n' +
      lista.map((v) => `${v.ticketId} · ${soles(totalVenta(v))} · ${v.metodo} · ${v.error}`).join('\n'));
  });
  $('btnConfig').addEventListener('click', abrirConfig);
  $('btnCerrarConfig').addEventListener('click', cerrarConfig);
  $('formConfig').addEventListener('submit', guardarConfig);

  window.addEventListener('online', () => { pintarEstado(); enviarPendientes(); });
  window.addEventListener('offline', pintarEstado);
  setInterval(() => { enviarPendientes(); pintarResumen(); }, 30000);
}

/* ============================================================
 * 11. INICIO
 * ============================================================ */

function iniciar() {
  estado.config = leer(LLAVES.config, estado.config);

  // 1) Copia local primero: búsquedas disponibles al instante.
  const copia = leer(LLAVES.catalogo, null);
  if (modoDemo()) cargarCatalogo(copia && !copia.url ? copia : CATALOGO_DEMO);
  else if (copia && copia.url === estado.config.url) cargarCatalogo(copia);

  estado.carrito = leer(LLAVES.carrito, []);
  estado.carrito.forEach((item) => {
    item.producto = estado.porCodigo.get(item.producto.codigo) || item.producto;
  });
  estado.filaCarrito = estado.carrito.length - 1;

  conectarEventos();
  pintarCarrito();
  pintarResumen();
  pintarEstado();
  $('buscador').focus();

  // 2) Actualización desde Sheets en segundo plano.
  if (!modoDemo()) sincronizar();
}

iniciar();

/**
 * POS multinegocio - Núcleo: sesión, API, caja y modo offline.
 * Los paneles de administración están en panel.js.
 */
'use strict';

/* ============================================================
 * 1. BASE
 * ============================================================ */

const CONFIG = window.POS_CONFIG;
// "Mostrador" era el nombre de prueba: si tu config.js aún lo trae, se usa el nombre por defecto.
const MARCA = (CONFIG.MARCA && CONFIG.MARCA !== 'Mostrador') ? CONFIG.MARCA : 'SISTEMA DE VENTAS';
const METODOS = ['Efectivo', 'Yape', 'Plin', 'Tarjeta', 'Crédito'];
const MAX_RESULTADOS = 12;
const MAX_VUELTO_CENTIMOS = 100000; // S/ 1000: frena códigos escaneados en "Paga con"

const $ = (id) => document.getElementById(id);

function leer(llave, porDefecto) {
  try {
    const texto = localStorage.getItem(llave);
    return texto ? JSON.parse(texto) : porDefecto;
  } catch (e) {
    return porDefecto;
  }
}

function guardar(llave, valor) {
  try {
    localStorage.setItem(llave, JSON.stringify(valor));
    return true;
  } catch (e) {
    avisar('No se pudo guardar en este navegador', 'error');
    return false;
  }
}

const estado = {
  sesion: null,            // { token, usuario, negocio }
  vista: '',
  productos: [],
  porCodigo: new Map(),
  promociones: [],
  clientes: [],            // clientes con su deuda (fiado)
  promos: new Map(),
  fechaCatalogo: null,
  turno: null,             // turno de caja abierto del usuario
  carrito: [],
  filaCarrito: -1,
  resultados: [],
  filaResultado: 0,
  metodo: 'Efectivo',
  teclasCobro: 0
};

/** Cada negocio tiene sus propios datos locales: nunca se mezclan. */
const llave = (nombre) => `pos_${estado.sesion.negocio.id}_${nombre}`;

const aCentimos = (soles) => Math.round(Number(soles) * 100);
const soles = (centimos) => 'S/ ' + (centimos / 100).toFixed(2);
const normalizar = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const escapar = (t) => String(t).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fechaLima = (fecha = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(fecha);

let temporizadorAviso;
function avisar(mensaje, tipo = 'ok') {
  const caja = $('aviso');
  caja.textContent = mensaje;
  caja.className = `aviso ${tipo === 'error' ? 'error-aviso' : tipo}`;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => caja.classList.add('hidden'), 3800);
}

/* ============================================================
 * 2. DIÁLOGO DE FORMULARIO REUTILIZABLE
 * ============================================================ */

/**
 * campos: [{ nombre, etiqueta, tipo, valor, opciones, soloLectura }]
 * alEnviar(valores) puede lanzar un Error: se muestra sin cerrar el diálogo.
 */
function abrirFormulario({ titulo, texto = '', secreto = '', campos = [], boton = 'Guardar', obligatorio = false, alEnviar }) {
  const dialogo = $('dialogoForm');
  const form = $('formDialogo');
  dialogo.classList.remove('ancho');
  dialogo.oninput = dialogo.onclick = form.oninput = form.onclick = null; // limpia lo de formularios anteriores
  const control = (c) => {
    if (c.tipo === 'select') {
      return `<select name="${c.nombre}">${c.opciones.map((o) =>
        `<option value="${escapar(o)}" ${o === c.valor ? 'selected' : ''}>${escapar(o)}</option>`).join('')}</select>`;
    }
    return `<input name="${c.nombre}" type="${c.tipo || 'text'}" value="${escapar(c.valor ?? '')}"
      ${c.tipo === 'number' ? 'step="any"' : ''} ${c.accept ? `accept="${c.accept}"` : ''} ${c.soloLectura ? 'readonly' : ''} autocomplete="off">`;
  };
  form.innerHTML = `
    <h2>${escapar(titulo)}</h2>
    ${texto ? `<p class="nota">${escapar(texto)}</p>` : ''}
    ${secreto ? `<div class="secreto">${escapar(secreto)}</div>` : ''}
    ${campos.map((c) => `<label class="campo">${escapar(c.etiqueta)}${control(c)}</label>`).join('')}
    <p class="error" role="alert"></p>
    <div class="acciones">
      ${obligatorio || !alEnviar ? '' : '<button type="button" class="btn" data-cerrar>Cancelar</button>'}
      <button type="submit" class="btn btn-primario">${escapar(boton)}</button>
    </div>`;

  dialogo.oncancel = (e) => { if (obligatorio) e.preventDefault(); };
  const cancelar = form.querySelector('[data-cerrar]');
  if (cancelar) cancelar.onclick = () => dialogo.close();

  form.onsubmit = async (e) => {
    e.preventDefault();
    const enviar = form.querySelector('[type=submit]');
    const valores = Object.fromEntries(new FormData(form));
    enviar.disabled = true;
    try {
      if (alEnviar) await alEnviar(valores);
      // Si alEnviar abrió otro formulario, no se cierra.
      if (form.contains(enviar)) dialogo.close();
    } catch (error) {
      form.querySelector('.error').textContent = error.message;
      enviar.disabled = false;
    }
  };
  if (!dialogo.open) dialogo.showModal();
  const primero = form.querySelector('input:not([readonly]), select');
  if (primero) primero.focus();
}

/* ============================================================
 * 3. API Y SESIÓN
 * ============================================================ */

class ErrorApi extends Error {
  constructor(mensaje, codigo) {
    super(mensaje);
    this.codigo = codigo;
  }
}

async function api(accion, datos = {}) {
  const token = estado.sesion ? estado.sesion.token : undefined;
  const control = new AbortController();
  const limite = setTimeout(() => control.abort(), 45000);
  let respuesta;
  try {
    // text/plain evita el preflight CORS de Apps Script.
    const r = await fetch(CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...datos, accion, token }),
      signal: control.signal,
      cache: 'no-store'
    });
    respuesta = await r.json();
  } catch (e) {
    throw new ErrorApi('Sin conexión con el servidor', 'RED');
  } finally {
    clearTimeout(limite);
  }
  if (!respuesta.ok) {
    // Solo se cierra si la respuesta corresponde a la sesión actual.
    if (respuesta.codigo === 'SESION' && estado.sesion && estado.sesion.token === token) {
      mostrarLogin(respuesta.error);
    }
    throw new ErrorApi(respuesta.error, respuesta.codigo);
  }
  return respuesta;
}

function mostrarLogin(mensaje = '') {
  estado.sesion = null;
  localStorage.removeItem('pos_sesion');
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  $('app').classList.add('hidden');
  $('pantallaLogin').classList.remove('hidden');
  $('formLogin').reset();
  $('errorLogin').textContent = mensaje ||
    (CONFIG.API_URL ? '' : 'Falta configurar API_URL en el archivo config.js');
  $('formLogin').usuario.focus();
}

async function iniciarSesion(evento) {
  evento.preventDefault();
  if (!CONFIG.API_URL) return;
  const form = $('formLogin');
  const boton = form.querySelector('button');
  boton.disabled = true;
  boton.textContent = 'Ingresando...';
  $('errorLogin').textContent = '';
  try {
    const r = await api('login', { usuario: form.usuario.value, clave: form.clave.value });
    estado.sesion = { token: r.token, usuario: r.usuario, negocio: r.negocio };
    guardar('pos_sesion', estado.sesion);
    abrirApp();
  } catch (e) {
    $('errorLogin').textContent = e.message;
  } finally {
    boton.disabled = false;
    boton.textContent = 'Ingresar';
  }
}

function pedirCambioClave(obligatorio) {
  abrirFormulario({
    titulo: obligatorio ? 'Crea tu contraseña' : 'Cambiar contraseña',
    texto: obligatorio ? 'Estás usando una contraseña temporal. Cámbiala para continuar (mínimo 8 caracteres).' : 'Mínimo 8 caracteres.',
    obligatorio,
    campos: [
      { nombre: 'actual', etiqueta: obligatorio ? 'Contraseña temporal' : 'Contraseña actual', tipo: 'password' },
      { nombre: 'nueva', etiqueta: 'Nueva contraseña', tipo: 'password' },
      { nombre: 'repetir', etiqueta: 'Repite la nueva contraseña', tipo: 'password' }
    ],
    alEnviar: async (v) => {
      if (v.nueva !== v.repetir) throw new Error('Las contraseñas nuevas no coinciden');
      await api('cambiarClave', { actual: v.actual, nueva: v.nueva });
      estado.sesion.usuario.debeCambiar = false;
      guardar('pos_sesion', estado.sesion);
      avisar('Contraseña actualizada');
      if (obligatorio) setTimeout(abrirApp, 0);
    }
  });
}

/** Solo el superadmin: el usuario de los demás lo administra el dueño del negocio. */
function pedirCambioUsuario() {
  abrirFormulario({
    titulo: 'Cambiar usuario',
    texto: `Tu usuario actual es "${estado.sesion.usuario.usuario}". Escribe el nuevo y confirma con tu contraseña.`,
    campos: [
      { nombre: 'nuevo', etiqueta: 'Nuevo usuario' },
      { nombre: 'clave', etiqueta: 'Tu contraseña actual', tipo: 'password' }
    ],
    boton: 'Cambiar usuario',
    alEnviar: async (v) => {
      const r = await api('cambiarUsuario', { nuevo: v.nuevo, clave: v.clave });
      estado.sesion.usuario.usuario = r.usuario;
      guardar('pos_sesion', estado.sesion);
      avisar(`Ahora ingresas con "${r.usuario}"`);
    }
  });
}

async function cerrarSesion() {
  const pendientes = estado.sesion.negocio ? leer(llave('pendientes'), []).length : 0;
  if (pendientes && !confirm(`Hay ${pendientes} venta(s) sin enviar. Quedarán guardadas en esta PC hasta que alguien del mismo negocio ingrese. ¿Salir?`)) return;
  try { await api('logout'); } catch (e) { /* sin conexión: se cierra localmente */ }
  mostrarLogin();
}

/* ============================================================
 * 4. NAVEGACIÓN POR ROL
 * ============================================================ */

const VISTAS = {
  inicio: 'Inicio', compras: 'Compras', pedidos: 'Pedidos y cotizaciones', vender: 'Vender', productos: 'Productos', inventario: 'Inventario', promociones: 'Promociones',
  ventas: 'Ventas y reportes', clientes: 'Clientes', cajas: 'Cierres de caja', movimientos: 'Gastos y retiros',
  usuarios: 'Usuarios', actividad: 'Actividad', negocios: 'Negocios', pagos: 'Pagos'
};
/** Íconos del menú (trazo simple, 24x24). */
const ICONOS = {
  inicio: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10M10 20v-5h4v5"/>',
  compras: '<path d="M3 7h13v10H3zM16 10h3.5L22 13v4h-6"/><circle cx="7" cy="18" r="1.6"/><circle cx="18" cy="18" r="1.6"/>',
  pedidos: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M9 3.5h6v3H9zM9 11h6M9 15h4"/>',
  vender: '<path d="M3 4h2l2.4 11h10.2L20 7H6.2"/><circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>',
  productos: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  inventario: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  promociones: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  ventas: '<path d="M4 4v16h16"/><path d="m8 15 3.5-4 3 2.5L20 7"/>',
  clientes: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6"/>',
  cajas: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 9.5v.01M17.5 14.5v.01"/>',
  movimientos: '<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
  usuarios: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  actividad: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  negocios: '<path d="M3 21h18M5 21V8l7-4 7 4v13"/><path d="M9 21v-6h6v6M9 11h.01M15 11h.01"/>',
  pagos: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6.5 15h3"/>'
};
const icono = (v) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONOS[v] || ''}</svg>`;

const VISTAS_POR_ROL = {
  superadmin: ['negocios', 'pagos', 'actividad'],
  admin: ['inicio', 'vender', 'pedidos', 'productos', 'inventario', 'compras', 'promociones', 'ventas', 'clientes', 'cajas', 'movimientos', 'usuarios', 'actividad'],
  cajero: ['vender', 'pedidos', 'clientes']
};

function abrirApp() {
  const { usuario, negocio } = estado.sesion;
  $('pantallaLogin').classList.add('hidden');
  if (usuario.debeCambiar) {
    $('app').classList.add('hidden');
    pedirCambioClave(true);
    return;
  }
  $('app').classList.remove('hidden');
  $('cuentaNombre').textContent = usuario.nombre;
  $('btnUsuario').classList.toggle('hidden', usuario.rol !== 'superadmin');
  $('cuentaNegocio').textContent = negocio ? negocio.nombre : 'Superadministrador';
  $('menu').innerHTML = VISTAS_POR_ROL[usuario.rol]
    .map((v) => `<button type="button" data-vista="${v}">${icono(v)}<span>${VISTAS[v]}</span></button>`).join('');

  cargarCatalogo({ productos: [], promociones: [], fecha: null });
  estado.carrito = [];
  estado.turno = null;
  if (negocio) {
    const copia = leer(llave('catalogo'), null);
    if (copia) cargarCatalogo(copia); // búsquedas instantáneas desde el primer segundo
    estado.turno = leer(llave(`turno_${usuario.usuario}`), null);
    estado.carrito = leer(llave('carrito'), []);
    estado.pedidoActivo = estado.carrito.length ? leer(llave('pedidoActivo'), null) : null;
    estado.carrito.forEach((i) => { i.producto = estado.porCodigo.get(i.producto.codigo) || i.producto; });
    estado.filaCarrito = estado.carrito.length - 1;
    pintarCarrito();
    pintarResumen();
    pintarBannerPedido();
  }
  actualizarInsignias();
  irA(VISTAS_POR_ROL[usuario.rol][0]);
  if (negocio) sincronizar();
}

function irA(vista) {
  estado.vista = vista;
  $('titulo').textContent = VISTAS[vista];
  document.querySelectorAll('#menu button').forEach((b) =>
    b.toggleAttribute('aria-current', false) || (b.dataset.vista === vista && b.setAttribute('aria-current', 'page')));
  const caja = vista === 'vender';
  $('vistaVender').classList.toggle('hidden', !caja);
  $('vistaPanel').classList.toggle('hidden', caja);
  $('btnSincronizar').classList.toggle('hidden', !caja);
  Caja.pintar();
  pintarEstado();
  if (caja) { pintarCarrito(); pintarResumen(); $('buscador').focus(); }
  else window.Panel.mostrar(vista);
}

/* ============================================================
 * 5. CATÁLOGO Y BÚSQUEDA
 * ============================================================ */

function cargarCatalogo(datos) {
  estado.productos = datos.productos.map((p) => ({ ...p, indice: normalizar(p.nombre) }));
  estado.porCodigo = new Map(estado.productos.map((p) => [p.codigo, p]));
  estado.promociones = datos.promociones;
  estado.clientes = datos.clientes || [];
  estado.promos = new Map();
  datos.promociones.forEach(({ codigo, mensaje }) => {
    if (!estado.promos.has(codigo)) estado.promos.set(codigo, []);
    estado.promos.get(codigo).push(mensaje);
  });
  estado.fechaCatalogo = datos.fecha;
  estado.carrito.forEach((i) => { i.producto = estado.porCodigo.get(i.producto.codigo) || i.producto; });
}

function guardarCatalogo() {
  guardar(llave('catalogo'), {
    productos: estado.productos.map(({ indice, fila, ...p }) => p),
    promociones: estado.promociones,
    clientes: estado.clientes,
    fecha: estado.fechaCatalogo
  });
}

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
    if (p !== exacto && (p.codigo.startsWith(consulta) || palabras.every((w) => p.indice.includes(w)))) lista.push(p);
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
        <li data-i="${i}" class="${i === estado.filaResultado ? 'fila-activa' : ''}">
          <span>${escapar(p.nombre)}<small>${escapar(p.codigo)}</small></span>
          <span><b>${soles(aCentimos(p.precioUnidad))}</b><small class="${p.stock > 0 ? '' : 'mal'}">Stock ${p.stock}</small></span>
        </li>`).join('')
    : '<li>No hay productos con ese nombre o código</li>';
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

function confirmarBusqueda() {
  const { cantidad, consulta } = interpretarEntrada($('buscador').value);
  if (!consulta) return;
  let producto = estado.porCodigo.get(consulta);
  // Un código largo desconocido NO debe agregar un producto parecido.
  if (!producto && !/^\d{6,}$/.test(consulta)) producto = estado.resultados[estado.filaResultado];
  if (!producto) {
    avisar(`Producto no encontrado: ${consulta}`, 'error');
    $('buscador').select();
    return;
  }
  agregarAlCarrito(producto, cantidad);
  limpiarBuscador();
}

/* ============================================================
 * 6. CARRITO
 * ============================================================ */

function precioAplicado(p, cantidad) {
  const mayor = p.minMayor > 0 && p.precioMayor > 0 && cantidad >= p.minMayor;
  return { tipo: mayor ? 'MAYOR' : 'UNIDAD', centimos: aCentimos(mayor ? p.precioMayor : p.precioUnidad) };
}

/** Precio de una línea del carrito. Si viene de un pedido, se respeta el precio que se ofreció al cliente. */
function precioItem({ producto, cantidad, fijo }) {
  const normal = precioAplicado(producto, cantidad);
  return fijo === undefined || fijo === null ? normal : { tipo: normal.tipo, centimos: fijo };
}

function totales() {
  let total = 0, subtotal = 0, unidades = 0;
  estado.carrito.forEach((item) => {
    const { producto, cantidad } = item;
    total += precioItem(item).centimos * cantidad;
    subtotal += aCentimos(producto.precioUnidad) * cantidad;
    unidades += cantidad;
  });
  return { total, subtotal, unidades, ahorro: subtotal - total };
}

function agregarAlCarrito(producto, cantidad) {
  if (producto.precioUnidad <= 0) { avisar(`"${producto.nombre}" no tiene precio`, 'error'); return; }
  let i = estado.carrito.findIndex((x) => x.producto.codigo === producto.codigo);
  const esNuevo = i === -1;
  if (esNuevo) i = estado.carrito.push({ producto, cantidad: 0 }) - 1;
  estado.carrito[i].cantidad += cantidad;
  estado.filaCarrito = i;
  pintarCarrito();
  if (esNuevo && estado.promos.has(producto.codigo)) {
    const caja = $('sugerencias');
    caja.classList.remove('destello');
    void caja.offsetWidth;
    caja.classList.add('destello');
  }
  if (estado.carrito[i].cantidad > producto.stock) {
    avisar(`Stock registrado de "${producto.nombre}": ${producto.stock}`, 'alerta');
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
  if (!estado.carrito.length) soltarPedido();
  estado.filaCarrito = Math.min(i, estado.carrito.length - 1);
  pintarCarrito();
}

/* ---------- Pedidos: se arman en la caja y se entregan cobrándolos ---------- */

function soltarPedido() {
  estado.pedidoActivo = null;
  guardar(llave('pedidoActivo'), null);
  pintarBannerPedido();
}

function pintarBannerPedido() {
  const p = estado.pedidoActivo;
  $('bannerPedido').classList.toggle('hidden', !p);
  if (p) $('bannerPedidoTexto').textContent = `Entregando el pedido de ${p.cliente}. Se respetan los precios ofrecidos.`;
}

/** Carga un pedido guardado en el carrito para cobrarlo. */
function cargarPedidoEnCaja(pedido) {
  if (estado.carrito.length && !confirm('El carrito actual se reemplazará por el pedido. ¿Continuar?')) return;
  const faltan = [];
  estado.carrito = [];
  pedido.items.forEach((it) => {
    const producto = estado.porCodigo.get(it.codigo);
    if (!producto) { faltan.push(it.nombre); return; }
    estado.carrito.push({ producto, cantidad: it.cantidad, fijo: aCentimos(it.precio) });
  });
  estado.filaCarrito = estado.carrito.length - 1;
  estado.pedidoActivo = { id: pedido.id, cliente: pedido.cliente };
  guardar(llave('pedidoActivo'), estado.pedidoActivo);
  irA('vender');
  pintarBannerPedido();
  if (faltan.length) avisar(`No se cargaron productos que ya no existen: ${faltan.join(', ')}`, 'alerta');
}

/** Guarda el carrito como cotización o pedido (en lugar de cobrarlo ahora). */
function guardarComoPedido() {
  if (!estado.carrito.length) { avisar('Agrega productos al carrito primero', 'alerta'); return; }
  if (!navigator.onLine) { avisar('Guardar pedidos requiere conexión a internet', 'error'); return; }
  const ordenados = [...estado.clientes].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const otro = '— Otro cliente (escribe el nombre abajo) —';
  const etiqueta = (c) => `${c.nombre} · ${c.id.slice(-4)}`;
  abrirFormulario({
    titulo: 'Guardar como cotización o pedido',
    texto: `${estado.carrito.length} producto(s) por ${$('total').textContent}. Los precios quedan fijos para la entrega.`,
    campos: [
      { nombre: 'tipo', etiqueta: 'Qué es', tipo: 'select', opciones: ['Pedido', 'Cotización'] },
      { nombre: 'cliente', etiqueta: 'Cliente', tipo: 'select', opciones: [otro, ...ordenados.map(etiqueta)] },
      { nombre: 'nombre', etiqueta: 'Nombre del cliente (si no está en la lista)' },
      { nombre: 'entrega', etiqueta: 'Fecha de entrega (opcional)', tipo: 'date' },
      { nombre: 'nota', etiqueta: 'Nota (opcional)' }
    ],
    boton: 'Guardar',
    alEnviar: async (v) => {
      const cliente = ordenados.find((c) => etiqueta(c) === v.cliente);
      await api('guardarPedido', { pedido: {
        tipo: v.tipo, clienteId: cliente ? cliente.id : '', cliente: v.nombre, entrega: v.entrega, nota: v.nota,
        items: estado.carrito.map((item) => {
          const precio = precioItem(item);
          return { codigo: item.producto.codigo, nombre: item.producto.nombre, cantidad: item.cantidad, precio: precio.centimos / 100, tipo: precio.tipo };
        })
      } });
      estado.carrito = [];
      estado.filaCarrito = -1;
      soltarPedido();
      pintarCarrito();
      avisar(`${v.tipo} guardado. Lo encuentras en Pedidos.`);
    }
  });
}

function pedirCantidad() {
  const i = estado.filaCarrito;
  const item = estado.carrito[i];
  if (!item) return;
  abrirFormulario({
    titulo: item.producto.nombre,
    campos: [{ nombre: 'cantidad', etiqueta: 'Cantidad', tipo: 'number', valor: item.cantidad }],
    boton: 'Cambiar cantidad',
    alEnviar: (v) => {
      const n = Number(v.cantidad);
      if (!Number.isInteger(n) || n < 1 || n > 9999) throw new Error('Escribe un número entero entre 1 y 9999');
      fijarCantidad(i, n);
    }
  });
  $('formDialogo').cantidad.select();
}

function pintarCarrito() {
  if (!estado.sesion || !estado.sesion.negocio) return;
  $('carrito').innerHTML = estado.carrito.map((item, i) => {
    const { producto, cantidad } = item;
    const precio = precioItem(item);
    return `
      <tr data-i="${i}" class="${i === estado.filaCarrito ? 'fila-activa' : ''}">
        <td><b>${escapar(producto.nombre)}</b><small>${escapar(producto.codigo)}</small>
          ${cantidad > producto.stock ? '<small class="mal">Supera el stock</small>' : ''}</td>
        <td class="centro">
          <button type="button" class="paso" data-accion="menos" aria-label="Restar">−</button>
          <button type="button" class="cantidad" data-accion="editar">${cantidad}</button>
          <button type="button" class="paso" data-accion="mas" aria-label="Sumar">+</button>
        </td>
        <td class="num">${soles(precio.centimos)}${precio.tipo === 'MAYOR' ? '<small class="mayor">Precio por mayor</small>' : ''}</td>
        <td class="num"><b>${soles(precio.centimos * cantidad)}</b></td>
        <td><button type="button" class="quitar" data-accion="quitar" aria-label="Quitar">✕</button></td>
      </tr>`;
  }).join('');

  const t = totales();
  $('carritoVacio').classList.toggle('hidden', estado.carrito.length > 0);
  $('totalUnidades').textContent = t.unidades;
  $('subtotal').textContent = soles(t.subtotal);
  $('ahorro').textContent = soles(t.ahorro);
  $('total').textContent = soles(t.total);
  $('btnCobrar').disabled = !estado.carrito.length;

  const mensajes = [...new Set(estado.carrito.flatMap((i) => estado.promos.get(i.producto.codigo) || []))];
  $('sugerencias').classList.toggle('hidden', !mensajes.length);
  $('listaSugerencias').innerHTML = mensajes.map((m) => `<li>${escapar(m)}</li>`).join('');

  const activa = $('carrito').querySelector('.fila-activa');
  if (activa) activa.scrollIntoView({ block: 'nearest' });
  guardar(llave('carrito'), estado.carrito);
}

/* ============================================================
 * 7. COBRO
 * ============================================================ */

function abrirCobro() {
  if (!estado.carrito.length || document.querySelector('dialog[open]')) return;
  limpiarBuscador();
  $('cobroTotal').textContent = soles(totales().total);
  $('recibido').value = '';
  $('dialogoCobro').showModal();
  elegirMetodo('Efectivo');
}

function elegirMetodo(metodo) {
  estado.metodo = metodo;
  estado.teclasCobro = 0;
  document.querySelectorAll('.metodo').forEach((b) => b.classList.toggle('activo', b.dataset.metodo === metodo));
  $('zonaEfectivo').classList.toggle('hidden', metodo !== 'Efectivo');
  $('zonaCredito').classList.toggle('hidden', metodo !== 'Crédito');
  if (metodo === 'Crédito') {
    llenarClientes();
    $('clienteCredito').focus();
  } else {
    (metodo === 'Efectivo' ? $('recibido') : $('btnConfirmar')).focus();
  }
  calcularVuelto();
}

function calcularVuelto() {
  const total = totales().total;
  const texto = $('recibido').value.trim().replace(',', '.');
  let r = { valido: true, centimos: 0, error: '' };
  if (estado.metodo === 'Efectivo' && texto) {
    const recibido = aCentimos(texto);
    if (!/^\d+(\.\d{1,2})?$/.test(texto)) r = { valido: false, centimos: 0, error: 'Monto no válido' };
    else if (recibido < total) r = { valido: false, centimos: 0, error: `Falta ${soles(total - recibido)}` };
    else if (recibido - total > MAX_VUELTO_CENTIMOS) r = { valido: false, centimos: 0, error: 'Monto demasiado alto, revisa' };
    else r.centimos = recibido - total;
  }
  $('vuelto').textContent = soles(r.centimos);
  $('cobroError').textContent = r.error;
  return r;
}

function generarTicketId() {
  const marca = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const azar = Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => n.toString(16).padStart(2, '0')).join('');
  return `T-${marca}-${azar.toUpperCase()}`;
}

function confirmarVenta() {
  if (!$('dialogoCobro').open || !estado.carrito.length) return;
  const pago = calcularVuelto();
  if (!pago.valido) return;
  if (estado.metodo === 'Crédito' && !$('clienteCredito').value) {
    $('cobroError').textContent = 'Elige el cliente al que se le fía';
    return;
  }
  const venta = {
    ticketId: generarTicketId(),
    timestamp: new Date().toISOString(),
    metodo: estado.metodo,
    usuario: estado.sesion.usuario.usuario,
    turnoId: estado.turno ? estado.turno.id : '',
    clienteId: estado.metodo === 'Crédito' ? $('clienteCredito').value : '',
    pedidoId: estado.pedidoActivo ? estado.pedidoActivo.id : undefined,
    items: estado.carrito.map((item) => {
      const { producto, cantidad } = item;
      const precio = precioItem(item);
      return { codigo: producto.codigo, nombre: producto.nombre, cantidad, precio: precio.centimos / 100, tipo: precio.tipo };
    })
  };
  // Primero se asegura la venta en disco; después se limpia el carrito.
  if (!guardar(llave('pendientes'), [...leer(llave('pendientes'), []), venta])) {
    $('cobroError').textContent = 'No se pudo guardar la venta. No cierres esta ventana.';
    return;
  }
  const recibido = estado.metodo === 'Efectivo' ? totalVenta(venta) + pago.centimos : null;
  Caja.recordarVenta(venta, recibido, pago.centimos);
  descontarStock(venta);
  guardarCatalogo();
  estado.carrito = [];
  estado.filaCarrito = -1;
  soltarPedido();
  $('dialogoCobro').close();
  pintarCarrito();
  pintarResumen();
  pintarEstado();
  $('buscador').focus();
  avisar(`Venta registrada. Vuelto: ${soles(pago.centimos)}`);
  enviarPendientes();
  if ($('autoImprimir').checked) Caja.imprimirUltima();
}

function descontarStock(venta) {
  venta.items.forEach((item) => {
    const p = estado.porCodigo.get(item.codigo);
    if (p) p.stock -= item.cantidad;
  });
  // Una venta fiada aumenta la deuda del cliente también en la copia local.
  if (venta.metodo === 'Crédito') {
    const c = estado.clientes.find((x) => x.id === venta.clienteId);
    if (c) c.saldo = (aCentimos(c.saldo) + totalVenta(venta)) / 100;
  }
}

const totalVenta = (v) => v.items.reduce((s, i) => s + aCentimos(i.precio) * i.cantidad, 0);

/** Lo confirmado por el servidor más lo que aún está en cola. */
function pintarResumen() {
  if (!estado.sesion || !estado.sesion.negocio) return;
  const guardado = leer(llave('resumen'), null);
  const r = guardado && guardado.fecha === fechaLima() ? guardado : { tickets: 0, total: 0, porMetodo: {} };
  let tickets = r.tickets;
  let total = aCentimos(r.total);
  const metodos = Object.fromEntries(METODOS.map((m) => [m, aCentimos(r.porMetodo[m] || 0)]));
  leer(llave('pendientes'), [])
    .filter((v) => fechaLima(new Date(v.timestamp)) === fechaLima())
    .forEach((v) => { tickets += 1; total += totalVenta(v); metodos[v.metodo] += totalVenta(v); });
  $('resTickets').textContent = tickets;
  $('resTotal').textContent = soles(total);
  $('resMetodos').innerHTML = METODOS
    .map((m) => `<div class="metodo-fila"><span>${m}</span><span>${soles(metodos[m])}</span></div>`).join('');
}

/* ============================================================
 * 8. SINCRONIZACIÓN
 * ============================================================ */

// Envíos y descargas van de uno en uno para no mezclar el stock.
let turno = Promise.resolve();
function enSerie(tarea) {
  turno = turno.then(tarea).catch((e) => console.error(e));
  return turno;
}

async function procesarCola() {
  const sesion = estado.sesion;
  if (!sesion || !sesion.negocio) return;
  const kPendientes = llave('pendientes'), kRechazadas = llave('rechazadas'), kResumen = llave('resumen');
  while (estado.sesion === sesion) {
    const venta = leer(kPendientes, [])[0];
    if (!venta) break;
    let respuesta = null;
    try {
      respuesta = await api('venta', { venta });
    } catch (e) {
      if (e.codigo !== 'RECHAZADA') {
        if (e.codigo !== 'RED' && e.codigo !== 'SESION') avisar(`Venta en espera: ${e.message}`, 'error');
        break; // se conserva en la cola
      }
      if (!guardar(kRechazadas, [...leer(kRechazadas, []), { ...venta, error: e.message }])) break;
    }
    guardar(kPendientes, leer(kPendientes, []).filter((v) => v.ticketId !== venta.ticketId));
    if (respuesta) {
      guardar(kResumen, respuesta.resumen);
      if (respuesta.noEncontrados.length) {
        avisar(`Sin descontar stock (producto eliminado): ${respuesta.noEncontrados.join(', ')}`, 'alerta');
      }
    }
    if (estado.sesion === sesion) { pintarResumen(); pintarEstado(); }
  }
}

const enviarPendientes = () => enSerie(procesarCola);

function sincronizar() {
  const sesion = estado.sesion;
  if (!sesion || !sesion.negocio) return Promise.resolve();
  const boton = $('btnSincronizar');
  boton.disabled = true;
  return enSerie(async () => {
    try {
      await procesarCola();
      if (estado.sesion !== sesion) return;
      const datos = await api('catalogo');
      if (estado.sesion !== sesion) return;
      cargarCatalogo({ ...datos, fecha: new Date().toISOString() });
      leer(llave('pendientes'), []).forEach(descontarStock);
      guardarCatalogo();
      guardar(llave('resumen'), datos.resumen);
      Caja.fijarTurno(datos.turno);
      // El rol o el nombre pudieron cambiar desde el último ingreso.
      const cambioRol = datos.usuario.rol !== sesion.usuario.rol;
      Object.assign(sesion, { usuario: datos.usuario, negocio: datos.negocio });
      guardar('pos_sesion', sesion);
      if (cambioRol || datos.usuario.debeCambiar) { setTimeout(abrirApp, 0); return; }
      pintarCarrito();
      pintarResumen();
      alEscribir();
      actualizarInsignias();
      pintarEstado();
      avisar(`Inventario sincronizado: ${estado.productos.length} productos`);
    } catch (e) {
      if (estado.sesion !== sesion) return;
      if (e.codigo === 'CAMBIAR_CLAVE') {
        sesion.usuario.debeCambiar = true;
        abrirApp();
      } else {
        avisar(`${e.message}. Se usa la copia guardada en esta PC.`, 'error');
      }
    } finally {
      boton.disabled = false;
      pintarEstado();
    }
  });
}

function pintarEstado() {
  const negocio = estado.sesion && estado.sesion.negocio;
  const chip = $('estadoConexion');
  chip.textContent = navigator.onLine ? 'En línea' : 'Sin conexión';
  chip.className = `chip ${navigator.onLine ? '' : 'mal'}`;
  const pendientes = negocio ? leer(llave('pendientes'), []).length : 0;
  const rechazadas = negocio ? leer(llave('rechazadas'), []).length : 0;
  $('btnPendientes').classList.toggle('hidden', !pendientes);
  $('btnPendientes').textContent = `${pendientes} venta(s) por enviar`;
  $('btnRechazadas').classList.toggle('hidden', !rechazadas);
  $('btnRechazadas').textContent = `${rechazadas} venta(s) rechazada(s)`;

  // Aviso de vencimiento de la suscripción (los últimos 7 días).
  const dias = negocio ? negocio.diasRestantes : null;
  const aviso = $('estadoSuscripcion');
  const proximo = dias !== null && dias !== undefined && dias <= 7;
  aviso.classList.toggle('hidden', !proximo);
  if (proximo) {
    aviso.textContent = dias <= 0 ? 'Tu suscripción vence hoy' : `Tu suscripción vence en ${dias} día(s)`;
    aviso.className = `chip ${dias <= 3 ? 'mal' : 'neutro'}`;
  }
}

/** Menú: número de productos con stock bajo junto a Inventario. */
function actualizarInsignias() {
  const boton = document.querySelector('#menu [data-vista=inventario]');
  if (!boton) return;
  const limite = fechaLima(new Date(Date.now() + 30 * 86400000));
  const bajos = estado.productos.filter((p) => p.stock <= p.stockMin || (p.vence && p.stock > 0 && p.vence <= limite)).length;
  boton.querySelector('span').textContent = bajos ? `${VISTAS.inventario} (${bajos})` : VISTAS.inventario;
  boton.classList.toggle('alerta', bajos > 0);
}

/** Llena la lista de clientes del cobro a crédito, con su deuda actual. */
function llenarClientes(seleccionar) {
  const lista = $('clienteCredito');
  const actual = seleccionar || lista.value;
  const ordenados = [...estado.clientes].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  lista.innerHTML = '<option value="">Elige un cliente</option>' + ordenados.map((c) =>
    `<option value="${escapar(c.id)}">${escapar(c.nombre)}${c.saldo > 0 ? ` (debe ${soles(aCentimos(c.saldo))})` : ''}</option>`).join('');
  lista.value = actual || '';
}

/* ============================================================
 * 9. TECLADO Y EVENTOS
 * ============================================================ */

function teclasCobro(e) {
  const atajos = { e: 'Efectivo', y: 'Yape', p: 'Plin', t: 'Tarjeta', c: 'Crédito' };
  const letra = e.key.toLowerCase();
  if (atajos[letra] && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); elegirMetodo(atajos[letra]); return; }
  if (e.key === 'Enter') {
    if (document.activeElement === $('btnCancelarCobro')) return;
    e.preventDefault();
    if (e.repeat) return;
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
  if (!estado.sesion || estado.vista !== 'vender') return;
  if (['F2', 'F4', 'F6', 'F7', 'F8', 'F9'].includes(e.key)) e.preventDefault();
  if ($('dialogoForm').open) return; // un formulario encima del cobro (p. ej. cliente nuevo)
  if ($('dialogoCobro').open) { teclasCobro(e); return; }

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
    case 'F7': Caja.imprimirUltima(); return;
    case 'F8': sincronizar(); return;
    case 'F9': abrirCobro(); return;
    case 'Escape': limpiarBuscador(); buscador.focus(); return;
    case 'Enter':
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
  if (vacio && !e.ctrlKey && !e.metaKey) {
    const item = estado.carrito[estado.filaCarrito];
    if (e.key === '+' || e.key === '-') {
      e.preventDefault();
      if (item) fijarCantidad(estado.filaCarrito, item.cantidad + (e.key === '+' ? 1 : -1));
      return;
    }
    if (e.key === 'Delete') { e.preventDefault(); quitar(estado.filaCarrito); return; }
  }
  // El lector de barras funciona aunque el foco esté en otro lado.
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && document.activeElement !== buscador) buscador.focus();
}

function conectarEventos() {
  document.addEventListener('keydown', teclasGlobales);
  $('formLogin').addEventListener('submit', iniciarSesion);
  $('btnNuevoCliente').addEventListener('click', () => Panel.util.formularioCliente(null, (c) => {
    estado.clientes.push(c);
    llenarClientes(c.id);
    $('clienteCredito').focus();
  }));
  $('menu').addEventListener('click', (e) => {
    const boton = e.target.closest('[data-vista]');
    if (boton) irA(boton.dataset.vista);
  });
  $('btnSalir').addEventListener('click', cerrarSesion);
  $('btnGuardarPedido').addEventListener('click', guardarComoPedido);
  $('btnSoltarPedido').addEventListener('click', () => { soltarPedido(); avisar('El carrito ya no está vinculado al pedido'); });
  $('btnClave').addEventListener('click', () => pedirCambioClave(false));
  $('btnUsuario').addEventListener('click', pedirCambioUsuario);
  $('btnVerClave').addEventListener('click', () => {
    const campo = $('formLogin').clave;
    const ver = campo.type === 'password';
    campo.type = ver ? 'text' : 'password';
    $('btnVerClave').textContent = ver ? 'Ocultar' : 'Ver';
  });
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
    const boton = e.target.closest('[data-accion]');
    const accion = boton ? boton.dataset.accion : '';
    estado.filaCarrito = i;
    if (accion === 'mas') fijarCantidad(i, estado.carrito[i].cantidad + 1);
    else if (accion === 'menos') fijarCantidad(i, estado.carrito[i].cantidad - 1);
    else if (accion === 'quitar') quitar(i);
    else pintarCarrito();
    if (accion === 'editar') pedirCantidad();
    else $('buscador').focus();
  });

  document.querySelectorAll('.metodo').forEach((b) => b.addEventListener('click', () => elegirMetodo(b.dataset.metodo)));
  $('recibido').addEventListener('input', calcularVuelto);
  $('btnCobrar').addEventListener('click', abrirCobro);
  $('btnConfirmar').addEventListener('click', confirmarVenta);
  $('btnCancelarCobro').addEventListener('click', () => $('dialogoCobro').close());
  $('dialogoCobro').addEventListener('close', () => $('buscador').focus());
  $('btnSincronizar').addEventListener('click', () => sincronizar().then(() => $('buscador').focus()));
  $('btnPendientes').addEventListener('click', enviarPendientes);
  $('btnRechazadas').addEventListener('click', () => abrirFormulario({
    titulo: 'Ventas rechazadas',
    texto: 'Regístralas a mano en la hoja de ventas: ' + leer(llave('rechazadas'), [])
      .map((v) => `${v.ticketId}, ${soles(totalVenta(v))}, ${v.metodo} (${v.error})`).join(' | '),
    boton: 'Entendido'
  }));

  window.addEventListener('online', () => { pintarEstado(); enviarPendientes(); });
  window.addEventListener('offline', pintarEstado);
  setInterval(() => { enviarPendientes(); pintarResumen(); }, 30000);
}

/* ============================================================
 * 10. INICIO
 * ============================================================ */

window.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-marca]').forEach((el) => { el.textContent = MARCA; });
  document.title = `${MARCA} · Punto de venta`;
  conectarEventos();
  estado.sesion = leer('pos_sesion', null);
  if (estado.sesion && CONFIG.API_URL) abrirApp();
  else mostrarLogin();
});

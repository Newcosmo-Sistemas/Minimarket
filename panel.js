/**
 * Paneles: Productos, Promociones, Reporte de ventas, Usuarios (dueño)
 * y Negocios (superadmin). Requieren conexión.
 * El servidor vuelve a validar los permisos en cada acción.
 */
'use strict';

window.Panel = (() => {
  const contenedor = () => document.getElementById('vistaPanel');

  /* ---------- Piezas comunes ---------- */

  const chip = (texto, clase = '') => `<span class="chip ${clase}">${escapar(texto)}</span>`;
  const botonFila = (accion, i, texto) =>
    `<button type="button" class="btn btn-mini" data-accion="${accion}" data-i="${i}">${texto}</button>`;

  /** columnas: [{ titulo, clase, celda(fila, i) -> HTML ya escapado }] */
  const tabla = (columnas, filas, vacio) => !filas.length
    ? `<div class="vacio"><strong>${vacio[0]}</strong><span>${vacio[1]}</span></div>`
    : `<table class="tabla">
        <thead><tr>${columnas.map((c) => `<th class="${c.clase || ''}">${c.titulo}</th>`).join('')}</tr></thead>
        <tbody>${filas.map((f) => `<tr>${columnas.map((c) =>
          `<td class="${c.clase || ''}">${c.celda(f.dato, f.i)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>`;

  const indexar = (lista) => lista.map((dato, i) => ({ dato, i }));

  const tarjetas = (datos) => `<div class="tarjetas">${datos.map(([titulo, valor]) =>
    `<div><span class="tenue">${titulo}</span><div class="cifra">${valor}</div></div>`).join('')}</div>`;

  /** Dibuja la estructura de un panel con búsqueda, botón principal y acciones por fila. */
  function dibujar({ resumen = '', filtro, boton, lista, columnas, vacio, texto, acciones, alNuevo }) {
    const raiz = contenedor();
    raiz.innerHTML = `
      ${resumen}
      <div class="herramientas">
        ${filtro ? `<input class="filtro" placeholder="${filtro}" aria-label="${filtro}">` : ''}
        ${boton ? `<button type="button" class="btn btn-primario" data-nuevo>${boton}</button>` : ''}
      </div>
      <div class="panel tabla-panel"></div>`;
    const cuerpo = raiz.querySelector('.tabla-panel');
    const pintar = (consulta = '') => {
      const q = normalizar(consulta);
      const filas = indexar(lista).filter((f) => !q || normalizar(texto(f.dato)).includes(q)).slice(0, 300);
      cuerpo.innerHTML = tabla(columnas, filas, vacio);
    };
    pintar();
    const entrada = raiz.querySelector('.filtro');
    if (entrada) entrada.oninput = () => pintar(entrada.value);
    const nuevo = raiz.querySelector('[data-nuevo]');
    if (nuevo) nuevo.onclick = alNuevo;
    cuerpo.onclick = (e) => {
      const b = e.target.closest('[data-accion]');
      if (b) acciones[b.dataset.accion](lista[Number(b.dataset.i)]);
    };
  }

  function mensaje(titulo, detalle) {
    contenedor().innerHTML = `<div class="panel vacio"><strong>${escapar(titulo)}</strong><span>${escapar(detalle)}</span></div>`;
  }

  /** Ejecuta una acción, recarga el panel y avisa. */
  async function guardarYRecargar(accion, datos, vista, aviso) {
    await api(accion, datos);
    avisar(aviso);
    await mostrar(vista);
  }

  function confirmarBorrado(titulo, accion, datos, vista) {
    abrirFormulario({
      titulo,
      texto: 'Esta acción no se puede deshacer.',
      boton: 'Eliminar',
      alEnviar: () => guardarYRecargar(accion, datos, vista, 'Eliminado')
    });
  }

  function entregarClave(titulo, r) {
    abrirFormulario({
      titulo,
      texto: `Usuario: ${r.usuario}. Copia esta contraseña temporal ahora: no se volverá a mostrar.`,
      secreto: r.claveTemporal,
      boton: 'Ya la copié'
    });
  }

  /* ---------- Productos ---------- */

  function formularioProducto(p) {
    const nuevo = !p;
    const v = p || { codigo: '', nombre: '', categoria: '', precioUnidad: '', precioMayor: 0, minMayor: 0, stock: 0, costo: '', stockMin: 5, vence: '' };
    abrirFormulario({
      titulo: nuevo ? 'Nuevo producto' : 'Editar producto',
      campos: [
        { nombre: 'codigo', etiqueta: 'Código de barras', valor: v.codigo, soloLectura: !nuevo },
        { nombre: 'nombre', etiqueta: 'Nombre', valor: v.nombre },
        { nombre: 'categoria', etiqueta: 'Categoría', valor: v.categoria },
        { nombre: 'precioUnidad', etiqueta: 'Precio por unidad (S/)', tipo: 'number', valor: v.precioUnidad },
        { nombre: 'precioMayor', etiqueta: 'Precio por mayor (S/)', tipo: 'number', valor: v.precioMayor },
        { nombre: 'minMayor', etiqueta: 'Cantidad mínima por mayor (0 = sin mayoreo)', tipo: 'number', valor: v.minMayor },
        { nombre: 'stock', etiqueta: 'Stock', tipo: 'number', valor: v.stock },
        { nombre: 'costo', etiqueta: 'Costo de compra por unidad (S/, para calcular tu ganancia)', tipo: 'number', valor: v.costo || '' },
        { nombre: 'stockMin', etiqueta: 'Avisar cuando el stock llegue a', tipo: 'number', valor: v.stockMin },
        { nombre: 'vence', etiqueta: 'Fecha de vencimiento (opcional)', tipo: 'date', valor: v.vence || '' }
      ],
      alEnviar: (producto) => guardarYRecargar('guardarProducto',
        { producto, nuevo, stockAnterior: v.stock }, 'productos', 'Producto guardado')
    });
  }

  async function productos(vigente) {
    const datos = await api('catalogo');
    if (!vigente()) return;
    cargarCatalogo({ ...datos, fecha: new Date().toISOString() });
    leer(llave('pendientes'), []).forEach(descontarStock);
    guardarCatalogo();
    dibujar({
      filtro: 'Buscar por nombre, código o categoría',
      boton: 'Nuevo producto',
      lista: datos.productos,
      texto: (p) => `${p.nombre} ${p.codigo} ${p.categoria}`,
      vacio: ['Aún no hay productos', 'Crea el primero para empezar a vender.'],
      columnas: [
        { titulo: 'Producto', celda: (p) => `<b>${escapar(p.nombre)}</b><small>${escapar(p.codigo)}</small>` },
        { titulo: 'Categoría', celda: (p) => escapar(p.categoria) },
        { titulo: 'Unidad', clase: 'num', celda: (p) => soles(aCentimos(p.precioUnidad)) },
        { titulo: 'Por mayor', clase: 'num', celda: (p) => p.minMayor > 0 && p.precioMayor > 0
          ? `${soles(aCentimos(p.precioMayor))}<small>desde ${p.minMayor}</small>` : 'No' },
        { titulo: 'Costo', clase: 'num', celda: (p) => (p.costo > 0 ? `${soles(aCentimos(p.costo))}<small>margen ${Math.round((1 - p.costo / p.precioUnidad) * 100)}%</small>` : '<small>Sin costo</small>') },
        { titulo: 'Stock', clase: 'num', celda: (p) => chip(p.stock, p.stock > p.stockMin ? '' : 'mal') },
        { titulo: '', clase: 'num', celda: (p, i) => botonFila('editar', i, 'Editar') + ' ' + botonFila('borrar', i, 'Eliminar') }
      ],
      alNuevo: () => formularioProducto(null),
      acciones: {
        editar: formularioProducto,
        borrar: (p) => confirmarBorrado(`¿Eliminar "${p.nombre}"?`, 'eliminarProducto', { codigo: p.codigo }, 'productos')
      }
    });
    const barra = contenedor().querySelector('.herramientas');
    const nuevoBoton = barra.querySelector('[data-nuevo]');
    const agregar = (texto, accion) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.textContent = texto;
      b.onclick = accion;
      barra.insertBefore(b, nuevoBoton);
    };
    agregar('Descargar plantilla', () => window.Importar.plantilla());
    agregar('Importar Excel o CSV', () => window.Importar.abrir());
  }

  /* ---------- Promociones ---------- */

  async function promociones(vigente) {
    const datos = await api('catalogo');
    if (!vigente()) return;
    const nombres = new Map(datos.productos.map((p) => [p.codigo, p.nombre]));
    dibujar({
      boton: 'Nueva sugerencia',
      lista: datos.promociones,
      texto: (p) => p.mensaje,
      vacio: ['Sin sugerencias todavía', 'Crea una para que el cajero ofrezca un producto adicional.'],
      columnas: [
        { titulo: 'Cuando se venda', celda: (p) => `<b>${escapar(nombres.get(p.codigo) || 'Producto eliminado')}</b><small>${escapar(p.codigo)}</small>` },
        { titulo: 'El cajero ve', celda: (p) => escapar(p.mensaje) },
        { titulo: '', clase: 'num', celda: (p, i) => botonFila('borrar', i, 'Eliminar') }
      ],
      alNuevo: () => abrirFormulario({
        titulo: 'Nueva sugerencia',
        campos: [
          { nombre: 'codigo', etiqueta: 'Código del producto que la activa' },
          { nombre: 'mensaje', etiqueta: 'Mensaje para el cajero' }
        ],
        alEnviar: (v) => guardarYRecargar('guardarPromocion', v, 'promociones', 'Sugerencia guardada')
      }),
      acciones: {
        borrar: (p) => confirmarBorrado('¿Eliminar esta sugerencia?', 'eliminarPromocion',
          { codigo: p.codigo, mensaje: p.mensaje }, 'promociones')
      }
    });
  }

  /* ---------- Cierres de caja ---------- */

  async function cajas(vigente) {
    const r = await api('reporteCajas');
    if (!vigente()) return;
    const monto = (n) => soles(aCentimos(n));
    dibujar({
      filtro: 'Buscar por cajero o fecha',
      lista: r.cajas,
      texto: (c) => `${c.usuario} ${c.apertura} ${c.cierre}`,
      vacio: ['Aún no hay turnos de caja', 'Aparecerán cuando un cajero abra su caja.'],
      columnas: [
        { titulo: 'Cajero', celda: (c) => `<b>${escapar(c.usuario)}</b>${c.nota ? `<small>${escapar(c.nota)}</small>` : ''}` },
        { titulo: 'Apertura', celda: (c) => escapar(c.apertura) },
        { titulo: 'Cierre', celda: (c) => c.cierre ? escapar(c.cierre) : chip('Abierta', 'neutro') },
        { titulo: 'Fondo', clase: 'num', celda: (c) => monto(c.fondo) },
        { titulo: 'Esperado', clase: 'num', celda: (c) => (c.cierre ? monto(c.esperado) : '') },
        { titulo: 'Contado', clase: 'num', celda: (c) => (c.cierre ? monto(c.contado) : '') },
        { titulo: 'Diferencia', clase: 'num', celda: (c) => !c.cierre ? ''
          : chip(Caja.textoDiferencia(c.diferencia), c.diferencia < 0 ? 'mal' : '') }
      ],
      acciones: {}
    });
  }

  /* ---------- Usuarios del negocio ---------- */

  function formularioUsuario(u) {
    const campos = [{ nombre: 'nombre', etiqueta: 'Nombre de la persona', valor: u ? u.nombre : '' }];
    if (!u) campos.push({ nombre: 'usuario', etiqueta: 'Usuario para ingresar' });
    campos.push({ nombre: 'rol', etiqueta: 'Rol', tipo: 'select', opciones: ['cajero', 'admin'], valor: u ? u.rol : 'cajero' });
    if (u) campos.push({ nombre: 'estado', etiqueta: 'Estado', tipo: 'select', opciones: ['activo', 'inactivo'], valor: u.estado });
    campos.push({ nombre: 'clave', etiqueta: u ? 'Nueva contraseña temporal (opcional)' : 'Contraseña temporal (mínimo 8)', tipo: 'password' });
    abrirFormulario({
      titulo: u ? `Editar a ${u.usuario}` : 'Nuevo usuario',
      campos,
      alEnviar: (v) => guardarYRecargar('guardarUsuario', { ...v, id: u && u.id }, 'usuarios', 'Usuario guardado')
    });
  }

  async function usuarios(vigente) {
    const r = await api('listarUsuarios');
    if (!vigente()) return;
    dibujar({
      boton: 'Nuevo usuario',
      lista: r.usuarios,
      texto: (u) => `${u.nombre} ${u.usuario}`,
      vacio: ['Sin usuarios', 'Crea las cuentas de tus cajeros.'],
      columnas: [
        { titulo: 'Persona', celda: (u) => `<b>${escapar(u.nombre)}</b><small>${escapar(u.usuario)}</small>` },
        { titulo: 'Rol', celda: (u) => (u.rol === 'admin' ? 'Administrador' : 'Cajero') },
        { titulo: 'Estado', celda: (u) => chip(u.estado, u.estado === 'activo' ? '' : 'mal') },
        { titulo: '', clase: 'num', celda: (u, i) => botonFila('editar', i, 'Editar') }
      ],
      alNuevo: () => formularioUsuario(null),
      acciones: { editar: formularioUsuario }
    });
  }

  /* ---------- Superadmin: negocios ---------- */

  const camposNegocio = (n) => [
    { nombre: 'nombre', etiqueta: 'Nombre del negocio', valor: n.nombre },
    { nombre: 'ruc', etiqueta: 'RUC (opcional)', valor: n.ruc },
    { nombre: 'telefono', etiqueta: 'Teléfono o WhatsApp', tipo: 'tel', valor: n.telefono || '' },
    { nombre: 'plan', etiqueta: 'Plan', tipo: 'select', opciones: ['Prueba', 'Básico', 'Pro', 'Distribuidora'], valor: n.plan },
    { nombre: 'vence', etiqueta: 'Suscripción pagada hasta (vacío = sin límite)', tipo: 'date', valor: n.vence }
  ];

  function nuevoNegocio() {
    abrirFormulario({
      titulo: 'Nuevo negocio',
      campos: [
        ...camposNegocio({ nombre: '', ruc: '', telefono: '', plan: 'Básico', vence: '' }),
        { nombre: 'dueno', etiqueta: 'Nombre del dueño' },
        { nombre: 'usuario', etiqueta: 'Usuario del dueño' }
      ],
      boton: 'Crear negocio',
      alEnviar: async (v) => {
        const r = await api('crearNegocio', v);
        await mostrar('negocios');
        entregarClave('Negocio creado', r);
      }
    });
  }

  /** Enlace de WhatsApp con el recordatorio de cobro (solo si vence pronto o ya venció). */
  function recordatorio(n) {
    const digitos = String(n.telefono || '').replace(/\D/g, '');
    if (!digitos || (!n.vencido && (n.diasRestantes === null || n.diasRestantes > 7))) return '';
    const numero = digitos.length === 9 ? `51${digitos}` : digitos;
    const texto = n.vencido
      ? `Hola, la suscripción de ${n.nombre} venció el ${n.vence}. ¿Coordinamos la renovación?`
      : `Hola, la suscripción de ${n.nombre} vence el ${n.vence}. ¿Coordinamos la renovación?`;
    return `<a class="btn btn-mini" target="_blank" rel="noopener" href="https://wa.me/${numero}?text=${encodeURIComponent(texto)}">Recordar por WhatsApp</a>`;
  }

  async function negocios(vigente) {
    const r = await api('listarNegocios');
    if (!vigente()) return;
    const activos = r.negocios.filter((n) => n.estado === 'activo' && !n.vencido).length;
    dibujar({
      resumen: tarjetas([
        ['Negocios', r.negocios.length],
        ['Con acceso', activos],
        ['Sin acceso', r.negocios.length - activos]
      ]),
      filtro: 'Buscar por negocio, RUC o usuario',
      boton: 'Nuevo negocio',
      lista: r.negocios,
      texto: (n) => `${n.nombre} ${n.ruc} ${n.dueno}`,
      vacio: ['Todavía no tienes clientes', 'Crea el primer negocio para entregar su acceso.'],
      columnas: [
        { titulo: 'Negocio', celda: (n) => `<b>${escapar(n.nombre)}</b><small>${escapar(n.ruc || 'Sin RUC')}</small>` },
        { titulo: 'Dueño', celda: (n) => `${escapar(n.dueno)}<small>${n.usuarios} usuario(s)</small>` },
        { titulo: 'Plan', celda: (n) => escapar(n.plan) },
        { titulo: 'Pagado hasta', celda: (n) => `${escapar(n.vence || 'Sin límite')}${n.diasRestantes !== null && n.diasRestantes <= 7 && !n.vencido ? `<small class="mal">vence en ${n.diasRestantes} día(s)</small>` : ''}` },
        { titulo: 'Estado', celda: (n) => n.estado !== 'activo' ? chip('Suspendido', 'mal')
          : n.vencido ? chip('Vencido', 'mal') : chip('Activo') },
        { titulo: '', clase: 'num', celda: (n, i) =>
          `${botonFila('pago', i, 'Registrar pago')} ${botonFila('editar', i, 'Editar')} ${botonFila('clave', i, 'Nueva clave')}
           ${recordatorio(n)}
           <a class="btn btn-mini" href="${escapar(n.hoja)}" target="_blank" rel="noopener">Abrir hoja</a>` }
      ],
      alNuevo: nuevoNegocio,
      acciones: {
        pago: (n) => window.Suscripciones.registrarPago(n),
        editar: (n) => abrirFormulario({
          titulo: 'Editar negocio',
          campos: [...camposNegocio(n),
            { nombre: 'estado', etiqueta: 'Estado', tipo: 'select', opciones: ['activo', 'suspendido'], valor: n.estado }],
          alEnviar: (v) => guardarYRecargar('actualizarNegocio', { ...v, id: n.id }, 'negocios', 'Negocio actualizado')
        }),
        clave: (n) => abrirFormulario({
          titulo: `¿Nueva clave para ${n.dueno}?`,
          texto: 'La contraseña actual dejará de funcionar y se cerrarán sus sesiones.',
          boton: 'Generar clave',
          alEnviar: async () => entregarClave('Clave restablecida', await api('restablecerDueno', { id: n.id }))
        })
      }
    });
    window.Suscripciones.pintarRespaldo(contenedor(), r.respaldo);
  }

  /* ---------- Entrada ---------- */

  const vistas = { productos, promociones, cajas, usuarios, negocios };

  async function mostrar(vista) {
    const sesion = estado.sesion;
    // Evita que una respuesta lenta pise otra pantalla.
    const vigente = () => estado.vista === vista && estado.sesion === sesion;
    if (!contenedor().dataset.vista || contenedor().dataset.vista !== vista) mensaje('Cargando', 'Un momento...');
    contenedor().dataset.vista = vista;
    try {
      await vistas[vista](vigente);
    } catch (e) {
      if (vigente()) mensaje('No se pudo cargar esta pantalla', e.message);
    }
  }

  // panel-extra.js agrega el resto de las pantallas con estas herramientas.
  const util = { chip, botonFila, tabla, tarjetas, dibujar, mensaje, guardarYRecargar, confirmarBorrado, entregarClave, contenedor, mostrar };
  return { mostrar, util, vistas };
})();

/**
 * Pantallas adicionales: Inventario, Ventas y reportes, Clientes (fiado),
 * Gastos y retiros, Actividad, Solicitudes y Pagos. También la importación
 * de productos desde Excel/CSV y el cobro de suscripciones.
 */
'use strict';

(() => {
  const { chip, botonFila, tabla, tarjetas, dibujar, guardarYRecargar, contenedor, mostrar } = Panel.util;
  const monto = (n) => soles(aCentimos(n));

  /** Descarga una tabla como CSV que Excel abre bien (separador ; y tildes). */
  function descargarCsv(nombre, filas) {
    const celda = (c) => `"${String(c).replace(/"/g, '""')}"`;
    const texto = '﻿' + filas.map((f) => f.map(celda).join(';')).join('\r\n');
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
    enlace.download = nombre;
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
  }

  const telefonoWhatsapp = (tel) => {
    const d = String(tel || '').replace(/\D/g, '');
    return d.length === 9 ? `51${d}` : d;
  };

  /* ============================================================
   * Importar productos desde Excel o CSV
   * ============================================================ */

  const ALIAS = {
    codigo: ['codigo', 'codigobarras', 'barras', 'sku', 'code'],
    nombre: ['nombre', 'producto', 'descripcion'],
    categoria: ['categoria', 'rubro'],
    precioUnidad: ['preciounidad', 'precio', 'preciounitario', 'precioventa', 'preciodeventa'],
    precioMayor: ['preciomayor', 'preciomayorista', 'mayor'],
    minMayor: ['minmayor', 'minimomayor', 'cantidadmayor', 'minimomayorista'],
    stock: ['stock', 'cantidad', 'existencias', 'inventario'],
    costo: ['costo', 'preciocosto', 'costounitario', 'preciocompra'],
    stockMin: ['stockmin', 'stockminimo', 'minimo']
  };
  const OBLIGATORIAS = { codigo: 'codigo', nombre: 'nombre', precioUnidad: 'precio_unidad' };

  /** Lee CSV con separador , ; o tabulación, comillas y saltos de línea dentro de comillas. */
  function parsearCsv(texto) {
    texto = texto.replace(/^﻿/, '');
    const primera = texto.split(/\r?\n/, 1)[0];
    const cuenta = (c) => primera.split(c).length - 1;
    const sep = [';', '\t', ','].sort((a, b) => cuenta(b) - cuenta(a))[0];
    const filas = [];
    let fila = [], campo = '', entre = false;
    for (let i = 0; i < texto.length; i++) {
      const ch = texto[i];
      if (entre) {
        if (ch === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else entre = false; }
        else campo += ch;
      } else if (ch === '"') entre = true;
      else if (ch === sep) { fila.push(campo); campo = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && texto[i + 1] === '\n') i++;
        fila.push(campo); filas.push(fila); fila = []; campo = '';
      } else campo += ch;
    }
    if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
    return filas.filter((f) => f.some((c) => c.trim() !== ''));
  }

  /** "4,50", "4.50", "1.234,50", "S/ 4.5" -> número; vacío -> null; inválido -> NaN. */
  function numero(texto) {
    let t = String(texto).replace(/S\/\.?/i, '').replace(/\s/g, '');
    if (t === '') return null;
    if (t.includes(',') && t.includes('.')) {
      t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
    } else if (t.includes(',')) t = t.replace(',', '.');
    return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
  }

  function cargarExcel() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((resolver, rechazar) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
      s.onload = resolver;
      s.onerror = () => rechazar(new Error('No se pudo cargar el lector de Excel. Guarda el archivo como CSV e inténtalo de nuevo.'));
      document.head.append(s);
    });
  }

  async function leerArchivo(archivo) {
    if (/\.xlsx?$/i.test(archivo.name)) {
      await cargarExcel();
      const libro = XLSX.read(await archivo.arrayBuffer(), { type: 'array' });
      const filas = XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]], { header: 1, raw: true, defval: '' });
      return filas.map((f) => f.map((c) => String(c))).filter((f) => f.some((c) => c.trim() !== ''));
    }
    return parsearCsv(await archivo.text());
  }

  /** Convierte la tabla en productos y separa las filas con error. */
  function mapearTabla(filas) {
    const limpiar = (t) => normalizar(t).replace(/[^a-z0-9]/g, '');
    const cabecera = filas[0].map(limpiar);
    const col = {};
    Object.keys(ALIAS).forEach((campo) => { col[campo] = cabecera.findIndex((h) => ALIAS[campo].includes(h)); });
    const faltan = Object.keys(OBLIGATORIAS).filter((c) => col[c] === -1).map((c) => OBLIGATORIAS[c]);
    if (faltan.length) throw new Error(`Faltan columnas en la primera fila: ${faltan.join(', ')}. Descarga la plantilla para ver el formato.`);

    const validas = [], errores = [];
    filas.slice(1).forEach((f, i) => {
      const linea = i + 2;
      const dato = (campo) => (col[campo] === -1 ? '' : String(f[col[campo]] ?? '').trim());
      const p = {
        codigo: dato('codigo'), nombre: dato('nombre'), categoria: dato('categoria'),
        precioUnidad: numero(dato('precioUnidad')), precioMayor: numero(dato('precioMayor')) ?? 0,
        minMayor: numero(dato('minMayor')) ?? 0, stock: numero(dato('stock')),
        costo: numero(dato('costo')), stockMin: numero(dato('stockMin'))
      };
      let error = '';
      if (/e\+/i.test(p.codigo)) error = 'código en notación científica (formatea la columna como texto)';
      else if (!/^[A-Za-z0-9-]{1,30}$/.test(p.codigo)) error = 'código vacío o con caracteres no permitidos';
      else if (!p.nombre) error = 'falta el nombre';
      else if (!(p.precioUnidad > 0)) error = 'precio por unidad inválido';
      else if ([p.precioMayor, p.minMayor, p.stock, p.costo, p.stockMin].some((n) => Number.isNaN(n) || (n !== null && n < 0))) {
        error = 'hay un número inválido';
      }
      if (error) errores.push({ linea, error }); else validas.push(p);
    });
    return { validas, errores };
  }

  function plantilla() {
    descargarCsv('plantilla-productos.csv', [
      ['codigo', 'nombre', 'categoria', 'precio_unidad', 'precio_mayor', 'min_mayor', 'stock', 'costo', 'stock_minimo'],
      ['7750001000011', 'Arroz Extra 1 kg', 'Abarrotes', '4.50', '4.00', '12', '100', '3.60', '10']
    ]);
  }

  function abrir() {
    abrirFormulario({
      titulo: 'Importar productos',
      texto: 'Sube un archivo Excel (.xlsx) o CSV con un producto por fila. Obligatorias: codigo, nombre y precio_unidad. ' +
        'Si el código ya existe, el producto se actualiza; si el archivo trae stock, reemplaza el actual.',
      campos: [{ nombre: 'archivo', etiqueta: 'Archivo', tipo: 'file', accept: '.xlsx,.xls,.csv,.txt' }],
      boton: 'Revisar archivo',
      alEnviar: async (v) => {
        if (!v.archivo || !v.archivo.name) throw new Error('Elige un archivo');
        const { validas, errores } = mapearTabla(await leerArchivo(v.archivo));
        if (!validas.length) throw new Error(errores.length
          ? `Ninguna fila es válida. Línea ${errores[0].linea}: ${errores[0].error}.` : 'El archivo no tiene productos.');
        const existentes = validas.filter((p) => estado.porCodigo.has(p.codigo)).length;
        abrirFormulario({
          titulo: '¿Importar estos productos?',
          texto: `${validas.length} productos válidos: ${validas.length - existentes} nuevos y ${existentes} existentes que se actualizarán.` +
            (errores.length ? ` ${errores.length} fila(s) con error no se importarán: ${errores.slice(0, 5)
              .map((e) => `línea ${e.linea} (${e.error})`).join('; ')}${errores.length > 5 ? '…' : ''}.` : ''),
          boton: 'Importar',
          alEnviar: () => enviarImportacion(validas, errores.length)
        });
      }
    });
  }

  async function enviarImportacion(validas, conError) {
    let creados = 0, actualizados = 0;
    const rechazadas = [];
    try {
      for (let i = 0; i < validas.length; i += 100) {
        const r = await api('importarProductos', { filas: validas.slice(i, i + 100) });
        creados += r.creados;
        actualizados += r.actualizados;
        rechazadas.push(...r.rechazadas);
      }
    } catch (e) {
      throw new Error(`Se importaron ${creados + actualizados} productos antes del error: ${e.message}. Puedes volver a subir el archivo: repetirlo es seguro.`);
    }
    await mostrar('productos');
    abrirFormulario({
      titulo: 'Importación terminada',
      texto: `${creados} productos nuevos y ${actualizados} actualizados.` +
        (conError + rechazadas.length ? ` ${conError + rechazadas.length} fila(s) no se importaron.` : ''),
      boton: 'Entendido'
    });
  }

  window.Importar = { abrir, plantilla, parsearCsv, mapearTabla };

  /* ============================================================
   * Cobro de suscripciones y respaldos (superadmin)
   * ============================================================ */

  function registrarPago(negocio) {
    abrirFormulario({
      titulo: `Registrar pago de ${negocio.nombre}`,
      texto: `Pagado hasta: ${negocio.vence || 'sin límite'}. Los meses se suman desde esa fecha (o desde hoy si ya venció) y se reactiva el acceso.`,
      campos: [
        { nombre: 'monto', etiqueta: 'Monto cobrado (S/)', tipo: 'number' },
        { nombre: 'meses', etiqueta: 'Meses que cubre', tipo: 'number', valor: 1 },
        { nombre: 'metodo', etiqueta: 'Método', tipo: 'select', opciones: ['Yape', 'Plin', 'Transferencia', 'Efectivo', 'Tarjeta', 'Otro'], valor: 'Yape' },
        { nombre: 'nota', etiqueta: 'Nota (opcional)' }
      ],
      boton: 'Registrar pago',
      alEnviar: async (v) => {
        const r = await api('registrarPago', { id: negocio.id, monto: v.monto.trim(), meses: v.meses.trim(), metodo: v.metodo, nota: v.nota });
        await mostrar(estado.vista);
        avisar(`Pago registrado. Ahora vence el ${r.vence}`);
      }
    });
  }

  async function elegirNegocio() {
    const r = await api('listarNegocios');
    if (!r.negocios.length) { avisar('Primero crea un negocio', 'alerta'); return; }
    const etiqueta = (n) => `${n.nombre} (${n.dueno})`;
    abrirFormulario({
      titulo: '¿Qué negocio pagó?',
      campos: [{ nombre: 'negocio', etiqueta: 'Negocio', tipo: 'select', opciones: r.negocios.map(etiqueta) }],
      boton: 'Continuar',
      alEnviar: (v) => {
        const n = r.negocios.find((x) => etiqueta(x) === v.negocio);
        setTimeout(() => registrarPago(n), 0);
      }
    });
  }

  function pintarRespaldo(raiz, texto) {
    const p = document.createElement('p');
    p.className = 'nota';
    const poner = (t) => { p.textContent = `Último respaldo: ${t || 'todavía no se ejecutó (corre instalarRespaldos en Apps Script)'}. `; };
    poner(texto);
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'btn btn-mini';
    boton.textContent = 'Respaldar ahora';
    boton.onclick = async () => {
      boton.disabled = true;
      try { poner((await api('respaldarAhora')).respaldo); avisar('Respaldo terminado'); }
      catch (e) { avisar(e.message, 'error'); }
      boton.disabled = false;
      p.append(boton);
    };
    p.append(boton);
    raiz.querySelector('.tabla-panel').before(p);
  }

  window.Suscripciones = { registrarPago, pintarRespaldo };

  /* ============================================================
   * Inventario y reposición
   * ============================================================ */

  const esBajo = (p) => p.stock <= p.stockMin;
  const sugerido = (p) => (esBajo(p) ? Math.max(p.stockMin * 2 - p.stock, 1) : 0);

  function formularioReposicion(p) {
    abrirFormulario({
      titulo: `Reponer ${p.nombre}`,
      texto: `Stock actual: ${p.stock}. Las unidades se suman al stock.`,
      campos: [
        { nombre: 'cantidad', etiqueta: 'Unidades que llegaron', tipo: 'number', valor: sugerido(p) || '' },
        { nombre: 'costo', etiqueta: 'Costo de compra por unidad (S/, opcional: actualiza el costo)', tipo: 'number', valor: p.costo || '' }
      ],
      boton: 'Reponer',
      alEnviar: (v) => guardarYRecargar('reponerStock',
        { codigo: p.codigo, cantidad: v.cantidad.trim(), costo: v.costo.trim() }, 'inventario', 'Stock repuesto')
    });
  }

  async function inventario(vigente) {
    const r = await api('catalogo');
    if (!vigente()) return;
    cargarCatalogo({ ...r, fecha: new Date().toISOString() });
    leer(llave('pendientes'), []).forEach(descontarStock);
    guardarCatalogo();
    actualizarInsignias();
    const lista = [...r.productos].sort((a, b) => esBajo(b) - esBajo(a) || a.stock - b.stock);
    const bajos = lista.filter(esBajo);
    const valor = lista.reduce((s, p) => s + aCentimos(p.costo) * Math.max(p.stock, 0), 0);
    dibujar({
      resumen: tarjetas([
        ['Productos', lista.length], ['Con stock bajo', bajos.length],
        ['Agotados', lista.filter((p) => p.stock <= 0).length], ['Valor al costo', soles(valor)]
      ]),
      filtro: 'Buscar producto',
      boton: 'Descargar lista de compra',
      lista,
      texto: (p) => `${p.nombre} ${p.codigo} ${p.categoria}`,
      vacio: ['Aún no hay productos', 'Créalos en Productos o impórtalos desde Excel.'],
      columnas: [
        { titulo: 'Producto', celda: (p) => `<b>${escapar(p.nombre)}</b><small>${escapar(p.codigo)}</small>` },
        { titulo: 'Stock', clase: 'num', celda: (p) => chip(p.stock, esBajo(p) ? 'mal' : '') },
        { titulo: 'Avisar en', clase: 'num', celda: (p) => p.stockMin },
        { titulo: 'Sugerido comprar', clase: 'num', celda: (p) => (esBajo(p) ? sugerido(p) : '') },
        { titulo: '', clase: 'num', celda: (p, i) => botonFila('reponer', i, 'Reponer') }
      ],
      alNuevo: () => {
        if (!bajos.length) { avisar('No hay productos con stock bajo', 'alerta'); return; }
        descargarCsv('lista-de-compra.csv', [
          ['codigo', 'producto', 'stock', 'avisar_en', 'sugerido_comprar', 'ultimo_costo'],
          ...bajos.map((p) => [p.codigo, p.nombre, p.stock, p.stockMin, sugerido(p), p.costo || ''])
        ]);
      },
      acciones: { reponer: formularioReposicion }
    });
  }

  /* ============================================================
   * Ventas y reportes por rango
   * ============================================================ */

  let rango = null;
  const dias = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return fechaLima(d); };

  async function ventas(vigente) {
    const hoy = fechaLima();
    rango = rango || { desde: hoy, hasta: hoy };
    const r = await api('reporteVentas', rango);
    if (!vigente()) return;
    const res = r.resumen, g = r.ganancia;
    const raiz = contenedor();
    raiz.innerHTML = `<div class="reporte">
      <div class="rango">
        <input type="date" class="filtro" id="repDesde" value="${r.desde}" aria-label="Desde">
        <span class="tenue">a</span>
        <input type="date" class="filtro" id="repHasta" value="${r.hasta}" aria-label="Hasta">
        <button type="button" class="btn" data-rango="0">Hoy</button>
        <button type="button" class="btn" data-rango="6">7 días</button>
        <button type="button" class="btn" data-rango="29">30 días</button>
        <button type="button" class="btn" data-rango="mes">Este mes</button>
      </div>
      ${tarjetas([
        ['Ventas', monto(res.total)], ['Tickets', res.tickets],
        ['Ticket promedio', monto(res.tickets ? res.total / res.tickets : 0)],
        ['Ganancia bruta', monto(g.bruta)], ['Gastos', monto(g.gastos)], ['Ganancia neta', monto(g.neta)]
      ])}
      ${tarjetas(METODOS.map((m) => [m === 'Crédito' ? 'Fiado' : m, monto(res.porMetodo[m] || 0)]))}
      ${g.sinCosto > 0 ? `<p class="aviso-costo">${monto(g.sinCosto)} vendidos son de productos sin costo registrado: no entran en la ganancia. Agrega el costo en Productos.</p>` : ''}
      ${r.anuladas ? `<p class="nota">${r.anuladas} venta(s) anulada(s) no se cuentan en los totales.</p>` : ''}
      <h2 class="subtitulo">Más vendidos</h2>
      <div class="panel">${tabla([
        { titulo: 'Producto', celda: (t) => `<b>${escapar(t.nombre)}</b><small>${escapar(t.codigo)}</small>` },
        { titulo: 'Unidades', clase: 'num', celda: (t) => t.cantidad },
        { titulo: 'Vendido', clase: 'num', celda: (t) => monto(t.importe) },
        { titulo: 'Ganancia', clase: 'num', celda: (t) => (t.ganancia > 0 ? monto(t.ganancia) : '—') }
      ], r.masVendidos.map((dato, i) => ({ dato, i })), ['Sin ventas en estas fechas', 'Prueba con otro rango.'])}</div>
      <h2 class="subtitulo">Tickets</h2>
      <div class="panel" id="repTickets">${tabla([
        { titulo: 'Fecha', celda: (v) => `${escapar(v.fecha)} ${escapar(v.hora)}` },
        { titulo: 'Ticket', celda: (v) => `${escapar(v.ticketId)}${v.observacion ? `<small class="mal">${escapar(v.observacion)}</small>` : ''}` },
        { titulo: 'Cajero', celda: (v) => escapar(v.usuario) },
        { titulo: 'Unidades', clase: 'num', celda: (v) => v.articulos },
        { titulo: 'Pago', celda: (v) => chip(v.metodo === 'Crédito' ? 'Fiado' : v.metodo, 'neutro') },
        { titulo: 'Total', clase: 'num', celda: (v) => (v.anulada ? `<s>${monto(v.total)}</s>` : `<b>${monto(v.total)}</b>`) },
        { titulo: '', clase: 'num', celda: (v, i) => (v.anulada ? chip('Anulada', 'mal') : botonFila('anular', i, 'Anular')) }
      ], r.ventas.map((dato, i) => ({ dato, i })), ['No hay ventas en estas fechas', 'Elige otro rango.'])}</div>
    </div>`;

    const aplicar = (desde, hasta) => { rango = { desde, hasta }; mostrar('ventas'); };
    raiz.querySelector('#repDesde').onchange = (e) => aplicar(e.target.value || hoy, raiz.querySelector('#repHasta').value || hoy);
    raiz.querySelector('#repHasta').onchange = (e) => aplicar(raiz.querySelector('#repDesde').value || hoy, e.target.value || hoy);
    raiz.querySelectorAll('[data-rango]').forEach((b) => {
      b.onclick = () => aplicar(b.dataset.rango === 'mes' ? `${hoy.slice(0, 8)}01` : dias(Number(b.dataset.rango)), hoy);
    });
    raiz.querySelector('#repTickets').onclick = (e) => {
      const b = e.target.closest('[data-accion=anular]');
      if (!b) return;
      const v = r.ventas[Number(b.dataset.i)];
      abrirFormulario({
        titulo: `Anular ${v.ticketId}`,
        texto: `Venta de ${monto(v.total)}. Se devuelve el stock y, si fue fiada, se descuenta la deuda del cliente. La venta queda registrada como anulada.`,
        campos: [{ nombre: 'motivo', etiqueta: 'Motivo de la anulación' }],
        boton: 'Anular venta',
        alEnviar: (f) => guardarYRecargar('anularVenta', { ticketId: v.ticketId, motivo: f.motivo }, 'ventas', 'Venta anulada')
      });
    };
  }

  /* ============================================================
   * Clientes y fiado
   * ============================================================ */

  function formularioCliente(c, alGuardar) {
    abrirFormulario({
      titulo: c ? 'Editar cliente' : 'Nuevo cliente',
      campos: [
        { nombre: 'nombre', etiqueta: 'Nombre', valor: c ? c.nombre : '' },
        { nombre: 'documento', etiqueta: 'DNI o RUC (opcional)', valor: c ? c.documento : '' },
        { nombre: 'telefono', etiqueta: 'Teléfono (opcional)', tipo: 'tel', valor: c ? c.telefono : '' }
      ],
      alEnviar: async (v) => {
        const r = await api('guardarCliente', { id: c && c.id, nombre: v.nombre, documento: v.documento, telefono: v.telefono });
        avisar('Cliente guardado');
        alGuardar(r.cliente);
      }
    });
  }
  Panel.util.formularioCliente = formularioCliente;

  async function verCuenta(c) {
    const r = await api('estadoCuenta', { clienteId: c.id });
    abrirFormulario({ titulo: `Cuenta de ${c.nombre}`, boton: 'Cerrar' });
    const fila = (a, b) => `<div><span>${a}</span><span>${b}</span></div>`;
    $('formDialogo').querySelector('h2').insertAdjacentHTML('afterend', `<div class="cierre lista">
      ${fila('Deuda actual', `<b>${monto(r.cliente.saldo)}</b>`)}
      <h3>Compras fiadas</h3>
      ${r.compras.map((x) => fila(`${escapar(x.fecha)} · ${escapar(x.ticketId.slice(-8))}${x.anulada ? ' (anulada)' : ''}`, x.anulada ? `<s>${monto(x.total)}</s>` : monto(x.total))).join('') || fila('Sin compras fiadas', '')}
      <h3>Abonos</h3>
      ${r.abonos.map((x) => fila(`${escapar(x.fecha)} · ${escapar(x.metodo)}`, monto(x.monto))).join('') || fila('Sin abonos', '')}
    </div>`);
  }

  async function clientes(vigente) {
    const r = await api('listarClientes');
    if (!vigente()) return;
    estado.clientes = r.clientes;
    guardarCatalogo();
    const admin = estado.sesion.usuario.rol === 'admin';
    const lista = [...r.clientes].sort((a, b) => b.saldo - a.saldo || a.nombre.localeCompare(b.nombre, 'es'));
    const deudores = lista.filter((c) => c.saldo > 0);
    const deuda = deudores.reduce((s, c) => s + aCentimos(c.saldo), 0);
    dibujar({
      resumen: tarjetas([['Clientes', lista.length], ['Con deuda', deudores.length], ['Deuda total', soles(deuda)]]),
      filtro: 'Buscar por nombre, documento o teléfono',
      boton: 'Nuevo cliente',
      lista,
      texto: (c) => `${c.nombre} ${c.documento} ${c.telefono}`,
      vacio: ['Aún no hay clientes', 'Regístralos aquí o al cobrar con fiado.'],
      columnas: [
        { titulo: 'Cliente', celda: (c) => `<b>${escapar(c.nombre)}</b><small>${escapar([c.documento, c.telefono].filter(Boolean).join(' · ') || 'Sin datos de contacto')}</small>` },
        { titulo: 'Deuda', clase: 'num', celda: (c) => (c.saldo > 0 ? chip(monto(c.saldo), 'mal') : c.saldo < 0 ? chip(`A favor ${monto(-c.saldo)}`, 'neutro') : chip('Al día')) },
        { titulo: '', clase: 'num', celda: (c, i) => `${c.saldo > 0 ? botonFila('abonar', i, 'Registrar abono') : ''} ${botonFila('cuenta', i, 'Ver cuenta')} ${admin ? botonFila('editar', i, 'Editar') : ''}` }
      ],
      alNuevo: () => formularioCliente(null, () => mostrar('clientes')),
      acciones: {
        editar: (c) => formularioCliente(c, () => mostrar('clientes')),
        cuenta: verCuenta,
        abonar: (c) => abrirFormulario({
          titulo: `Abono de ${c.nombre}`,
          texto: `Debe ${monto(c.saldo)}. Si paga en efectivo, necesitas tener tu caja abierta.`,
          campos: [
            { nombre: 'monto', etiqueta: 'Monto que paga (S/)', tipo: 'number', valor: c.saldo },
            { nombre: 'metodo', etiqueta: 'Método', tipo: 'select', opciones: ['Efectivo', 'Yape', 'Plin', 'Tarjeta'], valor: 'Efectivo' }
          ],
          boton: 'Registrar abono',
          alEnviar: (v) => guardarYRecargar('registrarAbono', { clienteId: c.id, monto: v.monto.trim(), metodo: v.metodo }, 'clientes', 'Abono registrado')
        })
      }
    });
  }

  /* ============================================================
   * Gastos y retiros, actividad
   * ============================================================ */

  async function movimientos(vigente) {
    const r = await api('listarMovimientos', {});
    if (!vigente()) return;
    const suma = (tipo) => r.movimientos.filter((m) => m.tipo === tipo).reduce((s, m) => s + aCentimos(m.monto), 0);
    dibujar({
      resumen: tarjetas([['Gastos', soles(suma('Gasto'))], ['Retiros', soles(suma('Retiro'))],
        ['Ingresos', soles(suma('Ingreso'))], ['Cobros de fiado', soles(suma('Abono'))]]),
      filtro: 'Buscar por concepto o cajero',
      lista: r.movimientos,
      texto: (m) => `${m.concepto} ${m.usuario} ${m.tipo}`,
      vacio: ['Sin movimientos en los últimos 30 días', 'Los cajeros los registran desde la caja con Gasto o retiro.'],
      columnas: [
        { titulo: 'Fecha', celda: (m) => `${escapar(m.fecha)} ${escapar(m.hora)}` },
        { titulo: 'Tipo', celda: (m) => chip(m.tipo === 'Abono' ? 'Cobro de fiado' : m.tipo, m.tipo === 'Gasto' || m.tipo === 'Retiro' ? 'mal' : 'neutro') },
        { titulo: 'Concepto', celda: (m) => escapar(m.concepto) },
        { titulo: 'Cajero', celda: (m) => escapar(m.usuario) },
        { titulo: 'Monto', clase: 'num', celda: (m) => `<b>${m.tipo === 'Gasto' || m.tipo === 'Retiro' ? '− ' : ''}${monto(m.monto)}</b>${m.tipo === 'Abono' ? `<small>${escapar(m.metodo)}</small>` : ''}` }
      ],
      acciones: {}
    });
  }

  async function actividad(vigente) {
    const r = await api('listarActividad');
    if (!vigente()) return;
    const global = estado.sesion.usuario.rol === 'superadmin';
    dibujar({
      filtro: 'Buscar por persona o acción',
      lista: r.actividad,
      texto: (a) => `${a.usuario} ${a.accion} ${a.detalle} ${a.negocio}`,
      vacio: ['Sin actividad registrada', 'Aquí verás quién hizo cada cambio.'],
      columnas: [
        { titulo: 'Fecha', celda: (a) => escapar(a.fecha) },
        ...(global ? [{ titulo: 'Negocio', celda: (a) => escapar(a.negocio || 'Sistema') }] : []),
        { titulo: 'Persona', celda: (a) => escapar(a.usuario) },
        { titulo: 'Acción', celda: (a) => `<b>${escapar(a.accion)}</b>${a.detalle ? `<small>${escapar(a.detalle)}</small>` : ''}` }
      ],
      acciones: {}
    });
  }

  /* ============================================================
   * Superadmin: solicitudes y pagos
   * ============================================================ */

  async function solicitudes(vigente) {
    const r = await api('listarSolicitudes');
    if (!vigente()) return;
    const pendientes = r.solicitudes.filter((s) => s.estado === 'pendiente').length;
    dibujar({
      resumen: tarjetas([['Pendientes', pendientes], ['Revisadas', r.solicitudes.length - pendientes]]),
      lista: r.solicitudes,
      texto: (s) => `${s.negocio} ${s.dueno} ${s.usuario}`,
      vacio: ['No hay solicitudes', 'Cuando alguien se registre desde la pantalla de ingreso, aparecerá aquí.'],
      columnas: [
        { titulo: 'Negocio', celda: (s) => `<b>${escapar(s.negocio)}</b><small>${escapar(s.ruc || 'Sin RUC')} · ${escapar(s.fecha)}</small>` },
        { titulo: 'Dueño', celda: (s) => `${escapar(s.dueno)}<small>${escapar(s.usuario)}</small>` },
        { titulo: 'Contacto', celda: (s) => `<a class="enlace" target="_blank" rel="noopener" href="https://wa.me/${telefonoWhatsapp(s.telefono)}">${escapar(s.telefono)}</a>` },
        { titulo: 'Estado', celda: (s) => chip(s.estado === 'pendiente' ? 'Pendiente' : s.estado === 'aprobada' ? 'Aprobada' : 'Rechazada', s.estado === 'rechazada' ? 'mal' : s.estado === 'aprobada' ? '' : 'neutro') },
        { titulo: '', clase: 'num', celda: (s, i) => (s.estado === 'pendiente' ? `${botonFila('aprobar', i, 'Aprobar')} ${botonFila('rechazar', i, 'Rechazar')}` : '') }
      ],
      acciones: {
        aprobar: (s) => abrirFormulario({
          titulo: `Aprobar ${s.negocio}`,
          texto: `Se creará su hoja de cálculo con 14 días de prueba. ${s.dueno} ingresará con el usuario "${s.usuario}" y la contraseña que eligió.`,
          boton: 'Aprobar y crear',
          alEnviar: async () => {
            const a = await api('aprobarSolicitud', { id: s.id });
            await mostrar('solicitudes');
            abrirFormulario({
              titulo: 'Negocio creado',
              texto: `Avísale a ${s.dueno}: ya puede ingresar con el usuario "${a.usuario}". Su prueba vence el ${a.vence}.`,
              boton: 'Entendido'
            });
          }
        }),
        rechazar: (s) => abrirFormulario({
          titulo: `¿Rechazar a ${s.negocio}?`,
          texto: 'La solicitud se marca como rechazada y se borra la contraseña que envió.',
          boton: 'Rechazar',
          alEnviar: () => guardarYRecargar('rechazarSolicitud', { id: s.id }, 'solicitudes', 'Solicitud rechazada')
        })
      }
    });
  }

  async function pagos(vigente) {
    const r = await api('listarPagos');
    if (!vigente()) return;
    const total = r.pagos.reduce((s, p) => s + aCentimos(p.monto), 0);
    dibujar({
      resumen: tarjetas([['Pagos registrados', r.pagos.length], ['Total cobrado', soles(total)]]),
      filtro: 'Buscar por negocio',
      boton: 'Registrar pago',
      lista: r.pagos,
      texto: (p) => `${p.negocio} ${p.metodo} ${p.nota}`,
      vacio: ['Aún no registras pagos', 'Registra el primero cuando un negocio pague su suscripción.'],
      columnas: [
        { titulo: 'Fecha', celda: (p) => escapar(p.fecha) },
        { titulo: 'Negocio', celda: (p) => `<b>${escapar(p.negocio)}</b>${p.nota ? `<small>${escapar(p.nota)}</small>` : ''}` },
        { titulo: 'Monto', clase: 'num', celda: (p) => `<b>${monto(p.monto)}</b><small>${p.meses} mes(es) · ${escapar(p.metodo)}</small>` },
        { titulo: 'Pagado hasta', celda: (p) => escapar(p.venceNuevo) },
        { titulo: 'Registró', celda: (p) => escapar(p.por) }
      ],
      alNuevo: elegirNegocio,
      acciones: {}
    });
  }

  Object.assign(Panel.vistas, { inventario, ventas, clientes, movimientos, actividad, solicitudes, pagos });
})();

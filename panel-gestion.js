/**
 * Gestión del negocio: Inicio (resumen del día), Pedidos y cotizaciones,
 * Compras a proveedores, devolución parcial de ventas y respaldo descargable.
 * Todo requiere conexión; el servidor vuelve a validar permisos en cada acción.
 */
'use strict';

(() => {
  const { chip, botonFila, tabla, tarjetas, dibujar, guardarYRecargar, contenedor, mostrar } = Panel.util;
  const monto = (n) => soles(aCentimos(n));
  const fila = (a, b) => `<div><span>${a}</span><span>${b}</span></div>`;

  /** Cuerpo extra dentro del diálogo de formulario (debajo del título). */
  const agregarAlDialogo = (html) => $('formDialogo').querySelector('h2').insertAdjacentHTML('afterend', html);
  /** Igual, pero justo encima de los botones (después de los campos del formulario). */
  const agregarAntesDeCampos = (html) => $('formDialogo').querySelector('label.campo').insertAdjacentHTML('beforebegin', html);
  const agregarAntesDeBotones = (html) => $('formDialogo').querySelector('.error').insertAdjacentHTML('beforebegin', html);

  function descargarArchivo(nombre, contenido, tipo) {
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(new Blob([contenido], { type: tipo }));
    enlace.download = nombre;
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
  }

  /* ============================================================
   * Inicio: ventas de hoy, comparación con ayer, ganancia y alertas
   * ============================================================ */

  const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const nombreDia = (fecha) => DIAS[new Date(`${fecha}T12:00:00`).getDay()];

  function comparacion(hoy, ayer) {
    if (!ayer) return '';
    if (ayer <= 0) return hoy > 0 ? '<small class="sube">Ayer no hubo ventas</small>' : '';
    const dif = Math.round(((hoy - ayer) / ayer) * 100);
    if (dif === 0) return '<small>Igual que ayer</small>';
    return `<small class="${dif > 0 ? 'sube' : 'baja'}">${dif > 0 ? '▲' : '▼'} ${Math.abs(dif)}% frente a ayer (${monto(ayer)})</small>`;
  }

  async function inicio(vigente) {
    const r = await api('resumenInicio');
    if (!vigente()) return;
    const maximo = Math.max(...r.dias.map((d) => d.total), 1);
    const caja = r.cajasAbiertas.length
      ? r.cajasAbiertas.map((c) => escapar(c.usuario)).join(', ') : 'Ninguna abierta';
    const lista = (items, vacio, texto) => (items.length ? `<ul class="alertas">${items.map(texto).join('')}</ul>` : `<p class="nota">${vacio}</p>`);
    const bloque = (titulo, cuerpo, destino, enlace) => `<section class="panel bloque">
      <header><h2>${titulo}</h2>${destino ? `<button type="button" class="enlace" data-ir="${destino}">${enlace}</button>` : ''}</header>${cuerpo}</section>`;

    contenedor().innerHTML = `<div class="reporte inicio">
      <div class="herramientas">
        <button type="button" class="btn btn-primario sin-margen" data-ir="vender">Ir a vender</button>
        <button type="button" class="btn" id="btnRespaldo">Descargar mis datos</button>
      </div>
      <div class="tarjetas">
        <div><span>Ventas de hoy</span><div class="cifra">${monto(r.hoy.total)}</div>${comparacion(r.hoy.total, r.ayer.total)}</div>
        <div><span>Ganancia de hoy</span><div class="cifra">${monto(r.hoy.ganancia)}</div>${comparacion(r.hoy.ganancia, r.ayer.ganancia)}</div>
        <div><span>Tickets de hoy</span><div class="cifra">${r.hoy.tickets}</div><small>Ayer: ${r.ayer.tickets}</small></div>
        <div><span>Cajas abiertas</span><div class="cifra cifra-texto">${caja}</div>${r.hoy.devuelto ? `<small>Devuelto hoy: ${monto(r.hoy.devuelto)}</small>` : ''}</div>
      </div>
      <section class="panel bloque">
        <header><h2>Últimos 7 días</h2><span class="tenue">Ventas menos devoluciones</span></header>
        <div class="barras" role="img" aria-label="Ventas de los últimos 7 días">
          ${r.dias.map((d, i) => `<div class="barra-dia ${i === 6 ? 'hoy' : ''}">
            <span class="valor">${d.total > 0 ? monto(d.total) : ''}</span>
            <i style="height:${Math.max((d.total / maximo) * 100, d.total > 0 ? 3 : 0)}%"></i>
            <span class="dia">${i === 6 ? 'hoy' : nombreDia(d.fecha)}</span></div>`).join('')}
        </div>
      </section>
      <div class="rejilla-alertas">
        ${bloque('Stock bajo', lista(r.stock.lista, 'Todo tiene stock suficiente.',
    (p) => `<li><span>${escapar(p.nombre)}</span>${chip(p.stock <= 0 ? 'Agotado' : `Quedan ${p.stock}`, 'mal')}</li>`) +
    (r.stock.bajos > r.stock.lista.length ? `<p class="nota">y ${r.stock.bajos - r.stock.lista.length} más</p>` : ''), 'inventario', 'Ver inventario')}
        ${bloque('Vencimientos', lista(r.vencimientos.lista, 'Nada vence en los próximos 30 días.',
    (p) => `<li><span>${escapar(p.nombre)}</span>${chip(p.vence < fechaLima() ? `Venció ${p.vence}` : `Vence ${p.vence}`, p.vence < fechaLima() ? 'mal' : 'ambar')}</li>`), 'inventario', 'Ver inventario')}
        ${bloque('Pedidos por entregar', lista(r.pedidos.lista, 'No hay pedidos pendientes.',
    (p) => `<li><span>${escapar(p.cliente)}<small>${escapar(p.tipo)} · ${monto(p.total)}</small></span>${chip(p.entrega ? `Entrega ${p.entrega}` : 'Sin fecha', p.entrega && p.entrega < fechaLima() ? 'mal' : 'neutro')}</li>`), 'pedidos', 'Ver pedidos')}
        ${bloque('Deudas', `<div class="deudas">
          <div><span>Te deben tus clientes</span><b>${monto(r.deudaClientes.total)}</b><small>${r.deudaClientes.cantidad} cliente(s)</small></div>
          <div><span>Debes a proveedores</span><b>${monto(r.deudaProveedores.total)}</b><small>${r.deudaProveedores.cantidad} compra(s) con saldo</small></div>
        </div>`, 'clientes', 'Ver clientes')}
      </div>
    </div>`;

    contenedor().onclick = (e) => {
      const ir = e.target.closest('[data-ir]');
      if (ir) window.irA(ir.dataset.ir);
    };
    $('btnRespaldo').onclick = descargarRespaldo;
  }

  /* ============================================================
   * Respaldo descargable (Excel si se puede cargar; si no, JSON)
   * ============================================================ */

  function cargarExcel() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((resolver, rechazar) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
      s.onload = resolver;
      s.onerror = () => rechazar(new Error('sin lector de Excel'));
      document.head.append(s);
    });
  }

  async function descargarRespaldo() {
    const boton = $('btnRespaldo');
    if (boton) boton.disabled = true;
    try {
      const r = await api('exportarNegocio');
      const base = `respaldo-${normalizar(r.negocio).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${fechaLima()}`;
      try {
        await cargarExcel();
        const libro = XLSX.utils.book_new();
        Object.keys(r.tablas).forEach((nombre) =>
          XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(r.tablas[nombre]), nombre));
        XLSX.writeFile(libro, `${base}.xlsx`);
        avisar('Respaldo descargado en Excel');
      } catch (e) {
        // Sin conexión al lector de Excel: se entrega igual, en un archivo que se puede volver a leer.
        descargarArchivo(`${base}.json`, JSON.stringify(r, null, 2), 'application/json');
        avisar('Respaldo descargado (archivo JSON)', 'alerta');
      }
    } catch (e) {
      avisar(e.message, 'error');
    }
    if (boton) boton.disabled = false;
  }

  /* ============================================================
   * Devolución parcial
   * ============================================================ */

  async function devolverProductos(v) {
    const r = await api('verVenta', { ticketId: v.ticketId });
    abrirFormulario({
      titulo: `Devolver de ${v.ticketId}`,
      texto: 'Pon cuántas unidades devuelve el cliente. Vuelve al stock; si fue fiada baja su deuda y si fue en efectivo sale de tu caja.',
      campos: [{ nombre: 'motivo', etiqueta: 'Motivo de la devolución' }],
      boton: 'Registrar devolución',
      alEnviar: async (f) => {
        const items = [...$('formDialogo').querySelectorAll('[data-codigo]')]
          .map((i) => ({ codigo: i.dataset.codigo, cantidad: Number(i.value) })).filter((i) => i.cantidad > 0);
        if (!items.length) throw new Error('Pon la cantidad de al menos un producto');
        const res = await api('devolverItems', { ticketId: v.ticketId, motivo: f.motivo, items });
        avisar(`Devolución registrada: ${monto(res.devuelto)}`);
        mostrar('ventas');
      }
    });
    agregarAntesDeCampos(`<div class="devolucion">${r.items.map((it) => `<label class="linea-devolucion">
      <span><b>${escapar(it.nombre)}</b><small>${it.cantidad} vendidos a ${monto(it.precio)}${it.devuelto ? ` · ya devueltos ${it.devuelto}` : ''}</small></span>
      <input type="number" min="0" max="${it.disponible}" step="1" value="0" data-codigo="${escapar(it.codigo)}" data-precio="${it.precio}" ${it.disponible ? '' : 'disabled'} aria-label="Unidades a devolver de ${escapar(it.nombre)}">
    </label>`).join('')}<div class="cierre"><div><span>Total a devolver</span><span id="totalDevolucion">S/ 0.00</span></div></div></div>`);
    $('formDialogo').oninput = () => {
      const total = [...$('formDialogo').querySelectorAll('[data-codigo]')]
        .reduce((s, i) => s + aCentimos(i.dataset.precio) * Math.max(Math.floor(Number(i.value) || 0), 0), 0);
      const t = $('totalDevolucion');
      if (t) t.textContent = soles(total);
    };
  }
  Panel.util.devolverProductos = devolverProductos;

  /* ============================================================
   * Pedidos y cotizaciones
   * ============================================================ */

  function imprimirPedido(p) {
    const linea = (a, b, clase = '') => `<div class="linea ${clase}"><span>${a}</span><span>${b}</span></div>`;
    $('ticketImpresion').innerHTML = `
      <h2>${escapar(estado.sesion.negocio.nombre)}</h2>
      ${estado.sesion.negocio.ruc ? `<p>RUC ${escapar(estado.sesion.negocio.ruc)}</p>` : ''}
      <p>${escapar(p.tipo)} ${escapar(p.id)}</p>
      <p>Fecha: ${escapar(p.fecha)}</p>
      <p>Cliente: ${escapar(p.cliente)}</p>
      ${p.entrega ? `<p>Entrega: ${escapar(p.entrega)}</p>` : ''}
      <hr>
      ${p.items.map((i) => `<div>${escapar(i.nombre)}</div>${linea(`${i.cantidad} x ${monto(i.precio)}`, soles(aCentimos(i.precio) * i.cantidad))}`).join('')}
      <hr>
      ${linea('TOTAL', monto(p.total), 'total')}
      ${p.nota ? `<p>${escapar(p.nota)}</p>` : ''}
      <hr>
      <p>${p.tipo === 'Cotización' ? 'Precios sujetos a stock y a cambio sin aviso.' : 'Gracias por su pedido.'}</p>`;
    window.print();
  }

  function verPedido(p) {
    abrirFormulario({ titulo: `${p.tipo} de ${p.cliente}`, boton: 'Cerrar' });
    agregarAlDialogo(`<div class="cierre lista">
      ${fila('Estado', escapar(p.estado))}
      ${p.entrega ? fila('Entrega', escapar(p.entrega)) : ''}
      ${p.nota ? fila('Nota', escapar(p.nota)) : ''}
      <h3>Productos</h3>
      ${p.items.map((i) => fila(`${i.cantidad} × ${escapar(i.nombre)} a ${monto(i.precio)}`, monto(i.precio * i.cantidad))).join('')}
      ${fila('<b>Total</b>', `<b>${monto(p.total)}</b>`)}
    </div><button type="button" class="btn" id="btnImprimirPedido">Imprimir</button>`);
    $('btnImprimirPedido').onclick = () => imprimirPedido(p);
  }

  async function pedidos(vigente) {
    const r = await api('listarPedidos');
    if (!vigente()) return;
    const hoy = fechaLima();
    const pend = r.pedidos.filter((p) => p.estado === 'Pendiente');
    dibujar({
      resumen: tarjetas([['Pendientes', pend.length], ['Por entregar hoy o atrasados', pend.filter((p) => p.entrega && p.entrega <= hoy).length],
        ['Valor pendiente', monto(pend.reduce((s, p) => s + p.total, 0))]]),
      filtro: 'Buscar por cliente o estado',
      boton: 'Armar en la caja',
      lista: r.pedidos,
      texto: (p) => `${p.cliente} ${p.estado} ${p.tipo} ${p.id}`,
      vacio: ['Aún no hay pedidos ni cotizaciones', 'Arma el carrito en Vender y usa "Guardar como pedido o cotización".'],
      columnas: [
        { titulo: 'Cliente', celda: (p) => `<b>${escapar(p.cliente)}</b><small>${escapar(p.fecha)} · ${escapar(p.id)}</small>` },
        { titulo: 'Tipo', celda: (p) => chip(p.tipo, 'neutro') },
        { titulo: 'Entrega', celda: (p) => (p.entrega ? chip(p.entrega, p.estado === 'Pendiente' && p.entrega < hoy ? 'mal' : 'neutro') : '<span class="tenue">—</span>') },
        { titulo: 'Total', clase: 'num', celda: (p) => `<b>${monto(p.total)}</b>` },
        { titulo: 'Estado', celda: (p) => chip(p.estado, p.estado === 'Entregado' ? '' : p.estado === 'Cancelado' ? 'mal' : 'ambar') },
        { titulo: '', clase: 'num', celda: (p, i) => (p.estado === 'Pendiente'
          ? `${botonFila('entregar', i, 'Entregar y cobrar')} ${p.tipo === 'Cotización' ? botonFila('convertir', i, 'Es pedido') : ''} ${botonFila('cancelar', i, 'Cancelar')} ${botonFila('ver', i, 'Ver')}`
          : botonFila('ver', i, 'Ver')) }
      ],
      alNuevo: () => window.irA('vender'),
      acciones: {
        ver: verPedido,
        entregar: (p) => cargarPedidoEnCaja(p),
        convertir: (p) => guardarYRecargar('cambiarPedido', { id: p.id, cambio: 'convertir' }, 'pedidos', 'Ahora es un pedido'),
        cancelar: (p) => abrirFormulario({
          titulo: `Cancelar ${p.tipo.toLowerCase()} de ${p.cliente}`, texto: 'Queda registrado como cancelado.', boton: 'Cancelar pedido',
          alEnviar: () => guardarYRecargar('cambiarPedido', { id: p.id, cambio: 'cancelar' }, 'pedidos', 'Pedido cancelado')
        })
      }
    });
  }

  /* ============================================================
   * Compras a proveedores
   * ============================================================ */

  const generarCompraId = () => `C-${(crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/[^a-z0-9]/gi, '').slice(0, 14).toUpperCase()}`;

  function formularioProveedor(p, alGuardar) {
    abrirFormulario({
      titulo: p ? 'Editar proveedor' : 'Nuevo proveedor',
      campos: [
        { nombre: 'nombre', etiqueta: 'Nombre o razón social', valor: p ? p.nombre : '' },
        { nombre: 'ruc', etiqueta: 'RUC o DNI (opcional)', valor: p ? p.ruc : '' },
        { nombre: 'telefono', etiqueta: 'Teléfono (opcional)', tipo: 'tel', valor: p ? p.telefono : '' }
      ],
      alEnviar: async (v) => {
        const r = await api('guardarProveedor', { id: p && p.id, nombre: v.nombre, ruc: v.ruc, telefono: v.telefono });
        avisar('Proveedor guardado');
        alGuardar(r.proveedor);
      }
    });
  }

  async function abrirProveedores() {
    const r = await api('listarProveedores');
    abrirFormulario({ titulo: 'Proveedores', boton: 'Cerrar' });
    agregarAlDialogo(`<div class="cierre lista">${r.proveedores.map((p, i) => `<div>
      <span><b>${escapar(p.nombre)}</b><small>${escapar(p.telefono || p.ruc || '')}</small></span>
      <span>${p.saldo > 0 ? chip(`Debes ${monto(p.saldo)}`, 'ambar') : ''} ${botonFila('editar', i, 'Editar')}</span></div>`).join('')
      || '<div><span>Aún no tienes proveedores</span><span></span></div>'}</div>
      <button type="button" class="btn btn-primario" id="btnNuevoProveedor">Nuevo proveedor</button>`);
    $('formDialogo').onclick = (e) => {
      const b = e.target.closest('[data-accion=editar]');
      if (b) formularioProveedor(r.proveedores[Number(b.dataset.i)], () => mostrar('compras'));
    };
    $('btnNuevoProveedor').onclick = () => formularioProveedor(null, () => mostrar('compras'));
  }

  /** Líneas de la compra: producto, unidades, costo y vencimiento. */
  async function nuevaCompra() {
    const [pv, cat] = await Promise.all([api('listarProveedores'), api('catalogo')]);
    if (!pv.proveedores.length) {
      avisar('Primero registra un proveedor', 'alerta');
      formularioProveedor(null, () => mostrar('compras'));
      return;
    }
    const nombres = pv.proveedores.map((p) => p.nombre);
    const buscarProducto = (t) => {
      const q = normalizar(t.trim());
      return cat.productos.find((p) => p.codigo === t.trim()) || cat.productos.find((p) => normalizar(p.nombre) === q);
    };
    abrirFormulario({
      titulo: 'Nueva compra',
      texto: 'Suma al stock lo que llegó, actualiza el costo y anota lo que debes al proveedor.',
      campos: [
        { nombre: 'proveedor', etiqueta: 'Proveedor', tipo: 'select', opciones: nombres },
        { nombre: 'documento', etiqueta: 'Factura o guía (opcional)' },
        { nombre: 'pagado', etiqueta: 'Pagas ahora (S/, 0 si todo queda a crédito)', tipo: 'number', valor: '0' }
      ],
      boton: 'Registrar compra',
      alEnviar: async (f) => {
        const lineas = [...$('formDialogo').querySelectorAll('.linea-compra')].map((l) => {
          const t = l.querySelector('[data-c=producto]').value;
          if (!t.trim()) return null;
          const p = buscarProducto(t);
          if (!p) throw new Error(`No encuentro el producto "${t}". Elígelo de la lista.`);
          return { codigo: p.codigo, cantidad: Number(l.querySelector('[data-c=cantidad]').value),
            costo: Number(l.querySelector('[data-c=costo]').value), vence: l.querySelector('[data-c=vence]').value };
        }).filter(Boolean);
        if (!lineas.length) throw new Error('Agrega al menos un producto');
        const proveedor = pv.proveedores[nombres.indexOf(f.proveedor)];
        const r = await api('registrarCompra', { compraId: compraId, proveedorId: proveedor.id, documento: f.documento, pagado: Number(f.pagado) || 0, items: lineas });
        avisar(r.duplicado ? 'Esa compra ya estaba registrada' : `Compra registrada: ${monto(r.total)}${r.saldo > 0 ? ` (debes ${monto(r.saldo)})` : ''}`);
        mostrar('compras');
      }
    });
    const compraId = generarCompraId();
    const dialogo = $('dialogoForm');
    dialogo.classList.add('ancho');
    const linea = () => `<div class="linea-compra">
      <input data-c="producto" list="listaProductosCompra" placeholder="Código o nombre del producto" aria-label="Producto" autocomplete="off">
      <input data-c="cantidad" type="number" min="1" step="1" placeholder="Unid." aria-label="Unidades">
      <input data-c="costo" type="number" min="0" step="any" placeholder="Costo c/u" aria-label="Costo por unidad">
      <input data-c="vence" type="date" aria-label="Vencimiento (opcional)">
      <button type="button" class="quitar" data-quitar aria-label="Quitar línea">✕</button></div>`;
    agregarAntesDeBotones(`<datalist id="listaProductosCompra">${cat.productos.map((p) =>
      `<option value="${escapar(p.codigo)}">${escapar(p.nombre)}</option>`).join('')}</datalist>
      <div class="lineas-compra"><div class="encabezado-lineas"><span>Producto</span><span>Unidades</span><span>Costo</span><span>Vence</span><span></span></div>
      <div id="lineasCompra">${linea()}${linea()}</div>
      <div class="pie-lineas"><button type="button" class="enlace" id="btnOtraLinea">+ Agregar otro producto</button><b id="totalCompra">Total S/ 0.00</b></div></div>`);
    const recalcular = () => {
      let total = 0;
      dialogo.querySelectorAll('.linea-compra').forEach((l) => {
        total += aCentimos(l.querySelector('[data-c=costo]').value || 0) * Math.max(Math.floor(Number(l.querySelector('[data-c=cantidad]').value) || 0), 0);
      });
      $('totalCompra').textContent = `Total ${soles(total)}`;
    };
    dialogo.oninput = (e) => {
      recalcular();
      // Al elegir un producto se propone su último costo.
      if (e.target.dataset && e.target.dataset.c === 'producto') {
        const p = buscarProducto(e.target.value);
        const costo = e.target.closest('.linea-compra').querySelector('[data-c=costo]');
        if (p && p.costo && !costo.value) costo.value = p.costo;
        recalcular();
      }
    };
    dialogo.onclick = (e) => {
      if (e.target.id === 'btnOtraLinea') { $('lineasCompra').insertAdjacentHTML('beforeend', linea()); }
      const q = e.target.closest('[data-quitar]');
      if (q && dialogo.querySelectorAll('.linea-compra').length > 1) { q.closest('.linea-compra').remove(); recalcular(); }
    };
  }

  function verCompra(c) {
    abrirFormulario({ titulo: `Compra a ${c.proveedor}`, boton: 'Cerrar' });
    agregarAlDialogo(`<div class="cierre lista">
      ${fila('Fecha', escapar(c.fecha))}${c.documento ? fila('Documento', escapar(c.documento)) : ''}
      <h3>Productos</h3>
      ${c.items.map((i) => fila(`${i.cantidad} × ${escapar(i.nombre)} a ${monto(i.costo)}${i.vence ? ` (vence ${escapar(i.vence)})` : ''}`, monto(i.costo * i.cantidad))).join('')}
      <h3>Pagos</h3>
      ${c.pagos.map((p) => fila(`${escapar(p.fecha)} · ${escapar(p.metodo)}`, monto(p.monto))).join('') || fila('Sin pagos todavía', '')}
      ${fila('<b>Total</b>', `<b>${monto(c.total)}</b>`)}${fila('<b>Saldo</b>', `<b>${monto(c.saldo)}</b>`)}
    </div>`);
  }

  function pagarCompra(c) {
    abrirFormulario({
      titulo: `Pagar a ${c.proveedor}`,
      texto: `Debes ${monto(c.saldo)} de esta compra. Este pago no mueve el efectivo de tu caja.`,
      campos: [
        { nombre: 'monto', etiqueta: 'Monto (S/)', tipo: 'number', valor: c.saldo },
        { nombre: 'metodo', etiqueta: 'Cómo pagaste', tipo: 'select', opciones: ['Efectivo', 'Yape', 'Plin', 'Transferencia', 'Otro'] }
      ],
      boton: 'Registrar pago',
      alEnviar: (v) => guardarYRecargar('pagarCompra', { compraId: c.id, monto: v.monto, metodo: v.metodo }, 'compras', 'Pago registrado')
    });
  }

  async function compras(vigente) {
    const r = await api('listarCompras');
    if (!vigente()) return;
    const deuda = r.compras.reduce((s, c) => s + aCentimos(c.saldo), 0);
    const mes = fechaLima().slice(0, 7);
    dibujar({
      resumen: tarjetas([['Deuda con proveedores', soles(deuda)], ['Compras con saldo', r.compras.filter((c) => c.saldo > 0).length],
        ['Comprado este mes', monto(r.compras.filter((c) => c.fecha.startsWith(mes)).reduce((s, c) => s + c.total, 0))]]),
      filtro: 'Buscar por proveedor o documento',
      boton: 'Nueva compra',
      lista: r.compras,
      texto: (c) => `${c.proveedor} ${c.documento}`,
      vacio: ['Aún no registras compras', 'Registra lo que compras a tus proveedores para llevar tu stock, costos y deudas.'],
      columnas: [
        { titulo: 'Fecha', celda: (c) => escapar(c.fecha) },
        { titulo: 'Proveedor', celda: (c) => `<b>${escapar(c.proveedor)}</b>${c.documento ? `<small>${escapar(c.documento)}</small>` : ''}` },
        { titulo: 'Total', clase: 'num', celda: (c) => `<b>${monto(c.total)}</b>` },
        { titulo: 'Pagado', clase: 'num', celda: (c) => monto(c.pagado) },
        { titulo: 'Saldo', clase: 'num', celda: (c) => (c.saldo > 0 ? chip(monto(c.saldo), 'ambar') : chip('Pagada')) },
        { titulo: '', clase: 'num', celda: (c, i) => `${c.saldo > 0 ? botonFila('pagar', i, 'Pagar') : ''} ${botonFila('ver', i, 'Ver')}` }
      ],
      alNuevo: nuevaCompra,
      acciones: { pagar: pagarCompra, ver: verCompra }
    });
    contenedor().querySelector('.herramientas').insertAdjacentHTML('beforeend',
      '<button type="button" class="btn" id="btnProveedores">Proveedores</button>');
    $('btnProveedores').onclick = abrirProveedores;
  }

  Object.assign(Panel.vistas, { inicio, pedidos, compras });
})();

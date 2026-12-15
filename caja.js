/**
 * Turnos de caja (apertura y cierre por cajero) e impresión del ticket.
 */
'use strict';

window.Caja = (() => {
  const llaveTurno = () => llave(`turno_${estado.sesion.usuario.usuario}`);
  const monto = (n) => soles(aCentimos(n));

  const textoDiferencia = (d) =>
    d === 0 ? 'Cuadra' : d > 0 ? `Sobra ${monto(d)}` : `Falta ${monto(-d)}`;

  /* ---------- Estado del turno ---------- */

  function fijarTurno(turno) {
    estado.turno = turno || null;
    guardar(llaveTurno(), estado.turno);
    pintar();
  }

  function pintar() {
    const visible = Boolean(estado.sesion && estado.sesion.negocio) && estado.vista === 'vender';
    $('btnCaja').classList.toggle('hidden', !visible);
    $('estadoCaja').classList.toggle('hidden', !visible);
    $('btnMov').classList.toggle('hidden', !(visible && estado.turno));
    if (!visible) return;
    const abierta = Boolean(estado.turno);
    $('btnCaja').textContent = abierta ? 'Cerrar caja' : 'Abrir caja';
    $('btnCaja').className = `btn ${abierta ? '' : 'btn-aviso'}`;
    $('estadoCaja').textContent = abierta
      ? `Caja abierta desde ${estado.turno.apertura.slice(11, 16)}`
      : 'Caja sin abrir: las ventas no entran en un cierre';
    $('estadoCaja').className = `chip ${abierta ? 'neutro' : 'mal'}`;
  }

  /* ---------- Apertura y cierre ---------- */

  function abrir() {
    abrirFormulario({
      titulo: 'Abrir caja',
      campos: [{ nombre: 'fondo', etiqueta: 'Efectivo inicial en el cajón (S/)', tipo: 'number', valor: '0' }],
      boton: 'Abrir caja',
      alEnviar: async (v) => {
        const r = await api('abrirCaja', { fondo: v.fondo.trim() });
        fijarTurno(r.turno);
        avisar('Caja abierta');
      }
    });
    $('formDialogo').fondo.select();
  }

  async function cerrar() {
    // El cierre debe incluir todas las ventas hechas en esta PC.
    await enviarPendientes();
    const turno = estado.turno;
    if (!turno) return;
    if (leer(llave('pendientes'), []).length) {
      avisar('Hay ventas sin enviar. Conéctate a internet antes de cerrar la caja.', 'error');
      return;
    }
    abrirFormulario({
      titulo: 'Cerrar caja',
      texto: 'Cuenta el efectivo del cajón, incluido el fondo inicial. El resultado se muestra después de cerrar.',
      campos: [
        { nombre: 'contado', etiqueta: 'Efectivo contado (S/)', tipo: 'number' },
        { nombre: 'nota', etiqueta: 'Nota (retiros, gastos, observaciones)' }
      ],
      boton: 'Cerrar caja',
      alEnviar: async (v) => {
        if (v.contado.trim() === '') throw new Error('Escribe el efectivo contado');
        const r = await api('cerrarCaja', { turnoId: turno.id, contado: v.contado.trim(), nota: v.nota });
        fijarTurno(null);
        mostrarCierre(r.cierre);
      }
    });
  }

  /** Gasto, retiro o ingreso de efectivo del cajón: entra en el cuadre del cierre. */
  function movimiento() {
    abrirFormulario({
      titulo: 'Gasto, retiro o ingreso',
      texto: 'Se descuenta (o suma) del efectivo esperado al cerrar tu caja.',
      campos: [
        { nombre: 'tipo', etiqueta: 'Tipo', tipo: 'select', opciones: ['Gasto', 'Retiro', 'Ingreso'], valor: 'Gasto' },
        { nombre: 'monto', etiqueta: 'Monto (S/)', tipo: 'number' },
        { nombre: 'concepto', etiqueta: 'Concepto (ej. pago a proveedor, retiro del dueño)' }
      ],
      boton: 'Registrar',
      alEnviar: async (v) => {
        await api('registrarMovimiento', { tipo: v.tipo, monto: v.monto.trim(), concepto: v.concepto });
        avisar(`${v.tipo} registrado`);
      }
    });
  }

  function mostrarCierre(c) {
    abrirFormulario({ titulo: 'Caja cerrada', boton: 'Entendido' });
    const filas = [
      ['Tickets', c.tickets],
      ['Total vendido', monto(c.total)],
      ...METODOS.map((m) => [`Ventas con ${m}`, monto(c.porMetodo[m])]),
      ['Fondo inicial', monto(c.fondo)],
      ...[['Cobros de fiado en efectivo', c.abonosEfectivo], ['Ingresos', c.ingresos], ['Gastos', -c.gastos], ['Retiros', -c.retiros], ['Devoluciones en efectivo', -(c.devoluciones || 0)]]
        .filter(([, valor]) => valor !== 0).map(([nombre, valor]) => [nombre, (valor < 0 ? '− ' : '') + monto(Math.abs(valor))]),
      ['Efectivo esperado', monto(c.esperado)],
      ['Efectivo contado', monto(c.contado)],
      ['Resultado', textoDiferencia(c.diferencia)]
    ];
    $('formDialogo').querySelector('h2').insertAdjacentHTML('afterend',
      `<div class="cierre">${filas.map(([a, b]) => `<div><span>${a}</span><span>${b}</span></div>`).join('')}</div>`);
  }

  /* ---------- Ticket impreso ---------- */

  function recordarVenta(venta, recibido, vuelto) {
    guardar(llave('ultimaVenta'), {
      ...venta, recibido, vuelto,
      cajero: estado.sesion.usuario.nombre,
      cliente: venta.metodo === 'Crédito' ? ((estado.clientes.find((c) => c.id === venta.clienteId) || {}).nombre || '') : '',
      negocio: estado.sesion.negocio
    });
  }

  function imprimirUltima() {
    const v = leer(llave('ultimaVenta'), null);
    if (!v) {
      avisar('Todavía no hay una venta para imprimir en esta PC', 'alerta');
      return;
    }
    const linea = (a, b, clase = '') => `<div class="linea ${clase}"><span>${a}</span><span>${b}</span></div>`;
    $('ticketImpresion').innerHTML = `
      <h2>${escapar(v.negocio.nombre)}</h2>
      ${v.negocio.ruc ? `<p>RUC ${escapar(v.negocio.ruc)}</p>` : ''}
      <p>Nota de venta</p>
      <p>${escapar(v.ticketId)}</p>
      <p>${new Date(v.timestamp).toLocaleString('es-PE', { timeZone: 'America/Lima' })}</p>
      <p>Atendió: ${escapar(v.cajero)}</p>
      ${v.cliente ? `<p>Cliente: ${escapar(v.cliente)}</p>` : ''}
      <hr>
      ${v.items.map((i) => `<div>${escapar(i.nombre)}</div>
        ${linea(`${i.cantidad} x ${monto(i.precio)}`, soles(aCentimos(i.precio) * i.cantidad))}`).join('')}
      <hr>
      ${linea('TOTAL', soles(totalVenta(v)), 'total')}
      ${linea('Pago', escapar(v.metodo))}
      ${v.recibido === null ? '' : linea('Recibido', soles(v.recibido)) + linea('Vuelto', soles(v.vuelto))}
      <hr>
      <p>No es comprobante de pago.</p>
      <p>¡Gracias por su compra!</p>`;
    window.print();
    $('buscador').focus();
  }

  /* ---------- Eventos ---------- */

  window.addEventListener('DOMContentLoaded', () => {
    $('btnMov').addEventListener('click', movimiento);
    $('btnCaja').addEventListener('click', () => (estado.turno ? cerrar() : abrir()));
    // Preferencia de cada PC (no todas tienen impresora).
    $('autoImprimir').checked = leer('pos_autoImprimir', false);
    $('autoImprimir').addEventListener('change', (e) => {
      guardar('pos_autoImprimir', e.target.checked);
      $('buscador').focus();
    });
  });

  return { pintar, fijarTurno, recordarVenta, imprimirUltima, textoDiferencia };
})();

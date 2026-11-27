/* Plan de pagos (con exportación a PDF), reporte de deuda y registro de pagos de cuotas. */

const hoyISO = () => ahoraLocal().slice(0, 10);

/** Descarga un archivo del servidor enviando el token de sesión. */
async function descargar(ruta, nombre) {
  const r = await fetch('/api' + ruta, { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo descargar');
  const url = URL.createObjectURL(await r.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: nombre });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const tarjeta = (titulo, valor, clase = '') => `<div class="card ${clase}"><small>${titulo}</small><b>${valor}</b></div>`;

/* ==========================================================================
   Plan de pagos
   ========================================================================== */
async function planes(compraId) {
  $('#main').innerHTML = `
    <div class="top">
      <h2>Plan de pagos</h2>
      <div class="selector">
        <select id="pc" aria-label="Compra"></select>
        ${ayudaBtn('compra', 'plan')}
        <button class="btn" id="pdf" disabled>Exportar PDF</button>
      </div>
    </div>
    <div id="pl"></div>`;

  let compras;
  try { compras = (await api('/compras')).filter(c => c.estado === 'CONFIRMADA'); }
  catch (e) { return toast(e.message); }

  if (!compras.length) {
    $('#pc').hidden = true;
    $('#pl').innerHTML = '<div class="tbl"><div class="vacio">Aún no hay compras confirmadas. Registra una en «Compras a crédito».</div></div>';
    return;
  }
  $('#pc').innerHTML = compras.map(c =>
    `<option value="${c.id}">#${c.id} · ${esc(c.cliente)} · ${esc(c.producto)} · ${fd(c.fecha_compra.slice(0, 10))}</option>`).join('');
  if (compraId) $('#pc').value = compraId;

  $('#pc').onchange = () => pintarPlan($('#pc').value);
  $('#pdf').onclick = () => descargar(`/compras/${$('#pc').value}/plan.pdf`, `plan-de-pagos-${$('#pc').value}.pdf`).catch(e => toast(e.message));
  pintarPlan($('#pc').value);
}

async function pintarPlan(id) {
  let P;
  try { P = await api(`/compras/${id}/plan`); } catch (e) { return toast(e.message); }
  $('#pdf').disabled = false;
  const mon = P.cliente.moneda, k = P.compra;
  const filas = P.cuotas.map(u => `
    <tr>
      <td>${u.numero}</td><td>${fd(u.fecha_vencimiento)}</td><td class="num">${u.dias}</td>
      <td class="num">${money(u.saldo_inicial, mon)}</td><td class="num">${money(u.interes, mon)}</td>
      <td class="num">${money(u.amortizacion, mon)}</td><td class="num"><b>${money(u.importe, mon)}</b></td>
      <td class="num">${money(u.saldo_final, mon)}</td>
      <td>${u.estado === 'PAGADA'
        ? `<span class="tag" title="Pagada el ${fd(u.fecha_pago)}">Pagada</span>`
        : `<span class="tag p">Pendiente</span> <button class="btn sec sm" data-pagar="${u.id}">Registrar pago</button>`}</td>
    </tr>`).join('');

  const gracia = P.gracia
    ? `<p class="nota">Período de gracia: <b>${P.gracia} días</b> (de la compra a la primera fecha de pago) · deuda capitalizada: <b>${money(P.capitalizada, mon)}</b> · cuotas cada 30 días.</p>` : '';
  $('#pl').innerHTML = `
    ${gracia}
    <div class="cards">
      ${tarjeta('Deuda inicial', money(k.monto, mon))}
      ${tarjeta('Tasa efectiva mensual', P.tem.toFixed(2) + ' %')}
      ${tarjeta(k.modalidad === 'MESES' ? 'Cuota fija' : 'Cuota única', money(k.cuota_fija, mon))}
      ${tarjeta('TCEA', Number(k.tcea).toFixed(2) + ' %')}
    </div>
    <div class="tbl"><table>
      <thead><tr><th>N.º</th><th>Vence</th><th class="num">Días</th><th class="num">Saldo inicial</th><th class="num">Interés</th>
        <th class="num">Amortización</th><th class="num">Cuota</th><th class="num">Saldo final</th><th>Estado</th></tr></thead>
      <tbody>${filas}</tbody>
      <tfoot><tr><td colspan="4">Totales</td><td class="num">${money(P.totales.interes, mon)}</td>
        <td class="num">${money(P.totales.amortizacion, mon)}</td><td class="num">${money(P.totales.importe, mon)}</td><td></td><td></td></tr></tfoot>
    </table></div>`;
  $('#pl').plan = P;
}

/* ==========================================================================
   Registrar pago de una cuota
   ========================================================================== */
function abrirPago(cuotaId) {
  const P = $('#pl').plan, u = P.cuotas.find(x => x.id == cuotaId), mon = P.cliente.moneda;
  $('#frm2').innerHTML = `
    <h3>Registrar pago · cuota ${u.numero} de ${P.cuotas.length}</h3>
    <p class="full">Vence el <b>${fd(u.fecha_vencimiento)}</b> · importe <b>${money(u.importe, mon)}</b></p>
    <div class="full">
      <label for="fp">Fecha de pago${ayudaBtn('fecha_pago', 'pago')}</label>
      <input id="fp" type="date" value="${hoyISO()}" min="${P.compra.fecha_compra.slice(0, 10)}" max="${hoyISO()}" required>
    </div>
    <p class="full pv" id="pvp"></p>
    <p class="err full" id="fe2" role="alert"></p>
    <div class="pie full">
      <button type="button" class="btn sec" id="cx2">Cancelar</button>
      <button class="btn">Registrar pago</button>
    </div>`;
  const calc = () => {
    const m = Calculos.calcularMora(u.importe, u.fecha_vencimiento, $('#fp').value, P.cliente);
    $('#pvp').textContent = m.dias
      ? `${m.dias} días de atraso · mora ${money(m.mora, mon)} · total a pagar ${money(u.importe + m.mora, mon)}`
      : `Sin mora · total a pagar ${money(u.importe, mon)}`;
  };
  $('#fp').oninput = calc; calc();
  $('#cx2').onclick = () => $('#dlg2').close();
  $('#frm2').onsubmit = async e => {
    e.preventDefault();
    try {
      const r = await api(`/cuotas/${cuotaId}/pago`, 'POST', { fecha_pago: $('#fp').value });
      $('#dlg2').close();
      toast(`Pago registrado: ${money(r.total_pagado, mon)}`);
      pintarPlan(P.compra.id);
    } catch (x) { $('#fe2').textContent = x.message; }
  };
  $('#dlg2').showModal();
}

/* ==========================================================================
   Reporte de deuda
   ========================================================================== */
async function reporte() {
  $('#main').innerHTML = `
    <div class="top">
      <h2>Reporte de deuda</h2>
      <div class="selector">
        <select id="rc" aria-label="Cliente"></select>
        <input id="rf" type="date" value="${hoyISO()}" aria-label="Fecha de consulta">
        ${ayudaBtn('cliente', 'reporte')}
      </div>
    </div>
    <div id="rp"></div>`;
  let clientes;
  try { clientes = (await api('/clientes')).filter(c => c.activo); } catch (e) { return toast(e.message); }
  if (!clientes.length) {
    $('#rc').hidden = $('#rf').hidden = true;
    $('#rp').innerHTML = '<div class="tbl"><div class="vacio">Aún no hay clientes activos.</div></div>';
    return;
  }
  $('#rc').innerHTML = clientes.map(c => `<option value="${c.id}">${esc(c.nombres)} ${esc(c.apellidos)} · ${esc(c.dni)}</option>`).join('');
  $('#rc').onchange = $('#rf').onchange = pintarReporte;
  pintarReporte();
}

async function pintarReporte() {
  const fecha = $('#rf').value || hoyISO();
  let R;
  try { R = await api(`/reporte-deuda?cliente_id=${$('#rc').value}&fecha=${fecha}`); } catch (e) { return toast(e.message); }
  const mon = R.cliente.moneda;
  const aviso = R.cuotas_vencidas
    ? `<div class="aviso-mora"><b>El cliente tiene ${R.cuotas_vencidas} cuota${R.cuotas_vencidas > 1 ? 's' : ''} vencida${R.cuotas_vencidas > 1 ? 's' : ''}.</b>
        Pagarla${R.cuotas_vencidas > 1 ? 's' : ''} al ${fd(R.fecha)} cuesta ${money(R.total_exigible, mon)} (cuota${R.cuotas_vencidas > 1 ? 's' : ''} + mora de ${money(R.mora_total, mon)}).</div>`
    : `<div class="aviso-mora aviso-ok"><b>Sin cuotas vencidas</b> al ${fd(R.fecha)}.</div>`;
  const filas = R.filas.map(f => `
    <tr>
      <td>${f.numero} de ${f.total_cuotas}<br><small>${esc(f.producto)} · compra #${f.compra_id}</small></td>
      <td>${fd(f.fecha_vencimiento)}</td><td class="num">${money(f.importe, mon)}</td>
      <td class="num">${f.dias_atraso || '—'}</td><td class="num">${f.mora ? money(f.mora, mon) : '—'}</td>
      <td class="num">${f.estado === 'VENCIDA' ? `<b>${money(f.total, mon)}</b>` : money(f.total, mon)}</td>
      <td><span class="tag ${f.estado === 'VENCIDA' ? 'v' : 'p'}">${f.estado === 'VENCIDA' ? 'Vencida' : 'Por vencer'}</span></td>
    </tr>`).join('');
  $('#rp').innerHTML = `
    <p class="nota">${esc(R.cliente.nombres)} ${esc(R.cliente.apellidos)} · al ${fd(R.fecha)}</p>
    ${aviso}
    <div class="cards">
      ${tarjeta('Capital pendiente', money(R.capital_pendiente, mon))}
      ${tarjeta('Límite de crédito', money(R.cliente.limite_credito, mon))}
      ${tarjeta('Disponible', money(R.disponible, mon))}
      ${tarjeta('Total exigible hoy', money(R.total_exigible, mon), R.total_exigible ? 'rojo' : '')}
    </div>
    <div class="tbl">${R.filas.length ? `<table>
      <thead><tr><th>Cuota</th><th>Vence</th><th class="num">Importe</th><th class="num">Días de atraso</th><th class="num">Mora</th>
        <th class="num">Total a pagar</th><th>Estado</th></tr></thead><tbody>${filas}</tbody></table>`
      : '<div class="vacio">Este cliente no tiene cuotas pendientes.</div>'}</div>`;
}

/* ---- Acciones de los botones dentro de la página ------------------------ */
$('#main').addEventListener('click', e => {
  const t = e.target;
  if (t.dataset.plan) irA('planes', t.dataset.plan);
  if (t.dataset.pagar) abrirPago(t.dataset.pagar);
});

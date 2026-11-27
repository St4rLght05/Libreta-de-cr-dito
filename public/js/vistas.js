/* Vistas: listados con alta/baja, formulario modal y ficha del cliente. */

/* ---- Estado de la vista actual ------------------------------------------ */
let cur = null;      // clave de la entidad en pantalla
let rows = [];       // filas cargadas
let editing = null;  // registro en edición (null = alta)
let imgData = null;  // imagen del formulario en base64

/* ==========================================================================
   Listado
   ========================================================================== */
async function lista(clave) {
  cur = clave;
  const E = ENT[clave];

  $('#main').innerHTML = `
    <div class="top">
      <h2>${E.t}</h2>
      <input id="q" type="search" placeholder="Buscar…" aria-label="Buscar">
      <button class="btn" id="nuevo">${E.nueva}</button>
    </div>
    ${E.nota ? `<p class="nota">${E.nota}</p>` : ''}
    <div class="tbl" id="tb"></div>`;

  $('#nuevo').onclick = () => abrirFormulario();
  $('#q').oninput = pintar;

  try {
    if (E.prep) await E.prep();
    rows = await api(E.api || '/' + clave);
  } catch (e) {
    return toast(e.message);
  }
  pintar();
}

function pintar() {
  const E = ENT[cur];
  const busqueda = ($('#q').value || '').toLowerCase();
  const filas = rows.filter(r => JSON.stringify(r).toLowerCase().includes(busqueda));

  const estado = r => E.tag
    ? E.tag(r)
    : `<span class="tag ${r.activo ? '' : 'b'}">${r.activo ? 'Activo' : 'De baja'}</span>`;

  const acciones = r => E.acts
    ? E.acts(r)
    : `<button class="btn sec sm" data-e="${r.id}">Editar</button>
       <button class="btn sm ${r.activo ? 'red' : 'grn'}" data-b="${r.id}">${r.activo ? 'Dar de baja' : 'Dar de alta'}</button>`;

  if (!filas.length) {
    $('#tb').innerHTML = `<div class="vacio">${rows.length
      ? 'Sin resultados.'
      : `Aún no hay registros. Usa “${E.nueva}” para empezar.`}</div>`;
    return;
  }

  $('#tb').innerHTML = `
    <table>
      <thead>
        <tr>${E.cols.map(c => `<th>${c[0]}</th>`).join('')}<th>Estado</th><th></th></tr>
      </thead>
      <tbody>
        ${filas.map(r => `
          <tr class="${(E.off ? E.off(r) : !r.activo) ? 'baja' : ''}">
            ${E.cols.map(c => `<td>${c[1](r)}</td>`).join('')}
            <td>${estado(r)}</td>
            <td class="acc">${acciones(r)}</td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

/* Acciones de las filas: editar, dar de baja/alta, cambiar estado de una compra */
$('#main').onclick = async e => {
  const t = e.target;
  const E = ENT[cur];

  if (t.dataset.e) abrirFormulario(rows.find(r => r.id == t.dataset.e));

  if (t.dataset.b) {
    const r = rows.find(x => x.id == t.dataset.b);
    const accion = r.activo ? 'dar de baja' : 'dar de alta';
    if (!confirm(`¿Seguro que quieres ${accion} este registro?`)) return;
    try {
      await api(`/${cur}/${r.id}/estado`, 'PATCH');
      toast(r.activo ? 'Dado de baja' : 'Dado de alta');
      lista(cur);
    } catch (x) { toast(x.message); }
  }

  if (t.dataset.x) {
    const verbo = { CONFIRMADA: 'aprobar', RECHAZADA: 'rechazar', ANULADA: 'anular o cancelar' }[t.dataset.x];
    if (!confirm(`¿Seguro que quieres ${verbo} esta compra?`)) return;
    try {
      await api(`${E.api}/${t.dataset.id}/estado`, 'PATCH', { estado: t.dataset.x });
      toast('Listo');
      lista(cur);
    } catch (x) { toast(x.message); }
  }
};

/* ==========================================================================
   Formulario modal
   ========================================================================== */
function abrirFormulario(registro) {
  const E = ENT[cur];
  editing = registro || null;
  imgData = registro?.imagen || null;

  const valor = k => registro ? registro[k] : (E.def || {})[k];

  $('#frm').innerHTML = `
    <h3>${registro ? 'Editar ' + E.s : E.nueva}</h3>
    ${E.fields.map(f => campoHTML(f, registro, valor)).join('')}
    <p class="err full" id="fe" role="alert"></p>
    <div class="pie full">
      <button type="button" class="btn sec" id="cx">Cancelar</button>
      <button class="btn">Guardar</button>
    </div>`;

  $('#cx').onclick = () => $('#dlg').close();

  const inputImagen = $('#f_imagen');
  if (inputImagen) inputImagen.onchange = () => leerImagen(inputImagen);

  $('#frm').oninput = $('#frm').onchange = actualizarCondiciones;
  actualizarCondiciones();
  $('#dlg').showModal();
}

/** HTML de un campo del formulario según su tipo. */
function campoHTML(f, registro, valor) {
  if (f.sec) return `<div class="sec">${f.sec}</div>`;
  if (f.alta && registro) return '';
  if (f.t === 'info') return '<p class="full pv" id="pv"></p>';

  const id = 'f_' + f.k;
  const v = valor(f.k) ?? '';
  const clase = f.full || f.t === 'textarea' ? 'full' : '';
  const etiqueta = f.t === 'password'
    ? (registro ? 'Nueva contraseña (opcional)' : 'Contraseña (mín. 6)')
    : f.l;
  const req = (f.req || (f.t === 'password' && !registro)) ? 'required' : '';

  let input;
  if (f.t === 'select') {
    const opciones = f.opts
      .map(o => `<option value="${o[0]}" ${o[0] == v ? 'selected' : ''}>${esc(o[1])}</option>`)
      .join('');
    input = `<select id="${id}" ${req}>${opciones}</select>`;
  } else if (f.t === 'textarea') {
    input = `<textarea id="${id}" rows="2">${esc(v)}</textarea>`;
  } else if (f.t === 'checkbox') {
    return `
      <div class="chk full" data-k="${f.k}">
        <input type="checkbox" id="${id}" ${v ? 'checked' : ''}>
        <label for="${id}">${f.l}</label>${ayudaBtn(f.k, cur)}
      </div>`;
  } else if (f.t === 'image') {
    input = `<input type="file" id="${id}" accept="image/png,image/jpeg,image/webp">`;
  } else {
    const atributos = [
      f.step ? `step="${f.step}"` : '',
      f.min != null ? `min="${f.min}"` : '',
      f.max != null ? `max="${f.max}"` : '',
      f.t === 'password' ? 'autocomplete="new-password"' : ''
    ].join(' ');
    input = `<input id="${id}" type="${f.t}" value="${esc(v)}" ${req} ${atributos}>`;
  }

  return `<div class="${clase}" data-k="${f.k}"><label for="${id}">${etiqueta}${ayudaBtn(f.k, cur === 'miscompras' ? 'compras' : cur)}</label>${input}</div>`;
}

function leerImagen(input) {
  const archivo = input.files[0];
  if (!archivo) return;
  if (archivo.size > 500000) {
    input.value = '';
    $('#fe').textContent = 'La imagen supera 500 KB';
    return;
  }
  const lector = new FileReader();
  lector.onload = () => { imgData = lector.result; };
  lector.readAsDataURL(archivo);
}

/** Valores actuales del formulario, con el tipo correcto para cada campo. */
function leerFormulario() {
  const datos = {};
  ENT[cur].fields.forEach(f => {
    if (f.sec || f.t === 'info' || f.t === 'image' || (f.alta && editing)) return;
    const el = $('#f_' + f.k);
    if (f.t === 'checkbox') datos[f.k] = el.checked ? 1 : 0;
    else if (f.t === 'number') datos[f.k] = el.value === '' ? '' : Number(el.value);
    else datos[f.k] = el.value;
  });
  if (ENT[cur].fields.some(f => f.t === 'image')) datos.imagen = imgData;
  return datos;
}

/** Muestra/oculta campos condicionales y actualiza la vista previa de la deuda. */
function actualizarCondiciones() {
  const valores = leerFormulario();

  const vistaPrevia = $('#pv');
  if (vistaPrevia) vistaPrevia.textContent = ENT[cur].preview ? ENT[cur].preview(valores) : '';

  ENT[cur].fields.forEach(f => {
    if (!f.when) return;
    const contenedor = document.querySelector(`#frm [data-k="${f.k}"]`);
    const visible = !!f.when(valores);
    contenedor.hidden = !visible;
    contenedor.querySelectorAll('input,select').forEach(i => { i.disabled = !visible; });
  });
}

$('#frm').onsubmit = async e => {
  e.preventDefault();
  try {
    const cuerpo = leerFormulario();
    const base = ENT[cur].api || '/' + cur;
    if (editing) await api(`${base}/${editing.id}`, 'PUT', cuerpo);
    else await api(base, 'POST', cuerpo);

    $('#dlg').close();
    toast('Guardado');
    lista(cur);
  } catch (x) {
    $('#fe').textContent = x.message;
  }
};

/* ==========================================================================
   Ficha del cliente ("Mi crédito")
   ========================================================================== */
async function perfil() {
  $('#main').innerHTML = `
    <div class="top"><h2>Mi crédito</h2></div>
    <div id="pf"></div>`;

  try {
    const { cliente: c, negocio: n, usado } = await api('/mi-perfil');
    const dato = (titulo, texto) => `<div><b>${titulo}</b><span>${esc(texto)}</span></div>`;

    $('#pf').innerHTML = `
      <p>Crédito otorgado por <b>${esc(n.nombre)}</b> (${esc(n.giro)}).</p>
      <div class="ficha">
        ${dato('Cliente', c.nombres + ' ' + c.apellidos)}
        ${dato('Límite de crédito', money(c.limite_credito, c.moneda))}
        ${dato('Comprometido', money(usado, c.moneda))}
        ${dato('Disponible', money(Calculos.creditoDisponible(c.limite_credito, usado), c.moneda))}
        ${dato('Plazo máximo', c.max_meses + ' meses')}
        ${dato('Fecha de corte', 'Día ' + c.dia_corte + ' de cada mes')}
        ${dato('Fecha de pago', 'Día ' + c.dia_pago + ' de cada mes')}
        ${dato('Tasa de interés', `${c.tasa}% ${c.tipo_tasa.toLowerCase()} ${perName(c.periodo_tasa)}`)}
        ${dato('Tasa moratoria', `${c.tasa_mora}% ${c.tipo_tasa_mora.toLowerCase()} ${perName(c.periodo_mora)}`)}
      </div>`;
  } catch (e) {
    toast(e.message);
  }
}

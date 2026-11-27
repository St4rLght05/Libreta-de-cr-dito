/* Botones de ayuda «?»: textos por campo y comportamiento de la burbuja.
   Un campo puede tener un texto propio de su pantalla («pantalla.campo») o uno general («campo»). */

const HELP = {
  /* Acceso */
  'login.usuario':  ['Usuario', 'El nombre con el que te registró tu tienda o el administrador. No distingue mayúsculas. Ej.: maria.rojas.'],
  'login.password': ['Contraseña', 'La que te asignaron (mínimo 6 caracteres). Tras 5 intentos fallidos el acceso se bloquea 10 minutos.'],

  /* Tiendas */
  nombre:        ['Nombre', 'Nombre con el que se identifica en el sistema. Obligatorio, hasta 120 caracteres.'],
  giro:          ['Giro', 'Tipo de negocio: bodega, panadería, peluquería, ferretería… Obligatorio.'],
  ruc:           ['RUC', 'Número de RUC del negocio. Opcional; solo letras y números.'],
  telefono:      ['Teléfono', 'Número de contacto. Opcional. Ej.: 987 654 321.'],
  email:         ['Correo', 'Correo electrónico de contacto. Opcional; debe tener formato nombre@dominio.com.'],
  direccion:     ['Dirección', 'Dirección del local o del domicilio. Opcional, hasta 200 caracteres.'],
  admin_usuario: ['Usuario', 'Usuario con el que entrará el administrador de la tienda. Debe ser único y no se puede cambiar después.'],
  password:      ['Contraseña', 'Mínimo 6 caracteres. Al editar, déjala vacía para conservar la actual.'],

  /* Productos */
  'productos.nombre': ['Nombre', 'Nombre del producto o servicio que se vende a crédito. Obligatorio.'],
  unidad_medida:  ['Unidad de medida', 'Cómo se vende: kg, unidad, saco, servicio… Obligatorio.'],
  marca:          ['Marca', 'Marca del producto. Opcional.'],
  proveedor:      ['Proveedor', 'Quién te lo vende. Opcional.'],
  descripcion:    ['Descripción', 'Detalle adicional del producto. Opcional, hasta 500 caracteres.'],
  imagen:         ['Imagen', 'Foto del producto en PNG, JPG o WEBP. Opcional; máximo 500 KB.'],
  precio_contado: ['Precio contado', 'Lo que cuesta si se paga al instante. Número con hasta 2 decimales.'],
  precio_lista:   ['Precio de lista', 'Precio al crédito: es la deuda base (sin intereses). No puede ser menor al precio contado.'],
  pago_fin_mes:   ['Un solo pago', 'Permite pagar todo en la próxima fecha de pago del cliente.'],
  pago_en_meses:  ['En cuotas', 'Permite pagar en cuotas mensuales iguales con interés.'],
  'productos.max_meses': ['Máximo de meses', 'Plazo máximo en cuotas para este producto. Entero entre 2 y 60.'],

  /* Clientes */
  nombres:   ['Nombres', 'Nombres del cliente. Obligatorio.'],
  apellidos: ['Apellidos', 'Apellidos del cliente. Obligatorio.'],
  dni:       ['DNI / documento', 'De 8 a 15 letras o números, sin espacios. No puede repetirse dentro de la tienda.'],
  moneda:    ['Moneda', 'Moneda en que se otorga el crédito: soles (S/) o dólares (US$). Todos los montos del cliente se expresan en ella.'],
  limite_credito: ['Límite de crédito', 'Máximo de deuda de capital que el cliente puede tener a la vez. Mayor que 0.'],
  'clientes.max_meses': ['Máximo de meses', 'Plazo más largo que se le permite al cliente para pagar en cuotas. Entero entre 1 y 60.'],
  dia_corte: ['Día de corte', 'Las compras hasta este día entran al ciclo actual; las posteriores, al siguiente (1 a 28).'],
  dia_pago:  ['Día de pago', 'Día del mes en que vencen las cuotas (1 a 28).'],
  tipo_tasa: ['Tipo de tasa', 'Efectiva: el interés ya incluye la capitalización. Nominal: debes indicar cada cuánto se capitaliza.'],
  tasa:      ['Tasa (%)', 'Escribe el porcentaje sin el símbolo %. Ej.: 3 para 3 %. Debe ser mayor que 0.'],
  periodo_tasa: ['Período de la tasa', 'Lapso al que corresponde la tasa: mensual (30 días), anual (360 días), etc.'],
  capitalizacion: ['Capitalización', 'Cada cuántos días los intereses se suman al capital para generar nuevos intereses. Solo aplica a tasa nominal. Ej.: «Mensual» = 30 días.'],
  tipo_tasa_mora:  ['Tipo de tasa', 'Efectiva: el interés ya incluye la capitalización. Nominal: debes indicar cada cuánto se capitaliza.'],
  tasa_mora:       ['Tasa moratoria', 'Interés extra que se cobra por cada día de atraso en una cuota. Puede ser 0.'],
  periodo_mora:    ['Período de la tasa', 'Lapso al que corresponde la tasa moratoria: mensual (30 días), anual (360 días), etc.'],
  cap_mora:        ['Capitalización', 'Cada cuántos días la mora se suma al capital vencido. Solo aplica a tasa nominal.'],
  usuario:         ['Usuario', 'Con él entrará el cliente a ver su crédito. Si lo dejas vacío se usa el documento. Debe ser único.'],

  /* Compras */
  cliente_id:   ['Cliente', 'Cliente activo que recibe el crédito. Sus tasas, día de corte y de pago definen el plan de pagos.'],
  producto_id:  ['Producto o servicio', 'Producto disponible de la tienda. La deuda base es su precio de lista × cantidad.'],
  cantidad:     ['Cantidad', 'Unidades compradas; puede tener decimales (ej.: 2.5 kg). Mayor que 0.'],
  fecha_compra: ['Fecha de compra', 'Fecha y hora reales de la compra; no puede ser futura.'],
  modalidad:    ['Modalidad de pago', 'Un solo pago: todo se cobra en la próxima fecha de pago. En cuotas: cuotas mensuales iguales con interés.'],
  num_meses:    ['Número de meses', 'Entre 2 y el menor plazo máximo permitido por el producto y por el cliente.'],
  nota:         ['Nota', 'Comentario opcional sobre la compra, hasta 200 caracteres.'],

  /* Pago de una cuota */
  fecha_pago: ['Fecha de pago', 'Día en que el cliente pagó. No puede ser anterior a la compra ni futura. Si es posterior al vencimiento se cobra mora por cada día de atraso.'],

  /* Vistas nuevas */
  'plan.compra':   ['Compra', 'Elige una compra confirmada para ver su cronograma: cada cuota con su interés, amortización y saldo.'],
  'reporte.cliente': ['Cliente y fecha', 'Elige el cliente y la fecha de consulta. Las cuotas vencidas antes de esa fecha generan mora por cada día de atraso.']
};

/** HTML del botón «?» para un campo. `clave` busca «pantalla.campo» y luego «campo». */
function ayudaBtn(clave, pantalla) {
  const h = HELP[pantalla + '.' + clave] || HELP[clave];
  if (!h) return '';
  return `<button type="button" class="ayuda" data-ayuda="${esc(pantalla + '.' + clave)}" aria-label="Ayuda: ${esc(h[0])}">?</button>`;
}

/* Burbuja única, reutilizada: se coloca dentro del diálogo abierto (si lo hay) para quedar encima de él */
const burbuja = document.createElement('div');
burbuja.id = 'burbuja';
burbuja.setAttribute('role', 'tooltip');
burbuja.hidden = true;
document.body.appendChild(burbuja);
let anclaAyuda = null;

function mostrarAyuda(btn) {
  const clave = btn.dataset.ayuda;
  const h = HELP[clave] || HELP[clave.split('.').slice(1).join('.')];
  if (!h) return;
  anclaAyuda = btn;
  burbuja.innerHTML = `<b>${esc(h[0])}.</b> ${esc(h[1])}`;
  (btn.closest('dialog[open]') || document.body).appendChild(burbuja);
  burbuja.hidden = false;
  btn.setAttribute('aria-describedby', 'burbuja');
  const r = btn.getBoundingClientRect(), w = burbuja.offsetWidth, alto = burbuja.offsetHeight;
  let x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
  let y = r.top - alto - 8;
  if (y < 8) y = r.bottom + 8;
  burbuja.style.left = x + 'px';
  burbuja.style.top = y + 'px';
}
function ocultarAyuda() {
  burbuja.hidden = true;
  if (anclaAyuda) anclaAyuda.removeAttribute('aria-describedby');
  anclaAyuda = null;
}

const esAyuda = e => e.target.closest && e.target.closest('.ayuda');
document.addEventListener('mouseover', e => { const b = esAyuda(e); if (b) mostrarAyuda(b); });
document.addEventListener('mouseout',  e => { if (esAyuda(e) && anclaAyuda !== document.activeElement) ocultarAyuda(); });
document.addEventListener('focusin',   e => { const b = esAyuda(e); if (b) mostrarAyuda(b); });
document.addEventListener('focusout',  e => { if (esAyuda(e)) ocultarAyuda(); });
document.addEventListener('click', e => {           // toque en pantallas táctiles
  const b = esAyuda(e);
  if (b) { e.preventDefault(); b.focus(); mostrarAyuda(b); }
  else ocultarAyuda();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') ocultarAyuda(); }, true);
addEventListener('scroll', ocultarAyuda, true);

/** Rotula un campo del HTML estático (login) con su botón «?». */
function ayudasEstaticas() {
  document.querySelectorAll('[data-ayuda-para]').forEach(l => {
    if (l.querySelector('.ayuda')) return;
    l.insertAdjacentHTML('beforeend', ayudaBtn(l.dataset.ayudaPara, 'login'));
  });
}

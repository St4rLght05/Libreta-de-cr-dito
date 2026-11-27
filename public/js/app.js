/* Arranque: login, navegación por rol y cierre de sesión. */

/* Secciones del menú según el rol */
const NAV = {
  SUPERADMIN: [
    ['negocios', 'Tiendas']
  ],
  ADMIN_NEGOCIO: [
    ['productos', 'Productos y servicios'],
    ['clientes', 'Clientes'],
    ['compras', 'Compras a crédito'],
    ['planes', 'Plan de pagos'],
    ['reporte', 'Reporte de deuda']
  ],
  CLIENTE: [
    ['perfil', 'Mi crédito'],
    ['miscompras', 'Mis compras']
  ]
};

/** Carga el usuario y muestra la aplicación. */
async function iniciar() {
  try {
    me = await api('/me');
  } catch {
    return cerrarSesion();
  }

  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#who').textContent = me.negocio ? `${me.negocio.nombre} · ${me.usuario}` : me.usuario;
  $('#nav').innerHTML = NAV[me.rol]
    .map(([clave, texto]) => `<button data-v="${clave}">${texto}</button>`)
    .join('');

  irA(NAV[me.rol][0][0]);
}

/** Cambia de sección. */
function irA(vista, extra) {
  document.querySelectorAll('#nav button')
    .forEach(b => b.classList.toggle('on', b.dataset.v === vista));
  if (vista === 'perfil') perfil();
  else if (vista === 'planes') planes(extra);
  else if (vista === 'reporte') reporte();
  else lista(vista);
}

$('#nav').onclick = e => { if (e.target.dataset.v) irA(e.target.dataset.v); };
$('#out').onclick = cerrarSesion;

ayudasEstaticas();

/* Login */
$('#fl').onsubmit = async e => {
  e.preventDefault();
  $('#le').textContent = '';
  try {
    const datos = await api('/login', 'POST', { usuario: $('#lu').value, password: $('#lp').value });
    token = datos.token;
    localStorage.setItem('t', token);
    iniciar();
  } catch (x) {
    $('#le').textContent = x.message;
  }
};

/* Si ya hay una sesión guardada, entrar directo */
if (token) iniciar();

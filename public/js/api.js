/* Comunicación con el servidor, sesión y avisos. */

const $ = selector => document.querySelector(selector);

let token = localStorage.getItem('t'); // JWT de la sesión
let me = null;                          // usuario autenticado

/** Llama a la API y devuelve el JSON; lanza Error con el mensaje del servidor. */
async function api(ruta, metodo = 'GET', cuerpo) {
  const respuesta = await fetch('/api' + ruta, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: 'Bearer ' + token })
    },
    body: cuerpo && JSON.stringify(cuerpo)
  });

  const datos = await respuesta.json().catch(() => ({}));

  if (respuesta.status === 401 && token) cerrarSesion();
  if (!respuesta.ok) throw new Error(datos.error || 'Ocurrió un error');
  return datos;
}

/** Aviso breve en la esquina inferior. */
function toast(mensaje) {
  const el = $('#toast');
  el.textContent = mensaje;
  el.classList.add('on');
  setTimeout(() => el.classList.remove('on'), 2400);
}

function cerrarSesion() {
  token = null;
  localStorage.removeItem('t');
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#lp').value = '';
}

const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const PDFDocument = require('pdfkit');
const {
  calcularMonto, calcularFechaPago, creditoDisponible, excedeLimite, plazoMaximo, fechaHoraActual,
  generarPlan, calcularMora, resumirDeuda, diasEntre
} = require('./public/js/calculos.js'); // algoritmos matemáticos (compartidos con el navegador)

const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'cambia-este-secreto-en-produccion';
const db = new DatabaseSync(process.env.DB_FILE || path.join(__dirname, 'creditos.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
const tx = fn => () => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

/* ---------- Esquema ---------- */
db.exec(`
CREATE TABLE IF NOT EXISTS negocios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL, giro TEXT NOT NULL, ruc TEXT UNIQUE,
  direccion TEXT, telefono TEXT, email TEXT,
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS productos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  nombre TEXT NOT NULL, proveedor TEXT, marca TEXT, descripcion TEXT,
  unidad_medida TEXT NOT NULL, imagen TEXT,
  precio_contado REAL NOT NULL CHECK (precio_contado >= 0),
  precio_lista REAL NOT NULL CHECK (precio_lista >= 0),
  pago_fin_mes INTEGER NOT NULL DEFAULT 1,
  pago_en_meses INTEGER NOT NULL DEFAULT 0,
  max_meses INTEGER,
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS clientes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  nombres TEXT NOT NULL, apellidos TEXT NOT NULL, dni TEXT NOT NULL,
  direccion TEXT, telefono TEXT, email TEXT,
  moneda TEXT NOT NULL CHECK (moneda IN ('PEN','USD')),
  tipo_tasa TEXT NOT NULL CHECK (tipo_tasa IN ('NOMINAL','EFECTIVA')),
  tasa REAL NOT NULL CHECK (tasa > 0),
  periodo_tasa INTEGER NOT NULL,          -- días del período de la tasa (30 = mensual, 360 = anual)
  capitalizacion INTEGER,                 -- días de capitalización (solo tasa nominal)
  tipo_tasa_mora TEXT NOT NULL CHECK (tipo_tasa_mora IN ('NOMINAL','EFECTIVA')),
  tasa_mora REAL NOT NULL CHECK (tasa_mora >= 0),
  periodo_mora INTEGER NOT NULL,
  cap_mora INTEGER,
  limite_credito REAL NOT NULL CHECK (limite_credito > 0),
  max_meses INTEGER NOT NULL CHECK (max_meses BETWEEN 1 AND 60),
  dia_corte INTEGER NOT NULL CHECK (dia_corte BETWEEN 1 AND 28),
  dia_pago INTEGER NOT NULL CHECK (dia_pago BETWEEN 1 AND 28),
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (negocio_id, dni)
);
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('SUPERADMIN','ADMIN_NEGOCIO','CLIENTE')),
  negocio_id INTEGER REFERENCES negocios(id),
  cliente_id INTEGER REFERENCES clientes(id)
);
CREATE TABLE IF NOT EXISTS compras (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  producto_id INTEGER NOT NULL REFERENCES productos(id),
  cantidad REAL NOT NULL CHECK (cantidad > 0),
  precio_unitario REAL NOT NULL,
  monto REAL NOT NULL,                    -- deuda = precio de lista x cantidad (sin intereses)
  fecha_compra TEXT NOT NULL,             -- 'YYYY-MM-DD HH:MM'
  fecha_pago TEXT NOT NULL,               -- fecha del primer pago programado
  modalidad TEXT NOT NULL CHECK (modalidad IN ('FIN_MES','MESES')),
  num_meses INTEGER,
  estado TEXT NOT NULL CHECK (estado IN ('PENDIENTE','CONFIRMADA','RECHAZADA','ANULADA')),
  origen TEXT NOT NULL CHECK (origen IN ('TIENDA','CLIENTE')),
  nota TEXT,
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS cuotas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  compra_id INTEGER NOT NULL REFERENCES compras(id) ON DELETE CASCADE,
  numero INTEGER NOT NULL,
  fecha_vencimiento TEXT NOT NULL,
  dias INTEGER NOT NULL,
  saldo_inicial REAL NOT NULL,
  interes REAL NOT NULL,
  amortizacion REAL NOT NULL,
  importe REAL NOT NULL,
  saldo_final REAL NOT NULL,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','PAGADA')),
  UNIQUE (compra_id, numero)
);
CREATE TABLE IF NOT EXISTS pagos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cuota_id INTEGER NOT NULL REFERENCES cuotas(id),
  fecha_pago TEXT NOT NULL,
  dias_mora INTEGER NOT NULL DEFAULT 0,
  importe_cuota REAL NOT NULL,
  interes_mora REAL NOT NULL DEFAULT 0,
  total_pagado REAL NOT NULL,
  registrado_por INTEGER REFERENCES usuarios(id),
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
`);
// Migración: columnas del plan de pagos en compras (bases creadas antes del plan)
{
  const cols = db.prepare('PRAGMA table_info(compras)').all().map(c => c.name);
  for (const c of ['ted', 'cuota_fija', 'tcea']) if (!cols.includes(c)) db.exec(`ALTER TABLE compras ADD COLUMN ${c} REAL`);
}

if (!db.prepare("SELECT 1 FROM usuarios WHERE rol='SUPERADMIN'").get()) {
  const u = process.env.ADMIN_USER || 'admin', p = process.env.ADMIN_PASS || 'Admin123!';
  db.prepare("INSERT INTO usuarios (usuario, password_hash, rol) VALUES (?,?, 'SUPERADMIN')").run(u, bcrypt.hashSync(p, 10));
  console.log(`Superadministrador creado -> usuario: ${u}  contraseña: ${p}`);
}

/* ---------- Validación ---------- */
const bad = m => { const e = new Error(m); e.status = 400; throw e; };
const PER = [1, 7, 15, 30, 60, 90, 180, 360];
const txt = (v, n, req = true, max = 120) => {
  v = (v ?? '').toString().trim();
  if (req && !v) bad(`${n} es obligatorio`);
  if (v.length > max) bad(`${n} es demasiado largo`);
  return v || null;
};
const num = (v, n, min, max, int) => {
  const x = Number(v);
  if (v === '' || v == null || !isFinite(x) || x < min || x > max || (int && !Number.isInteger(x))) bad(`${n} inválido (debe estar entre ${min} y ${max})`);
  return x;
};
const opt = (v, n, list) => { if (!list.includes(v)) bad(`${n} inválido`); return v; };
const mail = v => { v = txt(v, 'Correo', false); if (v && !/^\S+@\S+\.\S+$/.test(v)) bad('Correo inválido'); return v; };
const img = v => {
  if (!v) return null;
  if (!/^(data:image\/(png|jpe?g|webp);base64,|https?:\/\/)/.test(v) || v.length > 700000) bad('Imagen inválida o mayor a 500 KB');
  return v;
};
const usr = (v, n = 'Usuario') => {
  v = txt(v, n, true, 40);
  if (!/^[\w.@-]{3,40}$/.test(v)) bad(`${n}: usa 3 a 40 letras, números, punto, guion o @`);
  return v;
};
const pass = (v, req) => {
  if (!v && !req) return null;
  if (!v || String(v).length < 6) bad('La contraseña debe tener al menos 6 caracteres');
  return String(v);
};

const V = {
  negocios: b => ({
    nombre: txt(b.nombre, 'Nombre'), giro: txt(b.giro, 'Giro'), ruc: txt(b.ruc, 'RUC', false, 20),
    direccion: txt(b.direccion, 'Dirección', false, 200), telefono: txt(b.telefono, 'Teléfono', false, 30), email: mail(b.email)
  }),
  productos: b => {
    const contado = num(b.precio_contado, 'Precio contado', 0, 1e7), lista = num(b.precio_lista, 'Precio de lista', 0, 1e7);
    if (lista < contado) bad('El precio de lista (crédito) no puede ser menor al precio contado');
    const fin = b.pago_fin_mes ? 1 : 0, mes = b.pago_en_meses ? 1 : 0;
    if (!fin && !mes) bad('Elige al menos una modalidad de pago: a fin de mes o en meses');
    return {
      nombre: txt(b.nombre, 'Nombre'), proveedor: txt(b.proveedor, 'Proveedor', false), marca: txt(b.marca, 'Marca', false),
      descripcion: txt(b.descripcion, 'Descripción', false, 500), unidad_medida: txt(b.unidad_medida, 'Unidad de medida', true, 30),
      imagen: img(b.imagen), precio_contado: contado, precio_lista: lista, pago_fin_mes: fin, pago_en_meses: mes,
      max_meses: mes ? num(b.max_meses, 'Máximo de meses', 2, 60, true) : null
    };
  },
  clientes: b => {
    const nom = b.tipo_tasa === 'NOMINAL', nomM = b.tipo_tasa_mora === 'NOMINAL';
    const dni = txt(b.dni, 'DNI / documento', true, 15);
    if (!/^[0-9A-Za-z]{8,15}$/.test(dni)) bad('Documento inválido (8 a 15 caracteres alfanuméricos)');
    return {
      nombres: txt(b.nombres, 'Nombres'), apellidos: txt(b.apellidos, 'Apellidos'), dni,
      direccion: txt(b.direccion, 'Dirección', false, 200), telefono: txt(b.telefono, 'Teléfono', false, 30), email: mail(b.email),
      moneda: opt(b.moneda, 'Moneda', ['PEN', 'USD']),
      tipo_tasa: opt(b.tipo_tasa, 'Tipo de tasa', ['NOMINAL', 'EFECTIVA']),
      tasa: num(b.tasa, 'Tasa de interés', 0.0001, 1000),
      periodo_tasa: opt(Number(b.periodo_tasa), 'Período de la tasa', PER),
      capitalizacion: nom ? opt(Number(b.capitalizacion), 'Capitalización', PER) : null,
      tipo_tasa_mora: opt(b.tipo_tasa_mora, 'Tipo de tasa moratoria', ['NOMINAL', 'EFECTIVA']),
      tasa_mora: num(b.tasa_mora, 'Tasa moratoria', 0, 1000),
      periodo_mora: opt(Number(b.periodo_mora), 'Período de la tasa moratoria', PER),
      cap_mora: nomM ? opt(Number(b.cap_mora), 'Capitalización de mora', PER) : null,
      limite_credito: num(b.limite_credito, 'Límite de crédito', 0.01, 1e8),
      max_meses: num(b.max_meses, 'Máximo de meses', 1, 60, true),
      dia_corte: num(b.dia_corte, 'Día de corte', 1, 28, true),
      dia_pago: num(b.dia_pago, 'Día de pago', 1, 28, true)
    };
  }
};

const insert = (t, d) => {
  const k = Object.keys(d);
  return db.prepare(`INSERT INTO ${t} (${k.join(',')}) VALUES (${k.map(x => '@' + x).join(',')})`).run(d).lastInsertRowid;
};
const update = (t, id, d, nid) => {
  const k = Object.keys(d), p = { ...d, id };
  if (nid) p.nid = nid;
  return db.prepare(`UPDATE ${t} SET ${k.map(x => `${x}=@${x}`).join(',')} WHERE id=@id${nid ? ' AND negocio_id=@nid' : ''}`).run(p).changes;
};
const hash = p => bcrypt.hashSync(p, 10);

/* ---------- Autenticación ---------- */
const SEL = `SELECT u.*, n.activo AS n_act, c.activo AS c_act FROM usuarios u
  LEFT JOIN negocios n ON n.id = u.negocio_id LEFT JOIN clientes c ON c.id = u.cliente_id`;
const byName = db.prepare(`${SEL} WHERE u.usuario = ?`), byId = db.prepare(`${SEL} WHERE u.id = ?`);
const vigente = u => u.n_act !== 0 && u.c_act !== 0;
const DUMMY = bcrypt.hashSync('x', 10);
const fails = new Map();

const auth = (...roles) => (q, s, n) => {
  let t;
  try { t = jwt.verify((q.headers.authorization || '').replace('Bearer ', ''), SECRET); }
  catch { return s.status(401).json({ error: 'Sesión inválida o expirada' }); }
  const u = byId.get(t.id);
  if (!u || !vigente(u)) return s.status(401).json({ error: 'Cuenta desactivada' });
  if (roles.length && !roles.includes(u.rol)) return s.status(403).json({ error: 'No tienes permiso para esta acción' });
  q.user = u; n();
};
const h = fn => (q, s, n) => { try { fn(q, s); } catch (e) { n(e); } };

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/login', h((q, s) => {
  const ip = q.ip, f = fails.get(ip);
  if (f && f.n >= 5 && Date.now() - f.t < 600000) return s.status(429).json({ error: 'Demasiados intentos. Espera 10 minutos.' });
  const { usuario, password } = q.body || {};
  const u = byName.get(String(usuario || '').trim());
  const ok = bcrypt.compareSync(String(password || ''), u ? u.password_hash : DUMMY) && u;
  if (!ok) { fails.set(ip, { n: (f && Date.now() - f.t < 600000 ? f.n : 0) + 1, t: Date.now() }); return s.status(401).json({ error: 'Usuario o contraseña incorrectos' }); }
  if (!vigente(u)) return s.status(403).json({ error: 'Tu cuenta o tu tienda está dada de baja. Contacta al administrador.' });
  fails.delete(ip);
  s.json({ token: jwt.sign({ id: u.id }, SECRET, { expiresIn: '8h' }), rol: u.rol });
}));

app.get('/api/me', auth(), h((q, s) => {
  const { id, usuario, rol, negocio_id, cliente_id } = q.user;
  const n = negocio_id ? db.prepare('SELECT nombre, giro FROM negocios WHERE id=?').get(negocio_id) : null;
  s.json({ id, usuario, rol, negocio_id, cliente_id, negocio: n });
}));

/* ---------- 1) Tiendas (SUPERADMIN) ---------- */
const SA = auth('SUPERADMIN');
app.get('/api/negocios', SA, h((q, s) => s.json(db.prepare(
  `SELECT n.*, u.usuario AS admin_usuario FROM negocios n
   LEFT JOIN usuarios u ON u.negocio_id = n.id AND u.rol = 'ADMIN_NEGOCIO' ORDER BY n.id DESC`).all())));
app.post('/api/negocios', SA, h((q, s) => {
  const d = V.negocios(q.body), u = usr(q.body.admin_usuario, 'Usuario del administrador'), p = pass(q.body.password, true);
  const id = tx(() => {
    const id = insert('negocios', d);
    insert('usuarios', { usuario: u, password_hash: hash(p), rol: 'ADMIN_NEGOCIO', negocio_id: id });
    return id;
  })();
  s.status(201).json({ id });
}));
app.put('/api/negocios/:id', SA, h((q, s) => {
  const d = V.negocios(q.body), p = pass(q.body.password, false);
  if (!update('negocios', q.params.id, d)) return s.status(404).json({ error: 'Tienda no encontrada' });
  if (p) db.prepare("UPDATE usuarios SET password_hash=? WHERE negocio_id=? AND rol='ADMIN_NEGOCIO'").run(hash(p), q.params.id);
  s.json({ ok: true });
}));
app.patch('/api/negocios/:id/estado', SA, h((q, s) => {
  if (!db.prepare('UPDATE negocios SET activo = 1 - activo WHERE id=?').run(q.params.id).changes) return s.status(404).json({ error: 'Tienda no encontrada' });
  s.json({ ok: true });
}));

/* ---------- 2) Productos y 3) Clientes (ADMIN_NEGOCIO) ---------- */
const AN = auth('ADMIN_NEGOCIO');
function scoped(t) {
  const base = `/api/${t}`;
  const sel = t === 'clientes'
    ? `SELECT c.*, u.usuario, (SELECT COALESCE(SUM(u.amortizacion),0) FROM cuotas u JOIN compras k ON k.id = u.compra_id WHERE k.cliente_id = c.id AND k.estado = 'CONFIRMADA' AND u.estado = 'PENDIENTE') AS deuda FROM clientes c LEFT JOIN usuarios u ON u.cliente_id = c.id WHERE c.negocio_id=? ORDER BY c.id DESC`
    : 'SELECT * FROM productos WHERE negocio_id=? ORDER BY id DESC';
  app.get(base, AN, h((q, s) => s.json(db.prepare(sel).all(q.user.negocio_id))));
  app.post(base, AN, h((q, s) => {
    const nid = q.user.negocio_id, d = { ...V[t](q.body), negocio_id: nid };
    let u, p;
    if (t === 'clientes') { u = usr(q.body.usuario || d.dni, 'Usuario'); p = pass(q.body.password, true); }
    const id = tx(() => {
      const id = insert(t, d);
      if (t === 'clientes') insert('usuarios', { usuario: u, password_hash: hash(p), rol: 'CLIENTE', negocio_id: nid, cliente_id: id });
      return id;
    })();
    s.status(201).json({ id });
  }));
  app.put(`${base}/:id`, AN, h((q, s) => {
    const nid = q.user.negocio_id, d = V[t](q.body), p = t === 'clientes' ? pass(q.body.password, false) : null;
    if (!update(t, q.params.id, d, nid)) return s.status(404).json({ error: 'Registro no encontrado' });
    if (p) db.prepare('UPDATE usuarios SET password_hash=? WHERE cliente_id=?').run(hash(p), q.params.id);
    s.json({ ok: true });
  }));
  app.patch(`${base}/:id/estado`, AN, h((q, s) => {
    if (!db.prepare(`UPDATE ${t} SET activo = 1 - activo WHERE id=? AND negocio_id=?`).run(q.params.id, q.user.negocio_id).changes)
      return s.status(404).json({ error: 'Registro no encontrado' });
    s.json({ ok: true });
  }));
}
scoped('productos');
scoped('clientes');

/* ---------- Crédito comprometido y plan de pagos ---------- */
// Comprometido = capital pendiente de las cuotas (compras confirmadas) + monto de las compras por aprobar
function usadoCliente(id) {
  const cap = db.prepare(`SELECT COALESCE(SUM(u.amortizacion),0) t FROM cuotas u JOIN compras k ON k.id = u.compra_id
    WHERE k.cliente_id=? AND k.estado='CONFIRMADA' AND u.estado='PENDIENTE'`).get(id).t;
  const pend = db.prepare("SELECT COALESCE(SUM(monto),0) t FROM compras WHERE cliente_id=? AND estado='PENDIENTE'").get(id).t;
  return Math.round((cap + pend) * 100) / 100;
}
// Genera y guarda el cronograma de una compra confirmada (con las tasas vigentes del cliente en ese momento)
function generarCuotas(compraId, rehacer = false) {
  const k = db.prepare('SELECT * FROM compras WHERE id=?').get(compraId);
  if (db.prepare('SELECT 1 FROM cuotas WHERE compra_id=?').get(compraId)) {
    if (!rehacer) return;
    db.prepare('DELETE FROM cuotas WHERE compra_id=?').run(compraId);
  }
  const c = db.prepare('SELECT * FROM clientes WHERE id=?').get(k.cliente_id);
  const plan = generarPlan({ monto: k.monto, fechaCompra: k.fecha_compra, modalidad: k.modalidad, numMeses: k.num_meses, cliente: c });
  db.prepare('UPDATE compras SET ted=?, cuota_fija=?, tcea=?, fecha_pago=? WHERE id=?')
    .run(plan.ted, plan.cuota, plan.tcea, plan.cuotas[0].fecha_vencimiento, k.id);
  const ins = db.prepare(`INSERT INTO cuotas (compra_id, numero, fecha_vencimiento, dias, saldo_inicial, interes, amortizacion, importe, saldo_final)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  for (const u of plan.cuotas) ins.run(k.id, u.numero, u.fecha_vencimiento, u.dias, u.saldo_inicial, u.interes, u.amortizacion, u.importe, u.saldo_final);
}

/* ---------- Vista del cliente ---------- */
app.get('/api/mi-perfil', auth('CLIENTE'), h((q, s) => {
  const c = db.prepare('SELECT * FROM clientes WHERE id=?').get(q.user.cliente_id);
  const n = db.prepare('SELECT nombre, giro, telefono, direccion FROM negocios WHERE id=?').get(q.user.negocio_id);
  const usado = usadoCliente(c.id);
  s.json({ cliente: c, negocio: n, usado });
}));

/* ---------- Compras a crédito ---------- */
function nuevaCompra(b, negocio_id, cliente_id, origen, estado) {
  const c = db.prepare('SELECT * FROM clientes WHERE id=? AND negocio_id=?').get(cliente_id, negocio_id);
  if (!c) bad('Selecciona un cliente');
  if (!c.activo) bad('El cliente está dado de baja');
  const p = db.prepare('SELECT * FROM productos WHERE id=? AND negocio_id=?').get(Number(b.producto_id), negocio_id);
  if (!p || !p.activo) bad('Selecciona un producto o servicio disponible');
  const cantidad = num(b.cantidad, 'Cantidad', 0.001, 100000);
  const modalidad = opt(b.modalidad, 'Modalidad de pago', ['FIN_MES', 'MESES']);
  let meses = null;
  if (modalidad === 'FIN_MES') { if (!p.pago_fin_mes) bad('Este producto no se vende con pago a fin de mes'); }
  else {
    if (!p.pago_en_meses) bad('Este producto no se vende en cuotas mensuales');
    const tope = plazoMaximo(p, c);
    if (tope < 2) bad('El cliente no tiene plazo para pagar en cuotas mensuales');
    meses = num(b.num_meses, `Número de meses (máximo ${tope})`, 2, tope, true);
  }
  const fecha = String(b.fecha_compra || '').replace('T', ' ').slice(0, 16) || fechaHoraActual();
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(fecha) || isNaN(new Date(fecha.replace(' ', 'T')))) bad('Fecha de compra inválida');
  if (fecha > fechaHoraActual()) bad('La fecha de compra no puede ser futura');
  const monto = calcularMonto(p.precio_lista, cantidad);
  const usado = usadoCliente(c.id);
  if (excedeLimite(c.limite_credito, usado, monto)) bad(`La compra excede el límite de crédito. Disponible: ${creditoDisponible(c.limite_credito, usado).toFixed(2)}`);
  const d = {
    negocio_id, cliente_id: c.id, producto_id: p.id, cantidad, precio_unitario: p.precio_lista, monto,
    fecha_compra: fecha, fecha_pago: calcularFechaPago(fecha, c.dia_corte, c.dia_pago, !!meses), modalidad, num_meses: meses,
    estado, origen, nota: txt(b.nota, 'Nota', false, 200)
  };
  return tx(() => { const id = insert('compras', d); if (estado === 'CONFIRMADA') generarCuotas(id); return id; })();
}
const LISTA_COMPRAS = `SELECT k.*, c.nombres || ' ' || c.apellidos AS cliente, p.nombre AS producto, p.unidad_medida
  FROM compras k JOIN clientes c ON c.id = k.cliente_id JOIN productos p ON p.id = k.producto_id`;
const CL = auth('CLIENTE');
const cambiar = (q, s, permitido, where, args) => {
  const k = db.prepare(`SELECT * FROM compras WHERE id=? AND ${where}`).get(q.params.id, ...args);
  if (!k) return s.status(404).json({ error: 'Compra no encontrada' });
  if (!(permitido[k.estado] || []).includes(q.body.estado)) bad('Ese cambio de estado no está permitido');
  if (q.body.estado === 'ANULADA' && k.estado === 'CONFIRMADA' &&
      db.prepare('SELECT 1 FROM pagos p JOIN cuotas u ON u.id = p.cuota_id WHERE u.compra_id=?').get(k.id))
    bad('No se puede anular una compra que ya tiene cuotas pagadas');
  tx(() => {
    db.prepare('UPDATE compras SET estado=? WHERE id=?').run(q.body.estado, k.id);
    if (q.body.estado === 'CONFIRMADA') generarCuotas(k.id);
  })();
  s.json({ ok: true });
};

// Tienda
app.get('/api/compras', AN, h((q, s) => s.json(db.prepare(`${LISTA_COMPRAS} WHERE k.negocio_id=? ORDER BY k.fecha_compra DESC, k.id DESC`).all(q.user.negocio_id))));
app.post('/api/compras', AN, h((q, s) => s.status(201).json({ id: nuevaCompra(q.body, q.user.negocio_id, Number(q.body.cliente_id), 'TIENDA', 'CONFIRMADA') })));
app.patch('/api/compras/:id/estado', AN, h((q, s) =>
  cambiar(q, s, { PENDIENTE: ['CONFIRMADA', 'RECHAZADA'], CONFIRMADA: ['ANULADA'] }, 'negocio_id=?', [q.user.negocio_id])));
// Cliente
app.get('/api/mis-productos', CL, h((q, s) => s.json(db.prepare(
  'SELECT id, nombre, marca, unidad_medida, precio_lista, pago_fin_mes, pago_en_meses, max_meses FROM productos WHERE negocio_id=? AND activo=1 ORDER BY nombre').all(q.user.negocio_id))));
app.get('/api/mis-compras', CL, h((q, s) => s.json(db.prepare(`${LISTA_COMPRAS} WHERE k.cliente_id=? ORDER BY k.fecha_compra DESC, k.id DESC`).all(q.user.cliente_id))));
app.post('/api/mis-compras', CL, h((q, s) => s.status(201).json({ id: nuevaCompra(q.body, q.user.negocio_id, q.user.cliente_id, 'CLIENTE', 'PENDIENTE') })));
app.patch('/api/mis-compras/:id/estado', CL, h((q, s) =>
  cambiar(q, s, { PENDIENTE: ['ANULADA'] }, 'cliente_id=?', [q.user.cliente_id])));

/* ---------- Plan de pagos, pagos y reporte de deuda (ADMIN_NEGOCIO) ---------- */
// Compras confirmadas anteriores al plan de pagos: se les genera su cronograma al iniciar
db.prepare("SELECT id FROM compras WHERE estado='CONFIRMADA' AND id NOT IN (SELECT compra_id FROM cuotas)").all()
  .forEach(r => tx(() => generarCuotas(r.id))());
// Versión 2 del modelo (mes comercial de 30 días): se recalculan los planes que aún no tienen pagos
if (db.prepare('PRAGMA user_version').get().user_version < 2) {
  db.prepare(`SELECT id FROM compras WHERE estado='CONFIRMADA' AND id NOT IN
    (SELECT u.compra_id FROM cuotas u JOIN pagos p ON p.cuota_id = u.id)`).all()
    .forEach(r => tx(() => generarCuotas(r.id, true))());
  db.exec('PRAGMA user_version = 2');
}

const MONEDA = { PEN: 'S/', USD: 'US$' };
function cargarPlan(id, negocio_id) {
  const k = db.prepare(`${LISTA_COMPRAS} WHERE k.id=? AND k.negocio_id=?`).get(id, negocio_id);
  if (!k) { const e = new Error('Compra no encontrada'); e.status = 404; throw e; }
  if (k.estado !== 'CONFIRMADA') bad('Solo las compras confirmadas tienen plan de pagos');
  const c = db.prepare('SELECT * FROM clientes WHERE id=?').get(k.cliente_id);
  const n = db.prepare('SELECT nombre FROM negocios WHERE id=?').get(negocio_id);
  const cuotas = db.prepare(`SELECT u.*, p.fecha_pago, p.interes_mora, p.total_pagado FROM cuotas u
    LEFT JOIN pagos p ON p.cuota_id = u.id WHERE u.compra_id=? ORDER BY u.numero`).all(k.id);
  const tot = f => Math.round(cuotas.reduce((a, x) => a + x[f], 0) * 100) / 100;
  return {
    compra: k, cliente: c, negocio: n.nombre, cuotas, moneda: MONEDA[c.moneda],
    tem: (Math.pow(1 + k.ted, 30) - 1) * 100,
    gracia: k.modalidad === 'MESES' ? diasEntre(k.fecha_compra.slice(0, 10), calcularFechaPago(k.fecha_compra, c.dia_corte, c.dia_pago, false)) : 0,
    capitalizada: cuotas.length ? cuotas[0].saldo_inicial : k.monto,
    totales: { interes: tot('interes'), amortizacion: tot('amortizacion'), importe: tot('importe') }
  };
}
app.get('/api/compras/:id/plan', AN, h((q, s) => s.json(cargarPlan(q.params.id, q.user.negocio_id))));

const f2 = n => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fFecha = d => d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4);
app.get('/api/compras/:id/plan.pdf', AN, h((q, s) => {
  const P = cargarPlan(q.params.id, q.user.negocio_id), m = P.moneda, k = P.compra;
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
  s.setHeader('Content-Type', 'application/pdf');
  s.setHeader('Content-Disposition', `attachment; filename="plan-de-pagos-${k.id}.pdf"`);
  doc.pipe(s);
  const INK = '#1f2a37', GOLD = '#b8860b', GRIS = '#6b7280', W = doc.page.width - 72;
  const cabecera = () => {
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(16).text(`Plan de pagos · Compra #${k.id}`, 36, 36);
    doc.font('Helvetica').fontSize(9).fillColor(GRIS)
      .text(`${P.negocio}  ·  Cliente: ${P.cliente.nombres} ${P.cliente.apellidos} (DNI ${P.cliente.dni})  ·  ${k.producto} × ${k.cantidad}  ·  Compra: ${fFecha(k.fecha_compra)}`, 36, 58);
    doc.moveTo(36, 74).lineTo(36 + W, 74).strokeColor(GOLD).lineWidth(1.5).stroke();
  };
  cabecera();
  const tarjetas = [['Deuda inicial', `${m} ${f2(k.monto)}`], ['Tasa efectiva mensual', `${f2(P.tem)} %`],
    [k.modalidad === 'MESES' ? 'Cuota fija' : 'Cuota única', `${m} ${f2(k.cuota_fija)}`], ['TCEA', `${f2(k.tcea)} %`]];
  const cw = (W - 30) / 4;
  tarjetas.forEach(([t, v], i) => {
    const x = 36 + i * (cw + 10);
    doc.roundedRect(x, 86, cw, 46, 4).fillAndStroke('#faf6ea', '#e5d9b0');
    doc.fillColor(GRIS).font('Helvetica').fontSize(8).text(t.toUpperCase(), x + 10, 94);
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(14).text(v, x + 10, 108);
  });
  if (P.gracia) doc.fillColor(GRIS).font('Helvetica').fontSize(9)
    .text(`Período de gracia: ${P.gracia} días · deuda capitalizada: ${m} ${f2(P.capitalizada)} · cuotas cada 30 días (método francés vencido)`, 36, 138);
  const cols = [['N.º', 30, 'center'], ['Vence', 70, 'center'], ['Días', 40, 'right'], ['Saldo inicial', 100, 'right'], ['Interés', 85, 'right'],
    ['Amortización', 100, 'right'], ['Cuota', 90, 'right'], ['Saldo final', 100, 'right'], ['Estado', 70, 'center']];
  const tw = cols.reduce((a, c) => a + c[1], 0), x0 = 36 + (W - tw) / 2;
  let y = 158;
  const fila = (vals, opts = {}) => {
    if (y > doc.page.height - 70) { doc.addPage(); cabecera(); y = 90; encabezado(); }
    if (opts.fondo) doc.rect(x0, y - 3, tw, 17).fill(opts.fondo);
    let x = x0;
    doc.fillColor(opts.color || INK).font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    vals.forEach((v, i) => { doc.text(String(v), x + 4, y, { width: cols[i][1] - 8, align: cols[i][2], lineBreak: false }); x += cols[i][1]; });
    y += 17;
  };
  const encabezado = () => fila(cols.map(c => c[0]), { fondo: INK, color: '#fff', bold: true });
  encabezado();
  P.cuotas.forEach((u, i) => fila([u.numero, fFecha(u.fecha_vencimiento), u.dias, f2(u.saldo_inicial), f2(u.interes), f2(u.amortizacion),
    f2(u.importe), f2(u.saldo_final), u.estado === 'PAGADA' ? 'Pagada' : 'Pendiente'], { fondo: i % 2 ? '#f3f4f6' : null }));
  fila(['', 'Totales', '', '', f2(P.totales.interes), f2(P.totales.amortizacion), f2(P.totales.importe), '', ''], { bold: true, fondo: '#faf6ea' });
  doc.fillColor(GRIS).font('Helvetica').fontSize(8).text(
    `Mes comercial de 30 días; período de gracia capitalizado. TED = (1+i)^(1/p) - 1. Moneda: ${P.cliente.moneda}. Emitido el ${fFecha(fechaHoraActual().slice(0, 10))}.`, 36, doc.page.height - 50, { width: W, lineBreak: false });
  doc.end();
}));

app.post('/api/cuotas/:id/pago', AN, h((q, s) => {
  const u = db.prepare(`SELECT u.*, k.cliente_id, k.fecha_compra, k.estado AS estado_compra FROM cuotas u JOIN compras k ON k.id = u.compra_id
    WHERE u.id=? AND k.negocio_id=?`).get(q.params.id, q.user.negocio_id);
  if (!u) return s.status(404).json({ error: 'Cuota no encontrada' });
  if (u.estado_compra !== 'CONFIRMADA') bad('La compra no está confirmada');
  if (u.estado === 'PAGADA') bad('La cuota ya está pagada');
  if (db.prepare("SELECT 1 FROM cuotas WHERE compra_id=? AND numero<? AND estado='PENDIENTE'").get(u.compra_id, u.numero))
    bad('Paga primero las cuotas anteriores');
  const fecha = String(q.body.fecha_pago || fechaHoraActual()).slice(0, 10), hoy = fechaHoraActual().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || isNaN(new Date(fecha))) bad('Fecha de pago inválida');
  if (fecha > hoy) bad('La fecha de pago no puede ser futura');
  if (fecha < u.fecha_compra.slice(0, 10)) bad('La fecha de pago no puede ser anterior a la compra');
  const c = db.prepare('SELECT * FROM clientes WHERE id=?').get(u.cliente_id);
  const { dias, mora } = calcularMora(u.importe, u.fecha_vencimiento, fecha, c);
  tx(() => {
    db.prepare('INSERT INTO pagos (cuota_id, fecha_pago, dias_mora, importe_cuota, interes_mora, total_pagado, registrado_por) VALUES (?,?,?,?,?,?,?)')
      .run(u.id, fecha, dias, u.importe, mora, Math.round((u.importe + mora) * 100) / 100, q.user.id);
    db.prepare("UPDATE cuotas SET estado='PAGADA' WHERE id=?").run(u.id);
  })();
  s.status(201).json({ dias_mora: dias, interes_mora: mora, total_pagado: Math.round((u.importe + mora) * 100) / 100 });
}));

app.get('/api/reporte-deuda', AN, h((q, s) => {
  const c = db.prepare('SELECT * FROM clientes WHERE id=? AND negocio_id=?').get(Number(q.query.cliente_id), q.user.negocio_id);
  if (!c) bad('Selecciona un cliente');
  const hoy = fechaHoraActual().slice(0, 10), T = String(q.query.fecha || hoy).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(T) || isNaN(new Date(T))) bad('Fecha inválida');
  // cuotas aún no pagadas a la fecha T (de compras ya realizadas a esa fecha)
  const filas = db.prepare(`SELECT u.*, k.id AS compra_id, k.producto_id, pr.nombre AS producto,
      (SELECT COUNT(*) FROM cuotas z WHERE z.compra_id = k.id) AS total_cuotas
    FROM cuotas u JOIN compras k ON k.id = u.compra_id JOIN productos pr ON pr.id = k.producto_id
    LEFT JOIN pagos p ON p.cuota_id = u.id
    WHERE k.cliente_id=? AND k.estado='CONFIRMADA' AND substr(k.fecha_compra,1,10) <= ?
      AND (p.id IS NULL OR p.fecha_pago > ?)
    ORDER BY u.fecha_vencimiento, u.compra_id, u.numero`).all(c.id, T, T);
  const r = resumirDeuda(filas, T, c);
  s.json({ cliente: { id: c.id, nombres: c.nombres, apellidos: c.apellidos, dni: c.dni, limite_credito: c.limite_credito, moneda: c.moneda },
    moneda: MONEDA[c.moneda], fecha: T, ...r });
}));

app.use('/api', (q, s) => s.status(404).json({ error: 'Ruta no encontrada' }));
app.use((e, q, s, n) => {
  if (/constraint/i.test(e.message || '')) return s.status(409).json({ error: 'Ya existe un registro con ese usuario, documento o RUC' });
  if (e.status) return s.status(e.status).json({ error: e.message });
  console.error(e); s.status(500).json({ error: 'Error interno del servidor' });
});

app.listen(PORT, () => console.log(`Libreta de créditos en http://localhost:${PORT}`));

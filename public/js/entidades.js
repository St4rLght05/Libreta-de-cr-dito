/* Definición de cada pantalla: columnas de la tabla y campos del formulario. */

/* ---- Catálogos ---------------------------------------------------------- */
const PER = [
  [1, 'Diaria'], [7, 'Semanal'], [15, 'Quincenal'], [30, 'Mensual'],
  [60, 'Bimestral'], [90, 'Trimestral'], [180, 'Semestral'], [360, 'Anual']
];
const TASA = [['EFECTIVA', 'Efectiva'], ['NOMINAL', 'Nominal']];

const perName = dias => (PER.find(p => p[0] == dias) || [0, dias + ' días'])[1].toLowerCase();

/* ---- Ayudantes ---------------------------------------------------------- */
/** Define un campo de formulario. */
const F = (k, l, t = 'text', opciones = {}) => ({ k, l, t, ...opciones });

/** Botón de acción sobre una compra (cambia su estado). */
const btn = (id, estado, texto, clase) =>
  `<button class="btn sm ${clase}" data-x="${estado}" data-id="${id}">${texto}</button>`;

/* ---- Compras a crédito: piezas compartidas por tienda y cliente --------- */
const aux = { productos: [], clientes: [], perfil: null }; // productos disponibles para el formulario abierto

const ESTADO = {
  CONFIRMADA: ['Confirmada', ''],
  PENDIENTE:  ['Pendiente de confirmar', 'p'],
  RECHAZADA:  ['Rechazada', 'b'],
  ANULADA:    ['Anulada', 'b']
};

const etiquetaProducto = p => `${p.nombre} — ${money(p.precio_lista)} / ${p.unidad_medida}`;
const opcionesProducto = productos => [['', 'Selecciona un producto…'], ...productos.map(p => [p.id, etiquetaProducto(p)])];
const asignarOpciones = (entidad, campo, opciones) => { entidad.fields.find(f => f.k === campo).opts = opciones; };
const etiquetaEstado = r => `<span class="tag ${ESTADO[r.estado][1]}">${ESTADO[r.estado][0]}</span>`;

/** Vista previa mientras se llena el formulario: deuda a financiar, cuota estimada y TCEA (usa Calculos). */
const vistaPreviaCompra = valores => {
  const producto = aux.productos.find(x => x.id == valores.producto_id);
  if (!producto || !(valores.cantidad > 0)) return '';
  const cliente = aux.perfil || aux.clientes.find(c => c.id == valores.cliente_id);
  const monto = Calculos.calcularMonto(producto.precio_lista, valores.cantidad);
  if (!cliente) return `Deuda a financiar: ${money(monto)}`;
  const enCuotas = valores.modalidad === 'MESES';
  if (enCuotas && !(valores.num_meses >= 2)) return `Deuda a financiar: ${money(monto, cliente.moneda)}`;
  try {
    const plan = Calculos.generarPlan({
      monto, fechaCompra: String(valores.fecha_compra || ahoraLocal()).replace('T', ' '),
      modalidad: valores.modalidad, numMeses: valores.num_meses, cliente
    });
    return `Deuda a financiar: ${money(monto, cliente.moneda)} · ${enCuotas ? 'Cuota estimada' : 'Pago único'}: ${money(plan.cuota, cliente.moneda)}`
      + `${enCuotas ? ` × ${valores.num_meses}` : ''} · TCEA: ${plan.tcea.toFixed(2)} %`;
  } catch { return `Deuda a financiar: ${money(monto, cliente.moneda)}`; }
};

const camposCompra = conCliente => [
  ...(conCliente ? [F('cliente_id', 'Cliente', 'select', { req: 1, opts: [], full: 1 })] : []),
  F('producto_id', 'Producto o servicio', 'select', { req: 1, opts: [], full: 1 }),
  F('cantidad', 'Cantidad', 'number', { req: 1, step: 'any', min: 0.001 }),
  F('fecha_compra', 'Fecha y hora de la compra', 'datetime-local', { req: 1 }),
  F('modalidad', 'Modalidad de pago', 'select', {
    opts: [['FIN_MES', 'Un solo pago a fin de mes'], ['MESES', 'En cuotas mensuales']]
  }),
  F('num_meses', 'Número de meses', 'number', { when: v => v.modalidad === 'MESES', min: 2, max: 60 }),
  F('nota', 'Nota (opcional)', 'text', { full: 1 }),
  F('pv', '', 'info')
];

const columnasCompra = conCliente => [
  ['Fecha', r => fd(r.fecha_compra)],
  ...(conCliente ? [['Cliente', r => esc(r.cliente)]] : []),
  ['Producto', r => `${esc(r.producto)}<br><small>${r.cantidad} ${esc(r.unidad_medida)}</small>`],
  ['Deuda a pagar', r => `<b>${money(r.monto)}</b>`],
  ['Primer pago', r => `${fd(r.fecha_pago)}<br><small>${r.modalidad === 'MESES' ? r.num_meses + ' cuotas' : 'fin de mes'}</small>`],
  ...(conCliente ? [['Registró', r => r.origen === 'TIENDA' ? 'Tienda' : 'Cliente']] : [])
];

const baseCompra = conCliente => ({
  s: 'compra',
  nueva: 'Registrar compra',
  fields: camposCompra(conCliente),
  cols: columnasCompra(conCliente),
  tag: etiquetaEstado,
  preview: vistaPreviaCompra,
  off: r => r.estado === 'RECHAZADA' || r.estado === 'ANULADA',
  get def() { return { modalidad: 'FIN_MES', cantidad: 1, fecha_compra: ahoraLocal() }; }
});

/* ---- Entidades ---------------------------------------------------------- */
const ENT = {

  /* Tiendas (superadministrador) */
  negocios: {
    t: 'Tiendas',
    s: 'tienda',
    nueva: 'Nueva tienda',
    cols: [
      ['Tienda',        r => `<b>${esc(r.nombre)}</b>`],
      ['Giro',          r => esc(r.giro)],
      ['RUC',           r => esc(r.ruc || '—')],
      ['Teléfono',      r => esc(r.telefono || '—')],
      ['Administrador', r => esc(r.admin_usuario)]
    ],
    fields: [
      F('nombre', 'Nombre de la tienda', 'text', { req: 1 }),
      F('giro', 'Giro (bodega, panadería, peluquería…)', 'text', { req: 1 }),
      F('ruc', 'RUC'),
      F('telefono', 'Teléfono'),
      F('email', 'Correo', 'email'),
      F('direccion', 'Dirección'),
      { sec: 'Acceso del administrador del negocio' },
      F('admin_usuario', 'Usuario', 'text', { alta: 1, req: 1 }),
      F('password', 'Contraseña', 'password')
    ]
  },

  /* Productos y servicios (administrador de la tienda) */
  productos: {
    t: 'Productos y servicios',
    s: 'producto',
    nueva: 'Nuevo producto o servicio',
    def: { pago_fin_mes: 1 },
    cols: [
      ['', r => r.imagen ? `<img class="thumb" src="${esc(r.imagen)}" alt="">` : '<div class="thumb"></div>'],
      ['Producto', r => `<b>${esc(r.nombre)}</b><br><small>${esc([r.marca, r.proveedor].filter(Boolean).join(' · '))}</small>`],
      ['Unidad',  r => esc(r.unidad_medida)],
      ['Contado', r => money(r.precio_contado)],
      ['Crédito', r => money(r.precio_lista)],
      ['Pago',    r => [r.pago_fin_mes ? 'Fin de mes' : '', r.pago_en_meses ? `Hasta ${r.max_meses} meses` : ''].filter(Boolean).join(' y ')]
    ],
    fields: [
      F('nombre', 'Nombre', 'text', { req: 1 }),
      F('unidad_medida', 'Unidad de medida (kg, unidad, servicio…)', 'text', { req: 1 }),
      F('marca', 'Marca'),
      F('proveedor', 'Proveedor'),
      F('descripcion', 'Descripción', 'textarea', { full: 1 }),
      F('imagen', 'Imagen (máx. 500 KB)', 'image', { full: 1 }),
      F('precio_contado', 'Precio contado', 'number', { req: 1, step: '0.01' }),
      F('precio_lista', 'Precio de lista (crédito)', 'number', { req: 1, step: '0.01' }),
      F('pago_fin_mes', 'Se puede pagar en un solo pago a fin de mes', 'checkbox', { full: 1 }),
      F('pago_en_meses', 'Se puede pagar en cuotas mensuales', 'checkbox', { full: 1 }),
      F('max_meses', 'Máximo de meses', 'number', { when: v => v.pago_en_meses, min: 2, max: 60 })
    ]
  },

  /* Clientes (administrador de la tienda) */
  clientes: {
    t: 'Clientes',
    s: 'cliente',
    nueva: 'Nuevo cliente',
    def: {
      moneda: 'PEN',
      tipo_tasa: 'EFECTIVA', periodo_tasa: 30, capitalizacion: 30,
      tipo_tasa_mora: 'EFECTIVA', periodo_mora: 30, cap_mora: 30
    },
    cols: [
      ['Cliente',      r => `<b>${esc(r.nombres)} ${esc(r.apellidos)}</b><br><small>${esc(r.dni)}</small>`],
      ['Tasa',         r => `${r.tasa}% ${r.tipo_tasa.toLowerCase()} ${perName(r.periodo_tasa)}`],
      ['Límite',       r => money(r.limite_credito, r.moneda)],
      ['Capital pend.', r => money(r.deuda || 0, r.moneda)],
      ['Plazo máx.',   r => r.max_meses + ' m'],
      ['Corte / pago', r => `día ${r.dia_corte} / día ${r.dia_pago}`],
      ['Usuario',      r => esc(r.usuario || '')]
    ],
    fields: [
      { sec: 'Datos generales' },
      F('nombres', 'Nombres', 'text', { req: 1 }),
      F('apellidos', 'Apellidos', 'text', { req: 1 }),
      F('dni', 'DNI / documento', 'text', { req: 1 }),
      F('telefono', 'Teléfono'),
      F('email', 'Correo', 'email'),
      F('direccion', 'Dirección'),

      { sec: 'Condiciones del crédito' },
      F('moneda', 'Moneda', 'select', { opts: [['PEN', 'Soles (PEN)'], ['USD', 'Dólares (USD)']] }),
      F('limite_credito', 'Límite máximo de crédito', 'number', { req: 1, step: '0.01' }),
      F('max_meses', 'Máximo de meses', 'number', { req: 1, min: 1, max: 60 }),
      F('dia_corte', 'Día de corte (1-28)', 'number', { req: 1, min: 1, max: 28 }),
      F('dia_pago', 'Día de pago (1-28)', 'number', { req: 1, min: 1, max: 28 }),

      { sec: 'Tasa de interés compensatorio' },
      F('tipo_tasa', 'Tipo de tasa', 'select', { opts: TASA }),
      F('tasa', 'Tasa (%)', 'number', { req: 1, step: '0.0001' }),
      F('periodo_tasa', 'Período de la tasa', 'select', { opts: PER }),
      F('capitalizacion', 'Capitalización', 'select', { opts: PER, when: v => v.tipo_tasa === 'NOMINAL' }),

      { sec: 'Tasa de interés moratorio' },
      F('tipo_tasa_mora', 'Tipo de tasa', 'select', { opts: TASA }),
      F('tasa_mora', 'Tasa moratoria (%)', 'number', { req: 1, step: '0.0001' }),
      F('periodo_mora', 'Período de la tasa', 'select', { opts: PER }),
      F('cap_mora', 'Capitalización', 'select', { opts: PER, when: v => v.tipo_tasa_mora === 'NOMINAL' }),

      { sec: 'Acceso del cliente' },
      F('usuario', 'Usuario (si lo dejas vacío se usa el documento)', 'text', { alta: 1 }),
      F('password', 'Contraseña', 'password')
    ]
  },

  /* Compras a crédito: vista de la tienda */
  compras: {
    ...baseCompra(true),
    t: 'Compras a crédito',
    api: '/compras',
    nota: 'La deuda base es el precio de lista × cantidad; al confirmar la compra se genera su plan de pagos con los intereses del cliente. '
        + 'Las compras que registran los clientes quedan pendientes hasta que las confirmes.',
    prep: async () => {
      const [clientes, productos] = await Promise.all([api('/clientes'), api('/productos')]);
      aux.productos = productos.filter(p => p.activo);
      aux.perfil = null;
      aux.clientes = clientes.filter(c => c.activo);
      asignarOpciones(ENT.compras, 'cliente_id', [
        ['', 'Selecciona un cliente…'],
        ...clientes.filter(c => c.activo).map(c => [c.id, `${c.nombres} ${c.apellidos} · ${c.dni}`])
      ]);
      asignarOpciones(ENT.compras, 'producto_id', opcionesProducto(aux.productos));
    },
    acts: r => r.estado === 'PENDIENTE'
      ? btn(r.id, 'CONFIRMADA', 'Aprobar', 'grn') + btn(r.id, 'RECHAZADA', 'Rechazar', 'red')
      : r.estado === 'CONFIRMADA'
        ? `<button class="btn sec sm" data-plan="${r.id}">Ver plan</button>` + btn(r.id, 'ANULADA', 'Anular', 'sec') : ''
  },

  /* Compras a crédito: vista del cliente */
  miscompras: {
    ...baseCompra(false),
    t: 'Mis compras a crédito',
    api: '/mis-compras',
    nota: 'Lo que registres queda pendiente hasta que la tienda lo confirme. Al confirmarse, la tienda genera tu plan de pagos con intereses.',
    prep: async () => {
      aux.productos = await api('/mis-productos');
      aux.perfil = (await api('/mi-perfil')).cliente;
      asignarOpciones(ENT.miscompras, 'producto_id', opcionesProducto(aux.productos));
    },
    acts: r => r.estado === 'PENDIENTE' ? btn(r.id, 'ANULADA', 'Cancelar', 'sec') : ''
  }
};

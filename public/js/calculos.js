/**
 * ALGORITMOS DEL PROCESO MATEMÁTICO / FINANCIERO
 * ------------------------------------------------------------------
 * Un único archivo compartido:
 *   - el navegador lo usa para la vista previa de la deuda,
 *   - el servidor lo usa para validar y guardar (server.js).
 * Así el cálculo que ve el usuario es exactamente el que se registra.
 *
 * Incluye: tasa efectiva diaria, plan de pagos con fechas reales, TCEA,
 * mora y reporte de deuda.
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica(); // Node
  else raiz.Calculos = fabrica();                                              // Navegador
})(this, function () {

  const EPSILON = 1e-9;

  const pad2 = n => String(n).padStart(2, '0');

  /** Redondea a `decimales` cifras (por defecto, céntimos). */
  function redondear(valor, decimales = 2) {
    const f = 10 ** decimales;
    return Math.round(valor * f) / f;
  }

  /** Fecha y hora local con el formato 'AAAA-MM-DD HH:MM'. */
  function fechaHoraActual(fecha = new Date()) {
    return `${fecha.getFullYear()}-${pad2(fecha.getMonth() + 1)}-${pad2(fecha.getDate())} `
         + `${pad2(fecha.getHours())}:${pad2(fecha.getMinutes())}`;
  }

  /** Deuda de una compra = precio de lista (crédito) × cantidad, sin intereses. */
  function calcularMonto(precioLista, cantidad) {
    return redondear(precioLista * cantidad);
  }

  /** Crédito que aún puede usar el cliente. */
  function creditoDisponible(limite, usado) {
    return redondear(Math.max(0, limite - usado));
  }

  /** ¿Una compra nueva haría superar el límite de crédito? */
  function excedeLimite(limite, usado, monto) {
    return usado + monto > limite + EPSILON;
  }

  /** Plazo máximo en meses: el menor entre el del producto y el del cliente. */
  function plazoMaximo(producto, cliente) {
    return Math.min(producto.max_meses, cliente.max_meses);
  }

  /**
   * Fecha del primer pago de una compra.
   *  - Compra hasta el día de corte  -> se paga en la fecha de pago de ese ciclo.
   *  - Compra después del corte      -> pasa al ciclo siguiente.
   *  - Si el día de pago es <= al de corte, el pago cae en el mes posterior al corte.
   *  - En cuotas, la primera vence un mes después: el tramo hasta la fecha de pago
   *    es período de gracia (la deuda se capitaliza antes de calcular la cuota).
   *
   * @param {string}  fechaCompra 'AAAA-MM-DD' o 'AAAA-MM-DD HH:MM'
   * @param {number}  diaCorte    1..28
   * @param {number}  diaPago     1..28
   * @param {boolean} enCuotas    true si se paga en meses
   * @returns {string} 'AAAA-MM-DD'
   */
  function calcularFechaPago(fechaCompra, diaCorte, diaPago, enCuotas) {
    let [anio, mes, dia] = fechaCompra.slice(0, 10).split('-').map(Number);

    if (dia > diaCorte) mes++;     // compra posterior al corte
    if (diaPago <= diaCorte) mes++; // el pago cae después del corte
    if (enCuotas) mes++;            // período de gracia antes de la primera cuota

    while (mes > 12) { mes -= 12; anio++; }
    return `${anio}-${pad2(mes)}-${pad2(diaPago)}`;
  }

  /* ======================================================================
     PLAN DE PAGOS, TCEA, MORA Y REPORTE DE DEUDA
     Convenciones: año comercial de 360 días y mes comercial de 30 días entre cuotas,
     montos con 2 decimales. Fechas en formato 'AAAA-MM-DD'.
     ====================================================================== */
  const MS_DIA = 86400000;
  const aUTC = f => { const [a, m, d] = f.slice(0, 10).split('-').map(Number); return Date.UTC(a, m - 1, d); };

  /** Días calendario entre dos fechas (f2 - f1). */
  function diasEntre(f1, f2) {
    return Math.round((aUTC(f2) - aUTC(f1)) / MS_DIA);
  }

  /** Suma k meses a una fecha manteniendo el día (los días de pago son 1..28). */
  function sumarMeses(fecha, k) {
    let [anio, mes, dia] = fecha.slice(0, 10).split('-').map(Number);
    mes += k;
    while (mes > 12) { mes -= 12; anio++; }
    return `${anio}-${pad2(mes)}-${pad2(dia)}`;
  }

  /**
   * Tasa efectiva diaria (TED) a partir de la tasa pactada.
   *  EFECTIVA: TED = (1 + i)^(1/p) - 1
   *  NOMINAL : TEc = i * c / p ;  TED = (1 + TEc)^(1/c) - 1
   * @param {string} tipo      'EFECTIVA' | 'NOMINAL'
   * @param {number} tasaPct   tasa en porcentaje (3 = 3 %)
   * @param {number} periodo   días del período de la tasa
   * @param {number} cap       días de capitalización (solo nominal)
   */
  function tasaEfectivaDiaria(tipo, tasaPct, periodo, cap) {
    const i = tasaPct / 100;
    if (tipo === 'NOMINAL') {
      const tec = i * cap / periodo;
      return Math.pow(1 + tec, 1 / cap) - 1;
    }
    return Math.pow(1 + i, 1 / periodo) - 1;
  }

  /** TED de la tasa compensatoria de un cliente. */
  const tedCliente = c => tasaEfectivaDiaria(c.tipo_tasa, c.tasa, c.periodo_tasa, c.capitalizacion);
  /** TED de la tasa moratoria de un cliente. */
  const tedMoraCliente = c => tasaEfectivaDiaria(c.tipo_tasa_mora, c.tasa_mora, c.periodo_mora, c.cap_mora);

  /** TIR diaria del flujo (bisección) y TCEA = (1 + r)^360 - 1, en porcentaje. */
  function calcularTCEA(monto, flujos) {   // flujos: [{t: días desde la compra, importe}]
    const f = r => flujos.reduce((s, x) => s + x.importe * Math.pow(1 + r, -x.t), 0) - monto;
    let lo = 0, hi = 1;
    for (let k = 0; k < 200; k++) {
      const mid = (lo + hi) / 2;
      if (f(mid) > 0) lo = mid; else hi = mid;
    }
    const r = (lo + hi) / 2;
    return { r, tcea: (Math.pow(1 + r, 360) - 1) * 100 };
  }

  /**
   * Plan de pagos de una compra (mes comercial de 30 días).
   *  FIN_MES: un solo pago; intereses por los días reales entre la compra y la fecha de pago.
   *  MESES  : período de gracia (días reales desde la compra hasta la primera fecha de pago, G);
   *           la deuda se capitaliza con la TED durante la gracia y luego se aplica el método
   *           francés vencido con cuotas cada 30 días: i = (1+TED)^30 - 1.
   *           Las fechas de vencimiento se muestran como G + k meses (mismo día de pago).
   * @param {object} d {monto, fechaCompra, modalidad:'FIN_MES'|'MESES', numMeses, cliente}
   * @returns {{ted, tem, cuota, tcea, gracia, capitalizada, totalIntereses, totalPagar, cuotas:Array}}
   */
  function generarPlan({ monto, fechaCompra, modalidad, numMeses, cliente }) {
    const enCuotas = modalidad === 'MESES';
    const n = enCuotas ? Number(numMeses) : 1;
    const F0 = fechaCompra.slice(0, 10);
    const ted = tedCliente(cliente);
    const tem = Math.pow(1 + ted, 30) - 1;                       // tasa efectiva del mes comercial
    const G = calcularFechaPago(fechaCompra, cliente.dia_corte, cliente.dia_pago, false);
    const gracia = enCuotas ? diasEntre(F0, G) : 0;               // días reales de gracia
    const P1 = enCuotas ? redondear(monto * Math.pow(1 + ted, gracia)) : monto; // deuda capitalizada
    const fechas = Array.from({ length: n }, (_, k) => sumarMeses(G, enCuotas ? k + 1 : 0));

    let C, cuotas = [], saldo = P1;
    if (!enCuotas) {
      const dias = diasEntre(F0, G);
      const interes = redondear(monto * (Math.pow(1 + ted, dias) - 1));
      C = redondear(monto + interes);
      cuotas.push({ numero: 1, fecha_vencimiento: G, dias, saldo_inicial: redondear(monto), interes,
                    amortizacion: redondear(monto), importe: C, saldo_final: 0 });
    } else {
      C = redondear(P1 * tem / (1 - Math.pow(1 + tem, -n)));      // cuota constante (método francés)
      for (let k = 1; k <= n; k++) {
        const interes = redondear(saldo * tem);
        const importe = k === n ? redondear(saldo + interes) : C;  // la última cuota cierra el saldo
        const amort = redondear(importe - interes);
        const saldoFinal = redondear(saldo - amort);
        cuotas.push({ numero: k, fecha_vencimiento: fechas[k - 1], dias: 30, saldo_inicial: redondear(saldo),
                      interes, amortizacion: amort, importe, saldo_final: saldoFinal });
        saldo = saldoFinal;
      }
    }

    const flujos = cuotas.map(c => ({ t: enCuotas ? gracia + 30 * c.numero : c.dias, importe: c.importe }));
    const { tcea } = calcularTCEA(monto, flujos);
    return {
      ted, tem, cuota: C, tcea: redondear(tcea), gracia, capitalizada: P1,
      totalIntereses: redondear(cuotas.reduce((s, c) => s + c.interes, 0) + (P1 - monto)),
      totalPagar: redondear(cuotas.reduce((s, c) => s + c.importe, 0)),
      cuotas
    };
  }

  /** Mora de una cuota pagada (o consultada) en la fecha D: importe * ((1 + TEDm)^dias - 1). */
  function calcularMora(importe, fechaVencimiento, fechaD, cliente) {
    const dias = diasEntre(fechaVencimiento, fechaD);
    if (dias <= 0) return { dias: 0, mora: 0 };
    return { dias, mora: redondear(importe * (Math.pow(1 + tedMoraCliente(cliente), dias) - 1)) };
  }

  /**
   * Reporte de deuda de un cliente a la fecha T.
   * @param {Array} cuotas  cuotas NO pagadas de compras confirmadas {importe, amortizacion, fecha_vencimiento, ...}
   */
  function resumirDeuda(cuotas, fechaT, cliente) {
    let capital = 0, exigible = 0, moraTotal = 0, vencidas = 0;
    const filas = cuotas.map(c => {
      capital += c.amortizacion;
      const vencida = c.fecha_vencimiento < fechaT;
      const m = vencida ? calcularMora(c.importe, c.fecha_vencimiento, fechaT, cliente) : { dias: 0, mora: 0 };
      if (vencida) { exigible += c.importe + m.mora; moraTotal += m.mora; vencidas++; }
      return { ...c, estado: vencida ? 'VENCIDA' : 'POR_VENCER', dias_atraso: m.dias, mora: m.mora,
               total: redondear(c.importe + m.mora) };
    });
    capital = redondear(capital);
    return {
      capital_pendiente: capital,
      disponible: redondear(cliente.limite_credito - capital),
      total_exigible: redondear(exigible),
      mora_total: redondear(moraTotal),
      cuotas_vencidas: vencidas,
      filas
    };
  }

  return {
    redondear,
    fechaHoraActual,
    calcularMonto,
    creditoDisponible,
    excedeLimite,
    plazoMaximo,
    calcularFechaPago,
    diasEntre,
    sumarMeses,
    tasaEfectivaDiaria,
    tedCliente,
    tedMoraCliente,
    calcularTCEA,
    generarPlan,
    calcularMora,
    resumirDeuda
  };
});

/* Utilidades de formato: texto seguro, dinero y fechas. */

/** Escapa texto para insertarlo en HTML sin riesgo de inyección. */
const esc = texto => String(texto ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[c]));

/** Monto con símbolo de moneda: S/ 12.50 o US$ 12.50 */
const money = (valor, moneda) =>
  (moneda === 'USD' ? 'US$ ' : 'S/ ') + Number(valor).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 'AAAA-MM-DD[ HH:MM]' -> 'DD/MM/AAAA[ HH:MM]' */
const fd = texto => {
  if (!texto) return '';
  const fecha = `${texto.slice(8, 10)}/${texto.slice(5, 7)}/${texto.slice(0, 4)}`;
  return texto.length > 10 ? `${fecha} ${texto.slice(11, 16)}` : fecha;
};

/** Valor para <input type="datetime-local"> con la hora local actual. */
const ahoraLocal = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

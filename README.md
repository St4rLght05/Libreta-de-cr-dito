# Libreta de créditos (SI642)

Alcance: login por roles, alta/baja de tiendas, productos/servicios y clientes, compras a crédito, plan de pagos (con PDF), reporte de deuda y ayuda «?» en cada campo.

## Ejecutar
```bash
npm install
npm start          # http://localhost:3000
```
Superadministrador inicial: `admin` / `Admin123!` (cámbialo con las variables `ADMIN_USER`, `ADMIN_PASS` antes del primer arranque; define también `JWT_SECRET`).

## Flujo
1. `admin` crea una **tienda** (con usuario y contraseña de su administrador).
2. El administrador de la tienda registra **productos/servicios** y **clientes** (con tasa, moneda, límite, plazo, corte y pago; se crea el usuario del cliente).
3. El cliente inicia sesión y consulta sus condiciones de crédito.

Requiere Node 22.13 o superior (usa el SQLite integrado `node:sqlite`, sin compilar nada).

Base de datos: SQLite (`creditos.db`, se crea sola). Tablas: `negocios`, `productos`, `clientes`, `usuarios`, `compras`, `cuotas`, `pagos`.
La "baja" es lógica (`activo = 0`): conserva el historial y bloquea el acceso; se puede "dar de alta" de nuevo.

## Compras a crédito
La tienda registra compras (quedan confirmadas) y el cliente también (quedan pendientes hasta que la tienda las apruebe). Se valida límite de crédito, modalidad permitida por el producto, plazo máximo y fecha no futura. La deuda base es precio de lista × cantidad. Al quedar confirmada una compra se genera su **plan de pagos** (TED, cuotas con fechas reales, TCEA) y se guarda en `cuotas`. El crédito comprometido es el capital pendiente de esas cuotas.

## Plan de pagos, pagos y reporte de deuda (administrador de la tienda)
- **Plan de pagos**: elige una compra confirmada, ve el cronograma y expórtalo a PDF (`/api/compras/:id/plan.pdf`). Desde ahí se **registra el pago** de cada cuota (en orden); si se paga tarde se calcula la mora y se guarda en `pagos`.
- **Reporte de deuda**: por cliente y fecha de consulta; muestra capital pendiente, disponible, cuotas vencidas con mora y total exigible.
- **Ayuda «?»**: botón dorado junto a cada campo (hover, teclado o toque); los textos están en `public/js/ayuda.js`.

## Estructura
```
server.js                API, base de datos SQLite y autenticación
public/
  index.html             estructura de la página
  css/styles.css         estilos
  js/calculos.js         ALGORITMOS matemáticos (los usan navegador y servidor)
  js/formato.js          formato de dinero, fechas y texto
  js/ayuda.js            textos y comportamiento de los botones «?»
  js/api.js              comunicación con el servidor y sesión
  js/entidades.js        tablas y formularios de cada pantalla
  js/vistas.js           listados, formulario modal y ficha del cliente
  js/planes.js           plan de pagos, reporte de deuda y registro de pagos
  js/app.js              login, navegación y arranque
```

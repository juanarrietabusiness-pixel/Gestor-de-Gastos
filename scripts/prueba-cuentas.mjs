/**
 * Crear cuentas nuevas (por ejemplo, la de ahorro), que sumen al patrimonio
 * y que las vean los dos.
 *
 *   node scripts/prueba-cuentas.mjs http://127.0.0.1:8805   (base limpia)
 */

import { Cliente, comprobar, derivar, igual, terminar } from './cliente-prueba.mjs';

const juan = new Cliente('Juan');
const esposa = new Cliente('Esposa');
await juan.instalar('juan@prueba.com', 'clave-de-juan', 'Juan');
await juan.post('/api/invite', {
  email: 'esposa@prueba.com', password: await derivar('clave-de-ella', 'esposa@prueba.com'), displayName: 'Yuli',
});
await esposa.entrar('esposa@prueba.com', 'clave-de-ella');

const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const mes = hoy.slice(0, 7);
const nueva = (d) => ({ color: '#0ea5e9', icono: 'piggy-bank', diezmoBase: null, diezmoBp: 1200, generosidadBp: 0, ...d });

console.log('1. Juan crea la cuenta de ahorro con lo que hay hoy');
const antes = await juan.get('/api/base');
const { id: A } = await juan.post('/api/libros', nueva({ nombre: 'Ahorro', tipo: 'ahorro' }));
await juan.post('/api/ajustes', { saldos: { [A]: 350000 } });
let base = await juan.get('/api/base');
const ahorro = base.libros.find((l) => l.id === A);
igual([ahorro?.nombre, ahorro?.tipo], ['Ahorro', 'ahorro'], 'queda como cuenta de ahorro');
igual(base.libros.length, antes.libros.length + 1, 'hay una cuenta más');
const cats = base.categorias.filter((c) => c.libroId === A).map((c) => `${c.nombre}:${c.tipo}`).sort();
igual(cats, ['Depósitos:ingreso', 'Intereses:ingreso', 'Retiros:gasto'], 'nace con Depósitos, Intereses y Retiros');

console.log('2. Suma al patrimonio');
let inicio = await juan.get(`/api/inicio?periodo=${mes}`);
const fila = inicio.filas.find((f) => f.libroId === A);
igual(fila?.capital, 350000, 'la cuenta muestra $3,500 hoy');
comprobar(fila?.capitalEstimado === true, 'y dice que es estimado (sale del ajuste)');
const patrimonio = inicio.filas.reduce((s, f) => s + (f.capital ?? 0), 0);
const sinAhorro = inicio.filas.filter((f) => f.libroId !== A).reduce((s, f) => s + (f.capital ?? 0), 0);
igual(patrimonio - sinAhorro, 350000, 'el patrimonio sube $3,500');

console.log('3. Un depósito se registra como en cualquier cuenta');
const deposito = base.categorias.find((c) => c.libroId === A && c.nombre === 'Depósitos');
await juan.post('/api/movimientos', { libroId: A, tipo: 'ingreso', monto: 20000, fecha: hoy, categoriaId: deposito.id, nota: 'Ahorro de la quincena' });
inicio = await juan.get(`/api/inicio?periodo=${mes}`);
igual(inicio.filas.find((f) => f.libroId === A)?.capital, 370000, 'después del depósito hay $3,700');

console.log('4. Lo que no se puede');
await juan.post('/api/libros', nueva({ nombre: 'ahorro ', tipo: 'ahorro' }), { esperar: 409 });
comprobar(true, 'no deja otra cuenta con el mismo nombre (sin importar mayúsculas)');
await juan.post('/api/libros', nueva({ nombre: 'Óptica', tipo: 'negocio' }));
await juan.post('/api/libros', nueva({ nombre: 'optica', tipo: 'negocio' }), { esperar: 409 });
comprobar(true, 'ni con o sin tilde');
await juan.post('/api/libros', nueva({ nombre: 'Inversiones', tipo: 'acciones' }), { esperar: 400 });
comprobar(true, 'un tipo que no existe se rechaza');
await esposa.post('/api/libros', nueva({ nombre: 'Mi ahorro', tipo: 'ahorro' }), { esperar: 403 });
comprobar(true, 'Yuli no puede crear cuentas');

console.log('5. Las cuentas nuevas las ven los dos');
const deElla = await esposa.get('/api/base');
comprobar(deElla.libros.some((l) => l.id === A), 'Yuli ve la cuenta de ahorro');
const deEllaInicio = await esposa.get(`/api/inicio?periodo=${mes}`);
igual(deEllaInicio.filas.find((f) => f.libroId === A)?.capital, 370000, 'y ve los mismos $3,700');
await esposa.post('/api/movimientos', { libroId: A, tipo: 'ingreso', monto: 5000, fecha: hoy, categoriaId: deposito.id, nota: 'Lo que ahorró Yuli' });
inicio = await juan.get(`/api/inicio?periodo=${mes}`);
igual(inicio.filas.find((f) => f.libroId === A)?.capital, 375000, 'puede registrar un depósito y Juan lo ve');

console.log('6. Queda en la bitácora');
const { entradas } = await juan.get('/api/bitacora');
comprobar(entradas.some((e) => /Ahorro/.test(e.detalle ?? '')), 'la bitácora dice que se creó');

terminar();

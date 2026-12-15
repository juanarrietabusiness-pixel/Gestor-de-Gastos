/**
 * Prueba de la fase 5: renta y Excel.
 *
 * Baja el Excel anual de cada libro y lo abre con openpyxl (la librería que
 * lee .xlsx en Python) y con LibreOffice, que lo convierte a CSV: si alguno no
 * lo puede abrir, la prueba falla.
 *
 *   node scripts/prueba-fase5.mjs http://127.0.0.1:8805 [carpeta-de-salida]   (base limpia)
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Cliente, URL_BASE, comprobar, derivar, igual, terminar } from './cliente-prueba.mjs';

const SALIDA = process.argv[3] ?? mkdtempSync(join(tmpdir(), 'renta-'));
mkdirSync(SALIDA, { recursive: true });

const juan = new Cliente('Juan');
const esposa = new Cliente('Esposa');
await juan.instalar('juan@prueba.com', 'clave-de-juan', 'Juan');
await juan.post('/api/invite', {
  email: 'esposa@prueba.com', password: await derivar('clave-de-ella', 'esposa@prueba.com'), displayName: 'Yuli',
});
await esposa.entrar('esposa@prueba.com', 'clave-de-ella');
const base = await juan.get('/api/base');
const hh = base.hogar.id;
const J = `${hh}:juancito`;
const B = `${hh}:babycaleb`;
const H = `${hh}:hogar`;
const cat = (libro, nombre) => base.categorias.find((c) => c.libroId === libro && c.nombre === nombre);

console.log('1. Un año con datos: el Excel histórico más diciembre completo');
for (const p of (await juan.get('/api/pagos?periodo=2026-12')).pagos) await juan.post(`/api/pagos/${p.id}/listo`);
// Una compra de mercancía con foto del recibo (una imagen mínima basta para la prueba).
const foto = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');
const subida = await fetch(`${URL_BASE}/api/recibos`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', Cookie: esposa.cookie }, body: foto });
const { id: reciboId } = await subida.json();
await esposa.post('/api/movimientos', {
  libroId: B, tipo: 'gasto', monto: 5000, fecha: '2026-12-10', categoriaId: cat(B, 'Compra de mercancía').id,
  nota: 'Pañales "Dany Baby" & wipes', reciboId, metodo: 'yappy',
});
await esposa.post('/api/movimientos', {
  libroId: B, tipo: 'gasto', monto: 1250, fecha: '2026-12-11', categoriaId: cat(B, 'Compra de mercancía').id, nota: 'Sin foto',
});
const recibo = await fetch(`${URL_BASE}/api/recibos/${reciboId}`, { headers: { Cookie: juan.cookie } });
igual([recibo.status, recibo.headers.get('content-type')], [200, 'image/jpeg'], 'la foto del recibo se guarda y se puede ver');

console.log('\n2. El resumen de renta de Baby Caleb');
const r = await juan.get(`/api/renta?libro=${encodeURIComponent(B)}&anio=2026`);
igual(r.totalIngresos, 61200 * 4, 'ingresos del año: 612 × 4 meses (agosto, octubre, noviembre del Excel + diciembre)');
igual(r.totalDeducibles, 93600 + 5000 + 1250, 'deducibles: honorarios, publicidad y municipio (936) + compras (62.50)');
igual(r.totalNoDeducibles, 70000, 'no deducible: el ahorro de la empresa (700)');
igual(r.gastosSinDetalle, 62200 + 83600 + 94100, 'los gastos de los meses del Excel quedan aparte, sin detalle');
igual(r.deduciblesSinRecibo, 8, 'cuenta los deducibles sin foto del recibo');
igual(r.mesesDelExcel, ['2026-08', '2026-10', '2026-11'], 'indica qué meses vienen del Excel');

console.log('\n3. El Excel de cada libro se abre bien');
const python = `
import sys, json, openpyxl
wb = openpyxl.load_workbook(sys.argv[1], data_only=True)
salida = {"hojas": wb.sheetnames}
for nombre in wb.sheetnames:
    ws = wb[nombre]
    salida[nombre] = [[c for c in fila] for fila in ws.iter_rows(values_only=True)]
print(json.dumps(salida, ensure_ascii=False, default=str))
`;
const libros = [[J, 'Juancito Ads'], [B, 'Baby Caleb'], [H, 'Hogar']];
const leidos = {};
for (const [id, nombre] of libros) {
  const res = await fetch(`${URL_BASE}/api/renta/excel?libro=${encodeURIComponent(id)}&anio=2026`, { headers: { Cookie: juan.cookie } });
  igual(res.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `${nombre}: tipo de archivo de Excel`);
  comprobar((res.headers.get('content-disposition') ?? '').includes(encodeURIComponent(`Renta 2026 - ${nombre}.xlsx`)), `${nombre}: se baja como "Renta 2026 - ${nombre}.xlsx"`);
  const ruta = join(SALIDA, `Renta 2026 - ${nombre}.xlsx`);
  writeFileSync(ruta, Buffer.from(await res.arrayBuffer()));
  const datos = JSON.parse(execFileSync('python3', ['-I', '-c', python, ruta], { encoding: 'utf8' }));
  leidos[nombre] = datos;
  igual(datos.hojas, ['Resumen', 'Por mes', 'Por categoría', 'Ingresos', 'Gastos deducibles', 'Todos los gastos'], `${nombre}: openpyxl lo abre con sus 6 hojas`);
  execFileSync('soffice', ['--headless', '--convert-to', 'csv', '--outdir', SALIDA, ruta], { stdio: 'pipe', timeout: 120_000 });
  const csv = readFileSync(ruta.replace(/\.xlsx$/, '.csv'), 'utf8');
  comprobar(csv.includes('Total de ingresos'), `${nombre}: LibreOffice también lo abre`);
}

const bc = leidos['Baby Caleb'];
const valor = (hoja, etiqueta) => bc[hoja].find((f) => f[0] === etiqueta)?.[1];
igual(valor('Resumen', 'Total de ingresos'), 2448, 'Resumen: ingresos $2,448');
igual(valor('Resumen', 'Gastos deducibles'), 998.5, 'Resumen: deducibles $998.50');
igual(valor('Resumen', 'Total ingresos menos deducibles'), 1449.5, 'Resumen: ingresos menos deducibles $1,449.50');
igual(valor('Resumen', 'Gastos deducibles sin foto del recibo'), '8 de 9', 'Resumen: 8 de 9 deducibles sin foto');
const dic = bc['Por mes'].find((f) => f[0] === 'diciembre');
igual(dic, ['diciembre', 612, 998.5, 700, null], 'Por mes: diciembre 612 · 998.50 · 700');
const total = bc['Por mes'].find((f) => f[0] === 'Total');
igual(total?.[1], 2448, 'Por mes: la fila Total suma el año');
const ded = bc['Gastos deducibles'];
igual(ded.length - 1, 9, 'Gastos deducibles: una fila por gasto (9)');
const conFoto = ded.find((f) => f[5] === 'Pañales "Dany Baby" & wipes');
igual([conFoto?.[0], conFoto?.[1], conFoto?.[3], conFoto?.[4], conFoto?.[6]], ['2026-12-10', 'Compra de mercancía', 50, 'yappy', 'Sí'],
  'la compra con foto sale con fecha, categoría, monto, método y "Recibo: Sí" (comillas y & intactos)');
igual(leidos['Juancito Ads'].Ingresos.length - 1, 12, 'Juancito Ads: 12 cobros de diciembre en la hoja Ingresos');
const hogarCat = leidos.Hogar['Por categoría'].find((f) => f[0] === 'Alquiler');
igual(hogarCat?.[3], 430, 'Hogar: Alquiler $430 en Por categoría');

console.log('\n4. Permisos');
await esposa.get(`/api/renta?libro=${encodeURIComponent(J)}&anio=2026`, { esperar: 403 });
comprobar(true, 'la pareja no ve la renta de Juancito Ads');
const suya = await fetch(`${URL_BASE}/api/renta/excel?libro=${encodeURIComponent(H)}&anio=2026`, { headers: { Cookie: esposa.cookie } });
igual(suya.status, 200, '…pero sí puede bajar la de Hogar');
const bit = (await juan.get('/api/bitacora')).entradas;
comprobar(bit.some((e) => e.accion === 'renta.exportar' && e.detalle.includes('Baby Caleb')), 'la bitácora registra cada descarga');

console.log(`\nArchivos en ${SALIDA}`);
terminar();

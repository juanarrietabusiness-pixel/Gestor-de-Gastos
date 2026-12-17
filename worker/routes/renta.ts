/**
 * Renta: por cuenta y año, lo que entró y los gastos deducibles con su
 * recibo, y la exportación a Excel para el contador.
 *
 * La app prepara; no presenta nada a la DGI.
 */

import type { Sesion } from '../auth.ts';
import type { Env } from '../env.ts';
import { hoyPanama, nombreMes, rangoAnio } from '../../shared/quincena.ts';
import { crearXlsx, type Celda } from '../../shared/xlsx.ts';
import { anotar, contexto, exigirLibro, type Contexto } from '../acceso.ts';
import type { Fila } from '../filas.ts';
import { ErrorHttp, entero, json, ref } from '../http.ts';

interface FilaMov {
  fecha: string;
  tipo: string;
  monto: number;
  metodo: string | null;
  nota: string | null;
  recibo_id: string | null;
  categoria: string | null;
  grupo: string | null;
  deducible: number | null;
  fuente: string | null;
}

export async function datosRenta(env: Env, ctx: Contexto, libroId: string, anio: number) {
  exigirLibro(ctx, libroId);
  const r = rangoAnio(anio);
  const [libro, movs, cierres] = await env.DB.batch([
    env.DB.prepare('SELECT nombre FROM libro WHERE id = ?1').bind(libroId),
    env.DB.prepare(
      `SELECT m.fecha, m.tipo, m.monto, m.metodo, m.nota, m.recibo_id,
              c.nombre AS categoria, c.grupo, c.deducible, f.nombre AS fuente
         FROM movimiento m
         LEFT JOIN categoria c ON c.id = m.categoria_id
         LEFT JOIN fuente f ON f.id = m.fuente_id
        WHERE m.libro_id = ?1 AND m.fecha >= ?2 AND m.fecha < ?3
        ORDER BY m.fecha, m.creado_en`,
    ).bind(libroId, r.desde, r.hasta),
    env.DB.prepare(
      `SELECT periodo, ingresos, gastos FROM cierre
        WHERE libro_id = ?1 AND origen = 'importado' AND periodo >= ?2 AND periodo <= ?3 ORDER BY periodo`,
    ).bind(libroId, `${anio}-01`, `${anio}-12`),
  ]);

  const nombre = String((libro.results as Fila[])[0]?.nombre ?? '');
  if (!nombre) throw new ErrorHttp(404, 'Esa cuenta no existe');
  const lista = movs.results as unknown as FilaMov[];
  const conMovs = new Set(lista.map((m) => m.fecha.slice(0, 7)));
  // Meses que vienen del Excel (sin detalle por categoría) y no tienen movimientos.
  const delExcel = (cierres.results as Fila[])
    .filter((c) => !conMovs.has(String(c.periodo)))
    .map((c) => ({ periodo: String(c.periodo), ingresos: Number(c.ingresos), gastos: Number(c.gastos) }));

  const ingresos = lista.filter((m) => m.tipo === 'ingreso');
  const gastos = lista.filter((m) => m.tipo === 'gasto');
  const deducibles = gastos.filter((m) => m.deducible === 1);
  const suma = (xs: { monto: number }[]) => xs.reduce((s, m) => s + m.monto, 0);

  const porCategoria = new Map<string, { categoria: string; grupo: string; deducible: boolean; total: number; cantidad: number; conRecibo: number }>();
  for (const m of gastos) {
    const k = m.categoria ?? 'Sin categoría';
    const c = porCategoria.get(k) ?? {
      categoria: k, grupo: m.grupo ?? '', deducible: m.deducible === 1, total: 0, cantidad: 0, conRecibo: 0,
    };
    c.total += m.monto;
    c.cantidad += 1;
    if (m.recibo_id) c.conRecibo += 1;
    porCategoria.set(k, c);
  }

  const meses = Array.from({ length: 12 }, (_, i) => {
    const p = `${anio}-${String(i + 1).padStart(2, '0')}`;
    const delMes = lista.filter((m) => m.fecha.startsWith(p));
    const excel = delExcel.find((e) => e.periodo === p);
    return {
      periodo: p,
      ingresos: excel ? excel.ingresos : suma(delMes.filter((m) => m.tipo === 'ingreso')),
      deducibles: suma(delMes.filter((m) => m.tipo === 'gasto' && m.deducible === 1)),
      otrosGastos: suma(delMes.filter((m) => m.tipo === 'gasto' && m.deducible !== 1)),
      gastosSinDetalle: excel ? excel.gastos : 0,
    };
  });

  return {
    libro: nombre,
    anio,
    totalIngresos: suma(ingresos) + delExcel.reduce((s, e) => s + e.ingresos, 0),
    totalDeducibles: suma(deducibles),
    totalNoDeducibles: suma(gastos) - suma(deducibles),
    gastosSinDetalle: delExcel.reduce((s, e) => s + e.gastos, 0),
    deduciblesSinRecibo: deducibles.filter((m) => !m.recibo_id).length,
    cantidadDeducibles: deducibles.length,
    porCategoria: [...porCategoria.values()].sort((a, b) => b.total - a.total),
    meses,
    mesesDelExcel: delExcel.map((e) => e.periodo),
    movimientos: lista,
  };
}

function parametros(req: Request) {
  const q = new URL(req.url).searchParams;
  return {
    libroId: ref(q.get('libro'), 'libro'),
    anio: entero(Number(q.get('anio') ?? hoyPanama().slice(0, 4)), 'anio', { min: 2000, max: 2100 }),
  };
}

export async function resumen(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const { libroId, anio } = parametros(req);
  const { movimientos: _m, ...datos } = await datosRenta(env, ctx, libroId, anio);
  return json(datos);
}

const usd = (c: number): number => Math.round(c) / 100;

export async function excel(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const { libroId, anio } = parametros(req);
  const d = await datosRenta(env, ctx, libroId, anio);
  const resultado = d.totalIngresos - d.totalDeducibles;

  const filaMov = (m: FilaMov, conRecibo: boolean): Celda[] => [
    m.fecha, m.categoria ?? '', m.fuente ?? '', usd(m.monto), m.metodo ?? '', m.nota ?? '',
    ...(conRecibo ? [m.recibo_id ? 'Sí' : 'No'] : []),
  ];

  const archivo = crearXlsx([
    {
      nombre: 'Resumen',
      anchos: [38, 16],
      dinero: [1],
      filas: [
        [`${d.libro} — ${anio}`, null],
        ['Total de ingresos', usd(d.totalIngresos)],
        ['Gastos deducibles', usd(d.totalDeducibles)],
        ['Gastos no deducibles', usd(d.totalNoDeducibles)],
        ...(d.gastosSinDetalle ? [['Gastos de meses sin detalle (Excel)', usd(d.gastosSinDetalle)] as Celda[]] : []),
        ['Total ingresos menos deducibles', usd(resultado)],
        [null, null],
        ['Gastos deducibles sin foto del recibo', `${d.deduciblesSinRecibo} de ${d.cantidadDeducibles}`],
        ...(d.mesesDelExcel.length
          ? [[`Meses cargados del Excel, sin detalle: ${d.mesesDelExcel.map((p) => nombreMes(p, false)).join(', ')}`, null] as Celda[]]
          : []),
        ['Preparado por la app para el contador. No se presenta a la DGI.', null],
        ['Qué es deducible lo confirma el contador.', null],
      ],
    },
    {
      nombre: 'Por mes',
      anchos: [16, 14, 18, 18, 22],
      dinero: [1, 2, 3, 4],
      filas: [
        ['Mes', 'Ingresos', 'Gastos deducibles', 'Otros gastos', 'Gastos sin detalle'],
        ...d.meses.map((m) => [nombreMes(m.periodo, false), usd(m.ingresos), usd(m.deducibles), usd(m.otrosGastos),
          m.gastosSinDetalle ? usd(m.gastosSinDetalle) : null]),
        ['Total', usd(d.totalIngresos), usd(d.totalDeducibles), usd(d.totalNoDeducibles),
          d.gastosSinDetalle ? usd(d.gastosSinDetalle) : null],
      ],
    },
    {
      nombre: 'Por categoría',
      anchos: [28, 18, 11, 14, 13, 12],
      dinero: [3],
      filas: [
        ['Categoría', 'Grupo', 'Deducible', 'Total', 'Movimientos', 'Con recibo'],
        ...d.porCategoria.map((c) => [c.categoria, c.grupo, c.deducible ? 'Sí' : 'No', usd(c.total), c.cantidad, c.conRecibo]),
      ],
    },
    {
      nombre: 'Ingresos',
      anchos: [12, 22, 26, 13, 14, 34],
      dinero: [3],
      filas: [
        ['Fecha', 'Categoría', 'Cliente o producto', 'Monto', 'Método', 'Nota'],
        ...d.movimientos.filter((m) => m.tipo === 'ingreso').map((m) => filaMov(m, false)),
      ],
    },
    {
      nombre: 'Gastos deducibles',
      anchos: [12, 26, 18, 13, 14, 34, 9],
      dinero: [3],
      filas: [
        ['Fecha', 'Categoría', 'Cliente o producto', 'Monto', 'Método', 'Nota', 'Recibo'],
        ...d.movimientos.filter((m) => m.tipo === 'gasto' && m.deducible === 1).map((m) => filaMov(m, true)),
      ],
    },
    {
      nombre: 'Todos los gastos',
      anchos: [12, 26, 18, 13, 14, 34, 9],
      dinero: [3],
      filas: [
        ['Fecha', 'Categoría', 'Cliente o producto', 'Monto', 'Método', 'Nota', 'Recibo'],
        ...d.movimientos.filter((m) => m.tipo === 'gasto').map((m) => filaMov(m, true)),
      ],
    },
  ]);

  await anotar(env, ctx, 'renta.exportar', `Descargó el Excel de renta ${anio} de ${d.libro}`, libroId).run();

  const nombre = `Renta ${anio} - ${d.libro}.xlsx`;
  return new Response(archivo, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="renta-${anio}.xlsx"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
      'Cache-Control': 'no-store',
    },
  });
}

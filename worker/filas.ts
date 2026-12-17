/** De filas de D1 (snake_case) a los tipos de la app (camelCase). */

import { claseTraspaso } from '../shared/cuentas.ts';
import type {
  AjusteSaldo, Categoria, Cierre, Fuente, Libro, Movimiento, Recurrente, TipoLibro, Traspaso,
} from '../shared/tipos.ts';

export type Fila = Record<string, unknown>;

const s = (v: unknown): string => String(v ?? '');
const sN = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const n = (v: unknown): number => Number(v ?? 0);
const b = (v: unknown): boolean => Number(v ?? 0) === 1;

const tipoLibro = (v: unknown): TipoLibro => (s(v) === 'hogar' || s(v) === 'ahorro' ? (s(v) as TipoLibro) : 'negocio');

export const aLibro = (f: Fila): Libro => ({
  id: s(f.id),
  nombre: s(f.nombre),
  tipo: tipoLibro(f.tipo),
  color: s(f.color),
  icono: s(f.icono),
  diezmoBase: (sN(f.diezmo_base) as Libro['diezmoBase']) ?? null,
  diezmoBp: n(f.diezmo_bp),
  generosidadBp: n(f.generosidad_bp),
  orden: n(f.orden),
  archivado: b(f.archivado),
  deLibroId: s(f.tipo) === 'ahorro' ? sN(f.de_libro_id) : null,
});

export const aCategoria = (f: Fila): Categoria => ({
  id: s(f.id),
  libroId: s(f.libro_id),
  nombre: s(f.nombre),
  tipo: s(f.tipo) === 'ingreso' ? 'ingreso' : 'gasto',
  grupo: s(f.grupo),
  deducible: b(f.deducible),
  icono: s(f.icono),
  orden: n(f.orden),
  archivado: b(f.archivado),
});

export const aFuente = (f: Fila): Fuente => ({
  id: s(f.id),
  libroId: s(f.libro_id),
  nombre: s(f.nombre),
  tipo: s(f.tipo) as Fuente['tipo'],
  orden: n(f.orden),
  archivado: b(f.archivado),
});

export const aMovimiento = (f: Fila): Movimiento => ({
  id: s(f.id),
  libroId: s(f.libro_id),
  tipo: s(f.tipo) === 'ingreso' ? 'ingreso' : 'gasto',
  monto: n(f.monto),
  fecha: s(f.fecha),
  categoriaId: sN(f.categoria_id),
  fuenteId: sN(f.fuente_id),
  metodo: sN(f.metodo) as Movimiento['metodo'],
  nota: sN(f.nota),
  reciboId: sN(f.recibo_id),
  pagoId: sN(f.pago_id),
  creadoPor: sN(f.creado_por),
  creadoEn: n(f.creado_en),
});

export const aRecurrente = (f: Fila): Recurrente => ({
  id: s(f.id),
  libroId: s(f.libro_id),
  tipo: s(f.tipo) === 'ingreso' ? 'ingreso' : 'gasto',
  nombre: s(f.nombre),
  monto: n(f.monto),
  frecuencia: s(f.frecuencia) as Recurrente['frecuencia'],
  dia: n(f.dia),
  mes: f.mes === null || f.mes === undefined ? null : n(f.mes),
  categoriaId: sN(f.categoria_id),
  fuenteId: sN(f.fuente_id),
  desde: s(f.desde),
  hasta: sN(f.hasta),
  activo: b(f.activo),
  formula: sN(f.formula) === 'diezmo' ? 'diezmo' : null,
  nota: sN(f.nota),
  haciaLibroId: sN(f.hacia_libro_id),
});

/**
 * Un traspaso con lo que hace falta de sus dos cuentas para saber qué es
 * (transferencia, retiro…). Las filas de aquí van a `aTraspaso`.
 */
export const SELECT_TRASPASO = `SELECT t.*, d.tipo AS d_tipo, d.de_libro_id AS d_de, h.tipo AS h_tipo, h.de_libro_id AS h_de
  FROM traspaso t
  JOIN libro d ON d.id = t.desde_libro_id
  JOIN libro h ON h.id = t.hacia_libro_id`;

export const aTraspaso = (f: Fila): Traspaso => ({
  id: s(f.id),
  desdeLibroId: s(f.desde_libro_id),
  haciaLibroId: s(f.hacia_libro_id),
  monto: n(f.monto),
  fecha: s(f.fecha),
  nota: sN(f.nota),
  pagoId: sN(f.pago_id),
  creadoPor: sN(f.creado_por),
  creadoEn: n(f.creado_en),
  clase: claseTraspaso(
    { id: s(f.desde_libro_id), tipo: tipoLibro(f.d_tipo), deLibroId: sN(f.d_de) },
    { id: s(f.hacia_libro_id), tipo: tipoLibro(f.h_tipo), deLibroId: sN(f.h_de) },
  ),
});

export const aAjuste = (f: Fila): AjusteSaldo => ({
  id: s(f.id),
  libroId: s(f.libro_id),
  fecha: s(f.fecha),
  saldo: n(f.saldo),
  creadoPor: f.creado_por ? s(f.creado_por) : null,
  creadoEn: n(f.creado_en),
});

export const aCierre = (f: Fila): Cierre => ({
  libroId: s(f.libro_id),
  periodo: s(f.periodo),
  ingresos: n(f.ingresos),
  gastos: n(f.gastos),
  capital: n(f.capital),
  diezmo: n(f.diezmo),
  generosidad: n(f.generosidad),
  origen: s(f.origen) === 'importado' ? 'importado' : 'app',
});

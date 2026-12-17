/**
 * Pagos programados: un pago por pago fijo y mes (dos si va por quincena).
 *
 * No hay que acordarse de crearlos. Cada vez que alguien mira un mes, se
 * crean los que falten (INSERT OR IGNORE sobre la clave recurrente + mes +
 * quincena, así que nunca se duplican). El disparador diario hace lo mismo
 * con el mes en curso, para que Claude por MCP los vea aunque nadie haya
 * abierto la app.
 *
 * Los meses cerrados no se tocan.
 */

import type { Env } from './env.ts';
import type { Pago } from '../shared/tipos.ts';
import { pagosDelPeriodo, porcentaje, type ReglaPago } from '../shared/quincena.ts';
import { mesCerrado } from './acceso.ts';
import { nuevoId } from './http.ts';

type Fila = Record<string, unknown>;

interface FilaRecurrente {
  id: string;
  libro_id: string;
  tipo: string;
  monto: number;
  frecuencia: ReglaPago['frecuencia'];
  dia: number;
  mes: number | null;
  desde: string;
  hasta: string | null;
  activo: number;
  formula: string | null;
}

const regla = (r: FilaRecurrente, monto = r.monto): ReglaPago => ({
  frecuencia: r.frecuencia, monto, dia: r.dia, mes: r.mes, desde: r.desde, hasta: r.hasta, activo: r.activo === 1,
});

/** Lo que entra esperado a cada libro en un mes, según sus cobros fijos. */
function ingresosEsperados(recurrentes: FilaRecurrente[], periodo: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of recurrentes) {
    if (r.tipo !== 'ingreso') continue;
    const total = pagosDelPeriodo(regla(r), periodo).reduce((s, p) => s + p.monto, 0);
    out.set(r.libro_id, (out.get(r.libro_id) ?? 0) + total);
  }
  return out;
}

export async function asegurarPagos(env: Env, householdId: string, periodo: string): Promise<void> {
  if (await mesCerrado(env, householdId, periodo)) return;

  const [recs, existentes, libros] = await env.DB.batch([
    env.DB.prepare(
      `SELECT id, libro_id, tipo, monto, frecuencia, dia, mes, desde, hasta, activo, formula
         FROM recurrente WHERE household_id = ?1 AND activo = 1`,
    ).bind(householdId),
    env.DB.prepare('SELECT recurrente_id, quincena FROM pago WHERE household_id = ?1 AND periodo = ?2')
      .bind(householdId, periodo),
    env.DB.prepare('SELECT id, diezmo_bp FROM libro WHERE household_id = ?1').bind(householdId),
  ]);

  const recurrentes = recs.results as unknown as FilaRecurrente[];
  const ya = new Set((existentes.results as Fila[]).map((f) => `${f.recurrente_id}:${f.quincena}`));
  // Si un pago fijo cambió de "por quincena" a "una vez al mes" (o al revés) a
  // mitad de mes, lo ya pagado se queda y no se crea el pago con la otra forma:
  // si no, ese mes saldría dos veces.
  const conMensual = new Set<string>();
  const conQuincena = new Set<string>();
  for (const f of existentes.results as Fila[]) {
    (Number(f.quincena) === 0 ? conMensual : conQuincena).add(String(f.recurrente_id));
  }
  const diezmoBp = new Map((libros.results as Fila[]).map((f) => [String(f.id), Number(f.diezmo_bp)]));
  const esperados = ingresosEsperados(recurrentes, periodo);

  const nuevos: D1PreparedStatement[] = [];
  for (const r of recurrentes) {
    const monto = r.formula === 'diezmo'
      ? porcentaje(esperados.get(r.libro_id) ?? 0, diezmoBp.get(r.libro_id) ?? 1200)
      : r.monto;
    for (const p of pagosDelPeriodo(regla(r, monto), periodo)) {
      if (ya.has(`${r.id}:${p.quincena}`)) continue;
      if ((p.quincena === 0 ? conQuincena : conMensual).has(r.id)) continue;
      nuevos.push(env.DB.prepare(
        `INSERT OR IGNORE INTO pago (id, household_id, recurrente_id, libro_id, periodo, quincena, fecha, monto, monto_plan,
                                     estado)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, 'pendiente')`,
      ).bind(nuevoId(), householdId, r.id, r.libro_id, periodo, p.quincena, p.fecha, p.monto));
    }
  }

  if (nuevos.length > 0) await env.DB.batch(nuevos);
}

/**
 * Después de cambiar un pago fijo: borra los pagos pendientes de este mes en
 * adelante (de ese pago fijo y de los diezmos del mismo libro, que dependen
 * de lo que entra) para que se vuelvan a crear con los datos nuevos. Los ya
 * pagados no se tocan.
 */
export function sentenciasRehacerPagos(
  env: Env, householdId: string, recurrenteId: string, libroId: string, desdePeriodo: string,
): D1PreparedStatement[] {
  return [
    env.DB.prepare(
      `DELETE FROM pago
        WHERE household_id = ?1 AND estado = 'pendiente' AND periodo >= ?2
          AND periodo NOT IN (SELECT periodo FROM mes_cerrado WHERE household_id = ?1)
          AND (recurrente_id = ?3
               OR recurrente_id IN (SELECT id FROM recurrente WHERE libro_id = ?4 AND formula IS NOT NULL))`,
    ).bind(householdId, desdePeriodo, recurrenteId, libroId),
  ];
}

export const aPago = (f: Fila): Pago => ({
  id: String(f.id),
  recurrenteId: String(f.recurrente_id),
  libroId: String(f.libro_id),
  periodo: String(f.periodo),
  quincena: Number(f.quincena) as 0 | 1 | 2,
  fecha: String(f.fecha),
  monto: Number(f.monto),
  estado: String(f.estado) as Pago['estado'],
  movimientoId: f.movimiento_id ? String(f.movimiento_id) : null,
  traspasoId: f.traspaso_id ? String(f.traspaso_id) : null,
  nombre: String(f.nombre ?? ''),
  tipo: String(f.tipo ?? 'gasto') as Pago['tipo'],
  categoriaId: f.categoria_id ? String(f.categoria_id) : null,
  fuenteId: f.fuente_id ? String(f.fuente_id) : null,
  haciaLibroId: f.hacia_libro_id ? String(f.hacia_libro_id) : null,
});

/** SELECT de pagos con los datos del pago fijo al lado. */
export const SELECT_PAGOS = `
  SELECT p.*, r.nombre, r.tipo, r.categoria_id, r.fuente_id, r.hacia_libro_id
    FROM pago p JOIN recurrente r ON r.id = p.recurrente_id`;

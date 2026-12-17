/**
 * Quién puede qué.
 *
 * - El dueño (Juan) ve y hace todo.
 * - Un miembro ve solo los libros que el dueño le habilita, registra en ellos,
 *   y solo cambia o borra lo que cargó él. No cierra ni reabre meses.
 *
 * Todo pasa por acá para que la regla viva en un solo lugar.
 */

import type { Sesion } from './auth.ts';
import type { Env } from './env.ts';
import { ErrorHttp, difundir } from './http.ts';

export interface Contexto extends Sesion {
  /** Ids de los libros que esta persona ve. */
  libros: string[];
}

export async function contexto(env: Env, sesion: Sesion): Promise<Contexto> {
  const consulta = sesion.rol === 'dueno'
    ? env.DB.prepare('SELECT id FROM libro WHERE household_id = ?1 ORDER BY orden').bind(sesion.householdId)
    : env.DB.prepare(
      `SELECT l.id FROM permiso p JOIN libro l ON l.id = p.libro_id
        WHERE p.member_id = ?1 AND l.household_id = ?2 ORDER BY l.orden`,
    ).bind(sesion.memberId, sesion.householdId);
  const { results } = await consulta.all<{ id: string }>();
  return { ...sesion, libros: results.map((r) => r.id) };
}

export function exigirLibro(ctx: Contexto, libroId: string): void {
  if (!ctx.libros.includes(libroId)) throw new ErrorHttp(403, 'No tienes acceso a esa cuenta');
}

export function exigirDueno(ctx: Contexto, que = 'Eso'): void {
  if (ctx.rol !== 'dueno') throw new ErrorHttp(403, `${que} solo lo puede hacer el dueño`);
}

/** Un miembro solo cambia o borra lo que cargó él. */
export function exigirAutor(ctx: Contexto, creadoPor: string | null): void {
  if (ctx.rol !== 'dueno' && creadoPor !== ctx.memberId) {
    throw new ErrorHttp(403, 'Solo puedes cambiar o borrar lo que cargaste tú');
  }
}

/** Placeholders `?n, ?n+1, ...` para un IN con los libros visibles. */
export function enLibros(ctx: Contexto, desde: number): { sql: string; valores: string[] } {
  if (ctx.libros.length === 0) return { sql: "('')", valores: [] };
  return {
    sql: `(${ctx.libros.map((_, i) => `?${desde + i}`).join(', ')})`,
    valores: ctx.libros,
  };
}

export async function mesCerrado(env: Env, householdId: string, periodo: string): Promise<boolean> {
  const fila = await env.DB.prepare('SELECT 1 FROM mes_cerrado WHERE household_id = ?1 AND periodo = ?2')
    .bind(householdId, periodo).first();
  return Boolean(fila);
}

export async function exigirMesAbierto(env: Env, householdId: string, fechaOPeriodo: string): Promise<void> {
  const periodo = fechaOPeriodo.slice(0, 7);
  if (await mesCerrado(env, householdId, periodo)) {
    throw new ErrorHttp(409, 'Ese mes ya está cerrado. Solo el dueño lo puede reabrir.');
  }
}

/** Sentencia para dejar constancia en la bitácora. Va en el mismo batch que el cambio. */
export function anotar(
  env: Env, ctx: { householdId: string; memberId: string }, accion: string, detalle: string, libroId: string | null = null,
): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO bitacora (household_id, member_id, accion, detalle, libro_id, creado_en)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
  ).bind(ctx.householdId, ctx.memberId, accion, detalle, libroId, Date.now());
}

/** Avisa al otro teléfono que algo cambió, para que vuelva a pedir los datos. */
export const avisar = (env: Env, ctx: { householdId: string; memberId: string }, que: string): Promise<void> =>
  difundir(env, ctx.householdId, { kind: 'cambio', que, by: ctx.memberId });

/** Monto en dólares legible para la bitácora: 1234 → "$12.34". */
export const dolares = (centavos: number): string =>
  `$${(centavos / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

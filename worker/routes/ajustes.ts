/**
 * "Ajustar saldo de hoy": anotar lo que dice el banco de un libro sin cerrar
 * ningún mes.
 *
 * Sirve para empezar sincronizado, o para corregir el estimado cuando se
 * desvía. Desde el ajuste, el "En el banco" del libro suma solo lo que pase
 * después (ver `fila()` en resumen.ts). Un cierre posterior manda sobre él.
 *
 * Solo el dueño, igual que el cierre: es el número del banco de cada libro.
 */

import type { Sesion } from '../auth.ts';
import type { Env } from '../env.ts';
import type { AjusteSaldo } from '../../shared/tipos.ts';
import { hoyPanama, periodoDe } from '../../shared/quincena.ts';
import {
  anotar, avisar, contexto, dolares, exigirDueno, exigirLibro, exigirMesAbierto, type Contexto,
} from '../acceso.ts';
import { aAjuste, type Fila } from '../filas.ts';
import { ErrorHttp, cuerpo, entero, json, nuevoId } from '../http.ts';
import { resumenMes } from './resumen.ts';

export interface Ajustado extends AjusteSaldo {
  /** Lo que estimaba la app justo antes, para que se vea la diferencia. */
  antes: number | null;
}

/** Guarda el saldo de hoy de uno o más libros. `saldos`: libroId → centavos. */
export async function ajustarSaldos(env: Env, ctx: Contexto, saldos: Record<string, number>): Promise<Ajustado[]> {
  exigirDueno(ctx, 'Ajustar el saldo del banco');
  const ids = Object.keys(saldos);
  if (ids.length === 0) throw new ErrorHttp(400, 'Escribe el saldo de al menos una cuenta');
  for (const id of ids) exigirLibro(ctx, id);
  const hoy = hoyPanama();
  await exigirMesAbierto(env, ctx.householdId, hoy);

  const actual = await resumenMes(env, ctx, periodoDe(hoy));
  const t = Date.now();
  const nuevos: Ajustado[] = ids.map((libroId) => ({
    id: nuevoId(),
    libroId,
    fecha: hoy,
    saldo: saldos[libroId],
    creadoPor: ctx.memberId,
    creadoEn: t,
    antes: actual.filas.find((f) => f.libroId === libroId)?.capital ?? null,
  }));
  const nombre = (id: string) => actual.libros.find((l) => l.id === id)?.nombre ?? '';

  await env.DB.batch(nuevos.flatMap((a) => [
    env.DB.prepare(
      `INSERT INTO ajuste_saldo (id, household_id, libro_id, fecha, saldo, creado_por, creado_en)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    ).bind(a.id, ctx.householdId, a.libroId, a.fecha, a.saldo, a.creadoPor, a.creadoEn),
    anotar(env, ctx, 'saldo.ajustar',
      `Ajustó el saldo de ${nombre(a.libroId)} a ${dolares(a.saldo)}`
      + (a.antes !== null ? ` (la app estimaba ${dolares(a.antes)})` : ''), a.libroId),
  ]));
  await avisar(env, ctx, 'saldo');
  return nuevos;
}

export async function crear(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const body = await cuerpo(req);
  if (typeof body.saldos !== 'object' || body.saldos === null) throw new ErrorHttp(400, 'Faltan los saldos');
  const saldos: Record<string, number> = {};
  for (const [libroId, v] of Object.entries(body.saldos as Record<string, unknown>)) {
    saldos[libroId] = entero(v, 'saldo', { min: -100_000_000_00, max: 100_000_000_00 });
  }
  return json({ ajustes: await ajustarSaldos(env, ctx, saldos) });
}

/** Quitar un ajuste: el estimado vuelve a salir de lo anterior. */
export async function borrar(_req: Request, env: Env, sesion: Sesion, id: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  exigirDueno(ctx, 'Quitar un ajuste de saldo');
  const fila = await env.DB.prepare('SELECT * FROM ajuste_saldo WHERE id = ?1 AND household_id = ?2')
    .bind(id, ctx.householdId).first<Fila>();
  if (!fila) throw new ErrorHttp(404, 'Ese ajuste no existe');
  const a = aAjuste(fila);
  exigirLibro(ctx, a.libroId);
  await exigirMesAbierto(env, ctx.householdId, a.fecha);
  const libro = await env.DB.prepare('SELECT nombre FROM libro WHERE id = ?1').bind(a.libroId).first<{ nombre: string }>();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM ajuste_saldo WHERE id = ?1').bind(id),
    anotar(env, ctx, 'saldo.quitar', `Quitó el ajuste de saldo de ${libro?.nombre ?? ''} (${dolares(a.saldo)})`, a.libroId),
  ]);
  await avisar(env, ctx, 'saldo');
  return json({ ok: true });
}

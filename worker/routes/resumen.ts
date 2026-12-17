/**
 * Inicio, resumen y cierre de mes.
 *
 * Reglas de los números:
 * - Ingresos y gastos de un mes salen de sus movimientos. Si el mes tiene un
 *   cierre (o viene del Excel), mandan los números del cierre.
 * - Ganancia = ingresos − gastos.
 * - Capital en banco: el que se anotó al cerrar. Si el mes está abierto, se
 *   estima desde lo último que se anotó del banco —un cierre o un "ajustar
 *   saldo de hoy", lo que sea más nuevo— más lo que pasó después.
 * - Plan: lo que dicen los pagos fijos del mes.
 */

import type { Sesion } from '../auth.ts';
import type { Env } from '../env.ts';
import type { AjusteSaldo, Cierre, FilaResumen, Libro } from '../../shared/tipos.ts';
import { hoyPanama, moverMes, periodoDe, porcentaje, rangoMes } from '../../shared/quincena.ts';
import {
  anotar, avisar, contexto, dolares, enLibros, exigirDueno, mesCerrado, type Contexto,
} from '../acceso.ts';
import { SELECT_TRASPASO, aAjuste, aCierre, aLibro, aMovimiento, aTraspaso, type Fila } from '../filas.ts';
import { ErrorHttp, cuerpo, entero, json, periodo } from '../http.ts';
import { asegurarPagos } from '../pagos.ts';
import { pagosDe } from './recurrentes.ts';
import { buscarTraspasos } from './traspasos.ts';

const clave = (libroId: string, per: string) => `${libroId}|${per}`;

interface Datos {
  libros: Libro[];
  /** ingresos/gastos por libro|mes, de movimientos */
  movs: Map<string, { ingresos: number; gastos: number }>;
  cierres: Map<string, Cierre>;
  cerrados: Set<string>;
  plan: Map<string, { ingresos: number; gastos: number }>;
  /**
   * Ajustes de saldo hasta el último mes, del más viejo al más nuevo. `resto`
   * es lo que pasó en su mismo mes después del ajuste (ingresos − gastos).
   */
  ajustes: (AjusteSaldo & { resto: number })[];
  /** Lo movido entre cuentas por libro|mes: + lo que llegó, − lo que salió. */
  traspasos: Map<string, number>;
  /** De lo movido, lo que salió de cada libro|mes para los dueños. */
  retiros: Map<string, number>;
  /** De lo movido, lo que los dueños le metieron a cada libro|mes. */
  aportes: Map<string, number>;
}

/** Junta todo lo necesario para armar filas entre dos meses (incluidos). */
async function juntar(env: Env, ctx: Contexto, desdePer: string, hastaPer: string, conPlan: string[]): Promise<Datos> {
  const enL = enLibros(ctx, 1);
  const n = enL.valores.length;
  const desde = `${desdePer}-01`;
  const hasta = `${moverMes(hastaPer, 1)}-01`;

  const [libros, movs, cierres, cerrados, plan, ajustes, traspasos] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM libro WHERE id IN ${enL.sql} ORDER BY orden`).bind(...enL.valores),
    env.DB.prepare(
      `SELECT libro_id, substr(fecha, 1, 7) AS periodo, tipo, SUM(monto) AS total
         FROM movimiento WHERE libro_id IN ${enL.sql} AND fecha >= ?${n + 1} AND fecha < ?${n + 2}
        GROUP BY libro_id, periodo, tipo`,
    ).bind(...enL.valores, desde, hasta),
    // Todos los cierres hasta el último mes: hacen falta los anteriores para estimar el capital.
    env.DB.prepare(
      `SELECT * FROM cierre WHERE libro_id IN ${enL.sql} AND periodo <= ?${n + 1} ORDER BY periodo`,
    ).bind(...enL.valores, hastaPer),
    env.DB.prepare('SELECT periodo FROM mes_cerrado WHERE household_id = ?1').bind(ctx.householdId),
    env.DB.prepare(
      `SELECT p.libro_id, p.periodo, r.tipo, SUM(p.monto) AS total
         FROM pago p JOIN recurrente r ON r.id = p.recurrente_id
        WHERE p.libro_id IN ${enL.sql} AND p.estado != 'omitido' AND r.hacia_libro_id IS NULL
          AND p.periodo IN (${conPlan.map((_, i) => `?${n + 1 + i}`).join(', ') || "''"})
        GROUP BY p.libro_id, p.periodo, r.tipo`,
    ).bind(...enL.valores, ...conPlan),
    // Después del ajuste cuenta lo que tiene fecha posterior, o la misma fecha
    // pero se registró después. Lo de antes ya estaba en el saldo del banco.
    env.DB.prepare(
      `SELECT a.*, COALESCE((
          SELECT SUM(CASE WHEN m.tipo = 'ingreso' THEN m.monto ELSE -m.monto END)
            FROM movimiento m
           WHERE m.libro_id = a.libro_id AND substr(m.fecha, 1, 7) = substr(a.fecha, 1, 7)
             AND (m.fecha > a.fecha OR (m.fecha = a.fecha AND m.creado_en > a.creado_en))
        ), 0) + COALESCE((
          SELECT SUM(CASE WHEN t.hacia_libro_id = a.libro_id THEN t.monto ELSE -t.monto END)
            FROM traspaso t
           WHERE (t.hacia_libro_id = a.libro_id OR t.desde_libro_id = a.libro_id)
             AND substr(t.fecha, 1, 7) = substr(a.fecha, 1, 7)
             AND (t.fecha > a.fecha OR (t.fecha = a.fecha AND t.creado_en > a.creado_en))
        ), 0) AS resto
         FROM ajuste_saldo a
        WHERE a.libro_id IN ${enL.sql} AND a.fecha < ?${n + 1}
        ORDER BY a.fecha, a.creado_en`,
    ).bind(...enL.valores, hasta),
    // Uno por uno: hace falta saber de quién es cada cuenta para separar los retiros.
    env.DB.prepare(
      `${SELECT_TRASPASO}
        WHERE (t.desde_libro_id IN ${enL.sql} OR t.hacia_libro_id IN ${enL.sql})
          AND t.fecha >= ?${n + 1} AND t.fecha < ?${n + 2}`,
    ).bind(...enL.valores, desde, hasta),
  ]);

  const sumar = (filas: Fila[]) => {
    const m = new Map<string, { ingresos: number; gastos: number }>();
    for (const f of filas) {
      const k = clave(String(f.libro_id), String(f.periodo));
      const t = m.get(k) ?? { ingresos: 0, gastos: 0 };
      if (f.tipo === 'ingreso') t.ingresos += Number(f.total);
      else t.gastos += Number(f.total);
      m.set(k, t);
    }
    return m;
  };

  const neto = new Map<string, number>();
  const retiros = new Map<string, number>();
  const aportes = new Map<string, number>();
  const sumarA = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
  for (const t of (traspasos.results as Fila[]).map(aTraspaso)) {
    const per = periodoDe(t.fecha);
    sumarA(neto, clave(t.desdeLibroId, per), -t.monto);
    sumarA(neto, clave(t.haciaLibroId, per), t.monto);
    if (t.clase === 'retiro') sumarA(retiros, clave(t.desdeLibroId, per), t.monto);
    if (t.clase === 'aporte') sumarA(aportes, clave(t.haciaLibroId, per), t.monto);
  }

  return {
    libros: (libros.results as Fila[]).map(aLibro),
    movs: sumar(movs.results as Fila[]),
    cierres: new Map((cierres.results as Fila[]).map((f) => {
      const c = aCierre(f);
      return [clave(c.libroId, c.periodo), c];
    })),
    cerrados: new Set((cerrados.results as Fila[]).map((f) => String(f.periodo))),
    plan: sumar(plan.results as Fila[]),
    ajustes: (ajustes.results as Fila[]).map((f) => ({ ...aAjuste(f), resto: Number(f.resto ?? 0) })),
    traspasos: neto,
    retiros,
    aportes,
  };
}

function fila(d: Datos, libroId: string, per: string): FilaResumen {
  const cierre = d.cierres.get(clave(libroId, per));
  const cerrado = d.cerrados.has(per);
  const usarCierre = cierre && (cerrado || cierre.origen === 'importado');
  const m = d.movs.get(clave(libroId, per)) ?? { ingresos: 0, gastos: 0 };
  const movido = (p: string) => d.traspasos.get(clave(libroId, p)) ?? 0;
  const ingresos = usarCierre ? cierre.ingresos : m.ingresos;
  const gastos = usarCierre ? cierre.gastos : m.gastos;

  let capital: number | null = null;
  let estimado = false;
  if (usarCierre) {
    capital = cierre.capital;
  } else {
    // Lo último anotado del banco antes de que termine este mes: el cierre de
    // un mes anterior o un ajuste de saldo, el más nuevo. Un cierre vale por
    // el fin de su mes, así que gana sobre un ajuste hecho dentro de ese mes.
    let ultimo: Cierre | undefined;
    for (const c of d.cierres.values()) {
      if (c.libroId === libroId && c.periodo < per && (!ultimo || c.periodo > ultimo.periodo)) ultimo = c;
    }
    let ajuste: Datos['ajustes'][number] | undefined;
    for (const a of d.ajustes) {
      const pa = periodoDe(a.fecha);
      if (a.libroId === libroId && pa <= per && (!ultimo || pa > ultimo.periodo)) ajuste = a;
    }
    if (ajuste) {
      let acumulado = ajuste.saldo + ajuste.resto;
      for (let p = moverMes(periodoDe(ajuste.fecha), 1); p <= per; p = moverMes(p, 1)) {
        const t = d.movs.get(clave(libroId, p));
        if (t) acumulado += t.ingresos - t.gastos;
        acumulado += movido(p);
      }
      capital = acumulado;
      estimado = true;
    } else if (ultimo) {
      let acumulado = ultimo.capital;
      for (let p = moverMes(ultimo.periodo, 1); p <= per; p = moverMes(p, 1)) {
        const t = d.movs.get(clave(libroId, p));
        if (t) acumulado += t.ingresos - t.gastos;
        acumulado += movido(p);
      }
      capital = acumulado;
      estimado = true;
    }
  }

  return {
    libroId,
    periodo: per,
    ingresos,
    gastos,
    ganancia: ingresos - gastos,
    capital,
    capitalEstimado: estimado,
    cerrado,
    origen: usarCierre ? 'cierre' : 'movimientos',
    plan: d.plan.get(clave(libroId, per)) ?? { ingresos: 0, gastos: 0 },
    traspasos: movido(per),
    retiros: d.retiros.get(clave(libroId, per)) ?? 0,
    aportes: d.aportes.get(clave(libroId, per)) ?? 0,
  };
}

/** Filas de un mes (por libro) y las del mes anterior, para comparar. */
export async function resumenMes(env: Env, ctx: Contexto, per: string) {
  await asegurarPagos(env, ctx.householdId, per);
  const anterior = moverMes(per, -1);
  // Los movimientos se leen desde bastante antes para poder estimar el capital.
  const d = await juntar(env, ctx, moverMes(per, -24), per, [per, anterior]);
  return {
    libros: d.libros,
    filas: d.libros.map((l) => fila(d, l.id, per)),
    anterior: d.libros.map((l) => fila(d, l.id, anterior)),
    cerrado: d.cerrados.has(per),
    cierres: [...d.cierres.values()].filter((c) => c.periodo === per),
    /** Lo que salió de cada libro para los dueños desde enero hasta este mes. */
    retirosAnio: d.libros.map((l) => {
      let total = 0;
      for (let p = `${per.slice(0, 4)}-01`; p <= per; p = moverMes(p, 1)) total += d.retiros.get(clave(l.id, p)) ?? 0;
      return { libroId: l.id, total };
    }).filter((x) => x.total > 0),
    /** El último ajuste de saldo de cada libro, hasta este mes. */
    ajustes: d.libros.flatMap((l) => {
      const a = d.ajustes.filter((x) => x.libroId === l.id).at(-1);
      return a ? [{ id: a.id, libroId: a.libroId, fecha: a.fecha, saldo: a.saldo, creadoPor: a.creadoPor, creadoEn: a.creadoEn }] : [];
    }),
  };
}

/** A dónde va cada dólar: gastos por categoría en el mes. */
async function gastosPorCategoria(env: Env, ctx: Contexto, per: string) {
  const enL = enLibros(ctx, 1);
  const n = enL.valores.length;
  const r = rangoMes(per);
  const { results } = await env.DB.prepare(
    `SELECT libro_id, categoria_id, SUM(monto) AS total FROM movimiento
      WHERE libro_id IN ${enL.sql} AND tipo = 'gasto' AND fecha >= ?${n + 1} AND fecha < ?${n + 2}
      GROUP BY libro_id, categoria_id ORDER BY total DESC`,
  ).bind(...enL.valores, r.desde, r.hasta).all<Fila>();
  return results.map((f) => ({
    libroId: String(f.libro_id),
    categoriaId: f.categoria_id ? String(f.categoria_id) : null,
    total: Number(f.total),
  }));
}

/** Pagos fijos nuevos, cambiados o cancelados en el mes (de la bitácora). */
async function cambiosDeSuscripciones(env: Env, ctx: Contexto, per: string) {
  const [a, m] = per.split('-').map(Number);
  const cinco = 5 * 3600_000;
  const desde = Date.UTC(a, m - 1, 1) + cinco;
  const hasta = Date.UTC(a, m, 1) + cinco;
  const enL = enLibros(ctx, 4);
  const { results } = await env.DB.prepare(
    `SELECT accion, detalle, libro_id, creado_en FROM bitacora
      WHERE household_id = ?1 AND creado_en >= ?2 AND creado_en < ?3
        AND accion IN ('recurrente.crear', 'recurrente.cambiar', 'recurrente.cancelar')
        AND libro_id IN ${enL.sql}
      ORDER BY creado_en DESC LIMIT 50`,
  ).bind(ctx.householdId, desde, hasta, ...enL.valores).all<Fila>();
  return results.map((f) => ({
    tipo: String(f.accion).split('.')[1] as 'crear' | 'cambiar' | 'cancelar',
    detalle: String(f.detalle),
    libroId: f.libro_id ? String(f.libro_id) : null,
    creadoEn: Number(f.creado_en),
  }));
}

/**
 * Gastos que se repiten y todavía no son pago fijo: la misma nota y un monto
 * parecido (±10 %) este mes y el anterior, cargados a mano.
 */
async function repetidosNuevos(env: Env, ctx: Contexto, per: string) {
  const enL = enLibros(ctx, 1);
  const n = enL.valores.length;
  const r = rangoMes(per);
  const antes = `${moverMes(per, -1)}-01`;
  const { results } = await env.DB.prepare(
    `SELECT m.libro_id, m.categoria_id, TRIM(m.nota) AS nota, MAX(m.monto) AS monto
       FROM movimiento m
      WHERE m.libro_id IN ${enL.sql} AND m.tipo = 'gasto' AND m.pago_id IS NULL
        AND m.fecha >= ?${n + 1} AND m.fecha < ?${n + 2} AND TRIM(COALESCE(m.nota, '')) != ''
        AND EXISTS (
          SELECT 1 FROM movimiento p
           WHERE p.libro_id = m.libro_id AND p.tipo = 'gasto' AND p.pago_id IS NULL
             AND p.fecha >= ?${n + 3} AND p.fecha < ?${n + 1}
             AND LOWER(TRIM(p.nota)) = LOWER(TRIM(m.nota))
             AND ABS(p.monto - m.monto) * 10 <= m.monto)
        AND NOT EXISTS (
          SELECT 1 FROM recurrente x
           WHERE x.libro_id = m.libro_id AND x.activo = 1 AND LOWER(x.nombre) = LOWER(TRIM(m.nota)))
      GROUP BY m.libro_id, LOWER(TRIM(m.nota)) LIMIT 10`,
  ).bind(...enL.valores, r.desde, r.hasta, antes).all<Fila>();
  return results.map((f) => ({
    libroId: String(f.libro_id),
    categoriaId: f.categoria_id ? String(f.categoria_id) : null,
    nota: String(f.nota),
    monto: Number(f.monto),
  }));
}

// --- rutas -------------------------------------------------------------------

const periodoPedido = (req: Request) =>
  periodo(new URL(req.url).searchParams.get('periodo') ?? periodoDe(hoyPanama()), 'periodo');

/** Todo lo de la pantalla de inicio en un solo pedido. */
export async function inicio(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const per = periodoPedido(req);
  const [resumen, pagos, repetidos] = await Promise.all([
    resumenMes(env, ctx, per),
    pagosDe(env, ctx, per),
    repetidosNuevos(env, ctx, per),
  ]);
  const enL = enLibros(ctx, 1);
  const [{ results }, traspasosRecientes] = await Promise.all([
    env.DB.prepare(
      `SELECT * FROM movimiento WHERE libro_id IN ${enL.sql} ORDER BY fecha DESC, creado_en DESC LIMIT 6`,
    ).bind(...enL.valores).all<Fila>(),
    buscarTraspasos(env, ctx, { limite: 6 }),
  ]);

  // El mes anterior quedó sin cerrar: se le recuerda al dueño.
  const anterior = moverMes(per, -1);
  const anteriorSinCerrar = ctx.rol === 'dueno' && per === periodoDe(hoyPanama())
    && !(await mesCerrado(env, ctx.householdId, anterior))
    && resumen.anterior.some((f) => f.ingresos > 0 || f.gastos > 0);

  return json({
    periodo: per,
    ...resumen,
    ...pagos,
    recientes: results.map(aMovimiento),
    traspasosRecientes,
    repetidos,
    anteriorSinCerrar: anteriorSinCerrar ? anterior : null,
  });
}

export async function mes(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const per = periodoPedido(req);
  const [resumen, categorias, suscripciones] = await Promise.all([
    resumenMes(env, ctx, per),
    gastosPorCategoria(env, ctx, per),
    cambiosDeSuscripciones(env, ctx, per),
  ]);
  return json({ periodo: per, ...resumen, categorias, suscripciones });
}

export async function anio(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const a = entero(Number(new URL(req.url).searchParams.get('anio') ?? hoyPanama().slice(0, 4)), 'anio',
    { min: 2000, max: 2100 });
  const meses = Array.from({ length: 12 }, (_, i) => `${a}-${String(i + 1).padStart(2, '0')}`);
  const d = await juntar(env, ctx, `${a - 2}-01`, `${a}-12`, []);
  return json({
    anio: a,
    libros: d.libros,
    filas: d.libros.flatMap((l) => meses.map((p) => fila(d, l.id, p))),
  });
}

/** Lo que pide la hoja de cierre: totales del mes, capital estimado y diezmos. */
export function calcularCierre(l: Libro, ingresos: number, capital: number) {
  const diezmo = l.diezmoBase === 'ingresos' ? porcentaje(ingresos, l.diezmoBp)
    : l.diezmoBase === 'capital' ? porcentaje(capital, l.diezmoBp) : 0;
  const generosidad = porcentaje(ingresos, l.generosidadBp);
  return { diezmo, generosidad };
}

export async function cerrarMes(
  env: Env, ctx: Contexto, per: string, capitales: Record<string, number>,
): Promise<{ cierres: Cierre[]; siguiente: string }> {
  exigirDueno(ctx, 'Cerrar el mes');
  if (per > periodoDe(hoyPanama())) throw new ErrorHttp(400, 'No se puede cerrar un mes que todavía no empezó');
  if (await mesCerrado(env, ctx.householdId, per)) throw new ErrorHttp(409, 'Ese mes ya está cerrado');

  const resumen = await resumenMes(env, ctx, per);
  const t = Date.now();
  const cierres: Cierre[] = [];
  const sentencias: D1PreparedStatement[] = [];

  for (const l of resumen.libros.filter((x) => !x.archivado)) {
    const f = resumen.filas.find((x) => x.libroId === l.id)!;
    const capital = capitales[l.id];
    if (capital === undefined) throw new ErrorHttp(400, `Falta el saldo del banco de ${l.nombre}`);
    const { diezmo, generosidad } = calcularCierre(l, f.ingresos, capital);
    // Un mes que vino del Excel sigue siendo del Excel aunque se reabra y se cierre:
    // así reabrirlo otra vez no borra su fila del RESUMEN.
    const delExcel = resumen.cierres.some((x) => x.libroId === l.id && x.origen === 'importado');
    const c: Cierre = {
      libroId: l.id, periodo: per, ingresos: f.ingresos, gastos: f.gastos, capital, diezmo, generosidad,
      origen: delExcel ? 'importado' : 'app',
    };
    cierres.push(c);
    sentencias.push(env.DB.prepare(
      `INSERT INTO cierre (id, household_id, libro_id, periodo, ingresos, gastos, capital, diezmo,
                           generosidad, origen, cerrado_por, cerrado_en)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
       ON CONFLICT (libro_id, periodo) DO UPDATE SET
         ingresos = excluded.ingresos, gastos = excluded.gastos, capital = excluded.capital,
         diezmo = excluded.diezmo, generosidad = excluded.generosidad, origen = excluded.origen,
         cerrado_por = excluded.cerrado_por, cerrado_en = excluded.cerrado_en`,
    ).bind(`${l.id}:cierre:${per}`, ctx.householdId, l.id, per, f.ingresos, f.gastos, capital, diezmo, generosidad,
           c.origen, ctx.memberId, t));
  }

  sentencias.push(
    env.DB.prepare('INSERT INTO mes_cerrado (household_id, periodo, cerrado_por, cerrado_en) VALUES (?1, ?2, ?3, ?4)')
      .bind(ctx.householdId, per, ctx.memberId, t),
    anotar(env, ctx, 'mes.cerrar', `Cerró ${per}: ${cierres.map((c) => {
      const l = resumen.libros.find((x) => x.id === c.libroId);
      return `${l?.nombre} ganancia ${dolares(c.ingresos - c.gastos)}, banco ${dolares(c.capital)}`;
    }).join('; ')}`),
  );
  await env.DB.batch(sentencias);

  // Abre el mes siguiente con sus pagos fijos.
  const siguiente = moverMes(per, 1);
  await asegurarPagos(env, ctx.householdId, siguiente);
  return { cierres, siguiente };
}

export async function cerrar(req: Request, env: Env, sesion: Sesion): Promise<Response> {
  const ctx = await contexto(env, sesion);
  const body = await cuerpo(req);
  const per = periodo(body.periodo, 'periodo');
  const capitales: Record<string, number> = {};
  if (typeof body.capitales !== 'object' || body.capitales === null) throw new ErrorHttp(400, 'Faltan los saldos del banco');
  for (const [k, v] of Object.entries(body.capitales as Record<string, unknown>)) {
    capitales[k] = entero(v, 'capital', { min: -100_000_000_00, max: 100_000_000_00 });
  }
  const r = await cerrarMes(env, ctx, per, capitales);
  await avisar(env, ctx, 'cierre');
  return json(r);
}

export async function reabrir(_req: Request, env: Env, sesion: Sesion, per: string): Promise<Response> {
  const ctx = await contexto(env, sesion);
  exigirDueno(ctx, 'Reabrir un mes');
  const p = periodo(per, 'periodo');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM mes_cerrado WHERE household_id = ?1 AND periodo = ?2').bind(ctx.householdId, p),
    // Los cierres que hizo la app se rehacen al volver a cerrar; los del Excel se quedan.
    env.DB.prepare(`DELETE FROM cierre WHERE household_id = ?1 AND periodo = ?2 AND origen = 'app'`)
      .bind(ctx.householdId, p),
    anotar(env, ctx, 'mes.reabrir', `Reabrió ${p}`),
  ]);
  await avisar(env, ctx, 'cierre');
  return json({ ok: true });
}

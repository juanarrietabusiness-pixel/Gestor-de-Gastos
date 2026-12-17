/**
 * Punto de entrada del Worker.
 *
 * Un solo Worker sirve la API, el WebSocket de tiempo real, el servidor MCP
 * para Claude y la app compilada.
 */

import { sesionActual, type Sesion } from './auth.ts';
import type { Env } from './env.ts';
import { ErrorHttp, ErrorValidacion, cuerpo, error, json, texto } from './http.ts';
import { tareaDiaria } from './cron.ts';
import { borrarClave, crearClave, listarClaves, manejarMcp } from './mcp.ts';
import * as auth from './routes/auth.ts';
import * as ajustes from './routes/ajustes.ts';
import * as consejo from './routes/consejo.ts';
import * as deudas from './routes/deudas.ts';
import * as libros from './routes/libros.ts';
import * as movimientos from './routes/movimientos.ts';
import * as recurrentes from './routes/recurrentes.ts';
import * as renta from './routes/renta.ts';
import * as resumen from './routes/resumen.ts';
import * as traspasos from './routes/traspasos.ts';

export { HouseholdHub } from './hub.ts';

type Handler = (req: Request, env: Env, sesion: Sesion) => Promise<Response>;
type HandlerConId = (req: Request, env: Env, sesion: Sesion, id: string) => Promise<Response>;

/** Rutas sin parámetros en el camino. */
const RUTAS: Record<string, Partial<Record<string, Handler>>> = {
  '/api/base': { GET: libros.base },
  '/api/invite': { POST: auth.invitar },
  '/api/password': { POST: auth.cambiarPassword },
  '/api/libros': { POST: libros.crearLibro },
  '/api/categorias': { POST: libros.crearCategoria },
  '/api/fuentes': { POST: libros.crearFuente },
  '/api/bitacora': { GET: libros.bitacora },
  '/api/movimientos': { GET: movimientos.listar, POST: movimientos.crear },
  '/api/traspasos': { GET: traspasos.listar, POST: traspasos.crear },
  '/api/recibos': { POST: movimientos.subirRecibo },
  '/api/recurrentes': { GET: recurrentes.listar, POST: recurrentes.crear },
  '/api/pagos': { GET: recurrentes.listarPagos },
  '/api/deudas': { GET: deudas.listar, POST: deudas.crear },
  '/api/inicio': { GET: resumen.inicio },
  '/api/resumen': { GET: resumen.mes },
  '/api/resumen/anio': { GET: resumen.anio },
  '/api/cierres': { POST: resumen.cerrar },
  '/api/ajustes': { POST: ajustes.crear },
  '/api/renta': { GET: renta.resumen },
  '/api/renta/excel': { GET: renta.excel },
  '/api/claves': {
    GET: async (_r, env, s) => json({ claves: await listarClaves(env, s) }),
    POST: async (req, env, s) => {
      const body = await cuerpo(req);
      return json(await crearClave(env, s, texto(body.nombre ?? 'Claude', 'nombre', { max: 40, min: 1 })));
    },
  },
  '/api/consejo': { POST: consejo.preguntar },
  '/api/consejo/estado': { GET: consejo.estado },
};

/** Rutas con un id: /api/algo/:id o /api/algo/:id/accion */
const RUTAS_CON_ID: { prefijo: string; sufijo?: string; metodos: Partial<Record<string, HandlerConId>> }[] = [
  { prefijo: '/api/libros/', metodos: { PUT: libros.editarLibro } },
  { prefijo: '/api/categorias/', metodos: { PUT: libros.editarCategoria } },
  { prefijo: '/api/fuentes/', metodos: { PUT: libros.editarFuente } },
  { prefijo: '/api/permisos/', metodos: { PUT: libros.guardarPermisos } },
  { prefijo: '/api/movimientos/', metodos: { PUT: movimientos.editar, DELETE: movimientos.borrar } },
  { prefijo: '/api/traspasos/', metodos: { PUT: traspasos.editar, DELETE: traspasos.borrar } },
  { prefijo: '/api/recibos/', metodos: { GET: movimientos.verRecibo } },
  { prefijo: '/api/recurrentes/', metodos: { PUT: recurrentes.editar } },
  { prefijo: '/api/pagos/', sufijo: '/listo', metodos: { POST: recurrentes.listo } },
  { prefijo: '/api/pagos/', sufijo: '/deshacer', metodos: { POST: recurrentes.deshacer } },
  { prefijo: '/api/pagos/', sufijo: '/omitir', metodos: { POST: recurrentes.omitir } },
  { prefijo: '/api/deudas/', sufijo: '/abonos', metodos: { POST: deudas.abonar } },
  { prefijo: '/api/deudas/', metodos: { DELETE: deudas.borrar } },
  { prefijo: '/api/abonos/', metodos: { DELETE: deudas.borrarAbono } },
  { prefijo: '/api/cierres/', sufijo: '/reabrir', metodos: { POST: resumen.reabrir } },
  { prefijo: '/api/ajustes/', metodos: { DELETE: ajustes.borrar } },
  {
    prefijo: '/api/claves/',
    metodos: {
      DELETE: async (_r, env, s, prefijo) => {
        await borrarClave(env, s, prefijo);
        return json({ ok: true });
      },
    },
  },
];

export default {
  async scheduled(_evento: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      tareaDiaria(env)
        .then(({ hogares }) => console.log(`Tarea diaria: ${hogares} hogar(es) al día`))
        .catch((e) => console.error('Falló la tarea diaria', e)),
    );
  },

  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    try {
      if (url.pathname === '/mcp' || url.pathname.startsWith('/mcp/')) return await manejarMcp(req, env, url);
      // El MCP entra con su clave, sin OAuth. Si un cliente pregunta por OAuth,
      // un 404 claro (y no la página de la app) le dice que no hay.
      if (url.pathname.startsWith('/.well-known/oauth')) return error('Este servidor no usa OAuth', 404);
      // Todo lo que no sea /api lo sirve la app compilada.
      if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
      return await manejarApi(req, env, url);
    } catch (e) {
      if (e instanceof ErrorValidacion) return error(e.message, 400);
      if (e instanceof ErrorHttp) return error(e.message, e.status);
      console.error('Error no controlado', e);
      return error('Algo salió mal de nuestro lado', 500);
    }
  },
};

async function manejarApi(req: Request, env: Env, url: URL): Promise<Response> {
  const { pathname } = url;
  const metodo = req.method.toUpperCase();

  // --- públicas --------------------------------------------------------
  if (pathname === '/api/status' && metodo === 'GET') return auth.estado(req, env);
  if (pathname === '/api/setup' && metodo === 'POST') return auth.setup(req, env);
  if (pathname === '/api/login' && metodo === 'POST') return auth.login(req, env);
  if (pathname === '/api/logout' && metodo === 'POST') return auth.logout(req, env);

  // --- de acá en adelante hace falta sesión ------------------------------
  const sesion = await sesionActual(req, env);
  if (!sesion) return error('Necesitas iniciar sesión', 401);

  if (pathname === '/api/live') {
    if (req.headers.get('Upgrade') !== 'websocket') return error('Se esperaba una conexión WebSocket', 426);
    const hub = env.HUB.get(env.HUB.idFromName(sesion.householdId));
    const destino = new URL('https://hub/connect');
    destino.searchParams.set('memberId', sesion.memberId);
    destino.searchParams.set('displayName', sesion.displayName);
    return hub.fetch(new Request(destino, req));
  }

  const exacta = RUTAS[pathname];
  if (exacta) {
    const handler = exacta[metodo];
    if (!handler) return error(`Método ${metodo} no permitido acá`, 405);
    return handler(req, env, sesion);
  }

  for (const { prefijo, sufijo = '', metodos } of RUTAS_CON_ID) {
    if (!pathname.startsWith(prefijo) || !pathname.endsWith(sufijo)) continue;
    const id = decodeURIComponent(pathname.slice(prefijo.length, pathname.length - sufijo.length));
    if (!id || id.includes('/')) continue;
    const handler = metodos[metodo];
    if (!handler) continue;
    return handler(req, env, sesion, id);
  }

  return error('Ruta no encontrada', 404);
}

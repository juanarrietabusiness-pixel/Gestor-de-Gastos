/**
 * Disparador diario (06:00 en Panamá).
 *
 * Crea los pagos del mes en curso en cada hogar, para que estén listos aunque
 * nadie abra la app (Claude por MCP los ve igual), y barre sesiones vencidas.
 */

import type { Env } from './env.ts';
import { limpiarSesiones } from './auth.ts';
import { asegurarPagos } from './pagos.ts';
import { asegurarPlantilla } from './plantilla.ts';
import { hoyPanama, periodoDe } from '../shared/quincena.ts';

export async function tareaDiaria(env: Env): Promise<{ hogares: number }> {
  const { results } = await env.DB.prepare('SELECT id FROM household').all<{ id: string }>();
  const per = periodoDe(hoyPanama());
  for (const h of results) {
    await asegurarPlantilla(env, h.id);
    await asegurarPagos(env, h.id, per);
  }
  await limpiarSesiones(env).catch(() => {});
  return { hogares: results.length };
}

/**
 * De quién es la plata de cada cuenta, y qué es mover plata entre dos.
 *
 * Un negocio es dueño de su propia plata. Una cuenta de ahorro puede ser de un
 * negocio (una reserva de la empresa) o de los dueños. La casa y los ahorros
 * de los dueños son de "la casa".
 *
 * Mover plata nunca es gasto ni ingreso. Pero no es lo mismo pasarla a otra
 * cuenta del mismo dueño (una transferencia) que sacarla de un negocio para
 * los dueños (un retiro) o meterle plata de los dueños a un negocio (un aporte).
 * La etiqueta sale sola de las dos cuentas: no se elige.
 */

import type { TipoLibro } from './tipos.ts';

export type ClaseTraspaso = 'transferencia' | 'retiro' | 'aporte' | 'entre_negocios';

export interface CuentaDueno {
  id: string;
  tipo: TipoLibro;
  /** Solo en un ahorro: el negocio al que pertenece. null = es de los dueños. */
  deLibroId: string | null;
}

/** Los dueños, para las cuentas que no son de un negocio. */
export const CASA = 'casa';

/** El negocio dueño de la plata de una cuenta, o CASA. */
export function duenoDe(c: CuentaDueno): string {
  if (c.tipo === 'negocio') return c.id;
  if (c.tipo === 'ahorro' && c.deLibroId) return c.deLibroId;
  return CASA;
}

export function claseTraspaso(desde: CuentaDueno, hacia: CuentaDueno): ClaseTraspaso {
  const a = duenoDe(desde);
  const b = duenoDe(hacia);
  if (a === b) return 'transferencia';
  if (b === CASA) return 'retiro';
  if (a === CASA) return 'aporte';
  return 'entre_negocios';
}

/** Para una lista: «Retiro», «Transferencia»… */
export const NOMBRE_CLASE: Record<ClaseTraspaso, string> = {
  transferencia: 'Transferencia',
  retiro: 'Retiro',
  aporte: 'Aporte',
  entre_negocios: 'Entre negocios',
};

/** Para una frase: «retiro de los dueños», «aporte de los dueños»… */
export const FRASE_CLASE: Record<ClaseTraspaso, string> = {
  transferencia: 'transferencia',
  retiro: 'retiro de los dueños',
  aporte: 'aporte de los dueños',
  entre_negocios: 'de un negocio a otro',
};

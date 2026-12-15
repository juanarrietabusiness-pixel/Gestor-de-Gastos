/**
 * Fechas, meses y quincenas. Lógica pura, sin base de datos, para poder
 * probarla sola (ver quincena.test.ts).
 *
 * Todo va en hora de Panamá (UTC-5 todo el año, sin horario de verano).
 */

const OFFSET_PANAMA_MS = 5 * 60 * 60 * 1000;

/** Hoy en Panamá, como 'YYYY-MM-DD'. */
export function hoyPanama(ahora = Date.now()): string {
  return new Date(ahora - OFFSET_PANAMA_MS).toISOString().slice(0, 10);
}

export const periodoDe = (fecha: string): string => fecha.slice(0, 7);

export function diasDelMes(periodo: string): number {
  const [a, m] = periodo.split('-').map(Number);
  return new Date(Date.UTC(a, m, 0)).getUTCDate();
}

/** El día pedido dentro del mes; si el mes es más corto, el último día. */
export function fechaDelDia(periodo: string, dia: number): string {
  const d = Math.min(Math.max(1, Math.trunc(dia)), diasDelMes(periodo));
  return `${periodo}-${String(d).padStart(2, '0')}`;
}

export function moverMes(periodo: string, delta: number): string {
  const [a, m] = periodo.split('-').map(Number);
  const total = a * 12 + (m - 1) + delta;
  const anio = Math.floor(total / 12);
  const mes = (total % 12) + 1;
  return `${anio}-${String(mes).padStart(2, '0')}`;
}

/** Del 1 al 15 es la primera quincena; del 16 en adelante, la segunda. */
export const quincenaDe = (fecha: string): 1 | 2 => (Number(fecha.slice(8, 10)) <= 15 ? 1 : 2);

/** Rango para consultar un mes: desde el día 1 (incluido) hasta el 1 del siguiente (excluido). */
export function rangoMes(periodo: string): { desde: string; hasta: string } {
  return { desde: `${periodo}-01`, hasta: `${moverMes(periodo, 1)}-01` };
}

export function rangoAnio(anio: number): { desde: string; hasta: string } {
  return { desde: `${anio}-01-01`, hasta: `${anio + 1}-01-01` };
}

export interface ReglaPago {
  frecuencia: 'mensual' | 'quincenal' | 'anual';
  monto: number;
  dia: number;
  mes: number | null;
  desde: string;
  hasta: string | null;
  activo: boolean;
}

export interface PagoPlaneado {
  quincena: 0 | 1 | 2;
  fecha: string;
  monto: number;
}

/**
 * Los pagos que le tocan a un pago fijo en un mes.
 *
 * - Mensual: uno, el día elegido.
 * - Por quincena: dos, el 15 y el 30 (o el último día si el mes es más
 *   corto). El monto es el total del mes y se parte en dos; si sobra un
 *   centavo va en la primera.
 * - Anual: uno, solo en su mes.
 *
 * Los de monto cero no generan nada: no hay nada que pagar.
 */
export function pagosDelPeriodo(r: ReglaPago, periodo: string): PagoPlaneado[] {
  if (!r.activo || r.monto <= 0) return [];
  if (periodo < r.desde) return [];
  if (r.hasta && periodo > r.hasta) return [];

  if (r.frecuencia === 'quincenal') {
    const primera = Math.ceil(r.monto / 2);
    return [
      { quincena: 1, fecha: fechaDelDia(periodo, 15), monto: primera },
      { quincena: 2, fecha: fechaDelDia(periodo, 30), monto: r.monto - primera },
    ];
  }

  if (r.frecuencia === 'anual') {
    const mes = Number(periodo.slice(5, 7));
    if (mes !== (r.mes ?? 1)) return [];
  }

  return [{ quincena: 0, fecha: fechaDelDia(periodo, r.dia), monto: r.monto }];
}

/** Un porcentaje en puntos básicos (1200 = 12 %) aplicado a un monto, redondeado al centavo. */
export const porcentaje = (monto: number, bp: number): number => Math.round((monto * bp) / 10_000);

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

export function nombreMes(periodo: string, conAnio = true): string {
  const [a, m] = periodo.split('-').map(Number);
  const nombre = MESES[m - 1] ?? periodo;
  return conAnio ? `${nombre} ${a}` : nombre;
}

export function fechaCorta(fecha: string): string {
  const d = Number(fecha.slice(8, 10));
  const m = Number(fecha.slice(5, 7));
  return `${d} ${MESES[m - 1]?.slice(0, 3) ?? ''}`;
}

/**
 * Piezas que se repiten en varias pantallas: montos, el selector de mes, los
 * chips de cuenta y la fila de un movimiento.
 */

import type { ReactNode } from 'react';
import { formatMonto } from '@shared/money';
import { fechaCorta, hoyPanama, moverMes, nombreMes, periodoDe } from '@shared/quincena';
import { CASA, NOMBRE_CLASE, claseTraspaso, duenoDe, type ClaseTraspaso } from '@shared/cuentas';
import type { Libro, Movimiento, Traspaso } from '@shared/tipos';
import { useApp } from '../store/app.tsx';
import { cn, mayusculaInicial } from '../lib/utils.ts';
import { Icono } from './ui/base.tsx';

export const dinero = (c: number, signo = false) => formatMonto(c, 'USD', { compacto: true, signo });

export function Dinero({ c, signo, className }: { c: number; signo?: boolean; className?: string }) {
  return <span className={cn('tabular', className)}>{dinero(c, signo)}</span>;
}

export function Cargando() {
  return (
    <div className="flex justify-center py-16" aria-label="Cargando">
      <div className="w-7 h-7 rounded-full border-2 border-marca-500 border-t-transparent animate-spin" />
    </div>
  );
}

export function ErrorCarga({ texto }: { texto: string }) {
  return <p className="t-fila text-red-500 text-center py-10 px-4">{texto}</p>;
}

/** Título grande de pantalla, con una acción opcional a la derecha. */
export function Encabezado({ titulo, accion, children }: { titulo: string; accion?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[1.75rem] leading-9 font-bold txt tracking-tight">{titulo}</h1>
        {accion}
      </div>
      {children}
    </div>
  );
}

/** ‹ diciembre 2026 › — tocar el nombre vuelve al mes actual. */
export function SelectorMes({ className }: { className?: string }) {
  const { periodo, setPeriodo } = useApp();
  const actual = periodoDe(hoyPanama());
  return (
    <div className={cn('flex items-center gap-1', className)}>
      <button
        onClick={() => setPeriodo(moverMes(periodo, -1))}
        aria-label="Mes anterior"
        className="w-10 h-10 rounded-full flex items-center justify-center txt-2 active:superficie-2"
      >
        <Icono nombre="chevron-left" size={20} />
      </button>
      <button
        onClick={() => setPeriodo(actual)}
        className="min-w-36 text-center t-seccion font-semibold txt px-2 h-10 rounded-full active:superficie-2"
        title="Volver al mes actual"
      >
        {mayusculaInicial(nombreMes(periodo))}
        {periodo !== actual && <span className="block t-nota font-normal txt-3 -mt-0.5">tocar para volver a hoy</span>}
      </button>
      <button
        onClick={() => setPeriodo(moverMes(periodo, 1))}
        aria-label="Mes siguiente"
        className="w-10 h-10 rounded-full flex items-center justify-center txt-2 active:superficie-2"
      >
        <Icono nombre="chevron-right" size={20} />
      </button>
    </div>
  );
}

export function PuntoLibro({ libro, size = 8 }: { libro?: Libro; size?: number }) {
  return (
    <span
      className="inline-block rounded-full shrink-0"
      style={{ width: size, height: size, background: libro?.color ?? '#9ca3af' }}
      aria-hidden
    />
  );
}

/** Chips para elegir cuenta: Todos · Juancito Ads · Baby Caleb · Hogar. */
export function ChipsLibro({ valor, alCambiar, conTodos = true, excluir, className }: {
  valor: string | null;
  alCambiar: (id: string | null) => void;
  conTodos?: boolean;
  /** Una cuenta que no se ofrece (la de "sale de", al mover plata). */
  excluir?: string;
  className?: string;
}) {
  const { libros: todos } = useApp();
  const libros = excluir ? todos.filter((l) => l.id !== excluir) : todos;
  if (libros.length <= 1 && conTodos) return null;
  return (
    <div className={cn('flex gap-2 overflow-x-auto sin-barra -mx-4 px-4 py-0.5 lg:flex-wrap lg:mx-0 lg:px-0', className)}>
      {conTodos && (
        <Chip activo={valor === null} onClick={() => alCambiar(null)}>Todos</Chip>
      )}
      {libros.map((l) => (
        <Chip key={l.id} activo={valor === l.id} onClick={() => alCambiar(l.id)} color={l.color}>
          <PuntoLibro libro={l} />
          {l.nombre}
        </Chip>
      ))}
    </div>
  );
}

export function Chip({ activo, onClick, children, color, className }: {
  activo: boolean; onClick: () => void; children: ReactNode; color?: string; className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={activo}
      className={cn(
        'shrink-0 inline-flex items-center gap-1.5 min-h-10 px-3.5 rounded-full t-fila font-medium border transition-all duration-100 active:scale-[0.96] select-none',
        activo ? 'text-white border-transparent shadow-sm' : 'superficie borde txt-2',
        className,
      )}
      style={activo ? { background: color ?? 'var(--color-marca-600)' } : undefined}
    >
      {children}
    </button>
  );
}

/** Control segmentado: Mes | Año, Gasto | Ingreso... */
export function Segmentado<T extends string>({ opciones, valor, alCambiar, className }: {
  opciones: { valor: T; etiqueta: string }[];
  valor: T;
  alCambiar: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cn('flex p-1 rounded-2xl superficie-2', className)} role="tablist">
      {opciones.map((o) => (
        <button
          key={o.valor}
          role="tab"
          aria-selected={valor === o.valor}
          onClick={() => alCambiar(o.valor)}
          className={cn(
            'flex-1 min-h-10 rounded-xl t-fila font-semibold transition-all duration-150',
            valor === o.valor ? 'superficie shadow-sm txt' : 'txt-3',
          )}
        >
          {o.etiqueta}
        </button>
      ))}
    </div>
  );
}

export function FilaMovimiento({ m, onClick, mostrarLibro = true }: {
  m: Movimiento; onClick?: () => void; mostrarLibro?: boolean;
}) {
  const { libro, categoria, fuente, persona, base } = useApp();
  const l = libro(m.libroId);
  const c = categoria(m.categoriaId);
  const f = fuente(m.fuenteId);
  const quien = persona(m.creadoPor);
  const otro = quien && quien.id !== base?.yo.id;
  const titulo = m.nota || c?.nombre || (m.tipo === 'gasto' ? 'Gasto' : 'Ingreso');
  const detalle = [
    m.nota && c ? c.nombre : null,
    f?.nombre,
    mostrarLibro ? l?.nombre : null,
    otro ? quien.nombre : null,
  ].filter(Boolean).join(' · ');

  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 py-2.5 text-left active:opacity-60">
      <div
        className="ficha w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
        style={{ ['--c' as string]: l?.color ?? '#6b7280' }}
      >
        <Icono nombre={c?.icono ?? (m.tipo === 'gasto' ? 'receipt-text' : 'coins')} size={19} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="t-fila font-medium txt truncate">
          {titulo}
          {m.reciboId && <Icono nombre="paperclip" size={13} className="inline ml-1 txt-3 -mt-0.5" />}
        </p>
        <p className="t-nota txt-3 truncate">{detalle || fechaCorta(m.fecha)}</p>
      </div>
      <div className="text-right shrink-0">
        <p className={cn('t-fila font-semibold tabular', m.tipo === 'ingreso' ? 'text-marca-600 dark:text-marca-500' : 'txt')}>
          {m.tipo === 'ingreso' ? '+' : '−'}{dinero(m.monto)}
        </p>
        <p className="t-nota txt-3">{fechaCorta(m.fecha)}</p>
      </div>
    </button>
  );
}

/**
 * Plata movida de una cuenta a otra. No es gasto ni ingreso: va en gris. Si se
 * está mirando una sola cuenta, lleva el signo de lo que le pasó a esa cuenta.
 */
export function FilaTraspaso({ t, onClick, libroActivo }: {
  t: Traspaso; onClick?: () => void; libroActivo?: string | null;
}) {
  const { libro, persona, base } = useApp();
  const desde = libro(t.desdeLibroId)?.nombre ?? 'otra cuenta';
  const hacia = libro(t.haciaLibroId)?.nombre ?? 'otra cuenta';
  const quien = persona(t.creadoPor);
  const otro = quien && quien.id !== base?.yo.id;
  const ruta = `${desde} → ${hacia}`;
  const detalle = [t.nota ? ruta : null, otro ? quien.nombre : null].filter(Boolean).join(' · ');
  const signo = libroActivo === t.desdeLibroId ? '−' : libroActivo === t.haciaLibroId ? '+' : '';
  const clase = t.clase ?? 'transferencia';
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 py-2.5 text-left active:opacity-60">
      <div className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 superficie-2 txt-2">
        <Icono nombre={ICONO_CLASE[clase]} size={18} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="t-fila font-medium txt truncate">{t.nota || ruta}</p>
        <p className="t-nota txt-3 truncate">
          <EtiquetaClase clase={clase} />{detalle && <> · {detalle}</>}
        </p>
      </div>
      <div className="text-right shrink-0">
        <p className="t-fila font-semibold tabular txt-2">{signo}{dinero(t.monto)}</p>
        <p className="t-nota txt-3">{fechaCorta(t.fecha)}</p>
      </div>
    </button>
  );
}

const ICONO_CLASE: Record<ClaseTraspaso, string> = {
  transferencia: 'arrow-left-right',
  retiro: 'hand-coins',
  aporte: 'hand-coins',
  entre_negocios: 'arrow-left-right',
};

/** «Retiro», «Transferencia»…: lo que es una plata movida. El retiro resalta. */
export function EtiquetaClase({ clase }: { clase: ClaseTraspaso }) {
  return (
    <span className={cn(clase === 'retiro' && 'font-medium text-amber-700 dark:text-amber-400')}>
      {NOMBRE_CLASE[clase]}
    </span>
  );
}

/**
 * Qué va a pasar al mover plata de una cuenta a otra, en una frase. Lo dice
 * antes de guardar, así nadie tiene que elegir la etiqueta.
 */
export function explicarMover(
  clase: ClaseTraspaso, desde: Libro | undefined, hacia: Libro | undefined, nombreDe: (id: string) => string | undefined,
): { titulo: string; texto: string } {
  const a = desde?.nombre ?? 'una cuenta';
  const b = hacia?.nombre ?? 'otra';
  if (clase === 'retiro') {
    return { titulo: 'Retiro de los dueños', texto: `Sale de ${a} para ustedes. No es gasto ni baja la ganancia del mes; queda anotado como retiro.` };
  }
  if (clase === 'aporte') {
    return { titulo: 'Aporte de los dueños', texto: `Ustedes le meten plata a ${b}. No es ingreso ni sube la ganancia.` };
  }
  if (clase === 'entre_negocios') {
    return { titulo: 'De un negocio a otro', texto: `Sale de ${a} y entra a ${b}. No es gasto ni ingreso de ninguno.` };
  }
  const dueno = desde ? duenoDe(desde) : CASA;
  return {
    titulo: 'Transferencia',
    texto: dueno === CASA
      ? 'Entre cuentas de la casa. No es gasto ni ganancia: solo baja en una y sube en la otra.'
      : `Dentro de ${nombreDe(dueno) ?? 'el mismo negocio'}. No es gasto ni ganancia: solo baja en una y sube en la otra.`,
  };
}

/**
 * Un ahorro es de la casa o de un negocio (su reserva). De eso depende si
 * pasarle plata es una transferencia o un retiro de los dueños.
 */
export function DeQuienEs({ valor, alCambiar, excluir }: {
  valor: string | null; alCambiar: (id: string | null) => void; excluir?: string;
}) {
  const { libros } = useApp();
  const negocios = libros.filter((l) => l.tipo === 'negocio' && l.id !== excluir);
  if (negocios.length === 0) return null;
  const negocio = negocios.find((l) => l.id === valor);
  return (
    <div>
      <p className="t-nota font-medium txt-2 mb-1.5 px-1">¿De quién es este ahorro?</p>
      <div className="flex flex-wrap gap-2 py-0.5">
        <Chip activo={!negocio} onClick={() => alCambiar(null)}>
          <Icono nombre="users" size={15} /> De nosotros
        </Chip>
        {negocios.map((l) => (
          <Chip key={l.id} activo={negocio?.id === l.id} onClick={() => alCambiar(l.id)} color={l.color}>
            <PuntoLibro libro={l} />
            De {l.nombre}
          </Chip>
        ))}
      </div>
      <p className="t-nota txt-3 mt-1.5 px-0.5">
        {negocio
          ? `Reserva de ${negocio.nombre}. Pasarle plata desde ${negocio.nombre} es una transferencia; sacarla para ustedes, un retiro.`
          : 'Plata de ustedes. Si le pasas plata desde un negocio, queda como retiro de los dueños.'}
      </p>
    </div>
  );
}

/**
 * Qué sería mover plata entre dos cuentas (para un pago fijo que va a otra).
 * null si alguna no se ve: entonces no se sabe.
 */
export function claseEntre(
  libro: (id: string | null | undefined) => Libro | undefined, desdeId: string, haciaId: string | null,
): ClaseTraspaso | null {
  const a = libro(desdeId);
  const b = haciaId ? libro(haciaId) : undefined;
  return a && b ? claseTraspaso(a, b) : null;
}

/**
 * Lo movido de una cuenta en el mes sin los retiros ni los aportes de los
 * dueños, que se muestran aparte.
 */
export function soloMovido(f: { traspasos?: number; retiros?: number; aportes?: number }): number {
  return (f.traspasos ?? 0) + (f.retiros ?? 0) - (f.aportes ?? 0);
}

/** Lo de una lista: un movimiento o un traspaso. */
export type Renglon = { clase: 'mov'; m: Movimiento } | { clase: 'tras'; t: Traspaso };

/** Mezcla movimientos y traspasos del más nuevo al más viejo. */
export function mezclar(movs: Movimiento[], tras: Traspaso[]): Renglon[] {
  const r: (Renglon & { fecha: string; creadoEn: number })[] = [
    ...movs.map((m) => ({ clase: 'mov' as const, m, fecha: m.fecha, creadoEn: m.creadoEn })),
    ...tras.map((t) => ({ clase: 'tras' as const, t, fecha: t.fecha, creadoEn: t.creadoEn })),
  ];
  return r.sort((a, b) => (a.fecha === b.fecha ? b.creadoEn - a.creadoEn : a.fecha < b.fecha ? 1 : -1));
}

/** Título de sección dentro de una pantalla. */
export function Seccion({ titulo, accion, children, className }: {
  titulo: string; accion?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={cn('mb-6', className)}>
      <div className="flex items-center justify-between mb-2 px-1">
        <h2 className="t-seccion font-semibold txt">{titulo}</h2>
        {accion}
      </div>
      {children}
    </section>
  );
}

/** Variación frente al mes anterior: ▲ $120 / ▼ $40. */
export function Variacion({ actual, anterior, alReves = false }: { actual: number; anterior: number; alReves?: boolean }) {
  const dif = actual - anterior;
  if (anterior === 0 && actual === 0) return null;
  if (dif === 0) return <span className="t-nota txt-3">igual que el mes anterior</span>;
  const bueno = alReves ? dif < 0 : dif > 0;
  return (
    <span className={cn('t-nota tabular', bueno ? 'text-marca-600 dark:text-marca-500' : 'text-amber-600 dark:text-amber-500')}>
      {dif > 0 ? '▲' : '▼'} {dinero(Math.abs(dif))} vs. mes anterior
    </span>
  );
}

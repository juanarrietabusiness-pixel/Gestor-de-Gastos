/**
 * Movimientos: todo lo registrado en el mes, agrupado por día, con la plata
 * movida entre cuentas en gris. Arriba: el mes, la cuenta y una búsqueda.
 * Tocar un movimiento lo abre.
 */

import { useDeferredValue, useMemo, useState } from 'react';
import { fechaCorta, hoyPanama } from '@shared/quincena';
import type { Movimiento, Tipo, Traspaso } from '@shared/tipos';
import { useApp, useDatos } from '../store/app.tsx';
import {
  Cargando, ChipsLibro, Dinero, Encabezado, ErrorCarga, FilaMovimiento, FilaTraspaso, Segmentado, SelectorMes, mezclar,
  type Renglon,
} from '../components/comunes.tsx';
import { Icono, Tarjeta, Vacio } from '../components/ui/base.tsx';

type FiltroTipo = 'todos' | Tipo;

export function Movimientos({ alEditar, alEditarTraspaso }: {
  alEditar: (m: Movimiento) => void;
  alEditarTraspaso: (t: Traspaso) => void;
}) {
  const { periodo, libroActivo, setLibroActivo } = useApp();
  const [texto, setTexto] = useState('');
  const [tipo, setTipo] = useState<FiltroTipo>('todos');
  const busqueda = useDeferredValue(texto.trim());

  const params = new URLSearchParams();
  // Con búsqueda, se busca en todos los meses: "¿cuándo pagué el dominio?".
  if (!busqueda) params.set('periodo', periodo);
  if (busqueda) params.set('q', busqueda);
  if (libroActivo) params.set('libro', libroActivo);
  if (tipo !== 'todos') params.set('tipo', tipo);
  const { datos, error, cargando } = useDatos<{ movimientos: Movimiento[]; traspasos?: Traspaso[] }>(`/api/movimientos?${params}`);
  const renglones = useMemo(() => mezclar(datos?.movimientos ?? [], datos?.traspasos ?? []), [datos]);
  const cuantos = renglones.length;

  const dias = useMemo(() => {
    const grupos = new Map<string, Renglon[]>();
    for (const r of renglones) {
      const f = r.clase === 'mov' ? r.m.fecha : r.t.fecha;
      const lista = grupos.get(f) ?? [];
      lista.push(r);
      grupos.set(f, lista);
    }
    return [...grupos.entries()];
  }, [renglones]);

  // Lo movido solo cambia el neto del día si se mira una cuenta sola.
  const efecto = (r: Renglon) => {
    if (r.clase === 'mov') return r.m.tipo === 'ingreso' ? r.m.monto : -r.m.monto;
    if (libroActivo === r.t.haciaLibroId) return r.t.monto;
    if (libroActivo === r.t.desdeLibroId) return -r.t.monto;
    return 0;
  };

  const total = (t: Tipo) => (datos?.movimientos ?? []).filter((m) => m.tipo === t).reduce((s, m) => s + m.monto, 0);
  const hoy = hoyPanama();

  return (
    <div>
      <Encabezado titulo="Movimientos" accion={!busqueda ? <SelectorMes /> : undefined} />

      {/* En computadora: filtros y totales a la izquierda (fijos), la lista a la derecha */}
      <div className="lg:grid lg:grid-cols-12 lg:gap-8 lg:items-start">
      <div className="lg:col-span-4 lg:sticky lg:top-8">
      <label className="flex items-center gap-2 superficie-2 borde border rounded-2xl px-3.5 min-h-11 mb-3">
        <Icono nombre="search" size={17} className="txt-3" />
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Buscar: dominio, alquiler, Yappy…"
          className="flex-1 bg-transparent outline-none t-campo txt placeholder:txt-3 min-w-0"
          type="search"
        />
      </label>

      <ChipsLibro valor={libroActivo} alCambiar={setLibroActivo} className="mb-3" />
      <Segmentado<FiltroTipo>
        opciones={[{ valor: 'todos', etiqueta: 'Todo' }, { valor: 'gasto', etiqueta: 'Gastos' }, { valor: 'ingreso', etiqueta: 'Ingresos' }]}
        valor={tipo}
        alCambiar={setTipo}
        className="mb-4"
      />

      {datos && cuantos > 0 && (
        <div className="flex gap-4 px-1 mb-3 t-fila lg:hidden">
          {tipo !== 'gasto' && <span className="txt-2">Entró <Dinero c={total('ingreso')} className="font-semibold text-marca-600 dark:text-marca-500" /></span>}
          {tipo !== 'ingreso' && <span className="txt-2">Salió <Dinero c={total('gasto')} className="font-semibold txt" /></span>}
          {busqueda && <span className="txt-3">{cuantos} encontrados</span>}
        </div>
      )}
      {datos && cuantos > 0 && (
        <div className="hidden lg:grid grid-cols-2 gap-3 mb-4">
          <div className="rounded-2xl superficie borde border p-4">
            <p className="t-nota txt-3 flex items-center gap-1"><Icono nombre="arrow-down-left" size={13} /> Entró</p>
            <Dinero c={tipo === 'gasto' ? 0 : total('ingreso')} className="t-monto font-semibold text-marca-600 dark:text-marca-500" />
          </div>
          <div className="rounded-2xl superficie borde border p-4">
            <p className="t-nota txt-3 flex items-center gap-1"><Icono nombre="arrow-up-right" size={13} /> Salió</p>
            <Dinero c={tipo === 'ingreso' ? 0 : total('gasto')} className="t-monto font-semibold txt" />
          </div>
          <p className="col-span-2 t-nota txt-3 px-1">
            {cuantos} movimiento{cuantos === 1 ? '' : 's'}{busqueda ? ' encontrados' : ''}
          </p>
        </div>
      )}
      </div>

      <div className="lg:col-span-8">

      {error && <ErrorCarga texto={error} />}
      {cargando && !error && <Cargando />}
      {datos && cuantos === 0 && (
        <Vacio
          icono={busqueda ? 'search-x' : 'receipt-text'}
          titulo={busqueda ? 'No encontré nada' : 'Nada este mes'}
          texto={busqueda ? 'Prueba con otra palabra.' : 'Toca + para registrar un gasto o un ingreso.'}
        />
      )}

      <div className="space-y-4">
        {dias.map(([fecha, renglonesDia]) => {
          const neto = renglonesDia.reduce((s, r) => s + efecto(r), 0);
          return (
            <section key={fecha}>
              <div className="flex items-center justify-between px-1 mb-1.5">
                <h2 className="t-nota font-semibold uppercase tracking-wide txt-3">
                  {fecha === hoy ? 'Hoy' : fechaCorta(fecha)}
                </h2>
                <Dinero c={neto} signo className="t-nota txt-3" />
              </div>
              <Tarjeta className="py-1 px-4">
                <div className="divide-y divide-[var(--borde)]">
                  {renglonesDia.map((r) => (r.clase === 'mov'
                    ? <FilaMovimiento key={r.m.id} m={r.m} onClick={() => alEditar(r.m)} mostrarLibro={!libroActivo} />
                    : <FilaTraspaso key={r.t.id} t={r.t} onClick={() => alEditarTraspaso(r.t)} libroActivo={libroActivo} />))}
                </div>
              </Tarjeta>
            </section>
          );
        })}
      </div>
      </div>
      </div>
    </div>
  );
}

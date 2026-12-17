/**
 * Renta y Excel: lo del año de cada cuenta, listo para el contador.
 * La app solo prepara; nada se envía a la DGI.
 */

import { useState } from 'react';
import { nombreMes } from '@shared/quincena';
import { useApp, useDatos } from '../../store/app.tsx';
import { Cargando, ChipsLibro, Dinero, ErrorCarga } from '../../components/comunes.tsx';
import { Boton, Icono, Tarjeta } from '../../components/ui/base.tsx';
import { cn, mayusculaInicial } from '../../lib/utils.ts';
import { Subencabezado } from '../Mas.tsx';

interface DatosRenta {
  libro: string;
  anio: number;
  totalIngresos: number;
  totalDeducibles: number;
  totalNoDeducibles: number;
  gastosSinDetalle: number;
  deduciblesSinRecibo: number;
  porCategoria: { categoria: string; grupo: string; deducible: boolean; total: number; cantidad: number; conRecibo: number }[];
  meses: { periodo: string; ingresos: number; deducibles: number; otrosGastos: number; gastosSinDetalle: number }[];
  mesesDelExcel: string[];
}

export function Renta({ alVolver }: { alVolver: () => void }) {
  const { libros, libroActivo, periodo } = useApp();
  const [libroId, setLibroId] = useState<string>(() => libroActivo ?? libros[0]?.id ?? '');
  const [anio, setAnio] = useState(() => Number(periodo.slice(0, 4)));
  const { datos: d, error, cargando } = useDatos<DatosRenta>(libroId ? `/api/renta?libro=${encodeURIComponent(libroId)}&anio=${anio}` : null);
  const enlace = `/api/renta/excel?libro=${encodeURIComponent(libroId)}&anio=${anio}`;

  return (
    <div>
      <Subencabezado titulo="Renta y Excel" alVolver={alVolver} />
      <ChipsLibro valor={libroId} alCambiar={(id) => id && setLibroId(id)} conTodos={false} className="mb-3" />
      <div className="flex items-center justify-center gap-2 mb-4">
        <button onClick={() => setAnio((a) => a - 1)} className="w-10 h-10 rounded-full flex items-center justify-center txt-2" aria-label="Año anterior"><Icono nombre="chevron-left" /></button>
        <span className="t-seccion font-semibold txt w-20 text-center">{anio}</span>
        <button onClick={() => setAnio((a) => a + 1)} className="w-10 h-10 rounded-full flex items-center justify-center txt-2" aria-label="Año siguiente"><Icono nombre="chevron-right" /></button>
      </div>

      {error && <ErrorCarga texto={error} />}
      {cargando && !error && <Cargando />}
      {d && (
        <>
          <Tarjeta className="mb-4">
            <p className="t-nota font-medium txt-2">{d.libro} · {d.anio}</p>
            <div className="space-y-2 mt-3">
              <Linea texto="Ingresos del año" valor={d.totalIngresos} fuerte />
              <Linea texto="Gastos deducibles" valor={d.totalDeducibles} />
              <Linea texto="Otros gastos" valor={d.totalNoDeducibles} />
              {d.gastosSinDetalle > 0 && <Linea texto="Gastos del Excel (sin detalle)" valor={d.gastosSinDetalle} />}
              <div className="borde border-t pt-2">
                <Linea texto="Ingresos menos deducibles" valor={d.totalIngresos - d.totalDeducibles} fuerte />
              </div>
            </div>
            {d.deduciblesSinRecibo > 0 && (
              <p className="t-nota text-amber-600 dark:text-amber-500 mt-3 flex gap-1.5">
                <Icono nombre="triangle-alert" size={14} className="shrink-0 mt-0.5" />
                {d.deduciblesSinRecibo} gasto{d.deduciblesSinRecibo === 1 ? '' : 's'} deducible{d.deduciblesSinRecibo === 1 ? '' : 's'} sin foto del recibo. Ábrelos en Movimientos y agrégale la foto.
              </p>
            )}
            {d.mesesDelExcel.length > 0 && (
              <p className="t-nota txt-3 mt-2">
                {d.mesesDelExcel.map((p) => mayusculaInicial(nombreMes(p, false))).join(', ')} vienen del Excel, sin detalle por categoría.
              </p>
            )}
          </Tarjeta>

          <a href={enlace} download className="block mb-5">
            <Boton className="w-full min-h-12 pointer-events-none" tabIndex={-1}>
              <Icono nombre="download" size={18} /> Bajar el Excel de {d.libro} {d.anio}
            </Boton>
          </a>

          {d.porCategoria.length > 0 && (
            <section className="mb-5">
              <h2 className="t-nota font-semibold uppercase tracking-wide txt-3 px-1 mb-1.5">Por categoría</h2>
              <Tarjeta className="py-1 px-4">
                <div className="divide-y divide-[var(--borde)]">
                  {d.porCategoria.map((c) => (
                    <div key={c.categoria} className="flex items-center gap-3 py-2.5">
                      <div className="flex-1 min-w-0">
                        <p className="t-fila txt truncate">{c.categoria}</p>
                        <p className="t-nota txt-3">{c.grupo}{c.deducible ? ` · deducible · ${c.conRecibo}/${c.cantidad} con recibo` : ''}</p>
                      </div>
                      <Dinero c={c.total} className={cn('t-fila font-semibold', c.deducible ? 'text-marca-600 dark:text-marca-500' : 'txt')} />
                    </div>
                  ))}
                </div>
              </Tarjeta>
            </section>
          )}

          <p className="t-nota txt-3 text-center px-4">
            Esto es una ayuda para el contador. Qué es deducible se decide en Cuentas y categorías. Nada se envía a la DGI.
          </p>
        </>
      )}
    </div>
  );
}

function Linea({ texto, valor, fuerte }: { texto: string; valor: number; fuerte?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className={cn('t-fila', fuerte ? 'txt font-semibold' : 'txt-2')}>{texto}</span>
      <Dinero c={valor} className={cn('t-fila', fuerte ? 'txt font-bold' : 'txt')} />
    </div>
  );
}

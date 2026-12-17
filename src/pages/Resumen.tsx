/**
 * Resumen: cómo va cada cuenta y todas juntas, por mes o por año.
 *
 * - Mes: entró, salió, ganancia y banco, contra el mes anterior.
 * - A dónde va cada dólar: gastos por categoría.
 * - Pagos fijos nuevos, cambiados o cancelados.
 * - Cerrar el mes (solo el dueño): saldo del banco por cuenta, diezmo y generosidad.
 * - Año: los doce meses en una tabla.
 */

import { useMemo, useState } from 'react';
import { hoyPanama, nombreMes, periodoDe, porcentaje } from '@shared/quincena';
import { montoPlano, parseMonto } from '@shared/money';
import type { Cierre, FilaResumen, Libro } from '@shared/tipos';
import { CASA, duenoDe } from '@shared/cuentas';
import { post } from '../api/client.ts';
import { useApp, useDatos } from '../store/app.tsx';
import {
  Cargando, ChipsLibro, Dinero, Encabezado, ErrorCarga, PuntoLibro, Seccion, Segmentado, SelectorMes, Variacion, dinero,
  soloMovido,
} from '../components/comunes.tsx';
import { Barra, Boton, Campo, Hoja, Icono, Tarjeta } from '../components/ui/base.tsx';
import { useConfirmar } from '../components/ui/confirmar.tsx';
import { cn, mayusculaInicial } from '../lib/utils.ts';

interface DatosMes {
  periodo: string;
  libros: Libro[];
  filas: FilaResumen[];
  anterior: FilaResumen[];
  cerrado: boolean;
  cierres: Cierre[];
  categorias: { libroId: string; categoriaId: string | null; total: number }[];
  /** Lo que salió de cada cuenta para los dueños desde enero hasta este mes. */
  retirosAnio?: { libroId: string; total: number }[];
  suscripciones: { tipo: 'crear' | 'cambiar' | 'cancelar'; detalle: string; libroId: string | null; creadoEn: number }[];
}

interface DatosAnio {
  anio: number;
  libros: Libro[];
  filas: FilaResumen[];
}

export function Resumen({ alIr, cierreAbierto, alCerrarCierre }: {
  alIr: (destino: 'renta') => void;
  /** Inicio puede pedir abrir directo la hoja de cierre del mes anterior. */
  cierreAbierto: boolean;
  alCerrarCierre: () => void;
}) {
  const [vista, setVista] = useState<'mes' | 'anio'>('mes');
  const { libroActivo, setLibroActivo } = useApp();

  return (
    <div>
      <Encabezado titulo="Resumen" accion={vista === 'mes' ? <SelectorMes /> : undefined} />
      <Segmentado
        opciones={[{ valor: 'mes', etiqueta: 'Mes' }, { valor: 'anio', etiqueta: 'Año' }]}
        valor={vista}
        alCambiar={setVista}
        className="mb-3"
      />
      <ChipsLibro valor={libroActivo} alCambiar={setLibroActivo} className="mb-4" />
      {vista === 'mes'
        ? <VistaMes alIr={alIr} cierreAbierto={cierreAbierto} alCerrarCierre={alCerrarCierre} />
        : <VistaAnio />}
    </div>
  );
}

// --- Mes -----------------------------------------------------------------------

function VistaMes({ alIr, cierreAbierto, alCerrarCierre }: {
  alIr: (destino: 'renta') => void; cierreAbierto: boolean; alCerrarCierre: () => void;
}) {
  const { periodo, libroActivo, libro, categoria, esDueno, avisar, tocar } = useApp();
  const confirmar = useConfirmar();
  const { datos: d, error, cargando } = useDatos<DatosMes>(`/api/resumen?periodo=${periodo}`);
  const [cerrando, setCerrando] = useState(false);

  if (error) return <ErrorCarga texto={error} />;
  if (cargando || !d) return <Cargando />;

  const delLibro = <T extends { libroId: string | null }>(xs: T[]) => (libroActivo ? xs.filter((x) => x.libroId === libroActivo) : xs);
  const filas = delLibro(d.filas);
  const anterior = delLibro(d.anterior);
  const suma = (xs: FilaResumen[], k: 'ingresos' | 'gastos' | 'ganancia') => xs.reduce((s, f) => s + f[k], 0);
  const ingresos = suma(filas, 'ingresos');
  const gastos = suma(filas, 'gastos');
  const conCapital = filas.filter((f) => f.capital !== null);
  const capital = conCapital.reduce((s, f) => s + (f.capital ?? 0), 0);
  const capitalAnt = anterior.filter((f) => f.capital !== null).reduce((s, f) => s + (f.capital ?? 0), 0);

  const categorias = delLibro(d.categorias);
  const totalCat = categorias.reduce((s, c) => s + c.total, 0);
  const mayor = categorias[0]?.total ?? 0;
  const esActualOPasado = d.periodo <= periodoDe(hoyPanama());

  async function reabrir() {
    const ok = await confirmar({
      titulo: `¿Reabrir ${nombreMes(d!.periodo)}?`,
      detalle: 'Se podrán volver a cambiar sus movimientos. Al cerrarlo de nuevo se piden otra vez los saldos del banco.',
      confirmar: 'Reabrir',
    });
    if (!ok) return;
    try {
      await post(`/api/cierres/${d!.periodo}/reabrir`);
      avisar(`${mayusculaInicial(nombreMes(d!.periodo))} quedó abierto`);
      tocar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo', 'error');
    }
  }

  return (
    <div className="lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
      <div className="lg:col-span-7">
      {/* Totales */}
      <Tarjeta className="mb-4 lg:mb-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="t-nota font-medium txt-2">Ganancia</p>
            <p className={cn('t-cifra font-bold tabular tracking-tight', ingresos - gastos < 0 ? 'text-red-500' : 'txt')}>
              {dinero(ingresos - gastos)}
            </p>
            <Variacion actual={ingresos - gastos} anterior={suma(anterior, 'ingresos') - suma(anterior, 'gastos')} />
          </div>
          {d.cerrado && (
            <span className="inline-flex items-center gap-1 t-nota font-medium txt-2 superficie-2 rounded-full px-2.5 py-1">
              <Icono nombre="lock" size={13} /> Cerrado
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2 mt-4">
          <Cifra titulo="Entró" valor={ingresos} anterior={suma(anterior, 'ingresos')} tono="marca" />
          <Cifra titulo="Salió" valor={gastos} anterior={suma(anterior, 'gastos')} alReves />
          {conCapital.length > 0
            ? <Cifra titulo={conCapital.some((f) => f.capitalEstimado) ? 'Banco (est.)' : 'Banco'} valor={capital} anterior={capitalAnt} />
            : <div />}
        </div>
      </Tarjeta>

      <RetirosDelMes d={d} />

      {/* Por libro */}
      {!libroActivo && d.filas.length > 1 && (
        <Seccion titulo="Por cuenta">
          <div className="space-y-2 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-3">
            {d.filas.map((f) => {
              const l = libro(f.libroId);
              const ant = d.anterior.find((x) => x.libroId === f.libroId);
              return (
                <Tarjeta key={f.libroId} className="p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <PuntoLibro libro={l} size={10} />
                    <span className="t-fila font-semibold txt flex-1">{l?.nombre}</span>
                    <Dinero c={f.ganancia} className={cn('t-fila font-bold', f.ganancia < 0 ? 'text-red-500' : 'txt')} />
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 t-nota txt-2">
                    <span>Entró <Dinero c={f.ingresos} className="txt font-medium" /></span>
                    <span>Salió <Dinero c={f.gastos} className="txt font-medium" /></span>
                    {soloMovido(f) !== 0 && (
                      <span>Movido <Dinero c={soloMovido(f)} signo className="txt font-medium" /></span>
                    )}
                    {(f.retiros ?? 0) > 0 && (
                      <span className="text-amber-700 dark:text-amber-400">Retiros <Dinero c={-f.retiros} signo className="font-medium" /></span>
                    )}
                    {(f.aportes ?? 0) > 0 && (
                      <span>Aportes <Dinero c={f.aportes} signo className="txt font-medium" /></span>
                    )}
                    {f.capital !== null && (
                      <span>Banco <Dinero c={f.capital} className="txt font-medium" />{f.capitalEstimado ? ' (est.)' : ''}</span>
                    )}
                  </div>
                  {ant && <div className="mt-1"><Variacion actual={f.ganancia} anterior={ant.ganancia} /></div>}
                </Tarjeta>
              );
            })}
          </div>
        </Seccion>
      )}

      </div>

      <div className="lg:col-span-5">
      {/* A dónde va cada dólar */}
      <Seccion titulo="A dónde va cada dólar">
        <Tarjeta className="p-4">
          {categorias.length === 0 ? (
            <p className="t-fila txt-3 text-center py-3">
              {d.cerrado && filas.some((f) => f.origen === 'cierre') ? 'Este mes viene del Excel, sin detalle por categoría.' : 'Todavía no hay gastos este mes.'}
            </p>
          ) : (
            <div className="space-y-3">
              {categorias.slice(0, 12).map((c) => {
                const cat = categoria(c.categoriaId);
                const l = libro(c.libroId);
                const deCada = ingresos > 0 ? Math.round((c.total / ingresos) * 100) : null;
                return (
                  <div key={c.libroId + (c.categoriaId ?? '')}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="t-fila txt flex-1 truncate">
                        {cat?.nombre ?? 'Sin categoría'}
                        {!libroActivo && <span className="t-nota txt-3"> · {l?.nombre}</span>}
                      </span>
                      <Dinero c={c.total} className="t-fila font-semibold txt" />
                    </div>
                    <Barra ratio={mayor > 0 ? c.total / mayor : 0} color={l?.color} fina />
                    <p className="t-nota txt-3 mt-0.5">
                      {deCada !== null ? `${deCada}¢ de cada dólar que entra` : `${Math.round((c.total / totalCat) * 100)} % del gasto`}
                    </p>
                  </div>
                );
              })}
              {ingresos > 0 && (
                <p className="t-fila txt-2 pt-2 borde border-t">
                  Queda {ingresos - gastos >= 0 ? <strong className="txt">{Math.round(((ingresos - gastos) / ingresos) * 100)}¢</strong> : <strong className="text-red-500">nada</strong>} de cada dólar.
                </p>
              )}
            </div>
          )}
        </Tarjeta>
      </Seccion>

      {/* Suscripciones */}
      {delLibro(d.suscripciones).length > 0 && (
        <Seccion titulo="Pagos fijos que cambiaron">
          <Tarjeta className="py-1.5 px-4">
            <div className="divide-y divide-[var(--borde)]">
              {delLibro(d.suscripciones).map((s) => (
                <div key={s.creadoEn + s.detalle} className="flex items-start gap-3 py-2.5">
                  <span className={cn(
                    't-nota font-semibold rounded-full px-2 py-0.5 shrink-0 mt-0.5',
                    s.tipo === 'crear' && 'bg-marca-600/12 text-marca-700 dark:text-marca-100',
                    s.tipo === 'cambiar' && 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
                    s.tipo === 'cancelar' && 'superficie-2 txt-2',
                  )}>
                    {s.tipo === 'crear' ? 'Nuevo' : s.tipo === 'cambiar' ? 'Cambió' : 'Cancelado'}
                  </span>
                  <span className="t-fila txt-2">{s.detalle}</span>
                </div>
              ))}
            </div>
          </Tarjeta>
        </Seccion>
      )}

      {/* Cierre */}
      {d.cerrado && d.cierres.length > 0 && (
        <Seccion titulo="Cierre del mes">
          <Tarjeta className="py-1.5 px-4">
            <div className="divide-y divide-[var(--borde)]">
              {delLibro(d.cierres)
                .sort((a, b) => (libro(a.libroId)?.orden ?? 0) - (libro(b.libroId)?.orden ?? 0))
                .map((c) => (
                <div key={c.libroId} className="py-2.5">
                  <div className="flex items-center gap-2">
                    <PuntoLibro libro={libro(c.libroId)} size={9} />
                    <span className="t-fila font-medium txt flex-1">{libro(c.libroId)?.nombre}</span>
                    <span className="t-nota txt-3">{c.origen === 'importado' ? 'del Excel' : 'cerrado en la app'}</span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 t-nota txt-2 mt-0.5">
                    <span>Banco <Dinero c={c.capital} className="txt font-medium" /></span>
                    {c.diezmo > 0 && <span>Diezmo <Dinero c={c.diezmo} className="txt font-medium" /></span>}
                    {c.generosidad > 0 && <span>Generosidad <Dinero c={c.generosidad} className="txt font-medium" /></span>}
                  </div>
                </div>
              ))}
            </div>
          </Tarjeta>
        </Seccion>
      )}

      <div className="space-y-2 mb-6">
        {esDueno && !d.cerrado && esActualOPasado && (
          <Boton className="w-full min-h-12" onClick={() => setCerrando(true)}>
            <Icono nombre="calendar-check" size={18} /> Cerrar {nombreMes(d.periodo, false)}
          </Boton>
        )}
        {esDueno && d.cerrado && (
          <Boton variante="secundario" className="w-full" onClick={() => void reabrir()}>
            <Icono nombre="lock-open" size={17} /> Reabrir {nombreMes(d.periodo, false)}
          </Boton>
        )}
        <Boton variante="secundario" className="w-full" onClick={() => alIr('renta')}>
          <Icono nombre="file-spreadsheet" size={17} /> Renta y Excel del año
        </Boton>
      </div>

      </div>

      <HojaCierre abierta={cerrando || (cierreAbierto && esDueno && !d.cerrado)} d={d} alCerrar={() => { setCerrando(false); alCerrarCierre(); }} />
    </div>
  );
}

function Cifra({ titulo, valor, anterior, tono, alReves }: {
  titulo: string; valor: number; anterior: number; tono?: 'marca'; alReves?: boolean;
}) {
  const dif = valor - anterior;
  const bueno = alReves ? dif < 0 : dif > 0;
  return (
    <div className="superficie-2 rounded-2xl px-2.5 py-2 min-w-0">
      <p className="t-nota txt-3">{titulo}</p>
      <Dinero c={valor} className={cn('t-fila font-semibold block truncate', tono === 'marca' ? 'text-marca-600 dark:text-marca-500' : 'txt')} />
      {anterior !== 0 && dif !== 0 && (
        <p className={cn('t-nota tabular', bueno ? 'text-marca-600 dark:text-marca-500' : 'text-amber-600 dark:text-amber-500')}>
          {dif > 0 ? '▲' : '▼'} {dinero(Math.abs(dif))}
        </p>
      )}
    </div>
  );
}

/** Cerrar el mes: el saldo del banco de cada cuenta, y listo. */
function HojaCierre({ abierta, d, alCerrar }: { abierta: boolean; d: DatosMes; alCerrar: () => void }) {
  const { avisar, tocar, setPeriodo } = useApp();
  const libros = d.libros.filter((l) => !l.archivado);
  const [saldos, setSaldos] = useState<Record<string, string>>({});
  const [para, setPara] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (abierta && para !== d.periodo) {
    setPara(d.periodo);
    // Vacío a propósito: el saldo tiene que salir del banco, no del cálculo.
    setSaldos({});
  }

  const valores = useMemo(
    () => Object.fromEntries(libros.map((l) => [l.id, parseMonto(saldos[l.id] ?? '')])),
    [libros, saldos],
  );
  const completo = libros.every((l) => valores[l.id] !== null && valores[l.id] !== undefined);

  async function cerrar() {
    setEnviando(true);
    try {
      const r = await post<{ siguiente: string }>('/api/cierres', { periodo: d.periodo, capitales: valores });
      avisar(`${mayusculaInicial(nombreMes(d.periodo, false))} cerrado. ${mayusculaInicial(nombreMes(r.siguiente, false))} ya está abierto.`);
      setPara(null);
      alCerrar();
      setPeriodo(r.siguiente);
      tocar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo cerrar', 'error');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Hoja
      abierta={abierta}
      alCerrar={alCerrar}
      titulo={`Cerrar ${nombreMes(d.periodo)}`}
      pie={
        <Boton className="w-full min-h-12" disabled={!completo || enviando} onClick={() => void cerrar()}>
          {enviando ? 'Cerrando…' : 'Cerrar el mes'}
        </Boton>
      }
    >
      <p className="t-fila txt-2 mb-4">
        Escribe cuánto hay en el banco de cada cuenta hoy. Con eso queda guardado el mes y se abre el siguiente con sus pagos fijos.
      </p>
      <div className="space-y-4">
        {libros.map((l) => {
          const f = d.filas.find((x) => x.libroId === l.id);
          const capital = valores[l.id] ?? 0;
          const diezmo = l.diezmoBase === 'ingresos' ? porcentaje(f?.ingresos ?? 0, l.diezmoBp)
            : l.diezmoBase === 'capital' ? porcentaje(capital ?? 0, l.diezmoBp) : 0;
          const generosidad = porcentaje(f?.ingresos ?? 0, l.generosidadBp);
          return (
            <div key={l.id} className="superficie-2 rounded-2xl p-3.5">
              <div className="flex items-center gap-2 mb-1">
                <PuntoLibro libro={l} size={10} />
                <span className="t-fila font-semibold txt flex-1">{l.nombre}</span>
                <span className="t-nota txt-2">ganancia <Dinero c={f?.ganancia ?? 0} className="font-semibold txt" /></span>
              </div>
              <p className="t-nota txt-3 mb-2">
                Entró {dinero(f?.ingresos ?? 0)} · salió {dinero(f?.gastos ?? 0)}
                {(f?.traspasos ?? 0) !== 0 && <> · movido {dinero(f!.traspasos, true)}</>}
                {(f?.retiros ?? 0) > 0 && <> (retiros −{dinero(f!.retiros)})</>}
              </p>
              <Campo
                etiqueta="Saldo en el banco hoy"
                inputMode="decimal"
                placeholder="Lo que dice el banco"
                value={saldos[l.id] ?? ''}
                onChange={(e) => setSaldos((s) => ({ ...s, [l.id]: e.target.value }))}
              />
              {f?.capital != null && (
                <p className="t-nota txt-3 mt-1.5 flex items-center gap-2">
                  Según la app serían {dinero(f.capital)}
                  {(saldos[l.id] ?? '') === '' && (
                    <button
                      type="button"
                      onClick={() => setSaldos((s) => ({ ...s, [l.id]: montoPlano(f.capital!) }))}
                      className="font-semibold text-marca-600 dark:text-marca-500 min-h-8"
                    >
                      usar
                    </button>
                  )}
                </p>
              )}
              {(diezmo > 0 || generosidad > 0) && (
                <p className="t-nota txt-2 mt-2">
                  {diezmo > 0 && <>Diezmo ({l.diezmoBp / 100} % {l.diezmoBase === 'capital' ? 'del banco' : 'de lo que entró'}): <strong className="txt">{dinero(diezmo)}</strong></>}
                  {diezmo > 0 && generosidad > 0 && ' · '}
                  {generosidad > 0 && <>Generosidad ({l.generosidadBp / 100} %): <strong className="txt">{dinero(generosidad)}</strong></>}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </Hoja>
  );
}

// --- Retiros de los dueños ---------------------------------------------------------

/**
 * Cuánto sacaron los dueños de cada negocio en el mes y en lo que va del año.
 * Sale de lo movido de un negocio (o de un ahorro suyo) a una cuenta de la
 * casa. No es gasto: no baja la ganancia, pero sí la caja del negocio.
 */
function RetirosDelMes({ d }: { d: DatosMes }) {
  const { libro, libroActivo } = useApp();
  // De cada cuenta a su negocio dueño: lo de "Ahorro Baby Caleb" es de Baby Caleb.
  const negocioDe = (id: string) => {
    const l = libro(id);
    const dueno = l ? duenoDe(l) : id;
    return dueno === CASA ? id : dueno;
  };
  const porNegocio = new Map<string, { mes: number; anio: number }>();
  const sumar = (id: string, k: 'mes' | 'anio', v: number) => {
    if (v <= 0) return;
    const n = negocioDe(id);
    if (libroActivo && n !== libroActivo && id !== libroActivo) return;
    const t = porNegocio.get(n) ?? { mes: 0, anio: 0 };
    t[k] += v;
    porNegocio.set(n, t);
  };
  for (const f of d.filas) sumar(f.libroId, 'mes', f.retiros ?? 0);
  for (const r of d.retirosAnio ?? []) sumar(r.libroId, 'anio', r.total);
  const filas = [...porNegocio.entries()]
    .sort((a, b) => (libro(a[0])?.orden ?? 0) - (libro(b[0])?.orden ?? 0));
  if (filas.length === 0) return null;
  const anio = d.periodo.slice(0, 4);

  return (
    <Seccion titulo="Retiros de los dueños">
      <Tarjeta className="py-1.5 px-4">
        <div className="divide-y divide-[var(--borde)]">
          {filas.map(([id, t]) => {
            const l = libro(id);
            return (
              <div key={id} className="flex items-center gap-3 py-2.5">
                <PuntoLibro libro={l} size={10} />
                <div className="flex-1 min-w-0">
                  <p className="t-fila font-medium txt truncate">{l?.nombre ?? 'Otro negocio'}</p>
                  <p className="t-nota txt-3">En {anio}: <Dinero c={t.anio} className="txt-2 font-medium" /></p>
                </div>
                <div className="text-right">
                  <Dinero c={t.mes} className="t-fila font-semibold txt" />
                  <p className="t-nota txt-3">este mes</p>
                </div>
              </div>
            );
          })}
        </div>
        <p className="t-nota txt-3 pt-1 pb-2 flex gap-1.5">
          <Icono nombre="hand-coins" size={14} className="shrink-0 mt-0.5" />
          Plata que salió de un negocio para ustedes. No es gasto ni baja la ganancia, pero sí la caja del negocio.
        </p>
      </Tarjeta>
    </Seccion>
  );
}

// --- Año -----------------------------------------------------------------------

function VistaAnio() {
  const { periodo, libroActivo, libro } = useApp();
  const [anio, setAnio] = useState(() => Number(periodo.slice(0, 4)));
  const { datos: d, error, cargando } = useDatos<DatosAnio>(`/api/resumen/anio?anio=${anio}`);

  const meses = useMemo(() => {
    if (!d) return [];
    return Array.from({ length: 12 }, (_, i) => {
      const per = `${d.anio}-${String(i + 1).padStart(2, '0')}`;
      const filas = d.filas.filter((f) => f.periodo === per && (!libroActivo || f.libroId === libroActivo));
      return {
        per,
        ingresos: filas.reduce((s, f) => s + f.ingresos, 0),
        gastos: filas.reduce((s, f) => s + f.gastos, 0),
        cerrado: filas.length > 0 && filas.every((f) => f.cerrado),
        conCapital: filas.filter((f) => f.capital !== null),
      };
    });
  }, [d, libroActivo]);

  const selector = (
    <div className="flex items-center justify-center gap-2 mb-4">
      <button onClick={() => setAnio((a) => a - 1)} className="w-10 h-10 rounded-full flex items-center justify-center txt-2" aria-label="Año anterior">
        <Icono nombre="chevron-left" />
      </button>
      <span className="t-seccion font-semibold txt w-20 text-center">{anio}</span>
      <button onClick={() => setAnio((a) => a + 1)} className="w-10 h-10 rounded-full flex items-center justify-center txt-2" aria-label="Año siguiente">
        <Icono nombre="chevron-right" />
      </button>
    </div>
  );

  if (error) return <>{selector}<ErrorCarga texto={error} /></>;
  if (cargando || !d) return <>{selector}<Cargando /></>;

  const ingresos = meses.reduce((s, m) => s + m.ingresos, 0);
  const gastos = meses.reduce((s, m) => s + m.gastos, 0);
  const retiros = d.filas
    .filter((f) => !libroActivo || f.libroId === libroActivo)
    .reduce((s, f) => s + (f.retiros ?? 0), 0);
  const tope = Math.max(1, ...meses.map((m) => Math.max(m.ingresos, m.gastos)));
  const conDatos = meses.filter((m) => m.ingresos > 0 || m.gastos > 0);

  return (
    <>
      {selector}
      <Tarjeta className="mb-4">
        <p className="t-nota font-medium txt-2">{libroActivo ? libro(libroActivo)?.nombre : 'Todas las cuentas'} · {anio}</p>
        <p className={cn('t-cifra font-bold tabular tracking-tight', ingresos - gastos < 0 ? 'text-red-500' : 'txt')}>{dinero(ingresos - gastos)}</p>
        <p className="t-fila txt-2">
          Entró <Dinero c={ingresos} className="font-semibold text-marca-600 dark:text-marca-500" /> · salió <Dinero c={gastos} className="font-semibold txt" />
        </p>
        {conDatos.length > 0 && (
          <p className="t-nota txt-3 mt-1">Promedio por mes con datos: ganancia {dinero(Math.round((ingresos - gastos) / conDatos.length))}</p>
        )}
        {retiros > 0 && (
          <p className="t-nota mt-1 flex items-center gap-1 text-amber-700 dark:text-amber-400">
            <Icono nombre="hand-coins" size={13} /> Retiros de los dueños en el año: <strong className="font-semibold">{dinero(retiros)}</strong>
          </p>
        )}
      </Tarjeta>

      <Tarjeta className="py-2 px-4">
        <div className="divide-y divide-[var(--borde)]">
          {meses.map((m) => {
            const vacio = m.ingresos === 0 && m.gastos === 0;
            return (
              <div key={m.per} className={cn('py-2.5', vacio && 'opacity-45')}>
                <div className="flex items-center gap-2">
                  <span className="t-fila txt w-24 shrink-0">
                    {mayusculaInicial(nombreMes(m.per, false))}
                    {m.cerrado && <Icono nombre="lock" size={11} className="inline ml-1 txt-3 -mt-0.5" />}
                  </span>
                  <div className="flex-1 space-y-1">
                    <div className="h-1.5 rounded-full bg-marca-500" style={{ width: `${(m.ingresos / tope) * 100}%` }} />
                    <div className="h-1.5 rounded-full bg-gray-400 dark:bg-gray-500" style={{ width: `${(m.gastos / tope) * 100}%` }} />
                  </div>
                  <Dinero c={m.ingresos - m.gastos} className={cn('t-fila font-semibold w-20 text-right shrink-0', m.ingresos - m.gastos < 0 ? 'text-red-500' : 'txt')} />
                </div>
              </div>
            );
          })}
        </div>
        <p className="t-nota txt-3 py-2 flex items-center gap-3">
          <span className="inline-flex items-center gap-1"><span className="w-3 h-1.5 rounded-full bg-marca-500" /> entró</span>
          <span className="inline-flex items-center gap-1"><span className="w-3 h-1.5 rounded-full bg-gray-400" /> salió</span>
        </p>
      </Tarjeta>
    </>
  );
}

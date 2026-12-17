/**
 * Inicio: lo importante del mes, apenas se abre la app.
 *
 * 1. Cuánto entró, cuánto salió y cuánto queda (por cuenta o todas juntas).
 * 2. Esta quincena: qué hay que pagar y qué falta cobrar, con "Listo".
 * 3. Avisos: un mes sin cerrar, un gasto que se repite y no es fijo.
 * 4. Lo último que se registró.
 */

import { useMemo, useState } from 'react';
import { hoyPanama, nombreMes, periodoDe, quincenaDe, fechaCorta } from '@shared/quincena';
import { parseMonto, montoPlano } from '@shared/money';
import type { AjusteSaldo, FilaResumen, Movimiento, Pago, Traspaso } from '@shared/tipos';
import { post } from '../api/client.ts';
import { FRASE_CLASE } from '@shared/cuentas';
import { useApp, useDatos } from '../store/app.tsx';
import {
  Cargando, ChipsLibro, Dinero, ErrorCarga, FilaMovimiento, FilaTraspaso, mezclar, PuntoLibro, Seccion, Segmentado, SelectorMes, Variacion, claseEntre, dinero, EtiquetaClase, soloMovido,
} from '../components/comunes.tsx';
import { Barra, Boton, Campo, Ficha, Hoja, Icono, Tarjeta } from '../components/ui/base.tsx';
import { HojaSaldo } from '../components/HojaSaldo.tsx';
import { cn, mayusculaInicial, vibrar } from '../lib/utils.ts';

interface DatosInicio {
  periodo: string;
  filas: FilaResumen[];
  anterior: FilaResumen[];
  cerrado: boolean;
  pagos: Pago[];
  atrasados: Pago[];
  recientes: Movimiento[];
  traspasosRecientes?: Traspaso[];
  repetidos: { libroId: string; categoriaId: string | null; nota: string; monto: number }[];
  anteriorSinCerrar: string | null;
  ajustes: AjusteSaldo[];
}

export function Inicio({ alEditar, alEditarTraspaso, alIr, alNuevaCuenta }: {
  alEditar: (m: Movimiento) => void;
  alEditarTraspaso: (t: Traspaso) => void;
  alIr: (destino: 'movimientos' | 'resumen' | 'cierre' | 'pagos') => void;
  alNuevaCuenta: () => void;
}) {
  const { periodo, libroActivo, setLibroActivo, libro, base } = useApp();
  const { datos, error, cargando } = useDatos<DatosInicio>(`/api/inicio?periodo=${periodo}`);

  return (
    <div>
      <div className="flex items-center justify-between mb-2 lg:mb-3">
        <p className="t-fila txt-2 lg:hidden">Hola, {base?.yo.nombre}</p>
        <div className="hidden lg:block">
          <h1 className="text-[1.75rem] leading-9 font-bold txt tracking-tight">Hola, {base?.yo.nombre}</h1>
          <p className="t-fila txt-3">Así van tus cuentas este mes.</p>
        </div>
        <SelectorMes />
      </div>
      <ChipsLibro valor={libroActivo} alCambiar={setLibroActivo} className="mb-4 lg:mb-6" />

      {error && <ErrorCarga texto={error} />}
      {cargando && !error && <Cargando />}
      {datos && (
        <Contenido
          d={datos} libroActivo={libroActivo} alEditar={alEditar} alEditarTraspaso={alEditarTraspaso} alIr={alIr}
          alNuevaCuenta={alNuevaCuenta}
          nombreLibro={(id) => libro(id)?.nombre ?? ''}
        />
      )}
    </div>
  );
}

function Contenido({ d, libroActivo, alEditar, alEditarTraspaso, alIr, alNuevaCuenta, nombreLibro }: {
  d: DatosInicio;
  libroActivo: string | null;
  alEditar: (m: Movimiento) => void;
  alEditarTraspaso: (t: Traspaso) => void;
  alIr: (destino: 'movimientos' | 'resumen' | 'cierre' | 'pagos') => void;
  alNuevaCuenta: () => void;
  nombreLibro: (id: string) => string;
}) {
  const { libro, setLibroActivo, esDueno } = useApp();
  const delLibro = <T extends { libroId: string }>(xs: T[]) => (libroActivo ? xs.filter((x) => x.libroId === libroActivo) : xs);
  const filas = delLibro(d.filas);
  const anterior = delLibro(d.anterior);
  const suma = (xs: FilaResumen[], k: 'ingresos' | 'gastos') => xs.reduce((s, f) => s + f[k], 0);
  const ingresos = suma(filas, 'ingresos');
  const gastos = suma(filas, 'gastos');
  const ganancia = ingresos - gastos;
  const gananciaAnt = suma(anterior, 'ingresos') - suma(anterior, 'gastos');
  const plan = filas.reduce((s, f) => ({ i: s.i + f.plan.ingresos, g: s.g + f.plan.gastos }), { i: 0, g: 0 });
  const conCapital = filas.filter((f) => f.capital !== null);
  const capital = conCapital.reduce((s, f) => s + (f.capital ?? 0), 0);
  const estimado = conCapital.some((f) => f.capitalEstimado);
  // Ajustar el saldo: el dueño, en el mes de hoy y si no está cerrado.
  const hoy = hoyPanama();
  const puedeAjustar = esDueno && d.periodo === periodoDe(hoy) && !d.cerrado;
  const [ajustando, setAjustando] = useState(false);
  const librosSaldo = d.filas.map((f) => libro(f.libroId)).filter((l) => l && !l.archivado)
    .filter((l) => !libroActivo || l!.id === libroActivo) as NonNullable<ReturnType<typeof libro>>[];
  const pendientesHastaHoy = delLibro([...d.atrasados, ...d.pagos])
    .filter((p) => p.estado === 'pendiente' && p.fecha <= hoy);
  // Lo último: movimientos y plata movida, mezclados.
  const traspasos = (d.traspasosRecientes ?? [])
    .filter((t) => !libroActivo || t.desdeLibroId === libroActivo || t.haciaLibroId === libroActivo);
  const ultimos = mezclar(delLibro(d.recientes), traspasos).slice(0, 6);

  return (
    <>
      {d.cerrado && (
        <div className="flex items-center gap-2 t-fila txt-2 superficie-2 rounded-2xl px-3.5 py-2.5 mb-4">
          <Icono nombre="lock" size={16} /> {mayusculaInicial(nombreMes(d.periodo))} está cerrado.
        </div>
      )}

      {/* Computadora: las cifras del mes en una fila, y una tarjeta por cuenta */}
      <PanelEscritorio
        ganancia={ganancia} gananciaAnt={gananciaAnt} ingresos={ingresos} gastos={gastos} plan={plan}
        capital={conCapital.length > 0 ? capital : null} estimado={estimado} cuentas={conCapital.length}
        titulo={libroActivo ? nombreLibro(libroActivo) : null}
        ahorro={!!libroActivo && libro(libroActivo)?.tipo === 'ahorro'}
        alAjustar={puedeAjustar ? () => setAjustando(true) : null}
      />
      {!libroActivo && (
        <Cuentas filas={d.filas} alNuevaCuenta={alNuevaCuenta} />
      )}

      {/* Lo del mes (celular) */}
      <Tarjeta className="mb-4 lg:hidden">
        <p className="t-nota font-medium txt-2">
          {libroActivo ? `Ganancia de ${nombreLibro(libroActivo)}` : 'Ganancia del mes, todas las cuentas'}
        </p>
        <p className={cn('t-cifra font-bold tabular tracking-tight mt-0.5', ganancia < 0 ? 'text-red-500' : 'txt')}>
          {dinero(ganancia)}
        </p>
        <Variacion actual={ganancia} anterior={gananciaAnt} />
        <div className="grid grid-cols-2 gap-3 mt-4">
          <div className="superficie-2 rounded-2xl px-3 py-2.5">
            <p className="t-nota txt-3 flex items-center gap-1"><Icono nombre="arrow-down-left" size={13} /> Entró</p>
            <Dinero c={ingresos} className="t-monto font-semibold text-marca-600 dark:text-marca-500" />
            {plan.i > 0 && <p className="t-nota txt-3">de {dinero(plan.i)} esperado</p>}
          </div>
          <div className="superficie-2 rounded-2xl px-3 py-2.5">
            <p className="t-nota txt-3 flex items-center gap-1"><Icono nombre="arrow-up-right" size={13} /> Salió</p>
            <Dinero c={gastos} className="t-monto font-semibold txt" />
            {plan.g > 0 && <p className="t-nota txt-3">de {dinero(plan.g)} planeado</p>}
          </div>
        </div>
        {(conCapital.length > 0 || puedeAjustar) && (
          <div className="t-fila txt-2 mt-3 flex items-center gap-1.5 min-h-9">
            <Icono nombre="landmark" size={15} className="txt-3" />
            {conCapital.length > 0 ? (
              <>
                {!libroActivo && d.filas.length > 1 ? 'Patrimonio' : 'En el banco'}: <Dinero c={capital} className="font-semibold txt" />
                {estimado && <span className="t-nota txt-3">(estimado)</span>}
              </>
            ) : (
              <span>¿Cuánto hay en el banco?</span>
            )}
            {puedeAjustar && (
              <button
                type="button"
                onClick={() => setAjustando(true)}
                className="ml-auto t-nota font-semibold text-marca-600 dark:text-marca-500 min-h-9 px-1 active:opacity-60"
              >
                Ajustar
              </button>
            )}
          </div>
        )}

        {/* Todas las cuentas: una fila por cuenta, para tocar y filtrar */}
        {!libroActivo && d.filas.length > 1 && (
          <div className="mt-4 pt-3 borde border-t space-y-1">
            {d.filas.map((f) => {
              const l = libro(f.libroId);
              // Una cuenta de ahorro se mira por lo guardado, no por la ganancia del mes.
              const ahorrado = l?.tipo === 'ahorro' && f.capital !== null ? f.capital : null;
              return (
                <button
                  key={f.libroId}
                  onClick={() => setLibroActivo(f.libroId)}
                  className="w-full flex items-center gap-2.5 min-h-10 active:opacity-60"
                >
                  <PuntoLibro libro={l} size={10} />
                  <span className="t-fila txt flex-1 text-left">{l?.nombre}</span>
                  {ahorrado !== null ? (
                    <>
                      <span className="t-nota txt-3">ahorrado</span>
                      <Dinero c={ahorrado} className="t-fila font-semibold w-20 text-right txt" />
                    </>
                  ) : (
                    <>
                      <span className="t-nota txt-3 tabular">
                        +{dinero(f.ingresos)} −{dinero(f.gastos)}
                        {soloMovido(f) !== 0 && <> · movido {dinero(soloMovido(f), true)}</>}
                        {(f.retiros ?? 0) > 0 && <> · <span className="text-amber-700 dark:text-amber-400">retiros −{dinero(f.retiros)}</span></>}
                        {(f.aportes ?? 0) > 0 && <> · aportes +{dinero(f.aportes)}</>}
                      </span>
                      <Dinero c={f.ganancia} className={cn('t-fila font-semibold w-20 text-right', f.ganancia < 0 ? 'text-red-500' : 'txt')} />
                    </>
                  )}
                </button>
              );
            })}
            {esDueno && (
              <button onClick={alNuevaCuenta} className="w-full flex items-center gap-2.5 min-h-10 t-fila text-marca-600 dark:text-marca-500 font-medium active:opacity-60">
                <Icono nombre="plus" size={14} /> Nueva cuenta
              </button>
            )}
          </div>
        )}
      </Tarjeta>

      {puedeAjustar && (
        <HojaSaldo
          abierta={ajustando}
          alCerrar={() => setAjustando(false)}
          libros={librosSaldo}
          filas={d.filas}
          ajustes={d.ajustes ?? []}
          pendientes={pendientesHastaHoy}
        />
      )}

      {/* Avisos */}
      {esDueno && d.anteriorSinCerrar && (
        <button onClick={() => alIr('cierre')} className="w-full text-left mb-4">
          <div className="flex items-center gap-3 rounded-2xl px-4 py-3 bg-amber-500/12 border border-amber-500/30">
            <Icono nombre="calendar-check" size={20} className="text-amber-600 dark:text-amber-500 shrink-0" />
            <div className="flex-1">
              <p className="t-fila font-semibold txt">{mayusculaInicial(nombreMes(d.anteriorSinCerrar))} no está cerrado</p>
              <p className="t-nota txt-2">Anota el saldo del banco y ciérralo. Toma un minuto.</p>
            </div>
            <Icono nombre="chevron-right" size={18} className="txt-3" />
          </div>
        </button>
      )}

      <Repetidos repetidos={delLibro(d.repetidos)} />

      <div className="lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
      <Quincena d={d} pagos={delLibro(d.pagos)} atrasados={delLibro(d.atrasados)} alIr={alIr} className="lg:col-span-7" />

      <Seccion
        className="lg:col-span-5"
        titulo="Lo último"
        accion={<button onClick={() => alIr('movimientos')} className="t-fila font-medium text-marca-600 dark:text-marca-500">Ver todo</button>}
      >
        <Tarjeta className="py-1.5 px-4">
          {ultimos.length === 0 ? (
            <p className="t-fila txt-3 py-4 text-center">Todavía no hay nada registrado. Toca + para empezar.</p>
          ) : (
            <div className="divide-y divide-[var(--borde)]">
              {ultimos.map((r) => (r.clase === 'mov'
                ? <FilaMovimiento key={r.m.id} m={r.m} onClick={() => alEditar(r.m)} mostrarLibro={!libroActivo} />
                : <FilaTraspaso key={r.t.id} t={r.t} onClick={() => alEditarTraspaso(r.t)} libroActivo={libroActivo} />))}
            </div>
          )}
        </Tarjeta>
      </Seccion>
      </div>
    </>
  );
}

// --- Computadora: cifras del mes y cuentas ---------------------------------------

const TIPO_CUENTA = { negocio: 'Negocio', hogar: 'Casa', ahorro: 'Ahorro' } as const;

function PanelEscritorio({ ganancia, gananciaAnt, ingresos, gastos, plan, capital, estimado, cuentas, titulo, ahorro, alAjustar }: {
  ganancia: number; gananciaAnt: number; ingresos: number; gastos: number; plan: { i: number; g: number };
  capital: number | null; estimado: boolean; cuentas: number; titulo: string | null; ahorro: boolean; alAjustar: (() => void) | null;
}) {
  return (
    <div className="hidden lg:grid grid-cols-4 gap-4 mb-6">
      {/* Patrimonio: lo más importante, en el color de la app */}
      <div className="rounded-3xl p-5 bg-marca-600 text-white shadow-[var(--shadow-tarjeta)] relative overflow-hidden">
        <div className="absolute -right-12 -top-14 w-36 h-36 rounded-full bg-white/10" aria-hidden />
        <p className="t-nota font-medium text-white/80 flex items-center gap-1.5">
          <Icono nombre="landmark" size={14} /> {titulo ? `${ahorro ? 'Ahorrado' : 'En el banco'} · ${titulo}` : 'Patrimonio'}
        </p>
        <p className="text-[2rem] leading-10 font-bold tabular tracking-tight mt-1">{capital !== null ? dinero(capital) : '—'}</p>
        <div className="flex items-center gap-2 mt-1 min-h-8">
          <p className="t-nota text-white/80 flex-1">
            {capital === null ? 'Anota cuánto hay en el banco' : `${titulo ? '' : `${cuentas} cuenta${cuentas === 1 ? '' : 's'}`}${estimado ? `${titulo ? '' : ' · '}estimado` : ''}`}
          </p>
          {alAjustar && (
            <button onClick={alAjustar} className="t-nota font-semibold rounded-full bg-white/20 hover:bg-white/30 px-3 min-h-8">
              Ajustar
            </button>
          )}
        </div>
      </div>
      <div className="rounded-3xl p-5 superficie borde border shadow-[var(--shadow-tarjeta)]">
        <p className="t-nota font-medium txt-2 flex items-center gap-1.5"><Icono nombre="trending-up" size={14} /> {ahorro ? 'Este mes' : 'Ganancia del mes'}</p>
        <p className={cn('text-[2rem] leading-10 font-bold tabular tracking-tight mt-1', ganancia < 0 ? 'text-red-500' : 'txt')}>{dinero(ganancia)}</p>
        <div className="mt-1 min-h-8 flex items-center"><Variacion actual={ganancia} anterior={gananciaAnt} /></div>
      </div>
      <CifraBarra titulo="Entró" icono="arrow-down-left" valor={ingresos} meta={plan.i} palabra="esperado" color="#10b981" tono="marca" />
      <CifraBarra titulo="Salió" icono="arrow-up-right" valor={gastos} meta={plan.g} palabra="planeado" color="#64748b" />
    </div>
  );
}

function CifraBarra({ titulo, icono, valor, meta, palabra, color, tono }: {
  titulo: string; icono: string; valor: number; meta: number; palabra: string; color: string; tono?: 'marca';
}) {
  return (
    <div className="rounded-3xl p-5 superficie borde border shadow-[var(--shadow-tarjeta)]">
      <p className="t-nota font-medium txt-2 flex items-center gap-1.5"><Icono nombre={icono} size={14} /> {titulo}</p>
      <p className={cn('text-[2rem] leading-10 font-bold tabular tracking-tight mt-1', tono === 'marca' ? 'text-marca-600 dark:text-marca-500' : 'txt')}>
        {dinero(valor)}
      </p>
      {meta > 0 ? (
        <div className="mt-2">
          <Barra ratio={valor / meta} color={color} />
          <p className="t-nota txt-3 mt-1.5 tabular">{Math.round((valor / meta) * 100)} % de {dinero(meta)} {palabra}</p>
        </div>
      ) : <div className="min-h-8" />}
    </div>
  );
}

function Cuentas({ filas, alNuevaCuenta }: { filas: FilaResumen[]; alNuevaCuenta: () => void }) {
  const { libro, setLibroActivo, esDueno } = useApp();
  const visibles = filas.filter((f) => libro(f.libroId) && !libro(f.libroId)!.archivado);
  const patrimonio = visibles.reduce((s, f) => s + Math.max(f.capital ?? 0, 0), 0);
  return (
    <section className="hidden lg:block mb-6">
      <div className="flex items-center justify-between mb-3 px-1 gap-4">
        <div className="flex items-baseline gap-3 min-w-0">
          <h2 className="t-seccion font-semibold txt">Tus cuentas</h2>
          <p className="t-nota txt-3 truncate">Toca una para verla sola</p>
        </div>
        {esDueno && (
          <button
            onClick={alNuevaCuenta}
            className="shrink-0 flex items-center gap-1.5 rounded-full px-4 py-2 t-nota font-semibold text-marca-600 dark:text-marca-500 bg-marca-500/15 hover:bg-marca-500/25 transition-colors"
          >
            <Icono nombre="plus" size={16} /> Nueva cuenta
          </button>
        )}
      </div>
      <div className="grid grid-cols-3 xl:grid-cols-4 gap-4">
        {visibles.map((f) => {
          const l = libro(f.libroId)!;
          const ahorro = l.tipo === 'ahorro';
          return (
            <button
              key={f.libroId}
              onClick={() => setLibroActivo(f.libroId)}
              className="flex flex-col text-left rounded-3xl p-5 superficie borde border shadow-[var(--shadow-tarjeta)] hover:-translate-y-0.5 hover:shadow-lg transition-all duration-150"
            >
              <div className="flex items-center gap-3">
                <Ficha color={l.color} icono={l.icono} size={40} />
                <div className="min-w-0">
                  <p className="t-fila font-semibold txt truncate">{l.nombre}</p>
                  <p className="t-nota txt-3 truncate">
                    {l.tipo === 'ahorro' ? (l.deLibroId ? `Ahorro de ${libro(l.deLibroId)?.nombre ?? 'un negocio'}` : 'Ahorro de nosotros') : TIPO_CUENTA[l.tipo]}
                  </p>
                </div>
              </div>
              <p className="t-nota txt-3 mt-4">{ahorro ? 'Ahorrado' : 'En el banco'}{f.capitalEstimado ? ' (estimado)' : ''}</p>
              <p className="text-2xl font-bold tabular tracking-tight txt">{f.capital !== null ? dinero(f.capital) : '—'}</p>
              {f.capital !== null && f.capital < 0 ? (
                <p className="t-nota text-red-500 mt-2">Va en negativo este mes</p>
              ) : patrimonio > 0 && f.capital !== null ? (
                <div className="mt-2">
                  <Barra ratio={Math.max(f.capital, 0) / patrimonio} color={l.color} fina />
                  <p className="t-nota txt-3 mt-1 tabular">{Math.round((Math.max(f.capital, 0) / patrimonio) * 100)} % del patrimonio</p>
                </div>
              ) : (
                <p className="t-nota txt-3 mt-2">Sin saldo anotado</p>
              )}
              <div className="flex-1 min-h-4" />
              <div className="pt-3 borde border-t flex items-center justify-between t-nota">
                <span className="txt-3">{ahorro ? 'Este mes' : 'Ganancia del mes'}</span>
                <span className={cn('font-semibold tabular', f.ganancia < 0 ? 'text-red-500' : 'txt')}>{dinero(f.ganancia, true)}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 t-nota txt-3 tabular whitespace-nowrap">
                <span className="flex items-center gap-0.5"><Icono nombre="arrow-down-left" size={12} /> {dinero(f.ingresos)}</span>
                <span className="flex items-center gap-0.5"><Icono nombre="arrow-up-right" size={12} /> {dinero(f.gastos)}</span>
                {soloMovido(f) !== 0 && (
                  <span className="flex items-center gap-0.5" title="Movido entre cuentas">
                    <Icono nombre="arrow-left-right" size={12} /> {dinero(soloMovido(f), true)}
                  </span>
                )}
                {(f.retiros ?? 0) > 0 && (
                  <span className="flex items-center gap-0.5 text-amber-700 dark:text-amber-400" title="Retiros de los dueños">
                    <Icono nombre="hand-coins" size={12} /> −{dinero(f.retiros)}
                  </span>
                )}
                {(f.aportes ?? 0) > 0 && (
                  <span className="flex items-center gap-0.5" title="Aportes de los dueños">
                    <Icono nombre="hand-coins" size={12} /> +{dinero(f.aportes)}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// --- Esta quincena -------------------------------------------------------------

const quincenaDelPago = (p: Pago): 1 | 2 => (p.quincena === 1 || p.quincena === 2 ? p.quincena : quincenaDe(p.fecha));

function Quincena({ d, pagos, atrasados, alIr, className }: {
  d: DatosInicio; pagos: Pago[]; atrasados: Pago[];
  alIr: (destino: 'movimientos' | 'resumen' | 'cierre' | 'pagos') => void;
  className?: string;
}) {
  const esMesActual = d.periodo === periodoDe(hoyPanama());
  const [q, setQ] = useState<1 | 2>(() => (esMesActual ? quincenaDe(hoyPanama()) : 1));
  const [elegido, setElegido] = useState<Pago | null>(null);

  const deLaQuincena = useMemo(() => pagos.filter((p) => quincenaDelPago(p) === q), [pagos, q]);
  const porPagar = deLaQuincena.filter((p) => p.tipo === 'gasto' && p.estado === 'pendiente');
  const porCobrar = deLaQuincena.filter((p) => p.tipo === 'ingreso' && p.estado === 'pendiente');
  const listos = deLaQuincena.filter((p) => p.estado !== 'pendiente');
  const total = (xs: Pago[]) => xs.reduce((s, p) => s + p.monto, 0);

  return (
    <Seccion
      className={className}
      titulo={esMesActual ? 'Esta quincena' : 'Quincenas'}
      accion={<button onClick={() => alIr('pagos')} className="t-fila font-medium text-marca-600 dark:text-marca-500">Pagos fijos</button>}
    >
      <Tarjeta className="p-4">
        <Segmentado
          opciones={[{ valor: '1', etiqueta: 'Del 1 al 15' }, { valor: '2', etiqueta: 'Del 16 al 30' }]}
          valor={String(q) as '1' | '2'}
          alCambiar={(v) => setQ(v === '1' ? 1 : 2)}
          className="mb-3"
        />

        <div className="grid grid-cols-2 gap-2 mb-2">
          <div className="text-center rounded-2xl superficie-2 py-2">
            <p className="t-nota txt-3">Falta pagar</p>
            <Dinero c={total(porPagar)} className="t-seccion font-semibold txt" />
          </div>
          <div className="text-center rounded-2xl superficie-2 py-2">
            <p className="t-nota txt-3">Falta cobrar</p>
            <Dinero c={total(porCobrar)} className="t-seccion font-semibold text-marca-600 dark:text-marca-500" />
          </div>
        </div>

        {atrasados.length > 0 && (
          <Grupo titulo="Atrasados" tono="ambar" pagos={atrasados} alElegir={setElegido} />
        )}
        <Grupo titulo="Por pagar" pagos={porPagar} alElegir={setElegido} />
        <Grupo titulo="Por cobrar" pagos={porCobrar} alElegir={setElegido} />
        {porPagar.length === 0 && porCobrar.length === 0 && atrasados.length === 0 && (
          <p className="t-fila txt-3 text-center py-3">
            {deLaQuincena.length === 0 ? 'No hay pagos fijos en esta quincena.' : 'Todo al día en esta quincena.'}
          </p>
        )}
        {listos.length > 0 && <Listos pagos={listos} />}
      </Tarjeta>
      <DetallePago pago={elegido} alCerrar={() => setElegido(null)} />
    </Seccion>
  );
}

function Grupo({ titulo, pagos, alElegir, tono }: {
  titulo: string; pagos: Pago[]; alElegir: (p: Pago) => void; tono?: 'ambar';
}) {
  const [todos, setTodos] = useState(false);
  if (pagos.length === 0) return null;
  const TOPE = 5;
  const visibles = todos ? pagos : pagos.slice(0, TOPE);
  return (
    <div className="mt-3">
      <p className={cn('t-nota font-semibold uppercase tracking-wide mb-1 px-0.5', tono === 'ambar' ? 'text-amber-600 dark:text-amber-500' : 'txt-3')}>
        {titulo} · {pagos.length}
      </p>
      <div className="divide-y divide-[var(--borde)]">
        {visibles.map((p) => <FilaPago key={p.id} pago={p} alElegir={alElegir} />)}
      </div>
      {pagos.length > TOPE && (
        <button onClick={() => setTodos((t) => !t)} className="w-full min-h-10 t-fila font-medium text-marca-600 dark:text-marca-500">
          {todos ? 'Ver menos' : `Ver ${pagos.length - TOPE} más`}
        </button>
      )}
    </div>
  );
}

function FilaPago({ pago, alElegir }: { pago: Pago; alElegir: (p: Pago) => void }) {
  const { libro, avisar, tocar } = useApp();
  const [ocupado, setOcupado] = useState(false);
  const l = libro(pago.libroId);

  async function listo() {
    setOcupado(true);
    try {
      await post(`/api/pagos/${pago.id}/listo`);
      vibrar();
      const clase = claseEntre(libro, pago.libroId, pago.haciaLibroId);
      const hecho = pago.haciaLibroId
        ? `Movido a ${libro(pago.haciaLibroId)?.nombre ?? 'otra cuenta'}${clase && clase !== 'transferencia' ? ` (${FRASE_CLASE[clase]})` : ''}`
        : pago.tipo === 'gasto' ? 'Pagado' : 'Cobrado';
      avisar(`${hecho}: ${pago.nombre} ${dinero(pago.monto)}`, 'ok', async () => {
        await post(`/api/pagos/${pago.id}/deshacer`).catch(() => {});
        tocar();
      });
      tocar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo marcar', 'error');
      setOcupado(false);
    }
  }

  return (
    <div className="flex items-center gap-3 py-2">
      <button onClick={() => alElegir(pago)} className="flex-1 min-w-0 flex items-center gap-2.5 text-left active:opacity-60">
        <PuntoLibro libro={l} size={9} />
        <div className="min-w-0">
          <p className="t-fila font-medium txt truncate">
            {pago.nombre}
            {claseEntre(libro, pago.libroId, pago.haciaLibroId) === 'retiro' && <span className="t-nota font-normal"> · <EtiquetaClase clase="retiro" /></span>}
          </p>
          <p className="t-nota txt-3 truncate">
            {fechaCorta(pago.fecha)} · {l?.nombre}
            {pago.haciaLibroId && <> → {libro(pago.haciaLibroId)?.nombre ?? 'otra cuenta'}</>}
          </p>
        </div>
      </button>
      <Dinero c={pago.monto} className="t-fila font-semibold txt shrink-0" />
      <button
        onClick={() => void listo()}
        disabled={ocupado}
        className="shrink-0 min-h-10 px-3 rounded-full bg-marca-600 text-white t-nota font-semibold active:scale-[0.94] disabled:opacity-50"
      >
        {pago.tipo === 'gasto' ? 'Listo' : 'Ya pagó'}
      </button>
    </div>
  );
}

function Listos({ pagos }: { pagos: Pago[] }) {
  const [abierto, setAbierto] = useState(false);
  const { avisar, tocar } = useApp();
  return (
    <div className="mt-3 pt-2 borde border-t">
      <button onClick={() => setAbierto((a) => !a)} className="w-full flex items-center gap-2 min-h-10 t-fila txt-2">
        <Icono nombre="check-check" size={16} className="text-marca-600" />
        <span className="flex-1 text-left">{pagos.length} listo{pagos.length === 1 ? '' : 's'}</span>
        <Icono nombre={abierto ? 'chevron-up' : 'chevron-down'} size={16} className="txt-3" />
      </button>
      {abierto && (
        <div className="divide-y divide-[var(--borde)]">
          {pagos.map((p) => (
            <div key={p.id} className="flex items-center gap-3 py-2">
              <Icono nombre={p.estado === 'omitido' ? 'skip-forward' : 'circle-check'} size={16} className="txt-3 shrink-0" />
              <span className="t-fila txt-2 flex-1 truncate line-through decoration-1">{p.nombre}</span>
              <Dinero c={p.monto} className="t-fila txt-3" />
              <button
                onClick={async () => {
                  try {
                    await post(`/api/pagos/${p.id}/deshacer`);
                    avisar('Vuelve a estar pendiente');
                    tocar();
                  } catch (e) {
                    avisar(e instanceof Error ? e.message : 'No se pudo', 'error');
                  }
                }}
                className="t-nota font-medium text-marca-600 dark:text-marca-500 px-2 min-h-9"
              >
                Deshacer
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Tocar el nombre de un pago: pagar otro monto o saltarlo este mes. */
function DetallePago({ pago, alCerrar }: { pago: Pago | null; alCerrar: () => void }) {
  const { libro, avisar, tocar } = useApp();
  const [texto, setTexto] = useState('');
  const [abiertoPara, setAbiertoPara] = useState<string | null>(null);
  if (pago && abiertoPara !== pago.id) {
    setAbiertoPara(pago.id);
    setTexto(montoPlano(pago.monto));
  }
  if (!pago) return null;
  const monto = parseMonto(texto) ?? 0;

  async function accion(ruta: string, cuerpo: unknown, mensaje: string) {
    try {
      await post(ruta, cuerpo);
      avisar(mensaje);
      tocar();
      alCerrar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo', 'error');
    }
  }

  return (
    <Hoja abierta alCerrar={alCerrar} titulo={pago.nombre}>
      <p className="t-fila txt-2 mb-4">
        {libro(pago.libroId)?.nombre}
        {pago.haciaLibroId && <> → {libro(pago.haciaLibroId)?.nombre ?? 'otra cuenta'}</>}
        {(() => {
          const c = claseEntre(libro, pago.libroId, pago.haciaLibroId);
          return c && c !== 'transferencia' ? <> · <EtiquetaClase clase={c} /></> : null;
        })()} · vence el {fechaCorta(pago.fecha)}
        {pago.quincena ? ` · quincena del ${pago.quincena === 1 ? '15' : '30'}` : ''}
      </p>
      <Campo etiqueta="Monto" inputMode="decimal" value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div className="space-y-2 mt-5">
        <Boton
          className="w-full min-h-12"
          disabled={monto <= 0}
          onClick={() => void accion(`/api/pagos/${pago.id}/listo`, { monto }, `${pago.nombre}: listo`)}
        >
          {pago.haciaLibroId ? `Mover ${dinero(monto)}` : pago.tipo === 'gasto' ? `Pagado ${dinero(monto)}` : `Cobrado ${dinero(monto)}`}
        </Boton>
        <Boton
          variante="secundario"
          className="w-full"
          onClick={() => void accion(`/api/pagos/${pago.id}/omitir`, {}, `${pago.nombre}: saltado este mes`)}
        >
          <Icono nombre="skip-forward" size={16} /> Este mes no va
        </Boton>
      </div>
    </Hoja>
  );
}

// --- Gastos que se repiten -------------------------------------------------------

function Repetidos({ repetidos }: { repetidos: DatosInicio['repetidos'] }) {
  const { libro, avisar, tocar } = useApp();
  const [descartados, setDescartados] = useState<string[]>([]);
  const visibles = repetidos.filter((r) => !descartados.includes(r.libroId + r.nota));
  if (visibles.length === 0) return null;

  async function hacerFijo(r: DatosInicio['repetidos'][number]) {
    try {
      await post('/api/recurrentes', {
        libroId: r.libroId, tipo: 'gasto', nombre: r.nota.slice(0, 60), monto: r.monto, frecuencia: 'mensual',
        dia: Number(hoyPanama().slice(8, 10)), categoriaId: r.categoriaId,
      });
      avisar(`${r.nota} ahora es pago fijo`);
      tocar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo', 'error');
    }
  }

  return (
    <div className="space-y-2 mb-4">
      {visibles.map((r) => (
        <div key={r.libroId + r.nota} className="rounded-2xl px-4 py-3 superficie borde border">
          <p className="t-fila txt">
            <Icono nombre="repeat" size={15} className="inline -mt-0.5 mr-1 text-amber-600" />
            <strong>{r.nota}</strong> ({dinero(r.monto)}) se repitió este mes y el anterior en {libro(r.libroId)?.nombre}.
          </p>
          <div className="flex gap-2 mt-2">
            <Boton className="min-h-10 flex-1" onClick={() => void hacerFijo(r)}>Hacerlo pago fijo</Boton>
            <Boton variante="secundario" className="min-h-10" onClick={() => setDescartados((d) => [...d, r.libroId + r.nota])}>
              No
            </Boton>
          </div>
        </div>
      ))}
    </div>
  );
}

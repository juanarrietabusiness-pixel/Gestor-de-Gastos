/**
 * Inicio: lo importante del mes, apenas se abre la app.
 *
 * 1. Cuánto entró, cuánto salió y cuánto queda (por libro o todos juntos).
 * 2. Esta quincena: qué hay que pagar y qué falta cobrar, con "Listo".
 * 3. Avisos: un mes sin cerrar, un gasto que se repite y no es fijo.
 * 4. Lo último que se registró.
 */

import { useMemo, useState } from 'react';
import { hoyPanama, nombreMes, periodoDe, quincenaDe, fechaCorta } from '@shared/quincena';
import { parseMonto, montoPlano } from '@shared/money';
import type { AjusteSaldo, FilaResumen, Movimiento, Pago } from '@shared/tipos';
import { post } from '../api/client.ts';
import { useApp, useDatos } from '../store/app.tsx';
import {
  Cargando, ChipsLibro, Dinero, ErrorCarga, FilaMovimiento, PuntoLibro, Seccion, Segmentado, SelectorMes, Variacion, dinero,
} from '../components/comunes.tsx';
import { Boton, Campo, Hoja, Icono, Tarjeta } from '../components/ui/base.tsx';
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
  repetidos: { libroId: string; categoriaId: string | null; nota: string; monto: number }[];
  anteriorSinCerrar: string | null;
  ajustes: AjusteSaldo[];
}

export function Inicio({ alEditar, alIr }: {
  alEditar: (m: Movimiento) => void;
  alIr: (destino: 'movimientos' | 'resumen' | 'cierre' | 'pagos') => void;
}) {
  const { periodo, libroActivo, setLibroActivo, libro, base } = useApp();
  const { datos, error, cargando } = useDatos<DatosInicio>(`/api/inicio?periodo=${periodo}`);

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <p className="t-fila txt-2">Hola, {base?.yo.nombre}</p>
        <SelectorMes />
      </div>
      <ChipsLibro valor={libroActivo} alCambiar={setLibroActivo} className="mb-4" />

      {error && <ErrorCarga texto={error} />}
      {cargando && !error && <Cargando />}
      {datos && <Contenido d={datos} libroActivo={libroActivo} alEditar={alEditar} alIr={alIr} nombreLibro={(id) => libro(id)?.nombre ?? ''} />}
    </div>
  );
}

function Contenido({ d, libroActivo, alEditar, alIr, nombreLibro }: {
  d: DatosInicio;
  libroActivo: string | null;
  alEditar: (m: Movimiento) => void;
  alIr: (destino: 'movimientos' | 'resumen' | 'cierre' | 'pagos') => void;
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

  return (
    <>
      {d.cerrado && (
        <div className="flex items-center gap-2 t-fila txt-2 superficie-2 rounded-2xl px-3.5 py-2.5 mb-4">
          <Icono nombre="lock" size={16} /> {mayusculaInicial(nombreMes(d.periodo))} está cerrado.
        </div>
      )}

      {/* Lo del mes */}
      <Tarjeta className="mb-4">
        <p className="t-nota font-medium txt-2">
          {libroActivo ? `Ganancia de ${nombreLibro(libroActivo)}` : 'Ganancia del mes, todos los libros'}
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
                En el banco: <Dinero c={capital} className="font-semibold txt" />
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

        {/* Todos los libros: una fila por libro, para tocar y filtrar */}
        {!libroActivo && d.filas.length > 1 && (
          <div className="mt-4 pt-3 borde border-t space-y-1">
            {d.filas.map((f) => {
              const l = libro(f.libroId);
              return (
                <button
                  key={f.libroId}
                  onClick={() => setLibroActivo(f.libroId)}
                  className="w-full flex items-center gap-2.5 min-h-10 active:opacity-60"
                >
                  <PuntoLibro libro={l} size={10} />
                  <span className="t-fila txt flex-1 text-left">{l?.nombre}</span>
                  <span className="t-nota txt-3 tabular">+{dinero(f.ingresos)} −{dinero(f.gastos)}</span>
                  <Dinero c={f.ganancia} className={cn('t-fila font-semibold w-20 text-right', f.ganancia < 0 ? 'text-red-500' : 'txt')} />
                </button>
              );
            })}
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

      <Quincena d={d} pagos={delLibro(d.pagos)} atrasados={delLibro(d.atrasados)} alIr={alIr} />

      <Seccion
        titulo="Lo último"
        accion={<button onClick={() => alIr('movimientos')} className="t-fila font-medium text-marca-600 dark:text-marca-500">Ver todo</button>}
      >
        <Tarjeta className="py-1.5 px-4">
          {delLibro(d.recientes).length === 0 ? (
            <p className="t-fila txt-3 py-4 text-center">Todavía no hay nada registrado. Toca + para empezar.</p>
          ) : (
            <div className="divide-y divide-[var(--borde)]">
              {delLibro(d.recientes).map((m) => <FilaMovimiento key={m.id} m={m} onClick={() => alEditar(m)} mostrarLibro={!libroActivo} />)}
            </div>
          )}
        </Tarjeta>
      </Seccion>
    </>
  );
}

// --- Esta quincena -------------------------------------------------------------

const quincenaDelPago = (p: Pago): 1 | 2 => (p.quincena === 1 || p.quincena === 2 ? p.quincena : quincenaDe(p.fecha));

function Quincena({ d, pagos, atrasados, alIr }: {
  d: DatosInicio; pagos: Pago[]; atrasados: Pago[];
  alIr: (destino: 'movimientos' | 'resumen' | 'cierre' | 'pagos') => void;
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
      avisar(`${pago.tipo === 'gasto' ? 'Pagado' : 'Cobrado'}: ${pago.nombre} ${dinero(pago.monto)}`, 'ok', async () => {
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
          <p className="t-fila font-medium txt truncate">{pago.nombre}</p>
          <p className="t-nota txt-3 truncate">{fechaCorta(pago.fecha)} · {l?.nombre}</p>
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
        {libro(pago.libroId)?.nombre} · vence el {fechaCorta(pago.fecha)}
        {pago.quincena ? ` · quincena del ${pago.quincena === 1 ? '15' : '30'}` : ''}
      </p>
      <Campo etiqueta="Monto" inputMode="decimal" value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div className="space-y-2 mt-5">
        <Boton
          className="w-full min-h-12"
          disabled={monto <= 0}
          onClick={() => void accion(`/api/pagos/${pago.id}/listo`, { monto }, `${pago.nombre}: listo`)}
        >
          {pago.tipo === 'gasto' ? `Pagado ${dinero(monto)}` : `Cobrado ${dinero(monto)}`}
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

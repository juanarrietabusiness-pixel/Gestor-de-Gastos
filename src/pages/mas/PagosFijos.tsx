/**
 * Pagos fijos: lo que se paga o se cobra solo, cada mes, quincena o año.
 * Cada uno genera su pago pendiente del mes; "Listo" lo convierte en movimiento.
 * Un pago que va a otra cuenta (el ahorro, por ejemplo) se mueve allá al
 * marcarlo: no cuenta como gasto.
 */

import { useState } from 'react';
import { hoyPanama, nombreMes, periodoDe } from '@shared/quincena';
import { montoPlano, parseMonto } from '@shared/money';
import type { Frecuencia, Recurrente, Tipo } from '@shared/tipos';
import { post, put } from '../../api/client.ts';
import { useApp, useDatos } from '../../store/app.tsx';
import {
  Cargando, ChipsLibro, Dinero, ErrorCarga, EtiquetaClase, PuntoLibro, Segmentado, claseEntre, dinero, explicarMover,
} from '../../components/comunes.tsx';
import { Boton, Campo, Hoja, Icono, Selector, Tarjeta, Vacio } from '../../components/ui/base.tsx';
import { cn } from '../../lib/utils.ts';
import { Subencabezado } from '../Mas.tsx';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function cuandoSePaga(r: Pick<Recurrente, 'frecuencia' | 'dia' | 'mes'>): string {
  if (r.frecuencia === 'quincenal') return 'cada quincena (15 y 30)';
  if (r.frecuencia === 'anual') return `cada año, ${r.dia} de ${MESES[(r.mes ?? 1) - 1]}`;
  return `cada mes, día ${r.dia}`;
}

/** Lo que pesa al mes: un anual cuenta solo en su mes, aquí se muestra /12 como referencia. */
const alMes = (r: Recurrente) => (r.frecuencia === 'anual' ? Math.round(r.monto / 12) : r.monto);

export function PagosFijos({ alVolver }: { alVolver: () => void }) {
  const { libroActivo, setLibroActivo, libro } = useApp();
  const { datos, error, cargando } = useDatos<{ recurrentes: Recurrente[] }>('/api/recurrentes');
  const [editando, setEditando] = useState<Recurrente | 'nuevo' | null>(null);

  const todos = (datos?.recurrentes ?? []).filter((r) => !libroActivo || r.libroId === libroActivo);
  const activos = todos.filter((r) => r.activo && (!r.hasta || r.hasta >= periodoDe(hoyPanama())));
  const pausados = todos.filter((r) => !activos.includes(r));
  const gastos = activos.filter((r) => r.tipo === 'gasto' && !r.haciaLibroId);
  const movidos = activos.filter((r) => r.tipo === 'gasto' && r.haciaLibroId);
  const ingresos = activos.filter((r) => r.tipo === 'ingreso');
  const suma = (xs: Recurrente[]) => xs.reduce((s, r) => s + alMes(r), 0);
  const retirosAlMes = suma(movidos.filter((r) => claseEntre(libro, r.libroId, r.haciaLibroId) === 'retiro'));

  return (
    <div>
      <Subencabezado
        titulo="Pagos fijos"
        alVolver={alVolver}
        accion={<Boton className="min-h-10 px-3" onClick={() => setEditando('nuevo')}><Icono nombre="plus" size={17} /> Nuevo</Boton>}
      />
      <ChipsLibro valor={libroActivo} alCambiar={setLibroActivo} className="mb-4" />

      {error && <ErrorCarga texto={error} />}
      {cargando && !error && <Cargando />}

      {datos && (
        <>
          <div className={cn('grid grid-cols-2 gap-2', movidos.length > 0 ? 'mb-2' : 'mb-4')}>
            <Tarjeta className="p-3.5">
              <p className="t-nota txt-3">Se cobra al mes</p>
              <Dinero c={suma(ingresos)} className="t-seccion font-semibold text-marca-600 dark:text-marca-500" />
            </Tarjeta>
            <Tarjeta className="p-3.5">
              <p className="t-nota txt-3">Se paga al mes</p>
              <Dinero c={suma(gastos)} className="t-seccion font-semibold txt" />
            </Tarjeta>
          </div>
          {movidos.length > 0 && (
            <p className="t-nota txt-3 px-1 mb-4 flex items-center gap-1.5">
              <Icono nombre="arrow-left-right" size={13} className="shrink-0" />
              <span>
                Además se mueven {dinero(suma(movidos))} al mes a otras cuentas (no es gasto)
                {retirosAlMes > 0 && <>; {retirosAlMes === suma(movidos) ? 'todo eso es' : <>{dinero(retirosAlMes)} son</>} retiro de los dueños</>}.
              </span>
            </p>
          )}

          {activos.length === 0 && pausados.length === 0 && (
            <Vacio icono="repeat" titulo="Sin pagos fijos" texto="Agrega el alquiler, la luz o una membresía y aparecerán solos cada mes." />
          )}

          <Lista titulo="Ingresos esperados" lista={ingresos} alTocar={setEditando} mostrarLibro={!libroActivo} libroDe={libro} />
          <Lista titulo="Gastos" lista={gastos} alTocar={setEditando} mostrarLibro={!libroActivo} libroDe={libro} />
          <Lista titulo="Se mueve a otra cuenta" lista={movidos} alTocar={setEditando} mostrarLibro libroDe={libro} />
          <Lista titulo="Pausados o terminados" lista={pausados} alTocar={setEditando} mostrarLibro={!libroActivo} libroDe={libro} apagado />
        </>
      )}

      <Editor
        abierto={editando !== null}
        recurrente={editando === 'nuevo' ? null : editando}
        alCerrar={() => setEditando(null)}
      />
    </div>
  );
}

function Lista({ titulo, lista, alTocar, mostrarLibro, libroDe, apagado }: {
  titulo: string; lista: Recurrente[]; alTocar: (r: Recurrente) => void; mostrarLibro: boolean;
  libroDe: ReturnType<typeof useApp>['libro']; apagado?: boolean;
}) {
  if (lista.length === 0) return null;
  return (
    <section className="mb-5">
      <h2 className="t-nota font-semibold uppercase tracking-wide txt-3 px-1 mb-1.5">{titulo}</h2>
      <Tarjeta className="py-1 px-4">
        <div className="divide-y divide-[var(--borde)]">
          {lista.map((r) => (
            <button key={r.id} onClick={() => alTocar(r)} className={cn('w-full flex items-center gap-3 py-2.5 text-left active:opacity-60', apagado && 'opacity-55')}>
              <PuntoLibro libro={libroDe(r.libroId)} size={9} />
              <div className="flex-1 min-w-0">
                <p className="t-fila font-medium txt truncate">
                  {r.nombre}
                  {r.formula && <span className="t-nota txt-3"> · se calcula solo</span>}
                  {(() => {
                    const c = r.haciaLibroId ? claseEntre(libroDe, r.libroId, r.haciaLibroId) : null;
                    return c && c !== 'transferencia' ? <span className="t-nota"> · <EtiquetaClase clase={c} /></span> : null;
                  })()}
                </p>
                <p className="t-nota txt-3 truncate">
                  {cuandoSePaga(r)}
                  {r.hasta && ` · hasta ${nombreMes(r.hasta)}`}
                  {r.haciaLibroId
                    ? ` · ${libroDe(r.libroId)?.nombre ?? ''} → ${libroDe(r.haciaLibroId)?.nombre ?? 'otra cuenta'}`
                    : mostrarLibro && ` · ${libroDe(r.libroId)?.nombre ?? ''}`}
                </p>
              </div>
              <div className="text-right shrink-0">
                <Dinero c={r.monto} className="t-fila font-semibold txt" />
                {r.frecuencia === 'quincenal' && r.monto > 0 && <p className="t-nota txt-3">{dinero(Math.ceil(r.monto / 2))} c/u</p>}
              </div>
            </button>
          ))}
        </div>
      </Tarjeta>
    </section>
  );
}

function Editor({ abierto, recurrente, alCerrar }: { abierto: boolean; recurrente: Recurrente | null; alCerrar: () => void }) {
  const { libros, base, libroActivo, avisar, tocar } = useApp();
  const [para, setPara] = useState<string | null>(null);
  const [tipo, setTipo] = useState<Tipo>('gasto');
  const [nombre, setNombre] = useState('');
  const [monto, setMonto] = useState('');
  const [frecuencia, setFrecuencia] = useState<Frecuencia>('mensual');
  const [dia, setDia] = useState('30');
  const [mes, setMes] = useState('1');
  const [libroId, setLibroId] = useState('');
  const [categoriaId, setCategoriaId] = useState('');
  const [haciaId, setHaciaId] = useState('');
  const [hasta, setHasta] = useState('');
  const [enviando, setEnviando] = useState(false);

  const clave = abierto ? (recurrente?.id ?? 'nuevo') : null;
  if (clave !== para) {
    setPara(clave);
    if (clave) {
      const r = recurrente;
      setTipo(r?.tipo ?? 'gasto');
      setNombre(r?.nombre ?? '');
      setMonto(r ? montoPlano(r.monto) : '');
      setFrecuencia(r?.frecuencia ?? 'mensual');
      setDia(String(r?.dia ?? Number(hoyPanama().slice(8, 10))));
      setMes(String(r?.mes ?? Number(hoyPanama().slice(5, 7))));
      setLibroId(r?.libroId ?? libroActivo ?? libros[0]?.id ?? '');
      setCategoriaId(r?.categoriaId ?? '');
      setHaciaId(r?.haciaLibroId ?? '');
      setHasta(r?.hasta ?? '');
    }
  }
  if (!abierto) return null;

  const categorias = (base?.categorias ?? []).filter((c) => c.libroId === libroId && c.tipo === tipo && !c.archivado);
  const valor = parseMonto(monto);
  // Solo un gasto puede ir a otra cuenta, y nunca a la misma.
  const hacia = tipo === 'gasto' && haciaId && haciaId !== libroId ? haciaId : null;
  const esFormula = !!recurrente?.formula;
  const valido = nombre.trim().length > 0 && libroId && (esFormula || (valor !== null && valor >= 0));

  async function guardar(activo = recurrente?.activo ?? true) {
    setEnviando(true);
    try {
      const cuerpo = {
        libroId, tipo, nombre: nombre.trim(), monto: esFormula ? recurrente!.monto : valor ?? 0, frecuencia,
        dia: frecuencia === 'quincenal' ? 30 : Number(dia), mes: frecuencia === 'anual' ? Number(mes) : null,
        categoriaId: hacia ? null : categoriaId || null, fuenteId: recurrente?.fuenteId ?? null, haciaLibroId: hacia,
        desde: recurrente?.desde ?? periodoDe(hoyPanama()), hasta: hasta || null, activo, nota: recurrente?.nota ?? null,
      };
      if (recurrente) await put(`/api/recurrentes/${recurrente.id}`, cuerpo);
      else await post('/api/recurrentes', cuerpo);
      avisar(!recurrente ? `${nombre.trim()} agregado` : activo ? 'Guardado' : `${nombre.trim()} cancelado`);
      tocar();
      alCerrar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar', 'error');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Hoja
      abierta
      alCerrar={alCerrar}
      titulo={recurrente ? recurrente.nombre : 'Nuevo pago fijo'}
      pie={<Boton className="w-full min-h-12" disabled={!valido || enviando} onClick={() => void guardar()}>Guardar</Boton>}
    >
      <div className="space-y-4">
        <Segmentado<Tipo>
          opciones={[{ valor: 'gasto', etiqueta: 'Lo pagamos' }, { valor: 'ingreso', etiqueta: 'Nos pagan' }]}
          valor={tipo}
          alCambiar={(t) => { setTipo(t); setCategoriaId(''); }}
        />
        <Campo etiqueta="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Alquiler, Claude, DCASA…" maxLength={60} />
        {esFormula ? (
          <p className="t-fila txt-2 superficie-2 rounded-2xl px-3.5 py-3">
            Este monto se calcula solo: el diezmo de lo que se espera que entre. Este mes: <strong className="txt">{dinero(recurrente!.monto)}</strong>
          </p>
        ) : (
          <Campo etiqueta={frecuencia === 'quincenal' ? 'Monto del mes (se divide en dos quincenas)' : 'Monto'} inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="0.00" />
        )}

        <div>
          <span className="block t-nota font-medium txt-2 mb-1.5">¿Cada cuánto?</span>
          <Segmentado<Frecuencia>
            opciones={[{ valor: 'mensual', etiqueta: 'Mes' }, { valor: 'quincenal', etiqueta: 'Quincena' }, { valor: 'anual', etiqueta: 'Año' }]}
            valor={frecuencia}
            alCambiar={setFrecuencia}
          />
        </div>
        {frecuencia !== 'quincenal' && (
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="Día" inputMode="numeric" value={dia} onChange={(e) => setDia(e.target.value.replace(/\D/g, '').slice(0, 2))} />
            {frecuencia === 'anual' && (
              <Selector etiqueta="Mes" value={mes} onChange={(e) => setMes(e.target.value)}>
                {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </Selector>
            )}
          </div>
        )}

        <Selector etiqueta={tipo === 'gasto' ? 'Sale de la cuenta' : 'Cuenta'} value={libroId} onChange={(e) => { setLibroId(e.target.value); setCategoriaId(''); }}>
          {libros.map((l) => <option key={l.id} value={l.id}>{l.nombre}</option>)}
        </Selector>
        {tipo === 'gasto' && libros.length > 1 && (
          <div>
            <Selector etiqueta="¿Es un gasto o va a otra cuenta?" value={hacia ?? ''} onChange={(e) => setHaciaId(e.target.value)}>
              <option value="">Es un gasto</option>
              {libros.filter((l) => l.id !== libroId).map((l) => <option key={l.id} value={l.id}>Se mueve a {l.nombre}</option>)}
            </Selector>
            {hacia && (() => {
              const buscar = (id: string | null | undefined) => libros.find((l) => l.id === id);
              const c = claseEntre(buscar, libroId, hacia);
              const e = c ? explicarMover(c, buscar(libroId), buscar(hacia), (id) => buscar(id)?.nombre) : null;
              return (
                <p className={cn('t-nota px-1 mt-1.5', c === 'retiro' ? 'text-amber-800 dark:text-amber-300' : 'txt-3')}>
                  {e && c !== 'transferencia'
                    ? <><strong className="font-semibold">{e.titulo}.</strong> {e.texto}</>
                    : 'Al marcarlo, la plata pasa a esa cuenta. No cuenta como gasto ni baja la ganancia.'}
                </p>
              );
            })()}
          </div>
        )}
        {!hacia && (
          <Selector etiqueta="Categoría" value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
            <option value="">Sin categoría</option>
            {categorias.map((c) => <option key={c.id} value={c.id}>{c.grupo} · {c.nombre}</option>)}
          </Selector>
        )}
        <Campo etiqueta="Último mes (opcional)" type="month" value={hasta} onChange={(e) => setHasta(e.target.value)} />

        {recurrente && (
          <Boton
            variante="secundario"
            className="w-full"
            disabled={enviando}
            onClick={() => void guardar(!recurrente.activo)}
          >
            <Icono nombre={recurrente.activo ? 'x' : 'repeat'} size={16} />
            {recurrente.activo ? 'Cancelar este pago fijo' : 'Volver a activarlo'}
          </Boton>
        )}
      </div>
    </Hoja>
  );
}

/**
 * Deudas: quién nos debe y a quién le debemos, con sus abonos.
 */

import { useState } from 'react';
import { fechaCorta } from '@shared/quincena';
import { parseMonto } from '@shared/money';
import type { Deuda, Direccion } from '@shared/tipos';
import { del, post } from '../../api/client.ts';
import { useApp, useDatos } from '../../store/app.tsx';
import { Cargando, Dinero, ErrorCarga, PuntoLibro, Segmentado, dinero } from '../../components/comunes.tsx';
import { Barra, Boton, Campo, Hoja, Icono, Selector, Tarjeta, Vacio } from '../../components/ui/base.tsx';
import { useConfirmar } from '../../components/ui/confirmar.tsx';
import { Subencabezado } from '../Mas.tsx';

export function Deudas({ alVolver }: { alVolver: () => void }) {
  const { datos, error, cargando } = useDatos<{ deudas: Deuda[] }>('/api/deudas');
  const [nueva, setNueva] = useState(false);
  const [viendo, setViendo] = useState<string | null>(null);
  const deudas = datos?.deudas ?? [];
  const abiertas = deudas.filter((d) => d.saldo > 0);
  const saldadas = deudas.filter((d) => d.saldo <= 0);
  const total = (dir: Direccion) => abiertas.filter((d) => d.direccion === dir).reduce((s, d) => s + d.saldo, 0);

  return (
    <div>
      <Subencabezado
        titulo="Deudas"
        alVolver={alVolver}
        accion={<Boton className="min-h-10 px-3" onClick={() => setNueva(true)}><Icono nombre="plus" size={17} /> Nueva</Boton>}
      />
      {error && <ErrorCarga texto={error} />}
      {cargando && !error && <Cargando />}
      {datos && (
        <>
          <div className="grid grid-cols-2 gap-2 mb-4">
            <Tarjeta className="p-3.5">
              <p className="t-nota txt-3">Nos deben</p>
              <Dinero c={total('me_deben')} className="t-seccion font-semibold text-marca-600 dark:text-marca-500" />
            </Tarjeta>
            <Tarjeta className="p-3.5">
              <p className="t-nota txt-3">Debemos</p>
              <Dinero c={total('debo')} className="t-seccion font-semibold txt" />
            </Tarjeta>
          </div>
          {deudas.length === 0 && <Vacio icono="hand-coins" titulo="Sin deudas" texto="Anota un préstamo o lo que un cliente quedó debiendo." />}
          <ListaDeudas titulo="Pendientes" lista={abiertas} alTocar={setViendo} />
          <ListaDeudas titulo="Saldadas" lista={saldadas} alTocar={setViendo} />
        </>
      )}
      <NuevaDeuda abierta={nueva} alCerrar={() => setNueva(false)} />
      <DetalleDeuda deuda={deudas.find((d) => d.id === viendo) ?? null} alCerrar={() => setViendo(null)} />
    </div>
  );
}

function ListaDeudas({ titulo, lista, alTocar }: { titulo: string; lista: Deuda[]; alTocar: (id: string) => void }) {
  const { libro } = useApp();
  if (lista.length === 0) return null;
  return (
    <section className="mb-5">
      <h2 className="t-nota font-semibold uppercase tracking-wide txt-3 px-1 mb-1.5">{titulo}</h2>
      <div className="space-y-2">
        {lista.map((d) => (
          <Tarjeta key={d.id} className="p-4" onClick={() => alTocar(d.id)}>
            <div className="flex items-center gap-2 mb-1 cursor-pointer">
              <PuntoLibro libro={libro(d.libroId)} size={9} />
              <span className="t-fila font-semibold txt flex-1 truncate">
                {d.direccion === 'debo' ? `Le debemos a ${d.persona}` : `${d.persona} nos debe`}
              </span>
              <Dinero c={Math.max(d.saldo, 0)} className="t-fila font-bold txt" />
            </div>
            {d.concepto && <p className="t-nota txt-3 mb-2">{d.concepto}</p>}
            <Barra ratio={d.montoInicial > 0 ? (d.montoInicial - d.saldo) / d.montoInicial : 1} color={libro(d.libroId)?.color} fina />
            <p className="t-nota txt-3 mt-1">
              Pagado {dinero(d.montoInicial - Math.max(d.saldo, 0))} de {dinero(d.montoInicial)} · desde {fechaCorta(d.fecha)}
            </p>
          </Tarjeta>
        ))}
      </div>
    </section>
  );
}

function NuevaDeuda({ abierta, alCerrar }: { abierta: boolean; alCerrar: () => void }) {
  const { libros, libroActivo, avisar, tocar } = useApp();
  const [direccion, setDireccion] = useState<Direccion>('me_deben');
  const [persona, setPersona] = useState('');
  const [monto, setMonto] = useState('');
  const [concepto, setConcepto] = useState('');
  const [libroId, setLibroId] = useState('');
  const valor = parseMonto(monto);
  const libroElegido = libroId || libroActivo || libros[0]?.id || '';

  async function guardar() {
    try {
      await post('/api/deudas', { libroId: libroElegido, direccion, persona: persona.trim(), monto: valor, concepto: concepto.trim() || null });
      avisar('Deuda anotada');
      tocar();
      setPersona(''); setMonto(''); setConcepto('');
      alCerrar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar', 'error');
    }
  }

  return (
    <Hoja
      abierta={abierta}
      alCerrar={alCerrar}
      titulo="Nueva deuda"
      pie={<Boton className="w-full min-h-12" disabled={!persona.trim() || !valor || valor <= 0} onClick={() => void guardar()}>Guardar</Boton>}
    >
      <div className="space-y-4">
        <Segmentado<Direccion>
          opciones={[{ valor: 'me_deben', etiqueta: 'Nos deben' }, { valor: 'debo', etiqueta: 'Debemos' }]}
          valor={direccion}
          alCambiar={setDireccion}
        />
        <Campo etiqueta={direccion === 'debo' ? '¿A quién?' : '¿Quién?'} value={persona} onChange={(e) => setPersona(e.target.value)} maxLength={60} />
        <Campo etiqueta="Cuánto" inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="0.00" />
        <Campo etiqueta="Por qué (opcional)" value={concepto} onChange={(e) => setConcepto(e.target.value)} maxLength={120} />
        <Selector etiqueta="Cuenta" value={libroElegido} onChange={(e) => setLibroId(e.target.value)}>
          {libros.map((l) => <option key={l.id} value={l.id}>{l.nombre}</option>)}
        </Selector>
      </div>
    </Hoja>
  );
}

function DetalleDeuda({ deuda, alCerrar }: { deuda: Deuda | null; alCerrar: () => void }) {
  const { avisar, tocar } = useApp();
  const confirmar = useConfirmar();
  const [monto, setMonto] = useState('');
  if (!deuda) return null;
  const valor = parseMonto(monto);

  async function abonar() {
    try {
      await post(`/api/deudas/${deuda!.id}/abonos`, { monto: valor });
      avisar(`Abono de ${dinero(valor ?? 0)} anotado`);
      setMonto('');
      tocar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo', 'error');
    }
  }

  async function borrar() {
    if (!(await confirmar({ titulo: '¿Borrar esta deuda?', detalle: 'Se borra con todos sus abonos.', confirmar: 'Borrar', destructivo: true }))) return;
    try {
      await del(`/api/deudas/${deuda!.id}`);
      avisar('Deuda borrada');
      tocar();
      alCerrar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo', 'error');
    }
  }

  async function borrarAbono(id: string) {
    if (!(await confirmar({ titulo: '¿Borrar este abono?', confirmar: 'Borrar', destructivo: true }))) return;
    try {
      await del(`/api/abonos/${id}`);
      tocar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo', 'error');
    }
  }

  return (
    <Hoja abierta alCerrar={alCerrar} titulo={deuda.direccion === 'debo' ? `Le debemos a ${deuda.persona}` : `${deuda.persona} nos debe`}>
      <p className="t-cifra font-bold txt tabular">{dinero(Math.max(deuda.saldo, 0))}</p>
      <p className="t-fila txt-2 mb-4">quedan de {dinero(deuda.montoInicial)}{deuda.concepto ? ` · ${deuda.concepto}` : ''}</p>

      {deuda.saldo > 0 && (
        <div className="flex gap-2 items-end mb-5">
          <div className="flex-1"><Campo etiqueta="Abono" inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="0.00" /></div>
          <Boton disabled={!valor || valor <= 0} onClick={() => void abonar()}>Anotar</Boton>
        </div>
      )}

      <h3 className="t-nota font-semibold uppercase tracking-wide txt-3 mb-1">Abonos</h3>
      {deuda.abonos.length === 0 ? (
        <p className="t-fila txt-3 py-2">Todavía ninguno.</p>
      ) : (
        <div className="divide-y divide-[var(--borde)] mb-4">
          {deuda.abonos.map((a) => (
            <div key={a.id} className="flex items-center gap-3 py-2">
              <span className="t-fila txt flex-1">{fechaCorta(a.fecha)}{a.nota ? ` · ${a.nota}` : ''}</span>
              <Dinero c={a.monto} className="t-fila font-semibold txt" />
              <button onClick={() => void borrarAbono(a.id)} aria-label="Borrar abono" className="w-9 h-9 flex items-center justify-center txt-3">
                <Icono nombre="trash-2" size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
      <Boton variante="fantasma" className="w-full text-red-500" onClick={() => void borrar()}>
        <Icono nombre="trash-2" size={16} /> Borrar la deuda
      </Boton>
    </Hoja>
  );
}

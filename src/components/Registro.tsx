/**
 * Registrar un gasto o ingreso en tres toques: monto, libro, categoría.
 *
 * Al tocar la categoría se guarda solo (con "Deshacer" en el aviso). Si se
 * abren los detalles —fecha, cliente, método, nota, foto— aparece el botón
 * Guardar y tocar la categoría solo la elige.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { parseMonto, montoPlano } from '@shared/money';
import { hoyPanama } from '@shared/quincena';
import { GRUPOS_GASTO, METODOS, type Metodo, type Movimiento, type Tipo } from '@shared/tipos';
import { api, del, post, put } from '../api/client.ts';
import { useApp } from '../store/app.tsx';
import { useConfirmar } from './ui/confirmar.tsx';
import { Boton, Campo, Hoja, Icono, Selector } from './ui/base.tsx';
import { Chip, ChipsLibro, Segmentado, dinero } from './comunes.tsx';
import { comprimirFoto } from '../lib/foto.ts';
import { cn, vibrar } from '../lib/utils.ts';

export interface Prellenado {
  libroId?: string;
  tipo?: Tipo;
  categoriaId?: string;
  monto?: number;
  nota?: string;
}

const NOMBRE_METODO: Record<Metodo, string> = {
  efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia', yappy: 'Yappy', otro: 'Otro',
};

function ultimoLibro(): string | null {
  try { return localStorage.getItem('gg:ultimoLibro'); } catch { return null; }
}

export function Registro({ abierto, alCerrar, editando, prellenado }: {
  abierto: boolean;
  alCerrar: () => void;
  editando?: Movimiento | null;
  prellenado?: Prellenado | null;
}) {
  const { libros, libroActivo, base, categoria, avisar, tocar, esDueno } = useApp();
  const confirmar = useConfirmar();

  const [tipo, setTipo] = useState<Tipo>('gasto');
  const [texto, setTexto] = useState('');
  const [libroId, setLibroId] = useState<string>('');
  const [categoriaId, setCategoriaId] = useState<string | null>(null);
  const [detalles, setDetalles] = useState(false);
  const [fecha, setFecha] = useState(hoyPanama());
  const [fuenteId, setFuenteId] = useState<string | null>(null);
  const [metodo, setMetodo] = useState<Metodo | null>(null);
  const [nota, setNota] = useState('');
  const [reciboId, setReciboId] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const montoRef = useRef<HTMLInputElement>(null);

  // Al abrir, se cargan los datos (de lo que se edita, de lo prellenado o de cero).
  useEffect(() => {
    if (!abierto) return;
    const libroInicial = editando?.libroId ?? prellenado?.libroId ?? libroActivo
      ?? (libros.some((l) => l.id === ultimoLibro()) ? ultimoLibro() : null) ?? libros[0]?.id ?? '';
    setTipo(editando?.tipo ?? prellenado?.tipo ?? 'gasto');
    setTexto(editando ? montoPlano(editando.monto) : prellenado?.monto ? montoPlano(prellenado.monto) : '');
    setLibroId(libroInicial);
    setCategoriaId(editando?.categoriaId ?? prellenado?.categoriaId ?? null);
    setFecha(editando?.fecha ?? hoyPanama());
    setFuenteId(editando?.fuenteId ?? null);
    setMetodo(editando?.metodo ?? null);
    setNota(editando?.nota ?? prellenado?.nota ?? '');
    setReciboId(editando?.reciboId ?? null);
    setDetalles(Boolean(editando || prellenado?.nota));
    setGuardando(false);
    // El teclado numérico se abre solo, salvo al editar.
    if (!editando) setTimeout(() => montoRef.current?.focus(), 120);
  }, [abierto]); // eslint-disable-line react-hooks/exhaustive-deps

  const monto = parseMonto(texto) ?? 0;
  const soloLectura = Boolean(editando && !esDueno && editando.creadoPor !== base?.yo.id);

  const categorias = useMemo(() => {
    const orden = (g: string) => {
      const i = (GRUPOS_GASTO as readonly string[]).indexOf(g);
      return i < 0 ? 99 : i;
    };
    return (base?.categorias ?? [])
      .filter((c) => c.libroId === libroId && c.tipo === tipo && (!c.archivado || c.id === categoriaId))
      .sort((a, b) => orden(a.grupo) - orden(b.grupo) || a.orden - b.orden);
  }, [base, libroId, tipo, categoriaId]);

  const fuentes = (base?.fuentes ?? []).filter((f) => f.libroId === libroId && !f.archivado);

  // Si cambia el libro o el tipo y la categoría ya no corresponde, se suelta.
  useEffect(() => {
    if (categoriaId && !categorias.some((c) => c.id === categoriaId)) setCategoriaId(null);
    if (fuenteId && !fuentes.some((f) => f.id === fuenteId)) setFuenteId(null);
  }, [libroId, tipo]); // eslint-disable-line react-hooks/exhaustive-deps

  async function guardar(catId: string | null) {
    if (soloLectura || guardando) return;
    if (monto <= 0) {
      avisar('Escribe el monto primero', 'error');
      montoRef.current?.focus();
      return;
    }
    if (!libroId) return;
    setGuardando(true);
    const datos = {
      libroId, tipo, monto, fecha, categoriaId: catId, fuenteId, metodo, nota: nota.trim() || null, reciboId,
    };
    try {
      if (editando) {
        await put(`/api/movimientos/${editando.id}`, datos);
        avisar('Cambios guardados');
      } else {
        const { movimiento } = await post<{ movimiento: Movimiento }>('/api/movimientos', datos);
        try { localStorage.setItem('gg:ultimoLibro', libroId); } catch { /* nada */ }
        const l = libros.find((x) => x.id === libroId);
        avisar(
          `${tipo === 'gasto' ? 'Gasto' : 'Ingreso'} de ${dinero(monto)} · ${categoria(catId)?.nombre ?? l?.nombre ?? ''}`,
          'ok',
          async () => {
            await del(`/api/movimientos/${movimiento.id}`).catch(() => {});
            tocar();
          },
        );
      }
      vibrar();
      tocar();
      alCerrar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo guardar', 'error');
      setGuardando(false);
    }
  }

  function tocarCategoria(id: string) {
    vibrar(8);
    if (detalles || editando) {
      setCategoriaId(id === categoriaId ? null : id);
      return;
    }
    setCategoriaId(id);
    void guardar(id);
  }

  async function borrar() {
    if (!editando) return;
    const ok = await confirmar({
      titulo: '¿Borrar este movimiento?',
      detalle: `${editando.tipo === 'gasto' ? 'Gasto' : 'Ingreso'} de ${dinero(editando.monto)}${editando.pagoId ? '. El pago fijo vuelve a quedar pendiente.' : ''}`,
      confirmar: 'Borrar',
      destructivo: true,
    });
    if (ok !== true) return;
    try {
      await del(`/api/movimientos/${editando.id}`);
      avisar('Borrado');
      tocar();
      alCerrar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo borrar', 'error');
    }
  }

  async function elegirFoto(archivo: File | undefined) {
    if (!archivo) return;
    setSubiendo(true);
    try {
      const chica = await comprimirFoto(archivo);
      const { id } = await api.subirRecibo(chica);
      setReciboId(id);
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo subir la foto', 'error');
    } finally {
      setSubiendo(false);
    }
  }

  const titulo = editando ? (soloLectura ? 'Movimiento' : 'Editar') : tipo === 'gasto' ? 'Nuevo gasto' : 'Nuevo ingreso';
  const conBoton = Boolean(editando) || detalles;

  return (
    <Hoja
      abierta={abierto}
      alCerrar={alCerrar}
      titulo={titulo}
      pie={conBoton && !soloLectura ? (
        <div className="flex gap-2">
          {editando && (
            <Boton variante="secundario" onClick={borrar} aria-label="Borrar" className="px-3.5">
              <Icono nombre="trash-2" size={18} className="text-red-500" />
            </Boton>
          )}
          <Boton className="flex-1 min-h-12" disabled={monto <= 0 || guardando} onClick={() => void guardar(categoriaId)}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Boton>
        </div>
      ) : undefined}
    >
      <fieldset disabled={soloLectura} className="space-y-5">
        {soloLectura && (
          <p className="t-nota txt-2 superficie-2 rounded-2xl px-3 py-2">
            Lo registró otra persona. Solo ella o el dueño lo pueden cambiar.
          </p>
        )}

        <Segmentado
          opciones={[{ valor: 'gasto', etiqueta: 'Gasto' }, { valor: 'ingreso', etiqueta: 'Ingreso' }]}
          valor={tipo}
          alCambiar={setTipo}
        />

        {/* 1. Monto */}
        <label className="block text-center">
          <span className="sr-only">Monto</span>
          <div className="flex items-baseline justify-center gap-1">
            <span className={cn('text-3xl font-semibold', monto > 0 ? 'txt' : 'txt-3')}>$</span>
            <input
              ref={montoRef}
              value={texto}
              onChange={(e) => setTexto(e.target.value.replace(/[^\d.,]/g, ''))}
              inputMode="decimal"
              enterKeyHint="done"
              placeholder="0"
              aria-label="Monto"
              className="w-48 bg-transparent text-center text-5xl font-bold txt tabular outline-none placeholder:txt-3"
            />
          </div>
        </label>

        {/* 2. Libro */}
        {libros.length > 1 && (
          <div>
            <p className="t-nota font-medium txt-2 mb-1.5 px-1">Libro</p>
            <ChipsLibro valor={libroId} alCambiar={(id) => id && setLibroId(id)} conTodos={false} />
          </div>
        )}

        {/* 3. Categoría */}
        <div>
          <p className="t-nota font-medium txt-2 mb-1.5 px-1">
            Categoría{!conBoton && <span className="txt-3 font-normal"> · tócala y queda guardado</span>}
          </p>
          <div className="grid grid-cols-3 gap-2">
            {categorias.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => tocarCategoria(c.id)}
                aria-pressed={categoriaId === c.id}
                className={cn(
                  'min-h-16 rounded-2xl border px-1.5 py-2 flex flex-col items-center justify-center gap-1 text-center active:scale-[0.96] transition-all duration-100',
                  categoriaId === c.id ? 'border-marca-500 bg-marca-500/10 txt' : 'superficie borde txt-2',
                )}
              >
                <Icono nombre={c.icono} size={19} />
                <span className="t-nota leading-tight line-clamp-2">{c.nombre}</span>
              </button>
            ))}
          </div>
          {categorias.length === 0 && (
            <p className="t-nota txt-3 px-1">Este libro no tiene categorías de {tipo}. Agrégalas en Más → Libros y categorías.</p>
          )}
        </div>

        {/* Detalles */}
        {!editando && (
          <button
            type="button"
            onClick={() => setDetalles((d) => !d)}
            className="w-full flex items-center justify-center gap-1.5 t-fila font-medium text-marca-600 dark:text-marca-500 min-h-10"
          >
            <Icono nombre={detalles ? 'chevron-up' : 'chevron-down'} size={16} />
            {detalles ? 'Menos detalles' : 'Fecha, cliente, nota o foto'}
          </button>
        )}

        {(detalles || editando) && (
          <div className="space-y-4">
            <Campo etiqueta="Fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value || hoyPanama())} />
            {fuentes.length > 0 && (
              <Selector
                etiqueta={tipo === 'ingreso' ? 'Cliente o producto' : 'Cliente, producto o negocio'}
                value={fuenteId ?? ''}
                onChange={(e) => setFuenteId(e.target.value || null)}
              >
                <option value="">Ninguno</option>
                {fuentes.map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
              </Selector>
            )}
            <div>
              <p className="t-nota font-medium txt-2 mb-1.5 px-1">Cómo se pagó</p>
              <div className="flex flex-wrap gap-2">
                {METODOS.map((m) => (
                  <Chip key={m} activo={metodo === m} onClick={() => setMetodo(metodo === m ? null : m)}>
                    {NOMBRE_METODO[m]}
                  </Chip>
                ))}
              </div>
            </div>
            <Campo etiqueta="Nota" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej.: Netflix, pañales talla 3" maxLength={300} />
            <div>
              <p className="t-nota font-medium txt-2 mb-1.5 px-1">Foto del recibo</p>
              {reciboId ? (
                <div className="flex items-center gap-3">
                  <a href={`/api/recibos/${reciboId}`} target="_blank" rel="noreferrer">
                    <img src={`/api/recibos/${reciboId}`} alt="Recibo" className="w-20 h-20 object-cover rounded-2xl borde border" />
                  </a>
                  {!soloLectura && (
                    <Boton variante="secundario" onClick={() => setReciboId(null)}>Quitar</Boton>
                  )}
                </div>
              ) : (
                <label className={cn(
                  'flex items-center justify-center gap-2 min-h-12 rounded-2xl border border-dashed borde txt-2 t-fila font-medium',
                  subiendo && 'opacity-60',
                )}>
                  <Icono nombre="camera" size={18} />
                  {subiendo ? 'Subiendo…' : 'Tomar o elegir foto'}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    disabled={subiendo}
                    onChange={(e) => void elegirFoto(e.target.files?.[0])}
                  />
                </label>
              )}
            </div>
          </div>
        )}
      </fieldset>
    </Hoja>
  );
}

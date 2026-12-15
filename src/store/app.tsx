/**
 * Estado de la app: quién soy, mis libros y categorías, el mes y el libro
 * que estoy mirando, y los avisos.
 *
 * Los datos de cada pantalla no viven acá: cada una los pide con useDatos y
 * se vuelven a pedir solos cuando algo cambia (aquí o en el otro teléfono).
 */

import {
  createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import type { Base, Categoria, Fuente, Libro, LiveEvent, Persona } from '@shared/tipos';
import { hoyPanama, periodoDe } from '@shared/quincena';
import { api, ApiError, get } from '../api/client.ts';
import { live, type EstadoLive } from '../api/live.ts';

export interface Aviso {
  id: number;
  texto: string;
  tipo: 'ok' | 'error';
  deshacer?: () => void;
}

interface Valor {
  cargando: boolean;
  instalado: boolean;
  base: Base | null;
  version: number;
  aviso: Aviso | null;
  estadoLive: EstadoLive;
  enLinea: string[];
  /** Libro que se está mirando en Inicio, Movimientos y Resumen. null = todos. */
  libroActivo: string | null;
  periodo: string;

  entrar: (email: string, password: string) => Promise<void>;
  instalar: (d: Parameters<typeof api.instalar>[0]) => Promise<void>;
  salir: () => Promise<void>;
  recargarBase: () => Promise<void>;
  /** Algo cambió: las pantallas vuelven a pedir sus datos. */
  tocar: () => void;
  avisar: (texto: string, tipo?: 'ok' | 'error', deshacer?: () => void) => void;
  cerrarAviso: () => void;
  setLibroActivo: (id: string | null) => void;
  setPeriodo: (p: string) => void;

  esDueno: boolean;
  libros: Libro[];
  libro: (id: string | null | undefined) => Libro | undefined;
  categoria: (id: string | null | undefined) => Categoria | undefined;
  fuente: (id: string | null | undefined) => Fuente | undefined;
  persona: (id: string | null | undefined) => Persona | undefined;
}

const Ctx = createContext<Valor | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [cargando, setCargando] = useState(true);
  const [instalado, setInstalado] = useState(true);
  const [base, setBase] = useState<Base | null>(null);
  const [version, setVersion] = useState(0);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [estadoLive, setEstadoLive] = useState<EstadoLive>('desconectado');
  const [enLinea, setEnLinea] = useState<string[]>([]);
  const [libroActivo, setLibroActivoState] = useState<string | null>(() => {
    try { return localStorage.getItem('gg:libro') || null; } catch { return null; }
  });
  const [periodo, setPeriodo] = useState(() => periodoDe(hoyPanama()));
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  const recargarBase = useCallback(async () => {
    const b = await get<Base>('/api/base');
    setBase(b);
  }, []);

  const tocar = useCallback(() => setVersion((v) => v + 1), []);

  const avisar = useCallback((texto: string, tipo: 'ok' | 'error' = 'ok', deshacer?: () => void) => {
    if (temporizador.current) clearTimeout(temporizador.current);
    setAviso({ id: Date.now(), texto, tipo, deshacer });
    temporizador.current = setTimeout(() => setAviso(null), deshacer ? 5000 : 2800);
  }, []);

  const cerrarAviso = useCallback(() => setAviso(null), []);

  // Arranque: ¿hay sesión? ¿está instalado?
  useEffect(() => {
    (async () => {
      try {
        await recargarBase();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          const { instalado: inst } = await api.estado().catch(() => ({ instalado: true }));
          setInstalado(inst);
        }
        setBase(null);
      } finally {
        setCargando(false);
      }
    })();
  }, [recargarBase]);

  // Tiempo real: lo que hace el otro teléfono llega solo.
  useEffect(() => {
    if (!base) return;
    live.conectar();
    const quitarEstado = live.alCambiarEstado(setEstadoLive);
    const quitar = live.al((ev: LiveEvent) => {
      if (ev.kind === 'hello' || ev.kind === 'presence') {
        setEnLinea(ev.online);
        return;
      }
      if (ev.kind === 'cambio') {
        if (ev.que === 'base') void recargarBase().catch(() => {});
        setVersion((v) => v + 1);
      }
    });
    return () => {
      quitar();
      quitarEstado();
      live.desconectar();
    };
  }, [base?.yo.id, recargarBase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Si un libro dejó de estar visible (le quitaron el permiso), se vuelve a "todos".
  useEffect(() => {
    if (base && libroActivo && !base.libros.some((l) => l.id === libroActivo)) setLibroActivoState(null);
  }, [base, libroActivo]);

  const setLibroActivo = useCallback((id: string | null) => {
    setLibroActivoState(id);
    try { localStorage.setItem('gg:libro', id ?? ''); } catch { /* sin almacenamiento, no pasa nada */ }
  }, []);

  const entrar = useCallback(async (email: string, password: string) => {
    await api.entrar(email, password);
    await recargarBase();
  }, [recargarBase]);

  const instalar = useCallback(async (d: Parameters<typeof api.instalar>[0]) => {
    await api.instalar(d);
    setInstalado(true);
    await recargarBase();
  }, [recargarBase]);

  const salir = useCallback(async () => {
    await api.salir().catch(() => {});
    setBase(null);
  }, []);

  const valor = useMemo<Valor>(() => {
    const libros = (base?.libros ?? []).filter((l) => !l.archivado);
    const porId = <T extends { id: string }>(lista: T[]) => {
      const m = new Map(lista.map((x) => [x.id, x]));
      return (id: string | null | undefined) => (id ? m.get(id) : undefined);
    };
    return {
      cargando, instalado, base, version, aviso, estadoLive, enLinea, libroActivo, periodo,
      entrar, instalar, salir, recargarBase, tocar, avisar, cerrarAviso, setLibroActivo, setPeriodo,
      esDueno: base?.yo.rol === 'dueno',
      libros,
      libro: porId(base?.libros ?? []),
      categoria: porId(base?.categorias ?? []),
      fuente: porId(base?.fuentes ?? []),
      persona: porId(base?.personas ?? []),
    };
  }, [cargando, instalado, base, version, aviso, estadoLive, enLinea, libroActivo, periodo,
    entrar, instalar, salir, recargarBase, tocar, avisar, cerrarAviso, setLibroActivo]);

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useApp(): Valor {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp necesita <AppProvider>');
  return v;
}

/**
 * Pide datos al servidor y los vuelve a pedir cuando algo cambia.
 * Mientras recarga, sigue mostrando lo anterior (sin parpadeos), salvo que
 * cambie la ruta: ahí sí se limpia, para no mostrar otro mes por error.
 */
export function useDatos<T>(ruta: string | null) {
  const { version } = useApp();
  const [estado, setEstado] = useState<{ ruta: string | null; datos: T | null; error: string | null }>(
    { ruta: null, datos: null, error: null },
  );

  useEffect(() => {
    if (!ruta) return;
    let vivo = true;
    get<T>(ruta)
      .then((d) => { if (vivo) setEstado({ ruta, datos: d, error: null }); })
      .catch((e: unknown) => {
        if (vivo) setEstado((s) => ({ ruta, datos: s.ruta === ruta ? s.datos : null, error: e instanceof Error ? e.message : 'Error' }));
      });
    return () => { vivo = false; };
  }, [ruta, version]);

  const vigente = estado.ruta === ruta;
  return {
    datos: vigente ? estado.datos : null,
    error: vigente ? estado.error : null,
    cargando: !vigente || (estado.datos === null && estado.error === null),
  };
}

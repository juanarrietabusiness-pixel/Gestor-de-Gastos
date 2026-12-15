/**
 * Cliente HTTP. Fino a propósito: cada pantalla pide lo suyo.
 *
 * Las contraseñas pasan siempre por derivarClave: la contraseña de verdad
 * nunca sale del teléfono (ver shared/kdf.ts).
 */

import { derivarClave } from '@shared/kdf';

export class ApiError extends Error {
  constructor(public status: number, mensaje: string) {
    super(mensaje);
  }
}

async function pedir<T>(ruta: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(ruta, {
      ...init,
      credentials: 'same-origin',
      headers: {
        ...(init.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError(0, 'Sin conexión. Revisa el internet e intenta de nuevo.');
  }

  const texto = await res.text();
  let data: unknown = null;
  try {
    data = texto ? JSON.parse(texto) : null;
  } catch {
    // Una respuesta que no es JSON (por ejemplo un error del borde).
  }
  if (!res.ok) {
    throw new ApiError(res.status, (data as { error?: string } | null)?.error ?? `Error ${res.status}`);
  }
  return data as T;
}

export const get = <T>(ruta: string) => pedir<T>(ruta);
export const post = <T>(ruta: string, body: unknown = {}) =>
  pedir<T>(ruta, { method: 'POST', body: JSON.stringify(body) });
export const put = <T>(ruta: string, body: unknown) =>
  pedir<T>(ruta, { method: 'PUT', body: JSON.stringify(body) });
export const del = <T>(ruta: string) => pedir<T>(ruta, { method: 'DELETE' });

export const api = {
  estado: () => get<{ instalado: boolean }>('/api/status'),

  instalar: async (d: { email: string; password: string; displayName: string; householdName: string; setupKey: string }) =>
    post('/api/setup', { ...d, currency: 'USD', password: await derivarClave(d.password, d.email) }),

  entrar: async (email: string, password: string) =>
    post('/api/login', { email, password: await derivarClave(password, email) }),

  salir: () => post('/api/logout'),

  invitar: async (d: { email: string; password: string; displayName: string; libros: string[] }) =>
    post<{ id: string }>('/api/invite', { ...d, password: await derivarClave(d.password, d.email) }),

  cambiarPassword: async (email: string, actual: string, nueva: string) =>
    post('/api/password', {
      currentPassword: await derivarClave(actual, email),
      newPassword: await derivarClave(nueva, email),
    }),

  subirRecibo: (archivo: Blob) =>
    pedir<{ id: string }>('/api/recibos', {
      method: 'POST', body: archivo, headers: { 'Content-Type': archivo.type || 'image/jpeg' },
    }),
};

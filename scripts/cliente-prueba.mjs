/**
 * Ayudas para las pruebas de punta a punta contra `wrangler dev` local.
 *
 * Uso típico:
 *   npx wrangler d1 migrations apply gastos-db --local
 *   npx wrangler dev --local --port 8805     (con SETUP_KEY = "clave-de-prueba" en .dev.vars)
 *   node scripts/prueba-fase1.mjs http://127.0.0.1:8805
 *
 * Cada prueba espera una base limpia (borrar .wrangler/state antes).
 */

import { webcrypto } from 'node:crypto';

export const URL_BASE = process.argv[2] ?? 'http://127.0.0.1:8805';
export const SETUP_KEY = process.env.SETUP_KEY ?? 'clave-de-prueba';

const enc = new TextEncoder();

/** La misma derivación que shared/kdf.ts: la contraseña nunca viaja tal cual. */
export async function derivar(password, email) {
  const material = await webcrypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await webcrypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`gg:v1:${email.trim().toLowerCase()}`), iterations: 210_000 },
    material, 256,
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class Cliente {
  constructor(nombre) {
    this.nombre = nombre;
    this.cookie = '';
  }

  async pedir(metodo, ruta, body, { esperar } = {}) {
    const res = await fetch(URL_BASE + ruta, {
      method: metodo,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const texto = await res.text();
    let data = null;
    try { data = texto ? JSON.parse(texto) : null; } catch { data = texto; }
    if (esperar !== undefined) {
      if (res.status !== esperar) {
        throw new Error(`${this.nombre} ${metodo} ${ruta}: esperaba ${esperar} y vino ${res.status} ${texto.slice(0, 300)}`);
      }
    } else if (!res.ok) {
      throw new Error(`${this.nombre} ${metodo} ${ruta}: ${res.status} ${texto.slice(0, 300)}`);
    }
    return data;
  }

  get(ruta, o) { return this.pedir('GET', ruta, undefined, o); }
  post(ruta, body = {}, o) { return this.pedir('POST', ruta, body, o); }
  put(ruta, body = {}, o) { return this.pedir('PUT', ruta, body, o); }
  del(ruta, o) { return this.pedir('DELETE', ruta, undefined, o); }

  async instalar(email, password, nombre) {
    return this.post('/api/setup', {
      setupKey: SETUP_KEY, email, password: await derivar(password, email), displayName: nombre,
      householdName: 'Nuestra casa', currency: 'USD',
    });
  }

  async entrar(email, password) {
    return this.post('/api/login', { email, password: await derivar(password, email) });
  }
}

let fallas = 0;
export function comprobar(condicion, mensaje) {
  if (condicion) {
    console.log(`  ✓ ${mensaje}`);
  } else {
    fallas += 1;
    console.log(`  ✗ ${mensaje}`);
  }
}

export function igual(real, esperado, mensaje) {
  const ok = JSON.stringify(real) === JSON.stringify(esperado);
  comprobar(ok, ok ? mensaje : `${mensaje} (esperaba ${JSON.stringify(esperado)}, vino ${JSON.stringify(real)})`);
}

export function terminar() {
  if (fallas > 0) {
    console.log(`\n${fallas} comprobación(es) fallaron`);
    process.exit(1);
  }
  console.log('\nTodo bien');
}

export const usd = (centavos) => (centavos / 100).toFixed(2);

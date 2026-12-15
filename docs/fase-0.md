# Fase 0 — Qué se reutiliza

Fecha: 15 de diciembre de 2026.

## Respaldo

La base de producción (`gastos-db`) tenía un solo dato real: el hogar de Juan y su
cuenta. Lo demás eran categorías y jarras de ejemplo. Antes de tocar nada se copiaron
a tablas `respaldo_202612_*` dentro de la misma base (hogar, miembro, economías,
categorías y jarras). Las tablas viejas no se borran.

## Se conserva

| Pieza | Por qué |
|---|---|
| Worker + D1 + Durable Object (tiempo real) | Ya está desplegado y anda; el cambio de un teléfono llega al otro. |
| Cuentas con contraseña (`worker/auth.ts`, `shared/kdf.ts`) | Segura: la contraseña no sale del teléfono y la sesión vive en una cookie HttpOnly. La cuenta de Juan sigue igual. |
| Ayudas HTTP (`worker/http.ts`) | Validación de montos, textos y fechas ya probada. |
| Dinero en centavos (`shared/money.ts`) | Evita errores de redondeo. |
| PWA instalable (manifest, iconos, service worker) | La app se instala en el celular. |
| Diseño (colores, claro/oscuro, `index.css`) y piezas base (botón, campo, hoja, tarjeta) | Pensadas para el pulgar. |
| Pantalla de acceso | Igual que antes. |
| Flujos de GitHub (verificar, publicar) | Publican en Cloudflare con un botón. |
| Consejero | Se adapta a los libros; queda apagado hasta tener la clave de Claude. |

## Se reemplaza

- Cuentas bancarias, jarras, economías, papelera y pagos habituales: el nuevo modelo usa
  **libros** (Juancito Ads, Baby Caleb, Hogar), **categorías por grupo**, **movimientos**,
  **pagos fijos con quincenas**, **deudas** y **cierres de mes**.
- Las pantallas viejas (Jarras, Cuentas, Estadísticas) pasan a cuatro: **Inicio,
  Movimientos, Resumen y Más**, más el botón **+** para registrar en segundos.

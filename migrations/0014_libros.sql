-- Una sola app para tres libros: Juancito Ads, Baby Caleb y Hogar.
--
-- Esta migracion solo AGREGA. Las tablas viejas (account, tx, jar, entity...)
-- quedan como estaban: no se borra nada, y la cuenta de Juan sigue entrando
-- igual. Los libros, categorias y pagos fijos de cada hogar se cargan desde
-- el codigo (worker/plantilla.ts) la primera vez que alguien entra.

-- Quien manda. El primero de cada hogar es el dueño.
ALTER TABLE member ADD COLUMN rol TEXT NOT NULL DEFAULT 'miembro';
UPDATE member SET rol = 'dueno'
 WHERE id IN (
   SELECT m.id FROM member m
    WHERE m.created_at = (SELECT MIN(created_at) FROM member WHERE household_id = m.household_id)
 );

CREATE TABLE libro (
  id              TEXT PRIMARY KEY,
  household_id    TEXT NOT NULL REFERENCES household(id) ON DELETE CASCADE,
  nombre          TEXT NOT NULL,
  tipo            TEXT NOT NULL DEFAULT 'negocio',      -- negocio | hogar
  color           TEXT NOT NULL DEFAULT '#10b981',
  icono           TEXT NOT NULL DEFAULT 'briefcase',
  -- Sobre que se calcula el diezmo al cerrar el mes: los ingresos, el capital
  -- en banco, o nada.
  diezmo_base     TEXT,                                 -- ingresos | capital | NULL
  diezmo_bp       INTEGER NOT NULL DEFAULT 1200,        -- 12 %
  generosidad_bp  INTEGER NOT NULL DEFAULT 0,           -- 1 % = 100
  orden           INTEGER NOT NULL DEFAULT 0,
  archivado       INTEGER NOT NULL DEFAULT 0,
  creado_en       INTEGER NOT NULL
);
CREATE INDEX idx_libro_hogar ON libro(household_id, orden);

-- Que libros ve cada persona que no es dueña.
CREATE TABLE permiso (
  member_id  TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  libro_id   TEXT NOT NULL REFERENCES libro(id) ON DELETE CASCADE,
  PRIMARY KEY (member_id, libro_id)
);

CREATE TABLE categoria (
  id          TEXT PRIMARY KEY,
  libro_id    TEXT NOT NULL REFERENCES libro(id) ON DELETE CASCADE,
  nombre      TEXT NOT NULL,
  tipo        TEXT NOT NULL,                  -- gasto | ingreso
  grupo       TEXT NOT NULL DEFAULT 'Otros gastos',
  deducible   INTEGER NOT NULL DEFAULT 0,
  icono       TEXT NOT NULL DEFAULT 'tag',
  orden       INTEGER NOT NULL DEFAULT 0,
  archivado   INTEGER NOT NULL DEFAULT 0,
  creado_en   INTEGER NOT NULL
);
CREATE INDEX idx_categoria_libro ON categoria(libro_id, orden);

-- De quien entra la plata: un cliente, un producto o un negocio.
CREATE TABLE fuente (
  id          TEXT PRIMARY KEY,
  libro_id    TEXT NOT NULL REFERENCES libro(id) ON DELETE CASCADE,
  nombre      TEXT NOT NULL,
  tipo        TEXT NOT NULL DEFAULT 'cliente',   -- cliente | producto | negocio
  orden       INTEGER NOT NULL DEFAULT 0,
  archivado   INTEGER NOT NULL DEFAULT 0,
  creado_en   INTEGER NOT NULL
);
CREATE INDEX idx_fuente_libro ON fuente(libro_id, orden);

-- Fotos de recibos. Se guardan comprimidas en el telefono antes de subir.
CREATE TABLE recibo (
  id            TEXT PRIMARY KEY,
  household_id  TEXT NOT NULL REFERENCES household(id) ON DELETE CASCADE,
  tipo_mime     TEXT NOT NULL,
  datos         BLOB NOT NULL,
  tamano        INTEGER NOT NULL,
  creado_por    TEXT REFERENCES member(id) ON DELETE SET NULL,
  creado_en     INTEGER NOT NULL
);

CREATE TABLE movimiento (
  id            TEXT PRIMARY KEY,
  household_id  TEXT NOT NULL REFERENCES household(id) ON DELETE CASCADE,
  libro_id      TEXT NOT NULL REFERENCES libro(id),
  tipo          TEXT NOT NULL,                 -- gasto | ingreso
  monto         INTEGER NOT NULL CHECK (monto > 0),   -- centavos
  fecha         TEXT NOT NULL,                 -- YYYY-MM-DD
  categoria_id  TEXT REFERENCES categoria(id) ON DELETE SET NULL,
  fuente_id     TEXT REFERENCES fuente(id) ON DELETE SET NULL,
  metodo        TEXT,                          -- efectivo | tarjeta | transferencia | yappy | otro
  nota          TEXT,
  recibo_id     TEXT REFERENCES recibo(id) ON DELETE SET NULL,
  pago_id       TEXT,
  creado_por    TEXT REFERENCES member(id) ON DELETE SET NULL,
  creado_en     INTEGER NOT NULL,
  editado_en    INTEGER NOT NULL
);
CREATE INDEX idx_mov_hogar_fecha ON movimiento(household_id, fecha);
CREATE INDEX idx_mov_libro_fecha ON movimiento(libro_id, fecha);

-- Pagos fijos (y cobros fijos): alquiler, honorarios, membresias, clientes.
CREATE TABLE recurrente (
  id            TEXT PRIMARY KEY,
  household_id  TEXT NOT NULL REFERENCES household(id) ON DELETE CASCADE,
  libro_id      TEXT NOT NULL REFERENCES libro(id) ON DELETE CASCADE,
  tipo          TEXT NOT NULL,                 -- gasto | ingreso
  nombre        TEXT NOT NULL,
  monto         INTEGER NOT NULL DEFAULT 0,    -- total del mes (o del año, si es anual)
  frecuencia    TEXT NOT NULL,                 -- mensual | quincenal | anual
  dia           INTEGER NOT NULL DEFAULT 30,   -- 1..31 (mensual y anual)
  mes           INTEGER,                       -- 1..12 (anual)
  categoria_id  TEXT REFERENCES categoria(id) ON DELETE SET NULL,
  fuente_id     TEXT REFERENCES fuente(id) ON DELETE SET NULL,
  desde         TEXT NOT NULL,                 -- YYYY-MM
  hasta         TEXT,                          -- YYYY-MM, ultimo mes incluido
  activo        INTEGER NOT NULL DEFAULT 1,
  formula       TEXT,                          -- diezmo: 12 % de los ingresos esperados del libro
  nota          TEXT,
  creado_por    TEXT REFERENCES member(id) ON DELETE SET NULL,
  creado_en     INTEGER NOT NULL,
  editado_en    INTEGER NOT NULL
);
CREATE INDEX idx_rec_hogar ON recurrente(household_id);

-- Un pago por recurrente y periodo (dos si es por quincena).
CREATE TABLE pago (
  id             TEXT PRIMARY KEY,
  household_id   TEXT NOT NULL REFERENCES household(id) ON DELETE CASCADE,
  recurrente_id  TEXT NOT NULL REFERENCES recurrente(id) ON DELETE CASCADE,
  libro_id       TEXT NOT NULL REFERENCES libro(id) ON DELETE CASCADE,
  periodo        TEXT NOT NULL,                -- YYYY-MM
  quincena       INTEGER NOT NULL DEFAULT 0,   -- 0 = mensual, 1 = el 15, 2 = el 30
  fecha          TEXT NOT NULL,                -- YYYY-MM-DD en que vence
  monto          INTEGER NOT NULL,
  monto_plan     INTEGER NOT NULL,             -- el del pago fijo; vuelve a este al deshacer
  estado         TEXT NOT NULL DEFAULT 'pendiente',   -- pendiente | pagado | omitido
  movimiento_id  TEXT REFERENCES movimiento(id) ON DELETE SET NULL,
  marcado_por    TEXT REFERENCES member(id) ON DELETE SET NULL,
  marcado_en     INTEGER,
  UNIQUE (recurrente_id, periodo, quincena)
);
CREATE INDEX idx_pago_hogar_periodo ON pago(household_id, periodo);

CREATE TABLE deuda (
  id             TEXT PRIMARY KEY,
  household_id   TEXT NOT NULL REFERENCES household(id) ON DELETE CASCADE,
  libro_id       TEXT NOT NULL REFERENCES libro(id) ON DELETE CASCADE,
  direccion      TEXT NOT NULL,                -- debo | me_deben
  persona        TEXT NOT NULL,
  concepto       TEXT,
  monto_inicial  INTEGER NOT NULL CHECK (monto_inicial > 0),
  fecha          TEXT NOT NULL,
  creado_por     TEXT REFERENCES member(id) ON DELETE SET NULL,
  creado_en      INTEGER NOT NULL
);
CREATE INDEX idx_deuda_hogar ON deuda(household_id);

CREATE TABLE abono (
  id          TEXT PRIMARY KEY,
  deuda_id    TEXT NOT NULL REFERENCES deuda(id) ON DELETE CASCADE,
  monto       INTEGER NOT NULL CHECK (monto > 0),
  fecha       TEXT NOT NULL,
  nota        TEXT,
  creado_por  TEXT REFERENCES member(id) ON DELETE SET NULL,
  creado_en   INTEGER NOT NULL
);
CREATE INDEX idx_abono_deuda ON abono(deuda_id);

-- La foto de cada libro al cerrar el mes. Las del Excel entran como 'importado'.
CREATE TABLE cierre (
  id            TEXT PRIMARY KEY,
  household_id  TEXT NOT NULL REFERENCES household(id) ON DELETE CASCADE,
  libro_id      TEXT NOT NULL REFERENCES libro(id) ON DELETE CASCADE,
  periodo       TEXT NOT NULL,
  ingresos      INTEGER NOT NULL,
  gastos        INTEGER NOT NULL,
  capital       INTEGER NOT NULL,
  diezmo        INTEGER NOT NULL DEFAULT 0,
  generosidad   INTEGER NOT NULL DEFAULT 0,
  origen        TEXT NOT NULL DEFAULT 'app',  -- app | importado
  cerrado_por   TEXT REFERENCES member(id) ON DELETE SET NULL,
  cerrado_en    INTEGER NOT NULL,
  UNIQUE (libro_id, periodo)
);

-- Meses congelados: no se puede cargar, cambiar ni borrar nada con esa fecha.
CREATE TABLE mes_cerrado (
  household_id  TEXT NOT NULL REFERENCES household(id) ON DELETE CASCADE,
  periodo       TEXT NOT NULL,
  cerrado_por   TEXT REFERENCES member(id) ON DELETE SET NULL,
  cerrado_en    INTEGER NOT NULL,
  PRIMARY KEY (household_id, periodo)
);

-- Llaves para conectar Claude (MCP). Se guarda solo el hash.
CREATE TABLE clave_mcp (
  token_hash  TEXT PRIMARY KEY,
  prefijo     TEXT NOT NULL,
  member_id   TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  nombre      TEXT NOT NULL,
  creado_en   INTEGER NOT NULL,
  usado_en    INTEGER
);
CREATE INDEX idx_clave_member ON clave_mcp(member_id);

-- Quien hizo que.
CREATE TABLE bitacora (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id  TEXT NOT NULL REFERENCES household(id) ON DELETE CASCADE,
  member_id     TEXT REFERENCES member(id) ON DELETE SET NULL,
  accion        TEXT NOT NULL,
  detalle       TEXT NOT NULL,
  libro_id      TEXT,
  creado_en     INTEGER NOT NULL
);
CREATE INDEX idx_bitacora_hogar ON bitacora(household_id, creado_en);

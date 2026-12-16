-- "Ajustar saldo de hoy": lo que dice el banco de un libro en un día cualquiera.
--
-- Desde ahí la app estima el saldo sumando solo lo que pase DESPUÉS (con fecha
-- posterior, o del mismo día pero registrado después del ajuste). No toca
-- ningún mes: los cierres siguen mandando sobre un ajuste anterior a ellos.
-- Solo agrega una tabla.

CREATE TABLE ajuste_saldo (
  id            TEXT PRIMARY KEY,
  household_id  TEXT NOT NULL REFERENCES household(id) ON DELETE CASCADE,
  libro_id      TEXT NOT NULL REFERENCES libro(id) ON DELETE CASCADE,
  fecha         TEXT NOT NULL,                 -- YYYY-MM-DD, hora de Panamá
  saldo         INTEGER NOT NULL,              -- centavos
  creado_por    TEXT REFERENCES member(id) ON DELETE SET NULL,
  creado_en     INTEGER NOT NULL
);
CREATE INDEX idx_ajuste_libro ON ajuste_saldo(libro_id, fecha);

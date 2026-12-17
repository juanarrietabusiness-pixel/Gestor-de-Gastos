-- Mover plata entre cuentas: baja en una y sube en la otra.
-- No es gasto ni ingreso, así que no toca la ganancia, solo el saldo.
CREATE TABLE traspaso (
  id              TEXT PRIMARY KEY,
  household_id    TEXT NOT NULL REFERENCES household(id) ON DELETE CASCADE,
  desde_libro_id  TEXT NOT NULL REFERENCES libro(id) ON DELETE CASCADE,
  hacia_libro_id  TEXT NOT NULL REFERENCES libro(id) ON DELETE CASCADE,
  monto           INTEGER NOT NULL,
  fecha           TEXT NOT NULL,                -- YYYY-MM-DD
  nota            TEXT,
  pago_id         TEXT REFERENCES pago(id) ON DELETE SET NULL,
  creado_por      TEXT REFERENCES member(id) ON DELETE SET NULL,
  creado_en       INTEGER NOT NULL,
  editado_en      INTEGER NOT NULL
);
CREATE INDEX idx_traspaso_desde ON traspaso(desde_libro_id, fecha);
CREATE INDEX idx_traspaso_hacia ON traspaso(hacia_libro_id, fecha);

-- Un pago fijo que va a otra cuenta (por ejemplo, el ahorro de cada mes).
ALTER TABLE recurrente ADD COLUMN hacia_libro_id TEXT REFERENCES libro(id) ON DELETE SET NULL;
-- El traspaso que se hizo al marcar Listo ese pago.
ALTER TABLE pago ADD COLUMN traspaso_id TEXT REFERENCES traspaso(id) ON DELETE SET NULL;

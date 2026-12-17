-- Una cuenta de ahorro puede ser de un negocio (una reserva de la empresa) o
-- de los dueños (NULL). Con eso, mover plata de un negocio a un ahorro de los
-- dueños queda como retiro, y dentro del mismo negocio como transferencia.
ALTER TABLE libro ADD COLUMN de_libro_id TEXT;

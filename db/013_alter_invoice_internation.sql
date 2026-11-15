USE `personal`;

-- Marca si la factura es internacional. Booleano (TINYINT(1) en MySQL), FALSE por defecto.
-- NOT NULL con DEFAULT: las facturas existentes quedan como no internacionales (0) automáticamente.
ALTER TABLE `invoice`
	ADD COLUMN `INTERNATION` BOOLEAN NOT NULL DEFAULT FALSE;

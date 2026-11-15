USE `personal`;

-- Quién creó la factura (el usuario autenticado que la dio de alta, no el dueño de la factura).
-- La rellena el backend al crearla. NOT NULL: toda factura tiene un creador.
-- RESTRICT, igual que USER_ID: para borrar un usuario hay que tratar antes lo que creó.
--
-- Orden para una base de datos que ya tiene facturas (NOT NULL fallaría con filas existentes):
--   1) añadir la columna como NULL, 2) rellenar las facturas existentes, 3) pasarla a NOT NULL.
ALTER TABLE `invoice`
	ADD COLUMN `CREATED_BY` INT NULL DEFAULT NULL AFTER `USER_ID`,
	ADD INDEX `IDX_INVOICE_CREATED_BY` (`CREATED_BY`),
	ADD CONSTRAINT `FK_INVOICE_CREATED_BY` FOREIGN KEY (`CREATED_BY`) REFERENCES `user` (`ID`)
		ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Facturas existentes: se asignan al propio dueño (ajusta si el creador real era otro).
UPDATE `invoice` SET `CREATED_BY` = `USER_ID` WHERE `CREATED_BY` IS NULL;

ALTER TABLE `invoice`
	MODIFY COLUMN `CREATED_BY` INT NOT NULL;

USE `personal`;

-- Comentarios sobre una factura. Un comentario lo escribe un usuario (CREATED_BY) y pertenece a una factura.
-- COMMENT: comentarios cortos (cliente y contable), hasta 2000 caracteres. VARCHAR (no TEXT) porque es breve,
-- se guarda en la propia fila y se puede indexar/filtrar sin complicaciones.
-- RESTRICT (igual que `invoice`): para borrar una factura o un usuario hay que quitar antes sus comentarios.
CREATE TABLE IF NOT EXISTS `comment` (
	`ID` INT NOT NULL AUTO_INCREMENT,
	`CREATED` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`MODIFIED` DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
	`CREATED_BY` INT NOT NULL,
	`INVOICE_ID` INT NOT NULL,
	`COMMENT` VARCHAR(2000) NOT NULL,
	PRIMARY KEY (`ID`) USING BTREE,
	INDEX `IDX_COMMENT_INVOICE` (`INVOICE_ID`, `CREATED`) USING BTREE,
	INDEX `IDX_COMMENT_CREATED_BY` (`CREATED_BY`) USING BTREE,
	CONSTRAINT `FK_COMMENT_INVOICE` FOREIGN KEY (`INVOICE_ID`) REFERENCES `invoice` (`ID`)
		ON DELETE RESTRICT ON UPDATE RESTRICT,
	CONSTRAINT `FK_COMMENT_CREATED_BY` FOREIGN KEY (`CREATED_BY`) REFERENCES `user` (`ID`)
		ON DELETE RESTRICT ON UPDATE RESTRICT
)
ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_0900_ai_ci;

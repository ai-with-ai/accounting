USE `personal`;

-- Relaciones entre usuarios. De momento un único tipo:
--   USER_1 IS_SUPERVISOR_OF USER_2   →  el contable USER_1 supervisa al cliente USER_2.
-- Un cliente puede tener varios contables y un contable varios clientes.
--
-- Lo que MySQL no puede comprobar (CHECK no admite subconsultas a otra tabla) lo valida el backend al crear
-- la relación: USER_1 debe tener PROFILE = 'ACCOUNTANT' y USER_2 PROFILE = 'CUSTOMER'.
CREATE TABLE IF NOT EXISTS `relationship` (
	`ID` INT NOT NULL AUTO_INCREMENT,
	`CREATED` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`MODIFIED` DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
	`USER_1` INT NOT NULL,
	`REL_TYPE` ENUM('IS_SUPERVISOR_OF') NOT NULL,
	`USER_2` INT NOT NULL,
	PRIMARY KEY (`ID`) USING BTREE,
	UNIQUE INDEX `UQ_RELATIONSHIP` (`USER_1`, `REL_TYPE`, `USER_2`) USING BTREE,
	INDEX `IDX_RELATIONSHIP_USER_2` (`USER_2`, `REL_TYPE`) USING BTREE,
	-- RESTRICT (sin CASCADE) a propósito: MySQL no permite un CHECK sobre columnas que tienen una clave foránea con
	-- acción referencial (error 3823). Así se conserva el CHECK y, igual que con `invoice`, para borrar un usuario
	-- hay que quitar antes sus relaciones.
	CONSTRAINT `FK_RELATIONSHIP_USER_1` FOREIGN KEY (`USER_1`) REFERENCES `user` (`ID`)
		ON DELETE RESTRICT ON UPDATE RESTRICT,
	CONSTRAINT `FK_RELATIONSHIP_USER_2` FOREIGN KEY (`USER_2`) REFERENCES `user` (`ID`)
		ON DELETE RESTRICT ON UPDATE RESTRICT,
	CONSTRAINT `CHK_RELATIONSHIP_DISTINCT` CHECK (`USER_1` <> `USER_2`)
)
ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_0900_ai_ci;

-- Ejemplo (ajusta los nicks): el contable 'contable1' supervisa al cliente 'cliente1'.
-- INSERT INTO `relationship` (`USER_1`, `REL_TYPE`, `USER_2`)
-- SELECT a.`ID`, 'IS_SUPERVISOR_OF', c.`ID`
--   FROM `user` a JOIN `user` c
--  WHERE a.`NICK` = 'contable1' AND a.`PROFILE` = 'ACCOUNTANT'
--    AND c.`NICK` = 'cliente1'  AND c.`PROFILE` = 'CUSTOMER';

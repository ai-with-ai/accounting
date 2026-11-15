USE `personal`;

-- Qué comentarios de una factura ha leído cada usuario.
-- Una fila por (factura, usuario): LAST_SEEN_COMMENT_ID es el último comentario que ese usuario ha visto en esa factura.
-- Un comentario es "no leído" para un usuario si NO lo escribió él y su ID es mayor que ese valor
-- (si no hay fila, lo son todos los comentarios ajenos). Abrir la factura mueve la marca al último comentario visto.
--
-- Sin clave foránea sobre LAST_SEEN_COMMENT_ID a propósito: es solo un "hasta aquí", no necesita que el comentario
-- siga existiendo. RESTRICT en las otras dos, igual que el resto de tablas.
--
-- Requiere 009 (relationship) y 011 (comment).
CREATE TABLE IF NOT EXISTS `invoice_comment_seen` (
	`CREATED` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`MODIFIED` DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
	`INVOICE_ID` INT NOT NULL,
	`USER_ID` INT NOT NULL,
	`LAST_SEEN_COMMENT_ID` INT NOT NULL,
	PRIMARY KEY (`INVOICE_ID`, `USER_ID`) USING BTREE,
	INDEX `IDX_COMMENT_SEEN_USER` (`USER_ID`) USING BTREE,
	CONSTRAINT `FK_COMMENT_SEEN_INVOICE` FOREIGN KEY (`INVOICE_ID`) REFERENCES `invoice` (`ID`)
		ON DELETE RESTRICT ON UPDATE RESTRICT,
	CONSTRAINT `FK_COMMENT_SEEN_USER` FOREIGN KEY (`USER_ID`) REFERENCES `user` (`ID`)
		ON DELETE RESTRICT ON UPDATE RESTRICT
)
ENGINE=InnoDB
DEFAULT CHARSET=utf8mb4
COLLATE=utf8mb4_0900_ai_ci;

-- Comentarios que YA existen: se dan por leídos para quien puede ver la factura (el dueño, quienes comentaron,
-- los contables que lo supervisan y los administradores). Sin esto, el día que se active, todo lo anterior
-- aparecería como "no leído" para todos. Es idempotente (INSERT IGNORE): se puede volver a ejecutar.
INSERT IGNORE INTO `invoice_comment_seen` (`INVOICE_ID`, `USER_ID`, `LAST_SEEN_COMMENT_ID`)
SELECT m.`INVOICE_ID`, v.`USER_ID`, m.`LAST`
FROM (SELECT `INVOICE_ID`, MAX(`ID`) AS `LAST` FROM `comment` GROUP BY `INVOICE_ID`) m
JOIN (
	SELECT i.`ID` AS `INVOICE_ID`, i.`USER_ID` AS `USER_ID` FROM `invoice` i
	UNION
	SELECT c.`INVOICE_ID`, c.`CREATED_BY` FROM `comment` c
	UNION
	SELECT i.`ID`, r.`USER_1` FROM `invoice` i
		JOIN `relationship` r ON r.`USER_2` = i.`USER_ID` AND r.`REL_TYPE` = 'IS_SUPERVISOR_OF'
	UNION
	SELECT i.`ID`, a.`ID` FROM `invoice` i JOIN `user` a ON a.`PROFILE` = 'ADMIN'
) v ON v.`INVOICE_ID` = m.`INVOICE_ID`;

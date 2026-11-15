USE `personal`;

-- PASSWORD pasa de CHAR(64) (SHA-256 en hex) a VARCHAR(255) para guardar hashes argon2id (~100 caracteres).
-- Ejecutar ANTES de arrancar la versión que usa argon2: sin esta migración no se pueden crear usuarios nuevos
-- ni actualizar el hash en el login.
--
-- Las cuentas existentes siguen funcionando: el hash SHA-256 antiguo se acepta una vez y se sustituye por argon2id
-- en el siguiente login correcto. Cuando todas las cuentas hayan iniciado sesión, esta consulta debe devolver 0:
--   SELECT COUNT(*) FROM `user` WHERE `PASSWORD` NOT LIKE '$argon2id$%';
ALTER TABLE `user`
	MODIFY COLUMN `PASSWORD` VARCHAR(255) NOT NULL;

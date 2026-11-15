USE `personal`;

-- user.PROFILE pasa de VARCHAR libre a ENUM con los tres perfiles de la aplicación:
--   ADMIN       administra todo y ve todas las facturas.
--   CUSTOMER    cliente: emite/recibe facturas y solo ve las suyas.
--   ACCOUNTANT  contable: ve (y puede modificar) las facturas de los clientes que supervisa (tabla `relationship`).

-- 1) Normaliza lo que haya: mayúsculas y sin espacios.
UPDATE `user` SET `PROFILE` = UPPER(TRIM(`PROFILE`));

-- 2) Cualquier valor que no sea uno de los tres se degrada a CUSTOMER (el perfil con menos permisos).
--    Si alguien debía ser ADMIN o ACCOUNTANT, se corrige a mano después de la migración.
UPDATE `user` SET `PROFILE` = 'CUSTOMER' WHERE `PROFILE` NOT IN ('ADMIN', 'CUSTOMER', 'ACCOUNTANT');

-- 3) Convierte la columna. El valor por defecto es el de menos permisos.
ALTER TABLE `user`
	MODIFY COLUMN `PROFILE` ENUM('ADMIN','CUSTOMER','ACCOUNTANT') NOT NULL DEFAULT 'CUSTOMER';

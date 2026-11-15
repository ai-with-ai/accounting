USE `personal`;

-- 1) INTERNATION pasa a llamarse INTRA_COMMUNITY: la marca es de operación intracomunitaria (UE), no "internacional" en general.
-- 2) INTRA_TYPE: si la operación intracomunitaria es de un bien (GOOD) o de un servicio (SERVICE). El modelo 390 reparte
--    las adquisiciones intracomunitarias en casillas distintas según sea bien o servicio (25/26 y 629/630 frente a 551/552 y 637/638);
--    el 349 usa claves distintas (A/E para bienes, I/S para servicios).
-- NULL = no aplica (INTRA_COMMUNITY = 0) o aún sin indicar en facturas anteriores: el cálculo usa entonces su regla por defecto
-- (gastos como servicios, activos como bienes), así que las facturas existentes no cambian de resultado.
--
-- Requiere 013 (columna INTERNATION). Las migraciones 014-016 siguen usando el nombre antiguo: se ejecutan antes que esta.
ALTER TABLE `invoice`
	RENAME COLUMN `INTERNATION` TO `INTRA_COMMUNITY`,
	ADD COLUMN `INTRA_TYPE` ENUM('GOOD', 'SERVICE') NULL DEFAULT NULL AFTER `INTRA_COMMUNITY`;

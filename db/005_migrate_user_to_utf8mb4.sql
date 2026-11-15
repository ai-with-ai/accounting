-- Migra la base de datos y la tabla `user` (creadas en 001 con utf8mb3) a utf8mb4,
-- para que coincidan con `invoice` (004).

ALTER DATABASE `personal`
	CHARACTER SET utf8mb4
	COLLATE utf8mb4_0900_ai_ci;

USE `personal`;

-- Convierte la tabla y todas sus columnas de texto (NICK, EMAIL, NAME, ..., STATUS enum).
ALTER TABLE `user`
	CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

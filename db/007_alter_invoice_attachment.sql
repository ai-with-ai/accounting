USE `personal`;

-- Un archivo adjunto por factura. El archivo vive en disco (portfolio/storage/invoices/...);
-- aquí solo se guardan sus datos. `DOCUMENT` pasa a ser el nombre original del archivo.
ALTER TABLE `invoice`
	ADD COLUMN `DOC_PATH`   VARCHAR(500)  NULL DEFAULT NULL COMMENT 'Ruta relativa dentro de storage/invoices' AFTER `DOCUMENT`,
	ADD COLUMN `DOC_MIME`   VARCHAR(100)  NULL DEFAULT NULL AFTER `DOC_PATH`,
	ADD COLUMN `DOC_SIZE`   INT UNSIGNED  NULL DEFAULT NULL COMMENT 'Bytes' AFTER `DOC_MIME`,
	ADD COLUMN `DOC_SHA256` CHAR(64)      NULL DEFAULT NULL AFTER `DOC_SIZE`;

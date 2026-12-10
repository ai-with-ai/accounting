import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'dotenv';
import mysql from 'mysql2/promise';

const configFile = '.env.mariadb.local';
const host = '127.0.0.1';
const port = 43306;

async function readConfig(path) {
  try {
    return parse(await readFile(path));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`No se encuentra el archivo ${path}.`);
    throw error;
  }
}

async function start() {
  const {
    MARIADB_CLIENT_INI,
    MARIADB_DATABASE: database = 'personal',
    MARIADB_STORAGE_DIR: storageDir,
  } = await readConfig(configFile);
  if (!MARIADB_CLIENT_INI) {
    throw new Error(`Indica la ruta de client.ini en MARIADB_CLIENT_INI dentro de ${configFile}.`);
  }

  const clientPath = resolve(MARIADB_CLIENT_INI);
  const client = await readConfig(clientPath);
  if (client.host !== host || Number(client.port) !== port || !client.user || !client.password) {
    throw new Error(`client.ini debe incluir las credenciales de MariaDB en ${host}:${port}.`);
  }

  const connection = await mysql.createConnection({
    host, port, database, user: client.user, password: client.password, connectTimeout: 3000,
  });
  try {
    const [[{ version }]] = await connection.query('SELECT VERSION() AS version');
    if (!version.includes('MariaDB')) {
      throw new Error(`El servidor en ${host}:${port} no se identifica como MariaDB.`);
    }
    console.log(`Accounting usará ${version} en ${host}:${port}/${database}.`);
  } finally {
    await connection.end();
  }

  const server = spawn(process.execPath, [process.env.npm_execpath, 'start'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      DB_HOST: host,
      DB_PORT: String(port),
      DB_NAME: database,
      DB_USER: client.user,
      DB_PASSWORD: client.password,
      DB_SSL: 'false',
      JWT_SECRET: randomBytes(32).toString('hex'),
      INVOICE_STORAGE_DIR: storageDir ? resolve(storageDir) : join(dirname(clientPath), 'test-storage'),
    },
  });
  server.on('error', reportError);
  server.on('exit', (code) => { process.exitCode = code ?? 1; });
}

function reportError(error) {
  const reason = error.code === 'ECONNREFUSED'
    ? `Arranca MariaDB en ${host}:${port} y vuelve a intentarlo.`
    : error.message;
  console.error(`start:mariadb: ${reason}`);
  process.exitCode = 1;
}

await start().catch(reportError);

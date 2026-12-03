'use strict';

// Runner de pruebas con detección automática de archivos.
//
// Antes `test:unit` y `test:integration` enumeraban a mano 111 y 29 rutas dentro
// de package.json (más de 4.500 caracteres de comando). Eso tenía un fallo
// silencioso: un archivo tests/nuevo.test.js que se olvidara añadir al manifiesto
// NUNCA corría en CI, y nadie se enteraba porque la suite seguía en verde.
//
// Regla actual:
//   · `unit`        = **todos** los tests/*.test.js que no estén en la lista de
//                     integración. Un archivo nuevo entra solo.
//   · `integration` = la lista de abajo, explícita.
//   · `pg`          = los que necesitan un PostgreSQL real (se saltan solos si
//                     no hay URL; ver `test:postgres`).
//
// La lista de integración es explícita a propósito: esas pruebas levantan
// servidores HTTP, sockets y procesos hijos, y conviene saber cuáles son. Si
// alguien añade una prueba de ese estilo y no la apunta aquí, correrá en `unit`
// y fallará de forma ruidosa (nunca silenciosa), que es el lado seguro.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const TESTS_DIR = path.join(ROOT, 'tests');

// Pruebas que levantan servidor(es), sockets o procesos hijos.
const INTEGRATION = [
  'admin-user-report.test.js',
  'card-gacha-integration.test.js',
  'community-http.test.js',
  'cosmetics-tournaments-integration.test.js',
  'daily-bonus-integration.test.js',
  'football-admin-guard.test.js',
  'football-bet-history.test.js',
  'football-fan-pg.test.js',
  'football-http.test.js',
  'football-promotion-media-routes.test.js',
  'football-promotions.test.js',
  'football-quiniela-pg.test.js',
  'football-sockets.test.js',
  'football-stadium-ui.test.js',
  'football-store-pg.test.js',
  'football-transfers-pg.test.js',
  'football-v2-boot.test.js',
  'football-v2-pg-real.test.js',
  'football-v2-preview.test.js',
  'fortune-sockets.test.js',
  'lobby-chat-integration.test.js',
  'lobby-tournament-bracket-integration.test.js',
  'lobby-tournament-payout-integration.test.js',
  'loteria-pg.test.js',
  'loteria-sockets.test.js',
  'moderation-pg.test.js',
  'passport-integration.test.js',
  'seasonal-theme-http.test.js',
  'table-profile-integration.test.js'
];

// Pruebas que necesitan un PostgreSQL real (usadas por scripts/test-postgres.js).
const POSTGRES = [
  'football-v2-pg-real.test.js',
  'football-store-pg.test.js',
  'club-treasury-pg.test.js',
  'moderation-pg.test.js',
  'loteria-pg.test.js',
  'football-quiniela-pg.test.js',
  'football-fan-pg.test.js',
  'football-transfers-pg.test.js'
];

function allTestFiles() {
  return fs.readdirSync(TESTS_DIR)
    .filter(name => name.endsWith('.test.js'))
    .sort();
}

function resolve(names) {
  return names.map(name => path.join(TESTS_DIR, name));
}

// Paralelismo por suite. `unit` se puede repartir entre archivos, pero nunca por
// encima de la CPU real: `tests/football-match-engine.test.js` mide el coste del
// motor con un presupuesto de 8 ms por partido y, con dos núcleos y cuatro
// archivos a la vez, el mismo test baja a ~10 ms y falla por contención (no por
// regresión). `integration` levanta puertos y procesos hijos, así que va de uno
// en uno. FT_TEST_CONCURRENCY permite afinarlo en máquinas grandes.
function concurrencyFor(suite) {
  if (suite !== 'unit') return 1;
  const override = Number(process.env.FT_TEST_CONCURRENCY);
  if (Number.isInteger(override) && override > 0) return override;
  return Math.max(1, Math.min(2, os.availableParallelism()));
}

function main() {
  const suite = String(process.argv[2] || '').trim();
  const known = new Set(allTestFiles());
  // Un nombre en la lista que no existe en disco es un error de mantenimiento:
  // avisar aquí evita que la suite «pase» sin ejecutar lo que se creía.
  const stale = [...INTEGRATION, ...POSTGRES].filter(name => !known.has(name));
  if (stale.length) {
    console.error(`Listas de pruebas desactualizadas (no existen en tests/): ${stale.join(', ')}`);
    process.exit(1);
  }

  let files;
  if (suite === 'unit') {
    const integration = new Set(INTEGRATION);
    files = resolve(allTestFiles().filter(name => !integration.has(name)));
  } else if (suite === 'integration') {
    files = resolve(INTEGRATION);
  } else if (suite === 'pg' || suite === 'postgres') {
    files = resolve(POSTGRES);
  } else {
    console.error('Uso: node scripts/run-tests.js <unit|integration|pg>');
    process.exit(2);
  }

  if (!files.length) {
    console.error(`La suite "${suite}" no tiene archivos.`);
    process.exit(1);
  }

  console.log(`[${suite}] ${files.length} archivo(s) de pruebas.`);
  const args = ['--test'];
  args.push(`--test-concurrency=${concurrencyFor(suite)}`);
  const result = spawnSync(process.execPath, [...args, ...files], {
    stdio: 'inherit',
    cwd: ROOT
  });
  process.exit(Number.isInteger(result.status) ? result.status : 1);
}

main();

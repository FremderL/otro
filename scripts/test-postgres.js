'use strict';

// Ejecuta las pruebas que necesitan un PostgreSQL REAL.
//
// Uso:  DATABASE_URL=postgres://... npm run test:postgres
//
// Los tests crean un esquema temporal y lo borran al terminar, así que la base
// puede ser la de desarrollo. No lo ejecutes contra producción.
//
// Antes este script enumeraba solo 3 archivos, mientras que otras cinco suites
// (`moderation-pg`, `loteria-pg`, `football-quiniela-pg`, `football-fan-pg`,
// `football-transfers-pg`) se auto-saltaban con `skip: !URL`. En CI corrían en el
// job de integración con `DATABASE_URL=''`, así que **nunca** tocaban una base
// real: las rutas SQL de moderación, lotería, quiniela, afición y traspasos no
// tenían cobertura. Ahora la lista es única (scripts/run-tests.js → POSTGRES) y
// se exportan las tres variables que leen los tests, para que ninguna se salte
// por leer un nombre distinto.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const url = process.env.FOOTBALL_TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!url) {
  console.error([
    'test:postgres necesita una base PostgreSQL real.',
    '',
    '  DATABASE_URL=postgres://usuario:clave@host:5432/base npm run test:postgres',
    '',
    'Los tests usan esquemas temporales (se crean y se borran), pero apuntan',
    'siempre a una base de desarrollo, nunca a producción.'
  ].join('\n'));
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  [path.join(__dirname, 'run-tests.js'), 'pg'],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      // Cada suite lee un nombre distinto; se define el mismo destino en los tres.
      FOOTBALL_TEST_DATABASE_URL: url,
      LOTERIA_TEST_DATABASE_URL: process.env.LOTERIA_TEST_DATABASE_URL || url,
      FORTUNE_TEST_DATABASE_URL: process.env.FORTUNE_TEST_DATABASE_URL || url
    }
  }
);
process.exit(Number.isInteger(result.status) ? result.status : 1);

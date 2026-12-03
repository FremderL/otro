'use strict';

// Fase D — Regresiones de lib/progression.js (§12.7 hallazgos 1 y 2, §20 T23-T25).
//
// Estos tests existen para que nadie vuelva a:
//   · usar credit() como débito (hallazgo 1 / T24),
//   · debitar sin comprobar el saldo primero o parcialmente (T23),
//   · dejar que el fútbol cuente para los retos de variedad de juegos (C6 / T25).

const { test } = require('node:test');
const assert = require('node:assert');

const P = require('../lib/progression');

// Perfil mínimo con la forma que progression.js espera (mismo molde que usa el
// store de perfiles). evaluate() recorre logros y retos, así que lleva los campos
// que estas funciones leen.
function blankProfile(chips = 1000) {
  return {
    id: 'p_test', name: 'Prueba', chips,
    transactions: [], balanceHistory: [], gamesPlayed: [], gameStats: {},
    flags: {}, achievements: [], challenges: {},
    stats: {
      roundsPlayed: 0, wins: 0, losses: 0, currentStreak: 0, bestStreak: 0,
      biggestWin: 0, totalWagered: 0, eligibleTracking: false,
      eligibleCurrentStreak: 0, eligibleBestStreak: 0
    }
  };
}

test('T23: debit() falla cerrado con saldo insuficiente y no muta el perfil', () => {
  const profile = blankProfile(100);
  const before = profile.chips;
  const snapshots = profile.balanceHistory.length;
  const res = P.debit(profile, 500, 'Apuesta Estadio');
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.error, 'saldo_insuficiente');
  assert.strictEqual(res.amount, 0);
  assert.strictEqual(profile.chips, before, 'no debió tocar el saldo');
  assert.strictEqual(profile.balanceHistory.length, snapshots, 'no debió tomar instantánea');
});

test('T23: debit() debita exacto con saldo suficiente y nunca deja saldo negativo', () => {
  const profile = blankProfile(1000);
  const res = P.debit(profile, 250, 'Apuesta Estadio');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.amount, 250);
  assert.strictEqual(profile.chips, 750);
  assert.strictEqual(profile.balanceHistory.length, 1, 'sí toma instantánea del saldo');
  // El borde exacto: debitar todo el saldo deja 0, no negativo.
  const all = P.debit(profile, 750, 'Apuesta Estadio');
  assert.strictEqual(all.ok, true);
  assert.strictEqual(profile.chips, 0);
  // Con saldo 0, cualquier débito falla.
  assert.strictEqual(P.debit(profile, 1, 'x').ok, false);
});

test('T23: debit() rechaza montos inválidos (cero, negativo, NaN)', () => {
  const profile = blankProfile(1000);
  for (const amount of [0, -50, NaN, null, undefined, 'abc']) {
    const res = P.debit(profile, amount, 'x');
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.error, 'monto_invalido');
    assert.strictEqual(profile.chips, 1000);
  }
});

test('T24: credit() con monto negativo devuelve 0 y no cambia el saldo (regresión)', () => {
  // Esta prueba existe para que nadie vuelva a usar credit(profile, -stake) como
  // débito: el clamp a >= 0 lo convierte en 0 y retorna en silencio (§12.7 h.1).
  const profile = blankProfile(1000);
  const returned = P.credit(profile, -500, 'escrow');
  assert.strictEqual(returned, 0);
  assert.strictEqual(profile.chips, 1000, 'el saldo no debió cambiar');
  assert.strictEqual(profile.transactions.length, 0, 'no debió escribir transacción');
});

test('T25: trackPeriod no agrega football a period.games, pero sí los seis juegos de mesa', () => {
  const profile = blankProfile(1000);
  P.recordOutcome(profile, { game: 'football', net: 100, eligible: false });
  const daily = profile.rotatingChallenges.daily;
  assert.ok(!daily.games.includes('football'), 'el fútbol no debe contar para los retos de variedad');
  // El fútbol sí queda en el historial general y en gameStats (E10).
  assert.ok(profile.gamesPlayed.includes('football'), 'gamesPlayed sí registra el fútbol');
  assert.ok(profile.gameStats.football && profile.gameStats.football.rounds === 1, 'gameStats.football sí cuenta la ronda');

  for (const game of P.AVAILABLE_GAMES) {
    P.recordOutcome(profile, { game, net: 10, eligible: true });
  }
  assert.deepStrictEqual(daily.games.slice().sort(), [...P.AVAILABLE_GAMES].sort(),
    'los seis juegos de mesa sí entran en period.games');
});

test('T25: el reto de variedad es inalcanzable jugando solo al Estadio', () => {
  // «Turista del día» / «Ruta del casino» piden variedad de juegos. Apostando solo
  // al fútbol, period.games nunca crece, así que el reto no se completa (C6).
  const profile = blankProfile(100000);
  for (let i = 0; i < 30; i++) P.recordOutcome(profile, { game: 'football', net: i % 2 ? 50 : -50, eligible: false });
  const daily = profile.rotatingChallenges.daily;
  assert.strictEqual(daily.games.length, 0, 'ni una sola entrada de juego tras 30 apuestas de fútbol');
  assert.ok(daily.rounds >= 30, 'las rondas sí se cuentan (solo la variedad de juegos se filtra)');
});

test('C6: los retos incluyen Rueda, sin agregar Estadio ni modificar los juegos originales', () => {
  assert.ok(P.CHALLENGE_GAMES instanceof Set);
  assert.deepStrictEqual([...P.CHALLENGE_GAMES].sort(), [...P.AVAILABLE_GAMES, 'fortune'].sort());
  assert.equal(P.AVAILABLE_GAMES.includes('fortune'), false);
  const profile = blankProfile(1000);
  P.recordOutcome(profile, { game: 'fortune', net: -10 });
  assert.ok(profile.rotatingChallenges.daily.games.includes('fortune'));
  assert.equal(profile.gameStats.fortune.rounds, 1);
  assert.strictEqual(P.CHALLENGE_GAMES.has('football'), false);
});

test('el bono diario se reclama una sola vez por fecha y vuelve a estar disponible al día siguiente', () => {
  const profile = blankProfile(1000);
  const today = '2026-10-11';
  const firstClaim = P.claimDailyBonus(profile, today);

  assert.equal(firstClaim.length, 1);
  assert.equal(firstClaim[0].id, 'daily_bonus');
  assert.equal(firstClaim[0].reward, 100);
  assert.equal(profile.chips, 1100);
  assert.equal(profile.dailyBonusDate, today);
  assert.equal(profile.transactions.length, 1);
  assert.equal(profile.transactions[0].reason, 'Bono diario');

  assert.deepEqual(P.claimDailyBonus(profile, today), [], 'un segundo reclamo el mismo día no duplica las fichas');
  assert.equal(profile.chips, 1100);
  assert.equal(profile.transactions.length, 1);

  assert.equal(P.claimDailyBonus(profile, '2026-10-12')[0].reward, 100, 'el siguiente día se puede reclamar de nuevo');
  assert.equal(profile.chips, 1200);
  assert.equal(profile.transactions.length, 2);
});

// El bono diario y los retos usan el calendario del CASINO (America/Mexico_City),
// no UTC. Antes `dayKey` era `toISOString().slice(0, 10)`, así que el «día»
// cambiaba a las 18:00 locales: se podía cobrar dos veces el mismo día local
// (una antes y otra después de medianoche UTC) y los retos se reiniciaban a
// media tarde. Este test fija la regresión con dos instantes del MISMO día local.
test('el bono diario sigue el calendario del casino, no UTC', () => {
  const { calendarParts, nextLocalMidnight, CASINO_TIME_ZONE } = require('../lib/profile-store-shared');
  const keyOf = date => {
    const { year, month, day } = calendarParts(date, CASINO_TIME_ZONE);
    return `${year}-${month}-${day}`;
  };

  // 2026-11-27 20:00Z y 2026-11-28 02:00Z son el mismo día en Ciudad de México.
  const beforeUtcMidnight = new Date('2026-11-27T20:00:00Z');
  const afterUtcMidnight = new Date('2026-11-28T02:00:00Z');
  assert.equal(keyOf(beforeUtcMidnight), keyOf(afterUtcMidnight), 'ambos instantes caen en el mismo día local');
  assert.notEqual(
    beforeUtcMidnight.toISOString().slice(0, 10), afterUtcMidnight.toISOString().slice(0, 10),
    'pero en UTC serían días distintos (el bug original)'
  );

  const profile = blankProfile(1000);
  assert.equal(P.claimDailyBonus(profile, keyOf(beforeUtcMidnight)).length, 1);
  assert.deepEqual(
    P.claimDailyBonus(profile, keyOf(afterUtcMidnight)), [],
    'un segundo cobro el mismo día local no paga'
  );
  assert.equal(profile.chips, 1100, 'solo se acreditó el bono una vez');
});

test('el bono se renueva a medianoche local, no a medianoche UTC', () => {
  const { nextLocalMidnight, CASINO_TIME_ZONE } = require('../lib/profile-store-shared');
  // 2026-11-27 20:00Z = 14:00 local. La siguiente medianoche local es 06:00Z.
  const renewal = new Date(nextLocalMidnight(new Date('2026-11-27T20:00:00Z')));
  assert.equal(renewal.toISOString(), '2026-11-28T06:00:00.000Z');
  assert.equal(
    renewal.toLocaleTimeString('es-MX', { timeZone: CASINO_TIME_ZONE, hour12: false, hour: '2-digit', minute: '2-digit' }),
    '00:00'
  );
});

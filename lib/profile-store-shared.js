'use strict';

// Fase 10.1: piezas compartidas entre el ProfileStore de archivo (JSON) y el de
// Postgres, para que ambos limpien y normalicen los perfiles exactamente igual
// sin importar dónde se guarden.

const INITIAL_CHIPS = 1000;
const AVATARS = [
  { id: 'fox', emoji: '🦊', label: 'Zorro' },
  { id: 'tiger', emoji: '🐯', label: 'Tigre' },
  { id: 'panda', emoji: '🐼', label: 'Panda' },
  { id: 'owl', emoji: '🦉', label: 'Búho' },
  { id: 'alien', emoji: '👽', label: 'Alien' },
  { id: 'robot', emoji: '🤖', label: 'Robot' },
  { id: 'crown', emoji: '👑', label: 'Corona' },
  { id: 'diamond', emoji: '💎', label: 'Diamante' }
];
const AVATAR_IDS = new Set(AVATARS.map(item => item.id));
const { cleanPromotions } = require('./football/promotions');
const { cleanFantasy } = require('./football/fantasy-profile');
const { cleanFanClub } = require('./football/fan-club-profile');
const { cleanClubWeekly, cleanClubSeasonBadges } = require('./club-missions');
const { cleanClubShares } = require('./football/club-shares');
const { cleanKeybindings, applyKeybindingChanges, KEYBINDING_CATALOG, KEYBINDING_DEFAULTS, KEYBINDING_IDS } = require('./keybindings');
const { cleanCollection } = require('./cosmetics');
const { cleanCardAlbum } = require('./card-gacha');
const {
  PASSPORT_GAME_IDS,
  PASSPORT_SLOTS,
  MAX_PASSPORT_ROUND_IDS,
  MAX_PASSPORT_POINTS,
  isSeasonKey,
  cosmeticFromId
} = require('./passport-catalog');

// Fase 11.1: cuántos puntos de la gráfica de saldo y cuántas transacciones se
// conservan por perfil. Son valores por defecto pensados para el archivo JSON
// (donde cada punto de más pesa en el tamaño del archivo reescrito en cada
// guardado); server.js los eleva a un techo generoso al arrancar si el backend
// activo es Postgres (ver bootstrap() en server.js), donde ese costo no aplica
// igual. Es un objeto mutable a propósito: cleanProfile, ensureSeason y
// lib/progression.js lo leen por referencia, así que un solo ajuste en el
// arranque cambia el comportamiento en todas partes sin tocar cada llamada.
const HISTORY_LIMITS = { transactions: 20, balance: 60 };

// Fase 11.4: cuentas sin ninguna actividad (`updatedAt` sin tocar) por más de
// este tiempo se eliminan por completo para no acumular espacio con cuentas
// abandonadas. ~3 meses aproximados como 90 días (no meses de calendario, para
// no complicar el cálculo con la duración variable de cada mes).
const INACTIVITY_LIMIT_MS = 90 * 24 * 60 * 60 * 1000;


// Fase 11.2: usuario de 3 a 20 caracteres (letras, números y guion bajo),
// siempre normalizado a minúsculas para que la búsqueda y la unicidad no
// dependan de cómo lo haya escrito cada quien.
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
function normalizeUsername(raw) {
  const value = String(raw == null ? '' : raw).trim().toLowerCase();
  return USERNAME_RE.test(value) ? value : null;
}

// Unicidad global de nombres de perfil: cómo se comparan dos nombres para
// decidir si son «el mismo». Sin espacios de sobra, en minúsculas y con los
// espacios internos colapsados: «ANA  de las Cuevas» ≡ «ana de las cuevas».
// La usan el registro global del casino (findProfileByName) y la comparación
// de nombres dentro de una mesa, para que ambas reglas coincidan siempre.
function normalizeDisplayName(raw) {
  return String(raw == null ? '' : raw).trim().toLowerCase().replace(/\s+/g, ' ');
}

// --- Preferencias del jugador ---
// Interruptores de los automatismos del casino, guardados EN EL PERFIL (no en
// el navegador) para que la decisión viaje con la persona a cualquier
// dispositivo y el servidor la pueda respetar de verdad:
//   · autoBots    — al crear una mesa, completar los asientos libres con bots.
//   · botsStay    — los bots conservan su asiento entre rondas (si no, lo dejan
//                   libre en cuanto termina la ronda).
//   · tableInvites— recibir invitaciones a mesas de las amistades.
// Los valores por defecto son los históricos: bots sí, bots que se retiran sí,
// invitaciones sí. Cualquier clave desconocida o valor no booleano se descarta:
// el perfil es la única fuente de verdad y no admite datos arbitrarios.
const PREFERENCE_DEFAULTS = Object.freeze({ autoBots: true, botsStay: false, tableInvites: true });
const PREFERENCE_KEYS = Object.freeze(Object.keys(PREFERENCE_DEFAULTS));

function cleanPreferences(raw) {
  const out = { ...PREFERENCE_DEFAULTS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of PREFERENCE_KEYS) {
    if (typeof raw[key] === 'boolean') out[key] = raw[key];
  }
  return out;
}

// Un cambio parcial de preferencias: devuelve la mezcla limpia sobre el perfil
// actual (o sobre los valores por defecto si todavía no tiene). Solo las claves
// del catálogo pueden cambiar; el resto del payload se ignora en silencio.
function applyPreferenceChanges(current, changes) {
  const base = cleanPreferences(current);
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return base;
  for (const key of PREFERENCE_KEYS) {
    if (typeof changes[key] === 'boolean') base[key] = changes[key];
  }
  return base;
}

// Lectura de una preferencia concreta con su valor por defecto. Evita repetir
// `profile.preferences?.x !== false` por todo el servidor y concentra en un solo
// lugar qué significa «activada» (el catálogo manda: una clave desconocida
// siempre es `true`, nunca bloquea nada por accidente).
function preferenceEnabled(profile, key) {
  if (!Object.prototype.hasOwnProperty.call(PREFERENCE_DEFAULTS, key)) return true;
  const value = profile?.preferences?.[key];
  return typeof value === 'boolean' ? value : PREFERENCE_DEFAULTS[key];
}

function cleanRotatingPeriod(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    key: String(raw.key || '').slice(0, 20),
    rounds: Math.max(0, Math.floor(Number(raw.rounds) || 0)),
    wins: Math.max(0, Math.floor(Number(raw.wins) || 0)),
    wagered: Math.max(0, Math.floor(Number(raw.wagered) || 0)),
    games: Array.isArray(raw.games) ? [...new Set(raw.games.map(String))].slice(0, 10) : [],
    currentStreak: Math.max(0, Math.floor(Number(raw.currentStreak) || 0)),
    bestStreak: Math.max(0, Math.floor(Number(raw.bestStreak) || 0)),
    completed: Boolean(raw.completed),
    completedAt: Number(raw.completedAt) || null
  };
}

function cleanPassport(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const season = source.currentSeason && typeof source.currentSeason === 'object' ? source.currentSeason : {};
  const validStoredSeason = isSeasonKey(season.key);
  const seasonKey = validStoredSeason ? season.key : monthKey();
  const toCount = (value, max) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(0, Math.floor(number))) : 0;
  };
  const processedRoundIds = validStoredSeason && Array.isArray(season.processedRoundIds)
    ? [...new Set(season.processedRoundIds
      .filter(id => typeof id === 'string' && /^[a-zA-Z0-9:_-]{1,160}$/.test(id)))].slice(-MAX_PASSPORT_ROUND_IDS)
    : [];
  const games = validStoredSeason && Array.isArray(season.games)
    ? [...new Set(season.games.filter(game => PASSPORT_GAME_IDS.has(game)))].slice(0, PASSPORT_GAME_IDS.size)
    : [];
  const unlockedCosmetics = Array.isArray(source.unlockedCosmetics)
    ? [...new Set(source.unlockedCosmetics.filter(id => cosmeticFromId(id)))]
    : [];
  const equippedSource = source.equipped && typeof source.equipped === 'object' ? source.equipped : {};
  const equipped = {};
  for (const slot of PASSPORT_SLOTS) {
    const item = cosmeticFromId(equippedSource[slot]);
    equipped[slot] = item?.slot === slot && unlockedCosmetics.includes(item.id) ? item.id : null;
  }
  return {
    currentSeason: {
      key: seasonKey,
      points: validStoredSeason ? toCount(season.points, MAX_PASSPORT_POINTS) : 0,
      games,
      processedRoundIds
    },
    unlockedCosmetics,
    equipped
  };
}

function cleanProfile(raw = {}) {
  return {
    id: String(raw.id || '').slice(0, 80),
    name: String(raw.name || 'Jugador').replace(/[<>]/g, '').trim().slice(0, 18) || 'Jugador',
    avatar: AVATAR_IDS.has(raw.avatar) ? raw.avatar : 'fox',
    chips: Math.max(0, Math.floor(Number.isFinite(Number(raw.chips)) ? Number(raw.chips) : INITIAL_CHIPS)),
    stats: {
      roundsPlayed: Math.max(0, Math.floor(Number(raw.stats?.roundsPlayed) || 0)),
      wins: Math.max(0, Math.floor(Number(raw.stats?.wins) || 0)),
      losses: Math.max(0, Math.floor(Number(raw.stats?.losses) || 0)),
      biggestWin: Math.max(0, Math.floor(Number(raw.stats?.biggestWin) || 0)),
      totalWagered: Math.max(0, Math.floor(Number(raw.stats?.totalWagered) || 0)),
      currentStreak: Math.floor(Number(raw.stats?.currentStreak) || 0),
      bestStreak: Math.max(0, Math.floor(Number(raw.stats?.bestStreak) || 0)),
      // Las nuevas rachas elegibles excluyen bots y rondas sin apuesta válida;
      // se conserva el fallback histórico de bestStreak en progression.js.
      eligibleCurrentStreak: Math.max(0, Math.floor(Number(raw.stats?.eligibleCurrentStreak) || 0)),
      eligibleBestStreak: Math.max(0, Math.floor(Number(raw.stats?.eligibleBestStreak) || 0)),
      eligibleTracking: Boolean(raw.stats && Object.prototype.hasOwnProperty.call(raw.stats, 'eligibleBestStreak'))
    },
    gamesPlayed: Array.isArray(raw.gamesPlayed) ? [...new Set(raw.gamesPlayed.map(String))].slice(0, 20) : [],
    // Preferencias de automatismos del casino (pestaña Preferencias del perfil).
    // Solo booleanos del catálogo cerrado PREFERENCE_KEYS; el servidor las lee
    // para decidir si completa una mesa con bots, si los bots se retiran entre
    // rondas y si se aceptan invitaciones a mesas.
    preferences: cleanPreferences(raw.preferences),
    // Pasaporte MonteCristo: progreso mensual normalizado e inventario cerrado
    // de cosméticos. El mismo limpiador se usa para JSON y Postgres.
    passport: cleanPassport(raw.passport),
    // Inventario cosmético permanente: se valida contra un catálogo cerrado y
    // se mantiene independiente del Pasaporte, sus puntos y sus fichas.
    collection: cleanCollection(raw.collection),
    // Álbum del gachapón de cartas: solo copias de ids del catálogo fijo.
    cardAlbum: cleanCardAlbum(raw.cardAlbum),
    // Claves compactas para que el crédito de premios de torneos del lobby
    // pueda reintentarse tras un reinicio sin duplicar saldo.
    lobbyTournamentPayouts: Array.isArray(raw.lobbyTournamentPayouts)
      ? [...new Set(raw.lobbyTournamentPayouts.filter(id => typeof id === 'string' && /^[a-zA-Z0-9:_-]{1,120}$/.test(id)))].slice(-256)
      : [],
    // Marcadores compactos para liquidaciones del Balón de Oro: el registro
    // evita volver a acreditar si el proceso cae entre saldo y confirmación.
    appliedChipOperations: Array.isArray(raw.appliedChipOperations)
      ? [...new Set(raw.appliedChipOperations.filter(id => typeof id === 'string' && /^[a-zA-Z0-9:_-]{1,160}$/.test(id)))].slice(-1000)
      : [],
    // Operaciones de fútbol que aún no tienen confirmación durable en el
    // boleto. No se recortan como el historial general: se retiran tras el ack.
    footballPendingPayments: Array.isArray(raw.footballPendingPayments)
      ? [...new Set(raw.footballPendingPayments.filter(id => typeof id === 'string' && /^football:(bet|parlay|future):payout:[a-zA-Z0-9_-]{1,120}$/.test(id)))]
      : [],
    footballPendingStakes: Array.isArray(raw.footballPendingStakes)
      ? [...new Set(raw.footballPendingStakes.filter(id => typeof id === 'string' && /^football:(bet|parlay|future):stake:[a-zA-Z0-9_-]{1,120}$/.test(id)))]
      : [],
    // Fase 8.2: historial por juego y evolución de saldo.
    gameStats: (() => {
      const source = raw.gameStats && typeof raw.gameStats === 'object' ? raw.gameStats : {};
      const clean = {};
      for (const key of Object.keys(source).slice(0, 10)) {
        const entry = source[key] || {};
        clean[String(key).slice(0, 20)] = {
          rounds: Math.max(0, Math.floor(Number(entry.rounds) || 0)),
          wins: Math.max(0, Math.floor(Number(entry.wins) || 0)),
          net: Math.floor(Number(entry.net) || 0)
        };
      }
      return clean;
    })(),
    balanceHistory: Array.isArray(raw.balanceHistory)
      ? raw.balanceHistory
          .filter(point => point && Number.isFinite(Number(point.chips)))
          .map(point => ({ t: Number(point.t) || Date.now(), chips: Math.max(0, Math.floor(Number(point.chips))) }))
          .slice(-HISTORY_LIMITS.balance)
      : [],
    achievements: Array.isArray(raw.achievements) ? [...new Set(raw.achievements.map(String))].slice(0, 100) : [],
    // Fase 11.4: premios de fin de temporada para quien terminó en 1er lugar.
    // `championBanner` es un logro único de por vida (una vez otorgado, ganar
    // otra temporada no da un segundo banner). `medals` sí se acumula: una
    // medalla de oro más por cada temporada en la que fue el/la líder.
    championBanner: Boolean(raw.championBanner),
    medals: Math.max(0, Math.floor(Number(raw.medals) || 0)),
    challenges: raw.challenges && typeof raw.challenges === 'object' ? raw.challenges : {},
    rotatingChallenges: raw.rotatingChallenges && typeof raw.rotatingChallenges === 'object' ? {
      daily: cleanRotatingPeriod(raw.rotatingChallenges.daily),
      weekly: cleanRotatingPeriod(raw.rotatingChallenges.weekly)
    } : { daily: null, weekly: null },
    featuredAchievements: Array.isArray(raw.featuredAchievements) ? [...new Set(raw.featuredAchievements.map(String))].slice(0, 3) : [],
    dailyBonusDate: typeof raw.dailyBonusDate === 'string' ? raw.dailyBonusDate : null,
    transactions: Array.isArray(raw.transactions) ? raw.transactions.slice(-HISTORY_LIMITS.transactions) : [],
    // La Previa: historial privado de promociones de texto. cleanPromotions solo
    // conserva campos válidos y rutas internas permitidas; publicProgress no lo expone.
    promotions: cleanPromotions(raw.promotions),
    footballFantasy: cleanFantasy(raw.footballFantasy),
    footballFanClub: cleanFanClub(raw.footballFanClub),
    clubWeekly: cleanClubWeekly(raw.clubWeekly),
    // Cartera de la Casa Montecristo: acciones de clubes. Se normaliza con el
    // catálogo cerrado del módulo (enteros, topes por club y total) para que
    // ningún dato viejo o manipulado entre con saldos imposibles.
    clubShares: cleanClubShares(raw.clubShares),
    clubSeasonBadges: cleanClubSeasonBadges(raw.clubSeasonBadges),
    keybindings: cleanKeybindings(raw.keybindings),
    flags: raw.flags && typeof raw.flags === 'object' ? raw.flags : {},
    guestImports: Array.isArray(raw.guestImports) ? [...new Set(raw.guestImports.filter(id => typeof id === 'string' && id.length <= 80))].slice(-100) : [],
    mergedInto: typeof raw.mergedInto === 'string' ? raw.mergedInto.slice(0, 80) : null,
    mergedAt: Number(raw.mergedAt) || null,
    mergeOperationId: typeof raw.mergeOperationId === 'string' ? raw.mergeOperationId.slice(0, 100) : null,
    // Fase 11.2: login opcional (usuario + contraseña) para recuperar el
    // mismo perfil desde otra computadora. `passwordHash` nunca se envía al
    // cliente (ver publicProgress en lib/progression.js, que arma su
    // respuesta con una lista explícita de campos y no incluye este).
    username: normalizeUsername(raw.username) || null,
    passwordHash: typeof raw.passwordHash === 'string' ? raw.passwordHash : null,
    // Fase administrativa 1: todo valor desconocido degrada a usuario. Nunca
    // se confía en un rol procedente del navegador.
    role: ['user', 'sponsor', 'moderator', 'admin'].includes(raw.role) ? raw.role : 'user',
    moderation: {
      status: ['active', 'suspended', 'banned'].includes(raw.moderation?.status) ? raw.moderation.status : 'active',
      reason: typeof raw.moderation?.reason === 'string' ? raw.moderation.reason.slice(0, 500) : null,
      until: Number(raw.moderation?.until) || null,
      actionId: typeof raw.moderation?.actionId === 'string' ? raw.moderation.actionId : null,
      updatedAt: Number(raw.moderation?.updatedAt) || null
    },
    security: {
      sessionVersion: Math.max(1, Math.floor(Number(raw.security?.sessionVersion) || 1)),
      mustChangePassword: Boolean(raw.security?.mustChangePassword),
      passwordChangedAt: Number(raw.security?.passwordChangedAt) || null,
      mfaEnabled: Boolean(raw.security?.mfaEnabled),
      mfaSecretEncrypted: typeof raw.security?.mfaSecretEncrypted === 'string' ? raw.security.mfaSecretEncrypted : null,
      mfaPendingSecretEncrypted: typeof raw.security?.mfaPendingSecretEncrypted === 'string' ? raw.security.mfaPendingSecretEncrypted : null,
      recoveryCodeHashes: Array.isArray(raw.security?.recoveryCodeHashes)
        ? raw.security.recoveryCodeHashes.filter(value => /^[a-f0-9]{64}$/.test(value)).slice(0, 10)
        : [],
      mfaEnrolledAt: Number(raw.security?.mfaEnrolledAt) || null
    },
    createdAt: Number(raw.createdAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || Date.now()
  };
}

// El casino opera con calendario de Ciudad de México. Render y Neon usan UTC,
// pero una temporada visible para jugadores de México no debe terminar seis
// horas antes, el 30 por la tarde. La zona se puede cambiar en despliegues
// futuros sin depender de la zona horaria del proceso.
const CASINO_TIME_ZONE = process.env.CASINO_TIME_ZONE || 'America/Mexico_City';
function calendarParts(date = new Date(), timeZone = CASINO_TIME_ZONE) {
  const value = date instanceof Date ? date : new Date(date);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(value);
    return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  } catch (_) {
    // Una variable de entorno inválida nunca debe impedir que el casino
    // arranque. UTC queda solo como último fallback explícito.
    return {
      year: String(value.getUTCFullYear()),
      month: String(value.getUTCMonth() + 1).padStart(2, '0'),
      day: String(value.getUTCDate()).padStart(2, '0')
    };
  }
}
// Fase 8.7: clave de temporada mensual en el calendario operativo del casino.
function monthKey(date = new Date(), timeZone = CASINO_TIME_ZONE) {
  const { year, month } = calendarParts(date, timeZone);
  return `${year}-${month}`;
}

// Desfase (ms) de la zona del casino respecto de UTC en un instante dado. Se
// obtiene formateando ese instante como si fuera UTC y comparando: el resultado
// respeta el horario de verano de la zona sin tablas propias.
function zoneOffsetMs(date = new Date(), timeZone = CASINO_TIME_ZONE) {
  const value = date instanceof Date ? date : new Date(date);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(value);
    const map = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
    const asUtc = Date.UTC(Number(map.year), Number(map.month) - 1, Number(map.day),
      Number(map.hour), Number(map.minute), Number(map.second));
    return asUtc - Math.floor(value.getTime() / 1000) * 1000;
  } catch (_) {
    return 0;
  }
}

// Primer instante del día siguiente en el calendario del casino. Es lo que el
// cliente necesita para el contador del bono diario: con la zona en UTC-6 no
// puede ser simplemente «medianoche UTC» (esa hora es las 18:00 locales).
function nextLocalMidnight(date = new Date(), timeZone = CASINO_TIME_ZONE) {
  const value = date instanceof Date ? date : new Date(date);
  const { year, month, day } = calendarParts(value, timeZone);
  const nextDayUtcGuess = Date.UTC(Number(year), Number(month) - 1, Number(day) + 1);
  // Se corrige el desfase de la zona un par de veces por si el cambio de horario
  // cae justo en ese día; una iteración basta para todas las zonas reales.
  let candidate = nextDayUtcGuess - zoneOffsetMs(value, timeZone);
  candidate = nextDayUtcGuess - zoneOffsetMs(new Date(candidate), timeZone);
  return candidate;
}

function avatarInfo(id) {
  return AVATARS.find(item => item.id === id) || AVATARS[0];
}

module.exports = { INITIAL_CHIPS, AVATARS, AVATAR_IDS, avatarInfo, cleanProfile, cleanPassport, monthKey, calendarParts, CASINO_TIME_ZONE, zoneOffsetMs, nextLocalMidnight, HISTORY_LIMITS, INACTIVITY_LIMIT_MS, normalizeUsername, normalizeDisplayName, PREFERENCE_DEFAULTS, PREFERENCE_KEYS, cleanPreferences, applyPreferenceChanges, preferenceEnabled, cleanKeybindings, applyKeybindingChanges, KEYBINDING_CATALOG, KEYBINDING_DEFAULTS, KEYBINDING_IDS };

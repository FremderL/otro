// Fase E3 — Cliente de la sección «Estadio MonteCristo».
// Canvas 2D cenital con tweening a 60 fps (§8), relato de dos voces, boleta de
// apuesta con probabilidad implícita y límites del 10 %–50 % del saldo visibles, tabla de posiciones.
// Reusa la identidad del casino (mismo deviceToken, nombre, avatar y TOS_KEY en
// localStorage). La primera pintura viene de /api/estadio/state (sin socket); el
// socket aporta el vivo. Accesible con teclado y con prefers-reduced-motion.
(function () {
  'use strict';

  // ===== Constantes =====
  var TOS_KEY = 'montecristo-tos';
  var TOS_FALLBACK = '2026-09-28';
  var TICK_MS = 2000;              // cadencia del tick del servidor (§8.1)
  var PRESHOW_WINDOW_MS = 30 * 60 * 1000;
  var PROMOTION_ROTATION_MS = 15 * 1000;
  var SHOWCASE_ROTATION_MS = PROMOTION_ROTATION_MS;
  // Con la pestaña oculta nadie ve las creatividades, así que no tiene sentido
  // pedirlas cada 15 s. Se estira a 2 minutos: si alguien vuelve, el
  // visibilitychange dispara una carga inmediata.
  var PROMOTION_HIDDEN_MS = 120 * 1000;
  // Inauguración del Balón de Oro. Antes duraba 45 s y cada candidato aparecía
  // 2 s: se sentía apurada. Ahora se reparte en actos y son ~1:48, con casi 5 s
  // por jugador. La narración (≈49,5 s) cubre el primer bloque; el tema instrumental
  // del Balón de Oro acompaña el segundo, así que el tiempo extra no es silencio.
  var BALLON_DOR_OPENING_SECONDS = 108;
  // Reparto por actos (fracciones de la duración total): apertura, alineación de
  // los 16 clubes y cierre. Las 16 presentaciones se llevan el resto.
  var BALLON_DOR_OPENING_ACTS = { intro: 0.065, lineup: 0.09, final: 0.14 };
  var BALLON_DOR_OPENING_MIN_REVEAL = 3;   // segundos mínimos por candidato
  var BALLON_DOR_OPENING_BED_VOLUME = 0.35; // el tema acompaña, no tapa
  var BALLON_DOR_CEREMONY_CUE_BASE = '/assets/ballon-dor-ceremony/cues/';
  var BALLON_DOR_CEREMONY_NAME_BASE = '/assets/ballon-dor-ceremony/names/';
  var BALLON_DOR_OPENING_KEY = 'montecristo-bdo-opening-v2:';
  var BALLON_DOR_CEREMONY_AUDIO_KEY = 'montecristo-bdo-ceremony-audio-v1';
  var IS_BDO_DEDICATED_PAGE = String(location.pathname || '').replace(/\/+$/, '') === '/balon-de-oro';
  var IS_BDO_DEMO_PREVIEW = false;
  try { IS_BDO_DEMO_PREVIEW = IS_BDO_DEDICATED_PAGE && new URLSearchParams(location.search || '').get('demo') === '1'; }
  catch (_) { IS_BDO_DEMO_PREVIEW = false; }
  var BALLON_DOR_OPENING_SCRIPT = 'La Liga MonteCristo presenta una nueva carrera por el Balón de Oro. Dieciséis clubes. Dieciséis delanteros. Un solo ganador. Cada gol, cada asistencia y cada aparición suman. Las tarjetas restan; el rendimiento del equipo también puede inclinar la balanza. La regularidad, la disciplina y el trabajo colectivo también importan. El camino empieza hoy. En cada jornada, el fútbol escribe un capítulo. Tus predicciones se juegan solo con fichas virtuales y cierran al terminar la jornada veinte. Observa a los candidatos. Revisa sus estadísticas. Elige tu pronóstico. Al final de la temporada, las cifras coronarán a quien haya rendido mejor. Que comience la temporada MonteCristo.';
  function requestedBallonDorSeasonMonth() {
    try {
      var month = new URLSearchParams(location.search || '').get('seasonMonth');
      return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || '')) ? month : null;
    } catch (_) { return null; }
  }
  var HOUSE_PROMOTIONS = [
    { text: 'Póker, blackjack y más juegos: encuentra tu próxima mesa en MonteCristo.', href: '/', action: 'Explorar juegos', image: '/assets/poker-lounge.webp' },
    { text: '¿Faltan rivales? Completa tu mesa de póker o blackjack con bots del servidor.', href: '/', action: 'Ver mesas', image: '/assets/blackjack-lounge.webp' },
    { text: 'Reúne a tus amigos: crea una sala privada y comparte el código para jugar.', href: '/', action: 'Crear una sala', image: '/assets/coin-lounge.webp' },
    { text: 'Sigue la liga de Estadio MonteCristo, con relato en vivo y fichas virtuales.', href: '/estadio', action: 'Entrar al Estadio', image: '/assets/estadio-tunnel.webp' }
  ];
  var W = 1050, H = 680, PAD = 18; // canvas 105×68 m a 10 px/m
  var FIELD_W = W - PAD * 2, FIELD_H = H - PAD * 2;
  var PLAYER_R = 13, BALL_R = 6, TAU = Math.PI * 2;
  // Profundidad dibujada de la red, fuera del rectángulo de juego y hacia la
  // banda. El motor deja el balón del gol apenas traspasada la línea (x<0 o
  // x>1): la cancha lo acomoda DENTRO de esta red en vez de dejarlo flotando
  // detrás del arco, que es lo que hacía dudar de si había entrado o no.
  var GOAL_NET_PX = 16;
  var DENOMS = [10, 25, 50, 100, 250, 500, 1000];
  // Ronda 9: la apuesta debe ser material respecto al saldo — mínimo 10 % y máximo
  // 50 % de las fichas actuales (espejo exacto de lib/football/betting.js LIMITS).
  var STAKE_MIN_FRAC = 0.10, STAKE_MAX_FRAC = 0.50, STAKE_ABS_MAX = 25000;

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ===== Utilidades =====
  function $(id) { return document.getElementById(id); }
  // Los comentarios bala de la grada se pueden silenciar y la elección se
  // recuerda entre visitas (misma convención que el resto de ajustes locales).
  var DANMAKU_MUTED_KEY = 'montecristo-danmaku-muted';
  function readDanmakuMuted() {
    try { return localStorage.getItem(DANMAKU_MUTED_KEY) === 'off'; } catch (_) { return false; }
  }
  function writeDanmakuMuted(muted) {
    try {
      if (muted) localStorage.setItem(DANMAKU_MUTED_KEY, 'off');
      else localStorage.removeItem(DANMAKU_MUTED_KEY);
    } catch (_) { /* sin storage: el silencio dura la sesión */ }
  }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function nx(x) { return PAD + x * FIELD_W; }
  function ny(y) { return PAD + y * FIELD_H; }
  // El balón ya cruzó la línea de meta cuando su x sale de [0, 1]. En vez de
  // recortarlo (así quedaba pegado al arco pero por fuera), se coloca en el
  // interior de la red para que un gol se vea como un gol.
  var BALL_IN_NET_X = GOAL_NET_PX * 0.55 / FIELD_W;
  function ballPitchX(x) {
    var v = Number(x);
    if (!Number.isFinite(v)) return .5;
    if (v > 1) return 1 + BALL_IN_NET_X;
    if (v < 0) return -BALL_IN_NET_X;
    return v;
  }
  // Punto exacto de la red donde descansa un balón al convertirse un gol: el
  // arco que corresponda al equipo que anota, dentro de la portería y no por
  // delante de ella.
  function goalNetSpot(team, ball, half, isV2) {
    var bx = ball && Number(ball.x);
    var right;
    if (Number.isFinite(bx) && bx > 1) right = true;        // el motor ya lo dejó tras la línea derecha
    else if (Number.isFinite(bx) && bx < 0) right = false;  // …o tras la izquierda
    else {
      right = team !== 'away';
      // En el motor físico (V2) los equipos cambian de arco en el segundo tiempo.
      if (isV2 && Number(half) === 2) right = !right;
    }
    return {
      x: right ? 1 + BALL_IN_NET_X : -BALL_IN_NET_X,
      y: clamp(Number.isFinite(Number(ball && ball.y)) ? Number(ball.y) : .5, .455, .545)
    };
  }
  function fmt(n) { return Number(n || 0).toLocaleString('es-MX'); }
  function pct(p) { return (Number(p || 0) * 100).toFixed(0) + '%'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
  function hexToRgb(hex) { hex = String(hex || '#888').replace('#', ''); if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join(''); var n = parseInt(hex, 16) || 0; return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }; }
  function relLum(hex) { var c = hexToRgb(hex); var a = [c.r, c.g, c.b].map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; }
  function contrast(a, b) { var l1 = relLum(a), l2 = relLum(b); var hi = Math.max(l1, l2), lo = Math.min(l1, l2); return (hi + 0.05) / (lo + 0.05); }
  function bestText(bg) { return contrast(bg, '#ffffff') >= contrast(bg, '#111111') ? '#ffffff' : '#111111'; }
  var FONT = null;
  function font() {
    if (FONT === null) {
      try { FONT = window.getComputedStyle(document.body).fontFamily || 'sans-serif'; }
      catch (e) { FONT = 'sans-serif'; }
    }
    return FONT;
  }
  function deviceToken() {
    var t = localStorage.getItem('montecristo-device');
    if (!t) { t = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)); localStorage.setItem('montecristo-device', t); }
    return t;
  }
  function reportBallonDorAudio(track, outcome, seasonMonth) {
    var month = String(seasonMonth || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !window.fetch) return;
    try {
      var request = window.fetch('/api/estadio/telemetry/audio', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ track: track, outcome: outcome, seasonMonth: month })
      });
      if (request && typeof request.catch === 'function') request.catch(function () {});
    } catch (_) {
      // Métrica opcional: una falla de red nunca detiene la narración ni la escena.
    }
  }

  // ===== Formaciones: 11 slots normalizados (x desde la portería propia, y lateral) =====
  var FORMATIONS = {
    '4-4-2': [{ x: .04, y: .5, gk: 1 }, { x: .2, y: .18 }, { x: .2, y: .39 }, { x: .2, y: .61 }, { x: .2, y: .82 }, { x: .46, y: .15 }, { x: .46, y: .38 }, { x: .46, y: .62 }, { x: .46, y: .85 }, { x: .72, y: .4 }, { x: .72, y: .6 }],
    '4-3-3': [{ x: .04, y: .5, gk: 1 }, { x: .2, y: .18 }, { x: .2, y: .39 }, { x: .2, y: .61 }, { x: .2, y: .82 }, { x: .46, y: .3 }, { x: .46, y: .5 }, { x: .46, y: .7 }, { x: .72, y: .2 }, { x: .72, y: .5 }, { x: .72, y: .8 }],
    '3-5-2': [{ x: .04, y: .5, gk: 1 }, { x: .2, y: .3 }, { x: .2, y: .5 }, { x: .2, y: .7 }, { x: .46, y: .12 }, { x: .46, y: .31 }, { x: .46, y: .5 }, { x: .46, y: .69 }, { x: .46, y: .88 }, { x: .72, y: .4 }, { x: .72, y: .6 }],
    '4-2-3-1': [{ x: .04, y: .5, gk: 1 }, { x: .2, y: .18 }, { x: .2, y: .39 }, { x: .2, y: .61 }, { x: .2, y: .82 }, { x: .4, y: .4 }, { x: .4, y: .6 }, { x: .56, y: .22 }, { x: .56, y: .5 }, { x: .56, y: .78 }, { x: .76, y: .5 }]
  };
  function slots(formation) { return FORMATIONS[formation] || FORMATIONS['4-4-2']; }

  // Destino de un slot dado el balón: el bloque se comprime hacia el balón.
  function targetFor(slot, mirror, ballX, ballY) {
    var baseX = mirror ? 1 - slot.x : slot.x;
    var baseY = mirror ? 1 - slot.y : slot.y;
    var ax = slot.gk ? 0.03 : 0.22, ay = slot.gk ? 0.02 : 0.14;
    return { x: clamp(baseX + (ballX - baseX) * ax, .02, .98), y: clamp(baseY + (ballY - baseY) * ay, .04, .96) };
  }

  // ===== Estado =====
  var S = {
    socket: null, token: null, name: null, avatar: null, tosVersion: TOS_FALLBACK,
    teams: {}, profile: null, chips: 0,
    fantasy: null, fantasyDraft: [], fantasyDirty: false, fantasySeq: 0, fantasyBusy: false,
    fan: null, fanBusy: false, fanSeq: 0,
    dailyNewsEdition: null, dailyNewsDay: null, dailyNewsBusy: false, dailyNewsPending: true, dailyNewsSeq: 0, dailyNewsShown: {},
    lobby: null, standings: [], standingsPending: null, countdownTo: null, lobbyServerNow: null, lobbyReceivedAt: null,
    preshowDataMatchId: null, preshowDataStandings: null, teamIndicators: [],
    lineupData: null, lineupMatchId: null, lineupSource: null, lineupSeq: 0, lineupFetchedAt: 0,
    showcaseItems: [], showcaseIndex: 0, showcaseRotationId: null, sponsoredPromotions: [],
    promotionsEnabled: false, promoSessionChecked: false, promoProfile: null, promoCsrfToken: null,
    promoWindowOpen: false, promoMatchId: null, promoPollId: null, promoRequestSeq: 0,
    currentMatchId: null, requestedMatchId: null, matchSubscribeSeq: 0, lastMatchSyncAt: -Infinity,
    match: null, markets: {}, movement: {}, myBets: [],
    ballonDorMarket: null, ballonDorLoading: true, ballonDorError: false, ballonDorRequestSeq: 0,
    ballonDorRequestedSeasonMonth: requestedBallonDorSeasonMonth(),
    ballonDorArchive: [], ballonDorArchiveLoading: true, ballonDorArchiveError: false, ballonDorArchiveRequestSeq: 0,
    ballonDorPollingId: null, ballonDorSelection: '', ballonDorReview: null,
    ballonDorCeremonyFocus: null, ballonDorCeremonyTimer: null, ballonDorCeremonyUnlockTimer: null,
    ballonDorCeremonyDelayTimer: null, ballonDorCeremonyDelayKind: null, ballonDorCeremonyDelayDueAt: 0,
    ballonDorCeremonyDelayDuration: 0, ballonDorCeremonyDelayRemaining: 0,
    ballonDorCeremonyUnlockAt: 0, ballonDorCeremonyElapsed: 0, ballonDorCeremonyStartedAt: 0,
    ballonDorCeremonySession: 0, ballonDorCeremonyPaused: false, ballonDorCeremonyComplete: false,
    ballonDorCeremonyScene: null, ballonDorCeremonyRows: [], ballonDorCeremonyMonth: null,
    ballonDorCeremonySequence: [], ballonDorCeremonyStepIndex: 0, ballonDorCeremonyFallbackMode: false,
    ballonDorCeremonyRevealedRanks: Object.create(null), ballonDorCeremonyNarrationReported: false,
    ballonDorCeremonyMusicReported: false,
    ballonDorCeremonyMusicMuted: false, ballonDorCeremonyNarrationMuted: false, ballonDorCeremonyAudioBlocked: false,
    ballonDorIdempotencyKey: null, ballonDorSubmitting: false, ballonDorReceipt: null,
    ballonDorOpeningFocus: null, ballonDorOpeningTimer: null, ballonDorOpeningElapsed: 0,
    ballonDorOpeningStartedAt: 0, ballonDorOpeningDuration: BALLON_DOR_OPENING_SECONDS,
    ballonDorOpeningMode: 'audio', ballonDorOpeningPaused: false, ballonDorOpeningSession: 0,
    ballonDorOpeningScene: null, ballonDorOpeningComplete: false, ballonDorOpeningMandatory: false,
    ballonDorOpeningAudioBlocked: false, ballonDorOpeningAutoShown: Object.create(null),
    ballonDorOpeningCandidates: [], ballonDorOpeningMonth: null, ballonDorOpeningMuted: false,
    betHistory: null, betHistoryFetchedAt: 0, betsUnseen: null, betsLoading: false, betsError: null,
    betRanking: null, betRankingSource: 'total', betRankingSubscribed: false, ledgerView: 'history',
    betsOnlyMatch: false, betsRequestSeq: 0, ledgerFilter: 'all', ledgerTrigger: null,
    slip: null, muted: false, commentaryVoiceOn: false,
    soundOn: localStorage.getItem('montecristo-notifications') !== 'off', musicOn: localStorage.getItem('montecristo-music') === 'on',
    players: [], authoritativePlayers: [], possessionTeam: 'home', ballCarrierId: null, playStopped: true,
    ball: { x: .5, y: .5 }, ballStart: { x: .5, y: .5 }, ballDest: { x: .5, y: .5 },
    ballT0: 0, ballDur: 800, ballHoldUntil: 0, playerT0: 0, playerDur: 1900,
    // Cambios: el círculo que sale se retira por la banda y el relevo entra por
    // el mismo punto antes de ocupar su puesto (nada de aparecer de la nada).
    subExits: [], pendingSubEntry: null, subEntries: {},
    // Marcas de jugada: todo evento que el relato menciona deja un aviso en la
    // cancha para que lo que se oye y lo que se ve sucedan a la vez.
    eventMarkers: [],
    serverMinute: 0, minuteReceivedAt: 0,
    stoppage: null, // agregado anunciado por el árbitro para V1
    minute: 0, clockLabel: null, phase: 'pre', score: { home: 0, away: 0 }, shootout: null, possession: { home: .5, away: .5 },
    goalFlashUntil: 0, goalAnimUntil: 0, goalCueAt: 0, homeKit: '#52e0ae', awayKit: '#ff667c', rafId: null, pitchCache: null, submitting: false,
    crowdLastSentAt: 0,
    // Grada: votación de moderación y autorización de insultos del partido.
    stands: null,
    // Comentarios bala: interruptor global («Silenciar grada»), recordado entre
    // visitas, y control de cantidad (cola corta + carriles). El ✕ de cada
    // comentario sigue funcionando aparte.
    danmakuMuted: readDanmakuMuted(),
    danmaku: { queue: [], launched: 0, timer: null, dropped: 0, seq: 0 }
  };

  var el = {};
  function cacheEls() {
    ['est-fantasy-summary', 'est-fantasy-form', 'est-fantasy-players', 'est-fantasy-save', 'est-fantasy-feedback', 'est-fantasy-opt', 'est-fantasy-challenges', 'est-fantasy-ranking',
      'est-club-modal', 'est-club-modal-title', 'est-club-modal-close', 'est-club-modal-status', 'est-club-modal-body',
      'est-connection', 'est-chips', 'est-sound', 'est-music', 'est-ads', 'est-ads-open', 'est-countdown', 'est-match-list', 'est-standings', 'est-standings-note',
      'est-preshow', 'est-preshow-status', 'est-preshow-timer', 'est-showcase', 'est-showcase-track',
      'est-compare-home', 'est-compare-away', 'est-showcase-count', 'est-showcase-prev', 'est-showcase-next', 'est-showcase-dots', 'est-preshow-promo', 'est-promo-image', 'est-promo-label', 'est-promo-text', 'est-promo-link',
      'est-promo-compose', 'est-promo-auth', 'est-promo-login', 'est-promo-refresh', 'est-promo-form',
      'est-studio-card-preview', 'est-studio-preview-img', 'est-studio-preview-size', 'est-studio-preview-label', 'est-studio-preview-text', 'est-studio-preview-btn',
      'est-promo-char-count', 'est-promo-text-pos', 'est-promo-text-size', 'est-promo-text-align', 'est-promo-theme-color', 'est-promo-cta-input',
      'est-upload-dropzone', 'est-dropzone-file-name', 'est-dropzone-clear-btn', 'est-studio-text-fields', 'est-studio-presets-row',
      'est-promo-copy-input', 'est-promo-image-input', 'est-promo-target', 'est-promo-room-field', 'est-promo-room-code',
      'est-promo-submit', 'est-promo-message',
      'est-scoreboard', 'crest-home', 'crest-away', 'name-home', 'name-away', 'score-home', 'score-away', 'cards-home', 'cards-away',
      'est-clock', 'est-pitch', 'est-goal-banner', 'est-commentary', 'est-commentary-voice',
      'est-commentary-voice-picker', 'est-commentary-voice-picker-wrap', 'est-text-state', 'est-market-phase',
      'est-crowd-feed', 'est-crowd-form', 'est-crowd-input', 'est-crowd-send', 'est-crowd-message', 'est-crowd-reactions',
      'est-countdown-season', 'est-countdown-season-note', 'est-countdown-bdo', 'est-countdown-bdo-note',
      'est-danmaku', 'est-danmaku-mute', 'est-danmaku-note', 'est-stands-vote', 'est-stands-status', 'est-stands-open', 'est-stands-yes',
      'est-stands-no', 'est-stands-tally',
      'est-markets', 'est-bet-slip', 'est-slip-pick', 'est-slip-clear', 'est-slip-odds', 'est-slip-implied',
      'est-stake', 'est-denoms', 'est-slip-range', 'est-place-bet', 'est-bet-msg', 'est-mybets',
      'est-mybets-count', 'est-bets-link-note', 'est-bets-link-dot',
      'est-bdo-status', 'est-bdo-feed', 'est-bdo-summary', 'est-bdo-feedback', 'est-bdo-retry',
      'est-bdo-finalization-message', 'est-bdo-finalization-date',
      'est-bdo-ceremony-panel', 'est-bdo-ceremony-panel-status', 'est-bdo-ceremony-start',
      'est-bdo-archive', 'est-bdo-archive-status', 'est-bdo-archive-list',
      'est-bdo-ceremony', 'est-bdo-ceremony-dialog', 'est-bdo-ceremony-status', 'est-bdo-ceremony-stage',
      'est-bdo-ceremony-kicker', 'est-bdo-ceremony-title', 'est-bdo-ceremony-description',
      'est-bdo-ceremony-nominees', 'est-bdo-ceremony-podium', 'est-bdo-ceremony-breakdown', 'est-bdo-ceremony-payout', 'est-bdo-ceremony-caption',
      'est-bdo-ceremony-progress', 'est-bdo-ceremony-progress-bar', 'est-bdo-ceremony-time',
      'est-bdo-ceremony-play', 'est-bdo-ceremony-music', 'est-bdo-ceremony-narration',
      'est-bdo-ceremony-replay', 'est-bdo-ceremony-close', 'est-bdo-ceremony-music-audio',
      'est-bdo-ceremony-narration-audio', 'est-bdo-ceremony-transcript-copy',
      'est-bdo-table-wrap', 'est-bdo-candidates', 'est-bdo-bet-area', 'est-bdo-slip', 'est-bdo-bounds',
      'est-bdo-selection', 'est-bdo-stake', 'est-bdo-quote', 'est-bdo-review', 'est-bdo-confirmation',
      'est-bdo-confirmation-copy', 'est-bdo-confirm', 'est-bdo-edit', 'est-bdo-message',
      'est-bdo-receipt', 'est-bdo-receipt-body', 'est-bdo-opening-start', 'est-bdo-opening', 'est-bdo-opening-dialog', 'est-bdo-opening-status',
      'est-bdo-opening-stage', 'est-bdo-opening-kicker', 'est-bdo-opening-title', 'est-bdo-opening-description', 'est-bdo-opening-cta',
      'est-bdo-opening-clubs', 'est-bdo-opening-cards', 'est-bdo-opening-caption',
      'est-bdo-opening-progress', 'est-bdo-opening-progress-bar', 'est-bdo-opening-time', 'est-bdo-opening-play',
      'est-bdo-opening-mute', 'est-bdo-opening-enable-audio', 'est-bdo-opening-skip', 'est-bdo-opening-close', 'est-bdo-opening-audio', 'est-bdo-opening-bed', 'est-bdo-opening-transcript-copy',
      'est-nav-badge', 'est-ledger', 'est-ledger-title', 'est-ledger-sub', 'est-ledger-unseen', 'est-ledger-stats', 'est-ledger-chips',
      'est-ledger-history-view', 'est-ledger-ranking-view', 'est-ledger-tab-history', 'est-ledger-tab-ranking', 'est-ledger-ranking-back',
      'est-bet-ranking-live', 'est-bet-ranking-personal', 'est-bet-ranking-updated', 'est-bet-ranking-list',
      'est-ledger-list', 'est-ledger-only-match', 'est-ledger-refresh', 'est-ledger-close', 'est-ledger-back',
      'est-daily-news', 'est-daily-news-content', 'est-daily-news-close', 'est-daily-news-open', 'est-daily-news-status', 'est-market-daily-replay',
    'est-help',
      'est-help-close', 'est-tos', 'est-tos-accept', 'est-toast', 'est-canvas-wrap'].forEach(function (id) { el[id] = $(id); });
  }

  // ===== Arranque =====
  // ===== Animación de entrada (casino → Estadio) =====
  // Se reproduce UNA sola vez por acceso desde el casino. El disparo es la URL
  // (?from=casino, que añaden el banner y el nav del casino) o, como respaldo, un
  // referrer del mismo origen que no sea el propio Estadio. Para que un refresco
  // (F5) NO la repita, se consume el parámetro con history.replaceState en cuanto se
  // reproduce; además una bandera de sessionStorage la limita a una vez por sesión.
  // El overlay se retira del DOM al terminar (o al saltarlo), de modo que ningún tick
  // de socket, re-render ni navegación interna puede volver a mostrarlo (sin bucles).
  var ENTER_FLAG = 'mc-estadio-entered';

  function shouldPlayEntry() {
    if (reduced.matches) return false; // accesibilidad: sin intro con movimiento reducido
    try { if (sessionStorage.getItem(ENTER_FLAG)) return false; } catch (e) { /* sin storage */ }
    try {
      if (new URLSearchParams(location.search).get('from') === 'casino') return true;
    } catch (e) { /* URLSearchParams no disponible */ }
    try {
      var ref = new URL(document.referrer || '', location.href);
      // Vino del casino: mismo origen y una ruta distinta de la del Estadio.
      if (ref.origin === location.origin && ref.pathname !== '/estadio') return true;
    } catch (e) { /* referrer inválido */ }
    return false;
  }

  function maybePlayEntry() {
    if (IS_BDO_DEDICATED_PAGE || !shouldPlayEntry()) return;
    var overlay = $('est-enter');
    if (!overlay) return;
    try { sessionStorage.setItem(ENTER_FLAG, String(Date.now())); } catch (e) { /* sin storage */ }
    // Consume ?from=casino para que un refresco no vuelva a dispararla.
    try {
      var clean = new URL(location.href);
      clean.searchParams.delete('from');
      history.replaceState(null, '', clean.toString());
    } catch (e) { /* sin history API */ }

    overlay.hidden = false;
    var finished = false;
    function onKey(ev) {
      // Se traga la tecla para que no active atajos del Estadio durante la intro.
      ev.preventDefault();
      ev.stopPropagation();
      finish(false);
    }
    function finish(instant) {
      if (finished) return;
      finished = true;
      window.removeEventListener('keydown', onKey, true);
      if (instant) { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); return; }
      overlay.classList.add('est-enter-out');
      setTimeout(function () { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }, 320);
    }
    // Fin natural: al terminar el ciclo de vida el overlay ya está en opacidad 0.
    overlay.addEventListener('animationend', function (ev) {
      if (ev.target === overlay && ev.animationName === 'est-enter-lifecycle') finish(true);
    });
    // Red de seguridad por si animationend no llegara (pestaña en segundo plano, etc.).
    setTimeout(function () { finish(true); }, 3400);
    // Saltar con clic en cualquier parte o con cualquier tecla.
    overlay.addEventListener('click', function () { finish(false); });
    window.addEventListener('keydown', onKey, true);
    var skip = $('est-enter-skip');
    if (skip) skip.addEventListener('click', function (ev) { ev.stopPropagation(); finish(false); });
  }

  function configureBallonDorPage() {
    document.body.classList.toggle('est-bdo-dedicated', IS_BDO_DEDICATED_PAGE);
    if (!IS_BDO_DEDICATED_PAGE) return;
    var demoMonth = IS_BDO_DEMO_PREVIEW ? (requestedBallonDorSeasonMonth() || '2026-09') : null;
    document.title = IS_BDO_DEMO_PREVIEW
      ? 'Demo sintética · ' + demoMonth + ' · Balón de Oro MonteCristo'
      : 'Balón de Oro MonteCristo — Evento mensual';
    var description = document.querySelector('meta[name="description"]');
    if (description) description.setAttribute('content', IS_BDO_DEMO_PREVIEW
      ? 'Demo local sintética del Balón de Oro MonteCristo; los resultados son ficticios y no representan una edición real.'
      : 'Espacio oficial del evento Balón de Oro MonteCristo: presentación de los 16 delanteros, estadísticas, predicciones virtuales y anuncio final.');
    if (IS_BDO_DEMO_PREVIEW) {
      ['est-bdo-demo-notice', 'est-bdo-opening-demo-notice', 'est-bdo-ceremony-demo-notice'].forEach(function (id) {
        var notice = document.getElementById(id);
        if (!notice) return;
        notice.hidden = false;
        var label = notice.querySelector('strong');
        if (label) label.textContent = 'DEMO · EDICIÓN ' + demoMonth + ' · DATOS SINTÉTICOS.';
      });
    }
    var skipLink = document.querySelector('.skip-link');
    if (skipLink) skipLink.textContent = 'Ir al evento Balón de Oro';
    var launchKicker = document.querySelector('.est-bdo-opening-launch-kicker');
    if (launchKicker) launchKicker.textContent = IS_BDO_DEMO_PREVIEW
      ? 'Demo sintética · inauguración de 1:48'
      : 'Inauguración oficial · 1:48';
    var launchCopy = document.querySelector('.est-bdo-opening-launch-copy');
    if (launchCopy) launchCopy.textContent = 'En la primera visita se abre una presentación individual de los 16 candidatos. La fecha de llegada no importa: puedes conocer el evento aunque entres avanzado el ciclo.';
  }

  function syncAuthenticatedProfile(nextProfile, payload) {
    if (!nextProfile) return false;
    var profileChanged = Boolean(S.profile && S.profile.id && S.profile.id !== nextProfile.id);
    if (profileChanged) {
      S.betHistory = null;
      S.betHistoryFetchedAt = 0;
      S.ballonDorReceipt = null;
      S.ballonDorReview = null;
      S.ballonDorIdempotencyKey = null;
    }
    S.profile = nextProfile;
    S.chips = nextProfile.chips;
    updateChips();
    if (payload && Object.prototype.hasOwnProperty.call(payload, 'ballonDorReceipt')
        && !S.ballonDorRequestedSeasonMonth) {
      S.ballonDorReceipt = payload.ballonDorReceipt || null;
      if (S.ballonDorReceipt) {
        S.ballonDorReview = null;
        S.ballonDorIdempotencyKey = null;
      }
    }
    return profileChanged;
  }

  function clearAuthenticatedProfile() {
    S.profile = null;
    S.chips = 0;
    S.betHistory = null;
    S.betHistoryFetchedAt = 0;
    S.ballonDorReceipt = null;
    S.ballonDorReview = null;
    S.ballonDorIdempotencyKey = null;
    updateChips();
  }

  function boot() {
    configureBallonDorPage();
    maybePlayEntry();
    cacheEls();
    S.token = deviceToken();
    S.name = localStorage.getItem('montecristo-name') || ('Aficionado ' + S.token.slice(-4).toUpperCase());
    S.avatar = localStorage.getItem('montecristo-avatar') || 'fox';
    bindUI();
    bindCrowdControls();
    initPitchCanvas();
    loadBallonDorMarket(); // primera pintura por HTTP; funciona aunque Socket.IO no cargue
    if (IS_BDO_DEDICATED_PAGE) loadBallonDorArchive();
    // Con FOOTBALL_ENABLED apagado el backend responde 404 fail-closed (diseño
    // intencional); el flag público de /healthz evita la petición — el
    // navegador loguea todo 404 de red en consola aunque el JS lo maneje.
    fetch('/healthz', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (health) {
        S.promotionsEnabled = Boolean(health && health.promotionsEnabled);
        updatePromotionComposer();
        if (S.promotionsEnabled) refreshPromotionSession();
        if (health && health.football && health.football.enabled === false) return gateTosThenConnect();
        return fetch('/api/estadio/state?token=' + encodeURIComponent(S.token), { cache: 'no-store', credentials: 'same-origin' })
          .then(function (r) { return r.json(); })
          .then(function (data) {
            if (data && data.code === 'account_session_required') { clearAuthenticatedProfile(); renderBallonDorMarket(); var ib = document.getElementById('est-identity-banner'); if (ib) ib.classList.remove('hidden'); return; }
            if (!data || !data.ok) return;
            S.teams = data.teams || {};
            S.tosVersion = data.tosVersion || TOS_FALLBACK;
            if (data.profile) {
              syncAuthenticatedProfile(data.profile, data);
              if (data.profile.id) loadBetHistory({ force: true });
              renderBallonDorMarket();
            }
            renderLobby(data.lobby);
            gateTosThenConnect();
          })
          .catch(function () { gateTosThenConnect(); });
      })
      .catch(function () { gateTosThenConnect(); });
  }

  function gateTosThenConnect() {
    if (localStorage.getItem(TOS_KEY) === S.tosVersion) connect();
    else el['est-tos'].hidden = false;
  }
  function tosAccepted() { return localStorage.getItem(TOS_KEY) === S.tosVersion; }

  function setPromoMessage(text, state) {
    if (!el['est-promo-message']) return;
    el['est-promo-message'].textContent = text || '';
    if (state) el['est-promo-message'].dataset.state = state;
    else delete el['est-promo-message'].dataset.state;
  }

  // Publicidad: visible siempre para explicar el proceso; el formulario solo se abre
  // para un patrocinador (o admin) con un partido dentro de su ventana de 30 minutos.
  function updatePromotionComposer() {
    var section = el['est-ads'], details = el['est-promo-compose'];
    if (!section || !details) return;
    section.hidden = !S.promotionsEnabled;
    if (el['est-ads-open']) el['est-ads-open'].hidden = !S.promotionsEnabled;
    if (!S.promotionsEnabled) return;
    var linked = Boolean(S.promoProfile && S.promoProfile.username);
    var canSubmit = linked && (S.promoProfile.role === 'sponsor' || S.promoProfile.role === 'admin');
    var open = canSubmit && Boolean(S.promoWindowOpen);
    var message;
    if (!S.promoSessionChecked) message = 'Comprobando tu sesión de cuenta…';
    else if (!linked) message = 'Inicia sesión con tu cuenta vinculada para solicitar publicidad.';
    else if (!canSubmit) message = 'Tu cuenta @' + S.promoProfile.username + ' aún no tiene el rol Patrocinador. Pídelo al equipo de administración.';
    else if (!open) message = 'Eres patrocinador. Elige en la lista un partido que empiece en menos de 30 minutos para abrir su publicidad.';
    else message = 'Patrocinador @' + S.promoProfile.username + ': envía tu creatividad para este partido.';
    el['est-promo-auth'].textContent = message;
    el['est-promo-auth'].dataset.state = open ? 'ready' : '';
    el['est-promo-login'].hidden = linked;
    el['est-promo-refresh'].hidden = linked;
    details.hidden = !open;
    el['est-promo-form'].hidden = !open;
  }

  function refreshPromotionSession() {
    if (!S.promotionsEnabled) return Promise.resolve(null);
    return fetch('/api/auth/session', { cache: 'no-store', credentials: 'same-origin' })
      .then(function (response) { return response.json().catch(function () { return {}; }); })
      .then(function (data) {
        S.promoSessionChecked = true;
        if (data && data.ok && data.profile && data.profile.username) {
          S.promoProfile = data.profile;
          S.promoCsrfToken = data.csrfToken || null;
        } else {
          S.promoProfile = null;
          S.promoCsrfToken = null;
        }
        updatePromotionComposer();
        if (S.promoProfile && S.promoMatchId) loadOwnPromotion(S.promoMatchId);
        return S.promoProfile;
      })
      .catch(function () {
        S.promoSessionChecked = true;
        S.promoProfile = null;
        S.promoCsrfToken = null;
        updatePromotionComposer();
        return null;
      });
  }

  function loadOwnPromotion(matchId) {
    if (!S.promoProfile || !matchId) return Promise.resolve(null);
    return fetch('/api/estadio/promotions/' + encodeURIComponent(matchId) + '/mine', {
      cache: 'no-store', credentials: 'same-origin'
    }).then(function (response) { return response.json().catch(function () { return {}; }); })
      .then(function (data) {
        if (S.promoMatchId !== matchId || !data || !data.ok) return null;
        var promotion = data.promotion;
        if (!promotion) { setPromoMessage('', ''); return null; }
        if (promotion.status === 'pending') {
          setPromoMessage('En revisión administrativa. No se han cobrado fichas.', 'success');
        } else if (promotion.status === 'approved') {
          setPromoMessage('Aprobada: se cobraron ' + fmt(promotion.chargedAmount || 250) + ' fichas.', 'success');
        } else if (promotion.status === 'rejected') {
          setPromoMessage('No aprobada. Sin cobro.' + (promotion.reviewReason ? ' ' + promotion.reviewReason : ''), 'error');
        }
        return promotion;
      }).catch(function () { return null; });
  }

  // ===== Socket =====
  function setConn(state) {
    var b = el['est-connection'];
    b.className = 'connection-badge ' + state;
    b.lastElementChild.textContent = state === 'connected' ? 'Conectado' : state === 'connecting' ? 'Conectando' : 'Sin conexión';
  }
  function connect() {
    if (S.socket) return;
    if (typeof window.io !== 'function') {
      setConn('error');
      startBallonDorPolling();
      return;
    }
    try { S.socket = window.io({ auth: { deviceToken: S.token } }); }
    catch (_) {
      S.socket = null;
      setConn('error');
      startBallonDorPolling();
      return;
    }
    S.socket.on('connect', function () {
      setConn('connected');
      stopBallonDorPolling();
      updateCrowdAvailability();
      subscribeLobby();
      requestBallonDorMarket();
      if (S.betRankingSubscribed && ledgerOpen() && S.ledgerView === 'ranking') S.socket.emit('bet_ranking_get');
      renderBetRanking();
    });
    S.socket.on('disconnect', function () { if (activeNews) leaveTransfersNews(); S.dailyNewsSeq++; S.dailyNewsBusy = false; S.matchSubscribeSeq++; S.requestedMatchId = null; S.fantasySeq++; S.fantasyBusy = false; S.fanSeq++; S.fanBusy = false; setConn('error'); startBallonDorPolling(); renderBetRanking(); updateCrowdAvailability(); renderPreshow(currentServerTime()); });
    S.socket.on('connect_error', function () { setConn('error'); startBallonDorPolling(); });
    S.socket.on('football:lobby', function (lobby) { renderLobby(lobby); });
    S.socket.on('football:ballon_dor_market', function (payload) {
      S.ballonDorRequestSeq++;
      setBallonDorFeed('socket', 'En vivo · Socket.IO');
      var market = payload && Object.prototype.hasOwnProperty.call(payload, 'market') ? payload.market : payload;
      applyBallonDorMarket(market || null);
    });
    S.socket.on('football:tick', onTick);
    S.socket.on('football:event', onEvent);
    S.socket.on('football:goal', onGoalCue);
    S.socket.on('football:chat', onCrowdChat);
    S.socket.on('football:stands_state', onStandsState);
    S.socket.on('football:reaction', onCrowdReaction);
    S.socket.on('football:commentary', onCommentary);
    S.socket.on('football:odds', onOdds);
    S.socket.on('football:settlement', onSettlement);
    // La quiniela se liquidó o entró un boleto. El aviso trae solo la señal
    // (temporada, jornada, cierre y bote); el estado completo se pide únicamente
    // si el panel está abierto y algo cambió de verdad, para no gastar una
    // petición —ni el payload entero— en cada boleto del evento.
    S.socket.on('football:quiniela_updated', function (signal) {
      if (!signalChanged(signal)) return;
      var panel = document.querySelector('[data-hub-panel="quiniela"]');
      if (panel && !panel.hidden) refreshQuiniela();
    });
    S.socket.on('bet_ranking_state', function (snapshot) {
      if (!snapshot || !snapshot.ranking) return;
      S.betRanking = snapshot;
      if (ledgerOpen() && S.ledgerView === 'ranking') renderBetRanking();
    });
    S.socket.on('football:status', onStatus);
    S.socket.on('football:rescheduled', onRescheduled);
    // Cuenta moderada: el servidor avisa 250 ms antes de cerrar la sesión. La
    // publicidad exige cuenta, así que el formulario vuelve a modo invitado.
    S.socket.on('account_moderated', function (data) {
      S.promoProfile = null;
      S.promoCsrfToken = null;
      updatePromotionComposer();
      toast(data && data.status === 'banned'
        ? 'Tu cuenta fue bloqueada. Puedes seguir como invitado.'
        : 'Tu cuenta fue suspendida. Puedes seguir como invitado.', 'lose');
    });
    S.socket.on('account_chips_updated', function (data) {
      if (!data || !S.promoProfile || data.profileId !== S.promoProfile.id) return;
      S.promoProfile.chips = Number(data.chips) || 0;
      if (S.profile && S.profile.id === data.profileId) {
        S.profile.chips = S.promoProfile.chips;
        S.chips = S.promoProfile.chips;
        updateChips();
      }
      if (data.matchId === S.promoMatchId) loadOwnPromotion(data.matchId);
    });
  }
  function subscribeLobby() {
    S.socket.emit('football:subscribe', { scope: 'lobby', token: S.token, name: S.name, avatar: S.avatar, tos: S.tosVersion }, function (res) {
      if (!res || !res.ok) return onSubError(res);
      S.teams = res.teams || S.teams;
      if (res.code === 'account_session_required') { clearAuthenticatedProfile(); renderBallonDorMarket(); var ib = document.getElementById('est-identity-banner'); if (ib) ib.classList.remove('hidden'); return; }
      if (res.profile) syncAuthenticatedProfile(res.profile, res);
      refreshFantasy();
      refreshFan();
      renderBallonDorMarket();
      renderLobby(res.lobby);
      // Socket.IO abandona las salas al desconectarse; recuperar la sala y la
      // instantánea del partido que el espectador ya había elegido.
      if (S.currentMatchId && !S.requestedMatchId) selectMatch(S.currentMatchId);
      if (clubModalOpen()) loadClubModal(clubModalShownId, true);
      // Al entrar (también si el partido ya terminó) se trae el historial y pagos.
      loadBetHistory({ force: true });
      checkDailyNews(true);
    });
  }
  function onSubError(res) {
    var code = res && res.code;
    if (code === 'tos_required') { el['est-tos'].hidden = false; return; }
    if (code === 'name_taken') { toast('Ese nombre ya está en uso. Cambia tu apodo en el casino.', 'lose'); return; }
    if (code === 'room_full') { toast('La sala está llena; intenta con otro partido.', 'lose'); return; }
    toast((res && res.error) || 'No se pudo entrar al Estadio.', 'lose');
  }

  // ===== Balón de Oro: lectura viva, fallback HTTP, predicción y recibo =====
  var BALLON_DOR_MARKET = 'balon_de_oro';
  var BALLON_DOR_POLL_MS = 15000;
  // El mercado del Balón de Oro se refresca cada 15 s solo con la pestaña a la
  // vista; oculta, cada 2 minutos (y al volver se refresca al instante).
  var BALLON_DOR_HIDDEN_MS = 120 * 1000;

  function setBallonDorFeed(state, text) {
    if (!el['est-bdo-feed']) return;
    el['est-bdo-feed'].textContent = text;
    el['est-bdo-feed'].dataset.state = state;
  }

  function setBallonDorMessage(text, state) {
    if (!el['est-bdo-message']) return;
    el['est-bdo-message'].textContent = text || '';
    if (state) el['est-bdo-message'].dataset.state = state;
    else delete el['est-bdo-message'].dataset.state;
  }

  function ballonDorInterval() {
    return document.hidden ? BALLON_DOR_HIDDEN_MS : BALLON_DOR_POLL_MS;
  }
  function restartBallonDorPolling() {
    if (S.ballonDorPollingId == null) return;
    window.clearInterval(S.ballonDorPollingId);
    S.ballonDorPollingId = window.setInterval(loadBallonDorMarket, ballonDorInterval());
  }
  function startBallonDorPolling() {
    setBallonDorFeed('http', 'Respaldo HTTP · actualización cada 15 s');
    if (S.ballonDorPollingId != null) return;
    S.ballonDorPollingId = window.setInterval(loadBallonDorMarket, ballonDorInterval());
  }

  function stopBallonDorPolling() {
    if (S.ballonDorPollingId == null) return;
    window.clearInterval(S.ballonDorPollingId);
    S.ballonDorPollingId = null;
  }

  function loadBallonDorMarket() {
    var seq = ++S.ballonDorRequestSeq;
    if (!S.ballonDorMarket) S.ballonDorLoading = true;
    renderBallonDorMarket();
    var query = S.ballonDorRequestedSeasonMonth
      ? '?seasonMonth=' + encodeURIComponent(S.ballonDorRequestedSeasonMonth) : '';
    return fetch('/api/estadio/ballon-dor' + query, { cache: 'no-store' })
      .then(function (response) {
        return response.json().catch(function () { return null; }).then(function (data) {
          return { ok: response.ok !== false, data: data };
        });
      })
      .then(function (result) {
        if (seq !== S.ballonDorRequestSeq) return null;
        if (!result.ok || !result.data || !result.data.ok) throw new Error('mercado_no_disponible');
        S.ballonDorError = false;
        S.ballonDorLoading = false;
        applyBallonDorMarket(result.data.market || null);
        if (S.socket && S.socket.connected) setBallonDorFeed('socket', 'En vivo · Socket.IO');
        else setBallonDorFeed('http', 'Respaldo HTTP · actualización cada 15 s');
        return result.data.market || null;
      })
      .catch(function () {
        if (seq !== S.ballonDorRequestSeq) return null;
        S.ballonDorLoading = false;
        S.ballonDorError = true;
        setBallonDorFeed('error', 'Sin actualización del servidor');
        if (!S.ballonDorMarket) {
          setBallonDorFeedback('No pudimos cargar el mercado. Revisa tu conexión e inténtalo de nuevo.', 'error');
        } else {
          setBallonDorFeedback('No se pudo actualizar; se conserva la última información recibida.', 'error');
        }
        renderBallonDorMarket();
        return null;
      });
  }

  function requestBallonDorMarket() {
    if (!S.socket || !S.socket.connected) return;
    S.socket.emit('football:ballon_dor_market', {
      seasonMonth: S.ballonDorRequestedSeasonMonth || undefined
    }, function (result) {
      if (result && result.ok) {
        S.ballonDorRequestSeq++;
        setBallonDorFeed('socket', 'En vivo · Socket.IO');
        if (Object.prototype.hasOwnProperty.call(result, 'ballonDorReceipt')) {
          S.ballonDorReceipt = result.ballonDorReceipt || null;
          if (S.ballonDorReceipt) {
            S.ballonDorReview = null;
            S.ballonDorIdempotencyKey = null;
          }
        }
        applyBallonDorMarket(result.market || null);
      }
    });
  }

  function applyBallonDorMarket(market) {
    if (market && S.ballonDorRequestedSeasonMonth
        && String(market.seasonMonth || '') !== S.ballonDorRequestedSeasonMonth) return;
    var previous = S.ballonDorMarket;
    if (market && previous) {
      if (String(market.seasonMonth || '') < String(previous.seasonMonth || '')) return;
      if (market.seasonMonth === previous.seasonMonth
          && Number(market.updatedAt || 0) < Number(previous.updatedAt || 0)) return;
    }
    if (!market) {
      S.ballonDorMarket = null;
      S.ballonDorSelection = '';
      S.ballonDorReview = null;
      S.ballonDorIdempotencyKey = null;
      S.ballonDorError = false;
      S.ballonDorLoading = false;
      renderBallonDorMarket();
      return;
    }
    if (S.ballonDorReview && previous && previous.seasonMonth === market.seasonMonth) {
      var priorQuote = (previous.candidates || []).find(function (candidate) {
        return candidate.id === S.ballonDorReview.selection;
      });
      var nextQuote = (market.candidates || []).find(function (candidate) {
        return candidate.id === S.ballonDorReview.selection;
      });
      if (!priorQuote || !nextQuote || Number(priorQuote.odds) !== Number(nextQuote.odds)
          || market.status !== 'active') {
        S.ballonDorReview = null;
        S.ballonDorIdempotencyKey = null;
        setBallonDorMessage('El mercado cambió mientras revisabas. Confirma de nuevo con la cuota vigente.', 'error');
      }
    }
    S.ballonDorMarket = market;
    S.ballonDorError = false;
    S.ballonDorLoading = false;
    if (S.ballonDorSelection && !(market.candidates || []).some(function (candidate) {
      return candidate.id === S.ballonDorSelection;
    })) S.ballonDorSelection = '';
    renderBallonDorMarket();
    if (!previous) renderBallonDorArchive();
    maybeAutoOpenBallonDorOpening();
    if (IS_BDO_DEDICATED_PAGE && market.status === 'settled'
        && (!previous || previous.status !== 'settled' || (!previous.result && market.result))) loadBallonDorArchive();
  }

  function setBallonDorFeedback(text, state) {
    var box = el['est-bdo-feedback'];
    if (!box) return;
    box.textContent = text || '';
    if (state) box.dataset.state = state;
    else delete box.dataset.state;
  }

  function ballonDorMonthLabel(seasonMonth) {
    var match = /^(\d{4})-(\d{2})$/.exec(String(seasonMonth || ''));
    if (!match) return String(seasonMonth || 'esta temporada');
    try {
      return new Date(Number(match[1]), Number(match[2]) - 1, 1).toLocaleDateString('es-MX', {
        month: 'long', year: 'numeric', timeZone: 'UTC'
      });
    } catch (_) { return String(seasonMonth); }
  }

  function ballonDorOfficialRows(market) {
    if (!market || market.status !== 'settled' || !market.result || !market.ceremony
        || market.ceremony.verified !== true || market.ceremony.eventId !== market.eventId
        || market.ceremony.seasonMonth !== market.seasonMonth
        || Number(market.ceremony.finalizedAt) !== Number(market.result.finalizedAt)
        || !Array.isArray(market.candidates) || market.candidates.length !== 16
        || !Array.isArray(market.result.ranking) || market.result.ranking.length !== 16) return null;
    var byId = new Map(market.candidates.map(function (candidate) { return [candidate.id, candidate]; }));
    var ranking = market.result.ranking.slice().sort(function (a, b) { return Number(a.rank) - Number(b.rank); });
    var seen = Object.create(null);
    var rows = [];
    for (var i = 0; i < ranking.length; i++) {
      var row = ranking[i];
      var candidate = row && byId.get(row.candidateId);
      if (!candidate || seen[row.candidateId] || Number(row.rank) !== i + 1
          || !Number.isSafeInteger(Number(row.score))
          || Number(candidate.points && candidate.points.total) !== Number(row.score)) return null;
      seen[row.candidateId] = true;
      rows.push({ rank: i + 1, score: Number(row.score), candidate: candidate });
    }
    if (rows[0].candidate.id !== market.result.winnerCandidateId
        || rows[0].score !== Number(market.result.winnerScore)) return null;
    return rows;
  }

  function loadBallonDorArchive() {
    if (!IS_BDO_DEDICATED_PAGE) return Promise.resolve(null);
    var seq = ++S.ballonDorArchiveRequestSeq;
    S.ballonDorArchiveLoading = true;
    S.ballonDorArchiveError = false;
    renderBallonDorArchive();
    return fetch('/api/estadio/ballon-dor/archive', { cache: 'no-store' })
      .then(function (response) {
        return response.json().catch(function () { return null; }).then(function (data) {
          return { ok: response.ok !== false, data: data };
        });
      })
      .then(function (result) {
        if (seq !== S.ballonDorArchiveRequestSeq) return null;
        if (!result.ok || !result.data || !result.data.ok || !Array.isArray(result.data.cycles)) {
          throw new Error('archive_unavailable');
        }
        S.ballonDorArchive = result.data.cycles;
        S.ballonDorArchiveError = false;
        S.ballonDorArchiveLoading = false;
        renderBallonDorArchive();
        return S.ballonDorArchive;
      })
      .catch(function () {
        if (seq !== S.ballonDorArchiveRequestSeq) return null;
        S.ballonDorArchiveError = true;
        S.ballonDorArchiveLoading = false;
        renderBallonDorArchive();
        return null;
      });
  }

  function renderBallonDorArchive() {
    var nav = el['est-bdo-archive'];
    var list = el['est-bdo-archive-list'];
    var status = el['est-bdo-archive-status'];
    if (!nav || !list || !status) return;
    nav.hidden = !IS_BDO_DEDICATED_PAGE;
    list.textContent = '';
    if (S.ballonDorArchiveLoading) {
      status.textContent = 'Consultando ediciones guardadas…';
      return;
    }
    if (S.ballonDorArchiveError) {
      status.textContent = 'No se pudo cargar el archivo. El resultado abierto sigue disponible.';
      var retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'text-button';
      retry.textContent = 'Reintentar';
      retry.addEventListener('click', loadBallonDorArchive);
      list.appendChild(retry);
      return;
    }
    var cycles = Array.isArray(S.ballonDorArchive) ? S.ballonDorArchive : [];
    status.textContent = cycles.length ? 'Cada enlace vuelve a leer la edición persistida; repetir no vuelve a liquidar.' : 'Todavía no hay ediciones guardadas.';
    if (!cycles.length) {
      var empty = document.createElement('p');
      empty.className = 'est-bdo-archive-empty';
      empty.textContent = 'Las ceremonias y resultados oficiales aparecerán aquí después del cierre de cada temporada.';
      list.appendChild(empty);
      return;
    }
    var currentMonth = S.ballonDorRequestedSeasonMonth || (S.ballonDorMarket && S.ballonDorMarket.seasonMonth);
    cycles.forEach(function (cycle) {
      if (!cycle || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(cycle.seasonMonth || ''))) return;
      var link = document.createElement('a');
      link.className = 'est-bdo-archive-link';
      link.href = '/balon-de-oro?seasonMonth=' + encodeURIComponent(cycle.seasonMonth)
        + (IS_BDO_DEMO_PREVIEW ? '&demo=1' : '');
      if (cycle.seasonMonth === currentMonth) link.setAttribute('aria-current', 'page');
      var month = document.createElement('span');
      month.className = 'est-bdo-archive-month';
      month.textContent = ballonDorMonthLabel(cycle.seasonMonth);
      var result = document.createElement('span');
      result.className = 'est-bdo-archive-result';
      if (cycle.winner && cycle.status === 'settled') {
        result.innerHTML = '🏆 ' + esc(cycle.winner.playerName) + ' · ' + clubCrestMarkup(cycle.winner.clubId, 'est-inline-crest') + esc(cycle.winner.clubName) + ' · ' + fmt(cycle.winner.score) + ' puntos';
      } else if (cycle.status === 'cancelled') result.textContent = 'Edición cancelada · no se liquidó un ganador.';
      else result.textContent = 'Edición ' + (cycle.status || 'sin estado') + ' · consulta la clasificación oficial.';
      var state = document.createElement('span');
      state.className = 'est-bdo-archive-state';
      state.textContent = cycle.status === 'settled' && cycle.ceremony && cycle.ceremony.verified
        ? 'Resultado verificado · repetir ceremonia' : 'Abrir edición';
      link.appendChild(month);
      link.appendChild(result);
      link.appendChild(state);
      list.appendChild(link);
    });
  }

  function ceremonyEligibleAt(market) {
    var finalizedAt = Number(market && market.result && market.result.finalizedAt) || 0;
    var scheduledAt = Number(market && market.finalization && market.finalization.scheduledAt) || 0;
    var announcementAt = Number(market && market.resultAnnouncementAt) || 0;
    return Math.max(finalizedAt, scheduledAt, announcementAt);
  }

  function scheduleBallonDorCeremonyUnlock(market) {
    var unlockAt = ceremonyEligibleAt(market);
    var waitingForPublicAnnouncement = Boolean(market && market.status === 'settled'
      && !market.result && unlockAt > Date.now());
    var rows = ballonDorOfficialRows(market);
    if (!waitingForPublicAnnouncement && !rows) {
      if (S.ballonDorCeremonyUnlockTimer != null) window.clearTimeout(S.ballonDorCeremonyUnlockTimer);
      S.ballonDorCeremonyUnlockTimer = null;
      S.ballonDorCeremonyUnlockAt = 0;
      return;
    }
    if (!Number.isFinite(unlockAt) || unlockAt <= Date.now()) {
      if (S.ballonDorCeremonyUnlockTimer != null) window.clearTimeout(S.ballonDorCeremonyUnlockTimer);
      S.ballonDorCeremonyUnlockTimer = null;
      S.ballonDorCeremonyUnlockAt = unlockAt;
      return;
    }
    if (S.ballonDorCeremonyUnlockAt === unlockAt && S.ballonDorCeremonyUnlockTimer != null) return;
    if (S.ballonDorCeremonyUnlockTimer != null) window.clearTimeout(S.ballonDorCeremonyUnlockTimer);
    S.ballonDorCeremonyUnlockAt = unlockAt;
    S.ballonDorCeremonyUnlockTimer = window.setTimeout(function () {
      S.ballonDorCeremonyUnlockTimer = null;
      if (waitingForPublicAnnouncement) loadBallonDorMarket();
      else renderBallonDorMarket();
    }, Math.min(unlockAt - Date.now() + 25, 2147480000));
  }

  function renderBallonDorCeremonyPanel(market) {
    var panel = el['est-bdo-ceremony-panel'];
    var status = el['est-bdo-ceremony-panel-status'];
    var button = el['est-bdo-ceremony-start'];
    if (!panel || !status || !button) return;
    var settled = Boolean(market && market.status === 'settled');
    panel.hidden = !settled;
    if (!settled) {
      button.disabled = true;
      scheduleBallonDorCeremonyUnlock(null);
      return;
    }
    var rows = ballonDorOfficialRows(market);
    var verified = Boolean(rows);
    var eligibleAt = ceremonyEligibleAt(market);
    var waitingForAnnouncement = !market.result && eligibleAt > Date.now();
    var available = verified && eligibleAt > 0 && Date.now() >= eligibleAt;
    button.disabled = !available;
    button.textContent = S.ballonDorRequestedSeasonMonth ? 'Repetir ceremonia del archivo' : 'Ver ceremonia final';
    if (waitingForAnnouncement) {
      status.textContent = 'El cierre oficial ya está guardado. La identidad del podio se publicará en la ceremonia de las 10:00 p. m., después del último partido.';
    } else if (!verified) {
      status.textContent = 'No se puede validar el resultado persistido; la ceremonia queda bloqueada.';
    } else if (!available) {
      var date = formatBallonDorScheduleDate(eligibleAt, market.finalization?.timeZone || 'America/Mexico_City');
      status.textContent = 'Resultado persistido y verificado. La ceremonia se habilita a las 10:00 p. m., después del último partido.' + (date ? ' Horario: ' + date + '.' : '');
    } else if (market.ceremony && market.ceremony.settlementComplete) {
      status.textContent = 'Resultado oficial verificado. Las predicciones acertadas ya se liquidaron en fichas virtuales; puedes reproducir el evento sin repetir pagos.';
    } else {
      var pending = Number(market.ceremony && market.ceremony.pendingPayoutCount) || 0;
      status.textContent = 'Resultado oficial verificado. La conciliación de ' + pending + ' predicción(es) sigue pendiente; el replay no modifica la liquidación.';
    }
    scheduleBallonDorCeremonyUnlock(market);
  }

  function ballonDorCancelReason(reason) {
    return ({
      temporada_truncada: 'La temporada se truncó antes de poder cerrar el premio.',
      apertura_no_realizada_dia_1: 'El ciclo no pudo abrirse el día 1.',
      calendario_invalido: 'El calendario no cumplió las condiciones para abrir el mercado.',
      temporada_no_cerrada_antes_reset: 'La temporada no se completó válidamente antes del reset mensual.',
      desempate_no_resuelto_antes_reset: 'El desempate oficial no pudo resolverse antes del reset mensual.',
      desempate_no_cabe_en_ventana_de_cierre: 'No quedó tiempo suficiente para resolver el desempate oficial.'
    })[reason] || 'El ciclo se canceló (' + String(reason || 'motivo no disponible').replace(/[_<>]/g, ' ') + ').';
  }

  function isReplacedActiveVoid(market, item) {
    return Boolean(market && market.status === 'active' && item && item.status === 'void' && item.payoutApplied !== false);
  }

  function currentBallonDorTicket() {
    var market = S.ballonDorMarket;
    var month = market && market.seasonMonth;
    var entries = S.betHistory && Array.isArray(S.betHistory.entries) ? S.betHistory.entries : [];
    var pinned = S.betHistory && S.betHistory.ballonDorTicket;
    if (pinned && pinned.market === BALLON_DOR_MARKET
        && (!month || pinned.seasonMonth === month)
        && !isReplacedActiveVoid(market, pinned)) {
      return pinned;
    }
    var entry = entries.find(function (item) {
      return item.kind === 'future' && item.market === BALLON_DOR_MARKET
        && (!month || item.seasonMonth === month)
        && !isReplacedActiveVoid(market, item);
    });
    if (entry) return entry;
    if (S.ballonDorReceipt && S.ballonDorReceipt.market === BALLON_DOR_MARKET
        && (!month || S.ballonDorReceipt.seasonMonth === month)
        && !isReplacedActiveVoid(market, S.ballonDorReceipt)
        && !entries.some(function (item) { return item.id === S.ballonDorReceipt.id && isReplacedActiveVoid(market, item); })) return S.ballonDorReceipt;
    return null;
  }

  function ballonDorStakeBounds() {
    var chips = Math.max(0, Math.floor(Number(S.chips) || 0));
    var max = Math.min(Math.floor(chips * STAKE_MAX_FRAC), STAKE_ABS_MAX);
    var min = Math.min(Math.max(1, Math.floor(chips * STAKE_MIN_FRAC)), chips);
    if (min > max) min = max;
    return { min: Math.max(0, min), max: Math.max(0, max) };
  }

  function ballonDorQuote(candidate) {
    if (!candidate || !Number.isFinite(Number(candidate.odds))) return null;
    return Number(candidate.odds);
  }

  function ballonDorCandidateName(market, candidateId) {
    var candidate = (market && market.candidates || []).find(function (item) { return item.id === candidateId; });
    return candidate ? candidate.playerName + ' · ' + candidate.clubName : String(candidateId || 'candidato');
  }

  // El playerId es estable entre ediciones; el id del candidato incluye el mes y
  // no debe utilizarse para direccionar un avatar reutilizable.
  function ballonDorAvatarUrl(candidate) {
    var playerId = String(candidate && candidate.playerId || '');
    if (!/^[a-zA-Z0-9_-]{1,40}$/.test(playerId)) playerId = 'default';
    return '/assets/ballon-dor-avatars/' + encodeURIComponent(playerId) + '.svg';
  }

  function bindBallonDorAvatarFallback(img) {
    if (!img || img.dataset.bdoFallbackBound === '1') return;
    img.dataset.bdoFallbackBound = '1';
    img.addEventListener('error', function () {
      if (img.getAttribute('src') !== '/assets/ballon-dor-avatars/default.svg') {
        img.src = '/assets/ballon-dor-avatars/default.svg';
      }
    });
  }

  function ballonDorNameAudioUrl(candidate) {
    var playerId = String(candidate && candidate.playerId || '');
    if (!/^[a-zA-Z0-9_-]{1,40}$/.test(playerId)) return null;
    return BALLON_DOR_CEREMONY_NAME_BASE + encodeURIComponent(playerId) + '.mp3';
  }

  function formatBallonDorScheduleDate(timestamp, timeZone) {
    try {
      return new Intl.DateTimeFormat('es-MX', {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: timeZone || 'America/Mexico_City'
      }).format(new Date(timestamp));
    } catch (_) { return ''; }
  }

  function ballonDorCoverageLabel(market) {
    var coverage = market && market.result && market.result.coverage;
    var played = coverage && Number(coverage.played);
    var total = coverage && Number(coverage.total);
    if (!Number.isFinite(played) || !Number.isFinite(total) || total <= 0 || played >= total) return '';
    var percent = Math.round(played * 1000 / total) / 10;
    return 'Muestra verificada: ' + played + ' de ' + total + ' partidos (' + percent + ' %).';
  }

  function renderBallonDorFinalization(market) {
    var message = el['est-bdo-finalization-message'];
    var date = el['est-bdo-finalization-date'];
    if (!message || !date) return;
    var schedule = market && market.finalization;
    var at = schedule && Number(schedule.scheduledAt);
    if (!Number.isFinite(at) || at <= 0) {
      date.hidden = true;
      date.textContent = '';
      message.innerHTML = 'Después del último partido · <strong>10:00 p. m.</strong> · hora de Ciudad de México.';
      return;
    }
    var afterMatch = schedule.afterMatch || {};
    var afterText = afterMatch.desempate
      ? 'después del partido de desempate oficial'
      : (Number(afterMatch.jornada) === 30 ? 'después del último partido de J30' : 'después del último partido del ciclo');
    var displayAt = market.status === 'settled'
      ? (Number(market.resultAnnouncementAt) || Math.max(at, Number(schedule.actualAt) || 0)) : at;
    var dateLabel = formatBallonDorScheduleDate(displayAt, schedule.timeZone || 'America/Mexico_City');
    date.textContent = dateLabel ? 'Fecha prevista: ' + dateLabel + '.' : '';
    date.hidden = !dateLabel;
    date.dateTime = new Date(displayAt).toISOString();
    if (market.status === 'cancelled') {
      message.innerHTML = 'Horario previsto: <strong>10:00 p. m.</strong>, ' + afterText + ' (hora de Ciudad de México). Este ciclo fue cancelado y no tendrá ceremonia.';
      return;
    }
    if (market.status === 'settled') {
      var announcementAt = displayAt;
      var announcedDate = formatBallonDorScheduleDate(announcementAt, schedule.timeZone || 'America/Mexico_City');
      var actual = formatBallonDorScheduleDate(schedule.actualAt, schedule.timeZone || 'America/Mexico_City');
      if (announcementAt > Date.now()) {
        message.innerHTML = 'El resultado oficial quedó cerrado y resguardado. El anuncio público será a las <strong>10:00 p. m.</strong>, ' + afterText + ' (hora de Ciudad de México).';
        date.textContent = (actual ? 'Cierre oficial completado: ' + actual + '. ' : '')
          + (announcedDate ? 'Anuncio previsto: ' + announcedDate + '.' : '');
      } else {
        var coverageLabel = ballonDorCoverageLabel(market);
        message.innerHTML = market.result
          ? 'Resultado oficial publicado y ceremonia disponible. Horario de anuncio: <strong>10:00 p. m.</strong>, ' + afterText + ' (hora de Ciudad de México).'
            + (coverageLabel ? ' ' + coverageLabel : '')
          : 'Cierre oficial completado; el resultado no está disponible para publicación. La ceremonia queda bloqueada.';
        date.textContent = announcedDate ? 'Anuncio oficial: ' + announcedDate + '.' : '';
      }
      return;
    }
    var delayed = at < Date.now();
    message.innerHTML = delayed
      ? 'La hora prevista de <strong>10:00 p. m.</strong> ya pasó; el anuncio llegará al terminar el último partido, en hora de Ciudad de México.'
      : 'El cierre y anuncio final será a las <strong>10:00 p. m.</strong>, ' + afterText + ' · hora de Ciudad de México.';
  }

  function ballonDorStatusMessage(market) {
    var month = ballonDorMonthLabel(market.seasonMonth);
    var after = market.oddsSnapshot && Number(market.oddsSnapshot.afterJornada);
    var quoteDate = after > 0 ? 'Cuotas actualizadas tras J' + after + '.' : 'Cuotas iniciales del ciclo.';
    if (market.status === 'scheduled') return 'Ciclo de ' + month + ' programado. El mercado abre el día 1 de ' + month + ' (hora de Ciudad de México).';
    if (market.status === 'active') return 'Predicciones abiertas para ' + month + '. El mercado cierra automáticamente cuando se asienten los ocho partidos de J20. ' + quoteDate;
    if (market.status === 'locked') return 'Mercado cerrado tras asentarse los ocho partidos de J20. No se aceptan nuevas predicciones; la liga continúa. El premio puede cerrarse con más del 90 % de partidos asentados y estadísticas verificadas.';
    if (market.status === 'settled') {
      if (!market.result && Number(market.resultAnnouncementAt) > Date.now()) {
        return 'La liquidación oficial está cerrada y persistida. El podio se anunciará en la ceremonia de las 10:00 p. m., después del último partido.';
      }
      var winner = market.result && market.result.winnerCandidateId;
      return 'Ciclo liquidado. Ganador: ' + (winner ? ballonDorCandidateName(market, winner) : 'resultado oficial pendiente de verificación') + '.';
    }
    if (market.status === 'cancelled') return 'Mercado cancelado: ' + ballonDorCancelReason(market.cancellationReason) + ' Los boletos se reembolsan por el stake exacto.';
    return 'Estado del ciclo no disponible.';
  }

  function renderBallonDorMarket() {
    var market = S.ballonDorMarket;
    renderBallonDorOpeningButton();
    renderBallonDorFinalization(market);
    renderBallonDorCeremonyPanel(market);
    if (!el['est-bdo-status']) return;
    if (!market) {
      el['est-bdo-status'].textContent = S.ballonDorLoading ? 'Cargando ciclo' : (S.ballonDorError ? 'Sin conexión' : 'Sin ciclo activo');
      el['est-bdo-status'].dataset.state = S.ballonDorError ? 'cancelled' : 'scheduled';
      if (!S.ballonDorError) {
        setBallonDorFeedback(S.ballonDorLoading
          ? 'Consultando el calendario y los 16 candidatos…'
          : 'Todavía no hay un ciclo de Balón de Oro disponible.', S.ballonDorLoading ? '' : '');
      }
      if (el['est-bdo-table-wrap']) el['est-bdo-table-wrap'].hidden = true;
      if (el['est-bdo-bet-area']) el['est-bdo-bet-area'].hidden = true;
      if (el['est-bdo-retry']) el['est-bdo-retry'].hidden = !S.ballonDorError;
      return;
    }

    var stateLabels = { scheduled: 'Programado', active: 'Predicciones abiertas', locked: 'Mercado cerrado', settled: 'Liquidado', cancelled: 'Cancelado' };
    el['est-bdo-status'].textContent = stateLabels[market.status] || 'Estado no disponible';
    el['est-bdo-status'].dataset.state = market.status || '';
    el['est-bdo-summary'].textContent = ballonDorStatusMessage(market);
    var summaryWinner = market.status === 'settled' && market.result && (market.candidates || []).find(function (c) { return c.id === market.result.winnerCandidateId; });
    if (summaryWinner) {
      el['est-bdo-summary'].textContent = 'Ciclo liquidado. Ganador: ' + summaryWinner.playerName + ' · ';
      el['est-bdo-summary'].insertAdjacentHTML('beforeend', clubCrestMarkup(summaryWinner.clubId, 'est-inline-crest'));
      el['est-bdo-summary'].appendChild(document.createTextNode(summaryWinner.clubName + '.'));
    }
    if (!S.ballonDorError) {
      var progress = market.oddsSnapshot && Number(market.oddsSnapshot.afterJornada);
      if (market.status === 'settled' && !market.result && Number(market.resultAnnouncementAt) > Date.now()) {
        setBallonDorFeedback('La liquidación oficial está guardada. La tabla final y el podio se publicarán en la ceremonia de las 10:00 p. m.', '');
      } else {
        setBallonDorFeedback(progress > 0
          ? 'Probabilidades y cuotas calculadas en el servidor con 2,000 simulaciones reproducibles; última actualización al completar J' + progress + '.'
          : (market.status === 'active'
            ? 'Cuotas y probabilidades del servidor · margen objetivo 10 % · cuota máxima 51.0.'
            : 'El ciclo conserva un delantero ST existente por club; las estadísticas solo cuentan J1–J30.'), '');
      }
    }
    if (el['est-bdo-retry']) el['est-bdo-retry'].hidden = !S.ballonDorError;
    if (el['est-bdo-table-wrap']) el['est-bdo-table-wrap'].hidden = market.status === 'settled' && !market.result;

    var candidates = (market.candidates || []).slice();
    var marketIncomplete = candidates.length !== 16;
    var officialRank = new Map();
    if (market.result && Array.isArray(market.result.ranking)) {
      market.result.ranking.forEach(function (row) { officialRank.set(row.candidateId, row.rank); });
    }
    candidates.sort(function (a, b) {
      if (officialRank.size) return (officialRank.get(a.id) || 99) - (officialRank.get(b.id) || 99);
      var ap = Number(a.points && a.points.total) || 0, bp = Number(b.points && b.points.total) || 0;
      var as = a.stats || {}, bs = b.stats || {};
      return bp - ap || (Number(bs.goals) || 0) - (Number(as.goals) || 0)
        || (Number(bs.assists) || 0) - (Number(as.assists) || 0)
        || ((Number(as.yellowCards) || 0) + 3 * (Number(as.redCards) || 0))
          - ((Number(bs.yellowCards) || 0) + 3 * (Number(bs.redCards) || 0))
        || String(a.clubId || '').localeCompare(String(b.clubId || ''))
        || (Number(a.playerNumber) || 0) - (Number(b.playerNumber) || 0);
    });

    var select = el['est-bdo-selection'];
    var selectedId = S.ballonDorSelection || (select && select.value) || '';
    var termsAccepted = tosAccepted();
    if (select) {
      var options = '<option value="">Selecciona una fila o un candidato</option>';
      candidates.forEach(function (candidate) {
        options += '<option value="' + esc(candidate.id) + '">' + esc(candidate.playerName) + ' · ' + esc(candidate.clubName) + '</option>';
      });
      select.innerHTML = options;
      if (candidates.some(function (candidate) { return candidate.id === selectedId; })) select.value = selectedId;
      else { select.value = ''; S.ballonDorSelection = ''; }
    }

    var ticket = currentBallonDorTicket();
    var canChoose = market.status === 'active' && !ticket && termsAccepted && candidates.length === 16
      && !S.ballonDorReview && !S.ballonDorSubmitting;
    var body = el['est-bdo-candidates'];
    body.innerHTML = '';
    if (!candidates.length) {
      var emptyRow = document.createElement('tr');
      emptyRow.innerHTML = '<td colspan="11">El servidor aún no ha publicado candidatos para este ciclo.</td>';
      body.appendChild(emptyRow);
    }
    if (candidates.length !== 16) {
      setBallonDorFeedback('El ciclo está incompleto: deben publicarse exactamente 16 candidatos. Las predicciones quedan deshabilitadas hasta que el servidor lo corrija.', 'error');
    }
    candidates.forEach(function (candidate, index) {
      var stats = candidate.stats || {};
      var odds = ballonDorQuote(candidate);
      var implied = odds
        ? (Number.isFinite(Number(candidate.impliedProbability)) && candidate.impliedProbability != null
          ? (Number(candidate.impliedProbability) * 100).toFixed(2) + '%'
          : ((1 / odds) * 100).toFixed(2) + '%')
        : '—';
      var buttonLabel = candidate.id === selectedId ? 'Elegido' : 'Elegir';
      var action = canChoose && odds
        ? '<button class="est-bdo-select" type="button" data-bdo-select="' + esc(candidate.id) + '" aria-label="Elegir a ' + esc(candidate.playerName) + ' de ' + esc(candidate.clubName) + '"' + (candidate.id === selectedId ? ' aria-pressed="true"' : '') + '>' + buttonLabel + '</button>'
        : '<span aria-label="' + (ticket ? 'Ya hay un boleto este ciclo' : 'Predicciones cerradas') + '">—</span>';
      var rank = officialRank.get(candidate.id) || index + 1;
      var row = document.createElement('tr');
      row.innerHTML = '<td>' + rank + '</td>' +
        '<td><span class="est-bdo-candidate"><img class="est-bdo-candidate-avatar" src="' + esc(ballonDorAvatarUrl(candidate)) + '" alt="" aria-hidden="true" loading="lazy" decoding="async" width="40" height="40"><span class="est-bdo-candidate-copy"><b>' + esc(candidate.playerName) + ' · #' + fmt(candidate.playerNumber) + '</b><small>' + clubCrestMarkup(candidate.clubId, 'est-bdo-club-crest') + esc(candidate.clubName) + '</small></span></span></td>' +
        '<td class="est-bdo-points">' + fmt(candidate.points && candidate.points.total) + '</td>' +
        '<td>' + fmt(stats.goals) + '</td><td>' + fmt(stats.assists) + '</td><td>' + fmt(stats.appearances) + '</td>' +
        '<td>' + fmt(stats.yellowCards) + '</td><td>' + fmt(stats.redCards) + '</td>' +
        '<td class="est-bdo-odds">' + (odds ? odds.toFixed(2) : '—') + '</td><td>' + implied + '</td><td>' + action + '</td>';
      body.appendChild(row);
      bindBallonDorAvatarFallback(row.querySelector('.est-bdo-candidate-avatar'));
      var button = row.querySelector('[data-bdo-select]');
      if (button) button.addEventListener('click', function () { chooseBallonDorCandidate(candidate.id); });
    });

    var betArea = el['est-bdo-bet-area'];
    if (betArea) betArea.hidden = !(market.status === 'active' || ticket);
    renderBallonDorSlip(market, ticket);
    renderBallonDorReceipt(market, ticket);
    if (el['est-bdo-retry']) el['est-bdo-retry'].hidden = !(S.ballonDorError || marketIncomplete);
  }

  function formatBallonDorCeremonyBreakdown(candidate) {
    var points = candidate && candidate.points || {};
    var stats = candidate && candidate.stats || {};
    return 'Desglose de puntos: goles ' + fmt(points.goals) + ' · asistencias ' + fmt(points.assists)
      + ' · apariciones ' + fmt(points.appearances) + ' · disciplina ' + fmt((Number(points.yellowCards) || 0) + (Number(points.redCards) || 0))
      + ' · bonus de club ' + fmt(points.teamBonus) + ' · total ' + fmt(points.total)
      + '. Estadísticas: ' + fmt(stats.goals) + ' goles, ' + fmt(stats.assists) + ' asistencias, '
      + fmt(stats.appearances) + ' apariciones, ' + fmt(stats.minutes) + ' minutos, '
      + fmt(stats.yellowCards) + ' amarillas y ' + fmt(stats.redCards) + ' rojas.';
  }

  function ballonDorCeremonyPayoutText(market) {
    var ceremony = market && market.ceremony;
    if (!ceremony || ceremony.verified !== true) return 'Los pagos no se muestran hasta verificar el resultado oficial.';
    if (!ceremony.settlementComplete) {
      return 'Liquidación de predicciones en curso: ' + fmt(ceremony.settledPredictionCount) + ' de '
        + fmt(ceremony.predictionCount) + ' boletos cerrados; ' + fmt(ceremony.pendingPayoutCount)
        + ' acreditación(es) pendiente(s). La ceremonia no ejecuta pagos.';
    }
    if (!Number(ceremony.predictionCount)) return 'No hubo predicciones en esta edición; no se generaron pagos. Todas las fichas son virtuales.';
    return 'Predicciones liquidadas: ' + fmt(ceremony.predictionCount) + ' · acertadas: '
      + fmt(ceremony.winningPredictionCount) + ' · acreditado: ' + fmt(ceremony.paidVirtualChips)
      + ' fichas virtuales. Repetir la ceremonia no vuelve a pagar.';
  }

  function renderBallonDorCeremonyPodium() {
    var podium = el['est-bdo-ceremony-podium'];
    if (!podium) return;
    podium.textContent = '';
    [1, 2, 3].forEach(function (rank) {
      var card = document.createElement('li');
      card.className = 'est-bdo-ceremony-card';
      card.dataset.place = String(rank);
      card.setAttribute('aria-label', ['Primer', 'Segundo', 'Tercer'][rank - 1] + ' lugar, por revelar');
      var place = document.createElement('span');
      place.className = 'est-bdo-ceremony-place';
      place.textContent = ['1 · CAMPEÓN', '2 · PLATA', '3 · BRONCE'][rank - 1];
      var avatar = document.createElement('img');
      avatar.className = 'est-bdo-ceremony-avatar';
      avatar.alt = '';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.setAttribute('decoding', 'async');
      avatar.setAttribute('width', '72');
      avatar.setAttribute('height', '72');
      avatar.hidden = true;
      var silhouette = document.createElement('span');
      silhouette.className = 'est-bdo-ceremony-avatar-placeholder';
      silhouette.textContent = '?';
      silhouette.setAttribute('aria-hidden', 'true');
      var player = document.createElement('b');
      player.className = 'est-bdo-ceremony-player';
      player.textContent = 'Por revelar';
      var club = document.createElement('span');
      club.className = 'est-bdo-ceremony-club';
      club.textContent = 'Club por revelar';
      var score = document.createElement('span');
      score.className = 'est-bdo-ceremony-score';
      score.textContent = '— puntos';
      card.appendChild(place);
      card.appendChild(avatar);
      card.appendChild(silhouette);
      card.appendChild(player);
      card.appendChild(club);
      card.appendChild(score);
      podium.appendChild(card);
    });
  }

  function renderBallonDorCeremonyNominees() {
    var list = el['est-bdo-ceremony-nominees'];
    var market = S.ballonDorMarket;
    if (!list) return;
    list.textContent = '';
    var candidates = market && Array.isArray(market.candidates) ? market.candidates.slice() : [];
    candidates.sort(function (a, b) {
      var nameOrder = String(a && a.playerName || '').localeCompare(String(b && b.playerName || ''), 'es-MX');
      return nameOrder || String(a && a.clubName || '').localeCompare(String(b && b.clubName || ''), 'es-MX');
    });
    candidates.forEach(function (candidate) {
      var card = document.createElement('li');
      card.className = 'est-bdo-ceremony-nominee';
      card.setAttribute('aria-label', (candidate.playerName || 'Delantero') + ', ' + (candidate.clubName || 'club por confirmar'));
      var avatar = document.createElement('img');
      avatar.src = ballonDorAvatarUrl(candidate);
      bindBallonDorAvatarFallback(avatar);
      avatar.alt = '';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.setAttribute('decoding', 'async');
      avatar.setAttribute('width', '42');
      avatar.setAttribute('height', '42');
      var copy = document.createElement('span');
      copy.className = 'est-bdo-ceremony-nominee-copy';
      var name = document.createElement('b');
      name.textContent = candidate.playerName || 'Delantero';
      var club = document.createElement('span');
      setClubLabel(club, candidate.clubId, candidate.clubName || 'Club por confirmar');
      copy.appendChild(name);
      copy.appendChild(club);
      card.appendChild(avatar);
      card.appendChild(copy);
      list.appendChild(card);
    });
    list.setAttribute('aria-label', 'Los ' + candidates.length + ' candidatos nominados, en orden alfabético y sin clasificación');
  }

  function revealBallonDorCeremonyPlace(rank, reveal, winner) {
    var podium = el['est-bdo-ceremony-podium'];
    var row = S.ballonDorCeremonyRows[rank - 1];
    if (!podium || !row) return;
    var card = podium.querySelector('[data-place="' + rank + '"]');
    if (!card) return;
    var avatar = card.querySelector('.est-bdo-ceremony-avatar');
    var silhouette = card.querySelector('.est-bdo-ceremony-avatar-placeholder');
    var player = card.querySelector('.est-bdo-ceremony-player');
    var club = card.querySelector('.est-bdo-ceremony-club');
    var score = card.querySelector('.est-bdo-ceremony-score');
    card.classList.toggle('is-revealed', Boolean(reveal));
    card.classList.toggle('is-winner', Boolean(reveal && winner));
    if (reveal) {
      player.textContent = row.candidate.playerName || 'Delantero';
      setClubLabel(club, row.candidate.clubId, row.candidate.clubName || 'Club MonteCristo');
      score.textContent = fmt(row.score) + ' puntos · ' + fmt(row.candidate.stats && row.candidate.stats.goals) + ' goles';
      card.setAttribute('aria-label', ['Primer', 'Segundo', 'Tercer'][rank - 1] + ' lugar: '
        + row.candidate.playerName + ', ' + row.candidate.clubName + ', ' + fmt(row.score) + ' puntos');
      if (avatar) {
        bindBallonDorAvatarFallback(avatar);
        avatar.src = ballonDorAvatarUrl(row.candidate);
        avatar.hidden = false;
      }
      if (silhouette) silhouette.hidden = true;
    } else {
      player.textContent = 'Por revelar';
      club.textContent = 'Club por revelar';
      score.textContent = '— puntos';
      card.setAttribute('aria-label', ['Primer', 'Segundo', 'Tercer'][rank - 1] + ' lugar, por revelar');
      if (avatar) {
        avatar.hidden = true;
        avatar.removeAttribute('src');
      }
      if (silhouette) silhouette.hidden = false;
    }
  }

  function renderBallonDorCeremonyStep(step, revealName) {
    var stage = el['est-bdo-ceremony-stage'];
    if (!stage || !step || !S.ballonDorCeremonyRows.length || step.type === 'hold') return;
    var rows = S.ballonDorCeremonyRows;
    var winner = rows[0].candidate;
    var scene = 'verification', kicker = 'RESULTADO OFICIAL · VERIFICADO';
    var title = 'La temporada ya tiene podio.';
    var description = 'La clasificación persistida y las estadísticas oficiales están cerradas. El replay es de solo lectura.';
    var caption = 'El resultado oficial está verificado.';

    if (step.type === 'name') {
      var row = rows[step.rank - 1];
      if (!row) return;
      if (revealName) S.ballonDorCeremonyRevealedRanks[step.rank] = true;
      if (step.rank === 3) {
        scene = 'third-place';
        kicker = 'EL PODIO · TERCER LUGAR';
        title = revealName ? row.candidate.playerName + ' · ' + row.candidate.clubName : 'La constancia también deja huella.';
        description = revealName ? 'Tercer lugar · ' + fmt(row.score) + ' puntos oficiales.' : 'El tercer lugar se revela al escuchar el nombre.';
        caption = revealName
          ? 'En tercer lugar: ' + row.candidate.playerName + ', de ' + row.candidate.clubName + '.'
          : 'En tercer lugar.';
      } else if (step.rank === 2) {
        scene = 'second-place';
        kicker = 'EL PODIO · SEGUNDO LUGAR';
        title = revealName ? row.candidate.playerName + ' · ' + row.candidate.clubName : 'Una temporada brillante, hasta la última jornada.';
        description = revealName ? 'Segundo lugar · ' + fmt(row.score) + ' puntos oficiales.' : 'El segundo lugar se revela al escuchar el nombre.';
        caption = revealName
          ? 'En segundo lugar: ' + row.candidate.playerName + ', de ' + row.candidate.clubName + '.'
          : 'En segundo lugar.';
      } else {
        scene = 'winner-reveal';
        kicker = 'Y EL BALÓN DE ORO MONTECRISTO ES PARA…';
        title = revealName ? row.candidate.playerName + ' · ' + row.candidate.clubName : 'El Balón de Oro MonteCristo es para…';
        description = revealName
          ? fmt(row.score) + ' puntos oficiales. La temporada queda registrada para siempre.'
          : 'La identidad del campeón se revela al escuchar su nombre.';
        caption = revealName
          ? '¡' + row.candidate.playerName + ', del ' + row.candidate.clubName + ', gana el Balón de Oro MonteCristo!'
          : 'Y el Balón de Oro MonteCristo es para…';
      }
    } else if (step.key === 'verification') {
      scene = 'nominees';
      kicker = 'PREVIA · NOMINADOS OFICIALES';
      title = 'Dieciséis aspirantes. Un solo Balón de Oro.';
      description = 'La clasificación oficial está verificada. Los nominados aparecen en orden alfabético; ningún puesto se revela antes de su anuncio.';
      caption = 'Dieciséis nominados. El podio y la identidad del ganador siguen ocultos.';
    } else if (step.key === 'third-place') {
      scene = 'third-place';
      kicker = 'EL PODIO · TERCER LUGAR';
      title = 'La constancia también deja huella.';
      description = 'Una gran campaña merece su lugar en el podio.';
      caption = 'En tercer lugar.';
    } else if (step.key === 'second-place') {
      scene = 'second-place';
      kicker = 'EL PODIO · SEGUNDO LUGAR';
      title = 'Una temporada brillante, hasta la última jornada.';
      description = 'El segundo puesto se confirma con las estadísticas oficiales.';
      caption = 'En segundo lugar.';
    } else if (step.key === 'finalists') {
      scene = 'finalists';
      kicker = 'TRES FINALISTAS · UNA CORONA';
      title = 'La clasificación ya está escrita.';
      description = 'El podio oficial no cambia al volver a reproducir la ceremonia.';
      caption = 'Tercer y segundo lugar confirmados. Solo queda una persona.';
    } else if (step.key === 'winner-intro') {
      scene = 'winner-reveal';
      kicker = 'EL MOMENTO FINAL';
      title = 'Y el Balón de Oro MonteCristo es para…';
      description = 'La identidad del ganador se revelará con su nombre.';
      caption = 'Y el Balón de Oro MonteCristo es para…';
    } else if (step.key === 'winner-congratulations') {
      scene = 'final';
      kicker = 'CAMPEÓN · RESULTADO OFICIAL';
      title = winner.playerName + ' gana el Balón de Oro.';
      description = winner.clubName + ' · ' + fmt(rows[0].score) + ' puntos · ' + ballonDorMonthLabel(S.ballonDorCeremonyMonth) + '.';
      caption = 'Podio verificado. Las estadísticas y la liquidación permanecen sin cambios.';
    }

    S.ballonDorCeremonyScene = scene;
    stage.dataset.scene = scene;
    stage.dataset.motion = reduced.matches ? 'reduced' : 'full';
    var nominees = el['est-bdo-ceremony-nominees'];
    var podium = el['est-bdo-ceremony-podium'];
    if (nominees) nominees.hidden = scene !== 'nominees';
    if (podium) podium.hidden = scene === 'nominees';
    if (el['est-bdo-ceremony-breakdown']) el['est-bdo-ceremony-breakdown'].hidden = scene === 'nominees';
    if (el['est-bdo-ceremony-payout']) el['est-bdo-ceremony-payout'].hidden = scene === 'nominees';
    el['est-bdo-ceremony-kicker'].textContent = kicker;
    el['est-bdo-ceremony-title'].textContent = title;
    el['est-bdo-ceremony-description'].textContent = description;
    var revealedCandidate = step.type === 'name' && revealName && rows[step.rank - 1] ? rows[step.rank - 1].candidate : null;
    if (revealedCandidate) {
      el['est-bdo-ceremony-title'].textContent = revealedCandidate.playerName + ' · ';
      el['est-bdo-ceremony-title'].insertAdjacentHTML('beforeend', clubCrestMarkup(revealedCandidate.clubId, 'est-inline-crest'));
      el['est-bdo-ceremony-title'].appendChild(document.createTextNode(revealedCandidate.clubName));
    }
    if (step.key === 'winner-congratulations') {
      el['est-bdo-ceremony-description'].innerHTML = clubCrestMarkup(winner.clubId, 'est-inline-crest') + esc(description);
    }
    el['est-bdo-ceremony-caption'].textContent = caption;
    [1, 2, 3].forEach(function (rank) {
      var revealed = Boolean(S.ballonDorCeremonyRevealedRanks[rank]);
      revealBallonDorCeremonyPlace(rank, revealed, rank === 1);
    });
    el['est-bdo-ceremony-breakdown'].textContent = S.ballonDorCeremonyRevealedRanks[1]
      ? formatBallonDorCeremonyBreakdown(winner)
      : 'El desglose oficial aparecerá al revelarse el ganador.';
    el['est-bdo-ceremony-payout'].textContent = ballonDorCeremonyPayoutText(S.ballonDorMarket);
    updateBallonDorCeremonyTranscript();
  }

  function updateBallonDorCeremonyTranscript() {
    var copy = el['est-bdo-ceremony-transcript-copy'];
    if (!copy || !S.ballonDorCeremonyRows.length) return;
    var rows = S.ballonDorCeremonyRows;
    var revealed = S.ballonDorCeremonyRevealedRanks || Object.create(null);
    var text = 'Ceremonia final de ' + ballonDorMonthLabel(S.ballonDorCeremonyMonth)
      + '. La clasificación está verificada. La previa presenta a los dieciséis nominados sin orden de puntuación.';
    if (revealed[3]) {
      text += ' Tercer lugar: ' + rows[2].candidate.playerName + ', de ' + rows[2].candidate.clubName
        + ', con ' + fmt(rows[2].score) + ' puntos.';
    } else {
      text += ' El tercer lugar se revelará primero, al anunciar el nombre.';
    }
    if (revealed[2]) {
      text += ' Segundo lugar: ' + rows[1].candidate.playerName + ', de ' + rows[1].candidate.clubName
        + ', con ' + fmt(rows[1].score) + ' puntos.';
    } else {
      text += ' El segundo lugar permanece oculto hasta su anuncio.';
    }
    if (revealed[1]) {
      text += ' Balón de Oro MonteCristo: ' + rows[0].candidate.playerName + ', de ' + rows[0].candidate.clubName
        + ', con ' + fmt(rows[0].score) + ' puntos. ' + formatBallonDorCeremonyBreakdown(rows[0].candidate)
        + ' ' + ballonDorCeremonyPayoutText(S.ballonDorMarket);
    } else {
      text += ' El ganador se anunciará al final de la ceremonia.';
    }
    text += ' Puedes repetir esta ceremonia desde el archivo; el resultado oficial no cambia y los pagos no se vuelven a ejecutar.';
    copy.textContent = text;
  }

  function formatBallonDorCeremonyTime(seconds) {
    var safe = Math.max(0, Math.floor(Number(seconds) || 0));
    return Math.floor(safe / 60) + ':' + String(safe % 60).padStart(2, '0');
  }

  function clearBallonDorCeremonyTimer() {
    if (S.ballonDorCeremonyTimer != null) {
      window.clearInterval(S.ballonDorCeremonyTimer);
      S.ballonDorCeremonyTimer = null;
    }
  }

  function clearBallonDorCeremonyDelay(reset) {
    if (S.ballonDorCeremonyDelayTimer != null) {
      window.clearTimeout(S.ballonDorCeremonyDelayTimer);
      S.ballonDorCeremonyDelayTimer = null;
    }
    if (reset) {
      S.ballonDorCeremonyDelayKind = null;
      S.ballonDorCeremonyDelayDueAt = 0;
      S.ballonDorCeremonyDelayDuration = 0;
      S.ballonDorCeremonyDelayRemaining = 0;
    }
  }

  function updateBallonDorCeremonyControls() {
    var paused = S.ballonDorCeremonyPaused || S.ballonDorCeremonyComplete;
    var play = el['est-bdo-ceremony-play'];
    if (play) {
      play.innerHTML = paused ? '▶ <span>Reanudar</span>' : 'Ⅱ <span>Pausar</span>';
      play.setAttribute('aria-label', paused ? 'Reanudar ceremonia final' : 'Pausar ceremonia final');
    }
    var music = el['est-bdo-ceremony-music'];
    if (music) {
      music.innerHTML = S.ballonDorCeremonyMusicMuted ? '♫ <span>Activar música</span>' : '♫ <span>Silenciar música</span>';
      music.setAttribute('aria-label', S.ballonDorCeremonyMusicMuted ? 'Activar música' : 'Silenciar música');
      music.setAttribute('aria-pressed', String(S.ballonDorCeremonyMusicMuted));
    }
    var narration = el['est-bdo-ceremony-narration'];
    if (narration) {
      narration.innerHTML = S.ballonDorCeremonyNarrationMuted ? '◖ <span>Activar narración</span>' : '◖ <span>Silenciar narración</span>';
      narration.setAttribute('aria-label', S.ballonDorCeremonyNarrationMuted ? 'Activar narración' : 'Silenciar narración');
      narration.setAttribute('aria-pressed', String(S.ballonDorCeremonyNarrationMuted));
    }
  }

  function ceremonyStepProgressFraction() {
    if (S.ballonDorCeremonyDelayKind && S.ballonDorCeremonyDelayDuration > 0) {
      var delayLeft = Math.max(0, S.ballonDorCeremonyDelayDueAt - Date.now());
      return clamp(1 - delayLeft / S.ballonDorCeremonyDelayDuration, 0, 1);
    }
    var audio = el['est-bdo-ceremony-narration-audio'];
    var duration = Number(audio && audio.duration);
    var current = Number(audio && audio.currentTime);
    return Number.isFinite(duration) && duration > 0 && Number.isFinite(current)
      ? clamp(current / duration, 0, 1) : 0;
  }

  function startBallonDorCeremonyClock(session) {
    clearBallonDorCeremonyTimer();
    S.ballonDorCeremonyStartedAt = Date.now() - S.ballonDorCeremonyElapsed * 1000;
    S.ballonDorCeremonyTimer = window.setInterval(function () {
      if (session !== S.ballonDorCeremonySession || S.ballonDorCeremonyPaused) return;
      S.ballonDorCeremonyElapsed = Math.max(0, (Date.now() - S.ballonDorCeremonyStartedAt) / 1000);
      var total = Math.max(1, S.ballonDorCeremonySequence.length);
      var progress = Math.round((S.ballonDorCeremonyStepIndex + ceremonyStepProgressFraction()) / total * 100);
      progress = clamp(progress, 0, 99);
      el['est-bdo-ceremony-progress'].setAttribute('aria-valuenow', String(progress));
      el['est-bdo-ceremony-progress-bar'].style.width = progress + '%';
      el['est-bdo-ceremony-time'].textContent = formatBallonDorCeremonyTime(S.ballonDorCeremonyElapsed)
        + ' · ' + Math.min(S.ballonDorCeremonyStepIndex + 1, total) + '/' + total;
    }, 250);
  }

  function markBallonDorCeremonyNarrationStarted(session) {
    if (session !== S.ballonDorCeremonySession || S.ballonDorCeremonyNarrationReported) return;
    S.ballonDorCeremonyNarrationReported = true;
    reportBallonDorAudio('ceremony_narration', 'started', S.ballonDorCeremonyMonth);
  }

  function scheduleBallonDorCeremonyDelay(session, durationMs, kind) {
    clearBallonDorCeremonyDelay(true);
    S.ballonDorCeremonyDelayKind = kind;
    S.ballonDorCeremonyDelayDuration = Math.max(0, Number(durationMs) || 0);
    S.ballonDorCeremonyDelayRemaining = S.ballonDorCeremonyDelayDuration;
    S.ballonDorCeremonyDelayDueAt = Date.now() + S.ballonDorCeremonyDelayDuration;
    S.ballonDorCeremonyDelayTimer = window.setTimeout(function () {
      if (session !== S.ballonDorCeremonySession || S.ballonDorCeremonyPaused) return;
      clearBallonDorCeremonyDelay(true);
      S.ballonDorCeremonyStepIndex++;
      playBallonDorCeremonyStep(session);
    }, S.ballonDorCeremonyDelayDuration);
  }

  function playBallonDorCeremonyMusic(session) {
    var audio = el['est-bdo-ceremony-music-audio'];
    if (!audio || session !== S.ballonDorCeremonySession) return;
    try {
      audio.muted = S.ballonDorCeremonyMusicMuted;
      audio.volume = 0.12;
      audio.loop = true;
      var played = audio.play();
      if (played && typeof played.then === 'function') {
        played.then(function () {
          if (session !== S.ballonDorCeremonySession || S.ballonDorCeremonyMusicReported) return;
          S.ballonDorCeremonyMusicReported = true;
          reportBallonDorAudio('ceremony_music', 'started', S.ballonDorCeremonyMonth);
        }, function () { ceremonyAudioFailed(session, 'ceremony_music', 'blocked'); });
      } else if (!S.ballonDorCeremonyMusicReported) {
        S.ballonDorCeremonyMusicReported = true;
        reportBallonDorAudio('ceremony_music', 'started', S.ballonDorCeremonyMonth);
      }
    } catch (_) { ceremonyAudioFailed(session, 'ceremony_music', 'error'); }
  }

  function ballonDorCeremonySequence() {
    return [
      { type: 'cue', key: 'verification', fallbackMs: 2400 },
      { type: 'hold', durationMs: 12000 },
      { type: 'cue', key: 'third-place', fallbackMs: 1500 },
      { type: 'name', rank: 3, fallbackMs: 1700 },
      { type: 'hold', durationMs: 2200 },
      { type: 'cue', key: 'second-place', fallbackMs: 1500 },
      { type: 'name', rank: 2, fallbackMs: 1700 },
      { type: 'hold', durationMs: 2200 },
      { type: 'cue', key: 'finalists', fallbackMs: 1800 },
      { type: 'cue', key: 'winner-intro', fallbackMs: 2700 },
      { type: 'hold', durationMs: 2500 },
      { type: 'name', rank: 1, fallbackMs: 1800 },
      { type: 'cue', key: 'winner-congratulations', fallbackMs: 2200 },
      { type: 'hold', durationMs: 3500 }
    ];
  }

  function advanceBallonDorCeremonyStep(session) {
    if (session !== S.ballonDorCeremonySession || S.ballonDorCeremonyPaused) return;
    clearBallonDorCeremonyDelay(true);
    S.ballonDorCeremonyStepIndex++;
    playBallonDorCeremonyStep(session);
  }

  function playBallonDorCeremonyStep(session) {
    if (session !== S.ballonDorCeremonySession || S.ballonDorCeremonyPaused) return;
    if (S.ballonDorCeremonyStepIndex >= S.ballonDorCeremonySequence.length) {
      finishBallonDorCeremony();
      return;
    }
    var stepIndex = S.ballonDorCeremonyStepIndex;
    var step = S.ballonDorCeremonySequence[stepIndex];
    var audio = el['est-bdo-ceremony-narration-audio'];
    if (step.type === 'hold') {
      scheduleBallonDorCeremonyDelay(session, step.durationMs, 'hold');
      return;
    }
    renderBallonDorCeremonyStep(step, false);
    if (S.ballonDorCeremonyFallbackMode) {
      if (step.type === 'name') renderBallonDorCeremonyStep(step, true);
      scheduleBallonDorCeremonyDelay(session, step.fallbackMs, 'fallback');
      return;
    }
    var source = step.type === 'cue'
      ? BALLON_DOR_CEREMONY_CUE_BASE + encodeURIComponent(step.key) + '.mp3'
      : ballonDorNameAudioUrl(S.ballonDorCeremonyRows[step.rank - 1].candidate);
    if (!source || !audio) {
      ceremonyAudioFailed(session, 'ceremony_narration', 'missing_clip');
      return;
    }
    audio.onended = function () {
      if (session !== S.ballonDorCeremonySession || stepIndex !== S.ballonDorCeremonyStepIndex || S.ballonDorCeremonyPaused) return;
      audio.onended = null;
      audio.onerror = null;
      audio.onplay = null;
      advanceBallonDorCeremonyStep(session);
    };
    audio.onerror = function () {
      if (stepIndex !== S.ballonDorCeremonyStepIndex) return;
      ceremonyAudioFailed(session, 'ceremony_narration', 'error');
    };
    audio.onplay = function () {
      if (session !== S.ballonDorCeremonySession || stepIndex !== S.ballonDorCeremonyStepIndex || S.ballonDorCeremonyPaused) return;
      markBallonDorCeremonyNarrationStarted(session);
      if (step.type === 'name') renderBallonDorCeremonyStep(step, true);
    };
    try {
      audio.muted = S.ballonDorCeremonyNarrationMuted;
      audio.volume = 1;
      audio.src = source;
      audio.load();
      var played = audio.play();
      if (played && typeof played.then === 'function') {
        played.then(function () {
          if (session !== S.ballonDorCeremonySession || stepIndex !== S.ballonDorCeremonyStepIndex || S.ballonDorCeremonyPaused) return;
          markBallonDorCeremonyNarrationStarted(session);
          if (step.type === 'name') renderBallonDorCeremonyStep(step, true);
        }, function () {
          if (stepIndex === S.ballonDorCeremonyStepIndex) ceremonyAudioFailed(session, 'ceremony_narration', 'blocked');
        });
      } else {
        markBallonDorCeremonyNarrationStarted(session);
        if (step.type === 'name') renderBallonDorCeremonyStep(step, true);
      }
    } catch (_) { ceremonyAudioFailed(session, 'ceremony_narration', 'error'); }
  }

  function ceremonyAudioFailed(session, track, outcome) {
    if (session !== S.ballonDorCeremonySession) return;
    reportBallonDorAudio(track, outcome || 'blocked', S.ballonDorCeremonyMonth);
    S.ballonDorCeremonyAudioBlocked = true;
    var status = el['est-bdo-ceremony-status'];
    if (track === 'ceremony_music') {
      if (status) status.textContent = 'La música no está disponible; la narración y las escenas siguen sincronizadas.';
      return;
    }
    if (S.ballonDorCeremonyFallbackMode) return;
    S.ballonDorCeremonyFallbackMode = true;
    if (status) status.textContent = 'Audio no disponible; la ceremonia continúa con subtítulos, nombres y avatares.';
    var audio = el['est-bdo-ceremony-narration-audio'];
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.onplay = null;
      try { audio.pause(); } catch (_) { /* audio opcional */ }
    }
    var step = S.ballonDorCeremonySequence[S.ballonDorCeremonyStepIndex];
    if (step && step.type === 'name') renderBallonDorCeremonyStep(step, true);
    if (step) scheduleBallonDorCeremonyDelay(session, step.fallbackMs || 1800, 'fallback');
  }

  function finishBallonDorCeremony() {
    clearBallonDorCeremonyTimer();
    clearBallonDorCeremonyDelay(true);
    S.ballonDorCeremonyComplete = true;
    S.ballonDorCeremonyPaused = true;
    S.ballonDorCeremonyStepIndex = S.ballonDorCeremonySequence.length;
    var finalStep = { type: 'cue', key: 'winner-congratulations' };
    renderBallonDorCeremonyStep(finalStep, false);
    var elapsed = Math.max(0, (Date.now() - S.ballonDorCeremonyStartedAt) / 1000);
    S.ballonDorCeremonyElapsed = elapsed;
    el['est-bdo-ceremony-progress'].setAttribute('aria-valuenow', '100');
    el['est-bdo-ceremony-progress-bar'].style.width = '100%';
    el['est-bdo-ceremony-time'].textContent = formatBallonDorCeremonyTime(elapsed)
      + ' · ' + S.ballonDorCeremonySequence.length + '/' + S.ballonDorCeremonySequence.length;
    [el['est-bdo-ceremony-music-audio'], el['est-bdo-ceremony-narration-audio']].forEach(function (audio) {
      if (!audio) return;
      audio.onended = null;
      audio.onerror = null;
      audio.onplay = null;
      try { audio.pause(); audio.currentTime = 0; } catch (_) { /* audio opcional */ }
    });
    updateBallonDorCeremonyControls();
  }

  function openBallonDorCeremony() {
    var market = S.ballonDorMarket;
    var rows = ballonDorOfficialRows(market);
    if (!rows || Date.now() < ceremonyEligibleAt(market)) return;
    var overlay = el['est-bdo-ceremony'];
    if (!overlay) return;
    S.ballonDorCeremonySession++;
    S.ballonDorCeremonyFocus = document.activeElement;
    S.ballonDorCeremonyRows = rows.slice(0, 3);
    S.ballonDorCeremonyMonth = market.seasonMonth;
    S.ballonDorCeremonyElapsed = 0;
    S.ballonDorCeremonyScene = null;
    S.ballonDorCeremonyComplete = false;
    S.ballonDorCeremonyPaused = false;
    S.ballonDorCeremonyAudioBlocked = false;
    S.ballonDorCeremonyFallbackMode = false;
    S.ballonDorCeremonyNarrationReported = false;
    S.ballonDorCeremonyMusicReported = false;
    S.ballonDorCeremonySequence = ballonDorCeremonySequence();
    S.ballonDorCeremonyStepIndex = 0;
    S.ballonDorCeremonyRevealedRanks = Object.create(null);
    clearBallonDorCeremonyDelay(true);
    try { S.ballonDorCeremonyMusicMuted = localStorage.getItem(BALLON_DOR_CEREMONY_AUDIO_KEY + ':music') === 'off'; } catch (_) {}
    try { S.ballonDorCeremonyNarrationMuted = localStorage.getItem(BALLON_DOR_CEREMONY_AUDIO_KEY + ':narration') === 'off'; } catch (_) {}
    renderBallonDorCeremonyPodium();
    renderBallonDorCeremonyNominees();
    overlay.hidden = false;
    overlay.setAttribute('aria-hidden', 'false');
    overlay.dataset.seasonMonth = market.seasonMonth || '';
    document.body.classList.add('est-bdo-ceremony-open');
    el['est-bdo-ceremony-progress'].setAttribute('aria-valuenow', '0');
    el['est-bdo-ceremony-progress-bar'].style.width = '0%';
    el['est-bdo-ceremony-time'].textContent = '0:00 · 1/' + S.ballonDorCeremonySequence.length;
    el['est-bdo-ceremony-status'].textContent = 'Resultado oficial verificado · ceremonia de solo lectura.';
    [el['est-bdo-ceremony-music-audio'], el['est-bdo-ceremony-narration-audio']].forEach(function (audio) {
      if (!audio) return;
      audio.onended = null;
      audio.onerror = null;
      audio.onplay = null;
      try { audio.pause(); audio.currentTime = 0; } catch (_) { /* audio opcional */ }
    });
    updateBallonDorCeremonyControls();
    playBallonDorCeremonyMusic(S.ballonDorCeremonySession);
    startBallonDorCeremonyClock(S.ballonDorCeremonySession);
    playBallonDorCeremonyStep(S.ballonDorCeremonySession);
    el['est-bdo-ceremony-dialog'].focus();
  }

  function closeBallonDorCeremony() {
    var overlay = el['est-bdo-ceremony'];
    if (!overlay || overlay.hidden) return;
    S.ballonDorCeremonySession++;
    clearBallonDorCeremonyTimer();
    clearBallonDorCeremonyDelay(true);
    [el['est-bdo-ceremony-music-audio'], el['est-bdo-ceremony-narration-audio']].forEach(function (audio) {
      if (!audio) return;
      audio.onended = null;
      audio.onerror = null;
      audio.onplay = null;
      try { audio.pause(); audio.currentTime = 0; } catch (_) { /* audio opcional */ }
    });
    overlay.hidden = true;
    overlay.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('est-bdo-ceremony-open');
    var focus = S.ballonDorCeremonyFocus;
    S.ballonDorCeremonyFocus = null;
    if (focus && typeof focus.focus === 'function') focus.focus();
    else if (el['est-bdo-ceremony-start']) el['est-bdo-ceremony-start'].focus();
  }

  function toggleBallonDorCeremonyPlayback() {
    if (S.ballonDorCeremonyComplete) { openBallonDorCeremony(); return; }
    if (!S.ballonDorCeremonyPaused) {
      S.ballonDorCeremonyElapsed = Math.max(0, (Date.now() - S.ballonDorCeremonyStartedAt) / 1000);
      S.ballonDorCeremonyPaused = true;
      clearBallonDorCeremonyTimer();
      if (S.ballonDorCeremonyDelayTimer != null) {
        S.ballonDorCeremonyDelayRemaining = Math.max(0, S.ballonDorCeremonyDelayDueAt - Date.now());
        window.clearTimeout(S.ballonDorCeremonyDelayTimer);
        S.ballonDorCeremonyDelayTimer = null;
        S.ballonDorCeremonyDelayDueAt = 0;
      }
      [el['est-bdo-ceremony-music-audio'], el['est-bdo-ceremony-narration-audio']].forEach(function (audio) {
        try { audio.pause(); } catch (_) { /* audio opcional */ }
      });
      updateBallonDorCeremonyControls();
      return;
    }
    S.ballonDorCeremonyPaused = false;
    var session = S.ballonDorCeremonySession;
    S.ballonDorCeremonyStartedAt = Date.now() - S.ballonDorCeremonyElapsed * 1000;
    if (S.ballonDorCeremonyDelayKind) {
      scheduleBallonDorCeremonyDelay(session, S.ballonDorCeremonyDelayRemaining, S.ballonDorCeremonyDelayKind);
    } else {
      if (!S.ballonDorCeremonyFallbackMode) {
        var narrationAudio = el['est-bdo-ceremony-narration-audio'];
        if (narrationAudio) {
          var resumed = narrationAudio.play();
          if (resumed && typeof resumed.then === 'function') {
            resumed.then(function () {
              markBallonDorCeremonyNarrationStarted(session);
              var step = S.ballonDorCeremonySequence[S.ballonDorCeremonyStepIndex];
              if (step && step.type === 'name') renderBallonDorCeremonyStep(step, true);
            }, function () { ceremonyAudioFailed(session, 'ceremony_narration', 'blocked'); });
          }
        }
      }
      var musicAudio = el['est-bdo-ceremony-music-audio'];
      if (musicAudio && musicAudio.paused) playBallonDorCeremonyMusic(session);
    }
    startBallonDorCeremonyClock(session);
    updateBallonDorCeremonyControls();
  }

  function toggleBallonDorCeremonyMusic() {
    S.ballonDorCeremonyMusicMuted = !S.ballonDorCeremonyMusicMuted;
    var audio = el['est-bdo-ceremony-music-audio'];
    if (audio) audio.muted = S.ballonDorCeremonyMusicMuted;
    try { localStorage.setItem(BALLON_DOR_CEREMONY_AUDIO_KEY + ':music', S.ballonDorCeremonyMusicMuted ? 'off' : 'on'); } catch (_) {}
    if (!S.ballonDorCeremonyMusicMuted && !S.ballonDorCeremonyPaused && audio && audio.paused) {
      playBallonDorCeremonyMusic(S.ballonDorCeremonySession);
    }
    updateBallonDorCeremonyControls();
  }

  function toggleBallonDorCeremonyNarration() {
    S.ballonDorCeremonyNarrationMuted = !S.ballonDorCeremonyNarrationMuted;
    var audio = el['est-bdo-ceremony-narration-audio'];
    if (audio) audio.muted = S.ballonDorCeremonyNarrationMuted;
    try { localStorage.setItem(BALLON_DOR_CEREMONY_AUDIO_KEY + ':narration', S.ballonDorCeremonyNarrationMuted ? 'off' : 'on'); } catch (_) {}
    updateBallonDorCeremonyControls();
  }

  function replayBallonDorCeremony() { openBallonDorCeremony(); }

  function onBallonDorCeremonyKeydown(event) {
    if (!el['est-bdo-ceremony'] || el['est-bdo-ceremony'].hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); closeBallonDorCeremony(); return; }
    if (event.key !== 'Tab') return;
    var focusable = Array.prototype.slice.call(el['est-bdo-ceremony-dialog'].querySelectorAll('button:not([disabled]),summary'));
    if (!focusable.length) return;
    var first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  function hasCompletedBallonDorOpening(seasonMonth) {
    if (!seasonMonth) return false;
    if (S.ballonDorOpeningComplete && S.ballonDorOpeningMonth === seasonMonth) return true;
    var key = BALLON_DOR_OPENING_KEY + seasonMonth;
    try { if (localStorage.getItem(key) === 'completed') return true; } catch (_) {}
    try { if (sessionStorage.getItem(key) === 'completed') return true; } catch (_) {}
    return false;
  }

  function renderBallonDorOpeningButton() {
    var button = el['est-bdo-opening-start'];
    if (!button) return;
    var market = S.ballonDorMarket;
    var available = Boolean(market && Array.isArray(market.candidates) && market.candidates.length === 16);
    var completed = available && hasCompletedBallonDorOpening(market.seasonMonth);
    var open = Boolean(el['est-bdo-opening'] && !el['est-bdo-opening'].hidden);
    button.hidden = !available || completed || open;
    button.disabled = !available || completed || open;
    if (button.hidden) return;
    button.textContent = 'Ver inauguración';
    button.setAttribute('aria-label', 'Ver la inauguración narrada del Balón de Oro');
  }

  function maybeAutoOpenBallonDorOpening() {
    var market = S.ballonDorMarket;
    if (!IS_BDO_DEDICATED_PAGE || !market || !Array.isArray(market.candidates)
        || market.candidates.length !== 16 || S.ballonDorOpeningAutoShown[market.seasonMonth]) return;
    if (hasCompletedBallonDorOpening(market.seasonMonth)) return;
    S.ballonDorOpeningAutoShown[market.seasonMonth] = true;
    openBallonDorOpening({ mandatory: true });
  }

  function renderBallonDorOpeningClubDots() {
    var container = el['est-bdo-opening-clubs'];
    if (!container) return;
    container.textContent = '';
    S.ballonDorOpeningCandidates.forEach(function (candidate) {
      var color = candidate.clubColors && /^#[0-9a-f]{6}$/i.test(candidate.clubColors.primary || '')
        ? candidate.clubColors.primary : '#7d8b88';
      var badge = document.createElement('span');
      badge.className = 'est-bdo-opening-club';
      badge.style.setProperty('--club-color', color);
      badge.innerHTML = clubCrestMarkup(candidate.clubId, 'est-opening-club-crest') + '<span>' + esc(candidate.clubShort || String(candidate.clubName || 'Club').slice(0, 3).toUpperCase()) + '</span>';
      badge.setAttribute('aria-label', candidate.clubName || 'Club candidato');
      badge.title = candidate.clubName || 'Club candidato';
      container.appendChild(badge);
    });
  }

  function ballonDorPlayerSignature(candidate) {
    var stats = candidate.stats || {};
    var attributes = candidate.attributes || {};
    var goals = Number(stats.goals) || 0;
    var assists = Number(stats.assists) || 0;
    var appearances = Number(stats.appearances) || 0;
    var shooting = Number(attributes.shooting) || 0;
    var pace = Number(attributes.pace) || 0;
    if (goals >= 8) return 'El goleador que marca el pulso';
    if (assists >= 5) return 'El socio que enciende el ataque';
    if (appearances >= 20) return 'Presencia constante en la campaña';
    if (shooting >= pace + 8) return 'Instinto de definición en el área';
    if (pace >= shooting + 8) return 'Explosividad para romper líneas';
    if (shooting >= 82 && pace >= 82) return 'Amenaza completa en cada avance';
    return 'Técnica, lectura y ambición';
  }

  function renderBallonDorOpeningCards(candidateIndex) {
    var container = el['est-bdo-opening-cards'];
    if (!container) return;
    container.textContent = '';
    var candidate = S.ballonDorOpeningCandidates[candidateIndex];
    if (!candidate) return;
    var color = candidate.clubColors && /^#[0-9a-f]{6}$/i.test(candidate.clubColors.primary || '')
      ? candidate.clubColors.primary : '#7d8b88';
    var attributes = candidate.attributes || {};
    var stats = candidate.stats || {};
    var resultWithheld = Boolean(S.ballonDorMarket && S.ballonDorMarket.status === 'settled'
      && !S.ballonDorMarket.result);
    var indexLabel = String(candidateIndex + 1).padStart(2, '0');
    var card = document.createElement('article');
    card.className = 'est-bdo-opening-card';
    card.dataset.candidateId = String(candidate.id || '');
    card.dataset.candidateIndex = String(candidateIndex);
    card.style.setProperty('--club-color', color);
    card.style.setProperty('--club-ink', bestText(color));
    card.setAttribute('aria-label', (candidate.playerName || 'Delantero') + ', ' + (candidate.clubName || 'club candidato'));

    var aside = document.createElement('div');
    aside.className = 'est-bdo-opening-card-aside';
    var monogram = document.createElement('span');
    monogram.className = 'est-bdo-opening-card-monogram';
    monogram.innerHTML = clubCrestMarkup(candidate.clubId, 'est-opening-monogram-crest') + '<span>' + esc(candidate.clubShort || String(candidate.clubName || 'MC').slice(0, 3).toUpperCase()) + '</span>';
    monogram.setAttribute('aria-hidden', 'true');
    var number = document.createElement('b');
    number.className = 'est-bdo-opening-card-number';
    number.textContent = '#' + fmt(candidate.playerNumber);
    var roster = document.createElement('span');
    roster.className = 'est-bdo-opening-card-roster';
    roster.textContent = 'JUGADOR ' + indexLabel + ' / 16';
    aside.appendChild(monogram);
    aside.appendChild(number);
    aside.appendChild(roster);

    var content = document.createElement('div');
    content.className = 'est-bdo-opening-card-content';
    var club = document.createElement('span');
    club.className = 'est-bdo-opening-card-club';
    setClubLabel(club, candidate.clubId, candidate.clubName || 'Club MonteCristo');
    var player = document.createElement('h3');
    player.className = 'est-bdo-opening-card-player';
    player.textContent = candidate.playerName || 'Delantero';
    var role = document.createElement('p');
    role.className = 'est-bdo-opening-card-role';
    role.textContent = (candidate.position || 'ST') + ' · Delantero centro';
    var signature = document.createElement('p');
    signature.className = 'est-bdo-opening-card-signature';
    signature.textContent = resultWithheld
      ? 'Las estadísticas oficiales se revelarán en la ceremonia.'
      : ballonDorPlayerSignature(candidate);
    content.appendChild(club);
    content.appendChild(player);
    content.appendChild(role);
    content.appendChild(signature);

    if (!resultWithheld) {
      var facts = document.createElement('dl');
      facts.className = 'est-bdo-opening-card-facts';
      [
        ['Goles', stats.goals], ['Asistencias', stats.assists],
        ['Apariciones', stats.appearances], ['Puntos', candidate.points && candidate.points.total]
      ].forEach(function (fact) {
        var item = document.createElement('div');
        var label = document.createElement('dt');
        label.textContent = fact[0];
        var value = document.createElement('dd');
        value.textContent = fmt(fact[1]);
        item.appendChild(label);
        item.appendChild(value);
        facts.appendChild(item);
      });
      content.appendChild(facts);
      // La ficha es el acumulado de la temporada del premio, no lo que el
      // jugador hizo en este partido: sin la aclaración, el acumulado (2 goles)
      // parece contradecir al resumen del partido (1 gol).
      var factsWindow = document.createElement('p');
      factsWindow.className = 'est-bdo-opening-card-window';
      factsWindow.textContent = 'Acumulado de la temporada, no de este partido.';
      content.appendChild(factsWindow);
    }

    var skillSet = document.createElement('div');
    skillSet.className = 'est-bdo-opening-card-skills';
    [['Tiro', attributes.shooting], ['Ritmo', attributes.pace]].forEach(function (skill) {
      var row = document.createElement('div');
      row.className = 'est-bdo-opening-card-skill';
      var label = document.createElement('span');
      label.textContent = skill[0];
      var meter = document.createElement('span');
      meter.className = 'est-bdo-opening-card-meter';
      meter.setAttribute('role', 'meter');
      meter.setAttribute('aria-label', skill[0]);
      meter.setAttribute('aria-valuemin', '0');
      meter.setAttribute('aria-valuemax', '100');
      meter.setAttribute('aria-valuenow', String(clamp(Number(skill[1]) || 0, 0, 100)));
      var fill = document.createElement('i');
      fill.style.width = clamp(Number(skill[1]) || 0, 0, 100) + '%';
      meter.appendChild(fill);
      var value = document.createElement('b');
      value.textContent = fmt(skill[1]);
      row.appendChild(label);
      row.appendChild(meter);
      row.appendChild(value);
      skillSet.appendChild(row);
    });
    content.appendChild(skillSet);
    card.appendChild(aside);
    card.appendChild(content);
    container.appendChild(card);
    container.setAttribute('aria-label', 'Presentación individual, jugador ' + (candidateIndex + 1) + ' de 16');
  }

  // Reparto del tiempo de la inauguración en actos. Todo se deriva de la
  // duración total, así que alargar o acortar la presentación no obliga a tocar
  // los umbrales de cada escena (el error clásico: 16 candidatos en 32 s).
  function ballonDorOpeningPlan(total) {
    var seconds = Number(total);
    if (!Number.isFinite(seconds) || seconds <= 0) seconds = BALLON_DOR_OPENING_SECONDS;
    var introEnd = Math.max(4, seconds * BALLON_DOR_OPENING_ACTS.intro);
    var lineupEnd = introEnd + Math.max(6, seconds * BALLON_DOR_OPENING_ACTS.lineup);
    var finalLength = Math.max(8, seconds * BALLON_DOR_OPENING_ACTS.final);
    var revealEach = Math.max(BALLON_DOR_OPENING_MIN_REVEAL,
      (seconds - lineupEnd - finalLength) / 16);
    return {
      total: seconds,
      introEnd: introEnd,
      lineupEnd: lineupEnd,
      revealEach: revealEach,
      finalStart: lineupEnd + revealEach * 16
    };
  }

  function renderBallonDorOpeningScene(seconds) {
    var stage = el['est-bdo-opening-stage'];
    if (!stage) return;
    var scene, playerIndex = -1, kicker, title, description, caption;
    var month = ballonDorMonthLabel(S.ballonDorOpeningMonth);
    var plan = ballonDorOpeningPlan(BALLON_DOR_OPENING_SECONDS);
    if (seconds < plan.introEnd) {
      scene = 'opening';
      kicker = 'INICIO DE TEMPORADA · ' + month;
      title = 'Una carrera. Una corona.';
      description = 'La Liga MonteCristo presenta el premio individual más esperado de la temporada.';
      caption = 'La Liga MonteCristo presenta una nueva carrera por el Balón de Oro.';
    } else if (seconds < plan.lineupEnd) {
      scene = 'lineup';
      kicker = '16 CLUBES · 16 DELANTEROS';
      title = 'Un representante por club';
      description = 'La inauguración presenta a cada candidato del ciclo, uno por uno.';
      caption = 'Dieciséis clubes. Dieciséis delanteros. Un solo ganador.';
    } else if (seconds < plan.finalStart) {
      playerIndex = Math.max(0, Math.min(15, Math.floor((seconds - plan.lineupEnd) / plan.revealEach)));
      var candidate = S.ballonDorOpeningCandidates[playerIndex] || {};
      scene = 'reveal-' + (playerIndex + 1);
      kicker = 'PRESENTACIÓN ' + String(playerIndex + 1).padStart(2, '0') + ' DE 16 · ' + (candidate.clubName || 'MONTECRISTO');
      title = candidate.playerName || 'Delantero';
      description = (candidate.clubName || 'Su club') + ' presenta a su delantero centro para el ciclo ' + month + '.';
      caption = 'Conoce a ' + (candidate.playerName || 'este candidato') + ', de ' + (candidate.clubName || 'su club') + '. Sus estadísticas seguirán creciendo en la cancha.';
    } else {
      scene = 'final';
      kicker = 'BALÓN DE ORO MONTECRISTO';
      var status = S.ballonDorMarket && S.ballonDorMarket.status;
      if (status === 'active') {
        title = 'Observa. Elige. Vive la temporada.';
        description = 'Predicciones con fichas virtuales · mercado hasta J20 · anuncio final al cierre del ciclo. La conferencia de prensa del Estadio presenta los traspasos y el valor de cada jugador.';
        caption = 'Revisa las estadísticas de cada candidato, elige tu pronóstico y acompaña la carrera hasta el anuncio final. La conferencia de prensa del mercado, en la pestaña Mercado, muestra los traspasos y la valoración de los jugadores.';
        el['est-bdo-opening-cta'].textContent = 'Ver candidatos y hacer mi predicción ›';
      } else if (status === 'locked') {
        title = 'La temporada sigue en juego.';
        description = 'El mercado está cerrado; la liga continúa hacia el resultado oficial.';
        caption = 'Sigue las estadísticas de los candidatos hasta que se defina el Balón de Oro.';
        el['est-bdo-opening-cta'].textContent = 'Ver candidatos y clasificación ›';
      } else if (status === 'settled' && S.ballonDorMarket && !S.ballonDorMarket.result
          && Number(S.ballonDorMarket.resultAnnouncementAt) > Date.now()) {
        title = 'El podio se prepara.';
        description = 'La liquidación está guardada; la ceremonia revelará el resultado después del último partido, a las 10:00 p. m.';
        caption = 'La clasificación oficial se anunciará a las 10:00 p. m., hora de Ciudad de México. La inauguración se presenta una sola vez por ciclo.';
        el['est-bdo-opening-cta'].textContent = 'Ver horario del anuncio ›';
      } else if (status === 'settled') {
        title = 'El resultado ya es oficial.';
        description = 'Consulta la clasificación final de los 16 candidatos del ciclo.';
        caption = 'El Balón de Oro está decidido. Revisa el resultado oficial y las estadísticas de la temporada.';
        el['est-bdo-opening-cta'].textContent = 'Ver resultado oficial ›';
      } else if (status === 'cancelled') {
        title = 'Ciclo cancelado.';
        description = 'Esta edición no admite predicciones; puedes consultar los candidatos publicados.';
        caption = 'La lista oficial de candidatos permanece disponible, aunque este ciclo no tendrá liquidación.';
        el['est-bdo-opening-cta'].textContent = 'Ver candidatos del ciclo ›';
      } else {
        title = 'Observa. Elige. Vive la temporada.';
        description = 'Conoce a los 16 delanteros y sigue su campaña en la Liga MonteCristo.';
        caption = 'Revisa las estadísticas de cada candidato y acompaña la carrera hasta el anuncio final.';
        el['est-bdo-opening-cta'].textContent = 'Ver candidatos ›';
      }
    }
    if (S.ballonDorOpeningScene === scene) return;
    S.ballonDorOpeningScene = scene;
    stage.dataset.scene = scene;
    stage.dataset.motion = reduced.matches ? 'reduced' : 'full';
    el['est-bdo-opening-kicker'].textContent = kicker;
    el['est-bdo-opening-title'].textContent = title;
    el['est-bdo-opening-description'].textContent = description;
    if (playerIndex >= 0 && S.ballonDorOpeningCandidates[playerIndex]) {
      var openingCandidate = S.ballonDorOpeningCandidates[playerIndex];
      el['est-bdo-opening-kicker'].innerHTML = 'PRESENTACIÓN ' + String(playerIndex + 1).padStart(2, '0') + ' DE 16 · ' + clubCrestMarkup(openingCandidate.clubId, 'est-inline-crest') + esc(openingCandidate.clubName || 'MONTECRISTO');
      el['est-bdo-opening-description'].innerHTML = clubCrestMarkup(openingCandidate.clubId, 'est-inline-crest') + esc(description);
    }
    el['est-bdo-opening-caption'].textContent = caption;
    el['est-bdo-opening-clubs'].hidden = scene !== 'lineup';
    el['est-bdo-opening-cards'].hidden = playerIndex < 0;
    el['est-bdo-opening-cta'].hidden = scene !== 'final';
    if (scene === 'lineup') renderBallonDorOpeningClubDots();
    if (playerIndex >= 0) renderBallonDorOpeningCards(playerIndex);
    updateBallonDorOpeningControls();
  }

  function formatBallonDorOpeningTime(seconds) {
    var safe = Math.max(0, Math.floor(Number(seconds) || 0));
    return Math.floor(safe / 60) + ':' + String(safe % 60).padStart(2, '0');
  }

  function clearBallonDorOpeningTimer() {
    if (S.ballonDorOpeningTimer != null) {
      window.clearInterval(S.ballonDorOpeningTimer);
      S.ballonDorOpeningTimer = null;
    }
  }

  function updateBallonDorOpeningControls() {
    var locked = S.ballonDorOpeningMandatory && !S.ballonDorOpeningComplete;
    var play = el['est-bdo-opening-play'];
    if (play) {
      play.hidden = S.ballonDorOpeningComplete;
      var shouldResume = S.ballonDorOpeningPaused;
      play.textContent = shouldResume ? '▶ Reanudar' : 'Ⅱ Pausar';
      play.setAttribute('aria-label', shouldResume ? 'Reanudar inauguración' : 'Pausar inauguración');
    }
    var enableAudio = el['est-bdo-opening-enable-audio'];
    if (enableAudio) enableAudio.hidden = !S.ballonDorOpeningAudioBlocked || S.ballonDorOpeningComplete;
    var close = el['est-bdo-opening-close'];
    if (close) close.hidden = locked;
    var skip = el['est-bdo-opening-skip'];
    if (skip) skip.hidden = locked || S.ballonDorOpeningComplete;
    var cta = el['est-bdo-opening-cta'];
    if (cta) cta.disabled = locked;
    var mute = el['est-bdo-opening-mute'];
    if (mute) {
      mute.textContent = S.ballonDorOpeningMuted ? '◖ Activar sonido' : '◖ Silenciar';
      mute.setAttribute('aria-label', S.ballonDorOpeningMuted ? 'Activar sonido de la narración' : 'Silenciar narración');
      mute.setAttribute('aria-pressed', String(S.ballonDorOpeningMuted));
    }
  }

  function finishBallonDorOpening() {
    clearBallonDorOpeningTimer();
    S.ballonDorOpeningElapsed = BALLON_DOR_OPENING_SECONDS;
    S.ballonDorOpeningComplete = true;
    S.ballonDorOpeningPaused = true;
    S.ballonDorOpeningMandatory = false;
    stopBallonDorOpeningAudio();
    if (el['est-bdo-opening']) el['est-bdo-opening'].classList.remove('is-mandatory');
    var completionKey = BALLON_DOR_OPENING_KEY + S.ballonDorOpeningMonth;
    try { localStorage.setItem(completionKey, 'completed'); }
    catch (_) {
      try { sessionStorage.setItem(completionKey, 'completed'); }
      catch (_) { /* el estado de la sesión sigue bloqueando repeticiones */ }
    }
    renderBallonDorOpeningButton();
    renderBallonDorOpeningScene(BALLON_DOR_OPENING_SECONDS);
    el['est-bdo-opening-progress'].setAttribute('aria-valuenow', '100');
    el['est-bdo-opening-progress-bar'].style.width = '100%';
    var total = formatBallonDorOpeningTime(BALLON_DOR_OPENING_SECONDS);
    el['est-bdo-opening-time'].textContent = total + ' / ' + total;
    el['est-bdo-opening-status'].textContent = 'Inauguración completada · no se repite durante este ciclo.';
    updateBallonDorOpeningControls();
  }

  function updateBallonDorOpeningFrame(elapsed, duration) {
    if (!el['est-bdo-opening'] || el['est-bdo-opening'].hidden || S.ballonDorOpeningPaused) return;
    var total = Number(duration);
    if (!Number.isFinite(total) || total <= 0) total = BALLON_DOR_OPENING_SECONDS;
    var current = Math.max(0, Math.min(total, Number(elapsed) || 0));
    S.ballonDorOpeningElapsed = current;
    renderBallonDorOpeningScene(current);
    var progress = clamp(current / total, 0, 1);
    var percent = Math.round(progress * 100);
    el['est-bdo-opening-progress'].setAttribute('aria-valuenow', String(percent));
    el['est-bdo-opening-progress-bar'].style.width = percent + '%';
    el['est-bdo-opening-time'].textContent = formatBallonDorOpeningTime(current) + ' / ' + formatBallonDorOpeningTime(total);
    if (progress >= 1) finishBallonDorOpening();
  }

  // El reloj de la inauguración es de pared, no el del audio: la narración dura
  // ~49,5 s y la presentación 1:48. Antes el avance se desprendía de currentTime,
  // lo que ataba la duración total al MP3 y aceleraba las escenas.
  function startBallonDorOpeningClock(session) {
    clearBallonDorOpeningTimer();
    S.ballonDorOpeningStartedAt = Date.now() - S.ballonDorOpeningElapsed * 1000;
    S.ballonDorOpeningTimer = window.setInterval(function () {
      if (session !== S.ballonDorOpeningSession || S.ballonDorOpeningPaused) return;
      var elapsed = Math.max(0, (Date.now() - S.ballonDorOpeningStartedAt) / 1000);
      updateBallonDorOpeningFrame(elapsed, BALLON_DOR_OPENING_SECONDS);
    }, 100);
  }

  function stopBallonDorOpeningAudio() {
    ['est-bdo-opening-audio', 'est-bdo-opening-bed'].forEach(function (id) {
      var audio = el[id];
      if (!audio) return;
      try { audio.pause(); } catch (_) { /* el navegador puede no exponer media */ }
    });
  }

  // Segunda mitad: el tema instrumental del Balón de Oro (el mismo de la
  // ceremonia) entra cuando termina la narración y se repite hasta el cierre.
  function startBallonDorOpeningBed() {
    var bed = el['est-bdo-opening-bed'];
    if (!bed || S.ballonDorOpeningPaused || S.ballonDorOpeningComplete) return;
    if (S.ballonDorOpeningMuted) { S.ballonDorOpeningMode = 'visual'; return; }
    S.ballonDorOpeningMode = 'bed';
    el['est-bdo-opening-status'].textContent = 'Tema instrumental · segunda mitad de la presentación.';
    try {
      bed.volume = BALLON_DOR_OPENING_BED_VOLUME;
      bed.muted = false;
      bed.currentTime = 0;
      var playback = bed.play();
      if (playback && typeof playback.catch === 'function') {
        playback.catch(function () { S.ballonDorOpeningMode = 'visual'; });
      }
    } catch (_) { S.ballonDorOpeningMode = 'visual'; }
  }

  function onBallonDorOpeningNarrationEnded() {
    reportBallonDorAudio('opening_narration', 'completed', S.ballonDorOpeningMonth);
    // La narración termina a mitad de la presentación: sigue el tema, no el cierre.
    if (!S.ballonDorOpeningComplete) startBallonDorOpeningBed();
  }

  function startBallonDorOpeningFallback(session, statusText, audioBlocked) {
    if (session !== S.ballonDorOpeningSession || !el['est-bdo-opening'] || el['est-bdo-opening'].hidden) return;
    if (audioBlocked !== false) reportBallonDorAudio('opening_narration', 'blocked', S.ballonDorOpeningMonth);
    stopBallonDorOpeningAudio();
    S.ballonDorOpeningMode = 'visual';
    S.ballonDorOpeningAudioBlocked = audioBlocked !== false;
    S.ballonDorOpeningDuration = BALLON_DOR_OPENING_SECONDS;
    if (el['est-bdo-opening-status']) el['est-bdo-opening-status'].textContent = statusText || 'Narración no disponible · escenas y guion en pantalla.';
    el['est-bdo-opening-stage'].classList.remove('is-paused');
    startBallonDorOpeningClock(session);
    updateBallonDorOpeningFrame(S.ballonDorOpeningElapsed, BALLON_DOR_OPENING_SECONDS);
    updateBallonDorOpeningControls();
  }

  function playBallonDorOpeningNarration(session, seekTo) {
    var audio = el['est-bdo-opening-audio'];
    S.ballonDorOpeningMode = 'narration';
    S.ballonDorOpeningAudioBlocked = false;
    el['est-bdo-opening-stage'].classList.remove('is-paused');
    el['est-bdo-opening-status'].textContent = 'Narración · bloque 1 de 2 (español de México).';
    updateBallonDorOpeningControls();
    try { audio.currentTime = Math.max(0, Number(seekTo) || 0); } catch (_) { /* metadata aún no cargada */ }
    try {
      var playback = audio.play();
      if (playback && typeof playback.then === 'function') {
        playback.then(function () {
          if (session !== S.ballonDorOpeningSession || el['est-bdo-opening'].hidden) return;
          reportBallonDorAudio('opening_narration', 'started', S.ballonDorOpeningMonth);
        }, function () {
          startBallonDorOpeningFallback(session,
            'Audio no disponible automáticamente · activa la narración si la quieres escuchar. La presentación continúa con texto.', true);
        });
      } else {
        reportBallonDorAudio('opening_narration', 'started', S.ballonDorOpeningMonth);
      }
    } catch (_) {
      startBallonDorOpeningFallback(session,
        'Audio no disponible automáticamente · activa la narración si la quieres escuchar. La presentación continúa con texto.', true);
    }
  }

  function openBallonDorOpening(options) {
    var market = S.ballonDorMarket;
    if (!market || !Array.isArray(market.candidates) || market.candidates.length !== 16) return;
    var overlay = el['est-bdo-opening'];
    var audio = el['est-bdo-opening-audio'];
    if (!overlay || !audio || !overlay.hidden || hasCompletedBallonDorOpening(market.seasonMonth)) return;
    var settings = options || {};
    S.ballonDorOpeningSession++;
    S.ballonDorOpeningFocus = document.activeElement;
    S.ballonDorOpeningCandidates = market.candidates.slice();
    S.ballonDorOpeningMonth = market.seasonMonth;
    S.ballonDorOpeningElapsed = 0;
    S.ballonDorOpeningDuration = BALLON_DOR_OPENING_SECONDS;
    S.ballonDorOpeningScene = null;
    S.ballonDorOpeningComplete = false;
    S.ballonDorOpeningMandatory = Boolean(settings.mandatory);
    S.ballonDorOpeningAudioBlocked = false;
    S.ballonDorOpeningPaused = false;
    S.ballonDorOpeningMode = 'narration';
    S.ballonDorOpeningAutoShown[market.seasonMonth] = true;
    clearBallonDorOpeningTimer();
    overlay.hidden = false;
    overlay.setAttribute('aria-hidden', 'false');
    overlay.dataset.seasonMonth = market.seasonMonth || '';
    overlay.classList.toggle('is-mandatory', S.ballonDorOpeningMandatory);
    document.body.classList.add('est-bdo-opening-open');
    try {
      var key = BALLON_DOR_OPENING_KEY + market.seasonMonth;
      if (localStorage.getItem(key) !== 'completed') localStorage.setItem(key, 'started');
    } catch (_) { /* la presentación funciona aunque no se pueda persistir */ }
    renderBallonDorOpeningButton();
    audio.muted = S.ballonDorOpeningMuted;
    if (el['est-bdo-opening-bed']) el['est-bdo-opening-bed'].muted = S.ballonDorOpeningMuted;
    renderBallonDorOpeningScene(0);
    el['est-bdo-opening-progress'].setAttribute('aria-valuenow', '0');
    el['est-bdo-opening-progress-bar'].style.width = '0%';
    el['est-bdo-opening-time'].textContent = '0:00 / ' + formatBallonDorOpeningTime(BALLON_DOR_OPENING_SECONDS);
    el['est-bdo-opening-transcript-copy'].textContent = BALLON_DOR_OPENING_SCRIPT;
    updateBallonDorOpeningControls();
    startBallonDorOpeningClock(S.ballonDorOpeningSession);
    playBallonDorOpeningNarration(S.ballonDorOpeningSession, 0);
    if (S.ballonDorOpeningMandatory) el['est-bdo-opening-play'].focus();
    else el['est-bdo-opening-close'].focus();
  }

  // Un gesto del usuario puede desbloquear el audio del navegador. Se reanuda en
  // el punto de la presentación en que esté: si la narración ya terminó, entra el
  // tema instrumental en vez de repetir la voz desde el principio.
  function activateBallonDorOpeningAudio() {
    if (!S.ballonDorOpeningAudioBlocked || S.ballonDorOpeningComplete) return;
    var audio = el['est-bdo-opening-audio'];
    S.ballonDorOpeningPaused = false;
    var narrationEnd = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null;
    if (narrationEnd != null && S.ballonDorOpeningElapsed >= narrationEnd) {
      startBallonDorOpeningBed();
      startBallonDorOpeningClock(S.ballonDorOpeningSession);
      return;
    }
    playBallonDorOpeningNarration(S.ballonDorOpeningSession, S.ballonDorOpeningElapsed);
    startBallonDorOpeningClock(S.ballonDorOpeningSession);
  }

  function toggleBallonDorOpeningPlayback() {
    if (S.ballonDorOpeningComplete) return;
    var bed = el['est-bdo-opening-bed'];
    if (!S.ballonDorOpeningPaused) {
      stopBallonDorOpeningAudio();
      S.ballonDorOpeningElapsed = Math.min(BALLON_DOR_OPENING_SECONDS,
        Math.max(0, (Date.now() - S.ballonDorOpeningStartedAt) / 1000));
      clearBallonDorOpeningTimer();
      S.ballonDorOpeningPaused = true;
      el['est-bdo-opening-stage'].classList.add('is-paused');
      el['est-bdo-opening-status'].textContent = 'Inauguración en pausa.';
    } else {
      S.ballonDorOpeningPaused = false;
      startBallonDorOpeningClock(S.ballonDorOpeningSession);
      if (S.ballonDorOpeningMode === 'narration' && !S.ballonDorOpeningAudioBlocked) {
        playBallonDorOpeningNarration(S.ballonDorOpeningSession, S.ballonDorOpeningElapsed);
      } else if (S.ballonDorOpeningMode === 'bed') {
        try { bed.play(); } catch (_) { /* audio opcional */ }
        el['est-bdo-opening-stage'].classList.remove('is-paused');
      } else if (S.ballonDorOpeningAudioBlocked) {
        el['est-bdo-opening-stage'].classList.remove('is-paused');
        el['est-bdo-opening-status'].textContent = 'Audio no disponible · escenas y guion en pantalla. Activa la narración si la quieres escuchar.';
      } else {
        el['est-bdo-opening-stage'].classList.remove('is-paused');
      }
    }
    updateBallonDorOpeningControls();
  }

  function muteBallonDorOpening() {
    S.ballonDorOpeningMuted = !S.ballonDorOpeningMuted;
    if (el['est-bdo-opening-audio']) el['est-bdo-opening-audio'].muted = S.ballonDorOpeningMuted;
    if (el['est-bdo-opening-bed']) el['est-bdo-opening-bed'].muted = S.ballonDorOpeningMuted;
    updateBallonDorOpeningControls();
  }

  function closeBallonDorOpening() {
    var overlay = el['est-bdo-opening'];
    if (!overlay || overlay.hidden || (S.ballonDorOpeningMandatory && !S.ballonDorOpeningComplete)) return;
    S.ballonDorOpeningSession++;
    clearBallonDorOpeningTimer();
    stopBallonDorOpeningAudio();
    try {
      el['est-bdo-opening-audio'].currentTime = 0;
      if (el['est-bdo-opening-bed']) el['est-bdo-opening-bed'].currentTime = 0;
    } catch (_) { /* audio opcional */ }
    overlay.hidden = true;
    overlay.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('est-bdo-opening-open');
    el['est-bdo-opening-stage'].classList.remove('is-paused');
    S.ballonDorOpeningScene = null;
    S.ballonDorOpeningPaused = false;
    S.ballonDorOpeningMandatory = false;
    S.ballonDorOpeningAudioBlocked = false;
    overlay.classList.remove('is-mandatory');
    renderBallonDorOpeningButton();
    var focus = S.ballonDorOpeningFocus;
    S.ballonDorOpeningFocus = null;
    if (focus && focus.isConnected && typeof focus.focus === 'function') focus.focus();
    else if (el['est-bdo-opening-start'] && !el['est-bdo-opening-start'].hidden) el['est-bdo-opening-start'].focus();
  }

  function onBallonDorOpeningKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!(S.ballonDorOpeningMandatory && !S.ballonDorOpeningComplete)) closeBallonDorOpening();
      return;
    }
    if (event.key === 'Tab') {
      var focusable = Array.prototype.slice.call(el['est-bdo-opening'].querySelectorAll('button:not([disabled]):not([hidden]), summary'));
      if (focusable.length) {
        var first = focusable[0], last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }
    event.stopPropagation();
  }

  function chooseBallonDorCandidate(candidateId) {
    if (currentBallonDorTicket()) {
      renderBallonDorMarket();
      return;
    }
    S.ballonDorSelection = candidateId;
    S.ballonDorReview = null;
    S.ballonDorIdempotencyKey = null;
    S.ballonDorReceipt = null;
    setBallonDorMessage('', '');
    renderBallonDorMarket();
    if (el['est-bdo-selection']) el['est-bdo-selection'].value = candidateId;
    if (el['est-bdo-stake']) el['est-bdo-stake'].focus();
  }

  function renderBallonDorSlip(market, ticket) {
    var slip = el['est-bdo-slip'];
    if (!slip) return;
    var active = market.status === 'active' && !ticket;
    slip.hidden = !active;
    if (!active) return;
    var candidate = (market.candidates || []).find(function (item) { return item.id === S.ballonDorSelection; });
    var quote = ballonDorQuote(candidate);
    var selectedClub = $('est-bdo-selected-club');
    if (selectedClub) { if (candidate) setClubLabel(selectedClub, candidate.clubId, candidate.clubName); else selectedClub.textContent = ''; }
    var hasProfile = Boolean(S.profile && S.profile.id);
    var termsAccepted = tosAccepted();
    var bounds = ballonDorStakeBounds();
    el['est-bdo-bounds'].textContent = hasProfile
      ? 'Saldo: ' + fmt(S.chips) + ' · Mínimo: ' + fmt(bounds.min) + ' · Máximo: ' + fmt(bounds.max) + ' fichas (máx. absoluto 25,000).'
      : 'Saldo no disponible. Entra al Estadio para asociar tu perfil; la consulta del mercado sigue disponible por HTTP.';
    el['est-bdo-stake'].min = bounds.min || 1;
    el['est-bdo-stake'].max = bounds.max || 1;
    el['est-bdo-stake'].disabled = !hasProfile || !termsAccepted || !quote || bounds.max <= 0 || Boolean(S.ballonDorReview || S.ballonDorSubmitting);
    el['est-bdo-selection'].disabled = !hasProfile || !termsAccepted || !candidatesAreSelectable(market)
      || Boolean(S.ballonDorReview || S.ballonDorSubmitting);
    el['est-bdo-selection'].value = S.ballonDorSelection || '';
    el['est-bdo-quote'].textContent = candidate && quote
      ? 'Cuota vigente: ' + quote.toFixed(2) + ' · Probabilidad implícita: ' + pct(candidate.impliedProbability || (1 / quote)) +
        ' · Pago potencial al stake actual: ' + fmt(Math.min(500000, Math.floor((Number(el['est-bdo-stake'].value) || 0) * quote))) + ' fichas.'
      : 'Elige un candidato con cuota publicada para preparar tu predicción.';
    var stake = Math.floor(Number(el['est-bdo-stake'].value) || 0);
    var canReview = hasProfile && termsAccepted && Boolean(candidate && quote) && stake >= bounds.min && stake <= bounds.max
      && !S.ballonDorSubmitting && !S.ballonDorReview;
    el['est-bdo-review'].disabled = !canReview;
    if (!hasProfile) setBallonDorMessage('Para apostar necesitas un perfil de Estadio. Conéctate al menos una vez; la tabla pública sigue disponible.', '');
    else if (!termsAccepted) setBallonDorMessage('Acepta los Términos de Uso vigentes para habilitar las predicciones.', '');
    else if (ticket) setBallonDorMessage('Ya tienes un boleto en este ciclo; no puedes cambiarlo ni hacer cash-out.', '');
    if (S.ballonDorReview) {
      el['est-bdo-confirmation'].hidden = false;
      var reviewCandidate = (market.candidates || []).find(function (c) { return c.id === S.ballonDorReview.selection; });
      var reviewName = reviewCandidate ? esc(reviewCandidate.playerName) + ' · ' + clubCrestMarkup(reviewCandidate.clubId, 'est-inline-crest') + esc(reviewCandidate.clubName) : esc(ballonDorCandidateName(market, S.ballonDorReview.selection));
      el['est-bdo-confirmation-copy'].innerHTML = 'Predicción: ' + reviewName
        + '. Stake: ' + fmt(S.ballonDorReview.stake) + ' fichas. Cuota revisada: ' + Number(S.ballonDorReview.odds).toFixed(2)
        + '. Pago potencial estimado: ' + fmt(S.ballonDorReview.potentialPayout) + ' fichas.';
      el['est-bdo-confirm'].disabled = Boolean(S.ballonDorSubmitting);
      el['est-bdo-confirm'].textContent = S.ballonDorSubmitting ? 'Enviando…' : 'Confirmar y descontar';
      el['est-bdo-review'].hidden = true;
    } else {
      el['est-bdo-confirmation'].hidden = true;
      el['est-bdo-confirm'].disabled = false;
      el['est-bdo-confirm'].textContent = 'Confirmar y descontar';
      el['est-bdo-review'].hidden = false;
      el['est-bdo-review'].textContent = S.ballonDorIdempotencyKey ? 'Revisar y reintentar' : 'Revisar predicción';
    }
  }

  function candidatesAreSelectable(market) {
    return market.status === 'active' && Array.isArray(market.candidates) && market.candidates.length === 16
      && !(currentBallonDorTicket());
  }

  function renderBallonDorReceipt(market, ticket) {
    var box = el['est-bdo-receipt'];
    if (!box) return;
    box.hidden = !ticket;
    if (!ticket) return;
    var receiptCandidate = (market.candidates || []).find(function (c) { return c.id === ticket.selection; });
    var name = receiptCandidate ? esc(receiptCandidate.playerName) + ' · ' + clubCrestMarkup(receiptCandidate.clubId, 'est-inline-crest') + esc(receiptCandidate.clubName) : esc(ballonDorCandidateName(market, ticket.selection));
    var pendingRefund = ticket.status === 'void' && ticket.payoutApplied === false;
    var statusLabels = {
      pending: 'Confirmación pendiente de persistencia', open: 'Activa · cuota congelada',
      won: 'Ganada · premio acreditado', lost: 'No acertada',
      void: pendingRefund ? 'Anulada · reembolso en proceso' : 'Anulada · stake reembolsado'
    };
    var payout = Math.max(0, Number(ticket.payout) || 0);
    var status = statusLabels[ticket.status] || 'Estado: ' + String(ticket.status || 'no disponible');
    var payoutLine = ticket.status === 'void'
      ? (pendingRefund ? 'Reembolso pendiente de acreditación.' : 'Reembolso exacto: ' + fmt(payout) + ' fichas.')
      : ticket.status === 'won'
        ? 'Pago acreditado: ' + fmt(payout) + ' fichas (neto ' + fmt(payout - Number(ticket.stake || 0)) + ').'
        : ticket.status === 'lost' ? 'Pago: 0 fichas.'
          : 'Pago potencial: ' + fmt(ticket.potentialPayout) + ' fichas.';
    el['est-bdo-receipt-body'].innerHTML =
      '<div class="est-bdo-receipt-row"><span>Selección</span><b>' + name + '</b></div>' +
      '<div class="est-bdo-receipt-row"><span>Stake</span><b>' + fmt(ticket.stake) + ' fichas</b></div>' +
      '<div class="est-bdo-receipt-row"><span>Cuota congelada</span><b>' + Number(ticket.odds || 1).toFixed(2) + '</b></div>' +
      '<div class="est-bdo-receipt-row"><span>Estado</span><b>' + esc(status) + '</b></div>' +
      '<div class="est-bdo-receipt-row"><span>Liquidación</span><b>' + esc(payoutLine) + '</b></div>' +
      '<div class="est-bdo-receipt-row"><span>Temporada</span><b>' + esc(ticket.seasonMonth || market.seasonMonth) + '</b></div>';
  }

  function bdoErrorText(code) {
    return ({
      no_identity: 'No se encontró tu perfil. Vuelve a entrar al Estadio e inténtalo otra vez.',
      tos_required: 'Acepta los Términos de Uso vigentes antes de confirmar.',
      temporada_no_actual: 'Tu perfil aún no está sincronizado con este mes. Espera un momento y reintenta.',
      evento_no_disponible: 'No hay un ciclo disponible para recibir esta predicción.',
      mercado_cerrado: 'Mercado cerrado: las predicciones terminan al asentarse los ocho partidos de J20.',
      market_suspended: 'El mercado está actualizándose temporalmente. Tus boletos existentes se conservan; inténtalo de nuevo en unos segundos.',
      seleccion_invalida: 'Ese candidato no pertenece al ciclo actual.',
      cuota_no_disponible: 'La cuota de esa selección todavía no está disponible.',
      boleto_ya_colocado: 'Ya colocaste un boleto en este ciclo. No se puede cambiar ni retirar.',
      boleto_anulado: 'El intento anterior fue anulado; actualiza tu historial antes de volver a intentarlo.',
      stake_bajo_minimo: 'El monto está por debajo del mínimo común (10 % de tu saldo, ajustado para saldos bajos).',
      stake_sobre_maximo: 'El monto supera el máximo común (50 % de tu saldo o 25,000 fichas).',
      saldo_insuficiente: 'El saldo cambió y ya no alcanza para ese stake. Revisa el monto.',
      rate_limit: 'Demasiados intentos seguidos. Espera un momento y reintenta.',
      idempotency_key_invalida: 'No pudimos validar la clave del intento. Revisa de nuevo la predicción.',
      persistencia_pendiente: 'La confirmación está pendiente de guardado. Puedes reintentar sin un segundo débito.',
      origin_denied: 'La solicitud no pasó la validación de origen. Recarga el Estadio.',
      network_error: 'No llegó una respuesta del servidor. Reintenta con el mismo boleto; la clave idempotente evita un segundo débito.',
      market_unavailable: 'El mercado no está disponible ahora. Actualiza el Estadio antes de volver a intentar.',
      internal: 'Ocurrió un error del servidor. Tu saldo se conserva; consulta el historial antes de reintentar.'
    })[code] || 'No se pudo confirmar la predicción (' + String(code || 'error') + ').';
  }

  function newBallonDorIdempotencyKey() {
    try { return 'bdo-' + crypto.randomUUID(); }
    catch (_) { return 'bdo-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 14); }
  }

  function reviewBallonDorBet() {
    if (S.ballonDorSubmitting || !S.ballonDorMarket || S.ballonDorMarket.status !== 'active') return;
    if (!Array.isArray(S.ballonDorMarket.candidates) || S.ballonDorMarket.candidates.length !== 16) {
      setBallonDorMessage('El ciclo no está completo: se requieren 16 candidatos publicados por el servidor.', 'error');
      return;
    }
    var candidate = (S.ballonDorMarket.candidates || []).find(function (item) { return item.id === S.ballonDorSelection; });
    var quote = ballonDorQuote(candidate);
    var bounds = ballonDorStakeBounds();
    var stake = Math.floor(Number(el['est-bdo-stake'].value) || 0);
    if (!tosAccepted()) { setBallonDorMessage('Acepta los Términos de Uso vigentes antes de apostar.', 'error'); return; }
    if (!S.profile || !S.profile.id) { setBallonDorMessage('Entra al Estadio para asociar un perfil antes de apostar.', 'error'); return; }
    if (!candidate || !quote) { setBallonDorMessage('Selecciona un candidato con cuota disponible.', 'error'); return; }
    if (stake < bounds.min || stake > bounds.max) {
      setBallonDorMessage('Monto fuera del rango permitido: ' + fmt(bounds.min) + '–' + fmt(bounds.max) + ' fichas.', 'error');
      el['est-bdo-stake'].focus();
      return;
    }
    if (currentBallonDorTicket()) { setBallonDorMessage('Ya existe un boleto para este perfil y ciclo.', 'error'); renderBallonDorMarket(); return; }
    if (!S.ballonDorIdempotencyKey) S.ballonDorIdempotencyKey = newBallonDorIdempotencyKey();
    S.ballonDorReview = {
      selection: candidate.id, stake: stake, odds: quote,
      potentialPayout: Math.min(500000, Math.floor(stake * quote))
    };
    setBallonDorMessage('', '');
    renderBallonDorMarket();
    el['est-bdo-confirm'].focus();
  }

  function confirmBallonDorBet() {
    if (!S.ballonDorReview || S.ballonDorSubmitting) return;
    if (!tosAccepted()) { setBallonDorMessage('Acepta los Términos de Uso vigentes antes de confirmar.', 'error'); return; }
    var market = S.ballonDorMarket;
    if (!market || market.status !== 'active') {
      setBallonDorMessage('Mercado cerrado. Actualizamos el estado antes de intentar otra vez.', 'error');
      S.ballonDorReview = null;
      loadBallonDorMarket();
      return;
    }
    var current = (market.candidates || []).find(function (candidate) { return candidate.id === S.ballonDorReview.selection; });
    var quote = ballonDorQuote(current);
    if (!quote || quote !== Number(S.ballonDorReview.odds)) {
      S.ballonDorReview = null;
      S.ballonDorIdempotencyKey = null;
      setBallonDorMessage('La cuota cambió. Revisa de nuevo antes de confirmar.', 'error');
      renderBallonDorMarket();
      return;
    }
    var payload = {
      selection: S.ballonDorReview.selection,
      stake: S.ballonDorReview.stake,
      idempotencyKey: S.ballonDorIdempotencyKey || newBallonDorIdempotencyKey()
    };
    S.ballonDorIdempotencyKey = payload.idempotencyKey;
    S.ballonDorSubmitting = true;
    renderBallonDorMarket();
    setBallonDorMessage('Enviando la predicción con la cuota del servidor…', '');

    var complete = false;
    var timeout = window.setTimeout(function () {
      if (complete) return;
      complete = true;
      S.ballonDorSubmitting = false;
      setBallonDorMessage('No llegó la confirmación a tiempo. Reintenta con la misma clave idempotente; no se duplicará el débito.', 'error');
      renderBallonDorMarket();
    }, 10000);
    function finish(result) {
      if (complete) return;
      complete = true;
      window.clearTimeout(timeout);
      S.ballonDorSubmitting = false;
      if (!result || !result.ok || !result.future) {
        if (result && result.code === 'tos_required') {
          S.ballonDorReview = null;
          S.ballonDorIdempotencyKey = null;
          el['est-tos'].hidden = false;
        }
        if (result && result.code === 'boleto_ya_colocado') {
          S.ballonDorReview = null;
          S.ballonDorIdempotencyKey = null;
          if (result.future && result.future.market === BALLON_DOR_MARKET) {
            S.ballonDorReceipt = result.future;
            S.ballonDorSelection = result.future.selection || S.ballonDorSelection;
          }
        }
        setBallonDorMessage(bdoErrorText(result && result.code), 'error');
        if (result && ['mercado_cerrado', 'boleto_ya_colocado', 'persistencia_pendiente'].indexOf(result.code) >= 0) {
          loadBallonDorMarket();
          loadBetHistory({ force: true });
        }
        renderBallonDorMarket();
        return;
      }
      S.chips = Number(result.chips != null ? result.chips : (S.chips - payload.stake));
      if (!Number.isFinite(S.chips)) S.chips = 0;
      updateChips();
      S.ballonDorReceipt = result.future;
      S.ballonDorReview = null;
      S.ballonDorIdempotencyKey = null;
      S.ballonDorSelection = result.future.selection || payload.selection;
      setBallonDorMessage(result.replayed
        ? 'Reintento reconocido: se recuperó tu boleto original sin volver a descontar fichas.'
        : 'Predicción confirmada. La cuota y el stake quedaron congelados en el recibo.', 'success');
      renderBallonDorMarket();
      loadBetHistory({ force: true });
      if (!result.replayed) bell('bet');
    }

    if (S.socket && S.socket.connected) {
      try {
        S.socket.emit('football:ballon_dor_bet', payload, finish);
      } catch (_) { finish({ ok: false, code: 'network_error' }); }
      return;
    }
    fetch('/api/estadio/ballon-dor/bet', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': payload.idempotencyKey },
      body: JSON.stringify({ token: S.token, selection: payload.selection, stake: payload.stake, idempotencyKey: payload.idempotencyKey, tos: S.tosVersion })
    }).then(function (response) {
      return response.json().catch(function () { return null; }).then(function (data) {
        return { ok: response.ok, data: data };
      });
    }).then(function (response) { finish(response.data); })
      .catch(function () { finish({ ok: false, code: 'network_error' }); });
  }

  function editBallonDorBet() {
    if (S.ballonDorSubmitting) return;
    S.ballonDorReview = null;
    S.ballonDorIdempotencyKey = null;
    setBallonDorMessage('', '');
    renderBallonDorMarket();
    if (el['est-bdo-selection']) el['est-bdo-selection'].focus();
  }

  function selectMatch(matchId) {
    if (!S.socket || !S.socket.connected || !matchId) return;
    var previousRequest = S.requestedMatchId;
    if (previousRequest && previousRequest !== matchId && previousRequest !== S.currentMatchId) {
      S.socket.emit('football:unsubscribe', { scope: 'match', matchId: previousRequest });
    }
    if (S.currentMatchId && S.currentMatchId !== matchId) S.socket.emit('football:unsubscribe', { scope: 'match', matchId: S.currentMatchId });
    var seq = ++S.matchSubscribeSeq;
    S.requestedMatchId = matchId;
    S.lastMatchSyncAt = performance.now();
    S.socket.emit('football:subscribe', { scope: 'match', matchId: matchId, token: S.token, tos: S.tosVersion }, function (res) {
      if (seq !== S.matchSubscribeSeq) {
        if (res && res.ok && matchId !== S.currentMatchId && matchId !== S.requestedMatchId && S.socket.connected) {
          S.socket.emit('football:unsubscribe', { scope: 'match', matchId: matchId });
        }
        return;
      }
      S.requestedMatchId = null;
      if (!res || !res.ok) return onSubError(res);
      if (S.currentMatchId !== matchId) {
        if (S.slip) closeSlip();
        S.currentMatchId = matchId;
        // El once es del partido, no del jugador: al cambiar de encuentro se
        // descarta el anterior para no enseñar una alineación ajena.
        S.lineupData = null; S.lineupMatchId = null; S.lineupSource = null; S.lineupSeq++;
        resetCrowdFeed();
        S.danmaku.queue = [];
        clearDanmaku();
        setCrowdMessage('', '');
      }
      S.teams = res.teams || S.teams;
      if (res.profile) {
        var profileChanged = syncAuthenticatedProfile(res.profile, res);
        renderBallonDorMarket();
        if (profileChanged) loadBetHistory({ force: true });
      }
      applyMatchState(res.matchState);
      // La previa necesita el once con nombres: se pide una vez por partido (y se
      // vuelve a pedir solo si sigue siendo una proyección).
      refreshLineups(true);
      updateCrowdAvailability();
      if (ledgerOpen()) renderLedger();
      highlightActive();
    });
  }

  // Si no llegó el aviso de kickoff, pedir nuevamente el estado autoritativo.
  // No se inicia el partido desde el navegador ni se rehacen apuestas.
  function retryPendingMatch(nowMs) {
    if (!S.match || S.match.status !== 'scheduled' || !S.currentMatchId || !S.socket || !S.socket.connected
        || S.match.scheduledKickoffAt == null || (S.requestedMatchId && S.requestedMatchId !== S.currentMatchId)
        || !Number.isFinite(Number(S.match.scheduledKickoffAt)) || nowMs < Number(S.match.scheduledKickoffAt)
        || performance.now() - S.lastMatchSyncAt < 10000) return;
    selectMatch(S.currentMatchId);
  }

  // ===== Lobby =====
  // Las rutas son un catálogo cerrado: no se incorpora ningún id externo a la URL.
  var CLUB_CRESTS = {
    vantora_fc:'RMD', united_vanguard:'FAR', olympique_estevin:'ATC', atletico_solaris:'MUN',
    sporting_almar:'LVP', dynamo_kelvar:'ARS', cs_verdania:'BAY', halcyon_bay_fc:'BDO',
    athletic_ferrata:'JUV', royal_corvane:'PSG', sv_talbruck:'RSU', velmar_harbour_fc:'RDB',
    norvela_sporting:'WHM', ironvale_fc:'NAB', peregrine_rovers:'CDC', puerto_ambar:'BEN'
  };
  function clubCrestMarkup(id, extraClass) {
    var code = Object.prototype.hasOwnProperty.call(CLUB_CRESTS, id) ? CLUB_CRESTS[id] : null;
    if (!code) return '<span class="est-club-crest est-club-crest-fallback ' + (extraClass || '') + '" aria-hidden="true"></span>';
    return '<img class="est-club-crest ' + (extraClass || '') + '" src="/assets/escudos/' + code + '.svg" alt="" aria-hidden="true" decoding="async">';
  }
  function setClubLabel(node, teamId, name) {
    node.innerHTML = clubCrestMarkup(teamId, 'est-inline-crest');
    node.appendChild(document.createTextNode(name));
  }
  function setScoreboardCrest(id, teamId, color) {
    var node = el[id];
    if (node.dataset.teamId === String(teamId)) return;
    node.dataset.teamId = String(teamId);
    node.innerHTML = clubCrestMarkup(teamId, 'est-score-crest-img');
    node.style.color = color;
  }
  function teamName(id) { var t = S.teams[id]; return t ? t.name || t.short : String(id || '?').slice(0, 3).toUpperCase(); }
  function teamFull(id) { var t = S.teams[id]; return t ? t.name : id; }
  function teamColor(id) { var t = S.teams[id]; return t ? t.colors.primary : '#888'; }
  function currentServerTime() {
    if (Number.isFinite(S.lobbyServerNow) && Number.isFinite(S.lobbyReceivedAt)) {
      return S.lobbyServerNow + Math.max(0, performance.now() - S.lobbyReceivedAt);
    }
    return Date.now();
  }
  function preshowTeamColor(id) {
    var color = teamColor(id);
    return /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#888';
  }
  function tacticSummary(teamId) {
    var team = S.teams[teamId] || {};
    var styleLabels = { possession: 'Posesión', pressing: 'Presión alta', counter: 'Contraataque', direct: 'Juego directo', balanced: 'Equilibrado' };
    return [team.formation, styleLabels[team.style]].filter(Boolean).join(' · ') || '—';
  }
  function standingFor(teamId) {
    return (S.standings || []).find(function (row) { return (row.teamId || row.id) === teamId; }) || null;
  }
  function standingValue(row, key) {
    return row && row[key] != null ? fmt(row[key]) : '—';
  }
  function formMarkup(row) {
    var labels = { W: { short: 'G', full: 'Ganó', cls: 'win' }, D: { short: 'E', full: 'Empató', cls: 'draw' }, L: { short: 'P', full: 'Perdió', cls: 'loss' } };
    var form = row && Array.isArray(row.form) ? row.form.slice(-5).filter(function (result) { return Boolean(labels[result]); }) : [];
    if (!form.length) return '<span class="est-comparison-empty">Sin resultados</span>';
    var accessible = form.map(function (result) { return labels[result].full; }).join(', ');
    return '<span class="est-form-results" aria-label="Forma reciente: ' + esc(accessible) + '">' + form.map(function (result) {
      var label = labels[result];
      return '<span class="est-form-result ' + label.cls + '" title="' + label.full + '">' + label.short + '</span>';
    }).join('') + '</span>';
  }
  function renderTeamComparison() {
    if (!S.match || !el['est-showcase'] || !el['est-showcase-track']) return;
    var homeId = S.match.homeId, awayId = S.match.awayId;
    var homeColor = preshowTeamColor(homeId), awayColor = preshowTeamColor(awayId);
    var home = standingFor(homeId), away = standingFor(awayId);
    var homePos = (S.standings || []).findIndex(function (row) { return (row.teamId || row.id) === homeId; });
    var awayPos = (S.standings || []).findIndex(function (row) { return (row.teamId || row.id) === awayId; });
    var position = function (index) { return index >= 0 ? '#' + (index + 1) : '—'; };
    var record = function (row) {
      return row ? [standingValue(row, 'won'), standingValue(row, 'drawn'), standingValue(row, 'lost')].join('–') : '—';
    };
    var goals = function (row) {
      return row ? standingValue(row, 'goalsFor') + '–' + standingValue(row, 'goalsAgainst') : '—';
    };
    var goalDifference = function (row) {
      if (!row) return '—';
      var difference = row.goalDiff != null
        ? Number(row.goalDiff)
        : Number(row.goalsFor) - Number(row.goalsAgainst);
      if (!Number.isFinite(difference)) return '—';
      return (difference > 0 ? '+' : '') + fmt(difference);
    };
    var rows = [
      ['Formación / estilo', tacticSummary(homeId), tacticSummary(awayId)],
      ['Posición', position(homePos), position(awayPos)],
      ['PJ', standingValue(home, 'played'), standingValue(away, 'played')],
      ['G–E–P', record(home), record(away)],
      ['Puntos', standingValue(home, 'points'), standingValue(away, 'points')],
      ['GF–GC', goals(home), goals(away)],
      ['DG', goalDifference(home), goalDifference(away)],
      ['Forma (5)', formMarkup(home), formMarkup(away)]
    ];
    S.teamIndicators = rows.map(function (row, index) {
      return { key: 'indicator-' + index, label: row[0], home: row[1], away: row[2], index: index };
    });
    var preferredKey = S.preshowDataMatchId === S.match.id
      ? null
      : (lineupReady() ? 'lineup'
        : (S.sponsoredPromotions.length ? S.sponsoredPromotions[0].key : 'indicators'));
    renderShowcase(homeColor, awayColor, preferredKey);
  }

  function housePromotionCreative(index) {
    var promotion = HOUSE_PROMOTIONS[index];
    var matchCard = (index === 3 && S.match) ? matchExclusivePromotion() : null;
    return {
      key: 'house-' + index,
      label: 'Promoción de MonteCristo',
      text: matchCard ? matchCard.text : promotion.text,
      textPosition: 'bottom',
      textSize: 'medium',
      textAlign: 'left',
      ctaText: matchCard ? matchCard.action : promotion.action,
      href: matchCard ? matchCard.href : promotion.href,
      image: matchCard ? matchCard.image : promotion.image,
      matchTextMarkup: matchCard ? matchCard.textMarkup : null
    };
  }

  function showcasePromotionSlides() {
    var promotions = (S.sponsoredPromotions || []).slice();
    HOUSE_PROMOTIONS.forEach(function (_promotion, index) {
      promotions.push(housePromotionCreative(index));
    });
    return promotions;
  }

  function promotionSlideMarkup(promotion, index) {
    var key = promotion.key || ('promotion-' + index);
    var textPosition = ['top', 'middle', 'hidden', 'badge', 'overlay'].indexOf(promotion.textPosition) >= 0
      ? promotion.textPosition : 'bottom';
    var textSize = ['small', 'medium', 'large'].indexOf(promotion.textSize) >= 0 ? promotion.textSize : 'medium';
    var textAlign = ['left', 'center', 'right'].indexOf(promotion.textAlign) >= 0 ? promotion.textAlign : 'left';
    var themeColor = /^#[0-9a-f]{3,8}$/i.test(String(promotion.themeColor || '')) ? promotion.themeColor : '';
    var hasText = Boolean(promotion.text && String(promotion.text).trim() && textPosition !== 'hidden');
    var isFirstPromotion = index === 0;
    var stageId = isFirstPromotion ? ' id="est-preshow-promo"' : '';
    var imageId = isFirstPromotion ? ' id="est-promo-image"' : '';
    var labelId = isFirstPromotion ? ' id="est-promo-label"' : '';
    var textId = isFirstPromotion ? ' id="est-promo-text"' : '';
    var linkId = isFirstPromotion ? ' id="est-promo-link"' : '';
    var sponsorClass = promotion.isSponsored ? ' is-sponsored' : '';
    var labelStyle = themeColor ? ' style="--promo-theme:' + themeColor + '"' : '';
    var image = promotion.image || PROMO_FALLBACK_IMAGE;
    var href = promotion.href || '/';
    var ctaText = promotion.ctaText || promotion.action || 'Ver más';
    var label = promotion.label || 'Promoción';
    return '<article' + stageId + ' class="est-preshow-promo est-showcase-slide est-showcase-promo' + sponsorClass + '" data-showcase-key="' + esc(key) + '" data-text-position="' + textPosition + '" data-text-size="' + textSize + '" data-text-align="' + textAlign + '" aria-label="Anuncio: ' + esc(label) + '">' +
      '<img' + imageId + ' class="est-promo-image" src="' + esc(image) + '" alt="" decoding="async">' +
      '<div class="est-promo-content">' +
        '<span' + labelId + ' class="est-promo-label"' + labelStyle + '>' + esc(label) + '</span>' +
        '<p' + textId + (hasText ? '' : ' class="is-empty"') + '>' + (promotion.matchTextMarkup || esc(promotion.text || '')) + '</p>' +
      '</div>' +
      '<a' + linkId + ' class="btn btn-ghost btn-small est-showcase-cta" href="' + esc(href) + '"' + labelStyle + '>' + esc(ctaText) + '</a>' +
    '</article>';
  }

  function indicatorSlideMarkup(indicators, _homeColor, _awayColor) {
    var homeId = ' id="est-compare-home"';
    var awayId = ' id="est-compare-away"';
    var rows = indicators.map(function (indicator, index) {
      var homeValue = indicator.label === 'Forma (5)' ? indicator.home : esc(indicator.home);
      var awayValue = indicator.label === 'Forma (5)' ? indicator.away : esc(indicator.away);
      return '<tr class="est-indicator-row" data-indicator-index="' + index + '">' +
        '<th scope="row" class="est-indicator-name">' + esc(indicator.label) + '</th>' +
        '<td class="est-indicator-value home">' + homeValue + '</td>' +
        '<td class="est-indicator-value away">' + awayValue + '</td>' +
      '</tr>';
    }).join('');
    return '<article class="est-showcase-slide est-showcase-stat" data-showcase-key="indicators" data-indicator-count="' + indicators.length + '" aria-label="Todos los indicadores del partido: ' + esc(teamFull(S.match.homeId)) + ' contra ' + esc(teamFull(S.match.awayId)) + '">' +
      '<div class="est-showcase-stat-head"><div><p class="est-compare-kicker">Cara a cara</p><h3>Indicadores del partido</h3></div><span class="est-showcase-kind">Comparativa completa · ' + indicators.length + ' datos</span></div>' +
      '<div class="est-compare-teams" aria-label="Equipos comparados">' +
        '<div' + homeId + ' class="est-compare-club est-compare-club-home">' + clubCrestMarkup(S.match.homeId, 'est-compare-dot') + '<span>' + esc(teamFull(S.match.homeId)) + '</span></div>' +
        '<span class="est-compare-versus" aria-hidden="true">VS</span>' +
        '<div' + awayId + ' class="est-compare-club est-compare-club-away">' + clubCrestMarkup(S.match.awayId, 'est-compare-dot') + '<span>' + esc(teamFull(S.match.awayId)) + '</span></div>' +
      '</div>' +
      '<div class="est-showcase-stat-body"><table class="est-indicator-table" aria-label="Comparativa completa de indicadores"><thead><tr><th scope="col">Indicador</th><th scope="col">Local</th><th scope="col">Visitante</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '</article>';
  }

  // ===== Once titular =====
  // El once lo decide el servidor (lib/football/lineups.js): el del compromiso
  // del partido o, mientras no exista, la proyección que el DT alinearía hoy.
  // El cliente NO lo calcula ni lo ordena: pinta lo que recibe.
  function lineupReady() {
    var data = S.lineupData;
    return Boolean(data && data.matchId === S.currentMatchId
      && data.home && data.away
      && Array.isArray(data.home.starters) && data.home.starters.length
      && Array.isArray(data.away.starters) && data.away.starters.length);
  }
  function refreshLineups(force) {
    var match = S.match;
    if (!match || !match.id || !S.socket || !S.socket.connected) return;
    if (!force && lineupReady()) {
      // Un once del compromiso ya no cambia: se consulta una sola vez. La
      // proyección sí puede moverse con un fichaje o un ajuste del DT, así que
      // se refresca mientras la previa está en pantalla (nunca en bucle).
      var fresh = S.lineupSource === 'commitment' || (performance.now() - S.lineupFetchedAt) < 60000;
      if (fresh) return;
    }
    var seq = ++S.lineupSeq;
    var matchId = match.id;
    S.socket.emit('football:lineups_get', { matchId: matchId }, function (res) {
      if (seq !== S.lineupSeq || !S.match || S.match.id !== matchId) return;
      S.lineupFetchedAt = performance.now();
      if (!res || !res.ok || !res.lineups || res.lineups.matchId !== matchId) {
        S.lineupData = null; S.lineupSource = null;
        rerenderLineup();
        return;
      }
      // Primera vez que hay once para este partido: el carrusel se abre ahí,
      // porque es la respuesta a la pregunta con la que llega el aficionado.
      var firstForMatch = S.lineupMatchId !== matchId;
      S.lineupData = res.lineups;
      S.lineupMatchId = matchId;
      S.lineupSource = res.lineups.source || null;
      rerenderLineup(firstForMatch);
    });
  }
  // Repintar la cartelera con el once solo tiene sentido si la previa está en
  // pantalla: fuera de ventana el próximo render la recoge y no se reconstruyen
  // fichas que nadie está mirando.
  function rerenderLineup(preferLineup) {
    var panel = el['est-preshow'];
    if (!panel || panel.hidden || !el['est-showcase'] || el['est-showcase'].hidden) return;
    var home = preshowTeamColor(S.match.homeId), away = preshowTeamColor(S.match.awayId);
    renderShowcase(home, away, preferLineup ? 'lineup' : null);
  }
  var POSITION_LABEL = { GK: 'Portero', DF: 'Defensa', MF: 'Medio', FW: 'Delantero' };
  function starterRowMarkup(player) {
    var number = player.number == null ? '' : '<span class="est-lineup-number">' + esc(player.number) + '</span>';
    var role = player.role ? (POSITION_LABEL[player.role] || player.role) : '';
    var natural = player.pos && player.pos !== player.role ? ' <small>' + esc(player.pos) + '</small>' : '';
    return '<li class="est-lineup-row">' + number
      + '<span class="est-lineup-name">' + esc(player.name) + '</span>'
      + '<span class="est-lineup-role">' + esc(role) + natural + '</span></li>';
  }
  function lineupColumnMarkup(side, clubId, color) {
    var team = S.lineupData[side] || {};
    var starters = Array.isArray(team.starters) ? team.starters : [];
    var manager = team.manager && team.manager.name ? team.manager.name : null;
    return '<div class="est-lineup-column est-lineup-' + side + '" style="--club-color:' + esc(color) + '">'
      + '<header class="est-lineup-club">' + clubCrestMarkup(clubId, 'est-compare-dot')
      + '<span>' + esc(team.name || teamFull(clubId)) + '</span></header>'
      + '<p class="est-lineup-meta">' + esc(team.formation || 'sin dibujo')
      + (manager ? ' · DT ' + esc(manager) : '') + ' · ' + starters.length + ' titulares</p>'
      + '<ol class="est-lineup-list">' + starters.map(starterRowMarkup).join('') + '</ol>'
      + '</div>';
  }
  function lineupSlideMarkup(homeColor, awayColor) {
    var confirmed = S.lineupData && S.lineupData.source === 'commitment';
    var kind = confirmed
      ? 'Once confirmado del partido'
      : 'Proyección del DT · puede cambiar hasta el saque inicial';
    return '<article class="est-showcase-slide est-showcase-stat est-showcase-lineup" data-showcase-key="lineup" aria-label="Onces titulares de ' + esc(teamFull(S.match.homeId)) + ' y ' + esc(teamFull(S.match.awayId)) + '">'
      + '<div class="est-showcase-stat-head"><div><p class="est-compare-kicker">' + esc(kind) + '</p><h3>Onces titulares</h3></div><span class="est-showcase-kind">11 y 11 · con dorsal y puesto</span></div>'
      + '<div class="est-lineup-body">'
      + lineupColumnMarkup('home', S.match.homeId, homeColor || preshowTeamColor(S.match.homeId))
      + lineupColumnMarkup('away', S.match.awayId, awayColor || preshowTeamColor(S.match.awayId))
      + '</div>'
      + '</article>';
  }

  function renderShowcase(homeColor, awayColor, preferredKey) {
    var track = el['est-showcase-track'];
    if (!track) return;
    var activeItem = S.showcaseItems[S.showcaseIndex];
    var activeKey = preferredKey || (activeItem && activeItem.key);
    var promotions = showcasePromotionSlides();
    var indicators = S.teamIndicators || [];
    var items = [];
    // El once va PRIMERO: es la pregunta que el aficionado trae a la previa
    // («¿quiénes juegan?»). Solo aparece cuando el servidor lo resolvió; sin
    // once no se inventa una ficha vacía.
    if (lineupReady()) {
      items.push({ type: 'lineup', key: 'lineup', label: 'Onces titulares' });
    }
    if (indicators.length) {
      items.push({ type: 'indicator', key: 'indicators', label: 'Indicadores del partido', indicators: indicators });
    }
    promotions.forEach(function (promotion) {
      items.push({ type: 'promotion', key: promotion.key, label: promotion.label || 'Promoción', creative: promotion });
    });
    if (!items.length) return;

    var promotionIndex = 0;
    track.innerHTML = items.map(function (item) {
      if (item.type === 'promotion') return promotionSlideMarkup(item.creative, promotionIndex++);
      if (item.type === 'lineup') return lineupSlideMarkup(homeColor, awayColor);
      return indicatorSlideMarkup(item.indicators, homeColor || preshowTeamColor(S.match.homeId), awayColor || preshowTeamColor(S.match.awayId));
    }).join('');
    if (el['est-showcase-dots']) {
      el['est-showcase-dots'].innerHTML = items.map(function (item, index) {
        var itemType = item.type === 'indicator' ? 'todos los indicadores' : (item.type === 'lineup' ? 'el once titular' : 'anuncio');
        return '<button class="est-compare-dot-button" type="button" data-showcase-index="' + index + '" aria-label="Ver ' + itemType + ': ' + esc(item.label) + '" aria-pressed="false" title="' + itemType + ': ' + esc(item.label) + '"><span></span></button>';
      }).join('');
      el['est-showcase-dots'].querySelectorAll('[data-showcase-index]').forEach(function (button) {
        button.addEventListener('click', function () {
          setShowcaseIndex(Number(button.getAttribute('data-showcase-index')));
          restartShowcaseRotation();
        });
      });
    }
    track.style.width = (items.length * 100) + '%';
    Array.prototype.forEach.call(track.children, function (slide) {
      slide.style.flex = '0 0 ' + (100 / items.length) + '%';
      slide.setAttribute('aria-hidden', 'true');
      slide.setAttribute('inert', '');
    });

    S.showcaseItems = items;
    var nextIndex = activeKey ? items.findIndex(function (item) { return item.key === activeKey; }) : -1;
    if (nextIndex < 0) nextIndex = Math.min(S.showcaseIndex, items.length - 1);
    setShowcaseIndex(nextIndex);

    // Mantiene los selectores históricos accesibles para el primer anuncio y el bloque completo de indicadores.
    el['est-preshow-promo'] = $('est-preshow-promo');
    el['est-promo-image'] = $('est-promo-image');
    el['est-promo-label'] = $('est-promo-label');
    el['est-promo-text'] = $('est-promo-text');
    el['est-promo-link'] = $('est-promo-link');
    el['est-compare-home'] = $('est-compare-home');
    el['est-compare-away'] = $('est-compare-away');
    // Volver a pintar la cartelera crea anuncios nuevos: si la previa está
    // fuera de ventana (o en espera de kickoff), no pueden reaparecer visibles.
    var viewport = el['est-showcase'];
    if (viewport && viewport.hidden) setShowcaseVisible(false);
  }

  function setShowcaseIndex(index) {
    var total = S.showcaseItems.length;
    if (!total) return;
    S.showcaseIndex = ((index % total) + total) % total;
    var current = S.showcaseIndex;
    var item = S.showcaseItems[current];
    var viewport = el['est-showcase'];
    var track = el['est-showcase-track'];
    if (track) track.style.transform = 'translate3d(-' + (current * 100 / total) + '%, 0, 0)';
    if (viewport) {
      viewport.setAttribute('data-index', String(current));
      viewport.setAttribute('data-slide-type', item ? item.type : '');
      viewport.setAttribute('aria-label', item && item.type === 'indicator'
        ? 'Cara a cara: ' + item.label + ' entre ' + teamFull(S.match.homeId) + ' y ' + teamFull(S.match.awayId)
        : (item && item.type === 'lineup'
          ? 'Onces titulares de ' + teamFull(S.match.homeId) + ' y ' + teamFull(S.match.awayId)
          : 'Anuncio de La Previa'));
    }
    if (el['est-showcase-count']) el['est-showcase-count'].textContent = (current + 1) + ' / ' + total;
    if (track) {
      Array.prototype.forEach.call(track.children, function (slide, slideIndex) {
        var active = slideIndex === current;
        slide.setAttribute('aria-hidden', String(!active));
        if (active) slide.removeAttribute('inert');
        else slide.setAttribute('inert', '');
      });
    }
    if (el['est-showcase-dots']) {
      el['est-showcase-dots'].querySelectorAll('[data-showcase-index]').forEach(function (button, buttonIndex) {
        var active = buttonIndex === current;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
      });
    }
  }

  function startShowcaseRotation() {
    if (S.showcaseRotationId || reduced.matches || S.showcaseItems.length < 2) return;
    S.showcaseRotationId = window.setInterval(function () {
      setShowcaseIndex(S.showcaseIndex + 1);
    }, SHOWCASE_ROTATION_MS);
  }

  function stopShowcaseRotation() {
    if (S.showcaseRotationId) window.clearInterval(S.showcaseRotationId);
    S.showcaseRotationId = null;
  }

  function restartShowcaseRotation() {
    if (!S.showcaseRotationId) return;
    stopShowcaseRotation();
    startShowcaseRotation();
  }

  function setShowcaseVisible(visible) {
    var viewport = el['est-showcase'];
    if (viewport) viewport.hidden = !visible;
    if (!visible) {
      var promoSlides = viewport ? viewport.querySelectorAll('.est-preshow-promo') : [];
      Array.prototype.forEach.call(promoSlides, function (slide) { slide.hidden = true; });
    } else if (viewport) {
      viewport.querySelectorAll('.est-preshow-promo').forEach(function (slide) { slide.hidden = false; });
    }
  }

  function formatPreshowCountdown(ms) {
    var seconds = Math.max(0, Math.ceil(ms / 1000));
    return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
  }

  function matchExclusivePromotion() {
    if (!S.match) return null;
    var homeId = S.match.homeId, awayId = S.match.awayId;
    var homeName = teamFull(homeId);
    var awayName = teamFull(awayId);
    var homeTactic = tacticSummary(homeId);
    var awayTactic = tacticSummary(awayId);
    var homePos = (S.standings || []).findIndex(function (row) { return (row.teamId || row.id) === homeId; });
    var awayPos = (S.standings || []).findIndex(function (row) { return (row.teamId || row.id) === awayId; });
    var posText = (homePos >= 0 ? '#' + (homePos + 1) : '') + (homePos >= 0 && awayPos >= 0 ? ' vs ' : '') + (awayPos >= 0 ? '#' + (awayPos + 1) : '');
    var copy = '⚔️ ' + homeName + ' (' + homeTactic + ') vs ' + awayName + ' (' + awayTactic + ')' + (posText ? ' · Posiciones: ' + posText : '') + ' · ¡Duelo estelar en vivo!';
    return {
      label: 'Promoción de MonteCristo',
      text: copy,
      textMarkup: '⚔️ ' + clubCrestMarkup(homeId, 'est-inline-crest') + esc(homeName) + ' (' + esc(homeTactic) + ') vs ' + clubCrestMarkup(awayId, 'est-inline-crest') + esc(awayName) + ' (' + esc(awayTactic) + ')' + (posText ? ' · Posiciones: ' + esc(posText) : '') + ' · ¡Duelo estelar en vivo!',
      textPosition: 'bottom',
      textSize: 'medium',
      href: '/estadio',
      action: 'Ver ficha y comparativa',
      image: '/assets/estadio-tunnel.webp'
    };
  }

  // Las creatividades comparten una sola cartelera con las fichas cara a cara.
  // El anuncio patrocinado se agrega al carrusel sin reemplazar las promociones propias.
  var PROMO_FALLBACK_IMAGE = '/assets/casino-hero.webp';
  function rerenderShowcase(preferredKey) {
    if (!S.match) return;
    renderShowcase(preshowTeamColor(S.match.homeId), preshowTeamColor(S.match.awayId), preferredKey);
  }

  function defaultPromotion() {
    if (!S.sponsoredPromotions.length) return;
    S.sponsoredPromotions = [];
    rerenderShowcase();
  }

  function promotionCreative(promotion) {
    var href = promotion && promotion.href;
    var allowed = href === '/' || href === '/estadio' || href === '/terminos' || /^\/room\/[A-Z0-9]{5}$/.test(String(href || ''));
    if (!promotion || !allowed) return null;
    // La imagen solo puede venir de la ruta interna de creatividades del servidor.
    var image = typeof promotion.image === 'string' && promotion.image.indexOf('/api/estadio/promotion-media/') === 0 ? promotion.image : null;
    return {
      key: 'sponsor-' + String(promotion.id || 'active'),
      isSponsored: true,
      label: promotion.label || (promotion.isPermanent ? 'Patrocinador Oficial' : 'Promoción pagada'),
      text: typeof promotion.text === 'string' ? promotion.text : '',
      textPosition: promotion.textPosition || (promotion.text ? 'bottom' : 'hidden'),
      textSize: promotion.textSize || 'medium',
      textAlign: promotion.textAlign || 'left',
      ctaText: promotion.ctaText || 'Ver promoción',
      themeColor: promotion.themeColor || null,
      href: href,
      image: image || PROMO_FALLBACK_IMAGE
    };
  }

  function renderPromotions(promotions) {
    var byKey = new Map();
    (Array.isArray(promotions) ? promotions : []).forEach(function (promotion) {
      var creative = promotionCreative(promotion);
      if (creative) byKey.set(creative.key, creative);
    });
    var next = Array.from(byKey.values());
    var previous = S.sponsoredPromotions;
    var unchanged = previous.length === next.length && previous.every(function (creative, index) {
      var candidate = next[index];
      return candidate && Object.keys(creative).every(function (key) { return creative[key] === candidate[key]; });
    });
    if (unchanged) return;
    var previousKeys = new Set(previous.map(function (creative) { return creative.key; }));
    var newlyAdded = next.find(function (creative) { return !previousKeys.has(creative.key); });
    S.sponsoredPromotions = next;
    rerenderShowcase(newlyAdded ? newlyAdded.key : null);
  }
  function stopPromotionRotation() {
    if (S.promoPollId) clearInterval(S.promoPollId);
    S.promoPollId = null;
    S.promoMatchId = null;
    S.promoRequestSeq++;
    defaultPromotion();
  }
  function promoInterval() {
    return document.hidden ? PROMOTION_HIDDEN_MS : PROMOTION_ROTATION_MS;
  }
  // Cambiar de solapa no debe dejar el intervalo viejo corriendo: se reinicia
  // con la cadencia que toca y, al volver a la vista, se refresca de inmediato.
  function restartPromotionRotation() {
    if (S.promoPollId) clearInterval(S.promoPollId);
    S.promoPollId = null;
    if (!S.promoMatchId) return;
    loadPromotion(S.promoMatchId);
    S.promoPollId = setInterval(function () { loadPromotion(S.promoMatchId); }, promoInterval());
  }
  function loadPromotion(matchId) {
    if (!matchId) return;
    var requestSeq = ++S.promoRequestSeq;
    fetch('/api/estadio/promotions/' + encodeURIComponent(matchId), { cache: 'no-store' })
      .then(function (response) { return response.json().catch(function () { return {}; }); })
      .then(function (data) {
        if (requestSeq !== S.promoRequestSeq || S.promoMatchId !== matchId) return;
        renderPromotions(data && data.ok ? (Array.isArray(data.promotions) ? data.promotions : (data.promotion ? [data.promotion] : [])) : []);
      })
      .catch(function () {
        if (requestSeq === S.promoRequestSeq && S.promoMatchId === matchId) defaultPromotion();
      });
  }
  function startPromotionRotation(matchId) {
    if (S.promoMatchId === matchId) return;
    stopPromotionRotation();
    S.promoMatchId = matchId;
    loadPromotion(matchId);
    if (S.promoProfile) loadOwnPromotion(matchId);
    S.promoPollId = setInterval(function () { loadPromotion(matchId); }, promoInterval());
  }
  function renderPreshow(nowMs) {
    var panel = el['est-preshow'];
    if (!panel) return;
    var match = S.match;
    if (!match || match.status !== 'scheduled' || match.scheduledKickoffAt == null || !Number.isFinite(Number(match.scheduledKickoffAt))) {
      panel.hidden = true;
      panel.removeAttribute('data-delay');
      S.promoWindowOpen = false;
      updatePromotionComposer();
      stopPromotionRotation();
      stopShowcaseRotation();
      setShowcaseVisible(false);
      return;
    }
    var remaining = Number(match.scheduledKickoffAt) - (Number.isFinite(nowMs) ? nowMs : currentServerTime());
    var delayed = remaining <= 0;
    if (!delayed && remaining > PRESHOW_WINDOW_MS) {
      panel.hidden = true;
      panel.removeAttribute('data-delay');
      S.promoWindowOpen = false;
      updatePromotionComposer();
      stopPromotionRotation();
      stopShowcaseRotation();
      setShowcaseVisible(false);
      return;
    }
    panel.hidden = false;
    panel.dataset.delay = String(delayed);
    S.promoWindowOpen = !delayed;
    updatePromotionComposer();
    if (delayed) {
      stopPromotionRotation();
      stopShowcaseRotation();
      setShowcaseVisible(false);
    } else {
      startPromotionRotation(match.id);
      // La ficha del once vive en el carrusel de la previa: se pide en cuanto
      // hay algo que enseñar (y se mantiene al día si sigue siendo proyección).
      refreshLineups(false);
    }
    // «En liquidación» es literal: si el partido no arranca, su resultado se
    // asienta solo y la tabla nunca se queda con un cruce de menos.
    var statusText = delayed
      ? (S.socket && S.socket.connected ? 'Kickoff pendiente · si no arranca, el resultado se asienta automáticamente' : 'Kickoff pendiente · sin conexión, esperando reconexión')
      : (match.autoRescheduled ? 'Kickoff reprogramado automáticamente · ' : 'Kickoff programado · ') + kickoffTime(match.scheduledKickoffAt);
    if (el['est-preshow-status'].textContent !== statusText) el['est-preshow-status'].textContent = statusText;
    el['est-preshow-timer'].textContent = delayed ? '' : formatPreshowCountdown(remaining);
    if (S.preshowDataMatchId !== match.id || S.preshowDataStandings !== S.standings) {
      renderTeamComparison();
      S.preshowDataMatchId = match.id;
      S.preshowDataStandings = S.standings;
    }
    setShowcaseVisible(!delayed);
    if (!delayed) startShowcaseRotation();
  }

  function updateLobbyMatchKickoff(matchId, kickoffAt, day, block) {
    if (!S.lobby || !Array.isArray(S.lobby.matches)) return;
    var found = S.lobby.matches.find(function (m) { return m.id === matchId; });
    if (found) {
      if (kickoffAt != null && Number.isFinite(Number(kickoffAt))) found.scheduledKickoffAt = Number(kickoffAt);
      if (day != null) found.day = day;
      if (block != null) found.block = block;
    }
    var next = S.lobby.matches
      .filter(function (m) { return m.status === 'scheduled'; })
      .sort(function (a, b) { return a.scheduledKickoffAt - b.scheduledKickoffAt; })[0] || null;
    S.lobby.nextKickoffAt = next ? next.scheduledKickoffAt : null;
    S.countdownTo = S.lobby.nextKickoffAt;
  }

  var STATUS_LABEL = { scheduled: 'Programado', live: 'EN VIVO', halftime: 'Descanso', extra_time: 'Prórroga', shootout: 'Penales', finished: 'Final', settled: 'Final', postponed: 'Pospuesto' };
  function renderLobby(lobby, localRedraw) {
    if (!lobby) return;
    var seasonChanged = S.lobby && lobby.seasonMonth && S.lobby.seasonMonth !== lobby.seasonMonth;
    S.lobby = lobby; S.standings = lobby.standings || []; S.standingsPending = lobby.standingsPending || null; S.countdownTo = lobby.nextKickoffAt;
    if (!localRedraw && lobby.serverNow != null && Number.isFinite(Number(lobby.serverNow))) {
      S.lobbyServerNow = Number(lobby.serverNow);
      S.lobbyReceivedAt = performance.now();
    }
    var list = el['est-match-list']; list.innerHTML = '';
    var matches = lobby.matches || [];
    var selectedMatch = S.currentMatchId && matches.find(function (match) { return match.id === S.currentMatchId; });
    if (!localRedraw && selectedMatch && S.match) {
      if (selectedMatch.autoRescheduled && !S.match.autoRescheduled) {
        S.match.autoRescheduled = true;
        S.markets = {};
        if (S.slip && !S.slip.idemKey) closeSlip();
        renderMarkets();
      }
      if (S.match.status === 'scheduled' && ['live', 'halftime', 'extra_time', 'shootout'].indexOf(selectedMatch.status) >= 0) {
        onStatus({ matchId: S.currentMatchId, code: selectedMatch.status });
      } else {
        S.match.status = selectedMatch.status;
      }
      S.match.scheduledKickoffAt = selectedMatch.scheduledKickoffAt;
      if (selectedMatch.day != null) S.match.day = selectedMatch.day;
      if (selectedMatch.block != null) S.match.block = selectedMatch.block;
    }
    if (!matches.length) { list.innerHTML = '<li class="est-muted">No hay partidos programados hoy.</li>'; }
    matches.forEach(function (m) {
      var li = document.createElement('li');
      var live = ['live', 'halftime', 'extra_time', 'shootout'].indexOf(m.status) >= 0;
      li.className = 'est-match-item' + (live ? ' live' : '') + (m.id === S.currentMatchId ? ' active' : '');
      li.dataset.matchId = m.id;
      li.tabIndex = 0; li.setAttribute('role', 'button');
      li.setAttribute('aria-label', teamFull(m.homeId) + ' contra ' + teamFull(m.awayId) + ', ' + (STATUS_LABEL[m.status] || m.status));
      // El marcador final sale del resultado ASENTADO del partido (home/away), que
      // es el mismo que pinta la ficha, la tabla y el boleto. Antes solo se leía
      // m.result.score, una forma que el servidor no envía, así que los partidos
      // cerrados aparecían sin marcador en la lista.
      var finalScore = m.result && (m.result.score || (m.result.home != null && m.result.away != null))
        ? (m.result.score
          ? Number(m.result.score.home) + '–' + Number(m.result.score.away)
          : Number(m.result.home) + '–' + Number(m.result.away))
        : '';
      var score = finalScore || (m.minute != null ? '' : kickoffTime(m.scheduledKickoffAt));
      li.innerHTML =
        '<div><div class="est-match-teams">' + clubCrestMarkup(m.homeId, 'est-match-crest') + '<span style="color:' + preshowTeamColor(m.homeId) + '">' + esc(teamName(m.homeId)) + '</span> vs ' + clubCrestMarkup(m.awayId, 'est-match-crest') + '<span style="color:' + preshowTeamColor(m.awayId) + '">' + esc(teamName(m.awayId)) + '</span>' + (m.featured ? ' ★' : '') + '</div>' +
        '<div class="est-match-meta">' + esc(blockLabel(m.block)) + ' · J' + m.jornada + '</div></div>' +
        '<div><div class="est-match-score">' + esc(score) + '</div><div class="est-match-status ' + (live ? 'live' : 'scheduled') + '">' + esc(STATUS_LABEL[m.status] || m.status) + (m.minute != null && live ? ' ' + m.minute + "'" : '') + '</div></div>';
      li.addEventListener('click', function () { selectMatch(m.id); });
      li.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectMatch(m.id); } });
      list.appendChild(li);
    });
    renderStandings();
    if (seasonChanged && clubModalOpen()) loadClubModal(clubModalShownId, true);
    if (seasonChanged && $('est-fan-club').value) loadClubProfile($('est-fan-club').value, true);
    renderPreshow(currentServerTime());
  }
  // La zona conserva el formulario montado: cambiar de vista o cerrar no borra el borrador.
  var hubTrigger = null;
  function hubOpen() { var hub = $('est-hub'); return Boolean(hub && !hub.hidden); }
  function setHubView(view) {
    var hub = $('est-hub');
    if (!hub) return;
    if (view !== 'mercado' && !(activeNews && activeNews.daily)) leaveTransfersNews();
    Array.prototype.forEach.call(hub.querySelectorAll('[data-hub-view]'), function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-hub-view') === view));
    });
    Array.prototype.forEach.call(hub.querySelectorAll('[data-hub-panel]'), function (panel) {
      panel.hidden = panel.getAttribute('data-hub-panel') !== view;
    });
  }
  function openHub(trigger) {
    var hub = $('est-hub');
    if (!hub || hubOpen() || dailyNewsOpen()) return;
    hubTrigger = trigger || document.activeElement;
    setHubView('once');
    hub.hidden = false;
    document.body.classList.add('est-hub-open');
    $('est-hub-close').focus();
    refreshFantasy();
  }
  function closeHub() {
    var hub = $('est-hub');
    if (!hubOpen()) return;
    if (!(activeNews && activeNews.daily)) leaveTransfersNews();
    hub.hidden = true;
    document.body.classList.remove('est-hub-open');
    if (hubTrigger && hubTrigger.isConnected) hubTrigger.focus();
    hubTrigger = null;
  }
  function trapHubFocus(event) {
    if (event.key !== 'Tab') return;
    var nodes = $('est-hub').querySelectorAll('button:not([disabled]), select:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
    var list = Array.prototype.filter.call(nodes, function (node) { return !node.closest('[hidden]'); });
    if (!list.length) { event.preventDefault(); $('est-hub').focus(); return; }
    var first = list[0], last = list[list.length - 1], active = document.activeElement;
    if (list.indexOf(active) < 0) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
    else if (event.shiftKey && active === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
  }
  function quinielaResultMarkup(result) {
    if (!result) return '';
    if (result.status === 'cancelled') return '<p class="est-quiniela-result">Jornada ' + Number(result.jornada) + ' aplazada: entradas reembolsadas' + (result.carry > 0 ? ' · acumulado ' + fmt(result.carry) + ' fichas' : '') + '.</p>';
    return '<p class="est-quiniela-result">Jornada ' + Number(result.jornada) + ' liquidada: bote de ' + fmt(result.pot || 0) + ' fichas entre ' + Number(result.winners) + ' acertante(s)' + (result.carry > 0 ? ' · sobrante acumulado ' + fmt(result.carry) + ' fichas' : '') + '.</p>';
  }
  function quinielaTicketMarkup(ticket) {
    if (!ticket) return '';
    var labels = { home: '1', draw: 'X', away: '2' };
    var picks = ticket.picks.map(function (p) { return labels[p.pick] || '?'; }).join(' · ');
    var status = ticket.status === 'won' ? 'acertaste: +' + fmt(ticket.payout) + ' fichas'
      : ticket.status === 'lost' ? 'sin premio'
      : ticket.status === 'refunded' ? 'entrada reembolsada' : 'boleto registrado';
    return '<p class="est-quiniela-ticket">Tu boleto: <b>' + esc(picks) + '</b> — ' + esc(status) + '.</p>';
  }
  function renderQuiniela(list, data) {
    var rows = '<ul class="est-quiniela-matches">' + (data.matches || []).map(function (match) {
      var myPick = data.myTicket ? (data.myTicket.picks.filter(function (p) { return p.matchId === match.id; })[0] || {}).pick : null;
      return '<li data-quiniela-match="' + esc(match.id) + '">' +
        '<span class="est-quiniela-teams">' + clubCrestMarkup(match.homeId, 'est-inline-crest') + esc(teamName(match.homeId)) +
        ' <em>vs</em> ' + clubCrestMarkup(match.awayId, 'est-inline-crest') + esc(teamName(match.awayId)) + '</span>' +
        '<span class="est-quiniela-picks">' + ['home', 'draw', 'away'].map(function (pick) {
          var label = pick === 'home' ? '1' : pick === 'draw' ? 'X' : '2';
          var attrs = ' name="quiniela_' + esc(match.id) + '" value="' + pick + '"' + (myPick === pick ? ' checked' : '') + (data.available ? '' : ' disabled');
          return '<label class="est-quiniela-pick"><input type="radio"' + attrs + '> ' + label + '</label>';
        }).join('') + '</span></li>';
    }).join('') + '</ul>';
    if (!data.matches || !data.matches.length) {
      list.innerHTML = '<p>No hay otra jornada programada en esta temporada.</p>' + quinielaResultMarkup(data.lastResult);
      return;
    }
    var head = '<p class="est-quiniela-head"><b>Jornada ' + Number(data.jornada) + '</b> · entrada ' + fmt(data.entryCost) + ' fichas' +
      (data.carry > 0 ? ' · bote acumulado ' + fmt(data.carry) + ' fichas' : '') +
      (data.closesAt ? ' · cierra al primer saque, ' + esc(kickoffTime(data.closesAt)) : '') + '</p>';
    if (!data.available) {
      list.innerHTML = '<p>Jornada ' + Number(data.jornada) + ' · La inscripción no está disponible.</p>' + rows +
        quinielaTicketMarkup(data.myTicket) + quinielaResultMarkup(data.lastResult);
      return;
    }
    // Jornada abierta: formulario de 8 selecciones 1/X/2.
    list.innerHTML = head + '<form id="est-quiniela-form">' + rows +
      '<button type="submit" id="est-quiniela-submit" disabled>Registrar quiniela (' + fmt(data.entryCost) + ' fichas)</button>' +
      '<p id="est-quiniela-feedback" role="status" aria-live="polite"></p></form>' +
      quinielaTicketMarkup(data.myTicket) + quinielaResultMarkup(data.lastResult);
    var form = list.querySelector('#est-quiniela-form');
    var submit = list.querySelector('#est-quiniela-submit');
    var feedback = list.querySelector('#est-quiniela-feedback');
    function allPicked() {
      return data.matches.every(function (m) { return Boolean(form.querySelector('input[name="quiniela_' + m.id + '"]:checked')); });
    }
    form.addEventListener('change', function () { submit.disabled = !allPicked(); });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!allPicked()) { feedback.textContent = 'Elige 1, X o 2 en los ocho partidos.'; return; }
      var picks = data.matches.map(function (m) {
        return { matchId: m.id, pick: form.querySelector('input[name="quiniela_' + m.id + '"]:checked').value };
      });
      submit.disabled = true;
      feedback.textContent = 'Registrando tu quiniela…';
      S.socket.emit('football:quiniela_enter', { season: data.season, jornada: data.jornada, picks: picks, tos: S.tosVersion }, function (res) {
        if (!res || !res.ok) {
          submit.disabled = !allPicked();
          feedback.textContent = (res && res.error) || 'No se pudo registrar la quiniela.';
          return;
        }
        if (Number.isFinite(Number(res.chips))) { S.chips = Number(res.chips); updateChips(); }
        renderQuiniela(list, res.quiniela || data);
      });
    });
  }
  // --- Casa Montecristo: acciones de clubes, lista de inactivos y carreras ---
  // Una sola lectura por apertura del panel. El precio que se muestra es el mismo
  // que usa el mercado para decidir cuánto puede ofrecer cada club.
  function casaMoney(n) {
    if (n == null || !isFinite(n)) return '—';
    return Math.round(Number(n)).toLocaleString('es-MX') + ' fichas';
  }
  // Sin la palabra «fichas»: la usan las celdas grandes del resumen, donde la
  // unidad ya está en la etiqueta y repetirla duplica el ancho de la cifra.
  function casaNum(n) {
    if (n == null || !isFinite(n)) return '—';
    return Math.round(Number(n)).toLocaleString('es-MX');
  }
  function casaSharesText(n) {
    n = Number(n) || 0;
    return n + (n === 1 ? ' acción' : ' acciones');
  }
  function casaSignedMoney(n) {
    n = Math.round(Number(n) || 0);
    return (n >= 0 ? '+' : '−') + casaMoney(Math.abs(n));
  }
  // Resumen de cartera: cuatro cifras en lugar de una frase corrida. El signo y
  // el color de la última dependen del resultado, así que se marca con
  // `is-up`/`is-down` en vez de escribir «positivo»/«negativo» en el texto.
  function renderCasaKpis(portfolio, chips) {
    var box = $('est-casa-kpis');
    if (!box) return;
    var p = portfolio || {};
    var shares = Number(p.totalShares) || 0;
    var invested = Number(p.invested) || 0;
    var value = Number(p.value) || 0;
    // Sin acciones no hay resultado que mostrar: la resta daría 0 y parecería
    // una ganancia nula, cuando lo que pasa es que aún no hay posición.
    var profit = shares ? value - invested : 0;
    var sign = !shares || profit === 0 ? 'is-flat' : profit > 0 ? 'is-up' : 'is-down';
    var cells = [
      { label: 'En cartera', value: String(shares), unit: shares === 1 ? 'acción' : 'acciones', flat: true },
      { label: 'Invertido', value: casaNum(invested), unit: 'fichas', flat: true },
      { label: 'Valor actual', value: casaNum(value), unit: 'fichas', flat: true },
      { label: 'Resultado', value: shares ? casaSignedMoney(profit) : '—', unit: shares ? '' : 'sin posición', flat: false }
    ];
    box.innerHTML = cells.map(function (cell) {
      var tone = cell.flat ? '' : ' ' + sign;
      return '<li class="est-casa-kpi' + tone + '"><span>' + esc(cell.label) + '</span><b>' + esc(cell.value) + '</b>' +
        (cell.unit ? '<small>' + esc(cell.unit) + '</small>' : '') + '</li>';
    }).join('') + '<li class="est-casa-kpi is-flat est-casa-kpi-saldo"><span>Saldo</span><b>' +
      esc(casaNum(chips)) + '</b><small>fichas</small></li>';
    box.hidden = false;
  }
  function renderCasaMarket(rows, portfolio) {
    var box = $('est-casa-market');
    if (!box) return;
    if (!Array.isArray(rows) || !rows.length) { box.innerHTML = '<p class="est-casa-empty">Sin datos de mercado.</p>'; return; }
    var held = {};
    ((portfolio && portfolio.rows) || []).forEach(function (row) { held[row.clubId] = row.shares; });
    box.innerHTML = '<ul class="est-casa-list">' + rows.map(function (row) {
      var trend = row.direction === 'up' ? '▲' : row.direction === 'down' ? '▼' : '·';
      var trendClass = row.direction === 'up' ? ' up' : row.direction === 'down' ? ' down' : '';
      var change = row.change ? (row.direction === 'up' ? '+' : '−') + Math.round(Math.abs(row.change) * 100) + ' %' : 'sin cambio';
      var mine = held[row.clubId] || 0;
      return '<li class="est-casa-row"><div class="est-casa-row-head"><b>' + esc(row.clubName) + '</b>' +
        '<span class="est-casa-price">' + esc(row.price) + ' <small>fichas</small></span></div>' +
        '<dl class="est-casa-facts"><div><dt>Variación</dt><dd><span class="est-casa-trend' + trendClass + '">' + trend + ' ' + esc(change) + '</span></dd></div>' +
        '<div><dt>Presupuesto</dt><dd>' + esc(row.budget) + ' M</dd></div>' +
        '<div><dt>Tu posición</dt><dd>' + esc(casaSharesText(mine)) + '</dd></div></dl>' +
        '<div class="est-casa-actions"><button type="button" data-casa-buy="' + esc(row.clubId) + '">Comprar</button>' +
        '<button type="button" data-casa-sell="' + esc(row.clubId) + '">Vender</button></div></li>';
    }).join('') + '</ul>';
    Array.prototype.forEach.call(box.querySelectorAll('[data-casa-buy]'), function (button) {
      button.addEventListener('click', function () { tradeCasa(button.getAttribute('data-casa-buy'), 'buy'); });
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-casa-sell]'), function (button) {
      button.addEventListener('click', function () { tradeCasa(button.getAttribute('data-casa-sell'), 'sell'); });
    });
  }
  // Cartera: cada posición es una ficha con cabecera (club + acciones), tres
  // cifras etiquetadas y el resultado como pastilla verde/roja. Antes todo iba
  // en una sola línea de texto separada por puntos, que era ilegible en móvil.
  function renderCasaPortfolio(portfolio) {
    var box = $('est-casa-portfolio'), total = $('est-casa-total');
    if (!box) return;
    if (total) total.textContent = casaSharesText(portfolio ? portfolio.totalShares : 0);
    var rows = (portfolio && portfolio.rows) || [];
    if (!rows.length) {
      box.innerHTML = '<p class="est-casa-empty">Aún no tienes acciones. Compra una y podrás seguir su precio cada temporada.</p>';
      return;
    }
    box.innerHTML = rows.map(function (row) {
      var profit = Math.round(Number(row.profit) || 0);
      var up = profit >= 0;
      return '<article class="est-casa-holding"><header><b>' + esc(row.clubName) + '</b>' +
        '<span class="est-casa-holding-shares">' + esc(casaSharesText(row.shares)) + '</span></header>' +
        '<div class="est-casa-holding-nums"><div><span>Precio medio</span><b>' + esc(casaNum(row.averageCost)) + '</b><small>fichas</small></div>' +
        '<div><span>Valor</span><b>' + esc(casaNum(row.value)) + '</b><small>fichas</small></div>' +
        '<div><span>Resultado</span><b>' + esc(casaSignedMoney(profit)) + '</b></div></div>' +
        '<span class="est-casa-pill ' + (up ? 'is-up' : 'is-down') + '"><span aria-hidden="true">' + (up ? '▲' : '▼') + '</span> ' +
        (up ? 'En positivo' : 'En negativo') + '</span></article>';
    }).join('');
  }
  function renderCasaFreeAgents(freeAgents) {
    var box = $('est-casa-free-agents');
    if (!box) return;
    var players = (freeAgents && freeAgents.players) || [];
    var coaches = (freeAgents && freeAgents.coaches) || [];
    if (!players.length && !coaches.length) { box.innerHTML = '<p class="est-casa-empty">La lista está vacía: no hay futbolistas ni DT sin club.</p>'; return; }
    var html = '';
    if (players.length) {
      html += '<h4 class="est-casa-sub">Futbolistas libres <span>' + players.length + '</span></h4><ul class="est-casa-list">' +
        players.map(function (player) {
          return '<li class="est-casa-row"><div class="est-casa-row-head"><b>' + esc(player.name) + '</b><span>' + esc(player.pos) + '</span></div>' +
            '<p class="est-casa-meta">' + (player.age ? esc(player.age) + ' años · ' : '') +
            (player.wonderkid ? '⭐ Promesa de la temporada · ' : '') +
            (player.releasedFrom ? 'liberado por ' + esc(player.releasedFrom) : 'sin club') + '</p></li>';
        }).join('') + '</ul>';
    }
    if (coaches.length) {
      html += '<h4 class="est-casa-sub">DT sin banquillo <span>' + coaches.length + '</span></h4><ul class="est-casa-list">' +
        coaches.map(function (coach) {
          return '<li class="est-casa-row"><div class="est-casa-row-head"><b>' + esc(coach.name) + '</b><span>' + esc(coach.preferredFormation) + '</span></div>' +
            '<p class="est-casa-meta">' + esc(coach.style) + ' · ' + esc(coach.marketFocus) +
            (coach.lastClubName ? ' · salió de ' + esc(coach.lastClubName) : '') +
            (coach.cost ? ' · ' + esc(casaMoney(coach.cost)) : '') + '</p></li>';
        }).join('') + '</ul>';
    }
    box.innerHTML = html;
  }
  function renderCasaCareers(data) {
    var box = $('est-casa-careers'), season = $('est-casa-season');
    if (!box) return;
    if (season) season.textContent = data && data.seasonMonth ? data.seasonMonth : 'TEMPORADA';
    if (!data) { box.innerHTML = '<p class="est-casa-empty">Sin novedades de carrera esta temporada.</p>'; return; }
    var parts = [];
    if (data.wonderkid) {
      parts.push('<div class="est-casa-highlight"><span>⭐</span><div><b>La promesa del año: ' + esc(data.wonderkid.name) + '</b>' +
        '<p>' + esc(data.wonderkid.pos) + ' · ' + esc(data.wonderkid.age) + ' años · entra libre al mercado y los clubes pujan por él.</p></div></div>');
    }
    if ((data.retirements || []).length) {
      parts.push('<h4 class="est-casa-sub">Se retiran</h4><ul class="est-casa-list">' + data.retirements.map(function (item) {
        var legacy = item.legacy ? (item.legacy.appearances + ' PJ · ' + item.legacy.goals + ' goles') : '';
        return '<li class="est-casa-row"><div class="est-casa-row-head"><b>' + esc(item.name) + '</b><span>' + esc(item.age) + ' años</span></div>' +
          '<p class="est-casa-meta">' + esc(item.clubName) + (legacy ? ' · ' + esc(legacy) : '') + '</p></li>';
      }).join('') + '</ul>');
    }
    if ((data.debuts || []).length) {
      parts.push('<h4 class="est-casa-sub">Suben de la cantera</h4><ul class="est-casa-list">' + data.debuts.map(function (item) {
        return '<li class="est-casa-row"><div class="est-casa-row-head"><b>' + esc(item.name) + '</b><span>#' + esc(item.number) + ' ' + esc(item.position) + '</span></div>' +
          '<p class="est-casa-meta">' + esc(item.clubName) + (item.replaces ? ' · plaza de ' + esc(item.replaces) : '') + '</p></li>';
      }).join('') + '</ul>');
    }
    box.innerHTML = parts.length ? parts.join('') : '<p class="est-casa-empty">Sin novedades de carrera esta temporada.</p>';
  }
  function tradeCasa(clubId, side) {
    var feedback = $('est-casa-feedback');
    if (!S.socket || !S.socket.connected) { if (feedback) feedback.textContent = 'Conéctate para operar.'; return; }
    var raw = window.prompt(side === 'buy' ? '¿Cuántas acciones compras?' : '¿Cuántas acciones vendes?', '1');
    if (raw == null) return;
    var shares = Math.floor(Number(raw));
    if (!shares || shares < 1) { if (feedback) feedback.textContent = 'Cantidad no válida.'; return; }
    if (feedback) feedback.textContent = 'Operando…';
    S.socket.emit('football:club_shares_trade', { side: side, clubId: clubId, shares: shares }, function (res) {
      if (!res || !res.ok) { if (feedback) feedback.textContent = (res && res.error) || 'No se pudo completar la operación.'; return; }
      if (feedback) feedback.textContent = (side === 'buy' ? 'Compraste ' : 'Vendiste ') + shares +
        (shares === 1 ? ' acción.' : ' acciones.') + ' Cartera: ' + casaSharesText(res.portfolio.totalShares) + '.';
      renderCasaPortfolio(res.portfolio);
      refreshCasa(true);
    });
  }
  function refreshCasa(keepFeedback) {
    var feedback = $('est-casa-feedback');
    var market = $('est-casa-market');
    var freeBox = $('est-casa-free-agents'), careersBox = $('est-casa-careers');
    if (!market) return;
    if (!S.socket || !S.socket.connected) {
      ['est-casa-market', 'est-casa-portfolio', 'est-casa-free-agents', 'est-casa-careers'].forEach(function (id) {
        var el = $(id); if (el) el.textContent = 'Conéctate para consultar la Casa Montecristo.';
      });
      return;
    }
    if (!keepFeedback && feedback) feedback.textContent = '';
    if (market) market.textContent = 'Consultando precios…';
    S.socket.emit('football:club_shares_get', {}, function (res) {
      if (!res || !res.ok || !res.market) {
        if (market) market.textContent = (res && res.error) || 'No se pudo consultar la Casa.';
        return;
      }
      var summary = $('est-casa-summary');
      if (summary) {
        // La frase se queda corta a propósito: las cifras ya están en las celdas
        // de abajo, así no se leen dos veces los mismos números.
        summary.textContent = res.portfolio && res.portfolio.totalShares
          ? 'Tu cartera está al día con el precio de esta temporada.'
          : 'Opera en el parqué para abrir tu cartera.';
      }
      renderCasaKpis(res.portfolio, res.chips);
      renderCasaMarket(res.market.clubs, res.portfolio);
      renderCasaPortfolio(res.portfolio);
    });
    if (freeBox) {
      freeBox.textContent = 'Consultando la lista…';
      S.socket.emit('football:free_agents_get', {}, function (res) {
        renderCasaFreeAgents(res && res.ok ? res.freeAgents : null);
      });
    }
    if (careersBox) {
      careersBox.textContent = 'Consultando carreras…';
      S.socket.emit('football:careers_get', {}, function (res) {
        renderCasaCareers(res && res.ok ? res : null);
      });
    }
  }

  // Última señal de quiniela recibida: evita refrescar el panel cuando el aviso
  // repite lo que ya se ve (el servidor difunde una señal por cada boleto).
  var lastQuinielaSignal = null;
  function signalChanged(signal) {
    if (!signal || typeof signal !== 'object') return false;
    var key = [signal.season, signal.jornada, signal.closesAt, signal.carry].join('|');
    if (key === lastQuinielaSignal) return false;
    lastQuinielaSignal = key;
    return true;
  }

  function refreshQuiniela() {
    var list = $('est-quiniela-list');
    if (!list) return;
    if (!S.socket || !S.socket.connected) { list.textContent = 'Conéctate para consultar la jornada.'; return; }
    list.textContent = 'Consultando la próxima jornada…';
    S.socket.emit('football:quiniela_get', {}, function (res) {
      if (!res || !res.ok || !res.quiniela) { list.textContent = res && res.error || 'No se pudo consultar la jornada.'; return; }
      renderQuiniela(list, res.quiniela);
    });
  }
  // Conferencia de prensa del mercado: los acuerdos de la temporada con el valor
  // de cada jugador. La valoración viene del servidor (atributos del jugador), no
  // se calcula aquí: dos fórmulas distintas acabarían mostrando dos precios.
  function transferValueLabel(value) {
    var n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return '—';
    return n.toFixed(1).replace('.', ',') + ' M';
  }
  // Retratos del podio cuando existen; los demás son ilustraciones deterministas
  // (no fotografías) basadas en el id estable, incluso después de un fichaje.
  var transferPodiumIds = [
    'alm_09', 'alm_17', 'amb_09', 'amb_17', 'crv_09', 'crv_17', 'est_09', 'est_17',
    'frr_09', 'frr_17', 'hlc_09', 'hlc_17', 'irn_09', 'irn_17', 'klv_09', 'klv_17',
    'nvl_09', 'nvl_17', 'prg_09', 'prg_17', 'sol_09', 'sol_17', 'tlb_09', 'tlb_17',
    'vlm_09', 'vlm_17', 'vng_09', 'vng_17', 'vrd_09', 'vrd_17', 'vtr_09', 'vtr_17'
  ];
  function transferAvatarUrl(move) {
    var id = String(move.playerId || '');
    if (transferPodiumIds.indexOf(id) >= 0) return ballonDorAvatarUrl(move);
    var seed = 2166136261;
    String(id || move.playerName || 'jugador').split('').forEach(function (c) { seed = Math.imul(seed ^ c.charCodeAt(0), 16777619) >>> 0; });
    var skins = ['#e5a87f', '#c7875f', '#9d654b', '#714735', '#f0c09c'];
    var hairs = ['#25201d', '#44291e', '#161e1d', '#765037', '#30262b'];
    var shirts = ['#275950', '#385477', '#6a3d4c', '#635633', '#304d43'];
    var skin = skins[seed % skins.length], hair = hairs[(seed >>> 4) % hairs.length], shirt = shirts[(seed >>> 8) % shirts.length];
    var hairPath = (seed & 1) ? 'M46 58 Q45 18 80 19 Q116 19 114 58 Q104 42 96 43 Q73 51 46 58Z' : 'M45 58 Q42 21 79 20 Q118 19 115 59 L105 46 Q86 35 58 48Z';
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><rect width="160" height="160" rx="20" fill="#162e2b"/><circle cx="80" cy="80" r="68" fill="' + shirt + '" opacity=".48"/><path d="M20 160 Q27 112 62 108 L98 108 Q133 112 140 160" fill="' + shirt + '"/><path d="M65 101 L65 119 Q80 132 95 119 L95 101" fill="' + skin + '"/><ellipse cx="80" cy="69" rx="35" ry="43" fill="' + skin + '"/><path d="' + hairPath + '" fill="' + hair + '"/><path d="M59 68h9 M92 68h9" stroke="' + hair + '" stroke-width="3" stroke-linecap="round"/><circle cx="64" cy="74" r="2.5" fill="#241d1a"/><circle cx="96" cy="74" r="2.5" fill="#241d1a"/><path d="M72 91 Q80 96 88 91" fill="none" stroke="#704439" stroke-width="2" stroke-linecap="round"/><path d="M65 119 L80 133 L95 119" fill="none" stroke="#e4c27f" stroke-width="2"/></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  function transferPortrait(move, extraClass) {
    return '<img class="est-transfer-portrait ' + (extraClass || '') + '" src="' + esc(transferAvatarUrl(move)) + '" alt="" aria-hidden="true" width="112" height="112">';
  }
  function transferRoute(move) {
    return '<div class="est-transfer-route"><span class="est-transfer-club">' + clubCrestMarkup(move.fromId, 'est-inline-crest') + '<span><small>SALE DE</small><b>' + esc(teamName(move.fromId)) + '</b></span></span>' +
      '<span class="est-transfer-arrow" aria-label="a">→</span><span class="est-transfer-club">' + clubCrestMarkup(move.toId, 'est-inline-crest') + '<span><small>LLEGA A</small><b>' + esc(teamName(move.toId)) + '</b></span></span></div>';
  }
  function renderClubNewsBoard(clubNews, seasonMonth, withReplay) {
    if (!Array.isArray(clubNews) || !clubNews.length) return '';
    return '<section class="est-club-news-board" aria-label="Anuncios oficiales de clubes en MonteCristo News">' +
      '<div class="est-market-heading est-club-news-heading"><div><p class="est-market-eyebrow">BOLETÍN DE CLUBES / ' + esc(seasonMonth || 'TEMPORADA') + '</p>' +
      '<h3>MonteCristo News · Clubes <span>' + clubNews.length + '</span></h3>' +
      '<p>Contrataciones y despidos de DT, pizarras tácticas y actualidad verificada de los clubes.</p></div>' +
      (withReplay ? '<button type="button" class="est-market-replay">▶ Ver conferencia</button>' : '') +
      '</div><div class="est-club-news-grid">' +
      clubNews.map(function (item) {
        return '<article class="est-club-news-card" data-news-type="' + esc(item.type || 'club') + '">' +
          '<div class="est-club-news-top">' + clubCrestMarkup(item.clubId, 'est-club-news-crest') +
          '<div class="est-club-news-meta"><span class="est-transfer-tag">' + esc(item.badge || 'MONTECRISTO NEWS') + '</span>' +
          '<h4>' + esc(item.headline || teamName(item.clubId)) + '</h4>' +
          (item.subtitle ? '<small>' + esc(item.subtitle) + '</small>' : '') +
          '</div></div><p class="est-club-news-summary">' + esc(item.summary || '') + '</p></article>';
      }).join('') + '</div></section>';
  }
  function renderTransfersList(list, market) {
    var clubNews = Array.isArray(market.clubNews) ? market.clubNews : [];
    if (market.status === 'scheduled') {
      list.innerHTML = renderClubNewsBoard(clubNews, market.seasonMonth, clubNews.length > 0) +
        '<div class="est-market-empty"><span>◷</span><h3>La ventana aún no abre</h3><p>Los traspasos se anunciarán el día 15 de este mes.</p></div>';
      var schedReplay = list.querySelector('.est-market-replay');
      if (schedReplay) schedReplay.addEventListener('click', function () { renderTransfersNews(list, market); });
      return;
    }
    var hasMoves = Array.isArray(market.moves) && market.moves.length > 0;
    if (!hasMoves && !clubNews.length) {
      list.innerHTML = '<div class="est-market-empty"><span>⇄</span><h3>Sin movimientos por ahora</h3><p>No hay acuerdos disponibles para esta temporada.</p></div>';
      return;
    }
    var stage = market.status === 'effective'
      ? 'Acuerdos en vigor desde la temporada ' + (market.effectiveSeason || '—') + '.'
      : 'Acuerdos anunciados; se hacen efectivos en la temporada ' + (market.effectiveSeason || '—') + '.';
    var movesHtml = hasMoves
      ? '<div class="est-market-heading"><div><p class="est-market-eyebrow">EL TABLERO / ' + esc(market.seasonMonth || 'TEMPORADA') + '</p><h3>Fichajes confirmados <span>' + market.moves.length + '</span></h3><p>' + esc(stage) + '</p></div>' +
        '<button type="button" class="est-market-replay">▶ Ver conferencia</button></div>' +
        '<ul class="est-transfer-list">' + market.moves.map(function (move, index) {
          var coachNote = move.managerName ? ' · Pedido DT ' + move.managerName : '';
          return '<li><div class="est-transfer-card-top"><div class="est-transfer-portrait-wrap">' + transferPortrait(move) + '<span class="est-transfer-number">' + String(index + 1).padStart(2, '0') + '</span></div>' +
            '<div class="est-transfer-player"><span class="est-transfer-tag">TRASPASO CONFIRMADO</span><b>' + esc(move.playerName || 'Jugador') + '</b><small>' + esc((move.position || 'JUGADOR') + coachNote) + '</small></div></div>' +
            transferRoute(move) + '<p class="est-transfer-reason">' + esc(move.signingReason || ('Pedido del DT ' + (move.managerName || 'del club'))) + '</p>' +
            '<div class="est-transfer-card-footer"><span class="est-transfer-value">Valoración ' + esc(transferValueLabel(move.playerValue)) + '</span><span>' + esc(move.tacticalNeed ? String(move.tacticalNeed).toUpperCase() : 'FICHAS · ESTIMADA') + '</span></div></li>';
        }).join('') + '</ul><p class="est-market-footnote">✦ Retratos ilustrados · Compras solicitadas por cada DT · Valoraciones en millones de fichas virtuales</p>'
      : '';
    list.innerHTML = movesHtml + renderClubNewsBoard(clubNews, market.seasonMonth, !hasMoves);
    var replayBtn = list.querySelector('.est-market-replay');
    if (replayBtn) replayBtn.addEventListener('click', function () { renderTransfersNews(list, market); });
  }
  function transfersNewsScript(market) {
    var moves = Array.isArray(market.moves) ? market.moves : [];
    var clubNews = Array.isArray(market.clubNews) ? market.clubNews : [];
    var intro = moves.length
      ? 'Bienvenidos a MonteCristo News. Estas son las noticias de los clubes y del mercado de traspasos de la temporada ' + (market.seasonMonth || '') + '.'
      : 'Bienvenidos a MonteCristo News. Estos son los anuncios oficiales de los clubes en la temporada ' + (market.seasonMonth || '') + '.';
    var lines = [{ role: 'narrador', text: intro }];
    moves.forEach(function (move, index) {
      var value = Number(move.playerValue);
      var spokenValue = Number.isFinite(value) && value > 0 ? value.toFixed(1).replace('.', ',') + ' millones de fichas' : 'no disponible';
      var coachTail = move.managerName ? ' Fichaje solicitado por el director técnico ' + move.managerName + '.' : '';
      lines.push({ role: index % 2 ? 'analista' : 'narrador', move: move, text: String(move.playerName || 'Jugador') + (move.position ? ', ' + move.position : '') + ', deja ' + teamName(move.fromId) +
        ' y firma por ' + teamName(move.toId) + '. Valoración de mercado: ' + spokenValue + '.' + coachTail });
    });
    clubNews.forEach(function (item, index) {
      var role = (moves.length + index) % 2 ? 'analista' : 'narrador';
      lines.push({ role: role, news: item, text: String(item.spoken || item.summary || item.headline || '') });
    });
    if (moves.length) {
      lines.push({ role: 'analista', text: market.status === 'effective' ? 'Los fichajes ya están en vigor desde la temporada ' + (market.effectiveSeason || '') + '.' : 'Los acuerdos se harán efectivos en la temporada ' + (market.effectiveSeason || '') + '.' });
    }
    lines.push({ role: 'narrador', text: 'La valoración es informativa: no altera partidos, cuotas, apuestas ni premios. Esto fue MonteCristo News.' });
    return lines;
  }
  var newsSpeech = { enabled: false, active: false, token: 0 };
  var newsTimers = [];
  var activeNews = null;
  function stopNewsPlayback() {
    newsTimers.forEach(clearTimeout); newsTimers = [];
    newsSpeech.token++;
    var wasActive = newsSpeech.active;
    newsSpeech.active = false;
    if (wasActive && window.speechSynthesis && typeof window.speechSynthesis.cancel === 'function') {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
  }
  function clearNewsTimers() {
    stopNewsPlayback();
    var wasEnabled = newsSpeech.enabled;
    newsSpeech.enabled = false;
    setCommentaryMusicDuck(false);
    if (wasEnabled) runNextCommentaryTurn();
  }
  function dailyNewsOpen() { return Boolean(el['est-daily-news'] && !el['est-daily-news'].hidden); }
  function leaveTransfersNews() {
    if (!activeNews) return;
    var current = activeNews;
    activeNews = null;
    clearNewsTimers();
    if (current.daily) {
      el['est-daily-news'].hidden = true;
      el['est-daily-news-content'].innerHTML = '';
      document.body.classList.remove('est-daily-news-open');
      var focus = current.focus;
      if (focus && focus.isConnected) focus.focus();
      else if (el['est-daily-news-open']) el['est-daily-news-open'].focus();
    } else if (current.list.isConnected) renderTransfersList(current.list, current.market);
  }
  function pauseNews() {
    if (!activeNews || activeNews.paused) return;
    activeNews.paused = true;
    activeNews.index = Math.max(0, activeNews.index - 1);
    stopNewsPlayback();
    activeNews.pauseButton.textContent = '▶ Reanudar';
    activeNews.status.textContent = 'Transmisión en pausa. Puedes reanudar o leer el boletín completo.';
  }
  // Una sola escena para la conferencia mensual y el noticiero diario. La voz
  // empieza únicamente por gesto; los subtítulos funcionan sin Web Speech.
  function renderNewsBroadcast(container, options) {
    clearNewsTimers();
    var edition = options.edition || null, market = options.market || null;
    var lines = edition ? edition.script : transfersNewsScript(market);
    var state = { list: container, market: market, edition: edition, daily: Boolean(options.daily),
      focus: document.activeElement, index: 0, paused: false };
    activeNews = state;
    container.innerHTML = '';
    var overlay = document.createElement('div');
    overlay.className = 'est-news';
    var editionLabel = edition ? 'EDICIÓN · ' + esc(edition.day) : 'CONFERENCIA DE PRENSA';
    overlay.innerHTML =
      '<div class="est-news-bumper"><span class="est-news-bumper-label">UNA PRODUCCIÓN DEL ESTADIO</span><div class="est-news-logo">MONTECRISTO <em>NEWS</em></div><div class="est-news-tuning">SINTONIZANDO CANAL…</div></div>' +
      '<div class="est-news-studio" hidden><div class="est-news-header"><span class="est-news-live">' + (edition && edition.mode === 'return' ? '● EDICIÓN DE REGRESO' : '● ' + editionLabel) + '</span><span class="est-news-channel">MONTECRISTO <b>NEWS</b></span></div>' +
      '<div class="est-news-screen"><div class="est-news-feature"><div class="est-news-feature-art"><span>⇄</span></div><div><p class="est-news-kicker">' + editionLabel + '</p><h3 class="est-news-headline">' + esc(edition ? edition.headline : 'El mercado está en marcha') + '</h3><div class="est-news-route">' + esc(edition ? edition.summary : 'La actualidad de los traspasos') + '</div></div></div>' +
      '<div class="est-news-lines" aria-live="polite" aria-atomic="true"></div></div>' +
      '<div class="est-news-lower"><span class="est-news-narrador">NARRADOR</span><span class="est-news-ticker">Bienvenidos a MonteCristo News</span></div></div>' +
      '<div class="est-news-progress" role="progressbar" aria-label="Progreso del noticiero" aria-valuemin="0" aria-valuemax="' + lines.length + '" aria-valuenow="0"><span></span></div>' +
      '<div class="est-news-controls"><button type="button" class="est-news-voice" aria-pressed="false">▶ Escuchar ' + (edition ? 'noticiero' : 'conferencia') + '</button><button type="button" class="est-news-pause">Ⅱ Pausar</button><button type="button" class="est-news-replay">↻ Reiniciar</button><button type="button" class="est-news-skip">' + (edition ? 'Entrar al Estadio →' : 'Ver fichajes →') + '</button></div>' +
      '<p class="est-news-audio-status" role="status">Subtítulos activos. Pulsa escuchar para activar las voces.</p>' +
      '<details class="est-news-transcript"><summary>Leer el boletín completo</summary><ol>' + lines.map(function (line) { return '<li><b>' + (line.role === 'analista' ? 'Analista' : 'Narrador') + ':</b> ' + esc(line.text) + '</li>'; }).join('') + '</ol>' +
      (edition ? '<p>Edición guardada el ' + esc(newsDate(edition.generatedAt)) + ' · horario del Estadio (' + esc(edition.timeZone) + '). Es un corte informativo, no una retransmisión en directo. Los datos posteriores están en el Estadio.</p>' : '') + '</details>';
    container.appendChild(overlay);
    var bumper = overlay.querySelector('.est-news-bumper'), studio = overlay.querySelector('.est-news-studio');
    var ticker = overlay.querySelector('.est-news-ticker'), linesBox = overlay.querySelector('.est-news-lines');
    var featureArt = overlay.querySelector('.est-news-feature-art'), headline = overlay.querySelector('.est-news-headline');
    var kicker = overlay.querySelector('.est-news-kicker'), route = overlay.querySelector('.est-news-route');
    var speaker = overlay.querySelector('.est-news-narrador'), voiceButton = overlay.querySelector('.est-news-voice');
    var status = overlay.querySelector('.est-news-audio-status'), pauseButton = overlay.querySelector('.est-news-pause');
    var progress = overlay.querySelector('.est-news-progress');
    state.pauseButton = pauseButton; state.status = status;
    function alive() {
      if (!overlay.isConnected || activeNews !== state) return false;
      return state.daily ? dailyNewsOpen() : hubOpen() && !overlay.closest('[data-hub-panel]').hidden;
    }
    function later(fn, ms) { newsTimers.push(setTimeout(fn, ms)); }
    function finish() { if (alive()) leaveTransfersNews(); }
    function showNext() {
      if (!alive()) { leaveTransfersNews(); return; }
      if (state.paused) return;
      if (state.index >= lines.length) { later(finish, 2800); return; }
      var line = lines[state.index++];
      var item = edition && edition.items.find(function (candidate) { return candidate.id === line.itemId; });
      speaker.textContent = line.role === 'analista' ? 'ANALISTA' : 'NARRADOR';
      ticker.textContent = line.text; linesBox.textContent = line.text;
      progress.setAttribute('aria-valuenow', String(state.index));
      progress.firstElementChild.style.width = (state.index / lines.length * 100) + '%';
      if (line.move) {
        kicker.textContent = 'MERCADO DE FICHAJES · ' + (market.seasonMonth || '');
        featureArt.innerHTML = transferPortrait(line.move, 'est-news-portrait');
        headline.textContent = line.move.playerName || 'Nuevo fichaje';
        route.innerHTML = transferRoute(line.move) + '<span class="est-news-value">VALORACIÓN ' + esc(transferValueLabel(line.move.playerValue)) + (line.move.managerName ? ' · PEDIDO DT ' + esc(line.move.managerName) : '') + '</span>';
      } else if (item) {
        kicker.textContent = item.badge || 'BOLETÍN DEL DÍA';
        featureArt.innerHTML = item.clubId ? clubCrestMarkup(item.clubId, 'est-news-club-crest') : '<span>' + (item.type === 'match_result' ? '⚽' : '▤') + '</span>';
        headline.textContent = item.headline;
        route.textContent = item.subtitle || item.summary;
      } else if (line.news) {
        kicker.textContent = line.news.badge || 'BOLETÍN DE CLUBES';
        featureArt.innerHTML = clubCrestMarkup(line.news.clubId, 'est-news-club-crest');
        headline.textContent = line.news.headline || teamName(line.news.clubId);
        route.textContent = line.news.subtitle || line.news.summary || '';
      } else {
        kicker.textContent = editionLabel;
        featureArt.innerHTML = '<span>▤</span>';
        headline.textContent = state.index === 1 ? 'MonteCristo News' : 'Hasta la próxima edición';
        route.textContent = edition ? edition.summary : 'Actualidad oficial de clubes y traspasos';
      }
      if (!newsSpeech.enabled) { later(showNext, Math.max(3600, line.text.length * 65)); return; }
      var token = newsSpeech.token, utterance;
      try { utterance = new window.SpeechSynthesisUtterance(line.text); } catch (_) { voiceFailed(); return; }
      var voice = commentarySpeech.voices[line.role];
      utterance.lang = voice && voice.lang || 'es-MX';
      utterance.rate = commentaryVoiceRate(line.role, voice); utterance.pitch = commentaryVoicePitch(line.role, voice);
      if (voice) utterance.voice = voice;
      newsSpeech.active = true;
      var settled = false;
      var watchdog = setTimeout(function () { if (!settled && token === newsSpeech.token) voiceFailed(); }, Math.max(10000, line.text.length * 180));
      newsTimers.push(watchdog);
      utterance.onend = function () {
        if (settled || token !== newsSpeech.token) return;
        settled = true; clearTimeout(watchdog); newsSpeech.active = false; later(showNext, 250);
      };
      utterance.onerror = function () { if (!settled && token === newsSpeech.token) { settled = true; clearTimeout(watchdog); voiceFailed(); } };
      try { window.speechSynthesis.speak(utterance); } catch (_) { clearTimeout(watchdog); voiceFailed(); }
    }
    function voiceFailed() {
      stopNewsPlayback(); newsSpeech.enabled = false;
      voiceButton.textContent = '▶ Reintentar voces'; voiceButton.setAttribute('aria-pressed', 'false');
      status.textContent = 'No se pudo reproducir la voz. Puedes continuar con subtítulos o reintentar.';
      later(showNext, 1500);
    }
    voiceButton.disabled = !commentarySpeechSupported();
    if (voiceButton.disabled) status.textContent = 'Este navegador no ofrece voces. El noticiero completo está disponible con subtítulos.';
    voiceButton.addEventListener('click', function () {
      if (newsSpeech.enabled) {
        stopNewsPlayback(); newsSpeech.enabled = false;
        voiceButton.textContent = '▶ Escuchar desde el inicio'; voiceButton.setAttribute('aria-pressed', 'false');
        status.textContent = 'Voces desactivadas. Continúa con subtítulos.';
        if (!state.paused) later(showNext, 1500);
        return;
      }
      stopNewsPlayback(); cancelCommentarySpeech(); refreshCommentaryVoices();
      newsSpeech.enabled = true; state.paused = false; pauseButton.textContent = 'Ⅱ Pausar';
      voiceButton.textContent = '◼ Silenciar voces'; voiceButton.setAttribute('aria-pressed', 'true');
      status.textContent = 'Voces activas · narrador y analista por turnos.';
      bumper.hidden = true; studio.hidden = false; state.index = 0;
      setCommentaryMusicDuck(true);
      try { window.speechSynthesis.resume(); } catch (_) {}
      showNext();
    });
    pauseButton.addEventListener('click', function () {
      if (!state.paused) { pauseNews(); return; }
      state.paused = false; pauseButton.textContent = 'Ⅱ Pausar';
      status.textContent = newsSpeech.enabled ? 'Voces activas · se repite la pieza en curso.' : 'Subtítulos activos.';
      showNext();
    });
    overlay.querySelector('.est-news-replay').addEventListener('click', function () {
      stopNewsPlayback(); state.index = 0; state.paused = false; pauseButton.textContent = 'Ⅱ Pausar';
      bumper.hidden = true; studio.hidden = false; showNext();
    });
    overlay.querySelector('.est-news-skip').addEventListener('click', finish);
    setCommentaryMusicDuck(true);
    later(function () { if (!alive()) { leaveTransfersNews(); return; } bumper.hidden = true; studio.hidden = false; showNext(); }, reduced.matches ? 0 : 1900);
  }
  function renderTransfersNews(list, market) { renderNewsBroadcast(list, { market: market }); }
  function newsDate(at) {
    try { return new Date(at).toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short', timeZone: CASINO_TIME_ZONE }); }
    catch (_) { return 'fecha registrada por el servidor'; }
  }
  function updateDailyNewsLabels() {
    var edition = S.dailyNewsEdition;
    var label = edition ? '▶ ' + (edition.mode === 'return' ? 'Ver edición de regreso' : 'Ver noticiero de hoy') : '▶ Consultar noticiero';
    [el['est-daily-news-open'], el['est-market-daily-replay']].forEach(function (button) { if (button) button.textContent = label; });
    if (edition) el['est-daily-news-status'].textContent = 'Edición del ' + edition.day + ' · ' + (edition.mode === 'return' ? 'Resumen verificado tras la recuperación.' : 'Disponible para repetición durante todo el día.');
  }
  function dailyNewsSafe() {
    return !IS_BDO_DEDICATED_PAGE && !document.hidden && tosAccepted() && !dailyNewsOpen()
      && !hubOpen() && !ledgerOpen() && !S.slip && !S.submitting
      && (!S.match || ['live', 'halftime', 'extra_time', 'shootout'].indexOf(S.match.status) < 0)
      && (!$('est-enter') || $('est-enter').hidden)
      && el['est-tos'].hidden && el['est-bdo-opening'].hidden && el['est-bdo-ceremony'].hidden;
  }
  function dailyNewsLocalKey(edition) { return 'montecristo-news-daily:' + S.profile.id + ':' + edition.day; }
  function dailyNewsLocalSeen(edition) {
    try { return localStorage.getItem(dailyNewsLocalKey(edition)) === 'presented'; } catch (_) { return false; }
  }
  function showDailyNews(edition, reserved) {
    if (!edition || dailyNewsOpen()) return;
    if (hubOpen()) closeHub();
    if (ledgerOpen()) closeLedger();
    cancelCommentarySpeech();
    el['est-daily-news'].hidden = false;
    document.body.classList.add('est-daily-news-open');
    S.dailyNewsShown[S.profile.id + ':' + edition.day] = true;
    try { localStorage.setItem(dailyNewsLocalKey(edition), 'presented'); } catch (_) {}
    renderNewsBroadcast(el['est-daily-news-content'], { edition: edition, daily: true });
    el['est-daily-news-close'].focus();
    if (reserved && S.socket) {
      S.socket.emit('football:daily_news_ack', { editionId: edition.id }, function (res) {
        if (!res || !res.ok) el['est-daily-news-status'].textContent = 'Edición presentada. Si se interrumpe la conexión, puedes repetirla aquí.';
      });
    }
  }
  function checkDailyNews(automatic) {
    if (!S.socket || !S.socket.connected || !S.profile || S.dailyNewsBusy || !tosAccepted() || IS_BDO_DEDICATED_PAGE) return;
    if (automatic && !dailyNewsSafe()) return;
    var seq = ++S.dailyNewsSeq, profileId = S.profile.id;
    S.dailyNewsBusy = true;
    S.socket.emit('football:daily_news_get', {}, function (res) {
      S.dailyNewsBusy = false;
      if (seq !== S.dailyNewsSeq || !S.profile || S.profile.id !== profileId) return;
      if (!res || !res.ok || res.status === 'disabled') {
        S.dailyNewsPending = false;
        el['est-daily-news-status'].textContent = res && res.status === 'disabled' ? 'El noticiero diario está desactivado.' : 'No se pudo consultar la edición. Puedes reintentar.';
        return;
      }
      S.dailyNewsDay = res.day;
      if (res.status !== 'ready' || !res.edition) {
        S.dailyNewsPending = true;
        el['est-daily-news-status'].textContent = 'Preparando la edición con resultados confirmados. No necesitas recargar.';
        return;
      }
      S.dailyNewsPending = false; S.dailyNewsEdition = res.edition; updateDailyNewsLabels();
      var key = profileId + ':' + res.edition.day;
      if (!res.shouldOpen && !res.reserved) S.dailyNewsShown[key] = true;
      if (automatic && (!res.shouldOpen || S.dailyNewsShown[key] || dailyNewsLocalSeen(res.edition))) return;
      if (automatic && !dailyNewsSafe()) return;
      S.dailyNewsBusy = true;
      S.socket.emit('football:daily_news_reserve', { editionId: res.edition.id }, function (grant) {
        S.dailyNewsBusy = false;
        if (seq !== S.dailyNewsSeq || !S.profile || S.profile.id !== profileId) return;
        if (!grant || !grant.ok) { el['est-daily-news-status'].textContent = 'La edición sigue disponible. Pulsa Ver noticiero para reintentar.'; return; }
        if (grant.granted || !automatic) showDailyNews(grant.edition || res.edition, Boolean(grant.granted));
      });
    });
  }
  function refreshTransfers() {
    var list = $('est-transfers-list');
    if (!list) return;
    leaveTransfersNews();
    if (!S.socket || !S.socket.connected) { list.textContent = 'Conéctate para consultar el mercado.'; return; }
    list.textContent = 'Consultando el mercado…';
    S.socket.emit('football:transfers_get', {}, function (res) {
      if (!hubOpen() || list.closest('[data-hub-panel]').hidden) return;
      if (!res || !res.ok || !res.transfers) { list.textContent = res && res.error || 'No se pudo consultar el mercado.'; return; }
      var market = res.transfers;
      var hasMarketBroadcast = res.firstView && market.status !== 'scheduled'
        && ((Array.isArray(market.moves) && market.moves.length) || (Array.isArray(market.clubNews) && market.clubNews.length));
      var hasOpeningBroadcast = res.clubNewsFirstView && Array.isArray(market.clubNews) && market.clubNews.length;
      if (hasMarketBroadcast || hasOpeningBroadcast) {
        renderTransfersNews(list, market);
        return;
      }
      renderTransfersList(list, market);
    });
  }
  var clubProfileRequest = 0, shownClubProfileId = null;
  function loadClubProfile(clubId, force) {
    var box = $('est-club-profile'), status = $('est-club-status');
    if (!box || !status) return;
    if (!clubId) {
      clubProfileRequest++; shownClubProfileId = null; box.innerHTML = '';
      status.textContent = 'Elige un club para conocer su historia y plantilla.'; return;
    }
    if (!force && shownClubProfileId === clubId) return;
    var seq = ++clubProfileRequest;
    shownClubProfileId = null; box.innerHTML = '';
    if (!S.socket || !S.socket.connected) { status.textContent = 'Conéctate al Estadio para consultar la ficha.'; return; }
    status.textContent = 'Cargando ficha del club…';
    S.socket.emit('football:club_profile_get', { clubId: clubId }, function (res) {
      if (seq !== clubProfileRequest || $('est-fan-club').value !== clubId) return;
      if (!res || !res.ok || !res.club || res.club.clubId !== clubId) { status.textContent = 'No se pudo cargar la ficha. Pulsa Actualizar para reintentar.'; return; }
      shownClubProfileId = clubId;
      status.textContent = 'Datos de la temporada ' + res.club.seasonMonth + ' · Consulta informativa';
      renderClubProfile(res.club, box);
    });
  }
  // Habilidades y estadísticas de un jugador como bloques visuales. Las barras
  // van en pseudo-elementos con `--v`, así el texto leído sigue siendo
  // «Ritmo 80» y el dato nunca depende del ancho ni del color de la barra.
  function rosterSkillsMarkup(player) {
    var a = player.attributes || {};
    return [['Ritmo', a.pac], ['Tiro', a.sho], ['Pase', a.pas], ['Defensa', a.def], ['Portería', a.gk], ['Agresividad', a.agr]]
      .map(function (pair) {
        var v = Math.max(0, Math.min(100, Number(pair[1]) || 0));
        return '<li style="--v:' + v + '"><span class="est-roster-skill-label">' + esc(pair[0]) + '</span> <b>' + esc(pair[1]) + '</b></li> ';
      }).join('');
  }
  function rosterStatsMarkup(player) {
    var st = player.stats || {};
    return [['PJ', st.appearances], ['Goles', st.goals], ['Asist.', st.assists], ['Min.', st.minutes], ['Amar.', st.yellowCards], ['Rojas', st.redCards]]
      .map(function (pair) {
        return '<div><span>' + esc(pair[0]) + '</span> <b>' + esc(pair[1]) + '</b></div> ';
      }).join('');
  }
  function rosterCardsMarkup(players) {
    return '<ul class="est-roster-list" aria-label="Plantilla, habilidades y estadísticas">' + players.map(function (player) {
      return '<li class="est-roster-card"><header class="est-roster-card-head">' +
        '<span class="est-roster-shirt" aria-hidden="true">' + esc(player.number) + '</span>' +
        '<div><b>' + esc(player.name) + '</b><small>#' + esc(player.number) + ' · ' + esc(player.position) + ' · valor ' + esc(player.value) + ' M</small></div></header>' +
        '<ul class="est-roster-skills" aria-label="Habilidades">' + rosterSkillsMarkup(player) + '</ul>' +
        '<div class="est-roster-stats" aria-label="Estadísticas de temporada">' + rosterStatsMarkup(player) + '</div>' +
        '<small class="est-roster-id">ID ' + esc(player.id) + '</small></li>';
    }).join('') + '</ul>';
  }

  function renderClubProfile(club, box) {
    var roster = club.roster || {}, players = roster.players || [], record = club.record || {}, manager = club.manager || {};
    var lineups = new Map((club.lineup || []).map(function (p) { return [p.id, p]; }));
    // Los once titulares, con nombre y dorsal, salen tal cual del servidor
    // (misma alineación que usa el motor). Si la ficha de un despliegue anterior
    // no los trae, la sección no se pinta: no se rellena a mano.
    var starters = (club.lineup || []).filter(function (p) { return p && p.initialStatus === 'active' && p.name; })
      .sort(function (a, b) { return (a.slotIndex == null ? 99 : a.slotIndex) - (b.slotIndex == null ? 99 : b.slotIndex); });
    var color = /^#[0-9a-f]{6}$/i.test(club.colors && club.colors.primary || '') ? club.colors.primary : '#76d7a2';
    var styles = { possession:'Posesión', pressing:'Presión', direct:'Juego directo', balanced:'Equilibrado', counter:'Contraataque' };
    var bench = players.filter(function (p) { var slot = lineups.get(p.id); return slot && slot.initialStatus === 'bench' && p.position !== 'GK'; });
    function bestBench(attr) {
      var ordered = bench.filter(function (p) { return p.attributes && Number.isFinite(Number(p.attributes[attr])); })
        .slice().sort(function (a, b) { return Number(b.attributes[attr]) - Number(a.attributes[attr]) || a.number - b.number; });
      return ordered[0] ? ordered[0].name + ' (' + ordered[0].position + ', ' + ordered[0].attributes[attr] + ')' : 'sin datos';
    }
    var played = Number(record.played) || 0, rate = played ? Math.round(100 * Number(record.wins || 0) / played) + '%' : '—';
    var titles = Array.isArray(club.titles) ? club.titles : [];
    var transfers = Array.isArray(club.transfers) ? club.transfers : [];
    var partial = (roster.missingMatches ? ' Faltan ' + Number(roster.missingMatches) + ' partidos asentados.' : '')
      + (roster.incompleteDetails ? ' Minutos y amarillas incompletos en registros antiguos.' : '');
    box.innerHTML = '<header class="est-club-cover" style="--club-color:' + esc(color) + '">' + clubCrestMarkup(club.clubId, 'est-club-cover-crest')
      + '<div><p>CLUB / ' + esc(club.city) + '</p><h4>' + esc(club.name) + '</h4><small>' + esc(club.stadium) + ' · ' + fmt(club.capacity) + ' lugares</small></div></header>'
      + '<div class="est-club-metrics"><div><strong>' + titles.length + '</strong><span>Ligas verificadas*</span></div><div><strong>' + played + '</strong><span>Partidos esta temporada</span></div><div><strong>' + esc(rate) + '</strong><span>Victorias esta temporada</span></div></div>'
      + '<section class="est-club-block"><p class="est-club-caption">Identidad / historia ficticia</p><h4>La historia de sus colores</h4><p>' + esc(club.story) + '</p><p>*Ligas confirmadas en las temporadas conservadas: ' + (titles.length ? titles.map(esc).join(', ') : 'ninguna registrada') + '. Las temporadas incompletas o sin desempate no cuentan.</p></section>'
      + '<section class="est-club-block"><p class="est-club-caption">Pizarra técnica / temporada ' + esc(club.seasonMonth) + '</p><h4>DT ' + esc(manager.name) + '</h4>'
      + '<p>Formación activa: <b>' + esc(manager.formation) + '</b>'
      + (manager.secondaryFormation ? ' · Plan B: <b>' + esc(manager.secondaryFormation) + '</b>' : '')
      + ' · Estilo: ' + esc(styles[manager.style] || manager.style)
      + (manager.subProfile ? ' · Cambios: ' + esc(manager.subProfile) : '')
      + (manager.marketFocus ? ' · Foco de mercado: ' + esc(manager.marketFocus) : '') + '.</p>'
      + (manager.previousManager && manager.previousManager.name
        ? '<p class="est-club-coach-note">Contratado para ' + esc(club.seasonMonth) + ' tras el despido de <b>' + esc(manager.previousManager.name) + '</b>'
          + (manager.previousManager.reason ? ' (' + esc(manager.previousManager.reason) + ')' : '') + '.</p>' : '')
      + (manager.tacticalChange
        ? '<p class="est-club-coach-note">Ajuste táctico vigente: pasó del <b>' + esc(manager.tacticalChange.from) + '</b> al <b>' + esc(manager.tacticalChange.to) + '</b> porque ' + esc(manager.tacticalChange.reason) + '.</p>' : '')
      + (manager.underPressure
        ? '<p class="est-club-coach-alert">Banquillo bajo presión: el equipo ' + esc(manager.pressureReason || 'atraviesa una mala racha') + ' y su continuidad está en evaluación.</p>' : '')
      + '<p>Registro del equipo: ' + Number(record.wins || 0) + ' ganados · ' + Number(record.draws || 0) + ' empatados · ' + Number(record.losses || 0) + ' perdidos · ' + Number(record.goalsFor || 0) + ' goles a favor / ' + Number(record.goalsAgainst || 0) + ' en contra.</p>'
      + '<p>Opciones del banquillo por atributo: tiro ' + esc(bestBench('sho')) + '; pase ' + esc(bestBench('pas')) + '; defensa ' + esc(bestBench('def')) + '.</p>'
      + '<p>El DT elige el once titular, cambia la formación según la racha o el partido, gestiona las sustituciones y solicita fichajes en el mercado. Esta vista es de consulta y no altera partidos ya comprometidos.</p></section>'
      + '<section class="est-club-block"><p class="est-club-caption">Plantilla / ' + players.length + ' futbolistas</p><h4>Un equipo, muchas historias</h4>'
      + (starters.length ? '<p class="est-club-caption">Once titular · ' + esc(manager.formation || '') + '</p><ol class="est-club-lineup">'
        + starters.map(function (p) { return '<li><b>#' + esc(p.number) + '</b> ' + esc(p.name) + ' <span>' + esc(p.role || '') + '</span></li>'; }).join('')
        + '</ol>' : '')
      + '<p>Once calculado con la formación vigente del DT, el mismo que usa el motor en el próximo partido.' + esc(partial) + '</p>'
      + rosterCardsMarkup(players)
      + '<details><summary>Ver plantilla y estadísticas</summary><div class="est-club-table-wrap"><table class="est-club-table"><thead><tr><th scope="col">Jugador</th><th scope="col">Puesto / rol</th><th scope="col">Estado</th><th scope="col">RIT</th><th scope="col">TIR</th><th scope="col">PAS</th><th scope="col">DEF</th><th scope="col">POR</th><th scope="col">AGR</th><th scope="col">PJ</th><th scope="col">G</th><th scope="col">A</th></tr></thead><tbody>'
      + players.map(function (p) { var a = p.attributes || {}, st = p.stats || {}, slot = lineups.get(p.id) || {}; return '<tr><td>#' + esc(p.number) + ' ' + esc(p.name) + '</td><td>' + esc(p.position) + ' / ' + esc(slot.role || '—') + '</td><td>' + (slot.initialStatus === 'active' ? 'Inicial' : 'Banquillo') + '</td><td>' + esc(a.pac) + '</td><td>' + esc(a.sho) + '</td><td>' + esc(a.pas) + '</td><td>' + esc(a.def) + '</td><td>' + esc(a.gk) + '</td><td>' + esc(a.agr) + '</td><td>' + esc(st.appearances) + '</td><td>' + esc(st.goals) + '</td><td>' + esc(st.assists) + '</td></tr>'; }).join('')
      + '</tbody></table></div><p>RIT ritmo · TIR tiro · PAS pase · DEF defensa · POR portería · AGR agresividad · PJ partidos · G goles · A asistencias. Estadísticas de partidos regulares asentados.</p></details></section>'
      + '<section class="est-club-block"><p class="est-club-caption">Mercado / movimientos</p><h4>Entradas y salidas</h4><ul class="est-club-transfers">'
      + (transfers.length ? transfers.map(function (move) { return '<li>' + esc(move.playerName) + ' · ' + esc(teamName(move.fromId)) + ' → ' + esc(teamName(move.toId)) + ' · ' + (move.status === 'announced' ? 'Anunciado para ' : 'En vigor desde ') + esc(move.effectiveSeason) + ' · Valor estimado ' + esc(transferValueLabel(move.playerValue)) + '</li>'; }).join('') : '<li>No hay movimientos anunciados o verificados en las temporadas conservadas.</li>')
      + '</ul><p>Los acuerdos anunciados solo se aplican en la siguiente temporada; no son compras con tus fichas.</p></section>';
  }
  // ===== Ficha de club en ventana flotante =====
  // Sustituye al panel «Plantillas y estadísticas» de la columna: la plantilla
  // ya viajaba dentro de `football:club_profile_get`, así que mantener una
  // segunda consulta (`football:roster_get`) solo servía para pedir lo mismo dos
  // veces. Ahora una pulsación en la tabla abre la ficha completa y se elimina
  // esa petición de la visita.
  var clubModalTrigger = null;
  function clubModalOpen() { var m = $('est-club-modal'); return Boolean(m && !m.hidden); }
  function openClubModal(clubId, trigger) {
    var modal = $('est-club-modal');
    if (!modal || !clubId) return;
    if (modal.hidden) clubModalTrigger = trigger || document.activeElement;
    modal.hidden = false;
    document.body.classList.add('est-club-modal-open');
    $('est-club-modal-title').textContent = teamFull(clubId);
    $('est-club-modal-close').focus();
    loadClubModal(clubId, false);
  }
  function closeClubModal() {
    var modal = $('est-club-modal');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove('est-club-modal-open');
    if (clubModalTrigger && clubModalTrigger.isConnected) clubModalTrigger.focus();
    clubModalTrigger = null;
  }
  // Sigue el mismo patrón de secuencia que el dossier de afición: la respuesta
  // vieja se descarta si llegó después de otra petición o si el modal cambió de
  // club mientras tanto. Aquí el club pedido va en la propia función, no en un
  // `<select>`, para que las dos vistas puedan convivir.
  var clubModalRequest = 0, clubModalShownId = null;
  function loadClubModal(clubId, force) {
    var body = $('est-club-modal-body'), status = $('est-club-modal-status');
    if (!body || !status || !clubId) return;
    if (!force && clubModalShownId === clubId && body.innerHTML) return;
    var seq = ++clubModalRequest;
    clubModalShownId = clubId;
    body.innerHTML = '';
    if (!S.socket || !S.socket.connected) {
      status.textContent = 'Conéctate al Estadio para consultar la ficha del club.';
      return;
    }
    status.textContent = 'Cargando la ficha del club…';
    S.socket.emit('football:club_profile_get', { clubId: clubId }, function (res) {
      if (seq !== clubModalRequest || !clubModalOpen()) return;
      if (!res || !res.ok || !res.club || res.club.clubId !== clubId) {
        status.textContent = 'No se pudo cargar la ficha. Pulsa Actualizar para reintentar.';
        return;
      }
      status.textContent = 'Temporada ' + res.club.seasonMonth + ' · Consulta informativa';
      renderClubProfile(res.club, body);
    });
  }
  function trapClubModalFocus(event) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeClubModal(); return; }
    if (event.key !== 'Tab') return;
    var modal = $('est-club-modal');
    var nodes = Array.prototype.filter.call(
      modal.querySelectorAll('button:not([disabled]), summary, a[href], [tabindex]:not([tabindex="-1"])'),
      function (node) { return !node.closest('[hidden]'); });
    if (!nodes.length) { event.preventDefault(); modal.focus(); return; }
    var first = nodes[0], last = nodes[nodes.length - 1], active = document.activeElement;
    if (nodes.indexOf(active) < 0) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
    else if (event.shiftKey && active === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
  }
  function bindClubModal() {
    var modal = $('est-club-modal');
    if (!modal) return;
    $('est-club-modal-close').addEventListener('click', closeClubModal);
    modal.addEventListener('keydown', trapClubModalFocus);
    // Clic en el fondo (fuera de la tarjeta) cierra, como el resto de diálogos.
    modal.addEventListener('click', function (event) { if (event.target === modal) closeClubModal(); });
  }

  function populateFanClubs(selected) {
    var select = $('est-fan-club');
    select.innerHTML = '<option value="">Elige un club…</option>' + Object.keys(S.teams).sort(function (a,b) { return teamName(a).localeCompare(teamName(b), 'es-MX'); }).map(function (id) {
      return '<option value="' + esc(id) + '">' + esc(teamName(id)) + '</option>';
    }).join('');
    select.value = selected || '';
    select.disabled = S.fanBusy;
  }
  var VALID_CROWD_ABBRS = /^(FAR|RMD|ATC|MUN|LVP|ARS|BAY|BDO|JUV|PSG|RSU|RDB|WHM|NAB|CDC|BEN)$/;
  function refreshFan(options) {
    if (!$('est-fan-club') || !S.socket || !S.socket.connected || S.fanBusy) return;
    var celebrate = Boolean(options && options.celebrate);
    var prev = S.fan ? { clubId: S.fan.clubId, wins: Number(S.fan.wins) || 0, level: Number(S.fan.level) || 0, championships: Number(S.fan.championships) || 0 } : null;
    var seq = ++S.fanSeq;
    S.socket.emit('football:fan_get', {}, function (res) {
      if (seq !== S.fanSeq) return;
      if (!res || !res.ok || !res.fan) {
        S.fan = null; populateFanClubs($('est-fan-club').value);
        $('est-fan-choose').disabled = true; $('est-fan-current').textContent = 'Inicia sesión para guardar tu club.';
        $('est-fan-summary').textContent = 'Puedes explorar los clubes. Inicia sesión para guardar tu afición.'; return;
      }
      S.fan = res.fan; renderFan();
      if (celebrate && prev && prev.clubId && res.fan.clubId === prev.clubId) {
        var nextChamps = Number(res.fan.championships) || 0;
        var nextLevel = Number(res.fan.level) || 0;
        var nextWins = Number(res.fan.wins) || 0;
        if (nextChamps > prev.championships) {
          toast('🏆 ¡' + teamName(res.fan.clubId) + ' es campeón de liga! Desbloqueaste la Estrella de campeón.', 'win');
        } else if (nextLevel > prev.level) {
          toast('⚑ ¡Victoria de ' + teamName(res.fan.clubId) + '! Subiste a Nivel ' + nextLevel + ' en Mi afición.', 'win');
        } else if (nextWins > prev.wins) {
          toast('⚑ ¡Victoria de ' + teamName(res.fan.clubId) + '! Ya sumas ' + nextWins + ' en Mi afición.', 'win');
        }
      }
    });
  }
  function renderFan() {
    var data = S.fan; if (!data) return;
    var select = $('est-fan-club'), previous = select.value;
    populateFanClubs(previous || data.clubId || '');
    $('est-fan-choose').disabled = S.fanBusy || !select.value;
    loadClubProfile(select.value);
    if ($('est-fan-selected-club')) { if (select.value) setClubLabel($('est-fan-selected-club'), select.value, teamName(select.value)); else $('est-fan-selected-club').textContent = ''; }
    $('est-fan-choose').textContent = data.clubId ? 'Cambiar club →' : 'Elegir club →';
    var champSummary = Number(data.championships) > 0 ? ' · 🏆 ' + Number(data.championships) + (Number(data.championships) === 1 ? ' liga celebrada' : ' ligas celebradas') : '';
    $('est-fan-summary').textContent = data.clubId ? data.wins + ' victorias desde tu adhesión · Nivel ' + data.level + champSummary + '.' : 'Elige un club para comenzar.';
    var current = $('est-fan-current');
    if (data.clubId) setClubLabel(current, data.clubId, teamName(data.clubId)); else current.textContent = 'Aún no has elegido un club.';
    $('est-fan-rewards').innerHTML = (data.rewards || []).map(function (reward) {
      var unit = reward.kind === 'championship' ? ' títulos' : ' victorias';
      var progress = reward.target ? ' · ' + Number(reward.progress) + '/' + Number(reward.target) + unit : '';
      var badge = reward.badge ? '<span class="est-fan-tier-badge est-fan-tier-' + esc(reward.id || 'base') + '">' + esc(reward.badge) + '</span> ' : '';
      var button = reward.unlocked && reward.id ? '<button type="button" data-fan-pin="' + esc(reward.id) + '" ' + (S.fanBusy ? 'disabled' : '') + '>' + (reward.equipped ? 'Quitar' : 'Equipar') + '</button>' : '';
      return '<li class="est-fan-reward-row ' + (reward.unlocked ? 'is-unlocked' : 'is-locked') + (reward.equipped ? ' is-equipped' : '') + '"><span>' + (reward.unlocked ? '✦ ' : '○ ') + badge + esc(reward.title) + progress + (reward.equipped ? ' · En uso' : '') + '</span> ' + button + '</li>';
    }).join('') || '<li>Elige un club para comenzar.</li>';
    Array.prototype.forEach.call($('est-fan-rewards').querySelectorAll('[data-fan-pin]'), function (button) {
      button.addEventListener('click', function () { equipFanPin(button.getAttribute('data-fan-pin')); });
    });
    var titlesEl = $('est-fan-titles');
    if (titlesEl) {
      titlesEl.innerHTML = (data.titles || []).map(function (item) {
        var unit = item.kind === 'championship' ? ' títulos' : ' victorias';
        var progress = item.target ? ' · ' + Number(item.progress) + '/' + Number(item.target) + unit : '';
        var button = item.unlocked && item.id ? '<button type="button" data-fan-title="' + esc(item.id) + '" ' + (S.fanBusy ? 'disabled' : '') + '>' + (item.equipped ? 'Quitar' : 'Equipar') + '</button>' : '';
        return '<li class="est-fan-reward-row ' + (item.unlocked ? 'is-unlocked' : 'is-locked') + (item.equipped ? ' is-equipped' : '') + '"><span>' + (item.unlocked ? '⚑ ' : '○ ') + '«' + esc(item.label || item.title) + '»' + progress + (item.equipped ? ' · En uso' : '') + '</span> ' + button + '</li>';
      }).join('') || '<li>Elige un club para desbloquear títulos.</li>';
      Array.prototype.forEach.call(titlesEl.querySelectorAll('[data-fan-title]'), function (button) {
        button.addEventListener('click', function () { equipFanTitle(button.getAttribute('data-fan-title')); });
      });
    }
    var reigningNote = $('est-fan-reigning-note');
    if (reigningNote) {
      if (data.reigningChampion && data.reigningChampion.clubName) {
        reigningNote.textContent = 'Campeón vigente (' + data.reigningChampion.seasonMonth + '): ' + data.reigningChampion.clubName + ' · Dura hasta coronarse el próximo campeón.';
      } else {
        reigningNote.textContent = 'El banner especial de campeón vigente se activa al coronarse un campeón oficial de liga.';
      }
    }
    var bannersEl = $('est-fan-banners');
    if (bannersEl) {
      if (!data.clubId || !Array.isArray(data.banners) || !data.banners.length) {
        bannersEl.innerHTML = '<p class="est-fan-banner-empty">Elige un club para desbloquear su banner oficial.</p>';
      } else {
        bannersEl.innerHTML = data.banners.map(function (item) {
          var isChamp = item.kind === 'reigning_champion';
          var styleVars = '--est-banner-primary:' + esc(item.primary || '#1e463a') + ';--est-banner-secondary:' + esc(item.secondary || '#0b161a') + ';';
          var ribbon = isChamp
            ? '<span class="est-fan-banner-ribbon is-champ">♛ CAMPEÓN VIGENTE' + (item.seasonMonth ? ' · ' + esc(item.seasonMonth) : '') + ' · TEMPORAL</span>'
            : '<span class="est-fan-banner-ribbon">ESTANDARTE OFICIAL · ' + esc(item.abbr || '') + '</span>';
          var actionBtn = item.unlocked
            ? '<button type="button" class="est-fan-banner-btn" data-fan-banner="' + esc(item.id) + '" ' + (S.fanBusy ? 'disabled' : '') + '>' + (item.equipped ? 'Quitar banner' : 'Equipar en perfil') + '</button>'
            : '<span class="est-fan-banner-lock">🔒 ' + (data.reigningChampion && data.reigningChampion.clubId === data.clubId ? 'Solo hinchas previos al título' : 'Exclusivo del club campeón vigente') + '</span>';
          return '<article class="est-fan-banner-card ' + (isChamp ? 'is-champion ' : '') + (item.unlocked ? 'is-unlocked' : 'is-locked') + (item.equipped ? ' is-equipped' : '') + '" style="' + styleVars + '">'
            + '<div class="est-fan-banner-preview">'
            + '<img class="est-fan-banner-bg" src="' + esc(item.art) + '" alt="" loading="lazy" decoding="async">'
            + '<div class="est-fan-banner-shade"></div>'
            + '<div class="est-fan-banner-content">'
            + '<img class="est-fan-banner-crest" src="' + esc(item.crest) + '" alt="' + esc(item.clubName) + '" decoding="async">'
            + '<div class="est-fan-banner-copy">' + ribbon + '<b>' + esc(item.clubName) + '</b><small>' + esc(item.title) + '</small></div>'
            + '</div>'
            + '</div>'
            + '<div class="est-fan-banner-foot"><span>' + esc(item.subtitle) + '</span>' + actionBtn + '</div>'
            + '</article>';
        }).join('');
        Array.prototype.forEach.call(bannersEl.querySelectorAll('[data-fan-banner]'), function (button) {
          button.addEventListener('click', function () { equipFanBanner(button.getAttribute('data-fan-banner')); });
        });
      }
    }
    var pin = $('est-active-fan-pin');
    if (pin) {
      var showActive = Boolean(data.clubId && (data.equippedPin || data.equippedTitle));
      pin.hidden = !showActive;
      pin.className = 'est-active-fan-pin' + (data.equippedPin ? ' is-pin-' + String(data.equippedPin).replace(/[^a-z0-9-]/gi, '') : '');
      if (!showActive) {
        pin.innerHTML = '';
      } else {
        var activeReward = (data.rewards || []).find(function (r) { return r.id === data.equippedPin; });
        var badgeMark = activeReward && activeReward.badge ? ' <span class="est-active-fan-badge">' + esc(activeReward.badge) + '</span>' : '';
        var titleTag = data.equippedTitleLabel ? ' <span class="est-active-fan-title">· ' + esc(data.equippedTitleLabel) + '</span>' : '';
        pin.innerHTML = clubCrestMarkup(data.clubId, 'est-inline-crest') + esc(teamName(data.clubId)) + badgeMark + titleTag;
      }
    }
    $('est-fan-opt').disabled = S.fanBusy || !data.clubId;
    $('est-fan-opt').checked = Boolean(data.rankingOptIn);
    $('est-fan-ranking').innerHTML = (data.ranking || []).map(function (row) {
      return '<li value="' + Number(row.rank) + '">' + clubCrestMarkup(row.clubId, 'est-inline-crest') + esc(teamName(row.clubId)) + ' · ' + Number(row.wins) + ' victorias · ' + Number(row.participants) + ' participantes</li>';
    }).join('') || '<li>Aún no hay participantes.</li>';
  }
  function equipFanPin(pin) {
    if (!S.fan || S.fanBusy || !S.socket || !S.socket.connected) return;
    S.fanBusy = true; var seq = ++S.fanSeq; renderFan();
    $('est-fan-feedback').textContent = 'Guardando pin…';
    S.socket.emit('football:fan_equip', { currentClubId:S.fan.clubId, pin:S.fan.equippedPin === pin ? null : pin }, function (res) {
      if (seq !== S.fanSeq) return;
      S.fanBusy = false;
      if (res && res.ok && res.fan) { S.fan = res.fan; renderFan(); $('est-fan-feedback').textContent = 'Tu pin quedó actualizado.'; }
      else { renderFan(); $('est-fan-feedback').textContent = res && res.error || 'No se pudo guardar el pin.'; }
    });
  }
  function equipFanTitle(titleId) {
    if (!S.fan || S.fanBusy || !S.socket || !S.socket.connected) return;
    S.fanBusy = true; var seq = ++S.fanSeq; renderFan();
    $('est-fan-feedback').textContent = 'Guardando título…';
    S.socket.emit('football:fan_equip', { currentClubId:S.fan.clubId, title:S.fan.equippedTitle === titleId ? null : titleId }, function (res) {
      if (seq !== S.fanSeq) return;
      S.fanBusy = false;
      if (res && res.ok && res.fan) { S.fan = res.fan; renderFan(); $('est-fan-feedback').textContent = 'Tu título de hincha quedó actualizado.'; }
      else { renderFan(); $('est-fan-feedback').textContent = res && res.error || 'No se pudo guardar el título.'; }
    });
  }
  function equipFanBanner(bannerId) {
    if (!S.fan || S.fanBusy || !S.socket || !S.socket.connected) return;
    S.fanBusy = true; var seq = ++S.fanSeq; renderFan();
    $('est-fan-feedback').textContent = 'Guardando banner de perfil…';
    S.socket.emit('football:fan_equip', { currentClubId:S.fan.clubId, banner:S.fan.equippedBanner === bannerId ? null : bannerId }, function (res) {
      if (seq !== S.fanSeq) return;
      S.fanBusy = false;
      if (res && res.ok && res.fan) { S.fan = res.fan; renderFan(); $('est-fan-feedback').textContent = 'Tu banner de perfil quedó actualizado.'; }
      else { renderFan(); $('est-fan-feedback').textContent = res && res.error || 'No se pudo guardar el banner.'; }
    });
  }
  function selectFanClub(confirmed) {
    if (!S.fan || S.fanBusy || !S.socket || !S.socket.connected) return;
    var clubId = $('est-fan-club').value;
    if (!clubId) return;
    S.fanBusy = true; var seq = ++S.fanSeq; renderFan();
    $('est-fan-feedback').textContent = 'Guardando…';
    S.socket.emit('football:fan_select', { clubId:clubId, currentClubId:S.fan.clubId, confirmed:confirmed, tos:S.tosVersion }, function (res) {
      if (seq !== S.fanSeq) return;
      S.fanBusy = false;
      if (res && res.ok && res.fan) { S.fan = res.fan; $('est-fan-confirm').hidden = true; renderFan(); $('est-fan-feedback').textContent = 'Tu club quedó guardado.'; }
      else { renderFan(); $('est-fan-feedback').textContent = res && res.error || 'No se pudo confirmar. Consulta de nuevo.'; }
    });
  }
  function optFan() {
    if (!S.fan || S.fanBusy || !S.socket || !S.socket.connected) return;
    var enabled = $('est-fan-opt').checked;
    S.fanBusy = true; var seq = ++S.fanSeq; renderFan();
    S.socket.emit('football:fan_ranking_opt', { enabled:enabled, currentClubId:S.fan.clubId }, function (res) {
      if (seq !== S.fanSeq) return;
      S.fanBusy = false;
      if (res && res.ok && res.fan) { S.fan = res.fan; renderFan(); $('est-fan-feedback').textContent = enabled ? 'Participas en el ranking por clubes.' : 'Ya no participas en el ranking.'; }
      else { renderFan(); $('est-fan-feedback').textContent = res && res.error || 'No se pudo guardar la preferencia.'; }
    });
  }
  var FANTASY_SLOTS = ['GK','DF','DF','DF','DF','MF','MF','MF','MF','FW','FW'];
  var FANTASY_LABELS = { GK:'Portero', DF:'Defensa', MF:'Medio', FW:'Delantero' };
  function refreshFantasy() {
    if (!el['est-fantasy-form'] || !S.socket || !S.socket.connected || S.fantasyBusy) return;
    var seq = ++S.fantasySeq;
    S.socket.emit('football:fantasy_get', {}, function (res) {
      if (seq !== S.fantasySeq) return;
      if (!res || !res.ok || !res.fantasy) { el['est-fantasy-summary'].textContent = res && res.error || 'Mi Once no está disponible.'; return; }
      applyFantasy(res.fantasy, false);
    });
  }
  function applyFantasy(data, resetDraft) {
    var seasonChanged = !S.fantasy || S.fantasy.season !== data.season;
    S.fantasy = data;
    if (resetDraft || seasonChanged || !S.fantasyDirty) {
      var counts = { GK:0, DF:0, MF:0, FW:0 };
      S.fantasyDraft = FANTASY_SLOTS.map(function (group) {
        var picks = (data.selected || []).filter(function (id) { return (data.players || []).some(function (p) { return p.id === id && p.group === group; }); });
        return picks[counts[group]++] || '';
      });
      S.fantasyDirty = false;
    }
    renderFantasy();
  }
  function renderFantasy() {
    var data = S.fantasy; if (!data) return;
    var next = data.next ? 'Los cambios empiezan en la jornada ' + data.next.jornada + '.' : 'No hay una jornada abierta para cambios.';
    el['est-fantasy-summary'].textContent = fmt(data.points) + ' puntos · ' + next + (data.missingMatches ? ' Sin datos para ' + data.missingMatches + ' partidos anteriores.' : '') + (data.rank ? ' Tu puesto anónimo: ' + data.rank + '.' : '');
    el['est-fantasy-players'].innerHTML = FANTASY_SLOTS.map(function (group, i) {
      var options = (data.players || []).filter(function (p) { return p.group === group; }).map(function (p) {
        return '<option value="' + esc(p.id) + '"' + (S.fantasyDraft[i] === p.id ? ' selected' : '') + '>' + esc(p.name) + ' · ' + esc(p.clubName) + ' (' + esc(p.position) + ')</option>';
      }).join('');
      var positionNumber = FANTASY_SLOTS.slice(0, i + 1).filter(function (slot) { return slot === group; }).length;
      var selectedPlayer = (data.players || []).find(function (player) { return player.id === S.fantasyDraft[i]; });
      var clubLabel = selectedPlayer ? clubCrestMarkup(selectedPlayer.clubId, 'est-fantasy-club-crest') + esc(selectedPlayer.clubName) : '';
      return '<label><span class="est-fantasy-slot-title"><span class="est-fantasy-slot-badge" aria-hidden="true">' + group + '</span>' + FANTASY_LABELS[group] + ' ' + positionNumber + '</span><select data-fantasy-slot="' + i + '" required' + (!data.next || S.fantasyBusy ? ' disabled' : '') + '><option value="">Elegir…</option>' + options + '</select><span class="est-fantasy-selected-club">' + clubLabel + '</span></label>';
    }).join('');
    el['est-fantasy-save'].disabled = !data.next || S.fantasyBusy;
    el['est-fantasy-opt'].disabled = S.fantasyBusy;
    el['est-fantasy-opt'].checked = Boolean(data.rankingOptIn);
    el['est-fantasy-challenges'].innerHTML = (data.challenges || []).map(function (c) { return '<li>' + (c.completed ? esc(c.icon) + ' Pin desbloqueado · ' : '') + '<strong>' + esc(c.title) + '</strong>: ' + esc(c.description) + ' (' + c.progress + '/' + c.target + ')</li>'; }).join('') || '<li>Arma tu once para empezar.</li>';
    el['est-fantasy-ranking'].innerHTML = (data.ranking || []).map(function (row) { return '<li value="' + Number(row.rank) + '">Once anónimo · ' + Number(row.points) + ' puntos</li>'; }).join('') || '<li>Aún no hay participantes.</li>';
  }
  function saveFantasy(event) {
    event.preventDefault(); var data = S.fantasy;
    if (!data || !data.next || S.fantasyBusy || !S.socket || !S.socket.connected) return;
    if (S.fantasyDraft.length !== 11 || S.fantasyDraft.some(function (id) { return !id; }) || new Set(S.fantasyDraft).size !== 11) { el['est-fantasy-feedback'].textContent = 'Elige 11 jugadores distintos.'; return; }
    S.fantasyBusy = true; var seq = ++S.fantasySeq; renderFantasy();
    el['est-fantasy-feedback'].textContent = 'Guardando…';
    S.socket.emit('football:fantasy_save', { season:data.season, players:S.fantasyDraft.slice(), tos:S.tosVersion }, function (res) {
      if (seq !== S.fantasySeq) return;
      S.fantasyBusy = false;
      if (res && res.ok && res.fantasy) { applyFantasy(res.fantasy, true); el['est-fantasy-feedback'].textContent = 'Guardado desde la jornada ' + res.appliedJornada + '.'; }
      else { el['est-fantasy-feedback'].textContent = res && res.error || 'No se pudo confirmar. Consulta de nuevo.'; renderFantasy(); }
    });
  }
  function optFantasy() {
    if (!S.fantasy || S.fantasyBusy || !S.socket || !S.socket.connected) return;
    var enabled = el['est-fantasy-opt'].checked;
    S.fantasyBusy = true; var seq = ++S.fantasySeq; renderFantasy();
    S.socket.emit('football:fantasy_ranking_opt', { enabled:enabled }, function (res) {
      if (seq !== S.fantasySeq) return;
      S.fantasyBusy = false;
      if (res && res.ok && res.fantasy) { applyFantasy(res.fantasy, false); el['est-fantasy-feedback'].textContent = enabled ? 'Participas en el ranking anónimo.' : 'Ya no participas en el ranking.'; }
      else { renderFantasy(); el['est-fantasy-feedback'].textContent = res && res.error || 'No se pudo guardar la preferencia.'; }
    });
  }
  function blockLabel(b) { return ({ matutino: 'Matutino', vespertino: 'Vespertino', estelar: 'Estelar' })[b] || b; }
  // Los horarios de partido son de la zona del casino (America/Mexico_City), no
  // de la del navegador: un aficionado en otra zona debe ver la misma hora.
  var CASINO_TIME_ZONE = 'America/Mexico_City';
  function kickoffTime(ms) { if (!ms) return ''; try { return new Date(ms).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: CASINO_TIME_ZONE }); } catch (e) { return ''; } }
  // Cada fila es la entrada a la ficha del club: se pulsa, se toca o se llega
  // con Tab + Enter/Espacio. La fila entera es el control (role="button"), así
  // que no hace falta un botón dentro de la celda que coma ancho de columna.
  function renderStandings() {
    var tb = el['est-standings'].querySelector('tbody'); tb.innerHTML = '';
    (S.standings || []).slice(0, 16).forEach(function (row, i) {
      var tr = document.createElement('tr');
      var id = row.teamId || row.id;
      tr.className = 'est-standings-row';
      tr.setAttribute('role', 'button');
      tr.setAttribute('tabindex', '0');
      tr.setAttribute('data-club-id', id);
      tr.setAttribute('aria-label', 'Ver la ficha de ' + teamFull(id));
      tr.innerHTML = '<td class="' + (i === 0 ? 'pos-1' : '') + '">' + (i + 1) + '</td>' +
        '<td>' + clubCrestMarkup(id, 'est-standing-crest') + esc(teamName(id)) + '</td>' +
        '<td>' + (row.played != null ? row.played : (row.pj != null ? row.pj : '')) + '</td>' +
        '<td>' + (row.goalDiff != null ? (row.goalDiff > 0 ? '+' : '') + row.goalDiff : (row.dg != null ? row.dg : '')) + '</td>' +
        '<td class="pts">' + (row.points != null ? row.points : (row.pts != null ? row.pts : '')) + '</td>';
      tb.appendChild(tr);
    });
    renderStandingsNote();
  }
  // Un club con menos partidos jugados no es un error de la tabla: su cruce
  // venció sin acta y el servidor lo está liquidando (o quedó pospuesto). La nota
  // lo dice con nombres y el marcador de la tabla se corrige solo en la siguiente
  // actualización.
  function renderStandingsNote() {
    var note = el['est-standings-note']; if (!note) return;
    var pending = S.standingsPending || (S.lobby && S.lobby.standingsPending) || null;
    var count = pending ? Number(pending.count) || 0 : 0;
    if (!count) { note.hidden = true; note.textContent = ''; return; }
    var postponed = Number(pending.postponed) || 0;
    var first = (pending.matches || [])[0] || null;
    var fixture = first ? esc(teamName(first.homeId)) + ' vs ' + esc(teamName(first.awayId)) : '';
    var plural = count === 1 ? '' : 's';
    var text = postponed >= count
      ? '<strong>' + count + ' partido' + plural + ' sin acta</strong>' + (fixture ? ': ' + fixture : '') +
        ' · pospuesto' + (postponed === 1 ? '' : 's') + ' sin resultado. La tabla cuenta solo lo jugado.'
      : '<strong>' + count + ' partido' + plural + ' en liquidación</strong>' + (fixture ? ': ' + fixture : '') +
        ' · el resultado se asienta automáticamente y la tabla se actualiza.';
    note.innerHTML = text;
    note.hidden = false;
  }
  // ===== Cuentas regresivas largas (DD:HH:MM:SS) =====
  // Dos relojes independientes, alimentados por instantes absolutos del
  // servidor (S.lobby.countdowns): el final de la temporada del casino (con el
  // reinicio de fichas) y el ciclo del Balón de Oro (cierre de apuestas de la
  // J20 y ceremonia de las 22:00 posteriores al último partido).
  function pad2(n) { return Number(n) < 10 ? '0' + Number(n) : String(n); }
  function formatDdhhmmss(ms) {
    var total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    var d = Math.floor(total / 86400);
    var h = Math.floor((total % 86400) / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    return pad2(d) + ':' + pad2(h) + ':' + pad2(m) + ':' + pad2(s);
  }
  function shortMoment(ms) {
    if (!Number.isFinite(Number(ms)) || Number(ms) <= 0) return '';
    try {
      return new Date(Number(ms)).toLocaleString('es-MX', {
        day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
      });
    } catch (_) { return ''; }
  }
  function tickSeasonCountdowns(nowMs) {
    var counts = S.lobby && S.lobby.countdowns ? S.lobby.countdowns : null;
    var seasonClock = el['est-countdown-season'];
    var seasonNote = el['est-countdown-season-note'];
    var bdoClock = el['est-countdown-bdo'];
    var bdoNote = el['est-countdown-bdo-note'];
    if (!counts) {
      if (seasonClock) seasonClock.textContent = '--:--:--:--';
      if (seasonNote) seasonNote.textContent = 'Sin fecha de cierre publicada.';
      if (bdoClock) bdoClock.textContent = '--:--:--:--';
      if (bdoNote) bdoNote.textContent = 'Sin ciclo publicado.';
      return;
    }
    var casino = counts.casino || {};
    var endsAt = Number(casino.endsAt || casino.chipsResetAt || 0);
    if (seasonClock) seasonClock.textContent = endsAt ? formatDdhhmmss(endsAt - nowMs) : '--:--:--:--';
    if (seasonNote) {
      if (casino.resetDeferred) seasonNote.textContent = 'El reinicio espera apuestas de fútbol abiertas.';
      else if (endsAt) seasonNote.textContent = 'Fichas nuevas el ' + shortMoment(endsAt) + '.';
      else seasonNote.textContent = '';
    }

    var bdo = counts.ballonDor || null;
    if (!bdo) {
      if (bdoClock) bdoClock.textContent = '--:--:--:--';
      if (bdoNote) bdoNote.textContent = 'Sin ciclo del Balón de Oro.';
      return;
    }
    var ceremonyAt = Number(bdo.ceremonyAt || 0);
    var betsCloseAt = Number(bdo.betsCloseAt || 0);
    if (bdo.status === 'settled') {
      if (bdoClock) bdoClock.textContent = '00:00:00:00';
      if (bdoNote) bdoNote.textContent = 'Ceremonia celebrada: resultado y premios publicados.';
      return;
    }
    if (bdo.status === 'cancelled') {
      if (bdoClock) bdoClock.textContent = '--:--:--:--';
      if (bdoNote) bdoNote.textContent = 'Ciclo cancelado.';
      return;
    }
    if (bdoClock) bdoClock.textContent = ceremonyAt ? formatDdhhmmss(ceremonyAt - nowMs) : '--:--:--:--';
    if (bdoNote) {
      if (bdo.status === 'scheduled') bdoNote.textContent = 'El ciclo abre el día 1 del mes.';
      else if (bdo.status === 'locked') bdoNote.textContent = 'Cuotas cerradas: la ceremonia espera el último partido.';
      else if (betsCloseAt && betsCloseAt > nowMs) bdoNote.textContent = 'Apuestas abiertas · cierre estimado en ' + formatDdhhmmss(betsCloseAt - nowMs) + '.';
      else if (bdo.status === 'active') bdoNote.textContent = 'Apuestas abiertas · cierran al terminar la jornada 20.';
      else if (ceremonyAt) bdoNote.textContent = 'Ceremonia a las 22:00 del último partido · ' + shortMoment(ceremonyAt) + '.';
      else bdoNote.textContent = '';
    }
  }

  function tickCountdown() {
    var nowMs = currentServerTime();
    if (!S.countdownTo) {
      el['est-countdown'].textContent = 'Sin próximo kickoff programado.';
    } else {
      var ms = S.countdownTo - nowMs;
      if (ms <= 0) el['est-countdown'].innerHTML = 'Próximo kickoff: <b>pendiente de confirmación</b>';
      else {
        var h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), s = Math.floor(ms % 60000 / 1000);
        el['est-countdown'].innerHTML = 'Próximo kickoff en <b>' + (h > 0 ? h + 'h ' : '') + m + 'm ' + s + 's</b>';
      }
    }
    tickSeasonCountdowns(nowMs);
    renderPreshow(nowMs);
    retryPendingMatch(nowMs);
  }

  // ===== Estado del partido =====
  function renderHighlights(data) {
    var box=$('est-highlights'); if (!box) return;
    box.hidden=!data || !S.match;
    if (box.hidden) return;
    var labels={goal:'Gol',penalty_scored:'Gol de penal',shot_on_target:'Tiro a puerta',big_chance:'Gran oportunidad',red_card:'Tarjeta roja',second_yellow:'Segunda amarilla'};
    function sideId(side) { return side === 'home' ? S.match.homeId : S.match.awayId; }
    function line(item) {
      var team=sideId(item.side);
      return '<li><b>' + Number(item.minute) + "′ · " + esc(labels[item.type] || 'Jugada') + '</b> · ' + clubCrestMarkup(team,'est-inline-crest') + esc(teamName(team)) + (item.player ? ' · ' + esc(item.player) : '') + (item.assist ? ' · Asistencia: ' + esc(item.assist) : '') + '</li>';
    }
    $('est-highlights-score').innerHTML=clubCrestMarkup(S.match.homeId,'est-inline-crest') + esc(teamName(S.match.homeId)) + ' ' + Number(S.match.result && S.match.result.home != null ? S.match.result.home : S.score.home) + '–' + Number(S.match.result && S.match.result.away != null ? S.match.result.away : S.score.away) + ' ' + clubCrestMarkup(S.match.awayId,'est-inline-crest') + esc(teamName(S.match.awayId));
    $('est-highlights-goals').innerHTML=(data.goals || []).map(line).join('') || '<li>No hubo goles.</li>';
    $('est-highlights-moments').innerHTML=(data.moments || []).map(line).join('') || '<li>No hubo jugadas destacadas registradas.</li>';
    var star=data.star, club=star && sideId(star.side);
    $('est-highlights-star').innerHTML=star ? '<b>Figura estadística del partido:</b> ' + esc(star.name) + ' · ' + clubCrestMarkup(club,'est-inline-crest') + esc(teamName(club)) + ' · ' + Number(star.goals) + ' goles · ' + Number(star.assists) + ' asistencias' : 'Figura estadística no disponible.';
  }

  function applyMatchState(ms) {
    if (!ms) return;
    if (ms.stands !== undefined) renderStands(ms.stands);
    if (S.match && ms.match && S.match.id !== ms.match.id) cancelCommentarySpeech();
    S.match = ms.match; S.markets = ms.markets || {}; S.movement = {};
    // Referencia para las flechas: el primer cambio de cuota ya se compara con el
    // precio con el que se abrió la sala (antes salía sin flecha).
    Object.keys(S.markets).forEach(function (mk) {
      (S.markets[mk] || []).forEach(function (s) { S.movement[mk + ':' + s.key] = { price: s.price, dir: 'flat' }; });
    });
    var stadiumMain = document.getElementById('estadio-main');
    if (stadiumMain) stadiumMain.classList.toggle('is-result-only', Boolean(ms.match.resultOnly));
    S.myBets = (ms.myBets || []).slice();
    var rawMin = ms.state ? (ms.state.displayMinute != null ? ms.state.displayMinute : ms.state.minute) : 0;
    S.serverMinute = Number(rawMin || 0);
    S.minuteReceivedAt = performance.now();
    S.minute = Math.round(S.serverMinute);
    S.clockLabel = ms.state && ms.state.clockLabel != null ? String(ms.state.clockLabel) : null;
    S.stoppage = null;
    S.phase = ms.state ? ms.state.phase : (ms.match && ms.match.result ? 'ended' : 'pre');
    S.score = ms.state ? ms.state.score : (ms.match && ms.match.result ? { home: Number(ms.match.result.home) || 0, away: Number(ms.match.result.away) || 0 } : { home: 0, away: 0 });
    S.cards = copyMatchCards(ms.state && ms.state.cards);
    S.shootout = ms.state && ms.state.shootout ? ms.state.shootout : null;
    S.possession = ms.state && ms.state.possession ? ms.state.possession : { home: .5, away: .5 };
    S.possessionTeam = ms.state && ms.state.possessionTeam ? ms.state.possessionTeam : 'home';
    S.ballCarrierId = ms.state ? ms.state.ballCarrierId : null;
    S.playStopped = ms.state ? Boolean(ms.state.playStopped) : true;
    S.goalAnimUntil = 0;
    S.authoritativePlayers = ms.state && Array.isArray(ms.state.players) ? ms.state.players : [];
    var ball = ms.state && ms.state.ball ? ms.state.ball : { x: .5, y: .5 };
    S.ball = { x: ball.x, y: ball.y }; S.ballStart = { x: ball.x, y: ball.y }; S.ballDest = { x: ball.x, y: ball.y };
    S.ballT0 = performance.now();
    S.ballDur = 800;
    S.ballHoldUntil = 0;
    // La cancha no arrastra cambios ni marcas del partido anterior.
    S.subExits = [];
    S.eventMarkers = [];
    S.pendingSubEntry = null;
    S.subEntries = {};
    resolveKits();
    initPlayers();
    S.playerT0 = performance.now();
    S.playerDur = 1900;
    renderScoreboard();
    renderMarkets();
    renderMyBets();
    renderCommentary(ms.commentary || []);
    renderHighlights(ms.match && ms.match.status === 'settled' ? ms.match.highlights : null);
    updateTextFallback();
    renderPreshow(currentServerTime());
    if (!S.rafId) S.rafId = requestAnimationFrame(frame);
  }

  function resolveKits() {
    var home = S.teams[S.match.homeId], away = S.teams[S.match.awayId];
    var hb = home ? home.colors.primary : '#52e0ae';
    var ab = away ? away.colors.primary : '#ff667c';
    // Contraste de kits validado: si ambos primarios se confunden, la visita usa
    // su secundario; si aun así chocan, se fuerza un blanco/neutro distinguishable.
    if (contrast(hb, ab) < 1.6) {
      var alt = away ? away.colors.secondary : '#f5f5f5';
      ab = contrast(hb, alt) >= 1.6 ? alt : (relLum(hb) > 0.4 ? '#1a1a1a' : '#f5f5f5');
    }
    S.homeKit = hb; S.awayKit = ab;
    S.homeSec = home ? home.colors.secondary : '#111';
    S.awaySec = away ? away.colors.secondary : '#111';
    S.homePattern = home ? home.colors.kit : 'solid';
    S.awayPattern = away ? away.colors.kit : 'solid';
  }

  function initPlayers() {
    S.players = [];
    if (Array.isArray(S.authoritativePlayers) && S.authoritativePlayers.length) {
      syncAuthoritativePlayers(S.authoritativePlayers, false);
      return;
    }
    var hf = S.teams[S.match.homeId] ? S.teams[S.match.homeId].formation : '4-4-2';
    var af = S.teams[S.match.awayId] ? S.teams[S.match.awayId].formation : '4-4-2';
    buildTeam('home', hf, false, S.homeKit, S.homeSec, S.homePattern);
    buildTeam('away', af, true, S.awayKit, S.awaySec, S.awayPattern);
    recomputeTargets(S.ballDest.x, S.ballDest.y);
    S.players.forEach(function (p) { p.baseX = p.destX; p.baseY = p.destY; p.startX = p.destX; p.startY = p.destY; p.renderX = p.destX; p.renderY = p.destY; });
  }
  function syncAuthoritativePlayers(serverPlayers, animate) {
    var previous = {};
    S.players.forEach(function (p) { if (p.id != null) previous[p.id] = p; });
    S.authoritativePlayers = Array.isArray(serverPlayers) ? serverPlayers : [];
    S.players = S.authoritativePlayers.filter(function (p) { return p && p.active && (p.team === 'home' || p.team === 'away'); }).map(function (p, index) {
      var old = previous[p.id];
      var team = p.team;
      var x = Number.isFinite(Number(p.x)) ? clamp(Number(p.x), .01, .99) : .5;
      var y = Number.isFinite(Number(p.y)) ? clamp(Number(p.y), .02, .98) : .5;
      var kitBase = team === 'home' ? S.homeKit : S.awayKit;
      var kitSec = team === 'home' ? S.homeSec : S.awaySec;
      var kitPattern = team === 'home' ? S.homePattern : S.awayPattern;
      var fromX = animate && old ? old.renderX : x;
      var fromY = animate && old ? old.renderY : y;
      var entry = S.subEntries && S.subEntries[p.id];
      if (entry && performance.now() >= entry.until) { delete S.subEntries[p.id]; entry = null; }
      var result = {
        id: p.id, name: p.name, pos: p.pos, role: p.role, team: team, active: true,
        number: p.number, speed: p.speed, stamina: p.stamina, status: p.status,
        seed: index * 7.3 + (team === 'home' ? 100 : 200),
        kitBase: kitBase, kitSec: kitSec, kitPattern: kitPattern, dorsalColor: bestText(kitBase),
        startX: fromX, startY: fromY, baseX: fromX, baseY: fromY,
        destX: x, destY: y, renderX: fromX, renderY: fromY
      };
      // Los fotogramas del servidor llegan cada 500 ms: no deben cortar
      // el recorrido de entrada, pero sí actualizan su destino autoritativo.
      if (entry) {
        result.startX = entry.spot.x; result.startY = entry.spot.y;
        result.t0 = entry.t0; result.dur = SUB_WALK_MS;
      }
      return result;
    });
  }
  function buildTeam(team, formation, mirror, base, sec, pattern) {
    slots(formation).forEach(function (slot, i) {
      S.players.push({
        team: team, mirror: mirror, slot: slot, number: i + 1, seed: (team === 'home' ? 1 : 2) * 100 + i * 7.3,
        kitBase: base, kitSec: sec, kitPattern: pattern, dorsalColor: bestText(base),
        baseX: .5, baseY: .5, startX: .5, startY: .5, destX: .5, destY: .5, renderX: .5, renderY: .5
      });
    });
  }
  function recomputeTargets(bx, by) {
    if (Array.isArray(S.authoritativePlayers) && S.authoritativePlayers.length) {
      var byId = {};
      S.authoritativePlayers.forEach(function (p) { if (p && p.id != null) byId[p.id] = p; });
      S.players.forEach(function (p) {
        var authoritative = byId[p.id];
        if (!authoritative || !authoritative.active) return;
        p.startX = p.renderX; p.startY = p.renderY;
        p.destX = clamp(Number(authoritative.x), .01, .99);
        p.destY = clamp(Number(authoritative.y), .02, .98);
      });
      return;
    }
    S.players.forEach(function (p) {
      var t = targetFor(p.slot, p.mirror, bx, by);
      p.startX = p.baseX; p.startY = p.baseY; p.destX = t.x; p.destY = t.y;
    });
  }

  function movePlayerTo(id, point, dur) {
    if (!point || !Number.isFinite(Number(point.x)) || !Number.isFinite(Number(point.y))) return;
    var player = S.players.find(function (p) { return p.id === id; });
    if (!player) return;
    player.startX = player.renderX;
    player.startY = player.renderY;
    var targetX = clamp(Number(point.x), .01, .99);
    var targetY = clamp(Number(point.y), .02, .98);
    var moveDist = Math.hypot(targetX - player.renderX, targetY - player.renderY);
    player.destX = targetX;
    player.destY = targetY;
    player.t0 = performance.now();
    player.dur = dur ? Math.max(dur, moveDist * 1600) : Math.max(600, moveDist * 1400);
  }

  // ===== Ciclo de render (tweening 60 fps) =====
  function frame(now) {
    S.rafId = requestAnimationFrame(frame);
    var v2 = Boolean(S.match && S.match.engine === 'v2');

    // Balón
    var bDur = S.ballDur || 800;
    var bp = clamp((now - (S.ballT0 || now)) / bDur, 0, 1);
    var be = reduced.matches ? 1 : v2 ? bp : easeOutCubic(bp);
    S.ball.x = lerp(S.ballStart.x, S.ballDest.x, be);
    S.ball.y = lerp(S.ballStart.y, S.ballDest.y, be);

    // Portador del balón
    var carrier = null;
    if (S.ballCarrierId != null) {
      carrier = S.players.find(function (p) { return p.id === S.ballCarrierId; });
    }

    // Jugadores
    var pDur = S.playerDur || TICK_MS;
    var pGlobal = clamp((now - (S.playerT0 || now)) / pDur, 0, 1);
    var eGlobal = reduced.matches ? 1 : v2 ? pGlobal : easeOutCubic(pGlobal);

    for (var i = 0; i < S.players.length; i++) {
      var pl = S.players[i];
      var pe = eGlobal;
      if (pl.dur) {
        var pIndiv = clamp((now - (pl.t0 || now)) / pl.dur, 0, 1);
        pe = reduced.matches ? 1 : easeOutCubic(pIndiv);
      }
      pl.baseX = lerp(pl.startX, pl.destX, pe);
      pl.baseY = lerp(pl.startY, pl.destY, pe);
      if (v2 || reduced.matches || S.playStopped) {
        pl.renderX = pl.baseX; pl.renderY = pl.baseY;
      } else if (carrier && pl.id === carrier.id) {
        pl.renderX = pl.baseX; pl.renderY = pl.baseY;
      } else {
        pl.renderX = clamp(pl.baseX + Math.sin(now / 900 + pl.seed) * 0.002, .01, .99);
        pl.renderY = clamp(pl.baseY + Math.cos(now / 1000 + pl.seed * 1.3) * 0.002, .02, .98);
      }
    }

    if (!v2 && carrier && !S.playStopped) {
      if (bp >= 0.8 || (Math.hypot(S.ballDest.x - S.ballStart.x, S.ballDest.y - S.ballStart.y) < 0.06)) {
        var dir = carrier.team === 'home' ? 1 : -1;
        S.ball.x = clamp(carrier.renderX + dir * 0.012, -0.01, 1.01);
        S.ball.y = carrier.renderY;
        S.ballStart.x = S.ball.x; S.ballStart.y = S.ball.y;
        S.ballDest.x = S.ball.x; S.ballDest.y = S.ball.y;
      }
    }

    // Avance suave del reloj en vivo
    if (S.match && ['live', 'halftime', 'extra_time', 'shootout'].indexOf(S.match.status) >= 0) {
      if (!S.playStopped && Number.isFinite(S.serverMinute) && Number.isFinite(S.minuteReceivedAt)) {
        var elapsedSec = (now - S.minuteReceivedAt) / 1000;
        var currentSimMin = Math.min(90, Math.max(1, Math.floor(S.serverMinute + elapsedSec / (v2 ? 15 : 10))));
        if (currentSimMin !== S.minute) {
          S.minute = currentSimMin;
          renderScoreboard();
        }
      }
    }

    draw(now);
  }

  var ctx = null, pitchCanvas = null;
  function initPitchCanvas() {
    var c = el['est-pitch'];
    if (!c || !c.getContext) { el['est-canvas-wrap'].innerHTML = '<p class="est-muted" style="padding:20px">Tu navegador no admite canvas. Usa el texto alternativo del partido más abajo.</p>'; return; }
    ctx = c.getContext('2d');
    pitchCanvas = document.createElement('canvas'); pitchCanvas.width = W; pitchCanvas.height = H;
    drawPitch(pitchCanvas.getContext('2d'));
    S.pitchCache = pitchCanvas;
    if (!S.rafId) S.rafId = requestAnimationFrame(frame);
    drawPlaceholder();
  }
  function drawPlaceholder() {
    if (!ctx) return;
    ctx.drawImage(pitchCanvas, 0, 0);
    ctx.fillStyle = 'rgba(5,9,11,.55)'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#e5bd72'; ctx.font = '700 30px ' + font();
    ctx.textAlign = 'center'; ctx.fillText('Elige un partido para ver la cancha', W / 2, H / 2);
    ctx.font = '400 16px ' + font(); ctx.fillStyle = '#91a29f';
    ctx.fillText('Liga Estadio MonteCristo · 16 clubes · 30 jornadas', W / 2, H / 2 + 30);
  }

  function drawPitch(g) {
    // Césped con franjas alternas.
    g.fillStyle = '#0a5a45'; g.fillRect(0, 0, W, H);
    var bands = 10;
    for (var i = 0; i < bands; i++) {
      if (i % 2 === 0) continue;
      g.fillStyle = 'rgba(255,255,255,.035)';
      g.fillRect(nx(i / bands), ny(0), nx((i + 1) / bands) - nx(i / bands), FIELD_H);
    }
    g.strokeStyle = 'rgba(153,245,213,.55)'; g.lineWidth = 2;
    // Perímetro.
    g.strokeRect(nx(0), ny(0), FIELD_W, FIELD_H);
    // Mitad de cancha.
    line(g, nx(.5), ny(0), nx(.5), ny(1));
    // Círculo central (9.15 m).
    ellipse(g, nx(.5), ny(.5), 9.15 / 105 * FIELD_W, 9.15 / 68 * FIELD_H);
    dot(g, nx(.5), ny(.5), 3);
    // Áreas y metas en ambos extremos.
    [0, 1].forEach(function (side) {
      var dir = side === 0 ? 1 : -1, gx = side === 0 ? 0 : 1;
      // Área grande 16.5 m × 40.32 m.
      var boxD = 16.5 / 105, boxW = 40.32 / 68;
      var x0 = side === 0 ? nx(0) : nx(1 - boxD), y0 = ny(.5 - boxW / 2);
      g.strokeRect(x0, y0, nx(boxD) - nx(0), ny(.5 + boxW / 2) - y0);
      // Área chica 5.5 m × 18.32 m.
      var sD = 5.5 / 105, sW = 18.32 / 68;
      var sx0 = side === 0 ? nx(0) : nx(1 - sD);
      g.strokeRect(sx0, ny(.5 - sW / 2), nx(sD) - nx(0), ny(.5 + sW / 2) - ny(.5 - sW / 2));
      // Punto penal (11 m).
      dot(g, nx(gx + dir * 11 / 105), ny(.5), 3);
      // Semicírculo del área (9.15 m desde el punto penal).
      g.beginPath();
      var cxp = nx(gx + dir * 11 / 105), rx = 9.15 / 105 * FIELD_W, ry = 9.15 / 68 * FIELD_H;
      g.ellipse(cxp, ny(.5), rx, ry, 0, side === 0 ? -Math.PI / 2.6 : Math.PI - Math.PI / 2.6, side === 0 ? Math.PI / 2.6 : Math.PI + Math.PI / 2.6);
      g.stroke();
      // Portería (7.32 m de ancho) con red dibujada hacia fuera del campo: el
      // balón del gol descansa dentro de esta red y no por detrás de ella.
      var goalW = 7.32 / 68;
      var gy0 = ny(.5 - goalW / 2), gy1 = ny(.5 + goalW / 2);
      var gLine = side === 0 ? nx(0) : nx(1);
      var netX0 = side === 0 ? gLine - GOAL_NET_PX : gLine;
      g.fillStyle = 'rgba(226,240,236,.16)';
      g.fillRect(netX0, gy0, GOAL_NET_PX, gy1 - gy0);
      g.save();
      g.beginPath(); g.rect(netX0, gy0, GOAL_NET_PX, gy1 - gy0); g.clip();
      g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 1;
      for (var mesh = -GOAL_NET_PX; mesh < GOAL_NET_PX * 2; mesh += 4) {
        g.beginPath();
        g.moveTo(netX0 + mesh, gy0);
        g.lineTo(netX0 + mesh + (gy1 - gy0), gy1);
        g.stroke();
      }
      g.restore();
      // Postes y travesaño (visto desde el cielo, el arco es la línea de meta).
      g.fillStyle = 'rgba(229,189,114,.95)';
      g.fillRect(gLine - 1.5, gy0, 3, gy1 - gy0);
      // Arcos de esquina.
      [[0, 0], [0, 1], [1, 0], [1, 1]].forEach(function () {});
    });
    // Arcos de esquina (1 m).
    cornerArc(g, nx(0), ny(0), 0, Math.PI / 2); cornerArc(g, nx(1), ny(0), Math.PI / 2, Math.PI);
    cornerArc(g, nx(1), ny(1), Math.PI, Math.PI * 1.5); cornerArc(g, nx(0), ny(1), Math.PI * 1.5, TAU);
  }
  function line(g, x1, y1, x2, y2) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
  function ellipse(g, cx, cy, rx, ry) { g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); g.stroke(); }
  function dot(g, cx, cy, r) { g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fillStyle = 'rgba(153,245,213,.6)'; g.fill(); }
  function cornerArc(g, cx, cy, a0, a1) { g.beginPath(); g.arc(cx, cy, 1 / 105 * FIELD_W, a0, a1); g.stroke(); }

  function draw(now) {
    if (!ctx) return;
    ctx.drawImage(pitchCanvas, 0, 0);
    if (!S.match) { drawPlaceholder(); return; }
    // Destello de gol.
    if (now < S.goalFlashUntil) { ctx.fillStyle = 'rgba(229,189,114,' + (0.18 * (S.goalFlashUntil - now) / 1400) + ')'; ctx.fillRect(0, 0, W, H); }
    // Jugadores (posesión contorneada).
    S.players.forEach(function (pl) {
      var inPoss = S.ballCarrierId != null ? pl.id === S.ballCarrierId : pl.team === S.possessionTeam;
      drawPlayer(pl, inPoss);
    });
    drawSubExits(now);
    drawBall(now);
    drawEventMarkers(now);
  }
  function drawPlayer(pl, inPoss) {
    var cx = nx(pl.renderX), cy = ny(pl.renderY), r = PLAYER_R;
    // Sombra proyectada del jugador
    ctx.beginPath(); ctx.ellipse(cx, cy + r * .55, r * .95, r * .42, 0, 0, TAU); ctx.fillStyle = 'rgba(0,0,0,.32)'; ctx.fill();

    // Cuerpo / camiseta
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip();
    ctx.fillStyle = pl.kitBase; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    drawKit(pl, cx, cy, r);
    ctx.restore();

    // Contorno (resaltado dorado para el poseedor del balón)
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.lineWidth = inPoss ? 2.6 : 1.4;
    ctx.strokeStyle = inPoss ? '#ffe3a5' : 'rgba(0,0,0,.55)'; ctx.stroke();

    // Mirada y orientación táctica dinámica
    var defaultDir = pl.team === 'home' ? 1 : -1;
    var ballDx = nx(S.ball.x) - cx, ballDy = ny(S.ball.y) - cy;
    var ballDist = Math.hypot(ballDx, ballDy);

    var lookAngle;
    if (inPoss) {
      // El portador orienta la mirada hacia el arco rival
      var goalX = pl.team === 'home' ? nx(1) : nx(0);
      var goalY = ny(0.5);
      lookAngle = Math.atan2(goalY - cy, goalX - cx);
    } else if (ballDist > 6 && ballDist < 380) {
      // Los jugadores sin balón orientan la mirada hacia el juego activo
      lookAngle = Math.atan2(ballDy, ballDx);
    } else {
      // Orientación por defecto del equipo
      lookAngle = defaultDir > 0 ? 0 : Math.PI;
    }

    var dotX = cx + Math.cos(lookAngle) * (r * 0.78);
    var dotY = cy + Math.sin(lookAngle) * (r * 0.78);

    ctx.beginPath(); ctx.arc(dotX, dotY, inPoss ? 2.8 : 2.2, 0, TAU);
    ctx.fillStyle = inPoss ? '#ffe3a5' : 'rgba(255,255,255,.85)'; ctx.fill();
    if (inPoss) {
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.stroke();
    }

    // Recién ingresado: aro discontinuo mientras camina desde la banda, para
    // que el cambio se identifique en la cancha igual que en el relato.
    if (S.subEntries && S.subEntries[pl.id] && performance.now() < S.subEntries[pl.id].until) {
      ctx.beginPath(); ctx.arc(cx, cy, r + 4.5, 0, TAU);
      ctx.lineWidth = 2; ctx.setLineDash([4, 3]); ctx.strokeStyle = '#ffe3a5'; ctx.stroke();
      ctx.setLineDash([]);
    }

    // Número dorsal
    ctx.fillStyle = pl.dorsalColor; ctx.font = '700 ' + Math.round(r * .95) + 'px ' + font();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(pl.number), cx, cy + .5);
  }
  function drawKit(pl, cx, cy, r) {
    var s = pl.kitSec; ctx.fillStyle = s;
    if (pl.kitPattern === 'stripes') { for (var i = -2; i <= 2; i++) if (i % 2 !== 0) ctx.fillRect(cx + i * (r / 2.5) - r / 5, cy - r, r / 2.6, r * 2); }
    else if (pl.kitPattern === 'hoops') { for (var j = -1; j <= 1; j += 2) ctx.fillRect(cx - r, cy + j * (r / 2.4) - r / 5, r * 2, r / 2.6); }
    else if (pl.kitPattern === 'sash') { ctx.save(); ctx.translate(cx, cy); ctx.rotate(-Math.PI / 4); ctx.fillRect(-r * .3, -r * 1.5, r * .6, r * 3); ctx.restore(); }
    else if (pl.kitPattern === 'halved') { ctx.fillRect(cx, cy - r, r, r * 2); }
  }
  function drawBall(now) {
    // Los goles se dibujan dentro de la red: `ballPitchX` mete en la portería
    // cualquier balón que el motor dejó más allá de la línea de meta.
    var bx = nx(ballPitchX(S.ball.x)), by = ny(S.ball.y);
    var bDur = S.ballDur || 800;
    var p = clamp((now - (S.ballT0 || now)) / bDur, 0, 1);
    var dist = Math.hypot(S.ballDest.x - S.ballStart.x, S.ballDest.y - S.ballStart.y);

    // Elevación parabólica 2.5D para pases y tiros largos (puro renderizado en canvas):
    var arcHeight = (!reduced.matches && !S.playStopped && dist > 0.08)
      ? Math.sin(p * Math.PI) * Math.min(22, dist * 55)
      : 0;

    // Estela de tiro o pase largo:
    if (!reduced.matches && !S.playStopped && p < 1 && dist > 0.05) {
      ctx.beginPath();
      ctx.moveTo(nx(ballPitchX(S.ballStart.x)), ny(S.ballStart.y));
      ctx.quadraticCurveTo(
        (nx(S.ballStart.x) + bx) / 2,
        (ny(S.ballStart.y) + by) / 2 - arcHeight * 0.8,
        bx,
        by - arcHeight
      );
      ctx.strokeStyle = 'rgba(229,189,114,' + (0.22 * (1 - p)) + ')';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // Sombra sobre el césped (permanece en el suelo y se atenúa con la altura):
    var shadowR = Math.max(2, BALL_R * (1 - arcHeight * 0.025));
    var shadowAlpha = Math.max(0.12, 0.35 * (1 - arcHeight * 0.03));
    ctx.beginPath();
    ctx.ellipse(bx, by + 1, shadowR + 2, shadowR * 0.65, 0, 0, TAU);
    ctx.fillStyle = 'rgba(0,0,0,' + shadowAlpha + ')';
    ctx.fill();

    // Balón elevado:
    var visualY = by - arcHeight;
    var visualR = BALL_R + (arcHeight * 0.08);

    ctx.beginPath(); ctx.arc(bx, visualY, visualR, 0, TAU); ctx.fillStyle = '#ffe3a5'; ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = '#0a5a45'; ctx.stroke();

    if (!reduced.matches) {
      ctx.save();
      ctx.translate(bx, visualY);
      ctx.rotate(now / 300);
      ctx.beginPath(); ctx.moveTo(-visualR, 0); ctx.lineTo(visualR, 0);
      ctx.strokeStyle = 'rgba(10,90,69,.6)'; ctx.stroke();
      ctx.restore();
    }
  }

  // ===== Marcador / reloj =====
  function phaseLabel(ph) {
    return ({
      kickoff: 'Inicio', first_half: '1T', halftime: 'Descanso', second_half: '2T',
      build_up: 'En juego', attack: 'Ataque', danger: 'Peligro', set_piece: 'Balón parado',
      goal_celebration: 'Gol', extra_time: 'Prórroga', shootout: 'Penales', ended: 'Final', pre: '—'
    })[ph] || ph;
  }
  // Reloj: si el árbitro ya anunció el agregado de esta mitad, se muestra como
  // «45+4'» / «90+3'»; si no, el minuto en juego de siempre.
  function clockMinuteLabel() {
    if (S.stoppage && S.stoppage.added) {
      var base = S.stoppage.half === 1 ? 45 : 90;
      return base + '+' + S.stoppage.added + "'";
    }
    return S.minute + "'";
  }
  // Ambas versiones del motor representan la segunda amarilla de forma distinta.
  function copyMatchCards(cards) {
    return { home: cards && Array.isArray(cards.home) ? cards.home.slice() : [],
      away: cards && Array.isArray(cards.away) ? cards.away.slice() : [] };
  }
  function renderTeamCards(side) {
    var container = el['cards-' + side];
    var cards = S.cards && S.cards[side] || [];
    var yellow = 0, red = 0;
    cards.forEach(function (card) {
      if (card.type === 'yellow' || card.type === 'yellow_card' || card.type === 'second_yellow') yellow++;
      if (card.type === 'red' || card.type === 'red_card' || card.type === 'second_yellow') red++;
    });
    container.hidden = !yellow && !red;
    container.innerHTML = (yellow ? '<span class="est-card-count yellow" aria-label="' + yellow + ' tarjetas amarillas">' + yellow + '</span>' : '')
      + (red ? '<span class="est-card-count red" aria-label="' + red + ' tarjetas rojas">' + red + '</span>' : '');
  }
  function renderScoreboard() {
    if (!S.match) return;
    setScoreboardCrest('crest-home', S.match.homeId, S.homeKit);
    setScoreboardCrest('crest-away', S.match.awayId, S.awayKit);
    el['name-home'].textContent = teamFull(S.match.homeId); el['name-away'].textContent = teamFull(S.match.awayId);
    el['score-home'].textContent = S.score.home; el['score-away'].textContent = S.score.away;
    renderTeamCards('home'); renderTeamCards('away');
    var live = ['live', 'halftime', 'extra_time', 'shootout'].indexOf(S.match.status) >= 0;
    var isV2Clock = S.match.engine === 'v2' && S.clockLabel != null;
    var clockMinute = isV2Clock ? S.clockLabel + (S.clockLabel === 'PEN' ? '' : "'") : clockMinuteLabel();
    var shootoutLabel = S.shootout ? 'Penales ' + Number(S.shootout.home) + '–' + Number(S.shootout.away) : null;
    el['est-clock'].textContent = shootoutLabel && (S.phase === 'shootout' || !live) ? shootoutLabel
      : live ? clockMinute + ' ' + phaseLabel(S.phase) : (STATUS_LABEL[S.match.status] || '—');
    el['est-market-phase'].textContent = live ? 'En vivo' : 'Pre-partido';
    el['est-pitch'].setAttribute('aria-label', 'Cancha cenital. ' + teamFull(S.match.homeId) + ' ' + S.score.home + ' – ' + S.score.away + ' ' + teamFull(S.match.awayId) + '. Minuto ' + clockMinute + ', ' + phaseLabel(S.phase) + (shootoutLabel ? '. ' + shootoutLabel : '') + '.');
  }

  // ===== Relato hablado =====
  // La voz es opt-in: los navegadores pueden bloquear el audio automático y el
  // oyente decide cuándo activarlo. Las intervenciones usan una cola propia para
  // mantener los turnos (narrador -> analista), nunca se lanzan en paralelo.
  var COMMENTARY_SPEECH_QUEUE_LIMIT = 4;
  // Sincronía con el partido (§9): la cabina habla de lo que está pasando, no
  // de lo que ya pasó. Una línea que no cabe en este margen se omite en voz
  // alta — el texto sigue en el panel — y un gol adelanta a toda la cola.
  var COMMENTARY_SPEECH_MAX_WAIT_MS = 5000;
  // Antigüedad máxima con la que una línea todavía se narra, por relevancia.
  var COMMENTARY_SPEECH_STALE_MS = { high: 25000, medium: 12000, normal: 8000 };
  // Elección manual de la voz del narrador: se guarda para que la próxima visita
  // respete lo que el oyente prefirió escuchar.
  var COMMENTARY_NARRATOR_VOICE_KEY = 'montecristo-estadio-narrator-voice';
  var commentarySpeech = {
    queue: [], active: null, activeItem: null, startedAt: 0, activeCard: null, timer: null, watchdog: null, token: 0, lastVoice: null,
    voices: { narrador: null, analista: null }, narratorProfile: null, narratorChoice: null,
    options: [], listenersBound: false, buttonBound: false
  };
  function commentarySpeechSupported() {
    return Boolean(window.speechSynthesis && typeof window.speechSynthesis.speak === 'function' &&
      typeof window.SpeechSynthesisUtterance === 'function');
  }
  // La Web Speech API no expone el género de la voz, así que se infiere del
  // nombre. La mesa de comentaristas de MonteCristo es masculina: si el navegador
  // ofrece voces masculinas en español se eligen esas; si solo hay femeninas o
  // sin nombre reconocible, se conserva la voz y se baja el tono como respaldo.
  // Este criterio es SOLO del relato del partido: la inauguración del Balón de Oro
  // y la ceremonia final usan sus pistas pregrabadas en voz femenina y no pasan
  // por aquí.
  var COMMENTARY_MALE_NAMES = ['jorge', 'raul', 'diego', 'pablo', 'miguel', 'carlos', 'juan', 'andres',
    'alex', 'enrique', 'santiago', 'gonzalo', 'javier', 'manuel', 'pedro', 'ricardo', 'fernando',
    'alvaro', 'david', 'daniel', 'jose', 'mario', 'hugo', 'gerardo', 'arturo', 'roberto', 'eduardo',
    'marco', 'antonio', 'francisco', 'sergio', 'ivan', 'rodrigo', 'emilio', 'tomas', 'julio', 'oscar',
    'ruben', 'alfonso', 'armando', 'bruno', 'cesar', 'esteban', 'felipe', 'gabriel', 'hector', 'ignacio',
    'joaquin', 'leonardo', 'lorenzo', 'mauricio', 'nicolas', 'ramon', 'sabino', 'salvador', 'victor'];
  var COMMENTARY_FEMALE_NAMES = ['sabina', 'paulina', 'monica', 'marisol', 'esperanza', 'salome',
    'helena', 'laura', 'lupe', 'penelope', 'camila', 'sofia', 'isabela', 'ximena', 'valentina',
    'renata', 'dalia', 'elena', 'lucia', 'carmen', 'beatriz', 'clara', 'estrella', 'irene', 'nuria',
    'pilar', 'rocio', 'triana', 'vera', 'yolanda', 'zira', 'linda', 'heather', 'samantha', 'victoria',
    'karen', 'moira', 'tessa', 'fiona', 'milena', 'daria', 'katya', 'alva', 'klara', 'sara', 'hanna',
    'maria', 'ana', 'andrea', 'angelica', 'carla', 'cecilia', 'daniela', 'fabiola', 'gabriela', 'ines',
    'jimena', 'lorena', 'magdalena', 'nadia', 'olga', 'patricia', 'regina', 'silvia', 'teresa',
    'veronica', 'mexicana', 'femenina', 'mujer'];
  function normalizeVoiceWord(word) {
    var text = String(word || '');
    if (text.normalize) text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return text.toLowerCase();
  }
  // 'm' masculina, 'f' femenina, '' desconocida (nombre neutro o genérico).
  function commentaryVoiceGender(voice) {
    var words = normalizeVoiceWord(voice && voice.name).split(/[^a-z0-9]+/).filter(Boolean);
    if (words.some(function (w) { return COMMENTARY_MALE_NAMES.indexOf(w) >= 0; })) return 'm';
    if (words.some(function (w) { return COMMENTARY_FEMALE_NAMES.indexOf(w) >= 0; })) return 'f';
    return '';
  }
  // Un catálogo de voces del sistema no dice cuál suena natural: unas son
  // concatenativas viejas (Microsoft Sabina/Raúl o Google español de la era
  // antigua) y otras son neuronales. Aquí se puntúa la naturalidad por el nombre
  // que publica cada navegador y se le da al NARRADOR la voz más natural
  // disponible, que es quien habla más y a quien el oyente nota metálico.
  // El ANALISTA conserva la misma voz y el mismo tono de siempre: suena natural
  // y no debe moverse al tocar la cabina.
  var COMMENTARY_NEURAL_MARKS = ['natural', 'neural', 'online', 'multilingual', 'premium',
    'enhanced', 'wavenet', 'journey', 'generative', 'studio', 'cloud', 'expressive'];
  // Solo voces concatenativas conocidas del español (Windows SAPI y motores de
  // código abierto). Todo lo demás se juzga por las marcas de arriba y por si
  // la voz es local o de red.
  var COMMENTARY_LEGACY_VOICES = ['sabina', 'helena', 'laura', 'pablo', 'raul', 'raulito',
    'espeak', 'festival', 'pico', 'compact', 'monotone'];
  function commentaryVoiceNaturalness(voice) {
    var words = normalizeVoiceWord(voice && voice.name).split(/[^a-z0-9]+/).filter(Boolean);
    var score = 0;
    words.forEach(function (word) {
      if (COMMENTARY_NEURAL_MARKS.indexOf(word) >= 0) score += 5;
      if (COMMENTARY_LEGACY_VOICES.indexOf(word) >= 0) score -= 5;
    });
    // Las voces de red suelen ser las neuronales de Microsoft/Google; las voces
    // locales suelen ser las viejas del sistema. Es la señal más fiable en los
    // navegadores que no dicen nada del motor.
    if (voice && voice.localService === false) score += 3;
    // Una voz que no es de español de México se nota forzada en «¡Gol de…!»; se
    // castiga sin descartarla.
    if (!/^es[-_]MX$/i.test(voice && voice.lang || '')) score -= 1;
    return score;
  }
  // Orden histórico (masculina > desconocida > femenina; es-MX antes que otro
  // español; después el orden del navegador). Es el que fija al analista.
  function legacyRankCommentaryVoices(list) {
    return list.map(function (voice, index) {
      var gender = commentaryVoiceGender(voice);
      var genderRank = gender === 'm' ? 0 : (gender === 'f' ? 2 : 1);
      var mexican = /^es[-_]MX$/i.test(voice.lang || '') ? 0 : 1;
      return { voice: voice, index: index, key: genderRank * 2 + mexican };
    }).sort(function (a, b) { return a.key - b.key || a.index - b.index; }).map(function (entry) { return entry.voice; });
  }
  // Orden del narrador: naturalidad primero y, entre iguales, el orden histórico.
  function rankCommentaryVoices(list) {
    var legacyOrder = legacyRankCommentaryVoices(list);
    return list.map(function (voice) {
      return { voice: voice, score: commentaryVoiceNaturalness(voice), legacy: legacyOrder.indexOf(voice) };
    }).sort(function (a, b) { return (b.score - a.score) || (a.legacy - b.legacy); })
      .map(function (entry) { return entry.voice; });
  }
  function refreshCommentaryVoices() {
    var api = window.speechSynthesis;
    if (!api || typeof api.getVoices !== 'function') return;
    var voices = [];
    try { voices = api.getVoices() || []; } catch (_) {}
    var spanish = voices.filter(function (voice) { return /^es(?:[-_]|$)/i.test(voice.lang || ''); });
    if (!spanish.length) {
      commentarySpeech.voices.narrador = null;
      commentarySpeech.voices.analista = null;
      commentarySpeech.narratorProfile = null;
      return;
    }
    // Analista: la segunda voz del orden histórico, EXACTAMENTE igual que antes.
    // Esa voz ya suena natural para el oyente y no se debe mover.
    var legacy = legacyRankCommentaryVoices(spanish);
    var analyst = legacy[1] || legacy[0] || null;
    commentarySpeech.voices.analista = analyst;
    // Narrador: la voz más natural del navegador. Si empata con la del analista
    // y hay otra igual de buena, se toma esa para no perder el segundo timbre;
    // si no hay otra, se reusa la del analista —la que el oyente ya aprobó—
    // antes que caer en una voz metálica.
    var natural = rankCommentaryVoices(spanish);
    var top = natural[0] || null;
    if (top && top === analyst) {
      // La mejor voz ya la usa el analista: se toma otra igual de natural, pero
      // solo si no es femenina (la cabina histórica es masculina).
      var alternate = natural.filter(function (voice) {
        return voice !== top && commentaryVoiceNaturalness(voice) === commentaryVoiceNaturalness(top) &&
          commentaryVoiceGender(voice) !== 'f';
      })[0];
      if (alternate) top = alternate;
    }
    // La elección manual manda: si la voz elegida sigue instalada, se usa esa.
    var chosen = commentaryChosenVoice(spanish);
    if (chosen) top = chosen;
    commentarySpeech.voices.narrador = top;
    commentarySpeech.narratorProfile = commentaryNarratorProfile(top);
    commentarySpeech.options = natural;
    updateCommentaryVoicePicker();
  }
  // Voz elegida por el oyente (guardada entre visitas). Se identifica por nombre
  // y idioma porque los objetos SpeechSynthesisVoice no sobreviven a la recarga.
  function commentaryVoiceKey(voice) {
    return voice ? String(voice.name || '') + '|' + String(voice.lang || '') : '';
  }
  function readCommentaryVoiceChoice() {
    if (commentarySpeech.narratorChoice !== null) return commentarySpeech.narratorChoice;
    var stored = null;
    try { stored = localStorage.getItem(COMMENTARY_NARRATOR_VOICE_KEY); } catch (_) { stored = null; }
    commentarySpeech.narratorChoice = stored || '';
    return commentarySpeech.narratorChoice;
  }
  function commentaryChosenVoice(list) {
    var wanted = readCommentaryVoiceChoice();
    if (!wanted) return null;
    return list.filter(function (voice) { return commentaryVoiceKey(voice) === wanted; })[0] || null;
  }
  // El selector solo aparece cuando hay de dónde elegir; con una sola voz en
  // español no se muestra un control inútil.
  function updateCommentaryVoicePicker() {
    var wrap = el['est-commentary-voice-picker-wrap'];
    var select = el['est-commentary-voice-picker'];
    if (!wrap || !select) return;
    var options = commentarySpeech.options || [];
    if (options.length < 2) { wrap.hidden = true; select.innerHTML = ''; return; }
    var current = commentaryVoiceKey(commentarySpeech.voices.narrador);
    var chosen = readCommentaryVoiceChoice();
    select.innerHTML = options.map(function (voice) {
      var key = commentaryVoiceKey(voice);
      var natural = commentaryVoiceNaturalness(voice) >= 0;
      var label = String(voice.name || 'Voz').replace(/\s*\(Natural\)\s*/i, ' ');
      if (!natural) label += ' (voz antigua)';
      return '<option value="' + esc(key) + '"' + (chosen ? key === chosen : key === current ? ' selected' : '') + '>' + esc(label) + '</option>';
    }).join('');
    wrap.hidden = false;
  }
  function setCommentaryNarratorVoice(key) {
    commentarySpeech.narratorChoice = String(key || '');
    try {
      if (commentarySpeech.narratorChoice) localStorage.setItem(COMMENTARY_NARRATOR_VOICE_KEY, commentarySpeech.narratorChoice);
      else localStorage.removeItem(COMMENTARY_NARRATOR_VOICE_KEY);
    } catch (_) { /* almacenamiento bloqueado: la elección vale solo esta sesión */ }
    refreshCommentaryVoices();
    if (!S.commentaryVoiceOn) { setCommentaryVoiceEnabled(true); return; }
    // Se corta el turno actual para no mezclar dos voces en la misma frase; la
    // cola se vacía porque ya pertenece a la voz anterior.
    cancelCommentarySpeech();
    toast('Voz del narrador cambiada.', '');
  }
  // Cómo debe sonar el narrador. Con una voz natural se usa tal cual —sin bajar
  // ni forzar el tono—, que es justo lo que la hace sonar humana; con una voz
  // metálica se corrige lo mínimo para que no suene plana.
  function commentaryNarratorProfile(voice) {
    if (!voice) return { voice: null, natural: false, pitch: 1, rate: 1.03 };
    var natural = commentaryVoiceNaturalness(voice) >= 0;
    var masculine = commentaryVoiceGender(voice) === 'm';
    if (natural) return { voice: voice, natural: true, pitch: 1, rate: 1.02 };
    return { voice: voice, natural: false, pitch: masculine ? .98 : .9, rate: 1 };
  }
  // Tono: el analista conserva el criterio de siempre, una voz masculina se usa
  // tal cual y una femenina o sin identificar se baja para acercarla a la mesa.
  function commentaryVoicePitch(role, voice) {
    if (role === 'narrador') {
      var profile = commentarySpeech.narratorProfile;
      return (profile && profile.voice === voice ? profile : commentaryNarratorProfile(voice)).pitch;
    }
    return commentaryVoiceGender(voice) === 'm' ? .94 : .8;
  }
  function commentaryVoiceRate(role, voice) {
    if (role !== 'narrador') return .97;
    var profile = commentarySpeech.narratorProfile;
    return (profile && profile.voice === voice ? profile : commentaryNarratorProfile(voice)).rate;
  }
  function updateCommentaryVoiceButton() {
    var button = el['est-commentary-voice'];
    if (!button) return;
    var label = button.querySelector('.est-commentary-voice-label');
    var icon = button.querySelector('.est-commentary-voice-icon');
    var supported = commentarySpeechSupported();
    button.disabled = !supported;
    button.setAttribute('aria-pressed', String(Boolean(S.commentaryVoiceOn)));
    button.setAttribute('aria-label', supported
      ? (S.commentaryVoiceOn ? 'Silenciar voces del relato' : 'Activar voces del relato')
      : 'Voces no disponibles en este navegador');
    button.title = supported
      ? (S.commentaryVoiceOn ? 'Silenciar la narración hablada' : 'Activar narración hablada en español')
      : 'Este navegador no ofrece síntesis de voz.';
    if (label) label.textContent = supported ? (S.commentaryVoiceOn ? 'Silenciar voces' : 'Activar voces') : 'Voz no disponible';
    if (icon) icon.textContent = S.commentaryVoiceOn ? '◖' : '◗';
  }
  function setupCommentarySpeech() {
    updateCommentaryVoiceButton();
    var api = window.speechSynthesis;
    if (!api || commentarySpeech.listenersBound) return;
    commentarySpeech.listenersBound = true;
    refreshCommentaryVoices();
    if (typeof api.addEventListener === 'function') api.addEventListener('voiceschanged', refreshCommentaryVoices);
    else api.onvoiceschanged = refreshCommentaryVoices;
  }
  function updateCommentaryMuteStyles() {
    if (!el['est-commentary']) return;
    Array.prototype.forEach.call(el['est-commentary'].querySelectorAll('.est-cmt'), function (node) {
      node.classList.toggle('muted-all', S.muted);
    });
  }
  function cancelCommentarySpeech() {
    commentarySpeech.token++;
    commentarySpeech.queue.length = 0;
    if (commentarySpeech.timer) clearTimeout(commentarySpeech.timer);
    commentarySpeech.timer = null;
    if (commentarySpeech.watchdog) clearTimeout(commentarySpeech.watchdog);
    commentarySpeech.watchdog = null;
    commentarySpeech.lastVoice = null;
    if (commentarySpeech.activeCard) commentarySpeech.activeCard.classList.remove('is-speaking');
    commentarySpeech.active = null;
    commentarySpeech.activeItem = null;
    commentarySpeech.activeCard = null;
    setCommentaryMusicDuck(false);
    var api = window.speechSynthesis;
    if (!newsSpeech.enabled && api && typeof api.cancel === 'function') {
      try { api.cancel(); } catch (_) {}
    }
  }
  function setCommentaryVoiceEnabled(enabled, notify) {
    if (enabled && !commentarySpeechSupported()) {
      updateCommentaryVoiceButton();
      if (notify !== false) toast('La narración por voz no está disponible en este navegador.', '');
      return false;
    }
    S.commentaryVoiceOn = Boolean(enabled);
    S.muted = !S.commentaryVoiceOn;
    updateCommentaryMuteStyles();
    updateCommentaryVoiceButton();
    if (S.commentaryVoiceOn) {
      refreshCommentaryVoices();
      try { window.speechSynthesis.resume(); } catch (_) {}
      if (notify !== false) toast('Voces activadas. Narrador y analista hablarán por turnos.', '');
    } else {
      cancelCommentarySpeech();
      if (notify !== false) toast('Voces silenciadas.', '');
    }
    return true;
  }
  // --- Sincronía de la cabina con el reloj ---
  // Importancia normalizada: el servidor la manda con cada línea de relato
  // (goles, penales, faltas, atajadas y tarjetas son 'high').
  function commentaryImportance(item) {
    var imp = item && item.importance;
    return imp === 'high' || imp === 'medium' ? imp : 'normal';
  }
  // Prioridad de locución: primero la relevancia del hecho y, dentro de ella,
  // el narrador por delante del analista (que aporta contexto, no la jugada).
  function commentaryPriority(item) {
    var decisive = item && ['goal', 'penalty_scored', 'penalty_awarded', 'penalty_missed', 'red_card', 'second_yellow', 'shootout_kick'].indexOf(item.type) >= 0;
    var goal = item && ['goal', 'penalty_scored'].indexOf(item.type) >= 0;
    var base = goal ? 8 : (decisive ? 6 : (commentaryImportance(item) === 'high' ? 4 : (commentaryImportance(item) === 'medium' ? 2 : 0)));
    return base + (item && item.voice === 'analista' ? 0 : 1);
  }
  function isSubstitutionAnnouncement(item) {
    return item && item.type === 'substitution' && item.voice === 'narrador';
  }
  function commentaryStaleMs(item) {
    return isSubstitutionAnnouncement(item) ? 60000 : COMMENTARY_SPEECH_STALE_MS[commentaryImportance(item)];
  }
  // Estimación prudente de la locución (~55 ms por carácter más el arranque).
  function speechDurationMs(text) { return Math.max(1500, 900 + String(text || '').length * 55); }
  function commentaryActiveRemaining(now) {
    var active = commentarySpeech.activeItem;
    if (!active) return 0;
    return Math.max(0, speechDurationMs(active.text) - (now - (commentarySpeech.startedAt || now)));
  }
  // Cuánto tardaría la cabina en empezar una línea nueva.
  function commentaryWaitMs(now) {
    var wait = commentaryActiveRemaining(now);
    for (var i = 0; i < commentarySpeech.queue.length; i++) {
      wait += speechDurationMs(commentarySpeech.queue[i].text) + (i === 0 ? 0 : 200);
    }
    return wait;
  }
  // Corta el turno en curso para que una jugada relevante se narre ya.
  function interruptCommentaryTurn() {
    commentarySpeech.token++;
    if (commentarySpeech.timer) { clearTimeout(commentarySpeech.timer); commentarySpeech.timer = null; }
    if (commentarySpeech.watchdog) { clearTimeout(commentarySpeech.watchdog); commentarySpeech.watchdog = null; }
    if (commentarySpeech.activeCard) commentarySpeech.activeCard.classList.remove('is-speaking');
    commentarySpeech.active = null;
    commentarySpeech.activeItem = null;
    commentarySpeech.activeCard = null;
    setCommentaryMusicDuck(false);
    try { window.speechSynthesis.cancel(); } catch (_) {}
  }
  function queueCommentarySpeech(message, card) {
    if (newsSpeech.enabled || !S.commentaryVoiceOn || S.muted || !commentarySpeechSupported()) return;
    var text = String(message && message.text || '').trim();
    if (!text) return;
    var now = performance.now();
    var item = {
      matchId: S.currentMatchId,
      voice: message.voice === 'analista' ? 'analista' : 'narrador',
      text: text,
      card: card || null,
      minute: Number.isFinite(Number(message.minute)) ? Number(message.minute) : null,
      importance: commentaryImportance(message),
      type: message.type || null,
      arrivedAt: now
    };
    // La historia (al entrar tarde o tras un corte) se muestra en el panel pero
    // no se lee: narrarla dejaría a la cabina minutos por detrás del partido.
    if (message.catchUp) return;
    var priority = commentaryPriority(item);
    if (isSubstitutionAnnouncement(item)) {
      // No perder cambios consecutivos cuando la cabina todavía está hablando.
      if (commentarySpeech.activeItem && commentaryPriority(commentarySpeech.activeItem) < priority
          && !isSubstitutionAnnouncement(commentarySpeech.activeItem)) interruptCommentaryTurn();
      commentarySpeech.queue = commentarySpeech.queue.filter(function (queued) {
        return isSubstitutionAnnouncement(queued) || commentaryPriority(queued) >= priority;
      });
    } else if (commentaryImportance(item) === 'high') {
      // Las acciones importantes desplazan el relleno; goles y penales también
      // pueden interrumpir una falta o atajada que aún se esté narrando.
      commentarySpeech.queue = commentarySpeech.queue.filter(function (queued) {
        return isSubstitutionAnnouncement(queued) || (commentaryImportance(queued) === 'high' && commentaryPriority(queued) >= priority - (item.voice === 'narrador' ? 1 : 0)
          && !(item.voice === 'narrador' && queued.voice === 'analista' && queued.type !== item.type));
      });
      if (commentarySpeech.activeItem && (commentaryImportance(commentarySpeech.activeItem) !== 'high'
          || (item.voice === 'narrador' && commentaryPriority(item) - commentaryPriority(commentarySpeech.activeItem) >= 2)
          || (item.voice === 'narrador' && commentarySpeech.activeItem.voice === 'analista'
            && item.type && item.type !== commentarySpeech.activeItem.type))) {
        if (isSubstitutionAnnouncement(commentarySpeech.activeItem)) commentarySpeech.queue.unshift(commentarySpeech.activeItem);
        interruptCommentaryTurn();
      }
    } else {
      // Si la línea no cabe antes de que su jugada quede atrás, se cede el
      // turno: mejor callar un comentario que narrar el minuto anterior.
      while (commentarySpeech.queue.length
        && commentaryWaitMs(now) + speechDurationMs(text) > COMMENTARY_SPEECH_MAX_WAIT_MS) {
        var drop = -1;
        for (var i = 0; i < commentarySpeech.queue.length; i++) {
          if (!isSubstitutionAnnouncement(commentarySpeech.queue[i]) && commentaryPriority(commentarySpeech.queue[i]) <= priority) { drop = i; break; }
        }
        if (drop < 0) break;
        commentarySpeech.queue.splice(drop, 1);
      }
      if (commentaryWaitMs(now) > COMMENTARY_SPEECH_MAX_WAIT_MS) return;
    }
    if (commentarySpeech.queue.length >= COMMENTARY_SPEECH_QUEUE_LIMIT && !isSubstitutionAnnouncement(item)) {
      var lowest = -1;
      for (var k = 0; k < commentarySpeech.queue.length; k++) {
        if (!isSubstitutionAnnouncement(commentarySpeech.queue[k])
            && (lowest < 0 || commentaryPriority(commentarySpeech.queue[k]) < commentaryPriority(commentarySpeech.queue[lowest]))) lowest = k;
      }
      if (lowest < 0 || commentaryPriority(commentarySpeech.queue[lowest]) >= priority) return;
      commentarySpeech.queue.splice(lowest, 1);
    }
    if (commentaryImportance(item) === 'high') commentarySpeech.queue.unshift(item);
    else commentarySpeech.queue.push(item);
    runNextCommentaryTurn();
  }
  function runNextCommentaryTurn() {
    var api = window.speechSynthesis;
    if (newsSpeech.enabled || !S.commentaryVoiceOn || S.muted || !commentarySpeechSupported() || commentarySpeech.active || commentarySpeech.timer) return;
    var now = performance.now();
    while (commentarySpeech.queue.length && commentarySpeech.queue[0].matchId !== S.currentMatchId) commentarySpeech.queue.shift();
    // Descarte por antigüedad: lo que ya no describe la jugada en curso se
    // salta en voz alta; el panel conserva el texto igualmente.
    while (commentarySpeech.queue.length && now - commentarySpeech.queue[0].arrivedAt > commentaryStaleMs(commentarySpeech.queue[0])) {
      commentarySpeech.queue.shift();
    }
    if (!commentarySpeech.queue.length) return;
    var item = commentarySpeech.queue.shift();
    var voice = commentarySpeech.voices[item.voice];
    var utterance;
    try { utterance = new window.SpeechSynthesisUtterance(item.text); }
    catch (_) { return; }
    utterance.lang = voice && voice.lang || 'es-MX';
    // Si la cola sigue llena, la cabina aprieta un poco el ritmo para ponerse
    // al día sin atropellar las palabras.
    var catchUpBoost = commentarySpeech.queue.length ? 1.08 : 1;
    utterance.rate = commentaryVoiceRate(item.voice, voice) * catchUpBoost;
    utterance.pitch = commentaryVoicePitch(item.voice, voice);
    utterance.volume = 1;
    if (voice) utterance.voice = voice;
    var token = ++commentarySpeech.token;
    var previousVoice = commentarySpeech.lastVoice;
    var settled = false;
    commentarySpeech.active = utterance;
    commentarySpeech.activeItem = item;
    commentarySpeech.startedAt = now;
    commentarySpeech.activeCard = item.card;
    if (item.card && item.card.isConnected) item.card.classList.add('is-speaking');
    setCommentaryMusicDuck(true);
    function finishTurn() {
      if (settled) return;
      settled = true;
      if (token !== commentarySpeech.token) return;
      if (commentarySpeech.watchdog) clearTimeout(commentarySpeech.watchdog);
      commentarySpeech.watchdog = null;
      if (commentarySpeech.activeCard) commentarySpeech.activeCard.classList.remove('is-speaking');
      commentarySpeech.active = null;
      commentarySpeech.activeItem = null;
      commentarySpeech.activeCard = null;
      commentarySpeech.lastVoice = item.voice;
      setCommentaryMusicDuck(false);
      var pause = previousVoice && previousVoice !== item.voice ? 380 : 170;
      commentarySpeech.timer = setTimeout(function () {
        commentarySpeech.timer = null;
        runNextCommentaryTurn();
      }, pause);
    }
    utterance.onend = finishTurn;
    utterance.onerror = function (event) {
      if (token !== commentarySpeech.token) return;
      if (event && event.error === 'not-allowed') {
        S.commentaryVoiceOn = false;
        S.muted = false;
        cancelCommentarySpeech();
        updateCommentaryMuteStyles();
        updateCommentaryVoiceButton();
        toast('El navegador bloqueó la voz. Pulsa «Activar voces» para intentarlo otra vez.', '');
        return;
      }
      finishTurn();
    };
    // Algunos motores no disparan end/error: libera la cabina si se atascan.
    commentarySpeech.watchdog = setTimeout(function () {
      if (token !== commentarySpeech.token) return;
      interruptCommentaryTurn();
      runNextCommentaryTurn();
    }, Math.max(15000, item.text.length * 180));
    try { api.speak(utterance); }
    catch (_) { finishTurn(); }
  }

  // ===== Relato =====
  function renderCommentary(list) {
    var box = el['est-commentary']; box.innerHTML = '';
    if (!list || !list.length) { box.innerHTML = '<p class="est-commentary-empty">La cabina abre unos minutos antes del partido con la previa; el relato sigue en vivo desde el saque inicial.</p>'; return; }
    list.forEach(function (m) { appendCommentary(m, true); });
    var latest = box.lastElementChild;
    if (latest && latest.classList.contains('est-cmt')) latest.classList.add('is-latest');
    box.scrollTop = box.scrollHeight;
  }
  function appendCommentary(m, silentScroll) {
    var box = el['est-commentary'];
    var empty = box.querySelector('.est-commentary-empty'); if (empty) empty.remove();
    if (!silentScroll) {
      var previousLatest = box.querySelector('.est-cmt.is-latest');
      if (previousLatest) previousLatest.classList.remove('is-latest');
    }
    var voice = m.voice === 'analista' ? 'analista' : 'narrador';
    var voiceLabel = voice === 'narrador' ? 'NARRADOR' : 'ANALISTA';
    var voiceMark = voice === 'narrador' ? 'N' : 'A';
    // La previa ocurre antes del reloj: se rotula PREVIA en vez de inventarle un
    // minuto de juego (el servidor manda type 'pregame' y minute null).
    var isPregame = m.type === 'pregame';
    var minuteChip = isPregame
      ? '<span class="est-cmt-minute is-previa">PREVIA</span>'
      : Number.isFinite(Number(m.minute))
        ? '<span class="est-cmt-minute">' + Math.max(0, Math.round(Number(m.minute))) + "'</span>"
        : '';
    var div = document.createElement('div');
    div.className = 'est-cmt ' + voice + (isPregame ? ' is-previa' : '') + (S.muted ? ' muted-all' : '') + (silentScroll ? '' : ' is-latest is-entering');
    div.innerHTML = '<span class="est-cmt-speaker"><span class="est-cmt-mark" aria-hidden="true">' + voiceMark + '</span><span class="est-cmt-voice">' + voiceLabel + '</span></span><span class="est-cmt-text">' + minuteChip + esc(m.text) + '</span>';
    box.appendChild(div);
    while (box.children.length > 40) box.removeChild(box.firstChild);
    if (!silentScroll) box.scrollTop = box.scrollHeight;
    return div;
  }
  function appendLiveCommentary(data) {
    var message = {
      voice: data.voice, text: data.text,
      minute: Number.isFinite(Number(data.minute)) ? Number(data.minute) : null,
      importance: data.importance, type: data.type, catchUp: Boolean(data.catchUp)
    };
    var card = appendCommentary(message);
    queueCommentarySpeech(message, card);
  }
  function onCommentary(data) {
    if (!data || data.matchId !== S.currentMatchId) return;
    var delay = (!reduced.matches && S.goalAnimUntil && S.goalAnimUntil > performance.now())
      ? Math.max(0, S.goalAnimUntil - performance.now())
      : 0;
    if (delay > 0) {
      setTimeout(function () {
        if (data.matchId !== S.currentMatchId) return;
        appendLiveCommentary(data);
      }, delay);
    } else {
      appendLiveCommentary(data);
    }
  }

  // ===== Eventos del motor =====
  function onTick(data) {
    if (!data || data.matchId !== S.currentMatchId) return;
    // El motor emite ticks exclusivamente para partidos activos. Si se perdió
    // el aviso inicial, el primer tick confirma el inicio sin inventar estado.
    if (S.match && S.match.status === 'scheduled') {
      var phase = (data.state || data).phase;
      onStatus({ matchId: data.matchId, code: phase === 'halftime' ? 'halftime' : phase === 'extra_time' ? 'extra_time' : phase === 'shootout' ? 'shootout' : 'live' });
    }
    var wasStopped = S.playStopped;
    var rawMin = data.minute != null ? data.minute : (data.displayMinute != null ? data.displayMinute : (data.state && data.state.minute));
    if (rawMin != null && Number.isFinite(Number(rawMin))) {
      S.serverMinute = Number(rawMin);
      S.minuteReceivedAt = performance.now();
      S.minute = Math.round(S.serverMinute);
    }
    var st = data.state || data;
    if (st.clockLabel != null) S.clockLabel = String(st.clockLabel);
    if (st.phase) S.phase = st.phase;
    if (st.score) S.score = st.score;
    if (st.cards) S.cards = copyMatchCards(st.cards);
    if (st.shootout) S.shootout = st.shootout;
    if (st.possession) S.possession = st.possession;
    if (Object.prototype.hasOwnProperty.call(st, 'possessionTeam')) S.possessionTeam = st.possessionTeam;
    if (Object.prototype.hasOwnProperty.call(st, 'ballCarrierId')) S.ballCarrierId = st.ballCarrierId;
    if (Object.prototype.hasOwnProperty.call(st, 'playStopped')) S.playStopped = Boolean(st.playStopped);

    var v2 = Boolean(S.match && S.match.engine === 'v2');
    var ball = st.ball;
    // Mientras el balón está retenido en la red (gol recién convertido) el tick
    // no lo arrastra de vuelta al centro: primero se ve el gol, luego el saque.
    if (ball && (v2 || !S.ballCarrierId || S.playStopped) && !(S.ballHoldUntil && performance.now() < S.ballHoldUntil)) {
      var bx = clamp(ball.x, -0.01, 1.01);
      var by = clamp(ball.y, 0, 1);
      if (v2 || Math.hypot(bx - S.ball.x, by - S.ball.y) > 0.015) {
        S.ballStart = { x: S.ball.x, y: S.ball.y };
        S.ballDest = { x: bx, y: by };
        S.ballT0 = performance.now();
        S.ballDur = v2 ? 500 : 1800;
      }
    }

    var serverPlayers = data.players || (data.state && data.state.players);
    if (Array.isArray(serverPlayers) && serverPlayers.length) {
      syncAuthoritativePlayers(serverPlayers, true);
    } else {
      recomputeTargets(S.ballDest.x, S.ballDest.y);
    }
    S.playerT0 = performance.now();
    S.playerDur = v2 ? 500 : 1900;

    renderScoreboard();
    updateTextFallback();
    if (wasStopped !== S.playStopped) {
      renderMarkets();
      renderMyBets();
    }
  }
  // ===== Cambios (§7.1): salida y entrada VISIBLES =====
  // El motor ya decide quién sale y quién entra; aquí solo se representa: el
  // sustituido se despide caminando hacia la banda más cercana y el relevo
  // aparece en ese mismo punto, espera un instante y ocupa el puesto.
  var SUB_WALK_MS = 2100;       // recorrido de cada jugador
  var SUB_ENTRY_DELAY_MS = 280; // el relevo arranca cuando el otro ya se va
  function substitutionSpot(player) {
    // Banda más cercana al jugador que sale; el relevo entra a la altura del
    // mediocampo, como en un cambio real.
    var y = player && Number.isFinite(Number(player.renderY != null ? player.renderY : player.y))
      ? Number(player.renderY != null ? player.renderY : player.y)
      : .5;
    return { x: .5, y: y < .5 ? .015 : .985 };
  }
  function startPlayerExit(player, spot) {
    if (!player) return;
    S.subExits = (S.subExits || []).filter(function (item) { return item.id !== player.id; });
    S.subExits.push({
      id: player.id, team: player.team, number: player.number, name: player.name,
      kitBase: player.kitBase, kitSec: player.kitSec, kitPattern: player.kitPattern,
      dorsalColor: player.dorsalColor, seed: player.seed,
      startX: player.renderX, startY: player.renderY,
      destX: spot.x, destY: spot.y,
      renderX: player.renderX, renderY: player.renderY,
      t0: performance.now(), dur: SUB_WALK_MS
    });
    if (S.subExits.length > 4) S.subExits.shift();
  }
  // El relevo arranca desde la banda: se coloca ahí y camina hasta su puesto en
  // vez de materializarse sobre la posición del sustituido.
  function applySubstitutionEntry() {
    var pending = S.pendingSubEntry;
    S.pendingSubEntry = null;
    if (!pending || pending.id == null) return;
    var pl = S.players.find(function (p) { return p.id === pending.id; });
    if (!pl) return;
    pl.startX = pending.spot.x; pl.startY = pending.spot.y;
    pl.renderX = pending.spot.x; pl.renderY = pending.spot.y;
    pl.baseX = pending.spot.x; pl.baseY = pending.spot.y;
    if (Number.isFinite(Number(pending.x)) && Number.isFinite(Number(pending.y))) {
      pl.destX = clamp(Number(pending.x), .01, .99);
      pl.destY = clamp(Number(pending.y), .02, .98);
    }
    pl.t0 = performance.now() + SUB_ENTRY_DELAY_MS;
    pl.dur = SUB_WALK_MS;
    // El aro del recién ingresado se guarda aparte de la ficha del jugador:
    // cada tick reconstruye el once y perdería la marca.
    S.subEntries[pl.id] = { spot: pending.spot, t0: pl.t0, until: pl.t0 + SUB_WALK_MS };
  }
  function drawSubExits(now) {
    if (!S.subExits || !S.subExits.length) return;
    S.subExits = S.subExits.filter(function (ghost) {
      var p = clamp((now - ghost.t0) / ghost.dur, 0, 1);
      if (p >= 1) return false;
      var e = reduced.matches ? 1 : easeOutCubic(p);
      ghost.renderX = lerp(ghost.startX, ghost.destX, e);
      ghost.renderY = lerp(ghost.startY, ghost.destY, e);
      drawSubGhost(ghost, p);
      return true;
    });
  }
  // Círculo que se retira: sin dorsal (ya no está en juego), con una flecha que
  // indica la salida y desvaneciéndose conforme llega a la banda.
  function drawSubGhost(ghost, p) {
    var cx = nx(ghost.renderX), cy = ny(ghost.renderY), r = PLAYER_R;
    var alpha = clamp(1 - Math.max(0, p - .45) / .55, .12, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath(); ctx.ellipse(cx, cy + r * .55, r * .95, r * .42, 0, 0, TAU);
    ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
    ctx.fillStyle = ghost.kitBase; ctx.fill();
    ctx.lineWidth = 1.6; ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.stroke();
    ctx.setLineDash([]);
    // Flecha de salida hacia la banda.
    var up = ghost.destY < .5;
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.font = '700 11px ' + font();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(up ? '▲' : '▼', cx, cy);
    ctx.restore();
  }

  // ===== Marcas de jugada =====
  // Lo que los comentaristas dicen tiene que verse en la cancha. Cada evento
  // con relato deja una marca breve donde ocurrió: un balón parado, una falta o
  // un cambio ya no son solo texto en el panel.
  var EVENT_MARKER_MS = 2800;
  var EVENT_MARKER_LABELS = {
    foul: 'FALTA', free_kick: 'TIRO LIBRE', offside: 'FUERA DE JUEGO',
    corner: 'CÓRNER', throw_in: 'SAQUE DE BANDA', goal_kick: 'SAQUE DE META',
    penalty_awarded: 'PENAL', penalty_missed: 'PENAL FALLADO', injury: 'ASISTENCIA',
    substitution: 'CAMBIO', yellow_card: 'AMARILLA', red_card: 'ROJA',
    second_yellow: 'DOBLE AMARILLA', save: 'ATAJADA', block: 'BLOQUEO',
    shot_on_target: 'TIRO AL ARCO', big_chance: 'OCASIÓN CLARA', shot: 'TIRO',
    goal_disallowed: 'GOL ANULADO'
  };
  function pushEventMarker(ev) {
    if (!ev || !S.match) return;
    var label = EVENT_MARKER_LABELS[ev.type];
    if (!label) return;
    var point = ev.ball || ev.actorPosition;
    if (point && !Number.isFinite(Number(point.x))) point = ev.actorPosition;
    if (!point || !Number.isFinite(Number(point.x)) || !Number.isFinite(Number(point.y))) return;
    S.eventMarkers = (S.eventMarkers || []).filter(function (m) { return m.type !== ev.type; });
    S.eventMarkers.push({
      type: ev.type, label: label, team: ev.team,
      x: clamp(Number(point.x), .01, .99), y: clamp(Number(point.y), .03, .97),
      t0: performance.now()
    });
    if (S.eventMarkers.length > 3) S.eventMarkers.shift();
  }
  function drawEventMarkers(now) {
    if (!S.eventMarkers || !S.eventMarkers.length) return;
    S.eventMarkers = S.eventMarkers.filter(function (mark) {
      var p = clamp((now - mark.t0) / EVENT_MARKER_MS, 0, 1);
      if (p >= 1) return false;
      var cx = nx(ballPitchX(mark.x)), cy = ny(mark.y);
      var alpha = clamp(1 - p, 0, 1);
      var kit = mark.team === 'away' ? S.awayKit : S.homeKit;
      ctx.save();
      ctx.globalAlpha = alpha;
      // Anillo que se expande sobre el punto de la jugada.
      ctx.beginPath();
      ctx.arc(cx, cy, PLAYER_R * (1 + p * 1.1), 0, TAU);
      ctx.lineWidth = 2.4; ctx.strokeStyle = 'rgba(229,189,114,.95)'; ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 3, 0, TAU);
      ctx.fillStyle = 'rgba(229,189,114,.9)'; ctx.fill();
      // Rótulo de la jugada sobre la marca (o debajo si no cabe arriba).
      ctx.font = '700 12px ' + font();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      var labelWidth = 92;
      var measured = ctx.measureText(mark.label);
      if (measured && Number.isFinite(measured.width)) labelWidth = clamp(measured.width + 16, 92, 168);
      var labelY = cy - PLAYER_R * 2.4;
      if (labelY < 30) labelY = cy + PLAYER_R * 2.4;
      ctx.fillStyle = 'rgba(5,9,11,.72)';
      ctx.fillRect(cx - labelWidth / 2, labelY - 9, labelWidth, 18);
      ctx.fillStyle = kit;
      ctx.fillText(mark.label, cx, labelY);
      ctx.restore();
      return true;
    });
  }

  function applyRosterEvent(ev) {
    if (!Array.isArray(S.authoritativePlayers)) return;
    var outgoing = ev.playerOutId && S.authoritativePlayers.find(function (p) { return p.id === ev.playerOutId; });
    if ((ev.type === 'red_card' || ev.type === 'second_yellow') && ev.playerId) {
      var dismissed = S.authoritativePlayers.find(function (p) { return p.id === ev.playerId; });
      // Un expulsado también se va caminando: se despide por la banda en vez de
      // desaparecer del dibujo sin más.
      var visibleDismissed = S.players.find(function (p) { return p.id === ev.playerId; });
      if (visibleDismissed) startPlayerExit(visibleDismissed, substitutionSpot(visibleDismissed));
      if (dismissed) { dismissed.active = false; dismissed.status = 'sent_off'; }
      if (S.ballCarrierId === ev.playerId) S.ballCarrierId = null;
    } else if (ev.type === 'substitution') {
      var incomingId = ev.playerInId || ev.playerId;
      var incoming = incomingId && S.authoritativePlayers.find(function (p) { return p.id === incomingId; });
      var visibleOutgoing = (ev.playerOutId != null)
        ? S.players.find(function (p) { return p.id === ev.playerOutId; })
        : (outgoing && S.players.find(function (p) { return p.id === outgoing.id; }));
      // El que sale se despide por la banda y el que entra llega desde ese punto:
      // el cambio se ve, no solo se lee en el relato.
      var spot = substitutionSpot(visibleOutgoing || outgoing);
      var exitFrom = visibleOutgoing || (outgoing ? { id: outgoing.id, renderX: outgoing.x, renderY: outgoing.y } : null);
      if (visibleOutgoing) startPlayerExit(visibleOutgoing, spot);
      if (outgoing) {
        outgoing.active = false; outgoing.status = 'substituted';
        if (S.ballCarrierId === outgoing.id) S.ballCarrierId = null;
      }
      if (incoming) {
        incoming.active = true; incoming.status = 'active';
        incoming.slotIndex = outgoing ? outgoing.slotIndex : incoming.slotIndex;
        incoming.role = outgoing ? outgoing.role : incoming.role;
        if (visibleOutgoing) { incoming.x = visibleOutgoing.renderX; incoming.y = visibleOutgoing.renderY; }
        else if (outgoing) { incoming.x = outgoing.x; incoming.y = outgoing.y; }
      }
      // La entrada se aplica al terminar de recolocar el resto de la escena
      // (jugadores y balón del evento), si no el paso genérico la sobrescribía.
      S.pendingSubEntry = {
        id: incoming ? incoming.id : null,
        spot: spot,
        x: incoming ? incoming.x : (exitFrom ? exitFrom.renderX : null),
        y: incoming ? incoming.y : (exitFrom ? exitFrom.renderY : null)
      };
    } else return;
    syncAuthoritativePlayers(S.authoritativePlayers, true);
  }

  function onEvent(data) {
    if (!data || data.matchId !== S.currentMatchId || !data.event) return;
    var ev = data.event;
    var wasStopped = S.playStopped;
    if (Object.prototype.hasOwnProperty.call(ev, 'possessionTeam')) S.possessionTeam = ev.possessionTeam;
    if (Object.prototype.hasOwnProperty.call(ev, 'ballCarrierId')) S.ballCarrierId = ev.ballCarrierId;
    if (Object.prototype.hasOwnProperty.call(ev, 'playStopped')) S.playStopped = Boolean(ev.playStopped);
    if (ev.phase) S.phase = ev.phase;
    if (ev.clockLabel != null) S.clockLabel = String(ev.clockLabel);
    if (/^\d+-\d+$/.test(String(ev.marcadorTanda || ''))) {
      var shootoutParts = String(ev.marcadorTanda).split('-');
      S.shootout = { home: Number(shootoutParts[0]), away: Number(shootoutParts[1]) };
    }
    if (ev.minute != null && Number.isFinite(Number(ev.minute))) {
      S.serverMinute = Number(ev.minute);
      S.minuteReceivedAt = performance.now();
      S.minute = Math.round(ev.minute);
    }
    // Agregado del árbitro: el mismo dato que dicen los comentaristas se refleja
    // en el reloj («45+4'»). Al cambiar de mitad o al final se limpia.
    if (ev.type === 'stoppage_start' && ev.added != null && Number(ev.added) > 0) {
      S.stoppage = { half: ev.half === 2 ? 2 : 1, added: Number(ev.added) };
      renderScoreboard();
    } else if (ev.type === 'halftime' || ev.type === 'second_half' || ev.type === 'full_time') {
      if (S.stoppage) { S.stoppage = null; renderScoreboard(); }
    }
    // Un saque (inicial, de centro o reanudación) levanta la retención del
    // balón en la red; desde ese instante vuelve a mandar el estado del motor.
    if (ev.type === 'kickoff' || ev.type === 'goal_restart' || ev.type === 'restart' || ev.type === 'second_half') {
      S.ballHoldUntil = 0;
    }
    if (['yellow_card', 'red_card', 'second_yellow'].indexOf(ev.type) >= 0
        && (ev.team === 'home' || ev.team === 'away')) {
      if (!S.cards) S.cards = copyMatchCards(null);
      S.cards[ev.team].push({ type: ev.type });
      renderScoreboard();
    }
    applyRosterEvent(ev);

    // V2 dibuja solo posiciones autoritativas; no inventa carreras ni cambia
    // el destino del balón a partir de un evento de texto.
    if (!S.match || S.match.engine !== 'v2') {
      // Balón: cinemática balística fluida
      if (ev.ball && Number.isFinite(ev.ball.x) && Number.isFinite(ev.ball.y)) {
        S.ballStart = { x: S.ball.x, y: S.ball.y };
        S.ballDest = { x: clamp(ev.ball.x, -0.01, 1.01), y: clamp(ev.ball.y, 0, 1) };
        var dist = Math.hypot(S.ballDest.x - S.ballStart.x, S.ballDest.y - S.ballStart.y);
        var isShot = ev.type === 'shot' || ev.type === 'shot_on_target' || ev.type === 'goal' || ev.type === 'penalty_scored';
        S.ballDur = isShot ? Math.max(320, Math.min(720, dist * 1000)) : Math.max(360, Math.min(850, dist * 1200));
        S.ballT0 = performance.now();
      }

      // Jugadores
      S.playerT0 = performance.now();
      S.playerDur = 800;
      S.players.forEach(function (player) {
        if (S.subEntries[player.id] && performance.now() < S.subEntries[player.id].until) return;
        player.startX = player.renderX;
        player.startY = player.renderY;
        player.dur = null;
      });

      if (ev.type !== 'substitution' && ev.playerId != null && ev.actorPosition
          && !(S.subEntries[ev.playerId] && performance.now() < S.subEntries[ev.playerId].until)) movePlayerTo(ev.playerId, ev.actorPosition, 500);
      if (ev.receiverId != null) movePlayerTo(ev.receiverId, ev.ball || S.ballDest, 700);
      if (ev.keeperId != null && ev.keeperPosition) movePlayerTo(ev.keeperId, ev.keeperPosition, 400);

      if (ev.type === 'kickoff' || ev.type === 'goal_restart') {
        S.players.forEach(function (pl) {
          if (pl.team === 'home') pl.destX = Math.min(pl.destX, 0.485);
          else if (pl.team === 'away') pl.destX = Math.max(pl.destX, 0.515);
        });
        if (ev.playerId != null) movePlayerTo(ev.playerId, { x: 0.5, y: 0.5 }, 500);
      }

      if (ev.ball && !S.playStopped && S.possessionTeam && ['goal_celebration', 'halftime', 'ended'].indexOf(ev.phase) < 0) {
        var defSide = S.possessionTeam === 'home' ? 'away' : 'home';
        var nearestDef = null, minDist = Infinity;
        S.players.forEach(function (pl) {
          if (pl.team === defSide && pl.role !== 'GK' && pl.id !== ev.playerId) {
            var d = Math.hypot(pl.renderX - S.ballDest.x, pl.renderY - S.ballDest.y);
            if (d < minDist) { minDist = d; nearestDef = pl; }
          }
        });
        if (nearestDef) {
          nearestDef.destX = clamp(nearestDef.destX + (S.ballDest.x - nearestDef.destX) * 0.35, 0.02, 0.98);
          nearestDef.destY = clamp(nearestDef.destY + (S.ballDest.y - nearestDef.destY) * 0.35, 0.02, 0.98);
          nearestDef.dur = 700;
        }
      }

    }

    if (ev.type === 'goal' || ev.type === 'penalty_scored') {
      S.goalFlashUntil = performance.now() + 1400;
      S.goalAnimUntil = performance.now() + (reduced.matches ? 0 : 700);
      // El evento genérico ya pinta el cartel: football:goal (que llega en el
      // mismo tick) solo lo repite si este cliente se perdió el evento.
      S.goalCueAt = performance.now();
      showGoalBanner();
      // El gol se VE dentro de la portería: el balón se clava en la red y se
      // retiene ahí un instante antes de que el saque lo devuelva al centro.
      // Sin esto, un motor que solo deja el balón sobre la línea (o un tick que
      // ya lo reinició) mostraba el gol con la pelota fuera del arco.
      var netSpot = goalNetSpot(ev.team, ev.ball, ev.half, S.match && S.match.engine === 'v2');
      S.ballStart = { x: S.ball.x, y: S.ball.y };
      S.ballDest = { x: netSpot.x, y: netSpot.y };
      S.ballT0 = performance.now();
      S.ballDur = reduced.matches ? 200 : 380;
      S.ballHoldUntil = performance.now() + (reduced.matches ? 700 : 1600);
      if (ev.marcador) {
        var parts = String(ev.marcador).split('-');
        if (parts.length === 2) {
          S.score = { home: Number(parts[0]) || 0, away: Number(parts[1]) || 0 };
        }
      }
      playSfx('goal');
    } else {
      S.goalAnimUntil = 0;
      if (WHISTLE_EVENTS[ev.type]) {
        playSfx(WHISTLE_EVENTS[ev.type]);
      } else if (ev.type === 'red_card' || ev.type === 'second_yellow') {
        bell('card');
      }
    }

    pushEventMarker(ev);
    // El relevo entra al campo al final, cuando el resto de la escena (balón y
    // movimientos del evento) ya se recolocó.
    applySubstitutionEntry();

    renderScoreboard();
    updateTextFallback();
    if (wasStopped !== S.playStopped) {
      renderMarkets();
      renderMyBets();
    }
  }
  function showGoalBanner() {
    var b = el['est-goal-banner']; b.classList.add('show'); b.setAttribute('aria-hidden', 'false');
    setTimeout(function () { b.classList.remove('show'); b.setAttribute('aria-hidden', 'true'); }, 2200);
  }

  // Cartel de gol de respaldo: el servidor emite football:goal justo después de
  // football:event, así que solo se usa cuando el evento genérico no llegó
  // (catch-up perdido o reconexión). Evita cartel y sonido duplicados.
  function onGoalCue(data) {
    if (!data || data.matchId !== S.currentMatchId) return;
    if (performance.now() - S.goalCueAt < 2000) return;
    S.goalCueAt = performance.now();
    S.goalFlashUntil = S.goalCueAt + 1400;
    S.goalAnimUntil = reduced.matches ? 0 : S.goalCueAt + 700;
    showGoalBanner();
    playSfx('goal');
  }

  // ===== Grada: reacciones y charla del partido =====
  // El servidor difunde football:reaction y football:chat a la sala del partido
  // (lib/football/sockets.js). Aquí se pintan y se envían; todo texto ajeno se
  // inserta con textContent para que nunca se interprete como HTML.
  var CROWD_MAX_LINES = 40;
  var CROWD_COOLDOWN_MS = 1500;
  var crowdHintShown = '';
  function crowdHint() {
    return S.socket && S.socket.connected
      ? 'Elige un partido para participar en la grada.'
      : 'Sin conexión con el partido.';
  }

  function setCrowdMessage(text, state) {
    var node = el['est-crowd-message'];
    if (!node) return;
    node.textContent = text || '';
    node.className = 'est-crowd-message' + (state ? ' is-' + state : '');
  }

  function resetCrowdFeed() {
    var feed = el['est-crowd-feed'];
    if (!feed) return;
    feed.innerHTML = '';
    var empty = document.createElement('li');
    empty.className = 'est-crowd-empty';
    empty.textContent = 'Sin mensajes todavía. Aquí aparece lo que comparten los aficionados del partido.';
    feed.appendChild(empty);
  }

  function pushCrowdLine(kind, who, what, fanPin) {
    var feed = el['est-crowd-feed'];
    if (!feed) return;
    var placeholder = feed.querySelector('.est-crowd-empty');
    if (placeholder && placeholder.parentNode === feed) feed.removeChild(placeholder);
    var line = document.createElement('li');
    line.className = 'est-crowd-line' + (kind === 'reaction' ? ' is-react' : '');
    var tag = document.createElement('span');
    tag.className = 'est-crowd-who';
    if (fanPin && VALID_CROWD_ABBRS.test(fanPin.abbr || '') && (fanPin.pin || fanPin.titleLabel)) {
      var crest = document.createElement('img');
      crest.className = 'est-crowd-pin';
      crest.src = '/assets/escudos/' + fanPin.abbr + '.svg';
      crest.alt = '';
      if (fanPin.clubName) crest.title = 'Afición de ' + String(fanPin.clubName).slice(0, 40);
      tag.appendChild(crest);
    }
    tag.appendChild(document.createTextNode(String(who || '').slice(0, 40)));
    var body = document.createElement('span');
    body.className = 'est-crowd-what';
    body.textContent = String(what || '').slice(0, 240);
    line.appendChild(tag);
    line.appendChild(body);
    feed.appendChild(line);
    while (feed.children.length > CROWD_MAX_LINES) feed.removeChild(feed.firstElementChild);
    feed.scrollTop = feed.scrollHeight;
  }

  // Solo se participa con identidad resuelta: el servidor exige suscripción con
  // token y TOS para aceptar football:chat / football:reaction.
  function crowdReady() {
    return Boolean(S.socket && S.socket.connected && S.currentMatchId);
  }

  function updateCrowdAvailability() {
    var ready = crowdReady();
    if (el['est-crowd-input']) {
      el['est-crowd-input'].disabled = !ready;
      el['est-crowd-input'].placeholder = ready ? 'Escribe algo para el partido…' : 'Elige un partido para participar';
    }
    if (el['est-crowd-send']) el['est-crowd-send'].disabled = !ready;
    var box = el['est-crowd-reactions'];
    var buttons = box ? box.querySelectorAll('[data-crowd-reaction]') : [];
    Array.prototype.forEach.call(buttons, function (button) { button.disabled = !ready; });
    var message = el['est-crowd-message'];
    if (!message) return;
    if (!ready) {
      crowdHintShown = crowdHint();
      setCrowdMessage(crowdHintShown, 'error');
    } else if (crowdHintShown && message.textContent === crowdHintShown) {
      crowdHintShown = '';
      setCrowdMessage('', '');
    }
  }

  function sendCrowdReaction(emoji) {
    if (!crowdReady()) { setCrowdMessage('Elige un partido para participar.', 'error'); return; }
    if (!emoji) return;
    try { S.socket.emit('football:reaction', { matchId: S.currentMatchId, emoji: String(emoji).slice(0, 8) }); }
    catch (_) { setCrowdMessage('No se pudo enviar la reacción.', 'error'); }
  }

  function sendCrowdChat(event) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    if (!crowdReady()) { setCrowdMessage('Elige un partido para participar.', 'error'); return; }
    var input = el['est-crowd-input'];
    var text = input ? String(input.value || '').trim() : '';
    if (!text) { setCrowdMessage('Escribe un mensaje antes de enviarlo.', 'error'); return; }
    var now = Date.now();
    if (now - S.crowdLastSentAt < CROWD_COOLDOWN_MS) {
      setCrowdMessage('Espera un momento antes de enviar otro mensaje.', 'error');
      return;
    }
    S.crowdLastSentAt = now;
    if (el['est-crowd-send']) el['est-crowd-send'].disabled = true;
    setCrowdMessage('Enviando…', '');
    try {
      S.socket.emit('football:chat', { matchId: S.currentMatchId, text: text.slice(0, 120) }, function (res) {
        updateCrowdAvailability();
        if (input) input.disabled = !crowdReady();
        if (!res || !res.ok) {
          setCrowdMessage(res && res.code === 'empty'
            ? 'El mensaje quedó vacío.'
            : 'No se pudo enviar el mensaje. Inicia sesión en el Estadio para charlar.', 'error');
          return;
        }
        if (input) input.value = '';
        setCrowdMessage('', '');
        if (input) input.focus();
      });
    } catch (_) {
      updateCrowdAvailability();
      setCrowdMessage('No se pudo enviar el mensaje.', 'error');
    }
  }

  function onCrowdChat(data) {
    if (!data || data.matchId !== S.currentMatchId) return;
    var who = data.name || 'Aficionado';
    var mine = Boolean(S.profile && data.name && data.name === S.profile.name);
    pushCrowdLine('chat', mine ? 'Tú' : who, data.text, data.fanPin || null);
    // El mismo mensaje cruza el campo como comentario bala (§ producto).
    pushDanmaku(mine ? 'Tú' : who, data.text, { soft: Boolean(data.soft) });
    if (mine && el['est-crowd-message'] && el['est-crowd-message'].textContent === 'Enviando…') setCrowdMessage('', '');
  }

  function onCrowdReaction(data) {
    if (!data || data.matchId !== S.currentMatchId) return;
    pushCrowdLine('reaction', data.from || 'Aficionado', data.emoji, data.fanPin || null);
  }

  // ===== Comentarios bala sobre la cancha =====
  // Cada mensaje de la grada se DESLIZA por el campo una vez, de derecha a
  // izquierda, y se va. Tres controles:
  //   · ✕ por comentario: quita ese, no los demás.
  //   · «Silenciar grada» (interruptor global, `setDanmakuMuted`): vacía la capa,
  //     bloquea los nuevos y se recuerda entre visitas.
  //   · Control de cantidad: si la grada se acelera, no se satura la cancha. Hay
  //     `DANMAKU_LANES` carriles y un mínimo de `DANMAKU_MIN_GAP` entre salidas;
  //     lo que no cabe espera en una cola corta y, si la espera se alarga o la
  //     cola se llena, ese mensaje se SALTAN (se silencia sola la mayoría) para
  //     no tapar el partido. El contador de omitidos se anuncia en la grada.
  // Contenido siempre con textContent.
  var DANMAKU_LANES = 5;              // carriles horizontales de la cancha
  var DANMAKU_MAX = DANMAKU_LANES;    // como máximo, uno por carril
  var DANMAKU_MIN_GAP = 900;          // ms mínimos entre dos salidas
  var DANMAKU_QUEUE_MAX = 3;          // espera corta: más allá se descarta
  var DANMAKU_QUEUE_TTL = 6000;       // un mensaje que esperó demasiado ya no sale
  var DANMAKU_LIFETIME = 16000;       // red de seguridad si la animación no dispara
  function danmakuLayer() { return el['est-danmaku']; }
  function danmakuLive() { return Boolean(danmakuLayer() && !S.danmakuMuted); }
  function removeDanmaku(node) {
    if (node && node.parentNode) node.parentNode.removeChild(node);
  }
  function clearDanmaku() {
    var layer = danmakuLayer();
    S.danmaku.dropped = 0;
    if (!layer) return;
    while (layer.firstElementChild) layer.removeChild(layer.firstElementChild);
  }
  // Anuncio para lectores de pantalla (el contador de omitidos no se ve).
  function announceDanmaku(text) {
    var note = el['est-danmaku-note'];
    if (note) note.textContent = text || '';
  }
  function danmakuSkippedNote() {
    return S.danmaku.dropped + (S.danmaku.dropped === 1 ? ' comentario omitido' : ' comentarios omitidos')
      + ': la grada iba demasiado rápido.';
  }
  function renderDanmakuMute() {
    var button = el['est-danmaku-mute'];
    var layer = danmakuLayer();
    var muted = Boolean(S.danmakuMuted);
    if (layer) layer.hidden = muted;
    if (!button) return;
    button.setAttribute('aria-pressed', String(muted));
    var label = button.querySelector('.est-crowd-mute-label');
    if (label) label.textContent = muted ? 'Activar grada' : 'Silenciar grada';
    button.setAttribute('aria-label', muted
      ? 'Activar los comentarios de la grada sobre la cancha'
      : 'Silenciar los comentarios de la grada sobre la cancha');
    button.title = muted
      ? 'Vuelve a mostrar los comentarios que cruzan la cancha'
      : 'Oculta los comentarios que cruzan la cancha';
  }
  function setDanmakuMuted(muted, opts) {
    S.danmakuMuted = Boolean(muted);
    writeDanmakuMuted(S.danmakuMuted);
    if (S.danmakuMuted) {
      S.danmaku.queue = [];
      clearDanmaku();
    }
    renderDanmakuMute();
    var speak = !opts || opts.announce !== false;
    if (speak) {
      announceDanmaku(S.danmakuMuted
        ? 'Comentarios de la grada silenciados: ya no cruzan la cancha.'
        : 'Comentarios de la grada activados: vuelven a cruzar la cancha.');
    }
  }
  function toggleDanmakuMuted() { setDanmakuMuted(!S.danmakuMuted); }
  // Un carril queda libre cuando su último comentario ya terminó de cruzar. Se
  // pregunta al propio elemento (animaciones vivas) y, si el navegador no lo
  // soporta, se usa el reloj: cada salida ocupa su carril 11 s.
  function danmakuLaneBusy(lane, now) {
    var layer = danmakuLayer();
    if (!layer) return false;
    var items = layer.querySelectorAll('.est-danmaku-item');
    for (var i = 0; i < items.length; i++) {
      if (Number(items[i].getAttribute('data-lane')) !== lane) continue;
      if (typeof items[i].getAnimations === 'function') {
        if (items[i].getAnimations().length) return true;
      } else if (now - Number(items[i].getAttribute('data-launched') || 0) < 11000) {
        return true;
      }
    }
    return false;
  }
  function danmakuFreeLane(now) {
    for (var lane = 0; lane < DANMAKU_LANES; lane++) {
      if (!danmakuLaneBusy(lane, now)) return lane;
    }
    return -1;
  }
  function launchDanmaku(entry, lane, now) {
    var layer = danmakuLayer();
    if (!layer) return false;
    var item = document.createElement('div');
    item.className = 'est-danmaku-item' + (entry.soft ? ' is-soft' : '');
    item.setAttribute('data-lane', String(lane));
    item.setAttribute('data-launched', String(now));
    // Carriles 1..N separados: cada comentario conserva su altura 10 s, así que
    // dos que salen casi a la vez nunca se pisan.
    item.style.top = (5 + lane * ((DANMAKU_LANES > 1 ? 56 / (DANMAKU_LANES - 1) : 0))) + '%';
    var body = document.createElement('span');
    body.className = 'est-danmaku-text';
    body.textContent = entry.who + ': ' + entry.text;
    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'est-danmaku-close';
    close.textContent = '×';
    close.title = 'Quitar este comentario del campo';
    close.setAttribute('aria-label', 'Quitar del campo el comentario de ' + entry.who);
    close.addEventListener('click', function () { removeDanmaku(item); });
    item.appendChild(body);
    item.appendChild(close);
    layer.appendChild(item);
    while (layer.children.length > DANMAKU_MAX) removeDanmaku(layer.firstElementChild);
    if (typeof item.addEventListener === 'function') {
      item.addEventListener('animationend', function () { removeDanmaku(item); });
    }
    // Red de seguridad: si la animación no dispara (pestaña en segundo plano),
    // el comentario no se queda pegado a la cancha para siempre.
    setTimeout(function () { removeDanmaku(item); }, DANMAKU_LIFETIME);
    S.danmaku.launched = now;
    return true;
  }
  // Saca de la cola lo que ya puede salir; el resto espera al siguiente intento.
  function drainDanmaku() {
    if (!danmakuLive()) return;
    var now = Date.now();
    while (S.danmaku.queue.length) {
      var next = S.danmaku.queue[0];
      // Demasiado viejo: el partido ya cambió de jugada y el comentario sobra.
      if (now - next.at > DANMAKU_QUEUE_TTL) {
        S.danmaku.queue.shift();
        S.danmaku.dropped++;
        announceDanmaku(danmakuSkippedNote());
        continue;
      }
      if (now - S.danmaku.launched < DANMAKU_MIN_GAP) return; // respira entre salidas
      var lane = danmakuFreeLane(now);
      if (lane < 0) return;                                   // cancha ocupada
      S.danmaku.queue.shift();
      if (!launchDanmaku(next, lane, now)) return;
    }
  }
  // Arranca un temporizador solo si hay cola: sin mensajes no hay reloj corriendo.
  function scheduleDanmaku() {
    if (S.danmaku.timer || !S.danmaku.queue.length) return;
    S.danmaku.timer = setTimeout(function () {
      S.danmaku.timer = null;
      drainDanmaku();
      scheduleDanmaku();
    }, DANMAKU_MIN_GAP);
  }
  function pushDanmaku(who, text, opts) {
    var layer = danmakuLayer();
    if (!layer) return;
    // Silenciada: el mensaje sigue en el registro de la grada, pero no cruza la
    // cancha. Al recuperar la grada no se rellena con lo que llegó en silencio.
    if (S.danmakuMuted) return;
    var entry = {
      who: String(who || 'Aficionado').slice(0, 40),
      text: String(text || '').slice(0, 120),
      soft: Boolean(opts && opts.soft),
      at: Date.now()
    };
    S.danmaku.seq++;
    // Control de cantidad: la cola es corta y lo que sobra se silencia.
    if (S.danmaku.queue.length >= DANMAKU_QUEUE_MAX) {
      S.danmaku.dropped++;
      announceDanmaku(danmakuSkippedNote());
      return;
    }
    S.danmaku.queue.push(entry);
    drainDanmaku();
    scheduleDanmaku();
  }

  // ===== Votación de la grada (moderación opt-in) =====
  function standsLive() {
    return Boolean(S.currentMatchId && S.match
      && ['live', 'halftime', 'extra_time', 'shootout'].indexOf(S.match.status) >= 0);
  }
  function renderStands(state) {
    var box = el['est-stands-vote'];
    if (!box) return;
    S.stands = state || null;
    var st = state || {};
    box.hidden = !S.currentMatchId;
    if (box.hidden) return;
    var status = el['est-stands-status'];
    var tally = el['est-stands-tally'];
    var openBtn = el['est-stands-open'];
    var yes = el['est-stands-yes'];
    var no = el['est-stands-no'];
    var votes = st.votes || { yes: 0, no: 0, total: 0 };
    var quorum = Number(st.quorum || 3);
    var isOpen = st.status === 'open';
    var voted = st.yourVote != null;
    if (status) {
      if (st.allowsInsults) {
        status.textContent = 'Grada picante: la mayoría aceptó y en este partido se puede insultar sin censura.';
        status.className = 'est-stands-status is-allowed';
      } else if (isOpen) {
        var missing = Math.max(0, quorum - Number(votes.yes || 0));
        status.textContent = 'Votación en curso para permitir insultos en la grada.'
          + (missing ? ' Faltan ' + missing + ' voto(s) a favor.' : '');
        status.className = 'est-stands-status is-open';
      } else if (st.status === 'rejected') {
        status.textContent = 'La grada decidió mantener la censura en este partido.';
        status.className = 'est-stands-status is-rejected';
      } else {
        status.textContent = 'La grada está censurada. Si la mayoría acepta, este partido permite insultos.';
        status.className = 'est-stands-status';
      }
    }
    if (openBtn) {
      openBtn.hidden = Boolean(st.allowsInsults);
      openBtn.textContent = isOpen ? 'Votación en curso…' : 'Pedir votación';
      openBtn.disabled = isOpen || !standsLive();
      openBtn.title = standsLive() ? 'Abre una votación para permitir insultos en este partido' : 'La votación se abre con el partido en juego';
    }
    if (yes) { yes.hidden = !isOpen || voted; yes.disabled = !isOpen || voted; }
    if (no) { no.hidden = !isOpen || voted; no.disabled = !isOpen || voted; }
    if (tally) {
      tally.textContent = votes.total
        ? 'A favor ' + Number(votes.yes || 0) + ' · En contra ' + Number(votes.no || 0) + ' · Quórum ' + quorum
        : 'Quórum: ' + quorum + ' votos a favor para habilitar los insultos.';
    }
  }
  function onStandsState(data) {
    if (!data || data.matchId !== S.currentMatchId) return;
    renderStands(data.stands || null);
  }
  function emitStands(event, allow) {
    if (!crowdReady()) { setCrowdMessage('Elige un partido para participar.', 'error'); return; }
    try {
      S.socket.emit(event, { matchId: S.currentMatchId, allow: allow !== false }, function (res) {
        if (!res || !res.ok) {
          var code = res && res.code;
          setCrowdMessage(code === 'not_live'
            ? 'La votación de la grada se abre con el partido en juego.'
            : code === 'ya_votaste' ? 'Ya votaste en esta votación.'
            : code === 'espera_para_repetir' ? 'Espera un momento antes de repetir la votación.'
            : 'No se pudo registrar el voto.', 'error');
          if (res && res.stands) renderStands(res.stands);
          return;
        }
        if (res.stands) renderStands(res.stands);
        setCrowdMessage('', '');
      });
    } catch (_) { setCrowdMessage('No se pudo registrar el voto.', 'error'); }
  }
  function openStandsVote() { emitStands('football:stands_open', true); }
  function castStandsVote(allow) { emitStands('football:stands_vote', allow); }

  function bindCrowdControls() {
    var form = el['est-crowd-form'];
    if (form) form.addEventListener('submit', sendCrowdChat);
    var mute = el['est-danmaku-mute'];
    if (mute) mute.addEventListener('click', toggleDanmakuMuted);
    var box = el['est-crowd-reactions'];
    if (box) {
      box.addEventListener('click', function (event) {
        var target = event.target;
        var button = target && typeof target.closest === 'function' ? target.closest('[data-crowd-reaction]') : null;
        if (!button) return;
        sendCrowdReaction(button.getAttribute('data-crowd-reaction'));
      });
    }
    var standsBox = el['est-stands-vote'];
    if (standsBox) {
      standsBox.addEventListener('click', function (event) {
        var target = event.target;
        var button = target && typeof target.closest === 'function' ? target.closest('button') : null;
        if (!button) return;
        if (button.id === 'est-stands-open') return openStandsVote();
        var vote = button.getAttribute('data-stands-vote');
        if (vote) castStandsVote(vote === 'si');
      });
    }
    renderStands(S.stands);
    renderDanmakuMute();
    // Si la visita arranca con la grada silenciada, se avisa una sola vez; si no,
    // se deja el anuncio vacío (no hay nada que contar).
    announceDanmaku(S.danmakuMuted ? 'Comentarios de la grada silenciados: ya no cruzan la cancha.' : '');
    resetCrowdFeed();
    updateCrowdAvailability();
  }
  function onStatus(data) {
    if (!data || data.matchId !== S.currentMatchId || !S.match) return;
    var code = data.code;
    if (code === 'postponed') {
      toast('Partido pospuesto. Tus apuestas fueron reembolsadas.', 'lose');
      S.match.status = 'postponed';
      S.playStopped = true;
    } else if (code === 'kickoff' || code === 'late_kickoff' || code === 'match_started' || code === 'live') {
      S.match.status = 'live';
      if (code === 'live' || code === 'match_started') S.playStopped = false;
      var liveMarket = S.markets['1x2'];
      S.markets = liveMarket ? { '1x2': liveMarket } : {};
      if (S.slip && S.slip.market !== '1x2' && !S.slip.idemKey) {
        S.slip = null;
        el['est-bet-slip'].hidden = true;
        betMsg('La boleta pre-partido se cerró al iniciar el juego.', false);
      }
    } else if (code === 'halftime' || code === 'extra_time' || code === 'shootout') {
      S.match.status = code;
      S.playStopped = code === 'halftime' || code === 'shootout';
      var currentLiveMarket = S.markets['1x2'];
      S.markets = currentLiveMarket ? { '1x2': currentLiveMarket } : {};
    } else if (code === 'full_time' || code === 'settled' || code === 'finished') {
      S.match.status = 'finished';
      S.playStopped = true;
      S.ballCarrierId = null;
      if (data.result) { S.match.result = data.result; S.score = {home:Number(data.result.home) || 0, away:Number(data.result.away) || 0}; }
      renderHighlights(data.highlights || null);
      refreshFan({ celebrate: true });
    } else if (code === 'rescheduled') {
      if (data.scheduledKickoffAt != null && Number.isFinite(Number(data.scheduledKickoffAt))) {
        S.match.scheduledKickoffAt = Number(data.scheduledKickoffAt);
      }
      if (data.day != null) S.match.day = data.day;
      if (data.block != null) S.match.block = data.block;
      updateLobbyMatchKickoff(data.matchId, data.scheduledKickoffAt, data.day, data.block);
      if (data.automatic) {
        S.match.autoRescheduled = true;
        // El compromiso y sus cuotas siguen vigentes: conservar los mercados
        // prepartido para apostar al nuevo horario.
        if (S.slip && !S.slip.idemKey) closeSlip();
      }
      toast(data.automatic ? 'El partido no empezó y fue reprogramado. Las apuestas siguen abiertas para el nuevo horario.' : 'Horario del partido reprogramado.', 'info');
    }
    renderScoreboard();
    renderMarkets();
    renderMyBets();
    updateTextFallback();
    renderPreshow(currentServerTime());
  }

  function onRescheduled(data) {
    if (!data) return;
    updateLobbyMatchKickoff(data.matchId, data.scheduledKickoffAt, data.day, data.block);
    if (S.currentMatchId === data.matchId && S.match) {
      if (data.scheduledKickoffAt != null && Number.isFinite(Number(data.scheduledKickoffAt))) {
        S.match.scheduledKickoffAt = Number(data.scheduledKickoffAt);
      }
      if (data.day != null) S.match.day = data.day;
      if (data.block != null) S.match.block = data.block;
    }
    if (S.lobby) renderLobby(S.lobby, true);
    else renderPreshow(currentServerTime());
  }

  // ===== Cuotas =====
  var MARKET_LABEL = {
    '1x2': 'Resultado (1X2)', 'double_chance': 'Doble oportunidad', 'handicap_home_minus1': 'Hándicap local −1',
    'handicap_home_plus1': 'Hándicap local +1', 'over_under_1.5': 'Goles 1.5', 'over_under_2.5': 'Goles 2.5',
    'over_under_3.5': 'Goles 3.5', 'btts': 'Ambos anotan', 'correct_score': 'Marcador exacto',
    'win_to_nil_home': 'Local gana a cero', 'win_to_nil_away': 'Visita gana a cero',
    'team_total_home_0.5': 'Goles local 0.5', 'team_total_home_1.5': 'Goles local 1.5',
    'team_total_away_0.5': 'Goles visita 0.5', 'team_total_away_1.5': 'Goles visita 1.5',
    'ht_ft': 'Descanso / final', 'first_scorer': 'Primer goleador',
    'yellow_cards_over_under_3.5': 'Amarillas 3.5', 'yellow_cards_over_under_4.5': 'Amarillas 4.5',
    'both_teams_booked': 'Ambos equipos amonestados', 'red_card': 'Tarjeta roja en el partido'
  };
  // Hándicap asiático: la línea vive en la clave del mercado («minus0.75» → −0,75)
  // porque la escalera se calcula por partido. Cuarto de línea = empuje parcial.
  function asianLineLabel(market) {
    var m = /^asian_handicap_home_(minus|plus)(\d+(?:\.\d+)?)$/.exec(String(market || ''));
    if (!m) return null;
    var line = (m[1] === 'minus' ? '−' : '+') + String(m[2]).replace('.', ',');
    var devuelve = /\.[257]5$/.test(m[2]) || m[2].indexOf('.25') >= 0 || m[2].indexOf('.75') >= 0;
    return 'Hándicap asiático ' + line + (devuelve ? ' (empuje)' : '');
  }
  function selLabel(market, key, selection) {
    // El servidor manda el nombre cuando el mercado no se puede leer de la clave
    // (primer goleador: la selección es el id del jugador).
    if (selection && selection.label) return selection.label;
    var map = { home: 'Local', draw: 'Empate', away: 'Visita', over: 'Más', under: 'Menos', yes: 'Sí', no: 'No' };
    if (key === 'other') return market === 'correct_score' ? 'Otro resultado' : market === 'first_scorer' ? 'Otro jugador' : 'Otro';
    if (key === 'none') return 'Sin goles (0-0)';
    if (market === 'asian_handicap_home' || market.indexOf('asian_handicap_home_') === 0) {
      return ({ home: 'Local', away: 'Visita' })[key] || map[key] || key;
    }
    if (map[key]) return map[key];
    if (market === 'double_chance') return ({ home_draw: 'Local o Empate', home_away: 'Local o Visita', draw_away: 'Empate o Visita',
      '1X': 'Local o Empate', '12': 'Local o Visita', 'X2': 'Empate o Visita' })[key] || key;
    if (market === 'ht_ft') {
      var names = { home: 'Local', draw: 'Empate', away: 'Visita' };
      var parts = String(key).split('_');
      return (names[parts[0]] || parts[0]) + ' / ' + (names[parts[1]] || parts[1]);
    }
    if (market.indexOf('handicap') === 0) return ({ home: 'Local −1', draw: 'Empate hándicap', away: 'Visita +1' })[key] || key;
    return key;
  }
  function onOdds(data) {
    if (!data || data.matchId !== S.currentMatchId) return;
    S.markets[data.market] = data.selections || [];
    (data.selections || []).forEach(function (s) {
      var mk = data.market + ':' + s.key;
      var prev = S.movement[mk] && S.movement[mk].price;
      S.movement[mk] = { price: s.price, dir: prev == null ? 'flat' : (s.price > prev ? 'up' : s.price < prev ? 'down' : 'flat') };
    });
    syncSlipPrice(data);
    renderMarkets();
  }
  // La cuota puede moverse con la boleta abierta (otra apuesta, los apostadores
  // simulados, el propio partido). La boleta muestra SIEMPRE el precio vigente,
  // que es el que aplica el servidor al confirmar, y avisa del cambio.
  function syncSlipPrice(data) {
    var slip = S.slip;
    if (!slip || slip.matchId !== data.matchId || slip.market !== data.market) return;
    var current = null;
    (data.selections || []).forEach(function (s) { if (s.key === slip.selection) current = s; });
    if (!current || current.price === slip.price) return;
    var previous = slip.price;
    slip.price = current.price; slip.implied = current.implied;
    el['est-slip-odds'].textContent = Number(current.price).toFixed(2);
    el['est-slip-implied'].textContent = pct(current.implied);
    if (!S.submitting) {
      betMsg('La cuota cambió de ' + Number(previous).toFixed(2) + ' a ' + Number(current.price).toFixed(2) + '.', current.price > previous);
    }
  }
  function renderMarkets() {
    var box = el['est-markets'];
    var keys = Object.keys(S.markets || {});
    var ended = S.match && ['settled', 'finished', 'postponed'].indexOf(S.match.status) >= 0;
    var live = S.match && ['live', 'halftime', 'extra_time', 'shootout'].indexOf(S.match.status) >= 0;
    var suspended = Boolean(live && S.playStopped);
    var canRetry = Boolean(S.slip && S.slip.idemKey && S.slip.requestStake === Math.floor(Number(el['est-stake'].value || 0)));
    if (el['est-place-bet']) el['est-place-bet'].disabled = Boolean(S.submitting || !S.slip || ((ended || suspended) && !canRetry));
    if (!keys.length) { box.innerHTML = '<p class="est-muted">' + (ended ? 'Partido finalizado: mercados cerrados.' : 'Sin mercados disponibles todavía.') + '</p>'; return; }
    box.innerHTML = '';
    if (suspended) {
      var notice = document.createElement('p'); notice.className = 'est-muted';
      notice.textContent = 'Mercado suspendido mientras el juego está detenido.';
      box.appendChild(notice);
    }
    // Una sola selección por categoría: los mercados donde ya hay una apuesta abierta
    // quedan bloqueados (el servidor también lo valida; esto solo evita el clic).
    var taken = {};
    (S.myBets || []).forEach(function (b) { if (b.status === 'open') taken[b.market] = b.selection; });
    keys.forEach(function (mk) {
      var sels = S.markets[mk] || []; if (!sels.length) return;
      var lockedBy = taken[mk];
      var group = document.createElement('div'); group.className = 'est-market-group';
      var head = document.createElement('div'); head.className = 'est-market-name'; head.textContent = MARKET_LABEL[mk] || asianLineLabel(mk) || mk; group.appendChild(head);
      var row = document.createElement('div'); row.className = 'est-selections';
      sels.forEach(function (s) {
        var mv = S.movement[mk + ':' + s.key];
        var btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'est-sel' + (S.slip && S.slip.market === mk && S.slip.selection === s.key ? ' selected' : '');
        var locked = lockedBy !== undefined && lockedBy !== s.key;
        btn.disabled = ended || suspended || locked;
        if (suspended) btn.title = 'Mercado suspendido durante la pausa del juego.';
        else if (locked) btn.title = 'Ya apostaste en esta categoría. Solo se permite una selección por mercado.';
        var arrow = mv && mv.dir === 'up' ? '<span class="est-sel-move up">▲</span>' : mv && mv.dir === 'down' ? '<span class="est-sel-move down">▼</span>' : '';
        var modelProbability = s.prob == null ? '' : 'modelo ' + pct(s.prob) + ' · ';
        btn.innerHTML = '<span class="est-sel-key">' + esc(selLabel(mk, s.key, s)) + '</span>' +
          '<span class="est-sel-odds">' + Number(s.price).toFixed(2) + arrow + '</span>' +
          '<span class="est-sel-implied">' + modelProbability + 'impl. ' + pct(s.implied) + '</span>';
        btn.setAttribute('aria-label', (MARKET_LABEL[mk] || mk) + ' ' + selLabel(mk, s.key, s) + ', cuota ' + Number(s.price).toFixed(2)
          + (s.prob == null ? '' : ', probabilidad del modelo ' + pct(s.prob)) + ', probabilidad implícita ' + pct(s.implied));
        btn.addEventListener('click', function () { if (!ended && !suspended && !locked) openSlip(mk, s); });
        row.appendChild(btn);
      });
      group.appendChild(row); box.appendChild(group);
    });
  }

  // ===== Boleta =====
  function stakeBounds() {
    var chips = Math.floor(S.chips || 0);
    var max = Math.min(Math.floor(chips * STAKE_MAX_FRAC), STAKE_ABS_MAX);
    var min = Math.min(Math.max(1, Math.floor(chips * STAKE_MIN_FRAC)), chips);
    if (min > max) { min = max; }
    return { min: Math.max(0, Math.floor(min)), max: Math.max(0, Math.floor(max)) };
  }
  function openSlip(market, sel) {
    S.slip = { matchId: S.currentMatchId, market: market, selection: sel.key, price: sel.price, implied: sel.implied, idemKey: null, requestStake: null };
    el['est-bet-slip'].hidden = false;
    el['est-slip-pick'].textContent = (MARKET_LABEL[market] || market) + ' · ' + selLabel(market, sel.key);
    el['est-slip-odds'].textContent = Number(sel.price).toFixed(2);
    el['est-slip-implied'].textContent = pct(sel.implied);
    var b = stakeBounds();
    el['est-stake'].min = b.min || 1; el['est-stake'].max = b.max || 1;
    el['est-slip-range'].textContent = 'Mín ' + fmt(b.min) + ' · Máx ' + fmt(b.max) + ' (10 %–50 % de tu saldo)';
    el['est-stake'].value = '';
    renderDenoms(b);
    renderMarkets();
    el['est-stake'].focus();
  }
  function renderDenoms(b) {
    var box = el['est-denoms']; box.innerHTML = '';
    if (b.min > 0) {
      var minBtn = document.createElement('button'); minBtn.type = 'button'; minBtn.className = 'est-denom'; minBtn.textContent = 'Mín';
      minBtn.addEventListener('click', function () { el['est-stake'].value = b.min; });
      box.appendChild(minBtn);
    }
    DENOMS.filter(function (d) { return d >= b.min && d <= b.max; }).forEach(function (d) {
      var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'est-denom'; btn.textContent = '+' + fmt(d);
      btn.addEventListener('click', function () {
        var cur = Number(el['est-stake'].value || 0);
        el['est-stake'].value = Math.min(b.max, cur + d);
      });
      box.appendChild(btn);
    });
    if (b.max > 0) {
      var maxBtn = document.createElement('button'); maxBtn.type = 'button'; maxBtn.className = 'est-denom'; maxBtn.textContent = 'Máx';
      maxBtn.addEventListener('click', function () { el['est-stake'].value = b.max; });
      box.appendChild(maxBtn);
    }
  }
  function closeSlip() { S.slip = null; el['est-bet-slip'].hidden = true; renderMarkets(); }
  function newBetIdempotencyKey() {
    try { return 'bet-' + crypto.randomUUID(); }
    catch (_) { return 'bet-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 14); }
  }
  function placeBet() {
    if (!S.slip || S.submitting) return;
    var slip = S.slip;
    var stake = Math.floor(Number(el['est-stake'].value || 0));
    var retry = Boolean(slip.idemKey && slip.requestStake === stake);
    if (!retry && S.match && ['live', 'halftime', 'extra_time', 'shootout'].indexOf(S.match.status) >= 0 && S.playStopped) {
      betMsg('Mercado suspendido mientras el juego está detenido.', false);
      return;
    }
    var b = stakeBounds();
    // Un reintento puede haber debitado ya el saldo; el servidor reconoce la
    // solicitud original antes de volver a comprobar límites o mercado.
    if (!retry && (stake < b.min || stake > b.max)) { betMsg('Monto fuera de rango (' + fmt(b.min) + '–' + fmt(b.max) + ').', false); return; }
    if (!retry) { slip.idemKey = newBetIdempotencyKey(); slip.requestStake = stake; }
    S.submitting = true; el['est-place-bet'].disabled = true; betMsg('Enviando…', true);
    var complete = false;
    var timeout = window.setTimeout(function () {
      if (complete) return;
      complete = true; S.submitting = false; renderMarkets();
      betMsg('No llegó la confirmación. Reintenta este mismo boleto o consulta tu historial; no se duplicará el débito.', false);
    }, 10000);
    S.socket.emit('football:bet', { matchId: slip.matchId, market: slip.market, selection: slip.selection, stake: stake, idemKey: slip.idemKey }, function (res) {
      if (complete) return;
      complete = true; window.clearTimeout(timeout);
      S.submitting = false;
      renderMarkets();
      if (!res || !res.ok || !res.bet) {
        // Para un fallo incierto se conserva la clave; un rechazo confirmado
        // permite corregir el boleto y comenzar una solicitud nueva.
        if (res && res.code && ['persistencia_pendiente', 'en_proceso', 'internal'].indexOf(res.code) < 0) {
          slip.idemKey = null; slip.requestStake = null;
        }
        if (res && res.code === 'insufficient_chips') loadBetHistory({ force: true });
        betMsg(humanError(res && res.code), false); return;
      }
      S.chips = res.chips; updateChips();
      if (S.currentMatchId === slip.matchId && !(S.myBets || []).some(function (bet) { return bet.id === res.bet.id; })) S.myBets.push(res.bet);
      renderMyBets();
      loadBetHistory();
      betMsg('¡Apuesta colocada! ' + fmt(stake) + ' fichas a ' + Number(res.bet.odds).toFixed(2) + '.', true);
      if (!res.replayed) bell('bet');
      if (S.slip === slip) closeSlip();
    });
  }
  function betMsg(text, ok) { el['est-bet-msg'].textContent = text; el['est-bet-msg'].className = 'est-bet-msg ' + (ok ? 'ok' : 'err'); }
  function humanError(code) {
    return ({
      no_identity: 'Vuelve a entrar al Estadio (sesión no resuelta).', insufficient_chips: 'Saldo insuficiente.',
      stake_bajo_minimo: 'Monto por debajo del mínimo (10 % de tu saldo).', stake_sobre_maximo: 'Monto sobre el tope (50 % del saldo o 25 000).',
      market_suspended: 'Mercado suspendido momentáneamente.', selection_closed: 'Mercado cerrado.',
      match_ended: 'El partido ya terminó.', rate_limit: 'Demasiadas apuestas seguidas; espera un momento.',
      window_cerrada: 'Fuera de la ventana de apuestas.', no_match: 'Partido no encontrado.',
      mercado_ya_apostado: 'Ya apostaste en esta categoría: solo se permite una selección por mercado.',
      mercado_cambio: 'La cuota cambió justo al confirmar y no se cobró nada. Revisa el precio y vuelve a apostar.'
    })[code] || ('No se pudo apostar (' + (code || 'error') + ').');
  }

  function humanCashoutError(code) {
    return ({
      market_not_cashable: 'Este mercado no admite cash-out en vivo (solo 1X2).',
      price_unavailable: 'Precio no disponible en este momento; intenta de nuevo en unos segundos.',
      market_suspended: 'Cash-out suspendido momentáneamente.', match_ended: 'El partido ya terminó.',
      not_open: 'Esta apuesta ya no está abierta.', not_your_bet: 'Apuesta no encontrada.',
      no_identity: 'Vuelve a entrar al Estadio (sesión no resuelta).', rate_limit: 'Demasiadas acciones seguidas; espera un momento.'
    })[code] || ('No se pudo cobrar la apuesta (' + (code || 'error') + ').');
  }

  // ===== Mis apuestas + liquidación =====
  function renderMyBets() {
    var box = el['est-mybets'];
    // En vivo la lista se vuelve a pintar (pausas, cash-out, liquidaciones).
    // Conservamos el desplazamiento dentro del mismo partido para no devolver
    // a la persona a la primera apuesta mientras revisaba las últimas.
    var matchId = S.currentMatchId || '';
    var keepScroll = box.dataset.matchId === matchId;
    var scrollTop = keepScroll ? box.scrollTop : 0;
    box.innerHTML = '';
    var open = (S.myBets || []).filter(function (b) { return b.status === 'open'; });
    if (!open.length) {
      var ended = S.match && ['settled', 'finished', 'postponed'].indexOf(S.match.status) >= 0;
      box.innerHTML = '<li class="est-muted">Sin apuestas abiertas.' +
        (ended ? ' Este partido ya terminó: revisa «Historial y pagos» para ver el resultado y lo acreditado.' : '') + '</li>';
      box.dataset.matchId = matchId;
      box.scrollTop = 0;
      renderLedgerBadges();
      return;
    }
    open.forEach(function (b) {
      var li = document.createElement('li'); li.className = 'est-mybet';
      li.innerHTML = '<span class="est-mybet-pick">' + esc(selLabel(b.market, b.selection)) + '</span>' +
        '<span class="est-mybet-odds">' + Number(b.odds).toFixed(2) + '</span>' +
        '<span class="est-mybet-meta">' + esc(MARKET_LABEL[b.market] || b.market) + ' · ' + fmt(b.stake) + ' fichas' + (b.inPlay ? ' · en vivo ' + b.minuteAtPlacement + "'" : '') + '</span>' +
        '<span class="est-mybet-meta">Paga ' + fmt(b.potentialPayout) + '</span>';
      var inPlayNow = S.match && ['live', 'halftime', 'extra_time', 'shootout'].indexOf(S.match.status) >= 0;
      if (b.status === 'open' && inPlayNow && b.market !== '1x2') {
        var note = document.createElement('span'); note.className = 'est-mybet-meta';
        note.textContent = 'Cash-out no disponible en vivo para este mercado (solo 1X2).';
        li.appendChild(note);
      } else if (b.status === 'open' && inPlayNow) {
        var co = document.createElement('button'); co.type = 'button'; co.className = 'est-cashout'; co.textContent = 'Cobrar ahora (cash-out)';
        co.disabled = Boolean(S.playStopped);
        if (S.playStopped) co.title = 'Cash-out suspendido durante la pausa del juego.';
        co.addEventListener('click', function () { cashout(b.id, co); });
        li.appendChild(co);
      }
      box.appendChild(li);
    });
    box.dataset.matchId = matchId;
    box.scrollTop = scrollTop;
    renderLedgerBadges();
  }

  // ===== Historial de apuestas y pagos (vista propia) =====
  //
  // La liquidación ocurre en el servidor aunque el jugador esté desconectado, así
  // que las fichas ya están acreditadas cuando vuelve. Esta vista las hace visibles
  // en su propio espacio a pantalla completa —no dentro de las columnas del
  // Estadio— y se abre desde el nav, desde el panel «Mis apuestas» o con
  // /estadio#apuestas. Solo necesita HTTP: funciona sin socket y con el partido ya
  // jugado.
  var BETS_SEEN_KEY = 'mc-estadio-bets-seen';
  var LEDGER_HASH = '#apuestas';
  var LEDGER_STALE_MS = 20000;   // al abrir, si el historial es más viejo, se refresca
  var BET_RANKING_AVATARS = { fox: '🦊', tiger: '🐯', panda: '🐼', owl: '🦉', alien: '👽', robot: '🤖', crown: '👑', diamond: '💎' };

  function setBetRankingSubscription(active) {
    S.betRankingSubscribed = Boolean(active);
    if (!S.socket || !S.socket.connected) return;
    S.socket.emit(active ? 'bet_ranking_get' : 'bet_ranking_unsubscribe');
  }

  function setLedgerView(view) {
    S.ledgerView = view === 'ranking' ? 'ranking' : 'history';
    var ranking = S.ledgerView === 'ranking';
    if (el['est-ledger-history-view']) el['est-ledger-history-view'].hidden = ranking;
    if (el['est-ledger-ranking-view']) el['est-ledger-ranking-view'].hidden = !ranking;
    if (el['est-ledger-tab-history']) el['est-ledger-tab-history'].setAttribute('aria-pressed', String(!ranking));
    if (el['est-ledger-tab-ranking']) el['est-ledger-tab-ranking'].setAttribute('aria-pressed', String(ranking));
    if (el['est-ledger-title']) el['est-ledger-title'].textContent = ranking ? 'Ranking global de apuestas' : 'Historial de apuestas y pagos';
    if (el['est-ledger-sub']) el['est-ledger-sub'].textContent = ranking
      ? 'Tu espacio personal en vivo: volumen acumulado del Casino y el Estadio, medido en fichas virtuales.'
      : 'Todas tus apuestas del Estadio, cómo terminó cada partido y lo que se acreditó a tu saldo.';
    setBetRankingSubscription(ranking);
    if (ranking) renderBetRanking();
  }

  function renderBetRanking() {
    var list = el['est-bet-ranking-list'];
    var personal = el['est-bet-ranking-personal'];
    if (!list || !personal) return;
    var snapshot = S.betRanking;
    var source = ['total', 'casino', 'stadium'].indexOf(S.betRankingSource) >= 0 ? S.betRankingSource : 'total';
    var labels = { total: 'Total', casino: 'Casino', stadium: 'Estadio' };
    var fields = {
      total: { rank: 'totalRank', amount: 'totalWagered' },
      casino: { rank: 'casinoRank', amount: 'casinoWagered' },
      stadium: { rank: 'stadiumRank', amount: 'stadiumWagered' }
    };
    Array.prototype.forEach.call(document.querySelectorAll('[data-bet-ranking-source]'), function (button) {
      var selected = button.getAttribute('data-bet-ranking-source') === source;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    var connected = Boolean(S.socket && S.socket.connected);
    if (el['est-bet-ranking-live']) {
      el['est-bet-ranking-live'].textContent = connected ? '● EN VIVO' : '○ Reconectando…';
      el['est-bet-ranking-live'].classList.toggle('disconnected', !connected);
    }
    if (!snapshot) {
      personal.innerHTML = '<div class="est-bet-ranking-empty">' + (connected ? 'Conectando con el ranking…' : 'Sin conexión. Se actualizará al reconectar.') + '</div>';
      list.innerHTML = '<div class="est-bet-ranking-empty">' + (connected ? 'Solicitando la clasificación combinada…' : 'El ranking requiere conexión.') + '</div>';
      return;
    }
    var me = snapshot.me;
    var metric = fields[source];
    if (me) {
      var rank = me[metric.rank];
      var sourceParticipants = snapshot.participantsBySource && snapshot.participantsBySource[source] != null
        ? snapshot.participantsBySource[source] : (snapshot.participants || 0);
      var stadiumDecisions = Number(me.stadiumDecisions) || 0;
      var stadiumWins = Number(me.stadiumWins) || 0;
      var stadiumLosses = Number(me.stadiumLosses) || 0;
      var stadiumHitRate = me.stadiumHitRate == null ? '—' : fmt(me.stadiumHitRate) + '%';
      var stadiumNet = Math.trunc(Number(me.stadiumNet) || 0);
      var stadiumNetLabel = (stadiumNet > 0 ? '+' : stadiumNet < 0 ? '−' : '') + '◆ ' + fmt(Math.abs(stadiumNet));
      var stadiumNetTone = stadiumNet > 0 ? 'positive' : stadiumNet < 0 ? 'negative' : 'neutral';
      personal.innerHTML = '<div class="est-bet-ranking-me-place"><small>TU PUESTO · ' + labels[source].toUpperCase() + '</small><b>' + (rank ? '#' + fmt(rank) : '—') + '</b><span>' + (rank ? 'de ' + fmt(sourceParticipants) + ' jugadores' : 'Aún sin apuestas en este ranking') + '</span></div>' +
        '<div class="est-bet-ranking-me-total"><small>VOLUMEN ACUMULADO</small><b>◆ ' + fmt(me.totalWagered) + '</b><span>Casino + Estadio</span></div>' +
        '<div class="est-bet-ranking-me-source"><small>CASINO</small><b>◆ ' + fmt(me.casinoWagered) + '</b><span>Fichas apostadas</span></div>' +
        '<div class="est-bet-ranking-me-source"><small>ESTADIO</small><b>◆ ' + fmt(me.stadiumWagered) + '</b><span>' + fmt(me.stadiumBets || 0) + ' apuestas</span></div>' +
        '<div class="est-bet-ranking-me-source est-bet-ranking-me-performance"><small>ACIERTOS · ESTADIO</small><b>' + stadiumHitRate + '</b><span>' + (stadiumDecisions ? fmt(stadiumWins) + ' ganadas · ' + fmt(stadiumLosses) + ' perdidas' : 'Sin resultados definitivos') + '</span></div>' +
        '<div class="est-bet-ranking-me-source est-bet-ranking-me-performance"><small>NETO · ESTADIO</small><b class="est-bet-ranking-net ' + stadiumNetTone + '">' + stadiumNetLabel + '</b><span>Balance de ' + fmt(me.stadiumSettledBets || 0) + ' apuestas liquidadas</span></div>';
    } else {
      personal.innerHTML = '<div class="est-bet-ranking-empty">No pudimos asociar esta conexión con un perfil del ranking.</div>';
    }
    if (el['est-bet-ranking-updated']) {
      var time = snapshot.updatedAt ? new Date(snapshot.updatedAt).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : '';
      el['est-bet-ranking-updated'].textContent = fmt(snapshot.totalWagered || 0) + ' fichas apostadas en ' + fmt(snapshot.participants || 0) + ' jugadores' + (time ? ' · actualizado ' + time : '') + '. Fichas 100% virtuales.';
    }
    var entries = snapshot.ranking[source] || [];
    if (!entries.length) {
      list.innerHTML = '<div class="est-bet-ranking-empty">Todavía no hay apuestas registradas en ' + labels[source] + '.</div>';
      return;
    }
    var medals = ['🥇', '🥈', '🥉'];
    list.innerHTML = entries.map(function (entry) {
      var own = Boolean(me && me.name === entry.name);
      return '<div class="est-bet-ranking-row ' + (entry.place === 1 ? 'leader ' : '') + (own ? 'self' : '') + '" role="row">' +
        '<span class="est-bet-ranking-place" role="cell">' + (medals[entry.place - 1] || '#' + fmt(entry.place)) + '</span>' +
        '<span class="est-bet-ranking-player" role="cell"><i>' + (BET_RANKING_AVATARS[entry.avatar] || '🦊') + '</i><b>' + esc(entry.name) + '</b></span>' +
        '<span class="est-bet-ranking-value primary" role="cell">◆ ' + fmt(entry.totalWagered) + '</span>' +
        '<span class="est-bet-ranking-value" role="cell">◆ ' + fmt(entry.casinoWagered) + '</span>' +
        '<span class="est-bet-ranking-value" role="cell">◆ ' + fmt(entry.stadiumWagered) + '</span>' +
        '</div>';
    }).join('');
  }

  function betsSeenId() { return 'p:' + ((S.profile && S.profile.id) || S.token || 'anon'); }
  function betsSeenAt() {
    try {
      var map = JSON.parse(localStorage.getItem(BETS_SEEN_KEY) || '{}') || {};
      return Number(map[betsSeenId()]) || 0;
    } catch (e) { return 0; }
  }
  function markBetsSeen(ts) {
    try {
      var map = {};
      try { map = JSON.parse(localStorage.getItem(BETS_SEEN_KEY) || '{}') || {}; } catch (e2) { map = {}; }
      map[betsSeenId()] = Math.max(Number(map[betsSeenId()]) || 0, Math.floor(Number(ts) || Date.now()));
      localStorage.setItem(BETS_SEEN_KEY, JSON.stringify(map));
    } catch (e) { /* sin storage: el aviso se recalcula al volver a entrar */ }
  }

  // --- Apertura y cierre de la vista ---
  function ledgerOpen() { return Boolean(el['est-ledger']) && !el['est-ledger'].hidden; }

  function openLedger(trigger) {
    var root = el['est-ledger'];
    if (!root || ledgerOpen()) return;
    S.ledgerTrigger = trigger || document.activeElement || null;
    root.hidden = false;
    if (document.body.classList) document.body.classList.add('est-ledger-open');
    try { if (location.hash !== LEDGER_HASH) history.replaceState(null, '', LEDGER_HASH); } catch (e) { /* sin history */ }
    setLedgerView('history');
    renderLedger();
    renderLedgerBadges();
    // Si el historial es viejo se pide fresco al abrir (el jugador viene a ver
    // pagos recientes); si acaba de cargarse, se reutiliza sin otra petición.
    var stale = !S.betHistoryFetchedAt || (Date.now() - S.betHistoryFetchedAt) > LEDGER_STALE_MS;
    loadBetHistory({ force: stale }).then(function () {
      if (!ledgerOpen() || !S.betsUnseen) return;
      // Ya lo está viendo: el aviso queda visible en esta visita y la marca se
      // mueve para que no vuelva a aparecer en la siguiente.
      markBetsSeen(S.betsUnseen.throughAt || Date.now());
    });
    if (root.focus) { try { root.focus(); } catch (e) { /* sin foco */ } }
  }

  function closeLedger() {
    var root = el['est-ledger'];
    if (!root || root.hidden) return;
    setBetRankingSubscription(false);
    root.hidden = true;
    if (document.body.classList) document.body.classList.remove('est-ledger-open');
    try { if (location.hash === LEDGER_HASH) history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* sin history */ }
    // El aviso de pagos nuevos se consume al cerrar el historial.
    S.betsUnseen = null;
    renderLedgerBadges();
    var trigger = S.ledgerTrigger;
    S.ledgerTrigger = null;
    if (trigger && trigger.focus) { try { trigger.focus(); } catch (e) { /* sin foco */ } }
  }

  // Foco contenido dentro del diálogo mientras está abierto (Tab / Shift+Tab).
  function trapLedgerFocus(e) {
    if (!ledgerOpen() || e.key !== 'Tab') return;
    var root = el['est-ledger'];
    var focusables = root.querySelectorAll('button:not([disabled]):not([hidden]), [href], [tabindex]:not([tabindex="-1"])');
    if (!focusables.length) return;
    // Se descartan los controles dentro de secciones ocultas (el filtro de partido
    // solo existe cuando hay partido seleccionado).
    var list = Array.prototype.filter.call(focusables, function (node) { return !node.closest('[hidden]'); });
    if (!list.length) return;
    var first = list[0], last = list[list.length - 1];
    var active = document.activeElement;
    if (active === root || list.indexOf(active) < 0) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
    if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }

  // --- Datos ---
  function loadBetHistory(options) {
    var force = Boolean(options && options.force);
    if (!S.token && !(S.profile && S.profile.id)) return Promise.resolve(null);
    if (!force && S.betHistory && S.betHistoryFetchedAt && (Date.now() - S.betHistoryFetchedAt) < 4000) return Promise.resolve(S.betHistory);
    var seen = betsSeenAt();
    var params = [];
    if (S.token) params.push('token=' + encodeURIComponent(S.token));
    params.push('limit=100');
    if (seen > 0) params.push('since=' + Math.floor(seen));
    var url = '/api/estadio/my-bets?' + params.join('&');
    var seq = ++S.betsRequestSeq;
    var balanceVersion = S.balanceVersion || 0;
    S.betsLoading = true;
    S.betsError = null;
    if (ledgerOpen()) renderLedger();
    return fetch(url, { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (data) {
        if (seq !== S.betsRequestSeq) return null;
        S.betsLoading = false;
        if (!data || !data.ok || !data.history) {
          S.betsError = 'load';
          if (ledgerOpen()) renderLedger();
          renderBallonDorMarket();
          return null;
        }
        // Nunca mezclar el historial del invitado con una sesión ya confirmada
        // por el socket, ni sobrescribir un saldo actualizado mientras viajaba.
        if (data.profile && data.profile.id && S.profile && S.profile.id && data.profile.id !== S.profile.id) {
          S.betsError = 'load';
          if (ledgerOpen()) renderLedger();
          return null;
        }
        S.betHistory = data.history;
        S.betHistoryFetchedAt = Date.now();
        if (!S.ballonDorRequestedSeasonMonth && Object.prototype.hasOwnProperty.call(data.history, 'ballonDorTicket')) {
          S.ballonDorReceipt = data.history.ballonDorTicket || null;
          if (S.ballonDorReceipt) {
            S.ballonDorReview = null;
            S.ballonDorIdempotencyKey = null;
          }
        }
        if (data.profile && data.profile.chips != null && balanceVersion === (S.balanceVersion || 0)) {
          S.chips = Number(data.profile.chips) || 0; updateChips();
        }
        if (data.history.unseen && data.history.unseen.count) {
          S.betsUnseen = data.history.unseen;
        } else if (!seen) {
          // Primera visita: se fija la base sin avisar de pagos antiguos.
          markBetsSeen(Date.now());
        }
        renderLedgerBadges();
        if (ledgerOpen()) renderLedger();
        renderBallonDorMarket();
        return data.history;
      })
      .catch(function () {
        if (seq !== S.betsRequestSeq) return null;
        S.betsLoading = false;
        S.betsError = 'load';
        if (ledgerOpen()) renderLedger();
        renderBallonDorMarket();
        return null;
      });
  }

  // --- Etiquetas ---
  function betStatusLabel(status) {
    return ({ open: 'Abierta', pending: 'En proceso', won: 'Ganada', lost: 'Perdida', void: 'Anulada', cashed: 'Cobrada' })[status] || status || '';
  }
  function betStatusGlyph(status) {
    return ({ open: '⌛', pending: '⌛', won: '✓', cashed: '💰', lost: '✕', void: '↩' })[status] || '•';
  }
  function whenLabel(ms, withYear) {
    if (!ms) return '';
    try {
      return new Date(ms).toLocaleString('es-MX', {
        day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
        year: withYear ? 'numeric' : undefined, timeZone: CASINO_TIME_ZONE
      });
    } catch (e) { return ''; }
  }
  function dayStamp(ms) {
    try {
      var parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: CASINO_TIME_ZONE }).format(new Date(ms));
      return parts;
    } catch (e) { return ''; }
  }
  var DAY_FMT = null;
  function dayLabel(ms) {
    var stamp = dayStamp(ms);
    var today = dayStamp(Date.now());
    var yesterday = dayStamp(Date.now() - 86400000);
    if (stamp && stamp === today) return 'Hoy';
    if (stamp && stamp === yesterday) return 'Ayer';
    try {
      if (!DAY_FMT) DAY_FMT = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: CASINO_TIME_ZONE });
      var text = DAY_FMT.format(new Date(ms));
      return text.charAt(0).toUpperCase() + text.slice(1);
    } catch (e) { return whenLabel(ms, true); }
  }
  function entryMatchLabel(entry) {
    var m = entry && entry.match;
    if (!m) {
      if (entry && entry.kind === 'future' && entry.seasonMonth) return 'Temporada ' + entry.seasonMonth;
      return 'Partido no disponible';
    }
    return teamFull(m.homeId) + ' vs ' + teamFull(m.awayId);
  }
  function matchupMarkup(match) {
    if (!match) return '';
    return clubCrestMarkup(match.homeId, 'est-ledger-crest') + '<span class="est-ledger-team">' + esc(teamFull(match.homeId)) + '</span> vs ' + clubCrestMarkup(match.awayId, 'est-ledger-crest') + '<span class="est-ledger-team">' + esc(teamFull(match.awayId)) + '</span>';
  }
  function entryScoreLine(entry) {
    var m = entry && entry.match;
    if (!m || !m.result) return '';
    return clubCrestMarkup(m.homeId, 'est-ledger-crest') +
      '<span class="est-ledger-team">' + esc(teamFull(m.homeId)) + '</span>' +
      '<b class="est-ledger-score">' + Number(m.result.home) + '–' + Number(m.result.away) + '</b>' +
      '<span class="est-ledger-team">' + esc(teamFull(m.awayId)) + '</span>' +
      clubCrestMarkup(m.awayId, 'est-ledger-crest');
  }
  function entryPickLabel(entry) {
    if (entry.kind === 'parlay') return 'Combinada de ' + ((entry.legs || []).length) + ' selecciones';
    if (entry.kind === 'future') {
      var what = entry.market === 'champion' ? 'campeón de liga' : entry.market === 'top4' ? 'top 4' : entry.market === 'golden_boot' ? 'bota de oro' : entry.market;
      return 'Futuro · ' + what + ': ' + teamName(entry.selection);
    }
    return selLabel(entry.market, entry.selection);
  }
  function entryMarketLabel(entry) {
    if (entry.kind === 'parlay') return 'Varias selecciones';
    if (entry.kind === 'future') return 'Apuesta a futuro';
    return MARKET_LABEL[entry.market] || entry.market;
  }
  function entryMoney(entry) {
    var payout = Number(entry.payout) || 0;
    if (entry.status === 'won') return { value: '+' + fmt(payout), note: 'pagado', tone: 'up' };
    if (entry.status === 'cashed') return { value: '+' + fmt(payout), note: 'cash-out', tone: 'up' };
    if (entry.status === 'void') return { value: '+' + fmt(payout || entry.stake), note: 'reembolso', tone: 'void' };
    if (entry.status === 'lost') return { value: '−' + fmt(entry.stake), note: 'sin pago', tone: 'down' };
    return { value: fmt(entry.potentialPayout || 0), note: 'potencial', tone: 'pending' };
  }

  // --- Render ---
  function renderLedgerBadges() {
    var unseenCount = S.betsUnseen && S.betsUnseen.count ? S.betsUnseen.count : 0;
    var openCount = (S.myBets || []).filter(function (b) { return b.status === 'open'; }).length;
    var navBadge = $('est-nav-badge');
    if (navBadge) {
      var n = unseenCount || openCount;
      navBadge.hidden = !n;
      navBadge.textContent = n > 9 ? '9+' : String(n);
      navBadge.dataset.tone = unseenCount ? 'payout' : 'open';
      navBadge.setAttribute('aria-label', unseenCount
        ? (unseenCount + (unseenCount === 1 ? ' pago nuevo' : ' pagos nuevos'))
        : (openCount + ' apuestas abiertas'));
    }
    var dot = el['est-bets-link-dot'];
    if (dot) dot.hidden = !unseenCount;
    var note = el['est-bets-link-note'];
    if (note) {
      note.textContent = unseenCount
        ? (unseenCount + (unseenCount === 1 ? ' pago nuevo' : ' pagos nuevos') + ' · +' + fmt(S.betsUnseen.credited) + ' fichas')
        : 'Ver todas tus apuestas y pagos';
      note.dataset.tone = unseenCount ? 'payout' : '';
    }
    var ledgerChips = el['est-ledger-chips'];
    if (ledgerChips) ledgerChips.textContent = fmt(S.chips) + ' fichas';
    var count = $('est-mybets-count');
    if (count) {
      count.hidden = !openCount;
      count.textContent = openCount + (openCount === 1 ? ' abierta' : ' abiertas');
    }
  }

  function renderLedgerStats(summary) {
    var box = el['est-ledger-stats'];
    if (!box) return;
    var s = summary || {};
    var staked = Number(s.staked) || 0, returned = Number(s.returned) || 0, net = Number(s.net) || 0;
    var byStatus = s.byStatus || {};
    var won = Number(byStatus.won || 0), lost = Number(byStatus.lost || 0);
    var settled = won + lost + Number(byStatus.void || 0) + Number(byStatus.cashed || 0);
    var hits = won + Number(byStatus.cashed || 0);
    var decisions = won + lost;
    var hitRate = decisions ? Math.round(won / decisions * 100) : null;
    function card(label, value, note, tone, extra) {
      return '<div class="est-ledger-stat' + (tone ? ' ' + tone : '') + '">' +
        '<span class="est-ledger-stat-label">' + esc(label) + '</span>' +
        '<b class="est-ledger-stat-value">' + esc(value) + '</b>' +
        '<span class="est-ledger-stat-note">' + esc(note) + '</span>' +
        (extra ? '<span class="est-ledger-stat-extra">' + esc(extra) + '</span>' : '') +
        '</div>';
    }
    box.innerHTML =
      card('Apostado', fmt(staked), settled + (settled === 1 ? ' apuesta resuelta' : ' apuestas resueltas'), '') +
      card('Cobrado', fmt(returned), hits + (hits === 1 ? ' con pago' : ' con pago'), 'up') +
      card('Neto', (net > 0 ? '+' : net < 0 ? '−' : '') + fmt(Math.abs(net)), decisions ? hitRate + ' % de acierto' : 'sin decisiones definitivas', net > 0 ? 'up' : net < 0 ? 'down' : '') +
      card('En juego', fmt(Number(s.openStake) || 0), (Number(s.open) || 0) + ((Number(s.open) || 0) === 1 ? ' apuesta abierta' : ' apuestas abiertas'), 'pending',
        Number(s.open) ? 'paga hasta ' + fmt(Number(s.openPotentialPayout) || 0) : '');
  }

  function renderLedgerUnseen() {
    var box = el['est-ledger-unseen'];
    if (!box) return;
    var unseen = S.betsUnseen;
    if (!unseen || !unseen.count) { box.hidden = true; box.innerHTML = ''; return; }
    var net = Number(unseen.net) || 0;
    box.hidden = false;
    box.innerHTML = '<span class="est-ledger-unseen-icon" aria-hidden="true">💸</span>' +
      '<div class="est-ledger-unseen-copy">' +
      '<b>Se liquidaron ' + unseen.count + (unseen.count === 1 ? ' apuesta' : ' apuestas') + ' mientras no estabas</b>' +
      '<span>' + (Number(unseen.credited) > 0
        ? '+' + fmt(unseen.credited) + ' fichas acreditadas a tu saldo'
        : 'Sin pagos en esas apuestas') +
      ' · neto ' + (net > 0 ? '+' : net < 0 ? '−' : '') + fmt(Math.abs(net)) + '</span></div>';
  }

  function ledgerFilterLabel(filter) {
    return ({ all: 'Todas', open: 'Abiertas', won: 'Ganadas', lost: 'Perdidas', void: 'Anuladas' })[filter] || 'Todas';
  }
  function ledgerEmptyMessage(filter) {
    if (S.betsOnlyMatch && S.currentMatchId) return 'No tienes apuestas en este partido.';
    if (filter === 'open') return 'No tienes apuestas abiertas. Tus apuestas del próximo partido aparecerán aquí.';
    if (filter === 'won') return 'Todavía no tienes apuestas ganadas. Cuando aciertes verás aquí el pago acreditado.';
    if (filter === 'lost') return 'No hay apuestas perdidas en tu historial.';
    if (filter === 'void') return 'No hay apuestas anuladas ni reembolsadas.';
    return 'Todavía no tienes apuestas en el Estadio. Elige una cuota, apuesta tus fichas y aquí verás cómo termina todo, con el pago acreditado aunque no estés conectado.';
  }

  function renderLedger() {
    var list = el['est-ledger-list'];
    if (!list) return;
    renderLedgerUnseen();
    var history = S.betHistory;
    renderLedgerStats(history && history.summary);

    // Chips de estado + filtro por partido.
    var chips = document.querySelectorAll('[data-ledger-filter]');
    Array.prototype.forEach.call(chips, function (chip) {
      var active = chip.getAttribute('data-ledger-filter') === S.ledgerFilter;
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', String(active));
    });
    var onlyMatch = el['est-ledger-only-match'];
    if (onlyMatch) {
      onlyMatch.hidden = !S.currentMatchId;
      if (!S.currentMatchId) S.betsOnlyMatch = false;
      onlyMatch.classList.toggle('active', Boolean(S.betsOnlyMatch));
      onlyMatch.setAttribute('aria-pressed', String(Boolean(S.betsOnlyMatch)));
      var current = S.currentMatchId && S.match ? teamName(S.match.homeId) + ' vs ' + teamName(S.match.awayId) : '';
      onlyMatch.innerHTML = current ? 'Solo ' + matchupMarkup(S.match) : 'Solo este partido';
    }

    if (S.betsError) {
      list.innerHTML = '<div class="est-ledger-state"><span class="est-ledger-state-icon" aria-hidden="true">⚠️</span>' +
        '<b>No se pudo cargar el historial</b>' +
        '<p>Revisa tu conexión e inténtalo de nuevo. Tus fichas y pagos no se pierden: la liquidación ocurre en el servidor.</p>' +
        '<button type="button" class="est-ledger-retry" data-ledger-retry>Reintentar</button></div>';
      var retry = list.querySelector('[data-ledger-retry]');
      if (retry) retry.addEventListener('click', function () { loadBetHistory({ force: true }); });
      return;
    }
    if (!history) {
      list.innerHTML = '<div class="est-ledger-skeleton" aria-hidden="true">' +
        '<span class="est-ledger-skeleton-row"></span><span class="est-ledger-skeleton-row"></span><span class="est-ledger-skeleton-row"></span></div>' +
        '<p class="est-ledger-state-text">Cargando historial y pagos…</p>';
      return;
    }

    var entries = (history.entries || []).slice();
    if (S.betsOnlyMatch && S.currentMatchId) {
      var matchId = S.currentMatchId;
      entries = entries.filter(function (entry) {
        if (entry.matchId === matchId) return true;
        return (entry.legs || []).some(function (leg) { return leg.matchId === matchId; });
      });
    }
    if (S.ledgerFilter === 'open') {
      entries = entries.filter(function (e) { return e.status === 'open' || e.status === 'pending'; });
    } else if (S.ledgerFilter !== 'all') {
      entries = entries.filter(function (e) { return e.status === S.ledgerFilter || (S.ledgerFilter === 'won' && e.status === 'cashed'); });
    }

    if (!entries.length) {
      list.innerHTML = '<div class="est-ledger-state"><span class="est-ledger-state-icon" aria-hidden="true">🎟️</span>' +
        '<b>' + esc(ledgerFilterLabel(S.ledgerFilter)) + ': nada por aquí</b>' +
        '<p>' + esc(ledgerEmptyMessage(S.ledgerFilter)) + '</p>' +
        '<button type="button" class="est-ledger-retry" data-ledger-go-markets>Ver cuotas del partido</button></div>';
      var go = list.querySelector('[data-ledger-go-markets]');
      if (go) go.addEventListener('click', function () {
        closeLedger();
        if (el['est-markets'] && el['est-markets'].scrollIntoView) el['est-markets'].scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      return;
    }

    var html = '';
    var currentDay = null;
    var dayEntries = [];
    function flushDay() {
      if (!dayEntries.length) return;
      var credited = dayEntries.reduce(function (sum, e) { return sum + (Number(e.payout) || 0); }, 0);
      var staked = dayEntries.reduce(function (sum, e) { return sum + (Number(e.stake) || 0); }, 0);
      var openInDay = dayEntries.filter(function (e) { return e.status === 'open' || e.status === 'pending'; }).length;
      html += '<h2 class="est-ledger-day"><span>' + esc(dayLabel(dayEntries[0]._at)) + '</span>' +
        '<small>' + dayEntries.length + (dayEntries.length === 1 ? ' apuesta' : ' apuestas') +
        (staked ? ' · ' + fmt(staked) + ' apostadas' : '') +
        (credited ? ' · ' + fmt(credited) + ' cobradas' : '') +
        (openInDay ? ' · ' + openInDay + ' en juego' : '') +
        '</small></h2>';
      dayEntries = [];
    }
    entries.forEach(function (entry) {
      entry._at = entry.settledAt || entry.placedAt || 0;
      var day = dayStamp(entry._at);
      if (day !== currentDay) { flushDay(); currentDay = day; }
      dayEntries.push(entry);
      html += ledgerRow(entry);
    });
    flushDay();

    if (history.totalEntries && Number(history.totalEntries) > (history.entries || []).length) {
      html += '<p class="est-ledger-foot-note">Mostrando las ' + (history.entries || []).length + ' apuestas más recientes de ' + history.totalEntries + '. Las anteriores se conservan en tu perfil.</p>';
    }

    list.innerHTML = html;
    Array.prototype.forEach.call(list.querySelectorAll('[data-ledger-refresh]'), function (button) {
      button.addEventListener('click', function () { loadBetHistory({ force: true }); });
    });
  }

  // Datos de la apuesta en fichas independientes: una fila de etiqueta + valor se
  // lee de un vistazo, mientras que un párrafo con separadores «·» obliga a
  // descifrarlo.
  function entryFacts(entry) {
    var facts = [{ label: 'Monto', value: fmt(entry.stake) + ' fichas' }];
    facts.push({ label: entry.kind === 'parlay' ? 'Cuota total' : 'Cuota', value: Number(entry.odds || 1).toFixed(2) });
    if (entry.inPlay && entry.minuteAtPlacement != null) {
      facts.push({ label: 'En vivo', value: entry.minuteAtPlacement + "'" });
    }
    if (entry.kind === 'future' && entry.seasonMonth) {
      facts.push({ label: 'Temporada', value: entry.seasonMonth });
    }
    if (entry._at) {
      facts.push({ label: entry.status === 'open' || entry.status === 'pending' ? 'Apostada' : 'Liquidada', value: whenLabel(entry._at) });
    }
    return facts;
  }

  function ledgerRow(entry) {
    var status = entry.status || 'open';
    var money = entryMoney(entry);
    var score = entryScoreLine(entry);
    var legs = '';
    if (entry.legs && entry.legs.length) {
      legs = '<ul class="est-ledger-legs">' + entry.legs.map(function (leg) {
        var legMatch = leg.match ? matchupMarkup(leg.match) : 'Partido';
        return '<li data-leg="' + esc(leg.status || '') + '">' +
          '<span class="est-ledger-leg-mark" aria-hidden="true">' + esc(betStatusGlyph(leg.status)) + '</span>' +
          '<span class="est-ledger-leg-copy"><b>' + esc(selLabel(leg.market, leg.selection)) + '</b>' +
          '<span class="est-ledger-leg-market">' + esc(MARKET_LABEL[leg.market] || leg.market) + '</span>' +
          '<small>' + legMatch + ' · ' + esc(betStatusLabel(leg.status)) + '</small></span>' +
          '<span class="est-ledger-leg-odds" title="Cuota">' + Number(leg.odds || 1).toFixed(2) + '</span>' +
          '</li>';
      }).join('') + '</ul>';
    }
    var facts = '<ul class="est-ledger-facts">' + entryFacts(entry).map(function (fact) {
      return '<li><span>' + esc(fact.label) + '</span><b>' + esc(fact.value) + '</b></li>';
    }).join('') + '</ul>';
    return '<article class="est-ledger-row" data-status="' + esc(status) + '" data-kind="' + esc(entry.kind || 'bet') + '">' +
      '<span class="est-ledger-glyph" aria-hidden="true">' + esc(betStatusGlyph(status)) + '</span>' +
      '<div class="est-ledger-row-main">' +
      '<div class="est-ledger-row-head">' +
      '<span class="est-ledger-pick">' + (entry.kind === 'future' && S.teams[entry.selection] ? clubCrestMarkup(entry.selection, 'est-inline-crest') : '') + esc(entryPickLabel(entry)) + '</span>' +
      '<span class="est-ledger-market">' + esc(entryMarketLabel(entry)) + '</span>' +
      '</div>' +
      '<p class="est-ledger-row-match">' +
      (score
        ? score + '<span class="est-ledger-jornada">J' + esc(entry.match.jornada) + '</span>'
        : (entry.match ? matchupMarkup(entry.match) : '<span class="est-ledger-team">' + esc(entryMatchLabel(entry)) + '</span>')) +
      '</p>' +
      facts +
      legs +
      '</div>' +
      '<div class="est-ledger-row-money">' +
      '<span class="est-ledger-status" data-status="' + esc(status) + '">' + esc(betStatusLabel(status)) + '</span>' +
      '<b class="est-ledger-payout" data-tone="' + esc(money.tone) + '">' + esc(money.value) + '</b>' +
      '<span class="est-ledger-payout-note">' + esc(money.note) + '</span>' +
      '</div>' +
      '</article>';
  }

  function setLedgerFilter(filter) {
    S.ledgerFilter = filter || 'all';
    renderLedger();
  }
  function cashout(betId, btn) {
    if (S.playStopped) { toast('Cash-out suspendido durante la pausa del juego.', ''); return; }
    btn.disabled = true; btn.textContent = 'Cobrando…';
    S.socket.emit('football:cashout', { betId: betId }, function (res) {
      if (!res || !res.ok) { btn.disabled = false; btn.textContent = 'Cobrar ahora (cash-out)'; toast(humanCashoutError(res && res.code), 'lose'); return; }
      S.chips = res.chips; updateChips();
      S.myBets = S.myBets.filter(function (b) { return b.id !== betId; });
      renderMyBets();
      renderMarkets();
      loadBetHistory();
      toast('Cash-out: +' + fmt(res.cashout) + ' fichas.', 'win'); bell('win');
    });
  }
  function onSettlement(data) {
    if (!data) return;
    var won = data.status === 'won';
    if (S.ballonDorReceipt && S.ballonDorReceipt.id === data.betId) {
      S.ballonDorReceipt.status = data.status;
      S.ballonDorReceipt.payout = Number(data.payout) || 0;
      S.ballonDorReceipt.settledAt = Date.now();
      S.ballonDorReceipt.reason = data.reason || null;
    }
    if (S.betHistory && Array.isArray(S.betHistory.entries)) {
      S.betHistory.entries.forEach(function (entry) {
        if (entry.kind === 'future' && entry.id === data.betId) {
          entry.status = data.status;
          entry.payout = Number(data.payout) || 0;
          entry.settledAt = Date.now();
        }
      });
    }
    S.myBets = S.myBets.filter(function (b) { return b.id !== data.betId; });
    renderMyBets();
    if (won) { toast('¡Apuesta ganada! +' + fmt(data.payout) + ' fichas.', 'win'); bell('win'); }
    else if (data.status === 'lost') { toast('Apuesta perdida' + (data.reason ? ': ' + data.reason : '') + '.', 'lose'); }
    else {
      toast('Apuesta ' + (data.status === 'void' ? 'anulada (reembolso)' : data.status) + '.', '');
    }
    // El historial refresca el saldo autoritativo y muestra la liquidación BDO.
    loadBetHistory({ force: true });
    // El pago de algunos boletos se confirma de forma asíncrona; volver a leer
    // evita mostrar un crédito imaginario sin dejar el saldo anterior indefinidamente.
    if (won || data.status === 'void') window.setTimeout(function () { loadBetHistory({ force: true }); }, 2000);
    loadBallonDorMarket();
    renderBallonDorMarket();
  }
  function updateChips() { S.balanceVersion = (S.balanceVersion || 0) + 1; el['est-chips'].textContent = fmt(S.chips) + ' fichas'; }

  // ===== Accesibilidad: texto alternativo =====
  function updateTextFallback() {
    if (!S.match) { el['est-text-state'].textContent = 'Sin partido seleccionado.'; return; }
    el['est-text-state'].textContent = teamFull(S.match.homeId) + ' ' + S.score.home + ' – ' + S.score.away + ' ' + teamFull(S.match.awayId) +
      (S.shootout ? '. Penales ' + Number(S.shootout.home) + '–' + Number(S.shootout.away) : '') +
      '. Minuto ' + S.minute + ' (' + phaseLabel(S.phase) + '). Posesión ' + pct(S.possession.home) + ' local. Estado: ' + (STATUS_LABEL[S.match.status] || S.match.status) + '.';
  }

  // ===== Toast + campana =====
  var toastTimer = null;
  function toast(text, kind) {
    var t = el['est-toast']; t.textContent = text; t.className = 'est-toast ' + (kind || ''); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 4200);
  }
  var actx = null;
  // Efectos sintetizados con Web Audio (sin archivos ni licencias).
  // Silbato: tono agudo con vibrato leve y armónicos + aliento de ruido.
  // Público: ruido rosado filtrado con envolvente lenta, más un acorde de subida.
  var noiseBuffer = null;
  function audioCtx() {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended' && actx.resume) actx.resume();
    return actx;
  }
  function getNoise(ctx) {
    if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
    var len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), data = buf.getChannelData(0);
    var b0 = 0, b1 = 0, b2 = 0; // filtro de ruido rosado (Paul Kellet)
    for (var i = 0; i < len; i++) {
      var white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179; b1 = 0.99332 * b1 + white * 0.0750759; b2 = 0.969 * b2 + white * 0.153852;
      data[i] = (b0 + b1 + b2 + white * 0.5362) * 0.11;
    }
    noiseBuffer = buf; return buf;
  }
  function whistle(ctx, t0, dur, gain) {
    var base = ctx.createOscillator(), lfo = ctx.createOscillator(), lfoGain = ctx.createGain(), g = ctx.createGain();
    var h2 = ctx.createOscillator(), h2g = ctx.createGain();
    base.type = 'sine'; base.frequency.setValueAtTime(2550, t0); base.frequency.linearRampToValueAtTime(2700, t0 + dur * 0.4);
    base.frequency.linearRampToValueAtTime(2620, t0 + dur);
    lfo.type = 'sine'; lfo.frequency.value = 36; lfoGain.gain.value = 55; lfo.connect(lfoGain); lfoGain.connect(base.frequency);
    h2.type = 'sine'; h2.frequency.value = 5100; h2g.gain.value = 0.22; h2.connect(h2g); h2g.connect(g);
    base.connect(g); g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.03); g.gain.setValueAtTime(gain, t0 + dur - 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    g.connect(ctx.destination);
    var breath = ctx.createBufferSource(), bf = ctx.createBiquadFilter(), bg = ctx.createGain();
    breath.buffer = getNoise(ctx); bf.type = 'bandpass'; bf.frequency.value = 3200; bf.Q.value = 6;
    bg.gain.setValueAtTime(0.0001, t0); bg.gain.exponentialRampToValueAtTime(gain * 0.3, t0 + 0.04); bg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    breath.connect(bf); bf.connect(bg); bg.connect(ctx.destination);
    [base, lfo, h2].forEach(function (o) { o.start(t0); o.stop(t0 + dur + 0.05); });
    breath.start(t0); breath.stop(t0 + dur + 0.05);
  }
  function crowdRoar(ctx, t0) {
    var src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = getNoise(ctx); src.loop = true;
    bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.7;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.5, t0 + 0.25);
    g.gain.setValueAtTime(0.5, t0 + 1.1); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.4);
    src.connect(bp); bp.connect(g); g.connect(ctx.destination);
    src.start(t0); src.stop(t0 + 2.5);
    [523.25, 659.25, 783.99].forEach(function (f, i) {
      var o = ctx.createOscillator(), og = ctx.createGain(), start = t0 + 0.15 + i * 0.09;
      o.type = 'triangle'; o.frequency.value = f; og.gain.setValueAtTime(0.0001, start);
      og.gain.exponentialRampToValueAtTime(0.07, start + 0.04); og.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);
      o.connect(og); og.connect(ctx.destination); o.start(start); o.stop(start + 1);
    });
  }
  function playSfx(kind) {
    if (!S.soundOn) return;
    try {
      var ctx = audioCtx(), t0 = ctx.currentTime + 0.01;
      if (kind === 'whistle') whistle(ctx, t0, 0.55, 0.16);
      else if (kind === 'final_whistle') { whistle(ctx, t0, 0.5, 0.16); whistle(ctx, t0 + 0.65, 0.5, 0.16); whistle(ctx, t0 + 1.3, 0.9, 0.16); }
      else if (kind === 'goal') { crowdRoar(ctx, t0); whistle(ctx, t0, 0.35, 0.12); }
    } catch (e) { /* audio no disponible */ }
  }
  var WHISTLE_EVENTS = {
    kickoff: 'whistle', goal_restart: 'whistle', halftime: 'whistle', second_half: 'whistle',
    full_time: 'final_whistle', foul: 'whistle', penalty_awarded: 'whistle'
  };

  function bell(kind) {
    if (!S.soundOn) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      var o = actx.createOscillator(), g = actx.createGain();
      var freq = kind === 'goal' ? 880 : kind === 'win' ? 1046 : 660;
      o.type = 'sine'; o.frequency.value = freq; g.gain.value = 0.0001;
      o.connect(g); g.connect(actx.destination); var t = actx.currentTime;
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.start(t); o.stop(t + 0.52);
    } catch (e) { /* audio no disponible */ }
  }

  var studioState = {
    mode: 'full',
    presetUrl: '/assets/casino-hero.webp',
    customDataUrl: null,
    fileName: null
  };

  function updateStudioPreview() {
    var card = el['est-studio-card-preview'];
    var img = el['est-studio-preview-img'];
    var textEl = el['est-studio-preview-text'];
    var labelEl = el['est-studio-preview-label'];
    var btn = el['est-studio-preview-btn'];
    var countEl = el['est-promo-char-count'];
    if (!card || !img || !textEl || !labelEl || !btn) return;

    var copy = (el['est-promo-copy-input'] ? el['est-promo-copy-input'].value : '') || '';
    var textPos = (el['est-promo-text-pos'] ? el['est-promo-text-pos'].value : 'bottom') || 'bottom';
    var textSize = (el['est-promo-text-size'] ? el['est-promo-text-size'].value : 'medium') || 'medium';
    var textAlign = (el['est-promo-text-align'] ? el['est-promo-text-align'].value : 'left') || 'left';
    var themeColor = (el['est-promo-theme-color'] ? el['est-promo-theme-color'].value : '#e5bd72') || '#e5bd72';
    var ctaText = (el['est-promo-cta-input'] ? el['est-promo-cta-input'].value.trim() : '') || 'Ver más';

    card.setAttribute('data-text-position', textPos);
    card.setAttribute('data-text-size', textSize);
    card.setAttribute('data-text-align', textAlign);

    if (countEl) {
      countEl.textContent = copy.length + ' / 140';
      if (copy.length >= 120) countEl.classList.add('warn');
      else countEl.classList.remove('warn');
    }

    var hasText = copy.trim().length > 0 && textPos !== 'hidden';
    textEl.textContent = hasText ? copy : (textPos === 'hidden' ? '' : 'Escribe el mensaje publicitario...');

    labelEl.style.borderColor = themeColor;
    labelEl.style.color = themeColor;
    btn.textContent = ctaText;
    btn.style.borderColor = themeColor;

    img.src = studioState.customDataUrl || studioState.presetUrl || '/assets/casino-hero.webp';
    updateStudioPreviewSize();
  }

  function updateStudioPreviewSize() {
    var card = el['est-studio-card-preview'];
    var meta = el['est-studio-preview-size'];
    if (!card || !meta) return;
    var rect = card.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      meta.textContent = 'Vista del editor: ' + Math.round(rect.width) + ' × ' + Math.round(rect.height) + ' px · publicación a ancho completo';
    } else {
      meta.textContent = 'Publicación: ancho completo · alto dinámico (mín. 140 px; móvil 150 px)';
    }
  }

  function setupStudioControls() {
    var copyInput = el['est-promo-copy-input'];
    var posSelect = el['est-promo-text-pos'];
    var sizeSelect = el['est-promo-text-size'];
    var alignSelect = el['est-promo-text-align'];
    var colorSelect = el['est-promo-theme-color'];
    var ctaInput = el['est-promo-cta-input'];
    var fileInput = el['est-promo-image-input'];
    var clearFileBtn = el['est-dropzone-clear-btn'];

    if (copyInput) copyInput.addEventListener('input', updateStudioPreview);
    if (posSelect) posSelect.addEventListener('change', updateStudioPreview);
    if (sizeSelect) sizeSelect.addEventListener('change', updateStudioPreview);
    if (alignSelect) alignSelect.addEventListener('change', updateStudioPreview);
    if (colorSelect) colorSelect.addEventListener('change', updateStudioPreview);
    if (ctaInput) ctaInput.addEventListener('input', updateStudioPreview);

    // Mode pills
    document.querySelectorAll('.est-mode-pill').forEach(function (pill) {
      pill.addEventListener('click', function () {
        document.querySelectorAll('.est-mode-pill').forEach(function (p) { p.classList.remove('active'); });
        pill.classList.add('active');
        var mode = pill.getAttribute('data-mode');
        studioState.mode = mode;
        var textFields = el['est-studio-text-fields'];
        var presetsRow = el['est-studio-presets-row'];

        if (mode === 'image_only') {
          if (posSelect) posSelect.value = 'hidden';
          if (textFields) textFields.hidden = true;
          if (presetsRow) presetsRow.hidden = true;
          if (fileInput) fileInput.focus();
        } else if (mode === 'text_focus') {
          if (posSelect && posSelect.value === 'hidden') posSelect.value = 'bottom';
          if (textFields) textFields.hidden = false;
          if (presetsRow) presetsRow.hidden = false;
          if (copyInput) copyInput.focus();
        } else {
          // full
          if (posSelect && posSelect.value === 'hidden') posSelect.value = 'bottom';
          if (textFields) textFields.hidden = false;
          if (presetsRow) presetsRow.hidden = false;
        }
        updateStudioPreview();
      });
    });

    // Preset thumbnails
    document.querySelectorAll('.est-preset-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.est-preset-btn').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        studioState.presetUrl = btn.getAttribute('data-preset');
        studioState.customDataUrl = null;
        studioState.fileName = null;
        if (fileInput) fileInput.value = '';
        if (el['est-dropzone-file-name']) el['est-dropzone-file-name'].textContent = 'O arrastra el archivo aquí';
        if (clearFileBtn) clearFileBtn.hidden = true;
        updateStudioPreview();
      });
    });

    // Custom File upload & Drag/Drop
    if (fileInput) {
      fileInput.addEventListener('change', function () {
        var file = fileInput.files && fileInput.files[0];
        if (!file) return;
        if (file.size > PROMO_IMAGE_MAX_BYTES || !/^image\/(png|jpeg)$/.test(file.type)) {
          setPromoMessage('La imagen debe ser PNG o JPEG de máximo 1 MB.', 'error');
          return;
        }
        readFileAsDataUrl(file).then(function (dataUrl) {
          studioState.customDataUrl = dataUrl;
          studioState.fileName = file.name;
          document.querySelectorAll('.est-preset-btn').forEach(function (b) { b.classList.remove('active'); });
          if (el['est-dropzone-file-name']) el['est-dropzone-file-name'].textContent = '✓ ' + file.name + ' (' + Math.round(file.size / 1024) + ' KB)';
          if (clearFileBtn) clearFileBtn.hidden = false;
          updateStudioPreview();
        });
      });
    }

    if (clearFileBtn) {
      clearFileBtn.addEventListener('click', function () {
        studioState.customDataUrl = null;
        studioState.fileName = null;
        if (fileInput) fileInput.value = '';
        if (el['est-dropzone-file-name']) el['est-dropzone-file-name'].textContent = 'O arrastra el archivo aquí';
        clearFileBtn.hidden = true;
        var firstPreset = document.querySelector('.est-preset-btn');
        if (firstPreset) firstPreset.click();
        else updateStudioPreview();
      });
    }

    updateStudioPreview();
    if (typeof window.ResizeObserver === 'function' && el['est-studio-card-preview']) {
      new window.ResizeObserver(updateStudioPreviewSize).observe(el['est-studio-card-preview']);
    }
  }

  function updatePromotionRoomField() {
    var useRoom = el['est-promo-target'].value === '/room';
    el['est-promo-room-field'].hidden = !useRoom;
    el['est-promo-room-code'].required = useRoom;
  }
  var PROMO_IMAGE_MAX_BYTES = 1024 * 1024;
  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result)); };
      reader.onerror = function () { reject(reader.error); };
      reader.readAsDataURL(file);
    });
  }
  function readImageAssetAsDataUrl(url) {
    return fetch(url, { cache: 'force-cache', credentials: 'same-origin' }).then(function (response) {
      if (!response.ok) throw new Error('No se pudo cargar el fondo seleccionado.');
      return response.blob();
    }).then(readFileAsDataUrl);
  }
  function submitPromotion(event) {
    event.preventDefault();
    if (!S.promoProfile || !S.promoProfile.username || !S.promoCsrfToken) {
      setPromoMessage('Inicia sesión con una cuenta vinculada y vuelve a verificar la sesión.', 'error');
      return;
    }
    if (!S.currentMatchId || !S.promoWindowOpen) {
      setPromoMessage('El envío solo está disponible durante los últimos 30 minutos antes del kickoff.', 'error');
      return;
    }
    var targetPath = el['est-promo-target'].value;
    if (targetPath === '/room') {
      var code = el['est-promo-room-code'].value.trim().toUpperCase();
      if (!/^[A-Z0-9]{5}$/.test(code)) {
        setPromoMessage('Escribe un código de sala de cinco caracteres.', 'error');
        el['est-promo-room-code'].focus();
        return;
      }
      targetPath = '/room/' + code;
    }
    var imageFile = el['est-promo-image-input'] && el['est-promo-image-input'].files && el['est-promo-image-input'].files[0];
    if (imageFile && (imageFile.size > PROMO_IMAGE_MAX_BYTES || !/^image\/(png|jpeg)$/.test(imageFile.type))) {
      setPromoMessage('La imagen debe ser PNG o JPEG de máximo 1 MB.', 'error');
      return;
    }
    var copyVal = (el['est-promo-copy-input'].value || '').trim();
    var hasImage = Boolean(imageFile || studioState.customDataUrl || studioState.presetUrl);
    if (!hasImage && copyVal.length < 3) {
      setPromoMessage('Escribe un texto de al menos 3 caracteres o adjunta una imagen.', 'error');
      return;
    }
    var button = el['est-promo-submit'];
    button.disabled = true;
    setPromoMessage('Enviando a revisión; no se cobran fichas al enviar…', '');
    var payload = { matchId: S.currentMatchId, text: copyVal, targetPath: targetPath };
    var textPos = el['est-promo-text-pos'] ? el['est-promo-text-pos'].value : '';
    var textSize = el['est-promo-text-size'] ? el['est-promo-text-size'].value : '';
    var textAlign = el['est-promo-text-align'] ? el['est-promo-text-align'].value : '';
    var themeColor = el['est-promo-theme-color'] ? el['est-promo-theme-color'].value : '';
    var ctaText = el['est-promo-cta-input'] ? el['est-promo-cta-input'].value.trim() : '';

    if (textPos && textPos !== 'bottom') payload.textPosition = textPos;
    if (textSize && textSize !== 'medium') payload.textSize = textSize;
    if (textAlign && textAlign !== 'left') payload.textAlign = textAlign;
    if (themeColor && themeColor !== '#e5bd72') payload.themeColor = themeColor;
    if (ctaText && ctaText !== 'Ver más') payload.ctaText = ctaText;

    var imageReady = studioState.customDataUrl
      ? Promise.resolve(studioState.customDataUrl)
      : (imageFile
        ? readFileAsDataUrl(imageFile)
        : (studioState.presetUrl ? readImageAssetAsDataUrl(studioState.presetUrl) : Promise.resolve(null)));

    imageReady.then(function (dataUrl) {
      if (dataUrl) payload.image = dataUrl;
      return fetch('/api/estadio/promotions', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': S.promoCsrfToken },
        body: JSON.stringify(payload)
      });
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        return { ok: response.ok, data: data };
      });
    }).then(function (result) {
      button.disabled = false;
      if (!result.ok) {
        setPromoMessage(result.data.error || 'No se pudo enviar la promoción.', 'error');
        if (result.data.code === 'account_session_required') refreshPromotionSession();
        return;
      }
      el['est-promo-copy-input'].value = '';
      if (el['est-promo-image-input']) el['est-promo-image-input'].value = '';
      studioState.customDataUrl = null;
      studioState.fileName = null;
      if (el['est-dropzone-clear-btn']) el['est-dropzone-clear-btn'].hidden = true;
      if (el['est-dropzone-file-name']) el['est-dropzone-file-name'].textContent = 'O arrastra el archivo aquí';
      updateStudioPreview();
      setPromoMessage('Enviada y pendiente de revisión. No se han cobrado fichas.', 'success');
      loadOwnPromotion(S.currentMatchId);
    }).catch(function (error) {
      button.disabled = false;
      var imageError = error && error.message === 'No se pudo cargar el fondo seleccionado.';
      setPromoMessage(imageError ? error.message : 'No se pudo contactar al servidor. Inténtalo de nuevo.', 'error');
    });
  }

  // ===== UI: enlaces, atajos, TOS =====
  function bindUI() {
    bindClubModal();
    // Una sola escucha para las 16 filas. En táctil se usa `pointerup` y se
    // ignora el `click` sintético que le sigue, para que el toque no abra dos
    // veces la ficha (la segunda apertura reiniciaría el foco y la petición).
    if (el['est-standings']) {
      var lastPointerRow = null;
      el['est-standings'].addEventListener('pointerup', function (event) {
        var row = event.target.closest('[data-club-id]');
        if (!row || (event.pointerType === 'mouse' && event.button !== 0)) return;
        lastPointerRow = row;
        openClubModal(row.getAttribute('data-club-id'), row);
      });
      el['est-standings'].addEventListener('click', function (event) {
        var row = event.target.closest('[data-club-id]');
        if (!row) return;
        if (row === lastPointerRow) { lastPointerRow = null; return; }
        openClubModal(row.getAttribute('data-club-id'), row);
      });
      el['est-standings'].addEventListener('keydown', function (event) {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        var row = event.target.closest('[data-club-id]');
        if (!row) return;
        event.preventDefault();
        openClubModal(row.getAttribute('data-club-id'), row);
      });
    }
    if ($('est-highlights-audio')) $('est-highlights-audio').addEventListener('click', function () {
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) { toast('La narración no está disponible en este navegador.', 'info'); return; }
      var voices=window.speechSynthesis.getVoices(), voice=voices.find(function (v) { return /^es[-_]mx$/i.test(v.lang || ''); });
      if (!voice) { toast('No hay una voz de español de México disponible en este dispositivo.', 'info'); return; }
      cancelCommentarySpeech();
      var text=$('est-highlights-score').textContent + '. Goles y asistencias. ' + $('est-highlights-goals').textContent + '. Momentos destacados. ' + $('est-highlights-moments').textContent + '. ' + $('est-highlights-star').textContent;
      var utterance=new window.SpeechSynthesisUtterance(text); utterance.lang='es-MX'; utterance.voice=voice; window.speechSynthesis.speak(utterance);
    });
    el['est-daily-news-open'].addEventListener('click', function () { checkDailyNews(false); });
    el['est-market-daily-replay'].addEventListener('click', function () { checkDailyNews(false); });
    el['est-daily-news-close'].addEventListener('click', leaveTransfersNews);
    el['est-daily-news'].addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); leaveTransfersNews(); return; }
      if (event.key !== 'Tab') return;
      var nodes = Array.prototype.filter.call(el['est-daily-news'].querySelectorAll('button:not([disabled]), summary'), function (node) { return !node.closest('[hidden]'); });
      if (!nodes.length) return;
      var first = nodes[0], last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && activeNews) pauseNews();
      // Con la pestaña de fondo no se pinta nada: bajar la cadencia de las dos
      // consultas periódicas ahorra ~6 de cada 7 peticiones del Estadio cuando
      // alguien lo deja abierto en otra solapa.
      restartBallonDorPolling();
      restartPromotionRotation();
    });
    if ($('est-hub')) {
      $('est-hub-open').addEventListener('click', function (event) { openHub(event.currentTarget); });
      $('est-hub-close').addEventListener('click', closeHub);
      $('est-hub').addEventListener('keydown', trapHubFocus);
      Array.prototype.forEach.call($('est-hub').querySelectorAll('[data-hub-view]'), function (button) {
        button.addEventListener('click', function () { var view = button.getAttribute('data-hub-view'); setHubView(view); if (view === 'aficion') refreshFan(); if (view === 'mercado') refreshTransfers(); if (view === 'casa') refreshCasa(); if (view === 'quiniela') refreshQuiniela(); });
      });
    }
    if ($('est-fan-club')) {
      $('est-fan-club').addEventListener('change', function () { $('est-fan-choose').disabled = S.fanBusy || !S.fan || !this.value; $('est-fan-confirm').hidden = true; if (this.value) setClubLabel($('est-fan-selected-club'), this.value, teamName(this.value)); else $('est-fan-selected-club').textContent = ''; loadClubProfile(this.value); });
      $('est-club-refresh').addEventListener('click', function () { loadClubProfile($('est-fan-club').value, true); });
      $('est-fan-choose').addEventListener('click', function () {
        if (!S.fan || !this || !$('est-fan-club').value) return;
        var next = $('est-fan-club').value;
        if (S.fan.clubId && S.fan.clubId !== next) {
          $('est-fan-confirm-copy').innerHTML = 'Vas a dejar ' + clubCrestMarkup(S.fan.clubId, 'est-inline-crest') + esc(teamName(S.fan.clubId)) + ' para apoyar a ' + clubCrestMarkup(next, 'est-inline-crest') + esc(teamName(next)) + '.';
          $('est-fan-confirm').hidden = false; $('est-fan-confirm-yes').focus();
        } else selectFanClub(false);
      });
      $('est-fan-confirm-yes').addEventListener('click', function () { selectFanClub(true); });
      $('est-fan-confirm-no').addEventListener('click', function () { $('est-fan-confirm').hidden = true; $('est-fan-choose').focus(); });
      $('est-fan-opt').addEventListener('change', optFan);
    }
    if (el['est-fantasy-form']) {
      el['est-fantasy-form'].addEventListener('submit', saveFantasy);
      el['est-fantasy-players'].addEventListener('change', function (event) {
        if (event.target && event.target.dataset.fantasySlot != null) {
          S.fantasyDraft[Number(event.target.dataset.fantasySlot)] = event.target.value; S.fantasyDirty = true;
          var player = S.fantasy && (S.fantasy.players || []).find(function (item) { return item.id === event.target.value; });
          var club = event.target.parentNode.querySelector('.est-fantasy-selected-club');
          if (club) { if (player) setClubLabel(club, player.clubId, player.clubName); else club.textContent = ''; }
        }
      });
      el['est-fantasy-opt'].addEventListener('change', optFantasy);
    }

    el['est-tos-accept'].addEventListener('click', function () {
      localStorage.setItem(TOS_KEY, S.tosVersion); el['est-tos'].hidden = true;
      renderBallonDorMarket();
      connect();
    });
    el['est-promo-refresh'].addEventListener('click', refreshPromotionSession);
    el['est-promo-form'].addEventListener('submit', submitPromotion);
    el['est-promo-target'].addEventListener('change', updatePromotionRoomField);
    updatePromotionRoomField();
    setupStudioControls();
    setupCommentarySpeech();
    if (!commentarySpeech.buttonBound) {
      commentarySpeech.buttonBound = true;
      el['est-commentary-voice'].addEventListener('click', function () {
        setCommentaryVoiceEnabled(!S.commentaryVoiceOn);
      });
      var picker = el['est-commentary-voice-picker'];
      if (picker) {
        picker.addEventListener('change', function () {
          setCommentaryNarratorVoice(picker.value);
        });
      }
    }
    el['est-showcase-prev'].addEventListener('click', function () {
      setShowcaseIndex(S.showcaseIndex - 1);
      restartShowcaseRotation();
    });
    el['est-showcase-next'].addEventListener('click', function () {
      setShowcaseIndex(S.showcaseIndex + 1);
      restartShowcaseRotation();
    });
    el['est-slip-clear'].addEventListener('click', closeSlip);
    el['est-place-bet'].addEventListener('click', placeBet);
    el['est-bdo-retry'].addEventListener('click', loadBallonDorMarket);
    el['est-bdo-selection'].addEventListener('change', function () {
      S.ballonDorSelection = el['est-bdo-selection'].value || '';
      S.ballonDorReview = null;
      S.ballonDorIdempotencyKey = null;
      setBallonDorMessage('', '');
      renderBallonDorMarket();
    });
    el['est-bdo-stake'].addEventListener('input', function () {
      if (!S.ballonDorReview) renderBallonDorMarket();
    });
    el['est-bdo-review'].addEventListener('click', reviewBallonDorBet);
    el['est-bdo-confirm'].addEventListener('click', confirmBallonDorBet);
    el['est-bdo-edit'].addEventListener('click', editBallonDorBet);
    el['est-bdo-opening-start'].addEventListener('click', function () {
      openBallonDorOpening({ mandatory: true });
    });
    el['est-bdo-ceremony-start'].addEventListener('click', openBallonDorCeremony);
    el['est-bdo-ceremony-play'].addEventListener('click', toggleBallonDorCeremonyPlayback);
    el['est-bdo-ceremony-music'].addEventListener('click', toggleBallonDorCeremonyMusic);
    el['est-bdo-ceremony-narration'].addEventListener('click', toggleBallonDorCeremonyNarration);
    el['est-bdo-ceremony-replay'].addEventListener('click', replayBallonDorCeremony);
    el['est-bdo-ceremony-close'].addEventListener('click', closeBallonDorCeremony);
    el['est-bdo-ceremony'].addEventListener('keydown', onBallonDorCeremonyKeydown);
    el['est-bdo-ceremony'].addEventListener('click', function (event) {
      if (event.target.classList.contains('est-bdo-ceremony-scrim')) closeBallonDorCeremony();
    });
    el['est-bdo-opening-play'].addEventListener('click', toggleBallonDorOpeningPlayback);
    el['est-bdo-opening-enable-audio'].addEventListener('click', activateBallonDorOpeningAudio);
    el['est-bdo-opening-mute'].addEventListener('click', muteBallonDorOpening);
    el['est-bdo-opening-skip'].addEventListener('click', closeBallonDorOpening);
    el['est-bdo-opening-close'].addEventListener('click', closeBallonDorOpening);
    el['est-bdo-opening-cta'].addEventListener('click', function () {
      var market = S.ballonDorMarket;
      var target = market && market.status === 'active'
        ? el['est-bdo-bet-area']
        : (market && market.status === 'settled' && !market.result
          ? el['est-bdo-finalization'] : el['est-bdo-table-wrap']);
      if (!target || target.hidden) target = el['est-bdo-table-wrap'];
      closeBallonDorOpening();
      if (target && typeof target.scrollIntoView === 'function') {
        try { target.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'center' }); }
        catch (_) { target.scrollIntoView(); }
      }
    });
    el['est-bdo-opening'].addEventListener('keydown', onBallonDorOpeningKeydown);
    el['est-bdo-opening'].addEventListener('click', function (event) {
      if (event.target.classList.contains('est-bdo-opening-scrim')) closeBallonDorOpening();
    });
    // La narración ya no marca el final de la presentación: al terminar entra el
    // tema instrumental y la inauguración sigue hasta su propio cierre.
    el['est-bdo-opening-audio'].addEventListener('ended', onBallonDorOpeningNarrationEnded);
    if (el['est-bdo-opening-bed']) {
      el['est-bdo-opening-bed'].addEventListener('error', function () {
        S.ballonDorOpeningMode = 'visual';
      });
    }
    el['est-bdo-opening-audio'].addEventListener('error', function () {
      reportBallonDorAudio('opening_narration', 'error', S.ballonDorOpeningMonth);
      startBallonDorOpeningFallback(S.ballonDorOpeningSession, 'Audio no disponible · las escenas y el guion siguen disponibles.');
    });
    ['music', 'narration'].forEach(function (kind) {
      var audio = el['est-bdo-ceremony-' + kind + '-audio'];
      var track = kind === 'music' ? 'ceremony_music' : 'ceremony_narration';
      if (!audio) return;
      audio.addEventListener('ended', function () {
        reportBallonDorAudio(track, 'completed', S.ballonDorCeremonyMonth);
      });
      audio.addEventListener('error', function () {
        ceremonyAudioFailed(S.ballonDorCeremonySession, track, 'error');
      });
    });
    // Historial y pagos: vista propia (diálogo a pantalla completa).
    var ledgerNav = $('est-ledger-open-nav'), ledgerPanel = $('est-ledger-open');
    if (ledgerNav) ledgerNav.addEventListener('click', function (e) { openLedger(e.currentTarget); });
    if (ledgerPanel) ledgerPanel.addEventListener('click', function (e) { openLedger(e.currentTarget); });
    if (el['est-ledger-close']) el['est-ledger-close'].addEventListener('click', closeLedger);
    if (el['est-ledger-back']) el['est-ledger-back'].addEventListener('click', closeLedger);
    if (el['est-ledger-ranking-back']) el['est-ledger-ranking-back'].addEventListener('click', closeLedger);
    if (el['est-ledger-tab-history']) el['est-ledger-tab-history'].addEventListener('click', function () { setLedgerView('history'); });
    if (el['est-ledger-tab-ranking']) el['est-ledger-tab-ranking'].addEventListener('click', function () { setLedgerView('ranking'); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-bet-ranking-source]'), function (button) {
      button.addEventListener('click', function () {
        S.betRankingSource = button.getAttribute('data-bet-ranking-source') || 'total';
        renderBetRanking();
      });
    });
    if (el['est-ledger-refresh']) el['est-ledger-refresh'].addEventListener('click', function () {
      loadBetHistory({ force: true }).then(function () { toast('Historial y pagos actualizados.', ''); });
    });
    if (el['est-ledger-only-match']) el['est-ledger-only-match'].addEventListener('click', function () {
      S.betsOnlyMatch = !S.betsOnlyMatch;
      renderLedger();
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-ledger-filter]'), function (chip) {
      chip.addEventListener('click', function () { setLedgerFilter(chip.getAttribute('data-ledger-filter')); });
    });
    if (el['est-ledger']) {
      // Clic en el fondo cierra; el contenido no propaga.
      el['est-ledger'].addEventListener('click', function (e) { if (e.target === el['est-ledger']) closeLedger(); });
      el['est-ledger'].addEventListener('keydown', trapLedgerFocus);
    }
    // Enlace directo /estadio#apuestas (y botón atrás del navegador).
    if (location.hash === LEDGER_HASH) openLedger(null);
    window.addEventListener('hashchange', function () {
      if (location.hash === LEDGER_HASH) openLedger(null);
      else if (ledgerOpen()) closeLedger();
    });
    el['est-stake'].addEventListener('keydown', function (e) { if (e.key === 'Enter') placeBet(); });
    el['est-sound'].addEventListener('click', function () {
      S.soundOn = !S.soundOn; el['est-sound'].setAttribute('aria-pressed', String(!S.soundOn));
      localStorage.setItem('montecristo-notifications', S.soundOn ? 'on' : 'off');
      toast(S.soundOn ? 'Campana activada.' : 'Campana silenciada.', '');
    });
    el['est-music'].addEventListener('click', function () {
      S.musicOn = !S.musicOn;
      localStorage.setItem('montecristo-music', S.musicOn ? 'on' : 'off');
      syncMusic();
      toast(S.musicOn ? 'Música de ambiente activada.' : 'Música de ambiente apagada.', '');
    });
    el['est-music'].setAttribute('aria-pressed', String(S.musicOn));
    el['est-music'].setAttribute('aria-label', S.musicOn ? 'Apagar música de ambiente' : 'Activar música de ambiente');
    el['est-ads-open'].addEventListener('click', function () {
      el['est-ads'].scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    // Si la música ya estaba activada al cargar, arranca con el primer gesto del usuario.
    document.addEventListener('pointerdown', function firstGesture() {
      document.removeEventListener('pointerdown', firstGesture);
      if (S.musicOn) syncMusic();
    });
    el['est-sound'].setAttribute('aria-pressed', String(!S.soundOn));
    el['est-help-close'].addEventListener('click', function () { el['est-help'].hidden = true; });
    document.addEventListener('keydown', onKey);
    setInterval(tickCountdown, 1000); tickCountdown();
    setInterval(refreshFantasy, 30000);
    setInterval(function () {
      var serverDay = dayStamp(currentServerTime());
      if (S.dailyNewsPending || serverDay !== S.dailyNewsDay || (S.profile && !S.dailyNewsShown[S.profile.id + ':' + serverDay])) checkDailyNews(true);
    }, 15000);
  }
  // Música de ambiente de estadio: un solo bucle, solo con el sonido activado por el usuario.
  var music = null;
  function setCommentaryMusicDuck(active) {
    if (music) music.volume = active && S.musicOn ? 0.14 : 0.32;
  }
  function syncMusic() {
    if (!music) {
      music = new Audio('/assets/match-ambience.mp3');
      music.loop = true; music.preload = 'auto'; music.volume = commentarySpeech.active && S.musicOn ? 0.14 : 0.32;
    }
    if (S.musicOn) {
      var p = music.play();
      if (p && typeof p.catch === 'function') p.catch(function () { /* sin gesto aún: se reintenta en el siguiente */ });
    } else {
      music.pause();
    }
    if (el['est-music']) {
      el['est-music'].setAttribute('aria-pressed', String(S.musicOn));
      el['est-music'].setAttribute('aria-label', S.musicOn ? 'Apagar música de ambiente' : 'Activar música de ambiente');
    }
  }
  function onKey(e) {
    if (dailyNewsOpen()) return; // el diálogo gestiona su propio teclado
    if (hubOpen()) {
      if (e.key.toLowerCase() === 'escape') { e.preventDefault(); closeHub(); }
      return;
    }
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    var k = e.key.toLowerCase();
    // Con el historial abierto, el teclado pertenece al diálogo (solo Esc actúa).
    if (ledgerOpen()) {
      if (k === 'escape') { e.preventDefault(); closeLedger(); }
      return;
    }
    if (k === 'm') { toggleMute(); }
    else if (k === 'o') { e.preventDefault(); el['est-markets'].focus && el['est-markets'].focus(); var first = el['est-markets'].querySelector('.est-sel'); if (first) first.focus(); }
    else if (k === 'b') { e.preventDefault(); if (!el['est-bet-slip'].hidden) el['est-stake'].focus(); else toast('Elige una cuota para abrir la boleta.', ''); }
    else if (k === '?' || (e.shiftKey && k === '/')) { e.preventDefault(); el['est-help'].hidden = false; }
    else if (k === 'escape') { el['est-help'].hidden = true; if (!el['est-tos'].hidden && tosAccepted()) el['est-tos'].hidden = true; }
  }
  function toggleMute() {
    if (commentarySpeechSupported()) {
      setCommentaryVoiceEnabled(!S.commentaryVoiceOn);
      return;
    }
    S.muted = !S.muted;
    updateCommentaryMuteStyles();
    toast(S.muted ? 'Relato silenciado.' : 'Relato activado.', '');
  }
  function highlightActive() {
    // Solo cambiar la selección visual: una copia anterior del lobby no debe
    // sobrescribir la instantánea recién confirmada ni reiniciar el reloj.
    Array.prototype.forEach.call(el['est-match-list'].querySelectorAll('.est-match-item'), function (item) {
      item.classList.toggle('active', item.dataset.matchId === S.currentMatchId);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once:true });
  else boot();
})();

(function () {
  'use strict';

  var PLUGIN_ID = 'ru_only_main';
  var PLUGIN_VER = 'v0.99.57';
  var PLUGIN_VER_NUM = 9953;
  if (typeof window !== 'undefined') {
    if (window.__ru_only_main_loaded_ver && window.__ru_only_main_loaded_ver >= PLUGIN_VER_NUM) {
      return;
    }
    window.__ru_only_main_loaded_ver = PLUGIN_VER_NUM;
  }

  function escapeHtmlSimple(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  var lampaWelcomeSnapshot = null;
  function captureLampaWelcomeGeometry() {
    try {
      if (typeof document === 'undefined' || !document.querySelector) return lampaWelcomeSnapshot;
      var wEl = document.querySelector('.welcome');
      if (!wEl) return lampaWelcomeSnapshot;
      var cs = (typeof window.getComputedStyle === 'function') ? window.getComputedStyle(wEl) : null;
      var bgColor = (cs && cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') ? cs.backgroundColor : '#1d1f20';
      var bgImage = (cs && cs.backgroundImage && cs.backgroundImage !== 'none') ? cs.backgroundImage : '';
      var logoEl = wEl.querySelector('svg') || wEl.querySelector('.welcome__logo, .welcome__icon, img');
      var rect = logoEl && typeof logoEl.getBoundingClientRect === 'function' ? logoEl.getBoundingClientRect() : null;
      var headSvg = document.querySelector('.head__logo-icon svg, .head__logo svg');
      if (rect && rect.width > 20 && rect.height > 20) {
        var svgNode = logoEl.tagName && String(logoEl.tagName).toLowerCase() === 'svg' ? logoEl : (logoEl.querySelector ? logoEl.querySelector('svg') : null);
        if (!svgNode && headSvg) svgNode = headSvg;
        lampaWelcomeSnapshot = {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
          cx: rect.left + rect.width / 2,
          cy: rect.top + rect.height / 2,
          svgHtml: svgNode ? svgNode.outerHTML : '',
          bgColor: bgColor,
          bgImage: bgImage
        };
      } else {
        // Lampa .welcome часто рисует логотип через CSS background-size / ::before (без вложенного svg)
        var vw = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 0;
        var vh = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 0;
        var measuredW = 0;
        if (cs && cs.backgroundSize) {
          var bsMatch = String(cs.backgroundSize).match(/([0-9]+(?:\.[0-9]+)?)px/);
          if (bsMatch) {
            var pxVal = parseFloat(bsMatch[1]);
            if (pxVal >= 40 && pxVal <= Math.min(vw || 9999, vh || 9999) * 0.75) measuredW = pxVal;
          }
        }
        if (vw > 0 && vh > 0) {
          var estW = measuredW || (vh > vw ? vw * 0.40 : vh * 0.223);
          lampaWelcomeSnapshot = {
            left: (vw - estW) / 2,
            top: (vh - estW) / 2,
            width: estW,
            height: estW,
            cx: vw / 2,
            cy: vh / 2,
            svgHtml: headSvg ? headSvg.outerHTML : '',
            bgColor: bgColor,
            bgImage: bgImage
          };
        }
      }
    } catch (eCapW) {}
    return lampaWelcomeSnapshot;
  }
  captureLampaWelcomeGeometry();
  var CACHE_TTL_MS = 15 * 60 * 1000; // 15 минут
  var MAX_CACHE_ENTRIES = 40; // LRU-лимит кэша рядов для экономии RAM
  var EMPTY_CACHE_TTL_MS = 3 * 60 * 1000; // 3 минуты для пустых ответов
  var MODAL_RESUME_COOLDOWN_MS = 30 * 60 * 1000; // 30 минут в фоне
  var REQUEST_TIMEOUT_MS = 15000; // 15 сек защита от зависания запроса
  var MAX_CONCURRENT = 3; // Оптимально для планшетов и Android TV без микрофризов
  var RENDER_PACE_MS = 45; // Пауза между вставкой фоновых рядов в DOM
  var IMMEDIATE_ROWS = 3; // Первые 3 ряда рисуем сразу (видимый экран)

  var initialized = false;
  var listsRepaired = false;
  var currentMode = 'ru'; // 'combo', 'combo_*', 'all_movies*', 'all_tv*', 'ru', 'world', 'tr', 'kr', 'anime', 'shows', 'standard'
  var pendingMode = null;
  var lastRenderedMode = null;
  var isModalOpen = false;
  var lastModalAt = 0;
  var sessionModalShown = false;
  var lastHiddenAt = 0;
  var lastAutoReloadAt = 0;
  var settingsDirty = false;
  var startModeDirty = false;
  var watchingRowDirty = false;
  var pendingInPlaceCards = [];
  var pendingTopWatchingRefresh = false;
  var topRefreshWatcherTimer = null;
  var listDataRev = 1;
  var timelineDataRev = 1;
  var isReorderingMenu = false;
  var menuObserver = null;
  var menuObserverTarget = null;
  var menuDebounceTimer = null;
  var menuSortSynced = false;
  var menuReorderCount = 0;
  var menuReorderWindowStart = 0;
  var menuLoopStopped = false;
  var modalFocusRestores = 0;
  var mainFirstReadyAt = 0;
  var startupModeTimer = null;

  var lastOpenedCard = null;
  var lastTouchedCardEl = null;
  var lastTouchedAt = 0;
  var isUserTouching = false;
  var lastScrollAt = 0;

  var screenGen = 0;
  var responseCache = {};
  var responseCacheOrder = [];
  var badgeTimer = null;
  var endpointMetaMap = {};
  var gridPageCursor = {};
  var requestQueue = [];
  var activeRequestsByGen = {};
  var renderQueue = [];
  var renderPumpScheduled = false;

  // Кэш в памяти
  var boolCache = {};
  // Хранилища списков инициализируются через createCardListStore
  var cachedDay = '';
  var cachedRuBlocks = null;
  var cachedWorldBlocks = null;
  var cachedTrBlocks = null;
  var cachedKrBlocks = null;
  var cachedInBlocks = null;
  var cachedAnimeBlocks = null;
  var cachedShowsBlocks = null;
  var cachedRowsIndex = null;
  var cachedAllBlocksFlat = null;

  var GENRE = {
    ACTION: 28,
    ADVENTURE: 12,
    ANIMATION: 16,
    COMEDY: 35,
    CRIME: 80,
    DRAMA: 18,
    FAMILY: 10751,
    FANTASY: 14,
    HISTORY: 36,
    HORROR: 27,
    MYSTERY: 9648,
    MELODRAMA: 10749,
    MUSIC: 10402,
    SCIFI: 878,
    THRILLER: 53,
    WAR: 10752,
    TV_ACTION_ADV: 10759,
    TV_SCIFI_FANTASY: 10765,
    SOAP: 10766,
    TV_WAR_POLITICS: 10768
  };

  // Классификатор для разделения TMDB TV-жанра 10765 на «Научную фантастику» и «Фэнтези»
  var SCIFI_KEYWORDS_RE = /(космос|космич|планет|галактик|звездол[её]т|орбит|астронавт|космонавт|инопланет|пришельц|марс\b|робот|киборг|андроид|искусственн\S*\s+интеллект|нейросет|кибер|хакер|виртуальн|матриц|клон|мутант|мутаци|вирус|пандеми|эпидеми|постапокалип|апокалипс|выживш|будущ|путешеств\S*\s+во\s+времен|петл\S*\s+времен|машин\S*\s+времен|параллельн\S*\s+мир|параллельн\S*\s+вселен|мультивселен|лаборатори|эксперимент|уч[её]н|научн|технолог|днк|генети|телепорт|антиутопи|дистопи|аномали|бункер|ядерн|радиац|зомби|экзоскелет|голограмм|симуляци|квант|sci-?fi|space|planet|galaxy|starship|spaceship|alien|extraterrestrial|robot|cyborg|android|artificial intelligence|cyberpunk|virtual reality|clone|mutant|virus|apocalyp|dystopi|time travel|time loop|parallel universe|multiverse|laboratory|experiment|scientist|technology|genetic|teleport|bunker|nuclear|zombie|simulation|quantum)/gi;
  // Стоп-фильтр для раздела «Аниме (для девушек)»: отсекаем жестокость, кровь и эротику/этти
  var ANIME_GIRLS_BLOCK_RE = /(хентай|этти|ecchi|hentai|эроти|порно|сексуальн|обнаж|пошл|разврат|18\+|nsfw|bdsm|фетиш|суккуб|нижн\S*\s+бель|кровав|кровопролит|расчлен|пытк|резн[яюи]|бойн[яюи]|маньяк|каннибал|смертельн\S*\s+игр|зомби|апокалипсис|изнасил|gore|brutal|massacre|slaughter|torture|serial killer|cannibal|bloodbath|nudity|erotic)/i;

  // Классификаторы для раздела «ТВ-шоу» (российские ТВ- и онлайн-шоу)
  var SHOWS_HUMOR_RE = /(квн|камеди|comedy|стендап|stand[\s-]?up|пельмен|импровиз|юмор|комик|смех|шутк|розыгрыш|прожарк|чбд|что было дальше|зв[её]зды|лига смеха|однажды в россии|вечерний ургант|шоу воли|кстати|кривое зеркало|аншлаг|убойная лига|открытый микрофон|большое шоу|женский стендап|наша russia|да[её]шь молод[её]жь|6 кадров|городок|прожекторперисхилтон)/i;
  var SHOWS_ENTERTAINMENT_RE = /(танц|л[её]д|ледник|голос\b|маск[аи]|песн|музык|вокал|суперстар|ну-?ка|точь-в-точь|один в один|фабрик\S*\s+зв|концерт|шоу талантов|аватар|дуэт|битв\S*\s+поколен|конфетк|угадай мелоди|три аккорда|перепой|музыкальная интуиция|синяя птица|ты супер|по[её]м на кухне)/i;
  var SHOWS_QUIZ_RE = /(что\??\s*где\??\s*когда|сто к одному|своя игра|поле чудес|кто хочет стать миллионером|слабое звено|умниц|эрудит|интеллект|викторин|знаток|игр[аы]\s+разума|брейн-?ринг|где логик|двое на миллион|устами младенца|пять к одному|самый умный|игра в кино|назад в будущее|вопрос\S*\s+и\s+ответ|квиз|угадай|телеигр)/i;

  var FANTASY_KEYWORDS_RE = /(маги[яюией]|магическ|волшеб|чароде|ведьм|колдун|колдовств|дракон|эльф|гном|орк|тролл|гоблин|вампир|оборотен|демон|дьявол|ангел|богин|миф|проклят|прокляти|закляти|заклинани|сказк|сказочн|королевств|принц|принцесс|рыцар|трон|фэнтези|сверхъестествен|призрак|привиден|нечист|фе[яюий]|монстр|чудовищ|бессмерт|реинкарнац|перерожден|шаман|некромант|алхими|средневеков|царств|богатыр|домово|леший|русалк|джинн|экзорци|fantasy|magic|wizard|witch|sorcer|dragon|elf|elves|dwarf|vampire|werewolf|demon|devil|angel|goddess|myth|curse|spell|fairy|kingdom|prince|princess|knight|sword|throne|supernatural|ghost|monster|immortal|reincarnat|shaman|necromanc|alchem|medieval|exorcis|genie|mermaid)/gi;

  var LEGACY_ROW_ID_MAP = {
    'tr_main_romcom': 'tr_tv_romcom_best',
    'tr_main_drama': 'tr_tv_drama_best',
    'tr_main_history': 'tr_tv_history_best',
    'tr_main_melo_m': 'tr_m_melo_best'
  };

  var OLD_6_DEFAULT_COMBO_ROWS = [
    'ru_new_movies',
    'ru_new_series',
    'ru_new_cartoons_m',
    'w_new_movies',
    'w_new_series',
    'w_new_cartoons_m'
  ];

  var DEFAULT_COMBO_ROWS = [
    'ru_new_movies',
    'ru_new_series',
    'ru_new_cartoons_m',
    'ru_new_cartoons_tv',
    'ru_best_cartoons_tv',
    'w_new_movies',
    'w_new_series',
    'w_new_cartoons_m',
    'w_new_cartoons_tv',
    'w_best_cartoons_tv'
  ];

  function formatRowsCount(n) {
    var mod100 = n % 100;
    var mod10 = n % 10;
    if (mod100 >= 11 && mod100 <= 14) return n + ' рядов';
    if (mod10 === 1) return n + ' ряд';
    if (mod10 >= 2 && mod10 <= 4) return n + ' ряда';
    return n + ' рядов';
  }

  var COMBO_PRESETS = [
    {
      id: 'romance',
      mode: 'combo_romance',
      title: '1. Романтика',
      subtitlePrefix: 'Наше → Мир → Турция → Корея → Аниме',
      subtitlePrefixWorldFirst: 'Мир → Наше → Турция → Корея → Аниме',
      rows: [
        'ru_tv_romcom',
        'ru_tv_romcom_best',
        'ru_tv_drama',
        'ru_tv_drama_best',
        'ru_m_melo',
        'ru_m_melo_best',
        'w_tv_romcom',
        'w_tv_romcom_best',
        'w_tv_drama',
        'w_tv_drama_best',
        'w_m_melo',
        'w_m_melo_best',
        'tr_tv_romcom',
        'tr_tv_romcom_best',
        'tr_tv_drama',
        'tr_tv_drama_best',
        'tr_m_melo',
        'tr_m_melo_best',
        'kr_tv_romcom',
        'kr_tv_romcom_best',
        'kr_tv_drama',
        'kr_tv_drama_best',
        'kr_m_melo',
        'kr_m_melo_best',
        'anime_tv_romcom',
        'anime_tv_romcom_best',
        'anime_tv_drama',
        'anime_tv_drama_best',
        'anime_m_melo',
        'anime_m_melo_best'
      ]
    },
    {
      id: 'scifi_action',
      mode: 'combo_scifi_action',
      title: '2. Фантастика, триллеры и приключения',
      subtitlePrefix: 'Наше → Мир',
      subtitlePrefixWorldFirst: 'Мир → Наше',
      rows: [
        'ru_m_scifi',
        'ru_m_scifi_best',
        'ru_m_fantasy',
        'ru_m_fantasy_best',
        'ru_m_action',
        'ru_m_action_best',
        'ru_m_thriller',
        'ru_m_thriller_best',
        'ru_tv_scifi',
        'ru_tv_scifi_best',
        'ru_tv_fantasy',
        'ru_tv_fantasy_best',
        'ru_tv_action',
        'ru_tv_action_best',
        'w_m_scifi',
        'w_m_scifi_best',
        'w_m_fantasy',
        'w_m_fantasy_best',
        'w_m_action',
        'w_m_action_best',
        'w_m_thriller',
        'w_m_thriller_best',
        'w_tv_scifi',
        'w_tv_scifi_best',
        'w_tv_fantasy',
        'w_tv_fantasy_best',
        'w_tv_action',
        'w_tv_action_best'
      ]
    },
    {
      id: 'thriller_drama',
      mode: 'combo_thriller_drama',
      title: '3. Триллеры, детективы и драмы',
      subtitlePrefix: 'Наше → Мир',
      subtitlePrefixWorldFirst: 'Мир → Наше',
      rows: [
        'ru_m_thriller',
        'ru_m_thriller_best',
        'ru_m_detective',
        'ru_m_detective_best',
        'ru_m_drama',
        'ru_m_drama_best',
        'ru_tv_detective',
        'ru_tv_detective_best',
        'ru_tv_crime',
        'ru_tv_crime_best',
        'ru_tv_drama',
        'ru_tv_drama_best',
        'w_m_thriller',
        'w_m_thriller_best',
        'w_m_detective',
        'w_m_detective_best',
        'w_m_drama',
        'w_m_drama_best',
        'w_tv_detective',
        'w_tv_detective_best',
        'w_tv_crime',
        'w_tv_crime_best',
        'w_tv_drama',
        'w_tv_drama_best'
      ]
    },
    {
      id: 'comedy',
      mode: 'combo_comedy',
      title: '4. Комедии и лёгкое кино',
      subtitlePrefix: 'Наше → Мир',
      subtitlePrefixWorldFirst: 'Мир → Наше',
      rows: [
        'ru_m_comedy',
        'ru_m_comedy_best',
        'ru_tv_comedy',
        'ru_tv_comedy_best',
        'w_m_comedy',
        'w_m_comedy_best',
        'w_tv_comedy',
        'w_tv_comedy_best'
      ]
    },
    {
      id: 'family',
      mode: 'combo_family',
      title: '5. Семейное и детское',
      subtitlePrefix: 'Мультфильмы → Фильмы (Наше → СССР → Мир)',
      subtitlePrefixWorldFirst: 'Мультфильмы → Фильмы (Мир → Наше → СССР)',
      rows: [
        'ru_new_cartoons_m',
        'ru_best_cartoons_m',
        'ru_new_cartoons_tv',
        'ru_best_cartoons_tv',
        'soviet_cartoons_movie',
        'soviet_cartoons_tv',
        'w_new_cartoons_m',
        'w_best_cartoons_m',
        'w_new_cartoons_tv',
        'w_best_cartoons_tv',
        'ru_m_family',
        'ru_m_family_best',
        'soviet_kids',
        'w_m_family',
        'w_m_family_best'
      ]
    },
    {
      id: 'golden',
      mode: 'combo_golden',
      title: '6. Золотой фонд',
      subtitlePrefix: 'СССР → Мировая классика',
      subtitlePrefixWorldFirst: 'Мировая классика → СССР',
      rows: [
        'soviet_movies',
        'soviet_series',
        'soviet_cartoons_movie',
        'soviet_cartoons_tv',
        'soviet_kids',
        'w_classic_movies',
        'w_classic_series',
        'w_classic_cartoons',
        'w_classic_cartoons_tv'
      ]
    }
  ];

  function getPresetSubtitle(preset) {
    var prefix = (getBool('world_first', false) && preset.subtitlePrefixWorldFirst)
      ? preset.subtitlePrefixWorldFirst
      : preset.subtitlePrefix;
    return prefix + ' (' + formatRowsCount(preset.rows.length) + ')';
  }

  var DIAG_LOG_MAX = 50;
  var DIAG_LOG_STORAGE_KEY = PLUGIN_ID + '_diag_log';
  var torsherDiagLog = [];
  var uiTaskTimers = {};
  var _ruGlobalErrorCaptureInstalled = false;

  function loadDiagLogFromStorage() {
    try {
      if (!window.Lampa || !Lampa.Storage) return;
      var raw = Lampa.Storage.get(DIAG_LOG_STORAGE_KEY, '');
      var parsed = typeof raw === 'string' ? (raw ? JSON.parse(raw) : null) : raw;
      if (Array.isArray(parsed) && parsed.length) {
        torsherDiagLog = parsed.slice(-DIAG_LOG_MAX);
      }
    } catch (e) {}
  }

  function saveDiagLogToStorage() {
    try {
      if (!window.Lampa || !Lampa.Storage) return;
      Lampa.Storage.set(DIAG_LOG_STORAGE_KEY, JSON.stringify(torsherDiagLog.slice(-DIAG_LOG_MAX)));
    } catch (e) {}
  }

  function pushDiagEntry(level, ctx, detail) {
    try {
      var d = new Date();
      var hh = String(d.getHours()); if (hh.length < 2) hh = '0' + hh;
      var mm = String(d.getMinutes()); if (mm.length < 2) mm = '0' + mm;
      var ss = String(d.getSeconds()); if (ss.length < 2) ss = '0' + ss;
      var msg = '';
      if (detail && typeof detail === 'object' && detail.message) {
        msg = String(detail.message);
      } else if (detail !== undefined && detail !== null) {
        msg = String(detail);
      }
      torsherDiagLog.push({
        ts: hh + ':' + mm + ':' + ss,
        level: level || 'WARN',
        ctx: String(ctx || 'general'),
        msg: msg.slice(0, 280)
      });
      if (torsherDiagLog.length > DIAG_LOG_MAX) {
        torsherDiagLog.splice(0, torsherDiagLog.length - DIAG_LOG_MAX);
      }
      saveDiagLogToStorage();
    } catch (eLog) {}
  }

  function installGlobalErrorCapture() {
    if (_ruGlobalErrorCaptureInstalled) return;
    _ruGlobalErrorCaptureInstalled = true;
    try {
      if (typeof window.addEventListener === 'function') {
        window.addEventListener('error', function (ev) {
          try {
            var m = (ev && (ev.message || (ev.error && ev.error.message))) || 'Script error';
            var src = (ev && ev.filename) ? String(ev.filename).split('/').pop().split('?')[0] : '';
            var loc = src ? (' @ ' + src + (ev.lineno ? (':' + ev.lineno) : '')) : '';
            pushDiagEntry('ERROR', 'window.error', String(m) + loc);
          } catch (e1) {}
        });
        window.addEventListener('unhandledrejection', function (ev) {
          try {
            var r = ev && ev.reason;
            var rm = (r && typeof r === 'object' && r.message) ? String(r.message) : String(r || 'Unhandled promise rejection');
            pushDiagEntry('ERROR', 'promise', rm);
          } catch (e2) {}
        });
      }
      // Перехват window.onerror (на случай если Lampa гасит всплытие через return true)
      var prevOnError = window.onerror;
      if (!prevOnError || !prevOnError._ruWrappedOnError) {
        var wrappedOnError = function (msg, url, line, col, errObj) {
          try {
            var m2 = (errObj && errObj.message) ? String(errObj.message) : String(msg || 'Script error');
            var src2 = url ? String(url).split('/').pop().split('?')[0] : '';
            var loc2 = src2 ? (' @ ' + src2 + (line ? (':' + line) : '')) : '';
            pushDiagEntry('ERROR', 'onerror', m2 + loc2);
          } catch (e3) {}
          if (typeof prevOnError === 'function') {
            return prevOnError.apply(this, arguments);
          }
          return false;
        };
        wrappedOnError._ruWrappedOnError = true;
        window.onerror = wrappedOnError;
      }
      // Перехват Lampa.Noty.show — зелёный тост ошибок Lampa («Error: ...», «TypeError: ...») часто вызывается из try/catch ядра
      if (window.Lampa && Lampa.Noty && typeof Lampa.Noty.show === 'function' && !Lampa.Noty.show._ruDiagWrapped) {
        var origNotyShow = Lampa.Noty.show;
        var wrappedNotyShow = function (text) {
          try {
            var s = String(text == null ? '' : text).trim();
            if (s && (/^(Error:|TypeError|ReferenceError|SyntaxError|RangeError|Message:\s*Script error)/i.test(s) || /TypeError:|Cannot read propert/i.test(s))) {
              pushDiagEntry('ERROR', 'lampa.noty', s.replace(/\s+/g, ' ').slice(0, 280));
            }
          } catch (e4) {}
          return origNotyShow.apply(this, arguments);
        };
        wrappedNotyShow._ruDiagWrapped = true;
        Lampa.Noty.show = wrappedNotyShow;
      }
    } catch (eCap) {}
  }

  function scheduleUiTask(key, fn, delayMs) {
    if (!key || typeof fn !== 'function') return;
    if (uiTaskTimers[key]) {
      clearTimeout(uiTaskTimers[key]);
      delete uiTaskTimers[key];
    }
    uiTaskTimers[key] = setTimeout(function () {
      delete uiTaskTimers[key];
      try {
        fn();
      } catch (eTask) {
        logWarn('uiTask:' + key, eTask);
      }
    }, Math.max(0, Number(delayMs) || 0));
  }

  function cancelUiTask(key) {
    if (key && uiTaskTimers[key]) {
      clearTimeout(uiTaskTimers[key]);
      delete uiTaskTimers[key];
    }
  }

  function clearCache() {
    try {
      responseCache = {};
      responseCacheOrder = [];
      if (typeof clearBoolCache === 'function') clearBoolCache();
      if (typeof invalidateFileViewCache === 'function') invalidateFileViewCache();
    } catch (e) {
      logWarn('clearCache', e);
    }
  }

  function noty(msg) {
    try {
      if (window.Lampa && Lampa.Noty && typeof Lampa.Noty.show === 'function') Lampa.Noty.show(msg);
    } catch (e) {}
  }

  function getActiveAct() {
    try {
      return (window.Lampa && Lampa.Activity && typeof Lampa.Activity.active === 'function') ? Lampa.Activity.active() : null;
    } catch (e) {
      return null;
    }
  }

  function svg24(inner) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
  }

  function getDiagLogText() {
    if (!torsherDiagLog.length) return 'Торшер ' + PLUGIN_VER + ': ошибок за сессию не зафиксировано.';
    var lines = ['Торшер ' + PLUGIN_VER + ' (' + torsherDiagLog.length + ' записей):'];
    for (var i = torsherDiagLog.length - 1; i >= 0; i--) {
      var r = torsherDiagLog[i];
      lines.push('[' + r.ts + '] ' + r.level + ' ' + r.ctx + (r.msg ? (': ' + r.msg) : ''));
    }
    return lines.join('\n');
  }

  function openDiagnosticsMenu() {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var items = [
        {
          title: '📋 Скопировать лог (' + torsherDiagLog.length + ')',
          subtitle: 'Скопировать последние ошибки и события в буфер обмена',
          action: 'copy'
        },
        {
          title: '🧹 Очистить лог',
          subtitle: 'Сбросить текущий буфер диагностики',
          action: 'clear'
        }
      ];
      if (!torsherDiagLog.length) {
        items.push({
          title: '✅ Ошибок не зафиксировано',
          subtitle: 'Версия ' + PLUGIN_VER + ' работает штатно',
          action: 'noop'
        });
      } else {
        var shown = Math.min(20, torsherDiagLog.length);
        for (var i = torsherDiagLog.length - 1; i >= torsherDiagLog.length - shown; i--) {
          var row = torsherDiagLog[i];
          items.push({
            title: '[' + row.ts + '] ' + row.ctx,
            subtitle: row.msg || row.level,
            action: 'noop'
          });
        }
      }
      Lampa.Select.show({
        title: 'Диагностика Торшера ' + PLUGIN_VER,
        _ru_custom_select: true,
        items: items,
        onSelect: function (a) {
          if (!a) return;
          if (a.action === 'copy') {
            if (typeof copyTextToClipboardSafe === 'function') copyTextToClipboardSafe(getDiagLogText());
            noty('Лог диагностики скопирован');
          } else if (a.action === 'clear') {
            torsherDiagLog = [];
            saveDiagLogToStorage();
            noty('Лог диагностики очищен');
            openDiagnosticsMenu();
            return;
          }
          backToController('settings_component');
        },
        onBack: function () {
          backToController('settings_component');
        }
      });
    } catch (e) {
      logWarn('openDiagnosticsMenu', e);
    }
  }

  function logWarn(ctx, err) {
    try {
      pushDiagEntry('WARN', ctx, err);
      if (window.console && typeof console.warn === 'function') {
        console.warn('[torsher ' + PLUGIN_VER + '] ' + ctx + ':', err);
      }
    } catch (e) {}
  }

  function arraysEqual(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function mapLegacyRowId(id) {
    return LEGACY_ROW_ID_MAP[id] || id;
  }

  function getTorsherIconMap() {
    var innerEye =
      '<path class="ru-ico-blue" d="M7.2 8.2s2.1-2.8 4.8-2.8 4.8 2.8 4.8 2.8-2.1 2.8-4.8 2.8-4.8-2.8-4.8-2.8z" fill="none" stroke="#38bdf8" stroke-width="1.7"/>' +
      '<circle class="ru-ico-blue-fill" cx="12" cy="8.2" r="1.35" fill="#38bdf8" stroke="none"/>';
    var innerFriends =
      '<circle class="ru-ico-purple-fill" cx="10.1" cy="6.6" r="1.35" fill="#a855f7" stroke="none"/>' +
      '<path class="ru-ico-purple" d="M7.5 11.2c.3-1.5 1.3-2.3 2.6-2.3s2.3.8 2.6 2.3" fill="none" stroke="#a855f7" stroke-width="1.5" stroke-linecap="round"/>' +
      '<circle class="ru-ico-purple-fill" cx="14.5" cy="7.1" r="1.1" fill="#a855f7" stroke="none"/>' +
      '<path class="ru-ico-purple" d="M13.5 9.1c1.1.1 2 .8 2.3 2.1" fill="none" stroke="#a855f7" stroke-width="1.4" stroke-linecap="round"/>';
    var innerFavStar =
      '<polygon class="ru-ico-gold" points="12,4.5 13.1,7.1 15.9,7.3 13.7,9.1 14.4,11.8 12,10.3 9.6,11.8 10.3,9.1 8.1,7.3 10.9,7.1" fill="#f5c518" stroke="#f5c518" stroke-width="0.6"/>';
    var innerCheck =
      '<polyline class="ru-ico-green" points="8.3,8.3 10.9,10.9 15.8,5.7" fill="none" stroke="#46d369" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>';
    var innerRedCross =
      '<line class="ru-ico-red" x1="8.7" y1="5.7" x2="15.3" y2="11.1" fill="none" stroke="#ef4444" stroke-width="2.1" stroke-linecap="round"/>' +
      '<line class="ru-ico-red" x1="15.3" y1="5.7" x2="8.7" y2="11.1" fill="none" stroke="#ef4444" stroke-width="2.1" stroke-linecap="round"/>';
    var innerPlay =
      '<polygon points="10.1,5.2 15.7,8.2 10.1,11.2" fill="currentColor" stroke="none"/>';
    var innerFilm =
      '<rect x="8.1" y="5.5" width="7.8" height="5.4" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
      '<line x1="10.1" y1="5.5" x2="10.1" y2="10.9" stroke="currentColor" stroke-width="1.1"/>' +
      '<line x1="13.9" y1="5.5" x2="13.9" y2="10.9" stroke="currentColor" stroke-width="1.1"/>';
    var innerTv =
      '<rect x="8.2" y="6.1" width="7.6" height="4.9" rx="0.9" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
      '<polyline points="10.2,4.4 12,6.1 13.8,4.4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>';
    // Вариант Б: чёткие векторные монограммы RU / KR / JP внутри абажура
    var innerRU =
      '<path d="M8.0 10.8V5.6h2.0a1.3 1.3 0 0 1 0 2.6H8.0M9.4 8.2l1.6 2.6" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M12.9 5.6v3.4a1.65 1.65 0 0 0 3.3 0V5.6" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/>';
    var innerGlobe =
      '<circle cx="12" cy="8.2" r="3.3" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
      '<line x1="8.8" y1="8.2" x2="15.2" y2="8.2" stroke="currentColor" stroke-width="1.2"/>' +
      '<ellipse cx="12" cy="8.2" rx="1.5" ry="3.2" fill="none" stroke="currentColor" stroke-width="1.2"/>';
    var innerTR =
      '<path d="M7.6 5.6h4.2M9.7 5.6v5.2" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M12.8 10.8V5.6h2.0a1.3 1.3 0 0 1 0 2.6h-2.0M14.2 8.2l1.6 2.6" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/>';
    var innerMore =
      '<circle cx="8.8" cy="8.2" r="1.05" fill="currentColor" stroke="none"/>' +
      '<circle cx="12" cy="8.2" r="1.05" fill="currentColor" stroke="none"/>' +
      '<circle cx="15.2" cy="8.2" r="1.05" fill="currentColor" stroke="none"/>';
    var innerKR =
      '<path d="M7.8 5.6v5.2M10.9 5.6L8.2 8.2l2.8 2.6" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M12.8 10.8V5.6h2.0a1.3 1.3 0 0 1 0 2.6h-2.0M14.2 8.2l1.6 2.6" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/>';
    var innerCartoons =
      '<polygon points="12,4.8 13.0,7.1 15.5,7.3 13.6,8.9 14.2,11.2 12,9.9 9.8,11.2 10.4,8.9 8.5,7.3 11.0,7.1" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>';
    var innerJP =
      '<path d="M10.7 5.6v3.6a1.5 1.5 0 0 1-3.0 0" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M13.0 10.8V5.6h2.0a1.4 1.4 0 0 1 0 2.8h-2.0" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/>';
    var innerMic =
      '<rect x="10.4" y="4.9" width="3.2" height="4.6" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
      '<path d="M8.8 8.4a3.2 3.2 0 0 0 6.4 0" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>';
    var innerHome =
      '<path d="M8.4 8.5L12 5.4l3.6 3.1v2.4H8.4z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>';

    // Крупные цветные иконки верхнего блока витрин (до списков)
    var catCombo = makeCategoryIcon(
      '<rect x="3" y="3" width="9.5" height="9.5" rx="2.6" style="fill:#facc15 !important;stroke:none !important"/>' +
      '<rect x="15.5" y="3" width="9.5" height="9.5" rx="2.6" style="fill:#f97316 !important;stroke:none !important"/>' +
      '<rect x="3" y="15.5" width="9.5" height="9.5" rx="2.6" style="fill:#38bdf8 !important;stroke:none !important"/>' +
      '<polygon points="20.25,15 21.7,18.6 25.4,20.25 21.7,21.9 20.25,25.5 18.8,21.9 15.1,20.25 18.8,18.6" style="fill:#fde047 !important;stroke:none !important"/>'
    );
    var catMovies = makeCategoryIcon(
      '<rect x="3" y="10.5" width="22" height="14" rx="2.8" style="fill:#f59e0b !important;stroke:none !important"/>' +
      '<path d="M3.5 10.5L23.5 4.5l1.3 4.2-20 6z" style="fill:#fde68a !important;stroke:none !important"/>' +
      '<path d="M7 9.4l2.4-4.2M12.8 7.7l2.4-4.2M18.6 6l2.2-3.8" style="fill:none !important;stroke:#1e293b !important;stroke-width:2 !important;stroke-linecap:round !important"/>' +
      '<polygon points="11.5,14.2 18.2,17.5 11.5,20.8" style="fill:#1e293b !important;stroke:none !important"/>'
    );
    var catTv = makeCategoryIcon(
      '<path d="M9.5 4L14 8.2L18.5 4" style="fill:none !important;stroke:#7dd3fc !important;stroke-width:2.1 !important;stroke-linecap:round !important;stroke-linejoin:round !important"/>' +
      '<rect x="3" y="8" width="22" height="16" rx="3.4" style="fill:#2563eb !important;stroke:#38bdf8 !important;stroke-width:1.4 !important"/>' +
      '<polygon points="11.6,12.2 18.5,16 11.6,19.8" style="fill:#f8fafc !important;stroke:none !important"/>'
    );
    var catCartoons = makeCategoryIcon(
      '<polygon points="14,2.5 17.5,9.6 25.3,10.7 19.6,16.2 21,24 14,20.2 7,24 8.4,16.2 2.7,10.7 10.5,9.6" style="fill:#fb923c !important;stroke:#fde047 !important;stroke-width:1.4 !important;stroke-linejoin:round !important"/>' +
      '<circle cx="11.4" cy="13.2" r="1.35" style="fill:#1e293b !important;stroke:none !important"/>' +
      '<circle cx="16.6" cy="13.2" r="1.35" style="fill:#1e293b !important;stroke:none !important"/>' +
      '<path d="M11.4 16.3c1.2 1.4 4 1.4 5.2 0" style="fill:none !important;stroke:#1e293b !important;stroke-width:1.5 !important;stroke-linecap:round !important"/>'
    );
    var catRu = makeCategoryIcon(
      '<rect x="2.2" y="6.5" width="23.6" height="17" rx="2.4" style="fill:#111827 !important;stroke:#eab308 !important;stroke-width:1.7 !important"/>' +
      '<rect x="3.8" y="8.8" width="2.1" height="2.6" rx="0.5" style="fill:#facc15 !important;stroke:none !important"/>' +
      '<rect x="3.8" y="13.7" width="2.1" height="2.6" rx="0.5" style="fill:#facc15 !important;stroke:none !important"/>' +
      '<rect x="3.8" y="18.6" width="2.1" height="2.6" rx="0.5" style="fill:#facc15 !important;stroke:none !important"/>' +
      '<rect x="22.1" y="8.8" width="2.1" height="2.6" rx="0.5" style="fill:#facc15 !important;stroke:none !important"/>' +
      '<rect x="22.1" y="13.7" width="2.1" height="2.6" rx="0.5" style="fill:#facc15 !important;stroke:none !important"/>' +
      '<rect x="22.1" y="18.6" width="2.1" height="2.6" rx="0.5" style="fill:#facc15 !important;stroke:none !important"/>' +
      '<polygon points="14,5.4 16.3,11.6 11.7,11.6" style="fill:#d97706 !important;stroke:none !important"/>' +
      '<rect x="10.4" y="11.4" width="7.2" height="12.2" rx="0.8" style="fill:#b91c1c !important;stroke:#fde68a !important;stroke-width:0.8 !important"/>' +
      '<rect x="9.1" y="17.8" width="9.8" height="5.8" rx="0.8" style="fill:#991b1b !important;stroke:#fde68a !important;stroke-width:0.8 !important"/>' +
      '<circle cx="14" cy="14.5" r="2.15" style="fill:#0f172a !important;stroke:#facc15 !important;stroke-width:1.1 !important"/>' +
      '<path d="M14 14.5V13.3M14 14.5l1 0.6" style="fill:none !important;stroke:#fde047 !important;stroke-width:0.9 !important;stroke-linecap:round !important"/>' +
      '<polygon points="14,1.2 14.9,3.2 17,3.4 15.4,4.8 15.9,6.8 14,5.7 12.1,6.8 12.6,4.8 11,3.4 13.1,3.2" style="fill:#fde047 !important;stroke:none !important"/>'
    );
    var catWorld = makeCategoryIcon(
      '<circle cx="14" cy="14" r="10.8" style="fill:#0284c7 !important;stroke:#38bdf8 !important;stroke-width:1.4 !important"/>' +
      '<ellipse cx="14" cy="14" rx="5.2" ry="10.5" style="fill:none !important;stroke:#bae6fd !important;stroke-width:1.5 !important"/>' +
      '<line x1="3.4" y1="14" x2="24.6" y2="14" style="stroke:#bae6fd !important;stroke-width:1.5 !important"/>' +
      '<path d="M5.6 8.8c2.6 1.2 14.2 1.2 16.8 0M5.6 19.2c2.6-1.2 14.2-1.2 16.8 0" style="fill:none !important;stroke:#7dd3fc !important;stroke-width:1.3 !important"/>'
    );
    var catShows = makeCategoryIcon(
      '<rect x="10" y="3.2" width="8" height="12.2" rx="4" style="fill:#e879f9 !important;stroke:#f5d0fe !important;stroke-width:1.3 !important"/>' +
      '<path d="M6.5 12.5a7.5 7.5 0 0 0 15 0" style="fill:none !important;stroke:#c084fc !important;stroke-width:2.1 !important;stroke-linecap:round !important"/>' +
      '<line x1="14" y1="20" x2="14" y2="24.5" style="stroke:#c084fc !important;stroke-width:2.1 !important;stroke-linecap:round !important"/>' +
      '<line x1="9.5" y1="24.5" x2="18.5" y2="24.5" style="stroke:#e879f9 !important;stroke-width:2.2 !important;stroke-linecap:round !important"/>'
    );
    // Турция и Азия: 3 круглых значка-флага веером внахлёст (Турция + Корея + Япония)
    var catEastAsia = makeCategoryIcon(
      // Верхний центральный: Корея (белый круг + красно-синий тхэгык)
      '<circle cx="14" cy="9.2" r="6.6" style="fill:#f8fafc !important;stroke:#0f172a !important;stroke-width:1.6 !important"/>' +
      '<path d="M10.8 9.2a3.2 3.2 0 0 1 6.4 0z" style="fill:#ef4444 !important;stroke:none !important"/>' +
      '<path d="M17.2 9.2a3.2 3.2 0 0 1-6.4 0z" style="fill:#2563eb !important;stroke:none !important"/>' +
      // Левый нижний: Турция (красный круг + белый полумесяц)
      '<circle cx="9.2" cy="18.2" r="6.6" style="fill:#e11d48 !important;stroke:#0f172a !important;stroke-width:1.6 !important"/>' +
      '<path d="M10.8 14.8a3.6 3.6 0 1 0 0 6.8a2.8 2.8 0 1 1 0-6.8z" style="fill:#ffffff !important;stroke:none !important"/>' +
      '<circle cx="12.2" cy="18.2" r="1.05" style="fill:#ffffff !important;stroke:none !important"/>' +
      // Правый нижний: Япония (белый круг + алое солнце)
      '<circle cx="18.8" cy="18.2" r="6.6" style="fill:#f8fafc !important;stroke:#0f172a !important;stroke-width:1.6 !important"/>' +
      '<circle cx="18.8" cy="18.2" r="3.1" style="fill:#dc2626 !important;stroke:none !important"/>'
    );
    var catTr = makeCategoryIcon(
      '<circle cx="14" cy="14" r="10.8" style="fill:#e11d48 !important;stroke:#fda4af !important;stroke-width:1.3 !important"/>' +
      '<path d="M15.8 8.4a5.8 5.8 0 1 0 0 11.2a4.6 4.6 0 1 1 0-11.2z" style="fill:#ffffff !important;stroke:none !important"/>' +
      '<polygon points="18.8,11.6 19.6,13.4 21.5,13.6 20,14.9 20.4,16.8 18.8,15.8 17.2,16.8 17.6,14.9 16.1,13.6 18,13.4" style="fill:#ffffff !important;stroke:none !important"/>'
    );
    var catKr = makeCategoryIcon(
      '<circle cx="14" cy="14" r="10.8" style="fill:#f8fafc !important;stroke:#94a3b8 !important;stroke-width:1.3 !important"/>' +
      '<path d="M8.2 14a5.8 5.8 0 0 1 11.6 0z" style="fill:#ef4444 !important;stroke:none !important"/>' +
      '<path d="M19.8 14a5.8 5.8 0 0 1-11.6 0z" style="fill:#2563eb !important;stroke:none !important"/>' +
      '<circle cx="11.1" cy="14" r="2.9" style="fill:#ef4444 !important;stroke:none !important"/>' +
      '<circle cx="16.9" cy="14" r="2.9" style="fill:#2563eb !important;stroke:none !important"/>'
    );
    var catIn = makeCategoryIcon(
      '<circle cx="14" cy="14" r="10.8" style="fill:#f8fafc !important;stroke:#94a3b8 !important;stroke-width:1.3 !important"/>' +
      '<path d="M4.3 9.8a10.6 10.6 0 0 1 19.4 0z" style="fill:#f97316 !important;stroke:none !important"/>' +
      '<path d="M23.7 18.2a10.6 10.6 0 0 1-19.4 0z" style="fill:#16a34a !important;stroke:none !important"/>' +
      '<circle cx="14" cy="14" r="2.7" style="fill:none !important;stroke:#1d4ed8 !important;stroke-width:1.4 !important"/>' +
      '<circle cx="14" cy="14" r="0.9" style="fill:#1d4ed8 !important;stroke:none !important"/>'
    );
    var catAnime = makeCategoryIcon(
      '<circle cx="14" cy="8.2" r="4.1" style="fill:#f472b6 !important;stroke:none !important"/>' +
      '<circle cx="19.5" cy="12.2" r="4.1" style="fill:#f472b6 !important;stroke:none !important"/>' +
      '<circle cx="17.4" cy="18.6" r="4.1" style="fill:#f472b6 !important;stroke:none !important"/>' +
      '<circle cx="10.6" cy="18.6" r="4.1" style="fill:#f472b6 !important;stroke:none !important"/>' +
      '<circle cx="8.5" cy="12.2" r="4.1" style="fill:#f472b6 !important;stroke:none !important"/>' +
      '<circle cx="14" cy="14" r="3.1" style="fill:#fde047 !important;stroke:none !important"/>'
    );

    return {
      watching: makeTorsherIcon(innerEye),
      friends: makeTorsherIcon(innerFriends),
      favorites: makeTorsherIcon(innerFavStar),
      watched: makeTorsherIcon(innerCheck),
      hidden: makeTorsherIcon(innerRedCross),
      combo: catCombo,
      all_movies: catMovies,
      all_tv: catTv,
      ru: catRu,
      world: catWorld,
      east_asia: catEastAsia,
      tr: catTr,
      kr: catKr,
      in: catIn,
      cartoons: catCartoons,
      anime: catAnime,
      shows: catShows,
      standard: makeTorsherIcon(innerHome),
      more: makeTorsherIcon(innerMore)
    };
  }

  function makeCategoryIcon(innerSvg) {
    return '<svg class="ru-cat-svg" viewBox="0 0 28 28" fill="none">' + (innerSvg || '') + '</svg>';
  }

  function makeTorsherIcon(innerSvg) {
    return (
      '<svg class="ru-torsher-svg" viewBox="0 0 24 24" fill="none">' +
        '<path d="M5.2 2.8h13.6L21.4 13.4H2.6L5.2 2.8z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>' +
        (innerSvg || '') +
        '<line x1="12" y1="13.4" x2="12" y2="20.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
        '<line x1="6.8" y1="20.6" x2="17.2" y2="20.6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
      '</svg>'
    );
  }

  function injectStyles() {
    try {
      var styleId = PLUGIN_ID + '_styles';
      var existing = document.getElementById(styleId);
      if (existing && existing.getAttribute('data-ru-ver') === PLUGIN_VER) return;
      var style = existing || document.createElement('style');
      style.id = styleId;
      style.setAttribute('data-ru-ver', PLUGIN_VER);
      style.textContent =
        '.full-start__button.button--book, .full-start-new__buttons .button--book, .full-start__buttons .button--book {' +
          'display: none !important; pointer-events: none !important;' +
        '}' +
        '.menu__item[data-action="favorite"], .menu__item[data-action="bookmarks"] {' +
          'display: none !important;' +
        '}' +
        '.ru-settings-hidden { display: none !important; }' +
        '.ru-picker-disable-btn { display:inline-block; margin-top:16px; padding:10px 18px; border-radius:999px; background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.18); color:rgba(255,255,255,0.85); font-size:0.95em; cursor:pointer; transition:all .15s ease; }' +
        '.ru-picker-disable-btn.focus, .ru-picker-disable-btn:hover { background:#f5c518; color:#111; border-color:#f5c518; transform:scale(1.04); }' +
        '.button--ru-watching.ru-is-active {' +
          'background-color: rgba(56, 189, 248, 0.22) !important;' +
          'box-shadow: inset 0 0 0 1.5px rgba(56, 189, 248, 0.8) !important;' +
          'color: #38bdf8 !important;' +
        '}' +
        '.button--ru-watching.ru-is-active svg {' +
          'color: #38bdf8 !important;' +
          'stroke: #38bdf8 !important;' +
        '}' +
        '.button--ru-watching.ru-is-active.focus {' +
          'background-color: #ffffff !important;' +
          'box-shadow: inset 0 0 0 2px #0284c7 !important;' +
          'color: #0369a1 !important;' +
        '}' +
        '.button--ru-watching.ru-is-active.focus svg {' +
          'color: #0284c7 !important;' +
          'stroke: #0284c7 !important;' +
        '}' +
        '.button--ru-watched.ru-is-active {' +
          'background-color: rgba(70, 211, 105, 0.22) !important;' +
          'box-shadow: inset 0 0 0 1.5px rgba(70, 211, 105, 0.75) !important;' +
          'color: #46d369 !important;' +
        '}' +
        '.button--ru-watched.ru-is-active svg {' +
          'color: #46d369 !important;' +
          'stroke: #46d369 !important;' +
        '}' +
        '.button--ru-watched.ru-is-active.focus {' +
          'background-color: #ffffff !important;' +
          'box-shadow: inset 0 0 0 2px #24a148 !important;' +
          'color: #166534 !important;' +
        '}' +
        '.button--ru-watched.ru-is-active.focus svg {' +
          'color: #24a148 !important;' +
          'stroke: #24a148 !important;' +
        '}' +
        '.button--ru-favorite.ru-is-active {' +
          'background-color: rgba(245, 197, 24, 0.2) !important;' +
          'box-shadow: inset 0 0 0 1.5px rgba(245, 197, 24, 0.85) !important;' +
          'color: #f5c518 !important;' +
        '}' +
        '.button--ru-favorite.ru-is-active svg {' +
          'color: #f5c518 !important;' +
          'fill: #f5c518 !important;' +
          'stroke: #f5c518 !important;' +
        '}' +
        '.button--ru-favorite.ru-is-active.focus {' +
          'background-color: #ffffff !important;' +
          'box-shadow: inset 0 0 0 2px #d4a017 !important;' +
          'color: #7c5800 !important;' +
        '}' +
        '.button--ru-favorite.ru-is-active.focus svg {' +
          'color: #e5b100 !important;' +
          'fill: #e5b100 !important;' +
          'stroke: #e5b100 !important;' +
        '}' +
        '.button--ru-hidden.ru-is-active {' +
          'background-color: #dc2626 !important;' +
          'box-shadow: inset 0 0 0 1.5px #f87171 !important;' +
          'color: #ffffff !important;' +
        '}' +
        '.button--ru-hidden.ru-is-active svg, .button--ru-hidden.ru-is-active svg line, .button--ru-hidden.ru-is-active svg path, .button--ru-hidden.ru-is-active svg polyline {' +
          'color: #ffffff !important;' +
          'stroke: #ffffff !important;' +
        '}' +
        '.button--ru-hidden.ru-is-active.focus {' +
          'background-color: #ef4444 !important;' +
          'box-shadow: 0 0 0 2.5px #ffffff, inset 0 0 0 1px rgba(255, 255, 255, 0.35) !important;' +
          'color: #ffffff !important;' +
        '}' +
        '.button--ru-hidden.ru-is-active.focus svg, .button--ru-hidden.ru-is-active.focus svg line, .button--ru-hidden.ru-is-active.focus svg path, .button--ru-hidden.ru-is-active.focus svg polyline {' +
          'color: #ffffff !important;' +
          'stroke: #ffffff !important;' +
        '}' +
        'body.ru-hide-lampa-profile .head__action.open--profile { display: none !important; }' +
        '.settings-folder[data-component="' + PLUGIN_ID + '"] { display: none !important; }' +
        '.full-start-new__buttons .button--options, .full-start__buttons .button--options,' +
        '.full-start-new__buttons .button--reaction, .full-start__buttons .button--reaction,' +
        '.full-start-new__buttons .button--reactions, .full-start__buttons .button--reactions,' +
        '.full-start-new__buttons .button--subscribe, .full-start__buttons .button--subscribe,' +
        '.full-start-new__buttons .view--subscribe, .full-start__buttons .view--subscribe { display: none !important; }' +
        '.full-start-new__buttons > .full-start__button > span, .full-start__buttons > .full-start__button > span { display: none !important; }' +
        '.full-start-new__buttons > .full-start__button > svg, .full-start__buttons > .full-start__button > svg { margin: 0 !important; }' +
        '.full-start-new__buttons, .full-start__buttons { flex-wrap: wrap !important; row-gap: 0.55em !important; }' +
        '.full-start-new__buttons.ru-buttons-one-row-6, .full-start__buttons.ru-buttons-one-row-6 { display: flex !important; flex-wrap: nowrap !important; align-items: center !important; gap: 0.42em !important; row-gap: 0 !important; max-width: 100% !important; }' +
        '.full-start-new__buttons.ru-buttons-one-row-6 > .full-start__button, .full-start__buttons.ru-buttons-one-row-6 > .full-start__button { flex: 1 1 0 !important; min-width: 0 !important; margin: 0 !important; padding-left: 0.45em !important; padding-right: 0.45em !important; justify-content: center !important; }' +
        '.search-source[data-source="ai"], .search-sources .ru-hide-ai-tab { display: none !important; }' +
        '.ru-combo-cfg-banner {' +
          'display: inline-flex; align-items: center; gap: 0.45em; margin: 0.25em 0 0.75em 1.5em;' +
          'padding: 0.42em 0.9em; border-radius: 999px; cursor: pointer; font-size: 0.92em; font-weight: 600;' +
          'background: rgba(250, 204, 21, 0.12); border: 1px solid rgba(250, 204, 21, 0.48); color: #fef08a;' +
          'transition: background 0.15s ease, color 0.15s ease;' +
        '}' +
        '.ru-combo-cfg-banner.focus, .ru-combo-cfg-banner:hover { background: #facc15; color: #111318; border-color: #facc15; }' +
        '.ru-head-cfg { position: relative; color: #facc15 !important; flex-shrink: 0 !important; display: flex; align-items: center; justify-content: center; }' +
        '.ru-head-cfg svg { width: 1.48em !important; height: 1.48em !important; min-width: 1.48em; min-height: 1.48em; display: block !important; color: #facc15 !important; }' +
        '.card.ru-card-dimmed .card__view, .card.ru-card-dimmed .card__title, .card.ru-card-dimmed .card__age { opacity: 0.34 !important; transition: opacity 0.2s ease; }' +
        '.ru-card-status-ribbon { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 9; padding: 0.32em 0.72em; border-radius: 999px; font-size: 0.78em; font-weight: 800; white-space: nowrap; pointer-events: none; box-shadow: 0 4px 14px rgba(0,0,0,0.7); }' +
        '.ru-card-status-ribbon--watched { background: rgba(22, 163, 74, 0.94); color: #ffffff; border: 1px solid rgba(134, 239, 172, 0.75); }' +
        '.ru-card-status-ribbon--hidden { background: rgba(220, 38, 38, 0.94); color: #ffffff; border: 1px solid rgba(252, 165, 165, 0.75); }' +
        'body.ru-kb-open .selectbox { display: none !important; pointer-events: none !important; }' +
        'body.ru-kb-open .settings { visibility: hidden !important; pointer-events: none !important; }' +
        'body.ru-kb-open .modal, body.ru-kb-open .simple-keyboard, body.ru-kb-open .hg-theme-default { z-index: 99990 !important; }' +
        '.settings__head { position: relative; }' +
        '.ru-settings-close-btn { position: absolute; top: 50%; right: 0.7em; transform: translateY(-50%); width: 2.3em; height: 2.3em; border-radius: 50%; background: rgba(255,255,255,0.14); color: #ffffff; display: flex; align-items: center; justify-content: center; font-size: 1.15em; font-weight: 700; cursor: pointer; z-index: 20; border: 1px solid rgba(255,255,255,0.22); -webkit-tap-highlight-color: transparent; }' +
        '.ru-settings-close-btn:active { background: rgba(250,204,21,0.35); color: #facc15; }' +
        'body.platform--tv .ru-settings-close-btn { display: none !important; }' +
        '.ru-head-cfg.ru-head-cfg--hidden { display: none !important; }' +
        '.ru-card-q-badge {' +
          'position: absolute; top: 0.38em; left: 0.38em; z-index: 6;' +
          'display: inline-flex; align-items: center; gap: 0.2em;' +
          'padding: 0.16em 0.44em; border-radius: 0.38em;' +
          'font-size: 0.66em; font-weight: 800; letter-spacing: 0.02em; line-height: 1.15;' +
          'background: rgba(15, 23, 42, 0.88); color: #e2e8f0; border: 1px solid rgba(148, 163, 184, 0.45);' +
          'box-shadow: 0 2px 6px rgba(0, 0, 0, 0.55); pointer-events: none; white-space: nowrap;' +
        '}' +
        '.ru-card-q-badge--dv { background: linear-gradient(135deg, rgba(88, 28, 135, 0.94), rgba(180, 83, 9, 0.92)); color: #fef08a; border-color: rgba(250, 204, 21, 0.78); }' +
        '.ru-card-q-badge--hdr { background: rgba(120, 53, 15, 0.92); color: #fde68a; border-color: rgba(245, 158, 11, 0.72); }' +
        '.ru-card-q-badge--4k { background: rgba(154, 52, 18, 0.92); color: #fed7aa; border-color: rgba(251, 146, 60, 0.7); }' +
        '.ru-card-q-badge--1080 { background: rgba(12, 74, 110, 0.92); color: #bae6fd; border-color: rgba(56, 189, 248, 0.65); }' +
        '.ru-card-q-badge--720 { background: rgba(30, 41, 59, 0.9); color: #cbd5e1; border-color: rgba(148, 163, 184, 0.5); }' +
        '.ru-side-toast {' +
          'position: fixed; right: 1.4em; bottom: 1.6em; z-index: 99980; min-width: 17em; max-width: 24em;' +
          'background: rgba(16, 19, 27, 0.96); border: 1.5px solid rgba(250, 204, 21, 0.72); border-radius: 0.75em;' +
          'padding: 0.85em 1.05em 0.7em; color: #f8fafc; box-shadow: 0 12px 32px rgba(0,0,0,0.65);' +
          'transform: translateX(120%); opacity: 0; transition: transform 0.28s cubic-bezier(0.22,1,0.36,1), opacity 0.25s ease;' +
          'cursor: pointer; overflow: hidden;' +
        '}' +
        '.ru-side-toast.is-open { transform: translateX(0); opacity: 1; }' +
        '.ru-side-toast__row { display: flex; align-items: center; justify-content: space-between; gap: 0.75em; }' +
        '.ru-side-toast__title { font-size: 0.92em; font-weight: 700; color: #facc15; line-height: 1.25; }' +
        '.ru-side-toast__sub { font-size: 0.8em; color: rgba(248,250,252,0.82); margin-top: 0.22em; line-height: 1.25; }' +
        '.ru-side-toast__act {' +
          'flex: 0 0 auto; padding: 0.32em 0.68em; border-radius: 0.45em; font-size: 0.8em; font-weight: 700;' +
          'background: rgba(250, 204, 21, 0.18); border: 1px solid rgba(250, 204, 21, 0.7); color: #fde047;' +
        '}' +
        '.ru-side-toast__bar { margin-top: 0.62em; height: 3px; border-radius: 3px; background: rgba(255,255,255,0.12); overflow: hidden; }' +
        '.ru-side-toast__fill { height: 100%; width: 100%; background: linear-gradient(90deg, #eab308, #facc15); transition: width 0.2s linear; }' +
        'body.ru-hide-head-dots .head__markers,' +
        'body.ru-hide-head-dots .head__marker,' +
        'body.ru-hide-head-dots .head__status,' +
        'body.ru-hide-head-dots .ru-head-three-dots,' +
        'body.ru-hide-head-dots .head__action.open--server,' +
        'body.ru-hide-head-dots .head__action.server--status,' +
        'body.ru-hide-head-dots .head__action.torrserver--status,' +
        'body.ru-hide-head-dots .head__dots { display: none !important; }' +
        'body.ru-gold-theme .ru-card-progress__fill { background: linear-gradient(90deg, #eab308, #facc15) !important; }' +
        'body.ru-gold-theme .ru-head-account { color: #facc15; }' +
        'body.ru-gold-theme .ru-head-account.focus, body.ru-gold-theme .ru-head-account:hover { box-shadow: 0 0 0 2px rgba(250, 204, 21, 0.72); }' +
        '@keyframes ruIconGlowPulse {' +
          '0% { transform: scale(1); filter: drop-shadow(0 0 0 rgba(250,204,21,0)); }' +
          '45% { transform: scale(1.22); filter: drop-shadow(0 0 10px rgba(250,204,21,0.95)); }' +
          '100% { transform: scale(1); filter: drop-shadow(0 0 0 rgba(250,204,21,0)); }' +
        '}' +
        '.ru-head-account.ru-icon-anim { animation: ruIconGlowPulse 1.15s ease-out 1; }' +
        '.ru-splash-overlay {' +
          'position: fixed; top: 0; left: 0; right: 0; bottom: 0; width: 100%; height: 100%; z-index: 999999; background-color: #1d1f20;' +
          'display: flex; flex-direction: column; align-items: center; justify-content: center;' +
          'opacity: 1; transition: opacity 0.42s ease; pointer-events: auto; overflow: hidden;' +
        '}' +
        '.ru-splash-overlay.is-lit { background-image: radial-gradient(circle at 50% 44%, rgba(250,204,21,0.10) 0%, rgba(11,13,18,0.65) 72%); }' +
        '.ru-splash-overlay.is-hiding { opacity: 0; pointer-events: none; }' +
        '.ru-splash-stage { position: relative; width: clamp(150px, 28vmin, 230px); height: clamp(188px, 35vmin, 288px); display: flex; align-items: center; justify-content: center; }' +
        '.ru-splash-svg { width: 100%; height: 100%; overflow: visible; position: relative; z-index: 2; }' +
        '.ru-sp-lampa-logo {' +
          'position: absolute; left: 50%; top: 34%; width: 23.5%; aspect-ratio: 1 / 1; margin-left: -11.75%; margin-top: -11.75%;' +
          'display: flex; align-items: center; justify-content: center; z-index: 3; will-change: transform, filter;' +
          'transform: translate3d(var(--ru-sp-dx, 0px), var(--ru-sp-dy, -20px), 0) scale(var(--ru-sp-scale, 2.8));' +
        '}' +
        '.ru-sp-lampa-logo svg { width: 100% !important; height: 100% !important; display: block; }' +
        '.ru-sp-lampa-logo svg path, .ru-sp-lampa-logo svg circle, .ru-sp-lampa-logo svg ellipse { fill: #ffffff; transition: fill 0.36s ease; }' +
        '.ru-splash-overlay.is-running .ru-sp-lampa-logo { animation: ruSpLogoMorph 0.78s cubic-bezier(0.22, 1, 0.36, 1) 0.16s both; }' +
        '.ru-splash-overlay.is-lit .ru-sp-lampa-logo { filter: drop-shadow(0 0 14px rgba(250,204,21,0.92)); }' +
        '.ru-splash-overlay.is-lit .ru-sp-lampa-logo svg path, .ru-splash-overlay.is-lit .ru-sp-lampa-logo svg circle, .ru-splash-overlay.is-lit .ru-sp-lampa-logo svg ellipse { fill: #fde047 !important; }' +
        '.ru-sp-stand { opacity: 0; transform-origin: 80px 92px; }' +
        '.ru-splash-overlay.is-running .ru-sp-stand { animation: ruSpStandIn 0.50s ease-out 0.62s forwards, ruSpStrokeGold 0.35s ease 1.32s forwards; }' +
        '.ru-sp-shade { opacity: 0; transform: translateY(-34px); }' +
        '.ru-splash-overlay.is-running .ru-sp-shade { animation: ruSpShadeDrop 0.54s cubic-bezier(0.22, 1, 0.36, 1) 0.56s forwards, ruSpShadeGold 0.35s ease 1.32s forwards; }' +
        '.ru-sp-chain { opacity: 0; transform: translateY(0); }' +
        '.ru-splash-overlay.is-running .ru-sp-chain { animation: ruSpChainShow 0.20s ease 0.96s both, ruSpChainPull 0.46s cubic-bezier(0.35, 0, 0.2, 1) 1.10s both; }' +
        '.ru-sp-glow { opacity: 0; transform-origin: 80px 88px; }' +
        '.ru-splash-overlay.is-running .ru-sp-glow { animation: ruSpGlowOn 0.46s ease-out 1.32s forwards; }' +
        '.ru-splash-brand { margin-top: 6px; text-align: center; opacity: 0; transform: translateY(6px); position: relative; z-index: 4; }' +
        '.ru-splash-overlay.is-running .ru-splash-brand { animation: ruSpBrandIn 0.45s ease-out 1.34s forwards; }' +
        '.ru-splash-title { font-size: clamp(20px, 3.8vmin, 30px); font-weight: 800; letter-spacing: 0.22em; color: #facc15; text-shadow: 0 0 18px rgba(250,204,21,0.45); }' +
        '.ru-splash-ver { margin-top: 4px; font-size: clamp(10px, 1.8vmin, 13px); font-weight: 600; letter-spacing: 0.14em; color: rgba(250, 204, 21, 0.72); }' +
        '@keyframes ruSpLogoMorph { 0% { transform: translate3d(var(--ru-sp-dx, 0px), var(--ru-sp-dy, -20px), 0) scale(var(--ru-sp-scale, 2.8)); } 100% { transform: translate3d(0px, 0px, 0) scale(1); } }' +
        '@keyframes ruSpStandIn { 0% { opacity: 0; transform: scaleY(0.12); } 100% { opacity: 1; transform: scaleY(1); } }' +
        '@keyframes ruSpShadeDrop { 0% { opacity: 0; transform: translateY(-34px) scale(0.92); } 100% { opacity: 1; transform: translateY(0) scale(1); } }' +
        '@keyframes ruSpChainShow { 0% { opacity: 0; } 100% { opacity: 1; } }' +
        '@keyframes ruSpChainPull { 0% { transform: translateY(0); } 46% { transform: translateY(14px); } 78% { transform: translateY(-2px); } 100% { transform: translateY(0); } }' +
        '@keyframes ruSpGlowOn { 0% { opacity: 0; transform: scale(0.85); } 100% { opacity: 1; transform: scale(1); } }' +
        '@keyframes ruSpStrokeGold { 100% { stroke: #f5c518; } }' +
        '@keyframes ruSpShadeGold { 100% { stroke: #facc15; fill: rgba(250,204,21,0.20); } }' +
        '@keyframes ruSpBrandIn { 0% { opacity: 0; transform: translateY(6px); } 100% { opacity: 1; transform: translateY(0); } }' +
        '.head__actions .open--notice, .head__action.open--notice, .head__action.notice--icon { display: none !important; }' +
        '.head__actions .open--broadcast, .head__action.open--broadcast, .head__actions .open--friends, .head__action.open--friends, .head__actions .open--friend, .head__action.open--friend, .head__actions .open--invite, .head__action.open--invite, .head__actions .head__action--friends { display: none !important; }' +
        '.menu__item .ru-torsher-svg [fill="none"], .menu__item.focus .ru-torsher-svg [fill="none"], .menu__item.hover .ru-torsher-svg [fill="none"] { fill: none !important; }' +
        '.menu__item.focus .ru-torsher-svg [stroke="currentColor"] { stroke: #111111 !important; }' +
        '.menu__item.focus .ru-torsher-svg [fill="currentColor"] { fill: #111111 !important; stroke: none !important; }' +
        '.menu__item .ru-torsher-svg .ru-ico-blue { fill: none !important; stroke: #38bdf8 !important; }' +
        '.menu__item .ru-torsher-svg .ru-ico-blue-fill { fill: #38bdf8 !important; stroke: none !important; }' +
        '.menu__item.focus .ru-torsher-svg .ru-ico-blue { fill: none !important; stroke: #0284c7 !important; }' +
        '.menu__item.focus .ru-torsher-svg .ru-ico-blue-fill { fill: #0284c7 !important; stroke: none !important; }' +
        '.menu__item .ru-torsher-svg .ru-ico-purple { fill: none !important; stroke: #a855f7 !important; }' +
        '.menu__item .ru-torsher-svg .ru-ico-purple-fill { fill: #a855f7 !important; stroke: none !important; }' +
        '.menu__item.focus .ru-torsher-svg .ru-ico-purple { fill: none !important; stroke: #7e22ce !important; }' +
        '.menu__item.focus .ru-torsher-svg .ru-ico-purple-fill { fill: #7e22ce !important; stroke: none !important; }' +
        '.menu__item .ru-torsher-svg .ru-ico-green { fill: none !important; stroke: #46d369 !important; }' +
        '.menu__item .ru-torsher-svg .ru-ico-green-fill { fill: #46d369 !important; stroke: none !important; }' +
        '.menu__item.focus .ru-torsher-svg .ru-ico-green { fill: none !important; stroke: #15803d !important; }' +
        '.menu__item.focus .ru-torsher-svg .ru-ico-green-fill { fill: #15803d !important; stroke: none !important; }' +
        '.menu__item .ru-torsher-svg .ru-ico-gold { fill: #f5c518 !important; stroke: #f5c518 !important; }' +
        '.menu__item.focus .ru-torsher-svg .ru-ico-gold { fill: #ca8a04 !important; stroke: #ca8a04 !important; }' +
        '.menu__item .ru-torsher-svg .ru-ico-red { fill: none !important; stroke: #ef4444 !important; }' +
        '.menu__item.focus .ru-torsher-svg .ru-ico-red { fill: none !important; stroke: #dc2626 !important; }' +
        '.menu__item .ru-cat-svg { width: 1.55em !important; height: 1.55em !important; min-width: 1.55em; display: block; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.35)); transition: transform 0.14s ease; }' +
        '.menu__item.focus .ru-cat-svg, .menu__item.hover .ru-cat-svg { transform: scale(1.1); }' +
        '.ru-head-account { position: relative; }' +
        '.ru-head-account svg { width: 1.45em; height: 1.45em; display: block; }' +
        '.ru-head-dot {' +
          'position: absolute; right: 0.18em; bottom: 0.18em; width: 0.44em; height: 0.44em;' +
          'border-radius: 50%; border: 1.5px solid #14171f; pointer-events: none; transition: background 0.2s ease;' +
        '}' +
        '.ru-head-dot--ok { background: #34c759; }' +
        '.ru-head-dot--syncing { background: #38bdf8; animation: ruSyncPulse 1s infinite ease-in-out; }' +
        '.ru-head-dot--offline { background: #f59e0b; }' +
        '.ru-head-dot--auth_error { background: #ef4444; }' +
        '.ru-head-dot--local { display: none; }' +
        '@keyframes ruSyncPulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.45; transform: scale(0.8); } }' +
        '.ru-menu-badge {' +
          'margin-left: auto; padding: 0.08em 0.45em; border-radius: 999px;' +
          'font-size: 0.75em; font-weight: 600; background: rgba(255, 255, 255, 0.12);' +
          'color: rgba(255, 255, 255, 0.82); flex-shrink: 0;' +
        '}' +
        '.menu__item.focus .ru-menu-badge { background: rgba(0, 0, 0, 0.16); color: #111111; }' +
        '.ru-card-badge {' +
          'position: absolute; top: 0.35em; right: 0.35em; z-index: 4; width: 1.5em; height: 1.5em;' +
          'border-radius: 50%; display: flex; align-items: center; justify-content: center;' +
          'background: rgba(16, 18, 24, 0.82); font-size: 0.82em; line-height: 1;' +
          'box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45); pointer-events: none;' +
        '}' +
        '.ru-card-badge--fav { color: #f5c518; }' +
        '.ru-card-badge--watch { color: #38bdf8; top: 2.1em; }' +
        '.ru-card-rec-badge { position: absolute; left: 0.45em; bottom: 0.45em; z-index: 6; max-width: calc(100% - 0.9em); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; background: rgba(126, 34, 206, 0.9); color: #f5f3ff; border: 1px solid rgba(192, 132, 252, 0.7); border-radius: 0.4em; padding: 0.14em 0.42em; font-size: 0.68em; font-weight: 700; box-shadow: 0 2px 8px rgba(0,0,0,0.45); pointer-events: none; }' +
        '.ru-full-rec-banner { display: inline-flex; align-items: center; gap: 0.45em; margin: 0 0 0.7em 0; padding: 0.42em 0.8em; border-radius: 0.55em; background: rgba(168, 85, 247, 0.2); border: 1px solid rgba(192, 132, 252, 0.55); color: #f3e8ff; font-size: 0.9em; font-weight: 600; }' +
        '.button--ru-more { position: relative; }' +
        '.ru-more-dot { position: absolute; top: 0.35em; right: 0.35em; width: 0.48em; height: 0.48em; border-radius: 50%; display: none; box-shadow: 0 0 0 1.5px rgba(15,23,42,0.85); }' +
        '.ru-more-dot--blue { display: block; background: #38bdf8; }' +
        '.ru-more-dot--green { display: block; background: #46d369; }' +
        '.ru-more-dot--red { display: block; background: #ef4444; }' +
        '.ru-more-dot--purple { display: block; background: #a855f7; }' +
        '.ru-more-dot--gold { display: block; background: #f5c518; }' +
        '.ru-btn-overflow-hidden { display: none !important; }' +
        '.ru-head-friends { position: relative; }' +
        '.ru-head-friends svg { width: 1.35em; height: 1.35em; display: block; }' +
        '.ru-head-friends.has-unread { color: #c084fc; }' +
        '.ru-head-friends__badge { position: absolute; top: -0.18em; right: -0.22em; min-width: 1.15em; height: 1.15em; padding: 0 0.28em; border-radius: 999px; background: #a855f7; color: #ffffff; font-size: 0.62em; font-weight: 800; line-height: 1.15em; text-align: center; box-shadow: 0 1px 4px rgba(0,0,0,0.6); }' +
        '.ru-card-badge--hidden { color: #ef4444; font-weight: 800; }' +
        '.ru-card-badge--watched { color: #46d369; font-weight: 800; }' +
        '.menu__item[data-action="' + PLUGIN_ID + '_menu_watching"] {' +
          'margin-top: 0.55em; padding-top: 0.55em; border-top: 1px solid rgba(255, 255, 255, 0.13);' +
        '}' +
        '.menu__item[data-action="' + PLUGIN_ID + '_menu_hidden"] {' +
          'margin-bottom: 0.55em; padding-bottom: 0.55em; border-bottom: 1px solid rgba(255, 255, 255, 0.13);' +
        '}' +
        '.ru-card-new-ep--next { border-color: rgba(56, 189, 248, 0.85); color: #e0f2fe; }' +
        '.ru-card-new-ep--next .ru-card-new-ep__dot { background: #38bdf8; }' +
        '.ru-best12m-banner {' +
          'display: inline-flex; align-items: center; gap: 0.55em; margin: 0.25em 0 0.75em 1.5em;' +
          'padding: 0.42em 0.9em; border-radius: 999px; cursor: pointer; font-size: 0.92em; font-weight: 600;' +
          'background: rgba(245, 197, 24, 0.14); border: 1px solid rgba(245, 197, 24, 0.55); color: #fde68a;' +
          'transition: background 0.15s ease, color 0.15s ease;' +
        '}' +
        '.ru-best12m-banner.focus, .ru-best12m-banner:hover { background: #f5c518; color: #111318; border-color: #f5c518; }' +
        '.ru-best12m-banner__off { opacity: 0.8; font-weight: 700; margin-left: 0.25em; }' +
        '@keyframes ruThumbPulse {' +
          '0%, 100% { color: #f5c518; opacity: 1; transform: scale(1); }' +
          '50% { color: #fde047; opacity: 0.45; transform: scale(1.12); }' +
        '}' +
        '.head__action.ru-head-best12m { position: relative; }' +
        '.head__action.ru-head-best12m svg { width: 1.25em; height: 1.25em; display: block; }' +
        '.head__action.ru-head-best12m.is-active { color: #f5c518; animation: ruThumbPulse 2.1s ease-in-out infinite; }' +
        '.head__action.ru-head-best12m.is-active::after {' +
          'content: "12м"; position: absolute; bottom: -0.15em; right: -0.25em; font-size: 0.46em; font-weight: 800;' +
          'background: #f5c518; color: #111318; padding: 0.08em 0.28em; border-radius: 999px; line-height: 1.1;' +
        '}' +
        '.ru-card-new-ep {' +
          'position: absolute; bottom: 0.45em; left: 0.4em; z-index: 4;' +
          'display: inline-flex; align-items: center; gap: 0.32em;' +
          'padding: 0.2em 0.52em; border-radius: 999px;' +
          'background: rgba(14, 18, 26, 0.88); border: 1px solid rgba(70, 211, 105, 0.78);' +
          'color: #eafff0; font-size: 0.66em; font-weight: 700; letter-spacing: 0.03em; line-height: 1.1;' +
          'box-shadow: 0 2px 7px rgba(0, 0, 0, 0.55); pointer-events: none; max-width: 78%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;' +
        '}' +
        '.ru-card-new-ep__dot { width: 0.45em; height: 0.45em; border-radius: 50%; background: #46d369; flex: 0 0 auto; }' +
        '.ru-card-new-ep--season { border-color: rgba(245, 197, 24, 0.85); color: #fff7d6; }' +
        '.ru-card-new-ep--season .ru-card-new-ep__dot { background: #f5c518; }' +
        '.ru-backup-textarea {' +
          'width: 100%; height: 14em; box-sizing: border-box; margin-top: 0.6em; padding: 0.6em;' +
          'background: rgba(0,0,0,0.35); color: #ffffff; border: 1px solid rgba(255,255,255,0.22);' +
          'border-radius: 0.4em; font-family: monospace; font-size: 0.85em; resize: none;' +
        '}' +
        '.torrent-file.ru-last-watched-ep, .torrent-serial.ru-last-watched-ep {' +
          'background: rgba(250, 204, 21, 0.08) !important;' +
          'box-shadow: inset 3px 0 0 rgba(250, 204, 21, 0.65) !important;' +
          'border-radius: 0.45em;' +
        '}' +
        '.torrent-file.ru-last-watched-ep .torrent-file__title, .torrent-serial.ru-last-watched-ep .torrent-serial__title {' +
          'color: #fef08a !important; font-weight: 600 !important;' +
        '}' +
        '.torrent-file.ru-last-watched-ep .time-line > div, .torrent-serial.ru-last-watched-ep .time-line > div {' +
          'background-color: rgba(250, 204, 21, 0.75) !important;' +
        '}' +
        '.torrent-file.ru-last-watched-ep.focus, .torrent-serial.ru-last-watched-ep.focus {' +
          'background: rgba(254, 240, 138, 0.92) !important; color: #111827 !important;' +
          'box-shadow: 0 0 0 2px rgba(250, 204, 21, 0.85) !important;' +
        '}' +
        '.torrent-file.ru-last-watched-ep.focus .torrent-file__title, .torrent-serial.ru-last-watched-ep.focus .torrent-serial__title,' +
        '.torrent-file.ru-last-watched-ep.focus .torrent-file__size, .torrent-serial.ru-last-watched-ep.focus .torrent-serial__size {' +
          'color: #111827 !important;' +
        '}' +
        '.ru-last-ep-badge {' +
          'display: inline-block; margin-left: 0.5em; padding: 0.1em 0.48em; border-radius: 999px;' +
          'background: rgba(250, 204, 21, 0.14); border: 1px solid rgba(250, 204, 21, 0.48);' +
          'color: #fef08a; font-size: 0.7em; font-weight: 600; letter-spacing: 0.02em; vertical-align: middle;' +
        '}' +
        '.torrent-file.ru-last-watched-ep.focus .ru-last-ep-badge, .torrent-serial.ru-last-watched-ep.focus .ru-last-ep-badge {' +
          'background: rgba(17, 24, 39, 0.14); border-color: rgba(17, 24, 39, 0.35); color: #111827;' +
        '}' +
        '.ru-card-progress {' +
          'position: absolute; left: 0; right: 0; bottom: 0; z-index: 5;' +
          'padding: 0.45em 0.42em 0.34em; border-radius: 0 0 0.7em 0.7em;' +
          'background: linear-gradient(to top, rgba(8, 10, 16, 0.94) 55%, rgba(8, 10, 16, 0.62) 85%, rgba(8, 10, 16, 0));' +
          'pointer-events: none; box-sizing: border-box;' +
        '}' +
        '.ru-card-progress__txt {' +
          'font-size: 0.64em; font-weight: 700; line-height: 1.2; color: #f8fafc;' +
          'white-space: nowrap; overflow: hidden; text-overflow: ellipsis;' +
          'text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);' +
        '}' +
        '.ru-card-progress--next .ru-card-progress__txt { color: #fde047; }' +
        '.ru-card-progress__bar {' +
          'width: 100%; height: 0.22em; margin-top: 0.24em; border-radius: 999px;' +
          'background: rgba(255, 255, 255, 0.24); overflow: hidden;' +
        '}' +
        '.ru-card-progress__fill {' +
          'height: 100%; border-radius: 999px; background: #38bdf8;' +
        '}' +
        '.ru-card-progress--next .ru-card-progress__fill { background: #facc15; }' +
        '.card__view.ru-has-progress .ru-card-new-ep { bottom: 2.35em; }' +
        '.card__view.ru-tor-has-bg { background-size: cover !important; background-position: center !important; background-repeat: no-repeat !important; }' +
        '.card__view.ru-tor-has-bg .card__img { background: transparent !important; }' +
        '.ru-tor-quick-wrap { margin: 0.4em 0 1.1em 0; padding: 0.2em 0; }' +
        '.ru-tor-quick-head { font-size: 0.95em; font-weight: 700; color: #facc15; margin: 0 0 0.55em 0.15em; display: flex; align-items: center; gap: 0.5em; }' +
        '.ru-tor-quick-head span.ru-tor-quick-sub { color: #94a3b8; font-weight: 500; font-size: 0.88em; }' +
        '.ru-tor-quick-row { display: flex; flex-direction: row; gap: 0.75em; overflow-x: auto; padding: 0.25em 0.15em 0.45em 0.15em; -webkit-overflow-scrolling: touch; scrollbar-width: none; }' +
        '.ru-tor-quick-row::-webkit-scrollbar { display: none; }' +
        '.ru-tor-quick-card { flex: 0 0 auto; width: 8.6em; border-radius: 0.75em; overflow: hidden; position: relative; background-color: #151922; background-size: cover; background-position: center; border: 2px solid transparent; transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease; cursor: pointer; }' +
        '.ru-tor-quick-card img { display: block; width: 100%; height: auto; background: transparent !important; }' +
        '.ru-tor-quick-card.focus, .ru-tor-quick-card:hover { transform: scale(1.04); border-color: #facc15; box-shadow: 0 0 0 2px rgba(250,204,21,0.45), 0 8px 20px rgba(0,0,0,0.55); z-index: 2; }' +
        '.torrent-item.ru-tor-cam-dim { opacity: 0.62; }' +
        '.ru-card-quick-torrents { margin: 1.05em 0 0.35em 0; width: 100%; max-width: 100%; clear: both; }' +
        '.ru-card-quick-torrents .ru-tor-quick-wrap { margin: 0; padding: 0; }' +
        '.ru-card-quick-torrents .ru-tor-quick-head { font-size: 0.92em; margin-bottom: 0.5em; }' +
        '.ru-card-quick-torrents .ru-tor-quick-card { width: 7.8em; }' +
        '.ru-card-quick-loading { font-size: 0.84em; color: rgba(250, 204, 21, 0.78); padding: 0.35em 0.1em; letter-spacing: 0.02em; }' +
        '@keyframes ruPetBlink { 0%, 92%, 100% { transform: scaleY(1); } 96% { transform: scaleY(0.12); } }' +
        '@keyframes ruPetTail { 0%, 100% { transform: rotate(0deg); } 50% { transform: rotate(10deg); } }' +
        '@keyframes ruPetEars { 0%, 100% { transform: rotate(0deg); } 50% { transform: rotate(-5deg); } }' +
        '@keyframes ruPetBounce { 0% { transform: scale(1) translateY(0); } 40% { transform: scale(1.16) translateY(-10px); } 70% { transform: scale(0.96) translateY(2px); } 100% { transform: scale(1.08) translateY(-4px); } }' +
        '.ru-pet-svg { width: 100%; height: 100%; display: block; overflow: visible; }' +
        '.ru-pet-svg .ru-pet-eyes { transform-box: fill-box; transform-origin: center; animation: ruPetBlink var(--ru-blink-dur, 4.2s) infinite ease-in-out; animation-delay: var(--ru-blink-del, 0s); }' +
        '.ru-pet-svg .ru-pet-tail { transform-box: fill-box; transform-origin: bottom left; animation: ruPetTail var(--ru-tail-dur, 2.4s) infinite ease-in-out; animation-delay: var(--ru-tail-del, 0s); }' +
        '.ru-pet-svg .ru-pet-ears { transform-box: fill-box; transform-origin: center bottom; animation: ruPetEars var(--ru-ears-dur, 3.6s) infinite ease-in-out; animation-delay: var(--ru-ears-del, 0s); }' +
        '.ru-pet-svg--mini { width: 1.45em; height: 1.45em; }' +
        '.ru-picker-overlay { position: fixed; top: 0; left: 0; right: 0; bottom: 0; width: 100%; height: 100%; z-index: 99990; background: radial-gradient(circle at 50% 25%, #1e293b 0%, #0b0f19 72%); display: flex; align-items: center; justify-content: center; padding: 2em; }' +
        '.ru-picker-inner { max-width: 960px; width: 100%; text-align: center; }' +
        '.ru-picker-heading { font-size: 2.1em; font-weight: 800; color: #f8fafc; margin-bottom: 1.2em; letter-spacing: 0.01em; }' +
        '.ru-picker-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: 1.4em; }' +
        '.ru-picker-card { width: 11.5em; padding: 1.25em 1em; border-radius: 1.25em; background: rgba(30, 41, 59, 0.78); border: 3px solid rgba(148, 163, 184, 0.22); display: flex; flex-direction: column; align-items: center; gap: 0.7em; cursor: pointer; transition: transform 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease; }' +
        '.ru-picker-card.is-kids { background: linear-gradient(155deg, rgba(30, 41, 59, 0.92), rgba(15, 23, 42, 0.92)); border-color: var(--ru-pet-accent, #f59e0b); box-shadow: 0 8px 26px rgba(0,0,0,0.45); }' +
        '.ru-picker-card.focus, .ru-picker-card:hover { transform: scale(1.08); border-color: #facc15; box-shadow: 0 0 0 4px rgba(250, 204, 21, 0.35), 0 14px 32px rgba(0,0,0,0.6); }' +
        '.ru-picker-card.is-kids.focus .ru-pet-tail, .ru-picker-card.is-kids:hover .ru-pet-tail { animation-duration: 0.7s; }' +
        '.ru-picker-card.is-celebrating { animation: ruPetBounce 0.5s ease forwards; border-color: #fde047 !important; box-shadow: 0 0 36px rgba(250, 204, 21, 0.75) !important; }' +
        '.ru-picker-avatar { width: 5.4em; height: 5.4em; display: flex; align-items: center; justify-content: center; }' +
        '.ru-picker-adult-ico { width: 3.6em; height: 3.6em; display: flex; align-items: center; justify-content: center; }' +
        '.ru-picker-adult-ico svg { width: 100%; height: 100%; }' +
        '.ru-picker-name { font-size: 1.15em; font-weight: 700; color: #f8fafc; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }' +
        '.ru-picker-badge { font-size: 0.76em; font-weight: 700; padding: 0.22em 0.7em; border-radius: 999px; }' +
        '.ru-picker-badge--kids { background: rgba(250, 204, 21, 0.2); color: #fde047; }' +
        '.ru-picker-badge--pin { background: rgba(148, 163, 184, 0.22); color: #cbd5e1; }' +
        '.ru-picker-hint { margin-top: 1.8em; font-size: 0.9em; color: #94a3b8; }' +
        '.ru-pin-overlay { position: fixed; top: 0; left: 0; right: 0; bottom: 0; width: 100%; height: 100%; z-index: 99995; background: rgba(8, 12, 22, 0.88); display: flex; align-items: center; justify-content: center; padding: 1.5em; }' +
        '.ru-pin-box { width: 22em; max-width: 94vw; background: #141a26; border: 1px solid rgba(148,163,184,0.25); border-radius: 1.2em; padding: 1.5em 1.4em; text-align: center; box-shadow: 0 24px 60px rgba(0,0,0,0.65); }' +
        '.ru-pin-title { font-size: 1.25em; font-weight: 700; color: #f8fafc; margin-bottom: 0.3em; }' +
        '.ru-pin-sub { font-size: 0.88em; color: #94a3b8; min-height: 1.2em; margin-bottom: 1em; }' +
        '.ru-pin-dots { display: flex; justify-content: center; gap: 0.9em; margin-bottom: 0.75em; }' +
        '.ru-pin-dots span { width: 1em; height: 1em; border-radius: 50%; border: 2px solid #64748b; background: transparent; transition: background 0.12s ease, border-color 0.12s ease; }' +
        '.ru-pin-dots span.is-filled { background: #facc15; border-color: #facc15; }' +
        '.ru-pin-dots--code { gap: 0.45em; }' +
        '.ru-pin-dots--code span { width: 1.7em; height: 2.05em; border-radius: 0.45em; display: inline-flex; align-items: center; justify-content: center; font-size: 1.25em; font-weight: 800; color: #facc15; background: rgba(30,41,59,0.85); border: 2px solid #475569; }' +
        '.ru-pin-dots--code span.is-filled { background: rgba(250,204,21,0.16); border-color: #facc15; color: #fef08a; }' +
        '.ru-pin-err { font-size: 0.84em; color: #fb7185; min-height: 1.25em; margin-bottom: 0.85em; }' +
        '.ru-pin-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.65em; }' +
        '.ru-pin-key { padding: 0.78em 0; border-radius: 0.75em; background: #1e293b; color: #f8fafc; font-size: 1.3em; font-weight: 700; border: 2px solid transparent; cursor: pointer; user-select: none; }' +
        '.ru-pin-key.focus, .ru-pin-key:hover { background: #facc15; color: #0f172a; border-color: #fef08a; transform: scale(1.04); }' +
        '.ru-pin-forgot-btn { margin-top: 0.9em; padding: 0.52em 0.9em; border-radius: 0.65em; font-size: 0.88em; color: #94a3b8; background: rgba(148,163,184,0.08); border: 2px solid transparent; cursor: pointer; user-select: none; transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease; }' +
        '.ru-pin-forgot-btn.focus, .ru-pin-forgot-btn:hover { background: rgba(250,204,21,0.18); color: #fef08a; border-color: #facc15; }' +
        '.ru-tvkb-overlay { position: fixed; top: 0; left: 0; right: 0; bottom: 0; width: 100%; height: 100%; z-index: 99996; background: rgba(7, 11, 20, 0.94); display: flex; align-items: center; justify-content: center; padding: 1.2em; box-sizing: border-box; }' +
        '.ru-tvkb-box { width: 52em; max-width: 96vw; background: #111827; border: 1px solid rgba(148,163,184,0.28); border-radius: 1.1em; padding: 1.15em 1.3em; box-shadow: 0 24px 64px rgba(0,0,0,0.75); box-sizing: border-box; }' +
        '.ru-tvkb-title { font-size: 1.12em; font-weight: 700; color: #f8fafc; margin-bottom: 0.55em; text-align: left; }' +
        '.ru-tvkb-input { background: #0b1120; border: 2px solid rgba(250,204,21,0.55); border-radius: 0.65em; padding: 0.6em 0.85em; min-height: 2.35em; font-size: 1.18em; color: #fef9c3; word-break: break-all; margin-bottom: 0.7em; display: flex; align-items: center; box-sizing: border-box; }' +
        '.ru-tvkb-caret { display: inline-block; width: 2px; height: 1.15em; background: #facc15; margin-left: 2px; vertical-align: middle; animation: ruTvKbBlink 1s steps(1) infinite; }' +
        '@keyframes ruTvKbBlink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }' +
        '.ru-tvkb-row { display: flex; gap: 0.35em; margin-bottom: 0.38em; justify-content: center; }' +
        '.ru-tvkb-key { flex: 1 1 0; min-width: 2.1em; padding: 0.52em 0.35em; border-radius: 0.5em; background: #1e293b; color: #f8fafc; font-size: 1.02em; font-weight: 600; text-align: center; border: 2px solid transparent; cursor: pointer; user-select: none; box-sizing: border-box; white-space: nowrap; }' +
        '.ru-tvkb-key--quick { background: #172554; color: #bfdbfe; font-size: 0.88em; padding: 0.42em 0.4em; }' +
        '.ru-tvkb-key--act { background: #334155; color: #e2e8f0; font-size: 0.92em; flex: 1.35 1 0; }' +
        '.ru-tvkb-key--ok { background: #15803d; color: #f0fdf4; font-weight: 700; flex: 1.7 1 0; }' +
        '.ru-tvkb-key.focus, .ru-tvkb-key:hover { background: #facc15 !important; color: #0f172a !important; border-color: #fef08a !important; transform: scale(1.05); }' +
        '.ru-tvkb-hint { font-size: 0.8em; color: #94a3b8; text-align: center; margin-top: 0.45em; }' +
        'body.ru-kids-profile .full-start__button.view--torrent, body.ru-kids-profile .ru-hide-btn, body.ru-kids-profile .ru-card-quick-torrents { display: none !important; }';
      style.textContent += '\nbody.torsher-lite-mode .ru-card-badge, body.torsher-lite-mode .ru-menu-badge { box-shadow: none !important; transition: none !important; backdrop-filter: none !important; }\nbody.torsher-lite-mode .selectbox, body.torsher-lite-mode .modal { backdrop-filter: none !important; }';
      if (!existing) (document.head || document.documentElement).appendChild(style);
      applyLiteModeClass();
    } catch (e) {
      logWarn('injectStyles', e);
    }
  }

  function formatToday() {
    var d = new Date();
    var m = ('0' + (d.getMonth() + 1)).slice(-2);
    var day = ('0' + d.getDate()).slice(-2);
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function formatDateOffset(days) {
    var d = new Date(Date.now() + (days || 0) * 86400000);
    var m = ('0' + (d.getMonth() + 1)).slice(-2);
    var day = ('0' + d.getDate()).slice(-2);
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function createCountdown(seconds, onTick, onFinish, checkAlive, onStop) {
    var left = seconds;
    var stopped = false;
    var timer = setInterval(function () {
      if (stopped) return;
      if (typeof checkAlive === 'function' && !checkAlive()) {
        stop();
        return;
      }
      left -= 1;
      if (left <= 0) {
        stop();
        try {
          if (typeof onFinish === 'function') onFinish();
        } catch (e) {
          logWarn('countdown.onFinish', e);
        }
      } else {
        try {
          if (typeof onTick === 'function') onTick(left);
        } catch (e) {}
      }
    }, 1000);

    function stop() {
      if (stopped) return;
      stopped = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (typeof onStop === 'function') {
        try { onStop(); } catch (e) {}
      }
    }

    return { stop: stop };
  }

  function attachCountdownCancel($root, onCancel) {
    if (typeof window.$ !== 'function' || !$root || !$root.length) {
      return function () {};
    }
    var cleaned = false;
    var armed = false;
    var armTimer = setTimeout(function () { armed = true; }, 250);
    var ns = '.ruCancel' + Date.now() + '_' + Math.floor(Math.random() * 10000);

    function trigger() {
      if (cleaned || !armed) return;
      cleanup();
      try {
        if (typeof onCancel === 'function') onCancel();
      } catch (e) {}
    }

    function onKey(e) {
      var code = e && e.keyCode;
      if (
        code === 37 || code === 38 || code === 39 || code === 40 ||
        code === 19 || code === 20 || code === 21 || code === 22
      ) {
        trigger();
      }
    }

    $root.on('hover:focus' + ns, '.selector', trigger);
    $(document).on('keydown' + ns, onKey);

    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      if (armTimer) {
        clearTimeout(armTimer);
        armTimer = null;
      }
      try {
        $root.off(ns);
        $(document).off(ns);
      } catch (e) {}
    }

    return cleanup;
  }

  function findComboPreset(presetId) {
    for (var i = 0; i < COMBO_PRESETS.length; i++) {
      if (COMBO_PRESETS[i].id === presetId) return COMBO_PRESETS[i];
    }
    return null;
  }

  function isValidConcreteMode(val) {
    if (
      val === 'combo' ||
      val === 'all_movies' || val === 'all_movies_genres' ||
      val === 'all_tv' || val === 'all_tv_genres' ||
      val === 'all_cartoons' || val === 'all_cartoons_movie' || val === 'all_cartoons_tv' ||
      val === 'ru' || val === 'ru_movies' || val === 'ru_tv' || val === 'ru_cartoons' || val === 'ru_soviet' || val === 'ru_soviet_kids' ||
      val === 'world' || val === 'world_movies' || val === 'world_tv' || val === 'world_cartoons' || val === 'world_classic' ||
      val === 'tr' || val === 'tr_tv' || val === 'tr_movies' ||
      val === 'kr' || val === 'kr_movies' || val === 'kr_tv' ||
      val === 'in' || val === 'in_movies' || val === 'in_regions' || val === 'in_tv' ||
      val === 'anime' || val === 'anime_tv' || val === 'anime_movies' || val === 'anime_action' ||
      val === 'east_asia' || val === 'kids_home' ||
      val === 'shows' || val === 'shows_genres' || val === 'standard'
    ) return true;
    if (typeof val === 'string' && val.indexOf('combo_') === 0) {
      return !!findComboPreset(val.slice('combo_'.length));
    }
    return false;
  }

  function getStartMode() {
    try {
      var val = Lampa.Storage.get(PLUGIN_ID + '_start_mode', 'ask');
      if (val === 'ask' || isValidConcreteMode(val)) return val;
    } catch (e) {
      logWarn('getStartMode', e);
    }
    return 'ask';
  }

  function getLastModalMode() {
    try {
      var val = Lampa.Storage.get(PLUGIN_ID + '_last_modal_mode', 'ru');
      if (isValidConcreteMode(val)) return val;
    } catch (e) {}
    return 'ru';
  }

  function setLastModalMode(mode) {
    try {
      if (isValidConcreteMode(mode)) {
        Lampa.Storage.set(PLUGIN_ID + '_last_modal_mode', mode);
      }
    } catch (e) {}
  }

  function getBestPosition() {
    try {
      var val = Lampa.Storage.get(PLUGIN_ID + '_best_position', 'default');
      if (val === 'best_end' || val === 'section_end' || val === 'global_end') return 'best_end';
      if (val === 'best_start' || val === 'section_start' || val === 'global_start') return 'best_start';
    } catch (e) {
      logWarn('getBestPosition', e);
    }
    return 'default';
  }

// === MODULE: 02_storage_lists.js — Хранилище, кэши списков, «Смотрю сейчас», запуск сохранённых торрентов ===
  function getBool(key, defaultVal) {
    if (Object.prototype.hasOwnProperty.call(boolCache, key)) {
      return boolCache[key];
    }
    var res = defaultVal;
    try {
      var val = Lampa.Storage.get(PLUGIN_ID + '_' + key, defaultVal);
      if (val === false || val === 'false') res = false;
      else if (val === true || val === 'true') res = true;
    } catch (e) {
      logWarn('getBool', e);
    }
    boolCache[key] = res;
    return res;
  }

  function getStr(key, defaultVal) {
    try {
      var val = Lampa.Storage.get(PLUGIN_ID + '_' + key, defaultVal);
      if (val === undefined || val === null || val === '') return defaultVal !== undefined ? String(defaultVal) : '';
      return String(val);
    } catch (e) {
      return defaultVal !== undefined ? String(defaultVal) : '';
    }
  }

  function isLiteMode() {
    return getBool('lite_mode', false);
  }

  function applyLiteModeClass() {
    try {
      if (document && document.body && document.body.classList) {
        if (isLiteMode()) document.body.classList.add('torsher-lite-mode');
        else document.body.classList.remove('torsher-lite-mode');
      }
    } catch (e) {}
  }

  function notifySettingChanged(reason) {
    if (typeof suppressSyncHooks !== 'undefined' && suppressSyncHooks) return;
    try {
      if (typeof markSettingsUpdated === 'function') markSettingsUpdated();
      if (typeof scheduleSyncPush === 'function') scheduleSyncPush(reason || 'settings');
    } catch (e) {}
  }

  function setBool(key, val) {
    var b = !!val;
    boolCache[key] = b;
    try {
      Lampa.Storage.set(PLUGIN_ID + '_' + key, b);
    } catch (e) {
      logWarn('setBool:' + key, e);
    }
    if (key !== 'lite_mode' && key !== 'sync_ask_account') {
      notifySettingChanged('settings');
    }
  }

  function clearBoolCache() {
    boolCache = {};
  }

  // --- Локальные списки с кэшем в памяти ---

  function isCardTv(card) {
    if (!card) return false;
    if (card.media_type === 'tv') return true;
    if (card.media_type === 'movie') return false;
    if (card.first_air_date || card.number_of_seasons) return true;
    if (card.release_date || card.title || card.original_title) return false;
    return !!(card.name || card.original_name);
  }

  function getCardKey(card) {
    if (!card || !card.id) return '';
    return (isCardTv(card) ? 'tv' : 'movie') + '_' + card.id;
  }

  function getCardTitle(card) {
    if (!card) return 'Без названия';
    return card.title || card.name || card.original_title || card.original_name || ('ID ' + card.id);
  }

  function normalizeTitle(str) {
    return String(str || '').trim().toLowerCase();
  }

  function extractTorrentInfoHash(str) {
    if (!str || typeof str !== 'string') return '';
    var m = str.match(/btih:([a-fA-F0-9]{40}|[a-zA-Z2-7]{32})/i);
    if (m && m[1]) return m[1].toLowerCase();
    var m2 = str.match(/[?&]link=([a-fA-F0-9]{40})/i);
    if (m2 && m2[1]) return m2[1].toLowerCase();
    var m3 = str.match(/^[a-fA-F0-9]{40}$/);
    if (m3) return str.toLowerCase();
    return '';
  }

  function isLocalNetworkUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return /^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i.test(url);
  }

  function buildPortableMagnet(hash, title) {
    if (!hash) return '';
    var m = 'magnet:?xt=urn:btih:' + hash;
    if (title) {
      try { m += '&dn=' + encodeURIComponent(String(title).slice(0, 120)); } catch (e) {}
    }
    return m;
  }

  function compactTorrent(el) {
    if (!el) return null;
    if (typeof el === 'string') {
      var strHash = extractTorrentInfoHash(el);
      var strMag = el.indexOf('magnet:') === 0 ? el : buildPortableMagnet(strHash, '');
      var strLink = (isLocalNetworkUrl(el) && strMag) ? '' : el;
      if (!strLink && !strMag && !strHash) return null;
      return { Link: strLink, MagnetUri: strMag, Hash: strHash };
    }
    if (typeof el !== 'object') return null;

    var title = el.Title || el.title || el.Name || el.name || '';
    var link = el.Link || el.link || el.url || '';
    var magnet = el.MagnetUri || el.magnet || '';
    var hash = extractTorrentInfoHash(el.Hash || el.hash || '') || extractTorrentInfoHash(magnet) || extractTorrentInfoHash(link);
    if (!magnet && hash) magnet = buildPortableMagnet(hash, title);
    if (isLocalNetworkUrl(link) && magnet) link = '';
    if (!link && !magnet && !hash) return null;

    return {
      Title: title,
      MagnetUri: magnet,
      Link: link,
      Hash: hash,
      Size: el.Size || el.size || '',
      Tracker: el.Tracker || el.tracker || '',
      PublishDate: el.PublishDate || '',
      _android: !!el._android,
      _season: Number(el._season || 0) || 0,
      _maxEp: Number(el._maxEp || 0) || 0
    };
  }

  function compactCard(card, torrent, slim) {
    if (!card || !card.id) return null;
    var isTv = isCardTv(card);
    var res = {
      id: card.id,
      media_type: isTv ? 'tv' : 'movie',
      source: 'tmdb',
      original_language: card.original_language || '',
      genre_ids: Array.isArray(card.genre_ids) ? card.genre_ids.slice(0, 8) : [],
      poster_path: card.poster_path || '',
      backdrop_path: card.backdrop_path || '',
      overview: slim ? '' : (card.overview || ''),
      vote_average: card.vote_average || 0
    };
    if (isTv) {
      res.name = card.name || card.title || '';
      res.original_name = card.original_name || card.original_title || res.name || ('tv_' + card.id);
      res.original_title = res.original_name;
      res.first_air_date = card.first_air_date || card.release_date || '';
      var wSeas = Number(card.watched_seasons || (card.last_episode_to_air && card.last_episode_to_air.season_number) || card.number_of_seasons || 0) || 0;
      var wEps = Number(card.watched_episodes || card.number_of_episodes || 0) || 0;
      var wAir = String(card.watched_last_air || (card.last_episode_to_air && card.last_episode_to_air.air_date) || card.last_air_date || '');
      var tvSt = String(card.tv_status || card.status || '');
      // Обязательно сохраняем number_of_seasons для сериалов, иначе Lampa считает торрент фильмом и ставит один хэш таймлайна на все серии
      res.number_of_seasons = wSeas > 0 ? wSeas : 1;
      if (Array.isArray(card.seasons) && card.seasons.length) {
        res.seasons = card.seasons.slice(0, 30).map(function (s) {
          return {
            season_number: Number(s && s.season_number) || 0,
            episode_count: Number(s && s.episode_count) || 0
          };
        });
      }
      if (wEps > 0) res.number_of_episodes = wEps;
      if (wSeas > 0) res.watched_seasons = wSeas;
      if (wEps > 0) res.watched_episodes = wEps;
      if (wAir) res.watched_last_air = wAir;
      if (tvSt) res.tv_status = tvSt;
      if (card._tvCheckedAt) res._tvCheckedAt = Number(card._tvCheckedAt) || 0;
      if (card._season_ep_count) res._season_ep_count = Number(card._season_ep_count) || 0;
      if (typeof card._is_ongoing === 'boolean') res._is_ongoing = card._is_ongoing;
    } else {
      res.title = card.title || card.name || '';
      res.original_title = card.original_title || card.original_name || '';
      res.release_date = card.release_date || card.first_air_date || '';
    }
    if (card._addedAt) res._addedAt = Number(card._addedAt) || 0;
    if (card._updatedAt) res._updatedAt = Number(card._updatedAt) || 0;
    if (card._watchedAt) res._watchedAt = Number(card._watchedAt) || 0;
    var cleanTorrent = compactTorrent(torrent || card._ru_torrent);
    if (cleanTorrent) res._ru_torrent = cleanTorrent;
    if (card._ru_torrents_by_tier && typeof card._ru_torrents_by_tier === 'object') {
      var tiersOut = {};
      for (var tk in card._ru_torrents_by_tier) {
        if (Object.prototype.hasOwnProperty.call(card._ru_torrents_by_tier, tk)) {
          var ct = compactTorrent(card._ru_torrents_by_tier[tk]);
          if (ct) tiersOut[tk] = ct;
        }
      }
      if (Object.keys(tiersOut).length) res._ru_torrents_by_tier = tiersOut;
    }
    return res;
  }

  function readStorageArray(key) {
    try {
      var val = Lampa.Storage.get(PLUGIN_ID + '_' + key, []);
      if (typeof val === 'string') val = JSON.parse(val);
      return Array.isArray(val) ? val : [];
    } catch (e) {
      logWarn('readStorageArray:' + key, e);
      return [];
    }
  }

  function writeStorageArray(key, arr) {
    try {
      Lampa.Storage.set(PLUGIN_ID + '_' + key, Array.isArray(arr) ? arr.slice() : []);
    } catch (e) {
      logWarn('writeStorageArray:' + key, e);
    }
  }

  function createCardListStore(storageKey) {
    var listMem = null;
    var mapMem = null;

    function rebuildMap() {
      var map = {};
      var arr = getList();
      for (var i = 0; i < arr.length; i++) {
        var k = getCardKey(arr[i]);
        if (k) map[k] = true;
      }
      mapMem = map;
      return map;
    }

    function getList() {
      if (!listMem) listMem = readStorageArray(storageKey);
      return listMem;
    }

    function invalidate() {
      listMem = null;
      mapMem = null;
    }

    function buildOrderSig(arr) {
      if (!Array.isArray(arr) || !arr.length) return '';
      var out = [];
      for (var i = 0; i < arr.length; i++) {
        var k = getCardKey(arr[i]);
        if (k) out.push(k);
      }
      return out.join(',');
    }

    function setList(arr) {
      var prevArr = listMem || readStorageArray(storageKey);
      var prevSig = buildOrderSig(prevArr);
      var copy = Array.isArray(arr) ? arr.slice() : [];
      var nextSig = buildOrderSig(copy);
      listMem = copy;
      rebuildMap();
      writeStorageArray(storageKey, copy);
      if (prevSig !== nextSig) listDataRev += 1;
      if (typeof scheduleMenuBadgeUpdate === 'function') scheduleMenuBadgeUpdate();
      if (!suppressSyncHooks && typeof scheduleSyncPush === 'function') scheduleSyncPush('list');
    }

    function getMap() {
      if (!mapMem) return rebuildMap();
      return mapMem;
    }

    function hasCard(card) {
      var key = getCardKey(card);
      return !!(key && getMap()[key]);
    }

    function removeCard(card) {
      if (!card || !card.id) return false;
      var key = getCardKey(card);
      var arr = getList();
      var filtered = filterOutCard(arr, card);
      if (filtered.length !== arr.length) {
        if (!suppressSyncHooks && key && typeof recordCardTombstone === 'function') {
          recordCardTombstone(storageKey, key);
        }
        setList(filtered);
        return true;
      }
      return false;
    }

    return {
      getList: getList,
      setList: setList,
      getMap: getMap,
      hasCard: hasCard,
      removeCard: removeCard,
      invalidate: invalidate
    };
  }

  var suppressSyncHooks = false;
  var watchedStore = createCardListStore('watched_list');
  var watchingStore = createCardListStore('watching_list');
  var favoritesStore = createCardListStore('favorites_list');
  var hiddenStore = createCardListStore('hidden_list');

  function isBest12mEnabled() {
    return getBool('best_12m_mode', false);
  }

  function setBest12mEnabled(val) {
    setBool('best_12m_mode', !!val);
    updateHeaderBest12mIcon();
  }

  function getWatchedList() { return watchedStore.getList(); }
  function setWatchedList(arr) { watchedStore.setList(arr); }
  function getWatchedMap() { return watchedStore.getMap(); }
  function isCardWatched(card) { return watchedStore.hasCard(card); }

  function getHiddenList() { return hiddenStore.getList(); }
  function setHiddenList(arr) { hiddenStore.setList(arr); }
  function getHiddenMap() { return hiddenStore.getMap(); }
  function isCardHidden(card) { return hiddenStore.hasCard(card); }

  function getWatchingList() { return watchingStore.getList(); }
  function setWatchingList(arr) { watchingStore.setList(arr); }
  function getWatchingMap() { return watchingStore.getMap(); }
  function isCardWatching(card) { return watchingStore.hasCard(card); }

  function getFavoritesList() {
    var list = favoritesStore.getList();
    if (!Array.isArray(list) || !list.length) return [];
    return list.filter(function (c) { return !isCardWatching(c); });
  }
  function setFavoritesList(arr) { favoritesStore.setList(arr); }
  function getFavoritesMap() { return favoritesStore.getMap(); }
  function isCardFavorite(card) { return favoritesStore.hasCard(card); }

  function repairCardList(list, slim) {
    var dirty = false;
    var seen = {};
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || !it.id) {
        dirty = true;
        continue;
      }
      var hasRelease = !!(it.release_date && String(it.release_date).trim());
      var hasFirstAir = !!(it.first_air_date && String(it.first_air_date).trim());
      var wasCorruptedMovie = (it.media_type === 'tv' && hasRelease && !hasFirstAir && !it.number_of_seasons);
      var hasMixedFields = (it.media_type === 'movie' && (it.name !== undefined || it.original_name !== undefined)) ||
        (it.media_type === 'tv' && (it.title !== undefined || it.original_title !== undefined));
      var needsSlim = slim && typeof it.overview === 'string' && it.overview.length > 0;

      var normalized = it;
      if (wasCorruptedMovie) {
        var fixed = Object.assign({}, it, { media_type: 'movie' });
        delete fixed.name;
        delete fixed.original_name;
        delete fixed.first_air_date;
        normalized = compactCard(fixed, it._ru_torrent, slim);
        dirty = true;
      } else if (hasMixedFields || needsSlim || !it.media_type || (it.media_type === 'tv' && !it.number_of_seasons)) {
        normalized = compactCard(it, it._ru_torrent, slim);
        dirty = true;
      }

      if (!normalized) {
        dirty = true;
        continue;
      }
      var k = getCardKey(normalized);
      if (k && !seen[k]) {
        seen[k] = true;
        out.push(normalized);
      } else {
        dirty = true;
      }
    }
    return { list: out, dirty: dirty };
  }

  function dedupeCollidingWatchingTorrents(list) {
    if (!Array.isArray(list) || list.length < 2) return { list: list, dirty: false };
    var seenHash = {};
    var dirty = false;
    var out = list.map(function (c) {
      if (!c || !c._ru_torrent) return c;
      var h = extractTorrentInfoHash(c._ru_torrent.Hash || '') ||
              extractTorrentInfoHash(c._ru_torrent.MagnetUri || '') ||
              extractTorrentInfoHash(c._ru_torrent.Link || '');
      if (!h) return c;
      var key = getCardKey(c);
      if (seenHash[h] && seenHash[h] !== key) {
        var copy = Object.assign({}, c);
        delete copy._ru_torrent;
        dirty = true;
        return copy;
      }
      seenHash[h] = key;
      return c;
    });
    return { list: out, dirty: dirty };
  }

  function repairStoredCardLists() {
    if (listsRepaired) return;
    listsRepaired = true;
    try {
      var wRes = repairCardList(getWatchingList(), false);
      var dDup = dedupeCollidingWatchingTorrents(wRes.list);
      if (wRes.dirty || dDup.dirty) setWatchingList(dDup.list);

      var dRes = repairCardList(getWatchedList(), true);
      if (dRes.dirty) setWatchedList(dRes.list);

      var fRes = repairCardList(getFavoritesList(), false);
      if (fRes.dirty) setFavoritesList(fRes.list);

      var hRes = repairCardList(getHiddenList(), true);
      if (hRes.dirty) setHiddenList(hRes.list);
    } catch (e) {
      logWarn('repairStoredCardLists', e);
    }
  }

  function filterOutCard(list, card) {
    var key = getCardKey(card);
    if (!key) return list;
    var filtered = list.filter(function (item) { return getCardKey(item) !== key; });
    if (filtered.length !== list.length) return filtered;

    // Страховка на случай повреждённого media_type из старых версий
    var targetId = String(card.id);
    var targetTitle = normalizeTitle(getCardTitle(card));
    return list.filter(function (item) {
      if (!item || String(item.id) !== targetId) return true;
      if (!targetTitle) return false;
      var itemTitle = normalizeTitle(getCardTitle(item));
      return itemTitle && itemTitle !== targetTitle;
    });
  }

  function removeFromWatching(card) {
    var r = watchingStore.removeCard(card);
    watchingRowDirty = true;
    if (r && typeof syncRecStatusFromLists === 'function') syncRecStatusFromLists(card);
    return r;
  }
  function removeFromWatched(card) { var r = watchedStore.removeCard(card); if (r && typeof syncRecStatusFromLists === 'function') syncRecStatusFromLists(card); return r; }
  function removeFromFavorites(card) { var r = favoritesStore.removeCard(card); if (r && typeof syncRecStatusFromLists === 'function') syncRecStatusFromLists(card); return r; }
  function removeFromHidden(card) { return hiddenStore.removeCard(card); }

  var sideToastTimer = null;
  var sideToastInterval = null;
  var sideToastEl = null;

  function dismissSideCountdownToast() {
    if (sideToastTimer) { clearTimeout(sideToastTimer); sideToastTimer = null; }
    if (sideToastInterval) { clearInterval(sideToastInterval); sideToastInterval = null; }
    if (sideToastEl) {
      var el = sideToastEl;
      sideToastEl = null;
      try {
        el.removeClass('is-open');
        setTimeout(function () { try { el.remove(); } catch (e) {} }, 280);
      } catch (e) {}
    }
  }

  function showSideCountdownToast(opts) {
    try {
      dismissSideCountdownToast();
      if (!opts) return;
      var sec = Math.max(1, Number(opts.seconds) || 4);
      var title = String(opts.title || '');
      var sub = String(opts.subtitle || '');
      var actLabel = String(opts.actionLabel || 'Отменить');
      var hasTimeoutAction = typeof opts.onTimeout === 'function';
      var done = false;
      var leftSec = sec;

      function stopTimers() {
        if (sideToastTimer) { clearTimeout(sideToastTimer); sideToastTimer = null; }
        if (sideToastInterval) { clearInterval(sideToastInterval); sideToastInterval = null; }
      }

      if (window.Lampa && Lampa.Select && typeof Lampa.Select.show === 'function') {
        var items = [
          {
            title: (hasTimeoutAction ? '☰ ' : '↩ ') + actLabel,
            subtitle: sub || (hasTimeoutAction ? 'Открыть выбор вручную' : 'Вернуть обратно'),
            act: 'action'
          },
          {
            title: hasTimeoutAction ? '▶ Запустить сейчас' : '✓ Готово',
            subtitle: hasTimeoutAction ? 'Не ждать таймер' : 'Закрыть окно',
            act: 'confirm'
          }
        ];
        Lampa.Select.show({
          title: title + ' (' + leftSec + 'с)',
          _ru_custom_select: true,
          items: items,
          onSelect: function (sel) {
            if (done) return;
            done = true;
            stopTimers();
            if (sel && sel.act === 'action') {
              if (typeof opts.onAction === 'function') opts.onAction();
              else if (typeof backToController === 'function') backToController('content');
            } else if (sel && sel.act === 'confirm' && hasTimeoutAction) {
              opts.onTimeout();
            } else {
              if (typeof backToController === 'function') backToController('content');
            }
          },
          onBack: function () {
            if (done) return;
            done = true;
            stopTimers();
            if (typeof backToController === 'function') backToController('content');
          }
        });

        sideToastInterval = setInterval(function () {
          if (done) { stopTimers(); return; }
          leftSec--;
          if (leftSec <= 0) {
            done = true;
            stopTimers();
            try { if (typeof closeSelectOnly === 'function') closeSelectOnly(); } catch (eCl) {}
            if (hasTimeoutAction) {
              opts.onTimeout();
            } else {
              if (typeof backToController === 'function') backToController('content');
            }
            return;
          }
          try {
            if (typeof window.$ === 'function') {
              $('.selectbox__title').text(title + ' (' + leftSec + 'с)');
            }
          } catch (eT) {}
        }, 1000);
        return;
      }

      if (typeof noty === 'function') noty(title + (sub ? (': ' + sub) : ''));
      if (hasTimeoutAction) {
        sideToastTimer = setTimeout(function () {
          if (done) return;
          done = true;
          opts.onTimeout();
        }, sec * 1000);
      }
    } catch (e) {
      logWarn('showSideCountdownToast', e);
    }
  }

  var lastHiddenCard = null;

  function toggleHidden(card) {
    watchingRowDirty = true;
    recordPendingInPlaceCard(card);
    var clean = compactCard(card, null, true);
    if (!clean) return false;
    var key = getCardKey(clean);
    if (!key) return false;

    if (isCardHidden(clean)) {
      removeFromHidden(clean);
      if (lastHiddenCard && getCardKey(lastHiddenCard) === key) lastHiddenCard = null;
      if (typeof scheduleMenuBadgeUpdate === 'function') scheduleMenuBadgeUpdate();
      if (typeof decorateVisibleCardBadges === 'function') setTimeout(decorateVisibleCardBadges, 100);
      noty('Возвращено из скрытых: ' + getCardTitle(clean));
      if (typeof syncRecStatusFromLists === 'function') syncRecStatusFromLists(clean);
      return false;
    } else {
      removeFromWatching(clean);
      removeFromFavorites(clean);
      clearTvUpdateFlag(key);
      clean._addedAt = Date.now();
      clean._updatedAt = clean._addedAt;
      if (typeof clearCardTombstone === 'function') clearCardTombstone('hidden_list', key);
      lastHiddenCard = clean;
      var list = filterOutCard(getHiddenList(), clean);
      list.unshift(clean);
      setHiddenList(list);
      if (typeof scheduleMenuBadgeUpdate === 'function') scheduleMenuBadgeUpdate();
      if (typeof decorateVisibleCardBadges === 'function') setTimeout(decorateVisibleCardBadges, 100);
      showSideCountdownToast({
        title: 'Скрыто (неинтересно)',
        subtitle: getCardTitle(clean),
        actionLabel: 'Отменить',
        seconds: 4,
        onAction: function () {
          removeFromHidden(clean);
          markInPlaceListEditComplete();
          if (typeof scheduleMenuBadgeUpdate === 'function') scheduleMenuBadgeUpdate();
          noty('Возвращено из скрытых: ' + getCardTitle(clean));
          setTimeout(function () { updateCardInPlaceOnPage(clean, 'toggle_hidden'); }, 40);
        }
      });
      return true;
    }
  }

  function addToWatching(card, torrent) {
    var key = getCardKey(card);
    if (!key) return;

    var existingList = getWatchingList();
    var existingTorrent = null;
    var existingTiers = null;
    for (var i = 0; i < existingList.length; i++) {
      if (getCardKey(existingList[i]) === key) {
        if (existingList[i]._ru_torrent) existingTorrent = existingList[i]._ru_torrent;
        if (existingList[i]._ru_torrents_by_tier) existingTiers = existingList[i]._ru_torrents_by_tier;
        break;
      }
    }

    var clean = compactCard(card, torrent || existingTorrent, false);
    if (!clean) return;
    if (existingTiers) {
      clean._ru_torrents_by_tier = Object.assign({}, existingTiers, clean._ru_torrents_by_tier || {});
    }
    if (torrent && typeof saveDeviceTorrentForCard === 'function') {
      saveDeviceTorrentForCard(clean, torrent);
    }

    var hadInOther = isCardWatched(clean) || isCardHidden(clean) || isCardFavorite(clean);
    var wasAlreadyFirst = !hadInOther && existingList.length > 0 && getCardKey(existingList[0]) === key;
    removeFromWatched(clean);
    removeFromHidden(clean);
    removeFromFavorites(clean);
    var nowTs = Date.now();
    clean._addedAt = nowTs;
    clean._updatedAt = nowTs;
    if (typeof clearCardTombstone === 'function') clearCardTombstone('watching_list', key);

    var list = filterOutCard(existingList, clean);
    list.unshift(clean);
    if (list.length > 30) list = list.slice(0, 30);
    setWatchingList(list);
    if (!wasAlreadyFirst) {
      watchingRowDirty = true;
    }
    return !wasAlreadyFirst;
  }

  function toggleWatching(card) {
    var clean = compactCard(card, null, false);
    if (!clean) return false;
    recordPendingInPlaceCard(clean);

    if (isCardWatching(clean)) {
      removeFromWatching(clean);
      noty('Убрано из «Смотрю сейчас»: ' + getCardTitle(clean));
      return false;
    } else {
      addToWatching(clean, null);
      noty('Добавлено в «Смотрю сейчас»: ' + getCardTitle(clean));
      return true;
    }
  }

  function toggleWatched(card) {
    watchingRowDirty = true;
    recordPendingInPlaceCard(card);
    var clean = compactCard(card, null, true);
    if (!clean) return false;
    var key = getCardKey(clean);
    if (!key) return false;

    if (isCardWatched(clean)) {
      removeFromWatched(clean);
      noty('Убрано из просмотренного: ' + getCardTitle(clean));
      return false;
    } else {
      removeFromWatching(clean);
      removeFromHidden(clean);
      clearTvUpdateFlag(key);
      if (getBool('auto_unfav_on_watched', false)) {
        removeFromFavorites(clean);
      }
      var nowTs = Date.now();
      clean._watchedAt = nowTs;
      clean._addedAt = nowTs;
      clean._updatedAt = nowTs;
      if (typeof clearCardTombstone === 'function') clearCardTombstone('watched_list', key);
      var list = filterOutCard(getWatchedList(), clean);
      list.unshift(clean);
      setWatchedList(list);
      if (clean.media_type === 'tv' && !clean.watched_seasons) {
        hydrateWatchedTvMeta(clean.id);
      }
      if (typeof decorateVisibleCardBadges === 'function') setTimeout(decorateVisibleCardBadges, 120);
      noty('Отмечено как просмотренное: ' + getCardTitle(clean));
      return true;
    }
  }

  // --- Отслеживание новых сезонов и серий у просмотренных сериалов (Вариант А) ---

  var tvUpdatesMem = null;
  var tvCheckRunning = false;

  function getNextEpMap() {
    try {
      var raw = Lampa.Storage.get(PLUGIN_ID + '_tv_next_ep', {});
      return (raw && typeof raw === 'object') ? raw : {};
    } catch (e) { return {}; }
  }

  function setNextEpMap(map) {
    try { Lampa.Storage.set(PLUGIN_ID + '_tv_next_ep', map || {}); } catch (e) {}
  }

  function formatShortRuDate(dateStr) {
    if (!dateStr || dateStr.length < 10) return '';
    var today = formatToday();
    if (dateStr === today) return 'СЕГОДНЯ';
    if (dateStr === formatDateOffset(1)) return 'ЗАВТРА';
    var months = ['ЯНВ', 'ФЕВ', 'МАР', 'АПР', 'МАЙ', 'ИЮН', 'ИЮЛ', 'АВГ', 'СЕН', 'ОКТ', 'НОЯ', 'ДЕК'];
    var m = parseInt(dateStr.slice(5, 7), 10) - 1;
    var d = parseInt(dateStr.slice(8, 10), 10);
    if (isNaN(m) || isNaN(d) || !months[m]) return '';
    return 'СЕРИЯ ' + d + ' ' + months[m];
  }

  function isTrackOngoingEpisodesEnabled() {
    return getBool('track_ongoing_episodes', true);
  }

  function getSavedTorrentMaxEp(card) {
    if (!card || !card._ru_torrent) return { season: 0, maxEp: 0 };
    var t = card._ru_torrent;
    var s = Number(t._season || 0) || 0;
    var m = Number(t._maxEp || 0) || 0;
    if (m > 0) return { season: s, maxEp: m };
    try {
      if (typeof parseTorrentMeta === 'function' && t.Title) {
        var meta = parseTorrentMeta(t, card, true);
        if (meta) {
          if (!s && meta.seasons && meta.seasons.length === 1) s = meta.seasons[0];
          if (meta.epGot > 0) m = meta.epGot;
        }
      }
    } catch (e) {}
    return { season: s, maxEp: m };
  }

  function updateWatchingTorrentEpBounds(card, season, maxEp) {
    try {
      if (!card || !card.id || !isCardTv(card) || !maxEp || maxEp <= 0) return;
      var key = getCardKey(card);
      if (!key) return;
      var list = getWatchingList();
      var changed = false;
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        if (it && getCardKey(it) === key && it._ru_torrent) {
          var prevMax = Number(it._ru_torrent._maxEp || 0) || 0;
          var prevS = Number(it._ru_torrent._season || 0) || 0;
          if (maxEp !== prevMax || (season > 0 && season !== prevS)) {
            it._ru_torrent._maxEp = maxEp;
            if (season > 0) it._ru_torrent._season = season;
            changed = true;
          }
          break;
        }
      }
      if (changed) {
        setWatchingList(list);
        if (typeof decorateVisibleCardBadges === 'function') setTimeout(decorateVisibleCardBadges, 120);
      }
    } catch (e) {}
  }

  function getOngoingNewEpisodeState(card) {
    try {
      if (!card || !card.id || !isCardTv(card) || !isTrackOngoingEpisodesEnabled()) return null;
      var key = getCardKey(card);
      if (!key) return null;
      var map = getNextEpMap();
      var epInfo = map[key];
      if (!epInfo || !epInfo.airedEp || epInfo.airedEp <= 0) return null;
      var today = getTodayIsoDate();
      if (epInfo.airedDate && epInfo.airedDate > today) return null;

      var prog = typeof resolveWatchingCardProgress === 'function' ? resolveWatchingCardProgress(card) : null;
      if (!prog || !prog.isTv) return null;

      // Вариант 6Б: плашка и автоподбор нового торрента срабатывают ТОЛЬКО когда пользователь досмотрел последнюю доступную серию в текущем торренте
      if (!prog.isNext) return null;

      var tBounds = getSavedTorrentMaxEp(card);
      var curMaxEp = tBounds.maxEp || 0;
      var curSeason = tBounds.season || prog.lastSeason || epInfo.airedSeason || 1;
      var lastWatchedEp = prog.lastEp || 0;

      // Если в текущем торренте известно число серий — проверяем, что досмотрена именно последняя доступная
      var ceilingEp = curMaxEp > 0 ? curMaxEp : lastWatchedEp;
      if (ceilingEp <= 0) return null;
      if (curMaxEp > 0 && lastWatchedEp < curMaxEp) return null;
      if (epInfo.airedSeason !== curSeason) return null;
      if (epInfo.airedEp <= ceilingEp) return null;

      var nextEp = ceilingEp + 1;
      var label = epInfo.airedEp > nextEp
        ? ('Новые: ' + nextEp + '–' + epInfo.airedEp + ' серии')
        : ('Новая: ' + nextEp + ' серия');

      return {
        hasNew: true,
        season: curSeason,
        nextEp: nextEp,
        airedEp: epInfo.airedEp,
        label: label
      };
    } catch (e) {
      return null;
    }
  }

  function checkWatchingNextEpisodes(force) {
    try {
      if (!isTrackOngoingEpisodesEnabled()) return;
      var lastTs = Number(Lampa.Storage.get(PLUGIN_ID + '_tv_next_ep_ts', 0)) || 0;
      if (!force && Date.now() - lastTs < 12 * 60 * 60 * 1000) return;
      var watchingAll = getWatchingList();
      var watching = watchingAll.filter(function (c) {
        if (!c || !isCardTv(c) || !c.id) return false;
        // Пропускаем завершённые и закрытые сериалы
        if (c.tv_status === 'Ended' || c.tv_status === 'Canceled') return false;
        // Пропускаем, если сезон уже полностью есть в сохранённом торренте и не онгоинг
        var tb = getSavedTorrentMaxEp(c);
        if (tb.maxEp > 0 && Number(c._season_ep_count || 0) > 0 && tb.maxEp >= Number(c._season_ep_count) && !c._is_ongoing) {
          return false;
        }
        return true;
      }).slice(0, 15);
      if (!watching.length) return;
      Lampa.Storage.set(PLUGIN_ID + '_tv_next_ep_ts', Date.now());
      var map = getNextEpMap();
      var today = formatToday();
      var todayIso = getTodayIsoDate();
      var idx = 0;
      var listDirty = false;
      function step() {
        if (idx >= watching.length) {
          setNextEpMap(map);
          if (listDirty) setWatchingList(watchingAll);
          if (typeof decorateVisibleCardBadges === 'function') setTimeout(decorateVisibleCardBadges, 120);
          return;
        }
        var c = watching[idx++];
        var key = getCardKey(c);
        fetchTmdbEndpoint('tv/' + c.id, {}, function (info) {
          if (info && typeof info === 'object') {
            var status = String(info.status || '');
            var ne = info.next_episode_to_air || null;
            var le = info.last_episode_to_air || null;
            var airedSeason = (le && Number(le.season_number) > 0) ? Number(le.season_number) : (Number(info.number_of_seasons) || 1);
            var airedEp = (le && Number(le.episode_number) > 0) ? Number(le.episode_number) : 0;
            var airedDate = String((le && le.air_date) || info.last_air_date || '');
            var seasonTotal = 0;
            if (Array.isArray(info.seasons)) {
              for (var si = 0; si < info.seasons.length; si++) {
                if (info.seasons[si] && Number(info.seasons[si].season_number) === airedSeason) {
                  seasonTotal = Number(info.seasons[si].episode_count) || 0;
                  break;
                }
              }
            }
            if (status && c.tv_status !== status) { c.tv_status = status; listDirty = true; }
            if (seasonTotal > 0 && c._season_ep_count !== seasonTotal) { c._season_ep_count = seasonTotal; listDirty = true; }
            var isOngoing = !!(ne && ne.air_date && ne.air_date >= todayIso);
            if (!!c._is_ongoing !== isOngoing) { c._is_ongoing = isOngoing; listDirty = true; }

            var entry = {};
            if (ne && ne.air_date && ne.air_date >= today) {
              var lbl = formatShortRuDate(ne.air_date);
              if (lbl) {
                entry.date = ne.air_date;
                entry.label = lbl;
              }
            }
            if (airedEp > 0) {
              entry.airedSeason = airedSeason;
              entry.airedEp = airedEp;
              entry.airedDate = airedDate;
              entry.seasonTotal = seasonTotal;
              entry.status = status;
            }
            if (Object.keys(entry).length) map[key] = entry;
            else if (map[key]) delete map[key];
          }
          setTimeout(step, 350);
        }, function () { setTimeout(step, 350); });
      }
      step();
    } catch (e) {}
  }

  function getTvUpdatesMap() {
    if (tvUpdatesMem) return tvUpdatesMem;
    try {
      var raw = Lampa.Storage.get(PLUGIN_ID + '_tv_updates', {});
      if (typeof raw === 'string') raw = JSON.parse(raw);
      tvUpdatesMem = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    } catch (e) {
      tvUpdatesMem = {};
    }
    return tvUpdatesMem;
  }

  function saveTvUpdatesMap(map) {
    tvUpdatesMem = map || {};
    try {
      Lampa.Storage.set(PLUGIN_ID + '_tv_updates', tvUpdatesMem);
    } catch (e) {}
  }

  function setTvUpdateFlag(key, info) {
    if (!key) return;
    var map = getTvUpdatesMap();
    map[key] = info;
    saveTvUpdatesMap(map);
  }

  function clearTvUpdateFlag(key) {
    if (!key) return;
    var map = getTvUpdatesMap();
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      delete map[key];
      saveTvUpdatesMap(map);
    }
  }

  function getTodayIsoDate() {
    var d = new Date();
    var m = String(d.getMonth() + 1);
    var day = String(d.getDate());
    return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
  }

  function tsToIsoDate(ts) {
    if (!ts) return '';
    try {
      var d = new Date(Number(ts));
      if (isNaN(d.getTime())) return '';
      var m = String(d.getMonth() + 1);
      var day = String(d.getDate());
      return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
    } catch (e) { return ''; }
  }

  function hydrateWatchedTvMeta(tvId) {
    try {
      if (!tvId || !window.Lampa || !Lampa.Api || !Lampa.Api.sources || !Lampa.Api.sources.tmdb || typeof Lampa.Api.sources.tmdb.get !== 'function') return;
      Lampa.Api.sources.tmdb.get('tv/' + tvId, {}, function (details) {
        try {
          if (!details || typeof details !== 'object') return;
          var list = getWatchedList();
          var changed = false;
          for (var i = 0; i < list.length; i++) {
            var it = list[i];
            if (it && it.media_type === 'tv' && String(it.id) === String(tvId)) {
              var lastEp = details.last_episode_to_air || null;
              var seas = (lastEp && Number(lastEp.season_number) > 0) ? Number(lastEp.season_number) : (Number(details.number_of_seasons) || 1);
              it.watched_seasons = seas;
              it.watched_episodes = Number(details.number_of_episodes) || 0;
              it.watched_last_air = String((lastEp && lastEp.air_date) || details.last_air_date || '');
              it.tv_status = String(details.status || '');
              it._tvCheckedAt = Date.now();
              changed = true;
              break;
            }
          }
          if (changed) setWatchedList(list);
        } catch (err) {}
      }, function () {});
    } catch (e) {}
  }

  function evaluateTvUpdate(item, details, todayStr) {
    if (!item || !details || typeof details !== 'object') return { action: 'none' };
    var lastEp = details.last_episode_to_air || null;
    var airedSeason = (lastEp && Number(lastEp.season_number) > 0)
      ? Number(lastEp.season_number)
      : (Number(details.number_of_seasons) || 1);
    var airedEpisodes = Number(details.number_of_episodes) || 0;
    var airedDate = String((lastEp && lastEp.air_date) || details.last_air_date || '');
    var status = String(details.status || '');
    var hasAired = !!(airedDate && airedDate <= todayStr);

    var baseSeasons = Number(item.watched_seasons || 0) || 0;
    var baseEpisodes = Number(item.watched_episodes || 0) || 0;
    var baseAir = String(item.watched_last_air || '');

    if (baseSeasons > 0) {
      if (hasAired) {
        if (airedSeason > baseSeasons) {
          return {
            action: 'update',
            info: {
              type: 'season',
              season: airedSeason,
              episodes: airedEpisodes,
              label: airedSeason + ' СЕЗОН',
              detectedAt: Date.now()
            }
          };
        }
        if ((baseEpisodes > 0 && airedEpisodes > baseEpisodes) || (baseAir && airedDate > baseAir)) {
          return {
            action: 'update',
            info: {
              type: 'episode',
              season: airedSeason,
              episodes: airedEpisodes,
              label: '+ СЕРИЯ',
              detectedAt: Date.now()
            }
          };
        }
      }
      return {
        action: 'baseline',
        meta: {
          watched_seasons: baseSeasons,
          watched_episodes: baseEpisodes || airedEpisodes,
          watched_last_air: baseAir || airedDate,
          tv_status: status
        }
      };
    }

    // Для старых записей (отмеченных до v62): сравниваем дату последней вышедшей серии с датой отметки
    var watchedDateStr = tsToIsoDate(item._watchedAt || item._addedAt || item._updatedAt);
    if (hasAired && watchedDateStr && airedDate > watchedDateStr) {
      var isNewSeason = airedSeason > 1 && (!lastEp || Number(lastEp.episode_number || 1) <= 3);
      return {
        action: 'update',
        info: {
          type: isNewSeason ? 'season' : 'episode',
          season: airedSeason,
          episodes: airedEpisodes,
          label: isNewSeason ? (airedSeason + ' СЕЗОН') : '+ СЕРИЯ',
          detectedAt: Date.now()
        }
      };
    }

    return {
      action: 'baseline',
      meta: {
        watched_seasons: airedSeason,
        watched_episodes: airedEpisodes,
        watched_last_air: airedDate,
        tv_status: status
      }
    };
  }

  function checkWatchedSeriesForUpdates(force) {
    try {
      if (tvCheckRunning) return;
      if (!window.Lampa || !Lampa.Api || !Lampa.Api.sources || !Lampa.Api.sources.tmdb || typeof Lampa.Api.sources.tmdb.get !== 'function') return;

      var now = Date.now();
      var COOLDOWN_MS = 12 * 60 * 60 * 1000; // 12 часов
      var lastRun = Number(Lampa.Storage.get(PLUGIN_ID + '_tv_check_last_at', 0)) || 0;
      if (!force && lastRun && (now - lastRun < COOLDOWN_MS)) return;

      var list = getWatchedList();
      var candidates = [];
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        if (!it || it.media_type !== 'tv' || !it.id) continue;
        if (it.tv_status === 'Ended' || it.tv_status === 'Canceled') continue;
        if (!force && it._tvCheckedAt && (now - Number(it._tvCheckedAt) < COOLDOWN_MS)) continue;
        candidates.push(it);
        if (candidates.length >= 25) break;
      }

      try { Lampa.Storage.set(PLUGIN_ID + '_tv_check_last_at', now); } catch (e) {}
      if (!candidates.length) return;

      tvCheckRunning = true;
      var todayStr = getTodayIsoDate();
      var idx = 0;
      var anyReturned = false;
      var anyMetaChanged = false;

      function next() {
        if (idx >= candidates.length) {
          tvCheckRunning = false;
          if (anyMetaChanged) {
            setWatchedList(getWatchedList());
          }
          if (anyReturned) {
            if (typeof scheduleMenuBadgeUpdate === 'function') scheduleMenuBadgeUpdate();
            if (typeof decorateVisibleCardBadges === 'function') setTimeout(decorateVisibleCardBadges, 150);
          }
          return;
        }

        var item = candidates[idx++];
        Lampa.Api.sources.tmdb.get('tv/' + item.id, {}, function (details) {
          try {
            var res = evaluateTvUpdate(item, details, todayStr);
            if (res.action === 'update') {
              var key = getCardKey(item);
              removeFromWatched(item);
              setTvUpdateFlag(key, res.info);
              if (getBool('auto_watch_new_seasons', true)) {
                var cardForWatch = Object.assign({}, item);
                if (details && details.poster_path) cardForWatch.poster_path = details.poster_path;
                if (details && details.backdrop_path) cardForWatch.backdrop_path = details.backdrop_path;
                if (details && details.vote_average) cardForWatch.vote_average = details.vote_average;
                if (details && details.name) cardForWatch.name = details.name;
                addToWatching(cardForWatch, null);
              }
              anyReturned = true;
            } else if (res.action === 'baseline' && res.meta) {
              var curList = getWatchedList();
              for (var j = 0; j < curList.length; j++) {
                if (curList[j] && curList[j].media_type === 'tv' && String(curList[j].id) === String(item.id)) {
                  curList[j].watched_seasons = res.meta.watched_seasons;
                  curList[j].watched_episodes = res.meta.watched_episodes;
                  curList[j].watched_last_air = res.meta.watched_last_air;
                  curList[j].tv_status = res.meta.tv_status;
                  curList[j]._tvCheckedAt = Date.now();
                  anyMetaChanged = true;
                  break;
                }
              }
            }
          } catch (err) {}
          setTimeout(next, 450);
        }, function () {
          setTimeout(next, 450);
        });
      }

      next();
    } catch (e) {
      tvCheckRunning = false;
      logWarn('checkWatchedSeriesForUpdates', e);
    }
  }

  function getFavoritesSort() {
    try {
      var val = Lampa.Storage.get(PLUGIN_ID + '_favorites_sort', 'added');
      if (val === 'rating' || val === 'year') return val;
    } catch (e) {}
    return 'added';
  }

  function setFavoritesSort(val) {
    try {
      Lampa.Storage.set(PLUGIN_ID + '_favorites_sort', val);
    notifySettingChanged('settings');
    } catch (e) {}
  }

  function getFavoritesSortLabel(val) {
    if (val === 'rating') return 'По рейтингу TMDB';
    if (val === 'year') return 'По году выхода';
    return 'По дате добавления';
  }

  function getCardYearNum(card) {
    var d = (card && (card.release_date || card.first_air_date)) || '';
    var y = parseInt(String(d).slice(0, 4), 10);
    return isNaN(y) ? 0 : y;
  }

  function getFilteredSortedFavorites(filterType) {
    var list = getFavoritesList().slice();
    if (filterType === 'movie') {
      list = list.filter(function (it) { return it && !isCardTv(it); });
    } else if (filterType === 'tv') {
      list = list.filter(function (it) { return it && isCardTv(it); });
    }
    var sort = getFavoritesSort();
    if (sort === 'rating') {
      list.sort(function (a, b) {
        return (parseFloat(b && b.vote_average) || 0) - (parseFloat(a && a.vote_average) || 0);
      });
    } else if (sort === 'year') {
      list.sort(function (a, b) {
        return getCardYearNum(b) - getCardYearNum(a);
      });
    }
    return list;
  }

  function getListSort(listName) {
    try {
      var val = Lampa.Storage.get(PLUGIN_ID + '_' + listName + '_sort', 'added');
      if (val === 'rating' || val === 'year') return val;
    } catch (e) {}
    return 'added';
  }

  function setListSort(listName, val) {
    try {
      Lampa.Storage.set(PLUGIN_ID + '_' + listName + '_sort', val);
    } catch (e) {}
  }

  function getFilteredSortedList(listName, filterType) {
    var raw = listName === 'hidden' ? getHiddenList() : getWatchedList();
    var list = raw.slice();
    if (filterType === 'movie') {
      list = list.filter(function (it) { return it && !isCardTv(it); });
    } else if (filterType === 'tv') {
      list = list.filter(function (it) { return it && isCardTv(it); });
    }
    var sort = getListSort(listName);
    if (sort === 'rating') {
      list.sort(function (a, b) {
        return (parseFloat(b && b.vote_average) || 0) - (parseFloat(a && a.vote_average) || 0);
      });
    } else if (sort === 'year') {
      list.sort(function (a, b) {
        return getCardYearNum(b) - getCardYearNum(a);
      });
    }
    return list;
  }

  function toggleFavorite(card) {
    watchingRowDirty = true;
    recordPendingInPlaceCard(card);
    var clean = compactCard(card, null, false);
    if (!clean) return false;
    var key = getCardKey(clean);
    if (!key) return false;

    if (isCardFavorite(clean)) {
      removeFromFavorites(clean);
      noty('Убрано из избранного: ' + getCardTitle(clean));
      return false;
    } else {
      removeFromHidden(clean);
      var nowTs = Date.now();
      clean._addedAt = nowTs;
      clean._updatedAt = nowTs;
      if (typeof clearCardTombstone === 'function') clearCardTombstone('favorites_list', key);
      var list = filterOutCard(getFavoritesList(), clean);
      list.unshift(clean);
      setFavoritesList(list);
      noty('Добавлено в избранное: ' + getCardTitle(clean));
      return true;
    }
  }

  var activeTorrentSessionCard = null;
  var activeTorrentSessionAt = 0;

  function openSavedTorrent(torrent, card, opts) {
    try {
      if (!torrent) return false;
      var autoPlayEp = !!(opts && opts.autoPlayEpisode);
      var explicitSeason = Number(opts && opts.autoPlaySeason) || 0;
      var explicitEp = Number(opts && opts.autoPlayEpisodeNum) || 0;
      if (typeof applyCardProgressBridgeBeforePlay === 'function') {
        applyCardProgressBridgeBeforePlay(card, torrent, explicitSeason, explicitEp);
      }
      lastOpenedCard = card;
      activeTorrentSessionCard = card || null;
      activeTorrentSessionAt = Date.now();
      if (card && torrent && !(opts && opts.skipDeviceCache) && typeof saveDeviceLocalTorrentForCard === 'function') {
        try { saveDeviceLocalTorrentForCard(card, torrent, { manualPick: !(opts && opts.autoMatched) }); } catch (eDevSave) {}
      }
      var tObj = Object.assign({}, torrent);
      var h = extractTorrentInfoHash(tObj.Hash || '') || extractTorrentInfoHash(tObj.MagnetUri || '') || extractTorrentInfoHash(tObj.Link || '');
      if (h) {
        tObj.Hash = h;
        if (!tObj.MagnetUri) tObj.MagnetUri = buildPortableMagnet(h, tObj.Title || getCardTitle(card));
      }
      if (tObj.MagnetUri && (!tObj.Link || isLocalNetworkUrl(tObj.Link))) {
        tObj.Link = tObj.MagnetUri;
      }

      var isAndroidDevice = !!(window.Lampa && Lampa.Platform && typeof Lampa.Platform.is === 'function' && Lampa.Platform.is('android'));
      if (tObj._android && isAndroidDevice && window.Lampa && Lampa.Android && typeof Lampa.Android.openTorrent === 'function') {
        Lampa.Android.openTorrent(tObj.MagnetUri || tObj.Link);
        return true;
      }
      var safeCard = card ? Object.assign({}, card) : card;
      if (safeCard && isCardTv(safeCard)) {
        safeCard.number_of_seasons = Number(safeCard.number_of_seasons || safeCard.watched_seasons || 1) || 1;
        safeCard.name = safeCard.name || safeCard.title || safeCard.original_name || '';
        safeCard.original_name = safeCard.original_name || safeCard.original_title || safeCard.name || ('tv_' + safeCard.id);
        // Lampa torrent.js хэширует [season, episode, movie.original_title] — без original_title все сериалы получают один общий хэш "19"!
        safeCard.original_title = safeCard.original_name;
        if (!Array.isArray(safeCard.seasons) || !safeCard.seasons.length) {
          safeCard.seasons = [];
          for (var si = 1; si <= Math.min(safeCard.number_of_seasons, 20); si++) {
            safeCard.seasons.push({ season_number: si, episode_count: 1 });
          }
        }
        delete safeCard.title;
      } else if (safeCard) {
        safeCard.title = safeCard.title || safeCard.name || safeCard.original_title || '';
        safeCard.original_title = safeCard.original_title || safeCard.title || ('movie_' + safeCard.id);
      }
      function armAutoPlayEpisodeIfNeeded() {
        pendingAutoPlayEpisodeTarget = null;
        pendingAutoPlayEpisodeGen = -1;
        pendingAutoPlayEpisodeArmed = false;
        pendingAutoPlayMovieArmed = false;
        pendingAutoPlayMovieGen = -1;
        if (!autoPlayEp || !safeCard) return;
        if (!isCardTv(safeCard)) {
          // Для отдельного фильма из «Смотрю сейчас» — мгновенный запуск видеофайла с сохранённого тайминга без ожидания списка файлов
          pendingAutoPlayMovieArmed = true;
          return;
        }
        if (!isAutoPlayWatchingEpisodeEnabled()) return;
        var target = null;
        if (explicitEp > 0) {
          var sNum = explicitSeason > 0 ? explicitSeason : 1;
          var oName = safeCard.original_name || safeCard.name || ('tv_' + safeCard.id);
          var eHash = (window.Lampa && Lampa.Utils && typeof Lampa.Utils.hash === 'function')
            ? String(Lampa.Utils.hash([sNum, explicitEp, oName].join('')))
            : '';
          target = {
            hash: eHash,
            season: sNum,
            episode: explicitEp,
            isNext: true,
            label: 'Запускаю новую серию: S' + pad2Num(sNum) + 'E' + pad2Num(explicitEp)
          };
        } else {
          target = resolveTargetEpisodeForAutoPlay(safeCard);
        }
        if (target && (target.hash || target.episode > 0)) {
          pendingAutoPlayEpisodeTarget = target;
          pendingAutoPlayEpisodeArmed = true;
        }
      }

      function tryDirectTorrserverMoviePlay(onFallback) {
        try {
          if (!autoPlayEp || !safeCard || isCardTv(safeCard)) { onFallback(); return; }
          if (!window.Lampa || !Lampa.Player || typeof Lampa.Player.play !== 'function') { onFallback(); return; }
          var tHash = String(tObj.Hash || h || '').trim();
          var tsBase = String(getActiveTorrserverUrl() || '').trim().replace(/\/+$/, '');
          if (!tHash || !tsBase || !/^https?:\/\//i.test(tsBase)) { onFallback(); return; }

          var done = false;
          function fallbackOnce() {
            if (done) return;
            done = true;
            onFallback();
          }

          var xhr = new XMLHttpRequest();
          xhr.open('POST', tsBase + '/torrents', true);
          xhr.timeout = 650;
          xhr.setRequestHeader('Content-Type', 'application/json');
          xhr.onload = function () {
            if (done) return;
            try {
              if (xhr.status < 200 || xhr.status >= 300) { fallbackOnce(); return; }
              var resp = JSON.parse(xhr.responseText || '{}');
              var files = Array.isArray(resp.file_stats) ? resp.file_stats : [];
              if (!files.length && resp && typeof resp.data === 'string') {
                try {
                  var parsedData = JSON.parse(resp.data);
                  if (parsedData && parsedData.TorrServer && Array.isArray(parsedData.TorrServer.Files)) {
                    files = parsedData.TorrServer.Files;
                  }
                } catch (eD) {}
              }
              var videoRe = /\.(mkv|mp4|avi|mov|m4v|ts|m2ts|webm|mpg|mpeg)$/i;
              var vids = files.filter(function (f) {
                var p = String((f && (f.path || f.Path)) || '');
                if (!videoRe.test(p)) return false;
                var lp = p.toLowerCase();
                return lp.indexOf('sample') === -1 && lp.indexOf('trailer') === -1;
              });
              if (!vids.length) vids = files.filter(function (f) { return f && (f.path || f.Path); });
              if (!vids.length) { fallbackOnce(); return; }

              vids.sort(function (a, b) {
                return (Number(b.length || b.Length || 0) || 0) - (Number(a.length || a.Length || 0) || 0);
              });
              var bestFile = vids[0];
              var fileId = Number(bestFile.id != null ? bestFile.id : bestFile.Id) || 1;
              var rawPath = String(bestFile.path || bestFile.Path || 'video.mkv');
              var fileName = rawPath.split('/').pop() || 'video.mkv';
              var streamUrl = tsBase + '/stream/' + encodeURIComponent(fileName) + '?link=' + encodeURIComponent(tHash) + '&index=' + fileId + '&play';

              var tlKey = safeCard.original_title || safeCard.title || fileName;
              var tlHash = (Lampa.Utils && typeof Lampa.Utils.hash === 'function') ? String(Lampa.Utils.hash(tlKey)) : '';
              var tlObj = (Lampa.Timeline && typeof Lampa.Timeline.view === 'function' && tlHash) ? Lampa.Timeline.view(tlHash) : null;
              if ((!tlObj || !tlObj.time) && Lampa.Utils && typeof Lampa.Utils.hash === 'function' && Lampa.Timeline && typeof Lampa.Timeline.view === 'function') {
                var altHash = String(Lampa.Utils.hash(fileName));
                var altTl = Lampa.Timeline.view(altHash);
                if (altTl && altTl.time > 0) tlObj = altTl;
              }

              var playObj = {
                title: safeCard.title || fileName,
                url: streamUrl,
                timeline: tlObj || undefined,
                torrent_hash: tHash
              };
              done = true;
              lastTorrserverAliveAt = Date.now();
              if (Lampa.Player.playlist) Lampa.Player.playlist([playObj]);
              Lampa.Player.play(playObj);
              markCardAsWatching(safeCard, tObj);
            } catch (eParse) {
              fallbackOnce();
            }
          };
          xhr.onerror = fallbackOnce;
          xhr.ontimeout = fallbackOnce;
          xhr.send(JSON.stringify({ action: 'get', hash: tHash }));
        } catch (eDir) {
          onFallback();
        }
      }

      function invokeTorrentLaunch(fnName) {
        ensureTorrserverReadyThen(function () {
          tryDirectTorrserverMoviePlay(function () {
            armAutoPlayEpisodeIfNeeded();
            var fnRef = Lampa.Torrent[fnName];
            if (!fnRef._ruWrapped) {
              singleFileAutoPlayGen += 1;
              if (pendingAutoPlayEpisodeArmed) {
                pendingAutoPlayEpisodeGen = singleFileAutoPlayGen;
                pendingAutoPlayEpisodeArmed = false;
              }
              if (pendingAutoPlayMovieArmed) {
                pendingAutoPlayMovieGen = singleFileAutoPlayGen;
                pendingAutoPlayMovieArmed = false;
              }
            }
            fnRef.call(Lampa.Torrent, tObj, safeCard);
          });
        });
      }

      if (window.Lampa && Lampa.Torrent) {
        if (typeof Lampa.Torrent.start === 'function') {
          invokeTorrentLaunch('start');
          return true;
        }
        if (typeof Lampa.Torrent.open === 'function') {
          invokeTorrentLaunch('open');
          return true;
        }
      }
    } catch (e) {
      logWarn('openSavedTorrent', e);
    }
    return false;
  }

  function openCardFullForced(card) {
    try {
      Lampa.Activity.push({
        url: '',
        component: 'full',
        id: card.id,
        method: isCardTv(card) ? 'tv' : 'movie',
        card: card,
        source: 'tmdb',
        _ru_force_full: true
      });
    } catch (e) {
      logWarn('openCardFullForced', e);
    }
  }

  function openTorrentSearchForCard(card) {
    try {
      if (!card) return;
      if (card.id) lastOpenedCard = card;
      var mainTitle = card.title || card.name || '';
      var origTitle = card.original_title || card.original_name || mainTitle;
      Lampa.Activity.push({
        url: '',
        title: 'Торренты',
        component: 'torrents',
        search: mainTitle,
        search_one: mainTitle,
        search_two: origTitle,
        movie: card,
        page: 1
      });
    } catch (e) {
      logWarn('openTorrentSearchForCard', e);
    }
  }

  // --- Полноэкранный источник («Смотрю сейчас», «Просмотрено» и фильтрованное «Ещё») ---

  function stripInternalEndpointParams(endpoint) {
    return String(endpoint || '').replace(/([?&])_ru_sf=[^&]*/g, function (m, sep) {
      return sep === '?' ? '?' : '';
    }).replace(/\?&/, '?').replace(/\?$/, '');
  }

  function isPersonalListGrid(active) {
    return !!(
      active &&
      active.component === 'category_full' &&
      active.source === PLUGIN_ID &&
      (active.url === 'watching' || active.url === 'watched' || active.url === 'watched_movie' || active.url === 'watched_tv' || active.url === 'favorites' || active.url === 'favorites_movie' || active.url === 'favorites_tv' || active.url === 'hidden' || active.url === 'hidden_movie' || active.url === 'hidden_tv')
    );
  }

  function fetchFilteredGridPage(endpoint, requestedPage, meta, onDone) {
    if (requestedPage <= 1) {
      gridPageCursor[endpoint] = 0;
    }

    var cleanEndpoint = stripInternalEndpointParams(endpoint);
    var startPage = Math.max(requestedPage, (gridPageCursor[endpoint] || 0) + 1);
    var collected = [];
    var seenKeys = {};
    var attempts = 0;
    var maxAttempts = meta.subFilter ? 4 : 3;
    var lastTotalPages = requestedPage;
    var lastFetchedPage = startPage;
    var finishedAll = false;

    function finishAll(payload) {
      if (finishedAll) return;
      finishedAll = true;
      onDone(payload);
    }

    function step(p) {
      if (finishedAll) return;
      attempts += 1;
      lastFetchedPage = p;
      var settled = false;
      var guardTimer = setTimeout(function () {
        if (settled) return;
        settled = true;
        logWarn('fetchFilteredGridPage.timeout', endpoint);
        finishAll({
          results: collected,
          page: requestedPage,
          total_pages: collected.length ? Math.max(requestedPage + 1, lastTotalPages) : requestedPage
        });
      }, REQUEST_TIMEOUT_MS);

      function finishStep(fn) {
        if (settled) return;
        settled = true;
        clearTimeout(guardTimer);
        fn();
      }

      try {
        Lampa.Api.sources.tmdb.get(
          cleanEndpoint,
          { page: p },
          function (json) {
            finishStep(function () {
              json = json || {};
              lastTotalPages = json.total_pages || p;
              var cleaned = filterCards(
                json.results,
                !!meta.excludeOwn,
                !!meta.requireRuLoc,
                !!meta.isWorldAnimation,
                meta.subFilter || ''
              );
              var processed = postProcessResults(cleaned, null, !!meta.isWorldAnimation);
              for (var i = 0; i < processed.length; i++) {
                var item = processed[i];
                if (!item) continue;
                item.source = 'tmdb';
                var k = getCardKey(item);
                if (k && !seenKeys[k]) {
                  seenKeys[k] = true;
                  collected.push(item);
                }
              }

              gridPageCursor[endpoint] = p;

              if (collected.length < 12 && p < lastTotalPages && attempts < maxAttempts) {
                step(p + 1);
              } else {
                var hasMore = lastFetchedPage < lastTotalPages;
                finishAll({
                  results: collected,
                  page: requestedPage,
                  total_pages: hasMore ? Math.max(requestedPage + 1, lastTotalPages) : requestedPage
                });
              }
            });
          },
          function () {
            finishStep(function () {
              finishAll({
                results: collected,
                page: requestedPage,
                total_pages: collected.length ? Math.max(requestedPage + 1, lastTotalPages) : requestedPage
              });
            });
          }
        );
      } catch (e) {
        finishStep(function () {
          logWarn('fetchFilteredGridPage', e);
          finishAll({ results: collected, page: requestedPage, total_pages: requestedPage });
        });
      }
    }

    step(startPage);
  }

  function registerCustomApiSource() {
    try {
      if (!window.Lampa || !Lampa.Api || !Lampa.Api.sources) return;
      if (Lampa.Api.sources[PLUGIN_ID] && Lampa.Api.sources[PLUGIN_ID]._ruSourceVer >= PLUGIN_VER_NUM) return;
      var tmdb = Lampa.Api.sources.tmdb;

      var sourceObj = {
        list: function (params, oncomplite, onerror) {
          var url = (params && params.url) || '';
          if (url === 'friends_recs') {
            var rList = typeof getFriendsRecsShelfCards === 'function' ? getFriendsRecsShelfCards(friendsActiveFilter) : [];
            oncomplite({ results: rList, page: 1, total_pages: 1, total_results: rList.length });
            return;
          }
          if (url === 'watching' || url === 'watched' || url === 'watched_movie' || url === 'watched_tv' || url === 'favorites' || url === 'favorites_movie' || url === 'favorites_tv' || url === 'hidden' || url === 'hidden_movie' || url === 'hidden_tv') {
            repairStoredCardLists();
            var list = [];
            if (url === 'watching') {
              list = getWatchingList().map(function (item) {
                var copy = compactCard(item, item._ru_torrent, false);
                if (copy) copy._ru_watching_row = true;
                return copy;
              }).filter(Boolean);
            } else if (url === 'favorites' || url === 'favorites_movie' || url === 'favorites_tv') {
              var fType = url === 'favorites_movie' ? 'movie' : (url === 'favorites_tv' ? 'tv' : 'all');
              list = getFilteredSortedFavorites(fType).map(function (item) {
                var copy = compactCard(item, null, false);
                if (copy) copy._ru_favorite_row = true;
                return copy;
              }).filter(Boolean);
            } else if (url === 'hidden' || url === 'hidden_movie' || url === 'hidden_tv') {
              var hType = url === 'hidden_movie' ? 'movie' : (url === 'hidden_tv' ? 'tv' : 'all');
              list = getFilteredSortedList('hidden', hType).map(function (item) {
                var copy = compactCard(item, null, true);
                if (copy) copy._ru_hidden_row = true;
                return copy;
              }).filter(Boolean);
            } else {
              var wType = url === 'watched_movie' ? 'movie' : (url === 'watched_tv' ? 'tv' : 'all');
              list = getFilteredSortedList('watched', wType).map(function (item) {
                var copy = compactCard(item, null, true);
                if (copy) copy._ru_watched_row = true;
                return copy;
              }).filter(Boolean);
            }

            oncomplite({
              results: list,
              page: 1,
              total_pages: 1,
              total_results: list.length
            });
            return;
          }

          if (url && tmdb && typeof tmdb.get === 'function') {
            ensureBlocksLoadedForMeta();
            var meta = endpointMetaMap[url] || {};
            var reqPage = (params && params.page) ? parseInt(params.page, 10) || 1 : 1;
            fetchFilteredGridPage(url, reqPage, meta, oncomplite);
            return;
          }

          if (tmdb && typeof tmdb.list === 'function') {
            return tmdb.list(params, oncomplite, onerror);
          }
          oncomplite({ results: [], page: 1, total_pages: 1 });
        }
      };

      ['full', 'person', 'seasons', 'get', 'search', 'category', 'clear', 'menu', 'menuCategory'].forEach(function (m) {
        sourceObj[m] = function () {
          var src = window.Lampa && Lampa.Api && Lampa.Api.sources && Lampa.Api.sources.tmdb;
          if (src && typeof src[m] === 'function') {
            return src[m].apply(src, arguments);
          }
        };
      });

      sourceObj._ruSourceVer = PLUGIN_VER_NUM;
      Lampa.Api.sources[PLUGIN_ID] = sourceObj;
    } catch (e) {
      logWarn('registerCustomApiSource', e);
    }
  }

  function openFullScreenList(type, title) {
    try {
      registerCustomApiSource();
      Lampa.Activity.push({
        url: type,
        title: title,
        component: 'category_full',
        source: PLUGIN_ID,
        page: 1,
        ru_ts: Date.now()
      });
    } catch (e) {
      logWarn('openFullScreenList', e);
    }
  }

  function refreshCurrentGrid(active) {
    try {
      if (!active || active.source !== PLUGIN_ID) return;
      if (active.url && active.url !== 'friends_recs' && active.url !== 'watching' && active.url !== 'watched' && active.url !== 'watched_movie' && active.url !== 'watched_tv' && active.url !== 'favorites' && active.url !== 'favorites_movie' && active.url !== 'favorites_tv' && active.url !== 'hidden' && active.url !== 'hidden_movie' && active.url !== 'hidden_tv') {
        gridPageCursor[active.url] = 0;
      }
      Lampa.Activity.replace({
        url: active.url,
        title: active.title,
        component: 'category_full',
        source: PLUGIN_ID,
        page: 1,
        ru_ts: Date.now()
      });
    } catch (e) {
      logWarn('refreshCurrentGrid', e);
    }
  }

  function refreshActiveWatchingView() {
    try {
      var active = getActiveAct();

      if (active && active.component === 'category_full' && active.source === PLUGIN_ID) {
        refreshCurrentGrid(active);
      } else if (!active || active.component === 'main') {
        settingsDirty = false;
        reloadMain((active && active.ru_mode) || currentMode, false);
      }
    } catch (e) {
      logWarn('refreshActiveWatchingView', e);
    }
  }

  // v0.99.57: Запоминаем изменённые карточки (например, внутри full-карточки), чтобы обновить их на месте при возврате на проскролленную главную
  function recordPendingInPlaceCard(card) {
    try {
      if (!card) return;
      var k = getCardKey(card);
      if (!k) return;
      var next = [];
      for (var i = 0; i < pendingInPlaceCards.length; i++) {
        if (getCardKey(pendingInPlaceCards[i]) !== k) next.push(pendingInPlaceCards[i]);
      }
      next.push(card);
      if (next.length > 10) next = next.slice(next.length - 10);
      pendingInPlaceCards = next;
    } catch (e) {}
  }

  function updateAllPendingCardsInPlace() {
    try {
      var list = pendingInPlaceCards.slice();
      pendingInPlaceCards = [];
      for (var i = 0; i < list.length; i++) {
        updateCardInPlaceOnPage(list[i], 'return_from_card');
      }
      if (!list.length && typeof decorateVisibleCardBadges === 'function') {
        decorateVisibleCardBadges(false);
      }
      if (typeof patchVisibleTimelineBadges === 'function') {
        patchVisibleTimelineBadges();
      }
    } catch (e) {
      logWarn('updateAllPendingCardsInPlace', e);
    }
  }

  // v0.99.54: Синхронизация ревизии текущего экрана (main/category_full) при локальном действии с карточкой,
  // чтобы закрытие Lampa.Select и backToController('content') НЕ вызывали перезагрузку и сброс скролла.
  // На карточке фильма (full) не сбрасывает watchingRowDirty — при возврате на главную она обновится полностью.
  function markInPlaceListEditComplete() {
    try {
      var active = getActiveAct();
      if (active && (active.component === 'main' || (active.component === 'category_full' && active.source === PLUGIN_ID))) {
        active._ru_list_rev = listDataRev;
        watchingRowDirty = false;
      }
    } catch (e) {}
  }

  // v0.99.50: Гибрид 1+2 — обновление карточки прямо на месте без сброса скролла
  function updateCardInPlaceOnPage(card, action) {
    try {
      markInPlaceListEditComplete();
      if (!card || typeof window.$ !== 'function') {
        if (typeof backToController === 'function') backToController('content');
        return;
      }
      var targetKey = getCardKey(card);
      if (!targetKey) {
        if (typeof backToController === 'function') backToController('content');
        return;
      }
      var active = getActiveAct();
      var $scope = $('.activity--active');
      if (!$scope.length) $scope = $(document.body);
      var $matches = [];
      $scope.find('.card').each(function () {
        var el = this;
        var data = el.card_data || $(el).data('item');
        if (data && getCardKey(data) === targetKey) $matches.push($(el));
      });

      var isPersonalGrid = !!(active && active.component === 'category_full' && active.source === PLUGIN_ID && typeof isPersonalListGrid === 'function' && isPersonalListGrid(active));
      var removedFromPersonal = false;
      if (isPersonalGrid && active && active.url) {
        var u = String(active.url);
        if (u === 'watching' && !isCardWatching(card)) removedFromPersonal = true;
        else if ((u === 'favorites' || u === 'favorites_movie' || u === 'favorites_tv') && !isCardFavorite(card)) removedFromPersonal = true;
        else if ((u === 'watched' || u === 'watched_movie' || u === 'watched_tv') && !isCardWatched(card)) removedFromPersonal = true;
        else if (u === 'hidden' && !isCardHidden(card)) removedFromPersonal = true;
      }

      if (removedFromPersonal && $matches.length) {
        var $neighbor = null;
        for (var i = 0; i < $matches.length; i++) {
          var $c = $matches[i];
          if (!$neighbor) {
            var $nx = $c.next('.card');
            var $pr = $c.prev('.card');
            if ($nx.length) $neighbor = $nx;
            else if ($pr.length) $neighbor = $pr;
          }
          $c.remove();
        }
        if (!$scope.find('.card').length) {
          refreshCurrentGrid(active);
          return;
        }
        if ($neighbor && $neighbor.length) {
          try {
            if (window.Lampa && Lampa.Controller && typeof Lampa.Controller.focus === 'function') {
              Lampa.Controller.focus($neighbor[0]);
            }
          } catch (eFoc) {}
        }
        if (typeof backToController === 'function') backToController('content');
        return;
      }

      var isHid = isCardHidden(card);
      var isWat = isCardWatched(card);
      var hideWat = getBool('hide_watched', true);
      for (var j = 0; j < $matches.length; j++) {
        var $cardEl = $matches[j];
        $cardEl.find('.ru-card-status-ribbon').remove();
        var $view = $cardEl.find('.card__view').first();
        if (isHid) {
          $cardEl.addClass('ru-card-dimmed');
          if ($view.length) $view.append('<div class="ru-card-status-ribbon ru-card-status-ribbon--hidden">🗑 Скрыто</div>');
        } else if (isWat && hideWat) {
          $cardEl.addClass('ru-card-dimmed');
          if ($view.length) $view.append('<div class="ru-card-status-ribbon ru-card-status-ribbon--watched">✓ Просмотрено</div>');
        } else {
          $cardEl.removeClass('ru-card-dimmed');
        }
      }

      if (typeof decorateVisibleCardBadges === 'function') {
        decorateVisibleCardBadges(false);
      }
      if (typeof backToController === 'function') backToController('content');
    } catch (e) {
      logWarn('updateCardInPlaceOnPage', e);
    }
  }

  function closeSelectOnly() {
    try {
      if (Lampa.Select && typeof Lampa.Select.close === 'function') {
        Lampa.Select.close();
      }
    } catch (e) {}
  }

  function openWatchingCardMenu(card, listType) {
    try {
      var isFavMode = listType === 'favorites';
      if (!window.Lampa || !Lampa.Select) {
        var effTor0 = (typeof getEffectiveTorrentForCard === 'function') ? getEffectiveTorrentForCard(card) : card._ru_torrent;
        if (!isFavMode && effTor0 && openSavedTorrent(effTor0, card)) return;
        openCardFullForced(card);
        return;
      }

      var effTorMenu = (typeof getEffectiveTorrentForCard === 'function') ? getEffectiveTorrentForCard(card) : card._ru_torrent;
        var hasTorrent = !isFavMode && !!effTorMenu;
      var items = [];

      if (isFavMode) {
        items.push({
          title: '▶ Лучший торрент (Play)',
          subtitle: 'Автоподбор лучшей раздачи по настройкам устройства',
          action: 'best_torrent',
          selected: true
        });
        items.push({
          title: 'Искать торренты',
          subtitle: 'Открыть весь список раздач вручную',
          action: 'search_torrents'
        });
        items.push({
          title: 'Открыть карточку фильма',
          subtitle: 'Описание, сезоны и раздачи',
          action: 'card'
        });
        var watchingNow = isCardWatching(card);
        items.push({
          title: watchingNow ? 'Убрать из «Смотрю сейчас»' : 'Добавить в «Смотрю сейчас»',
          subtitle: watchingNow ? 'Убрать с верхней полки' : 'Перенести на верхнюю полку',
          action: 'toggle_watching'
        });
        items.push({
          title: 'Отметить «Просмотрено»',
          subtitle: 'Переместить в просмотренное и скрыть с главной',
          action: 'watched'
        });
        items.push({
          title: 'Убрать из «Избранного»',
          subtitle: 'Удалить из списка избранного Торшера',
          action: 'remove_favorite'
        });
      } else {
        if (hasTorrent) {
          items.push({
            title: isCardTv(card) ? 'Продолжить серию' : 'Открыть торрент',
            subtitle: (effTorMenu && effTorMenu.Title) || 'Перейти к сохранённой раздаче',
            action: 'torrent',
            selected: true
          });
          if (isCardTv(card)) {
            items.push({
              title: 'Список серий торрента',
              subtitle: 'Открыть список файлов без автозапуска серии',
              action: 'torrent_list'
            });
          }
        } else {
          items.push({
            title: 'Открыть карточку фильма',
            subtitle: 'Описание, сезоны и раздачи',
            action: 'card',
            selected: true
          });
        }

        items.push({
          title: 'Отметить «Просмотрено»',
          subtitle: 'Убрать из «Смотрю сейчас» и скрыть с главной',
          action: 'watched'
        });

        items.push({
          title: 'Убрать из «Смотрю сейчас»',
          subtitle: 'Просто убрать с полки',
          action: 'remove'
        });

        if (hasTorrent) {
          if (typeof replaceBadDvTorrentForCard === 'function') {
            items.push({
              title: '⚠ Неверные цвета (DV) — заменить раздачу',
              subtitle: 'Добавить текущую раздачу в чёрный список и найти другую',
              action: 'replace_bad_dv'
            });
          }
          items.push({
            title: 'Открыть карточку фильма',
            subtitle: 'Описание, сезоны и другие раздачи',
            action: 'card'
          });
        }
      }

      var baseTitle = getCardTitle(card);
      var autoLabel = isFavMode ? 'лучший торрент' : (hasTorrent ? 'торрент' : 'карточка');
      var useTimer = getBool('auto_torrent_timer', true);
      var countdown = null;
      var detachCancel = function () {};

      Lampa.Select.show({
        title: useTimer ? (baseTitle + ' (' + autoLabel + ' через 5с)') : baseTitle,
        items: items,
        _ru_custom_select: true,
        onSelect: function (item) {
          if (countdown) countdown.stop();
          detachCancel();

          if (item.action === 'torrent') {
            var ong = getOngoingNewEpisodeState(card);
            if (ong && ong.hasNew) {
              noty('Торшер: ' + ong.label + ' — ищу обновлённый торрент…');
              runBestTorrentSearch(card, ong.season, 'watch', {
                minEpisode: ong.nextEp,
                autoPlayEpisodeNum: ong.nextEp,
                autoPlaySeason: ong.season
              });
            } else if (!openSavedTorrent(effTorMenu, card, { autoPlayEpisode: true })) {
              openCardFullForced(card);
            }
          } else if (item.action === 'replace_bad_dv' && typeof replaceBadDvTorrentForCard === 'function') {
            replaceBadDvTorrentForCard(card);
          } else if (item.action === 'torrent_list') {
            if (!openSavedTorrent(effTorMenu, card, { autoPlayEpisode: false })) openCardFullForced(card);
          } else if (item.action === 'best_torrent') {
            launchBestTorrentFlow(card, 'watch');
          } else if (item.action === 'search_torrents') {
            openTorrentSearchForCard(card);
          } else if (item.action === 'toggle_watching') {
            toggleWatching(card);
            markInPlaceListEditComplete();
            closeSelectOnly();
            setTimeout(function () { updateCardInPlaceOnPage(card, 'toggle_watching'); }, 40);
          } else if (item.action === 'watched') {
            toggleWatched(card);
            markInPlaceListEditComplete();
            closeSelectOnly();
            setTimeout(function () { updateCardInPlaceOnPage(card, 'toggle_watched'); }, 40);
          } else if (item.action === 'remove') {
            removeFromWatching(card);
            markInPlaceListEditComplete();
            noty('Убрано из «Смотрю сейчас»: ' + baseTitle);
            closeSelectOnly();
            setTimeout(function () { updateCardInPlaceOnPage(card, 'remove_watching'); }, 40);
          } else if (item.action === 'remove_favorite') {
            removeFromFavorites(card);
            markInPlaceListEditComplete();
            noty('Убрано из избранного: ' + baseTitle);
            closeSelectOnly();
            setTimeout(function () { updateCardInPlaceOnPage(card, 'remove_favorite'); }, 40);
          } else if (item.action === 'card') {
            openCardFullForced(card);
          }
        },
        onBack: function () {
          if (countdown) countdown.stop();
          detachCancel();
          backToController('content');
        }
      });

      if (useTimer) {
        countdown = createCountdown(
          5,
          function (left) {
            if (typeof window.$ === 'function') {
              $('.selectbox__title').text(baseTitle + ' (' + autoLabel + ' через ' + left + 'с)');
            }
          },
          function () {
            detachCancel();
            closeSelectOnly();
            if (isFavMode) {
              launchBestTorrentFlow(card, 'watch');
            } else if (hasTorrent) {
              var ongT = getOngoingNewEpisodeState(card);
              if (ongT && ongT.hasNew) {
                noty('Торшер: ' + ongT.label + ' — ищу обновлённый торрент…');
                runBestTorrentSearch(card, ongT.season, 'watch', {
                  minEpisode: ongT.nextEp,
                  autoPlayEpisodeNum: ongT.nextEp,
                  autoPlaySeason: ongT.season
                });
              } else if (!openSavedTorrent(card._ru_torrent, card, { autoPlayEpisode: true })) {
                openCardFullForced(card);
              }
            } else {
              openCardFullForced(card);
            }
          },
          function () {
            return typeof window.$ !== 'function' || $('.selectbox').length > 0;
          },
          function () {
            detachCancel();
          }
        );

        setTimeout(function () {
          if (typeof window.$ === 'function') {
            var $box = $('.selectbox').last();
            detachCancel = attachCountdownCancel($box, function () {
              if (countdown) countdown.stop();
              $('.selectbox__title').text(baseTitle);
            });
          }
        }, 30);
      }
    } catch (e) {
      logWarn('openWatchingCardMenu', e);
      openCardFullForced(card);
    }
  }

  function extractCardFromElement(el) {
    if (!el) return null;
    try {
      var data = el.card_data || (typeof window.$ === 'function' ? $(el).data('item') : null);
      if (data && (data.title || data.name || data.original_title || data.original_name || data.id)) {
        return data;
      }
      if (typeof window.$ === 'function') {
        var titleText = $(el).find('.card__title').first().text().trim();
        if (titleText) return { title: titleText };
      }
    } catch (e) {}
    return null;
  }

  function findClosestCard(target) {
    if (!target) return null;
    if (typeof target.closest === 'function') return target.closest('.card');
    var node = target;
    while (node && node.nodeType === 1) {
      if (node.classList && node.classList.contains('card')) return node;
      node = node.parentElement;
    }
    return null;
  }

  function hookCardTouchTracking() {
    try {
      if (document._ruCardTouchTracked) return;
      document._ruCardTouchTracked = true;

      // Пассивные нативные слушатели не блокируют аппаратный скролл в Android/HarmonyOS WebView
      if (typeof document.addEventListener === 'function') {
        document.addEventListener('touchstart', function (e) {
          isUserTouching = true;
          var cardEl = findClosestCard(e && e.target);
          if (cardEl) {
            lastTouchedCardEl = cardEl;
            lastTouchedAt = Date.now();
          }
        }, { passive: true });

        var endTouch = function () {
          isUserTouching = false;
          if (renderQueue.length) scheduleRenderPump();
        };
        document.addEventListener('touchend', endTouch, { passive: true });
        document.addEventListener('touchcancel', endTouch, { passive: true });

        document.addEventListener('pointerdown', function (e) {
          var cardEl = findClosestCard(e && e.target);
          if (cardEl) {
            lastTouchedCardEl = cardEl;
            lastTouchedAt = Date.now();
          }
        }, { passive: true });

        document.addEventListener('touchmove', function () {
          lastScrollAt = Date.now();
        }, { passive: true, capture: true });

        document.addEventListener('wheel', function () {
          lastScrollAt = Date.now();
        }, { passive: true, capture: true });

        document.addEventListener('scroll', function () {
          lastScrollAt = Date.now();
        }, { passive: true, capture: true });

        document.addEventListener('touchstart', function (e) {
          var t = e && e.target;
          if (t && typeof t.closest === 'function') {
            var torEl = t.closest('.torrent-item');
            if (torEl) lastFocusedTorrentEl = torEl;
          }
        }, { passive: true, capture: true });
      }

      // Для пульта ТВ — минимальный обработчик без непассивных touchstart на document
      if (typeof window.$ === 'function') {
        $(document).on('hover:focus hover:long', '.card', function () {
          lastTouchedCardEl = this;
          lastTouchedAt = Date.now();
        });
        $(document).on('hover:focus hover:long click', '.torrent-item', function () {
          lastFocusedTorrentEl = this;
        });
      }
    } catch (e) {
      logWarn('hookCardTouchTracking', e);
    }
  }

  function isCardContextMenu(params) {
    if (!params || !Array.isArray(params.items)) return false;
    for (var i = 0; i < params.items.length; i++) {
      var it = params.items[i];
      if (!it) continue;
      if (it.where === 'book' || it.where === 'like' || it.where === 'wath' || it.where === 'history') {
        return true;
      }
    }
    return false;
  }

  function findFocusedCard(active) {
    try {
      var isTouchFresh = (Date.now() - lastTouchedAt) < 3500;
      if (typeof window.$ !== 'function') {
        return (isTouchFresh && lastTouchedCardEl) ? extractCardFromElement(lastTouchedCardEl) : null;
      }

      if (isPersonalListGrid(active)) {
        var $render = active.activity && typeof active.activity.render === 'function'
          ? active.activity.render()
          : null;
        if ($render && $render.length) {
          var $target = $render.find('.card.focus').first();
          if (!$target.length && isTouchFresh && lastTouchedCardEl) {
            $target = $(lastTouchedCardEl);
          }
          if ($target.length) {
            var directData = extractCardFromElement($target[0]);
            if (directData && directData.id) return directData;
            var $cards = $render.find('.card');
            var idx = $cards.index($target);
            var list = active.url === 'watching'
              ? getWatchingList()
              : (active.url === 'favorites'
                ? getFilteredSortedFavorites('all')
                : (active.url === 'favorites_movie'
                  ? getFilteredSortedFavorites('movie')
                  : (active.url === 'favorites_tv'
                    ? getFilteredSortedFavorites('tv')
                    : (active.url === 'hidden'
                      ? getFilteredSortedList('hidden', 'all')
                      : (active.url === 'hidden_movie'
                        ? getFilteredSortedList('hidden', 'movie')
                        : (active.url === 'hidden_tv'
                          ? getFilteredSortedList('hidden', 'tv')
                          : (active.url === 'watched_movie'
                            ? getFilteredSortedList('watched', 'movie')
                            : (active.url === 'watched_tv'
                              ? getFilteredSortedList('watched', 'tv')
                              : getFilteredSortedList('watched', 'all')))))))));
            if (idx >= 0 && idx < list.length) return list[idx];
          }
        }
      }

      var $focused = $('.activity--active .card.focus:not(.hide)').first(); if (!$focused.length) $focused = $('.card.focus:not(.hide)').first();
      if ($focused.length) {
        var focusedData = extractCardFromElement($focused[0]);
        if (focusedData) return focusedData;
      }

      if (isTouchFresh && lastTouchedCardEl) {
        return extractCardFromElement(lastTouchedCardEl);
      }
    } catch (e) {
      logWarn('findFocusedCard', e);
    }
    return null;
  }

// === MODULE: 03_context_catalog.js — Контекстные меню Select.show, источники TMDB, конструкторы рядов ===
  function patchSelectForGridContextMenu() {
    try {
      if (!window.Lampa || !Lampa.Select || typeof Lampa.Select.show !== 'function') return;
      if (Lampa.Select.show._ruGridMenuPatchedVer && Lampa.Select.show._ruGridMenuPatchedVer >= PLUGIN_VER_NUM) return;

      var origShow = Lampa.Select.show._ruGridMenuOriginal || Lampa.Select.show;
      var LampaFavWhereSet = {
        book: true, like: true, wath: true, watch: true,
        look: true, viewed: true, scheduled: true, continued: true,
        thrown: true, favorite: true
      };
      var LampaFavTitleRe = /(закладк|избранн|нравится|посмотреть позже|брошено|запланировано|в планах|отложено|просмотрено|смотрю)/i;

      var wrappedShow = function (params) {
        var countdown = null;
        var detachCancel = function () {};
        try {
          // Блокируем старое стартовое окно выбора главной от предыдущих копий плагина
          if (
            params &&
            !params._ruOwn &&
            typeof params.title === 'string' &&
            params.title.indexOf('Торшер') !== -1 &&
            (params.title.indexOf('выбор главной') !== -1 || params.title.indexOf('главная страница') !== -1)
          ) {
            return;
          }

          var ctrl = Lampa.Controller && typeof Lampa.Controller.enabled === 'function'
            ? Lampa.Controller.enabled()
            : null;
          var ctrlName = ctrl && ctrl.name ? String(ctrl.name).toLowerCase() : '';
          var inNonCardOverlay =
            ctrlName === 'settings' ||
            ctrlName === 'settings_component' ||
            ctrlName === 'player' ||
            ctrlName.indexOf('player') === 0 ||
            ctrlName === 'torrent' ||
            ctrlName === 'torrents' ||
            ctrlName === 'files' ||
            ctrlName === 'modal';

          var active = getActiveAct();

          // Долгий тап на раздаче в списке торрентов -> добавляем «Скачать в торрент-клиент» и «Скопировать magnet» в штатное меню «Действие»
          var isTorrentActionMenu = !!(
            params &&
            Array.isArray(params.items) &&
            !params._ru_custom_select &&
            !params._ru_torrent_dl_injected &&
            (
              (active && active.component === 'torrents') ||
              params.items.some(function (it) {
                var tt = String((it && it.title) || '').toLowerCase();
                var langAdd = (window.Lampa && Lampa.Lang && typeof Lampa.Lang.translate === 'function')
                  ? String(Lampa.Lang.translate('torrent_parser_add_to_my_torrents') || '').toLowerCase()
                  : '';
                var langUnmark = (window.Lampa && Lampa.Lang && typeof Lampa.Lang.translate === 'function')
                  ? String(Lampa.Lang.translate('torrent_unmark_viewed') || '').toLowerCase()
                  : '';
                return tt.indexOf('мои торренты') !== -1 ||
                  tt.indexOf('my torrents') !== -1 ||
                  tt.indexOf('снять отметку') !== -1 ||
                  tt.indexOf('unmark') !== -1 ||
                  (langAdd && tt.indexOf(langAdd) !== -1) ||
                  (langUnmark && tt.indexOf(langUnmark) !== -1);
              })
            )
          );
          if (isTorrentActionMenu) {
            var focusedTor = findFocusedTorrentItem();
            if (focusedTor) {
              var torCard = (active && active.movie) || lastOpenedCard || null;
              var origTorOnSelect = params.onSelect;
              var dlItems = [
                {
                  title: '⬇ Скачать (выбрать приложение)',
                  subtitle: 'Открыть системный выбор торрент-клиента (magnet)',
                  _ru_tor_act: 'client'
                },
                {
                  title: '📋 Скопировать magnet',
                  subtitle: 'Скопировать magnet-ссылку в буфер обмена',
                  _ru_tor_act: 'copy'
                }
              ];
              var mergedParams = Object.assign({}, params, {
                _ru_torrent_dl_injected: true,
                items: dlItems.concat(params.items),
                onSelect: function (selItem) {
                  if (selItem && selItem._ru_tor_act === 'client') {
                    downloadTorrentItem(focusedTor, torCard, 'app');
                    return;
                  }
                  if (selItem && selItem._ru_tor_act === 'copy') {
                    downloadTorrentItem(focusedTor, torCard, 'copy');
                    return;
                  }
                  if (typeof origTorOnSelect === 'function') return origTorOnSelect.apply(this, arguments);
                }
              });
              return origShow.call(this, mergedParams);
            }
          }

          var isPersonalGrid = isPersonalListGrid(active);
          var isCardMenu = isCardContextMenu(params);

          if (
            !inNonCardOverlay &&
            params &&
            Array.isArray(params.items) &&
            !params._ru_custom_select &&
            (isCardMenu || isPersonalGrid)
          ) {
            var card = findFocusedCard(active);
            if (card) {
              var extraItems = [];
              if (card._ru_watching_row || card._ru_favorite_row || isCardWatching(card)) {
                extraItems.push({
                  title: '🎬 Открыть карточку фильма',
                  _ru_grid_action: 'open_card',
                  _ru_card: card
                });
              }
              extraItems.push({
                title: 'Искать торренты',
                _ru_grid_action: 'search_torrents',
                _ru_card: card
              });

              if (card.id) {
                var favorite = isCardFavorite(card);
                var watched = isCardWatched(card);
                var watching = isCardWatching(card);
                var hidden = isCardHidden(card);
                extraItems.push({
                  title: favorite ? 'Убрать из «Избранного»' : 'Добавить в «Избранное»',
                  _ru_grid_action: 'toggle_favorite',
                  _ru_card: card
                });
                extraItems.push({
                  title: watched ? 'Убрать из «Просмотрено»' : 'Отметить «Просмотрено»',
                  _ru_grid_action: 'toggle_watched',
                  _ru_card: card
                });
                extraItems.push({
                  title: watching ? 'Убрать из «Смотрю сейчас»' : 'Добавить в «Смотрю сейчас»',
                  _ru_grid_action: 'toggle_watching',
                  _ru_card: card
                });
                extraItems.push({
                  title: hidden ? 'Убрать из «Скрытых»' : '✕ Скрыть (неинтересно)',
                  _ru_grid_action: 'toggle_hidden',
                  _ru_card: card
                });
              }

              if (isPersonalGrid && (active.url === 'watching' || active.url === 'favorites' || active.url === 'favorites_movie' || active.url === 'favorites_tv')) {
                extraItems.push({
                  title: 'Открыть карточку фильма',
                  _ru_grid_action: 'open_card',
                  _ru_card: card
                });
              }

              var filteredOrigItems = params.items.filter(function (it) {
                if (!it) return false;
                if (it.where && LampaFavWhereSet[it.where]) return false;
                var t = typeof it.title === 'string' ? it.title : '';
                if (t && LampaFavTitleRe.test(t)) return false;
                return true;
              });

              var baseTitle = params.title || getCardTitle(card);
              var useTimer = getBool('auto_torrent_timer', true);
              var origOnSelect = params.onSelect;
              var origOnBack = params.onBack;
              var origOnCheck = params.onCheck;

              params = Object.assign({}, params, {
                _ru_custom_select: true,
                title: useTimer ? (baseTitle + ' (торренты через 5с)') : baseTitle,
                items: extraItems.concat(filteredOrigItems),
                onSelect: function (item) {
                  if (countdown) countdown.stop();
                  detachCancel();

                  if (item && item._ru_grid_action) {
                    if (item._ru_grid_action === 'open_card') {
                      openCardFullForced(item._ru_card);
                    } else if (item._ru_grid_action === 'search_torrents') {
                      openTorrentSearchForCard(item._ru_card);
                    } else if (item._ru_grid_action === 'toggle_watched') {
                      var lpCardW = item._ru_card;
                      toggleWatched(lpCardW);
                      markInPlaceListEditComplete();
                      closeSelectOnly();
                      setTimeout(function () { updateCardInPlaceOnPage(lpCardW, 'toggle_watched'); }, 40);
                    } else if (item._ru_grid_action === 'toggle_favorite') {
                      var lpCardF = item._ru_card;
                      toggleFavorite(lpCardF);
                      markInPlaceListEditComplete();
                      closeSelectOnly();
                      setTimeout(function () { updateCardInPlaceOnPage(lpCardF, 'toggle_favorite'); }, 40);
                    } else if (item._ru_grid_action === 'toggle_watching') {
                      var lpCardWt = item._ru_card;
                      toggleWatching(lpCardWt);
                      markInPlaceListEditComplete();
                      closeSelectOnly();
                      setTimeout(function () { updateCardInPlaceOnPage(lpCardWt, 'toggle_watching'); }, 40);
                    } else if (item._ru_grid_action === 'toggle_hidden') {
                      var lpCardH = item._ru_card;
                      closeSelectOnly();
                      toggleHidden(lpCardH);
                      markInPlaceListEditComplete();
                      setTimeout(function () { updateCardInPlaceOnPage(lpCardH, 'toggle_hidden'); }, 40);
                    } else if (item._ru_grid_action === 'open_card') {
                      openCardFullForced(item._ru_card);
                    }
                    return;
                  }
                  if (typeof origOnSelect === 'function') {
                    return origOnSelect.apply(this, arguments);
                  }
                },
                onCheck: function () {
                  if (countdown) countdown.stop();
                  detachCancel();
                  if (typeof window.$ === 'function') {
                    $('.selectbox__title').text(baseTitle);
                  }
                  if (typeof origOnCheck === 'function') {
                    return origOnCheck.apply(this, arguments);
                  }
                },
                onBack: function () {
                  if (countdown) countdown.stop();
                  detachCancel();
                  if (typeof origOnBack === 'function') {
                    return origOnBack.apply(this, arguments);
                  }
                }
              });

              var ret = origShow.call(this, params);

              if (useTimer) {
                countdown = createCountdown(
                  5,
                  function (left) {
                    if (typeof window.$ === 'function') {
                      $('.selectbox__title').text(baseTitle + ' (торренты через ' + left + 'с)');
                    }
                  },
                  function () {
                    detachCancel();
                    closeSelectOnly();
                    openTorrentSearchForCard(card);
                  },
                  function () {
                    return typeof window.$ !== 'function' || $('.selectbox').length > 0;
                  },
                  function () {
                    detachCancel();
                  }
                );

                setTimeout(function () {
                  if (typeof window.$ === 'function') {
                    var $box = $('.selectbox').last();
                    detachCancel = attachCountdownCancel($box, function () {
                      if (countdown) countdown.stop();
                      $('.selectbox__title').text(baseTitle);
                    });
                  }
                }, 30);
              }

              return ret;
            }
          }
        } catch (err) {
          if (countdown) countdown.stop();
          detachCancel();
          logWarn('selectGridContextMenu', err);
        }
        return origShow.call(this, params);
      };

      wrappedShow._ruGridMenuPatched = true;
      wrappedShow._ruGridMenuPatchedVer = PLUGIN_VER_NUM;
      wrappedShow._ruGridMenuOriginal = origShow;
      Lampa.Select.show = wrappedShow;

      if (window.Lampa && Lampa.Modal && typeof Lampa.Modal.open === 'function') {
        if (!Lampa.Modal.open._ruStartGuardVer || Lampa.Modal.open._ruStartGuardVer < PLUGIN_VER_NUM) {
          var origModalOpen = Lampa.Modal.open._ruStartGuardOrig || Lampa.Modal.open;
          var wrappedModalOpen = function (mParams) {
            if (
              mParams &&
              typeof mParams.title === 'string' &&
              mParams.title.indexOf('Торшер') !== -1 &&
              (mParams.title.indexOf('выбор главной') !== -1 || mParams.title.indexOf('главная страница') !== -1)
            ) {
              return;
            }
            return origModalOpen.apply(this, arguments);
          };
          wrappedModalOpen._ruStartGuardVer = PLUGIN_VER_NUM;
          wrappedModalOpen._ruStartGuardOrig = origModalOpen;
          Lampa.Modal.open = wrappedModalOpen;
        }
      }
    } catch (e) {
      logWarn('patchSelectForGridContextMenu', e);
    }
  }

  // --- Унифицированная конфигурация блоков и рядов (Наше + Мир + Турецкое + Корейское) ---

  function makeRow(id, title, media, opts) {
    var dateField = media === 'tv' ? 'first_air_date' : 'primary_release_date';
    var base = opts.world ? '' : (opts.country || 'with_origin_country=RU&with_original_language=ru');
    var q = [];
    if (base) q.push(base);
    if (opts.genres) q.push('with_genres=' + opts.genres);
    if (opts.dateGte) q.push(dateField + '.gte=' + opts.dateGte);
    if (opts.dateLte) q.push(dateField + '.lte=' + opts.dateLte);
    if (opts.without) q.push('without_genres=' + opts.without);
    q.push('sort_by=' + (opts.sortBy || (opts.best ? 'vote_average.desc' : (dateField + '.desc'))));
    if (opts.votes) q.push('vote_count.gte=' + opts.votes);
    if (opts.extra) q.push(opts.extra);
    if (opts.subFilter) q.push('_ru_sf=' + opts.subFilter);
    var endpoint = 'discover/' + media + '?' + q.join('&');
    var row = {
      id: id,
      title: title,
      endpoint: endpoint,
      isBest: !!opts.best,
      excludeOwn: !!opts.world,
      requireRuLoc: !!opts.requireRuLoc,
      isWorldAnimation: !!(opts.world && opts.isAnimation),
      subFilter: opts.subFilter || ''
    };
    endpointMetaMap[endpoint] = {
      excludeOwn: row.excludeOwn,
      requireRuLoc: row.requireRuLoc,
      isWorldAnimation: row.isWorldAnimation,
      subFilter: row.subFilter
    };
    return row;
  }

  function ensureDayCache() {
    var today = formatToday();
    if (cachedDay !== today) {
      cachedDay = today;
      cachedRuBlocks = null;
      cachedWorldBlocks = null;
      cachedTrBlocks = null;
      cachedKrBlocks = null;
      cachedInBlocks = null;
      cachedAnimeBlocks = null;
      cachedShowsBlocks = null;
      cachedRowsIndex = null;
      cachedAllBlocksFlat = null;
      responseCache = {};
      responseCacheOrder = [];
      gridPageCursor = {};
    }
    return today;
  }

  function ensureBlocksLoadedForMeta() {
    getRuBlocksConfig();
    getWorldBlocksConfig();
    getTrBlocksConfig();
    getKrBlocksConfig();
    getInBlocksConfig();
    getAnimeBlocksConfig();
    getShowsBlocksConfig();
  }

  function buildUnifiedGenreRows(cfg) {
    var today = cfg.today;
    var recent = cfg.recent;
    var bestFrom = cfg.bestFrom;
    var tvJunk = '99,10763,10764,10767,' + GENRE.ANIMATION;
    var movieJunk = '99,' + GENRE.ANIMATION;
    var mNarrowVotesNew = cfg.mNarrowVotesNew !== undefined ? cfg.mNarrowVotesNew : cfg.mVotesNew;
    var tvNarrowVotesNew = cfg.tvNarrowVotesNew !== undefined ? cfg.tvNarrowVotesNew : cfg.tvVotesNew;

    function mPair(id, label, genres, votesNew, votesBest) {
      return [
        makeRow(cfg.prefix + '_m_' + id, 'Новые фильмы: ' + label, 'movie', {
          world: cfg.world, country: cfg.country, requireRuLoc: cfg.requireRuLoc,
          genres: genres, dateGte: recent, dateLte: today,
          without: movieJunk, votes: votesNew !== undefined ? votesNew : cfg.mVotesNew
        }),
        makeRow(cfg.prefix + '_m_' + id + '_best', 'Лучшие фильмы: ' + label, 'movie', {
          world: cfg.world, country: cfg.country, requireRuLoc: cfg.requireRuLoc,
          genres: genres, dateGte: bestFrom, dateLte: today,
          without: movieJunk, best: true, votes: votesBest !== undefined ? votesBest : cfg.mVotesBest
        })
      ];
    }

    function tvPair(id, label, genres, votesNew, votesBest, subFilter) {
      return [
        makeRow(cfg.prefix + '_tv_' + id, 'Новые сериалы: ' + label, 'tv', {
          world: cfg.world, country: cfg.country, requireRuLoc: cfg.requireRuLoc,
          genres: genres, dateGte: recent, dateLte: today,
          without: tvJunk, votes: votesNew !== undefined ? votesNew : cfg.tvVotesNew,
          subFilter: subFilter || ''
        }),
        makeRow(cfg.prefix + '_tv_' + id + '_best', 'Лучшие сериалы: ' + label, 'tv', {
          world: cfg.world, country: cfg.country, requireRuLoc: cfg.requireRuLoc,
          genres: genres, dateGte: bestFrom, dateLte: today,
          without: tvJunk, best: true, votes: votesBest !== undefined ? votesBest : cfg.tvVotesBest,
          subFilter: subFilter || ''
        })
      ];
    }

    var movieRows = []
      .concat(mPair('scifi', 'Научная фантастика', GENRE.SCIFI, mNarrowVotesNew))
      .concat(mPair('fantasy', 'Фэнтези', GENRE.FANTASY, mNarrowVotesNew))
      .concat(mPair('thriller', 'Триллеры', GENRE.THRILLER))
      .concat(mPair('detective', 'Детективы', GENRE.MYSTERY))
      .concat(mPair('crime', 'Криминал', GENRE.CRIME))
      .concat(mPair('action', 'Боевики и приключения', GENRE.ACTION + '%7C' + GENRE.ADVENTURE))
      .concat(mPair('comedy', 'Комедии', GENRE.COMEDY))
      .concat(mPair('melo', 'Мелодрамы', GENRE.MELODRAMA, mNarrowVotesNew))
      .concat(mPair('drama', 'Драмы и мелодрамы', GENRE.DRAMA + '%7C' + GENRE.MELODRAMA))
      .concat(mPair('horror', 'Ужасы', GENRE.HORROR))
      .concat(mPair('history', 'Исторические и военные', GENRE.HISTORY + '%7C' + GENRE.WAR))
      .concat(mPair('family', 'Семейные и детские', GENRE.FAMILY))
      .concat([
        makeRow(cfg.prefix + '_m_doc', 'Новые фильмы: Документальное', 'movie', {
          world: cfg.world, country: cfg.country, requireRuLoc: cfg.requireRuLoc, genres: '99', dateGte: recent, dateLte: today,
          without: GENRE.ANIMATION, votes: mNarrowVotesNew
        }),
        makeRow(cfg.prefix + '_m_doc_best', 'Лучшие фильмы: Документальное', 'movie', {
          world: cfg.world, country: cfg.country, requireRuLoc: cfg.requireRuLoc, genres: '99', dateGte: bestFrom, dateLte: today,
          without: GENRE.ANIMATION, best: true, votes: Math.max(5, Math.round((cfg.mVotesBest || 10) / 2))
        })
      ]);

    var tvRows = []
      .concat(tvPair('scifi', 'Научная фантастика', GENRE.TV_SCIFI_FANTASY, tvNarrowVotesNew, undefined, 'scifi'))
      .concat(tvPair('fantasy', 'Фэнтези', GENRE.TV_SCIFI_FANTASY, tvNarrowVotesNew, undefined, 'fantasy'))
      .concat(tvPair('detective', 'Детективы', GENRE.MYSTERY))
      .concat(tvPair('crime', 'Криминал', GENRE.CRIME))
      .concat(tvPair('action', 'Боевики и приключения', GENRE.TV_ACTION_ADV, tvNarrowVotesNew))
      .concat(tvPair('comedy', 'Комедии', GENRE.COMEDY))
      .concat(tvPair('romcom', 'Романтические комедии', GENRE.COMEDY + ',' + GENRE.DRAMA, tvNarrowVotesNew))
      .concat(tvPair('drama', 'Мелодрамы и драмы', GENRE.DRAMA + '%7C' + GENRE.SOAP))
      .concat(tvPair('history', 'Исторические и военные', GENRE.TV_WAR_POLITICS, tvNarrowVotesNew))
      .concat([
        makeRow(cfg.prefix + '_tv_doc', 'Новые сериалы: Документальное', 'tv', {
          world: cfg.world, country: cfg.country, requireRuLoc: cfg.requireRuLoc, genres: '99', dateGte: recent, dateLte: today,
          without: '10763,10764,10767,' + GENRE.ANIMATION, votes: tvNarrowVotesNew
        }),
        makeRow(cfg.prefix + '_tv_doc_best', 'Лучшие сериалы: Документальное', 'tv', {
          world: cfg.world, country: cfg.country, requireRuLoc: cfg.requireRuLoc, genres: '99', dateGte: bestFrom, dateLte: today,
          without: '10763,10764,10767,' + GENRE.ANIMATION, best: true, votes: Math.max(4, Math.round((cfg.tvVotesBest || 8) / 2))
        })
      ]);

    return { movieRows: movieRows, tvRows: tvRows };
  }

  function getRuBlocksConfig() {
    var today = ensureDayCache();
    if (cachedRuBlocks) return cachedRuBlocks;

    var recentFrom3Y = (new Date().getFullYear() - 3) + '-01-01';
    var y1992 = '1992-01-01';
    var tvJunk = '99,10763,10764,10767,' + GENRE.ANIMATION;
    var movieJunk = '99,' + GENRE.ANIMATION;
    var soviet = 'with_origin_country=SU%7CRU&with_original_language=ru';

    var genres = buildUnifiedGenreRows({
      prefix: 'ru',
      world: false,
      today: today,
      recent: recentFrom3Y,
      bestFrom: y1992,
      mVotesNew: 2,
      mNarrowVotesNew: 1,
      mVotesBest: 10,
      tvVotesNew: 2,
      tvNarrowVotesNew: 1,
      tvVotesBest: 8
    });

    cachedRuBlocks = [
      {
        id: 'ru_main_cinema',
        group: 'main',
        title: 'Кино и сериалы (Новые и лучшие)',
        rows: [
          makeRow('ru_new_movies', 'Новое кино', 'movie', { dateGte: recentFrom3Y, dateLte: today, without: movieJunk, votes: 3 }),
          makeRow('ru_best_movies', 'Лучшее кино', 'movie', { dateGte: y1992, dateLte: today, without: movieJunk, best: true, votes: 20 }),
          makeRow('ru_new_series', 'Новые сериалы', 'tv', { dateGte: recentFrom3Y, dateLte: today, without: tvJunk, votes: 3 }),
          makeRow('ru_best_series', 'Лучшие сериалы', 'tv', { dateGte: y1992, dateLte: today, without: tvJunk, best: true, votes: 15 }),
          makeRow('ru_miniseries', 'Мини-сериалы (завершённые)', 'tv', { dateGte: y1992, dateLte: today, without: tvJunk, extra: 'with_type=2&with_status=3', best: true, votes: 5 }),
          makeRow('ru_upcoming_movies', 'Скоро выйдет (наше кино)', 'movie', { dateGte: formatDateOffset(1), dateLte: formatDateOffset(90), without: movieJunk, sortBy: 'popularity.desc' })
        ]
      },
      {
        id: 'ru_main_cartoons',
        group: 'main',
        title: 'Мультфильмы и мультсериалы',
        rows: [
          makeRow('ru_new_cartoons_m', 'Новые мультфильмы', 'movie', { genres: GENRE.ANIMATION, dateGte: recentFrom3Y, dateLte: today, votes: 2 }),
          makeRow('ru_best_cartoons_m', 'Лучшие мультфильмы', 'movie', { genres: GENRE.ANIMATION, dateGte: y1992, dateLte: today, best: true, votes: 10 }),
          makeRow('ru_new_cartoons_tv', 'Новые мультсериалы', 'tv', { genres: GENRE.ANIMATION, dateGte: recentFrom3Y, dateLte: today, votes: 2 }),
          makeRow('ru_best_cartoons_tv', 'Лучшие мультсериалы', 'tv', { genres: GENRE.ANIMATION, dateGte: y1992, dateLte: today, best: true, votes: 5 })
        ]
      },
      {
        id: 'ru_soviet',
        group: 'soviet',
        inMain: true,
        title: 'Советское (до 1991)',
        rows: [
          makeRow('soviet_movies', 'Советские фильмы', 'movie', { country: soviet, dateLte: '1991-12-31', without: movieJunk, best: true, votes: 20 }),
          makeRow('soviet_series', 'Советские сериалы', 'tv', { country: soviet, dateLte: '1991-12-31', without: tvJunk, best: true, votes: 5 }),
          makeRow('soviet_cartoons_movie', 'Советские мультфильмы', 'movie', { country: soviet, genres: GENRE.ANIMATION, dateLte: '1991-12-31', best: true, votes: 10 }),
          makeRow('soviet_cartoons_tv', 'Советские мультсериалы', 'tv', { country: soviet, genres: GENRE.ANIMATION, dateLte: '1991-12-31', best: true, votes: 3 }),
          makeRow('soviet_kids', 'Советские детские фильмы', 'movie', { country: soviet, genres: GENRE.FAMILY, dateLte: '1991-12-31', without: movieJunk, best: true, votes: 10 })
        ]
      },
      {
        id: 'ru_genres_movie',
        group: 'movies',
        isGenreBlock: true,
        title: 'Фильмы по жанрам',
        rows: genres.movieRows
      },
      {
        id: 'ru_genres_tv',
        group: 'tv',
        isGenreBlock: true,
        title: 'Сериалы по жанрам',
        rows: genres.tvRows
      }
    ];

    return cachedRuBlocks;
  }

  function getWorldBlocksConfig() {
    var today = ensureDayCache();
    if (cachedWorldBlocks) return cachedWorldBlocks;

    var recentFrom3Y = (new Date().getFullYear() - 3) + '-01-01';
    var y2000 = '2000-01-01';
    var tvJunk = '99,10763,10764,10767,' + GENRE.ANIMATION;
    var movieJunk = '99,' + GENRE.ANIMATION;

    var genres = buildUnifiedGenreRows({
      prefix: 'w',
      world: true,
      today: today,
      recent: recentFrom3Y,
      bestFrom: y2000,
      mVotesNew: 40,
      mNarrowVotesNew: 25,
      mVotesBest: 250,
      tvVotesNew: 20,
      tvNarrowVotesNew: 15,
      tvVotesBest: 100
    });

    cachedWorldBlocks = [
      {
        id: 'w_main_cinema',
        group: 'main',
        title: 'Кино и сериалы (Новые и лучшие)',
        rows: [
          makeRow('w_new_movies', 'Новое кино', 'movie', { world: true, dateGte: recentFrom3Y, dateLte: today, without: movieJunk, votes: 50 }),
          makeRow('w_best_movies', 'Лучшее кино', 'movie', { world: true, dateGte: y2000, dateLte: today, without: movieJunk, best: true, votes: 400 }),
          makeRow('w_new_series', 'Новые сериалы', 'tv', { world: true, dateGte: recentFrom3Y, dateLte: today, without: tvJunk, votes: 25 }),
          makeRow('w_best_series', 'Лучшие сериалы', 'tv', { world: true, dateGte: y2000, dateLte: today, without: tvJunk, best: true, votes: 150 }),
          makeRow('w_miniseries', 'Мини-сериалы (завершённые)', 'tv', { world: true, dateGte: y2000, dateLte: today, without: tvJunk, extra: 'with_type=2&with_status=3', best: true, votes: 40 }),
          makeRow('w_upcoming_movies', 'Скоро выйдет (мировое кино)', 'movie', { world: true, dateGte: formatDateOffset(1), dateLte: formatDateOffset(90), without: movieJunk, sortBy: 'popularity.desc' })
        ]
      },
      {
        id: 'w_main_cartoons',
        group: 'main',
        title: 'Мультфильмы и мультсериалы',
        rows: [
          makeRow('w_new_cartoons_m', 'Новые мультфильмы', 'movie', { world: true, isAnimation: true, genres: GENRE.ANIMATION, dateGte: recentFrom3Y, dateLte: today, votes: 30 }),
          makeRow('w_best_cartoons_m', 'Лучшие мультфильмы', 'movie', { world: true, isAnimation: true, genres: GENRE.ANIMATION, dateGte: y2000, dateLte: today, best: true, votes: 200 }),
          makeRow('w_new_cartoons_tv', 'Новые мультсериалы', 'tv', { world: true, isAnimation: true, genres: GENRE.ANIMATION, dateGte: recentFrom3Y, dateLte: today, votes: 15 }),
          makeRow('w_best_cartoons_tv', 'Лучшие мультсериалы', 'tv', { world: true, isAnimation: true, genres: GENRE.ANIMATION, dateGte: y2000, dateLte: today, best: true, votes: 100 })
        ]
      },
      {
        id: 'w_classic',
        group: 'classic',
        inMain: true,
        title: 'Мировая классика (1960–1999)',
        rows: [
          makeRow('w_classic_movies', 'Классика кино (1960–1999)', 'movie', { world: true, dateGte: '1960-01-01', dateLte: '1999-12-31', without: movieJunk, best: true, votes: 300 }),
          makeRow('w_classic_series', 'Классические сериалы (1960–1999)', 'tv', { world: true, dateGte: '1960-01-01', dateLte: '1999-12-31', without: tvJunk, best: true, votes: 50 }),
          makeRow('w_classic_cartoons', 'Классические мультфильмы (1960–1999)', 'movie', { world: true, isAnimation: true, genres: GENRE.ANIMATION, dateGte: '1960-01-01', dateLte: '1999-12-31', best: true, votes: 150 }),
          makeRow('w_classic_cartoons_tv', 'Классические мультсериалы (1960–1999)', 'tv', { world: true, isAnimation: true, genres: GENRE.ANIMATION, dateGte: '1960-01-01', dateLte: '1999-12-31', best: true, votes: 50 })
        ]
      },
      {
        id: 'w_genres_movie',
        group: 'movies',
        isGenreBlock: true,
        title: 'Фильмы по жанрам',
        rows: genres.movieRows
      },
      {
        id: 'w_genres_tv',
        group: 'tv',
        isGenreBlock: true,
        title: 'Сериалы по жанрам',
        rows: genres.tvRows
      }
    ];

    return cachedWorldBlocks;
  }

  function getTrBlocksConfig() {
    var today = ensureDayCache();
    if (cachedTrBlocks) return cachedTrBlocks;

    var recentFrom3Y = (new Date().getFullYear() - 3) + '-01-01';
    var y2005 = '2005-01-01';
    var trCountry = 'with_origin_country=TR&with_original_language=tr';
    var tvJunk = '99,10763,10764,10767,' + GENRE.ANIMATION;
    var movieJunk = '99,' + GENRE.ANIMATION;

    function trRow(id, title, media, opts) {
      opts.country = trCountry;
      opts.requireRuLoc = true;
      return makeRow(id, title, media, opts);
    }

    function trTvPair(id, label, genres, votesNew, votesBest) {
      return [
        trRow('tr_tv_' + id, 'Новые сериалы: ' + label, 'tv', {
          genres: genres, dateGte: recentFrom3Y, dateLte: today, without: tvJunk, votes: votesNew || 2
        }),
        trRow('tr_tv_' + id + '_best', 'Лучшие сериалы: ' + label, 'tv', {
          genres: genres, dateGte: y2005, dateLte: today, without: tvJunk, best: true, votes: votesBest || 10
        })
      ];
    }

    function trMoviePair(id, label, genres, votesNew, votesBest) {
      return [
        trRow('tr_m_' + id, 'Новые фильмы: ' + label, 'movie', {
          genres: genres, dateGte: recentFrom3Y, dateLte: today, without: movieJunk, votes: votesNew || 3
        }),
        trRow('tr_m_' + id + '_best', 'Лучшие фильмы: ' + label, 'movie', {
          genres: genres, dateGte: y2005, dateLte: today, without: movieJunk, best: true, votes: votesBest || 15
        })
      ];
    }

    var trTvGenreRows = []
      .concat(trTvPair('romcom', 'Романтические комедии', GENRE.COMEDY, 2, 10))
      .concat(trTvPair('drama', 'Мелодрамы и драмы', GENRE.DRAMA + '%7C' + GENRE.SOAP, 2, 12))
      .concat(trTvPair('family', 'Семейные саги', GENRE.FAMILY, 1, 5))
      .concat(trTvPair('history', 'Исторические и костюмированные', GENRE.TV_WAR_POLITICS, 1, 5))
      .concat(trTvPair('detective', 'Детективы и интриги', GENRE.MYSTERY + '%7C' + GENRE.CRIME, 2, 10));

    var trMovieGenreRows = []
      .concat(trMoviePair('melo', 'Мелодрамы', GENRE.MELODRAMA, 3, 15))
      .concat(trMoviePair('drama', 'Драмы', GENRE.DRAMA, 3, 20))
      .concat(trMoviePair('comedy', 'Комедии', GENRE.COMEDY, 3, 15))
      .concat(trMoviePair('family', 'Семейные и детские', GENRE.FAMILY, 2, 10))
      .concat(trMoviePair('detective', 'Детективы и триллеры', GENRE.MYSTERY + '%7C' + GENRE.THRILLER, 2, 10));

    cachedTrBlocks = [
      {
        id: 'tr_series_main',
        group: 'main',
        title: 'Турецкие сериалы',
        rows: [
          trRow('tr_new_series', 'Новые турецкие сериалы', 'tv', { dateGte: recentFrom3Y, dateLte: today, without: tvJunk, votes: 3 }),
          trRow('tr_best_series', 'Лучшие турецкие сериалы', 'tv', { dateGte: y2005, dateLte: today, without: tvJunk, best: true, votes: 15 })
        ]
      },
      {
        id: 'tr_movies_main',
        group: 'main',
        title: 'Турецкие фильмы',
        rows: [
          trRow('tr_new_movies', 'Новые турецкие фильмы', 'movie', { dateGte: recentFrom3Y, dateLte: today, without: movieJunk, votes: 3 }),
          trRow('tr_best_movies', 'Лучшие турецкие фильмы', 'movie', { dateGte: y2005, dateLte: today, without: movieJunk, best: true, votes: 20 })
        ]
      },
      {
        id: 'tr_genres_tv',
        group: 'tv',
        isGenreBlock: true,
        title: 'Турецкие сериалы по жанрам',
        rows: trTvGenreRows
      },
      {
        id: 'tr_genres_movie',
        group: 'movies',
        isGenreBlock: true,
        title: 'Турецкие фильмы по жанрам',
        rows: trMovieGenreRows
      }
    ];

    return cachedTrBlocks;
  }

  function getKrBlocksConfig() {
    var today = ensureDayCache();
    if (cachedKrBlocks) return cachedKrBlocks;

    var recentFrom3Y = (new Date().getFullYear() - 3) + '-01-01';
    var y2000 = '2000-01-01';
    var krCountry = 'with_origin_country=KR&with_original_language=ko';
    var tvJunk = '99,10763,10764,10767,' + GENRE.ANIMATION;
    var movieJunk = '99,' + GENRE.ANIMATION;

    function krRow(id, title, media, opts) {
      opts.country = krCountry;
      opts.requireRuLoc = true;
      return makeRow(id, title, media, opts);
    }

    var genres = buildUnifiedGenreRows({
      prefix: 'kr',
      world: false,
      country: krCountry,
      requireRuLoc: true,
      today: today,
      recent: recentFrom3Y,
      bestFrom: y2000,
      mVotesNew: 3,
      mNarrowVotesNew: 1,
      mVotesBest: 30,
      tvVotesNew: 2,
      tvNarrowVotesNew: 1,
      tvVotesBest: 15
    });

    cachedKrBlocks = [
      {
        id: 'kr_series_main',
        group: 'main',
        title: 'Корейские сериалы',
        rows: [
          krRow('kr_new_series', 'Новые корейские сериалы', 'tv', { dateGte: recentFrom3Y, dateLte: today, without: tvJunk, votes: 5 }),
          krRow('kr_best_series', 'Лучшие корейские сериалы', 'tv', { dateGte: y2000, dateLte: today, without: tvJunk, best: true, votes: 25 })
        ]
      },
      {
        id: 'kr_movies_main',
        group: 'main',
        title: 'Корейские фильмы',
        rows: [
          krRow('kr_new_movies', 'Новые корейские фильмы', 'movie', { dateGte: recentFrom3Y, dateLte: today, without: movieJunk, votes: 5 }),
          krRow('kr_best_movies', 'Лучшие корейские фильмы', 'movie', { dateGte: y2000, dateLte: today, without: movieJunk, best: true, votes: 40 })
        ]
      },
      {
        id: 'kr_genres_movie',
        group: 'movies',
        isGenreBlock: true,
        title: 'Корейские фильмы по жанрам',
        rows: genres.movieRows
      },
      {
        id: 'kr_genres_tv',
        group: 'tv',
        isGenreBlock: true,
        title: 'Корейские сериалы по жанрам',
        rows: genres.tvRows
      }
    ];

    return cachedKrBlocks;
  }

  function getInBlocksConfig() {
    var today = ensureDayCache();
    if (cachedInBlocks) return cachedInBlocks;

    var recentFrom3Y = (new Date().getFullYear() - 3) + '-01-01';
    var y2000 = '2000-01-01';
    var y2005 = '2005-01-01';
    var y2010 = '2010-01-01';
    var y2015 = '2015-01-01';
    var inAll = 'with_origin_country=IN&with_original_language=hi|te|ta|ml|kn';
    var inHindi = 'with_origin_country=IN&with_original_language=hi';
    var inSouth = 'with_origin_country=IN&with_original_language=te|ta|ml|kn';
    var tvJunk = '99,10763,10764,10767,' + GENRE.ANIMATION;
    var movieJunk = '99,' + GENRE.ANIMATION;

    function inRow(id, title, media, opts) {
      opts.country = opts.country || inAll;
      opts.requireRuLoc = true;
      return makeRow(id, title, media, opts);
    }

    var movieGenreDefs = [
      { key: 'action', name: 'Боевики и масала-экшен', genres: String(GENRE.ACTION) },
      { key: 'romance', name: 'Мелодрамы и романтика', genres: String(GENRE.MELODRAMA) },
      { key: 'thriller', name: 'Триллеры и детективы', genres: GENRE.THRILLER + '|' + GENRE.MYSTERY },
      { key: 'crime', name: 'Криминальные драмы', genres: String(GENRE.CRIME) },
      { key: 'comedy', name: 'Комедии и семейное кино', genres: GENRE.COMEDY + '|' + GENRE.FAMILY },
      { key: 'history', name: 'Исторические эпосы и военные драмы', genres: GENRE.HISTORY + '|' + GENRE.WAR },
      { key: 'music', name: 'Музыкальные фильмы', genres: String(GENRE.MUSIC) },
      { key: 'scifi', name: 'Фантастика, фэнтези и мистика', genres: GENRE.SCIFI + '|' + GENRE.FANTASY + '|' + GENRE.HORROR }
    ];

    var movieGenreRows = [];
    for (var i = 0; i < movieGenreDefs.length; i++) {
      var g = movieGenreDefs[i];
      movieGenreRows.push(inRow('in_m_' + g.key + '_new', g.name + ' — новинки', 'movie', {
        dateGte: recentFrom3Y, dateLte: today, genres: g.genres, without: movieJunk, votes: 2
      }));
      movieGenreRows.push(inRow('in_m_' + g.key + '_best', g.name + ' — лучшее', 'movie', {
        dateGte: y2000, dateLte: today, genres: g.genres, without: movieJunk, best: true, votes: 15
      }));
    }

    cachedInBlocks = [
      {
        id: 'in_movies_main',
        group: 'main',
        title: 'Индийские фильмы',
        rows: [
          inRow('in_new_movies', 'Новые индийские фильмы', 'movie', { dateGte: recentFrom3Y, dateLte: today, without: movieJunk, votes: 5 }),
          inRow('in_best_movies', 'Лучшие индийские фильмы', 'movie', { dateGte: y2000, dateLte: today, without: movieJunk, best: true, votes: 35 }),
          inRow('in_south_blockbusters', 'Южноиндийские блокбастеры', 'movie', { country: inSouth, dateGte: y2010, dateLte: today, genres: GENRE.ACTION + '|' + GENRE.ADVENTURE + '|' + GENRE.THRILLER, without: movieJunk, best: true, votes: 18 }),
          inRow('in_main_thrillers', 'Индийские триллеры и детективы', 'movie', { dateGte: y2005, dateLte: today, genres: GENRE.THRILLER + '|' + GENRE.MYSTERY, without: movieJunk, best: true, votes: 18 }),
          inRow('in_classic_movies', 'Классика индийского кино (до 2000 г.)', 'movie', { dateGte: '1950-01-01', dateLte: '1999-12-31', without: movieJunk, best: true, votes: 12 })
        ]
      },
      {
        id: 'in_series_main',
        group: 'main',
        title: 'Индийские сериалы',
        rows: [
          inRow('in_best_series', 'Лучшие индийские сериалы', 'tv', { dateGte: y2015, dateLte: today, without: tvJunk, best: true, votes: 10 })
        ]
      },
      {
        id: 'in_genres_movie',
        group: 'movies',
        isGenreBlock: true,
        title: 'Индийские фильмы по жанрам',
        rows: movieGenreRows
      },
      {
        id: 'in_regions_block',
        group: 'regions',
        title: 'Болливуд и Южная Индия',
        rows: [
          inRow('in_bollywood_new', 'Болливуд (хинди) — новинки', 'movie', { country: inHindi, dateGte: recentFrom3Y, dateLte: today, without: movieJunk, votes: 3 }),
          inRow('in_bollywood_best', 'Болливуд (хинди) — лучшее', 'movie', { country: inHindi, dateGte: y2000, dateLte: today, without: movieJunk, best: true, votes: 30 }),
          inRow('in_south_new', 'Южная Индия (телугу, тамильский, малаялам, каннада) — новинки', 'movie', { country: inSouth, dateGte: recentFrom3Y, dateLte: today, without: movieJunk, votes: 3 }),
          inRow('in_south_best', 'Южная Индия — лучшее', 'movie', { country: inSouth, dateGte: y2000, dateLte: today, without: movieJunk, best: true, votes: 25 })
        ]
      },
      {
        id: 'in_genres_tv',
        group: 'tv',
        isGenreBlock: true,
        title: 'Индийские сериалы',
        rows: [
          inRow('in_new_series', 'Новые индийские сериалы', 'tv', { dateGte: recentFrom3Y, dateLte: today, without: tvJunk, votes: 2 }),
          inRow('in_tv_best_all', 'Лучшие индийские сериалы', 'tv', { dateGte: y2015, dateLte: today, without: tvJunk, best: true, votes: 10 }),
          inRow('in_tv_crime', 'Криминал и триллеры (индийские сериалы)', 'tv', { dateGte: y2015, dateLte: today, genres: GENRE.CRIME + '|' + GENRE.MYSTERY, without: tvJunk, best: true, votes: 5 }),
          inRow('in_tv_drama', 'Драмы и мелодрамы (индийские сериалы)', 'tv', { dateGte: y2015, dateLte: today, genres: String(GENRE.DRAMA), without: tvJunk, best: true, votes: 5 }),
          inRow('in_tv_comedy', 'Комедии (индийские сериалы)', 'tv', { dateGte: y2015, dateLte: today, genres: String(GENRE.COMEDY), without: tvJunk, best: true, votes: 5 })
        ]
      }
    ];

    return cachedInBlocks;
  }

  function getAnimeBlocksConfig() {
    var today = ensureDayCache();
    if (cachedAnimeBlocks) return cachedAnimeBlocks;

    var recentFrom3Y = (new Date().getFullYear() - 3) + '-01-01';
    var y2000 = '2000-01-01';
    var y1985 = '1985-01-01';
    var jpCountry = 'with_origin_country=JP&with_original_language=ja';
    // Исключаем боевики, криминал, ужасы, войну и ток-шоу
    var animeTvWithout = '10759,80,27,10768,99,10763,10764,10767';
    var animeMovieWithout = '28,53,80,27,10752,99';

    function animeRow(id, title, media, opts) {
      opts.country = jpCountry;
      opts.requireRuLoc = true;
      if (!opts.subFilter) opts.subFilter = 'anime_girls';
      return makeRow(id, title, media, opts);
    }

    function animeTvPair(id, label, genres, votesNew, votesBest, subFilter) {
      return [
        animeRow('anime_tv_' + id, 'Новые аниме-сериалы: ' + label, 'tv', {
          genres: genres, dateGte: recentFrom3Y, dateLte: today,
          without: animeTvWithout, votes: votesNew !== undefined ? votesNew : 1, subFilter: subFilter || 'anime_girls'
        }),
        animeRow('anime_tv_' + id + '_best', 'Лучшие аниме-сериалы: ' + label, 'tv', {
          genres: genres, dateGte: y2000, dateLte: today,
          without: animeTvWithout, best: true, votes: votesBest !== undefined ? votesBest : 10, subFilter: subFilter || 'anime_girls'
        })
      ];
    }

    function animeMoviePair(id, label, genres, votesNew, votesBest) {
      return [
        animeRow('anime_m_' + id, 'Новые аниме-фильмы: ' + label, 'movie', {
          genres: genres, dateGte: recentFrom3Y, dateLte: today,
          without: animeMovieWithout, votes: votesNew !== undefined ? votesNew : 1
        }),
        animeRow('anime_m_' + id + '_best', 'Лучшие аниме-фильмы: ' + label, 'movie', {
          genres: genres, dateGte: y1985, dateLte: today,
          without: animeMovieWithout, best: true, votes: votesBest !== undefined ? votesBest : 15
        })
      ];
    }

    var animeTvGenreRows = []
      .concat(animeTvPair('romcom', 'Романтические комедии', GENRE.ANIMATION + ',' + GENRE.COMEDY + ',' + GENRE.DRAMA, 1, 8))
      .concat(animeTvPair('drama', 'Мелодрамы и драмы', GENRE.ANIMATION + ',' + GENRE.DRAMA, 1, 10))
      .concat(animeTvPair('fantasy', 'Фэнтези и магия', GENRE.ANIMATION + ',' + GENRE.TV_SCIFI_FANTASY, 1, 10, 'anime_girls_fantasy'))
      .concat(animeTvPair('comedy', 'Комедии и повседневность', GENRE.ANIMATION + ',' + GENRE.COMEDY, 1, 10))
      .concat(animeTvPair('family', 'Семейные и добрые', GENRE.ANIMATION + ',' + GENRE.FAMILY, 1, 5));

    var animeMovieGenreRows = []
      .concat(animeMoviePair('melo', 'Романтика и мелодрамы', GENRE.ANIMATION + ',' + GENRE.MELODRAMA, 1, 10))
      .concat(animeMoviePair('fantasy', 'Фэнтези и сказки', GENRE.ANIMATION + ',' + GENRE.FANTASY, 1, 15))
      .concat(animeMoviePair('drama', 'Трогательные драмы', GENRE.ANIMATION + ',' + GENRE.DRAMA, 1, 15))
      .concat(animeMoviePair('comedy', 'Лёгкие комедии', GENRE.ANIMATION + ',' + GENRE.COMEDY, 1, 10))
      .concat(animeMoviePair('family', 'Семейные и добрые', GENRE.ANIMATION + ',' + GENRE.FAMILY, 1, 10));

    cachedAnimeBlocks = [
      {
        id: 'anime_rom_main',
        group: 'main',
        title: 'Романтические аниме-сериалы',
        rows: [
          animeRow('anime_new_rom_series', 'Новые романтические аниме-сериалы', 'tv', {
            genres: GENRE.ANIMATION + ',' + GENRE.DRAMA, dateGte: recentFrom3Y, dateLte: today, without: animeTvWithout, votes: 1
          }),
          animeRow('anime_best_rom_series', 'Лучшие романтические аниме-сериалы', 'tv', {
            genres: GENRE.ANIMATION + ',' + GENRE.DRAMA, dateGte: y2000, dateLte: today, without: animeTvWithout, best: true, votes: 15
          })
        ]
      },
      {
        id: 'anime_cozy_main',
        group: 'main',
        title: 'Добрые и повседневные аниме-сериалы',
        rows: [
          animeRow('anime_new_cozy_series', 'Новые добрые и повседневные аниме-сериалы', 'tv', {
            genres: GENRE.ANIMATION + ',' + GENRE.COMEDY, dateGte: recentFrom3Y, dateLte: today, without: animeTvWithout, votes: 1
          }),
          animeRow('anime_best_cozy_series', 'Лучшие добрые и повседневные аниме-сериалы', 'tv', {
            genres: GENRE.ANIMATION + ',' + GENRE.COMEDY, dateGte: y2000, dateLte: today, without: animeTvWithout, best: true, votes: 15
          })
        ]
      },
      {
        id: 'anime_movies_main',
        group: 'main',
        title: 'Аниме-фильмы (романтика, сказки, классика)',
        rows: [
          animeRow('anime_new_movies', 'Новые аниме-фильмы', 'movie', {
            genres: GENRE.ANIMATION, dateGte: recentFrom3Y, dateLte: today, without: animeMovieWithout, votes: 1
          }),
          animeRow('anime_best_movies', 'Лучшие аниме-фильмы', 'movie', {
            genres: GENRE.ANIMATION, dateGte: y1985, dateLte: today, without: animeMovieWithout, best: true, votes: 20
          })
        ]
      },
      {
        id: 'anime_genres_tv',
        group: 'tv',
        isGenreBlock: true,
        title: 'Аниме-сериалы по жанрам',
        rows: animeTvGenreRows
      },
      {
        id: 'anime_genres_movie',
        group: 'movies',
        isGenreBlock: true,
        title: 'Аниме-фильмы по жанрам',
        rows: animeMovieGenreRows
      }
    ];

    return cachedAnimeBlocks;
  }

  function getShowsBlocksConfig() {
    var today = ensureDayCache();
    if (cachedShowsBlocks) return cachedShowsBlocks;

    var recentFrom3Y = (new Date().getFullYear() - 3) + '-01-01';
    var y2005 = '2005-01-01';
    var ruCountry = 'with_origin_country=RU&with_original_language=ru';
    var showsWithout = '16,10763';
    var showsAllGenres = '10764%7C10767';
    var humorWithout = '16,10763,18,10766,80,27,10759,10765';

    // Для российских шоу в TMDB vote_count часто равен 0, поэтому не ставим vote_count.gte,
    // а для «Лучших» сортируем по popularity.desc — так ряды быстро и надёжно наполняются.
    function showRow(id, title, opts) {
      opts.country = ruCountry;
      if (!opts.without) opts.without = showsWithout;
      if (opts.best && !opts.sortBy) opts.sortBy = 'popularity.desc';
      return makeRow(id, title, 'tv', opts);
    }

    var rNewAll = showRow('shows_new_all', 'Новые ТВ- и онлайн-шоу', {
      genres: showsAllGenres, dateGte: recentFrom3Y, dateLte: today
    });
    var rBestAll = showRow('shows_best_all', 'Лучшие ТВ- и онлайн-шоу', {
      genres: showsAllGenres, dateGte: y2005, dateLte: today, best: true
    });
    var rNewHumor = showRow('shows_new_humor', 'Новые юмористические шоу и стендап', {
      genres: String(GENRE.COMEDY), without: humorWithout, dateGte: recentFrom3Y, dateLte: today, subFilter: 'shows_humor'
    });
    var rBestHumor = showRow('shows_best_humor', 'Лучшие юмористические шоу и стендап', {
      genres: String(GENRE.COMEDY), without: humorWithout, dateGte: y2005, dateLte: today, best: true, subFilter: 'shows_humor'
    });
    var rNewEnt = showRow('shows_new_ent', 'Новые развлекательные, танцевальные и музыкальные шоу', {
      genres: showsAllGenres, dateGte: recentFrom3Y, dateLte: today, subFilter: 'shows_entertainment'
    });
    var rBestEnt = showRow('shows_best_ent', 'Лучшие развлекательные, танцевальные и музыкальные шоу', {
      genres: showsAllGenres, dateGte: y2005, dateLte: today, best: true, subFilter: 'shows_entertainment'
    });
    var rNewQuiz = showRow('shows_new_quiz', 'Новые интеллектуальные шоу и телеигры', {
      genres: showsAllGenres, dateGte: recentFrom3Y, dateLte: today, subFilter: 'shows_quiz'
    });
    var rBestQuiz = showRow('shows_best_quiz', 'Лучшие интеллектуальные шоу и телеигры', {
      genres: showsAllGenres, dateGte: '1990-01-01', dateLte: today, best: true, subFilter: 'shows_quiz'
    });
    var rNewReality = showRow('shows_new_reality', 'Новые реалити-шоу', {
      genres: '10764', dateGte: recentFrom3Y, dateLte: today
    });
    var rBestReality = showRow('shows_best_reality', 'Лучшие реалити-шоу', {
      genres: '10764', dateGte: y2005, dateLte: today, best: true
    });

    var genreRows = [
      rNewHumor, rBestHumor,
      rNewEnt, rBestEnt,
      rNewQuiz, rBestQuiz,
      rNewReality, rBestReality,
      showRow('shows_g_talk', 'Новые шоу: Ток-шоу, интервью и онлайн-проекты', {
        genres: '10767', dateGte: recentFrom3Y, dateLte: today
      }),
      showRow('shows_g_talk_best', 'Лучшие шоу: Ток-шоу, интервью и онлайн-проекты', {
        genres: '10767', dateGte: y2005, dateLte: today, best: true
      }),
      showRow('shows_g_doc', 'Новые шоу: Документальные, тревел и расследования', {
        genres: '99', dateGte: recentFrom3Y, dateLte: today
      }),
      showRow('shows_g_doc_best', 'Лучшие шоу: Документальные, тревел и расследования', {
        genres: '99', dateGte: y2005, dateLte: today, best: true
      }),
      showRow('shows_g_classic', 'Культовые и классические шоу (до 2015)', {
        genres: showsAllGenres, dateLte: '2015-12-31', best: true
      })
    ];

    cachedShowsBlocks = [
      { id: 'shows_main_all', group: 'main', title: 'ТВ- и онлайн-шоу (Новые и лучшие)', rows: [rNewAll, rBestAll] },
      { id: 'shows_main_humor', group: 'main', title: 'Юмористические шоу и стендап', rows: [rNewHumor, rBestHumor] },
      { id: 'shows_main_ent', group: 'main', title: 'Развлекательные, танцевальные и музыкальные', rows: [rNewEnt, rBestEnt] },
      { id: 'shows_main_quiz', group: 'main', title: 'Интеллектуальные шоу и телеигры', rows: [rNewQuiz, rBestQuiz] },
      { id: 'shows_main_reality', group: 'main', title: 'Реалити-шоу', rows: [rNewReality, rBestReality] },
      { id: 'shows_genres_block', group: 'genres', isGenreBlock: true, title: 'ТВ-шоу по направлениям', rows: genreRows }
    ];

    return cachedShowsBlocks;
  }

  function getBlocksForScope(scope) {
    if (scope === 'world') return getWorldBlocksConfig();
    if (scope === 'tr') return getTrBlocksConfig();
    if (scope === 'kr') return getKrBlocksConfig();
    if (scope === 'in') return getInBlocksConfig();
    if (scope === 'anime') return getAnimeBlocksConfig();
    if (scope === 'shows') return getShowsBlocksConfig();
    return getRuBlocksConfig();
  }

  function getAllBlocksFlat() {
    ensureDayCache();
    if (cachedAllBlocksFlat) return cachedAllBlocksFlat;
    cachedAllBlocksFlat = getRuBlocksConfig()
      .concat(getWorldBlocksConfig())
      .concat(getTrBlocksConfig())
      .concat(getKrBlocksConfig())
      .concat(getInBlocksConfig())
      .concat(getAnimeBlocksConfig())
      .concat(getShowsBlocksConfig());
    return cachedAllBlocksFlat;
  }

  // --- Реестр всех рядов и раздел «Комбинация» ---

  function getTagForBlock(scope, block) {
    if (scope === 'world') return '[Мир]';
    if (scope === 'tr') return '[Турция]';
    if (scope === 'kr') return '[Корея]';
    if (scope === 'in') return '[Индия]';
    if (scope === 'anime') return '[Аниме]';
    if (scope === 'shows') return '[ТВ-шоу]';
    if (block && block.id === 'ru_soviet') return '[СССР]';
    return '[Наше]';
  }

  function buildLabeledTitle(title, tag) {
    if (!tag) return title;
    if (tag === '[СССР]' && /советск/i.test(title)) return title;
    if (tag === '[Турция]' && /турецк/i.test(title)) return title;
    if (tag === '[Корея]' && /корейск/i.test(title)) return title;
    if (tag === '[Индия]' && /индийск|болливуд|южноинд|южная индия/i.test(title)) return title;
    if (tag === '[Аниме]' && /аниме/i.test(title)) return title;
    if (tag === '[ТВ-шоу]' && /шоу|телеигр/i.test(title)) return title;
    return title + ' ' + tag;
  }

  function getAllRowsIndex() {
    ensureDayCache();
    if (cachedRowsIndex) return cachedRowsIndex;
    var map = {};
    var scopes = ['ru', 'world', 'tr', 'kr', 'in', 'anime', 'shows'];
    for (var s = 0; s < scopes.length; s++) {
      var scope = scopes[s];
      var blocks = getBlocksForScope(scope);
      for (var i = 0; i < blocks.length; i++) {
        var block = blocks[i];
        var tag = getTagForBlock(scope, block);
        for (var j = 0; j < block.rows.length; j++) {
          var row = block.rows[j];
          if (!map[row.id]) {
            map[row.id] = {
              row: row,
              tag: tag,
              labeledTitle: buildLabeledTitle(row.title, tag),
              blockTitle: block.title,
              scope: scope
            };
          }
        }
      }
    }
    cachedRowsIndex = map;
    return map;
  }

  function getCustomComboRowIds() {
    var index = getAllRowsIndex();
    var saved = null;
    try {
      saved = Lampa.Storage.get(PLUGIN_ID + '_combo_rows', null);
      if (typeof saved === 'string') saved = JSON.parse(saved);
    } catch (e) {
      saved = null;
    }

    if (!Array.isArray(saved) || !saved.length) {
      return DEFAULT_COMBO_ROWS.slice();
    }

    var out = [];
    var seen = {};
    for (var i = 0; i < saved.length; i++) {
      var id = mapLegacyRowId(saved[i]);
      if (index[id] && !seen[id]) {
        seen[id] = true;
        out.push(id);
      }
    }
      if (out.length === OLD_6_DEFAULT_COMBO_ROWS.length) {
        var sameAsOld6 = true;
        for (var oi = 0; oi < OLD_6_DEFAULT_COMBO_ROWS.length; oi++) {
          if (out[oi] !== OLD_6_DEFAULT_COMBO_ROWS[oi]) { sameAsOld6 = false; break; }
        }
        if (sameAsOld6) {
          saveCustomComboRowIds(DEFAULT_COMBO_ROWS.slice());
          return DEFAULT_COMBO_ROWS.slice();
        }
      }
      return out.length ? out : DEFAULT_COMBO_ROWS.slice();
  }

  function saveCustomComboRowIds(ids) {
    try {
      Lampa.Storage.set(PLUGIN_ID + '_combo_rows', ids);
    notifySettingChanged('settings');
    } catch (e) {
      logWarn('saveCustomComboRowIds', e);
    }
  }

  // Устаревшая миграция v30-v44 удалена в v56 (mapLegacyRowId сохранён для импорта старых бэкапов)

  function cloneLabeledRow(entry) {
    return {
      id: entry.row.id,
      title: entry.labeledTitle,
      endpoint: entry.row.endpoint,
      isBest: entry.row.isBest,
      excludeOwn: entry.row.excludeOwn,
      requireRuLoc: entry.row.requireRuLoc,
      isWorldAnimation: entry.row.isWorldAnimation,
      subFilter: entry.row.subFilter || ''
    };
  }

  function shouldShowWatchingRow() {
    repairStoredCardLists();
    return getBool('show_watching_now', true) && getWatchingList().length > 0;
  }

  function shouldShowFavoritesRow() {
    repairStoredCardLists();
    return getBool('show_favorites_now', true) && getFavoritesList().length > 0;
  }

  function getRowOriginBucket(rowId) {
    if (typeof rowId !== 'string') return 'other';
    if (rowId.indexOf('ru_') === 0 || rowId.indexOf('soviet_') === 0) return 'ru';
    if (rowId.indexOf('w_') === 0) return 'world';
    return 'other';
  }

  function reorderRuWorldBlocks(rowIds) {
    if (!Array.isArray(rowIds) || rowIds.length < 2) return rowIds;
    var runs = [];
    for (var i = 0; i < rowIds.length; i++) {
      var id = rowIds[i];
      var bucket = getRowOriginBucket(id);
      if (runs.length && runs[runs.length - 1].bucket === bucket) {
        runs[runs.length - 1].ids.push(id);
      } else {
        runs.push({ bucket: bucket, ids: [id] });
      }
    }

    var out = [];
    for (var r = 0; r < runs.length; r++) {
      if (r + 1 < runs.length && runs[r].bucket === 'ru' && runs[r + 1].bucket === 'world') {
        out = out.concat(runs[r + 1].ids, runs[r].ids);
        r += 1;
      } else {
        out = out.concat(runs[r].ids);
      }
    }
    return out;
  }

  function buildPartsForCombo(presetId, gen) {
    var index = getAllRowsIndex();
    var batch = createScreenBatch(gen);
    var parts = [];

    if (shouldShowWatchingRow()) {
      parts.push(makeWatchingNowPart());
    }
    if (typeof shouldShowFriendsRecsRow === 'function' && shouldShowFriendsRecsRow()) {
      parts.push(makeFriendsRecsPart());
    }
    if (shouldShowFavoritesRow()) {
      parts.push(makeFavoritesPart());
    }

    var rowIds;
    if (presetId === 'default') {
      rowIds = getCustomComboRowIds();
    } else {
      var preset = findComboPreset(presetId);
      if (preset) {
        var forceSoviet = (presetId === 'family' || presetId === 'golden');
        var enabledPresetRows = preset.rows.filter(function (id) {
          if (forceSoviet && id.indexOf('soviet_') === 0) return true;
          return getBool('row_' + id, true);
        });
        rowIds = enabledPresetRows.length ? enabledPresetRows : preset.rows.slice();
      } else {
        rowIds = getCustomComboRowIds();
      }
    }

    if (getBool('world_first', false)) {
      rowIds = reorderRuWorldBlocks(rowIds);
    }

    var comboRows = [];
    for (var i = 0; i < rowIds.length; i++) {
      var entry = index[rowIds[i]];
      if (!entry) continue;
      comboRows.push(cloneLabeledRow(entry));
    }
    comboRows = prepareRowsForScreen(comboRows);
    for (var ci = 0; ci < comboRows.length; ci++) {
      parts.push(makeTmdbPart(comboRows[ci], batch));
    }

    if (!parts.length) {
      var fallbackIds = getBool('world_first', false)
        ? reorderRuWorldBlocks(DEFAULT_COMBO_ROWS.slice())
        : DEFAULT_COMBO_ROWS.slice();
      for (var k = 0; k < fallbackIds.length; k++) {
        var defEntry = index[fallbackIds[k]];
        if (defEntry) parts.push(makeTmdbPart(cloneLabeledRow(defEntry), batch));
      }
    }
    return parts;
  }


  function buildPartsForKidsHome(age, gen) {
    var isSmall = age === '0_6';
    var index = getAllRowsIndex();
    var batch = createScreenBatch(gen);
    var parts = [];
    if (shouldShowWatchingRow()) parts.push(makeWatchingNowPart());
    if (typeof shouldShowFriendsRecsRow === 'function' && shouldShowFriendsRecsRow()) parts.push(makeFriendsRecsPart());
    if (shouldShowFavoritesRow()) parts.push(makeFavoritesPart());

    // Единое правило порядка на обоих детских экранах: всегда сначала Наши -> Советские -> Мировые.
    // 0-6: упор на добрые мультсериалы, советскую классику и полнометражные мультфильмы без экшена/фантастики.
    // 7-12: полнометражные мультфильмы, семейное/детское кино, приключения и семейное аниме.
    var ids = isSmall
      ? [
          'ru_best_cartoons_tv', 'ru_new_cartoons_tv',
          'soviet_cartoons_movie', 'soviet_cartoons_tv',
          'ru_best_cartoons_m', 'ru_new_cartoons_m',
          'w_best_cartoons_tv', 'w_new_cartoons_tv',
          'w_classic_cartoons', 'w_best_cartoons_m'
        ]
      : [
          'ru_best_cartoons_m', 'ru_new_cartoons_m',
          'ru_g_family', 'soviet_kids',
          'ru_best_cartoons_tv',
          'w_best_cartoons_m', 'w_new_cartoons_m',
          'w_g_family', 'w_best_cartoons_tv',
          'a_best_movies', 'w_classic_cartoons'
        ];
    var rows = collectLabeledRowsByIds(ids, index, false);
    for (var i = 0; i < rows.length; i++) {
      parts.push(makeTmdbPart(rows[i], batch));
    }
    return parts;
  }

  function buildPartsForCartoons(subMode, gen) {
    var index = getAllRowsIndex();
    var batch = createScreenBatch(gen);
    var parts = [];
    if (shouldShowWatchingRow()) parts.push(makeWatchingNowPart());
    if (typeof shouldShowFriendsRecsRow === 'function' && shouldShowFriendsRecsRow()) parts.push(makeFriendsRecsPart());
    if (shouldShowFavoritesRow()) parts.push(makeFavoritesPart());

    var ids;
    if (subMode === 'movie') {
      ids = ['ru_new_cartoons_m', 'ru_best_cartoons_m', 'soviet_cartoons_movie', 'w_new_cartoons_m', 'w_best_cartoons_m', 'w_classic_cartoons'];
    } else if (subMode === 'tv') {
      ids = ['ru_new_cartoons_tv', 'ru_best_cartoons_tv', 'soviet_cartoons_tv', 'w_new_cartoons_tv', 'w_best_cartoons_tv', 'w_classic_cartoons_tv'];
    } else if (subMode === 'soviet_kids') {
      ids = ['soviet_cartoons_movie', 'soviet_cartoons_tv', 'soviet_kids'];
    } else {
      ids = [
        'ru_new_cartoons_m', 'ru_best_cartoons_m',
        'ru_new_cartoons_tv', 'ru_best_cartoons_tv',
        'soviet_cartoons_movie', 'soviet_cartoons_tv', 'soviet_kids',
        'w_new_cartoons_m', 'w_best_cartoons_m',
        'w_new_cartoons_tv', 'w_best_cartoons_tv',
        'w_classic_cartoons', 'w_classic_cartoons_tv'
      ];
    }
    if (getBool('world_first', false) && subMode !== 'soviet_kids') {
      ids = reorderRuWorldBlocks(ids);
    }
    var rows = collectLabeledRowsByIds(ids, index, false);
    if (subMode !== 'soviet_kids') rows = prepareRowsForScreen(rows);
    for (var i = 0; i < rows.length; i++) {
      parts.push(makeTmdbPart(rows[i], batch));
    }
    return parts;
  }


  function buildPartsForEastAsia(gen) {
    var index = getAllRowsIndex();
    var batch = createScreenBatch(gen);
    var parts = [];
    if (shouldShowWatchingRow()) parts.push(makeWatchingNowPart());
    if (typeof shouldShowFriendsRecsRow === 'function' && shouldShowFriendsRecsRow()) parts.push(makeFriendsRecsPart());
    if (shouldShowFavoritesRow()) parts.push(makeFavoritesPart());

    var ids = [
      'tr_new_tv', 'tr_best_tv', 'tr_best_movies',
      'kr_new_tv', 'kr_best_tv', 'kr_best_movies',
      'in_new_movies', 'in_best_movies',
      'a_new_tv', 'a_best_tv', 'a_best_movies'
    ];
    var rows = collectLabeledRowsByIds(ids, index, false);
    rows = prepareRowsForScreen(rows);
    for (var i = 0; i < rows.length; i++) {
      parts.push(makeTmdbPart(rows[i], batch));
    }
    return parts;
  }

  function buildPartsForAnimeAction(gen) {
    var today = ensureDayCache();
    var recentFrom3Y = (new Date().getFullYear() - 3) + '-01-01';
    var y2000 = '2000-01-01';
    var jp = 'with_origin_country=JP&with_original_language=ja';
    var batch = createScreenBatch(gen);
    var parts = [];
    if (shouldShowWatchingRow()) parts.push(makeWatchingNowPart());
    if (typeof shouldShowFriendsRecsRow === 'function' && shouldShowFriendsRecsRow()) parts.push(makeFriendsRecsPart());
    if (shouldShowFavoritesRow()) parts.push(makeFavoritesPart());
    var rows = [
      makeRow('anime_act_new_tv', 'Новые экшен-аниме сериалы', 'tv', { country: jp, genres: '16,10759', dateGte: recentFrom3Y, dateLte: today, votes: 5, requireRuLoc: true }),
      makeRow('anime_act_best_tv', 'Лучшие экшен-аниме сериалы', 'tv', { country: jp, genres: '16,10759', dateGte: y2000, dateLte: today, best: true, votes: 40, requireRuLoc: true }),
      makeRow('anime_act_scifi_tv', 'Аниме: Фантастика и киберпанк', 'tv', { country: jp, genres: '16,10765', dateGte: y2000, dateLte: today, best: true, votes: 30, requireRuLoc: true }),
      makeRow('anime_act_mystery_tv', 'Аниме: Триллеры и детективы', 'tv', { country: jp, genres: '16,9648', dateGte: y2000, dateLte: today, best: true, votes: 25, requireRuLoc: true }),
      makeRow('anime_act_movies', 'Аниме-фильмы: Экшен и фантастика', 'movie', { country: jp, genres: '16,28', dateGte: y2000, dateLte: today, best: true, votes: 30, requireRuLoc: true })
    ];
    rows = prepareRowsForScreen(rows);
    for (var i = 0; i < rows.length; i++) {
      parts.push(makeTmdbPart(rows[i], batch));
    }
    return parts;
  }

  function collectLabeledRowsByIds(ids, index, respectEnabled) {
    var out = [];
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var entry = index[id];
      if (!entry) continue;
      if (respectEnabled && !getBool('row_' + id, true)) continue;
      out.push(cloneLabeledRow(entry));
    }
    return out;
  }

  function collectLabeledGenreRows(scope, groupName, index, bestPos) {
    var blocks = getBlocksForScope(scope);
    var out = [];
    for (var i = 0; i < blocks.length; i++) {
      var block = blocks[i];
      if (block.group !== groupName) continue;
      var rows = [];
      for (var j = 0; j < block.rows.length; j++) {
        var row = block.rows[j];
        if (!getBool('row_' + row.id, true)) continue;
        var entry = index[row.id];
        if (entry) rows.push(cloneLabeledRow(entry));
      }
      if (block.isGenreBlock && bestPos !== 'default') {
        rows = applyBestPositionToRows(rows, bestPos);
      }
      out = out.concat(rows);
    }
    return out;
  }

  function buildPartsForCombinedMedia(mediaType, subview, gen) {
    var index = getAllRowsIndex();
    var bestPos = getBestPosition();
    var worldFirst = getBool('world_first', false);
    var batch = createScreenBatch(gen);
    var parts = [];

    if (shouldShowWatchingRow()) {
      parts.push(makeWatchingNowPart());
    }
    if (typeof shouldShowFriendsRecsRow === 'function' && shouldShowFriendsRecsRow()) {
      parts.push(makeFriendsRecsPart());
    }
    if (shouldShowFavoritesRow()) {
      parts.push(makeFavoritesPart());
    }

    var ruRows = [];
    var worldRows = [];

    if (subview === 'main') {
      var ruModernIds = mediaType === 'tv' ? ['ru_new_series', 'ru_best_series'] : ['ru_new_movies', 'ru_best_movies'];
      var ruExtraIds = mediaType === 'tv' ? ['soviet_series'] : ['soviet_movies', 'soviet_kids'];
      var wModernIds = mediaType === 'tv' ? ['w_new_series', 'w_best_series'] : ['w_new_movies', 'w_best_movies'];
      var wExtraIds = mediaType === 'tv' ? ['w_classic_series'] : ['w_classic_movies'];

      var ruModern = collectLabeledRowsByIds(ruModernIds, index, true);
      if (bestPos !== 'default') ruModern = applyBestPositionToRows(ruModern, bestPos);
      ruRows = ruModern.concat(collectLabeledRowsByIds(ruExtraIds, index, true));

      var wModern = collectLabeledRowsByIds(wModernIds, index, true);
      if (bestPos !== 'default') wModern = applyBestPositionToRows(wModern, bestPos);
      worldRows = wModern.concat(collectLabeledRowsByIds(wExtraIds, index, true));
    } else {
      var groupName = mediaType === 'tv' ? 'tv' : 'movies';
      ruRows = collectLabeledGenreRows('ru', groupName, index, bestPos);
      worldRows = collectLabeledGenreRows('world', groupName, index, bestPos);
    }

    var ordered = prepareRowsForScreen(worldFirst ? worldRows.concat(ruRows) : ruRows.concat(worldRows));
    for (var i = 0; i < ordered.length; i++) {
      parts.push(makeTmdbPart(ordered[i], batch));
    }

    if (!parts.length) {
      var fallbackId = mediaType === 'tv'
        ? (worldFirst ? 'w_new_series' : 'ru_new_series')
        : (worldFirst ? 'w_new_movies' : 'ru_new_movies');
      if (index[fallbackId]) parts.push(makeTmdbPart(cloneLabeledRow(index[fallbackId]), batch));
    }
    return parts;
  }

  // --- Порядок рядов для главных страниц («Наше кино», «Мир», «Турецкое», «Корейское») ---

  function getMainRowsMap(scope) {
    var blocks = getBlocksForScope(scope);
    var map = {};
    var defaultOrder = [];

    for (var i = 0; i < blocks.length; i++) {
      var block = blocks[i];
      if (block.group !== 'main' && !block.inMain) continue;
      for (var j = 0; j < block.rows.length; j++) {
        var row = block.rows[j];
        if (!map[row.id]) {
          map[row.id] = {
            row: row,
            blockId: block.id,
            blockTitle: block.title,
            isBest: !!row.isBest
          };
          defaultOrder.push(row.id);
        }
      }
    }
    return { map: map, defaultOrder: defaultOrder };
  }

  function getOrderStorageKey(scope) {
    return PLUGIN_ID + '_order_' + scope;
  }

  function hasCustomMainOrder(scope) {
    try {
      var saved = Lampa.Storage.get(getOrderStorageKey(scope), null);
      if (typeof saved === 'string') saved = JSON.parse(saved);
      return Array.isArray(saved) && saved.length > 0;
    } catch (e) {
      return false;
    }
  }

  function getSavedMainOrder(scope) {
    var data = getMainRowsMap(scope);
    var map = data.map;
    var defaultOrder = data.defaultOrder;
    var saved = null;

    try {
      saved = Lampa.Storage.get(getOrderStorageKey(scope), null);
      if (typeof saved === 'string') saved = JSON.parse(saved);
    } catch (e) {
      saved = null;
    }

    if (!Array.isArray(saved) || !saved.length) return defaultOrder.slice();

    var result = [];
    var seen = {};
    for (var i = 0; i < saved.length; i++) {
      var id = mapLegacyRowId(saved[i]);
      if (map[id] && !seen[id]) {
        seen[id] = true;
        result.push(id);
      }
    }
    for (var j = 0; j < defaultOrder.length; j++) {
      var defId = defaultOrder[j];
      if (!seen[defId]) {
        seen[defId] = true;
        result.push(defId);
      }
    }
    return result;
  }

  function saveMainOrder(scope, order) {
    try {
      Lampa.Storage.set(getOrderStorageKey(scope), order);
    notifySettingChanged('settings');
    } catch (e) {
      logWarn('saveMainOrder', e);
    }
  }

  function isRussianItem(item) {
    if (!item) return false;
    if (item.original_language === 'ru') return true;
    if (Array.isArray(item.origin_country)) {
      if (item.origin_country.indexOf('RU') !== -1 || item.origin_country.indexOf('SU') !== -1) {
        return true;
      }
    }
    return false;
  }

  function isTurkishItem(item) {
    if (!item) return false;
    if (item.original_language === 'tr') return true;
    if (Array.isArray(item.origin_country) && item.origin_country.indexOf('TR') !== -1) {
      return true;
    }
    return false;
  }

  function isKoreanItem(item) {
    if (!item) return false;
    if (item.original_language === 'ko') return true;
    if (Array.isArray(item.origin_country) && item.origin_country.indexOf('KR') !== -1) {
      return true;
    }
    return false;
  }

  function hasCyrillic(str) {
    return typeof str === 'string' && /[а-яё]/i.test(str);
  }

  function hasValidRuTitle(item) {
    if (!item || typeof item !== 'object') return false;
    var title = String(item.title || item.name || '').trim();
    if (!title) return false;
    if (hasCyrillic(title)) return true;
    // Исключение (Вариант А): чисто цифровые/знаковые названия («1899», «9-1-1») допускаются только при русском описании
    if (/^[\d\s:\-–—.,!?№+/#()]+$/.test(title) && hasCyrillic(item.overview || '')) {
      return true;
    }
    return false;
  }

  function scoreSciFiFantasy(item) {
    var text = [
      item.title || '',
      item.name || '',
      item.original_title || '',
      item.original_name || '',
      item.overview || ''
    ].join(' ');
    var sMatches = text.match(SCIFI_KEYWORDS_RE);
    var fMatches = text.match(FANTASY_KEYWORDS_RE);
    return {
      scifi: sMatches ? sMatches.length : 0,
      fantasy: fMatches ? fMatches.length : 0
    };
  }

  function getItemSearchText(item) {
    return [
      item.title || '',
      item.name || '',
      item.original_title || '',
      item.original_name || '',
      item.overview || ''
    ].join(' ');
  }

  function isSafeGirlsAnime(item) {
    if (!item || item.adult) return false;
    var text = getItemSearchText(item);
    return !ANIME_GIRLS_BLOCK_RE.test(text);
  }

  function applySubFilter(items, subFilter) {
    if (!subFilter || !items.length) return items;

    if (subFilter === 'anime_girls') {
      return items.filter(isSafeGirlsAnime);
    }

    if (subFilter === 'anime_girls_fantasy') {
      var safeItems = items.filter(isSafeGirlsAnime);
      return applySubFilter(safeItems, 'fantasy');
    }

    if (subFilter === 'shows_humor') {
      return items.filter(function (item) {
        if (!item) return false;
        var text = getItemSearchText(item);
        if (SHOWS_HUMOR_RE.test(text)) return true;
        var g = Array.isArray(item.genre_ids) ? item.genre_ids : [];
        return g.indexOf(GENRE.COMEDY) !== -1 && (g.indexOf(10764) !== -1 || g.indexOf(10767) !== -1);
      });
    }

    if (subFilter === 'shows_entertainment') {
      return items.filter(function (item) {
        if (!item) return false;
        return SHOWS_ENTERTAINMENT_RE.test(getItemSearchText(item));
      });
    }

    if (subFilter === 'shows_quiz') {
      return items.filter(function (item) {
        if (!item) return false;
        return SHOWS_QUIZ_RE.test(getItemSearchText(item));
      });
    }

    var strict = [];
    var soft = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var sc = scoreSciFiFantasy(item);
      if (subFilter === 'scifi') {
        if (sc.scifi > sc.fantasy) strict.push(item);
        else if (sc.scifi >= sc.fantasy) soft.push(item);
      } else if (subFilter === 'fantasy') {
        if (sc.fantasy > sc.scifi) strict.push(item);
        else if (sc.fantasy >= sc.scifi && sc.scifi === 0) soft.push(item);
      }
    }
    if (strict.length >= 4) return strict;
    return strict.concat(soft);
  }

  // --- v0.99.38: Точная проверка возрастных рейтингов TMDB для детских профилей (0-6 <= 6+, 7-12 <= 12+) ---
  var KIDS_AGE_CERT_CACHE_KEY = PLUGIN_ID + '_kids_age_cert_cache_v1';
  var kidsAgeCertMem = null;
  var kidsAgeCertSaveTimer = null;

  function getKidsAgeCertCache() {
    if (kidsAgeCertMem) return kidsAgeCertMem;
    try {
      var raw = Lampa.Storage.get(KIDS_AGE_CERT_CACHE_KEY, {});
      kidsAgeCertMem = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    } catch (e) {
      kidsAgeCertMem = {};
    }
    return kidsAgeCertMem;
  }

  function scheduleKidsAgeCertCacheSave() {
    if (kidsAgeCertSaveTimer) return;
    kidsAgeCertSaveTimer = setTimeout(function () {
      kidsAgeCertSaveTimer = null;
      try {
        var map = getKidsAgeCertCache();
        var keys = Object.keys(map);
        if (keys.length > 820) {
          keys.sort(function (a, b) { return ((map[a] && map[a].t) || 0) - ((map[b] && map[b].t) || 0); });
          for (var i = 0; i < keys.length - 750; i++) delete map[keys[i]];
        }
        Lampa.Storage.set(KIDS_AGE_CERT_CACHE_KEY, map);
      } catch (e) {}
    }, 1200);
  }

  function parseCertificationToMinAge(certStr) {
    var s = String(certStr || '').trim().toUpperCase();
    if (!s || s === 'NR' || s === 'UNRATED' || s === 'NOT RATED' || s === 'N/A' || s === 'NONE') return -1;
    // Явные текстовые рейтинги (US, GB, EU, TV)
    if (s === 'G' || s === 'U' || s === 'AL' || s === 'TP' || s === 'ALL' || s === 'L' || s === 'TV-Y' || s === 'TV-G') return 0;
    if (s === 'PG' || s === 'TV-PG' || s === 'TV-Y7' || s === 'TV-Y7-FV') return 6;
    if (s === 'PG-13' || s === '12A') return 12;
    if (s === 'TV-14') return 14;
    if (s === 'R' || s === 'MA15+' || s === 'M18') return 17;
    if (s === 'NC-17' || s === 'TV-MA' || s === 'X' || s === 'R18+' || s === '18R') return 18;
    // Числовые рейтинги: 0+, 6+, 12+, 14+, 16+, 17+, 18+, FSK 12, M/16 и т.д.
    var m = s.match(/(?:^|\D)(\d{1,2})\+?$/);
    if (m) {
      var n = parseInt(m[1], 10);
      if (!isNaN(n) && n >= 0 && n <= 21) return n;
    }
    return -1;
  }

  function extractMinAgeFromTmdbRatings(payload, isTv) {
    if (!payload || !Array.isArray(payload.results)) return -1;
    var ruAge = -1;
    var fallbackMax = -1;
    var priorityCountries = { US: 1, GB: 1, DE: 1, FR: 1, CA: 1, AU: 1, UA: 1, KZ: 1, BY: 1 };
    var anyMax = -1;

    for (var i = 0; i < payload.results.length; i++) {
      var entry = payload.results[i];
      if (!entry) continue;
      var iso = String(entry.iso_3166_1 || '').toUpperCase();
      var ages = [];
      if (isTv) {
        var aTv = parseCertificationToMinAge(entry.rating);
        if (aTv >= 0) ages.push(aTv);
      } else if (Array.isArray(entry.release_dates)) {
        for (var j = 0; j < entry.release_dates.length; j++) {
          var rd = entry.release_dates[j];
          var aMv = parseCertificationToMinAge(rd && rd.certification);
          if (aMv >= 0) ages.push(aMv);
        }
      }
      if (!ages.length) continue;
      var localMax = Math.max.apply(null, ages);
      if (iso === 'RU') {
        if (localMax > ruAge) ruAge = localMax;
      } else if (priorityCountries[iso]) {
        if (localMax > fallbackMax) fallbackMax = localMax;
      } else {
        if (localMax > anyMax) anyMax = localMax;
      }
    }
    if (ruAge >= 0) return ruAge;
    if (fallbackMax >= 0) return fallbackMax;
    return anyMax;
  }

  function getCachedKidsMinAge(item) {
    if (!item || !item.id) return null;
    // Сначала проверяем встроенные поля, если карточка уже их содержит
    var inlineDirect = parseCertificationToMinAge(item.age_rating || item.pg || item.certification);
    if (inlineDirect >= 0) return inlineDirect;
    if (item.release_dates && Array.isArray(item.release_dates.results)) {
      var a1 = extractMinAgeFromTmdbRatings(item.release_dates, false);
      if (a1 >= 0) return a1;
    }
    if (item.content_ratings && Array.isArray(item.content_ratings.results)) {
      var a2 = extractMinAgeFromTmdbRatings(item.content_ratings, true);
      if (a2 >= 0) return a2;
    }
    var key = getCardKey(item);
    if (!key) return null;
    var map = getKidsAgeCertCache();
    var rec = map[key];
    if (!rec || typeof rec.a !== 'number') return null;
    if ((Date.now() - (rec.t || 0)) > (14 * 24 * 3600 * 1000)) return null;
    return rec.a;
  }

  function setCachedKidsMinAge(item, minAge) {
    var key = getCardKey(item);
    if (!key) return;
    var map = getKidsAgeCertCache();
    map[key] = { a: typeof minAge === 'number' ? minAge : -1, t: Date.now() };
    scheduleKidsAgeCertCacheSave();
  }

  function getKidsMaxAllowedAge() {
    var age = (typeof getActiveKidsAge === 'function') ? getActiveKidsAge() : '7_12';
    return age === '0_6' ? 6 : 12;
  }

  function filterKidsCardsByAgeRatings(items, gen, onDone) {
    if (!Array.isArray(items) || !items.length || !(typeof isActiveProfileKids === 'function' && isActiveProfileKids())) {
      onDone(items || []);
      return;
    }
    var maxAllowed = getKidsMaxAllowedAge();
    var uncached = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || !it.id) continue;
      if (getCachedKidsMinAge(it) === null) uncached.push(it);
    }

    function finishFilter() {
      var safe = items.filter(function (it) {
        if (!it) return false;
        var minAge = getCachedKidsMinAge(it);
        if (minAge !== null && minAge >= 0 && minAge > maxAllowed) return false;
        return true;
      });
      onDone(safe);
    }

    if (!uncached.length || !window.Lampa || !Lampa.Api || !Lampa.Api.sources || !Lampa.Api.sources.tmdb || typeof Lampa.Api.sources.tmdb.get !== 'function') {
      finishFilter();
      return;
    }

    var done = false;
    var pending = uncached.length;
    var cursor = 0;
    var maxConcurrent = 6;

    var guard = setTimeout(function () {
      if (done) return;
      done = true;
      finishFilter();
    }, 2600);

    function pump() {
      if (done) return;
      if (gen !== screenGen) {
        done = true;
        clearTimeout(guard);
        finishFilter();
        return;
      }
      while (cursor < uncached.length && maxConcurrent > 0) {
        (function (card) {
          maxConcurrent--;
          var isTv = isCardTv(card);
          var ep = (isTv ? ('tv/' + card.id + '/content_ratings') : ('movie/' + card.id + '/release_dates'));
          var stepDone = false;
          var onStep = function (minAge) {
            if (stepDone) return;
            stepDone = true;
            setCachedKidsMinAge(card, minAge);
            maxConcurrent++;
            pending--;
            if (pending <= 0 && !done) {
              done = true;
              clearTimeout(guard);
              finishFilter();
            } else {
              pump();
            }
          };
          try {
            Lampa.Api.sources.tmdb.get(ep, {}, function (res) {
              onStep(extractMinAgeFromTmdbRatings(res, isTv));
            }, function () {
              onStep(-1);
            });
          } catch (eR) {
            onStep(-1);
          }
        })(uncached[cursor++]);
      }
    }
    pump();
  }

  function filterCards(results, excludeOwn, requireRuLoc, isWorldAnimation, subFilter) {
    if (!Array.isArray(results)) return [];
    var base = excludeOwn
      ? results.filter(function (item) {
          return item && !isRussianItem(item) && !isTurkishItem(item) && !isKoreanItem(item);
        })
      : results;

    if (isWorldAnimation && getBool('exclude_anime', true)) {
      base = base.filter(function (item) {
        return item && item.original_language !== 'ja';
      });
    }

    if (typeof isActiveProfileKids === 'function' && isActiveProfileKids()) {
      var kidsAgeCur = (typeof getActiveKidsAge === 'function') ? getActiveKidsAge() : '7_12';
      var isSmallKid = (kidsAgeCur === '0_6');
      var kidsBlockedGenres = isSmallKid
        ? { 99: 1, 27: 1, 53: 1, 80: 1, 10752: 1, 10768: 1, 10763: 1, 10764: 1, 10767: 1, 28: 1, 878: 1, 10759: 1, 10765: 1 }
        : { 99: 1, 27: 1, 53: 1, 80: 1, 10752: 1, 10768: 1, 10763: 1, 10764: 1, 10767: 1 };
      var kidsSafeGenres = isSmallKid
        ? { 16: 1, 10751: 1, 10762: 1 }
        : { 16: 1, 10751: 1, 12: 1, 35: 1, 14: 1, 878: 1, 10762: 1, 10765: 1 };
      var kidsMaxAge = getKidsMaxAllowedAge();
      base = base.filter(function (item) {
        if (!item || item.adult) return false;
        var cachedAge = getCachedKidsMinAge(item);
        if (cachedAge !== null && cachedAge >= 0 && cachedAge > kidsMaxAge) return false;
        var g = Array.isArray(item.genre_ids) ? item.genre_ids : [];
        var hasSafe = false;
        for (var gi = 0; gi < g.length; gi++) {
          if (kidsBlockedGenres[g[gi]]) return false;
          if (kidsSafeGenres[g[gi]]) hasSafe = true;
        }
        return g.length === 0 || hasSafe;
      });
    }

    if (subFilter) {
      base = applySubFilter(base, subFilter);
    }

    // Строгая проверка русского названия для ВСЕХ разделов (Вариант А):
    // без кириллицы в названии карточка не допускается (кроме чисто цифровых вроде «1899» с русским описанием).
    var ruTitled = base.filter(function (item) {
      return !!(item && item.poster_path && hasValidRuTitle(item));
    });

    var withRuOverview = ruTitled.filter(function (item) {
      return hasCyrillic(item.overview || '');
    });
    if (withRuOverview.length >= (requireRuLoc ? 3 : 5)) return withRuOverview;

    var withAnyOverview = ruTitled.filter(function (item) {
      return typeof item.overview === 'string' && item.overview.trim().length > 0;
    });
    if (withAnyOverview.length >= 3) return withAnyOverview;

    return ruTitled;
  }

  function postProcessResults(results, screenSeen, isWorldAnimation) {
    if (!Array.isArray(results)) return [];
    var out = results;

    if (isWorldAnimation && getBool('exclude_anime', true)) {
      out = out.filter(function (item) {
        return item && item.original_language !== 'ja';
      });
    }

    var hiddenMap = getHiddenMap();
    if (hiddenMap) {
      out = out.filter(function (item) {
        var key = getCardKey(item);
        return !key || !hiddenMap[key];
      });
    }

    if (getBool('hide_watched', true)) {
      var watchedMap = getWatchedMap();
      out = out.filter(function (item) {
        var key = getCardKey(item);
        return !key || !watchedMap[key];
      });
    }

    if (getBool('hide_watching', true)) {
      var watchingMap = getWatchingMap();
      out = out.filter(function (item) {
        var key = getCardKey(item);
        return !key || !watchingMap[key];
      });
    }

    if (screenSeen && getBool('hide_duplicates', false)) {
      var unique = [];
      var skipped = [];
      for (var i = 0; i < out.length; i++) {
        var k = getCardKey(out[i]);
        if (!k || !screenSeen[k]) {
          if (k) screenSeen[k] = true;
          unique.push(out[i]);
        } else {
          skipped.push(out[i]);
        }
      }
      if (unique.length < 10 && skipped.length > 0) {
        var need = Math.min(10 - unique.length, skipped.length);
        unique = unique.concat(skipped.slice(0, need));
      }
      out = unique;
    }

    return out;
  }

  function countVisibleAfterWatched(items) {
    if (!Array.isArray(items) || !items.length) return 0;
    var hideWatched = getBool('hide_watched', true);
    var watchedMap = hideWatched ? getWatchedMap() : null;
    var hiddenMap = getHiddenMap();
    var count = 0;
    for (var i = 0; i < items.length; i++) {
      var k = getCardKey(items[i]);
      if (k && hiddenMap && hiddenMap[k]) continue;
      if (k && watchedMap && watchedMap[k]) continue;
      count += 1;
    }
    return count;
  }

  function createScreenBatch(gen) {
    return {
      gen: gen,
      total: 0,
      deliveredCount: 0,
      seen: {},
      slots: {},
      nextIdx: 0,
      ordered: getBool('hide_duplicates', false)
    };
  }

  // --- Плавная подача рядов в DOM (без микрофризов при прокрутке на планшетах) ---

  function scheduleRenderPump() {
    if (renderPumpScheduled || !renderQueue.length) return;
    renderPumpScheduled = true;

    function tick() {
      renderPumpScheduled = false;
      if (!renderQueue.length) return;

      // Если пользователь прямо сейчас крутит экран пальцем — мягко отложим вставку фонового ряда
      if (isUserTouching || (Date.now() - lastScrollAt < 320)) {
        renderPumpScheduled = true;
        setTimeout(tick, 160);
        return;
      }

      var item = renderQueue.shift();
      if (item && item.gen === screenGen) {
        try { item.run(); } catch (e) { logWarn('renderQueue.run', e); }
      }

      if (renderQueue.length) {
        renderPumpScheduled = true;
        setTimeout(function () {
          if (typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(tick);
          } else {
            tick();
          }
        }, isLiteMode() ? 85 : RENDER_PACE_MS);
      }
    }

    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(tick);
    } else {
      setTimeout(tick, 16);
    }
  }

  function enqueueRowRender(batch, fn) {
    var gen = batch ? batch.gen : screenGen;
    if (gen !== screenGen) return;

    var count = batch ? batch.deliveredCount++ : 0;
    if (count < (isLiteMode() ? 2 : IMMEDIATE_ROWS)) {
      try { fn(); } catch (e) { logWarn('deliverImmediate', e); }
      return;
    }

    renderQueue.push({ gen: gen, run: fn });
    scheduleRenderPump();
  }

  function deliverRowPayload(row, rawResults, totalPages, batch, slotIndex, call) {
    if (batch && batch.gen !== screenGen) return;

    if (batch && batch.ordered) {
      batch.slots[slotIndex] = {
        row: row,
        results: rawResults,
        total_pages: totalPages,
        call: call
      };
      while (batch.slots[batch.nextIdx]) {
        var slot = batch.slots[batch.nextIdx];
        delete batch.slots[batch.nextIdx];
        batch.nextIdx += 1;
        (function (s) {
          var orderedResults = postProcessResults(
            s.results.slice(),
            batch.seen,
            !!s.row.isWorldAnimation
          );
          enqueueRowRender(batch, function () {
            s.call({
              title: s.row.title,
              url: s.row.endpoint,
              source: PLUGIN_ID,
              results: orderedResults,
              page: 1,
              total_pages: s.total_pages
            });
            scheduleCardBadges();
          });
        })(slot);
      }
    } else {
      var processed = postProcessResults(
        rawResults.slice(),
        null,
        !!row.isWorldAnimation
      );
      enqueueRowRender(batch, function () {
        call({
          title: row.title,
          url: row.endpoint,
          source: PLUGIN_ID,
          results: processed,
          page: 1,
          total_pages: totalPages
        });
        scheduleCardBadges();
        syncBest12mBanner();
      });
    }
  }

  function pumpQueue() {
    var activeForGen = activeRequestsByGen[screenGen] || 0;
    var maxConc = isLiteMode() ? 2 : MAX_CONCURRENT;
    while (activeForGen < maxConc && requestQueue.length > 0) {
      var task = requestQueue.shift();
      if (task.gen !== screenGen) continue;
      activeForGen += 1;
      activeRequestsByGen[screenGen] = activeForGen;
      executeTask(task);
    }
  }

  function fetchTmdbEndpoint(cleanEndpoint, params, onOk, onErr) {
    var ep = String(cleanEndpoint || '');
    if ((typeof isActiveProfileKids === 'function' && isActiveProfileKids()) && ep.indexOf('discover/') === 0) {
      var kidsAgeEp = (typeof getActiveKidsAge === 'function') ? getActiveKidsAge() : '7_12';
      var isSmallEp = (kidsAgeEp === '0_6');
      // Не добавляем certification_country=US и жёсткий AND with_genres=16,10762 — они вырезали 85-90% наших/советских мультфильмов в TMDB!
      var blockedStr = isSmallEp
        ? '99,27,53,80,10752,10768,10763,10764,10767,28,878,10759,10765'
        : '99,27,53,80,10752,10768,10763,10764,10767';
      var sep = ep.indexOf('?') === -1 ? '?' : '&';
      if (ep.indexOf('include_adult=') === -1) { ep += sep + 'include_adult=false'; sep = '&'; }
      if (ep.indexOf('without_genres=') === -1) {
        ep += sep + 'without_genres=' + blockedStr;
        sep = '&';
      } else if (ep.indexOf('99') === -1) {
        ep = ep.replace(/without_genres=([^&]*)/, 'without_genres=$1,' + blockedStr);
      }
    }
    Lampa.Api.sources.tmdb.get(ep, params, onOk, onErr);
  }

  function fetchRowPages(task, page, collected, seenKeys, onComplete) {
    if (task.gen !== screenGen) {
      onComplete(collected, 1, true);
      return;
    }

    var cleanEndpoint = stripInternalEndpointParams(task.row.endpoint);
    var settled = false;
    var guardTimer = setTimeout(function () {
      if (settled) return;
      settled = true;
      logWarn('fetchRowPages.timeout', task.row.endpoint);
      onComplete(collected, 1, false);
    }, REQUEST_TIMEOUT_MS);

    function finishStep(fn) {
      if (settled) return;
      settled = true;
      clearTimeout(guardTimer);
      fn();
    }

    try {
      fetchTmdbEndpoint(
        cleanEndpoint,
        { page: page },
        function (json) {
          finishStep(function () {
            if (task.gen !== screenGen) {
              onComplete(collected, 1, true);
              return;
            }
            json = json || {};
            var totalPages = json.total_pages || 1;
            var cleaned = filterCards(
              json.results,
              !!task.row.excludeOwn,
              !!task.row.requireRuLoc,
              !!task.row.isWorldAnimation,
              task.row.subFilter || ''
            );
            for (var i = 0; i < cleaned.length; i++) {
              var item = cleaned[i];
              if (!item) continue;
              item.source = 'tmdb';
              var k = getCardKey(item);
              if (k && !seenKeys[k]) {
                seenKeys[k] = true;
                collected.push(item);
              }
            }

            var visibleCount = countVisibleAfterWatched(collected);
            var maxPages = task.row.subFilter ? 5 : 4;
            var needMore =
              page < totalPages &&
              page < maxPages &&
              ((page === 1 && visibleCount < 10) ||
               (page === 2 && visibleCount < 8) ||
               (page === 3 && visibleCount < 6) ||
               (page === 4 && visibleCount < 4));

            if (needMore) {
              fetchRowPages(task, page + 1, collected, seenKeys, onComplete);
            } else if (typeof isActiveProfileKids === 'function' && isActiveProfileKids()) {
              filterKidsCardsByAgeRatings(collected, task.gen, function (ageSafe) {
                onComplete(ageSafe, totalPages, false);
              });
            } else {
              onComplete(collected, totalPages, false);
            }
          });
        },
        function () {
          finishStep(function () {
            onComplete(collected, 1, false);
          });
        }
      );
    } catch (e) {
      finishStep(function () {
        logWarn('fetchRowPages', e);
        onComplete(collected, 1, false);
      });
    }
  }

  function slimCacheCard(item) {
    if (!item || !item.id) return null;
    return {
      id: item.id,
      media_type: item.media_type,
      title: item.title,
      name: item.name,
      original_title: item.original_title,
      original_name: item.original_name,
      overview: item.overview,
      poster_path: item.poster_path,
      backdrop_path: item.backdrop_path,
      release_date: item.release_date,
      first_air_date: item.first_air_date,
      vote_average: item.vote_average,
      vote_count: item.vote_count,
      genre_ids: item.genre_ids,
      origin_country: item.origin_country,
      original_language: item.original_language,
      adult: !!item.adult,
      source: 'tmdb'
    };
  }

  function setResponseCacheEntry(key, entry) {
    var idx = responseCacheOrder.indexOf(key);
    if (idx !== -1) responseCacheOrder.splice(idx, 1);
    responseCacheOrder.push(key);
    responseCache[key] = entry;
    var maxCache = isLiteMode() ? 15 : MAX_CACHE_ENTRIES;
    while (responseCacheOrder.length > maxCache) {
      var oldest = responseCacheOrder.shift();
      if (oldest) delete responseCache[oldest];
    }
  }

  function scheduleCardBadges(onlyNew) {
    if (badgeTimer) clearTimeout(badgeTimer);
    badgeTimer = setTimeout(function () {
      badgeTimer = null;
      if (isUserTouching || (Date.now() - lastScrollAt < 320)) {
        scheduleCardBadges(onlyNew);
        return;
      }
      decorateVisibleCardBadges(onlyNew !== false);
    }, 180);
  }

  function decorateVisibleCardBadges(onlyNew) {
    try {
      if (typeof window.$ !== 'function') return;
      var sel = onlyNew ? '.card:not([data-ru-badge-sig])' : '.card';
      var $cards = $('.activity--active ' + sel);
      if (!$cards.length) {
        if (onlyNew) return;
        $cards = $(sel);
      }
      if (!$cards.length) return;
      var favMap = getFavoritesMap();
      var watchMap = getWatchingMap();
      var watchedMap = getWatchedMap();
      var hiddenMap = getHiddenMap();
      var tvUpdMap = getTvUpdatesMap();
      var activeAct = getActiveAct();
      var isWatchedGrid = !!(activeAct && activeAct.source === PLUGIN_ID && (activeAct.url === 'watched' || activeAct.url === 'watched_movie' || activeAct.url === 'watched_tv'));
      var showWatchedBadge = !isWatchedGrid && !!(activeAct && (activeAct.component === 'search' || activeAct.component === 'person' || activeAct.component === 'full' || !getBool('hide_watched', true)));
      $cards.each(function () {
        var el = this;
        var data = el.card_data || $(el).data('item');
        if (!data || !data.id) return;
        if (data._ru_bg_poster) {
          var $bgView = $(el).find('.card__view').first();
          if ($bgView.length && $bgView.attr('data-ru-bg-poster') !== data._ru_bg_poster) {
            $bgView.attr('data-ru-bg-poster', data._ru_bg_poster);
            $bgView.addClass('ru-tor-has-bg');
            $bgView.css('background-image', 'url("' + data._ru_bg_poster + '")');
          }
        }
        var key = getCardKey(data);
        if (!key) return;
        var isFav = !!favMap[key];
        var isWatch = !!watchMap[key];
        var isWatched = showWatchedBadge && !!watchedMap[key];
        var isHidden = !!hiddenMap[key];
        var upd = tvUpdMap[key] || null;
        var updLabel = upd && upd.label ? String(upd.label) : '';
        if (!updLabel && isWatch) {
          var ongoingUpd = getOngoingNewEpisodeState(data);
          if (ongoingUpd && ongoingUpd.hasNew) {
            upd = { type: 'season', label: ongoingUpd.label };
            updLabel = ongoingUpd.label;
          } else {
            var nextEpMap = getNextEpMap();
            var nep = nextEpMap[key];
            if (nep && nep.label) {
              upd = { type: 'next', label: nep.label };
              updLabel = nep.label;
            }
          }
        }
        var prog = isWatch ? resolveWatchingCardProgress(data) : null;
        var progSig = prog ? (prog.label + ':' + prog.percent + ':' + (prog.isNext ? '1' : '0')) : '';
        var qBadge = (isWatch && data && data._ru_watching_row && typeof getDeviceWatchingQualityBadge === 'function')
          ? getDeviceWatchingQualityBadge(data)
          : null;
        var qSig = qBadge ? (qBadge.text + ':' + qBadge.cls) : '';
        var sig = (isFav ? '1' : '0') + (isWatch ? '1' : '0') + (isWatched ? '1' : '0') + (isHidden ? '1' : '0') + '|' + updLabel + '|' + progSig + '|' + qSig;
        if (el.getAttribute('data-ru-badge-sig') === sig) return;
        el.setAttribute('data-ru-badge-sig', sig);
        var $view = $(el).find('.card__view').first();
        if (!$view.length) return;
        $view.children('.ru-card-badge, .ru-card-new-ep, .ru-card-progress, .ru-card-q-badge').remove();
        $view.toggleClass('ru-has-progress', !!prog);
        if (isHidden) {
          $view.append('<div class="ru-card-badge ru-card-badge--hidden" title="Скрыто (неинтересно)">✕</div>');
        } else {
          if (isFav) $view.append('<div class="ru-card-badge ru-card-badge--fav" title="В избранном">★</div>');
          if (isWatch) $view.append('<div class="ru-card-badge ru-card-badge--watch" title="Смотрю сейчас">●</div>');
          $view.find('.ru-card-rec-badge').remove();
          if (data && data._ru_rec_badge) {
            $view.append($('<div class="ru-card-rec-badge"></div>').text('👤 ' + data._ru_rec_badge));
          }
          else if (isWatched) $view.append('<div class="ru-card-badge ru-card-badge--watched" title="Просмотрено">✓</div>');
        }
        if (updLabel) {
          var cls = upd.type === 'season' ? 'ru-card-new-ep ru-card-new-ep--season' : (upd.type === 'next' ? 'ru-card-new-ep ru-card-new-ep--next' : 'ru-card-new-ep');
          var titleAttr = upd.type === 'season' ? 'Вышел новый сезон' : 'Вышли новые серии';
          var $pill = $('<div class="' + cls + '"><span class="ru-card-new-ep__dot"></span><span class="ru-card-new-ep__txt"></span></div>');
          $pill.attr('title', titleAttr);
          $pill.find('.ru-card-new-ep__txt').text(updLabel);
          $view.append($pill);
        }
        if (prog && prog.label) {
          var $prog = $('<div class="ru-card-progress' + (prog.isNext ? ' ru-card-progress--next' : '') + '"><div class="ru-card-progress__txt"></div></div>');
          $prog.find('.ru-card-progress__txt').text(prog.label);
          if (!prog.isNext && prog.percent > 0) {
            var pct = Math.max(2, Math.min(100, Math.round(prog.percent)));
            $prog.append('<div class="ru-card-progress__bar"><div class="ru-card-progress__fill" style="width:' + pct + '%"></div></div>');
          }
          $view.append($prog);
        }
        if (qBadge && qBadge.text) {
          var $qb = $('<div class="ru-card-q-badge' + (qBadge.cls ? (' ru-card-q-badge--' + qBadge.cls) : '') + '"></div>');
          $qb.text(qBadge.text);
          $view.append($qb);
        }
      });
    } catch (e) {}
  }

  function patchVisibleTimelineBadges() {
    try {
      if (typeof invalidateFileViewCache === 'function') invalidateFileViewCache();
      decorateVisibleCardBadges(false);
      var act = getActiveAct();
      if (act && (act.component === 'main' || (act.component === 'category_full' && act.source === PLUGIN_ID))) {
        act._ru_tl_rev = timelineDataRev;
      }
    } catch (e) {}
  }

  function executeTask(task) {
    var finished = false;
    function done(cleaned, totalPages, cancelled) {
      if (finished) return;
      finished = true;
      if (activeRequestsByGen[task.gen]) {
        activeRequestsByGen[task.gen] = Math.max(0, activeRequestsByGen[task.gen] - 1);
        if (activeRequestsByGen[task.gen] === 0 && task.gen !== screenGen) {
          delete activeRequestsByGen[task.gen];
        }
      }
      if (!cancelled) {
        var slimResults = cleaned.map(slimCacheCard).filter(Boolean);
        setResponseCacheEntry(task.row.endpoint, {
          ts: Date.now(),
          ttl: slimResults.length > 0 ? CACHE_TTL_MS : EMPTY_CACHE_TTL_MS,
          results: slimResults,
          total_pages: totalPages || 1
        });
      }
      if (!cancelled && task.gen === screenGen) {
        deliverRowPayload(task.row, cleaned, totalPages || 1, task.batch, task.slotIndex, task.call);
      }
      pumpQueue();
    }

    fetchRowPages(task, 1, [], {}, done);
  }

  function isClassicRowId(id) {
    if (!id) return false;
    return id.indexOf('soviet_') === 0 || id.indexOf('w_classic_') === 0;
  }

  function getBest12mDedupeKey(id) {
    if (!id) return '';
    return String(id)
      .replace(/_new_/g, '_')
      .replace(/_best_/g, '_')
      .replace(/_best$/g, '');
  }

  function formatBest12mTitle(title) {
    var t = String(title || '').trim();
    if (!t) return 'Лучшее (12 мес.)';
    t = t.replace(/^Новые\s+/i, 'Лучшие ').replace(/^Новое\s+/i, 'Лучшее ');
    if (t.indexOf('(12 мес.)') === -1) t = t + ' (12 мес.)';
    return t;
  }

  function transformRowToBest12m(row) {
    if (!row || !row.endpoint) return row;
    var ep = String(row.endpoint);
    var qIdx = ep.indexOf('?');
    var pathPart = qIdx === -1 ? ep : ep.slice(0, qIdx);
    var queryPart = qIdx === -1 ? '' : ep.slice(qIdx + 1);

    var params = {};
    if (queryPart) {
      var pairs = queryPart.split('&');
      for (var i = 0; i < pairs.length; i++) {
        if (!pairs[i]) continue;
        var eq = pairs[i].indexOf('=');
        var k = eq === -1 ? pairs[i] : pairs[i].slice(0, eq);
        var v = eq === -1 ? '' : pairs[i].slice(eq + 1);
        params[k] = v;
      }
    }

    var dropKeys = [
      'primary_release_date.gte', 'primary_release_date.lte',
      'release_date.gte', 'release_date.lte',
      'first_air_date.gte', 'first_air_date.lte',
      'air_date.gte', 'air_date.lte',
      'sort_by', 'vote_count.gte', 'vote_average.gte'
    ];
    for (var d = 0; d < dropKeys.length; d++) delete params[dropKeys[d]];

    var now = new Date();
    var yearAgo = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
    var todayStr = tsToIsoDate(now.getTime());
    var fromStr = tsToIsoDate(yearAgo.getTime());

    var isTvEp = pathPart.indexOf('discover/tv') !== -1;
    var isWorld = !!(row.excludeOwn || (row.id && row.id.indexOf('w_') === 0));
    var isCartoonOrShow = !!(row.id && (row.id.indexOf('cartoon') !== -1 || row.id.indexOf('shows_') === 0));

    if (isTvEp) {
      params['air_date.gte'] = fromStr;
      params['air_date.lte'] = todayStr;
    } else {
      params['primary_release_date.gte'] = fromStr;
      params['primary_release_date.lte'] = todayStr;
    }

    params['sort_by'] = 'vote_average.desc';
    if (isWorld) {
      params['vote_average.gte'] = '6.8';
      params['vote_count.gte'] = isTvEp ? (isCartoonOrShow ? '20' : '50') : (isCartoonOrShow ? '40' : '120');
    } else {
      params['vote_average.gte'] = isTvEp ? '6.4' : '6.3';
      params['vote_count.gte'] = isCartoonOrShow ? '5' : (isTvEp ? '12' : '15');
    }
    params['_ru_best12m'] = '1';

    var outPairs = [];
    for (var pk in params) {
      if (Object.prototype.hasOwnProperty.call(params, pk)) {
        outPairs.push(pk + '=' + params[pk]);
      }
    }

    return Object.assign({}, row, {
      title: formatBest12mTitle(row.title),
      endpoint: pathPart + '?' + outPairs.join('&')
    });
  }

  function isSeriesRow(r) {
    if (!r || !r.endpoint) return false;
    return String(r.endpoint).indexOf('discover/tv') === 0;
  }

  function applySeriesFirstToRows(rows) {
    if (!Array.isArray(rows) || rows.length < 2) return rows;
    if (!getBool('series_first', false)) return rows;
    var tvRows = [];
    var otherRows = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (isSeriesRow(r)) tvRows.push(r);
      else otherRows.push(r);
    }
    return tvRows.concat(otherRows);
  }

  function prepareRowsForScreen(rows) {
    if (!Array.isArray(rows) || !rows.length) return [];
    var out = rows;
    if (isBest12mEnabled()) {
      var seen = {};
      var bestOut = [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (!r || isClassicRowId(r.id)) continue;
        var dk = getBest12mDedupeKey(r.id);
        if (dk && seen[dk]) continue;
        if (dk) seen[dk] = true;
        bestOut.push(transformRowToBest12m(r));
      }
      out = bestOut;
    }
    return applySeriesFirstToRows(out);
  }

  function makeTmdbPart(row, batch) {
    var slotIndex = batch ? batch.total++ : 0;
    var gen = batch ? batch.gen : screenGen;
    var fn = function (call) {
      if (gen !== screenGen) return;
      var cached = responseCache[row.endpoint];
      var ttl = (cached && cached.ttl) || CACHE_TTL_MS;
      if (cached && Date.now() - cached.ts < ttl) {
        deliverRowPayload(row, cached.results, cached.total_pages, batch, slotIndex, call);
        return;
      }

      requestQueue.push({
        gen: gen,
        row: row,
        batch: batch,
        slotIndex: slotIndex,
        call: call
      });
      pumpQueue();
    };
    fn._ru_row_id = row && row.id ? String(row.id) : '';
    fn._ru_row_title = row && row.title ? String(row.title) : '';
    return fn;
  }

  function makeWatchingNowPart() {
    return function (call) {
      registerCustomApiSource();
      repairStoredCardLists();
      var list = getWatchingList().map(function (item) {
        var copy = compactCard(item, item._ru_torrent, false);
        if (copy) copy._ru_watching_row = true;
        return copy;
      }).filter(Boolean);

      call({
        title: 'Смотрю сейчас',
        url: 'watching',
        source: PLUGIN_ID,
        results: list,
        page: 1,
        total_pages: 1
      });
      if (list.length && typeof scheduleWatchingQualityPrefetch === 'function') {
        setTimeout(function () { scheduleWatchingQualityPrefetch(); }, 700);
      }
    };
  }

  function makeFavoritesPart() {
    return function (call) {
      registerCustomApiSource();
      repairStoredCardLists();
      var list = getFilteredSortedFavorites('all').map(function (item) {
        var copy = compactCard(item, null, false);
        if (copy) copy._ru_favorite_row = true;
        return copy;
      }).filter(Boolean);

      call({
        title: 'Избранное',
        url: 'favorites',
        source: PLUGIN_ID,
        results: list,
        page: 1,
        total_pages: 1
      });
    };
  }

  function applyBestPositionToRows(rows, bestPos) {
    if (bestPos === 'default') return rows;
    var reg = rows.filter(function (r) { return !r.isBest; });
    var bst = rows.filter(function (r) { return r.isBest; });
    return bestPos === 'best_start' ? bst.concat(reg) : reg.concat(bst);
  }

  function findRowByIdInBlocks(blocks, rowId) {
    for (var i = 0; i < blocks.length; i++) {
      var rows = blocks[i].rows;
      for (var j = 0; j < rows.length; j++) {
        if (rows[j].id === rowId) return rows[j];
      }
    }
    return null;
  }

  function buildPartsForScope(scope, subview, gen) {
    var blocks = getBlocksForScope(scope);
    var bestPos = getBestPosition();
    var batch = createScreenBatch(gen);
    var parts = [];

    if (shouldShowWatchingRow()) {
      parts.push(makeWatchingNowPart());
    }
    if (typeof shouldShowFriendsRecsRow === 'function' && shouldShowFriendsRecsRow()) {
      parts.push(makeFriendsRecsPart());
    }
    if (shouldShowFavoritesRow()) {
      parts.push(makeFavoritesPart());
    }

    if (subview === 'main') {
      var data = getMainRowsMap(scope);
      var order = getSavedMainOrder(scope);
      var mainRows = [];
      for (var i = 0; i < order.length; i++) {
        var entry = data.map[order[i]];
        if (!entry) continue;
        if (!getBool('block_' + entry.blockId, true)) continue;
        if (!getBool('row_' + entry.row.id, true)) continue;
        mainRows.push(entry.row);
      }

      if (!hasCustomMainOrder(scope) && bestPos !== 'default') {
        mainRows = applyBestPositionToRows(mainRows, bestPos);
      }

      mainRows = prepareRowsForScreen(mainRows);
      for (var m = 0; m < mainRows.length; m++) {
        parts.push(makeTmdbPart(mainRows[m], batch));
      }
    } else if (subview === 'cartoons') {
      var modernIds = scope === 'world'
        ? ['w_new_cartoons_m', 'w_best_cartoons_m', 'w_new_cartoons_tv', 'w_best_cartoons_tv']
        : ['ru_new_cartoons_m', 'ru_best_cartoons_m', 'ru_new_cartoons_tv', 'ru_best_cartoons_tv'];
      var extraIds = scope === 'world'
        ? ['w_classic_cartoons', 'w_classic_cartoons_tv']
        : ['soviet_cartoons_movie', 'soviet_cartoons_tv'];

      var modernRows = [];
      for (var ci = 0; ci < modernIds.length; ci++) {
        var mr = findRowByIdInBlocks(blocks, modernIds[ci]);
        if (mr && getBool('row_' + mr.id, true)) modernRows.push(mr);
      }
      if (bestPos !== 'default') {
        modernRows = applyBestPositionToRows(modernRows, bestPos);
      }

      var extraRows = [];
      for (var ei = 0; ei < extraIds.length; ei++) {
        var er = findRowByIdInBlocks(blocks, extraIds[ei]);
        if (er && getBool('row_' + er.id, true)) extraRows.push(er);
      }

      var allCartoons = prepareRowsForScreen(modernRows.concat(extraRows));
      for (var ac = 0; ac < allCartoons.length; ac++) {
        parts.push(makeTmdbPart(allCartoons[ac], batch));
      }
    } else {
      for (var b = 0; b < blocks.length; b++) {
        var block = blocks[b];
        if (block.group !== subview) continue;

        var blockRows = [];
        for (var j = 0; j < block.rows.length; j++) {
          var row = block.rows[j];
          if (!getBool('row_' + row.id, true)) continue;
          blockRows.push(row);
        }

        if (block.isGenreBlock && bestPos !== 'default') {
          blockRows = applyBestPositionToRows(blockRows, bestPos);
        }

        blockRows = prepareRowsForScreen(blockRows);
        for (var k = 0; k < blockRows.length; k++) {
          parts.push(makeTmdbPart(blockRows[k], batch));
        }
      }
    }

    if (!parts.length && blocks.length && blocks[0].rows.length) {
      parts.push(makeTmdbPart(blocks[0].rows[0], batch));
    }
    return parts;
  }

  function getTitleForMode(mode) {
    var titles = {
      'combo': 'Моя комбинация',
      'combo_romance': 'Комбинация: Романтика',
      'combo_scifi_action': 'Комбинация: Фантастика, триллеры и приключения',
      'combo_thriller_drama': 'Комбинация: Триллеры, детективы и драмы',
      'combo_comedy': 'Комбинация: Комедии и лёгкое кино',
      'combo_family': 'Комбинация: Семейное и детское',
      'combo_golden': 'Комбинация: Золотой фонд',
      'all_movies': 'Фильмы (Наше + Мир)',
      'all_movies_genres': 'Фильмы: Жанры (Наше + Мир)',
      'all_tv': 'Сериалы (Наше + Мир)',
      'all_tv_genres': 'Сериалы: Жанры (Наше + Мир)',
      'all_cartoons': 'Мультфильмы (Наше + Мир)',
      'all_cartoons_movie': 'Полнометражные мультфильмы',
      'all_cartoons_tv': 'Мультсериалы (Наше + Мир)',
      'ru': 'Наше кино',
      'ru_movies': 'Наше кино: Фильмы (жанры)',
      'ru_tv': 'Наше кино: Сериалы (жанры)',
      'ru_cartoons': 'Наше кино: Мультфильмы',
      'ru_soviet': 'Советское кино',
      'ru_soviet_kids': 'Советские детские фильмы',
      'world': 'Мир',
      'world_movies': 'Мир: Фильмы (жанры)',
      'world_tv': 'Мир: Сериалы (жанры)',
      'world_cartoons': 'Мир: Мультфильмы',
      'world_classic': 'Мировая классика',
      'tr': 'Турецкое',
      'tr_tv': 'Турецкие сериалы (жанры)',
      'tr_movies': 'Турецкие фильмы (жанры)',
      'kr': 'Корейское',
      'kr_movies': 'Корейские фильмы (жанры)',
      'kr_tv': 'Корейские сериалы (жанры)',
      'in': 'Индийское',
      'in_movies': 'Индийские фильмы (жанры)',
      'in_regions': 'Болливуд и Южная Индия',
      'in_tv': 'Индийские сериалы',
      'anime': 'Японское аниме',
      'anime_tv': 'Японское аниме: Сериалы (жанры)',
      'anime_movies': 'Японское аниме: Фильмы (жанры)',
      'anime_action': 'Японское аниме: Экшен и приключения',
      'east_asia': 'Восток и Азия',
      'kids_home': 'Детский экран',
      'shows': 'ТВ-шоу (РФ)',
      'shows_genres': 'ТВ-шоу (РФ): По направлениям',
      'standard': 'Главная'
    };
    return titles[mode] || 'Главная';
  }

  function resetQueuesForNewScreen() {
    screenGen += 1;
    requestQueue = [];
    renderQueue = [];
    isUserTouching = false;
    lastScrollAt = 0;
    if (badgeTimer) {
      clearTimeout(badgeTimer);
      badgeTimer = null;
    }
    if (typeof cancelUiTask === 'function') cancelUiTask('decorate_badges_post_player');
    return screenGen;
  }

  function getShortMainTitleForMode(mode) {
    var map = {
      combo: 'Моя комбинация',
      all_movies: 'Все фильмы',
      all_tv: 'Все сериалы',
      ru: 'Наше',
      world: 'Мир',
      tr: 'Турецкое',
      kr: 'Дорамы',
      in: 'Индия',
      east_asia: 'Восток и Азия',
      anime: 'Аниме',
      shows: 'Шоу'
    };
    if (map[mode]) return map[mode];
    var full = typeof getTitleForMode === 'function' ? String(getTitleForMode(mode) || '') : '';
    return full.replace(/^Главная\s*[-–—:]?\s*/i, '').replace(/\s*[-–—]\s*TMDB$/i, '').trim() || 'Торшер';
  }

  function syncMainHeaderTitle() {
    try {
      if (typeof window.$ !== 'function') return;
      if (currentMode === 'standard') return;
      var active = getActiveAct();
      if (active && active.component && active.component !== 'main') return;
      var shortTitle = getShortMainTitleForMode((active && active.ru_mode) || currentMode);
      var $t = $('.head__title');
      if ($t.length && shortTitle) {
        $t.text(shortTitle);
      }
    } catch (e) {}
  }

  var lastReloadMainAt = 0;
  var lastReloadMainMode = '';

  function reloadMain(mode, pushNew) {
    try {
      var nowR = Date.now();
      if (!pushNew && mode && mode === lastReloadMainMode && (nowR - lastReloadMainAt) < 1200) {
        return;
      }
      lastReloadMainAt = nowR;
      lastReloadMainMode = String(mode || '');
      lastAutoReloadAt = nowR;
      resetQueuesForNewScreen();
      pendingMode = mode;
      if (isValidConcreteMode(mode)) {
        currentMode = mode;
      }
      patchMainScreen();

      var activityParams = {
        url: '',
        title: getShortMainTitleForMode(mode),
        component: 'main',
        source: 'tmdb',
        page: 1,
        ru_mode: mode,
        ru_ts: Date.now(),
        _ru_list_rev: listDataRev,
        _ru_tl_rev: timelineDataRev
      };

      var active = getActiveAct();

      var useReplace = !pushNew && active && active.component === 'main' && Lampa.Activity && typeof Lampa.Activity.replace === 'function';
      if (useReplace) {
        Lampa.Activity.replace(activityParams);
      } else if (Lampa.Activity && typeof Lampa.Activity.push === 'function') {
        Lampa.Activity.push(activityParams);
      }
      setTimeout(function () {
        try {
          if (window.Lampa && Lampa.Layer && typeof Lampa.Layer.update === 'function') {
            Lampa.Layer.update();
          }
        } catch (eLay) {}
      }, 160);
      try {
        var allCnt = Lampa.Activity && typeof Lampa.Activity.all === 'function' && Array.isArray(Lampa.Activity.all()) ? Lampa.Activity.all().length : -1;
        var modCnt = typeof window.$ === 'function' ? $('.modal').length : -1;
        if (typeof pushDiagEntry === 'function') {
          pushDiagEntry('INFO', 'reloadMain', 'mode=' + mode + ' replace=' + (!!useReplace) + ' pushNew=' + (!!pushNew) + ' stack=' + allCnt + ' modals=' + modCnt);
        }
      } catch (eDiagR) {}
    } catch (e) {
      logWarn('reloadMain', e);
    }
  }

  function getTargetStartMode() {
    if (typeof isActiveProfileKids === 'function' && isActiveProfileKids()) return 'kids_home';
    var sm = getStartMode();
    if (sm !== 'ask' && isValidConcreteMode(sm)) return sm;
    return getLastModalMode();
  }

  function isBlockingOverlayActive() {
    try {
      if (window.Lampa && Lampa.Player && typeof Lampa.Player.opened === 'function' && Lampa.Player.opened()) {
        return true;
      }
      var ctrl = window.Lampa && Lampa.Controller && typeof Lampa.Controller.enabled === 'function'
        ? Lampa.Controller.enabled()
        : null;
      var cname = ctrl && ctrl.name ? String(ctrl.name).toLowerCase() : '';
      if (cname === 'content') {
        // Если фокус уже вернулся в основной контент — стартовая модалка точно закрыта
        isModalOpen = false;
        return false;
      }
      if (isModalOpen) return true;
      if (cname && (
        cname === 'player' ||
        cname.indexOf('player') === 0 ||
        cname === 'modal' ||
        cname === 'select' ||
        cname === 'menu' ||
        cname === 'torrent' ||
        cname === 'torrents' ||
        cname === 'files' ||
        cname === 'loading' ||
        cname === 'settings' ||
        cname === 'settings_component' ||
        cname === 'input' ||
        cname === 'search' ||
        cname === 'console'
      )) {
        return true;
      }
    } catch (e) {}
    return false;
  }

  var lastDirtyReloadAt = 0;
  var dirtyHomeWatcherTimer = null;
  var dirtyHomeWatcherTicks = 0;

  function stopDirtyHomeWatcher() {
    if (dirtyHomeWatcherTimer) {
      clearInterval(dirtyHomeWatcherTimer);
      dirtyHomeWatcherTimer = null;
    }
    dirtyHomeWatcherTicks = 0;
  }

  function ensureDirtyHomeWatcher() {
    try {
      // v0.99.52: Авто-перезагрузка главной страницы только при реальном изменении настроек или режима.
      // Изменения списков (watchingRowDirty: избранное / смотрю / просмотрено / скрыто) применяются на месте
      // без перезагрузки и сброса скролла, а верхний ряд пересчитается при следующем заходе на Главную.
      if (!(settingsDirty || startModeDirty)) {
        stopDirtyHomeWatcher();
        return;
      }
      dirtyHomeWatcherTicks = 0;
      if (dirtyHomeWatcherTimer) return;
      dirtyHomeWatcherTimer = setInterval(function () {
        try {
          dirtyHomeWatcherTicks += 1;
          if (!(settingsDirty || startModeDirty) || dirtyHomeWatcherTicks > 240) {
            stopDirtyHomeWatcher();
            return;
          }
          if (isBlockingOverlayActive()) return;
          var act = getActiveAct();
          if (!act || act.component === 'main') {
            applyDirtySettings(false);
          }
        } catch (eW) {}
      }, 450);
    } catch (e) {}
  }

  function isMainScrolledDown() {
    try {
      if (typeof window.$ !== 'function') return false;
      var $scrolls = $('.activity--active .scroll__body, .activity--active .scroll__content');
      for (var i = 0; i < $scrolls.length; i++) {
        var el = $scrolls[i];
        if (!el) continue;
        if ((el.scrollTop || 0) > 80) return true;
        var tr = String($(el).css('transform') || '');
        if (tr && tr !== 'none') {
          var m3 = tr.match(/matrix3d\(([^)]+)\)/);
          if (m3) {
            var p3 = m3[1].split(',');
            if (p3.length >= 14 && Math.abs(parseFloat(p3[13]) || 0) > 80) return true;
          } else {
            var m2 = tr.match(/matrix\(([^)]+)\)/);
            if (m2) {
              var p2 = m2[1].split(',');
              if (p2.length >= 6 && Math.abs(parseFloat(p2[5]) || 0) > 80) return true;
            }
          }
        }
      }
      var $lines = $('.activity--active .items-line');
      if ($lines.length > 1) {
        for (var j = 1; j < $lines.length; j++) {
          var $ln = $($lines[j]);
          if ($ln.hasClass('focus') || $ln.find('.focus').length > 0) return true;
        }
      }
    } catch (e) {}
    return false;
  }

  function stopTopWatchingRefreshWatcher() {
    if (topRefreshWatcherTimer) {
      clearInterval(topRefreshWatcherTimer);
      topRefreshWatcherTimer = null;
    }
  }

  function armTopWatchingRefreshWatcher() {
    if (topRefreshWatcherTimer) return;
    try {
      topRefreshWatcherTimer = setInterval(function () {
        try {
          if (!pendingTopWatchingRefresh) {
            stopTopWatchingRefreshWatcher();
            return;
          }
          var act = getActiveAct();
          if (act && act.component !== 'main') return;
          if (isBlockingOverlayActive() || isUserTouching) return;
          if (isMainScrolledDown()) return;
          // Пользователь вернулся в самый верх главной — мягко обновляем ряд «Смотрю сейчас»
          pendingTopWatchingRefresh = false;
          stopTopWatchingRefreshWatcher();
          var targetMode = (act && act.ru_mode) ? act.ru_mode : currentMode;
          if (typeof clearBoolCache === 'function') clearBoolCache();
          reloadMain(targetMode, false);
        } catch (eTw) {}
      }, 500);
    } catch (e) {}
  }

  function applyDirtySettings(includeWatchingRow) {
    var needReload = settingsDirty || startModeDirty || (!!includeWatchingRow && watchingRowDirty);
    if (!needReload) return;
    try {
      if (isBlockingOverlayActive()) return;
      if (Date.now() - lastDirtyReloadAt < 850) return;
      var active = getActiveAct();

      if (active && active.component === 'category_full' && active.source === PLUGIN_ID && typeof refreshCurrentGrid === 'function') {
        var onlyListOnGrid = !settingsDirty && !startModeDirty && watchingRowDirty;
        if (onlyListOnGrid && isMainScrolledDown()) {
          watchingRowDirty = false;
          active._ru_list_rev = listDataRev;
          active._ru_tl_rev = timelineDataRev;
          if (typeof updateAllPendingCardsInPlace === 'function') updateAllPendingCardsInPlace();
          return;
        }
        settingsDirty = false;
        watchingRowDirty = false;
        lastDirtyReloadAt = Date.now();
        stopDirtyHomeWatcher();
        if (typeof clearBoolCache === 'function') clearBoolCache();
        active._ru_list_rev = listDataRev;
        active._ru_tl_rev = timelineDataRev;
        setTimeout(function () { refreshCurrentGrid(active); }, 100);
        return;
      }
      if (!active || active.component === 'main') {
        // v0.99.57: Если пользователь проскроллил главную вниз и вернулся из карточки фильма после изменения списков —
        // сохраняем позицию на той же карточке, обновляем бейджи на месте, а «Смотрю сейчас» обновим при возврате наверх.
        if (!settingsDirty && !startModeDirty && includeWatchingRow && watchingRowDirty && isMainScrolledDown()) {
          watchingRowDirty = false;
          if (active) {
            active._ru_list_rev = listDataRev;
            active._ru_tl_rev = timelineDataRev;
          }
          if (typeof updateAllPendingCardsInPlace === 'function') updateAllPendingCardsInPlace();
          pendingTopWatchingRefresh = true;
          armTopWatchingRefreshWatcher();
          return;
        }
        pendingTopWatchingRefresh = false;
        stopTopWatchingRefreshWatcher();
        var useStartMode = startModeDirty && getStartMode() !== 'ask';
        var hadSettings = settingsDirty;
        var hadStartMode = startModeDirty;
        var hadWatching = watchingRowDirty;
        settingsDirty = false;
        startModeDirty = false;
        if (includeWatchingRow) watchingRowDirty = false;
        var targetMode = useStartMode
          ? getStartMode()
          : ((active && active.ru_mode) ? active.ru_mode : currentMode);
        setTimeout(function () {
          if (isBlockingOverlayActive()) {
            if (hadSettings) settingsDirty = true;
            if (hadStartMode) startModeDirty = true;
            if (includeWatchingRow && hadWatching) watchingRowDirty = true;
            return;
          }
          var curAct = getActiveAct();
          if (curAct && curAct.component !== 'main') {
            if (hadSettings) settingsDirty = true;
            if (hadStartMode) startModeDirty = true;
            if (includeWatchingRow && hadWatching) watchingRowDirty = true;
            return;
          }
          lastDirtyReloadAt = Date.now();
          stopDirtyHomeWatcher();
          if (typeof clearBoolCache === 'function') clearBoolCache();
          reloadMain(targetMode, false);
        }, 260);
      }
    } catch (e) {
      logWarn('applyDirtySettings', e);
    }
  }

  function syncActiveScreenRevision() {
    try {
      if (isBlockingOverlayActive()) return;
      var active = getActiveAct();
      if (!active) return;

      if (active.component === 'main') {
        var actListRev = Number(active._ru_list_rev || 0);
        var actTlRev = Number(active._ru_tl_rev || 0);
        if (settingsDirty || startModeDirty || watchingRowDirty || (actListRev > 0 && actListRev !== listDataRev)) {
          watchingRowDirty = true;
          applyDirtySettings(true);
          return;
        }
        if (actTlRev > 0 && actTlRev !== timelineDataRev) {
          patchVisibleTimelineBadges();
        }
        return;
      }

      if (active.component === 'category_full' && active.source === PLUGIN_ID) {
        var gridListRev = Number(active._ru_list_rev || 0);
        var gridTlRev = Number(active._ru_tl_rev || 0);
        if (settingsDirty || watchingRowDirty || (gridListRev > 0 && gridListRev !== listDataRev)) {
          watchingRowDirty = true;
          applyDirtySettings(true);
          return;
        }
        if (gridTlRev > 0 && gridTlRev !== timelineDataRev) {
          patchVisibleTimelineBadges();
        }
      }
    } catch (e) {
      logWarn('syncActiveScreenRevision', e);
    }
  }

  function ensureCustomMainIfNeeded() {
    try {
      var isKidsNow = (typeof isActiveProfileKids === 'function' && isActiveProfileKids());
      var sm = isKidsNow ? 'kids_home' : getStartMode();
      if (!isKidsNow && (sm === 'ask' || sm === 'standard')) return;
      if (lastRenderedMode === sm) return;

      var active = getActiveAct();

      if (!isKidsNow && active && active.ru_mode) return;
      if (!isKidsNow && lastRenderedMode && lastRenderedMode !== 'standard') return;

      var now = Date.now();
      if (now - lastAutoReloadAt < 2500 || now - lastReloadMainAt < 2500) return;

      if (!isBlockingOverlayActive() && (!active || active.component === 'main')) {
        lastAutoReloadAt = now;
        reloadMain(sm, false);
      }
    } catch (e) {
      logWarn('ensureCustomMainIfNeeded', e);
    }
  }

  function patchMainScreen() {
    try {
      if (!window.Lampa || !Lampa.Api || !Lampa.Api.sources || !Lampa.Api.sources.tmdb) return;
      var tmdb = Lampa.Api.sources.tmdb;
      if (tmdb._ruMainPatchedVer && tmdb._ruMainPatchedVer >= PLUGIN_VER_NUM) return;
      if (!tmdb._ruMainOriginal) tmdb._ruMainOriginal = tmdb.main;
      tmdb._ruMainPatched = true;
      tmdb._ruMainPatchedVer = PLUGIN_VER_NUM;

      var originalMain = tmdb._ruMainOriginal;
      tmdb.main = function (params, oncomplite, onerror) {
        registerCustomApiSource();
        var active = getActiveAct();

        var explicitMode = pendingMode || (params && params.ru_mode) || (active && active.ru_mode);
        pendingMode = null;

        var isKidsActive = (typeof isActiveProfileKids === 'function' && isActiveProfileKids());
        var startMode = isKidsActive ? 'kids_home' : getStartMode();
        var mode = isKidsActive
          ? ((explicitMode && (explicitMode === 'kids_home' || String(explicitMode).indexOf('all_cartoons') === 0 || explicitMode === 'ru_soviet_kids')) ? explicitMode : 'kids_home')
          : (explicitMode || (startMode === 'ask' ? currentMode : startMode));
        if (params && typeof params === 'object' && !params.ru_mode) {
          params.ru_mode = mode;
        }
        if (active && active.component === 'main') {
          if (!active.ru_mode) active.ru_mode = mode;
          active._ru_list_rev = listDataRev;
          active._ru_tl_rev = timelineDataRev;
        }

        var wrappedComplite = function () {
          if (!mainFirstReadyAt) mainFirstReadyAt = Date.now();
          if (typeof oncomplite === 'function') return oncomplite.apply(this, arguments);
        };

        if (mode === 'standard' && typeof originalMain === 'function') {
          resetQueuesForNewScreen();
          lastRenderedMode = 'standard';
          return originalMain.call(this, params, wrappedComplite, onerror);
        }

        var gen = resetQueuesForNewScreen();
        lastRenderedMode = mode;
        var parts;
        if (mode === 'kids_home') parts = buildPartsForKidsHome(typeof getActiveKidsAge === 'function' ? getActiveKidsAge() : '7_12', gen);
        else if (mode === 'combo') parts = buildPartsForCombo('default', gen);
        else if (mode.indexOf('combo_') === 0) {
          var presetId = mode.slice('combo_'.length);
          parts = buildPartsForCombo(presetId, gen);
        } else if (mode === 'all_movies') parts = buildPartsForCombinedMedia('movies', 'main', gen);
        else if (mode === 'all_movies_genres') parts = buildPartsForCombinedMedia('movies', 'genres', gen);
        else if (mode === 'all_tv') parts = buildPartsForCombinedMedia('tv', 'main', gen);
        else if (mode === 'all_tv_genres') parts = buildPartsForCombinedMedia('tv', 'genres', gen);
        else if (mode === 'all_cartoons') parts = buildPartsForCartoons('all', gen);
        else if (mode === 'all_cartoons_movie') parts = buildPartsForCartoons('movie', gen);
        else if (mode === 'all_cartoons_tv') parts = buildPartsForCartoons('tv', gen);
        else if (mode === 'ru_soviet_kids') parts = buildPartsForCartoons('soviet_kids', gen);
        else if (mode === 'anime_action') parts = buildPartsForAnimeAction(gen);
        else if (mode === 'east_asia') parts = buildPartsForEastAsia(gen);
        else if (mode === 'ru_movies') parts = buildPartsForScope('ru', 'movies', gen);
        else if (mode === 'ru_tv') parts = buildPartsForScope('ru', 'tv', gen);
        else if (mode === 'ru_cartoons') parts = buildPartsForScope('ru', 'cartoons', gen);
        else if (mode === 'ru_soviet') parts = buildPartsForScope('ru', 'soviet', gen);
        else if (mode === 'world') parts = buildPartsForScope('world', 'main', gen);
        else if (mode === 'world_movies') parts = buildPartsForScope('world', 'movies', gen);
        else if (mode === 'world_tv') parts = buildPartsForScope('world', 'tv', gen);
        else if (mode === 'world_cartoons') parts = buildPartsForScope('world', 'cartoons', gen);
        else if (mode === 'world_classic') parts = buildPartsForScope('world', 'classic', gen);
        else if (mode === 'tr') parts = buildPartsForScope('tr', 'main', gen);
        else if (mode === 'tr_tv') parts = buildPartsForScope('tr', 'tv', gen);
        else if (mode === 'tr_movies') parts = buildPartsForScope('tr', 'movies', gen);
        else if (mode === 'kr') parts = buildPartsForScope('kr', 'main', gen);
        else if (mode === 'kr_movies') parts = buildPartsForScope('kr', 'movies', gen);
        else if (mode === 'kr_tv') parts = buildPartsForScope('kr', 'tv', gen);
        else if (mode === 'in') parts = buildPartsForScope('in', 'main', gen);
        else if (mode === 'in_movies') parts = buildPartsForScope('in', 'movies', gen);
        else if (mode === 'in_regions') parts = buildPartsForScope('in', 'regions', gen);
        else if (mode === 'in_tv') parts = buildPartsForScope('in', 'tv', gen);
        else if (mode === 'anime') parts = buildPartsForScope('anime', 'main', gen);
        else if (mode === 'anime_tv') parts = buildPartsForScope('anime', 'tv', gen);
        else if (mode === 'anime_movies') parts = buildPartsForScope('anime', 'movies', gen);
        else if (mode === 'shows') parts = buildPartsForScope('shows', 'main', gen);
        else if (mode === 'shows_genres') parts = buildPartsForScope('shows', 'genres', gen);
        else if (mode === 'ru') parts = buildPartsForScope('ru', 'main', gen);
        else {
          logWarn('tmdb.main.unknownMode', mode);
          parts = buildPartsForScope('ru', 'main', gen);
        }

        parts = applyCustomCategoryLayout(mode, parts, gen);
        Lampa.Api.partNext(parts, parts.length, wrappedComplite, onerror);
      };
    } catch (e) {
      logWarn('patchMainScreen', e);
    }
  }

  function patchActivityPushForWatching() {
    try {
      if (!window.Lampa || !Lampa.Activity || typeof Lampa.Activity.push !== 'function') return;
      if (Lampa.Activity.push._ruWatchingPatchedVer && Lampa.Activity.push._ruWatchingPatchedVer >= PLUGIN_VER_NUM) return;

      var origPush = Lampa.Activity.push._ruWatchingOriginal || Lampa.Activity.push;
      var wrappedPush = function (params) {
        try {
          if (
            params &&
            params.component === 'full' &&
            !params._ru_force_full &&
            params.card &&
            (params.card._ru_watching_row || params.card._ru_favorite_row)
          ) {
            var isWatchCard = !!params.card._ru_watching_row;
            var clickMode = String(Lampa.Storage.get(PLUGIN_ID + '_watching_click_mode', 'instant') || 'instant');
            if (isWatchCard && clickMode === 'instant') {
              var ongClick = getOngoingNewEpisodeState(params.card);
              if (ongClick && ongClick.hasNew) {
                noty('Торшер: ' + ongClick.label + ' — ищу обновлённый торрент…');
                runBestTorrentSearch(params.card, ongClick.season, 'watch', {
                  minEpisode: ongClick.nextEp,
                  autoPlayEpisodeNum: ongClick.nextEp,
                  autoPlaySeason: ongClick.season,
                  sidePreview: true
                });
                return;
              }
              var devEntry = typeof getDeviceLocalTorrentForCard === 'function' ? getDeviceLocalTorrentForCard(params.card) : null;
              var devMatches = !!(
                devEntry &&
                devEntry.torrent &&
                (
                  devEntry.bestAvailable ||
                  devEntry.userApproved ||
                  typeof doesTorrentMatchDevicePreset !== 'function' ||
                  doesTorrentMatchDevicePreset(devEntry.torrent, params.card)
                )
              );
              if (devEntry && devEntry.torrent && devMatches) {
                if (openSavedTorrent(devEntry.torrent, params.card, { autoPlayEpisode: true, autoMatched: true, skipDeviceCache: true })) {
                  return;
                }
              }
              var syncedTor = params.card._ru_torrent;
              var syncedMatchesDevice = !!(
                syncedTor &&
                (typeof doesTorrentMatchDevicePreset !== 'function' || doesTorrentMatchDevicePreset(syncedTor, params.card))
              );
              if (syncedTor && syncedMatchesDevice && !devEntry) {
                if (openSavedTorrent(syncedTor, params.card, { autoPlayEpisode: true, autoMatched: true })) {
                  return;
                }
              }
              var mismatchTor = (devEntry && devEntry.torrent) ? devEntry.torrent : syncedTor;
              var stProg = typeof resolveWatchingCardProgress === 'function' ? resolveWatchingCardProgress(params.card) : null;
              var reqSeason = isCardTv(params.card) ? ((stProg && stProg.season) || Number(mismatchTor && mismatchTor._season) || 1) : 0;
              var reqEp = isCardTv(params.card) ? ((stProg && stProg.episode) || 0) : 0;

              // Если сохранённый торрент (с другого устройства или выбранный вручную) не совпадает с пресетом этого устройства —
              // предлагаем выбор: подобрать лучший под это устройство или запустить текущий.
              if (mismatchTor && window.Lampa && Lampa.Select && typeof Lampa.Select.show === 'function' && typeof runBestTorrentSearch === 'function') {
                var savedBadge = typeof extractQualityBadgeFromTorrent === 'function' ? extractQualityBadgeFromTorrent(mismatchTor, params.card) : null;
                var savedQLabel = (savedBadge && savedBadge.text) ? savedBadge.text : 'другое качество';
                var devCfgNow = typeof getBestTorrentConfig === 'function' ? getBestTorrentConfig() : { resolution: '1080', dvMode: 'exclude' };
                var targetQLabel = devCfgNow.resolution === '2160'
                  ? (devCfgNow.dvMode === 'prefer' ? '4K · DV' : '4K')
                  : (devCfgNow.resolution ? (devCfgNow.resolution + 'p') : 'авто');
                var cardRef = params.card;
                Lampa.Select.show({
                  title: 'Качество торрента отличается (' + savedQLabel + ')',
                  _ru_custom_select: true,
                  items: [
                    { title: '🎯 Подобрать лучший под это устройство (' + targetQLabel + ')', subtitle: 'Найти и запустить торрент по настройкам этого устройства', act: 'best' },
                    { title: '▶ Запустить сохранённый (' + savedQLabel + ')', subtitle: 'Открыть торрент без переподбора', act: 'keep' }
                  ],
                  onSelect: function (sel) {
                    if (!sel) return;
                    if (typeof closeSelectOnly === 'function') closeSelectOnly();
                    if (sel.act === 'best') {
                      if (typeof pauseWatchingQualityPrefetch === 'function') pauseWatchingQualityPrefetch();
                      setTimeout(function () {
                        runBestTorrentSearch(cardRef, reqSeason, 'watch', {
                          autoPlayEpisodeNum: reqEp,
                          autoPlaySeason: reqSeason,
                          sidePreview: false
                        });
                      }, 180);
                    } else if (sel.act === 'keep') {
                      if (typeof saveDeviceLocalTorrentForCard === 'function') {
                        saveDeviceLocalTorrentForCard(cardRef, mismatchTor, { userApproved: true });
                      }
                      setTimeout(function () {
                        openSavedTorrent(mismatchTor, cardRef, { autoPlayEpisode: true, skipDeviceCache: true });
                      }, 180);
                    }
                  },
                  onBack: function () { backToController('content'); }
                });
                return;
              }
              if (typeof runBestTorrentSearch === 'function') {
                noty('Торшер: подбираю качество под это устройство…');
                runBestTorrentSearch(params.card, reqSeason, 'watch', {
                  autoPlayEpisodeNum: reqEp,
                  autoPlaySeason: reqSeason,
                  sidePreview: false
                });
                return;
              }
            }
            openWatchingCardMenu(params.card, isWatchCard ? 'watching' : 'favorites');
            return;
          }
        } catch (err) {
          logWarn('activityPushIntercept', err);
        }
        return origPush.apply(this, arguments);
      };

      wrappedPush._ruWatchingPatched = true;
      wrappedPush._ruWatchingPatchedVer = PLUGIN_VER_NUM;
      wrappedPush._ruWatchingOriginal = origPush;
      Lampa.Activity.push = wrappedPush;
    } catch (e) {
      logWarn('patchActivityPushForWatching', e);
    }
  }

  function openOtherStartModesPicker(shouldRemember, fallbackMode) {
    try {
      var items = [
        { title: 'Все фильмы', mode: 'all_movies' },
        { title: 'Все сериалы', mode: 'all_tv' },
        { title: 'Мультфильмы', mode: 'all_cartoons' },
        { title: 'Турецкое', mode: 'tr' },
        { title: 'Корейское', mode: 'kr' },
        { title: 'Индийское', mode: 'in' },
        { title: 'Японское аниме', mode: 'anime' },
        { title: 'ТВ-шоу (РФ)', mode: 'shows' }
      ];
      for (var p = 0; p < COMBO_PRESETS.length; p++) {
        items.push({ title: 'Пресет: ' + COMBO_PRESETS[p].title, mode: COMBO_PRESETS[p].mode });
      }

      if (window.Lampa && Lampa.Select && typeof Lampa.Select.show === 'function') {
        Lampa.Select.show({
          title: shouldRemember ? 'Другие варианты (запомнить выбор)' : 'Другие варианты главной',
          items: items,
          onSelect: function (a) {
            if (!a || !a.mode) return;
            setLastModalMode(a.mode);
            if (shouldRemember && isValidConcreteMode(a.mode)) {
              try {
                Lampa.Storage.set(PLUGIN_ID + '_start_mode', a.mode);
                markSettingsUpdated();
                scheduleSyncPush('settings');
                noty('Запомнено: ' + getTitleForMode(a.mode));
              } catch (e) {}
            }
            var needReload = lastRenderedMode !== a.mode;
            currentMode = a.mode;
            backToController('content');
            if (needReload) reloadMain(a.mode, false);
            setTimeout(addLeftMenuButtons, 200);
          },
          onBack: function () {
            // Выбор не сделан — start_mode остаётся прежним ('ask'), на следующем запуске окно снова появится
            backToController('content');
          }
        });
      }
    } catch (e) {
      logWarn('openOtherStartModesPicker', e);
      backToController('content');
    }
  }

  function scheduleStartupModeModal(minDelayMs) {
    try {
      if (getStartMode() !== 'ask') return;
      if (isModalOpen || sessionModalShown) return;
      if (startupModeTimer) { clearTimeout(startupModeTimer); startupModeTimer = null; }
      var startedWaitAt = Date.now();
      var minWait = typeof minDelayMs === 'number' ? minDelayMs : 500;
      var maxWait = Math.max(2600, minWait + 1600);

      function tryOpen() {
        startupModeTimer = null;
        if (getStartMode() !== 'ask' || isModalOpen || sessionModalShown) return;
        var elapsed = Date.now() - startedWaitAt;
        var mainSettled = mainFirstReadyAt > 0 && (Date.now() - mainFirstReadyAt >= 450);
        if ((mainSettled && elapsed >= minWait) || elapsed >= maxWait) {
          showModeModal();
        } else {
          startupModeTimer = setTimeout(tryOpen, 150);
        }
      }

      startupModeTimer = setTimeout(tryOpen, Math.min(minWait, 250));
    } catch (e) {
      logWarn('scheduleStartupModeModal', e);
    }
  }

// === MODULE: 04_ui_events_menu.js — Стартовое окно, кнопки карточки, события приложения и меню ===
  function showModeModal() {
    try {
      if (getStartMode() !== 'ask') return;
      var now = Date.now();
      if (isModalOpen || now - lastModalAt < 1500) return;
      if (!window.Lampa || !Lampa.Select || typeof Lampa.Select.show !== 'function') return;

      injectStyles();
      closeSelectOnly();

      isModalOpen = true;
      sessionModalShown = true;
      lastModalAt = now;
      modalFocusRestores = 0;

      var openedAt = now;
      var autoMode = getLastModalMode();
      var autoTitle = getTitleForMode(autoMode);
      var closed = false;
      var countdown = null;
      var watchdog = null;
      var timerCancelled = false;
      var rememberChoice = false;
      var reopenAttempts = 0;
      var MAX_REOPEN = 4;
      var lastRenderAt = 0;
      var keyNs = '.ruStartSel' + now;

      var timerSec = (function () {
        try {
          var v = parseInt(Lampa.Storage.get(PLUGIN_ID + '_start_timer_sec', '5'), 10);
          return isNaN(v) ? 5 : Math.max(0, Math.min(30, v));
        } catch (e) { return 5; }
      })();
      var remainingSec = timerSec;

      function stopAll() {
        if (countdown) { countdown.stop(); countdown = null; }
        if (watchdog) { clearInterval(watchdog); watchdog = null; }
        try { if (typeof window.$ === 'function') $(document).off(keyNs); } catch (e) {}
      }

      function cancelTimer() {
        if (timerCancelled) return;
        timerCancelled = true;
        if (countdown) { countdown.stop(); countdown = null; }
        try {
          if (typeof window.$ === 'function') {
            $('.selectbox__title').text('Торшер ' + PLUGIN_VER + ' — выбор главной');
          }
        } catch (e) {}
      }

      function runPendingStartupSync() {
        if (startupSyncPending) {
          startupSyncPending = false;
          setTimeout(function () { syncAllAccounts({ reason: 'startup', manual: false }); }, 600);
        }
      }

      function applyMode(newMode) {
        if (closed) return;
        closed = true;
        isModalOpen = false;
        stopAll();

        if (newMode === '__other__') {
          var saveFlag = rememberChoice;
          openOtherStartModesPicker(saveFlag, autoMode);
          return;
        }

        setLastModalMode(newMode);
        if (rememberChoice && isValidConcreteMode(newMode)) {
          try {
            Lampa.Storage.set(PLUGIN_ID + '_start_mode', newMode);
            if (typeof markSettingsUpdated === 'function') markSettingsUpdated();
            if ((typeof isLocalHomePerDevice !== 'function' || !isLocalHomePerDevice()) && typeof scheduleSyncPush === 'function') {
              scheduleSyncPush('start_mode', 1200);
            }
          } catch (e) {}
        }

        var needReload = lastRenderedMode !== newMode;
        currentMode = newMode;
        backToController('content');
        if (needReload) reloadMain(newMode, false);
        setTimeout(addLeftMenuButtons, 200);
        runPendingStartupSync();
      }

      function attachBackdropGuard() {
        try {
          if (typeof window.$ !== 'function') return;
          var $layer = $('.selectbox__layer');
          if (!$layer.length) return;
          var layerEl = $layer[0];
          if (layerEl && !layerEl._ruGuardAttached) {
            layerEl._ruGuardAttached = true;
            var guardFn = function (ev) {
              if (closed) return;
              if (!timerCancelled || (Date.now() - openedAt < 2500)) {
                if (ev) {
                  if (typeof ev.preventDefault === 'function') ev.preventDefault();
                  if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
                  else if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
                }
                cancelTimer();
              }
            };
            layerEl.addEventListener('mousedown', guardFn, true);
            layerEl.addEventListener('pointerdown', guardFn, true);
            layerEl.addEventListener('touchstart', guardFn, true);
            layerEl.addEventListener('click', guardFn, true);
            layerEl.addEventListener('touchend', guardFn, true);
          }
        } catch (e) {}
      }

      function renderSelect(withTimer) {
        if (closed) return;
        lastRenderAt = Date.now();
        var items = [
          { title: 'Наше кино', mode: 'ru', selected: autoMode === 'ru' },
          { title: 'Мир', mode: 'world', selected: autoMode === 'world' },
          { title: 'Комбинация', mode: 'combo', selected: autoMode === 'combo' },
          { title: 'Стандарт', mode: 'standard', selected: autoMode === 'standard' },
          { title: 'Другие варианты', mode: '__other__' },
          {
            title: (rememberChoice ? '☑ ' : '☐ ') + 'Запомнить выбор',
            mode: '__remember__',
            subtitle: rememberChoice ? 'Включено' : ''
          }
        ];

        Lampa.Select.show({
          _ruOwn: true,
          title: withTimer
            ? ('Торшер ' + PLUGIN_VER + ' — ' + autoTitle + ' (' + remainingSec + 'с)')
            : ('Торшер ' + PLUGIN_VER + ' — выбор главной'),
          items: items,
          onSelect: function (a) {
            if (!a || !a.mode) return;
            if (a.mode === '__remember__') {
              cancelTimer();
              rememberChoice = !rememberChoice;
              setTimeout(function () {
                if (!closed) renderSelect(false);
              }, 40);
              return;
            }
            applyMode(a.mode);
          },
          onBack: function () {
            if (closed) return;
            if (Date.now() - lastRenderAt < 350) {
              setTimeout(function () {
                if (!closed && typeof window.$ === 'function' && $('.selectbox').length === 0 && reopenAttempts < MAX_REOPEN) {
                  reopenAttempts += 1;
                  renderSelect(!timerCancelled && timerSec > 0);
                }
              }, 80);
              return;
            }
            closed = true;
            isModalOpen = false;
            stopAll();
            backToController('content');
            runPendingStartupSync();
          }
        });
        setTimeout(attachBackdropGuard, 30);
      }

      renderSelect(timerSec > 0);

      if (typeof window.$ === 'function') {
        $(document).on('keydown' + keyNs + ' pointerdown' + keyNs, function () {
          if (Date.now() - openedAt > 250) cancelTimer();
        });
      }

      // Сторож (Вариант Б): если фоновая загрузка main или другой плагин Lampa
      // закрыли .selectbox или увели контроллер со 'select' без действия пользователя — восстанавливаем окно.
      watchdog = setInterval(function () {
        if (closed) {
          if (watchdog) { clearInterval(watchdog); watchdog = null; }
          return;
        }
        try {
          if (typeof window.$ !== 'function') return;
          var hasBox = $('.selectbox').length > 0;
          if (!hasBox) {
            if (Date.now() - lastRenderAt > 220 && reopenAttempts < MAX_REOPEN) {
              reopenAttempts += 1;
              renderSelect(!timerCancelled && timerSec > 0);
            } else if (reopenAttempts >= MAX_REOPEN && Date.now() - lastRenderAt > 1200) {
              closed = true;
              isModalOpen = false;
              stopAll();
              runPendingStartupSync();
            }
          } else {
            attachBackdropGuard();
            if (window.Lampa && Lampa.Controller && typeof Lampa.Controller.enabled === 'function') {
              var en = Lampa.Controller.enabled();
              if (en && en.name && en.name !== 'select' && modalFocusRestores < 16) {
                modalFocusRestores += 1;
                backToController('select');
              }
            }
          }
        } catch (e) {}
      }, 250);

      if (timerSec > 0) {
        countdown = createCountdown(
          timerSec,
          function (left) {
            remainingSec = left;
            if (!closed && !timerCancelled && typeof window.$ === 'function') {
              $('.selectbox__title').text('Торшер ' + PLUGIN_VER + ' — ' + autoTitle + ' (' + left + 'с)');
            }
          },
          function () {
            closeSelectOnly();
            applyMode(autoMode);
          },
          function () {
            return !closed;
          },
          null
        );
      } else {
        timerCancelled = true;
      }
    } catch (e) {
      logWarn('showModeModal', e);
      isModalOpen = false;
    }
  }
  function handleAppResume() {
    try {
      var sm = getStartMode();
      var active = getActiveAct();

      if (lastHiddenAt > 0 && (Date.now() - lastHiddenAt >= 30 * 1000)) {
        if (typeof syncAllAccounts === 'function') {
          setTimeout(function () { syncAllAccounts({ reason: 'resume', manual: false }); }, 400);
        }
      }
      if (active && active.component !== 'main') return;
      if (isBlockingOverlayActive()) return;
      if (sm === 'ask') {
        var awayLongEnough = lastHiddenAt > 0 && (Date.now() - lastHiddenAt >= MODAL_RESUME_COOLDOWN_MS);
        if (!sessionModalShown || awayLongEnough) {
          setTimeout(showModeModal, 300);
        }
      } else if (sm !== 'standard') {
        setTimeout(ensureCustomMainIfNeeded, 300);
      }
    } catch (e) {
      logWarn('handleAppResume', e);
    }
  }

  // --- Кнопки в карточке фильма ---

  function updateToggleBtn($btn, active, activeText, inactiveText) {
    $btn.find('span').text(active ? activeText : inactiveText);
    $btn.toggleClass('ru-is-active', !!active);
  }

  function injectCardButtons(e) {
    try {
      if (!e || !e.data || !e.data.movie || !e.object || !e.object.activity) return;
      var card = e.data.movie;
      lastOpenedCard = card;
      if (typeof requestBackgroundPull === 'function') {
        requestBackgroundPull('open_card', 20000);
      }

      var $render = e.object.activity.render();
      if (!$render || !$render.length || $render.find('.button--ru-watched').length) return;

      var $buttons = $render.find('.full-start-new__buttons, .full-start__buttons').first();
      if (!$buttons.length) return;

      // Отключаем и скрываем встроенные кнопки Lampa «Избранное» и «Ещё»
      var $book = $buttons.find('.button--book');
      if ($book.length) {
        $book.removeClass('selector').addClass('hide').css('display', 'none').off();
      }
      var $opts = $buttons.find('.button--options, .button--reaction, .button--reactions, .button--subscribe, .view--subscribe');
      if ($opts.length) {
        $opts.removeClass('selector').addClass('hide').css('display', 'none').off();
      }
      // На случай нестандартного класса кнопки «Реакции» в форках Lampa
      $buttons.children().each(function () {
        var $b = $(this);
        if ($b.hasClass('button--ru-favorite') || $b.hasClass('button--ru-watching') || $b.hasClass('button--ru-watched') || $b.hasClass('button--ru-hidden') || $b.hasClass('button--ru-download') || $b.hasClass('button--ru-recommend') || $b.hasClass('button--ru-more')) return;
        var txt = String($b.text() || '').trim().toLowerCase();
        if (txt === 'реакции' || txt === 'reactions') {
          $b.removeClass('selector').addClass('hide').css('display', 'none').off();
        }
      });

      // Кнопки в карточке: Play (лучший торрент), Список торрентов (иконка списка), Скачать (в торрент-клиент)
      setTimeout(function () {
        try {
          var $playBtns = $buttons.find('.button--play');
          if (isPlayDirectTorrentsEnabled() && $playBtns.length) {
            $playBtns.off('hover:enter').on('hover:enter', function () {
              launchBestTorrentFlow(card, 'watch');
            });
          }

          var torListIcon =
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
            '<line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line>' +
            '<circle cx="3.5" cy="6" r="1.2" fill="currentColor"></circle><circle cx="3.5" cy="12" r="1.2" fill="currentColor"></circle><circle cx="3.5" cy="18" r="1.2" fill="currentColor"></circle></svg>';

          var dlIcon =
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>' +
            '<polyline points="7 10 12 15 17 10"></polyline>' +
            '<line x1="12" y1="15" x2="12" y2="3"></line></svg>';

          var $existingTor = $buttons.find('.view--torrent, .button--ru-torrents');
          var $anchorAfterTor = null;
          if ($existingTor.length) {
            // Заменяем иконку штатной кнопки торрентов на иконку списка
            var $firstTor = $existingTor.first();
            $firstTor.find('svg').first().replaceWith(torListIcon);
            $anchorAfterTor = $firstTor;
          } else {
            var $btnTorList = $('<div class="full-start__button selector button--ru-torrents">' + torListIcon + '<span>Список торрентов</span></div>');
            $btnTorList.on('hover:enter', function () {
              openDirectTorrentSearch(card);
            });
            if ($playBtns.length) $playBtns.first().after($btnTorList);
            else $buttons.prepend($btnTorList);
            $anchorAfterTor = $btnTorList;
          }

          if (!$buttons.find('.button--ru-download').length) {
            var $btnDownload = $('<div class="full-start__button selector button--ru-download">' + dlIcon + '<span>Скачать</span></div>');
            var dlLongUntil = 0;
            var dlTouchTimer = null;
            function triggerDownloadLongCopy(ev) {
              dlLongUntil = Date.now() + 700;
              if (ev && typeof ev.preventDefault === 'function') {
                try { ev.preventDefault(); } catch (eP) {}
              }
              try { if (navigator && typeof navigator.vibrate === 'function') navigator.vibrate(25); } catch (eV) {}
              try {
                $btnDownload.css('opacity', '0.55');
                setTimeout(function () { try { $btnDownload.css('opacity', ''); } catch (eO) {} }, 220);
              } catch (eFx) {}
              launchBestTorrentFlow(card, 'copy_magnet');
            }
            $btnDownload.on('hover:long', function (e) {
              triggerDownloadLongCopy(e);
            });
            $btnDownload.on('contextmenu', function (e) {
              triggerDownloadLongCopy(e);
              return false;
            });
            $btnDownload.on('touchstart', function () {
              if (dlTouchTimer) clearTimeout(dlTouchTimer);
              dlTouchTimer = setTimeout(function () {
                dlTouchTimer = null;
                triggerDownloadLongCopy(null);
              }, 550);
            });
            $btnDownload.on('touchend touchcancel touchmove', function (e) {
              if (dlTouchTimer) { clearTimeout(dlTouchTimer); dlTouchTimer = null; }
              if (Date.now() < dlLongUntil && e && typeof e.preventDefault === 'function') {
                try { e.preventDefault(); } catch (eP2) {}
              }
            });
            $btnDownload.on('hover:enter', function () {
              if (Date.now() < dlLongUntil) return;
              launchBestTorrentFlow(card, 'download');
            });
            if ($anchorAfterTor && $anchorAfterTor.length) $anchorAfterTor.after($btnDownload);
            else if ($playBtns.length) $playBtns.first().after($btnDownload);
            else $buttons.prepend($btnDownload);
          }
          // Гарантируем порядок сразу после «Скачать»: Избранное → Рекомендовать → Смотрю сейчас → Просмотрено → Скрыть → [Вся серия] → Ещё
          var $dlAnchor = $buttons.find('.button--ru-download').first();
          if ($dlAnchor.length && $btnFavorite && $btnFavorite.length) {
            $dlAnchor.after($btnFavorite);
            $btnFavorite.after($btnRecommend);
            $btnRecommend.after($btnWatching);
            $btnWatching.after($btnWatched);
            $btnWatched.after($btnHidden);
            if ($btnCol && $btnCol.length) {
              $btnHidden.after($btnCol);
              $btnCol.after($btnMore);
            } else {
              $btnHidden.after($btnMore);
            }
          }
          if (typeof layoutAdaptiveCardButtons === 'function') layoutAdaptiveCardButtons();


        } catch (pe) {
          logWarn('bindDirectPlayTorrent', pe);
        }
      }, 120);

      var starIcon =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
        '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>';
      var eyeIcon =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
      var checkIcon =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
        '<polyline points="20 6 9 17 4 12"></polyline></svg>';
      var listIcon =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
        '<line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line>' +
        '<line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>';

      var $btnFavorite = $('<div class="full-start__button selector button--ru-favorite">' + starIcon + '<span></span></div>');
      var sendIcon = svg24('<line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>');
      var moreIcon = svg24('<circle cx="5" cy="12" r="1.8" fill="currentColor" stroke="none"></circle><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"></circle><circle cx="19" cy="12" r="1.8" fill="currentColor" stroke="none"></circle>');
      var $btnRecommend = $('<div class="full-start__button selector button--ru-recommend">' + sendIcon + '<span>Посоветовать</span></div>');
      var $btnWatching = $('<div class="full-start__button selector button--ru-watching">' + eyeIcon + '<span></span></div>');
      var trashIcon =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">' +
        '<polyline points="3 6 5 6 21 6"></polyline>' +
        '<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>' +
        '<path d="M10 11v6"></path><path d="M14 11v6"></path>' +
        '<path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>';

      var $btnWatched = $('<div class="full-start__button selector button--ru-watched">' + checkIcon + '<span></span></div>');
      var $btnHidden = $('<div class="full-start__button selector button--ru-hidden">' + trashIcon + '<span></span></div>');
      var $btnMore = $('<div class="full-start__button selector button--ru-more ru-btn-overflow-hidden">' + moreIcon + '<span class="ru-more-dot"></span><span>Ещё</span></div>');

      var overflowHiddenIds = [];

      function updateMoreDotIndicator() {
        var $dot = $btnMore.find('.ru-more-dot');
        $dot.removeClass('ru-more-dot--blue ru-more-dot--green ru-more-dot--red ru-more-dot--purple ru-more-dot--gold');
        if (overflowHiddenIds.indexOf('watching') !== -1 && isCardWatching(card)) {
          $dot.addClass('ru-more-dot--blue');
        } else if (overflowHiddenIds.indexOf('watched') !== -1 && isCardWatched(card)) {
          $dot.addClass('ru-more-dot--green');
        } else if (overflowHiddenIds.indexOf('favorite') !== -1 && isCardFavorite(card)) {
          $dot.addClass('ru-more-dot--gold');
        } else if (overflowHiddenIds.indexOf('hidden') !== -1 && isCardHidden(card)) {
          $dot.addClass('ru-more-dot--red');
        }
      }

      function syncCardStateButtons() {
        updateToggleBtn($btnFavorite, isCardFavorite(card), 'Избранное ✓', 'Избранное');
        updateToggleBtn($btnWatching, isCardWatching(card), 'Смотрю ✓', 'Смотрю');
        updateToggleBtn($btnWatched, isCardWatched(card), 'Просмотрено ✓', 'Просмотрено');
        updateToggleBtn($btnHidden, isCardHidden(card), 'Скрыто 🗑', 'Скрыть');
        updateMoreDotIndicator();
      }

      function doToggleFavorite() {
        var nowFav = toggleFavorite(card);
        if (nowFav && typeof notifyRecConsumed === 'function') notifyRecConsumed(card, 'favorite');
        syncCardStateButtons();
        settingsDirty = true;
      }

      function doToggleWatching() {
        var nowWatch = toggleWatching(card);
        if (nowWatch && typeof notifyRecConsumed === 'function') notifyRecConsumed(card, 'watching');
        syncCardStateButtons();
        settingsDirty = true;
      }

      function doToggleWatched() {
        var nowW = toggleWatched(card);
        if (nowW && typeof notifyRecConsumed === 'function') notifyRecConsumed(card, 'watched');
        syncCardStateButtons();
        settingsDirty = true;
        if (nowW) {
          noty('✓ Отмечено просмотренным');
        }
      }

      function doToggleHidden() {
        if (typeof confirmToggleHidden === 'function') {
          confirmToggleHidden(card, function () {
            syncCardStateButtons();
            settingsDirty = true;
          });
        } else {
          toggleHidden(card);
          syncCardStateButtons();
          settingsDirty = true;
        }
      }

      syncCardStateButtons();

      $btnFavorite.on('hover:enter', doToggleFavorite);
      $btnRecommend.on('hover:enter', function () {
        if (typeof openRecommendCardMenu === 'function') openRecommendCardMenu(card);
      });
      $btnWatching.on('hover:enter', doToggleWatching);
      $btnWatched.on('hover:enter', doToggleWatched);
      $btnHidden.on('hover:enter', doToggleHidden);

      var $btnCol = null;
      var colNameLabel = '';
      function openCollectionModal() {
        if (!card.belongs_to_collection || !card.belongs_to_collection.id) return;
        var colId = card.belongs_to_collection.id;
        var colName = card.belongs_to_collection.name || 'Вся серия';
        fetchTmdbEndpoint('collection/' + colId, {}, function (colData) {
          var parts = (colData && Array.isArray(colData.parts)) ? colData.parts.slice() : [];
          if (!parts.length) {
            noty('Коллекция пуста');
            return;
          }
          parts.sort(function (a, b) {
            return String(a.release_date || '9999').localeCompare(String(b.release_date || '9999'));
          });
          var wMap = getWatchedMap();
          var items = parts.map(function (p) {
            var k = getCardKey(p);
            var yr = String(p.release_date || '').slice(0, 4);
            var rt = p.vote_average ? Number(p.vote_average).toFixed(1) : '';
            var done = !!(k && wMap[k]);
            return {
              title: (done ? '✓ ' : '') + getCardTitle(p) + (yr ? ' (' + yr + ')' : ''),
              subtitle: (done ? 'Просмотрено · ' : '') + (rt ? '★ ' + rt : 'Открыть карточку'),
              card: p,
              selected: String(p.id) === String(card.id)
            };
          });
          Lampa.Select.show({
            title: colName + ' (' + parts.length + ')',
            _ru_custom_select: true,
            items: items,
            onSelect: function (it) { if (it && it.card) openCardFullForced(it.card); },
            onBack: function () { backToController('content'); }
          });
        }, function () {
          noty('Не удалось загрузить коллекцию');
        });
      }

      if (!isCardTv(card) && card.belongs_to_collection && card.belongs_to_collection.id) {
        colNameLabel = card.belongs_to_collection.name || 'Вся серия';
        var colIcon = svg24('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path>');
        $btnCol = $('<div class="full-start__button selector button--ru-collection">' + colIcon + '<span>Вся серия</span></div>');
        $btnCol.on('hover:enter', openCollectionModal);
      }

      $btnMore.on('hover:enter', function () {
        if (!window.Lampa || !Lampa.Select) return;
        var mItems = [];
        if (overflowHiddenIds.indexOf('watching') !== -1) {
          mItems.push({
            title: isCardWatching(card) ? '👁 Смотрю сейчас — в списке (убрать)' : '👁 Добавить в «Смотрю сейчас»',
            act: 'watching'
          });
        }
        if (overflowHiddenIds.indexOf('watched') !== -1) {
          mItems.push({
            title: isCardWatched(card) ? '✓ Просмотрено — отмечено (снять)' : '✓ Отметить «Просмотрено»',
            act: 'watched'
          });
        }
        if (overflowHiddenIds.indexOf('collection') !== -1 && $btnCol) {
          mItems.push({
            title: '📚 Вся серия' + (colNameLabel && colNameLabel !== 'Вся серия' ? ' — ' + colNameLabel : ''),
            act: 'collection'
          });
        }
        if (overflowHiddenIds.indexOf('favorite') !== -1) {
          mItems.push({
            title: isCardFavorite(card) ? '★ Избранное — в списке (убрать)' : '☆ Добавить в «Избранное»',
            act: 'favorite'
          });
        }
        if (overflowHiddenIds.indexOf('hidden') !== -1) {
          mItems.push({
            title: isCardHidden(card) ? '🗑 Скрыто — вернуть из скрытых' : '🗑 Скрыть фильм…',
            act: 'hidden'
          });
        }
        if (overflowHiddenIds.indexOf('recommend') !== -1) {
          mItems.push({ title: '✈ Посоветовать другу / группе', subtitle: 'Отправить в «Друзья рекомендуют»', act: 'recommend' });
        }
        if (!mItems.length) return;
        Lampa.Select.show({
          title: 'Действия с фильмом',
          _ru_custom_select: true,
          items: mItems,
          onSelect: function (sel) {
            if (!sel) {
              backToController('content');
              return;
            }
            if (sel.act === 'recommend' && typeof openRecommendCardMenu === 'function') {
              openRecommendCardMenu(card);
            } else if (sel.act === 'favorite') {
              doToggleFavorite();
              backToController('content');
            } else if (sel.act === 'watching') {
              doToggleWatching();
              backToController('content');
            } else if (sel.act === 'watched') {
              doToggleWatched();
              backToController('content');
            } else if (sel.act === 'hidden') {
              doToggleHidden();
            } else if (sel.act === 'collection') {
              openCollectionModal();
            } else {
              backToController('content');
            }
          },
          onBack: function () { backToController('content'); }
        });
      });

      var $firstBook = $book.first();
      if ($firstBook.length) {
        $firstBook.after($btnFavorite);
        $btnFavorite.after($btnRecommend);
        $btnRecommend.after($btnWatching);
        $btnWatching.after($btnWatched);
        $btnWatched.after($btnHidden);
        if ($btnCol) {
          $btnHidden.after($btnCol);
          $btnCol.after($btnMore);
        } else {
          $btnHidden.after($btnMore);
        }
      } else {
        $buttons.append($btnFavorite, $btnRecommend, $btnWatching, $btnWatched, $btnHidden);
        if ($btnCol) $buttons.append($btnCol);
        $buttons.append($btnMore);
      }

      // v0.99.48: 1 ряд — если все кнопки влезают (ТВ / горизонтальный экран / большой планшет), «⋯» скрыта.
      // Если не влезают — ровно 1 ряд из 6 компактных кнопок:
      // 1. Play, 2. Торренты, 3. Скачать, 4. Избранное, 5. Рекомендовать, 6. «⋯» Ещё (внутри: Смотрю сейчас, Просмотрено, Скрыть, Вся серия).
      var overflowOrder = [];
      if ($btnCol) overflowOrder.push({ id: 'collection', $el: $btnCol });
      overflowOrder.push(
        { id: 'hidden', $el: $btnHidden },
        { id: 'watched', $el: $btnWatched },
        { id: 'watching', $el: $btnWatching },
        { id: 'recommend', $el: $btnRecommend },
        { id: 'favorite', $el: $btnFavorite }
      );

      function layoutAdaptiveCardButtons() {
        try {
          var box = $buttons[0];
          if (!box || !box.clientWidth) return;
          overflowOrder.forEach(function (o) { o.$el.removeClass('ru-btn-overflow-hidden'); });
          $btnMore.addClass('ru-btn-overflow-hidden');
          $buttons.removeClass('ru-buttons-one-row-6');
          overflowHiddenIds = [];

          var maxW = box.clientWidth;
          function measureVisibleLayout() {
            var total = 0;
            var children = box.children;
            var count = 0;
            var rowTops = [];
            for (var i = 0; i < children.length; i++) {
              var ch = children[i];
              if (!ch || ch.classList.contains('ru-btn-overflow-hidden')) continue;
              var st = window.getComputedStyle ? window.getComputedStyle(ch) : null;
              if (st && st.display === 'none') continue;
              var w = ch.offsetWidth || 0;
              if (!w) continue;
              var mr = st ? (parseFloat(st.marginRight) || 0) : 0;
              var ml = st ? (parseFloat(st.marginLeft) || 0) : 0;
              total += w + ml + mr;
              count++;
              var topVal = Math.round((ch.offsetTop || 0) / 10);
              if (rowTops.indexOf(topVal) === -1) rowTops.push(topVal);
            }
            var boxSt = window.getComputedStyle ? window.getComputedStyle(box) : null;
            var gap = boxSt ? (parseFloat(boxSt.columnGap || boxSt.gap) || 0) : 0;
            if (count > 1 && gap > 0) total += gap * (count - 1);
            return { total: total, count: count, rows: rowTops.length || 1 };
          }

          var m0 = measureVisibleLayout();
          // 1. Все кнопки помещаются в 1 ряд — показываем всё без «⋯»
          if (m0.total <= maxW + 4 && m0.rows <= 1) {
            updateMoreDotIndicator();
            return;
          }

          // 2. Не влезают в 1 ряд — включаем компактный 1 ряд из 6 кнопок:
          // [Play, Торренты, Скачать, Избранное, Рекомендовать, «⋯»], остальное (Смотрю сейчас, Просмотрено, Скрыть, Вся серия) прячется в «⋯»
          $buttons.addClass('ru-buttons-one-row-6');
          $btnMore.removeClass('ru-btn-overflow-hidden');
          for (var k = 0; k < overflowOrder.length; k++) {
            var oid = overflowOrder[k].id;
            if (oid === 'collection' || oid === 'hidden' || oid === 'watched' || oid === 'watching') {
              overflowOrder[k].$el.addClass('ru-btn-overflow-hidden');
              overflowHiddenIds.push(oid);
            }
          }
          // Если из-за сторонних кнопок видимых всё ещё > 6, допрячем следующие в overflowOrder до ровно 6
          if (measureVisibleLayout().count > 6) {
            for (var k2 = 0; k2 < overflowOrder.length; k2++) {
              var oid2 = overflowOrder[k2].id;
              if (overflowHiddenIds.indexOf(oid2) !== -1) continue;
              overflowOrder[k2].$el.addClass('ru-btn-overflow-hidden');
              overflowHiddenIds.push(oid2);
              if (measureVisibleLayout().count <= 6) break;
            }
          }
          updateMoreDotIndicator();
        } catch (eLay) {}
      }

      // Лёгкий наблюдатель за контейнером кнопок карточки + пересчёт при повороте экрана
      try {
        if (typeof MutationObserver === 'function' && $buttons[0] && !$buttons[0]._ruBtnObs) {
          var btnBoxEl = $buttons[0];
          var btnObsTimer = null;
          var btnObs = new MutationObserver(function () {
            if (!document.body || !document.body.contains(btnBoxEl)) {
              try { btnObs.disconnect(); } catch (eD) {}
              return;
            }
            if (btnObsTimer) clearTimeout(btnObsTimer);
            btnObsTimer = setTimeout(function () {
              btnObsTimer = null;
              layoutAdaptiveCardButtons();
            }, 60);
          });
          btnObs.observe(btnBoxEl, { childList: true });
          btnBoxEl._ruBtnObs = btnObs;
          setTimeout(function () { try { btnObs.disconnect(); } catch (eD2) {} }, 15000);
        }
        if (typeof window !== 'undefined' && window.addEventListener && $buttons[0] && !$buttons[0]._ruBtnResize) {
          var btnResizeEl = $buttons[0];
          var btnResizeTimer = null;
          var onCardBtnResize = function () {
            if (!document.body || !document.body.contains(btnResizeEl)) {
              try {
                window.removeEventListener('resize', onCardBtnResize);
                window.removeEventListener('orientationchange', onCardBtnResize);
              } catch (eR) {}
              return;
            }
            if (btnResizeTimer) clearTimeout(btnResizeTimer);
            btnResizeTimer = setTimeout(function () {
              btnResizeTimer = null;
              layoutAdaptiveCardButtons();
            }, 120);
          };
          window.addEventListener('resize', onCardBtnResize);
          window.addEventListener('orientationchange', onCardBtnResize);
          btnResizeEl._ruBtnResize = onCardBtnResize;
        }
      } catch (eBtnObs) {}

      if (typeof injectCardRecBanner === 'function') {
        injectCardRecBanner($render, card);
      }
      setTimeout(layoutAdaptiveCardButtons, 40);
      setTimeout(layoutAdaptiveCardButtons, 260);

      if (typeof injectQuickPickRowIntoMovieCard === 'function') {
        injectQuickPickRowIntoMovieCard($render, $buttons, card);
      }
    } catch (err) {
      logWarn('injectCardButtons', err);
    }
  }

  function resolveCurrentCard(candidate, strictTorrent) {
    if (candidate && candidate.id) return candidate;
    try {
      var active = getActiveAct();
      if (active && active.card && active.card.id) return active.card;
      if (active && active.movie && active.movie.id) return active.movie;
    } catch (e) {}
    if (strictTorrent) {
      if (activeTorrentSessionCard && activeTorrentSessionCard.id && (Date.now() - activeTorrentSessionAt < 60000)) {
        return activeTorrentSessionCard;
      }
      return null;
    }
    return lastOpenedCard;
  }

  function markCardAsWatching(candidate, torrent) {
    try {
      var card = resolveCurrentCard(candidate, !!torrent);
      if (card && card.id) {
        var listChanged = addToWatching(card, torrent);
        if (listChanged) watchingRowDirty = true;
        else timelineDataRev += 1;
      }
    } catch (err) {
      logWarn('markCardAsWatching', err);
    }
  }

  function wrapMethod(obj, methodName, onCall) {
    try {
      if (!obj || typeof obj[methodName] !== 'function' || obj[methodName]._ruWrapped) return;
      var orig = obj[methodName];
      var wrapped = function () {
        var capturedArgs = Array.prototype.slice.call(arguments);
        var result = orig.apply(this, arguments);
        setTimeout(function () {
          try { onCall(capturedArgs); } catch (err) { logWarn('wrap:' + methodName, err); }
        }, 0);
        return result;
      };
      wrapped._ruWrapped = true;
      obj[methodName] = wrapped;
    } catch (e) {
      logWarn('wrapMethod:' + methodName, e);
    }
  }

  function extractCardFromArgs(args) {
    if (!args || !args.length) return null;
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      if (!a || typeof a !== 'object') continue;
      if (a.id && (a.title || a.name || a.original_title || a.original_name || a.poster_path)) return a;
      if (a.movie && a.movie.id) return a.movie;
      if (a.card && a.card.id) return a.card;
    }
    return null;
  }

  function extractTorrentFromArgs(args, isAndroid) {
    if (!args || !args.length) return null;
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      if (typeof a === 'string' && (a.indexOf('magnet:') === 0 || a.indexOf('.torrent') !== -1 || a.indexOf('http') === 0)) {
        return { Link: a, MagnetUri: a.indexOf('magnet:') === 0 ? a : '', _android: !!isAndroid };
      }
      if (a && typeof a === 'object' && (a.MagnetUri || a.Link || a.Hash || a.hash || a.magnet || a.link)) {
        var t = compactTorrent(a);
        if (t && isAndroid) t._android = true;
        return t;
      }
    }
    return null;
  }

  function patchTorrentDownloadHooks() {
    try {
      if (window.Lampa && Lampa.Torrent) {
        ['start', 'open'].forEach(function (fn) {
          try {
            if (typeof Lampa.Torrent[fn] !== 'function' || Lampa.Torrent[fn]._ruWrapped) return;
            var origFn = Lampa.Torrent[fn];
            var wrappedFn = function () {
              try {
                var movieArg = arguments && arguments.length > 1 ? arguments[1] : null;
                if (movieArg && typeof movieArg === 'object') {
                  if (movieArg.id) {
                    activeTorrentSessionCard = movieArg;
                    activeTorrentSessionAt = Date.now();
                  }
                  if (isCardTv(movieArg)) {
                    if (!movieArg.number_of_seasons) {
                      movieArg.number_of_seasons = Number(movieArg.watched_seasons || 1) || 1;
                    }
                    if (!movieArg.original_name) {
                      movieArg.original_name = movieArg.original_title || movieArg.name || movieArg.title || ('tv_' + movieArg.id);
                    }
                    if (!movieArg.original_title) {
                      movieArg.original_title = movieArg.original_name;
                    }
                  }
                }
              } catch (e) {}
              var isNestedTorrentCall = torrentLaunchDepth > 0;
              torrentLaunchDepth += 1;
              if (!isNestedTorrentCall) {
                singleFileAutoPlayGen += 1;
                if (pendingAutoPlayEpisodeArmed) {
                  pendingAutoPlayEpisodeGen = singleFileAutoPlayGen;
                  pendingAutoPlayEpisodeArmed = false;
                }
                if (pendingAutoPlayMovieArmed) {
                  pendingAutoPlayMovieGen = singleFileAutoPlayGen;
                  pendingAutoPlayMovieArmed = false;
                }
              }
              var capturedArgs = Array.prototype.slice.call(arguments);
              var res;
              try {
                res = origFn.apply(this, arguments);
              } finally {
                torrentLaunchDepth = Math.max(0, torrentLaunchDepth - 1);
              }
              setTimeout(function () {
                try { scheduleSingleFileAutoPlayCheck(false); } catch (eAp) {}
              }, 25);
              setTimeout(function () {
                try {
                  markCardAsWatching(extractCardFromArgs(capturedArgs), extractTorrentFromArgs(capturedArgs, false));
                } catch (err) {
                  logWarn('wrap:' + fn, err);
                }
              }, 0);
              return res;
            };
            wrappedFn._ruWrapped = true;
            Lampa.Torrent[fn] = wrappedFn;
          } catch (e) {
            logWarn('patchTorrent:' + fn, e);
          }
        });
        ['download', 'add'].forEach(function (fn) {
          wrapMethod(Lampa.Torrent, fn, function (args) {
            markCardAsWatching(extractCardFromArgs(args), extractTorrentFromArgs(args, false));
          });
        });
      }
      if (window.Lampa && Lampa.Android) {
        wrapMethod(Lampa.Android, 'openTorrent', function (args) {
          markCardAsWatching(extractCardFromArgs(args), extractTorrentFromArgs(args, true));
        });
        wrapMethod(Lampa.Android, 'openLink', function (args) {
          var url = args && args[0];
          if (typeof url === 'string' && (url.indexOf('magnet:') === 0 || url.indexOf('.torrent') !== -1)) {
            markCardAsWatching(null, { Link: url, MagnetUri: url.indexOf('magnet:') === 0 ? url : '', _android: true });
          }
        });
      }
      if (window.Lampa && Lampa.Listener) {
        Lampa.Listener.follow('torrent', function (e) {
          if (e && (e.type === 'start' || e.type === 'open' || e.type === 'download' || e.type === 'add')) {
            markCardAsWatching(
              e.movie || e.card || (e.data && e.data.movie),
              e.element || e.torrent || (e.data && e.data.element)
            );
          }
        });
      }
    } catch (e) {
      logWarn('patchTorrentDownloadHooks', e);
    }
  }

  function hookPlaybackAndCardEvents() {
    try {
      if (window.Lampa && Lampa.Listener) {
        Lampa.Listener.follow('full', function (e) {
          if (e && e.type === 'complite') injectCardButtons(e);
        });
      }
      if (window.Lampa && Lampa.Player && Lampa.Player.listener) {
        var timelineCheckTimer = null;
        Lampa.Player.listener.follow('start', function (e) {
          try {
            var pCard = e && (e.card || e.movie || (e.data && e.data.card));
            var pTor = e && (e.torrent || e.element || (e.data && e.data.torrent));
            if (e && e.timeline && e.timeline.hash) {
              setLastPlayedTimelineHash(e.timeline.hash);
            }
            if (!pTor && e && typeof e.url === 'string') {
              var urlHash = extractTorrentInfoHash(e.url);
              if (urlHash) pTor = { Hash: urlHash, MagnetUri: buildPortableMagnet(urlHash, pCard ? getCardTitle(pCard) : '') };
            }
            setTimeout(function () {
              markCardAsWatching(pCard, pTor || null);
            }, 0);
            if (timelineCheckTimer) clearInterval(timelineCheckTimer);
            var periodMs = isLiteMode() ? 120000 : 60000;
            timelineCheckTimer = setInterval(function () {
              if (typeof syncTimelineIfChanged === 'function') syncTimelineIfChanged('player_progress');
            }, periodMs);
          } catch (err) {
            logWarn('playerStart', err);
          }
        });
        var lastPauseSyncAt = 0;
        Lampa.Player.listener.follow('pause', function () {
          try {
            var nowP = Date.now();
            if (nowP - lastPauseSyncAt < 10000) return;
            lastPauseSyncAt = nowP;
            if (typeof invalidateFileViewCache === 'function') invalidateFileViewCache();
            if (typeof syncTimelineIfChanged === 'function') syncTimelineIfChanged('player_pause', true);
          } catch (eP) {}
        });
        var lastFilesModalRecoveryAt = 0;
        Lampa.Player.listener.follow('destroy', function () {
          try {
            if (timelineCheckTimer) {
              clearInterval(timelineCheckTimer);
              timelineCheckTimer = null;
            }
            timelineDataRev += 1;
            if (typeof invalidateFileViewCache === 'function') invalidateFileViewCache();
            scheduleUiTask('player_destroy_sync', function () {
              if (typeof invalidateFileViewCache === 'function') invalidateFileViewCache();
              if (typeof recordCardProgressBridge === 'function') {
                try {
                  var pCard = activeTorrentSessionCard || lastOpenedCard;
                  if (pCard && window.Lampa && Lampa.Storage) {
                    var fvNow = Lampa.Storage.get('file_view', {}) || {};
                    var effT = (typeof getEffectiveTorrentForCard === 'function') ? getEffectiveTorrentForCard(pCard) : pCard._ru_torrent;
                    var tTitle = (effT && effT.Title) || pCard.title || pCard.name || '';
                    var hKey = (Lampa.Utils && typeof Lampa.Utils.hash === 'function' && tTitle) ? Lampa.Utils.hash(tTitle) : '';
                    if (hKey && fvNow[hKey] && Number(fvNow[hKey].time || 0) > 5) {
                      recordCardProgressBridge(pCard, fvNow[hKey].time, fvNow[hKey].duration, 0, 0);
                    }
                  }
                } catch (eBridge) {}
              }
              if (typeof syncTimelineIfChanged === 'function') syncTimelineIfChanged('player_stop', true);
            }, 300);
            var recoveredThisDestroy = false;
            function recoverTimedOutFilesModalIfNeeded() {
              try {
                if (recoveredThisDestroy) return false;
                if (Date.now() - lastFilesModalRecoveryAt < 2500) return false;
                if (typeof window.$ !== 'function') return false;
                if (window.Lampa && Lampa.Player && typeof Lampa.Player.opened === 'function' && Lampa.Player.opened()) return false;
                var $modal = $('.modal:not(.hide)').last();
                if (!$modal.length) return false;
                var titleText = String($modal.find('.modal__title').text() || '').trim().toLowerCase();
                var filesTitleLang = (window.Lampa && Lampa.Lang && typeof Lampa.Lang.translate === 'function')
                  ? String(Lampa.Lang.translate('torrent_files') || '').trim().toLowerCase()
                  : '';
                var isFilesModal = !titleText ||
                  titleText.indexOf('файл') !== -1 ||
                  titleText.indexOf('file') !== -1 ||
                  (filesTitleLang && titleText.indexOf(filesTitleLang) !== -1);
                if (!isFilesModal) return false;
                var mText = String($modal.text() || '').toLowerCase();
                var hasTimeoutErr =
                  mText.indexOf('время ожидания истекло') !== -1 ||
                  mText.indexOf('timeout') !== -1 ||
                  ($modal.find('.empty').length > 0 && $modal.find('.torrent-file, .torrent-serial').length === 0);
                if (hasTimeoutErr && activeTorrentSessionCard && activeTorrentSessionCard._ru_torrent) {
                  recoveredThisDestroy = true;
                  lastFilesModalRecoveryAt = Date.now();
                  var recCard = activeTorrentSessionCard;
                  try { if (window.Lampa && Lampa.Modal && typeof Lampa.Modal.close === 'function') Lampa.Modal.close(); } catch (eMc) {}
                  setTimeout(function () {
                    openSavedTorrent(recCard._ru_torrent, recCard, { autoPlayEpisode: false });
                  }, 140);
                  return true;
                }
              } catch (eRec) {
                logWarn('recoverTimedOutFilesModalIfNeeded', eRec);
              }
              return false;
            }
            isUserTouching = false;
            lastScrollAt = 0;
            scheduleUiTask('player_destroy_850', function () {
              if (typeof invalidateFileViewCache === 'function') invalidateFileViewCache();
              if (typeof syncTimelineIfChanged === 'function') syncTimelineIfChanged('player_stop', true);
              if (recoverTimedOutFilesModalIfNeeded()) return;
              isUserTouching = false;
              var act = getActiveAct();
              if ((!act || act.component === 'main') && !isBlockingOverlayActive()) {
                activeTorrentSessionCard = null;
                if (settingsDirty || startModeDirty || watchingRowDirty) {
                  applyDirtySettings(true);
                } else if (typeof patchVisibleTimelineBadges === 'function') {
                  patchVisibleTimelineBadges();
                }
              } else if (typeof patchVisibleTimelineBadges === 'function') {
                patchVisibleTimelineBadges();
              } else if (typeof scheduleCardBadges === 'function') {
                scheduleCardBadges(false);
              }
            }, 850);
            scheduleUiTask('player_destroy_900', function () {
              if (!recoveredThisDestroy) recoverTimedOutFilesModalIfNeeded();
            }, 900);
          } catch (err) {
            logWarn('playerDestroy', err);
          }
        });
      }
      if (window.Lampa && Lampa.Favorite && Lampa.Favorite.listener) {
        Lampa.Favorite.listener.follow('add', function (e) {
          // Не воскрешаем в «Смотрю сейчас» фильмы, уже отмеченные как «Просмотрено»
          if (e && e.where === 'history' && e.card && !isCardWatched(e.card)) {
            markCardAsWatching(e.card, null);
          }
        });
      }

      patchTorrentDownloadHooks();
      hookParserResultsCache();
      patchActivityPushForWatching();
      hookCardTouchTracking();
      patchSelectForGridContextMenu();
      try {
        if (typeof window.$ === 'function' && !document._ruTorItemTrackBound) {
          document._ruTorItemTrackBound = true;
          $(document).on('mousedown hover:focus', '.torrent-item', function () {
            lastFocusedTorrentEl = this;
          });
        }
      } catch (eTr) {}
    } catch (e) {
      logWarn('hookPlaybackAndCardEvents', e);
    }
  }

  function hookAppEvents() {
    try {
      document.addEventListener('pause', function () {
        lastHiddenAt = Date.now();
        if (typeof flushDirtyAccountsKeepalive === 'function') flushDirtyAccountsKeepalive();
      }, false);
      document.addEventListener('resume', handleAppResume, false);
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
          lastHiddenAt = Date.now();
          if (typeof flushDirtyAccountsKeepalive === 'function') flushDirtyAccountsKeepalive();
        } else {
          handleAppResume();
        }
      });
      window.addEventListener('pagehide', function () {
        lastHiddenAt = Date.now();
        if (typeof flushDirtyAccountsKeepalive === 'function') flushDirtyAccountsKeepalive();
      });
      window.addEventListener('pageshow', function (e) {
        if (e && e.persisted) handleAppResume();
      });

      function reorderLampaSettingsMenu() {
        try {
          if (typeof applyRightSettingsMenuSimplifier === 'function') {
            applyRightSettingsMenuSimplifier();
          }
        } catch (e) {}
      }

      function patchActivityBackGuard() {
        try {
          if (!window.Lampa || !Lampa.Activity) return;
          function wrapNavBack(methodName) {
            if (typeof Lampa.Activity[methodName] !== 'function' || Lampa.Activity[methodName]._ruBackGuarded) return;
            var origFn = Lampa.Activity[methodName];
            var guardedFn = function () {
              try {
                var active = typeof Lampa.Activity.active === 'function' ? Lampa.Activity.active() : null;
                var all = typeof Lampa.Activity.all === 'function' ? Lampa.Activity.all() : null;
                if (active && active.component && active.component !== 'main' && Array.isArray(all) && all.length <= 1) {
                  reloadMain(currentMode || getTargetStartMode(), false);
                  return;
                }
              } catch (e) {}
              var res = origFn.apply(this, arguments);
              try {
                if (settingsDirty || startModeDirty || watchingRowDirty) {
                  if (typeof ensureDirtyHomeWatcher === 'function') ensureDirtyHomeWatcher();
                }
                setTimeout(function () {
                  if (typeof syncActiveScreenRevision === 'function') syncActiveScreenRevision();
                  else applyDirtySettings(true);
                }, 140);
                setTimeout(function () {
                  if (typeof syncActiveScreenRevision === 'function') syncActiveScreenRevision();
                  else applyDirtySettings(true);
                }, 420);
              } catch (eAfter) {}
              return res;
            };
            guardedFn._ruBackGuarded = true;
            Lampa.Activity[methodName] = guardedFn;
          }
          wrapNavBack('back');
          wrapNavBack('backward');
        } catch (e) {
          logWarn('patchActivityBackGuard', e);
        }
      }
      patchActivityBackGuard();

      function patchControllerToggleHook() {
        try {
          if (!window.Lampa || !Lampa.Controller || typeof Lampa.Controller.toggle !== 'function' || Lampa.Controller.toggle._ruToggleWrapped) return;
          var origToggle = Lampa.Controller.toggle;
          var prevCtrlName = '';
          var wrappedToggle = function (name) {
            var prev = prevCtrlName;
            var cn = String(name || '').toLowerCase();
            prevCtrlName = cn;
            var res = origToggle.apply(this, arguments);
            try {
              if (cn && cn !== 'input' && typeof setKeyboardOpenBodyGuard === 'function') {
                setKeyboardOpenBodyGuard(false);
              }
              // Защита фокуса стартового Lampa.Select от увода фоновой загрузкой главной
              if (isModalOpen && cn && cn !== 'select' && modalFocusRestores < 12) {
                var hasSelectDom = typeof window.$ === 'function' ? $('.selectbox').length > 0 : false;
                if (hasSelectDom) {
                  modalFocusRestores += 1;
                  setTimeout(function () {
                    if (isModalOpen && typeof window.$ === 'function' && $('.selectbox').length > 0) {
                      backToController('select');
                    }
                  }, 40);
                  return res;
                } else if (Date.now() - lastModalAt > 700) {
                  isModalOpen = false;
                }
              }
              if (cn.indexOf('search') !== -1 && typeof hideAiSearchTabInDom === 'function') {
                scheduleUiTask('hide_ai_ctrl_1', hideAiSearchTabInDom, 80);
                scheduleUiTask('hide_ai_ctrl_2', hideAiSearchTabInDom, 350);
              }
              if ((cn === 'content' || cn === 'torrents') && typeof injectParserPickerButtonIntoTorrentsBar === 'function') {
                scheduleUiTask('inject_tor_parser_btn_1', injectParserPickerButtonIntoTorrentsBar, 120);
                scheduleUiTask('inject_tor_parser_btn_2', injectParserPickerButtonIntoTorrentsBar, 500);
              }
              if (cn === 'menu' && !isModalOpen) {
                scheduleMenuCheck();
              } else if (cn === 'content') {
                var fromModal = prev === 'modal' || prev === 'player' || prev.indexOf('player') === 0;
                var fromSelect = prev === 'select';
                if (settingsDirty || startModeDirty || (!fromSelect && watchingRowDirty)) {
                  if (typeof ensureDirtyHomeWatcher === 'function') ensureDirtyHomeWatcher();
                  setTimeout(function () { applyDirtySettings(true); }, fromModal ? 600 : 200);
                  setTimeout(function () { applyDirtySettings(true); }, fromModal ? 1100 : 540);
                } else if (!fromSelect) {
                  setTimeout(function () {
                    if (typeof syncActiveScreenRevision === 'function') syncActiveScreenRevision();
                  }, fromModal ? 600 : 180);
                }
              }
            } catch (eTog) {}
            return res;
          };
          wrappedToggle._ruToggleWrapped = true;
          Lampa.Controller.toggle = wrappedToggle;
        } catch (e) {
          logWarn('patchControllerToggleHook', e);
        }
      }
      patchControllerToggleHook();

      if (window.Lampa && Lampa.Listener) {
        Lampa.Listener.follow('activity', function (e) {
          try {
            var comp = (e && e.component) || (e && e.object && e.object.component) || '';
            var evType = e && e.type ? String(e.type) : '';
            if (comp === 'torrents' && (evType === 'start' || evType === 'ready' || evType === 'build') && typeof injectParserPickerButtonIntoTorrentsBar === 'function') {
              scheduleUiTask('inject_tor_parser_act_1', injectParserPickerButtonIntoTorrentsBar, 100);
              scheduleUiTask('inject_tor_parser_act_2', injectParserPickerButtonIntoTorrentsBar, 450);
            }
            var isReturnEv = evType === 'back' || evType === 'backward' || evType === 'active' || evType === 'resume' || evType === 'destroy';
            if (e && (evType === 'start' || evType === 'complite' || isReturnEv)) {
              var checkMainReturn = function () {
                try {
                  var act = getActiveAct();
                  var isMainNow = (act && act.component === 'main') || (!act && comp === 'main');
                  if (!isMainNow) return;
                  setTimeout(syncMainHeaderTitle, 60);
                  setTimeout(syncMainHeaderTitle, 320);
                  var sm = getStartMode();
                  if (settingsDirty || startModeDirty || watchingRowDirty) {
                    applyDirtySettings(true);
                  } else {
                    if (typeof syncActiveScreenRevision === 'function') syncActiveScreenRevision();
                    if (evType !== 'complite' && sm !== 'ask' && sm !== 'standard') {
                      setTimeout(ensureCustomMainIfNeeded, 200);
                    }
                  }
                } catch (eChk) {}
              };
              if (comp === 'main' && (evType === 'start' || evType === 'complite')) {
                checkMainReturn();
              } else {
                // При возврате (back/backward/destroy) Lampa обновляет Activity.active() чуть позже события
                setTimeout(checkMainReturn, 80);
                setTimeout(checkMainReturn, 300);
              }
            }
          } catch (err) {
            logWarn('activityListener', err);
          }
        });
        // Обработчик выхода из плеера объединён в hookPlaybackAndCardEvents (единое чистое обновление через 850 мс).
        Lampa.Listener.follow('settings', function (e) {
          if (e && e.type === 'open') {
            setTimeout(reorderLampaSettingsMenu, 40);
            setTimeout(reorderLampaSettingsMenu, 180);
          }
          if (e && e.type === 'close') applyDirtySettings();
        });
      }

      if (window.Lampa && Lampa.Settings && Lampa.Settings.listener) {
        Lampa.Settings.listener.follow('open', function (e) {
          var openedName = e && e.name ? String(e.name) : '';
          if (openedName === PLUGIN_ID || openedName.indexOf(PLUGIN_ID + '_') === 0) {
            torsherSettingsVisited = true;
          }
          setTimeout(reorderLampaSettingsMenu, 40);
          setTimeout(reorderLampaSettingsMenu, 180);
        });
        Lampa.Settings.listener.follow('close', function () {
          activeTorsherSettingsSub = '';
          if (typeof setKeyboardOpenBodyGuard === 'function') setKeyboardOpenBodyGuard(false);
          var wasTorsher = torsherSettingsVisited;
          torsherSettingsVisited = false;
          if (wasTorsher) {
            settingsDirty = true;
          }
          if (settingsDirty || startModeDirty || watchingRowDirty) {
            if (typeof ensureDirtyHomeWatcher === 'function') ensureDirtyHomeWatcher();
          }
          // Lampa переключает контроллер с 'settings' на 'content' ПОСЛЕ события close — ждём 220мс (и контрольный повтор через 650мс)
          setTimeout(function () { applyDirtySettings(true); }, 220);
          setTimeout(function () { applyDirtySettings(true); }, 650);
        });
      }

    } catch (e) {
      logWarn('hookAppEvents', e);
    }
  }

  // --- Боковое меню «Торшер» (сразу под «Главной» в фиксированном порядке) ---

  function backToController(controllerName) {
    try {
      var target = controllerName || 'settings_component';
      // В Lampa контроллер карточки фильма называется 'content' (с обработчиком back -> Activity.backward),
      // а вызов toggle('full_start') переводит на несуществующий контроллер и ломает кнопку/жест «Назад».
      if (target === 'full_start') target = 'content';
      if (Lampa.Controller && typeof Lampa.Controller.toggle === 'function') {
        Lampa.Controller.toggle(target);
      }
    } catch (e) {
      logWarn('backToController', e);
    }
  }

  function backToSettings() {
    backToController('settings_component');
  }

  function openComboMenuSelect() {
    try {
      if (!window.Lampa || !Lampa.Select) {
        reloadMain('combo', true);
        return;
      }

      var customCount = getCustomComboRowIds().length;
      var items = [
        {
          title: 'Моя комбинация',
          subtitle: 'Настраиваемая витрина (' + formatRowsCount(customCount) + ')',
          mode: 'combo',
          selected: true
        },
        {
          title: '⚙ Настроить ряды текущей страницы',
          subtitle: 'Добавить, убрать или переставить отдельные ряды из любого раздела',
          action: 'edit_current_rows'
        },
        {
          title: '🎲 Что посмотреть на вечер?',
          subtitle: 'Быстрый подборщик по типу и настроению (рейтинг 7+)',
          action: 'evening_picker'
        }
      ];

      for (var i = 0; i < COMBO_PRESETS.length; i++) {
        items.push({
          title: COMBO_PRESETS[i].title,
          subtitle: getPresetSubtitle(COMBO_PRESETS[i]),
          mode: COMBO_PRESETS[i].mode
        });
      }

      Lampa.Select.show({
        title: 'Комбинация — выберите вариант',
        _ru_custom_select: true,
        items: items,
        onSelect: function (item) {
          if (item && item.action === 'edit_current_rows') {
            var editMode = (currentMode && currentMode !== 'standard') ? currentMode : 'combo';
            if (typeof openUniversalRowEditor === 'function') {
              openUniversalRowEditor(editMode, function () { openComboMenuSelect(); });
            }
            return;
          }
          if (item && item.action === 'evening_picker') { openEveningPickerSelect(); return; }
          if (item && item.mode) reloadMain(item.mode, true);
        },
        onBack: function () { backToController('menu'); }
      });
    } catch (e) {
      logWarn('openComboMenuSelect', e);
      reloadMain('combo', true);
    }
  }

  function openSectionMenu(title, items, fallbackMode) {
    try {
      if (!window.Lampa || !Lampa.Select) {
        reloadMain(fallbackMode, true);
        return;
      }
      Lampa.Select.show({
        title: title,
        _ru_custom_select: true,
        items: items,
        onSelect: function (item) {
          if (item && item.mode) reloadMain(item.mode, true);
        },
        onBack: function () { backToController('menu'); }
      });
    } catch (e) {
      logWarn('openSectionMenu:' + fallbackMode, e);
      reloadMain(fallbackMode, true);
    }
  }

  function openAllMoviesMenuSelect() {
    var orderLabel = getBool('world_first', false) ? 'Мир → Наше' : 'Наше → Мир';
    openSectionMenu('Все фильмы (Наше + Мир)', [
      { title: 'Фильмы: Новые, лучшие и классика', subtitle: orderLabel + ' (7 рядов)', mode: 'all_movies', selected: true },
      { title: 'Фильмы по жанрам', subtitle: '12 жанров — ' + orderLabel + ' (48 рядов)', mode: 'all_movies_genres' }
    ], 'all_movies');
  }

  function openAllCartoonsMenuSelect() {
    var orderLabel = getBool('world_first', false) ? 'Мир → Наше → СССР' : 'Наше → СССР → Мир';
    openSectionMenu('Мультфильмы и детское', [
      { title: 'Все мультфильмы (Наше + СССР + Мир)', subtitle: orderLabel + ' (13 рядов)', mode: 'all_cartoons', selected: true },
      { title: 'Полнометражные мультфильмы', subtitle: 'Новые, лучшие и советские', mode: 'all_cartoons_movie' },
      { title: 'Мультсериалы', subtitle: 'Новые, лучшие и классика', mode: 'all_cartoons_tv' },
      { title: 'Советские мультфильмы и детское (СССР)', subtitle: 'Мультфильмы, мультсериалы и детские фильмы', mode: 'ru_soviet_kids' },
      { title: 'Аниме-сказки и фильмы', subtitle: 'Полнометражное японское аниме', mode: 'anime_movies' }
    ], 'all_cartoons');
  }

  function openEveningPickerSelect(stepMedia, stepMood) {
    try {
      if (!stepMedia) {
        Lampa.Select.show({
          title: '🎲 Что посмотреть на вечер? — Шаг 1/2',
          _ru_custom_select: true,
          items: [
            { title: 'Фильм', subtitle: 'Полнометражное кино (рейтинг 7+)', media: 'movie', selected: true },
            { title: 'Сериал', subtitle: 'Увлекательные сериалы (рейтинг 7+)', media: 'tv' },
            { title: 'Мультфильм', subtitle: 'Для всей семьи (рейтинг 7+)', media: 'cartoon' }
          ],
          onSelect: function (it) { if (it && it.media) openEveningPickerSelect(it.media, null); },
          onBack: function () { backToController('menu'); }
        });
        return;
      }
      if (!stepMood) {
        var moods = [
          { title: 'Любое (Топ 7+)', subtitle: 'Лучшее из непросмотренного', mood: 'any', selected: true },
          { title: 'Лёгкое и смешное', subtitle: 'Комедии', mood: 'comedy' },
          { title: 'Держит в напряжении', subtitle: 'Триллеры и детективы', mood: 'thriller' },
          { title: 'Фантастика и фэнтези', subtitle: 'Другие миры и приключения', mood: 'scifi' },
          { title: 'Драма и мелодрама', subtitle: 'Сильные истории', mood: 'drama' },
          { title: 'Семейное и доброе', subtitle: 'Для уютного просмотра', mood: 'family' }
        ];
        Lampa.Select.show({
          title: '🎲 Настроение — Шаг 2/2',
          _ru_custom_select: true,
          items: moods,
          onSelect: function (it) { if (it && it.mood) openEveningPickerSelect(stepMedia, it.mood); },
          onBack: function () { openEveningPickerSelect(null, null); }
        });
        return;
      }
      var isTv = stepMedia === 'tv';
      var isCart = stepMedia === 'cartoon';
      var genreMapMovie = { comedy: '35', thriller: '53%7C9648', scifi: '878%7C14', drama: '18%7C10749', family: '10751' };
      var genreMapTv = { comedy: '35', thriller: '9648%7C80', scifi: '10765', drama: '18', family: '10751' };
      var g = isCart ? '16' : (isTv ? (genreMapTv[stepMood] || '') : (genreMapMovie[stepMood] || ''));
      var ep = 'discover/' + (isTv ? 'tv' : 'movie') + '?sort_by=vote_average.desc&vote_average.gte=7.0&vote_count.gte=' + (isTv ? 60 : 150) + (g ? '&with_genres=' + g : '');
      var rndPage = Math.floor(Math.random() * 4) + 1;
      noty('Подбираю варианты на вечер...');
      fetchTmdbEndpoint(ep, { page: rndPage }, function (json) {
        var raw = (json && Array.isArray(json.results)) ? json.results : [];
        var watchedMap = getWatchedMap();
        var hiddenMap = getHiddenMap();
        var filtered = filterCards(raw, false, false, false, '').filter(function (c) {
          var k = getCardKey(c);
          return k && !watchedMap[k] && !hiddenMap[k];
        });
        for (var i = filtered.length - 1; i > 0; i--) {
          var j = Math.floor(Math.random() * (i + 1));
          var tmp = filtered[i]; filtered[i] = filtered[j]; filtered[j] = tmp;
        }
        var picks = filtered.slice(0, 8);
        if (!picks.length) {
          noty('Не нашлось новых вариантов — попробуйте другое настроение');
          return;
        }
        var items = picks.map(function (c, idx) {
          var yr = String(c.release_date || c.first_air_date || '').slice(0, 4);
          var rt = c.vote_average ? Number(c.vote_average).toFixed(1) : '';
          return {
            title: getCardTitle(c) + (yr ? ' (' + yr + ')' : ''),
            subtitle: (rt ? '★ ' + rt + ' · ' : '') + (c.overview ? String(c.overview).slice(0, 85) + '…' : 'Открыть карточку'),
            card: c,
            selected: idx === 0
          };
        });
        items.push({ title: '🔄 Другие варианты', subtitle: 'Подобрать ещё 8 вариантов', action: 'reroll' });
        Lampa.Select.show({
          title: '🎲 Подборка на вечер',
          _ru_custom_select: true,
          items: items,
          onSelect: function (it) {
            if (!it) return;
            if (it.action === 'reroll') { openEveningPickerSelect(stepMedia, stepMood); return; }
            if (it.card) openCardFullForced(it.card);
          },
          onBack: function () { openEveningPickerSelect(stepMedia, null); }
        });
      }, function () {
        noty('Не удалось загрузить подборку TMDB');
      });
    } catch (e) {
      logWarn('openEveningPickerSelect', e);
    }
  }

  function openAllTvMenuSelect() {
    var orderLabel = getBool('world_first', false) ? 'Мир → Наше' : 'Наше → Мир';
    openSectionMenu('Все сериалы (Наше + Мир)', [
      { title: 'Сериалы: Новые, лучшие и классика', subtitle: orderLabel + ' (6 рядов)', mode: 'all_tv', selected: true },
      { title: 'Сериалы по жанрам', subtitle: '9 жанров — ' + orderLabel + ' (36 рядов)', mode: 'all_tv_genres' }
    ], 'all_tv');
  }

  function openRuMenuSelect() {
    openSectionMenu('Наше кино — выберите раздел', [
      { title: 'Наше кино (главная)', subtitle: 'Новые и лучшие с 1992 г., советское (13 рядов)', mode: 'ru', selected: true },
      { title: 'Наше кино: Фильмы (жанры)', subtitle: '12 жанров — новые и лучшие с 1992 г.', mode: 'ru_movies' },
      { title: 'Наше кино: Сериалы (жанры)', subtitle: '9 жанров — новые и лучшие с 1992 г.', mode: 'ru_tv' },
      { title: 'Наше кино: Мультфильмы', subtitle: 'Новые, лучшие и советские (6 рядов)', mode: 'ru_cartoons' },
      { title: 'Советское кино (до 1991)', subtitle: 'Фильмы, сериалы, мультфильмы и детское (5 рядов)', mode: 'ru_soviet' }
    ], 'ru');
  }

  function openWorldMenuSelect() {
    openSectionMenu('Мир — выберите раздел', [
      { title: 'Мир (главная)', subtitle: 'Новые и лучшие с 2000 г., классика (12 рядов)', mode: 'world', selected: true },
      { title: 'Мир: Фильмы (жанры)', subtitle: '12 жанров — новые и лучшие с 2000 г.', mode: 'world_movies' },
      { title: 'Мир: Сериалы (жанры)', subtitle: '9 жанров — новые и лучшие с 2000 г.', mode: 'world_tv' },
      { title: 'Мир: Мультфильмы', subtitle: 'Новые, лучшие и классика 1960–1999 (6 рядов)', mode: 'world_cartoons' },
      { title: 'Мировая классика (1960–1999)', subtitle: 'Фильмы, сериалы, мультфильмы и мультсериалы (4 ряда)', mode: 'world_classic' },
      { title: 'Стандартная главная Lampa', subtitle: 'Оригинальная витрина Lampa без фильтров', mode: 'standard' }
    ], 'world');
  }

  function openTrMenuSelect() {
    openSectionMenu('Турецкое — выберите раздел', [
      { title: 'Турецкое (главная)', subtitle: 'Новые и лучшие сериалы и фильмы (4 ряда)', mode: 'tr', selected: true },
      { title: 'Турецкие сериалы (жанры)', subtitle: '5 жанров — новые и лучшие с 2005 г.', mode: 'tr_tv' },
      { title: 'Турецкие фильмы (жанры)', subtitle: '5 жанров — новые и лучшие с 2005 г.', mode: 'tr_movies' }
    ], 'tr');
  }

  function openKrMenuSelect() {
    openSectionMenu('Корейское — выберите раздел', [
      { title: 'Корейское (главная)', subtitle: 'Новые и лучшие сериалы и фильмы (4 ряда)', mode: 'kr', selected: true },
      { title: 'Корейские фильмы (жанры)', subtitle: '12 жанров — новые и лучшие с 2000 г.', mode: 'kr_movies' },
      { title: 'Корейские сериалы (жанры)', subtitle: '9 жанров — новые и лучшие с 2000 г.', mode: 'kr_tv' }
    ], 'kr');
  }

  function openInMenuSelect() {
    openSectionMenu('Индийское — выберите раздел', [
      { title: 'Индийское (главная)', subtitle: 'Новинки, лучшее, Южная Индия, триллеры, классика и сериалы (6 рядов)', mode: 'in', selected: true },
      { title: 'Индийские фильмы по жанрам', subtitle: '8 жанров: масала-экшен, мелодрамы, триллеры, эпосы, музыкальные', mode: 'in_movies' },
      { title: 'Болливуд и Южная Индия', subtitle: 'Отдельно хинди (Болливуд) и телугу/тамильский/малаялам/каннада', mode: 'in_regions' },
      { title: 'Индийские сериалы', subtitle: 'Новинки, лучшие и жанры веб-сериалов (5 рядов)', mode: 'in_tv' }
    ], 'in');
  }

  function openAnimeMenuSelect() {
    openSectionMenu('Японское аниме — выберите раздел', [
      { title: 'Японское аниме (главная)', subtitle: 'Романтика, добрые сериалы и фильмы без 18+ (6 рядов)', mode: 'anime', selected: true },
      { title: 'Японское аниме: Сериалы (жанры)', subtitle: '5 жанров — романтика, фэнтези, повседневность (10 рядов)', mode: 'anime_tv' },
      { title: 'Японское аниме: Фильмы (жанры)', subtitle: '5 жанров — мелодрамы, сказки, драмы (10 рядов)', mode: 'anime_movies' },
      { title: 'Японское аниме: Экшен, фантастика и триллеры', subtitle: 'Сёнэн, киберпанк, детективы и фильмы (5 рядов)', mode: 'anime_action' }
    ], 'anime');
  }

  function openShowsMenuSelect() {
    openSectionMenu('ТВ-шоу (РФ) — выберите раздел', [
      { title: 'ТВ-шоу (РФ) — главная', subtitle: 'Новинки, юмор, танцы/музыка, телеигры, реалити (10 рядов)', mode: 'shows', selected: true },
      { title: 'ТВ-шоу (РФ) по направлениям', subtitle: 'Юмор, музыка, викторины, реалити, ток-шоу, док и классика (13 рядов)', mode: 'shows_genres' }
    ], 'shows');
  }

  function findMainMenuAnchor($menuList) {
    var $byAction = $menuList.children('.menu__item[data-action="main"]').first();
    if ($byAction.length) return $byAction;

    var $matched = null;
    $menuList.children('.menu__item').each(function () {
      if ($matched) return;
      var txt = ($(this).find('.menu__text').text() || '').trim().toLowerCase();
      if (txt === 'главная' || txt === 'home' || txt === 'main') {
        $matched = $(this);
      }
    });
    return $matched;
  }

  function openFavoritesMenuSelect() {
    try {
      repairStoredCardLists();
      var all = getFavoritesList();
      if (!all.length) {
        openFullScreenList('favorites', 'Избранное');
        return;
      }
      if (!window.Lampa || !Lampa.Select) {
        openFullScreenList('favorites', 'Избранное');
        return;
      }

      var moviesCount = 0;
      var tvCount = 0;
      for (var i = 0; i < all.length; i++) {
        if (isCardTv(all[i])) tvCount += 1;
        else moviesCount += 1;
      }
      var curSort = getFavoritesSort();
      var sortLabel = getFavoritesSortLabel(curSort);

      var items = [
        {
          title: 'Всё избранное (' + all.length + ')',
          subtitle: 'Сортировка: ' + sortLabel,
          action: 'all',
          selected: true
        }
      ];
      if (moviesCount > 0) {
        items.push({
          title: 'Только фильмы (' + moviesCount + ')',
          subtitle: 'Отфильтровать избранные фильмы',
          action: 'movie'
        });
      }
      if (tvCount > 0) {
        items.push({
          title: 'Только сериалы (' + tvCount + ')',
          subtitle: 'Отфильтровать избранные сериалы',
          action: 'tv'
        });
      }
      items.push({
        title: 'Случайный выбор («Что посмотреть?»)',
        subtitle: 'Случайный фильм или сериал из вашего избранного',
        action: 'random'
      });
      items.push({
        title: 'Сортировка: ' + sortLabel,
        subtitle: 'Переключить: По добавлению → По рейтингу → По году',
        action: 'cycle_sort'
      });

      Lampa.Select.show({
        title: 'Избранное Торшера',
        _ru_custom_select: true,
        items: items,
        onSelect: function (item) {
          if (!item) return;
          if (item.action === 'all') {
            openFullScreenList('favorites', 'Избранное');
          } else if (item.action === 'movie') {
            openFullScreenList('favorites_movie', 'Избранное: Фильмы');
          } else if (item.action === 'tv') {
            openFullScreenList('favorites_tv', 'Избранное: Сериалы');
          } else if (item.action === 'random') {
            var pool = getFavoritesList();
            if (pool.length) {
              var picked = compactCard(pool[Math.floor(Math.random() * pool.length)], null, false);
              if (picked) {
                picked._ru_favorite_row = true;
                openWatchingCardMenu(picked, 'favorites');
              }
            }
          } else if (item.action === 'cycle_sort') {
            var next = curSort === 'added' ? 'rating' : (curSort === 'rating' ? 'year' : 'added');
            setFavoritesSort(next);
            settingsDirty = true;
            noty('Сортировка избранного: ' + getFavoritesSortLabel(next));
            setTimeout(openFavoritesMenuSelect, 40);
          }
        },
        onBack: function () { backToController('menu'); }
      });
    } catch (e) {
      logWarn('openFavoritesMenuSelect', e);
      openFullScreenList('favorites', 'Избранное');
    }
  }

  function openWatchedMenuSelect() {
    try {
      var all = getWatchedList();
      if (!all.length) {
        openFullScreenList('watched', 'Просмотрено');
        return;
      }
      var movieCount = all.filter(function (it) { return it && !isCardTv(it); }).length;
      var tvCount = all.filter(function (it) { return it && isCardTv(it); }).length;
      var curSort = getListSort('watched');
      var sortLabel = getFavoritesSortLabel(curSort);
      var items = [
        { title: 'Все просмотренные (' + all.length + ')', subtitle: 'Фильмы и сериалы', action: 'all', selected: true }
      ];
      if (movieCount > 0) items.push({ title: 'Только фильмы (' + movieCount + ')', subtitle: 'Фильтр по фильмам', action: 'movie' });
      if (tvCount > 0) items.push({ title: 'Только сериалы (' + tvCount + ')', subtitle: 'Фильтр по сериалам', action: 'tv' });
      items.push({ title: 'Сортировка: ' + sortLabel, subtitle: 'По добавлению → По рейтингу → По году', action: 'cycle_sort' });
      Lampa.Select.show({
        title: 'Просмотрено',
        _ru_custom_select: true,
        items: items,
        onSelect: function (item) {
          if (!item) return;
          if (item.action === 'all') openFullScreenList('watched', 'Просмотрено');
          else if (item.action === 'movie') openFullScreenList('watched_movie', 'Просмотрено: Фильмы');
          else if (item.action === 'tv') openFullScreenList('watched_tv', 'Просмотрено: Сериалы');
          else if (item.action === 'cycle_sort') {
            var next = curSort === 'added' ? 'rating' : (curSort === 'rating' ? 'year' : 'added');
            setListSort('watched', next);
            noty('Сортировка просмотренного: ' + getFavoritesSortLabel(next));
            setTimeout(openWatchedMenuSelect, 40);
          }
        },
        onBack: function () { backToController('menu'); }
      });
    } catch (e) {
      openFullScreenList('watched', 'Просмотрено');
    }
  }

  function openHiddenMenuSelect() {
    try {
      var all = getHiddenList();
      if (!all.length) {
        openFullScreenList('hidden', 'Скрытые');
        return;
      }
      var movieCount = all.filter(function (it) { return it && !isCardTv(it); }).length;
      var tvCount = all.filter(function (it) { return it && isCardTv(it); }).length;
      var curSort = getListSort('hidden');
      var sortLabel = getFavoritesSortLabel(curSort);
      var items = [];
      if (lastHiddenCard && isCardHidden(lastHiddenCard)) {
        items.push({
          title: '↩ Вернуть последнее скрытое: ' + getCardTitle(lastHiddenCard),
          subtitle: 'Быстрый откат последнего скрытия',
          action: 'undo_last'
        });
      }
      items.push({ title: 'Все скрытые (' + all.length + ')', subtitle: 'Фильмы и сериалы', action: 'all', selected: true });
      if (movieCount > 0) items.push({ title: 'Только фильмы (' + movieCount + ')', subtitle: 'Фильтр по фильмам', action: 'movie' });
      if (tvCount > 0) items.push({ title: 'Только сериалы (' + tvCount + ')', subtitle: 'Фильтр по сериалам', action: 'tv' });
      items.push({ title: 'Сортировка: ' + sortLabel, subtitle: 'По добавлению → По рейтингу → По году', action: 'cycle_sort' });
      Lampa.Select.show({
        title: 'Скрытые',
        _ru_custom_select: true,
        items: items,
        onSelect: function (item) {
          if (!item) return;
          if (item.action === 'undo_last' && lastHiddenCard) {
            toggleHidden(lastHiddenCard);
            settingsDirty = true;
            setTimeout(openHiddenMenuSelect, 60);
          } else if (item.action === 'all') openFullScreenList('hidden', 'Скрытые');
          else if (item.action === 'movie') openFullScreenList('hidden_movie', 'Скрытые: Фильмы');
          else if (item.action === 'tv') openFullScreenList('hidden_tv', 'Скрытые: Сериалы');
          else if (item.action === 'cycle_sort') {
            var next = curSort === 'added' ? 'rating' : (curSort === 'rating' ? 'year' : 'added');
            setListSort('hidden', next);
            noty('Сортировка скрытых: ' + getFavoritesSortLabel(next));
            setTimeout(openHiddenMenuSelect, 40);
          }
        },
        onBack: function () { backToController('menu'); }
      });
    } catch (e) {
      openFullScreenList('hidden', 'Скрытые');
    }
  }


  function openEastAsiaMenuSelect() {
    if (!window.Lampa || !Lampa.Select) {
      reloadMain('east_asia', true);
      return;
    }
    Lampa.Select.show({
      title: 'Восток и Азия',
      _ru_custom_select: true,
      items: [
        { title: '✨ Всё вместе (Восток и Азия)', subtitle: 'Лучшее из Турции, Кореи, Индии и Японского аниме на одном экране', act: 'all' },
        { title: '🇹🇷 Турецкое', subtitle: 'Сериалы и фильмы Турции', act: 'tr' },
        { title: '🇰🇷 Корейское', subtitle: 'Дорамы и корейское кино', act: 'kr' },
        { title: '🇮🇳 Индийское', subtitle: 'Болливуд, Южная Индия, классика и сериалы', act: 'in' },
        { title: '🇯🇵 Японское аниме', subtitle: 'Аниме-сериалы, фильмы и экшен', act: 'anime' }
      ],
      onSelect: function (a) {
        if (!a) return;
        if (a.act === 'all') reloadMain('east_asia', true);
        else if (a.act === 'tr') openTrMenuSelect();
        else if (a.act === 'kr') openKrMenuSelect();
        else if (a.act === 'in') openInMenuSelect();
        else if (a.act === 'anime') openAnimeMenuSelect();
      },
      onBack: function () { backToController('menu'); }
    });
  }

  function buildTorsherMenuDefs() {
    var icons = getTorsherIconMap();
    return [
      {
        id: PLUGIN_ID + '_menu_combo',
        title: 'Моя комбинация',
        ico: icons.combo,
        onEnter: openComboMenuSelect
      },
      {
        id: PLUGIN_ID + '_menu_all_movies',
        title: 'Все фильмы',
        ico: icons.all_movies,
        onEnter: openAllMoviesMenuSelect
      },
      {
        id: PLUGIN_ID + '_menu_all_tv',
        title: 'Все сериалы',
        ico: icons.all_tv,
        onEnter: openAllTvMenuSelect
      },
      {
        id: PLUGIN_ID + '_menu_all_cartoons',
        title: 'Мультфильмы',
        ico: icons.cartoons || icons.all_movies,
        onEnter: openAllCartoonsMenuSelect
      },
      {
        id: PLUGIN_ID,
        title: 'Наше кино',
        ico: icons.ru,
        onEnter: openRuMenuSelect
      },
      {
        id: PLUGIN_ID + '_menu_world',
        title: 'Мир',
        ico: icons.world,
        onEnter: openWorldMenuSelect
      },
      {
        id: PLUGIN_ID + '_menu_shows',
        title: 'ТВ-шоу (РФ)',
        ico: icons.shows,
        onEnter: openShowsMenuSelect
      },
      // Вариант 3Г: по умолчанию единый пункт «Турция и Азия», либо 3 раздельных пункта по настройке
      ].concat(getBool('split_east_asia_menu', false) ? [
      {
        id: PLUGIN_ID + '_menu_tr',
        title: 'Турецкое',
        ico: icons.tr,
        onEnter: openTrMenuSelect
      },
      {
        id: PLUGIN_ID + '_menu_kr',
        title: 'Корейское',
        ico: icons.kr,
        onEnter: openKrMenuSelect
      },
      {
        id: PLUGIN_ID + '_menu_in',
        title: 'Индийское',
        ico: icons.in || icons.world,
        onEnter: openInMenuSelect
      },
      {
        id: PLUGIN_ID + '_menu_anime',
        title: 'Японское аниме',
        ico: icons.anime,
        onEnter: openAnimeMenuSelect
      }
      ] : [
      {
        id: PLUGIN_ID + '_menu_east_asia',
        title: 'Восток и Азия',
        ico: icons.east_asia || icons.world,
        onEnter: openEastAsiaMenuSelect
      }
      ]).concat([
      {
        id: PLUGIN_ID + '_menu_watching',
        title: 'Смотрю сейчас',
        ico: icons.watching,
        countFn: function () { return getWatchingList().length; },
        onEnter: function () { openFullScreenList('watching', 'Смотрю сейчас'); }
      },
      {
        id: PLUGIN_ID + '_menu_friends_recs',
        title: 'Друзья рекомендуют',
        ico: icons.friends,
        countFn: function () { return typeof getFriendsRecsShelfCards === 'function' ? getFriendsRecsShelfCards().length : 0; },
        onEnter: function () {
          if (typeof friendsActiveFilter !== 'undefined') friendsActiveFilter = null;
          openFullScreenList('friends_recs', 'Друзья рекомендуют');
        }
      },
      {
        id: PLUGIN_ID + '_menu_favorites',
        title: 'Избранное',
        ico: icons.favorites,
        countFn: function () { return getFavoritesList().length; },
        onEnter: openFavoritesMenuSelect
      },
      {
        id: PLUGIN_ID + '_menu_watched',
        title: 'Просмотрено',
        ico: icons.watched,
        countFn: function () { return getWatchedList().length; },
        onEnter: openWatchedMenuSelect
      },
      {
        id: PLUGIN_ID + '_menu_hidden',
        title: 'Скрытые',
        ico: icons.hidden,
        countFn: function () { return getHiddenList().length; },
        onEnter: openHiddenMenuSelect
      }
    ]);
  }

  function updateMenuBadges() {
    try {
      if (typeof window.$ !== 'function') return;
      var $menuList = $('.menu .menu__list').eq(0);
      if (!$menuList.length) return;
      var counts = {};
      counts[PLUGIN_ID + '_menu_watching'] = getWatchingList().length;
      counts[PLUGIN_ID + '_menu_friends_recs'] = typeof getFriendsRecsShelfCards === 'function' ? getFriendsRecsShelfCards().length : 0;
      counts[PLUGIN_ID + '_menu_favorites'] = getFavoritesList().length;
      counts[PLUGIN_ID + '_menu_watched'] = getWatchedList().length;
      counts[PLUGIN_ID + '_menu_hidden'] = getHiddenList().length;

      Object.keys(counts).forEach(function (id) {
        var $it = $menuList.children('.menu__item[data-action="' + id + '"]').first();
        if (!$it.length) return;
        var n = counts[id];
        var $b = $it.children('.ru-menu-badge');
        if (n > 0) {
          if (!$b.length) {
            $it.append('<span class="ru-menu-badge">' + n + '</span>');
          } else if ($b.text() !== String(n)) {
            $b.text(String(n));
          }
        } else if ($b.length) {
          $b.remove();
        }
      });
    } catch (e) {}
  }

  var menuBadgeTimer = null;
  function scheduleMenuBadgeUpdate() {
    if (menuBadgeTimer) clearTimeout(menuBadgeTimer);
    menuBadgeTimer = setTimeout(function () {
      menuBadgeTimer = null;
      updateMenuBadges();
      scheduleCardBadges();
    }, 100);
  }

  function scheduleMenuCheck() {
    if (menuLoopStopped) return;
    if (menuDebounceTimer) clearTimeout(menuDebounceTimer);
    menuDebounceTimer = setTimeout(function () {
      menuDebounceTimer = null;
      addLeftMenuButtons();
    }, 200);
  }

  function ensureMenuObserver(menuListEl) {
    try {
      if (menuLoopStopped || isLiteMode() || !menuListEl || typeof MutationObserver !== 'function') return;
      if (!menuObserver) {
        menuObserver = new MutationObserver(function () {
          if (isReorderingMenu || menuLoopStopped) return;
          scheduleMenuCheck();
        });
      }
      if (menuObserverTarget !== menuListEl) {
        menuObserver.disconnect();
        menuObserverTarget = menuListEl;
      }
      menuObserver.observe(menuListEl, { childList: true });
    } catch (e) {
      logWarn('ensureMenuObserver', e);
    }
  }

  function findBuiltInMenuItem($menuList, actions, textMatches) {
    for (var a = 0; a < actions.length; a++) {
      var $byAct = $menuList.children('.menu__item[data-action="' + actions[a] + '"]').first();
      if ($byAct.length) return $byAct;
    }
    var $matched = null;
    $menuList.children('.menu__item').each(function () {
      if ($matched) return;
      var act = $(this).attr('data-action') || '';
      if (act.indexOf(PLUGIN_ID) === 0) return;
      var txt = ($(this).find('.menu__text').text() || '').trim().toLowerCase();
      if (textMatches.indexOf(txt) !== -1) {
        $matched = $(this);
      }
    });
    return $matched;
  }

  function syncMenuSortOnce(defs) {
    if (menuSortSynced) return;
    menuSortSynced = true;
    try {
      if (!window.Lampa || !Lampa.Storage || typeof Lampa.Storage.get !== 'function') return;
      var desired = ['Главная'].concat(
        defs.map(function (d) { return d.title; }),
        ['История', 'Торренты']
      );
      var saved = Lampa.Storage.get('menu_sort', null);
      if (!Array.isArray(saved) || !arraysEqual(saved, desired)) {
        Lampa.Storage.set('menu_sort', desired);
      }
      var hidden = Lampa.Storage.get('menu_hide', null);
      if (Array.isArray(hidden) && hidden.length) {
        var keepVisible = {};
        for (var i = 0; i < desired.length; i++) keepVisible[desired[i]] = true;
        var nextHidden = hidden.filter(function (name) { return !keepVisible[name]; });
        if (nextHidden.length !== hidden.length) {
          Lampa.Storage.set('menu_hide', nextHidden);
        }
      }
    } catch (e) {
      logWarn('syncMenuSortOnce', e);
    }
  }


  function openHiddenLeftMenuSectionsModal() {
    if (typeof window.$ !== 'function' || !window.Lampa || !Lampa.Select) return;
    var $upper = $('.menu .menu__list').eq(0);
    var items = [];
    $upper.children('.menu__item[data-ru-hidden-menu="1"]').each(function () {
      var $el = $(this);
      var txt = $.trim($el.find('.menu__text').text() || $el.text() || '');
      var act = $el.attr('data-action') || '';
      if (!txt) txt = act || 'Раздел';
      items.push({ title: txt, $node: $el });
    });
    if (!items.length) {
      noty('Скрытых разделов меню нет');
      return;
    }
    Lampa.Select.show({
      title: 'Скрытые разделы меню (' + items.length + ')',
      _ru_custom_select: true,
      items: items,
      onSelect: function (sel) {
        if (!sel || !sel.$node) return;
        closeSelectOnly();
        try { sel.$node.trigger('hover:enter'); } catch (e1) {
          try { sel.$node.trigger('click'); } catch (e2) {}
        }
      },
      onBack: function () { openLeftMenuOtherModal(); }
    });
  }

  function openLeftMenuOtherModal() {
    if (typeof window.$ !== 'function' || !window.Lampa || !Lampa.Select) return;
    var $upper = $('.menu .menu__list').eq(0);
    var $lower = $('.menu .menu__list').eq(1);
    var hiddenUpperCnt = $upper.children('.menu__item[data-ru-hidden-menu="1"]').length;
    var items = [];
    if (hiddenUpperCnt > 0) {
      items.push({
        title: '📦 Скрытые разделы меню (' + hiddenUpperCnt + ')',
        subtitle: 'История, Торренты, стандартные и будущие пункты Lampa',
        kind: 'hidden_upper'
      });
    }
    $lower.children('.menu__item[data-ru-hidden-lower="1"]').each(function () {
      var $el = $(this);
      var txt = $.trim($el.find('.menu__text').text() || $el.text() || '');
      var act = $el.attr('data-action') || '';
      if (!txt) txt = act || 'Пункт';
      var iconPref = act === 'about' ? 'ℹ️ ' : (act === 'console' ? '🖥 ' : (act === 'edit' ? '✏️ ' : '• '));
      items.push({ title: iconPref + txt, kind: 'lower_node', $node: $el });
    });
    Lampa.Select.show({
      title: 'Прочее',
      _ru_custom_select: true,
      items: items,
      onSelect: function (sel) {
        if (!sel) return;
        if (sel.kind === 'hidden_upper') {
          openHiddenLeftMenuSectionsModal();
        } else if (sel.kind === 'lower_node' && sel.$node) {
          closeSelectOnly();
          try { sel.$node.trigger('hover:enter'); } catch (e1) {
            try { sel.$node.trigger('click'); } catch (e2) {}
          }
        }
      },
      onBack: function () { backToController('menu'); }
    });
  }

  function simplifyLowerLeftMenu(kidsActive) {
    try {
      if (typeof window.$ !== 'function') return;
      var $lower = $('.menu .menu__list').eq(1);
      if (!$lower.length) return;
      var simplifyOn = getBool('simplify_lampa_menus', true);
      var otherId = PLUGIN_ID + '_menu_other';

      if (!simplifyOn) {
        $lower.children('.menu__item[data-action="' + otherId + '"]').remove();
        $lower.children('.menu__item[data-ru-hidden-lower="1"]').each(function () {
          $(this).removeAttr('data-ru-hidden-lower').addClass('selector').removeClass('hide').css('display', '');
        });
        return;
      }

      $lower.children('.menu__item').each(function () {
        var $el = $(this);
        var act = String($el.attr('data-action') || '');
        if (act === otherId) return;
        var txt = $.trim($el.find('.menu__text').text() || $el.text() || '').toLowerCase();
        var isSettings = act === 'settings' || txt.indexOf('настрой') !== -1 || txt.indexOf('setting') !== -1;
        if (isSettings) {
          $el.removeAttr('data-ru-hidden-lower').addClass('selector').removeClass('hide').css('display', '');
        } else {
          $el.attr('data-ru-hidden-lower', '1').removeClass('selector').addClass('hide').css('display', 'none');
        }
      });

      var $other = $lower.children('.menu__item[data-action="' + otherId + '"]');
      if (kidsActive) {
        $other.remove();
        return;
      }
      if (!$other.length) {
        var dotsSvg = svg24('<circle cx="5" cy="12" r="2" fill="currentColor"></circle><circle cx="12" cy="12" r="2" fill="currentColor"></circle><circle cx="19" cy="12" r="2" fill="currentColor"></circle>');
        $other = $(
          '<li class="menu__item selector" data-action="' + otherId + '">' +
            '<div class="menu__ico">' + dotsSvg + '</div>' +
            '<div class="menu__text">Прочее</div>' +
          '</li>'
        );
        $other.on('hover:enter click', function (ev) {
          if (ev) { ev.preventDefault(); ev.stopPropagation(); }
          openLeftMenuOtherModal();
        });
        $lower.append($other);
      }
    } catch (eLow) {}
  }

  function addLeftMenuButtons() {
    if (isReorderingMenu) return;
    isReorderingMenu = true;
    var menuListEl = null;
    try {
      if (typeof window.$ !== 'function') return;
      var $menuList = $('.menu .menu__list').eq(0);
      if (!$menuList.length) return;
      menuListEl = $menuList[0];

      if (menuObserver) menuObserver.disconnect();

      var kidsActive = (typeof isActiveProfileKids === 'function' && isActiveProfileKids());
      $('body').toggleClass('ru-kids-profile', kidsActive);
      var defs = buildTorsherMenuDefs();
      if (kidsActive) {
        var kidsAllowed = {};
        kidsAllowed[PLUGIN_ID + '_menu_watching'] = 1;
        kidsAllowed[PLUGIN_ID + '_menu_friends_recs'] = 1;
        kidsAllowed[PLUGIN_ID + '_menu_favorites'] = 1;
        kidsAllowed[PLUGIN_ID + '_menu_all_cartoons'] = 1;
        defs = defs.filter(function (d) { return !!kidsAllowed[d.id]; });
      }
      syncMenuSortOnce(defs);

      var $anchor = findMainMenuAnchor($menuList);
      var $history = findBuiltInMenuItem($menuList, ['history'], ['история', 'history']);
      var $torrents = findBuiltInMenuItem($menuList, ['mytorrents', 'torrents'], ['торренты', 'torrents']);

      var simplifyOn = getBool('simplify_lampa_menus', true);
      var allowedNodes = [];
      if ($anchor && $anchor.length) allowedNodes.push($anchor[0]);
      if (!simplifyOn) {
        if ($history && $history.length) allowedNodes.push($history[0]);
        if ($torrents && $torrents.length) allowedNodes.push($torrents[0]);
      }

      var ourIdSet = {};
      for (var d = 0; d < defs.length; d++) ourIdSet[defs[d].id] = true;

      // Скрываем все лишние пункты Lampa в верхнем списке и помечаем их для «Прочее → Скрытые разделы»
      $menuList.children('.menu__item').each(function () {
        var el = this;
        var act = $(el).attr('data-action') || '';
        if (ourIdSet[act]) {
          $(el).removeAttr('data-ru-hidden-menu');
          return;
        }
        if (allowedNodes.indexOf(el) !== -1) {
          $(el).removeAttr('data-ru-hidden-menu').addClass('selector').removeClass('hide').css('display', '');
          return;
        }
        $(el).attr('data-ru-hidden-menu', '1').removeClass('selector').addClass('hide').css('display', 'none');
      });

      // Формируем целевой список: Главная -> все пункты Торшера -> История -> Торренты
      var desiredEls = [];
      if ($anchor && $anchor.length) {
        if (!$anchor.attr('data-ru-sync-bound')) {
          $anchor.attr('data-ru-sync-bound', '1');
          $anchor.on('hover:enter click', function () {
            if (typeof requestBackgroundPull === 'function') {
              setTimeout(function () { requestBackgroundPull('home_btn', 5000); }, 120);
            }
          });
        }
        desiredEls.push($anchor);
      }

      var missingAny = false;
      for (var i = 0; i < defs.length; i++) {
        var def = defs[i];
        var $existing = $menuList.children('.menu__item[data-action="' + def.id + '"]');
        if ($existing.length === 1 && $existing.attr('data-ru-ver') === PLUGIN_VER) {
          $existing.addClass('selector').removeClass('hide').css('display', '');
          var $txt = $existing.find('.menu__text');
          if ($txt.length && $txt.text().trim() !== def.title) {
            $txt.text(def.title);
          }
          desiredEls.push($existing);
        } else {
          missingAny = true;
          if ($existing.length) $existing.remove();
          var $item = $(
            '<li class="menu__item selector" data-action="' + def.id + '" data-ru-ver="' + PLUGIN_VER + '">' +
              '<div class="menu__ico">' + def.ico + '</div>' +
              '<div class="menu__text">' + def.title + '</div>' +
            '</li>'
          );
          $item.on('hover:enter', def.onEnter);
          desiredEls.push($item);
        }
      }

      if (!simplifyOn) {
        if ($history && $history.length) desiredEls.push($history);
        if ($torrents && $torrents.length) desiredEls.push($torrents);
      }
      simplifyLowerLeftMenu(kidsActive);

      // Проверяем, стоят ли элементы уже в точном порядке от начала списка
      var inOrder = !missingAny;
      if (inOrder) {
        var $children = $menuList.children('.menu__item');
        for (var c = 0; c < desiredEls.length; c++) {
          if ($children[c] !== desiredEls[c][0]) {
            inOrder = false;
            break;
          }
        }
      }

      if (!inOrder && desiredEls.length) {
        var now = Date.now();
        if (now - menuReorderWindowStart > 5000) {
          menuReorderWindowStart = now;
          menuReorderCount = 0;
        }
        menuReorderCount += 1;
        if (!missingAny && menuReorderCount > 6) {
          menuLoopStopped = true;
          return;
        }

        if ($menuList.children('.menu__item')[0] !== desiredEls[0][0]) {
          $menuList.prepend(desiredEls[0]);
        }
        var $cur = desiredEls[0];
        for (var k = 1; k < desiredEls.length; k++) {
          if ($cur.next()[0] !== desiredEls[k][0]) {
            $cur.after(desiredEls[k]);
          }
          $cur = desiredEls[k];
        }
      }
      updateMenuBadges();
    } catch (e) {
      logWarn('addLeftMenuButtons', e);
    } finally {
      if (menuListEl && !menuLoopStopped) ensureMenuObserver(menuListEl);
      isReorderingMenu = false;
    }
  }

  // --- Резервная копия (Экспорт / Импорт JSON) ---

  function buildBackupObject() {
    var disabledBlocks = [];
    var disabledRows = [];
    var seenRows = {};
    var allBlocks = getAllBlocksFlat();

    for (var i = 0; i < allBlocks.length; i++) {
      var b = allBlocks[i];
      if (!getBool('block_' + b.id, true)) disabledBlocks.push(b.id);
      for (var j = 0; j < b.rows.length; j++) {
        var rId = b.rows[j].id;
        if (!seenRows[rId]) {
          seenRows[rId] = true;
          if (!getBool('row_' + rId, true)) disabledRows.push(rId);
        }
      }
    }

    return {
      plugin: 'torsher',
      ver: PLUGIN_VER,
      ts: Date.now(),
      settings: {
        start_mode: getStartMode(),
        start_timer_sec: String(Lampa.Storage.get(PLUGIN_ID + '_start_timer_sec', '8')),
        best_position: getBestPosition(),
        best_12m_mode: isBest12mEnabled(),
        world_first: getBool('world_first', false),
        series_first: getBool('series_first', false),
        hide_duplicates: getBool('hide_duplicates', false),
        exclude_anime: getBool('exclude_anime', true),
        show_watching_now: getBool('show_watching_now', true),
        show_friends_recs: getBool('show_friends_recs', true),
        friends_startup_notify: String(Lampa.Storage.get(PLUGIN_ID + '_friends_startup_notify', 'popup_badge')),
        show_favorites_now: getBool('show_favorites_now', true),
        favorites_sort: getFavoritesSort(),
        track_ongoing_episodes: getBool('track_ongoing_episodes', true),
        auto_unfav_on_watched: getBool('auto_unfav_on_watched', false),
        auto_watch_new_seasons: getBool('auto_watch_new_seasons', true),
        hide_watched: getBool('hide_watched', true),
        hide_watching: getBool('hide_watching', true),
        simplify_lampa_menus: getBool('simplify_lampa_menus', true),
        split_east_asia_menu: getBool('split_east_asia_menu', false),
        gold_accent: getBool('gold_accent', true),
        hide_head_dots: getBool('hide_head_dots', true),
        torrents_quick_picks: getBool('torrents_quick_picks', true),
        auto_play_single_file: getBool('auto_play_single_file', true),
        auto_play_watching_episode: getBool('auto_play_watching_episode', true),
        watching_click_mode: String(Lampa.Storage.get(PLUGIN_ID + '_watching_click_mode', 'instant')),
        auto_torrent_timer: getBool('auto_torrent_timer', true),
        watching_prefetch_quality: getBool('watching_prefetch_quality', true),
        combo_rows: getCustomComboRowIds(),
        order_ru: hasCustomMainOrder('ru') ? getSavedMainOrder('ru') : null,
        order_world: hasCustomMainOrder('world') ? getSavedMainOrder('world') : null,
        order_tr: hasCustomMainOrder('tr') ? getSavedMainOrder('tr') : null,
        order_kr: hasCustomMainOrder('kr') ? getSavedMainOrder('kr') : null,
        order_anime: hasCustomMainOrder('anime') ? getSavedMainOrder('anime') : null,
        order_shows: hasCustomMainOrder('shows') ? getSavedMainOrder('shows') : null,
        disabled_blocks: disabledBlocks,
        disabled_rows: disabledRows
      },
      watching_list: getWatchingList(),
      favorites_list: getFavoritesList(),
      watched_list: getWatchedList(),
      hidden_list: getHiddenList()
    };
  }

  function applyBackupObject(data, opts) {
    if (!data || typeof data !== 'object') {
      throw new Error('Неверный формат JSON');
    }
    var isSilentSync = !!(opts && opts.silentSync);

    clearBoolCache();
    var s = data.settings || {};
    // По умолчанию главная страница профиля (start_mode) синхронизируется между устройствами.
    // Если пользователь явно включил «Своя главная страница для этого устройства», start_mode остаётся локальным.
    var keepHomeLocal = (typeof isLocalHomePerDevice === 'function') ? isLocalHomePerDevice() : false;
    if ((!isSilentSync || !keepHomeLocal) && s.start_mode && (s.start_mode === 'ask' || isValidConcreteMode(s.start_mode))) {
      var prevSm = getStartMode();
      Lampa.Storage.set(PLUGIN_ID + '_start_mode', s.start_mode);
      if (s.start_mode !== 'ask') {
        try { Lampa.Storage.set(PLUGIN_ID + '_last_mode', s.start_mode); } catch (eLm) {}
      }
      var isKidsNow = (typeof isActiveProfileKids === 'function' && isActiveProfileKids());
      if (!isKidsNow && s.start_mode !== 'ask') {
        currentMode = s.start_mode;
        if (isSilentSync && prevSm !== s.start_mode) {
          startModeDirty = true;
          try {
            var activeAct = window.Lampa && Lampa.Activity && typeof Lampa.Activity.active === 'function' ? Lampa.Activity.active() : null;
            var onMainNow = !!(activeAct && activeAct.component === 'main');
            var blockedNow = (typeof isBlockingOverlayActive === 'function' && isBlockingOverlayActive()) || (typeof isPlayerCurrentlyActive === 'function' && isPlayerCurrentlyActive());
            if (onMainNow && !blockedNow && typeof reloadMain === 'function') {
              setTimeout(function () { reloadMain(s.start_mode, false); }, 250);
            }
          } catch (eRm) {}
        } else if (!isSilentSync) {
          startModeDirty = true;
        }
      } else if (!isSilentSync) {
        startModeDirty = s.start_mode !== 'ask';
      }
    }
    if (s.start_timer_sec !== undefined && /^(0|5|8|10|12)$/.test(String(s.start_timer_sec))) {
      Lampa.Storage.set(PLUGIN_ID + '_start_timer_sec', String(s.start_timer_sec));
    }
    if (typeof s.best_position === 'string') {
      var bp = s.best_position;
      if (bp === 'section_end' || bp === 'global_end' || bp === 'best_end') bp = 'bottom';
      if (bp === 'section_start' || bp === 'global_start' || bp === 'best_start') bp = 'top';
      if (bp === 'default') bp = 'after_new';
      if (bp === 'after_new' || bp === 'top' || bp === 'bottom' || bp === 'hide') {
        Lampa.Storage.set(PLUGIN_ID + '_best_position', bp);
      }
    }
    if (typeof s.best_12m_mode === 'boolean') setBest12mEnabled(s.best_12m_mode);
    if (typeof s.world_first === 'boolean') setBool('world_first', s.world_first);
    if (typeof s.series_first === 'boolean') setBool('series_first', s.series_first);
    if (typeof s.hide_duplicates === 'boolean') setBool('hide_duplicates', s.hide_duplicates);
    if (typeof s.exclude_anime === 'boolean') setBool('exclude_anime', s.exclude_anime);
    if (typeof s.show_watching_now === 'boolean') setBool('show_watching_now', s.show_watching_now);
    if (typeof s.show_friends_recs === 'boolean') setBool('show_friends_recs', s.show_friends_recs);
    if (typeof s.friends_startup_notify === 'string' && /^(popup_badge|badge_only|off)$/.test(s.friends_startup_notify)) {
      Lampa.Storage.set(PLUGIN_ID + '_friends_startup_notify', s.friends_startup_notify);
    }
    if (typeof s.show_favorites_now === 'boolean') setBool('show_favorites_now', s.show_favorites_now);
    if (typeof s.favorites_sort === 'string') setFavoritesSort(s.favorites_sort);
    if (typeof s.track_ongoing_episodes === 'boolean') setBool('track_ongoing_episodes', s.track_ongoing_episodes);
    if (typeof s.auto_unfav_on_watched === 'boolean') setBool('auto_unfav_on_watched', s.auto_unfav_on_watched);
    if (typeof s.auto_watch_new_seasons === 'boolean') setBool('auto_watch_new_seasons', s.auto_watch_new_seasons);
    if (typeof s.hide_watched === 'boolean') setBool('hide_watched', s.hide_watched);
    if (typeof s.hide_watching === 'boolean') setBool('hide_watching', s.hide_watching);
    if (typeof s.simplify_lampa_menus === 'boolean') setBool('simplify_lampa_menus', s.simplify_lampa_menus);
    if (typeof s.split_east_asia_menu === 'boolean') setBool('split_east_asia_menu', s.split_east_asia_menu);
    if (typeof s.gold_accent === 'boolean') {
      setBool('gold_accent', s.gold_accent);
      if (typeof applyTorsherVisualPrefs === 'function') applyTorsherVisualPrefs();
    }
    if (typeof s.hide_head_dots === 'boolean') {
      setBool('hide_head_dots', s.hide_head_dots);
      if (typeof applyTorsherVisualPrefs === 'function') applyTorsherVisualPrefs();
    }
    if (typeof s.torrents_quick_picks === 'boolean') setBool('torrents_quick_picks', s.torrents_quick_picks);
    if (typeof s.auto_play_single_file === 'boolean') setBool('auto_play_single_file', s.auto_play_single_file);
    if (typeof s.auto_play_watching_episode === 'boolean') setBool('auto_play_watching_episode', s.auto_play_watching_episode);
    if (typeof s.watching_click_mode === 'string' && /^(instant|menu)$/.test(s.watching_click_mode)) {
      Lampa.Storage.set(PLUGIN_ID + '_watching_click_mode', s.watching_click_mode);
    }
    if (typeof s.auto_torrent_timer === 'boolean') setBool('auto_torrent_timer', s.auto_torrent_timer);
    if (typeof s.watching_prefetch_quality === 'boolean') setBool('watching_prefetch_quality', s.watching_prefetch_quality);

    if (Array.isArray(s.combo_rows) && s.combo_rows.length) {
      saveCustomComboRowIds(s.combo_rows.map(mapLegacyRowId));
    }

    ['ru', 'world', 'tr', 'kr', 'anime', 'shows'].forEach(function (sc) {
      var key = 'order_' + sc;
      if (Array.isArray(s[key]) && s[key].length) {
        saveMainOrder(sc, s[key].map(mapLegacyRowId));
      } else if (s[key] === null) {
        saveMainOrder(sc, null);
      }
    });

    var allBlocks = getAllBlocksFlat();
    var disBlocks = Array.isArray(s.disabled_blocks) ? s.disabled_blocks : [];
    var disRows = Array.isArray(s.disabled_rows) ? s.disabled_rows.map(mapLegacyRowId) : [];

    for (var i = 0; i < allBlocks.length; i++) {
      var b = allBlocks[i];
      setBool('block_' + b.id, disBlocks.indexOf(b.id) === -1);
      for (var j = 0; j < b.rows.length; j++) {
        var rId = b.rows[j].id;
        setBool('row_' + rId, disRows.indexOf(rId) === -1);
      }
    }

    var watchingCount = 0;
    var watchedCount = 0;

    if (Array.isArray(data.watching_list)) {
      var wRep = repairCardList(data.watching_list, false).list.slice(0, 30);
      setWatchingList(wRep);
      watchingCount = wRep.length;
    }

    if (Array.isArray(data.favorites_list)) {
      var fRep = repairCardList(data.favorites_list, false).list;
      setFavoritesList(fRep);
    }

    if (Array.isArray(data.watched_list)) {
      var dRep = repairCardList(data.watched_list, true).list;
      setWatchedList(dRep);
      watchedCount = dRep.length;
    }

    if (Array.isArray(data.hidden_list)) {
      var hRep = repairCardList(data.hidden_list, true).list;
      setHiddenList(hRep);
    }

    responseCache = {};
    gridPageCursor = {};
    if (!isSilentSync) settingsDirty = true;

    return { watching: watchingCount, watched: watchedCount };
  }

  function copyTextToClipboard(text, $textarea) {
    try {
      if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(function () {
          noty('Резервная копия скопирована в буфер');
        }, function () {
          fallbackCopy($textarea);
        });
        return;
      }
    } catch (e) {}
    fallbackCopy($textarea);
  }

  function fallbackCopy($textarea) {
    try {
      if ($textarea && $textarea.length) {
        $textarea[0].focus();
        $textarea[0].select();
        document.execCommand('copy');
        noty('Резервная копия скопирована');
      }
    } catch (e) {
      noty('Скопируйте текст вручную из поля');
    }
  }

  function openBackupExportModal() {
    try {
      if (!window.Lampa || !Lampa.Modal || typeof window.$ !== 'function') return;
      var jsonStr = JSON.stringify(buildBackupObject());
      var $html = $(
        '<div class="about">' +
          'Скопируйте этот JSON для переноса настроек и списков на другое устройство:' +
          '<textarea class="ru-backup-textarea" readonly></textarea>' +
        '</div>'
      );
      var $ta = $html.find('textarea').val(jsonStr);

      Lampa.Modal.open({
        title: 'Экспорт резервной копии',
        html: $html,
        size: 'medium',
        buttons_position: 'outside',
        buttons: [
          {
            name: 'Скопировать',
            onSelect: function () { copyTextToClipboard(jsonStr, $ta); }
          },
          {
            name: 'Закрыть',
            onSelect: function () {
              try { Lampa.Modal.close(); } catch (e) {}
              backToSettings();
            }
          }
        ],
        onBack: function () {
          try { Lampa.Modal.close(); } catch (e) {}
          backToSettings();
        }
      });
    } catch (e) {
      logWarn('openBackupExportModal', e);
      backToSettings();
    }
  }

  function openBackupImportModal() {
    try {
      if (!window.Lampa || !Lampa.Modal || typeof window.$ !== 'function') return;
      var $html = $(
        '<div class="about">' +
          'Вставьте JSON резервной копии «Торшер» и нажмите «Восстановить»:' +
          '<textarea class="ru-backup-textarea" placeholder="{&quot;plugin&quot;:&quot;torsher&quot;,...}"></textarea>' +
        '</div>'
      );
      var $ta = $html.find('textarea');

      Lampa.Modal.open({
        title: 'Импорт резервной копии',
        html: $html,
        size: 'medium',
        buttons_position: 'outside',
        buttons: [
          {
            name: 'Восстановить',
            onSelect: function () {
              var raw = ($ta.val() || '').trim();
              if (!raw) {
                noty('Поле пустое — вставьте JSON');
                return;
              }
              try {
                var parsed = JSON.parse(raw);
                var counts = applyBackupObject(parsed);
                try { Lampa.Modal.close(); } catch (e) {}
                if (Lampa.Noty) {
                  Lampa.Noty.show('Импорт выполнен: Смотрю (' + counts.watching + '), Просмотрено (' + counts.watched + ')');
                }
                if (Lampa.Settings && typeof Lampa.Settings.update === 'function') Lampa.Settings.update();
                backToSettings();
              } catch (err) {
                noty('Ошибка JSON: проверьте текст копии');
              }
            }
          },
          {
            name: 'Отмена',
            onSelect: function () {
              try { Lampa.Modal.close(); } catch (e) {}
              backToSettings();
            }
          }
        ],
        onBack: function () {
          try { Lampa.Modal.close(); } catch (e) {}
          backToSettings();
        }
      });
    } catch (e) {
      logWarn('openBackupImportModal', e);
      backToSettings();
    }
  }

  function openBackupMenu() {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      Lampa.Select.show({
        title: 'Резервная копия «Торшер»',
        _ru_custom_select: true,
        items: [
          {
            title: 'Экспорт (получить JSON)',
            subtitle: 'Настройки, комбинация, «Смотрю сейчас» и «Просмотрено»',
            action: 'export'
          },
          {
            title: 'Импорт (вставить JSON)',
            subtitle: 'Восстановить настройки и списки из копии',
            action: 'import'
          }
        ],
        onSelect: function (item) {
          if (item.action === 'export') openBackupExportModal();
          else if (item.action === 'import') openBackupImportModal();
        },
        onBack: backToSettings
      });
    } catch (e) {
      logWarn('openBackupMenu', e);
      backToSettings();
    }
  }

  // --- Настройки (раздел «Торшер» в правом меню) ---

  function isRightSettingsDomOpen() {
    try {
      if (typeof window.$ !== 'function') return false;
      var $s = $('.settings');
      return $s.length > 0 && !$s.hasClass('hide') && $s.css('display') !== 'none';
    } catch (e) {
      return false;
    }
  }

  function closeSettingsCompletely() {
    try {
      activeTorsherSettingsSub = '';
      if (typeof setKeyboardOpenBodyGuard === 'function') setKeyboardOpenBodyGuard(false);
      if (Lampa.Settings && typeof Lampa.Settings.close === 'function') {
        Lampa.Settings.close();
      }
      if (isRightSettingsDomOpen() && Lampa.Controller) {
        var en = typeof Lampa.Controller.enabled === 'function' ? Lampa.Controller.enabled() : null;
        var enName = en && en.name ? String(en.name) : '';
        if (enName !== 'settings' && enName !== 'settings_component' && typeof Lampa.Controller.toggle === 'function') {
          try { Lampa.Controller.toggle('settings'); } catch (eT) {}
        }
        if (typeof Lampa.Controller.back === 'function') {
          Lampa.Controller.back();
          setTimeout(function () {
            try {
              var enabled = typeof Lampa.Controller.enabled === 'function' ? Lampa.Controller.enabled() : null;
              if (enabled && (enabled.name === 'settings' || enabled.name === 'settings_component')) {
                Lampa.Controller.back();
              }
              if (isRightSettingsDomOpen() && typeof Lampa.Settings.close === 'function') {
                Lampa.Settings.close();
              }
            } catch (e) {}
          }, 60);
        }
      }
    } catch (e) {
      logWarn('closeSettingsCompletely', e);
    }
  }

  function confirmClearList(opts) {
    try {
      var list = opts.getList();
      if (!list.length) {
        noty(opts.emptyMsg);
        return;
      }
      Lampa.Select.show({
        title: opts.title + ' (' + list.length + ')?',
        _ru_custom_select: true,
        items: [
          { title: 'Да, очистить весь список', confirm: true },
          { title: 'Отмена', confirm: false, selected: true }
        ],
        onSelect: function (item) {
          if (item && item.confirm) {
            opts.clear();
            settingsDirty = true;
            noty(opts.doneMsg);
          }
          backToSettings();
        },
        onBack: backToSettings
      });
    } catch (e) {
      logWarn('confirmClearList', e);
      backToSettings();
    }
  }

  function clearListWithTombstones(listKey, getter, setter) {
    var items = getter();
    if (items && items.length) {
      var ts = getTombstones();
      var now = Date.now();
      for (var i = 0; i < items.length; i++) {
        var ck = getCardKey(items[i]);
        if (ck) ts[listKey][ck] = now;
      }
      saveTombstones(ts);
    }
    setter([]);
    scheduleSyncPush('clear_' + listKey);
  }

  function confirmClearWatching() {
    confirmClearList({
      getList: getWatchingList,
      clear: function () { clearListWithTombstones('watching_list', getWatchingList, setWatchingList); },
      title: 'Очистить «Смотрю сейчас»',
      emptyMsg: 'Список «Смотрю сейчас» уже пуст',
      doneMsg: 'Список «Смотрю сейчас» очищен'
    });
  }

  function confirmClearFavorites() {
    confirmClearList({
      getList: getFavoritesList,
      clear: function () { clearListWithTombstones('favorites_list', getFavoritesList, setFavoritesList); },
      title: 'Очистить «Избранное»',
      emptyMsg: 'Список избранного уже пуст',
      doneMsg: 'Список избранного очищен'
    });
  }

  function confirmClearWatched() {
    confirmClearList({
      getList: getWatchedList,
      clear: function () { clearListWithTombstones('watched_list', getWatchedList, setWatchedList); },
      title: 'Очистить «Просмотрено»',
      emptyMsg: 'Список просмотренного уже пуст',
      doneMsg: 'Список просмотренного очищен'
    });
  }

  // --- Настройка «Моей комбинации» ---

  function openComboPresetLoader() {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var baseOrderLabel = getBool('world_first', false) ? 'Мир → Наше' : 'Наше → Мир';
      var items = [
        {
          title: 'Базовая: ' + baseOrderLabel + ' (' + formatRowsCount(DEFAULT_COMBO_ROWS.length) + ')',
          subtitle: 'Новинки: кино, сериалы и мультфильмы',
          rows: DEFAULT_COMBO_ROWS.slice(),
          label: baseOrderLabel + ' (новинки)'
        }
      ];

      for (var i = 0; i < COMBO_PRESETS.length; i++) {
        items.push({
          title: COMBO_PRESETS[i].title,
          subtitle: getPresetSubtitle(COMBO_PRESETS[i]),
          rows: COMBO_PRESETS[i].rows.slice(),
          label: COMBO_PRESETS[i].title
        });
      }

      Lampa.Select.show({
        title: 'Загрузить пресет в «Мою комбинацию»',
        _ru_custom_select: true,
        items: items,
        onSelect: function (item) {
          if (item && Array.isArray(item.rows)) {
            saveCustomComboRowIds(item.rows.slice());
            settingsDirty = true;
            noty('Загружено за основу: ' + item.label);
          }
          backToSettings();
        },
        onBack: backToSettings
      });
    } catch (e) {
      logWarn('openComboPresetLoader', e);
      backToSettings();
    }
  }

  function openComboBlockRowsToggle(block, focusRowId, onBackFn) {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var selectedIds = getCustomComboRowIds();
      var items = block.rows.map(function (row) {
        var inCombo = selectedIds.indexOf(row.id) !== -1;
        return {
          title: (inCombo ? '✓ ' : '✗ ') + row.title,
          subtitle: inCombo ? 'В «Моей комбинации»' : 'Не добавлен',
          rowId: row.id,
          inCombo: inCombo,
          selected: row.id === focusRowId
        };
      });

      Lampa.Select.show({
        title: 'В комбинацию: ' + block.title,
        _ru_custom_select: true,
        items: items,
        onSelect: function (item) {
          var current = getCustomComboRowIds();
          var pos = current.indexOf(item.rowId);
          if (pos !== -1) {
            if (current.length <= 1) {
              noty('В комбинации должен остаться хотя бы 1 ряд');
            } else {
              current.splice(pos, 1);
              saveCustomComboRowIds(current);
              settingsDirty = true;
            }
          } else {
            current.push(item.rowId);
            saveCustomComboRowIds(current);
            settingsDirty = true;
          }
          openComboBlockRowsToggle(block, item.rowId, onBackFn);
        },
        onBack: onBackFn || backToSettings
      });
    } catch (e) {
      logWarn('openComboBlockRowsToggle', e);
      if (typeof onBackFn === 'function') onBackFn();
      else backToSettings();
    }
  }

  function openComboScopeBlocksPicker(scope, scopeTitle) {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var blocks = getBlocksForScope(scope);
      var items = blocks.map(function (b) {
        return {
          title: b.title,
          subtitle: 'Рядов: ' + b.rows.length,
          block: b
        };
      });

      Lampa.Select.show({
        title: 'Комбинация: ' + scopeTitle,
        _ru_custom_select: true,
        items: items,
        onSelect: function (item) {
          openComboBlockRowsToggle(item.block, null, function () {
            openComboScopeBlocksPicker(scope, scopeTitle);
          });
        },
        onBack: openComboSourcePicker
      });
    } catch (e) {
      logWarn('openComboScopeBlocksPicker', e);
      openComboSourcePicker();
    }
  }

  function openComboSourcePicker() {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      Lampa.Select.show({
        title: 'Выбрать ряды — источник',
        _ru_custom_select: true,
        items: [
          { title: 'Наше кино', subtitle: 'Новинки, лучшее с 1992 г., СССР и жанры', scope: 'ru' },
          { title: 'Мир', subtitle: 'Новинки, лучшее с 2000 г., классика и жанры', scope: 'world' },
          { title: 'Турецкое', subtitle: 'Сериалы и фильмы с русской локализацией', scope: 'tr' },
          { title: 'Корейское', subtitle: 'Корейские фильмы и сериалы по жанрам', scope: 'kr' },
          { title: 'Индийское', subtitle: 'Болливуд, Южная Индия, классика и сериалы', scope: 'in' },
          { title: 'Аниме', subtitle: 'Аниме для девушек: романтика, сказки и повседневность', scope: 'anime' },
          { title: 'ТВ-шоу', subtitle: 'Российские ТВ- и онлайн-шоу, юмор, музыка и телеигры', scope: 'shows' }
        ],
        onSelect: function (item) {
          openComboScopeBlocksPicker(item.scope, item.title);
        },
        onBack: backToSettings
      });
    } catch (e) {
      logWarn('openComboSourcePicker', e);
      backToSettings();
    }
  }

  function moveComboRow(rowId, action) {
    var ids = getCustomComboRowIds();
    var idx = ids.indexOf(rowId);
    if (idx === -1) return { pos: 1, total: ids.length };

    var newIdx = idx;
    if (action === 'top') newIdx = 0;
    else if (action === 'up') newIdx = Math.max(0, idx - 1);
    else if (action === 'down') newIdx = Math.min(ids.length - 1, idx + 1);
    else if (action === 'bottom') newIdx = ids.length - 1;

    if (newIdx !== idx) {
      ids.splice(idx, 1);
      ids.splice(newIdx, 0, rowId);
      saveCustomComboRowIds(ids);
      settingsDirty = true;
    }
    return { pos: newIdx + 1, total: ids.length };
  }

  function openComboRowMoveActions(rowId, rowTitle, pos, total, focusAction) {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      Lampa.Select.show({
        title: pos + '/' + total + ' — ' + rowTitle,
        _ru_custom_select: true,
        items: [
          { title: 'На самый верх (1-е место)', action: 'top', selected: focusAction === 'top' },
          { title: 'Поднять выше', action: 'up', selected: focusAction === 'up' },
          { title: 'Опустить ниже', action: 'down', selected: focusAction === 'down' },
          { title: 'В самый низ', action: 'bottom', selected: focusAction === 'bottom' }
        ],
        onSelect: function (item) {
          var res = moveComboRow(rowId, item.action);
          if (item.action === 'up' || item.action === 'down') {
            openComboRowMoveActions(rowId, rowTitle, res.pos, res.total, item.action);
          } else {
            openComboOrderSelect(rowId);
          }
        },
        onBack: function () { openComboOrderSelect(rowId); }
      });
    } catch (e) {
      logWarn('openComboRowMoveActions', e);
      openComboOrderSelect(rowId);
    }
  }

  function openComboOrderSelect(focusRowId) {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var index = getAllRowsIndex();
      var ids = getCustomComboRowIds();
      var items = [];

      for (var i = 0; i < ids.length; i++) {
        var entry = index[ids[i]];
        if (!entry) continue;
        items.push({
          title: (i + 1) + '. ' + entry.labeledTitle,
          subtitle: entry.blockTitle,
          rowId: ids[i],
          rowTitle: entry.labeledTitle,
          pos: i + 1,
          selected: ids[i] === focusRowId
        });
      }

      if (!items.length) {
        noty('Нет рядов в «Моей комбинации»');
        backToSettings();
        return;
      }

      var total = items.length;
      Lampa.Select.show({
        title: 'Порядок рядов: Моя комбинация',
        _ru_custom_select: true,
        items: items,
        onSelect: function (item) {
          openComboRowMoveActions(item.rowId, item.rowTitle, item.pos, total, null);
        },
        onBack: backToSettings
      });
    } catch (e) {
      logWarn('openComboOrderSelect', e);
      backToSettings();
    }
  }

  // --- Настройка категорий и рядов разделов ---

  function openBlocksToggleSelect(title, blocks, focusBlockId) {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var items = blocks.map(function (b) {
        var enabled = getBool('block_' + b.id, true);
        return {
          title: (enabled ? '✓ ' : '✗ ') + b.title,
          subtitle: enabled ? 'Категория включена' : 'Скрыта',
          blockId: b.id,
          enabled: enabled,
          selected: b.id === focusBlockId
        };
      });

      Lampa.Select.show({
        title: title,
        _ru_custom_select: true,
        items: items,
        onSelect: function (item) {
          setBool('block_' + item.blockId, !item.enabled);
          settingsDirty = true;
          openBlocksToggleSelect(title, blocks, item.blockId);
        },
        onBack: backToSettings
      });
    } catch (e) {
      logWarn('openBlocksToggleSelect', e);
      backToSettings();
    }
  }

  function openBlockRowsSelect(block, focusRowId, onBackFn) {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var items = block.rows.map(function (row) {
        var enabled = getBool('row_' + row.id, true);
        return {
          title: (enabled ? '✓ ' : '✗ ') + row.title,
          subtitle: enabled ? 'Показывается' : 'Скрыт',
          rowId: row.id,
          enabled: enabled,
          selected: row.id === focusRowId
        };
      });

      Lampa.Select.show({
        title: 'Ряды: ' + block.title,
        _ru_custom_select: true,
        items: items,
        onSelect: function (item) {
          setBool('row_' + item.rowId, !item.enabled);
          settingsDirty = true;
          openBlockRowsSelect(block, item.rowId, onBackFn);
        },
        onBack: onBackFn || backToSettings
      });
    } catch (e) {
      logWarn('openBlockRowsSelect', e);
      if (typeof onBackFn === 'function') onBackFn();
      else backToSettings();
    }
  }

  function openRowsByBlockPicker(title, blocks) {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var items = blocks.map(function (b) {
        return {
          title: b.title,
          subtitle: 'Рядов: ' + b.rows.length,
          block: b
        };
      });

      Lampa.Select.show({
        title: title,
        _ru_custom_select: true,
        items: items,
        onSelect: function (item) {
          openBlockRowsSelect(item.block, null, function () {
            openRowsByBlockPicker(title, blocks);
          });
        },
        onBack: backToSettings
      });
    } catch (e) {
      logWarn('openRowsByBlockPicker', e);
      backToSettings();
    }
  }

  function getActiveMainRowIds(scope) {
    var data = getMainRowsMap(scope);
    var map = data.map;
    var fullOrder = getSavedMainOrder(scope);
    var activeIds = [];
    for (var i = 0; i < fullOrder.length; i++) {
      var id = fullOrder[i];
      var entry = map[id];
      if (entry && getBool('block_' + entry.blockId, true) && getBool('row_' + id, true)) {
        activeIds.push(id);
      }
    }
    return activeIds;
  }

  function moveRowInOrder(scope, rowId, action) {
    var fullOrder = getSavedMainOrder(scope);
    var activeIds = getActiveMainRowIds(scope);
    var idx = activeIds.indexOf(rowId);
    if (idx === -1) return { pos: 1, total: activeIds.length };

    var newIdx = idx;
    if (action === 'top') newIdx = 0;
    else if (action === 'up') newIdx = Math.max(0, idx - 1);
    else if (action === 'down') newIdx = Math.min(activeIds.length - 1, idx + 1);
    else if (action === 'bottom') newIdx = activeIds.length - 1;

    if (newIdx !== idx) {
      activeIds.splice(idx, 1);
      activeIds.splice(newIdx, 0, rowId);
      var hiddenIds = fullOrder.filter(function (id) { return activeIds.indexOf(id) === -1; });
      saveMainOrder(scope, activeIds.concat(hiddenIds));
      settingsDirty = true;
    }
    return { pos: newIdx + 1, total: activeIds.length };
  }

  function openRowMoveActions(scope, rowId, rowTitle, pos, total, focusAction) {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      Lampa.Select.show({
        title: pos + '/' + total + ' — ' + rowTitle,
        _ru_custom_select: true,
        items: [
          { title: 'На самый верх (1-е место)', action: 'top', selected: focusAction === 'top' },
          { title: 'Поднять выше', action: 'up', selected: focusAction === 'up' },
          { title: 'Опустить ниже', action: 'down', selected: focusAction === 'down' },
          { title: 'В самый низ', action: 'bottom', selected: focusAction === 'bottom' }
        ],
        onSelect: function (item) {
          var res = moveRowInOrder(scope, rowId, item.action);
          if (item.action === 'up' || item.action === 'down') {
            openRowMoveActions(scope, rowId, rowTitle, res.pos, res.total, item.action);
          } else {
            openRowOrderSelect(scope, rowId);
          }
        },
        onBack: function () { openRowOrderSelect(scope, rowId); }
      });
    } catch (e) {
      logWarn('openRowMoveActions', e);
      openRowOrderSelect(scope, rowId);
    }
  }

  function openRowOrderSelect(scope, focusRowId) {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var map = getMainRowsMap(scope).map;
      var activeIds = getActiveMainRowIds(scope);
      var items = [];

      for (var i = 0; i < activeIds.length; i++) {
        var id = activeIds[i];
        var entry = map[id];
        if (!entry) continue;
        items.push({
          title: (i + 1) + '. ' + entry.row.title,
          subtitle: entry.blockTitle,
          rowId: id,
          rowTitle: entry.row.title,
          pos: i + 1,
          selected: id === focusRowId
        });
      }

      if (!items.length) {
        noty('Нет включённых рядов для сортировки');
        backToSettings();
        return;
      }

      var scopeLabel = scope === 'world' ? 'Мир' : (scope === 'tr' ? 'Турецкое' : (scope === 'kr' ? 'Корейское' : (scope === 'in' ? 'Индийское' : (scope === 'anime' ? 'Аниме' : (scope === 'shows' ? 'ТВ-шоу' : 'Наше кино')))));
      var total = items.length;
      Lampa.Select.show({
        title: 'Порядок рядов: ' + scopeLabel,
        _ru_custom_select: true,
        items: items,
        onSelect: function (item) {
          openRowMoveActions(scope, item.rowId, item.rowTitle, item.pos, total, null);
        },
        onBack: backToSettings
      });
    } catch (e) {
      logWarn('openRowOrderSelect', e);
      backToSettings();
    }
  }

  function resetAllSettings() {
    try {
      suppressSyncHooks = true;
      try {
        clearBoolCache();
        Lampa.Storage.set(PLUGIN_ID + '_start_mode', 'ask');
        Lampa.Storage.set(PLUGIN_ID + '_start_timer_sec', '5');
        Lampa.Storage.set(PLUGIN_ID + '_best_position', 'default');
        setBest12mEnabled(false);
        setBool('world_first', false);
        setBool('series_first', false);
        setBool('kids_mode', false);
        setBool('show_watching_now', true);
        setBool('show_favorites_now', true);
        setFavoritesSort('added');
        setBool('auto_unfav_on_watched', false);
        setBool('auto_watch_new_seasons', true);
        setBool('hide_watched', true);
        setBool('hide_duplicates', false);
        setBool('exclude_anime', true);
        setBool('auto_torrent_timer', true);
        saveCustomComboRowIds(DEFAULT_COMBO_ROWS.slice());
        setLastModalMode('ru');
        currentMode = 'ru';

        var allBlocks = getAllBlocksFlat();
        for (var i = 0; i < allBlocks.length; i++) {
          var b = allBlocks[i];
          setBool('block_' + b.id, true);
          for (var j = 0; j < b.rows.length; j++) {
            setBool('row_' + b.rows[j].id, true);
          }
        }
        saveMainOrder('ru', null);
        saveMainOrder('world', null);
        saveMainOrder('tr', null);
        saveMainOrder('kr', null);
        saveMainOrder('anime', null);
        saveMainOrder('shows', null);
      } finally {
        suppressSyncHooks = false;
      }
      responseCache = {};
      responseCacheOrder = [];
      gridPageCursor = {};
      startModeDirty = false;
      settingsDirty = true;
      notifySettingChanged('reset');

      noty('Настройки и порядок рядов сброшены');
      if (Lampa.Settings && typeof Lampa.Settings.update === 'function') Lampa.Settings.update();
    } catch (e) {
      logWarn('resetAllSettings', e);
    }
  }

// === MODULE: 05_sync_timeline.js — Синхронизация с Synology, кэш file_view, прогресс и автозапуск серий ===
  // =========================================================================
  // АККАУНТЫ И ТИХАЯ ЛОКАЛЬНО-ПЕРВАЯ СИНХРОНИЗАЦИЯ С СЕРВЕРОМ (v57)
  // =========================================================================
  var ACCOUNT_COLORS = [
    { name: '🟡 Золотой', hex: '#f5c518' },
    { name: '🟠 Янтарный', hex: '#f59e0b' },
    { name: '🍊 Оранжевый', hex: '#f97316' },
    { name: '🔴 Рубиновый', hex: '#ef4444' },
    { name: '🪸 Коралловый', hex: '#fb7185' },
    { name: '🌺 Малиновый', hex: '#ec4899' },
    { name: '🟣 Фиолетовый', hex: '#a78bfa' },
    { name: '🌌 Индиго', hex: '#818cf8' },
    { name: '🔵 Синий', hex: '#3b82f6' },
    { name: '🩵 Голубой', hex: '#38bdf8' },
    { name: '🧊 Бирюзовый', hex: '#2dd4bf' },
    { name: '🟢 Изумрудный', hex: '#46d369' },
    { name: '🍏 Лаймовый', hex: '#a3e635' },
    { name: '⚪ Белый', hex: '#ffffff' }
  ];
  var TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  var syncPushTimer = null;
  var syncInProgress = false;
  var startupSyncPending = false;
  var syncLastStatus = 'local'; // 'local' | 'ok' | 'syncing' | 'offline' | 'auth_error'

  function getTorsherLampIconSvg(accentColor) {
    var col = accentColor || '#f5c518';
    return (
      '<svg viewBox="0 0 24 24" fill="none">' +
        '<path d="M7 3.2h10l2.4 7.3H4.6L7 3.2z" fill="' + col + '" fill-opacity="0.22" stroke="' + col + '" stroke-width="1.9" stroke-linejoin="round"/>' +
        '<path d="M12 10.5v9.8" stroke="' + col + '" stroke-width="2" stroke-linecap="round"/>' +
        '<path d="M7.5 20.8h9" stroke="' + col + '" stroke-width="2.1" stroke-linecap="round"/>' +
      '</svg>'
    );
  }

  function getTorsherAccountIconSvg(accentColor) {
    var col = accentColor || 'currentColor';
    return (
      '<svg viewBox="0 0 24 24" fill="none">' +
        // Абажур торшера на голове
        '<path d="M7.2 2.8h9.6L19 9.2H5L7.2 2.8z" fill="none" stroke="' + col + '" stroke-width="1.9" stroke-linejoin="round"/>' +
        // Голова под абажуром
        '<path d="M9.4 9.5a2.6 2.6 0 0 0 5.2 0" fill="none" stroke="' + col + '" stroke-width="1.7" stroke-linecap="round"/>' +
        // Плечи человечка
        '<path d="M5.2 20.6c0-3.4 3-5.6 6.8-5.6s6.8 2.2 6.8 5.6" fill="none" stroke="' + col + '" stroke-width="1.9" stroke-linecap="round"/>' +
      '</svg>'
    );
  }

  function normalizeServerUrl(url) {
    return String(url || '').trim().replace(/\/+$/, '');
  }

  function getSyncDefaultServer() {
    try {
      return normalizeServerUrl(Lampa.Storage.get(PLUGIN_ID + '_sync_server', ''));
    } catch (e) {
      return '';
    }
  }

  function setSyncDefaultServer(url) {
    try {
      Lampa.Storage.set(PLUGIN_ID + '_sync_server', normalizeServerUrl(url));
    } catch (e) {}
  }

  function getSettingsUpdatedAt() {
    try {
      var n = parseInt(Lampa.Storage.get(PLUGIN_ID + '_settings_updated_at', '0'), 10);
      return isNaN(n) ? 0 : n;
    } catch (e) {
      return 0;
    }
  }

  function markSettingsUpdated() {
    try {
      Lampa.Storage.set(PLUGIN_ID + '_settings_updated_at', String(Date.now()));
    } catch (e) {}
  }

  function getAccountsList() {
    try {
      var raw = Lampa.Storage.get(PLUGIN_ID + '_accounts', null);
      if (typeof raw === 'string') raw = JSON.parse(raw);
      if (Array.isArray(raw) && raw.length) return raw;
    } catch (e) {}
    return [];
  }

  function saveAccountsList(list) {
    try {
      Lampa.Storage.set(PLUGIN_ID + '_accounts', Array.isArray(list) ? list : []);
    } catch (e) {}
  }

  function cleanupGhostDefaultAccount(list) {
    try {
      if (!Array.isArray(list) || list.length < 2) return list;
      var hasOtherReal = false;
      var ghostIdx = -1;
      for (var i = 0; i < list.length; i++) {
        var a = list[i];
        if (!a) continue;
        if (
          a.id === 'acc_default' &&
          !a.key &&
          !a.token &&
          !a.isKids &&
          !a.lastSyncAt &&
          (!a.name || a.name === 'Основной')
        ) {
          var snap = null;
          try { snap = loadProfileLocalSnapshot('acc_default'); } catch (eSn) {}
          var hasItems = !!(snap && ((snap.watching_list && snap.watching_list.length) || (snap.favorites_list && snap.favorites_list.length) || (snap.watched_list && snap.watched_list.length)));
          if (!hasItems) ghostIdx = i;
        } else {
          hasOtherReal = true;
        }
      }
      if (ghostIdx !== -1 && hasOtherReal) {
        var cleaned = list.filter(function (_, idx) { return idx !== ghostIdx; });
        saveAccountsList(cleaned);
        try {
          var curAct = String(Lampa.Storage.get(PLUGIN_ID + '_active_account', '') || '');
          if (!curAct || curAct === 'acc_default') {
            Lampa.Storage.set(PLUGIN_ID + '_active_account', cleaned[0].id);
          }
        } catch (eAct) {}
        return cleaned;
      }
    } catch (eCl) {}
    return list;
  }

  function ensureDefaultAccount() {
    var list = cleanupGhostDefaultAccount(getAccountsList());
    if (!list.length) {
      var defAcc = {
        id: 'acc_default',
        name: 'Основной',
        server: '',
        key: '',
        color: '#f5c518',
        lastSyncAt: 0,
        lastSyncStatus: 'local',
        dirty: false
      };
      list = [defAcc];
      saveAccountsList(list);
      try { Lampa.Storage.set(PLUGIN_ID + '_active_account', defAcc.id); } catch (e) {}
      return defAcc;
    }
    var activeId = '';
    try { activeId = String(Lampa.Storage.get(PLUGIN_ID + '_active_account', '') || ''); } catch (e) {}
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === activeId) return list[i];
    }
    try { Lampa.Storage.set(PLUGIN_ID + '_active_account', list[0].id); } catch (e) {}
    return list[0];
  }

  function getActiveAccount() {
    return ensureDefaultAccount();
  }

  function getAccountById(accId) {
    var list = getAccountsList();
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === accId) return list[i];
    }
    return null;
  }

  function updateAccountRecord(accId, patch) {
    var list = getAccountsList();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === accId) {
        for (var k in patch) {
          if (Object.prototype.hasOwnProperty.call(patch, k)) list[i][k] = patch[k];
        }
        saveAccountsList(list);
        return list[i];
      }
    }
    return null;
  }

  function getEffectiveServerUrl(acc) {
    var s = acc && acc.server ? normalizeServerUrl(acc.server) : '';
    return s || getSyncDefaultServer();
  }

  function getTombstones() {
    var empty = { watching_list: {}, favorites_list: {}, watched_list: {}, hidden_list: {} };
    try {
      var raw = Lampa.Storage.get(PLUGIN_ID + '_tombstones', null);
      if (typeof raw === 'string') raw = JSON.parse(raw);
      if (raw && typeof raw === 'object') {
        return {
          watching_list: raw.watching_list && typeof raw.watching_list === 'object' ? raw.watching_list : {},
          favorites_list: raw.favorites_list && typeof raw.favorites_list === 'object' ? raw.favorites_list : {},
          watched_list: raw.watched_list && typeof raw.watched_list === 'object' ? raw.watched_list : {},
          hidden_list: raw.hidden_list && typeof raw.hidden_list === 'object' ? raw.hidden_list : {}
        };
      }
    } catch (e) {}
    return empty;
  }

  function saveTombstones(ts) {
    try {
      Lampa.Storage.set(PLUGIN_ID + '_tombstones', pruneTombstones(ts));
    } catch (e) {}
  }

  function pruneTombstones(ts) {
    var cutoff = Date.now() - TOMBSTONE_TTL_MS;
    var out = { watching_list: {}, favorites_list: {}, watched_list: {}, hidden_list: {} };
    ['watching_list', 'favorites_list', 'watched_list', 'hidden_list'].forEach(function (lk) {
      var src = ts && ts[lk] && typeof ts[lk] === 'object' ? ts[lk] : {};
      for (var k in src) {
        if (Object.prototype.hasOwnProperty.call(src, k)) {
          var v = Number(src[k]) || 0;
          if (v >= cutoff) out[lk][k] = v;
        }
      }
    });
    return out;
  }

  function recordCardTombstone(listKey, cardKey) {
    if (!cardKey) return;
    if (listKey !== 'watching_list' && listKey !== 'favorites_list' && listKey !== 'watched_list' && listKey !== 'hidden_list') return;
    var ts = getTombstones();
    ts[listKey][cardKey] = Date.now();
    saveTombstones(ts);
  }

  function clearCardTombstone(listKey, cardKey) {
    if (!cardKey) return;
    if (listKey !== 'watching_list' && listKey !== 'favorites_list' && listKey !== 'watched_list' && listKey !== 'hidden_list') return;
    var ts = getTombstones();
    if (ts[listKey] && Object.prototype.hasOwnProperty.call(ts[listKey], cardKey)) {
      delete ts[listKey][cardKey];
      saveTombstones(ts);
    }
  }

  function buildCatalogObject() {
    try {
      var scopeTitles = {
        ru: 'Наше кино',
        world: 'Мир',
        tr: 'Турецкое',
        kr: 'Корейское',
        in: 'Индийское',
        anime: 'Аниме',
        shows: 'ТВ-шоу'
      };
      var scopes = {};
      ['ru', 'world', 'tr', 'kr', 'anime', 'shows'].forEach(function (sc) {
        var blocks = getBlocksForScope(sc) || [];
        var mainMap = getMainRowsMap(sc);
        scopes[sc] = {
          title: scopeTitles[sc] || sc,
          default_order: (mainMap && Array.isArray(mainMap.defaultOrder)) ? mainMap.defaultOrder.slice() : [],
          blocks: blocks.map(function (b) {
            var tag = getTagForBlock(sc, b);
            return {
              id: b.id,
              title: b.title,
              rows: (b.rows || []).map(function (r) {
                return {
                  id: r.id,
                  title: r.title,
                  labeledTitle: buildLabeledTitle(r.title, tag)
                };
              })
            };
          })
        };
      });
      var presets = (COMBO_PRESETS || []).map(function (p) {
        return {
          id: p.id,
          mode: p.mode,
          title: p.title,
          subtitle: p.subtitlePrefix || '',
          rows: Array.isArray(p.rows) ? p.rows.slice() : []
        };
      });
      return {
        ver: PLUGIN_VER,
        default_combo_rows: DEFAULT_COMBO_ROWS.slice(),
        combo_presets: presets,
        scopes: scopes
      };
    } catch (e) {
      return null;
    }
  }

  function isLocalHomePerDevice() {
    try {
      return getBool('local_home_per_device', false);
    } catch (e) {
      return false;
    }
  }

  function settingsDigest(s) {
    try {
      var copy = {};
      var srcObj = s || {};
      var skipHome = isLocalHomePerDevice();
      var keys = Object.keys(srcObj).sort();
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (skipHome && k === 'start_mode') continue;
        copy[k] = srcObj[k];
      }
      return JSON.stringify(copy);
    } catch (e) {
      return '';
    }
  }

  var MAX_SYNC_TIMELINE = 400;
  var lastSeenTimelineValues = {};

  function getTimelineTsMap() {
    try {
      var raw = Lampa.Storage.get(PLUGIN_ID + '_timeline_ts', {});
      if (typeof raw === 'string') raw = JSON.parse(raw);
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
    } catch (e) {}
    return {};
  }

  function saveTimelineTsMap(map) {
    try {
      Lampa.Storage.set(PLUGIN_ID + '_timeline_ts', map || {});
    } catch (e) {}
  }

  var fileViewCacheData = null;
  var fileViewCacheAt = 0;
  var fileViewRev = 1;
  var cardProgressCache = {};

  function invalidateFileViewCache() {
    fileViewCacheData = null;
    fileViewCacheAt = 0;
    fileViewRev += 1;
    cardProgressCache = {};
  }

  function readLampaFileView(forceFresh) {
    try {
      var now = Date.now();
      if (!forceFresh && fileViewCacheData && (now - fileViewCacheAt) < 1500) {
        return fileViewCacheData;
      }
      var raw = Lampa.Storage.get('file_view', {});
      if (typeof raw === 'string') raw = JSON.parse(raw);
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        fileViewCacheData = raw;
        fileViewCacheAt = now;
        return raw;
      }
    } catch (e) {}
    return {};
  }

  function captureLocalTimeline(markNewChanges, forceFresh) {
    var fv = readLampaFileView(!!forceFresh);
    var tsMap = getTimelineTsMap();
    var tsDirty = false;
    var anyChanged = false;
    var now = Date.now();
    var entries = [];
    var k;

    for (k in fv) {
      if (!Object.prototype.hasOwnProperty.call(fv, k)) continue;
      var v = fv[k];
      if (!v || typeof v !== 'object') continue;
      var time = Math.max(0, Math.round(Number(v.time) || 0));
      var duration = Math.max(0, Math.round(Number(v.duration) || 0));
      var percent = Math.max(0, Math.min(100, Math.round(Number(v.percent) || 0)));
      if (time <= 0 && percent <= 0) continue;

      var sig = time + ':' + duration + ':' + percent;
      if (lastSeenTimelineValues[k] && lastSeenTimelineValues[k] !== sig) {
        tsMap[k] = now;
        tsDirty = true;
        anyChanged = true;
      } else if (!tsMap[k]) {
        tsMap[k] = markNewChanges ? now : 1;
        tsDirty = true;
        if (markNewChanges && !lastSeenTimelineValues[k]) anyChanged = true;
      }
      lastSeenTimelineValues[k] = sig;
      entries.push({ k: k, time: time, duration: duration, percent: percent, _ts: Number(tsMap[k]) || 1 });
    }

    if (entries.length > MAX_SYNC_TIMELINE) {
      entries.sort(function (a, b) { return (b._ts - a._ts) || (b.percent - a.percent); });
      entries = entries.slice(0, MAX_SYNC_TIMELINE);
    }

    var out = {};
    var keptTs = {};
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      out[e.k] = { time: e.time, duration: e.duration, percent: e.percent, _ts: e._ts };
      keptTs[e.k] = e._ts;
    }
    if (tsDirty) saveTimelineTsMap(keptTs);
    if (anyChanged) timelineDataRev += 1;
    return { map: out, changed: anyChanged };
  }

  function syncTimelineIfChanged(reason, immediate) {
    try {
      var cap = captureLocalTimeline(true, true);
      if (cap.changed) {
        scheduleSyncPush(reason || 'timeline', immediate ? 300 : 1200);
      }
    } catch (e) {}
  }

  var RECENT_PROGRESS_WINDOW_MS = 72 * 60 * 60 * 1000; // 72 часа: больший прогресс не затирается меньшим с другого устройства

  function mergeTimelineMaps(localTl, remoteTl) {
    var out = {};
    function ingest(src) {
      if (!src || typeof src !== 'object' || Array.isArray(src)) return;
      for (var k in src) {
        if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
        var v = src[k];
        if (!v || typeof v !== 'object') continue;
        var time = Math.max(0, Math.round(Number(v.time) || 0));
        var duration = Math.max(0, Math.round(Number(v.duration) || 0));
        var percent = Math.max(0, Math.min(100, Math.round(Number(v.percent) || 0)));
        var ts = Math.max(0, Number(v._ts) || 0);
        if (time <= 0 && percent <= 0) continue;
        var prev = out[k];
        if (!prev) {
          out[k] = { time: time, duration: duration, percent: percent, _ts: ts };
        } else {
          var curAhead = (percent > prev.percent) || (percent === prev.percent && time > prev.time);
          var prevAhead = (prev.percent > percent) || (prev.percent === percent && prev.time > time);
          var tsDiff = Math.abs(ts - prev._ts);
          var maxTs = Math.max(ts, prev._ts);
          if (curAhead) {
            if (ts >= prev._ts || tsDiff <= RECENT_PROGRESS_WINDOW_MS) {
              out[k] = { time: time, duration: duration || prev.duration, percent: percent, _ts: maxTs };
            }
          } else if (prevAhead) {
            if (ts > prev._ts && tsDiff > RECENT_PROGRESS_WINDOW_MS) {
              out[k] = { time: time, duration: duration, percent: percent, _ts: ts };
            } else {
              out[k] = { time: prev.time, duration: prev.duration, percent: prev.percent, _ts: maxTs };
            }
          } else if (ts > prev._ts) {
            out[k] = { time: time, duration: duration || prev.duration, percent: percent, _ts: ts };
          }
        }
      }
    }
    ingest(localTl);
    ingest(remoteTl);
    var keys = Object.keys(out);
    if (keys.length <= MAX_SYNC_TIMELINE) return out;
    keys.sort(function (a, b) { return (out[b]._ts - out[a]._ts) || (out[b].percent - out[a].percent); });
    var trimmed = {};
    for (var i = 0; i < MAX_SYNC_TIMELINE; i++) trimmed[keys[i]] = out[keys[i]];
    return trimmed;
  }

  function applyTimelineToLampa(mergedTl) {
    if (!mergedTl || typeof mergedTl !== 'object') return;
    try {
      var fv = readLampaFileView(true);
      var tsMap = getTimelineTsMap();
      var fvChanged = false;
      var tsChanged = false;
      for (var k in mergedTl) {
        if (!Object.prototype.hasOwnProperty.call(mergedTl, k)) continue;
        var inc = mergedTl[k];
        if (!inc || typeof inc !== 'object') continue;
        var cur = fv[k];
        var curTs = Number(tsMap[k]) || 0;
        var incTs = Number(inc._ts) || 0;
        var curPct = cur ? (Number(cur.percent) || 0) : 0;
        var curTime = cur ? (Number(cur.time) || 0) : 0;
        var incPct = Number(inc.percent) || 0;
        var incTime = Number(inc.time) || 0;
        var incAhead = (incPct > curPct) || (incPct === curPct && incTime > curTime);
        var curAhead = (curPct > incPct) || (curPct === incPct && curTime > incTime);
        var tsDiff = Math.abs(incTs - curTs);
        var needApply = !cur
          || (incAhead && (incTs >= curTs || tsDiff <= RECENT_PROGRESS_WINDOW_MS))
          || (curAhead && incTs > curTs && tsDiff > RECENT_PROGRESS_WINDOW_MS)
          || (!incAhead && !curAhead && incTs > curTs);
        if (needApply) {
          var nextObj = Object.assign({}, cur || {}, {
            hash: k,
            time: Math.max(0, Math.round(incTime)),
            duration: Math.max(0, Math.round(Number(inc.duration) || 0)),
            percent: Math.max(0, Math.min(100, Math.round(incPct)))
          });
          if (!cur || cur.time !== nextObj.time || cur.percent !== nextObj.percent || cur.duration !== nextObj.duration) {
            fv[k] = nextObj;
            fvChanged = true;
          }
          lastSeenTimelineValues[k] = nextObj.time + ':' + nextObj.duration + ':' + nextObj.percent;
          if (incTs > curTs) {
            tsMap[k] = incTs;
            tsChanged = true;
          }
        }
      }
      if (fvChanged) {
        Lampa.Storage.set('file_view', fv);
        invalidateFileViewCache();
        timelineDataRev += 1;
        if (window.Lampa && Lampa.Timeline && typeof Lampa.Timeline.read === 'function') {
          try { Lampa.Timeline.read(); } catch (e) {}
        }
      }
      if (tsChanged) saveTimelineTsMap(tsMap);
    } catch (e) {
      logWarn('applyTimelineToLampa', e);
    }
  }

  function buildSyncSnapshot(opts) {
    var base = buildBackupObject();
    // lite_mode всегда локален для устройства; start_mode синхронизируется по умолчанию (если не включена опция local_home_per_device)
    if (base.settings) {
      if (isLocalHomePerDevice()) delete base.settings.start_mode;
      delete base.settings.lite_mode;
    }
    base.updatedAt = Date.now();
    // КРИТИЧНО: если на этом устройстве настройки не менялись вручную (0), НЕ подставляем Date.now(),
    // иначе свежеоткрытое устройство всегда «перебивает» настройки с сервера!
    base.settingsUpdatedAt = getSettingsUpdatedAt() || 0;
    base.tombstones = pruneTombstones(getTombstones());
    base.timeline = captureLocalTimeline(false).map;
    base.tv_updates = getTvUpdatesMap();
    if (typeof getCardProgressMap === 'function') base.card_progress = getCardProgressMap();
    if (!opts || opts.includeCatalog !== false) {
      var cat = buildCatalogObject();
      if (cat) base.catalog = cat;
    }
    return base;
  }

  function getCardTimestamp(card) {
    if (!card || typeof card !== 'object') return 0;
    return Number(card._updatedAt || card._addedAt || card.added_at || 0) || 0;
  }

  function mergeCardListsWithTombstones(localArr, remoteArr, localTombs, remoteTombs) {
    var mergedTombs = {};
    var k;
    for (k in (localTombs || {})) {
      if (Object.prototype.hasOwnProperty.call(localTombs, k)) mergedTombs[k] = Number(localTombs[k]) || 0;
    }
    for (k in (remoteTombs || {})) {
      if (Object.prototype.hasOwnProperty.call(remoteTombs, k)) {
        var rv = Number(remoteTombs[k]) || 0;
        if (!mergedTombs[k] || rv > mergedTombs[k]) mergedTombs[k] = rv;
      }
    }

    var map = {};
    var order = [];

    function ingest(arr) {
      if (!Array.isArray(arr)) return;
      for (var i = 0; i < arr.length; i++) {
        var it = arr[i];
        var ck = getCardKey(it);
        if (!ck) continue;
        var ts = getCardTimestamp(it);
        if (!map[ck]) {
          map[ck] = { card: it, ts: ts };
          order.push(ck);
        } else if (ts > map[ck].ts) {
          map[ck] = { card: it, ts: ts };
        }
      }
    }

    ingest(localArr);
    ingest(remoteArr);

    var result = [];
    for (var j = 0; j < order.length; j++) {
      var key = order[j];
      var entry = map[key];
      var delAt = mergedTombs[key] || 0;
      if (delAt > 0 && delAt >= entry.ts) {
        continue; // Карточка была удалена позже последнего добавления
      }
      result.push(entry.card);
    }

    result.sort(function (a, b) {
      return getCardTimestamp(b) - getCardTimestamp(a);
    });

    return { list: result, tombstones: mergedTombs };
  }

  function mergeProfileSnapshots(localSnap, remoteSnap) {
    if (!remoteSnap || typeof remoteSnap !== 'object') return localSnap;
    var localSettingsTs = Number(localSnap.settingsUpdatedAt || 0) || 0;
    var remoteSettingsTs = Number(remoteSnap.settingsUpdatedAt || remoteSnap.ts || 0) || 0;
    var winSettings = remoteSettingsTs > localSettingsTs && remoteSnap.settings
      ? Object.assign({}, remoteSnap.settings)
      : Object.assign({}, localSnap.settings || {});
    if (isLocalHomePerDevice() && localSnap.settings && localSnap.settings.start_mode) {
      winSettings.start_mode = localSnap.settings.start_mode;
    }
    var winSettingsTs = Math.max(localSettingsTs, remoteSettingsTs);

    var lt = localSnap.tombstones || {};
    var rt = remoteSnap.tombstones || {};

    var mWatching = mergeCardListsWithTombstones(localSnap.watching_list, remoteSnap.watching_list, lt.watching_list, rt.watching_list);
    var mFavorites = mergeCardListsWithTombstones(localSnap.favorites_list, remoteSnap.favorites_list, lt.favorites_list, rt.favorites_list);
    var mWatched = mergeCardListsWithTombstones(localSnap.watched_list, remoteSnap.watched_list, lt.watched_list, rt.watched_list);
    var mHidden = mergeCardListsWithTombstones(localSnap.hidden_list, remoteSnap.hidden_list, lt.hidden_list, rt.hidden_list);
    var mTimeline = mergeTimelineMaps(localSnap.timeline, remoteSnap.timeline);
    var mCardProgress = (typeof mergeCardProgressMaps === 'function') ? mergeCardProgressMaps(localSnap.card_progress, remoteSnap.card_progress) : (localSnap.card_progress || remoteSnap.card_progress || {});

    return {
      plugin: 'torsher',
      ver: PLUGIN_VER,
      ts: Date.now(),
      updatedAt: Math.max(Number(localSnap.updatedAt || 0), Number(remoteSnap.updatedAt || 0), Date.now()),
      settingsUpdatedAt: winSettingsTs,
      settings: winSettings,
      watching_list: mWatching.list,
      favorites_list: mFavorites.list,
      watched_list: mWatched.list,
      hidden_list: mHidden.list,
      timeline: mTimeline,
      card_progress: mCardProgress,
      tombstones: pruneTombstones({
        watching_list: mWatching.tombstones,
        favorites_list: mFavorites.tombstones,
        watched_list: mWatched.tombstones,
        hidden_list: mHidden.tombstones
      }),
      catalog: localSnap.catalog || remoteSnap.catalog || null
    };
  }

  function snapshotDigest(snap) {
    try {
      var sCopy = {};
      var src = snap.settings || {};
      var skipHomeSnap = isLocalHomePerDevice();
      for (var k in src) {
        if (Object.prototype.hasOwnProperty.call(src, k) && (!skipHomeSnap || k !== 'start_mode')) {
          sCopy[k] = src[k];
        }
      }
      var tlObj = snap.timeline && typeof snap.timeline === 'object' ? snap.timeline : {};
      var tlKeys = Object.keys(tlObj).sort();
      var tlDig = [];
      for (var ti = 0; ti < tlKeys.length; ti++) {
        var tk = tlKeys[ti];
        var tv = tlObj[tk];
        if (tv) tlDig.push(tk + ':' + (Number(tv.time) || 0) + ':' + (Number(tv.percent) || 0));
      }
      return JSON.stringify({
        s: sCopy,
        w: (snap.watching_list || []).map(function (c) {
          var th = c && c._ru_torrent ? (c._ru_torrent.Hash || c._ru_torrent.MagnetUri || '') : '';
          return getCardKey(c) + (th ? '|' + th : '');
        }),
        f: (snap.favorites_list || []).map(getCardKey),
        d: (snap.watched_list || []).map(getCardKey),
        h: (snap.hidden_list || []).map(getCardKey),
        t: tlDig
      });
    } catch (e) {
      return '';
    }
  }

  function listsDigest(snap) {
    try {
      if (!snap || typeof snap !== 'object') return '';
      return JSON.stringify({
        w: (snap.watching_list || []).map(getCardKey),
        f: (snap.favorites_list || []).map(getCardKey),
        d: (snap.watched_list || []).map(getCardKey),
        h: (snap.hidden_list || []).map(getCardKey)
      });
    } catch (e) {
      return '';
    }
  }

  function timelineDigest(snap) {
    try {
      var tlObj = snap && snap.timeline && typeof snap.timeline === 'object' ? snap.timeline : {};
      var tlKeys = Object.keys(tlObj).sort();
      var out = [];
      for (var i = 0; i < tlKeys.length; i++) {
        var tk = tlKeys[i];
        var tv = tlObj[tk];
        if (tv) out.push(tk + ':' + (Number(tv.time) || 0) + ':' + (Number(tv.percent) || 0));
      }
      return out.join('|');
    } catch (e) {
      return '';
    }
  }

  function applySnapshotToLive(snap) {
    if (!snap || typeof snap !== 'object') return;
    suppressSyncHooks = true;
    try {
      applyBackupObject(snap, { silentSync: true });
      if (snap.tombstones) saveTombstones(snap.tombstones);
      if (snap.timeline) applyTimelineToLampa(snap.timeline);
      if (snap.card_progress && typeof saveCardProgressMap === 'function' && typeof mergeCardProgressMaps === 'function') {
        saveCardProgressMap(mergeCardProgressMaps(getCardProgressMap(), snap.card_progress));
      }
      if (snap.settingsUpdatedAt) {
        try { Lampa.Storage.set(PLUGIN_ID + '_settings_updated_at', String(snap.settingsUpdatedAt)); } catch (e) {}
      }
      watchedStore.invalidate();
      watchingStore.invalidate();
      favoritesStore.invalidate();
      hiddenStore.invalidate();
      clearBoolCache();
    } catch (e) {
      logWarn('applySnapshotToLive', e);
    } finally {
      suppressSyncHooks = false;
    }
  }

  function saveActiveProfileLocalSnapshot() {
    try {
      var acc = getActiveAccount();
      if (!acc) return;
      var snap = buildSyncSnapshot();
      Lampa.Storage.set(PLUGIN_ID + '_snap_' + acc.id, snap);
    } catch (e) {}
  }

  function loadProfileLocalSnapshot(accId) {
    try {
      var raw = Lampa.Storage.get(PLUGIN_ID + '_snap_' + accId, null);
      if (typeof raw === 'string') raw = JSON.parse(raw);
      if (raw && typeof raw === 'object') return raw;
    } catch (e) {}
    return null;
  }

  function switchAccount(accId, opts) {
    try {
    opts = opts || {};
    var list = getAccountsList();
    var target = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === accId) { target = list[i]; break; }
    }
    if (!target) return false;
    if (!opts.skipPinCheck && !target.isKids && typeof isAccountProtectedByPin === 'function' && isAccountProtectedByPin(target)) {
      requireParentPinIfNeeded('enter_profile', target, function () {
        switchAccount(accId, Object.assign({}, opts, { skipPinCheck: true }));
      });
      return false;
    }
    if (typeof resetFriendsStateOnSwitch === 'function') resetFriendsStateOnSwitch();

    var prev = getActiveAccount();
    if (prev && prev.id === target.id && !opts.force) {
      updateHeaderAccountIcon();
      return true;
    }

    // 1. Сохраняем текущее состояние прежнего аккаунта
    if (prev) saveActiveProfileLocalSnapshot();

    // 2. Переключаем активный ID
    try { Lampa.Storage.set(PLUGIN_ID + '_active_account', target.id); } catch (e) {}

    // 3. Изолируем локальный file_view и загружаем снэпшот нового аккаунта
    try { Lampa.Storage.set('file_view', {}); } catch (eFvClr) {}
    var snap = loadProfileLocalSnapshot(target.id);
    if (snap) {
      applySnapshotToLive(snap);
    } else {
      suppressSyncHooks = true;
      try {
        setWatchingList([]);
        setFavoritesList([]);
        setWatchedList([]);
        setHiddenList([]);
        saveTombstones({ watching_list: {}, favorites_list: {}, watched_list: {}, hidden_list: {} });
        watchedStore.invalidate();
        watchingStore.invalidate();
        favoritesStore.invalidate();
        hiddenStore.invalidate();
      } finally {
        suppressSyncHooks = false;
      }
    }

    responseCache = {};
    try { if (typeof window.$ === 'function') $('body').toggleClass('ru-kids-profile', !!(target && target.isKids)); } catch (eKidsCls) {}
    updateHeaderAccountIcon();
    if (typeof scheduleMenuBadgeUpdate === 'function') scheduleMenuBadgeUpdate();

    if (!opts.skipSync) {
      syncAllAccounts({ reason: 'switch', manual: false });
    }
    if (typeof refreshFriendsAndRecs === 'function') refreshFriendsAndRecs({ force: true, allowPopup: false });
    if (typeof updateHeaderFriendsBadge === 'function') updateHeaderFriendsBadge();
    if (typeof maybeShowStartupRecsPopup === 'function') setTimeout(function () { maybeShowStartupRecsPopup(); }, 850);
    if (!opts.skipReload) {
      var m = getTargetStartMode();
      currentMode = m;
      reloadMain(m, false);
      setTimeout(addLeftMenuButtons, 200);
    }
    return true;
    } catch (eSw) {
      logWarn('switchAccount', eSw);
      return false;
    }
  }

  function httpJsonRequest(method, url, key, bodyObj, timeoutMs, cb) {
    try {
      var xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.timeout = timeoutMs || 4000;
      if (String(key || '').indexOf('tdt_') === 0) xhr.setRequestHeader('Authorization', 'Bearer ' + key);
      else xhr.setRequestHeader('X-Torsher-Key', key);
      if (bodyObj !== null && bodyObj !== undefined) {
        xhr.setRequestHeader('Content-Type', 'application/json');
      }
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        var parsed = null;
        try {
          if (xhr.responseText) parsed = JSON.parse(xhr.responseText);
        } catch (e) {}
        cb(null, xhr.status, parsed);
      };
      xhr.onerror = function () { cb(new Error('network'), 0, null); };
      xhr.ontimeout = function () { cb(new Error('timeout'), 0, null); };
      xhr.send(bodyObj !== null && bodyObj !== undefined ? JSON.stringify(bodyObj) : null);
    } catch (e) {
      cb(e, 0, null);
    }
  }

  function setSyncVisualStatus(status) {
    syncLastStatus = status;
    var acc = getActiveAccount();
    if (acc && status !== 'syncing') {
      updateAccountRecord(acc.id, {
        lastSyncStatus: status,
        lastSyncAt: status === 'ok' ? Date.now() : (acc.lastSyncAt || 0),
        dirty: status === 'ok' ? false : acc.dirty
      });
    }
    updateHeaderAccountIcon();
  }

  var lastSyncPullAt = 0;
  var syncPushTimerTargetAt = 0;

  function requestBackgroundPull(reason, minIntervalMs) {
    try {
      if (syncInProgress) return false;
      if (window.Lampa && Lampa.Player && typeof Lampa.Player.opened === 'function' && Lampa.Player.opened()) return false;
      var acc = getActiveAccount();
      if (!acc) return false;
      var server = getEffectiveServerUrl(acc);
      var key = String(acc.token || acc.key || '').trim();
      if (!server || !key) return false;
      var minMs = typeof minIntervalMs === 'number' ? minIntervalMs : 20000;
      if (Date.now() - lastSyncPullAt < minMs) return false;
      syncActiveAccount({ reason: reason || 'pull', manual: false });
      return true;
    } catch (e) {
      return false;
    }
  }

  function sendSyncPut(endpoint, key, merged, hasRemote, remoteData, onResult) {
    var payloadToSend = Object.assign({}, merged);
    var remoteCatVer = hasRemote && remoteData && remoteData.catalog ? remoteData.catalog.ver : '';
    if (hasRemote && remoteCatVer === PLUGIN_VER) {
      delete payloadToSend.catalog;
    } else if (!payloadToSend.catalog) {
      var freshCat = buildCatalogObject();
      if (freshCat) payloadToSend.catalog = freshCat;
    }
    httpJsonRequest('PUT', endpoint, key, payloadToSend, 4000, function (putErr, putStatus) {
      if (!putErr && putStatus >= 200 && putStatus < 300) onResult('ok');
      else if (putStatus === 401 || putStatus === 403) onResult('auth_error');
      else onResult('offline');
    });
  }

  function syncActiveAccount(opts) {
    opts = opts || {};
    var acc = getActiveAccount();
    if (!acc) return;

    var server = getEffectiveServerUrl(acc);
    var key = String(acc.token || acc.key || '').trim();
    if (!server || !key) {
      setSyncVisualStatus('local');
      if (opts.manual && Lampa.Noty) {
        Lampa.Noty.show('Торшер: укажите сервер и ключ в настройках синхронизации');
      }
      if (typeof opts._onDone === 'function') opts._onDone('local');
      return;
    }

    if (syncInProgress) { if (typeof opts._onDone === 'function') opts._onDone('busy'); return; }
    syncInProgress = true;
    setSyncVisualStatus('syncing');

    var endpoint = server + '/api/sync';
    var localSnap = buildSyncSnapshot();
    var localDig = snapshotDigest(localSnap);

    httpJsonRequest('GET', endpoint, key, null, 4000, function (err, status, remoteData) {
      if (err || status === 0 || status >= 500) {
        syncInProgress = false;
        setSyncVisualStatus('offline');
        if (opts.manual && Lampa.Noty) {
          Lampa.Noty.show('Торшер: нет связи с сервером (работает локальная копия)');
        }
        if (typeof opts._onDone === 'function') opts._onDone('offline');
        return;
      }

      if (status === 401 || status === 403) {
        syncInProgress = false;
        setSyncVisualStatus('auth_error');
        if (opts.manual && Lampa.Noty) {
          Lampa.Noty.show('Торшер: неверный ключ синхронизации');
        }
        if (typeof opts._onDone === 'function') opts._onDone('auth_error');
        return;
      }

      lastSyncPullAt = Date.now();
      var hasRemote = status === 200 && remoteData && typeof remoteData === 'object' && remoteData.plugin === 'torsher';
      var merged = hasRemote ? mergeProfileSnapshots(localSnap, remoteData) : localSnap;
      var mergedDig = snapshotDigest(merged);
      var remoteDig = hasRemote ? snapshotDigest(remoteData) : '';

      var settingsChangedRemotely = settingsDigest(merged.settings) !== settingsDigest(localSnap.settings);
      var listsChangedRemotely = listsDigest(merged) !== listsDigest(localSnap);
      var timelineChangedRemotely = timelineDigest(merged) !== timelineDigest(localSnap);
      if (mergedDig !== localDig) {
        applySnapshotToLive(merged);
        saveActiveProfileLocalSnapshot();
        if (typeof scheduleMenuBadgeUpdate === 'function') scheduleMenuBadgeUpdate();
        if (settingsChangedRemotely || listsChangedRemotely) {
          listDataRev += 1;
          if (timelineChangedRemotely) timelineDataRev += 1;
          try {
            var activeAct = getActiveAct();
            if (!isBlockingOverlayActive() && (!activeAct || activeAct.component === 'main')) {
              var onlyListsChanged = listsChangedRemotely && !settingsChangedRemotely;
              var userHasScrolledMain = false;
              try {
                if (typeof window.$ === 'function') {
                  var $sc = $('.activity--active .scroll__body').first();
                  if ($sc.length) {
                    var tr = String($sc.css('transform') || '');
                    var st = $sc[0] ? ($sc[0].scrollTop || 0) : 0;
                    if (st > 40 || (tr && tr !== 'none' && !/matrix\([^,]+,[^,]+,[^,]+,[^,]+,[^,]+,\s*0\)/.test(tr))) {
                      userHasScrolledMain = true;
                    }
                  }
                }
              } catch (eSc) {}

              if (onlyListsChanged || userHasScrolledMain) {
                // v0.99.51: Не сбрасываем скролл главной страницы при фоновой синхронизации списков
                // (обновляем значки на месте и помечаем ряд для пересчёта при следующем заходе).
                watchingRowDirty = true;
                if (settingsChangedRemotely) {
                  settingsDirty = true;
                  setTimeout(addLeftMenuButtons, 250);
                }
                if (typeof decorateVisibleCardBadges === 'function') {
                  setTimeout(function () { decorateVisibleCardBadges(false); }, 80);
                }
                if (typeof patchVisibleTimelineBadges === 'function') {
                  setTimeout(patchVisibleTimelineBadges, 120);
                }
              } else {
                settingsDirty = false;
                startModeDirty = false;
                watchingRowDirty = false;
                if (typeof stopDirtyHomeWatcher === 'function') stopDirtyHomeWatcher();
                var targetReloadMode = (settingsChangedRemotely && !isLocalHomePerDevice() && !(typeof isActiveProfileKids === 'function' && isActiveProfileKids()) && currentMode) ? currentMode : ((activeAct && activeAct.ru_mode) || currentMode);
                reloadMain(targetReloadMode, false);
                if (settingsChangedRemotely) setTimeout(addLeftMenuButtons, 250);
              }
            } else {
              watchingRowDirty = true;
              if (settingsChangedRemotely) settingsDirty = true;
              if (typeof ensureDirtyHomeWatcher === 'function') ensureDirtyHomeWatcher();
            }
          } catch (re) {}
        } else if (timelineChangedRemotely) {
          timelineDataRev += 1;
          if (typeof patchVisibleTimelineBadges === 'function') {
            setTimeout(patchVisibleTimelineBadges, 80);
          } else if (typeof decorateVisibleCardBadges === 'function') {
            setTimeout(function () { decorateVisibleCardBadges(false); }, 80);
          }
          if (typeof scheduleWatchingQualityPrefetch === 'function') {
            setTimeout(function () { scheduleWatchingQualityPrefetch(); }, 600);
          }
        }
      } else if (opts.manual && typeof patchVisibleTimelineBadges === 'function') {
        setTimeout(patchVisibleTimelineBadges, 80);
      }

      if (!hasRemote || mergedDig !== remoteDig || acc.dirty) {
        sendSyncPut(endpoint, key, merged, hasRemote, remoteData, function (resSt) {
          syncInProgress = false;
          setSyncVisualStatus(resSt);
          if (opts.manual) {
            noty(resSt === 'ok' ? 'Торшер: синхронизация выполнена'
              : (resSt === 'auth_error' ? 'Торшер: неверный ключ синхронизации' : 'Торшер: сервер недоступен'));
          }
          if (typeof opts._onDone === 'function') opts._onDone(resSt);
        });
      } else {
        syncInProgress = false;
        setSyncVisualStatus('ok');
        if (opts.manual && Lampa.Noty) Lampa.Noty.show('Торшер: данные актуальны');
        if (typeof opts._onDone === 'function') opts._onDone('ok');
      }
    });
  }

  function syncSingleAccountById(accId, opts, done) {
    opts = opts || {};
    var list = getAccountsList();
    var acc = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === accId) { acc = list[i]; break; }
    }
    if (!acc) { if (done) done('skip'); return; }

    var active = getActiveAccount();
    var isActive = !!(active && active.id === acc.id);
    if (isActive) {
      syncActiveAccount(Object.assign({}, opts, { _onDone: done }));
      return;
    }

    var server = getEffectiveServerUrl(acc);
    var key = String(acc.token || acc.key || '').trim();
    if (!server || !key) { if (done) done('local'); return; }

    var endpoint = server + '/api/sync';
    var localSnap = loadProfileLocalSnapshot(acc.id);
    var localDig = localSnap ? snapshotDigest(localSnap) : '';

    httpJsonRequest('GET', endpoint, key, null, 4000, function (err, status, remoteData) {
      if (err || status === 0 || status >= 500) {
        updateAccountRecord(acc.id, { lastSyncStatus: 'offline' });
        if (done) done('offline');
        return;
      }
      if (status === 401 || status === 403) {
        updateAccountRecord(acc.id, { lastSyncStatus: 'auth_error' });
        if (done) done('auth_error');
        return;
      }

      var hasRemote = status === 200 && remoteData && typeof remoteData === 'object' && remoteData.plugin === 'torsher';
      var merged = null;
      if (localSnap && hasRemote) merged = mergeProfileSnapshots(localSnap, remoteData);
      else if (hasRemote) merged = remoteData;
      else if (localSnap) merged = localSnap;

      if (!merged) {
        updateAccountRecord(acc.id, { lastSyncStatus: 'ok', lastSyncAt: Date.now(), dirty: false });
        if (done) done('ok');
        return;
      }

      var mergedDig = snapshotDigest(merged);
      var remoteDig = hasRemote ? snapshotDigest(remoteData) : '';
      if (mergedDig !== localDig) {
        try { Lampa.Storage.set(PLUGIN_ID + '_snap_' + acc.id, merged); } catch (e) {}
      }

      if (!hasRemote || mergedDig !== remoteDig || acc.dirty) {
        sendSyncPut(endpoint, key, merged, hasRemote, remoteData, function (resSt) {
          updateAccountRecord(acc.id, resSt === 'ok'
            ? { lastSyncStatus: 'ok', lastSyncAt: Date.now(), dirty: false }
            : { lastSyncStatus: resSt });
          if (done) done(resSt);
        });
      } else {
        updateAccountRecord(acc.id, { lastSyncStatus: 'ok', lastSyncAt: Date.now(), dirty: false });
        if (done) done('ok');
      }
    });
  }

  var allAccountsSyncRunning = false;

  function syncAllAccounts(opts) {
    opts = opts || {};
    if (allAccountsSyncRunning) return;
    var list = getAccountsList();
    var eligible = list.filter(function (a) {
      return !!(getEffectiveServerUrl(a) && String(a.token || a.key || '').trim());
    });
    if (!eligible.length) {
      if (opts.manual && Lampa.Noty) {
        Lampa.Noty.show('Торшер: укажите сервер и ключ в настройках синхронизации');
      }
      return;
    }

    allAccountsSyncRunning = true;
    var idx = 0;
    var okCount = 0;
    var errCount = 0;

    function next() {
      if (idx >= eligible.length) {
        allAccountsSyncRunning = false;
        updateHeaderAccountIcon();
        if (opts.manual && Lampa.Noty) {
          if (errCount === 0) Lampa.Noty.show('Торшер: синхронизировано аккаунтов: ' + okCount + '/' + eligible.length);
          else Lampa.Noty.show('Торшер: синхронизировано ' + okCount + '/' + eligible.length + ' (ошибок: ' + errCount + ')');
        }
        return;
      }
      var target = eligible[idx++];
      syncSingleAccountById(target.id, { reason: opts.reason || 'all', manual: false }, function (st) {
        if (st === 'ok') okCount += 1;
        else if (st === 'offline' || st === 'auth_error') errCount += 1;
        setTimeout(next, 150);
      });
    }

    next();
  }

  function flushDirtyAccountsKeepalive() {
    try {
      if (syncPushTimer) {
        clearTimeout(syncPushTimer);
        syncPushTimer = null;
        syncPushTimerTargetAt = 0;
      }
      var active = getActiveAccount();
      if (active) {
        var capFlush = captureLocalTimeline(true, true);
        if (capFlush && capFlush.changed) {
          updateAccountRecord(active.id, { dirty: true });
          active = getActiveAccount();
        }
        if (active && active.dirty) saveActiveProfileLocalSnapshot();
      }

      var list = getAccountsList();
      for (var i = 0; i < list.length; i++) {
        var acc = list[i];
        if (!acc || !acc.dirty) continue;
        var server = getEffectiveServerUrl(acc);
        var key = String(acc.token || acc.key || '').trim();
        if (!server || !key) continue;

        var snap = (active && active.id === acc.id)
          ? buildSyncSnapshot({ includeCatalog: false })
          : loadProfileLocalSnapshot(acc.id);
        if (!snap) continue;
        if (snap.catalog) {
          snap = Object.assign({}, snap);
          delete snap.catalog;
        }

        var url = server + '/api/sync/merge';
        var bodyStr = JSON.stringify(snap);

        if (typeof window.fetch === 'function' && bodyStr.length < 60000) {
          try {
            window.fetch(url, {
              method: 'POST',
              headers: String(key || '').indexOf('tdt_') === 0 ? { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key } : { 'Content-Type': 'application/json', 'X-Torsher-Key': key },
              body: bodyStr,
              keepalive: true
            }).catch(function () {});
          } catch (e) {}
        } else {
          httpJsonRequest('POST', url, key, snap, 2500, function () {});
        }
      }
    } catch (e) {}
  }

  function scheduleSyncPush(reason, delayMs) {
    if (suppressSyncHooks) return;
    try {
      var acc = getActiveAccount();
      if (!acc) return;
      saveActiveProfileLocalSnapshot();
      var server = getEffectiveServerUrl(acc);
      var key = String(acc.token || acc.key || '').trim();
      if (!server || !key) return;

      updateAccountRecord(acc.id, { dirty: true });
      var delay = (typeof delayMs === 'number' && delayMs >= 0) ? delayMs : 1200;
      var targetAt = Date.now() + delay;
      if (syncPushTimer && syncPushTimerTargetAt > 0 && syncPushTimerTargetAt <= targetAt) {
        return;
      }
      if (syncPushTimer) clearTimeout(syncPushTimer);
      syncPushTimerTargetAt = targetAt;
      syncPushTimer = setTimeout(function () {
        syncPushTimer = null;
        syncPushTimerTargetAt = 0;
        syncActiveAccount({ reason: reason || 'auto', manual: false });
      }, delay);
    } catch (e) {}
  }

  function formatSyncStatusLine(acc) {
    var server = getEffectiveServerUrl(acc);
    var key = String((acc && (acc.token || acc.key)) || '').trim();
    if (!server || !key) return 'Локальный профиль (без сервера)';
    var st = (acc && acc.lastSyncStatus) || syncLastStatus;
    if (st === 'syncing') return 'Синхронизация…';
    if (st === 'auth_error') return 'Ошибка ключа синхронизации';
    if (st === 'offline') return 'Офлайн (локальная копия)';
    if (st === 'ok' && acc && acc.lastSyncAt) {
      var mins = Math.max(0, Math.floor((Date.now() - acc.lastSyncAt) / 60000));
      return mins < 1 ? 'Синхронизировано только что' : ('Синхронизировано ' + mins + ' мин назад');
    }
    return 'Готов к синхронизации';
  }

  function getTvKeyboardMode() {
    try {
      var m = String(getStr('tv_keyboard_mode', '') || '').trim();
      if (m === 'off' || m === 'fields' || m === 'all') return m;
      return getBool('tv_keyboard_enabled', false) ? 'all' : 'off';
    } catch (e) {
      return 'off';
    }
  }

  function isTorsherTvKeyboardForFields() {
    var m = getTvKeyboardMode();
    return m === 'fields' || m === 'all';
  }

  function isTorsherTvKeyboardForSearch() {
    return getTvKeyboardMode() === 'all';
  }

  function isTorsherTvMode() {
    return isTorsherTvKeyboardForFields();
  }

  function setKeyboardOpenBodyGuard(isOpen) {
    try {
      if (document && document.body && document.body.classList) {
        if (isOpen) document.body.classList.add('ru-kb-open');
        else document.body.classList.remove('ru-kb-open');
      }
    } catch (eKbCls) {}
  }

  function installTorsherSearchKeyboardHook() {
    try {
      if (!window.Lampa || !Lampa.Search || typeof Lampa.Search.open !== 'function') return;
      if (Lampa.Search.open._ruTvKbHooked) return;
      var origSearchOpen = Lampa.Search.open;
      var wrappedSearchOpen = function (params) {
        try {
          var p = (params && typeof params === 'object') ? params : {};
          if (isTorsherTvKeyboardForSearch() && !p.input && !p._ru_from_tvkb && typeof openTorsherTvKeyboard === 'function') {
            openTorsherTvKeyboard('Поиск фильмов, сериалов и торрентов', '', function (q) {
              var cleanQ = String(q || '').trim();
              if (!cleanQ) return;
              origSearchOpen.call(Lampa.Search, Object.assign({}, p, { input: cleanQ, _ru_from_tvkb: true }));
            });
            return;
          }
        } catch (eHook) {}
        return origSearchOpen.apply(this, arguments);
      };
      wrappedSearchOpen._ruTvKbHooked = true;
      Lampa.Search.open = wrappedSearchOpen;
    } catch (e) {
      logWarn('installTorsherSearchKeyboardHook', e);
    }
  }

  function openNativeLampaInput(title, currentValue, onDone) {
    if (window.Lampa && Lampa.Input && typeof Lampa.Input.edit === 'function') {
      var prevCtrl = (Lampa.Controller && typeof Lampa.Controller.enabled === 'function' && Lampa.Controller.enabled())
        ? Lampa.Controller.enabled().name
        : 'content';
      var finished = false;
      var watchTimer = null;

      function finishGuard(restoreCtrl) {
        if (finished) return;
        finished = true;
        if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
        setKeyboardOpenBodyGuard(false);
        if (restoreCtrl && prevCtrl && prevCtrl !== 'input' && prevCtrl !== 'select') {
          try {
            if (Lampa.Controller && typeof Lampa.Controller.toggle === 'function') {
              Lampa.Controller.toggle(prevCtrl);
            }
          } catch (eRc) {}
        }
      }

      try { if (typeof closeSelectOnly === 'function') closeSelectOnly(); } catch (eCs) {}
      setKeyboardOpenBodyGuard(true);

      setTimeout(function () {
        try {
          Lampa.Input.edit({
            title: title,
            value: String(currentValue || ''),
            free: true,
            nosave: true
          }, function (newVal) {
            finishGuard(false);
            if (typeof newVal === 'string') onDone(newVal.trim());
          });

          function rescueInputFocus() {
            if (finished) return;
            try {
              if (Lampa.Controller && typeof Lampa.Controller.toggle === 'function') {
                var cur = (typeof Lampa.Controller.enabled === 'function' && Lampa.Controller.enabled()) ? Lampa.Controller.enabled().name : '';
                if (cur && cur !== 'input') Lampa.Controller.toggle('input');
              }
              if (typeof window.$ === 'function') {
                var $kbRoot = $('.simple-keyboard, .modal').last();
                if ($kbRoot.length && !$kbRoot.find('.focus').length) {
                  var $firstKey = $kbRoot.find('.hg-button, .selector').first();
                  if ($firstKey.length) {
                    $firstKey.addClass('focus');
                    if (Lampa.Controller && typeof Lampa.Controller.collectionFocus === 'function') {
                      Lampa.Controller.collectionFocus($firstKey[0], $kbRoot[0]);
                    }
                  }
                }
              }
            } catch (eResc) {}
          }
          setTimeout(rescueInputFocus, 90);
          setTimeout(rescueInputFocus, 260);

          var polls = 0;
          watchTimer = setInterval(function () {
            polls++;
            if (finished || polls > 120) { finishGuard(false); return; }
            try {
              var curN = (Lampa.Controller && typeof Lampa.Controller.enabled === 'function' && Lampa.Controller.enabled()) ? Lampa.Controller.enabled().name : '';
              var hasKbDom = typeof window.$ === 'function' && ($('.simple-keyboard').length > 0 || $('.modal .input').length > 0);
              if (polls >= 3 && curN !== 'input' && !hasKbDom) {
                finishGuard(true);
              }
            } catch (ePol) {}
          }, 250);
        } catch (eEd) {
          finishGuard(true);
        }
      }, 140);
    } else if (typeof window.prompt === 'function') {
      var v = window.prompt(title, String(currentValue || ''));
      if (v !== null) onDone(String(v).trim());
    }
  }

  function openTorsherTvKeyboard(title, currentValue, onDone) {
    if (typeof window.$ !== 'function') {
      openNativeLampaInput(title, currentValue, onDone);
      return;
    }
    $('.ru-tvkb-overlay').remove();
    var text = String(currentValue || '');
    var titleLow = String(title || '').toLowerCase();
    var isUrlLike = /сервер|https|url|адрес/.test(titleLow) || /^https?:///i.test(text);
    var isLatinLike = isUrlLike || /ключ|логин|код|key|login/.test(titleLow);
    var lang = isLatinLike ? 'en' : 'ru';
    var upper = /ключ|key/.test(titleLow);
    var prevCtrl = (window.Lampa && Lampa.Controller && typeof Lampa.Controller.enabled === 'function' && Lampa.Controller.enabled())
      ? Lampa.Controller.enabled().name
      : 'content';
    var curRow = 1;
    var curCol = 0;
    var closed = false;

    var QUICK_URL = ['https://', 'http://', ':8090', '.ru', '.com', '.net', '/', ':', '.', '-'];
    var QUICK_SYM = ['-', '_', '@', '.', '/', ':', '+', '(', ')', '!'];
    var ROWS_NUM = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
    var ROWS_EN = [
      ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
      ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', '.'],
      ['z', 'x', 'c', 'v', 'b', 'n', 'm', '-', '_', '@']
    ];
    var ROWS_RU = [
      ['й', 'ц', 'у', 'к', 'е', 'н', 'г', 'ш', 'щ', 'з', 'х'],
      ['ф', 'ы', 'в', 'а', 'п', 'р', 'о', 'л', 'д', 'ж', 'э'],
      ['я', 'ч', 'с', 'м', 'и', 'т', 'ь', 'б', 'ю', 'ё', '.']
    ];

    var $ov = $(
      '<div class="ru-tvkb-overlay">' +
        '<div class="ru-tvkb-box">' +
          '<div class="ru-tvkb-title"></div>' +
          '<div class="ru-tvkb-input"><span class="ru-tvkb-val"></span><span class="ru-tvkb-caret"></span></div>' +
          '<div class="ru-tvkb-grid"></div>' +
          '<div class="ru-tvkb-hint">Стрелки пульта — выбор · OK — ввод · Назад — отмена</div>' +
        '</div>' +
      '</div>'
    );
    $ov.find('.ru-tvkb-title').text(title || 'Ввод текста');
    setKeyboardOpenBodyGuard(true);
    $('body').append($ov);

    var gridModel = [];
    var rowEls = [];

    function updateInputDisplay() {
      $ov.find('.ru-tvkb-val').text(text);
    }

    function applyFocus() {
      $ov.find('.ru-tvkb-key.focus').removeClass('focus');
      if (curRow < 0) curRow = 0;
      if (curRow >= rowEls.length) curRow = rowEls.length - 1;
      var r = rowEls[curRow] || [];
      if (curCol < 0) curCol = 0;
      if (curCol >= r.length) curCol = r.length - 1;
      if (r[curCol]) $(r[curCol]).addClass('focus');
    }

    function renderGrid() {
      var $g = $ov.find('.ru-tvkb-grid').empty();
      var quick = isUrlLike ? QUICK_URL : QUICK_SYM;
      var letterRows = lang === 'en' ? ROWS_EN : ROWS_RU;
      gridModel = [
        quick.map(function (t) { return { label: t, insert: t, cls: 'ru-tvkb-key--quick' }; }),
        ROWS_NUM.map(function (t) { return { label: t, insert: t }; }),
        letterRows[0].map(function (ch) { var v = upper ? ch.toUpperCase() : ch; return { label: v, insert: v }; }),
        letterRows[1].map(function (ch) { var v = upper ? ch.toUpperCase() : ch; return { label: v, insert: v }; }),
        letterRows[2].map(function (ch) { var v = upper ? ch.toUpperCase() : ch; return { label: v, insert: v }; }),
        [
          { label: lang === 'en' ? 'РУС' : 'ENG', act: 'lang', cls: 'ru-tvkb-key--act' },
          { label: upper ? 'АА ✓' : 'Aa', act: 'shift', cls: 'ru-tvkb-key--act' },
          { label: 'Пробел', insert: ' ', cls: 'ru-tvkb-key--act' },
          { label: '⌫', act: 'bksp', cls: 'ru-tvkb-key--act' },
          { label: 'Очистить', act: 'clear', cls: 'ru-tvkb-key--act' },
          { label: '✓ Готово', act: 'done', cls: 'ru-tvkb-key--ok' },
          { label: 'Системная', act: 'native', cls: 'ru-tvkb-key--act' },
          { label: 'Отмена', act: 'cancel', cls: 'ru-tvkb-key--act' }
        ]
      ];
      rowEls = [];
      for (var r = 0; r < gridModel.length; r++) {
        var $row = $('<div class="ru-tvkb-row"></div>');
        var rArr = [];
        for (var c = 0; c < gridModel[r].length; c++) {
          (function (ri, ci, cell) {
            var $k = $('<div class="ru-tvkb-key' + (cell.cls ? (' ' + cell.cls) : '') + '"></div>').text(cell.label);
            $k.on('click', function (ev) {
              if (ev && ev.stopPropagation) ev.stopPropagation();
              curRow = ri;
              curCol = ci;
              applyFocus();
              pressCell(cell);
            });
            $row.append($k);
            rArr.push($k[0]);
          })(r, c, gridModel[r][c]);
        }
        $g.append($row);
        rowEls.push(rArr);
      }
      updateInputDisplay();
      applyFocus();
    }

    function cleanup(restoreCtrl) {
      if (closed) return;
      closed = true;
      try { $(document).off('keydown.ruTvKb'); } catch (eOff) {}
      setKeyboardOpenBodyGuard(false);
      try { $ov.remove(); } catch (eRm) {}
      if (restoreCtrl && window.Lampa && Lampa.Controller) {
        try { Lampa.Controller.toggle(prevCtrl || 'content'); } catch (eCt) {}
      }
    }

    function pressCell(cell) {
      if (!cell || closed) return;
      if (cell.act === 'lang') {
        lang = (lang === 'en') ? 'ru' : 'en';
        renderGrid();
      } else if (cell.act === 'shift') {
        upper = !upper;
        renderGrid();
      } else if (cell.act === 'bksp') {
        text = text.slice(0, -1);
        updateInputDisplay();
      } else if (cell.act === 'clear') {
        text = '';
        updateInputDisplay();
      } else if (cell.act === 'done') {
        var finalVal = text.trim();
        cleanup(true);
        setTimeout(function () {
          if (typeof onDone === 'function') onDone(finalVal);
        }, 40);
      } else if (cell.act === 'native') {
        var curSnap = text;
        cleanup(true);
        openNativeLampaInput(title, curSnap, onDone);
      } else if (cell.act === 'cancel') {
        cleanup(true);
      } else if (typeof cell.insert === 'string') {
        text += cell.insert;
        updateInputDisplay();
      }
    }

    // Поддержка физической USB/Bluetooth клавиатуры поверх экранной
    $(document).on('keydown.ruTvKb', function (ev) {
      if (closed || !ev) return;
      var key = ev.key || '';
      if (key === 'Backspace') {
        ev.preventDefault();
        text = text.slice(0, -1);
        updateInputDisplay();
      } else if (key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault();
        text += key;
        updateInputDisplay();
      }
    });

    renderGrid();

    if (window.Lampa && Lampa.Controller) {
      try {
        Lampa.Controller.add('ru_tv_kb', {
          toggle: function () { applyFocus(); },
          up: function () {
            var prevLen = (rowEls[curRow] || []).length || 1;
            curRow = (curRow - 1 + rowEls.length) % rowEls.length;
            var nextLen = (rowEls[curRow] || []).length || 1;
            curCol = Math.min(nextLen - 1, Math.round((curCol / Math.max(1, prevLen - 1)) * Math.max(0, nextLen - 1)));
            applyFocus();
          },
          down: function () {
            var prevLen = (rowEls[curRow] || []).length || 1;
            curRow = (curRow + 1) % rowEls.length;
            var nextLen = (rowEls[curRow] || []).length || 1;
            curCol = Math.min(nextLen - 1, Math.round((curCol / Math.max(1, prevLen - 1)) * Math.max(0, nextLen - 1)));
            applyFocus();
          },
          left: function () {
            var rLen = (rowEls[curRow] || []).length || 1;
            curCol = (curCol - 1 + rLen) % rLen;
            applyFocus();
          },
          right: function () {
            var rLen = (rowEls[curRow] || []).length || 1;
            curCol = (curCol + 1) % rLen;
            applyFocus();
          },
          enter: function () {
            var cell = gridModel[curRow] && gridModel[curRow][curCol];
            pressCell(cell);
          },
          back: function () {
            cleanup(true);
          }
        });
        Lampa.Controller.toggle('ru_tv_kb');
        setTimeout(function () {
          try { if (!closed && $('.ru-tvkb-overlay').length) Lampa.Controller.toggle('ru_tv_kb'); } catch (eRe) {}
        }, 120);
        setTimeout(function () {
          try { if (!closed && $('.ru-tvkb-overlay').length) Lampa.Controller.toggle('ru_tv_kb'); } catch (eRe2) {}
        }, 300);
      } catch (eKbCtrl) {}
    }
  }

  function promptTextValue(title, currentValue, onDone) {
    // Убираем любые оверлеи Торшера и закрываем Select, чтобы фокус пульта не перехватывался
    try {
      if (typeof closeSelectOnly === 'function') closeSelectOnly();
      if (typeof window.$ === 'function') {
        $('.ru-picker-overlay, .ru-pin-overlay, .ru-side-toast').remove();
      }
      if (typeof profilePickerOpen !== 'undefined') profilePickerOpen = false;
      if (typeof pinModalOpen !== 'undefined') pinModalOpen = false;
    } catch (eClrOv) {}
    // На Android TV / Smart TV открываем собственную D-pad клавиатуру Торшера (не исчезает при нажатии стрелок!)
    if (isTorsherTvMode() && typeof window.$ === 'function') {
      setTimeout(function () {
        openTorsherTvKeyboard(title, currentValue, onDone);
      }, 90);
      return;
    }
    openNativeLampaInput(title, currentValue, onDone);
  }

  function openEditAccountMenu(acc, _pinVerified) {
    if (!acc || !window.Lampa || !Lampa.Select) return;
    if (!_pinVerified && typeof hasAnyPinProtectedAccount === 'function' && hasAnyPinProtectedAccount()) {
      requireParentPinIfNeeded('edit_account', acc, function () { openEditAccountMenu(acc, true); });
      return;
    }
    var curKidsAv = null;
    if (acc.isKids && typeof KIDS_AVATARS !== 'undefined' && Array.isArray(KIDS_AVATARS)) {
      for (var ka = 0; ka < KIDS_AVATARS.length; ka++) {
        if (KIDS_AVATARS[ka].id === (acc.kidsAvatar || 'cat')) { curKidsAv = KIDS_AVATARS[ka]; break; }
      }
    }
    var items = [
      { title: 'Имя: ' + (acc.name || 'Без имени'), action: 'name' },
      ((acc.token || acc.key) ? { title: 'Логин для друзей: ' + (acc.login ? '@' + acc.login : 'не задан'), subtitle: 'Можно сменить — привязан к вашему ключу и ID', action: 'login' } : null),
      (acc.isKids ? { title: 'Аватар (животное): ' + (curKidsAv ? (curKidsAv.emoji + ' ' + curKidsAv.name) : '🐱 Котик'), subtitle: 'Выбрать питомца для детского профиля', action: 'kids_avatar' } : null),
      { title: acc.isKids ? '🎨 Цвет фона аватара' : '🎨 Цвет иконки', subtitle: acc.isKids ? 'Меняет цвет кружка за животным на всех устройствах' : 'Цвет иконки Торшера в шапке', action: 'color' },
      { title: (acc.isKids ? '🧸 Детский профиль и PIN (ВКЛ)' : '🧸 Детский профиль и PIN-код'), action: 'kids_pin' },
      { title: 'Ключ: ' + (acc.key ? ('••••' + String(acc.key).slice(-4)) : 'Не задан'), action: 'key' },
      { title: 'Сервер: ' + (acc.server || ('По умолчанию (' + (getSyncDefaultServer() || 'не задан') + ')')), action: 'server' }
    ];
    items = items.filter(Boolean);
    if (getAccountsList().length > 1) {
      items.push({ title: 'Удалить этот аккаунт', action: 'delete' });
    }
    Lampa.Select.show({
      title: 'Аккаунт: ' + acc.name,
      items: items,
      onSelect: function (a) {
        if (!a) return;
        if (a.action === 'name') {
          promptTextValue('Имя аккаунта', acc.name, function (val) {
            if (!val) return;
            updateAccountRecord(acc.id, { name: val });
            var freshAcc = getAccountById(acc.id) || acc;
            if (typeof pushProfileMetaToServer === 'function') pushProfileMetaToServer(freshAcc, { name: val });
            updateHeaderAccountIcon();
            openEditAccountMenu(freshAcc, true);
          });
        } else if (a.action === 'login' && typeof openChangeLoginFlow === 'function') {
          openChangeLoginFlow(acc, function () { openEditAccountMenu(getAccountById(acc.id) || acc, true); });
        } else if (a.action === 'key') {
          promptTextValue('Ключ синхронизации', acc.key || '', function (val) {
            updateAccountRecord(acc.id, { key: val, dirty: true });
            var freshAcc = getAccountById(acc.id) || acc;
            updateHeaderAccountIcon();
            if (val && getEffectiveServerUrl(freshAcc)) {
              syncAllAccounts({ reason: 'manual', manual: true });
            }
            openEditAccountMenu(freshAcc, true);
          });
        } else if (a.action === 'server') {
          promptTextValue('Сервер аккаунта (пусто = общий)', acc.server || '', function (val) {
            updateAccountRecord(acc.id, { server: normalizeServerUrl(val), dirty: true });
            var freshAcc = getAccountById(acc.id) || acc;
            updateHeaderAccountIcon();
            if (getEffectiveServerUrl(freshAcc) && (freshAcc.token || freshAcc.key)) {
              syncAllAccounts({ reason: 'manual', manual: true });
            }
            openEditAccountMenu(freshAcc, true);
          });
        } else if (a.action === 'kids_pin' && typeof openKidsAndPinSettingsMenu === 'function') {
          openKidsAndPinSettingsMenu(acc);
          return;
        } else if (a.action === 'kids_avatar' && typeof KIDS_AVATARS !== 'undefined' && Array.isArray(KIDS_AVATARS)) {
          Lampa.Select.show({
            title: 'Аватар для «' + acc.name + '»',
            items: KIDS_AVATARS.map(function (av) {
              return { title: av.emoji + ' ' + av.name, avId: av.id, selected: av.id === (acc.kidsAvatar || 'cat') };
            }),
            onSelect: function (av) {
              if (!av || !av.avId) return;
              updateAccountRecord(acc.id, { kidsAvatar: av.avId });
              if (typeof pushProfileMetaToServer === 'function') pushProfileMetaToServer(getAccountById(acc.id) || acc, { kidsAvatar: av.avId });
              updateHeaderAccountIcon();
              if (window.Lampa && Lampa.Noty) Lampa.Noty.show('Аватар обновлён: ' + av.title);
              openEditAccountMenu(getAccountById(acc.id) || getActiveAccount(), true);
            },
            onBack: function () { openEditAccountMenu(getAccountById(acc.id) || getActiveAccount(), true); }
          });
        } else if (a.action === 'color') {
          var isKidsAcc = !!acc.isKids;
          var palette = (isKidsAcc && typeof KIDS_COLORS !== 'undefined' && Array.isArray(KIDS_COLORS)) ? KIDS_COLORS : ACCOUNT_COLORS;
          var curHex = String((isKidsAcc ? (acc.kidsColor || acc.color) : acc.color) || '').toLowerCase();
          Lampa.Select.show({
            title: isKidsAcc ? ('Цвет фона аватара «' + acc.name + '»') : 'Цвет иконки аккаунта',
            items: palette.map(function (c) {
              return { title: c.name, hex: c.hex, selected: String(c.hex || '').toLowerCase() === curHex };
            }),
            onSelect: function (c) {
              if (!c || !c.hex) return;
              var patch = isKidsAcc ? { color: c.hex, kidsColor: c.hex } : { color: c.hex };
              updateAccountRecord(acc.id, patch);
              if (isKidsAcc && typeof pushProfileMetaToServer === 'function') {
                pushProfileMetaToServer(getAccountById(acc.id) || acc, { kidsColor: c.hex });
              }
              updateHeaderAccountIcon();
              if (window.Lampa && Lampa.Noty) Lampa.Noty.show('Цвет обновлён: ' + c.title);
              openEditAccountMenu(getAccountById(acc.id) || getActiveAccount(), true);
            },
            onBack: function () { openEditAccountMenu(getAccountById(acc.id) || getActiveAccount(), true); }
          });
        } else if (a.action === 'delete') {
          Lampa.Select.show({
            title: 'Удалить аккаунт «' + acc.name + '»?',
            items: [
              { title: 'Да, удалить локально', confirm: true },
              { title: 'Отмена', confirm: false }
            ],
            onSelect: function (c) {
              if (!c || !c.confirm) return;
              var rest = getAccountsList().filter(function (x) { return x.id !== acc.id; });
              saveAccountsList(rest);
              try { Lampa.Storage.set(PLUGIN_ID + '_snap_' + acc.id, null); } catch (e) {}
              if (rest.length) switchAccount(rest[0].id, { force: true });
              else ensureDefaultAccount();
            },
            onBack: function () { backToController('content'); }
          });
        }
      },
      onBack: function () { openAccountQuickMenu(); }
    });
  }

  function openAddAccountFlow(_pinVerified) {
    if (!_pinVerified && typeof hasAnyPinProtectedAccount === 'function' && hasAnyPinProtectedAccount()) {
      requireParentPinIfNeeded('add_account', null, function () { openAddAccountFlow(true); });
      return;
    }
    if (typeof openOnboardingWizard === 'function') {
      openOnboardingWizard({ mode: 'add_user' });
      return;
    }
    if (!window.Lampa || !Lampa.Select) return;
    Lampa.Select.show({
      title: 'Добавить профиль',
      _ru_custom_select: true,
      items: [
        { title: '🧸 Детский профиль (локально, без сервера)', subtitle: 'Быстрый мастер: имя, возраст, питомец и цвет', kind: 'local_kids' },
        { title: '👤 Взрослый профиль (локально или по ключу)', subtitle: 'Автономный профиль на этом устройстве', kind: 'local_adult' },
        { title: '🔑 Войти по ключу (с сервера)', subtitle: 'Ввести ключ вида TR-XXXX-XXXX и подтянуть профиль', kind: 'server_login' }
      ],
      onSelect: function (sel) {
        if (!sel) return;
        if (sel.kind === 'local_kids' && typeof openCreateLocalKidsWizard === 'function') {
          openCreateLocalKidsWizard();
        } else if (sel.kind === 'server_login') {
          var listS = getAccountsList();
          var colS = typeof pickDistinctProfileColor === 'function' ? pickDistinctProfileColor(listS, false) : ACCOUNT_COLORS[listS.length % ACCOUNT_COLORS.length].hex;
          var tempAcc = {
            id: 'acc_' + Date.now(),
            name: 'Новый профиль',
            server: '',
            key: '',
            color: colS,
            lastSyncAt: 0,
            lastSyncStatus: 'local',
            dirty: false
          };
          listS.push(tempAcc);
          saveAccountsList(listS);
          switchAccount(tempAcc.id, { force: true, skipPinCheck: true, skipReload: true });
          if (typeof openLoginByKeyFlow === 'function') openLoginByKeyFlow(tempAcc);
        } else {
          promptTextValue('Имя нового профиля', '', function (name) {
            if (!name) return;
            promptTextValue('Ключ синхронизации (оставьте пустым для локального)', '', function (key) {
              var list = getAccountsList();
              var col = typeof pickDistinctProfileColor === 'function' ? pickDistinctProfileColor(list, false) : ACCOUNT_COLORS[list.length % ACCOUNT_COLORS.length].hex;
              var newAcc = {
                id: 'acc_' + Date.now(),
                name: name,
                server: '',
                key: key || '',
                color: col,
                lastSyncAt: 0,
                lastSyncStatus: key ? 'offline' : 'local',
                dirty: false
              };
              list.push(newAcc);
              saveAccountsList(list);
              switchAccount(newAcc.id, { force: true, skipPinCheck: true });
              noty('Профиль добавлен: ' + name);
              if (newAcc.key && typeof promptLinkNewProfileAsFriend === 'function') {
                setTimeout(function () { promptLinkNewProfileAsFriend(name); }, 500);
              }
            });
          });
        }
      },
      onBack: function () { openAccountQuickMenu(); }
    });
  }

  function openTorsherSettingsPanel(subComponent, _pinVerified) {
    if (!_pinVerified && typeof isActiveProfileKids === 'function' && isActiveProfileKids() && typeof hasAnyPinProtectedAccount === 'function' && hasAnyPinProtectedAccount()) {
      requireParentPinIfNeeded('settings', null, function () { openTorsherSettingsPanel(subComponent, true); });
      return;
    }
    try {
      var targetComp = (!subComponent || subComponent === PLUGIN_ID) ? (PLUGIN_ID + '_ui') : subComponent;
      closeSelectOnly();
      setTimeout(function () {
        try {
          if (window.Lampa && Lampa.Controller && typeof Lampa.Controller.toggle === 'function') {
            Lampa.Controller.toggle('settings');
          }
          setTimeout(function () {
            try {
              if (window.Lampa && Lampa.Settings && typeof Lampa.Settings.create === 'function') {
                Lampa.Settings.create(targetComp);
              } else if (typeof window.$ === 'function') {
                var $folder = $('.settings-folder[data-component="' + targetComp + '"]').first();
                if ($folder.length) $folder.trigger('hover:enter');
              }
            } catch (e2) { logWarn('openTorsherSettingsPanel.create', e2); }
          }, 90);
        } catch (e1) { logWarn('openTorsherSettingsPanel.toggle', e1); }
      }, 60);
    } catch (err) {
      logWarn('openTorsherSettingsPanel', err);
    }
  }

  function openSyncServerInput(onSaved) {
    promptTextValue('Сервер синхронизации (https://...)', getSyncDefaultServer(), function (val) {
      var norm = setSyncDefaultServer(val);
      updateHeaderAccountIcon();
      noty(norm ? ('Сервер сохранён: ' + norm) : 'Сервер синхронизации очищен');
      if (typeof onSaved === 'function') onSaved(norm);
    });
  }

  function openSyncKeyInput(acc, onSaved) {
    var targetAcc = acc || getActiveAccount();
    if (!targetAcc) return;
    promptTextValue('Ключ синхронизации для «' + (targetAcc.name || 'Основной') + '»', targetAcc.key || '', function (val) {
      var cleanKey = String(val || '').trim();
      updateAccountRecord(targetAcc.id, { key: cleanKey });
      updateHeaderAccountIcon();
      noty(cleanKey ? 'Ключ синхронизации обновлён' : 'Ключ синхронизации очищен');
      if (typeof onSaved === 'function') onSaved(cleanKey);
    });
  }

  function isProfileEmptyLocal(acc, activeId) {
    if (!acc || acc.id === activeId) return false;
    if (acc.isKids) return false;
    if (String(acc.token || acc.key || '').trim()) return false;
    var snap = loadProfileLocalSnapshot(acc.id);
    if (!snap) return true;
    var w = Array.isArray(snap.watching) ? snap.watching.length : 0;
    var f = Array.isArray(snap.favorites) ? snap.favorites.length : 0;
    var d = Array.isArray(snap.watched) ? snap.watched.length : 0;
    return (w + f + d) === 0;
  }

  function openManageProfilesMenu(_pinVerified) {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var active = getActiveAccount();
      if (!_pinVerified && typeof isActiveProfileKids === 'function' && isActiveProfileKids() && typeof hasAnyPinProtectedAccount === 'function' && hasAnyPinProtectedAccount()) {
        requireParentPinIfNeeded('manage_profiles', active, function () { openManageProfilesMenu(true); });
        return;
      }
      var list = getAccountsList();
      var items = [];
      var emptyLocals = [];

      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        var isAct = active && p.id === active.id;
        var isEmpty = isProfileEmptyLocal(p, active ? active.id : '');
        if (isEmpty) emptyLocals.push(p);
        var ico = p.isKids ? '🧸 ' : '👤 ';
        var tag = isAct ? ' (активен)' : '';
        var sub = formatSyncStatusLine(p) + (isEmpty ? ' · Пустой локальный' : '');
        items.push({
          title: ico + (p.name || 'Без имени') + tag,
          subtitle: sub,
          action: 'pick_profile',
          accId: p.id
        });
      }

      items.push({
        title: '➕ Добавить профиль',
        subtitle: 'Новый взрослый или детский профиль',
        action: 'add_profile'
      });

      if (emptyLocals.length > 0) {
        items.push({
          title: '🧹 Удалить пустые локальные профили (' + emptyLocals.length + ')',
          subtitle: 'Очистить лишние локальные профили без ключа и списков',
          action: 'cleanup_empty'
        });
      }

      Lampa.Select.show({
        title: 'Управление профилями (' + list.length + ')',
        items: items,
        onSelect: function (sel) {
          if (!sel) return;
          if (sel.action === 'add_profile') {
            openAddAccountFlow();
            return;
          }
          if (sel.action === 'cleanup_empty') {
            var removeIds = {};
            for (var k = 0; k < emptyLocals.length; k++) removeIds[emptyLocals[k].id] = true;
            var kept = getAccountsList().filter(function (x) { return !removeIds[x.id]; });
            if (!kept.length) return;
            saveAccountsList(kept);
            for (var rmId in removeIds) {
              try { Lampa.Storage.set(PLUGIN_ID + '_profile_data_' + rmId, ''); } catch (eRm) {}
            }
            if (window.Lampa && Lampa.Noty) Lampa.Noty.show('Удалено пустых профилей: ' + emptyLocals.length);
            openManageProfilesMenu(true);
            return;
          }
          if (sel.action === 'pick_profile' && sel.accId) {
            var target = getAccountById(sel.accId);
            if (!target) return;
            var isAct2 = active && target.id === active.id;
            var subItems = [];
            if (!isAct2) {
              subItems.push({ title: '▶ Переключиться на этот профиль', action: 'switch' });
            }
            subItems.push({ title: '✏ Настроить профиль', subtitle: 'Имя, аватар, цвет, детский режим и PIN', action: 'edit' });
            if (getAccountsList().length > 1) {
              subItems.push({ title: '🗑 Удалить профиль с этого устройства', subtitle: 'Данные на сервере не удаляются', action: 'delete' });
            }
            Lampa.Select.show({
              title: (target.isKids ? '🧸 ' : '👤 ') + (target.name || 'Профиль'),
              items: subItems,
              onSelect: function (act) {
                if (!act) return;
                if (act.action === 'switch') {
                  switchAccount(target.id, { force: true });
                } else if (act.action === 'edit') {
                  openEditAccountMenu(target, true);
                } else if (act.action === 'delete') {
                  Lampa.Select.show({
                    title: 'Удалить профиль «' + target.name + '» с устройства?',
                    items: [
                      { title: 'Да, удалить локально', confirm: true },
                      { title: 'Отмена', confirm: false }
                    ],
                    onSelect: function (c) {
                      if (!c || !c.confirm) { openManageProfilesMenu(true); return; }
                      var rest = getAccountsList().filter(function (x) { return x.id !== target.id; });
                      if (!rest.length) return;
                      saveAccountsList(rest);
                      try { Lampa.Storage.set(PLUGIN_ID + '_profile_data_' + target.id, ''); } catch (eDel) {}
                      if (window.Lampa && Lampa.Noty) Lampa.Noty.show('Профиль «' + target.name + '» удалён');
                      if (isAct2 && rest.length) {
                        switchAccount(rest[0].id, { force: true, skipPinCheck: true });
                      } else {
                        openManageProfilesMenu(true);
                      }
                    },
                    onBack: function () { openManageProfilesMenu(true); }
                  });
                }
              },
              onBack: function () { openManageProfilesMenu(true); }
            });
          }
        },
        onBack: function () { openAccountQuickMenu(); }
      });
    } catch (e) {
      logWarn('openManageProfilesMenu', e);
    }
  }

  function openDevicesAndServerSubmenu(active) {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var acc = active || getActiveAccount();
      var srvUrl = getSyncDefaultServer();
      var items = [
        { title: '📺 Войти по 6-значному коду', subtitle: 'Ввести одноразовый код с другого устройства или из админки', action: 'tv_code_login' },
        { title: '🔗 Связанные профили (подтянуть / отвязать)', subtitle: 'Добавить профили с других устройств или отвязать лишние', action: 'linked_profiles' },
        { title: '🔑 Войти по ключу (TR-XXXX-XXXX)', subtitle: acc && acc.login ? ('Подключён: @' + acc.login) : 'Полный ключ доступа для синхронизации и друзей', action: 'login_key' },
        { title: '🔄 Синхронизировать все аккаунты сейчас', subtitle: formatSyncStatusLine(acc), action: 'sync_now' },
        { title: '🌐 Сервер синхронизации', subtitle: srvUrl || 'Не задан', action: 'default_server' }
      ];
      Lampa.Select.show({
        title: 'Устройства, вход и сервер',
        items: items,
        onSelect: function (a) {
          if (!a) return;
          if (a.action === 'tv_code_login' && typeof openTvCodeLoginFlow === 'function') {
            openTvCodeLoginFlow(getActiveAccount());
          } else if (a.action === 'linked_profiles' && typeof openLinkedProfilesSettingsMenu === 'function') {
            openLinkedProfilesSettingsMenu(getActiveAccount());
          } else if (a.action === 'login_key' && typeof openLoginByKeyFlow === 'function') {
            openLoginByKeyFlow(getActiveAccount());
          } else if (a.action === 'sync_now') {
            syncAllAccounts({ reason: 'manual', manual: true });
          } else if (a.action === 'default_server') {
            promptTextValue('Сервер синхронизации (https://...)', getSyncDefaultServer(), function (val) {
              setSyncDefaultServer(val);
              updateHeaderAccountIcon();
              if (val && (getActiveAccount().token || getActiveAccount().key)) syncActiveAccount({ manual: true });
            });
          }
        },
        onBack: function () { openAccountQuickMenu(); }
      });
    } catch (e) {
      logWarn('openDevicesAndServerSubmenu', e);
    }
  }

  function openAccountQuickMenu() {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var active = getActiveAccount();
      var list = getAccountsList();
      var isKids = !!(active && active.isKids);
      var isServerAcc = !!(active && (active.token || active.key) && getEffectiveServerUrl(active));
      var items = [];

      // 1. Текущий профиль (настройки профиля)
      var activeBadge = isKids ? '🧸 ' : '👤 ';
      items.push({
        title: activeBadge + (active.name || 'Профиль'),
        subtitle: formatSyncStatusLine(active) + ' · Настроить профиль',
        action: 'edit_active'
      });

      // 2. Переключение профилей (2-3 профиля — сразу строки; 4+ — компактная кнопка «Кто смотрит?»)
      if (list.length >= 2 && list.length <= 3) {
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === active.id) continue;
          var pEmoji = list[i].isKids ? '🧸 ' : '→ ';
          items.push({
            title: (list[i].isKids ? '→ 🧸 ' : '→ ') + list[i].name,
            subtitle: formatSyncStatusLine(list[i]),
            action: 'switch',
            accId: list[i].id
          });
        }
      } else if (list.length >= 4 && typeof openProfilePickerOverlay === 'function') {
        items.push({
          title: '🎬 Сменить профиль (' + list.length + ')',
          subtitle: 'Открыть экран «Кто смотрит?»',
          action: 'open_picker'
        });
      }

      // 3. Друзья и рекомендации (или Советы от семьи для детского профиля)
      var unreadCount = (typeof getFriendsRecsShelfCards === 'function') ? getFriendsRecsShelfCards().length : 0;
      if (isKids) {
        items.push({
          title: '👨‍👩‍👧 Советы от семьи',
          subtitle: unreadCount > 0 ? ('Новых советов: ' + unreadCount) : 'Что посоветовали родители',
          action: 'open_friends'
        });
      } else {
        items.push({
          title: '👥 Друзья и рекомендации' + (unreadCount > 0 ? (' (' + unreadCount + ')') : ''),
          subtitle: unreadCount > 0 ? ('Новых рекомендаций: ' + unreadCount) : 'Добавить друга, группы и входящие советы',
          action: 'open_friends'
        });

        // 4. В 1 клик: одноразовый код для ТВ (для взрослого сетевого профиля)
        if (isServerAcc) {
          items.push({
            title: '📲 Код для входа на ТВ',
            subtitle: 'Выдать 6-значный код для подключения другого устройства',
            action: 'tv_code_issue'
          });
        }

        // 5. Подменю редких сетевых действий
        items.push({
          title: '☁ Устройства, вход и сервер ▸',
          subtitle: isServerAcc ? 'Вход по коду/ключу, связанные профили, синхронизация, сервер' : 'Подключить сервер, войти по коду ТВ или ключу',
          action: 'devices_server'
        });

        // 6. Управление профилями (добавить, настроить или удалить любой профиль на устройстве)
        items.push({
          title: '🛠 Управление профилями (' + list.length + ')',
          subtitle: 'Добавить, настроить или удалить лишние профили на устройстве',
          action: 'manage_profiles'
        });

        // 7. Настройки Торшера
        items.push({
          title: '⚙ Настройки Торшера',
          subtitle: 'Все разделы настроек плагина',
          action: 'open_settings'
        });
      }

      Lampa.Select.show({
        title: isKids ? ('Детский профиль · ' + active.name) : 'Профиль Торшера',
        items: items,
        onSelect: function (a) {
          if (!a) return;
          if (a.action === 'open_picker' && typeof openProfilePickerOverlay === 'function') {
            openProfilePickerOverlay();
          } else if (a.action === 'switch' && a.accId) {
            switchAccount(a.accId, { force: true });
          } else if (a.action === 'open_friends' && typeof openFriendsMainMenu === 'function') {
            openFriendsMainMenu();
          } else if (a.action === 'tv_code_issue' && typeof openIssueTvCodeModal === 'function') {
            openIssueTvCodeModal(getActiveAccount());
          } else if (a.action === 'devices_server') {
            openDevicesAndServerSubmenu(getActiveAccount());
          } else if (a.action === 'open_settings') {
            openTorsherSettingsPanel(PLUGIN_ID);
          } else if (a.action === 'manage_profiles') {
            openManageProfilesMenu();
          } else if (a.action === 'add') {
            openAddAccountFlow();
          } else if (a.action === 'edit_active') {
            openEditAccountMenu(getActiveAccount());
          }
        },
        onBack: function () { backToController('content'); }
      });
    } catch (e) {
      logWarn('openAccountQuickMenu', e);
    }
  }

  function updateHeaderAccountIcon() {
    try {
      if (typeof window.$ !== 'function') return;
      var hideStd = getBool('sync_hide_lampa_profile', true);
      $('body').toggleClass('ru-hide-lampa-profile', hideStd);

      var $btn = $('.head__actions .ru-head-account');
      if (!$btn.length) return;

      var acc = getActiveAccount();
      var color = (acc && acc.color) || '#f5c518';
      var server = getEffectiveServerUrl(acc);
      var key = String((acc && (acc.token || acc.key)) || '').trim();
      var st = (!server || !key) ? 'local' : (syncInProgress ? 'syncing' : ((acc && acc.lastSyncStatus) || syncLastStatus || 'local'));

      $btn.attr('title', 'Торшер: ' + (acc ? acc.name : 'Аккаунт') + ' (' + formatSyncStatusLine(acc) + ')');
      var iconHtml = (acc && acc.isKids && typeof getKidsAvatarSvg === 'function')
        ? getKidsAvatarSvg(acc.kidsAvatar || 'cat', acc.kidsColor || '#f59e0b', true)
        : getTorsherAccountIconSvg(color);
      $btn.find('.ru-head-account__ico').html(iconHtml);
      var $dot = $btn.find('.ru-head-dot');
      $dot.removeClass('ru-head-dot--ok ru-head-dot--syncing ru-head-dot--offline ru-head-dot--auth_error ru-head-dot--local');
      $dot.addClass('ru-head-dot--' + st);
    } catch (e) {}
  }

  function syncBest12mBanner() {
    try {
      if (typeof window.$ !== 'function') return;
      var $active = $('.activity--active').first();
      if (!$active.length) return;
      var $body = $active.find('.scroll__body').first();
      if (!$body.length) return;
      var on = isBest12mEnabled();
      var activeAct = getActiveAct();
      var isTorsherScreen = !!(
        (!activeAct || activeAct.component === 'main') && currentMode !== 'standard'
      ) || !!(
        activeAct && activeAct.source === PLUGIN_ID && !isPersonalListGrid(activeAct)
      );
      // Удаляем старую невыбираемую на ТВ плашку из .scroll__body — шестерёнка теперь живёт нативно в шапке (.head__actions)
      var $oldComboBtn = $body.children('.ru-combo-cfg-banner');
      if ($oldComboBtn.length) $oldComboBtn.remove();
      var activeMode = (activeAct && activeAct.ru_mode) || currentMode;
      updateHeaderCategoryGearIcon(activeMode && activeMode !== 'standard' ? activeMode : undefined);

      var $existing = $body.children('.ru-best12m-banner');
      if (!on || !isTorsherScreen) {
        if ($existing.length) $existing.remove();
        return;
      }
      if ($existing.length) return;
      var $banner = $(
        '<div class="ru-best12m-banner selector">' +
          '<span>👍 Режим: Лучшее за 12 месяцев</span>' +
          '<span class="ru-best12m-banner__off">· Выключить ✕</span>' +
        '</div>'
      );
      $banner.on('hover:enter click', function () {
        setBest12mEnabled(false);
        noty('Режим «Лучшее за 12 месяцев» выключен');
        var curAct = Lampa.Activity && typeof Lampa.Activity.active === 'function' ? Lampa.Activity.active() : activeAct;
        var stayMode = (curAct && curAct.ru_mode && isValidConcreteMode(curAct.ru_mode))
          ? curAct.ru_mode
          : (pendingMode && isValidConcreteMode(pendingMode) ? pendingMode : currentMode);
        if (!curAct || curAct.component === 'main') {
          if (stayMode !== 'standard') reloadMain(stayMode, false);
        }
      });
      $body.prepend($banner);
    } catch (e) {}
  }

  function updateHeaderCategoryGearIcon(forceMode) {
    try {
      if (typeof window.$ !== 'function') return;
      var $btn = $('.head__actions .ru-head-cfg');
      if (!$btn.length) return;
      var activeAct = getActiveAct();
      var isTorsherScreen = !!(
        (!activeAct || activeAct.component === 'main') && currentMode !== 'standard'
      ) || !!(
        activeAct && activeAct.source === PLUGIN_ID && !isPersonalListGrid(activeAct)
      );
      var mode = forceMode !== undefined ? forceMode : (isTorsherScreen ? ((activeAct && activeAct.ru_mode) || currentMode) : '');
      var show = !!(mode && mode !== 'standard' && !(typeof isActiveProfileKids === 'function' && isActiveProfileKids()));
      if (show) {
        $btn.removeClass('ru-head-cfg--hidden ru-head-three-dots');
        $btn.css('display', 'flex');
        $btn.attr('data-ru-gear-mode', mode);
        $btn.attr('title', 'Настроить «' + getTitleForMode(mode) + '»');
      } else {
        $btn.addClass('ru-head-cfg--hidden');
        $btn.css('display', 'none');
      }
    } catch (e) {}
  }

  function injectHeaderCategoryGearButton($actions) {
    try {
      if (typeof window.$ !== 'function') return;
      $actions = $actions || $('.head__actions');
      if (!$actions.length) return;
      if ($actions.find('.ru-head-cfg').length) {
        updateHeaderCategoryGearIcon();
        return;
      }
      var gearSvg =
        '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#facc15" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">' +
        '<line x1="4" y1="6" x2="20" y2="6"></line>' +
        '<line x1="4" y1="12" x2="20" y2="12"></line>' +
        '<line x1="4" y1="18" x2="20" y2="18"></line>' +
        '<circle cx="9" cy="6" r="2.4" fill="#facc15" stroke="#facc15"></circle>' +
        '<circle cx="15" cy="12" r="2.4" fill="#facc15" stroke="#facc15"></circle>' +
        '<circle cx="10" cy="18" r="2.4" fill="#facc15" stroke="#facc15"></circle>' +
        '</svg>';
      var $btn = $('<div class="head__action selector ru-head-cfg">' + gearSvg + '</div>');
      var lastTap = 0;
      $btn.on('hover:enter click', function (ev) {
        if (ev) {
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        }
        var t = Date.now();
        if (t - lastTap < 320) return;
        lastTap = t;
        var m = $(this).attr('data-ru-gear-mode') || currentMode;
        if (m && m !== 'standard' && typeof openCategoryManageMenu === 'function') {
          openCategoryManageMenu(m);
        }
      });
      var $best = $actions.find('.ru-head-best12m').first();
      var $accBtn = $actions.find('.ru-head-account').first();
      if ($best.length) $best.before($btn);
      else if ($accBtn.length) $accBtn.before($btn);
      else $actions.append($btn);
      updateHeaderCategoryGearIcon();
    } catch (e) {}
  }

  function updateHeaderBest12mIcon() {
    try {
      if (typeof window.$ !== 'function') return;
      var $btn = $('.head__actions .ru-head-best12m');
      if ($btn.length) {
        var on = isBest12mEnabled();
        $btn.toggleClass('is-active', on);
        $btn.attr('title', on ? 'Лучшее за 12 месяцев (ВКЛ — нажмите, чтобы выключить)' : 'Лучшее за 12 месяцев');
      }
      syncBest12mBanner();
    } catch (e) {}
  }

  function injectHeaderBest12mButton($actions) {
    try {
      if (typeof window.$ !== 'function') return;
      $actions = $actions || $('.head__actions');
      if (!$actions.length) return;
      injectHeaderCategoryGearButton($actions);
      if ($actions.find('.ru-head-best12m').length) {
        updateHeaderBest12mIcon();
        return;
      }

      var thumbSvg =
        svg24('<path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3H14z"></path>' +
          '<path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"></path>');

      var $btn = $('<div class="head__action selector ru-head-best12m">' + thumbSvg + '</div>');
      var lastTap = 0;
      $btn.on('hover:enter click', function (ev) {
        if (ev) {
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        }
        var t = Date.now();
        if (t - lastTap < 320) return;
        lastTap = t;

        var nextOn = !isBest12mEnabled();
        setBest12mEnabled(nextOn);
        if (typeof markSettingsUpdated === 'function') markSettingsUpdated();
        if (typeof scheduleSyncPush === 'function') scheduleSyncPush('best_12m', 1200);
        if (Lampa.Noty) {
          Lampa.Noty.show(nextOn ? 'Режим «Лучшее за 12 месяцев» включён' : 'Режим «Лучшее за 12 месяцев» выключен');
        }
        try {
          var active = getActiveAct();
          var stayMode = (active && active.ru_mode && isValidConcreteMode(active.ru_mode))
            ? active.ru_mode
            : (pendingMode && isValidConcreteMode(pendingMode) ? pendingMode : currentMode);
          if (!active || active.component === 'main') {
            if (stayMode === 'standard') {
              if (nextOn && Lampa.Noty) Lampa.Noty.show('Режим «Лучшее за 12 мес.» работает в разделах Торшера');
            } else {
              reloadMain(stayMode, false);
            }
          }
        } catch (err) {}
      });

      var $accBtn = $actions.find('.ru-head-account').first();
      var $profile = $actions.find('.open--profile').first();
      if ($accBtn.length) $accBtn.before($btn);
      else if ($profile.length) $profile.before($btn);
      else $actions.append($btn);

      updateHeaderBest12mIcon();
    } catch (e) {
      logWarn('injectHeaderBest12mButton', e);
    }
  }

  function injectHeaderAccountButton() {
    try {
      if (typeof window.$ !== 'function') return;
      var $actions = $('.head__actions');
      if (!$actions.length) return;

      var hideStd = getBool('sync_hide_lampa_profile', true);
      $('body').toggleClass('ru-hide-lampa-profile', hideStd);

      // Скрываем кнопку «Добавить друга» / «Совместный просмотр» независимо от сборки Lampa
      $actions.find('.head__action').each(function () {
        var $el = $(this);
        if ($el.hasClass('ru-head-account') || $el.hasClass('open--search') || $el.hasClass('open--settings') || $el.hasClass('full--screen')) return;
        var meta = (($el.attr('class') || '') + ' ' + ($el.attr('data-action') || '') + ' ' + ($el.attr('title') || '') + ' ' + ($el.attr('aria-label') || '')).toLowerCase();
        if (/friend|invite|broadcast|друг/.test(meta)) {
          $el.css('display', 'none');
        }
      });

      injectHeaderBest12mButton($actions);

      var $existing = $actions.find('.ru-head-account');
      if ($existing.length) {
        updateHeaderAccountIcon();
        return;
      }

      var $btn = $(
        '<div class="head__action selector ru-head-account">' +
          '<span class="ru-head-account__ico"></span>' +
          '<span class="ru-head-dot ru-head-dot--local"></span>' +
        '</div>'
      );

      var lastClickAt = 0;
      $btn.on('hover:enter click', function (ev) {
        if (ev) {
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
        }
        var t = Date.now();
        if (t - lastClickAt < 320) return;
        lastClickAt = t;
        openAccountQuickMenu();
      });

      var $profile = $actions.find('.open--profile').first();
      if ($profile.length) $profile.after($btn);
      else $actions.append($btn);

      updateHeaderAccountIcon();
    } catch (e) {
      logWarn('injectHeaderAccountButton', e);
    }
  }

  function showAccountStartupModal(onDone) {
    try {
      var list = getAccountsList();
      if (list.length >= 2 && getBool('sync_ask_account', true) && typeof openProfilePickerOverlay === 'function') {
        openProfilePickerOverlay(onDone);
        return;
      }
      if (
        list.length < 2 ||
        !getBool('sync_ask_account', true) ||
        !window.Lampa || !Lampa.Select || typeof Lampa.Select.show !== 'function'
      ) {
        if (typeof onDone === 'function') onDone();
        return;
      }

      var active = getActiveAccount();
      var openedAt = Date.now();
      var closed = false;
      var countdown = null;
      var timerCancelled = false;
      var keyNs = '.ruAccSel' + openedAt;

      function stopAll() {
        if (countdown) { countdown.stop(); countdown = null; }
        try { if (typeof window.$ === 'function') $(document).off(keyNs); } catch (e) {}
      }

      function cancelTimer() {
        if (timerCancelled) return;
        timerCancelled = true;
        if (countdown) { countdown.stop(); countdown = null; }
        try {
          if (typeof window.$ === 'function') $('.selectbox__title').text('Кто смотрит?');
        } catch (e) {}
      }

      function pickAccount(acc) {
        if (closed) return;
        closed = true;
        stopAll();
        backToController('content');
        switchAccount(acc.id, { force: acc.id !== active.id, skipReload: true, skipSync: getStartMode() === 'ask' });
        if (typeof onDone === 'function') onDone();
      }

      var items = list.map(function (acc) {
        return {
          title: acc.name,
          subtitle: (acc.token || acc.key) ? (acc.login ? '@' + acc.login : 'Синхронизация') : 'Локальный',
          selected: acc.id === active.id,
          _acc: acc
        };
      });

      Lampa.Select.show({
        _ruOwn: true,
        title: 'Кто смотрит? (' + active.name + ' · 5с)',
        items: items,
        onSelect: function (a) {
          if (a && a._acc) pickAccount(a._acc);
        },
        onBack: function () {
          pickAccount(active);
        }
      });

      if (typeof window.$ === 'function') {
        $(document).on('keydown' + keyNs + ' pointerdown' + keyNs, function () {
          if (Date.now() - openedAt > 250) cancelTimer();
        });
      }

      countdown = createCountdown(
        5,
        function (left) {
          if (!closed && !timerCancelled && typeof window.$ === 'function') {
            $('.selectbox__title').text('Кто смотрит? (' + active.name + ' · ' + left + 'с)');
          }
        },
        function () {
          closeSelectOnly();
          pickAccount(active);
        },
        function () {
          if (typeof window.$ !== 'function') return !closed;
          var alive = $('.selectbox').length > 0;
          if (!alive) stopAll();
          return alive;
        },
        null
      );
    } catch (e) {
      logWarn('showAccountStartupModal', e);
      if (typeof onDone === 'function') onDone();
    }
  }

  // --- Золотая подсветка последней просмотренной серии в торренте ---

  var lastPlayedTimelineHash = '';
  var highlightTorrentEpTimer = null;

  function getLastPlayedTimelineHash() {
    if (lastPlayedTimelineHash) return lastPlayedTimelineHash;
    try {
      var saved = Lampa.Storage.get(PLUGIN_ID + '_last_tl_hash', '');
      if (saved) lastPlayedTimelineHash = String(saved);
    } catch (e) {}
    return lastPlayedTimelineHash;
  }

  function setLastPlayedTimelineHash(hash) {
    if (!hash) return;
    var h = String(hash);
    lastPlayedTimelineHash = h;
    try { Lampa.Storage.set(PLUGIN_ID + '_last_tl_hash', h); } catch (e) {}
    try {
      var tsMap = getTimelineTsMap();
      tsMap[h] = Date.now();
      saveTimelineTsMap(tsMap);
    } catch (e) {}
    try {
      if (typeof invalidateFileViewCache === 'function') invalidateFileViewCache();
    } catch (eInv) {}
  }

  var orphanTvHashSet = null;

  function getOrphanTvHashSet() {
    if (orphanTvHashSet) return orphanTvHashSet;
    orphanTvHashSet = {};
    try {
      if (window.Lampa && Lampa.Utils && typeof Lampa.Utils.hash === 'function') {
        orphanTvHashSet[String(Lampa.Utils.hash(''))] = true;
        orphanTvHashSet[String(Lampa.Utils.hash('undefined'))] = true;
        for (var s = 1; s <= 12; s++) {
          for (var e = 1; e <= 50; e++) {
            orphanTvHashSet[String(Lampa.Utils.hash([s, e, ''].join('')))] = true;
            orphanTvHashSet[String(Lampa.Utils.hash([s, ':', e, ''].join('')))] = true;
            orphanTvHashSet[String(Lampa.Utils.hash([s, e, 'undefined'].join('')))] = true;
            orphanTvHashSet[String(Lampa.Utils.hash([s, e, 'null'].join('')))] = true;
            if (s === 1) {
              orphanTvHashSet[String(Lampa.Utils.hash(String(e)))] = true;
            }
          }
        }
      }
    } catch (err) {}
    return orphanTvHashSet;
  }

  function cleanupOrphanedTvFileViewHashes() {
    try {
      var orphans = getOrphanTvHashSet();
      var fv = readLampaFileView();
      var removed = 0;
      if (fv && typeof fv === 'object') {
        Object.keys(fv).forEach(function (k) {
          if (orphans[k]) {
            delete fv[k];
            removed += 1;
            // Обнуляем также в RAM-кэше Lampa.Timeline, иначе Lampa продолжит рисовать чужую серию до перезапуска!
            try {
              if (window.Lampa && Lampa.Timeline && typeof Lampa.Timeline.update === 'function') {
                Lampa.Timeline.update({ hash: k, time: 0, duration: 0, percent: 0 });
              }
            } catch (eUp) {}
          }
        });
        if (removed > 0 && window.Lampa && Lampa.Storage) {
          Lampa.Storage.set('file_view', fv);
        }
      }
      // Перехватываем Lampa.Timeline.view, чтобы сиротские хэши без названия сериала никогда не возвращали чужой прогресс
      if (window.Lampa && Lampa.Timeline && typeof Lampa.Timeline.view === 'function' && !Lampa.Timeline.view._ruOrphanGuarded) {
        var origView = Lampa.Timeline.view;
        var guardedView = function (hash) {
          var hStr = String(hash || '');
          if (hStr && orphans[hStr]) {
            return { hash: hStr, time: 0, duration: 0, percent: 0 };
          }
          return origView.apply(this, arguments);
        };
        guardedView._ruOrphanGuarded = true;
        Lampa.Timeline.view = guardedView;
      }
      return removed;
    } catch (e) {
      return 0;
    }
  }

  function highlightLastWatchedTorrentEpisode() {
    try {
      if (typeof window.$ !== 'function') return;
      var $rows = $('.torrent-file, .torrent-serial');
      if (!$rows.length) return;

      var fv = readLampaFileView();
      var orphans = getOrphanTvHashSet();
      var tsMap = getTimelineTsMap();
      var recentHash = getLastPlayedTimelineHash();

      // Группируем по родительскому контейнеру списка, чтобы подсветить ровно 1 серию в текущем торренте
      var groups = [];
      $rows.each(function () {
        var parent = this.parentNode;
        var found = null;
        for (var i = 0; i < groups.length; i++) {
          if (groups[i].parent === parent) { found = groups[i]; break; }
        }
        if (!found) {
          found = { parent: parent, items: [] };
          groups.push(found);
        }
        found.items.push(this);
      });

      for (var g = 0; g < groups.length; g++) {
        var items = groups[g].items;
        // Фильмы из 1 файла не подсвечиваем — акцент нужен только в списках серий сериалов
        if (items.length <= 1) {
          for (var sIdx = 0; sIdx < items.length; sIdx++) {
            $(items[sIdx]).removeClass('ru-last-watched-ep').find('.ru-last-ep-badge').remove();
          }
          continue;
        }
        var bestEl = null;
        var bestTs = -1;
        var bestRecent = false;
        var bestPct = -1;

        for (var j = 0; j < items.length; j++) {
          var $row = $(items[j]);
          $row.removeClass('ru-last-watched-ep');
          $row.find('.ru-last-ep-badge').remove();

          var $tl = $row.find('[data-ru-tl-hash]').first();
          var h = $tl.length ? String($tl.attr('data-ru-tl-hash') || '') : '';
          if (!h || orphans[h]) continue;
          var entry = fv[h];
          if (!entry || typeof entry !== 'object') continue;
          var t = Number(entry.time) || 0;
          var p = Number(entry.percent) || 0;
          if (t <= 0 && p <= 0) continue;

          var ts = Number(tsMap[h]) || 1;
          var isRec = !!(recentHash && h === recentHash);
          var better = false;
          if (!bestEl) {
            better = true;
          } else if (ts > bestTs) {
            better = true;
          } else if (ts === bestTs) {
            if (isRec && !bestRecent) better = true;
            else if (isRec === bestRecent && p > bestPct) better = true;
          }
          if (better) {
            bestEl = $row;
            bestTs = ts;
            bestRecent = isRec;
            bestPct = p;
          }
        }

        if (bestEl) {
          bestEl.addClass('ru-last-watched-ep');
          var $title = bestEl.find('.torrent-file__title, .torrent-serial__title').first();
          if ($title.length) {
            $title.append('<span class="ru-last-ep-badge">Последняя</span>');
          }
        }
      }
    } catch (e) {
      logWarn('highlightLastWatchedTorrentEpisode', e);
    }
  }

  var singleFileAutoPlayGen = 0;
  var singleFileAutoPlayedGen = -1;
  var singleFileAutoPlayTimer = null;
  var pendingAutoPlayEpisodeTarget = null;
  var pendingAutoPlayEpisodeGen = -1;
  var pendingAutoPlayEpisodeArmed = false;
  var pendingAutoPlayMovieArmed = false;
  var pendingAutoPlayMovieGen = -1;
  var torrentLaunchDepth = 0;
  var lastFocusedTorrentEl = null;

  function isAutoPlaySingleFileEnabled() {
    return getBool('auto_play_single_file', true);
  }

  function isAutoPlayWatchingEpisodeEnabled() {
    return getBool('auto_play_watching_episode', true);
  }

  var autoPlayPollAttempts = 0;

  function scheduleSingleFileAutoPlayCheck(isRetry) {
    var wantEp = !!(pendingAutoPlayEpisodeTarget && pendingAutoPlayEpisodeGen === singleFileAutoPlayGen && isAutoPlayWatchingEpisodeEnabled());
    var wantMovie = !!(pendingAutoPlayMovieGen === singleFileAutoPlayGen);
    var wantSingle = isAutoPlaySingleFileEnabled();
    if (!wantEp && !wantMovie && !wantSingle) return;
    if (singleFileAutoPlayGen <= 0 || singleFileAutoPlayedGen === singleFileAutoPlayGen) return;
    if (singleFileAutoPlayTimer) clearTimeout(singleFileAutoPlayTimer);
    if (!isRetry) autoPlayPollAttempts = 0;
    var expectedGen = singleFileAutoPlayGen;
    var delayMs = isRetry ? 50 : 20;
    singleFileAutoPlayTimer = setTimeout(function () {
      singleFileAutoPlayTimer = null;
      try {
        if (singleFileAutoPlayedGen === expectedGen || singleFileAutoPlayGen !== expectedGen) return;
        if (window.Lampa && Lampa.Player && typeof Lampa.Player.opened === 'function' && Lampa.Player.opened()) {
          singleFileAutoPlayedGen = expectedGen;
          return;
        }
        if (typeof window.$ !== 'function') return;

        var $allRows = $('.torrent-file:not(.hide), .torrent-serial:not(.hide)');
        if (!$allRows.length) {
          autoPlayPollAttempts += 1;
          // Ждём ответа TorrServer до 12 секунд (48 * 250 мс)
          if (autoPlayPollAttempts < 48) {
            scheduleSingleFileAutoPlayCheck(true);
          }
          return;
        }

        // Зафиксируем максимальный номер серии открытого торрента сериала (для отслеживания онгоингов)
        try {
          if (activeTorrentSessionCard && isCardTv(activeTorrentSessionCard) && $allRows.length > 0) {
            var detSeason = 0;
            var detMaxEp = 0;
            $allRows.each(function () {
              var txt = String($(this).text() || '');
              var mSE = txt.match(/S(\d{1,2})\s*E(\d{1,3})/i) || txt.match(/(\d{1,2})x(\d{1,3})/i);
              if (mSE) {
                var sN = parseInt(mSE[1], 10);
                var eN = parseInt(mSE[2], 10);
                if (sN > 0 && detSeason === 0) detSeason = sN;
                if (eN > detMaxEp) detMaxEp = eN;
              } else {
                var mEp = txt.match(/(?:^|\D)(?:ep|e|серия|episode)[\s._-]*(\d{1,3})(?:\D|$)/i);
                if (mEp) {
                  var eN2 = parseInt(mEp[1], 10);
                  if (eN2 > detMaxEp && eN2 < 400) detMaxEp = eN2;
                }
              }
            });
            if (detMaxEp <= 0 && $('.torrent-serial:not(.hide)').length > 0) {
              detMaxEp = $('.torrent-serial:not(.hide)').length;
            }
            if (detMaxEp > 0) {
              updateWatchingTorrentEpBounds(activeTorrentSessionCard, detSeason, detMaxEp);
            }
          }
        } catch (errEp) {}

        // 1. Приоритет: автозапуск целевой серии сериала из «Смотрю сейчас»
        if (pendingAutoPlayEpisodeTarget && pendingAutoPlayEpisodeGen === expectedGen && isAutoPlayWatchingEpisodeEnabled()) {
          var target = pendingAutoPlayEpisodeTarget;
          var $matched = null;
          // 1a. Точное совпадение по timeline-хэшу
          if (target.hash) {
            $allRows.each(function () {
              if ($matched) return;
              var $tl = $(this).find('[data-ru-tl-hash]').first();
              if ($tl.length && String($tl.attr('data-ru-tl-hash') || '') === String(target.hash)) {
                $matched = $(this);
              }
            });
          }
          // 1b. Фолбэк по номеру серии SxxExx (важно при переходе на новый торрент онгоинга)
          if ((!$matched || !$matched.length) && target.episode > 0) {
            var epNum = target.episode;
            var sNum = target.season || 0;
            var epRe1 = sNum > 0 ? new RegExp('S0?' + sNum + '\\s*E0?' + epNum + '(?:\\D|$)', 'i') : null;
            var epRe2 = new RegExp('(?:^|\\D)(?:E|EP|серия|episode)[\\s._-]*0?' + epNum + '(?:\\D|$)', 'i');
            $allRows.each(function () {
              if ($matched) return;
              var txt = String($(this).text() || '');
              if ((epRe1 && epRe1.test(txt)) || epRe2.test(txt)) {
                $matched = $(this);
              }
            });
          }
          // 1c. DOM-фолбэк по золотой подсветке последней серии
          if (!$matched || !$matched.length) {
            var $gold = $allRows.filter('.ru-last-watched-ep').first();
            if ($gold.length) {
              if (target.isNext) {
                var idxGold = $allRows.index($gold);
                if (idxGold >= 0 && idxGold + 1 < $allRows.length) {
                  $matched = $allRows.eq(idxGold + 1);
                }
              } else {
                $matched = $gold;
              }
            }
          }
          pendingAutoPlayEpisodeTarget = null;
          pendingAutoPlayEpisodeGen = -1;
          pendingAutoPlayEpisodeArmed = false;
          if ($matched && $matched.length) {
            singleFileAutoPlayedGen = expectedGen;
            if (Lampa.Noty && target.label) Lampa.Noty.show('▶ ' + target.label);
            $matched.trigger('hover:enter');
            return;
          }
          // Если целевой серии в раздаче не нашлось — просто оставляем открытым список серий
          return;
        }

        // 2. Мгновенный автозапуск отдельного фильма (Lampa рендерит одиночный фильм в окне «Файлы» как .torrent-serial ИЛИ .torrent-file!)
        var isForcedMovie = (pendingAutoPlayMovieGen === expectedGen);
        var isMovieSession = !!(activeTorrentSessionCard && !isCardTv(activeTorrentSessionCard));
        if (isForcedMovie || isAutoPlaySingleFileEnabled()) {
          if ($allRows.length === 1) {
            singleFileAutoPlayedGen = expectedGen;
            pendingAutoPlayMovieGen = -1;
            $allRows.first().trigger('hover:enter');
            return;
          }
          // Если в торренте фильма несколько файлов (основной + сэмпл/бонус) — выбираем файл с таймингом или первый не-сэмпл
          if ((isForcedMovie || isMovieSession) && $allRows.length > 1) {
            var $pick = null;
            $allRows.each(function () {
              if ($pick) return;
              var $f = $(this);
              var $tl = $f.find('.time-line > div');
              if ($tl.length) {
                var w = String($tl.attr('style') || '');
                var mW = w.match(/width\s*:\s*([0-9.]+)%/i);
                if (mW && parseFloat(mW[1]) > 0.5) $pick = $f;
              }
            });
            if (!$pick) {
              $allRows.each(function () {
                if ($pick) return;
                var txt = String($(this).text() || '').toLowerCase();
                if (txt.indexOf('sample') === -1 && txt.indexOf('trailer') === -1 && txt.indexOf('трейлер') === -1) {
                  $pick = $(this);
                }
              });
            }
            if (!$pick) $pick = $allRows.first();
            singleFileAutoPlayedGen = expectedGen;
            pendingAutoPlayMovieGen = -1;
            $pick.trigger('hover:enter');
            return;
          }
        }
      } catch (e) {
        logWarn('singleFileAutoPlay', e);
      }
    }, delayMs);
  }

  function scheduleHighlightLastTorrentEpisode() {
    if (highlightTorrentEpTimer) clearTimeout(highlightTorrentEpTimer);
    highlightTorrentEpTimer = setTimeout(function () {
      highlightTorrentEpTimer = null;
      highlightLastWatchedTorrentEpisode();
    }, 90);
    scheduleSingleFileAutoPlayCheck();
  }

  // --- Прогресс просмотра, время и название серии на карточках «Смотрю сейчас» ---

  var epSeasonMetaCache = {};
  var epSeasonPending = {};

  function pad2Num(n) {
    return (n < 10 ? '0' : '') + String(n);
  }

  function formatSecondsClock(sec) {
    var s = Math.max(0, Math.round(Number(sec) || 0));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var r = s % 60;
    if (h > 0) return h + ':' + pad2Num(m) + ':' + pad2Num(r);
    return pad2Num(m) + ':' + pad2Num(r);
  }

  function loadSeasonMetaCacheFromStorage() {
    try {
      var raw = Lampa.Storage.get(PLUGIN_ID + '_ep_titles_cache', null);
      if (typeof raw === 'string') raw = JSON.parse(raw);
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) epSeasonMetaCache = raw;
    } catch (e) {}
  }

  function saveSeasonMetaCacheToStorage() {
    try {
      var keys = Object.keys(epSeasonMetaCache);
      var MAX_EP_SEASON_CACHE = 40;
      if (keys.length > MAX_EP_SEASON_CACHE) {
        keys.sort(function (a, b) { return (epSeasonMetaCache[b]._ts || 0) - (epSeasonMetaCache[a]._ts || 0); });
        var trimmed = {};
        for (var i = 0; i < MAX_EP_SEASON_CACHE; i++) trimmed[keys[i]] = epSeasonMetaCache[keys[i]];
        epSeasonMetaCache = trimmed;
      }
      Lampa.Storage.set(PLUGIN_ID + '_ep_titles_cache', epSeasonMetaCache);
    } catch (e) {}
  }

  function requestSeasonEpisodeNames(tvId, seasonNum) {
    if (!tvId || !seasonNum || isLiteMode()) return;
    var cacheKey = tvId + '_' + seasonNum;
    if (epSeasonMetaCache[cacheKey] || epSeasonPending[cacheKey]) return;
    epSeasonPending[cacheKey] = true;
    fetchTmdbEndpoint('tv/' + tvId + '/season/' + seasonNum, {}, function (data) {
      delete epSeasonPending[cacheKey];
      try {
        var eps = data && Array.isArray(data.episodes) ? data.episodes : [];
        var map = { _ts: Date.now(), count: eps.length, names: {} };
        for (var i = 0; i < eps.length; i++) {
          var ep = eps[i];
          if (ep && ep.episode_number && ep.name) {
            map.names[String(ep.episode_number)] = String(ep.name).trim();
          }
        }
        epSeasonMetaCache[cacheKey] = map;
        saveSeasonMetaCacheToStorage();
        if (typeof decorateVisibleCardBadges === 'function') {
          setTimeout(decorateVisibleCardBadges, 120);
        }
      } catch (e) {}
    }, function () {
      delete epSeasonPending[cacheKey];
    });
  }

  function resolveWatchingCardProgress(card) {
    try {
      if (!card || !card.id || !window.Lampa || !Lampa.Utils || typeof Lampa.Utils.hash !== 'function') return null;
      var fv = readLampaFileView();
      if (!fv || typeof fv !== 'object') return null;
      var isTv = isCardTv(card);
      var cacheKey = String(card.id) + '_' + (isTv ? 'tv' : 'm') + '_' + fileViewRev;
      if (Object.prototype.hasOwnProperty.call(cardProgressCache, cacheKey)) {
        return cardProgressCache[cacheKey];
      }

      if (!isTv) {
        var mTitle = card.original_title || card.title || '';
        var h1 = mTitle ? String(Lampa.Utils.hash(mTitle)) : '';
        var h2 = (card.title && card.title !== mTitle) ? String(Lampa.Utils.hash(card.title)) : '';
        var entry = (h1 && fv[h1]) || (h2 && fv[h2]) || null;
        if (!entry || typeof entry !== 'object') { cardProgressCache[cacheKey] = null; return null; }
        var time = Number(entry.time) || 0;
        var dur = Number(entry.duration) || 0;
        var pct = Math.max(0, Math.min(100, Number(entry.percent) || (dur > 0 ? (time / dur) * 100 : 0)));
        if (time <= 0 && pct <= 0) { cardProgressCache[cacheKey] = null; return null; }
        var label = formatSecondsClock(time) + (dur > 0 ? (' / ' + formatSecondsClock(dur)) : '');
        var mRes = { isTv: false, isNext: false, percent: pct, label: label };
        cardProgressCache[cacheKey] = mRes;
        return mRes;
      }

      var nameCandidates = [];
      [card.original_name, card.original_title, card.name, card.title].forEach(function (nm) {
        var sNm = String(nm || '').trim();
        if (sNm && nameCandidates.indexOf(sNm) === -1) nameCandidates.push(sNm);
      });
      if (!nameCandidates.length) { cardProgressCache[cacheKey] = null; return null; }
      var origName = nameCandidates[0];
      var maxSeasons = Math.max(1, Math.min(30, Number(card.number_of_seasons || card.watched_seasons || 1) || 1));
      var tsMap = getTimelineTsMap();
      var best = null;
      var bestMatchedName = origName;

      // Выбираем серию, которую пользователь открывал/смотрел ПОСЛЕДНЕЙ ПО ВРЕМЕНИ (наибольший timestamp в tsMap).
      // Пример: открыл 9-ю -> 8-ю -> 7-ю и вышел на паузе => продолжится именно 7-я серия.
      // Если временных меток ещё нет (старая история), в качестве фолбэка берётся максимальный сезон и номер серии.
      for (var s = 1; s <= maxSeasons; s++) {
        var sMeta = epSeasonMetaCache[card.id + '_' + s];
        var knownEpCount = (sMeta && sMeta.count && sMeta.count > 0) ? Math.min(200, sMeta.count) : 0;
        var hardEpCap = knownEpCount > 0 ? Math.max(knownEpCount, 40) : 150;
        var emptyStreakAfterHit = 0;
        var seasonHadHit = false;
        for (var e = 1; e <= hardEpCap; e++) {
          var foundEp = false;
          for (var ni = 0; ni < nameCandidates.length; ni++) {
            var candName = nameCandidates[ni];
            var eh = String(Lampa.Utils.hash([s, e, candName].join('')));
            var ev = fv[eh];
            var eTs = Number(tsMap && tsMap[eh]) || 0;
            var et = (ev && typeof ev === 'object') ? (Number(ev.time) || 0) : 0;
            var ed = (ev && typeof ev === 'object') ? (Number(ev.duration) || 0) : 0;
            var epct = (ev && typeof ev === 'object')
              ? Math.max(0, Math.min(100, Number(ev.percent) || (ed > 0 ? (et / ed) * 100 : 0)))
              : 0;
            if (et <= 0 && epct <= 0 && eTs <= 0) continue;
            var isBetter = false;
            if (!best) {
              isBetter = true;
            } else if (eTs > 0 && best.ts > 0) {
              if (eTs > best.ts) isBetter = true;
              else if (eTs === best.ts && (s > best.s || (s === best.s && e > best.e))) isBetter = true;
            } else if (eTs > 0 && best.ts === 0) {
              isBetter = true;
            } else if (eTs === 0 && best.ts === 0) {
              if (s > best.s || (s === best.s && e > best.e)) isBetter = true;
            }
            if (isBetter) {
              best = { s: s, e: e, time: et, dur: ed, pct: epct, ts: eTs };
              bestMatchedName = candName;
            }
            foundEp = true;
            seasonHadHit = true;
            emptyStreakAfterHit = 0;
            break;
          }
          if (!foundEp) {
            if (!seasonHadHit && e >= 40) break;
            if (seasonHadHit) {
              emptyStreakAfterHit += 1;
              if (e >= 40 && emptyStreakAfterHit >= 12) break;
            }
          }
        }
      }
      origName = bestMatchedName;

      if (!best) { cardProgressCache[cacheKey] = null; return null; }

      var isFinished = best.pct >= 90;
      var targetS = best.s;
      var targetE = isFinished ? (best.e + 1) : best.e;

      // Проверяем кэш названий серий сезона из TMDB
      var curSeasonMeta = epSeasonMetaCache[card.id + '_' + best.s];
      if (!curSeasonMeta) { try { requestSeasonEpisodeNames(card.id, best.s); } catch (errMeta1) {} }

      if (isFinished && curSeasonMeta && curSeasonMeta.count > 0 && targetE > curSeasonMeta.count) {
        if (best.s < maxSeasons) {
          targetS = best.s + 1;
          targetE = 1;
        }
      }

      var targetSeasonMeta = epSeasonMetaCache[card.id + '_' + targetS];
      if (!targetSeasonMeta) { try { requestSeasonEpisodeNames(card.id, targetS); } catch (errMeta2) {} }
      var epName = (targetSeasonMeta && targetSeasonMeta.names && targetSeasonMeta.names[String(targetE)]) || '';

      var code = 'S' + pad2Num(targetS) + 'E' + pad2Num(targetE);
      var targetHash = String(Lampa.Utils.hash([targetS, targetE, origName].join('')));
      var tvRes = isFinished ? {
        isTv: true,
        isNext: true,
        percent: 0,
        season: targetS,
        episode: targetE,
        lastSeason: best.s,
        lastEp: best.e,
        targetHash: targetHash,
        code: code,
        label: 'Далее: ' + code + (epName ? (' · ' + epName) : '')
      } : {
        isTv: true,
        isNext: false,
        percent: best.pct,
        season: targetS,
        episode: targetE,
        lastSeason: best.s,
        lastEp: best.e,
        targetHash: targetHash,
        code: code,
        label: code + ' · ' + formatSecondsClock(best.time) + (epName ? (' · ' + epName) : '')
      };
      if (targetSeasonMeta) cardProgressCache[cacheKey] = tvRes;
      return tvRes;
    } catch (e) {
      return null;
    }
  }

  function resolveTargetEpisodeForAutoPlay(card) {
    try {
      var prog = resolveWatchingCardProgress(card);
      if (!prog || !prog.isTv || (!prog.targetHash && !prog.episode)) return null;
      return {
        hash: prog.targetHash,
        season: prog.season || 1,
        episode: prog.episode || 0,
        isNext: !!prog.isNext,
        label: prog.isNext ? ('Запускаю следующую: ' + prog.code) : ('Продолжаю ' + prog.label)
      };
    } catch (e) {
      return null;
    }
  }

  function hookTimelineGoldenHighlight() {
    try {
      if (window.Lampa && Lampa.Timeline && typeof Lampa.Timeline.render === 'function' && !Lampa.Timeline.render._ruGoldPatched) {
        var origRender = Lampa.Timeline.render;
        var wrappedRender = function (view) {
          var res = origRender.apply(this, arguments);
          try {
            if (view && view.hash && res && typeof res.attr === 'function') {
              res.attr('data-ru-tl-hash', String(view.hash));
              scheduleHighlightLastTorrentEpisode();
            }
          } catch (err) {}
          return res;
        };
        wrappedRender._ruGoldPatched = true;
        Lampa.Timeline.render = wrappedRender;
      }

      if (window.Lampa && Lampa.Timeline && Lampa.Timeline.listener && !Lampa.Timeline.listener._ruGoldFollowed) {
        Lampa.Timeline.listener._ruGoldFollowed = true;
        Lampa.Timeline.listener.follow('update', function (e) {
          try {
            var d = e && e.data;
            if (d && d.hash && ((Number(d.time) || 0) > 0 || (Number(d.percent) || 0) > 0)) {
              setLastPlayedTimelineHash(d.hash);
              scheduleHighlightLastTorrentEpisode();
            }
          } catch (err) {}
        });
      }

      // Дополнительно перехватываем Lampa.Timeline.update напрямую (на случай, если форк/плеер не шлёт listener.update)
      if (window.Lampa && Lampa.Timeline && typeof Lampa.Timeline.update === 'function' && !Lampa.Timeline.update._ruTsWrapped) {
        var origTlUpdate = Lampa.Timeline.update;
        var wrappedTlUpdate = function (data) {
          try {
            if (data && data.hash && ((Number(data.time) || 0) > 0 || (Number(data.percent) || 0) > 0)) {
              setLastPlayedTimelineHash(data.hash);
            }
          } catch (eU) {}
          return origTlUpdate.apply(this, arguments);
        };
        wrappedTlUpdate._ruTsWrapped = true;
        Lampa.Timeline.update = wrappedTlUpdate;
      }

      // Перехватываем Lampa.Player.play — фиксируем timestamp сразу при запуске ЛЮБОЙ серии (даже если пользователь позже остановит её на 1-й минуте)
      if (window.Lampa && Lampa.Player && typeof Lampa.Player.play === 'function' && !Lampa.Player.play._ruTsWrapped) {
        var origPlayerPlay = Lampa.Player.play;
        var wrappedPlayerPlay = function (obj) {
          try {
            var tlH = obj && obj.timeline && obj.timeline.hash ? String(obj.timeline.hash) : '';
            if (tlH) setLastPlayedTimelineHash(tlH);
          } catch (eP) {}
          return origPlayerPlay.apply(this, arguments);
        };
        wrappedPlayerPlay._ruTsWrapped = true;
        Lampa.Player.play = wrappedPlayerPlay;
      }

      // Отслеживаем реальные изменения file_view в Lampa.Storage (ловит обновления даже от внешнего Android-плеера!)
      if (window.Lampa && Lampa.Storage && Lampa.Storage.listener && !Lampa.Storage.listener._ruFvDiffFollowed) {
        Lampa.Storage.listener._ruFvDiffFollowed = true;
        var prevFvSnap = {};
        try {
          var initFv = readLampaFileView();
          if (initFv && typeof initFv === 'object') {
            Object.keys(initFv).forEach(function (k) {
              var v = initFv[k];
              if (v && typeof v === 'object') prevFvSnap[k] = String(v.time || 0) + ':' + String(v.percent || 0);
            });
          }
        } catch (eInit) {}
        Lampa.Storage.listener.follow('change', function (e) {
          try {
            if (!e || e.name !== 'file_view') return;
            invalidateFileViewCache();
            var curFv = readLampaFileView(true);
            if (!curFv || typeof curFv !== 'object') return;
            var nowTs = Date.now();
            var tsMap = null;
            var changedAny = false;
            var keys = Object.keys(curFv);
            for (var i = 0; i < keys.length; i++) {
              var k = keys[i];
              var v = curFv[k];
              if (!v || typeof v !== 'object') continue;
              var sig = String(v.time || 0) + ':' + String(v.percent || 0);
              if (prevFvSnap[k] !== sig) {
                prevFvSnap[k] = sig;
                if ((Number(v.time) || 0) > 0 || (Number(v.percent) || 0) > 0) {
                  if (!tsMap) tsMap = getTimelineTsMap();
                  tsMap[k] = nowTs;
                  lastPlayedTimelineHash = k;
                  changedAny = true;
                }
              }
            }
            if (changedAny && tsMap) {
              saveTimelineTsMap(tsMap);
              try { Lampa.Storage.set(PLUGIN_ID + '_last_tl_hash', lastPlayedTimelineHash); } catch (eS) {}
            }
          } catch (errDiff) {}
        });
      }
    } catch (e) {
      logWarn('hookTimelineGoldenHighlight', e);
    }
  }

  // --- Публичные парсеры (без сервера): меню, проверка доступности, авто-резерв, Play → торренты ---

  var PUBLIC_PARSERS = [
    { id: 'lampa_app', name: 'Lampa.app', url: 'lampa.app', key: '', protocol: 'https' },
    { id: 'jacred_xyz', name: 'JacRed.xyz', url: 'jacred.xyz', key: '', protocol: 'https' },
    { id: 'jacred_ru', name: 'Jac-Red.ru', url: 'jac-red.ru', key: '', protocol: 'https' },
    { id: 'jacred_pro', name: 'JacRed.pro', url: 'jacred.pro', key: '', protocol: 'https' },
    { id: 'jacred_viewbox', name: 'JacRed Viewbox', url: 'jacred.viewbox.dev', key: 'viewbox', protocol: 'https' },
    { id: 'jr_maxvol', name: 'JR Maxvol', url: 'jr.maxvol.pro', key: '', protocol: 'https' },
    { id: 'altjacred', name: 'AltJacRed', url: 'altjacred.duckdns.org', key: '', protocol: 'https' }
  ];

  var parserHealthMap = {};
  var PARSER_HEALTH_CACHE_KEY = PLUGIN_ID + '_parser_health_cache';
  var PARSER_HEALTH_TTL_MS = 30 * 60 * 1000;
  var PARSER_FAIL_COOLDOWN_MS = 10 * 60 * 1000;
  var PARSER_CHECK_TIMEOUT_MS = 4000;
  var _gentleParserWarmupRunning = false;

  function loadParserHealthCache() {
    try {
      if (!window.Lampa || !Lampa.Storage) return;
      var raw = Lampa.Storage.get(PARSER_HEALTH_CACHE_KEY, '');
      var parsed = typeof raw === 'string' ? (raw ? JSON.parse(raw) : null) : raw;
      if (!parsed || typeof parsed !== 'object') return;
      var now = Date.now();
      Object.keys(parsed).forEach(function (id) {
        var r = parsed[id];
        if (!r || typeof r !== 'object' || !r.checkedAt) return;
        if ((now - Number(r.checkedAt)) <= PARSER_HEALTH_TTL_MS && r.status !== 'checking') {
          parserHealthMap[id] = {
            status: String(r.status || 'unknown'),
            ms: Number(r.ms) || 0,
            checkedAt: Number(r.checkedAt) || now,
            failUntil: Number(r.failUntil) || 0
          };
        }
      });
    } catch (e) {}
  }

  function saveParserHealthCache() {
    try {
      if (!window.Lampa || !Lampa.Storage) return;
      var out = {};
      var now = Date.now();
      Object.keys(parserHealthMap).forEach(function (id) {
        var r = parserHealthMap[id];
        if (!r || r.status === 'checking' || !r.checkedAt) return;
        if ((now - Number(r.checkedAt)) <= PARSER_HEALTH_TTL_MS) {
          out[id] = {
            status: r.status,
            ms: r.ms || 0,
            checkedAt: r.checkedAt,
            failUntil: r.failUntil || 0
          };
        }
      });
      Lampa.Storage.set(PARSER_HEALTH_CACHE_KEY, JSON.stringify(out));
    } catch (e) {}
  }

  function isParserHealthFresh(id) {
    var r = parserHealthMap[id];
    if (!r || !r.checkedAt || r.status === 'checking') return false;
    return (Date.now() - Number(r.checkedAt)) <= PARSER_HEALTH_TTL_MS;
  }

  function markParserHealth(id, ok, ms) {
    if (!id) return;
    var latency = Math.max(1, Number(ms) || 0);
    var now = Date.now();
    parserHealthMap[id] = {
      status: ok ? (latency > 2500 ? 'slow' : 'ok') : 'fail',
      ms: latency || (ok ? 200 : 0),
      checkedAt: now,
      failUntil: ok ? 0 : (now + PARSER_FAIL_COOLDOWN_MS)
    };
    saveParserHealthCache();
  }

  function isPlayerCurrentlyActive() {
    try {
      return !!(window.Lampa && Lampa.Player && typeof Lampa.Player.opened === 'function' && Lampa.Player.opened());
    } catch (e) {
      return false;
    }
  }
  var PARSER_SEARCH_TIMEOUT_MS = 7000;

  function isPlayDirectTorrentsEnabled() {
    return getBool('play_direct_torrents', true);
  }

  function isParserAutoFallbackEnabled() {
    return getBool('parser_auto_fallback', true);
  }

  function getParserById(id) {
    for (var i = 0; i < PUBLIC_PARSERS.length; i++) {
      if (PUBLIC_PARSERS[i].id === id) return PUBLIC_PARSERS[i];
    }
    return null;
  }

  function getPrimaryParserId() {
    try {
      var saved = String(Lampa.Storage.get(PLUGIN_ID + '_parser_active_id', '') || '').trim();
      if (saved && getParserById(saved)) return saved;
    } catch (e) {}
    return PUBLIC_PARSERS[0].id;
  }

  function setPrimaryParserId(id) {
    var p = getParserById(id);
    if (!p) return;
    try { Lampa.Storage.set(PLUGIN_ID + '_parser_active_id', p.id); } catch (e) {}
    applyParserToLampa(p);
  }

  function getPrimaryParser() {
    return getParserById(getPrimaryParserId()) || PUBLIC_PARSERS[0];
  }

  function getBackupParserIds() {
    var primaryId = getPrimaryParserId();
    try {
      var raw = Lampa.Storage.get(PLUGIN_ID + '_parser_backup_ids', null);
      if (typeof raw === 'string') {
        try { raw = JSON.parse(raw); } catch (e) { raw = null; }
      }
      if (Array.isArray(raw)) {
        var out = [];
        for (var i = 0; i < raw.length; i++) {
          var id = String(raw[i] || '');
          if (id && id !== primaryId && getParserById(id) && out.indexOf(id) === -1) out.push(id);
        }
        return out;
      }
    } catch (e) {}
    var def = [];
    for (var j = 0; j < PUBLIC_PARSERS.length; j++) {
      if (PUBLIC_PARSERS[j].id !== primaryId) def.push(PUBLIC_PARSERS[j].id);
    }
    return def;
  }

  function setBackupParserIds(ids) {
    var clean = [];
    var primaryId = getPrimaryParserId();
    if (Array.isArray(ids)) {
      for (var i = 0; i < ids.length; i++) {
        var id = String(ids[i] || '');
        if (id && id !== primaryId && getParserById(id) && clean.indexOf(id) === -1) clean.push(id);
      }
    }
    try { Lampa.Storage.set(PLUGIN_ID + '_parser_backup_ids', clean); } catch (e) {}
  }

  function getFullParserUrl(parserObj) {
    if (!parserObj || !parserObj.url) return '';
    var u = String(parserObj.url).trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(u)) return u;
    return (parserObj.protocol || 'https') + '://' + u;
  }

  function applyParserToLampa(parserObj) {
    if (!parserObj || !window.Lampa || !Lampa.Storage) return;
    try {
      Lampa.Storage.set('parser_use', true);
      Lampa.Storage.set('parser_torrent_type', 'jackett');
      Lampa.Storage.set('jackett_url', getFullParserUrl(parserObj));
      Lampa.Storage.set('jackett_key', parserObj.key || '');
      if (!Lampa.Storage.get('jackett_interview', '')) {
        Lampa.Storage.set('jackett_interview', 'healthy');
      }
    } catch (e) {
      logWarn('applyParserToLampa', e);
    }
  }

  function ensureParserConfigured() {
    try {
      if (!window.Lampa || !Lampa.Storage) return;
      var parserUse = Lampa.Storage.get('parser_use', false);
      var curUrl = String(Lampa.Storage.get('jackett_url', '') || '').trim();
      var userPicked = String(Lampa.Storage.get(PLUGIN_ID + '_parser_active_id', '') || '').trim();
      if (!parserUse || !curUrl || !userPicked) {
        applyParserToLampa(getPrimaryParser());
      }
    } catch (e) {
      logWarn('ensureParserConfigured', e);
    }
  }

  function detectTrackTimecodeStorageKey() {
    try {
      if (window.Lampa && Lampa.Template && typeof Lampa.Template.get === 'function') {
        var html = Lampa.Template.get('settings_server', {}, true);
        if (typeof html === 'string' && html.length) {
          var m = html.match(/data-name=["']([^"']*timecode[^"']*)["']/i);
          if (m && m[1]) return m[1];
        }
      }
    } catch (e) {}
    return 'torrserver_tracktimecode';
  }

  function applyTorrserverDefaults() {
    try {
      if (!window.Lampa || !Lampa.Storage) return;
      Lampa.Storage.set('internal_torrclient', true);
      Lampa.Storage.set('torrserver_use_link', 'one');
      Lampa.Storage.set('torrserver_url', 'http://localhost:8090');
      Lampa.Storage.set('torrserver_savedb', true);
      Lampa.Storage.set('torrserver_preload', true);
      var tcKey = detectTrackTimecodeStorageKey();
      Lampa.Storage.set(tcKey, true);
      if (tcKey !== 'torrserver_tracktimecode') {
        Lampa.Storage.set('torrserver_tracktimecode', true);
      }
      var isAndroid = !!(window.Lampa && Lampa.Platform && typeof Lampa.Platform.is === 'function' && Lampa.Platform.is('android'));
      if (isAndroid) {
        Lampa.Storage.set('player_torrent', 'android');
      }
    } catch (e) {
      logWarn('applyTorrserverDefaults', e);
    }
  }

  function ensureTorrserverConfigured() {
    try {
      if (!window.Lampa || !Lampa.Storage) return;
      var applied = Lampa.Storage.get(PLUGIN_ID + '_ts_defaults_v78', false);
      var curUrl = String(Lampa.Storage.get('torrserver_url', '') || '').trim();
      if (!applied || !curUrl) {
        applyTorrserverDefaults();
        Lampa.Storage.set(PLUGIN_ID + '_ts_defaults_v78', true);
      }
    } catch (e) {
      logWarn('ensureTorrserverConfigured', e);
    }
  }

  function getActiveTorrserverUrl() {
    try {
      var useLink = String(Lampa.Storage.get('torrserver_use_link', 'one') || 'one');
      var u = useLink === 'two'
        ? String(Lampa.Storage.get('torrserver_url_two', '') || '')
        : String(Lampa.Storage.get('torrserver_url', '') || '');
      u = u.trim().replace(/\/+$/, '');
      if (!u) return 'http://localhost:8090';
      if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
      return u;
    } catch (e) {
      return 'http://localhost:8090';
    }
  }

  function checkTorrserverAlive(cb) {
    var baseUrl = getActiveTorrserverUrl();
    var settled = false;
    function done(ok) {
      if (settled) return;
      settled = true;
      if (typeof cb === 'function') cb(ok, baseUrl);
    }
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', baseUrl + '/echo', true);
      xhr.timeout = 1300;
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        done(xhr.status >= 200 && xhr.status < 400);
      };
      xhr.ontimeout = function () { done(false); };
      xhr.onerror = function () { done(false); };
      xhr.send();
    } catch (e) {
      done(false);
    }
  }

  function tryNativeWakeTorrserver() {
    try {
      var bridges = [window.Lampa && Lampa.Android, window.AndroidJS];
      var methods = ['startTorrServer', 'openTorrServer', 'torrserverStart', 'startTorrServe'];
      for (var i = 0; i < bridges.length; i++) {
        var b = bridges[i];
        if (!b) continue;
        for (var j = 0; j < methods.length; j++) {
          if (typeof b[methods[j]] === 'function') {
            b[methods[j]]();
            return true;
          }
        }
      }
    } catch (e) {}
    return false;
  }

  var lastTorrserverAliveAt = 0;

  function ensureTorrserverReadyThen(onReady) {
    if (typeof onReady !== 'function') return;
    var baseUrl = getActiveTorrserverUrl();
    // Проверяем /echo только для локального TorrServer (чтобы не было ложных CORS-ошибок на удалённых серверах)
    if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(baseUrl)) {
      onReady();
      return;
    }
    // Если TorrServer отвечал в последние 60 секунд — не тратим время на повторный сетевой пинг
    if (lastTorrserverAliveAt && (Date.now() - lastTorrserverAliveAt < 60000)) {
      onReady();
      return;
    }
    checkTorrserverAlive(function (alive) {
      if (alive) {
        lastTorrserverAliveAt = Date.now();
        onReady();
        return;
      }
      if (tryNativeWakeTorrserver()) {
        noty('Запускаю TorrServer…');
        setTimeout(function () {
          checkTorrserverAlive(function (aliveAfterWake) {
            if (aliveAfterWake) onReady();
            else showTorrserverOfflineDialog(baseUrl, onReady);
          });
        }, 1600);
        return;
      }
      showTorrserverOfflineDialog(baseUrl, onReady);
    });
  }

  function showTorrserverOfflineDialog(baseUrl, onReady) {
    if (!window.Lampa || !Lampa.Select) {
      noty('TorrServer не запущен (' + baseUrl + ')');
      onReady();
      return;
    }
    var items = [
      { title: '🔄 Повторить запуск', subtitle: 'Запустите TorrServe на устройстве и нажмите «Повторить»', action: 'retry' },
      { title: '⏩ Всё равно попробовать открыть', subtitle: 'Передать торрент напрямую без проверки ' + baseUrl.replace(/^https?:\/\//i, ''), action: 'force' }
    ];
    Lampa.Select.show({
      title: 'TorrServer не запущен (' + baseUrl.replace(/^https?:\/\//i, '') + ')',
      _ru_custom_select: true,
      items: items,
      onSelect: function (a) {
        if (!a) return;
        if (a.action === 'retry') {
          ensureTorrserverReadyThen(onReady);
        } else if (a.action === 'force') {
          onReady();
        }
      },
      onBack: function () { backToController('content'); }
    });
  }

  function formatParserHealthLabel(id) {
    var st = parserHealthMap[id];
    if (!st) return '⚪ Не проверен';
    if (st.status === 'checking') return '⏳ Проверка…';
    if (st.status === 'ok') return '🟢 Онлайн (' + st.ms + ' мс)';
    if (st.status === 'slow') return '🟡 Медленно (' + st.ms + ' мс)';
    if (st.status === 'fail') return '🔴 Недоступен';
    return '⚪ Не проверен';
  }

  function checkParserHealth(parserObj, cb) {
    if (!parserObj) { if (cb) cb(null); return; }
    var startAt = Date.now();
    parserHealthMap[parserObj.id] = { status: 'checking', ms: 0, checkedAt: startAt, failUntil: 0 };
    var testUrl = getFullParserUrl(parserObj) + '/api/v2.0/indexers/all/results?apikey=' + encodeURIComponent(parserObj.key || '') + '&Query=matrix';
    var settled = false;

    function finish(ok) {
      if (settled) return;
      settled = true;
      var ms = Math.max(1, Date.now() - startAt);
      var rec = {
        status: ok ? (ms > 2500 ? 'slow' : 'ok') : 'fail',
        ms: ms,
        checkedAt: Date.now(),
        failUntil: ok ? 0 : (Date.now() + PARSER_FAIL_COOLDOWN_MS)
      };
      parserHealthMap[parserObj.id] = rec;
      saveParserHealthCache();
      if (cb) cb(rec);
    }

    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', testUrl, true);
      xhr.timeout = PARSER_CHECK_TIMEOUT_MS;
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        var ok = xhr.status >= 200 && xhr.status < 300;
        if (ok && xhr.responseText) {
          try {
            var parsed = JSON.parse(xhr.responseText);
            ok = !!(parsed && (Array.isArray(parsed.Results) || typeof parsed === 'object'));
          } catch (je) {
            ok = false;
          }
        }
        finish(ok);
      };
      xhr.ontimeout = function () { finish(false); };
      xhr.onerror = function () { finish(false); };
      xhr.send();
    } catch (e) {
      finish(false);
    }
  }

  function checkAllParsersHealth(onDone) {
    var total = PUBLIC_PARSERS.length;
    var done = 0;
    var results = {};
    for (var i = 0; i < total; i++) {
      (function (p) {
        checkParserHealth(p, function (rec) {
          results[p.id] = rec;
          done += 1;
          if (done >= total && typeof onDone === 'function') {
            onDone(results);
          }
        });
      })(PUBLIC_PARSERS[i]);
    }
  }

  function pickFastestLiveParser(cb) {
    checkAllParsersHealth(function (results) {
      var best = null;
      var bestMs = Infinity;
      var liveCount = 0;
      for (var i = 0; i < PUBLIC_PARSERS.length; i++) {
        var p = PUBLIC_PARSERS[i];
        var r = results[p.id];
        if (r && (r.status === 'ok' || r.status === 'slow')) {
          liveCount += 1;
          if (r.ms < bestMs) {
            bestMs = r.ms;
            best = p;
          }
        }
      }
      if (typeof cb === 'function') cb(best, liveCount, PUBLIC_PARSERS.length);
    });
  }

  function runGentleParsersWarmup(forceAll, onDone) {
    if (_gentleParserWarmupRunning) {
      if (typeof onDone === 'function') onDone();
      return;
    }
    var queue = [];
    for (var i = 0; i < PUBLIC_PARSERS.length; i++) {
      var p = PUBLIC_PARSERS[i];
      if (!p) continue;
      if (forceAll || !isParserHealthFresh(p.id)) {
        queue.push(p);
      }
    }
    if (!queue.length) {
      if (typeof onDone === 'function') onDone();
      return;
    }
    _gentleParserWarmupRunning = true;
    function step(idx) {
      if (idx >= queue.length) {
        _gentleParserWarmupRunning = false;
        if (typeof onDone === 'function') onDone();
        return;
      }
      // Не мешаем воспроизведению: если открыт плеер — откладываем оставшиеся проверки
      if (!forceAll && isPlayerCurrentlyActive()) {
        _gentleParserWarmupRunning = false;
        return;
      }
      var cur = queue[idx];
      if (!forceAll && isParserHealthFresh(cur.id)) {
        step(idx + 1);
        return;
      }
      checkParserHealth(cur, function () {
        setTimeout(function () { step(idx + 1); }, 350);
      });
    }
    step(0);
  }

// === MODULE: 06_torrents_parser.js — Единый перехватчик Parser.get, автовыбор торрента, меню «Действие», клиенты ===
  function initPublicParsers() {
    try {
      loadParserHealthCache();
      ensureParserConfigured();
      ensureTorrserverConfigured();
      // 1) Тихая проверка основного парсера (только если кэш устарел или пуст): если мёртв — автоподбор живого запасного
      setTimeout(function () {
        if (isPlayerCurrentlyActive()) return;
        var primary = getPrimaryParser();
        function handlePrimaryResult(rec) {
          if (rec && (rec.status === 'ok' || rec.status === 'slow')) return;
          if (!isParserAutoFallbackEnabled()) return;
          var backups = getBackupParserIds();
          function tryNextBackup(idx) {
            if (idx >= backups.length) return;
            var bp = getParserById(backups[idx]);
            if (!bp) { tryNextBackup(idx + 1); return; }
            checkParserHealth(bp, function (brec) {
              if (brec && (brec.status === 'ok' || brec.status === 'slow')) {
                applyParserToLampa(bp);
              } else {
                tryNextBackup(idx + 1);
              }
            });
          }
          tryNextBackup(0);
        }
        if (primary && isParserHealthFresh(primary.id)) {
          handlePrimaryResult(parserHealthMap[primary.id]);
        } else {
          checkParserHealth(primary, handlePrimaryResult);
        }
      }, 2800);

      // 2) Щадящий последовательный фоновый прогрев остальных парсеров через 10 с (по 1 запросу, пропуск при открытом плеере, TTL 30 мин)
      setTimeout(function () {
        if (!isPlayerCurrentlyActive()) {
          runGentleParsersWarmup(false);
        }
      }, 10000);
    } catch (e) {
      logWarn('initPublicParsers', e);
    }
  }

  function buildParserFallbackChain() {
    var chain = [];
    var primary = getPrimaryParser();
    if (primary) chain.push(primary);
    if (isParserAutoFallbackEnabled()) {
      var bIds = getBackupParserIds();
      var now = Date.now();
      var healthyBackups = [];
      var cooledBackups = [];
      for (var i = 0; i < bIds.length; i++) {
        var bp = getParserById(bIds[i]);
        if (!bp || (primary && bp.id === primary.id)) continue;
        var h = parserHealthMap[bp.id];
        if (h && h.failUntil && h.failUntil > now) cooledBackups.push(bp);
        else healthyBackups.push(bp);
      }
      chain = chain.concat(healthyBackups, cooledBackups);
    }
    return chain;
  }

  function captureParserTorrentResults(data) {
    try {
      var arr = Array.isArray(data) ? data : (data && Array.isArray(data.Results) ? data.Results : []);
      lastParserTorrentResults = arr.slice();
      if (arr.length && typeof injectQuickPickRowIntoTorrentsScreen === 'function') {
        scheduleUiTask('tor_quick_row_1', injectQuickPickRowIntoTorrentsScreen, 130);
        scheduleUiTask('tor_quick_row_2', injectQuickPickRowIntoTorrentsScreen, 480);
      }
    } catch (eCap) {
      logWarn('captureParserTorrentResults', eCap);
    }
  }

  var tmdbSearchHintsCache = {};

  function resolveTmdbSearchHints(queryText, onDone) {
    var q = String(queryText || '').trim();
    var key = q.toLowerCase();
    if (!q || q.length < 2) { onDone([]); return; }
    if (tmdbSearchHintsCache[key] && (Date.now() - tmdbSearchHintsCache[key].ts) < 15 * 60 * 1000) {
      onDone(tmdbSearchHintsCache[key].hints);
      return;
    }
    if (!window.Lampa || !Lampa.Api || !Lampa.Api.sources || !Lampa.Api.sources.tmdb || typeof Lampa.Api.sources.tmdb.get !== 'function') {
      onDone([]);
      return;
    }
    var settled = false;
    var guard = setTimeout(function () {
      if (settled) return;
      settled = true;
      onDone([]);
    }, 2200);

    function finish(hints) {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      var arr = Array.isArray(hints) ? hints : [];
      if (arr.length) tmdbSearchHintsCache[key] = { ts: Date.now(), hints: arr };
      onDone(arr);
    }

    try {
      Lampa.Api.sources.tmdb.get(
        'search/multi?query=' + encodeURIComponent(q),
        { page: 1 },
        function (json) {
          try {
            var raw = (json && Array.isArray(json.results)) ? json.results : [];
            var media = raw.filter(function (it) {
              if (!it || it.media_type === 'person') return false;
              return !!(it.title || it.name || it.original_title || it.original_name);
            });
            var qLow = q.toLowerCase();
            media.sort(function (a, b) {
              var at = String(a.title || a.name || '').toLowerCase();
              var bt = String(b.title || b.name || '').toLowerCase();
              var aPref = at.indexOf(qLow) === 0 ? 2 : (at.indexOf(qLow) !== -1 ? 1 : 0);
              var bPref = bt.indexOf(qLow) === 0 ? 2 : (bt.indexOf(qLow) !== -1 ? 1 : 0);
              if (bPref !== aPref) return bPref - aPref;
              return (Number(b.popularity) || 0) - (Number(a.popularity) || 0);
            });
            var hints = [];
            var seenT = {};
            for (var i = 0; i < media.length && hints.length < 2; i++) {
              var m = media[i];
              var mTitle = String(m.title || m.name || '').trim();
              var mOrig = String(m.original_title || m.original_name || mTitle).trim();
              var dateStr = String(m.release_date || m.first_air_date || '');
              var ym = dateStr.match(/^(\d{4})/);
              var mYear = ym ? ym[1] : '';
              var isTv = m.media_type === 'tv' || !!m.first_air_date || !!m.name && !m.title;
              var sig = (mTitle.toLowerCase() + '|' + mYear);
              if (!mTitle || seenT[sig]) continue;
              seenT[sig] = true;
              var cleanTmdbCard = {
                id: Number(m.id) || 0,
                media_type: isTv ? 'tv' : 'movie',
                title: isTv ? undefined : mTitle,
                name: isTv ? mTitle : undefined,
                original_title: isTv ? undefined : mOrig,
                original_name: isTv ? mOrig : undefined,
                release_date: isTv ? undefined : String(m.release_date || ''),
                first_air_date: isTv ? String(m.first_air_date || '') : undefined,
                poster_path: String(m.poster_path || ''),
                backdrop_path: String(m.backdrop_path || ''),
                vote_average: Number(m.vote_average) || 0,
                overview: String(m.overview || ''),
                genre_ids: Array.isArray(m.genre_ids) ? m.genre_ids.slice() : [],
                number_of_seasons: isTv ? (Number(m.number_of_seasons) || 1) : undefined,
                source: 'tmdb'
              };
              hints.push({
                title: mTitle,
                original_title: mOrig,
                year: mYear,
                is_serial: isTv ? 2 : 1,
                card: cleanTmdbCard
              });
            }
            finish(hints);
          } catch (eParse) {
            finish([]);
          }
        },
        function () { finish([]); }
      );
    } catch (eReq) {
      finish([]);
    }
  }

  function resolveTmdbPosterUrl(tmdbCard) {
    try {
      if (!tmdbCard) return '';
      var pp = String(tmdbCard.poster_path || '').trim();
      if (!pp) {
        var direct = String(tmdbCard.img || tmdbCard.poster || '').trim();
        return /^https?:\/\//i.test(direct) ? direct : '';
      }
      if (/^https?:\/\//i.test(pp)) return pp;
      if (pp.charAt(0) !== '/') pp = '/' + pp;
      if (window.Lampa && Lampa.TMDB && typeof Lampa.TMDB.image === 'function') {
        return Lampa.TMDB.image('t/p/w300' + pp);
      }
      return 'https://image.tmdb.org/t/p/w300' + pp;
    } catch (e) {
      return '';
    }
  }

  function getCachedTmdbCardForQuery(queryText, torrentTitle) {
    try {
      var key = String(queryText || '').trim().toLowerCase();
      var entry = tmdbSearchHintsCache[key];
      if (!entry || !Array.isArray(entry.hints) || !entry.hints.length) return null;
      var tl = String(torrentTitle || '').toLowerCase();
      if (tl && entry.hints.length > 1) {
        for (var i = 0; i < entry.hints.length; i++) {
          var h = entry.hints[i];
          if (!h || !h.card) continue;
          var ht = String(h.title || '').toLowerCase();
          var ho = String(h.original_title || '').toLowerCase();
          if ((ht && tl.indexOf(ht) !== -1) || (ho && tl.indexOf(ho) !== -1)) {
            return Object.assign({}, h.card);
          }
        }
      }
      return entry.hints[0] && entry.hints[0].card ? Object.assign({}, entry.hints[0].card) : null;
    } catch (e) {
      return null;
    }
  }

  var tmdbFullTvCache = {};

  function enrichTvCardBeforeTorrentStart(card, onReady) {
    try {
      if (!card || !card.id || !isCardTv(card)) {
        onReady(card);
        return;
      }
      if (Array.isArray(card.seasons) && card.seasons.length > 0) {
        onReady(card);
        return;
      }
      var cid = String(card.id);
      if (tmdbFullTvCache[cid]) {
        onReady(Object.assign({}, card, tmdbFullTvCache[cid]));
        return;
      }
      if (!window.Lampa || !Lampa.Api || !Lampa.Api.sources || !Lampa.Api.sources.tmdb || typeof Lampa.Api.sources.tmdb.get !== 'function') {
        var safeNoApi = Object.assign({}, card);
        safeNoApi.seasons = Array.isArray(safeNoApi.seasons) ? safeNoApi.seasons : [];
        onReady(safeNoApi);
        return;
      }
      var settled = false;
      var guard = setTimeout(function () {
        if (settled) return;
        settled = true;
        var fb = Object.assign({}, card);
        fb.seasons = Array.isArray(fb.seasons) ? fb.seasons : [];
        onReady(fb);
      }, 2500);

      Lampa.Api.sources.tmdb.get(
        'tv/' + cid,
        {},
        function (json) {
          if (settled) return;
          settled = true;
          clearTimeout(guard);
          if (json && json.id) {
            var full = Object.assign({}, card, json, { source: 'tmdb', media_type: 'tv' });
            if (!Array.isArray(full.seasons)) full.seasons = [];
            tmdbFullTvCache[cid] = full;
            onReady(Object.assign({}, full));
          } else {
            var fb2 = Object.assign({}, card);
            fb2.seasons = Array.isArray(fb2.seasons) ? fb2.seasons : [];
            onReady(fb2);
          }
        },
        function () {
          if (settled) return;
          settled = true;
          clearTimeout(guard);
          var fb3 = Object.assign({}, card);
          fb3.seasons = Array.isArray(fb3.seasons) ? fb3.seasons : [];
          onReady(fb3);
        }
      );
    } catch (e) {
      logWarn('enrichTvCardBeforeTorrentStart', e);
      onReady(card);
    }
  }

  function dedupeAndSortTorrentResults(list) {
    var out = [];
    var seen = {};
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (!t || typeof t !== 'object') continue;
      var mag = String(t.MagnetUri || t.magnet || '').trim().toLowerCase();
      var hm = mag.match(/btih:([a-f0-9]{32,40})/i);
      var hash = String(t.Hash || t.hash || (hm ? hm[1] : '')).trim().toLowerCase();
      var titleKey = String(t.Title || t.title || '').trim().toLowerCase() + '|' + String(t.Size || t.size || '');
      var k = hash || mag || String(t.Guid || t.Link || '') || titleKey;
      if (!k || seen[k]) continue;
      seen[k] = true;
      out.push(t);
    }
    out.sort(function (a, b) {
      return (Number(b.Seeders || b.seeders || 0) || 0) - (Number(a.Seeders || a.seeders || 0) || 0);
    });
    return out;
  }

  function queryFreeTextTorrentsFromParsers(queryText, onSuccess, onFail) {
    try {
      var q = String(queryText || '').trim();
      if (!q) { if (typeof onFail === 'function') onFail(); return; }
      var chain = isParserAutoFallbackEnabled() ? buildParserFallbackChain() : [getPrimaryParser()].filter(Boolean);
      var customUrl = String((window.Lampa && Lampa.Storage && Lampa.Storage.get('jackett_url', '')) || '').trim();
      var customKey = String((window.Lampa && Lampa.Storage && Lampa.Storage.get('jackett_key', '')) || '').trim();
      if (!chain.length && customUrl) {
        chain = [{ id: 'custom', name: 'Текущий парсер', url: customUrl, key: customKey }];
      }
      if (!chain.length) { if (typeof onFail === 'function') onFail(); return; }

      function fetchJsonArray(u, cb) {
        var doneCalled = false;
        function finishArr(arr) {
          if (doneCalled) return;
          doneCalled = true;
          cb(Array.isArray(arr) ? arr : []);
        }
        var tmr = setTimeout(function () { finishArr([]); }, 6500);
        function handleRaw(rawText) {
          clearTimeout(tmr);
          try {
            var parsed = typeof rawText === 'string' ? JSON.parse(rawText) : rawText;
            var arr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.Results) ? parsed.Results : []);
            finishArr(arr);
            return;
          } catch (eP) {}
          finishArr([]);
        }
        try {
          if (window.Lampa && typeof Lampa.Reguest === 'function') {
            var req = new Lampa.Reguest();
            req.silent(u, handleRaw, function () { clearTimeout(tmr); finishArr([]); }, false, { dataType: 'text' });
            return;
          }
          var xhr = new XMLHttpRequest();
          xhr.open('GET', u, true);
          xhr.timeout = 6500;
          xhr.onload = function () {
            if (xhr.status >= 200 && xhr.status < 300) handleRaw(xhr.responseText || '{}');
            else { clearTimeout(tmr); finishArr([]); }
          };
          xhr.onerror = function () { clearTimeout(tmr); finishArr([]); };
          xhr.ontimeout = function () { clearTimeout(tmr); finishArr([]); };
          xhr.send();
        } catch (eF) {
          clearTimeout(tmr);
          finishArr([]);
        }
      }

      // Обогащаем короткий запрос («Слово пацана») полным названием из TMDB («Слово пацана. Кровь на асфальте», год, тип),
      // т.к. JacRed/FileDB индексирует раздачи по полному каноническому названию и на короткий текст отдаёт 0–1 случайную запись.
      resolveTmdbSearchHints(q, function (hints) {
        function tryParserIdx(idx) {
          if (idx >= chain.length) {
            if (typeof onFail === 'function') onFail();
            return;
          }
          var p = chain[idx];
          var base = String((p && p.url) || '').trim().replace(/\/+$/, '');
          if (!base) { tryParserIdx(idx + 1); return; }
          if (!/^https?:\/\//i.test(base)) base = 'https://' + base;
          var apiKey = String((p && p.key) || customKey || '').trim();
          var reqStart = Date.now();

          var primaryUrls = [];
          for (var hIdx = 0; hIdx < hints.length; hIdx++) {
            var h = hints[hIdx];
            var cardUrl = base + '/api/v2.0/indexers/all/results?apikey=' + encodeURIComponent(apiKey) +
              '&Query=' + encodeURIComponent(h.title) +
              '&title=' + encodeURIComponent(h.title) +
              (h.original_title ? '&title_original=' + encodeURIComponent(h.original_title) : '') +
              (h.year ? '&year=' + encodeURIComponent(h.year) : '') +
              (h.is_serial ? '&is_serial=' + encodeURIComponent(String(h.is_serial)) : '');
            primaryUrls.push(cardUrl);
          }
          // Всегда добавляем и прямой текстовый запрос (для концертов, докфильмов и раздач вне TMDB)
          primaryUrls.push(
            base + '/api/v2.0/indexers/all/results?apikey=' + encodeURIComponent(apiKey) +
            '&Query=' + encodeURIComponent(q) + '&query=' + encodeURIComponent(q)
          );

          var collected = [];
          var pending = primaryUrls.length;
          primaryUrls.forEach(function (u) {
            fetchJsonArray(u, function (arr) {
              if (arr.length) collected = collected.concat(arr);
              pending -= 1;
              if (pending <= 0) {
                var merged = dedupeAndSortTorrentResults(collected);
                if (merged.length) {
                  if (p && p.id && typeof markParserHealth === 'function') markParserHealth(p.id, true, Date.now() - reqStart);
                  var payload = { Results: merged };
                  captureParserTorrentResults(payload);
                  if (typeof onSuccess === 'function') onSuccess(payload, p);
                  return;
                }
                // Резервный Native API v1.0, если v2.0 ничего не вернул
                var v1Url = base + '/api/v1.0/torrents?search=' + encodeURIComponent(q) + '&exact=false';
                fetchJsonArray(v1Url, function (v1Arr) {
                  var v1Merged = dedupeAndSortTorrentResults(v1Arr);
                  if (v1Merged.length) {
                    if (p && p.id && typeof markParserHealth === 'function') markParserHealth(p.id, true, Date.now() - reqStart);
                    var payload2 = { Results: v1Merged };
                    captureParserTorrentResults(payload2);
                    if (typeof onSuccess === 'function') onSuccess(payload2, p);
                    return;
                  }
                  if (p && p.id && typeof markParserHealth === 'function') markParserHealth(p.id, false, 0);
                  tryParserIdx(idx + 1);
                });
              }
            });
          });
        }
        tryParserIdx(0);
      });
    } catch (e) {
      logWarn('queryFreeTextTorrentsFromParsers', e);
      if (typeof onFail === 'function') onFail();
    }
  }

  function openInlineParserPicker(onPicked) {
    if (!window.Lampa || !Lampa.Select) return;
    // Если остались непроверенные парсеры — тихо допроверим их в фоне
    if (typeof runGentleParsersWarmup === 'function' && !_gentleParserWarmupRunning) {
      runGentleParsersWarmup(false);
    }
    var activeId = getPrimaryParserId();
    var items = PUBLIC_PARSERS.map(function (p) {
      var isCur = p.id === activeId;
      return {
        title: (isCur ? '✓ ' : '') + p.name,
        subtitle: p.url + ' · ' + formatParserHealthLabel(p.id),
        parser: p
      };
    });
    items.push({
      title: '🔄 Проверить все парсеры сейчас',
      subtitle: 'Обновить статус доступности и скорость ответа',
      _action: 'recheck_all'
    });
    Lampa.Select.show({
      title: 'Выбор парсера торрентов',
      _ru_custom_select: true,
      items: items,
      onSelect: function (a) {
        if (a && a._action === 'recheck_all') {
          noty('Проверяю все парсеры…');
          checkAllParsersHealth(function () {
            openInlineParserPicker(onPicked);
          });
          return;
        }
        if (a && a.parser) {
          setPrimaryParserId(a.parser.id);
          applyParserToLampa(a.parser);
          noty('Парсер: ' + a.parser.name);
          if (typeof onPicked === 'function') {
            setTimeout(function () { onPicked(a.parser); }, 80);
            return;
          }
        }
        backToController('content');
      },
      onBack: function () { backToController('content'); }
    });
  }

  function injectParserPickerButtonIntoTorrentsBar() {
    try {
      if (typeof window.$ !== 'function') return;
      var active = getActiveAct();
      if (!active || active.component !== 'torrents') return;
      var $render = active.activity && typeof active.activity.render === 'function' ? active.activity.render() : $('.activity--active');
      if (!$render || !$render.length) return;
      var $bar = $render.find('.torrent-filter').first();
      if (!$bar.length) $bar = $('.torrent-filter:not(.hide)').first();
      if (!$bar.length) return;
      var curP = getPrimaryParser();
      var label = '⚡ Парсер: ' + ((curP && curP.name) ? curP.name : 'Авто');
      var $existing = $bar.find('.ru-parser-picker-btn');
      if ($existing.length) {
        $existing.find('span').text(label);
        return;
      }
      var $btn = $('<div class="simple-button simple-button--filter selector ru-parser-picker-btn"><span></span></div>');
      $btn.find('span').text(label);
      $btn.on('hover:enter click', function () {
        openInlineParserPicker(function () {
          var actNow = getActiveAct();
          if (actNow && actNow.component === 'torrents' && typeof Lampa.Activity.replace === 'function') {
            Lampa.Activity.replace({
              url: actNow.url || '',
              title: actNow.title || 'Торренты',
              component: 'torrents',
              search: actNow.search || '',
              search_one: actNow.search_one || '',
              search_two: actNow.search_two || '',
              clarification: actNow.clarification,
              movie: actNow.movie,
              page: 1
            });
          } else {
            backToController('content');
          }
        });
      });
      $bar.append($btn);
      if (typeof injectQuickPickRowIntoTorrentsScreen === 'function') {
        injectQuickPickRowIntoTorrentsScreen();
      }
    } catch (e) {
      logWarn('injectParserPickerButtonIntoTorrentsBar', e);
    }
  }

  function patchSafeTmdbSeasons() {
    try {
      function sanitizeSeasonsPayload(data, requestedList) {
        var out = (data && typeof data === 'object') ? data : {};
        var keys = Object.keys(out);
        for (var i = 0; i < keys.length; i++) {
          var k = keys[i];
          var val = out[k];
          if (!val || typeof val !== 'object') {
            out[k] = { season_number: Number(k) || 1, episodes: [] };
          } else if (!Array.isArray(val.episodes)) {
            val.episodes = [];
          }
        }
        if (Array.isArray(requestedList)) {
          for (var j = 0; j < requestedList.length; j++) {
            var sn = String(requestedList[j]);
            if (!out[sn] || typeof out[sn] !== 'object') {
              out[sn] = { season_number: Number(sn) || 1, episodes: [] };
            } else if (!Array.isArray(out[sn].episodes)) {
              out[sn].episodes = [];
            }
          }
        }
        return out;
      }

      function wrapSeasonsFn(holder, label) {
        if (!holder || typeof holder.seasons !== 'function' || holder.seasons._ruSafeSeasonsWrapped) return;
        var origSeasons = holder.seasons;
        var wrapped = function (tv, from, oncomplite) {
          var safeTv = tv;
          if (tv && typeof tv === 'object' && (!Array.isArray(tv.seasons) || !tv.seasons.length)) {
            safeTv = Object.assign({}, tv);
            var ns = Number(safeTv.number_of_seasons || 1) || 1;
            safeTv.seasons = [];
            for (var sIdx = 1; sIdx <= Math.min(ns, 20); sIdx++) {
              safeTv.seasons.push({ season_number: sIdx, episode_count: 1 });
            }
          }
          var safeCb = typeof oncomplite === 'function'
            ? function (data) {
                try {
                  return oncomplite.call(this, sanitizeSeasonsPayload(data, from));
                } catch (eCb) {
                  logWarn('safeSeasons:' + label, eCb);
                  throw eCb;
                }
              }
            : oncomplite;
          return origSeasons.call(this, safeTv, from, safeCb);
        };
        wrapped._ruSafeSeasonsWrapped = true;
        holder.seasons = wrapped;
      }

      if (window.Lampa && Lampa.Api) {
        wrapSeasonsFn(Lampa.Api, 'api');
        if (Lampa.Api.sources && Lampa.Api.sources.tmdb) {
          wrapSeasonsFn(Lampa.Api.sources.tmdb, 'tmdb');
        }
      }
    } catch (e) {
      logWarn('patchSafeTmdbSeasons', e);
    }
  }

  function patchParserFallback() {
    try {
      if (!window.Lampa || !Lampa.Parser || typeof Lampa.Parser.get !== 'function' || Lampa.Parser.get._ruUnifiedPatched) return;
      var origGet = Lampa.Parser.get;

      var wrappedGet = function (params, oncomplite, onerror) {
        lastParserTorrentResults = [];
        var wrappedDirectOk = function (data) {
          captureParserTorrentResults(data);
          if (typeof oncomplite === 'function') return oncomplite.apply(this, arguments);
        };

        // Свободный поиск по строке (без TMDB-карточки, movie.id === 0):
        // Штатный Parser.jackett в Lampa без first_air_date принудительно шлёт is_serial=1 (только фильмы),
        // отрезая все сериалы. Ищем напрямую по всем типам раздач (фильмы + сериалы) через выбранный парсер!
        var isFreeTextQuery = !!(
          params &&
          params.movie &&
          (params.movie._ru_free_text_search || !params.movie.id || Number(params.movie.id) === 0) &&
          (params.search || params.search_one)
        );
        if (isFreeTextQuery) {
          var freeQ = String(params.search || params.search_one || '').trim();
          if (freeQ) {
            queryFreeTextTorrentsFromParsers(
              freeQ,
              function (payload) {
                if (typeof oncomplite === 'function') oncomplite(payload);
              },
              function () {
                origGet.call(this, params, wrappedDirectOk, onerror);
              }
            );
            return;
          }
        }

        if (!isParserAutoFallbackEnabled()) {
          ensureParserConfigured();
          return origGet.call(this, params, wrappedDirectOk, onerror);
        }

        var self = this;
        var chain = buildParserFallbackChain();
        if (!chain.length) return origGet.call(self, params, wrappedDirectOk, onerror);

        var lastEmptyData = null;
        var lastError = null;
        var finished = false;

        function finishSuccess(data) {
          if (finished) return;
          finished = true;
          captureParserTorrentResults(data);
          if (typeof oncomplite === 'function') oncomplite(data);
        }

        function finishFailure() {
          if (finished) return;
          finished = true;
          applyParserToLampa(getPrimaryParser());
          if (lastEmptyData && typeof oncomplite === 'function') oncomplite(lastEmptyData);
          else if (typeof onerror === 'function') onerror(lastError || 'Парсеры не ответили');
          else if (typeof oncomplite === 'function') oncomplite({ Results: [] });
        }

        function tryIndex(idx) {
          if (finished) return;
          if (idx >= chain.length) {
            finishFailure();
            return;
          }
          var candidate = chain[idx];
          applyParserToLampa(candidate);
          var attemptDone = false;
          var timer = setTimeout(function () {
            if (attemptDone || finished) return;
            attemptDone = true;
            parserHealthMap[candidate.id] = {
              status: 'fail',
              ms: PARSER_SEARCH_TIMEOUT_MS,
              checkedAt: Date.now(),
              failUntil: Date.now() + PARSER_FAIL_COOLDOWN_MS
            };
            if (idx + 1 < chain.length && Lampa.Noty) {
              Lampa.Noty.show('Торшер: ' + candidate.name + ' не отвечает → ' + chain[idx + 1].name);
            }
            tryIndex(idx + 1);
          }, PARSER_SEARCH_TIMEOUT_MS);

          var startedAt = Date.now();
          try {
            origGet.call(
              self,
              params,
              function (data) {
                if (attemptDone || finished) return;
                attemptDone = true;
                clearTimeout(timer);
                var results = data && Array.isArray(data.Results) ? data.Results : [];
                var elapsed = Math.max(1, Date.now() - startedAt);
                parserHealthMap[candidate.id] = {
                  status: elapsed > 2500 ? 'slow' : 'ok',
                  ms: elapsed,
                  checkedAt: Date.now(),
                  failUntil: 0
                };
                if (results.length > 0) {
                  finishSuccess(data);
                } else {
                  lastEmptyData = data;
                  if (idx + 1 < chain.length) {
                    noty('Торшер: ' + candidate.name + ' пуст → ' + chain[idx + 1].name);
                    tryIndex(idx + 1);
                  } else {
                    finishFailure();
                  }
                }
              },
              function (err) {
                if (attemptDone || finished) return;
                attemptDone = true;
                clearTimeout(timer);
                lastError = err;
                parserHealthMap[candidate.id] = {
                  status: 'fail',
                  ms: Math.max(1, Date.now() - startedAt),
                  checkedAt: Date.now(),
                  failUntil: Date.now() + PARSER_FAIL_COOLDOWN_MS
                };
                if (idx + 1 < chain.length) {
                  noty('Торшер: ошибка ' + candidate.name + ' → ' + chain[idx + 1].name);
                  tryIndex(idx + 1);
                } else {
                  finishFailure();
                }
              }
            );
          } catch (callErr) {
            if (attemptDone || finished) return;
            attemptDone = true;
            clearTimeout(timer);
            lastError = callErr;
            tryIndex(idx + 1);
          }
        }

        tryIndex(0);
      };

      wrappedGet._ruFallbackPatched = true;
      wrappedGet._ruCacheWrapped = true;
      wrappedGet._ruUnifiedPatched = true;
      Lampa.Parser.get = wrappedGet;
    } catch (e) {
      logWarn('patchParserFallback', e);
    }
  }

  function openDirectTorrentSearch(card) {
    try {
      if (!card) return;
      if (typeof pauseWatchingQualityPrefetch === 'function') pauseWatchingQualityPrefetch();
      ensureParserConfigured();
      var title = card.title || card.name || card.original_title || card.original_name || '';
      var safeCard = Object.assign({}, card);
      if (isCardTv(safeCard) && !safeCard.number_of_seasons) {
        safeCard.number_of_seasons = Number(safeCard.watched_seasons || 1) || 1;
      }
      var isFreeSearch = !safeCard.id || Number(safeCard.id) === 0;
      if (window.Lampa && Lampa.Activity && typeof Lampa.Activity.push === 'function') {
        Lampa.Activity.push({
          url: '',
          title: 'Торренты' + (title ? ' — ' + title : ''),
          component: 'torrents',
          search: title,
          search_one: isFreeSearch ? title : (card.title || card.name || ''),
          search_two: isFreeSearch ? '' : (card.original_title || card.original_name || ''),
          clarification: isFreeSearch ? true : undefined,
          movie: safeCard,
          page: 1
        });
      }
    } catch (e) {
      logWarn('openDirectTorrentSearch', e);
    }
  }

  function openPrimaryParserPicker(onBack) {
    if (!window.Lampa || !Lampa.Select) return;
    var activeId = getPrimaryParserId();
    var items = PUBLIC_PARSERS.map(function (p) {
      var isCurrent = p.id === activeId;
      return {
        title: (isCurrent ? '✓ ' : '') + p.name,
        subtitle: p.url + ' · ' + formatParserHealthLabel(p.id),
        selected: isCurrent,
        parser: p
      };
    });

    Lampa.Select.show({
      title: 'Основной парсер',
      items: items,
      onSelect: function (a) {
        if (a && a.parser) {
          setPrimaryParserId(a.parser.id);
          noty('Основной парсер: ' + a.parser.name);
        }
        if (typeof onBack === 'function') setTimeout(onBack, 60);
      },
      onBack: function () {
        if (typeof onBack === 'function') onBack();
        else backToController('settings_component');
      }
    });
  }

  function openBackupParsersMenu(onBack) {
    if (!window.Lampa || !Lampa.Select) return;
    var primaryId = getPrimaryParserId();
    var backupIds = getBackupParserIds();
    var items = [];

    // Сначала активные запасные в порядке приоритета
    for (var i = 0; i < backupIds.length; i++) {
      var bp = getParserById(backupIds[i]);
      if (!bp) continue;
      items.push({
        title: '[✓ #' + (i + 1) + '] ' + bp.name,
        subtitle: bp.url + ' · ' + formatParserHealthLabel(bp.id),
        parserId: bp.id,
        enabled: true,
        orderIdx: i
      });
    }
    // Затем выключенные запасные
    for (var j = 0; j < PUBLIC_PARSERS.length; j++) {
      var p = PUBLIC_PARSERS[j];
      if (p.id === primaryId || backupIds.indexOf(p.id) !== -1) continue;
      items.push({
        title: '[ ] ' + p.name,
        subtitle: p.url + ' · ' + formatParserHealthLabel(p.id) + ' · отключён',
        parserId: p.id,
        enabled: false,
        orderIdx: -1
      });
    }

    Lampa.Select.show({
      title: 'Запасные парсеры (порядок резерва)',
      items: items,
      onSelect: function (a) {
        if (!a || !a.parserId) return;
        var cur = getBackupParserIds();
        var subItems = [];
        if (a.enabled) {
          if (a.orderIdx > 0) subItems.push({ title: '⬆ Поднять выше в очереди', action: 'up' });
          if (a.orderIdx < cur.length - 1) subItems.push({ title: '⬇ Опустить ниже в очереди', action: 'down' });
          subItems.push({ title: '⭐ Сделать основным парсером', action: 'primary' });
          subItems.push({ title: '✕ Исключить из запасных', action: 'disable' });
        } else {
          subItems.push({ title: '✓ Включить в запасные', action: 'enable' });
          subItems.push({ title: '⭐ Сделать основным парсером', action: 'primary' });
        }
        Lampa.Select.show({
          title: (getParserById(a.parserId) || {}).name || 'Парсер',
          items: subItems,
          onSelect: function (sa) {
            var next = getBackupParserIds();
            var idx = next.indexOf(a.parserId);
            if (sa.action === 'up' && idx > 0) {
              var tmp = next[idx - 1]; next[idx - 1] = next[idx]; next[idx] = tmp;
              setBackupParserIds(next);
            } else if (sa.action === 'down' && idx !== -1 && idx < next.length - 1) {
              var tmp2 = next[idx + 1]; next[idx + 1] = next[idx]; next[idx] = tmp2;
              setBackupParserIds(next);
            } else if (sa.action === 'disable' && idx !== -1) {
              next.splice(idx, 1);
              setBackupParserIds(next);
            } else if (sa.action === 'enable' && idx === -1) {
              next.push(a.parserId);
              setBackupParserIds(next);
            } else if (sa.action === 'primary') {
              var oldPrimary = getPrimaryParserId();
              setPrimaryParserId(a.parserId);
              next = next.filter(function (x) { return x !== a.parserId; });
              if (oldPrimary && oldPrimary !== a.parserId && next.indexOf(oldPrimary) === -1) {
                next.unshift(oldPrimary);
              }
              setBackupParserIds(next);
            }
            setTimeout(function () { openBackupParsersMenu(onBack); }, 60);
          },
          onBack: function () { openBackupParsersMenu(onBack); }
        });
      },
      onBack: function () {
        if (typeof onBack === 'function') onBack();
        else backToController('settings_component');
      }
    });
  }


  // --- Автоподбор лучшего торрента (пресеты устройства, скоринг, сезоны, вариант А/Б) ---

  var BEST_TORRENT_PRESETS = [
    {
      id: 'optimal_1080',
      name: 'Оптимальный 1080p (по умолчанию)',
      desc: '1080p · макс. битрейт · рус. озвучка · без DV и экранок',
      cfg: { resolution: '1080', maxBitrate: 0, rusAudio: 'required', dvMode: 'exclude', hdrMode: 'any', excludeCam: true, minSeeders: 5 }
    },
    {
      id: 'mobile_eco',
      name: 'Мобильный / Эконом',
      desc: '1080p · до 6 Мбит/с · рус. озвучка · без HDR/DV',
      cfg: { resolution: '1080', maxBitrate: 6, rusAudio: 'required', dvMode: 'exclude', hdrMode: 'exclude', excludeCam: true, minSeeders: 5 }
    },
    {
      id: 'cinema_4k_hdr',
      name: 'Кинотеатр 4K (SDR + HDR, без DV)',
      desc: '2160p · макс. битрейт · SDR и HDR10 · строго без Dolby Vision',
      cfg: { resolution: '2160', maxBitrate: 0, rusAudio: 'required', dvMode: 'exclude', hdrMode: 'any', excludeCam: true, minSeeders: 5 }
    },
    {
      id: 'cinema_4k_dv',
      name: 'Кинотеатр 4K (Dolby Vision)',
      desc: '2160p · макс. битрейт · приоритет Dolby Vision + HDR',
      cfg: { resolution: '2160', maxBitrate: 0, rusAudio: 'required', dvMode: 'prefer', hdrMode: 'prefer', excludeCam: true, minSeeders: 5 }
    },
    {
      id: 'fast_720',
      name: 'Быстрый старт 720p',
      desc: '720p · до 5 Мбит/с · для слабого интернета',
      cfg: { resolution: '720', maxBitrate: 5, rusAudio: 'required', dvMode: 'exclude', hdrMode: 'exclude', excludeCam: true, minSeeders: 5 }
    }
  ];

  function getBestPresetById(id) {
    for (var i = 0; i < BEST_TORRENT_PRESETS.length; i++) {
      if (BEST_TORRENT_PRESETS[i].id === id) return BEST_TORRENT_PRESETS[i];
    }
    return null;
  }

  function getBestTorrentConfig() {
    var def = BEST_TORRENT_PRESETS[0].cfg;
    try {
      var raw = Lampa.Storage.get(PLUGIN_ID + '_best_torrent_cfg', null);
      if (typeof raw === 'string') {
        try { raw = JSON.parse(raw); } catch (e) { raw = null; }
      }
      if (raw && typeof raw === 'object') {
        return {
          preset: String(raw.preset || 'optimal_1080'),
          resolution: String(raw.resolution || def.resolution),
          maxBitrate: Math.max(0, Number(raw.maxBitrate) || 0),
          rusAudio: String(raw.rusAudio || def.rusAudio),
          dvMode: String(raw.dvMode || def.dvMode),
          hdrMode: String(raw.hdrMode || def.hdrMode),
          excludeCam: raw.excludeCam !== undefined ? !!raw.excludeCam : def.excludeCam,
          minSeeders: Math.max(0, Number(raw.minSeeders !== undefined ? raw.minSeeders : def.minSeeders) || 0),
          previewSec: Math.max(0, Math.min(10, Number(raw.previewSec) || 0))
        };
      }
    } catch (e) {}
    return Object.assign({ preset: 'optimal_1080', previewSec: 0 }, def);
  }

  function saveBestTorrentConfig(cfg) {
    try {
      Lampa.Storage.set(PLUGIN_ID + '_best_torrent_cfg', cfg);
      if (typeof decorateVisibleCardBadges === 'function') {
        setTimeout(function () { decorateVisibleCardBadges(true); }, 100);
      }
      if (typeof scheduleWatchingQualityPrefetch === 'function') {
        watchingPrefetchQueue = [];
        setTimeout(function () { scheduleWatchingQualityPrefetch(); }, 450);
      }
    } catch (e) {
      logWarn('saveBestTorrentConfig', e);
    }
  }

  function applyBestTorrentPreset(presetId) {
    var p = getBestPresetById(presetId);
    if (!p) return;
    var cur = getBestTorrentConfig();
    var next = Object.assign({}, p.cfg, { preset: p.id, previewSec: cur.previewSec });
    saveBestTorrentConfig(next);
  }

  function updateBestTorrentField(patch) {
    var cur = getBestTorrentConfig();
    var next = Object.assign({}, cur, patch);
    if (!patch.preset && (
      patch.resolution !== undefined ||
      patch.maxBitrate !== undefined ||
      patch.rusAudio !== undefined ||
      patch.dvMode !== undefined ||
      patch.hdrMode !== undefined ||
      patch.excludeCam !== undefined ||
      patch.minSeeders !== undefined
    )) {
      next.preset = 'custom';
    }
    saveBestTorrentConfig(next);
    return next;
  }

  function formatSizeGb(bytes) {
    var b = Number(bytes) || 0;
    if (b <= 0) return '';
    var gb = b / (1024 * 1024 * 1024);
    if (gb >= 1) return gb.toFixed(gb >= 10 ? 1 : 2) + ' ГБ';
    return Math.round(b / (1024 * 1024)) + ' МБ';
  }

  function parseTorrentMeta(item, card, isTv) {
    var title = String((item && (item.Title || item.title || item.Name)) || '');
    var tl = title.toLowerCase();
    var tracker = String((item && (item.Tracker || item.tracker)) || '').toLowerCase();
    var voicesArr = Array.isArray(item && item.voices) ? item.voices.join(' ').toLowerCase() : '';
    var videoType = String((item && item.videotype) || '').toLowerCase();
    var combined = tl + ' ' + voicesArr + ' ' + videoType;

    // Разрешение
    var qNum = Number(item && item.quality) || 0;
    var res = 0;
    if (qNum >= 2000 || /\b(2160p?|4k|uhd)\b/i.test(tl)) res = 2160;
    else if (qNum >= 1000 || /\b(1080[pi]?|fhd|full\s*hd)\b/i.test(tl)) res = 1080;
    else if (qNum >= 700 || /\b(720p?|hdrip)\b/i.test(tl)) res = 720;
    else if (qNum > 0 || /\b(480p?|dvdrip|webrip\s*480)\b/i.test(tl)) res = 480;

    // Экранки
    var isCam = /\b(camrip|cam|ts|hdts|telesync|tc|telecine|screener|dvdscr|workprint|телесинк|камрип|экранка)\b/i.test(tl);

    // Слой 1: Усиленный детектор Dolby Vision (P5/P7/P8, BL+RPU, FEL/MEL, videotype, ffprobe)
    var vtStr = String(item.videotype || item.VideoType || '').toLowerCase();
    var ffStr = '';
    try { if (item.ffprobe) ffStr = JSON.stringify(item.ffprobe).toLowerCase(); } catch (eFf) {}
    var dvSource = combined + ' ' + vtStr + ' ' + ffStr;
    var isDV = /\b(dolby\s*vision|dolbyvision|dovi|hdrdv|dv|p[578]|profile\s*[578]|bl\s*\+\s*(el\s*\+\s*)?rpu|fel|mel|rpu)\b/i.test(dvSource) || /dvhe|dvh1|dolby\s*vision/i.test(ffStr);
    var isHDR = /\b(hdr10\+?|hdr|hlg)\b/i.test(combined + ' ' + vtStr);
    // Слой 2: Подозрительные на скрытый DV релизы (2160p Hybrid или 2160p HDR MP4)
    var isSuspectDV = !isDV && res >= 2160 && (/\bhybrid\b/i.test(tl) || (isHDR && /\bmp4\b/i.test(tl)));

    // Русская аудиодорожка
    var isRuTracker = /(rutracker|rutor|kinozal|nnmclub|nnm-club|megapeer|selezen|bitru|toloka|lostfilm|baibako|newstudio)/i.test(tracker);
    var hasRusVoiceMarker = /(дубляж|дублирован|\bдб\b|\bdub\b|\bmvo\b|\bdvo\b|\bavo\b|\bпм\b|\bпд\b|\brus\b|русск|lostfilm|hdrezka|red\s*head|rhs|пифагор|кубик|kubik|newstudio|baibako|alexfilm|jaskier|tvshows|coldfilm|anilibria|animedia|студийн|официальн|лиценз|звук\s*с\s*ts|многоголос|двухголос|одноголос)/i.test(combined);
    var isSubOnly = /(субтитр|\bsub\b|subs\s*only|только\s*суб|оригинал\s*\+\s*суб)/i.test(combined) && !hasRusVoiceMarker;
    var isEngOnly = /\b(original|eng\s*only|english\s*only|no\s*rus)\b/i.test(combined) && !hasRusVoiceMarker;
    var hasRusAudio = hasRusVoiceMarker || (isRuTracker && !isSubOnly && !isEngOnly);
    var isDub = /(дубляж|дублирован|\bдб\b|\bdub\b|лиценз|официальн|пифагор|red\s*head|rhs|мосфильм)/i.test(combined);

    // Тип релиза
    var releaseScore = 0;
    if (/\b(remux|bdremux)\b/i.test(tl)) releaseScore = 14;
    else if (/\b(web-?dl|bluray|blu-?ray|bdrip)\b/i.test(tl)) releaseScore = 12;
    else if (/\b(webrip|hdtv)\b/i.test(tl)) releaseScore = 7;
    else if (/\b(hdrip)\b/i.test(tl)) releaseScore = 4;

    // Сезоны и серии (для сериалов)
    var seasons = [];
    if (Array.isArray(item && item.seasons)) {
      for (var s = 0; s < item.seasons.length; s++) {
        var sn = Number(item.seasons[s]);
        if (sn > 0 && seasons.indexOf(sn) === -1) seasons.push(sn);
      }
    }
    var mRange = tl.match(/(?:s0*(\d{1,2})\s*[-–]\s*s?0*(\d{1,2})|сезон[ыа]?\s*0*(\d{1,2})\s*[-–]\s*0*(\d{1,2})|0*(\d{1,2})\s*[-–]\s*0*(\d{1,2})\s*сезон)/i);
    if (mRange) {
      var r1 = Number(mRange[1] || mRange[3] || mRange[5]) || 0;
      var r2 = Number(mRange[2] || mRange[4] || mRange[6]) || 0;
      if (r1 > 0 && r2 >= r1 && r2 - r1 <= 30) {
        for (var k = r1; k <= r2; k++) {
          if (seasons.indexOf(k) === -1) seasons.push(k);
        }
      }
    }
    if (!seasons.length) {
      var mSingle = tl.match(/(?:\bs0*(\d{1,2})(?:e\d|\b)|сезон\s*[:№#]?\s*0*(\d{1,2})\b|\b0*(\d{1,2})\s*сезон)/i);
      if (mSingle) {
        var sOne = Number(mSingle[1] || mSingle[2] || mSingle[3]) || 0;
        if (sOne > 0) seasons.push(sOne);
      }
    }

    var epGot = 0;
    var epTotal = 0;
    var isComplete = /(полный\s*сезон|complete|все\s*серии)/i.test(tl);
    var mEpOf = tl.match(/(\d{1,3})\s*[-–]\s*(\d{1,3})\s*(?:из|of|\/)\s*(\d{1,3})/i);
    if (mEpOf) {
      epGot = Number(mEpOf[2]) || 0;
      epTotal = Number(mEpOf[3]) || 0;
      if (epTotal > 0 && epGot >= epTotal) isComplete = true;
    } else {
      var mEpRange = tl.match(/(?:e0*(\d{1,3})\s*[-–]\s*e?0*(\d{1,3})|сери[ияй]\s*0*(\d{1,3})\s*[-–]\s*0*(\d{1,3}))/i);
      if (mEpRange) {
        epGot = Number(mEpRange[2] || mEpRange[4]) || 0;
      } else {
        var mSingleEp = tl.match(/\bs\d{1,2}e0*(\d{1,3})\b/i);
        if (mSingleEp) epGot = 1;
      }
    }

    var seeders = Math.max(0, Number(item && (item.Seeders || item.seeders)) || 0);
    var sizeBytes = Math.max(0, Number(item && (item.Size || item.size)) || 0);

    // Оценочный битрейт в Мбит/с
    var estMbps = 0;
    if (sizeBytes > 0) {
      var durSec = 0;
      if (isTv) {
        var epRunMin = 45;
        if (card && Array.isArray(card.episode_run_time) && card.episode_run_time[0] > 5) {
          epRunMin = Number(card.episode_run_time[0]) || 45;
        }
        var estEps = epGot > 0 ? epGot : (epTotal > 0 ? epTotal : 8);
        if (seasons.length > 1 && epGot <= 0) estEps = seasons.length * 8;
        durSec = Math.max(1, estEps) * epRunMin * 60;
      } else {
        var runMin = (card && Number(card.runtime) > 20) ? Number(card.runtime) : 105;
        durSec = runMin * 60;
      }
      estMbps = (sizeBytes * 8) / (durSec * 1000000);
    }

    return {
      item: item,
      title: title,
      tracker: tracker,
      res: res,
      isCam: isCam,
      isDV: isDV,
      isSuspectDV: isSuspectDV,
      isHDR: isHDR,
      infoHash: extractTorrentInfoHash(item.Hash || item.MagnetUri || item.Link || ''),
      hasRusAudio: hasRusAudio,
      isDub: isDub,
      releaseScore: releaseScore,
      seasons: seasons,
      epGot: epGot,
      epTotal: epTotal,
      isComplete: isComplete,
      seeders: seeders,
      sizeBytes: sizeBytes,
      estMbps: estMbps
    };
  }

  function scoreTorrentCandidate(meta, cfg, targetSeason, isTv, strict, minEpisode) {
    if (!meta || !meta.item) return -Infinity;
    if (!meta.item.MagnetUri && !meta.item.Link && !meta.item.Hash) return -Infinity;

    // 1. Экранки
    if (cfg.excludeCam && meta.isCam) return -Infinity;

    // 2. Сезон и минимальная серия (для онгоинг-сериалов)
    if (isTv && targetSeason > 0 && meta.seasons.length > 0) {
      if (meta.seasons.indexOf(targetSeason) === -1) return -Infinity;
    }
    if (isTv && minEpisode > 0) {
      var hasEnoughEps = (meta.epGot >= minEpisode) || (meta.isComplete && (meta.epTotal === 0 || meta.epTotal >= minEpisode));
      if (!hasEnoughEps) return -Infinity;
    }

    // 3. Строгие фильтры (в первом проходе)
    if (strict) {
      if (cfg.minSeeders > 0 && meta.seeders < cfg.minSeeders) return -Infinity;
      if (cfg.resolution !== 'any') {
        var wantRes = Number(cfg.resolution) || 1080;
        if (meta.res !== wantRes) return -Infinity;
      }
      if (cfg.rusAudio === 'required' && !meta.hasRusAudio) return -Infinity;
      if (cfg.dvMode === 'exclude' && meta.isDV) return -Infinity;
      if (cfg.hdrMode === 'exclude' && meta.isHDR) return -Infinity;
      if (cfg.maxBitrate > 0 && meta.estMbps > cfg.maxBitrate * 1.18) return -Infinity;
    } else {
      // Мягкий проход: стараемся всё равно не брать DV, если пользователь явно его исключил
      if (cfg.dvMode === 'exclude' && meta.isDV) return -Infinity;
      if (meta.seeders <= 0) return -1000;
    }

    var score = 0;

    // Разрешение
    if (cfg.resolution !== 'any') {
      var targetR = Number(cfg.resolution) || 1080;
      if (meta.res === targetR) score += 120;
      else if (meta.res > 0) score += Math.max(0, 70 - Math.abs(meta.res - targetR) / 25);
    } else {
      if (meta.res === 2160) score += 90;
      else if (meta.res === 1080) score += 80;
      else if (meta.res === 720) score += 55;
    }

    // Битрейт / качество потока
    if (cfg.maxBitrate > 0 && meta.estMbps > 0) {
      if (meta.estMbps <= cfg.maxBitrate) {
        // Ближе к потолку битрейта = выше качество в рамках лимита
        score += 48 * (meta.estMbps / cfg.maxBitrate);
      } else if (meta.estMbps <= cfg.maxBitrate * 1.18) {
        // В пределах допуска 18% — сохраняем высокий балл, без обвала
        score += 42 - (meta.estMbps - cfg.maxBitrate) * 2;
      } else {
        score -= Math.min(70, (meta.estMbps - cfg.maxBitrate * 1.18) * 5);
      }
    } else if (meta.estMbps > 0) {
      // Максимальный битрейт (логарифмически, чтобы битый гигантский файл не ломал всё)
      score += Math.min(62, Math.log(1 + meta.estMbps) * 18);
    } else if (meta.sizeBytes > 0) {
      // Если estMbps не удалось оценить, учитываем размер файла напрямую
      var szGb = meta.sizeBytes / (1024 * 1024 * 1024);
      score += Math.min(40, Math.log(1 + szGb) * 12);
    }

    // Сиды (логарифмически + штраф за слабые раздачи < 5 сидов)
    score += Math.min(70, Math.log(1 + meta.seeders) * 15);
    if (meta.seeders > 0 && meta.seeders < 5) score -= 22;

    // Русская озвучка
    if (cfg.rusAudio !== 'any') {
      if (meta.hasRusAudio) score += 45;
      else score -= 60;
      if (meta.isDub) score += 15;
    }

    // DV и HDR
    if (meta.infoHash && typeof isBadDvHash === 'function' && isBadDvHash(meta.infoHash)) return -Infinity;
    if (cfg.dvMode === 'prefer' && meta.isDV) score += 35;
    if (cfg.dvMode === 'exclude' && meta.isDV) score -= 90;
    if (cfg.dvMode === 'exclude' && meta.isSuspectDV) score -= 65;
    if (cfg.hdrMode === 'prefer' && meta.isHDR) score += 20;
    if (cfg.hdrMode === 'exclude' && meta.isHDR) score -= 35;

    // Тип релиза
    score += meta.releaseScore;

    // Для сериалов: полнота серий и точное совпадение одного сезона
    if (isTv) {
      if (targetSeason > 0 && meta.seasons.length === 1 && meta.seasons[0] === targetSeason) {
        score += 35;
      } else if (targetSeason > 0 && meta.seasons.indexOf(targetSeason) !== -1) {
        score += 18;
      }
      if (meta.isComplete) score += 35;
      if (meta.epGot > 1) score += Math.min(35, meta.epGot * 2.5);
      else if (meta.epGot === 1) score -= 45; // одиночная серия хуже пака
    }

    return score;
  }

  function pickBestTorrentFromResults(card, results, targetSeason, cfg, opts) {
    if (!Array.isArray(results) || !results.length) return null;
    var isTv = isCardTv(card);
    var minEpisode = Number(opts && opts.minEpisode) || 0;
    var metas = [];
    for (var i = 0; i < results.length; i++) {
      metas.push(parseTorrentMeta(results[i], card, isTv));
    }

    function runPass(strict, cfgOverride) {
      var activeCfg = cfgOverride || cfg;
      var best = null;
      var bestScore = -Infinity;
      for (var j = 0; j < metas.length; j++) {
        var sc = scoreTorrentCandidate(metas[j], activeCfg, targetSeason, isTv, strict, minEpisode);
        if (sc > bestScore) {
          bestScore = sc;
          best = metas[j];
        }
      }
      return bestScore > -500 ? best : null;
    }

    var winner = runPass(true, cfg);
    var usedFallback = false;

    // Если задано 4K (2160p), но 4K-раздач нет вообще — НЕ падаем сразу в мягкий проход без фильтров:
    // сначала строго подбираем ЛУЧШИЙ 1080p (с сохранением сидов, русской дорожки и без перекоса в слабый HDR/DV 1080p),
    // и только если нет 1080p — пробуем строгий 720p, а затем уже мягкий проход.
    if (!winner && cfg && String(cfg.resolution) === '2160') {
      var step1080Cfg = Object.assign({}, cfg, {
        resolution: '1080',
        dvMode: cfg.dvMode === 'exclude' ? 'exclude' : 'any',
        hdrMode: cfg.hdrMode === 'exclude' ? 'exclude' : 'any'
      });
      winner = runPass(true, step1080Cfg);
      if (winner) usedFallback = true;
    }
    if (!winner && cfg && (String(cfg.resolution) === '2160' || String(cfg.resolution) === '1080')) {
      var step720Cfg = Object.assign({}, cfg, {
        resolution: '720',
        dvMode: cfg.dvMode === 'exclude' ? 'exclude' : 'any',
        hdrMode: cfg.hdrMode === 'exclude' ? 'exclude' : 'any'
      });
      winner = runPass(true, step720Cfg);
      if (winner) usedFallback = true;
    }
    if (!winner) {
      winner = runPass(false, cfg);
      usedFallback = true;
    }
    if (!winner) return null;
    winner._softFallback = usedFallback;
    return winner;
  }

  function detectNewSeasonForWatchedSeries(card) {
    try {
      if (!card || !isCardTv(card)) return 0;
      var key = getCardKey(card);
      if (!key) return 0;

      // Проверяем список «Просмотрено» на наличие нового сезона

      // 2. Проверяем список «Просмотрено» на наличие нового сезона
      var watchedList = getWatchedList();
      for (var i = 0; i < watchedList.length; i++) {
        if (getCardKey(watchedList[i]) === key) {
          var wSeas = Number(watchedList[i].watched_seasons || 0) || 0;
          var curSeas = Number((card.last_episode_to_air && card.last_episode_to_air.season_number) || card.number_of_seasons || 0) || 0;
          if (wSeas > 0 && curSeas > wSeas) {
            return wSeas + 1;
          }
          break;
        }
      }
    } catch (e) {}
    return 0;
  }

  function buildBestTorrentSummaryLine(meta) {
    var parts = [];
    if (meta.res) parts.push(meta.res + 'p');
    if (meta.isDV) parts.push('DV');
    else if (meta.isHDR) parts.push('HDR');
    var sz = formatSizeGb(meta.sizeBytes);
    if (sz) parts.push(sz);
    if (meta.estMbps > 0.5) parts.push('~' + Math.round(meta.estMbps) + ' Мбит/с');
    parts.push(meta.seeders + ' сид.');
    return parts.join(' · ');
  }

  // --- v0.99.37: Локальный кэш качества торрентов устройства и тихий предподбор для «Смотрю сейчас» ---
  var DEVICE_WATCHING_TORRENTS_KEY = PLUGIN_ID + '_device_watching_torrents_v2';
  var watchingPrefetchQueue = [];
  var watchingPrefetchActive = false;
  var watchingPrefetchTimer = null;

  function getCurrentTorrentPresetSig() {
    try {
      var c = getBestTorrentConfig();
      return [c.resolution, c.maxBitrate, c.rusAudio, c.dvMode, c.hdrMode, c.excludeCam ? '1' : '0', c.minSeeders].join('|');
    } catch (e) {
      return 'default';
    }
  }

  function loadDeviceWatchingTorrentsMap() {
    try {
      var raw = Lampa.Storage.get(DEVICE_WATCHING_TORRENTS_KEY, {});
      return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    } catch (e) {
      return {};
    }
  }

  function saveDeviceWatchingTorrentsMap(map) {
    try {
      var keys = Object.keys(map || {});
      if (keys.length > 45) {
        keys.sort(function (a, b) { return ((map[a] && map[a].ts) || 0) - ((map[b] && map[b].ts) || 0); });
        for (var i = 0; i < keys.length - 40; i++) delete map[keys[i]];
      }
      Lampa.Storage.set(DEVICE_WATCHING_TORRENTS_KEY, map);
    } catch (e) {}
  }

  function extractQualityBadgeFromTorrent(torrent, card) {
    try {
      if (!torrent) return null;
      var meta = parseTorrentMeta(torrent, card, isCardTv(card));
      if (!meta) return null;
      if (meta.res >= 2160) {
        if (meta.isDV) return { text: '4K · DV', cls: 'dv' };
        if (meta.isHDR) return { text: '4K · HDR', cls: 'hdr' };
        return { text: '4K', cls: '4k' };
      }
      if (meta.res >= 1080) {
        if (meta.isDV) return { text: '1080p · DV', cls: 'dv' };
        if (meta.isHDR) return { text: '1080p · HDR', cls: 'hdr' };
        return { text: '1080p', cls: '1080' };
      }
      if (meta.res >= 720) return { text: '720p', cls: '720' };
      if (meta.res > 0) return { text: meta.res + 'p', cls: '720' };
      return null;
    } catch (e) {
      return null;
    }
  }

  function doesTorrentMatchDevicePreset(torrent, card, cfgOverride) {
    try {
      if (!torrent) return false;
      var cfg = cfgOverride || getBestTorrentConfig();
      var meta = parseTorrentMeta(torrent, card, isCardTv(card));
      if (!meta) return false;
      if (cfg.dvMode === 'exclude' && (meta.isDV || meta.isSuspectDV)) return false;
      if (cfg.hdrMode === 'exclude' && (meta.isHDR || meta.isDV)) return false;
      if (cfg.resolution === '2160') {
        if (meta.res > 0 && meta.res < 2160) return false;
      } else if (cfg.resolution === '1080') {
        if (meta.res >= 2160) return false;
      } else if (cfg.resolution === '720') {
        if (meta.res >= 1080) return false;
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function saveDeviceLocalTorrentForCard(card, torrent, saveOpts) {
    try {
      if (!card || !torrent) return;
      var key = getCardKey(card);
      if (!key) return;
      var badge = extractQualityBadgeFromTorrent(torrent, card);
      var compactTor = {
        Title: torrent.Title || torrent.title || '',
        MagnetUri: torrent.MagnetUri || torrent.magnet || '',
        Link: torrent.Link || torrent.link || '',
        Hash: torrent.Hash || torrent.hash || '',
        Size: torrent.Size || torrent.size || '',
        Seeders: torrent.Seeders || torrent.seeders || 0,
        quality: torrent.quality || 0,
        videotype: torrent.videotype || '',
        ffprobe: torrent.ffprobe || null,
        _season: torrent._season || 0,
        _maxEp: torrent._maxEp || 0
      };
      var map = loadDeviceWatchingTorrentsMap();
      map[key] = {
        torrent: compactTor,
        badge: badge,
        presetSig: getCurrentTorrentPresetSig(),
        manualPick: !!(saveOpts && saveOpts.manualPick),
        bestAvailable: !!(saveOpts && saveOpts.bestAvailable),
        userApproved: !!(saveOpts && saveOpts.userApproved),
        ts: Date.now()
      };
      saveDeviceWatchingTorrentsMap(map);
      if (typeof decorateVisibleCardBadges === 'function') {
        setTimeout(function () { decorateVisibleCardBadges(true); }, 60);
      }
    } catch (e) {}
  }

  function getDeviceLocalTorrentForCard(card) {
    try {
      if (!card) return null;
      var key = getCardKey(card);
      if (!key) return null;
      var map = loadDeviceWatchingTorrentsMap();
      var entry = map[key];
      if (!entry || !entry.torrent) return null;
      if (entry.presetSig !== getCurrentTorrentPresetSig()) return null;
      if (!entry.manualPick && !entry.bestAvailable && !entry.userApproved && !doesTorrentMatchDevicePreset(entry.torrent, card)) return null;
      var ttl = isCardTv(card) ? (6 * 3600 * 1000) : (24 * 3600 * 1000);
      if ((Date.now() - (entry.ts || 0)) > ttl) return null;
      return entry;
    } catch (e) {
      return null;
    }
  }

  function getDeviceWatchingQualityBadge(card) {
    try {
      if (!card) return null;
      var entry = getDeviceLocalTorrentForCard(card);
      if (entry && entry.badge && entry.badge.text) return entry.badge;
      if (card._ru_torrent && doesTorrentMatchDevicePreset(card._ru_torrent, card)) {
        return extractQualityBadgeFromTorrent(card._ru_torrent, card);
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  function normalizeCardForParser(card, targetSeason) {
    var safeCard = Object.assign({}, card || {});
    var tv = isCardTv(safeCard);
    var ruTitle = String(safeCard.title || safeCard.name || '').trim();
    var origTitle = String(safeCard.original_title || safeCard.original_name || ruTitle).trim();
    if (tv) {
      if (!safeCard.name) safeCard.name = ruTitle || origTitle;
      if (!safeCard.original_name) safeCard.original_name = origTitle || ruTitle;
      if (!safeCard.first_air_date) safeCard.first_air_date = String(safeCard.release_date || safeCard.year || '');
      if (!safeCard.number_of_seasons) safeCard.number_of_seasons = Number(safeCard.watched_seasons || targetSeason || 1) || 1;
    } else {
      if (!safeCard.title) safeCard.title = ruTitle || origTitle;
      if (!safeCard.original_title) safeCard.original_title = origTitle || ruTitle;
      if (!safeCard.release_date) safeCard.release_date = String(safeCard.first_air_date || safeCard.year || '');
    }
    if (!Array.isArray(safeCard.genres)) safeCard.genres = [];
    return safeCard;
  }

  function queryCardTorrentsDirect(card, targetSeason, onSuccess, onFail) {
    try {
      ensureParserConfigured();
      var safeCard = normalizeCardForParser(card, targetSeason);
      var tv = isCardTv(safeCard);
      var title = String(safeCard.title || safeCard.name || safeCard.original_title || safeCard.original_name || '').trim();
      var origTitle = String(safeCard.original_title || safeCard.original_name || '').trim();
      if (!title) { if (typeof onFail === 'function') onFail(); return; }
      var dateStr = String(safeCard.release_date || safeCard.first_air_date || safeCard.year || '');
      var ym = dateStr.match(/^(\d{4})/);
      var year = ym ? ym[1] : '';
      var isSerialParam = tv ? '2' : '1';
      var qText = (tv && targetSeason > 0) ? (title + ' сезон ' + targetSeason) : title;

      var chain = [];
      var seenUrls = {};
      var customUrl = String((window.Lampa && Lampa.Storage && Lampa.Storage.get('jackett_url', '')) || '').trim();
      var customKey = String((window.Lampa && Lampa.Storage && Lampa.Storage.get('jackett_key', '')) || '').trim();
      function pushParser(p) {
        if (!p || !p.url) return;
        var normU = String(p.url).trim().replace(/\/+$/, '').toLowerCase();
        if (!normU || seenUrls[normU]) return;
        seenUrls[normU] = true;
        chain.push(p);
      }
      if (customUrl) pushParser({ id: 'custom_active', name: 'Текущий парсер', url: customUrl, key: customKey });
      var fbChain = isParserAutoFallbackEnabled() ? buildParserFallbackChain() : [getPrimaryParser()].filter(Boolean);
      for (var i = 0; i < fbChain.length; i++) pushParser(fbChain[i]);
      if (!chain.length) { if (typeof onFail === 'function') onFail(); return; }

      function fetchDirectArray(u, cb) {
        var settled = false;
        function done(arr) {
          if (settled) return;
          settled = true;
          cb(Array.isArray(arr) ? arr : []);
        }
        var tmr = setTimeout(function () { done([]); }, 6500);
        function parseRaw(raw) {
          clearTimeout(tmr);
          try {
            var parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
            var arr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.Results) ? parsed.Results : []);
            done(arr);
            return;
          } catch (eP) {}
          done([]);
        }
        try {
          if (window.Lampa && typeof Lampa.Reguest === 'function') {
            var req = new Lampa.Reguest();
            req.silent(u, parseRaw, function () { clearTimeout(tmr); done([]); }, false, { dataType: 'text' });
            return;
          }
          var xhr = new XMLHttpRequest();
          xhr.open('GET', u, true);
          xhr.timeout = 6500;
          xhr.onload = function () {
            if (xhr.status >= 200 && xhr.status < 300) parseRaw(xhr.responseText || '{}');
            else { clearTimeout(tmr); done([]); }
          };
          xhr.onerror = function () { clearTimeout(tmr); done([]); };
          xhr.ontimeout = function () { clearTimeout(tmr); done([]); };
          xhr.send();
        } catch (eReq) {
          clearTimeout(tmr);
          done([]);
        }
      }

      function tryParser(idx) {
        if (idx >= chain.length) {
          if (typeof onFail === 'function') onFail();
          return;
        }
        var p = chain[idx];
        var base = String((p && p.url) || '').trim().replace(/\/+$/, '');
        if (!base) { tryParser(idx + 1); return; }
        if (!/^https?:\/\//i.test(base)) base = 'https://' + base;
        var apiKey = String((p && p.key) || customKey || '').trim();
        var v2Url = base + '/api/v2.0/indexers/all/results?apikey=' + encodeURIComponent(apiKey) +
          '&Query=' + encodeURIComponent(title) +
          '&title=' + encodeURIComponent(title) +
          (origTitle ? '&title_original=' + encodeURIComponent(origTitle) : '') +
          (year ? '&year=' + encodeURIComponent(year) : '') +
          '&is_serial=' + isSerialParam;

        fetchDirectArray(v2Url, function (arr1) {
          var merged1 = dedupeAndSortTorrentResults(arr1);
          if (merged1.length) {
            if (typeof onSuccess === 'function') onSuccess({ Results: merged1 }, p);
            return;
          }
          // Резерв 1: упрощённый v2.0 запрос без year/is_serial
          var v2Simple = base + '/api/v2.0/indexers/all/results?apikey=' + encodeURIComponent(apiKey) +
            '&Query=' + encodeURIComponent(qText) + '&query=' + encodeURIComponent(qText);
          fetchDirectArray(v2Simple, function (arr2) {
            var merged2 = dedupeAndSortTorrentResults(arr2);
            if (merged2.length) {
              if (typeof onSuccess === 'function') onSuccess({ Results: merged2 }, p);
              return;
            }
            // Резерв 2: JacRed Native API v1.0
            var v1Url = base + '/api/v1.0/torrents?search=' + encodeURIComponent(title) + '&exact=false';
            fetchDirectArray(v1Url, function (arr3) {
              var merged3 = dedupeAndSortTorrentResults(arr3);
              if (merged3.length) {
                if (typeof onSuccess === 'function') onSuccess({ Results: merged3 }, p);
                return;
              }
              tryParser(idx + 1);
            });
          });
        });
      }
      tryParser(0);
    } catch (e) {
      logWarn('queryCardTorrentsDirect', e);
      if (typeof onFail === 'function') onFail();
    }
  }

  function runNextWatchingPrefetch() {
    if (watchingPrefetchActive) return;
    if (!watchingPrefetchQueue.length) return;
    if (!getBool('watching_prefetch_quality', true)) {
      watchingPrefetchQueue = [];
      return;
    }
    var card = watchingPrefetchQueue.shift();
    if (!card || getDeviceLocalTorrentForCard(card)) {
      watchingPrefetchTimer = setTimeout(runNextWatchingPrefetch, 150);
      return;
    }
    watchingPrefetchActive = true;
    var cfg = getBestTorrentConfig();
    var safeCard = normalizeCardForParser(card, 0);
    var isTv = isCardTv(safeCard);
    var targetSeason = 0;
    if (isTv) {
      var st = typeof resolveWatchingCardProgress === 'function' ? resolveWatchingCardProgress(safeCard) : null;
      targetSeason = (st && st.season) || Number(safeCard._ru_torrent && safeCard._ru_torrent._season) || 1;
    }
    var title = safeCard.title || safeCard.name || safeCard.original_title || safeCard.original_name || '';
    if (!title) {
      watchingPrefetchActive = false;
      watchingPrefetchTimer = setTimeout(runNextWatchingPrefetch, 200);
      return;
    }
    var finished = false;
    var doneStep = function () {
      if (finished) return;
      finished = true;
      watchingPrefetchActive = false;
      if (watchingPrefetchQueue.length) {
        watchingPrefetchTimer = setTimeout(runNextWatchingPrefetch, 1200);
      }
    };
    setTimeout(doneStep, 9000);
    // Используем изолированный queryCardTorrentsDirect, чтобы фоновый предподбор НИКОГДА не мешал Lampa.Parser
    queryCardTorrentsDirect(
      safeCard,
      targetSeason,
      function (data) {
        try {
          var results = data && Array.isArray(data.Results) ? data.Results : [];
          var best = pickBestTorrentFromResults(safeCard, results, targetSeason, cfg, {});
          if (best && best.item) {
            var winItem = Object.assign({}, best.item);
            if (isTv && targetSeason > 0) winItem._season = targetSeason;
            saveDeviceLocalTorrentForCard(safeCard, winItem, { manualPick: false, bestAvailable: true });
          }
        } catch (eP) {}
        doneStep();
      },
      function () { doneStep(); }
    );
  }

  function scheduleWatchingQualityPrefetch(priorityCard) {
    try {
      if (!getBool('watching_prefetch_quality', true)) return;
      if (!window.Lampa || !Lampa.Parser || typeof Lampa.Parser.get !== 'function') return;
      var list = typeof getWatchingList === 'function' ? getWatchingList() : [];
      if (!list.length) return;
      var slice = list.slice(0, 8);
      if (priorityCard) {
        var pk = getCardKey(priorityCard);
        watchingPrefetchQueue = watchingPrefetchQueue.filter(function (c) { return getCardKey(c) !== pk; });
        if (!getDeviceLocalTorrentForCard(priorityCard)) watchingPrefetchQueue.unshift(priorityCard);
      }
      for (var i = 0; i < slice.length; i++) {
        var item = slice[i];
        if (!item || getDeviceLocalTorrentForCard(item)) continue;
        var ik = getCardKey(item);
        var inQ = watchingPrefetchQueue.some(function (c) { return getCardKey(c) === ik; });
        if (!inQ) watchingPrefetchQueue.push(item);
      }
      if (!watchingPrefetchActive && watchingPrefetchQueue.length) {
        if (watchingPrefetchTimer) clearTimeout(watchingPrefetchTimer);
        watchingPrefetchTimer = setTimeout(runNextWatchingPrefetch, priorityCard ? 350 : 1200);
      }
    } catch (e) {}
  }

  function pauseWatchingQualityPrefetch() {
    try {
      if (watchingPrefetchTimer) {
        clearTimeout(watchingPrefetchTimer);
        watchingPrefetchTimer = null;
      }
      watchingPrefetchQueue = [];
      watchingPrefetchActive = false;
    } catch (e) {}
  }

  function runBestTorrentSearch(card, targetSeason, actionMode, searchOpts) {
    pauseWatchingQualityPrefetch();
    var isDownload = actionMode === 'download' || actionMode === 'copy_magnet';
    var minEpReq = Number(searchOpts && searchOpts.minEpisode) || 0;
    var autoPlayEpNum = Number(searchOpts && searchOpts.autoPlayEpisodeNum) || 0;
    var autoPlaySNum = Number(searchOpts && searchOpts.autoPlaySeason) || targetSeason || 0;
    ensureParserConfigured();
    if (!isDownload) ensureTorrserverConfigured();
    var cfg = getBestTorrentConfig();
    var safeCard = normalizeCardForParser(card, targetSeason);
    var title = safeCard.title || safeCard.name || safeCard.original_title || safeCard.original_name || '';

    var searchQuery = title;
    if (isCardTv(safeCard) && targetSeason > 0) {
      searchQuery = title + ' сезон ' + targetSeason;
    }

    if (Lampa.Noty) {
      var msg = actionMode === 'copy_magnet'
        ? '📋 Ищу раздачу для копирования magnet'
        : (isDownload ? 'Торшер: подбираю лучший торрент для скачивания' : 'Торшер: подбираю лучший торрент');
      if (isCardTv(safeCard) && targetSeason > 0) msg += ' (Сезон ' + targetSeason + ')';
      Lampa.Noty.show(msg + '…');
    }

    function handleParserResults(data) {
        var results = data && Array.isArray(data.Results) ? data.Results : [];
        var best = pickBestTorrentFromResults(safeCard, results, targetSeason, cfg, { minEpisode: minEpReq });
        if (!best) {
          if (Lampa.Noty) {
            if (minEpReq > 0) {
              Lampa.Noty.show('Торшер: ' + minEpReq + '-я серия ещё не появилась на трекерах — открываю список');
            } else {
              Lampa.Noty.show('Торшер: подходящая раздача не найдена — открываю список');
            }
          }
          openDirectTorrentSearch(safeCard);
          return;
        }

        function launchWinner() {
          var summary = buildBestTorrentSummaryLine(best);
          if (isDownload) {
            if (actionMode === 'copy_magnet') {
              var cpInfo = resolveTorrentMagnetAndFile(best.item, safeCard);
              var cpUri = (cpInfo && (cpInfo.magnet || cpInfo.fileUrl)) || '';
              if (cpUri && copyTextToClipboardSafe(cpUri)) {
                noty('📋 Magnet-ссылка скопирована в буфер (' + summary + ')');
              } else if (Lampa.Noty) {
                Lampa.Noty.show('Не удалось скопировать magnet-ссылку');
              }
              return;
            }
            if (Lampa.Noty) {
              Lampa.Noty.show('⬇ ' + summary + (best._softFallback ? ' (мягкий подбор)' : ''));
            }
            downloadTorrentItem(best.item, safeCard);
            return;
          }
          var winItem = Object.assign({}, best.item);
          if (isCardTv(safeCard)) {
            if (targetSeason > 0) winItem._season = targetSeason;
            if (best.epGot > 0) winItem._maxEp = best.epGot;
            else if (best.isComplete && best.epTotal > 0) winItem._maxEp = best.epTotal;
          }
          if (Lampa.Noty) {
            Lampa.Noty.show('▶ ' + summary + (best._softFallback ? ' (мягкий подбор)' : ''));
          }
          saveDeviceLocalTorrentForCard(safeCard, winItem, { manualPick: false, bestAvailable: true });
          var openOpts = autoPlayEpNum > 0
            ? { autoPlayEpisode: true, autoPlaySeason: autoPlaySNum, autoPlayEpisodeNum: autoPlayEpNum }
            : null;
          if (!openSavedTorrent(winItem, safeCard, openOpts)) {
            openDirectTorrentSearch(safeCard);
          }
        }

        // Боковая плашка с 3-секундным таймером для автообновлённого торрента онгоинга (или при sidePreview)
        if (!isDownload && searchOpts && searchOpts.sidePreview) {
          showSideCountdownToast({
            title: 'Новая ' + (autoPlayEpNum || minEpReq) + '-я серия найдена',
            subtitle: buildBestTorrentSummaryLine(best),
            actionLabel: 'Список',
            seconds: 3,
            onAction: function () { openDirectTorrentSearch(safeCard); },
            onTimeout: launchWinner
          });
          return;
        }

        // Вариант А (по умолчанию): мгновенный запуск
        if (!cfg.previewSec || cfg.previewSec <= 0 || !Lampa.Select) {
          launchWinner();
          return;
        }

        // Вариант Б (если включено превью 3с / 5с в настройках)
        var closed = false;
        var cancelled = false;
        var countdown = null;
        var baseTitle = isDownload ? 'Лучший вариант (скачивание)' : 'Лучший вариант';
        var keyNs = '.ruBestPreview';

        function cleanup() {
          closed = true;
          if (countdown) { countdown.stop(); countdown = null; }
          if (typeof window.$ === 'function') $(document).off(keyNs);
        }

        var summaryLine = buildBestTorrentSummaryLine(best);
        Lampa.Select.show({
          title: baseTitle + ' (' + cfg.previewSec + 'с)',
          _ru_custom_select: true,
          items: [
            {
              title: isDownload ? '⬇ Скачать сейчас' : '▶ Запустить сейчас',
              subtitle: summaryLine + ' · ' + best.title.slice(0, 72),
              selected: true,
              action: 'play'
            },
            {
              title: '📋 Открыть весь список торрентов',
              subtitle: 'Найдено раздач: ' + results.length,
              action: 'list'
            },
            {
              title: '⚙ Настроить автоподбор',
              subtitle: 'Изменить разрешение, битрейт или таймер превью',
              action: 'settings'
            }
          ],
          onSelect: function (a) {
            cleanup();
            if (!a || a.action === 'play') launchWinner();
            else if (a.action === 'list') openDirectTorrentSearch(safeCard);
            else if (a.action === 'settings') openBestTorrentSettingsMenu();
          },
          onBack: function () {
            cleanup();
            backToController('content');
          }
        });

        var openedAt = Date.now();
        if (typeof window.$ === 'function') {
          $(document).on('keydown' + keyNs + ' pointerdown' + keyNs, function () {
            if (Date.now() - openedAt > 250 && !cancelled) {
              cancelled = true;
              if (countdown) { countdown.stop(); countdown = null; }
              $('.selectbox__title').text(baseTitle);
            }
          });
        }

        countdown = createCountdown(
          cfg.previewSec,
          function (left) {
            if (!closed && !cancelled && typeof window.$ === 'function') {
              $('.selectbox__title').text(baseTitle + ' (' + left + 'с)');
            }
          },
          function () {
            if (closed || cancelled) return;
            cleanup();
            closeSelectOnly();
            launchWinner();
          },
          function () {
            if (typeof window.$ !== 'function') return !closed;
            var alive = $('.selectbox').length > 0;
            if (!alive) cleanup();
            return alive;
          },
          null
        );
    }

    var parserType = String((window.Lampa && Lampa.Storage && Lampa.Storage.get('parser_torrent_type', 'jackett')) || 'jackett').toLowerCase();
    function callLampaParserFallback(onFallbackFail) {
      if (!window.Lampa || !Lampa.Parser || typeof Lampa.Parser.get !== 'function') {
        if (typeof onFallbackFail === 'function') onFallbackFail();
        return;
      }
      Lampa.Parser.get(
        {
          search: searchQuery,
          search_one: safeCard.title || safeCard.name || '',
          search_two: safeCard.original_title || safeCard.original_name || '',
          movie: safeCard,
          page: 1
        },
        handleParserResults,
        function () {
          if (typeof onFallbackFail === 'function') onFallbackFail();
        }
      );
    }

    function finalParserFail() {
      noty('Торшер: ошибка парсера — открываю список торрентов');
      openDirectTorrentSearch(safeCard);
    }

    // Для Jackett/JacRed (99% пользователей и все публичные парсеры) сначала идём напрямую через изолированный Lampa.Reguest —
    // это полностью исключает «ошибку парсера» из-за конфликтов Lampa.Parser или неполных полей карточки из «Смотрю сейчас».
    if (parserType === 'jackett' || !parserType) {
      queryCardTorrentsDirect(
        safeCard,
        targetSeason,
        handleParserResults,
        function () {
          callLampaParserFallback(finalParserFail);
        }
      );
    } else {
      callLampaParserFallback(function () {
        queryCardTorrentsDirect(safeCard, targetSeason, handleParserResults, finalParserFail);
      });
    }
  }

  function launchBestTorrentFlow(card, actionMode) {
    var mode = (actionMode === 'download' || actionMode === 'copy_magnet') ? actionMode : 'watch';
    try {
      if (!card) return;
      var isTv = isCardTv(card);
      if (isTv) {
        // 1. Если сериал был в «Просмотрено» и вылез снова с новым сезоном — сразу берём новый сезон!
        var newSeason = detectNewSeasonForWatchedSeries(card);
        if (newSeason > 0) {
          noty('Новый сезон (Сезон ' + newSeason + ') — подбираю лучший торрент…');
          runBestTorrentSearch(card, newSeason, mode);
          return;
        }

        // 2. Если сезонов больше одного — быстрый выбор сезона
        var totalSeasons = Number(card.number_of_seasons || (card.last_episode_to_air && card.last_episode_to_air.season_number) || 0) || 0;
        if (totalSeasons > 1 && window.Lampa && Lampa.Select) {
          var sItems = [];
          for (var s = 1; s <= Math.min(totalSeasons, 40); s++) {
            sItems.push({
              title: 'Сезон ' + s,
              subtitle: (mode === 'copy_magnet' ? 'Скопировать magnet для ' : (mode === 'download' ? 'Скачать лучший торрент для ' : 'Подобрать лучший торрент для ')) + s + '-го сезона',
              season: s
            });
          }
          sItems.push({
            title: 'Все сезоны сразу',
            subtitle: 'Искать полную раздачу без фильтра по сезону',
            season: 0
          });
          sItems.push({
            title: '📋 Открыть список торрентов',
            subtitle: 'Выбрать раздачу вручную',
            season: -1
          });
          Lampa.Select.show({
            title: (mode === 'copy_magnet' ? 'Скопировать magnet — ' : (mode === 'download' ? 'Скачать сезон — ' : 'Выберите сезон — ')) + getCardTitle(card),
            _ru_custom_select: true,
            items: sItems,
            onSelect: function (a) {
              if (!a) return;
              if (a.season === -1) openDirectTorrentSearch(card);
              else runBestTorrentSearch(card, a.season, mode);
            },
            onBack: function () { backToController('content'); }
          });
          return;
        }
      }

      runBestTorrentSearch(card, isTv ? 1 : 0, mode);
    } catch (e) {
      logWarn('launchBestTorrentFlow', e);
      openDirectTorrentSearch(card);
    }
  }

  function openBestTorrentSettingsMenu(onBack) {
    if (!window.Lampa || !Lampa.Select) return;
    var cfg = getBestTorrentConfig();
    var presetObj = getBestPresetById(cfg.preset);
    var presetLabel = presetObj ? presetObj.name : 'Свой профиль';
    var resLabels = { '1080': '1080p (Full HD)', '2160': '2160p (4K)', '720': '720p (HD)', 'any': 'Любое' };
    var brLabel = cfg.maxBitrate > 0 ? ('До ' + cfg.maxBitrate + ' Мбит/с') : 'Максимальный';
    var rusLabels = { required: 'Обязательно', prefer: 'Предпочтительно', any: 'Не важно' };
    var dvLabels = { exclude: 'Исключить', any: 'Любой', prefer: 'Предпочитать DV' };
    var hdrLabels = { any: 'Любой', prefer: 'Предпочитать HDR', exclude: 'Исключить' };
    var modeLabel = cfg.previewSec > 0 ? ('Превью ' + cfg.previewSec + ' сек (вариант Б)') : 'Сразу запускать (вариант А)';

    var items = [
      { title: 'Профиль устройства: ' + presetLabel, subtitle: 'Готовые пресеты (локально для этого устройства)', action: 'preset' },
      { title: 'Режим кнопки Play: ' + modeLabel, subtitle: 'Мгновенный запуск или превью раздачи с таймером', action: 'preview' },
      { title: 'Разрешение: ' + (resLabels[cfg.resolution] || cfg.resolution), subtitle: 'Целевое качество видео', action: 'resolution' },
      { title: 'Битрейт: ' + brLabel, subtitle: 'Ограничение под скорость интернета', action: 'bitrate' },
      { title: 'Русская аудиодорожка: ' + (rusLabels[cfg.rusAudio] || cfg.rusAudio), subtitle: 'Требование русской озвучки', action: 'rus' },
      { title: 'Dolby Vision (для 4K): ' + (dvLabels[cfg.dvMode] || cfg.dvMode), subtitle: 'Исключить, если на экране фиолетовые цвета', action: 'dv' },
      { title: 'HDR (для 4K): ' + (hdrLabels[cfg.hdrMode] || cfg.hdrMode), subtitle: 'Учёт HDR10 / HLG', action: 'hdr' },
      { title: 'Исключать экранки (CAM/TS): ' + (cfg.excludeCam ? 'Да' : 'Нет'), subtitle: 'Отсеивать CAMRip / TS / Telesync', action: 'cam' },
      { title: 'Минимум раздающих: ' + (cfg.minSeeders > 0 ? ('от ' + cfg.minSeeders) : 'Любое'), subtitle: 'Для быстрого старта без буферизации', action: 'seeders' },
      { title: 'Автозапуск, если 1 файл в торренте: ' + (isAutoPlaySingleFileEnabled() ? 'Да' : 'Нет'), subtitle: 'Сразу запускать фильм в плеере без окна списка файлов', action: 'single_file' },
      { title: 'Автозапуск серии из «Смотрю сейчас»: ' + (isAutoPlayWatchingEpisodeEnabled() ? 'Да' : 'Нет'), subtitle: 'Сразу запускать текущую (или следующую) серию сериала', action: 'watching_ep' }
    ];

    function reopen() { setTimeout(function () { openBestTorrentSettingsMenu(onBack); }, 60); }

    Lampa.Select.show({
      title: 'Автоподбор лучшего торрента',
      _ru_custom_select: true,
      items: items,
      onSelect: function (a) {
        if (!a) return;
        if (a.action === 'preset') {
          Lampa.Select.show({
            title: 'Выберите готовый профиль',
            _ru_custom_select: true,
            items: BEST_TORRENT_PRESETS.map(function (p) {
              return { title: (cfg.preset === p.id ? '✓ ' : '') + p.name, subtitle: p.desc, id: p.id };
            }),
            onSelect: function (pa) {
              if (pa && pa.id) {
                applyBestTorrentPreset(pa.id);
                noty('Профиль применён: ' + (getBestPresetById(pa.id) || {}).name);
              }
              reopen();
            },
            onBack: reopen
          });
        } else if (a.action === 'preview') {
          Lampa.Select.show({
            title: 'Режим запуска с кнопки Play',
            _ru_custom_select: true,
            items: [
              { title: (cfg.previewSec === 0 ? '✓ ' : '') + 'Сразу запускать (вариант А)', subtitle: 'Мгновенный старт лучшей раздачи', val: 0 },
              { title: (cfg.previewSec === 3 ? '✓ ' : '') + 'Превью 3 секунды (вариант Б)', subtitle: 'Показать выбранную раздачу перед стартом', val: 3 },
              { title: (cfg.previewSec === 5 ? '✓ ' : '') + 'Превью 5 секунд (вариант Б)', subtitle: 'Показать выбранную раздачу перед стартом', val: 5 }
            ],
            onSelect: function (sa) { updateBestTorrentField({ previewSec: sa.val }); reopen(); },
            onBack: reopen
          });
        } else if (a.action === 'resolution') {
          Lampa.Select.show({
            title: 'Целевое разрешение',
            _ru_custom_select: true,
            items: [
              { title: '1080p (Full HD)', val: '1080' },
              { title: '2160p (4K)', val: '2160' },
              { title: '720p (HD)', val: '720' },
              { title: 'Любое', val: 'any' }
            ],
            onSelect: function (sa) { updateBestTorrentField({ resolution: sa.val }); reopen(); },
            onBack: reopen
          });
        } else if (a.action === 'bitrate') {
          Lampa.Select.show({
            title: 'Ограничение битрейта',
            _ru_custom_select: true,
            items: [
              { title: 'Максимальный (без лимита)', val: 0 },
              { title: 'Высокий (до 20 Мбит/с)', val: 20 },
              { title: 'Средний (до 10 Мбит/с)', val: 10 },
              { title: 'Эконом / мобильный (до 6 Мбит/с)', val: 6 },
              { title: 'Минимум (до 3 Мбит/с)', val: 3 }
            ],
            onSelect: function (sa) { updateBestTorrentField({ maxBitrate: sa.val }); reopen(); },
            onBack: reopen
          });
        } else if (a.action === 'rus') {
          Lampa.Select.show({
            title: 'Русская аудиодорожка',
            _ru_custom_select: true,
            items: [
              { title: 'Обязательно', val: 'required' },
              { title: 'Предпочтительно', val: 'prefer' },
              { title: 'Не важно (оригинал / любая)', val: 'any' }
            ],
            onSelect: function (sa) { updateBestTorrentField({ rusAudio: sa.val }); reopen(); },
            onBack: reopen
          });
        } else if (a.action === 'dv') {
          Lampa.Select.show({
            title: 'Dolby Vision (для 4K)',
            _ru_custom_select: true,
            items: [
              { title: 'Исключить Dolby Vision', val: 'exclude' },
              { title: 'Любой (без разницы)', val: 'any' },
              { title: 'Предпочитать Dolby Vision', val: 'prefer' }
            ],
            onSelect: function (sa) { updateBestTorrentField({ dvMode: sa.val }); reopen(); },
            onBack: reopen
          });
        } else if (a.action === 'hdr') {
          Lampa.Select.show({
            title: 'HDR (для 4K)',
            _ru_custom_select: true,
            items: [
              { title: 'Любой', val: 'any' },
              { title: 'Предпочитать HDR', val: 'prefer' },
              { title: 'Исключить HDR', val: 'exclude' }
            ],
            onSelect: function (sa) { updateBestTorrentField({ hdrMode: sa.val }); reopen(); },
            onBack: reopen
          });
        } else if (a.action === 'cam') {
          updateBestTorrentField({ excludeCam: !cfg.excludeCam });
          reopen();
        } else if (a.action === 'single_file') {
          setBool('auto_play_single_file', !isAutoPlaySingleFileEnabled());
          reopen();
        } else if (a.action === 'watching_ep') {
          setBool('auto_play_watching_episode', !isAutoPlayWatchingEpisodeEnabled());
          reopen();
        } else if (a.action === 'seeders') {
          Lampa.Select.show({
            title: 'Минимум раздающих (сидов)',
            _ru_custom_select: true,
            items: [
              { title: 'Любое количество', val: 0 },
              { title: 'От 3 сидов', val: 3 },
              { title: 'От 5 сидов (по умолчанию)', val: 5 },
              { title: 'От 10 сидов', val: 10 },
              { title: 'От 20 сидов', val: 20 }
            ],
            onSelect: function (sa) { updateBestTorrentField({ minSeeders: sa.val }); reopen(); },
            onBack: reopen
          });
        }
      },
      onBack: function () {
        if (typeof onBack === 'function') onBack();
        else backToController('settings_component');
      }
    });
  }


  // --- Скачивание торрентов: системный выбор приложения (magnet) и копирование magnet ---

  function getDownloadActionMode() {
    var v = getStr('dl_action_mode', 'app');
    return v === 'copy' ? 'copy' : 'app';
  }

  function cleanupLegacyDownloadClientStorage() {
    try {
      var legacyKey = PLUGIN_ID + '_dl_' + 'client_cfg';
      if (window.Lampa && Lampa.Storage && Lampa.Storage.get(legacyKey, null)) {
        Lampa.Storage.set(legacyKey, '');
      }
    } catch (e) {}
  }

  var lastParserTorrentResults = [];

  function hookParserResultsCache() {
    // Единая точка перехвата Lampa.Parser.get (кэш результатов + авто-фолбэк)
    patchParserFallback();
  }

  function normalizeTorrentTitleForMatch(str) {
    return String(str || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function findFocusedTorrentItem() {
    try {
      if (typeof window.$ !== 'function') return null;
      var $el = lastFocusedTorrentEl && $(lastFocusedTorrentEl).closest('.torrent-item').length
        ? $(lastFocusedTorrentEl).closest('.torrent-item').first()
        : $('.torrent-item.focus:not(.hide)').first();
      if (!$el.length) $el = $('.torrent-item.focus').first();
      if (!$el.length) return null;
      var raw = $el[0].torrent_data || $el.data('item') || $el.data('torrent') || null;
      if (raw && typeof raw === 'object' && (raw.MagnetUri || raw.Link || raw.Hash || raw.magnet || raw.link)) {
        return raw;
      }
      if (lastParserTorrentResults.length) {
        var domTitle = normalizeTorrentTitleForMatch($el.find('.torrent-item__title').text() || '');
        var domSize = normalizeTorrentTitleForMatch($el.find('.torrent-item__size').text() || '');
        if (domTitle) {
          var exactMatches = [];
          for (var i = 0; i < lastParserTorrentResults.length; i++) {
            var it = lastParserTorrentResults[i];
            var tTitle = normalizeTorrentTitleForMatch(it && (it.Title || it.title));
            if (tTitle && tTitle === domTitle) exactMatches.push(it);
          }
          if (exactMatches.length === 1) return exactMatches[0];
          if (exactMatches.length > 1) {
            if (domSize) {
              for (var j = 0; j < exactMatches.length; j++) {
                var sVal = normalizeTorrentTitleForMatch(exactMatches[j].Size || exactMatches[j].size || '');
                if (sVal && (domSize.indexOf(sVal) !== -1 || sVal.indexOf(domSize) !== -1)) return exactMatches[j];
              }
            }
            return exactMatches[0];
          }
          var bestSub = null;
          var bestSubLen = 0;
          for (var k = 0; k < lastParserTorrentResults.length; k++) {
            var it2 = lastParserTorrentResults[k];
            var tTitle2 = normalizeTorrentTitleForMatch(it2 && (it2.Title || it2.title));
            if (!tTitle2) continue;
            if (domTitle.indexOf(tTitle2) !== -1 || tTitle2.indexOf(domTitle) !== -1) {
              var mLen = Math.min(domTitle.length, tTitle2.length);
              if (mLen > bestSubLen) {
                bestSubLen = mLen;
                bestSub = it2;
              }
            }
          }
          if (bestSub) return bestSub;
        }
        var $allVis = $('.torrent-item:not(.hide)');
        if ($allVis.length === lastParserTorrentResults.length) {
          var idx = $allVis.index($el);
          if (idx >= 0 && idx < lastParserTorrentResults.length) {
            return lastParserTorrentResults[idx];
          }
        }
      }
    } catch (e) {}
    return null;
  }

  function resolveTorrentMagnetAndFile(torrentItem, card) {
    var t = torrentItem || {};
    var link = String(t.Link || t.link || t.url || '').trim();
    var magnet = String(t.MagnetUri || t.magnet || '').trim();
    var hash = extractTorrentInfoHash(t.Hash || t.hash || '') || extractTorrentInfoHash(magnet) || extractTorrentInfoHash(link);
    var title = String(t.Title || t.title || (card ? getCardTitle(card) : '') || 'torrent');
    if (!magnet && hash) magnet = buildPortableMagnet(hash, title);
    var fileUrl = (/^https?:\/\//i.test(link) && link.indexOf('magnet:') !== 0) ? link : '';
    return {
      title: title,
      hash: hash,
      magnet: magnet,
      fileUrl: fileUrl,
      uri: magnet || fileUrl
    };
  }

  function copyTextToClipboardSafe(txt) {
    try {
      if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(txt);
        return true;
      }
      var ta = document.createElement('textarea');
      ta.value = txt;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand && document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) {
      return false;
    }
  }

  function sendToLocalTorrentClient(info, card) {
    var magnet = info && info.magnet ? String(info.magnet) : '';
    var fileUrl = info && info.fileUrl ? String(info.fileUrl) : '';
    var uri = magnet || fileUrl;
    if (!uri) {
      noty('У раздачи нет magnet-ссылки или файла');
      return;
    }
    try {
      var isAndroid = !!(window.Lampa && Lampa.Platform && typeof Lampa.Platform.is === 'function' && Lampa.Platform.is('android'));
      if (isAndroid) {
        // 1. Нативный мост AndroidJS.openTorrentLink — открывает системный Intent.ACTION_VIEW (выбор между всеми торрент-клиентами без WebView ERR_UNKNOWN_URL_SCHEME)
        if (window.AndroidJS && typeof window.AndroidJS.openTorrentLink === 'function') {
          try {
            var metaJson = JSON.stringify({
              title: (info && info.title) || (card && getCardTitle(card)) || '',
              poster: (card && card.poster_path) || ''
            });
            window.AndroidJS.openTorrentLink(uri, metaJson);
            noty('Открываю выбор торрент-клиента…');
            return;
          } catch (errJs) {
            logWarn('sendToLocalTorrentClient:AndroidJS', errJs);
          }
        }
        // 2. Обёртка Lampa.Android.openTorrent(SERVER) — передаём структурированный объект, как требует Lampa
        if (window.Lampa && Lampa.Android && typeof Lampa.Android.openTorrent === 'function') {
          try {
            Lampa.Android.openTorrent({
              object: { MagnetUri: magnet || uri, Link: fileUrl || uri, Title: (info && info.title) || '' },
              movie: card || {}
            });
            noty('Передано в системный торрент-клиент');
            return;
          } catch (errOt) {
            logWarn('sendToLocalTorrentClient:openTorrentObj', errOt);
          }
        }
        // 3. Если есть прямой http(s) .torrent файл — WebView скачает его без ERR_UNKNOWN_URL_SCHEME
        if (fileUrl && /^https?:\/\//i.test(fileUrl) && window.Lampa && Lampa.Android && typeof Lampa.Android.openLink === 'function') {
          Lampa.Android.openLink(fileUrl);
          noty('Скачивание .torrent-файла для открытия в клиенте…');
          return;
        }
        // 4. Никогда не отдаём magnet: в Android WebView openLink (вызывает ERR_UNKNOWN_URL_SCHEME) — копируем в буфер
        if (copyTextToClipboardSafe(uri)) {
          noty('Magnet-ссылка скопирована в буфер (вставьте в торрент-клиент)');
          return;
        }
      }
      // Десктоп / браузер: стандартный переход по magnet:
      var a = document.createElement('a');
      a.href = uri;
      a.rel = 'noopener noreferrer';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { try { document.body.removeChild(a); } catch (e) {} }, 250);
      noty('Открываю magnet-ссылку в торрент-клиенте…');
    } catch (e) {
      logWarn('sendToLocalTorrentClient', e);
      noty('Не удалось передать торрент в локальный клиент');
    }
  }

  function downloadTorrentItem(torrentItem, card, forcedMode) {
    try {
      var info = resolveTorrentMagnetAndFile(torrentItem, card);
      if (!info || !info.uri) {
        noty('У этой раздачи нет magnet-ссылки');
        return;
      }
      var mode = forcedMode || getDownloadActionMode();
      if (mode === 'copy') {
        var uri = info.magnet || info.fileUrl || '';
        if (uri && copyTextToClipboardSafe(uri)) {
          noty('📋 Magnet-ссылка скопирована в буфер');
        } else {
          noty('Не удалось скопировать magnet-ссылку');
        }
        return;
      }
      sendToLocalTorrentClient(info, card);
    } catch (e) {
      logWarn('downloadTorrentItem', e);
    }
  }

  function openPublicParsersMenu() {
    if (!window.Lampa || !Lampa.Select) return;
    var primary = getPrimaryParser();
    var backups = getBackupParserIds();
    var autoFb = isParserAutoFallbackEnabled();
    var directPlay = isPlayDirectTorrentsEnabled();

    var items = [
      {
        title: 'Основной парсер: ' + primary.name,
        subtitle: primary.url + ' · ' + formatParserHealthLabel(primary.id),
        action: 'primary'
      },
      {
        title: 'Запасные парсеры (' + backups.length + ' активных)',
        subtitle: 'Настроить очередь резерва и приоритет',
        action: 'backups'
      },
      {
        title: 'Проверить доступность всех парсеров',
        subtitle: 'Пинг всех ' + PUBLIC_PARSERS.length + ' публичных серверов',
        action: 'check_all'
      },
      {
        title: 'Автовыбор самого быстрого парсера',
        subtitle: 'Проверить все и поставить быстрейший основным',
        action: 'pick_fastest'
      },
      {
        title: 'Автопереключение при пустом поиске: ' + (autoFb ? 'Вкл' : 'Выкл'),
        subtitle: 'Если основной парсер пуст или не отвечает — искать в запасных',
        action: 'toggle_fallback'
      },
      {
        title: 'Кнопка Play → лучший торрент: ' + (directPlay ? 'Вкл' : 'Выкл'),
        subtitle: 'Play запускает лучший торрент, рядом — кнопка «Список торрентов»',
        action: 'toggle_direct_play'
      },
      {
        title: 'Применить настройки TorrServer (localhost:8090)',
        subtitle: 'Встроенный клиент, база, буфер предзагрузки и TrackTimecode',
        action: 'apply_torrserver_defaults'
      }
    ];

    Lampa.Select.show({
      title: 'Публичные парсеры',
      items: items,
      onSelect: function (a) {
        if (!a) return;
        if (a.action === 'primary') {
          openPrimaryParserPicker(openPublicParsersMenu);
        } else if (a.action === 'backups') {
          openBackupParsersMenu(openPublicParsersMenu);
        } else if (a.action === 'check_all') {
          noty('Проверяю доступность ' + PUBLIC_PARSERS.length + ' парсеров…');
          pickFastestLiveParser(function (best, liveCount, total) {
            if (Lampa.Noty) {
              var msg = 'Доступно парсеров: ' + liveCount + ' из ' + total;
              if (best) msg += ' (быстрейший: ' + best.name + ', ' + parserHealthMap[best.id].ms + ' мс)';
              Lampa.Noty.show(msg);
            }
            setTimeout(openPublicParsersMenu, 80);
          });
        } else if (a.action === 'pick_fastest') {
          noty('Ищу самый быстрый живой парсер…');
          pickFastestLiveParser(function (best, liveCount) {
            if (best) {
              var oldPrimary = getPrimaryParserId();
              setPrimaryParserId(best.id);
              if (oldPrimary && oldPrimary !== best.id) {
                var nextB = getBackupParserIds().filter(function (x) { return x !== best.id; });
                if (nextB.indexOf(oldPrimary) === -1) nextB.unshift(oldPrimary);
                setBackupParserIds(nextB);
              }
              noty('Выбран: ' + best.name + ' (' + parserHealthMap[best.id].ms + ' мс)');
            } else if (Lampa.Noty) {
              Lampa.Noty.show('Ни один публичный парсер не ответил (' + liveCount + ')');
            }
            setTimeout(openPublicParsersMenu, 80);
          });
        } else if (a.action === 'toggle_fallback') {
          setBool('parser_auto_fallback', !autoFb);
          setTimeout(openPublicParsersMenu, 60);
        } else if (a.action === 'toggle_direct_play') {
          setBool('play_direct_torrents', !directPlay);
          setTimeout(openPublicParsersMenu, 60);
        } else if (a.action === 'apply_torrserver_defaults') {
          applyTorrserverDefaults();
          noty('TorrServer настроен: встроенный клиент, localhost:8090');
          setTimeout(openPublicParsersMenu, 80);
        }
      },
      onBack: function () { backToController('settings_component'); }
    });
  }


  // --- Золотой стиль, скрытие 3-точечного индикатора и заставка Торшера v0.80 ---

  function getSplashAnimMode() {
    var m = String(Lampa.Storage.get(PLUGIN_ID + '_splash_mode', 'splash') || 'splash');
    return (m === 'splash' || m === 'icon' || m === 'off') ? m : 'splash';
  }

  function tagThreeDotHeaderIndicator() {
    try {
      if (typeof window.$ !== 'function') return;
      $('.head__markers, .head__marker, .head__status').addClass('ru-head-three-dots');
      $('.ru-head-cfg, .ru-head-account, .ru-head-best12m, .ru-head-friends').removeClass('ru-head-three-dots');
      $('.head .head__action, .head__body > div').each(function () {
        var $el = $(this);
        if ($el.hasClass('ru-head-cfg') || $el.hasClass('ru-head-account') || $el.hasClass('ru-head-best12m') || $el.hasClass('ru-head-friends')) return;
        if ($el.hasClass('head__logo') || $el.hasClass('head__title') || $el.hasClass('head__time') || $el.hasClass('head__actions') || $el.hasClass('head__menu-icon')) return;
        if ($el.hasClass('open--search') || $el.hasClass('open--settings') || $el.hasClass('open--profile') || $el.hasClass('full--screen') || $el.hasClass('open--feed')) return;
        var cls = String(this.className || '');
        var circles = $el.find('circle').length;
        var childSpans = $el.children('span, i, div').length;
        var w = $el.outerWidth ? ($el.outerWidth() || 0) : 0;
        var isMarkerCls = /marker|server|status|torr|dot|ping|socket|online/i.test(cls);
        if (isMarkerCls || circles === 3 || (w > 0 && w <= 24 && (circles >= 2 || childSpans === 3))) {
          $el.addClass('ru-head-three-dots');
        }
      });
    } catch (e) {}
  }

  function applyTorsherVisualPrefs() {
    try {
      if (typeof window.$ !== 'function') return;
      $('body').toggleClass('ru-gold-theme', getBool('gold_accent', true));
      $('body').toggleClass('ru-hide-head-dots', getBool('hide_head_dots', true));
      tagThreeDotHeaderIndicator();
    } catch (e) {}
  }

  var splashPlayedOnce = false;

  function getLampaLogoSvgMarkup() {
    // Точная векторная копия официальной эмблемы Lampa (2 верхних полумесяца + нижний перевёрнутый полумесяц + круг)
    return (
      '<svg viewBox="8.5 15.25 183 169.5" xmlns="http://www.w3.org/2000/svg">' +
        '<path d="M 54.69 186.24 A 91.50 91.50 0 1 1 145.31 186.24 A 81.50 81.50 0 1 0 54.69 186.24 Z" fill="#ffffff"/>' +
        '<path d="M 36.39 146.86 A 69.75 69.75 0 1 1 163.61 146.86 A 65.00 65.00 0 1 0 36.39 146.86 Z" fill="#ffffff"/>' +
        '<path d="M 62.88 97.30 A 51.50 51.50 0 1 0 137.12 97.30 A 43.25 43.25 0 1 1 62.88 97.30 Z" fill="#ffffff"/>' +
        '<circle cx="100" cy="119.75" r="30.00" fill="#ffffff"/>' +
      '</svg>'
    );
  }

  var torsherSplashRunning = false;
  var torsherSplashFinished = false;
  var torsherSplashWaiters = [];

  function notifyTorsherSplashReady() {
    if (torsherSplashFinished) return;
    torsherSplashFinished = true;
    torsherSplashRunning = false;
    var q = torsherSplashWaiters.slice();
    torsherSplashWaiters = [];
    for (var i = 0; i < q.length; i++) {
      try { q[i](); } catch (eCb) {}
    }
  }

  function whenTorsherSplashReady(cb) {
    if (typeof cb !== 'function') return;
    if (torsherSplashFinished || !torsherSplashRunning) {
      cb();
      return;
    }
    torsherSplashWaiters.push(cb);
  }

  function playTorsherStartupAnimation() {
    try {
      if (splashPlayedOnce) return;
      splashPlayedOnce = true;
      if (isLiteMode()) { notifyTorsherSplashReady(); return; }
      var mode = getSplashAnimMode();
      if (mode === 'off') { notifyTorsherSplashReady(); return; }
      if (typeof window.$ !== 'function') { notifyTorsherSplashReady(); return; }

      if (mode === 'icon') {
        notifyTorsherSplashReady();
        setTimeout(function () {
          var $ico = $('.head__actions .ru-head-account');
          if ($ico.length) {
            $ico.removeClass('ru-icon-anim');
            setTimeout(function () { $ico.addClass('ru-icon-anim'); }, 20);
          }
        }, 700);
        return;
      }

      if ($('#ru-torsher-splash').length) return;
      torsherSplashRunning = true;
      var snap = (typeof captureLampaWelcomeGeometry === 'function') ? captureLampaWelcomeGeometry() : null;

      var liveHeadSvg = (!snap || !snap.svgHtml) && typeof document !== 'undefined' && document.querySelector
        ? document.querySelector('.head__logo-icon svg, .head__logo svg')
        : null;
      var lampaSvgHtml = (snap && snap.svgHtml) ? snap.svgHtml : (liveHeadSvg ? liveHeadSvg.outerHTML : getLampaLogoSvgMarkup());
      var torsherSvg =
        '<svg class="ru-splash-svg" viewBox="0 0 160 200" fill="none" xmlns="http://www.w3.org/2000/svg">' +
          '<defs>' +
            '<radialGradient id="ruSpLightCone" cx="50%" cy="0%" r="100%">' +
              '<stop offset="0%" stop-color="#facc15" stop-opacity="0.54"/>' +
              '<stop offset="55%" stop-color="#f5c518" stop-opacity="0.18"/>' +
              '<stop offset="100%" stop-color="#f5c518" stop-opacity="0"/>' +
            '</radialGradient>' +
            '<clipPath id="ruSpChainClip">' +
              '<rect x="86" y="86" width="36" height="68"/>' +
            '</clipPath>' +
          '</defs>' +
          '<polygon class="ru-sp-glow" points="44,86 116,86 150,190 10,190" fill="url(#ruSpLightCone)"/>' +
          '<path class="ru-sp-stand" d="M80 90 V176 M52 176 H108" stroke="#cbd5e1" stroke-width="5" stroke-linecap="round"/>' +
          '<path class="ru-sp-shade" d="M50 42 H110 L122 86 H38 Z" stroke="#e2e8f0" stroke-width="4.5" stroke-linejoin="round" fill="rgba(255,255,255,0.06)"/>' +
          '<g clip-path="url(#ruSpChainClip)">' +
            '<g class="ru-sp-chain">' +
              '<line x1="104" y1="62" x2="104" y2="114" stroke="#facc15" stroke-width="2.2" stroke-dasharray="2.5 2.5"/>' +
              '<circle cx="104" cy="118" r="4.2" fill="#facc15"/>' +
            '</g>' +
          '</g>' +
        '</svg>';

      var $ov = $(
        '<div id="ru-torsher-splash" class="ru-splash-overlay">' +
          '<div class="ru-splash-stage">' +
            '<div class="ru-sp-lampa-logo">' + lampaSvgHtml + '</div>' +
            torsherSvg +
          '</div>' +
          '<div class="ru-splash-brand">' +
            '<div class="ru-splash-title">ТОРШЕР</div>' +
            '<div class="ru-splash-ver">' + PLUGIN_VER + '</div>' +
          '</div>' +
        '</div>'
      );

      if (snap && snap.bgColor) $ov.css('background-color', snap.bgColor);
      if (snap && snap.bgImage) $ov.css('background-image', snap.bgImage);

      var dismissed = false;
      function dismiss() {
        if (dismissed) return;
        dismissed = true;
        // Монтируем «Кто смотрит?» или мастер настройки СРАЗУ под заставкой Торшера,
        // чтобы при затухании #ru-torsher-splash не было ни кадра проскакивания главной страницы
        notifyTorsherSplashReady();
        $ov.addClass('is-hiding');
        setTimeout(function () {
          try { $ov.remove(); } catch (e) {}
          try {
            if (typeof document !== 'undefined' && document.querySelector('.ru-picker-overlay') && window.Lampa && Lampa.Controller) {
              Lampa.Controller.toggle('ru_profile_picker');
            }
          } catch (eCtrl) {}
        }, 450);
      }

      $ov.on('click', dismiss);
      $('body').append($ov);

      // Точный FLIP-расчёт: ставим нашу иконку Lampa пиксел-в-пиксел на место родной иконки .welcome
      try {
        var logoEl = $ov.find('.ru-sp-lampa-logo')[0];
        if (logoEl && typeof logoEl.getBoundingClientRect === 'function') {
          logoEl.style.transform = 'none';
          var targetRect = logoEl.getBoundingClientRect();
          logoEl.style.transform = '';
          if (targetRect && targetRect.width > 8) {
            var vw = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 0;
            var vh = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 0;
            var srcCx = (snap && snap.cx > 0) ? snap.cx : (vw / 2);
            var srcCy = (snap && snap.cy > 0) ? snap.cy : (vh / 2);
            // Если DOM .welcome уже закрыт — калибровка по реальному экрану Lampa (40% vw портрет, 22.3% vh альбом)
            var srcW = (snap && snap.width > 20) ? snap.width : (vh > vw ? vw * 0.40 : vh * 0.223);
            if (srcW > 20) {
              var tCx = targetRect.left + targetRect.width / 2;
              var tCy = targetRect.top + targetRect.height / 2;
              var dx = Math.round((srcCx - tCx) * 10) / 10;
              var dy = Math.round((srcCy - tCy) * 10) / 10;
              var sc = Math.max(1.1, Math.min(10.0, srcW / targetRect.width));
              $ov[0].style.setProperty('--ru-sp-dx', dx + 'px');
              $ov[0].style.setProperty('--ru-sp-dy', dy + 'px');
              $ov[0].style.setProperty('--ru-sp-scale', sc.toFixed(3));
            }
          }
        }
      } catch (eFlip) {}

      // Запускаем анимацию на следующем кадре, чтобы стартовая позиция отрисовалась без скачка
      var startAnim = function () {
        $ov.addClass('is-running');
        setTimeout(function () {
          if (!dismissed) $ov.addClass('is-lit');
        }, 1320);
      };
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(function () {
          window.requestAnimationFrame(startAnim);
        });
      } else {
        setTimeout(startAnim, 20);
      }

      setTimeout(dismiss, 2350);
    } catch (e) {
      logWarn('playTorsherStartupAnimation', e);
      notifyTorsherSplashReady();
    }
  }


  // --- Меню действий скачивания (долгий тап по конкретной раздаче) ---

  function openDownloadChoiceMenu(torrentItem, card, isBestFlow, extraLampaItems, extraLampaOnSelect) {
    try {
      if (!window.Lampa || !Lampa.Select) {
        if (isBestFlow) runBestTorrentSearch(card, 0, 'download');
        else if (torrentItem) downloadTorrentItem(torrentItem, card, 'app');
        return;
      }

      var baseTitle = (torrentItem && (torrentItem.Title || torrentItem.title)) || (card && getCardTitle(card)) || 'Скачивание торрента';
      if (baseTitle.length > 44) baseTitle = baseTitle.slice(0, 44) + '…';

      var items = [
        {
          title: '⬇ Скачать (выбрать приложение)',
          subtitle: 'Открыть системный выбор торрент-клиента (magnet)',
          _ru_dl6a: 'client',
          selected: true
        },
        {
          title: '📋 Скопировать magnet-ссылку',
          subtitle: 'Скопировать magnet-ссылку в буфер обмена',
          _ru_dl6a: 'copy'
        }
      ];

      if (Array.isArray(extraLampaItems) && extraLampaItems.length) {
        for (var i = 0; i < extraLampaItems.length; i++) {
          var ex = extraLampaItems[i];
          if (ex && ex.title) items.push(ex);
        }
      }

      function executeAction(kind) {
        if (isBestFlow) {
          if (kind === 'copy') runBestTorrentSearch(card, 0, 'copy_magnet');
          else launchBestTorrentFlow(card, 'download');
          return;
        }
        if (!torrentItem) return;
        downloadTorrentItem(torrentItem, card, kind === 'copy' ? 'copy' : 'app');
      }

      Lampa.Select.show({
        title: baseTitle,
        items: items,
        _ru_custom_select: true,
        onSelect: function (item) {
          if (item && item._ru_dl6a) {
            closeSelectOnly();
            executeAction(item._ru_dl6a);
            return;
          }
          if (typeof extraLampaOnSelect === 'function') {
            return extraLampaOnSelect.apply(this, arguments);
          }
        },
        onBack: function () {
          backToController('content');
        }
      });
    } catch (e) {
      logWarn('openDownloadChoiceMenu', e);
    }
  }

  // --- Вариант 4Б: Единый конструктор «Моей комбинации» ---

  function openComboHubMenu() {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var curRows = typeof getCustomComboRowIds === 'function' ? getCustomComboRowIds() : [];
      var cnt = Array.isArray(curRows) ? curRows.length : 0;
      Lampa.Select.show({
        title: 'Конструктор: Моя комбинация (' + cnt + ' рядов)',
        items: [
          {
            title: '⚡ Готовые пресеты',
            subtitle: 'Выбрать базовый набор подборок в 1 клик',
            action: 'preset',
            selected: true
          },
          {
            title: '☑ Выбрать ряды (по одному)',
            subtitle: 'Добавить, убрать или переставить любой отдельный ряд из любого раздела (' + cnt + ' выбрано)',
            action: 'rows'
          },
          {
            title: '↕ Порядок рядов',
            subtitle: 'Переместить выбранные подборки выше или ниже',
            action: 'order'
          },
          {
            title: '👁 Применить и открыть «Мою комбинацию»',
            subtitle: 'Сразу перейти на экран с текущими рядами',
            action: 'apply'
          },
          {
            title: '↺ Сбросить по умолчанию',
            subtitle: 'Вернуть стартовый набор рядов',
            action: 'reset'
          }
        ],
        _ru_custom_select: true,
        onSelect: function (item) {
          if (!item) return;
          if (item.action === 'preset') openComboPresetLoader();
          else if (item.action === 'rows') openUniversalRowEditor('combo', openComboHubMenu);
          else if (item.action === 'order') openComboOrderSelect();
          else if (item.action === 'apply') {
            closeSelectOnly();
            if (typeof closeSettingsCompletely === 'function') closeSettingsCompletely();
            clearCache();
            settingsDirty = false;
            reloadMain('combo', false);
          } else if (item.action === 'reset') {
            Lampa.Storage.set(PLUGIN_ID + '_combo_rows', []);
            clearCache();
            settingsDirty = true;
            noty('«Моя комбинация» сброшена по умолчанию');
            setTimeout(openComboHubMenu, 120);
          }
        },
        onBack: function () {
          if (typeof isRightSettingsDomOpen === 'function' && isRightSettingsDomOpen()) {
            backToSettings();
          } else {
            backToController('content');
          }
        }
      });
    } catch (e) {
      logWarn('openComboHubMenu', e);
    }
  }

  // --- Пункт #3: Вкладка «Торренты» в поиске + скрытие вкладки AI ---

  function hideAiSearchTabInDom() {
    try {
      if (typeof window.$ !== 'function') return;
      $('.search-sources .search-source, .search__sources .search-source, .search-sources .selector, .search__sources .selector, .search-box .selector, .search .selector, .search .search-source').each(function () {
        var $el = $(this);
        var txt = String($el.text() || '').trim().toLowerCase();
        var src = String($el.attr('data-source') || '').trim().toLowerCase();
        if (txt.length > 36) return;
        if (
          src === 'ai' ||
          src.indexOf('ai') === 0 ||
          txt === 'ai' ||
          txt === 'ии' ||
          txt.indexOf('ai-') === 0 ||
          txt.indexOf('ai ') === 0 ||
          txt.indexOf('ассистент') !== -1 ||
          txt.indexOf('assistant') !== -1
        ) {
          $el.addClass('ru-hide-ai-tab').removeClass('selector').hide();
        }
      });
    } catch (e) {}
  }

  function openCategorySubmenuForMode(mode) {
    var m = String(mode || '');
    if (m.indexOf('all_movies') === 0) { openAllMoviesMenuSelect(); return true; }
    if (m.indexOf('all_tv') === 0) { openAllTvMenuSelect(); return true; }
    if (m.indexOf('all_cartoons') === 0) { openAllCartoonsMenuSelect(); return true; }
    if (m === 'ru' || m.indexOf('ru_') === 0) { openRuMenuSelect(); return true; }
    if (m === 'world' || m.indexOf('world_') === 0) { openWorldMenuSelect(); return true; }
    if (m === 'tr' || m.indexOf('tr_') === 0) { openTrMenuSelect(); return true; }
    if (m === 'kr' || m.indexOf('kr_') === 0) { openKrMenuSelect(); return true; }
    if (m === 'in' || m.indexOf('in_') === 0) { openInMenuSelect(); return true; }
    if (m === 'anime' || m.indexOf('anime_') === 0) { openAnimeMenuSelect(); return true; }
    if (m === 'shows' || m.indexOf('shows_') === 0) { openShowsMenuSelect(); return true; }
    return false;
  }

  var lastDefaultRowIdsByMode = {};

  function getCategoryCustomRowIds(mode) {
    if (mode === 'combo') return getCustomComboRowIds();
    try {
      var raw = Lampa.Storage.get(PLUGIN_ID + '_cat_layout_' + mode, null);
      if (typeof raw === 'string') raw = JSON.parse(raw);
      if (Array.isArray(raw) && raw.length) return raw;
    } catch (e) {}
    return null;
  }

  function saveCategoryCustomRowIds(mode, ids) {
    if (mode === 'combo') {
      saveCustomComboRowIds(ids);
      return;
    }
    try {
      if (!ids || !ids.length) Lampa.Storage.set(PLUGIN_ID + '_cat_layout_' + mode, '');
      else Lampa.Storage.set(PLUGIN_ID + '_cat_layout_' + mode, ids);
      markSettingsUpdated();
      scheduleSyncPush('settings');
    } catch (e) {
      logWarn('saveCategoryCustomRowIds', e);
    }
  }

  function applyCustomCategoryLayout(mode, parts, gen) {
    try {
      if (!Array.isArray(parts) || !mode || mode === 'standard') return parts;
      var defIds = [];
      var headParts = [];
      for (var i = 0; i < parts.length; i++) {
        if (parts[i] && parts[i]._ru_row_id) defIds.push(parts[i]._ru_row_id);
        else headParts.push(parts[i]);
      }
      if (defIds.length) lastDefaultRowIdsByMode[mode] = defIds.slice();
      if (mode === 'combo') return parts; // combo уже использует getCustomComboRowIds()
      var customIds = getCategoryCustomRowIds(mode);
      if (!customIds || !customIds.length) return parts;
      var index = getAllRowsIndex();
      var rows = collectLabeledRowsByIds(customIds, index, false);
      if (!rows.length) return parts;
      var batch = createScreenBatch(gen);
      var out = headParts.slice();
      for (var r = 0; r < rows.length; r++) {
        out.push(makeTmdbPart(rows[r], batch));
      }
      return out;
    } catch (e) {
      logWarn('applyCustomCategoryLayout', e);
      return parts;
    }
  }

  function openUniversalRowEditor(mode, onBack) {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var index = getAllRowsIndex();
      var curIds = (mode === 'combo' ? getCustomComboRowIds() : getCategoryCustomRowIds(mode)) || (lastDefaultRowIdsByMode[mode] ? lastDefaultRowIdsByMode[mode].slice() : []);
      var saveIdsFn = function (nextIds) {
        if (mode === 'combo') saveCustomComboRowIds(nextIds);
        else saveCategoryCustomRowIds(mode, nextIds);
      };
      var items = [
        { title: '➕ Добавить любой ряд из любого раздела', subtitle: 'Выбрать отдельный ряд из Наше кино, Мир, Турция, Корея, Аниме, ТВ-шоу', action: 'add_row' }
      ];
      if (settingsDirty) {
        items.push({ title: '✓ Применить изменения сейчас', subtitle: 'Обновить страницу с выбранным составом рядов', action: 'apply_now' });
      }
      for (var i = 0; i < curIds.length; i++) {
        var rid = curIds[i];
        var meta = index[rid];
        var rTitle = meta ? (meta.labeledTitle || (meta.row && meta.row.title) || rid) : rid;
        items.push({
          title: (i + 1) + '. ' + rTitle,
          subtitle: 'Нажмите, чтобы подвинуть ⬆/⬇ или убрать ряд',
          rowIdx: i,
          rowId: rid
        });
      }
      function openAddAnyRowPicker(scopeFilter) {
        if (!scopeFilter) {
          Lampa.Select.show({
            title: '➕ Добавить ряд — выберите раздел',
            _ru_custom_select: true,
            items: [
              { title: 'Наше кино', subtitle: 'Фильмы, сериалы, СССР, жанры и подборки', scope: 'ru' },
              { title: 'Мир', subtitle: 'Зарубежные новинки, лучшее, классика и жанры', scope: 'world' },
              { title: 'Турецкое', subtitle: 'Турецкие сериалы и фильмы', scope: 'tr' },
              { title: 'Корейское', subtitle: 'Корейские дорамы и фильмы', scope: 'kr' },
              { title: '🇮🇳 Индийское', subtitle: 'Болливуд, Южная Индия, классика, жанры и сериалы', scope: 'in' },
              { title: 'Аниме', subtitle: 'Романтика, сказки и повседневность', scope: 'anime' },
              { title: 'ТВ-шоу', subtitle: 'Российские шоу, юмор, музыка и телеигры', scope: 'shows' },
              { title: '📚 Все доступные ряды одним списком', subtitle: 'Показать все ряды со всех разделов', scope: '__all__' }
            ],
            onSelect: function (sc) {
              if (!sc || !sc.scope) return;
              openAddAnyRowPicker(sc.scope);
            },
            onBack: function () { setTimeout(function () { openUniversalRowEditor(mode, onBack); }, 40); }
          });
          return;
        }
        var allKeys = Object.keys(index);
        var addItems = [];
        for (var k = 0; k < allKeys.length; k++) {
          var idK = allKeys[k];
          var mK = index[idK];
          if (!mK) continue;
          if (scopeFilter !== '__all__' && mK.scope !== scopeFilter) continue;
          var labelK = mK.labeledTitle || (mK.row && mK.row.title) || idK;
          var alreadyIn = curIds.indexOf(idK) !== -1;
          addItems.push({
            title: (alreadyIn ? '✓ ' : '+ ') + labelK,
            subtitle: (mK.blockTitle ? (mK.blockTitle + ' · ') : '') + (alreadyIn ? 'Уже на странице (нажмите, чтобы убрать)' : 'Нажмите, чтобы добавить на страницу'),
            addId: idK,
            alreadyIn: alreadyIn
          });
        }
        if (!addItems.length) {
          noty('В этом разделе нет рядов');
          openAddAnyRowPicker(null);
          return;
        }
        Lampa.Select.show({
          title: '➕ Выберите ряд (' + addItems.length + ')',
          _ru_custom_select: true,
          items: addItems,
          onSelect: function (a) {
            if (a && a.addId) {
              var posA = curIds.indexOf(a.addId);
              if (posA !== -1) {
                if (curIds.length <= 1) {
                  noty('На странице должен остаться хотя бы 1 ряд');
                } else {
                  curIds.splice(posA, 1);
                  saveIdsFn(curIds);
                  settingsDirty = true;
                  noty('Ряд убран');
                }
              } else {
                curIds.push(a.addId);
                saveIdsFn(curIds);
                settingsDirty = true;
                noty('Ряд добавлен');
              }
            }
            setTimeout(function () { openAddAnyRowPicker(scopeFilter); }, 40);
          },
          onBack: function () { setTimeout(function () { openAddAnyRowPicker(null); }, 40); }
        });
      }

      Lampa.Select.show({
        title: '📋 Ряды: ' + getTitleForMode(mode) + ' (' + curIds.length + ')',
        _ru_custom_select: true,
        items: items,
        onSelect: function (sel) {
          if (!sel) return;
          if (sel.action === 'add_row') {
            openAddAnyRowPicker(null);
            return;
          }
          if (sel.action === 'apply_now') {
            settingsDirty = false;
            closeSelectOnly();
            if (typeof closeSettingsCompletely === 'function') closeSettingsCompletely();
            reloadMain(mode, false);
            return;
          }
          if (typeof sel.rowIdx === 'number') {
            var idx = sel.rowIdx;
            var actItems = [];
            if (idx > 0) actItems.push({ title: '⬆ Поднять выше', move: -1 });
            if (idx < curIds.length - 1) actItems.push({ title: '⬇ Опустить ниже', move: 1 });
            if (idx > 0) actItems.push({ title: '⏫ В самый верх', move: 'top' });
            if (curIds.length > 1) actItems.push({ title: '🗑 Убрать ряд со страницы', move: 'remove' });
            Lampa.Select.show({
              title: sel.title,
              _ru_custom_select: true,
              items: actItems,
              onSelect: function (ma) {
                if (!ma) return;
                if (ma.move === -1 && idx > 0) {
                  var tmp = curIds[idx - 1]; curIds[idx - 1] = curIds[idx]; curIds[idx] = tmp;
                } else if (ma.move === 1 && idx < curIds.length - 1) {
                  var tmp2 = curIds[idx + 1]; curIds[idx + 1] = curIds[idx]; curIds[idx] = tmp2;
                } else if (ma.move === 'top' && idx > 0) {
                  var el = curIds.splice(idx, 1)[0]; curIds.unshift(el);
                } else if (ma.move === 'remove' && curIds.length > 1) {
                  curIds.splice(idx, 1);
                }
                saveIdsFn(curIds);
                settingsDirty = true;
                setTimeout(function () { openUniversalRowEditor(mode, onBack); }, 40);
              },
              onBack: function () { setTimeout(function () { openUniversalRowEditor(mode, onBack); }, 40); }
            });
          }
        },
        onBack: function () {
          if (typeof onBack === 'function') {
            onBack();
          } else if (settingsDirty) {
            settingsDirty = false;
            reloadMain(mode, false);
          } else {
            backToController('content');
          }
        }
      });
    } catch (e) {
      logWarn('openUniversalRowEditor', e);
      backToController('content');
    }
  }

  function openCategoryManageMenu(mode) {
    try {
      if (!window.Lampa || !Lampa.Select) return;
      var m = String(mode || currentMode || 'ru');
      var title = getTitleForMode(m);
      var isCombo = (m === 'combo' || m.indexOf('combo_') === 0);
      var isBest12m = isBest12mEnabled();
      var isWorldFirst = getBool('world_first', false);
      var isSeriesFirst = getBool('series_first', false);
      var isHideWatched = getBool('hide_watched', false);
      var isCurStart = getStartMode() === m;
      var curRowIds = getCategoryCustomRowIds(m) || lastDefaultRowIdsByMode[m] || [];
      var hasCustomLayout = !!(m !== 'combo' && getCategoryCustomRowIds(m));

      var items = [
        {
          title: '📋 Ряды страницы: состав и порядок (' + curRowIds.length + ')',
          subtitle: 'Включить, убрать, добавить или передвинуть ⬆/⬇ любые ряды',
          action: 'rows'
        },
        {
          title: isCombo ? '🎭 Готовые пресеты комбинации' : '📂 Подразделы и жанры категории',
          subtitle: isCombo ? 'Выбрать тематический пресет' : 'Перейти в подраздел «' + title + '»',
          action: 'sub'
        },
        {
          title: '🌍 Сначала Мир, потом Наше: ' + (isWorldFirst ? 'ВКЛ' : 'ВЫКЛ'),
          subtitle: 'Порядок зарубежных и наших рядов',
          action: 'toggle_world_first'
        },
        {
          title: '📺 Сначала сериалы, потом кино: ' + (isSeriesFirst ? 'ВКЛ' : 'ВЫКЛ'),
          subtitle: 'Порядок сериалов и фильмов на экране',
          action: 'toggle_series_first'
        },
        {
          title: '👍 Лучшее за 12 месяцев: ' + (isBest12m ? 'ВКЛ' : 'ВЫКЛ'),
          subtitle: 'Сортировка рядов по лучшим оценкам за год',
          action: 'toggle_best12m'
        },
        {
          title: '👁 Скрывать просмотренные: ' + (isHideWatched ? 'ВКЛ' : 'ВЫКЛ'),
          subtitle: 'Убирать просмотренные карточки из рядов',
          action: 'toggle_hide_watched'
        },
        {
          title: (isCurStart ? '✓ ' : '📌 ') + 'Сделать домашней страницей',
          subtitle: isCurStart ? 'Уже выбрана стартовой на этом устройстве' : 'Открывать «' + title + '» при запуске Lampa',
          action: 'set_start'
        }
      ];

      if (hasCustomLayout || m === 'combo') {
        items.push({
          title: '↺ Сбросить ряды по умолчанию',
          subtitle: 'Вернуть стандартный набор и порядок рядов этой страницы',
          action: 'reset_rows'
        });
      }
      items.push({
        title: '⚙ Все настройки Торшера',
        subtitle: 'Открыть правое меню настроек Торшера',
        action: 'open_settings'
      });

      Lampa.Select.show({
        title: '⚙ Конструктор: ' + title,
        _ru_custom_select: true,
        items: items,
        onSelect: function (a) {
          if (!a || !a.action) return;
          if (a.action === 'rows') {
            if (m === 'combo' && typeof openComboHubMenu === 'function') {
              openUniversalRowEditor('combo', function () { openCategoryManageMenu(m); });
            } else {
              openUniversalRowEditor(m, function () { openCategoryManageMenu(m); });
            }
          } else if (a.action === 'sub') {
            if (isCombo) {
              openComboMenuSelect();
            } else if (!openCategorySubmenuForMode(m)) {
              backToController('content');
            }
          } else if (a.action === 'set_start') {
            Lampa.Storage.set(PLUGIN_ID + '_start_mode', m);
            Lampa.Storage.set(PLUGIN_ID + '_last_mode', m);
            if (typeof markSettingsUpdated === 'function') markSettingsUpdated();
            if ((typeof isLocalHomePerDevice !== 'function' || !isLocalHomePerDevice()) && typeof scheduleSyncPush === 'function') {
              scheduleSyncPush('start_mode', 1200);
            }
            noty('Домашняя страница: ' + title);
            backToController('content');
          } else if (a.action === 'toggle_best12m') {
            setBest12mEnabled(!isBest12m);
            if (typeof markSettingsUpdated === 'function') markSettingsUpdated();
            if (typeof scheduleSyncPush === 'function') scheduleSyncPush('best_12m', 1200);
            backToController('content');
            reloadMain(m, false);
          } else if (a.action === 'toggle_world_first') {
            setBool('world_first', !isWorldFirst);
            markSettingsUpdated();
            scheduleSyncPush('settings');
            backToController('content');
            reloadMain(m, false);
          } else if (a.action === 'toggle_series_first') {
            setBool('series_first', !isSeriesFirst);
            markSettingsUpdated();
            scheduleSyncPush('settings');
            backToController('content');
            reloadMain(m, false);
          } else if (a.action === 'toggle_hide_watched') {
            setBool('hide_watched', !isHideWatched);
            markSettingsUpdated();
            scheduleSyncPush('settings');
            backToController('content');
            reloadMain(m, false);
          } else if (a.action === 'reset_rows') {
            if (m === 'combo') saveCustomComboRowIds(DEFAULT_COMBO_ROW_IDS.slice());
            else saveCategoryCustomRowIds(m, null);
            noty('Ряды сброшены по умолчанию');
            backToController('content');
            reloadMain(m, false);
          } else if (a.action === 'open_settings') {
            openTorsherSettingsPanel(PLUGIN_ID);
          }
        },
        onBack: function () {
          if (settingsDirty) {
            settingsDirty = false;
            reloadMain(m, false);
          } else {
            backToController('content');
          }
        }
      });
    } catch (e) {
      logWarn('openCategoryManageMenu', e);
      backToController('content');
    }
  }

  function escSvgText(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function truncSvgText(str, maxLen) {
    var s = String(str || '').trim();
    return s.length > maxLen ? (s.slice(0, maxLen - 1) + '…') : s;
  }

  function buildTorrentPosterSvg(t, presetInfo, hasBgPoster) {
    var meta = (typeof parseTorrentMeta === 'function') ? parseTorrentMeta(t, { id: 0 }, false) : null;
    var rawTitle = String((t && (t.Title || t.title || t.Name)) || '');
    var tl = rawTitle.toLowerCase();
    var res = meta ? meta.res : 0;
    var qLabel = res >= 2160 ? '4K' : (res >= 1080 ? '1080p' : (res >= 720 ? '720p' : 'SD'));
    var isBest = !!(presetInfo && presetInfo.isBest);
    var ribbonText = (presetInfo && presetInfo.ribbonText) ? String(presetInfo.ribbonText) : '';

    var bg = '#151922';
    var accent = '#64748b';
    var accentSoft = 'rgba(100,116,139,0.22)';
    if (presetInfo && presetInfo.accent) {
      accent = presetInfo.accent;
      bg = presetInfo.bg || bg;
      accentSoft = presetInfo.accentSoft || 'rgba(255,255,255,0.12)';
    } else if (res >= 2160) {
      bg = '#181424';
      accent = (meta && (meta.isHDR || meta.isDV)) ? '#f43f5e' : '#a855f7';
      accentSoft = (meta && (meta.isHDR || meta.isDV)) ? 'rgba(244,63,94,0.22)' : 'rgba(168,85,247,0.20)';
    } else if (res >= 1080) {
      bg = '#111a24';
      accent = '#38bdf8';
      accentSoft = 'rgba(56,189,248,0.20)';
    } else if (res >= 720) {
      bg = '#101d1e';
      accent = '#2dd4bf';
      accentSoft = 'rgba(45,212,191,0.18)';
    }

    // Видео-теги (SDR / DV / HDR / CAM / источник)
    var vTags = [];
    if (meta && meta.isCam) vTags.push('CAM/SCR');
    else {
      if (meta && meta.isDV) vTags.push('DV');
      if (meta && meta.isHDR) vTags.push('HDR');
      if (res >= 2160 && !(meta && (meta.isHDR || meta.isDV))) vTags.push('SDR');
      if (/\b(bdremux|remux)\b/i.test(tl)) vTags.push('REMUX');
      else if (/\bweb-?dl\b/i.test(tl)) vTags.push('WEB-DL');
      else if (/\b(bluray|blu-?ray)\b/i.test(tl)) vTags.push('BluRay');
      else if (/\bbdrip\b/i.test(tl)) vTags.push('BDRip');
      else if (/\bwebrip\b/i.test(tl)) vTags.push('WEBRip');
      else if (/\b(hevc|h\.?265|x265)\b/i.test(tl)) vTags.push('HEVC');
    }
    var vTagLine = vTags.slice(0, 2).join(' · ');

    // Размер и сиды
    var sizeNum = Number((t && (t.Size || t.size)) || 0) || 0;
    var sizeStr = sizeNum > 0 ? formatSizeGb(sizeNum) : '—';
    var seeders = Number((t && (t.Seeders || t.seeders)) || 0) || 0;
    var seedColor = seeders >= 10 ? '#4ade80' : (seeders > 0 ? '#facc15' : '#f87171');
    var seedStr = '▲ ' + seeders + ' сид.';

    // Дизайн 1: Крупный блок сезона и полоса полноты (для сериалов)
    var mEpOf = rawTitle.match(/(\d{1,3})\s*[-–]\s*(\d{1,3})\s*(?:из|of|\/)\s*(\d{1,3})/i);
    var mSingleEpRu = rawTitle.match(/\b(\d{1,3})\s*сери[яи]\s*(?:из|of|\/)\s*(\d{1,3})/i);
    var mSingleEpCode = rawTitle.match(/\bs\d{1,2}e0*(\d{1,3})\b/i);
    var seasonsArr = (meta && Array.isArray(meta.seasons)) ? meta.seasons : [];
    var isMultiSeason = seasonsArr.length > 1 || /(все\s*сезоны|complete\s*series)/i.test(tl);
    var isSeriesTor = isMultiSeason || seasonsArr.length > 0 || !!mEpOf || !!mSingleEpRu || !!mSingleEpCode || !!(meta && meta.isComplete);

    var seasonBlockSvg = '';
    if (isSeriesTor) {
      var barTitle = 'СЕЗОН 1';
      var barSub = '✓ ПОЛНЫЙ';
      var barColor = '#4ade80';
      var barPct = 100;

      if (isMultiSeason) {
        barTitle = seasonsArr.length > 1
          ? ('СЕЗОНЫ ' + seasonsArr[0] + '–' + seasonsArr[seasonsArr.length - 1])
          : 'ВСЕ СЕЗОНЫ';
        barSub = '★ ВСЕ СЕЗОНЫ';
        barColor = '#60a5fa';
        barPct = 100;
      } else if (mSingleEpRu) {
        var sOne = seasonsArr.length ? seasonsArr[0] : 1;
        barTitle = 'СЕЗОН ' + sOne;
        barSub = 'Только ' + mSingleEpRu[1] + ' из ' + mSingleEpRu[2];
        barColor = '#fb923c';
        barPct = 18;
      } else if (mEpOf) {
        var sNum = seasonsArr.length ? seasonsArr[0] : 1;
        var eFrom = Number(mEpOf[1]) || 1;
        var eTo = Number(mEpOf[2]) || 1;
        var eTot = Number(mEpOf[3]) || eTo;
        barTitle = 'СЕЗОН ' + sNum;
        if (eFrom <= 1 && eTo >= eTot) {
          barSub = '✓ ПОЛНЫЙ · ' + eTot + ' сер.';
          barColor = '#4ade80';
          barPct = 100;
        } else {
          var gotCnt = Math.max(1, eTo - eFrom + 1);
          barPct = Math.max(14, Math.min(94, Math.round((gotCnt / Math.max(1, eTot)) * 100)));
          barSub = '◷ ' + eFrom + '–' + eTo + ' из ' + eTot + ' сер.';
          barColor = '#facc15';
        }
      } else if (mSingleEpCode && !(meta && meta.isComplete)) {
        var sNum2 = seasonsArr.length ? seasonsArr[0] : 1;
        barTitle = 'СЕЗОН ' + sNum2;
        barSub = 'Только ' + Number(mSingleEpCode[1]) + ' сер.';
        barColor = '#fb923c';
        barPct = 18;
      } else {
        var sNum3 = seasonsArr.length ? seasonsArr[0] : 1;
        barTitle = 'СЕЗОН ' + sNum3;
        barSub = '✓ ПОЛНЫЙ';
        barColor = '#4ade80';
        barPct = 100;
      }
      var fillW = Math.max(12, Math.round((148 * barPct) / 100));
      seasonBlockSvg =
        '<rect x="18" y="106" width="164" height="50" rx="10" fill="rgba(10,14,22,0.72)" stroke="' + barColor + '" stroke-opacity="0.55" stroke-width="1.2"/>' +
        '<text x="100" y="123" text-anchor="middle" fill="#f8fafc" font-family="sans-serif" font-size="13" font-weight="800">' + escSvgText(truncSvgText(barTitle, 18)) + '</text>' +
        '<rect x="26" y="129" width="148" height="7" rx="3.5" fill="rgba(255,255,255,0.16)"/>' +
        '<rect x="26" y="129" width="' + fillW + '" height="7" rx="3.5" fill="' + barColor + '"/>' +
        '<text x="100" y="150" text-anchor="middle" fill="' + barColor + '" font-family="sans-serif" font-size="11.5" font-weight="800">' + escSvgText(truncSvgText(barSub, 21)) + '</text>';
    }

    var audioTag = '';
    if (meta && meta.isDub) audioTag = 'ДУБЛЯЖ';
    else if (/\b5\.1\b/.test(tl)) audioTag = 'RUS 5.1';
    else if (meta && meta.hasRusAudio) audioTag = 'RUS';
    else if (meta && meta.isSubOnly) audioTag = 'SUB';
    if (meta && meta.isCam) audioTag = 'ЭКРАНКА';

    var trackerRaw = String((t && (t.Tracker || t.tracker)) || '').split(',')[0].trim();
    var footerParts = [];
    if (audioTag) footerParts.push(audioTag);
    if (trackerRaw) footerParts.push(trackerRaw);
    var footerLine = truncSvgText(footerParts.join(' · ') || 'torrent', 21);

    var bgLayer = hasBgPoster
      ? '<defs><linearGradient id="bgv" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0%" stop-color="' + bg + '" stop-opacity="0.62"/>' +
        '<stop offset="48%" stop-color="' + bg + '" stop-opacity="0.50"/>' +
        '<stop offset="100%" stop-color="' + bg + '" stop-opacity="0.90"/>' +
        '</linearGradient></defs>' +
        '<rect width="200" height="300" fill="url(#bgv)"/>'
      : '<rect width="200" height="300" fill="' + bg + '"/>';

    var topRibbon = ribbonText
      ? '<rect x="8" y="8" width="184" height="30" rx="11" fill="' + accent + '"/>' +
        '<text x="100" y="28" text-anchor="middle" fill="' + (isBest ? '#141108' : '#ffffff') + '" font-family="sans-serif" font-size="12.5" font-weight="900">' + escSvgText(truncSvgText(ribbonText, 19)) + '</text>'
      : '<rect x="8" y="8" width="184" height="10" rx="5" fill="' + accent + '" fill-opacity="0.9"/>';

    var qY = ribbonText ? 76 : 68;
    var vY = ribbonText ? 96 : 90;
    var sizeY = isSeriesTor ? 194 : 168;
    var seedY = isSeriesTor ? 226 : 204;

    var movieDivider = isSeriesTor
      ? ''
      : '<line x1="26" y1="120" x2="174" y2="120" stroke="' + accent + '" stroke-opacity="0.32" stroke-width="1.2"/>';

    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300">' +
      bgLayer +
      '<rect x="8" y="8" width="184" height="284" rx="14" fill="none" stroke="' + accent + '" stroke-opacity="' + (ribbonText ? '0.95' : '0.6') + '" stroke-width="' + (ribbonText ? '3' : '2') + '"/>' +
      topRibbon +
      '<text x="100" y="' + qY + '" text-anchor="middle" fill="' + (isBest ? '#fde047' : '#ffffff') + '" font-family="sans-serif" font-size="38" font-weight="900">' + escSvgText(qLabel) + '</text>' +
      (vTagLine
        ? '<text x="100" y="' + vY + '" text-anchor="middle" fill="' + accent + '" font-family="sans-serif" font-size="12.5" font-weight="800">' + escSvgText(truncSvgText(vTagLine, 21)) + '</text>'
        : '') +
      movieDivider +
      seasonBlockSvg +
      '<text x="100" y="' + sizeY + '" text-anchor="middle" fill="#f8fafc" font-family="sans-serif" font-size="27" font-weight="800">' + escSvgText(sizeStr) + '</text>' +
      '<text x="100" y="' + seedY + '" text-anchor="middle" fill="' + seedColor + '" font-family="sans-serif" font-size="18" font-weight="800">' + escSvgText(seedStr) + '</text>' +
      '<rect x="20" y="250" width="160" height="28" rx="14" fill="rgba(10,14,22,0.72)"/>' +
      '<text x="100" y="269" text-anchor="middle" fill="#e2e8f0" font-family="sans-serif" font-size="12" font-weight="700">' + escSvgText(footerLine) + '</text>' +
      '</svg>';
    return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
  }

  function resolveTargetSeasonForQuickPicks(card, explicitSeason) {
    if (Number(explicitSeason) > 0) return Number(explicitSeason);
    if (!card || !isCardTv(card)) return 0;
    try {
      if (typeof isCardWatching === 'function' && isCardWatching(card) && typeof resolveWatchingCardProgress === 'function') {
        var wp = resolveWatchingCardProgress(card);
        if (wp && wp.season > 0) return Number(wp.season);
      }
      if (typeof isCardWatched === 'function' && isCardWatched(card) && typeof detectNewSeasonForWatchedSeries === 'function') {
        var ns = detectNewSeasonForWatchedSeries(card);
        if (ns > 0) return Number(ns);
      }
    } catch (e) {}
    return 1;
  }

  function getTorrentIdentityKey(t) {
    if (!t || typeof t !== 'object') return '';
    var mag = String(t.MagnetUri || t.magnet || '').trim().toLowerCase();
    var hm = mag.match(/btih:([a-f0-9]{32,40})/i);
    var hash = String(t.Hash || t.hash || (hm ? hm[1] : '')).trim().toLowerCase();
    return hash || mag || String(t.Guid || t.Link || '') || (String(t.Title || t.title || '').trim().toLowerCase() + '|' + String(t.Size || t.size || ''));
  }

  function buildQuickPickPresets(card, results, explicitSeason) {
    try {
      if (!Array.isArray(results) || !results.length) return [];
      var safeCard = card || { id: 0 };
      var isTv = isCardTv(safeCard);
      var targetSeason = resolveTargetSeasonForQuickPicks(safeCard, explicitSeason);
      var cfg = (typeof getBestTorrentConfig === 'function') ? getBestTorrentConfig() : { quality: '1080', hdr: 'any' };

      var metas = [];
      for (var i = 0; i < results.length; i++) {
        metas.push(parseTorrentMeta(results[i], safeCard, isTv));
      }

      var presets = [];
      var used = {};
      function markUsed(item) {
        var k = getTorrentIdentityKey(item);
        if (k) used[k] = true;
      }
      function isUsed(item) {
        var k = getTorrentIdentityKey(item);
        return !!(k && used[k]);
      }

      function scorePresetCandidate(m, mode, bestSizeBytes) {
        var sc = 0;
        if (m.seeders > 0) sc += Math.min(45, Math.log(m.seeders + 1) * 10);
        else sc -= 40;
        sc += (m.releaseScore || 0);
        if (m.hasRusAudio) sc += 14;
        if (m.isDub) sc += 6;
        if (isTv && mode !== 'all_seasons') {
          if (m.seasons && m.seasons.length === 1 && m.seasons[0] === targetSeason) sc += 28;
          else if (m.seasons && m.seasons.indexOf(targetSeason) !== -1) sc += 16;
          if (m.isComplete) sc += 24;
          else if (m.epTotal > 0 && m.epGot >= m.epTotal) sc += 22;
          else if (m.epGot === 1 && m.epTotal > 2) sc -= 35;
        }
        if (mode === '4k_sdr') {
          if (/\bsdr\b/i.test(String((m.item && m.item.Title) || ''))) sc += 10;
        } else if (mode === '4k_hdr') {
          if (m.isDV) sc += 8;
          if (m.isHDR) sc += 6;
        } else if (mode === '1080_mid') {
          var gb = (m.sizeBytes || 0) / (1024 * 1024 * 1024);
          if (/\b(remux|bdremux)\b/i.test(String((m.item && m.item.Title) || ''))) sc -= 22;
          if (bestSizeBytes > 0 && m.sizeBytes > 0 && m.sizeBytes < bestSizeBytes * 0.8) sc += 18;
          if (isTv) {
            if (gb >= 2.5 && gb <= 18) sc += 14;
            else if (gb > 28) sc -= 12;
          } else {
            if (gb >= 2 && gb <= 11) sc += 16;
            else if (gb > 18) sc -= 14;
          }
        } else if (mode === 'all_seasons') {
          sc += Math.min(35, (m.seasons ? m.seasons.length : 0) * 10);
          if (m.res >= 1080) sc += 12;
          else if (m.res >= 720) sc += 6;
        }
        return sc;
      }

      function pickByFilter(mode, filterFn, bestSizeBytes) {
        var cands = metas.filter(function (m) {
          return m && m.item && !isUsed(m.item) && !m.isCam && filterFn(m);
        });
        if (!cands.length) return null;
        var withSeeds = cands.filter(function (m) { return m.seeders > 0; });
        var pool = withSeeds.length ? withSeeds : cands;
        var win = null;
        var winSc = -Infinity;
        for (var j = 0; j < pool.length; j++) {
          var s = scorePresetCandidate(pool[j], mode, bestSizeBytes);
          if (s > winSc) { winSc = s; win = pool[j]; }
        }
        return win;
      }

      // 1. ★ ЛУЧШИЙ ВЫБОР (по настройкам по умолчанию)
      var bestMeta = (typeof pickBestTorrentFromResults === 'function')
        ? pickBestTorrentFromResults(safeCard, results, targetSeason, cfg, {})
        : null;
      var bestSizeBytes = (bestMeta && bestMeta.sizeBytes) ? bestMeta.sizeBytes : 0;
      var bestIs1080 = !!(bestMeta && bestMeta.res === 1080);
      if (bestMeta && bestMeta.item) {
        markUsed(bestMeta.item);
        presets.push({
          key: 'best',
          isBest: true,
          ribbonText: '★ ЛУЧШИЙ ВЫБОР',
          accent: '#facc15',
          bg: '#1c180e',
          item: bestMeta.item,
          meta: bestMeta,
          targetSeason: targetSeason
        });
      }

      // 2. 4K SDR
      var sdr4k = pickByFilter('4k_sdr', function (m) { return m.res >= 2160 && !m.isHDR && !m.isDV; }, bestSizeBytes);
      if (sdr4k && sdr4k.item) {
        markUsed(sdr4k.item);
        presets.push({
          key: '4k_sdr',
          isBest: false,
          ribbonText: '4K SDR',
          accent: '#a855f7',
          bg: '#181424',
          item: sdr4k.item,
          meta: sdr4k,
          targetSeason: targetSeason
        });
      }

      // 3. 4K HDR / DV
      var hdr4k = pickByFilter('4k_hdr', function (m) { return m.res >= 2160 && (m.isHDR || m.isDV); }, bestSizeBytes);
      if (hdr4k && hdr4k.item) {
        markUsed(hdr4k.item);
        presets.push({
          key: '4k_hdr',
          isBest: false,
          ribbonText: '4K HDR / DV',
          accent: '#f43f5e',
          bg: '#22131b',
          item: hdr4k.item,
          meta: hdr4k,
          targetSeason: targetSeason
        });
      }

      // 4. 1080p СРЕДНИЙ (или просто 1080p, если по умолчанию выбран не 1080p)
      var mid1080 = pickByFilter('1080_mid', function (m) { return m.res === 1080; }, bestSizeBytes);
      if (mid1080 && mid1080.item) {
        markUsed(mid1080.item);
        presets.push({
          key: '1080_mid',
          isBest: false,
          ribbonText: bestIs1080 ? '1080p СРЕДНИЙ' : '1080p',
          accent: '#38bdf8',
          bg: '#111a24',
          item: mid1080.item,
          meta: mid1080,
          targetSeason: targetSeason
        });
      }

      // 5. 720p
      var p720 = pickByFilter('720', function (m) { return m.res === 720; }, bestSizeBytes);
      if (p720 && p720.item) {
        markUsed(p720.item);
        presets.push({
          key: '720',
          isBest: false,
          ribbonText: '720p',
          accent: '#2dd4bf',
          bg: '#101d1e',
          item: p720.item,
          meta: p720,
          targetSeason: targetSeason
        });
      }

      // 6. ВСЕ СЕЗОНЫ (для многосезонных сериалов)
      var hasMultiSeason = isTv && (Number(safeCard.number_of_seasons) > 1 || metas.some(function (m) { return m.seasons && m.seasons.length > 1; }));
      if (hasMultiSeason) {
        var allS = pickByFilter('all_seasons', function (m) {
          return (m.seasons && m.seasons.length > 1) || /(все\s*сезоны|complete\s*series)/i.test(String((m.item && m.item.Title) || ''));
        }, bestSizeBytes);
        if (allS && allS.item) {
          markUsed(allS.item);
          presets.push({
            key: 'all_seasons',
            isBest: false,
            ribbonText: '★ ВСЕ СЕЗОНЫ',
            accent: '#60a5fa',
            bg: '#111827',
            item: allS.item,
            meta: allS,
            targetSeason: targetSeason
          });
        }
      }

      return presets;
    } catch (e) {
      logWarn('buildQuickPickPresets', e);
      return [];
    }
  }

  function injectQuickPickRowIntoTorrentsScreen() {
    try {
      if (!getBool('torrents_quick_picks', true)) return;
      if (typeof window.$ !== 'function') return;
      var active = getActiveAct();
      if (!active || active.component !== 'torrents') return;
      var $render = active.activity && typeof active.activity.render === 'function' ? active.activity.render() : $('.activity--active');
      if (!$render || !$render.length) return;

      // Приглушаем экранки в стандартном списке ниже
      $render.find('.torrent-item').each(function () {
        var $it = $(this);
        if ($it.attr('data-ru-styled')) return;
        $it.attr('data-ru-styled', '1');
        var txt = $it.find('.torrent-item__title').text() || '';
        if (/\b(camrip|cam|ts|hdts|telesync|screener|dvdscr|экранка|камрип)\b/i.test(txt)) {
          $it.addClass('ru-tor-cam-dim');
        }
      });

      if (!lastParserTorrentResults || !lastParserTorrentResults.length) return;
      var movie = active.movie || lastOpenedCard || { id: 0, title: active.search || '' };
      var sig = String((movie && movie.id) || active.search || '') + '|' + lastParserTorrentResults.length + '|' + getTorrentIdentityKey(lastParserTorrentResults[0]);
      var $existing = $render.find('.ru-tor-quick-wrap');
      if ($existing.length && $existing.attr('data-ru-qsig') === sig) return;
      $existing.remove();

      var presets = buildQuickPickPresets(movie, lastParserTorrentResults, 0);
      if (!presets.length) return;

      var tSeason = presets[0].targetSeason || 0;
      var headSub = (isCardTv(movie) && tSeason > 0) ? ('Сезон ' + tSeason) : (lastParserTorrentResults.length + ' раздач');
      var $wrap = buildQuickPickRowElement(movie, presets, headSub);
      if (!$wrap) return;
      $wrap.attr('data-ru-qsig', sig);

      var $anchor = $render.find('.torrent-item').first();
      if ($anchor.length) {
        $wrap.insertBefore($anchor);
      } else {
        var $body = $render.find('.scroll__body').first();
        if ($body.length) $body.prepend($wrap);
      }
    } catch (e) {
      logWarn('injectQuickPickRowIntoTorrentsScreen', e);
    }
  }

  function buildQuickPickRowElement(movie, presets, headSub) {
    if (!presets || !presets.length || typeof window.$ !== 'function') return null;
    var bgPosterUrl = (typeof resolveTmdbPosterUrl === 'function') ? resolveTmdbPosterUrl(movie) : '';
    var $wrap = $('<div class="ru-tor-quick-wrap"></div>');
    $wrap.append('<div class="ru-tor-quick-head"><span>⚡ Быстрый выбор Торшера</span><span class="ru-tor-quick-sub">· ' + escSvgText(headSub || '') + '</span></div>');
    var $row = $('<div class="ru-tor-quick-row"></div>');

    presets.forEach(function (pr) {
      var svgUri = buildTorrentPosterSvg(pr.item, pr, !!bgPosterUrl);
      var $card = $('<div class="ru-tor-quick-card selector"><img alt=""/></div>');
      $card.find('img').attr('src', svgUri);
      if (bgPosterUrl) {
        $card.css('background-image', 'url("' + bgPosterUrl + '")');
      }
      var launchBusy = false;
      $card.on('hover:enter click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (launchBusy) return;
        launchBusy = true;
        setTimeout(function () { launchBusy = false; }, 600);
        var rawT = pr.item;
        var cleanTitle = String(rawT.Title || rawT.title || 'Торрент');
        var resolved = resolveTorrentMagnetAndFile(rawT, movie);
        var normTor = Object.assign({}, rawT, {
          Title: cleanTitle,
          title: cleanTitle,
          MagnetUri: resolved.magnet || rawT.MagnetUri || rawT.magnet || '',
          Link: resolved.magnet || resolved.fileUrl || rawT.Link || rawT.link || '',
          Hash: resolved.hash || rawT.Hash || rawT.hash || ''
        });
        var launchNow = function (readyCard) {
          var tc = readyCard || movie;
          if (tc && tc.id && typeof addToWatching === 'function') addToWatching(tc, normTor);
          openSavedTorrent(normTor, tc);
        };
        if (typeof enrichTvCardBeforeTorrentStart === 'function' && isCardTv(movie) && movie.id) {
          enrichTvCardBeforeTorrentStart(movie, launchNow);
        } else {
          launchNow(movie);
        }
      });
      $card.on('hover:long', function () {
        openDownloadChoiceMenu(pr.item, movie, false);
      });
      $row.append($card);
    });
    $wrap.append($row);
    return $wrap;
  }

  var cardQuickTorrentsCache = {};
  var CARD_QUICK_CACHE_TTL_MS = 10 * 60 * 1000;

  function pruneCardQuickCache() {
    var keys = Object.keys(cardQuickTorrentsCache);
    if (keys.length <= 30) return;
    keys.sort(function (a, b) { return (cardQuickTorrentsCache[a].ts || 0) - (cardQuickTorrentsCache[b].ts || 0); });
    for (var i = 0; i < keys.length - 24; i++) delete cardQuickTorrentsCache[keys[i]];
  }

  function injectQuickPickRowIntoMovieCard($render, $buttons, card) {
    try {
      if (!getBool('torrents_quick_picks', true)) return;
      if (!$render || !$render.length || !$buttons || !$buttons.length || !card) return;
      if ($render.find('.ru-card-quick-torrents').length) return;
      if (!window.Lampa || !Lampa.Parser || typeof Lampa.Parser.get !== 'function') return;

      var cKey = getCardKey(card) || String(card.id || card.title || card.name || '');
      if (!cKey) return;

      var $host = $('<div class="ru-card-quick-torrents"></div>');
      $buttons.after($host);

      function renderFromResults(results) {
        try {
          if (!$host[0] || (typeof document !== 'undefined' && document.body && !document.body.contains($host[0]))) return;
          var list = Array.isArray(results) ? results : [];
          if (!list.length) {
            $host.remove();
            return;
          }
          var presets = buildQuickPickPresets(card, list, 0);
          if (!presets.length) {
            $host.remove();
            return;
          }
          var tSeason = presets[0].targetSeason || 0;
          var headSub = (isCardTv(card) && tSeason > 0) ? ('Сезон ' + tSeason) : (list.length + ' раздач');
          var $wrap = buildQuickPickRowElement(card, presets, headSub);
          if (!$wrap) {
            $host.remove();
            return;
          }
          $host.empty().append($wrap);
        } catch (eR) {
          $host.remove();
        }
      }

      var cached = cardQuickTorrentsCache[cKey];
      if (cached && (Date.now() - cached.ts) < CARD_QUICK_CACHE_TTL_MS) {
        renderFromResults(cached.results);
        return;
      }

      $host.html('<div class="ru-card-quick-loading">⚡ Торшер подбирает лучшие торренты…</div>');

      setTimeout(function () {
        try {
          if (!$host[0] || (typeof document !== 'undefined' && document.body && !document.body.contains($host[0]))) return;
          ensureParserConfigured();
          var safeCard = Object.assign({}, card);
          if (isCardTv(safeCard) && !safeCard.number_of_seasons) {
            safeCard.number_of_seasons = Number(safeCard.watched_seasons || 1) || 1;
          }
          var qTitle = safeCard.title || safeCard.name || safeCard.original_title || safeCard.original_name || '';
          if (!qTitle) {
            $host.remove();
            return;
          }
          Lampa.Parser.get(
            {
              search: qTitle,
              search_one: safeCard.title || safeCard.name || '',
              search_two: safeCard.original_title || safeCard.original_name || '',
              movie: safeCard,
              page: 1
            },
            function (data) {
              var res = data && Array.isArray(data.Results) ? data.Results : [];
              cardQuickTorrentsCache[cKey] = { ts: Date.now(), results: res };
              pruneCardQuickCache();
              renderFromResults(res);
            },
            function () {
              try { $host.remove(); } catch (eRm) {}
            }
          );
        } catch (eQ) {
          try { $host.remove(); } catch (eRm2) {}
        }
      }, 240);
    } catch (e) {
      logWarn('injectQuickPickRowIntoMovieCard', e);
    }
  }

  // =========================================================================
  // МОДУЛЬ 06b: ДРУЗЬЯ, ГРУППЫ (КИНОКЛУБЫ), РЕКОМЕНДАЦИИ И ВХОД ПО ЛОГИНУ (v8)
  // =========================================================================

  var friendsStateCache = null;
  var friendsStateLoadedForAcc = '';
  var friendsLastFetchAt = 0;
  var friendsFetchInFlight = false;
  var friendsPopupShownKeys = {};
  var friendsActiveFilter = null; // { type: 'user'|'group', id: '...', title: '...' } | null

  var REC_MOOD_TAGS = [
    { label: 'Без комментария', tag: '' },
    { label: '🔥 Огонь, обязательно посмотри', tag: '🔥 Огонь' },
    { label: '🍿 Отлично на вечер', tag: '🍿 На вечер' },
    { label: '😂 Посмеяться', tag: '😂 Посмеяться' },
    { label: '🤯 Взрыв мозга', tag: '🤯 Взрыв мозга' },
    { label: '❤️ Душевное кино', tag: '❤️ Душевное' },
    { label: '✍️ Написать свой комментарий…', tag: '__custom__' }
  ];

  function getActiveAuthToken(acc) {
    var a = acc || (typeof getActiveAccount === 'function' ? getActiveAccount() : null);
    if (!a) return '';
    return String(a.token || a.key || '').trim();
  }

  function isSocialConfigured(acc) {
    var a = acc || (typeof getActiveAccount === 'function' ? getActiveAccount() : null);
    if (!a) return false;
    var srv = typeof getEffectiveServerUrl === 'function' ? getEffectiveServerUrl(a) : '';
    var tok = getActiveAuthToken(a);
    return !!(srv && tok);
  }

  function friendsApiRequest(method, apiPath, bodyObj, cb, accOverride) {
    try {
      var acc = accOverride || (typeof getActiveAccount === 'function' ? getActiveAccount() : null);
      var srv = acc && typeof getEffectiveServerUrl === 'function' ? getEffectiveServerUrl(acc) : '';
      if (!srv) {
        if (cb) cb(new Error('no_server'), 0, null);
        return;
      }
      var tok = getActiveAuthToken(acc);
      var xhr = new XMLHttpRequest();
      xhr.open(method, srv + apiPath, true);
      xhr.timeout = 8000;
      if (tok) {
        if (tok.indexOf('tdt_') === 0) {
          xhr.setRequestHeader('Authorization', 'Bearer ' + tok);
        } else {
          xhr.setRequestHeader('X-Torsher-Key', tok);
        }
      }
      if (bodyObj !== null && bodyObj !== undefined) {
        xhr.setRequestHeader('Content-Type', 'application/json');
      }
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        var parsed = null;
        try {
          if (xhr.responseText) parsed = JSON.parse(xhr.responseText);
        } catch (e) {}
        if (cb) cb(null, xhr.status, parsed);
      };
      xhr.onerror = function () { if (cb) cb(new Error('network'), 0, null); };
      xhr.ontimeout = function () { if (cb) cb(new Error('timeout'), 0, null); };
      xhr.send(bodyObj !== null && bodyObj !== undefined ? JSON.stringify(bodyObj) : null);
    } catch (e) {
      if (cb) cb(e, 0, null);
    }
  }

  function getDefaultFriendsCache() {
    return {
      me: null,
      friends: [],
      incomingRequests: [],
      outgoingRequests: [],
      blocked: [],
      groups: [],
      groupInvites: [],
      counts: { incomingFriends: 0, incomingGroups: 0, newRecs: 0, totalBadge: 0 },
      shelf: [],
      unread: [],
      sent: [],
      updatedAt: 0
    };
  }

  function getFriendsStorageKey(accId) {
    return PLUGIN_ID + '_friends_v1_' + String(accId || 'default');
  }

  function loadFriendsCacheForActive() {
    var acc = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
    var accId = acc ? acc.id : 'default';
    if (friendsStateCache && friendsStateLoadedForAcc === accId) return friendsStateCache;
    friendsStateLoadedForAcc = accId;
    var def = getDefaultFriendsCache();
    try {
      var raw = Lampa.Storage.get(getFriendsStorageKey(accId), null);
      if (raw && typeof raw === 'object') {
        friendsStateCache = Object.assign(def, raw);
        return friendsStateCache;
      }
    } catch (e) {}
    friendsStateCache = def;
    return friendsStateCache;
  }

  function saveFriendsCacheForActive() {
    try {
      var acc = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
      var accId = acc ? acc.id : 'default';
      if (friendsStateCache) {
        Lampa.Storage.set(getFriendsStorageKey(accId), friendsStateCache);
      }
    } catch (e) {}
  }

  function getRecRecommenderBadgeText(entry) {
    if (!entry || !Array.isArray(entry.recommenders) || !entry.recommenders.length) return '';
    var first = entry.recommenders[0];
    var nm = first.name || first.login || 'Друг';
    if (entry.recommenders.length > 1) {
      return nm + ' +' + (entry.recommenders.length - 1);
    }
    return nm;
  }

  function getFriendsRecsShelfCards(filterOpts) {
    var st = loadFriendsCacheForActive();
    var srvShelf = Array.isArray(st.shelf) ? st.shelf : [];
    var locShelf = (typeof getLocalRecEntriesForActive === 'function') ? getLocalRecEntriesForActive() : [];
    var shelf = srvShelf.slice();
    var seenCk = {};
    for (var si = 0; si < shelf.length; si++) { if (shelf[si] && shelf[si].cardKey) seenCk[shelf[si].cardKey] = shelf[si]; }
    for (var li = 0; li < locShelf.length; li++) {
      var le = locShelf[li];
      if (!le || !le.cardKey) continue;
      if (seenCk[le.cardKey]) {
        seenCk[le.cardKey].recommenders = (seenCk[le.cardKey].recommenders || []).concat(le.recommenders || []);
        if (le.hasNew) seenCk[le.cardKey].hasNew = true;
      } else {
        shelf.push(le);
      }
    }
    if (!shelf.length) return [];

    var f = filterOpts || null;
    var watchedMap = getWatchedMap();
    var hiddenMap = getHiddenMap();
    var out = [];

    for (var i = 0; i < shelf.length; i++) {
      var entry = shelf[i];
      if (!entry || !entry.card) continue;
      if (f && f.type === 'user') {
        var hasU = (entry.recommenders || []).some(function (r) { return r.userId === f.id; });
        if (!hasU) continue;
      } else if (f && f.type === 'group') {
        var hasG = (entry.recommenders || []).some(function (r) { return r.groupId === f.id; });
        if (!hasG) continue;
      }
      var copy = compactCard(entry.card, null, false);
      if (!copy) continue;
      var ck = getCardKey(copy);
      if (ck && (watchedMap[ck] || hiddenMap[ck])) continue;
      copy._ru_friends_rec_row = true;
      copy._ru_rec_badge = getRecRecommenderBadgeText(entry);
      copy._ru_rec_recommenders = entry.recommenders || [];
      copy._ru_rec_has_new = !!entry.hasNew;
      out.push(copy);
    }
    return out;
  }

  function findRecEntryForCard(card) {
    var ck = getCardKey(card);
    if (!ck) return null;
    var st = loadFriendsCacheForActive();
    var shelf = Array.isArray(st.shelf) ? st.shelf : [];
    for (var i = 0; i < shelf.length; i++) {
      if (shelf[i] && shelf[i].cardKey === ck) return shelf[i];
    }
    if (typeof getLocalRecEntriesForActive === 'function') {
      var locArr = getLocalRecEntriesForActive();
      for (var j = 0; j < locArr.length; j++) {
        if (locArr[j] && locArr[j].cardKey === ck) return locArr[j];
      }
    }
    return null;
  }

  function shouldShowFriendsRecsRow() {
    if (!getBool('show_friends_recs', true)) return false;
    return getFriendsRecsShelfCards().length > 0;
  }

  function resetFriendsStateOnSwitch() {
    friendsStateCache = null;
    friendsStateLoadedForAcc = '';
    friendsFetchInFlight = false;
    friendsLastFetchAt = 0;
    friendsPopupShownKeys = {};
    friendsActiveFilter = null;
    knownIncomingRecKeys = {};
  }

  function makeFriendsRecsPart() {
    return function (call) {
      registerCustomApiSource();
      var list = getFriendsRecsShelfCards();
      var shelfTitle = (typeof isActiveProfileKids === 'function' && isActiveProfileKids()) ? 'Советы от семьи' : 'Друзья рекомендуют';
      call({
        title: shelfTitle,
        url: 'friends_recs',
        source: PLUGIN_ID,
        results: list,
        page: 1,
        total_pages: 1
      });
    };
  }

  var knownIncomingRecKeys = {};
  var recStatusSyncTimers = {};

  function rememberIncomingRecKey(ck) {
    if (ck) knownIncomingRecKeys[String(ck)] = true;
  }

  function isKnownIncomingRecCard(card) {
    var ck = getCardKey(card);
    if (!ck) return false;
    if (knownIncomingRecKeys[ck]) return true;
    try {
      var st = loadFriendsCacheForActive();
      var all = (Array.isArray(st.shelf) ? st.shelf : []).concat(Array.isArray(st.unread) ? st.unread : []);
      for (var i = 0; i < all.length; i++) {
        if (all[i] && all[i].cardKey === ck) { knownIncomingRecKeys[ck] = true; return true; }
      }
      if (typeof getLocalRecsStore === 'function') {
        var me = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
        var loc = getLocalRecsStore();
        for (var j = 0; j < loc.length; j++) {
          if (loc[j] && loc[j].cardKey === ck && (!me || loc[j].toId === me.id)) {
            knownIncomingRecKeys[ck] = true;
            return true;
          }
        }
      }
    } catch (e) {}
    return false;
  }

  function computeRecStatusFromLocalLists(card) {
    if (!card) return 'removed';
    if (typeof isCardWatched === 'function' && isCardWatched(card)) return 'watched';
    if (typeof isCardHidden === 'function' && isCardHidden(card)) return 'dismiss';
    if (typeof isCardWatching === 'function' && isCardWatching(card)) return 'watching';
    if (typeof isCardFavorite === 'function' && isCardFavorite(card)) return 'favorite';
    return 'removed';
  }

  function syncRecStatusFromLists(card) {
    try {
      var ck = getCardKey(card);
      if (!ck || !isKnownIncomingRecCard(card)) return;
      if (recStatusSyncTimers[ck]) clearTimeout(recStatusSyncTimers[ck]);
      recStatusSyncTimers[ck] = setTimeout(function () {
        delete recStatusSyncTimers[ck];
        var nextAction = computeRecStatusFromLocalLists(card);
        notifyRecConsumed(card, nextAction);
      }, 90);
    } catch (e) {}
  }

  function notifyRecConsumed(card, action) {
    rememberIncomingRecKey(getCardKey(card));
    try {
      var ck = getCardKey(card);
      if (!ck) return;
      var localChanged = (typeof consumeLocalRecForActive === 'function') ? consumeLocalRecForActive(ck, action) : false;
      if (localChanged) {
        if (action !== 'save') listDataRev += 1;
        updateHeaderFriendsBadge();
        if (typeof scheduleMenuBadgeUpdate === 'function') scheduleMenuBadgeUpdate();
      }
      var st = loadFriendsCacheForActive();
      var prevLen = Array.isArray(st.shelf) ? st.shelf.length : 0;
      if (!prevLen) return;
      var matched = st.shelf.some(function (e) { return e && e.cardKey === ck; });
      if (!matched) return;

      if (action !== 'save') {
        st.shelf = st.shelf.filter(function (e) { return !e || e.cardKey !== ck; });
      } else {
        st.shelf.forEach(function (e) { if (e && e.cardKey === ck) e.hasNew = false; });
      }
      st.unread = (st.unread || []).filter(function (e) { return !e || e.cardKey !== ck; });
      if (st.counts) {
        st.counts.newRecs = st.unread.length;
        st.counts.totalBadge = (st.counts.incomingFriends || 0) + (st.counts.incomingGroups || 0) + st.counts.newRecs;
      }
      saveFriendsCacheForActive();
      if (action !== 'save') {
        listDataRev += 1;
      }
      updateHeaderFriendsBadge();
      if (typeof scheduleMenuBadgeUpdate === 'function') scheduleMenuBadgeUpdate();

      if (isSocialConfigured()) {
        friendsApiRequest('POST', '/api/recs/action', { cardKey: ck, action: action }, function () {});
      }
    } catch (e) {
      logWarn('notifyRecConsumed', e);
    }
  }

  function refreshFriendsAndRecs(opts) {
    opts = opts || {};
    if (!isSocialConfigured()) {
      updateHeaderFriendsBadge();
      return;
    }
    var now = Date.now();
    if (!opts.force && friendsFetchInFlight) return;
    if (!opts.force && friendsLastFetchAt && (now - friendsLastFetchAt < (opts.minIntervalMs || 25000))) {
      updateHeaderFriendsBadge();
      return;
    }
    friendsFetchInFlight = true;
    friendsLastFetchAt = now;

    var acc = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
    var requestedAccId = acc ? acc.id : '';
    var prevShelfSig = getFriendsRecsShelfCards().map(function (c) { return getCardKey(c); }).join(',');

    friendsApiRequest('GET', '/api/friends', null, function (err1, status1, data1) {
      var curNow1 = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
      if (!curNow1 || curNow1.id !== requestedAccId) {
        friendsFetchInFlight = false;
        return;
      }
      if (err1 || status1 !== 200 || !data1 || !data1.ok) {
        friendsFetchInFlight = false;
        if (opts.onDone) opts.onDone(false);
        return;
      }
      var st = loadFriendsCacheForActive();
      st.me = data1.me || st.me;
      st.friends = Array.isArray(data1.friends) ? data1.friends : [];
      st.incomingRequests = Array.isArray(data1.incomingRequests) ? data1.incomingRequests : [];
      st.outgoingRequests = Array.isArray(data1.outgoingRequests) ? data1.outgoingRequests : [];
      st.blocked = Array.isArray(data1.blocked) ? data1.blocked : [];
      st.groups = Array.isArray(data1.groups) ? data1.groups : [];
      st.groupInvites = Array.isArray(data1.groupInvites) ? data1.groupInvites : [];
      st.counts = data1.counts || st.counts;

      if (st.me && acc) {
        var metaPatch = {};
        if (st.me.login && acc.login !== st.me.login) { metaPatch.login = st.me.login; metaPatch.userId = st.me.id; }
        if (typeof st.me.isKids === 'boolean' && acc.isKids !== st.me.isKids) metaPatch.isKids = st.me.isKids;
        if (st.me.kidsAge && acc.kidsAge !== st.me.kidsAge) metaPatch.kidsAge = st.me.kidsAge;
        if (st.me.kidsAvatar && acc.kidsAvatar !== st.me.kidsAvatar) metaPatch.kidsAvatar = st.me.kidsAvatar;
        if (st.me.kidsColor && acc.kidsColor !== st.me.kidsColor) metaPatch.kidsColor = st.me.kidsColor;
        if (typeof st.me.pinHash === 'string' && acc.pinHash !== st.me.pinHash) metaPatch.pinHash = st.me.pinHash;
        if (Object.keys(metaPatch).length) {
          updateAccountRecord(acc.id, metaPatch);
          if (typeof updateHeaderAccountIcon === 'function') updateHeaderAccountIcon();
        }
      }

      friendsApiRequest('GET', '/api/recs/inbox', null, function (err2, status2, data2) {
        friendsFetchInFlight = false;
        var curNow2 = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
        if (!curNow2 || curNow2.id !== requestedAccId) return;
        if (!err2 && status2 === 200 && data2 && data2.ok) {
          st.shelf = Array.isArray(data2.shelf) ? data2.shelf : [];
          st.unread = Array.isArray(data2.unread) ? data2.unread : [];
          st.sent = Array.isArray(data2.sent) ? data2.sent : [];
          st.updatedAt = Date.now();
          if (st.counts) {
            st.counts.newRecs = st.unread.length;
            st.counts.totalBadge = (st.counts.incomingFriends || 0) + (st.counts.incomingGroups || 0) + st.counts.newRecs;
          }
          try {
            var allR = (Array.isArray(recData.shelf) ? recData.shelf : []).concat(Array.isArray(recData.unread) ? recData.unread : []);
            for (var rk = 0; rk < allR.length; rk++) { if (allR[rk] && allR[rk].cardKey) rememberIncomingRecKey(allR[rk].cardKey); }
          } catch (eRk) {}
          saveFriendsCacheForActive();

          var nextShelfSig = getFriendsRecsShelfCards().map(function (c) { return getCardKey(c); }).join(',');
          if (nextShelfSig !== prevShelfSig) {
            listDataRev += 1;
            var active = getActiveAct();
            if (active && active.component === 'main' && !isBlockingOverlayActive()) {
              reloadMain(active.ru_mode || currentMode, false);
            }
          }
        } else {
          saveFriendsCacheForActive();
        }

        updateHeaderFriendsBadge();
        if (typeof scheduleMenuBadgeUpdate === 'function') scheduleMenuBadgeUpdate();
        if (opts.allowPopup) maybeShowStartupRecsPopup();
        if (opts.onDone) opts.onDone(true);
      }, acc);
    }, acc);
  }

  // --- Единый вход по ключу (v8.2 — без пароля, с выдачей отзывного токена устройства) ---
  function openLoginByKeyFlow(acc) {
    var targetAcc = acc || (typeof getActiveAccount === 'function' ? getActiveAccount() : null);
    if (!targetAcc) return;
    var srv = getEffectiveServerUrl(targetAcc);
    if (!srv) {
      noty('Сначала укажите адрес сервера синхронизации');
      openSyncServerInput(function (newUrl) {
        if (newUrl) openLoginByKeyFlow(getActiveAccount());
      });
      return;
    }
    promptTextValue('Ключ доступа (например: TR-7K9M-4P2X)', targetAcc.key || '', function (keyVal) {
      var cleanKey = String(keyVal || '').trim();
      if (!cleanKey) return;
      noty('Выполняю вход по ключу…');
      var devName = 'Lampa';
      try {
        if (window.Lampa && Lampa.Platform && typeof Lampa.Platform.is === 'function') {
          if (Lampa.Platform.is('android')) devName = 'Lampa Android';
          else if (Lampa.Platform.is('tizen')) devName = 'Lampa Samsung TV';
          else if (Lampa.Platform.is('webos')) devName = 'Lampa LG TV';
          else devName = 'Lampa Browser';
        }
      } catch (e) {}

      friendsApiRequest('POST', '/api/auth/login-key', {
        key: cleanKey,
        deviceName: devName
      }, function (err, status, data) {
        if (err || status !== 200 || !data || !data.ok || !data.token) {
          if (status === 429) noty('Слишком много попыток входа. Попробуйте позже');
          else if (status === 403) noty('Аккаунт заблокирован администратором');
          else noty('Неверный ключ доступа');
          return;
        }
        var u = data.user || {};
        var patch = {
          token: data.token,
          key: cleanKey,
          login: u.login || targetAcc.login || '',
          userId: u.id || '',
          dirty: true
        };
        if (u.name) patch.name = u.name;
        if (typeof u.isKids === 'boolean') patch.isKids = u.isKids;
        if (u.kidsAge) patch.kidsAge = u.kidsAge;
        if (u.kidsAvatar) patch.kidsAvatar = u.kidsAvatar;
        if (u.kidsColor) patch.kidsColor = u.kidsColor;
        else if (patch.isKids && typeof pickDistinctProfileColor === 'function') patch.kidsColor = pickDistinctProfileColor(getAccountsList(), true);
        if (patch.isKids && patch.kidsColor) patch.color = patch.kidsColor;
        if (typeof u.pinHash === 'string') patch.pinHash = u.pinHash;

        updateAccountRecord(targetAcc.id, patch);
        updateHeaderAccountIcon();
        if (typeof addLeftMenuButtons === 'function') addLeftMenuButtons();
        noty('Вход выполнен: ' + (patch.name || '@' + patch.login));
        syncAllAccounts({ reason: 'login', manual: true });
        refreshFriendsAndRecs({ force: true, allowPopup: true });
        if (typeof syncLinkedProfilesToServer === 'function') {
          setTimeout(function () { syncLinkedProfilesToServer(); }, 600);
        }
        var linkedList = (!patch.isKids && Array.isArray(data.linkedProfiles)) ? data.linkedProfiles : [];
        if (linkedList.length && typeof promptClaimLinkedProfiles === 'function') {
          var updatedAcc = getAccountsList().filter(function (x) { return x.id === targetAcc.id; })[0] || targetAcc;
          setTimeout(function () { promptClaimLinkedProfiles(updatedAcc, linkedList); }, 500);
        } else if (patch.isKids && typeof maybeOfferAdultPinSetup === 'function') {
          setTimeout(function () { maybeOfferAdultPinSetup(); }, 600);
        } else if (typeof getAccountsList === 'function' && getAccountsList().length >= 2 && typeof promptLinkNewProfileAsFriend === 'function') {
          setTimeout(function () { promptLinkNewProfileAsFriend(patch.name || targetAcc.name); }, 700);
        }
      }, targetAcc);
    });
  }

  // --- v0.99.30: Одноразовый 6-значный код входа на ТВ ---
  function openIssueTvCodeModal(acc) {
    var targetAcc = acc || (typeof getActiveAccount === 'function' ? getActiveAccount() : null);
    if (!targetAcc) return;
    var srv = getEffectiveServerUrl(targetAcc);
    var tok = String((targetAcc.token || targetAcc.key) || '').trim();
    if (!srv || !tok) {
      noty('Сначала войдите в сетевой аккаунт на этом устройстве');
      return;
    }
    noty('Создаю одноразовый код для ТВ…');
    friendsApiRequest('POST', '/api/auth/tv-code', {}, function (err, status, data) {
      if (err || status !== 200 || !data || !data.ok || !data.code) {
        noty('Не удалось создать код (обновите сервер до v8.6)');
        return;
      }
      var codeStr = String(data.code);
      var pretty = codeStr.slice(0, 3) + ' ' + codeStr.slice(3);
      if (typeof copyTextToClipboardSafe === 'function') copyTextToClipboardSafe(codeStr);
      if (window.Lampa && Lampa.Select) {
        Lampa.Select.show({
          title: '📺 Код для ТВ: ' + pretty,
          _ru_custom_select: true,
          items: [
            { title: 'Код: ' + pretty + ' (действует 5 мин)', subtitle: 'Введите эти 6 цифр на ТВ в «Профили → Войти по коду ТВ»', act: 'copy' },
            { title: '📋 Скопировать код', subtitle: 'Скопировать ' + codeStr + ' в буфер обмена', act: 'copy' },
            { title: 'Готово', act: 'close' }
          ],
          onSelect: function (a) {
            if (a && a.act === 'copy' && typeof copyTextToClipboardSafe === 'function') {
              copyTextToClipboardSafe(codeStr);
              noty('Код скопирован: ' + pretty);
            }
            backToController('content');
          },
          onBack: function () { backToController('content'); }
        });
      } else {
        noty('Код для ТВ (5 мин): ' + pretty);
      }
    }, targetAcc);
  }

  function openTvCodeLoginFlow(acc, onDone) {
    var targetAcc = acc || (typeof getActiveAccount === 'function' ? getActiveAccount() : null);
    var srv = getEffectiveServerUrl(targetAcc);
    if (!srv) {
      if (typeof openSyncServerInput === 'function') {
        openSyncServerInput(function () { openTvCodeLoginFlow(targetAcc, onDone); });
      } else {
        noty('Сначала укажите адрес сервера синхронизации');
      }
      return;
    }
    function submitTvCode(rawCode) {
      var code = String(rawCode || '').replace(/\D/g, '');
      if (code.length !== 6) {
        noty('Код должен состоять из 6 цифр');
        return;
      }
      var devName = 'Lampa TV';
      try {
        if (window.Lampa && Lampa.Platform && typeof Lampa.Platform.is === 'function') {
          if (Lampa.Platform.is('android')) devName = 'Lampa Android TV';
          else if (Lampa.Platform.is('tizen')) devName = 'Lampa Samsung TV';
          else if (Lampa.Platform.is('webos')) devName = 'Lampa LG TV';
          else devName = 'Lampa Browser';
        }
      } catch (e) {}

      friendsApiRequest('POST', '/api/auth/tv-code-login', {
        code: code,
        deviceName: devName
      }, function (err, status, data) {
        if (err || status !== 200 || !data || !data.ok || !data.token) {
          if (status === 429) noty('Слишком много попыток. Попробуйте позже');
          else noty('Неверный или истёкший код (действует 5 минут)');
          return;
        }
        var u = data.user || {};
        var list = getAccountsList();
        var useAcc = targetAcc;
        if (!useAcc) {
          var isK = !!u.isKids;
          var col = typeof pickDistinctProfileColor === 'function' ? pickDistinctProfileColor(list, isK) : '#38bdf8';
          useAcc = {
            id: 'acc_' + Date.now(),
            name: u.name || 'Профиль',
            server: srv,
            key: '',
            color: col,
            lastSyncAt: 0,
            lastSyncStatus: 'ok',
            dirty: false
          };
          list.push(useAcc);
          saveAccountsList(list);
          switchAccount(useAcc.id, { force: true, skipPinCheck: true, skipReload: true });
        }
        var patch = {
          token: data.token,
          login: u.login || '',
          userId: u.id || '',
          name: u.name || useAcc.name,
          isKids: !!u.isKids,
          kidsAge: u.kidsAge || '0_6',
          kidsAvatar: u.kidsAvatar || (typeof pickDistinctKidsAvatar === 'function' ? pickDistinctKidsAvatar(list) : 'cat'),
          kidsColor: u.kidsColor || (typeof pickDistinctProfileColor === 'function' ? pickDistinctProfileColor(list, true) : '#38bdf8'),
          pinHash: typeof u.pinHash === 'string' ? u.pinHash : '',
          dirty: true
        };
        if (patch.isKids && patch.kidsColor) patch.color = patch.kidsColor;
        updateAccountRecord(useAcc.id, patch);
        updateHeaderAccountIcon();
        if (typeof addLeftMenuButtons === 'function') addLeftMenuButtons();
        noty('📺 Вход по коду выполнен: ' + patch.name);
        syncAllAccounts({ reason: 'tv_code_login', manual: true });
        refreshFriendsAndRecs({ force: true, allowPopup: true });
        if (typeof syncLinkedProfilesToServer === 'function') {
          setTimeout(function () { syncLinkedProfilesToServer(); }, 600);
        }
        var linkedList = (!patch.isKids && Array.isArray(data.linkedProfiles)) ? data.linkedProfiles : [];
        if (linkedList.length && typeof promptClaimLinkedProfiles === 'function') {
          var updatedAcc = getAccountsList().filter(function (x) { return x.id === useAcc.id; })[0] || useAcc;
          setTimeout(function () { promptClaimLinkedProfiles(updatedAcc, linkedList, onDone); }, 450);
        } else {
          if (patch.isKids && typeof maybeOfferAdultPinSetup === 'function') {
            setTimeout(function () { maybeOfferAdultPinSetup(); }, 500);
          }
          if (typeof onDone === 'function') onDone(useAcc);
        }
      }, targetAcc);
    }

    if (typeof openPinPadModal === 'function') {
      openPinPadModal({
        mode: 'code6',
        title: 'Введите 6-значный код с телефона',
        subtitle: 'Код действует 5 минут · Назад — отмена',
        onSuccess: function (val) { submitTvCode(val); }
      });
    } else {
      promptTextValue('Введите 6-значный код с телефона или админки', '', submitTvCode);
    }
  }

  // --- Смена @логина пользователем с проверкой уникальности на сервере ---
  function openChangeLoginFlow(acc, onDone) {
    var targetAcc = acc || (typeof getActiveAccount === 'function' ? getActiveAccount() : null);
    if (!targetAcc) return;
    var srv = getEffectiveServerUrl(targetAcc);
    var tok = String((targetAcc.token || targetAcc.key) || '').trim();
    if (!srv || !tok) {
      noty('Сначала войдите по ключу на сервер синхронизации');
      return;
    }
    promptTextValue('Новый @логин (латиница, цифры, _ и -, 3–24 симв.)', targetAcc.login || '', function (val) {
      var nextLogin = String(val || '').trim().toLowerCase().replace(/^@+/, '');
      if (!nextLogin) return;
      if (!/^[a-z0-9_-]{3,24}$/.test(nextLogin)) {
        noty('❌ Логин: только латиница, цифры, _ и - (3–24 символа)');
        return;
      }
      friendsApiRequest('POST', '/api/auth/profile', { login: nextLogin }, function (err, status, data) {
        if (!err && status === 200 && data && data.ok && data.user) {
          updateAccountRecord(targetAcc.id, { login: data.user.login });
          var st = loadFriendsCacheForActive();
          if (st.me) st.me.login = data.user.login;
          saveFriendsCacheForActive();
          noty('✅ Логин изменён на @' + data.user.login);
          if (typeof onDone === 'function') onDone(true);
        } else if (status === 409) {
          noty('❌ Логин @' + nextLogin + ' уже занят, выберите другой');
        } else if (data && data.error === 'reserved_login') {
          noty('❌ Этот логин зарезервирован системой');
        } else if (data && data.error === 'invalid_login') {
          noty('❌ Некорректный формат логина');
        } else {
          noty('Не удалось сменить логин (нет связи с сервером)');
        }
      }, targetAcc);
    });
  }

  // --- Кнопка «Друзья» в верхней панели Лампы ---
  function getFriendsHeadSvg() {
    return (
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>' +
        '<circle cx="9" cy="7" r="3.5"></circle>' +
        '<path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>' +
        '<path d="M16 3.13a3.5 3.5 0 0 1 0 6.75"></path>' +
      '</svg>'
    );
  }

  function updateHeaderFriendsBadge() {
    try {
      if (typeof window.$ !== 'function') return;
      var $btn = $('.head__actions .ru-head-friends');
      if (!$btn.length) return;
      var st = loadFriendsCacheForActive();
      var localUnreadCnt = (typeof getLocalRecsUnreadForActive === 'function') ? getLocalRecsUnreadForActive().length : 0;
      var total = ((st && st.counts && st.counts.totalBadge) ? Number(st.counts.totalBadge) : 0) + localUnreadCnt;
      var $badge = $btn.find('.ru-head-friends__badge');
      if (total > 0) {
        $badge.text(total > 99 ? '99+' : String(total)).show();
        $btn.addClass('has-unread');
      } else {
        $badge.hide().text('');
        $btn.removeClass('has-unread');
      }
    } catch (e) {}
  }

  function injectHeaderFriendsButton() {
    try {
      if (typeof window.$ !== 'function') return;
      var $actions = $('.head__actions');
      if (!$actions.length) return;
      if ($actions.find('.ru-head-friends').length) {
        updateHeaderFriendsBadge();
        return;
      }
      var $btn = $(
        '<div class="head__action selector ru-head-friends">' +
          '<span class="ru-head-friends__ico">' + getFriendsHeadSvg() + '</span>' +
          '<span class="ru-head-friends__badge" style="display:none"></span>' +
        '</div>'
      );
      $btn.on('hover:enter', function () {
        openFriendsMainMenu();
      });
      var $acc = $actions.find('.ru-head-account').first();
      if ($acc.length) $acc.before($btn);
      else $actions.append($btn);
      updateHeaderFriendsBadge();
    } catch (e) {
      logWarn('injectHeaderFriendsButton', e);
    }
  }

  // --- Всплывающее уведомление о новых советах при запуске (1-3 совета) ---
  var startupRecsWaitTimer = null;

  function isLampaReadyForStartupPopup() {
    try {
      if (isBlockingOverlayActive()) return false;
      var active = getActiveAct();
      if (active && active.component === 'player') return false;
      if (typeof lastReloadMainAt === 'number' && lastReloadMainAt > 0 && (Date.now() - lastReloadMainAt) < 1200) {
        return false;
      }
      if (typeof document !== 'undefined' && document.querySelector) {
        var wel = document.querySelector('.welcome');
        if (wel) {
          var cs = (typeof window.getComputedStyle === 'function') ? window.getComputedStyle(wel) : null;
          if (!cs || (cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity || 1) > 0.05)) {
            return false;
          }
        }
        // Ждём, пока главная страница реально отрисует хотя бы одну карточку
        if (!document.querySelector('.items-line .card')) {
          return false;
        }
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function waitUntilLampaReadyForRecsPopup(onReady) {
    if (startupRecsWaitTimer) {
      clearTimeout(startupRecsWaitTimer);
      startupRecsWaitTimer = null;
    }
    var attempts = 0;
    var maxAttempts = 55; // ~25 секунд ожидания загрузки Lampa
    function tick() {
      startupRecsWaitTimer = null;
      if (isLampaReadyForStartupPopup()) {
        onReady();
        return;
      }
      attempts++;
      if (attempts >= maxAttempts) return;
      startupRecsWaitTimer = setTimeout(tick, 450);
    }
    if (isLampaReadyForStartupPopup()) {
      startupRecsWaitTimer = setTimeout(function () {
        startupRecsWaitTimer = null;
        if (isLampaReadyForStartupPopup()) onReady();
      }, 150);
    } else {
      startupRecsWaitTimer = setTimeout(tick, 450);
    }
  }

  function openSingleRecActionModal(entry, onNext) {
    if (!entry || !entry.card || !window.Lampa || !Lampa.Select) {
      if (onNext) onNext();
      return;
    }
    var firstRec = (entry.recommenders && entry.recommenders[0]) || {};
    var who = getRecRecommenderBadgeText(entry);
    var subtitleParts = [];
    if (firstRec.groupName) subtitleParts.push('Группа «' + firstRec.groupName + '»');
    if (firstRec.tag) subtitleParts.push(firstRec.tag);
    if (firstRec.note) subtitleParts.push('«' + firstRec.note + '»');
    var titleTxt = getCardTitle(entry.card);
    var headTitle = who + ' советует: ' + titleTxt;

    var items = [
      { title: '▶ Смотреть сейчас', subtitle: subtitleParts.join(' · ') || 'Перенести в «Смотрю сейчас» и открыть карточку', action: 'watching' },
      { title: '★ Добавить в Избранное', subtitle: 'Перенести из рекомендаций в Избранное', action: 'favorite' },
      { title: '📌 Оставить на полке «Друзья рекомендуют»', subtitle: 'Сохранить на полке на потом', action: 'save' }
    ];

    var countdown = null;
    var finished = false;
    var timerPaused = false;
    var openedAt = Date.now();
    var boundPauseEl = null;

    function detachPauseListeners() {
      try {
        if (boundPauseEl && typeof window.$ === 'function') {
          $(boundPauseEl).off('.ruRecTimer');
          $(boundPauseEl).find('.selectbox-item').off('.ruRecTimer');
        }
      } catch (eD) {}
      boundPauseEl = null;
    }

    function stopTimer() {
      if (countdown) {
        countdown.stop();
        countdown = null;
      }
      detachPauseListeners();
    }

    function pauseRecTimer() {
      if (timerPaused || finished) return;
      timerPaused = true;
      stopTimer();
      try {
        if (typeof window.$ === 'function') {
          $('.selectbox__title').text(headTitle);
        }
      } catch (eT) {}
    }

    function markShown() {
      if (entry && entry.cardKey) friendsPopupShownKeys[entry.cardKey] = true;
    }

    Lampa.Select.show({
      title: headTitle + ' (5с)',
      _ru_custom_select: true,
      items: items,
      onSelect: function (it) {
        if (finished) return;
        finished = true;
        stopTimer();
        markShown();
        if (!it) return;
        if (it.action === 'watching') {
          addToWatching(entry.card);
          notifyRecConsumed(entry.card, 'watching');
          openCardFullForced(entry.card);
          return;
        }
        if (it.action === 'favorite') {
          if (!isCardFavorite(entry.card)) toggleFavorite(entry.card);
          notifyRecConsumed(entry.card, 'favorite');
          noty('Добавлено в «Избранное»');
        } else if (it.action === 'save') {
          notifyRecConsumed(entry.card, 'save');
          noty('Оставлено на полке «Друзья рекомендуют»');
        }
        if (onNext) setTimeout(onNext, 120);
      },
      onBack: function () {
        if (finished) return;
        finished = true;
        stopTimer();
        markShown();
        notifyRecConsumed(entry.card, 'save');
        if (onNext) onNext();
        else backToController('content');
      }
    });

    // Автопауза умного таймера при касании экрана или перемещении фокуса пультом
    setTimeout(function () {
      if (finished || timerPaused) return;
      try {
        if (typeof window.$ === 'function') {
          var $sb = $('.selectbox').last();
          if ($sb.length) {
            boundPauseEl = $sb[0];
            $sb.on('touchstart.ruRecTimer mousedown.ruRecTimer keydown.ruRecTimer', function () {
              pauseRecTimer();
            });
            $sb.find('.selectbox-item').on('hover:focus.ruRecTimer', function () {
              if (Date.now() - openedAt > 350) pauseRecTimer();
            });
          }
        }
      } catch (eB) {}
    }, 80);

    countdown = createCountdown(
      5,
      function (left) {
        if (finished || timerPaused) return;
        try {
          if (typeof window.$ === 'function') {
            $('.selectbox__title').text(headTitle + ' (' + left + 'с)');
          }
        } catch (eTick) {}
      },
      function () {
        if (finished || timerPaused) return;
        finished = true;
        stopTimer();
        markShown();
        closeSelectOnly();
        notifyRecConsumed(entry.card, 'save');
        noty('📌 Совет оставлен на полке «Друзья рекомендуют»');
        if (onNext) setTimeout(onNext, 120);
        else backToController('content');
      },
      function () {
        return !finished && !timerPaused && (typeof window.$ !== 'function' || $('.selectbox').length > 0);
      },
      function () {
        detachPauseListeners();
      }
    );
  }

  function maybeShowStartupRecsPopup() {
    try {
      var mode = getStr('friends_startup_notify', 'popup_badge');
      if (mode !== 'popup_badge') return;

      var st0 = loadFriendsCacheForActive();
      var srv0 = Array.isArray(st0.unread) ? st0.unread : [];
      var loc0 = (typeof getLocalRecsUnreadForActive === 'function') ? getLocalRecsUnreadForActive() : [];
      var fresh0 = srv0.concat(loc0).filter(function (e) { return e && e.cardKey && !friendsPopupShownKeys[e.cardKey]; });
      if (!fresh0.length || fresh0.length > 3) return;

      waitUntilLampaReadyForRecsPopup(function () {
        try {
          if (getStr('friends_startup_notify', 'popup_badge') !== 'popup_badge') return;
          var st = loadFriendsCacheForActive();
          var srvUnread = Array.isArray(st.unread) ? st.unread : [];
          var locUnread = (typeof getLocalRecsUnreadForActive === 'function') ? getLocalRecsUnreadForActive() : [];
          var fresh = srvUnread.concat(locUnread).filter(function (e) { return e && e.cardKey && !friendsPopupShownKeys[e.cardKey]; });
          if (!fresh.length || fresh.length > 3) return;

          var idx = 0;
          function showNext() {
            if (idx >= fresh.length) {
              backToController('content');
              return;
            }
            var cur = fresh[idx++];
            openSingleRecActionModal(cur, showNext);
          }
          showNext();
        } catch (eIn) {
          logWarn('maybeShowStartupRecsPopup:ready', eIn);
        }
      });
    } catch (e) {
      logWarn('maybeShowStartupRecsPopup', e);
    }
  }

  // --- Главное меню «Друзья» (из верхней панели) ---
  function openFriendsMainMenu() {
    if (!window.Lampa || !Lampa.Select) return;
    if (!isSocialConfigured()) {
      var locShelfCnt = getFriendsRecsShelfCards().length;
      var locSentCnt = (typeof getLocalRecsSentByActive === 'function') ? getLocalRecsSentByActive().length : 0;
      var hasMultiLocal = (typeof getAccountsList === 'function' && getAccountsList().length >= 2);
      var offItems = [];
      if (hasMultiLocal || locShelfCnt > 0) {
        var shelfTitleOff = (typeof isActiveProfileKids === 'function' && isActiveProfileKids()) ? 'Советы от семьи' : 'Друзья рекомендуют';
        offItems.push({ title: '💜 Полка «' + shelfTitleOff + '» (' + locShelfCnt + ')', subtitle: 'Локальные рекомендации между профилями на этом устройстве', action: 'open_shelf' });
        offItems.push({ title: '📤 Мои отправленные советы (' + locSentCnt + ')', subtitle: 'Статусы рекомендаций локальным профилям', action: 'sent_recs' });
      }
      if (!(typeof isActiveProfileKids === 'function' && isActiveProfileKids())) {
        offItems.push({ title: '🔑 Войти по ключу', subtitle: 'Подключиться к серверу для друзей и синхронизации', action: 'login' });
        offItems.push({ title: '⚙️ Настроить сервер синхронизации', subtitle: getSyncDefaultServer() || 'Адрес не задан', action: 'server' });
      }
      Lampa.Select.show({
        title: (typeof isActiveProfileKids === 'function' && isActiveProfileKids()) ? 'Советы от семьи' : 'Друзья и семья Торшера',
        items: offItems,
        onSelect: function (it) {
          if (!it) return;
          if (it.action === 'open_shelf') openFullScreenList('friends_recs', (typeof isActiveProfileKids === 'function' && isActiveProfileKids()) ? 'Советы от семьи' : 'Друзья рекомендуют');
          else if (it.action === 'sent_recs') openSentRecsMenu();
          else if (it.action === 'login') openLoginByKeyFlow(getActiveAccount());
          else if (it.action === 'server') openSyncServerInput(function () { openFriendsMainMenu(); });
        },
        onBack: function () { backToController('content'); }
      });
      return;
    }

    var st = loadFriendsCacheForActive();
    var counts = st.counts || { incomingFriends: 0, incomingGroups: 0, newRecs: 0, totalBadge: 0 };
    var items = [];

    if (counts.totalBadge > 0) {
      var subParts = [];
      if (counts.incomingFriends) subParts.push('заявки: ' + counts.incomingFriends);
      if (counts.incomingGroups) subParts.push('группы: ' + counts.incomingGroups);
      if (counts.newRecs) subParts.push('советы: ' + counts.newRecs);
      items.push({
        title: '📩 Входящие (' + counts.totalBadge + ')',
        subtitle: subParts.join(' · '),
        action: 'inbox'
      });
    }

    var isKidsNow = (typeof isActiveProfileKids === 'function' && isActiveProfileKids());
    if (!isKidsNow) {
      items.push({
        title: '➕ Добавить друга',
        subtitle: '4-значный код или заявка по логину',
        action: 'add_friend'
      });
    }
    items.push({
      title: '👥 Мои друзья (' + (st.friends ? st.friends.length : 0) + ')',
      subtitle: st.me ? ('Ваш логин: @' + st.me.login) : 'Управление списком друзей',
      action: 'friends_list'
    });
    items.push({
      title: '🎬 Группы / Киноклубы (' + (st.groups ? st.groups.length : 0) + ')',
      subtitle: 'Общие рекомендации для компании друзей',
      action: 'groups_list'
    });
    items.push({
      title: '💜 Полка «Друзья рекомендуют» (' + getFriendsRecsShelfCards().length + ')',
      subtitle: 'Открыть все фильмы и сериалы от друзей',
      action: 'open_shelf'
    });
    items.push({
      title: '📤 Мои отправленные советы',
      subtitle: 'Статусы ваших рекомендаций друзьям',
      action: 'sent_recs'
    });
    if (!isKidsNow) {
      items.push({
        title: '✏️ Изменить мой @логин' + (st.me && st.me.login ? (' (@' + st.me.login + ')') : ''),
        subtitle: 'Сменить публичный ник для добавления в друзья',
        action: 'change_login'
      });
    }
    items.push({
      title: '🔄 Обновить данные друзей',
      subtitle: 'Проверить новые заявки и советы на сервере',
      action: 'refresh'
    });

    Lampa.Select.show({
      title: 'Друзья' + (st.me ? (' · @' + st.me.login) : ''),
      _ru_custom_select: true,
      items: items,
      onSelect: function (it) {
        if (!it) return;
        if (it.action === 'inbox') openFriendsInboxMenu();
        else if (it.action === 'add_friend') openAddFriendMenu();
        else if (it.action === 'change_login') openChangeLoginFlow(getActiveAccount(), function () { openFriendsMainMenu(); });
        else if (it.action === 'friends_list') openMyFriendsListMenu();
        else if (it.action === 'groups_list') openMyGroupsListMenu();
        else if (it.action === 'open_shelf') {
          friendsActiveFilter = null;
          openFullScreenList('friends_recs', 'Друзья рекомендуют');
        } else if (it.action === 'sent_recs') openSentRecsMenu();
        else if (it.action === 'refresh') {
          noty('Обновляю данные друзей…');
          refreshFriendsAndRecs({ force: true, onDone: function () { openFriendsMainMenu(); } });
        }
      },
      onBack: function () { backToController('content'); }
    });
  }

  function openFriendsInboxMenu() {
    var st = loadFriendsCacheForActive();
    var items = [];
    (st.incomingRequests || []).forEach(function (rq) {
      items.push({
        title: '👤 Заявка в друзья: ' + rq.user.name,
        subtitle: '@' + rq.user.login + ' · Нажмите, чтобы принять или отклонить',
        kind: 'friend_req',
        data: rq
      });
    });
    (st.groupInvites || []).forEach(function (inv) {
      items.push({
        title: '🎬 Приглашение в группу «' + inv.groupName + '»',
        subtitle: 'От ' + inv.from.name + ' (@' + inv.from.login + ')',
        kind: 'group_inv',
        data: inv
      });
    });
    (st.unread || []).forEach(function (entry) {
      items.push({
        title: '💜 Совет: ' + getCardTitle(entry.card),
        subtitle: 'От ' + getRecRecommenderBadgeText(entry),
        kind: 'rec',
        data: entry
      });
    });
    if (!items.length) {
      noty('Входящих уведомлений нет');
      openFriendsMainMenu();
      return;
    }
    Lampa.Select.show({
      title: 'Входящие (' + items.length + ')',
      _ru_custom_select: true,
      items: items,
      onSelect: function (it) {
        if (!it) return;
        if (it.kind === 'rec') {
          openSingleRecActionModal(it.data, function () { openFriendsInboxMenu(); });
        } else if (it.kind === 'friend_req') {
          var rq = it.data;
          Lampa.Select.show({
            title: rq.user.name + ' (@' + rq.user.login + ') хочет добавить вас в друзья',
            items: [
              { title: '✓ Принять дружбу', act: 'accept' },
              { title: '✕ Отклонить', act: 'decline' },
              { title: '🚫 Заблокировать', act: 'block' }
            ],
            onSelect: function (ch) {
              if (!ch) return;
              friendsApiRequest('POST', '/api/friends/respond', { requestId: rq.id, action: ch.act }, function (err, status) {
                if (!err && status === 200) {
                  noty(ch.act === 'accept' ? ('Теперь вы друзья с ' + rq.user.name) : (ch.act === 'block' ? 'Пользователь заблокирован' : 'Заявка отклонена'));
                  refreshFriendsAndRecs({ force: true, onDone: function () { openFriendsInboxMenu(); } });
                } else {
                  noty('Не удалось выполнить действие');
                }
              });
            },
            onBack: function () { openFriendsInboxMenu(); }
          });
        } else if (it.kind === 'group_inv') {
          var inv = it.data;
          Lampa.Select.show({
            title: 'Вступить в группу «' + inv.groupName + '»?',
            items: [
              { title: '✓ Вступить', act: 'accept' },
              { title: '✕ Отклонить', act: 'decline' }
            ],
            onSelect: function (ch) {
              if (!ch) return;
              friendsApiRequest('POST', '/api/groups/' + encodeURIComponent(inv.groupId) + '/respond', { action: ch.act }, function (err, status) {
                if (!err && status === 200) {
                  noty(ch.act === 'accept' ? ('Вы вступили в «' + inv.groupName + '»') : 'Приглашение отклонено');
                  refreshFriendsAndRecs({ force: true, onDone: function () { openFriendsInboxMenu(); } });
                } else {
                  noty('Не удалось выполнить действие');
                }
              });
            },
            onBack: function () { openFriendsInboxMenu(); }
          });
        }
      },
      onBack: function () { openFriendsMainMenu(); }
    });
  }

  function openAddFriendMenu() {
    var st = loadFriendsCacheForActive();
    Lampa.Select.show({
      title: 'Добавить друга',
      _ru_custom_select: true,
      items: [
        { title: '🔢 Показать мой 4-значный код', subtitle: 'Продиктуйте 4 цифры другу (действует 10 мин)', act: 'gen_code' },
        { title: '⌨️ Ввести 4-значный код друга', subtitle: 'Мгновенная дружба без заявок', act: 'enter_code' },
        { title: '✉️ Отправить заявку по логину', subtitle: st.me ? ('Ваш логин: @' + st.me.login) : 'Введите @логин друга', act: 'by_login' }
      ],
      onSelect: function (it) {
        if (!it) return;
        if (it.act === 'gen_code') {
          friendsApiRequest('POST', '/api/friends/code', {}, function (err, status, data) {
            if (err || status !== 200 || !data || !data.code) {
              noty('Не удалось создать код дружбы');
              return;
            }
            Lampa.Select.show({
              title: 'Ваш код дружбы: ' + data.code,
              items: [
                { title: 'Код: ' + data.code.split('').join(' '), subtitle: 'Передайте эти 4 цифры другу · Действует 10 минут', act: 'ok' },
                { title: '🔄 Сгенерировать другой код', act: 'regen' }
              ],
              onSelect: function (ch) {
                if (ch && ch.act === 'regen') openAddFriendMenu();
                else openFriendsMainMenu();
              },
              onBack: function () { openAddFriendMenu(); }
            });
          });
        } else if (it.act === 'enter_code') {
          promptTextValue('Введите 4 цифры кода друга', '', function (rawCode) {
            var code = String(rawCode || '').replace(/[^0-9]/g, '');
            if (code.length !== 4) {
              noty('Нужно ввести ровно 4 цифры');
              return;
            }
            friendsApiRequest('POST', '/api/friends/code/preview', { code: code }, function (err, status, data) {
              if (err || status !== 200 || !data || !data.user) {
                if (status === 429) noty('Слишком много неверных попыток. Повторите через 15 минут');
                else if (data && data.error === 'already_friends') noty('Вы уже друзья с этим пользователем');
                else if (data && data.error === 'own_code') noty('Это ваш собственный код');
                else noty('Код не найден или истёк');
                return;
              }
              var u = data.user;
              Lampa.Select.show({
                title: 'Добавить в друзья: ' + u.name + ' (@' + u.login + ')?',
                items: [
                  { title: '✓ Да, добавить в друзья', confirm: true },
                  { title: 'Отмена', confirm: false }
                ],
                onSelect: function (ch) {
                  if (!ch || !ch.confirm) return openAddFriendMenu();
                  friendsApiRequest('POST', '/api/friends/code/accept', { code: code }, function (e2, s2) {
                    if (!e2 && s2 === 200) {
                      noty('Теперь вы друзья с ' + u.name + '!');
                      refreshFriendsAndRecs({ force: true, onDone: function () { openFriendsMainMenu(); } });
                    } else {
                      noty('Не удалось подтвердить код');
                    }
                  });
                },
                onBack: function () { openAddFriendMenu(); }
              });
            });
          });
        } else if (it.act === 'by_login') {
          promptTextValue('Логин друга (например: alex)', '', function (rawLogin) {
            var lg = String(rawLogin || '').trim().toLowerCase().replace(/^@+/, '');
            if (!lg) return;
            friendsApiRequest('POST', '/api/friends/request', { login: lg }, function (err, status, data) {
              if (err || status !== 200 || !data || !data.ok) {
                if (data && data.error === 'user_not_found') noty('Пользователь @' + lg + ' не найден');
                else if (data && data.error === 'already_friends') noty('Вы уже друзья');
                else if (data && data.error === 'cannot_add_self') noty('Нельзя добавить самого себя');
                else noty('Не удалось отправить заявку');
                return;
              }
              if (data.accepted) noty('Встречная заявка найдена — теперь вы друзья!');
              else noty('Заявка отправлена пользователю @' + lg);
              refreshFriendsAndRecs({ force: true });
            });
          });
        }
      },
      onBack: function () { openFriendsMainMenu(); }
    });
  }

  function openMyFriendsListMenu() {
    var st = loadFriendsCacheForActive();
    var list = st.friends || [];
    if (!list.length) {
      noty('Список друзей пока пуст');
      openAddFriendMenu();
      return;
    }
    var items = list.map(function (f) {
      var cnt = getFriendsRecsShelfCards({ type: 'user', id: f.id }).length;
      return {
        title: f.name + ' (@' + f.login + ')',
        subtitle: cnt ? ('Советов на полке: ' + cnt) : 'Нет активных советов',
        friend: f
      };
    });
    Lampa.Select.show({
      title: 'Мои друзья (' + list.length + ')',
      _ru_custom_select: true,
      items: items,
      onSelect: function (it) {
        if (!it || !it.friend) return;
        var fr = it.friend;
        Lampa.Select.show({
          title: fr.name + ' (@' + fr.login + ')',
          items: [
            { title: '💜 Рекомендации от ' + fr.name, act: 'recs' },
            { title: '✕ Удалить из друзей', act: 'remove' },
            { title: '🚫 Удалить и заблокировать', act: 'block' }
          ],
          onSelect: function (ch) {
            if (!ch) return;
            if (ch.act === 'recs') {
              friendsActiveFilter = { type: 'user', id: fr.id, title: 'Советы от ' + fr.name };
              openFullScreenList('friends_recs', 'Советы от ' + fr.name);
            } else if (ch.act === 'remove' || ch.act === 'block') {
              friendsApiRequest('POST', '/api/friends/remove', { friendId: fr.id, block: ch.act === 'block' }, function (err, status) {
                if (!err && status === 200) {
                  noty(ch.act === 'block' ? 'Пользователь заблокирован' : 'Удалён из друзей');
                  refreshFriendsAndRecs({ force: true, onDone: function () { openMyFriendsListMenu(); } });
                }
              });
            }
          },
          onBack: function () { openMyFriendsListMenu(); }
        });
      },
      onBack: function () { openFriendsMainMenu(); }
    });
  }

  function openMyGroupsListMenu() {
    var st = loadFriendsCacheForActive();
    var groups = st.groups || [];
    var items = [{ title: '➕ Создать группу (Киноклуб)', subtitle: 'Объединить друзей для общих рекомендаций', act: 'create' }];
    groups.forEach(function (g) {
      items.push({
        title: '🎬 ' + g.name + (g.muted ? ' (без уведомл.)' : ''),
        subtitle: 'Участников: ' + (g.members ? g.members.length : 1),
        group: g
      });
    });
    Lampa.Select.show({
      title: 'Группы / Киноклубы',
      _ru_custom_select: true,
      items: items,
      onSelect: function (it) {
        if (!it) return;
        if (it.act === 'create') {
          promptTextValue('Название группы (например: Киноклуб)', '', function (gName) {
            var nm = String(gName || '').trim();
            if (nm.length < 2) return;
            friendsApiRequest('POST', '/api/groups', { name: nm }, function (err, status, data) {
              if (!err && status === 201 && data && data.ok) {
                noty('Группа «' + nm + '» создана');
                refreshFriendsAndRecs({ force: true, onDone: function () { openMyGroupsListMenu(); } });
              } else {
                noty('Не удалось создать группу');
              }
            });
          });
          return;
        }
        var g = it.group;
        if (!g) return;
        Lampa.Select.show({
          title: 'Группа «' + g.name + '»',
          items: [
            { title: '💜 Рекомендации группы', act: 'recs' },
            { title: '➕ Пригласить друга в группу', act: 'invite' },
            { title: g.muted ? '🔔 Включить уведомления' : '🔕 Отключить уведомления (Mute)', act: 'mute' },
            { title: '🚪 Выйти из группы', act: 'leave' }
          ],
          onSelect: function (ch) {
            if (!ch) return;
            if (ch.act === 'recs') {
              friendsActiveFilter = { type: 'group', id: g.id, title: 'Группа: ' + g.name };
              openFullScreenList('friends_recs', 'Группа: ' + g.name);
            } else if (ch.act === 'invite') {
              var memberIds = (g.members || []).map(function (m) { return m.id; });
              var avail = (st.friends || []).filter(function (f) { return memberIds.indexOf(f.id) === -1; });
              if (!avail.length) {
                noty('Все ваши друзья уже в этой группе');
                return;
              }
              Lampa.Select.show({
                title: 'Кого пригласить в «' + g.name + '»?',
                items: avail.map(function (f) { return { title: f.name + ' (@' + f.login + ')', friend: f }; }),
                onSelect: function (sel) {
                  if (!sel || !sel.friend) return;
                  friendsApiRequest('POST', '/api/groups/' + encodeURIComponent(g.id) + '/invite', { friendId: sel.friend.id }, function (e2, s2) {
                    if (!e2 && s2 === 200) noty('Приглашение отправлено: ' + sel.friend.name);
                    else noty('Не удалось отправить приглашение');
                  });
                },
                onBack: function () { openMyGroupsListMenu(); }
              });
            } else if (ch.act === 'mute') {
              friendsApiRequest('POST', '/api/groups/' + encodeURIComponent(g.id) + '/mute', { muted: !g.muted }, function (e2, s2) {
                if (!e2 && s2 === 200) {
                  noty(!g.muted ? 'Уведомления группы выключены' : 'Уведомления группы включены');
                  refreshFriendsAndRecs({ force: true, onDone: function () { openMyGroupsListMenu(); } });
                }
              });
            } else if (ch.act === 'leave') {
              friendsApiRequest('POST', '/api/groups/' + encodeURIComponent(g.id) + '/leave', {}, function (e2, s2) {
                if (!e2 && s2 === 200) {
                  noty('Вы вышли из группы «' + g.name + '»');
                  refreshFriendsAndRecs({ force: true, onDone: function () { openMyGroupsListMenu(); } });
                }
              });
            }
          },
          onBack: function () { openMyGroupsListMenu(); }
        });
      },
      onBack: function () { openFriendsMainMenu(); }
    });
  }

  function openSentRecsMenu() {
    var st = loadFriendsCacheForActive();
    var locSent = (typeof getLocalRecsSentByActive === 'function') ? getLocalRecsSentByActive() : [];
    var sent = locSent.concat(st.sent || []);
    if (!sent.length) {
      noty('Вы ещё не отправляли рекомендаций');
      openFriendsMainMenu();
      return;
    }
    var statusLabels = {
      new: 'Ожидает',
      saved: 'На полке',
      watching: '▶ Смотрит сейчас',
      favorite: '★ В Избранном',
      watched: '✓ Посмотрел',
      dismissed: 'Скрыл',
      removed: 'Убрал из списка'
    };
    var items = sent.map(function (s) {
      var who = (s.to ? s.to.name : 'Друг') + (s.groupName ? (' · ' + s.groupName) : '');
      return {
        title: s.title,
        subtitle: who + ' → ' + (statusLabels[s.status] || s.status)
      };
    });
    Lampa.Select.show({
      title: 'Мои отправленные советы (' + sent.length + ')',
      _ru_custom_select: true,
      items: items,
      onSelect: function () { openFriendsMainMenu(); },
      onBack: function () { openFriendsMainMenu(); }
    });
  }

  // --- Кнопка «Посоветовать другу» в карточке фильма ---
  function openRecommendCardMenu(card) {
    if (!card || !window.Lampa || !Lampa.Select) return;
    var socialOn = isSocialConfigured();
    var st = socialOn ? loadFriendsCacheForActive() : { friends: [], groups: [] };
    var friends = st.friends || [];
    var groups = st.groups || [];
    var localTargets = (typeof getLocalRecTargets === 'function') ? getLocalRecTargets(getActiveAccount(), friends) : [];
    if (!friends.length && !groups.length && !localTargets.length) {
      if (socialOn) {
        noty('Сначала добавьте друга в меню «Друзья» или создайте второй профиль на устройстве');
        openAddFriendMenu();
      } else {
        noty('Добавьте второй профиль на устройстве или войдите на сервер, чтобы отправлять советы');
      }
      return;
    }

    var targets = [];
    localTargets.forEach(function (la) {
      targets.push({
        title: (la.isKids ? '🧸 ' : '👤 ') + la.name,
        subtitle: '📱 На этом устройстве' + (la.isKids ? ' · Детский профиль' : ''),
        targetType: 'local',
        targetId: la.id,
        targetName: la.name
      });
    });
    groups.forEach(function (g) {
      targets.push({
        title: '🎬 Группа: ' + g.name,
        subtitle: 'Участников: ' + (g.members ? g.members.length : 1),
        targetType: 'group',
        targetId: g.id,
        targetName: g.name
      });
    });
    friends.forEach(function (f) {
      targets.push({
        title: '👤 ' + f.name,
        subtitle: '@' + f.login,
        targetType: 'user',
        targetId: f.id,
        targetName: f.name
      });
    });

    Lampa.Select.show({
      title: 'Посоветовать «' + getCardTitle(card) + '»',
      _ru_custom_select: true,
      items: targets,
      onSelect: function (sel) {
        if (!sel) return;
        function sendWithTagAndNote(tag, note) {
          if (sel.targetType === 'local' && typeof sendLocalRecToAccount === 'function') {
            if (sendLocalRecToAccount(sel.targetId, card, tag, note)) {
              noty('Совет отправлен → ' + sel.targetName + ' (на этом устройстве)');
            } else {
              noty('Не удалось сохранить локальный совет');
            }
            backToController('content');
            return;
          }
          var payload = {
            card: compactCard(card, null, false) || card,
            tag: tag || '',
            note: note || '',
            toUserIds: sel.targetType === 'user' ? [sel.targetId] : [],
            groupIds: sel.targetType === 'group' ? [sel.targetId] : []
          };
          backToController('content');
          friendsApiRequest('POST', '/api/recs/send', payload, function (err, status, data) {
            if (!err && status === 200 && data && data.ok) {
              noty('Рекомендация отправлена → ' + sel.targetName);
              refreshFriendsAndRecs({ force: true });
            } else if (status === 429) {
              noty('Лимит: не более 20 рекомендаций в час');
            } else {
              noty('Не удалось отправить рекомендацию');
            }
          });
        }

        Lampa.Select.show({
          title: 'Добавить тег настроения?',
          _ru_custom_select: true,
          items: REC_MOOD_TAGS.map(function (t) { return { title: t.label, tag: t.tag }; }),
          onSelect: function (tSel) {
            if (!tSel) return;
            if (tSel.tag === '__custom__') {
              promptTextValue('Короткий комментарий (до 140 симв.)', '', function (txt) {
                sendWithTagAndNote('', String(txt || '').slice(0, 140));
              });
            } else {
              sendWithTagAndNote(tSel.tag, '');
            }
          },
          onBack: function () { backToController('content'); }
        });
      },
      onBack: function () { backToController('content'); }
    });
  }

  // --- Плашка рекомендации внутри карточки фильма ---
  function injectCardRecBanner($render, card) {
    try {
      if (!$render || !$render.length || !card) return;
      $render.find('.ru-full-rec-banner').remove();
      var entry = findRecEntryForCard(card);
      if (!entry || !entry.recommenders || !entry.recommenders.length) return;
      var first = entry.recommenders[0];
      var who = getRecRecommenderBadgeText(entry);
      var txt = 'Рекомендует ' + who;
      if (first.groupName) txt += ' (' + first.groupName + ')';
      if (first.tag) txt += ' · ' + first.tag;
      if (first.note) txt += ' — «' + first.note + '»';

      var $banner = $('<div class="ru-full-rec-banner"></div>').text(txt);
      var $buttons = $render.find('.full-start-new__buttons, .full-start__buttons').first();
      if ($buttons.length) $buttons.before($banner);
    } catch (e) {}
  }

  // --- Подтверждение перед скрытием фильма ---
  function confirmToggleHidden(card, onDone) {
    if (!card) return;
    if (isCardHidden(card)) {
      // Возврат из скрытых — сразу в 1 клик без лишнего вопроса
      toggleHidden(card);
      if (onDone) onDone();
      backToController('content');
      return;
    }
    if (!window.Lampa || !Lampa.Select) {
      toggleHidden(card);
      if (onDone) onDone();
      return;
    }
    Lampa.Select.show({
      title: 'Скрыть «' + getCardTitle(card) + '»?',
      _ru_custom_select: true,
      items: [
        { title: '🗑 Да, скрыть из всех списков и подборок', confirm: true },
        { title: 'Отмена', confirm: false }
      ],
      onSelect: function (ch) {
        if (ch && ch.confirm) {
          toggleHidden(card);
          notifyRecConsumed(card, 'dismiss');
          if (onDone) onDone();
        }
        backToController('content');
      },
      onBack: function () { backToController('content'); }
    });
  }
  // =========================================================================
  // МОДУЛЬ 06C: ДЕТСКИЕ ПРОФИЛИ (ВАРИАНТ 2), PIN-КОД, АВТОДРУЖБА И МУЛЬТИУСТРОЙСТВА
  // =========================================================================

  var KIDS_AVATARS = [
    { id: 'cat', name: 'Котик', emoji: '🐱' },
    { id: 'dog', name: 'Щенок', emoji: '🐶' },
    { id: 'bunny', name: 'Зайчик', emoji: '🐰' },
    { id: 'panda', name: 'Панда', emoji: '🐼' },
    { id: 'dino', name: 'Динозаврик', emoji: '🦖' },
    { id: 'astro', name: 'Космонавт', emoji: '🚀' }
  ];

  var KIDS_COLORS = [
    { name: '🟡 Солнечный жёлтый', hex: '#f59e0b' },
    { name: '💛 Лимонный', hex: '#eab308' },
    { name: '🟠 Мандариновый', hex: '#f97316' },
    { name: '🔴 Клубничный', hex: '#ef4444' },
    { name: '🪸 Коралловый', hex: '#fb7185' },
    { name: '🩷 Розовый', hex: '#f472b6' },
    { name: '🌺 Малиновый', hex: '#ec4899' },
    { name: '🔮 Сиреневый', hex: '#c084fc' },
    { name: '🟣 Лавандовый', hex: '#a78bfa' },
    { name: '💜 Фиолетовый', hex: '#8b5cf6' },
    { name: '🌌 Индиго', hex: '#6366f1' },
    { name: '🩵 Небесный', hex: '#38bdf8' },
    { name: '🔵 Лазурный', hex: '#0ea5e9' },
    { name: '🧊 Бирюзовый', hex: '#2dd4bf' },
    { name: '🟢 Мятный', hex: '#34d399' },
    { name: '🍏 Лаймовый', hex: '#84cc16' }
  ];

  function pickDistinctProfileColor(existingList, isKids) {
    var list = Array.isArray(existingList) ? existingList : (typeof getAccountsList === 'function' ? getAccountsList() : []);
    var palette = isKids ? KIDS_COLORS : (typeof ACCOUNT_COLORS !== 'undefined' && Array.isArray(ACCOUNT_COLORS) ? ACCOUNT_COLORS : KIDS_COLORS);
    var used = {};
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (!a) continue;
      if (a.color) used[String(a.color).toLowerCase()] = true;
      if (a.kidsColor) used[String(a.kidsColor).toLowerCase()] = true;
    }
    for (var j = 0; j < palette.length; j++) {
      var hex = String(palette[j].hex || '').toLowerCase();
      if (hex && !used[hex]) return palette[j].hex;
    }
    return palette[list.length % palette.length].hex;
  }

  function pickDistinctKidsAvatar(existingList) {
    var list = Array.isArray(existingList) ? existingList : (typeof getAccountsList === 'function' ? getAccountsList() : []);
    var used = {};
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].isKids && list[i].kidsAvatar) used[list[i].kidsAvatar] = true;
    }
    for (var j = 0; j < KIDS_AVATARS.length; j++) {
      if (!used[KIDS_AVATARS[j].id]) return KIDS_AVATARS[j].id;
    }
    return KIDS_AVATARS[list.length % KIDS_AVATARS.length].id;
  }

  var KIDS_AGE_LABELS = {
    '0_6': 'Малыши (0–6 лет)',
    '7_12': 'Школьники (7–12 лет)'
  };

  var pinLockoutUntil = 0;
  var pinFailCount = 0;
  var profilePickerOpen = false;
  var pinModalOpen = false;

  // --- Чистый JS SHA-256 (работает и по HTTP в локальной сети, и по HTTPS) ---
  function sha256HexLocal(str) {
    var msg = unescape(encodeURIComponent(String(str || '')));
    var K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var bytes = [];
    for (var i = 0; i < msg.length; i++) bytes.push(msg.charCodeAt(i) & 0xff);
    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) bytes.push(0);
    var hi = Math.floor(bitLen / 0x100000000);
    var lo = bitLen >>> 0;
    bytes.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
    bytes.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);

    var w = new Array(64);
    for (var offset = 0; offset < bytes.length; offset += 64) {
      for (var t = 0; t < 16; t++) {
        w[t] = ((bytes[offset + t * 4] << 24) |
          (bytes[offset + t * 4 + 1] << 16) |
          (bytes[offset + t * 4 + 2] << 8) |
          (bytes[offset + t * 4 + 3])) >>> 0;
      }
      for (var t2 = 16; t2 < 64; t2++) {
        var s0 = ((w[t2 - 15] >>> 7) | (w[t2 - 15] << 25)) ^ ((w[t2 - 15] >>> 18) | (w[t2 - 15] << 14)) ^ (w[t2 - 15] >>> 3);
        var s1 = ((w[t2 - 2] >>> 17) | (w[t2 - 2] << 15)) ^ ((w[t2 - 2] >>> 19) | (w[t2 - 2] << 13)) ^ (w[t2 - 2] >>> 10);
        w[t2] = (w[t2 - 16] + s0 + w[t2 - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (var r = 0; r < 64; r++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var ch = (e & f) ^ ((~e) & g);
        var temp1 = (h + S1 + ch + K[r] + w[r]) >>> 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0;
        d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    var out = '';
    for (var j = 0; j < 8; j++) {
      var hex = H[j].toString(16);
      while (hex.length < 8) hex = '0' + hex;
      out += hex;
    }
    return out;
  }

  function hashPinForAccount(pinStr, salt) {
    var clean = String(pinStr || '').replace(/\D+/g, '').slice(0, 4);
    if (clean.length !== 4) return '';
    var s = String(salt || 'torsher_pin_v1');
    return 'p1:' + s + ':' + sha256HexLocal(s + ':' + clean);
  }

  function verifyPinHash(pinStr, storedHash) {
    if (!storedHash || typeof storedHash !== 'string') return false;
    var clean = String(pinStr || '').replace(/\D+/g, '').slice(0, 4);
    if (clean.length !== 4) return false;
    var parts = storedHash.split(':');
    if (parts.length === 3 && parts[0] === 'p1') {
      return hashPinForAccount(clean, parts[1]) === storedHash;
    }
    return sha256HexLocal(clean) === storedHash;
  }

  // --- Проверки детского профиля и родительского PIN ---
  function isActiveProfileKids() {
    try {
      var acc = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
      return !!(acc && acc.isKids);
    } catch (e) {
      return false;
    }
  }

  function getActiveKidsAge() {
    try {
      var acc = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
      if (acc && acc.kidsAge === '0_6') return '0_6';
      return '7_12';
    } catch (e) {
      return '7_12';
    }
  }

  function isAccountProtectedByPin(acc) {
    return !!(acc && acc.pinHash && String(acc.pinHash).length >= 8);
  }

  function getPinProtectedAccounts() {
    var list = typeof getAccountsList === 'function' ? getAccountsList() : [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      if (isAccountProtectedByPin(list[i])) out.push(list[i]);
    }
    return out;
  }

  function hasAnyPinProtectedAccount() {
    return getPinProtectedAccounts().length > 0;
  }

  // --- Анимированные SVG-персонажи для детских профилей (Вариант 2) ---
  function getKidsAvatarSvg(avatarId, colorHex, isMini, animSeed) {
    var id = String(avatarId || 'cat');
    var col = String(colorHex || '#f59e0b');
    var cls = isMini ? 'ru-pet-svg ru-pet-svg--mini' : 'ru-pet-svg';
    var hash = (typeof animSeed === 'number' && !isNaN(animSeed)) ? (animSeed * 37 + 11) : 0;
    var seedStr = id + '|' + col;
    for (var hi = 0; hi < seedStr.length; hi++) hash = ((hash * 31) + seedStr.charCodeAt(hi)) & 0x7fffffff;
    var blinkDurs = [3.7, 4.3, 5.1, 4.7, 3.9, 5.5, 4.1];
    var tailDurs = [2.1, 2.5, 2.9, 2.3, 2.7, 3.1];
    var earsDurs = [3.2, 3.7, 4.3, 3.5, 4.1, 4.6];
    var bDur = blinkDurs[hash % blinkDurs.length];
    var tDur = tailDurs[(hash >> 2) % tailDurs.length];
    var eDur = earsDurs[(hash >> 4) % earsDurs.length];
    var bDel = -(((hash % 39) * 0.13) % bDur).toFixed(2);
    var tDel = -((((hash >> 3) % 27) * 0.11) % tDur).toFixed(2);
    var eDel = -((((hash >> 5) % 33) * 0.12) % eDur).toFixed(2);
    var animStyle = '--ru-blink-dur:' + bDur + 's;--ru-blink-del:' + bDel + 's;--ru-tail-dur:' + tDur + 's;--ru-tail-del:' + tDel + 's;--ru-ears-dur:' + eDur + 's;--ru-ears-del:' + eDel + 's;';
    var body = '';

    if (id === 'dog') {
      body =
        '<g class="ru-pet-tail"><path d="M52 54 Q61 46 58 37" fill="none" stroke="' + col + '" stroke-width="5" stroke-linecap="round"/></g>' +
        '<g class="ru-pet-ears">' +
          '<ellipse cx="16" cy="30" rx="7" ry="13" transform="rotate(14 16 30)" fill="' + col + '" opacity="0.85"/>' +
          '<ellipse cx="48" cy="30" rx="7" ry="13" transform="rotate(-14 48 30)" fill="' + col + '" opacity="0.85"/>' +
        '</g>' +
        '<circle cx="32" cy="34" r="18" fill="' + col + '"/>' +
        '<ellipse cx="32" cy="40" rx="10" ry="7.5" fill="#fff7ed"/>' +
        '<g class="ru-pet-eyes">' +
          '<circle cx="25" cy="30" r="3" fill="#1e293b"/>' +
          '<circle cx="39" cy="30" r="3" fill="#1e293b"/>' +
          '<circle cx="26" cy="29" r="1" fill="#ffffff"/>' +
          '<circle cx="40" cy="29" r="1" fill="#ffffff"/>' +
        '</g>' +
        '<ellipse cx="32" cy="37" rx="3.4" ry="2.4" fill="#1e293b"/>' +
        '<path d="M29 41 Q32 45 35 41" fill="none" stroke="#1e293b" stroke-width="1.8" stroke-linecap="round"/>' +
        '<path d="M31 42.5 Q32 47 33.5 42.5" fill="#fb7185"/>';
    } else if (id === 'bunny') {
      body =
        '<g class="ru-pet-ears">' +
          '<ellipse cx="23" cy="15" rx="5.5" ry="13" transform="rotate(-8 23 15)" fill="' + col + '"/>' +
          '<ellipse cx="23" cy="16" rx="2.7" ry="9" transform="rotate(-8 23 16)" fill="#fbcfe8"/>' +
          '<ellipse cx="41" cy="15" rx="5.5" ry="13" transform="rotate(8 41 15)" fill="' + col + '"/>' +
          '<ellipse cx="41" cy="16" rx="2.7" ry="9" transform="rotate(8 41 16)" fill="#fbcfe8"/>' +
        '</g>' +
        '<circle cx="32" cy="38" r="17" fill="' + col + '"/>' +
        '<g class="ru-pet-eyes">' +
          '<circle cx="25.5" cy="35" r="2.9" fill="#1e293b"/>' +
          '<circle cx="38.5" cy="35" r="2.9" fill="#1e293b"/>' +
          '<circle cx="26.5" cy="34" r="1" fill="#ffffff"/>' +
          '<circle cx="39.5" cy="34" r="1" fill="#ffffff"/>' +
        '</g>' +
        '<circle cx="21" cy="40" r="2.5" fill="#fda4af" opacity="0.7"/>' +
        '<circle cx="43" cy="40" r="2.5" fill="#fda4af" opacity="0.7"/>' +
        '<polygon points="32,39 29.5,41.5 34.5,41.5" fill="#fb7185"/>' +
        '<path d="M29 44 Q32 46.5 35 44" fill="none" stroke="#1e293b" stroke-width="1.7" stroke-linecap="round"/>';
    } else if (id === 'panda') {
      body =
        '<circle cx="17" cy="20" r="7" fill="#1e293b"/>' +
        '<circle cx="47" cy="20" r="7" fill="#1e293b"/>' +
        '<circle cx="32" cy="35" r="18" fill="#f8fafc" stroke="' + col + '" stroke-width="2.5"/>' +
        '<ellipse cx="24" cy="33" rx="5.2" ry="6.2" transform="rotate(-18 24 33)" fill="#1e293b"/>' +
        '<ellipse cx="40" cy="33" rx="5.2" ry="6.2" transform="rotate(18 40 33)" fill="#1e293b"/>' +
        '<g class="ru-pet-eyes">' +
          '<circle cx="25" cy="32" r="2.1" fill="#ffffff"/>' +
          '<circle cx="39" cy="32" r="2.1" fill="#ffffff"/>' +
          '<circle cx="25.5" cy="32" r="1" fill="#1e293b"/>' +
          '<circle cx="39.5" cy="32" r="1" fill="#1e293b"/>' +
        '</g>' +
        '<ellipse cx="32" cy="39" rx="3" ry="2" fill="#1e293b"/>' +
        '<path d="M28.5 43 Q32 46 35.5 43" fill="none" stroke="#1e293b" stroke-width="1.8" stroke-linecap="round"/>' +
        '<g class="ru-pet-tail"><circle cx="51" cy="49" r="5" fill="' + col + '"/></g>';
    } else if (id === 'dino') {
      body =
        '<g class="ru-pet-tail"><path d="M47 46 Q59 46 58 35" fill="none" stroke="' + col + '" stroke-width="6" stroke-linecap="round"/></g>' +
        '<polygon points="22,15 27,21 20,23" fill="#fde047"/>' +
        '<polygon points="30,12 35,19 27,19" fill="#fde047"/>' +
        '<polygon points="39,15 43,22 36,21" fill="#fde047"/>' +
        '<ellipse cx="32" cy="35" rx="18" ry="17" fill="' + col + '"/>' +
        '<ellipse cx="32" cy="42" rx="11" ry="8" fill="#fef9c3" opacity="0.85"/>' +
        '<g class="ru-pet-eyes">' +
          '<circle cx="25" cy="31" r="3" fill="#1e293b"/>' +
          '<circle cx="39" cy="31" r="3" fill="#1e293b"/>' +
          '<circle cx="26" cy="30" r="1.1" fill="#ffffff"/>' +
          '<circle cx="40" cy="30" r="1.1" fill="#ffffff"/>' +
        '</g>' +
        '<path d="M25 39 Q32 44 39 39" fill="none" stroke="#1e293b" stroke-width="2" stroke-linecap="round"/>';
    } else if (id === 'astro') {
      body =
        '<g class="ru-pet-ears">' +
          '<circle cx="11" cy="16" r="2" fill="#fde047"/>' +
          '<circle cx="53" cy="14" r="2.4" fill="#fde047"/>' +
          '<circle cx="54" cy="48" r="1.8" fill="#38bdf8"/>' +
        '</g>' +
        '<circle cx="32" cy="34" r="19" fill="#f8fafc" stroke="' + col + '" stroke-width="3"/>' +
        '<rect x="18" y="23" width="28" height="19" rx="9.5" fill="#0f172a"/>' +
        '<g class="ru-pet-eyes">' +
          '<circle cx="26" cy="32" r="2.6" fill="#38bdf8"/>' +
          '<circle cx="38" cy="32" r="2.6" fill="#38bdf8"/>' +
        '</g>' +
        '<path d="M28 37 Q32 40 36 37" fill="none" stroke="#38bdf8" stroke-width="1.8" stroke-linecap="round"/>' +
        '<rect x="24" y="51" width="16" height="5" rx="2.5" fill="' + col + '"/>';
    } else {
      // Котик (cat) по умолчанию
      body =
        '<g class="ru-pet-tail"><path d="M49 52 Q61 48 57 35" fill="none" stroke="' + col + '" stroke-width="4.5" stroke-linecap="round"/></g>' +
        '<g class="ru-pet-ears">' +
          '<polygon points="16,28 19,12 30,22" fill="' + col + '"/>' +
          '<polygon points="19,25 20.5,16 27,22" fill="#fbcfe8"/>' +
          '<polygon points="48,28 45,12 34,22" fill="' + col + '"/>' +
          '<polygon points="45,25 43.5,16 37,22" fill="#fbcfe8"/>' +
        '</g>' +
        '<circle cx="32" cy="36" r="17.5" fill="' + col + '"/>' +
        '<g class="ru-pet-eyes">' +
          '<circle cx="25" cy="34" r="3" fill="#1e293b"/>' +
          '<circle cx="39" cy="34" r="3" fill="#1e293b"/>' +
          '<circle cx="26" cy="33" r="1.1" fill="#ffffff"/>' +
          '<circle cx="40" cy="33" r="1.1" fill="#ffffff"/>' +
        '</g>' +
        '<polygon points="32,38.5 29.5,41 34.5,41" fill="#fb7185"/>' +
        '<path d="M27.5 42.5 Q30 45 32 42.5 Q34 45 36.5 42.5" fill="none" stroke="#1e293b" stroke-width="1.7" stroke-linecap="round"/>' +
        '<line x1="15" y1="38" x2="22" y2="39" stroke="#1e293b" stroke-width="1.3" opacity="0.65"/>' +
        '<line x1="15" y1="42" x2="22" y2="41.5" stroke="#1e293b" stroke-width="1.3" opacity="0.65"/>' +
        '<line x1="49" y1="38" x2="42" y2="39" stroke="#1e293b" stroke-width="1.3" opacity="0.65"/>' +
        '<line x1="49" y1="42" x2="42" y2="41.5" stroke="#1e293b" stroke-width="1.3" opacity="0.65"/>';
    }

    return '<svg class="' + cls + '" style="' + animStyle + '" viewBox="0 0 64 64" width="64" height="64" xmlns="http://www.w3.org/2000/svg">' + body + '</svg>';
  }

  // --- Модальное окно 4-значного PIN-кода (клавиатура 3×4, пульт + тач) ---
  function openPinPadModal(opts) {
    opts = opts || {};
    if (typeof window.$ !== 'function') {
      if (opts.onCancel) opts.onCancel();
      return;
    }
    if (pinModalOpen && $('.ru-pin-overlay').length) return;
    pinModalOpen = true;

    var mode = opts.mode || 'verify'; // 'verify' | 'set' | 'code6'
    var isCode6 = (mode === 'code6');
    var pinLen = isCode6 ? 6 : 4;
    var title = opts.title || (isCode6 ? 'Введите 6-значный код' : (mode === 'set' ? 'Задайте 4-значный PIN-код' : 'Введите PIN-код родителя'));
    var subtitle = opts.subtitle || '';
    var step = 1;
    var firstPin = '';
    var entered = '';
    var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✕'];
    var focusIdx = 0;
    var prevCtrl = null;
    try {
      if (window.Lampa && Lampa.Controller && typeof Lampa.Controller.enabled === 'function') {
        var en = Lampa.Controller.enabled();
        prevCtrl = en && en.name ? en.name : 'content';
      }
    } catch (e) { prevCtrl = 'content'; }

    $('.ru-pin-overlay').remove();
    var dotsHtml = '';
    for (var d = 0; d < pinLen; d++) dotsHtml += '<span></span>';
    var dotsCls = 'ru-pin-dots' + (isCode6 ? ' ru-pin-dots--code' : '');
    var $ov = $(
      '<div class="ru-pin-overlay">' +
        '<div class="ru-pin-box">' +
          '<div class="ru-pin-title">' + escapeHtmlSimple(title) + '</div>' +
          '<div class="ru-pin-sub">' + escapeHtmlSimple(subtitle) + '</div>' +
          '<div class="' + dotsCls + '">' + dotsHtml + '</div>' +
          '<div class="ru-pin-err"></div>' +
          '<div class="ru-pin-grid"></div>' +
        '</div>' +
      '</div>'
    );

    var $grid = $ov.find('.ru-pin-grid');
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      $grid.append('<div class="ru-pin-key selector" data-idx="' + i + '" data-key="' + k + '">' + k + '</div>');
    }
    var hasForgot = (mode === 'verify' && typeof opts.onForgot === 'function');
    if (hasForgot) {
      var $forgot = $('<div class="ru-pin-forgot-btn selector">Забыли PIN?</div>');
      $forgot.on('click hover:enter', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        closePin(true, null);
        setTimeout(function () { opts.onForgot(); }, 80);
      });
      $ov.find('.ru-pin-box').append($forgot);
    }
    $('body').append($ov);

    function renderDots() {
      $ov.find('.ru-pin-dots span').each(function (idx) {
        var filled = idx < entered.length;
        $(this).toggleClass('is-filled', filled);
        if (isCode6) $(this).text(filled ? entered.charAt(idx) : '');
      });
    }

    function setFocus(idx) {
      var maxIdx = hasForgot ? keys.length : (keys.length - 1);
      focusIdx = Math.max(0, Math.min(maxIdx, idx));
      $ov.find('.ru-pin-key, .ru-pin-forgot-btn').removeClass('focus');
      if (hasForgot && focusIdx === keys.length) {
        $ov.find('.ru-pin-forgot-btn').addClass('focus');
      } else {
        $ov.find('.ru-pin-key[data-idx="' + focusIdx + '"]').addClass('focus');
      }
    }

    function showErr(msg) {
      $ov.find('.ru-pin-err').text(msg || '');
    }

    function closePin(cancelled, resultVal) {
      pinModalOpen = false;
      try { $(document).off('keydown.ru_pin'); } catch (e) {}
      $ov.remove();
      try {
        if (window.Lampa && Lampa.Controller && typeof Lampa.Controller.toggle === 'function') {
          Lampa.Controller.toggle(prevCtrl || 'content');
        }
      } catch (e) {}
      if (cancelled) {
        if (typeof opts.onCancel === 'function') opts.onCancel();
      } else if (typeof opts.onSuccess === 'function') {
        opts.onSuccess(resultVal);
      }
    }

    function handleCompletePin() {
      if (isCode6) {
        closePin(false, entered);
        return;
      }
      if (mode === 'set') {
        if (step === 1) {
          firstPin = entered;
          entered = '';
          step = 2;
          $ov.find('.ru-pin-title').text('Повторите PIN-код');
          showErr('');
          renderDots();
          return;
        }
        if (entered !== firstPin) {
          entered = '';
          step = 1;
          firstPin = '';
          $ov.find('.ru-pin-title').text(title);
          showErr('PIN-коды не совпали. Попробуйте снова.');
          renderDots();
          return;
        }
        closePin(false, entered);
        return;
      }

      // Режим проверки
      var now = Date.now();
      if (pinLockoutUntil > now) {
        var left = Math.ceil((pinLockoutUntil - now) / 1000);
        entered = '';
        renderDots();
        showErr('Слишком много попыток. Подождите ' + left + ' сек.');
        return;
      }

      var ok = typeof opts.verifyFn === 'function' ? !!opts.verifyFn(entered) : false;
      if (ok) {
        pinFailCount = 0;
        pinLockoutUntil = 0;
        closePin(false, entered);
      } else {
        pinFailCount += 1;
        entered = '';
        renderDots();
        if (pinFailCount >= 5) {
          pinLockoutUntil = Date.now() + 30000;
          pinFailCount = 0;
          showErr('Неверный PIN 5 раз. Блокировка на 30 сек.');
        } else {
          showErr('Неверный PIN-код (попытка ' + pinFailCount + ' из 5)');
        }
      }
    }

    function pressKey(k) {
      if (k === '✕') {
        closePin(true);
        return;
      }
      if (k === '⌫') {
        entered = entered.slice(0, -1);
        showErr('');
        renderDots();
        return;
      }
      if (/^\d$/.test(k)) {
        var now = Date.now();
        if (mode === 'verify' && pinLockoutUntil > now) {
          var left = Math.ceil((pinLockoutUntil - now) / 1000);
          showErr('Подождите ' + left + ' сек.');
          return;
        }
        if (entered.length < pinLen) {
          entered += k;
          showErr('');
          renderDots();
          if (entered.length === pinLen) setTimeout(handleCompletePin, 120);
        }
      }
    }

    $ov.find('.ru-pin-key').on('click', function (ev) {
      if (ev) { ev.preventDefault(); ev.stopPropagation(); }
      var idx = Number($(this).attr('data-idx')) || 0;
      setFocus(idx);
      pressKey(String($(this).attr('data-key') || ''));
    });

    $(document).on('keydown.ru_pin', function (ev) {
      if (!pinModalOpen || !ev) return;
      if (ev.key >= '0' && ev.key <= '9') {
        ev.preventDefault();
        pressKey(ev.key);
      } else if (ev.key === 'Backspace') {
        ev.preventDefault();
        pressKey('⌫');
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        closePin(true);
      }
    });

    setFocus(0);
    renderDots();

    try {
      if (window.Lampa && Lampa.Controller && typeof Lampa.Controller.add === 'function') {
        Lampa.Controller.add('ru_pin_pad', {
          toggle: function () { setFocus(focusIdx); },
          left: function () {
            if (hasForgot && focusIdx === 12) return;
            setFocus((focusIdx % 3 === 0) ? (focusIdx + 2) : (focusIdx - 1));
          },
          right: function () {
            if (hasForgot && focusIdx === 12) return;
            setFocus((focusIdx % 3 === 2) ? (focusIdx - 2) : (focusIdx + 1));
          },
          up: function () {
            if (hasForgot && focusIdx === 12) { setFocus(10); return; }
            if (hasForgot && focusIdx < 3) { setFocus(12); return; }
            setFocus((focusIdx - 3 + 12) % 12);
          },
          down: function () {
            if (hasForgot && focusIdx === 12) { setFocus(1); return; }
            if (hasForgot && focusIdx >= 9) { setFocus(12); return; }
            setFocus((focusIdx + 3) % 12);
          },
          enter: function () {
            if (hasForgot && focusIdx === 12) {
              closePin(true, null);
              setTimeout(function () { opts.onForgot(); }, 80);
              return;
            }
            pressKey(keys[focusIdx]);
          },
          back: function () { closePin(true); }
        });
        Lampa.Controller.toggle('ru_pin_pad');
      }
    } catch (e) {}
  }

  function requireParentPinIfNeeded(reason, targetAcc, onApproved, onCancel) {
    var protectedList = [];
    if (targetAcc && isAccountProtectedByPin(targetAcc)) {
      protectedList = [targetAcc];
    } else if (reason === 'enter_profile') {
      // Вход в профиль без собственного PIN — свободно
      if (typeof onApproved === 'function') onApproved();
      return;
    } else {
      // Действия из детского профиля или административные действия (добавить/редактировать/удалить/настройки)
      protectedList = getPinProtectedAccounts();
      if (!protectedList.length) {
        if (typeof onApproved === 'function') onApproved();
        return;
      }
    }

    var subText = '';
    if (reason === 'enter_profile' && targetAcc) subText = 'Профиль «' + targetAcc.name + '» защищён PIN-кодом';
    else if (reason === 'settings') subText = 'Вход в настройки из детского профиля';
    else if (reason === 'add_account') subText = 'Добавление нового профиля';
    else if (reason === 'edit_account') subText = 'Изменение настроек профиля';
    else if (reason === 'delete_account') subText = 'Удаление профиля';

    openPinPadModal({
      mode: 'verify',
      title: '🔒 Введите PIN-код',
      subtitle: subText,
      verifyFn: function (pin) {
        for (var i = 0; i < protectedList.length; i++) {
          if (verifyPinHash(pin, protectedList[i].pinHash)) return true;
        }
        return false;
      },
      onSuccess: function () { if (typeof onApproved === 'function') onApproved(); },
      onCancel: function () { if (typeof onCancel === 'function') onCancel(); },
      onForgot: function () {
        openForgotPinRecoveryFlow(protectedList, function () {
          if (typeof onApproved === 'function') onApproved();
        });
      }
    });
  }

  function clearPinOnAccounts(accounts) {
    for (var i = 0; i < accounts.length; i++) {
      var a = accounts[i];
      if (!a || !a.pinHash) continue;
      updateAccountRecord(a.id, { pinHash: '' });
      pushProfileMetaToServer(getAccountsList().filter(function (x) { return x.id === a.id; })[0], { pinHash: '' });
    }
  }

  function openForgotPinRecoveryFlow(protectedList, onRecovered) {
    var adults = Array.isArray(protectedList) && protectedList.length ? protectedList : getPinProtectedAccounts();
    if (!adults.length) {
      if (typeof onRecovered === 'function') onRecovered();
      return;
    }
    var serverAdults = adults.filter(function (a) { return a && getEffectiveServerUrl(a); });

    function runMathChallenge() {
      var a = 12 + Math.floor(Math.random() * 8);
      var b = 4 + Math.floor(Math.random() * 5);
      var c = 7 + Math.floor(Math.random() * 19);
      var expected = String(a * b + c);
      promptTextValue('Родительская проверка для сброса PIN: сколько будет ' + a + ' × ' + b + ' + ' + c + '?', '', function (ans) {
        if (String(ans || '').replace(/\s+/g, '') === expected) {
          clearPinOnAccounts(adults);
          noty('🔓 PIN-код сброшен! При желании задайте новый в настройках');
          if (typeof onRecovered === 'function') onRecovered();
        } else {
          noty('Неверный ответ — PIN не сброшен');
        }
      });
    }

    if (!serverAdults.length || !window.Lampa || !Lampa.Select) {
      runMathChallenge();
      return;
    }

    Lampa.Select.show({
      title: '🔓 Восстановление доступа (сброс PIN)',
      _ru_custom_select: true,
      items: [
        { title: '🔑 Подтвердить ключом синхронизации', subtitle: 'Введите ключ доступа взрослого аккаунта — PIN сбросится', act: 'key' },
        { title: '📺 Подтвердить 6-значным кодом ТВ', subtitle: 'Получите код в админке или на другом устройстве', act: 'tv_code' }
      ],
      onSelect: function (ch) {
        if (!ch) return;
        var sampleAcc = serverAdults[0];
        if (ch.act === 'key') {
          promptTextValue('Введите ключ синхронизации взрослого аккаунта', '', function (rawKey) {
            var k = String(rawKey || '').trim();
            if (k.length < 4) { noty('Ключ слишком короткий'); return; }
            friendsApiRequest('POST', '/api/auth/login-key', { key: k, deviceName: 'PIN Recovery' }, function (err, status, data) {
              if (err || status !== 200 || !data || !data.ok || !data.user) {
                noty('Неверный ключ доступа');
                return;
              }
              if (data.user.isKids) {
                noty('Для сброса PIN нужен ключ взрослого аккаунта');
                return;
              }
              var matched = serverAdults.filter(function (x) {
                return (x.userId && x.userId === data.user.id) || (x.login && x.login === data.user.login) || (x.key && x.key === k);
              });
              clearPinOnAccounts(matched.length ? matched : serverAdults);
              noty('🔓 PIN-код сброшен по ключу!');
              if (typeof onRecovered === 'function') onRecovered();
            }, sampleAcc);
          });
        } else if (ch.act === 'tv_code') {
          promptTextValue('Введите 6-значный код взрослого аккаунта', '', function (rawCode) {
            var c = String(rawCode || '').replace(/\D/g, '');
            if (c.length !== 6) { noty('Нужно ровно 6 цифр'); return; }
            friendsApiRequest('POST', '/api/auth/tv-code-login', { code: c, deviceName: 'PIN Recovery' }, function (err, status, data) {
              if (err || status !== 200 || !data || !data.ok || !data.user) {
                noty('Неверный или истёкший код');
                return;
              }
              if (data.user.isKids) {
                noty('Для сброса PIN нужен код взрослого аккаунта');
                return;
              }
              var matched = serverAdults.filter(function (x) {
                return (x.userId && x.userId === data.user.id) || (x.login && x.login === data.user.login);
              });
              clearPinOnAccounts(matched.length ? matched : serverAdults);
              noty('🔓 PIN-код сброшен по коду!');
              if (typeof onRecovered === 'function') onRecovered();
            }, sampleAcc);
          });
        }
      },
      onBack: function () { backToController('content'); }
    });
  }

  function maybeOfferAdultPinSetup(onDone) {
    try {
      if (hasAnyPinProtectedAccount()) {
        if (typeof onDone === 'function') onDone();
        return;
      }
      var list = typeof getAccountsList === 'function' ? getAccountsList() : [];
      var adults = list.filter(function (a) { return a && !a.isKids; });
      if (!adults.length || !window.Lampa || !Lampa.Select) {
        if (typeof onDone === 'function') onDone();
        return;
      }
      var targetAdult = adults[0];
      Lampa.Select.show({
        title: '🔒 Защитить взрослый профиль PIN-кодом?',
        _ru_custom_select: true,
        items: [
          { title: '🔒 Да, задать 4-значный PIN', subtitle: 'Дети не смогут сами переключиться в «' + targetAdult.name + '» и настройки', yes: true },
          { title: '🔓 Не сейчас (без PIN)', subtitle: 'Свободное переключение; PIN всегда можно включить в настройках', yes: false }
        ],
        onSelect: function (sel) {
          if (sel && sel.yes) {
            openPinPadModal({
              mode: 'create',
              title: 'Задайте 4-значный PIN',
              subtitle: 'Для профиля «' + targetAdult.name + '»',
              onSuccess: function (pin) {
                var h = hashPinSimple(pin);
                updateAccountRecord(targetAdult.id, { pinHash: h });
                pushProfileMetaToServer(getAccountsList().filter(function (x) { return x.id === targetAdult.id; })[0], { pinHash: h });
                noty('🔒 PIN-код установлен');
                if (typeof onDone === 'function') onDone();
              },
              onCancel: function () { if (typeof onDone === 'function') onDone(); }
            });
          } else {
            if (typeof onDone === 'function') onDone();
          }
        },
        onBack: function () {
          if (typeof onDone === 'function') onDone();
          else backToController('content');
        }
      });
    } catch (e) {
      if (typeof onDone === 'function') onDone();
    }
  }

  // --- Синхронизация метаданных профиля (isKids, kidsAvatar, pinHash) на сервер v8.1 ---
  function pushProfileMetaToServer(acc, patch, cb) {
    var a = acc || (typeof getActiveAccount === 'function' ? getActiveAccount() : null);
    if (!a) { if (cb) cb(false); return; }
    var srv = typeof getEffectiveServerUrl === 'function' ? getEffectiveServerUrl(a) : '';
    var tok = String((a.token || a.key) || '').trim();
    if (!srv || !tok || typeof httpJsonRequest !== 'function') {
      if (cb) cb(false);
      return;
    }
    var body = Object.assign({
      name: a.name,
      isKids: !!a.isKids,
      kidsAge: a.kidsAge || '7_12',
      kidsAvatar: a.kidsAvatar || 'cat',
      kidsColor: a.kidsColor || '#f59e0b',
      pinHash: a.pinHash || ''
    }, patch || {});
    httpJsonRequest('POST', srv + '/api/auth/profile', tok, body, 6000, function (err, status, data) {
      if (cb) cb(!err && status === 200 && data && data.ok);
    });
  }

  // --- Меню настройки детского профиля и PIN-кода ---
  function openKidsAndPinSettingsMenu(acc) {
    if (!acc || !window.Lampa || !Lampa.Select) return;
    var ageText = KIDS_AGE_LABELS[acc.kidsAge === '0_6' ? '0_6' : '7_12'];
    var avObj = KIDS_AVATARS[0];
    for (var i = 0; i < KIDS_AVATARS.length; i++) {
      if (KIDS_AVATARS[i].id === (acc.kidsAvatar || 'cat')) { avObj = KIDS_AVATARS[i]; break; }
    }
    var items = [
      {
        title: (acc.isKids ? '✅ Детский профиль: ВКЛ' : '⬜ Детский профиль: ВЫКЛ'),
        subtitle: acc.isKids ? 'Детский главный экран, упрощённое меню, анимированный питомец' : 'Включить детский режим и главный экран для этого профиля',
        action: 'toggle_kids'
      }
    ];
    if (acc.isKids) {
      items.push({ title: 'Возрастная группа: ' + ageText, subtitle: 'Определяет наполнение детского главного экрана', action: 'kids_age' });
      items.push({ title: 'Персонаж: ' + avObj.emoji + ' ' + avObj.name, subtitle: 'Анимированная иконка в шапке и при выборе профиля', action: 'kids_avatar' });
      items.push({ title: 'Цвет персонажа', subtitle: acc.kidsColor || '#f59e0b', action: 'kids_color' });
    }
    items.push({
      title: acc.pinHash ? '🔒 PIN-код: Установлен (изменить)' : '🔓 Установить 4-значный PIN-код',
      subtitle: acc.pinHash ? 'Защищает вход в этот профиль и настройки' : 'Защитит взрослый профиль от случайного входа ребёнка',
      action: 'set_pin'
    });
    if (acc.pinHash) {
      items.push({ title: '🗑 Удалить PIN-код', subtitle: 'Снять защиту PIN-кодом с этого профиля', action: 'clear_pin' });
    }

    Lampa.Select.show({
      title: 'Детский профиль и PIN: ' + acc.name,
      items: items,
      onSelect: function (a) {
        if (!a) return;
        var reloadSelf = function () {
          var fresh = getAccountsList().filter(function (x) { return x.id === acc.id; })[0] || acc;
          openKidsAndPinSettingsMenu(fresh);
        };
        if (a.action === 'toggle_kids') {
          var nextKids = !acc.isKids;
          var patch = {
            isKids: nextKids,
            kidsAge: acc.kidsAge || '7_12',
            kidsAvatar: acc.kidsAvatar || pickDistinctKidsAvatar(getAccountsList()),
            kidsColor: acc.kidsColor || pickDistinctProfileColor(getAccountsList(), true)
          };
          updateAccountRecord(acc.id, patch);
          pushProfileMetaToServer(getAccountsList().filter(function (x) { return x.id === acc.id; })[0], patch);
          updateHeaderAccountIcon();
          if (typeof addLeftMenuButtons === 'function') addLeftMenuButtons();
          if (getActiveAccount().id === acc.id) {
            var nextMode = nextKids ? 'kids_home' : getTargetStartMode();
            currentMode = nextMode;
            reloadMain(nextMode, false);
          }
          noty(nextKids ? '🧸 Профиль переведён в детский режим' : 'Профиль переведён в обычный режим');
          reloadSelf();
        } else if (a.action === 'kids_age') {
          Lampa.Select.show({
            title: 'Возрастная группа',
            items: [
              { title: '👶 Малыши (0–6 лет)', subtitle: 'Только мультфильмы, мультсериалы и советские мультики', val: '0_6', selected: acc.kidsAge === '0_6' },
              { title: '🎒 Школьники (7–12 лет)', subtitle: 'Мультфильмы + семейное кино, сказки, приключения', val: '7_12', selected: acc.kidsAge !== '0_6' }
            ],
            onSelect: function (c) {
              if (!c) return;
              updateAccountRecord(acc.id, { kidsAge: c.val });
              pushProfileMetaToServer(getAccountsList().filter(function (x) { return x.id === acc.id; })[0], { kidsAge: c.val });
              if (getActiveAccount().id === acc.id && isActiveProfileKids()) reloadMain('kids_home', false);
              reloadSelf();
            },
            onBack: reloadSelf
          });
        } else if (a.action === 'kids_avatar') {
          Lampa.Select.show({
            title: 'Выберите питомца / героя',
            items: KIDS_AVATARS.map(function (av) {
              return { title: av.emoji + ' ' + av.name, val: av.id, selected: av.id === (acc.kidsAvatar || 'cat') };
            }),
            onSelect: function (c) {
              if (!c) return;
              updateAccountRecord(acc.id, { kidsAvatar: c.val });
              pushProfileMetaToServer(getAccountsList().filter(function (x) { return x.id === acc.id; })[0], { kidsAvatar: c.val });
              updateHeaderAccountIcon();
              reloadSelf();
            },
            onBack: reloadSelf
          });
        } else if (a.action === 'kids_color') {
          Lampa.Select.show({
            title: 'Цвет питомца',
            items: KIDS_COLORS.map(function (cl) {
              return { title: cl.name, val: cl.hex, selected: cl.hex === (acc.kidsColor || '#f59e0b') };
            }),
            onSelect: function (c) {
              if (!c) return;
              updateAccountRecord(acc.id, { color: c.val, kidsColor: c.val });
              pushProfileMetaToServer(getAccountsList().filter(function (x) { return x.id === acc.id; })[0], { kidsColor: c.val });
              updateHeaderAccountIcon();
              reloadSelf();
            },
            onBack: reloadSelf
          });
        } else if (a.action === 'set_pin') {
          openPinPadModal({
            mode: 'set',
            title: 'Задайте 4-значный PIN-код',
            subtitle: 'Для профиля «' + acc.name + '»',
            onSuccess: function (pin) {
              var salt = 's' + Date.now().toString(36);
              var h = hashPinForAccount(pin, salt);
              updateAccountRecord(acc.id, { pinHash: h });
              pushProfileMetaToServer(getAccountsList().filter(function (x) { return x.id === acc.id; })[0], { pinHash: h });
              noty('🔒 PIN-код сохранён');
              reloadSelf();
            },
            onCancel: reloadSelf
          });
        } else if (a.action === 'clear_pin') {
          updateAccountRecord(acc.id, { pinHash: '' });
          pushProfileMetaToServer(getAccountsList().filter(function (x) { return x.id === acc.id; })[0], { pinHash: '' });
          noty('🔓 PIN-код удалён');
          reloadSelf();
        }
      },
      onBack: function () { openEditAccountMenu(acc); }
    });
  }

  // --- Полноэкранное окно выбора профиля «Кто смотрит?» (Вариант 2) ---
  function openProfilePickerOverlay(onDone, opts) {
    var isForced = !!(opts && opts.force);
    var list = typeof getAccountsList === 'function' ? getAccountsList() : [];
    if (list.length < 2 || typeof window.$ !== 'function') {
      if (typeof onDone === 'function') onDone();
      return;
    }
    // Не перекрываем активный контроллер ввода текста (переименование профиля),
    // но НЕ проверяем .simple-keyboard.offsetWidth — на Android TV клавиатура всегда смонтирована в DOM!
    if (!isForced) {
      try {
        var curCtrl = window.Lampa && Lampa.Controller && typeof Lampa.Controller.enabled === 'function' ? Lampa.Controller.enabled() : null;
        var curName = curCtrl && curCtrl.name ? String(curCtrl.name).toLowerCase() : '';
        if (curName === 'input') {
          if (typeof onDone === 'function') onDone();
          return;
        }
      } catch (eKb) {}
    }
    if (!isForced && profilePickerOpen && $('.ru-picker-overlay').length) return;
    profilePickerOpen = true;

    var active = getActiveAccount();
    var focusIdx = 0;
    for (var i = 0; i < list.length; i++) {
      if (active && list[i].id === active.id) { focusIdx = i; break; }
    }

    $('.ru-picker-overlay').remove();
    var cardsHtml = '';
    for (var j = 0; j < list.length; j++) {
      var acc = list[j];
      var isKids = !!acc.isKids;
      var hasPin = isAccountProtectedByPin(acc);
      var avHtml = isKids
        ? getKidsAvatarSvg(acc.kidsAvatar || 'cat', acc.kidsColor || '#f59e0b', false, j)
        : ('<div class="ru-picker-adult-ico" style="color:' + escapeHtmlSimple(acc.color || '#f5c518') + '">' + getTorsherAccountIconSvg(acc.color || '#f5c518') + '</div>');
      var badge = isKids
        ? '<div class="ru-picker-badge ru-picker-badge--kids">🧸 Детский</div>'
        : (hasPin ? '<div class="ru-picker-badge ru-picker-badge--pin">🔒 PIN</div>' : '');
      // Без класса .selector, чтобы нативный тач-фокус app.min.js не падал после закрытия оверлея
      var cardCls = 'ru-picker-card' + (isKids ? ' is-kids' : ' is-adult');
      var cardStyle = isKids
        ? (' style="--ru-pet-accent:' + escapeHtmlSimple(acc.kidsColor || '#f59e0b') + '"')
        : '';
      cardsHtml +=
        '<div class="' + cardCls + '" data-idx="' + j + '"' + cardStyle + '>' +
          '<div class="ru-picker-avatar">' + avHtml + '</div>' +
          '<div class="ru-picker-name">' + escapeHtmlSimple(acc.name || 'Профиль') + '</div>' +
          badge +
        '</div>';
    }

    // Кнопка отключения перенесена только в Настройки -> Профили и синхронизация,
    // чтобы на ТВ нельзя было случайно отключить «Кто смотрит?» нажатием Вниз + ОК.
    var $ov = $(
      '<div class="ru-picker-overlay">' +
        '<div class="ru-picker-inner">' +
          '<div class="ru-picker-heading">Кто смотрит?</div>' +
          '<div class="ru-picker-grid">' + cardsHtml + '</div>' +
          '<div class="ru-picker-hint">Выберите профиль · Назад — остаться в текущем</div>' +
        '</div>' +
      '</div>'
    );
    $('body').append($ov);

    var picked = false;

    function setFocus(idx) {
      focusIdx = (idx + list.length) % list.length;
      $ov.find('.ru-picker-card').removeClass('focus');
      $ov.find('.ru-picker-card[data-idx="' + focusIdx + '"]').addClass('focus');
    }

    function closeOverlayOnly(cb) {
      profilePickerOpen = false;
      setTimeout(function () {
        try { $ov.remove(); } catch (eRm) {}
        try {
          if (window.Lampa && Lampa.Controller && typeof Lampa.Controller.toggle === 'function') {
            Lampa.Controller.toggle('content');
          }
        } catch (eCt) {}
        if (typeof cb === 'function') {
          try { cb(); } catch (eCb) { logWarn('profilePickerCb', eCb); }
        }
      }, 0);
    }

    function finishPicker() {
      if (picked) return;
      picked = true;
      closeOverlayOnly(onDone);
    }



    function selectProfile(idx) {
      if (picked) return;
      try {
        var target = list[idx];
        if (!target) { finishPicker(); return; }

        var isDifferent = !active || target.id !== active.id;
        var runActualSwitch = function () {
          picked = true;
          closeOverlayOnly(function () {
            if (isDifferent) {
              switchAccount(target.id, {
                force: true,
                skipPinCheck: true,
                skipReload: !!onDone,
                skipSync: !!onDone && getStartMode() === 'ask'
              });
            }
            if (typeof onDone === 'function') onDone();
          });
        };

        var proceedSwitch = function () {
          if (target.isKids) {
            picked = true;
            var $card = $ov.find('.ru-picker-card[data-idx="' + idx + '"]');
            $card.addClass('is-celebrating');
            $ov.find('.ru-picker-heading').html('✨ Привет, ' + escapeHtmlSimple(target.name) + '! ✨');
            setTimeout(function () {
              closeOverlayOnly(function () {
                if (isDifferent) {
                  switchAccount(target.id, {
                    force: true,
                    skipPinCheck: true,
                    skipReload: !!onDone,
                    skipSync: !!onDone && getStartMode() === 'ask'
                  });
                }
                if (typeof onDone === 'function') onDone();
              });
            }, 520);
          } else {
            runActualSwitch();
          }
        };

        if (!target.isKids && isAccountProtectedByPin(target)) {
          $ov.hide();
          requireParentPinIfNeeded('enter_profile', target, function () {
            proceedSwitch();
          }, function () {
            $ov.show();
            try { Lampa.Controller.toggle('ru_profile_picker'); } catch (e) {}
          });
        } else {
          proceedSwitch();
        }
      } catch (eSel) {
        logWarn('selectProfile', eSel);
        finishPicker();
      }
    }

    $ov.find('.ru-picker-card').on('click', function (ev) {
      if (ev) { ev.preventDefault(); ev.stopPropagation(); }
      var idx = Number($(this).attr('data-idx')) || 0;
      setFocus(idx);
      selectProfile(idx);
    });

    setFocus(focusIdx);

    try {
      if (window.Lampa && Lampa.Controller && typeof Lampa.Controller.add === 'function') {
        Lampa.Controller.add('ru_profile_picker', {
          toggle: function () { setFocus(focusIdx); },
          left: function () { setFocus(focusIdx - 1); },
          right: function () { setFocus(focusIdx + 1); },
          up: function () { setFocus(focusIdx - 1); },
          down: function () { setFocus(focusIdx + 1); },
          enter: function () { selectProfile(focusIdx); },
          back: function () { finishPicker(); }
        });
        if (typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(function () {
            try { if (profilePickerOpen && !picked && $('.ru-picker-overlay').length) Lampa.Controller.toggle('ru_profile_picker'); } catch (eRaf) {}
          });
        } else {
          Lampa.Controller.toggle('ru_profile_picker');
        }
        // На Android TV Lampa может перехватить контроллер после закрытия Modal/Select — закрепляем фокус
        setTimeout(function () {
          try { if (profilePickerOpen && !picked && $('.ru-picker-overlay').length) Lampa.Controller.toggle('ru_profile_picker'); } catch (eF1) {}
        }, 90);
        setTimeout(function () {
          try { if (profilePickerOpen && !picked && $('.ru-picker-overlay').length) Lampa.Controller.toggle('ru_profile_picker'); } catch (eF2) {}
        }, 240);
      }
    } catch (e) {}
  }

  // --- Автодружба профилей на одном устройстве ---
  function linkDeviceAccountsOnServer(cb) {
    try {
      var list = typeof getAccountsList === 'function' ? getAccountsList() : [];
      if (list.length < 2) { if (cb) cb(0); return; }
      var active = getActiveAccount();
      var srv = getEffectiveServerUrl(active);
      var myTok = String((active && (active.token || active.key)) || '').trim();
      if (!srv || !myTok) { if (cb) cb(0); return; }

      var tokens = [];
      for (var i = 0; i < list.length; i++) {
        var a = list[i];
        var aSrv = getEffectiveServerUrl(a);
        var aTok = String((a.token || a.key) || '').trim();
        if (aTok && aSrv === srv && tokens.indexOf(aTok) === -1) {
          tokens.push(aTok);
        }
      }
      if (tokens.length < 2) { if (cb) cb(0); return; }

      httpJsonRequest('POST', srv + '/api/friends/link-device-accounts', myTok, { tokens: tokens }, 7000, function (err, status, data) {
        var linked = (!err && status === 200 && data && data.ok) ? Number(data.linked || 0) : 0;
        if (linked > 0 && typeof refreshFriendsAndRecs === 'function') {
          refreshFriendsAndRecs({ force: true, allowPopup: false });
        }
        if (cb) cb(linked);
      });
    } catch (e) {
      if (cb) cb(0);
    }
  }

  function promptLinkNewProfileAsFriend(newAccName) {
    var list = typeof getAccountsList === 'function' ? getAccountsList() : [];
    if (list.length < 2 || !window.Lampa || !Lampa.Select) return;
    Lampa.Select.show({
      title: 'Добавить «' + newAccName + '» в друзья остальным профилям на устройстве?',
      items: [
        { title: '✅ Да, подружить профили', subtitle: 'Сможете сразу делиться рекомендациями друг с другом', yes: true },
        { title: 'Нет, позже', yes: false }
      ],
      onSelect: function (a) {
        if (a && a.yes) {
          linkDeviceAccountsOnServer(function (cnt) {
            if (cnt > 0) noty('🤝 Профили на устройстве добавлены в друзья (' + cnt + ')');
          });
        }
      },
      onBack: function () { backToController('content'); }
    });
  }

  // --- v0.99.30: Гибкая связка профилей «многие-ко-многим» (взрослые <-> взрослые и дети, изоляция детей) ---
  function syncLinkedProfilesToServer(cb) {
    try {
      var list = typeof getAccountsList === 'function' ? getAccountsList() : [];
      if (list.length < 2) { if (cb) cb(0); return; }
      var active = getActiveAccount();
      var srv = getEffectiveServerUrl(active);
      var myTok = String((active && (active.token || active.key)) || '').trim();
      if (!srv || !myTok || typeof httpJsonRequest !== 'function') { if (cb) cb(0); return; }
      var profiles = [];
      for (var i = 0; i < list.length; i++) {
        var a = list[i];
        var aSrv = getEffectiveServerUrl(a);
        var aTok = String((a && (a.token || a.key)) || '').trim();
        if (aSrv === srv && aTok) {
          profiles.push({
            token: aTok,
            isKids: !!a.isKids,
            kidsAge: a.kidsAge || '0_6',
            kidsAvatar: a.kidsAvatar || 'cat',
            kidsColor: a.kidsColor || ''
          });
        }
      }
      if (profiles.length < 2) { if (cb) cb(0); return; }
      httpJsonRequest('POST', srv + '/api/family/link-profiles', myTok, { profiles: profiles }, 7000, function (err, status, data) {
        var cnt = (!err && status === 200 && data && data.ok) ? Number(data.linkedCount || 0) : 0;
        if (cb) cb(cnt);
      });
    } catch (e) {
      if (cb) cb(0);
    }
  }

  function claimSelectedLinkedProfiles(adultAcc, selectedProfiles, onDone) {
    if (!adultAcc || adultAcc.isKids || !Array.isArray(selectedProfiles) || !selectedProfiles.length) {
      if (typeof onDone === 'function') onDone(0);
      return;
    }
    var srv = getEffectiveServerUrl(adultAcc);
    var tok = String((adultAcc.token || adultAcc.key) || '').trim();
    if (!srv || !tok) { if (typeof onDone === 'function') onDone(0); return; }
    var ids = selectedProfiles.map(function (p) { return p.id; });
    var devName = 'Lampa';
    try {
      if (window.Lampa && Lampa.Platform && typeof Lampa.Platform.is === 'function') {
        if (Lampa.Platform.is('android')) devName = 'Lampa Android';
        else if (Lampa.Platform.is('tizen')) devName = 'Lampa Samsung TV';
        else if (Lampa.Platform.is('webos')) devName = 'Lampa LG TV';
      }
    } catch (e) {}
    httpJsonRequest('POST', srv + '/api/family/claim-profiles', tok, { userIds: ids, deviceName: devName }, 8000, function (err, status, data) {
      if (err || status !== 200 || !data || !data.ok || !Array.isArray(data.claimed)) {
        noty('Не удалось подтянуть профили с сервера');
        if (typeof onDone === 'function') onDone(0);
        return;
      }
      var list = getAccountsList();
      var added = 0;
      var addedAnyKids = false;
      for (var i = 0; i < data.claimed.length; i++) {
        var c = data.claimed[i];
        if (!c || !c.token) continue;
        var exists = list.some(function (x) {
          return (x.userId && x.userId === c.id) || (x.login && c.login && x.login === c.login);
        });
        if (exists) continue;
        var isK = !!c.isKids;
        var distinctColor = pickDistinctProfileColor(list, isK);
        var distinctAv = isK ? pickDistinctKidsAvatar(list) : 'cat';
        var useCol = (isK && c.kidsColor && c.kidsColor !== '#f97316' && c.kidsColor !== '#f59e0b') ? c.kidsColor : distinctColor;
        list.push({
          id: 'acc_' + Date.now() + '_' + i,
          name: c.name || 'Профиль',
          login: c.login || '',
          userId: c.id || '',
          server: srv,
          key: '',
          token: c.token,
          color: useCol,
          isKids: isK,
          kidsAge: c.kidsAge || '0_6',
          kidsAvatar: (isK && c.kidsAvatar && c.kidsAvatar !== 'cat') ? c.kidsAvatar : distinctAv,
          kidsColor: isK ? useCol : '',
          pinHash: typeof c.pinHash === 'string' ? c.pinHash : '',
          lastSyncAt: 0,
          lastSyncStatus: 'ok',
          dirty: false
        });
        added++;
        if (isK) addedAnyKids = true;
      }
      if (added > 0) {
        saveAccountsList(list);
        updateHeaderAccountIcon();
        noty('✅ Добавлено профилей: ' + added);
      }
      var finishClaim = function () {
        if (added > 0) {
          // Откладываем фоновую синхронизацию, чтобы не фризить прокрутку и пульт сразу после добавления
          setTimeout(function () {
            try { syncAllAccounts({ reason: 'claim_linked', manual: false }); } catch (eS) {}
          }, 1500);
        }
        if (typeof onDone === 'function') onDone(added);
      };
      if (addedAnyKids) {
        // Небольшая пауза даёт Lampa корректно закрыть Select перед открытием диалога PIN (защита кнопки «Назад» на ТВ)
        setTimeout(function () {
          maybeOfferAdultPinSetup(finishClaim);
        }, 180);
      } else {
        finishClaim();
      }
    });
  }

  function promptClaimLinkedProfiles(adultAcc, linkedList, onDone) {
    if (!adultAcc || adultAcc.isKids || !Array.isArray(linkedList) || !linkedList.length || !window.Lampa || !Lampa.Select) {
      if (typeof onDone === 'function') onDone(0);
      return;
    }
    var list = getAccountsList();
    var missing = linkedList.filter(function (p) {
      if (!p || !p.id) return false;
      return !list.some(function (x) {
        return (x.userId && x.userId === p.id) || (x.login && p.login && x.login === p.login);
      });
    });
    if (!missing.length) {
      if (typeof onDone === 'function') onDone(0);
      return;
    }
    var namesPreview = missing.map(function (p) { return (p.isKids ? '🧸 ' : '👤 ') + p.name; }).join(', ');
    var items = [
      { title: '✅ Добавить все (' + missing.length + ')', subtitle: namesPreview, act: 'all' }
    ];
    if (missing.length > 1) {
      items.push({ title: '☑ Выбрать нужные вручную…', subtitle: 'Добавить только часть профилей на это устройство', act: 'pick' });
    }
    items.push({ title: 'Не сейчас', subtitle: 'Позже можно подтянуть в Настройки → Профили и синхронизация', act: 'skip' });

    Lampa.Select.show({
      title: 'Найдены связанные профили (' + missing.length + ')',
      _ru_custom_select: true,
      items: items,
      onSelect: function (a) {
        if (!a || a.act === 'skip') {
          if (typeof onDone === 'function') onDone(0);
          return;
        }
        if (a.act === 'all') {
          claimSelectedLinkedProfiles(adultAcc, missing, onDone);
          return;
        }
        if (a.act === 'pick') {
          var chosenMap = {};
          missing.forEach(function (p) { chosenMap[p.id] = true; });
          function openPickStep() {
            var pItems = missing.map(function (p) {
              var on = !!chosenMap[p.id];
              return {
                title: (on ? '☑ ' : '⬜ ') + (p.isKids ? '🧸 ' : '👤 ') + p.name,
                subtitle: p.isKids ? 'Детский профиль' : 'Взрослый профиль',
                toggleId: p.id
              };
            });
            var cnt = missing.filter(function (p) { return chosenMap[p.id]; }).length;
            pItems.push({ title: '✅ Добавить выбранные (' + cnt + ')', act: 'confirm' });
            Lampa.Select.show({
              title: 'Выберите профили для добавления',
              _ru_custom_select: true,
              items: pItems,
              onSelect: function (ch) {
                if (!ch) return;
                if (ch.toggleId) {
                  chosenMap[ch.toggleId] = !chosenMap[ch.toggleId];
                  setTimeout(openPickStep, 40);
                  return;
                }
                if (ch.act === 'confirm') {
                  var sel = missing.filter(function (p) { return chosenMap[p.id]; });
                  claimSelectedLinkedProfiles(adultAcc, sel, onDone);
                }
              },
              onBack: function () { if (typeof onDone === 'function') onDone(0); else backToController('content'); }
            });
          }
          openPickStep();
        }
      },
      onBack: function () { if (typeof onDone === 'function') onDone(0); else backToController('content'); }
    });
  }

  function openLinkedProfilesSettingsMenu(acc) {
    var targetAcc = acc || (typeof getActiveAccount === 'function' ? getActiveAccount() : null);
    if (!targetAcc) return;
    if (targetAcc.isKids) {
      noty('Связанные профили доступны только для взрослых аккаунтов');
      return;
    }
    var srv = getEffectiveServerUrl(targetAcc);
    var tok = String((targetAcc.token || targetAcc.key) || '').trim();
    if (!srv || !tok) {
      noty('Сначала войдите в сетевой аккаунт');
      return;
    }
    noty('Проверяю связанные профили на сервере…');
    httpJsonRequest('GET', srv + '/api/family/linked-profiles', tok, null, 7000, function (err, status, data) {
      if (err || status !== 200 || !data || !data.ok) {
        noty('Не удалось получить список (обновите сервер до v8.6)');
        return;
      }
      var profs = Array.isArray(data.profiles) ? data.profiles : [];
      if (!profs.length) {
        noty('На сервере пока нет связанных профилей для «' + targetAcc.name + '»');
        return;
      }
      var items = [
        { title: '⬇ Подтянуть недостающие профили на это устройство', subtitle: 'Добавить профили с других ваших устройств без ввода ключей', act: 'pull' }
      ];
      profs.forEach(function (p) {
        items.push({
          title: '✕ Отвязать: ' + (p.isKids ? '🧸 ' : '👤 ') + p.name,
          subtitle: 'Больше не предлагать этот профиль при входе на новых устройствах',
          act: 'unlink',
          uid: p.id,
          uname: p.name
        });
      });
      Lampa.Select.show({
        title: 'Связанные профили (' + profs.length + ')',
        _ru_custom_select: true,
        items: items,
        onSelect: function (ch) {
          if (!ch) return;
          if (ch.act === 'pull') {
            promptClaimLinkedProfiles(targetAcc, profs);
          } else if (ch.act === 'unlink' && ch.uid) {
            httpJsonRequest('POST', srv + '/api/family/unlink-profile', tok, { userId: ch.uid }, 6000, function (e2, st2, d2) {
              if (!e2 && st2 === 200 && d2 && d2.ok) {
                noty('Отвязано: ' + ch.uname);
              } else {
                noty('Ошибка отвязки');
              }
            });
          }
        },
        onBack: function () { backToController('content'); }
      });
    });
  }

  // --- Мультиустройства (Гибрид В): профиль качества устройства + мост таймкодов ---
  function getDeviceQualityTierKey() {
    try {
      var cfg = typeof getBestTorrentConfig === 'function' ? getBestTorrentConfig() : { resolution: '1080', dvMode: 'exclude' };
      var res = String(cfg.resolution || '1080');
      var dv = (res === '2160' && cfg.dvMode === 'prefer') ? 'dv' : 'nodv';
      return res + '_' + dv;
    } catch (e) {
      return '1080_nodv';
    }
  }

  function getLocalDeviceTorrentsStorageKey() {
    var acc = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
    return PLUGIN_ID + '_dev_torrents_' + (acc ? acc.id : 'default');
  }

  function getLocalDeviceTorrentsMap() {
    try {
      var raw = Lampa.Storage.get(getLocalDeviceTorrentsStorageKey(), null);
      return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    } catch (e) {
      return {};
    }
  }

  function saveLocalDeviceTorrentsMap(map) {
    try {
      var keys = Object.keys(map || {});
      if (keys.length > 120) {
        keys.sort(function (a, b) {
          return Number((map[b] && map[b]._ts) || 0) - Number((map[a] && map[a]._ts) || 0);
        });
        var trimmed = {};
        for (var i = 0; i < 100; i++) trimmed[keys[i]] = map[keys[i]];
        map = trimmed;
      }
      Lampa.Storage.set(getLocalDeviceTorrentsStorageKey(), map);
    } catch (e) {}
  }

  function torrentMatchesDeviceTier(torrent) {
    if (!torrent || typeof torrent !== 'object') return false;
    try {
      var cfg = typeof getBestTorrentConfig === 'function' ? getBestTorrentConfig() : null;
      if (!cfg) return true;
      var meta = typeof parseTorrentMeta === 'function' ? parseTorrentMeta(torrent) : null;
      if (!meta) return true;
      var wantRes = Number(cfg.resolution || 1080) || 1080;
      if (wantRes === 720 && meta.res >= 1080) return false;
      if (wantRes === 1080 && meta.res >= 2160) return false;
      if (cfg.dvMode === 'exclude' && meta.isDV) return false;
      if (isBadDvHash(extractTorrentInfoHash(torrent.Hash || torrent.MagnetUri || torrent.Link || ''))) return false;
      return true;
    } catch (e) {
      return true;
    }
  }

  function getEffectiveTorrentForCard(card) {
    if (!card || typeof card !== 'object') return null;
    var ck = typeof getCardKey === 'function' ? getCardKey(card) : '';
    var tier = getDeviceQualityTierKey();

    // 1. Локальная раздача именно этого устройства
    if (ck) {
      var devMap = getLocalDeviceTorrentsMap();
      if (devMap[ck] && devMap[ck].torrent) {
        var dt = devMap[ck].torrent;
        if (!isBadDvHash(extractTorrentInfoHash(dt.Hash || dt.MagnetUri || dt.Link || ''))) {
          return dt;
        }
      }
    }

    // 2. Облачная раздача для нашего тира качества (например, 2160_nodv для двух 4K ТВ)
    if (card._ru_torrents_by_tier && typeof card._ru_torrents_by_tier === 'object' && card._ru_torrents_by_tier[tier]) {
      var tt = card._ru_torrents_by_tier[tier];
      if (!isBadDvHash(extractTorrentInfoHash(tt.Hash || tt.MagnetUri || tt.Link || ''))) {
        return tt;
      }
    }

    // 3. Fallback на классическое поле _ru_torrent, ТОЛЬКО если оно совместимо с пресетом этого устройства
    if (card._ru_torrent && torrentMatchesDeviceTier(card._ru_torrent)) {
      return card._ru_torrent;
    }

    return null;
  }

  function saveDeviceTorrentForCard(card, torrent) {
    if (!card || !torrent) return;
    var clean = typeof compactTorrent === 'function' ? compactTorrent(torrent) : torrent;
    if (!clean) return;
    var ck = typeof getCardKey === 'function' ? getCardKey(card) : '';
    var tier = getDeviceQualityTierKey();

    if (ck) {
      var devMap = getLocalDeviceTorrentsMap();
      devMap[ck] = { torrent: clean, tier: tier, _ts: Date.now() };
      saveLocalDeviceTorrentsMap(devMap);
    }

    if (!card._ru_torrents_by_tier || typeof card._ru_torrents_by_tier !== 'object') {
      card._ru_torrents_by_tier = {};
    }
    card._ru_torrents_by_tier[tier] = clean;
    card._ru_torrent = clean;
  }

  // --- Мост таймкодов (card_progress) между разными раздачами (720p ↔ 1080p ↔ 4K) ---
  function getCardProgressStorageKey() {
    var acc = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
    return PLUGIN_ID + '_card_progress_' + (acc ? acc.id : 'default');
  }

  function getCardProgressMap() {
    try {
      var raw = Lampa.Storage.get(getCardProgressStorageKey(), null);
      return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    } catch (e) {
      return {};
    }
  }

  function saveCardProgressMap(map) {
    try {
      Lampa.Storage.set(getCardProgressStorageKey(), map || {});
    } catch (e) {}
  }

  function mergeCardProgressMaps(localMap, remoteMap) {
    var out = {};
    function ingest(src) {
      if (!src || typeof src !== 'object') return;
      for (var k in src) {
        if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
        var v = src[k];
        if (!v || typeof v !== 'object') continue;
        var ts = Number(v.updatedAt || 0) || 0;
        var pct = Number(v.percent || 0) || 0;
        if (!out[k] || ts > Number(out[k].updatedAt || 0) || (ts === Number(out[k].updatedAt || 0) && pct > Number(out[k].percent || 0))) {
          out[k] = {
            time: Math.max(0, Number(v.time) || 0),
            duration: Math.max(0, Number(v.duration) || 0),
            percent: Math.max(0, Math.min(100, pct)),
            season: Number(v.season || 0) || 0,
            episode: Number(v.episode || 0) || 0,
            updatedAt: ts || Date.now()
          };
        }
      }
    }
    ingest(localMap);
    ingest(remoteMap);
    return out;
  }

  function makeCardProgressKey(card, season, episode) {
    if (!card || !card.id) return '';
    var isTv = !!(card.first_air_date || card.number_of_seasons || card.name && !card.title);
    if (isTv && Number(season) > 0 && Number(episode) > 0) {
      return 't:' + card.id + ':s' + Number(season) + 'e' + Number(episode);
    }
    return (isTv ? 't:' : 'm:') + card.id;
  }

  function recordCardProgressBridge(card, time, duration, season, episode) {
    try {
      var key = makeCardProgressKey(card, season, episode);
      if (!key) return;
      var t = Math.max(0, Number(time) || 0);
      var d = Math.max(0, Number(duration) || 0);
      var pct = d > 0 ? Math.round((t / d) * 1000) / 10 : 0;
      if (t < 5 && pct < 1) return;
      var map = getCardProgressMap();
      map[key] = {
        time: Math.round(t),
        duration: Math.round(d),
        percent: pct,
        season: Number(season || 0) || 0,
        episode: Number(episode || 0) || 0,
        updatedAt: Date.now()
      };
      saveCardProgressMap(map);
    } catch (e) {}
  }

  function applyCardProgressBridgeBeforePlay(card, torrent, season, episode) {
    try {
      if (!card || !torrent || !window.Lampa || !Lampa.Timeline) return false;
      var key = makeCardProgressKey(card, season, episode);
      if (!key) return false;
      var map = getCardProgressMap();
      var rec = map[key];
      if (!rec || rec.time < 10) return false;
      var title = torrent.Title || card.title || card.name || '';
      var hashStr = (typeof Lampa.Utils === 'object' && typeof Lampa.Utils.hash === 'function')
        ? Lampa.Utils.hash(title)
        : '';
      if (!hashStr) return false;
      var fv = Lampa.Storage.get('file_view', {}) || {};
      var cur = fv[hashStr];
      if (!cur || Number(cur.time || 0) < rec.time - 15) {
        fv[hashStr] = {
          time: rec.time,
          duration: rec.duration || (cur && cur.duration) || 0,
          percent: rec.percent || 0
        };
        Lampa.Storage.set('file_view', fv);
        return true;
      }
    } catch (e) {}
    return false;
  }

  // --- Слой 3 защиты от скрытого Dolby Vision: локальный чёрный список раздач ---
  function getBadDvHashes() {
    try {
      var arr = Lampa.Storage.get(PLUGIN_ID + '_bad_dv_hashes', []);
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function isBadDvHash(hash) {
    var h = String(hash || '').trim().toLowerCase();
    if (!h) return false;
    return getBadDvHashes().indexOf(h) !== -1;
  }

  function addBadDvHash(hash) {
    var h = String(hash || '').trim().toLowerCase();
    if (!h) return;
    var arr = getBadDvHashes();
    if (arr.indexOf(h) === -1) {
      arr.unshift(h);
      if (arr.length > 200) arr = arr.slice(0, 200);
      try { Lampa.Storage.set(PLUGIN_ID + '_bad_dv_hashes', arr); } catch (e) {}
    }
  }

  function replaceBadDvTorrentForCard(card) {
    if (!card) return;
    var cur = getEffectiveTorrentForCard(card) || card._ru_torrent;
    if (cur) {
      var h = extractTorrentInfoHash(cur.Hash || cur.MagnetUri || cur.Link || '');
      if (h) addBadDvHash(h);
    }
    var ck = typeof getCardKey === 'function' ? getCardKey(card) : '';
    var tier = getDeviceQualityTierKey();
    if (ck) {
      var devMap = getLocalDeviceTorrentsMap();
      delete devMap[ck];
      saveLocalDeviceTorrentsMap(devMap);
    }
    if (card._ru_torrents_by_tier && card._ru_torrents_by_tier[tier]) {
      delete card._ru_torrents_by_tier[tier];
    }
    noty('⚠ Раздача помечена как несовместимый DV — ищем замену...');
    if (typeof launchBestTorrentFlow === 'function') {
      launchBestTorrentFlow(card, 'watch');
    } else if (typeof openCardFullForced === 'function') {
      openCardFullForced(card);
    }
  }

  // --- Вариант 1А: Быстрый мастер создания локального детского профиля (без сервера) ---
  function openCreateLocalKidsWizard(onCreated) {
    promptTextValue('Имя ребёнка (название профиля)', '', function (name) {
      if (!name) return;
      Lampa.Select.show({
        title: 'Возрастная группа для «' + name + '»',
        _ru_custom_select: true,
        items: [
          { title: '👶 Малыши (0–6 лет)', subtitle: 'Только мультфильмы, мультсериалы и советские мультики', val: '0_6' },
          { title: '🎒 Школьники (7–12 лет)', subtitle: 'Мультфильмы + семейное кино, сказки и доброе аниме', val: '7_12' }
        ],
        onSelect: function (ageSel) {
          if (!ageSel) return;
          Lampa.Select.show({
            title: 'Выберите анимированного питомца',
            _ru_custom_select: true,
            items: KIDS_AVATARS.map(function (av) { return { title: av.emoji + ' ' + av.name, val: av.id }; }),
            onSelect: function (avSel) {
              if (!avSel) return;
              Lampa.Select.show({
                title: 'Выберите цвет питомца',
                _ru_custom_select: true,
                items: KIDS_COLORS.map(function (cl) { return { title: cl.name, val: cl.hex }; }),
                onSelect: function (colSel) {
                  if (!colSel) return;
                  var list = getAccountsList();
                  var newAcc = {
                    id: 'acc_' + Date.now(),
                    name: name,
                    server: '',
                    key: '',
                    color: colSel.val,
                    isKids: true,
                    kidsAge: ageSel.val,
                    kidsAvatar: avSel.val,
                    kidsColor: colSel.val,
                    pinHash: '',
                    lastSyncAt: 0,
                    lastSyncStatus: 'local',
                    dirty: false
                  };
                  list.push(newAcc);
                  saveAccountsList(list);
                  switchAccount(newAcc.id, { force: true, skipPinCheck: true });
                  noty('🧸 Детский профиль «' + name + '» создан!');
                  maybeOfferAdultPinSetup(function () {
                    if (typeof onCreated === 'function') onCreated(newAcc);
                  });
                },
                onBack: function () { backToController('content'); }
              });
            },
            onBack: function () { backToController('content'); }
          });
        },
        onBack: function () { backToController('content'); }
      });
    });
  }

  // --- Вариант 2А: Локальные рекомендации между профилями на одном устройстве (гибрид с сервером) ---
  var LOCAL_RECS_STORAGE_KEY = PLUGIN_ID + '_local_recs_v1';

  function getLocalRecsStore() {
    try {
      var raw = Lampa.Storage.get(LOCAL_RECS_STORAGE_KEY, []);
      if (typeof raw === 'string') raw = JSON.parse(raw);
      return Array.isArray(raw) ? raw : [];
    } catch (e) {
      return [];
    }
  }

  function saveLocalRecsStore(arr) {
    try {
      var clean = Array.isArray(arr) ? arr.slice(0, 80) : [];
      Lampa.Storage.set(LOCAL_RECS_STORAGE_KEY, clean);
    } catch (e) {}
  }

  function getLocalRecTargets(activeAcc, serverFriends) {
    var list = typeof getAccountsList === 'function' ? getAccountsList() : [];
    var me = activeAcc || (typeof getActiveAccount === 'function' ? getActiveAccount() : null);
    var srvByLogin = {};
    var srvById = {};
    (serverFriends || []).forEach(function (f) {
      if (f && f.login) srvByLogin[String(f.login).toLowerCase()] = true;
      if (f && f.id) srvById[String(f.id)] = true;
    });
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (!a || (me && a.id === me.id)) continue;
      if (a.userId && srvById[String(a.userId)]) continue;
      if (a.login && srvByLogin[String(a.login).toLowerCase()]) continue;
      out.push(a);
    }
    return out;
  }

  function sendLocalRecToAccount(toAccId, card, tag, note) {
    if (!toAccId || !card) return false;
    var me = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
    var list = typeof getAccountsList === 'function' ? getAccountsList() : [];
    var target = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === toAccId) { target = list[i]; break; }
    }
    if (!target) return false;
    var ck = typeof getCardKey === 'function' ? getCardKey(card) : '';
    var compact = typeof compactCard === 'function' ? compactCard(card, null, false) : card;
    if (!ck || !compact) return false;

    var arr = getLocalRecsStore();
    var rec = {
      id: 'lrec_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      cardKey: ck,
      card: compact,
      title: getCardTitle(compact),
      fromAccId: me ? me.id : 'local',
      fromName: me ? me.name : 'Семья',
      toAccId: target.id,
      toName: target.name || 'Профиль',
      tag: String(tag || ''),
      note: String(note || '').slice(0, 140),
      status: 'new',
      createdAt: Date.now()
    };
    arr.unshift(rec);
    saveLocalRecsStore(arr);
    return true;
  }

  function getLocalRecEntriesForActive() {
    var me = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
    if (!me) return [];
    var arr = getLocalRecsStore();
    var byKey = {};
    var order = [];
    for (var i = 0; i < arr.length; i++) {
      var r = arr[i];
      if (!r || r.toAccId !== me.id) continue;
      if (r.status !== 'new' && r.status !== 'saved') continue;
      if (!byKey[r.cardKey]) {
        byKey[r.cardKey] = {
          cardKey: r.cardKey,
          card: r.card,
          hasNew: r.status === 'new',
          isLocal: true,
          recommenders: []
        };
        order.push(r.cardKey);
      } else if (r.status === 'new') {
        byKey[r.cardKey].hasNew = true;
      }
      byKey[r.cardKey].recommenders.push({
        userId: 'local_' + r.fromAccId,
        name: r.fromName || 'Семья',
        tag: r.tag || '',
        note: r.note || '',
        isLocal: true
      });
    }
    return order.map(function (k) { return byKey[k]; });
  }

  function getLocalRecsUnreadForActive() {
    return getLocalRecEntriesForActive().filter(function (e) { return e && e.hasNew; });
  }

  function getLocalRecsSentByActive() {
    var me = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
    if (!me) return [];
    var arr = getLocalRecsStore();
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var r = arr[i];
      if (!r || r.fromAccId !== me.id) continue;
      out.push({
        title: r.title || (r.card && (r.card.title || r.card.name)) || 'Фильм',
        to: { name: (r.toName || 'Профиль') + ' (📱)' },
        status: r.status || 'new',
        isLocal: true
      });
    }
    return out;
  }

  function consumeLocalRecForActive(cardKey, action) {
    if (!cardKey) return false;
    var me = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
    if (!me) return false;
    var arr = getLocalRecsStore();
    var changed = false;
    var nextStatus = action === 'save' ? 'saved' : (action === 'removed' ? 'removed' : (action || 'dismissed'));
    for (var i = 0; i < arr.length; i++) {
      var r = arr[i];
      if (r && r.toAccId === me.id && r.cardKey === cardKey && (r.status === 'new' || r.status === 'saved')) {
        r.status = nextStatus;
        changed = true;
      }
    }
    if (changed) saveLocalRecsStore(arr);
    return changed;
  }

  // --- Вариант 1А: Мастер первого входа и добавления нового пользователя ---
  function shouldRunFirstOnboarding() {
    try {
      if (getBool('onboarded', false)) return false;
      var accs = typeof getAccountsList === 'function' ? getAccountsList() : [];
      if (accs.length > 1) return false;
      if (accs.length === 1 && (accs[0].key || accs[0].token || accs[0].isKids)) return false;
      if (getWatchingList().length || getFavoritesList().length || getWatchedList().length) return false;
      return true;
    } catch (e) {
      return false;
    }
  }

  function markOnboarded() {
    try { setBool('onboarded', true); } catch (e) {}
  }

  function openOnboardingAdvancedMenu(onBack) {
    if (!window.Lampa || !Lampa.Select) { if (onBack) onBack(); return; }
    var curPreset = typeof getStr === 'function' ? getStr('best_torrent_preset', 'fullhd') : 'fullhd';
    var presetName = 'FullHD 1080p (без DV)';
    if (typeof BEST_TORRENT_PRESETS !== 'undefined' && Array.isArray(BEST_TORRENT_PRESETS)) {
      for (var i = 0; i < BEST_TORRENT_PRESETS.length; i++) {
        if (BEST_TORRENT_PRESETS[i].id === curPreset) { presetName = BEST_TORRENT_PRESETS[i].name; break; }
      }
    }
    var acc = typeof getActiveAccount === 'function' ? getActiveAccount() : null;
    var hasPin = isAccountProtectedByPin(acc);
    var liteOn = getBool('lite_mode', false);
    var askOn = getBool('sync_ask_account', true);

    Lampa.Select.show({
      title: '⚙️ Дополнительно',
      _ru_custom_select: true,
      items: [
        { title: '🎯 Лучший выбор торрентов: ' + presetName, subtitle: 'По умолчанию — наш FullHD (1080p, без DV)', act: 'preset' },
        { title: hasPin ? '🔒 Изменить PIN-код взрослого' : '🔒 Задать 4-значный PIN-код', subtitle: 'Защита взрослого профиля и настроек', act: 'pin' },
        { title: '👥 Спрашивать профиль при запуске: ' + (askOn ? 'ВКЛ' : 'ВЫКЛ'), subtitle: 'Выключите, если второй или детский профиль нужен только иногда', act: 'ask_profile' },
        { title: '⚡ Облегчённый режим: ' + (liteOn ? 'ВКЛ' : 'ВЫКЛ'), subtitle: 'Меньше эффектов — быстрее на слабых ТВ-приставках', act: 'lite' },
        { title: '← Назад к выбору стартового экрана', act: 'back' }
      ],
      onSelect: function (sel) {
        if (!sel || sel.act === 'back') { if (onBack) onBack(); return; }
        if (sel.act === 'preset' && typeof BEST_TORRENT_PRESETS !== 'undefined') {
          Lampa.Select.show({
            title: 'Выберите пресет качества торрентов',
            _ru_custom_select: true,
            items: BEST_TORRENT_PRESETS.map(function (p) {
              return { title: p.name, subtitle: p.desc, pid: p.id, selected: p.id === curPreset };
            }),
            onSelect: function (ps) {
              if (ps && ps.pid && typeof applyBestTorrentPreset === 'function') {
                applyBestTorrentPreset(ps.pid);
                noty('Выбран пресет: ' + ps.title);
              }
              openOnboardingAdvancedMenu(onBack);
            },
            onBack: function () { openOnboardingAdvancedMenu(onBack); }
          });
        } else if (sel.act === 'pin' && acc) {
          openPinPadModal({
            mode: 'set',
            title: 'Задайте 4-значный PIN-код',
            subtitle: 'Для профиля «' + acc.name + '»',
            onSuccess: function (pin) {
              var h = hashPinForAccount(pin, 's' + Date.now().toString(36));
              updateAccountRecord(acc.id, { pinHash: h });
              pushProfileMetaToServer(getActiveAccount(), { pinHash: h });
              noty('🔒 PIN-код сохранён');
              openOnboardingAdvancedMenu(onBack);
            },
            onCancel: function () { openOnboardingAdvancedMenu(onBack); }
          });
        } else if (sel.act === 'ask_profile') {
          setBool('sync_ask_account', !askOn);
          noty('Выбор профиля при запуске: ' + (!askOn ? 'ВКЛ' : 'ВЫКЛ'));
          openOnboardingAdvancedMenu(onBack);
        } else if (sel.act === 'lite') {
          setBool('lite_mode', !liteOn);
          if (typeof applyLiteModeClass === 'function') applyLiteModeClass();
          openOnboardingAdvancedMenu(onBack);
        }
      },
      onBack: function () { if (onBack) onBack(); }
    });
  }

  function openOnboardingStartScreenStep(opts) {
    opts = opts || {};
    if (!window.Lampa || !Lampa.Select) {
      markOnboarded();
      if (opts.onComplete) opts.onComplete();
      return;
    }
    var curStart = typeof getStartMode === 'function' ? getStartMode() : 'ru';
    Lampa.Select.show({
      title: 'Шаг 2: Что открывать при запуске?',
      _ru_custom_select: true,
      items: [
        { title: '🎬 Моя комбинация', subtitle: 'Все лучшие подборки фильмов и сериалов на одном экране', mode: 'combo', selected: curStart === 'combo' },
        { title: '🇷🇺 Наше кино', subtitle: 'Российские новинки, сериалы и классика', mode: 'ru', selected: curStart === 'ru' },
        { title: '🌍 Мировое кино', subtitle: 'Зарубежные фильмы, сериалы и хиты', mode: 'world', selected: curStart === 'world' },
        { title: '❓ Спрашивать каждый раз', subtitle: 'Показывать выбор раздела при запуске Лампы', mode: 'ask', selected: curStart === 'ask' },
        { title: '⚙️ Дополнительно (торренты, PIN, ТВ)', subtitle: 'Качество торрентов (FullHD), PIN-код и производительность', act: 'advanced' }
      ],
      onSelect: function (sel) {
        if (!sel) return;
        if (sel.act === 'advanced') {
          openOnboardingAdvancedMenu(function () { openOnboardingStartScreenStep(opts); });
          return;
        }
        if (sel.mode) {
          try { Lampa.Storage.set(PLUGIN_ID + '_start_mode', sel.mode); if (typeof markSettingsUpdated === 'function') markSettingsUpdated(); if ((typeof isLocalHomePerDevice !== 'function' || !isLocalHomePerDevice()) && typeof scheduleSyncPush === 'function') scheduleSyncPush('start_mode', 1200); } catch (eSm) {}
          markOnboarded();
          var targetMode = sel.mode === 'ask' ? 'ru' : sel.mode;
          currentMode = targetMode;
          noty('✅ Настройка завершена! Приятного просмотра');
          if (typeof reloadMain === 'function') reloadMain(targetMode, false);
          if (opts.onComplete) opts.onComplete();
        }
      },
      onBack: function () {
        // Не помечаем onboarded при случайном прерывании/закрытии на старте ТВ —
        // для осознанного отказа есть пункт «Пропустить настройку».
        backToController('content');
        if (opts.onComplete) opts.onComplete();
      }
    });
  }

  function openOnboardingWizard(opts) {
    opts = opts || {};
    var isAddUser = opts.mode === 'add_user';
    if (!window.Lampa || !Lampa.Select) {
      markOnboarded();
      if (opts.onComplete) opts.onComplete();
      return;
    }

    function createLocalAdultAndContinue(name, afterCreate) {
      if (isAddUser) {
        var list = getAccountsList();
        var col = ACCOUNT_COLORS[list.length % ACCOUNT_COLORS.length].hex;
        var newAcc = {
          id: 'acc_' + Date.now(),
          name: name || 'Профиль',
          server: '',
          key: '',
          color: col,
          isKids: false,
          lastSyncAt: 0,
          lastSyncStatus: 'local',
          dirty: false
        };
        list.push(newAcc);
        saveAccountsList(list);
        switchAccount(newAcc.id, { force: true, skipPinCheck: true, skipReload: true });
        if (afterCreate) afterCreate(newAcc);
      } else {
        var cur = getActiveAccount();
        if (cur && name) updateAccountRecord(cur.id, { name: name });
        updateHeaderAccountIcon();
        if (afterCreate) afterCreate(getActiveAccount());
      }
    }

    Lampa.Select.show({
      title: isAddUser ? 'Новый профиль: Шаг 1 — Тип аккаунта' : 'Добро пожаловать в Торшер! Шаг 1 — Профиль',
      _ru_custom_select: true,
      items: [
        { title: '🚀 Локальный взрослый профиль', subtitle: isAddUser ? 'Создать новый автономный профиль (имя, цвет, PIN)' : 'Быстрый старт без сервера и лишних настроек', act: 'local_adult' },
        { title: '📺 Войти по 6-значному ТВ-коду', subtitle: 'Быстрый вход на телевизоре по коду с телефона или админки', act: 'tv_code' },
        { title: '🔑 Сетевой профиль (вход по ключу)', subtitle: 'Ввести ключ TR-XXXX-XXXX — подтянет списки, друзей и настройки', act: 'server_key' },
        { title: '👨‍👩‍👧 Семья (Взрослый с PIN + Детский)', subtitle: 'Защитим взрослый профиль PIN-кодом и добавим ребёнка', act: 'family' },
        { title: '🧸 Детский профиль (локально, без сервера)', subtitle: 'Детский главный экран, анимированный питомец, без лишних кнопок', act: 'local_kids' },
        { title: 'Пропустить настройку', subtitle: 'Оставить стандартные параметры (мастер всегда доступен в Настройках)', act: 'skip' }
      ],
      onSelect: function (sel) {
        if (!sel) return;
        if (sel.act === 'skip') {
          markOnboarded();
          backToController('content');
          if (opts.onComplete) opts.onComplete();
          return;
        }
        if (sel.act === 'tv_code') {
          markOnboarded();
          setTimeout(function () {
            if (isAddUser) {
              createLocalAdultAndContinue('Сетевой профиль', function (acc) {
                if (typeof openTvCodeLoginFlow === 'function') openTvCodeLoginFlow(acc, opts.onComplete);
              });
            } else if (typeof openTvCodeLoginFlow === 'function') {
              openTvCodeLoginFlow(getActiveAccount(), opts.onComplete);
            }
          }, 160);
          return;
        }
        if (sel.act === 'local_adult') {
          if (isAddUser) {
            promptTextValue('Имя нового профиля', '', function (name) {
              if (!name) return;
              createLocalAdultAndContinue(name, function (newAcc) {
                setTimeout(function () {
                  var colItems = ACCOUNT_COLORS.map(function (c) {
                    return { title: c.name, hex: c.hex, selected: c.hex === newAcc.color };
                  });
                  Lampa.Select.show({
                    title: 'Шаг 2: Цвет иконки для «' + newAcc.name + '»',
                    _ru_custom_select: true,
                    items: colItems,
                    onSelect: function (cSel) {
                      if (cSel && cSel.hex) {
                        updateAccountRecord(newAcc.id, { color: cSel.hex });
                        updateHeaderAccountIcon();
                      }
                      setTimeout(function () {
                        Lampa.Select.show({
                          title: 'Шаг 3: Защитить профиль PIN-кодом?',
                          _ru_custom_select: true,
                          items: [
                            { title: '🔓 Без PIN-кода', subtitle: 'Быстрый вход без ввода цифр', pin: false },
                            { title: '🔒 Задать 4-значный PIN-код', subtitle: 'Защита взрослого профиля от детей', pin: true }
                          ],
                          onSelect: function (pSel) {
                            if (pSel && pSel.pin) {
                              setTimeout(function () {
                                openPinPadModal({
                                  mode: 'set',
                                  title: 'Задайте 4-значный PIN-код',
                                  subtitle: 'Для профиля «' + newAcc.name + '»',
                                  onSuccess: function (pin) {
                                    updateAccountRecord(newAcc.id, { pinHash: hashPinForAccount(pin, 's' + Date.now().toString(36)) });
                                    noty('🔒 PIN-код сохранён');
                                    setTimeout(function () { openOnboardingStartScreenStep(opts); }, 160);
                                  },
                                  onCancel: function () {
                                    setTimeout(function () { openOnboardingStartScreenStep(opts); }, 160);
                                  }
                                });
                              }, 160);
                            } else {
                              setTimeout(function () { openOnboardingStartScreenStep(opts); }, 160);
                            }
                          },
                          onBack: function () { setTimeout(function () { openOnboardingStartScreenStep(opts); }, 160); }
                        });
                      }, 160);
                    },
                    onBack: function () { setTimeout(function () { openOnboardingStartScreenStep(opts); }, 160); }
                  });
                }, 160);
              });
            });
          } else {
            setTimeout(function () { openOnboardingStartScreenStep(opts); }, 160);
          }
        } else if (sel.act === 'server_key') {
          markOnboarded();
          setTimeout(function () {
            if (isAddUser) {
              createLocalAdultAndContinue('Сетевой профиль', function (acc) {
                if (typeof openLoginByKeyFlow === 'function') openLoginByKeyFlow(acc);
              });
            } else if (typeof openLoginByKeyFlow === 'function') {
              openLoginByKeyFlow(getActiveAccount());
            }
          }, 160);
        } else if (sel.act === 'family') {
          promptTextValue('Имя взрослого профиля', isAddUser ? '' : (getActiveAccount().name || 'Родитель'), function (adultName) {
            createLocalAdultAndContinue(adultName || 'Родитель', function (adultAcc) {
              openPinPadModal({
                mode: 'set',
                title: 'Задайте 4-значный PIN-код для взрослого',
                subtitle: 'Ребёнок не сможет войти без PIN',
                onSuccess: function (pin) {
                  var h = hashPinForAccount(pin, 's' + Date.now().toString(36));
                  updateAccountRecord(adultAcc.id, { pinHash: h });
                  noty('🔒 PIN-код сохранён! Теперь создадим детский профиль');
                  openCreateLocalKidsWizard(function () {
                    // Возвращаемся на взрослого для выбора стартового экрана
                    switchAccount(adultAcc.id, { force: true, skipPinCheck: true, skipReload: true });
                    openOnboardingStartScreenStep(opts);
                  });
                },
                onCancel: function () {
                  openCreateLocalKidsWizard(function () {
                    switchAccount(adultAcc.id, { force: true, skipPinCheck: true, skipReload: true });
                    openOnboardingStartScreenStep(opts);
                  });
                }
              });
            });
          });
        } else if (sel.act === 'local_kids') {
          markOnboarded();
          openCreateLocalKidsWizard(function () {
            if (opts.onComplete) opts.onComplete();
          });
        }
      },
      onBack: function () {
        markOnboarded();
        backToController('content');
        if (opts.onComplete) opts.onComplete();
      }
    });
  }

  // --- v0.99.21: Кнопка «👥 Сменить пользователя» в диалоге выхода из Lampa ---
  function isExitDialogContext(titleStr, bodyStr, listArr) {
    var combined = (String(titleStr || '') + ' ' + String(bodyStr || '')).toLowerCase();
    if (/торшер|удалить|сброс|очистить|парол|пин|pin|ключ|синхрониз|бэкап/i.test(combined)) return false;
    if (/выход|выйти|действительно\s+хотите\s+выйти|закрыть\s+(приложени|ламп|lampa)|exit\s*(app|lampa)?|quit\s*(app)?|close\s+app|are\s+you\s+sure.*exit/i.test(combined)) return true;
    if (Array.isArray(listArr) && listArr.length) {
      var hasExitWord = false;
      var hasYesNo = 0;
      for (var i = 0; i < listArr.length; i++) {
        var it = listArr[i];
        var txt = String((it && (it.name || it.title)) || '').toLowerCase().trim();
        if (/^(выйти|выход|закрыть|exit|quit)$/.test(txt) || /выйти из|выход из/.test(txt)) hasExitWord = true;
        if (/^(да|нет|yes|no|отмена|cancel)$/.test(txt)) hasYesNo++;
      }
      if (hasExitWord) return true;
      if (hasYesNo >= 2 && /приложени|ламп|lampa|закры|выйт/i.test(combined)) return true;
    }
    return false;
  }

  function getExitProfileActionSpec() {
    var accs = typeof getAccountsList === 'function' ? getAccountsList() : [];
    if (accs.length >= 2) {
      return {
        label: '👥 Сменить пользователя',
        subtitle: 'Переключиться на другой профиль',
        run: function () {
          if (typeof openProfilePickerOverlay === 'function') openProfilePickerOverlay(null, { force: true });
        }
      };
    }
    return {
      label: '➕ Добавить профиль',
      subtitle: 'Создать новый или детский профиль',
      run: function () {
        if (typeof openOnboardingWizard === 'function') {
          openOnboardingWizard({ mode: 'add_user' });
        } else if (typeof openAddAccountFlow === 'function') {
          openAddAccountFlow();
        }
      }
    };
  }

  function installExitModalProfileSwitcher() {
    try {
      if (window.__ru_exit_modal_switcher_ver && window.__ru_exit_modal_switcher_ver >= PLUGIN_VER_NUM) return;
      window.__ru_exit_modal_switcher_ver = PLUGIN_VER_NUM;

      // 1) Перехват Lampa.Modal.open (основной диалог выхода Lampa на ТВ/Android/Web — Вариант 1Б)
      if (window.Lampa && Lampa.Modal && typeof Lampa.Modal.open === 'function' && !Lampa.Modal.open._ruExitSwitcherVer) {
        var origModalOpen = Lampa.Modal.open;
        var wrappedModalOpen = function (opts) {
          try {
            if (opts && typeof opts === 'object' && !opts._ru_custom_modal) {
              var bodyTxt = '';
              try {
                if (opts.html) {
                  bodyTxt = (typeof opts.html === 'string')
                    ? opts.html.replace(/<[^>]+>/g, ' ')
                    : (typeof opts.html.text === 'function' ? opts.html.text() : String(opts.html.textContent || ''));
                }
              } catch (eT) {}
              if (isExitDialogContext(opts.title, bodyTxt, opts.buttons)) {
                var btns = Array.isArray(opts.buttons) ? opts.buttons.slice() : [];
                var alreadyHas = btns.some(function (b) { return b && /сменить пользователя|добавить профиль/i.test(String(b.name || '')); });
                if (!alreadyHas && btns.length) {
                  var spec = getExitProfileActionSpec();
                  btns.push({
                    name: spec.label,
                    onSelect: function () {
                      try { if (Lampa.Modal && typeof Lampa.Modal.close === 'function') Lampa.Modal.close(); } catch (eC) {}
                      setTimeout(function () { spec.run(); }, 180);
                    }
                  });
                  opts = Object.assign({}, opts, { buttons: btns });
                }
              }
            }
          } catch (eEx) {}
          return origModalOpen.call(this, opts);
        };
        wrappedModalOpen._ruExitSwitcherVer = PLUGIN_VER_NUM;
        if (origModalOpen._ruStartGuardVer) wrappedModalOpen._ruStartGuardVer = origModalOpen._ruStartGuardVer;
        Lampa.Modal.open = wrappedModalOpen;
      }

      // 2) Перехват Lampa.Select.show (для сборок Android/Lampa, где выход оформлен через Select — Вариант 1Б)
      if (window.Lampa && Lampa.Select && typeof Lampa.Select.show === 'function' && !Lampa.Select.show._ruExitSwitcherVer) {
        var origSelectShow = Lampa.Select.show;
        var wrappedSelectShow = function (opts) {
          try {
            if (opts && typeof opts === 'object' && !opts._ru_custom_select && Array.isArray(opts.items)) {
              if (isExitDialogContext(opts.title, '', opts.items)) {
                var alreadyHas = opts.items.some(function (it) { return it && (it._ru_exit_switch || /сменить пользователя|добавить профиль/i.test(String(it.title || ''))); });
                if (!alreadyHas) {
                  var spec = getExitProfileActionSpec();
                  var nextItems = opts.items.slice();
                  nextItems.push({
                    title: spec.label,
                    subtitle: spec.subtitle,
                    _ru_exit_switch: true
                  });
                  var origOnSelect = opts.onSelect;
                  opts = Object.assign({}, opts, {
                    items: nextItems,
                    onSelect: function (item) {
                      if (item && item._ru_exit_switch) {
                        closeSelectOnly();
                        setTimeout(function () { spec.run(); }, 180);
                        return;
                      }
                      if (typeof origOnSelect === 'function') return origOnSelect.apply(this, arguments);
                    }
                  });
                }
              }
            }
          } catch (eSel) {}
          return origSelectShow.call(this, opts);
        };
        wrappedSelectShow._ruExitSwitcherVer = PLUGIN_VER_NUM;
        if (origSelectShow._ruGridMenuPatchedVer) wrappedSelectShow._ruGridMenuPatchedVer = origSelectShow._ruGridMenuPatchedVer;
        Lampa.Select.show = wrappedSelectShow;
      }
    } catch (eInst) {}
  }

  // Перехват пункта «Выход» в левом меню Lampa на Android TV (гарантирует выбор профиля даже если нативный APK обходит Lampa.Modal)
  function installLeftMenuExitInterceptor() {
    try {
      if (typeof window.$ !== 'function') return;
      var $menu = $('.menu__list');
      if (!$menu.length) return;
      $menu.find('.menu__item').each(function () {
        var $it = $(this);
        if ($it.attr('data-ru-exit-hooked')) return;
        var act = String($it.attr('data-action') || '').toLowerCase();
        var txt = String($it.text() || '').trim().toLowerCase();
        if (act === 'exit' || act === 'out' || /^(выход|выйти|exit|quit)$/.test(txt)) {
          $it.attr('data-ru-exit-hooked', '1');
          $it.on('hover:enter click', function (ev) {
            try {
              var accs = typeof getAccountsList === 'function' ? getAccountsList() : [];
              if (accs.length < 2 || !window.Lampa || !Lampa.Select) return;
              if (ev) {
                if (typeof ev.preventDefault === 'function') ev.preventDefault();
                if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
                if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
              }
              Lampa.Select.show({
                title: 'Выход из Lampa',
                _ru_custom_select: true,
                items: [
                  { title: '👥 Сменить пользователя', subtitle: 'Открыть экран выбора профиля «Кто смотрит?»', act: 'switch' },
                  { title: '🚪 Выйти из Lampa', subtitle: 'Закрыть приложение', act: 'exit' },
                  { title: 'Отмена', act: 'cancel' }
                ],
                onSelect: function (sel) {
                  if (!sel || sel.act === 'cancel') {
                    backToController('content');
                    return;
                  }
                  if (sel.act === 'switch') {
                    closeSelectOnly();
                    setTimeout(function () {
                      if (typeof openProfilePickerOverlay === 'function') openProfilePickerOverlay(null, { force: true });
                    }, 180);
                    return;
                  }
                  if (sel.act === 'exit') {
                    try {
                      if (window.Lampa && Lampa.Platform && typeof Lampa.Platform.is === 'function' && Lampa.Platform.is('android') && window.Android && typeof window.Android.exit === 'function') {
                        window.Android.exit();
                        return;
                      }
                      if (window.Lampa && Lampa.Activity && typeof Lampa.Activity.out === 'function') {
                        Lampa.Activity.out();
                      }
                      window.close();
                    } catch (eOut) {}
                  }
                },
                onBack: function () { backToController('content'); }
              });
            } catch (eH) {}
          });
        }
      });
    } catch (eLme) {}
  }

// === MODULE: 07_search_settings_init.js — Вкладка поиска «Торренты», настройки (декларативные хелперы) и init() ===
  function registerTorrentSearchTab() {
    try {
      if (!window.Lampa || !Lampa.Search || typeof Lampa.Search.addSource !== 'function') return;
      if (registerTorrentSearchTab._registered) return;
      registerTorrentSearchTab._registered = true;

      var torrentSearchXhr = null;
      var escSvg = escSvgText;
      var truncSvg = truncSvgText;

      function buildAllTorrentsPosterSvg(totalCount) {
        var cnt = Number(totalCount) || 0;
        var sub = cnt > 0 ? ('Найдено: ' + cnt) : 'Фильтры Lampa';
        var svg =
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300">' +
          '<rect width="200" height="300" fill="#151923"/>' +
          '<rect x="8" y="8" width="184" height="284" rx="14" fill="none" stroke="#facc15" stroke-opacity="0.55" stroke-width="2.5"/>' +
          '<rect x="8" y="8" width="184" height="34" rx="14" fill="#facc15" fill-opacity="0.14"/>' +
          '<text x="100" y="30" text-anchor="middle" fill="#facc15" font-family="sans-serif" font-size="13" font-weight="700">ПОЛНЫЙ СПИСОК</text>' +
          '<circle cx="92" cy="122" r="30" fill="none" stroke="#facc15" stroke-width="7"/>' +
          '<line x1="114" y1="144" x2="138" y2="168" stroke="#facc15" stroke-width="8" stroke-linecap="round"/>' +
          '<text x="100" y="216" text-anchor="middle" fill="#f8fafc" font-family="sans-serif" font-size="18" font-weight="800">ВСЕ ТОРРЕНТЫ</text>' +
          '<rect x="34" y="232" width="132" height="28" rx="14" fill="#facc15" fill-opacity="0.18"/>' +
          '<text x="100" y="251" text-anchor="middle" fill="#fde047" font-family="sans-serif" font-size="13" font-weight="700">' + escSvg(sub) + '</text>' +
          '</svg>';
        return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
      }

      function buildParserPickerPosterSvg(parserName, parserId) {
        var st = (typeof parserHealthMap === 'object' && parserHealthMap && parserId) ? parserHealthMap[parserId] : null;
        var dotColor = '#94a3b8';
        var stText = 'Выбрать сервер';
        if (st && st.status === 'ok') { dotColor = '#4ade80'; stText = 'Онлайн · ' + st.ms + ' мс'; }
        else if (st && st.status === 'slow') { dotColor = '#facc15'; stText = 'Медленно · ' + st.ms + ' мс'; }
        else if (st && st.status === 'fail') { dotColor = '#f87171'; stText = 'Недоступен'; }
        var svg =
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300">' +
          '<rect width="200" height="300" fill="#121a24"/>' +
          '<rect x="8" y="8" width="184" height="284" rx="14" fill="none" stroke="#38bdf8" stroke-opacity="0.55" stroke-width="2.5"/>' +
          '<rect x="8" y="8" width="184" height="34" rx="14" fill="#38bdf8" fill-opacity="0.14"/>' +
          '<text x="100" y="30" text-anchor="middle" fill="#38bdf8" font-family="sans-serif" font-size="13" font-weight="700">ИСТОЧНИК</text>' +
          '<path d="M108 76 L72 134 H100 L92 178 L128 118 H100 Z" fill="#38bdf8"/>' +
          '<text x="100" y="216" text-anchor="middle" fill="#f8fafc" font-family="sans-serif" font-size="18" font-weight="800">' + escSvg(truncSvg(parserName || 'Авто', 14)) + '</text>' +
          '<rect x="26" y="232" width="148" height="28" rx="14" fill="#0f172a" stroke="' + dotColor + '" stroke-opacity="0.45" stroke-width="1.2"/>' +
          '<circle cx="44" cy="246" r="5" fill="' + dotColor + '"/>' +
          '<text x="106" y="251" text-anchor="middle" fill="#e2e8f0" font-family="sans-serif" font-size="12" font-weight="700">' + escSvg(truncSvg(stText, 18)) + '</text>' +
          '</svg>';
        return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
      }

      function applyTorrentSearchBgPostersInDom() {
        try {
          if (typeof window.$ !== 'function') return;
          $('.card').each(function () {
            var el = this;
            var d = el.card_data || $(el).data('item');
            if (!d || !d._ru_bg_poster) return;
            var $v = $(el).find('.card__view').first();
            if (!$v.length) return;
            if ($v.attr('data-ru-bg-poster') !== d._ru_bg_poster) {
              $v.attr('data-ru-bg-poster', d._ru_bg_poster);
              $v.addClass('ru-tor-has-bg');
              $v.css('background-image', 'url("' + d._ru_bg_poster + '")');
            }
          });
        } catch (e) {}
      }

      function makeSearchTorrentCard(t, idx, presetInfo, q) {
        var rawTitle = String(t.Title || t.title || 'Торрент');
        var sz = t.Size ? formatSizeGb(t.Size) : '';
        var sd = Number(t.Seeders || t.seeders || 0) || 0;
        var meta = (sz ? sz + ' · ' : '') + sd + ' сид.' + (t.Tracker ? (' · ' + t.Tracker) : '');
        var yearMatch = rawTitle.match(/\b(19\d{2}|20\d{2})\b/) || String(t.PublishDate || t.createTime || '').match(/\b(19\d{2}|20\d{2})\b/);
        var yr = yearMatch ? yearMatch[1] : '';
        var tmdbCard = (typeof getCachedTmdbCardForQuery === 'function') ? getCachedTmdbCardForQuery(q, rawTitle) : null;
        var bgPosterUrl = (tmdbCard && typeof resolveTmdbPosterUrl === 'function') ? resolveTmdbPosterUrl(tmdbCard) : '';
        var posterUri = buildTorrentPosterSvg(t, presetInfo || null, !!bgPosterUrl);
        var isBest = !!(presetInfo && presetInfo.isBest);
        var prefix = (presetInfo && presetInfo.ribbonText) ? (presetInfo.ribbonText + ': ') : '';
        return {
          id: presetInfo ? (909999990 - idx) : (910000000 + idx),
          title: isBest ? ('★ ' + rawTitle) : (prefix ? (prefix + rawTitle) : rawTitle),
          name: isBest ? ('★ ' + rawTitle) : (prefix ? (prefix + rawTitle) : rawTitle),
          original_title: meta,
          release_date: yr,
          img: posterUri,
          poster: posterUri,
          poster_path: '',
          _ru_raw_torrent: t,
          _ru_is_best_torrent: isBest,
          _ru_search_query: q,
          _ru_tmdb_card: tmdbCard,
          _ru_bg_poster: bgPosterUrl
        };
      }

      function mapTorrentResultsForSearch(rawList, q) {
        var list = Array.isArray(rawList) ? rawList.slice(0, 40) : [];
        if (!list.length) return [];
        var primaryTmdb = (typeof getCachedTmdbCardForQuery === 'function') ? getCachedTmdbCardForQuery(q, '') : null;
        var presetCards = [];
        var usedKeys = {};
        try {
          if (typeof buildQuickPickPresets === 'function' && getBool('torrents_quick_picks', true)) {
            var presets = buildQuickPickPresets(primaryTmdb || { id: 0, title: q, name: q }, list, 0);
            for (var pi = 0; pi < presets.length; pi++) {
              var pr = presets[pi];
              if (!pr || !pr.item) continue;
              var pk = getTorrentIdentityKey(pr.item);
              if (pk) usedKeys[pk] = true;
              presetCards.push(makeSearchTorrentCard(pr.item, pi, pr, q));
            }
          }
        } catch (ePr) {}

        var rest = list.filter(function (t) {
          var k = (typeof getTorrentIdentityKey === 'function') ? getTorrentIdentityKey(t) : '';
          return !k || !usedKeys[k];
        });
        rest.sort(function (a, b) {
          return (Number(b.Seeders || b.seeders || 0) || 0) - (Number(a.Seeders || a.seeders || 0) || 0);
        });
        var mapped = rest.map(function (t, idx) {
          return makeSearchTorrentCard(t, idx, null, q);
        });
        return [{
          title: 'Торренты: ' + q + ' (' + list.length + ')',
          results: mapped,
          total: list.length,
          _ru_preset_cards: presetCards,
          _ru_raw_count: list.length
        }];
      }

      var torrentSearchNet = null;

      function makeParserPickerSearchCard(q) {
        var curP = typeof getPrimaryParser === 'function' ? getPrimaryParser() : null;
        var pName = (curP && curP.name) ? curP.name : 'Авто';
        var pId = (curP && curP.id) ? curP.id : '';
        var pPoster = buildParserPickerPosterSvg(pName, pId);
        return {
          id: 909999997,
          title: '⚡ Выбор парсера (' + pName + ')',
          name: '⚡ Выбор парсера (' + pName + ')',
          original_title: 'Переключить парсер и повторить поиск',
          release_date: '',
          img: pPoster,
          poster: pPoster,
          poster_path: '',
          _ru_pick_parser_for_query: q
        };
      }

      function buildFallbackActionGroup(q) {
        var allPoster = buildAllTorrentsPosterSvg(0);
        return [{
          title: 'Поиск торрентов: ' + q,
          results: [
            {
              id: 909999999,
              title: '🔍 Открыть все торренты: ' + q,
              name: '🔍 Открыть все торренты: ' + q,
              original_title: 'Полный список раздач с фильтрами Lampa',
              release_date: '',
              img: allPoster,
              poster: allPoster,
              poster_path: '',
              _ru_open_native_torrents_query: q
            },
            makeParserPickerSearchCard(q)
          ],
          total: 2
        }];
      }

      function prependNativeActionCard(groups, q) {
        if (!Array.isArray(groups) || !groups.length) {
          return buildFallbackActionGroup(q);
        }
        var rawCount = Number(groups[0]._ru_raw_count || (groups[0].results ? groups[0].results.length : 0)) || 0;
        var presetCards = Array.isArray(groups[0]._ru_preset_cards) ? groups[0]._ru_preset_cards : [];
        var allPoster = buildAllTorrentsPosterSvg(rawCount);
        var actionCard = {
          id: 909999998,
          title: '🔍 Все торренты: ' + q,
          name: '🔍 Все торренты: ' + q,
          original_title: 'Открыть полный список с фильтрами',
          release_date: '',
          img: allPoster,
          poster: allPoster,
          poster_path: '',
          _ru_open_native_torrents_query: q
        };
        var parserCard = makeParserPickerSearchCard(q);
        if (Array.isArray(groups[0].results)) {
          // Порядок: 1) Пресеты быстрого выбора (★ Лучший выбор, 4K SDR, 4K HDR/DV, 1080p СРЕДНИЙ, 720p, Все сезоны) -> 2) 🔍 Все торренты -> 3) ⚡ Выбор парсера -> 4) Остальные раздачи
          groups[0].results.unshift(parserCard);
          groups[0].results.unshift(actionCard);
          for (var pc = presetCards.length - 1; pc >= 0; pc--) {
            groups[0].results.unshift(presetCards[pc]);
          }
          groups[0].total = groups[0].results.length;
        }
        return groups;
      }

      function directJackettSearch(q, done) {
        try {
          var rawUrl = String((window.Lampa && Lampa.Storage && Lampa.Storage.get('jackett_url', '')) || '').trim();
          var apiKey = String((window.Lampa && Lampa.Storage && Lampa.Storage.get('jackett_key', '')) || '').trim();
          if (!rawUrl && typeof getPrimaryParser === 'function') {
            var pp = getPrimaryParser();
            if (pp && pp.url) rawUrl = pp.url;
          }
          if (!rawUrl) { done(buildFallbackActionGroup(q)); return; }
          var base = rawUrl.replace(/\/+$/, '');
          if (!/^https?:\/\//i.test(base)) base = 'https://' + base;
          var urls = [
            base + '/api/v2.0/indexers/all/results?apikey=' + encodeURIComponent(apiKey) + '&Query=' + encodeURIComponent(q),
            base + '/api/v1.0/torrents?search=' + encodeURIComponent(q) + '&exact=false'
          ];

          if (torrentSearchNet && typeof torrentSearchNet.clear === 'function') {
            try { torrentSearchNet.clear(); } catch (eC) {}
          }
          var net = (window.Lampa && typeof Lampa.Reguest === 'function') ? new Lampa.Reguest() : null;
          torrentSearchNet = net;

          function tryUrl(idx) {
            if (idx >= urls.length) {
              done(buildFallbackActionGroup(q));
              return;
            }
            var u = urls[idx];
            if (net && typeof net.silent === 'function') {
              net.silent(
                u,
                function (parsed) {
                  try {
                    if (typeof parsed === 'string') parsed = JSON.parse(parsed);
                    var arr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.Results) ? parsed.Results : []);
                    if (arr.length) {
                      done(prependNativeActionCard(mapTorrentResultsForSearch(arr, q), q));
                      return;
                    }
                  } catch (eP) {}
                  tryUrl(idx + 1);
                },
                function () { tryUrl(idx + 1); },
                false,
                { dataType: 'text' }
              );
              return;
            }
            var xhr = new XMLHttpRequest();
            torrentSearchXhr = xhr;
            xhr.open('GET', u, true);
            xhr.timeout = 8000;
            xhr.onload = function () {
              if (xhr.status >= 200 && xhr.status < 300) {
                try {
                  var parsed = JSON.parse(xhr.responseText || '{}');
                  var arr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.Results) ? parsed.Results : []);
                  if (arr.length) {
                    done(prependNativeActionCard(mapTorrentResultsForSearch(arr, q), q));
                    return;
                  }
                } catch (eP2) {}
              }
              tryUrl(idx + 1);
            };
            xhr.onerror = function () { tryUrl(idx + 1); };
            xhr.ontimeout = function () { tryUrl(idx + 1); };
            xhr.send();
          }

          tryUrl(0);
        } catch (e) {
          done(buildFallbackActionGroup(q));
        }
      }

      var torrentSearchSource = {
        title: 'Торренты',
        search: function (params, oncomplite) {
          var rawQ = String((typeof params === 'string' ? params : (params && params.query)) || '').trim();
          // Lampa.Search передаёт params.query уже в URL-кодировке (%D0%A1%D0%BB...) — обязательно декодируем, чтобы не было двойного кодирования!
          var q = rawQ;
          try {
            if (/%[0-9A-Fa-f]{2}/.test(q)) q = decodeURIComponent(q);
          } catch (eDec) {}
          q = String(q || '').trim();
          if (!q || q.length < 2) {
            oncomplite([]);
            return;
          }
          ensureParserConfigured();
          var finished = false;
          function finishOnce(res) {
            if (finished) return;
            finished = true;
            oncomplite(Array.isArray(res) ? res : []);
            setTimeout(applyTorrentSearchBgPostersInDom, 80);
            setTimeout(applyTorrentSearchBgPostersInDom, 320);
            setTimeout(applyTorrentSearchBgPostersInDom, 900);
          }

          // Сначала ищем по всем типам раздач (фильмы + сериалы) через выбранный парсер без ограничения is_serial=1
          if (typeof queryFreeTextTorrentsFromParsers === 'function') {
            var freeGuard = setTimeout(function () {
              if (!finished) directJackettSearch(q, finishOnce);
            }, 7000);
            queryFreeTextTorrentsFromParsers(
              q,
              function (data) {
                clearTimeout(freeGuard);
                var list = (data && Array.isArray(data.Results)) ? data.Results : [];
                if (list.length) {
                  finishOnce(prependNativeActionCard(mapTorrentResultsForSearch(list, q), q));
                } else {
                  directJackettSearch(q, finishOnce);
                }
              },
              function () {
                clearTimeout(freeGuard);
                directJackettSearch(q, finishOnce);
              }
            );
            return;
          }
          directJackettSearch(q, finishOnce);
        },
        onCancel: function () {
          try { if (torrentSearchNet && typeof torrentSearchNet.clear === 'function') { torrentSearchNet.clear(); torrentSearchNet = null; } } catch (e0) {}
          try { if (torrentSearchXhr) { torrentSearchXhr.abort(); torrentSearchXhr = null; } } catch (e) {}
          try { if (window.Lampa && Lampa.Parser && typeof Lampa.Parser.clear === 'function') Lampa.Parser.clear(); } catch (e2) {}
        },
        params: {
          lazy: true,
          align_left: true,
          card_events: {
            onVisible: function () { applyTorrentSearchBgPostersInDom(); },
            onFocus: function () { applyTorrentSearchBgPostersInDom(); },
            onMenu: function (e, item) {
              if (item && item._ru_raw_torrent) {
                openDownloadChoiceMenu(item._ru_raw_torrent, item._ru_tmdb_card || null, false);
              }
            }
          }
        },
        onMore: function () {},
        onSelect: function (params, close) {
          try {
            var item = params && params.element;
            function buildNativeSearchCard(queryStr) {
              var matched = (typeof getCachedTmdbCardForQuery === 'function') ? getCachedTmdbCardForQuery(queryStr, '') : null;
              if (matched && matched.id) {
                matched._ru_free_text_search = true;
                return matched;
              }
              return { id: 0, title: queryStr, original_title: queryStr, release_date: '', _ru_free_text_search: true };
            }
            if (item && item._ru_pick_parser_for_query) {
              var pq = String(item._ru_pick_parser_for_query);
              openInlineParserPicker(function () {
                if (typeof close === 'function') close();
                openDirectTorrentSearch(buildNativeSearchCard(pq));
              });
              return;
            }
            if (item && item._ru_open_native_torrents_query) {
              if (typeof close === 'function') close();
              var nq = String(item._ru_open_native_torrents_query);
              openDirectTorrentSearch(buildNativeSearchCard(nq));
              return;
            }
            if (item && item._ru_raw_torrent) {
              if (typeof close === 'function') close();
              ensureTorrserverConfigured();
              var rawT = item._ru_raw_torrent;
              var cleanTitle = String(rawT.Title || rawT.title || item.title || 'Торрент').replace(/^★\s*/, '');
              var realCard = item._ru_tmdb_card || ((typeof getCachedTmdbCardForQuery === 'function') ? getCachedTmdbCardForQuery(item._ru_search_query || '', cleanTitle) : null);
              if (!realCard || !realCard.id) {
                var fallbackId = 0;
                if (window.Lampa && Lampa.Utils && typeof Lampa.Utils.hash === 'function') {
                  fallbackId = Math.abs(parseInt(String(Lampa.Utils.hash(cleanTitle)), 10) || 0);
                }
                if (!fallbackId) fallbackId = 800000000 + (cleanTitle.length * 131);
                realCard = {
                  id: fallbackId,
                  media_type: 'movie',
                  title: cleanTitle,
                  original_title: cleanTitle,
                  release_date: item.release_date || '',
                  img: item.img || '',
                  poster: item.poster || ''
                };
              } else {
                realCard = Object.assign({}, realCard);
              }
              var resolved = resolveTorrentMagnetAndFile(rawT, realCard);
              var normTor = Object.assign({}, rawT, {
                Title: cleanTitle,
                title: cleanTitle,
                MagnetUri: resolved.magnet || rawT.MagnetUri || rawT.magnet || '',
                Link: resolved.magnet || resolved.fileUrl || rawT.Link || rawT.link || '',
                Hash: resolved.hash || rawT.Hash || rawT.hash || ''
              });
              if (!normTor.MagnetUri && !normTor.Link) {
                noty('У этой раздачи нет magnet/ссылки — открываю общий список');
                openDirectTorrentSearch(buildNativeSearchCard(item._ru_search_query || cleanTitle));
                return;
              }
              // Дозагружаем полную карточку сериала (с массивом seasons из tv/<id>), чтобы Lampa.Torrent.start не падал в list$2
              var doLaunch = function (readyCard) {
                var targetCard = readyCard || realCard;
                if (typeof addToWatching === 'function') {
                  addToWatching(targetCard, normTor);
                }
                openSavedTorrent(normTor, targetCard);
              };
              if (typeof enrichTvCardBeforeTorrentStart === 'function' && isCardTv(realCard) && realCard.id) {
                enrichTvCardBeforeTorrentStart(realCard, doLaunch);
              } else {
                doLaunch(realCard);
              }
            }
          } catch (e) {
            logWarn('torrentSearchOnSelect', e);
          }
        }
      };

      Lampa.Search.addSource(torrentSearchSource);
      if (Lampa.Listener) {
        Lampa.Listener.follow('search', function () {
          scheduleUiTask('hide_ai_search_1', hideAiSearchTabInDom, 60);
          scheduleUiTask('hide_ai_search_2', hideAiSearchTabInDom, 250);
          scheduleUiTask('hide_ai_search_3', hideAiSearchTabInDom, 700);
        });
      }

    } catch (e) {
      logWarn('registerTorrentSearchTab', e);
    }
  }

  var activeTorsherSettingsSub = '';
  var torsherSettingsVisited = false;


  // --- Вариант 3А + П1 (v0.99.22): 5 разделов Торшера наверху + TorrServer + Расширения + нативный экран «Прочее» ---
  var cachedHiddenRightSettings = [];

  function getTopLevelRightSettingsOrder() {
    return [
      PLUGIN_ID + '_ui',
      PLUGIN_ID + '_torrents',
      PLUGIN_ID + '_lists',
      PLUGIN_ID + '_sync',
      PLUGIN_ID + '_maint',
      'server',
      'plugins',
      PLUGIN_ID + '_settings_other'
    ];
  }

  function isAllowedRightSettingsFolder(comp, title) {
    var c = String(comp || '').toLowerCase().trim();
    var p = PLUGIN_ID.toLowerCase();
    if (
      c === (p + '_ui') ||
      c === (p + '_torrents') ||
      c === (p + '_lists') ||
      c === (p + '_sync') ||
      c === (p + '_maint') ||
      c === (p + '_settings_other') ||
      c === 'server' ||
      c === 'plugins'
    ) return true;
    var t = String(title || '').toLowerCase().trim();
    if (/^(главная и интерфейс|торренты и парсеры|списки и просмотры|профили и синхронизация|обслуживание|torrserver|расширения|plugins|прочее)$/.test(t)) return true;
    return false;
  }

  function collectHiddenRightSettings($container) {
    var items = [];
    var seen = {};
    var p = PLUGIN_ID.toLowerCase();
    $container.find('.settings-folder[data-ru-hidden-setting="1"]').each(function () {
      var $el = $(this);
      var comp = String($el.attr('data-component') || '');
      if (comp.toLowerCase() === p) return; // старую обёртку Торшера в «Прочее» не дублируем
      var title = $.trim($el.find('.settings-folder__name').text() || $el.text() || comp);
      var key = (comp || title).toLowerCase();
      if (!key || seen[key]) return;
      seen[key] = 1;
      items.push({ title: title || comp, comp: comp, $el: $el });
    });
    return items;
  }

  function populateNativeOtherSettingsScreen($body) {
    try {
      if (!$body || !$body.length || typeof window.$ !== 'function') return;
      var $target = $body.find('.scroll__body');
      if (!$target.length) $target = $body;
      $target.find('.ru-other-setting-param, .ru-other-setting-title').remove();

      // Обновляем список скрытых разделов перед рендером
      applyRightSettingsMenuSimplifier();
      var items = cachedHiddenRightSettings.slice();

      var $title = $('<div class="settings-param-title ru-other-setting-title"><span>Прочие настройки Lampa (' + items.length + ')</span></div>');
      $target.append($title);

      if (!items.length) {
        $target.append('<div class="settings-param selector ru-other-setting-param" data-type="button"><div class="settings-param__name">Скрытых разделов нет</div><div class="settings-param__descr">Все разделы сейчас отображаются в основном меню</div></div>');
      } else {
        for (var i = 0; i < items.length; i++) {
          (function (item) {
            var $row = $(
              '<div class="settings-param selector ru-other-setting-param" data-type="button">' +
                '<div class="settings-param__name">' + escapeHtmlSimple(item.title) + '</div>' +
                '<div class="settings-param__descr">Открыть раздел настроек Lampa</div>' +
              '</div>'
            );
            $row.on('hover:enter click', function (ev) {
              if (ev) { ev.preventDefault(); ev.stopPropagation(); }
              try {
                if (item.comp && window.Lampa && Lampa.Settings && typeof Lampa.Settings.create === 'function') {
                  Lampa.Settings.create(item.comp);
                } else if (item.$el && item.$el.length) {
                  item.$el.trigger('hover:enter');
                }
              } catch (eCr) {
                try { if (item.$el && item.$el.length) item.$el.trigger('hover:enter'); } catch (eCr2) {}
              }
            });
            $target.append($row);
          })(items[i]);
        }
      }

      try {
        if (window.Lampa && Lampa.Controller && typeof Lampa.Controller.collectionSet === 'function') {
          Lampa.Controller.collectionSet($body);
          if (typeof Lampa.Controller.collectionFocus === 'function') {
            Lampa.Controller.collectionFocus(false, $body);
          }
        }
      } catch (eCtrl) {}
    } catch (ePop) {}
  }

  var isApplyingRightSettings = false;

  function ensureRightSettingsTouchCloseGuard() {
    try {
      if (typeof window.$ !== 'function') return;
      var isTv = !!(window.Lampa && Lampa.Platform && typeof Lampa.Platform.tv === 'function' && Lampa.Platform.tv());
      var $settings = $('.settings');
      if (!$settings.length) return;

      // 1) Кнопка «✕» в шапке правого меню на смартфонах/планшетах (для надёжного выхода при конфликте жестов Android)
      if (!isTv) {
        var $head = $settings.find('.settings__head').first();
        if ($head.length && !$head.find('.ru-settings-close-btn').length) {
          var $closeBtn = $('<div class="ru-settings-close-btn" role="button" aria-label="Закрыть настройки">✕</div>');
          var lastCloseTap = 0;
          $closeBtn.on('click touchend', function (ev) {
            if (ev) {
              if (typeof ev.preventDefault === 'function') ev.preventDefault();
              if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
            }
            var nowC = Date.now();
            if (nowC - lastCloseTap < 350) return;
            lastCloseTap = nowC;
            if (typeof closeSettingsCompletely === 'function') closeSettingsCompletely();
          });
          $head.append($closeBtn);
        }
      }

      // 2) Страховка тапа по затемнённому фону .settings__layer: если контроллер сбился на 'content', всё равно закрываем настройки
      var $layer = $settings.find('.settings__layer').first();
      if ($layer.length && !$layer.attr('data-ru-layer-guard')) {
        $layer.attr('data-ru-layer-guard', '1');
        $layer.on('click', function () {
          setTimeout(function () {
            try {
              if (typeof isRightSettingsDomOpen === 'function' && isRightSettingsDomOpen()) {
                var en = (window.Lampa && Lampa.Controller && typeof Lampa.Controller.enabled === 'function') ? Lampa.Controller.enabled() : null;
                var enName = en && en.name ? String(en.name) : '';
                if (enName !== 'settings' && enName !== 'settings_component' && typeof closeSettingsCompletely === 'function') {
                  closeSettingsCompletely();
                }
              }
            } catch (eLg) {}
          }, 90);
        });
      }
    } catch (eGuard) {}
  }

  function applyRightSettingsMenuSimplifier($rootHint) {
    if (isApplyingRightSettings) return false;
    isApplyingRightSettings = true;
    try {
      if (typeof window.$ !== 'function') return false;
      var otherCompId = PLUGIN_ID + '_settings_other';
      var simplifyOn = getBool('simplify_lampa_menus', true);
      var orderList = getTopLevelRightSettingsOrder();

      // Чистим устаревший класс с body на случай обновления с v0.99.24
      try {
        if (document && document.body && document.body.classList) {
          document.body.classList.remove('ru-simplify-settings');
        }
      } catch (eBodyCls) {}

      // Собираем уникальные контейнеры с .settings-folder
      var roots = [];
      if ($rootHint && $rootHint.length) roots.push($rootHint);
      try {
        if (window.Lampa && Lampa.Settings && typeof Lampa.Settings.main === 'function') {
          var mainObj = Lampa.Settings.main();
          if (mainObj && typeof mainObj.render === 'function') {
            var $mr = $(mainObj.render());
            if ($mr.length) roots.push($mr);
          }
        }
      } catch (eMr) {}
      var $domSettings = $('.settings .settings-main, .settings .settings__body, .settings');
      if ($domSettings.length) roots.push($domSettings);

      var seenContainers = [];
      var touched = false;
      for (var rIdx = 0; rIdx < roots.length; rIdx++) {
        var $r = roots[rIdx];
        var $folders = $r.find('.settings-folder');
        if (!$folders.length) continue;

        var $container = $folders.first().parent();
        if (!$container || !$container.length) continue;
        var domCont = $container[0];
        if (seenContainers.indexOf(domCont) !== -1) continue;
        seenContainers.push(domCont);

        var $otherRow = $container.find('.settings-folder[data-component="' + otherCompId + '"]');
        var $oldWrapper = $container.find('.settings-folder[data-component="' + PLUGIN_ID + '"]');
        if ($oldWrapper.length && !$oldWrapper.hasClass('ru-settings-hidden')) {
          $oldWrapper.removeClass('selector').addClass('ru-settings-hidden hide');
        }

        if (!simplifyOn) {
          if ($otherRow.length && !$otherRow.hasClass('ru-settings-hidden')) {
            $otherRow.removeClass('selector').addClass('ru-settings-hidden hide');
          }
          $folders.filter('[data-ru-hidden-setting="1"]').each(function () {
            $(this)
              .removeAttr('data-ru-hidden-setting')
              .removeClass('ru-settings-hidden hide')
              .addClass('selector')
              .css('display', '');
          });
          cachedHiddenRightSettings = [];
          touched = true;
          continue;
        }

        var hiddenCount = 0;
        $folders.each(function () {
          var $f = $(this);
          var comp = String($f.attr('data-component') || '');
          if (comp === PLUGIN_ID) {
            if (!$f.hasClass('ru-settings-hidden')) {
              $f.removeClass('selector').addClass('ru-settings-hidden hide');
            }
            return;
          }
          var title = $.trim($f.find('.settings-folder__name').text() || $f.text() || comp);
          if (isAllowedRightSettingsFolder(comp, title)) {
            if ($f.attr('data-ru-hidden-setting') === '1' || $f.hasClass('ru-settings-hidden') || !$f.hasClass('selector')) {
              $f.removeAttr('data-ru-hidden-setting').removeClass('ru-settings-hidden hide').addClass('selector').css('display', '');
            }
            return;
          }
          if ($f.attr('data-ru-hidden-setting') !== '1' || !$f.hasClass('ru-settings-hidden') || $f.hasClass('selector')) {
            $f.attr('data-ru-hidden-setting', '1').removeClass('selector').addClass('ru-settings-hidden hide');
          }
          hiddenCount++;
        });

        cachedHiddenRightSettings = collectHiddenRightSettings($container);

        if ($otherRow.length) {
          if (hiddenCount > 0) {
            if ($otherRow.hasClass('ru-settings-hidden') || !$otherRow.hasClass('selector')) {
              $otherRow.removeClass('ru-settings-hidden hide').addClass('selector').css('display', '');
            }
          } else {
            if (!$otherRow.hasClass('ru-settings-hidden')) {
              $otherRow.removeClass('selector').addClass('ru-settings-hidden hide');
            }
          }
        }

        // Идемпотентная сортировка (по data-component ИЛИ по тексту заголовка): перемещаем узлы ТОЛЬКО если порядок реально нарушен
        var titleByKey = {};
        titleByKey[PLUGIN_ID + '_ui'] = 'главная и интерфейс';
        titleByKey[PLUGIN_ID + '_torrents'] = 'торренты и парсеры';
        titleByKey[PLUGIN_ID + '_lists'] = 'списки и просмотры';
        titleByKey[PLUGIN_ID + '_sync'] = 'профили и синхронизация';
        titleByKey[PLUGIN_ID + '_maint'] = 'обслуживание';
        titleByKey['server'] = 'torrserver';
        titleByKey['plugins'] = 'расширения';
        titleByKey[otherCompId] = 'прочее';

        var desiredDom = [];
        for (var oIdx = 0; oIdx < orderList.length; oIdx++) {
          var compKey = orderList[oIdx];
          if (compKey === otherCompId && hiddenCount <= 0) continue;
          var foundNode = null;
          $container.children('.settings-folder').each(function () {
            if (foundNode) return;
            var $c = $(this);
            var dc = String($c.attr('data-component') || '').toLowerCase().trim();
            var dt = $.trim($c.find('.settings-folder__name').text() || $c.text() || '').toLowerCase();
            if ((dc && dc === compKey.toLowerCase()) || (titleByKey[compKey] && dt === titleByKey[compKey])) {
              foundNode = this;
            }
          });
          if (foundNode && desiredDom.indexOf(foundNode) === -1) desiredDom.push(foundNode);
        }
        var currentVisibleDom = [];
        $container.children('.settings-folder').each(function () {
          if (!$(this).hasClass('ru-settings-hidden')) currentVisibleDom.push(this);
        });
        var needsReorder = desiredDom.length !== currentVisibleDom.length;
        if (!needsReorder) {
          for (var k = 0; k < desiredDom.length; k++) {
            if (desiredDom[k] !== currentVisibleDom[k]) { needsReorder = true; break; }
          }
        }
        if (needsReorder && desiredDom.length) {
          for (var mIdx = desiredDom.length - 1; mIdx >= 0; mIdx--) {
            $container.prepend(desiredDom[mIdx]);
          }
        }

        touched = true;
      }
      ensureRightSettingsTouchCloseGuard();
      return touched;
    } catch (eAp) {
      return false;
    } finally {
      setTimeout(function () { isApplyingRightSettings = false; }, 0);
    }
  }

  function installRightSettingsMenuSimplifier() {
    try {
      if (window.__ru_right_settings_simplifier_ver && window.__ru_right_settings_simplifier_ver >= PLUGIN_VER_NUM) return;
      window.__ru_right_settings_simplifier_ver = PLUGIN_VER_NUM;

      var scheduleApply = function ($hint) {
        var done = applyRightSettingsMenuSimplifier($hint);
        if (!done) {
          setTimeout(function () { applyRightSettingsMenuSimplifier($hint); }, 80);
        }
      };

      // 1) При старте: сразу выставляем CSS-класс и применяем при наличии DOM
      scheduleApply();
      setTimeout(function () { applyRightSettingsMenuSimplifier(); }, 1000);

      // 2) Хук Lampa.Settings.listener('open') — в т.ч. наполняем нативный экран «Прочее» (Вариант П1)
      if (window.Lampa && Lampa.Settings && Lampa.Settings.listener && typeof Lampa.Settings.listener.follow === 'function') {
        Lampa.Settings.listener.follow('open', function (e) {
          if (e && e.name === (PLUGIN_ID + '_settings_other') && e.body) {
            populateNativeOtherSettingsScreen($(e.body));
            return;
          }
          scheduleApply(e && e.body ? $(e.body) : null);
        });
      }

      // 3) Обёртка Lampa.Controller.toggle при переходе в правое меню Настройки
      if (window.Lampa && Lampa.Controller && typeof Lampa.Controller.toggle === 'function' && !Lampa.Controller.toggle._ruSettingsSimpVer) {
        var origCtrlToggle = Lampa.Controller.toggle;
        var wrappedCtrlToggle = function (name) {
          var res = origCtrlToggle.apply(this, arguments);
          try {
            if (name === 'settings' || name === 'settings_main') scheduleApply();
          } catch (eTg) {}
          return res;
        };
        wrappedCtrlToggle._ruSettingsSimpVer = PLUGIN_VER_NUM;
        Lampa.Controller.toggle = wrappedCtrlToggle;
      }

      // 4) MutationObserver: реагирует только на появление новых необработанных .settings-folder (игнорирует собственные правки)
      if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document.body && !window.__ru_settings_mut_obs) {
        var mutTimer = null;
        var obs = new MutationObserver(function (mutations) {
          if (isApplyingRightSettings) return;
          var relevant = false;
          for (var i = 0; i < mutations.length; i++) {
            var m = mutations[i];
            if (m.addedNodes && m.addedNodes.length) {
              for (var j = 0; j < m.addedNodes.length; j++) {
                var n = m.addedNodes[j];
                if (n && n.nodeType === 1 && n.classList && (n.classList.contains('settings') || (n.classList.contains('settings-folder') && !n.hasAttribute('data-ru-hidden-setting')) || (typeof n.querySelector === 'function' && n.querySelector('.settings-folder:not([data-ru-hidden-setting])')))) {
                  relevant = true;
                  break;
                }
              }
            }
            if (relevant) break;
          }
          if (!relevant) return;
          if (mutTimer) clearTimeout(mutTimer);
          mutTimer = setTimeout(function () {
            mutTimer = null;
            applyRightSettingsMenuSimplifier();
          }, 30);
        });
        obs.observe(document.body, { childList: true, subtree: false });
        window.__ru_settings_mut_obs = obs;
      }
    } catch (eSimp) {}
  }

  function installTorsherSettingsBackGuard() {
    try {
      if (window.Lampa && Lampa.Controller && typeof Lampa.Controller.back === 'function' && !Lampa.Controller.back._ruSettingsGuarded) {
        var origCtrlBack = Lampa.Controller.back;
        var guardedCtrlBack = function () {
          try {
            if (activeTorsherSettingsSub) {
              var ctrlEn = (window.Lampa && Lampa.Controller && typeof Lampa.Controller.enabled === 'function') ? Lampa.Controller.enabled() : null;
              var ctrlName = ctrlEn && ctrlEn.name ? String(ctrlEn.name) : '';
              // Если открыт Select/Modal/Input поверх подменю — пусть Back сначала закроет его
              if (ctrlName && ctrlName !== 'settings_component' && ctrlName !== 'settings') {
                return origCtrlBack.apply(this, arguments);
              }
              var isSettingsOpen = typeof window.$ === 'function' ? ($('.settings').length > 0 && !$('.settings').hasClass('hide')) : true;
              if (isSettingsOpen && window.Lampa && Lampa.Settings && typeof Lampa.Settings.create === 'function') {
                activeTorsherSettingsSub = '';
                Lampa.Settings.create(PLUGIN_ID);
                return;
              }
              activeTorsherSettingsSub = '';
            }
          } catch (e) {}
          return origCtrlBack.apply(this, arguments);
        };
        guardedCtrlBack._ruSettingsGuarded = true;
        Lampa.Controller.back = guardedCtrlBack;
      }
    } catch (e) {
      logWarn('installTorsherSettingsBackGuard', e);
    }
  }

  function openSettingsSubmenu(subId) {
    try {
      installRightSettingsMenuSimplifier();
      torsherSettingsVisited = true;
      activeTorsherSettingsSub = '';
      if (window.Lampa && Lampa.Settings && typeof Lampa.Settings.create === 'function') {
        Lampa.Settings.create(subId);
      }
    } catch (e) {
      activeTorsherSettingsSub = '';
      logWarn('openSettingsSubmenu:' + subId, e);
    }
  }

  // Декларативные хелперы регистрации настроек (Этап 3, v0.90)
  function addSettingsTitle(component, name) {
    Lampa.SettingsApi.addParam({
      component: component,
      param: { type: 'title' },
      field: { name: name }
    });
  }

  function addSettingsButton(component, idSuffix, name, description, onChange) {
    Lampa.SettingsApi.addParam({
      component: component,
      param: { name: PLUGIN_ID + '_' + idSuffix, type: 'button' },
      field: { name: name, description: description || '' },
      onChange: onChange
    });
  }

  function addSettingsButtons(component, list) {
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      addSettingsButton(component, b.id, b.name, b.desc, b.onChange);
    }
  }

  var DEVICE_LOCAL_SETTING_KEYS = {
    lite_mode: true,
    local_home_per_device: true,
    splash_mode: true,
    tv_keyboard_enabled: true,
    tv_keyboard_mode: true,
    dl_action_mode: true,
    sync_ask_account: true,
    sync_hide_lampa_profile: true
  };

  function notifyProfileSettingChanged(key) {
    if (DEVICE_LOCAL_SETTING_KEYS[key]) return;
    if (typeof markSettingsUpdated === 'function') markSettingsUpdated();
    if (typeof scheduleSyncPush === 'function') scheduleSyncPush('setting_' + key, 1500);
  }

  function addSettingsTrigger(component, key, name, description, defVal, onAfter) {
    Lampa.SettingsApi.addParam({
      component: component,
      param: { name: PLUGIN_ID + '_' + key, type: 'trigger', default: !!defVal },
      field: { name: name, description: description || '' },
      onChange: function (value) {
        var b = value === true || value === 'true';
        setBool(key, b);
        notifyProfileSettingChanged(key);
        if (typeof onAfter === 'function') onAfter(b);
      }
    });
  }

  function addSettingsSelect(component, key, name, description, values, defVal, onAfter) {
    Lampa.SettingsApi.addParam({
      component: component,
      param: { name: PLUGIN_ID + '_' + key, type: 'select', values: values, default: defVal },
      field: { name: name, description: description || '' },
      onChange: function (value) {
        Lampa.Storage.set(PLUGIN_ID + '_' + key, String(value));
        notifyProfileSettingChanged(key);
        if (typeof onAfter === 'function') onAfter(String(value));
      }
    });
  }

  function addSettingsSection() {
    try {
      if (!window.Lampa || !Lampa.SettingsApi) return;

      var COMP_UI = PLUGIN_ID + '_ui';
      var COMP_TORRENTS = PLUGIN_ID + '_torrents';
      var COMP_LISTS = PLUGIN_ID + '_lists';
      var COMP_SYNC = PLUGIN_ID + '_sync';
      var COMP_MAINT = PLUGIN_ID + '_maint';
      var COMP_OTHER = PLUGIN_ID + '_settings_other';

      Lampa.SettingsApi.addComponent({
        component: PLUGIN_ID,
        name: 'Торшер',
        icon: getTorsherLampIconSvg('#f5c518')
      });

      // Вариант 3А: 5 разделов Торшера вынесены на верхний уровень правого меню Настройки с собственными иконками
      var subDefs = [
        {
          id: COMP_UI,
          name: 'Главная и интерфейс',
          icon: getTorsherLampIconSvg('#f5c518')
        },
        {
          id: COMP_TORRENTS,
          name: 'Торренты и парсеры',
          icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#f5c518" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 19h16"/></svg>'
        },
        {
          id: COMP_LISTS,
          name: 'Списки и просмотры',
          icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#f5c518" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>'
        },
        {
          id: COMP_SYNC,
          name: 'Профили и синхронизация',
          icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#f5c518" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M3 19c0-3.2 2.7-5.5 6-5.5s6 2.3 6 5.5"/><path d="M16 11.5a3 3 0 1 0 0-6"/><path d="M21 19c0-2.4-1.6-4.4-4-5"/></svg>'
        },
        {
          id: COMP_MAINT,
          name: 'Обслуживание',
          icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#f5c518" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4l-5.6 5.6a1.8 1.8 0 0 0 2.6 2.6l5.6-5.6a4 4 0 0 0 5.4-5.4l-2.3 2.3-2.6-2.6 2.3-2.3z"/></svg>'
        }
      ];
      subDefs.forEach(function (sd) {
        Lampa.SettingsApi.addComponent({
          component: sd.id,
          name: sd.name,
          icon: sd.icon
        });
      });

      // Вариант П1: Регистрируем «Прочее» как нативный компонент Lampa SettingsApi (исключает ошибку Template not found!)
      Lampa.SettingsApi.addComponent({
        component: COMP_OTHER,
        name: 'Прочее',
        icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none"><circle cx="5" cy="12" r="2" fill="currentColor"></circle><circle cx="12" cy="12" r="2" fill="currentColor"></circle><circle cx="19" cy="12" r="2" fill="currentColor"></circle></svg>'
      });

      // Разделы уже на верхнем уровне Настроек — кнопка «← Назад в Торшер» больше не нужна
      function addBackToMainParam() {}

      function applyAndRefreshHome() {
        settingsDirty = false;
        startModeDirty = false;
        clearCache();
        if (typeof requestBackgroundPull === 'function') requestBackgroundPull('refresh_main', 2000);
        if (currentMode === 'standard') {
          Lampa.Activity.replace({
            url: '',
            title: 'Главная',
            component: 'main',
            source: Lampa.Storage.field('source') || 'tmdb',
            page: 1
          });
        } else {
          reloadMain(currentMode, false);
        }
      }

      // === ГЛАВНОЕ КОМПАКТНОЕ МЕНЮ ТОРШЕРА (5 РАЗДЕЛОВ) ===
      addSettingsButtons(PLUGIN_ID, [
        { id: 'grp_ui', name: '🏠 Главная и интерфейс', desc: 'Старт, «Моя комбинация», порядок рядов, золотой стиль, анимация, шапка', onChange: function () { openSettingsSubmenu(COMP_UI); } },
        { id: 'grp_torrents', name: '🎬 Торренты, парсеры и скачивание', desc: 'Публичные парсеры, автоподбор качества (локально), торрент-клиент, автозапуск', onChange: function () { openSettingsSubmenu(COMP_TORRENTS); } },
        { id: 'grp_lists', name: '📺 Списки и просмотры', desc: 'Смотрю сейчас, Избранное, Просмотрено, новые серии онгоингов, детский режим', onChange: function () { openSettingsSubmenu(COMP_LISTS); } },
        { id: 'grp_sync', name: '☁ Синхронизация и профили', desc: 'Сервер синхронизации, ключ, аккаунты Торшера, ручная синхронизация', onChange: function () { openSettingsSubmenu(COMP_SYNC); } },
        { id: 'grp_maint', name: '🛠 Обслуживание', desc: 'Применить главную, кэш, резервная копия, сброс · ' + PLUGIN_VER, onChange: function () { openSettingsSubmenu(COMP_MAINT); } },
        { id: 'apply_quick', name: '↻ Применить и обновить главную', desc: 'Торшер ' + PLUGIN_VER + ' — перерисовать главную с текущими настройками', onChange: applyAndRefreshHome }
      ]);

      // === 1. ГЛАВНАЯ И ИНТЕРФЕЙС (включая «Мою комбинацию») ===
      addBackToMainParam(COMP_UI);
      addSettingsTitle(COMP_UI, 'Запуск и оформление');

      function getStartModeDisplayLabel(val) {
        if (!val || val === 'ask') return 'Спрашивать при запуске (окно выбора)';
        if (val === 'standard') return 'Стандартная главная Lampa';
        return getTitleForMode(val);
      }

      function applyPickedStartMode(val) {
        Lampa.Storage.set(PLUGIN_ID + '_start_mode', val);
        if (typeof markSettingsUpdated === 'function') markSettingsUpdated();
        if ((typeof isLocalHomePerDevice !== 'function' || !isLocalHomePerDevice()) && typeof scheduleSyncPush === 'function') {
          scheduleSyncPush('start_mode', 1200);
        }
        startModeDirty = true;
        if (val !== 'ask') {
          Lampa.Storage.set(PLUGIN_ID + '_last_mode', val);
          if (val !== 'standard') {
            currentMode = val;
            pendingMode = val;
            settingsDirty = true;
          } else {
            currentMode = 'standard';
            pendingMode = null;
          }
        }
        noty('Стартовый экран: ' + getStartModeDisplayLabel(val));
        openSettingsSubmenu(COMP_UI);
      }

      function getIdenticalSubmenuItems(groupKey) {
        var orderLabel = getBool('world_first', false) ? 'Мир → Наше' : 'Наше → Мир';
        var cartOrder = getBool('world_first', false) ? 'Мир → Наше → СССР' : 'Наше → СССР → Мир';
        if (groupKey === 'combo') {
          var arr = [{ title: 'Моя комбинация', subtitle: 'Настраиваемая витрина', mode: 'combo' }];
          for (var ci = 0; ci < COMBO_PRESETS.length; ci++) {
            arr.push({ title: COMBO_PRESETS[ci].title, subtitle: COMBO_PRESETS[ci].subtitle || 'Готовый пресет', mode: COMBO_PRESETS[ci].mode });
          }
          return arr;
        }
        if (groupKey === 'all_movies') {
          return [
            { title: 'Фильмы: Новые, лучшие и классика', subtitle: orderLabel + ' (7 рядов)', mode: 'all_movies' },
            { title: 'Фильмы по жанрам', subtitle: '12 жанров — ' + orderLabel + ' (48 рядов)', mode: 'all_movies_genres' }
          ];
        }
        if (groupKey === 'all_tv') {
          return [
            { title: 'Сериалы: Новые, лучшие и классика', subtitle: orderLabel + ' (6 рядов)', mode: 'all_tv' },
            { title: 'Сериалы по жанрам', subtitle: '9 жанров — ' + orderLabel + ' (36 рядов)', mode: 'all_tv_genres' }
          ];
        }
        if (groupKey === 'all_cartoons') {
          return [
            { title: 'Все мультфильмы (Наше + СССР + Мир)', subtitle: cartOrder + ' (13 рядов)', mode: 'all_cartoons' },
            { title: 'Полнометражные мультфильмы', subtitle: 'Новые, лучшие и советские', mode: 'all_cartoons_movie' },
            { title: 'Мультсериалы', subtitle: 'Новые, лучшие и классика', mode: 'all_cartoons_tv' },
            { title: 'Советские мультфильмы и детское (СССР)', subtitle: 'Мультфильмы, мультсериалы и детские фильмы', mode: 'ru_soviet_kids' },
            { title: 'Аниме-сказки и фильмы', subtitle: 'Полнометражное японское аниме', mode: 'anime_movies' }
          ];
        }
        if (groupKey === 'ru') {
          return [
            { title: 'Наше кино (главная)', subtitle: 'Новые и лучшие с 1992 г., советское (13 рядов)', mode: 'ru' },
            { title: 'Наше кино: Фильмы (жанры)', subtitle: '12 жанров — новые и лучшие с 1992 г.', mode: 'ru_movies' },
            { title: 'Наше кино: Сериалы (жанры)', subtitle: '9 жанров — новые и лучшие с 1992 г.', mode: 'ru_tv' },
            { title: 'Наше кино: Мультфильмы', subtitle: 'Новые, лучшие и советские (6 рядов)', mode: 'ru_cartoons' },
            { title: 'Советское кино (до 1991)', subtitle: 'Фильмы, сериалы, мультфильмы и детское (5 рядов)', mode: 'ru_soviet' }
          ];
        }
        if (groupKey === 'world') {
          return [
            { title: 'Мир (главная)', subtitle: 'Новые и лучшие с 2000 г., классика (12 рядов)', mode: 'world' },
            { title: 'Мир: Фильмы (жанры)', subtitle: '12 жанров — новые и лучшие с 2000 г.', mode: 'world_movies' },
            { title: 'Мир: Сериалы (жанры)', subtitle: '9 жанров — новые и лучшие с 2000 г.', mode: 'world_tv' },
            { title: 'Мир: Мультфильмы', subtitle: 'Новые, лучшие и классика 1960–1999 (6 рядов)', mode: 'world_cartoons' },
            { title: 'Мировая классика (1960–1999)', subtitle: 'Фильмы, сериалы, мультфильмы и мультсериалы (4 ряда)', mode: 'world_classic' },
            { title: 'Стандартная главная Lampa', subtitle: 'Оригинальная витрина Lampa без фильтров', mode: 'standard' }
          ];
        }
        if (groupKey === 'tr') {
          return [
            { title: 'Турецкое (главная)', subtitle: 'Новые и лучшие сериалы и фильмы (4 ряда)', mode: 'tr' },
            { title: 'Турецкие сериалы (жанры)', subtitle: '5 жанров — новые и лучшие с 2005 г.', mode: 'tr_tv' },
            { title: 'Турецкие фильмы (жанры)', subtitle: '5 жанров — новые и лучшие с 2005 г.', mode: 'tr_movies' }
          ];
        }
        if (groupKey === 'kr') {
          return [
            { title: 'Корейское (главная)', subtitle: 'Новые и лучшие сериалы и фильмы (4 ряда)', mode: 'kr' },
            { title: 'Корейские фильмы (жанры)', subtitle: '12 жанров — новые и лучшие с 2000 г.', mode: 'kr_movies' },
            { title: 'Корейские сериалы (жанры)', subtitle: '9 жанров — новые и лучшие с 2000 г.', mode: 'kr_tv' }
          ];
        }
        if (groupKey === 'in') {
          return [
            { title: 'Индийское (главная)', subtitle: 'Новинки, лучшее, Южная Индия, триллеры, классика и сериалы (6 рядов)', mode: 'in' },
            { title: 'Индийские фильмы по жанрам', subtitle: '8 жанров: масала-экшен, мелодрамы, триллеры, эпосы, музыкальные', mode: 'in_movies' },
            { title: 'Болливуд и Южная Индия', subtitle: 'Отдельно хинди (Болливуд) и телугу/тамильский/малаялам/каннада', mode: 'in_regions' },
            { title: 'Индийские сериалы', subtitle: 'Новинки, лучшие и жанры веб-сериалов (5 рядов)', mode: 'in_tv' }
          ];
        }
        if (groupKey === 'anime') {
          return [
            { title: 'Японское аниме (главная)', subtitle: 'Романтика, добрые сериалы и фильмы без 18+ (6 рядов)', mode: 'anime' },
            { title: 'Японское аниме: Сериалы (жанры)', subtitle: '5 жанров — романтика, фэнтези, повседневность (10 рядов)', mode: 'anime_tv' },
            { title: 'Японское аниме: Фильмы (жанры)', subtitle: '5 жанров — мелодрамы, сказки, драмы (10 рядов)', mode: 'anime_movies' },
            { title: 'Японское аниме: Экшен, фантастика и триллеры', subtitle: 'Сёнэн, киберпанк, детективы и фильмы (5 рядов)', mode: 'anime_action' }
          ];
        }
        if (groupKey === 'shows') {
          return [
            { title: 'ТВ-шоу (РФ) — главная', subtitle: 'Новинки, юмор, танцы/музыка, телеигры, реалити (10 рядов)', mode: 'shows' },
            { title: 'ТВ-шоу (РФ) по направлениям', subtitle: 'Юмор, музыка, викторины, реалити, ток-шоу, док и классика (13 рядов)', mode: 'shows_genres' }
          ];
        }
        return [];
      }

      function openStartModeHierarchyPicker() {
        var cur = getStartMode();
        var topItems = [
          { title: (cur === 'ask' ? '✓ ' : '') + 'Спрашивать при запуске (окно выбора)', subtitle: 'Показывать меню выбора при старте Lampa', directMode: 'ask', selected: cur === 'ask' },
          { title: 'Моя комбинация ▸', subtitle: 'Своя витрина и 6 тематических пресетов', groupKey: 'combo' },
          { title: 'Все фильмы ▸', subtitle: 'Новые, лучшие, классика и 12 жанров', groupKey: 'all_movies' },
          { title: 'Все сериалы ▸', subtitle: 'Новые, лучшие, классика и 9 жанров', groupKey: 'all_tv' },
          { title: 'Мультфильмы ▸', subtitle: 'Все мультфильмы, полнометражные, мультсериалы, СССР', groupKey: 'all_cartoons' },
          { title: 'Наше кино ▸', subtitle: 'Главная, фильмы, сериалы, мультфильмы, СССР', groupKey: 'ru' },
          { title: 'Мир ▸', subtitle: 'Главная, фильмы, сериалы, мультфильмы, классика', groupKey: 'world' },
          { title: 'Турецкое ▸', subtitle: 'Главная, сериалы и фильмы по жанрам', groupKey: 'tr' },
          { title: 'Корейское ▸', subtitle: 'Главная, фильмы и сериалы по жанрам', groupKey: 'kr' },
          { title: 'Индийское ▸', subtitle: 'Главная, жанры, Болливуд/Южная Индия и сериалы', groupKey: 'in' },
          { title: 'Японское аниме ▸', subtitle: 'Главная, сериалы, фильмы, экшен', groupKey: 'anime' },
          { title: 'ТВ-шоу (РФ) ▸', subtitle: 'Главная и по направлениям', groupKey: 'shows' },
          { title: (cur === 'standard' ? '✓ ' : '') + 'Стандартная главная Lampa', subtitle: 'Оригинальная витрина Lampa без фильтров', directMode: 'standard', selected: cur === 'standard' }
        ];
        Lampa.Select.show({
          title: 'Режим при запуске (' + getStartModeDisplayLabel(cur) + ')',
          _ru_custom_select: true,
          items: topItems,
          onSelect: function (sel) {
            if (!sel) return;
            if (sel.directMode) {
              applyPickedStartMode(sel.directMode);
              return;
            }
            if (sel.groupKey) {
              var subList = getIdenticalSubmenuItems(sel.groupKey).map(function (it) {
                var isCur = it.mode === cur;
                return {
                  title: (isCur ? '✓ ' : '') + it.title,
                  subtitle: it.subtitle,
                  mode: it.mode,
                  selected: isCur
                };
              });
              Lampa.Select.show({
                title: sel.title.replace(/\s*▸$/, '') + ' — выберите стартовый экран',
                _ru_custom_select: true,
                items: subList,
                onSelect: function (sub) {
                  if (sub && sub.mode) applyPickedStartMode(sub.mode);
                },
                onBack: function () { setTimeout(openStartModeHierarchyPicker, 40); }
              });
            }
          },
          onBack: function () { backToController('settings_component'); }
        });
      }

      function markDirty() { settingsDirty = true; }
      addSettingsButton(COMP_UI, 'start_mode_btn', 'Режим при запуске', 'Сейчас: ' + getStartModeDisplayLabel(getStartMode()) + ' (полная структура как в левом меню)', openStartModeHierarchyPicker);
      addSettingsTrigger(COMP_UI, 'local_home_per_device', 'Своя главная страница для этого устройства', 'По умолчанию главная страница профиля синхронизируется между устройствами. Включите, чтобы задавать свой стартовый экран отдельно', false);
      addSettingsSelect(COMP_UI, 'start_timer_sec', 'Таймер стартового окна', 'Через сколько секунд автоматически открыть последний режим', { '0': 'Выкл (без автозапуска)', '5': '5 секунд', '8': '8 секунд', '12': '12 секунд' }, '8');
      addSettingsSelect(COMP_UI, 'splash_mode', 'Анимация Торшера при запуске', 'Золотая заставка с версией ' + PLUGIN_VER + ' (автоотключение в лайт-режиме)', { splash: 'Заставка (абажур + цепочка)', icon: 'Только свечение иконки', off: 'Выкл' }, 'splash');
      addSettingsSelect(COMP_UI, 'tv_keyboard_mode', 'Клавиатура Торшера (Android TV)', 'Выберите, где использовать D-pad клавиатуру Торшера вместо штатной (локально для устройства)', { off: 'Выкл (штатная Lampa)', fields: 'Только поля Торшера (сервер, профиль, ключ)', all: 'Везде (включая поиск)' }, getTvKeyboardMode());
      addSettingsTrigger(COMP_UI, 'gold_accent', 'Золотой стиль Торшера', 'Золотистые акценты иконки, прогресс-баров и активных элементов', true, applyTorsherVisualPrefs);
      addSettingsTrigger(COMP_UI, 'hide_head_dots', 'Скрыть 3-точечный индикатор в шапке', 'Убирает узкую вертикальную иконку из 3 точек рядом с иконкой Торшера', true, applyTorsherVisualPrefs);
      addSettingsTrigger(COMP_UI, 'lite_mode', 'Режим слабого устройства (Android TV)', 'Отключает заставку, фоновый опрос и облегчает ряды (локально для устройства)', false, markDirty);
      addSettingsButton(COMP_UI, 'combo_hub_btn', '🧩 Конструктор: Моя комбинация', 'Пресеты, выбор рядов, порядок и сброс — всё в одном меню', openComboHubMenu);

      addSettingsTitle(COMP_UI, 'Порядок и фильтрация рядов');
      addSettingsSelect(COMP_UI, 'best_position', 'Расположение «Лучших»', 'Где выводить подборки лучших фильмов и сериалов', {
        after_new: 'После новинок (по умолчанию)',
        top: 'Вверху (сразу после «Смотрю сейчас»)',
        bottom: 'Внизу экрана',
        hide: 'Скрыть ряды «Лучшие»'
      }, 'after_new', markDirty);
      addSettingsTrigger(COMP_UI, 'world_first', 'Сначала Мир, потом Наше', 'В режимах «Все фильмы» и «Все сериалы» сначала зарубежные, затем РФ', false, markDirty);
      addSettingsTrigger(COMP_UI, 'series_first', 'Сначала сериалы, потом фильмы', 'Поменять порядок сериалов и фильмов внутри разделов', false, markDirty);
      addSettingsTrigger(COMP_UI, 'hide_duplicates', 'Скрывать дубли между рядами', 'Не повторять уже показанные выше фильмы и сериалы на одной странице', false, markDirty);
      addSettingsTrigger(COMP_UI, 'exclude_anime', 'Исключать аниме из мультфильмов «Мир»', 'Убирать японскую анимацию из общих рядов зарубежных мультфильмов', true, function () { clearCache(); settingsDirty = true; });

      // === 2. ТОРРЕНТЫ, ПАРСЕРЫ И СКАЧИВАНИЕ ===
      addBackToMainParam(COMP_TORRENTS);
      addSettingsTrigger(COMP_TORRENTS, 'torrents_quick_picks', 'Быстрый выбор торрентов (постеры)', 'Показывать ряд постеров-пресетов (Лучший, 4K SDR, 4K HDR/DV, 1080p, 720p) в торрентах и поиске', true);
      addSettingsButtons(COMP_TORRENTS, [
        { id: 'public_parsers_btn', name: 'Публичные парсеры', desc: 'Выбор активного парсера, проверка доступности и авто-резерв без сервера', onChange: openPublicParsersMenu },
        { id: 'best_torrent_btn', name: 'Автоподбор лучшего торрента (Play)', desc: 'Пресеты качества, битрейт, русская дорожка, DV/HDR (локально для этого устройства)', onChange: openBestTorrentSettingsMenu }
      ]);
      addSettingsSelect(COMP_TORRENTS, 'dl_action_mode', 'Скачивание торрента', 'Одиночный тап по «Скачать» (долгий тап всегда копирует magnet в буфер)', {
        app: 'Выбор приложения Android (по умолчанию)',
        copy: 'Копировать magnet-ссылку в буфер'
      }, 'app');
      addSettingsTrigger(COMP_TORRENTS, 'auto_play_single_file', 'Автозапуск торрента с 1 файлом', 'Если внутри торрента только 1 видеофайл — сразу запускать его в плеере', true);
      addSettingsTrigger(COMP_TORRENTS, 'auto_play_watching_episode', 'Автозапуск серии сериала из «Смотрю сейчас»', 'Сразу запускать серию, на которой остановились (или следующую, если досмотрена)', true);
      addSettingsSelect(COMP_TORRENTS, 'watching_click_mode', 'Запуск из «Смотрю сейчас»', 'Короткое нажатие на карточку (долгое нажатие всегда открывает меню)', {
        instant: 'Сразу запускать торрент (по умолчанию)',
        menu: 'Меню действий с таймером 5 сек'
      }, 'instant');
      addSettingsTrigger(COMP_TORRENTS, 'auto_torrent_timer', 'Автопереход по долгому тапу (5 сек)', 'В меню «Смотрю сейчас» и «Избранного» автоматически запускать первый пункт через 5 сек', true);
      addSettingsTrigger(COMP_TORRENTS, 'watching_prefetch_quality', 'Предподбор качества и плашки в «Смотрю сейчас»', 'Тихо подбирать торрент под настройки этого устройства и показывать плашку 4K/DV/1080p на карточке', true, function (on) {
        if (on && typeof scheduleWatchingQualityPrefetch === 'function') scheduleWatchingQualityPrefetch();
      });

      // === 3. СПИСКИ И ПРОСМОТРЫ ===
      addBackToMainParam(COMP_LISTS);
      addSettingsTrigger(COMP_LISTS, 'show_watching_now', 'Показывать ряд «Смотрю сейчас»', 'Верхняя полка с недосмотренными фильмами и сериалами', true, markDirty);
      addSettingsTrigger(COMP_LISTS, 'show_friends_recs', 'Показывать ряд «Друзья рекомендуют»', 'Полка с советами от друзей и групп (скрывается автоматически, если пуста)', true, markDirty);
      addSettingsSelect(COMP_LISTS, 'friends_startup_notify', 'Уведомления о советах друзей при запуске', 'Как показывать новые рекомендации от друзей', {
        popup_badge: 'Окно (1–3 совета) + бейдж в шапке',
        badge_only: 'Только бейдж в шапке',
        off: 'Выключено'
      }, 'popup_badge');
      addSettingsTrigger(COMP_LISTS, 'show_favorites_now', 'Показывать ряд «Избранное»', 'Выводить ваш список избранного на главной странице', true, markDirty);
      addSettingsTrigger(COMP_LISTS, 'track_ongoing_episodes', 'Новые серии онгоингов в «Смотрю сейчас»', 'Золотая плашка после досмотра последней серии торрента + автоподбор нового торрента', true, function (on) { if (on) checkWatchingNextEpisodes(true); });
      addSettingsTrigger(COMP_LISTS, 'auto_watch_new_seasons', 'Новые сезоны просмотренных → в «Смотрю сейчас»', 'Автоматически возвращать сериал на верхнюю полку при выходе нового сезона', true);
      addSettingsTrigger(COMP_LISTS, 'hide_watched', 'Скрывать просмотренное с главной', 'Убирать отмеченные как просмотренные фильмы и сериалы из подборок', true, markDirty);
      addSettingsTrigger(COMP_LISTS, 'hide_watching', 'Скрывать «Смотрю сейчас» из подборок', 'Не дублировать фильмы и сериалы из «Смотрю сейчас» в остальных рядах главной', true, markDirty);
      addSettingsTrigger(COMP_LISTS, 'auto_unfav_on_watched', 'Убирать из «Избранного» при отметке «Просмотрено»', 'Автоматически удалять фильм/сериал из избранного после просмотра', false);
      addSettingsTrigger(COMP_LISTS, 'simplify_lampa_menus', 'Упрощать меню Lampa (убирать лишнее в «Прочее»)', 'Скрывает лишние пункты левого и правого меню Lampa в компактный раздел «Прочее»', true, function () { if (typeof addLeftMenuButtons === 'function') addLeftMenuButtons(); if (typeof applyRightSettingsMenuSimplifier === 'function') applyRightSettingsMenuSimplifier(); });
      addSettingsTrigger(COMP_LISTS, 'split_east_asia_menu', 'Разделять «Восток и Азия» на 4 пункта в меню', 'Вынести Турецкое, Корейское, Индийское и Аниме отдельными пунктами в левом меню', false, function () { if (typeof addLeftMenuButtons === 'function') addLeftMenuButtons(); });
      // Детский режим управляется на уровне профиля (acc.isKids) — старый глобальный тумблер kids_mode убран во избежание конфликтов

      addSettingsButtons(COMP_LISTS, [{ name: '🔄 Запустить мастер первоначальной настройки', desc: 'Выбрать профиль, стартовую страницу и качество торрентов', onChange: function () { if (typeof closeSettingsCompletely === 'function') closeSettingsCompletely(); if (typeof openOnboardingWizard === 'function') setTimeout(function () { openOnboardingWizard({ mode: 'first_run' }); }, 80); } }]);
      addSettingsTitle(COMP_LISTS, 'Управление списками');
      addSettingsButtons(COMP_LISTS, [
        { id: 'favorites_list_btn', name: 'Список избранного', desc: 'Открыть и отредактировать сохранённые фильмы и сериалы', onChange: openFavoritesMenuSelect },
        { id: 'watched_list_btn', name: 'Список просмотренного', desc: 'Посмотреть отмеченные фильмы и вернуть нужные обратно', onChange: openWatchedMenuSelect },
        { id: 'watching_clear_btn', name: 'Очистить список «Смотрю сейчас»', desc: 'Удалить все карточки с верхней полки', onChange: confirmClearWatching },
        { id: 'favorites_clear_btn', name: 'Очистить список избранного', desc: 'Удалить все сохранённые карточки избранного', onChange: confirmClearFavorites },
        { id: 'watched_clear_btn', name: 'Очистить список просмотренного', desc: 'Удалить все отметки о просмотре', onChange: confirmClearWatched }
      ]);

      // === 4. СИНХРОНИЗАЦИЯ И ПРОФИЛИ ===
      addBackToMainParam(COMP_SYNC);
      addSettingsButtons(COMP_SYNC, [
        { id: 'sync_server_btn', name: 'Сервер синхронизации', desc: 'URL вашего сервера (например, https://nas.example.ts.net:8787)', onChange: function () {
          openSyncServerInput(function () { setTimeout(function () { syncAllAccounts({ reason: 'manual', manual: true }); }, 150); });
        } },
        { id: 'sync_login_btn', name: '🔑 Войти по ключу', desc: 'Авторизация по ключу доступа для синхронизации, друзей и рекомендаций', onChange: function () { if (typeof openLoginByKeyFlow === 'function') openLoginByKeyFlow(getActiveAccount()); } },
        { id: 'sync_tv_code_login_btn', name: '📺 Войти по 6-значному коду (ТВ)', desc: 'Быстрый вход на телевизоре по одноразовому коду с телефона или админки', onChange: function () { if (typeof openTvCodeLoginFlow === 'function') openTvCodeLoginFlow(getActiveAccount()); } },
        { id: 'sync_tv_code_issue_btn', name: '📲 Получить код для входа на ТВ', desc: 'Сгенерировать одноразовый 6-значный код (действует 5 минут)', onChange: function () { if (typeof openIssueTvCodeModal === 'function') openIssueTvCodeModal(getActiveAccount()); } },
        { id: 'sync_linked_profiles_btn', name: '🔗 Связанные профили (подтянуть / отвязать)', desc: 'Добавить на это устройство профили с других устройств или отвязать лишние (только для взрослых)', onChange: function () { if (typeof openLinkedProfilesSettingsMenu === 'function') openLinkedProfilesSettingsMenu(getActiveAccount()); } },
        { id: 'accounts_manage_btn', name: 'Управление профилями Торшера', desc: 'Добавить, настроить, переключить или удалить профили на устройстве', onChange: function () { if (typeof openManageProfilesMenu === 'function') openManageProfilesMenu(); else openAccountQuickMenu(); } }
      ]);
      addSettingsTrigger(COMP_SYNC, 'sync_ask_account', 'Спрашивать профиль при запуске Lampa', 'Если выключить — Lampa сразу откроется в последнем профиле (удобно, если детский профиль нужен только иногда)', true);
      addSettingsTrigger(COMP_SYNC, 'sync_hide_lampa_profile', 'Иконка аккаунта Торшера вместо профиля Lampa', 'Скрывать стандартную иконку профиля Lampa в шапке', true, updateHeaderAccountIcon);
      addSettingsButton(COMP_SYNC, 'sync_now_btn', 'Синхронизировать сейчас', 'Запустить обмен списками, просмотрами и таймкодами с сервером', function () {
        syncAllAccounts({ reason: 'manual', manual: true });
      });

      // === 5. ОБСЛУЖИВАНИЕ ===
      addBackToMainParam(COMP_MAINT);
      addSettingsButtons(COMP_MAINT, [
        { id: 'apply_now', name: 'Применить и обновить главную', desc: 'Очистить кэш и перерисовать главную с текущими настройками', onChange: applyAndRefreshHome },
        { id: 'clear_cache', name: 'Очистить кэш подборок', desc: 'Загрузить свежие списки фильмов и сериалов с TMDB', onChange: function () { clearCache(); noty('Кэш подборок очищен'); } }
      ]);

      addSettingsButtons(COMP_MAINT, [
        { id: 'backup_btn', name: 'Резервная копия (Экспорт / Импорт)', desc: 'Сохранить или восстановить списки и настройки в JSON', onChange: openBackupMenu },
        { id: 'diagnostics_btn', name: 'Диагностика и лог ошибок', desc: 'Просмотр и копирование последних предупреждений и ошибок плагина', onChange: openDiagnosticsMenu },
        { id: 'reset_all', name: 'Сбросить настройки по умолчанию', desc: 'Вернуть все категории, комбинацию, порядок рядов и окно выбора', onChange: resetAllSettings }
      ]);
      addSettingsTitle(COMP_MAINT, 'О плагине: Торшер ' + PLUGIN_VER + ' (beta)');
    } catch (e) {
      logWarn('addSettingsSection', e);
    }
  }

  function applyInitialMode() {
    currentMode = getTargetStartMode();
  }

  function init() {
    if (initialized) return;
    initialized = true;

    try {
      loadDiagLogFromStorage();
      installGlobalErrorCapture();
      injectStyles();
      applyTorsherVisualPrefs();
      playTorsherStartupAnimation();
      repairStoredCardLists();
      cleanupOrphanedTvFileViewHashes();
      if (typeof cleanupLegacyDownloadClientStorage === 'function') cleanupLegacyDownloadClientStorage();
      applyInitialMode();
      getWatchingList();
      getWatchingMap();
      getFavoritesList();
      getFavoritesMap();
      getWatchedMap();
      ensureBlocksLoadedForMeta();
      registerCustomApiSource();
      addSettingsSection();
      patchMainScreen();
      ensureDefaultAccount();
      if (typeof isActiveProfileKids === 'function' && isActiveProfileKids()) {
        currentMode = 'kids_home';
        try { if (typeof window.$ === 'function') $('body').addClass('ru-kids-profile'); } catch (eKidsInit) {}
      }
      setTimeout(function () { addLeftMenuButtons(); if (typeof installLeftMenuExitInterceptor === 'function') installLeftMenuExitInterceptor(); }, 500);
      setTimeout(function () { addLeftMenuButtons(); if (typeof installLeftMenuExitInterceptor === 'function') installLeftMenuExitInterceptor(); }, 1600);
      setTimeout(function () { if (typeof scheduleWatchingQualityPrefetch === 'function') scheduleWatchingQualityPrefetch(); }, 3200);
      setTimeout(function () { injectHeaderAccountButton(); if (typeof injectHeaderFriendsButton === 'function') injectHeaderFriendsButton(); applyTorsherVisualPrefs(); }, 600);
      setTimeout(function () { injectHeaderAccountButton(); if (typeof injectHeaderFriendsButton === 'function') injectHeaderFriendsButton(); applyTorsherVisualPrefs(); }, 1800);
      setTimeout(function () { if (typeof refreshFriendsAndRecs === 'function') refreshFriendsAndRecs({ allowPopup: true }); if (typeof isSocialConfigured === 'function' && !isSocialConfigured() && typeof maybeShowStartupRecsPopup === 'function') maybeShowStartupRecsPopup(); }, 2600);
      setTimeout(function () { if (typeof linkDeviceAccountsOnServer === 'function' && getAccountsList().length >= 2) linkDeviceAccountsOnServer(); if (typeof syncLinkedProfilesToServer === 'function' && getAccountsList().length >= 2) syncLinkedProfilesToServer(); }, 4500);
      setTimeout(function () { tagThreeDotHeaderIndicator(); syncMainHeaderTitle(); }, 1200);
      setTimeout(function () { tagThreeDotHeaderIndicator(); syncMainHeaderTitle(); }, 3200);
      hookAppEvents();
      hookPlaybackAndCardEvents();
      loadSeasonMetaCacheFromStorage();
      hookTimelineGoldenHighlight();
      initPublicParsers();
      patchSafeTmdbSeasons();
      patchParserFallback();
      registerTorrentSearchTab();
      if (typeof installTorsherSearchKeyboardHook === 'function') installTorsherSearchKeyboardHook();
      installTorsherSettingsBackGuard();
      installRightSettingsMenuSimplifier();
      if (typeof installExitModalProfileSwitcher === 'function') installExitModalProfileSwitcher();
      function scheduleIdleWhenNotTouching(fn, delayMs) {
        setTimeout(function runWhenIdle() {
          if (isUserTouching || (Date.now() - lastScrollAt < 600)) {
            setTimeout(runWhenIdle, 1500);
            return;
          }
          if (typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(function () { try { fn(); } catch (eIdle) {} }, { timeout: 3000 });
          } else {
            try { fn(); } catch (eIdle) {}
          }
        }, delayMs);
      }
      if (!isLiteMode()) {
        scheduleIdleWhenNotTouching(function () { checkWatchedSeriesForUpdates(false); }, 15000);
        scheduleIdleWhenNotTouching(checkWatchingNextEpisodes, 26000);
      }
      if (!window.__ru_periodic_sync_timer) {
        window.__ru_periodic_sync_timer = setInterval(function () {
          try {
            if (document.hidden || isUserTouching || (Date.now() - lastScrollAt < 1000)) return;
            if (isBlockingOverlayActive()) return;
            if (typeof requestBackgroundPull === 'function') requestBackgroundPull('periodic_idle', 180000);
            if (typeof refreshFriendsAndRecs === 'function') refreshFriendsAndRecs({ allowPopup: true, minIntervalMs: 180000 });
          } catch (ePer) {}
        }, 4 * 60 * 1000);
      }

      function continueAfterAccountPick() {
        if (typeof isActiveProfileKids === 'function' && isActiveProfileKids()) {
          currentMode = 'kids_home';
          setTimeout(ensureCustomMainIfNeeded, 300);
          return;
        }
        var sm = getStartMode();
        if (sm === 'ask') {
          startupSyncPending = true;
          scheduleStartupModeModal(550);
        } else if (sm !== 'standard') {
          setTimeout(ensureCustomMainIfNeeded, 350);
        }
      }

      var accs = getAccountsList();
      var runAfterSplash = function (fn) {
        if (typeof whenTorsherSplashReady === 'function') {
          whenTorsherSplashReady(fn);
        } else {
          setTimeout(fn, 1100);
        }
      };
      if (typeof shouldRunFirstOnboarding === 'function' && shouldRunFirstOnboarding()) {
        startupSyncPending = true;
        runAfterSplash(function () {
          openOnboardingWizard({ mode: 'first_run' });
        });
      } else if (accs.length >= 2 && getBool('sync_ask_account', true)) {
        // Не показываем главную и не перебиваем анимацию Торшера:
        // сразу после .welcome идёт заставка Торшера, а из-под неё бесшовно открывается «Кто смотрит?»
        startupSyncPending = true;
        runAfterSplash(function () {
          showAccountStartupModal(continueAfterAccountPick);
        });
      } else {
        var isKidsBoot = (typeof isActiveProfileKids === 'function' && isActiveProfileKids());
        var sm = isKidsBoot ? 'kids_home' : getStartMode();
        if (!isKidsBoot && sm === 'ask') {
          // Защита 1: не запускаем фоновую синхронизацию, пока открыто стартовое окно —
          // она стартует тихо сразу ПОСЛЕ выбора режима или истечения таймера.
          startupSyncPending = true;
          runAfterSplash(function () {
            scheduleStartupModeModal(120);
          });
        } else {
          if (isKidsBoot) currentMode = 'kids_home';
          if (isKidsBoot || sm !== 'standard') setTimeout(ensureCustomMainIfNeeded, 650);
          setTimeout(function () {
            syncAllAccounts({ reason: 'startup', manual: false });
          }, 1500);
        }
      }
    } catch (e) {
      logWarn('init', e);
    }
  }

  applyInitialMode();
  registerCustomApiSource();
  patchMainScreen();

  try {
    if (window.appready) init();
    else if (window.Lampa && Lampa.Listener) {
      Lampa.Listener.follow('app', function (e) {
        if (e.type === 'ready') init();
      });
    }
  } catch (e) {
    logWarn('bootstrap', e);
  }

})();
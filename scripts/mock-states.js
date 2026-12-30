// ============================================
// Oracle Party — Mock States for Visual QA
// Defines mock DOM content for every screen state.
// Used by screenshot.js --state=<name> to render
// screens with realistic fake data.
//
// IMPORTANT: inject() runs inside the browser via page.evaluate().
// Only serializable data can be passed via injectArgs.
// Helper functions must be defined INSIDE inject().
// ============================================

const PLAYERS = [
  { id: '1', name: 'ArchaeologistAnna', color: '#C2785C', emoji: '🏛️', isHost: true },
  { id: '2', name: 'TimeTraveler42', color: '#5C8DC2', emoji: '⏳', isCohost: true },
  { id: '3', name: 'QuizMasterMax', color: '#7C5CC2', emoji: '🧠' },
  { id: '4', name: 'HistoryBuff', color: '#5CC27C', emoji: '📜' },
  { id: '5', name: 'ScienceNerd99', color: '#C25C8D', emoji: '🔬' },
  { id: '6', name: 'WildCardWilma', color: '#C2A85C', emoji: '🃏' },
];

const CATEGORIES = [
  { icon: '⏳', hiero: '𓋹', label: 'History', key: 'history', count: 287 },
  { icon: '⚗️', hiero: '𓂀', label: 'Science', key: 'science', count: 195 },
  { icon: '🌿', hiero: '𓅃', label: 'Nature', key: 'nature', count: 142 },
  { icon: '📜', hiero: '𓅝', label: 'Arts & Literature', key: 'arts-literature', count: 168 },
  { icon: '🏛️', hiero: '𓀭', label: 'Culture & Society', key: 'culture-society', count: 124 },
  { icon: '🎬', hiero: '𓇼', label: 'Pop Culture', key: 'pop-culture', count: 156 },
  { icon: '🌍', hiero: '𓈉', label: 'World Geography', key: 'world-geography', count: 132 },
  { icon: '💻', hiero: '𓊝', label: 'Technology', key: 'technology', count: 98 },
  { icon: '⚽', hiero: '𓃗', label: 'Sports', key: 'sports', count: 110 },
  { icon: '🍕', hiero: '𓎿', label: 'Food', key: 'food', count: 87 },
  { icon: '🧩', hiero: '𓃻', label: 'Logic', key: 'logic', count: 64 },
  { icon: '🃏', hiero: '𓆣', label: 'Wild Card', key: 'wild-card', count: 169 },
];

// Helper: the avatar function as a string so inject functions can include it
const AVATAR_FN = `function av(p, extra) { return '<div class="avatar' + (extra || '') + '" style="background:' + p.color + '">' + p.emoji + '</div>'; }`;
const AVATAR_WRAP_FN = `function aw(p) { return '<div class="avatar-wrap">' + av(p) + '</div>'; }`;
const HELPERS = AVATAR_FN + '\n' + AVATAR_WRAP_FN;

// Wraps an inject body string so helpers are available
function makeInject(bodyFn) {
  // We return a function that receives serializable args
  return bodyFn;
}


// A podium mock: players, a per-round history ending on `finals`, and the real
// module drawing it. `me` is the index of this phone's player in score order.
function podiumState({ finals, me = 0 }) {
  return {
    page: 'game',
    screen: 'podium-screen',
    injectArgs: () => ({ P: PLAYERS, finals, me }),
    inject: async ({ P, finals, me }) => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      window.__podiumSpeed = 1e6;   // straight to the final frame
      const { state } = await import('/js/game/state.js');
      const { showPodium } = await import('/js/game/podium.js');
      const TOTAL = 8;
      const titles = ['Keeper of Secrets', 'Student of the Ages', 'Guest', 'Novice', 'Guest', 'Novice'];
      const players = finals.map((f, i) => ({
        id: 'p' + i, display_name: P[i].name, avatar_color: P[i].color, avatar_emoji: P[i].emoji, title: titles[i],
      }));
      const answers = [];
      players.forEach((p, i) => {
        // a plausible climb: the regular rounds add up to a positive total, the
        // final wager lands the real final score
        const before = Math.max(4, finals[i] > 0 ? Math.round(finals[i] * 0.8) : 10 - i);
        let left = before;
        for (let q = 0; q < TOTAL; q++) {
          const step = q === TOTAL - 1 ? left : Math.min(left, Math.round(before / TOTAL) + ((q + i) % 3 === 0 ? 1 : 0));
          answers.push({ player_id: p.id, question_number: q, score_earned: step });
          left -= step;
        }
        answers.push({ player_id: p.id, question_number: TOTAL, score_earned: finals[i] - before });
      });
      state.room = { ...(state.room || {}), playerId: players[me].id };
      state.totalQuestions = TOTAL;
      const scores = Object.fromEntries(players.map((p, i) => [p.id, finals[i]]));
      showPodium({ sorted: players, scores, allAnswers: answers });
      await new Promise(r => setTimeout(r, 150));
    },
  };
}

// The results screen — rows and carousel built by the REAL
// js/game/results-view.js, the same way the podium mocks use podium.js. The
// hand-built rows this replaces drifted from the app more than once.
function resultsState({ n = 6, favs = 0, more = 0, hostReview = true }) {
  return {
    page: 'game',
    screen: 'results-screen',
    injectArgs: () => ({ P: PLAYERS, n, favs, more, hostReview }),
    inject: async ({ P, n, favs, more, hostReview }) => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const { resultsRowsHtml, favouritesHtml, wireFavouriteDots, fitScoreboard } = await import('/js/game/results-view.js');
      document.getElementById('results-category').textContent = '⏳ History';
      const finals = [62, 55, 48, 35, 28, 22];
      const fw = [20, -10, 10, 0, -20, 10];
      const titles = ['Keeper of Secrets', 'Student of the Ages', 'Guest', 'Novice', 'Guest', 'Novice'];
      const players = P.slice(0, n).map((p, i) => ({
        id: p.id, display_name: p.name, avatar_color: p.color, avatar_emoji: p.emoji,
        title: titles[i], is_host: !!p.isHost, _score: finals[i], _fw: fw[i],
      }));
      document.getElementById('results-list').innerHTML = resultsRowsHtml(players, {
        scoreOf: p => p._score, fwDeltaOf: p => p._fw, meId: players[Math.min(2, n - 1)].id,
      });
      const fav = document.getElementById('results-favourites');
      const cards = [
        { question: 'What mythical creature is half human and half horse?', answer: 'a very confused horse', who: 'TimeTraveler42', claps: 4 },
        { question: 'Which ancient wonder was located in the city of Babylon?', answer: 'the one with all the plants hanging off it, you know the one', who: 'ArchaeologistAnna', claps: 2 },
        { question: 'What is the capital of Australia?', answer: 'Sydney (wrong, I know)', who: 'MaximilianTheGreat99', claps: 2 },
      ].slice(0, favs);
      if (cards.length) {
        fav.innerHTML = favouritesHtml(cards, more);
        fav.style.display = '';
        wireFavouriteDots(fav);
      }
      if (hostReview) {
        const row = document.getElementById('reveal-host-review');
        document.getElementById('results-host-review-slot').appendChild(row);
        row.style.display = '';
      }
      fitScoreboard();
    },
  };
}

export const STATES = {
  // ==========================================
  // INDEX.HTML
  // ==========================================
  'splash': {
    page: 'index',
    screen: 'splash',
    inject: () => {},
  },

  'home': {
    page: 'index',
    screen: 'home',
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      // Render dock contents for screenshots
      const avatar = document.getElementById('home-avatar');
      if (avatar && !avatar.textContent.trim()) {
        avatar.textContent = 'J';
        avatar.classList.add('home__dock-btn--initial');
      }
      const themeBtn = document.getElementById('theme-toggle');
      if (themeBtn && !themeBtn.textContent.trim()) {
        const isDark = document.documentElement.getAttribute('data-theme') && document.documentElement.getAttribute('data-theme') !== 'light';
        themeBtn.textContent = isDark ? '☀️' : '🌙';
      }
      // Spawn floating category glyphs for visual QA
      const emoji = ['⏳','⚗️','🌿','📜','🏛️','🎬','🌍','💻','⚽','🍕','🧩','🃏'];
      const hiero = ['𓋹','𓂀','𓅃','𓅝','𓀭','𓇼','𓈉','𓊝','𓃗','𓎿','𓃻','𓆣'];
      const allGlyphs = [...emoji, ...hiero];
      const container = document.getElementById('home-glyphs');
      if (container && !container.children.length) {
        const placed = [];
        for (let i = 0; i < 18; i++) {
          const g = document.createElement('span');
          const isHiero = i % allGlyphs.length >= emoji.length;
          g.className = 'home__glyph' + (isHiero ? ' home__glyph--hiero' : '');
          g.textContent = allGlyphs[i % allGlyphs.length];
          let left, top, attempts = 0;
          do {
            left = 2 + Math.random() * 94;
            top = 3 + Math.random() * 90;
            attempts++;
          } while (attempts < 15 && placed.some(p => Math.hypot(p[0] - left, p[1] - top) < 5));
          placed.push([left, top]);
          g.style.left = `${left}%`;
          g.style.top = `${top}%`;
          g.style.fontSize = `${22 + Math.random() * 10}px`;
          g.style.animationDelay = `${Math.random() * 8}s`;
          g.style.animationDuration = `${8 + Math.random() * 8}s`;
          container.appendChild(g);
        }
      }
    },
  },

  // ==========================================
  // HOST.HTML
  // ==========================================
  'category-grid': {
    page: 'host',
    screen: 'category-screen',
    injectArgs: () => CATEGORIES,
    inject: (cats) => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const html = cats.map(c => `
        <button class="category-card" data-category="${c.key}" data-hiero="${c.hiero}">
          <div class="category-card__icon-wrap"><span class="category-card__icon">${c.icon}</span></div>
          <div class="category-card__name">${c.label}</div>
          <div class="category-card__count">${c.count} Qs</div>
          <div class="category-card__plays">0 plays</div>
        </button>
      `).join('');
      const grid = document.getElementById('category-grid');
      if (!grid) return;
      grid.style.gap = '';
      grid.innerHTML = html;
      // MutationObserver locks content against host.js async overwrites
      const obs = new MutationObserver(() => {
        if (grid.children.length !== cats.length) grid.innerHTML = html;
      });
      obs.observe(grid, { childList: true });
    },
  },

  'watermark-all': {
    page: 'host',
    screen: 'category-screen',
    injectArgs: () => CATEGORIES,
    inject: (cats) => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      function renderAll() {
        const grid = document.getElementById('category-grid');
        if (!grid) return;
        // Use real CSS dimensions — no overrides. Cards scroll naturally.
        grid.style.gridTemplateColumns = '';
        grid.style.gap = '';
        grid.innerHTML = cats.map(c => `
          <button class="category-card" data-category="${c.key}" data-hiero="${c.hiero}">
            <div class="category-card__icon-wrap"><span class="category-card__icon">${c.icon}</span></div>
            <div class="category-card__name">${c.label}</div>
            <div class="category-card__count">${c.count} Qs</div>
            <div class="category-card__plays">0 plays</div>
          </button>
        `).join('');
      }
      renderAll();
      // Re-render after host.js overwrites (it runs async)
      setTimeout(renderAll, 100);
      setTimeout(renderAll, 200);
    },
  },

  'host-settings': {
    page: 'host',
    screen: 'settings-screen',
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const cat = document.getElementById('selected-category');
      if (cat) {
        cat.querySelector('.selected-category__icon').textContent = '⏳';
        cat.querySelector('.selected-category__name').textContent = 'History';
        cat.querySelector('.selected-category__count').textContent = '287 questions';
      }
    },
  },

  'subcategory-drill': {
    page: 'host',
    screen: 'category-screen',
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const grid = document.getElementById('category-grid');
      if (grid) grid.style.display = 'none';
      const subView = document.getElementById('subcategory-view');
      if (subView) subView.style.display = '';
      const title = document.getElementById('subcategory-view__title');
      if (title) title.textContent = '⏳ History';
      const options = document.getElementById('subcategory-view__options');
      if (options) {
        const subs = [
          { icon: '🏛️', label: 'All History', count: 287, all: true },
          { icon: '🏺', label: 'Ancient', count: 84 },
          { icon: '⚔️', label: 'Medieval', count: 62 },
          { icon: '🏰', label: 'Early Modern', count: 48 },
          { icon: '🏭', label: 'Modern', count: 58 },
          { icon: '🌐', label: 'World History', count: 35 },
        ];
        options.innerHTML = subs.map(s =>
          '<div class="subcategory-row' + (s.all ? ' subcategory-row--all' : '') + '">' +
          '<span class="subcategory-row__icon">' + s.icon + '</span>' +
          '<span class="subcategory-row__label">' + s.label + '</span>' +
          '<span class="subcategory-row__count">' + s.count + '</span>' +
          '</div>'
        ).join('');
      }
    },
  },

  // ==========================================
  // JOIN.HTML
  // ==========================================
  'join-empty': {
    page: 'join',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const empty = document.getElementById('public-games-empty');
      if (empty) empty.classList.remove('hidden');
    },
  },

  'join-public-games': {
    page: 'join',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const container = document.getElementById('public-games');
      if (!container) return;
      // Three hosts, three states of reputation, because they render as three
      // different things and only rendering one leaves the others unreviewed:
      // measured and good, measured and POOR (the only coloured case), and a
      // host with no account or no ratings — which must read as "new host" and
      // never as 0%.
      const games = [
        { host: 'CaptainTrivia', icon: '⏳', cat: 'History \u00b7 10Q \u00b7 30s', code: 'ABCD', players: '4 players', statusClass: 'lobby', statusText: 'In Lobby',
          rep: '<span class="host-rep">92% \u00b7 48 ratings</span>' },
        { host: 'QuizWhiz', icon: '⚗️', cat: 'Science \u00b7 15Q \u00b7 45s', code: 'EFGH', players: '2 players', statusClass: 'lobby', statusText: 'In Lobby',
          rep: '<span class="host-rep host-rep--poor">31% \u00b7 13 ratings</span>' },
        { host: 'BrainStorm', icon: '🃏', cat: 'Wild Card \u00b7 20Q \u00b7 30s', code: 'IJKL', players: '6 players', statusClass: 'playing', statusText: 'In Progress',
          rep: '<span class="host-rep host-rep--none">new host</span>' },
      ];
      container.innerHTML = games.map(g => `
        <button class="public-game-row" data-code="${g.code}">
          <span class="public-game-row__icon">${g.icon}</span>
          <div class="public-game-row__info">
            <div class="public-game-row__host">${g.host}'s game &middot; ${g.rep}</div>
            <div class="public-game-row__category">${g.cat}</div>
          </div>
          <div class="public-game-row__meta">
            <div class="public-game-row__code">${g.code}</div>
            <div class="public-game-row__players">${g.players}</div>
            <div class="public-game-row__status public-game-row__status--${g.statusClass}">${g.statusText}</div>
          </div>
        </button>
      `).join('');
    },
  },

  // ==========================================
  // LOBBY.HTML
  // ==========================================
  // THE LOBBY'S GAME SETTINGS SHEET, which had no mock at all — so nothing had
  // ever rendered it and two faults shipped: the category row was dropped into
  // a TWO-COLUMN grid and ellipsised "Animals" to "Ani…", and six groups spaced
  // at --space-xl ran the sheet past the bottom of a phone, cut mid-section with
  // the lobby's gold Start Game button showing through the scrim underneath.
  // Both were photographed on a real device. "A page with no mock is a page
  // nobody is checking" — this file records that three times already.
  'lobby-settings': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    inject: () => {
      const modal = document.getElementById('settings-modal');
      if (!modal) return;
      modal.style.display = '';
      modal.classList.add('active');
      // Mirrors renderSettingsCategory() in js/lobby.js — one row, tapped to
      // open the picker. Change them together.
      const grid = document.getElementById('settings-category-grid');
      if (grid) {
        grid.innerHTML = `
          <div class="category-sheet-row selected" id="settings-category-tap" style="cursor:pointer;">
            <span class="category-sheet-row__icon">\u{1F981}</span>
            <span class="category-sheet-row__label">Animals</span>
            <span class="category-sheet-row__chevron">\u203A</span>
          </div>`;
      }
      // One option selected in each group, as the real sheet always has.
      const pick = { whoCanJoin: 'anyone', questionsPerGame: '10', questionTimer: '30', autoProceed: '0' };
      for (const [group, value] of Object.entries(pick)) {
        const g = document.querySelector(`.toggle-group[data-setting="${group}"]`);
        if (!g) continue;
        g.querySelectorAll('.toggle-option').forEach(b => {
          b.classList.toggle('active', b.dataset.value === value);
        });
      }
    },
  },

  // A PLAYER opening the lobby's settings (owner, 2026-10-28): the same modal,
  // read-only. Mirrors fillReadonlySettings() in js/lobby.js — change together.
  'lobby-settings-player': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-settings',
    inject: () => {
      const modal = document.getElementById('settings-modal');
      modal.querySelectorAll('[data-chaos-setting]').forEach(el => el.classList.remove('hidden'));
      modal.querySelectorAll('[data-setting="chaos"] .toggle-option').forEach(o => o.classList.toggle('active', o.dataset.value === '1'));
      modal.classList.add('is-readonly');
      const title = modal.querySelector('.modal__title');
      title.textContent = 'Room Settings';
      const by = document.createElement('p');
      by.className = 'room-settings__by';
      by.textContent = 'Set by the host · ArchaeologistAnna';
      title.after(by);
      modal.querySelectorAll('.toggle-group[data-setting]').forEach(group => {
        const v = document.createElement('div');
        v.className = 'room-settings__value';
        v.textContent = (group.querySelector('.toggle-option.active')?.textContent || '').trim();
        group.before(v);
      });
      document.getElementById('btn-close-settings').textContent = 'Close';
    },
  },

  'lobby-waiting': {
    page: 'lobby',
    screen: 'lobby-screen',
    injectArgs: () => PLAYERS,
    inject: (P) => {
      function av(p, x) { return '<div class="avatar' + (x||'') + '" style="background:' + p.color + '">' + p.emoji + '</div>'; }
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');

      document.getElementById('lobby-category-icon').textContent = '⏳';
      document.getElementById('lobby-category').textContent = 'History';
      document.getElementById('lobby-code').textContent = 'ABCD';
      // Mirrors updateSettingsLine() in js/lobby.js.
      document.getElementById('lobby-settings-line').innerHTML = '<span>10 Qs</span><span>30s</span>';
      const sb = document.getElementById('btn-settings');
      if (sb) sb.classList.remove('hidden');

      // Mirrors _renderPlayerItem() in js/lobby.js exactly.
      //
      // This used to emit `.player-row` / `.player-row__name`, which appear in
      // neither the app nor the stylesheet — so every lobby screenshot showed
      // unstyled markup that has never shipped. A row that overflowed by 71px
      // in a real game reviewed as perfect here, because this was not a lobby.
      // If _renderPlayerItem changes, change this in the same commit.
      function row(p, opts) {
        opts = opts || {};
        const badges = [];
        // A CROWN, not the word — same as the app. The co-host's is smaller and
        // desaturated, so the two differ by more than colour. It goes in its
        // OWN column, reserved on every row, so the honk button and the ready
        // dot line up down the whole list.
        let roleCrown = '';
        if (opts.roleBadge && p.isHost) roleCrown = '<span class="role-crown" role="img" aria-label="Host" title="Host">\u{1F451}</span>';
        else if (opts.roleBadge && p.isCohost && !p.isBot) roleCrown = '<span class="role-crown role-crown--cohost" role="img" aria-label="Co-host" title="Co-host">\u{1F451}</span>';
        // Ready is one dot in two states, and it is suppressed for host and
        // co-host, who have no ready toggle. Same as the app.
        if (!p.isHost && !p.isBot) {
          const label = opts.ready ? 'Ready' : 'Not ready';
          badges.push('<span class="ready-dot' + (opts.ready ? ' ready-dot--on' : '')
            + '" role="img" aria-label="' + label + '" title="' + label + '"></span>');
        }
        // A bot carries one badge and nothing else — no ready state, no title.
        if (p.isBot) {
          badges.length = 0;
          badges.push('<span class="badge badge--bot">Bot</span>');
        }
        // Line 2 is the title and nothing else. NOBODY IS BLANK — a guest has
        // no profile and therefore no title, and reads "Guest".
        const sub = p.isBot ? '' :
          '<span class="player-title">' + (p.titleHtml || p.title || 'Guest') + '</span>';
        // The host sees action buttons on everyone but themselves — and on a
        // bot, only the remove button. Host and co-host are for humans.
        // ONE CO-HOST: the OFFER (☆) is hidden while the room has one, and only
        // the current co-host keeps a button (★, to take it back). This lobby
        // has a co-host, so no other row shows a star — which is why the
        // ordinary player rows here carry two buttons and not three, and why
        // this mock is the only place that shape gets measured.
        // THE ROW KEEPS THE HONK BUTTON AND NOTHING ELSE. Making somebody
        // co-host or host now lives in that player's profile card — see
        // roleActionsFor in js/lobby.js — which is what lets every row stay on
        // one compact line with room for the name. The bot's ✕ stays: its row
        // has no name pressure and nothing else to carry.
        const actions = p.isHost ? '' : p.isBot
          ? '<button class="icon-btn remove-bot-btn" aria-label="Remove bot">✕</button>'
          : '<button class="honk-btn" aria-label="Quack">\u{1F986}</button>';
        // Badges and buttons live in one right-hand block: a row in the
        // players list, a COLUMN in the hosts list (badge above the buttons,
        // which is what lets a co-host's name show in full). Same markup for
        // both — the stacking is a CSS rule on the list, not a shape the JS
        // decides, so these two can never disagree about it.
        return '<div class="player-item">'
          + '<div class="avatar-wrap">' + av(p) + '</div>'
          + '<div class="name-stack"><span class="player-item__name">' + p.name + '</span>'
          + '<span class="name-substack">' + sub + '</span></div>'
          + '<div class="player-item__right">'
          + '<span class="player-item__role">' + roleCrown + '</span>'
          + '<span class="player-item__badges">' + badges.join('') + '</span>'
          + '<span class="player-item__actions">' + actions + '</span>'
          + '</div></div>';
      }

      // THE MIX ON LINE 2 IS THE POINT, and it is what the robot playtests
      // cannot produce: a signed-in player who has built a title, a signed-in
      // player who has not (and therefore reads "Novice"), and a guest (who has
      // no profile at all, and reads "Guest"). All three widths in one list.
      const host = { ...P[0], isHost: true, title: 'Keeper of Secrets',
        // Coloured words, as titleWordsHtml draws them, so the sweep measures them.
        titleHtml: '<span class="title-word" data-rarity="rare">Mighty</span> <span class="title-word" data-rarity="epic">Multicellular</span> <span class="title-word" data-rarity="legendary">Guru</span>' };
      const cohost = { ...P[1], isCohost: true, title: 'Novice' };
      document.getElementById('host-list').innerHTML =
        row(host, { roleBadge: true, roomHasCohost: true })
        + row(cohost, { roleBadge: true, roomHasCohost: true });

      document.getElementById('player-list').innerHTML = [
        { ...P[2], title: 'Novice' },
        { ...P[3] },
        { ...P[4], title: 'Student of the Ages' },
        { ...P[5] },
        // A practice bot sits in the same list as everyone else, so its row has
        // to fit the same budget. It is here because a bot row that was never
        // previewed is a bot row nobody measured.
        { name: 'Practice Bot', color: '#6b7280', emoji: '\u{1F916}', isBot: true },
      ].map(p => row(p, { ready: false, roomHasCohost: true })).join('');

      // The host's add-bot button is hidden once the room has one, exactly as
      // renderAddBotButton() does it — so this state previews the "already has
      // a bot" case and lobby-ready below previews the other.
      const addBot = document.getElementById('btn-add-bot');
      if (addBot) addBot.classList.add('hidden');

      const chat = document.getElementById('chat-drawer-messages');
      if (chat) {
        // Mirrors appendChatMessage() in js/lobby.js.
        function bubble(p, text, hearts) {
          return '<div class="chat-bubble">'
            + '<div class="chat-bubble__header">' + av(p, ' avatar--chat')
            + '<div class="chat-bubble__name">' + p.name + '</div></div>'
            + '<div class="chat-bubble__body"><div class="chat-bubble__text">' + text + '</div>'
            + '<div class="chat-bubble__hearts"><button class="heart-btn" aria-label="Heart">&hearts;</button>'
            + '<span class="heart-count' + (hearts ? '' : ' hidden') + '">' + (hearts || 0) + '</span>'
            + '</div></div></div>';
        }
        // A LONG URL IS IN HERE ON PURPOSE. A link has no spaces, so its
        // min-content width is the whole string, and the message pane scrolls
        // on the X axis rather than wrapping unless the text is told it may
        // break anywhere. Reported from a live game: "when a long url is posted
        // in the chatbox u can drag all the way to the right but it shouldn't
        // be scrollable." Nothing had ever previewed a message longer than a
        // sentence, so nothing could measure it.
        //
        // THE PATH SEGMENT IS ONE UNBROKEN RUN OF LETTERS AND DIGITS ON
        // PURPOSE. Chromium will happily break a URL after a "/" or a "-", so a
        // realistic-looking link with hyphens in it wraps by itself and the
        // check passes whatever the CSS says. This one has nowhere to break.
        chat.innerHTML = bubble(P[2], 'Ready to go! 🎉', 2)
          + bubble(P[0], 'https://oracleparty.github.io/j/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789AbCdEfGhIjKl', 0)
          + bubble(P[5], "Let's do this! 💪", 1);
      }

      const startBtn = document.getElementById('btn-start-game');
      if (startBtn) startBtn.classList.remove('hidden');
    },
  },

  // A room part-way through an evening: two games played, so the cumulative
  // Room Scores tally is showing. It lives on the room now (migration 038)
  // rather than in each phone's sessionStorage, and .room-score-row had never
  // been rendered by the sweep in any state.
  'lobby-room-scores': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    injectArgs: () => PLAYERS,
    inject: (P) => {
      const section = document.getElementById('room-scores');
      const list = document.getElementById('room-scores-list');
      if (!section || !list) return;
      section.style.display = '';
      const tally = [[P[0].name, 128], [P[2].name, 96], [P[3].name, 71], [P[1].name, -14]];
      list.innerHTML = tally.map(([name, score], i) =>
        `<div class="room-score-row${i === 0 ? ' room-score-row--me' : ''}">
          <span class="room-score-row__rank">${i + 1}</span>
          <span class="room-score-row__name">${name}</span>
          <span class="room-score-row__score">${score} pts</span>
        </div>`).join('');
    },
  },

  // NO LONGER IN THIS ROOM.
  //
  // Seventh time this file gets a state because CLAUDE.md keeps recording that
  // a page with no mock is a page nobody is checking. This sheet is the only
  // thing a removed player ever sees, it carries the longest strings the lobby
  // has, and it has to fit alongside the two buttons under it.
  'lobby-removed': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    inject: () => {
      const modal = document.getElementById('removed-modal');
      if (!modal) return;
      // The base lobby state hides every .modal-overlay inline, and an inline
      // display:none beats the .active class whatever the stylesheet says —
      // the same thing that made a first version of this mock render a lobby
      // with no sheet on it at all.
      modal.style.display = '';
      document.getElementById('removed-title').textContent = 'Removed by the host';
      document.getElementById('removed-body').textContent = '';
      modal.classList.add('active');
    },
  },

  // ...and the kicked half, which is a DIFFERENT sheet: a longer sentence and
  // no way back. Both, because a mock of only one passes on a build where the
  // ban is never reported and every removal offers a Rejoin button.
  'lobby-kicked': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    inject: () => {
      const modal = document.getElementById('removed-modal');
      if (!modal) return;
      modal.style.display = '';
      document.getElementById('removed-title').textContent = 'Kicked by the host';
      document.getElementById('removed-body').textContent = '';
      document.getElementById('removed-rejoin').classList.add('hidden');
      modal.classList.add('active');
    },
  },

  'lobby-ready': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    inject: () => {
      // LIGHT THE DOTS. The base state renders one for every ordinary player,
      // so this flips the ones that exist rather than creating any — which is
      // the whole point of the dot: the two states are the same element, so a
      // mock cannot preview a lobby where one of them is unreachable.
      //
      // This loop has been wrong twice, in both directions: it once converted a
      // "Not Ready" badge that no longer existed (previewing a lobby in which
      // nobody could ever be ready), and then appended a badge the app does not
      // build. Flipping a class on an element the base state emits is the shape
      // that cannot drift.
      document.querySelectorAll('#player-list .ready-dot').forEach(dot => {
        dot.classList.add('ready-dot--on');
        dot.setAttribute('aria-label', 'Ready');
        dot.setAttribute('title', 'Ready');
      });

      // The no-bot half of the lobby: the bot's row goes and the host's
      // add-bot button appears. Both halves have to be previewed somewhere or
      // one of them is never measured — the button was invisible in every
      // state until this was added, so the sweep had nothing to check.
      const bot = document.querySelector('#player-list .badge--bot');
      if (bot) bot.closest('.player-item').remove();
      const addBot = document.getElementById('btn-add-bot');
      if (addBot) addBot.classList.remove('hidden');
    },
  },

  // An away player, and specifically an away CO-HOST — the combination that
  // overflowed this row by 71px in August and made the whole page draggable
  // sideways. "Away" replaces the Ready badge rather than joining it, so the
  // budget is unchanged, but that has to be measured rather than asserted.
  // WHAT EVERYBODY ELSE SEES, and until now nothing rendered it. A non-host has
  // no per-player controls at all — no co-host star, no crown, no remove-bot ✕
  // — so every row carries at most a honk button, and the Start button becomes
  // Ready Up. That is the view MOST people in the room are looking at, and "a
  // page with no mock is a page nobody is checking" applies to it exactly.
  'lobby-as-player': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    inject: () => {
      // Strip the host-only controls, exactly as _renderPlayerItem omits them
      // when room.isHost is false.
      document.querySelectorAll('#host-list .cohost-btn, #player-list .cohost-btn, '
        + '#host-list .transfer-host-btn, #player-list .transfer-host-btn, '
        + '.remove-bot-btn').forEach(b => b.remove());
      // The viewer is QuizMasterMax, so his row loses its honk button and gains
      // "(You)"; the host's row GAINS one, since he is no longer looking at
      // himself.
      const rows = [...document.querySelectorAll('#player-list .player-item')];
      const me = rows[0];
      if (me) {
        const honk = me.querySelector('.honk-btn');
        if (honk) honk.remove();
        const nm = me.querySelector('.player-item__name');
        if (nm) nm.textContent = nm.textContent + ' (You)';
      }
      const hostRow = document.querySelector('#host-list .player-item');
      if (hostRow && !hostRow.querySelector('.honk-btn')) {
        const b = document.createElement('button');
        b.className = 'honk-btn'; b.setAttribute('aria-label', 'Quack');
        b.textContent = '\u{1F986}';
        hostRow.querySelector('.player-item__actions').appendChild(b);
      }
      // A non-host readies up rather than starting.
      const start = document.getElementById('btn-start-game');
      if (start) { start.textContent = 'Ready Up'; start.classList.remove('btn-primary'); start.classList.add('btn-secondary'); }
      const addBot = document.getElementById('btn-add-bot');
      if (addBot) addBot.classList.add('hidden');
      const gear = document.getElementById('btn-settings');
      if (gear) gear.classList.add('hidden');
    },
  },

  'lobby-away': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    inject: () => {
      // THE CO-HOST LIVES IN #host-list, and this loop read #player-list only —
      // so the state whose whole comment says "specifically an away CO-HOST"
      // had never once rendered one. Another mock quietly describing something
      // it does not draw. Both lists now, with the HOST left alone so a normal
      // row sits beside the faded ones for comparison.
      const rows = [
        ...document.querySelectorAll('#host-list .player-item'),
        ...document.querySelectorAll('#player-list .player-item'),
      ];
      // AWAY REPLACES THE DOT rather than joining it, exactly as
      // _renderPlayerItem does — the away branch runs first and the dot branch
      // is its `else`. The bot is skipped (it is never away) and the host is
      // left alone so the list still shows a normal row beside the faded ones.
      for (const row of rows) {
        const strip = row.querySelector('.player-item__badges');
        if (!strip) continue;
        if (strip.querySelector('.badge--host, .badge--bot')) continue;
        // A co-host is on line 2 now, so its strip is EMPTY — which is exactly
        // the row this state exists to measure. Do not read an empty strip as
        // "not a player".
        row.classList.add('player-item--away');
        const dot = strip.querySelector('.ready-dot');
        if (dot) dot.remove();
        // The crown is not offered for somebody who is away — same as the app,
        // and it is what makes an away CO-HOST fit at 375px at all. Without
        // this the mock previews a row 31px wider than the one that ships.
        const crown = row.querySelector('.transfer-host-btn');
        if (crown) crown.remove();
        const away = document.createElement('span');
        away.className = 'badge badge--away';
        away.textContent = 'Away';
        strip.appendChild(away);
      }
    },
  },

  // ==========================================
  // GAME.HTML — Question
  // ==========================================
  // The create-room settings for a Draft room: the Spin row is shown.
  'host-settings-spin': {
    page: 'host',
    screen: 'settings-screen',
    inherits: 'host-settings',
    inject: () => {
      document.querySelector('.selected-category__icon').textContent = '🗳️';
      document.querySelector('.selected-category__name').textContent = 'Draft';
      document.querySelector('.selected-category__count').textContent = '';
      document.querySelectorAll('[data-spin-setting]').forEach(el => el.classList.remove('hidden'));
    },
  },

  // Lobby: the host's category sheet, with Draft and Random above the list.
  // Mirrors openLobbyCategorySheet() + showLobbySpinEntries() in js/lobby.js.
  'lobby-category-sheet': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    inject: () => {
      const rows = [['⏳', 'History', 1], ['⚗️', 'Science', 1], ['🌿', 'Nature', 1], ['📜', 'Arts & Literature', 1],
        ['🏛️', 'Culture & Society', 1], ['🎬', 'Pop Culture', 1], ['🌍', 'World Geography', 1], ['💻', 'Technology', 1],
        ['⚽', 'Sports', 1], ['🍕', 'Food', 1], ['🧩', 'Logic', 1], ['🃏', 'Wild Card', 1]];
      document.getElementById('category-sheet-list').innerHTML = rows.map(([icon, label, drill]) => `
        <div class="category-sheet-row">
          <span class="category-sheet-row__icon">${icon}</span>
          <span class="category-sheet-row__label">${label}</span>
          ${drill ? '<span class="category-sheet-row__chevron">›</span>' : ''}
        </div>`).join('');
      document.getElementById('lobby-spin-entries').classList.remove('hidden');
      document.querySelector('#lobby-spin-entries [data-spin-kind="draft"]').classList.add('draft-entry--selected');
      document.getElementById('category-sheet').classList.add('active');
    },
  },

  // Lobby settings in a Draft room: the Spin switch under the category row.
  'lobby-settings-spin': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-settings',
    inject: () => {
      document.querySelector('#settings-category-grid .category-sheet-row__icon').textContent = '🗳️';
      document.querySelector('#settings-category-grid .category-sheet-row__label').textContent = 'Draft';
      document.querySelectorAll('#settings-modal [data-spin-setting]').forEach(el => el.classList.remove('hidden'));
    },
  },

  // Host side: Draft and Random above the category grid. The JS un-hides them
  // once the database can save a move and a spin (082).
  'category-grid-draft': {
    page: 'host',
    screen: 'category-screen',
    inherits: 'category-grid',
    inject: () => {
      document.getElementById('spin-entries')?.classList.remove('hidden');
    },
  },

  // Category draft, lobby: everyone's moves as chips and this player's own.
  // Markup mirrors renderDraft() in js/lobby.js — change both together.
  'lobby-draft': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    inject: () => {
      const face = (n, hue) => `<div class="avatar avatar--guest draft-face" style="background:hsl(${hue},45%,45%);">${n}</div>`;
      const chip = (kind, emoji, title, faces, state) => `<span class="draft-chip draft-chip--${kind}" title="${title}">
        <span class="draft-chip__emoji" aria-hidden="true">${emoji}</span>
        <span class="draft-chip__faces">${faces}</span>
        <span class="draft-chip__state">${state}</span></span>`;
      document.getElementById('lobby-category-icon').textContent = '🗳️';
      document.getElementById('lobby-category').textContent = 'Draft';
      document.getElementById('draft-bar').classList.remove('hidden');
      document.getElementById('draft-chips').innerHTML =
        chip('ban', '⏳', 'History', face('D', 280), 'out') +
        chip('want', '⚗️', 'Science', face('A', 10) + face('Q', 150), '×2') +
        chip('even', '⚽', 'Sports', face('B', 210) + face('C', 130), 'even');
      const btn = document.getElementById('btn-draft-move');
      btn.textContent = '👍 ⚗️ Science';
      btn.classList.add('draft-bar__btn--made');
    },
  },

  // A Random lobby with vetoes: chips are vetoes only, and the button says Veto.
  'lobby-random-veto': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    inject: () => {
      const face = (n, hue) => `<div class="avatar avatar--guest draft-face" style="background:hsl(${hue},45%,45%);">${n}</div>`;
      const chip = (emoji, title, faces) => `<span class="draft-chip draft-chip--ban" title="${title}">
        <span class="draft-chip__emoji" aria-hidden="true">${emoji}</span>
        <span class="draft-chip__faces">${faces}</span>
        <span class="draft-chip__state">out</span></span>`;
      document.getElementById('lobby-category-icon').textContent = '🎰';
      document.getElementById('lobby-category').textContent = 'Random';
      document.getElementById('lobby-settings-line').innerHTML = '<span>10 Qs</span><span>30s</span><span>Every question</span>';
      const bar = document.getElementById('draft-bar');
      bar.classList.remove('hidden');
      bar.querySelector('.draft-bar__title').innerHTML = '<span aria-hidden="true">🎰</span> Random';
      document.getElementById('draft-chips').innerHTML = chip('⏳', 'History', face('D', 280)) + chip('⚽', 'Sports', face('B', 210) + face('C', 130));
      document.getElementById('btn-draft-move').textContent = 'Veto';
    },
  },
  // Its sheet: Veto only; with nine vetoed, the last two cannot be chosen.
  'lobby-random-veto-sheet': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-random-veto',
    inject: () => {
      const face = (n, hue) => `<div class="avatar avatar--guest draft-face" style="background:hsl(${hue},45%,45%);">${n}</div>`;
      const tiles = [
        ['history', '⏳', 'History', 'ban', face('D', 280)], ['science', '⚗️', 'Science', 'ban', face('E', 20)],
        ['nature', '🌿', 'Nature', 'ban', face('F', 60)], ['arts-literature', '📜', 'Arts & Lit', 'ban', face('G', 100)],
        ['culture-society', '🏛️', 'Culture', 'ban', face('H', 140)], ['pop-culture', '🎬', 'Pop Culture', 'ban', face('I', 180)],
        ['world-geography', '🌍', 'Geography', 'ban', face('J', 220)], ['technology', '💻', 'Tech', 'ban', face('K', 260)],
        ['sports', '⚽', 'Sports', 'ban', face('B', 210)], ['food', '🍕', 'Food', 'locked'], ['logic', '🧩', 'Logic', 'locked'],
      ];
      document.querySelector('#draft-sheet .bottom-sheet__title').textContent = 'Random';
      document.getElementById('draft-tiles').innerHTML = tiles.map(([key, emoji, label, status, faces]) =>
        `<button type="button" class="draft-tile draft-tile--${status}" data-draft-category="${key}"${status === 'locked' ? ' disabled' : ''}>
          <span class="draft-tile__emoji" aria-hidden="true">${emoji}</span>
          <span class="draft-tile__label">${label}</span>
          <span class="draft-tile__faces">${faces || ''}</span></button>`).join('');
      document.getElementById('draft-actions').innerHTML = '';
      document.getElementById('draft-sheet').classList.add('active');
    },
  },
  'lobby-random-veto-pick': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-random-veto',
    inject: () => {
      const face = (n, hue) => `<div class="avatar avatar--guest draft-face" style="background:hsl(${hue},45%,45%);">${n}</div>`;
      const tiles = [
        ['history', '⏳', 'History', 'ban', face('D', 280)], ['science', '⚗️', 'Science'], ['nature', '🌿', 'Nature'],
        ['arts-literature', '📜', 'Arts & Lit'], ['culture-society', '🏛️', 'Culture'], ['pop-culture', '🎬', 'Pop Culture'],
        ['world-geography', '🌍', 'Geography'], ['technology', '💻', 'Tech', 'selected'],
        ['sports', '⚽', 'Sports', 'ban', face('B', 210) + face('C', 130)], ['food', '🍕', 'Food'], ['logic', '🧩', 'Logic'],
      ];
      document.querySelector('#draft-sheet .bottom-sheet__title').textContent = 'Random';
      document.getElementById('draft-tiles').innerHTML = tiles.map(([key, emoji, label, status, faces]) =>
        `<button type="button" class="draft-tile${status ? ' draft-tile--' + status : ''}" data-draft-category="${key}">
          <span class="draft-tile__emoji" aria-hidden="true">${emoji}</span>
          <span class="draft-tile__label">${label}</span>
          <span class="draft-tile__faces">${faces || ''}</span></button>`).join('');
      document.getElementById('draft-actions').innerHTML =
        '<button type="button" class="draft-act draft-act--ban" data-draft-kind="ban">🚫 Veto Tech</button>';
      document.getElementById('draft-sheet').classList.add('active');
    },
  },

  // The same lobby before anybody has moved: the empty line and the gold button.
  'lobby-draft-empty': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    inject: () => {
      document.getElementById('lobby-category-icon').textContent = '🗳️';
      document.getElementById('lobby-category').textContent = 'Draft';
      document.getElementById('draft-bar').classList.remove('hidden');
      document.getElementById('draft-chips').classList.add('hidden');
    },
  },

  // The move sheet, with a category chosen. Mirrors renderDraftSheet().
  'lobby-draft-sheet': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-draft',
    inject: () => {
      const face = (n, hue) => `<div class="avatar avatar--guest draft-face" style="background:hsl(${hue},45%,45%);">${n}</div>`;
      const tiles = [
        ['history', '⏳', 'History', 'ban', face('D', 280)], ['science', '⚗️', 'Science', 'want', face('A', 10) + face('Q', 150)],
        ['nature', '🌿', 'Nature'], ['arts-literature', '📜', 'Arts & Lit'], ['culture-society', '🏛️', 'Culture'],
        ['pop-culture', '🎬', 'Pop Culture'], ['world-geography', '🌍', 'Geography'], ['technology', '💻', 'Tech'],
        ['sports', '⚽', 'Sports', 'even', face('B', 210) + face('C', 130)], ['food', '🍕', 'Food', null, '', true], ['logic', '🧩', 'Logic'],
      ];
      document.getElementById('draft-tiles').innerHTML = tiles.map(([key, emoji, label, status, faces, selected]) =>
        `<button type="button" class="draft-tile${status ? ' draft-tile--' + status : ''}${selected ? ' draft-tile--selected' : ''}" data-draft-category="${key}">
          <span class="draft-tile__emoji" aria-hidden="true">${emoji}</span>
          <span class="draft-tile__label">${label}</span>
          <span class="draft-tile__faces">${faces || ''}</span></button>`).join('');
      document.getElementById('draft-actions').innerHTML = `
        <button type="button" class="draft-act draft-act--want" data-draft-kind="want">👍 Want Food</button>
        <button type="button" class="draft-act draft-act--ban" data-draft-kind="ban">🚫 Veto Food</button>
        <button type="button" class="draft-act draft-act--clear" data-draft-kind="clear">Clear</button>`;
      document.getElementById('draft-sheet').classList.add('active');
    },
  },

  // The category wheel in front of the countdown, mid-spin and landed.
  // Markup mirrors spinTilesHtml() in js/game/category-spin.js.
  'category-spin': {
    page: 'game',
    screen: 'countdown-screen',
    inject: () => {
      const tiles = [
        // History and Sports were banned: only subjects in play are drawn.
        ['science', '⚗️', 'Science', 'want', 2], ['nature', '🌿', 'Nature'],
        ['arts-literature', '📜', 'Arts & Lit'], ['culture-society', '🏛️', 'Culture'], ['pop-culture', '🎬', 'Pop Culture', 'lit'],
        ['world-geography', '🌍', 'Geography'], ['technology', '💻', 'Tech'],
        ['food', '🍕', 'Food', 'want', 1], ['logic', '🧩', 'Logic'],
      ];
      const overlay = document.getElementById('category-spin-overlay');
      overlay.querySelector('.category-spin__tiles').innerHTML = tiles.map(([key, emoji, label, status, blocks]) =>
        `<div class="draft-tile${status === 'ban' ? ' draft-tile--ban' : ''}${status === 'want' ? ' draft-tile--want' : ''}${status === 'lit' ? ' draft-tile--lit' : ''}" data-spin-category="${key}">
          <span class="draft-tile__emoji" aria-hidden="true">${emoji}</span>
          <span class="draft-tile__label">${label}</span>
          <span class="draft-tile__pips">${'<i></i>'.repeat(blocks || 0)}</span></div>`).join('');
      overlay.classList.remove('hidden');
    },
  },
  'category-spin-landed': {
    page: 'game',
    screen: 'countdown-screen',
    inherits: 'category-spin',
    inject: () => {
      const overlay = document.getElementById('category-spin-overlay');
      overlay.querySelectorAll('.draft-tile--lit').forEach(t => t.classList.remove('draft-tile--lit'));
      overlay.querySelector('[data-spin-category="science"]').classList.add('draft-tile--won');
      overlay.classList.add('category-spin--landed');
      overlay.querySelector('.category-spin__final').textContent = '⚗️ Science';
    },
  },

  // Random with vetoes leaving five subjects: the short last row is centred.
  'category-spin-few': {
    page: 'game',
    screen: 'countdown-screen',
    inject: () => {
      const tiles = [['science', '⚗️', 'Science'], ['nature', '🌿', 'Nature'], ['pop-culture', '🎬', 'Pop Culture', 'lit'],
        ['food', '🍕', 'Food'], ['logic', '🧩', 'Logic']];
      const overlay = document.getElementById('category-spin-overlay');
      overlay.querySelector('.category-spin__tiles').innerHTML = tiles.map(([key, emoji, label, status]) =>
        `<div class="draft-tile${status === 'lit' ? ' draft-tile--lit' : ''}" data-spin-category="${key}">
          <span class="draft-tile__emoji" aria-hidden="true">${emoji}</span>
          <span class="draft-tile__label">${label}</span>
          <span class="draft-tile__pips"></span></div>`).join('');
      overlay.classList.remove('hidden');
    },
  },

  // "Spin: Every question": the subject card before a question's clock, rolling
  // and landed. Mirrors playSubjectCard() in js/game/category-spin.js.
  'subject-card': {
    page: 'game',
    screen: 'question-screen',
    inject: () => {
      const card = document.getElementById('subject-card');
      card.querySelector('.subject-card__kicker').textContent = 'Question 3';
      card.querySelector('.subject-card__emoji').textContent = '🌍';
      card.querySelector('.subject-card__label').textContent = 'World Geography';
      card.classList.remove('hidden');
    },
  },
  'subject-card-landed': {
    page: 'game',
    screen: 'question-screen',
    inherits: 'subject-card',
    inject: () => {
      const card = document.getElementById('subject-card');
      card.querySelector('.subject-card__emoji').textContent = '⚗️';
      card.querySelector('.subject-card__label').textContent = 'Science';
      card.classList.add('subject-card--landed');
    },
  },

  'question-fresh': {
    page: 'game',
    screen: 'question-screen',
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      document.getElementById('question-category').textContent = '⏳ History';
      document.getElementById('question-progress').textContent = 'Question 3 of 10';
      document.getElementById('question-text').textContent = 'What ancient wonder was located in the city of Babylon?';
      document.getElementById('timer-text').textContent = '30';
      document.getElementById('timer-bar').style.width = '100%';
      const grid = document.getElementById('wager-grid');
      let html = '';
      for (let i = 1; i <= 10; i++) {
        let cls = 'wager-btn';
        if (i === 1) cls += ' wager-btn--correct';
        else if (i === 2) cls += ' wager-btn--incorrect';
        html += '<button class="' + cls + '">' + i + '</button>';
      }
      grid.innerHTML = html;
    },
  },

  // A 20-question game, the longest the host can choose: four rows of wagers.
  // Reported 2026-10-27 with a photograph — the fourth row sat under the pinned
  // answer box with empty space above it. No mock had ever drawn more than 15.
  'question-20-wagers': {
    page: 'game',
    screen: 'question-screen',
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      document.getElementById('question-category').textContent = '🍔 Food & Drink';
      document.getElementById('question-progress').textContent = 'Question 1 of 20';
      document.getElementById('question-text').textContent = 'Which country is the origin of the cocktail Mojito?';
      document.getElementById('timer-text').textContent = '30';
      document.getElementById('timer-bar').style.width = '100%';
      const grid = document.getElementById('wager-grid');
      let html = '';
      for (let i = 1; i <= 20; i++) html += '<button class="wager-btn">' + i + '</button>';
      grid.innerHTML = html;
      grid.classList.add('wager-grid--many');   // renderWagerGrid's rule: more than 10
    },
  },

  'question-mid-timer': {
    page: 'game',
    screen: 'question-screen',
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      document.getElementById('question-category').textContent = '⏳ History';
      document.getElementById('question-progress').textContent = 'Question 3 of 10';
      document.getElementById('question-text').textContent = 'What ancient wonder was located in the city of Babylon?';
      document.getElementById('timer-text').textContent = '14';
      document.getElementById('timer-bar').style.width = '47%';
      const grid = document.getElementById('wager-grid');
      let html = '';
      for (let i = 1; i <= 10; i++) {
        let cls = 'wager-btn';
        if (i === 1) cls += ' wager-btn--correct';
        else if (i === 2) cls += ' wager-btn--incorrect';
        else if (i === 7) cls += ' wager-btn--selected';
        html += '<button class="' + cls + '">' + i + '</button>';
      }
      grid.innerHTML = html;
    },
  },

  'question-submitted': {
    page: 'game',
    screen: 'question-screen',
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      document.getElementById('question-category').textContent = '⏳ History';
      document.getElementById('question-progress').textContent = 'Question 3 of 10';
      document.getElementById('question-text').textContent = 'What ancient wonder was located in the city of Babylon?';
      document.getElementById('timer-text').textContent = '8';
      document.getElementById('timer-bar').style.width = '27%';
      const grid = document.getElementById('wager-grid');
      let html = '';
      for (let i = 1; i <= 10; i++) {
        let cls = 'wager-btn';
        if (i === 1) cls += ' wager-btn--correct';
        else if (i === 2) cls += ' wager-btn--incorrect';
        else if (i === 7) cls += ' wager-btn--selected';
        html += '<button class="' + cls + '">' + i + '</button>';
      }
      grid.innerHTML = html;
      document.getElementById('answer-input').value = 'Hanging Gardens';
      document.getElementById('answer-input').disabled = true;
      document.getElementById('btn-submit-answer').disabled = true;
      document.getElementById('submit-status').classList.remove('hidden');
    },
  },

  'question-final': {
    page: 'game',
    screen: 'question-screen',
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      document.getElementById('question-category').textContent = '⏳ History';
      document.getElementById('question-progress').textContent = 'Final Question';
      document.getElementById('question-text').textContent = 'In what year did the Library of Alexandria suffer its most devastating fire?';
      document.getElementById('timer-text').textContent = '30';
      document.getElementById('timer-bar').style.width = '100%';
      document.getElementById('wager-grid').style.display = 'none';
      const label = document.querySelector('.wager-label');
      if (label) label.style.display = 'none';
    },
  },

  // ==========================================
  // GAME.HTML — Reveal
  // ==========================================
  // The flag menu itself, open: an absolutely positioned panel hanging under a
  // button, so its length and width both need looking at on the smallest phone.
  'reveal-flag-menu': {
    page: 'game',
    screen: 'reveal-screen',
    inherits: 'reveal-answers',
    inject: () => {
      const fb = document.getElementById('reveal-feedback');
      if (!fb) return;
      fb.style.display = '';
      fb.classList.remove('reveal__feedback--faded');
      const menu = fb.querySelector('.feedback-flag-menu');
      if (menu) menu.style.display = '';
    },
  },

  // Flagging a question as "Other", with the free-text box open. The flag is
  // already saved by the time this shows; the note is the follow-up. This state
  // exists because .feedback-flag-menu and .feedback-flag-note had never once
  // been rendered open by the layout sweep, on a phone-width screen where a
  // floating panel is exactly the thing that overflows.
  'reveal-flag-other': {
    page: 'game',
    screen: 'reveal-screen',
    inherits: 'reveal-answers',
    inject: () => {
      const fb = document.getElementById('reveal-feedback');
      if (!fb) return;
      fb.style.display = '';
      fb.classList.remove('reveal__feedback--faded');
      // The reason menu CLOSES when a reason is picked, so it is not open at
      // the same time as the note box. Rendering both was fiction, and the
      // sweep's covered-control check said so: the Send button sat underneath
      // the "Ambiguous" option, which cannot happen in the real flow.
      const menu = fb.querySelector('.feedback-flag-menu');
      if (menu) menu.style.display = 'none';
      const flagBtn = fb.querySelector('.feedback-btn[data-type="flag"]');
      if (flagBtn) flagBtn.classList.add('feedback-btn--active');
      const note = document.getElementById('feedback-flag-note');
      if (note) {
        note.style.display = '';
        const input = document.getElementById('feedback-flag-note-input');
        if (input) input.value = 'The answer key says Kennedy but JFK should count';
      }
    },
  },

  'reveal-answers': {
    page: 'game',
    screen: 'reveal-screen',
    injectArgs: () => PLAYERS,
    inject: (P) => {
      function av(p) { return '<div class="avatar" style="background:' + p.color + '">' + p.emoji + '</div>'; }
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');

      document.getElementById('reveal-category').textContent = '⏳ History';
      document.getElementById('reveal-progress').textContent = 'Question 3 of 10';
      document.getElementById('reveal-question-text').textContent = 'What ancient wonder was located in the city of Babylon?';
      document.getElementById('reveal-answer').textContent = 'Hanging Gardens';
      // The MEASURED form, which is the longest this line ever gets — a band
      // plus the sample it rests on. reveal.js used to hide this element
      // outright; the slot had been in game.html from the beginning and was
      // never once filled.
      const diffEl = document.getElementById('reveal-difficulty');
      diffEl.className = 'reveal__difficulty';
      diffEl.dataset.band = 'very-hard';
      diffEl.dataset.measured = 'true';
      diffEl.style.display = '';
      diffEl.innerHTML = '<span class="reveal__difficulty-label">Very Hard</span>'
        + '<span class="reveal__difficulty-detail">18% get this right, from 124 plays</span>';
      const fb = document.getElementById('reveal-feedback');
      if (fb) fb.style.display = '';

      // CLAPS ARE ON THIS STATE, not a separate one, because the default reveal
      // is what the sweep measures on every run and a control nothing renders
      // is a control nobody is checking.
      //
      // `clap` is the count and `mine` is whether this phone clapped it, so
      // every state the button can be in appears once: untouched, clapped by
      // others, clapped by you, and — on the row that is YOURS — absent
      // altogether, which is the case that proves nothing shifts when it is
      // missing. The long answer is deliberately the longest thing this line
      // ever holds, since the button and the text share a row now.
      const answers = [
        { p: P[0], a: 'Hanging Gardens', c: true, w: 7, clap: 0, mine: false },
        { p: P[1], a: 'Colossus', c: false, w: 5, clap: 3, mine: true },
        // Was 'hanging gardens of babylon', which sat within a couple of pixels
        // of the line at 320 wide: one line here, two on CI's fonts, so the
        // ragged-row check depended on the runner (2026-10-28). Wrapping is
        // checked by --stress, which puts a long answer on EVERY row.
        { p: P[2], a: 'gardens of babylon', c: true, w: 8, clap: 1, mine: false },
        { p: P[3], a: 'The Hanging Gardens', c: true, w: 3, clap: 0, mine: false, me: true },
        { p: P[4], a: 'Tower of Babel', c: false, w: 6, clap: 12, mine: false },
        { p: P[5], a: 'Gardens of Babylon', c: true, w: 4, clap: 0, mine: false },
      ];

      document.getElementById('reveal-answers').innerHTML = answers.map(x => {
        const cc = x.c ? 'answer-row__answer--correct' : 'answer-row__answer--incorrect';
        const wc = x.c ? 'answer-row__wager--correct' : 'answer-row__wager--incorrect';
        const badge = x.p.isHost ? ' <span class="badge badge--host">Host</span>' : '';
        // Matches clapBtnHtml byte for byte in structure; if that changes, this
        // changes in the same commit or the sweep reviews markup nobody ships.
        const clapBtn = x.me
          ? '<span class="clap-slot" aria-hidden="true"><span class="clap-btn__icon">&#x1F44F;</span><span class="clap-btn__count"></span></span>' :
          '<button class="clap-btn' + (x.mine ? ' clap-btn--mine' : '') + '" aria-pressed="' + (x.mine ? 'true' : 'false') + '">' +
          '<span class="clap-btn__icon">&#x1F44F;</span>' +
          '<span class="clap-btn__count">' + (x.clap || '') + '</span></button>';
        return '<div class="answer-row">' +
          '<div class="answer-row__top"><div class="avatar-wrap">' + av(x.p) + '</div>' +
          '<span class="answer-row__name">' + x.p.name + badge + '</span>' +
          '<span class="answer-row__wager ' + wc + '">' + x.w + '</span></div>' +
          '<div class="answer-row__bottom"><span class="answer-row__answer ' + cc + '">' + x.a + '</span>' +
          clapBtn + '</div>' +
          '</div>';
      }).join('');

      document.getElementById('btn-next-question').classList.remove('hidden');
    },
  },

  // ONE ROW, HOLDING THE LONGEST ANSWER THIS SCREEN CAN EVER SHOW.
  //
  // It is one row on purpose. The job here is the thing the default state
  // cannot check — an answer long enough to wrap, sharing its line with a clap
  // button, without pushing the button off the edge or making the page
  // draggable sideways. List UNIFORMITY is the default state's job, and mixing
  // the two costs both: a single wrapping row among short ones makes the list
  // legitimately ragged (a two-line answer IS taller), so the sweep would
  // report a fault that is not one, and the RAGGED check would have to be
  // softened on this list to shut it up. That check is exactly what caught the
  // clap button making a row WITHOUT one 10px shorter than every other row, so
  // it is worth more than the convenience of one mixed state.
  //
  // Six long rows was the first attempt and it failed for a reason worth
  // keeping: equal character counts are not equal widths in a proportional
  // font, so one string wrapped to three lines where the rest made two and the
  // state reported itself ragged.
  'reveal-long-answers': {
    page: 'game',
    screen: 'reveal-screen',
    inherits: 'reveal-answers',
    inject: () => {
      const rows = [...document.querySelectorAll('#reveal-answers .answer-row')];
      rows.slice(1).forEach(r => r.remove());
      const a = rows[0] && rows[0].querySelector('.answer-row__answer');
      if (a) a.textContent = 'the hanging gardens of babylon, or possibly the ones at nineveh, nobody is really sure';
    },
  },

  'reveal-with-fun-fact': {
    page: 'game',
    screen: 'reveal-screen',
    inherits: 'reveal-answers',
    inject: () => {
      const ff = document.getElementById('reveal-fun-fact');
      if (ff) {
        ff.textContent = 'Some historians debate whether the Hanging Gardens actually existed — no definitive archaeological evidence has been found.';
        ff.style.display = '';
      }
    },
  },

  // The host-review row, which exists on no other reveal state and appears only
  // on the FINAL round. It sits under the question feedback and means something
  // completely different, so the two have to be looked at together — that is
  // the whole reason it is labelled and ruled off.
  //
  // The FLAG is no longer here: reporting a host moved to the profile card
  // (mock state `profile-card-report`), because a third icon inches from the
  // question feedback, wearing the same glyphs, made tapping the wrong pair
  // silently wrong.
  'reveal-host-review': {
    page: 'game',
    screen: 'reveal-screen',
    inherits: 'reveal-answers',
    inject: () => {
      const row = document.getElementById('reveal-host-review');
      if (!row) return;
      row.style.display = '';
      const down = row.querySelector('[data-host-vote="down"]');
      if (down) down.classList.add('feedback-btn--active');
    },
  },

  // REPORTING A HOST, on the profile card, with the reason menu open. A page
  // with no mock is a page nobody is checking — the flagged-queue row shipped
  // months of unstyled markup for exactly that reason — and this control is
  // brand new, so it has never been rendered by the sweep at any width.
  'profile-card-report': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    inject: () => {
      const sheet = document.createElement('div');
      sheet.id = 'profile-card-sheet';
      sheet.className = 'modal-overlay active';
      sheet.innerHTML = `
        <div class="modal profile-card">
          <div id="profile-card-content">
            <div class="profile-card__header">
              <div class="profile-card__avatar"></div>
              <div class="profile-card__name">Alexandra<span class="profile-card__tag">#4821</span></div>
              <div class="profile-card__title">Ancient Chronicler</div>
            </div>
            <p class="host-rep">As host: 71% would play again \u00b7 14 ratings</p>
            <div class="profile-card__report">
              <button class="profile-card__report-btn">Report this host</button>
              <div class="profile-card__report-menu">
                <button data-report-reason="unfair_judging">Unfair judging</button>
                <button data-report-reason="abusive">Abusive</button>
                <button data-report-reason="ended_early">Ended the game early</button>
                <button data-report-reason="other">Other</button>
              </div>
              <p class="profile-card__report-done"></p>
            </div>
            <div class="profile-card__actions">
              <button class="btn btn-secondary btn-block">Add Friend</button>
            </div>
          </div>
        </div>`;
      document.body.appendChild(sheet);
    },
  },

  // THE HOST'S CONTROLS OVER A PLAYER, which moved off the lobby row and into
  // this card. Nothing rendered them until this state existed, and a control
  // with no mock is a control nobody is measuring — the lesson that has cost
  // this project a bare back arrow and an unstyled flag row already.
  'lobby-player-card': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    inject: () => {
      const sheet = document.createElement('div');
      sheet.id = 'profile-card-sheet';
      sheet.className = 'modal-overlay active';
      sheet.innerHTML = `
        <div class="modal profile-card">
          <div id="profile-card-content">
            <div class="profile-card__header">
              <div class="profile-card__avatar"></div>
              <div class="profile-card__name">QuizMasterMax<span class="profile-card__tag">#1042</span></div>
              <div class="profile-card__title">Novice</div>
            </div>
            <!-- THE STATS AND THE HOST RATING ARE PART OF THIS CARD, and the
                 first version of this mock left them out — so the screenshot
                 showed an almost empty sheet and the owner reasonably asked why
                 so little was on it. A mock that renders LESS than the app is
                 the same fault as one that renders more. -->
            <div class="profile-card__stats">
              <div><div class="profile-card__stat-value">14</div><div class="profile-card__stat-label">Games</div></div>
              <div><div class="profile-card__stat-value">5</div><div class="profile-card__stat-label">Wins</div></div>
              <div><div class="profile-card__stat-value">36%</div><div class="profile-card__stat-label">Win Rate</div></div>
              <div><div class="profile-card__stat-value">Science</div><div class="profile-card__stat-label">Best</div></div>
            </div>
            <div class="profile-card__radar radar" id="mock-card-radar"></div>
            <!-- The lifetime clap total. A TOTAL ONLY here, on the owner's
                 decision, and only when it is above zero — so this mock shows
                 the case that has something to draw. -->
            <p class="profile-card__claps">&#x1F44F; 23 claps received</p>
            <p class="host-rep host-rep--none">No host ratings yet</p>
            <!-- THE FULL HOST CASE: five buttons. The first version of this
                 mock showed three, which is what a NON-host with a friend
                 request sees — so the tallest card the app can build was never
                 measured. -->
            <!-- THE FULL HOST CASE: four controls in one row. An earlier
                 version of this mock showed three full-width buttons, which is
                 what a NON-host with a friend request sees — so the busiest
                 card the app can build was never measured. -->
            <div class="profile-card__roles">
              <button class="role-btn"><span class="role-btn__icon">\u{1F451}</span><span class="role-btn__label">Host</span></button>
              <button class="role-btn"><span class="role-btn__icon">\u2605</span><span class="role-btn__label">Co-host</span></button>
              <button class="role-btn"><span class="role-btn__icon">\u2715</span><span class="role-btn__label">Remove</span></button>
              <button class="role-btn role-btn--danger"><span class="role-btn__icon">\u26D4</span><span class="role-btn__label">Kick</span></button>
            </div>
            <div class="profile-card__actions">
              <button class="btn btn-secondary btn-block">Add Friend</button>
            </div>
          </div>
        </div>`;
      document.body.appendChild(sheet);

      // The chart, drawn the same way renderRadarSvg does it. `inject` is
      // serialised into the browser and cannot import, so the geometry is
      // inlined here exactly as the profile-stats mock inlines it — if
      // renderRadarSvg changes, BOTH move in the same commit. The point of
      // having it here at all is that the sweep then measures a card with a
      // chart in it, which is the shape that actually ships.
      const AX = [
        ['⏳', 0.81], ['⚗️', 0.64], ['🌿', 0.0], ['📜', 0.42],
        ['🏛️', 0.55], ['🎬', 0.43], ['🌍', 0.0], ['💻', 0.71],
        ['⚽', 0.18], ['🍕', 0.0], ['🧩', 0.6], ['🃏', 0.33],
      ];
      const V = 100, R = 34, LR = 44, C = V / 2, n = AX.length;
      const pts = (val, radius) => AX.map((a, i) => {
        const ang = (i / n) * Math.PI * 2 - Math.PI / 2;
        const r = (val === null ? a[1] : val) * radius;
        return `${(C + Math.cos(ang) * r).toFixed(2)},${(C + Math.sin(ang) * r).toFixed(2)}`;
      }).join(' ');
      const rings = [0.25, 0.5, 0.75, 1].map(f => `<polygon class="radar__ring" points="${pts(f, R)}"/>`).join('');
      const spokes = pts(1, R).split(' ').map(p =>
        `<line class="radar__spoke" x1="${C}" y1="${C}" x2="${p.split(',')[0]}" y2="${p.split(',')[1]}"/>`).join('');
      const dots = pts(null, R).split(' ').map((p, i) => AX[i][1] > 0
        ? `<circle class="radar__dot" cx="${p.split(',')[0]}" cy="${p.split(',')[1]}" r="1.6"/>` : '').join('');
      const labels = pts(1, LR).split(' ').map((p, i) =>
        `<text class="radar__label${AX[i][1] > 0 ? '' : ' radar__label--untried'}" x="${p.split(',')[0]}" y="${p.split(',')[1]}" text-anchor="middle" dominant-baseline="central">${AX[i][0]}</text>`).join('');
      const played = pts(null, R).split(' ').filter((_, i) => AX[i][1] > 0).join(' ');
      document.getElementById('mock-card-radar').innerHTML =
        `<svg viewBox="0 0 ${V} ${V}" role="img" aria-label="Proficiency by category">${rings}${spokes}<polygon class="radar__shape" points="${played}"/>${dots}${labels}</svg>`;
    },
  },

  // THE BOT'S CARD. Its chart comes from its stated skill rather than from any
  // history — a bot has no account and nothing it does is recorded, so there is
  // nothing to accumulate. Today that skill is one flat number, so every axis is
  // equal and the shape is an even twelve-sided figure. That evenness IS the
  // finding: it is what a bot with no per-category strengths honestly looks
  // like, and it is why this card is worth rendering before those strengths
  // exist rather than after.
  'lobby-bot-card': {
    page: 'lobby',
    screen: 'lobby-screen',
    inherits: 'lobby-waiting',
    inject: () => {
      const sheet = document.createElement('div');
      sheet.id = 'profile-card-sheet';
      sheet.className = 'modal-overlay active';
      sheet.innerHTML = `
        <div class="modal profile-card">
          <div id="profile-card-content">
            <div class="profile-card__header">
              <div class="profile-card__avatar"></div>
              <div class="profile-card__name">Practice Bot</div>
            </div>
            <div class="profile-card__radar radar" id="mock-bot-radar"></div>
            <p class="profile-card__guest-hint">Practice bot</p>
            <div class="profile-card__roles">
              <button class="role-btn role-btn--danger"><span class="role-btn__icon">\u2715</span><span class="role-btn__label">Remove</span></button>
            </div>
          </div>
        </div>`;
      document.body.appendChild(sheet);

      // Same geometry as renderRadarSvg — inject() is serialised and cannot
      // import, exactly as lobby-player-card and profile-stats already inline
      // it. If renderRadarSvg changes, all three move in the same commit.
      const EMOJI = ['⏳','⚗️','🌿','📜','🏛️','🎬','🌍','💻','⚽','🍕','🧩','🃏'];
      const AX = EMOJI.map(e => [e, 0.5]);
      const V = 100, R = 34, LR = 44, C = V / 2, n = AX.length;
      const pts = (val, radius) => AX.map((a, i) => {
        const ang = (i / n) * Math.PI * 2 - Math.PI / 2;
        const r = (val === null ? a[1] : val) * radius;
        return `${(C + Math.cos(ang) * r).toFixed(2)},${(C + Math.sin(ang) * r).toFixed(2)}`;
      }).join(' ');
      const rings = [0.25, 0.5, 0.75, 1].map(f => `<polygon class="radar__ring" points="${pts(f, R)}"/>`).join('');
      const spokes = pts(1, R).split(' ').map(p =>
        `<line class="radar__spoke" x1="${C}" y1="${C}" x2="${p.split(',')[0]}" y2="${p.split(',')[1]}"/>`).join('');
      const dots = pts(null, R).split(' ').map(p =>
        `<circle class="radar__dot" cx="${p.split(',')[0]}" cy="${p.split(',')[1]}" r="1.6"/>`).join('');
      const labels = pts(1, LR).split(' ').map((p, i) =>
        `<text class="radar__label" x="${p.split(',')[0]}" y="${p.split(',')[1]}" text-anchor="middle" dominant-baseline="central">${AX[i][0]}</text>`).join('');
      document.getElementById('mock-bot-radar').innerHTML =
        `<svg viewBox="0 0 ${V} ${V}" role="img" aria-label="Proficiency by category">${rings}${spokes}<polygon class="radar__shape" points="${pts(null, R)}"/>${dots}${labels}</svg>`;
    },
  },

  'reveal-host-override': {
    page: 'game',
    screen: 'reveal-screen',
    inherits: 'reveal-answers',
    inject: () => {
      const disq = document.getElementById('btn-disqualify-round');
      if (disq) disq.classList.remove('hidden');
      // Flip second answer (incorrect → correct) to simulate host override
      const rows = document.querySelectorAll('.answer-row');
      if (rows[1]) {
        const answer = rows[1].querySelector('.answer-row__answer');
        if (answer) {
          answer.classList.remove('answer-row__answer--incorrect');
          answer.classList.add('answer-row__answer--correct');
        }
        const wager = rows[1].querySelector('.answer-row__wager');
        if (wager) {
          wager.classList.remove('answer-row__wager--incorrect');
          wager.classList.add('answer-row__wager--correct');
        }
      }
    },
  },

  // ==========================================
  // GAME.HTML — Scores
  // ==========================================
  'scores-animated': {
    page: 'game',
    screen: 'scores-screen',
    injectArgs: () => PLAYERS,
    inject: (P) => {
      function av(p) { return '<div class="avatar" style="background:' + p.color + '">' + p.emoji + '</div>'; }
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');

      document.getElementById('scores-category').textContent = '⏳ History';
      document.getElementById('scores-progress').textContent = 'Question 3 of 10';

      const scores = [
        { p: P[0], score: 22, delta: 7 },
        { p: P[2], score: 20, delta: 8 },
        { p: P[3], score: 17, delta: 3 },
        { p: P[5], score: 13, delta: 4 },
        { p: P[1], score: 10, delta: 0 },
        { p: P[4], score: 8, delta: 0 },
      ];

      document.getElementById('scores-animated-list').innerHTML = scores.map(s => {
        const dc = s.delta > 0 ? 'score-anim-row__delta--positive' :
                   s.delta < 0 ? 'score-anim-row__delta--negative' : 'score-anim-row__delta--zero';
        const ds = s.delta > 0 ? '+' : '';
        const badge = s.p.isHost ? ' <span class="badge badge--host">Host</span>' : '';
        return '<div class="score-anim-row"><div class="avatar-wrap">' + av(s.p) + '</div>' +
          '<span class="score-anim-row__name">' + s.p.name + badge + '</span>' +
          '<span class="score-anim-row__delta ' + dc + '">' + ds + s.delta + '</span>' +
          '<span class="score-anim-row__score">' + s.score + '</span></div>';
      }).join('');

      document.getElementById('btn-scores-action').classList.remove('hidden');
      document.getElementById('btn-scores-action').textContent = 'Next Question';
    },
  },

  'scores-host-view': {
    page: 'game',
    screen: 'scores-screen',
    inherits: 'scores-animated',
    inject: () => {
      const editBtn = document.getElementById('btn-edit-scores');
      if (editBtn) editBtn.classList.remove('hidden');
    },
  },

  // ==========================================
  // GAME.HTML — Final Wager
  // ==========================================
  'final-wager-choosing': {
    page: 'game',
    screen: 'final-wager-screen',
    injectArgs: () => PLAYERS,
    inject: (P) => {
      function av(p) { return '<div class="avatar" style="background:' + p.color + '">' + p.emoji + '</div>'; }
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');

      document.getElementById('fw-category').textContent = '⏳ History';
      document.getElementById('fw-current-score').textContent = '42';
      // No Lock In button: tapping an amount locks it (owner, 2026-10-28).

      // The 20-second wager clock. Shown mid-count rather than at 20s, because
      // the bar at 100% is indistinguishable from a bar with no fill rule.
      const fwTimer = document.getElementById('fw-timer');
      if (fwTimer) {
        fwTimer.style.display = '';
        document.getElementById('fw-timer-bar').style.width = '55%';
        document.getElementById('fw-timer-text').textContent = '11s';
      }

      // Difficulty vote avatars
      const ea = document.querySelector('[data-dv-avatars="easy"]');
      const ma = document.querySelector('[data-dv-avatars="medium"]');
      const ha = document.querySelector('[data-dv-avatars="hard"]');
      // The SAME 22px dot _renderInlineDvTally builds. This used .avatar
      // (28px), which wrapped three voters onto a second row that the app
      // never draws and made the cards ~30px taller than they are.
      const dv = (p) => '<span style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:' + p.color + ';font-size:12px;color:#fff;">' + p.emoji + '</span>';
      if (ea) ea.innerHTML = dv(P[3]) + dv(P[5]);
      if (ma) ma.innerHTML = dv(P[0]) + dv(P[2]) + dv(P[4]);
      if (ha) ha.innerHTML = dv(P[1]);

      // The SAME markup showFinalWagerScreen builds: a name stack with the
      // title under the name, a honk button for everybody but yourself, the
      // score, and the locked wager or "Waiting...". This mock had drifted to a
      // name with no title, which is why nothing saw a long title cut off
      // (reported 2026-10-27: "Phantom World Apprenti…").
      // Every rarity appears, so the sweep measures each colour on all three
      // themes — the same markup titleWordsHtml builds (owner, 2026-10-30:
      // every word in its own rarity colour, everywhere a title appears).
      const tw = (...ws) => ws.map(([w, r]) => '<span class="title-word" data-rarity="' + r + '">' + w + '</span>').join(' ');
      const TITLES = [
        tw(['Phantom', 'legendary'], ['World', 'common'], ['Caveman', 'common']),
        tw(['Relentless', 'rare'], ['Organelle', 'uncommon'], ['Hermit', 'uncommon']),
        'Novice', 'Guest',
        tw(['Lucky', 'legendary'], ['Periodic', 'epic'], ['Oracle', 'mythic']),
        'Guest'];
      const WAGERS = [20, 10, 0];
      document.getElementById('fw-player-list').innerHTML = P.map((p, i) => {
        const locked = i < 3;
        const title = '<span class="player-title">' + TITLES[i] + '</span>';
        const honk = i === 0 ? '<span class="honk-slot" aria-hidden="true"></span>' : '<button class="honk-btn" aria-label="Quack">&#x1F986;</button>';
        return '<div class="fw-player-row">' + av(p) +
          '<div class="name-stack"><span class="fw-player-row__name">' + p.name + '</span>' + title + '</div>' +
          honk +
          '<span class="fw-player-row__score">' + (42 - i * 7) + '</span>' +
          '<span class="fw-player-row__wager' + (locked ? '' : ' fw-player-row__wager--waiting') + '">' + (locked ? WAGERS[i] : '⏳') + '</span></div>';
      }).join('');
    },
  },

  'final-wager-locked': {
    page: 'game',
    screen: 'final-wager-screen',
    inherits: 'final-wager-choosing',
    inject: () => {
      const status = document.getElementById('fw-status');
      if (status) status.classList.remove('hidden');
      // Locked in, so there is nothing left to count. A clock still running
      // here would tell the player something is expected of them.
      const fwTimer = document.getElementById('fw-timer');
      if (fwTimer) fwTimer.style.display = 'none';
      // Mark all players as locked
      document.querySelectorAll('.fw-player-row__wager--waiting').forEach(el => {
        el.classList.remove('fw-player-row__wager--waiting');
        el.textContent = '10';
      });
    },
  },

  // ==========================================
  // GAME.HTML — Results
  // ==========================================
  // Six players, no claps: the commonest shape, and the one that must fit.
  'results-board': resultsState({ n: 6 }),
  // Three players with a full carousel: what a small game looks like.
  'results-three': resultsState({ n: 3, favs: 3 }),
  // THE PODIUM — rendered by the REAL js/game/podium.js (it imports nothing
  // that reaches Supabase, deliberately), driven to its final frame. A mock
  // that rebuilt the podium by hand would drift from it; this one cannot.
  'podium-3': podiumState({ finals: [62, 55, 48] }),
  'podium-negative': podiumState({ finals: [30, 12, -20] }),
  'podium-all-negative': podiumState({ finals: [-2, -8, -15] }),
  'podium-two': podiumState({ finals: [62, 55] }),
  'podium-tie': podiumState({ finals: [62, 62, 48] }),
  'podium-you-fifth': podiumState({ finals: [62, 55, 48, 35, 28, 22], me: 4 }),

  // Six players AND a carousel AND the host review: the busiest the screen
  // gets, so this is where the scoreboard has to scroll — and say so.
  'results-favourites': resultsState({ n: 6, favs: 3, more: 2 }),

  'results-review': {
    page: 'game',
    screen: 'results-screen',
    inherits: 'results-board',
    inject: () => {
      const overlay = document.getElementById('review-overlay');
      if (overlay) overlay.classList.add('active');
      const list = document.getElementById('review-list');
      if (list) {
        // The SAME markup renderReviewList builds: every player's answer, a
        // tinted chip and a mark, your own name in bold, no toggles. This mock
        // used to draw `.review-card` classes that exist nowhere in the app.
        const P = [['ArchaeologistAnna', true], ['TimeTraveler42', false], ['QuizMasterMax', false]];
        const questions = [
          { q: 'What ancient wonder was located in the city of Babylon?', a: 'Hanging Gardens', said: [['Hanging Gardens', 1], ['The gardens', 1], ['', 0]] },
          { q: 'Who painted the ceiling of the Sistine Chapel?', a: 'Michelangelo', said: [['Michelangelo', 1], ['Raphael', 0], ['Michaelangelo', 1]] },
          { q: 'What year did the Berlin Wall fall?', a: '1989', said: [['1991', 0], ['1989', 1], ['1989', 1]] },
        ];
        list.innerHTML = questions.map((q, i) =>
          '<div class="review-item"><div class="review-item__num">Question ' + (i + 1) + '</div>' +
          '<div class="review-item__q">' + q.q + '</div><div class="review-item__a">' + q.a + '</div>' +
          '<div class="review-item__answers">' + q.said.map(([t, ok], j) =>
            '<div class="review-answer-row' + (P[j][1] ? ' review-answer-row--mine' : '') + '">' +
            '<span class="review-answer-row__name">' + P[j][0] + '</span>' +
            '<span class="review-answer-row__text ' + (ok ? 'review-item__player-answer--correct' : 'review-item__player-answer--incorrect') + (t ? '' : ' review-answer-row__text--empty') + '">' + (t || 'No answer') + '</span>' + '</div>').join('') +
          '</div><div class="review-item__feedback"><button class="feedback-btn">👍</button><button class="feedback-btn">👎</button><button class="feedback-btn feedback-btn--flag">🚩</button></div></div>'
        ).join('');
      }
    },
  },

  // ==========================================
  // GAME.HTML — Modals / Overlays
  // ==========================================
  // ==========================================
  // ADMIN.HTML
  //
  // The admin page had no mock either. The drill-down rows are the densest
  // thing in this app — a name, a metadata line and a button on one row — so
  // they are the most likely to squeeze the name to nothing, which is exactly
  // how the lobby rows broke in a live game.
  // ==========================================
  // The page as it now arrives: four stat cards and eight closed panel rows,
  // each carrying its own count. Mirrors loadDashboardStats() and
  // loadPanelCounts() in js/admin.js — change them together.
  //
  // The counts are deliberately not all plain numbers. "None", "4,782" and
  // "3 ratings, 0 played" are all real outputs, and the longest of them is
  // what decides whether a panel title still fits on a 375px phone.
  //
  // (inject() is serialised into the browser, so these two blocks are
  // duplicated in 'admin-drill' rather than shared — module-scope helpers do
  // not survive the trip. See the note at the top of this file.)
  'admin-panels': {
    page: 'admin',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const loading = document.getElementById('admin-loading');
      if (loading) loading.style.display = 'none';
      const content = document.getElementById('admin-content');
      if (content) content.style.display = '';

      const vals = { 'stat-online': '11', 'stat-games': '3', 'stat-accounts': '11', 'stat-today': '24' };
      for (const [id, v] of Object.entries(vals)) {
        const el = document.getElementById(id);
        if (el) el.textContent = v;
      }

      const counts = {
        flagged: ['4 flags', 'alert'],
        hosts: ['2 reports', 'alert'],
        health: ['3 ratings, 0 played', null],
        questions: ['4,782', null],
        games: ['1,204', null],
        errors: ['7 · 7d', 'error'],
        chat: ['None', null],
        announcement: ['Live', 'alert'],
        flags: ['1 on', 'alert'],
      };
      for (const [key, [text, tone]] of Object.entries(counts)) {
        const el = document.querySelector(`[data-count="${key}"]`);
        if (!el) continue;
        el.textContent = text;
        if (tone) el.classList.add(`admin-panel__count--${tone}`);
      }

      // Flagged Questions open, because it is the panel an admin opens first
      // and the only one whose rows carry free text a player typed.
      const head = document.querySelector('.admin-panel__head[data-panel="flagged"]');
      if (head) head.setAttribute('aria-expanded', 'true');
      const body = document.getElementById('panel-flagged');
      if (body) body.hidden = false;
      const queue = document.getElementById('flagged-queue');
      if (!queue) return;
      // Mirrors loadFlaggedQueue() in js/admin.js.
      const flagged = [
        ['Which artist painted the ceiling of the Sistine Chapel between 1508 and 1512?',
         'Michelangelo', 3, 'another valid answer, too obscure',
         ['it also accepts Michelangelo Buonarroti surely'], 'fixed 12/30/2026'],
        ['What is the capital of Australia?', 'Canberra', 1, 'outdated', [], ''],
      ];
      queue.innerHTML = flagged.map(([q, a, n, reasons, notes, past]) => `
        <div class="admin-flag-row">
          <div class="admin-flag-row__text">${q}</div>
          <div class="admin-flag-row__meta">
            <span class="admin-flag-row__answer">A: ${a}</span>
            <span class="admin-flag-row__count">${n} flag${n > 1 ? 's' : ''}</span>
            <span class="admin-flag-row__reasons">${reasons}</span>
            ${past ? `<span class="admin-flag-row__past">${past}</span>` : ''}
          </div>
          ${notes.map(t => `<div class="admin-flag-row__note">“${t}”</div>`).join('')}
          <div class="admin-flag-row__actions">
            <button class="btn btn-secondary">Fixed</button>
            <button class="btn btn-secondary">Unflag</button>
            <button class="btn btn-secondary btn-danger-text">Remove Q</button>
          </div>
        </div>`).join('');
    },
  },

  // Title Words, open and EDITABLE. Every slot carries a text box and up to two
  // buttons beside a fixed-width label, which is the most crowded row on the
  // admin page — and the lobby row is what taught this project that anything
  // added beside a label at 375px is what overflows. The row must wrap.
  //
  // Deliberately mixes all four states, because they lay out differently and a
  // mock showing only one would review a row that does not ship: written and
  // editable (two buttons), empty (one), defined in code (no editor at all),
  // and one carrying a refusal message on its own line.
  'admin-title-words': {
    page: 'admin',
    screen: null,
    inherits: 'admin-panels',
    // MEASURED ON A COMPUTER, because that is the only place it is served. Title
    // Words is `data-desktop-only` — about 130 slots and ~86 words to type is
    // not a thing a 375px phone can do, and the page says so rather than
    // offering a control that is merely miserable. Rendering it at phone width
    // would measure a layout nobody is ever shown.
    widths: [1280],
    inject: () => {
      document.querySelectorAll('.admin-panel__head').forEach(h => h.setAttribute('aria-expanded', 'false'));
      document.querySelectorAll('.admin-panel__body').forEach(b => { b.hidden = true; });
      const head = document.querySelector('.admin-panel__head[data-panel="titlewords"]');
      if (head) head.setAttribute('aria-expanded', 'true');
      const body = document.getElementById('panel-titlewords');
      if (body) body.hidden = false;
      const el = document.getElementById('title-words');
      if (!el) return;
      // Mirrors loadTitleWordsPanel() in js/admin.js. If that markup changes,
      // change this in the same commit or the sweep reviews a row that has
      // never shipped — which is how the lobby previewed perfectly while
      // overflowing by 71px in a real game.
      // `dirty` is a box typed into and not yet saved — the state the panel is in
      // for most of a writing sitting, and the one the subject's Save button
      // counts. Reviewed here because it is a new colour on a new row.
      const slot = (tier, word, need, { code = false, status = '', dirty = false } = {}) => `
        <div class="tw-slot${word ? '' : ' tw-slot--empty'}${dirty ? ' tw-slot--dirty' : ''}">
          <span class="tw-slot__tier" data-r="${tier}">${tier}</span>
          <span class="tw-slot__edit">${code
            ? `<span class="tw-slot__word">${word}</span><span class="tw-slot__incode">in code</span>`
            : `<input class="input tw-slot__input" type="text" maxlength="24" placeholder="not written" value="${word}">
               <button class="btn btn-secondary tw-slot__save" type="button">Save</button>
               ${word ? '<button class="btn btn-secondary btn-danger-text tw-slot__remove" type="button">Remove</button>' : ''}`}</span>
          <span class="tw-slot__need">${need}</span>
          <span class="tw-slot__status">${status}</span>
        </div>`;
      el.innerHTML = `
        <p class="admin-empty" style="margin-bottom:var(--space-md);">
          <b>19</b> written, <b>87</b> still to write.
          29 of 48 topics are big enough for words of their own (60+ questions).
          A slot with no word does not exist for players.
        </p>
        <div class="tw-subject">
          <div class="tw-subject__head">
            <span class="tw-subject__name">\u{1F3DB}\uFE0F History</span>
            <span class="tw-subject__size">405 questions</span>
            <button type="button" class="btn btn-secondary tw-subject__save">Save 2 words</button>
          </div>
          ${slot('common', 'History', '10 right in the whole subject', { code: true })}
          ${slot('mythic', 'Everlasting', 'all 405', { status: 'Not saved \u2014 Permission denied \u2014 the word was not saved' })}
          <div class="tw-topic">
            <div class="tw-topic__head">
              <span class="tw-topic__name">Ancient &amp; Classical Civilisations</span>
              <span class="tw-topic__size">110</span>
            </div>
            ${slot('uncommon', 'Chronicles', '25 right \u00b7 \u00bc of topic, max 25, topics 60+', { dirty: true })}
            ${slot('rare', 'Sovereign', '55 right \u00b7 \u00bd of topic, max 100, topics 70+', { dirty: true })}
            ${slot('epic', '', '83 right \u00b7 \u00be of topic, max 250, topics 80+')}
            ${slot('legendary', 'Antiquity', '110 right \u00b7 all of topic, topics 100+')}
          </div>
          <div class="tw-topic">
            <div class="tw-topic__head">
              <span class="tw-topic__name">Medieval</span>
              <span class="tw-topic__size">52</span>
            </div>
            <div class="tw-slot tw-slot--none">too small for its own words</div>
          </div>
        </div>`;

      // THE REAL SHELL, not a copy of it. js/admin-shell.js is a classic script
      // with no imports precisely so this line can work: js/admin.js never runs
      // here (its Supabase import cannot resolve), and a mock that rebuilt the
      // sidebar by hand would be previewing a layout that drifts away from the
      // one that ships. That has happened three times in this project.
      if (window.buildAdminShell) window.buildAdminShell();
    },
  },

  // Flagged Hosts, open. Its rows carry a name, a standing and free text a
  // player typed, and no other state renders any of that — the flagged-question
  // row shipped for months with two of its three parts unstyled because the
  // only mock used short strings.
  'admin-flagged-hosts': {
    page: 'admin',
    screen: null,
    inherits: 'admin-panels',
    inject: () => {
      document.querySelectorAll('.admin-panel__head').forEach(h => h.setAttribute('aria-expanded', 'false'));
      document.querySelectorAll('.admin-panel__body').forEach(b => { b.hidden = true; });
      const head = document.querySelector('.admin-panel__head[data-panel="hosts"]');
      if (head) head.setAttribute('aria-expanded', 'true');
      const body = document.getElementById('panel-hosts');
      if (body) body.hidden = false;
      const el = document.getElementById('flagged-hosts');
      if (!el) return;
      // Mirrors loadFlaggedHosts() in js/admin.js.
      const rows = [
        ['Wilhelmina-Rose#4417', '22% \u00b7 14 ratings', '3 reports',
         'unfair judging, ended the game early',
         'marked three of my answers wrong when they were right and then quit'],
        ['Jo#0102', 'no rating yet', '1 report', 'other', ''],
      ];
      el.innerHTML = rows.map(([name, standing, count, reasons, note]) => `
        <div class="admin-flag-row">
          <div class="admin-flag-row__text">${name}</div>
          <div class="admin-flag-row__meta">
            <span class="admin-flag-row__answer">${standing}</span>
            <span class="admin-flag-row__count">${count}</span>
            <span class="admin-flag-row__reasons">${reasons}</span>
          </div>
          ${note ? `<div class="admin-flag-row__note">\u201C${note}\u201D</div>` : ''}
        </div>`).join('');
    },
  },

  // The question editor, open. Twelve category chips wrap on a 375px phone
  // and each has to stay a real tap target on its own line, which is exactly
  // the kind of thing that fits in a mock with four chips and breaks with
  // twelve. Mirrors createQuestionRow() in js/admin.js.
  // QUESTION HEALTH HAD NO MOCK AT ALL, so nothing had ever rendered the panel
  // whose whole job is deciding which answer keys need a human. Fifth time this
  // file records "a page with no mock is a page nobody is checking".
  //
  // One row is OPEN, because the answer tally — the reason this panel exists —
  // only appears when a row is opened, and a closed list would review markup
  // that never shows the thing it is for.
  'admin-question-health': {
    page: 'admin',
    screen: null,
    // Desktop: the panel is `data-desktop-only`. See admin-title-words.
    widths: [1280],
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const loading = document.getElementById('admin-loading');
      if (loading) loading.style.display = 'none';
      const content = document.getElementById('admin-content');
      if (content) content.style.display = '';

      const head = document.querySelector('.admin-panel__head[data-panel="health"]');
      if (head) head.setAttribute('aria-expanded', 'true');
      const body = document.getElementById('panel-health');
      if (body) body.hidden = false;
      if (window.buildAdminShell) window.buildAdminShell();

      const summary = document.getElementById('qh-summary');
      if (summary) summary.textContent = '4,859 questions, 312 with any play data. Sorted by flags, most first.';

      const list = document.getElementById('qh-list');
      if (!list) return;

      // The same five chips js/admin.js emits, same inline styles, so the
      // preview cannot disagree with what ships.
      const stat = (label, value, tone) => {
        const color = tone === 'bad' ? 'var(--color-error, #c33)'
                    : tone === 'good' ? 'var(--color-success, #2a7)'
                    : 'var(--color-text-muted)';
        return `<span style="font-size:var(--text-xs); color:${color}; margin-right:var(--space-sm);">
                  ${label} <strong>${value}</strong>
                </span>`;
      };

      const tallyRow = (text, count, pct, known) => `
        <div style="position:relative; padding:3px 6px; margin-bottom:2px; font-size:var(--text-xs);">
          <div style="position:absolute; inset:0; width:${pct}%;
                      background:${known ? 'var(--color-success)' : 'var(--color-primary)'};
                      opacity:0.14; border-radius:3px;"></div>
          <div style="position:relative; display:flex; justify-content:space-between; gap:var(--space-sm);">
            <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
              ${text}${known ? ' <span style="opacity:.6">(accepted)</span>' : ''}
            </span>
            <strong style="flex:0 0 auto;">${count}</strong>
          </div>
        </div>`;

      const row = (q, open) => `
        <div class="admin-flag-row" data-qid="${q.id}"
             style="padding:var(--space-sm) 0; border-bottom:1px solid var(--color-border);">
          <div class="admin-q-row__text" style="font-weight:500; margin-bottom:4px; cursor:pointer;">${q.question}</div>
          <div style="margin-bottom:6px;">
            <span style="font-size:var(--text-xs); color:var(--color-text-muted);">
              Answer: <strong>${q.answer}</strong>
            </span>
          </div>
          <div>
            ${stat('played', q.asked)}
            ${stat('correct', q.pct, q.pctTone)}
            ${stat('overrides', q.overrides, q.overrides > 0 ? 'bad' : null)}
            ${stat('flags', q.flags, q.flags > 0 ? 'bad' : null)}
            ${stat('liked', q.liked, q.likedTone)}
          </div>
          <div class="qh-edit" style="display:${open ? '' : 'none'}; margin-top:var(--space-sm);">
            <div class="qh-tally" style="margin-bottom:var(--space-sm);">
              <div style="font-size:var(--text-xs); color:var(--color-text-muted); margin-bottom:4px;">
                What people typed — 41 answers recorded
              </div>
              ${tallyRow('John F. Kennedy', 18, 100, true)}
              ${tallyRow('JFK', 11, 61, false)}
              ${tallyRow('Kennedy', 9, 50, false)}
              ${tallyRow('J.F.K.', 3, 17, false)}
              <p style="font-size:var(--text-xs); color:var(--color-text-muted); margin-top:4px;">
                Answers with no "(accepted)" mark are ones the game counts as wrong.
              </p>
            </div>
            <label style="display:block; font-size:var(--text-xs); color:var(--color-text-muted); margin-bottom:4px;">
              Also accept these answers (one per line)
            </label>
            <textarea class="input qh-alts" rows="3" placeholder="JFK&#10;Kennedy">John Kennedy</textarea>
            <div style="display:flex; gap:var(--space-xs); align-items:center; margin-top:var(--space-xs);">
              <button class="btn btn-primary qh-save">Save</button>
              <span class="qh-status" style="font-size:var(--text-xs);">Saved!</span>
            </div>
          </div>
        </div>`;

      list.innerHTML = [
        row({ id: 'q-jfk', question: 'Who was the 35th President of the United States?',
              answer: 'John F. Kennedy', asked: 41, pct: '44% (41)', pctTone: null,
              overrides: 7, flags: 3, liked: '62% (26)', likedTone: null }, true),
        row({ id: 'q-pi', question: 'What are the first 6 digits of Pi?',
              answer: '3.14159', asked: 28, pct: '18% (28)', pctTone: 'bad',
              overrides: 4, flags: 2, liked: '41% (17)', likedTone: 'bad' }, false),
        row({ id: 'q-nile', question: 'Which river is the longest in the world, a question deliberately written long enough to test how a full-width row behaves on a desktop layout?',
              answer: 'The Nile', asked: 96, pct: '81% (96)', pctTone: 'good',
              overrides: 0, flags: 0, liked: '88% (52)', likedTone: 'good' }, false),
      ].join('');
    },
  },

  // CHAT ARCHIVE HAD NO MOCK EITHER. Nothing had ever rendered a transcript, and
  // this is a panel of TWO shapes at once — a list of rooms you scan, and a
  // conversation you read — so getting it wrong is invisible until somebody
  // opens one.
  //
  // One room is OPEN, for the same reason Question Health opens a row: a closed
  // list reviews markup that never shows the thing the panel is for.
  'admin-chat-archive': {
    page: 'admin',
    screen: null,
    widths: [1280],   // `data-desktop-only` — see admin-title-words
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const loading = document.getElementById('admin-loading');
      if (loading) loading.style.display = 'none';
      const content = document.getElementById('admin-content');
      if (content) content.style.display = '';

      const head = document.querySelector('.admin-panel__head[data-panel="chat"]');
      if (head) head.setAttribute('aria-expanded', 'true');
      const body = document.getElementById('panel-chat');
      if (body) body.hidden = false;
      if (window.buildAdminShell) window.buildAdminShell();

      const list = document.getElementById('chat-archive');
      if (!list) return;

      // The same markup js/admin.js emits, so the preview cannot disagree with
      // what ships. Four meta spans, which is why the Question Bank's column
      // grid is scoped to its own panel rather than to `.admin-q-row`.
      const msg = (name, text, time) => `
        <div class="admin-chat-msg">
          <span class="admin-chat-msg__name">${name}</span>
          <span class="admin-chat-msg__text">${text}</span>
          <span class="admin-chat-msg__time">${time}</span>
        </div>`;

      // FOUR SPANS ON EVERY ROW, with an em-dash where the archive carries
      // nothing — the same fallback js/admin.js emits. On a desktop these are
      // grid columns, and a row that skips one shoves every column after it.
      const room = (r, open) => `
        <div class="admin-q-row">
          <div class="admin-q-row__summary admin-chat-summary">
            <div class="admin-q-row__text">${r.code} — ${r.category}</div>
            <div class="admin-q-row__meta">
              <span>${r.host || '—'}</span><span>${r.players ? r.players + ' players' : '— players'}</span>
              <span>${r.msgs} msgs</span><span>${r.date}</span>
            </div>
          </div>
          <div class="admin-q-row__edit admin-chat-messages" style="display:${open ? '' : 'none'};">
            ${open ? [
              msg('QuizMasterMax', 'right who is ready then', '20:14:02'),
              msg('Anna', 'give me a sec, kettle on', '20:14:19'),
              msg('TimeTraveler42', 'I have been ready since Tuesday', '20:14:31'),
              msg('Anna', 'that is a genuinely long message typed by somebody who had a lot to say about the last answer and wanted everyone to know it', '20:15:44'),
              msg('QuizMasterMax', '🦆', '20:15:58'),
            ].join('') : ''}
          </div>
        </div>`;

      list.innerHTML = [
        room({ code: 'ZMSJ', category: 'History — Ancient', host: 'QuizMasterMax',
               players: 4, msgs: 27, date: '06/09/2026, 20:14:02' }, true),
        // Archived with no host name and no player count — the row that used
        // to emit two spans and land its date under another room's msg count.
        room({ code: 'KAYS', category: 'Science', host: null,
               players: null, msgs: 8, date: '06/09/2026, 19:02:11' }, false),
        room({ code: 'EXWZ', category: 'Pop Culture — Movies & TV', host: 'TimeTraveler42',
               players: 6, msgs: 112, date: '05/09/2026, 22:41:50' }, false),
      ].join('');
    },
  },

  'admin-question-edit': {
    page: 'admin',
    screen: null,
    // Desktop, because the Question Bank is `data-desktop-only` — searching and
    // refiling ~4,859 questions is the other job this page exists for and the
    // other one a phone cannot do. See admin-title-words.
    widths: [1280],
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const loading = document.getElementById('admin-loading');
      if (loading) loading.style.display = 'none';
      const content = document.getElementById('admin-content');
      if (content) content.style.display = '';

      const head = document.querySelector('.admin-panel__head[data-panel="questions"]');
      if (head) head.setAttribute('aria-expanded', 'true');
      const body = document.getElementById('panel-questions');
      if (body) body.hidden = false;
      // The real shell — see admin-title-words for why this is a call and not a
      // copy of the sidebar markup.
      if (window.buildAdminShell) window.buildAdminShell();
      const results = document.getElementById('question-results');
      if (!results) return;

      const cats = [
        ['history', 'History'], ['science', 'Science'], ['nature', 'Nature'],
        ['arts-literature', 'Arts & Literature'], ['culture-society', 'Culture & Society'],
        ['pop-culture', 'Pop Culture'], ['world-geography', 'World Geography'],
        ['technology', 'Technology'], ['sports', 'Sports'], ['food', 'Food'],
        ['logic', 'Logic'], ['wild-card', 'Wild Card'],
      ];
      const on = new Set(['culture-society']);
      const chips = cats.map(([k, label]) =>
        `<button type="button" class="admin-cat-chip${on.has(k) ? ' admin-cat-chip--on' : ''}"
                 data-cat="${k}" aria-pressed="${on.has(k)}">${label}</button>`).join('');

      results.innerHTML = `
        <div class="admin-q-row">
          <div class="admin-q-row__summary">
            <div class="admin-q-row__text">Which language has the most native speakers in the world?</div>
            <div class="admin-q-row__meta"><span>culture-society</span><span>open</span><span>medium</span></div>
          </div>
          <div class="admin-q-row__edit">
            <label>Question<textarea class="input admin-q-edit__text" rows="3">Which language has the most native speakers in the world?</textarea></label>
            <label>Answer<input class="input admin-q-edit__answer" value="Mandarin Chinese"></label>
            <label>Alternates (comma-separated)<input class="input admin-q-edit__alts" value="Mandarin, Chinese"></label>
            <div class="admin-q-edit__field">
              <span class="admin-q-edit__label">Categories</span>
              <div class="admin-cat-chips">${chips}</div>
            </div>
            <label>Subcategory<select class="input admin-q-edit__subcategory">
              <option value="language" selected>Language</option>
            </select></label>
            <label>Format<select class="input admin-q-edit__format"><option selected>Open</option></select></label>
            <label>Difficulty<select class="input admin-q-edit__difficulty"><option selected>Medium</option></select></label>
            <button class="btn btn-primary admin-q-edit__save">Save</button>
            <span class="admin-q-edit__status">Saved!</span>
          </div>
        </div>`;
    },
  },

  // The answer-key review, with a flagged row open. The note under a question
  // is the longest run of explanatory text anywhere on this page, and it sits
  // inside a row that also has to fit a question. Mirrors reviewAnswerKeys().
  'admin-answer-review': {
    page: 'admin',
    screen: null,
    // Desktop, because the Question Bank is `data-desktop-only` — searching and
    // refiling ~4,859 questions is the other job this page exists for and the
    // other one a phone cannot do. See admin-title-words.
    widths: [1280],
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const loading = document.getElementById('admin-loading');
      if (loading) loading.style.display = 'none';
      const content = document.getElementById('admin-content');
      if (content) content.style.display = '';

      const head = document.querySelector('.admin-panel__head[data-panel="questions"]');
      if (head) head.setAttribute('aria-expanded', 'true');
      const body = document.getElementById('panel-questions');
      if (body) body.hidden = false;
      // The real shell — see admin-title-words for why this is a call and not a
      // copy of the sidebar markup.
      if (window.buildAdminShell) window.buildAdminShell();

      const summary = document.getElementById('q-review-summary');
      if (summary) summary.textContent =
        '22 of 4,859 worth a look — 2 unit abbreviated, 16 exact figure, 4 exact date. '
        + 'Tap one to add the forms people would actually type. These are candidates, not mistakes.';

      const results = document.getElementById('question-results');
      if (!results) return;
      const flagged = [
        ['How tall is One World Trade Center?', '1,776 ft', 'culture-society', 'Unit abbreviated',
         'A player who writes the unit out — "feet" — is marked wrong. Add that spelling as an alternate.'],
        ['In the 1994 movie Speed, what minimum speed must the bus maintain?', '50 mph', 'pop-culture', 'Unit abbreviated',
         'A player who writes the unit out — "miles per hour" — is marked wrong. Add that spelling as an alternate.'],
        ['What are the first 6 digits of Pi?', '3.14159', 'science', 'Exact figure',
         'Digits are matched exactly — no typo tolerance at all — so a rounded or differently-punctuated answer fails. Add the forms people would type.'],
      ];
      results.innerHTML = flagged.map(([q, a, cat, label, why]) => `
        <div class="admin-q-row">
          <div class="admin-q-row__summary">
            <div class="admin-q-row__text">${q}</div>
            <div class="admin-q-row__meta"><span>${cat}</span><span>open</span><span>medium</span></div>
            <p class="admin-review__note">${label} — ${why}</p>
          </div>
        </div>`).join('');
    },
  },

  'admin-drill': {
    page: 'admin',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const loading = document.getElementById('admin-loading');
      if (loading) loading.style.display = 'none';
      const content = document.getElementById('admin-content');
      if (content) content.style.display = '';

      const vals = { 'stat-online': '11', 'stat-games': '3', 'stat-accounts': '11', 'stat-today': '24' };
      for (const [id, v] of Object.entries(vals)) {
        const el = document.getElementById(id);
        if (el) el.textContent = v;
      }

      const counts = {
        flagged: ['4 flags', 'alert'], health: ['612 played', null],
        questions: ['4,782', null], games: ['1,204', null],
        errors: ['None · 7d', null], chat: ['38', null],
        announcement: ['Off', null], flags: ['Off', null],
      };
      for (const [key, [text, tone]] of Object.entries(counts)) {
        const el = document.querySelector(`[data-count="${key}"]`);
        if (!el) continue;
        el.textContent = text;
        if (tone) el.classList.add(`admin-panel__count--${tone}`);
      }
      const card = document.querySelector('[data-drill="accounts"]');
      if (card) card.classList.add('admin-stat-card--open');

      const panel = document.getElementById('stat-drill');
      if (panel) panel.classList.remove('hidden');
      const title = document.getElementById('stat-drill-title');
      if (title) title.textContent = 'Accounts';
      const body = document.getElementById('stat-drill-body');
      if (!body) return;
      // Mirrors drillAccounts() in js/admin.js. Change both together.
      //
      // The second row is shown OPEN, with its detail panel. That panel holds
      // an email, which is the longest unbreakable string this layout ever has
      // to fit next to a label on a 375px phone — exactly the thing worth
      // rendering rather than assuming.
      const rows = [
        ['ArchaeologistAnna', '4821', '31 games · 8 sessions · Aug 3, 14:22', 'you'],
        ['TimeTraveler42', '0917', '12 games · 3 sessions · Aug 7, 09:05', 'del'],
        ['New Player', '3310', 'never played · Aug 11, 21:47 · never set a name', 'del'],
        ['QuizMasterMax', '5566', '4 games · 4 sessions · Aug 14, 18:30', 'admin'],
      ];
      const detail = [
        ['Email', 'bartholomew.kensington-smythe@verylongdomainname.example.com'],
        ['Signed up with', 'Google'],
        ['Email confirmed', 'No — never confirmed'],
        ['Last signed in', 'Aug 7, 09:06'],
        ['Games played', '12'],
        ['Sessions', '3'],
        ['Wins', '4'],
        ['Last played', 'Aug 12, 20:14'],
        ['Plays most', 'History (7), Pop Culture (3), Science (2)'],
      ].map(([k, v]) =>
        `<div class="account-detail__row">
           <span class="account-detail__key">${k}</span>
           <span class="account-detail__val">${v}</span>
         </div>`).join('');

      body.innerHTML = rows.map(([name, disc, at, kind], i) => {
        const action = kind === 'del'
          ? '<button class="btn-danger stat-drill__action">Delete</button>'
          : `<span class="stat-drill__meta">${kind}</span>`;
        const open = i === 1;
        return `<div class="stat-drill__row stat-drill__row--openable${open ? ' stat-drill__row--open' : ''}">
          <span class="stat-drill__name">${name}<span class="stat-drill__tag">#${disc}</span></span>
          <span class="stat-drill__meta">${at}</span>
          ${action}
        </div>` + (open ? `<div class="account-detail">${detail}</div>` : '');
      }).join('');
    },
  },

  // The title collection, which nobody could see at all before: the builder was
  // a padlock and the 40 words behind it were unreachable until you had already
  // got in. All three card states are rendered — earned, locked with its hint,
  // and secret — because the hint is the longest text on the screen and two
  // columns at 375px is where it has to fit.
  'title-gallery': {
    page: 'profile',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const gallery = document.getElementById('title-gallery');
      if (!gallery) return;
      gallery.hidden = false;

      const summary = document.getElementById('title-gallery-summary');
      if (summary) summary.textContent = '6 of 40 earned. A locked one shows what to do, not the word.';

      // MIRRORS galleryCard IN js/profile.js. Every card carries a "how" line
      // now — a riddle is right for a secret and wrong for everything else —
      // and Standing is two groups rather than one pile. If that renderer
      // changes, change this in the same commit or the sweep reviews a screen
      // that no longer ships.
      const slots = [
        ['Playstyle', 'How you play — winning, streaks, showing up, hosting.', 2, 10, [
          ['earned', 'Seasoned', 'common', 'Play 50 games'],
          ['earned', 'Relentless', 'rare', 'Win 10 games in a row'],
          ['locked', '——', 'rare', 'Play on 7 days running'],
          ['locked', '——', 'common', 'Receive 100 honks'],
          ['locked', '——', 'rare', 'Host 20 games'],
          ['secret', '❓', 'legendary', 'Find it yourself'],
        ], null],
        // EVERY RARITY APPEARS AS EARNED, because the word itself now carries
        // its rarity colour and the sweep measures contrast on what is actually
        // rendered. With only common/uncommon/rare here it would have passed
        // while epic, legendary and mythic went unmeasured — which is how the
        // tier badges and the medal colours each shipped unreadable.
        ['Knowledge', 'What you know. Earned by getting questions right in a subject.', 5, 20, [
          ['earned', 'History', 'common', '10 right'],
          ['earned', 'Chronicles', 'uncommon', '15 right in Ancient'],
          ['earned', 'Antiquity', 'epic', '44 right in Ancient'],
          ['earned', 'Atomic', 'legendary', '327 right in Modern'],
          ['earned', 'Timeless', 'mythic', 'All 1174 in History'],
          ['locked', '——', 'uncommon', '82 right in Modern'],
          ['locked', '——', 'legendary', '327 right in Modern'],
        ], '__TOGGLE__🏛️ History|5 / 7|open'],
        [null, null, 0, 0, [
          ['earned', 'Science', 'common', '10 right in Science'],
        ], '__TOGGLE__🔬 Science|1 / 1|closed'],
        ['Standing', 'The rank you have reached, and one-off feats.', 1, 8, [
          ['earned', 'Caveman', 'common', 'Get 10 questions right in any subject'],
          ['locked', '——', 'uncommon', 'Get a quarter of any topic right (at most 25)'],
        ], 'Rank'],
        [null, null, 0, 0, [
          ['earned', 'Alien', 'rare', 'Get 43 questions right in Space'],
          ['locked', '——', 'rare', 'Get half of Human Body right'],
        ], 'Topic nouns'],
        [null, null, 0, 0, [
          ['locked', '——', 'rare', 'Win 25 games'],
          ['locked', '——', 'rare', 'Report 10 bad questions'],
          ['secret', '❓', 'legendary', 'Find it yourself'],
        ], 'One-off feats'],
      ];

      const body = document.getElementById('title-gallery-body');
      if (!body) return;
      // MIRRORS galleryRow IN js/profile.js. Rows, not cards — the two-column
      // grid of ~200px boxes was reviewed on a real phone and was clunky,
      // uncompact and showed no structure. If that renderer changes, change
      // this in the same commit or the sweep reviews a screen that never ships.
      const cardsOf = (cards, closed = false) => `<div class="title-rows"${closed ? ' hidden' : ''}>${cards.map(([state, word, rarity, how]) => `
        <div class="title-row title-row--${state === 'earned' ? 'earned' : 'locked'}" data-rarity="${rarity}">
          <span class="title-row__word">${word}</span>
          <span class="title-row__how">${how || ''}</span>
          <span class="title-row__mark">${state === 'earned' ? '✓' : state === 'secret' ? '' : '🔒'}</span>
        </div>`).join('')}</div>`;
      // A Knowledge subject is a collapsible button now — one open at a time,
      // with its count on the CLOSED row, the same shape the admin panels use.
      const groupHtml = g => {
        if (!g) return '';
        if (!g.startsWith('__TOGGLE__')) return `<p class="title-gallery__group">${g}</p>`;
        const [label, count, state] = g.slice(10).split('|');
        return `<button type="button" class="title-gallery__group title-gallery__group--toggle"
                    aria-expanded="${state === 'open' ? 'true' : 'false'}">
            <span>${label}</span>
            <span class="title-gallery__group-count">${count}</span>
            <span class="title-gallery__chev">\u25BE</span>
          </button>`;
      };
      // A CLOSED SUBJECT IS ACTUALLY CLOSED HERE NOW, and it never was.
      //
      // The mock drew aria-expanded="false" and then rendered the rows anyway,
      // so every state this sweep has ever photographed showed the collapse
      // NOT working — which is precisely the bug the owner reported, sitting in
      // the review tool the whole time. `.title-rows { display: flex }` is an
      // author rule and beats the user-agent's `[hidden] { display: none }`, so
      // the real screen ignored `hidden` too. A mock that cannot express the
      // closed state cannot review it.
      const isClosed = g => !!g && g.startsWith('__TOGGLE__') && g.endsWith('|closed');
      body.innerHTML = slots.map(([name, blurb, got, total, cards, group]) => {
        const head = name ? `
          <div class="title-gallery__slot-head">
            <span class="title-gallery__slot-name">${name}</span>
            <span class="title-gallery__slot-count">${got} / ${total}</span>
          </div>
          <p class="title-gallery__slot-blurb">${blurb}</p>` : '';
        const groupLine = groupHtml(group);
        const rows = cardsOf(cards, isClosed(group));
        return name
          ? `<section class="title-gallery__slot">${head}${groupLine}${rows}</section>`
          : `${groupLine}${rows}`;
      }).join('');
    },
  },

  // The moment you earn something. Both loud tiers are rendered, because they
  // are different shapes: fullscreen dims the game and carries a dismiss
  // button, the quieter one floats and must not swallow taps.
  'celebration-legendary': {
    page: 'game',
    screen: 'scores-screen',
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const el = document.createElement('div');
      el.id = 'title-celebration';
      el.className = 'celebration celebration--in';
      el.dataset.tier = 'fullscreen';
      el.dataset.rarity = 'legendary';
      el.innerHTML = `
        <div class="celebration__card">
          <div class="celebration__kicker">legendary</div>
          <div class="celebration__word">Antiquity</div>
          <div class="celebration__sub">added to your titles</div>
          <div class="celebration__why">Get 58 questions right in Ancient &amp; Classical Civilisations</div>
          <div class="celebration__more">+2 more unlocked</div>
          <button type="button" class="celebration__dismiss">Nice</button>
        </div>`;
      document.body.appendChild(el);
    },
  },

  'celebration-common': {
    page: 'game',
    screen: 'scores-screen',
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const el = document.createElement('div');
      el.id = 'title-celebration';
      el.className = 'celebration celebration--in';
      el.dataset.tier = 'toast';
      el.dataset.rarity = 'common';
      // An UPGRADE, which is a different sentence from a first unlock —
      // "Brave II" is not a new word and must not claim to be.
      el.innerHTML = `
        <div class="celebration__card">
          <div class="celebration__kicker">Level 2</div>
          <div class="celebration__word">Relentless</div>
          <button type="button" class="celebration__dismiss">Nice</button>
        </div>`;
      document.body.appendChild(el);
    },
  },

  // ==========================================
  // PRIVACY.HTML
  //
  // Long-form reading, which nothing else in this app is, so it has its own
  // type rules and therefore its own way to go wrong. It is also the page a
  // stranger is most likely to open on a phone in daylight.
  // ==========================================
  // ==========================================
  // LEADERBOARD
  //
  // leaderboard.html had NO mock at all, so the sweep had never rendered it —
  // not once, in any theme, at any width. That is the same gap that shipped a
  // bare unstyled back button on Profile and Leaderboard, and an admin flag row
  // that fitted only the two short strings a mock would have used.
  //
  // Two states, because the rows differ: the global board carries a points
  // figure, and the CATEGORY board carries a percentage plus the longest
  // secondary line in the app ("120 Qs met · 96 known"). Names and titles are
  // deliberately long — a row that only fits its mock data is one real display
  // name away from breaking.
  // ==========================================
  // The board is one list now: you and your friends, ranked on mastery or on
  // proficiency. Both mocks exist because they render DIFFERENT stats in the
  // same slots — a count against a percentage — and only rendering one would
  // leave the other unreviewed at 375px.
  'leaderboard-mastered': {
    page: 'leaderboard',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const row = (rank, name, title, primary, secondary, me) => `
        <div class="leaderboard-row${me ? ' leaderboard-row--me' : ''}">
          <span class="leaderboard-rank">${rank}</span>
          <div class="avatar" style="width:28px;height:28px;background:#A87830;">\u{1F98A}</div>
          <div class="leaderboard-row__info">
            <div class="leaderboard-row__name">${name}</div>
            <div class="leaderboard-row__title">${title}</div>
          </div>
          <div class="leaderboard-row__stats">
            <div class="leaderboard-row__primary">${primary}</div>
            <div class="leaderboard-row__secondary">${secondary}</div>
          </div>
        </div>`;
      const note = document.getElementById('lb-scope-note');
      if (note) note.textContent = 'You and 3 friends';
      const list = document.getElementById('lb-list');
      if (list) {
        list.innerHTML = [
          row(1, 'Bartholomew', 'Relentless Oracle of Antiquity', '412', '486 met', false),
          row(2, 'Sam', 'Novice', '188', '240 met', true),
          row(3, 'Wilhelmina-Rose', 'Seasoned Atomic Pilgrim', '96', '133 met', false),
          row(4, 'Jo', 'Caveman', '11', '19 met', false),
        ].join('');
      }
    },
  },

  // THE CLAPS BOARD. Its own state because the tab row grows to three, the
  // category and period menus are replaced by an order control, and the rows
  // carry two numbers instead of a count and a sample — none of which the other
  // two states render, so nothing would have been measuring any of it.
  //
  // Sorted by TOTAL, which is the default and the case where the rate can be
  // withheld: the last row has not had enough claps available for one, and
  // prints the sample alone instead of a figure.
  'leaderboard-claps': {
    page: 'leaderboard',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      document.querySelectorAll('.profile-tab').forEach(t => {
        const on = t.dataset.measure === 'claps';
        t.classList.toggle('active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      const hide = (id) => { const e = document.getElementById(id); if (e) e.style.display = 'none'; };
      hide('lb-category-select'); hide('lb-subcategory-select'); hide('lb-period-select');
      const order = document.getElementById('lb-clap-order-select');
      if (order) order.style.display = '';

      const row = (rank, name, title, primary, secondary, me) => `
        <div class="leaderboard-row${me ? ' leaderboard-row--me' : ''}">
          <span class="leaderboard-rank">${rank}</span>
          <div class="avatar" style="width:28px;height:28px;background:#A87830;">\u{1F98A}</div>
          <div class="leaderboard-row__info">
            <div class="leaderboard-row__name">${name}</div>
            <div class="leaderboard-row__title">${title}</div>
          </div>
          <div class="leaderboard-row__stats">
            <div class="leaderboard-row__primary">${primary}</div>
            <div class="leaderboard-row__secondary">${secondary}</div>
          </div>
        </div>`;
      const note = document.getElementById('lb-scope-note');
      if (note) note.textContent = 'You and 3 friends';
      const list = document.getElementById('lb-list');
      if (list) {
        list.innerHTML = [
          row(1, 'Bartholomew', 'Relentless Oracle of Antiquity', '84', '22% of 388', false),
          row(2, 'Sam', 'Novice', '31', '19% of 164', true),
          row(3, 'Wilhelmina-Rose', 'Seasoned Atomic Pilgrim', '12', '9% of 133', false),
          row(4, 'Jo', 'Caveman', '1', '6 available', false),
        ].join('');
      }
    },
  },

  // What a brand-new player actually sees: no friends yet. The longest string
  // this page renders, and the first thing anybody signing up will read.
  'leaderboard-no-friends': {
    page: 'leaderboard',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const note = document.getElementById('lb-scope-note');
      if (note) note.textContent = 'Just you';
      const list = document.getElementById('lb-list');
      if (list) {
        list.innerHTML = '<p class="leaderboard-empty">Add friends to build a leaderboard. Tap a signed-in player in a lobby to send a request \u2014 they accept it from their own profile.</p>';
      }
    },
  },

  'leaderboard-proficiency': {
    page: 'leaderboard',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      document.querySelectorAll('.profile-tab').forEach(t => {
        const on = t.dataset.measure === 'proficiency';
        t.classList.toggle('active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      // A category is chosen, so the subcategory menu is showing. That row is
      // three controls wide at 375px and exists in no other state.
      const sub = document.getElementById('lb-subcategory-select');
      if (sub) {
        sub.style.display = '';
        sub.innerHTML = '<option>Ancient &amp; Classical</option>';
      }
      const period = document.getElementById('lb-period-select');
      if (period) period.style.display = '';
      const row = (rank, name, title, primary, secondary, me) => `
        <div class="leaderboard-row${me ? ' leaderboard-row--me' : ''}">
          <span class="leaderboard-rank">${rank}</span>
          <div class="avatar" style="width:28px;height:28px;background:#4A7C59;">\u{1F989}</div>
          <div class="leaderboard-row__info">
            <div class="leaderboard-row__name">${name}</div>
            <div class="leaderboard-row__title">${title}</div>
          </div>
          <div class="leaderboard-row__stats">
            <div class="leaderboard-row__primary">${primary}</div>
            <div class="leaderboard-row__secondary">${secondary}</div>
          </div>
        </div>`;
      const note = document.getElementById('lb-scope-note');
      if (note) note.textContent = 'You and 3 friends · 10+ met to appear';
      const list = document.getElementById('lb-list');
      if (list) {
        list.innerHTML = [
          row(1, 'Bartholomew', 'Relentless Oracle of Antiquity', '94%', '233 of 248 known', false),
          row(2, 'Sam', 'Keeper of Secrets', '72%', '86 of 120 known', true),
          row(3, 'Wilhelmina-Rose', 'Seasoned Pilgrim', '51%', '30 of 60 known', false),
        ].join('');
      }
    },
  },

  'privacy': {
    page: 'privacy',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
    },
  },

  // ==========================================
  // PROFILE.HTML
  //
  // The profile page had NO mock at all, so nothing measured it — the layout
  // sweep only sees what is rendered here. This covers the account box,
  // because that is where the irreversible control lives and an irreversible
  // control that has never been measured on a phone is the wrong one to guess
  // about.
  // ==========================================
  // The three number sections of a profile, with data in them. Until now the
  // only profile mock filled the Account section, so Stats, Mastery and
  // Proficiency have never once been rendered by the sweep — the same gap that
  // let .page-header__back ship with no CSS rule at all.
  //
  // Mastery and Proficiency are both percentages and they measure different
  // things: Mastery is how much of the 4,859-question bank you have got right
  // at least once (so it sits near 1% for a long time and that is correct),
  // Proficiency is how often you are right in a category. Seeing them together
  // is the point of this state.
  //
  // Mirrors the masteryEl / categoriesEl / statsEl innerHTML blocks in
  // js/profile.js. If those change, change this in the same commit.
  'profile-stats': {
    page: 'profile',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');

      // The honeycomb, inlined because inject() is serialised into the browser
      // and cannot import js/honeycomb.js. Kept in step with it by hand — if
      // the real geometry changes, this has to change in the same commit or
      // the sweep is reviewing a shape that never ships.
      function hexmap(items, cols, label, showEmptyState) {
        const SQ = Math.sqrt(3), S = 40, W = SQ * S, VSTEP = 1.5 * S;
        const n = items.length, rows = Math.ceil(n / cols);
        const usable = cols * W + (rows > 1 ? W / 2 : 0);
        const vh = (rows - 1) * VSTEP + 2 * S;
        // Whole-cell shifts only: a short row centred exactly lands off the
        // half-step and its hexes overlap instead of tessellating.
        const leftOf = (row, inRow) => {
          const stagger = (rows > 1 && row % 2) ? W / 2 : 0;
          if (inRow >= cols || rows < 2) return stagger;
          return stagger + Math.max(0, Math.round(((usable - inRow * W) / 2 - stagger) / W)) * W;
        };
        let vw = 0;
        for (let r = 0; r < rows; r++) {
          const inRow = Math.min(cols, n - r * cols);
          vw = Math.max(vw, leftOf(r, inRow) + inRow * W);
        }
        const pts = (cx, cy) => {
          const out = [];
          for (let k = 0; k < 6; k++) {
            const a = (Math.PI / 180) * (60 * k - 90);
            out.push((cx + S * Math.cos(a)).toFixed(2) + ',' + (cy + S * Math.sin(a)).toFixed(2));
          }
          return out.join(' ');
        };
        let clips = '', gs = '';
        for (let i = 0; i < n; i++) {
          const row = Math.floor(i / cols), col = i % cols;
          const inRow = Math.min(cols, n - row * cols);
          const cx = leftOf(row, inRow) + col * W + W / 2, cy = row * VSTEP + S;
          const [emoji, name, done, total] = items[i];
          const f = (total > 0 && done > 0) ? Math.max(0.06, Math.min(1, done / total)) : 0;
          const h = 2 * S * f;
          clips += '<clipPath id="hexclip-' + i + '"><polygon points="' + pts(cx, cy) + '"/></clipPath>';
          gs += '<g class="hexcell' + (f > 0 ? '' : ' hexcell--empty') + (showEmptyState ? ' hexcell--open' : '') + '" data-key="k' + i + '">'
            + '<polygon class="hexcell__bg" points="' + pts(cx, cy) + '"/>'
            + (h > 0 ? '<rect class="hexcell__fill" clip-path="url(#hexclip-' + i + ')" x="' + (cx - W / 2).toFixed(2) + '" y="' + (cy + S - h).toFixed(2) + '" width="' + W.toFixed(2) + '" height="' + h.toFixed(2) + '"/>' : '')
            + '<polygon class="hexcell__edge" points="' + pts(cx, cy) + '"/>'
            + '<text class="hexcell__emoji" x="' + cx.toFixed(2) + '" y="' + (cy - S * 0.16).toFixed(2) + '" text-anchor="middle" dominant-baseline="central">' + emoji + '</text>'
            + (done > 0 ? '<text class="hexcell__count" x="' + cx.toFixed(2) + '" y="' + (cy + S * 0.42).toFixed(2) + '" text-anchor="middle" dominant-baseline="central">' + done + '</text>' : '')
            + '<title>' + name + '</title></g>';
        }
        return '<svg viewBox="0 0 ' + vw.toFixed(2) + ' ' + vh.toFixed(2) + '" role="img" aria-label="' + label + '"><defs>' + clips + '</defs>' + gs + '</svg>';
      }


      const name = document.getElementById('profile-name');
      if (name) name.textContent = 'ArchaeologistAnna';
      const title = document.getElementById('profile-title');
      if (title) title.textContent = 'Seasoned Pilgrim';

      const statsEl = document.getElementById('profile-stats');
      if (statsEl) {
        statsEl.innerHTML = [
          ['47', 'Games'], ['12', 'Wins'], ['26%', 'Win Rate'],
          ['68%', 'Accuracy'], ['⏳', 'Strongest'], ['⚗️', 'Weakest'],
        ].map(([v, l]) =>
          `<div class="profile-stat"><div class="profile-stat__value">${v}</div><div class="profile-stat__label">${l}</div></div>`
        ).join('');
      }

      // FAVOURITE ANSWERS. The measured case: past the floor, so both figures
      // are shown and the note states the denominator. The withheld case is its
      // own state (profile-claps-new) rather than a variant here, because a
      // section whose only difference is two characters is a section nobody
      // will notice is different.
      const clapsSection = document.getElementById('profile-claps-section');
      const clapsEl = document.getElementById('profile-claps');
      if (clapsSection && clapsEl) {
        clapsSection.style.display = '';
        clapsEl.innerHTML = [['23', 'Claps'], ['19%', 'Clap Rate']].map(([v, l]) =>
          `<div class="profile-stat"><div class="profile-stat__value">${v}</div><div class="profile-stat__label">${l}</div></div>`
        ).join('');
        const note = document.getElementById('profile-claps-note');
        if (note) note.textContent = '124 available';
      }

      const masteryEl = document.getElementById('profile-mastery');
      if (masteryEl) {
        const cats = [
          ['⏳', 'History', 84, 412, 20],
          ['⚗️', 'Science', 31, 388, 8],
          ['🎬', 'Pop Culture', 12, 355, 3],
        ];
        masteryEl.innerHTML = `
          <div class="mastery-summary">
            <div class="mastery-summary__text">127 / 4,859 questions mastered</div>
            <div class="mastery-bar"><div class="mastery-bar__fill" style="width: 3%"></div></div>
          </div>
        ` + cats.map(([icon, label, mastered, total, pct], i) => `
          <div class="mastery-group" data-cat="c${i}">
            <div class="mastery-row${i === 0 ? ' mastery-row--expandable' : ''}">
              <span class="mastery-row__icon">${icon}</span>
              <span class="mastery-row__name">${label}</span>
              <span class="mastery-row__fraction">${mastered}/${total}</span>
              <div class="mastery-bar mastery-bar--inline"><div class="mastery-bar__fill" style="width: ${pct}%"></div></div>
              ${i === 0 ? '<span class="mastery-row__chevron">›</span>' : ''}
            </div>
            ${i === 0 ? `<div class="mastery-sub-rows">
              <div class="mastery-row mastery-row--sub">
                <span class="mastery-row__icon">🏛️</span>
                <span class="mastery-row__name">Ancient World</span>
                <span class="mastery-row__fraction">38/104</span>
              </div>
            </div>` : ''}
          </div>
        `).join('');
      }

      // The Map, at the top level. Mirrors renderMasteryMap / js/honeycomb.js.
      // The numbers are deliberately realistic against a 4,859-question bank,
      // which means most cells are a sliver and four are empty — that is what
      // this actually looks like and it is the thing worth reviewing.
      const mapSection = document.getElementById('profile-map-section');
      const mapEl = document.getElementById('profile-map');
      if (mapSection && mapEl) {
        mapSection.style.display = '';
        const HEX = [
          ['⏳', 'History', 84, 412], ['⚗️', 'Science', 31, 388],
          ['🌿', 'Nature', 0, 301], ['📜', 'Arts & Literature', 9, 366],
          ['🏛️', 'Culture & Society', 22, 344], ['🎬', 'Pop Culture', 12, 355],
          ['🌍', 'World Geography', 0, 402], ['💻', 'Technology', 41, 288],
          ['⚽', 'Sports', 3, 331], ['🍕', 'Food & Drink', 0, 276],
          ['🧩', 'Logic', 7, 219], ['🃏', 'Wild Card', 0, 397],
        ];
        mapEl.innerHTML = hexmap(HEX, 4, 'Mastery by category', true);
        const cap = document.getElementById('profile-map-caption');
        if (cap) cap.textContent = '209 of 4,859 mastered';
      }

      // The radar, with a realistic mix: some strong, some weak, several never
      // tried. The untried ones are the case worth rendering — they must read
      // as "not yet" rather than as a zero score.
      const radarSection = document.getElementById('profile-radar-section');
      const radarEl = document.getElementById('profile-radar');
      if (radarSection && radarEl) {
        radarSection.style.display = '';
        const AX = [
          ['⏳', 0.81], ['⚗️', 0.64], ['🌿', 0.0], ['📜', 0.42],
          ['🏛️', 0.55], ['🎬', 0.43], ['🌍', 0.0], ['💻', 0.71],
          ['⚽', 0.18], ['🍕', 0.0], ['🧩', 0.6], ['🃏', 0.33],
        ];
        const V = 100, R = 34, LR = 44, C = V / 2, n = AX.length;
        const pts = (val, radius) => AX.map((a, i) => {
          const ang = (i / n) * Math.PI * 2 - Math.PI / 2;
          const r = (val === null ? a[1] : val) * radius;
          return `${(C + Math.cos(ang) * r).toFixed(2)},${(C + Math.sin(ang) * r).toFixed(2)}`;
        }).join(' ');
        const rings = [0.25, 0.5, 0.75, 1]
          .map(f => `<polygon class="radar__ring" points="${pts(f, R)}"/>`).join('');
        const spokes = pts(1, R).split(' ')
          .map(p => `<line class="radar__spoke" x1="${C}" y1="${C}" x2="${p.split(',')[0]}" y2="${p.split(',')[1]}"/>`).join('');
        const dots = pts(null, R).split(' ').map((p, i) => AX[i][1] > 0
          ? `<circle class="radar__dot" cx="${p.split(',')[0]}" cy="${p.split(',')[1]}" r="1.6"/>` : '').join('');
        const labels = pts(1, LR).split(' ').map((p, i) =>
          `<text class="radar__label${AX[i][1] > 0 ? '' : ' radar__label--untried'}" x="${p.split(',')[0]}" y="${p.split(',')[1]}" text-anchor="middle" dominant-baseline="central">${AX[i][0]}</text>`).join('');
        // The shape spans only the axes with data — mirrors renderRadarSvg.
        // Joining untried categories at the centre crossed the outline into a
        // jagged star that read as broken rather than as a profile.
        const playedPts = pts(null, R).split(' ').filter((_, i) => AX[i][1] > 0).join(' ');
        radarEl.innerHTML = `<svg viewBox="0 0 ${V} ${V}" role="img" aria-label="Proficiency by category">${rings}${spokes}<polygon class="radar__shape" points="${playedPts}"/>${dots}${labels}</svg>`;
        const cap = document.getElementById('profile-radar-caption');
        if (cap) cap.textContent = 'Strongest History 81% · weakest Sports 18% · 3 not tried yet';
      }

      const catsEl = document.getElementById('profile-categories');
      if (catsEl) {
        // Sorted strongest first, each carrying the rank line — mirrors the
        // real render. All four states of that line are represented, because
        // the longest of them is what decides whether the row still fits: a
        // rank plus a target, a rank at the top, and no rank yet.
        const rows = [
          ['⏳', 'History', 81, 'Pilgrim · 112 more right → Guru'],
          ['🌍', 'World Geography', 74, 'Oracle · highest rank'],
          ['⚗️', 'Science', 64, 'Hermit · 13 more right → Hippie'],
          ['🎬', 'Pop Culture', 43, '6 more right → Caveman'],
        ];
        catsEl.innerHTML = rows.map(([icon, label, acc, rank], i) => `
          <div class="profile-category-group" data-category="c${i}">
            <div class="profile-category-row${i === 0 ? ' profile-category-row--expandable' : ''}">
              <span>${icon}</span>
              <span class="profile-category-row__name">${label}<div class="profile-category-row__rank">${rank}</div></span>
              <span class="profile-category-row__accuracy">${acc}%</span>
              ${i === 0 ? '<span class="profile-category-row__chevron">›</span>' : ''}
            </div>
            ${i === 0 ? `<div class="profile-subcategory-rows">
              <div class="profile-category-row profile-category-row--sub">
                <span>🏺</span>
                <span class="profile-category-row__name">Ancient</span>
                <span class="profile-category-row__accuracy">77%</span>
              </div>
              <div class="profile-category-row profile-category-row--sub">
                <span>⚔️</span>
                <span class="profile-category-row__name">Medieval</span>
                <span class="profile-category-row__accuracy">61%</span>
              </div>
            </div>` : ''}
          </div>
        `).join('');
      }

      const tabContent = document.getElementById('profile-tab-content');
      if (tabContent) tabContent.style.display = '';
    },
  },

  // THE WITHHELD CLAP RATE. Under the floor the figure is "--" and the note
  // says how far off it is — the sample is printed either way, which is what
  // makes a missing number honest rather than just missing. It is a state of
  // its own because this is the version every new player sees first, and the
  // longest sentence the section can hold.
  'profile-claps-new': {
    page: 'profile',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const name = document.getElementById('profile-name');
      if (name) name.textContent = 'ArchaeologistAnna';

      const section = document.getElementById('profile-claps-section');
      const el = document.getElementById('profile-claps');
      if (!section || !el) return;
      section.style.display = '';
      el.innerHTML = [['1', 'Claps'], ['--', 'Clap Rate']].map(([v, l]) =>
        `<div class="profile-stat"><div class="profile-stat__value">${v}</div><div class="profile-stat__label">${l}</div></div>`
      ).join('');
      const note = document.getElementById('profile-claps-note');
      if (note) note.textContent = 'Clap rate needs 20 claps available. You have had 6.';

      const tabContent = document.getElementById('profile-tab-content');
      if (tabContent) tabContent.style.display = '';
    },
  },

  // The Map opened into one category. A state of its own because the back
  // button and the category name only exist here — the top-level map in
  // profile-stats renders neither, so nothing was checking that the row fits
  // its own contents at 375px. That is exactly how the lobby overflowed.
  'mastery-map-drilled': {
    page: 'profile',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const name = document.getElementById('profile-name');
      if (name) name.textContent = 'ArchaeologistAnna';

      const mapSection = document.getElementById('profile-map-section');
      const mapEl = document.getElementById('profile-map');
      if (!mapSection || !mapEl) return;
      mapSection.style.display = '';

      // Same geometry as profile-stats; see the note there.
      function hexmap(items, cols, label) {
        const SQ = Math.sqrt(3), S = 40, W = SQ * S, VSTEP = 1.5 * S;
        const n = items.length, rows = Math.ceil(n / cols);
        const usable = cols * W + (rows > 1 ? W / 2 : 0);
        const vh = (rows - 1) * VSTEP + 2 * S;
        // Whole-cell shifts only: a short row centred exactly lands off the
        // half-step and its hexes overlap instead of tessellating.
        const leftOf = (row, inRow) => {
          const stagger = (rows > 1 && row % 2) ? W / 2 : 0;
          if (inRow >= cols || rows < 2) return stagger;
          return stagger + Math.max(0, Math.round(((usable - inRow * W) / 2 - stagger) / W)) * W;
        };
        let vw = 0;
        for (let r = 0; r < rows; r++) {
          const inRow = Math.min(cols, n - r * cols);
          vw = Math.max(vw, leftOf(r, inRow) + inRow * W);
        }
        const pts = (cx, cy) => {
          const out = [];
          for (let k = 0; k < 6; k++) {
            const a = (Math.PI / 180) * (60 * k - 90);
            out.push((cx + S * Math.cos(a)).toFixed(2) + ',' + (cy + S * Math.sin(a)).toFixed(2));
          }
          return out.join(' ');
        };
        let clips = '', gs = '';
        for (let i = 0; i < n; i++) {
          const row = Math.floor(i / cols), col = i % cols;
          const inRow = Math.min(cols, n - row * cols);
          const cx = leftOf(row, inRow) + col * W + W / 2, cy = row * VSTEP + S;
          const [emoji, nm, done, total] = items[i];
          const f = (total > 0 && done > 0) ? Math.max(0.06, Math.min(1, done / total)) : 0;
          const h = 2 * S * f;
          clips += '<clipPath id="hexclip-' + i + '"><polygon points="' + pts(cx, cy) + '"/></clipPath>';
          gs += '<g class="hexcell' + (f > 0 ? '' : ' hexcell--empty') + '" data-key="k' + i + '">'
            + '<polygon class="hexcell__bg" points="' + pts(cx, cy) + '"/>'
            + (h > 0 ? '<rect class="hexcell__fill" clip-path="url(#hexclip-' + i + ')" x="' + (cx - W / 2).toFixed(2) + '" y="' + (cy + S - h).toFixed(2) + '" width="' + W.toFixed(2) + '" height="' + h.toFixed(2) + '"/>' : '')
            + '<polygon class="hexcell__edge" points="' + pts(cx, cy) + '"/>'
            + '<text class="hexcell__emoji" x="' + cx.toFixed(2) + '" y="' + (cy - S * 0.16).toFixed(2) + '" text-anchor="middle" dominant-baseline="central">' + emoji + '</text>'
            + (done > 0 ? '<text class="hexcell__count" x="' + cx.toFixed(2) + '" y="' + (cy + S * 0.42).toFixed(2) + '" text-anchor="middle" dominant-baseline="central">' + done + '</text>' : '')
            + '<title>' + nm + '</title></g>';
        }
        return '<svg viewBox="0 0 ' + vw.toFixed(2) + ' ' + vh.toFixed(2) + '" role="img" aria-label="' + label + '"><defs>' + clips + '</defs>' + gs + '</svg>';
      }

      // Culture & Society — the longest category name in the game, and five
      // subcategories, so this is the widest the head row ever gets.
      const SUBS = [
        ['🗣️', 'Language', 14, 96], ['⚖️', 'Politics & Law', 0, 88],
        ['🕌', 'Religion & Belief', 5, 74], ['💰', 'Economics', 3, 51],
        ['👥', 'Society', 0, 35],
      ];
      mapEl.innerHTML =
        '<div class="hexmap__head">'
        + '<button type="button" class="hexmap__back" id="profile-map-back">‹ All categories</button>'
        + '<span class="hexmap__title">\u{1F3DB}️ Culture &amp; Society</span>'
        + '</div>'
        + hexmap(SUBS, 3, 'Mastery in Culture & Society');
      const cap = document.getElementById('profile-map-caption');
      if (cap) cap.textContent = '22 of 344 mastered in Culture & Society';

      const tabContent = document.getElementById('profile-tab-content');
      if (tabContent) tabContent.style.display = '';
    },
  },

  'profile-account': {
    page: 'profile',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const name = document.getElementById('profile-name');
      if (name) name.textContent = 'ArchaeologistAnna';
      const acct = document.getElementById('profile-account');
      if (!acct) return;
      // Mirrors the accountEl.innerHTML block in js/profile.js. If that
      // changes, change this in the same commit.
      acct.innerHTML = `
        <div class="profile-toggle">
          <span>Show Online Status</span>
          <label class="profile-switch">
            <input type="checkbox" checked>
            <span class="profile-switch__slider"></span>
          </label>
        </div>
        <div class="profile-toggle">
          <span>OLED Black Mode</span>
          <label class="profile-switch">
            <input type="checkbox">
            <span class="profile-switch__slider"></span>
          </label>
        </div>
        <p style="color: var(--color-text-dim); font-size: var(--text-sm); margin: var(--space-md) 0 var(--space-sm);">archaeologist.anna@example.com</p>
        <button class="btn btn-secondary btn-block">Sign Out</button>
        <div class="danger-zone">
          <div class="danger-zone__title">Delete Account</div>
          <p class="danger-zone__text">
            Permanently removes your account, stats, history, titles and friends.
            This cannot be undone and you will not be able to sign in again.
          </p>
          <button class="btn btn-danger btn-block">Delete Account</button>
        </div>
      `;
      const tabContent = document.getElementById('profile-tab-content');
      if (tabContent) tabContent.style.display = '';
    },
  },

  // The confirmation half, which is the state a player is actually in when
  // they are one tap from destroying their account.
  'profile-delete-confirm': {
    page: 'profile',
    screen: null,
    inherits: 'profile-account',
    inject: () => {
      const zone = document.querySelector('.danger-zone');
      if (!zone) return;
      const btn = zone.querySelector('.btn-danger');
      if (btn) btn.remove();
      const box = document.createElement('div');
      box.innerHTML = `
        <p class="danger-zone__text">Type <strong>DELETE</strong> to confirm.</p>
        <input type="text" class="input" value="DELETE">
        <button class="btn btn-danger btn-block" style="margin-top: var(--space-sm);">Permanently Delete</button>
        <button class="btn btn-secondary btn-block" style="margin-top: var(--space-xs);">Cancel</button>
      `;
      zone.appendChild(box);
    },
  },

  // A guest's own profile: games counted, the rest locked, and two account
  // buttons with no sales copy (owner, 2026-11-19). Mirrors the guest branch
  // of renderProfile() in js/profile.js; change them together.
  'profile-guest': {
    page: 'profile',
    screen: null,
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      const name = document.getElementById('profile-name'); if (name) name.textContent = 'QuizMasterMax';
      const title = document.getElementById('profile-title'); if (title) title.textContent = 'Novice';
      const stat = (v, l, locked) => `<div class="profile-stat${locked ? ' profile-stat--locked' : ''}"><div class="profile-stat__value">${v}</div><div class="profile-stat__label">${l}</div></div>`;
      document.getElementById('profile-tab-content').innerHTML = `
        <div class="profile-section">
          <div class="profile-section__label">Stats</div>
          <div class="profile-stats">${stat(4, 'Games')}${stat('\u2014', 'Wins', 1)}${stat('\u2014', 'Win Rate', 1)}${stat('\u2014', 'Accuracy', 1)}${stat('\u2014', 'Strongest', 1)}${stat('\u2014', 'Weakest', 1)}</div>
        </div>
        <div class="profile-section" style="padding-bottom: var(--space-2xl);">
          <div class="guest-account-buttons">
            <button class="btn btn-primary btn-block">Create Account</button>
            <button class="btn btn-secondary btn-block" style="margin-top: var(--space-sm);">Sign In</button>
          </div>
        </div>`;
    },
  },

  'display-name-modal': {
    page: 'game',
    screen: 'question-screen',
    inject: () => {
      const modal = document.getElementById('display-name-modal');
      if (modal) { modal.style.display = ''; modal.classList.add('active'); }
      document.getElementById('question-text').textContent = 'What ancient wonder was located in the city of Babylon?';
    },
  },

  'host-settings-sheet': {
    page: 'game',
    screen: 'question-screen',
    inject: () => {
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');
      document.getElementById('question-category').textContent = '⏳ History';
      document.getElementById('question-progress').textContent = 'Question 3 of 10';
      document.getElementById('question-text').textContent = 'What ancient wonder was located in the city of Babylon?';
      const sheet = document.getElementById('host-settings-sheet');
      if (sheet) sheet.classList.add('active');
      const ap = document.querySelector('[data-game-setting="autoProceed"] [data-value="0"]');
      if (ap) ap.classList.add('active');
      // The fixed half, filled as fillRoomSettingsSheet fills it. The timer
      // and Chaos are locked once a game starts (owner, 2026-10-28).
      document.getElementById('room-settings-category').textContent = '⏳ History';
      document.getElementById('room-settings-questions').textContent = '10';
      document.getElementById('room-settings-timer').textContent = '30s';
      document.getElementById('room-settings-chaos').textContent = 'On 🔥';
      document.querySelectorAll('#host-settings-sheet [data-chaos-setting]').forEach(el => el.classList.remove('hidden'));
      document.querySelectorAll('.host-settings-gear').forEach(g => g.classList.remove('hidden'));
    },
  },

  // What every OTHER player sees on tapping the gear (owner, 2026-10-28): the
  // same settings, as words, with no controls and no Return to Lobby.
  'player-settings-sheet': {
    page: 'game',
    screen: 'question-screen',
    inherits: 'host-settings-sheet',
    inject: () => {
      const sheet = document.getElementById('host-settings-sheet');
      sheet.classList.add('is-readonly');
      const by = document.getElementById('room-settings-by');
      by.textContent = 'Set by the host · ArchaeologistAnna';
      by.classList.remove('hidden');
      const words = { autoProceed: 'Off' };
      document.querySelectorAll('.room-settings__value[data-value-for]').forEach(el => {
        el.textContent = words[el.dataset.valueFor];
      });
    },
  },

  'chat-open': {
    page: 'game',
    screen: 'reveal-screen',
    injectArgs: () => PLAYERS,
    inject: (P) => {
      function av(p, x) { return '<div class="avatar' + (x||'') + '" style="background:' + p.color + '">' + p.emoji + '</div>'; }
      document.querySelectorAll('.modal-overlay').forEach(m => m.style.display = 'none');

      document.getElementById('reveal-category').textContent = '⏳ History';
      document.getElementById('reveal-progress').textContent = 'Question 3 of 10';
      document.getElementById('reveal-question-text').textContent = 'What ancient wonder was located in the city of Babylon?';
      document.getElementById('reveal-answer').textContent = 'Hanging Gardens';

      const drawer = document.getElementById('chat-drawer');
      if (drawer) drawer.classList.add('open');
      const messages = document.getElementById('chat-drawer-messages');
      if (messages) {
        messages.innerHTML =
          '<div class="chat-row"><div class="avatar-wrap">' + av(P[2],' avatar--chat') + '</div><div class="chat-bubble"><strong>' + P[2].name + '</strong> Great question! 🎯</div></div>' +
          '<div class="chat-row"><div class="avatar-wrap">' + av(P[4],' avatar--chat') + '</div><div class="chat-bubble"><strong>' + P[4].name + '</strong> I was so close!</div></div>' +
          '<div class="chat-row"><div class="avatar-wrap">' + av(P[0],' avatar--chat') + '</div><div class="chat-bubble"><strong>' + P[0].name + '</strong> Nice round everyone 👏</div></div>' +
          '<div class="chat-row"><div class="avatar-wrap">' + av(P[1],' avatar--chat') + '</div><div class="chat-bubble"><strong>' + P[1].name + '</strong> History is my weakness 😅</div></div>';
      }

      const bar = document.getElementById('chat-bar');
      if (bar) bar.classList.remove('hidden');
    },
  },
};

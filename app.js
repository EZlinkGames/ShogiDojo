/* Shogi Dojo app: accounts, settings, screens, game flow. */
(function () {
  const $ = (s) => document.querySelector(s), $$ = (s) => Array.from(document.querySelectorAll(s));
  const S = Shogi, AI = ShogiAI, PZ = Pieces;

  // ---------- Storage ----------
  // Saved in localStorage and mirrored to IndexedDB, so accounts and the
  // "stay signed in" session survive closing the browser or restarting the laptop,
  // also when index.html is opened straight from disk (file://).
  const mem = {};
  const IDB = {
    db: null,
    open() {
      if (this.db) return Promise.resolve(this.db);
      return new Promise((res) => {
        try {
          const r = indexedDB.open('shogiDojo', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('kv');
          r.onsuccess = () => { IDB.db = r.result; res(IDB.db); };
          r.onerror = () => res(null);
        } catch (e) { res(null); }
      });
    },
    async get(k) {
      const db = await this.open(); if (!db) return null;
      return new Promise((res) => {
        try { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result ?? null); q.onerror = () => res(null); }
        catch (e) { res(null); }
      });
    },
    async set(k, v) { const db = await this.open(); if (!db) return; try { db.transaction('kv', 'readwrite').objectStore('kv').put(v, k); } catch (e) { } },
    async del(k) { const db = await this.open(); if (!db) return; try { db.transaction('kv', 'readwrite').objectStore('kv').delete(k); } catch (e) { } }
  };
  const store = {
    get(k) { try { const v = localStorage.getItem(k); return v ?? mem[k] ?? null; } catch (e) { return mem[k] ?? null; } },
    set(k, v) { mem[k] = v; try { localStorage.setItem(k, v); } catch (e) { } IDB.set(k, v); },
    del(k) { delete mem[k]; try { localStorage.removeItem(k); } catch (e) { } IDB.del(k); }
  };
  const tab = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { } },
    del(k) { try { sessionStorage.removeItem(k); } catch (e) { } }
  };
  // Restore from IndexedDB if localStorage was cleared or is unavailable
  async function hydrate() {
    for (const k of [USERS, SESSION]) {
      let has = false; try { has = localStorage.getItem(k) !== null; } catch (e) { }
      if (!has) { const v = await IDB.get(k); if (v !== null) { mem[k] = v; try { localStorage.setItem(k, v); } catch (e) { } } }
    }
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
  }
  const USERS = 'shogiDojo.users', SESSION = 'shogiDojo.session';
  const DEF = { pieces: 'traditional', bg: 'washi', board: 'kaya', music: false, musicStyle: 'koto', vol: 0.6, sfx: true, hints: true, autoFlip: true, extraPieces: false, botTime: 10, byoyomi: 10, samurai: true, customOn: false, custom: null };
  const BGS = [['washi', 'Washi paper'], ['sakura', 'Sakura'], ['kinkaku', 'Kinkaku-ji'], ['sensoji', 'Sensō-ji'], ['inari', 'Fushimi Inari'], ['ryoanji', 'Ryōan-ji'], ['seigaiha', 'Seigaiha'], ['fuji', 'Fuji at dusk'], ['take', 'Bamboo'], ['asanoha', 'Asanoha']];
  const BOARDS = [['kaya', 'Kaya'], ['hinoki', 'Hinoki'], ['keyaki', 'Keyaki'], ['kuri', 'Chestnut'], ['urushi', 'Red lacquer'], ['paper', 'Folding paper']];

  const users = () => { try { return JSON.parse(store.get(USERS)) || {}; } catch (e) { return {}; } };
  const saveUsers = (u) => store.set(USERS, JSON.stringify(u));
  let me = null;
  const acct = () => users()[me];
  function updateAcct(fn) { const u = users(); if (!u[me]) return; fn(u[me]); saveUsers(u); }
  const settings = () => Object.assign({}, DEF, (acct() || {}).settings || {});
  function setSetting(k, v) { updateAcct((a) => { a.settings = Object.assign({}, DEF, a.settings || {}); a.settings[k] = v; }); applySettings(); }

  async function hash(pw, salt) {
    const data = salt + ':' + pw;
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch (e) {
      let h = 2166136261; for (let i = 0; i < data.length; i++) { h ^= data.charCodeAt(i); h = Math.imul(h, 16777619); }
      return 'f' + (h >>> 0).toString(16);
    }
  }

  // ---------- Screens ----------
  function show(id) {
    $$('.screen').forEach((s) => s.classList.remove('active'));
    $('#scr-' + id).classList.add('active');
    if (id !== 'game') $('#logoutBtn').style.display = me ? '' : 'none';
    if (id === 'menu') renderMenu();
    if (id === 'bots') renderBots();
    if (id === 'settings') renderSettings();
    if (id === 'learn') renderPath();
    if (id === 'bots' || id === 'online') renderImag();
    window.scrollTo(0, 0);
  }
  function go(target) {
    if (target === 'local') { renderImag(); $('#localModal').classList.add('on'); return; }
    show(target);
  }
  // Quick "Imaginary pieces" switch shown before every game (same setting as in Settings)
  function renderImag() {
    if (!me) return;
    const s = settings(), on = !!s.extraPieces;
    const names = [];
    if (s.samurai) names.push('Samurai 侍将');
    if (s.customOn && s.custom) names.push(`${s.custom.name} ${s.custom.kanji}`);
    const what = !on ? 'Standard shogi' : names.length ? 'With ' + names.join(' and ') : 'On, but no piece chosen yet: pick one in Settings → Other';
    $$('[data-imag]').forEach((seg) => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b.dataset.v === '1') === on)));
    $$('.imag-what').forEach((el) => (el.textContent = what));
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-imag] button'); if (!b) return;
    setSetting('extraPieces', b.dataset.v === '1'); renderImag();
  });
  $('#localBack').addEventListener('click', () => $('#localModal').classList.remove('on'));
  $('#localStart').addEventListener('click', () => { $('#localModal').classList.remove('on'); startGame('local'); });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-go]');
    if (b) go(b.dataset.go);
  });

  // ---------- Auth ----------
  let registering = false;
  $$('.tab').forEach((t) => t.addEventListener('click', () => {
    registering = t.dataset.tab === 'register';
    $$('.tab').forEach((x) => x.classList.toggle('on', x === t));
    $('#authForm').classList.toggle('registering', registering);
    $('#authSubmit').textContent = registering ? 'Create account' : 'Sign in';
    $('#authPass').autocomplete = registering ? 'new-password' : 'current-password';
    $('#authMsg').textContent = '';
  }));
  $('#authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#authUser').value.trim(), pw = $('#authPass').value;
    const msg = $('#authMsg');
    if (!name) return;
    const u = users(), key = name.toLowerCase();
    if (registering) {
      if (u[key]) { msg.textContent = 'That name is already taken in this dōjo.'; return; }
      if (pw.length < 3) { msg.textContent = 'Use at least 3 characters.'; return; }
      if (pw !== $('#authPass2').value) { msg.textContent = 'Passwords do not match.'; return; }
      const salt = Math.random().toString(36).slice(2);
      u[key] = { display: name, salt, hash: await hash(pw, salt), settings: Object.assign({}, DEF), stats: { bots: {}, local: 0, letter: 0 }, created: Date.now() };
      saveUsers(u);
    } else {
      if (!u[key] || (await hash(pw, u[key].salt)) !== u[key].hash) { msg.textContent = 'Name or password is incorrect.'; return; }
    }
    login(key, $('#authRemember').checked);
  });
  function login(key, remember = true) {
    me = key;
    // SakuraBox link: share only the account name (never the password)
    try { localStorage.setItem('sakurabox.link.shogi', JSON.stringify({ name: users()[key].display, code: '', at: Date.now() })); } catch (e) { }
    if (remember) { store.set(SESSION, key); tab.del(SESSION); }
    else { tab.set(SESSION, key); store.del(SESSION); }
    $('#authPass').value = ''; $('#authPass2').value = '';
    $('#userBadge').textContent = '☗ ' + acct().display;
    $('#logoutBtn').style.display = '';
    applySettings();
    show('menu');
    checkPendingRoom();
  }
  $('#logoutBtn').addEventListener('click', () => {
    cancelBot(); netReset(); game = null; me = null; store.del(SESSION); tab.del(SESSION);
    try { localStorage.removeItem('sakurabox.link.shogi'); } catch (e) { }
    $('#saveOut').value = ''; $('#saveInfo').textContent = ''; $('#saveCopy').disabled = $('#saveDownload').disabled = true;
    $('#userBadge').textContent = ''; $('#logoutBtn').style.display = 'none';
    Music.stop(); updateMusicBtn();
    document.body.className = 'bg-washi';
    show('auth');
  });

  // ---------- Settings ----------
  function applySettings() {
    const s = settings();
    document.body.className = 'bg-' + s.bg;
    const bw = $('#boardWrap'); bw.className = 'board-wrap bd-' + s.board;
    Music.setVolume(s.vol); Music.setSfx(s.sfx);
    if (s.musicStyle !== lastStyle) { lastStyle = s.musicStyle; Music.setStyle(s.musicStyle); }
    if (s.music && audioUnlocked) Music.play().then(updateMusicBtn); else if (!s.music) Music.stop();
    updateMusicBtn();
    if (game) render();
  }
  let lastStyle = null;
  function updateMusicBtn() { $('#musicBtn').classList.toggle('on', Music.isPlaying()); }
  let audioUnlocked = false;
  document.addEventListener('pointerdown', () => {
    if (audioUnlocked) return;
    audioUnlocked = true;
    Music.unlock();
    if (me && settings().music) Music.play().then(updateMusicBtn);
  }, true);
  $('#musicBtn').addEventListener('click', async () => {
    if (!Music.available()) { alert('Music could not load in this browser.'); return; }
    if (Music.isPlaying()) { Music.stop(); if (me) setSetting('music', false); }
    else { await Music.play(); if (me) setSetting('music', true); }
    updateMusicBtn();
  });

  function renderSettings() {
    const s = settings();
    $('#setName').textContent = acct().display;
    $$('.setset .opt').forEach((o) => o.classList.toggle('on', o.dataset.pieces === s.pieces));
    const sample = [5];
    $('#prevTrad').innerHTML = sample.map((t) => `<div class="prev-cell">${PZ.pieceHTML(t, 'traditional')}</div>`).join('');
    $('#prevEnglish').innerHTML = sample.map((t) => `<div class="prev-cell">${PZ.pieceHTML(t, 'english')}</div>`).join('');
    $('#prevSimple').innerHTML = sample.map((t) => `<div class="prev-cell">${PZ.pieceHTML(t, 'simple')}</div>`).join('');
    $('#prevGuide').innerHTML = sample.map((t) => `<div class="prev-cell">${PZ.pieceHTML(t, 'guide')}</div>`).join('');
    $('#bgChoices').innerHTML = BGS.map(([k, n]) => `<button class="swatch${s.bg === k ? ' on' : ''}" data-bg="${k}"><span class="sw bg-${k}"></span>${n}</button>`).join('');
    $('#boardChoices').innerHTML = BOARDS.map(([k, n]) => `<button class="swatch${s.board === k ? ' on' : ''}" data-bd="${k}"><span class="sw bd-${k}"></span>${n}</button>`).join('');
    $('#setMusic').checked = s.music; $('#setVol').value = s.vol;
    $('#setStyle').innerHTML = Music.STYLES.map(([k, n]) => `<option value="${k}"${k === s.musicStyle ? ' selected' : ''}>${n}</option>`).join(''); $('#setSfx').checked = s.sfx; $('#setHints').checked = s.hints; $('#setFlip').checked = s.autoFlip; $('#setExtra').checked = s.extraPieces;
    $('#prevExtra').innerHTML = [16, 17].map((t) => `<div class="prev-cell">${PZ.pieceHTML(t, s.pieces)}</div>`).join('');
    $('#imagOpts').classList.toggle('off', !s.extraPieces);
    $('#setSamurai').checked = s.samurai; $('#setCustomOn').checked = !!(s.customOn && s.custom);
    $('#setCustomOn').disabled = !s.custom;
    if (s.custom) {
      const c = s.custom;
      $('#customLabel').innerHTML = `<b></b> · <span class="jp"></span>`;
      $('#customLabel b').textContent = c.name; $('#customLabel .jp').textContent = c.kanji;
      $('#renameRow').classList.add('on'); $('#renameRow').classList.toggle('nopro', !c.promo);
      for (const [id, k] of [['#rnName', 'name'], ['#rnKanji', 'kanji'], ['#rnPName', 'pname'], ['#rnPKanji', 'pkanji']]) {
        if (document.activeElement !== $(id)) $(id).value = c[k] || '';
      }
      S.setCustom(Object.assign({}, s.custom, { on: true })); PZ.setCustom(s.custom);
      $('#prevCustom').innerHTML = [S.CUS].concat(s.custom.promo ? [S.CUSP] : []).map((t) => `<div class="prev-cell">${PZ.pieceHTML(t, s.pieces)}</div>`).join('');
      $('#customDesc').textContent = describe(s.custom);
      $('#editPieceBtn').textContent = 'Edit piece';
      useRules();
    } else {
      $('#customLabel').textContent = 'Your own piece · 創作駒';
      $('#renameRow').classList.remove('on');
      $('#prevCustom').innerHTML = '';
      $('#customDesc').textContent = 'Design a piece: its name, kanji, how it moves and what it promotes to.';
      $('#editPieceBtn').textContent = 'Create piece';
    }
  }
  $('#scr-settings').addEventListener('click', (e) => {
    const p = e.target.closest('[data-pieces]'); if (p) { setSetting('pieces', p.dataset.pieces); renderSettings(); }
    const b = e.target.closest('[data-bg]'); if (b) { setSetting('bg', b.dataset.bg); renderSettings(); }
    const d = e.target.closest('[data-bd]'); if (d) { setSetting('board', d.dataset.bd); renderSettings(); }
  });
  $('#setMusic').addEventListener('change', async (e) => { if (e.target.checked) { await Music.play(); } setSetting('music', e.target.checked); });
  $('#setVol').addEventListener('input', (e) => setSetting('vol', parseFloat(e.target.value)));
  $('#setStyle').addEventListener('change', async (e) => {
    setSetting('musicStyle', e.target.value);
    if (!Music.isPlaying()) { await Music.play(); setSetting('music', true); $('#setMusic').checked = true; }
    updateMusicBtn();
  });
  $('#setSfx').addEventListener('change', (e) => setSetting('sfx', e.target.checked));
  $('#setHints').addEventListener('change', (e) => setSetting('hints', e.target.checked));
  $('#setFlip').addEventListener('change', (e) => setSetting('autoFlip', e.target.checked));
  $('#setExtra').addEventListener('change', (e) => { setSetting('extraPieces', e.target.checked); renderSettings(); });
  $('#setSamurai').addEventListener('change', (e) => setSetting('samurai', e.target.checked));
  $('#setCustomOn').addEventListener('change', (e) => setSetting('customOn', e.target.checked));
  // quick rename of your own piece, straight from the settings card
  const RN_DEF = { name: 'Custom', kanji: '創', pname: 'Promoted', pkanji: '成' };
  [['#rnName', 'name'], ['#rnKanji', 'kanji'], ['#rnPName', 'pname'], ['#rnPKanji', 'pkanji']].forEach(([id, k]) => {
    $(id).addEventListener('input', (e) => {
      const v = e.target.value.trim();
      updateAcct((a) => { if (a.settings && a.settings.custom) a.settings.custom[k] = v || RN_DEF[k]; });
      renderSettings();
    });
    $(id).addEventListener('blur', () => renderSettings());
  });

  // ---------- Menu & bots ----------
  function renderMenu() {
    const a = acct();
    $('#greet').textContent = 'ようこそ · welcome back';
    $('#greetName').textContent = a.display + ', choose your path';
    let w = 0, l = 0, top = 0;
    for (const [lv, r] of Object.entries(a.stats.bots || {})) { w += r.w || 0; l += r.l || 0; if (r.w) top = Math.max(top, +lv); }
    $('#statsLine').textContent = `Record vs bots: ${w} wins · ${l} losses` + (top ? ` · strongest defeated: ${AI.BOTS[top - 1].name} (level ${top})` : '') + ` · two-player games: ${a.stats.local || 0}` + (a.stats.online ? ` · online: ${a.stats.online.w}W ${a.stats.online.l}L` : '');
  }
  let sidePref = '0';
  $('#sideSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    sidePref = b.dataset.side; $$('#sideSeg button').forEach((x) => x.classList.toggle('on', x === b));
  });
  function renderBots() {
    const s = settings();
    $('#timeSeg').innerHTML = [0, 1, 3, 5, 10, 15, 20, 30, 60].map((m) => `<button data-min="${m}" class="${m === s.botTime ? 'on' : ''}">${m ? m + ' min' : 'No clock'}</button>`).join('');
    $('#byoRange').value = s.byoyomi; $('#byoVal').textContent = s.byoyomi + ' s';
    $('#byoWrap').classList.toggle('off', !s.botTime);
    const st = acct().stats.bots || {};
    $('#botGrid').innerHTML = AI.BOTS.map((b, i) => {
      const r = st[i + 1] || {};
      const bars = Array.from({ length: 10 }, (_, j) => `<i class="${j <= i ? 'f' : ''}"></i>`).join('');
      return `<button class="bot" data-level="${i + 1}"><span class="bar">${bars}</span><span class="lv">Level ${i + 1}</span><span class="bk">${b.kanji}</span><span class="bn">${b.name}</span><span class="br">${b.rank}</span><p>${b.blurb}</p><span class="rec">${r.w || 0}W · ${r.l || 0}L${r.d ? ' · ' + r.d + 'D' : ''}</span></button>`;
    }).join('');
  }
  $('#timeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    setSetting('botTime', +b.dataset.min); renderBots();
  });
  $('#byoRange').addEventListener('input', (e) => { $('#byoVal').textContent = e.target.value + ' s'; });
  $('#byoRange').addEventListener('change', (e) => setSetting('byoyomi', +e.target.value));
  $('#botGrid').addEventListener('click', (e) => {
    const b = e.target.closest('.bot'); if (!b) return;
    const human = sidePref === 'r' ? (Math.random() < 0.5 ? 0 : 1) : +sidePref;
    startGame('bot', { level: +b.dataset.level, human });
  });

  // ---------- Game ----------
  let game = null;
  const cells = [];
  (function buildBoard() {
    const bd = $('#board');
    for (let i = 0; i < 81; i++) { const c = document.createElement('div'); c.className = 'cell'; c.dataset.i = i; bd.appendChild(c); cells.push(c); }
    for (const x of [1 / 3, 2 / 3]) for (const y of [1 / 3, 2 / 3]) {
      const h = document.createElement('div'); h.className = 'hoshi'; h.style.left = x * 100 + '%'; h.style.top = y * 100 + '%'; bd.appendChild(h);
    }
  })();

  // Make the rules and piece drawings match the current game's custom piece
  function useRules() { const c = game ? game.custom : null; S.setCustom(c); if (c) PZ.setCustom(c); }

  function startGame(mode, opts = {}) {
    cancelBot();
    const ck = opts.clock !== undefined ? opts.clock : (mode === 'bot' && settings().botTime > 0 ? { min: settings().botTime, byo: settings().byoyomi } : null);
    game = {
      mode, level: opts.level || 0, human: opts.human ?? 0,
      extra: opts.extra !== undefined ? !!opts.extra : !!(settings().extraPieces && settings().samurai),
      custom: opts.custom !== undefined ? opts.custom : ((settings().extraPieces && settings().customOn && settings().custom) ? Object.assign({}, settings().custom, { on: true }) : null),
      pos: null, moves: [], texts: [], reps: {}, over: null,
      flip: (mode === 'bot' || mode === 'letter' || mode === 'online') && (opts.human === 1),
      lastFrom: -1, lastTo: -1, sel: null, thinking: false,
      clock: (ck && ck.min > 0) ? {
        main: [ck.min * 60000, ck.min * 60000], byo: ck.byo * 1000,
        inByo: [false, false], turnStart: Date.now(), stopped: false
      } : null
    };
    useRules();
    game.pos = S.Pos.initial(game.extra, game.custom);
    game.legal = game.pos.legalMoves();
    game.reps[game.pos.key()] = 1;
    $('#letterBox').classList.toggle('on', mode === 'letter');
    $('#netStatus').classList.toggle('on', mode === 'online');
    $('#undoBtn').style.display = mode === 'letter' || mode === 'online' ? 'none' : '';
    $('#letterIn').value = '';
    show('game');
    render();
    maybeBot();
  }

  function names() {
    const a = acct(), you = a ? a.display : 'You';
    if (game.mode === 'bot') {
      const b = AI.BOTS[game.level - 1], bn = `${b.kanji} ${b.name} · Lv ${game.level}`;
      return game.human === 0 ? [you, bn] : [bn, you];
    }
    if (game.mode === 'letter') return game.human === 0 ? [you, 'Friend'] : ['Friend', you];
    if (game.mode === 'online') { const o = (NET.oppName || 'Opponent') + ' · online'; return game.human === 0 ? [you, o] : [o, you]; }
    return [you + ' · Sente', 'Guest · Gote'];
  }
  function controllable(side) {
    if (!game || game.over || game.thinking) return false;
    if (game.pos.side !== side) return false;
    if (game.mode === 'local') return true;
    return side === game.human;
  }

  function render() {
    if (!game) return;
    useRules();
    const s = settings(), pos = game.pos, flip = game.flip, set = s.pieces;
    const sel = game.sel;
    let dests = new Map();
    if (sel && s.hints) for (const m of game.legal) {
      const f = S.mFrom(m);
      if ((sel.h && f === 81 + sel.h) || (!sel.h && f === sel.sq)) dests.set(S.mTo(m), true);
    }
    const chk = pos.inCheck(pos.side) ? pos.king[pos.side] : -1;
    for (let i = 0; i < 81; i++) {
      const sq = flip ? 80 - i : i, v = pos.b[sq], c = cells[i];
      c.dataset.sq = sq;
      c.innerHTML = v ? PZ.pieceHTML(v, set, flip) : '';
      c.className = 'cell'
        + (sq === game.lastTo || sq === game.lastFrom ? ' last' : '')
        + (sel && !sel.h && sel.sq === sq ? ' sel' : '')
        + (dests.has(sq) ? ' dest' + (v ? ' cap' : '') : '')
        + (sq === chk ? ' check' : '')
        + (v && (v > 0 ? 0 : 1) === pos.side && controllable(pos.side) ? ' mine' : '');
    }
    const files = [9, 8, 7, 6, 5, 4, 3, 2, 1], ranks = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
    $('#coordsTop').innerHTML = (flip ? files.slice().reverse() : files).map((f) => `<span>${f}</span>`).join('');
    $('#coordsRight').innerHTML = (flip ? ranks.slice().reverse() : ranks).map((r) => `<span>${r}</span>`).join('');
    // hands: #hand0 = bottom stand, #hand1 = top stand
    const nm = names();
    const bottom = flip ? 1 : 0, top = 1 - bottom;
    [[bottom, '0'], [top, '1']].forEach(([side, slot]) => {
      const h = pos.hand[side];
      let html = '';
      for (const t of S.HAND_TYPES) if (h[t]) {
        const can = controllable(side);
        html += `<div class="hp${can ? ' can' : ''}${sel && sel.h === t && pos.side === side ? ' sel' : ''}" data-side="${side}" data-t="${t}">${PZ.pieceHTML(side === 0 ? t : -t, set, flip)}${h[t] > 1 ? `<span class="cnt">${h[t]}</span>` : ''}</div>`;
      }
      $('#hand' + slot).innerHTML = html;
      $('#name' + slot).textContent = nm[side];
      $('#tag' + slot).querySelector('.mk').textContent = side === 0 ? '☗' : '☖';
      $('#tag' + slot).classList.toggle('turn', !game.over && pos.side === side);
    });
    // status
    let st;
    const who = nm[pos.side];
    if (game.over) st = `<b>${game.over.title}</b>${game.over.text}`;
    else {
      st = `<b>${pos.side === 0 ? '☗' : '☖'} ${who} to move</b>`;
      if (chk >= 0) st += '王手 · Check!';
      else if (game.mode === 'letter' && pos.side !== game.human) st += 'Waiting for your friend\'s code…';
      else st += `Move ${game.moves.length + 1}`;
    }
    $('#status').innerHTML = st;
    $('#thinking').classList.toggle('on', game.thinking);
    $('#thinking span').textContent = game.mode === 'bot' ? `${AI.BOTS[game.level - 1].name} is thinking…` : 'Thinking…';
    const k = $('#kifu');
    k.innerHTML = game.texts.length ? game.texts.map((t, i) => `<div class="${i === game.texts.length - 1 ? 'now' : ''}"><span>${i + 1}</span>${t}</div>`).join('') : '<div class="muted" style="font-family:var(--latin)">棋譜 · the move record appears here</div>';
    k.scrollTop = k.scrollHeight;
    if (game.mode === 'letter') $('#letterOut').value = encodeGame();
    if (game.mode === 'online') renderNet();
    // two players on one screen: no leaving halfway (resign ends the game instead)
    const lockIn = game.mode === 'local' && !game.over && $('#scr-game').classList.contains('active');
    $('#leaveBtn').style.display = lockIn ? 'none' : '';
    $('#logoutBtn').style.display = lockIn || !me ? 'none' : '';
    updateClocks();
  }

  // input
  $('#board').addEventListener('click', (e) => {
    const c = e.target.closest('.cell'); if (!c || !game) return;
    const sq = +c.dataset.sq, pos = game.pos, v = pos.b[sq];
    const sel = game.sel;
    if (sel) {
      const opts = game.legal.filter((m) => S.mTo(m) === sq && (sel.h ? S.mFrom(m) === 81 + sel.h : S.mFrom(m) === sel.sq));
      if (opts.length === 1) { game.sel = null; return humanMove(opts[0]); }
      if (opts.length === 2) { game.sel = null; return askPromotion(opts, sel); }
    }
    if (v && (v > 0 ? 0 : 1) === pos.side && controllable(pos.side)) {
      game.sel = sel && !sel.h && sel.sq === sq ? null : { sq };
    } else game.sel = null;
    render();
  });
  $('.game').addEventListener('click', (e) => {
    const hp = e.target.closest('.hp'); if (!hp || !game) return;
    const side = +hp.dataset.side, t = +hp.dataset.t;
    if (!controllable(side)) return;
    game.sel = game.sel && game.sel.h === t ? null : { h: t };
    render();
  });

  let promoCancel = null;
  function askPromotion(opts, prevSel) {
    const pos = game.pos, m0 = opts[0], f = S.mFrom(m0), v = pos.b[f];
    const pv = v > 0 ? S.PRO[v] : -S.PRO[-v];
    const box = $('#promoOpts');
    box.innerHTML = `<button data-p="1">${PZ.pieceHTML(pv, settings().pieces, false)}<small>Promote · 成</small></button><button data-p="0">${PZ.pieceHTML(v, settings().pieces, false)}<small>Keep · 不成</small></button>`;
    $('#promoModal').classList.add('on');
    promoCancel = () => {
      $('#promoModal').classList.remove('on');
      promoCancel = null;
      game.sel = prevSel || null; // piece stays selected so you can pick another square
      render();
    };
    box.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      $('#promoModal').classList.remove('on');
      promoCancel = null;
      const want = +b.dataset.p;
      humanMove(opts.find((m) => S.mPro(m) === want));
    };
  }
  $('#promoBack').addEventListener('click', () => promoCancel && promoCancel());
  $('#promoModal').addEventListener('click', (e) => { if (e.target.id === 'promoModal' && promoCancel) promoCancel(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && promoCancel) promoCancel(); });

  function humanMove(m) {
    const side = game.pos.side;
    playMove(m); maybeBot();
    if (game.mode === 'online' && game.moves[game.moves.length - 1] === m) netSendMove(m, side);
  }

  function playMove(m, silent, remote) {
    useRules();
    const pos = game.pos;
    if (!silent && !remote && game.clock) {
      if (chargeClock(pos.side)) { cancelBot(); endGame(pos.side ^ 1, 'time'); if (game.mode === 'online') netSend({ t: 'timeout' }); render(); return; }
    }
    const txt = S.moveText(pos, m, game.lastTo);
    pos.make(m); pos.stack.length = 0;
    game.moves.push(m); game.texts.push(txt);
    game.lastFrom = S.mFrom(m) < 81 ? S.mFrom(m) : -1; game.lastTo = S.mTo(m);
    game.sel = null;
    const key = pos.key(); game.reps[key] = (game.reps[key] || 0) + 1;
    game.legal = pos.legalMoves();
    if (!silent) Music.click();
    if (!game.legal.length) endGame(pos.side ^ 1, 'mate', silent);
    else if (game.reps[key] >= 4) endGame(-1, 'rep', silent);
    else if (game.moves.length >= 500) endGame(-1, 'long', silent);
    if (!silent && game.clock) game.clock.turnStart = Date.now();
    if (!silent) render();
    if (!silent && game.mode === 'local' && !game.over && settings().autoFlip) scheduleTurnFlip();
  }

  // Two players: turn the board toward whoever moves next
  let flipTimer = null;
  function scheduleTurnFlip() {
    clearTimeout(flipTimer);
    const g = game;
    flipTimer = setTimeout(() => {
      if (game !== g || g.over) return;
      const want = g.pos.side === 1;
      if (g.flip === want) return;
      const bw = $('#boardWrap');
      bw.classList.remove('turning'); void bw.offsetWidth; bw.classList.add('turning');
      setTimeout(() => { if (game === g) { g.flip = want; render(); } }, 220);
      setTimeout(() => bw.classList.remove('turning'), 520);
    }, 420);
  }

  function endGame(winner, why, silent) {
    const nm = names();
    let title, kanji, text;
    if (why === 'mate') { kanji = '詰み'; title = 'Checkmate'; text = `${nm[winner]} wins in ${game.moves.length} moves.`; }
    else if (why === 'resign') { kanji = '投了'; title = 'Resignation'; text = `${nm[winner ^ 1]} resigned. ${nm[winner]} wins.`; }
    else if (why === 'rep') { kanji = '千日手'; title = 'Repetition draw'; text = 'The same position appeared four times (sennichite).'; }
    else if (why === 'time') { kanji = '時間切れ'; title = 'Time out'; text = `${nm[winner ^ 1]} ran out of time. ${nm[winner]} wins.`; }
    else if (why === 'left') { kanji = '退出'; title = 'Opponent left'; text = `${nm[winner ^ 1]} left the game.`; }
    else { kanji = '持将棋'; title = 'Draw'; text = 'The game reached its move limit.'; }
    game.over = { winner, title, text };
    if (silent) return;
    // record
    if (me && why !== 'left') updateAcct((a) => {
      a.stats = a.stats || { bots: {} }; a.stats.bots = a.stats.bots || {};
      if (game.mode === 'bot') {
        const r = a.stats.bots[game.level] = a.stats.bots[game.level] || { w: 0, l: 0, d: 0 };
        if (winner < 0) r.d++; else if (winner === game.human) r.w++; else r.l++;
      } else if (game.mode === 'local') a.stats.local = (a.stats.local || 0) + 1;
      else if (game.mode === 'online') {
        const r = a.stats.online = a.stats.online || { w: 0, l: 0, d: 0 };
        if (winner < 0) r.d++; else if (winner === game.human) r.w++; else r.l++;
      }
      else a.stats.letter = (a.stats.letter || 0) + 1;
    });
    if (silent) return;
    let head = title;
    if (game.mode !== 'local' && winner >= 0) head = winner === game.human ? 'Victory · 勝ち' : 'Defeat · 負け';
    $('#overKanji').textContent = kanji; $('#overTitle').textContent = head; $('#overText').textContent = text;
    $('#overAgain').textContent = game.mode === 'online' ? (NET.conn && NET.conn.open ? 'Rematch' : 'Play again') : 'Play again';
    setTimeout(() => $('#overModal').classList.add('on'), 350);
  }
  $('#overReview').addEventListener('click', () => $('#overModal').classList.remove('on'));
  $('#overMenu').addEventListener('click', () => { $('#overModal').classList.remove('on'); if (game && game.mode === 'online') netLeave(); show('menu'); });
  $('#overAgain').addEventListener('click', () => {
    $('#overModal').classList.remove('on');
    if (game.mode === 'bot') startGame('bot', { level: game.level, human: game.human });
    else if (game.mode === 'online') netRematch();
    else if (game.mode === 'letter') show('online');
    else startGame('local');
  });

  // controls
  $('#flipBtn').addEventListener('click', () => { if (game) { game.flip = !game.flip; render(); } });
  $('#leaveBtn').addEventListener('click', () => {
    cancelBot(); if (game && game.clock) game.clock.stopped = true;
    if (game && game.mode === 'online') netLeave();
    show('menu');
  });
  $('#resignBtn').addEventListener('click', () => {
    if (!game || game.over) return;
    const loser = game.mode === 'local' ? game.pos.side : game.human;
    cancelBot(); endGame(loser ^ 1, 'resign');
    if (game.mode === 'online') netSend({ t: 'resign' });
    render();
  });
  $('#undoBtn').addEventListener('click', () => {
    if (!game || !game.moves.length) return;
    if (game.mode === 'local') return askTakeBack();
    doUndo();
  });
  // Two players on one screen: the opponent must agree to a take-back (待った)
  function askTakeBack() {
    const nm = names();
    const asker = game.pos.side ^ 1, other = game.pos.side; // the player who just moved asks
    $('#tbText').textContent = `${asker === 0 ? '☗' : '☖'} ${nm[asker]} wants to take back their last move. ${other === 0 ? '☗' : '☖'} ${nm[other]}, do you allow it?`;
    $('#takebackModal').classList.add('on');
  }
  function closeTakeBack() { $('#takebackModal').classList.remove('on'); }
  $('#tbYes').addEventListener('click', () => { closeTakeBack(); if (game && game.moves.length) doUndo(); });
  $('#tbNo').addEventListener('click', closeTakeBack);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#takebackModal').classList.contains('on')) closeTakeBack(); });
  function doUndo() {
    cancelBot();
    let n = 1;
    if (game.mode === 'bot') { n = game.pos.side === game.human ? 2 : 1; }
    const ms = game.moves.slice(0, Math.max(0, game.moves.length - n));
    replay(ms);
    if (game.clock) game.clock.turnStart = Date.now();
    if (game.mode === 'local' && settings().autoFlip) { clearTimeout(flipTimer); game.flip = game.pos.side === 1; }
    render(); maybeBot();
  }

  function replay(ms) {
    const g = game;
    g.pos = S.Pos.initial(g.extra, g.custom); g.moves = []; g.texts = []; g.reps = {}; g.over = null; g.lastFrom = g.lastTo = -1; g.sel = null;
    g.reps[g.pos.key()] = 1; g.legal = g.pos.legalMoves();
    for (const m of ms) {
      if (!g.legal.includes(m)) return false;
      playMove(m, true);
      if (g.over) break;
    }
    return true;
  }

  // ---------- Game clock (main time + byoyomi) ----------
  // Main time runs down first. Once it is gone, every move must be made within the byoyomi
  // seconds, which reset after each move. Going over loses on time.
  function elapsed(side) { const c = game.clock; return side === game.pos.side ? Date.now() - c.turnStart : 0; }
  function remaining(side) {
    const c = game.clock, el = elapsed(side);
    if (c.inByo[side]) return c.byo - el;
    const m = c.main[side] - el;
    return m > 0 ? m + c.byo : c.byo + m;
  }
  function chargeClock(side) { // returns true if the player has flagged
    const c = game.clock, el = Date.now() - c.turnStart;
    if (c.inByo[side]) return el > c.byo;
    c.main[side] -= el;
    if (c.main[side] <= 0) { const over = -c.main[side]; c.main[side] = 0; c.inByo[side] = true; return over > c.byo; }
    return false;
  }
  function fmtClock(side) {
    const c = game.clock, el = elapsed(side);
    const inB = c.inByo[side] || c.main[side] - el <= 0;
    if (inB) {
      const left = c.inByo[side] ? c.byo - el : c.byo + (c.main[side] - el);
      return { txt: `秒読み ${Math.max(0, Math.ceil(left / 1000))}`, byo: true, low: left < Math.min(5000, c.byo * 0.5) };
    }
    const s = Math.ceil((c.main[side] - el) / 1000), mm = Math.floor(s / 60), ss = s % 60;
    return { txt: `${mm}:${String(ss).padStart(2, '0')}`, byo: false, low: s <= 10 };
  }
  function updateClocks() {
    const show = !!(game && game.clock);
    $$('.clock').forEach((el) => (el.style.display = show ? '' : 'none'));
    if (!show) return;
    const bottom = game.flip ? 1 : 0;
    [[bottom, '0'], [1 - bottom, '1']].forEach(([side, slot]) => {
      const f = fmtClock(side), el = $('#clock' + slot);
      el.textContent = f.txt;
      el.classList.toggle('byo', f.byo); el.classList.toggle('low', f.low && !game.over && game.pos.side === side);
      el.classList.toggle('run', !game.over && !game.clock.stopped && game.pos.side === side);
    });
  }
  setInterval(() => {
    if (!game || !game.clock || game.over || game.clock.stopped) { if (game && game.clock) updateClocks(); return; }
    const side = game.pos.side;
    // online: only flag the opponent after a grace period for network delay
    const grace = game.mode === 'online' && side !== game.human ? -2500 : 0;
    if (remaining(side) <= grace) {
      cancelBot();
      if (game.clock.inByo[side] === false) { game.clock.main[side] = 0; game.clock.inByo[side] = true; }
      game.clock.turnStart = Date.now() - game.clock.byo - 1; // freeze display at 0
      endGame(side ^ 1, 'time');
      if (game.mode === 'online') netSend({ t: 'timeout' });
      render();
    }
    updateClocks();
  }, 200);
  function botAllowance() {
    if (!game.clock) return 0;
    const c = game.clock, side = game.pos.side;
    if (c.inByo[side] || c.main[side] <= c.byo) return Math.max(150, Math.min(c.byo * 0.55, remaining(side) * 0.5) - 650);
    return Math.max(300, c.main[side] / 22);
  }

  // ---------- Bot thinking ----------
  let worker = null, workerBroken = false, reqId = 0, safety = null;
  function getWorker() {
    if (workerBroken) return null;
    if (worker) return worker;
    try { worker = new Worker('worker.js'); } catch (e) { workerBroken = true; return null; }
    return worker;
  }
  function cancelBot() { reqId++; clearTimeout(safety); if (game) game.thinking = false; }
  function maybeBot() {
    if (!game || game.mode !== 'bot' || game.over || game.pos.side === game.human) return;
    const id = ++reqId, level = game.level, state = game.pos.toState(), start = Date.now();
    const maxMs = botAllowance(), minWait = game.clock ? 250 : 500;
    game.thinking = true; render();
    let finished = false;
    const done = (m) => {
      if (finished) return; finished = true; clearTimeout(safety);
      if (id !== reqId || !game || game.over) return;
      const wait = Math.max(0, minWait - (Date.now() - start));
      setTimeout(() => {
        if (id !== reqId || !game || game.over) return;
        game.thinking = false;
        if (m == null || !game.legal.includes(m)) m = game.legal[0];
        playMove(m);
      }, wait);
    };
    const local = () => setTimeout(() => done(AI.think(S.Pos.fromState(state), level, maxMs)), 30);
    const w = getWorker();
    if (!w) return local();
    w.onmessage = (e) => { if (e.data.id === id) done(e.data.m); };
    w.onerror = (e) => { e.preventDefault && e.preventDefault(); workerBroken = true; worker = null; if (!finished) local(); };
    try { useRules(); w.postMessage({ state, level, id, custom: game.custom, maxMs }); } catch (e) { workerBroken = true; worker = null; return local(); }
    const budget = (maxMs || AI.BOTS[level - 1].time || 2500) + (maxMs ? 1500 : 6000);
    safety = setTimeout(() => { if (!finished) { workerBroken = true; try { w.terminate(); } catch (e) { } worker = null; local(); } }, budget);
  }

  // ---------- Play by letter ----------
  function encodeGame() { return 'SHOGI1:' + btoa(JSON.stringify(game.moves.map((m) => m.toString(36)))); }
  function decodeGame(code) {
    const s = code.trim().replace(/^SHOGI1:/, '');
    return JSON.parse(atob(s)).map((x) => parseInt(x, 36));
  }
  // Online / play-by-letter screen is switched off for now; the game logic below is kept so it can return later.
  $('#copyCode').addEventListener('click', async () => {
    const t = $('#letterOut'); t.select();
    try { await navigator.clipboard.writeText(t.value); } catch (e) { try { document.execCommand('copy'); } catch (_) { } }
    $('#copyCode').textContent = 'Copied ✓'; setTimeout(() => ($('#copyCode').textContent = 'Copy code'), 1400);
  });
  $('#loadCode').addEventListener('click', () => {
    if (!game) return;
    let ms;
    try { ms = decodeGame($('#letterIn').value); } catch (e) { alert('That code could not be read.'); return; }
    const cur = game.moves;
    if (ms.length <= cur.length || cur.some((m, i) => ms[i] !== m)) { alert('This code does not continue your current game.'); return; }
    const backup = cur.slice();
    if (!replay(ms)) { replay(backup); alert('That code contains an illegal move.'); render(); return; }
    Music.click();
    $('#letterIn').value = '';
    if (game.over) { const o = game.over; game.over = null; endGame(o.winner, o.title === 'Checkmate' ? 'mate' : 'rep'); }
    render();
  });

  // ---------- Create-a-piece editor ----------
  const ARROW = { '-1,-1': '↖', '-1,0': '↑', '-1,1': '↗', '0,-1': '←', '0,1': '→', '1,-1': '↙', '1,0': '↓', '1,1': '↘' };
  const COLS = [[4, '5八 · centre'], [3, '6八'], [5, '4八'], [2, '7八'], [6, '3八'], [0, '9八 · edge'], [8, '1八 · edge']];
  const BLANK = { name: 'Ninja', kanji: '忍者', step: [[-1, 0], [-1, -1], [-1, 1], [-2, -2], [-2, 2]], slide: [], promo: true, pname: 'Shadow', pkanji: '影', pstep: [[-2, -2], [-2, 2], [2, -2], [2, 2], [-2, 0], [2, 0], [0, -2], [0, 2]], pslide: [[-1, 0]], col: 4 };
  let draft = null;

  function describe(c) {
    const words = (st, sl) => {
      const near = st.filter(([r, c2]) => Math.abs(r) <= 1 && Math.abs(c2) <= 1).length, jumps = st.length - near;
      const p = [];
      if (near) p.push(`${near} step${near > 1 ? 's' : ''}`);
      if (sl.length) p.push(`${sl.length} slide${sl.length > 1 ? 's' : ''}`);
      if (jumps) p.push(`${jumps} jump${jumps > 1 ? 's' : ''}`);
      return p.join(', ') || 'no moves yet';
    };
    let s = `${c.name} (${c.kanji}): ${words(c.step, c.slide)}.`;
    if (c.promo) s += ` Promotes to ${c.pname} (${c.pkanji}): ${words(c.pstep, c.pslide)}.`;
    return s;
  }

  function mvGrid(el, stepKey, slideKey) {
    const st = draft[stepKey], sl = draft[slideKey];
    const has = (a, r, c) => a.some((x) => x[0] === r && x[1] === c);
    let html = '';
    for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) {
      if (!r && !c) { html += `<div class="ctr">${PZ.pieceHTML(stepKey === 'step' ? S.CUS : S.CUSP, 'simple')}</div>`; continue; }
      const ring = Math.abs(r) === 2 || Math.abs(c) === 2;
      let cls = ring ? 'ring' : '', sym = '';
      if (has(sl, r, c)) { cls += ' sl'; sym = ARROW[r + ',' + c]; }
      else if (has(st, r, c)) { cls += ring ? ' jp' : ' st'; sym = ring ? '○' : '●'; }
      html += `<button class="${cls}" data-r="${r}" data-c="${c}" data-k="${stepKey}" title="${ring ? 'Jump' : 'Step / slide'}">${sym}</button>`;
    }
    el.innerHTML = html;
  }
  function refreshEditor() {
    draft.name = $('#edName').value.trim() || 'Custom';
    draft.kanji = $('#edKanji').value.trim() || '創';
    draft.pname = $('#edPName').value.trim() || 'Promoted';
    draft.pkanji = $('#edPKanji').value.trim() || '成';
    draft.promo = $('#edPromo').checked;
    S.setCustom(Object.assign({}, draft, { on: true })); PZ.setCustom(draft);
    mvGrid($('#mvBase'), 'step', 'slide');
    mvGrid($('#mvPro'), 'pstep', 'pslide');
    $('#edPromoFields').classList.toggle('off', !draft.promo);
  }
  function openEditor() {
    const c = settings().custom;
    draft = JSON.parse(JSON.stringify(c || BLANK));
    $('#edName').value = draft.name; $('#edKanji').value = draft.kanji;
    $('#edPName').value = draft.pname; $('#edPKanji').value = draft.pkanji;
    $('#edPromo').checked = !!draft.promo;
    $('#edCol').innerHTML = COLS.map(([v, n]) => `<option value="${v}"${v === draft.col ? ' selected' : ''}>${n} (Gote mirrored)</option>`).join('');
    $('#edDelete').style.display = c ? '' : 'none';
    refreshEditor();
    $('#pieceModal').classList.add('on');
  }
  function closeEditor() { $('#pieceModal').classList.remove('on'); draft = null; useRules(); renderSettings(); }
  ['#edName', '#edKanji', '#edPName', '#edPKanji'].forEach((id) => $(id).addEventListener('input', refreshEditor));
  $('#edPromo').addEventListener('change', refreshEditor);
  $('#pieceModal').addEventListener('click', (e) => {
    const b = e.target.closest('.mv-grid button');
    if (b) {
      const r = +b.dataset.r, c = +b.dataset.c, k = b.dataset.k, slk = k === 'step' ? 'slide' : 'pslide';
      const ring = Math.abs(r) === 2 || Math.abs(c) === 2;
      const rm = (a) => a.filter((x) => !(x[0] === r && x[1] === c));
      const inSt = draft[k].some((x) => x[0] === r && x[1] === c), inSl = draft[slk].some((x) => x[0] === r && x[1] === c);
      draft[k] = rm(draft[k]); draft[slk] = rm(draft[slk]);
      if (ring) { if (!inSt) draft[k].push([r, c]); }             // jump on / off
      else if (!inSt && !inSl) draft[k].push([r, c]);             // none -> step
      else if (inSt) draft[slk].push([r, c]);                     // step -> slide
      refreshEditor();                                            // slide -> none
      return;
    }
    if (e.target.id === 'pieceModal') closeEditor();
  });
  $('#edCancel').addEventListener('click', closeEditor);
  $('#edDelete').addEventListener('click', () => { updateAcct((a) => { a.settings.custom = null; a.settings.customOn = false; }); closeEditor(); });
  $('#edSave').addEventListener('click', () => {
    refreshEditor();
    if (!draft.step.length && !draft.slide.length) { alert('Give your piece at least one move.'); return; }
    draft.col = +$('#edCol').value;
    const saved = JSON.parse(JSON.stringify(draft));
    updateAcct((a) => { a.settings = Object.assign({}, DEF, a.settings || {}); a.settings.custom = saved; a.settings.customOn = true; });
    closeEditor();
  });
  $('#editPieceBtn').addEventListener('click', openEditor);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && draft) closeEditor(); });

  // ---------- Learn: the path of shogi ----------
  // Squares use shogi notation: "76" = file 7, rank 6 (files count 1 to 9 from right to left, ranks 1 to 9 from top).
  // Setup tokens: uppercase = your piece, lowercase = opponent, "+" = promoted, "hand:GP" = pieces in your hand.
  // In lesson puzzles the opponent never moves.
  const LESSONS = [
    { id: 'king', unit: 'The pieces', unitJp: '駒の動き', kanji: '玉', piece: 8, title: 'The King · 玉将', sub: 'One step in any direction',
      text: '<p>The king moves <b>one square in any direction</b>. Whoever has their king trapped (checkmated) loses, so everything in shogi revolves around it.</p><p>Your pieces point up the board; the opponent\'s point down.</p>',
      puzzles: [{ goal: 'reach', setup: 'K55', targets: ['44', '34', '45'], task: 'Walk your king to every ★.', hint: 'One square at a time, in any direction.' }] },
    { id: 'gold', unit: 'The pieces', kanji: '金', piece: 5, title: 'The Gold General · 金将', sub: 'Six directions, never diagonally back',
      text: '<p>The gold moves one square <b>forward, sideways, diagonally forward or straight back</b>. It cannot step diagonally backwards.</p><p>Golds are the king\'s best bodyguards.</p>',
      puzzles: [
        { goal: 'reach', setup: 'G58', targets: ['47', '37', '36'], task: 'Visit every ★ with your gold.', hint: 'Diagonal forward, then sideways, then straight ahead.' },
        { goal: 'reach', setup: 'G34', targets: ['45'], task: 'The ★ is diagonally behind you. The gold can\'t go there directly: find a two-move route.', hint: 'Step straight back first, then sideways.' }
      ] },
    { id: 'silver', unit: 'The pieces', kanji: '銀', piece: 4, title: 'The Silver General · 銀将', sub: 'Diagonals and straight forward',
      text: '<p>The silver moves one square <b>diagonally in any direction, or straight forward</b>. It cannot move sideways or straight back.</p><p>Silvers are quick attackers that can also retreat diagonally.</p>',
      puzzles: [
        { goal: 'reach', setup: 'S57', targets: ['46', '55', '64'], task: 'Collect every ★ with your silver.', hint: 'Zig-zag forward along the diagonals.' },
        { goal: 'reach', setup: 'S55', targets: ['56'], task: 'Reach the square straight behind your silver. It takes three moves.', hint: 'Diagonally back, diagonally back the other way, then straight forward.' }
      ] },
    { id: 'knight', unit: 'The pieces', kanji: '桂', piece: 3, title: 'The Knight · 桂馬', sub: 'Leaps two forward and one to the side',
      text: '<p>The knight jumps <b>two squares forward and one to the side</b>, and it is the only piece that can <b>jump over others</b>.</p><p>Unlike in chess it only moves forward, so it can never come back.</p>',
      puzzles: [
        { goal: 'reach', setup: 'N89 P88 P78', targets: ['77', '65'], task: 'Leap over your own pawns to reach every ★.', hint: 'From 8九 the knight can land on 7七 or 9七.' },
        { goal: 'capture', setup: 'N19 s27 g35', task: 'Capture both enemy pieces with your knight.', hint: 'Jump onto the silver first.' }
      ] },
    { id: 'lance', unit: 'The pieces', kanji: '香', piece: 2, title: 'The Lance · 香車', sub: 'Any distance straight ahead',
      text: '<p>The lance slides <b>any number of squares straight forward</b>, but can never move sideways or back. It can\'t jump over pieces.</p>',
      puzzles: [
        { goal: 'capture', setup: 'L99 p94', task: 'Capture the pawn far up the file.', hint: 'Slide all the way up in one move.' },
        { goal: 'reach', setup: 'L55', targets: ['54', '52'], task: 'Land on both ★. Careful: a lance can never go back, so the order matters!', hint: 'Stop on the nearer star first.' }
      ] },
    { id: 'pawn', unit: 'The pieces', kanji: '歩', piece: 1, title: 'The Pawn · 歩兵', sub: 'One step forward',
      text: '<p>The pawn moves <b>one square straight forward</b>, and it <b>captures the same way</b> (unlike chess, there is no diagonal capture).</p><p>You start with nine; they are small, but drops make them powerful later.</p>',
      puzzles: [{ goal: 'capture', setup: 'P57 p56 P37 p34', task: 'Capture both enemy pawns.', hint: 'Pawns capture straight ahead. The pawn on file 3 needs three steps.' }] },
    { id: 'rook', unit: 'The pieces', kanji: '飛', piece: 7, title: 'The Rook · 飛車', sub: 'Any distance up, down or sideways',
      text: '<p>The rook slides <b>any distance forward, backward or sideways</b> until it meets a piece. It is the strongest piece at the start.</p>',
      puzzles: [{ goal: 'capture', setup: 'R28 p22 p82 g85', task: 'Capture all three enemy pieces with your rook.', hint: 'Up the file, across the rank, then down.' }] },
    { id: 'bishop', unit: 'The pieces', kanji: '角', piece: 6, title: 'The Bishop · 角行', sub: 'Any distance diagonally',
      text: '<p>The bishop slides <b>any distance diagonally</b>. It controls long diagonals from far away.</p>',
      puzzles: [{ goal: 'capture', setup: 'B88 p44 s71', task: 'Capture both enemy pieces with your bishop.', hint: 'Take the pawn on 4四 first, then look up and left.' }] },

    { id: 'promote', unit: 'Promotion & drops', unitJp: '成りと持ち駒', kanji: '成', piece: 9, title: 'Promotion · 成り', sub: 'Pieces grow stronger in the enemy camp',
      text: '<p>The top three rows are the <b>enemy camp</b>. When a piece moves into, inside or out of it, you may <b>promote</b> it by flipping it over (shown in red).</p><p>Pawn, lance, knight and silver promote to move <b>like a gold</b>. Rook becomes the <b>Dragon</b> 龍 and bishop the <b>Horse</b> 馬: they keep their slides and gain one step in the other directions. Kings and golds never promote.</p>',
      puzzles: [
        { goal: 'promote', setup: 'P54', task: 'Push your pawn into the enemy camp and promote it to a tokin と.', hint: 'Move forward one square and choose Promote.' },
        { goal: 'promote', setup: 'B99', task: 'Slide your bishop into the enemy camp and promote it to a Horse.', hint: 'Any diagonal square in the top three rows will do.' },
        { goal: 'reach', setup: '+P53', targets: ['43', '54'], task: 'Your tokin moves like a gold. Visit both ★.', hint: 'Golds can\'t go diagonally back, so take the long way to 5四.' }
      ] },
    { id: 'drops', unit: 'Promotion & drops', kanji: '打', piece: 5, title: 'Captures & drops · 持ち駒', sub: 'Captured pieces join your army',
      text: '<p>In shogi, a captured piece is <b>yours</b>. It goes to your hand (the stand beside the board) and, instead of moving, you can <b>drop</b> it on any empty square.</p><p>Two rules: never drop a pawn on a file where you already have an unpromoted pawn (<b>nifu</b>), and never drop a piece where it could never move again.</p>',
      puzzles: [
        { goal: 'capture', setup: 'R59 g53', task: 'Capture the enemy gold and watch it appear in your hand.', hint: 'Slide the rook straight up.' },
        { goal: 'drop', setup: 'hand:G', targets: ['45'], task: 'Click the gold in your hand, then drop it on the ★.', hint: 'Select the piece on your stand first.' },
        { goal: 'drop', setup: 'P57 s53 s43 hand:P', targets: ['44', '54'], anyTarget: true, task: 'Drop your pawn so it attacks an enemy silver. One square is forbidden by the nifu rule!', hint: 'You already have a pawn on file 5.' }
      ] },

    { id: 'check', unit: 'Check & checkmate', unitJp: '王手と詰み', kanji: '手', piece: 7, title: 'Check · 王手', sub: 'Attack the enemy king',
      text: '<p>A move that attacks the enemy king is <b>check</b> (ōte). The opponent must answer it at once: move the king, capture the attacker or block it.</p>',
      puzzles: [{ goal: 'check', setup: 'k51 R29', task: 'Give check to the enemy king with one move.', hint: 'The rook can attack along the top rank or the 5th file.' }] },
    { id: 'mate', unit: 'Check & checkmate', kanji: '詰', piece: 8, title: 'Checkmate · 詰み', sub: 'Trap the king to win',
      text: '<p><b>Checkmate</b> (tsumi) is a check the opponent cannot escape. That wins the game.</p><p>Drops make mating patterns very common. The most famous is <b>atama-kin</b>, the "gold on the head": a gold dropped right in front of the king, protected by another piece.</p>',
      puzzles: [
        { goal: 'mate', setup: 'k51 P53 hand:G', task: 'Checkmate in one: drop the gold on the king\'s head.', hint: 'Drop the gold on 5二, protected by your pawn.' },
        { goal: 'mate', setup: 'k51 p42 p52 p62 R29', task: 'Checkmate in one move. The king is boxed in by its own pawns.', hint: 'Attack along the top rank.' },
        { goal: 'mate', setup: 'k11 p12 s21 n22 hand:N', task: 'Checkmate in one with a knight drop.', hint: 'A knight on 2三 attacks 1一, and nothing can take it.' }
      ] },
    { id: 'play', unit: 'Your first game', unitJp: '初対局', kanji: '始', title: 'Your first game · 初対局', sub: 'Beat Tanuki, the level 1 bot',
      text: '<p>You know every piece, promotion, drops and checkmate. Time to play!</p><p>Tanuki 狸 is the gentlest opponent in the dōjo. Beat it to finish the path, then climb the ten levels.</p>',
      puzzles: [] }
  ];
  const PCODE = { P: 1, L: 2, N: 3, S: 4, G: 5, B: 6, R: 7, K: 8 };
  const sqOf = (s) => (+s[1] - 1) * 9 + (9 - +s[0]);
  function buildPos(setup) {
    const p = new S.Pos(); p.king = [-1, -1];
    for (const tok of setup.split(/\s+/).filter(Boolean)) {
      if (tok.startsWith('hand:')) { for (const ch of tok.slice(5)) p.hand[0][PCODE[ch]]++; continue; }
      let t = tok, pro = false;
      if (t[0] === '+') { pro = true; t = t.slice(1); }
      const ch = t[0], up = ch.toUpperCase();
      let type = PCODE[up]; if (pro) type = S.PRO[type];
      const v = ch === up ? type : -type, sq = sqOf(t.slice(1));
      p.b[sq] = v; if (type === 8) p.king[v > 0 ? 0 : 1] = sq;
    }
    p.side = 0;
    return p;
  }
  const learnDone = () => (acct() && acct().learn) || {};
  function lessonDone(l) {
    if (l.id === 'play') { const r = ((acct().stats || {}).bots || {})[1]; return !!(r && r.w); }
    return !!learnDone()[l.id];
  }

  function renderPath() {
    let html = '', unit = '', nextFound = false, n = 0;
    LESSONS.forEach((l, i) => {
      if (l.unit !== unit) { unit = l.unit; html += `<h3 class="unit"><span class="jp">${l.unitJp}</span>${unit}</h3>`; }
      const d = lessonDone(l); if (d) n++;
      const isNext = !d && !nextFound; if (isNext) nextFound = true;
      html += `<button class="stone${d ? ' done' : ''}${isNext ? ' next' : ''}" data-l="${i}" style="--off:${[0, 1, 2, 1][i % 4]}"><span class="sk">${l.kanji}</span><span class="st"><b>${l.title}</b><small>${l.sub}</small></span>${d ? '<i class="tick">✓</i>' : ''}</button>`;
    });
    $('#stones').innerHTML = html;
    $('#learnProg').textContent = n === LESSONS.length ? 'Path complete. 見事! You know the whole game.' : `${n} of ${LESSONS.length} lessons complete. Lessons can be taken in any order.`;
    $('#learnPath').style.display = ''; $('#learnLesson').style.display = 'none';
  }
  $('#stones').addEventListener('click', (e) => { const b = e.target.closest('.stone'); if (b) openLesson(+b.dataset.l); });

  // lesson board
  const lcells = [];
  (function () {
    const bd = $('#lBoard');
    for (let i = 0; i < 81; i++) { const c = document.createElement('div'); c.className = 'cell'; c.dataset.sq = i; bd.appendChild(c); lcells.push(c); }
    for (const x of [1 / 3, 2 / 3]) for (const y of [1 / 3, 2 / 3]) {
      const h = document.createElement('div'); h.className = 'hoshi'; h.style.left = x * 100 + '%'; h.style.top = y * 100 + '%'; bd.appendChild(h);
    }
  })();
  let LS = null, failTimer = null;
  function openLesson(i) {
    LS = { i, pi: 0, les: LESSONS[i] };
    S.setCustom(null);
    $('#learnPath').style.display = 'none'; $('#learnLesson').style.display = '';
    loadPuzzle();
    window.scrollTo(0, 0);
  }
  function loadPuzzle(msg, cls) {
    clearTimeout(failTimer);
    const pz = LS.les.puzzles[LS.pi];
    LS.solved = false; LS.sel = null; LS.lastFrom = LS.lastTo = -1; LS.msg = msg || ''; LS.msgCls = cls || ''; LS.busy = false;
    if (pz) { LS.pos = buildPos(pz.setup); LS.targets = new Set((pz.targets || []).map(sqOf)); LS.legal = LS.pos.legalMoves(); }
    renderLesson();
  }
  function renderLesson() {
    const les = LS.les, pz = les.puzzles[LS.pi], set = settings().pieces;
    $('#lUnit').textContent = les.unit;
    $('#lTitle').textContent = les.title;
    $('#lText').innerHTML = les.text;
    $('#lPiece').innerHTML = les.piece ? PZ.pieceHTML(les.piece, 'guide') : `<span class="big">${les.kanji}</span>`;
    $('#lWrap').className = 'board-wrap bd-' + settings().board;
    const isPlay = les.id === 'play';
    $('#lBoardCol').style.display = isPlay ? 'none' : '';
    $('#lReset').style.display = $('#lHint').style.display = isPlay ? 'none' : '';
    if (isPlay) {
      $('#lDots').innerHTML = '';
      $('#lTask').textContent = lessonDone(les) ? 'You have beaten Tanuki. The path is complete!' : 'Play a game against Tanuki and win.';
      $('#lMsg').textContent = ''; $('#lMsg').className = 'l-msg';
      $('#lNext').textContent = 'Play Tanuki →';
      return;
    }
    $('#lDots').innerHTML = les.puzzles.map((_, k) => `<i class="${k < LS.pi || (k === LS.pi && LS.solved) ? 'd' : k === LS.pi ? 'c' : ''}"></i>`).join('');
    $('#lTask').textContent = `${LS.pi + 1}/${les.puzzles.length} · ${pz.task}`;
    $('#lMsg').textContent = LS.msg; $('#lMsg').className = 'l-msg ' + LS.msgCls;
    const last = LS.pi === les.puzzles.length - 1;
    $('#lNext').textContent = !LS.solved ? 'Skip →' : last ? (LS.i < LESSONS.length - 1 ? 'Next lesson →' : 'Back to the path') : 'Next puzzle →';
    // board
    const pos = LS.pos, sel = LS.sel, dests = new Set();
    if (sel) for (const m of LS.legal) { const f = S.mFrom(m); if ((sel.h && f === 81 + sel.h) || (!sel.h && f === sel.sq)) dests.add(S.mTo(m)); }
    const chk = pos.king[1] >= 0 && pos.inCheck(1) ? pos.king[1] : -1;
    for (let sq = 0; sq < 81; sq++) {
      const v = pos.b[sq], c = lcells[sq];
      let html = v ? PZ.pieceHTML(v, set, false) : '';
      if (LS.targets.has(sq) && !LS.solved) html += `<span class="star${v ? ' on-piece' : ''}">★</span>`;
      c.innerHTML = html;
      c.className = 'cell' + (sq === LS.lastTo || sq === LS.lastFrom ? ' last' : '') + (sel && !sel.h && sel.sq === sq ? ' sel' : '')
        + (dests.has(sq) ? ' dest' + (v ? ' cap' : '') : '') + (sq === chk ? ' check' : '') + (v > 0 && !LS.solved ? ' mine' : '') + (LS.solved && sq === LS.lastTo ? ' won' : '');
    }
    let hh = '';
    for (const t of S.HAND_TYPES) if (pos.hand[0][t]) hh += `<div class="hp can${sel && sel.h === t ? ' sel' : ''}" data-t="${t}">${PZ.pieceHTML(t, set, false)}${pos.hand[0][t] > 1 ? `<span class="cnt">${pos.hand[0][t]}</span>` : ''}</div>`;
    $('#lHand').innerHTML = hh || '<span class="muted" style="font-size:12px;padding:6px">empty</span>';
  }
  $('#lBoard').addEventListener('click', (e) => {
    const c = e.target.closest('.cell'); if (!c || !LS || LS.solved || LS.busy) return;
    const sq = +c.dataset.sq, v = LS.pos.b[sq], sel = LS.sel;
    if (sel) {
      const opts = LS.legal.filter((m) => S.mTo(m) === sq && (sel.h ? S.mFrom(m) === 81 + sel.h : S.mFrom(m) === sel.sq));
      if (opts.length === 1) return learnMove(opts[0]);
      if (opts.length === 2) return learnPromo(opts);
    }
    LS.sel = v > 0 && !(sel && !sel.h && sel.sq === sq) ? { sq } : null;
    renderLesson();
  });
  $('#lHand').addEventListener('click', (e) => {
    const hp = e.target.closest('.hp'); if (!hp || !LS || LS.solved || LS.busy) return;
    const t = +hp.dataset.t; LS.sel = LS.sel && LS.sel.h === t ? null : { h: t }; renderLesson();
  });
  function learnPromo(opts) {
    const v = LS.pos.b[S.mFrom(opts[0])], pv = v > 0 ? S.PRO[v] : -S.PRO[-v], set = settings().pieces;
    const box = $('#promoOpts');
    box.innerHTML = `<button data-p="1">${PZ.pieceHTML(pv, set, false)}<small>Promote · 成</small></button><button data-p="0">${PZ.pieceHTML(v, set, false)}<small>Keep · 不成</small></button>`;
    $('#promoModal').classList.add('on');
    promoCancel = () => { $('#promoModal').classList.remove('on'); promoCancel = null; renderLesson(); };
    box.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      $('#promoModal').classList.remove('on'); promoCancel = null;
      learnMove(opts.find((m) => S.mPro(m) === +b.dataset.p));
    };
  }
  const PRAISE = ['見事! Well done.', 'お見事! Excellent.', 'その通り! Exactly right.', '素晴らしい! Wonderful.'];
  function learnMove(m) {
    const pos = LS.pos, pz = LS.les.puzzles[LS.pi], from = S.mFrom(m), to = S.mTo(m);
    pos.make(m); pos.stack.length = 0;
    LS.lastFrom = from < 81 ? from : -1; LS.lastTo = to; LS.sel = null;
    Music.click();
    let ok = false, fail = '';
    if (pz.goal === 'reach') { LS.targets.delete(to); ok = LS.targets.size === 0; }
    else if (pz.goal === 'capture') ok = !Array.from(pos.b).some((v) => v < 0 && v !== -8);
    else if (pz.goal === 'promote') {
      if (S.mPro(m)) ok = true;
      else if (from < 81 && (to / 9 | 0) <= 2) fail = 'You kept the piece unpromoted. Try again and choose Promote.';
    } else if (pz.goal === 'drop') {
      if (from >= 81 && LS.targets.has(to)) ok = true;
      else fail = from >= 81 ? 'Not quite. Drop it on a ★.' : 'This puzzle is about dropping. Use the piece in your hand.';
    } else if (pz.goal === 'check') {
      ok = pos.inCheck(1);
      if (!ok) fail = 'That move doesn\'t attack the king. Try again.';
    } else if (pz.goal === 'mate') {
      const chk = pos.inCheck(1);
      ok = chk && !pos.hasLegal();
      if (!ok) fail = chk ? 'Check, but the king can still escape or capture. Try again.' : 'That isn\'t even check. Try again.';
    }
    pos.side = 0; // the opponent stays still in lessons
    LS.legal = pos.legalMoves();
    if (ok) {
      LS.solved = true; LS.msg = PRAISE[(Math.random() * PRAISE.length) | 0]; LS.msgCls = 'win';
      if (LS.pi === LS.les.puzzles.length - 1) updateAcct((a) => { a.learn = a.learn || {}; a.learn[LS.les.id] = true; });
    } else if (fail) {
      LS.msg = fail; LS.msgCls = 'bad'; LS.busy = true;
      failTimer = setTimeout(() => loadPuzzle(fail, 'bad'), 1300);
    } else { LS.msg = ''; LS.msgCls = ''; }
    renderLesson();
  }
  $('#lReset').addEventListener('click', () => LS && loadPuzzle());
  $('#lHint').addEventListener('click', () => { if (!LS) return; const pz = LS.les.puzzles[LS.pi]; LS.msg = '💡 ' + pz.hint; LS.msgCls = ''; renderLesson(); });
  $('#lBack').addEventListener('click', () => { clearTimeout(failTimer); LS = null; renderPath(); });
  $('#lNext').addEventListener('click', () => {
    if (!LS) return;
    if (LS.les.id === 'play') { startGame('bot', { level: 1, human: 0 }); return; }
    if (LS.pi < LS.les.puzzles.length - 1) { LS.pi++; loadPuzzle(); return; }
    if (LS.i < LESSONS.length - 1) openLesson(LS.i + 1); else { LS = null; renderPath(); }
  });

  // ---------- Online play: peer-to-peer rooms (PeerJS) ----------
  // The host's browser is the room. The guest connects straight to it with the room code.
  // PeerJS's free public server is only used to introduce the two browsers.
  const PEER_URLS = ['https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js', 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'];
  const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const PID = (code) => 'shogidojo-v1-' + code;
  const NET = { peer: null, conn: null, role: null, code: null, gameId: null, oppName: '', state: 'idle', sidePref: '0', lastHostSide: 0,
    clock: null, rules: null, rematchMe: false, rematchThem: false, retries: 0, retryTimer: null, leaving: false };
  let peerLoading = null;
  function loadPeer() {
    if (window.Peer) return Promise.resolve();
    if (peerLoading) return peerLoading;
    peerLoading = new Promise((res, rej) => {
      let i = 0;
      const next = () => {
        if (i >= PEER_URLS.length) { peerLoading = null; return rej(new Error('Could not load the online module. Check your internet connection (online play does not work in the Dia preview, only on your published site).')); }
        const s = document.createElement('script'); s.src = PEER_URLS[i++];
        s.onload = () => (window.Peer ? res() : next());
        s.onerror = () => { s.remove(); next(); };
        document.head.appendChild(s);
      };
      next();
    });
    return peerLoading;
  }
  const genCode = () => Array.from({ length: 6 }, () => CODE_ABC[(Math.random() * CODE_ABC.length) | 0]).join('');
  const myName = () => (acct() ? acct().display : 'Player');
  function line(id, txt, cls) { const el = $(id); el.textContent = txt; el.className = 'net-line' + (cls ? ' ' + cls : ''); }
  function setNet(state, text) { NET.state = state; NET.text = text; if (game && game.mode === 'online') renderNet(); }
  function renderNet() {
    const el = $('#netStatus');
    el.classList.toggle('up', NET.state === 'up'); el.classList.toggle('down', NET.state === 'down');
    $('#netText').textContent = NET.text || '';
  }
  function netSend(msg) { try { if (NET.conn && NET.conn.open) NET.conn.send(msg); } catch (e) { } }
  function netSendMove(m, side) {
    const c = game.clock;
    netSend({ t: 'move', n: game.moves.length, m, clk: c ? { main: c.main[side], inByo: c.inByo[side] } : null });
  }
  function netReset() {
    clearTimeout(NET.retryTimer);
    try { if (NET.conn) NET.conn.close(); } catch (e) { }
    try { if (NET.peer) NET.peer.destroy(); } catch (e) { }
    Object.assign(NET, { peer: null, conn: null, role: null, code: null, gameId: null, oppName: '', state: 'idle', rematchMe: false, rematchThem: false, retries: 0, leaving: false });
  }
  function netLeave() { NET.leaving = true; netSend({ t: 'bye' }); setTimeout(netReset, 250); showHostSetup(); }
  function showHostSetup() { $('#hostSetup').style.display = ''; $('#hostWait').style.display = 'none'; line('#hostStatus', ''); }

  function attach(conn) {
    conn.on('open', () => {
      if (NET.conn && NET.conn !== conn) { try { NET.conn.close(); } catch (e) { } }
      NET.conn = conn; NET.retries = 0;
      if (NET.role === 'guest') conn.send({ t: 'hello', name: myName(), gameId: NET.gameId });
      setNet('up', 'Connected' + (NET.oppName ? ' to ' + NET.oppName : ''));
    });
    conn.on('data', onNetData);
    conn.on('close', () => onNetClose(conn));
    conn.on('error', () => onNetClose(conn));
  }
  function onNetClose(conn) {
    if (conn !== NET.conn || NET.leaving) return;
    NET.conn = null;
    if (!game || game.mode !== 'online') {
      if (NET.role === 'host') line('#hostStatus', 'Your friend disconnected. Still waiting for them…');
      return;
    }
    if (game.over) { setNet('down', 'Opponent disconnected'); return; }
    setNet('down', NET.role === 'host' ? 'Connection lost. Waiting for your opponent to come back…' : 'Connection lost. Reconnecting…');
    if (NET.role === 'guest') guestRetry();
  }
  function guestRetry() {
    clearTimeout(NET.retryTimer);
    if (NET.retries++ > 20 || !NET.peer) { setNet('down', 'Could not reconnect to your opponent.'); return; }
    NET.retryTimer = setTimeout(() => {
      if (NET.conn && NET.conn.open) return;
      try { if (NET.peer.disconnected) NET.peer.reconnect(); } catch (e) { }
      try { attach(NET.peer.connect(PID(NET.code), { reliable: true })); } catch (e) { }
      guestRetry();
    }, 3000);
  }

  // ---- host ----
  $('#onSideSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    NET.sidePref = b.dataset.side; $$('#onSideSeg button').forEach((x) => x.classList.toggle('on', x === b));
  });
  $('#hostBtn').addEventListener('click', async () => {
    netReset();
    $('#hostSetup').style.display = 'none'; $('#hostWait').style.display = '';
    $('#roomCode').textContent = '······';
    line('#hostStatus', 'Opening room…');
    try { await loadPeer(); } catch (e) { line('#hostStatus', e.message, 'bad'); return; }
    const s = settings();
    NET.clock = { min: +$('#onTime').value, byo: +$('#onByo').value };
    NET.rules = {
      extra: !!(s.extraPieces && s.samurai),
      custom: (s.extraPieces && s.customOn && s.custom) ? Object.assign({}, s.custom, { on: true }) : null
    };
    NET.role = 'host';
    const open = (tries) => {
      const code = genCode();
      const peer = new window.Peer(PID(code), { debug: 0 });
      NET.peer = peer;
      peer.on('open', () => {
        NET.code = code;
        $('#roomCode').textContent = code;
        line('#hostStatus', 'Waiting for your friend to join…');
      });
      peer.on('connection', (conn) => {
        if (NET.conn && NET.conn.open && game && game.mode === 'online' && !game.over && NET.conn.peer !== conn.peer) {
          conn.on('open', () => { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 500); });
          return;
        }
        attach(conn);
      });
      peer.on('disconnected', () => { try { if (!peer.destroyed) peer.reconnect(); } catch (e) { } });
      peer.on('error', (err) => {
        if (err.type === 'unavailable-id' && tries < 4) { try { peer.destroy(); } catch (e) { } open(tries + 1); return; }
        if (err.type === 'peer-unavailable') return;
        line('#hostStatus', 'Online error: ' + (err.type || err.message || 'unknown') + '. Try again.', 'bad');
      });
    };
    open(0);
  });
  $('#cancelHost').addEventListener('click', () => { netReset(); showHostSetup(); });
  async function copyText(t, btn, label) {
    try { await navigator.clipboard.writeText(t); } catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (_) { } ta.remove(); }
    btn.textContent = 'Copied ✓'; setTimeout(() => (btn.textContent = label), 1400);
  }
  const inviteLink = () => location.origin + location.pathname + '?room=' + NET.code;
  $('#copyCodeBtn').addEventListener('click', (e) => NET.code && copyText(NET.code, e.target, 'Copy code'));
  $('#copyLinkBtn').addEventListener('click', (e) => NET.code && copyText(inviteLink(), e.target, 'Copy invite link'));

  function hostStart(swap) {
    let hostSide;
    if (swap) hostSide = 1 - NET.lastHostSide;
    else hostSide = NET.sidePref === 'r' ? (Math.random() < 0.5 ? 0 : 1) : +NET.sidePref;
    NET.lastHostSide = hostSide;
    NET.gameId = Math.random().toString(36).slice(2, 10);
    NET.rematchMe = NET.rematchThem = false;
    const info = { t: 'start', gameId: NET.gameId, hostSide, hostName: myName(), rules: NET.rules, clock: NET.clock };
    netSend(info);
    beginOnline(info, hostSide);
  }
  function beginOnline(info, mySide) {
    $('#overModal').classList.remove('on');
    startGame('online', { human: mySide, extra: info.rules.extra, custom: info.rules.custom, clock: info.clock && info.clock.min ? info.clock : null });
    setNet('up', 'Connected to ' + (NET.oppName || 'your opponent'));
    render();
  }

  // ---- guest ----
  $('#joinCode').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  $('#joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#joinBtn').click(); });
  $('#joinBtn').addEventListener('click', () => joinRoom($('#joinCode').value));
  async function joinRoom(code) {
    code = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) { line('#joinStatus', 'Enter the room code.', 'bad'); return; }
    netReset();
    line('#joinStatus', 'Connecting…');
    try { await loadPeer(); } catch (e) { line('#joinStatus', e.message, 'bad'); return; }
    NET.role = 'guest'; NET.code = code;
    const peer = new window.Peer({ debug: 0 });
    NET.peer = peer;
    peer.on('open', () => attach(peer.connect(PID(code), { reliable: true })));
    peer.on('disconnected', () => { try { if (!peer.destroyed) peer.reconnect(); } catch (e) { } });
    peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') {
        if (game && game.mode === 'online' && !game.over) return; // reconnect attempt; keep trying
        line('#joinStatus', 'No room with that code. Check the code, or ask your friend to create a new room.', 'bad');
      } else line('#joinStatus', 'Online error: ' + (err.type || err.message || 'unknown') + '. Try again.', 'bad');
    });
    setTimeout(() => { if (NET.role === 'guest' && !NET.conn && !(game && game.mode === 'online')) line('#joinStatus', 'Still connecting… If this takes long, your network may block direct connections.'); }, 9000);
  }

  // ---- messages ----
  function onNetData(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'hello':
        if (NET.role !== 'host') return;
        NET.oppName = String(msg.name || 'Guest').slice(0, 20);
        // a game in progress is resumed (e.g. the guest refreshed or lost the connection)
        if (game && game.mode === 'online' && !game.over && NET.gameId) {
          netSend({ t: 'start', gameId: NET.gameId, hostSide: NET.lastHostSide, hostName: myName(), rules: NET.rules, clock: NET.clock, moves: game.moves, clk: game.clock ? { main: game.clock.main, inByo: game.clock.inByo } : null });
          setNet('up', 'Connected to ' + NET.oppName);
        } else hostStart(false);
        break;
      case 'start': {
        if (NET.role !== 'guest') return;
        NET.oppName = String(msg.hostName || 'Host').slice(0, 20);
        const resume = game && game.mode === 'online' && msg.gameId === NET.gameId && msg.moves;
        NET.gameId = msg.gameId; NET.rematchMe = NET.rematchThem = false;
        if (!resume) beginOnline(msg, 1 - msg.hostSide);
        else setNet('up', 'Reconnected to ' + NET.oppName);
        if (msg.moves && msg.moves.length !== game.moves.length) { replay(msg.moves); }
        if (msg.clk && game.clock) { game.clock.main = msg.clk.main.slice(); game.clock.inByo = msg.clk.inByo.slice(); game.clock.turnStart = Date.now(); }
        show('game'); render();
        break;
      }
      case 'move': {
        if (!game || game.mode !== 'online' || game.over) return;
        const side = game.human ^ 1;
        if (msg.n === game.moves.length + 1 && game.pos.side === side && game.legal.includes(msg.m)) {
          playMove(msg.m, false, true);
          if (msg.clk && game.clock) { game.clock.main[side] = msg.clk.main; game.clock.inByo[side] = msg.clk.inByo; }
          render();
        } else if (msg.n > game.moves.length + 1 || msg.n !== game.moves.length) {
          if (NET.role === 'guest') netSend({ t: 'syncreq' });
          else netSend({ t: 'start', gameId: NET.gameId, hostSide: NET.lastHostSide, hostName: myName(), rules: NET.rules, clock: NET.clock, moves: game.moves, clk: game.clock ? { main: game.clock.main, inByo: game.clock.inByo } : null });
        }
        break;
      }
      case 'syncreq':
        if (NET.role === 'host' && game && game.mode === 'online')
          netSend({ t: 'start', gameId: NET.gameId, hostSide: NET.lastHostSide, hostName: myName(), rules: NET.rules, clock: NET.clock, moves: game.moves, clk: game.clock ? { main: game.clock.main, inByo: game.clock.inByo } : null });
        break;
      case 'resign':
        if (game && game.mode === 'online' && !game.over) { endGame(game.human, 'resign'); render(); }
        break;
      case 'timeout':
        if (game && game.mode === 'online' && !game.over) { endGame(game.pos.side ^ 1, 'time'); render(); }
        break;
      case 'bye':
        NET.leaving = false;
        if (game && game.mode === 'online' && !game.over) { endGame(game.human, 'left'); }
        setNet('down', (NET.oppName || 'Your opponent') + ' left the room.');
        NET.conn = null;
        if (NET.role === 'host') line('#hostStatus', 'Your friend left. Still waiting in the room…');
        break;
      case 'rematch':
        NET.rematchThem = true;
        if (NET.rematchMe) { if (NET.role === 'host') hostStart(true); }
        else { setNet('up', (NET.oppName || 'Your opponent') + ' wants a rematch. Press Rematch to accept.'); $('#overAgain').textContent = 'Accept rematch'; }
        break;
      case 'full':
        line('#joinStatus', 'That room is already playing a game.', 'bad');
        break;
    }
  }
  function netRematch() {
    if (!NET.conn || !NET.conn.open) { show('online'); return; }
    NET.rematchMe = true;
    netSend({ t: 'rematch' });
    if (NET.rematchThem && NET.role === 'host') hostStart(true);
    else setNet('up', 'Rematch requested. Waiting for ' + (NET.oppName || 'your opponent') + '…');
  }
  // invite links: ?room=CODE joins straight away after sign-in
  let pendingRoom = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  function checkPendingRoom() {
    if (!pendingRoom || !me) return;
    const code = pendingRoom; pendingRoom = '';
    try { history.replaceState(null, '', location.pathname); } catch (e) { }
    show('online'); $('#joinCode').value = code; joinRoom(code);
  }
  window.addEventListener('beforeunload', () => { if (NET.conn && NET.conn.open && game && game.mode === 'online' && game.over) netSend({ t: 'bye' }); });

  // ---------- Save codes: move an account to another browser or device ----------
  // Format: SDOJO1-<checksum>-<base64 JSON>. Contains the account's password hash, never the password itself.
  const toB64 = (s) => btoa(unescape(encodeURIComponent(s)));
  const fromB64 = (s) => decodeURIComponent(escape(atob(s)));
  function checksum(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36).slice(0, 5).toUpperCase().padStart(5, '0'); }
  function makeSaveCode() {
    const a = acct(); if (!a) return '';
    const data = { v: 1, key: me, savedAt: Date.now(), acct: a };
    const body = toB64(JSON.stringify(data));
    const lines = body.match(/.{1,64}/g).join('\n');
    return `SDOJO1-${checksum(body)}-\n${lines}`;
  }
  function readSaveCode(code) {
    const clean = code.replace(/\s+/g, '');
    const m = clean.match(/^SDOJO1-([0-9A-Z]{5})-([A-Za-z0-9+/=]+)$/);
    if (!m) throw new Error('That doesn\'t look like a Shogi Dojo save code.');
    if (checksum(m[2]) !== m[1]) throw new Error('The code is incomplete or has a typo. Copy the whole code again.');
    const data = JSON.parse(fromB64(m[2]));
    if (!data || !data.acct || !data.acct.hash || !data.key) throw new Error('This save code is damaged.');
    return data;
  }
  $('#saveMake').addEventListener('click', () => {
    const code = makeSaveCode();
    $('#saveOut').value = code;
    $('#saveCopy').disabled = $('#saveDownload').disabled = !code;
    const d = new Date();
    $('#saveInfo').textContent = `Save code for ${acct().display}, made ${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Make a new one whenever you want to save your latest progress.`;
    $('#saveInfo').className = 'muted ok';
  });
  $('#saveCopy').addEventListener('click', async () => {
    const t = $('#saveOut'); t.select();
    try { await navigator.clipboard.writeText(t.value); } catch (e) { try { document.execCommand('copy'); } catch (_) { } }
    $('#saveCopy').textContent = 'Copied ✓'; setTimeout(() => ($('#saveCopy').textContent = 'Copy'), 1400);
  });
  $('#saveDownload').addEventListener('click', () => {
    const blob = new Blob([`Shogi Dojo save code for ${acct().display}\nRestore it on the sign-in screen: "Have a save code? Restore your account".\n\n${$('#saveOut').value}\n`], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ShogiDojo-${acct().display.replace(/[^\w-]+/g, '_')}-save.txt`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  let pendingRestore = null;
  $('#restoreToggle').addEventListener('click', () => $('#restoreBox').classList.toggle('on'));
  function doRestore(force) {
    const msg = $('#restoreMsg'); msg.className = 'msg';
    let data;
    try { data = pendingRestore && force ? pendingRestore : readSaveCode($('#restoreIn').value); }
    catch (e) { msg.textContent = e.message; pendingRestore = null; return; }
    const u = users();
    if (u[data.key] && !force) {
      pendingRestore = data;
      msg.innerHTML = '';
      msg.append(`An account called "${u[data.key].display}" already exists in this browser. `);
      const b = document.createElement('button'); b.className = 'btn small'; b.type = 'button'; b.textContent = 'Replace it with the save code';
      b.onclick = () => doRestore(true); msg.append(b);
      return;
    }
    u[data.key] = data.acct; saveUsers(u); pendingRestore = null;
    msg.className = 'msg ok';
    msg.textContent = `Account "${data.acct.display}" restored (saved ${new Date(data.savedAt).toLocaleDateString()}). Sign in with your password.`;
    $('#restoreIn').value = '';
    $$('.tab').forEach((x) => x.classList.toggle('on', x.dataset.tab === 'login'));
    registering = false; $('#authForm').classList.remove('registering'); $('#authSubmit').textContent = 'Sign in';
    $('#authUser').value = data.acct.display; $('#authPass').focus();
  }
  $('#restoreBtn').addEventListener('click', () => { pendingRestore = null; doRestore(false); });
  $('#restoreFileBtn').addEventListener('click', () => $('#restoreFile').click());
  $('#restoreFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const txt = await f.text();
    const at = txt.indexOf('SDOJO1-');
    $('#restoreIn').value = at >= 0 ? txt.slice(at) : txt;
    e.target.value = '';
    pendingRestore = null; doRestore(false);
  });

  // ---------- Boot ----------
  // Hand-off from another app (e.g. Sakura Box): localStorage "sakurabox.handoff" = { game, name, at }.
  // Valid only for game "shogi" and when less than 2 minutes old; it is removed as soon as it is read.
  function readHandoff() {
    let raw = null;
    try { raw = localStorage.getItem('sakurabox.handoff'); } catch (e) { return null; }
    if (!raw) return null;
    let h; try { h = JSON.parse(raw); } catch (e) { return null; }
    if (!h || typeof h !== 'object' || h.game !== 'shogi') return null;
    let at = typeof h.at === 'number' ? h.at : (/^\d+$/.test(String(h.at)) ? +h.at : Date.parse(h.at));
    if (!isFinite(at)) return null;
    if (at < 1e12) at *= 1000; // accept seconds as well as milliseconds
    const age = Date.now() - at;
    if (age >= 120000 || age < -60000) return null; // too old (or clock far in the future)
    try { localStorage.removeItem('sakurabox.handoff'); } catch (e) { }
    return { name: typeof h.name === 'string' ? h.name.trim().slice(0, 20) : '' };
  }
  const handoff = readHandoff();
  function showSignInFor(name) {
    show('auth');
    registering = false;
    $$('.tab').forEach((x) => x.classList.toggle('on', x.dataset.tab === 'login'));
    $('#authForm').classList.remove('registering');
    $('#authSubmit').textContent = 'Sign in';
    $('#authMsg').textContent = '';
    $('#authUser').value = name || '';
    $('#authPass').value = '';
    setTimeout(() => $(name ? '#authPass' : '#authUser').focus(), 60);
  }

  hydrate().then(() => {
    if (handoff) {
      const key = handoff.name.toLowerCase();
      const remembered = store.get(SESSION);
      if (key && users()[key] && remembered === key) { login(key, true); return; } // remembered: straight in
      showSignInFor(handoff.name);                                                 // otherwise: just the password
      return;
    }
    const fromTab = tab.get(SESSION), saved = store.get(SESSION);
    const sess = fromTab || saved;
    if (sess && users()[sess]) login(sess, !fromTab);
  });
})();

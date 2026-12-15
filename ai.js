/* Ten bot opponents built on alpha-beta search. */
(function (G) {
  const S = G.Shogi;
  const MATE = 100000, INF = 1e9;
  let nodes = 0, deadline = 0, stopped = false;

  const BOTS = [
    { name: 'Tanuki', kanji: '狸', rank: '15 kyū', blurb: 'Plays on a whim. Grabs pieces when it notices them.', random: true },
    { name: 'Kitsune', kanji: '狐', rank: '12 kyū', blurb: 'Looks one move ahead, but is easily distracted.', depth: 1, noise: 260 },
    { name: 'Usagi', kanji: '兎', rank: '10 kyū', blurb: 'Quick and greedy. Checks trades before capturing.', depth: 1, q: true, noise: 120 },
    { name: 'Kame', kanji: '亀', rank: '8 kyū', blurb: 'Slow and careful. Sees your reply coming.', depth: 2, noise: 90 },
    { name: 'Tsuru', kanji: '鶴', rank: '5 kyū', blurb: 'Graceful exchanges, rarely leaves pieces hanging.', depth: 2, q: true, noise: 40 },
    { name: 'Tengu', kanji: '天狗', rank: '3 kyū', blurb: 'A mountain trickster who reads three moves deep.', depth: 3, time: 1200, noise: 12 },
    { name: 'Rōnin', kanji: '浪人', rank: '1 kyū', blurb: 'Masterless swordsman. Precise and patient.', depth: 3, time: 2000 },
    { name: 'Samurai', kanji: '侍', rank: '1 dan', blurb: 'Disciplined attacks, sharp defence.', depth: 4, time: 3000 },
    { name: 'Shōgun', kanji: '将軍', rank: '3 dan', blurb: 'Commands the whole board. Thinks longer.', depth: 5, time: 4500 },
    { name: 'Ryūō', kanji: '竜王', rank: 'Master', blurb: 'The Dragon King. Strongest of the dōjo.', depth: 7, time: 7000 }
  ];

  function moveScore(pos, m, first) {
    if (m === first) return 1e9;
    const f = m & 127, t = (m >> 7) & 127, pr = (m >> 14) & 1;
    let s = 0;
    if (f < 81) {
      const cap = pos.b[t];
      if (cap) s += 100000 + 10 * S.VAL[Math.abs(cap)] - S.VAL[Math.abs(pos.b[f])] / 10;
      if (pr) s += 5000;
    } else s -= 50;
    return s;
  }
  function ordered(pos, moves, first) {
    const arr = new Array(moves.length);
    for (let i = 0; i < moves.length; i++) arr[i] = { m: moves[i], s: moveScore(pos, moves[i], first) };
    arr.sort((a, b) => b.s - a.s);
    for (let i = 0; i < arr.length; i++) moves[i] = arr[i].m;
    return moves;
  }
  function tick() { if ((++nodes & 1023) === 0 && Date.now() > deadline) stopped = true; }

  function qs(pos, alpha, beta, qd) {
    tick(); if (stopped) return 0;
    const stand = pos.evaluate();
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (qd >= 6) return stand;
    const mv = ordered(pos, pos.gen(true));
    for (const m of mv) {
      pos.make(m);
      if (pos.attacked(pos.king[pos.side ^ 1], pos.side)) { pos.unmake(m); continue; }
      const sc = -qs(pos, -beta, -alpha, qd + 1);
      pos.unmake(m);
      if (stopped) return 0;
      if (sc >= beta) return sc;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  }

  function search(pos, depth, alpha, beta, ply, useQ) {
    tick(); if (stopped) return 0;
    const inChk = pos.inCheck(pos.side);
    if (inChk && ply < 10) depth++;
    if (depth <= 0) return useQ ? qs(pos, alpha, beta, 0) : pos.evaluate();
    const mv = ordered(pos, pos.gen(false));
    let legal = 0, best = -INF;
    for (const m of mv) {
      pos.make(m);
      if (pos.attacked(pos.king[pos.side ^ 1], pos.side)) { pos.unmake(m); continue; }
      legal++;
      const sc = -search(pos, depth - 1, -beta, -alpha, ply + 1, useQ);
      pos.unmake(m);
      if (stopped) return 0;
      if (sc > best) best = sc;
      if (sc > alpha) alpha = sc;
      if (alpha >= beta) break;
    }
    if (!legal) return -MATE + ply;
    return best;
  }

  function pick(a) { return a[(Math.random() * a.length) | 0]; }

  // maxMs: optional cap on thinking time (used when the game has a clock)
  function think(pos, level, maxMs) {
    const cfg = BOTS[Math.max(0, Math.min(9, level - 1))];
    const budget = maxMs ? Math.max(120, Math.min(cfg.time || 20000, maxMs)) : cfg.time;
    pos.stack = [];
    const legal = pos.legalMoves();
    if (!legal.length) return null;
    if (legal.length === 1) return legal[0];
    if (cfg.random) {
      const caps = legal.filter((m) => (m & 127) < 81 && pos.b[(m >> 7) & 127]);
      if (caps.length && Math.random() < 0.55) return pick(caps);
      return pick(legal);
    }
    nodes = 0; stopped = false;
    if (cfg.noise && !cfg.time) {
      deadline = Date.now() + (maxMs ? budget : 20000);
      let best = legal[0], bs = -INF;
      for (const m of legal) {
        pos.make(m);
        let sc;
        if (cfg.depth === 1) sc = cfg.q ? -qs(pos, -INF, INF, 0) : -pos.evaluate();
        else sc = -search(pos, cfg.depth - 1, -INF, INF, 1, !!cfg.q);
        pos.unmake(m);
        if (stopped) break;
        sc += (Math.random() * 2 - 1) * cfg.noise;
        if (sc > bs) { bs = sc; best = m; }
      }
      return best;
    }
    deadline = Date.now() + budget;
    let bestMove = ordered(pos, legal.slice())[0];
    let order = legal.slice();
    for (let d = 1; d <= cfg.depth; d++) {
      let alpha = -INF, best = null, bestSc = -INF;
      const scores = [];
      ordered(pos, order, bestMove);
      for (const m of order) {
        pos.make(m);
        let sc = -search(pos, d - 1, -INF, -alpha + (cfg.noise || 0), 1, true);
        pos.unmake(m);
        if (stopped) break;
        if (cfg.noise) sc += (Math.random() * 2 - 1) * cfg.noise;
        scores.push(sc);
        if (sc > bestSc) { bestSc = sc; best = m; }
        if (sc > alpha) alpha = sc;
      }
      if (best !== null) bestMove = best;
      if (stopped) break;
      if (bestSc > MATE - 200) break;
      if (Date.now() > deadline - budget * 0.55) break;
    }
    return bestMove;
  }

  G.ShogiAI = { think, BOTS };
})(self);

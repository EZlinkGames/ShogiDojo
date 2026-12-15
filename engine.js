/* Shogi rules engine: board, move generation, legality, evaluation. Works in window and Web Worker. */
(function (G) {
  const P = 1, L = 2, N = 3, S = 4, GO = 5, B = 6, R = 7, K = 8;
  const SAM = 16, HERO = 17; // imaginary pieces: Samurai (one step any direction) -> Hero (slides any direction)
  const CUS = 18, CUSP = 19; // the player's own created piece and its promoted form
  const NT = 20;
  let JUMPS = [];
  const GOLD = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0]];
  const KING8 = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  // Directions in Sente orientation (dr < 0 means forward)
  const STEP = [], SLIDE = [];
  for (let i = 0; i < NT; i++) { STEP[i] = []; SLIDE[i] = []; }
  STEP[P] = [[-1, 0]];
  SLIDE[L] = [[-1, 0]];
  STEP[N] = [[-2, -1], [-2, 1]];
  STEP[S] = [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 1]];
  STEP[GO] = GOLD;
  SLIDE[B] = DIAG;
  SLIDE[R] = ORTH;
  STEP[K] = KING8;
  STEP[9] = GOLD; STEP[10] = GOLD; STEP[11] = GOLD; STEP[12] = GOLD;
  STEP[14] = ORTH; SLIDE[14] = DIAG;   // horse
  STEP[15] = DIAG; SLIDE[15] = ORTH;   // dragon
  STEP[SAM] = KING8;                   // samurai
  SLIDE[HERO] = KING8;                 // hero
  const PRO = new Int8Array(NT), BASE = new Int8Array(NT);
  for (let t = 0; t < NT; t++) BASE[t] = t;
  for (let t = 1; t <= 7; t++) if (t !== GO) { PRO[t] = t + 8; BASE[t + 8] = t; }
  PRO[SAM] = HERO; BASE[HERO] = SAM;
  const HAND_TYPES = [SAM, 7, 6, 5, 4, 3, 2, 1];
  const STEPM = [], SLIDEM = [];
  for (let t = 0; t < NT; t++) {
    STEPM[t] = new Uint8Array(25); SLIDEM[t] = new Uint8Array(9);
    for (const [dr, dc] of STEP[t]) STEPM[t][(dr + 2) * 5 + dc + 2] = 1;
    for (const [dr, dc] of SLIDE[t]) SLIDEM[t][(dr + 1) * 3 + dc + 1] = 1;
  }

  const VAL = [0, 100, 300, 350, 500, 550, 800, 1000, 0, 520, 500, 500, 520, 0, 1100, 1300, 620, 1500, 0, 0];
  const HANDV = [0, 115, 330, 380, 560, 620, 900, 1100, 0, 0, 0, 0, 0, 0, 0, 0, 680, 0, 0, 0];
  const ATK = [0, 1, 1, 2, 3, 3, 2, 2, 0, 3, 3, 3, 3, 0, 3, 4, 3, 4, 3, 3];

  const abs = (x) => (x < 0 ? -x : x);
  const own = (v) => (v > 0 ? 0 : 1);

  class Pos {
    constructor() {
      this.b = new Int8Array(81);
      this.hand = [new Int8Array(NT), new Int8Array(NT)];
      this.side = 0;
      this.king = [-1, -1];
      this.stack = [];
    }
    static initial(extra, custom) {
      const p = new Pos();
      const back = [L, N, S, GO, K, GO, S, N, L];
      for (let c = 0; c < 9; c++) {
        p.b[c] = -back[c]; p.b[72 + c] = back[c];
        p.b[18 + c] = -P; p.b[54 + c] = P;
      }
      p.b[10] = -R; p.b[16] = -B;
      p.b[70] = R; p.b[64] = B;
      if (extra) { p.b[67] = SAM; p.b[13] = -SAM; } // one square in front of each king
      if (custom && custom.on) {
        // starts on the rook/bishop row; mirrored for Gote
        const pref = [custom.col ?? 4, 4, 3, 5, 2, 6, 0, 8];
        const col = pref.find((c) => c >= 0 && c < 9 && p.b[63 + c] === 0);
        if (col !== undefined) { p.b[63 + col] = CUS; p.b[9 + (8 - col)] = -CUS; }
      }
      p.king = [76, 4];
      return p;
    }
    clone() {
      const p = new Pos();
      p.b.set(this.b); p.hand[0].set(this.hand[0]); p.hand[1].set(this.hand[1]);
      p.side = this.side; p.king = this.king.slice();
      return p;
    }
    toState() { return { b: Array.from(this.b), h0: Array.from(this.hand[0]), h1: Array.from(this.hand[1]), side: this.side, king: this.king.slice() }; }
    static fromState(s) {
      const p = new Pos();
      p.b.set(s.b); p.hand[0].set(s.h0); p.hand[1].set(s.h1); p.side = s.side; p.king = s.king.slice();
      return p;
    }
    key() { return this.b.join(',') + '|' + this.hand[0].join('') + '|' + this.hand[1].join('') + '|' + this.side; }

    attacked(sq, by) {
      if (sq < 0) return false; // no king on the board (used by lesson puzzles)
      const b = this.b, r0 = (sq / 9) | 0, c0 = sq % 9, sgn = by === 0 ? 1 : -1;
      for (let i = 0; i < 8; i++) {
        const dr = KING8[i][0], dc = KING8[i][1];
        let r = r0 + dr, c = c0 + dc, dist = 1;
        while (r >= 0 && r < 9 && c >= 0 && c < 9) {
          const v = b[r * 9 + c];
          if (v !== 0) {
            if (own(v) === by) {
              const t = abs(v), mdr = -dr * sgn, mdc = -dc * sgn;
              if (dist === 1 && STEPM[t][(mdr + 2) * 5 + mdc + 2]) return true;
              if (SLIDEM[t][(mdr + 1) * 3 + mdc + 1]) return true;
            }
            break;
          }
          r += dr; c += dc; dist++;
        }
      }
      const kn = by === 0 ? N : -N, r = r0 + 2 * sgn;
      if (r >= 0 && r < 9) {
        if (c0 - 1 >= 0 && b[r * 9 + c0 - 1] === kn) return true;
        if (c0 + 1 < 9 && b[r * 9 + c0 + 1] === kn) return true;
      }
      // custom piece jumps (squares two away)
      for (let i = 0; i < JUMPS.length; i++) {
        const j = JUMPS[i], rr = r0 - j[1] * sgn, cc = c0 - j[2] * sgn;
        if (rr >= 0 && rr < 9 && cc >= 0 && cc < 9 && b[rr * 9 + cc] === (by === 0 ? j[0] : -j[0])) return true;
      }
      return false;
    }
    inCheck(s) { return this.attacked(this.king[s], s ^ 1); }

    addMove(out, f, t, type, s) {
      const rf = (f / 9) | 0, rt = (t / 9) | 0;
      const zone = s === 0 ? (rf <= 2 || rt <= 2) : (rf >= 6 || rt >= 6);
      const canPro = PRO[type] !== 0 && zone;
      let must = false;
      if (type === P || type === L) must = s === 0 ? rt === 0 : rt === 8;
      else if (type === N) must = s === 0 ? rt <= 1 : rt >= 7;
      if (canPro) out.push(f | (t << 7) | (1 << 14));
      if (!must) out.push(f | (t << 7));
    }

    gen(capOnly) {
      const out = [], b = this.b, s = this.side, sgn = s === 0 ? 1 : -1;
      for (let sq = 0; sq < 81; sq++) {
        const v = b[sq];
        if (v === 0 || own(v) !== s) continue;
        const t = abs(v), r0 = (sq / 9) | 0, c0 = sq % 9;
        const st = STEP[t];
        for (let i = 0; i < st.length; i++) {
          const r = r0 + st[i][0] * sgn, c = c0 + st[i][1] * sgn;
          if (r < 0 || r > 8 || c < 0 || c > 8) continue;
          const to = r * 9 + c, w = b[to];
          if (w !== 0 && own(w) === s) continue;
          if (capOnly && w === 0) continue;
          this.addMove(out, sq, to, t, s);
        }
        const sl = SLIDE[t];
        for (let i = 0; i < sl.length; i++) {
          const dr = sl[i][0] * sgn, dc = sl[i][1] * sgn;
          let r = r0 + dr, c = c0 + dc;
          while (r >= 0 && r < 9 && c >= 0 && c < 9) {
            const to = r * 9 + c, w = b[to];
            if (w !== 0) { if (own(w) !== s) this.addMove(out, sq, to, t, s); break; }
            if (!capOnly) this.addMove(out, sq, to, t, s);
            r += dr; c += dc;
          }
        }
      }
      if (!capOnly) {
        const h = this.hand[s];
        let pawnFiles = null;
        if (h[P]) {
          pawnFiles = new Uint8Array(9);
          const myP = s === 0 ? P : -P;
          for (let sq = 0; sq < 81; sq++) if (b[sq] === myP) pawnFiles[sq % 9] = 1;
        }
        for (let hi = 0; hi < HAND_TYPES.length; hi++) {
          const t = HAND_TYPES[hi];
          if (!h[t]) continue;
          for (let sq = 0; sq < 81; sq++) {
            if (b[sq] !== 0) continue;
            const r = (sq / 9) | 0;
            if ((t === P || t === L) && (s === 0 ? r === 0 : r === 8)) continue;
            if (t === N && (s === 0 ? r <= 1 : r >= 7)) continue;
            if (t === P && pawnFiles[sq % 9]) continue;
            out.push((81 + t) | (sq << 7));
          }
        }
      }
      return out;
    }

    make(m) {
      const f = m & 127, t = (m >> 7) & 127, pr = (m >> 14) & 1, s = this.side, b = this.b;
      let cap = 0;
      if (f >= 81) {
        const ty = f - 81; b[t] = s === 0 ? ty : -ty; this.hand[s][ty]--;
      } else {
        let v = b[f]; cap = b[t];
        if (cap !== 0) { const ct = BASE[abs(cap)]; if (ct !== K) this.hand[s][ct]++; }
        if (pr) v = v > 0 ? PRO[v] : -PRO[-v];
        b[t] = v; b[f] = 0;
        if (v === K || v === -K) this.king[s] = t;
      }
      this.stack.push(cap);
      this.side ^= 1;
    }
    unmake(m) {
      this.side ^= 1;
      const f = m & 127, t = (m >> 7) & 127, pr = (m >> 14) & 1, s = this.side, b = this.b;
      const cap = this.stack.pop();
      if (f >= 81) {
        const ty = f - 81; b[t] = 0; this.hand[s][ty]++;
      } else {
        let v = b[t];
        if (pr) v = v > 0 ? BASE[v] : -BASE[-v];
        b[f] = v; b[t] = cap;
        if (cap !== 0) { const ct = BASE[abs(cap)]; if (ct !== K) this.hand[s][ct]--; }
        if (v === K || v === -K) this.king[s] = f;
      }
    }
    hasLegal() {
      const mv = this.gen(false), me = this.side;
      for (const m of mv) {
        this.make(m);
        const ok = !this.attacked(this.king[me], me ^ 1);
        this.unmake(m);
        if (ok) return true;
      }
      return false;
    }
    legalMoves() {
      const mv = this.gen(false), me = this.side, out = [];
      for (const m of mv) {
        this.make(m);
        let ok = !this.attacked(this.king[me], me ^ 1);
        if (ok && (m & 127) === 81 + P && this.inCheck(this.side)) {
          if (!this.hasLegal()) ok = false; // uchifuzume: pawn-drop mate is illegal
        }
        this.unmake(m);
        if (ok) out.push(m);
      }
      return out;
    }

    evaluate() {
      const b = this.b;
      let sc = 0;
      const k0 = this.king[0], k1 = this.king[1];
      const k0r = (k0 / 9) | 0, k0c = k0 % 9, k1r = (k1 / 9) | 0, k1c = k1 % 9;
      for (let sq = 0; sq < 81; sq++) {
        const v = b[sq];
        if (v === 0) continue;
        const r = (sq / 9) | 0, c = sq % 9;
        if (v > 0) {
          const t = v;
          sc += VAL[t];
          if (t !== K) {
            const d = Math.max(abs(r - k1r), abs(c - k1c));
            sc += ATK[t] * (9 - d);
            if (t === GO || t === S) { const dk = Math.max(abs(r - k0r), abs(c - k0c)); if (dk <= 2) sc += 20 - 7 * dk; }
            if (t === P) sc += (6 - r) * 2;
          } else { sc += (r >= 7 ? 15 : 0) - (r <= 5 ? 30 : 0); }
        } else {
          const t = -v;
          sc -= VAL[t];
          if (t !== K) {
            const d = Math.max(abs(r - k0r), abs(c - k0c));
            sc -= ATK[t] * (9 - d);
            if (t === GO || t === S) { const dk = Math.max(abs(r - k1r), abs(c - k1c)); if (dk <= 2) sc -= 20 - 7 * dk; }
            if (t === P) sc -= (r - 2) * 2;
          } else { sc -= (r <= 1 ? 15 : 0) - (r >= 3 ? 30 : 0); }
        }
      }
      const h0 = this.hand[0], h1 = this.hand[1];
      for (let t = 1; t <= 7; t++) sc += HANDV[t] * (h0[t] - h1[t]);
      sc += HANDV[SAM] * (h0[SAM] - h1[SAM]);
      sc += HANDV[CUS] * (h0[CUS] - h1[CUS]);
      return this.side === 0 ? sc : -sc;
    }
  }

  // Notation helpers
  const FILE_FW = ['１', '２', '３', '４', '５', '６', '７', '８', '９'];
  const RANK_KJ = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const SHORT = { 1: '歩', 2: '香', 3: '桂', 4: '銀', 5: '金', 6: '角', 7: '飛', 8: '玉', 9: 'と', 10: '成香', 11: '成桂', 12: '成銀', 14: '馬', 15: '龍', 16: '侍', 17: '英' };
  function moveText(pos, m, prevTo) {
    const f = m & 127, t = (m >> 7) & 127, pr = (m >> 14) & 1;
    const mark = pos.side === 0 ? '▲' : '△';
    const sq = t === prevTo ? '同　' : FILE_FW[8 - (t % 9)] + RANK_KJ[(t / 9) | 0];
    if (f >= 81) return mark + sq + SHORT[f - 81] + '打';
    const type = abs(pos.b[f]);
    let txt = mark + sq + SHORT[type];
    if (pr) txt += '成';
    else if (PRO[type]) {
      const s = pos.side, rf = (f / 9) | 0, rt = (t / 9) | 0;
      const zone = s === 0 ? (rf <= 2 || rt <= 2) : (rf >= 6 || rt >= 6);
      if (zone) txt += '不成';
    }
    return txt;
  }

  // ---- Player-created piece ----
  // def: { on, name, kanji, step:[[dr,dc]], slide:[[dr,dc]], promo, pname, pkanji, pstep, pslide, col }
  // dr < 0 is forward. Steps may be up to two squares away (two-away squares jump over pieces).
  function masks(t) {
    STEPM[t] = new Uint8Array(25); SLIDEM[t] = new Uint8Array(9);
    for (const [dr, dc] of STEP[t]) STEPM[t][(dr + 2) * 5 + dc + 2] = 1;
    for (const [dr, dc] of SLIDE[t]) SLIDEM[t][(dr + 1) * 3 + dc + 1] = 1;
  }
  function estimate(step, slide) {
    let v = 0;
    for (const [dr, dc] of step) v += (Math.abs(dr) === 2 || Math.abs(dc) === 2) ? 60 : (dr < 0 ? 70 : 45);
    for (const [dr] of slide) v += dr < 0 ? 160 : 120;
    return Math.max(100, Math.round(v));
  }
  let CUSTOM = null;
  function setCustom(def) {
    CUSTOM = def && def.on ? def : null;
    STEP[CUS] = []; SLIDE[CUS] = []; STEP[CUSP] = []; SLIDE[CUSP] = [];
    PRO[CUS] = 0; BASE[CUS] = CUS; BASE[CUSP] = CUSP;
    const i = HAND_TYPES.indexOf(CUS); if (i >= 0) HAND_TYPES.splice(i, 1);
    if (CUSTOM) {
      const ok = (a) => (a || []).filter((x) => Math.abs(x[0]) <= 2 && Math.abs(x[1]) <= 2 && (x[0] || x[1]));
      const okS = (a) => (a || []).filter((x) => Math.abs(x[0]) <= 1 && Math.abs(x[1]) <= 1 && (x[0] || x[1]));
      STEP[CUS] = ok(def.step); SLIDE[CUS] = okS(def.slide);
      VAL[CUS] = estimate(STEP[CUS], SLIDE[CUS]); HANDV[CUS] = Math.round(VAL[CUS] * 1.1);
      SHORT[CUS] = (def.kanji || '創')[0];
      HAND_TYPES.unshift(CUS);
      if (def.promo) {
        STEP[CUSP] = ok(def.pstep); SLIDE[CUSP] = okS(def.pslide);
        VAL[CUSP] = estimate(STEP[CUSP], SLIDE[CUSP]);
        PRO[CUS] = CUSP; BASE[CUSP] = CUS;
        SHORT[CUSP] = (def.pkanji || '成')[0];
      }
    }
    masks(CUS); masks(CUSP);
    JUMPS = [];
    for (const t of [CUS, CUSP]) for (const [dr, dc] of STEP[t]) if (Math.abs(dr) === 2 || Math.abs(dc) === 2) JUMPS.push([t, dr, dc]);
  }

  G.Shogi = { Pos, STEP, SLIDE, VAL, PRO, BASE, HAND_TYPES, SAM, HERO, CUS, CUSP, setCustom, getCustom: () => CUSTOM, moveText, P, L, N, S, GO, B, R, K,
    mFrom: (m) => m & 127, mTo: (m) => (m >> 7) & 127, mPro: (m) => (m >> 14) & 1 };
})(self);

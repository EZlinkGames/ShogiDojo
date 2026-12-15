/* Koma rendering: traditional carved kanji or movement-guide pieces. */
(function () {
  const TRAD = { 1: ['歩', '兵'], 2: ['香', '車'], 3: ['桂', '馬'], 4: ['銀', '将'], 5: ['金', '将'], 6: ['角', '行'], 7: ['飛', '車'],
    9: ['と'], 10: ['杏'], 11: ['圭'], 12: ['全'], 14: ['龍', '馬'], 15: ['龍', '王'], 16: ['侍', '将'], 17: ['英', '雄'] };
  const ONE = { 1: '歩', 2: '香', 3: '桂', 4: '銀', 5: '金', 6: '角', 7: '飛', 9: 'と', 10: '杏', 11: '圭', 12: '全', 14: '馬', 15: '龍', 16: '侍', 17: '英' };
  const SCALE = { 1: .84, 2: .87, 3: .9, 4: .93, 5: .93, 6: .97, 7: .97, 8: 1, 9: .84, 10: .87, 11: .9, 12: .93, 14: .97, 15: .97, 16: .96, 17: .96 };
  const NAMES = { 1: 'Pawn', 2: 'Lance', 3: 'Knight', 4: 'Silver', 5: 'Gold', 6: 'Bishop', 7: 'Rook', 8: 'King', 9: 'Tokin', 10: 'Promoted lance', 11: 'Promoted knight', 12: 'Promoted silver', 14: 'Horse', 15: 'Dragon', 16: 'Samurai', 17: 'Hero' };

  const EN = { 1: 'Pawn', 2: 'Lance', 3: 'Knight', 4: 'Silver', 5: 'Gold', 6: 'Bishop', 7: 'Rook', 8: 'King', 9: 'Tokin', 10: 'Lance', 11: 'Knight', 12: 'Silver', 14: 'Horse', 15: 'Dragon', 16: 'Samurai', 17: 'Hero' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Player-created piece (type 18) and its promoted form (type 19)
  function setCustom(def) {
    if (!def) return;
    const k = Array.from((def.kanji || '創').trim() || '創').slice(0, 2);
    const pk = Array.from((def.pkanji || '成').trim() || '成').slice(0, 2);
    TRAD[18] = k; ONE[18] = k[0]; EN[18] = (def.name || 'Custom').slice(0, 12); NAMES[18] = EN[18]; SCALE[18] = .93;
    TRAD[19] = pk; ONE[19] = pk[0]; EN[19] = (def.pname || 'Promoted').slice(0, 12); NAMES[19] = EN[19]; SCALE[19] = .95;
  }

  function guideSVG(t, col) {
    const cx = 44, cy = 61, st = 23;
    let s = `<svg class="guide" viewBox="0 0 88 100" preserveAspectRatio="none">`;
    for (const [dr, dc] of Shogi.STEP[t]) {
      if (dr === -2 && Math.abs(dc) === 1) { s += `<circle cx="${cx + dc * 14}" cy="19" r="4.2" fill="${col}"/>`; continue; }
      if (Math.abs(dr) === 2 || Math.abs(dc) === 2) { // jump: hollow ring
        const x = cx + dc * 17, y = Math.min(94, Math.max(19, cy + dr * 21));
        s += `<circle cx="${x}" cy="${y}" r="3.6" fill="none" stroke="${col}" stroke-width="2"/>`; continue;
      }
      const k = dr !== 0 && dc !== 0 ? 0.92 : 1;
      s += `<circle cx="${cx + dc * st * k}" cy="${cy + dr * st * k}" r="4" fill="${col}"/>`;
    }
    for (const [dr, dc] of Shogi.SLIDE[t]) {
      const diag = dr !== 0 && dc !== 0;
      const a = diag ? 14 : 16, b = diag ? 28 : (dr > 0 ? 34 : (dc !== 0 ? 38 : 40));
      const x1 = cx + dc * a, y1 = cy + dr * a, x2 = cx + dc * b, y2 = cy + dr * b;
      const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
      const hx = x2 - ux * 7, hy = y2 - uy * 7, px = -uy * 4.5, py = ux * 4.5;
      s += `<line x1="${x1}" y1="${y1}" x2="${hx}" y2="${hy}" stroke="${col}" stroke-width="3.2" stroke-linecap="round"/>`;
      s += `<polygon points="${x2},${y2} ${hx + px},${hy + py} ${hx - px},${hy - py}" fill="${col}"/>`;
    }
    return s + '</svg>';
  }

  function pieceHTML(v, set, flip) {
    const t = Math.abs(v), gote = v < 0, pro = t > 8 && t !== 16 && t !== 18;
    const rot = (gote !== !!flip) ? 180 : 0;
    let ink;
    if (set === 'english') {
      const nm = EN[t] || '?';
      const fit = nm.length > 6 ? (6 / nm.length).toFixed(2) : 1;
      const pre = (t >= 9 && t <= 12) ? '<span class="en-pro">promoted</span>' : '';
      ink = `<div class="ink en">${pre}<span class="en-name" style="font-size:calc(var(--cell)*.185*var(--s)*${fit})">${esc(nm)}</span></div>`;
      return `<div class="pc english${pro ? ' pro' : ''}${t === 8 ? ' king' : ''}" style="--s:${SCALE[t]};--rot:${rot}deg"><div class="face"></div>${ink}</div>`;
    }
    if (set === 'simple') {
      const ch = t === 8 ? (gote ? '王' : '玉') : esc(ONE[t] || '?');
      ink = `<div class="ink"><span class="k one${pro ? ' cursive' : ''}">${ch}</span></div>`;
    } else if (set === 'guide') {
      const ch = t === 8 ? (gote ? '王' : '玉') : esc(ONE[t] || '?');
      ink = `<div class="ink"><span class="k one">${ch}</span></div>` + guideSVG(t, pro ? '#b0231a' : '#3a2412');
    } else {
      const chars = (t === 8 ? (gote ? ['王', '将'] : ['玉', '将']) : (TRAD[t] || ['?'])).map(esc);
      ink = chars.length === 1
        ? `<div class="ink"><span class="k one cursive">${chars[0]}</span></div>`
        : `<div class="ink"><span class="k">${chars[0]}</span><span class="k">${chars[1]}</span></div>`;
    }
    // Hand-written feel: each character gets its own small, fixed tilt and slant (same every render, so nothing jitters)
    let n = 0;
    ink = ink.replace(/<span class="k/g, () => {
      const h = Math.sin((t * 7.13 + (n++) * 3.71 + (set === 'simple' ? 1.9 : 0)) * 12.9898) * 43758.5453;
      const r = h - Math.floor(h);
      const tilt = ((r * 2 - 1) * 3.2).toFixed(2), skew = (((r * 7.3) % 1) * 4 - 2).toFixed(2);
      return `<span style="--tilt:${tilt}deg;--skew:${skew}deg" class="k`;
    });
    return `<div class="pc${pro ? ' pro' : ''}${t === 8 ? ' king' : ''}${set === 'guide' ? ' guide-set' : ''}" style="--s:${SCALE[t]};--rot:${rot}deg"><div class="face"></div>${ink}</div>`;
  }

  window.Pieces = { pieceHTML, NAMES, setCustom };
})();

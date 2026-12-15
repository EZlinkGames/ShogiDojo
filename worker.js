importScripts('engine.js', 'ai.js');
self.onmessage = function (e) {
  const { state, level, id, custom, maxMs } = e.data;
  Shogi.setCustom(custom || null);
  const pos = Shogi.Pos.fromState(state);
  const m = ShogiAI.think(pos, level, maxMs || 0);
  self.postMessage({ id, m });
};

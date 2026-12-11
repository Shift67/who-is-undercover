// 音效：用 Web Audio API 即時產生短音，不載入任何音檔。
// iOS 要使用者先互動才能出聲，所以第一次按「開始」（或「繼續」）時呼叫 initAudio。

let ac = null;

export function initAudio() {
  try {
    if (!ac) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return;
      ac = new AC();
      // iOS 解鎖：在使用者手勢裡播一段無聲的 buffer
      const buf = ac.createBuffer(1, 1, 22050);
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.connect(ac.destination);
      src.start(0);
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
  } catch {
    ac = null;
  }
}

function tone(freq, at, dur, { type = 'sine', gain = 0.18, slideTo = null } = {}) {
  const t0 = ac.currentTime + at;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

const SOUNDS = {
  // 計時到：兩聲短促的高音
  timeup() {
    tone(880, 0, 0.14, { type: 'triangle' });
    tone(880, 0.2, 0.14, { type: 'triangle' });
  },
  // 出局揭曉：一聲往下滑的低音
  reveal() {
    tone(330, 0, 0.42, { type: 'sine', gain: 0.22, slideTo: 196 });
  },
  // 結算：三個音往上
  result() {
    tone(523.25, 0, 0.16, { type: 'triangle' });
    tone(659.25, 0.14, 0.16, { type: 'triangle' });
    tone(783.99, 0.28, 0.3, { type: 'triangle' });
  },
};

export function playSound(name) {
  try {
    if (!ac) return;
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    SOUNDS[name]?.();
  } catch {
    // 音效失敗不影響遊戲
  }
}

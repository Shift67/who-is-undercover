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

// 短促的沙沙聲：白噪音經過高通濾波
function rustle(at, dur, { gain = 0.16, cutoff = 2400 } = {}) {
  const t0 = ac.currentTime + at;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  let x = 2463534242; // 固定種子的 xorshift，只用來產生雜訊，和發身分無關
  for (let i = 0; i < len; i++) {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    data[i] = ((x >>> 0) / 4294967296) * 2 - 1;
  }
  const src = ac.createBufferSource();
  src.buffer = buf;
  const hp = ac.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = cutoff;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(hp);
  hp.connect(g);
  g.connect(ac.destination);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

const SOUNDS = {
  // 計時到：兩聲短促的高音
  timeup() {
    tone(880, 0, 0.14, { type: 'triangle' });
    tone(880, 0.2, 0.14, { type: 'triangle' });
  },
  // 紙條展開：80ms 的沙沙聲
  unfold() {
    rustle(0, 0.08);
  },
  // 印章蓋下：低沉的「咚」，150ms 快速衰減
  stamp() {
    tone(110, 0, 0.15, { type: 'sine', gain: 0.5, slideTo: 62 });
    rustle(0, 0.03, { gain: 0.05, cutoff: 900 });
  },
  // 投票：蓋章的「啪」加一聲小爆炸；同一個人被投越多票越響
  vote(level = 1) {
    const k = Math.min(level, 4);
    rustle(0, 0.05 + 0.03 * k, { gain: 0.1 + 0.05 * k, cutoff: 1800 - 250 * k });
    tone(150 + 40 * k, 0, 0.1 + 0.03 * k, { type: 'sine', gain: 0.25 + 0.06 * k, slideTo: 70 });
    if (k >= 2) tone(660 + 120 * k, 0.03, 0.12, { type: 'triangle', gain: 0.08 });
  },
  // 結算：兩個音往上
  result() {
    tone(523.25, 0, 0.18, { type: 'sine', gain: 0.2 });
    tone(783.99, 0.16, 0.38, { type: 'sine', gain: 0.2 });
  },
};

export function playSound(name, arg) {
  try {
    if (!ac) return;
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    SOUNDS[name]?.(arg);
  } catch {
    // 音效失敗不影響遊戲
  }
}

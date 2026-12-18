// 設定（玩家名字、人數、角色、規則、詞庫）的預設值、清理與存取。
// 讀到任何奇怪的值都換回預設，確保 app 一定能開。

import { load, save } from './storage.js';
import {
  MAX_PLAYERS, MIN_PLAYERS, clampPlayers, cleanName, defaultName, suggestRoles, evenAngles, normAngle,
} from './game.js';
import { CATEGORIES } from './words.js';

export const TIMER_OPTIONS = [0, 20, 30];

export function defaultSettings() {
  const count = 6;
  const sug = suggestRoles(count);
  return {
    count,
    names: Array.from({ length: MAX_PLAYERS }, (_, i) => defaultName(i)),
    undercover: sug.undercover,
    blank: sug.blank,
    rolesManual: false,
    rules: { reveal: false, blankGuess: true, timer: 0, sound: true, faceOut: true },
    // 座位：每個人坐在平板的哪個方向（角度），長度跟人數一樣
    angles: evenAngles(count),
    categories: CATEGORIES.slice(),
    wordMode: 'mix',
  };
}

function int(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) return fallback;
  return n;
}

function bool(v, fallback) {
  return typeof v === 'boolean' ? v : fallback;
}

export function sanitizeSettings(raw) {
  const d = defaultSettings();
  if (!raw || typeof raw !== 'object') return d;
  const count = int(raw.count, MIN_PLAYERS, MAX_PLAYERS, d.count);
  const names = d.names.slice();
  if (Array.isArray(raw.names)) {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const n = cleanName(raw.names[i]);
      if (n) names[i] = n;
    }
  }
  const rules = { ...d.rules };
  if (raw.rules && typeof raw.rules === 'object') {
    rules.reveal = bool(raw.rules.reveal, d.rules.reveal);
    rules.blankGuess = bool(raw.rules.blankGuess, d.rules.blankGuess);
    rules.timer = TIMER_OPTIONS.includes(raw.rules.timer) ? raw.rules.timer : d.rules.timer;
    rules.sound = bool(raw.rules.sound, d.rules.sound);
    rules.faceOut = bool(raw.rules.faceOut, d.rules.faceOut);
  }
  const angles = Array.isArray(raw.angles) && raw.angles.length === count
    && raw.angles.every((a) => Number.isFinite(a))
    ? raw.angles.map(normAngle) : evenAngles(count);
  let categories = Array.isArray(raw.categories)
    ? CATEGORIES.filter((c) => raw.categories.includes(c))
    : d.categories;
  if (categories.length === 0) categories = d.categories;
  const sug = suggestRoles(count);
  const rolesManual = bool(raw.rolesManual, false);
  return {
    count,
    names,
    undercover: rolesManual ? int(raw.undercover, 1, MAX_PLAYERS, sug.undercover) : sug.undercover,
    blank: rolesManual ? int(raw.blank, 0, MAX_PLAYERS, sug.blank) : sug.blank,
    rolesManual,
    rules,
    angles,
    categories,
    wordMode: raw.wordMode === 'custom' ? 'custom' : 'mix',
  };
}

export function loadSettings() {
  return sanitizeSettings(load('settings', null));
}

export function saveSettings(s) {
  save('settings', s);
}

// ---------- 自訂詞組 ----------

export const CUSTOM_WORD_MAX = 10;

export function cleanWord(raw) {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, CUSTOM_WORD_MAX).join('');
}

export function loadCustomPairs() {
  const raw = load('custom', []);
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const p of raw) {
    if (!p || typeof p !== 'object') continue;
    const a = cleanWord(p.a);
    const b = cleanWord(p.b);
    const id = typeof p.id === 'string' && p.id ? p.id : null;
    if (a && b && a !== b && id) out.push({ id, a, b, category: '自訂' });
  }
  return out;
}

export function saveCustomPairs(list) {
  save('custom', list.map(({ id, a, b }) => ({ id, a, b })));
}

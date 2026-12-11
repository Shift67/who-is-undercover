// localStorage 讀寫。所有存取都包 try/catch：
// 私密瀏覽、空間滿了、資料壞掉，都只會退回預設值，不會讓 app 壞掉。

const PREFIX = 'wiu.';

function ls() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function load(key, fallback) {
  try {
    const store = ls();
    if (!store) return fallback;
    const raw = store.getItem(PREFIX + key);
    if (raw == null) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    const store = ls();
    if (!store) return false;
    store.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function remove(key) {
  try {
    const store = ls();
    if (store) store.removeItem(PREFIX + key);
  } catch {
    // 忽略
  }
}

// 本机存储：设置（含 API Key）放 localStorage，最近 20 条生成结果放 IndexedDB。全部 try/catch，失败只降级不报错。
import type { Provider } from './api';

export interface Settings {
  provider: Provider;
  geminiKey: string;
  geminiModel: string;
  openaiKey: string;
  openaiBase: string;
  openaiModel: string;
}

const SETTINGS_KEY = 'pixelforge.ai-gen.settings';

export function loadSettings(defaults: Settings): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
  } catch {
    return defaults;
  }
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* 隐私模式等写不进就算了 */ }
}

export interface HistoryItem {
  id: string;
  time: number;
  label: string;
  prompt: string;
  blob: Blob;
}

const DB = 'pixelforge-ai-gen';
const STORE = 'history';
const KEEP = 20;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function loadHistory(): Promise<HistoryItem[]> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    await done(tx);
    db.close();
    return (req.result as HistoryItem[]).sort((a, b) => b.time - a.time).slice(0, KEEP);
  } catch {
    return [];
  }
}

/** 存一条并只保留最新 20 条。 */
export async function addHistory(item: HistoryItem): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    st.put(item);
    const all = st.getAll();
    all.onsuccess = () => {
      const old = (all.result as HistoryItem[]).sort((a, b) => b.time - a.time).slice(KEEP);
      for (const o of old) st.delete(o.id);
    };
    await done(tx);
    db.close();
  } catch { /* 存不了历史不影响本次使用 */ }
}

export async function clearHistory(): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    await done(tx);
    db.close();
  } catch { /* 忽略 */ }
}

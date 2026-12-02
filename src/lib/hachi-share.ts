// Keep a sanitized share in this tab across the sign-in redirect. A fresh share always has its own send id.
const KEY = "hachi-pending-share";
const SHARE = /^#hachi-share=([a-f0-9-]{36})\/(reel|p)\/([A-Za-z0-9_-]{1,100})$/;

export function rememberHachiShare(hash: string, store: Storage) {
  if (SHARE.test(hash) || hash === "#hachi-share=invalid") store.setItem(KEY, hash);
}

export function pendingHachiShare(hash: string, store: () => Storage) {
  let value: string | null = hash;
  if (!hash.startsWith("#hachi-share=")) {
    try { value = store().getItem(KEY); } catch { return null; }
  }
  if (!value) return null;
  const match = SHARE.exec(value);
  return match ? { id: match[1]!, url: "https://www.instagram.com/" + match[2] + "/" + match[3] + "/" } : { id: "", url: "" };
}

export function forgetHachiShare(store: Storage) { store.removeItem(KEY); }

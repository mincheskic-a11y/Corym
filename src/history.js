const KEY = "perch-history-v1";

export function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveHistory(entry) {
  const next = [entry, ...loadHistory().filter((item) => item.id !== entry.id)].slice(0, 40);
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function clearHistory() {
  localStorage.removeItem(KEY);
}

// Connection failures keep the concrete reason behind the friendly line.
//
// A rejected bundled frontend used to arrive here as a real cause ("bundled
// frontend rejected (upstream-version-mismatch): …") and this screen replaced it
// with "check your address and network", so a version gate that could never pass
// looked exactly like a Wi-Fi problem. The fallback stays, the reason follows it.
export function connectionFailureText(cause, fallback) {
  const base = typeof fallback === 'string' && fallback.trim() ? fallback.trim() : 'Connection failed.';
  const detail = detailOf(cause);
  if (!detail || detail === base) return base;
  return `${base}\n${detail}`;
}

function detailOf(cause) {
  if (cause === null || cause === undefined) return '';
  if (typeof cause === 'string') return cause.trim();
  if (cause instanceof Error) return (cause.message || String(cause)).trim();
  try {
    return String(cause).trim();
  } catch {
    return '';
  }
}

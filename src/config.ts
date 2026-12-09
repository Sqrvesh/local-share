export function getSignalingHttpUrl(): string {
  const envUrl = import.meta.env.VITE_SIGNALING_URL?.trim();
  if (!envUrl) {
    return window.location.origin;
  }
  const normalized = envUrl
    .replace(/^wss:\/\//i, 'https://')
    .replace(/^ws:\/\//i, 'http://')
    .replace(/\/ws\/?$/i, '')
    .replace(/\/+$/, '');
  return normalized;
}

export function getSignalingWsUrl(): string {
  const envUrl = import.meta.env.VITE_SIGNALING_URL?.trim();
  if (!envUrl) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }
  const httpBase = getSignalingHttpUrl();
  const wsBase = httpBase
    .replace(/^https:\/\//i, 'wss://')
    .replace(/^http:\/\//i, 'ws://');
  return `${wsBase}/ws`;
}

import { DeviceType } from '../types';

export function detectDeviceType(): DeviceType {
  if (typeof window === 'undefined') return 'desktop';

  const nav = navigator as Navigator & {
    userAgentData?: { mobile?: boolean };
  };

  if (typeof nav.userAgentData?.mobile === 'boolean') {
    return nav.userAgentData.mobile ? 'mobile' : 'desktop';
  }

  const ua = navigator.userAgent || '';
  const mobileRegex =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i;
  if (mobileRegex.test(ua)) {
    return 'mobile';
  }

  // iPadOS 13+ reports Macintosh in UA but has touch points
  const isTouchMac =
    /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
  if (isTouchMac) {
    return 'mobile';
  }

  if (
    window.matchMedia('(pointer: coarse)').matches &&
    window.innerWidth <= 900
  ) {
    return 'mobile';
  }

  return 'desktop';
}

export function detectDeviceName(): string {
  if (typeof navigator === 'undefined') return 'Device';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android Device';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Macintosh|Mac OS/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'Linux PC';
  return detectDeviceType() === 'mobile' ? 'Mobile Device' : 'Desktop PC';
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const value = bytes / Math.pow(k, i);
  return `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${sizes[i]}`;
}

export function formatSpeed(bps: number): string {
  if (!bps || bps <= 0) return '0 KB/s';
  return `${formatBytes(bps)}/s`;
}

export function formatCodeSpaced(code: string): string {
  return code.split('').join(' ');
}

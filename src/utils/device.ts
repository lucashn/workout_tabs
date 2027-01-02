const LANDSCAPE_HINT_KEY = 'workout-tabs:phone-landscape-hint-shown:v1';

/**
 * Returns true only for phone-sized screens (both portrait and landscape),
 * keeping tablets (>= 600px shortest side) and desktops unaffected.
 */
export function isPhoneDimensions(
  innerWidth: number,
  innerHeight: number,
  screenWidth?: number,
  screenHeight?: number,
  isCoarsePointer = false
): boolean {
  const minViewport = Math.min(innerWidth, innerHeight);
  const minScreen =
    screenWidth && screenHeight ? Math.min(screenWidth, screenHeight) : minViewport;
  const shortestSide = Math.min(minViewport, minScreen);
  return shortestSide <= 500 && (isCoarsePointer || shortestSide <= 480);
}

export function isPhoneDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const isCoarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return isPhoneDimensions(
    window.innerWidth,
    window.innerHeight,
    window.screen?.width,
    window.screen?.height,
    isCoarse
  );
}

export function isAndroidBrowser(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return true;
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  if (uaData?.platform && /Android/i.test(uaData.platform)) return true;
  // Android tablets often run Chrome in "Desktop site" mode (Linux UA + coarse touch pointer)
  const isLinuxChrome = /Linux/i.test(ua) && /Chrome/i.test(ua);
  const isTouch =
    navigator.maxTouchPoints > 0 &&
    (window.matchMedia?.('(pointer: coarse)').matches ?? false);
  return isLinuxChrome && isTouch;
}

export function isLandscapeOrientation(): boolean {
  if (typeof window === 'undefined') return true;
  return window.innerWidth >= window.innerHeight;
}

export async function tryLockLandscape(): Promise<boolean> {
  try {
    const orientation = window.screen?.orientation as
      | (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
      | undefined;
    if (orientation && typeof orientation.lock === 'function') {
      await orientation.lock('landscape');
      return true;
    }
  } catch {
    // Orientation lock requires fullscreen or installed PWA on supported browsers
  }
  return false;
}

export function unlockOrientation(): void {
  try {
    const orientation = window.screen?.orientation as
      | (ScreenOrientation & { unlock?: () => void })
      | undefined;
    orientation?.unlock?.();
  } catch {
    // ignore
  }
}

export function hasShownLandscapeHint(): boolean {
  try {
    return localStorage.getItem(LANDSCAPE_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export function markLandscapeHintShown(): void {
  try {
    localStorage.setItem(LANDSCAPE_HINT_KEY, '1');
  } catch {
    // ignore
  }
}

import { useCallback, useEffect, useState } from 'react';
import { setAnalyticsEfficiencyMode } from '../lib/analytics';
import { audioEngine } from '../lib/audioEngine';

export const EFFICIENCY_MODE_KEY = 'opplayer_efficiency_mode_v1';

function detectLowMemoryDevice(): boolean {
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    return typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2;
  } catch {
    return false;
  }
}

export function loadEfficiencyMode(): boolean {
  try {
    const raw = localStorage.getItem(EFFICIENCY_MODE_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return detectLowMemoryDevice();
}

export function saveEfficiencyMode(enabled: boolean): void {
  try {
    localStorage.setItem(EFFICIENCY_MODE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export function useEfficiencyMode() {
  const [efficiencyMode, setEfficiencyModeState] = useState<boolean>(() => loadEfficiencyMode());
  const [lowBatteryNudge, setLowBatteryNudge] = useState(false);
  const [nudgeDismissed, setNudgeDismissed] = useState(false);

  const setEfficiencyMode = useCallback((next: boolean) => {
    setEfficiencyModeState(next);
    saveEfficiencyMode(next);
    if (next) setLowBatteryNudge(false);
  }, []);

  const toggleEfficiencyMode = useCallback(() => {
    setEfficiencyModeState((prev) => {
      const next = !prev;
      saveEfficiencyMode(next);
      if (next) setLowBatteryNudge(false);
      return next;
    });
  }, []);

  const dismissLowBatteryNudge = useCallback(() => {
    setNudgeDismissed(true);
    setLowBatteryNudge(false);
  }, []);

  // Apply root attribute + sync audio & analytics modules with zero unnecessary re-renders
  useEffect(() => {
    if (efficiencyMode) {
      document.documentElement.setAttribute('data-efficiency', 'on');
    } else {
      document.documentElement.removeAttribute('data-efficiency');
    }
    audioEngine.setEfficiencyMode(efficiencyMode);
    setAnalyticsEfficiencyMode(efficiencyMode);
  }, [efficiencyMode]);

  // Optional low-battery nudge (<= 20% & unplugged) when Efficiency Mode is off
  useEffect(() => {
    if (efficiencyMode || nudgeDismissed) {
      setLowBatteryNudge(false);
      return;
    }
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener?: (type: string, listener: () => void) => void;
        removeEventListener?: (type: string, listener: () => void) => void;
      }>;
    };
    if (typeof nav?.getBattery !== 'function') return;

    let disposed = false;
    let batRef: {
      level: number;
      charging: boolean;
      addEventListener?: (type: string, listener: () => void) => void;
      removeEventListener?: (type: string, listener: () => void) => void;
    } | null = null;

    const check = () => {
      if (disposed || !batRef) return;
      if (batRef.level <= 0.2 && !batRef.charging) {
        setLowBatteryNudge(true);
      } else {
        setLowBatteryNudge(false);
      }
    };

    void nav
      .getBattery()
      .then((bat) => {
        if (disposed) return;
        batRef = bat;
        check();
        bat.addEventListener?.('levelchange', check);
        bat.addEventListener?.('chargingchange', check);
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      batRef?.removeEventListener?.('levelchange', check);
      batRef?.removeEventListener?.('chargingchange', check);
    };
  }, [efficiencyMode, nudgeDismissed]);

  return {
    efficiencyMode,
    setEfficiencyMode,
    toggleEfficiencyMode,
    lowBatteryNudge,
    dismissLowBatteryNudge,
  };
}

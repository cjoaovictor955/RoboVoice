import { createContext } from 'react';

export const Economy = createContext(false);
export const POWER_KEY = 'robovoice_economy_v1';
export type PowerChoice = 'auto' | 'on' | 'off';

export function loadPower(): PowerChoice {
  try {
    const choice = localStorage.getItem(POWER_KEY);
    if (choice === 'on' || choice === 'off') return choice;
  } catch {
    /* Private browsing may deny access. */
  }
  return 'auto';
}

export function economyEnabled(
  choice: PowerChoice,
  device: {
    deviceMemory?: number;
    hardwareConcurrency?: number;
    maxTouchPoints?: number;
  },
  width: number,
): boolean {
  if (choice !== 'auto') return choice === 'on';
  return (
    (device.deviceMemory ?? Infinity) <= 4 ||
    (device.hardwareConcurrency ?? Infinity) <= 4 ||
    ((device.maxTouchPoints ?? 0) > 0 && width <= 1024)
  );
}

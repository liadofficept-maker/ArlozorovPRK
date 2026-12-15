import { Preferences } from "@capacitor/preferences";

function isNativeCapacitor() {
  try {
    return Boolean(window?.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

export function readStorageSync(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeStorageDurable(key, value) {
  const serialized = JSON.stringify(value);
  try {
    window.localStorage.setItem(key, serialized);
  } catch {}

  if (isNativeCapacitor()) {
    Preferences.set({ key, value: serialized }).catch(() => {});
  }
}

export async function hydrateFromNative(keys) {
  if (!isNativeCapacitor()) return {};
  const hydrated = {};
  try {
    const entries = await Promise.all(
      keys.map(async (key) => {
        const { value } = await Preferences.get({ key });
        return [key, value];
      })
    );

    for (const [key, value] of entries) {
      if (value !== null && value !== undefined) {
        try {
          window.localStorage.setItem(key, value);
          hydrated[key] = JSON.parse(value);
        } catch {}
      }
    }
  } catch {}
  return hydrated;
}

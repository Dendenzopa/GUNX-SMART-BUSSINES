import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../lib/supabase";

export type InterfaceLanguage = "sw" | "en";

const STORAGE_KEY = "@gunx/interface-language";
let currentLanguage: InterfaceLanguage = "sw";
let initialized = false;
let initialization: Promise<InterfaceLanguage> | null = null;
let selectionRevision = 0;
let storageQueue: Promise<void> = Promise.resolve();
let profileSyncQueue: Promise<void> = Promise.resolve();
const listeners = new Set<(language: InterfaceLanguage) => void>();

function isLanguage(value: unknown): value is InterfaceLanguage {
  return value === "sw" || value === "en";
}

function publish(language: InterfaceLanguage) {
  currentLanguage = language;
  initialized = true;
  listeners.forEach(listener => listener(language));
}

export async function initializeInterfaceLanguage() {
  if (initialized) return currentLanguage;
  if (!initialization) {
    initialization = AsyncStorage.getItem(STORAGE_KEY)
      .then(value => {
        // Device preference is authoritative and is loaded before any remote request.
        if (!initialized && isLanguage(value)) currentLanguage = value;
        initialized = true;
        listeners.forEach(listener => listener(currentLanguage));
        return currentLanguage;
      })
      .catch(() => {
        initialized = true;
        listeners.forEach(listener => listener(currentLanguage));
        return currentLanguage;
      })
      .finally(() => {
        initialization = null;
      });
  }
  await initialization;
  return currentLanguage;
}

/**
 * Optimistic language switch:
 * 1) update every mounted screen immediately;
 * 2) serialize device writes so rapid taps cannot persist an older choice last;
 * 3) after the device write succeeds, serialize the optional profile sync.
 */
export function setInterfaceLanguage(language: InterfaceLanguage): Promise<void> {
  const revision = ++selectionRevision;
  publish(language);

  const persist = storageQueue.then(() => AsyncStorage.setItem(STORAGE_KEY, language));
  storageQueue = persist.catch(() => undefined);

  return persist.then(() => {
    if (revision === selectionRevision) void syncInterfaceLanguageToProfile();
  });
}

/** Called after sign-in so a language chosen on the pre-login screen can sync to the profile. */
export function syncInterfaceLanguageToProfile(): Promise<void> {
  const revision = selectionRevision;
  if (!supabase) return Promise.resolve();

  const sync = profileSyncQueue.then(async () => {
    if (revision !== selectionRevision || !supabase) return;
    const { data, error: userError } = await supabase.auth.getUser();
    if (userError || !data.user || revision !== selectionRevision) return;

    // profiles is optional in older installations; local language remains fully functional.
    const { error } = await supabase
      .from("profiles")
      .update({ preferred_language: currentLanguage })
      .eq("id", data.user.id);
    if (error && __DEV__) {
      console.warn("[GUNX i18n] Profile language sync skipped:", error.code ?? error.message);
    }
  });
  profileSyncQueue = sync.catch(() => undefined);
  return profileSyncQueue;
}

export function useInterfaceLanguage() {
  const [language, setLanguageState] = useState<InterfaceLanguage>(currentLanguage);
  const [languageReady, setLanguageReady] = useState(initialized);

  useEffect(() => {
    const listener = (next: InterfaceLanguage) => {
      setLanguageState(next);
      setLanguageReady(true);
    };
    listeners.add(listener);
    void initializeInterfaceLanguage().then(() => setLanguageReady(true));
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return {
    language,
    setLanguage: setInterfaceLanguage,
    languageReady,
  };
}

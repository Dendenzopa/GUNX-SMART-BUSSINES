import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

export type InterfaceLanguage = "sw" | "en";

const STORAGE_KEY = "@gunx/interface-language";
let currentLanguage: InterfaceLanguage = "sw";
let initialized = false;
let initialization: Promise<void> | null = null;
const listeners = new Set<(language: InterfaceLanguage) => void>();

function publish(language: InterfaceLanguage) {
  currentLanguage = language;
  initialized = true;
  listeners.forEach(listener => listener(language));
}

async function initializeLanguage() {
  if (initialized) return;
  if (!initialization) {
    initialization = AsyncStorage.getItem(STORAGE_KEY)
      .then(value => {
        if (!initialized) {
          if (value === "sw" || value === "en") currentLanguage = value;
          initialized = true;
        }
        listeners.forEach(listener => listener(currentLanguage));
      })
      .catch(() => {
        initialized = true;
      })
      .finally(() => {
        initialization = null;
      });
  }
  await initialization;
}

export async function setInterfaceLanguage(language: InterfaceLanguage) {
  publish(language);
  await AsyncStorage.setItem(STORAGE_KEY, language);
}

export function useInterfaceLanguage() {
  const [language, setLanguageState] = useState<InterfaceLanguage>(currentLanguage);

  useEffect(() => {
    const listener = (next: InterfaceLanguage) => setLanguageState(next);
    listeners.add(listener);
    void initializeLanguage();
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const setLanguage = async (next: InterfaceLanguage) => {
    try {
      await setInterfaceLanguage(next);
    } catch (error) {
      // Keep the in-memory selection active for this session if device storage is unavailable.
      throw error;
    }
  };

  return { language, setLanguage };
}

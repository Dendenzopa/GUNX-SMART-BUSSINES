import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../lib/supabase";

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
    initialization = Promise.all([
      AsyncStorage.getItem(STORAGE_KEY),
      supabase?.auth.getSession().then(({ data }) => {
        const preferred = data.session?.user.user_metadata?.preferred_language;
        return preferred === "sw" || preferred === "en" ? preferred : null;
      }).catch(() => null) ?? Promise.resolve(null)
    ]).then(([value, accountPreference]) => {
      if (!initialized) {
        const preferred = accountPreference ?? value;
        if (preferred === "sw" || preferred === "en") currentLanguage = preferred;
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
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      const { error } = await supabase.auth.updateUser({ data: { preferred_language: language } });
      if (error) throw error;
    }
  }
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

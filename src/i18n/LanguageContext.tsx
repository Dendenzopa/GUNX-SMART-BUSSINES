import React, { createContext, useContext } from "react";
import { useInterfaceLanguage, type InterfaceLanguage } from "../services/interfaceLanguage";

const messages = {
  sw: {
    appName: "GUNX SMART BUSINESS",
    language: "Lugha",
    settings: "Mipangilio",
    home: "Mwanzo",
    pos: "Mauzo",
    stock: "Stoo",
    reports: "Ripoti",
    save: "Hifadhi",
    cancel: "Ghairi",
    retry: "Jaribu tena",
    loading: "Inapakia...",
    offline: "Hakuna muunganisho wa intaneti",
    online: "Mtandao upo",
    paid: "Imelipwa",
    pending: "Inasubiri",
    cancelled: "Imeghairiwa",
    failed: "Imeshindikana",
    synced: "Imesawazishwa",
    pro: "PRO",
    vip: "VIP",
    expires: "Inaisha",
    locked: "Kipengele hiki kinahitaji mpango wa juu",
  },
  en: {
    appName: "GUNX SMART BUSINESS",
    language: "Language",
    settings: "Settings",
    home: "Home",
    pos: "Sales",
    stock: "Stock",
    reports: "Reports",
    save: "Save",
    cancel: "Cancel",
    retry: "Retry",
    loading: "Loading...",
    offline: "No internet connection",
    online: "Connected",
    paid: "Paid",
    pending: "Pending",
    cancelled: "Cancelled",
    failed: "Failed",
    synced: "Synced",
    pro: "PRO",
    vip: "VIP",
    expires: "Expires",
    locked: "This feature requires an upgraded plan",
  },
} as const;

export type TranslationKey = keyof typeof messages.en;
export type TranslationParams = Record<string, string | number>;
export type Translator = (key: TranslationKey, params?: TranslationParams) => string;

export type LanguageContextValue = {
  language: InterfaceLanguage;
  setLanguage: (language: InterfaceLanguage) => Promise<void>;
  languageReady: boolean;
  t: Translator;
  formatCurrency: (amount: number, currency?: string) => string;
  formatDate: (date: Date | string | number, options?: Intl.DateTimeFormatOptions) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

function makeTranslator(language: InterfaceLanguage): Translator {
  return (key, params = {}) => {
    const template = messages[language][key] ?? messages.en[key] ?? key;
    return template.replace(/\{(\w+)\}/g, (match, name: string) =>
      Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
    );
  };
}

export function LanguageProvider({ children }: React.PropsWithChildren) {
  const { language, setLanguage, languageReady } = useInterfaceLanguage();
  const value: LanguageContextValue = {
    language,
    setLanguage,
    languageReady,
    t: makeTranslator(language),
    formatCurrency: (amount, currency = "TZS") =>
      new Intl.NumberFormat(language === "sw" ? "sw-TZ" : "en-TZ", {
        style: "currency",
        currency,
        maximumFractionDigits: 0,
      }).format(Number.isFinite(amount) ? amount : 0),
    formatDate: (date, options = {}) =>
      new Intl.DateTimeFormat(language === "sw" ? "sw-TZ" : "en-TZ", options).format((date instanceof Date ? date : new Date(date))),
  };
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

/** Works with or without an explicit Provider; both paths use the same app-wide language store. */
export function useLanguage(): LanguageContextValue {
  const context = useContext(LanguageContext);
  const store = useInterfaceLanguage();
  if (context) return context;
  return {
    language: store.language,
    setLanguage: store.setLanguage,
    languageReady: store.languageReady,
    t: makeTranslator(store.language),
    formatCurrency: (amount, currency = "TZS") =>
      new Intl.NumberFormat(store.language === "sw" ? "sw-TZ" : "en-TZ", {
        style: "currency",
        currency,
        maximumFractionDigits: 0,
      }).format(Number.isFinite(amount) ? amount : 0),
    formatDate: (date, options = {}) =>
      new Intl.DateTimeFormat(store.language === "sw" ? "sw-TZ" : "en-TZ", options).format((date instanceof Date ? date : new Date(date))),
  };
}

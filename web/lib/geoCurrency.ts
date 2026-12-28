"use client";

import { useEffect, useState } from "react";

export type GeoCurrency = {
  /** ISO 3166-1 alpha-2 country code, e.g. IN, US, GB. */
  country: string;
  countryName: string;
  /** ISO 4217 currency code, e.g. INR, USD, GBP. */
  currency: string;
  /** Locale used for number formatting. */
  locale: string;
  /** Currency units per 1 USD (static reference rates). */
  rate: number;
  /** True only when the visitor resolves to India. */
  isIndia: boolean;
};

type CurrencyDef = {
  rate: number;
  decimals: number;
};

/**
 * Static reference rates (units per 1 USD). These are display-only estimates;
 * Cashfree checkout always settles in INR at the backend plan price.
 */
const CURRENCIES: Record<string, CurrencyDef> = {
  USD: { rate: 1, decimals: 2 },
  INR: { rate: 87, decimals: 0 },
  GBP: { rate: 0.79, decimals: 2 },
  EUR: { rate: 0.92, decimals: 2 },
  CAD: { rate: 1.38, decimals: 2 },
  AUD: { rate: 1.53, decimals: 2 },
  NZD: { rate: 1.67, decimals: 2 },
  SGD: { rate: 1.34, decimals: 2 },
  AED: { rate: 3.67, decimals: 2 },
  SAR: { rate: 3.75, decimals: 2 },
  QAR: { rate: 3.64, decimals: 2 },
  KWD: { rate: 0.31, decimals: 3 },
  BHD: { rate: 0.376, decimals: 3 },
  OMR: { rate: 0.385, decimals: 3 },
  JOD: { rate: 0.709, decimals: 3 },
  ILS: { rate: 3.7, decimals: 2 },
  JPY: { rate: 156, decimals: 0 },
  KRW: { rate: 1390, decimals: 0 },
  CNY: { rate: 7.25, decimals: 2 },
  HKD: { rate: 7.8, decimals: 2 },
  TWD: { rate: 32.5, decimals: 0 },
  MYR: { rate: 4.45, decimals: 2 },
  THB: { rate: 35, decimals: 2 },
  IDR: { rate: 16000, decimals: 0 },
  PHP: { rate: 58, decimals: 2 },
  VND: { rate: 25400, decimals: 0 },
  ZAR: { rate: 18.5, decimals: 2 },
  BRL: { rate: 5.4, decimals: 2 },
  MXN: { rate: 18.2, decimals: 2 },
  CHF: { rate: 0.89, decimals: 2 },
  SEK: { rate: 10.6, decimals: 2 },
  NOK: { rate: 10.9, decimals: 2 },
  DKK: { rate: 6.9, decimals: 2 },
  PLN: { rate: 4.0, decimals: 2 },
  CZK: { rate: 23, decimals: 2 },
  HUF: { rate: 360, decimals: 0 },
  RON: { rate: 4.6, decimals: 2 },
  TRY: { rate: 34.5, decimals: 2 },
  RUB: { rate: 95, decimals: 2 },
  ISK: { rate: 138, decimals: 0 },
  MAD: { rate: 10, decimals: 2 },
  GHS: { rate: 15.5, decimals: 2 },
  NGN: { rate: 1550, decimals: 0 },
  KES: { rate: 129, decimals: 0 },
  TZS: { rate: 2600, decimals: 0 },
  UGX: { rate: 3700, decimals: 0 },
  PKR: { rate: 278, decimals: 0 },
  BDT: { rate: 120, decimals: 0 },
  LKR: { rate: 295, decimals: 0 },
  NPR: { rate: 140, decimals: 0 },
  EGP: { rate: 49, decimals: 0 },
  ARS: { rate: 1000, decimals: 0 },
  CLP: { rate: 950, decimals: 0 },
  COP: { rate: 4100, decimals: 0 },
  PEN: { rate: 3.75, decimals: 2 },
};

const EU_COUNTRIES = new Set([
  "AT", "BE", "BG", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT",
  "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK",
]);

const COUNTRY_CURRENCY: Record<string, string> = {
  IN: "INR",
  US: "USD",
  GB: "GBP",
  CA: "CAD",
  AU: "AUD",
  NZ: "NZD",
  SG: "SGD",
  AE: "AED",
  SA: "SAR",
  QA: "QAR",
  KW: "KWD",
  BH: "BHD",
  OM: "OMR",
  JO: "JOD",
  IL: "ILS",
  JP: "JPY",
  KR: "KRW",
  CN: "CNY",
  HK: "HKD",
  TW: "TWD",
  MY: "MYR",
  TH: "THB",
  ID: "IDR",
  PH: "PHP",
  VN: "VND",
  ZA: "ZAR",
  BR: "BRL",
  MX: "MXN",
  CH: "CHF",
  SE: "SEK",
  NO: "NOK",
  DK: "DKK",
  PL: "PLN",
  CZ: "CZK",
  HU: "HUF",
  RO: "RON",
  TR: "TRY",
  RU: "RUB",
  IS: "ISK",
  MA: "MAD",
  GH: "GHS",
  NG: "NGN",
  KE: "KES",
  TZ: "TZS",
  UG: "UGX",
  PK: "PKR",
  BD: "BDT",
  LK: "LKR",
  NP: "NPR",
  EG: "EGP",
  AR: "ARS",
  CL: "CLP",
  CO: "COP",
  PE: "PEN",
};

/** Fallback country hints for time zones when the browser locale is generic (e.g. en-US). */
const TZ_COUNTRY: Record<string, string> = {
  "Asia/Kolkata": "IN",
  "Asia/Calcutta": "IN",
  "Asia/Dubai": "AE",
  "Asia/Riyadh": "SA",
  "Asia/Qatar": "QA",
  "Asia/Kuwait": "KW",
  "Asia/Bahrain": "BH",
  "Asia/Muscat": "OM",
  "Asia/Amman": "JO",
  "Asia/Jerusalem": "IL",
  "Asia/Tel_Aviv": "IL",
  "Asia/Singapore": "SG",
  "Asia/Kuala_Lumpur": "MY",
  "Asia/Bangkok": "TH",
  "Asia/Jakarta": "ID",
  "Asia/Makassar": "ID",
  "Asia/Manila": "PH",
  "Asia/Ho_Chi_Minh": "VN",
  "Asia/Saigon": "VN",
  "Asia/Hong_Kong": "HK",
  "Asia/Shanghai": "CN",
  "Asia/Chongqing": "CN",
  "Asia/Taipei": "TW",
  "Asia/Tokyo": "JP",
  "Asia/Seoul": "KR",
  "Asia/Karachi": "PK",
  "Asia/Dhaka": "BD",
  "Asia/Colombo": "LK",
  "Asia/Kathmandu": "NP",
  "Asia/Istanbul": "TR",
  "Europe/Istanbul": "TR",
  "Africa/Johannesburg": "ZA",
  "Africa/Lagos": "NG",
  "Africa/Nairobi": "KE",
  "Africa/Dar_es_Salaam": "TZ",
  "Africa/Kampala": "UG",
  "Africa/Cairo": "EG",
  "Africa/Casablanca": "MA",
  "Africa/Accra": "GH",
  "America/New_York": "US",
  "America/Chicago": "US",
  "America/Denver": "US",
  "America/Phoenix": "US",
  "America/Los_Angeles": "US",
  "America/Anchorage": "US",
  "Pacific/Honolulu": "US",
  "America/Toronto": "CA",
  "America/Vancouver": "CA",
  "America/Edmonton": "CA",
  "America/Winnipeg": "CA",
  "America/Halifax": "CA",
  "America/St_Johns": "CA",
  "America/Mexico_City": "MX",
  "America/Monterrey": "MX",
  "America/Tijuana": "MX",
  "America/Cancun": "MX",
  "America/Sao_Paulo": "BR",
  "America/Argentina/Buenos_Aires": "AR",
  "America/Santiago": "CL",
  "America/Bogota": "CO",
  "America/Lima": "PE",
  "Europe/London": "GB",
  "Europe/Dublin": "IE",
  "Europe/Lisbon": "PT",
  "Europe/Paris": "FR",
  "Europe/Berlin": "DE",
  "Europe/Madrid": "ES",
  "Europe/Rome": "IT",
  "Europe/Amsterdam": "NL",
  "Europe/Brussels": "BE",
  "Europe/Vienna": "AT",
  "Europe/Zurich": "CH",
  "Europe/Stockholm": "SE",
  "Europe/Oslo": "NO",
  "Europe/Copenhagen": "DK",
  "Europe/Helsinki": "FI",
  "Europe/Athens": "GR",
  "Europe/Warsaw": "PL",
  "Europe/Prague": "CZ",
  "Europe/Budapest": "HU",
  "Europe/Bucharest": "RO",
  "Europe/Reykjavik": "IS",
  "Europe/Moscow": "RU",
  "Europe/Kyiv": "UA",
  "Europe/Kiev": "UA",
  "Australia/Sydney": "AU",
  "Australia/Melbourne": "AU",
  "Australia/Brisbane": "AU",
  "Australia/Perth": "AU",
  "Australia/Adelaide": "AU",
  "Pacific/Auckland": "NZ",
};

function localeRegion(locale: string): string {
  if (!locale) return "";
  try {
    const region = new Intl.Locale(locale).region;
    if (region) return region.toUpperCase();
  } catch {
    /* fall through */
  }
  const match = locale.match(/[-_]([A-Za-z]{2})(?:$|[-_])/);
  return match ? match[1].toUpperCase() : "";
}

function countryDisplayName(country: string, locale: string): string {
  try {
    const names = new Intl.DisplayNames([locale || "en"], { type: "region" });
    return names.of(country) || country;
  } catch {
    return country;
  }
}

function currencyForCountry(country: string): string {
  if (country === "IN") return "INR";
  if (EU_COUNTRIES.has(country)) return "EUR";
  return COUNTRY_CURRENCY[country] || "USD";
}

function makeInfo(country: string, locale: string): GeoCurrency {
  const code = currencyForCountry(country);
  const def = CURRENCIES[code] || CURRENCIES.USD;
  return {
    country,
    countryName: countryDisplayName(country, locale),
    currency: CURRENCIES[code] ? code : "USD",
    locale: locale || "en-US",
    rate: def.rate,
    isIndia: country === "IN",
  };
}

const DEFAULT_USD: GeoCurrency = {
  country: "US",
  countryName: "United States",
  currency: "USD",
  locale: "en-US",
  rate: 1,
  isIndia: false,
};

/**
 * Resolve the visitor's country from browser locale + time zone.
 * India always wins when any locale/time-zone signal points to IN, because
 * Indian devices frequently report en-US/en-GB locales while staying on IST.
 * Outside India, an explicit non-US locale region is used first and a generic
 * en-US locale falls back to the time-zone country so English-UI users abroad
 * still see their local currency.
 */
export function detectGeoCurrency(): GeoCurrency {
  if (typeof window === "undefined") return DEFAULT_USD;
  try {
    const locales = [navigator.language, ...(navigator.languages || [])]
      .filter((value): value is string => Boolean(value));
    const regions = locales.map(localeRegion).filter(Boolean);
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    const indiaByTz = /^Asia\/(Kolkata|Calcutta)$/i.test(tz);
    const indiaByLocale = regions.includes("IN") || locales.some((l) => /[-_]in\b/i.test(l));
    if (indiaByLocale || indiaByTz) return makeInfo("IN", "en-IN");
    const localeCountry = regions[0] || "";
    const tzCountry = TZ_COUNTRY[tz] || "";
    const country = (localeCountry && localeCountry !== "US" ? localeCountry : tzCountry) || localeCountry || "US";
    return makeInfo(country, locales[0] || "en-US");
  } catch {
    return DEFAULT_USD;
  }
}

export function useGeoCurrency(): { info: GeoCurrency; ready: boolean } {
  const [info, setInfo] = useState<GeoCurrency>(DEFAULT_USD);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setInfo(detectGeoCurrency());
    setReady(true);
  }, []);
  return { info, ready };
}

/**
 * Format a plan price. India uses the exact backend INR amount; every other
 * country gets an approximate local-currency conversion of the USD base price.
 */
export function formatPlanPrice(info: GeoCurrency, usd: number, inr: number): string {
  if (info.isIndia) {
    const whole = Math.abs(inr - Math.round(inr)) < 0.005;
    try {
      return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: whole ? 0 : 2,
        maximumFractionDigits: whole ? 0 : 2,
      }).format(inr);
    } catch {
      return `₹${whole ? Math.round(inr) : inr.toFixed(2)}`;
    }
  }
  const code = CURRENCIES[info.currency] ? info.currency : "USD";
  const def = CURRENCIES[code] || CURRENCIES.USD;
  const value = usd * def.rate;
  const locale = code === "USD" ? "en-US" : info.locale || "en-US";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: def.decimals,
      maximumFractionDigits: def.decimals,
    }).format(value);
  } catch {
    return `${code} ${value.toFixed(def.decimals)}`;
  }
}

export function currencyCountryLabel(info: GeoCurrency): string {
  if (info.isIndia) return "India · INR";
  return `${info.countryName} · ${info.currency}`;
}

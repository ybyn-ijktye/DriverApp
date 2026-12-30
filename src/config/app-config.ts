/**
 * App-level config.
 */

export const appConfig = {
  /**
   * Development: EXPO_PUBLIC_API_URL (use the machine's LAN IP on a physical device).
   * Release builds: the production localMart-BE on Cloud Run, unless EXPO_PUBLIC_PRODUCTION_API_URL overrides it.
   */
  apiUrl: __DEV__
    ? (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8000/api')
    : (process.env.EXPO_PUBLIC_PRODUCTION_API_URL ?? 'https://localmart-be-ns45nqrc3a-el.a.run.app/api'),
  /**
   * Sample data instead of localMart-BE (src/api/mock-server.ts): any sign-in works and the deliveries
   * come from src/data/mock-deliveries.ts. Off by default (the app talks to localMart-BE); set EXPO_PUBLIC_USE_MOCK_DATA=true for sample data.
   */
  useMockData: process.env.EXPO_PUBLIC_USE_MOCK_DATA === 'true',
  /** The public policy page, linked from sign-up, the review screen and Profile (Play requires it in the app). */
  privacyPolicyUrl: 'https://localmart.live/privacy-policy/driver-app',
  currencySymbol: '₹',
  locale: 'en-IN',
} as const;

/** Money is stored as integer minor units (paise). Format only at the edge. */
export function formatMoney(minor: number) {
  return `${appConfig.currencySymbol}${(minor / 100).toLocaleString(appConfig.locale, {
    minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

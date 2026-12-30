import * as WebBrowser from 'expo-web-browser';

import { appConfig } from '@/config/app-config';

/** Opens the driver privacy policy on localmart.live in an in-app browser tab. */
export function openPrivacyPolicy() {
  void WebBrowser.openBrowserAsync(appConfig.privacyPolicyUrl);
}

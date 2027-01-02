import type { CapacitorConfig } from '@capacitor/cli';

// Standalone Capacitor configuration for Android & iOS (com.opplayer.app)
// Loads the local bundled web build from `dist` (no remote server.url)
// for reliable playback and startup on older Android 8+ devices.
const config: CapacitorConfig = {
  appId: 'com.opplayer.app',
  appName: 'OP Player',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#070a14',
      showSpinner: false,
    },
  },
};

export default config;

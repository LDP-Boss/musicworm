// Capacitor configuration for Android & iOS (com.musicworm.player)
// Install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios when ready to build native apps.
const config = {
  appId: 'com.musicworm.player',
  appName: 'Music Worm',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: true,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#070a14',
      showSpinner: false,
    },
    Haptics: {
      enabled: true,
    },
  },
};

export default config;

// Playerr configuration. Everything you might need to change lives here.
export const CONFIG = {
  appName: 'Playerr',
  // Continue with Sync (the only way to sign in)
  syncBase: 'https://login.rec-proxy.workers.dev',
  // Our own worker: swaps the Sync code for the user's details and runs Script Help (Dash Lite 1.2)
  serviceUrl: 'https://playerrservice.rec-proxy.workers.dev',
  firebase: {
    apiKey: 'AIzaSyBPa8jqm_t3rQX4FlQr0-z36cYi6sG2g60',
    authDomain: 'skaterr-5a91f.firebaseapp.com',
    databaseURL: 'https://skaterr-5a91f-default-rtdb.firebaseio.com',
    projectId: 'skaterr-5a91f',
    storageBucket: 'skaterr-5a91f.firebasestorage.app',
    messagingSenderId: '852330668179',
    appId: '1:852330668179:web:c6707d392e681505dded66',
    measurementId: 'G-6SY4XCF4PY',
  },
  // 3D models and photo textures live in this site's own assets/ folder (served by Cloudflare Pages).
  // If one is ever missing, the original copy on jsDelivr is used instead.
  assetBase: '/assets/',
  assetFallback: 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/',
  scriptHelpPerDay: 50,
  maxPhotoBytes: 290000,
};

export const IS_LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
// Offline preview (only on your own computer): ?offline=1 skips sign-in so you can look at the 3D engine.
export const OFFLINE = IS_LOCAL && new URLSearchParams(location.search).has('offline');
export const asset = path => CONFIG.assetBase + path;
export const assetBackup = path => CONFIG.assetFallback + path;

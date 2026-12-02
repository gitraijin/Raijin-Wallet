/**
 * Demo build for screenshots (web export with EXPO_PUBLIC_DEMO=1). Expo
 * inlines the value at build time, so release builds can never turn it on:
 * there it is always false and the demo code is never reached.
 */
export const DEMO = process.env.EXPO_PUBLIC_DEMO === '1';

export const DEMO_NODE_ID = 'demo';
export const DEMO_URI = 'raijin-demo://';

import { getApp, getApps, initializeApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

const recaptchaSiteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY

export const isFirebaseConfigured = Object.values(config).every((value) => typeof value === 'string' && value.length > 0)
export const isRecaptchaConfigured = typeof recaptchaSiteKey === 'string' && recaptchaSiteKey.trim().length > 0
const app = isFirebaseConfigured ? (getApps().length ? getApp() : initializeApp(config)) : null

if (app && isRecaptchaConfigured && typeof window !== 'undefined') {
  try {
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true,
    })
  } catch (err) {
    console.warn('App Check / reCAPTCHA initialization skipped:', err)
  }
}

export const auth = app ? getAuth(app) : null
export const db = app ? getFirestore(app) : null

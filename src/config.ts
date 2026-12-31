// Identifiers of the Google project. They are public by design: see docs/google-setup.md.
export const googleConfig = {
  clientId: import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '',
  apiKey: import.meta.env.VITE_GOOGLE_API_KEY ?? '',
  appId: import.meta.env.VITE_GOOGLE_APP_ID ?? '',
}

export const isGoogleConfigured = Object.values(googleConfig).every(Boolean)

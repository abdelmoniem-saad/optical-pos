const branded = import.meta.env.VITE_DATA_MODE === 'register' && import.meta.env.VITE_LENSY_STAGING !== 'true'
export const appName: string = (branded && import.meta.env.VITE_APP_BRAND) || 'LensyPOS'
export const appInitial = Array.from(appName)[0]

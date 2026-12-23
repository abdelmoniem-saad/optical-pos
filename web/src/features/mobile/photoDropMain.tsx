import { createRoot } from 'react-dom/client'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { PhotoDropPage } from './PhotoDropPage'
import '../../index.css'

// Isolated entry point. A scan should never restore a cashier login, queries
// or queued web checkouts on this phone.
createRoot(document.getElementById('root')!).render(
  <LanguageProvider><PhotoDropPage /></LanguageProvider>,
)

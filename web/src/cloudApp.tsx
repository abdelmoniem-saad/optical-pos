import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { cloudPersistence, queryClient, reconcileCheckoutJournal } from './lib/queryClient'
import { CheckoutJournalBanner } from './components/CheckoutJournalBanner'
import { AuthProvider } from './lib/auth'
import { LanguageProvider } from './i18n/LanguageContext'
import { AppRouter } from './routes/AppRouter'
import { OfflineBanner } from './components/OfflineBanner'
import { SchemaBanner } from './components/SchemaBanner'
import { FeedbackProvider } from './components/Feedback'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageProvider>
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={cloudPersistence}
        onSuccess={() => {
          // A checkout the journal saw queued that the restored cache no longer
          // holds was discarded with it: say so (CheckoutJournalBanner).
          reconcileCheckoutJournal()
          // Resume any writes that were queued while offline once the cache restores.
          queryClient.resumePausedMutations()
        }}
      >
        <AuthProvider>
          <FeedbackProvider>
            <OfflineBanner />
            <CheckoutJournalBanner />
            <SchemaBanner />
            <AppRouter />
          </FeedbackProvider>
        </AuthProvider>
      </PersistQueryClientProvider>
    </LanguageProvider>
  </StrictMode>,
)

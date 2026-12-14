/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/types_billing.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
// In-thread billing notices and the out-of-credits overlay.
export interface BillingTranslations {
  freePlanLimit: {
    title: string
    body: (time: string | null) => string
    status: (time: string | null) => string
    viewPlans: string
    sendWhenResets: string
    sendsAt: (time: string) => string
    welcomeBack: string
    sendPrompt: string
  }
  billingBlock: {
    titleNous: string
    titleProvider: (provider: string) => string
    fallbackMessage: string
    openBilling: string
    addCredits: string
    dismiss: string
  }
}

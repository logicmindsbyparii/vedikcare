import { create } from 'zustand'

/**
 * The signed-in customer (server/customer-auth.ts keeps the session in an HttpOnly cookie; this is
 * only what the page shows). Signing in is optional: anyone can add to the cart and check out as a
 * guest. Signed in, checkout uses that email and /track lists their orders.
 */
type AccountState = {
  /** undefined = not asked the server yet, null = not signed in */
  email: string | null | undefined
  loginOpen: boolean
  load: () => Promise<void>
  /** Show the sign-in window (the customer asked to sign in). */
  openLogin: () => void
  signedIn: (email: string) => void
  closeLogin: () => void
  signOut: () => Promise<void>
}

let loading: Promise<void> | null = null

export const useAccount = create<AccountState>()((set, get) => {
  return {
    email: undefined,
    loginOpen: false,
    load: () =>
      (loading ??= fetch('/api/account')
        .then(async (r) => (r.ok ? ((await r.json()) as { email: string | null }).email : null))
        .catch(() => null)
        .then((email) => {
          if (get().email === undefined) set({ email })
        })),
    openLogin: () => set({ loginOpen: true }),
    signedIn: (email) => set({ email, loginOpen: false }),
    closeLogin: () => set({ loginOpen: false }),
    signOut: async () => {
      await fetch('/api/account', { method: 'DELETE' })
      set({ email: null })
    },
  }
})

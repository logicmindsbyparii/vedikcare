import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router'
import { site } from '../../content/site'
import { META_PIXEL_ID } from '../../lib/features'
import { isTrackedPath, trackPage, useAdCookies } from '../../lib/metaPixel'
import { selectCount, useCart } from '../../store/cart'
import { Button } from '../ui/Button'

/** Sends the page events and asks about ad cookies. Renders nothing while no Pixel ID is set. */
export function MetaPixel() {
  return META_PIXEL_ID ? <Pixel /> : null
}

function Pixel() {
  const { pathname } = useLocation()
  const { choice, asking, choose } = useAdCookies()
  const last = useRef('')

  useEffect(() => {
    // Once per page: React StrictMode runs effects twice in development, and "No thanks" → "Allow"
    // again on the same page must not count the page twice.
    if (choice !== 'yes' || last.current === pathname) return
    last.current = pathname
    trackPage(pathname, selectCount(useCart.getState()))
  }, [pathname, choice])

  // First visit: ask on the shop pages, but never in the middle of checkout.
  const show = asking || (choice === null && isTrackedPath(pathname) && !pathname.startsWith('/checkout'))
  if (!show) return null

  return (
    <section
      aria-label="Ad cookies"
      className="fixed inset-x-2 bottom-[calc(8px+var(--buy-bar,0px))] z-50 rounded-[18px] border border-gold/35 bg-card px-3.5 py-3 text-ink shadow-[0_18px_48px_rgba(43,20,11,.28)] sm:left-5 sm:right-auto sm:bottom-5 sm:w-[400px] sm:rounded-[22px] sm:p-5"
    >
      {/* Phones: kept small, so the product, its price and the buy button stay in view. */}
      <p className="m-0 text-[12.5px] font-medium leading-[1.45] text-body sm:text-[14px] sm:leading-[1.55]">
        May we use Meta (Facebook and Instagram) cookies to see which ads work and show you our ads? The shop works the same either way.{' '}
        <Link to={site.policies.privacy} className="font-bold text-brown underline underline-offset-2">
          Privacy notice
        </Link>
      </p>
      <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:mt-4">
        <Button size="sm" variant="secondary" className="max-sm:!py-[7px]" onClick={() => choose('no')}>
          No thanks
        </Button>
        <Button size="sm" className="max-sm:!py-[9px]" onClick={() => choose('yes')}>
          Allow
        </Button>
      </div>
    </section>
  )
}

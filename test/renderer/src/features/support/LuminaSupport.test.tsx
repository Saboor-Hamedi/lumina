import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import {
  LuminaSupportButton as DonateButton,
  LuminaSupportModal as DonateModal,
  DONATE_MIN_AMOUNT,
  DONATE_MAX_AMOUNT,
  buildPayPalUrl,
  buildBuyMeACoffeeUrl,
  buildSaweriaUrl,
  clampDonateAmount,
  generateQrMatrix
} from '../../../../../src/renderer/src/features/support'

describe('Donate feature', () => {
  const openExternalMock = vi.fn().mockResolvedValue(undefined)

  beforeEach(() => {
    vi.clearAllMocks()
    ;(window as any).api = {
      ...(window as any).api,
      openExternal: openExternalMock
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('donateConfig helpers', () => {
    it('clamps amounts between $2 and $100', () => {
      expect(clampDonateAmount(1)).toBe(DONATE_MIN_AMOUNT)
      expect(clampDonateAmount(2)).toBe(2)
      expect(clampDonateAmount(5)).toBe(5)
      expect(clampDonateAmount(37.4)).toBe(37)
      expect(clampDonateAmount(100)).toBe(100)
      expect(clampDonateAmount(250)).toBe(DONATE_MAX_AMOUNT)
      expect(clampDonateAmount(Number.NaN)).toBe(10)
    })

    it('builds valid PayPal, Buy Me a Coffee, and Saweria URLs', () => {
      expect(buildPayPalUrl(15)).toBe('https://paypal.me/saboor10/15USD')
      expect(buildPayPalUrl(2)).toBe('https://paypal.me/saboor10/2USD')
      expect(buildPayPalUrl(1)).toBe('https://paypal.me/saboor10/2USD')
      expect(buildPayPalUrl(500)).toBe('https://paypal.me/saboor10/100USD')
      expect(buildBuyMeACoffeeUrl()).toBe('https://buymeacoffee.com/saboorhamedi')
      expect(buildSaweriaUrl()).toBe('https://saweria.co/saboorhamedi')
    })
  })

  describe('DonateButton & DonateModal', () => {
    it('opens the borderless donate modal when clicking the status bar Donate button', () => {
      render(<DonateButton />)

      expect(screen.queryByText('Support Brinsharp')).not.toBeInTheDocument()

      fireEvent.click(screen.getByTestId('status-bar-donate-btn'))
      expect(screen.getByText('Support Brinsharp')).toBeInTheDocument()
      expect(screen.getByTestId('donate-paypal-btn')).toBeInTheDocument()
      expect(screen.getByTestId('donate-bmc-btn')).toBeInTheDocument()
    })

    it('lets users pick presets or enter custom amounts between $2 and $100', () => {
      render(<DonateModal isOpen={true} onClose={vi.fn()} />)

      // Click $2 minimum preset
      fireEvent.click(screen.getByTestId('donate-preset-2'))
      expect(screen.getByTestId('donate-paypal-btn')).toHaveTextContent('Donate $2 via PayPal')

      // Click $25 preset
      fireEvent.click(screen.getByTestId('donate-preset-25'))
      expect(screen.getByTestId('donate-paypal-btn')).toHaveTextContent('Donate $25 via PayPal')

      // Type custom amount $42
      const input = screen.getByTestId('donate-custom-input') as HTMLInputElement
      fireEvent.change(input, { target: { value: '42' } })
      expect(screen.getByTestId('donate-paypal-btn')).toHaveTextContent('Donate $42 via PayPal')

      // Below minimum shows hint and clamps to $2 on blur
      fireEvent.change(input, { target: { value: '1' } })
      expect(screen.getByTestId('donate-validation-hint')).toHaveTextContent('Minimum donation is $2')
      fireEvent.blur(input)
      expect(input.value).toBe('2')

      // Above maximum shows hint and clamps to $100 on blur
      fireEvent.change(input, { target: { value: '150' } })
      expect(screen.getByTestId('donate-validation-hint')).toHaveTextContent('Maximum donation is $100')
      fireEvent.blur(input)
      expect(input.value).toBe('100')
    })

    it('opens PayPal with the selected USD amount and shows thank-you confirmation', async () => {
      render(<DonateModal isOpen={true} onClose={vi.fn()} />)

      fireEvent.click(screen.getByTestId('donate-preset-50'))
      fireEvent.click(screen.getByTestId('donate-paypal-btn'))

      expect(openExternalMock).toHaveBeenCalledWith('https://paypal.me/saboor10/50USD')
      expect(await screen.findByTestId('donate-thank-you')).toHaveTextContent(/PayPal/i)
    })

    it('opens Buy Me a Coffee and Saweria when clicked and shows thank-you confirmation', async () => {
      render(<DonateModal isOpen={true} onClose={vi.fn()} />)

      fireEvent.click(screen.getByTestId('donate-bmc-btn'))

      expect(openExternalMock).toHaveBeenCalledWith('https://buymeacoffee.com/saboorhamedi')
      expect(await screen.findByTestId('donate-thank-you')).toHaveTextContent(/Buy Me a Coffee/i)

      fireEvent.click(screen.getByTestId('donate-saweria-btn'))

      expect(openExternalMock).toHaveBeenCalledWith('https://saweria.co/saboorhamedi')
      expect(await screen.findByTestId('donate-thank-you')).toHaveTextContent(/Saweria \(QRIS\)/i)
    })

    it('closes when clicking the close button', () => {
      const onClose = vi.fn()
      render(<DonateModal isOpen={true} onClose={onClose} />)

      fireEvent.click(screen.getByTestId('donate-close-btn'))
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('copies PayPal, Buy Me a Coffee, and Saweria links to clipboard', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText },
        configurable: true
      })

      render(<DonateModal isOpen={true} onClose={vi.fn()} />)
      fireEvent.click(screen.getByTestId('donate-preset-25'))
      fireEvent.click(screen.getByTestId('donate-copy-paypal'))

      expect(writeText).toHaveBeenCalledWith('https://paypal.me/saboor10/25USD')
      await waitFor(() => {
        expect(screen.getByTestId('donate-copied-status')).toHaveTextContent(/PayPal \(\$25\)/)
      })

      fireEvent.click(screen.getByTestId('donate-copy-bmc'))
      expect(writeText).toHaveBeenCalledWith('https://buymeacoffee.com/saboorhamedi')
      await waitFor(() => {
        expect(screen.getByTestId('donate-copied-status')).toHaveTextContent(/Buy Me a Coffee/)
      })

      fireEvent.click(screen.getByTestId('donate-copy-saweria'))
      expect(writeText).toHaveBeenCalledWith('https://saweria.co/saboorhamedi')
      await waitFor(() => {
        expect(screen.getByTestId('donate-copied-status')).toHaveTextContent(/Saweria \(QRIS\)/)
      })
    })

    it('renders the QR code prominently at the top and switches between PayPal, Buy Me a Coffee, and Saweria', () => {
      render(<DonateModal isOpen={true} onClose={vi.fn()} />)

      expect(screen.getByTestId('donate-qr-panel')).toBeInTheDocument()
      expect(screen.getByTestId('donate-qr-url')).toHaveTextContent('paypal.me/saboor10/10USD')

      fireEvent.click(screen.getByTestId('donate-preset-50'))
      expect(screen.getByTestId('donate-qr-url')).toHaveTextContent('paypal.me/saboor10/50USD')

      fireEvent.click(screen.getByTestId('donate-qr-tab-bmc'))
      expect(screen.getByTestId('donate-qr-url')).toHaveTextContent('buymeacoffee.com/saboorhamedi')

      fireEvent.click(screen.getByTestId('donate-qr-tab-saweria'))
      expect(screen.getByTestId('donate-qr-url')).toHaveTextContent('saweria.co/saboorhamedi')
    })

    it('switches cleanly between Subscription (with progress bar & percent) and Donate tabs', () => {
      render(<DonateModal isOpen={true} onClose={vi.fn()} />)

      expect(screen.getByTestId('donate-qr-panel')).toBeInTheDocument()

      fireEvent.click(screen.getByTestId('support-tab-subscription'))
      expect(screen.getByTestId('support-subscription-panel')).toBeInTheDocument()
      expect(screen.getByRole('progressbar')).toBeInTheDocument()
      expect(screen.getByTestId('sub-percent-remaining')).toBeInTheDocument()
      expect(screen.getByTestId('sub-upgrade-browser-btn')).toBeInTheDocument()
      expect(screen.getByTestId('sub-upgrade-qr-btn')).toBeInTheDocument()

      fireEvent.click(screen.getByTestId('support-tab-donate'))
      expect(screen.getByTestId('donate-qr-panel')).toBeInTheDocument()
    })
  })

  describe('generateQrMatrix', () => {
    it('generates a valid Version 3-M (29x29) QR matrix with finder and timing patterns', () => {
      const qr = generateQrMatrix('https://paypal.me/saboor10/25USD')
      expect(qr.size).toBe(29)
      expect(qr.modules).toHaveLength(29)
      // Top-left finder corners & center
      expect(qr.modules[0][0]).toBe(true)
      expect(qr.modules[0][6]).toBe(true)
      expect(qr.modules[3][3]).toBe(true)
      expect(qr.modules[1][1]).toBe(false)
      // Separator around top-left finder
      expect(qr.modules[7][0]).toBe(false)
      // Dark module at (size - 8, 8)
      expect(qr.modules[21][8]).toBe(true)
      // Timing pattern
      expect(qr.modules[6][8]).toBe(true)
      expect(qr.modules[6][9]).toBe(false)
    })
  })
})

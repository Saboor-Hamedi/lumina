import { describe, it, expect, vi, beforeEach } from 'vitest'
import React from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { LuminaEmailBadge } from '../../../../../src/renderer/src/features/AI/components/LuminaEmailBadge'
import { parseMessageBlocks } from '../../../../../src/renderer/src/features/AI/services/chatMarkdownParser'
import * as gmailClient from '../../../../../src/renderer/src/core/gmailClient'

vi.mock('../../../../../src/renderer/src/core/gmailClient', () => ({
  sendEmail: vi.fn()
}))

vi.mock('../../../../../src/renderer/src/core/hooks/useCurrentUser', () => ({
  useCurrentUser: vi.fn(() => ({
    user: { email: 'me@gmail.com', name: 'Saboor' },
    isLoggedIn: true
  }))
}))

vi.mock('../../../../../src/renderer/src/core/ai/memory/luminaMemory', () => ({
  luminaMemory: {
    getMemory: vi.fn().mockResolvedValue({
      facts: [{ key: 'contact_email_sarah', fact: 'Contact email for Sarah: sarah@acme.com' }]
    }),
    saveFact: vi.fn().mockResolvedValue(true)
  }
}))

describe('LuminaEmailBadge & <lumina-email> parser', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('parses <lumina-email> blocks into email message blocks', () => {
    const raw = `Here is your draft:\n<lumina-email>\n{"to":"sarah@acme.com","subject":"Proposal","body":"Hi Sarah"}\n</lumina-email>`
    const blocks = parseMessageBlocks(raw)
    const emailBlock = blocks.find((b) => b.type === 'email')
    expect(emailBlock).toBeDefined()
    expect(JSON.parse(emailBlock!.content).to).toBe('sarah@acme.com')
  })

  it('renders borderless card, opens editable modal on click, and sends via gmailClient', async () => {
    vi.mocked(gmailClient.sendEmail).mockResolvedValue({ id: 'msg-1' })

    const payload = JSON.stringify({
      to: 'sarah@acme.com',
      recipientName: 'Sarah',
      subject: 'Project Update',
      body: 'Hello Sarah, here is the update.'
    })

    render(<LuminaEmailBadge content={payload} />)

    expect(screen.getByText('Project Update')).toBeInTheDocument()
    expect(screen.getByText(/sarah@acme\.com/)).toBeInTheDocument()

    // Click card to open borderless editable modal
    fireEvent.click(screen.getByRole('button', { name: /Open email draft/i }))

    const subjectInput = screen.getByDisplayValue('Project Update')
    fireEvent.change(subjectInput, { target: { value: 'Final Project Update' } })

    const sendButtons = screen.getAllByRole('button', { name: /Send email/i })
    fireEvent.click(sendButtons[sendButtons.length - 1])

    await waitFor(() => {
      expect(gmailClient.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'sarah@acme.com',
          subject: 'Final Project Update'
        })
      )
    })
  })
})

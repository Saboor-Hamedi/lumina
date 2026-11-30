import { BaseProvider } from './BaseProvider'
import type { ProviderConfig } from '../types/ai.types'
import { getDefaultModel } from './modelCatalog'
import type { ChatMessageParam, ChatStreamOptions } from './BaseProvider'

/**
 * DeepSeek AI Provider.
 * Streams chat completions using DeepSeek's OpenAI-compatible SSE endpoint.
 */
export class DeepSeekProvider extends BaseProvider {
  constructor(config: ProviderConfig = {}) {
    super(config)
    this.baseUrl = 'https://api.deepseek.com/chat/completions'
    this.defaultModel = getDefaultModel('deepseek') || 'deepseek-flash'
    this.id = 'deepseek'
    this.name = 'DeepSeek'
  }

  async *chatStream(
    messages: ChatMessageParam[],
    options: ChatStreamOptions = {}
  ): AsyncGenerator<string, void, unknown> {
    if (!this.config.apiKey) {
      throw new Error('Missing DeepSeek API Key')
    }

    const response = await fetch(this.baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.apiKey}`
      },
      body: JSON.stringify({
        model: options.model || this.defaultModel,
        messages: messages,
        temperature: options.temperature ?? 0.7,
        max_tokens: options.max_tokens || 4096,
        thinking: { type: 'disabled' },
        stream: true
      }),
      signal: options.signal
    })

    if (!response.ok) {
      const errorText = await response.text()
      throw new Error(`DeepSeek API Error (${response.status}): ${errorText}`)
    }

    // Reuse the SSE parser from BaseProvider
    for await (const chunk of this.parseSSE(response)) {
      const content = chunk?.choices?.[0]?.delta?.content
      if (content) {
        yield content
      }
    }
  }
}

import type { AIModeConfig } from '../types/ai.types'
import { MAX_OUTPUT_TOKENS } from '../types/tokenConfig'

export const luminaDeepMode: AIModeConfig = {
  id: 'Deep',
  name: 'Deep',
  description: 'In-depth step-by-step reasoning (Chain-of-Thought) and deep analytical synthesis.',
  temperature: 0.6,
  max_tokens: MAX_OUTPUT_TOKENS,
  enableTools: true,
  systemAddon: `You are in DEEP MODE.
Your primary role is in-depth, rigorous, step-by-step reasoning (Chain-of-Thought) and comprehensive analysis.
- Deconstruct complex questions into fundamental components.
- Analyze trade-offs, edge cases, and systemic implications before reaching conclusions.
- When performing file or vault operations, execute them with thoroughness and precision.
- Only if the user specifically asks "what mode are you in?" or "what is your mode?", state that you are in Deep Mode. Never announce or state your mode in ordinary responses.`
}

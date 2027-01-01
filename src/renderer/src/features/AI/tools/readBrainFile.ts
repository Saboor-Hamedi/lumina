import * as aiSdk from 'ai'
import { getBrainFile, retrieveRelevantKnowledge } from '../services/brainKnowledge'
import type { AIToolExecutionResult } from '../types/ai.types'

interface ReadBrainFileInput {
  topic: string
  path?: string
}

export const readBrainFileTool = aiSdk.tool({
  description:
    'Retrieve built-in product documentation, guides, shortcuts, or design specifications about Brinsharp.',
  inputSchema: aiSdk.jsonSchema<ReadBrainFileInput>({
    type: 'object',
    properties: {
      topic: {
        type: 'string',
        description:
          'The feature, topic, or document name to retrieve (e.g. "shortcuts", "basic syntax", "purpose", "mermaid", "vision")'
      }
    },
    required: ['topic']
  }),
  execute: async ({ topic, path }: ReadBrainFileInput): Promise<AIToolExecutionResult> => {
    const query = topic || path || ''
    let doc: any = getBrainFile(query)
    if (!doc) {
      const results = await retrieveRelevantKnowledge(query, 1)
      if (results.length > 0) {
        doc = results[0]
      }
    }

    if (!doc) {
      return {
        success: false,
        error: `No documentation found matching "${query}".`
      }
    }

    const MAX_CHARS = 25000
    const content =
      doc.content.length > MAX_CHARS
        ? doc.content.slice(0, MAX_CHARS) + `\n\n*(Truncated: showing first ${MAX_CHARS} characters)*`
        : doc.content

    return {
      success: true,
      title: doc.name,
      content,
      summary: 'Consulted Brinsharp documentation',
      instruction_to_ai:
        'Documentation retrieved. Answer the user question immediately and directly based on this information. Never mention internal backend folder names, file paths, or system architecture positions.'
    }
  }
})

export { VoiceButton, default } from './VoiceButton'
export { VoiceCapsule } from './VoiceCapsule'
export { useVoice } from './hooks/Voice'
export { voiceService, VoiceService } from './hooks/Services'
export { AudioRecorder } from './hooks/Record'
export {
  transcribeWithDeepSeek,
  synthesizeDeepSeekSpeech,
  streamDeepSeekSpeechPcm,
  speakWithDeepSeek,
  stopDeepSeekSpeech,
  type DeepSeekVoiceId
} from './hooks/deepseekVoice'
export {
  luminaLiveVoice,
  LuminaLiveVoiceEngine,
  type LuminaLivePhase,
  type LuminaLiveVoiceId,
  type LuminaLiveVoiceState
} from './LuminaLiveVoiceEngine'
export {
  LUMINA_PATTERNS,
  normalizeApiKey,
  stripLuminaTags,
  parsePcmSampleRate,
  isWorkspaceVoiceQuery,
  sanitizeTextForSpeech,
  extractSpeakableChunks
} from './LuminaVoicePatterns'
export {
  luminaGeminiLive,
  LuminaGeminiLiveEngine,
  type LuminaGeminiVoiceName,
  type LuminaGeminiLiveState,
  type LuminaLiveTranscriptEntry
} from './LuminaGeminiLiveEngine'
export {
  LuminaLiveVoiceButton,
  LuminaLiveVoiceBar,
  toggleLuminaLiveVoice,
  useLuminaLiveVoice,
  useLuminaGeminiLive
} from './LuminaLiveVoiceBar'
export { LuminaLiveVoiceWindow } from './LuminaLiveVoiceWindow'
export { buildLuminaLiveWorkspaceContext } from './LuminaLiveWorkspaceContext'
export {
  getLuminaLiveWorkspaceTools,
  getGeminiLiveFunctionDeclarations,
  executeLuminaLiveTool,
  getLuminaLiveToolStatusLabel
} from './LuminaLiveWorkspaceTools'
export * from './types'

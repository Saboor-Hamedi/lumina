import { resolve } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { visualizer } from 'rollup-plugin-visualizer'

export default defineConfig(({ mode }) => ({
  root: resolve('src/renderer'),
  envDir: resolve('.'),
  envPrefix: ['VITE_', 'MAX_TOKEN'],
  base: './',
  worker: {
    format: 'es'
  },
  resolve: {
    extensions: ['.ts', '.tsx', '.mjs', '.js', '.jsx', '.json'],
    alias: {
      '@renderer': resolve('src/renderer/src')
    }
  },
  plugins: [
    react(),
    mode === 'analyze' &&
      visualizer({
        filename: 'stats-renderer.html',
        open: true
      })
  ],
  css: {
    postcss: resolve('postcss.config.js')
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'zustand',
      'lucide-react',
      'react-markdown',
      'remark-gfm',
      'fuse.js',
      'dexie',
      'zod',
      'ai',
      '@ai-sdk/deepseek',
      'highlight.js',
      'katex',
      'codemirror',
      '@codemirror/view',
      '@codemirror/state',
      '@codemirror/commands',
      '@codemirror/language',
      '@codemirror/lang-markdown',
      '@codemirror/language-data',
      '@codemirror/autocomplete',
      '@codemirror/search',
      '@codemirror/theme-one-dark',
      '@lezer/highlight',
      '@atomic-editor/editor',
      '@dnd-kit/core',
      '@dnd-kit/sortable',
      '@dnd-kit/utilities',
      '@dnd-kit/modifiers',
      '@tauri-apps/api/core',
      '@tauri-apps/api/window',
      '@tauri-apps/api/event'
    ]
  },
  server: {
    port: 5173,
    strictPort: true,
    hmr: {
      overlay: false
    },
    proxy: {
      '/api/pro': {
        target: 'https://share.luminatabula.com',
        changeOrigin: true,
        secure: true
      }
    }
  },
  build: {
    outDir: resolve('out/renderer'),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          // Normalize Windows backslashes so chunk matching is consistent across platforms
          const normId = id.replace(/\\/g, '/')
          // Shared leaf utilities used by both mermaid and force-graph must live in their own
          // chunks so vendor-mermaid and vendor-graph never form a circular chunk import.
          if (normId.includes('node_modules/lodash') || normId.includes('node_modules/lodash-es')) {
            return 'vendor-lodash'
          }
          if (normId.includes('node_modules/d3-') || normId.includes('node_modules/d3/') || normId.includes('node_modules/internmap') || normId.includes('node_modules/delaunator') || normId.includes('node_modules/robust-predicates')) {
            return 'vendor-d3'
          }
          if (normId.includes('node_modules/mermaid') || normId.includes('node_modules/@mermaid-js') || normId.includes('node_modules/cytoscape') || normId.includes('node_modules/dagre') || normId.includes('node_modules/elkjs')) {
            return 'vendor-mermaid'
          }
          if (normId.includes('node_modules/react-force-graph') || normId.includes('node_modules/three') || normId.includes('node_modules/force-graph') || normId.includes('node_modules/kapsule') || normId.includes('node_modules/ngraph')) {
            return 'vendor-graph'
          }
          if (normId.includes('node_modules/@codemirror') || normId.includes('node_modules/codemirror') || normId.includes('node_modules/@lezer') || normId.includes('node_modules/@atomic-editor')) {
            return 'vendor-codemirror'
          }
          if (normId.includes('node_modules/katex')) {
            return 'vendor-katex'
          }
          if (normId.includes('node_modules/highlight.js')) {
            return 'vendor-highlight'
          }
          if (normId.includes('node_modules/@xterm')) {
            return 'vendor-xterm'
          }
          if (normId.includes('node_modules/@xenova/transformers') || normId.includes('node_modules/onnxruntime')) {
            return 'vendor-ai-wasm'
          }
          if (normId.includes('node_modules/react-dom') || normId.includes('node_modules/react/') || normId.includes('node_modules/react-router')) {
            return 'vendor-react'
          }
          if (normId.includes('node_modules/marked') || normId.includes('node_modules/react-markdown') || normId.includes('node_modules/remark') || normId.includes('node_modules/unified') || normId.includes('node_modules/micromark')) {
            return 'vendor-markdown'
          }
          if (normId.includes('node_modules/@dnd-kit')) {
            return 'vendor-dnd'
          }
          if (normId.includes('node_modules/lucide-react')) {
            return 'vendor-icons'
          }
          return undefined
        }
      }
    }
  }
}))

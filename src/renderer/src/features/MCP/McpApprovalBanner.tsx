import React from 'react'
import { Plug, ShieldAlert } from 'lucide-react'
import { useMcpStore } from './mcpStore'
import './css/mcp.css'

/**
 * Compact inline approval prompt shown in Lumina AI chat when a connected
 * external MCP server tool requests a mutating or destructive action.
 */
export const McpApprovalBanner: React.FC = () => {
  const pending = useMcpStore((s) => s.pendingApproval)
  const queueLength = useMcpStore((s) => s.approvalQueue.length)
  const resolveApproval = useMcpStore((s) => s.resolveApproval)

  if (!pending) return null

  return (
    <div
      className={`mcp-approval-banner ${pending.destructive ? 'destructive' : ''}`}
      role="alertdialog"
      aria-label="MCP Tool Approval"
    >
      <div className="mcp-approval-head">
        {pending.destructive ? <ShieldAlert size={14} /> : <Plug size={14} />}
        <div className="mcp-approval-title">
          <strong>{pending.serverName}</strong> wants to run <code>{pending.toolName}</code>
          {queueLength > 1 && <span className="mcp-tag" style={{ marginLeft: '6px' }}>1 of {queueLength}</span>}
        </div>
      </div>
      {pending.argsPreview && pending.argsPreview !== '{}' && (
        <pre className="mcp-approval-args">{pending.argsPreview}</pre>
      )}
      <div className="mcp-approval-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => resolveApproval('allow')}
        >
          Allow once
        </button>
        {!pending.destructive && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => resolveApproval('always')}
          >
            Trust {pending.serverName}
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => resolveApproval('deny')}
        >
          Deny
        </button>
      </div>
    </div>
  )
}

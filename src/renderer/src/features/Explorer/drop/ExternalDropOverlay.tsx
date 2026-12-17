import React from 'react'
import { Ban, FolderDown } from 'lucide-react'
import './css/externaldropOverlay.css'

export interface ExternalDropOverlayProps {
  targetName?: string
  label?: string
  count?: number
  blocked?: boolean
  icon?: React.ComponentType<{ size?: number; className?: string }>
}

const ExternalDropOverlay: React.FC<ExternalDropOverlayProps> = ({
  targetName = 'Vault',
  label,
  count,
  blocked = false,
  icon: Icon = FolderDown
}) => {
  const DisplayIcon = blocked ? Ban : Icon
  return (
    <div className={`external-drop-overlay${blocked ? ' is-blocked' : ''}`}>
      <div className="external-drop-pill">
        <DisplayIcon size={14} className="external-drop-icon" />
        <span className="external-drop-text">{label || `Drop into ${targetName}`}</span>
        {!blocked && count && count > 1 ? <span className="external-drop-badge">{count}</span> : null}
      </div>
    </div>
  )
}

export default React.memo(ExternalDropOverlay)

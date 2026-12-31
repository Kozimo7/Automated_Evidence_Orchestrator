/**
 * Unified crisp SVG icon system for Signal Timetable.
 * Consistent 24x24 viewBox, 1.75px stroke, geometric square/butt precision.
 */

function Svg({ size = 16, className = '', children }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={className}
      style={{ flexShrink: 0 }}
    >
      {children}
    </svg>
  );
}

export function IconOverview({ size = 16 }) {
  return (
    <Svg size={size}>
      <rect x="3" y="3" width="8" height="8" />
      <rect x="13" y="3" width="8" height="5" />
      <rect x="13" y="10" width="8" height="11" />
      <rect x="3" y="13" width="8" height="8" />
    </Svg>
  );
}

export function IconVault({ size = 16 }) {
  return (
    <Svg size={size}>
      <path d="M3 5h7l2 2h9v12H3V5z" />
      <line x1="3" y1="11" x2="21" y2="11" />
    </Svg>
  );
}

export function IconOrchestrator({ size = 16 }) {
  return (
    <Svg size={size}>
      <circle cx="12" cy="12" r="3" />
      <circle cx="5" cy="6" r="2" />
      <circle cx="19" cy="6" r="2" />
      <circle cx="6" cy="19" r="2" />
      <circle cx="19" cy="18" r="2" />
      <line x1="9.6" y1="10.2" x2="6.6" y2="7.4" />
      <line x1="14.4" y1="10.2" x2="17.4" y2="7.4" />
      <line x1="10" y1="14.2" x2="7.4" y2="17.4" />
      <line x1="14.4" y1="13.8" x2="17.3" y2="16.6" />
    </Svg>
  );
}

export function IconQueue({ size = 16 }) {
  return (
    <Svg size={size}>
      <polyline points="3 12 7 12 10 5 14 19 17 12 21 12" />
    </Svg>
  );
}

export function IconAdmin({ size = 16 }) {
  return (
    <Svg size={size}>
      <rect x="3" y="4" width="18" height="6" />
      <rect x="3" y="14" width="18" height="6" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
      <line x1="7" y1="17" x2="7.01" y2="17" />
      <line x1="11" y1="7" x2="17" y2="7" />
      <line x1="11" y1="17" x2="17" y2="17" />
    </Svg>
  );
}

export function IconUpload({ size = 16 }) {
  return (
    <Svg size={size}>
      <path d="M12 16V4" />
      <polyline points="7 9 12 4 17 9" />
      <path d="M4 17v3h16v-3" />
    </Svg>
  );
}

export function IconDownload({ size = 16 }) {
  return (
    <Svg size={size}>
      <path d="M12 4v12" />
      <polyline points="7 11 12 16 17 11" />
      <path d="M4 17v3h16v-3" />
    </Svg>
  );
}

export function IconSearch({ size = 16 }) {
  return (
    <Svg size={size}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <line x1="15.5" y1="15.5" x2="21" y2="21" />
    </Svg>
  );
}

export function IconSun({ size = 16 }) {
  return (
    <Svg size={size}>
      <circle cx="12" cy="12" r="4" />
      <line x1="12" y1="2" x2="12" y2="5" />
      <line x1="12" y1="19" x2="12" y2="22" />
      <line x1="2" y1="12" x2="5" y2="12" />
      <line x1="19" y1="12" x2="22" y2="12" />
      <line x1="4.9" y1="4.9" x2="7.1" y2="7.1" />
      <line x1="16.9" y1="16.9" x2="19.1" y2="19.1" />
      <line x1="19.1" y1="4.9" x2="16.9" y2="7.1" />
      <line x1="7.1" y1="16.9" x2="4.9" y2="19.1" />
    </Svg>
  );
}

export function IconMoon({ size = 16 }) {
  return (
    <Svg size={size}>
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
    </Svg>
  );
}

export function IconRefresh({ size = 16 }) {
  return (
    <Svg size={size}>
      <path d="M20 11a8 8 0 1 0 2 5.3" />
      <polyline points="20 4 20 11 13 11" />
    </Svg>
  );
}

export function IconCopy({ size = 15 }) {
  return (
    <Svg size={size}>
      <rect x="9" y="9" width="11" height="11" />
      <path d="M5 15H4V4h11v1" />
    </Svg>
  );
}

export function IconCheck({ size = 15 }) {
  return (
    <Svg size={size}>
      <polyline points="4 12 9 17 20 6" />
    </Svg>
  );
}

export function IconTrash({ size = 15 }) {
  return (
    <Svg size={size}>
      <polyline points="4 7 20 7" />
      <path d="M9 7V4h6v3" />
      <path d="M6 7l1 13h10l1-13" />
    </Svg>
  );
}

export function IconArrowLeft({ size = 16 }) {
  return (
    <Svg size={size}>
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="11 6 5 12 11 18" />
    </Svg>
  );
}

export function IconArrowRight({ size = 16 }) {
  return (
    <Svg size={size}>
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="13 6 19 12 13 18" />
    </Svg>
  );
}

export function IconTable({ size = 16 }) {
  return (
    <Svg size={size}>
      <rect x="3" y="4" width="18" height="16" />
      <line x1="3" y1="10" x2="21" y2="10" />
      <line x1="3" y1="15" x2="21" y2="15" />
      <line x1="9" y1="10" x2="9" y2="20" />
    </Svg>
  );
}

export function IconGrid({ size = 16 }) {
  return (
    <Svg size={size}>
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
    </Svg>
  );
}

export function IconClose({ size = 16 }) {
  return (
    <Svg size={size}>
      <line x1="6" y1="6" x2="18" y2="18" />
      <line x1="18" y1="6" x2="6" y2="18" />
    </Svg>
  );
}

export function IconMenu({ size = 18 }) {
  return (
    <Svg size={size}>
      <line x1="3" y1="6" x2="21" y2="6" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <line x1="3" y1="18" x2="21" y2="18" />
    </Svg>
  );
}

export function IconAlert({ size = 16 }) {
  return (
    <Svg size={size}>
      <polygon points="12 3 22 20 2 20" />
      <line x1="12" y1="10" x2="12" y2="14" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </Svg>
  );
}

export function IconZoomIn({ size = 15 }) {
  return (
    <Svg size={size}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <line x1="15.5" y1="15.5" x2="21" y2="21" />
      <line x1="10.5" y1="7.5" x2="10.5" y2="13.5" />
      <line x1="7.5" y1="10.5" x2="13.5" y2="10.5" />
    </Svg>
  );
}

export function IconZoomOut({ size = 15 }) {
  return (
    <Svg size={size}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <line x1="15.5" y1="15.5" x2="21" y2="21" />
      <line x1="7.5" y1="10.5" x2="13.5" y2="10.5" />
    </Svg>
  );
}

export function IconFit({ size = 15 }) {
  return (
    <Svg size={size}>
      <polyline points="4 9 4 4 9 4" />
      <polyline points="15 4 20 4 20 9" />
      <polyline points="20 15 20 20 15 20" />
      <polyline points="9 20 4 20 4 15" />
    </Svg>
  );
}

export function IconTerminal({ size = 16 }) {
  return (
    <Svg size={size}>
      <polyline points="4 8 9 12 4 16" />
      <line x1="11" y1="16" x2="20" y2="16" />
    </Svg>
  );
}

export function IconCpu({ size = 16 }) {
  return (
    <Svg size={size}>
      <rect x="6" y="6" width="12" height="12" />
      <rect x="10" y="10" width="4" height="4" />
      <line x1="9" y1="2" x2="9" y2="6" />
      <line x1="15" y1="2" x2="15" y2="6" />
      <line x1="9" y1="18" x2="9" y2="22" />
      <line x1="15" y1="18" x2="15" y2="22" />
      <line x1="2" y1="9" x2="6" y2="9" />
      <line x1="2" y1="15" x2="6" y2="15" />
      <line x1="18" y1="9" x2="22" y2="9" />
      <line x1="18" y1="15" x2="22" y2="15" />
    </Svg>
  );
}

export function IconExternalLink({ size = 14 }) {
  return (
    <Svg size={size}>
      <path d="M14 4h6v6" />
      <line x1="10" y1="14" x2="20" y2="4" />
      <path d="M19 14v6H4V5h6" />
    </Svg>
  );
}

export function IconPlug({ size = 16 }) {
  return (
    <Svg size={size}>
      <line x1="9" y1="3" x2="9" y2="8" />
      <line x1="15" y1="3" x2="15" y2="8" />
      <path d="M6 8h12v4a6 6 0 0 1-12 0V8z" />
      <line x1="12" y1="18" x2="12" y2="22" />
    </Svg>
  );
}

export function IconDossier({ size = 16 }) {
  return (
    <Svg size={size}>
      <rect x="4" y="3" width="16" height="18" />
      <line x1="8" y1="8" x2="16" y2="8" />
      <line x1="8" y1="12" x2="16" y2="12" />
      <line x1="8" y1="16" x2="13" y2="16" />
    </Svg>
  );
}

export function IconFolder({ size = 16 }) {
  return (
    <Svg size={size}>
      <path d="M3 5h6l2 2h10v12H3V5z" />
    </Svg>
  );
}

export function IconPlus({ size = 15 }) {
  return (
    <Svg size={size}>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </Svg>
  );
}

export function IconEdit({ size = 14 }) {
  return (
    <Svg size={size}>
      <path d="M14 4l6 6-11 11H3v-6L14 4z" />
    </Svg>
  );
}

export function IconPerson({ size = 15 }) {
  return (
    <Svg size={size}>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20v-1a7 7 0 0 1 14 0v1" />
    </Svg>
  );
}

export function IconOrg({ size = 15 }) {
  return (
    <Svg size={size}>
      <rect x="4" y="3" width="16" height="18" />
      <line x1="8" y1="7" x2="10" y2="7" />
      <line x1="14" y1="7" x2="16" y2="7" />
      <line x1="8" y1="11" x2="10" y2="11" />
      <line x1="14" y1="11" x2="16" y2="11" />
      <path d="M10 21v-5h4v5" />
    </Svg>
  );
}

export function IconLocation({ size = 15 }) {
  return (
    <Svg size={size}>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1 1 13 0c0 5.4-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.2" />
    </Svg>
  );
}

export function IconAsset({ size = 15 }) {
  return (
    <Svg size={size}>
      <polygon points="12 3 21 8 21 16 12 21 3 16 3 8 12 3" />
      <line x1="12" y1="12" x2="21" y2="8" />
      <line x1="12" y1="12" x2="3" y2="8" />
      <line x1="12" y1="12" x2="12" y2="21" />
    </Svg>
  );
}

export function IconClaim({ size = 15 }) {
  return (
    <Svg size={size}>
      <polygon points="12 3 21 19 3 19" />
      <line x1="12" y1="10" x2="12" y2="14" />
      <line x1="12" y1="16.8" x2="12.01" y2="16.8" />
    </Svg>
  );
}

export function IconChain({ size = 15 }) {
  return (
    <Svg size={size}>
      <circle cx="5" cy="12" r="2.5" />
      <circle cx="12" cy="12" r="2.5" />
      <circle cx="19" cy="12" r="2.5" />
      <line x1="7.5" y1="12" x2="9.5" y2="12" />
      <line x1="14.5" y1="12" x2="16.5" y2="12" />
    </Svg>
  );
}

export function IconQuote({ size = 15 }) {
  return (
    <Svg size={size}>
      <path d="M5 7h5v6H7l-2 4V7z" />
      <path d="M14 7h5v6h-3l-2 4V7z" />
    </Svg>
  );
}

export function FileTypeIcon({ type, size = 15 }) {
  switch (type) {
    case 'pdf':
    case 'document':
    case 'text':
      return (
        <Svg size={size}>
          <path d="M5 3h9l5 5v13H5V3z" />
          <polyline points="14 3 14 8 19 8" />
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="13" y2="17" />
        </Svg>
      );
    case 'spreadsheet':
      return (
        <Svg size={size}>
          <rect x="3" y="4" width="18" height="16" />
          <line x1="3" y1="10" x2="21" y2="10" />
          <line x1="9" y1="4" x2="9" y2="20" />
          <line x1="15" y1="4" x2="15" y2="20" />
        </Svg>
      );
    case 'photo':
      return (
        <Svg size={size}>
          <rect x="3" y="4" width="18" height="16" />
          <circle cx="8.5" cy="9" r="1.5" />
          <polyline points="4 18 10 12 14 16 17 13 20 17" />
        </Svg>
      );
    case 'audio':
      return (
        <Svg size={size}>
          <line x1="4" y1="10" x2="4" y2="14" />
          <line x1="8" y1="7" x2="8" y2="17" />
          <line x1="12" y1="4" x2="12" y2="20" />
          <line x1="16" y1="8" x2="16" y2="16" />
          <line x1="20" y1="10" x2="20" y2="14" />
        </Svg>
      );
    case 'video':
      return (
        <Svg size={size}>
          <rect x="3" y="5" width="18" height="14" />
          <polygon points="10 9 16 12 10 15" />
        </Svg>
      );
    case 'email':
      return (
        <Svg size={size}>
          <rect x="3" y="5" width="18" height="14" />
          <polyline points="3 7 12 13 21 7" />
        </Svg>
      );
    default:
      return (
        <Svg size={size}>
          <path d="M5 3h9l5 5v13H5V3z" />
          <polyline points="14 3 14 8 19 8" />
        </Svg>
      );
  }
}

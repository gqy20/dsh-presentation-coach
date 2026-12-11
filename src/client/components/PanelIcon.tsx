import * as React from 'react';

export interface PanelIconProps {
  /** Pixel size supplied by the sidebar panel list (16 when wide, 18 in the rail). */
  readonly size?: number;
  readonly active?: boolean;
}

/** Sidebar glyph: a slide frame above a smaller notes frame. Uses `currentColor`. */
export function PanelIcon(props: PanelIconProps): React.ReactElement {
  const size = props.size ?? 18;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <rect x="3.1" y="3.3" width="17.8" height="10.6" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6.2 6.7h7.2M6.2 9.5h4.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <rect
        x="6.3"
        y="16.2"
        width="11.4"
        height="4.4"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.4"
        opacity="0.55"
      />
      <path d="M8.8 18.4h4.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" opacity="0.75" />
    </svg>
  );
}

declare module '@deepseek-ai/dsh-client-ui-primitives/client' {
  import type { ComponentType } from 'react';
  type IconProps = { size?: number };
  export const IconEditOutlineRegular: ComponentType<IconProps>;
  export const IconNewChatOutlineRegular: ComponentType<IconProps>;
  export const Button: ComponentType<React.ButtonHTMLAttributes<HTMLButtonElement> & React.RefAttributes<HTMLButtonElement> & { icon?: React.ReactNode; size?: string; variant?: string }>;
  export const Modal: ComponentType<React.PropsWithChildren<{ headless?: boolean; open: boolean; onClose: () => void; title: string; className?: string }>>;
  export function SegmentedTabs<T extends string>(props: {label: string; size: string; className?: string; items: readonly {value:T; label:React.ReactNode; id:string; panelId:string}[]; value:T; onChange:(value:T)=>void}): React.ReactElement;
  export const IconFolderOpenOutlineRegular: ComponentType<{ size?: number }>;
  export const IconMicrophoneOutlineRegular: ComponentType<{ size?: number }>;
  export const IconPlayOutlineRegular: ComponentType<{ size?: number }>;
  export const IconStopFillRegular: ComponentType<{ size?: number }>;
  export const IconCheckOutlineRegular: ComponentType<{ size?: number }>;
  export const IconChecklistOutlineRegular: ComponentType<{ size?: number }>;
  export const IconSettingsOutlineRegular: ComponentType<{ size?: number }>;
  export const IconClockOutlineRegular: ComponentType<{ size?: number }>;
  export const IconChevronLeftOutlineMedium: ComponentType<{ size?: number }>;
  export const IconChevronRightOutlineMedium: ComponentType<{ size?: number }>;
  export const IconPinOutlineRegular: ComponentType<{ size?: number }>;
  export const IconPinFillRegular: ComponentType<{ size?: number }>;
  export const IconCloseOutlineRegular: ComponentType<{ size?: number }>;
  export const IconBranchOutlineRegular: ComponentType<{ size?: number }>;
  export const IconSearchOutlineRegular: ComponentType<{ size?: number }>;
  export const IconCodeOutlineRegular: ComponentType<{ size?: number }>;
}

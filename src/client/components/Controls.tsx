import * as React from 'react';
import { IconFolderOpenOutlineRegular, IconMicrophoneOutlineRegular, IconPlayOutlineRegular, IconStopFillRegular, IconCheckOutlineRegular, IconChecklistOutlineRegular, IconSettingsOutlineRegular, IconClockOutlineRegular, IconChevronLeftOutlineMedium, IconChevronRightOutlineMedium, IconPinOutlineRegular, IconPinFillRegular, IconCloseOutlineRegular, IconBranchOutlineRegular, IconSearchOutlineRegular, IconCodeOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client';

const icons = {
  folder: IconFolderOpenOutlineRegular,
  mic: IconMicrophoneOutlineRegular,
  audio: IconPlayOutlineRegular,
  stop: IconStopFillRegular,
  saved: IconCheckOutlineRegular,
  save: IconChecklistOutlineRegular,
  settings: IconSettingsOutlineRegular,
  records: IconClockOutlineRegular,
  prev: IconChevronLeftOutlineMedium,
  next: IconChevronRightOutlineMedium,
  pin: IconPinOutlineRegular,
  pinned: IconPinFillRegular,
  close: IconCloseOutlineRegular,
  rules: IconChecklistOutlineRegular,
  hooks: IconBranchOutlineRegular,
  citations: IconSearchOutlineRegular,
  materials: IconFolderOpenOutlineRegular,
  conventions: IconCodeOutlineRegular,
};

export function Icon({ name }: { name: keyof typeof icons }) {
  const Glyph = icons[name];
  return <span aria-hidden="true" className="dshtl-glyph"><Glyph size={18}/></span>;
}

type IconActionProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: keyof typeof icons;
  label: string;
};

export function IconAction({ icon, label, ...props }: IconActionProps) {
  return <button type="button" className="dshtl-icon-action" title={label} aria-label={label} {...props}>
    <Icon name={icon}/>
  </button>;
}

import * as React from 'react';
import { IconAction } from './Controls';

interface Props {
  title: string;
  heading: string;
  contentKey?: string;
  closeLabel: string;
  onClose: () => void;
  navigation: React.ReactNode;
  children: React.ReactNode;
}

export function InspectorDialog({ title, heading, contentKey, closeLabel, onClose, navigation, children }: Props) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="dshtl-dialog" aria-label={title}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => {
      if (event.target !== ref.current) return;
      const rect = ref.current.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    }}>
    <h2 className="dshtl-dialog-title">{title}</h2>
    <nav className="dshtl-modal-side" aria-label={title}>{navigation}</nav>
    <header className="dshtl-dialog-head"><h3 title={heading}>{heading}</h3><IconAction icon="close" label={closeLabel} onClick={onClose}/></header>
    <section className="dshtl-modal-scroll" key={contentKey ?? heading}>{children}</section>
  </dialog>;
}

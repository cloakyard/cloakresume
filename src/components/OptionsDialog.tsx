import { useAirPresence } from "../../docs/air/presence.tsx";
/** Air sheet for the compact toolbar's frequent commands. */
import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useModalDialog } from "../utils/useModalDialog.ts";
import { useSwipeToDismiss } from "../utils/useSwipeToDismiss.ts";

export function OptionsDialog({
  open,
  instant = false,
  title = "Actions",
  wide = false,
  actions = false,
  closeLabel = "Close actions",
  id,
  onClose,
  onAfterClose,
  children,
  footer,
}: {
  open: boolean;
  instant?: boolean;
  title?: string;
  wide?: boolean;
  actions?: boolean;
  closeLabel?: string;
  id: string;
  onClose: () => void;
  onAfterClose?: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const presence = useAirPresence(open, instant ? "none" : "dialog");
  const dialogRef = useModalDialog<HTMLDivElement>({
    open: presence.mounted,
    onClose: open ? onClose : undefined,
    initialFocusRef: closeRef,
    inertBackground: true,
    fallbackFocus: () =>
      document.querySelector<HTMLButtonElement>(
        'button[aria-label="More actions"], button[data-export-pdf]',
      ),
  });
  const swipe = useSwipeToDismiss(dialogRef, onClose);
  useEffect(() => {
    if (!open && !presence.mounted) onAfterClose?.();
  }, [open, presence.mounted, onAfterClose]);
  if (!presence.mounted) return null;
  return createPortal(
    <div
      ref={presence.ref}
      onClickCapture={(event) => {
        if (!open) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      className="air-presence-viewport air-modal-viewport"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div data-air-backdrop className="air-presence-backdrop" aria-hidden="true" />
      <div
        data-air-surface
        ref={dialogRef}
        id={id}
        className="air-modal resume-options"
        data-wide={wide || undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div
          {...swipe}
          onLostPointerCapture={swipe.onPointerCancel}
          className="resume-sheet-handle"
          aria-hidden="true"
        >
          <span />
        </div>
        <div className={actions ? "air-editor-menu-heading" : "resume-dialog-heading"}>
          <h2 id={titleId}>{title}</h2>
          <button
            ref={closeRef}
            type="button"
            className="air-icon-button air-button--quiet air-dismiss"
            onClick={onClose}
            aria-label={closeLabel}
          >
            <X size={18} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>
        <div className={`air-scroll resume-options-body${actions ? " air-editor-menu" : ""}`}>
          {children}
        </div>
        {footer && <div className="air-editor-actions resume-options-footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

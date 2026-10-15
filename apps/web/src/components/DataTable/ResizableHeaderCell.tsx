import { useRef, type ThHTMLAttributes } from 'react';
import { columnWidthLimits } from './model';

type ResizeControl = {
  label: string;
  automaticLabel: string;
  width: number | null;
  onStart: () => void;
  onPreview: (width: number | null) => void;
  onCommit: (width: number | null) => void;
};

export function ResizableHeaderCell({
  resize,
  children,
  className = '',
  ...props
}: ThHTMLAttributes<HTMLTableCellElement> & { resize?: ResizeControl }) {
  const cell = useRef<HTMLTableCellElement>(null);
  const drag = useRef<{ pointerId: number; x: number; width: number; moved: boolean } | null>(null);
  const bounded = (width: number) =>
    Math.round(Math.max(columnWidthLimits.min, Math.min(columnWidthLimits.max, width)));
  function cancel() {
    if (!drag.current) return;
    drag.current = null;
    resize?.onPreview(null);
  }
  return (
    <th
      {...props}
      ref={cell}
      className={`${className} ${resize ? 'data-table-resizable-header' : ''}`}
    >
      {children}
      {resize && (
        <span
          className="data-table-resize-handle"
          role="separator"
          tabIndex={0}
          aria-label={resize.label}
          aria-orientation="vertical"
          aria-valuemin={columnWidthLimits.min}
          aria-valuemax={columnWidthLimits.max}
          aria-valuenow={resize.width ?? undefined}
          aria-valuetext={resize.width === null ? resize.automaticLabel : `${resize.width}px`}
          aria-keyshortcuts="ArrowLeft ArrowRight Home"
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => {
            event.stopPropagation();
            resize.onCommit(null);
          }}
          onPointerDown={(event) => {
            if (event.button !== 0 || drag.current) return;
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.focus({ preventScroll: true });
            resize.onStart();
            drag.current = {
              pointerId: event.pointerId,
              x: event.clientX,
              width: cell.current!.getBoundingClientRect().width,
              moved: false,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const current = drag.current;
            if (!current || current.pointerId !== event.pointerId) return;
            event.preventDefault();
            event.stopPropagation();
            current.moved ||= Math.abs(event.clientX - current.x) > 1;
            resize.onPreview(bounded(current.width + event.clientX - current.x));
          }}
          onPointerUp={(event) => {
            const current = drag.current;
            if (!current || current.pointerId !== event.pointerId) return;
            event.preventDefault();
            event.stopPropagation();
            drag.current = null;
            if (current.moved) resize.onCommit(bounded(current.width + event.clientX - current.x));
            else resize.onPreview(null);
            event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            if (event.key === 'Escape' && drag.current) {
              event.preventDefault();
              event.stopPropagation();
              cancel();
              return;
            }
            if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.key === 'Home') resize.onCommit(null);
            else {
              const direction = event.key === 'ArrowLeft' ? -1 : 1;
              const width = cell.current!.getBoundingClientRect().width;
              resize.onCommit(bounded(width + direction * (event.shiftKey ? 32 : 8)));
            }
          }}
        />
      )}
    </th>
  );
}

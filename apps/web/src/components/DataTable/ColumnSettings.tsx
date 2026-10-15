import { Button, Checkbox, Popover } from 'antd';
import { GripVertical, PanelLeft, PanelRight, RotateCcw, Settings2, X } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { pinColumn, reorderColumn, type ColumnPreference } from './model';

type ColumnDrag = {
  key: string;
  pointerId: number;
  startX: number;
  startY: number;
  active: boolean;
  original: ColumnPreference[];
  current: ColumnPreference[];
};

export function ColumnSettings({
  columns,
  labels,
  onChange,
  onReset,
  storageFailed,
}: {
  columns: ColumnPreference[];
  labels: Map<string, string>;
  onChange: (columns: ColumnPreference[]) => void;
  onReset: () => void;
  storageFailed: boolean;
}) {
  const { t } = useTranslation('table');
  const [open, setOpen] = useState(false);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [insertion, setInsertion] = useState<{ key: string; edge: 'before' | 'after' } | null>(
    null,
  );
  const triggerRef = useRef<HTMLButtonElement | HTMLAnchorElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<ColumnDrag | null>(null);
  const focusKeyRef = useRef<string | null>(null);
  const pinFocusRef = useRef<HTMLElement | null>(null);
  const panelId = useId();
  const visibleCount = columns.filter((column) => column.visible).length;

  useLayoutEffect(() => {
    pinFocusRef.current?.focus({ preventScroll: true });
    pinFocusRef.current = null;
    const key = focusKeyRef.current;
    if (!key) return;
    const row = [
      ...(listRef.current?.querySelectorAll<HTMLElement>('[data-column-key]') ?? []),
    ].find((item) => item.dataset.columnKey === key);
    row?.querySelector<HTMLButtonElement>('.column-setting-handle')?.focus({ preventScroll: true });
    focusKeyRef.current = null;
  }, [columns]);

  function update(key: string, values: Partial<ColumnPreference>) {
    onChange(columns.map((column) => (column.key === key ? { ...column, ...values } : column)));
  }

  function changeOpen(next: boolean) {
    if (!next) {
      dragRef.current = null;
      focusKeyRef.current = null;
      setDraggingKey(null);
      setInsertion(null);
      if (panelRef.current?.contains(document.activeElement)) triggerRef.current?.focus();
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) triggerRef.current?.focus();
      });
    }
    setOpen(next);
  }

  function startDrag(event: ReactPointerEvent<HTMLElement>, key: string) {
    if (!event.isPrimary || event.button !== 0 || dragRef.current) return;
    event.preventDefault();
    event.currentTarget.focus();
    setInsertion(null);
    dragRef.current = {
      key,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      original: columns,
      current: columns,
    };
  }

  useEffect(() => {
    if (!open) return;
    function finishDrag(cancelled: boolean) {
      const drag = dragRef.current;
      if (!drag) return;
      const changed = drag.current.some(
        (column, index) => column.key !== drag.original[index]?.key,
      );
      if (!cancelled && changed) {
        focusKeyRef.current = drag.key;
        onChange(drag.current);
      } else focusKeyRef.current = null;
      dragRef.current = null;
      setDraggingKey(null);
      setInsertion(null);
    }
    function moveDrag(event: PointerEvent) {
      const drag = dragRef.current;
      const list = listRef.current;
      if (!drag || !list || event.pointerId !== drag.pointerId) return;
      event.preventDefault();
      if (!drag.active) {
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) return;
        drag.active = true;
        setDraggingKey(drag.key);
      }
      const bounds = list.getBoundingClientRect();
      if (event.clientY < bounds.top + 24) list.scrollTop -= 16;
      else if (event.clientY > bounds.bottom - 24) list.scrollTop += 16;
      const rows = [...list.querySelectorAll<HTMLElement>('[data-column-key]')];
      const position = rows.filter((row) => {
        if (row.dataset.columnKey === drag.key) return false;
        const rect = row.getBoundingClientRect();
        return event.clientY > rect.top + rect.height / 2;
      }).length;
      // Rows stay in their original positions until drop; only the insertion line moves.
      drag.current = reorderColumn(drag.original, drag.key, position);
      const source = drag.original.findIndex((column) => column.key === drag.key);
      const target = drag.current.findIndex((column) => column.key === drag.key);
      setInsertion(
        target === source
          ? null
          : { key: drag.original[target].key, edge: target < source ? 'before' : 'after' },
      );
    }
    function endDrag(event: PointerEvent) {
      if (event.pointerId === dragRef.current?.pointerId) finishDrag(false);
    }
    function cancelDrag(event: PointerEvent) {
      if (event.pointerId === dragRef.current?.pointerId) finishDrag(true);
    }
    function cancelOnBlur() {
      finishDrag(true);
      focusKeyRef.current = null;
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      finishDrag(true);
      focusKeyRef.current = null;
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener('pointermove', moveDrag, { passive: false });
    document.addEventListener('pointerup', endDrag);
    document.addEventListener('pointercancel', cancelDrag);
    document.addEventListener('keydown', closeOnEscape, true);
    window.addEventListener('blur', cancelOnBlur);
    return () => {
      document.removeEventListener('pointermove', moveDrag);
      document.removeEventListener('pointerup', endDrag);
      document.removeEventListener('pointercancel', cancelDrag);
      document.removeEventListener('keydown', closeOnEscape, true);
      window.removeEventListener('blur', cancelOnBlur);
    };
  }, [open, onChange]);

  return (
    <Popover
      open={open}
      onOpenChange={changeOpen}
      trigger="click"
      placement="bottomRight"
      arrow={false}
      destroyOnHidden
      classNames={{ root: 'column-settings-popover' }}
      afterOpenChange={(visible) => {
        if (visible)
          panelRef.current?.querySelector<HTMLButtonElement>('.column-setting-handle')?.focus();
      }}
      content={
        <div
          ref={panelRef}
          id={panelId}
          className="column-settings-panel"
          role="dialog"
          aria-label={t('columns')}
          aria-modal={false}
        >
          <div className="column-settings-header">
            <strong>{t('columns')}</strong>
            <Button
              type="text"
              size="small"
              icon={<X size={16} aria-hidden="true" />}
              aria-label={t('closeColumns')}
              onClick={() => changeOpen(false)}
            />
          </div>
          <div ref={listRef} className="column-settings" role="list">
            {columns.map((column, index) => {
              const name = labels.get(column.key) ?? column.key;
              return (
                <div
                  className={`column-setting${draggingKey === column.key ? ' is-dragging' : ''}`}
                  key={column.key}
                  role="listitem"
                  data-column-key={column.key}
                  data-column-group={column.fixed || 'none'}
                  data-group-start={index > 0 && columns[index - 1].fixed !== column.fixed}
                  data-group-first={index === 0 || columns[index - 1].fixed !== column.fixed}
                  data-group-end={
                    index === columns.length - 1 || columns[index + 1].fixed !== column.fixed
                  }
                >
                  {insertion?.key === column.key && (
                    <span
                      className="column-setting-insertion"
                      data-edge={insertion.edge}
                      aria-hidden="true"
                    />
                  )}
                  <Button
                    type="text"
                    size="small"
                    className="column-setting-handle"
                    icon={<GripVertical size={16} aria-hidden="true" />}
                    aria-label={t('dragColumn', { name })}
                    aria-keyshortcuts="ArrowUp ArrowDown Home End"
                    onPointerDown={(event) => startDrag(event, column.key)}
                    onKeyDown={(event) => {
                      if (dragRef.current) return;
                      const position = {
                        ArrowUp: Math.max(0, index - 1),
                        ArrowDown: Math.min(columns.length - 1, index + 1),
                        Home: 0,
                        End: columns.length - 1,
                      }[event.key];
                      if (position === undefined || event.altKey || event.ctrlKey || event.metaKey)
                        return;
                      event.preventDefault();
                      const next = reorderColumn(columns, column.key, position);
                      if (next !== columns) {
                        focusKeyRef.current = column.key;
                        onChange(next);
                      }
                    }}
                  />
                  <Checkbox
                    checked={column.visible}
                    disabled={column.visible && visibleCount === 1}
                    onChange={(event) => update(column.key, { visible: event.target.checked })}
                  >
                    {name}
                  </Checkbox>
                  <div className="column-setting-controls">
                    <Button
                      type="text"
                      size="small"
                      icon={<PanelLeft size={16} aria-hidden="true" />}
                      aria-label={t('pinLeft', { name })}
                      aria-pressed={column.fixed === 'left'}
                      onClick={(event) => {
                        pinFocusRef.current = event.currentTarget;
                        onChange(
                          pinColumn(columns, column.key, column.fixed === 'left' ? false : 'left'),
                        );
                      }}
                    />
                    <Button
                      type="text"
                      size="small"
                      icon={<PanelRight size={16} aria-hidden="true" />}
                      aria-label={t('pinRight', { name })}
                      aria-pressed={column.fixed === 'right'}
                      onClick={(event) => {
                        pinFocusRef.current = event.currentTarget;
                        onChange(
                          pinColumn(
                            columns,
                            column.key,
                            column.fixed === 'right' ? false : 'right',
                          ),
                        );
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          {storageFailed && (
            <p className="column-settings-status" role="status">
              {t('storageFailed')}
            </p>
          )}
          <div className="column-settings-footer">
            <Button
              type="text"
              size="small"
              icon={<RotateCcw size={14} aria-hidden="true" />}
              onClick={onReset}
            >
              {t('resetColumns')}
            </Button>
          </div>
        </div>
      }
    >
      <Button
        ref={triggerRef}
        className="data-table-settings"
        icon={<Settings2 size={16} aria-hidden="true" />}
        aria-label={t('columns')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
      >
        {t('columns')}
      </Button>
    </Popover>
  );
}

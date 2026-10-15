import { Button, Dropdown, Popover, Select } from 'antd';
import { ArrowDownWideNarrow, GripVertical, Plus, X } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import './sort-settings.css';

type SortCondition = { key: string; order: 'ascend' | 'descend' };
type SortDrag = {
  key: string;
  pointerId: number;
  startX: number;
  startY: number;
  active: boolean;
  original: SortCondition[];
  current: SortCondition[];
};

function reorder(sorts: SortCondition[], key: string, position: number) {
  const index = sorts.findIndex((sort) => sort.key === key);
  if (index < 0 || index === position) return sorts;
  const next = [...sorts];
  const [sort] = next.splice(index, 1);
  next.splice(position, 0, sort);
  return next;
}

export function SortSettings({
  options,
  sorts,
  onChange,
}: {
  options: { key: string; label: string }[];
  sorts: SortCondition[];
  onChange: (sorts: SortCondition[]) => void;
}) {
  const { t } = useTranslation('table');
  const [open, setOpen] = useState(false);
  const [fieldOpen, setFieldOpen] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [marker, setMarker] = useState<{ key: string; edge: 'before' | 'after' } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | HTMLAnchorElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement | HTMLAnchorElement>(null);
  const dragRef = useRef<SortDrag | null>(null);
  const focusRef = useRef<{ key: string; field?: boolean } | 'add' | null>(null);
  const panelId = useId();
  const unusedOptions = options.filter((option) => !sorts.some((sort) => sort.key === option.key));

  useLayoutEffect(() => {
    const target = focusRef.current;
    if (!target) return;
    if (target === 'add') addRef.current?.focus({ preventScroll: true });
    else {
      const row = [
        ...(listRef.current?.querySelectorAll<HTMLElement>('[data-sort-key]') ?? []),
      ].find((item) => item.dataset.sortKey === target.key);
      row
        ?.querySelector<HTMLElement>(
          target.field ? 'input[role="combobox"]' : '.sort-setting-handle',
        )
        ?.focus({ preventScroll: true });
    }
    focusRef.current = null;
  }, [sorts]);

  function changeOpen(next: boolean) {
    if (!next) {
      dragRef.current = null;
      focusRef.current = null;
      setDraggingKey(null);
      setMarker(null);
      setFieldOpen(null);
      setAddOpen(false);
      requestAnimationFrame(() => {
        if (
          document.activeElement === document.body ||
          panelRef.current?.contains(document.activeElement)
        ) {
          triggerRef.current?.focus();
        }
      });
    }
    setOpen(next);
  }

  function startDrag(event: ReactPointerEvent<HTMLElement>, key: string) {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    setFieldOpen(null);
    setAddOpen(false);
    dragRef.current = {
      key,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      original: sorts,
      current: sorts,
    };
  }

  useEffect(() => {
    if (!open) return;
    function finishDrag(cancelled: boolean) {
      const drag = dragRef.current;
      if (!drag) return;
      const changed =
        !cancelled &&
        drag.active &&
        drag.current.some((sort, index) => sort.key !== drag.original[index]?.key);
      if (changed) {
        focusRef.current = { key: drag.key };
        onChange(drag.current);
      }
      dragRef.current = null;
      setDraggingKey(null);
      setMarker(null);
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
      const rows = [...list.querySelectorAll<HTMLElement>('[data-sort-key]')].filter(
        (row) => row.dataset.sortKey !== drag.key,
      );
      const position = rows.filter((row) => {
        const rect = row.getBoundingClientRect();
        return event.clientY > rect.top + rect.height / 2;
      }).length;
      drag.current = reorder(drag.original, drag.key, position);
      const target = rows[position] ?? rows.at(-1);
      const nextMarker =
        drag.current !== drag.original && target
          ? {
              key: target.dataset.sortKey!,
              edge: rows[position] ? ('before' as const) : ('after' as const),
            }
          : null;
      setMarker((current) =>
        current?.key === nextMarker?.key && current?.edge === nextMarker?.edge
          ? current
          : nextMarker,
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
      focusRef.current = null;
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (fieldOpen) {
        setFieldOpen(null);
        return;
      }
      if (addOpen) {
        setAddOpen(false);
        addRef.current?.focus();
        return;
      }
      finishDrag(true);
      focusRef.current = null;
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
  }, [open, fieldOpen, addOpen, onChange]);

  return (
    <Popover
      open={open}
      onOpenChange={changeOpen}
      trigger="click"
      placement="bottomRight"
      align={{ overflow: { shiftX: true, adjustY: true } }}
      arrow={false}
      destroyOnHidden
      classNames={{ root: 'sort-settings-popover' }}
      afterOpenChange={(visible) => {
        if (visible) {
          const first = panelRef.current?.querySelector<HTMLElement>('input[role="combobox"]');
          (first ?? addRef.current)?.focus();
        }
      }}
      content={
        <div
          ref={panelRef}
          id={panelId}
          className="sort-settings-panel"
          role="dialog"
          aria-label={t('sortConditions')}
          aria-modal={false}
        >
          <div className="sort-settings-header">
            <strong>{t('sortConditions')}</strong>
            <Button
              type="text"
              size="small"
              icon={<X size={16} aria-hidden="true" />}
              aria-label={t('closeSorts')}
              onClick={() => changeOpen(false)}
            />
          </div>
          <div ref={listRef} className="sort-settings" role="list">
            {sorts.map((sort, index) => {
              const name = options.find((option) => option.key === sort.key)?.label ?? sort.key;
              return (
                <div
                  className={`sort-setting${draggingKey === sort.key ? ' is-dragging' : ''}`}
                  role="listitem"
                  data-sort-key={sort.key}
                  key={sort.key}
                >
                  {marker?.key === sort.key && (
                    <span
                      className="sort-setting-insertion"
                      data-edge={marker.edge}
                      aria-hidden="true"
                    />
                  )}
                  <Button
                    type="text"
                    size="small"
                    className="sort-setting-handle"
                    icon={<GripVertical size={16} aria-hidden="true" />}
                    aria-label={t('dragSort', { name })}
                    aria-keyshortcuts="ArrowUp ArrowDown Home End"
                    onPointerDown={(event) => startDrag(event, sort.key)}
                    onKeyDown={(event) => {
                      if (dragRef.current) return;
                      const position = {
                        ArrowUp: Math.max(0, index - 1),
                        ArrowDown: Math.min(sorts.length - 1, index + 1),
                        Home: 0,
                        End: sorts.length - 1,
                      }[event.key];
                      if (position === undefined || event.altKey || event.ctrlKey || event.metaKey)
                        return;
                      event.preventDefault();
                      const next = reorder(sorts, sort.key, position);
                      if (next !== sorts) {
                        focusRef.current = { key: sort.key };
                        onChange(next);
                      }
                    }}
                  />
                  <Select
                    className="sort-setting-field"
                    size="small"
                    aria-label={t('sortField', { name })}
                    value={sort.key}
                    open={fieldOpen === sort.key}
                    onOpenChange={(visible) => setFieldOpen(visible ? sort.key : null)}
                    getPopupContainer={(trigger) => panelRef.current ?? trigger.parentElement!}
                    options={options.map((option) => ({
                      value: option.key,
                      label: option.label,
                      disabled:
                        option.key !== sort.key && sorts.some((other) => other.key === option.key),
                    }))}
                    onChange={(key: string) => {
                      if (sorts.some((other) => other.key === key)) return;
                      setFieldOpen(null);
                      focusRef.current = { key, field: true };
                      onChange(
                        sorts.map((other) => (other.key === sort.key ? { ...other, key } : other)),
                      );
                    }}
                  />
                  <div className="sort-setting-direction">
                    <Button
                      type="text"
                      size="small"
                      aria-label={t('sortAscending', { name })}
                      aria-pressed={sort.order === 'ascend'}
                      onClick={() =>
                        onChange(
                          sorts.map((other) =>
                            other.key === sort.key ? { ...other, order: 'ascend' } : other,
                          ),
                        )
                      }
                    >
                      A→Z
                    </Button>
                    <Button
                      type="text"
                      size="small"
                      aria-label={t('sortDescending', { name })}
                      aria-pressed={sort.order === 'descend'}
                      onClick={() =>
                        onChange(
                          sorts.map((other) =>
                            other.key === sort.key ? { ...other, order: 'descend' } : other,
                          ),
                        )
                      }
                    >
                      Z→A
                    </Button>
                  </div>
                  <Button
                    type="text"
                    size="small"
                    className="sort-setting-remove"
                    icon={<X size={16} aria-hidden="true" />}
                    aria-label={t('removeSort', { name })}
                    onClick={() => {
                      const next = sorts.filter((other) => other.key !== sort.key);
                      const nextFocus = next[Math.min(index, next.length - 1)];
                      focusRef.current = nextFocus ? { key: nextFocus.key } : 'add';
                      onChange(next);
                    }}
                  />
                </div>
              );
            })}
          </div>
          <div className="sort-settings-footer">
            <Dropdown
              trigger={['click']}
              open={addOpen}
              onOpenChange={setAddOpen}
              disabled={!unusedOptions.length}
              getPopupContainer={(trigger) => panelRef.current ?? trigger.parentElement!}
              menu={{
                items: unusedOptions.map((option) => ({ key: option.key, label: option.label })),
                onClick: ({ key }) => {
                  if (!unusedOptions.some((option) => option.key === key)) return;
                  setAddOpen(false);
                  focusRef.current = { key, field: true };
                  onChange([...sorts, { key, order: 'ascend' }]);
                },
              }}
            >
              <Button
                ref={addRef}
                type="text"
                size="small"
                disabled={!unusedOptions.length}
                icon={<Plus size={16} aria-hidden="true" />}
              >
                {t('addSort')}
              </Button>
            </Dropdown>
          </div>
        </div>
      }
    >
      <Button
        ref={triggerRef}
        className="data-table-sort-settings"
        icon={<ArrowDownWideNarrow size={16} aria-hidden="true" />}
        aria-label={t('sort')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
      >
        {t('sort')}
      </Button>
    </Popover>
  );
}

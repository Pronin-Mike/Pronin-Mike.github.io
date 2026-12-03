import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { SORTS, type RecipeSort } from '../lib/recipeCatalog';
import { cn } from './ui';

const options = Object.entries(SORTS) as [RecipeSort, string][];

/** A styled, non-modal listbox: focus stays on its trigger for keyboard navigation. */
export default function RecipeSortMenu({
  value,
  onChange
}: {
  value: RecipeSort;
  onChange: (value: RecipeSort) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<CSSProperties>({
    position: 'fixed',
    visibility: 'hidden'
  });
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const search = useRef({ text: '', time: 0 });
  const id = useId();
  const selected = Math.max(
    0,
    options.findIndex(([key]) => key === value)
  );

  const show = () => {
    setActive(selected);
    setOpen(true);
    search.current.text = '';
  };
  const choose = (index: number) => {
    onChange(options[index][0]);
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect) return;
      const viewport = window.visualViewport;
      const leftEdge = viewport?.offsetLeft ?? 0;
      const topEdge = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const menuWidth = Math.min(304, width - 24);
      const below = topEdge + height - rect.bottom - 20;
      const above = rect.top - topEdge - 20;
      const upward = below < 220 && above > below;
      const next: CSSProperties = {
        position: 'fixed',
        width: menuWidth,
        left: Math.max(
          leftEdge + 12,
          Math.min(rect.right - menuWidth, leftEdge + width - menuWidth - 12)
        ),
        top: upward ? undefined : rect.bottom + 8,
        bottom: upward ? window.innerHeight - rect.top + 8 : undefined,
        maxHeight: Math.max(0, Math.min(380, upward ? above : below))
      };
      setPosition((previous) => {
        const keys: (keyof CSSProperties)[] = [
          'position',
          'width',
          'left',
          'top',
          'bottom',
          'maxHeight',
          'visibility'
        ];
        return keys.every((key) => previous[key] === next[key])
          ? previous
          : next;
      });
    };
    const onScroll = (event: Event) => {
      // A listbox scroll must not reposition it or reveal the selected option again.
      if (event.target instanceof Node && panel.current?.contains(event.target))
        return;
      place();
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
    };
  }, [open]);

  useLayoutEffect(() => {
    const menu = panel.current;
    const option = optionRefs.current[active];
    if (!open || !menu || !option || !menu.clientHeight) return;
    // Scroll only the popup. scrollIntoView can also move the recipe page,
    // especially while the portal is first being positioned.
    const top =
      option.getBoundingClientRect().top -
      menu.getBoundingClientRect().top -
      menu.clientTop +
      menu.scrollTop;
    const bottom = top + option.getBoundingClientRect().height;
    const padding = 6;
    if (top < menu.scrollTop + padding)
      menu.scrollTop = Math.max(0, top - padding);
    else if (bottom > menu.scrollTop + menu.clientHeight - padding)
      menu.scrollTop = bottom - menu.clientHeight + padding;
  }, [active, open, position]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target as Node | null;
      if (
        target &&
        !trigger.current?.contains(target) &&
        !panel.current?.contains(target)
      )
        setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const { key } = event;
    if (key === 'Escape' || key === 'Tab') {
      setOpen(false);
      if (key === 'Escape') event.preventDefault();
      return;
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(key)) {
      event.preventDefault();
      if (!open) {
        show();
        return;
      }
      if (key === 'Enter' || key === ' ') {
        choose(active);
        return;
      }
      setActive((index) =>
        key === 'Home'
          ? 0
          : key === 'End'
            ? options.length - 1
            : (index + (key === 'ArrowDown' ? 1 : -1) + options.length) %
              options.length
      );
    } else if (
      key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const now = Date.now();
      const text =
        (now - search.current.time < 700 ? search.current.text : '') +
        key.toLocaleLowerCase('ru');
      search.current = { text, time: now };
      const match = options.findIndex(([, label]) =>
        label.toLocaleLowerCase('ru').startsWith(text)
      );
      if (!open) setOpen(true);
      if (match >= 0) setActive(match);
    }
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-label="Сортировка рецептов"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        title={SORTS[value]}
        onKeyDown={onKeyDown}
        onClick={() => (open ? setOpen(false) : show())}
        className={cn(
          'inline-flex min-h-11 w-full min-w-0 max-w-[230px] items-center justify-between gap-2 rounded-xl border bg-white px-3 text-left text-sm text-ink shadow-soft transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terra-400 focus-visible:ring-offset-2',
          open ? 'border-terra-300' : 'border-cream-300 hover:border-terra-200'
        )}
      >
        <span className="truncate">{SORTS[value]}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'size-4 shrink-0 text-ink-muted transition-transform',
            open && 'rotate-180'
          )}
        />
      </button>
      {open
        ? createPortal(
            <div
              ref={panel}
              id={id}
              role="listbox"
              aria-label="Сортировка рецептов"
              style={position}
              className="z-[60] touch-pan-y overflow-y-auto overscroll-contain rounded-2xl border border-cream-300 bg-white p-1.5 font-sans shadow-lift"
            >
              {options.map(([key, label], index) => (
                <div
                  key={key}
                  ref={(element) => {
                    optionRefs.current[index] = element;
                  }}
                  id={`${id}-${index}`}
                  role="option"
                  aria-selected={value === key}
                  onPointerDown={(event) => {
                    if (event.pointerType === 'mouse') event.preventDefault();
                  }}
                  onClick={() => choose(index)}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-[10px] px-3 py-2.5 text-sm leading-snug transition-colors hover:bg-terra-50',
                    value === key
                      ? 'bg-terra-100 font-semibold text-terra-700 hover:bg-terra-100'
                      : 'text-ink',
                    active === index && 'ring-1 ring-inset ring-terra-200'
                  )}
                >
                  <span>{label}</span>
                  {value === key ? (
                    <Check
                      className="size-4 shrink-0 text-terra-500"
                      aria-hidden="true"
                    />
                  ) : (
                    <span className="size-4 shrink-0" aria-hidden="true" />
                  )}
                </div>
              ))}
            </div>,
            document.body
          )
        : null}
    </>
  );
}

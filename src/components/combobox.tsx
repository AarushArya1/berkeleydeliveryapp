"use client";

import { useId, useRef, useState } from "react";
import clsx from "clsx";
import { Check, ChevronDown, Search, X } from "lucide-react";

export type ComboOption = {
  value: string;
  label: string;
  /** Small text on the right of the suggestion, e.g. "3 open". */
  hint?: React.ReactNode;
  /** Section heading the option sits under in the suggestions. */
  group?: string;
  /** Extra words that should match, e.g. "hours" for "3 hrs". */
  keywords?: string;
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Options whose label (or keywords) contain every word typed, best matches first. */
function filter(options: ComboOption[], query: string) {
  const q = norm(query);
  if (!q) return options;
  const words = q.split(" ");
  const scored = options
    .map((o) => {
      const label = norm(o.label);
      const hay = `${label} ${norm(o.keywords ?? "")}`;
      if (!words.every((w) => hay.includes(w))) return null;
      // Starts-with beats a word that starts with it beats anywhere.
      const score = label.startsWith(q) ? 0 : ` ${label}`.includes(` ${words[0]}`) ? 1 : 2;
      return { o, score };
    })
    .filter((x): x is { o: ComboOption; score: number } => x !== null);
  return scored.sort((a, b) => a.score - b.score).map((x) => x.o);
}

const fieldClass =
  "w-full rounded-2xl border border-line bg-white text-[16px] text-ink outline-none transition-colors placeholder:text-muted/70 focus-within:border-action focus-within:ring-4 focus-within:ring-action/10";

/** The suggestions under a combobox input. mousedown so the input doesn't blur first. */
function Suggestions({
  id,
  options,
  active,
  selected,
  onPick,
  onHover,
  grouped,
  empty,
}: {
  id: string;
  options: ComboOption[];
  active: number;
  selected: (v: string) => boolean;
  onPick: (o: ComboOption) => void;
  onHover: (i: number) => void;
  grouped: boolean;
  empty: string;
}) {
  return (
    <ul
      id={id}
      role="listbox"
      className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-white py-1 shadow-[0_8px_30px_rgb(22_32_13/0.12)]"
    >
      {options.length === 0 ? <li className="px-4 py-3 text-sm text-muted">{empty}</li> : null}
      {options.map((o, i) => {
        const heading = grouped && o.group && o.group !== options[i - 1]?.group;
        return (
          <li key={o.value} role="presentation">
            {heading ? <p className="px-4 pb-1 pt-2.5 text-[11px] font-bold uppercase tracking-wider text-muted">{o.group}</p> : null}
            <div
              id={`${id}-${i}`}
              role="option"
              aria-selected={selected(o.value)}
              onMouseDown={(e) => {
                e.preventDefault();
                onPick(o);
              }}
              onMouseEnter={() => onHover(i)}
              className={clsx("flex cursor-pointer items-center gap-3 px-4 py-2.5", i === active && "bg-lime-25")}
            >
              <span className={clsx("min-w-0 flex-1 truncate", selected(o.value) && "font-bold")}>{o.label}</span>
              {o.hint ? <span className="shrink-0 text-xs font-semibold text-muted">{o.hint}</span> : null}
              {selected(o.value) ? <Check className="size-4 shrink-0 text-action" strokeWidth={3} /> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function useListKeys(count: number) {
  const [active, setActive] = useState(-1);
  function move(e: React.KeyboardEvent, open: () => void) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      open();
      setActive((a) => (count ? (a + 1) % count : -1));
      return true;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (count ? (a <= 0 ? count - 1 : a - 1) : -1));
      return true;
    }
    return false;
  }
  return { active, setActive, move };
}

/**
 * Pick one option by typing: a text box that suggests matches as you type,
 * in place of a dropdown or a row of chips. Shows every option on focus.
 */
export function ComboSelect({
  id,
  value,
  onChange,
  options,
  placeholder,
  empty = "No matches",
  className,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: ComboOption[];
  placeholder?: string;
  empty?: string;
  className?: string;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const current = options.find((o) => o.value === value);
  const [open, setOpen] = useState(false);
  // null: not typing, so the box shows the picked option.
  const [query, setQuery] = useState<string | null>(null);
  const shown = query == null ? options : filter(options, query);
  const { active, setActive, move } = useListKeys(shown.length);

  function pick(o: ComboOption) {
    onChange(o.value);
    setQuery(null);
    setOpen(false);
    setActive(-1);
    inputRef.current?.blur();
  }

  return (
    <div className={clsx("relative", className)}>
      <div className={clsx(fieldClass, "relative flex h-12 items-center")}>
        <Search className="pointer-events-none absolute left-4 size-4 text-muted" />
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          value={query ?? current?.label ?? ""}
          placeholder={placeholder}
          onFocus={(e) => {
            setOpen(true);
            e.currentTarget.select();
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(e.target.value.trim() ? 0 : -1);
          }}
          onBlur={() => {
            // Typed something and left: take the best match, or go back to what was picked.
            if (query?.trim() && shown[0]) onChange(shown[0].value);
            setQuery(null);
            setOpen(false);
            setActive(-1);
          }}
          onKeyDown={(e) => {
            if (move(e, () => setOpen(true))) return;
            if (e.key === "Enter") {
              e.preventDefault();
              const o = shown[active >= 0 ? active : 0];
              if (open && o && (active >= 0 || query?.trim())) pick(o);
              else setOpen((v) => !v);
            } else if (e.key === "Escape") {
              setQuery(null);
              setOpen(false);
            }
          }}
          className="h-full w-full bg-transparent pl-10 pr-10 outline-none placeholder:text-muted/70"
        />
        <ChevronDown className={clsx("pointer-events-none absolute right-4 size-4 text-muted transition-transform", open && "rotate-180")} />
      </div>
      {open ? (
        <Suggestions
          id={listId}
          options={shown}
          active={active}
          selected={(v) => v === value}
          onPick={pick}
          onHover={setActive}
          grouped={query == null || !query.trim()}
          empty={empty}
        />
      ) : null}
    </div>
  );
}

/**
 * Pick several options by typing: the picked ones show as tokens that wrap
 * onto new lines (never a sideways scroll), with a box to add more.
 */
export function ComboMulti({
  id,
  values,
  onChange,
  options,
  placeholder,
  addPlaceholder = "Add more",
  empty = "No matches",
  tokenIcon,
}: {
  id?: string;
  values: string[];
  onChange: (values: string[]) => void;
  options: ComboOption[];
  placeholder?: string;
  addPlaceholder?: string;
  empty?: string;
  /** Optional icon after a token's label, e.g. a home icon on the runner's own dorm. */
  tokenIcon?: (value: string) => React.ReactNode;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const shown = filter(
    options.filter((o) => !values.includes(o.value)),
    query,
  );
  const { active, setActive, move } = useListKeys(shown.length);
  const label = (v: string) => options.find((o) => o.value === v)?.label ?? v;

  function pick(o: ComboOption) {
    onChange([...values, o.value]);
    setQuery("");
    setActive(-1);
    inputRef.current?.focus();
  }

  return (
    <div className="relative">
      <div
        className={clsx(fieldClass, "flex min-h-12 cursor-text flex-wrap items-center gap-1.5 py-1.5 pl-1.5 pr-3")}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            inputRef.current?.focus();
          }
        }}
      >
        {values.map((v) => (
          <span key={v} className="inline-flex h-8 items-center gap-1 rounded-full bg-action pl-3 pr-1 text-sm font-semibold text-white">
            {label(v)}
            {tokenIcon?.(v)}
            <button
              type="button"
              aria-label={`Remove ${label(v)}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onChange(values.filter((x) => x !== v))}
              className="flex size-6 items-center justify-center rounded-full hover:bg-white/20"
            >
              <X className="size-3.5" strokeWidth={3} />
            </button>
          </span>
        ))}
        <div className="flex min-w-32 flex-1 items-center">
          {values.length === 0 ? <Search className="ml-2.5 size-4 shrink-0 text-muted" /> : null}
          <input
            ref={inputRef}
            id={id}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            value={query}
            placeholder={values.length ? addPlaceholder : placeholder}
            onFocus={() => setOpen(true)}
            onBlur={() => {
              setOpen(false);
              setQuery("");
              setActive(-1);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
              setActive(e.target.value.trim() ? 0 : -1);
            }}
            onKeyDown={(e) => {
              if (move(e, () => setOpen(true))) return;
              if (e.key === "Enter") {
                e.preventDefault();
                const o = shown[active >= 0 ? active : 0];
                if (o && (active >= 0 || query.trim())) pick(o);
              } else if (e.key === "Escape") {
                setOpen(false);
              } else if (e.key === "Backspace" && !query && values.length) {
                onChange(values.slice(0, -1));
              }
            }}
            className="h-9 w-full min-w-0 bg-transparent px-2.5 outline-none placeholder:text-muted/70"
          />
        </div>
      </div>
      {open ? (
        <Suggestions
          id={listId}
          options={shown}
          active={active}
          selected={() => false}
          onPick={pick}
          onHover={setActive}
          grouped={!query.trim()}
          empty={values.length && !query.trim() ? "All picked" : empty}
        />
      ) : null}
    </div>
  );
}

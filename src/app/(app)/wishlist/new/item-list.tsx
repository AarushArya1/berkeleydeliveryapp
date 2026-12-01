"use client";

import { useId, useRef, useState } from "react";
import clsx from "clsx";
import { Minus, Plus, X } from "lucide-react";
import { MAX_QTY, parseItem, popularItems, splitItems, suggestItems, type ItemLine } from "@/lib/items";

export const MAX_ITEMS = 25;
const MAX_NAME = 80;

/**
 * The "What do you need?" field: one row per item with a quantity, plus an
 * input at the bottom that autofills from the requester's past items and a
 * list of common ones. Typing a comma, pressing Enter or pasting a list
 * ("bread, milk, 2 soda cans") turns the text into rows.
 */
export function ItemList({
  lines,
  onChange,
  draft,
  onDraftChange,
  store,
  recent,
  placeholder = "e.g. Bread, milk, 2 soda cans",
}: {
  lines: ItemLine[];
  onChange: (lines: ItemLine[]) => void;
  draft: string;
  onDraftChange: (draft: string) => void;
  store?: string;
  recent: string[];
  placeholder?: string;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const full = lines.length >= MAX_ITEMS;
  const typed = parseItem(draft);
  const names = lines.map((l) => l.name);
  const suggestions = draft.trim() ? suggestItems(typed.name, { store, recent, exclude: names }) : [];
  const popular = popularItems(store, names);
  const showList = open && suggestions.length > 0;
  // Inline completion: the rest of the top suggestion, when it continues what was typed.
  const top = suggestions[0];
  const ghost =
    top && typed.name && !draft.endsWith(" ") && top.toLowerCase().startsWith(typed.name.toLowerCase()) ? top.slice(typed.name.length) : "";

  function add(items: ItemLine[]) {
    const next = [...lines];
    for (const item of items) {
      const name = item.name.slice(0, MAX_NAME);
      const same = next.findIndex((l) => l.name.toLowerCase() === name.toLowerCase());
      if (same >= 0) next[same] = { ...next[same], qty: Math.min(MAX_QTY, next[same].qty + item.qty) };
      else if (next.length < MAX_ITEMS) next.push({ name, qty: item.qty });
    }
    onChange(next);
  }

  function commit(text = draft) {
    const items = splitItems(text);
    if (items.length) add(items);
    onDraftChange("");
    setActive(-1);
  }

  function pick(name: string) {
    add([{ name, qty: typed.qty }]);
    onDraftChange("");
    setActive(-1);
    inputRef.current?.focus();
  }

  function update(i: number, patch: Partial<ItemLine>) {
    onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  function remove(i: number) {
    onChange(lines.filter((_, j) => j !== i));
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" && suggestions.length) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a + 1) % suggestions.length);
    } else if (e.key === "ArrowUp" && suggestions.length) {
      e.preventDefault();
      setActive((a) => (a <= 0 ? suggestions.length - 1 : a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault(); // never submit the form from here
      if (showList && active >= 0) pick(suggestions[active]);
      else commit();
    } else if ((e.key === "Tab" || e.key === "ArrowRight") && ghost && e.currentTarget.selectionStart === draft.length) {
      e.preventDefault();
      pick(top);
    } else if (e.key === "Escape") {
      setOpen(false);
      setActive(-1);
    } else if (e.key === "Backspace" && !draft && lines.length) {
      // Backspace on an empty field pulls the last item back in to edit.
      e.preventDefault();
      const last = lines[lines.length - 1];
      onChange(lines.slice(0, -1));
      onDraftChange(last.qty > 1 ? `${last.qty} ${last.name}` : last.name);
    }
  }

  function onType(value: string) {
    // A comma or semicolon finishes an item (unless it's inside parentheses).
    const parts = splitItems(value);
    const unclosed = (value.match(/\(/g)?.length ?? 0) > (value.match(/\)/g)?.length ?? 0);
    if (/[,;]\s*$/.test(value) && !unclosed) {
      commit(value);
    } else if (parts.length > 1 && /[,;\n]/.test(value) && !unclosed) {
      // Pasted a list: everything but a trailing partial becomes rows.
      const endsWithSep = /[,;\n]\s*$/.test(value);
      add(endsWithSep ? parts : parts.slice(0, -1));
      onDraftChange(endsWithSep ? "" : value.split(/[,;\n]/).pop()!.replace(/^\s*(?:and|&)\s+/i, "").trimStart());
    } else {
      onDraftChange(value.slice(0, MAX_NAME + 4));
    }
    setOpen(true);
    setActive(-1);
  }

  return (
    <div>
      <div className="overflow-visible rounded-2xl border border-line bg-white focus-within:border-action focus-within:ring-4 focus-within:ring-action/10">
        {lines.length ? (
          <ul className="divide-y divide-line" aria-label="Items">
            {lines.map((l, i) => (
              <li key={i} className="flex items-center gap-2 py-1.5 pl-4 pr-1.5">
                <input
                  aria-label={`Item ${i + 1}`}
                  value={l.name}
                  onChange={(e) => update(i, { name: e.target.value.slice(0, MAX_NAME) })}
                  onBlur={() => !l.name.trim() && remove(i)}
                  className="min-w-0 flex-1 bg-transparent py-2 font-semibold text-ink outline-none"
                />
                <div className="flex shrink-0 items-center rounded-full bg-lime-50">
                  <button
                    type="button"
                    aria-label={`Fewer ${l.name}`}
                    onClick={() => (l.qty > 1 ? update(i, { qty: l.qty - 1 }) : remove(i))}
                    className="flex size-9 items-center justify-center rounded-full text-lime-900 active:bg-lime-100"
                  >
                    <Minus className="size-4" />
                  </button>
                  <span className="w-5 text-center text-sm font-bold tabular-nums" aria-label={`Quantity ${l.qty}`}>
                    {l.qty}
                  </span>
                  <button
                    type="button"
                    aria-label={`More ${l.name}`}
                    onClick={() => update(i, { qty: Math.min(MAX_QTY, l.qty + 1) })}
                    disabled={l.qty >= MAX_QTY}
                    className="flex size-9 items-center justify-center rounded-full text-lime-900 active:bg-lime-100 disabled:opacity-40"
                  >
                    <Plus className="size-4" />
                  </button>
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${l.name}`}
                  onClick={() => remove(i)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-lime-25 active:bg-lime-50"
                >
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        {!full ? (
          <div className={clsx("relative", lines.length && "border-t border-line")}>
            <div className="relative flex items-center">
              <Plus className="pointer-events-none absolute left-4 size-4 text-muted" />
              {/* Ghost text sits under the input and lines up with what was typed. */}
              <div aria-hidden className="pointer-events-none absolute inset-y-0 left-10 right-4 flex items-center overflow-hidden whitespace-pre text-[16px]">
                <span className="invisible">{draft}</span>
                <span className="text-muted/60">{ghost}</span>
              </div>
              <input
                ref={inputRef}
                id="items"
                role="combobox"
                aria-expanded={showList}
                aria-controls={listId}
                aria-autocomplete="both"
                aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
                autoComplete="off"
                autoCapitalize="sentences"
                enterKeyHint="enter"
                value={draft}
                onChange={(e) => onType(e.target.value)}
                onKeyDown={onKeyDown}
                onFocus={() => setOpen(true)}
                onBlur={() => {
                  setOpen(false);
                  if (draft.trim()) commit();
                }}
                placeholder={lines.length ? "Add another item" : placeholder}
                className="relative h-12 w-full bg-transparent pl-10 pr-4 text-[16px] text-ink outline-none placeholder:text-muted/70"
                autoFocus
              />
            </div>

            {showList ? (
              <ul
                id={listId}
                role="listbox"
                className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-2xl border border-line bg-white py-1 shadow-[0_8px_30px_rgb(22_32_13/0.12)]"
              >
                {suggestions.map((s, i) => (
                  <li
                    key={s}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    // mousedown, not click, so the input doesn't blur and commit the half-typed text first
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pick(s);
                    }}
                    onMouseEnter={() => setActive(i)}
                    className={clsx("flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5", i === active && "bg-lime-25")}
                  >
                    <span>
                      <Highlight text={s} query={typed.name} />
                    </span>
                    {typed.qty > 1 ? <span className="text-xs font-bold text-muted">× {typed.qty}</span> : null}
                    {recent.includes(s) ? <span className="text-xs text-muted">Ordered before</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>

      {!draft && popular.length > 0 && lines.length < 6 ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {popular.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => add([{ name: p, qty: 1 }])}
              className="rounded-full border border-line bg-white px-3 py-1.5 text-sm font-medium text-ink hover:bg-lime-25 active:bg-lime-50"
            >
              + {p}
            </button>
          ))}
        </div>
      ) : null}
      <p className="mt-2 text-xs text-muted">
        {full
          ? `That's the max of ${MAX_ITEMS} items per request.`
          : "Tap return or type a comma after each item. Tap a suggestion to add it."}
      </p>
    </div>
  );
}

/** Bolds the part of a suggestion that matches what was typed. */
function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim().toLowerCase();
  const at = q ? text.toLowerCase().indexOf(q) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <b className="font-bold">{text.slice(at, at + q.length)}</b>
      {text.slice(at + q.length)}
    </>
  );
}

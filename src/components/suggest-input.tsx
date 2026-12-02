"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

export type Suggestion = { value: string; label?: string };

/**
 * Free-text input with a short, scrollable list of suggestions underneath.
 * Used instead of a native <datalist>, whose popup cannot be sized and can cover the whole page.
 */
export function SuggestInput({
  id,
  name,
  defaultValue = "",
  options,
  maxLength,
  className,
}: {
  id: string;
  name: string;
  defaultValue?: string;
  options: Suggestion[];
  maxLength?: number;
  className?: string;
}) {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false); // filter only after typing, so opening shows every choice
  const [active, setActive] = useState(-1);

  const q = value.trim().toLowerCase();
  const hits = typed && q ? options.filter((o) => o.value.toLowerCase().includes(q) || o.label?.toLowerCase().includes(q)) : options;
  const shown = open && hits.length > 0;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  useEffect(() => {
    if (shown && active >= 0) listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [shown, active]);

  function close() {
    setOpen(false);
    setTyped(false);
    setActive(-1);
  }
  function pick(o: Suggestion) {
    setValue(o.value);
    close();
  }

  return (
    <div ref={wrapRef} className="relative">
      <Input
        id={id}
        name={name}
        value={value}
        maxLength={maxLength}
        autoComplete="off"
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
        className={cn("pr-9", className)}
        onChange={(e) => {
          setValue(e.target.value);
          setTyped(true);
          setActive(-1);
          setOpen(true);
        }}
        onClick={() => setOpen(true)}
        onBlur={close}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!shown) return setOpen(true);
            const step = e.key === "ArrowDown" ? 1 : -1;
            setActive((a) => (a + step + hits.length) % hits.length);
          } else if (e.key === "Enter" && shown && hits[active]) {
            e.preventDefault(); // choose the suggestion instead of submitting the form
            pick(hits[active]);
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            close();
          }
        }}
      />
      <ChevronDownIcon aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
      {shown && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-60 min-w-48 overflow-y-auto overscroll-contain rounded-lg border bg-popover p-1 shadow-lg"
        >
          {hits.map((o, i) => (
            <li
              key={o.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onPointerDown={(e) => e.preventDefault()} // keep focus in the input
              onPointerEnter={() => setActive(i)}
              onClick={() => pick(o)}
              className={cn("flex min-h-10 cursor-pointer items-baseline gap-2 rounded-md px-2.5 py-2 text-sm", i === active && "bg-accent text-accent-foreground")}
            >
              <span className="font-medium">{o.value}</span>
              {o.label && <span className="min-w-0 truncate text-xs text-muted-foreground">{o.label}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

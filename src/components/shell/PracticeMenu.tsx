"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Dumbbell, ExternalLink, Gamepad2 } from "lucide-react";
import { FUTURE_FAB_HEROES_URL } from "@/components/practice/FutureFabHeroesPromo";

const itemClass = "flex items-start gap-3 rounded-xl p-3 transition hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none";

/** Applicant header menu: choose the Practice Lab or the Future Fab Heroes game. */
export function PracticeMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Practice: Practice Lab or Future Fab Heroes"
        className="flex h-10 cursor-pointer items-center gap-2 rounded-full border border-white/20 px-3 text-sm font-bold hover:border-gold hover:text-gold"
      >
        <Dumbbell className="h-4 w-4" aria-hidden />
        <span className="hidden lg:inline">Practice</span>
        <ChevronDown className={`h-3.5 w-3.5 transition ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-12 z-50 w-72 rounded-2xl border border-white/10 bg-ink p-2 text-white shadow-xl">
          <Link href="/portal/practice" role="menuitem" className={itemClass} onClick={() => setOpen(false)}>
            <Dumbbell className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden />
            <span>
              <span className="block text-sm font-black">Practice Lab</span>
              <span className="block text-xs text-white/60">Practice assessments: cognitive, judgment, tools, typing</span>
            </span>
          </Link>
          <a href={FUTURE_FAB_HEROES_URL} target="_blank" rel="noopener noreferrer" role="menuitem" className={itemClass} onClick={() => setOpen(false)}>
            <Gamepad2 className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden />
            <span className="flex-1">
              <span className="flex items-center gap-1.5 text-sm font-black">
                Future Fab Heroes <ExternalLink className="h-3.5 w-3.5 opacity-60" aria-hidden />
              </span>
              <span className="block text-xs text-white/60">Free fab-simulation game on Steam</span>
            </span>
          </a>
        </div>
      )}
    </div>
  );
}

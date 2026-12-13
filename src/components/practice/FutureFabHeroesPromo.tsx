import { Cpu, ExternalLink, Gamepad2, Rocket, Shield } from "lucide-react";
import { cn } from "@/lib/utils";

/** Steam store page and official capsule art for Future Fab Heroes (ASU SWAP Hub). */
export const FUTURE_FAB_HEROES_URL =
  "https://store.steampowered.com/app/3839200/Future_Fab_Heroes/";
const CAPSULE_ART =
  "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3839200/a5f395c94298bb5c0c88c6069250245333a52e2e/capsule_616x353.jpg";

const HIGHLIGHTS = [
  { label: "Train in hands-on fab simulations", icon: Cpu },
  { label: "Defend the Mars facility from aliens", icon: Shield },
  { label: "Earn credits, costumes and upgrades", icon: Rocket },
] as const;

/**
 * Invites every applicant, including those in screening, to play Future Fab Heroes,
 * ASU's free semiconductor-manufacturing game on Steam.
 */
export function FutureFabHeroesPromo({
  compact = false,
}: {
  compact?: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-2xl bg-ink text-white shadow-sm">
      <div
        className={cn(
          "grid",
          !compact && "md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]",
        )}
      >
        <a
          href={FUTURE_FAB_HEROES_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="group relative block overflow-hidden"
          aria-label="Future Fab Heroes on Steam"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- remote Steam art, shown as-is */}
          <img
            src={CAPSULE_ART}
            alt="Future Fab Heroes: a student and the robot CHIP-E in a futuristic Mars research facility"
            width={616}
            height={353}
            loading="lazy"
            className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
          />
          <span className="absolute left-3 top-3 rounded-full bg-gold px-3 py-1 text-xs font-black uppercase tracking-wider text-ink shadow">
            Free to play
          </span>
        </a>
        <div className={compact ? "p-5" : "p-6 sm:p-7"}>
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-gold">
            <Gamepad2 className="h-4 w-4" aria-hidden /> While you wait · Play
          </p>
          <p
            className={
              compact ? "mt-2 text-lg font-black" : "mt-2 text-2xl font-black"
            }
          >
            Become a Future Fab Hero
          </p>
          <p className="mt-1 text-sm text-white/70">
            Team up with your robot companion, CHIP-E, at a research facility on
            Mars. Learn semiconductor fabrication, advanced manufacturing and
            next-generation electronics through hands-on simulations built by
            ASU.
          </p>
          {!compact && (
            <ul className="mt-4 grid gap-2">
              {HIGHLIGHTS.map(({ label, icon: Icon }) => (
                <li
                  key={label}
                  className="flex items-center gap-3 rounded-xl bg-white/10 p-3 text-sm font-bold"
                >
                  <Icon className="h-5 w-5 shrink-0 text-gold" aria-hidden />
                  {label}
                </li>
              ))}
            </ul>
          )}
          <a
            href={FUTURE_FAB_HEROES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-gold px-5 py-2.5 text-sm font-black text-ink transition hover:bg-gold/90"
          >
            Play free on Steam <ExternalLink className="h-4 w-4" aria-hidden />
          </a>
        </div>
      </div>
    </div>
  );
}

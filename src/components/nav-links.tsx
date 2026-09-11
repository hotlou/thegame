"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { clsx } from "clsx";

export function NavLinks({
  eventHref,
  eventName,
  bingoHref,
  isAdmin,
  userEmail,
}: {
  eventHref: string | null;
  eventName: string | null;
  bingoHref: string | null;
  isAdmin: boolean;
  userEmail: string | null;
}) {
  const pathname = usePathname() ?? "";

  const linkClass = (href: string, exact?: boolean) =>
    clsx("tg-link", isActive(pathname, href, exact) && "tg-link--active");

  return (
    <nav className="tg-nav">
      <div className="tg-nav__primary">
        <div className="tg-nav__main-links">
          <Link href="/" className={linkClass("/", true)}>
            Events
          </Link>
        </div>
        <div className="tg-nav__utility">
          {isAdmin && (
            <Link href="/admin" className={linkClass("/admin")}>
              Admin
            </Link>
          )}
          {userEmail ? (
            <span className="tg-pill">{userEmail}</span>
          ) : (
            <Link href="/sign-in" className="tg-btn tg-btn--sm">
              Sign in
            </Link>
          )}
        </div>
      </div>

      {eventHref && eventName && (
        <div className="tg-event-subnav">
          <Link href={eventHref} className="tg-event-subnav__title">
            {eventName}
          </Link>
          <div className="tg-event-subnav__links" aria-label="Event navigation">
            <Link href={eventHref} className={linkClass(eventHref, true)}>
              Event
            </Link>
            <Link href={`${eventHref}/leaderboard`} className={linkClass(`${eventHref}/leaderboard`)}>
              Leaderboard
            </Link>
            <Link href={`${eventHref}/entry`} className={linkClass(`${eventHref}/entry`)}>
              My Entry
            </Link>
            {bingoHref && (
              <Link href={bingoHref} className={linkClass(bingoHref)}>
                Bingo
              </Link>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}

function isActive(pathname: string, href: string, exact = false) {
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(href + "/");
}

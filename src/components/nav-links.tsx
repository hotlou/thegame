"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { clsx } from "clsx";

export function NavLinks({
  eventHref,
  eventName,
  isAdmin,
  userEmail,
}: {
  eventHref: string | null;
  eventName: string | null;
  isAdmin: boolean;
  userEmail: string | null;
}) {
  const pathname = usePathname() ?? "";

  const linkClass = (href: string, exact?: boolean) =>
    clsx("tg-link", isActive(pathname, href, exact) && "tg-link--active");

  return (
    <nav className="tg-nav">
      <Link href="/" className={linkClass("/", true)}>
        Events
      </Link>
      {isAdmin && (
        <Link href="/admin" className={linkClass("/admin")}>
          Admin
        </Link>
      )}
      <div className="tg-nav-right">
        {userEmail ? (
          <span className="tg-pill">{userEmail}</span>
        ) : (
          <Link href="/sign-in" className="tg-btn tg-btn--sm">
            Sign in
          </Link>
        )}
      </div>
      {eventHref && eventName && (
        <div className="tg-event-subnav">
          <Link href={eventHref} className="tg-event-subnav__title">
            {eventName}
          </Link>
          <div className="tg-event-subnav__links">
            <Link href={eventHref} className={linkClass(eventHref, true)}>
              Event
            </Link>
            <Link href={`${eventHref}/leaderboard`} className={linkClass(`${eventHref}/leaderboard`)}>
              Leaderboard
            </Link>
            <Link href={`${eventHref}/entry`} className={linkClass(`${eventHref}/entry`)}>
              My Entry
            </Link>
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

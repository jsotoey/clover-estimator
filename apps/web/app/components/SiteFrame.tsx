/** The shop's website look for customer pages (booking and "your visit"): dark top bar with logo and phone, and a footer with Explore / Contact / Hours. */
export interface FrameInfo { name: string; accent: string; glass: boolean; phone: string | null; website: string | null; hours: string[] }

const digits = (s: string) => s.replace(/\D/g, "");
const NAV = ["Services", "Gallery", "Team", "Reviews", "Contact"];
const CYAN = "#63D0EA";

export function SiteTopBar({ info }: { info: FrameInfo }) {
  const [first, ...rest] = info.name.toUpperCase().split(" ");
  const grad = info.glass ? "linear-gradient(135deg,#2E9BD6,#63D0EA)" : info.accent;
  const site = info.website?.replace(/\/$/, "");
  return (
    <div className="relative border-b border-white/10">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-5 py-3 sm:px-8">
        <a href={site ?? "#"} className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] text-[15px] font-extrabold text-[#04212E]" style={{ background: grad }}>{info.name.trim()[0]?.toUpperCase() ?? "•"}</span>
          <span className="truncate text-[12px] font-bold tracking-[0.12em] text-white"><span style={{ color: info.glass ? CYAN : "#fff" }}>{first}</span> {rest.join(" ")}</span>
        </a>
        {site && (
          <nav className="hidden items-center gap-1 text-[13px] text-white/70 md:flex" aria-label="Website">
            {NAV.map((n) => <a key={n} href={`${site}/#${n.toLowerCase()}`} className="rounded-lg px-3 py-1.5 hover:bg-white/10 hover:text-white">{n}</a>)}
          </nav>
        )}
        {info.phone && (
          <a href={`tel:${digits(info.phone)}`} className="shrink-0 rounded-full px-4 py-2 text-[13px] font-bold text-[#04212E]" style={{ background: grad }}>{info.phone}</a>
        )}
      </div>
    </div>
  );
}

export function SiteFooter({ info }: { info: FrameInfo }) {
  const site = info.website?.replace(/\/$/, "");
  const head = "text-[11px] font-bold uppercase tracking-[0.14em]";
  return (
    <footer className="mt-10 bg-[#080b10] text-white/70">
      <div className="mx-auto grid max-w-5xl gap-6 px-5 py-8 text-[14px] sm:grid-cols-3 sm:px-8">
        <div>
          <p className={head} style={{ color: info.glass ? CYAN : "#fff" }}>Explore</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {site ? NAV.slice(0, 4).map((n) => <li key={n}><a href={`${site}/#${n.toLowerCase()}`} className="hover:text-white">{n}</a></li>) : <li>{info.name}</li>}
          </ul>
        </div>
        <div>
          <p className={head} style={{ color: info.glass ? CYAN : "#fff" }}>Contact</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {info.phone && <li><a href={`tel:${digits(info.phone)}`} className="hover:text-white">{info.phone}</a></li>}
            {site && <li><a href={site} className="hover:text-white">{site.replace(/^https:\/\//, "")}</a></li>}
          </ul>
        </div>
        {info.hours.length > 0 && (
          <div>
            <p className={head} style={{ color: info.glass ? CYAN : "#fff" }}>Hours</p>
            <ul className="mt-2 flex flex-col gap-1.5">{info.hours.map((h) => <li key={h}>{h}</li>)}</ul>
          </div>
        )}
      </div>
      <p className="border-t border-white/10 px-5 py-4 text-center text-xs text-white/50">{info.name} · Powered by Fixro</p>
    </footer>
  );
}

/** The dark hero band: top bar, then the page's title. */
export function SiteHero({ info, kicker, title, children }: { info: FrameInfo; kicker?: string; title: string; children?: React.ReactNode }) {
  return (
    <header className="relative overflow-hidden bg-[#080b10] text-white">
      <div className="absolute inset-0 bg-[radial-gradient(90%_140%_at_100%_0%,rgba(46,155,214,0.45),transparent_60%),radial-gradient(60%_100%_at_0%_100%,rgba(99,208,234,0.12),transparent_60%)]" aria-hidden="true" />
      <div className="relative">
        <SiteTopBar info={info} />
        <div className="mx-auto max-w-5xl px-5 pb-8 pt-7 sm:px-8 sm:pb-10 sm:pt-9">
          {kicker && <p className="text-sm font-semibold tracking-wide text-white/70">{kicker}</p>}
          <h1 className="mt-1 text-[30px] font-bold leading-[1.1] sm:text-[40px]">{title}</h1>
          {children}
        </div>
      </div>
    </header>
  );
}

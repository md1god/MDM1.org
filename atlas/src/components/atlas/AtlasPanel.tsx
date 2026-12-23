import { useEffect, useMemo, useRef } from "react";
import { ChevronDown, LocateFixed, Pause, RotateCw, Search, X } from "lucide-react";
import { findPlace, formatCoord, places } from "@/data/places";
import { useGlobe } from "@/lib/globe-store";

export function AtlasPanel() {
  const activeId = useGlobe((state) => state.activeId);
  const autoRotate = useGlobe((state) => state.autoRotate);
  const query = useGlobe((state) => state.query);
  const sheetOpen = useGlobe((state) => state.sheetOpen);
  const setQuery = useGlobe((state) => state.setQuery);
  const setSheetOpen = useGlobe((state) => state.setSheetOpen);
  const setAutoRotate = useGlobe((state) => state.setAutoRotate);
  const requestFocus = useGlobe((state) => state.requestFocus);
  const requestHome = useGlobe((state) => state.requestHome);
  const listRef = useRef<HTMLDivElement>(null);

  const active = findPlace(activeId);
  const needle = query.trim();
  const filtered = useMemo(() => {
    if (!needle) return places;
    return places.filter(
      (place) => place.name.includes(needle) || place.region.includes(needle) || place.blurb.includes(needle),
    );
  }, [needle]);

  useEffect(() => {
    if (!activeId || !listRef.current) return;
    const node = listRef.current.querySelector<HTMLElement>(`#place-${activeId}`);
    node?.scrollIntoView({ block: "nearest" });
  }, [activeId, sheetOpen]);

  return (
    <aside
      data-open={sheetOpen ? "true" : "false"}
      className="atlas-panel glass-panel absolute z-20 flex flex-col overflow-hidden rounded-2xl"
    >
      <header className="flex items-start justify-between gap-3 px-4 pt-4 pb-3">
        <div className="flex items-center gap-3">
          <span className="mark" aria-hidden="true" />
          <div>
            <p className="text-xs font-medium text-primary">أطلس حي</p>
            <h1 className="text-2xl font-semibold leading-tight">أطلس</h1>
          </div>
        </div>
        <button
          type="button"
          className="press flex size-11 items-center justify-center rounded-full border border-border text-fg md:hidden"
          aria-expanded={sheetOpen}
          aria-controls="place-list"
          onClick={() => setSheetOpen(!sheetOpen)}
        >
          <ChevronDown className={`size-5 transition-transform duration-200 ${sheetOpen ? "rotate-180" : ""}`} />
          <span className="sr-only">{sheetOpen ? "طي قائمة المواقع" : "فتح قائمة المواقع"}</span>
        </button>
      </header>

      <p className="px-4 pb-3 text-sm leading-relaxed text-muted">
        اسحب الكرة لتلفّها. اضغط علامة مضيئة، أو اختر مدينة، فتطير الكاميرا إليها بهدوء.
      </p>

      <div className="px-4 pb-3">
        <label className="flex min-h-11 items-center gap-2 rounded-full border border-border bg-bg/40 px-3">
          <Search className="size-4 shrink-0 text-muted" aria-hidden="true" />
          <span className="sr-only">بحث</span>
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSheetOpen(true);
            }}
            placeholder="ابحث عن مدينة"
            className="w-full bg-transparent text-sm text-fg outline-none placeholder:text-muted"
          />
          {query ? (
            <button
              type="button"
              className="press flex size-8 items-center justify-center rounded-full text-muted"
              onClick={() => setQuery("")}
              aria-label="مسح البحث"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </label>
      </div>

      <div className="mx-4 mb-3 rounded-xl border border-border bg-bg/35 px-3 py-3">
        {active ? (
          <>
            <p className="text-xs text-primary">{active.region}</p>
            <p className="text-lg font-medium leading-snug">{active.name}</p>
            <p className="mt-1 text-sm text-muted">{active.blurb}</p>
            <p className="mt-2 text-xs tracking-wide text-accent">{formatCoord(active.lat, active.lng)}</p>
          </>
        ) : (
          <>
            <p className="text-sm font-medium">لم يُحدَّد موقع بعد</p>
            <p className="mt-1 text-sm text-muted">الكرة تدور حول جزيرة العرب حتى تختار مكاناً.</p>
          </>
        )}
      </div>

      <div
        id="place-list"
        ref={listRef}
        className={`atlas-scroll min-h-0 flex-col gap-1 overflow-y-auto px-3 pb-2 ${sheetOpen ? "flex" : "hidden"} md:flex`}
      >
        {filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-muted">لا توجد مدينة بهذا الاسم.</p>
        ) : (
          filtered.map((place) => {
            const selected = place.id === activeId;
            return (
              <button
                key={place.id}
                id={`place-${place.id}`}
                type="button"
                aria-pressed={selected}
                onClick={() => requestFocus(place.id)}
                className={`press flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-start transition-colors duration-200 ${
                  selected ? "bg-primary/15 text-fg ring-1 ring-primary" : "text-fg hover:bg-fg/5"
                }`}
              >
                <span
                  className={`pin size-2 shrink-0 rounded-full bg-accent ${selected ? "pin-hot" : "opacity-70"}`}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{place.name}</span>
                  <span className="block truncate text-xs text-muted">{place.region}</span>
                </span>
              </button>
            );
          })
        )}
      </div>

      <footer className="mt-auto flex gap-2 border-t border-border p-3">
        <button
          type="button"
          aria-pressed={autoRotate}
          onClick={() => setAutoRotate(!autoRotate)}
          className="press flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full border border-border px-3 text-sm text-fg"
        >
          {autoRotate ? <Pause className="size-4 text-primary" /> : <RotateCw className="size-4 text-accent" />}
          {autoRotate ? "إيقاف الدوران" : "استئناف الدوران"}
        </button>
        <button
          type="button"
          onClick={requestHome}
          className="press flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-bg"
        >
          <LocateFixed className="size-4" />
          المنظر الأول
        </button>
      </footer>
    </aside>
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { AtlasPanel } from "@/components/atlas/AtlasPanel";
import { useGlobe } from "@/lib/globe-store";

const GlobeView = lazy(() =>
  import("@/components/globe/GlobeView").then((mod) => ({ default: mod.GlobeView })),
);

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  const [live, setLive] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    useGlobe.getState().setReducedMotion(reduced);
    setLive(true);
  }, []);

  return (
    <main className="relative h-dvh overflow-hidden bg-bg text-fg">
      <div className="absolute inset-0 touch-none">
        {live ? (
          <Suspense fallback={null}>
            <GlobeView />
          </Suspense>
        ) : null}
      </div>
      <div className="vignette pointer-events-none absolute inset-0 z-10" />
      <LoadVeil />
      <AtlasPanel />
    </main>
  );
}

function LoadVeil() {
  const ready = useGlobe((state) => state.sceneReady);
  if (ready) return null;

  return (
    <div className="pointer-events-none absolute inset-x-0 top-4 z-30 flex justify-center">
      <p className="rounded-full border border-border bg-surface/90 px-4 py-2 text-sm text-fg">تجهيز الأرض</p>
    </div>
  );
}

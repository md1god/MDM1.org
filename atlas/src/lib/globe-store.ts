import { create } from "zustand";

type FlightKind = "place" | "home";

type GlobeState = {
  activeId: string | null;
  autoRotate: boolean;
  reducedMotion: boolean;
  flightKind: FlightKind;
  flightToken: number;
  interactToken: number;
  query: string;
  sheetOpen: boolean;
  sceneReady: boolean;
  setReducedMotion: (value: boolean) => void;
  setQuery: (query: string) => void;
  setSheetOpen: (open: boolean) => void;
  setSceneReady: (ready: boolean) => void;
  setAutoRotate: (value: boolean) => void;
  requestFocus: (id: string) => void;
  requestHome: () => void;
  onUserInteract: () => void;
};

export const useGlobe = create<GlobeState>((set, get) => ({
  activeId: null,
  autoRotate: true,
  reducedMotion: false,
  flightKind: "home",
  flightToken: 0,
  interactToken: 0,
  query: "",
  sheetOpen: false,
  sceneReady: false,
  setReducedMotion: (reducedMotion) =>
    set({ reducedMotion, autoRotate: reducedMotion ? false : get().autoRotate }),
  setQuery: (query) => set({ query }),
  setSheetOpen: (sheetOpen) => set({ sheetOpen }),
  setSceneReady: (sceneReady) => set({ sceneReady }),
  setAutoRotate: (autoRotate) => set({ autoRotate }),
  requestFocus: (id) =>
    set({
      activeId: id,
      autoRotate: false,
      flightKind: "place",
      flightToken: get().flightToken + 1,
      sheetOpen: get().sheetOpen,
    }),
  requestHome: () =>
    set({
      activeId: null,
      autoRotate: !get().reducedMotion,
      flightKind: "home",
      flightToken: get().flightToken + 1,
    }),
  onUserInteract: () =>
    set({
      autoRotate: false,
      interactToken: get().interactToken + 1,
    }),
}));

import { ThemeProvider } from "./contexts/ThemeContext";

import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@ui/components/ui/sheet";
import { ScrollArea } from "@ui/components/ui/scroll-area";
import { startTransition, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Toaster } from "@ui/components/ui/sonner";

import { FontChanger } from "@ui/components/font-changer";
import { Devtools } from "@ui/components/devtools";
import { Downloader } from "@ui/components/downloader";
import { AutoBestQuality } from "@ui/components/auto-best-quality";
import { DiscordRPC } from "@ui/components/discord-rpc";
import { Settings } from "@ui/components/settings";
import { AutoLiker } from "@ui/components/auto-liker";
import { ExperimentsToggle } from "@ui/components/experiments-toggle";
import { ScaleChanger } from "@ui/components/scale-changer";
import { CustomThemes } from "@ui/components/custom-themes";
import { NewYearSnowfall, NewYearSnowfallAnimation } from "@ui/components/snowfall-animation";
import { Lyrics } from "@ui/components/lyrics";
import { ImmersivePlayer } from "@ui/components/immersive-player";
import { AppAnimations } from "@ui/components/app-animations";
import { Visualizer } from "@ui/components/visualizer";
import { AmbientAppearance } from "@ui/components/ambient-appearance";
import { StatsEntry, StatsSettings } from "@ui/components/stats";
import { ListenTogetherEntry } from "@ui/components/listen-together-entry";
import { ListenTogetherIsland } from "@ui/components/listen-together-island";
import { Updates } from "@ui/components/updates";
import { UpdateIsland } from "@ui/components/update-island";
import { bindNativeSidebar } from "./sidebar/native-sidebar";
import { bindCatalog } from "./catalog";
import { bindPlayerBar } from "./playerbar";
import { AudioLabPanel } from "../audio-lab/panel";
import { TimeLabPanel } from "../time-lab/panel";
import { TransitionPanel } from "../transition-engine/panel";

import { Button } from "./components/ui/button";
import { MenuIcon } from "@ui/components/design/design";

import { ArrowLeft } from "lucide-react";

function SettingsSections({ devtoolsEnabled }: { devtoolsEnabled: boolean }) {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (phase === 2) return;
    // Let the dialog reach its first frame before the settings mount and read their values.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => startTransition(() => setPhase(phase + 1)));
    });
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  return (
    <div className="ymd-cascade flex flex-col gap-2 px-3 py-3" aria-busy={phase < 2}>
      {phase >= 1 && (
        <>
          <Downloader />
          <Updates />
          <NewYearSnowfall />
          <DiscordRPC />
          <AutoLiker />
          <Lyrics />
        </>
      )}
      {phase >= 2 && (
        <>
          <Visualizer />
          <AmbientAppearance />
          <StatsSettings />
          <ImmersivePlayer />
          <AppAnimations />
          <CustomThemes />
          <FontChanger />
          <ScaleChanger />
          <AutoBestQuality />
          <Settings />
          <Devtools />
          {devtoolsEnabled && <ExperimentsToggle />}
        </>
      )}
    </div>
  );
}

export default function App() {
  const [sidebarTools] = useState(() => {
    const element = document.createElement("div");
    element.className = "yavibe-sidebar-tools";
    return element;
  });
  const [sidebarOverlays] = useState(() => {
    const element = document.createElement("div");
    element.className = "yavibe-sidebar-overlays";
    return element;
  });
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [devtoolsEnabled, setDevtoolsEnabled] = useState(false);

  useEffect(() => bindNativeSidebar(sidebarTools, sidebarOverlays), [sidebarTools, sidebarOverlays]);
  useEffect(bindCatalog, []);
  useEffect(bindPlayerBar, []);

  useEffect(() => {
    let active = true;
    void window.yandexMusicMod.getStorageValue("devtools/enabled").then((value: unknown) => {
      if (active) setDevtoolsEnabled(Boolean(value));
    });
    const unsubscribe = window.yandexMusicMod.onStorageChanged((key: string, value: unknown) => {
      if (key === "devtools/enabled") setDevtoolsEnabled(Boolean(value));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return (
    <ThemeProvider>
      <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
        {createPortal(
          <>
            <div id="mod-listen-together-container">
              <ListenTogetherEntry />
            </div>
            <div id="mod-stats-container">
              <StatsEntry />
            </div>
            <div id="mod-sheet-container">
              <SheetTrigger
                className="ymd-nav-btn yavibe-sidebar-action yavibe-glass-button"
                aria-label="Настройки YAVIBE"
                data-yavibe-tooltip="Настройки YAVIBE"
                data-open={isSheetOpen}
              >
                <MenuIcon />
                <span className="yavibe-sidebar-label">Настройки YAVIBE</span>
              </SheetTrigger>
            </div>
          </>,
          sidebarTools,
        )}
        <SheetContent
          side="left"
          className="ymd-sheet yavibe-ui-panel yavibe-ui-theme"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {/* Шапка */}
          <div className="ymd-sheet-head yavibe-section-head flex items-start gap-3 px-5 pt-5 pb-4">
            <div className="min-w-0 flex-1">
              <SheetTitle className="ymd-sheet-title yavibe-section-title">Настройки YAVIBE</SheetTitle>
              <SheetDescription className="mt-1.5">
                <span className="ymd-version">v{import.meta.env.VITE_MOD_VERSION}</span>
              </SheetDescription>
            </div>
          </div>

          {/* Разделы */}
          <ScrollArea className="min-h-0 flex-1" viewportClassName="[&>div]:block!">
            <SettingsSections devtoolsEnabled={devtoolsEnabled} />
          </ScrollArea>

          {/* Низ */}
          <div className="ymd-sheet-footer p-3">
            <Button variant="outline" className="yavibe-control w-full" onClick={() => setIsSheetOpen(false)}>
              <ArrowLeft />
              Назад
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      {createPortal(
        <>
          <Toaster position="bottom-right" />
          <NewYearSnowfallAnimation />
        </>,
        sidebarOverlays,
      )}
      {createPortal(<ListenTogetherIsland />, document.body)}
      <UpdateIsland />
      <AudioLabPanel />
      <TimeLabPanel />
      <TransitionPanel />
    </ThemeProvider>
  );
}

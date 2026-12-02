import { ThemeProvider } from "./contexts/ThemeContext";

import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@ui/components/ui/sheet";
import { ScrollArea } from "@ui/components/ui/scroll-area";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Toaster } from "@ui/components/ui/sonner";

import { Playground } from "@ui/components/playground";
import { IPChecker } from "@ui/components/ip-checker";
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
import { StatsEntry, StatsSettings } from "@ui/components/stats";
import { ListenTogetherEntry } from "@ui/components/listen-together-entry";
import { ListenTogetherIsland } from "@ui/components/listen-together-island";
import { Updates } from "@ui/components/updates";
import { UpdateIsland } from "@ui/components/update-island";

import { Button } from "./components/ui/button";
import { MenuIcon } from "@ui/components/design/design";

import { ArrowLeft } from "lucide-react";

const IS_DEV = false;

export default function App() {
  const [mountNode, setMountNode] = useState<HTMLDivElement | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(IS_DEV);
  const [devtoolsEnabled, setDevtoolsEnabled] = useState(false);

  useEffect(() => {
    (async () => {
      setDevtoolsEnabled((await window.yandexMusicMod.getStorageValue("devtools/enabled")) || false);
    })();

    window.yandexMusicMod.onStorageChanged((key: string, value: any) => {
      if (key.includes("devtools/enabled")) setDevtoolsEnabled(value);
    });
  }, []);

  useEffect(() => {
    const targetSelector = 'div[class*="NavbarDesktopUserWidget_userProfileContainer"]';
    const containerId = "mod-sheet-container";

    const checkAndPlaceButton = () => {
      const targetElement = IS_DEV ? document.body : document.querySelector(targetSelector);
      let container = document.getElementById(containerId) as HTMLDivElement | null;

      if (targetElement) {
        if (!container) {
          container = document.createElement("div");
          container.id = containerId;
          container.style.display = "flex";
          container.style.justifyContent = "center";

          targetElement.parentNode?.insertBefore(container, targetElement);
        }
        setMountNode(container);
      } else {
        if (container) {
          container.remove();
        }
        setMountNode(null);
      }
    };

    checkAndPlaceButton();

    const observer = new MutationObserver(checkAndPlaceButton);

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    return () => {
      observer.disconnect();
      const container = document.getElementById(containerId);
      if (container) {
        container.remove();
      }
    };
  }, []);

  const sheetTrigger = (
    <>
      <SheetTrigger className="ymd-nav-btn" data-open={isSheetOpen}>
        <MenuIcon />
        <span className="trigger-text hidden lg:inline">Меню мода</span>
        <Toaster position="bottom-right" />
      </SheetTrigger>

      <NewYearSnowfallAnimation />
    </>
  );

  return (
    <ThemeProvider>
      <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
        {mountNode && createPortal(sheetTrigger, mountNode)}
        <SheetContent
          side="left"
          className="ymd-sheet inset-y-auto top-[calc(var(--ym-spacer-size-xxxl,0px)+8px)] bottom-3 left-3 h-auto w-[min(460px,calc(100%-24px))] gap-0 overflow-hidden rounded-[22px] border border-border shadow-[0_30px_80px_-20px_rgb(0_0_0/0.6)] lg:w-[460px] lg:max-w-[460px]"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {/* Шапка */}
          <div className="ymd-sheet-head flex items-start gap-3 px-5 pt-6 pb-5">
            <div className="min-w-0 flex-1">
              <SheetTitle className="ymd-sheet-title">
                Меню мода<i>.</i>
              </SheetTitle>
              <SheetDescription className="mt-3 flex items-center gap-2 text-[13.5px]">
                YAVIBE
                <span className="ymd-version">v{import.meta.env.VITE_MOD_VERSION}</span>
              </SheetDescription>
            </div>
          </div>

          {/* Разделы */}
          <ScrollArea className="min-h-0 flex-1" viewportClassName="[&>div]:block!">
            <div className="ymd-cascade flex flex-col gap-2 px-3 pt-1 pb-3">
              {/* Проверка IP адреса на геолокацию, отключил за ненадобностью */}
              {/* {devtoolsEnabled && <IPChecker />} */}

              <Downloader />
              <Updates />
              <NewYearSnowfall />
              <DiscordRPC />
              <AutoLiker />
              <Lyrics />
              <Visualizer />
              <StatsSettings />
              <ImmersivePlayer />
              <AppAnimations />
              <CustomThemes />
              <FontChanger />
              <ScaleChanger />
              <AutoBestQuality />

              <Settings />
              <Devtools />

              {devtoolsEnabled && (
                <>
                  <ExperimentsToggle />
                  {/* <Playground /> */}
                </>
              )}
            </div>
          </ScrollArea>

          {/* Низ */}
          <div className="border-t border-border p-3">
            <Button variant="ghost" size="lg" className="w-full" onClick={() => setIsSheetOpen(false)}>
              <ArrowLeft />
              Назад
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Отдельные кнопки и панели работают при закрытом меню мода */}
      <ListenTogetherEntry />
      <StatsEntry />
      {createPortal(<ListenTogetherIsland />, document.body)}
      <UpdateIsland />
    </ThemeProvider>
  );
}

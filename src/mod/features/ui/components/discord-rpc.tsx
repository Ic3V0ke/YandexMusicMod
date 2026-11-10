import { useEffect, useState } from "react";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { SwitchRow } from "@ui/components/ui/switch-row";

import { FaDiscord } from "react-icons/fa";
import { Info } from "lucide-react";
import { Alert } from "@ui/components/ui/alert";

export function DiscordRPC() {
  const [discordRPCEnabled, setDiscordRPCEnabled] = useState(true);

  useEffect(() => {
    (async () => {
      setDiscordRPCEnabled(
        (await window.yandexMusicMod.getStorageValue("discordRPC/enabled")) === false ? false : true,
      );
    })();
  }, []);

  return (
    <ExpandableCard
      title="Интеграция с Discord"
      subtitle="Что вы слушаете — прямо в профиле"
      badge={discordRPCEnabled ? "Вкл" : undefined}
      icon={<FaDiscord />}
    >
      <div className="flex flex-col gap-3 pt-2 px-3">
        <div className="flex flex-col">
          <SwitchRow
            id="discord-rpc-toggle"
            label="Показывать текущий трек в профиле Discord"
            checked={discordRPCEnabled}
            onCheckedChange={(enabled) => {
              setDiscordRPCEnabled(enabled);
              window.yandexMusicMod.setStorageValue("discordRPC/enabled", enabled);
            }}
          />
        </div>

        <Alert variant="default" className="cursor-default">
          <Info />
          <div className="text-sm text-muted-foreground">
            Статус не появляется? Запустите Яндекс Музыку от имени администратора.
          </div>
        </Alert>
      </div>
    </ExpandableCard>
  );
}

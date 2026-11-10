import { useEffect, useState } from "react";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { SwitchRow } from "@ui/components/ui/switch-row";
import { Alert, AlertDescription } from "@ui/components/ui/alert";

import { Info, Code } from "lucide-react";

export function Devtools() {
  const [devtoolsEnabled, setDevtoolsEnabled] = useState(false);
  const [systemToolbarEnabled, setSystemToolbarEnabled] = useState(false);

  useEffect(() => {
    (async () => {
      setDevtoolsEnabled((await window.yandexMusicMod.getStorageValue("devtools/enabled")) || false);
      setSystemToolbarEnabled((await window.yandexMusicMod.getStorageValue("devtools/systemToolbar")) || false);
    })();
  }, []);

  return (
    <ExpandableCard
      title="Для разработчиков"
      subtitle="Нужен перезапуск приложения"
      badge={devtoolsEnabled ? "Dev" : undefined}
      icon={<Code />}
    >
      <div className="flex flex-col gap-3 pt-2 px-3">
        <div className="flex flex-col">
          <SwitchRow
            id="devtools-toggle"
            label="Включить режим разработчика"
            checked={devtoolsEnabled}
            onCheckedChange={(enabled) => {
              setDevtoolsEnabled(enabled);
              window.yandexMusicMod.setStorageValue("devtools/enabled", enabled);
            }}
          />
          <SwitchRow
            id="systemToolbar-toggle"
            label="Включить системную рамку окна"
            checked={systemToolbarEnabled}
            onCheckedChange={(enabled) => {
              setSystemToolbarEnabled(enabled);
              window.yandexMusicMod.setStorageValue("devtools/systemToolbar", enabled);
            }}
          />
        </div>

        <Alert variant="default" className="cursor-default">
          <Info />
          <AlertDescription>Изменения применятся после перезапуска Яндекс Музыки</AlertDescription>
        </Alert>
      </div>
    </ExpandableCard>
  );
}

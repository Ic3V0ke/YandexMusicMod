import { useEffect, useState } from "react";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { SwitchRow } from "@ui/components/ui/switch-row";

import { Volume2 } from "lucide-react";

export function AutoBestQuality() {
  const [autoBestQualityEnabled, setAutoBestQualityEnabled] = useState(true);

  useEffect(() => {
    (async () => {
      setAutoBestQualityEnabled(
        (await window.yandexMusicMod.getStorageValue("autoBestQuality/enabled")) === false ? false : true,
      );
    })();
  }, []);

  return (
    <ExpandableCard
      title="Авто-выбор качества"
      subtitle="Сразу включать лучшее звучание"
      badge={autoBestQualityEnabled ? "HQ" : undefined}
      icon={<Volume2 />}
    >
      <div className="flex flex-col pt-2 px-3">
        <SwitchRow
          id="auto-quality-toggle"
          label="Высокое качество музыки по умолчанию"
          checked={autoBestQualityEnabled}
          onCheckedChange={(enabled) => {
            setAutoBestQualityEnabled(enabled);
            window.yandexMusicMod.setStorageValue("autoBestQuality/enabled", enabled);
          }}
        />
      </div>
    </ExpandableCard>
  );
}

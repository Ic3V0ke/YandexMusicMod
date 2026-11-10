import { useState } from "react";
import { Music } from "lucide-react";

import { cn } from "@ui/lib/utils";

/** Обложка с плавным появлением и заглушкой, пока картинка грузится или недоступна */
export function Cover(props: {
  src: string | undefined;
  alt?: string;
  round?: boolean;
  className?: string;
  iconClassName?: string;
}) {
  // Храним ссылку, а не флаг: при смене обложки состояние сбрасывается само
  const [loadedSrc, setLoadedSrc] = useState<string | undefined>();
  const [failedSrc, setFailedSrc] = useState<string | undefined>();

  return (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden bg-linear-to-br from-white/15 to-white/5",
        props.round ? "rounded-full" : "rounded-xl",
        props.className,
      )}
    >
      <div className="absolute inset-0 grid place-items-center text-white/35" aria-hidden="true">
        <Music className={cn("size-1/3", props.iconClassName)} />
      </div>
      {props.src && failedSrc !== props.src && (
        <img
          src={props.src}
          alt={props.alt ?? ""}
          loading="lazy"
          decoding="async"
          draggable={false}
          data-loaded={loadedSrc === props.src}
          className="ymm-stats-img absolute inset-0 size-full object-cover"
          onLoad={() => setLoadedSrc(props.src)}
          onError={() => setFailedSrc(props.src)}
        />
      )}
    </div>
  );
}

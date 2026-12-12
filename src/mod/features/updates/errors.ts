export type UpdateFailureKind = "network" | "timeout" | "http" | "invalid-release";
export type UpdatePhase = "check" | "download" | "install";

export class UpdateFailure extends Error {
  constructor(readonly kind: UpdateFailureKind, readonly httpStatus?: number) {
    super(kind);
    this.name = "UpdateFailure";
  }
}

/** User messages and redaction share one classification. Do not retain response bodies, URLs or IPC error strings. */
export function describeUpdateFailure(error: unknown, phase: UpdatePhase, offline: boolean) {
  const name = error instanceof Error ? error.name : "";
  const kind = error instanceof UpdateFailure ? error.kind :
    name === "AbortError" || name === "TimeoutError" ? "timeout" : "unexpected";
  const httpStatus = error instanceof UpdateFailure && Number.isInteger(error.httpStatus) &&
    (error.httpStatus ?? 0) >= 100 && (error.httpStatus ?? 0) <= 599 ? error.httpStatus : undefined;

  let message: string;
  if (kind === "timeout") message = "Превышено время ожидания. Попробуй ещё раз.";
  else if (offline && (kind === "network" || kind === "unexpected") && phase !== "install") {
    message = "Нет подключения к сети. Проверь интернет и попробуй снова.";
  } else if (kind === "network") message = "Не удалось связаться с сервером обновлений.";
  else if (kind === "http" && (httpStatus === 429 || (httpStatus ?? 0) >= 500)) {
    message = "Сервер обновлений временно недоступен. Попробуй позже.";
  } else if (kind === "invalid-release") message = "В последнем релизе нет подходящего установщика.";
  else if (phase === "download") message = "Не удалось скачать установщик.";
  else if (phase === "install") message = "Не удалось запустить установщик.";
  else message = "Не удалось проверить обновления. Попробуй ещё раз.";

  return { message, diagnostic: { phase, kind, ...(httpStatus === undefined ? {} : { httpStatus }) } };
}

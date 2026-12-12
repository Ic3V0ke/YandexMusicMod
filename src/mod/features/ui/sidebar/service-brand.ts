/** Design boundary for the service header. The native logo and its actions have a single owner. */
export function bindServiceBrand(sidebar: HTMLElement): HTMLElement | null {
  const link = Array.from(sidebar.querySelectorAll<HTMLAnchorElement>('a[href="/"]')).find(
    (candidate) => !candidate.closest("nav, [data-test-id=PIN_LIST]"),
  );
  if (!link?.parentElement) return null;

  const header = link.parentElement;
  if (header.dataset.yavibeServiceBrand !== "yandex") header.dataset.yavibeServiceBrand = "yandex";
  link.toggleAttribute("data-yavibe-service-logo", true);
  return header;
}

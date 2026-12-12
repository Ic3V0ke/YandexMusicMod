export function Toggle({ checked, onChange, children, disabled, labelHidden }: {
  checked: boolean; onChange: (value: boolean) => void; children: string; disabled?: boolean; labelHidden?: boolean;
}) {
  return (
    <button className="yal-toggle" type="button" role="switch" aria-checked={checked} disabled={disabled}
      onClick={() => onChange(!checked)}>
      <span className="yal-switch-track" aria-hidden="true"><span /></span>
      <span className={labelHidden ? "sr-only" : undefined}>{children}</span>
    </button>
  );
}

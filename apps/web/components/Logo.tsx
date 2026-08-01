const MARK_PATH =
  "M8 4h3.2c2.6 0 4.8 2 4.8 4.5S13.8 13 11.2 13H10v7H8V4zm2 2v5h1.2c1.5 0 2.8-1.1 2.8-2.5S12.7 6 11.2 6H10z";

export function LogoMark({ size = 30 }: { readonly size?: number }): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Pravvar">
      <rect width="64" height="64" rx="14" fill="#0d9488" />
      <path fill="#f0fdfa" fillRule="evenodd" transform="translate(32 32) scale(2) translate(-12 -12)" d={MARK_PATH} />
    </svg>
  );
}

export function Logo({ size = 30 }: { readonly size?: number }): React.ReactElement {
  return (
    <span className="logo">
      <LogoMark size={size} />
      <span className="brand-name">
        Prav<span>var</span>
      </span>
    </span>
  );
}

export function EnvBanner({ missing }: { missing: readonly string[] }): React.ReactElement {
  return (
    <div className="banner">
      Server-side credentials not configured: <span className="mono">{missing.join(", ")}</span>. Add them to
      <span className="mono"> apps/web/.env.local</span> (copy from{" "}
      <span className="mono">.env.example</span>) and restart <span className="mono">pnpm --filter @pravvar/web dev</span>.
    </div>
  );
}

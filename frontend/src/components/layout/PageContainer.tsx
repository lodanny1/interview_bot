// Shared page spacing. Change it here to change every page that uses it.
export function PageContainer({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex w-full flex-col gap-8 p-8 md:p-10">{children}</div>
  );
}

export function PageHeader({
  title,
  subtitle,
  aside,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-6">
      <div>
        <h1 className="text-4xl font-bold tracking-tight text-primary">
          {title}
        </h1>
        {subtitle && (
          <div className="mt-2 text-lg text-tertiary">{subtitle}</div>
        )}
      </div>
      {aside}
    </header>
  );
}

import { BackButton } from '@/components/BackButton';

/**
 * Standard header for every screen: Back button, title, subtitle and actions.
 * `back` is where "Back" goes when there is no browser history to return to.
 */
export function PageHeader({
  title,
  subtitle,
  back,
  backLabel,
  children,
  leading,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  back?: string | false;
  backLabel?: string;
  children?: React.ReactNode;
  leading?: React.ReactNode;
}) {
  return (
    <div className="mb-5">
      {back !== false && (
        <div className="mb-3">
          <BackButton fallback={back || '/'} label={backLabel || (back && back !== '/' ? 'Back' : 'Command Center')} />
        </div>
      )}
      <div className="profile-header !mb-0">
        <div className="profile-id min-w-0">
          {leading}
          <div className="min-w-0">
            <div className="page-title truncate">{title}</div>
            {subtitle && <div className="page-subtitle">{subtitle}</div>}
          </div>
        </div>
        {children && <div className="flex gap-2 flex-wrap items-center">{children}</div>}
      </div>
    </div>
  );
}

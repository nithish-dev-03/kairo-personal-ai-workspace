import { Badge } from '@/components/ui/badge';
import type { PlatformRole, WorkspaceRole } from '@/types';
import type { AdminScope } from '../types/admin';

export function UserStatusBadge({
  isActive,
  suspendedAt,
}: {
  isActive: boolean;
  suspendedAt?: string | null;
}) {
  const suspended = !isActive || Boolean(suspendedAt);
  return (
    <Badge
      variant={suspended ? 'destructive' : 'success'}
      className="font-mono text-[10px] uppercase tracking-wider"
    >
      {suspended ? 'Suspended' : 'Active'}
    </Badge>
  );
}

export function PlatformRoleBadge({ role }: { role: PlatformRole }) {
  const variant =
    role === 'OWNER' ? 'default' : role === 'ADMIN' ? 'info' : 'elevated';
  return (
    <Badge variant={variant} className="font-mono text-[10px] uppercase tracking-wider">
      {role}
    </Badge>
  );
}

export function WorkspaceRoleBadge({ role }: { role: WorkspaceRole | string }) {
  return (
    <Badge variant="elevated" className="font-mono text-[10px]">
      WS: {role}
    </Badge>
  );
}

export function ScopeBadge({ scope }: { scope: AdminScope | string }) {
  return (
    <Badge
      variant={scope === 'PLATFORM' ? 'info' : 'elevated'}
      className="font-mono text-[10px] uppercase tracking-wider"
    >
      {scope}
    </Badge>
  );
}

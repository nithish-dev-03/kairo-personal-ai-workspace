import {
  Activity,
  Bell,
  BookOpen,
  Brain,
  CheckSquare,
  GitBranch,
  LayoutGrid,
  MessageSquare,
  Mic,
  Plug,
  Settings,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  badge?: boolean;
}

export const PRIMARY_NAV_ITEMS: NavItem[] = [
  { label: 'Overview', to: '/dashboard', icon: LayoutGrid },
  { label: 'AI Assistant', to: '/assistant', icon: MessageSquare },
  { label: 'Memory', to: '/memory', icon: Brain },
  { label: 'Knowledge Base', to: '/knowledge', icon: BookOpen },
  { label: 'Tasks', to: '/tasks', icon: CheckSquare },
  { label: 'Workflows', to: '/workflows', icon: GitBranch },
  { label: 'Tools', to: '/tools', icon: Wrench },
  { label: 'Integrations', to: '/integrations', icon: Plug },
  { label: 'Voice', to: '/voice', icon: Mic },
  { label: 'Analytics', to: '/analytics', icon: Activity },
];

export const SECONDARY_NAV_ITEMS: NavItem[] = [
  { label: 'Notifications', to: '/notifications', icon: Bell, badge: true },
  { label: 'Settings', to: '/settings', icon: Settings },
];

export const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Overview',
  '/assistant': 'AI Assistant',
  '/memory': 'Memory Engine',
  '/knowledge': 'Knowledge Base',
  '/tasks': 'Tasks',
  '/workflows': 'Workflows & Agents',
  '/tools': 'AI Tools',
  '/integrations': 'Integrations & MCP',
  '/voice': 'Voice Assistant',
  '/analytics': 'Analytics',
  '/notifications': 'Notifications',
  '/settings': 'Settings',
  '/onboarding': 'Onboarding',
};

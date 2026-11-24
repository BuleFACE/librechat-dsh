import { useMemo } from 'react';
import { useRecoilValue } from 'recoil';
import { BarChart3, MessagesSquare, Puzzle, ShieldCheck, Plug } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useUserKeyQuery } from 'librechat-data-provider/react-query';
import { getConfigDefaults, getEndpointField } from 'librechat-data-provider';
import type { TEndpointsConfig } from 'librechat-data-provider';
import type { NavLink } from '~/common';
import type { TranslationKeys } from '~/hooks';
import { useGetEndpointsQuery, useGetStartupConfig, useInsightsAccessQuery } from '~/data-provider';
import ConversationsSection from '~/components/UnifiedSidebar/ConversationsSection';
import useSideNavLinks from '~/hooks/Nav/useSideNavLinks';
import { getRoutePanelLinks } from './routePanels';
import { useAuthContext } from '~/hooks';
import { lazyWithRecovery } from '~/lib/assets/lazy';
import store from '~/store';

/** 会话内插件面板按需加载，不进启动包。 */
const DshSessionPluginsPanel = lazyWithRecovery(
  () => import('~/components/SidePanel/DshSessionPlugins/SessionPluginsPanel'),
);

const defaultInterface = getConfigDefaults().interface;

export default function useUnifiedSidebarLinks() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuthContext();
  /** Selector instead of the full conversation atom: the links only depend on
   * the endpoint, so parameter edits and other conversation writes stay out. */
  const endpoint = useRecoilValue(store.conversationEndpointByIndex(0)) ?? undefined;
  const { data: startupConfig } = useGetStartupConfig();
  const { data: endpointsConfig = {} as TEndpointsConfig } = useGetEndpointsQuery();

  const interfaceConfig = useMemo(
    () => startupConfig?.interface ?? defaultInterface,
    [startupConfig],
  );
  const insightsFeatureEnabled = startupConfig?.insightsEnabled === true;
  const isInsightsRoute = location.pathname.startsWith('/insights');
  const { data: insightsAccess, isLoading: isInsightsAccessLoading } = useInsightsAccessQuery(
    user?.id,
    {
      enabled: !!user && insightsFeatureEnabled && !isInsightsRoute,
    },
  );

  const endpointType = useMemo(
    () => getEndpointField(endpointsConfig, endpoint, 'type'),
    [endpoint, endpointsConfig],
  );

  const userProvidesKey = useMemo(
    () => !!(endpointsConfig?.[endpoint ?? '']?.userProvide ?? false),
    [endpointsConfig, endpoint],
  );

  const { data: keyExpiry = { expiresAt: undefined } } = useUserKeyQuery(endpoint ?? '');

  const keyProvided = useMemo(
    () => (userProvidesKey ? !!(keyExpiry.expiresAt ?? '') : true),
    [keyExpiry.expiresAt, userProvidesKey],
  );

  const allSideNavLinks = useSideNavLinks({
    keyProvided,
    endpoint,
    endpointType,
    interfaceConfig,
    endpointsConfig,
    includeHidePanel: false,
  });
  const sideNavLinks = useMemo(
    () => getRoutePanelLinks(location.pathname, allSideNavLinks),
    [location.pathname, allSideNavLinks],
  );

  const links = useMemo(() => {
    const conversationLink: NavLink = {
      title: 'com_ui_chat_history',
      label: '',
      icon: MessagesSquare,
      id: 'conversations',
      Component: ConversationsSection,
    };

    // 插件全局入口：所有登录用户可见，指向独立全局页 /dsh/plugins（普通用户可进）。
    const pluginsLink: NavLink = {
      title: '插件' as unknown as TranslationKeys,
      label: '插件',
      icon: Puzzle,
      id: 'dsh-plugins',
      onClick: () => {
        if (!location.pathname.startsWith('/dsh/plugins')) {
          navigate('/dsh/plugins');
        }
      },
    };

    // 会话内插件面板：仅在对话路由内出现；全局页 / 管理页不占用侧栏面板位。
    const isChatRoute = location.pathname.startsWith('/c/') || location.pathname === '/c';
    const sessionPluginsLink: NavLink | null = isChatRoute
      ? {
          title: '会话插件' as unknown as TranslationKeys,
          label: '会话插件',
          icon: Plug,
          id: 'dsh-session-plugins',
          Component: DshSessionPluginsPanel,
        }
      : null;
    const sessionLinks = sessionPluginsLink ? [sessionPluginsLink] : [];

    // 前端仅按角色隐藏入口；访问 /dsh-admin 的强制鉴权在门户服务端路由守卫完成（JWT + ACCESS_ADMIN）。
    const dshAdminLink: NavLink | null =
      user?.role === 'ADMIN'
        ? {
            title: 'DSH 管理' as unknown as TranslationKeys,
            label: 'DSH 管理',
            icon: ShieldCheck,
            id: 'dsh-admin',
            onClick: () => {
              if (!location.pathname.startsWith('/dsh-admin')) {
                navigate('/dsh-admin');
              }
            },
          }
        : null;
    const adminLinks = dshAdminLink ? [dshAdminLink] : [];

    if (
      !insightsFeatureEnabled ||
      (!isInsightsRoute && !isInsightsAccessLoading && insightsAccess?.access !== true)
    ) {
      return [conversationLink, pluginsLink, ...sessionLinks, ...adminLinks, ...sideNavLinks];
    }

    const insightsLink: NavLink = {
      title: 'com_insights_navigation',
      label: '',
      icon: BarChart3,
      id: 'insights',
      disabled: !isInsightsRoute && isInsightsAccessLoading,
      onClick: () => {
        if (!location.pathname.startsWith('/insights')) {
          navigate('/insights');
        }
      },
    };
    const mcpIndex = sideNavLinks.findIndex((link) => link.id === 'mcp-builder');
    const nextLinks = [...sideNavLinks];
    nextLinks.splice(mcpIndex >= 0 ? mcpIndex + 1 : nextLinks.length, 0, insightsLink);

    return [conversationLink, pluginsLink, ...sessionLinks, ...adminLinks, ...nextLinks];
  }, [
    user?.role,
    insightsAccess?.access,
    insightsFeatureEnabled,
    isInsightsAccessLoading,
    isInsightsRoute,
    location.pathname,
    navigate,
    sideNavLinks,
  ]);

  return links;
}

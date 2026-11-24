import { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuthContext } from '~/hooks';
import BrandMark from '~/components/Nav/BrandMark';
import RuntimePage from './RuntimePage';
import AuditPage from './AuditPage';
import FourlibPage from './FourlibPage';
import McpPage from './McpPage';

const TABS = [
  { id: 'runtime', label: '会话与暖池' },
  { id: 'audit', label: '审计检索' },
  { id: 'fourlib', label: '四库作用域' },
  { id: 'mcp', label: '插件 / 令牌' },
] as const;

type TabId = (typeof TABS)[number]['id'];

function isTabId(value: string | undefined): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

/**
 * DSH 平台管理页布局。
 * 前端按角色隐藏入口仅为辅助；权限强制在门户服务端路由守卫（JWT + ACCESS_ADMIN），
 * USER 直接访问同一 URL 由服务端返回 401/403。
 */
export default function DshAdminPage() {
  const { user } = useAuthContext();
  const location = useLocation();
  const navigate = useNavigate();

  const segment = location.pathname.replace(/^\/dsh-admin\/?/, '');
  const activeTab = isTabId(segment) ? segment : 'runtime';

  const isAdmin = user?.role === 'ADMIN';

  const tabs = useMemo(() => TABS, []);

  if (!isAdmin) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8">
        <div className="text-text-primary text-lg font-semibold">无管理权限</div>
        <div className="text-text-secondary text-sm">
          当前账号不是管理员；如认为是配置问题，请联系平台管理员。服务端已拒绝访问本页数据。
        </div>
        <button
          type="button"
          onClick={() => navigate('/c/new')}
          className="border-border-control text-text-secondary hover:bg-surface-secondary rounded-lg border px-3 py-1.5 text-sm"
        >
          返回对话
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="border-border-light border-b px-4 py-3">
        <div className="flex items-center gap-2.5">
          <BrandMark className="size-6 object-contain" />
          <h1 className="text-text-primary text-base font-semibold">DSH 平台管理</h1>
        </div>
        <p className="text-text-secondary mt-0.5 text-xs">会话暖池 · 审计 · 四库归属 · 插件与令牌台账（只读 + 受控动作）</p>
        <nav className="mt-3 flex flex-wrap gap-1.5">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => navigate(`/dsh-admin/${tab.id}`)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                activeTab === tab.id
                  ? 'bg-accent-primary text-white'
                  : 'text-text-secondary hover:bg-surface-secondary hover:text-text-primary'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {activeTab === 'runtime' ? <RuntimePage /> : null}
        {activeTab === 'audit' ? <AuditPage /> : null}
        {activeTab === 'fourlib' ? <FourlibPage /> : null}
        {activeTab === 'mcp' ? <McpPage /> : null}
      </div>
    </div>
  );
}

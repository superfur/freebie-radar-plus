import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  AlignJustify,
  Bell,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Download,
  EyeOff,
  Info,
  Lock,
  LayoutGrid,
  Radar,
  RefreshCw,
  Search,
  ShoppingBag,
  ShieldBan,
  SlidersHorizontal,
  Sparkles,
  FolderOpen,
  Wrench,
  X,
  Zap,
  Code,
  Flame,
  Globe,
  Newspaper,
  TrendingUp,
  MapPin,
  User,
  Globe2,
  Github,
  BookOpen,
  LogOut,
  Flag,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Toggle } from "@/components/ui/toggle";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { CompactRow, ItemCard, ItemDetailDrawer, QuickBlockModal } from "./components/ItemView.tsx";
import { AdminGate } from "./components/AdminGate.tsx";
import { LangSwitch } from "./components/LangSwitch.tsx";
import { ThemeSwitch } from "./components/ThemeSwitch.tsx";
import { WorkspaceScopeBar } from "./components/WorkspaceScope.tsx";
import { FeedViewSwitch } from "./components/FeedViewSwitch.tsx";
import { SearchPage } from "./components/SearchPage.tsx";
import { FeedToolbar } from "./components/FeedToolbar.tsx";
import { ActiveFilters, type FilterKey } from "./components/ActiveFilters.tsx";
import { ADMIN_AUTH_EVENT, getToken } from "./lib/auth.ts";
import { t } from "./lib/i18n.ts";
import { DEFAULT_FEED_STATE, buildFeedQuery, buildStatsQuery, countAdditionalFilters, feedItemsUrl, feedPolicyLabels, feedStateReady, filtersAfterPresetSwitch, inheritedFilterLabels, personalizeQueryFlag, personalStateAvailable, personalStateWritePath, presetAfterSave, readFeedState, requestPreset, resyncPreset, shouldResyncUrl, tabChannels, writeFeedSearch, type FeedState } from "./lib/feedQuery.ts";
import { configurationBase, configurationScope, readSearchState, readTab, readWorkspaceScope, searchUrl, tabUrl, type Tab, type WorkspaceScope } from "./lib/navigation.ts";
import {
  guestAddBlock,
  guestBatch,
  guestBlocks,
  guestPatch,
  importGuestToAccount,
  selectGuestItems,
  readGuest,
  writeGuest,
  useBootstrap,
  type GuestState,
} from "./lib/session.ts";
import { closedCount, guestIdsParam, guestVisibleTotal, staleHiddenIds } from "./lib/guestFilter.ts";
import { AuthModal } from "./components/AuthModal.tsx";
import { shouldShowLoginWall } from "./lib/loginWall.ts";
import { WelcomeModal } from "./components/WelcomeModal.tsx";
import { LoginWall } from "./components/LoginWall.tsx";
import { AccountPanel } from "./components/AccountPanel.tsx";
import { RssModal } from "./components/RssModal.tsx";
import { TourOverlay } from "./components/TourOverlay.tsx";
import { applyTourStart, shouldAutoStartTour, tourCloseOutcome, tourSeen, tourSeenKey, tourSteps, type TourCloseReason } from "./lib/tour.ts";
import { anyVisibleTourTarget } from "./lib/tourDom.ts";
import { DEFAULT_CHANNELS, FIXED_VIEW_KEYS, KIND_LABEL, KIND_ORDER, OBTAIN_HINT, OBTAIN_LABEL, SOURCE_GROUPS, categoriesForPreset, categoryLabelForPreset, formatInterval, groupOfSource, visibleChannels, type ChannelConfig, type ChannelLoadStatus } from "./lib/sources.ts";

// 管理区 / 次要 Tab 的大面板按需加载：首屏只发资源流真正要用的代码
const DigestPanel = lazy(async () => ({ default: (await import("./components/DigestPanel.tsx")).DigestPanel }));
const HotPanel = lazy(async () => ({ default: (await import("./components/HotPanel.tsx")).HotPanel }));
const RulesPanel = lazy(async () => ({ default: (await import("./components/RulesPanel.tsx")).RulesPanel }));
const PushPanel = lazy(async () => ({ default: (await import("./components/PushPanel.tsx")).PushPanel }));
const AiPanel = lazy(async () => ({ default: (await import("./components/AiPanel.tsx")).AiPanel }));
const PicksPanel = lazy(async () => ({ default: (await import("./components/PicksPanel.tsx")).PicksPanel }));
const OpsPanel = lazy(async () => ({ default: (await import("./components/OpsPanel.tsx")).OpsPanel }));
const SiteAdminPanel = lazy(async () => ({ default: (await import("./components/SiteAdminPanel.tsx")).SiteAdminPanel }));
const UserPushPanel = lazy(async () => ({ default: (await import("./components/UserPushPanel.tsx")).UserPushPanel }));
const ChannelsPanel = lazy(async () => ({ default: (await import("./components/ChannelsPanel.tsx")).ChannelsPanel }));

/** 自动开始导览：等首屏出现第一个可见的 [data-tour]，最多等这么久 */
const TOUR_TARGET_WAIT_MS = 3000;

/** 隐私模式下连 window.localStorage 都取不到：返回 null，由 tourSeen 按「已看过」处理 */
function readTourStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
import type {
  BlockPreset,
  BlockRule,
  HotReport,
  HotScope,
  Item,
  PushLogItem,
  AiPayload,
  PushPayload,
  PushPreview,
  PushSettings,
  Run,
  Source,
  Stats,
  Subscription,
} from "./types.ts";

const SOURCE_LABEL: Record<string, string> = {
  "linuxdo-welfare": t("LINUX DO · 福利羊毛"),
  "linuxdo-resource": t("LINUX DO · 资源荟萃"),
  "v2ex-free": t("V2EX · 免费赠送"),
  "github-free-for-dev": "GitHub · free-for-dev",
  "rss-fuliba": t("福利吧"),
  "rss-52pojie": t("吾爱破解"),
  "rss-smzdm": t("什么值得买"),
  "zhihu-search": t("知乎 · 福利搜索"),
  "xhs-search": t("小红书 · 福利搜索"),
  "xiaoheihe-search": t("小黑盒 · 福利搜索"),
  "tg-channels": t("Telegram 频道"),
  gamerpower: t("GamerPower · 免费游戏"),
  "epic-free": t("Epic Games · 喜加一"),
  "rss-reddit-freegames": "Reddit · FreeGameFindings",
  "rss-reddit-efreebies": "Reddit · eFreebies",
  "rss-reddit-gamedeals": "Reddit · GameDeals",
  "rss-slickdeals": "Slickdeals",
  "rss-heyitsfree": "HeyItsFree",
  "rss-keylol": t("其乐 Keylol"),
  "openrouter-free": t("OpenRouter · 新免费大模型"),
  "gamerpower-loot": t("GamerPower · 免费礼包与 Key"),
  "rss-itch-free": t("itch.io · 100% 限免游戏"),
  "rss-freesteamkeys": t("FreeSteamKeys · Steam 限免"),
  "rss-ghxi": t("果核剥壳 · 免费软件"),
};

let SOURCE_NAMES: Record<string, string> = { ...SOURCE_LABEL };
const sourceName = (id: string) => SOURCE_NAMES[id] ?? SOURCE_LABEL[id] ?? id;

function useApi<T>(url: string | null, scope = ""): { data: T | null; loading: boolean; error: string | null; reload: () => void; update: (updater: (current: T | null) => T | null) => void } {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(Boolean(url));
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [loadedKey, setLoadedKey] = useState("");
  const key = (url ?? "") + ":" + scope;
  const update = useCallback((updater: (current: T | null) => T | null) => {
    setData(updater);
    setLoadedKey(key);
  }, [key]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (!url) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    const ac = new AbortController();
    setLoading(true);
    fetch(url, { signal: ac.signal, cache: nonce > 0 ? "no-cache" : "default" })
      .then(async (r) => {
        if (!r.ok) {
          const body = await r.json().catch(() => ({})) as { error?: string };
          throw new Error(body.error ?? `${r.status} ${r.statusText}`);
        }
        return (await r.json()) as T;
      })
      .then((d) => {
        if (!ac.signal.aborted) { setData(d); setLoadedKey(key); setError(null); }
      })
      .catch((e: unknown) => {
        if (ac.signal.aborted) return;
        setLoadedKey(key);
        setData(null);
        setError(String(e));
      })
      .finally(() => { if (!ac.signal.aborted) setLoading(false); });
    return () => ac.abort();
  }, [url, nonce, key]);

  return { data: url && loadedKey === key ? data : null, loading: Boolean(url) && (loading || loadedKey !== key), error: url && loadedKey === key ? error : null, reload, update };
}

type ChannelsPayload = { channels: ChannelConfig[]; defaultChannels: ChannelConfig[] | null; version: number; error: string | null };

/**
 * 读运行时频道配置。HTTP 失败、结构不对、被 abort 都返回 null：
 * 调用方据此进入 error 态并禁用编辑，而不是拿出厂频道冒充运行时配置。
 */
async function fetchChannels(signal?: AbortSignal): Promise<ChannelsPayload | null> {
  try {
    const response = await fetch("/api/taxonomy", { signal, headers: { accept: "application/json" }, cache: "no-cache" });
    if (!response.ok) return null;
    const data = (await response.json()) as { channels?: ChannelConfig[]; defaultChannels?: ChannelConfig[]; channelsVersion?: number; channelsError?: string | null };
    if (!Array.isArray(data.channels) || data.channels.length === 0) return null;
    return {
      channels: data.channels,
      defaultChannels: Array.isArray(data.defaultChannels) && data.defaultChannels.length ? data.defaultChannels : null,
      version: typeof data.channelsVersion === "number" ? data.channelsVersion : 0,
      // 只有管理员会拿到这个串；普通用户/游客拿到 null，界面按出厂频道静默渲染
      error: typeof data.channelsError === "string" && data.channelsError ? data.channelsError : null,
    };
  } catch {
    return null;
  }
}

/** 取配置的超时：卡住的请求必须能落到 error（`loading` 是死路的话前台会永远转圈，只有整页刷新能救）。 */
const CHANNELS_TIMEOUT_MS = 8000;

/** 带超时的取配置；超时/失败/被 abort 一律返回 null，由调用方落到 error 态并给重试入口。 */
async function fetchChannelsBounded(signal?: AbortSignal): Promise<ChannelsPayload | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), CHANNELS_TIMEOUT_MS);
  const relay = () => ac.abort();
  signal?.addEventListener("abort", relay, { once: true });
  try {
    return await fetchChannels(ac.signal);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", relay);
  }
}

type Preset = { key: string; label: string; icon: typeof Sparkles };

/**
 * 频道图标：图标是组件，没法跟着频道配置存进 settings，所以这里按 key 查表。
 * 自定义频道（key 不在表里）用通用网格图标。
 */
const CHANNEL_ICONS: Record<string, typeof Sparkles> = {
  verified: Sparkles,
  free: AlignJustify,
  offline: MapPin,
  news: Newspaper,
  opensource: Code,
  deal: Flame,
  info: TrendingUp,
  pan: FolderOpen,
  mass: ShoppingBag,
};

function iconFor(key: string): typeof Sparkles {
  // 不能写成 `CHANNEL_ICONS[key] ?? 兜底`：key 是站点可配置的，`constructor`/`toString` 这类原型属性
  // 会取到 Object.prototype 上的函数，返回的就不是图标组件，React 渲染会直接抛错。
  return Object.hasOwn(CHANNEL_ICONS, key) ? CHANNEL_ICONS[key]! : LayoutGrid;
}

const SECONDARY_VIEWS: Preset[] = [
  { key: "codes", label: t("含兑换码"), icon: Zap },
  { key: "urgent", label: t("今日截止"), icon: Bell },
  { key: "starred", label: t("我的收藏"), icon: Check },
  { key: "all", label: t("全部收录"), icon: AlignJustify },
  { key: "hidden", label: t("已关闭"), icon: EyeOff },
  // 待复核：AI 判成福利但证据里没有可领取对象，公开站看不到，只有管理员能处理
  { key: "review", label: t("待复核"), icon: Flag },
];

// 主仓库地址：侧栏 GitHub 图标跳这里
const REPO_URL = "https://github.com/ZiChuanLan/freebie-radar";

/**
 * 移动端侧栏是 Sheet：点了带 `data-close-sidebar` 的导航/动作按钮（或在带 `data-close-sidebar-enter`
 * 的搜索框里回车）后收起，让用户直接看到结果。用 `display: contents` 包一层，不影响侧栏的 flex 布局。
 */
function SidebarDismiss({ children }: { children: ReactNode }) {
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <div
      className="contents"
      onClick={(event) => { if (isMobile && (event.target as HTMLElement).closest("[data-close-sidebar]")) setOpenMobile(false); }}
      onKeyDown={(event) => { if (isMobile && event.key === "Enter" && (event.target as HTMLElement).closest("[data-close-sidebar-enter]")) setOpenMobile(false); }}
    >
      {children}
    </div>
  );
}
const ADMIN_TABS = new Set<Tab>(["rules", "push", "ai", "ops", "site", "picks"]);
const ADMIN_ENTRIES = [
  { key: "rules" as const, label: t("订阅与屏蔽"), desc: t("关键词订阅、屏蔽词防火墙"), icon: ShieldBan },
  { key: "push" as const, label: t("推送规则"), desc: t("推送时机、阈值、格式与免打扰"), icon: Zap },
  { key: "ai" as const, label: t("AI 引擎"), desc: t("规则初筛、审核模型、提示词与补审"), icon: Bot },
  { key: "ops" as const, label: t("数据源运维"), desc: t("采集开关、间隔、数据清理"), icon: Wrench },
  { key: "site" as const, label: t("站点设置"), desc: t("访问权限、用户、公告与版本"), icon: Globe2 },
  // freebie-radar-plus 新增
  { key: "picks" as const, label: t("每日选稿"), desc: t("挑选当天内容、生成公众号排版、发布到云服务器"), icon: Newspaper },
];

export function App() {
  const [tab, setTab] = useState<Tab>(() => readTab(typeof location === "undefined" ? "" : location.hash));
  // 首屏读取不解析未知 preset：频道配置回来之前，自定义频道不能被回落成第一个可见频道，
  // 否则回落值会写进 state 与地址栏，刷新后就永久丢了（见下方 feedReady 的整份重读）。
  const [initialFeed] = useState(() => readFeedState(typeof location === "undefined" ? "" : location.search, DEFAULT_CHANNELS, { resolveUnknownPreset: false }));
  // 频道配置（站点设置里可改标签/收录分类/顺序/显隐）：运行时数据，拿不到之前不进就绪态
  const [channels, setChannels] = useState<ChannelConfig[]>(DEFAULT_CHANNELS);
  const [defaultChannels, setDefaultChannels] = useState<ChannelConfig[]>(DEFAULT_CHANNELS);
  const [channelsVersion, setChannelsVersion] = useState(0);
  /** 存储里的频道配置坏了的具体原因（仅管理员可见，见 /api/taxonomy 的 channelsError）。 */
  const [channelsConfigError, setChannelsConfigError] = useState<string | null>(null);
  const [channelsStatus, setChannelsStatus] = useState<ChannelLoadStatus>("loading");
  const [channelsNonce, setChannelsNonce] = useState(0);
  /** 地址栏是否已按运行时频道重读过：取数与写地址栏都要等它，见 feedStateReady。 */
  const [feedSynced, setFeedSynced] = useState(false);
  /** `since` 的锚点：进入页面固定一次，手动刷新时才更新（见 buildFeedQuery / S5）。 */
  const [feedAnchor, setFeedAnchor] = useState(() => Date.now());
  const feedReady = feedStateReady(channelsStatus, feedSynced);
  const [workspaceScope, setWorkspaceScope] = useState<WorkspaceScope>(() => getToken() ? "site" : readWorkspaceScope(typeof location === "undefined" ? "" : location.search));
  const [detail, setDetail] = useState<Item | null>(null);
  const [quickBlock, setQuickBlock] = useState<Item | null>(null);
  // 合并组展开：记录展开的条目 id 与其同福利的其他来源
  const [relatedOpen, setRelatedOpen] = useState<number | null>(null);
  const [relatedMap, setRelatedMap] = useState<Record<number, (Item & { sourceName?: string })[]>>({});
  const mobileNavRef = useRef<HTMLElement | null>(null);
  const channelRef = useRef<HTMLDivElement | null>(null);
  const [channelScroll, setChannelScroll] = useState({ left: false, right: false });
  const syncChannelScroll = useCallback(() => {
    const element = channelRef.current;
    if (!element) return;
    const left = element.scrollLeft > 2, right = element.scrollLeft + element.clientWidth < element.scrollWidth - 2;
    setChannelScroll((current) => current.left === left && current.right === right ? current : { left, right });
  }, []);
  // 展开合并组时按需拉取其他来源报道（同一 title_key 的兄弟条目）
  useEffect(() => {
    const id = relatedOpen;
    if (!id || relatedMap[id]) return;
    let alive = true;
    fetch(`/api/items/${id}/related`, { headers: { accept: "application/json" } })
      .then((r) => { if (!r.ok) throw new Error(t("关联来源加载失败")); return r.json(); })
      .then((d: { items?: (Item & { sourceName?: string })[] }) => {
        if (alive && Array.isArray(d.items)) setRelatedMap((m) => ({ ...m, [id]: d.items! }));
      })
      .catch(() => {
        if (alive) { setRelatedOpen(null); toast(t("关联来源加载失败，请稍后重试")); }
      });
    return () => { alive = false; };
  }, [relatedOpen, relatedMap]);
  // 服务端是否启用管理密码（决定是否拦截管理区）
  const [authChecked, setAuthChecked] = useState(false);
  const [protectedMode, setProtectedMode] = useState(false);
  const [adminEntryAllowed, setAdminEntryAllowed] = useState(true);
  const [adminAuthed, setAdminAuthed] = useState(false);
  useEffect(() => {
    fetch("/api/auth/check")
      .then((r) => r.json())
      .then((j: { protected?: boolean; isAdmin?: boolean; adminHostAllowed?: boolean }) => {
        const prot = Boolean(j.protected);
        setProtectedMode(prot);
        setAdminAuthed(Boolean(j.isAdmin));
        setAdminEntryAllowed(j.adminHostAllowed !== false);
      })
      .catch(() => undefined)
      .finally(() => setAuthChecked(true));
  }, []);
  const adminReady = authChecked && adminAuthed;
  // 管理凭据一生效就落到全站作用范围：管理区里的订阅/屏蔽词/推送都是站级写入
  useEffect(() => { if (adminAuthed) setWorkspaceScope("site"); }, [adminAuthed]);

  const applyChannels = useCallback((data: ChannelsPayload) => {
    setChannels(data.channels);
    if (data.defaultChannels) setDefaultChannels(data.defaultChannels);
    setChannelsVersion(data.version);
    setChannelsConfigError(data.error);
    setChannelsStatus("ready");
  }, []);

  /**
   * 运行时频道来自 /api/taxonomy（公开只读）。拿不到就不进就绪态：
   * 拿出厂频道冒充运行时配置会让列表按错误口径取数，面板保存还会把服务端配置整份覆盖。
   */
  useEffect(() => {
    const ac = new AbortController();
    // 每次（重新）取配置都要作废地址栏那份校验结果：R3 —— 另一个页面可能已经删了这个频道，
    // 旧的 preset 必须在新配置到手后重新归一化，不能沿用上次的「已校验」标记直接放行。
    setFeedSynced(false);
    setChannelsStatus("loading");
    void fetchChannelsBounded(ac.signal).then((data) => {
      if (ac.signal.aborted) return;
      if (!data) { setChannelsStatus("error"); return; }
      applyChannels(data);
    });
    return () => ac.abort();
  }, [channelsNonce, applyChannels]);

  const retryChannels = useCallback(() => setChannelsNonce((n) => n + 1), []);

  /**
   * 面板的「重新加载」与保存冲突（409）都走这里：无条件重读服务端配置。
   * 必须**先**进 loading 态：留在 ready 时，地址栏重读 effect 会拿旧配置当场把 `feedSynced` 置回 true，
   * 于是又基于旧配置发一轮请求，等新配置到达时反而不再重读（S3）。
   */
  const reloadChannels = useCallback(async (): Promise<{ channels: ChannelConfig[]; version: number } | null> => {
    setFeedSynced(false);
    setChannelsStatus("loading");
    const data = await fetchChannelsBounded();
    if (!data) { setChannelsStatus("error"); return null; }
    applyChannels(data);
    return { channels: data.channels, version: data.version };
  }, [applyChannels]);

  // 可见频道 = 顶部 tab。label 走 t()，所以出厂标签会跟随界面语言；自定义标签原样显示
  const channelTabs = useMemo<Preset[]>(
    // 配置加载失败时不给频道 tab（不冒用出厂频道），只留固定视图
    () => visibleChannels(tabChannels(channelsStatus, channels)).map((ch) => ({ key: ch.key, label: t(ch.label), icon: iconFor(ch.key) })),
    [channelsStatus, channels],
  );

  const boot = useBootstrap();
  const bootData = boot.data;
  useEffect(() => { boot.reload(); }, [adminAuthed, boot.reload]);
  useEffect(() => {
    const expire = () => setAdminAuthed(false);
    window.addEventListener(ADMIN_AUTH_EVENT, expire);
    return () => window.removeEventListener(ADMIN_AUTH_EVENT, expire);
  }, []);
  const me = bootData?.user ?? null;
  // 空态里只有「频道名」需要查表，和侧栏的次要视图共用同一份清单
  const presets = useMemo<Preset[]>(() => [...channelTabs, ...SECONDARY_VIEWS], [channelTabs]);
  useEffect(() => {
    const nav = mobileNavRef.current;
    if (!nav || window.matchMedia("(min-width: 1024px)").matches) return;
    const selected = nav.querySelector<HTMLElement>(`[data-tab="${tab}"]`);
    if (!selected) return;
    const bounds = nav.getBoundingClientRect(), item = selected.getBoundingClientRect();
    if (item.left < bounds.left) nav.scrollLeft -= bounds.left - item.left;
    else if (item.right > bounds.right) nav.scrollLeft += item.right - bounds.right;
  }, [tab, me?.id, adminReady]);
  const isPublicSite = bootData?.siteMode === "public";
  // 登录墙分两层判断，别合并成一个布尔：
  // · wallMode = 数据闸门。登录墙生效期间一个数据请求都不发（连管理入口页后面的列表也不发）。
  // · wallScreen = 首屏短路。默认连工作台都不渲染，唯一例外是当前就在管理入口（#admin）——
  //   那是 ADMIN_TOKEN 的地盘，不该被成员登录墙挡住。判定拆到 lib/loginWall.ts，便于测试。
  const wallMode = Boolean(bootData?.loginRequired && !me && !bootData.isAdmin);
  const wallScreen = shouldShowLoginWall({
    loginRequired: Boolean(bootData?.loginRequired),
    // 已用 ADMIN_TOKEN 通过管理校验的身份也算「进来了」：服务端同样按 isAdmin 放行
    signedIn: Boolean(me) || Boolean(bootData?.isAdmin),
    adminEntry: tab === "admin",
  });
  // 公开站对游客隐藏的分类（/api/site/bootstrap 下发）：空态说明不再硬编码 preset === "pan"
  const guestHidden = bootData?.guestHiddenCategories ?? [];
  const [authOpen, setAuthOpen] = useState(false);
  const [authHash, setAuthHash] = useState<string | null>(null);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [firstVisitNotice, setFirstVisitNotice] = useState(false);
  const [rssOpen, setRssOpen] = useState(false);
  /** 首次部署的聚光灯导览（独立于入站公告，见 lib/tour.ts） */
  const [tourOpen, setTourOpen] = useState(false);
  /**
   * 「这次会话里打开后判定为空计划」的内存标记（不写 localStorage）：只挡自动开始，
   * 后台「查看导览」手动重放会把它清掉。用 ref 是因为它只影响后续判定，不需要触发渲染。
   */
  const tourSuppressedRef = useRef(false);
  const [guest, setGuest] = useState<GuestState>(() => readGuest());

  // 公开站未登录时，个人状态全部落 localStorage；登录后用 /api/me/* 云同步
  const guestMode = isPublicSite && !me;
  // 点赞与个性化重排共用同一份可用性判定（见 lib/feedQuery.ts）：
  // 公开站要求登录，自建站未配密码时恒可用（个人状态就存在 items 全局列上）；
  // 自建站**配了 ADMIN_TOKEN 但还没解锁**时 /api/self 会 401，此时置灰并给提示，
  // 而不是让按钮亮着、点了必然失败（审查 R3-P2-4）。
  // 开了登录的自建站上，匿名访客的个人状态「写了也读不回」（服务端 401，见 routes.ts 的 /api/self 分支），
  // 所以同样置灰 —— 写和读必须是同一个身份（审查必改第 6 条）。
  const adminGateActive = !isPublicSite && Boolean(bootData?.adminConfigured) && !adminReady && !me;
  const personalStateReady = personalStateAvailable(isPublicSite, Boolean(me), adminGateActive, Boolean(bootData?.loginEnabled));
  const canLike = personalStateReady;
  const canPersonalize = personalStateReady;
  const syncGuest = useCallback(() => setGuest(readGuest()), []);

  // 入站公告按版本提示，不阻断首次浏览；完整说明由用户主动打开。
  useEffect(() => {
    if (!bootData?.onboarding?.enabled) return;
    const key = "radar_onboarding_seen_v" + bootData.onboarding.version;
    try {
      if (!localStorage.getItem(key)) setFirstVisitNotice(true);
    } catch {
      setFirstVisitNotice(true);
    }
  }, [bootData?.onboarding?.enabled, bootData?.onboarding?.version]);

  /**
   * 首次部署自动开始聚光灯导览（独立的 seen 键，版本自增后所有人重看一次）。
   * 公开站开了登录墙时不自动开始：访客只看得到登录页，频道/筛选这些目标根本不存在。
   */
  /**
   * 首次部署自动开始聚光灯导览（独立的 seen 键，版本自增后所有人重看一次）。
   *
   * 判定顺序：手动重放 > 会话抑制 > 自动开始（见 lib/tour.ts 的 shouldAutoStartTour / applyTourStart）。
   * 打开时机不再是固定 900ms，而是「等首屏出现第一个看得见的 [data-tour]」，最多等 3 秒：
   * 固定延时在慢机器上会量到空页面，那时 TourOverlay 会把这次判成「没有目标」，反而更糟。
   */
  useEffect(() => {
    const ob = bootData?.onboarding;
    if (!bootData || !ob) return;
    const seen = tourSeen(readTourStorage(), ob.tourVersion ?? 1);
    const shouldStart = shouldAutoStartTour({
      // 老数据没有这个字段 = 默认开启（与后端默认值一致）
      tourEnabled: ob.tourEnabled !== false,
      siteMode: bootData.siteMode,
      // loginRequired 由登录墙那支改动引入（SITE_MODE=public + LOGIN_REQUIRED）。这里按可选字段读，
      // 没合入时等于「没有登录墙」，行为就是现在的公开站；合并后可以直接换成 bootData.loginRequired。
      loginRequired: Boolean((bootData as { loginRequired?: boolean }).loginRequired),
      seen,
      suppressed: tourSuppressedRef.current,
    });
    if (!shouldStart) return;

    let cancelled = false;
    let raf = 0;
    const startedAt = performance.now();
    const tick = () => {
      if (cancelled) return;
      const ready = anyVisibleTourTarget();
      if (ready || performance.now() - startedAt > TOUR_TARGET_WAIT_MS) {
        const next = applyTourStart(tourSuppressedRef.current, "auto");
        if (next.open) setTourOpen(true);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [bootData]);

  // 后台「查看导览」按钮触发：同一次会话里手动重放，不写 seen，并清掉会话抑制
  useEffect(() => {
    const start = () => {
      const next = applyTourStart(tourSuppressedRef.current, "manual");
      tourSuppressedRef.current = next.suppressed;
      if (next.open) setTourOpen(true);
    };
    window.addEventListener("radar-start-tour", start);
    return () => window.removeEventListener("radar-start-tour", start);
  }, []);


  // OAuth 回跳带 #invite-required / #login-* 时自动开登录弹窗并显示对应错误
  useEffect(() => {
    const h = location.hash.replace("#", "");
    if (!h) return;
    if (h === "invite-required" || h.startsWith("login-") || h.startsWith("register-") || h === "invite-invalid" || h === "quota-full") {
      setAuthHash(h);
      setAuthOpen(true);
    }
  }, []);

  const closeWelcome = useCallback(() => {
    setWelcomeOpen(false);
    setFirstVisitNotice(false);
    if (bootData?.onboarding) {
      try {
        localStorage.setItem("radar_onboarding_seen_v" + bootData.onboarding.version, "1");
      } catch {
        /* ignore */
      }
    }
  }, [bootData?.onboarding]);

  const closeTour = useCallback((reason: TourCloseReason) => {
    setTourOpen(false);
    const outcome = tourCloseOutcome(reason);
    if (outcome.suppressSession) {
      // 空计划：用户根本没看到导览，不能记 seen（否则以后再也不弹），只在本会话里抑制
      tourSuppressedRef.current = true;
    }
    if (!outcome.seen) return;
    const ob = bootData?.onboarding;
    if (!ob) return;
    try {
      localStorage.setItem(tourSeenKey(ob.tourVersion ?? 1), "1");
    } catch {
      /* 隐私模式下写不进去，本次会话内不再自动重开即可 */
    }
  }, [bootData?.onboarding]);

  const tourStepList = useMemo(() => tourSteps({ loggedIn: Boolean(me), admin: adminReady }), [adminReady, me]);

  const logout = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) { toast(t("退出失败，请重试")); return; }
      setTab("feed");
      setDetail(null);
      boot.reload();
    } catch { toast(t("网络异常，退出未完成，请重试")); }
  }, [boot]);

  const [search, setSearch] = useState(initialFeed.search);
  const [debounced, setDebounced] = useState(initialFeed.search.trim());
  const [source, setSource] = useState(initialFeed.source);
  const [categories, setCategories] = useState<string[]>(initialFeed.categories);
  const [catOpen, setCatOpen] = useState(false);
  const catRef = useRef<HTMLDivElement | null>(null);
  const [lang, setLang] = useState<"all" | "zh" | "en">(initialFeed.lang);
  const [sort, setSort] = useState(initialFeed.sort);
  const [range, setRange] = useState(initialFeed.range);
  const [priceCap, setPriceCap] = useState(initialFeed.priceCap);
  const [minScore, setMinScore] = useState(initialFeed.minScore);
  const [obtain, setObtain] = useState(initialFeed.obtain);
  const [kindFilter, setKindFilter] = useState(initialFeed.kindFilter);
  const [preset, setPreset] = useState(initialFeed.preset);
  const [viewMode, setViewMode] = useState<"compact" | "grid2" | "grid3">(() => {
    if (typeof localStorage === "undefined") return "compact";
    const saved = localStorage.getItem("radar_view_mode");
    return saved === "grid2" || saved === "grid3" || saved === "compact" ? saved : "compact";
  });
  const [showRowSummary, setShowRowSummary] = useState(() => {
    try { return localStorage.getItem("radar_row_summary") === "true"; } catch { return false; }
  });
  const toggleRowSummary = () => {
    setShowRowSummary((current) => {
      const next = !current;
      try { localStorage.setItem("radar_row_summary", String(next)); } catch { /* optional preference */ }
      return next;
    });
  };
  // P1 个性化排序（实验）：开关只存本机。是否真的发 personal=1 由 personalStateAvailable 决定
  // （公开站要求登录；自建站恒可用，个人状态存在 items 全局列上）。
  const [personalSort, setPersonalSort] = useState(() => {
    try { return localStorage.getItem("radar_personal_sort") === "true"; } catch { return false; }
  });
  const togglePersonalSort = () => {
    setPersonalSort((current) => {
      const next = !current;
      try { localStorage.setItem("radar_personal_sort", String(next)); } catch { /* optional preference */ }
      return next;
    });
  };
  const updateViewMode = useCallback((m: "compact" | "grid2" | "grid3") => {
    setViewMode(m);
    try {
      localStorage.setItem("radar_view_mode", m);
    } catch {
      /* ignore */
    }
  }, []);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [showAllSources, setShowAllSources] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(initialFeed.unreadOnly);
  /** 移动端：顶部筛选面板（含快捷视图、数据源与筛选条）展开态 */
  const [mobileFilterBar, setMobileFilterBar] = useState(false);
  const [advancedFilters, setAdvancedFilters] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  /** 外部检索页的入口状态：从搜索框跳过去时带上了当前关键词 */
  const [searchSeed, setSearchSeed] = useState<{ q: string; sources: string[] }>(() =>
    readSearchState(typeof location === "undefined" ? "" : location.hash),
  );

  useEffect(() => {
    const onSlash = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target as HTMLElement | null)?.isContentEditable) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onSlash);
    return () => window.removeEventListener("keydown", onSlash);
  }, []);
  const notify = useCallback((msg: string) => {
    toast(msg, { duration: 1900 });
  }, []);

  const copyCode = useCallback(
    async (code: string) => {
      try {
        if (!navigator.clipboard) throw new Error("clipboard unavailable");
        await navigator.clipboard.writeText(code);
        notify(t("已复制兑换码 {code}", { code }));
      } catch { notify(t("复制失败，请手动选择兑换码复制")); }
    },
    [notify],
  );


  useEffect(() => {
    if (typeof location === "undefined") return;
    const sp = new URLSearchParams(location.search);
    const site = sp.get("login_ok");
    if (!site) return;
    sp.delete("login_ok");
    const nextSearch = sp.toString();
    history.replaceState(null, "", location.pathname + (nextSearch ? "?" + nextSearch : "") + "#ops");
    setTab("ops");
    notify(t("已完成 {site} 登录并回传公开福利（Cookie 仅留本机）", { site }));
  }, [notify]);

  const [, bumpNames] = useState(0);
  useEffect(() => {
    fetch("/api/sources")
      .then((r) => r.json())
      .then((d: { sources: { id: string; name: string }[] }) => {
        const m: Record<string, string> = { ...SOURCE_LABEL };
        for (const s of d.sources) if (s.name) m[s.id] = s.name;
        SOURCE_NAMES = m;
        bumpNames((n) => n + 1);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!catOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (catRef.current && !catRef.current.contains(e.target as Node)) setCatOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setCatOpen(false); catRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    };
    document.addEventListener("mousedown", onDoc); document.addEventListener("keydown", onEscape);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onEscape); };
  }, [catOpen]);

  const feedState = useMemo<FeedState>(() => ({
    preset, search: debounced, source, categories, lang, sort, range, priceCap, minScore, obtain, kindFilter, unreadOnly,
  }), [preset, debounced, source, categories, lang, sort, range, priceCap, minScore, obtain, kindFilter, unreadOnly]);
  // 请求口径：配置加载失败时把频道 preset 降到「全部收录」（固定视图不需要频道配置）。
  // state 与地址栏仍保留原 preset，配置恢复后再校验，见 requestPreset。
  const requestFeed = useMemo<FeedState>(() => {
    const next = requestPreset(channelsStatus, feedState.preset);
    return next === feedState.preset ? feedState : { ...feedState, preset: next };
  }, [channelsStatus, feedState]);
  // 时间锚点：`since` 只在进入页面 / 手动刷新时取一次，不跟着渲染时刻变（S5）。
  // 否则每次渲染查询串都不同，useApi 会一直被「新 URL」触发重发。
  const query = useMemo(() => buildFeedQuery(requestFeed, feedAnchor, channels), [requestFeed, feedAnchor, channels]);
  const statsQuery = useMemo(() => buildStatsQuery(query), [query]);
  const policyLabels = useMemo(() => feedPolicyLabels(query), [query]);
  useEffect(() => {
    const frame = requestAnimationFrame(syncChannelScroll);
    window.addEventListener("resize", syncChannelScroll);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", syncChannelScroll); };
  }, [tab, preset, channelTabs.length, syncChannelScroll]);

  /**
   * 把候选频道 key 归一到「当前可见频道」：热点页等入口硬编码的 key 可能在站点设置里被隐藏或删除，
   * 落在一个不存在的 preset 上时服务端既不注入默认值也不注入排除，列表会退化成全站流（含过期、
   * 已判拒条目），顶部还没有任何 tab 高亮。隐藏/删除后回落到第一个可见频道。
   */
  const resolveChannelKey = useCallback((candidate: string) => {
    const visible = visibleChannels(channels).map((ch) => ch.key);
    if (visible.includes(candidate)) return candidate;
    if ((FIXED_VIEW_KEYS as readonly string[]).includes(candidate)) return candidate;
    return visible[0] ?? "all";
  }, [channels]);
  /**
   * 切频道 / 切视图。用户点 tab 时顺带把「随频道变化」的筛选复位成默认值；
   * `keepFilters` 给自动回落用（当前频道被删/隐藏）：那条路径只该改 preset，不能动用户的筛选（S4）。
   */
  const switchPreset = useCallback((nextKey: string, options: { keepFilters?: boolean } = {}) => {
    const next = filtersAfterPresetSwitch(feedState, nextKey, channels, options.keepFilters);
    setPreset(nextKey);
    if (next.kindFilter !== undefined) setKindFilter(next.kindFilter);
    if (next.obtain !== undefined) setObtain(next.obtain);
    if (next.priceCap !== undefined) setPriceCap(next.priceCap);
    if (next.categories !== undefined) setCategories(next.categories);
  }, [feedState, channels]);

  const activeFilterCount = countAdditionalFilters(feedState);

  const resetFilters = useCallback(() => {
    setSource("");
    setCategories([]);
    setLang("all");
    setSearch("");
    setDebounced("");
    setMinScore("all");
    setUnreadOnly(false);
    setKindFilter("auto");
    setPriceCap("auto");
    setObtain("auto");
    setRange("auto");
    setSort("newest");
  }, []);
  const removeFilter = useCallback((key: FilterKey, value?: string) => {
    if (key === "search") { setSearch(""); setDebounced(""); }
    else if (key === "category") { if (value) setCategories((cur) => cur.filter((c) => c !== value)); }
    else if (key === "source") setSource("");
    else if (key === "lang") setLang("all");
    else if (key === "price") setPriceCap("auto");
    else if (key === "obtain") setObtain("auto");
    else if (key === "range") setRange("auto");
    else if (key === "score") setMinScore("all");
    else if (key === "kind") setKindFilter("auto");
    else if (key === "unread") setUnreadOnly(false);
  }, []);
  const identityScope = `${me?.id ?? "guest"}:${adminReady}`;
  // 频道配置没回来之前不取数：未知/过期的 preset 交给服务端会退化成全站流，见 feedStateReady。
    const stats = useApi<Stats>(feedReady && !wallMode ? (statsQuery ? `/api/stats?${statsQuery}` : "/api/stats") : null, identityScope);
  // 游客态「已关闭 / 已收藏」两个固定视图由服务端按 ids 返回：ids 的截断口径收在 lib/guestFilter.ts，
  // 与下面「已关闭 N」那次探针请求共用同一批 id，否则计数和列表用的不是同一批数据。
  const guestIds = guestMode && (preset === "starred" || preset === "hidden")
    ? `&ids=${guestIdsParam(preset === "starred" ? guest.starred : guest.hidden)}` : "";
  // 用请求口径（降级时是固定视图）而不是 state 里的频道 preset
  // 用请求口径（降级时是固定视图）而不是 state 里的频道 preset；query 是 memo 化的，
  // 不能在这里重新 buildFeedQuery —— 那会让 since 每次渲染都变、请求串持续触发重发（S5）。
  // 两边合并：上游的登录墙门禁（feedReady && !wallMode）+ 本分支的可用性判定（canPersonalize）。
  // canPersonalize 在公开站等价于 Boolean(me)，自建站恒为真 —— 否则自建站永远不发 personal=1。
  const items = useApi<{ total: number; items: Item[] }>(feedItemsUrl(feedReady && !wallMode, query, guestIds + personalizeQueryFlag(sort, personalSort, canPersonalize)), identityScope);
  // 「已关闭 N」与列表同源：游客态单独问一次 hidden 视图的 total —— 服务端只数 status='active'、
  // 未删除、且通过游客可见性过滤的行，而 localStorage 里的 id 是历史累积（含已下线 / 已删除的）。
  // 正在看「已关闭」时直接用列表那次请求（同一个 URL），不重复发。
  const closedProbe = useApi<{ total: number; items: Item[] }>(
    guestMode && guest.hidden.length > 0 && preset !== "hidden"
      ? `/api/items?preset=hidden&limit=1&ids=${guestIdsParam(guest.hidden)}`
      : null,
    identityScope,
  );
  const closedResolved = preset === "hidden" ? items.data : closedProbe.data;
  const closedTotal = closedCount({ localIds: guest.hidden, resolvedTotal: closedResolved?.total ?? null });
  // A workspace is explicit; administrator authentication never replaces personal settings.
  const effectiveScope = configurationScope(workspaceScope, isPublicSite, Boolean(me));
  const rulesBase = bootData ? configurationBase(workspaceScope, isPublicSite, Boolean(me), adminReady) : null;
  const pushBase = rulesBase ? rulesBase + "/push" : null;
  const canConfigure = Boolean(rulesBase);
  const configScopeKey = identityScope + ":" + effectiveScope;
  const subs = useApi<{ subscriptions: Subscription[] }>(rulesBase ? rulesBase + "/subscriptions" : null, configScopeKey);
    const sources = useApi<{ sources: Source[] }>(wallMode ? null : "/api/sources", identityScope);
  const runs = useApi<{ runs: Run[] }>(adminReady ? "/api/runs?limit=40" : null);
  const blockRules = useApi<{ rules: BlockRule[]; totalBlocked: number; presets: BlockPreset[] }>(
    rulesBase ? rulesBase + "/block-rules" : null,
    configScopeKey,
  );
  const digests = useApi<{ digests: { date: string; created_at: string; pushed_at: string | null; kind: string; count: number }[] }>(
    "/api/digests",
  );
  const [hotHours, setHotHours] = useState(24);
  const [hotScope, setHotScope] = useState<HotScope>("all");
  const hot = useApi<HotReport>(tab === "hot" ? `/api/hot?hours=${hotHours}&scope=${hotScope}` : null);
  // 管理接口只在就绪后请求，避免公开区刷出一堆 401，也避免无密码模式卡住加载
  const push = useApi<PushPayload>(pushBase, configScopeKey);
  const ai = useApi<AiPayload>(adminReady && tab === "ai" ? "/api/ai" : null);
  const pushLogs = useApi<{ logs: PushLogItem[] }>(pushBase && tab === "push" ? pushBase + "/log?limit=40" : null, configScopeKey);
  const configurationError = tab === "rules" ? subs.error ?? blockRules.error : tab === "push" ? push.error : null;
  const configurationLoading = tab === "rules" ? subs.loading || blockRules.loading : tab === "push" ? push.loading : false;
  const [pushPreview, setPushPreview] = useState<PushPreview | null>(null);
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const activeDate = pickedDate ?? digests.data?.digests?.[0]?.date ?? null;
  const digestDetail = useApi<{
    date: string;
    text: string;
    count: number;
    created_at: string;
    pushed_at: string | null;
    items: Item[];
  }>(activeDate && tab === "digest" ? "/api/digests/" + activeDate : null);

  const [blockedPreview, setBlockedPreview] = useState<Item[] | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailNonce, setDetailNonce] = useState(0);
  const applyFeedState = useCallback((next: FeedState) => {
    setPreset(next.preset);
    setSearch(next.search); setDebounced(next.search.trim()); setSource(next.source);
    setCategories((current) => current.join(",") === next.categories.join(",") ? current : next.categories);
    setLang(next.lang); setSort(next.sort); setRange(next.range); setPriceCap(next.priceCap);
    setMinScore(next.minScore); setObtain(next.obtain); setKindFilter(next.kindFilter); setUnreadOnly(next.unreadOnly);
  }, []);
  const overlayEpoch = useRef(0);
  const closeOverlays = useCallback(() => {
    overlayEpoch.current += 1;
    setDetail(null); setQuickBlock(null); setRelatedOpen(null); setRelatedMap({});
    setPushPreview(null); setBlockedPreview(null); setCatOpen(false); setMobileFilterBar(false);
    setAuthOpen(false); setRssOpen(false); setWelcomeOpen(false); setDetailError(null); setDetailLoading(false);
  }, []);
  const contextKey = identityScope + ":" + effectiveScope + ":" + tab;
  const previousContext = useRef(contextKey);
  useEffect(() => {
    if (previousContext.current !== contextKey) closeOverlays();
    previousContext.current = contextKey;
  }, [contextKey, closeOverlays]);

  useEffect(() => {
    const restore = () => {
      // 配置未就绪（loading / error）时只做「待定」：不按出厂频道判断 preset 是否存在——
      // 用户的自建频道这时还没认出来，回落会把它当成不存在。
      // 就绪后必须校验：已删除的旧 key 原样发给服务端，只会被当成「未知 preset」退化成全站流。
      const next = readFeedState(location.search, channels, { resolveUnknownPreset: channelsStatus === "ready" });
      setTab(readTab(location.hash)); setWorkspaceScope(readWorkspaceScope(location.search));
      applyFeedState(next);
      closeOverlays();
    };
    window.addEventListener("popstate", restore); window.addEventListener("hashchange", restore);
    return () => { window.removeEventListener("popstate", restore); window.removeEventListener("hashchange", restore); };
  }, [closeOverlays, applyFeedState, channels, channelsStatus]);

  // 频道配置到达（含 409 后的重载、失败后的重试）后，先把 preset 归一化，再放开取数与地址栏同步（feedReady）。
  // 归一化规则见 resyncPreset：首页按运行时第一个可见频道，显式/手动选过的只校验是否还存在。
  // 这里**只**动 preset：首屏那次读取本来就来自 URL；而重试/重载期间用户可能已经改过分类/搜索/时间，
  // 用 URL 整份覆盖会把这段时间的改动吞掉（地址栏在 ready+synced 之前是不写的）。
  useEffect(() => {
    if (!shouldResyncUrl(channelsStatus, feedSynced)) return;
    const requested = new URLSearchParams(location.search).get("preset");
    // 加载期间 tab 仍按出厂配置渲染，用户可能已经点过一个频道：那也算显式选择，不能被「首页默认」覆盖。
    const nextPreset = resyncPreset(preset, requested, channels, preset !== initialFeed.preset);
    if (nextPreset !== preset) setPreset(nextPreset);
    setFeedSynced(true);
  }, [channelsStatus, channels, feedSynced, preset, initialFeed.preset]);

  useEffect(() => {
    // 只在真正拿到运行时配置、并且地址栏已按它重读之后才回写地址栏：
    // 配置未回来时同步会把回落 preset 写进 URL；加载失败时 URL 原样保留（R1），等重试成功再校验。
    if (channelsStatus !== "ready" || !feedSynced) return;
    const p = new URLSearchParams(writeFeedSearch(location.search, feedState));
    if (workspaceScope === "site") p.set("workspace", "site"); else p.delete("workspace");
    const search = p.toString();
    const url = tabUrl(location.pathname, search ? "?" + search : "", tab);
    if (url !== location.pathname + location.search + location.hash) history.replaceState(history.state, "", url);
  }, [feedState, tab, workspaceScope, channelsStatus, feedSynced]);
  const detailId = detail?.id;
  useEffect(() => {
    if (!detailId) return;
    const ac = new AbortController();
    setDetailLoading(true); setDetailError(null);
    fetch(`/api/items/${detailId}`, { signal: ac.signal }).then(async (res) => {
      if (!res.ok) throw new Error(t("详情加载失败，请重试"));
      return await res.json() as Item;
    }).then((full) => {
      if (!ac.signal.aborted) setDetail((current) => current?.id === detailId ? { ...current, ...full } : current);
    }).catch((err: unknown) => { if (!ac.signal.aborted) setDetailError(String(err)); })
      .finally(() => { if (!ac.signal.aborted) setDetailLoading(false); });
    return () => ac.abort();
  }, [detailId, detailNonce]);

  const patch = useCallback(
    async (id: number, body: Record<string, unknown>) => {
      if (!bootData) { notify(t("站点配置加载中，请稍后重试")); return; }
      // 公开站未登录：只改本机 localStorage，不发请求，谁也不影响
      if (guestMode) {
        guestPatch(id, body as { starred?: boolean; read?: boolean; status?: string });
        syncGuest();
        // 关闭只在 localStorage 里生效：列表行会立刻消失，但如果没有一句话，
        // 用户只会看到「点完像没反应」（冒烟验收第 1 条）。恢复同理，给一条反向提示。
        if (body.status === "ignored") notify(t("已关闭，可在「已关闭」里找回"));
        else if (body.status === "active") notify(t("已恢复到列表"));
        if (detail && detail.id === id) {
          const next = readGuest();
          setDetail({
            ...detail,
            starred: next.starred.includes(id),
            read: next.read.includes(id),
          });
        }
        return;
      }
      // 自建站配了 ADMIN_TOKEN 且还没解锁：/api/self 必回 401。直接给一句能执行的提示，
      // 而不是让用户点完看到一条「个人状态写入口需要管理密码」的原始报错（审查 R3-P2-4）。
      if (adminGateActive) {
        notify(t("个人功能需要解锁管理区后才能使用（本站在自建模式下配置了管理员密码）"));
        return;
      }
      // 必改第 6 条：开了登录的自建站上匿名访客不是站长本人 —— 服务端会 401，读侧也会清零。
      // 这里先拦一句（而不是发出一次注定失败的请求），提示必须能执行：登录或关掉登录开关。
      if (!personalStateReady) {
        notify(t("本站已开启登录：请先登录再使用个人功能"));
        return;
      }
      // 写入落点必须与「读」一致，规则收在 lib/feedQuery.ts 里以便测试。
      const url = personalStateWritePath(Boolean(me)).item(id);
      const res = await fetch(url, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        notify(err.error ?? t("操作失败"));
        return;
      }
      items.reload();
      stats.reload();
      // 每日精选页是**另一份数据源**（GET /api/digests/:date），与列表互不联动：
      // 不在这里一起刷，日报页点完赞图标永远不变，用户会以为没点上（P1-7）。
      // 只有当前在日报页时才真的发请求（用户不在该 tab 时 url 为 null，reload 只会推高 nonce）。
      if (tab === "digest") digestDetail.reload();
      if (detail && detail.id === id) {
        const next = await fetch(`/api/items/${id}`).then((r) => r.json());
        setDetail((current) => current?.id === id ? next as Item : current);
      }
    },
    [items, stats, detail, guestMode, me, syncGuest, notify, bootData, digestDetail, tab, adminGateActive, personalStateReady],
  );

  const addRule = useCallback(
    async (pattern: string, mode: "keyword" | "regex", scope: string) => {
      // 公开站：登录用户写自己的规则，访客写本机 localStorage
      if (guestMode) {
        guestAddBlock(pattern);
        syncGuest();
        notify(t("已屏蔽，命中这条的条目不再显示"));
        items.reload();
        return;
      }
      const ruleUrl = rulesBase + "/block-rules";
      const res = await fetch(ruleUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pattern, mode, scope }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        notify(err.error ?? t("添加失败"));
        throw new Error(err.error ?? t("添加失败"));
      }
      notify(t("已屏蔽「{pattern}」", { pattern }));
      blockRules.reload();
      items.reload();
      stats.reload();
      setBlockedPreview(null);
      setRelatedMap({});
    },
    [blockRules, items, stats, notify, guestMode, rulesBase, syncGuest],
  );

  const quickBlockAdd = useCallback(
    async (pattern: string, scope: string) => {
      await addRule(pattern, "keyword", scope);
    },
    [addRule],
  );

  const addSubscription = useCallback(
    async (kw: string) => {
      if (guestMode) {
        notify(t("登录后才能订阅关键词（访客偏好只存在本机）"));
        return;
      }
      const res = await fetch(rulesBase + "/subscriptions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ keyword: kw }),
      });
      if (!res.ok) { notify(((await res.json()) as { error?: string }).error ?? t("订阅失败")); throw new Error(t("订阅失败")); }
      subs.reload();
      items.reload();
      notify(t("已订阅「{kw}」", { kw }));
    },
    [subs, items, notify, guestMode, rulesBase],
  );

  const removeSubscription = useCallback(
    async (id: number) => {
      const res = await fetch(rulesBase + "/subscriptions/" + id, { method: "DELETE" });
      if (!res.ok) { notify(t("删除关注词失败")); return; }
      subs.reload();
      items.reload();
    },
    [subs, items, rulesBase, notify],
  );

  const refreshAll = useCallback(() => {
    // 手动刷新是「明确的时间边界」：把 since 锚点推到现在，之后同一筛选下的请求串才会变一次
    setFeedAnchor(Date.now());
    items.reload();
    stats.reload();
    sources.reload();
    runs.reload();
    blockRules.reload();
    setRelatedMap({});
  }, [items, stats, sources, runs, blockRules]);

  const markVisibleRead = useCallback(async () => {
    const page = guestMode ? selectGuestItems(items.data?.items ?? [], guest, preset, unreadOnly) : items.data?.items ?? [];
    const unreadIds = page.filter((i) => !i.read).map((i) => i.id);
    if (!unreadIds.length) return;
    if (guestMode) {
      guestBatch(unreadIds, "read");
      syncGuest();
      notify(t("已在本机把 {n} 条标为已读", { n: unreadIds.length }));
      return;
    }
    if (adminGateActive) {
      notify(t("个人功能需要解锁管理区后才能使用（本站在自建模式下配置了管理员密码）"));
      return;
    }
    // 同 patch：开了登录的自建站上匿名访客的个人状态写不进也读不回（必改第 6 条）。
    if (!personalStateReady) {
      notify(t("本站已开启登录：请先登录再使用个人功能"));
      return;
    }
    // 同 patch：有登录态写个人状态表，没登录的自建站写 items 全局列。
    const res = await fetch(personalStateWritePath(Boolean(me)).batch, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: unreadIds, action: "read" }),
    });
    if (!res.ok) { notify(t("标记已读失败，请重试")); return; }
    notify(t("已将本页 {n} 条标为已读", { n: unreadIds.length }));
    items.reload();
    stats.reload();
  }, [items, stats, notify, guestMode, me, syncGuest, guest, preset, unreadOnly, adminGateActive, personalStateReady]);

// 访客本地隐藏 / 收藏 / 已读与本地屏蔽词在客户端生效；登录用户由服务端按 user_item_states 过滤
  const loadedItems = items.data?.items ?? [];
  const visible = guestMode ? selectGuestItems(loadedItems, guest, preset, unreadOnly) : loadedItems;
  /**
   * 「共 N 条」在游客态必须和过滤后的行数同源：服务端的 total 里还包含本机已隐藏 / 被屏蔽词
   * 命中的条目（它不知道这台浏览器的选择），原样显示就会「行没了、数字没动」（冒烟第 1 条）。
   */
  const feedTotal = guestMode
    ? guestVisibleTotal({ total: items.data?.total ?? 0, loaded: loadedItems.length, visible: visible.length })
    : items.data?.total ?? 0;
  /** 「清理失效记录」只清掉 guest.hidden 里服务端解析不出来的 id，收藏 / 已读一概不动。 */
  const pruneClosed = useCallback(() => {
    // 只按「已关闭」列表那次请求判失效：它按 ?ids= 问了本地前 GUEST_IDS_MAX 条，
    // 返回的 items 就是这批的解析结果。侧栏那个 limit=1 的探针只有 0–1 条，
    // 拿它当解析结果会让没问过的记录全被判成失效 —— 直接不做。
    if (preset !== "hidden" || !closedResolved) return;
    // staleHiddenIds 内部先 slice(0, GUEST_IDS_MAX) 再判：第 101 条起没被问过，不能算失效。
    const stale = staleHiddenIds({ local: guest.hidden, resolved: (closedResolved.items ?? []).map((item) => item.id) });
    if (!stale.length) return;
    const next = readGuest();
    next.hidden = next.hidden.filter((id) => !stale.includes(id));
    writeGuest(next);
    syncGuest();
    notify(t("已清理 {n} 条失效记录", { n: stale.length }));
  }, [closedResolved, guest.hidden, notify, preset, syncGuest]);
  const currentIndex = detail ? visible.findIndex((i) => i.id === detail.id) : -1;

  const enabledSources = (sources.data?.sources ?? []).filter((s) => s.enabled || showAllSources);
  const grouped = SOURCE_GROUPS.map((g) => ({
    ...g,
    sources: enabledSources.filter((s) => groupOfSource(s) === g.key),
  })).filter((g) => g.sources.length > 0);

  // 公开区显示「资源流 / 今日热点 / 每日精选」，其余 Tab 只有进管理区后才出现
  const tabs: { key: Tab; label: string; icon: typeof Activity; badge?: number }[] = [
    { key: "feed", label: t("资源流"), icon: Activity },
    { key: "hot", label: t("今日热点"), icon: Flame },
    { key: "digest", label: t("每日精选"), icon: Radar },
    { key: "search", label: t("外部检索"), icon: Globe },
    ...(me ? [{ key: "me" as Tab, label: t("账号与通知"), icon: User }] : []),
    ...(!adminReady && me ? [
      { key: "rules" as Tab, label: t("我的订阅与屏蔽"), icon: ShieldBan, badge: blockRules.data?.rules.length },
      { key: "push" as Tab, label: t("我的推送规则"), icon: Zap, badge: push.data?.stats.queued },
    ] : []),
    ...(adminReady ? ADMIN_ENTRIES.map((entry) => ({
      ...entry,
      label: entry.key === "rules" ? effectiveScope === "personal" ? t("我的订阅与屏蔽") : t("全站订阅与屏蔽")
        : entry.key === "push" ? effectiveScope === "personal" ? t("我的推送规则") : t("全站推送规则") : entry.label,
      badge: entry.key === "rules" ? blockRules.data?.rules.length : entry.key === "push" ? push.data?.stats.queued : undefined,
    })) : [{ key: "admin" as const, label: t("管理区"), icon: Lock }]),
  ];
  const navigationGroup = (key: Tab) => key === "me" || ((key === "rules" || key === "push") && effectiveScope === "personal") ? t("个人空间") : t("站点管理");

  const handleTab = (key: Tab, feedPatch: Partial<FeedState> = {}) => {
    const nextFeed = { ...feedState, search: search.trim(), ...feedPatch };
    // 切 tab 时把当前 feed 状态写回地址栏：preset 始终显式写入（见 writeFeedSearch），
    // 所以切到「今日热点」再回来不会丢频道；还没就绪时只切 hash，不动 feed 参数。
    const p = new URLSearchParams(feedReady ? writeFeedSearch(location.search, nextFeed) : location.search);
    const targetScope = key === "admin" ? "site" : workspaceScope;
    if (targetScope === "site") p.set("workspace", "site"); else p.delete("workspace");
    const queryString = p.toString();
    const url = tabUrl(location.pathname, queryString ? "?" + queryString : "", key);
    if (url !== location.pathname + location.search + location.hash) history.pushState(history.state, "", url);
    if (key === "admin") setWorkspaceScope("site");
    applyFeedState(nextFeed); closeOverlays(); setTab(key);
  };
  const changeWorkspace = (next: WorkspaceScope) => {
    const p = new URLSearchParams(feedReady ? writeFeedSearch(location.search, feedState) : location.search);
    if (next === "site") p.set("workspace", "site"); else p.delete("workspace");
    const value = p.toString();
    const url = tabUrl(location.pathname, value ? "?" + value : "", tab);
    if (url !== location.pathname + location.search + location.hash) history.pushState(history.state, "", url);
    closeOverlays(); setWorkspaceScope(next);
  };
  /**
   * 频道保存后：前台 tab 立刻换新配置；当前频道被删掉或隐藏时切到第一个可见频道，
   * 否则会出现「没有任何 tab 高亮」的死状态。
   */
  const handleChannelsSaved = useCallback((next: ChannelConfig[], version: number) => {
    setChannels(next);
    setChannelsVersion(version);
    // 只处理「当前频道没了」这一种情况（切到第一个可见频道）；
    // 保存配置不动用户正在用的筛选：被移出频道的合法分类继续留在 URL 与请求里，
    // 由服务端按「交集为空 = 命中 0 条」表达，而不是在这里把它悄悄删掉（见 R4/A2）。
    const nextPreset = presetAfterSave(preset, next);
    // 自动回落只改 preset：用户设的分类/时间/形态等筛选原样保留（S4）
    if (nextPreset !== preset) switchPreset(nextPreset, { keepFilters: true });
  }, [preset, switchPreset]);


  // 配置没就绪时不给导出链接：那时的 query 还没按运行时频道校正（导出通道就会导出别的频道）
  const exportUrl = feedReady ? "/api/export?format=md&" + query.replace(/limit=\d+/, "limit=300") : null;


  // 账号态：侧栏底部（移动端在侧栏 Sheet 里）
  const accountKind = me ? (me.linuxdoId === null ? t("本地账号") : me.linuxdoId < 0 ? "GitHub" : t("LINUX DO 信任等级 {level}", { level: me.trustLevel })) : "";
  const accountNode = me ? (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton size="lg" onClick={() => handleTab("me")} aria-label={t("打开个人中心")} title={t("个人中心与推送渠道")} data-close-sidebar="">
          <Avatar>
            {me.avatarUrl && <AvatarImage src={me.avatarUrl} alt="" />}
            <AvatarFallback>{(me.name ?? me.username).slice(0, 1).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="grid min-w-0 flex-1 text-left text-sm leading-tight" title={`${me.name ?? me.username} · ${accountKind}`}>
            <span className="truncate font-medium">{me.name ?? me.username}</span>
            <span className="truncate text-xs text-muted-foreground">{accountKind}</span>
          </div>
        </SidebarMenuButton>
        <SidebarMenuAction onClick={() => void logout()} title={t("退出登录")} aria-label={t("退出登录")}>
          <LogOut />
        </SidebarMenuAction>
      </SidebarMenuItem>
    </SidebarMenu>
  ) : bootData?.loginEnabled ? (
    <Button
      type="button"
      size="sm"
      className="w-full"
      data-close-sidebar=""
      onClick={() => {
        setAuthHash(null);
        setAuthOpen(true);
      }}
      title={t("用 LINUX DO 登录")}
    >
      <User /> {t("登录")}
    </Button>
  ) : null;

  // 侧栏导航：前 4 个公开页不带分组标题，其余按「个人空间 / 站点管理」连续分组
  const navSections: { label: string; entries: typeof tabs }[] = [];
  for (const entry of tabs.slice(4)) {
    const label = navigationGroup(entry.key);
    const last = navSections[navSections.length - 1];
    if (last && last.label === label) last.entries.push(entry);
    else navSections.push({ label, entries: [entry] });
  }
  const navItem = (entry: (typeof tabs)[number], badge: number | undefined) => (
    <SidebarMenuItem key={entry.key}>
      <SidebarMenuButton
        isActive={tab === entry.key}
        data-tab={entry.key}
        data-tour={entry.key === (adminReady ? "site" : "admin") ? "settings" : undefined}
        data-close-sidebar=""
        aria-label={entry.label}
        aria-current={tab === entry.key ? "page" : undefined}
        onClick={() => handleTab(entry.key)}
      >
        <entry.icon />
        <span>{entry.label}</span>
      </SidebarMenuButton>
      {typeof badge === "number" && badge > 0 && <SidebarMenuBadge className="tabular-nums">{badge}</SidebarMenuBadge>}
    </SidebarMenuItem>
  );
  const quickViews = SECONDARY_VIEWS.filter((view) => view.key !== "review" || adminReady);

  // 登录墙：未登录访客只看得到登录页，工作台一个节点都不渲染（首屏就是登录）
  if (wallScreen && bootData) return <LoginWall boot={bootData} initialHash={authHash} onAdmin={() => handleTab("admin")} />;
  return (
    <SidebarProvider>
      <Sidebar collapsible="offcanvas">
        <SidebarDismiss>
        <SidebarHeader>
          <div className="flex items-center gap-2 px-2 pt-1">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Radar className="size-4" aria-hidden="true" />
            </div>
            <div className="grid min-w-0 flex-1 leading-tight">
              <h1 className="truncate text-sm font-semibold">{t("资源雷达")}</h1>
              <span className="truncate text-xs text-muted-foreground tabular-nums">
                {stats.data?.totals.aiKept ?? "—"} {t("精选")}
              </span>
            </div>
          </div>
          {/* 说明 / RSS / GitHub / 主题 / 语言：移动端随侧栏 Sheet 一起出现 */}
          <div className="flex items-center gap-1 px-2">
            <Button type="button" variant="outline" size="icon-sm" onClick={() => setWelcomeOpen(true)} title={t("站点说明与使用提示")} aria-label={t("站点说明与使用提示")} data-close-sidebar="">
              <BookOpen />
            </Button>
            <Button type="button" variant="outline" size="icon-sm" onClick={() => setRssOpen(true)} data-tour="rss" title={t("RSS 订阅地址")} aria-label={t("RSS 订阅地址")} data-close-sidebar="">
              <Globe2 />
            </Button>
            <Button asChild variant="outline" size="icon-sm">
              <a href={REPO_URL} target="_blank" rel="noreferrer" title={t("主仓库 · GitHub")} aria-label={t("GitHub 主仓库")}>
                <Github />
              </a>
            </Button>
            <span className="flex items-center gap-1" data-tour="appearance">
              <ThemeSwitch className="shrink-0" />
              <LangSwitch className="shrink-0" />
            </span>
          </div>
          {/* 搜索框（/ 快捷键聚焦） */}
          <div className="flex items-center gap-2" data-tour="search">
            <InputGroup>
              <InputGroupInput
                ref={searchRef}
                maxLength={300}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { handleTab("feed", tab === "feed" ? { search: e.currentTarget.value.trim() } : { ...DEFAULT_FEED_STATE, search: e.currentTarget.value.trim() }); return; }
                  if (e.key === "Escape") {
                    if (search) {
                      setSearch("");
                      setDebounced("");
                    } else {
                      e.currentTarget.blur();
                    }
                  }
                }}
                placeholder={t("搜索资源、兑换码…")}
                data-close-sidebar-enter=""
              />
              <InputGroupAddon>
                <Search />
              </InputGroupAddon>
              <InputGroupAddon align="inline-end">
                {search ? (
                  <InputGroupButton
                    size="icon-xs"
                    onClick={() => {
                      setSearch("");
                      setDebounced("");
                    }}
                    title={t("清空搜索")}
                    aria-label={t("清空搜索")}
                  >
                    <X />
                  </InputGroupButton>
                ) : (
                  <Kbd className="hidden md:inline-flex">/</Kbd>
                )}
              </InputGroupAddon>
            </InputGroup>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => {
                // 不再开抽屉：外部检索有自己的页面，这里只把当前关键词带过去
                const word = debounced.trim();
                history.replaceState(null, "", searchUrl(location.pathname, location.search, word, []));
                setSearchSeed({ q: word, sources: [] });
                setTab("search");
              }}
              disabled={!debounced.trim()}
              title={t("外部资源检索（第三方来源，未经验证）")}
              aria-label={t("外部资源检索")}
              data-close-sidebar=""
            >
              <Globe />
            </Button>
          </div>
        </SidebarHeader>

        <SidebarContent>
          {isPublicSite && (guest.hidden.length > 0 || guest.starred.length > 0 || guest.read.length > 0 || guest.blocked.length > 0) && (
            <SidebarGroup>
              <div className="flex flex-col items-start gap-1 rounded-lg border bg-background p-3 text-xs text-muted-foreground">
                <span>{t("本机偏好：收藏 {starred} · 已读 {read} · 已关闭 {hidden}", { starred: guest.starred.length, read: guest.read.length, hidden: closedTotal })}</span>
                {bootData?.loginEnabled && (
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    className="px-0"
                    onClick={async () => {
                      if (!me) { setAuthOpen(true); return; }
                      const r = await importGuestToAccount(guest);
                      if (r.ok) {
                        notify(t("已合并 {n} 条偏好到账号", { n: r.imported }));
                        syncGuest();
                        items.reload();
                        stats.reload();
                        blockRules.reload();
                      } else {
                        notify(r.error ?? t("合并失败"));
                      }
                    }}
                  >
                    {me ? t("合并到当前账号") : t("登录后合并")}
                  </Button>
                )}
              </div>
            </SidebarGroup>
          )}

          <nav ref={mobileNavRef} aria-label={t("页面导航")}>
            <SidebarGroup>
              <SidebarMenu>
                {tabs.slice(0, 4).map((entry) => navItem(entry, entry.key === "feed" ? stats.data?.totals.unread : undefined))}
              </SidebarMenu>
            </SidebarGroup>
            {navSections.map((section, index) => (
              <SidebarGroup key={index + ":" + section.label}>
                <SidebarGroupLabel>{section.label}</SidebarGroupLabel>
                <SidebarMenu>{section.entries.map((entry) => navItem(entry, entry.badge))}</SidebarMenu>
              </SidebarGroup>
            ))}
          </nav>

          {tab !== "feed" && (
            <SidebarGroup>
              <nav aria-label={t("个人快捷入口")}>
                <SidebarGroupLabel>{t("我的")}</SidebarGroupLabel>
                <SidebarMenu>
                  {SECONDARY_VIEWS.filter((view) => view.key === "starred" || view.key === "hidden").map((view) => (
                    <SidebarMenuItem key={view.key}>
                      <SidebarMenuButton data-close-sidebar="" onClick={() => handleTab("feed", { ...DEFAULT_FEED_STATE, preset: view.key })}>
                        <view.icon />
                        <span>{view.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </nav>
            </SidebarGroup>
          )}

          {/* 快捷视图 & 数据源：只在资源流里出现；移动端随侧栏 Sheet 打开 */}
          {tab === "feed" && (
            <>
              <SidebarGroup>
                <SidebarGroupLabel>{t("快捷视图")}</SidebarGroupLabel>
                <SidebarMenu>
                  {quickViews.map((view) => (
                    <SidebarMenuItem key={view.key}>
                      <SidebarMenuButton
                        isActive={preset === view.key}
                        aria-current={preset === view.key ? "page" : undefined}
                        data-close-sidebar=""
                        onClick={() => switchPreset(view.key)}
                      >
                        <view.icon />
                        <span>{view.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroup>
              <SidebarGroup>
                <div className="flex items-center justify-between gap-2">
                  <SidebarGroupLabel>{t("数据源")}</SidebarGroupLabel>
                  <Button type="button" variant="link" size="xs" onClick={() => setShowAllSources((v) => !v)}>
                    {showAllSources ? t("隐藏禁用") : t("显示全部")}
                  </Button>
                </div>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton isActive={source === ""} data-close-sidebar="" onClick={() => setSource("")}>
                      <LayoutGrid />
                      <span>{t("全部来源")}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  {grouped.map((group) => {
                    const collapsed = collapsedGroups[group.key] ?? !group.sources.some((item) => item.id === source);
                    const total = group.sources.reduce((sum, item) => sum + item.items, 0);
                    return (
                      <SidebarMenuItem key={group.key}>
                        <SidebarMenuButton aria-expanded={!collapsed} onClick={() => setCollapsedGroups((m) => ({ ...m, [group.key]: !m[group.key] }))}>
                          {collapsed ? <ChevronRight /> : <ChevronDown />}
                          <span>{group.label}</span>
                        </SidebarMenuButton>
                        <SidebarMenuBadge className="tabular-nums">{total}</SidebarMenuBadge>
                        {!collapsed && (
                          <SidebarMenuSub>
                            {group.sources.map((item) => (
                              <SidebarMenuSubItem key={item.id}>
                                <SidebarMenuSubButton asChild isActive={source === item.id}>
                                  <button
                                    type="button"
                                    className="w-full"
                                    data-close-sidebar=""
                                    onClick={() => setSource(item.id === source ? "" : item.id)}
                                    title={item.id + " · " + t("采集周期 {interval}", { interval: formatInterval(item.interval_sec) })}
                                  >
                                    <span className={"min-w-0 flex-1 truncate text-left" + (item.enabled ? "" : " text-muted-foreground")}>{item.name}</span>
                                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{item.items}</span>
                                  </button>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            ))}
                          </SidebarMenuSub>
                        )}
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroup>
            </>
          )}
        </SidebarContent>

        {accountNode && <SidebarFooter data-tour="account">{accountNode}</SidebarFooter>}
        </SidebarDismiss>
        <SidebarRail />
      </Sidebar>

      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4">
          <SidebarTrigger className="-ml-1" data-tour-fallback="search rss account settings appearance" />
          <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
          <Breadcrumb className="min-w-0">
            <BreadcrumbList>
              <BreadcrumbItem className="hidden md:block">
                {tab === "me" || ((tab === "rules" || tab === "push") && effectiveScope === "personal") ? t("个人空间") : ADMIN_TABS.has(tab) || tab === "admin" ? t("管理工作台") : t("公开内容")}
              </BreadcrumbItem>
              <BreadcrumbSeparator className="hidden md:block" />
              <BreadcrumbItem className="min-w-0">
                <BreadcrumbPage className="truncate">{tabs.find((entry) => entry.key === tab)?.label ?? t("管理区")}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            {tab === "feed" && (
              <>
                <span className="hidden text-sm text-muted-foreground tabular-nums sm:inline">
                  24h <strong className="font-semibold text-foreground">+{stats.data?.totals.last24h ?? "—"}</strong>
                </span>
                <Button asChild variant="ghost" size="icon-sm">
                  <a href={exportUrl ?? undefined} title={t("按当前筛选导出 Markdown")} aria-label={t("按当前筛选导出 Markdown")}>
                    <Download />
                  </a>
                </Button>
              </>
            )}
            <Button type="button" variant="outline" size="icon-sm" onClick={refreshAll} title={t("刷新数据")} aria-label={t("刷新数据")}>
              <RefreshCw className={items.loading ? "animate-spin" : undefined} />
            </Button>
          </div>
        </header>

        {/* 主内容区：资源流整宽铺开，其余页面统一留白 */}
        <div className={tab === "feed" ? "flex min-w-0 flex-1 flex-col" : "flex min-w-0 flex-1 flex-col gap-6 p-4 md:p-6"}>
          {(ADMIN_TABS.has(tab) || tab === "admin") && <WorkspaceScopeBar
            scope={tab === "rules" || tab === "push" ? effectiveScope : "site"}
            subject={tab === "rules" ? "rules" : tab === "push" ? "push" : "admin"}
            canSwitch={Boolean(isPublicSite && me && (tab === "rules" || tab === "push"))}
            siteAllowed={adminReady} onChange={changeWorkspace} onOpenProfile={() => handleTab("me")}
          />}
          {configurationError && (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertDescription>
                <p>{t("配置加载失败：")}{configurationError}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => { subs.reload(); blockRules.reload(); push.reload(); }}>{t("重新加载")}</Button>
              </AlertDescription>
            </Alert>
          )}
          {canConfigure && configurationLoading && <div role="status" aria-label={t("配置加载中")} className="flex flex-col gap-4">
            <Skeleton className="h-4 w-40" /><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" />
          </div>}
          {/* 懒加载的面板首次进入时给一个轻量占位，避免整页闪白 */}
          <Suspense
            fallback={
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                <Spinner aria-hidden="true" /> {t("载入中…")}
              </div>
            }
          >
          {(tab === "admin" || (ADMIN_TABS.has(tab) && !((tab === "rules" || tab === "push") ? canConfigure : adminReady))) && (
            <AdminGate protectedMode={protectedMode} authChecked={authChecked} entryAllowed={adminEntryAllowed} onAuthChange={setAdminAuthed}>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {ADMIN_ENTRIES.map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => { setWorkspaceScope("site"); handleTab(entry.key); }}
                    className="group rounded-xl text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <Card className="h-full transition-shadow group-hover:shadow-md">
                      <CardHeader>
                        <div className="mb-2 flex size-9 items-center justify-center rounded-lg bg-muted text-foreground">
                          <entry.icon className="size-4" />
                        </div>
                        <CardTitle>{entry.label}</CardTitle>
                        <CardDescription>{entry.desc}</CardDescription>
                      </CardHeader>
                    </Card>
                  </button>
                ))}
              </div>
            </AdminGate>
          )}

          {tab === "feed" && (
            <>
              {firstVisitNotice && bootData && (
                <section className="px-4 pt-4 md:px-6" aria-label={t("站点公告")}>
                  <Alert>
                    <Info />
                    <AlertTitle className="pr-8">{t(bootData.onboarding.title)}</AlertTitle>
                    <AlertDescription>
                      <Button type="button" variant="link" size="sm" className="px-0" onClick={() => setWelcomeOpen(true)}>{t("查看说明")}</Button>
                    </AlertDescription>
                    <Button type="button" variant="ghost" size="icon-sm" className="absolute top-2 right-2" aria-label={t("收起站点公告")} onClick={closeWelcome}>
                      <X />
                    </Button>
                  </Alert>
                </section>
              )}

              {/* 频道：shadcn Tabs；频道多时横向滚动 + 右侧翻页按钮；移动端右侧是筛选开关 */}
              <div className="flex items-center gap-2 px-4 pt-4 md:px-6">
                <Tabs value={preset} onValueChange={(next) => switchPreset(next || preset)} activationMode="manual" className="min-w-0 flex-1">
                  <TabsList
                    ref={channelRef}
                    onScroll={syncChannelScroll}
                    aria-label={t("内容频道")}
                    data-tour="channels"
                    className="no-scrollbar max-w-full justify-start overflow-x-auto"
                  >
                    {channelTabs.map((p) => (
                      <TabsTrigger
                        key={p.key}
                        value={p.key}
                        className="flex-none"
                        // 点当前频道 = 重新应用频道默认筛选（与切换频道同一条 switchPreset 路径）
                        onMouseDown={(event) => { if (event.button === 0 && !event.ctrlKey && p.key === preset) switchPreset(preset); }}
                        onKeyDown={(event) => { if ((event.key === "Enter" || event.key === " ") && p.key === preset) switchPreset(preset); }}
                      >
                        <p.icon />
                        {p.label}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
                {(channelScroll.left || channelScroll.right) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={channelScroll.right ? t("更多频道") : t("前面频道")}
                    onClick={() => channelRef.current?.scrollBy({ left: channelScroll.right ? 240 : -240, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
                  >
                    <ChevronRight className={channelScroll.right ? undefined : "rotate-180"} />
                  </Button>
                )}
                <Button
                  type="button"
                  variant={mobileFilterBar ? "secondary" : "outline"}
                  size="icon-sm"
                  data-tour="filters"
                  onClick={() => setMobileFilterBar((v) => !v)}
                  className="relative sm:hidden"
                  title={t("筛选条件")}
                  aria-label={t("筛选条件")}
                  aria-expanded={mobileFilterBar}
                >
                  <SlidersHorizontal />
                  {activeFilterCount > 0 && (
                    <Badge className="absolute -top-1.5 -right-1.5 tabular-nums">{activeFilterCount}</Badge>
                  )}
                </Button>
              </div>

              <div data-tour="toolbar" className="pt-2"><FeedToolbar
                policyLabels={policyLabels}
                loading={!feedReady || items.loading}
                total={feedTotal}
                view={viewMode}
                onView={updateViewMode}
                showSummary={showRowSummary}
                canToggleSummary={viewMode === "compact"}
                onToggleSummary={toggleRowSummary}
                canMarkRead={personalStateReady && visible.some((item) => !item.read)}
                onMarkRead={() => void markVisibleRead()}
                canPersonalize={canPersonalize}
                personalAvailable={sort === "score"}
                personal={personalSort}
                onTogglePersonal={togglePersonalSort}
              /></div>

              {/* 筛选工具条（根据当前频道自适应隐藏无关的价格/方式筛选） */}
              <div
                className={"flex-col gap-3 border-b px-4 py-3 md:px-6 " + (mobileFilterBar ? "flex" : "hidden sm:flex")}
                data-tour="filters"
              >
                <div className="flex flex-wrap items-center gap-2">
                  {/* 分类多选浮层（展开查看全部分类） */}
                  <div ref={catRef}>
                    <Popover open={catOpen} onOpenChange={setCatOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant={categories.length ? "secondary" : "outline"}
                          size="sm"
                          aria-expanded={catOpen}
                          aria-controls="category-filter-options"
                        >
                          <span>
                            {categories.length === 0
                              ? t("分类")
                              : categories.length === 1
                                ? t("分类：{name}", { name: t(categoryLabelForPreset(categories[0]!, preset, channels)) })
                                : t("分类：已选 {n} 项", { n: categories.length })}
                          </span>
                          <ChevronDown />
                        </Button>
                      </PopoverTrigger>
                      {/* 浮层挂在 body 上，不在 catRef 里：拦下原生 mousedown，免得「点外面关闭」的监听把点选当成外部点击 */}
                      <PopoverContent
                        id="category-filter-options"
                        role="group"
                        aria-label={t("筛选分类")}
                        align="start"
                        sideOffset={6}
                        onMouseDown={(event) => event.nativeEvent.stopImmediatePropagation()}
                        className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3"
                      >
                        <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                          <span>{preset === "news" ? t("要闻栏目（支持多选）") : preset === "info" ? t("行业资讯栏目（支持多选）") : preset === "deal" ? t("好价分类（支持多选）") : preset === "opensource" ? t("开源方向（支持多选）") : t("分类（支持多选）")}</span>
                          {categories.length > 0 && (
                            <Button type="button" variant="link" size="xs" onClick={() => setCategories([])}>
                              {t("清空")}
                            </Button>
                          )}
                        </div>
                        <div className="grid max-h-64 grid-cols-2 gap-2 overflow-auto">
                          {(() => {
                            const countMap = new Map((stats.data?.byCategory ?? []).map((c) => [c.category ?? "other", c.n]));
                            // 降级时用请求口径（固定视图 = 全部分类），否则频道口径下这里会是空列表
                            const allowed = categoriesForPreset(requestFeed.preset, channels);
                            const ordered = [...allowed].sort((a, b) => (countMap.get(b) ?? 0) - (countMap.get(a) ?? 0));
                            return ordered.map((key) => {
                              const n = countMap.get(key) ?? 0;
                              const checked = categories.includes(key);
                              return (
                                <Toggle
                                  key={key}
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  pressed={checked}
                                  onPressedChange={() =>
                                    setCategories((cur) =>
                                      cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key],
                                    )
                                  }
                                  className={"min-w-0 justify-between" + (n > 0 || checked ? "" : " text-muted-foreground")}
                                >
                                  <span className="truncate">{t(categoryLabelForPreset(key, requestFeed.preset, channels))}</span>
                                  <span className="text-xs text-muted-foreground tabular-nums">{n}</span>
                                </Toggle>
                              );
                            });
                          })()}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>

                  {/* 内容形态筛选 */}
                  {advancedFilters && <NativeSelect
                    value={kindFilter}
                    onChange={(e) => setKindFilter(e.target.value)}
                    size="sm"
                    title={t("内容形态")}
                  >
                    {/* 继承自频道的默认标签按**实际请求口径**算：降级成「全部收录」时不能还写「真福利」 */}
                    <NativeSelectOption value="auto">{t("形态：")}{t(inheritedFilterLabels(requestFeed.preset).kind)}</NativeSelectOption>
                    <NativeSelectOption value="all">{t("形态：全部（含其它）")}</NativeSelectOption>
                    {KIND_ORDER.map((k) => (
                      <NativeSelectOption key={k} value={k}>
                        {t(KIND_LABEL[k] ?? k)}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>}

                  {advancedFilters && <>
                  {/* 语言筛选 */}
                  <NativeSelect
                    value={lang}
                    onChange={(e) => setLang(e.target.value as "all" | "zh" | "en")}
                    size="sm"
                    title={t("按标题语言筛选")}
                  >
                    <NativeSelectOption value="all">{t("语言：全部")}</NativeSelectOption>
                    <NativeSelectOption value="zh">{t("仅看中文")}</NativeSelectOption>
                    <NativeSelectOption value="en">{t("仅看英文")}</NativeSelectOption>
                  </NativeSelect>
                  </>}

                  {advancedFilters && preset !== "news" && preset !== "info" && preset !== "opensource" && (
                    <>
                      <NativeSelect
                        value={priceCap}
                        onChange={(e) => setPriceCap(e.target.value)}
                        size="sm"
                        title={t("价格上限")}
                      >
                        <NativeSelectOption value="auto">
                          {t("价格：不限")}
                        </NativeSelectOption>
                        <NativeSelectOption value="all">{t("价格：不限")}</NativeSelectOption>
                        <NativeSelectOption value="free">{t("仅白嫖 (0 元)")}</NativeSelectOption>
                        <NativeSelectOption value="5">{t("≤ 5 元")}</NativeSelectOption>
                        <NativeSelectOption value="10">{t("≤ 10 元")}</NativeSelectOption>
                        <NativeSelectOption value="30">{t("≤ 30 元")}</NativeSelectOption>
                        <NativeSelectOption value="100">{t("≤ 100 元")}</NativeSelectOption>
                      </NativeSelect>

                      {advancedFilters && <NativeSelect
                        value={obtain}
                        onChange={(e) => setObtain(e.target.value)}
                        size="sm"
                        title={t(OBTAIN_HINT[obtain] ?? "获取方式")}
                      >
                        <NativeSelectOption value="auto">
                          {t("方式：")}{t(inheritedFilterLabels(requestFeed.preset).obtain)}
                        </NativeSelectOption>
                        <NativeSelectOption value="all">{t("方式：全部（含抽奖/试用）")}</NativeSelectOption>
                        <NativeSelectOption value="free">{t("仅直接白嫖")}</NativeSelectOption>
                        <NativeSelectOption value="conditional">{t("有条件领取")}</NativeSelectOption>
                        <NativeSelectOption value="lottery">{t("抽奖/开奖")}</NativeSelectOption>
                        <NativeSelectOption value="trial">{t("免费试用")}</NativeSelectOption>
                        <NativeSelectOption value="promo">{t("推广/引流")}</NativeSelectOption>
                        <NativeSelectOption value="paid">{t("需付费")}</NativeSelectOption>
                      </NativeSelect>}
                    </>
                  )}

                  <NativeSelect
                    value={range}
                    onChange={(e) => setRange(e.target.value)}
                    size="sm"
                    title={t("发布时间窗口")}
                  >
                    <NativeSelectOption value="auto">
                      {t("时间：")}{t(inheritedFilterLabels(requestFeed.preset).range)}
                    </NativeSelectOption>
                    <NativeSelectOption value="all">{t("时间：不限")}</NativeSelectOption>
                    <NativeSelectOption value="1d">{t("24 小时内")}</NativeSelectOption>
                    <NativeSelectOption value="3d">{t("3 天内")}</NativeSelectOption>
                    <NativeSelectOption value="7d">{t("一周内")}</NativeSelectOption>
                    <NativeSelectOption value="30d">{t("一个月内")}</NativeSelectOption>
                  </NativeSelect>

                  {advancedFilters && <NativeSelect
                    value={minScore}
                    onChange={(e) => setMinScore(e.target.value)}
                    size="sm"
                    title={t("最低评分")}
                  >
                    <NativeSelectOption value="all">{t("评分：不限")}</NativeSelectOption>
                    <NativeSelectOption value="50">{t("≥ 50 分")}</NativeSelectOption>
                    <NativeSelectOption value="60">{t("≥ 60 分")}</NativeSelectOption>
                    <NativeSelectOption value="70">{t("≥ 70 分")}</NativeSelectOption>
                  </NativeSelect>}

                  <NativeSelect
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                    size="sm"
                    title={t("排序方式")}
                  >
                    <NativeSelectOption value="newest">{t("最新")}</NativeSelectOption>
                    <NativeSelectOption value="score">{t("高分")}</NativeSelectOption>
                    <NativeSelectOption value="oldest">{t("最早")}</NativeSelectOption>
                    <NativeSelectOption value="expiring">{t("快截止")}</NativeSelectOption>
                    {preset !== "news" && preset !== "info" && <NativeSelectOption value="price_asc">{t("低价")}</NativeSelectOption>}
                  </NativeSelect>

                  <Toggle
                    type="button"
                    variant="outline"
                    size="sm"
                    pressed={unreadOnly}
                    onPressedChange={() => setUnreadOnly((v) => !v)}
                  >
                    {t("未读")}
                  </Toggle>

                  <Button type="button" variant="ghost" size="sm" aria-label={advancedFilters ? t("收起高级筛选") : t("高级筛选")} aria-expanded={advancedFilters} onClick={() => setAdvancedFilters((v) => !v)}>
                    <SlidersHorizontal /> {advancedFilters ? t("收起高级筛选") : t("高级筛选")}
                    {(kindFilter !== "auto" || obtain !== "auto" || minScore !== "all") && <span className="size-1.5 rounded-full bg-primary" aria-label={t("高级条件已生效")} />}
                  </Button>
                </div>
                <ActiveFilters
                  state={feedState}
                  onRemove={removeFilter}
                  onReset={resetFilters}
                  sourceName={sourceName}
                  categoryName={(category) => t(categoryLabelForPreset(category, preset, channels))}
                />
              </div>
              {activeFilterCount > 0 && !mobileFilterBar && <div className="flex items-center justify-between gap-2 border-b px-4 py-2 sm:hidden">
                <Button type="button" variant="ghost" size="sm" onClick={() => setMobileFilterBar(true)} className="min-w-0 flex-1 justify-start">
                  <span className="truncate">{t("已筛选 {n} 项", { n: activeFilterCount })}{source ? ` · ${sourceName(source)}` : ""}{categories.length ? ` · ${categories.map((cat) => t(categoryLabelForPreset(cat, preset, channels))).join("、")}` : ""} · {t("查看条件")}</span>
                </Button>
                <Button type="button" variant="link" size="sm" onClick={resetFilters}>{t("清除")}</Button>
              </div>}

              {/* 频道配置还没回来：只占位，不发请求也不显示空态 */}
              {!feedReady && (
                <div role="status" className="flex flex-col items-center gap-3 px-6 py-20 text-center">
                  <Spinner aria-hidden="true" className="text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">{t("频道配置加载中…")}</p>
                  {/* 卡住的请求最多等 8 秒就会落到 error；这里再给一个手动出口，不必整页刷新 */}
                  <Button type="button" variant="outline" size="sm" onClick={retryChannels}>{t("重新加载")}</Button>
                </div>
              )}
              {/* 配置加载失败：不冒用出厂频道，改用固定视图继续可用；标题按**实际视图**写，不写原频道名 */}
              {channelsStatus === "error" && (
                <div className="px-4 pt-4 md:px-6">
                  <Alert variant="destructive">
                    <CircleAlert />
                    <AlertTitle>{t("正在显示「{view}」", { view: t(presets.find((p) => p.key === requestFeed.preset)?.label ?? "全部收录") })}</AlertTitle>
                    <AlertDescription>
                      <p>{t("频道配置加载失败，暂时只列出固定视图")}</p>
                      <Button type="button" variant="outline" size="sm" onClick={retryChannels}>{t("重新加载")}</Button>
                    </AlertDescription>
                  </Alert>
                </div>
              )}
              {items.error && (
                <div className="px-4 pt-4 md:px-6">
                  <Alert variant="destructive">
                    <CircleAlert />
                    <AlertDescription>
                      <p>{t("加载失败：")}{items.error}</p>
                      <Button type="button" variant="outline" size="sm" onClick={items.reload}>{t("重新加载")}</Button>
                    </AlertDescription>
                  </Alert>
                </div>
              )}
              {items.loading && !visible.length && <div role="status" aria-label={t("资源加载中")} className="divide-y">
                {Array.from({ length: 5 }, (_, index) => <div key={index} className="flex items-center gap-4 px-4 py-5 md:px-6">
                  <Skeleton className="h-4 w-9" /><div className="flex flex-1 flex-col gap-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/3" /></div>
                </div>)}
              </div>}

              {viewMode === "compact" ? (
                <div key={`compact-${preset}`} className="list-enter">
                  {visible.map((item) => (
                    <Fragment key={item.id}>
                      <CompactRow
                        canLike={canLike}
                        item={item}
                        showSummary={showRowSummary}
                        sourceName={sourceName}
                        selected={detail?.id === item.id}
                        onPatch={patch}
                        onOpen={setDetail}
                        onQuickBlock={setQuickBlock}
                        onCopyCode={copyCode}
                        expanded={relatedOpen === item.id}
                        onToggleRelated={(id) => setRelatedOpen((cur) => (cur === id ? null : id))}
                      />
                      {relatedOpen === item.id && relatedMap[item.id] ? (
                        <div className="pop-enter flex flex-col gap-2 border-b bg-muted/50 px-4 py-3 md:px-6">
                          <div className="text-xs font-medium text-muted-foreground">
                            {t("同一事件 / 福利的其他 {n} 条来源报道", { n: relatedMap[item.id]!.length })}
                          </div>
                          <ul className="flex flex-col gap-1.5">
                            {relatedMap[item.id]!.map((r) => (
                              <li key={r.id} className="flex items-center gap-2 text-sm">
                                <span className="w-20 shrink-0 truncate text-muted-foreground sm:w-28">{r.sourceName ?? r.source_id}</span>
                                <a
                                  href={r.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="truncate underline-offset-4 hover:underline"
                                >
                                  {r.title}
                                </a>
                                <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                                  {String(r.first_seen_at).slice(5, 16).replace("T", " ")}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </Fragment>
                  ))}
                </div>
              ) : (
                <div
                  key={`grid-${preset}-${viewMode}`}
                  className={
                    "list-enter grid grid-cols-1 gap-4 p-4 md:grid-cols-2 md:p-6" +
                    (viewMode === "grid3" ? " xl:grid-cols-3" : "")
                  }
                >
                  {visible.map((item) => (
                    <ItemCard
                      canLike={canLike}
                      key={item.id}
                      item={item}
                      sourceName={sourceName}
                      onPatch={patch}
                      onOpen={setDetail}
                      onQuickBlock={setQuickBlock}
                      onCopyCode={copyCode}
                      expanded={relatedOpen === item.id}
                      relatedItems={relatedOpen === item.id ? relatedMap[item.id] : undefined}
                      onToggleRelated={(id) => setRelatedOpen((cur) => (cur === id ? null : id))}
                    />
                  ))}
                </div>
              )}

              {feedReady && !items.loading && !items.error && !visible.length && (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><Radar /></EmptyMedia>
                    <EmptyTitle>{preset === "hidden" && guestMode && guest.hidden.length > 0 ? t("本机记录里没有能显示的条目") : preset === "hidden" ? t("还没有已关闭的内容") : preset === "starred" ? t("还没有符合条件的收藏") : t("当前条件下暂无内容")}</EmptyTitle>
                    <EmptyDescription>
                      {preset === "hidden" && guestMode && guest.hidden.length > 0
                        ? t("本机记录 {n} 条，但没有能显示的条目（可能已下线或对你隐藏）", { n: guest.hidden.length })
                        : preset === "hidden" ? t("列表里点“不想看”的内容会来到这里，需要时可恢复。") : preset === "starred" ? t("点资源旁的星标即可收藏；已收藏但未显示时，可先清除筛选。") : t("「{channel}」暂时没有匹配结果，可以清除条件或浏览全部收录。", { channel: presets.find((p) => p.key === preset)?.label ?? t("当前频道") })}
                    </EmptyDescription>
                    {/* 合规说明：当前频道里有对游客隐藏的分类（默认 pan/course），不再硬编码 preset==="pan" */}
                    {guestMode && guestHidden.length > 0 && categoriesForPreset(preset, channels).some((cat) => guestHidden.includes(cat)) && <EmptyDescription>{t("网盘与网课条目的可见范围由站点访问策略决定；第三方分享请核对来源与版权。")}</EmptyDescription>}
                  </EmptyHeader>
                  <EmptyContent>
                    <div className="flex flex-wrap justify-center gap-2">
                      {activeFilterCount > 0 && <Button type="button" variant="outline" size="sm" onClick={resetFilters}>{t("清除当前条件")}</Button>}
                      {preset === "hidden" && guestMode && guest.hidden.length > 0 && closedResolved && (
                        <Button type="button" variant="outline" size="sm" onClick={pruneClosed}>{t("清理失效记录")}</Button>
                      )}
                      <Button type="button" size="sm" onClick={() => { resetFilters(); setPreset("all"); }}>{t("浏览全部收录")}</Button>
                    </div>
                  </EmptyContent>
                </Empty>
              )}
            </>
          )}


          {tab === "search" && (
            <SearchPage
              key={`${searchSeed.q}|${searchSeed.sources.join(",")}`}
              initialQuery={searchSeed.q}
              initialSources={searchSeed.sources}
            />
          )}
          {tab === "hot" && (
            <HotPanel
              report={hot.data}
              loading={hot.loading}
              error={hot.error}
              hours={hotHours}
              scope={hotScope}
              onHours={setHotHours}
              onScope={setHotScope}
              onReload={hot.reload}
              onSearchWord={(w) => handleTab("feed", { ...DEFAULT_FEED_STATE, search: w, preset: resolveChannelKey(hotScope === "news" ? "news" : hotScope === "info" ? "info" : hotScope === "deals" ? "verified" : "all") })}
              onJumpCategory={(cat) => {
                const targetPreset =
                  hotScope === "news" || cat === "news"
                    ? "news"
                    : hotScope === "info" || cat === "stock" || cat === "tech" || cat === "finance"
                      ? "info"
                      : "all";
                handleTab("feed", { ...DEFAULT_FEED_STATE, preset: resolveChannelKey(targetPreset), categories: [cat] });
              }}
              onOpenItem={async (id) => {
                const epoch = overlayEpoch.current;
                const found = items.data?.items?.find((it) => it.id === id);
                if (found) {
                  setDetail(found);
                  return;
                }
                try {
                  const res = await fetch("/api/items/" + id);
                  if (res.ok) {
                    const item = (await res.json()) as Item;
                    if (epoch !== overlayEpoch.current) return;
                    setDetail(item);
                    return;
                  }
                } catch {
                  /* 回退到资源流 */
                }
                if (epoch === overlayEpoch.current) handleTab("feed");
              }}
              sourceName={sourceName}
            />
          )}

          {tab === "digest" && (
            <DigestPanel
              digests={digests.data?.digests ?? []}
              detail={digestDetail}
              pickedDate={pickedDate}
              onPickDate={setPickedDate}
              canAdmin={adminReady}
              canLike={canLike}
              onRunDaily={async () => {
                notify(t("正在生成今日精选…"));
                const res = await fetch("/api/digests/run", { method: "POST" });
                const data = (await res.json().catch(() => ({}))) as { date?: string; count?: number; error?: string };
                if (!res.ok) notify(data.error ?? t("生成失败"));
                else notify(t("已生成 {n} 条精选", { n: data.count ?? 0 }));
                digests.reload();
                setPickedDate(res.ok && data.date ? data.date : null);
                digestDetail.reload();
              }}
              sourceName={sourceName}
              onPatch={patch}
              onOpen={setDetail}
              onQuickBlock={setQuickBlock}
              onCopyCode={copyCode}
              onRunWeekly={async () => {
                notify(t("正在汇总本周精选…"));
                const res = await fetch("/api/digests/weekly", { method: "POST" });
                const data = (await res.json().catch(() => ({}))) as { date?: string; count?: number; error?: string; pushed?: boolean };
                if (!res.ok) notify(data.error ?? t("生成失败"));
                else notify(t("周报已生成 {n} 条{suffix}", { n: data.count ?? 0, suffix: data.pushed ? t("，已发 Telegram") : "" }));
                digests.reload();
                setPickedDate(res.ok && data.date ? data.date : null);
                digestDetail.reload();
              }}
            />
          )}

          {canConfigure && !configurationLoading && !configurationError && tab === "rules" && (
            <RulesPanel
              key={configScopeKey}
              allowRegex={effectiveScope === "site" && adminReady}
              subscriptions={subs.data?.subscriptions ?? []}
              rules={blockRules.data?.rules ?? []}
              presets={blockRules.data?.presets ?? []}
              totalBlocked={blockRules.data?.totalBlocked ?? 0}
              sources={sources.data?.sources ?? []}
              blockedPreview={blockedPreview}
              sourceName={sourceName}
              onAddSub={addSubscription}
              onRemoveSub={removeSubscription}
              onJumpToSubscribed={(kw) => handleTab("feed", { ...DEFAULT_FEED_STATE, preset: "all", search: kw })}
              onAddRule={addRule}
              onImportPresets={async () => {
                const res = await fetch(rulesBase + "/block-rules", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ presets: true }),
                });
                if (!res.ok) { notify(t("导入屏蔽词失败")); return; }
                blockRules.reload();
                items.reload();
                stats.reload();
                notify(t("已导入常见噪音屏蔽词"));
              }}
              onToggleRule={async (id, enabled) => {
                const res = await fetch(rulesBase + "/block-rules/" + id, {
                  method: "PATCH",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ enabled }),
                });
                if (!res.ok) { notify(t("修改规则失败")); return; }
                blockRules.reload();
                items.reload();
                setBlockedPreview(null);
              }}
              onDeleteRule={async (id) => {
                const res = await fetch(rulesBase + "/block-rules/" + id, { method: "DELETE" });
                if (!res.ok) { notify(t("删除规则失败")); return; }
                blockRules.reload();
                items.reload();
                stats.reload();
                setBlockedPreview(null);
                notify(t("规则已删除，相关条目已恢复显示"));
              }}
              onLoadBlockedPreview={async () => {
                const res = await fetch("/api/items?includeBlocked=1&limit=80&sort=newest");
                const data = (await res.json()) as { items: Item[] };
                setBlockedPreview(data.items);
              }}
            />
          )}

          {pushBase && !configurationLoading && !configurationError && tab === "push" && (
            <PushPanel
              key={configScopeKey}
              payload={push.data}
              preview={pushPreview}
              logs={pushLogs.data?.logs ?? []}
              sources={sources.data?.sources ?? []}
              channels={channels}
              onSave={async (p: Partial<PushSettings>) => {
                const res = await fetch(pushBase ?? "/api/push", {
                  method: "PATCH",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify(p),
                });
                if (!res.ok) {
                  const error = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? t("保存失败");
                  notify(error);
                  throw new Error(error);
                }
                push.reload();
                setPushPreview(null);
                notify(t("推送规则已保存"));
              }}
              onPreview={async () => {
                const res = await fetch((pushBase ?? "/api/push") + "/preview?limit=6");
                if (!res.ok) { notify(t("试算失败，请稍后重试")); return; }
                setPushPreview((await res.json()) as PushPreview);
              }}
              onFlush={async () => {
                const res = await fetch((pushBase ?? "/api/push") + "/flush", { method: "POST" });
                const data = (await res.json().catch(() => ({}))) as { sent?: number; queued?: number; error?: string };
                if (!res.ok) { notify(data.error ?? t("发送失败")); return; }
                notify(t("已发送 {sent} 条，队列剩 {queued} 条", { sent: data.sent ?? 0, queued: data.queued ?? 0 }));
                push.reload();
                pushLogs.reload();
                setPushPreview(null);
              }}
              onTest={async () => {
                const res = await fetch((pushBase ?? "/api/push") + "/test", { method: "POST" });
                const data = await res.json().catch(() => ({})) as { error?: string };
                notify(res.ok ? t("测试消息已发送到当前渠道") : data.error ?? t("推送未启用或缺少凭据"));
                pushLogs.reload();
              }}
            />
          )}

          {adminReady && tab === "ai" && (
            <AiPanel
              data={ai.data}
              sources={sources.data?.sources ?? []}
              reload={ai.reload}
              onNotify={notify}
              sourceName={sourceName}
              onOpenItem={async (id) => {
                const epoch = overlayEpoch.current;
                const found = items.data?.items?.find((it) => it.id === id);
                if (found) {
                  setDetail(found);
                  return;
                }
                try {
                  const res = await fetch("/api/items/" + id);
                  if (res.ok) {
                    const item = (await res.json()) as Item;
                    if (epoch !== overlayEpoch.current) return;
                    setDetail(item);
                  }
                } catch {
                  /* ignore */
                }
              }}
            />
          )}

          {tab === "me" && !me && bootData && <div className="flex flex-col items-start gap-4 py-6">
            <div className="flex flex-col gap-1">
              <h2 className="text-2xl font-semibold tracking-tight">{t("登录后查看账号与通知")}</h2>
              <p className="text-muted-foreground">{t("未登录时，收藏和屏蔽保存在当前浏览器中。")}</p>
            </div>
            <div className="flex items-center gap-2">
              {bootData.loginEnabled && <Button type="button" onClick={() => { setAuthHash(null); setAuthOpen(true); }}>{t("登录")}</Button>}
              <Button type="button" variant="link" onClick={() => handleTab("feed")}>{t("回到资源流")}</Button>
            </div>
          </div>}
          {me && tab === "me" && bootData && (
            <div className="flex flex-col gap-6">
              <AccountPanel boot={bootData} />
              <UserPushPanel key={me.id} boot={bootData} />
            </div>
          )}
          {adminReady && tab === "site" && (
            <ChannelsPanel
              channels={channels}
              defaults={defaultChannels}
              guestHidden={guestHidden}
              status={channelsStatus}
              version={channelsVersion}
              configError={channelsConfigError}
              onReload={reloadChannels}
              onSaved={handleChannelsSaved}
              onNotify={notify}
            />
          )}
          {adminReady && tab === "site" && <SiteAdminPanel onPublicConfigChange={boot.reload} />}
          {adminReady && tab === "picks" && <PicksPanel />}
          {adminReady && tab === "ops" && (
            <OpsPanel
              onClassificationChanged={() => { refreshAll(); hot.reload(); digestDetail.reload(); }}
              sources={sources.data?.sources ?? []}
              runs={runs.data?.runs ?? []}
              sourceName={sourceName}
              onCollectSource={async (id) => {
                const isCookieSite = id === "zhihu-search" || id === "xhs-search" || id === "xiaoheihe-search";
                notify(isCookieSite ? t("正在通过 VPS Cookie 采集（约 15-40 秒）…") : t("正在采集…"));
                const res = await fetch(`/api/sources/${id}/collect`, { method: "POST" });
                const data = (await res.json().catch(() => ({}))) as {
                  ok?: boolean;
                  error?: string;
                  summary?: { inserted: number; fetched: number; status: string };
                };
                if (!res.ok || data.ok === false || data.summary?.status === "failed") {
                  notify(data.error ?? t("采集失败"));
                } else {
                  notify(t("完成：抓取 {fetched}，新增 {inserted}", { fetched: data.summary?.fetched ?? 0, inserted: data.summary?.inserted ?? 0 }));
                }
                refreshAll();
              }}
              onToggleSource={async (id, enabled) => {
                await fetch("/api/sources/" + id, {
                  method: "PATCH",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ enabled }),
                });
                sources.reload();
                notify(enabled ? t("已启用该源") : t("已禁用该源"));
              }}
              onChangeInterval={async (id, sec) => {
                await fetch("/api/sources/" + id, {
                  method: "PATCH",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ interval_sec: sec }),
                });
                sources.reload();
                notify(t("采集周期已改为 {interval}", { interval: formatInterval(sec) }));
              }}
              onAddRss={async (name, url, intervalSec, kindHint, categoryHint, fixedCategory) => {
                notify(t("正在添加并试采…"));
                const res = await fetch("/api/sources", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ name, url, intervalSec, kindHint, categoryHint, fixedCategory }),
                });
                const data = (await res.json().catch(() => ({}))) as {
                  error?: string;
                  summary?: { fetched: number; inserted: number; status: string; error?: string };
                };
                if (!res.ok) notify(data.error ?? t("添加失败"));
                else if (data.summary?.status === "failed") notify(t("已添加，但首次采集失败：{error}", { error: data.summary.error ?? "" }));
                else notify(t("已添加，抓取 {fetched} 条，新增 {inserted}", { fetched: data.summary?.fetched ?? 0, inserted: data.summary?.inserted ?? 0 }));
                refreshAll();
              }}
              onUpdateSource={async (id, patch) => {
                const res = await fetch("/api/sources/" + id, {
                  method: "PATCH",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify(patch),
                });
                const data = (await res.json().catch(() => ({}))) as { error?: string; reclassified?: number };
                if (!res.ok) {
                  notify(data.error ?? t("保存失败"));
                  return false;
                }
                // Commit the acknowledged config locally before closing/reopening the editor.
                // A background refresh must not make immediate re-edit show the previous values.
                sources.update((current) => current ? { ...current, sources: current.sources.map((source) => source.id === id ? { ...source, ...patch } : source) } : current);
                refreshAll();
                hot.reload();
                digestDetail.reload();
                notify(data.reclassified ? t("配置已更新，{n} 条历史资源已重新归类", { n: data.reclassified }) : t("数据源配置已更新"));
                return true;
              }}
              onDeleteSource={async (id) => {
                const res = await fetch("/api/sources/" + id, { method: "DELETE" });
                const data = (await res.json().catch(() => ({}))) as { error?: string };
                if (!res.ok) {
                  notify(data.error ?? t("删除失败"));
                  return false;
                }
                refreshAll();
                notify(t("已删除自定义数据源"));
                return true;
              }}
              onNotify={notify}
            />
          )}
          </Suspense>
        </div>

        <footer className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-4 py-4 text-xs text-muted-foreground md:px-6">
          <span>{t("资源雷达 · 多源聚合 · 浏览筛选与通知配置独立")}</span>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-foreground" aria-label={t("GitHub 主仓库")}><Github className="size-3.5" /> GitHub</a>
          <span className="tabular-nums">
            {t("{active} 条在库 · {unread} 条未读", { active: stats.data?.totals.active ?? 0, unread: stats.data?.totals.unread ?? 0 })}
          </span>
          <span className="w-full leading-relaxed">
            {t("本站仅聚合公开渠道的资源标题与原始链接，不存储、不代理、不转存任何文件。如权利人认为内容侵权，请联系删除，本站将在收到通知后第一时间下架。")}
          </span>
        </footer>
      </SidebarInset>

      {detail && (
        <ItemDetailDrawer
          canLike={canLike}
          item={detail}
          loading={detailLoading}
          error={detailError}
          onRetry={() => setDetailNonce((n) => n + 1)}
          sourceName={sourceName}
          hasPrev={currentIndex > 0}
          hasNext={currentIndex >= 0 && currentIndex < visible.length - 1}
          onPrev={() => currentIndex > 0 && setDetail(visible[currentIndex - 1] ?? null)}
          onNext={() => currentIndex >= 0 && currentIndex < visible.length - 1 && setDetail(visible[currentIndex + 1] ?? null)}
          onClose={() => setDetail(null)}
          onPatch={patch}
          onClassificationSave={adminReady ? async (id, update) => {
            const response = await fetch(`/api/admin/items/${id}/classification`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(update) });
            const result = await response.json() as { error?: string };
            if (!response.ok) throw new Error(result.error ?? t("保存分类失败"));
            // A fresh detail carries personal state and manual metadata without crossing user/admin scopes.
            const fullResponse = await fetch(`/api/items/${id}`);
            if (fullResponse.ok) {
              const full = await fullResponse.json() as Item;
              setDetail((current) => current?.id === id ? full : current);
            }
            refreshAll(); hot.reload(); digestDetail.reload();
          } : undefined}
          onQuickBlock={setQuickBlock}
          onCopyCode={copyCode}
        />
      )}

      {quickBlock && (
        <QuickBlockModal
          item={quickBlock}
          sourceName={sourceName}
          onClose={() => setQuickBlock(null)}
          onIgnoreOne={(id) => patch(id, { status: "ignored" })}
          onAddRule={quickBlockAdd}
        />
      )}

      {welcomeOpen && bootData && (
        <WelcomeModal
          boot={bootData}
          onClose={closeWelcome}
          onLogin={() => {
            closeWelcome();
            setAuthHash(null);
            setAuthOpen(true);
          }}
        />
      )}

      {authOpen && bootData && (
        <AuthModal
          boot={bootData}
          initialHash={authHash}
          onClose={() => setAuthOpen(false)}
          onDone={() => {
            setAuthOpen(false);
            boot.reload();
            setTimeout(() => {
              items.reload();
              stats.reload();
            }, 300);
          }}
        />
      )}

      {rssOpen && bootData && <RssModal boot={bootData} currentQuery={query} channels={channels} onClose={() => setRssOpen(false)} />}

      {/* 聚光灯导览：目标位置靠 data-tour 属性找，不侵入业务组件 */}
      {bootData && <TourOverlay open={tourOpen} steps={tourStepList} onClose={closeTour} />}

    </SidebarProvider>
  );
}

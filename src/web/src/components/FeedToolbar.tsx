import { ChevronDown, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FeedViewSwitch, type FeedView } from "./FeedViewSwitch.tsx";
import { t } from "../lib/i18n.ts";

/** One calm row: what this channel enforces, how many items, how to view them, and the rare actions. */
export function FeedToolbar({ policyLabels, loading, total, view, onView, showSummary, canToggleSummary, onToggleSummary, canMarkRead, onMarkRead, personal, canPersonalize, personalAvailable, onTogglePersonal }: {
  policyLabels: string[];
  loading: boolean;
  total: number;
  view: FeedView;
  onView: (view: FeedView) => void;
  showSummary: boolean;
  canToggleSummary: boolean;
  onToggleSummary: () => void;
  canMarkRead: boolean;
  onMarkRead: () => void;
  personal: boolean;
  canPersonalize: boolean;
  personalAvailable: boolean;
  onTogglePersonal: () => void;
}) {
  const full = policyLabels.length ? policyLabels.map((label) => t(label)).join(" · ") : t("按当前视图浏览");
  const hasToggles = canToggleSummary || canPersonalize;
  return <div className="sticky top-0 z-20 flex items-center gap-3 border-b bg-background px-4 py-2 sm:px-6">
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" aria-label={t("查看频道条件")} className="min-w-0 shrink justify-start text-muted-foreground">
          <span className="hidden truncate sm:inline">{full}</span>
          <span className="truncate sm:hidden">{t(policyLabels[0] ?? "按当前视图浏览")}</span>
          <ChevronDown aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="text-sm">
        <p>{full}</p>
      </PopoverContent>
    </Popover>
    <div className="ml-auto flex shrink-0 items-center gap-2">
      <span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums" aria-live="polite">{loading ? t("加载中…") : t("共 {count} 条", { count: total })}</span>
      <FeedViewSwitch value={view} onChange={onView} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="icon-sm" aria-label={t("更多操作")} title={t("更多操作")}>
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {canToggleSummary && <DropdownMenuCheckboxItem checked={showSummary} onCheckedChange={() => onToggleSummary()} onSelect={(e) => e.preventDefault()}>{t("显示摘要")}</DropdownMenuCheckboxItem>}
          {canPersonalize && <DropdownMenuCheckboxItem checked={personal} disabled={!personalAvailable} onCheckedChange={() => onTogglePersonal()} onSelect={(e) => e.preventDefault()} title={personalAvailable ? t("按你的收藏、点赞与打开记录微调顺序") : t("个性化排序只在「高分」排序下生效，切到「高分」后可开启")}>{t("个性化排序（实验）")}</DropdownMenuCheckboxItem>}
          {hasToggles && <DropdownMenuSeparator />}
          <DropdownMenuItem disabled={!canMarkRead} onSelect={onMarkRead}>{t("标已读")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  </div>;
}

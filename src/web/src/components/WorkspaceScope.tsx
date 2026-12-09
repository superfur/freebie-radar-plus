import { t } from "../lib/i18n.ts";
import type { WorkspaceScope } from "../lib/navigation.ts";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export function WorkspaceScopeBar({ scope, subject, canSwitch = false, siteAllowed = false, onChange, onOpenProfile }: {
  scope: WorkspaceScope;
  subject: "rules" | "push" | "admin";
  canSwitch?: boolean;
  siteAllowed?: boolean;
  onChange: (scope: WorkspaceScope) => void;
  onOpenProfile?: () => void;
}) {
  const descriptions = {
    rules: scope === "personal" ? t("订阅与屏蔽只影响当前账号。") : t("全站规则影响公开内容与统一推送，请谨慎修改。"),
    push: scope === "personal" ? t("这里设置你的通知规则，通知渠道在账号与通知中配置。") : t("这里管理站点统一推送，不修改个人通知规则。"),
    admin: t("此页面为站点级配置，仅管理员可修改。"),
  };
  return (
    <section
      className="flex flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground sm:flex-row sm:items-center sm:justify-between"
      aria-label={t("设置作用范围")}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-sm font-medium">{scope === "personal" ? t("仅当前账号") : t("作用全站")}</p>
        <p className="text-sm text-muted-foreground">{descriptions[subject]}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {subject === "push" && scope === "personal" && onOpenProfile && <Button type="button" variant="link" size="sm" onClick={onOpenProfile}>{t("配置通知渠道")}</Button>}
        {canSwitch && <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={scope}
          onValueChange={(v) => { if (v === "personal" || v === "site") onChange(v); }}
          aria-label={t("切换设置范围")}
          title={t("切换范围会清空未保存输入，已保存设置不变")}
        >
          <ToggleGroupItem value="personal">{t("我的账号")}</ToggleGroupItem>
          <ToggleGroupItem value="site" disabled={!siteAllowed}>{t("全站设置")}</ToggleGroupItem>
        </ToggleGroup>}
      </div>
    </section>
  );
}

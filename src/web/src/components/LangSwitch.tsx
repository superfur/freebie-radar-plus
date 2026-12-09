import { Button } from "@/components/ui/button";
import { getLang, LANGS, setLang, t } from "../lib/i18n.ts";

/**
 * 界面语言切换：单按钮在「中 / EN」之间互切。
 * 切换走 setLang（写 localStorage + 整页重载），因此这里不需要任何订阅状态。
 */
export function LangSwitch({ className }: { className?: string }) {
  const current = getLang();
  const target = LANGS.find((l) => l.key !== current) ?? LANGS[0]!;
  const label = t("切换界面语言：{lang}", { lang: target.label });

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={() => setLang(target.key)}
      className={className}
      title={label}
      aria-label={label}
    >
      <span className="text-xs font-semibold">{target.short}</span>
    </Button>
  );
}

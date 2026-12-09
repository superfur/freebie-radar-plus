import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getCurrentTheme, setThemeMode, subscribeTheme } from "../lib/theme.ts";
import { t } from "../lib/i18n.ts";

/**
 * 主题切换：单按钮在浅色 / 深色之间互切，首次点击后不再跟随系统。
 * 状态来自 lib/theme.ts 的模块级 store——侧栏与移动端顶栏各有一个按钮，
 * 两处必须同时翻，所以不能用各自的 useState。
 */
export function ThemeSwitch({ className }: { className?: string }) {
  const theme = useSyncExternalStore(subscribeTheme, getCurrentTheme, getCurrentTheme);
  const next = theme === "dark" ? "light" : "dark";
  const label = next === "dark" ? t("切换到深色模式") : t("切换到浅色模式");

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={() => setThemeMode(next)}
      className={className}
      title={label}
      aria-label={label}
      aria-pressed={theme === "dark"}
    >
      {theme === "dark" ? <Sun /> : <Moon />}
    </Button>
  );
}

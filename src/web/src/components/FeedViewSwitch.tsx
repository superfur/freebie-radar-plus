import { AlignJustify, LayoutGrid } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { t } from "../lib/i18n.ts";

export type FeedView = "compact" | "grid2" | "grid3";
const VIEWS = [
  { value: "compact" as const, text: t("列表"), label: t("紧凑列表"), icon: AlignJustify },
  { value: "grid2" as const, text: "2列", label: t("双列卡片"), icon: LayoutGrid },
  { value: "grid3" as const, text: "3列", label: t("三列卡片"), icon: LayoutGrid },
];

export function FeedViewSwitch({ value, onChange }: { value: FeedView; onChange: (value: FeedView) => void }) {
  return <ToggleGroup type="single" variant="outline" size="sm" value={value} onValueChange={(next) => { if (next) onChange(next as FeedView); }}
    aria-label={t("资源视图")}>
    {VIEWS.map((view) => <ToggleGroupItem key={view.value} value={view.value} data-view={view.value} aria-label={t(view.label)} title={t(view.label)}
      className={view.value === "grid3" ? "max-md:hidden" : undefined}>
      <view.icon />
      {view.value === "grid2" ? <><span className="md:hidden">{t("卡片")}</span><span className="hidden md:inline">{t(view.text)}</span></> : <span>{t(view.text)}</span>}
    </ToggleGroupItem>)}
  </ToggleGroup>;
}

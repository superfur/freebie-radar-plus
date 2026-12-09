import { useId } from "react";
import { cn } from "cn";
import { Switch } from "@/components/ui/switch";

/** 设置页里「标题 + 说明 + 开关」的一行（shadcn 表单里 Switch 行的标准样式）。整行可点。 */
export function SwitchRow({ label, hint, value, onChange, disabled = false, className }: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex w-full min-w-0 cursor-pointer items-center justify-between gap-4 rounded-lg border p-4 transition-colors hover:bg-accent/50 has-disabled:cursor-not-allowed has-disabled:opacity-60",
        className,
      )}
    >
      <span className="min-w-0 space-y-1">
        <span className="block text-sm leading-none font-medium">{label}</span>
        {hint && <span className="block text-sm break-words text-muted-foreground">{hint}</span>}
      </span>
      <Switch id={id} checked={value} onCheckedChange={onChange} disabled={disabled} />
    </label>
  );
}

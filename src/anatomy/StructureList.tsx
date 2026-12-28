import { Button } from "@/components/ui/button";
import { tr, useLocale } from "@/i18n";
import { memo, type Dispatch, type SetStateAction } from "react";
import { Eye, EyeOff } from "lucide-react";
import { focus, hide, type Structure } from "@openhealth/imaging/anatomy";
import type { View } from "@openhealth/imaging/anatomy";
export const StructureList = memo(function StructureList({
  nodes,
  hidden,
  selected,
  set,
}: {
  nodes: Structure[];
  hidden: number[];
  selected: number;
  set: Dispatch<SetStateAction<View>>;
}) {
  useLocale();
  const disabled = new Set(hidden);
  return nodes.map((p) => {
    const off = disabled.has(p.node);
    return (
      <div className="atlas-row" key={p.node}>
        <Button variant="ghost" data-native-control
          aria-pressed={p.node === selected}
          onClick={() => set((v) => focus(v, p))}
        >
          {p.name}
        </Button>
        <Button variant="ghost" data-native-control
          title={off ? tr("표시") : tr("숨김")}
          aria-label={p.name + (off ? tr(" 표시") : tr(" 숨김"))}
          onClick={() => set((v) => hide(v, p.node))}
        >
          {off ? <EyeOff /> : <Eye />}
        </Button>
      </div>
    );
  });
});

import { Building2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useWorkingBranch } from "@/providers/BranchProvider";

/** Branch switcher for pages that show one branch at a time. */
export function BranchPicker() {
  const { hostels, working, setHostelId } = useWorkingBranch();
  if (hostels.length <= 1) return null;
  return (
    <Select value={working?.id ?? ""} onValueChange={setHostelId}>
      <SelectTrigger className="w-56 bg-white"><Building2 className="size-4 text-muted-foreground" /><SelectValue placeholder="Choose branch" /></SelectTrigger>
      <SelectContent>
        {hostels.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

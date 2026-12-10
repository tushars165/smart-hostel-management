import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Package, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, LoadingRows, QueryError } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useInventoryItems, useInventoryTransactions, useOperationsRealtime } from "@/hooks/use-operations-data";
import { useMoney } from "@/hooks/use-finance-data";
import { useBranch, useWorkingBranch } from "@/providers/BranchProvider";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDateTime } from "@/lib/format";
import {
  INVENTORY_CATEGORIES, invCategoryLabel,
  type InventoryCategory, type InventoryItem, type InventoryTxnType,
} from "@/lib/operations-types";

export default function Inventory() {
  const { org, can } = useWorkspace();
  const { hostel, hostels } = useBranch();
  const scope = hostel?.id ?? null;
  const money = useMoney();
  useOperationsRealtime(org?.id);

  const items = useInventoryItems(scope);
  const txns = useInventoryTransactions(scope);
  const canManage = can("inventory.manage");

  const [newItem, setNewItem] = useState(false);
  const [txnFor, setTxnFor] = useState<{ item: InventoryItem; type: InventoryTxnType } | null>(null);
  const [search, setSearch] = useState("");

  const itemMap = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i])), [items.data]);
  const hostelMap = useMemo(() => new Map(hostels.map((h) => [h.id, h.name])), [hostels]);

  const list = items.data ?? [];
  const lowStock = list.filter((i) => i.is_active && Number(i.current_qty) <= Number(i.reorder_level));
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter((i) => !q || `${i.name} ${i.supplier_name ?? ""}`.toLowerCase().includes(q));
  }, [list, search]);

  return (
    <>
      <PageHeader
        title="Kitchen Inventory"
        description={`${hostel ? hostel.name : hostels.length === 1 ? hostels[0].name : "All branches"} · grocery stock levels, low-stock alerts and stock ledger`}
        actions={canManage && <Button onClick={() => setNewItem(true)}><Plus className="size-4" />Add item</Button>}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Tracked items" icon={Package} value={list.filter((i) => i.is_active).length} />
        <StatCard label="Low-stock alerts" icon={AlertTriangle} tone={lowStock.length ? "danger" : "default"} value={lowStock.length} />
        <StatCard label="Stock movements" icon={ArrowUpRight} value={txns.data?.length ?? 0} />
      </div>

      <Tabs defaultValue="items" className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="items">Stock items ({list.length})</TabsTrigger>
            <TabsTrigger value="low">Low stock ({lowStock.length})</TabsTrigger>
            <TabsTrigger value="ledger">Stock ledger ({txns.data?.length ?? 0})</TabsTrigger>
          </TabsList>
          <Input className="max-w-xs bg-white" placeholder="Search item or supplier…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        <TabsContent value="items" className="mt-4">
          <InventoryTable
            loading={items.isLoading}
            error={items.error}
            rows={filtered}
            hostelMap={hostelMap}
            money={money}
            canManage={canManage}
            onTxn={(item, type) => setTxnFor({ item, type })}
          />
        </TabsContent>

        <TabsContent value="low" className="mt-4">
          <InventoryTable
            loading={items.isLoading}
            error={items.error}
            rows={lowStock}
            hostelMap={hostelMap}
            money={money}
            canManage={canManage}
            onTxn={(item, type) => setTxnFor({ item, type })}
          />
        </TabsContent>

        <TabsContent value="ledger" className="mt-4">
          <Card>
            <CardContent className="p-0">
              {(txns.data ?? []).length === 0 ? <EmptyState icon={Package} title="No stock transactions yet" /> : (
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Time</TableHead><TableHead>Item</TableHead><TableHead>Type</TableHead><TableHead>Qty</TableHead><TableHead>Total cost</TableHead><TableHead>Notes</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {txns.data!.map((t) => {
                      const it = itemMap.get(t.item_id);
                      return (
                        <TableRow key={t.id}>
                          <TableCell className="text-sm">{fmtDateTime(t.created_at)}</TableCell>
                          <TableCell className="font-medium">{it?.name ?? "Item"}</TableCell>
                          <TableCell className="capitalize text-sm">{t.txn_type.replace(/_/g, " ")}</TableCell>
                          <TableCell className="tabular-nums">{t.quantity} {it?.unit}</TableCell>
                          <TableCell className="tabular-nums">{money(Number(t.total_cost))}</TableCell>
                          <TableCell className="text-sm text-muted-foreground">{t.notes || t.reference || "—"}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {newItem && <AddInventoryDialog open={newItem} onOpenChange={setNewItem} />}
      {txnFor && <StockTxnDialog item={txnFor.item} initialType={txnFor.type} onClose={() => setTxnFor(null)} />}
    </>
  );
}

function InventoryTable({
  loading,
  error,
  rows,
  hostelMap,
  money,
  canManage,
  onTxn,
}: {
  loading: boolean;
  error: unknown;
  rows: InventoryItem[];
  hostelMap: Map<string, string>;
  money: (n: number) => string;
  canManage: boolean;
  onTxn: (item: InventoryItem, type: InventoryTxnType) => void;
}) {
  return (
    <Card>
      <CardContent className="p-0">
        {loading ? <div className="p-6"><LoadingRows rows={4} /></div> :
          error ? <div className="p-6"><QueryError error={error} /></div> :
          rows.length === 0 ? <EmptyState icon={Package} title="No inventory items" description="Add grocery items to track stock and reorder alerts." /> : (
          <Table>
            <TableHeader>
              <TableRow><TableHead>Item</TableHead><TableHead>Branch</TableHead><TableHead>Stock</TableHead><TableHead>Reorder level</TableHead><TableHead>Unit cost</TableHead><TableHead className="text-right">Actions</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((i) => {
                const low = Number(i.current_qty) <= Number(i.reorder_level);
                return (
                  <TableRow key={i.id}>
                    <TableCell>
                      <p className="font-medium">{i.name}</p>
                      <p className="text-xs text-muted-foreground">{invCategoryLabel(i.category)}{i.supplier_name ? ` · ${i.supplier_name}` : ""}</p>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{hostelMap.get(i.hostel_id) ?? "—"}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold tabular-nums">{i.current_qty} {i.unit}</span>
                        {low && <StatusBadge status="critical" />}
                      </div>
                    </TableCell>
                    <TableCell className="tabular-nums text-sm text-muted-foreground">{i.reorder_level} {i.unit}</TableCell>
                    <TableCell className="tabular-nums text-sm">{money(Number(i.unit_cost))}</TableCell>
                    <TableCell className="text-right">
                      {canManage && (
                        <div className="inline-flex gap-1.5">
                          <Button size="sm" variant="outline" onClick={() => onTxn(i, "stock_in")}><ArrowDownLeft className="size-3.5" />Stock in</Button>
                          <Button size="sm" variant="outline" onClick={() => onTxn(i, "stock_out")}><ArrowUpRight className="size-3.5" />Issue</Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function AddInventoryDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { org } = useWorkspace();
  const { working, hostels } = useWorkingBranch();
  const [branchId, setBranchId] = useState(working?.id ?? "");
  const [name, setName] = useState("");
  const [cat, setCat] = useState<InventoryCategory>("grains");
  const [unit, setUnit] = useState("kg");
  const [qty, setQty] = useState("0");
  const [reorder, setReorder] = useState("10");
  const [cost, setCost] = useState("0");
  const [supplier, setSupplier] = useState("");

  const resolvedBranch = branchId || working?.id || "";

  const mut = useActionMutation(
    () =>
      supabase.from("inventory_items").insert({
        organization_id: org!.id,
        hostel_id: resolvedBranch,
        name: name.trim(),
        category: cat,
        unit: unit.trim(),
        current_qty: Math.max(0, Number(qty) || 0),
        reorder_level: Math.max(0, Number(reorder) || 0),
        unit_cost: Math.max(0, Number(cost) || 0),
        supplier_name: supplier.trim() || null,
      }),
    { invalidate: [["org", org?.id, "inventory"]], success: "Item added", onSuccess: () => onOpenChange(false) },
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add inventory item</DialogTitle></DialogHeader>
        <div className="space-y-4">
          {hostels.length > 1 && (
            <div className="space-y-1.5">
              <Label>Branch</Label>
              <Select value={resolvedBranch} onValueChange={setBranchId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{hostels.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="inv-name">Item name</Label><Input id="inv-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Basmati Rice" /></div>
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select value={cat} onValueChange={(v) => setCat(v as InventoryCategory)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{INVENTORY_CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1.5"><Label htmlFor="inv-unit">Unit</Label><Input id="inv-unit" value={unit} onChange={(e) => setUnit(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="inv-qty">Opening qty</Label><Input id="inv-qty" type="number" min="0" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="inv-reo">Reorder at</Label><Input id="inv-reo" type="number" min="0" value={reorder} onChange={(e) => setReorder(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="inv-cost">Unit cost</Label><Input id="inv-cost" type="number" min="0" value={cost} onChange={(e) => setCost(e.target.value)} /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="inv-sup">Supplier (optional)</Label><Input id="inv-sup" value={supplier} onChange={(e) => setSupplier(e.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!resolvedBranch || name.trim().length < 2 || mut.isPending} onClick={() => mut.mutate(undefined)}>Add item</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StockTxnDialog({ item, initialType, onClose }: { item: InventoryItem; initialType: InventoryTxnType; onClose: () => void }) {
  const { org } = useWorkspace();
  const [type, setType] = useState<InventoryTxnType>(initialType);
  const [qty, setQty] = useState("1");
  const [cost, setCost] = useState(String(item.unit_cost));
  const [notes, setNotes] = useState("");
  const [recordExpense, setRecordExpense] = useState(initialType === "stock_in");

  const mut = useActionMutation(
    () =>
      supabase.rpc("record_inventory_transaction", {
        p_item_id: item.id,
        p_txn_type: type,
        p_quantity: Number(qty),
        p_unit_cost: Number(cost),
        p_notes: notes.trim() || undefined,
        p_record_food_expense: type === "stock_in" && recordExpense,
      }),
    {
      invalidate: [["org", org?.id, "inventory"], ["org", org?.id, "kitchen", "expenses"], ["org", org?.id, "ops"]],
      success: "Stock updated",
      onSuccess: onClose,
    },
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Update stock · {item.name}</DialogTitle>
          <DialogDescription>Current stock: {item.current_qty} {item.unit}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Movement</Label>
              <Select value={type} onValueChange={(v) => setType(v as InventoryTxnType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="stock_in">Stock in (+)</SelectItem>
                  <SelectItem value="stock_out">Stock out (-)</SelectItem>
                  <SelectItem value="waste">Waste / spoilage (-)</SelectItem>
                  <SelectItem value="adjustment">Set exact qty (=)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label htmlFor="txn-qty">Quantity ({item.unit})</Label><Input id="txn-qty" type="number" min="0.01" step="0.5" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="txn-cost">Unit cost</Label><Input id="txn-cost" type="number" min="0" value={cost} onChange={(e) => setCost(e.target.value)} /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="txn-notes">Notes</Label><Input id="txn-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Bill # or kitchen usage note" /></div>
          {type === "stock_in" && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={recordExpense} onCheckedChange={(v) => setRecordExpense(!!v)} />
              Also log purchase in Food Expenses
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={Number(qty) <= 0 || mut.isPending} onClick={() => mut.mutate(undefined)}>Save movement</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

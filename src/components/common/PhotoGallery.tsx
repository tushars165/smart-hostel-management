import { useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageIcon, ImagePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage, unwrap } from "@/lib/errors";

const BUCKET = "hostel-media";
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

interface Props {
  orgId: string;
  hostelId: string;
  /** "hostels" → hostel_photos, "rooms" → room_photos */
  kind: "hostels" | "rooms";
  entityId: string;
  canManage: boolean;
}

/**
 * Photos in the private hostel-media bucket. The bucket is never public:
 * images are shown through signed URLs that expire after an hour, and the
 * storage policies re-check branch access on every request.
 */
export function PhotoGallery({ orgId, hostelId, kind, entityId, canManage }: Props) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const table = kind === "hostels" ? "hostel_photos" : "room_photos";
  const key = ["org", orgId, table, entityId];

  const photos = useQuery({
    queryKey: key,
    queryFn: async () => {
      const rows = kind === "hostels"
        ? unwrap(await supabase.from("hostel_photos").select("id, storage_path, caption, created_at").eq("hostel_id", entityId).order("created_at"))
        : unwrap(await supabase.from("room_photos").select("id, storage_path, caption, created_at").eq("room_id", entityId).order("created_at"));
      if (rows.length === 0) return [];
      const signed = unwrap(await supabase.storage.from(BUCKET).createSignedUrls(rows.map((r) => r.storage_path), 3600));
      const urls = new Map(signed.map((s) => [s.path, s.signedUrl]));
      return rows.map((r) => ({ ...r, url: urls.get(r.storage_path) ?? null }));
    },
    staleTime: 30 * 60 * 1000,
  });

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    for (const file of Array.from(files)) {
      if (!TYPES.includes(file.type)) { toast.error(`${file.name}: use JPEG, PNG or WebP`); continue; }
      if (file.size > MAX_BYTES) { toast.error(`${file.name} is larger than 5 MB`); continue; }
      const ext = file.type.split("/")[1].replace("jpeg", "jpg");
      const path = `${orgId}/${kind}/${entityId}/${crypto.randomUUID()}.${ext}`;
      const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
      if (up.error) { toast.error(errorMessage(up.error)); continue; }
      const row = { organization_id: orgId, hostel_id: hostelId, storage_path: path, caption: file.name.replace(/\.[^.]+$/, "") };
      const ins = kind === "hostels"
        ? await supabase.from("hostel_photos").insert(row)
        : await supabase.from("room_photos").insert({ ...row, room_id: entityId });
      if (ins.error) {
        await supabase.storage.from(BUCKET).remove([path]);
        toast.error(errorMessage(ins.error));
      }
    }
    if (input.current) input.current.value = "";
    qc.invalidateQueries({ queryKey: key });
  }

  async function remove(id: string, path: string) {
    const del = await supabase.from(table).delete().eq("id", id);
    if (del.error) return toast.error(errorMessage(del.error));
    await supabase.storage.from(BUCKET).remove([path]);
    toast.success("Photo removed");
    qc.invalidateQueries({ queryKey: key });
  }

  return (
    <div className="space-y-3">
      {canManage && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">JPEG, PNG or WebP up to 5 MB. Photos are private to your organization.</p>
          <input ref={input} type="file" accept={TYPES.join(",")} multiple hidden onChange={(e) => upload(e.target.files)} />
          <Button size="sm" variant="outline" onClick={() => input.current?.click()}><ImagePlus className="size-4" />Upload photos</Button>
        </div>
      )}
      {photos.isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="aspect-[4/3] rounded-lg" />)}</div>
      ) : (photos.data ?? []).length === 0 ? (
        <EmptyState icon={ImageIcon} title="No photos yet" description={canManage ? "Upload photos to show what this place looks like." : undefined} />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.data!.map((p) => (
            <figure key={p.id} className="group relative overflow-hidden rounded-lg border bg-muted">
              {p.url ? <img src={p.url} alt={p.caption ?? ""} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                : <div className="flex aspect-[4/3] items-center justify-center"><ImageIcon className="size-6 text-muted-foreground" /></div>}
              {p.caption && <figcaption className="truncate px-2 py-1.5 text-xs text-muted-foreground">{p.caption}</figcaption>}
              {canManage && (
                <ConfirmDialog title="Remove this photo?" destructive confirmLabel="Remove" description="The file is deleted from storage."
                  onConfirm={() => remove(p.id, p.storage_path)}
                  trigger={<Button size="icon" variant="secondary" aria-label="Remove photo"
                    className="absolute top-2 right-2 size-7 opacity-0 shadow transition-opacity group-hover:opacity-100 focus:opacity-100"><Trash2 className="size-3.5" /></Button>} />
              )}
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}

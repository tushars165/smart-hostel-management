import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/errors";
import { DOC_MAX_BYTES, DOC_MIME, PHOTO_MIME, type DocType } from "@/lib/resident-types";

export const RESIDENT_BUCKET = "resident-documents";

/** Signed links (1 hour) for files in the private resident bucket. */
export function useSignedUrl(path: string | null | undefined) {
  return useQuery({
    queryKey: ["signed", RESIDENT_BUCKET, path],
    enabled: !!path,
    staleTime: 30 * 60 * 1000,
    queryFn: async () => unwrap(await supabase.storage.from(RESIDENT_BUCKET).createSignedUrl(path!, 3600)).signedUrl,
  });
}

export async function openSignedFile(path: string) {
  const { signedUrl } = unwrap(await supabase.storage.from(RESIDENT_BUCKET).createSignedUrl(path, 300));
  window.open(signedUrl, "_blank", "noopener");
}

const ext = (f: File) => (f.type === "application/pdf" ? "pdf" : f.type.split("/")[1].replace("jpeg", "jpg"));

export function checkFile(file: File, kind: "photo" | "document"): string | null {
  const types = kind === "photo" ? PHOTO_MIME : DOC_MIME;
  if (!types.includes(file.type)) return kind === "photo" ? "Use a JPEG, PNG or WebP image" : "Use a PDF, JPEG, PNG or WebP file";
  if (file.size > (kind === "photo" ? 5 * 1024 * 1024 : DOC_MAX_BYTES)) return kind === "photo" ? "Photos must be 5 MB or less" : "Files must be 10 MB or less";
  return null;
}

/** Upload a profile photo and point the resident at it. */
export async function uploadResidentPhoto(orgId: string, residentId: string, file: File, oldPath?: string | null) {
  const path = `${orgId}/${residentId}/photo/${crypto.randomUUID()}.${ext(file)}`;
  unwrap(await supabase.storage.from(RESIDENT_BUCKET).upload(path, file, { contentType: file.type }));
  const res = await supabase.from("residents").update({ photo_path: path }).eq("id", residentId);
  if (res.error) {
    await supabase.storage.from(RESIDENT_BUCKET).remove([path]);
    throw res.error;
  }
  if (oldPath) await supabase.storage.from(RESIDENT_BUCKET).remove([oldPath]);
  return path;
}

/** Upload a document file and record it; the record is removed again if the upload can't be recorded. */
export async function uploadResidentDocument(orgId: string, residentId: string, file: File,
  meta: { doc_type: DocType; title: string; expires_on?: string | null }) {
  const path = `${orgId}/${residentId}/${crypto.randomUUID()}.${ext(file)}`;
  unwrap(await supabase.storage.from(RESIDENT_BUCKET).upload(path, file, { contentType: file.type }));
  const res = await supabase.from("resident_documents").insert({
    organization_id: orgId, resident_id: residentId, doc_type: meta.doc_type, title: meta.title.trim() || file.name,
    storage_path: path, file_name: file.name, mime_type: file.type, size_bytes: file.size, expires_on: meta.expires_on || null,
  }).select("id").single();
  if (res.error) {
    await supabase.storage.from(RESIDENT_BUCKET).remove([path]);
    throw res.error;
  }
  return res.data.id;
}

export const inviteUrl = (token: string) => `${window.location.origin}/invite/${token}`;

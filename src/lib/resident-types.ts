import type { Enums, Tables } from "@/integrations/supabase/types";

export type Resident = Tables<"residents">;
export type Guardian = Tables<"guardians">;
export type ResidentDocument = Tables<"resident_documents">;
export type Agreement = Tables<"resident_agreements">;
export type ResidentStatus = Enums<"resident_status">;
export type IdType = Enums<"id_document_type">;
export type DocType = Enums<"resident_document_type">;
export type VerificationStatus = Enums<"verification_status">;

type Opt<T extends string> = { value: T; label: string }[];
const labelOf = <T extends string>(opts: Opt<T>) => (v: string | null | undefined) => opts.find((o) => o.value === v)?.label ?? v ?? "—";

export const GENDERS: Opt<Enums<"gender">> = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "other", label: "Other" },
];
export const genderLabel = labelOf(GENDERS);

export const ID_TYPES: Opt<IdType> = [
  { value: "aadhaar", label: "Aadhaar" },
  { value: "passport", label: "Passport" },
  { value: "driving_licence", label: "Driving licence" },
  { value: "voter_id", label: "Voter ID" },
  { value: "pan", label: "PAN" },
  { value: "other", label: "Other" },
];
export const idTypeLabel = labelOf(ID_TYPES);

export const OCCUPATIONS: Opt<Enums<"occupation_type">> = [
  { value: "student", label: "Student" },
  { value: "working", label: "Working professional" },
  { value: "other", label: "Other" },
];
export const occupationLabel = labelOf(OCCUPATIONS);

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((b) => ({ value: b, label: b }));

export const DOC_TYPES: Opt<DocType> = [
  { value: "id_proof", label: "ID proof" },
  { value: "address_proof", label: "Address proof" },
  { value: "institution_id", label: "College / company ID" },
  { value: "agreement", label: "Signed agreement" },
  { value: "police_verification", label: "Police verification" },
  { value: "medical", label: "Medical" },
  { value: "photo", label: "Photo" },
  { value: "other", label: "Other" },
];
export const docTypeLabel = labelOf(DOC_TYPES);

export const RESIDENT_STATUSES: Opt<ResidentStatus> = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "left", label: "Left" },
];

export const RELATIONSHIPS = ["Father", "Mother", "Brother", "Sister", "Spouse", "Uncle", "Aunt", "Grandparent", "Guardian", "Other"];

export const VERIFICATION: Record<VerificationStatus, { label: string; className: string }> = {
  unverified: { label: "Not verified", className: "border-orange-200 bg-orange-50 text-orange-700" },
  verified: { label: "Verified", className: "border-green-200 bg-green-50 text-green-700" },
  rejected: { label: "Rejected", className: "border-red-200 bg-red-50 text-red-700" },
};

/** Only the last four characters are ever sent for storage. */
export function maskIdNumber(raw: string) {
  const v = raw.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return v.length < 4 ? v : "X".repeat(v.length - 4) + v.slice(-4);
}

export const PHONE_RE = /^[0-9+\-\s]{6,20}$/;

export const DOC_MAX_BYTES = 10 * 1024 * 1024;
export const DOC_MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export const PHOTO_MIME = ["image/jpeg", "image/png", "image/webp"];

/** Default house terms for new agreements; staff can edit before signing. */
export const DEFAULT_TERMS = [
  "Rent is payable in advance by the due date each month.",
  "The security deposit is refundable at move-out after deductions for damage or dues.",
  "Either party must give written notice for the notice period before ending the stay.",
  "The resident follows the hostel rules, including visitor and entry timings.",
  "The room and furniture are to be kept in good condition; damage is charged at cost.",
].join("\n");

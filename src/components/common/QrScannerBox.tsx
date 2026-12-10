import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, CheckCircle2, QrCode, ScanLine, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/common/StatusBadge";
import { supabase } from "@/integrations/supabase/client";
import { useActionMutation } from "@/hooks/use-rpc-mutation";
import { useGateDevices } from "@/hooks/use-attendance-data";
import { useSignedUrl } from "@/hooks/use-resident-data";
import { useWorkspace } from "@/providers/WorkspaceProvider";
import { fmtDateTime, initials } from "@/lib/format";
import type { GateScanResult } from "@/lib/attendance-types";

declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => {
      detect: (source: ImageBitmapSource) => Promise<{ rawValue: string }[]>;
    };
  }
}

export function QrScannerBox({ hostelId, compact = false }: { hostelId: string | null; compact?: boolean }) {
  const { org } = useWorkspace();
  const devices = useGateDevices(hostelId);
  const [token, setToken] = useState("");
  const [action, setAction] = useState<"auto" | "check_in" | "check_out">("auto");
  const [deviceId, setDeviceId] = useState<string>("none");
  const [remarks, setRemarks] = useState("");
  const [lastResult, setLastResult] = useState<GateScanResult | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraErr, setCameraErr] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastScannedRef = useRef<string>("");

  const activeDevices = (devices.data ?? []).filter((d) => d.is_active);

  const scan = useActionMutation(
    async (qrToken: string) =>
      supabase.rpc("scan_qr_gate", {
        p_org: org!.id,
        p_qr_token: qrToken,
        p_action: action,
        p_device_id: deviceId === "none" ? undefined : deviceId,
        p_remarks: remarks.trim() || undefined,
      }),
    {
      invalidate: [
        ["org", org?.id, "attendance"],
        ["org", org?.id, "attendance-summary"],
        ["org", org?.id, "presence"],
        ["org", org?.id, "leave"],
        ["org", org?.id, "outpasses"],
        ["org", org?.id, "exceptions"],
      ],
      success: (res) => {
        const r = res as unknown as GateScanResult;
        return `${r.resident_name}: ${r.event_type === "check_in" ? "Checked in" : "Checked out"}`;
      },
      onSuccess: (res) => {
        setLastResult(res as unknown as GateScanResult);
        setToken("");
        setRemarks("");
      },
    },
  );

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOn(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  useEffect(() => {
    if (!cameraOn) return;
    let cancelled = false;
    let raf = 0;

    async function start() {
      setCameraErr(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraErr("Camera access is not available in this browser.");
        setCameraOn(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        if (!window.BarcodeDetector) {
          setCameraErr("Live QR decoding requires Chrome/Edge BarcodeDetector. Use a USB scanner or paste the token below.");
          return;
        }
        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        const tick = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            if (videoRef.current.readyState >= 2) {
              const codes = await detector.detect(videoRef.current);
              const raw = codes[0]?.rawValue?.trim();
              if (raw && raw !== lastScannedRef.current && !scan.isPending) {
                lastScannedRef.current = raw;
                setToken(raw);
                scan.mutate(raw);
                setTimeout(() => { lastScannedRef.current = ""; }, 2500);
              }
            }
          } catch {
            // ignore transient frame read errors
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch (e) {
        setCameraErr((e as Error).message || "Unable to open camera");
        setCameraOn(false);
      }
    }
    start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [cameraOn]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    scan.mutate(token.trim());
  };

  return (
    <Card>
      <CardHeader className={compact ? "pb-3" : undefined}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2"><ScanLine className="size-4 text-primary" />Gate QR Scanner</CardTitle>
            <CardDescription>Scan a resident ID QR or an approved outpass QR code</CardDescription>
          </div>
          <Button
            type="button"
            variant={cameraOn ? "secondary" : "outline"}
            size="sm"
            onClick={() => (cameraOn ? stopCamera() : setCameraOn(true))}
          >
            {cameraOn ? <><CameraOff className="size-4" />Stop camera</> : <><Camera className="size-4" />Use camera</>}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {cameraOn && (
          <div className="overflow-hidden rounded-lg border bg-slate-950">
            <video ref={videoRef} className="max-h-56 w-full object-cover" muted playsInline />
          </div>
        )}
        {cameraErr && <p className="text-xs text-amber-700">{cameraErr}</p>}

        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2 space-y-1.5">
              <Label htmlFor="qr-token-input">QR Token (scanner or manual entry)</Label>
              <div className="flex gap-2">
                <Input
                  id="qr-token-input"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="HHRES-... or HHOP-..."
                  autoComplete="off"
                />
                <Button type="submit" disabled={!token.trim() || scan.isPending}>
                  <QrCode className="size-4" />{scan.isPending ? "Verifying…" : "Verify"}
                </Button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Scan action</Label>
              <Select value={action} onValueChange={(v) => setAction(v as typeof action)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Auto (toggle inside/out)</SelectItem>
                  <SelectItem value="check_in">Check-in only</SelectItem>
                  <SelectItem value="check_out">Check-out only</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Gate / Device</Label>
              <Select value={deviceId} onValueChange={setDeviceId}>
                <SelectTrigger><SelectValue placeholder="Security desk" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No specific device</SelectItem>
                  {activeDevices.map((d) => (
                    <SelectItem key={d.id} value={d.id}>{d.name} ({d.device_code})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qr-remarks">Remarks (optional)</Label>
              <Input id="qr-remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Gate note…" />
            </div>
          </div>
        </form>

        {lastResult && <ScanResultBanner result={lastResult} />}
      </CardContent>
    </Card>
  );
}

function ScanResultBanner({ result }: { result: GateScanResult }) {
  const photo = useSignedUrl(result.photo_path);
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-green-200 bg-green-50/70 p-3.5">
      <div className="flex items-center gap-3">
        <Avatar className="size-11">
          {photo.data && <AvatarImage src={photo.data} alt="" className="object-cover" />}
          <AvatarFallback>{initials(result.resident_name)}</AvatarFallback>
        </Avatar>
        <div>
          <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
            <CheckCircle2 className="size-4 text-green-600" />
            {result.resident_name}
            <span className="font-mono text-xs text-muted-foreground">{result.resident_code}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {result.room ?? "No active bed"} · {result.scan_kind === "outpass_qr" ? `Outpass ${result.outpass_code}` : "Resident QR"} · {fmtDateTime(result.event_time)}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <StatusBadge status={result.event_type} />
        <StatusBadge status={result.presence_status} />
        {result.was_late && (
          <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
            <AlertTriangle className="size-3.5" />{result.late_minutes}m late
          </span>
        )}
      </div>
    </div>
  );
}

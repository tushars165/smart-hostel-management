import { useMemo } from "react";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { encodeQrMatrix } from "@/lib/qr";
import { cn } from "@/lib/utils";

/** Renders a crisp SVG QR code with a quiet zone and optional copyable token label. */
export function QrCodeSvg({
  value,
  size = 168,
  showToken = false,
  className,
}: {
  value: string;
  size?: number;
  showToken?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const matrix = useMemo(() => {
    try {
      return encodeQrMatrix(value);
    } catch {
      return null;
    }
  }, [value]);

  if (!matrix) {
    return <p className="text-xs text-destructive">Unable to render QR code.</p>;
  }

  const quiet = 3;
  const dim = matrix.length + quiet * 2;
  const cells: string[] = [];
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix[r].length; c++) {
      if (matrix[r][c]) cells.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
    }
  }

  const copy = () => {
    navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className={cn("inline-flex flex-col items-center gap-2", className)}>
      <div className="rounded-xl border bg-white p-2 shadow-xs">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${dim} ${dim}`}
          shapeRendering="crispEdges"
          role="img"
          aria-label={`QR code for ${value}`}
        >
          <rect width={dim} height={dim} fill="#ffffff" />
          <path d={cells.join("")} fill="#0f172a" />
        </svg>
      </div>
      {showToken && (
        <div className="flex items-center gap-1.5">
          <code className="max-w-[200px] truncate rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
            {value}
          </code>
          <Button type="button" size="icon" variant="ghost" className="size-6" aria-label="Copy QR token" onClick={copy}>
            {copied ? <Check className="size-3.5 text-green-600" /> : <Copy className="size-3.5" />}
          </Button>
        </div>
      )}
    </div>
  );
}

"use client";

import * as React from "react";
import { motion, type HTMLMotionProps } from "framer-motion";
import { cva, type VariantProps } from "class-variance-authority";
import { X, UploadCloud, CheckCircle2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";

// Utility to format file size
const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
};

const cardVariants = cva(
  "relative flex w-full max-w-md items-center space-x-4 overflow-hidden rounded-2xl border bg-[var(--md-sys-color-surface-container-high)] p-4 text-[var(--md-sys-color-on-surface)] shadow-sm transition-all",
  {
    variants: {
      status: {
        uploading: "border-[var(--md-sys-color-outline-variant)]",
        complete: "border-[var(--md-sys-color-success)]/50 bg-[var(--md-sys-color-success-container)]/40",
        error: "border-[var(--md-sys-color-error)]/50 bg-[var(--md-sys-color-error-container)]/40",
      },
    },
    defaultVariants: {
      status: "uploading",
    },
  }
);

export interface UploadProgressCardProps
  extends Omit<HTMLMotionProps<"div">, "children">,
    VariantProps<typeof cardVariants> {
  /** The name of the file being uploaded. */
  fileName: string;
  /** The total size of the file in bytes. */
  fileSize: number;
  /** The upload progress percentage (0-100). */
  progress: number;
  /** Optional custom left-side detail text (defaults to upload byte progress). */
  detailText?: string;
  /** Optional custom right-side status text (defaults to percentage / status). */
  statusText?: string;
  /** A ReactNode to display while in progress. */
  icon?: React.ReactNode;
  /** A ReactNode to display when complete. */
  completeIcon?: React.ReactNode;
  /** Callback function invoked when the cancel button is clicked. */
  onCancel: () => void;
}

const UploadProgressCard = React.forwardRef<
  HTMLDivElement,
  UploadProgressCardProps
>(
  (
    {
      className,
      status,
      fileName,
      fileSize,
      progress,
      detailText,
      statusText,
      icon,
      completeIcon,
      onCancel,
      ...props
    },
    ref
  ) => {
    const clampedProgress = Math.max(0, Math.min(100, progress));
    const uploadedSize = (fileSize * clampedProgress) / 100;
    const isComplete = status === "complete" || clampedProgress >= 100;

    return (
      <motion.div
        ref={ref}
        className={cn(cardVariants({ status }), className)}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, transition: { duration: 0.2 } }}
        transition={{ duration: 0.3, ease: "easeInOut" }}
        {...props}
      >
        {/* Status Icon */}
        <div className="shrink-0 text-[var(--md-sys-color-on-surface-variant)]">
          {isComplete
            ? completeIcon || (
                <CheckCircle2 className="h-7 w-7 text-[var(--md-sys-color-success)]" />
              )
            : icon || (
                <UploadCloud className="h-7 w-7 animate-pulse text-[var(--md-sys-color-primary)]" />
              )}
        </div>

        {/* File Details & Progress Bar */}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{fileName}</p>
          <div className="mt-2 space-y-1.5">
            <Progress value={clampedProgress} className="h-1.5" />
            <div className="flex justify-between gap-2 text-xs text-[var(--md-sys-color-on-surface-variant)]">
              <span className="truncate">
                {detailText ??
                  (isComplete
                    ? `Uploaded ${formatFileSize(fileSize)}`
                    : `Uploading ${formatFileSize(uploadedSize)} of ${formatFileSize(fileSize)}`)}
              </span>
              <span className="shrink-0 font-mono">
                {statusText ??
                  (status === "error"
                    ? "Upload failed"
                    : isComplete
                      ? "Uploaded to R2"
                      : `${Math.round(clampedProgress)}%`)}
              </span>
            </div>
          </div>
        </div>

        {/* Cancel Button */}
        {!isComplete && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={onCancel}
            aria-label="Cancel operation"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </motion.div>
    );
  }
);
UploadProgressCard.displayName = "UploadProgressCard";

export { UploadProgressCard };

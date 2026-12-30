import type { ComponentType } from "react";
import type { Tool } from "@/lib/tools";
import ExamPhotoSignature from "./ExamPhotoSignature";
import PassportPhotoMaker from "./PassportPhotoMaker";
import AadhaarMasking from "./AadhaarMasking";
import ComparePdfs from "./ComparePdfs";
import ReadPdfAloud from "./ReadPdfAloud";
import ResumeBuilder from "./ResumeBuilder";
import GstInvoiceMaker from "./GstInvoiceMaker";
import HindiUrduOcr from "./HindiUrduOcr";
import DeletePdfPages from "./DeletePdfPages";

/**
 * Tools with their own purpose-built, on-device interface. They replace the
 * generic ToolWorkspace entirely so no server session or sign-in is involved.
 */
export const LOCAL_CUSTOM_TOOLS: Record<string, ComponentType<{ tool: Tool }>> = {
  "exam-photo-signature": ExamPhotoSignature,
  "passport-photo-maker": PassportPhotoMaker,
  "aadhaar-masking": AadhaarMasking,
  "compare-pdf": ComparePdfs,
  "read-pdf-aloud": ReadPdfAloud,
  "resume-builder": ResumeBuilder,
  "gst-invoice-maker": GstInvoiceMaker,
  "hindi-urdu-ocr": HindiUrduOcr,
  "delete-pages": DeletePdfPages,
};

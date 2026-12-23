export type ResultFile = {
  name: string;
  blob: Blob;
  size: number;
  mime: string;
  meta?: Record<string, string | number>;
  textPreview?: string;
  previewImages?: string[];
};

export type PageText = {
  page: number;
  text: string;
  lines: string[];
};

export type PdfPreview = {
  kind: "pdf";
  pages: number;
  pagePreviews: string[];
  width: number;
  height: number;
  title?: string;
  author?: string;
  producer?: string;
  creator?: string;
  version?: string;
  encrypted?: boolean;
};

export type ImagePreview = {
  kind: "image";
  width: number;
  height: number;
  preview: string;
};

export type TextPreview = {
  kind: "text";
  preview: string;
  pages?: number;
  width?: number;
  height?: number;
};

export type GenericPreview = {
  kind: "generic";
  preview?: string;
  textPreview?: string;
  pages?: number;
  width?: number;
  height?: number;
};

export type FilePreview = PdfPreview | ImagePreview | TextPreview | GenericPreview;

export type PreviewInfo = {
  preview: FilePreview;
  info: {
    name: string;
    size: number;
    extension: string;
    pages?: number;
    width?: number;
    height?: number;
    title?: string;
    author?: string;
  };
};

export type TelemetryStep = {
  id: string;
  label: string;
  detail?: string;
  status: "active" | "done" | "error";
  at: number;
};

import type { CSSProperties } from "react";

export type BrandIconName =
  | "search" | "menu" | "x" | "arrow-right" | "arrow-up-right" | "laptop" | "cloud"
  | "clock" | "check" | "merge" | "compress" | "split" | "file-text" | "scan-text"
  | "compare" | "volume" | "id-photo" | "passport" | "eye-off" | "image" | "file-pen"
  | "receipt" | "file-check" | "lock" | "trash";

const PATHS: Record<BrandIconName, React.ReactNode> = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  "arrow-right": <path d="M5 12h14M13 6l6 6-6 6" />,
  "arrow-up-right": <path d="M7 17 17 7M8 7h9v9" />,
  laptop: <><path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9" /><path d="M2 16h20l-1.3 2.7a1 1 0 0 1-.9.6H4.2a1 1 0 0 1-.9-.6L2 16Z" /></>,
  cloud: <><path d="M12 13v8" /><path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.24" /><path d="m8 17 4-4 4 4" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  check: <path d="M20 6 9 17l-5-5" />,
  merge: <><rect x="8" y="2.5" width="12.5" height="15.5" rx="2.5" /><path d="M16 21.5H6A2.5 2.5 0 0 1 3.5 19V7" /><path d="M14.25 8.5v5.5M11.5 11.25h5.5" /></>,
  compress: <><path d="M8 3v3a2 2 0 0 1-2 2H3" /><path d="M21 8h-3a2 2 0 0 1-2-2V3" /><path d="M3 16h3a2 2 0 0 1 2 2v3" /><path d="M16 21v-3a2 2 0 0 1 2-2h3" /><path d="m9.5 9.5 1.5 1.5M14.5 14.5 13 13" /></>,
  split: <><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M8.1 8.1 20 20M8.1 15.9 20 4" /></>,
  "file-text": <><path d="M14 2.5H7A2.5 2.5 0 0 0 4.5 5v14A2.5 2.5 0 0 0 7 21.5h10a2.5 2.5 0 0 0 2.5-2.5V8L14 2.5Z" /><path d="M14 2.5V8h5.5" /><path d="M8.5 12.5h7M8.5 16.5h5" /></>,
  "scan-text": <><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" /><path d="M7 8h10M7 12h10M7 16h6" /></>,
  compare: <><circle cx="18" cy="18" r="3" /><circle cx="6" cy="6" r="3" /><path d="M13 6h3a2 2 0 0 1 2 2v7M11 18H8a2 2 0 0 1-2-2V9" /></>,
  volume: <><path d="M11 5 6 9H3v6h3l5 4V5Z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></>,
  "id-photo": <><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="8.5" cy="10.5" r="2" /><path d="M5.5 16.5c.7-2 5.3-2 6 0" /><path d="M14.5 9.5H18M14.5 13.5H18" /></>,
  passport: <><rect x="4" y="3" width="16" height="18" rx="2.5" /><circle cx="12" cy="10" r="3" /><path d="M8 17.5c1-2 7-2 8 0" /></>,
  "eye-off": <><path d="M3 3l18 18" /><path d="M10.6 5.2A10.5 10.5 0 0 1 12 5c5.5 0 9.2 4.4 10 7-.3 1-1.2 2.6-2.7 4" /><path d="M6.5 6.8C4.4 8.2 3 10.6 2 12c1 2.8 5 7 10 7 1.6 0 3.1-.4 4.4-1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="m21 15-4.5-4.5L6 20" /></>,
  "file-pen": <><path d="M13 21.5H7a2.5 2.5 0 0 1-2.5-2.5V5A2.5 2.5 0 0 1 7 2.5h7L19.5 8v3.5" /><path d="M14 2.5V8h5.5" /><path d="m15 18.5.9-3.1 4.5-4.5a1.7 1.7 0 0 1 2.4 2.4l-4.5 4.5-3.3.7Z" /></>,
  receipt: <><path d="M5 2.5h14v19l-2.3-1.6-2.4 1.6-2.3-1.6-2.4 1.6-2.3-1.6L5 21.5v-19Z" /><path d="M8.5 7.5h7M8.5 11.5h7M8.5 15.5h4" /></>,
  "file-check": <><path d="M14 2.5H7A2.5 2.5 0 0 0 4.5 5v14A2.5 2.5 0 0 0 7 21.5h10a2.5 2.5 0 0 0 2.5-2.5V8L14 2.5Z" /><path d="M14 2.5V8h5.5" /><path d="m9 14.5 2.2 2.2 4-4.2" /></>,
  lock: <><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /><circle cx="12" cy="15.5" r="1" /></>,
  trash: <><path d="M3.5 6.5h17M9 6.5V4.5h6v2M18.5 6.5 17.7 20a2 2 0 0 1-2 1.8H8.3a2 2 0 0 1-2-1.8L5.5 6.5" /><path d="M10 11v6.5M14 11v6.5" /></>,
};

export default function BrandIcon({
  name,
  size = 20,
  className,
  style,
}: {
  name: BrandIconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

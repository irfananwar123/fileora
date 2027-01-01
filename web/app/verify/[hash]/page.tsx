import VerifyHashClient from "./VerifyHashClient";

export function generateStaticParams() {
  // Placeholder for static export; the client reads the real hash from the URL.
  return [{ hash: "_" }];
}

export const dynamicParams = false;

export default async function VerifyHashPage({ params }: { params: Promise<{ hash: string }> }) {
  const { hash } = await params;
  return <VerifyHashClient initialHash={hash} />;
}

import type { Metadata } from "next";
import RefundsCancellationsPage from "../refunds-cancellations/page";

export const metadata: Metadata = {
  title: "Refunds & Cancellations",
  description: "Refund and cancellation policy for File to PDF paid plans (Cashfree payments, INR).",
  alternates: { canonical: "/refunds-cancellations" },
};

export default function RefundsAliasPage() {
  return <RefundsCancellationsPage />;
}

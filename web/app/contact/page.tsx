import type { Metadata } from "next";
import ContactForm from "@/components/contact/ContactForm";

export const metadata: Metadata = {
  title: "Contact",
  description: "Contact File to PDF for support, billing questions, or feedback. Email imirfan7738t@gmail.com.",
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <div className="ft-page">
      <div className="ft-container ft-page__wrap">
        <p className="ft-page__kicker">Contact</p>
        <h1>Contact File to PDF</h1>
        <p className="ft-page__lede">
          Have a question about a tool, your plan, or a payment? Send us a message and we’ll get back to you by email.
        </p>

        <div className="ft-prose" style={{ marginTop: 24 }}>
          <div className="ft-prose__note">
            <strong>Website name:</strong> File to PDF<br />
            <strong>Website:</strong> <a href="https://filetopdf.in">filetopdf.in</a><br />
            <strong>Email:</strong> <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a><br />
            For billing or refund requests, include your registered email address and the Cashfree/order reference if
            available.
          </div>
        </div>

        <div className="ft-doc-card">
          <h2 style={{ margin: "0 0 4px", fontSize: 20, letterSpacing: "-0.025em" }}>Send a message</h2>
          <p className="ft-note" style={{ marginBottom: 16 }}>
            Your message is sent to our support inbox. Do not include passwords or full Aadhaar or card numbers.
          </p>
          <ContactForm />
        </div>
      </div>
    </div>
  );
}

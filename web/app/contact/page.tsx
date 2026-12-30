import type { Metadata } from "next";
import { Mail, Globe, MessageSquare } from "lucide-react";
import ContactForm from "@/components/contact/ContactForm";

export const metadata: Metadata = {
  title: "Contact Us",
  description: "Contact File to PDF for support, billing questions, or feedback. Email imirfan7738t@gmail.com.",
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <>
      <section className="hero" style={{ paddingBottom: 0 }}>
        <div className="shell">
          <div className="section-head__copy">
            <span className="eyebrow eyebrow--violet">
              <MessageSquare size={12} aria-hidden="true" /> Contact
            </span>
            <h1 className="section-title">Contact File to PDF</h1>
            <p className="section-sub">
              Have a question about a tool, your plan, or a payment? Send us a message and we’ll get back to you by email.
            </p>
          </div>
        </div>
      </section>

      <section className="section section--tight">
        <div className="shell" style={{ display: "grid", gap: 20 }}>
          <div className="history-card">
            <div className="history-card__head">
              <span className="history-card__title">
                <Mail size={15} aria-hidden="true" /> Contact information
              </span>
              <span className="badge">Support</span>
            </div>
            <div className="panel__body" style={{ display: "grid", gap: 10 }}>
              <p><strong>Website name:</strong> File to PDF</p>
              <p><strong>Email:</strong> <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a></p>
              <p><strong>Website:</strong> <a href="https://filetopdf.in">https://filetopdf.in</a></p>
              <p className="field-hint" style={{ fontSize: 13 }}>
                For billing or refund requests, include your registered email address and the Cashfree/order reference if available.
              </p>
            </div>
          </div>

          <div className="history-card">
            <div className="history-card__head">
              <span className="history-card__title">
                <Globe size={15} aria-hidden="true" /> Send a message
              </span>
              <span className="badge">Email form</span>
            </div>
            <div className="panel__body">
              <ContactForm />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

import type { Metadata } from "next";
import { FileText } from "lucide-react";

export const metadata: Metadata = {
  title: "Terms & Conditions",
  description: "Terms and conditions for using File to PDF (filetopdf.in) PDF and file-processing services.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <>
      <section className="hero" style={{ paddingBottom: 0 }}>
        <div className="shell">
          <div className="section-head__copy">
            <span className="eyebrow eyebrow--violet">
              <FileText size={12} aria-hidden="true" /> Legal
            </span>
            <h1 className="section-title">Terms &amp; Conditions</h1>
            <p className="section-sub">
              These terms govern your use of File to PDF and the tools available on filetopdf.in.
            </p>
          </div>
        </div>
      </section>

      <section className="section section--tight">
        <div className="shell">
          <div className="history-card">
            <div className="panel__body policy-prose">
              <p className="policy-meta"><strong>Website:</strong> File to PDF (<a href="https://filetopdf.in">https://filetopdf.in</a>)<br /><strong>Contact:</strong> <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a><br /><strong>Last updated:</strong> 25 December 2026</p>

              <div>
                <h2>1. Acceptance of terms</h2>
                <p>By accessing or using File to PDF, you agree to these Terms &amp; Conditions. If you do not agree, please do not use the service. If you use File to PDF on behalf of an organisation, you confirm that you have authority to accept these terms for that organisation.</p>
              </div>

              <div>
                <h2>2. Description of services</h2>
                <p>File to PDF provides online PDF and file-processing tools. Depending on the tool and your plan, services may include PDF merge, split, compress, rotate, extract pages, inspect, page numbering, convert (PDF/image/office/text formats), OCR, edit, scan enhance, crop/repair, form fill, Bates numbering, protect/unlock/sign, redact, compare, mail merge, bank-statement/GST extraction to Excel, AI summaries/study/translation features, and related workflows shown on the Tools page. Some tools run on your device; some tools run on File to PDF servers as shown in the product.</p>
              </div>

              <div>
                <h2>3. User responsibilities and prohibited use</h2>
                <ul>
                  <li>You must use File to PDF only for lawful purposes and only with files you own or have permission to process.</li>
                  <li>Do not upload or process content that is illegal, infringing, harmful, fraudulent, or violates others’ rights or privacy.</li>
                  <li>Do not attempt to disrupt, reverse engineer, scrape, overload, bypass limits, or gain unauthorised access to the service, accounts, or systems.</li>
                  <li>Do not use the service to distribute malware or to process files in a way that violates applicable law.</li>
                </ul>
              </div>

              <div>
                <h2>4. Accounts and security</h2>
                <p>Some features require an account. You are responsible for keeping your login credentials confidential and for activity under your account. Provide accurate information and notify us at <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a> if you suspect unauthorised access.</p>
              </div>

              <div>
                <h2>5. Free and paid plans</h2>
                <p>File to PDF offers a Free plan and paid plans. Current plan details, limits, and pricing are shown on the <a href="/pricing">Pricing</a> page. The plans currently offered in the product are Free (₹0), Starter (₹249), Plus (₹449), and Pro (₹999), with plan-specific limits and features as displayed on the Pricing page.</p>
              </div>

              <div>
                <h2>6. Pricing and payment</h2>
                <p>Paid plan prices are displayed in Indian Rupees (INR, ₹) on the Pricing page. Payments are processed through third-party payment processing (Cashfree) when payments are enabled. By purchasing, you authorise the applicable charge for the selected plan. Taxes, bank charges, or payment-provider charges may apply as determined by the payment provider or applicable law.</p>
              </div>

              <div>
                <h2>7. Subscription duration and renewal</h2>
                <p>Paid plans are sold as one-time 30-day purchases unless otherwise stated on the Pricing page at the time of purchase. <strong>Paid plans do not auto-renew.</strong> When the paid period ends, the account reverts to the Free plan unless you purchase a plan again.</p>
              </div>

              <div>
                <h2>8. Cancellation</h2>
                <p>Because paid plans are one-time purchases and do not auto-renew, there is no future recurring renewal to cancel. You may choose not to purchase again after the current period ends. If you request cancellation assistance, contact <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a>. See the <a href="/refunds-cancellations">Refunds &amp; Cancellations</a> page for details.</p>
              </div>

              <div>
                <h2>9. Refunds</h2>
                <p>Refund requests are handled according to the <a href="/refunds-cancellations">Refunds &amp; Cancellations</a> policy. Submitting a request does not guarantee a refund.</p>
              </div>

              <div>
                <h2>10. Intellectual property</h2>
                <p>File to PDF, its website, branding, software, and content (excluding files you provide) are owned by File to PDF and/or its licensors and are protected by applicable intellectual property laws. You may not copy, resell, or exploit the service except as permitted by law or with prior written permission.</p>
              </div>

              <div>
                <h2>11. User files and privacy</h2>
                <p>You retain rights to the files you upload or process. You grant File to PDF the limited rights needed to process those files to provide the requested service. File to PDF’s handling of files depends on the tool: some processing happens on your device, and some server tools require upload to File to PDF servers for processing. Do not upload sensitive files unless you understand the tool’s processing mode and accept the risk.</p>
              </div>

              <div>
                <h2>12. Service availability and limitations</h2>
                <p>We aim to keep File to PDF available, but the service is provided on an “as is” and “as available” basis. Features, limits, formats, and availability may change. Processing results may vary depending on file quality, format, size, and complexity. You are responsible for reviewing outputs before relying on them.</p>
              </div>

              <div>
                <h2>13. Third-party services</h2>
                <p>File to PDF may rely on third-party services such as hosting, infrastructure, and payment processing (including Cashfree). Those services have their own terms and policies. File to PDF is not responsible for third-party service outages or acts outside our control.</p>
              </div>

              <div>
                <h2>14. Suspension and termination</h2>
                <p>We may suspend or terminate access if you violate these terms, misuse the service, create security risk, or where required by law. You may stop using File to PDF at any time.</p>
              </div>

              <div>
                <h2>15. Limitation of liability</h2>
                <p>To the maximum extent permitted by applicable law, File to PDF and its operators will not be liable for indirect, incidental, special, consequential, or punitive damages, or for loss of data, profits, business, or goodwill arising from your use of the service. You should keep backups of important files before processing.</p>
              </div>

              <div>
                <h2>16. Changes to terms</h2>
                <p>We may update these terms from time to time. The updated version will be posted on this page with a revised “Last updated” date. Continued use after changes means you accept the updated terms.</p>
              </div>

              <div>
                <h2>17. Contact</h2>
                <p>For questions about these terms, contact: <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a> or visit <a href="/contact">Contact Us</a>.</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms & Conditions",
  description: "Terms and conditions for using File to PDF (filetopdf.in) PDF and file-processing services.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <div className="ft-page">
      <div className="ft-container ft-page__wrap">
        <p className="ft-page__kicker">Legal</p>
        <h1>Terms &amp; Conditions</h1>
        <p className="ft-page__lede">
          These terms govern your use of File to PDF and the tools available on filetopdf.in.
        </p>
        <p className="ft-page__meta">
          Website: File to PDF (<a href="https://filetopdf.in">filetopdf.in</a>) · Contact:{" "}
          <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a> · Last updated: 30 December 2026
        </p>

        <div className="ft-prose">
          <section>
            <h2>1. Acceptance of terms</h2>
            <p>
              By accessing or using File to PDF, you agree to these Terms &amp; Conditions. If you do not agree,
              please do not use the service. If you use File to PDF on behalf of an organisation, you confirm that
              you have authority to accept these terms for that organisation.
            </p>
          </section>

          <section>
            <h2>2. Description of services</h2>
            <p>
              File to PDF provides online PDF, image, ID-photo and document tools. Each tool is labelled either
              “Runs on your device” (processed in your browser) or “Uploads to server” (processed on our servers).
              The tools and features shown on the site may change as we add or retire functionality.
            </p>
          </section>

          <section>
            <h2>3. User responsibilities and prohibited use</h2>
            <ul>
              <li>Use File to PDF only for lawful purposes and only with files you own or have permission to process.</li>
              <li>Do not upload or process content that is illegal, infringing, harmful, fraudulent, or violates others’ rights or privacy.</li>
              <li>Do not attempt to disrupt, reverse engineer, scrape, overload, bypass limits, or gain unauthorised access to the service, accounts, or systems.</li>
              <li>Do not use the service to distribute malware or to process files in a way that violates applicable law.</li>
            </ul>
          </section>

          <section>
            <h2>4. Accounts and security</h2>
            <p>
              On-device tools work without an account. Server tools require you to sign in. You are responsible for
              keeping your login credentials confidential and for activity under your account. Provide accurate
              information and notify us at <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a> if you
              suspect unauthorised access.
            </p>
          </section>

          <section>
            <h2>5. Free and paid plans</h2>
            <p>
              File to PDF offers a Free plan and paid plans. Current plan details, limits, and pricing are shown on
              the <a href="/pricing">Pricing</a> page. The plans currently offered are Free (₹0), Starter (₹249),
              Plus (₹449), and Pro (₹999), with plan-specific limits as displayed on the Pricing page.
            </p>
          </section>

          <section>
            <h2>6. Pricing and payment</h2>
            <p>
              Paid plan prices are displayed in Indian Rupees (INR, ₹). Payments are processed through Cashfree. By
              purchasing, you authorise the applicable charge for the selected plan. Taxes, bank charges, or
              payment-provider charges may apply as determined by the payment provider or applicable law.
            </p>
          </section>

          <section>
            <h2>7. Plan duration and renewal</h2>
            <p>
              Paid plans are sold as one-time 30-day purchases unless otherwise stated at checkout.{" "}
              <strong>Paid plans do not auto-renew.</strong> When the paid period ends, the account reverts to the
              Free plan unless you purchase a plan again.
            </p>
          </section>

          <section>
            <h2>8. Cancellation and refunds</h2>
            <p>
              Because paid plans are one-time purchases and do not auto-renew, there is no future recurring renewal
              to cancel. Refund requests are handled according to the{" "}
              <a href="/refunds-cancellations">Refunds &amp; Cancellations</a> policy.
            </p>
          </section>

          <section>
            <h2>9. User files and privacy</h2>
            <p>
              You retain rights to the files you process. Server files are handled as described in our{" "}
              <a href="/privacy">Privacy Policy</a>: uploaded files are deleted automatically on a 24-hour schedule
              (the live cleanup job runs hourly) and can be removed immediately with “Delete my file now”. Do not
              upload sensitive files unless you understand and accept the tool’s processing mode.
            </p>
          </section>

          <section>
            <h2>10. Intellectual property</h2>
            <p>
              File to PDF, its website, branding, software, and content (excluding files you provide) are owned by
              File to PDF and/or its licensors and are protected by applicable intellectual property laws. You may
              not copy, resell, or exploit the service except as permitted by law or with prior written permission.
            </p>
          </section>

          <section>
            <h2>11. Service availability and limitations</h2>
            <p>
              We aim to keep File to PDF available, but the service is provided on an “as is” and “as available”
              basis. Features, limits, formats, and availability may change. Processing results may vary depending
              on file quality, format, size, and complexity. You are responsible for reviewing outputs before
              relying on them.
            </p>
          </section>

          <section>
            <h2>12. Third-party services</h2>
            <p>
              File to PDF relies on third-party services for hosting, infrastructure, and payment processing,
              including Cloudflare, Render and Cashfree. Those services have their own terms and policies.
            </p>
          </section>

          <section>
            <h2>13. Suspension and termination</h2>
            <p>
              We may suspend or terminate access if you violate these terms, misuse the service, create a security
              risk, or where required by law. You may stop using File to PDF at any time.
            </p>
          </section>

          <section>
            <h2>14. Limitation of liability</h2>
            <p>
              To the maximum extent permitted by applicable law, File to PDF and its operators will not be liable
              for indirect, incidental, special, consequential, or punitive damages, or for loss of data, profits,
              business, or goodwill arising from your use of the service. Keep backups of important files before
              processing.
            </p>
          </section>

          <section>
            <h2>15. Changes to terms</h2>
            <p>
              We may update these terms from time to time. The updated version will be posted on this page with a
              revised “Last updated” date. Continued use after changes means you accept the updated terms.
            </p>
          </section>

          <section>
            <h2>16. Contact</h2>
            <p>
              For questions about these terms, contact <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a>{" "}
              or visit our <a href="/contact">Contact page</a>.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

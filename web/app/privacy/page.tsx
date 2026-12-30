import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How File to PDF handles files: on-device tools never upload your file, server tools process and delete files on a 24-hour schedule, and Delete my file now removes them immediately.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <div className="ft-page">
      <div className="ft-container ft-page__wrap">
        <p className="ft-page__kicker">Legal</p>
        <h1>Privacy Policy</h1>
        <p className="ft-page__lede">
          File to PDF (filetopdf.in) makes it clear where each tool processes your file before you add it.
          This page explains what we collect, where files go, and how long we keep them.
        </p>
        <p className="ft-page__meta">Last updated: 30 December 2026</p>

        <div className="ft-prose">
          <div className="ft-prose__note">
            <strong>Short version:</strong> tools labelled “Runs on your device” process the file in your browser
            and do not upload it to us. Tools labelled “Uploads to server” send the file to our server for processing;
            those files are deleted automatically as part of a 24-hour schedule and can be removed immediately with
            <strong> Delete my file now</strong>.
          </div>

          <section>
            <h2>1. Who we are</h2>
            <p>
              File to PDF is a website at <a href="https://filetopdf.in">filetopdf.in</a> that provides PDF, image,
              ID-photo and document-making tools. You can contact us about privacy at{" "}
              <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a> or through our{" "}
              <a href="/contact">Contact page</a>.
            </p>
          </section>

          <section>
            <h2>2. Two kinds of tools</h2>
            <h3>Runs on your device</h3>
            <p>
              The file you choose is read and processed in your browser. It is not uploaded to File to PDF or to any
              third-party processing service. The page itself and its code (including OCR language files where
              applicable) are downloaded from our site, but your file is not sent anywhere. You can confirm this in
              your browser’s Network tab while using the tool.
            </p>
            <h3>Uploads to server</h3>
            <p>
              The file is sent to our application server over HTTPS so that the tool can process it. Server-side
              tools currently include PDF to Word and Protect PDF. Server files are stored only for the time needed
              to complete and deliver your result and are deleted on the schedule described below.
            </p>
          </section>

          <section>
            <h2>3. Files and how long we keep them</h2>
            <ul>
              <li>
                <strong>Server files:</strong> uploaded source files and generated results are stored in the
                job’s own folder on the application server. They are deleted automatically by a retention job after
                24 hours. The live cleanup job currently runs hourly, so deletion happens within about 25 hours of
                upload. We are tightening the check so it runs every minute.
              </li>
              <li>
                <strong>Delete my file now:</strong> on the result screen of a server tool, press
                <strong> Delete my file now</strong> to remove the job’s uploaded and output files immediately and
                clear the output reference from our database.
              </li>
              <li>
                <strong>No separate file backups:</strong> we do not copy uploaded files into separate backup storage.
                Database backups (where enabled by our hosting provider) contain account and job metadata, not file
                contents.
              </li>
              <li>
                <strong>Job logs:</strong> we keep a short event record for each job (tool, time, status, original
                file name, and account if signed in). These records never include file contents. They are used for
                security, troubleshooting and plan limits. Purged jobs no longer reference an output file.
              </li>
              <li>
                <strong>Account data:</strong> if you create an account we store your name, email address and a
                hashed password. Signing in is required only for server tools; on-device tools work without an
                account.
              </li>
            </ul>
          </section>

          <section>
            <h2>4. Payments</h2>
            <p>
              Paid plans are processed by our payment provider, Cashfree. We receive the order status and reference,
              not your full card or bank credentials. Billing records are kept as required for accounting and
              dispute handling. See <a href="/refunds-cancellations">Refunds &amp; Cancellations</a> for plan terms.
            </p>
          </section>

          <section>
            <h2>5. What stays in your browser</h2>
            <p>
              On-device tools keep recent-file history and preferences in your browser’s local storage so you can
              reopen them. This information stays on your device and can be cleared from the app or your browser
              settings. We do not sell personal data and we do not run third-party advertising trackers on File to PDF.
            </p>
          </section>

          <section>
            <h2>6. Service providers</h2>
            <ul>
              <li><strong>Cloudflare Pages</strong> — hosts the website and its static assets.</li>
              <li><strong>Render</strong> — hosts the application server and job storage for server tools.</li>
              <li><strong>Cashfree</strong> — processes payments for paid plans.</li>
            </ul>
            <p>These providers process data on our behalf to run the service.</p>
          </section>

          <section>
            <h2>7. Your choices and rights</h2>
            <p>
              You can use all on-device tools without an account. For server tools you can delete files immediately
              with <strong>Delete my file now</strong>, and you can ask us to delete your account or job history by
              emailing <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a>. We may need to keep
              billing records where required by law.
            </p>
          </section>

          <section>
            <h2>8. Changes to this policy</h2>
            <p>
              If we change how files are handled we will update this page and its “Last updated” date. If a change is
              significant, we will also update the labels on the affected tool pages.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

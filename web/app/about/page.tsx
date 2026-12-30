import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "About",
  description: "About File to PDF — simple PDF and document tools with clear privacy labels.",
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return (
    <div className="ft-page">
      <div className="ft-container ft-page__wrap">
        <p className="ft-page__kicker">Company</p>
        <h1>About File to PDF</h1>
        <p className="ft-page__lede">
          File to PDF is a focused set of everyday document tools for people in India — merge, compress and convert
          PDFs, prepare exam photos and signatures, mask Aadhaar numbers, build resumes and make GST invoices.
        </p>

        <div className="ft-prose">
          <section>
            <h2>What we believe</h2>
            <ul>
              <li>
                <strong>Tell people where their file goes.</strong> Every tool is labelled either “Runs on your
                device” or “Uploads to server” before you add a file. We do not make blanket “everything stays on
                your device” claims.
              </li>
              <li>
                <strong>Only show tools that work.</strong> We list a tool on the homepage only after it works on
                mobile and desktop. Tools that are not ready stay hidden.
              </li>
              <li>
                <strong>Keep server files briefly.</strong> Uploaded files are deleted automatically on a 24-hour
                schedule, and you can press “Delete my file now” on the result screen.
              </li>
            </ul>
          </section>

          <section>
            <h2>Get in touch</h2>
            <p>
              Found a bug, need a tool we do not have yet, or have a question about your plan? Email{" "}
              <a href="mailto:imirfan7738t@gmail.com">imirfan7738t@gmail.com</a> or use the{" "}
              <a href="/contact">Contact page</a>.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

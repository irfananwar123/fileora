"use client";

import { useState } from "react";

type FormState = {
  name: string;
  email: string;
  subject: string;
  message: string;
};

const INITIAL: FormState = { name: "", email: "", subject: "", message: "" };

function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export default function ContactForm() {
  const [form, setForm] = useState<FormState>(INITIAL);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [status, setStatus] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const onChange = (key: keyof FormState, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const validate = () => {
    const next: Partial<Record<keyof FormState, string>> = {};
    if (form.name.trim().length < 2) next.name = "Please enter your full name.";
    if (!isEmail(form.email.trim())) next.email = "Please enter a valid email address.";
    if (form.subject.trim().length < 3) next.subject = "Please enter a subject (at least 3 characters).";
    if (form.message.trim().length < 15) next.message = "Please enter a message (at least 15 characters).";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);
    if (!validate()) {
      setStatus({ tone: "error", text: "Please fix the highlighted fields and try again." });
      return;
    }

    const subject = encodeURIComponent(`[File to PDF Contact] ${form.subject.trim()}`);
    const body = encodeURIComponent(
      `Name: ${form.name.trim()}\nEmail: ${form.email.trim()}\nWebsite: https://filetopdf.in\n\nMessage:\n${form.message.trim()}\n`,
    );
    const mailto = `mailto:imirfan7738t@gmail.com?subject=${subject}&body=${body}`;

    try {
      window.location.href = mailto;
      setStatus({
        tone: "success",
        text: "Your email app should open with the message pre-filled. If it doesn't, email us directly at imirfan7738t@gmail.com.",
      });
      setForm(INITIAL);
    } catch {
      setStatus({
        tone: "error",
        text: "Could not open your email app. Please email imirfan7738t@gmail.com directly.",
      });
    }
  };

  return (
    <form className="contact-form" onSubmit={onSubmit} noValidate>
      <div className="contact-form__grid">
        <label className="field">
          <span className="field__label">Full name</span>
          <input
            className="input"
            type="text"
            name="name"
            autoComplete="name"
            value={form.name}
            onChange={(e) => onChange("name", e.target.value)}
            placeholder="Your name"
            required
          />
          {errors.name ? <span className="field__error">{errors.name}</span> : null}
        </label>
        <label className="field">
          <span className="field__label">Email address</span>
          <input
            className="input"
            type="email"
            name="email"
            autoComplete="email"
            value={form.email}
            onChange={(e) => onChange("email", e.target.value)}
            placeholder="you@example.com"
            required
          />
          {errors.email ? <span className="field__error">{errors.email}</span> : null}
        </label>
      </div>
      <label className="field">
        <span className="field__label">Subject</span>
        <input
          className="input"
          type="text"
          name="subject"
          value={form.subject}
          onChange={(e) => onChange("subject", e.target.value)}
          placeholder="How can we help?"
          required
        />
        {errors.subject ? <span className="field__error">{errors.subject}</span> : null}
      </label>
      <label className="field">
        <span className="field__label">Message</span>
        <textarea
          className="input contact-form__textarea"
          name="message"
          rows={6}
          value={form.message}
          onChange={(e) => onChange("message", e.target.value)}
          placeholder="Tell us about your question, payment issue, or feedback."
          required
        />
        {errors.message ? <span className="field__error">{errors.message}</span> : null}
      </label>

      {status ? (
        <div className={`contact-form__status contact-form__status--${status.tone}`} role="status" aria-live="polite">
          {status.text}
        </div>
      ) : null}

      <div className="contact-form__actions">
        <button type="submit" className="btn btn--primary">Send message</button>
        <p className="field-hint">Submitting opens your email app with the details pre-filled. No account required.</p>
      </div>
    </form>
  );
}

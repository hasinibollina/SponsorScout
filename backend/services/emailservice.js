const { Resend } = require("resend");
const nodemailer = require("nodemailer");

function isResendSandboxAddress(fromEmail) {
  return /@resend\.dev>?$/i.test(String(fromEmail || "").trim());
}

/**
 * Selects Gmail SMTP when configured and Resend is either unconfigured or
 * still using Resend's `@resend.dev` testing sandbox; otherwise uses Resend.
 */
function resolveEmailTransport(env = process.env) {
  const gmailUser = String(env.GMAIL_USER || "").trim();
  const gmailAppPassword = String(env.GMAIL_APP_PASSWORD || "")
    .replace(/\s+/g, "")
    .trim();
  const resendKey = String(env.RESEND_API_KEY || "").trim();
  const resendFrom = String(env.RESEND_FROM_EMAIL || "").trim();
  const preferredProvider = String(env.EMAIL_PROVIDER || "")
    .trim()
    .toLowerCase();

  const gmailReady = Boolean(gmailUser && gmailAppPassword);
  const resendReady = Boolean(resendKey && resendFrom);

  if (
    gmailReady &&
    (preferredProvider === "gmail" || !resendReady || isResendSandboxAddress(resendFrom))
  ) {
    return {
      provider: "gmail",
      gmailUser,
      gmailAppPassword,
    };
  }

  if (resendReady && preferredProvider !== "gmail") {
    return {
      provider: "resend",
      resendKey,
      resendFrom,
    };
  }

  if (gmailReady) {
    return {
      provider: "gmail",
      gmailUser,
      gmailAppPassword,
    };
  }

  return null;
}

async function sendViaGmail({ to, subject, message, gmailUser, gmailAppPassword, approvalId }) {
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: gmailUser,
      pass: gmailAppPassword,
    },
  });

  const info = await transporter.sendMail({
    from: gmailUser,
    to,
    subject,
    text: message,
  });

  return {
    success: true,
    provider: "gmail",
    emailId: info?.messageId || `gmail-${approvalId}`,
  };
}

async function sendViaResend({ to, subject, message, approvalId, resendKey, resendFrom }) {
  const resend = new Resend(resendKey);
  const { data, error } = await resend.emails.send(
    {
      from: resendFrom,
      to: [to],
      subject,
      text: message,
    },
    {
      idempotencyKey: `outreach-approval/${approvalId}`,
    }
  );

  if (error) {
    throw new Error(error.message || "Failed to send email via Resend.");
  }

  return {
    success: true,
    provider: "resend",
    emailId: data.id,
  };
}

async function sendOutreachEmail({
  to,
  subject,
  message,
  approvalId,
}) {
  if (process.env.EMAIL_SENDING_ENABLED !== "true") {
    return {
      success: false,
      disabled: true,
      message: "Email sending is currently disabled.",
    };
  }

  if (!to || !subject || !message || !approvalId) {
    throw new Error(
      "Recipient, subject, message, and approval ID are required."
    );
  }

  const transport = resolveEmailTransport(process.env);
  if (!transport) {
    throw new Error(
      "Email configuration is missing. Set GMAIL_USER and GMAIL_APP_PASSWORD (or a verified RESEND_FROM_EMAIL and RESEND_API_KEY) in backend/.env."
    );
  }

  if (transport.provider === "gmail") {
    return sendViaGmail({
      to,
      subject,
      message,
      approvalId,
      gmailUser: transport.gmailUser,
      gmailAppPassword: transport.gmailAppPassword,
    });
  }

  return sendViaResend({
    to,
    subject,
    message,
    approvalId,
    resendKey: transport.resendKey,
    resendFrom: transport.resendFrom,
  });
}

module.exports = {
  sendOutreachEmail,
  resolveEmailTransport,
  isResendSandboxAddress,
};

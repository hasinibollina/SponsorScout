const { Resend } = require("resend");

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

async function sendOutreachEmail({
  to,
  subject,
  message,
  approvalId
}) {
  if (process.env.EMAIL_SENDING_ENABLED !== "true") {
    return {
      success: false,
      disabled: true,
      message: "Email sending is currently disabled."
    };
  }

  if (!resend || !process.env.RESEND_FROM_EMAIL) {
    throw new Error("Resend email configuration is missing.");
  }

  if (!to || !subject || !message || !approvalId) {
    throw new Error("Recipient, subject, message, and approval ID are required.");
  }

  const { data, error } = await resend.emails.send(
    {
      from: process.env.RESEND_FROM_EMAIL,
      to: [to],
      subject,
      text: message
    },
    {
      idempotencyKey: `outreach-approval/${approvalId}`
    }
  );

  if (error) {
    throw new Error(error.message || "Failed to send email.");
  }

  return {
    success: true,
    emailId: data.id
  };
}

module.exports = { sendOutreachEmail };
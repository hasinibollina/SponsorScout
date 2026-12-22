const { ImapFlow } = require("imapflow");
const { simpleParser } = require("mailparser");
const { analyzeWithGemini } = require("./geminiservice");

const TRACKED_OUTREACH_STATUSES = new Set([
  "contacted",
  "follow_up",
  "not_contacted",
  "shortlisted",
]);

function normalizeEmail(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase();
}

function normalizeSubject(subject) {
  return String(subject || "")
    .replace(/^(re|fwd|fw)\s*:\s*/gi, "")
    .trim()
    .toLowerCase();
}

/**
 * Strips quoted thread history (e.g. "On ... wrote:", "> quotes") so AI
 * classifies only the sponsor's new reply text.
 */
function stripQuotedReply(text) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  const clean = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (
      /^on .+ wrote:$/i.test(trimmed) ||
      /^-{3,}\s*original message\s*-{3,}$/i.test(trimmed) ||
      /^from:\s*.+@.+$/i.test(trimmed)
    ) {
      break;
    }
    if (trimmed.startsWith(">")) {
      continue;
    }
    clean.push(line);
  }

  return clean.join("\n").trim() || String(text || "").trim();
}

function inferReplyFallback(replyText) {
  const lower = String(replyText || "").toLowerCase();
  if (
    /\b(not interested|decline|declining|pass for now|no budget|unable to sponsor|cannot sponsor|unfortunately)\b/.test(
      lower
    )
  ) {
    return {
      status: "declined",
      summary: "Sponsor indicated they cannot sponsor at this time.",
    };
  }
  if (
    /\b(ready to sponsor|confirm sponsorship|confirmed|happy to sponsor|count us in|approved the sponsorship)\b/.test(
      lower
    )
  ) {
    return {
      status: "ready_to_sponsor",
      summary: "Sponsor confirmed readiness to sponsor the event.",
    };
  }
  if (
    /\b(interested|love to|sounds great|let's talk|schedule a call|schedule a meeting|set up a call|discuss further|send more details|happy to connect|yes)\b/.test(
      lower
    )
  ) {
    return {
      status: "interested",
      summary: "Sponsor expressed interest and wants to discuss further.",
    };
  }
  return {
    status: "follow_up",
    summary: "Sponsor replied; follow-up needed to confirm next steps.",
  };
}

async function classifySponsorReply({ companyName, stageLabel, replyText }) {
  const cleanReply = stripQuotedReply(replyText).slice(0, 2000);
  if (!cleanReply) {
    return {
      status: "follow_up",
      summary: `Empty reply received after ${stageLabel}.`,
    };
  }

  const prompt = `
You analyze incoming sponsor email replies for an event sponsorship platform.

Sponsor company: ${companyName}
Outreach stage sent before this reply: ${stageLabel}

Sponsor's reply:
"""
${cleanReply}
"""

Classify the sponsor's intent into ONE of these exact status values:
- "interested": sponsor wants to learn more, schedule a call/meeting, or discuss sponsoring
- "ready_to_sponsor": sponsor explicitly confirms they are sponsoring / committed a tier/support
- "declined": sponsor says not interested, no budget, unable to sponsor, or politely declines
- "follow_up": out-of-office auto-reply, asks to check back later, or ambiguous reply

Return ONLY valid JSON with no markdown fences:
{
  "status": "interested",
  "summary": "Brief 1-sentence summary of what the sponsor said (including any agreed tier/support or meeting readiness)"
}
`;

  try {
    const raw = await analyzeWithGemini(prompt);
    const cleaned = raw.replace(/```json/gi, "").replace(/```/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    const parsed = JSON.parse(
      start !== -1 && end > start ? cleaned.slice(start, end + 1) : cleaned
    );

    const validStatuses = new Set([
      "interested",
      "ready_to_sponsor",
      "declined",
      "follow_up",
    ]);

    if (parsed && validStatuses.has(parsed.status)) {
      return {
        status: parsed.status,
        summary:
          typeof parsed.summary === "string" && parsed.summary.trim()
            ? parsed.summary.trim()
            : `Sponsor replied (${parsed.status}) after ${stageLabel}.`,
      };
    }
  } catch (err) {
    console.warn(
      `Gemini reply classification fallback used for ${companyName}:`,
      err.message
    );
  }

  return inferReplyFallback(cleanReply);
}

function resolveStageLabel(sentEmailsBeforeReply, fallbackFollowupCount) {
  const count = Math.max(sentEmailsBeforeReply.length, 0);
  if (count >= 3 || fallbackFollowupCount >= 2) {
    return "Follow-up #2";
  }
  if (count === 2 || fallbackFollowupCount === 1) {
    return "Follow-up #1";
  }
  return "Initial Email";
}

function findMatchingSponsorForMessage(msg, sponsorContexts, gmailUser) {
  const fromEmail = normalizeEmail(msg.fromEmail);
  const subject = String(msg.subject || "");
  const normSubj = normalizeSubject(subject);
  const isSelfReply =
    Boolean(gmailUser) && fromEmail === normalizeEmail(gmailUser);

  // Skip original non-reply emails sent by the Gmail account itself
  if (isSelfReply && !/^re:/i.test(subject.trim()) && !msg.inReplyTo) {
    return null;
  }

  const msgTime = msg.date ? new Date(msg.date).getTime() : Date.now();

  for (const ctx of sponsorContexts) {
    if (msgTime < ctx.earliestSentMs - 60000) {
      continue;
    }

    const emailMatch =
      fromEmail && ctx.knownEmails.has(fromEmail);
    const subjectMatch =
      normSubj.length >= 6 &&
      ctx.sentSubjects.some(
        (s) => s.length >= 6 && (normSubj.includes(s) || s.includes(normSubj))
      );

    if (emailMatch && (!isSelfReply || subjectMatch || Boolean(msg.inReplyTo))) {
      return ctx;
    }

    if (subjectMatch && ctx.companyToken && normSubj.includes(ctx.companyToken)) {
      return ctx;
    }
  }

  return null;
}

async function fetchRecentInboxMessages(gmailUser, gmailAppPassword) {
  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: {
      user: gmailUser,
      pass: gmailAppPassword,
    },
    logger: false,
  });

  const messages = [];
  await client.connect();

  let lock;
  try {
    lock = await client.getMailboxLock("INBOX");
    const sinceDate = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const uids = await client.search({ since: sinceDate });
    const recentUids = uids.slice(-35);

    if (recentUids.length > 0) {
      for await (const msg of client.fetch(recentUids, { source: true })) {
        const parsed = await simpleParser(msg.source);
        const fromAddr =
          parsed.from?.value?.[0]?.address || "";
        messages.push({
          messageId: parsed.messageId || `uid-${msg.uid}`,
          inReplyTo: parsed.inReplyTo || null,
          fromEmail: normalizeEmail(fromAddr),
          subject: parsed.subject || "",
          date: parsed.date ? parsed.date.toISOString() : new Date().toISOString(),
          bodyText: parsed.text || "",
        });
      }
    }
  } finally {
    if (lock) lock.release();
    await client.logout().catch(() => {});
  }

  return messages;
}

async function syncSponsorRepliesFromInbox({ userClient, userId, isAdmin }) {
  const gmailUser = String(process.env.GMAIL_USER || "").trim();
  const gmailAppPassword = String(process.env.GMAIL_APP_PASSWORD || "")
    .replace(/\s+/g, "")
    .trim();

  if (!gmailUser || !gmailAppPassword) {
    return {
      success: true,
      syncedCount: 0,
      checkedEmails: 0,
      updatedSponsors: [],
      skippedReason: "Gmail IMAP credentials are not configured in backend/.env.",
    };
  }

  // Load sponsors accessible to this user that have been contacted or are awaiting reply
  let sponsorsQuery = userClient
    .from("sponsors")
    .select(
      "id, company_name, contact_email, status, assigned_employee_id, followup_count, initial_email_sent_at, last_contacted_at, responded_at, response_notes"
    )
    .not("assigned_employee_id", "is", null);

  if (!isAdmin) {
    sponsorsQuery = sponsorsQuery.eq("assigned_employee_id", userId);
  }

  const { data: sponsorRows, error: sponsorErr } = await sponsorsQuery;
  if (sponsorErr) {
    throw new Error(sponsorErr.message);
  }

  const candidates = (sponsorRows || []).filter((s) =>
    TRACKED_OUTREACH_STATUSES.has(s.status)
  );

  if (candidates.length === 0) {
    return {
      success: true,
      syncedCount: 0,
      checkedEmails: 0,
      updatedSponsors: [],
    };
  }

  const candidateIds = candidates.map((c) => c.id);
  const [{ data: emailRows }, { data: approvalRows }] = await Promise.all([
    userClient
      .from("email_history")
      .select("id, sponsor_id, recipient_email, subject, message, direction, sent_at")
      .in("sponsor_id", candidateIds)
      .order("sent_at", { ascending: true }),
    userClient
      .from("approval_requests")
      .select("id, sponsor_id, recipient_email, subject, status, reviewed_at, created_at")
      .in("sponsor_id", candidateIds)
      .eq("status", "approved"),
  ]);

  const sponsorContexts = [];
  for (const sp of candidates) {
    const sentHistory = (emailRows || []).filter(
      (e) => e.sponsor_id === sp.id && e.direction === "sent"
    );
    const receivedHistory = (emailRows || []).filter(
      (e) => e.sponsor_id === sp.id && e.direction === "received"
    );
    const approvedHistory = (approvalRows || []).filter(
      (a) => a.sponsor_id === sp.id
    );

    const earliestTimestamp = [
      sp.initial_email_sent_at,
      sp.last_contacted_at,
      ...sentHistory.map((e) => e.sent_at),
      ...approvedHistory.map((a) => a.reviewed_at || a.created_at),
    ]
      .filter(Boolean)
      .map((ts) => new Date(ts).getTime())
      .filter((n) => Number.isFinite(n));

    if (earliestTimestamp.length === 0) {
      continue;
    }

    const knownEmails = new Set(
      [
        sp.contact_email,
        ...sentHistory.map((e) => e.recipient_email),
        ...approvedHistory.map((a) => a.recipient_email),
      ]
        .map(normalizeEmail)
        .filter(Boolean)
    );

    const sentSubjects = [
      ...new Set(
        [
          ...sentHistory.map((e) => normalizeSubject(e.subject)),
          ...approvedHistory.map((a) => normalizeSubject(a.subject)),
        ].filter(Boolean)
      ),
    ];

    const recordedMarkers = new Set(
      receivedHistory.map((r) => `${new Date(r.sent_at).toISOString().slice(0, 16)}:${normalizeSubject(r.subject)}`)
    );

    const recordedMessageTexts = new Set(
      receivedHistory.map((r) => String(r.message || "").trim())
    );

    const companyToken = String(sp.company_name || "")
      .trim()
      .toLowerCase()
      .split(/\s+/)[0] || "";

    sponsorContexts.push({
      sponsor: sp,
      sentHistory,
      earliestSentMs: Math.min(...earliestTimestamp),
      knownEmails,
      sentSubjects,
      recordedMarkers,
      recordedMessageTexts,
      companyToken: companyToken.length >= 3 ? companyToken : "",
    });
  }

  if (sponsorContexts.length === 0) {
    return {
      success: true,
      syncedCount: 0,
      checkedEmails: 0,
      updatedSponsors: [],
    };
  }

  const inboxMessages = await fetchRecentInboxMessages(gmailUser, gmailAppPassword);
  const updatedSponsors = [];

  for (const msg of inboxMessages) {
    const matched = findMatchingSponsorForMessage(msg, sponsorContexts, gmailUser);
    if (!matched) continue;

    const cleanReply = stripQuotedReply(msg.bodyText);
    if (!cleanReply) continue;

    const msgTimeMs = new Date(msg.date).getTime();
    const dedupKey = `${new Date(msg.date).toISOString().slice(0, 16)}:${normalizeSubject(msg.subject)}`;
    if (
      matched.recordedMarkers.has(dedupKey) ||
      Array.from(matched.recordedMessageTexts).some((txt) =>
        txt.includes(msg.messageId)
      )
    ) {
      continue;
    }

    const sentBeforeReply = matched.sentHistory.filter(
      (e) => new Date(e.sent_at).getTime() <= msgTimeMs + 60000
    );
    const stageLabel = resolveStageLabel(
      sentBeforeReply,
      Number(matched.sponsor.followup_count ?? 0)
    );

    const classification = await classifySponsorReply({
      companyName: matched.sponsor.company_name,
      stageLabel,
      replyText: cleanReply,
    });

    const structuredNotes = `Auto-detected reply after ${stageLabel}: ${classification.summary} [Ref: ${msg.messageId}]`;

    const { error: rpcError } = await userClient.rpc("record_sponsor_response", {
      p_sponsor_id: matched.sponsor.id,
      p_response_status: classification.status,
      p_response_notes: structuredNotes,
    });

    if (rpcError) {
      await userClient
        .from("sponsors")
        .update({
          status:
            classification.status === "ready_to_sponsor"
              ? "ready_to_sponsor"
              : classification.status,
          response_notes: structuredNotes,
          responded_at: msg.date,
        })
        .eq("id", matched.sponsor.id);
    }

    if (
      ["interested", "ready_to_sponsor", "declined"].includes(
        classification.status
      )
    ) {
      await userClient
        .from("sponsors")
        .update({ next_followup_at: null })
        .eq("id", matched.sponsor.id);
    }

    matched.recordedMarkers.add(dedupKey);
    matched.recordedMessageTexts.add(structuredNotes);

    updatedSponsors.push({
      sponsorId: matched.sponsor.id,
      companyName: matched.sponsor.company_name,
      status: classification.status,
      stageLabel,
      summary: classification.summary,
      repliedAt: msg.date,
    });
  }

  return {
    success: true,
    syncedCount: updatedSponsors.length,
    checkedEmails: inboxMessages.length,
    updatedSponsors,
  };
}

module.exports = {
  syncSponsorRepliesFromInbox,
  stripQuotedReply,
  inferReplyFallback,
  resolveStageLabel,
  findMatchingSponsorForMessage,
};

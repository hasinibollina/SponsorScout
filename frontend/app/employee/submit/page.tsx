
"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import NotificationsBell from "../../../components/NotificationsBell";
import ScheduleMeetingModal from "../../../components/ScheduleMeetingModal";
import { API_URL } from "../../../lib/api";
import { CalendarSponsor } from "../../../lib/calendar";
import { syncUpcomingMeetingReminders } from "../../../lib/notifications";
import {
  DailyOutreachStats,
  fetchDailyOutreachStats,
} from "../../../lib/outreachStats";
import {
  extractOutreachStageLabel,
  syncSponsorRepliesFromBackend,
} from "../../../lib/replySync";
import { supabase } from "../../../lib/supabase";

const SUPPORT_PLACEHOLDER_EMAIL_RE =
  /^(support|help|care|customercare|orders?|billing|refunds?|noreply|no-reply)@/i;

function isSupportPlaceholderEmail(email?: unknown): boolean {
  return (
    typeof email === "string" &&
    SUPPORT_PLACEHOLDER_EMAIL_RE.test(email.trim())
  );
}

type Sponsor = {
  id: string;
  company_name: string;
  contact_name: string | null;
  contact_email: string | null;
  category: string | null;
  website: string | null;
  status: string;
  followup_count?: number | null;
  initial_email_sent_at?: string | null;
  response_notes?: string | null;
  responded_at?: string | null;
  unverified_flags?: string[] | null;
};

type Request = {
  id: string;
  sponsor_id: string;
  action_type: string;
  subject: string;
  message?: string | null;
  recipient_email: string;
  status: string;
  followup_number?: number | null;
  created_at: string;
};

type DailyStats = DailyOutreachStats;

type ResearchSource = {
  title?: string;
  url?: string;
};

type SavedEventDetails = {
  eventName?: string;
  description?: string;
  eventDescription?: string;
  category?: string;
  location?: string;
  eventLocation?: string;
  audienceType?: string;
  audienceSize?: string | number;
  sponsorshipNeeds?: string[] | string;
  budget?: string | number;
};

export default function EmployeeSubmitPage() {
  const router = useRouter();

  const [userId, setUserId] = useState("");
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [selectedSponsor, setSelectedSponsor] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPosition, setContactPosition] = useState("");
  const [companyCategory, setCompanyCategory] = useState("");
  const [companyWebsite, setCompanyWebsite] = useState("");
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");

  const [eventName, setEventName] = useState("");
  const [eventDescription, setEventDescription] = useState("");
  const [eventCategory, setEventCategory] = useState("");
  const [eventLocation, setEventLocation] = useState("");
  const [audienceType, setAudienceType] = useState("");
  const [audienceSize, setAudienceSize] = useState("");
  const [sponsorshipNeeds, setSponsorshipNeeds] = useState("");
  const [budget, setBudget] = useState("");

  const [researchSources, setResearchSources] =
    useState<ResearchSource[]>([]);
  const [verifiedFactsUsed, setVerifiedFactsUsed] = useState<string[]>([]);
  const [unverifiedFlags, setUnverifiedFlags] = useState<string[]>([]);
  const [verificationStatus, setVerificationStatus] = useState("");
  const [dailyStats, setDailyStats] = useState<DailyStats>({
    sent_today: 0,
    daily_min_target: 20,
    daily_max_limit: 40,
    remaining_today: 40,
  });

  const [responseStatus, setResponseStatus] = useState("not_contacted");
  const [responseNotes, setResponseNotes] = useState("");
  const [savingResponse, setSavingResponse] = useState(false);
  const [syncingReplies, setSyncingReplies] = useState(false);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const hasAutoSyncedRef = useRef(false);

  const [loading, setLoading] = useState(true);
  const [lookingUpContact, setLookingUpContact] = useState(false);
  const [contactStatus, setContactStatus] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  function applySavedEventDetails(details: SavedEventDetails) {
    setEventName((prev) => prev || details.eventName || "");
    setEventDescription(
      (prev) => prev || details.description || details.eventDescription || ""
    );
    setEventCategory((prev) => prev || details.category || "");
    setEventLocation(
      (prev) => prev || details.location || details.eventLocation || ""
    );
    setAudienceType((prev) => prev || details.audienceType || "");
    setAudienceSize((prev) =>
      prev ||
      (details.audienceSize !== undefined ? String(details.audienceSize) : "")
    );
    setSponsorshipNeeds((prev) =>
      prev ||
      (Array.isArray(details.sponsorshipNeeds)
        ? details.sponsorshipNeeds.join(", ")
        : details.sponsorshipNeeds || "")
    );
    setBudget((prev) =>
      prev || (details.budget !== undefined ? String(details.budget) : "")
    );
  }

  // Load the event details saved on the Discover page.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const savedDetails =
          sessionStorage.getItem("eventDetails") ||
          localStorage.getItem("eventDetails");

        if (!savedDetails) {
          return;
        }

        const details: SavedEventDetails = JSON.parse(savedDetails);
        applySavedEventDetails(details);
      } catch (err) {
        console.error("Could not load saved event details:", err);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  function getCachedDiscoveryContact(companyName: string) {
    try {
      const raw =
        sessionStorage.getItem("sponsors") || localStorage.getItem("sponsors");
      if (!raw) return null;
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) return null;
      return (
        list.find(
          (item) =>
            typeof item?.companyName === "string" &&
            item.companyName.trim().toLowerCase() ===
              companyName.trim().toLowerCase()
        ) || null
      );
    } catch {
      return null;
    }
  }

  async function lookupAndPrefillContact(
    sponsor: Sponsor,
    activeUserId: string,
    forceRefresh = false
  ) {
    setLookingUpContact(true);
    setContactStatus("Searching Hunter for contact details...");

    try {
      const response = await fetch(`${API_URL}/api/contacts/lookup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName: sponsor.company_name,
          website: sponsor.website || null,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success || !data.contact) {
        const usableSavedEmail =
          sponsor.contact_email && !isSupportPlaceholderEmail(sponsor.contact_email);
        if (!usableSavedEmail && isSupportPlaceholderEmail(sponsor.contact_email)) {
          setRecipient("");
        }
        setContactStatus(
          usableSavedEmail
            ? "Using saved sponsor contact details."
            : "No sponsorship contact email found automatically. Enter a verified email below."
        );
        return null;
      }

      const found = data.contact as {
        contactName?: string | null;
        contactEmail?: string | null;
        contactPosition?: string | null;
        verificationStatus?: string | null;
        website?: string | null;
        contactMatchType?: string | null;
        contactProvider?: string | null;
      };

      const fallbackEmail =
        sponsor.contact_email && !isSupportPlaceholderEmail(sponsor.contact_email)
          ? sponsor.contact_email
          : "";
      const nextName =
        (forceRefresh ? found.contactName : sponsor.contact_name || found.contactName) ||
        "";
      const nextEmail =
        (forceRefresh ? found.contactEmail : fallbackEmail || found.contactEmail) ||
        "";
      const nextWebsite = sponsor.website || found.website || "";

      setContactName(nextName);
      setRecipient(nextEmail);
      setContactPosition(found.contactPosition || "");
      setVerificationStatus(found.verificationStatus || "");
      if (nextWebsite) setCompanyWebsite(nextWebsite);

      if (
        activeUserId &&
        (nextEmail !== (sponsor.contact_email || "") ||
          nextName !== (sponsor.contact_name || "") ||
          nextWebsite !== (sponsor.website || ""))
      ) {
        await supabase
          .from("sponsors")
          .update({
            contact_name: nextName || null,
            contact_email: nextEmail || null,
            website: nextWebsite || null,
          })
          .eq("id", sponsor.id)
          .eq("assigned_employee_id", activeUserId);

        setSponsors((prev) =>
          prev.map((item) =>
            item.id === sponsor.id
              ? {
                  ...item,
                  contact_name: nextName || null,
                  contact_email: nextEmail || null,
                  website: nextWebsite || null,
                }
              : item
          )
        );
      }

      setContactStatus(
        nextEmail
          ? `Contact prefilled via ${found.contactProvider || "Hunter"}: ${nextEmail} (${found.contactMatchType || "Verified match"}).`
          : "No email found via Hunter or Tavily."
      );

      return {
        contactName: nextName,
        contactEmail: nextEmail,
        contactPosition: found.contactPosition || "",
        verificationStatus: found.verificationStatus || "",
        website: nextWebsite,
      };
    } catch {
      setContactStatus(
        sponsor.contact_email
          ? "Using saved sponsor contact details."
          : "Hunter lookup could not complete right now."
      );
      return null;
    } finally {
      setLookingUpContact(false);
    }
  }

  async function applySponsorSelection(
    sponsor: Sponsor,
    activeUserId: string,
    allRequests: Request[] = requests,
    fallbackDiscoveryContact: Record<string, unknown> | null = null,
    fallbackEventName = ""
  ) {
    setSelectedSponsor(sponsor.id);
    setMessage("");
    setGenerateError("");
    setResearchSources([]);
    setVerifiedFactsUsed([]);
    setContactStatus("");
    setResponseStatus(sponsor.status || "not_contacted");
    setResponseNotes(sponsor.response_notes || "");

    const cached =
      getCachedDiscoveryContact(sponsor.company_name) ||
      fallbackDiscoveryContact;

    const cleanSponsorEmail = !isSupportPlaceholderEmail(sponsor.contact_email)
      ? sponsor.contact_email || ""
      : "";
    const cleanCachedEmail = !isSupportPlaceholderEmail(cached?.contactEmail)
      ? (cached?.contactEmail as string) || ""
      : "";

    const initialName = sponsor.contact_name || (cached?.contactName as string) || "";
    const initialEmail = cleanSponsorEmail || cleanCachedEmail || "";
    const initialPosition = (cached?.contactPosition as string) || "";
    const initialVerification = (cached?.verificationStatus as string) || "";
    const initialWebsite = sponsor.website || (cached?.website as string) || "";
    const initialCategory = sponsor.category || (cached?.industry as string) || "";
    const initialFlags: string[] = [];

    setContactName(initialName);
    setRecipient(initialEmail);
    setContactPosition(initialPosition);
    setVerificationStatus(initialVerification);
    setCompanyCategory(initialCategory);
    setCompanyWebsite(initialWebsite);
    setUnverifiedFlags(initialFlags);

    const savedDetailsRaw =
      sessionStorage.getItem("eventDetails") ||
      localStorage.getItem("eventDetails");
    let loadedEventName = eventName || fallbackEventName;
    if (!loadedEventName && savedDetailsRaw) {
      try {
        loadedEventName = JSON.parse(savedDetailsRaw).eventName || "";
      } catch {
        loadedEventName = "";
      }
    }

    const approvedInitialCount = allRequests.filter(
      (req) =>
        req.sponsor_id === sponsor.id &&
        req.action_type === "initial_email" &&
        req.status === "approved"
    ).length;
    const approvedFollowUpCount = allRequests.filter(
      (req) =>
        req.sponsor_id === sponsor.id &&
        req.action_type.startsWith("follow_up") &&
        req.status === "approved"
    ).length;

    const initialSent =
      Boolean(sponsor.initial_email_sent_at) || approvedInitialCount > 0;
    const followupsUsed = Math.max(
      sponsor.followup_count ?? 0,
      approvedFollowUpCount
    );

    const baseSubject = loadedEventName
      ? `Sponsorship Opportunity: ${loadedEventName} x ${sponsor.company_name}`
      : `Sponsorship Opportunity with ${sponsor.company_name}`;

    setSubject(
      initialSent
        ? `Follow-up ${Math.min(followupsUsed + 1, 2)}: ${baseSubject}`
        : baseSubject
    );

    if (!initialEmail) {
      await lookupAndPrefillContact(
        {
          ...sponsor,
          contact_name: initialName || null,
          contact_email: initialEmail || null,
          website: initialWebsite || null,
        },
        activeUserId
      );
    } else {
      setContactStatus("Contact details prefilled automatically.");
    }
  }

  async function loadData() {
    setLoading(true);
    setError("");

    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      router.replace("/login");
      return;
    }

    const user = authData.user;
    setUserId(user.id);

    const { data: sponsorData, error: sponsorError } =
      await supabase
        .from("sponsors")
        .select("*")
        .eq("assigned_employee_id", user.id)
        .order("company_name");

    if (sponsorError) {
      setError(sponsorError.message);
      setLoading(false);
      return;
    }

    const loadedSponsors = (sponsorData || []) as Sponsor[];
    setSponsors(loadedSponsors);

    const { data: requestData, error: requestError } =
      await supabase
        .from("approval_requests")
        .select("*")
        .eq("requested_by", user.id)
        .order("created_at", { ascending: false });

    const loadedRequests = (requestData || []) as Request[];
    if (requestError) {
      setError(requestError.message);
    } else {
      setRequests(loadedRequests);
    }

    const nextStats = await fetchDailyOutreachStats();
    setDailyStats(nextStats);

    const { data: discoveryRows } = await supabase
      .from("discovery_searches")
      .select("id, event_details, sponsor_results, created_at")
      .eq("employee_id", user.id)
      .order("created_at", { ascending: false })
      .limit(15);

    const requestedSponsorId = new URLSearchParams(window.location.search).get(
      "sponsorId"
    );
    const initialSponsor =
      loadedSponsors.find((item) => item.id === requestedSponsorId) ||
      (loadedSponsors.length === 1 ? loadedSponsors[0] : null);

    let matchedDiscoveryContact: Record<string, unknown> | null = null;
    let matchedEventDetails: SavedEventDetails | null = null;

    if (Array.isArray(discoveryRows) && discoveryRows.length > 0) {
      if (initialSponsor) {
        const targetName = initialSponsor.company_name.trim().toLowerCase();
        for (const row of discoveryRows) {
          const list = Array.isArray(row.sponsor_results)
            ? (row.sponsor_results as Array<Record<string, unknown>>)
            : [];
          const hit = list.find(
            (item) =>
              typeof item?.companyName === "string" &&
              item.companyName.trim().toLowerCase() === targetName
          );
          if (hit) {
            matchedDiscoveryContact = hit;
            if (row.event_details && typeof row.event_details === "object") {
              matchedEventDetails = row.event_details as SavedEventDetails;
            }
            break;
          }
        }
      }

      if (!matchedEventDetails && discoveryRows[0]?.event_details) {
        matchedEventDetails = discoveryRows[0]
          .event_details as SavedEventDetails;
      }

      if (matchedEventDetails) {
        applySavedEventDetails(matchedEventDetails);
      }
    }

    setLoading(false);

    if (initialSponsor) {
      await applySponsorSelection(
        initialSponsor,
        user.id,
        loadedRequests,
        matchedDiscoveryContact,
        matchedEventDetails?.eventName || ""
      );
    }

    if (!hasAutoSyncedRef.current && loadedSponsors.length > 0) {
      hasAutoSyncedRef.current = true;
      void handleReplySync(true);
    }
  }

  async function handleReplySync(silent = false) {
    setSyncingReplies(true);
    const syncRes = await syncSponsorRepliesFromBackend();
    setSyncingReplies(false);

    if (syncRes && syncRes.updatedSponsors.length > 0) {
      await syncUpcomingMeetingReminders();
      const summaryText = syncRes.updatedSponsors
        .map(
          (u) =>
            `${u.companyName} → ${u.status.replaceAll("_", " ")} (after ${u.stageLabel})`
        )
        .join(" · ");
      setSuccess(`Auto-synced email replies: ${summaryText}`);
      await loadData();

      const interestedMatch = syncRes.updatedSponsors.find(
        (u) => u.status === "interested"
      );
      if (interestedMatch) {
        setSelectedSponsor(interestedMatch.sponsorId);
        setScheduleModalOpen(true);
      }
    } else if (!silent && syncRes) {
      setSuccess(
        `Checked ${syncRes.checkedEmails} recent inbox emails — no new sponsor replies yet.`
      );
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSponsorChange(sponsorId: string) {
    const sponsor = sponsors.find(
      (item) => item.id === sponsorId
    );

    if (sponsor) {
      void applySponsorSelection(sponsor, userId, requests);
    } else {
      setSelectedSponsor("");
      setContactName("");
      setContactPosition("");
      setCompanyCategory("");
      setCompanyWebsite("");
      setVerificationStatus("");
      setRecipient("");
      setSubject("");
      setMessage("");
      setResearchSources([]);
      setVerifiedFactsUsed([]);
      setUnverifiedFlags([]);
      setContactStatus("");
    }
  }

  const activeSponsor = sponsors.find((item) => item.id === selectedSponsor) || null;
  const sponsorOutreachRequests = requests.filter(
    (req) =>
      req.sponsor_id === selectedSponsor &&
      req.action_type !== "sponsor_claim"
  );
  const hasPendingOutreach = sponsorOutreachRequests.some(
    (req) => req.status === "pending"
  );
  const initialEmailSent = Boolean(
    activeSponsor?.initial_email_sent_at ||
      sponsorOutreachRequests.some(
        (req) =>
          req.action_type === "initial_email" && req.status === "approved"
      )
  );
  const followUpsUsed = Math.max(
    activeSponsor?.followup_count ?? 0,
    sponsorOutreachRequests.filter(
      (req) =>
        req.action_type.startsWith("follow_up") && req.status === "approved"
    ).length
  );
  const maxFollowUpsReached = initialEmailSent && followUpsUsed >= 2;
  const isSponsorDeclined = activeSponsor?.status === "declined";
  const currentActionType = initialEmailSent ? "follow_up" : "initial_email";
  const nextFollowUpNumber = initialEmailSent ? followUpsUsed + 1 : 0;
  const lastApprovedOutreach = sponsorOutreachRequests.find(
    (req) => req.status === "approved"
  );

  async function generateEmail() {
    setError("");
    setGenerateError("");
    setSuccess("");
    setResearchSources([]);

    const sponsor = sponsors.find(
      (item) => item.id === selectedSponsor
    );

    if (!sponsor) {
      const msg = "Please select an assigned sponsor first.";
      setError(msg);
      setGenerateError(msg);
      return;
    }

    if (hasPendingOutreach) {
      const msg =
        "An outreach draft for this sponsor is already pending Admin approval.";
      setError(msg);
      setGenerateError(msg);
      return;
    }

    if (maxFollowUpsReached) {
      const msg =
        "Maximum of 2 follow-ups has already been reached for this sponsor.";
      setError(msg);
      setGenerateError(msg);
      return;
    }

    if (isSponsorDeclined) {
      const msg =
        "This sponsor has declined. No further follow-ups can be sent.";
      setError(msg);
      setGenerateError(msg);
      return;
    }

    if (!eventName.trim() || !eventDescription.trim()) {
      const msg =
        "Please enter Event name and Describe your event above before generating the email.";
      setError(msg);
      setGenerateError(msg);
      return;
    }

    setGenerating(true);

    try {
      let activeContactName = contactName.trim() || sponsor.contact_name || "";
      const savedSponsorEmail = !isSupportPlaceholderEmail(sponsor.contact_email)
        ? sponsor.contact_email || ""
        : "";
      let activeRecipient =
        (!isSupportPlaceholderEmail(recipient.trim()) ? recipient.trim() : "") ||
        savedSponsorEmail ||
        "";
      let activePosition = contactPosition.trim();
      let activeWebsite = companyWebsite.trim() || sponsor.website || "";
      let activeVerification = verificationStatus.trim();

      if (!activeRecipient || !activeContactName) {
        const lookedUp = await lookupAndPrefillContact(sponsor, userId);
        if (lookedUp) {
          activeContactName = activeContactName || lookedUp.contactName;
          activeRecipient = activeRecipient || lookedUp.contactEmail;
          activePosition = activePosition || lookedUp.contactPosition;
          activeVerification =
            activeVerification || lookedUp.verificationStatus;
          activeWebsite = activeWebsite || lookedUp.website;
        }
      }

      const needs = sponsorshipNeeds
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);

      const response = await fetch(
        `${API_URL}/api/outreach/generate`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            companyName: sponsor.company_name,
            companyCategory: companyCategory || sponsor.category,
            companyWebsite: activeWebsite || null,
            contactName: activeContactName || null,
            contactPosition: activePosition || null,
            contactEmail: activeRecipient || null,
            verificationStatus: activeVerification || null,
            actionType: currentActionType,
            followUpNumber: nextFollowUpNumber,
            previousSubject: lastApprovedOutreach?.subject || null,
            previousMessage: lastApprovedOutreach?.message || null,

            eventName,
            eventDescription,
            eventCategory,
            eventLocation,
            audienceType,
            audienceSize,
            sponsorshipNeeds: needs,
            budget,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Email generation failed."
        );
      }

      if (data.contact) {
        if (!activeContactName && data.contact.contactName) {
          setContactName(data.contact.contactName);
        }
        if (!activeRecipient && data.contact.contactEmail) {
          setRecipient(data.contact.contactEmail);
        }
        if (!activePosition && data.contact.contactPosition) {
          setContactPosition(data.contact.contactPosition);
        }
        if (!activeVerification && data.contact.verificationStatus) {
          setVerificationStatus(data.contact.verificationStatus);
        }
        if (!activeWebsite && data.contact.website) {
          setCompanyWebsite(data.contact.website);
        }
      }

      setMessage(data.message || "");
      setResearchSources(data.research || []);
      setVerifiedFactsUsed(
        Array.isArray(data.verifiedFactsUsed) ? data.verifiedFactsUsed : []
      );
      setUnverifiedFlags(
        Array.isArray(data.unverifiedFlags) ? data.unverifiedFlags : []
      );

      setSuccess(
        currentActionType === "follow_up"
          ? `Follow-up #${nextFollowUpNumber} of 2 generated using prefilled details! Review any verification flags before submitting for Admin approval.`
          : "AI email generated using prefilled sponsor contact details! Review any verification flags before submitting for Admin approval."
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Something went wrong while generating the email.";
      setError(msg);
      setGenerateError(msg);
    } finally {
      setGenerating(false);
    }
  }

  async function submitDraft(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (
      !selectedSponsor ||
      !recipient.trim() ||
      !subject.trim() ||
      !message.trim()
    ) {
      setError("Please complete all required fields.");
      return;
    }

    if (hasPendingOutreach) {
      setError(
        "There is already an outreach draft pending Admin approval for this sponsor."
      );
      return;
    }

    if (maxFollowUpsReached) {
      setError(
        "Maximum of 2 follow-ups has already been reached for this sponsor."
      );
      return;
    }

    if (isSponsorDeclined) {
      setError("Cannot submit outreach for a declined sponsor.");
      return;
    }

    setSubmitting(true);

    let insertResult = await supabase
      .from("approval_requests")
      .insert({
        sponsor_id: selectedSponsor,
        requested_by: userId,
        action_type: currentActionType,
        followup_number:
          currentActionType === "follow_up" ? nextFollowUpNumber : null,
        unverified_flags: unverifiedFlags,
        recipient_email: recipient.trim(),
        subject: subject.trim(),
        message: message.trim(),
        status: "pending",
      });

    if (
      insertResult.error &&
      (insertResult.error.code === "PGRST204" ||
        insertResult.error.message.includes("followup_number") ||
        insertResult.error.message.includes("unverified_flags"))
    ) {
      insertResult = await supabase
        .from("approval_requests")
        .insert({
          sponsor_id: selectedSponsor,
          requested_by: userId,
          action_type: currentActionType,
          recipient_email: recipient.trim(),
          subject: subject.trim(),
          message: message.trim(),
          status: "pending",
        });
    }

    if (insertResult.error) {
      setError(insertResult.error.message);
      setSubmitting(false);
      return;
    }

    setSuccess(
      currentActionType === "follow_up"
        ? `Follow-up #${nextFollowUpNumber} draft submitted to Admin for approval.`
        : "Your initial outreach draft has been submitted to Admin for approval."
    );

    setSelectedSponsor("");
    setContactName("");
    setContactPosition("");
    setCompanyCategory("");
    setCompanyWebsite("");
    setVerificationStatus("");
    setRecipient("");
    setSubject("");
    setMessage("");
    setResearchSources([]);
    setVerifiedFactsUsed([]);
    setUnverifiedFlags([]);
    setContactStatus("");

    await loadData();
    setSubmitting(false);
  }

  async function saveSelectedSponsorResponse() {
    if (!selectedSponsor) return;
    setError("");
    setSuccess("");
    setSavingResponse(true);

    const { error: rpcError } = await supabase.rpc("record_sponsor_response", {
      p_sponsor_id: selectedSponsor,
      p_response_status: responseStatus,
      p_response_notes: responseNotes.trim() || null,
    });

    if (rpcError) {
      const { error: fallbackError } = await supabase
        .from("sponsors")
        .update({
          status:
            responseStatus === "ready_to_sponsor"
              ? "interested"
              : responseStatus,
        })
        .eq("id", selectedSponsor)
        .eq("assigned_employee_id", userId);

      if (fallbackError) {
        setError(fallbackError.message);
      } else {
        if (["interested", "ready_to_sponsor", "declined"].includes(responseStatus)) {
          await supabase
            .from("sponsors")
            .update({ next_followup_at: null })
            .eq("id", selectedSponsor)
            .eq("assigned_employee_id", userId);
        }
        await syncUpcomingMeetingReminders();
        setSuccess("Sponsor response status updated.");
        await loadData();
      }
    } else {
      if (["interested", "ready_to_sponsor", "declined"].includes(responseStatus)) {
        await supabase
          .from("sponsors")
          .update({ next_followup_at: null })
          .eq("id", selectedSponsor)
          .eq("assigned_employee_id", userId);
      }
      await syncUpcomingMeetingReminders();
      setSuccess("Sponsor response saved to database.");
      await loadData();
    }

    setSavingResponse(false);
  }

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const pageStyle =
    "rounded-lg border border-white/10 bg-[#181818] p-5";

  if (loading) {
    return (
      <main className="min-h-screen bg-[#111] p-10 text-white">
        Loading employee workspace...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#111] px-5 py-10 text-white md:px-12">
      <div className="mx-auto max-w-5xl">
        <header className="mb-10 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-widest text-[#D65A50]">
              EMPLOYEE WORKSPACE
            </p>
            <h1 className="mt-2 text-3xl font-bold">
              Sponsor Outreach
            </h1>
            <p className="mt-2 text-sm text-white/50">
              Research sponsors and generate personalized outreach drafts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/employee/sponsors"
              className="rounded-md border border-white/20 px-4 py-2 text-sm hover:border-[#B7352D]"
            >
              ← My Sponsors
            </Link>

            <Link
              href="/dashboard"
              className="rounded-md border border-white/20 px-4 py-2 text-sm hover:border-[#B7352D]"
            >
              Dashboard
            </Link>

            <button
              type="button"
              disabled={syncingReplies}
              onClick={() => void handleReplySync(false)}
              className="rounded-md border border-emerald-500/40 px-4 py-2 text-sm text-emerald-300 hover:bg-emerald-500/15 disabled:opacity-50"
            >
              {syncingReplies ? "Checking Replies..." : "↻ Sync Email Replies"}
            </button>

            <NotificationsBell />

            <button
              onClick={logout}
              className="rounded-md border border-white/20 px-4 py-2 text-sm hover:border-[#B7352D]"
            >
              Log out
            </button>
          </div>
        </header>

        {error && (
          <p className="mb-5 rounded-md border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </p>
        )}

        {success && (
          <p className="mb-5 rounded-md border border-green-500/30 bg-green-500/10 p-4 text-sm text-green-300">
            {success}
          </p>
        )}

        <div className="mb-6 rounded-lg border border-white/10 bg-[#181818] p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-white/50">
              DAILY OUTGOING EMAIL CAPACITY
            </p>
            <p className="mt-1 text-sm text-white">
              Sent today:{" "}
              <span className="font-semibold text-[#D65A50]">
                {dailyStats.sent_today} / {dailyStats.daily_max_limit}
              </span>{" "}
              <span className="text-xs text-white/50">
                (Expected volume: {dailyStats.daily_min_target}–
                {dailyStats.daily_max_limit}/day)
              </span>
            </p>
          </div>
          <span className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/70">
            {dailyStats.remaining_today} remaining today
          </span>
        </div>

        <section className={`${pageStyle} mb-8`}>
          <h2 className="mb-5 text-xl font-semibold">
            Create outreach draft
          </h2>

          {sponsors.length === 0 ? (
            <p className="text-sm leading-7 text-white/60">
              No sponsors have been assigned to you yet.
            </p>
          ) : (
            <form onSubmit={submitDraft} className="space-y-5">
              <div>
                <label className="mb-2 block text-sm text-white/70">
                  Assigned sponsor
                </label>

                <select
                  value={selectedSponsor}
                  onChange={(event) =>
                    handleSponsorChange(event.target.value)
                  }
                  required
                  className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                >
                  <option value="">Choose a sponsor</option>

                  {sponsors.map((sponsor) => (
                    <option key={sponsor.id} value={sponsor.id}>
                      {sponsor.company_name}
                    </option>
                  ))}
                </select>
              </div>

              {selectedSponsor && activeSponsor && (
                <div className="rounded-md border border-white/10 bg-[#111] p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                    <div>
                      <p className="text-xs font-semibold text-[#D65A50]">
                        OUTREACH SEQUENCE &amp; LIMITS
                      </p>
                      <p className="mt-1 text-sm text-white">
                        Stage:{" "}
                        <span className="font-semibold">
                          {maxFollowUpsReached
                            ? "Maximum Follow-ups Reached (2/2)"
                            : currentActionType === "follow_up"
                            ? `Follow-up #${nextFollowUpNumber} of 2`
                            : "Initial Outreach Email"}
                        </span>{" "}
                        · Follow-ups used: {followUpsUsed} / 2 · Status:{" "}
                        <span className="capitalize">
                          {activeSponsor.status.replaceAll("_", " ")}
                        </span>
                      </p>
                    </div>
                  </div>

                  {hasPendingOutreach && (
                    <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                      An outreach email for {activeSponsor.company_name} is
                      already pending Admin approval. Wait for review before
                      creating another draft.
                    </p>
                  )}

                  {maxFollowUpsReached && (
                    <p className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                      You have already sent the maximum of 2 follow-ups for{" "}
                      {activeSponsor.company_name}.
                    </p>
                  )}

                  {isSponsorDeclined && (
                    <p className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                      This sponsor is marked as declined. Follow-ups are disabled.
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">
                      Prefilled Sponsor &amp; Contact Details
                    </h3>

                    <button
                      type="button"
                      disabled={lookingUpContact || generating}
                      onClick={() => {
                        void lookupAndPrefillContact(activeSponsor, userId, true);
                      }}
                      className="rounded-md border border-[#B7352D]/60 px-3 py-1.5 text-xs font-medium text-[#D65A50] hover:bg-[#B7352D]/15 disabled:opacity-50"
                    >
                      {lookingUpContact
                        ? "Searching Hunter..."
                        : "Refresh Contact via Hunter"}
                    </button>
                  </div>

                  {contactStatus && (
                    <p className="mt-2 text-xs text-white/60">{contactStatus}</p>
                  )}

                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs text-white/55">
                        Contact person
                      </label>
                      <input
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        placeholder="Auto-filled from Hunter / Sponsor"
                        className="w-full rounded-md border border-white/15 bg-[#181818] p-2.5 text-sm text-white"
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs text-white/55">
                        Role / Position
                      </label>
                      <input
                        value={contactPosition}
                        onChange={(e) => setContactPosition(e.target.value)}
                        placeholder="e.g. Head of Partnerships"
                        className="w-full rounded-md border border-white/15 bg-[#181818] p-2.5 text-sm text-white"
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs text-white/55">
                        Company industry
                      </label>
                      <input
                        value={companyCategory}
                        onChange={(e) => setCompanyCategory(e.target.value)}
                        placeholder="Industry / category"
                        className="w-full rounded-md border border-white/15 bg-[#181818] p-2.5 text-sm text-white"
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs text-white/55">
                        Company website
                      </label>
                      <input
                        value={companyWebsite}
                        onChange={(e) => setCompanyWebsite(e.target.value)}
                        placeholder="https://company.com"
                        className="w-full rounded-md border border-white/15 bg-[#181818] p-2.5 text-sm text-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="border-t border-white/10 pt-5">
                <h3 className="mb-4 font-semibold">
                  Event details for AI personalization
                </h3>

                <p className="mb-4 text-xs text-white/40">
                  These details are automatically loaded from your Discover form.
                  You can edit them if needed.
                </p>

                <div className="space-y-4">
                  <input
                    value={eventName}
                    onChange={(e) => setEventName(e.target.value)}
                    placeholder="Event name"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <textarea
                    value={eventDescription}
                    onChange={(e) =>
                      setEventDescription(e.target.value)
                    }
                    rows={3}
                    placeholder="Describe your event"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <input
                    value={eventCategory}
                    onChange={(e) =>
                      setEventCategory(e.target.value)
                    }
                    placeholder="Event category"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <input
                    value={eventLocation}
                    onChange={(e) =>
                      setEventLocation(e.target.value)
                    }
                    placeholder="Event location"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <input
                    value={audienceType}
                    onChange={(e) =>
                      setAudienceType(e.target.value)
                    }
                    placeholder="Audience type"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <input
                    value={audienceSize}
                    onChange={(e) =>
                      setAudienceSize(e.target.value)
                    }
                    placeholder="Expected audience size"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <input
                    value={sponsorshipNeeds}
                    onChange={(e) =>
                      setSponsorshipNeeds(e.target.value)
                    }
                    placeholder="Sponsorship needs"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />

                  <input
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    placeholder="Event budget"
                    className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  />
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={generateEmail}
                  disabled={
                    generating ||
                    !selectedSponsor ||
                    hasPendingOutreach ||
                    maxFollowUpsReached ||
                    isSponsorDeclined
                  }
                  className="rounded-md border border-[#B7352D] px-6 py-3 text-sm font-semibold hover:bg-[#B7352D] disabled:opacity-50"
                >
                  {generating
                    ? "Researching and generating..."
                    : currentActionType === "follow_up"
                    ? `✨ Generate Follow-up #${nextFollowUpNumber} with AI`
                    : "✨ Generate Initial Email with AI"}
                </button>

                {generateError && (
                  <p className="mt-3 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                    {generateError}
                  </p>
                )}
              </div>

              {verifiedFactsUsed.length > 0 && (
                <div className="rounded-md border border-green-500/20 bg-green-500/5 p-4">
                  <h3 className="text-xs font-semibold text-green-400">
                    VERIFIED COMPANY FACTS USED
                  </h3>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-white/75">
                    {verifiedFactsUsed.map((fact, index) => (
                      <li key={index}>{fact}</li>
                    ))}
                  </ul>
                </div>
              )}

              {researchSources.length > 0 && (
                <div className="rounded-md border border-white/10 bg-[#111] p-4">
                  <h3 className="mb-3 font-semibold">
                    Research sources
                  </h3>

                  <ul className="space-y-2">
                    {researchSources.map((source, index) => (
                      <li key={`${source.url}-${index}`}>
                        {source.url ? (
                          <a
                            href={source.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sm text-[#D65A50] hover:underline"
                          >
                            {source.title || source.url}
                          </a>
                        ) : (
                          <span className="text-sm text-white/60">
                            {source.title || "Research result"}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <label className="mb-2 block text-sm text-white/70">
                  Recipient email
                </label>

                <input
                  type="email"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  required
                  className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  placeholder="sponsor@company.com"
                />

                {!recipient && selectedSponsor && !lookingUpContact && (
                  <p className="mt-2 text-xs text-yellow-400">
                    No contact email was found automatically for this sponsor.
                    Enter a verified contact email or click Refresh Contact via Hunter.
                  </p>
                )}
              </div>

              <div>
                <label className="mb-2 block text-sm text-white/70">
                  Email subject
                </label>

                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  required
                  className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  placeholder="Sponsorship opportunity"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm text-white/70">
                  Email message
                </label>

                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  required
                  rows={10}
                  className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-white"
                  placeholder="Click Generate Email with AI to create your personalized draft..."
                />
              </div>

              <button
                type="submit"
                disabled={
                  submitting ||
                  generating ||
                  hasPendingOutreach ||
                  maxFollowUpsReached ||
                  isSponsorDeclined
                }
                className="rounded-md bg-[#B7352D] px-6 py-3 text-sm font-semibold hover:bg-[#8F2926] disabled:opacity-50"
              >
                {submitting
                  ? "Submitting..."
                  : currentActionType === "follow_up"
                  ? `Submit Follow-up #${nextFollowUpNumber} for Admin Approval`
                  : "Submit Initial Email for Admin Approval"}
              </button>

              <p className="text-xs text-white/40">
                You can edit the generated email before submitting.
                Submitting only sends a draft to Admin. No email is sent.
              </p>
            </form>
          )}
        </section>

        {selectedSponsor && activeSponsor && (
          <section className={`${pageStyle} mb-8`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">
                  Sponsor Response — {activeSponsor.company_name}
                </h2>
                <p className="mt-1 text-xs text-white/50">
                  Status is auto-filled from sponsor email replies (including
                  which follow-up triggered the response).
                </p>
              </div>
              <span className="rounded-full border border-white/15 px-3 py-1 text-xs capitalize text-white/80">
                Status: {activeSponsor.status.replaceAll("_", " ")}
                {extractOutreachStageLabel(
                  activeSponsor.response_notes,
                  activeSponsor.followup_count
                )
                  ? ` · ${extractOutreachStageLabel(
                      activeSponsor.response_notes,
                      activeSponsor.followup_count
                    )}`
                  : ""}
              </span>
            </div>

            {activeSponsor.response_notes && (
              <p className="mt-3 rounded-md border border-white/10 bg-[#111] p-3 text-xs text-white/80">
                {activeSponsor.response_notes}
              </p>
            )}

            {activeSponsor.status === "interested" && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4">
                <div>
                  <p className="text-sm font-semibold text-emerald-300">
                    Sponsor is Interested!
                  </p>
                  <p className="mt-0.5 text-xs text-emerald-200/80">
                    Select a date and time now to schedule the sponsor meeting.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setScheduleModalOpen(true)}
                  className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  Select Meeting Date →
                </button>
              </div>
            )}

            <details className="mt-4 border-t border-white/10 pt-4">
              <summary className="cursor-pointer text-xs font-semibold text-white/70 hover:text-white">
                Manual response override (if sponsor replied by call or outside email)
              </summary>

              <div className="mt-3 space-y-4">
                <select
                  value={responseStatus}
                  onChange={(e) => setResponseStatus(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-sm text-white"
                >
                  <option value="not_contacted">Not Contacted</option>
                  <option value="contacted">Contacted (Awaiting Reply)</option>
                  <option value="follow_up">Follow-up Needed</option>
                  <option value="interested">Interested</option>
                  <option value="ready_to_sponsor">Ready to Sponsor</option>
                  <option value="declined">Declined</option>
                </select>

                <textarea
                  value={responseNotes}
                  onChange={(e) => setResponseNotes(e.target.value)}
                  rows={3}
                  placeholder="Record sponsor response details, offered tier/amount, or next steps..."
                  className="w-full rounded-md border border-white/15 bg-[#111] p-3 text-sm text-white"
                />

                <button
                  type="button"
                  disabled={savingResponse}
                  onClick={saveSelectedSponsorResponse}
                  className="rounded-md border border-emerald-500/50 px-5 py-2.5 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/15 disabled:opacity-50"
                >
                  {savingResponse ? "Saving..." : "Save Manual Update"}
                </button>
              </div>
            </details>
          </section>
        )}

        <ScheduleMeetingModal
          key={`${selectedSponsor}-${scheduleModalOpen ? "open" : "closed"}`}
          open={scheduleModalOpen}
          sponsors={sponsors.map(
            (s): CalendarSponsor => ({
              id: s.id,
              company_name: s.company_name,
              category: s.category,
              status: s.status,
              assigned_employee_id: userId,
              contact_name: s.contact_name,
              contact_email: s.contact_email,
              response_notes: s.response_notes,
              followup_count: s.followup_count,
            })
          )}
          initialSponsorId={selectedSponsor}
          onClose={() => setScheduleModalOpen(false)}
          onScheduled={async () => {
            setSuccess(
              "Meeting arranged! Sponsor moved to Meeting Scheduled and Calendar notification sent."
            );
            await loadData();
          }}
        />

        <section className={pageStyle}>
          <h2 className="mb-5 text-xl font-semibold">
            My approval requests
          </h2>

          {requests.length === 0 ? (
            <p className="text-sm text-white/50">
              You haven&apos;t submitted any drafts yet.
            </p>
          ) : (
            <div className="space-y-4">
              {requests.map((request) => (
                <div
                  key={request.id}
                  className="rounded-md border border-white/10 p-4"
                >
                  <div className="flex flex-wrap justify-between gap-3">
                    <h3 className="font-semibold">
                      {request.subject}
                    </h3>

                    <span className="text-sm capitalize text-[#D65A50]">
                      {request.status}
                    </span>
                  </div>

                  <p className="mt-2 text-sm text-white/50">
                    To: {request.recipient_email}
                  </p>

                  <p className="mt-1 text-xs text-white/40">
                    {new Date(
                      request.created_at
                    ).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

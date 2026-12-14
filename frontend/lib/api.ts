const LOCAL_DEV_API_URL = "http://localhost:5000";
const PRODUCTION_BACKEND_URL = "https://sponsorscout-vk1c.onrender.com";

export function getApiUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }

  return process.env.NODE_ENV === "development"
    ? LOCAL_DEV_API_URL
    : PRODUCTION_BACKEND_URL;
}

export const API_URL = getApiUrl();

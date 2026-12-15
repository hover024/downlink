export const GMAIL_ORIGIN = 'https://gmail.googleapis.com';
export const GOOGLE_CALENDAR_ORIGIN = 'https://www.googleapis.com';
export const GOOGLE_ORIGINS = [GMAIL_ORIGIN, GOOGLE_CALENDAR_ORIGIN].map((origin) => `${origin}/*`);

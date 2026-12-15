export const MICROSOFT_LOGIN_ORIGIN = 'https://login.microsoftonline.com';
export const GRAPH_ORIGIN = 'https://graph.microsoft.com';
export const MICROSOFT_ORIGINS = [`${MICROSOFT_LOGIN_ORIGIN}/*`, `${GRAPH_ORIGIN}/*`];

export const MICROSOFT_GRAPH_SCOPES = ['User.Read', 'Calendars.Read', 'Mail.Read', 'Chat.Read'] as const;
export const MICROSOFT_SCOPES = ['openid', 'profile', 'offline_access', ...MICROSOFT_GRAPH_SCOPES] as const;

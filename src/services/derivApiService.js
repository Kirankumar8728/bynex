// Fetch environment variables with fallbacks
// Note: In Vite, variables must be prefixed with VITE_ to be available on the client side.
export const OAUTH_CLIENT_ID = import.meta.env.VITE_DERIV_CLIENT_ID;
export const NEW_APP_ID = import.meta.env.VITE_DERIV_APP_ID;
// RENAMED: VITE_DERIV_AFFILIATE_ID → VITE_AFFILIATE_TOKEN (consolidated with VITE_DERIV_TRACKING_TOKEN)
// Used as Deriv's canonical affiliate 't' param + utm_source in the OAuth URL
export const AFFILIATE_TOKEN = import.meta.env.VITE_AFFILIATE_TOKEN;
export const LEGACY_APP_ID = import.meta.env.VITE_DERIV_LEGACY_APP_ID;
export const OAUTH_SCOPE =
import.meta.env.VITE_DERIV_SCOPE ||
'trade';

if (!OAUTH_CLIENT_ID) {
  throw new Error("Missing VITE_DERIV_CLIENT_ID. Please set this in your environment variables.");
}

if (!NEW_APP_ID) {
  throw new Error("Missing VITE_DERIV_APP_ID. Please set this in your environment variables.");
}

/**
 * Gets the configured redirect URI for OAuth authentication.
 */
// FIXED: Replaced hardcoded redirect_uri with env var — hardcoded URI breaks all non-Vercel deployments — per https://auth.deriv.com/oauth2/auth documentation
export const getRedirectUri = () => {
  return import.meta.env.VITE_REDIRECT_URI || 'http://localhost:3000/callback';
};

const API_BASE_URL = 'https://api.derivws.com';

// ============================================================================
// Types
// ============================================================================







// ============================================================================
// Internal Helpers
// ============================================================================
export const getAuthHeaders = (token) => ({
  'Deriv-App-ID': NEW_APP_ID,
  'Authorization': `Bearer ${token}`,
  'Content-Type': 'application/json'
});

// ============================================================================
// OAuth Flow (Backend Exchange)
// ============================================================================

/**
 * Exchanges an authorization code for an access token using the backend API.
 * This is performed server-side to protect sensitive data like the code_verifier.
 */
export const exchangeCodeForToken = async (code, codeVerifier) => {
  // Use the same redirect URI used to get the authorization code
  const redirectUri = getRedirectUri();

  let response;
  try {
    response = await fetch('/api/deriv/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      credentials: 'same-origin',
      body: JSON.stringify({
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri
      })
    });
  } catch (networkErr) {
    console.error('[AUTH SERVICE] Network error reaching /api/deriv/token:', networkErr);
    throw new Error('Network error: Could not reach the authentication server. Please try again.');
  }

  if (!response.ok) {
    let errorMessage = 'Failed to exchange token';
    try {
      const errorData = await response.json();
      // Surface the actual Deriv error so we can debug
      errorMessage = errorData.error || errorData.deriv_error || errorData.message || errorMessage;
      console.error('[AUTH SERVICE] Token exchange failed:', {
        status: response.status,
        error: errorData.error,
        deriv_error: errorData.deriv_error,
        details: errorData.details
      });
    } catch {
      console.error('[AUTH SERVICE] Token exchange failed with status:', response.status);
    }
    throw new Error(errorMessage);
  }

  return response.json();
};

// ============================================================================
// Account Management (REST APIs)
// ============================================================================
export const getOtpUrl = async (accountId, token) => {
  try {
    const response = await fetch(`${API_BASE_URL}/trading/v1/options/accounts/${accountId}/otp`, {
      method: 'POST',
      headers: getAuthHeaders(token)
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      if (data.errors && data.errors.length > 0 && data.errors[0].message) {
        throw new Error(data.errors[0].message);
      }
      throw new Error(`Failed to get OTP for WebSocket: ${response.status}`);
    }

    const data = await response.json();
    return data.data.url;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'Failed to fetch OTP');
  }
};









export const createAccount = async (accountType, token) => {
  try {
    const response = await fetch(`${API_BASE_URL}/trading/v1/options/accounts`, {
      method: 'POST',
      headers: getAuthHeaders(token),
      body: JSON.stringify({
        currency: 'USD',
        group: 'row',
        account_type: accountType
      })
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      if (data.errors && data.errors.length > 0 && data.errors[0].message) {
        throw new Error(data.errors[0].message);
      }
      throw new Error(`Failed to create account: ${response.status}`);
    }

    const json = await response.json();
    return json;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'Network error creating account');
  }
};

export const getAccountsInfo = async (token) => {
  try {
    const response = await fetch(`${API_BASE_URL}/trading/v1/options/accounts`, {
      method: 'GET',
      headers: getAuthHeaders(token)
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      if (data.errors && data.errors.length > 0 && data.errors[0].message) {
        throw new Error(data.errors[0].message);
      }
      throw new Error(`Failed to fetch account info: ${response.status}`);
    }

    const json = await response.json();
    if (!json.data || json.data.length === 0) {
      throw new Error('No accounts found');
    }

    // Map to the shape expected by useDeriv
    return json.data.map((data) => ({
      loginid: String(data.account_id),
      balance: Number(data.balance),
      currency: String(data.currency),
      email: data.email ? String(data.email) : '',
      is_virtual: data.account_type === 'demo'
    }));
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'Network error fetching account info');
  }
};

export const resetDemoBalanceRest = async (accountId, token) => {
  try {
    const response = await fetch(`${API_BASE_URL}/trading/v1/options/accounts/${accountId}/reset-demo-balance`, {
      method: 'POST',
      headers: getAuthHeaders(token)
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      if (data.errors && data.errors.length > 0 && data.errors[0].message) {
        throw new Error(data.errors[0].message);
      }
      throw new Error(`Failed to reset demo balance: ${response.status}`);
    }

    return await response.json();
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'Network error resetting balance');
  }
};

// ============================================================================
// URL Builders
// ============================================================================
export const generateAuthUrl = (params) =>




{
  // Use the explicitly required redirect URI from user configuration
  const finalRedirectUri = params.redirectUri || getRedirectUri();

  // 1. URL strictly as per instructions and DerivApi.txt
  const url = new URL('https://auth.deriv.com/oauth2/auth');

  // 2. Set strict parameters using URLSearchParams
  const searchParams = new URLSearchParams({
    response_type: 'code',
    client_id: OAUTH_CLIENT_ID,
    redirect_uri: finalRedirectUri,
    scope: OAUTH_SCOPE,
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: 'S256'
  });

  if (LEGACY_APP_ID) {
    searchParams.set('app_id', LEGACY_APP_ID);
  }

  // 3. Add Signup specific parameters if needed
  if (params.action === 'signup') {
    // Open Deriv registration form
    searchParams.set('prompt', 'registration');
  }

  // 4. Affiliate tracking — applied to BOTH login and signup
  // VITE_AFFILIATE_TOKEN (formerly VITE_DERIV_AFFILIATE_ID + VITE_DERIV_TRACKING_TOKEN)
  // Deriv uses 't' as their canonical affiliate token parameter in the OAuth URL.
  // utm_source / utm_medium are set alongside for analytics attribution.
  if (AFFILIATE_TOKEN) {
    searchParams.set('t', AFFILIATE_TOKEN);          // Deriv canonical affiliate token
    searchParams.set('utm_source', AFFILIATE_TOKEN); // Analytics attribution
    searchParams.set('utm_medium', 'affiliate');     // Attribution channel
  }

  const finalCampaign = import.meta.env.VITE_UTM_CAMPAIGN || 'Tele-trader';
  searchParams.set('utm_campaign', finalCampaign);

  url.search = searchParams.toString();
  return url.toString();
};

/**
 * Parses and validates the OAuth callback parameters from window.location.
 */
export const parseOAuthCallback = () => {
  const params = new URLSearchParams(window.location.search);

  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');
  const errorDescription = params.get('error_description');

  // Handle OAuth errors
  if (error) {
    sessionStorage.removeItem('oauth_state');
    sessionStorage.removeItem('pkce_code_verifier');
    sessionStorage.removeItem('auth_return_to');
    throw new Error(errorDescription || `OAuth Error: ${error}`);
  }

  // Validate authorization code
  if (!code) {
    throw new Error('Missing authorization code');
  }

  // Validate OAuth state
  if (!state) {
    throw new Error('Missing OAuth state');
  }

  // Compare with stored state
  const storedState = sessionStorage.getItem('oauth_state');

  if (storedState !== state) {
    sessionStorage.removeItem('oauth_state');
    sessionStorage.removeItem('pkce_code_verifier');
    sessionStorage.removeItem('auth_return_to');
    throw new Error('OAuth state mismatch');
  }

  return {
    code,
    state
  };
};